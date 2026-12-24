import { describe, expect, it } from "vitest";
import {
  BATCH_DISCOUNT_MULTIPLIER,
  CACHE_TTL_1H_SECONDS,
  CACHE_TTL_5M_SECONDS,
  CACHE_WRITE_1H_MULTIPLIER,
  CACHE_WRITE_5M_MULTIPLIER,
  type CalculatorInput,
  type CostReport,
  calculateClaudeCost,
  computeCacheBreakEven,
  DEFAULT_INPUT,
  formatRate,
  formatUsd,
  getModelRates,
  HAIKU_CLIFF_TOKENS,
  MAX_PREFIX_TOKENS,
  MAX_TASK_RUNS_PER_MONTH,
  MAX_TURNS_PER_RUN,
  MODEL_IDS,
  MODELS,
  PRICES_CHECKED_ON,
  SCENARIO_PRESETS,
  US_RESIDENCY_MULTIPLIER,
} from "./logic";

function expectOk(input: unknown): CostReport {
  const result = calculateClaudeCost(input);
  if (!result.ok) {
    throw new Error(`Expected ok result, got error: ${result.error}`);
  }
  return result.data;
}

function baseInput(overrides: Partial<CalculatorInput> = {}): CalculatorInput {
  return {
    model: "opus-5-6",
    prefixTokens: 12_000,
    turnsPerRun: 12,
    historyGrowthTokensPerTurn: 2_500,
    outputTokensPerTurn: 700,
    taskRunsPerMonth: 5_000,
    gapBetweenTurnsSec: 25,
    cacheMode: "auto",
    batch: false,
    inferenceGeo: "global",
    ...overrides,
  };
}

describe("Claude 5.6 model pricing table", () => {
  it("matches Anthropic's published rates and cache multipliers", () => {
    expect(PRICES_CHECKED_ON).toBe("2026-12-24");
    expect(MODEL_IDS).toEqual(["opus-5-6", "sonnet-5-6", "fable-5-2", "haiku-5-5"]);

    expect(MODELS["opus-5-6"]).toMatchObject({
      inputPerMTokUSD: 4,
      outputPerMTokUSD: 20,
      cacheHitMultiplier: 0.05,
      cacheHitPerMTokUSD: 0.2,
      cacheWrite5mPerMTokUSD: 5,
      cacheWrite1hPerMTokUSD: 8,
      longContextCliff: false,
    });
    expect(MODELS["sonnet-5-6"]).toMatchObject({
      inputPerMTokUSD: 2,
      outputPerMTokUSD: 10,
      cacheHitMultiplier: 0.05,
      cacheHitPerMTokUSD: 0.1,
      cacheWrite5mPerMTokUSD: 2.5,
      cacheWrite1hPerMTokUSD: 4,
      longContextCliff: false,
    });
    expect(MODELS["fable-5-2"]).toMatchObject({
      inputPerMTokUSD: 8,
      outputPerMTokUSD: 40,
      cacheHitMultiplier: 0.025,
      cacheHitPerMTokUSD: 0.2,
      cacheWrite5mPerMTokUSD: 10,
      cacheWrite1hPerMTokUSD: 16,
      longContextCliff: false,
    });
    expect(MODELS["haiku-5-5"]).toMatchObject({
      inputPerMTokUSD: 0.1,
      outputPerMTokUSD: 0.5,
      cacheHitMultiplier: 0.1,
      cacheHitPerMTokUSD: 0.01,
      cacheWrite5mPerMTokUSD: 0.125,
      cacheWrite1hPerMTokUSD: 0.2,
      longContextCliff: true,
    });

    for (const id of MODEL_IDS) {
      const spec = MODELS[id];
      expect(spec.cacheWrite5mPerMTokUSD).toBeCloseTo(
        spec.inputPerMTokUSD * CACHE_WRITE_5M_MULTIPLIER,
        10,
      );
      expect(spec.cacheWrite1hPerMTokUSD).toBeCloseTo(
        spec.inputPerMTokUSD * CACHE_WRITE_1H_MULTIPLIER,
        10,
      );
      expect(spec.cacheHitPerMTokUSD).toBeCloseTo(
        spec.inputPerMTokUSD * spec.cacheHitMultiplier,
        10,
      );
    }
  });

  it("derives Haiku 5.5 long-context rates at exactly 5x", () => {
    const standard = getModelRates("haiku-5-5", false);
    const cliff = getModelRates("haiku-5-5", true);
    expect(standard).toMatchObject({
      tierMultiplier: 1,
      inputPerMTokUSD: 0.1,
      outputPerMTokUSD: 0.5,
      cacheHitPerMTokUSD: 0.01,
      cacheWrite5mPerMTokUSD: 0.125,
      cacheWrite1hPerMTokUSD: 0.2,
    });
    expect(cliff).toMatchObject({
      tierMultiplier: 5,
      inputPerMTokUSD: 0.5,
      outputPerMTokUSD: 2.5,
      cacheHitPerMTokUSD: 0.05,
      cacheWrite5mPerMTokUSD: 0.625,
      cacheWrite1hPerMTokUSD: 1,
    });
    // Non-Haiku models ignore the long-context tier flag.
    expect(getModelRates("opus-5-6", true).inputPerMTokUSD).toBe(4);
  });
});

