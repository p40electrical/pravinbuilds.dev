import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { toolDefinition } from "./mcp";

interface ParsedReport {
  resolvedCacheMode: string;
  modifiers: { combinedMultiplier: number; batchMultiplier: number; geoMultiplier: number };
  selected: { perRunUSD: number; perMonthUSD: number; cacheReadTokensPerRun: number };
  autoBest: { mode: string; perMonthUSD: number };
  cliff: { status: string; firstTurnOverThreshold: number | null; premiumPerMonthUSD: number };
  cheapestModel: string;
  perTurn: Array<{ turn: number; billableTier: string }>;
}

describe("claude-5-6-api-cost-cache-calculator MCP adapter", () => {
  it("declares a valid remote-and-stdio definition", () => {
    expect(
      validateMcpToolDefinition(toolDefinition, "claude-5-6-api-cost-cache-calculator"),
    ).toEqual([]);
    expect(toolDefinition.exposure).toBe("remote-and-stdio");
    expect(toolDefinition.name).toBe("claude_5_6_api_cost_cache_calculator");
    expect(toolDefinition.maxInputBytes).toBe(65_536);
  });

  it("computes the default Opus 5.6 agent loop with no arguments", async () => {
    const result = await toolDefinition.execute({});
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const parsed = JSON.parse(result.data) as ParsedReport;
    expect(parsed.resolvedCacheMode).toBe("5m");
    expect(parsed.selected.perRunUSD).toBeCloseTo(0.9144, 6);
    expect(parsed.selected.perMonthUSD).toBeCloseTo(4_572, 4);
    expect(parsed.autoBest.mode).toBe("5m");
    expect(parsed.cheapestModel).toBe("haiku-5-5");
    expect(parsed.cliff.status).toBe("not-applicable");
    expect(parsed.perTurn).toHaveLength(12);
    expect(result.stats).toMatchObject({
      resolvedCacheMode: "5m",
      perMonthUSD: 4_572,
      cheapestModel: "haiku-5-5",
      cliffStatus: "not-applicable",
    });
  });

  it("warns on the Haiku 5.5 100k cliff with preset-equivalent arguments", async () => {
    const result = await toolDefinition.execute({
      model: "haiku-5-5",
      prefixTokens: 20_000,
      turnsPerRun: 18,
      historyGrowthTokensPerTurn: 5_200,
      outputTokensPerTurn: 800,
      taskRunsPerMonth: 2_000,
      gapBetweenTurnsSec: 30,
      cacheMode: "auto",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const parsed = JSON.parse(result.data) as ParsedReport;
    expect(parsed.resolvedCacheMode).toBe("5m");
    expect(parsed.selected.perRunUSD).toBeCloseTo(0.1661, 6);
    expect(parsed.selected.perMonthUSD).toBeCloseTo(332.2, 4);
    expect(parsed.cliff.status).toBe("triggered");
    expect(parsed.cliff.firstTurnOverThreshold).toBe(17);
    expect(parsed.cliff.premiumPerMonthUSD).toBeCloseTo(146.88, 4);
    expect(parsed.perTurn[16]?.billableTier).toBe("long-context-5x");
    expect(result.stats).toMatchObject({
      resolvedCacheMode: "5m",
      cliffStatus: "triggered",
      cliffPremiumPerMonthUSD: 146.88,
    });
  });

  it("stacks Batch, US residency, and 1h caching for staggered Sonnet 5.6 runs", async () => {
    const result = await toolDefinition.execute({
      model: "sonnet-5-6",
      prefixTokens: 40_000,
      turnsPerRun: 8,
      historyGrowthTokensPerTurn: 3_000,
      outputTokensPerTurn: 600,
      taskRunsPerMonth: 800,
      gapBetweenTurnsSec: 420,
      cacheMode: "auto",
      batch: true,
      inferenceGeo: "us",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const parsed = JSON.parse(result.data) as ParsedReport;
    expect(parsed.resolvedCacheMode).toBe("1h");
    expect(parsed.modifiers).toMatchObject({
      batchMultiplier: 0.5,
      geoMultiplier: 1.1,
      combinedMultiplier: 0.55,
    });
    // Sonnet 1h with Batch (0.5) then US residency (1.1): $0.202 * 1.1 = $0.2222/run.
    expect(parsed.selected.perRunUSD).toBeCloseTo(0.2222, 6);
    expect(parsed.selected.perMonthUSD).toBeCloseTo(177.76, 4);
    expect(result.stats).toMatchObject({
      resolvedCacheMode: "1h",
      perRunUSD: 0.2222,
      batchMultiplier: 0.5,
      geoMultiplier: 1.1,
    });
  });

  it("validates malformed, out-of-range, and oversized arguments", async () => {
    const badModel = await toolDefinition.execute({ model: "claude-opus-5.6" });
    expect(badModel.ok).toBe(false);
    if (!badModel.ok) expect(badModel.field).toBe("model");

    const zeroTurns = await toolDefinition.execute({ turnsPerRun: 0 });
    expect(zeroTurns.ok).toBe(false);
    if (!zeroTurns.ok) expect(zeroTurns.field).toBe("turnsPerRun");

    const badBatch = await toolDefinition.execute({ batch: "yes" });
    expect(badBatch.ok).toBe(false);
    if (!badBatch.ok) expect(badBatch.field).toBe("batch");

    const nonInteger = await toolDefinition.execute({ prefixTokens: 12.5 });
    expect(nonInteger.ok).toBe(false);
    if (!nonInteger.ok) expect(nonInteger.field).toBe("prefixTokens");

    const negativeGap = await toolDefinition.execute({ gapBetweenTurnsSec: -1 });
    expect(negativeGap.ok).toBe(false);
    if (!negativeGap.ok) expect(negativeGap.field).toBe("gapBetweenTurnsSec");

    const notAnObject = await toolDefinition.execute("opus-5-6");
    expect(notAnObject.ok).toBe(false);
    if (!notAnObject.ok) expect(notAnObject.error).toContain("JSON object");

    const huge = await toolDefinition.execute({
      model: "x".repeat(toolDefinition.maxInputBytes + 1),
    });
    expect(huge.ok).toBe(false);
    if (!huge.ok) {
      expect(huge.code).toBe("input_too_large");
      expect(huge.error).toContain("limit");
    }
  });
});
