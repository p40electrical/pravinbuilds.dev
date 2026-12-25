/**
 * Pure pricing logic for Claude 5.6 API agent loops: Opus 5.6, Sonnet 5.6, Fable 5.2,
 * and Haiku 5.5 token rates, 5-minute vs 1-hour prompt-cache break-even math, stacking
 * 50% Batch discounts and 1.1x US-only inference residency, and Haiku 5.5's 5x price
 * jump above 100,000 prompt tokens per request.
 *
 * No React, DOM, or network imports so the same functions run in unit tests, the browser
 * island, and MCP/API adapters.
 */

export const PRICES_CHECKED_ON = "2026-12-24";

/** Prompt tokens per request above which Claude Haiku 5.5 switches to 5x rates. */
export const HAIKU_CLIFF_TOKENS = 100_000;
export const HAIKU_CLIFF_MULTIPLIER = 5;
export const BATCH_DISCOUNT_MULTIPLIER = 0.5;
export const US_RESIDENCY_MULTIPLIER = 1.1;
export const CACHE_WRITE_5M_MULTIPLIER = 1.25;
export const CACHE_WRITE_1H_MULTIPLIER = 2;
export const CACHE_TTL_5M_SECONDS = 300;
export const CACHE_TTL_1H_SECONDS = 3_600;

/** Haiku prompts at or above 90% of the cliff are flagged as "near". */
export const NEAR_CLIFF_RATIO = 0.9;

export const MAX_PREFIX_TOKENS = 1_000_000;
export const MIN_TURNS_PER_RUN = 1;
export const MAX_TURNS_PER_RUN = 500;
export const MAX_HISTORY_GROWTH_TOKENS = 500_000;
export const MAX_OUTPUT_TOKENS_PER_TURN = 200_000;
export const MAX_TASK_RUNS_PER_MONTH = 1_000_000;
export const MAX_GAP_SECONDS = 86_400;

export type ModelId = "opus-5-6" | "sonnet-5-6" | "fable-5-2" | "haiku-5-5";
export const MODEL_IDS: readonly ModelId[] = ["opus-5-6", "sonnet-5-6", "fable-5-2", "haiku-5-5"];

export type CacheMode = "auto" | "off" | "5m" | "1h";
export type ResolvedCacheMode = "off" | "5m" | "1h";
export type InferenceGeo = "global" | "us";
export const CACHE_MODES: readonly CacheMode[] = ["auto", "off", "5m", "1h"];
export const INFERENCE_GEOS: readonly InferenceGeo[] = ["global", "us"];

export interface ModelSpec {
  id: ModelId;
  /** Full display name, e.g. "Claude Opus 5.6". */
  name: string;
  /** Compact label for tables and preset buttons. */
  shortName: string;
  inputPerMTokUSD: number;
  outputPerMTokUSD: number;
  cacheHitMultiplier: number;
  cacheHitPerMTokUSD: number;
  cacheWrite5mPerMTokUSD: number;
  cacheWrite1hPerMTokUSD: number;
  /** True only for Claude Haiku 5.5, which bills 5x over 100,000 prompt tokens. */
  longContextCliff: boolean;
}

/** Published Anthropic API rates in USD per million tokens (checked 2026-12-24). */
export const MODELS: Record<ModelId, ModelSpec> = {
  "opus-5-6": {
    id: "opus-5-6",
    name: "Claude Opus 5.6",
    shortName: "Opus 5.6",
    inputPerMTokUSD: 4,
    outputPerMTokUSD: 20,
    cacheHitMultiplier: 0.05,
    cacheHitPerMTokUSD: 0.2,
    cacheWrite5mPerMTokUSD: 5,
    cacheWrite1hPerMTokUSD: 8,
    longContextCliff: false,
  },
  "sonnet-5-6": {
    id: "sonnet-5-6",
    name: "Claude Sonnet 5.6",
    shortName: "Sonnet 5.6",
    inputPerMTokUSD: 2,
    outputPerMTokUSD: 10,
    cacheHitMultiplier: 0.05,
    cacheHitPerMTokUSD: 0.1,
    cacheWrite5mPerMTokUSD: 2.5,
    cacheWrite1hPerMTokUSD: 4,
    longContextCliff: false,
  },
  "fable-5-2": {
    id: "fable-5-2",
    name: "Claude Fable 5.2",
    shortName: "Fable 5.2",
    inputPerMTokUSD: 8,
    outputPerMTokUSD: 40,
    cacheHitMultiplier: 0.025,
    cacheHitPerMTokUSD: 0.2,
    cacheWrite5mPerMTokUSD: 10,
    cacheWrite1hPerMTokUSD: 16,
    longContextCliff: false,
  },
  "haiku-5-5": {
    id: "haiku-5-5",
    name: "Claude Haiku 5.5",
    shortName: "Haiku 5.5",
    inputPerMTokUSD: 0.1,
    outputPerMTokUSD: 0.5,
    cacheHitMultiplier: 0.1,
    cacheHitPerMTokUSD: 0.01,
    cacheWrite5mPerMTokUSD: 0.125,
    cacheWrite1hPerMTokUSD: 0.2,
    longContextCliff: true,
  },
};

export interface CalculatorInput {
  model: ModelId;
  /** Cacheable static prefix per request: system prompt, tool schemas, fixed instructions. */
  prefixTokens: number;
  /** Requests in one agent-loop run; each request re-sends the prefix plus transcript. */
  turnsPerRun: number;
  /** Tokens added to the transcript between turns (tool results, prior assistant output). */
  historyGrowthTokensPerTurn: number;
  outputTokensPerTurn: number;
  taskRunsPerMonth: number;
  /** Wall-clock gap between successive requests in a run. Drives 5m/1h cache reuse. */
  gapBetweenTurnsSec: number;
  cacheMode: CacheMode;
  /** Batch API applies a 50% discount to input, output, and cache token rates. */
  batch: boolean;
  /** "us" applies the 1.1x US-only inference residency multiplier. */
  inferenceGeo: InferenceGeo;
}

export interface CalculatorError {
  ok: false;
  error: string;
  field?: string;
  line?: number;
  column?: number;
}

export interface TurnBreakdown {
  turn: number;
  promptTokens: number;
  uncachedInputTokens: number;
  cacheWriteTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  billableTier: "standard" | "long-context-5x";
  costUSD: number;
}

export interface ModeCost {
  mode: ResolvedCacheMode;
  cacheWriteMultiplier: number | null;
  cacheTtlSeconds: number | null;
  perRunUSD: number;
  perRequestUSD: number;
  perMonthUSD: number;
  uncachedInputTokensPerRun: number;
  cacheWriteTokensPerRun: number;
  cacheReadTokensPerRun: number;
  outputTokensPerRun: number;
  totalPromptTokensPerRun: number;
  uncachedInputCostPerRunUSD: number;
  cacheWriteCostPerRunUSD: number;
  cacheReadCostPerRunUSD: number;
  outputCostPerRunUSD: number;
  cacheReadShareOfPromptPct: number;
  savingsVsOffPerMonthUSD: number;
  savingsVsOffPct: number;
}

