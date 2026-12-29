import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import { checkInputBytes, ok, readArguments, readString } from "../../lib/mcp-contract.ts";
import { MAX_INPUT_BYTES, type ValidationReport, validateMcpSchemaDefinition } from "./logic.ts";

export const toolDefinition: McpToolDefinition<ValidationReport> = {
  name: "mcp_schema_validator",
  slug: "mcp-schema-validator",
  description:
    "Validate an MCP tool definition, a tools/list array, or a bare JSON Schema inputSchema against the Model Context Protocol and JSON Schema Draft 2020-12 rules. Reports errors, warnings, suggestions, JSON paths, and sample arguments. Input is capped at 256 KB.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      input: {
        type: "string",
        description:
          "JSON text containing one MCP tool definition, an array of tools, a { tools: [...] } or result.tools wrapper, or a bare inputSchema object.",
      },
    },
    required: ["input"],
    additionalProperties: false,
  },
  annotations: {
    title: "Validate MCP tool JSON Schema",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const args = readArguments(input);
    if (!args.ok) return args;

    const text = readString(args.args, "input", { required: true });
    if (!text.ok) return text;
    if (!text.value.trim()) {
      return {
        ok: false,
        error: '"input" must contain a JSON tool definition, tools list, or schema.',
        field: "input",
      };
    }

    const tooLarge = checkInputBytes(text.value, MAX_INPUT_BYTES, "input");
    if (tooLarge) return tooLarge;

    const report = validateMcpSchemaDefinition(text.value);
    return ok(report, {
      valid: report.valid,
      mode: report.mode,
      score: report.summary.score,
      errors: report.summary.errors,
      warnings: report.summary.warnings,
      suggestions: report.summary.suggestions,
      toolCount: report.summary.toolCount,
    });
  },
};
