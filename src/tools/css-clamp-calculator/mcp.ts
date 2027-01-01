import type { McpFailure, McpToolDefinition } from "../../lib/mcp-contract.ts";
import { checkInputBytes, ok, readArguments, readEnum } from "../../lib/mcp-contract.ts";
import {
  buildClampCss,
  buildScale,
  buildScaleCss,
  type ClampInput,
  calculateClamp,
  type ScaleInput,
} from "./logic.ts";

const MAX_INPUT_BYTES = 8_192;

function readNumber(
  args: Record<string, unknown>,
  key: string,
  options: { defaultValue?: number },
): { ok: true; value: number } | McpFailure {
  const raw = args[key];
  if (raw === undefined || raw === null) {
    return { ok: true, value: options.defaultValue ?? 0 };
  }
  if (typeof raw !== "number" || !Number.isFinite(raw)) {
    return { ok: false, error: `"${key}" must be a finite number.`, field: key };
  }
  return { ok: true, value: raw };
}

const NUMBER_KEYS = [
  "minViewport",
  "maxViewport",
  "minSize",
  "maxSize",
  "baseMin",
  "baseMax",
  "ratioMin",
  "ratioMax",
  "rootFontSize",
] as const;

export const toolDefinition: McpToolDefinition<unknown> = {
  name: "css_clamp_calculator",
  slug: "css-clamp-calculator",
  description:
    "Generate a CSS clamp() fluid typography formula from viewport widths and px sizes, using rem + vw interpolation for zoom-safe scaling. Returns the clamp(), preferred calc(), linear interpolation values, a px ramp table, or a full H1-to-body type scale with CSS custom properties.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      mode: {
        type: "string",
        enum: ["single", "scale"],
        default: "single",
        description: "Return one clamp() value or a full modular type scale.",
      },
      minViewport: {
        type: "number",
        default: 375,
        minimum: 160,
        maximum: 10000,
        description: "Viewport width in px where the minimum size applies.",
      },
      maxViewport: {
        type: "number",
        default: 1440,
        minimum: 161,
        maximum: 10000,
        description: "Viewport width in px where the maximum size applies.",
      },
      minSize: {
        type: "number",
        minimum: 0.01,
        maximum: 2000,
        description: "Minimum size in px for single mode.",
      },
      maxSize: {
        type: "number",
        minimum: 0.01,
        maximum: 2000,
        description: "Maximum size in px for single mode.",
      },
      baseMin: {
        type: "number",
        minimum: 0.01,
        maximum: 2000,
        description: "Body text size in px at minViewport for scale mode.",
      },
      baseMax: {
        type: "number",
        minimum: 0.01,
        maximum: 2000,
        description: "Body text size in px at maxViewport for scale mode.",
      },
      ratioMin: {
        type: "number",
        minimum: 1,
        maximum: 2,
        description: "Modular scale ratio at minViewport for scale mode.",
      },
      ratioMax: {
        type: "number",
        minimum: 1,
        maximum: 2,
        description: "Modular scale ratio at maxViewport for scale mode.",
      },
      rootFontSize: {
        type: "number",
        default: 16,
        minimum: 8,
        maximum: 32,
        description: "Root font size in px used to convert sizes to rem.",
      },
      unitMode: {
        type: "string",
        enum: ["rem-vw", "px-vw"],
        default: "rem-vw",
        description: "Output unit for the clamp bounds and intercept.",
      },
    },
    required: [],
    additionalProperties: false,
  },
  annotations: {
    title: "Calculate CSS clamp()",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const args = readArguments(input);
    if (!args.ok) return args;

    const tooLarge = checkInputBytes(JSON.stringify(args.args), MAX_INPUT_BYTES, "arguments");
    if (tooLarge) return tooLarge;

    const mode = readEnum(args.args, "mode", ["single", "scale"] as const, "single");
    if (!mode.ok) return mode;

    const unitMode = readEnum(args.args, "unitMode", ["rem-vw", "px-vw"] as const, "rem-vw");
    if (!unitMode.ok) return unitMode;

    const numbers: Record<string, number | undefined> = {};
    for (const key of NUMBER_KEYS) {
      if (args.args[key] === undefined || args.args[key] === null) {
        numbers[key] = undefined;
        continue;
      }
      const value = readNumber(args.args, key, {});
      if (!value.ok) return value;
      numbers[key] = value.value;
    }

    if (mode.value === "scale") {
      const baseMin = numbers.baseMin ?? numbers.minSize;
      const baseMax = numbers.baseMax ?? numbers.maxSize;
      if (baseMin === undefined) {
        return { ok: false, error: '"baseMin" is required for scale mode.', field: "baseMin" };
      }
      if (baseMax === undefined) {
        return { ok: false, error: '"baseMax" is required for scale mode.', field: "baseMax" };
      }
      const scaleInput: ScaleInput = {
        minViewport: numbers.minViewport ?? 375,
        maxViewport: numbers.maxViewport ?? 1440,
        baseMin,
        baseMax,
        ratioMin: numbers.ratioMin ?? 1.2,
        ratioMax: numbers.ratioMax ?? 1.25,
        rootFontSize: numbers.rootFontSize,
        unitMode: unitMode.value,
      };
      const result = buildScale(scaleInput);
      if (!result.ok) return result;
      return ok(
        { ...result, css: buildScaleCss(result) },
        { mode: "scale", steps: result.steps.length, warnings: result.warnings.length },
      );
    }

    if (numbers.minSize === undefined) {
      return { ok: false, error: '"minSize" is required for single mode.', field: "minSize" };
    }
    if (numbers.maxSize === undefined) {
      return { ok: false, error: '"maxSize" is required for single mode.', field: "maxSize" };
    }
    const clampInput: ClampInput = {
      minViewport: numbers.minViewport ?? 375,
      maxViewport: numbers.maxViewport ?? 1440,
      minSize: numbers.minSize,
      maxSize: numbers.maxSize,
      rootFontSize: numbers.rootFontSize,
      unitMode: unitMode.value,
    };
    const result = calculateClamp(clampInput);
    if (!result.ok) return result;
    return ok(
      { ...result, css: buildClampCss(result) },
      { mode: "single", warnings: result.warnings.length, rampPoints: result.ramp.length },
    );
  },
};
