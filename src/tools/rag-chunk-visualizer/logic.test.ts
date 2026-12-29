import { describe, expect, it } from "vitest";
import {
  type ChunkingSuccess,
  type ChunkStrategy,
  chunkDocument,
  countTokens,
  formatChunkOutput,
  MAX_TEXT_CHARS,
  SAMPLE_DOCUMENT,
} from "./logic";

function expectOk(result: ReturnType<typeof chunkDocument>): ChunkingSuccess {
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(result.error);
  return result;
}

describe("rag-chunk-visualizer logic", () => {
  it("rejects empty, undersized, and oversized text plus malformed options", () => {
    const empty = chunkDocument({ text: "" });
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.field).toBe("text");

    const whitespace = chunkDocument({ text: "   \n\t  " });
    expect(whitespace.ok).toBe(false);

    const oversized = chunkDocument({ text: "a".repeat(MAX_TEXT_CHARS + 1) });
    expect(oversized.ok).toBe(false);
    if (!oversized.ok) expect(oversized.error).toContain("limit");

    const tooSmall = chunkDocument({ text: "hello world", chunkSize: 7 });
    expect(tooSmall.ok).toBe(false);
    if (!tooSmall.ok) expect(tooSmall.field).toBe("chunkSize");

    const tooLarge = chunkDocument({ text: "hello world", chunkSize: 4097 });
    expect(tooLarge.ok).toBe(false);

    const fractional = chunkDocument({ text: "hello world", chunkSize: 12.5 });
    expect(fractional.ok).toBe(false);

    const negativeOverlap = chunkDocument({ text: "hello world", overlapTokens: -1 });
    expect(negativeOverlap.ok).toBe(false);
    if (!negativeOverlap.ok) expect(negativeOverlap.field).toBe("overlapTokens");

    const equalOverlap = chunkDocument({ text: "hello world", chunkSize: 10, overlapTokens: 10 });
    expect(equalOverlap.ok).toBe(false);
    if (!equalOverlap.ok) expect(equalOverlap.error).toContain("smaller than chunk size");

    const largerOverlap = chunkDocument({ text: "hello world", chunkSize: 10, overlapTokens: 11 });
    expect(largerOverlap.ok).toBe(false);

    const badStrategy = chunkDocument({
      text: "hello world",
      strategy: "semantic" as ChunkStrategy,
    });
    expect(badStrategy.ok).toBe(false);
    if (!badStrategy.ok) expect(badStrategy.field).toBe("strategy");

    const badPrefix = chunkDocument({
      text: "hello world",
      prefixHeadings: "yes" as unknown as boolean,
    });
    expect(badPrefix.ok).toBe(false);
    if (!badPrefix.ok) expect(badPrefix.field).toBe("prefixHeadings");
  });

  it("splits fixed windows with exact token overlap and coverage", () => {
    const text = "one two three four five six seven eight nine ten";
    const result = expectOk(
      chunkDocument({ text, chunkSize: 8, overlapTokens: 4, strategy: "fixed" }),
    );

    expect(result.stats.totalTokens).toBe(10);
    expect(result.stats.chunkCount).toBe(2);
    expect(result.stats.coveragePercent).toBe(100);
    expect(result.chunks.map((chunk) => chunk.tokenStart)).toEqual([0, 4]);
    expect(result.chunks.map((chunk) => chunk.tokenEnd)).toEqual([8, 10]);
    expect(result.chunks.map((chunk) => chunk.overlapPrevTokens)).toEqual([0, 4]);
    expect(result.chunks.map((chunk) => chunk.overlapNextTokens)).toEqual([4, 0]);
    expect(result.stats.duplicateTokens).toBe(4);
    expect(result.stats.totalChunkTokens).toBe(14);
    expect(result.stats.duplicatePercent).toBe(28.6);
    expect(result.stats.embeddingMultiplier).toBe(1.4);
    expect(result.chunks[0].text).toBe("one two three four five six seven eight ");
    expect(result.chunks[1].text.startsWith("five six seven eight")).toBe(true);
    expect(result.chunks[0].boundaryFlags).toContain("ends mid-sentence");
    expect(result.chunks[1].boundaryFlags).toContain("starts mid-sentence");
    expect(result.stats.cleanBoundaryPercent).toBe(0);
    expect(result.chunks[0].overlapPrevChars).toBe(0);
    expect(result.chunks[1].overlapPrevChars).toBe("five six seven eight ".length);
  });

  it("packs sentence-aware chunks without cutting sentences and carries whole sentences as overlap", () => {
    const text = "Alpha beta gamma. Delta epsilon zeta. Eta theta iota. Iota kappa lambda.";
    const result = expectOk(
      chunkDocument({ text, chunkSize: 8, overlapTokens: 4, strategy: "sentence" }),
    );

    expect(result.stats.chunkCount).toBe(3);
    expect(result.chunks.map((chunk) => chunk.tokenCount)).toEqual([8, 8, 8]);
    expect(result.chunks.map((chunk) => chunk.overlapPrevTokens)).toEqual([0, 4, 4]);
    expect(result.chunks.map((chunk) => chunk.overlapNextTokens)).toEqual([4, 4, 0]);
    expect(result.stats.cleanBoundaryPercent).toBe(100);
    expect(result.stats.duplicatePercent).toBe(33.3);
    for (const chunk of result.chunks) {
      expect(chunk.boundaryFlags).not.toContain("starts mid-sentence");
      expect(chunk.boundaryFlags).not.toContain("ends mid-sentence");
      expect(chunk.text.trimEnd().endsWith(".")).toBe(true);
    }
  });

  it("keeps sentence overlap honest when a trailing sentence is larger than the overlap budget", () => {
    const text = "One two three four five six seven. Eight nine ten eleven twelve thirteen.";
    const result = expectOk(
      chunkDocument({ text, chunkSize: 12, overlapTokens: 2, strategy: "sentence" }),
    );

    expect(result.stats.chunkCount).toBe(2);
    expect(result.stats.duplicateTokens).toBe(0);
    expect(result.warnings.some((warning) => warning.code === "no-effective-overlap")).toBe(true);
    expect(result.chunks[0].tokenCount).toBeLessThanOrEqual(12);
    expect(result.chunks[1].tokenCount).toBeLessThanOrEqual(12);
  });

  it("splits Markdown by heading hierarchy, ignores headings inside fences, and prefixes indexText", () => {
    const text = [
      "# Guide",
      "Intro line.",
      "",
      "## Install",
      "Run the installer now.",
      "",
      "```bash",
      "# not a heading",
      "echo hello",
      "```",
      "",
      "## Use",
      "Call the gateway.",
    ].join("\n");

    const result = expectOk(
      chunkDocument({ text, chunkSize: 64, overlapTokens: 8, strategy: "markdown" }),
    );

    expect(result.stats.headingCount).toBe(3);
    expect(result.stats.chunkCount).toBe(3);
    expect(result.chunks.map((chunk) => chunk.headingPath)).toEqual([
      ["Guide"],
      ["Guide", "Install"],
      ["Guide", "Use"],
    ]);
    expect(result.chunks[0].text.trimStart().startsWith("# Guide")).toBe(true);
    expect(result.chunks[1].text).toContain("```bash");
    expect(result.chunks[1].text).toContain("echo hello");
    expect(result.chunks[1].indexText.startsWith("Guide > Install\n")).toBe(true);
    expect(result.chunks[1].indexedTokens).toBe(result.chunks[1].tokenCount + 3);
    expect(result.chunks.every((chunk) => chunk.overlapPrevTokens === 0)).toBe(true);
    expect(result.warnings.some((warning) => warning.code === "no-effective-overlap")).toBe(true);
    expect(result.chunks.some((chunk) => chunk.boundaryFlags.includes("cuts code block"))).toBe(
      false,
    );

    const raw = expectOk(
      chunkDocument({
        text,
        chunkSize: 64,
        overlapTokens: 0,
        strategy: "markdown",
        prefixHeadings: false,
      }),
    );
    expect(raw.chunks[1].indexText).toBe(raw.chunks[1].text);
    expect(raw.chunks[1].indexedTokens).toBe(raw.chunks[1].tokenCount);
  });

  it("never splits UTF-16 surrogate pairs and preserves text exactly with zero overlap", () => {
    const text = "Café 日本語 😀 — Ελληνικά.\n\nSecond paragraph: naïve façade 👩‍💻 done.";
    const result = expectOk(
      chunkDocument({ text, chunkSize: 8, overlapTokens: 0, strategy: "fixed" }),
    );

    expect(result.stats.coveragePercent).toBe(100);
    expect(result.chunks.map((chunk) => chunk.text).join("")).toBe(text);
    for (const chunk of result.chunks) {
      expect(chunk.text).not.toContain("\uFFFD");
      expect(chunk.charCount).toBe(chunk.text.length);
      expect(chunk.charEnd - chunk.charStart).toBe(chunk.charCount);
      expect(chunk.tokenCount).toBeGreaterThan(0);
    }
    expect(result.stats.totalTokens).toBe(countTokens(text));
  });

  it("flags code blocks, tables, and short tails that are cut by a boundary", () => {
    const codeDoc = [
      "Start here.",
      "",
      "```ts",
      "const alpha = 1;",
      "const beta = 2;",
      "const gamma = 3;",
      "const delta = 4;",
      "const epsilon = 5;",
      "const zeta = 6;",
      "```",
      "",
      "End here.",
    ].join("\n");
    const codeResult = expectOk(
      chunkDocument({ text: codeDoc, chunkSize: 12, overlapTokens: 0, strategy: "fixed" }),
    );
    expect(codeResult.chunks.some((chunk) => chunk.boundaryFlags.includes("cuts code block"))).toBe(
      true,
    );
    expect(codeResult.warnings.some((warning) => warning.code === "code-block-cuts")).toBe(true);

    const tableDoc = [
      "Intro.",
      "",
      "| Key | Value |",
      "| --- | --- |",
      "| alpha | one |",
      "| beta | two |",
      "| gamma | three |",
      "| delta | four |",
      "| epsilon | five |",
      "",
      "Outro.",
    ].join("\n");
    const tableResult = expectOk(
      chunkDocument({ text: tableDoc, chunkSize: 10, overlapTokens: 0, strategy: "fixed" }),
    );
    expect(tableResult.chunks.some((chunk) => chunk.boundaryFlags.includes("cuts table"))).toBe(
      true,
    );
    expect(tableResult.warnings.some((warning) => warning.code === "table-cuts")).toBe(true);

    const words = Array.from({ length: 85 }, (_, index) => `w${index}`).join(" ");
    const tailResult = expectOk(
      chunkDocument({ text: words, chunkSize: 40, overlapTokens: 0, strategy: "fixed" }),
    );
    const tail = tailResult.chunks[tailResult.chunks.length - 1];
    expect(tail.tokenCount).toBe(5);
    expect(tail.boundaryFlags).toContain("short tail chunk");
    expect(tailResult.warnings.some((warning) => warning.code === "short-tail")).toBe(true);
  });

  it("warns about high overlap, zero overlap, missing headings, and oversized sentences", () => {
    const words = Array.from({ length: 60 }, (_, index) => `token${index}`).join(" ");
    const highOverlap = expectOk(
      chunkDocument({ text: words, chunkSize: 20, overlapTokens: 10, strategy: "fixed" }),
    );
    expect(highOverlap.warnings.some((warning) => warning.code === "high-overlap")).toBe(true);
    expect(highOverlap.stats.duplicatePercent).toBeGreaterThan(30);

    const noOverlap = expectOk(
      chunkDocument({ text: words, chunkSize: 20, overlapTokens: 0, strategy: "fixed" }),
    );
    expect(noOverlap.warnings.some((warning) => warning.code === "no-overlap")).toBe(true);

    const noHeadings = expectOk(
      chunkDocument({ text: "Plain text only. No headings here.", strategy: "markdown" }),
    );
    expect(noHeadings.stats.headingCount).toBe(0);
    expect(noHeadings.warnings.some((warning) => warning.code === "no-headings")).toBe(true);

    const longSentence = Array.from({ length: 30 }, (_, index) => `word${index}`).join(" ");
    const sentence = expectOk(
      chunkDocument({
        text: `${longSentence}.`,
        chunkSize: 10,
        overlapTokens: 0,
        strategy: "sentence",
      }),
    );
    expect(sentence.warnings.some((warning) => warning.code === "long-sentence-split")).toBe(true);
  });

  it("enforces the chunk ceiling instead of freezing the renderer", () => {
    const text = "word ".repeat(2500);
    const result = chunkDocument({ text, chunkSize: 8, overlapTokens: 7, strategy: "fixed" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("more than 2000 chunks");
  });

  it("handles the sample document and a large payload within limits", () => {
    const sample = expectOk(chunkDocument({ text: SAMPLE_DOCUMENT }));
    expect(sample.stats.chunkCount).toBeGreaterThanOrEqual(2);
    expect(sample.stats.chunkCount).toBeLessThanOrEqual(10);
    expect(sample.stats.coveragePercent).toBe(100);
    expect(sample.tokenizer).toBe("local-heuristic-v1");
    expect(sample.stats.headingCount).toBeGreaterThanOrEqual(4);

    const largeText = "word ".repeat(15000);
    const large = expectOk(
      chunkDocument({ text: largeText, chunkSize: 512, overlapTokens: 50, strategy: "fixed" }),
    );
    expect(large.stats.totalTokens).toBe(15000);
    expect(large.stats.chunkCount).toBeGreaterThan(20);
    expect(large.stats.chunkCount).toBeLessThan(60);
    expect(large.stats.coveragePercent).toBe(100);
    expect(large.chunks.every((chunk) => chunk.tokenCount <= 512)).toBe(true);

    const markdownLarge = expectOk(
      chunkDocument({
        text: SAMPLE_DOCUMENT,
        chunkSize: 64,
        overlapTokens: 16,
        strategy: "markdown",
      }),
    );
    expect(markdownLarge.stats.chunkCount).toBeGreaterThan(sample.stats.chunkCount);
    expect(markdownLarge.chunks.every((chunk) => chunk.headingPath.length >= 1)).toBe(true);
    expect(markdownLarge.chunks.some((chunk) => chunk.headingPath.length >= 2)).toBe(true);
  });

  it("formats JSON reports and JSONL chunk lines", () => {
    const result = expectOk(
      chunkDocument({ text: SAMPLE_DOCUMENT, chunkSize: 128, overlapTokens: 24 }),
    );
    const json = formatChunkOutput(result, "json");
    const parsed = JSON.parse(json) as {
      tool: string;
      tokenizer: string;
      options: { chunkSize: number };
      stats: { chunkCount: number };
      chunks: unknown[];
    };
    expect(parsed.tool).toBe("rag-chunk-visualizer");
    expect(parsed.tokenizer).toBe("local-heuristic-v1");
    expect(parsed.options.chunkSize).toBe(128);
    expect(parsed.stats.chunkCount).toBe(result.chunks.length);
    expect(parsed.chunks).toHaveLength(result.chunks.length);

    const jsonl = formatChunkOutput(result, "jsonl");
    const lines = jsonl.split("\n");
    expect(lines).toHaveLength(result.chunks.length);
    expect(JSON.parse(lines[0]).index).toBe(0);
    expect(JSON.parse(lines[lines.length - 1]).index).toBe(result.chunks.length - 1);
  });
});