describe("agent-loop cost simulation", () => {
  it("prices the default Opus 5.6 loop with a warm 5m cache", () => {
    const data = expectOk(DEFAULT_INPUT);

    expect(data.resolvedCacheMode).toBe("5m");
    expect(data.input.cacheMode).toBe("auto");
    expect(data.workload.maxPromptTokens).toBe(39_500);
    expect(data.workload.minPromptTokens).toBe(12_000);
    expect(data.workload.promptTokensPerRun).toBe(309_000);
    expect(data.workload.totalRequestsPerMonth).toBe(60_000);
    expect(data.workload.cacheStaysWarm).toBe(true);
    expect(data.workload.resolvedModeTtlSeconds).toBe(300);

    // 5m cache: write 12k @ $5/M = $0.06; 11 reads x 12k @ $0.20/M = $0.0264;
    // uncached growth 165k @ $4/M = $0.66; output 8,400 @ $20/M = $0.168.
    expect(data.selected.perRunUSD).toBeCloseTo(0.9144, 6);
    expect(data.selected.perRequestUSD).toBeCloseTo(0.0762, 8);
    expect(data.selected.perMonthUSD).toBeCloseTo(4_572, 4);
    expect(data.selected.uncachedInputCostPerRunUSD).toBeCloseTo(0.66, 6);
    expect(data.selected.cacheWriteCostPerRunUSD).toBeCloseTo(0.06, 6);
    expect(data.selected.cacheReadCostPerRunUSD).toBeCloseTo(0.0264, 6);
    expect(data.selected.outputCostPerRunUSD).toBeCloseTo(0.168, 6);
    expect(data.selected.cacheWriteTokensPerRun).toBe(12_000);
    expect(data.selected.cacheReadTokensPerRun).toBe(132_000);
    expect(data.selected.uncachedInputTokensPerRun).toBe(165_000);
    expect(data.selected.cacheReadShareOfPromptPct).toBeCloseTo(42.72, 1);

    // No cache: 309k prompt tokens @ $4/M + 8.4k output @ $20/M = $1.404/run.
    expect(data.modes.off.perRunUSD).toBeCloseTo(1.404, 6);
    expect(data.modes.off.perMonthUSD).toBeCloseTo(7_020, 4);
    expect(data.modes.off.savingsVsOffPct).toBe(0);

    // 1h cache: one $8/M write + 11 reads @ $0.20/M.
    expect(data.modes["1h"].perRunUSD).toBeCloseTo(0.9504, 6);
    expect(data.modes["1h"].perMonthUSD).toBeCloseTo(4_752, 4);

    expect(data.selectedSavingsVsOffPerMonthUSD).toBeCloseTo(2_448, 4);
    expect(data.selectedSavingsVsOffPct).toBeCloseTo(34.8718, 3);
    expect(data.autoBest).toMatchObject({ mode: "5m" });
    expect(data.autoBest.perMonthUSD).toBeCloseTo(4_572, 4);
    expect(data.savingsIfBestModePerMonthUSD).toBe(0);
    expect(data.warnings).toEqual([]);
  });

  it("builds the per-turn breakdown and totals match per-run cost", () => {
    const data = expectOk(DEFAULT_INPUT);
    expect(data.perTurn).toHaveLength(12);

    const first = data.perTurn[0];
    expect(first).toMatchObject({
      turn: 1,
      promptTokens: 12_000,
      uncachedInputTokens: 0,
      cacheWriteTokens: 12_000,
      cacheReadTokens: 0,
      outputTokens: 700,
      billableTier: "standard",
    });
    expect(first?.costUSD).toBeCloseTo((12_000 * 5) / 1_000_000 + (700 * 20) / 1_000_000, 8);

    const last = data.perTurn[11];
    expect(last).toMatchObject({
      turn: 12,
      promptTokens: 39_500,
      uncachedInputTokens: 27_500,
      cacheWriteTokens: 0,
      cacheReadTokens: 12_000,
      outputTokens: 700,
      billableTier: "standard",
    });

    const sum = data.perTurn.reduce((total, row) => total + row.costUSD, 0);
    expect(sum).toBeCloseTo(data.selected.perRunUSD, 5);
  });

  it("compares all four models for the same workload", () => {
    const data = expectOk(DEFAULT_INPUT);
    expect(data.modelComparison.map((row) => row.model)).toEqual([...MODEL_IDS]);

    const byModel = Object.fromEntries(data.modelComparison.map((row) => [row.model, row]));
    expect(byModel["fable-5-2"]?.perMonthUSD).toBeCloseTo(9_012, 4);
    expect(byModel["opus-5-6"]?.perMonthUSD).toBeCloseTo(4_572, 4);
    expect(byModel["sonnet-5-6"]?.perMonthUSD).toBeCloseTo(2_286, 4);
    expect(byModel["haiku-5-5"]?.perMonthUSD).toBeCloseTo(117.6, 4);

    expect(byModel["opus-5-6"]?.deltaVsOpusPct).toBe(0);
    expect(byModel["sonnet-5-6"]?.deltaVsOpusPct).toBeCloseTo(-50, 4);
    expect(byModel["fable-5-2"]?.deltaVsOpusPct).toBeCloseTo(97.1128, 2);
    expect(byModel["haiku-5-5"]?.deltaVsOpusPct).toBeCloseTo(-97.4278, 2);
    expect(byModel["sonnet-5-6"]?.ratioVsOpus).toBeCloseTo(0.5, 4);
    expect(byModel["haiku-5-5"]?.cliffTriggered).toBe(false);
    expect(data.cheapestModel).toBe("haiku-5-5");
    expect(data.modelComparison.every((row) => row.resolvedCacheMode === "5m")).toBe(true);
  });

  it("auto picks off when caching cannot pay back", () => {
    // One request per run: a cache write is never read.
    const single = expectOk(baseInput({ turnsPerRun: 1, cacheMode: "auto" }));
    expect(single.resolvedCacheMode).toBe("off");
    expect(single.modes["5m"].perRunUSD).toBeGreaterThan(single.modes.off.perRunUSD);
    expect(single.modes["1h"].perRunUSD).toBeGreaterThan(single.modes.off.perRunUSD);
    expect(single.warnings.some((w) => w.includes("one request per run"))).toBe(true);

    // Two requests spaced 7 minutes apart: 1h write + 1 read costs 2.05x vs 2x uncached.
    const twoStaggered = expectOk(
      baseInput({
        turnsPerRun: 2,
        gapBetweenTurnsSec: 420,
        cacheMode: "auto",
      }),
    );
    expect(twoStaggered.resolvedCacheMode).toBe("off");
    expect(twoStaggered.modes["1h"].perRunUSD).toBeGreaterThan(twoStaggered.modes.off.perRunUSD);
    expect(twoStaggered.warnings.some((w) => w.includes("third request"))).toBe(true);

    // Gaps beyond the 1h TTL expire every cache: auto stays off.
    const expired = expectOk(
      baseInput({
        turnsPerRun: 4,
        gapBetweenTurnsSec: CACHE_TTL_1H_SECONDS + 1,
        cacheMode: "auto",
      }),
    );
    expect(expired.resolvedCacheMode).toBe("off");
    expect(expired.warnings.some((w) => w.includes("beyond the 1-hour cache TTL"))).toBe(true);
  });

  it("auto picks 1h for staggered turns inside the 1h window and flags manual mismatches", () => {
    const staggered = expectOk(
      baseInput({
        model: "sonnet-5-6",
        prefixTokens: 40_000,
        turnsPerRun: 8,
        historyGrowthTokensPerTurn: 3_000,
        outputTokensPerTurn: 600,
        taskRunsPerMonth: 800,
        gapBetweenTurnsSec: 420,
        batch: true,
      }),
    );
    expect(staggered.requestedCacheMode).toBe("auto");
    expect(staggered.resolvedCacheMode).toBe("1h");
    expect(staggered.workload.cacheStaysWarm).toBe(true);
    expect(staggered.modifiers.combinedMultiplier).toBe(0.5);
    // 1h: write 40k @ $4/M = $0.16; 7 reads @ $0.10/M = $0.028; uncached 84k @ $2/M = $0.168;
    // output 4,800 @ $10/M = $0.048; total $0.404 -> 50% Batch = $0.202/run.
    expect(staggered.selected.perRunUSD).toBeCloseTo(0.202, 6);
    expect(staggered.selected.perMonthUSD).toBeCloseTo(161.6, 4);
    expect(staggered.modes.off.perRunUSD).toBeCloseTo(0.428, 6);
    expect(staggered.modes["5m"].perRunUSD).toBeCloseTo(0.508, 6);
    expect(staggered.selectedSavingsVsOffPerMonthUSD).toBeCloseTo(180.8, 4);
    expect(staggered.selectedSavingsVsOffPct).toBeCloseTo(52.8037, 3);
    expect(staggered.selected.cacheWriteTokensPerRun).toBe(40_000);
    expect(staggered.selected.cacheReadTokensPerRun).toBe(280_000);

    const manualFive = expectOk(
      baseInput({
        model: "sonnet-5-6",
        prefixTokens: 40_000,
        turnsPerRun: 8,
        historyGrowthTokensPerTurn: 3_000,
        outputTokensPerTurn: 600,
        taskRunsPerMonth: 800,
        gapBetweenTurnsSec: 420,
        batch: true,
        cacheMode: "5m",
      }),
    );
    expect(manualFive.resolvedCacheMode).toBe("5m");
    expect(manualFive.selected.perRunUSD).toBeCloseTo(0.508, 6);
    expect(manualFive.modes["5m"].cacheReadTokensPerRun).toBe(0);
    expect(manualFive.modes["5m"].cacheWriteTokensPerRun).toBe(320_000);
    expect(manualFive.savingsIfBestModePerMonthUSD).toBeCloseTo(244.8, 4);
    expect(manualFive.warnings.some((w) => w.includes("Auto cache would pick 1h"))).toBe(true);
    expect(manualFive.warnings.some((w) => w.includes("past the 300s 5-minute cache TTL"))).toBe(
      true,
    );

    const manualHourFast = expectOk(baseInput({ cacheMode: "1h", gapBetweenTurnsSec: 25 }));
    expect(manualHourFast.resolvedCacheMode).toBe("1h");
    expect(
      manualHourFast.warnings.some((w) => w.includes("inside the 5-minute cache window")),
    ).toBe(true);
    expect(manualHourFast.savingsIfBestModePerMonthUSD).toBeGreaterThan(0);
  });

  it("stacks Batch and US residency multipliers multiplicatively", () => {
    const data = expectOk(
      baseInput({
        prefixTokens: 1_000_000,
        turnsPerRun: 1,
        historyGrowthTokensPerTurn: 0,
        outputTokensPerTurn: 0,
        taskRunsPerMonth: 1,
        gapBetweenTurnsSec: 0,
        cacheMode: "off",
        batch: true,
        inferenceGeo: "us",
      }),
    );
    expect(data.modifiers).toMatchObject({
      batchMultiplier: BATCH_DISCOUNT_MULTIPLIER,
      geoMultiplier: US_RESIDENCY_MULTIPLIER,
      combinedMultiplier: 0.55,
    });
    // 1M input @ $4 * 0.5 Batch * 1.1 US = $2.20.
    expect(data.selected.perRunUSD).toBeCloseTo(2.2, 6);
    expect(data.modifiers.summary).toContain("Batch API (-50%)");
    expect(data.modifiers.summary).toContain("US-only inference (+10%)");

    const fable = expectOk(SCENARIO_PRESETS.find((p) => p.id === "fable-us-burst")?.input);
    expect(fable.resolvedCacheMode).toBe("5m");
    expect(fable.selected.perRunUSD).toBeCloseTo(0.51392, 6);
    expect(fable.selected.perMonthUSD).toBeCloseTo(5_139.2, 4);
    expect(fable.modes.off.perMonthUSD).toBeCloseTo(12_672, 4);
  });

  it("treats the 5m and 1h TTL boundaries exactly", () => {
    const warmFive = expectOk(
      baseInput({
        turnsPerRun: 2,
        gapBetweenTurnsSec: CACHE_TTL_5M_SECONDS,
        cacheMode: "5m",
      }),
    );
    expect(warmFive.selected.cacheReadTokensPerRun).toBe(12_000);
    expect(warmFive.workload.cacheStaysWarm).toBe(true);

    const coldFive = expectOk(
      baseInput({
        turnsPerRun: 2,
        gapBetweenTurnsSec: CACHE_TTL_5M_SECONDS + 0.001,
        cacheMode: "5m",
      }),
    );
    expect(coldFive.selected.cacheReadTokensPerRun).toBe(0);
    expect(coldFive.selected.cacheWriteTokensPerRun).toBe(24_000);
    expect(coldFive.workload.cacheStaysWarm).toBe(false);

    const warmHour = expectOk(
      baseInput({
        turnsPerRun: 2,
        gapBetweenTurnsSec: CACHE_TTL_1H_SECONDS,
        cacheMode: "1h",
      }),
    );
    expect(warmHour.selected.cacheReadTokensPerRun).toBe(12_000);
    expect(warmHour.workload.cacheStaysWarm).toBe(true);

    const coldHour = expectOk(
      baseInput({
        turnsPerRun: 2,
        gapBetweenTurnsSec: CACHE_TTL_1H_SECONDS + 0.001,
        cacheMode: "1h",
      }),
    );
    expect(coldHour.selected.cacheReadTokensPerRun).toBe(0);
    expect(coldHour.workload.cacheStaysWarm).toBe(false);
  });
});

