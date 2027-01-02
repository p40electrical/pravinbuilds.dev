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
import { convertPalette } from "./logic.ts";

const MAX_INPUT_BYTES = 16_384;

export const toolDefinition: McpToolDefinition<string> = {
  name: "hex_to_oklch",
  slug: "hex-to-oklch",
  description:
    "Convert a palette of HEX, RGB, or HSL colors to OKLCH CSS values. Accepts one color per line with optional `name | color` labels, and returns CSS custom properties (optionally with @supports HEX fallbacks and 50-950 shade ramps), an OKLCH list, or JSON. Input is capped at 16 KB and 500 colors.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      input: {
        type: "string",
        description:
          "Colors to convert, one per line. Supports #rgb, #rgba, #rrggbb, #rrggbbaa, rgb(), rgba(), hsl(), and hsla(). Prefix a line with `name | ` to set the CSS custom-property name; lines starting with // or ; are comments.",
      },
      format: {
        type: "string",
        enum: ["css", "oklch", "json"],
        default: "css",
        description:
          "Output format: CSS custom properties, a name: oklch() list, or JSON with numeric channels.",
      },
      hexFallback: {
        type: "boolean",
        default: false,
        description:
          "For CSS output, emit a :root HEX block plus an @supports (color: oklch(...)) block with the OKLCH values.",
      },
      shades: {
        type: "boolean",
        default: false,
        description:
          "Generate 11 shade steps (50-950) per color at fixed OKLCH lightness targets, clamping chroma to the sRGB gamut.",
      },
    },
    required: ["input"],
    additionalProperties: false,
  },
  annotations: {
    title: "Convert HEX and RGB colors to OKLCH CSS",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const args = readArguments(input);
    if (!args.ok) return args;

    const value = readString(args.args, "input", { required: true });
    if (!value.ok) return value;
    if (!value.value.trim()) {
      return fail('"input" must contain at least one HEX, RGB, or HSL color.', { field: "input" });
    }

    const tooLarge = checkInputBytes(value.value, MAX_INPUT_BYTES, "input");
    if (tooLarge) return tooLarge;

    const format = readEnum(args.args, "format", ["css", "oklch", "json"] as const, "css");
    if (!format.ok) return format;

    const hexFallback = readBoolean(args.args, "hexFallback", false);
    if (!hexFallback.ok) return hexFallback;

    const shades = readBoolean(args.args, "shades", false);
    if (!shades.ok) return shades;

    const result = convertPalette(value.value, {
      format: format.value,
      hexFallback: hexFallback.value,
      shades: shades.value,
    });
    if (!result.ok) {
      return fail(result.error, { line: result.line, field: "input" });
    }

    return ok(result.output, {
      colors: result.stats.colors,
      issues: result.stats.issues,
      shadesPerColor: result.stats.shadesPerColor,
      format: result.format,
      hexFallback: result.hexFallback,
      shades: result.shades,
    });
  },
};
