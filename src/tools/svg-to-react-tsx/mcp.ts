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
import {
  type A11yMode,
  type ConvertSuccess,
  convertSvgToTsx,
  type OutputLanguage,
} from "./logic.ts";

const MAX_INPUT_BYTES = 65_536;

export const toolDefinition: McpToolDefinition<ConvertSuccess> = {
  name: "svg_to_react_tsx",
  slug: "svg-to-react-tsx",
  description:
    "Convert raw SVG markup into a typed React TSX or JSX component. Maps SVG attributes to JSX names, optionally switches colors to currentColor, prefixes ids, adds accessible aria-hidden or role=img markup, and returns the code with notices. Input is capped at 64 KB.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      input: {
        type: "string",
        description: "Raw SVG markup: one <svg> document or several roots to convert in one call.",
      },
      componentName: {
        type: "string",
        description: 'PascalCase component name such as "ArrowRightIcon". Defaults to "Icon".',
        default: "Icon",
      },
      language: {
        type: "string",
        enum: ["tsx", "jsx"],
        description: 'Output language: "tsx" with SVGProps types or "jsx" without types.',
        default: "tsx",
      },
      accessibility: {
        type: "string",
        enum: ["decorative", "label", "none"],
        description:
          'Accessibility mode: "decorative" adds aria-hidden="true", "label" adds role="img", aria-label={title}, and a <title> child, "none" keeps the source attributes.',
        default: "decorative",
      },
      currentColor: {
        type: "boolean",
        description: "Replace fill and stroke color values with currentColor. Defaults to false.",
        default: false,
      },
      forwardRef: {
        type: "boolean",
        description: "Wrap the component in React.forwardRef with a ref prop. Defaults to false.",
        default: false,
      },
      stripSize: {
        type: "boolean",
        description:
          "Remove root width and height so the icon scales from its viewBox. Defaults to true.",
        default: true,
      },
      prefixIds: {
        type: "boolean",
        description:
          "Prefix ids and matching url(#id), href, xlink:href references with the component name. Defaults to true.",
        default: true,
      },
    },
    required: ["input"],
    additionalProperties: false,
  },
  annotations: {
    title: "Convert SVG to a React TSX component",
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
      return fail('"input" must contain SVG markup with an <svg> root element.', {
        field: "input",
      });
    }

    const tooLarge = checkInputBytes(text.value, MAX_INPUT_BYTES, "input");
    if (tooLarge) return tooLarge;

    const componentName = readString(args.args, "componentName", {
      defaultValue: "Icon",
      maxLength: 64,
    });
    if (!componentName.ok) return componentName;

    const language = readEnum<OutputLanguage>(
      args.args,
      "language",
      ["tsx", "jsx"] as const,
      "tsx",
    );
    if (!language.ok) return language;

    const accessibility = readEnum<A11yMode>(
      args.args,
      "accessibility",
      ["decorative", "label", "none"] as const,
      "decorative",
    );
    if (!accessibility.ok) return accessibility;

    const currentColor = readBoolean(args.args, "currentColor", false);
    if (!currentColor.ok) return currentColor;

    const forwardRef = readBoolean(args.args, "forwardRef", false);
    if (!forwardRef.ok) return forwardRef;

    const stripSize = readBoolean(args.args, "stripSize", true);
    if (!stripSize.ok) return stripSize;

    const prefixIds = readBoolean(args.args, "prefixIds", true);
    if (!prefixIds.ok) return prefixIds;

    const result = convertSvgToTsx(text.value, {
      componentName: componentName.value,
      language: language.value,
      a11y: accessibility.value,
      currentColor: currentColor.value,
      forwardRef: forwardRef.value,
      stripSize: stripSize.value,
      prefixIds: prefixIds.value,
    });
    if (!result.ok) {
      return fail(result.error, { line: result.line, column: result.column, field: "input" });
    }

    return ok(result, {
      components: result.stats.components,
      elements: result.stats.elements,
      attributesConverted: result.stats.attributesConverted,
      idsPrefixed: result.stats.idsPrefixed,
      currentColorReplaced: result.stats.currentColorReplaced,
      lines: result.stats.lines,
    });
  },
};
