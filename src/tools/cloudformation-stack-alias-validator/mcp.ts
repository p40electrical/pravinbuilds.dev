import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import {
  checkCombinedInputBytes,
  fail,
  ok,
  readArguments,
  readString,
} from "../../lib/mcp-contract.ts";
import { MAX_IAM_CHARS, MAX_INVENTORY_CHARS, validateStackAlias } from "./logic.ts";

const MAX_INPUT_BYTES = 131_072;

export const toolDefinition: McpToolDefinition<string> = {
  name: "cloudformation_stack_alias_validator",
  slug: "cloudformation-stack-alias-validator",
  description:
    "Validate a CloudFormation stack alias against the ^[A-Za-z][A-Za-z0-9-]{0,127}$ naming rules and collision errors (ValidationError, AlreadyExistsException, LimitExceededException), audit an IAM policy for statements that name the alias in Resource (which grant zero access), and generate set-alias and detect-stack-drift Bash scripts plus least-privilege IAM policy JSON scoped to the stack ARN.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      stackName: {
        type: "string",
        description:
          "Current CloudFormation stack name (the legacy name that stays on the stack ARN). Maximum 512 characters.",
      },
      aliasName: {
        type: "string",
        description:
          "Desired stack alias name. Must match ^[A-Za-z][A-Za-z0-9-]{0,127}$ (ASCII letters, digits, hyphens; starts with a letter; case-sensitive). Maximum 512 characters so invalid names are reported.",
      },
      stackArn: {
        type: "string",
        description:
          "Optional stack ARN or StackId: arn:partition:cloudformation:region:account:stack/<stack-name>/<unique-id>. When present, its partition, region, account, and stack name are authoritative.",
      },
      existingAlias: {
        type: "string",
        description:
          "Optional alias already set on this stack. A stack can have only one alias, so the set-alias script removes it before setting the new one.",
      },
      existingStacks: {
        type: "string",
        description:
          "Optional newline- or comma-separated stack names in the same account and Region, used to detect ValidationError collisions. Lines starting with # are ignored. Maximum 50,000 characters.",
      },
      activeAliases: {
        type: "string",
        description:
          'Optional active alias inventory, one per line as "alias | stack" or "alias = stack" (a bare alias is allowed). Used to detect AlreadyExistsException collisions. Lines starting with # are ignored.',
      },
      region: {
        type: "string",
        description:
          "AWS Region code such as us-east-1. Used to build the stack ARN pattern when stackArn is absent; defaults to us-east-1 with a warning.",
      },
      accountId: {
        type: "string",
        description:
          "12-digit AWS account ID that owns the stack. Used when stackArn is absent; defaults to the placeholder 123456789012 with a warning.",
      },
      iamPolicy: {
        type: "string",
        description:
          "Optional IAM policy JSON to audit for statements that name the alias in Resource. Valid JSON is required when provided. Maximum 100,000 characters.",
      },
    },
    required: ["stackName", "aliasName"],
    additionalProperties: false,
  },
  annotations: {
    title: "CloudFormation Stack Alias & IAM Validator",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const args = readArguments(input);
    if (!args.ok) return args;

    const stackName = readString(args.args, "stackName", { required: true, maxLength: 512 });
    if (!stackName.ok) return stackName;
    const aliasName = readString(args.args, "aliasName", { required: true, maxLength: 512 });
    if (!aliasName.ok) return aliasName;
    const stackArn = readString(args.args, "stackArn", { maxLength: 2048 });
    if (!stackArn.ok) return stackArn;
    const existingAlias = readString(args.args, "existingAlias", { maxLength: 512 });
    if (!existingAlias.ok) return existingAlias;
    const existingStacks = readString(args.args, "existingStacks", {
      maxLength: MAX_INVENTORY_CHARS,
    });
    if (!existingStacks.ok) return existingStacks;
    const activeAliases = readString(args.args, "activeAliases", {
      maxLength: MAX_INVENTORY_CHARS,
    });
    if (!activeAliases.ok) return activeAliases;
    const region = readString(args.args, "region", { maxLength: 64 });
    if (!region.ok) return region;
    const accountId = readString(args.args, "accountId", { maxLength: 64 });
    if (!accountId.ok) return accountId;
    const iamPolicy = readString(args.args, "iamPolicy", { maxLength: MAX_IAM_CHARS });
    if (!iamPolicy.ok) return iamPolicy;

    const tooLarge = checkCombinedInputBytes(
      [
        { field: "stackName", value: stackName.value },
        { field: "aliasName", value: aliasName.value },
        { field: "stackArn", value: stackArn.value },
        { field: "existingAlias", value: existingAlias.value },
        { field: "existingStacks", value: existingStacks.value },
        { field: "activeAliases", value: activeAliases.value },
        { field: "region", value: region.value },
        { field: "accountId", value: accountId.value },
        { field: "iamPolicy", value: iamPolicy.value },
      ],
      MAX_INPUT_BYTES,
    );
    if (tooLarge) return tooLarge;

    const result = validateStackAlias({
      stackName: stackName.value,
      aliasName: aliasName.value,
      stackArn: stackArn.value,
      existingAlias: existingAlias.value,
      existingStacks: existingStacks.value,
      activeAliases: activeAliases.value,
      region: region.value,
      accountId: accountId.value,
      iamPolicy: iamPolicy.value,
    });
    if (!result.ok) {
      return fail(result.error, {
        field: result.field,
        line: result.line,
        column: result.column,
      });
    }

    const payload = {
      stack: result.stack,
      alias: result.alias,
      aliasFindings: result.aliasFindings,
      iamFindings: result.iamFindings,
      findings: result.findings,
      validationText: result.validationText,
      scriptSetAlias: result.scriptSetAlias,
      scriptDrift: result.scriptDrift,
      iamPolicyText: result.iamPolicyText,
      stats: result.stats,
    };

    return ok(JSON.stringify(payload, null, 2), {
      aliasValid: result.stats.aliasValid,
      blocked: result.stats.blocked,
      aliasErrors: result.stats.aliasErrors,
      aliasWarnings: result.stats.aliasWarnings,
      iamErrors: result.stats.iamErrors,
      iamWarnings: result.stats.iamWarnings,
      totalErrors: result.stats.totalErrors,
      totalWarnings: result.stats.totalWarnings,
      aliasLength: result.stats.aliasLength,
    });
  },
};
