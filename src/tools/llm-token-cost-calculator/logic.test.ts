import { describe, expect, it } from "vitest";
import {
  BATCH_MULTIPLIER,
  type CalculatorInput,
  CJK_CHARS_PER_TOKEN,
  type CostReport,
  calculateLlmCost,
  DEFAULT_INPUT,
  ESTIMATOR_RATIOS,
  estimateTokens,
  formatInt,
  formatPct,
  formatRate,
  formatSignedPct,
  formatUsd,
  hasCustomRates,
  MAX_CACHED_PREFIX_TOKENS,
  MAX_FRESH_INPUT_TOKENS,
  MAX_OUTPUT_TOKENS_PER_REQUEST,
  MAX_OVERRIDE_RATE,
  MAX_REQUESTS_PER_MONTH,
  MAX_SAMPLE_CHARS,
  MIN_OVERRIDE_RATE,
  MODEL_IDS,
  MODELS,
  PRICES_CHECKED_ON,
  resolveModelRates,
  SAMPLE_TEXTS,
  SCENARIO_PRESETS,
} from "./logic";

function expectOk(input: unknown): CostReport {
  const result = calculateLlmCost(input);
  if (!result.ok) {
    throw new Error(`Expected ok result, got error: ${result.error}`);
  }
  return result.data;
}

function baseInput(overrides: Partial<CalculatorInput> = {}): CalculatorInput {
  return {
    model: "claude-sonnet-5.6",
    cachedPrefixTokens: 40_000,
    freshInputTokensPerRequest: 7_000,
    outputTokensPerRequest: 1_000,
    requestsPerMonth: 10_000,
    cacheMode: "on",
    cacheHitRatePct: 90,
    cacheRetention: "short",
    batch: false,
    overrideInputPerMTok: null,
    overrideOutputPerMTok: null,
    overrideCachedPerMTok: null,
    ...overrides,
  };
}

