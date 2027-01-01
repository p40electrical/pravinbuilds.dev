import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import {
  checkCombinedInputBytes,
  fail,
  ok,
  readArguments,
  readEnum,
  readString,
} from "../../lib/mcp-contract.ts";
import {
  type ConversionStats,
  type ConversionWarning,
  type ConvertMode,
  type CssUnit,
  convertTailwindToCss,
  type ElementMapping,
  MAX_INPUT_BYTES,
} from "./logic.ts";

const MODES: readonly ConvertMode[] = ["class-list", "html"];
const UNITS: readonly CssUnit[] = ["rem", "px"];

interface ConversionOutput {
  css: string;
  warnings: ConversionWarning[];
  stats: ConversionStats;
  mappings: ElementMapping[];
}

export const toolDefinition: McpToolDefinition<ConversionOutput> = {
  name: "tailwind_to_css",
  slug: "tailwind-to-css",
  description:
    "Convert Tailwind utility classes or HTML/JSX snippets with class attributes into vanilla CSS. Maps spacing, flex, color tokens, hover/focus/dark variants, and sm-2xl media queries; reports unsupported classes with line and column.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      input: {
        type: "string",
        description:
          "Tailwind class list, or HTML/JSX markup when mode is html. Example: flex items-center gap-4 p-6 md:grid md:grid-cols-2",
      },
      mode: {
        type: "string",
        enum: ["class-list", "html"],
        default: "class-list",
        description:
          "class-list converts a single class list; html extracts class/className attributes.",
      },
      selector: {
        type: "string",
        default: "card",
        description: "CSS selector for class-list mode, for example card, .card, or #hero.",
      },
      unit: {
        type: "string",
        enum: ["rem", "px"],
        default: "rem",
        description: "Unit for theme scale values. Arbitrary values keep the unit you typed.",
      },
    },
    required: ["input"],
    additionalProperties: false,
  },
  annotations: {
    title: "Convert Tailwind to Vanilla CSS",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(rawInput) {
    const args = readArguments(rawInput);
    if (!args.ok) return args;

    const input = readString(args.args, "input", { required: true });
    if (!input.ok) return input;

    const mode = readEnum(args.args, "mode", MODES, "class-list");
    if (!mode.ok) return mode;

    const selector = readString(args.args, "selector", { defaultValue: "card" });
    if (!selector.ok) return selector;

    const unit = readEnum(args.args, "unit", UNITS, "rem");
    if (!unit.ok) return unit;

    const tooLarge = checkCombinedInputBytes(
      [
        { field: "input", value: input.value },
        { field: "selector", value: selector.value },
      ],
      MAX_INPUT_BYTES,
    );
    if (tooLarge) return tooLarge;

    const result = convertTailwindToCss(input.value, {
      mode: mode.value,
      selector: selector.value,
      unit: unit.value,
    });

    if (!result.ok) {
      return fail(result.error, {
        field: result.field,
        line: result.line,
        column: result.column,
      });
    }

    return ok(
      {
        css: result.data,
        warnings: result.warnings,
        stats: result.stats,
        mappings: result.mappings,
      },
      {
        rules: result.stats.rules,
        declarations: result.stats.declarations,
        unsupported: result.stats.unsupported,
      },
    );
  },
};