export interface CacheBreakEvenPoint {
  writeMultiplier: number;
  minReadsToSave: number;
  minTotalRequests: number;
  costFactorAtBreakEven: number;
  uncachedFactorAtBreakEven: number;
  savingsPctAtBreakEven: number;
  /** Delta vs uncached for a single request (write with no read): +25% for 5m, +100% for 1h. */
  oneRequestDeltaPct: number;
  /** Delta vs two uncached requests when one write is followed by one read. */
  oneReadDeltaPct: number;
}

export interface CacheBreakEvenInfo {
  cacheHitMultiplier: number;
  fiveMinute: CacheBreakEvenPoint;
  oneHour: CacheBreakEvenPoint;
  /** When turns are spaced over 5 minutes and within 1 hour, 1h beats repeated 5m writes. */
  staggeredGap: {
    oneHourBeatsFiveMinuteMinRequests: number;
    oneHourBeatsUncachedMinRequests: number;
  };
}

export type CliffStatus = "not-applicable" | "safe" | "near" | "triggered";

export interface CliffReport {
  status: CliffStatus;
  model: ModelId;
  thresholdTokens: number;
  multiplier: number;
  maxPromptTokens: number;
  headroomTokens: number | null;
  firstTurnOverThreshold: number | null;
  turnsOverThreshold: number;
  premiumPerRunUSD: number;
  premiumPerMonthUSD: number;
  standardEquivalentPerRunUSD: number;
  message: string;
}

export interface ModelComparisonRow {
  model: ModelId;
  name: string;
  shortName: string;
  inputPerMTokUSD: number;
  outputPerMTokUSD: number;
  cacheHitPerMTokUSD: number;
  cacheHitMultiplier: number;
  resolvedCacheMode: ResolvedCacheMode;
  perRunUSD: number;
  perMonthUSD: number;
  savingsVsUncachedPct: number;
  deltaVsOpusPct: number;
  ratioVsOpus: number;
  cliffTriggered: boolean;
}

export interface ModifiersSummary {
  batch: boolean;
  inferenceGeo: InferenceGeo;
  batchMultiplier: number;
  geoMultiplier: number;
  combinedMultiplier: number;
  summary: string;
}

export interface WorkloadSummary {
  turnsPerRun: number;
  totalRequestsPerMonth: number;
  prefixTokens: number;
  minPromptTokens: number;
  maxPromptTokens: number;
  promptTokensPerRun: number;
  promptTokensPerMonth: number;
  outputTokensPerRun: number;
  outputTokensPerMonth: number;
  gapBetweenTurnsSec: number;
  resolvedModeTtlSeconds: number | null;
  cacheStaysWarm: boolean;
  firstCliffTurn: number | null;
}

export interface CostReportCore {
  pricesCheckedOn: string;
  input: CalculatorInput;
  model: ModelSpec;
  modifiers: ModifiersSummary;
  workload: WorkloadSummary;
  requestedCacheMode: CacheMode;
  resolvedCacheMode: ResolvedCacheMode;
  selected: ModeCost;
  modes: Record<ResolvedCacheMode, ModeCost>;
  autoBest: { mode: ResolvedCacheMode; perRunUSD: number; perMonthUSD: number };
  savingsIfBestModePerMonthUSD: number;
  selectedSavingsVsOffPerMonthUSD: number;
  selectedSavingsVsOffPct: number;
  breakEven: CacheBreakEvenInfo;
  cliff: CliffReport;
  modelComparison: ModelComparisonRow[];
  cheapestModel: ModelId;
  perTurn: TurnBreakdown[];
  warnings: string[];
}

export interface CostReport extends CostReportCore {
  reportText: string;
  jsonText: string;
}

export type CalculatorResponse = { ok: true; data: CostReport } | CalculatorError;

export interface ScenarioPreset {
  id: string;
  label: string;
  description: string;
  input: CalculatorInput;
}

export const DEFAULT_INPUT: CalculatorInput = {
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
};

export const SCENARIO_PRESETS: readonly ScenarioPreset[] = [
  {
    id: "opus-agent-loop",
    label: "Opus 5.6 agent loop",
    description:
      "12 turns, 12k cacheable prefix, 2.5k transcript growth, 25s between turns, 5,000 runs/month.",
    input: DEFAULT_INPUT,
  },
  {
    id: "haiku-100k-cliff",
    label: "Haiku 5.5 100k cliff",
    description:
      "18 turns growing from 20k to 108.4k prompt tokens; turns 17-18 cross Haiku's 100k cliff.",
    input: {
      model: "haiku-5-5",
      prefixTokens: 20_000,
      turnsPerRun: 18,
      historyGrowthTokensPerTurn: 5_200,
      outputTokensPerTurn: 800,
      taskRunsPerMonth: 2_000,
      gapBetweenTurnsSec: 30,
      cacheMode: "auto",
      batch: false,
      inferenceGeo: "global",
    },
  },
  {
    id: "batch-1h-pause",
    label: "Batch + 1h pause",
    description:
      "Sonnet 5.6 Batch API workload with 7-minute gaps: 1h cache beats repeated 5m writes and uncached.",
    input: {
      model: "sonnet-5-6",
      prefixTokens: 40_000,
      turnsPerRun: 8,
      historyGrowthTokensPerTurn: 3_000,
      outputTokensPerTurn: 600,
      taskRunsPerMonth: 800,
      gapBetweenTurnsSec: 420,
      cacheMode: "auto",
      batch: true,
      inferenceGeo: "global",
    },
  },
  {
    id: "fable-us-burst",
    label: "Fable 5.2 US burst",
    description:
      "Fable 5.2 with US-only inference (1.1x), 32k prefix, 4 turns, and 0.025x cache hits across 10,000 runs.",
    input: {
      model: "fable-5-2",
      prefixTokens: 32_000,
      turnsPerRun: 4,
      historyGrowthTokensPerTurn: 1_000,
      outputTokensPerTurn: 500,
      taskRunsPerMonth: 10_000,
      gapBetweenTurnsSec: 20,
      cacheMode: "auto",
      batch: false,
      inferenceGeo: "us",
    },
  },
];

export interface ModelRates {
  tierMultiplier: number;
  inputPerMTokUSD: number;
  outputPerMTokUSD: number;
  cacheHitPerMTokUSD: number;
  cacheWrite5mPerMTokUSD: number;
  cacheWrite1hPerMTokUSD: number;
}

export function getModelRates(model: ModelId, longContextTier = false): ModelRates {
  const spec = MODELS[model];
  const tierMultiplier = longContextTier && spec.longContextCliff ? HAIKU_CLIFF_MULTIPLIER : 1;
  return {
    tierMultiplier,
    inputPerMTokUSD: spec.inputPerMTokUSD * tierMultiplier,
    outputPerMTokUSD: spec.outputPerMTokUSD * tierMultiplier,
    cacheHitPerMTokUSD: spec.cacheHitPerMTokUSD * tierMultiplier,
    cacheWrite5mPerMTokUSD: spec.cacheWrite5mPerMTokUSD * tierMultiplier,
    cacheWrite1hPerMTokUSD: spec.cacheWrite1hPerMTokUSD * tierMultiplier,
  };
}

function roundTo(value: number, decimals: number): number {
  if (!Number.isFinite(value) || value === 0) return 0;
  const factor = 10 ** decimals;
  return Math.round((value + Math.sign(value) * Number.EPSILON) * factor) / factor;
}

export function formatInt(value: number): string {
  if (!Number.isFinite(value)) return "—";
  return Math.round(value).toLocaleString("en-US");
}