describe("cross-provider model pricing table", () => {
  it("publishes all 15 models with checked-on date and provider coverage", () => {
    expect(PRICES_CHECKED_ON).toBe("2026-12-28");
    expect(MODEL_IDS).toHaveLength(15);
    expect(new Set(MODEL_IDS).size).toBe(15);
    const providers = new Set(MODEL_IDS.map((id) => MODELS[id].provider));
    expect([...providers].sort()).toEqual(["anthropic", "google", "openai"]);
    for (const id of MODEL_IDS) {
      const spec = MODELS[id];
      expect(spec.id).toBe(id);
      expect(spec.inputPerMTokUSD).toBeGreaterThan(0);
      expect(spec.outputPerMTokUSD).toBeGreaterThan(0);
      expect(spec.cachedInputPerMTokUSD).toBeGreaterThan(0);
      expect(spec.cachedInputPerMTokUSD).toBeLessThan(spec.inputPerMTokUSD);
    }
  });

  it("matches published OpenAI, Anthropic, and Google list rates", () => {
    expect(MODELS["gpt-6.3-astra"]).toMatchObject({
      provider: "openai",
      cacheMechanic: "write-premium",
      inputPerMTokUSD: 8,
      outputPerMTokUSD: 40,
      cachedInputPerMTokUSD: 0.4,
      cacheWriteShortPerMTokUSD: 10,
      cacheWriteExtendedPerMTokUSD: 20,
    });
    expect(MODELS["gpt-6.3-astra"].longContext).toMatchObject({
      thresholdTokens: 272_000,
      rates: {
        inputPerMTokUSD: 16,
        outputPerMTokUSD: 60,
        cachedInputPerMTokUSD: 0.8,
        cacheWriteShortPerMTokUSD: 20,
        cacheWriteExtendedPerMTokUSD: 40,
      },
    });
    expect(MODELS["gpt-6.2-sol"]).toMatchObject({
      inputPerMTokUSD: 2,
      outputPerMTokUSD: 10,
      cachedInputPerMTokUSD: 0.1,
      cacheWriteShortPerMTokUSD: 2.5,
      cacheWriteExtendedPerMTokUSD: 5,
    });
    expect(MODELS["gpt-6-luna"]).toMatchObject({
      inputPerMTokUSD: 0.1,
      outputPerMTokUSD: 0.5,
      cachedInputPerMTokUSD: 0.01,
      cacheWriteShortPerMTokUSD: 0.125,
      cacheWriteExtendedPerMTokUSD: 0.25,
    });
    expect(MODELS["gpt-5.6-sol"]).toMatchObject({
      cacheMechanic: "automatic",
      inputPerMTokUSD: 5,
      outputPerMTokUSD: 30,
      cachedInputPerMTokUSD: 0.5,
      cacheWriteShortPerMTokUSD: null,
      cacheWriteExtendedPerMTokUSD: null,
    });
    expect(MODELS["gpt-5.6-sol"].longContext?.rates).toMatchObject({
      inputPerMTokUSD: 10,
      outputPerMTokUSD: 45,
      cachedInputPerMTokUSD: 1,
    });
    expect(MODELS["gpt-4o"]).toMatchObject({
      inputPerMTokUSD: 2.5,
      outputPerMTokUSD: 10,
      cachedInputPerMTokUSD: 1.25,
      longContext: null,
    });
    expect(MODELS["gpt-4o-mini"]).toMatchObject({
      inputPerMTokUSD: 0.15,
      outputPerMTokUSD: 0.6,
      cachedInputPerMTokUSD: 0.075,
    });

    expect(MODELS["claude-opus-5.6"]).toMatchObject({
      provider: "anthropic",
      inputPerMTokUSD: 4,
      outputPerMTokUSD: 20,
      cachedInputPerMTokUSD: 0.2,
      cacheWriteShortPerMTokUSD: 5,
      cacheWriteExtendedPerMTokUSD: 8,
      longContext: null,
    });
    expect(MODELS["claude-sonnet-5.6"]).toMatchObject({
      inputPerMTokUSD: 2,
      outputPerMTokUSD: 10,
      cachedInputPerMTokUSD: 0.1,
      cacheWriteShortPerMTokUSD: 2.5,
      cacheWriteExtendedPerMTokUSD: 4,
    });
    expect(MODELS["claude-fable-5.2"]).toMatchObject({
      inputPerMTokUSD: 8,
      outputPerMTokUSD: 40,
      cachedInputPerMTokUSD: 0.2,
      cacheWriteShortPerMTokUSD: 10,
      cacheWriteExtendedPerMTokUSD: 16,
    });
    expect(MODELS["claude-haiku-5.5"]).toMatchObject({
      inputPerMTokUSD: 0.1,
      outputPerMTokUSD: 0.5,
      cachedInputPerMTokUSD: 0.01,
      cacheWriteShortPerMTokUSD: 0.125,
      cacheWriteExtendedPerMTokUSD: 0.2,
    });
    expect(MODELS["claude-haiku-5.5"].longContext).toMatchObject({
      thresholdTokens: 100_000,
      rates: {
        inputPerMTokUSD: 0.5,
        outputPerMTokUSD: 2.5,
        cachedInputPerMTokUSD: 0.05,
        cacheWriteShortPerMTokUSD: 0.625,
        cacheWriteExtendedPerMTokUSD: 1,
      },
    });

    expect(MODELS["gemini-4-carbon"]).toMatchObject({
      provider: "google",
      cacheMechanic: "implicit",
      inputPerMTokUSD: 4,
      outputPerMTokUSD: 20,
      cachedInputPerMTokUSD: 0.2,
      cacheWriteShortPerMTokUSD: null,
      longContext: null,
    });
    expect(MODELS["gemini-4-neon"]).toMatchObject({
      inputPerMTokUSD: 3,
      outputPerMTokUSD: 15,
      cachedInputPerMTokUSD: 0.15,
    });
    expect(MODELS["gemini-helium"]).toMatchObject({
      inputPerMTokUSD: 1.5,
      outputPerMTokUSD: 7.5,
      cachedInputPerMTokUSD: 0.075,
    });
    expect(MODELS["gemini-3.1-pro-preview"]).toMatchObject({
      inputPerMTokUSD: 2,
      outputPerMTokUSD: 12,
      cachedInputPerMTokUSD: 0.2,
    });
    expect(MODELS["gemini-3.1-pro-preview"].longContext).toMatchObject({
      thresholdTokens: 200_000,
      rates: {
        inputPerMTokUSD: 4,
        outputPerMTokUSD: 18,
        cachedInputPerMTokUSD: 0.4,
      },
    });
    expect(MODELS["gemini-3.1-flash-lite"]).toMatchObject({
      inputPerMTokUSD: 0.25,
      outputPerMTokUSD: 1.5,
      cachedInputPerMTokUSD: 0.025,
    });
  });

  it("keeps long-context rates proportional to published short-context rates", () => {
    for (const id of MODEL_IDS) {
      const spec = MODELS[id];
      if (!spec.longContext) continue;
      expect(spec.longContext.rates.cachedInputPerMTokUSD).toBeCloseTo(
        (spec.longContext.rates.inputPerMTokUSD / spec.inputPerMTokUSD) *
          spec.cachedInputPerMTokUSD,
        8,
      );
      if (spec.cacheWriteShortPerMTokUSD !== null) {
        expect(spec.longContext.rates.cacheWriteShortPerMTokUSD).toBeCloseTo(
          (spec.cacheWriteShortPerMTokUSD / spec.inputPerMTokUSD) *
            spec.longContext.rates.inputPerMTokUSD,
          8,
        );
      } else {
        expect(spec.longContext.rates.cacheWriteShortPerMTokUSD).toBeNull();
      }
    }
  });
});