describe("Haiku 5.5 100k prompt-token cliff", () => {
  it("keeps standard rates at exactly 100,000 prompt tokens and switches at 100,001", () => {
    const atThreshold = expectOk({
      ...baseInput(),
      model: "haiku-5-5",
      prefixTokens: HAIKU_CLIFF_TOKENS,
      turnsPerRun: 1,
      historyGrowthTokensPerTurn: 0,
      outputTokensPerTurn: 1_000,
      taskRunsPerMonth: 1,
      gapBetweenTurnsSec: 10,
      cacheMode: "off",
    });
    expect(atThreshold.cliff.status).toBe("near");
    expect(atThreshold.cliff.firstTurnOverThreshold).toBeNull();
    expect(atThreshold.cliff.headroomTokens).toBe(0);
    // 100,000 * $0.10/M + 1,000 * $0.50/M = $0.01 + $0.0005.
    expect(atThreshold.selected.perRunUSD).toBeCloseTo(0.0105, 8);

    const overThreshold = expectOk({
      ...baseInput(),
      model: "haiku-5-5",
      prefixTokens: HAIKU_CLIFF_TOKENS + 1,
      turnsPerRun: 1,
      historyGrowthTokensPerTurn: 0,
      outputTokensPerTurn: 1_000,
      taskRunsPerMonth: 1,
      gapBetweenTurnsSec: 10,
      cacheMode: "off",
    });
    expect(overThreshold.cliff.status).toBe("triggered");
    expect(overThreshold.cliff.firstTurnOverThreshold).toBe(1);
    expect(overThreshold.cliff.turnsOverThreshold).toBe(1);
    // 100,001 * $0.50/M + 1,000 * $2.50/M = $0.0500005 + $0.0025.
    expect(overThreshold.selected.perRunUSD).toBeCloseTo(0.052501, 6);
    expect(overThreshold.cliff.premiumPerRunUSD).toBeCloseTo(0.042, 6);
  });

  it("bills cached prefix reads and writes at 5x when the request prompt is over 100k", () => {
    const data = expectOk({
      ...baseInput(),
      model: "haiku-5-5",
      prefixTokens: HAIKU_CLIFF_TOKENS + 1,
      turnsPerRun: 2,
      historyGrowthTokensPerTurn: 0,
      outputTokensPerTurn: 0,
      taskRunsPerMonth: 1,
      gapBetweenTurnsSec: 10,
      cacheMode: "5m",
    });
    expect(data.cliff.status).toBe("triggered");
    // Turn 1 write: 100,001 * $0.625/M; turn 2 read: 100,001 * $0.05/M.
    const expected = (100_001 * (0.625 + 0.05)) / 1_000_000;
    expect(data.selected.perRunUSD).toBeCloseTo(expected, 6);
    expect(data.selected.cacheWriteCostPerRunUSD).toBeCloseTo(0.062501, 6);
    expect(data.selected.cacheReadCostPerRunUSD).toBeCloseTo(0.005, 6);
    expect(data.perTurn.every((turn) => turn.billableTier === "long-context-5x")).toBe(true);
  });

  it("models the Haiku cliff preset with exact turn crossing and premium", () => {
    const preset = SCENARIO_PRESETS.find((p) => p.id === "haiku-100k-cliff");
    expect(preset).toBeDefined();
    const data = expectOk(preset?.input);

    expect(data.resolvedCacheMode).toBe("5m");
    expect(data.workload.maxPromptTokens).toBe(108_400);
    expect(data.cliff.status).toBe("triggered");
    expect(data.cliff.firstTurnOverThreshold).toBe(17);
    expect(data.cliff.turnsOverThreshold).toBe(2);
    expect(data.cliff.headroomTokens).toBe(0);
    expect(data.cliff.message).toContain("turn 17 of 18");
    expect(data.warnings.some((w) => w.includes("cliff triggered"))).toBe(true);

    expect(data.perTurn[15]?.promptTokens).toBe(98_000);
    expect(data.perTurn[15]?.billableTier).toBe("standard");
    expect(data.perTurn[16]?.promptTokens).toBe(103_200);
    expect(data.perTurn[16]?.billableTier).toBe("long-context-5x");
    expect(data.perTurn[17]?.promptTokens).toBe(108_400);
    expect(data.perTurn[17]?.billableTier).toBe("long-context-5x");

    expect(data.selected.perRunUSD).toBeCloseTo(0.1661, 6);
    expect(data.selected.perMonthUSD).toBeCloseTo(332.2, 4);
    expect(data.modes.off.perRunUSD).toBeCloseTo(0.2106, 6);
    expect(data.modes.off.perMonthUSD).toBeCloseTo(421.2, 4);
    expect(data.modes["1h"].perRunUSD).toBeCloseTo(0.1676, 6);

    expect(data.cliff.standardEquivalentPerRunUSD).toBeCloseTo(0.09266, 6);
    expect(data.cliff.premiumPerRunUSD).toBeCloseTo(0.07344, 6);
    expect(data.cliff.premiumPerMonthUSD).toBeCloseTo(146.88, 4);

    // Model comparison flags Haiku's cliff and keeps other models standard.
    const haikuRow = data.modelComparison.find((row) => row.model === "haiku-5-5");
    const opusRow = data.modelComparison.find((row) => row.model === "opus-5-6");
    expect(haikuRow?.cliffTriggered).toBe(true);
    expect(haikuRow?.resolvedCacheMode).toBe("5m");
    expect(haikuRow?.perMonthUSD).toBeCloseTo(332.2, 4);
    expect(opusRow?.cliffTriggered).toBe(false);
    // Opus on the same 18-turn workload, 5m cache: uncached growth 795,600 @ $4/M,
    // 20k write @ $5/M, 17 x 20k reads @ $0.20/M, 14,400 output @ $20/M = $3.6384/run.
    const opusPerRun =
      (795_600 * 4) / 1_000_000 +
      (20_000 * 5) / 1_000_000 +
      (17 * 20_000 * 0.2) / 1_000_000 +
      (18 * 800 * 20) / 1_000_000;
    expect(opusRow?.perRunUSD).toBeCloseTo(opusPerRun, 5);
  });

  it("flags the near-cliff range and prefers explicit cliff reporting for non-Haiku models", () => {
    const near = expectOk({
      ...baseInput(),
      model: "haiku-5-5",
      prefixTokens: 90_000,
      turnsPerRun: 1,
      historyGrowthTokensPerTurn: 0,
      outputTokensPerTurn: 100,
      taskRunsPerMonth: 1,
      cacheMode: "off",
      gapBetweenTurnsSec: 10,
    });
    expect(near.cliff.status).toBe("near");
    expect(near.cliff.headroomTokens).toBe(10_000);
    expect(near.cliff.premiumPerRunUSD).toBe(0);
    expect(near.warnings.some((w) => w.includes("close to its 100,000-token cliff"))).toBe(true);

    const safe = expectOk({
      ...baseInput(),
      model: "haiku-5-5",
      prefixTokens: 20_000,
      turnsPerRun: 4,
      historyGrowthTokensPerTurn: 5_000,
      taskRunsPerMonth: 1,
      cacheMode: "auto",
      gapBetweenTurnsSec: 10,
    });
    expect(safe.cliff.status).toBe("safe");
    expect(safe.cliff.maxPromptTokens).toBe(35_000);
    expect(safe.cliff.headroomTokens).toBe(65_000);
    expect(safe.warnings).toEqual([]);

    // Selecting Opus with a 120k prompt must not hide Haiku's cliff in the comparison table.
    const opusOver = expectOk(
      baseInput({
        model: "opus-5-6",
        prefixTokens: 120_000,
        turnsPerRun: 1,
        historyGrowthTokensPerTurn: 0,
        outputTokensPerTurn: 500,
        taskRunsPerMonth: 100,
        cacheMode: "auto",
        gapBetweenTurnsSec: 10,
      }),
    );
    expect(opusOver.cliff.status).toBe("not-applicable");
    expect(opusOver.cliff.message).toContain("flat per-token pricing");
    const haikuRow = opusOver.modelComparison.find((row) => row.model === "haiku-5-5");
    expect(haikuRow?.cliffTriggered).toBe(true);
    expect(haikuRow?.perMonthUSD).toBeCloseTo(((120_000 * 0.5 + 500 * 2.5) * 100) / 1_000_000, 4);
  });
});

