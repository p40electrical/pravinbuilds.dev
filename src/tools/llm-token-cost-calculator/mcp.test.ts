import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { toolDefinition } from "./mcp";

interface ParsedReport {
  pricesCheckedOn: string;
  modifiers: { batch: boolean; batchMultiplier: number; cacheHitRatePct: number };
  selected: {
    perRequestUSD: number;
    perMonthUSD: number;
    uncachedPerMonthUSD: number;
    cacheHitsUSD?: number;
    breakdown: { cacheHitsUSD: number; cacheMissesUSD: number };
  };
  cliff: { status: string; premiumPerMonthUSD: number };
  cacheBreakEven: { minTotalRequests: number; writeRetentionLabel: string };
  modelComparison: Array<{ model: string; perMonthUSD: number; tier: string }>;
  cheapestModel: string;
  warnings: string[];
}

describe("llm-token-cost-calculator MCP adapter", () => {
  it("declares a valid remote-and-stdio definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "llm-token-cost-calculator")).toEqual([]);
    expect(toolDefinition.exposure).toBe("remote-and-stdio");
    expect(toolDefinition.name).toBe("llm_token_cost_calculator");
    expect(toolDefinition.maxInputBytes).toBe(65_536);
  });

  it("computes the default Sonnet 5.6 workload with no arguments", async () => {
    const result = await toolDefinition.execute({});
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const parsed = JSON.parse(result.data) as ParsedReport;
    expect(parsed.pricesCheckedOn).toBe("2026-12-28");
    expect(parsed.selected.perRequestUSD).toBeCloseTo(0.0376, 6);
    expect(parsed.selected.perMonthUSD).toBeCloseTo(376, 4);
    expect(parsed.selected.uncachedPerMonthUSD).toBeCloseTo(1_040, 4);
    expect(parsed.modifiers).toMatchObject({
      batch: false,
      batchMultiplier: 1,
      cacheHitRatePct: 90,
    });
    expect(parsed.cliff.status).toBe("not-applicable");
    expect(parsed.modelComparison).toHaveLength(15);
    expect(parsed.cheapestModel).toBe("gpt-6-luna");
    expect(result.stats).toMatchObject({
      selectedModel: "claude-sonnet-5.6",
      tier: "standard",
      perMonthUSD: 376,
      uncachedPerMonthUSD: 1_040,
      cheapestModel: "gpt-6-luna",
      cliffStatus: "not-applicable",
    });
  });

  it("flags the 500k-token prompt cliff on GPT-6.3 Astra", async () => {
    const result = await toolDefinition.execute({
      model: "gpt-6.3-astra",
      cachedPrefixTokens: 400_000,
      freshInputTokensPerRequest: 100_000,
      outputTokensPerRequest: 2_000,
      requestsPerMonth: 100,
      cacheMode: "off",
      cacheHitRatePct: 0,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const parsed = JSON.parse(result.data) as ParsedReport;
    expect(parsed.selected.perRequestUSD).toBeCloseTo(8.12, 6);
    expect(parsed.selected.perMonthUSD).toBeCloseTo(812, 4);
    expect(parsed.cliff.status).toBe("triggered");
    expect(parsed.cliff.premiumPerMonthUSD).toBeCloseTo(404, 4);
    expect(parsed.modelComparison.find((row) => row.model === "claude-haiku-5.5")?.tier).toBe(
      "long-context",
    );
    expect(parsed.warnings.some((w) => w.includes("long-context pricing triggered"))).toBe(true);
    expect(result.stats).toMatchObject({
      selectedModel: "gpt-6.3-astra",
      tier: "long-context",
      perMonthUSD: 812,
      cliffStatus: "triggered",
      cliffPremiumPerMonthUSD: 404,
    });
  });

  it("stacks Batch pricing, extended retention, and custom overrides", async () => {
    const result = await toolDefinition.execute({
      model: "claude-opus-5.6",
      cachedPrefixTokens: 8_000,
      freshInputTokensPerRequest: 600,
      outputTokensPerRequest: 300,
      requestsPerMonth: 200_000,
      cacheMode: "on",
      cacheHitRatePct: 85,
      cacheRetention: "extended",
      batch: true,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const parsed = JSON.parse(result.data) as ParsedReport;
    expect(parsed.modifiers.batchMultiplier).toBe(0.5);
    expect(parsed.cacheBreakEven.writeRetentionLabel).toBe("1h cache write");
    expect(parsed.cacheBreakEven.minTotalRequests).toBe(3);
    // Standard 1h per request: 600*$4 + 6,800*$0.20 + 1,200*$8 + 300*$20 = $19,360/M = $0.01936.
    // With Batch 0.5 -> $0.00968/request, and 200,000 requests -> $1,936.
    expect(parsed.selected.perRequestUSD).toBeCloseTo(0.00968, 8);
    expect(parsed.selected.perMonthUSD).toBeCloseTo(1_936, 4);
    expect(result.stats).toMatchObject({
      selectedModel: "claude-opus-5.6",
      perMonthUSD: 1_936,
      batchMultiplier: 0.5,
    });

    const overridden = await toolDefinition.execute({
      model: "gpt-4o",
      cachedPrefixTokens: 0,
      freshInputTokensPerRequest: 1_000_000,
      outputTokensPerRequest: 0,
      requestsPerMonth: 1,
      cacheMode: "off",
      overrideInputPerMTok: 5,
    });
    expect(overridden.ok).toBe(true);
    if (!overridden.ok) return;
    const parsedOverride = JSON.parse(overridden.data) as ParsedReport;
    expect(parsedOverride.selected.perMonthUSD).toBeCloseTo(5, 6);
    expect(parsedOverride.warnings.some((w) => w.includes("custom rate overrides"))).toBe(true);
    // Other comparison rows keep list rates: 1M input tokens at Sonnet 5.6's $2/MTok.
    expect(
      parsedOverride.modelComparison.find((row) => row.model === "claude-sonnet-5.6")?.perMonthUSD,
    ).toBeCloseTo(2, 4);
  });

  it("validates malformed, out-of-range, and oversized arguments", async () => {
    const badModel = await toolDefinition.execute({ model: "claude-opus-4" });
    expect(badModel.ok).toBe(false);
    if (!badModel.ok) expect(badModel.field).toBe("model");

    const negativePrefix = await toolDefinition.execute({ cachedPrefixTokens: -1 });
    expect(negativePrefix.ok).toBe(false);
    if (!negativePrefix.ok) expect(negativePrefix.field).toBe("cachedPrefixTokens");

    const nonInteger = await toolDefinition.execute({ requestsPerMonth: 12.5 });
    expect(nonInteger.ok).toBe(false);
    if (!nonInteger.ok) expect(nonInteger.field).toBe("requestsPerMonth");

    const overLimit = await toolDefinition.execute({ outputTokensPerRequest: 200_001 });
    expect(overLimit.ok).toBe(false);
    if (!overLimit.ok) expect(overLimit.field).toBe("outputTokensPerRequest");

    const badCacheMode = await toolDefinition.execute({ cacheMode: "auto" });
    expect(badCacheMode.ok).toBe(false);
    if (!badCacheMode.ok) expect(badCacheMode.field).toBe("cacheMode");

    const badHitRate = await toolDefinition.execute({ cacheHitRatePct: 101 });
    expect(badHitRate.ok).toBe(false);
    if (!badHitRate.ok) expect(badHitRate.field).toBe("cacheHitRatePct");

    const badRetention = await toolDefinition.execute({ cacheRetention: "5m" });
    expect(badRetention.ok).toBe(false);
    if (!badRetention.ok) expect(badRetention.field).toBe("cacheRetention");

    const badBatch = await toolDefinition.execute({ batch: "yes" });
    expect(badBatch.ok).toBe(false);
    if (!badBatch.ok) expect(badBatch.field).toBe("batch");

    const badOverride = await toolDefinition.execute({ overrideInputPerMTok: 0 });
    expect(badOverride.ok).toBe(false);
    if (!badOverride.ok) expect(badOverride.field).toBe("overrideInputPerMTok");

    const stringOverride = await toolDefinition.execute({ overrideCachedPerMTok: "0.1" });
    expect(stringOverride.ok).toBe(false);
    if (!stringOverride.ok) expect(stringOverride.field).toBe("overrideCachedPerMTok");

    const notAnObject = await toolDefinition.execute("claude-sonnet-5.6");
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
