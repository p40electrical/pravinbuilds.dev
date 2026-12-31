import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import {
  checkInputBytes,
  fail,
  ok,
  readArguments,
  readBoolean,
  readString,
} from "../../lib/mcp-contract.ts";
import { type MinifyStats, minifyJson } from "./logic.ts";

const MAX_INPUT_BYTES = 262_144;

export const toolDefinition: McpToolDefinition<string> = {
  name: "json_token_minifier",
  slug: "json-token-minifier",
  description:
    "Minify JSON by stripping insignificant whitespace, optionally sorting keys or pruning null and empty values. Returns compact JSON plus byte, line, and estimated token savings, or a syntax error with line and column.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      json: {
        type: "string",
        description:
          "JSON text to minify. RFC 8259 only; comments and trailing commas are rejected.",
      },
      sortKeys: {
        type: "boolean",
        default: false,
        description: "Sort object keys with code-unit order at every depth.",
      },
      pruneEmpty: {
        type: "boolean",
        default: false,
        description: "Drop null, empty string, empty array, and empty object entries.",
      },
    },
    required: ["json"],
    additionalProperties: false,
  },
  annotations: {
    title: "Minify JSON for LLM prompts",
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

    const sortKeys = readBoolean(args.args, "sortKeys", false);
    if (!sortKeys.ok) return sortKeys;

    const pruneEmpty = readBoolean(args.args, "pruneEmpty", false);
    if (!pruneEmpty.ok) return pruneEmpty;

    const result = minifyJson(json.value, {
      sortKeys: sortKeys.value,
      pruneEmpty: pruneEmpty.value,
    });
    if (!result.ok) {
      return fail(result.error, { line: result.line, column: result.column, field: "json" });
    }

    const stats: MinifyStats = result.stats;
    return ok(result.data, {
      inputBytes: stats.inputBytes,
      outputBytes: stats.outputBytes,
      savedBytes: stats.savedBytes,
      savedPercent: stats.savedPercent,
      inputEstimatedTokens: stats.inputEstimatedTokens,
      outputEstimatedTokens: stats.outputEstimatedTokens,
      savedEstimatedTokens: stats.savedEstimatedTokens,
      prunedValues: stats.prunedValues,
    });
  },
};
