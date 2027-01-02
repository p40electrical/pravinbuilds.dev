/**
 * Pure AWS VPC IPv4 CIDR planning logic.
 * No React, DOM, or network imports so the same code runs in unit tests,
 * the browser tab, and the MCP adapter.
 */

export const AWS_RESERVED_PER_SUBNET = 5;
export const AWS_MIN_VPC_PREFIX = 16;
export const AWS_MAX_VPC_PREFIX = 28;
export const AWS_MIN_SUBNET_PREFIX = 16;
export const AWS_MAX_SUBNET_PREFIX = 28;
export const DEFAULT_SUBNET_PREFIX = 24;
export const DEFAULT_AZS = 3;
export const DEFAULT_SUBNETS_PER_AZ = 1;
export const MAX_AZS = 6;
export const MAX_SUBNETS_PER_AZ = 8;
export const MAX_CIDR_INPUT_CHARS = 64;
export const FREE_PREVIEW_LIMIT = 12;
export const SUBNET_QUOTA_WARNING_THRESHOLD = 200;

export const SAMPLE_INPUT = "10.0.0.0/16";
export const SAMPLE_SUBNET_PREFIX = 20;
export const SAMPLE_AZS = 3;
export const SAMPLE_SUBNETS_PER_AZ = 2;

export type ReservedRole = "network" | "router" | "dns" | "future" | "broadcast";
export type PlanErrorField = "cidr" | "subnetPrefix" | "azs" | "subnetsPerAz";

export interface AwsCidrInput {
  cidr: string;
  subnetPrefix?: number;
  azs?: number;
  subnetsPerAz?: number;
}

export interface ParsedCidrBlock {
  /** Address text exactly as supplied, before normalization. */
  address: string;
  /** Network address plus prefix, for example 10.0.0.0/16. */
  canonical: string;
  network: string;
  broadcast: string;
  prefix: number;
  networkInt: number;
  broadcastInt: number;
  /** Number of addresses in the block: 2^(32 - prefix). */
  size: number;
  /** True when the supplied address was a host inside the block. */
  hostBitsSet: boolean;
}

export interface VpcSummary {
  input: string;
  cidr: string;
  network: string;
  broadcast: string;
  totalAddresses: number;
  prefix: number;
  /** Amazon-provided DNS server: VPC network address + 2. */
  dnsServer: string;
  /** RFC 1918 range that fully contains the block, or null. */
  privateRange: string | null;
}

export interface SubnetSizeSummary {
  prefix: number;
  totalAddresses: number;
  reservedPerSubnet: number;
  usableAddresses: number;
  /** Number of equal-sized blocks that fit in the VPC. */
  subnetsInVpc: number;
}

export interface PlanCapacity {
  azs: number;
  subnetsPerAz: number;
  plannedSubnets: number;
  freeSubnets: number;
  usablePerSubnet: number;
  usablePerAz: number;
  plannedUsableAddresses: number;
  plannedReservedAddresses: number;
}

export interface SubnetPlanRow {
  index: number;
  az: string;
  cidr: string;
  network: string;
  firstUsable: string;
  lastUsable: string;
  broadcast: string;
  totalAddresses: number;
  usableAddresses: number;
  /** The five addresses AWS reserves in this subnet. */
  reservedAddresses: string[];
}

export interface FreeSubnetPreview {
  cidr: string;
  network: string;
  broadcast: string;
}

export interface ReservedIp {
  address: string;
  role: ReservedRole;
  purpose: string;
}

export interface AwsCidrPlanData {
  vpc: VpcSummary;
  subnet: SubnetSizeSummary;
  capacity: PlanCapacity;
  subnets: SubnetPlanRow[];
  reservedBreakdown: ReservedIp[];
  freeSubnetPreview: FreeSubnetPreview[];
  warnings: string[];
  summary: string;
}

export interface AwsCidrPlan {
  ok: boolean;
  error: string | null;
  errorField: PlanErrorField | null;
  vpc: VpcSummary | null;
  subnet: SubnetSizeSummary | null;
  capacity: PlanCapacity | null;
  subnets: SubnetPlanRow[];
  reservedBreakdown: ReservedIp[];
  freeSubnetPreview: FreeSubnetPreview[];
  warnings: string[];
  summary: string;
  report: string;
  json: string;
  data: AwsCidrPlanData | null;
}