describe("prompt-cache break-even math", () => {
  it("computes the exact read count and savings for every model", () => {
    const opus = computeCacheBreakEven("opus-5-6");
    expect(opus.cacheHitMultiplier).toBe(0.05);
    expect(opus.fiveMinute).toMatchObject({
      writeMultiplier: 1.25,
      minReadsToSave: 1,
      minTotalRequests: 2,
      uncachedFactorAtBreakEven: 2,
    });
    expect(opus.fiveMinute.costFactorAtBreakEven).toBeCloseTo(1.3, 6);
    expect(opus.fiveMinute.savingsPctAtBreakEven).toBeCloseTo(35, 4);
    expect(opus.fiveMinute.oneRequestDeltaPct).toBeCloseTo(25, 4);
    expect(opus.fiveMinute.oneReadDeltaPct).toBeCloseTo(-35, 4);
    expect(opus.oneHour).toMatchObject({
      writeMultiplier: 2,
      minReadsToSave: 2,
      minTotalRequests: 3,
      uncachedFactorAtBreakEven: 3,
    });
    expect(opus.oneHour.costFactorAtBreakEven).toBeCloseTo(2.1, 6);
    expect(opus.oneHour.savingsPctAtBreakEven).toBeCloseTo(30, 4);
    expect(opus.oneHour.oneRequestDeltaPct).toBeCloseTo(100, 4);
    expect(opus.oneHour.oneReadDeltaPct).toBeCloseTo(2.5, 4);
    expect(opus.staggeredGap).toEqual({
      oneHourBeatsFiveMinuteMinRequests: 2,
      oneHourBeatsUncachedMinRequests: 3,
    });

    const sonnet = computeCacheBreakEven("sonnet-5-6");
    expect(sonnet.fiveMinute.minReadsToSave).toBe(1);
    expect(sonnet.oneHour.minReadsToSave).toBe(2);
    expect(sonnet.fiveMinute.savingsPctAtBreakEven).toBeCloseTo(35, 4);
    expect(sonnet.oneHour.savingsPctAtBreakEven).toBeCloseTo(30, 4);

    const fable = computeCacheBreakEven("fable-5-2");
    expect(fable.cacheHitMultiplier).toBe(0.025);
    expect(fable.fiveMinute.costFactorAtBreakEven).toBeCloseTo(1.275, 6);
    expect(fable.fiveMinute.savingsPctAtBreakEven).toBeCloseTo(36.25, 4);
    expect(fable.oneHour.costFactorAtBreakEven).toBeCloseTo(2.05, 6);
    expect(fable.oneHour.savingsPctAtBreakEven).toBeCloseTo(31.6667, 3);
    expect(fable.oneHour.oneReadDeltaPct).toBeCloseTo(1.25, 4);
    expect(fable.staggeredGap.oneHourBeatsFiveMinuteMinRequests).toBe(2);

    const haiku = computeCacheBreakEven("haiku-5-5");
    expect(haiku.cacheHitMultiplier).toBe(0.1);
    expect(haiku.fiveMinute.costFactorAtBreakEven).toBeCloseTo(1.35, 6);
    expect(haiku.fiveMinute.savingsPctAtBreakEven).toBeCloseTo(32.5, 4);
    expect(haiku.oneHour.costFactorAtBreakEven).toBeCloseTo(2.2, 6);
    expect(haiku.oneHour.savingsPctAtBreakEven).toBeCloseTo(26.6667, 3);
    expect(haiku.oneHour.oneReadDeltaPct).toBeCloseTo(5, 4);
    expect(haiku.staggeredGap.oneHourBeatsFiveMinuteMinRequests).toBe(2);
  });

  it("embeds the selected model's break-even and report lines", () => {
    const data = expectOk(baseInput({ model: "fable-5-2", cacheMode: "auto" }));
    expect(data.breakEven.cacheHitMultiplier).toBe(0.025);
    expect(data.reportText).toContain("PROMPT-CACHE BREAK-EVEN (Claude Fable 5.2");
    expect(data.reportText).toContain("5m write (1.25x): saves from 1 cache read");
    expect(data.reportText).toContain("1h write (2.00x): saves from 2 cache reads");
    expect(data.reportText).toContain("saves 36.3%");
    expect(data.reportText).toContain("After 1 read it is +1.3% vs uncached.");
  });
});

