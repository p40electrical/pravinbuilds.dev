import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import {
  checkInputBytes,
  fail,
  ok,
  readArguments,
  readInteger,
  readString,
} from "../../lib/mcp-contract.ts";
import {
  type AwsCidrPlanData,
  analyzeAwsCidr,
  DEFAULT_AZS,
  DEFAULT_SUBNET_PREFIX,
  DEFAULT_SUBNETS_PER_AZ,
  MAX_AZS,
  MAX_SUBNETS_PER_AZ,
} from "./logic.ts";

const MAX_INPUT_BYTES = 4_096;

export const toolDefinition: McpToolDefinition<AwsCidrPlanData> = {
  name: "aws_cidr_calculator",
  slug: "aws-cidr-calculator",
  description:
    "Plan an AWS VPC IPv4 CIDR block into multi-AZ subnets. Returns each subnet range, usable addresses after AWS reserves 5 IPs, reserved address roles, capacity, warnings, and a summary. VPC and subnet prefixes must be /16 to /28.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      cidr: {
        type: "string",
        maxLength: 64,
        description: "VPC IPv4 CIDR block from /16 to /28, for example 10.0.0.0/16.",
      },
      subnetPrefix: {
        type: "integer",
        default: DEFAULT_SUBNET_PREFIX,
        minimum: 16,
        maximum: 28,
        description:
          "Subnet prefix length from 16 to 28. It must be equal to or longer than the VPC prefix.",
      },
      azs: {
        type: "integer",
        default: DEFAULT_AZS,
        minimum: 1,
        maximum: MAX_AZS,
        description: "Number of Availability Zones to spread subnets across.",
      },
      subnetsPerAz: {
        type: "integer",
        default: DEFAULT_SUBNETS_PER_AZ,
        minimum: 1,
        maximum: MAX_SUBNETS_PER_AZ,
        description: "Number of equal-sized subnets allocated per Availability Zone.",
      },
    },
    required: ["cidr"],
    additionalProperties: false,
  },
  annotations: {
    title: "AWS VPC CIDR Subnet Planner",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const args = readArguments(input);
    if (!args.ok) return args;

    const cidr = readString(args.args, "cidr", { required: true });
    if (!cidr.ok) return cidr;

    const tooLarge = checkInputBytes(cidr.value, MAX_INPUT_BYTES, "cidr");
    if (tooLarge) return tooLarge;

    const subnetPrefix = readInteger(args.args, "subnetPrefix", {
      defaultValue: DEFAULT_SUBNET_PREFIX,
      min: 1,
      max: 32,
    });
    if (!subnetPrefix.ok) return subnetPrefix;

    const azs = readInteger(args.args, "azs", {
      defaultValue: DEFAULT_AZS,
      min: 1,
      max: MAX_AZS,
    });
    if (!azs.ok) return azs;

    const subnetsPerAz = readInteger(args.args, "subnetsPerAz", {
      defaultValue: DEFAULT_SUBNETS_PER_AZ,
      min: 1,
      max: MAX_SUBNETS_PER_AZ,
    });
    if (!subnetsPerAz.ok) return subnetsPerAz;

    const result = analyzeAwsCidr({
      cidr: cidr.value,
      subnetPrefix: subnetPrefix.value,
      azs: azs.value,
      subnetsPerAz: subnetsPerAz.value,
    });

    if (!result.ok || !result.data) {
      const details: { field?: string } = {};
      if (result.errorField) details.field = result.errorField;
      return fail(result.error ?? "The CIDR plan could not be calculated.", details);
    }

    return ok(result.data, {
      plannedSubnets: result.data.capacity.plannedSubnets,
      usablePerSubnet: result.data.subnet.usableAddresses,
      freeSubnets: result.data.capacity.freeSubnets,
      warnings: result.data.warnings.length,
    });
  },
};