function parseIpv4Int(ip: string): number | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    if (part.length > 1 && part.startsWith("0")) return null;
    const octet = Number(part);
    if (octet > 255) return null;
    value = value * 256 + octet;
  }
  return value;
}

function intToIpv4(value: number): string {
  const a = Math.floor(value / 16_777_216) % 256;
  const b = Math.floor(value / 65_536) % 256;
  const c = Math.floor(value / 256) % 256;
  const d = value % 256;
  return `${a}.${b}.${c}.${d}`;
}

function describeInvalidIpv4(address: string): string {
  if (!address)
    return "The address before the slash is missing. Use a VPC CIDR such as 10.0.0.0/16.";
  const parts = address.split(".");
  if (parts.length !== 4) {
    return `"${address}" has ${parts.length} octet${parts.length === 1 ? "" : "s"}. An IPv4 address needs four octets, such as 10.0.0.0.`;
  }
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) {
      return `"${part}" is not a decimal octet of an IPv4 address. Use ASCII digits only, from 0 to 255.`;
    }
    if (part.length > 1 && part.startsWith("0")) {
      return `"${address}" has a leading zero in octet "${part}". Write 0 without leading zeros so the address is unambiguous.`;
    }
    if (Number(part) > 255) {
      return `Octet "${part}" in "${address}" is above 255. Each IPv4 octet is 0 to 255.`;
    }
  }
  return `"${address}" is not a valid IPv4 address. Use four octets from 0 to 255, such as 10.0.0.0.`;
}

export function parseIpv4Cidr(
  raw: string,
): { ok: true; block: ParsedCidrBlock } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: "Enter a VPC CIDR block, for example 10.0.0.0/16." };
  }
  if (trimmed.length > MAX_CIDR_INPUT_CHARS) {
    return {
      ok: false,
      error: `CIDR input is too long (${trimmed.length} characters). Use one IPv4 CIDR block such as 10.0.0.0/16.`,
    };
  }
  if (trimmed.includes(":")) {
    return {
      ok: false,
      error:
        "This calculator handles IPv4 CIDR blocks only. AWS IPv6 VPCs use /56 prefixes and /64 subnets, and IPv6 subnets do not lose 5 reserved addresses.",
    };
  }
  const slash = trimmed.indexOf("/");
  if (slash === -1) {
    return {
      ok: false,
      error: `"${trimmed}" has no prefix length. Add it, for example 10.0.0.0/16.`,
    };
  }
  if (trimmed.indexOf("/", slash + 1) !== -1) {
    return {
      ok: false,
      error: `"${trimmed}" has more than one slash. Enter one CIDR block such as 10.0.0.0/16.`,
    };
  }
  const address = trimmed.slice(0, slash).trim();
  const prefixPart = trimmed.slice(slash + 1).trim();
  if (!/^\d{1,2}$/.test(prefixPart)) {
    return {
      ok: false,
      error: `Prefix "/${prefixPart}" is not a number from 0 to 32.`,
    };
  }
  const prefix = Number(prefixPart);
  if (prefix < 0 || prefix > 32) {
    return { ok: false, error: `Prefix /${prefix} is outside the IPv4 range of 0 to 32.` };
  }
  const ipInt = parseIpv4Int(address);
  if (ipInt === null) {
    return { ok: false, error: describeInvalidIpv4(address) };
  }
  const size = 2 ** (32 - prefix);
  const networkInt = Math.floor(ipInt / size) * size;
  const broadcastInt = networkInt + size - 1;
  const network = intToIpv4(networkInt);
  return {
    ok: true,
    block: {
      address,
      canonical: `${network}/${prefix}`,
      network,
      broadcast: intToIpv4(broadcastInt),
      prefix,
      networkInt,
      broadcastInt,
      size,
      hostBitsSet: ipInt !== networkInt,
    },
  };
}

interface NumericRange {
  label: string;
  start: number;
  end: number;
}

