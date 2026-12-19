import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import {
  checkInputBytes,
  fail,
  ok,
  readArguments,
  readBoolean,
  readString,
} from "../../lib/mcp-contract.ts";
import { type ConversionSuccess, convertDateToTemporal } from "./logic.ts";

const MAX_INPUT_BYTES = 65_536;

export const toolDefinition: McpToolDefinition<ConversionSuccess> = {
  name: "date_to_temporal_converter",
  slug: "date-to-temporal-converter",
  description:
    "Convert legacy JavaScript Date and moment.js snippets to Temporal API code. Returns line-by-line rewrites, pitfall warnings with line and column numbers, and rewrite counts. Input is capped at 64 KB.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      input: {
        type: "string",
        description:
          "JavaScript or TypeScript snippet containing JavaScript Date or moment.js calls.",
      },
      timeZone: {
        type: "string",
        description:
          'IANA time zone used for local-time rewrites (for example "America/New_York"). Defaults to "UTC".',
        default: "UTC",
      },
      annotate: {
        type: "boolean",
        description: "Append short trailing // notes to rewritten lines. Defaults to true.",
        default: true,
      },
    },
    required: ["input"],
    additionalProperties: false,
  },
  annotations: {
    title: "Convert Date and moment.js code to Temporal",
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
      return fail('"input" must contain JavaScript Date or moment.js code.', { field: "input" });
    }

    const tooLarge = checkInputBytes(text.value, MAX_INPUT_BYTES, "input");
    if (tooLarge) return tooLarge;

    const timeZone = readString(args.args, "timeZone", { defaultValue: "UTC", maxLength: 64 });
    if (!timeZone.ok) return timeZone;

    const annotate = readBoolean(args.args, "annotate", true);
    if (!annotate.ok) return annotate;

    const result = convertDateToTemporal(text.value, {
      timeZone: timeZone.value,
      annotate: annotate.value,
    });
    if (!result.ok) {
      return fail(result.error, { line: result.line, column: result.column });
    }

    return ok(result, {
      timeZone: result.timeZone,
      changedLines: result.stats.changedLines,
      dateRewrites: result.stats.dateRewrites,
      momentRewrites: result.stats.momentRewrites,
      warningCount: result.stats.warningCount,
      temporalUses: result.stats.temporalUses,
    });
  },
};