/** Adaptive USD formatting: 2 decimals for dollars, 4 for cents, 6 for sub-cent amounts. */
export function formatUsd(value: number): string {
  if (!Number.isFinite(value)) return "—";
  if (value === 0) return "$0.00";
  const abs = Math.abs(value);
  const digits = abs < 0.01 ? 6 : abs < 1 ? 4 : 2;
  const body = abs.toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  return value < 0 ? `-$${body}` : `$${body}`;
}

/** USD per-MTok rate formatting: at least 2 decimals, up to 4 when needed. */
export function formatRate(value: number): string {
  if (!Number.isFinite(value)) return "—";
  const sign = value < 0 ? "-" : "";
  const fixed = Math.abs(value).toFixed(4).replace(/0+$/, "");
  const [wholePart = "0", fracPart = ""] = fixed.split(".");
  const frac = fracPart.length < 2 ? fracPart.padEnd(2, "0") : fracPart;
  return `${sign}$${Number(wholePart).toLocaleString("en-US")}.${frac}`;
}

export function formatPct(value: number, digits = 1): string {
  if (!Number.isFinite(value)) return "—";
  return `${value.toFixed(digits)}%`;
}

export function formatSignedPct(value: number, digits = 1): string {
  if (!Number.isFinite(value)) return "—";
  const rounded = Number(value.toFixed(digits));
  if (Object.is(rounded, -0) || rounded === 0) return `${(0).toFixed(digits)}%`;
  return `${rounded > 0 ? "+" : ""}${rounded.toFixed(digits)}%`;
}

function formatFactor(value: number): string {
  if (!Number.isFinite(value)) return "—";
  const fixed = value.toFixed(3);
  return fixed.endsWith("0") ? fixed.slice(0, -1) : fixed;
}

function isModelId(value: string): value is ModelId {
  return (MODEL_IDS as readonly string[]).includes(value);
}

function isCacheMode(value: string): value is CacheMode {
  return (CACHE_MODES as readonly string[]).includes(value);
}

function isInferenceGeo(value: string): value is InferenceGeo {
  return (INFERENCE_GEOS as readonly string[]).includes(value);
}

function truncateForMessage(value: string, max = 40): string {
  return value.length > max ? `${value.slice(0, max)}...` : value;
}

function readIntegerField(
  record: Record<string, unknown>,
  field: string,
  min: number,
  max: number,
): { ok: true; value: number } | CalculatorError {
  const raw = record[field];
  if (typeof raw !== "number") {
    return {
      ok: false,
      error: `"${field}" must be an integer between ${min} and ${max}.`,
      field,
    };
  }
  if (!Number.isFinite(raw)) {
    return {
      ok: false,
      error: `"${field}" must be a finite number between ${min} and ${max}.`,
      field,
    };
  }
  if (!Number.isInteger(raw)) {
    return {
      ok: false,
      error: `"${field}" must be an integer between ${min} and ${max}.`,
      field,
    };
  }
  if (raw < min || raw > max) {
    return {
      ok: false,
      error: `"${field}" must be between ${min} and ${max}.`,
      field,
    };
  }
  return { ok: true, value: raw };
}

function readFiniteNumberField(
  record: Record<string, unknown>,
  field: string,
  min: number,
  max: number,
): { ok: true; value: number } | CalculatorError {
  const raw = record[field];
  if (typeof raw !== "number" || !Number.isFinite(raw)) {
    return {
      ok: false,
      error: `"${field}" must be a finite number between ${min} and ${max}.`,
      field,
    };
  }
  if (raw < min || raw > max) {
    return {
      ok: false,
      error: `"${field}" must be between ${min} and ${max}.`,
      field,
    };
  }
  return { ok: true, value: raw };
}

function validateInput(raw: unknown): { ok: true; input: CalculatorInput } | CalculatorError {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "Calculator input must be a JSON object." };
  }
  const record = raw as Record<string, unknown>;

  const modelRaw = record.model;
  if (typeof modelRaw !== "string" || !isModelId(modelRaw)) {
    const detail =
      typeof modelRaw === "string"
        ? `Unknown model "${truncateForMessage(modelRaw)}".`
        : `"model" must be a string.`;
    return {
      ok: false,
      error: `${detail} Choose one of: ${MODEL_IDS.join(", ")}.`,
      field: "model",
    };
  }

  const prefixTokens = readIntegerField(record, "prefixTokens", 0, MAX_PREFIX_TOKENS);
  if (!prefixTokens.ok) return prefixTokens;

  const turnsPerRun = readIntegerField(record, "turnsPerRun", MIN_TURNS_PER_RUN, MAX_TURNS_PER_RUN);
  if (!turnsPerRun.ok) return turnsPerRun;

  const growth = readIntegerField(
    record,
    "historyGrowthTokensPerTurn",
    0,
    MAX_HISTORY_GROWTH_TOKENS,
  );
  if (!growth.ok) return growth;

  const outputTokensPerTurn = readIntegerField(
    record,
    "outputTokensPerTurn",
    0,
    MAX_OUTPUT_TOKENS_PER_TURN,
  );
  if (!outputTokensPerTurn.ok) return outputTokensPerTurn;

  const taskRunsPerMonth = readIntegerField(record, "taskRunsPerMonth", 0, MAX_TASK_RUNS_PER_MONTH);
  if (!taskRunsPerMonth.ok) return taskRunsPerMonth;

  const gap = readFiniteNumberField(record, "gapBetweenTurnsSec", 0, MAX_GAP_SECONDS);
  if (!gap.ok) return gap;

  const cacheModeRaw = record.cacheMode;
  if (typeof cacheModeRaw !== "string" || !isCacheMode(cacheModeRaw)) {
    return {
      ok: false,
      error: `"cacheMode" must be one of: auto, off, 5m, 1h.`,
      field: "cacheMode",
    };
  }

  const batchRaw = record.batch;
  if (typeof batchRaw !== "boolean") {
    return { ok: false, error: `"batch" must be a boolean.`, field: "batch" };
  }

  const geoRaw = record.inferenceGeo;
  if (typeof geoRaw !== "string" || !isInferenceGeo(geoRaw)) {
    return {
      ok: false,
      error: `"inferenceGeo" must be one of: global, us.`,
      field: "inferenceGeo",
    };
  }

  return {
    ok: true,
    input: {
      model: modelRaw,
      prefixTokens: prefixTokens.value,
      turnsPerRun: turnsPerRun.value,
      historyGrowthTokensPerTurn: growth.value,
      outputTokensPerTurn: outputTokensPerTurn.value,
      taskRunsPerMonth: taskRunsPerMonth.value,
      gapBetweenTurnsSec: gap.value,
      cacheMode: cacheModeRaw,
      batch: batchRaw,
      inferenceGeo: geoRaw,
    },
  };
}

interface ModeSimulation {
  mode: ResolvedCacheMode;
  perRunUSD: number;
  perMonthUSD: number;
  uncachedInputTokensPerRun: number;
  cacheWriteTokensPerRun: number;
  cacheReadTokensPerRun: number;
  outputTokensPerRun: number;
  totalPromptTokensPerRun: number;
  uncachedInputCostPerRunUSD: number;
  cacheWriteCostPerRunUSD: number;
  cacheReadCostPerRunUSD: number;
  outputCostPerRunUSD: number;
  turns: TurnBreakdown[];
}