function toRange(network: string, prefix: number): NumericRange {
  const start = parseIpv4Int(network) ?? 0;
  const size = 2 ** (32 - prefix);
  return { label: `${network}/${prefix}`, start, end: start + size - 1 };
}

const RFC1918_RANGES: NumericRange[] = [
  toRange("10.0.0.0", 8),
  toRange("172.16.0.0", 12),
  toRange("192.168.0.0", 16),
];

const SPECIAL_RANGES: Array<NumericRange & { kind: string }> = [
  { ...toRange("100.64.0.0", 10), kind: "carrier-grade NAT (RFC 6598)" },
  { ...toRange("127.0.0.0", 8), kind: "loopback" },
  { ...toRange("169.254.0.0", 16), kind: "link-local" },
  { ...toRange("224.0.0.0", 4), kind: "multicast" },
];

export function describeReservedAddresses(
  networkInt: number,
  subnetSize: number,
  vpcNetworkInt: number,
): ReservedIp[] {
  const broadcastInt = networkInt + subnetSize - 1;
  return [
    {
      address: intToIpv4(networkInt),
      role: "network",
      purpose: "Network address. It names the subnet CIDR and cannot be assigned.",
    },
    {
      address: intToIpv4(networkInt + 1),
      role: "router",
      purpose: "Reserved by AWS for the VPC router.",
    },
    {
      address: intToIpv4(networkInt + 2),
      role: "dns",
      purpose: `Reserved by AWS. The Amazon-provided DNS server is the VPC network address + 2 (${intToIpv4(vpcNetworkInt + 2)}); AWS also reserves subnet base + 2 in every subnet.`,
    },
    {
      address: intToIpv4(networkInt + 3),
      role: "future",
      purpose: "Reserved by AWS for future use.",
    },
    {
      address: intToIpv4(broadcastInt),
      role: "broadcast",
      purpose: "Network broadcast address. VPCs do not support broadcast, so AWS reserves it.",
    },
  ];
}

function formatCount(value: number): string {
  return value.toLocaleString("en-US");
}

