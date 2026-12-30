import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import {
  checkInputBytes,
  ok,
  readArguments,
  readBoolean,
  readEnum,
  readString,
} from "../../lib/mcp-contract.ts";
import {
  formatPromptToXml,
  type XmlPromptOptions,
  type XmlPromptStyle,
  type XmlPromptSuccess,
} from "./logic.ts";

const MAX_INPUT_BYTES = 131_072;
const STYLES: readonly XmlPromptStyle[] = ["pretty", "compact"];

export const toolDefinition: McpToolDefinition<XmlPromptSuccess> = {
  name: "xml_prompt_formatter",
  slug: "xml-prompt-formatter",
  description:
    "Convert a plain system prompt into XML-structured tags for Claude and Gemini. Classifies sections into role, context, rules, constraints, output_format, and examples, escapes bare XML characters, and reports token overhead. Input is capped at 128 KB.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      input: {
        type: "string",
        description:
          "Plain-text system prompt, optionally with Markdown headings or bold labels that mark sections.",
      },
      style: {
        type: "string",
        enum: ["pretty", "compact"],
        default: "pretty",
        description: "Pretty prints indented tags; compact keeps one tag per paragraph block.",
      },
      wrapRoot: {
        type: "boolean",
        default: true,
        description: "Wrap all sections in a <system_prompt> root element.",
      },
      rootTag: {
        type: "string",
        default: "system_prompt",
        description: "Root tag name when wrapRoot is true.",
      },
      escapeMarkup: {
        type: "boolean",
        default: true,
        description: "Escape bare < and & characters while keeping well-formed tags intact.",
      },
    },
    required: ["input"],
    additionalProperties: false,
  },
  annotations: {
    title: "Format a plain system prompt as XML tags",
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
      return {
        ok: false,
        error: '"input" must contain a plain system prompt.',
        field: "input",
      };
    }

    const tooLarge = checkInputBytes(text.value, MAX_INPUT_BYTES, "input");
    if (tooLarge) return tooLarge;

    const style = readEnum(args.args, "style", STYLES, "pretty");
    if (!style.ok) return style;
    const wrapRoot = readBoolean(args.args, "wrapRoot", true);
    if (!wrapRoot.ok) return wrapRoot;
    const escapeMarkup = readBoolean(args.args, "escapeMarkup", true);
    if (!escapeMarkup.ok) return escapeMarkup;
    const rootTag = readString(args.args, "rootTag", { defaultValue: "system_prompt" });
    if (!rootTag.ok) return rootTag;

    const options: XmlPromptOptions = {
      style: style.value,
      wrapRoot: wrapRoot.value,
      rootTag: rootTag.value,
      escapeMarkup: escapeMarkup.value,
    };
    const result = formatPromptToXml(text.value, options);
    if (!result.ok) {
      return { ok: false, error: result.error, field: "input" };
    }

    return ok(result, {
      sectionCount: result.stats.sectionCount,
      inputTokens: result.stats.inputTokens,
      outputTokens: result.stats.outputTokens,
      escapedChars: result.stats.escapedChars,
      warnings: result.warnings,
    });
  },
};
