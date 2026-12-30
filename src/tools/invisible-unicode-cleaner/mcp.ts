import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import {
  checkInputBytes,
  fail,
  ok,
  readArguments,
  readBoolean,
  readString,
} from "../../lib/mcp-contract.ts";
import {
  type CleanOptions,
  type CleanStats,
  cleanInvisibleText,
  DEFAULT_OPTIONS,
  type DetectedChar,
  MAX_INPUT_BYTES,
} from "./logic.ts";

export interface InvisibleCleanerMcpOutput {
  cleaned: string;
  detected: DetectedChar[];
  report: string;
  stats: CleanStats;
}

export const toolDefinition: McpToolDefinition<InvisibleCleanerMcpOutput> = {
  name: "invisible_unicode_cleaner",
  slug: "invisible-unicode-cleaner",
  description:
    "Scan and clean pasted text for invisible Unicode characters. Detects zero-width spaces, BOMs, soft hyphens, Hangul fillers, bidi controls (Trojan Source), variation selectors, tag characters, non-breaking spaces, smart quotes, dashes, and non-LF line endings, with counts, first line and column, and optional normalization toggles. Returns cleaned text, the detected code-point list, a plain-text report, and byte/character stats.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      text: {
        type: "string",
        description:
          "Text to scan and clean, up to 262144 UTF-8 bytes. Invisible and watermark characters are reported before removal.",
      },
      options: {
        type: "object",
        description:
          "Optional cleanup toggles. Defaults: zero-width, watermarks, bidi controls, and spaces on; typography and line endings off.",
        properties: {
          removeZeroWidth: {
            type: "boolean",
            default: DEFAULT_OPTIONS.removeZeroWidth,
            description: "Remove zero-width, format, filler, and invisible operator characters.",
          },
          removeWatermarks: {
            type: "boolean",
            default: DEFAULT_OPTIONS.removeWatermarks,
            description:
              "Remove variation selectors (U+FE00-FE0F, U+E0100-E01EF) and tag characters (U+E0000-E007F).",
          },
          removeBidiControls: {
            type: "boolean",
            default: DEFAULT_OPTIONS.removeBidiControls,
            description: "Remove bidi control characters such as U+202E and U+2066-U+2069.",
          },
          normalizeSpaces: {
            type: "boolean",
            default: DEFAULT_OPTIONS.normalizeSpaces,
            description: "Replace non-breaking and typographic spaces with a plain space.",
          },
          normalizeTypography: {
            type: "boolean",
            default: DEFAULT_OPTIONS.normalizeTypography,
            description: "Convert smart quotes, dashes, minus sign, and ellipsis to ASCII.",
          },
          normalizeLineEndings: {
            type: "boolean",
            default: DEFAULT_OPTIONS.normalizeLineEndings,
            description: "Convert CRLF, CR, U+2028, and U+2029 line breaks to LF.",
          },
        },
        additionalProperties: false,
      },
    },
    required: ["text"],
    additionalProperties: false,
  },
  annotations: {
    title: "Invisible Unicode & AI Watermark Cleaner",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const argsResult = readArguments(input);
    if (!argsResult.ok) return argsResult;
    const args = argsResult.args;

    const text = readString(args, "text", { required: true });
    if (!text.ok) return text;

    const tooLarge = checkInputBytes(text.value, MAX_INPUT_BYTES, "text");
    if (tooLarge) return tooLarge;

    const options: Partial<CleanOptions> = {};
    if (args.options !== undefined && args.options !== null) {
      const optionArgs = readArguments(args.options);
      if (!optionArgs.ok) {
        return fail('"options" must be a JSON object.', { field: "options" });
      }
      const keys: (keyof CleanOptions)[] = [
        "removeZeroWidth",
        "removeWatermarks",
        "removeBidiControls",
        "normalizeSpaces",
        "normalizeTypography",
        "normalizeLineEndings",
      ];
      for (const key of keys) {
        const value = readBoolean(optionArgs.args, key, DEFAULT_OPTIONS[key]);
        if (!value.ok) return fail(`options.${value.error}`, { field: `options.${key}` });
        options[key] = value.value;
      }
    }

    const result = cleanInvisibleText(text.value, options);
    if (!result.ok) {
      return fail(result.error, { code: result.code, field: "text" });
    }

    return ok(
      {
        cleaned: result.cleaned,
        detected: result.detected,
        report: result.report,
        stats: result.stats,
      },
      {
        removedCount: result.stats.removedCount,
        replacedCount: result.stats.replacedCount,
        keptCount: result.stats.keptCount,
        flaggedCount: result.stats.flaggedCount,
        distinctCodePoints: result.detected.length,
      },
    );
  },
};