describe("input validation, edge cases, and Unicode", () => {
  it("rejects empty, malformed, and non-object inputs", () => {
    for (const raw of [null, undefined, 42, "opus-5-6", [], [[1, 2]]]) {
      const result = calculateClaudeCost(raw);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toContain("JSON object");
    }

    const empty = calculateClaudeCost({});
    expect(empty.ok).toBe(false);
    if (!empty.ok) {
      expect(empty.field).toBe("model");
      expect(empty.error).toContain("Choose one of");
    }

    const missingField = calculateClaudeCost({ ...baseInput(), prefixTokens: undefined });
    expect(missingField.ok).toBe(false);
    if (!missingField.ok) {
      expect(missingField.field).toBe("prefixTokens");
      expect(missingField.error).toContain("prefixTokens");
    }
  });

  it("rejects Unicode and non-numeric field values without throwing", () => {
    const unicodeModel = calculateClaudeCost({
      ...baseInput(),
      model: "claude-opus-5.6 🚀",
    });
    expect(unicodeModel.ok).toBe(false);
    if (!unicodeModel.ok) {
      expect(unicodeModel.field).toBe("model");
      expect(unicodeModel.error).toContain("Unknown model");
    }

    const longUnicode = calculateClaudeCost({
      ...baseInput(),
      model: `${"模型".repeat(40)}`,
    });
    expect(longUnicode.ok).toBe(false);
    if (!longUnicode.ok) {
      expect(longUnicode.error.length).toBeLessThan(200);
      expect(longUnicode.error).toContain("...");
    }

    const unicodeNumber = calculateClaudeCost({
      ...baseInput(),
      prefixTokens: "１２０００",
    });
    expect(unicodeNumber.ok).toBe(false);
    if (!unicodeNumber.ok) expect(unicodeNumber.field).toBe("prefixTokens");

    const arabicDigits = calculateClaudeCost({
      ...baseInput(),
      taskRunsPerMonth: "٥٠٠٠",
    });
    expect(arabicDigits.ok).toBe(false);
    if (!arabicDigits.ok) expect(arabicDigits.field).toBe("taskRunsPerMonth");

    const nonFinite = calculateClaudeCost({
      ...baseInput(),
      gapBetweenTurnsSec: Number.NaN,
    });
    expect(nonFinite.ok).toBe(false);
    if (!nonFinite.ok) expect(nonFinite.field).toBe("gapBetweenTurnsSec");

    const infinite = calculateClaudeCost({
      ...baseInput(),
      outputTokensPerTurn: Number.POSITIVE_INFINITY,
    });
    expect(infinite.ok).toBe(false);
    if (!infinite.ok) expect(infinite.field).toBe("outputTokensPerTurn");
  });

  it("enforces integer, range, and enum guards", () => {
    const cases: Array<[Partial<Record<keyof CalculatorInput, unknown>>, string]> = [
      [{ model: "gpt-5" }, "model"],
      [{ prefixTokens: -1 }, "prefixTokens"],
      [{ prefixTokens: MAX_PREFIX_TOKENS + 1 }, "prefixTokens"],
      [{ prefixTokens: 12.5 }, "prefixTokens"],
      [{ turnsPerRun: 0 }, "turnsPerRun"],
      [{ turnsPerRun: MAX_TURNS_PER_RUN + 1 }, "turnsPerRun"],
      [{ turnsPerRun: 2.5 }, "turnsPerRun"],
      [{ historyGrowthTokensPerTurn: -5 }, "historyGrowthTokensPerTurn"],
      [{ outputTokensPerTurn: -1 }, "outputTokensPerTurn"],
      [{ taskRunsPerMonth: MAX_TASK_RUNS_PER_MONTH + 1 }, "taskRunsPerMonth"],
      [{ gapBetweenTurnsSec: -0.1 }, "gapBetweenTurnsSec"],
      [{ gapBetweenTurnsSec: 86_401 }, "gapBetweenTurnsSec"],
      [{ cacheMode: "15m" }, "cacheMode"],
      [{ batch: "yes" }, "batch"],
      [{ inferenceGeo: "eu" }, "inferenceGeo"],
    ];
    for (const [patch, field] of cases) {
      const result = calculateClaudeCost({ ...baseInput(), ...patch });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.field).toBe(field);
    }
  });

  it("handles zero workloads, zero prefixes, and max-boundary workloads", () => {
    const zero = expectOk(
      baseInput({
        prefixTokens: 0,
        turnsPerRun: 1,
        historyGrowthTokensPerTurn: 0,
        outputTokensPerTurn: 0,
        taskRunsPerMonth: 0,
        gapBetweenTurnsSec: 0,
        cacheMode: "auto",
      }),
    );
    expect(zero.resolvedCacheMode).toBe("off");
    expect(zero.selected.perRunUSD).toBe(0);
    expect(zero.selected.perMonthUSD).toBe(0);
    expect(zero.selectedSavingsVsOffPct).toBe(0);
    expect(zero.cliff.status).toBe("not-applicable");
    expect(zero.cheapestModel).toBe(MODEL_IDS[0]);
    expect(zero.modelComparison.every((row) => row.perMonthUSD === 0)).toBe(true);
    expect(zero.reportText).toContain("$0.00");

    const zeroPrefix = expectOk(baseInput({ prefixTokens: 0, turnsPerRun: 3, cacheMode: "5m" }));
    expect(zeroPrefix.selected.cacheReadTokensPerRun).toBe(0);
    expect(zeroPrefix.selected.cacheWriteTokensPerRun).toBe(0);
    expect(zeroPrefix.selected.perRunUSD).toBeCloseTo(zeroPrefix.modes.off.perRunUSD, 6);

    const big = expectOk({
      ...baseInput(),
      model: "haiku-5-5",
      prefixTokens: MAX_PREFIX_TOKENS,
      turnsPerRun: MAX_TURNS_PER_RUN,
      historyGrowthTokensPerTurn: 500_000,
      outputTokensPerTurn: 200_000,
      taskRunsPerMonth: MAX_TASK_RUNS_PER_MONTH,
      gapBetweenTurnsSec: 10,
      cacheMode: "auto",
    });
    expect(big.perTurn).toHaveLength(MAX_TURNS_PER_RUN);
    expect(big.workload.maxPromptTokens).toBe(
      MAX_PREFIX_TOKENS + (MAX_TURNS_PER_RUN - 1) * 500_000,
    );
    expect(big.cliff.status).toBe("triggered");
    expect(big.cliff.firstTurnOverThreshold).toBe(1);
    expect(big.cliff.turnsOverThreshold).toBe(MAX_TURNS_PER_RUN);
    expect(Number.isFinite(big.selected.perMonthUSD)).toBe(true);
    expect(big.selected.perMonthUSD).toBeGreaterThan(0);
  });

  it("formats USD, rates, and token counts consistently", () => {
    expect(formatUsd(0)).toBe("$0.00");
    expect(formatUsd(4572)).toBe("$4,572.00");
    expect(formatUsd(0.9144)).toBe("$0.9144");
    expect(formatUsd(0.000123)).toBe("$0.000123");
    expect(formatRate(4)).toBe("$4.00");
    expect(formatRate(0.1)).toBe("$0.10");
    expect(formatRate(0.125)).toBe("$0.125");
    expect(formatRate(0.625)).toBe("$0.625");
    expect(formatRate(2.5)).toBe("$2.50");
    expect(formatRate(16)).toBe("$16.00");
  });
});

