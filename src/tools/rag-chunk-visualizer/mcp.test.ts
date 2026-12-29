import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { SAMPLE_DOCUMENT } from "./logic";
import { toolDefinition } from "./mcp";

describe("rag-chunk-visualizer MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "rag-chunk-visualizer")).toEqual([]);
  });

  it("chunks the sample document with defaults and returns structured stats", async () => {
    const result = await toolDefinition.execute({ text: SAMPLE_DOCUMENT });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.tokenizer).toBe("local-heuristic-v1");
      expect(result.data.chunks.length).toBeGreaterThanOrEqual(2);
      expect(result.data.stats.chunkCount).toBe(result.data.chunks.length);
      expect(result.stats?.chunkCount).toBe(result.data.stats.chunkCount);
      expect(result.data.chunks[0].overlapPrevTokens).toBe(0);
    }
  });

  it("supports markdown strategy, overlap, and heading prefixes", async () => {
    const result = await toolDefinition.execute({
      text: SAMPLE_DOCUMENT,
      chunkSize: 96,
      overlapTokens: 16,
      strategy: "markdown",
      prefixHeadings: true,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.options.strategy).toBe("markdown");
      expect(result.data.options.chunkSize).toBe(96);
      expect(result.data.chunks.some((chunk) => chunk.headingPath.length > 0)).toBe(true);
      expect(result.data.chunks.some((chunk) => chunk.indexText.includes(" > "))).toBe(true);
      expect(result.data.chunks.every((chunk) => chunk.tokenCount <= 96)).toBe(true);
    }
  });

  it("rejects missing, non-string, blank, and oversized text", async () => {
    const missing = await toolDefinition.execute({});
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.field).toBe("text");

    const nonString = await toolDefinition.execute({ text: 42 });
    expect(nonString.ok).toBe(false);
    if (!nonString.ok) expect(nonString.field).toBe("text");

    const blank = await toolDefinition.execute({ text: "  \n\t " });
    expect(blank.ok).toBe(false);
    if (!blank.ok) expect(blank.field).toBe("text");

    const tooLarge = await toolDefinition.execute({
      text: "x ".repeat(toolDefinition.maxInputBytes / 2 + 1),
    });
    expect(tooLarge.ok).toBe(false);
    if (!tooLarge.ok) expect(tooLarge.error).toContain("limit");
  });

  it("rejects invalid integer, enum, boolean, and overlap combinations", async () => {
    const fractionalSize = await toolDefinition.execute({ text: "hello world", chunkSize: 12.5 });
    expect(fractionalSize.ok).toBe(false);
    if (!fractionalSize.ok) expect(fractionalSize.field).toBe("chunkSize");

    const tooSmall = await toolDefinition.execute({ text: "hello world", chunkSize: 4 });
    expect(tooSmall.ok).toBe(false);

    const overlapTooLarge = await toolDefinition.execute({
      text: "hello world",
      chunkSize: 10,
      overlapTokens: 10,
    });
    expect(overlapTooLarge.ok).toBe(false);
    if (!overlapTooLarge.ok) expect(overlapTooLarge.field).toBe("overlapTokens");

    const badStrategy = await toolDefinition.execute({ text: "hello world", strategy: "semantic" });
    expect(badStrategy.ok).toBe(false);
    if (!badStrategy.ok) expect(badStrategy.field).toBe("strategy");

    const badBoolean = await toolDefinition.execute({ text: "hello world", prefixHeadings: "yes" });
    expect(badBoolean.ok).toBe(false);
    if (!badBoolean.ok) expect(badBoolean.field).toBe("prefixHeadings");
  });
});