function combinedModifier(input: CalculatorInput): number {
  return (
    (input.batch ? BATCH_DISCOUNT_MULTIPLIER : 1) *
    (input.inferenceGeo === "us" ? US_RESIDENCY_MULTIPLIER : 1)
  );
}

function ttlForMode(mode: ResolvedCacheMode): number | null {
  if (mode === "5m") return CACHE_TTL_5M_SECONDS;
  if (mode === "1h") return CACHE_TTL_1H_SECONDS;
  return null;
}

function simulateMode(
  input: CalculatorInput,
  model: ModelId,
  mode: ResolvedCacheMode,
  applyCliff: boolean,
  includeTurns: boolean,
): ModeSimulation {
  const spec = MODELS[model];
  const modifier = combinedModifier(input);
  const ttl = ttlForMode(mode);
  const turns: TurnBreakdown[] = [];

  let uncachedInputTokensPerRun = 0;
  let cacheWriteTokensPerRun = 0;
  let cacheReadTokensPerRun = 0;
  let outputTokensPerRun = 0;
  let totalPromptTokensPerRun = 0;
  let uncachedInputCostPerRunUSD = 0;
  let cacheWriteCostPerRunUSD = 0;
  let cacheReadCostPerRunUSD = 0;
  let outputCostPerRunUSD = 0;
  let perRunUSD = 0;

  for (let turn = 1; turn <= input.turnsPerRun; turn += 1) {
    const promptTokens = input.prefixTokens + (turn - 1) * input.historyGrowthTokensPerTurn;
    // With caching off the whole prompt is billed as uncached input. With 5m/1h
    // caching, cache reads/writes cover the prefix and only transcript growth is uncached.
    const uncachedInputTokens =
      mode === "off" ? promptTokens : (turn - 1) * input.historyGrowthTokensPerTurn;
    const cliffTurn = applyCliff && spec.longContextCliff && promptTokens > HAIKU_CLIFF_TOKENS;
    const rates = getModelRates(model, cliffTurn);

    let cacheWriteTokens = 0;
    let cacheReadTokens = 0;
    if (mode !== "off" && input.prefixTokens > 0) {
      if (turn === 1) {
        // First request writes the prefix; every later request either hits or rewrites.
        cacheWriteTokens = input.prefixTokens;
      } else if (ttl !== null && input.gapBetweenTurnsSec <= ttl) {
        cacheReadTokens = input.prefixTokens;
      } else {
        cacheWriteTokens = input.prefixTokens;
      }
    }

    const uncachedCost = (uncachedInputTokens * rates.inputPerMTokUSD) / 1_000_000;
    const writeRate = mode === "1h" ? rates.cacheWrite1hPerMTokUSD : rates.cacheWrite5mPerMTokUSD;
    const writeCost = (cacheWriteTokens * writeRate) / 1_000_000;
    const readCost = (cacheReadTokens * rates.cacheHitPerMTokUSD) / 1_000_000;
    const outputCost = (input.outputTokensPerTurn * rates.outputPerMTokUSD) / 1_000_000;
    const turnCost = (uncachedCost + writeCost + readCost + outputCost) * modifier;

    uncachedInputTokensPerRun += uncachedInputTokens;
    cacheWriteTokensPerRun += cacheWriteTokens;
    cacheReadTokensPerRun += cacheReadTokens;
    outputTokensPerRun += input.outputTokensPerTurn;
    totalPromptTokensPerRun += promptTokens;
    uncachedInputCostPerRunUSD += uncachedCost * modifier;
    cacheWriteCostPerRunUSD += writeCost * modifier;
    cacheReadCostPerRunUSD += readCost * modifier;
    outputCostPerRunUSD += outputCost * modifier;
    perRunUSD += turnCost;

    if (includeTurns) {
      turns.push({
        turn,
        promptTokens,
        uncachedInputTokens,
        cacheWriteTokens,
        cacheReadTokens,
        outputTokens: input.outputTokensPerTurn,
        billableTier: cliffTurn ? "long-context-5x" : "standard",
        costUSD: roundTo(turnCost, 8),
      });
    }
  }

  return {
    mode,
    perRunUSD,
    perMonthUSD: perRunUSD * input.taskRunsPerMonth,
    uncachedInputTokensPerRun,
    cacheWriteTokensPerRun,
    cacheReadTokensPerRun,
    outputTokensPerRun,
    totalPromptTokensPerRun,
    uncachedInputCostPerRunUSD,
    cacheWriteCostPerRunUSD,
    cacheReadCostPerRunUSD,
    outputCostPerRunUSD,
    turns,
  };
}

function toModeCost(sim: ModeSimulation, input: CalculatorInput, off: ModeSimulation): ModeCost {
  const savingsPerMonth = (off.perRunUSD - sim.perRunUSD) * input.taskRunsPerMonth;
  const savingsPct =
    off.perRunUSD > 0 ? ((off.perRunUSD - sim.perRunUSD) / off.perRunUSD) * 100 : 0;
  const share =
    sim.totalPromptTokensPerRun > 0
      ? (sim.cacheReadTokensPerRun / sim.totalPromptTokensPerRun) * 100
      : 0;
  return {
    mode: sim.mode,
    cacheWriteMultiplier:
      sim.mode === "5m"
        ? CACHE_WRITE_5M_MULTIPLIER
        : sim.mode === "1h"
          ? CACHE_WRITE_1H_MULTIPLIER
          : null,
    cacheTtlSeconds: ttlForMode(sim.mode),
    perRunUSD: roundTo(sim.perRunUSD, 6),
    perRequestUSD: roundTo(input.turnsPerRun > 0 ? sim.perRunUSD / input.turnsPerRun : 0, 8),
    perMonthUSD: roundTo(sim.perMonthUSD, 4),
    uncachedInputTokensPerRun: sim.uncachedInputTokensPerRun,
    cacheWriteTokensPerRun: sim.cacheWriteTokensPerRun,
    cacheReadTokensPerRun: sim.cacheReadTokensPerRun,
    outputTokensPerRun: sim.outputTokensPerRun,
    totalPromptTokensPerRun: sim.totalPromptTokensPerRun,
    uncachedInputCostPerRunUSD: roundTo(sim.uncachedInputCostPerRunUSD, 6),
    cacheWriteCostPerRunUSD: roundTo(sim.cacheWriteCostPerRunUSD, 6),
    cacheReadCostPerRunUSD: roundTo(sim.cacheReadCostPerRunUSD, 6),
    outputCostPerRunUSD: roundTo(sim.outputCostPerRunUSD, 6),
    cacheReadShareOfPromptPct: roundTo(share, 2),
    savingsVsOffPerMonthUSD: roundTo(savingsPerMonth, 4),
    savingsVsOffPct: roundTo(savingsPct, 4),
  };
}

