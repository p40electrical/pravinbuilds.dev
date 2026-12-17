import { describe, expect, it } from "vitest";
import {
  analyzePromptBloat,
  buildBloatReport,
  estimateTokens,
  normalizeRuleText,
  parsePrompt,
  SAMPLE_RULES,
} from "./logic";

describe("prompt-bloat-checker logic", () => {
  it("estimates tokens and handles empty input without throwing", () => {
    expect(estimateTokens("")).toBe(0);
    expect(estimateTokens("   \n\t ")).toBe(0);
    expect(estimateTokens("abcd")).toBe(1);
    expect(estimateTokens("abcde")).toBe(2);

    for (const input of ["", "   ", "\n\n"]) {
      const analysis = analyzePromptBloat(input);
      expect(analysis.ok).toBe(true);
      expect(analysis.summary.estimatedTokens).toBe(0);
      expect(analysis.summary.bloatLabel).toBe("empty");
      expect(analysis.findings).toEqual([]);
      expect(analysis.rules).toEqual([]);
    }
    expect(JSON.parse(buildBloatReport(analyzePromptBloat(""))).findings).toEqual([]);
  });

  it("splits headings, bullets, continuation lines, paragraphs, code, and comments", () => {
    const input = [
      "# House rules",
      "",
      "You are an expert engineer.",
      "",
      "## Code",
      "- First rule",
      "  continued on the next line",
      "- Second rule",
      "",
      "A standalone paragraph.",
      "",
      "```ts",
      "const value = 1;",
      "```",
      "<!-- old rule that should be removed from the file -->",
    ].join("\n");

    const parsed = parsePrompt(input);
    expect(parsed.lines).toBe(15);
    expect(parsed.rules.map((rule) => rule.kind)).toEqual([
      "paragraph",
      "bullet",
      "bullet",
      "paragraph",
    ]);
    expect(parsed.rules[1]).toMatchObject({
      line: 6,
      endLine: 7,
      section: "Code",
      text: "First rule continued on the next line",
    });
    expect(parsed.rules[2].line).toBe(8);
    expect(parsed.codeBlocks).toHaveLength(1);
    expect(parsed.codeBlocks[0]).toMatchObject({ line: 12, endLine: 14, lines: 1 });
    expect(parsed.comments).toHaveLength(1);

    const analysis = analyzePromptBloat(input);
    expect(analysis.codeBlocks).toHaveLength(1);
    expect(analysis.findings.some((finding) => finding.code === "commented-out-content")).toBe(
      true,
    );
    expect(analysis.findings.some((finding) => finding.code === "filler-phrases")).toBe(true);
  });

  it("normalizes markdown and stops singular/plural tokens from hiding duplicates", () => {
    expect(normalizeRuleText("**Always** `write` [tests](https://example.com)!")).toBe(
      "always write tests",
    );

    const analysis = analyzePromptBloat(
      [
        "- Always write unit tests for new features.",
        "- Make sure to write unit tests for every new feature you add.",
      ].join("\n"),
    );

    expect(analysis.summary.nearDuplicateCount).toBe(1);
    const finding = analysis.findings.find((item) => item.code === "near-duplicate-rule");
    expect(finding?.relatedLines).toEqual([1]);
    expect(finding?.line).toBe(2);
  });

  it("flags exact duplicate rules and keeps each later copy against the first", () => {
    const analysis = analyzePromptBloat(
      [
        "- Run the test suite before every commit.",
        "- Run the test suite before every commit.",
      ].join("\n"),
    );

    expect(analysis.summary.duplicateCount).toBe(1);
    expect(analysis.summary.duplicateTokens).toBeGreaterThan(0);
    const finding = analysis.findings.find((item) => item.code === "duplicate-rule");
    expect(finding?.line).toBe(2);
    expect(finding?.relatedLines).toEqual([1]);
  });

  it("reports opposite-polarity rules as conflicts instead of duplicates", () => {
    const analysis = analyzePromptBloat(
      ["- Use pnpm for dependency installs.", "- Never use pnpm for dependency installs."].join(
        "\n",
      ),
    );

    expect(analysis.summary.conflictCount).toBe(1);
    expect(analysis.summary.duplicateCount).toBe(0);
    expect(analysis.summary.nearDuplicateCount).toBe(0);
    const finding = analysis.findings.find((item) => item.code === "conflicting-rules");
    expect(finding?.line).toBe(2);
    expect(finding?.relatedLines).toEqual([1]);
  });

  it("groups three or more rules on one process topic into a cluster", () => {
    const analysis = analyzePromptBloat(
      [
        "- Always write tests for new features.",
        "- Run the unit tests before opening a pull request.",
        "- Add a Playwright e2e test for each new route.",
      ].join("\n"),
    );

    expect(analysis.summary.clusterCount).toBe(1);
    expect(analysis.clusters[0].category).toBe("testing");
    expect(analysis.clusters[0].ruleLines).toEqual([1, 2, 3]);
    expect(analysis.clusters[0].tokensSaved).toBeGreaterThan(0);
    expect(analysis.findings.some((finding) => finding.code === "rule-cluster")).toBe(true);
  });

  it("flags filler phrases and long rules with line numbers", () => {
    const longRule = `- Please make sure to carefully ${"review the changed files and explain every edit ".repeat(12)}`;
    const analysis = analyzePromptBloat(
      ["# Rules", "- Please remember to run the tests.", longRule].join("\n"),
    );

    const filler = analysis.findings.find((item) => item.code === "filler-phrases");
    expect(filler?.phrases).toEqual(expect.arrayContaining(["please", "remember to"]));
    expect(filler?.line).toBe(2);

    const longFinding = analysis.findings.find((item) => item.code === "long-rule");
    expect(longFinding?.line).toBe(3);
    expect(analysis.summary.longRuleCount).toBe(1);
  });

  it("flags long embedded code blocks but does not scan them as rules", () => {
    const code = Array.from({ length: 14 }, (_, index) => `const value${index} = ${index};`).join(
      "\n",
    );
    const analysis = analyzePromptBloat(`# Rules\n\n\`\`\`ts\n${code}\n\`\`\`\n\n- Keep it short.`);

    const blockFinding = analysis.findings.find((item) => item.code === "embedded-code-block");
    expect(blockFinding?.level).toBe("info");
    expect(analysis.summary.embeddedBlockCount).toBe(1);
    expect(analysis.rules).toHaveLength(1);
    expect(analysis.rules[0].line).toBe(20);
  });

  it("warns about large files and reports context budgets", () => {
    const big = Array.from(
      { length: 130 },
      (_, index) => `- Rule number ${index} explains how the project handles something specific.`,
    ).join("\n");
    const analysis = analyzePromptBloat(big);

    expect(analysis.summary.estimatedTokens).toBeGreaterThan(2000);
    expect(analysis.budgets.map((budget) => budget.windowTokens)).toEqual([
      8000, 32000, 128000, 200000,
    ]);
    expect(analysis.budgets[0].sharePercent).toBeGreaterThan(25);
    expect(analysis.findings.some((finding) => finding.code === "large-file")).toBe(true);
  });

  it("analyses the sample with duplicates, conflicts, filler, clusters, and code", () => {
    const analysis = analyzePromptBloat(SAMPLE_RULES);

    expect(analysis.summary.ruleCount).toBeGreaterThan(15);
    expect(analysis.summary.duplicateCount).toBeGreaterThanOrEqual(2);
    expect(analysis.summary.conflictCount).toBeGreaterThanOrEqual(1);
    expect(analysis.summary.fillerRuleCount).toBeGreaterThanOrEqual(2);
    expect(analysis.summary.clusterCount).toBeGreaterThanOrEqual(2);
    expect(analysis.summary.embeddedBlockCount).toBe(1);
    expect(analysis.summary.commentedBlockCount).toBe(1);
    expect(analysis.summary.potentialSavingsTokens).toBeGreaterThan(0);
    expect(analysis.summary.bloatIndex).toBeGreaterThan(40);
    expect(analysis.summary.bloatLabel).toBe("heavy");
    expect(analysis.headline).toContain("tokens");

    const report = buildBloatReport(analysis);
    expect(report).toBe(buildBloatReport(analysis));
    const parsedReport = JSON.parse(report);
    expect(parsedReport.findings.length).toBe(analysis.findings.length);
    expect(parsedReport.rules.length).toBe(analysis.rules.length);
    expect(analysis.findings.every((finding) => finding.id.startsWith("finding-"))).toBe(true);
  });

  it("handles Unicode, unclosed fences, CRLF input, and caps huge rule lists", () => {
    const unicode = analyzePromptBloat(
      "# ルール\n- テストを書く\n- Écrire des tests unitaires ✓\n",
    );
    expect(unicode.summary.ruleCount).toBe(2);
    expect(unicode.summary.characters).toBeGreaterThan(0);

    const unclosed = analyzePromptBloat("# Rules\n\n```js\nconst a = 1;\nconst b = 2;");
    expect(unclosed.codeBlocks).toHaveLength(1);
    expect(unclosed.notes.join(" ")).toContain("never closed");

    const bangComment = analyzePromptBloat("<!-- retired rule --!>\n- Keep tests.");
    expect(bangComment.rules).toHaveLength(1);
    expect(bangComment.rules[0].text).toBe("Keep tests.");

    const crlf = analyzePromptBloat("# Rules\r\n\r\n- Run the tests.\r\n- Run the tests.\r\n");
    expect(crlf.summary.duplicateCount).toBe(1);
    expect(crlf.rules[0].line).toBe(3);

    const many = Array.from(
      { length: 700 },
      (_, index) => `- Unique rule ${index} about topic-${index}.`,
    ).join("\n");
    const capped = analyzePromptBloat(many);
    expect(capped.rules).toHaveLength(500);
    expect(capped.notes.join(" ")).toContain("first 500");
  });
});
