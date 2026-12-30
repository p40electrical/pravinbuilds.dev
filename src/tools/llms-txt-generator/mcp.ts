import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import {
  checkInputBytes,
  ok,
  readArguments,
  readBoolean,
  readEnum,
  readString,
} from "../../lib/mcp-contract.ts";
import { generateLlmsTxt, type LlmsTxtResult } from "./logic.ts";

const MAX_INPUT_BYTES = 131_072;

export const toolDefinition: McpToolDefinition<LlmsTxtResult> = {
  name: "llms_txt_generator",
  slug: "llms-txt-generator",
  description:
    "Generate a valid llms.txt or llms-full.txt Markdown file from a page list. Accepts URL | Title | Description | Section rows, Markdown link lists, or plain URLs; validates links, groups sections, removes duplicates, and keeps Optional last. Pages input is capped at 128 KB.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      pages: {
        type: "string",
        description:
          "Page list. One entry per line as `URL | Title | Description | Section`, a Markdown link list (`- [Title](URL): note`), or plain URLs. Optional `## Section` headings set the section for following lines.",
      },
      siteName: { type: "string", description: "Site or project name for the H1 heading." },
      summary: {
        type: "string",
        description: "One-sentence site summary for the blockquote under the H1.",
      },
      baseUrl: {
        type: "string",
        description: "Canonical base URL used to resolve relative paths, e.g. https://example.com.",
      },
      details: {
        type: "string",
        description: "Optional short paragraph of extra context placed under the blockquote.",
      },
      mode: {
        type: "string",
        enum: ["llms", "full"],
        description: "`llms` for the index file, `full` for expanded llms-full.txt blocks.",
        default: "llms",
      },
      groupBySection: { type: "boolean", default: true },
      normalizeTrailingSlash: { type: "boolean", default: true },
      dedupe: { type: "boolean", default: true },
      sortWithinSections: { type: "boolean", default: false },
    },
    required: ["pages", "siteName", "summary"],
    additionalProperties: false,
  },
  annotations: {
    title: "Generate llms.txt for website AI indexing",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const args = readArguments(input);
    if (!args.ok) return args;

    const pages = readString(args.args, "pages", { required: true });
    if (!pages.ok) return pages;
    const siteName = readString(args.args, "siteName", { required: true });
    if (!siteName.ok) return siteName;
    const summary = readString(args.args, "summary", { required: true });
    if (!summary.ok) return summary;
    const baseUrl = readString(args.args, "baseUrl", { defaultValue: "" });
    if (!baseUrl.ok) return baseUrl;
    const details = readString(args.args, "details", { defaultValue: "" });
    if (!details.ok) return details;
    const mode = readEnum(args.args, "mode", ["llms", "full"] as const, "llms");
    if (!mode.ok) return mode;
    const groupBySection = readBoolean(args.args, "groupBySection", true);
    if (!groupBySection.ok) return groupBySection;
    const normalizeTrailingSlash = readBoolean(args.args, "normalizeTrailingSlash", true);
    if (!normalizeTrailingSlash.ok) return normalizeTrailingSlash;
    const dedupe = readBoolean(args.args, "dedupe", true);
    if (!dedupe.ok) return dedupe;
    const sortWithinSections = readBoolean(args.args, "sortWithinSections", false);
    if (!sortWithinSections.ok) return sortWithinSections;

    if (!pages.value.trim()) {
      return { ok: false, error: '"pages" must contain at least one page entry.', field: "pages" };
    }
    const tooLarge = checkInputBytes(pages.value, MAX_INPUT_BYTES, "pages");
    if (tooLarge) return tooLarge;

    const result = generateLlmsTxt(pages.value, {
      siteName: siteName.value,
      baseUrl: baseUrl.value,
      summary: summary.value,
      details: details.value,
      mode: mode.value,
      groupBySection: groupBySection.value,
      normalizeTrailingSlash: normalizeTrailingSlash.value,
      dedupe: dedupe.value,
      sortWithinSections: sortWithinSections.value,
    });

    if (!result.ok) {
      return { ok: false, error: result.error, line: result.line, column: result.column };
    }

    return ok(result, {
      pageCount: result.stats.pageCount,
      sectionCount: result.stats.sectionCount,
      duplicateCount: result.stats.duplicateCount,
      invalidEntryCount: result.stats.invalidEntryCount,
      outputBytes: result.stats.outputBytes,
      estimatedTokens: result.stats.estimatedTokens,
    });
  },
};