function breakEvenPoint(writeMultiplier: number, hitMultiplier: number): CacheBreakEvenPoint {
  let minReadsToSave = 0;
  while (minReadsToSave <= 1_000) {
    const cached = writeMultiplier + minReadsToSave * hitMultiplier;
    const uncached = 1 + minReadsToSave;
    if (cached < uncached - 1e-12) break;
    minReadsToSave += 1;
  }
  const minTotalRequests = minReadsToSave + 1;
  const costFactorAtBreakEven = writeMultiplier + minReadsToSave * hitMultiplier;
  const uncachedFactorAtBreakEven = 1 + minReadsToSave;
  const savingsPctAtBreakEven =
    ((uncachedFactorAtBreakEven - costFactorAtBreakEven) / uncachedFactorAtBreakEven) * 100;
  const oneRequestDeltaPct = (writeMultiplier / 1 - 1) * 100;
  const oneReadDeltaPct = ((writeMultiplier + hitMultiplier) / 2 - 1) * 100;

  return {
    writeMultiplier,
    minReadsToSave,
    minTotalRequests,
    costFactorAtBreakEven: roundTo(costFactorAtBreakEven, 6),
    uncachedFactorAtBreakEven,
    savingsPctAtBreakEven: roundTo(savingsPctAtBreakEven, 4),
    oneRequestDeltaPct: roundTo(oneRequestDeltaPct, 4),
    oneReadDeltaPct: roundTo(oneReadDeltaPct, 4),
  };
}

export function computeCacheBreakEven(model: ModelId): CacheBreakEvenInfo {
  const spec = MODELS[model];
  const hit = spec.cacheHitMultiplier;
  let staggeredMin = 2;
  while (staggeredMin <= 1_000) {
    const oneHour = CACHE_WRITE_1H_MULTIPLIER + (staggeredMin - 1) * hit;
    const repeatedFiveMinute = CACHE_WRITE_5M_MULTIPLIER * staggeredMin;
    if (oneHour < repeatedFiveMinute - 1e-12) break;
    staggeredMin += 1;
  }
  const oneHour = breakEvenPoint(CACHE_WRITE_1H_MULTIPLIER, hit);
  return {
    cacheHitMultiplier: hit,
    fiveMinute: breakEvenPoint(CACHE_WRITE_5M_MULTIPLIER, hit),
    oneHour,
    staggeredGap: {
      oneHourBeatsFiveMinuteMinRequests: staggeredMin,
      oneHourBeatsUncachedMinRequests: oneHour.minTotalRequests,
    },
  };
}

function pickBestMode(sims: Record<ResolvedCacheMode, ModeSimulation>): ResolvedCacheMode {
  let best: ResolvedCacheMode = "off";
  if (sims["5m"].perRunUSD < sims[best].perRunUSD - 1e-12) best = "5m";
  if (sims["1h"].perRunUSD < sims[best].perRunUSD - 1e-12) best = "1h";
  return best;
}

function buildCliffReport(
  input: CalculatorInput,
  model: ModelId,
  actualSelected: ModeSimulation,
  noCliffSelected: ModeSimulation | null,
): CliffReport {
  const spec = MODELS[model];
  const lastTurn = input.turnsPerRun;
  const maxPromptTokens = input.prefixTokens + (lastTurn - 1) * input.historyGrowthTokensPerTurn;

  if (!spec.longContextCliff) {
    return {
      status: "not-applicable",
      model,
      thresholdTokens: HAIKU_CLIFF_TOKENS,
      multiplier: HAIKU_CLIFF_MULTIPLIER,
      maxPromptTokens,
      headroomTokens: null,
      firstTurnOverThreshold: null,
      turnsOverThreshold: 0,
      premiumPerRunUSD: 0,
      premiumPerMonthUSD: 0,
      standardEquivalentPerRunUSD: roundTo(actualSelected.perRunUSD, 6),
      message: `${spec.name} has flat per-token pricing across its context window; the 100,000-token 5x cliff applies only to Claude Haiku 5.5.`,
    };
  }

  let firstOver: number | null = null;
  let turnsOver = 0;
  for (let turn = 1; turn <= input.turnsPerRun; turn += 1) {
    const promptTokens = input.prefixTokens + (turn - 1) * input.historyGrowthTokensPerTurn;
    if (promptTokens > HAIKU_CLIFF_TOKENS) {
      if (firstOver === null) firstOver = turn;
      turnsOver += 1;
    }
  }

  const headroom = Math.max(0, HAIKU_CLIFF_TOKENS - maxPromptTokens);
  const premiumPerRun = noCliffSelected
    ? Math.max(0, actualSelected.perRunUSD - noCliffSelected.perRunUSD)
    : 0;
  const premiumPerMonth = premiumPerRun * input.taskRunsPerMonth;
  const standardEquivalent = noCliffSelected ? noCliffSelected.perRunUSD : actualSelected.perRunUSD;

  if (firstOver !== null) {
    const message = `Claude Haiku 5.5 cliff triggered: turn ${firstOver} of ${input.turnsPerRun} crosses 100,000 prompt tokens (peak ${formatInt(maxPromptTokens)}). ${turnsOver} of ${input.turnsPerRun} requests are billed at 5x rates ($0.50 input, $2.50 output, $0.05 cache hits, $0.625 5m / $1.00 1h cache writes per MTok), adding ${formatUsd(premiumPerRun)} per run and ${formatUsd(premiumPerMonth)} per month versus standard Haiku rates.`;
    return {
      status: "triggered",
      model,
      thresholdTokens: HAIKU_CLIFF_TOKENS,
      multiplier: HAIKU_CLIFF_MULTIPLIER,
      maxPromptTokens,
      headroomTokens: 0,
      firstTurnOverThreshold: firstOver,
      turnsOverThreshold: turnsOver,
      premiumPerRunUSD: roundTo(premiumPerRun, 6),
      premiumPerMonthUSD: roundTo(premiumPerMonth, 4),
      standardEquivalentPerRunUSD: roundTo(standardEquivalent, 6),
      message,
    };
  }

  if (maxPromptTokens >= HAIKU_CLIFF_TOKENS * NEAR_CLIFF_RATIO) {
    const message = `Claude Haiku 5.5 is close to its 100,000-token cliff: the peak prompt is ${formatInt(maxPromptTokens)} tokens (${formatInt(headroom)} below). Any request over 100,000 prompt tokens pays 5x rates, so verify token counts before adding context or turns.`;
    return {
      status: "near",
      model,
      thresholdTokens: HAIKU_CLIFF_TOKENS,
      multiplier: HAIKU_CLIFF_MULTIPLIER,
      maxPromptTokens,
      headroomTokens: headroom,
      firstTurnOverThreshold: null,
      turnsOverThreshold: 0,
      premiumPerRunUSD: 0,
      premiumPerMonthUSD: 0,
      standardEquivalentPerRunUSD: roundTo(actualSelected.perRunUSD, 6),
      message,
    };
  }

  return {
    status: "safe",
    model,
    thresholdTokens: HAIKU_CLIFF_TOKENS,
    multiplier: HAIKU_CLIFF_MULTIPLIER,
    maxPromptTokens,
    headroomTokens: headroom,
    firstTurnOverThreshold: null,
    turnsOverThreshold: 0,
    premiumPerRunUSD: 0,
    premiumPerMonthUSD: 0,
    standardEquivalentPerRunUSD: roundTo(actualSelected.perRunUSD, 6),
    message: `No Haiku cliff: the peak prompt is ${formatInt(maxPromptTokens)} tokens, ${formatInt(headroom)} below the 100,000-token threshold.`,
  };
}

