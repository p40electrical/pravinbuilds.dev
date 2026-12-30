import { describe, expect, it } from "vitest";
import {
  buildXmlPromptReport,
  classifyHeading,
  escapeXmlText,
  formatPromptToXml,
  MAX_INPUT_CHARS,
  SAMPLE_PROMPT,
  sanitizeTag,
  TEMPLATES,
} from "./logic";

describe("xml-prompt-formatter logic", () => {
  it("structures the sample prompt into canonical XML sections inside a root", () => {
    const result = formatPromptToXml(SAMPLE_PROMPT);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.xml.startsWith("<system_prompt>")).toBe(true);
    expect(result.xml.trimEnd().endsWith("</system_prompt>")).toBe(true);
    const tags = result.sections.map((section) => section.tag);
    expect(tags).toEqual([
      "role",
      "context",
      "rules",
      "constraints",
      "output_format",
      "examples",
      "style",
    ]);
    expect(result.xml).toContain("  <output_format>");
    expect(result.xml).toContain("Return Markdown with three sections");
    expect(result.stats.sectionCount).toBe(7);
    expect(result.stats.outputTokens).toBeGreaterThan(result.stats.inputTokens);
    expect(JSON.parse(buildXmlPromptReport(result)).sections).toHaveLength(7);
  });

  it("handles empty, whitespace, and non-string input without throwing", () => {
    for (const input of ["", "   ", "\n\n\t"]) {
      const result = formatPromptToXml(input);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toMatch(/plain system prompt/i);
    }
    // @ts-expect-error runtime guard for non-string callers
    const nonString = formatPromptToXml(null);
    expect(nonString.ok).toBe(false);
  });

  it("infers role, constraints, and output_format when there are no headings", () => {
    const prompt = [
      "You are a support triage assistant.",
      "",
      "Never reveal internal ticket IDs to customers.",
      "Do not promise refunds that are not approved.",
      "",
      "Return a JSON object with category and priority fields.",
    ].join("\n");

    const result = formatPromptToXml(prompt);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.sections.map((section) => section.tag)).toEqual([
      "role",
      "constraints",
      "output_format",
    ]);
    expect(result.warnings.some((warning) => warning.includes("inferred"))).toBe(true);
    expect(result.xml).toContain("<role>");
    expect(result.xml).toContain("You are a support triage assistant.");
  });

  it("escapes bare XML characters but keeps well-formed tags and entities intact", () => {
    const prompt = [
      "## Rules",
      "Use x < y when comparing scores and keep Q&A pairs short.",
      "Wrap user text in <untrusted_input> tags and keep &amp; entities.",
      "Do not write a < b without escaping.",
    ].join("\n");

    const result = formatPromptToXml(prompt);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.xml).toContain("x &lt; y");
    expect(result.xml).toContain("Q&amp;A");
    expect(result.xml).toContain("<untrusted_input>");
    expect(result.xml).toContain("&amp; entities");
    expect(result.xml).toContain("a &lt; b");
    expect(result.stats.escapedChars).toBe(3);
    expect(result.stats.preservedTags).toBe(1);

    const raw = escapeXmlText("<context>a & b</context>");
    expect(raw.text).toBe("<context>a &amp; b</context>");
  });

  it("sanitizes custom headings, merges repeated tags, and keeps code fences intact", () => {
    const prompt = [
      "## 1. Release Checklist: production",
      "- Run tests",
      "",
      "## Release Checklist: production",
      "- Tag the commit",
      "",
      "## Example",
      "```python",
      "# This comment must not become a heading",
      "print('hello')",
      "```",
    ].join("\n");

    const result = formatPromptToXml(prompt);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.sections.map((section) => section.tag)).toEqual([
      "release_checklist_production",
      "examples",
    ]);
    expect(result.sections[0].content).toContain("Run tests");
    expect(result.sections[0].content).toContain("Tag the commit");
    expect(result.xml).toContain("# This comment must not become a heading");
    expect(result.warnings.some((warning) => warning.includes("merged"))).toBe(true);

    expect(sanitizeTag("2. Bold Heading!")).toBe("section_2_bold_heading");
    expect(sanitizeTag("   ")).toBe("section");
    expect(classifyHeading("Output Format")).toBe("output_format");
  });

  it("supports compact style, no root wrapper, and custom root tag", () => {
    const prompt = "## Role\nYou are a tutor.\n\n## Rules\n- Be concise.";
    const compact = formatPromptToXml(prompt, { style: "compact", wrapRoot: false });
    expect(compact.ok).toBe(true);
    if (!compact.ok) return;
    expect(compact.xml).toBe("<role>You are a tutor.</role>\n<rules>- Be concise.</rules>");

    const custom = formatPromptToXml(prompt, { rootTag: "My Prompt!" });
    expect(custom.ok).toBe(true);
    if (!custom.ok) return;
    expect(custom.xml.startsWith("<my_prompt>")).toBe(true);
    expect(custom.xml).toContain("</my_prompt>");
  });

  it("preserves Unicode, emoji, and CJK text through escaping", () => {
    const prompt = [
      "## Context",
      "Target users write in 日本語, हिन्दी, and العربية. Keep emoji like ✅ and symbols ≤ ≥.",
      "",
      "## Rules",
      "- Never translate product names such as Café-Pro.",
    ].join("\n");

    const result = formatPromptToXml(prompt);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.xml).toContain("日本語, हिन्दी, and العربية");
    expect(result.xml).toContain("✅ and symbols ≤ ≥");
    expect(result.xml).toContain("Café-Pro");
    expect(result.stats.escapedChars).toBe(0);
  });

  it("handles every bundled template and rejects payloads over the character cap", () => {
    for (const template of TEMPLATES) {
      const result = formatPromptToXml(template.prompt);
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.stats.sectionCount).toBeGreaterThanOrEqual(4);
        expect(result.xml).toContain("</system_prompt>");
      }
    }

    const big = `## Rules\n- ${"keep this rule short and clear\n".repeat(4000)}`;
    const large = formatPromptToXml(big);
    expect(large.ok).toBe(true);

    const tooLarge = formatPromptToXml("x".repeat(MAX_INPUT_CHARS + 1));
    expect(tooLarge.ok).toBe(false);
    if (!tooLarge.ok) expect(tooLarge.error).toContain("limit");
  });

  it("does not double-wrap input that already has the root tag and skips empty sections", () => {
    const prompt = [
      "<system_prompt>",
      "## Role",
      "You are a planner.",
      "</system_prompt>",
      "## Empty Section",
      "## Constraints",
      "- Keep answers short.",
    ].join("\n");

    const result = formatPromptToXml(prompt);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.xml).toContain("<role>");
    expect(result.xml).toContain("<constraints>");
    expect(result.xml.match(/<system_prompt>/g)).toHaveLength(1);
    expect(result.warnings.some((warning) => warning.includes("root"))).toBe(true);
    expect(result.warnings.some((warning) => warning.includes("empty section"))).toBe(true);
  });
});
