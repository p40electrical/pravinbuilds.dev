import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import {
  checkInputBytes,
  fail,
  ok,
  readArguments,
  readBoolean,
  readString,
} from "../../lib/mcp-contract.ts";
import { convertMarkdown, MAX_INPUT_CHARS } from "./logic.ts";

const MAX_INPUT_BYTES = 131_072;

export const toolDefinition: McpToolDefinition<Record<string, unknown>> = {
  name: "markdown_to_confluence",
  slug: "markdown-to-confluence",
  description:
    "Convert Markdown tables and documents into Confluence or Jira wiki markup: || header rows, | data cells, escaped pipes and braces, links, inline code, lists, quotes, and {code} blocks. Reports line-numbered warnings for ragged rows and unclosed fences. Input is capped at 128 KB.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      markdown: {
        type: "string",
        description:
          "Markdown text containing one or more GFM tables and optional headings, lists, quotes, links, and fenced code blocks.",
      },
      tablesOnly: {
        type: "boolean",
        description:
          "When true, output only the converted tables and drop every other block. Defaults to false.",
        default: false,
      },
      escapeLiterals: {
        type: "boolean",
        description:
          "Escape literal { } [ ] in plain text so macros and links do not fire. Pipes are always escaped in table cells. Defaults to true.",
        default: true,
      },
      lineBreaks: {
        type: "boolean",
        description:
          "Convert <br>, hard breaks, and multi-line cells into the wiki line break (two backslashes). Defaults to true.",
        default: true,
      },
    },
    required: ["markdown"],
    additionalProperties: false,
  },
  annotations: {
    title: "Convert Markdown to Confluence wiki markup",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const args = readArguments(input);
    if (!args.ok) return args;

    const markdown = readString(args.args, "markdown", {
      required: true,
      maxLength: MAX_INPUT_CHARS,
    });
    if (!markdown.ok) return markdown;

    const tablesOnly = readBoolean(args.args, "tablesOnly", false);
    if (!tablesOnly.ok) return tablesOnly;

    const escapeLiterals = readBoolean(args.args, "escapeLiterals", true);
    if (!escapeLiterals.ok) return escapeLiterals;

    const lineBreaks = readBoolean(args.args, "lineBreaks", true);
    if (!lineBreaks.ok) return lineBreaks;

    const tooLarge = checkInputBytes(markdown.value, MAX_INPUT_BYTES, "markdown");
    if (tooLarge) return tooLarge;

    const result = convertMarkdown(markdown.value, {
      tablesOnly: tablesOnly.value,
      escapeLiterals: escapeLiterals.value,
      lineBreaks: lineBreaks.value,
    });

    if (!result.ok) {
      return fail(result.error, {
        code: "validation_error",
        field: "markdown",
        line: result.line,
        column: result.column,
      });
    }

    return ok(
      {
        output: result.output,
        warnings: result.warnings,
        stats: result.stats,
      },
      {
        tables: result.stats.tables,
        rows: result.stats.tableRows,
        cells: result.stats.tableCells,
        headings: result.stats.headings,
        codeBlocks: result.stats.codeBlocks,
        links: result.stats.links,
        warnings: result.warnings.length,
      },
    );
  },
};