describe("cross-provider cost simulation", () => {
  it("prices the default Sonnet 5.6 workload with 90% cache hits", () => {
    const data = expectOk(DEFAULT_INPUT);

    expect(data.selectedModel.model).toBe("claude-sonnet-5.6");
    expect(data.selectedModel.providerLabel).toBe("Anthropic");
    expect(data.workload.promptTokensPerRequest).toBe(47_000);
    expect(data.workload.totalPromptTokensPerMonth).toBe(470_000_000);
    expect(data.workload.totalOutputTokensPerMonth).toBe(10_000_000);
    expect(data.workload.promptCacheSharePct).toBeCloseTo(85.1064, 3);

    expect(data.selected.cachingActive).toBe(true);
    expect(data.selected.hitTokensPerRequest).toBe(36_000);
    expect(data.selected.missTokensPerRequest).toBe(4_000);
    expect(data.selected.perRequestUSD).toBeCloseTo(0.0376, 8);
    expect(data.selected.perMonthUSD).toBeCloseTo(376, 4);
    expect(data.selected.uncachedPerRequestUSD).toBeCloseTo(0.104, 8);
    expect(data.selected.uncachedPerMonthUSD).toBeCloseTo(1_040, 4);
    expect(data.selected.savingsVsUncachedPerMonthUSD).toBeCloseTo(664, 4);
    expect(data.selected.savingsVsUncachedPct).toBeCloseTo(63.8462, 3);
    expect(data.selected.fullHitPerMonthUSD).toBeCloseTo(280, 4);
    expect(data.selected.fullHitSavingsPct).toBeCloseTo(73.0769, 3);
    expect(data.selected.breakdown).toEqual({
      freshInputUSD: 140,
      cacheHitsUSD: 36,
      cacheMissesUSD: 100,
      outputUSD: 100,
      totalUSD: 376,
    });
    expect(data.warnings).toEqual([]);
  });

  it("computes cache break-even for write-premium and automatic providers", () => {
    const sonnet = expectOk(DEFAULT_INPUT);
    expect(sonnet.cacheBreakEven).toMatchObject({
      cachingActive: true,
      hasWritePremium: true,
      writeRetentionLabel: "5m cache write",
      writeMultiplier: 1.25,
      hitMultiplier: 0.05,
      minCacheReadsToSave: 1,
      minTotalRequests: 2,
      oneWriteDeltaPct: 25,
      oneReadDeltaPct: -35,
      fullHitSavingsPct: 95,
    });
    expect(sonnet.cacheBreakEven.summary).toContain("2 requests");

    const extended = expectOk(baseInput({ cacheRetention: "extended" }));
    expect(extended.selected.perMonthUSD).toBeCloseTo(436, 4);
    expect(extended.cacheBreakEven).toMatchObject({
      writeRetentionLabel: "1h cache write",
      writeMultiplier: 2,
      minCacheReadsToSave: 2,
      minTotalRequests: 3,
      oneWriteDeltaPct: 100,
      oneReadDeltaPct: 2.5,
    });

    // GPT-5.6 Sol uses automatic caching: no write premium, misses bill base input.
    const gptAuto = expectOk(baseInput({ model: "gpt-5.6-sol" }));
    expect(gptAuto.selected.perMonthUSD).toBeCloseTo(1_030, 4);
    expect(gptAuto.cacheBreakEven).toMatchObject({
      hasWritePremium: false,
      writeRetentionLabel: "no write premium",
      writeMultiplier: null,
      hitMultiplier: 0.1,
      minCacheReadsToSave: 0,
      minTotalRequests: 1,
      fullHitSavingsPct: 90,
    });
    expect(gptAuto.cacheBreakEven.summary).toContain("no cache-write premium");

    // Gemini 4 Carbon uses implicit caching with a 0.05x hit rate.
    const gemini = expectOk(baseInput({ model: "gemini-4-carbon" }));
    expect(gemini.selected.perMonthUSD).toBeCloseTo(712, 4);
    expect(gemini.cacheBreakEven).toMatchObject({
      hasWritePremium: false,
      hitMultiplier: 0.05,
      fullHitSavingsPct: 95,
    });
    expect(gemini.selected.breakdown.cacheMissesUSD).toBe(160);
  });

  it("applies 50% Batch pricing to input, cache rates, and output", () => {
    const data = expectOk(baseInput({ batch: true }));
    expect(data.modifiers).toMatchObject({
      batch: true,
      batchMultiplier: BATCH_MULTIPLIER,
      combinedSummary: "Batch API (-50%) + cache on (90% hits, short retention)",
    });
    expect(data.selected.perRequestUSD).toBeCloseTo(0.0188, 8);
    expect(data.selected.perMonthUSD).toBeCloseTo(188, 4);
    expect(data.selected.uncachedPerMonthUSD).toBeCloseTo(520, 4);
    expect(data.selected.savingsVsUncachedPct).toBeCloseTo(63.8462, 3);
    expect(data.selected.breakdown).toEqual({
      freshInputUSD: 70,
      cacheHitsUSD: 18,
      cacheMissesUSD: 50,
      outputUSD: 50,
      totalUSD: 188,
    });
    expect(
      data.modelComparison.every((row) => row.perMonthUSD % 1 === 0 || row.perMonthUSD > 0),
    ).toBe(true);
    const selectedRow = data.modelComparison.find((row) => row.model === "claude-sonnet-5.6");
    expect(selectedRow?.perMonthUSD).toBeCloseTo(188, 4);
  });

  it("compares all 15 models for the same workload sorted cheapest first", () => {
    const data = expectOk(DEFAULT_INPUT);
    expect(data.modelComparison).toHaveLength(15);
    expect(data.modelComparison.map((row) => row.rank)).toEqual(
      Array.from({ length: 15 }, (_, i) => i + 1),
    );
    for (let i = 1; i < data.modelComparison.length; i += 1) {
      expect(data.modelComparison[i - 1].perMonthUSD).toBeLessThanOrEqual(
        data.modelComparison[i].perMonthUSD,
      );
    }
    const byModel = Object.fromEntries(data.modelComparison.map((row) => [row.model, row]));
    expect(byModel["gpt-6-luna"]?.perMonthUSD).toBeCloseTo(20.6, 4);
    expect(byModel["claude-haiku-5.5"]?.perMonthUSD).toBeCloseTo(20.6, 4);
    expect(byModel["gpt-6-luna"]?.rank).toBe(1);
    expect(byModel["gpt-6.3-astra"]?.perMonthUSD).toBeCloseTo(1_504, 4);
    expect(byModel["claude-sonnet-5.6"]?.perMonthUSD).toBeCloseTo(376, 4);
    expect(byModel["claude-sonnet-5.6"]?.deltaVsSelectedPct).toBe(0);
    expect(byModel["claude-opus-5.6"]?.perMonthUSD).toBeCloseTo(752, 4);
    expect(byModel["gemini-4-carbon"]?.perMonthUSD).toBeCloseTo(712, 4);

    expect(data.cheapestModel).toBe("gpt-6-luna");
    expect(data.cheapestMonthlyUSD).toBeCloseTo(20.6, 4);
    // (376 - 20.6) / 20.6 = 1725.24% more expensive than the cheapest model.
    expect(data.deltaVsCheapestPct).toBeCloseTo(1725.2427, 3);
  });

  it("treats zero-prefix and zero-request edge cases cleanly", () => {
    const zeroPrefix = expectOk(
      baseInput({ cachedPrefixTokens: 0, cacheMode: "on", cacheHitRatePct: 90 }),
    );
    expect(zeroPrefix.selected.cachingActive).toBe(false);
    expect(zeroPrefix.selected.breakdown.cacheHitsUSD).toBe(0);
    expect(zeroPrefix.selected.breakdown.cacheMissesUSD).toBe(0);
    expect(zeroPrefix.selected.perRequestUSD).toBeCloseTo(0.024, 8);
    expect(zeroPrefix.warnings.some((w) => w.includes("cachedPrefixTokens is 0"))).toBe(true);

    const zeroRequests = expectOk(baseInput({ requestsPerMonth: 0 }));
    expect(zeroRequests.selected.perMonthUSD).toBe(0);
    expect(zeroRequests.modelComparison.every((row) => row.perMonthUSD === 0)).toBe(true);
    expect(zeroRequests.warnings.some((w) => w.includes("Requests per month is 0"))).toBe(true);

    const zeroEverything = expectOk(
      baseInput({
        cachedPrefixTokens: 0,
        freshInputTokensPerRequest: 0,
        outputTokensPerRequest: 0,
        requestsPerMonth: 0,
        cacheMode: "off",
        batch: false,
      }),
    );
    expect(zeroEverything.selected.perMonthUSD).toBe(0);
    expect(zeroEverything.selected.savingsVsUncachedPct).toBe(0);
    expect(zeroEverything.deltaVsCheapestPct).toBe(0);
    expect(zeroEverything.cliff.status).toBe("not-applicable");
    expect(zeroEverything.reportText).toContain("$0.00");
  });

  it("handles max-boundary workloads without overflow or NaN", () => {
    const big = expectOk(
      baseInput({
        model: "gpt-6.3-astra",
        cachedPrefixTokens: MAX_CACHED_PREFIX_TOKENS,
        freshInputTokensPerRequest: MAX_FRESH_INPUT_TOKENS,
        outputTokensPerRequest: MAX_OUTPUT_TOKENS_PER_REQUEST,
        requestsPerMonth: MAX_REQUESTS_PER_MONTH,
      }),
    );
    expect(big.workload.promptTokensPerRequest).toBe(2_000_000);
    expect(big.cliff.status).toBe("triggered");
    expect(Number.isFinite(big.selected.perMonthUSD)).toBe(true);
    expect(big.selected.perMonthUSD).toBeGreaterThan(0);
    expect(big.reportText).not.toContain("NaN");
    expect(big.reportText).not.toContain("undefined");
  });
});