function buildModifiers(input: CalculatorInput): ModifiersSummary {
  const batchMultiplier = input.batch ? BATCH_DISCOUNT_MULTIPLIER : 1;
  const geoMultiplier = input.inferenceGeo === "us" ? US_RESIDENCY_MULTIPLIER : 1;
  const combinedMultiplier = batchMultiplier * geoMultiplier;
  const parts = [
    input.batch ? "Batch API (-50%)" : "Standard API",
    input.inferenceGeo === "us" ? "US-only inference (+10%)" : "Global routing",
  ];
  return {
    batch: input.batch,
    inferenceGeo: input.inferenceGeo,
    batchMultiplier,
    geoMultiplier,
    combinedMultiplier: roundTo(combinedMultiplier, 4),
    summary: `${parts.join(" + ")} (${roundTo(combinedMultiplier, 4).toFixed(2)}x)`,
  };
}

function buildModelComparison(
  input: CalculatorInput,
  baseSims: Record<ResolvedCacheMode, ModeSimulation>,
  requested: CacheMode,
  selectedResolved: ResolvedCacheMode,
): ModelComparisonRow[] {
  const workloadMaxPrompt =
    input.prefixTokens + (input.turnsPerRun - 1) * input.historyGrowthTokensPerTurn;
  const rawRows = MODEL_IDS.map((id) => {
    const spec = MODELS[id];
    let sims: Record<ResolvedCacheMode, ModeSimulation>;
    let resolved: ResolvedCacheMode;
    if (id === input.model) {
      sims = baseSims;
      resolved = selectedResolved;
    } else {
      const off = simulateMode(input, id, "off", true, false);
      const five = simulateMode(input, id, "5m", true, false);
      const oneHour = simulateMode(input, id, "1h", true, false);
      sims = { off, "5m": five, "1h": oneHour };
      resolved = requested === "auto" ? pickBestMode(sims) : requested;
    }
    const chosen = sims[resolved];
    const off = sims.off;
    const savingsPct =
      off.perRunUSD > 0 ? ((off.perRunUSD - chosen.perRunUSD) / off.perRunUSD) * 100 : 0;
    return {
      id,
      spec,
      resolved,
      chosen,
      savingsPct,
      cliffTriggered: id === "haiku-5-5" && workloadMaxPrompt > HAIKU_CLIFF_TOKENS,
    };
  });

  const opusRow = rawRows.find((row) => row.id === "opus-5-6");
  const opusMonthly = opusRow ? opusRow.chosen.perMonthUSD : 0;

  return rawRows.map((row) => {
    const deltaPct =
      opusMonthly > 0 ? ((row.chosen.perMonthUSD - opusMonthly) / opusMonthly) * 100 : 0;
    const ratio = opusMonthly > 0 ? row.chosen.perMonthUSD / opusMonthly : 0;
    return {
      model: row.id,
      name: row.spec.name,
      shortName: row.spec.shortName,
      inputPerMTokUSD: row.spec.inputPerMTokUSD,
      outputPerMTokUSD: row.spec.outputPerMTokUSD,
      cacheHitPerMTokUSD: row.spec.cacheHitPerMTokUSD,
      cacheHitMultiplier: row.spec.cacheHitMultiplier,
      resolvedCacheMode: row.resolved,
      perRunUSD: roundTo(row.chosen.perRunUSD, 6),
      perMonthUSD: roundTo(row.chosen.perMonthUSD, 4),
      savingsVsUncachedPct: roundTo(row.savingsPct, 4),
      deltaVsOpusPct: roundTo(deltaPct, 4),
      ratioVsOpus: roundTo(ratio, 4),
      cliffTriggered: row.cliffTriggered,
    };
  });
}

function buildWarnings(
  input: CalculatorInput,
  resolvedMode: ResolvedCacheMode,
  bestMode: ResolvedCacheMode,
  bestPerMonth: number,
  selectedPerMonth: number,
  cliff: CliffReport,
): string[] {
  const warnings: string[] = [];

  if (cliff.status === "triggered" || cliff.status === "near") {
    warnings.push(cliff.message);
  }

  if (input.cacheMode !== "auto" && bestPerMonth < selectedPerMonth - 1e-9) {
    warnings.push(
      `Auto cache would pick ${bestMode} at ${formatUsd(bestPerMonth)}/month, saving ${formatUsd(selectedPerMonth - bestPerMonth)}/month versus the selected ${resolvedMode} strategy.`,
    );
  }

  if (resolvedMode === "5m" && input.gapBetweenTurnsSec > CACHE_TTL_5M_SECONDS) {
    warnings.push(
      `Turns are ${input.gapBetweenTurnsSec}s apart, past the 300s 5-minute cache TTL, so every turn rewrites the prefix. Compare 1h cache or off.`,
    );
  }

  if (resolvedMode === "1h" && input.gapBetweenTurnsSec <= CACHE_TTL_5M_SECONDS) {
    warnings.push(
      `Turns are ${input.gapBetweenTurnsSec}s apart, inside the 5-minute cache window, so 5m writes (1.25x) cost less than 1h writes (2x).`,
    );
  }

  if (resolvedMode === "off" && input.prefixTokens > 0 && input.cacheMode === "auto") {
    if (input.turnsPerRun === 1) {
      warnings.push(
        "Auto keeps caching off: with one request per run, a cache write is never read.",
      );
    } else if (input.gapBetweenTurnsSec > CACHE_TTL_1H_SECONDS) {
      warnings.push(
        `Auto keeps caching off: turns are ${input.gapBetweenTurnsSec}s apart, beyond the 1-hour cache TTL, so each request would pay a write premium with no hits.`,
      );
    } else if (input.gapBetweenTurnsSec > CACHE_TTL_5M_SECONDS && input.turnsPerRun === 2) {
      warnings.push(
        "Auto keeps caching off: two requests spaced over 5 minutes apart only pay off a 1h write from the third request.",
      );
    }
  }

  return warnings;
}

