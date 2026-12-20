import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import {
  checkCombinedInputBytes,
  fail,
  ok,
  readArguments,
  readBoolean,
  readEnum,
  readString,
} from "../../lib/mcp-contract.ts";
import {
  DEFAULT_AGENT_TAG,
  DEFAULT_TAG_OWNER,
  generateAgentPolicy,
  type PolicySuccess,
  type PolicySyntax,
} from "./logic.ts";

const MAX_INPUT_BYTES = 131_072;
const SYNTAX_VALUES: readonly PolicySyntax[] = ["grants", "acls"];

type PolicyOutput = Omit<PolicySuccess, "ok">;

export const toolDefinition: McpToolDefinition<PolicyOutput> = {
  name: "tailscale_agent_acl_generator",
  slug: "tailscale-agent-acl-generator",
  description:
    "Generate a least-privilege Tailscale tailnet policy snippet (tagOwners plus grants or classic acls, and optional tests) so an AI agent authenticates as a tag identity instead of a user account. Input is capped at 128 KB.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      agentTag: {
        type: "string",
        description:
          "Tag identity the agent authenticates as. Must start with tag:, for example tag:ai-agent.",
        default: DEFAULT_AGENT_TAG,
      },
      tagOwners: {
        type: "string",
        description:
          "Comma or newline separated list of owners allowed to assign the agent tag, for example autogroup:admin or group:platform, alice@example.com.",
        default: DEFAULT_TAG_OWNER,
      },
      rules: {
        type: "string",
        description:
          "One permission rule per line as <destination> <ports>, for example tag:postgres tcp:5432 or tag:staging-api 443,udp:53. Lines starting with # are comments. Leave empty for a deny-all tag policy.",
      },
      syntax: {
        type: "string",
        enum: ["grants", "acls"],
        description: "Use grants (recommended) or classic ACLs. Defaults to grants.",
        default: "grants",
      },
      includeTests: {
        type: "boolean",
        description:
          "Generate a tests section asserting explicit ports and a deny canary when safe. Defaults to true.",
        default: true,
      },
      includeComments: {
        type: "boolean",
        description:
          "When true, emit annotated HuJSON with comments and trailing commas. When false, emit strict JSON. Defaults to true.",
        default: true,
      },
    },
    required: ["rules"],
    additionalProperties: false,
  },
  annotations: {
    title: "Generate Tailscale agent ACL and tag policy",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const args = readArguments(input);
    if (!args.ok) return args;

    const rules = readString(args.args, "rules", { required: true });
    if (!rules.ok) return rules;

    const agentTag = readString(args.args, "agentTag", {
      defaultValue: DEFAULT_AGENT_TAG,
      maxLength: 128,
    });
    if (!agentTag.ok) return agentTag;

    const tagOwners = readString(args.args, "tagOwners", {
      defaultValue: DEFAULT_TAG_OWNER,
      maxLength: 8_192,
    });
    if (!tagOwners.ok) return tagOwners;

    const syntax = readEnum(args.args, "syntax", SYNTAX_VALUES, "grants");
    if (!syntax.ok) return syntax;

    const includeTests = readBoolean(args.args, "includeTests", true);
    if (!includeTests.ok) return includeTests;

    const includeComments = readBoolean(args.args, "includeComments", true);
    if (!includeComments.ok) return includeComments;

    const tooLarge = checkCombinedInputBytes(
      [
        { field: "agentTag", value: agentTag.value },
        { field: "tagOwners", value: tagOwners.value },
        { field: "rules", value: rules.value },
      ],
      MAX_INPUT_BYTES,
    );
    if (tooLarge) return tooLarge;

    const result = generateAgentPolicy({
      agentTag: agentTag.value,
      tagOwners: tagOwners.value,
      rules: rules.value,
      syntax: syntax.value,
      includeTests: includeTests.value,
      includeComments: includeComments.value,
    });

    if (!result.ok) {
      return fail(result.error, {
        code: "validation_error",
        field: result.field,
        line: result.line,
        column: result.column,
      });
    }

    const data: PolicyOutput = {
      policy: result.policy,
      policyText: result.policyText,
      syntax: result.syntax,
      agentTag: result.agentTag,
      tagOwners: result.tagOwners,
      rules: result.rules,
      grants: result.grants,
      acls: result.acls,
      tests: result.tests,
      warnings: result.warnings,
      verdict: result.verdict,
      summary: result.summary,
    };
    return ok(data, {
      rules: result.summary.ruleCount,
      accessRules: result.summary.accessRuleCount,
      tests: result.summary.testCount,
      high: result.summary.high,
      medium: result.summary.medium,
      info: result.summary.info,
    });
  },
};
