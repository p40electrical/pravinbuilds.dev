import { describe, expect, it } from "vitest";
import {
  DEFAULT_OPTIONS,
  generateLlmsTxt,
  MAX_INPUT_BYTES,
  SAMPLE_OPTIONS,
  SAMPLE_PAGES,
} from "./logic";

const base = {
  siteName: "Acme",
  baseUrl: "https://acme.example",
  summary: "Product analytics for indie SaaS teams.",
};

describe("llms-txt-generator logic", () => {
  it("generates a spec-shaped llms.txt from the sample with trailing-slash dedupe", () => {
    const result = generateLlmsTxt(SAMPLE_PAGES, SAMPLE_OPTIONS);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.output.startsWith("# Acme Analytics\n\n> Privacy-first product analytics")).toBe(
      true,
    );
    expect(result.output).toContain(
      "\n## Overview\n\n- [Acme Analytics](https://acme-analytics.example/): ",
    );
    expect(result.output).toContain(
      "- [Pricing](https://acme-analytics.example/pricing/): Free up to 10k events",
    );
    expect(result.output).toContain(
      "- [Acme vs Plausible](https://acme-analytics.example/compare/plausible/): Feature and pricing comparison",
    );
    // Duplicate /pricing without trailing slash is removed and the ftp:// row is skipped.
    expect(result.stats.duplicateCount).toBe(1);
    expect(result.stats.invalidEntryCount).toBe(1);
    expect(result.output).not.toContain("ftp://");
    expect(
      result.output.match(/Pricing\]\(https:\/\/acme-analytics\.example\/pricing\/\)/g),
    ).toHaveLength(1);
    // Optional section stays last even though it was declared last in the sample.
    const overviewIndex = result.output.indexOf("## Overview");
    const compareIndex = result.output.indexOf("## Compare");
    const optionalIndex = result.output.indexOf("## Optional");
    expect(overviewIndex).toBeGreaterThan(-1);
    expect(compareIndex).toBeGreaterThan(overviewIndex);
    expect(optionalIndex).toBeGreaterThan(compareIndex);
    expect(result.output.endsWith("--\n")).toBe(false);
    expect(result.output.endsWith("\n")).toBe(true);
  });

  it("sorts Optional last even when the input declares it first", () => {
    const pages = [
      "## Optional",
      "- [Changelog](/changelog/): Release notes.",
      "## Docs",
      "- [Install](/docs/install/): Setup steps.",
    ].join("\n");
    const result = generateLlmsTxt(pages, base);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.output.indexOf("## Docs")).toBeLessThan(result.output.indexOf("## Optional"));
    expect(result.stats.optionalCount).toBe(1);
  });

  it("resolves relative URLs, derives titles, and keeps file-like URLs unchanged", () => {
    const pages = [
      "https://acme.example/llms.txt",
      "https://acme.example/blog/unusual_title-here",
      "/about",
      "https://acme.example/",
    ].join("\n");
    const result = generateLlmsTxt(pages, base);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.output).toContain("[Llms](https://acme.example/llms.txt)");
    expect(result.output).toContain(
      "[Unusual Title Here](https://acme.example/blog/unusual_title-here/)",
    );
    expect(result.output).toContain("[About](https://acme.example/about/)");
    expect(result.output).toContain("[acme.example](https://acme.example/)");
    expect(result.stats.derivedTitleCount).toBe(4);
    expect(result.stats.missingDescriptionCount).toBe(4);
  });

  it("turns off grouping, normalization, dedupe, and sorts titles when asked", () => {
    const pages = [
      "/zeta | Zeta Tool | Last alphabetically | Tools",
      "/alpha | alpha tool | First alphabetically | Tools",
      "/alpha/ | Alpha duplicate | Should stay when dedupe is off | Tools",
      "/files/report.pdf | Report | PDF link | Files",
    ].join("\n");
    const result = generateLlmsTxt(pages, {
      ...base,
      groupBySection: false,
      normalizeTrailingSlash: false,
      dedupe: false,
      sortWithinSections: true,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.stats.sectionCount).toBe(1);
    expect(result.output).toContain("## Pages");
    expect(result.output).not.toContain("## Tools");
    expect(result.output).toContain("https://acme.example/zeta");
    expect(result.output).not.toContain("https://acme.example/zeta/");
    expect(result.output).toContain("https://acme.example/files/report.pdf");
    expect(result.stats.duplicateCount).toBe(0);
    expect(result.stats.pageCount).toBe(4);
    const alphaFirst = result.output.indexOf("alpha tool");
    const alphaDuplicate = result.output.indexOf("Alpha duplicate");
    const zeta = result.output.indexOf("Zeta Tool");
    expect(alphaFirst).toBeGreaterThan(-1);
    expect(alphaDuplicate).toBeGreaterThan(-1);
    expect(alphaDuplicate).toBeLessThan(alphaFirst);
    expect(alphaFirst).toBeLessThan(zeta);
  });

  it("reports malformed input with line numbers and rejects missing metadata", () => {
    const blank = generateLlmsTxt("   \n", base);
    expect(blank.ok).toBe(false);
    if (!blank.ok) expect(blank.error).toContain("Add at least one page");

    const noName = generateLlmsTxt("/a | A", { baseUrl: "https://acme.example", summary: "x" });
    expect(noName.ok).toBe(false);
    if (!noName.ok) expect(noName.error).toContain("site name");

    const noSummary = generateLlmsTxt("/a | A", {
      siteName: "Acme",
      baseUrl: "https://acme.example",
    });
    expect(noSummary.ok).toBe(false);
    if (!noSummary.ok) expect(noSummary.error).toContain("summary");

    const badBase = generateLlmsTxt("/a | A", { ...base, baseUrl: "javascript:alert(1)" });
    expect(badBase.ok).toBe(false);
    if (!badBase.ok) expect(badBase.error).toContain("Base URL");

    const relativeWithoutBase = generateLlmsTxt("/a | A", {
      ...DEFAULT_OPTIONS,
      siteName: "Acme",
      summary: "Summary.",
    });
    expect(relativeWithoutBase.ok).toBe(false);
    if (!relativeWithoutBase.ok) {
      expect(relativeWithoutBase.issues[0]?.line).toBe(1);
      expect(relativeWithoutBase.issues[0]?.message).toContain("relative URL");
    }

    const mixed = generateLlmsTxt(
      [
        "/ok | Good | Fine | Docs",
        "not a url at all",
        "javascript:alert(1) | Bad | Bad | Docs",
      ].join("\n"),
      base,
    );
    expect(mixed.ok).toBe(true);
    if (!mixed.ok) return;
    expect(mixed.stats.pageCount).toBe(1);
    expect(mixed.stats.invalidEntryCount).toBe(2);
    expect(mixed.issues.find((issue) => issue.line === 2)?.severity).toBe("warning");
    expect(
      mixed.issues.some((issue) => issue.line === 3 && issue.message.includes("javascript:")),
    ).toBe(true);
  });

  it("keeps Unicode titles and descriptions and escapes link brackets", () => {
    const pages = [
      "/café/ | Café guide [日本語] — naïve | Résumé des options d’été 🚀 | Guides",
      "/docs/ | Docs | Plain ASCII | Docs",
    ].join("\n");
    const result = generateLlmsTxt(pages, base);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.output).toContain("Café guide \\[日本語\\] — naïve");
    expect(result.output).toContain("Résumé des options d’été 🚀");
    expect(result.output).toContain("https://acme.example/caf%C3%A9/");
    expect(result.output).not.toContain("[日本語](");
  });

  it("builds llms-full.txt blocks with heading links and description fallbacks", () => {
    const pages = [
      "/guide/ | Getting started | Install and configure.",
      "/empty/ | Empty page",
    ].join("\n");
    const result = generateLlmsTxt(pages, { ...base, mode: "full" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.output).toContain(
      "### [Getting started](https://acme.example/guide/)\n\nInstall and configure.",
    );
    expect(result.output).toContain("### [Empty page](https://acme.example/empty/)");
    expect(result.output).toContain("Add the full text of this page below this heading");
    expect(result.output.startsWith("# Acme\n\n> Product analytics")).toBe(true);
    expect(result.output).not.toMatch(/^- \[/m);
  });

  it("supports plain URL and Markdown link inputs and rejects unsafe void tags", () => {
    const pages = [
      "<script>alert(1)</script>",
      "- [Safe page](https://acme.example/safe/): Works.",
      "https://acme.example/plain",
    ].join("\n");
    const result = generateLlmsTxt(pages, base);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.stats.pageCount).toBe(2);
    expect(result.stats.invalidEntryCount).toBe(1);
    expect(result.issues.find((issue) => issue.line === 1)?.severity).toBe("warning");
    expect(result.output).not.toContain("<script>");
    expect(result.output).not.toContain("alert(1)");
    expect(result.output).toContain("- [Safe page](https://acme.example/safe/): Works.");
    expect(result.output).toContain("- [Plain](https://acme.example/plain/)");
  });

  it("caps oversized payloads and large page lists", () => {
    const oversized = generateLlmsTxt("a".repeat(MAX_INPUT_BYTES + 1), base);
    expect(oversized.ok).toBe(false);
    if (!oversized.ok) expect(oversized.error).toContain("limit");

    const many = Array.from({ length: 2001 }, (_, i) => `https://acme.example/p-${i}/`).join("\n");
    const tooMany = generateLlmsTxt(many, base);
    expect(tooMany.ok).toBe(false);
    if (!tooMany.ok) expect(tooMany.error).toContain("2,000");
  });

  it("is deterministic and escalates only real errors", () => {
    const first = generateLlmsTxt(SAMPLE_PAGES, SAMPLE_OPTIONS);
    const second = generateLlmsTxt(SAMPLE_PAGES, SAMPLE_OPTIONS);
    expect(first).toEqual(second);
    if (first.ok) {
      expect(first.stats.estimatedTokens).toBe(Math.ceil(first.output.length / 4));
      expect(first.stats.outputBytes).toBe(new TextEncoder().encode(first.output).length);
      expect(first.issues.every((issue) => issue.severity !== "error")).toBe(true);
    }
  });
});