function buildReportText(core: CostReportCore): string {
  const { input, modifiers, workload, selected, modes, breakEven, cliff } = core;
  const spec = MODELS[input.model];
  const lines: string[] = [];

  lines.push("CLAUDE 5.6 API COST, PROMPT-CACHE & 100k-CLIFF REPORT");
  lines.push(`Prices checked ${core.pricesCheckedOn} (USD per 1M tokens) | Local calculation`);
  lines.push("");

  lines.push("MODEL");
  lines.push(`  ${spec.name}`);
  lines.push(
    `  Input ${formatRate(spec.inputPerMTokUSD)} | Output ${formatRate(spec.outputPerMTokUSD)} | Cache hit ${formatRate(spec.cacheHitPerMTokUSD)} (${spec.cacheHitMultiplier}x)`,
  );
  lines.push(
    `  5m cache write ${formatRate(spec.cacheWrite5mPerMTokUSD)} (1.25x) | 1h cache write ${formatRate(spec.cacheWrite1hPerMTokUSD)} (2x)`,
  );
  if (spec.longContextCliff) {
    lines.push(
      `  Long context: prompts over ${formatInt(HAIKU_CLIFF_TOKENS)} tokens pay 5x (${formatRate(spec.inputPerMTokUSD * HAIKU_CLIFF_MULTIPLIER)} input, ${formatRate(spec.outputPerMTokUSD * HAIKU_CLIFF_MULTIPLIER)} output, ${formatRate(spec.cacheHitPerMTokUSD * HAIKU_CLIFF_MULTIPLIER)} cache hits per MTok).`,
    );
  }
  lines.push("MODIFIERS");
  lines.push(`  ${modifiers.summary}`);
  lines.push("WORKLOAD");
  lines.push(
    `  ${input.turnsPerRun} turns/run | ${formatInt(input.prefixTokens)}-token cacheable prefix | ${formatInt(input.historyGrowthTokensPerTurn)} new tokens/turn | ${formatInt(input.outputTokensPerTurn)} output tokens/turn`,
  );
  lines.push(
    `  ${formatInt(input.taskRunsPerMonth)} runs/month | ${input.gapBetweenTurnsSec}s between turns | Cache request: ${input.cacheMode} -> ${core.resolvedCacheMode}`,
  );
  lines.push(
    `  Prompts grow from ${formatInt(workload.minPromptTokens)} to ${formatInt(workload.maxPromptTokens)} tokens (${formatInt(workload.promptTokensPerRun)} prompt tokens/run; ${formatInt(workload.totalRequestsPerMonth)} requests/month)`,
  );
  lines.push("");

  const modeLabel =
    core.resolvedCacheMode === "off" ? "no caching" : `${core.resolvedCacheMode} cache`;
  lines.push(`MONTHLY COST (${modeLabel}, ${input.turnsPerRun} turns/run)`);
  lines.push(
    `  Total                ${formatUsd(selected.perMonthUSD)}/month   (${formatUsd(selected.perRunUSD)}/run, ${formatUsd(selected.perRequestUSD)}/request)`,
  );
  lines.push(
    `  Uncached input       ${formatUsd(selected.uncachedInputCostPerRunUSD * input.taskRunsPerMonth)}   (${formatInt(selected.uncachedInputTokensPerRun * input.taskRunsPerMonth)} tokens)`,
  );
  lines.push(
    `  Cache writes         ${formatUsd(selected.cacheWriteCostPerRunUSD * input.taskRunsPerMonth)}   (${formatInt(selected.cacheWriteTokensPerRun * input.taskRunsPerMonth)} tokens${core.resolvedCacheMode === "off" ? "; caching off" : ""})`,
  );
  lines.push(
    `  Cache reads          ${formatUsd(selected.cacheReadCostPerRunUSD * input.taskRunsPerMonth)}   (${formatInt(selected.cacheReadTokensPerRun * input.taskRunsPerMonth)} tokens)`,
  );
  lines.push(
    `  Output               ${formatUsd(selected.outputCostPerRunUSD * input.taskRunsPerMonth)}   (${formatInt(selected.outputTokensPerRun * input.taskRunsPerMonth)} tokens)`,
  );
  if (modes.off.perMonthUSD > 0) {
    lines.push(
      `  vs no caching        ${formatUsd(modes.off.perMonthUSD)} -> saves ${formatUsd(core.selectedSavingsVsOffPerMonthUSD)}/month (${formatPct(core.selectedSavingsVsOffPct)})`,
    );
  }
  lines.push("");

  lines.push("CACHE STRATEGY (monthly cost for this workload)");
  const modeRows: Array<{ mode: ResolvedCacheMode; cost: ModeCost }> = [
    { mode: "off", cost: modes.off },
    { mode: "5m", cost: modes["5m"] },
    { mode: "1h", cost: modes["1h"] },
  ];
  for (const { mode, cost } of modeRows) {
    const selectedMark =
      mode === core.resolvedCacheMode
        ? `  <- selected (${input.cacheMode === "auto" ? "auto" : "manual"})`
        : "";
    const savings = mode === "off" ? "baseline" : `saves ${formatPct(cost.savingsVsOffPct)}`;
    lines.push(
      `  ${mode.padEnd(4)}  ${formatUsd(cost.perMonthUSD).padStart(14)}  ${savings.padEnd(16)}${selectedMark}`,
    );
  }
  lines.push(
    `  Auto chooses ${core.autoBest.mode} at ${formatUsd(core.autoBest.perMonthUSD)}/month (cheapest of off, 5m, 1h).`,
  );
  if (core.savingsIfBestModePerMonthUSD > 0.005) {
    lines.push(
      `  Switching to ${core.autoBest.mode} would save ${formatUsd(core.savingsIfBestModePerMonthUSD)}/month.`,
    );
  }
  lines.push("");

  lines.push(
    `PROMPT-CACHE BREAK-EVEN (${spec.name}; cache hits at ${spec.cacheHitMultiplier}x base input)`,
  );
  const five = breakEven.fiveMinute;
  lines.push(
    `  5m write (1.25x): saves from ${five.minReadsToSave} cache read${five.minReadsToSave === 1 ? "" : "s"} after the write (${five.minTotalRequests} requests).`,
  );
  lines.push(
    `    ${formatFactor(five.uncachedFactorAtBreakEven)}x uncached -> ${formatFactor(five.costFactorAtBreakEven)}x cached; saves ${formatPct(five.savingsPctAtBreakEven)}. A write with no read costs ${formatSignedPct(five.oneRequestDeltaPct)}.`,
  );
  const hour = breakEven.oneHour;
  lines.push(
    `  1h write (2.00x): saves from ${hour.minReadsToSave} cache reads after the write (${hour.minTotalRequests} requests).`,
  );
  lines.push(
    `    ${formatFactor(hour.uncachedFactorAtBreakEven)}x uncached -> ${formatFactor(hour.costFactorAtBreakEven)}x cached; saves ${formatPct(hour.savingsPctAtBreakEven)}. After 1 read it is ${formatSignedPct(hour.oneReadDeltaPct)} vs uncached.`,
  );
  lines.push(
    `  Staggered turns (over 5 min, within 1 h): 1h beats repeated 5m writes from request ${breakEven.staggeredGap.oneHourBeatsFiveMinuteMinRequests}, and beats uncached from request ${breakEven.staggeredGap.oneHourBeatsUncachedMinRequests}.`,
  );
  lines.push("");

  lines.push(
    "MODEL COMPARISON (same workload and modifiers; auto resolves each model's cheapest cache mode)",
  );
  lines.push(
    `  ${"Model".padEnd(18)}${"Input".padStart(8)}${"Output".padStart(9)}${"Hit".padStart(8)}  ${"Cache".padEnd(9)}${"Monthly".padStart(13)}${"vs Opus".padStart(10)}`,
  );
  for (const row of core.modelComparison) {
    const marker = row.cliffTriggered ? "*" : " ";
    lines.push(
      `  ${row.name.padEnd(18)}${formatRate(row.inputPerMTokUSD).padStart(8)}${formatRate(row.outputPerMTokUSD).padStart(9)}${formatRate(row.cacheHitPerMTokUSD).padStart(8)}  ${row.resolvedCacheMode.padEnd(9)}${formatUsd(row.perMonthUSD).padStart(12)}${marker}${formatSignedPct(row.deltaVsOpusPct).padStart(9)}`,
    );
  }
  const cheapest = core.modelComparison.find((row) => row.model === core.cheapestModel);
  if (cheapest) {
    lines.push(
      `  Lowest estimated monthly cost: ${cheapest.name} at ${formatUsd(cheapest.perMonthUSD)}.${core.modelComparison.some((row) => row.cliffTriggered) ? " (* includes Haiku 5.5 5x long-context turns; table shows standard rates.)" : ""}`,
    );
  }
  lines.push("");

  lines.push("HAIKU 5.5 100k CLIFF");
  if (cliff.status === "not-applicable") {
    lines.push(`  Not applicable: ${cliff.message}`);
  } else if (cliff.status === "triggered") {
    lines.push(
      `  TRIGGERED: ${cliff.turnsOverThreshold} of ${input.turnsPerRun} requests exceed ${formatInt(cliff.thresholdTokens)} prompt tokens; first crossed on turn ${cliff.firstTurnOverThreshold} (peak ${formatInt(cliff.maxPromptTokens)}).`,
    );
    lines.push(
      `  Requests over the cliff pay 5x: $0.50 input, $2.50 output, $0.05 cache hit, $0.625 5m write, $1.00 1h write per MTok.`,
    );
    lines.push(
      `  Cliff premium: ${formatUsd(cliff.premiumPerRunUSD)}/run, ${formatUsd(cliff.premiumPerMonthUSD)}/month on top of ${formatUsd(selected.perMonthUSD)} (standard Haiku equivalent would be ${formatUsd(cliff.standardEquivalentPerRunUSD * input.taskRunsPerMonth)}/month).`,
    );
  } else if (cliff.status === "near") {
    lines.push(
      `  NEAR THRESHOLD: peak prompt is ${formatInt(cliff.maxPromptTokens)} tokens, ${formatInt(cliff.headroomTokens ?? 0)} below ${formatInt(cliff.thresholdTokens)}.`,
    );
    lines.push(
      "  Requests over 100,000 prompt tokens pay 5x rates ($0.50 input, $2.50 output, $0.05 cache hit per MTok).",
    );
  } else {
    lines.push(`  Safe: ${cliff.message}`);
  }
  lines.push("");

  lines.push("NOTES");
  if (core.warnings.length === 0) {
    lines.push("  No modeling warnings for this workload.");
  } else {
    for (const warning of core.warnings) {
      lines.push(`  - ${warning}`);
    }
  }
  lines.push(
    "  Prompt length counts all input tokens including cache reads and writes; each request is priced on its own.",
  );
  lines.push(
    "  Cache multipliers, the 50% Batch discount, and the 1.1x US-only inference multiplier stack multiplicatively.",
  );
  lines.push(
    "  USD estimates exclude taxes, negotiated volume discounts, web search ($10/1,000), and Fast mode premiums.",
  );

  return lines.join("\n");
}