function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${formatCount(count)} ${count === 1 ? singular : pluralForm}`;
}

function failedPlan(error: string, errorField: PlanErrorField | null): AwsCidrPlan {
  return {
    ok: false,
    error,
    errorField,
    vpc: null,
    subnet: null,
    capacity: null,
    subnets: [],
    reservedBreakdown: [],
    freeSubnetPreview: [],
    warnings: [],
    summary: "",
    report: "",
    json: "",
    data: null,
  };
}

/**
 * Plan an AWS VPC IPv4 CIDR block into equal-sized multi-AZ subnets.
 * AWS reserves 5 addresses in every subnet, and VPC plus subnet prefixes must be /16 to /28.
 */
export function analyzeAwsCidr(input: AwsCidrInput): AwsCidrPlan {
  const rawCidr = typeof input?.cidr === "string" ? input.cidr : "";
  const subnetPrefix = input?.subnetPrefix ?? DEFAULT_SUBNET_PREFIX;
  const azs = input?.azs ?? DEFAULT_AZS;
  const subnetsPerAz = input?.subnetsPerAz ?? DEFAULT_SUBNETS_PER_AZ;

  const parsed = parseIpv4Cidr(rawCidr);
  if (!parsed.ok) return failedPlan(parsed.error, "cidr");
  const block = parsed.block;

  if (block.prefix < AWS_MIN_VPC_PREFIX) {
    return failedPlan(
      `AWS VPC IPv4 CIDR blocks must be /16 to /28. /${block.prefix} is too large; /16 (65,536 addresses) is the largest VPC block.`,
      "cidr",
    );
  }
  if (block.prefix > AWS_MAX_VPC_PREFIX) {
    return failedPlan(
      `AWS VPC IPv4 CIDR blocks must be /16 to /28. /${block.prefix} is too small; /28 has 16 addresses and ${16 - AWS_RESERVED_PER_SUBNET} usable after AWS reserves 5.`,
      "cidr",
    );
  }
  if (!Number.isInteger(azs) || azs < 1 || azs > MAX_AZS) {
    return failedPlan(`Availability zones must be a whole number from 1 to ${MAX_AZS}.`, "azs");
  }
  if (!Number.isInteger(subnetsPerAz) || subnetsPerAz < 1 || subnetsPerAz > MAX_SUBNETS_PER_AZ) {
    return failedPlan(
      `Subnets per AZ must be a whole number from 1 to ${MAX_SUBNETS_PER_AZ}.`,
      "subnetsPerAz",
    );
  }
  if (!Number.isInteger(subnetPrefix) || subnetPrefix < 0 || subnetPrefix > 32) {
    return failedPlan("Subnet prefix must be a whole number from 0 to 32.", "subnetPrefix");
  }
  if (subnetPrefix > AWS_MAX_SUBNET_PREFIX) {
    const tooSmallSize = 2 ** (32 - subnetPrefix);
    return failedPlan(
      `AWS subnet CIDR blocks must be /28 or larger (/16 to /28). A /${subnetPrefix} has ${tooSmallSize} address${tooSmallSize === 1 ? "" : "es"}, and AWS reserves 5 in every subnet.`,
      "subnetPrefix",
    );
  }
  if (subnetPrefix < AWS_MIN_SUBNET_PREFIX) {
    return failedPlan(
      `AWS subnet CIDR blocks must be /16 to /28. /${subnetPrefix} is larger than the maximum /16 subnet.`,
      "subnetPrefix",
    );
  }
  if (subnetPrefix < block.prefix) {
    return failedPlan(
      `A /${subnetPrefix} subnet is larger than the /${block.prefix} VPC block. Choose /${block.prefix} or a longer prefix up to /28.`,
      "subnetPrefix",
    );
  }

  const subnetSize = 2 ** (32 - subnetPrefix);
  const usablePerSubnet = subnetSize - AWS_RESERVED_PER_SUBNET;
  const totalSubnets = 2 ** (subnetPrefix - block.prefix);
  const plannedSubnets = azs * subnetsPerAz;

  if (plannedSubnets > totalSubnets) {
    return failedPlan(
      `The plan needs ${plannedSubnets} subnets (${azs} AZ${azs === 1 ? "" : "s"} × ${subnetsPerAz}), but a /${block.prefix} VPC holds only ${totalSubnets} /${subnetPrefix} block${totalSubnets === 1 ? "" : "s"}. Choose a longer subnet prefix (smaller subnets), or plan fewer subnets.`,
      "subnetsPerAz",
    );
  }

  const freeSubnets = totalSubnets - plannedSubnets;

  const subnets: SubnetPlanRow[] = [];
  for (let index = 0; index < plannedSubnets; index += 1) {
    const networkInt = block.networkInt + index * subnetSize;
    const broadcastInt = networkInt + subnetSize - 1;
    const azIndex = Math.floor(index / subnetsPerAz);
    subnets.push({
      index: index + 1,
      az: `AZ-${String.fromCharCode(65 + azIndex)}`,
      cidr: `${intToIpv4(networkInt)}/${subnetPrefix}`,
      network: intToIpv4(networkInt),
      firstUsable: intToIpv4(networkInt + 4),
      lastUsable: intToIpv4(broadcastInt - 1),
      broadcast: intToIpv4(broadcastInt),
      totalAddresses: subnetSize,
      usableAddresses: usablePerSubnet,
      reservedAddresses: [
        intToIpv4(networkInt),
        intToIpv4(networkInt + 1),
        intToIpv4(networkInt + 2),
        intToIpv4(networkInt + 3),
        intToIpv4(broadcastInt),
      ],
    });
  }

  const reservedBreakdown = describeReservedAddresses(
    block.networkInt,
    subnetSize,
    block.networkInt,
  );

  const freeSubnetPreview: FreeSubnetPreview[] = [];
  const previewCount = Math.min(FREE_PREVIEW_LIMIT, freeSubnets);
  for (let offset = 0; offset < previewCount; offset += 1) {
    const networkInt = block.networkInt + (plannedSubnets + offset) * subnetSize;
    freeSubnetPreview.push({
      cidr: `${intToIpv4(networkInt)}/${subnetPrefix}`,
      network: intToIpv4(networkInt),
      broadcast: intToIpv4(networkInt + subnetSize - 1),
    });
  }

  const privateRange =
    RFC1918_RANGES.find(
      (range) => block.networkInt >= range.start && block.broadcastInt <= range.end,
    )?.label ?? null;

  const vpc: VpcSummary = {
    input: rawCidr.trim(),
    cidr: block.canonical,
    network: block.network,
    broadcast: block.broadcast,
    totalAddresses: block.size,
    prefix: block.prefix,
    dnsServer: intToIpv4(block.networkInt + 2),
    privateRange,
  };

  const subnet: SubnetSizeSummary = {
    prefix: subnetPrefix,
    totalAddresses: subnetSize,
    reservedPerSubnet: AWS_RESERVED_PER_SUBNET,
    usableAddresses: usablePerSubnet,
    subnetsInVpc: totalSubnets,
  };

  const capacity: PlanCapacity = {
    azs,
    subnetsPerAz,
    plannedSubnets,
    freeSubnets,
    usablePerSubnet,
    usablePerAz: usablePerSubnet * subnetsPerAz,
    plannedUsableAddresses: usablePerSubnet * plannedSubnets,
    plannedReservedAddresses: AWS_RESERVED_PER_SUBNET * plannedSubnets,
  };

  const warnings: string[] = [];
  if (block.hostBitsSet) {
    warnings.push(
      `${rawCidr.trim()} has host bits set. The network address is ${block.canonical}; this plan uses the normalized block.`,
    );
  }
  if (!privateRange) {
    const special = SPECIAL_RANGES.find(
      (range) => block.networkInt >= range.start && block.broadcastInt <= range.end,
    );
    if (special) {
      warnings.push(
        `${block.canonical} is inside ${special.label}, the ${special.kind} range. Plan VPC address space in RFC 1918 private ranges (10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16) instead.`,
      );
    } else {
      warnings.push(
        `${block.canonical} is not inside an RFC 1918 private range (10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16). AWS accepts public ranges for VPCs, but every peered, VPN, or on-premises route must avoid overlap with the destinations you need to reach.`,
      );
    }
  }
  if (subnetPrefix === AWS_MAX_SUBNET_PREFIX) {
    warnings.push(
      `A /28 subnet has only ${subnetSize} addresses and ${usablePerSubnet} usable after AWS reserves 5. It fits a NAT gateway, a gateway endpoint, or one small interface, not a general workload.`,
    );
  }
  if (freeSubnets === 0) {
    warnings.push(
      `The plan uses all ${totalSubnets} available /${subnetPrefix} block${totalSubnets === 1 ? "" : "s"}. A new subnet needs a larger VPC block or a longer subnet prefix.`,
    );
  }
  if (totalSubnets > SUBNET_QUOTA_WARNING_THRESHOLD) {
    warnings.push(
      `A /${block.prefix} VPC can hold ${formatCount(totalSubnets)} /${subnetPrefix} blocks, but the default AWS quota is 200 subnets per VPC (adjustable by request). This plan uses ${plannedSubnets}.`,
    );
  }

  const azLabel = azs === 1 ? "1 AZ" : `${azs} AZs`;
  const summary = `${block.canonical} holds ${plural(totalSubnets, `/${subnetPrefix} block`)}. Each /${subnetPrefix} has ${formatCount(subnetSize)} addresses and ${formatCount(usablePerSubnet)} usable after AWS reserves ${AWS_RESERVED_PER_SUBNET}. This plan uses ${plannedSubnets} across ${azLabel} (${subnetsPerAz} per AZ) and leaves ${formatCount(freeSubnets)} free.`;

  const data: AwsCidrPlanData = {
    vpc,
    subnet,
    capacity,
    subnets,
    reservedBreakdown,
    freeSubnetPreview,
    warnings,
    summary,
  };

  return {
    ok: true,
    error: null,
    errorField: null,
    vpc,
    subnet,
    capacity,
    subnets,
    reservedBreakdown,
    freeSubnetPreview,
    warnings,
    summary,
    report: buildReport(data),
    json: JSON.stringify(data, null, 2),
    data,
  };
}

export function buildReport(data: AwsCidrPlanData): string {
  const { vpc, subnet, capacity, subnets, reservedBreakdown, freeSubnetPreview, warnings } = data;
  const lines: string[] = [];

  lines.push("AWS VPC CIDR PLAN");
  lines.push("=".repeat(16));
  lines.push(`VPC CIDR          : ${vpc.cidr}`);
  if (vpc.input && vpc.input !== vpc.cidr) {
    lines.push(`Input normalized  : ${vpc.input} -> ${vpc.cidr}`);
  }
  lines.push(`Address range     : ${vpc.network} - ${vpc.broadcast}`);
  lines.push(`Total addresses   : ${formatCount(vpc.totalAddresses)}`);
  lines.push(`VPC DNS server    : ${vpc.dnsServer} (VPC network address + 2)`);
  lines.push(`RFC 1918 range    : ${vpc.privateRange ?? "none"}`);
  lines.push("");
  lines.push("SUBNET SIZE");
  lines.push(`Subnet prefix     : /${subnet.prefix}`);
  lines.push(`Addresses/subnet  : ${formatCount(subnet.totalAddresses)}`);
  lines.push(`Reserved by AWS   : ${subnet.reservedPerSubnet} per subnet (first 4 + last)`);
  lines.push(`Usable/subnet     : ${formatCount(subnet.usableAddresses)}`);
  lines.push(`Blocks in VPC     : ${formatCount(subnet.subnetsInVpc)} /${subnet.prefix} blocks`);
  lines.push("");
  lines.push("PLAN");
  lines.push(`Availability zones: ${capacity.azs}`);
  lines.push(`Subnets per AZ    : ${capacity.subnetsPerAz}`);
  lines.push(`Planned subnets   : ${capacity.plannedSubnets}`);
  lines.push(`Free blocks left  : ${formatCount(capacity.freeSubnets)}`);
  lines.push(
    `Usable in plan    : ${formatCount(capacity.plannedUsableAddresses)} (${formatCount(capacity.usablePerAz)} per AZ)`,
  );
  lines.push(
    `Reserved in plan  : ${formatCount(capacity.plannedReservedAddresses)} (5 per subnet)`,
  );
  lines.push("");
  lines.push("ALLOCATED SUBNETS");

  const headers = [
    "#",
    "AZ",
    "CIDR",
    "Network",
    "First usable",
    "Last usable",
    "Broadcast",
    "Usable",
  ];
  const widths = [3, 5, 20, 16, 16, 16, 16, 0];
  lines.push(
    headers
      .map((header, index) => (widths[index] > 0 ? header.padEnd(widths[index]) : header))
      .join(" ")
      .trimEnd(),
  );
  for (const row of subnets) {
    lines.push(
      [
        String(row.index).padEnd(widths[0]),
        row.az.padEnd(widths[1]),
        row.cidr.padEnd(widths[2]),
        row.network.padEnd(widths[3]),
        row.firstUsable.padEnd(widths[4]),
        row.lastUsable.padEnd(widths[5]),
        row.broadcast.padEnd(widths[6]),
        formatCount(row.usableAddresses),
      ]
        .join(" ")
        .trimEnd(),
    );
  }

  if (subnets.length > 0) {
    lines.push("");
    lines.push(`RESERVED IN ${subnets[0].cidr} (${reservedBreakdown.length} ADDRESSES)`);
    for (const item of reservedBreakdown) {
      lines.push(`  ${item.address.padEnd(16)} ${item.purpose}`);
    }
  }

  if (capacity.freeSubnets > 0 && freeSubnetPreview.length > 0) {
    lines.push("");
    const shown = freeSubnetPreview.length;
    const total = capacity.freeSubnets;
    lines.push(
      `NEXT FREE BLOCKS (${shown === total ? `${total}` : `first ${shown} of ${formatCount(total)}`})`,
    );
    lines.push(`  ${freeSubnetPreview.map((item) => item.cidr).join(", ")}`);
  }

  if (warnings.length > 0) {
    lines.push("");
    lines.push("WARNINGS");
    for (const warning of warnings) {
      lines.push(`  - ${warning}`);
    }
  }

  lines.push("");
  lines.push("SUMMARY");
  lines.push(`  ${data.summary}`);

  return lines.join("\n");
}
