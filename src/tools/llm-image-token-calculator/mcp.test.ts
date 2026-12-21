import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { SAMPLE_TEXT } from "./logic";
import { toolDefinition } from "./mcp";

interface ParsedPayload {
  image: { width: number; height: number; megapixels: number };
  selected: { model: string; tokens: number | null; resizedWidth: number | null };
  models: { model: string; tokens: number | null }[];
  text: { estimatedTokens: number; cheaper: string | null };
  downsample: { width: number; height: number; selected: { tokens: number | null } };
  reportText: string;
}

describe("llm-image-token-calculator MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "llm-image-token-calculator")).toEqual([]);
  });

  it("returns exact 1080p token counts for Claude, GPT, and Gemini", async () => {
    const result = await toolDefinition.execute({ width: 1920, height: 1080 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const parsed = JSON.parse(result.data) as ParsedPayload;
    expect(parsed.image).toEqual({ width: 1920, height: 1080, megapixels: 2.0736 });
    expect(parsed.selected.model).toBe("claude-high-res");
    expect(parsed.selected.tokens).toBe(2691);
    expect(parsed.selected.resizedWidth).toBe(1920);
    const byModel = Object.fromEntries(parsed.models.map((row) => [row.model, row.tokens]));
    expect(byModel["claude-high-res"]).toBe(2691);
    expect(byModel["claude-standard"]).toBe(1560);
    expect(byModel["gpt-6-astra"]).toBe(2448);
    expect(byModel["gpt-5-1"]).toBe(910);
    expect(byModel["gpt-4o"]).toBe(1105);
    expect(byModel["gemini-3"]).toBe(1120);
    expect(parsed.text.cheaper).toBeNull();
    expect(parsed.downsample.width).toBe(1568);
    expect(parsed.downsample.height).toBe(882);
    expect(parsed.downsample.selected.tokens).toBe(1792);
    expect(parsed.reportText).toContain("Tokens: 2,691");
    expect(result.stats?.claudeStandard).toBe(1560);
    expect(result.stats?.downsampleTokens).toBe(1792);
  });

  it("supports model, detail, Gemini resolution, text comparison, and target options", async () => {
    const gptHigh = await toolDefinition.execute({
      width: 1920,
      height: 1080,
      model: "gpt-4o",
      detail: "high",
      text: SAMPLE_TEXT,
    });
    expect(gptHigh.ok).toBe(true);
    if (gptHigh.ok) {
      const parsed = JSON.parse(gptHigh.data) as ParsedPayload;
      expect(parsed.selected.tokens).toBe(1105);
      expect(parsed.text.cheaper).toBe("text");
      expect(parsed.text.estimatedTokens).toBeGreaterThan(0);
    }

    const gptLow = await toolDefinition.execute({
      width: 1920,
      height: 1080,
      model: "gpt-4o",
      detail: "low",
    });
    expect(gptLow.ok).toBe(true);
    if (gptLow.ok) {
      const parsed = JSON.parse(gptLow.data) as ParsedPayload;
      expect(parsed.selected.tokens).toBe(85);
    }

    const gemini = await toolDefinition.execute({
      width: 800,
      height: 600,
      model: "gemini-3",
      geminiResolution: "ultra_high",
      targetLongEdge: 512,
    });
    expect(gemini.ok).toBe(true);
    if (gemini.ok) {
      const parsed = JSON.parse(gemini.data) as ParsedPayload;
      expect(parsed.selected.tokens).toBe(2240);
      expect(parsed.downsample.width).toBe(512);
      expect(parsed.downsample.height).toBe(384);
    }

    const gpt6 = await toolDefinition.execute({
      width: 1024,
      height: 1024,
      model: "gpt-6-astra",
      detail: "high",
    });
    expect(gpt6.ok).toBe(true);
    if (gpt6.ok) {
      const parsed = JSON.parse(gpt6.data) as ParsedPayload;
      expect(parsed.selected.tokens).toBe(1229);
    }
  });

  it("rejects missing, zero, out-of-range, oversized, and non-object input", async () => {
    const missing = await toolDefinition.execute({ width: 1920 });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.field).toBe("height");

    const zero = await toolDefinition.execute({ width: 0, height: 1080 });
    expect(zero.ok).toBe(false);
    if (!zero.ok) expect(zero.field).toBe("width");

    const tooWide = await toolDefinition.execute({ width: 100_000, height: 1080 });
    expect(tooWide.ok).toBe(false);
    if (!tooWide.ok) expect(tooWide.field).toBe("width");

    const badDetail = await toolDefinition.execute({
      width: 100,
      height: 100,
      model: "gpt-5-1",
      detail: "original",
    });
    expect(badDetail.ok).toBe(false);
    if (!badDetail.ok) expect(badDetail.field).toBe("detail");

    const oversizedText = await toolDefinition.execute({
      width: 100,
      height: 100,
      text: "a".repeat(toolDefinition.maxInputBytes + 1),
    });
    expect(oversizedText.ok).toBe(false);
    if (!oversizedText.ok) expect(oversizedText.error).toContain("limit");

    const nonObject = await toolDefinition.execute(null);
    expect(nonObject.ok).toBe(false);
  });
});