function calculateValidated(input: CalculatorInput): CostReport {
  const spec = MODELS[input.model];

  const offSim = simulateMode(input, input.model, "off", true, false);
  const fiveSim = simulateMode(input, input.model, "5m", true, false);
  const hourSim = simulateMode(input, input.model, "1h", true, false);
  const baseSims: Record<ResolvedCacheMode, ModeSimulation> = {
    off: offSim,
    "5m": fiveSim,
    "1h": hourSim,
  };

  const bestMode = pickBestMode(baseSims);
  const resolvedMode: ResolvedCacheMode = input.cacheMode === "auto" ? bestMode : input.cacheMode;

  const selectedTurns = simulateMode(input, input.model, resolvedMode, true, true);
  const selectedSim = selectedTurns;

  const modes: Record<ResolvedCacheMode, ModeCost> = {
    off: toModeCost(offSim, input, offSim),
    "5m": toModeCost(fiveSim, input, offSim),
    "1h": toModeCost(hourSim, input, offSim),
  };
  const selected = modes[resolvedMode];

  const autoBestSim = baseSims[bestMode];
  const bestPerMonth = autoBestSim.perMonthUSD;
  const selectedRawPerMonth = selectedSim.perRunUSD * input.taskRunsPerMonth;
  const savingsIfBestModePerMonth = Math.max(0, selectedRawPerMonth - bestPerMonth);

  const noCliffSim = spec.longContextCliff
    ? simulateMode(input, input.model, resolvedMode, false, false)
    : null;
  const cliff = buildCliffReport(input, input.model, selectedSim, noCliffSim);

  const maxPromptTokens =
    input.prefixTokens + (input.turnsPerRun - 1) * input.historyGrowthTokensPerTurn;

  const modelComparison = buildModelComparison(input, baseSims, input.cacheMode, resolvedMode);
  let cheapestModel: ModelId = MODEL_IDS[0] ?? "opus-5-6";
  let cheapestMonthly = Number.POSITIVE_INFINITY;
  for (const row of modelComparison) {
    if (row.perMonthUSD < cheapestMonthly - 1e-9) {
      cheapestMonthly = row.perMonthUSD;
      cheapestModel = row.model;
    }
  }

  const modifiers = buildModifiers(input);
  const ttl = ttlForMode(resolvedMode);
  const totalRequestsPerMonth = input.turnsPerRun * input.taskRunsPerMonth;
  const warnings = buildWarnings(
    input,
    resolvedMode,
    bestMode,
    bestPerMonth,
    selectedRawPerMonth,
    cliff,
  );

  const core: CostReportCore = {
    pricesCheckedOn: PRICES_CHECKED_ON,
    input,
    model: spec,
    modifiers,
    workload: {
      turnsPerRun: input.turnsPerRun,
      totalRequestsPerMonth,
      prefixTokens: input.prefixTokens,
      minPromptTokens: input.prefixTokens,
      maxPromptTokens,
      promptTokensPerRun: offSim.totalPromptTokensPerRun,
      promptTokensPerMonth: offSim.totalPromptTokensPerRun * input.taskRunsPerMonth,
      outputTokensPerRun: input.turnsPerRun * input.outputTokensPerTurn,
      outputTokensPerMonth: input.turnsPerRun * input.outputTokensPerTurn * input.taskRunsPerMonth,
      gapBetweenTurnsSec: input.gapBetweenTurnsSec,
      resolvedModeTtlSeconds: ttl,
      cacheStaysWarm: resolvedMode !== "off" && ttl !== null && input.gapBetweenTurnsSec <= ttl,
      firstCliffTurn: cliff.firstTurnOverThreshold,
    },
    requestedCacheMode: input.cacheMode,
    resolvedCacheMode: resolvedMode,
    selected,
    modes,
    autoBest: {
      mode: bestMode,
      perRunUSD: roundTo(autoBestSim.perRunUSD, 6),
      perMonthUSD: roundTo(bestPerMonth, 4),
    },
    savingsIfBestModePerMonthUSD: roundTo(savingsIfBestModePerMonth, 4),
    selectedSavingsVsOffPerMonthUSD: selected.savingsVsOffPerMonthUSD,
    selectedSavingsVsOffPct: selected.savingsVsOffPct,
    breakEven: computeCacheBreakEven(input.model),
    cliff,
    modelComparison,
    cheapestModel,
    perTurn: selectedTurns.turns,
    warnings,
  };

  const jsonText = JSON.stringify(core, null, 2);
  const reportText = buildReportText(core);
  return {
    ...core,
    reportText,
    jsonText,
  };
}

/**
 * Validates raw JSON-like input and computes monthly cost, cache break-even,
 * model comparison, and the Haiku 5.5 cliff report. Pure and JSON-serializable.
 */
export function calculateClaudeCost(raw: unknown): CalculatorResponse {
  const validated = validateInput(raw);
  if (!validated.ok) return validated;
  return { ok: true, data: calculateValidated(validated.input) };
}