describe("long-context price cliffs", () => {
  it("triggers OpenAI's 272,000-token tier strictly above the threshold", () => {
    const atThreshold = expectOk(
      baseInput({
        model: "gpt-6.3-astra",
        cachedPrefixTokens: 272_000,
        freshInputTokensPerRequest: 0,
        outputTokensPerRequest: 1_000,
        requestsPerMonth: 1,
        cacheMode: "off",
      }),
    );
    expect(atThreshold.cliff.status).toBe("near");
    expect(atThreshold.cliff.headroomTokens).toBe(0);
    expect(atThreshold.cliff.premiumPerMonthUSD).toBe(0);
    expect(atThreshold.selected.perMonthUSD).toBeCloseTo((272_000 * 8 + 1_000 * 40) / 1e6, 6);

    const overThreshold = expectOk(
      baseInput({
        model: "gpt-6.3-astra",
        cachedPrefixTokens: 272_001,
        freshInputTokensPerRequest: 0,
        outputTokensPerRequest: 1_000,
        requestsPerMonth: 1,
        cacheMode: "off",
      }),
    );
    expect(overThreshold.cliff.status).toBe("triggered");
    expect(overThreshold.cliff.longTierRates).toMatchObject({
      inputPerMTokUSD: 16,
      outputPerMTokUSD: 60,
      cachedInputPerMTokUSD: 0.8,
    });
    expect(overThreshold.selected.perMonthUSD).toBeCloseTo(4.412, 4);
    expect(overThreshold.cliff.premiumPerMonthUSD).toBeGreaterThan(0);
  });

  it("flags the near-threshold band at 90% of the limit", () => {
    const near = expectOk(
      baseInput({
        model: "gemini-3.1-pro-preview",
        cachedPrefixTokens: 180_000,
        freshInputTokensPerRequest: 0,
        outputTokensPerRequest: 1_000,
        requestsPerMonth: 1,
        cacheMode: "off",
      }),
    );
    expect(near.cliff.status).toBe("near");
    expect(near.cliff.headroomTokens).toBe(20_000);

    const safe = expectOk(
      baseInput({
        model: "gemini-3.1-pro-preview",
        cachedPrefixTokens: 179_999,
        freshInputTokensPerRequest: 0,
        outputTokensPerRequest: 1_000,
        requestsPerMonth: 1,
        cacheMode: "off",
      }),
    );
    expect(safe.cliff.status).toBe("safe");
    expect(safe.cliff.headroomTokens).toBe(20_001);
  });

  it("prices the 500k-token preset at long-context rates and flags every crossing model", () => {
    const preset = SCENARIO_PRESETS.find((p) => p.id === "half-million-prompt");
    expect(preset).toBeDefined();
    const data = expectOk(preset?.input);

    expect(data.selectedModel.model).toBe("gpt-6.3-astra");
    expect(data.workload.promptTokensPerRequest).toBe(500_000);
    expect(data.selected.perRequestUSD).toBeCloseTo(8.12, 6);
    expect(data.selected.perMonthUSD).toBeCloseTo(812, 4);
    expect(data.cliff.status).toBe("triggered");
    expect(data.cliff.thresholdTokens).toBe(272_000);
    expect(data.cliff.premiumPerRequestUSD).toBeCloseTo(4.04, 6);
    expect(data.cliff.premiumPerMonthUSD).toBeCloseTo(404, 4);
    expect(data.cliff.standardEquivalentPerMonthUSD).toBeCloseTo(408, 4);
    expect(data.warnings.some((w) => w.includes("long-context pricing triggered"))).toBe(true);

    const byModel = Object.fromEntries(data.modelComparison.map((row) => [row.model, row]));
    expect(byModel["gpt-6.2-sol"]?.cliffTriggered).toBe(true);
    expect(byModel["gpt-6-luna"]?.cliffTriggered).toBe(true);
    expect(byModel["gpt-5.6-sol"]?.cliffTriggered).toBe(true);
    expect(byModel["claude-haiku-5.5"]?.cliffTriggered).toBe(true);
    expect(byModel["claude-haiku-5.5"]?.perMonthUSD).toBeCloseTo(25.5, 4);
    expect(byModel["gemini-3.1-pro-preview"]?.cliffTriggered).toBe(true);
    expect(byModel["gemini-3.1-pro-preview"]?.perMonthUSD).toBeCloseTo(203.6, 4);
    expect(byModel["claude-opus-5.6"]?.cliffTriggered).toBe(false);
    expect(byModel["gemini-4-carbon"]?.cliffTriggered).toBe(false);
  });

  it("warns about other models crossing cliffs when the selected model stays flat", () => {
    const data = expectOk(
      baseInput({
        model: "gemini-4-carbon",
        cachedPrefixTokens: 450_000,
        freshInputTokensPerRequest: 50_000,
        outputTokensPerRequest: 2_000,
        requestsPerMonth: 100,
        cacheMode: "off",
      }),
    );
    expect(data.cliff.status).toBe("not-applicable");
    expect(data.selected.perMonthUSD).toBeCloseTo(204, 4);
    expect(data.warnings.some((w) => w.includes("long-context pricing also applies to"))).toBe(
      true,
    );
    expect(data.warnings.some((w) => w.includes("(+2 more)"))).toBe(true);
  });

  it("applies Haiku 5.5's 5x cliff to cached reads and writes above 100k", () => {
    const data = expectOk(
      baseInput({
        model: "claude-haiku-5.5",
        cachedPrefixTokens: 100_001,
        freshInputTokensPerRequest: 0,
        outputTokensPerRequest: 1_000,
        requestsPerMonth: 2,
        cacheMode: "on",
        cacheHitRatePct: 50,
      }),
    );
    expect(data.cliff.status).toBe("triggered");
    expect(data.selectedModel.rates.inputPerMTokUSD).toBeCloseTo(0.5, 6);
    expect(data.selectedModel.rates.cachedInputPerMTokUSD).toBeCloseTo(0.05, 6);
    expect(data.selectedModel.activeWritePerMTokUSD).toBeCloseTo(0.625, 6);
    // Per request: 50% hits at $0.05 + 50% writes at $0.625 + 1k output at $2.50.
    const perRequest = ((100_001 / 2) * (0.05 + 0.625)) / 1e6 + (1_000 * 2.5) / 1e6;
    expect(data.selected.perRequestUSD).toBeCloseTo(perRequest, 6);
    expect(data.selected.perMonthUSD).toBeCloseTo(perRequest * 2, 4);
  });
});

