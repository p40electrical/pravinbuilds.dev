import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import {
  checkInputBytes,
  fail,
  ok,
  readArguments,
  readBoolean,
  readEnum,
  readString,
} from "../../lib/mcp-contract.ts";
import { formatJson } from "./logic.ts";

const MAX_INPUT_BYTES = 262_144;

export const toolDefinition: McpToolDefinition<string> = {
  name: "json_formatter",
  slug: "json-formatter",
  description:
    "Validate and format JSON text. Returns formatted JSON with key, line, and byte counts, or a syntax error with an exact line and column.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      json: {
        type: "string",
        description:
          "JSON text to validate and format. RFC 8259 only; comments and trailing commas are rejected.",
      },
      indent: {
        type: "integer",
        enum: [0, 2, 4],
        default: 2,
        description: "Spaces per nesting level. Use 0 to minify.",
      },
      sortKeys: {
        type: "boolean",
        default: false,
        description: "Sort object keys alphabetically at every depth.",
      },
    },
    required: ["json"],
    additionalProperties: false,
  },
  annotations: {
    title: "Format JSON",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const args = readArguments(input);
    if (!args.ok) return args;

    const json = readString(args.args, "json", { required: true });
    if (!json.ok) return json;

    const tooLarge = checkInputBytes(json.value, MAX_INPUT_BYTES, "json");
    if (tooLarge) return tooLarge;

    const indent = readEnum(args.args, "indent", [0, 2, 4] as const, 2);
    if (!indent.ok) return indent;

    const sortKeys = readBoolean(args.args, "sortKeys", false);
    if (!sortKeys.ok) return sortKeys;

    const result = formatJson(json.value, { indent: indent.value, sortKeys: sortKeys.value });
    if (!result.ok) {
      return fail(result.error, { line: result.line, column: result.column, field: "json" });
    }
    return ok(result.data, result.stats);
  },
};
