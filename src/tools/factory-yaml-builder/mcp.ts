import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import { checkInputBytes, fail, ok, readArguments, readString } from "../../lib/mcp-contract.ts";
import { validateFactoryYaml } from "./logic.ts";

const MAX_INPUT_BYTES = 131_072;

export const toolDefinition: McpToolDefinition = {
  name: "factory_yaml_builder",
  slug: "factory-yaml-builder",
  description:
    "Validate a Warp Open Factory factory.yaml document. Checks schema fields, blueprint stages, transitions, approval gates, and cross-field rules. Returns findings with paths and a report.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      yaml: {
        type: "string",
        description:
          "Complete factory.yaml text. Supports Open Factory Spec 0.2.0 and Warp Factories v1alpha1.",
      },
    },
    required: ["yaml"],
    additionalProperties: false,
  },
  annotations: {
    title: "Validate factory.yaml",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const args = readArguments(input);
    if (!args.ok) return args;

    const yaml = readString(args.args, "yaml", { required: true });
    if (!yaml.ok) return yaml;

    const tooLarge = checkInputBytes(yaml.value, MAX_INPUT_BYTES, "yaml");
    if (tooLarge) return tooLarge;

    if (!yaml.value.trim()) {
      return fail("yaml must not be empty.", { field: "yaml" });
    }

    const result = validateFactoryYaml(yaml.value);
    return ok(
      {
        valid: result.ok,
        specVersion: result.specVersion,
        findings: result.findings,
        counts: result.counts,
        stats: result.stats,
        companionFiles: result.companionFiles,
        report: result.report,
      },
      {
        valid: result.ok,
        errors: result.counts.errors,
        warnings: result.counts.warnings,
        stages: result.stats.stages,
        gates: result.stats.gates,
      },
    );
  },
};
