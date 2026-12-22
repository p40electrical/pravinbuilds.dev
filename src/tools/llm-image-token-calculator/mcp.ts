import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import {
  checkInputBytes,
  fail,
  ok,
  readArguments,
  readEnum,
  readInteger,
  readString,
} from "../../lib/mcp-contract.ts";
import {
  compareBudgets,
  DEFAULT_TARGET_LONG_EDGE,
  GEMINI_RESOLUTIONS,
  type GeminiResolution,
  MAX_DIMENSION,
  MAX_TARGET_LONG_EDGE,
  MAX_TEXT_CHARS,
  MIN_TARGET_LONG_EDGE,
  MODEL_IDS,
  type ModelId,
  type OpenAiDetail,
} from "./logic.ts";

const MAX_INPUT_BYTES = 65_536;
const DETAILS: readonly OpenAiDetail[] = ["auto", "low", "high", "original"];

export const toolDefinition: McpToolDefinition<string> = {
  name: "llm_image_token_calculator",
  slug: "llm-image-token-calculator",
  description:
    "Calculate exact image input tokens for Claude (standard and 4.7+ high-res), OpenAI GPT-6 Astra, GPT-5.4, GPT-5.1, and GPT-4o, and Gemini 3/4 from image width and height. Compares screenshot tokens with an estimated pasted-text token count and shows the counts after downsampling to a target long edge (default 1568 px).",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      width: {
        type: "integer",
        minimum: 1,
        maximum: MAX_DIMENSION,
        description: "Image width in pixels.",
      },
      height: {
        type: "integer",
        minimum: 1,
        maximum: MAX_DIMENSION,
        description: "Image height in pixels.",
      },
      model: {
        type: "string",
        enum: [...MODEL_IDS],
        default: "claude-high-res",
        description: "Model whose token count is highlighted as the selected result.",
      },
      detail: {
        type: "string",
        enum: [...DETAILS],
        default: "auto",
        description:
          "OpenAI detail level for OpenAI models: auto, low, high, or original (original on GPT-6 Astra and GPT-5.4 only).",
      },
      geminiResolution: {
        type: "string",
        enum: [...GEMINI_RESOLUTIONS],
        default: "high",
        description: "Gemini media_resolution level: low, medium, high, or ultra_high.",
      },
      text: {
        type: "string",
        description:
          "Optional text you would send instead of the screenshot. Token count is a local heuristic estimate.",
      },
      targetLongEdge: {
        type: "integer",
        minimum: MIN_TARGET_LONG_EDGE,
        maximum: MAX_TARGET_LONG_EDGE,
        default: DEFAULT_TARGET_LONG_EDGE,
        description: "Long edge in pixels for the downsample comparison. Defaults to 1568.",
      },
    },
    required: ["width", "height"],
    additionalProperties: false,
  },
  annotations: {
    title: "LLM Image Token Calculator",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const args = readArguments(input);
    if (!args.ok) return args;

    const width = readInteger(args.args, "width", {
      defaultValue: 0,
      min: 1,
      max: MAX_DIMENSION,
    });
    if (!width.ok) return width;
    if (width.value === 0) return fail('"width" is required.', { field: "width" });

    const height = readInteger(args.args, "height", {
      defaultValue: 0,
      min: 1,
      max: MAX_DIMENSION,
    });
    if (!height.ok) return height;
    if (height.value === 0) return fail('"height" is required.', { field: "height" });

    const model = readEnum<ModelId>(args.args, "model", MODEL_IDS, "claude-high-res");
    if (!model.ok) return model;

    const detail = readEnum<OpenAiDetail>(args.args, "detail", DETAILS, "auto");
    if (!detail.ok) return detail;

    const geminiResolution = readEnum<GeminiResolution>(
      args.args,
      "geminiResolution",
      GEMINI_RESOLUTIONS,
      "high",
    );
    if (!geminiResolution.ok) return geminiResolution;

    const targetLongEdge = readInteger(args.args, "targetLongEdge", {
      defaultValue: DEFAULT_TARGET_LONG_EDGE,
      min: MIN_TARGET_LONG_EDGE,
      max: MAX_TARGET_LONG_EDGE,
    });
    if (!targetLongEdge.ok) return targetLongEdge;

    const text = readString(args.args, "text", { maxLength: MAX_TEXT_CHARS });
    if (!text.ok) return text;
    const tooLarge = checkInputBytes(text.value, MAX_INPUT_BYTES, "text");
    if (tooLarge) return tooLarge;

    const result = compareBudgets({
      width: width.value,
      height: height.value,
      model: model.value,
      detail: detail.value,
      geminiResolution: geminiResolution.value,
      text: text.value,
      targetLongEdge: targetLongEdge.value,
    });
    if (!result.ok) {
      return fail(result.error, { field: result.field });
    }

    const { data } = result;
    const payload = {
      image: { width: data.width, height: data.height, megapixels: data.megapixels },
      selected: data.selected,
      models: data.models,
      text: data.text,
      downsample: data.downsample,
      reportText: data.reportText,
    };

    return ok(JSON.stringify(payload, null, 2), {
      selectedModel: data.selected.model,
      selectedTokens: data.selected.tokens,
      claudeHighRes: data.models.find((row) => row.model === "claude-high-res")?.tokens ?? 0,
      claudeStandard: data.models.find((row) => row.model === "claude-standard")?.tokens ?? 0,
      gpt6Astra: data.models.find((row) => row.model === "gpt-6-astra")?.tokens ?? 0,
      gemini3: data.models.find((row) => row.model === "gemini-3")?.tokens ?? 0,
      estimatedTextTokens: data.text.estimatedTokens,
      downsampleTokens: data.downsample.selected.tokens ?? 0,
    });
  },
};
