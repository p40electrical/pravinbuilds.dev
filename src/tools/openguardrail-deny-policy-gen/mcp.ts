import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import { checkInputBytes, fail, ok, readArguments, readString } from "../../lib/mcp-contract.ts";
import { generateOpenGuardrailPolicy } from "./logic.ts";

const MAX_INPUT_BYTES = 131_072;

export const toolDefinition: McpToolDefinition<string> = {
  name: "openguardrail_deny_policy_gen",
  slug: "openguardrail-deny-policy-gen",
  description:
    "Generate an Alibaba OpenGuardrail MCP proxy policy with defaultAction: deny, guardrail.open/v1alpha1 GuardrailSpec files for each scene, and a coverage audit of observed tools.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      spec: {
        type: "string",
        description:
          'JSON object with "rules" (name, tools, scene, optional reuseValidRun and when), optional "server", "destructiveHintPolicy", "scenes", and "observedTools". defaultAction is always emitted as deny.',
      },
    },
    required: ["spec"],
    additionalProperties: false,
  },
  annotations: {
    title: "OpenGuardrail Deny-by-Default Policy Generator",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const args = readArguments(input);
    if (!args.ok) return args;

    const spec = readString(args.args, "spec", { required: true });
    if (!spec.ok) return spec;

    const tooLarge = checkInputBytes(spec.value, MAX_INPUT_BYTES, "spec");
    if (tooLarge) return tooLarge;

    const result = generateOpenGuardrailPolicy(spec.value);
    if (!result.ok) {
      return fail(result.error, { line: result.line, column: result.column, field: "spec" });
    }

    const payload = {
      policyYaml: result.policyYaml,
      specs: result.specs,
      auditText: result.auditText,
      coverage: result.coverage,
      warnings: result.warnings,
      stats: result.stats,
    };

    return ok(JSON.stringify(payload, null, 2), {
      ruleCount: result.stats.ruleCount,
      sceneCount: result.stats.sceneCount,
      checkCount: result.stats.checkCount,
      deniedByDefaultCount: result.stats.deniedByDefaultCount,
    });
  },
};
