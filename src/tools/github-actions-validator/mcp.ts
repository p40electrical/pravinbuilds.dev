import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import { checkInputBytes, fail, ok, readArguments, readString } from "../../lib/mcp-contract.ts";
import { MAX_INPUT_BYTES, validateWorkflow } from "./logic.ts";

export const toolDefinition: McpToolDefinition<string> = {
  name: "github_actions_validator",
  slug: "github-actions-validator",
  description:
    "Validate GitHub Actions workflow YAML locally-equivalent in a pure parser: reports syntax errors with line and column (tabs in indentation, duplicate keys, unterminated quotes, colon-space in plain scalars, unsupported anchors and ! tags), then checks triggers and event filters, five-field POSIX cron schedules, permissions, job and step structure, reusable workflow references, action @ref pins, balanced ${{ }} expressions, matrix size, runner labels, and needs cycles. Returns structured issues plus a plain-text report.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      yaml: {
        type: "string",
        description:
          "Full contents of a GitHub Actions workflow YAML file (.github/workflows/*.yml), up to 262144 UTF-8 bytes.",
      },
    },
    required: ["yaml"],
    additionalProperties: false,
  },
  annotations: {
    title: "GitHub Actions Workflow Validator",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const argsResult = readArguments(input);
    if (!argsResult.ok) return argsResult;
    const args = argsResult.args;

    const yaml = readString(args, "yaml", { required: true });
    if (!yaml.ok) return yaml;

    const tooLarge = checkInputBytes(yaml.value, MAX_INPUT_BYTES, "yaml");
    if (tooLarge) return tooLarge;

    const result = validateWorkflow(yaml.value);
    if (!result.ok) {
      return fail(result.error, {
        code: result.code ?? "invalid_input",
        field: "yaml",
      });
    }

    return ok(JSON.stringify(result, null, 2), {
      valid: result.valid,
      errorCount: result.stats.errorCount,
      warningCount: result.stats.warningCount,
      jobCount: result.stats.jobCount,
      stepCount: result.stats.stepCount,
      eventCount: result.stats.eventCount,
      lineCount: result.stats.lineCount,
    });
  },
};
