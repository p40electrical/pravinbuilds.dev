import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { toolDefinition } from "./mcp";

describe("aws-cidr-calculator MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "aws-cidr-calculator")).toEqual([]);
  });

  it("returns /20 subnet ranges with the 5 AWS reserved addresses", async () => {
    const result = await toolDefinition.execute({
      cidr: "10.0.0.0/16",
      subnetPrefix: 20,
      azs: 3,
      subnetsPerAz: 2,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.subnet.usableAddresses).toBe(4_091);
      expect(result.data.capacity.plannedSubnets).toBe(6);
      expect(result.data.subnets[0].cidr).toBe("10.0.0.0/20");
      expect(result.data.reservedBreakdown.map((item) => item.address)).toEqual([
        "10.0.0.0",
        "10.0.0.1",
        "10.0.0.2",
        "10.0.0.3",
        "10.0.15.255",
      ]);
    }
  });

  it("rejects an invalid VPC CIDR with the cidr field", async () => {
    const result = await toolDefinition.execute({ cidr: "10.0.0.0/8" });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.field).toBe("cidr");
      expect(result.error).toContain("/16 to /28");
    }
  });

  it("rejects invalid Availability Zone counts and subnet prefixes", async () => {
    const azResult = await toolDefinition.execute({ cidr: "10.0.0.0/16", azs: 9 });
    expect(azResult.ok).toBe(false);
    if (!azResult.ok) expect(azResult.field).toBe("azs");

    const prefixResult = await toolDefinition.execute({
      cidr: "10.0.0.0/16",
      subnetPrefix: 12,
    });
    expect(prefixResult.ok).toBe(false);
    if (!prefixResult.ok) expect(prefixResult.field).toBe("subnetPrefix");
  });

  it("rejects CIDR input over the byte cap", async () => {
    const result = await toolDefinition.execute({
      cidr: "x".repeat(toolDefinition.maxInputBytes + 1),
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("limit");
  });
});
