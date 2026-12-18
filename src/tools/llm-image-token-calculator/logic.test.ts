import { describe, expect, it } from "vitest";
import {
  compareBudgets,
  computeModelBudget,
  countClaudeTokens,
  downsampleDimensions,
  estimateTextTokens,
  GEMINI_RESOLUTION_TOKENS,
  type GeminiResolution,
  MAX_DIMENSION,
  MAX_TEXT_CHARS,
  type ModelId,
  type OpenAiDetail,
  resizeClaude,
  SAMPLE_DIMENSIONS,
  SAMPLE_TEXT,
} from "./logic";

function budget(model: ModelId, width: number, height: number, detail?: OpenAiDetail) {
  return computeModelBudget(model, width, height, { detail });
}

function compare(overrides: Partial<Parameters<typeof compareBudgets>[0]> = {}) {
  const result = compareBudgets({
    width: SAMPLE_DIMENSIONS.width,
    height: SAMPLE_DIMENSIONS.height,
    ...overrides,
  });
  if (!result.ok) throw new Error(result.error);
  return result.data;
}

describe("llm-image-token-calculator logic", () => {
  it("matches Anthropic's published Claude tier examples exactly", () => {
    const cases: Array<{
      width: number;
      height: number;
      standard: { rw: number; rh: number; tokens: number };
      high: { rw: number; rh: number; tokens: number };
    }> = [
      {
        width: 200,
        height: 200,
        standard: { rw: 200, rh: 200, tokens: 64 },
        high: { rw: 200, rh: 200, tokens: 64 },
      },
      {
        width: 1000,
        height: 1000,
        standard: { rw: 1000, rh: 1000, tokens: 1296 },
        high: { rw: 1000, rh: 1000, tokens: 1296 },
      },
      {
        width: 1092,
        height: 1092,
        standard: { rw: 1092, rh: 1092, tokens: 1521 },
        high: { rw: 1092, rh: 1092, tokens: 1521 },
      },
      {
        width: 1920,
        height: 1080,
        standard: { rw: 1456, rh: 819, tokens: 1560 },
        high: { rw: 1920, rh: 1080, tokens: 2691 },
      },
      {
        // Anthropic's table lists 1269 x 952; the docs' reference helper lands on 1270 x 952
        // with the same 1,564-token cost, and the app follows the reference helper.
        width: 2000,
        height: 1500,
        standard: { rw: 1270, rh: 952, tokens: 1564 },
        high: { rw: 2000, rh: 1500, tokens: 3888 },
      },
      {
        width: 3840,
        height: 2160,
        standard: { rw: 1456, rh: 819, tokens: 1560 },
        high: { rw: 2576, rh: 1449, tokens: 4784 },
      },
    ];

    for (const item of cases) {
      const standard = budget("claude-standard", item.width, item.height);
      expect(standard.resizedWidth, `standard ${item.width}x${item.height}`).toBe(item.standard.rw);
      expect(standard.resizedHeight).toBe(item.standard.rh);
      expect(standard.tokens).toBe(item.standard.tokens);
      expect(standard.paddedWidth).toBe(Math.ceil(item.standard.rw / 28) * 28);
      expect(standard.paddedHeight).toBe(Math.ceil(item.standard.rh / 28) * 28);

      const high = budget("claude-high-res", item.width, item.height);
      expect(high.resizedWidth, `high ${item.width}x${item.height}`).toBe(item.high.rw);
      expect(high.resizedHeight).toBe(item.high.rh);
      expect(high.tokens).toBe(item.high.tokens);
    }

    const a4Standard = resizeClaude(1075, 1520, 1568, 1568);
    expect(a4Standard).toEqual({ width: 924, height: 1307 });
    expect(budget("claude-standard", 1075, 1520).tokens).toBe(1551);
    const a4High = budget("claude-high-res", 1075, 1520);
    expect(a4High.resizedWidth).toBe(1075);
    expect(a4High.resizedHeight).toBe(1520);
    expect(a4High.tokens).toBe(2145);
    expect(countClaudeTokens(1075, 1520)).toBe(39 * 55);
    expect(budget("claude-high-res", 9000, 100).rejected).toBe(true);
    expect(budget("claude-high-res", 9000, 100).tokens).toBeNull();
  });

  it("matches OpenAI patch examples, patch budgets, low detail, and rejections", () => {
    expect(budget("gpt-6-astra", 1024, 1024, "auto").tokens).toBe(1229);
    const square = budget("gpt-6-astra", 2048, 2048, "high");
    expect(square.resizedWidth).toBe(1600);
    expect(square.resizedHeight).toBe(1600);
    expect(square.patches).toBe(2500);
    expect(square.tokens).toBe(3000);
    const wide = budget("gpt-6-astra", 4096, 512, "high");
    expect(wide.patches).toBe(2048);
    expect(wide.tokens).toBe(2458);

    const fullHd = budget("gpt-6-astra", 1920, 1080, "auto");
    expect(fullHd.patches).toBe(2040);
    expect(fullHd.tokens).toBe(2448);
    const low = budget("gpt-6-astra", 1920, 1080, "low");
    expect(low.resizedWidth).toBe(512);
    expect(low.resizedHeight).toBe(288);
    expect(low.tokens).toBe(173);

    expect(budget("gpt-5-4", 1920, 1080, "auto").tokens).toBe(2448);
    expect(budget("gpt-5-4", 1920, 1080, "high").detail).toBe("high");
    const originalCap = budget("gpt-5-4", 8000, 8000, "original");
    expect(originalCap.rejected).toBe(false);
    expect(originalCap.patches).toBe(10_000);
    expect(originalCap.tokens).toBe(12_000);
    expect(budget("gpt-5-4", 8000, 8000, "high").rejected).toBe(false);
    const bigOriginal = budget("gpt-6-astra", 8000, 8000, "original");
    expect(bigOriginal.rejected).toBe(true);
    expect(bigOriginal.note).toContain("30,000-patch limit");
    const bigHigh = budget("gpt-6-astra", 8000, 8000, "high");
    expect(bigHigh.patches).toBeLessThanOrEqual(2500);
    expect(bigHigh.tokens).toBe(3000);
  });

  it("matches OpenAI tile formulas for GPT-4o and GPT-5.1 and Gemini fixed budgets", () => {
    const gpt4o = budget("gpt-4o", 1920, 1080, "high");
    expect(gpt4o.resizedWidth).toBe(1365);
    expect(gpt4o.resizedHeight).toBe(768);
    expect(gpt4o.tiles).toBe(6);
    expect(gpt4o.tokens).toBe(1105);
    expect(budget("gpt-4o", 1920, 1080, "low").tokens).toBe(85);
    expect(budget("gpt-4o", 1024, 1024, "high").tokens).toBe(765);
    expect(budget("gpt-4o", 100, 100, "high").tokens).toBe(255);
    expect(budget("gpt-5-1", 1920, 1080, "high").tokens).toBe(910);
    expect(budget("gpt-5-1", 1920, 1080, "low").tokens).toBe(70);

    for (const resolution of Object.keys(GEMINI_RESOLUTION_TOKENS) as GeminiResolution[]) {
      const flat = computeModelBudget("gemini-3", 1920, 1080, { geminiResolution: resolution });
      const tiny = computeModelBudget("gemini-3", 100, 100, { geminiResolution: resolution });
      expect(flat.tokens).toBe(GEMINI_RESOLUTION_TOKENS[resolution]);
      expect(tiny.tokens).toBe(flat.tokens);
      expect(flat.resizedWidth).toBeNull();
      expect(flat.note).toContain("dimensions do not change");
    }
    expect(budget("gemini-3", 1920, 1080).tokens).toBe(1120);
  });

  it("compares screenshot tokens with pasted text and computes break-even", () => {
    const data = compare({ text: SAMPLE_TEXT, model: "claude-high-res" });
    expect(data.width).toBe(1920);
    expect(data.height).toBe(1080);
    expect(data.megapixels).toBeCloseTo(2.0736, 4);
    expect(data.selected.tokens).toBe(2691);
    expect(data.text.hasText).toBe(true);
    expect(data.text.characters).toBe(SAMPLE_TEXT.length);
    expect(data.text.estimatedTokens).toBeGreaterThan(100);
    expect(data.text.estimatedTokens).toBeLessThan(2691);
    expect(data.text.cheaper).toBe("text");
    expect(data.text.differenceTokens).toBe(2691 - data.text.estimatedTokens);
    expect(data.text.breakEvenCharacters).toBe(2691 * 4);
    expect(data.models).toHaveLength(7);

    const longText = "word ".repeat(4000);
    const imageCheaper = compare({ text: longText, model: "claude-standard" });
    expect(imageCheaper.selected.tokens).toBe(1560);
    expect(imageCheaper.text.cheaper).toBe("image");

    const emptyText = compare({ text: "   \n  " });
    expect(emptyText.text.hasText).toBe(false);
    expect(emptyText.text.cheaper).toBeNull();
    expect(emptyText.text.estimatedTokens).toBe(0);

    const geminiUltra = compare({
      model: "gemini-3",
      geminiResolution: "ultra_high",
    });
    expect(geminiUltra.selected.tokens).toBe(2240);
    expect(geminiUltra.models.find((row) => row.model === "gemini-3")?.tokens).toBe(2240);

    const gptAuto = compare({ model: "gpt-5-1", detail: "low" });
    expect(gptAuto.selected.tokens).toBe(70);
    expect(gptAuto.models.find((row) => row.model === "gpt-6-astra")?.detail).toBe("original");
  });

  it("computes downsample dimensions and post-downsample savings", () => {
    expect(downsampleDimensions(1920, 1080)).toEqual({ width: 1568, height: 882 });
    expect(downsampleDimensions(1080, 1920)).toEqual({ width: 882, height: 1568 });
    expect(downsampleDimensions(3840, 2160)).toEqual({ width: 1568, height: 882 });
    expect(downsampleDimensions(1280, 800)).toEqual({ width: 1280, height: 800 });
    expect(downsampleDimensions(4000, 3000, 1024)).toEqual({ width: 1024, height: 768 });

    const data = compare({ model: "claude-high-res", text: SAMPLE_TEXT });
    expect(data.downsample.width).toBe(1568);
    expect(data.downsample.height).toBe(882);
    expect(data.downsample.selected.tokens).toBe(1792);
    expect(data.downsample.deltaTokens).toBe(899);
    expect(data.downsample.models.find((row) => row.model === "claude-standard")?.tokens).toBe(
      1560,
    );
    expect(data.downsample.models.find((row) => row.model === "gpt-6-astra")?.tokens).toBe(1647);
    expect(data.downsample.models.find((row) => row.model === "gemini-3")?.tokens).toBe(1120);

    const report = data.reportText;
    expect(report).toContain("LLM IMAGE TOKEN BUDGET");
    expect(report).toContain("Image: 1920 × 1080 px (2.07 MP)");
    expect(report).toContain("Selected model: Claude 4.7+ (auto high-res)");
    expect(report).toContain("Tokens: 2,691");
    expect(report).toContain("AFTER DOWNSAMPLE TO 1568 px (1568 × 882)");
    expect(report).toContain("(-899)");
    expect(report).toContain("Break-even:");

    const clone = compare({ model: "claude-high-res", text: SAMPLE_TEXT });
    expect(clone.reportText).toBe(report);
    expect(clone.reportText).not.toContain("Paste text to compare");
    expect(compare({ text: "" }).reportText).toContain("Paste text to compare");
  });

  it("estimates text tokens for ASCII, code, CJK, punctuation, and Unicode", () => {
    expect(estimateTextTokens("")).toBe(0);
    expect(estimateTextTokens("hello")).toBe(2);
    expect(estimateTextTokens("Hello world.")).toBe(5);
    const code = "const fooBar = baz_qux(1, 2);\n";
    expect(estimateTextTokens(code)).toBeGreaterThan(8);
    expect(estimateTextTokens("你好世界")).toBe(4);
    expect(estimateTextTokens("こんにちは")).toBe(5);
    expect(estimateTextTokens("café 😀")).toBeGreaterThan(0);
    expect(estimateTextTokens("same text")).toBe(estimateTextTokens("same text"));
    expect(estimateTextTokens("x".repeat(1000))).toBe(250);
  });

  it("rejects bad dimensions, models, details, targets, and oversized text", () => {
    const badWidth = compareBudgets({ width: 0, height: 1080 });
    expect(badWidth.ok).toBe(false);
    if (!badWidth.ok) expect(badWidth.field).toBe("dimensions");

    const fractional = compareBudgets({ width: 1920.5, height: 1080 });
    expect(fractional.ok).toBe(false);
    if (!fractional.ok) expect(fractional.error).toContain("whole pixel");

    const tooBig = compareBudgets({ width: MAX_DIMENSION + 1, height: 100 });
    expect(tooBig.ok).toBe(false);
    if (!tooBig.ok) expect(tooBig.error).toContain("between 1 and");

    const badModel = compareBudgets({
      width: 100,
      height: 100,
      model: "not-a-model" as ModelId,
    });
    expect(badModel.ok).toBe(false);
    if (!badModel.ok) expect(badModel.field).toBe("model");

    const badDetail = compareBudgets({
      width: 100,
      height: 100,
      model: "gpt-5-1",
      detail: "original",
    });
    expect(badDetail.ok).toBe(false);
    if (!badDetail.ok) expect(badDetail.error).toContain("does not support detail");

    const badResolution = compareBudgets({
      width: 100,
      height: 100,
      geminiResolution: "huge" as GeminiResolution,
    });
    expect(badResolution.ok).toBe(false);
    if (!badResolution.ok) expect(badResolution.field).toBe("geminiResolution");

    const badTarget = compareBudgets({ width: 100, height: 100, targetLongEdge: 10 });
    expect(badTarget.ok).toBe(false);
    if (!badTarget.ok) expect(badTarget.field).toBe("targetLongEdge");

    const badText = compareBudgets({
      width: 100,
      height: 100,
      text: "a".repeat(MAX_TEXT_CHARS + 1),
    });
    expect(badText.ok).toBe(false);
    if (!badText.ok) expect(badText.field).toBe("text");

    const nanTarget = compareBudgets({ width: 100, height: 100, targetLongEdge: Number.NaN });
    expect(nanTarget.ok).toBe(false);
  });

  it("handles huge images where every model is rejected or capped", () => {
    const huge = compare({
      width: MAX_DIMENSION,
      height: MAX_DIMENSION,
      model: "gpt-6-astra",
      detail: "auto",
      text: "some text",
    });
    expect(huge.selected.rejected).toBe(true);
    expect(huge.selected.tokens).toBeNull();
    expect(huge.text.cheaper).toBeNull();
    expect(huge.downsample.deltaTokens).toBeNull();
    expect(huge.reportText).toContain("rejected");
    expect(huge.downsample.selected.rejected).toBe(false);
    expect(huge.downsample.width).toBe(1568);
    expect(huge.downsample.height).toBe(1568);

    const claudeOnly = compare({
      width: 3840,
      height: 2160,
      model: "claude-high-res",
      text: "short",
    });
    expect(claudeOnly.selected.tokens).toBe(4784);
    expect(claudeOnly.downsample.selected.tokens).toBe(1792);
    expect(claudeOnly.reportText).toContain("(-2,992)");

    const unicodeText = "警告: 設定が保存されません\nÜnïcödé emoji 😀 step=1";
    const unicode = compare({ width: 800, height: 600, text: unicodeText });
    expect(unicode.text.hasText).toBe(true);
    expect(unicode.text.estimatedTokens).toBeGreaterThan(0);
    expect(unicode.selected.tokens).toBe(638);
  });
});