describe("input validation, overrides, and warnings", () => {
  it("rejects empty, malformed, and non-object inputs", () => {
    for (const raw of [null, undefined, 42, "claude-sonnet-5.6", [], [[1, 2]]]) {
      const result = calculateLlmCost(raw);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toContain("JSON object");
    }

    const empty = calculateLlmCost({});
    expect(empty.ok).toBe(false);
    if (!empty.ok) {
      expect(empty.field).toBe("model");
      expect(empty.error).toContain("Choose one of");
    }

    const missingField = calculateLlmCost({ ...baseInput(), cachedPrefixTokens: undefined });
    expect(missingField.ok).toBe(false);
    if (!missingField.ok) {
      expect(missingField.field).toBe("cachedPrefixTokens");
      expect(missingField.error).toContain("cachedPrefixTokens");
    }
  });

  it("rejects Unicode and non-numeric values without throwing", () => {
    const unicodeModel = calculateLlmCost({ ...baseInput(), model: "gpt-6.3-astra 🚀" });
    expect(unicodeModel.ok).toBe(false);
    if (!unicodeModel.ok) {
      expect(unicodeModel.field).toBe("model");
      expect(unicodeModel.error).toContain("Unknown model");
    }

    const longUnicode = calculateLlmCost({ ...baseInput(), model: "模型".repeat(40) });
    expect(longUnicode.ok).toBe(false);
    if (!longUnicode.ok) {
      expect(longUnicode.error.length).toBeLessThan(420);
      expect(longUnicode.error).toContain("...");
    }

    const fullWidth = calculateLlmCost({ ...baseInput(), freshInputTokensPerRequest: "７０００" });
    expect(fullWidth.ok).toBe(false);
    if (!fullWidth.ok) expect(fullWidth.field).toBe("freshInputTokensPerRequest");

    const arabicDigits = calculateLlmCost({ ...baseInput(), requestsPerMonth: "٥٠٠٠" });
    expect(arabicDigits.ok).toBe(false);
    if (!arabicDigits.ok) expect(arabicDigits.field).toBe("requestsPerMonth");

    const nonFinite = calculateLlmCost({ ...baseInput(), cacheHitRatePct: Number.NaN });
    expect(nonFinite.ok).toBe(false);
    if (!nonFinite.ok) expect(nonFinite.field).toBe("cacheHitRatePct");

    const infinite = calculateLlmCost({
      ...baseInput(),
      outputTokensPerRequest: Number.POSITIVE_INFINITY,
    });
    expect(infinite.ok).toBe(false);
    if (!infinite.ok) expect(infinite.field).toBe("outputTokensPerRequest");
  });

  it("enforces integer, range, enum, and override guards", () => {
    const cases: Array<[Partial<Record<keyof CalculatorInput, unknown>>, string]> = [
      [{ model: "gpt-7" }, "model"],
      [{ cachedPrefixTokens: -1 }, "cachedPrefixTokens"],
      [{ cachedPrefixTokens: MAX_CACHED_PREFIX_TOKENS + 1 }, "cachedPrefixTokens"],
      [{ cachedPrefixTokens: 12.5 }, "cachedPrefixTokens"],
      [{ freshInputTokensPerRequest: -5 }, "freshInputTokensPerRequest"],
      [{ freshInputTokensPerRequest: MAX_FRESH_INPUT_TOKENS + 1 }, "freshInputTokensPerRequest"],
      [{ outputTokensPerRequest: MAX_OUTPUT_TOKENS_PER_REQUEST + 1 }, "outputTokensPerRequest"],
      [{ requestsPerMonth: MAX_REQUESTS_PER_MONTH + 1 }, "requestsPerMonth"],
      [{ cacheMode: "auto" }, "cacheMode"],
      [{ cacheHitRatePct: -0.1 }, "cacheHitRatePct"],
      [{ cacheHitRatePct: 100.1 }, "cacheHitRatePct"],
      [{ cacheRetention: "5m" }, "cacheRetention"],
      [{ batch: "yes" }, "batch"],
      [{ overrideInputPerMTok: 0 }, "overrideInputPerMTok"],
      [{ overrideInputPerMTok: MAX_OVERRIDE_RATE + 1 }, "overrideInputPerMTok"],
      [{ overrideOutputPerMTok: "5" }, "overrideOutputPerMTok"],
      [{ overrideCachedPerMTok: Number.NaN }, "overrideCachedPerMTok"],
      [{ overrideCachedPerMTok: MIN_OVERRIDE_RATE / 2 }, "overrideCachedPerMTok"],
    ];
    for (const [patch, field] of cases) {
      const result = calculateLlmCost({ ...baseInput(), ...patch });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.field).toBe(field);
    }
  });

  it("applies custom rate overrides to the selected model only and preserves write multipliers", () => {
    const overridden = baseInput({
      model: "gpt-4o",
      cachedPrefixTokens: 0,
      freshInputTokensPerRequest: 1_000_000,
      outputTokensPerRequest: 0,
      requestsPerMonth: 1,
      cacheMode: "off",
      overrideInputPerMTok: 5,
      overrideOutputPerMTok: 20,
      overrideCachedPerMTok: 1,
    });
    expect(hasCustomRates(overridden)).toBe(true);
    const data = expectOk(overridden);
    expect(data.selectedModel.customRates).toBe(true);
    expect(data.selectedModel.rates.inputPerMTokUSD).toBeCloseTo(5, 6);
    expect(data.selectedModel.rates.outputPerMTokUSD).toBeCloseTo(20, 6);
    expect(data.selectedModel.rates.cachedInputPerMTokUSD).toBeCloseTo(1, 6);
    expect(data.selected.perMonthUSD).toBeCloseTo(5, 6);
    expect(data.warnings.some((w) => w.includes("custom rate overrides"))).toBe(true);

    const resolved = resolveModelRates("gpt-6.3-astra", 300_000, {
      overrideInputPerMTok: 4,
      overrideOutputPerMTok: 20,
      overrideCachedPerMTok: 0.2,
    });
    expect(resolved.tier).toBe("long-context");
    expect(resolved.rates.inputPerMTokUSD).toBeCloseTo(8, 6);
    expect(resolved.rates.outputPerMTokUSD).toBeCloseTo(30, 6);
    expect(resolved.rates.cachedInputPerMTokUSD).toBeCloseTo(0.4, 6);
    // Write premium stays at 1.25x the overridden long-context input rate.
    expect(resolved.rates.cacheWriteShortPerMTokUSD).toBeCloseTo(10, 6);
    expect(resolved.rates.cacheWriteExtendedPerMTokUSD).toBeCloseTo(20, 6);

    // Comparison rows for other models keep published rates.
    const row = data.modelComparison.find((item) => item.model === "claude-sonnet-5.6");
    expect(row?.customRates).toBe(false);
    expect(row?.perMonthUSD).toBeCloseTo(2, 4);
  });

  it("surfaces actionable modeling warnings", () => {
    const offWithPrefix = expectOk(baseInput({ cacheMode: "off" }));
    expect(offWithPrefix.warnings.some((w) => w.includes("Prompt caching is off"))).toBe(true);

    const zeroHits = expectOk(baseInput({ cacheHitRatePct: 0 }));
    expect(zeroHits.warnings.some((w) => w.includes("Cache hit rate is 0%"))).toBe(true);
    expect(zeroHits.selected.perMonthUSD).toBeCloseTo(1_240, 4);
    // Caching on with 0% hits costs $200/mo more than caching off; do not clamp the penalty to 0.
    expect(zeroHits.selected.savingsVsUncachedPerMonthUSD).toBeCloseTo(-200, 4);
    expect(zeroHits.selected.savingsVsUncachedPct).toBeCloseTo(-19.2308, 3);
    expect(zeroHits.reportText).toContain("costs $200.00/month more (19.2% higher)");

    const zeroHitsAuto = expectOk(baseInput({ model: "gpt-5.6-sol", cacheHitRatePct: 0 }));
    expect(
      zeroHitsAuto.warnings.some((w) =>
        w.includes("no cached-prefix tokens receive the discounted cache-hit rate"),
      ),
    ).toBe(true);

    const fullHits = expectOk(baseInput({ cacheHitRatePct: 100 }));
    expect(fullHits.warnings.some((w) => w.includes("Cache hit rate is 100%"))).toBe(true);

    const extendedAuto = expectOk(baseInput({ model: "gpt-5.6-sol", cacheRetention: "extended" }));
    expect(
      extendedAuto.warnings.some((w) => w.includes("Extended retention has no write fee")),
    ).toBe(true);
  });
});