describe("presets, reports, and JSON output", () => {
  it("computes every scenario preset successfully", () => {
    expect(SCENARIO_PRESETS).toHaveLength(4);
    expect(SCENARIO_PRESETS[0]?.input).toEqual(DEFAULT_INPUT);
    for (const preset of SCENARIO_PRESETS) {
      const data = expectOk(preset.input);
      expect(data.pricesCheckedOn).toBe(PRICES_CHECKED_ON);
      expect(data.reportText.length).toBeGreaterThan(400);
      expect(data.jsonText.length).toBeGreaterThan(200);
    }
  });

  it("produces a copyable report and a JSON payload that excludes the report text", () => {
    const data = expectOk(DEFAULT_INPUT);
    expect(data.reportText).toContain("CLAUDE 5.6 API COST, PROMPT-CACHE & 100k-CLIFF REPORT");
    expect(data.reportText).toContain("Claude Opus 5.6");
    expect(data.reportText).toContain("$4,572.00/month");
    expect(data.reportText).toContain("CACHE STRATEGY");
    expect(data.reportText).toContain("MODEL COMPARISON");
    expect(data.reportText).toContain("Claude Haiku 5.5");
    expect(data.reportText).toContain("$117.60");
    expect(data.reportText).toContain("HAIKU 5.5 100k CLIFF");
    expect(data.reportText).toContain("Not applicable");
    expect(data.reportText).not.toContain("undefined");
    expect(data.reportText).not.toContain("NaN");

    const parsed = JSON.parse(data.jsonText) as Record<string, unknown>;
    expect(parsed).not.toHaveProperty("reportText");
    expect(parsed).not.toHaveProperty("jsonText");
    expect(parsed).toMatchObject({
      pricesCheckedOn: "2026-12-24",
      resolvedCacheMode: "5m",
      cheapestModel: "haiku-5-5",
    });
    expect((parsed.selected as { perMonthUSD: number }).perMonthUSD).toBeCloseTo(4_572, 4);
    expect((parsed.perTurn as unknown[]).length).toBe(12);
  });

  it("renders the Haiku cliff report lines with actionable premium figures", () => {
    const preset = SCENARIO_PRESETS.find((p) => p.id === "haiku-100k-cliff");
    const data = expectOk(preset?.input);
    expect(data.reportText).toContain("TRIGGERED: 2 of 18 requests exceed 100,000 prompt tokens");
    expect(data.reportText).toContain("turn 17");
    expect(data.reportText).toContain("$146.88/month");
    expect(data.reportText).toContain("$0.0734/run");
    expect(data.reportText).toContain("* includes Haiku 5.5 5x long-context turns");
  });
});
