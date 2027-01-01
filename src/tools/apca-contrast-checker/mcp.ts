import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import {
  checkCombinedInputBytes,
  fail,
  ok,
  readArguments,
  readInteger,
  readString,
} from "../../lib/mcp-contract.ts";
import {
  analyzePair,
  auditBatch,
  type BatchResult,
  type ContrastAnalysis,
  MAX_FONT_SIZE,
  MAX_FONT_WEIGHT,
  MAX_INPUT_BYTES,
  MIN_FONT_SIZE,
  MIN_FONT_WEIGHT,
} from "./logic.ts";

interface ContrastOutput {
  analysis: ContrastAnalysis;
  batch: BatchResult;
}

export const toolDefinition: McpToolDefinition<ContrastOutput> = {
  name: "apca_contrast_checker",
  slug: "apca-contrast-checker",
  description:
    "Check a text and background color pair with APCA Lc (APCA-W3 0.0.98G-4g) and WCAG 2.1 contrast ratio. Accepts hex, rgb(), or hsl(); uses font size and weight for WCAG large-text and APCA targets; optionally audits a batch of palette lines.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      text: {
        type: "string",
        description: "Text color as hex, rgb()/rgba(), hsl()/hsla(), or a CSS color name.",
      },
      background: {
        type: "string",
        description: "Opaque background color as hex, rgb()/rgba(), hsl()/hsla(), or a name.",
      },
      fontSizePx: {
        type: "integer",
        minimum: MIN_FONT_SIZE,
        maximum: MAX_FONT_SIZE,
        default: 16,
        description: "Font size in CSS pixels. Selects the APCA target and WCAG large-text rule.",
      },
      fontWeight: {
        type: "integer",
        minimum: MIN_FONT_WEIGHT,
        maximum: MAX_FONT_WEIGHT,
        default: 400,
        description: "Font weight from 100 to 900. Bold at 18.66px and up counts as large text.",
      },
      batch: {
        type: "string",
        default: "",
        description:
          "Optional palette list, one pair per line: label | text | background, or text on background. Comments start with // or ;.",
      },
    },
    required: ["text", "background"],
    additionalProperties: false,
  },
  annotations: {
    title: "Check APCA and WCAG contrast for dark mode colors",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(rawInput) {
    const args = readArguments(rawInput);
    if (!args.ok) return args;

    const text = readString(args.args, "text", { required: true });
    if (!text.ok) return text;

    const background = readString(args.args, "background", { required: true });
    if (!background.ok) return background;

    const fontSizePx = readInteger(args.args, "fontSizePx", {
      defaultValue: 16,
      min: MIN_FONT_SIZE,
      max: MAX_FONT_SIZE,
    });
    if (!fontSizePx.ok) return fontSizePx;

    const fontWeight = readInteger(args.args, "fontWeight", {
      defaultValue: 400,
      min: MIN_FONT_WEIGHT,
      max: MAX_FONT_WEIGHT,
    });
    if (!fontWeight.ok) return fontWeight;

    const batch = readString(args.args, "batch", { defaultValue: "" });
    if (!batch.ok) return batch;

    const tooLarge = checkCombinedInputBytes(
      [
        { field: "text", value: text.value },
        { field: "background", value: background.value },
        { field: "batch", value: batch.value },
      ],
      MAX_INPUT_BYTES,
    );
    if (tooLarge) return tooLarge;

    const pair = analyzePair(text.value, background.value, {
      fontSizePx: fontSizePx.value,
      fontWeight: fontWeight.value,
    });
    if (!pair.ok) return fail(pair.error, { field: pair.field });

    const batchResult = auditBatch(batch.value, {
      fontSizePx: fontSizePx.value,
      fontWeight: fontWeight.value,
    });

    return ok(
      { analysis: pair.analysis, batch: batchResult },
      {
        lc: pair.analysis.lc,
        wcagRatio: pair.analysis.wcagRatio,
        polarity: pair.analysis.polarity,
        textRole: pair.analysis.textRole,
        passesApcaMin: pair.analysis.passesApcaMin,
        batchRows: batchResult.rows.length,
        batchIssues: batchResult.issues.length,
      },
    );
  },
};