describe("presets, reports, and JSON output", () => {
  it("computes every scenario preset successfully", () => {
    expect(SCENARIO_PRESETS).toHaveLength(4);
    expect(SCENARIO_PRESETS[0]?.input).toEqual(DEFAULT_INPUT);
    expect(SCENARIO_PRESETS.map((p) => p.id)).toEqual([
      "agent-coding-loop",
      "half-million-prompt",
      "json-extraction-batch",
      "support-chat-extended",
    ]);
    for (const preset of SCENARIO_PRESETS) {
      const data = expectOk(preset.input);
      expect(data.pricesCheckedOn).toBe(PRICES_CHECKED_ON);
      expect(data.reportText.length).toBeGreaterThan(600);
      expect(data.jsonText.length).toBeGreaterThan(400);
      expect(data.reportText).not.toContain("NaN");
      expect(data.reportText).not.toContain("undefined");
    }
  });

  it("prices the JSON extraction batch preset with Batch pricing", () => {
    const preset = SCENARIO_PRESETS.find((p) => p.id === "json-extraction-batch");
    const data = expectOk(preset?.input);
    expect(data.selectedModel.model).toBe("gpt-4o-mini");
    // (3,500 * $0.15 + 800 * $0.60) / 1M * 0.5 * 100,000 = $50.25
    expect(data.selected.perRequestUSD).toBeCloseTo(0.000503, 8);
    expect(data.selected.perMonthUSD).toBeCloseTo(50.25, 4);
    expect(data.selected.cachingActive).toBe(false);
    expect(data.cheapestModel).toBe("gpt-6-luna");
    // (3,500 * $0.10 + 800 * $0.50) / 1M * 0.5 * 100,000 = $37.50.
    expect(data.cheapestMonthlyUSD).toBeCloseTo(37.5, 4);
  });

  it("prices the support chat extended cache preset", () => {
    const preset = SCENARIO_PRESETS.find((p) => p.id === "support-chat-extended");
    const data = expectOk(preset?.input);
    expect(data.selectedModel.model).toBe("claude-opus-5.6");
    expect(data.selectedModel.activeWritePerMTokUSD).toBe(8);
    // Fresh 600 @ $4 + hits 6,800 @ $0.20 + misses 1,200 @ $8 + output 300 @ $20, x 200k.
    const perRequest = (600 * 4 + 6_800 * 0.2 + 1_200 * 8 + 300 * 20) / 1e6;
    expect(data.selected.perRequestUSD).toBeCloseTo(perRequest, 6);
    expect(data.selected.perMonthUSD).toBeCloseTo(perRequest * 200_000, 4);
    expect(data.cacheBreakEven.writeRetentionLabel).toBe("1h cache write");
  });

  it("produces a copyable report and a JSON payload without the report text", () => {
    const data = expectOk(DEFAULT_INPUT);
    expect(data.reportText).toContain("LLM TOKEN COST COMPARISON REPORT");
    expect(data.reportText).toContain("Prices checked 2026-12-28");
    expect(data.reportText).toContain("Claude Sonnet 5.6 (Anthropic)");
    expect(data.reportText).toContain("$376.00/month");
    expect(data.reportText).toContain("$0.0376/request");
    expect(data.reportText).toContain("PROMPT CACHE BREAK-EVEN");
    expect(data.reportText).toContain("LONG-CONTEXT CLIFF");
    expect(data.reportText).toContain("MODEL COMPARISON");
    expect(data.reportText).toContain("GPT-6 Luna");
    expect(data.reportText).toContain("Cheapest: GPT-6 Luna at $20.60/month");
    expect(data.reportText).toContain("+1725.2% vs the cheapest model");

    const parsed = JSON.parse(data.jsonText) as Record<string, unknown>;
    expect(parsed).not.toHaveProperty("reportText");
    expect(parsed).not.toHaveProperty("jsonText");
    expect(parsed).toMatchObject({
      pricesCheckedOn: "2026-12-28",
      cheapestModel: "gpt-6-luna",
      cheapestMonthlyUSD: 20.6,
    });
    expect((parsed.selected as { perMonthUSD: number }).perMonthUSD).toBeCloseTo(376, 4);
    expect((parsed.modelComparison as unknown[]).length).toBe(15);
  });

  it("renders triggered cliff lines in the report", () => {
    const preset = SCENARIO_PRESETS.find((p) => p.id === "half-million-prompt");
    const data = expectOk(preset?.input);
    expect(data.reportText).toContain(
      "TRIGGERED (OpenAI long context > 272,000 tokens): prompt 500,000 tokens exceeds 272,000",
    );
    expect(data.reportText).toContain("Cliff premium: $4.04/request, $404.00/month");
    expect(data.reportText).toContain("standard equivalent $408.00/month");
  });
});

