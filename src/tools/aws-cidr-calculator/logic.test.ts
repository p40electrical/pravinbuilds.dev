import { describe, expect, it } from "vitest";
import {
  analyzeAwsCidr,
  SAMPLE_AZS,
  SAMPLE_INPUT,
  SAMPLE_SUBNET_PREFIX,
  SAMPLE_SUBNETS_PER_AZ,
} from "./logic";

describe("aws-cidr-calculator logic", () => {
  it("calculates a /24 subnet with 5 reserved addresses and 251 usable IPs", () => {
    const plan = analyzeAwsCidr({
      cidr: "10.0.0.0/16",
      subnetPrefix: 24,
      azs: 3,
      subnetsPerAz: 1,
    });

    expect(plan.ok).toBe(true);
    expect(plan.vpc?.cidr).toBe("10.0.0.0/16");
    expect(plan.vpc?.dnsServer).toBe("10.0.0.2");
    expect(plan.subnet?.totalAddresses).toBe(256);
    expect(plan.subnet?.usableAddresses).toBe(251);
    expect(plan.subnet?.subnetsInVpc).toBe(256);
    expect(plan.capacity?.plannedSubnets).toBe(3);
    expect(plan.capacity?.freeSubnets).toBe(253);
    expect(plan.subnets[0]).toMatchObject({
      index: 1,
      az: "AZ-A",
      cidr: "10.0.0.0/24",
      network: "10.0.0.0",
      firstUsable: "10.0.0.4",
      lastUsable: "10.0.0.254",
      broadcast: "10.0.0.255",
      usableAddresses: 251,
      reservedAddresses: ["10.0.0.0", "10.0.0.1", "10.0.0.2", "10.0.0.3", "10.0.0.255"],
    });
    expect(plan.subnets[2].cidr).toBe("10.0.2.0/24");
    expect(plan.subnets[2].az).toBe("AZ-C");
    expect(plan.reservedBreakdown.map((item) => item.role)).toEqual([
      "network",
      "router",
      "dns",
      "future",
      "broadcast",
    ]);
    expect(plan.reservedBreakdown[2].purpose).toContain("10.0.0.2");
  });

  it("splits the sample /16 VPC into /20 subnets across 3 AZs and previews free blocks", () => {
    const plan = analyzeAwsCidr({
      cidr: SAMPLE_INPUT,
      subnetPrefix: SAMPLE_SUBNET_PREFIX,
      azs: SAMPLE_AZS,
      subnetsPerAz: SAMPLE_SUBNETS_PER_AZ,
    });

    expect(plan.ok).toBe(true);
    expect(plan.subnet?.totalAddresses).toBe(4_096);
    expect(plan.subnet?.usableAddresses).toBe(4_091);
    expect(plan.subnet?.subnetsInVpc).toBe(16);
    expect(plan.capacity?.plannedSubnets).toBe(6);
    expect(plan.capacity?.usablePerAz).toBe(8_182);
    expect(plan.capacity?.plannedUsableAddresses).toBe(24_546);
    expect(plan.capacity?.plannedReservedAddresses).toBe(30);
    expect(plan.capacity?.freeSubnets).toBe(10);
    expect(plan.subnets.map((row) => `${row.az} ${row.cidr}`)).toEqual([
      "AZ-A 10.0.0.0/20",
      "AZ-A 10.0.16.0/20",
      "AZ-B 10.0.32.0/20",
      "AZ-B 10.0.48.0/20",
      "AZ-C 10.0.64.0/20",
      "AZ-C 10.0.80.0/20",
    ]);
    expect(plan.subnets[1].reservedAddresses).toEqual([
      "10.0.16.0",
      "10.0.16.1",
      "10.0.16.2",
      "10.0.16.3",
      "10.0.31.255",
    ]);
    expect(plan.freeSubnetPreview[0].cidr).toBe("10.0.96.0/20");
    expect(plan.freeSubnetPreview).toHaveLength(10);
    expect(plan.warnings).toEqual([]);
    expect(plan.summary).toContain("4,091 usable");
  });

  it("handles /28 boundary sizes, preview caps, and quota warnings", () => {
    const plan = analyzeAwsCidr({
      cidr: "10.0.0.0/16",
      subnetPrefix: 28,
      azs: 6,
      subnetsPerAz: 8,
    });

    expect(plan.ok).toBe(true);
    expect(plan.subnet?.totalAddresses).toBe(16);
    expect(plan.subnet?.usableAddresses).toBe(11);
    expect(plan.subnet?.subnetsInVpc).toBe(4_096);
    expect(plan.capacity?.plannedSubnets).toBe(48);
    expect(plan.subnets[0].firstUsable).toBe("10.0.0.4");
    expect(plan.subnets[0].lastUsable).toBe("10.0.0.14");
    expect(plan.subnets[0].broadcast).toBe("10.0.0.15");
    expect(plan.freeSubnetPreview).toHaveLength(12);
    expect(plan.warnings.join(" ")).toContain("/28 subnet has only 16 addresses");
    expect(plan.warnings.join(" ")).toContain("200 subnets per VPC");

    const full = analyzeAwsCidr({
      cidr: "10.0.0.0/24",
      subnetPrefix: 26,
      azs: 2,
      subnetsPerAz: 2,
    });
    expect(full.ok).toBe(true);
    expect(full.capacity?.freeSubnets).toBe(0);
    expect(full.warnings.join(" ")).toContain("uses all 4 available /26 blocks");
  });

  it("rejects malformed, empty, IPv6, and oversized CIDR input", () => {
    const cases: Array<[string, string]> = [
      ["", "Enter a VPC CIDR block"],
      ["   ", "Enter a VPC CIDR block"],
      ["10.0.0.0", "no prefix length"],
      ["10.0.0.0/", "not a number"],
      ["10.0.0.0/abc", "not a number"],
      ["10.0.0.0/33", "outside the IPv4 range"],
      ["10.0.0.256/16", "above 255"],
      ["10.0.0/16", "four octets"],
      ["010.0.0.0/16", "leading zero"],
      ["10.0.0.0/16/24", "more than one slash"],
      ["fd00::/56", "IPv6"],
      ["10.0.0.0/16 extra", "not a number"],
      [`${"1".repeat(65)}/16`, "too long"],
    ];

    for (const [cidr, fragment] of cases) {
      const plan = analyzeAwsCidr({ cidr });
      expect(plan.ok).toBe(false);
      expect(plan.error).toContain(fragment);
      expect(plan.errorField).toBe("cidr");
      expect(plan.report).toBe("");
      expect(plan.json).toBe("");
    }
  });

  it("enforces AWS prefix, AZ, and planned-subnet limits", () => {
    const tooLarge = analyzeAwsCidr({ cidr: "10.0.0.0/8" });
    expect(tooLarge.ok).toBe(false);
    expect(tooLarge.error).toContain("/16 to /28");

    const tooSmall = analyzeAwsCidr({ cidr: "10.0.0.0/29" });
    expect(tooSmall.ok).toBe(false);
    expect(tooSmall.error).toContain("11 usable");

    const tinySubnet = analyzeAwsCidr({ cidr: "10.0.0.0/24", subnetPrefix: 29 });
    expect(tinySubnet.ok).toBe(false);
    expect(tinySubnet.errorField).toBe("subnetPrefix");
    expect(tinySubnet.error).toContain("/28 or larger");

    const largerThanVpc = analyzeAwsCidr({ cidr: "10.0.0.0/24", subnetPrefix: 20 });
    expect(largerThanVpc.ok).toBe(false);
    expect(largerThanVpc.errorField).toBe("subnetPrefix");
    expect(largerThanVpc.error).toContain("larger than the /24 VPC");

    const tooMany = analyzeAwsCidr({
      cidr: "10.0.0.0/16",
      subnetPrefix: 20,
      azs: 3,
      subnetsPerAz: 8,
    });
    expect(tooMany.ok).toBe(false);
    expect(tooMany.errorField).toBe("subnetsPerAz");
    expect(tooMany.error).toContain("holds only 16 /20 blocks");

    const badAz = analyzeAwsCidr({ cidr: "10.0.0.0/16", azs: 7 });
    expect(badAz.ok).toBe(false);
    expect(badAz.errorField).toBe("azs");

    const badPerAz = analyzeAwsCidr({ cidr: "10.0.0.0/16", subnetsPerAz: 0 });
    expect(badPerAz.ok).toBe(false);
    expect(badPerAz.errorField).toBe("subnetsPerAz");

    const fractional = analyzeAwsCidr({ cidr: "10.0.0.0/16", subnetPrefix: 20.5 });
    expect(fractional.ok).toBe(false);
    expect(fractional.errorField).toBe("subnetPrefix");
  });

  it("normalizes host bits and flags private, public, and special ranges", () => {
    const hostBits = analyzeAwsCidr({ cidr: " 10.0.5.1/16 ", subnetPrefix: 20 });
    expect(hostBits.ok).toBe(true);
    expect(hostBits.vpc?.cidr).toBe("10.0.0.0/16");
    expect(hostBits.vpc?.input).toBe("10.0.5.1/16");
    expect(hostBits.warnings.join(" ")).toContain("host bits set");
    expect(hostBits.warnings.join(" ")).toContain("normalized block");
    expect(hostBits.report).toContain("Input normalized  : 10.0.5.1/16 -> 10.0.0.0/16");

    const enterprise = analyzeAwsCidr({ cidr: "172.16.0.0/20", subnetPrefix: 24 });
    expect(enterprise.vpc?.privateRange).toBe("172.16.0.0/12");
    expect(enterprise.warnings).toEqual([]);

    const home = analyzeAwsCidr({ cidr: "192.168.1.0/24", subnetPrefix: 26, azs: 1 });
    expect(home.vpc?.privateRange).toBe("192.168.0.0/16");

    const publicBlock = analyzeAwsCidr({ cidr: "203.0.113.0/24", subnetPrefix: 26 });
    expect(publicBlock.ok).toBe(true);
    expect(publicBlock.vpc?.privateRange).toBeNull();
    expect(publicBlock.warnings.join(" ")).toContain("not inside an RFC 1918 private range");

    const linkLocal = analyzeAwsCidr({ cidr: "169.254.0.0/24", subnetPrefix: 28 });
    expect(linkLocal.warnings.join(" ")).toContain("169.254.0.0/16");
    expect(linkLocal.warnings.join(" ")).toContain("link-local");

    const cgnat = analyzeAwsCidr({ cidr: "100.64.0.0/16", subnetPrefix: 24 });
    expect(cgnat.warnings.join(" ")).toContain("carrier-grade NAT");
  });

  it("handles Unicode input, trims whitespace, and keeps JSON and report deterministic", () => {
    const unicode = analyzeAwsCidr({ cidr: "１０.０.０.０/16" });
    expect(unicode.ok).toBe(false);
    expect(unicode.error).toContain("IPv4");

    const emoji = analyzeAwsCidr({ cidr: "10.0.0.0/16 🚀" });
    expect(emoji.ok).toBe(false);
    expect(emoji.errorField).toBe("cidr");

    const plan = analyzeAwsCidr({
      cidr: "\n  10.0.0.0/20  \t",
      subnetPrefix: 24,
      azs: 1,
      subnetsPerAz: 1,
    });
    expect(plan.ok).toBe(true);
    expect(plan.vpc?.cidr).toBe("10.0.0.0/20");
    expect(plan.capacity?.plannedSubnets).toBe(1);
    expect(plan.capacity?.freeSubnets).toBe(15);
    expect(plan.report).toBe(
      analyzeAwsCidr({ cidr: "10.0.0.0/20", subnetPrefix: 24, azs: 1, subnetsPerAz: 1 }).report,
    );
    expect(plan.report).toContain("ALLOCATED SUBNETS");
    expect(plan.report).toContain("RESERVED IN 10.0.0.0/24 (5 ADDRESSES)");
    expect(plan.report).toContain("10.0.0.2");
    expect(plan.report).toContain("NEXT FREE BLOCKS (first 12 of 15)");

    const parsed = JSON.parse(plan.json);
    expect(parsed.vpc.cidr).toBe("10.0.0.0/20");
    expect(parsed.subnet.usableAddresses).toBe(251);
    expect(parsed.subnets[0].reservedAddresses).toEqual([
      "10.0.0.0",
      "10.0.0.1",
      "10.0.0.2",
      "10.0.0.3",
      "10.0.0.255",
    ]);
    expect(plan.data).not.toBeNull();
    expect(plan.data?.capacity.plannedSubnets).toBe(1);
  });
});