describe("heuristic text-to-token estimator", () => {
  it("estimates prose from 4 chars/token and reports the ±15% range", () => {
    const prose = "word ".repeat(200);
    const result = estimateTokens(prose);
    expect(result.characters).toBe(1_000);
    expect(result.words).toBe(200);
    expect(result.lines).toBe(1);
    expect(result.utf8Bytes).toBe(1_000);
    expect(result.detectedKind).toBe("prose");
    expect(result.charsPerToken).toBe(4);
    expect(result.estimatedTokens).toBe(250);
    expect(result.lowTokens).toBe(213);
    expect(result.highTokens).toBe(288);
    expect(result.tokensPerWord).toBe(1.25);
    expect(result.summary).toContain("~250 tokens");
    expect(ESTIMATOR_RATIOS.prose.charsPerToken).toBe(4);
  });

  it("detects valid JSON and uses 3 chars/token", () => {
    const jsonSample = SAMPLE_TEXTS.find((s) => s.id === "json");
    expect(jsonSample).toBeDefined();
    const result = estimateTokens(jsonSample?.text ?? "");
    expect(result.detectedKind).toBe("json");
    expect(result.estimatedTokens).toBe(137);
    expect(result.lowTokens).toBe(116);
    expect(result.highTokens).toBe(158);
    expect(JSON.parse(jsonSample?.text ?? "{}")).toBeTruthy();
  });

  it("detects source code and uses 3.5 chars/token", () => {
    const codeSample = SAMPLE_TEXTS.find((s) => s.id === "code");
    expect(codeSample).toBeDefined();
    const result = estimateTokens(codeSample?.text ?? "");
    expect(result.detectedKind).toBe("code");
    expect(result.estimatedTokens).toBe(133);
    expect(result.charsPerToken).toBe(3.51);
    expect(result.tokensPerWord).toBe(2.29);
  });

  it("estimates CJK at 1 token per character and mixes CJK with Latin", () => {
    expect(CJK_CHARS_PER_TOKEN).toBe(1);
    const cjkSample = SAMPLE_TEXTS.find((s) => s.id === "cjk");
    const result = estimateTokens(cjkSample?.text ?? "");
    expect(result.detectedKind).toBe("cjk");
    expect(result.cjkCharacters).toBe(61);
    expect(result.estimatedTokens).toBe(62);
    expect(result.utf8Bytes).toBe(192);
    expect(result.tokensPerWord).toBeNull();

    const mixed = estimateTokens("Caching works well. 提示词缓存可以减少重复费用。");
    expect(mixed.detectedKind).toBe("mixed");
    expect(mixed.cjkCharacters).toBe(13);
    expect(mixed.estimatedTokens).toBeGreaterThan(17);
    expect(mixed.tokensPerWord).not.toBeNull();
  });

  it("handles empty, whitespace-only, malformed JSON, and invalid inputs", () => {
    const empty = estimateTokens("");
    expect(empty.detectedKind).toBe("empty");
    expect(empty.estimatedTokens).toBe(0);
    expect(empty.charsPerToken).toBe(0);
    expect(empty.tokensPerWord).toBeNull();
    expect(empty.summary).toBe("No text to estimate.");

    const spaces = estimateTokens("   \n\t  ");
    expect(spaces.detectedKind).toBe("empty");
    expect(spaces.estimatedTokens).toBe(0);

    // Broken JSON that starts like an object falls back to punctuation-driven code detection.
    const brokenJson = estimateTokens('{"a": 1, "b": [1, 2,');
    expect(brokenJson.detectedKind).toBe("code");
    expect(brokenJson.estimatedTokens).toBeGreaterThan(0);

    const notString = estimateTokens(null as unknown as string);
    expect(notString.detectedKind).toBe("empty");
    expect(notString.estimatedTokens).toBe(0);
  });

  it("clamps oversized samples to MAX_SAMPLE_CHARS and counts emoji safely", () => {
    const huge = "a".repeat(MAX_SAMPLE_CHARS + 500);
    const clamped = estimateTokens(huge);
    expect(clamped.truncated).toBe(true);
    expect(clamped.characters).toBe(MAX_SAMPLE_CHARS);
    expect(clamped.estimatedTokens).toBe(MAX_SAMPLE_CHARS / 4);
    expect(clamped.summary).toContain("sample clamped to first 100,000 characters");

    const emoji = estimateTokens("🚀 hello 🧮 world");
    expect(emoji.detectedKind).toBe("prose");
    expect(emoji.characters).toBe("🚀 hello 🧮 world".length);
    expect(emoji.utf8Bytes).toBeGreaterThan(emoji.characters);
    expect(emoji.words).toBe(4);
  });

  it("formats USD, rates, percentages, and integers consistently", () => {
    expect(formatUsd(0)).toBe("$0.00");
    expect(formatUsd(376)).toBe("$376.00");
    expect(formatUsd(0.0376)).toBe("$0.0376");
    expect(formatUsd(0.000123)).toBe("$0.000123");
    expect(formatUsd(-1)).toBe("-$1.00");
    expect(formatRate(2)).toBe("$2.00");
    expect(formatRate(0.125)).toBe("$0.125");
    expect(formatRate(0.075)).toBe("$0.075");
    expect(formatRate(16)).toBe("$16.00");
    expect(formatPct(63.8462)).toBe("63.8%");
    expect(formatSignedPct(25)).toBe("+25.0%");
    expect(formatSignedPct(-35)).toBe("-35.0%");
    expect(formatSignedPct(-0)).toBe("0.0%");
    expect(formatInt(1_000_000)).toBe("1,000,000");
  });
});
