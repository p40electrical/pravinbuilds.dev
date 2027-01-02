/**
 * Cross-provider LLM API token cost comparator and heuristic text-to-token estimator.
 *
 * Prices published rates for OpenAI GPT, Anthropic Claude, and Google Gemini models in
 * USD per million tokens, models prompt-cache writes and reads (5m/30m vs 1h/12h retention,
 * implicit caching, and no-write-fee automatic discounts), applies 50% Batch pricing and
 * long-context price cliffs, and estimates token counts for pasted prose, JSON, code, and CJK.
 *
 * No React, DOM, or network imports so the same functions run in unit tests, the browser
 * island, and MCP/API adapters.
 */

export const PRICES_CHECKED_ON = "2026-12-28";

export const BATCH_MULTIPLIER = 0.5;
export const NEAR_CLIFF_RATIO = 0.9;
export const ESTIMATE_TOLERANCE_RATIO = 0.15;

export const MAX_SAMPLE_CHARS = 100_000;
export const MAX_CACHED_PREFIX_TOKENS = 1_000_000;
export const MAX_FRESH_INPUT_TOKENS = 1_000_000;
export const MAX_OUTPUT_TOKENS_PER_REQUEST = 200_000;
export const MAX_REQUESTS_PER_MONTH = 10_000_000;
export const MIN_OVERRIDE_RATE = 0.000001;
export const MAX_OVERRIDE_RATE = 10_000;

export type ProviderId = "openai" | "anthropic" | "google";

export type ModelId =
  | "gpt-6.3-astra"
  | "gpt-6.2-sol"
  | "gpt-6-luna"
  | "gpt-5.6-sol"
  | "gpt-4o"
  | "gpt-4o-mini"
  | "claude-fable-5.2"
  | "claude-opus-5.6"
  | "claude-sonnet-5.6"
  | "claude-haiku-5.5"
  | "gemini-4-carbon"
  | "gemini-4-neon"
  | "gemini-helium"
  | "gemini-3.1-pro-preview"
  | "gemini-3.1-flash-lite";

export const MODEL_IDS: readonly ModelId[] = [
  "gpt-6.3-astra",
  "gpt-6.2-sol",
  "gpt-6-luna",
  "gpt-5.6-sol",
  "gpt-4o",
  "gpt-4o-mini",
  "claude-fable-5.2",
  "claude-opus-5.6",
  "claude-sonnet-5.6",
  "claude-haiku-5.5",
  "gemini-4-carbon",
  "gemini-4-neon",
  "gemini-helium",
  "gemini-3.1-pro-preview",
  "gemini-3.1-flash-lite",
];

export const PROVIDER_LABELS: Record<ProviderId, string> = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  google: "Google",
};

export const PROVIDER_ORDER: readonly ProviderId[] = ["openai", "anthropic", "google"];

export const CACHE_RETENTION_LABELS: Record<ProviderId, { short: string; extended: string }> = {
  openai: { short: "30m cache write", extended: "12h cache write" },
  anthropic: { short: "5m cache write", extended: "1h cache write" },
  google: { short: "implicit cache", extended: "implicit cache" },
};

export type CacheMode = "off" | "on";
export type CacheRetention = "short" | "extended";
export type CacheMechanic = "write-premium" | "automatic" | "implicit";
export type PricingTier = "standard" | "long-context";

export const CACHE_MODES: readonly CacheMode[] = ["off", "on"];
export const CACHE_RETENTIONS: readonly CacheRetention[] = ["short", "extended"];

export interface TierRates {
  inputPerMTokUSD: number;
  outputPerMTokUSD: number;
  cachedInputPerMTokUSD: number;
  /** null when a cache miss bills at base input (no write premium). */
  cacheWriteShortPerMTokUSD: number | null;
  cacheWriteExtendedPerMTokUSD: number | null;
}

export interface LongContextTier {
  label: string;
  /** Requests with prompt tokens strictly above this threshold use these rates. */
  thresholdTokens: number;
  rates: TierRates;
}

export interface ModelSpec extends TierRates {
  id: ModelId;
  name: string;
  shortName: string;
  provider: ProviderId;
  cacheMechanic: CacheMechanic;
  longContext: LongContextTier | null;
  note?: string;
}

/** Published API rates in USD per million tokens (checked 2026-12-28). */
export const MODELS: Record<ModelId, ModelSpec> = {
  "gpt-6.3-astra": {
    id: "gpt-6.3-astra",
    name: "GPT-6.3 Astra",
    shortName: "GPT-6.3 Astra",
    provider: "openai",
    cacheMechanic: "write-premium",
    inputPerMTokUSD: 8,
    outputPerMTokUSD: 40,
    cachedInputPerMTokUSD: 0.4,
    cacheWriteShortPerMTokUSD: 10,
    cacheWriteExtendedPerMTokUSD: 20,
    longContext: {
      label: "OpenAI long context > 272,000 tokens",
      thresholdTokens: 272_000,
      rates: {
        inputPerMTokUSD: 16,
        outputPerMTokUSD: 60,
        cachedInputPerMTokUSD: 0.8,
        cacheWriteShortPerMTokUSD: 20,
        cacheWriteExtendedPerMTokUSD: 40,
      },
    },
  },
  "gpt-6.2-sol": {
    id: "gpt-6.2-sol",
    name: "GPT-6.2 Sol",
    shortName: "GPT-6.2 Sol",
    provider: "openai",
    cacheMechanic: "write-premium",
    inputPerMTokUSD: 2,
    outputPerMTokUSD: 10,
    cachedInputPerMTokUSD: 0.1,
    cacheWriteShortPerMTokUSD: 2.5,
    cacheWriteExtendedPerMTokUSD: 5,
    longContext: {
      label: "OpenAI long context > 272,000 tokens",
      thresholdTokens: 272_000,
      rates: {
        inputPerMTokUSD: 4,
        outputPerMTokUSD: 15,
        cachedInputPerMTokUSD: 0.2,
        cacheWriteShortPerMTokUSD: 5,
        cacheWriteExtendedPerMTokUSD: 10,
      },
    },
  },
  "gpt-6-luna": {
    id: "gpt-6-luna",
    name: "GPT-6 Luna",
    shortName: "GPT-6 Luna",
    provider: "openai",
    cacheMechanic: "write-premium",
    inputPerMTokUSD: 0.1,
    outputPerMTokUSD: 0.5,
    cachedInputPerMTokUSD: 0.01,
    cacheWriteShortPerMTokUSD: 0.125,
    cacheWriteExtendedPerMTokUSD: 0.25,
    longContext: {
      label: "OpenAI long context > 272,000 tokens",
      thresholdTokens: 272_000,
      rates: {
        inputPerMTokUSD: 0.2,
        outputPerMTokUSD: 0.75,
        cachedInputPerMTokUSD: 0.02,
        cacheWriteShortPerMTokUSD: 0.25,
        cacheWriteExtendedPerMTokUSD: 0.5,
      },
    },
  },
  "gpt-5.6-sol": {
    id: "gpt-5.6-sol",
    name: "GPT-5.6 Sol",
    shortName: "GPT-5.6 Sol",
    provider: "openai",
    cacheMechanic: "automatic",
    inputPerMTokUSD: 5,
    outputPerMTokUSD: 30,
    cachedInputPerMTokUSD: 0.5,
    cacheWriteShortPerMTokUSD: null,
    cacheWriteExtendedPerMTokUSD: null,
    longContext: {
      label: "OpenAI long context > 272,000 tokens",
      thresholdTokens: 272_000,
      rates: {
        inputPerMTokUSD: 10,
        outputPerMTokUSD: 45,
        cachedInputPerMTokUSD: 1,
        cacheWriteShortPerMTokUSD: null,
        cacheWriteExtendedPerMTokUSD: null,
      },
    },
  },
  "gpt-4o": {
    id: "gpt-4o",
    name: "GPT-4o",
    shortName: "GPT-4o",
    provider: "openai",
    cacheMechanic: "automatic",
    inputPerMTokUSD: 2.5,
    outputPerMTokUSD: 10,
    cachedInputPerMTokUSD: 1.25,
    cacheWriteShortPerMTokUSD: null,
    cacheWriteExtendedPerMTokUSD: null,
    longContext: null,
  },
  "gpt-4o-mini": {
    id: "gpt-4o-mini",
    name: "GPT-4o mini",
    shortName: "GPT-4o mini",
    provider: "openai",
    cacheMechanic: "automatic",
    inputPerMTokUSD: 0.15,
    outputPerMTokUSD: 0.6,
    cachedInputPerMTokUSD: 0.075,
    cacheWriteShortPerMTokUSD: null,
    cacheWriteExtendedPerMTokUSD: null,
    longContext: null,
  },
  "claude-fable-5.2": {
    id: "claude-fable-5.2",
    name: "Claude Fable 5.2",
    shortName: "Fable 5.2",
    provider: "anthropic",
    cacheMechanic: "write-premium",
    inputPerMTokUSD: 8,
    outputPerMTokUSD: 40,
    cachedInputPerMTokUSD: 0.2,
    cacheWriteShortPerMTokUSD: 10,
    cacheWriteExtendedPerMTokUSD: 16,
    longContext: null,
  },
  "claude-opus-5.6": {
    id: "claude-opus-5.6",
    name: "Claude Opus 5.6",
    shortName: "Opus 5.6",
    provider: "anthropic",
    cacheMechanic: "write-premium",
    inputPerMTokUSD: 4,
    outputPerMTokUSD: 20,
    cachedInputPerMTokUSD: 0.2,
    cacheWriteShortPerMTokUSD: 5,
    cacheWriteExtendedPerMTokUSD: 8,
    longContext: null,
  },
  "claude-sonnet-5.6": {
    id: "claude-sonnet-5.6",
    name: "Claude Sonnet 5.6",
    shortName: "Sonnet 5.6",
    provider: "anthropic",
    cacheMechanic: "write-premium",
    inputPerMTokUSD: 2,
    outputPerMTokUSD: 10,
    cachedInputPerMTokUSD: 0.1,
    cacheWriteShortPerMTokUSD: 2.5,
    cacheWriteExtendedPerMTokUSD: 4,
    longContext: null,
  },
  "claude-haiku-5.5": {
    id: "claude-haiku-5.5",
    name: "Claude Haiku 5.5",
    shortName: "Haiku 5.5",
    provider: "anthropic",
    cacheMechanic: "write-premium",
    inputPerMTokUSD: 0.1,
    outputPerMTokUSD: 0.5,
    cachedInputPerMTokUSD: 0.01,
    cacheWriteShortPerMTokUSD: 0.125,
    cacheWriteExtendedPerMTokUSD: 0.2,
    longContext: {
      label: "Haiku 5.5 5x cliff > 100,000 tokens",
      thresholdTokens: 100_000,
      rates: {
        inputPerMTokUSD: 0.5,
        outputPerMTokUSD: 2.5,
        cachedInputPerMTokUSD: 0.05,
        cacheWriteShortPerMTokUSD: 0.625,
        cacheWriteExtendedPerMTokUSD: 1,
      },
    },
  },
  "gemini-4-carbon": {
    id: "gemini-4-carbon",
    name: "Gemini 4 Carbon",
    shortName: "Gemini 4 Carbon",
    provider: "google",
    cacheMechanic: "implicit",
    inputPerMTokUSD: 4,
    outputPerMTokUSD: 20,
    cachedInputPerMTokUSD: 0.2,
    cacheWriteShortPerMTokUSD: null,
    cacheWriteExtendedPerMTokUSD: null,
    longContext: null,
    note: "Implicit caching only; explicit cache storage is not supported.",
  },
  "gemini-4-neon": {
    id: "gemini-4-neon",
    name: "Gemini 4 Neon",
    shortName: "Gemini 4 Neon",
    provider: "google",
    cacheMechanic: "implicit",
    inputPerMTokUSD: 3,
    outputPerMTokUSD: 15,
    cachedInputPerMTokUSD: 0.15,
    cacheWriteShortPerMTokUSD: null,
    cacheWriteExtendedPerMTokUSD: null,
    longContext: null,
    note: "Implicit caching only; explicit cache storage is not supported.",
  },
  "gemini-helium": {
    id: "gemini-helium",
    name: "Gemini Helium",
    shortName: "Gemini Helium",
    provider: "google",
    cacheMechanic: "implicit",
    inputPerMTokUSD: 1.5,
    outputPerMTokUSD: 7.5,
    cachedInputPerMTokUSD: 0.075,
    cacheWriteShortPerMTokUSD: null,
    cacheWriteExtendedPerMTokUSD: null,
    longContext: null,
    note: "Implicit caching only; explicit cache storage is not supported.",
  },
  "gemini-3.1-pro-preview": {
    id: "gemini-3.1-pro-preview",
    name: "Gemini 3.1 Pro Preview",
    shortName: "Gemini 3.1 Pro",
    provider: "google",
    cacheMechanic: "implicit",
    inputPerMTokUSD: 2,
    outputPerMTokUSD: 12,
    cachedInputPerMTokUSD: 0.2,
    cacheWriteShortPerMTokUSD: null,
    cacheWriteExtendedPerMTokUSD: null,
    longContext: {
      label: "Gemini 3.1 Pro long context > 200,000 tokens",
      thresholdTokens: 200_000,
      rates: {
        inputPerMTokUSD: 4,
        outputPerMTokUSD: 18,
        cachedInputPerMTokUSD: 0.4,
        cacheWriteShortPerMTokUSD: null,
        cacheWriteExtendedPerMTokUSD: null,
      },
    },
    note: "Excludes explicit cache storage fees ($4.50/MTok/hour).",
  },
  "gemini-3.1-flash-lite": {
    id: "gemini-3.1-flash-lite",
    name: "Gemini 3.1 Flash-Lite",
    shortName: "Gemini 3.1 Flash-Lite",
    provider: "google",
    cacheMechanic: "automatic",
    inputPerMTokUSD: 0.25,
    outputPerMTokUSD: 1.5,
    cachedInputPerMTokUSD: 0.025,
    cacheWriteShortPerMTokUSD: null,
    cacheWriteExtendedPerMTokUSD: null,
    longContext: null,
    note: "Text, image, and video input rates; audio input bills higher ($0.50/MTok).",
  },
};

export const CACHE_MECHANIC_LABELS: Record<CacheMechanic, string> = {
  "write-premium": "Explicit cache with write fee",
  automatic: "Automatic cache-hit discount",
  implicit: "Implicit cache (no write fee)",
};

export interface CalculatorInput {
  model: ModelId;
  /** Static prefix tokens resent on every request (system prompt, tool schemas, repo context). */
  cachedPrefixTokens: number;
  /** New uncached input tokens per request (user message, transcript growth, retrieved docs). */
  freshInputTokensPerRequest: number;
  outputTokensPerRequest: number;
  requestsPerMonth: number;
  cacheMode: CacheMode;
  /** Share of cached-prefix tokens billed at the cache-hit rate (0-100). */
  cacheHitRatePct: number;
  cacheRetention: CacheRetention;
  batch: boolean;
  overrideInputPerMTok: number | null;
  overrideOutputPerMTok: number | null;
  overrideCachedPerMTok: number | null;
}

export interface CalculatorError {
  ok: false;
  error: string;
  field?: string;
  line?: number;
  column?: number;
}

export interface ResolvedSelectedModel {
  model: ModelId;
  name: string;
  shortName: string;
  provider: ProviderId;
  providerLabel: string;
  cacheMechanic: CacheMechanic;
  cacheMechanicLabel: string;
  tier: PricingTier;
  tierLabel: string;
  customRates: boolean;
  rates: TierRates;
  activeWritePerMTokUSD: number | null;
  activeWriteLabel: string;
}

export interface CostBreakdown {
  freshInputUSD: number;
  cacheHitsUSD: number;
  cacheMissesUSD: number;
  outputUSD: number;
  totalUSD: number;
}

export interface SelectedCostSummary {
  perRequestUSD: number;
  perMonthUSD: number;
  uncachedPerRequestUSD: number;
  uncachedPerMonthUSD: number;
  savingsVsUncachedPerMonthUSD: number;
  savingsVsUncachedPct: number;
  fullHitPerMonthUSD: number;
  fullHitSavingsPct: number;
  cachingActive: boolean;
  hitTokensPerRequest: number;
  missTokensPerRequest: number;
  breakdown: CostBreakdown;
}

export interface CacheBreakEvenInfo {
  cachingActive: boolean;
  hasWritePremium: boolean;
  writeRetentionLabel: string;
  writeMultiplier: number | null;
  hitMultiplier: number;
  minCacheReadsToSave: number;
  minTotalRequests: number;
  oneWriteDeltaPct: number;
  oneReadDeltaPct: number;
  fullHitSavingsPct: number;
  summary: string;
}

export type CliffStatus = "not-applicable" | "safe" | "near" | "triggered";

export interface CliffReport {
  status: CliffStatus;
  model: ModelId;
  modelName: string;
  label: string;
  thresholdTokens: number | null;
  promptTokens: number;
  headroomTokens: number | null;
  premiumPerRequestUSD: number;
  premiumPerMonthUSD: number;
  standardEquivalentPerMonthUSD: number;
  longTierRates: TierRates | null;
  message: string;
}

export interface ModelComparisonRow {
  model: ModelId;
  name: string;
  shortName: string;
  provider: ProviderId;
  providerLabel: string;
  rank: number;
  tier: PricingTier;
  inputPerMTokUSD: number;
  outputPerMTokUSD: number;
  cachedInputPerMTokUSD: number;
  activeWritePerMTokUSD: number | null;
  perRequestUSD: number;
  perMonthUSD: number;
  uncachedPerMonthUSD: number;
  savingsVsUncachedPerMonthUSD: number;
  savingsVsUncachedPct: number;
  cliffTriggered: boolean;
  customRates: boolean;
  deltaVsSelectedPct: number;
}

export interface ModifiersSummary {
  batch: boolean;
  batchMultiplier: number;
  cacheMode: CacheMode;
  cacheHitRatePct: number;
  cacheRetention: CacheRetention;
  combinedSummary: string;
}

export interface WorkloadSummary {
  cachedPrefixTokens: number;
  freshInputTokensPerRequest: number;
  promptTokensPerRequest: number;
  outputTokensPerRequest: number;
  requestsPerMonth: number;
  totalPromptTokensPerMonth: number;
  totalOutputTokensPerMonth: number;
  promptCacheSharePct: number;
}

export interface CostReportCore {
  pricesCheckedOn: string;
  input: CalculatorInput;
  selectedModel: ResolvedSelectedModel;
  workload: WorkloadSummary;
  modifiers: ModifiersSummary;
  selected: SelectedCostSummary;
  cacheBreakEven: CacheBreakEvenInfo;
  cliff: CliffReport;
  modelComparison: ModelComparisonRow[];
  cheapestModel: ModelId;
  cheapestMonthlyUSD: number;
  deltaVsCheapestPct: number;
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
};

export const SCENARIO_PRESETS: readonly ScenarioPreset[] = [
  {
    id: "agent-coding-loop",
    label: "Agentic coding loop",
    description:
      "40k cached prefix + 7k fresh input, 1k output, 10,000 requests/month, 90% cache hits, short retention.",
    input: DEFAULT_INPUT,
  },
  {
    id: "half-million-prompt",
    label: "500k-token prompt",
    description:
      "One 500,000-token prompt (400k cached prefix + 100k fresh), 2k output, 100 requests/month, caching off: triggers OpenAI's 272k tier and Haiku's 100k cliff.",
    input: {
      model: "gpt-6.3-astra",
      cachedPrefixTokens: 400_000,
      freshInputTokensPerRequest: 100_000,
      outputTokensPerRequest: 2_000,
      requestsPerMonth: 100,
      cacheMode: "off",
      cacheHitRatePct: 0,
      cacheRetention: "short",
      batch: false,
      overrideInputPerMTok: null,
      overrideOutputPerMTok: null,
      overrideCachedPerMTok: null,
    },
  },
  {
    id: "json-extraction-batch",
    label: "JSON extraction batch",
    description:
      "3,500-token structured extraction prompt, 800 output tokens, 100,000 requests/month, caching off, 50% Batch pricing.",
    input: {
      model: "gpt-4o-mini",
      cachedPrefixTokens: 0,
      freshInputTokensPerRequest: 3_500,
      outputTokensPerRequest: 800,
      requestsPerMonth: 100_000,
      cacheMode: "off",
      cacheHitRatePct: 0,
      cacheRetention: "short",
      batch: true,
      overrideInputPerMTok: null,
      overrideOutputPerMTok: null,
      overrideCachedPerMTok: null,
    },
  },
  {
    id: "support-chat-extended",
    label: "Support chat + 1h cache",
    description:
      "8k cached prefix + 600 fresh input, 300 output, 200,000 requests/month, 85% hits, extended (1h/12h) cache retention.",
    input: {
      model: "claude-opus-5.6",
      cachedPrefixTokens: 8_000,
      freshInputTokensPerRequest: 600,
      outputTokensPerRequest: 300,
      requestsPerMonth: 200_000,
      cacheMode: "on",
      cacheHitRatePct: 85,
      cacheRetention: "extended",
      batch: false,
      overrideInputPerMTok: null,
      overrideOutputPerMTok: null,
      overrideCachedPerMTok: null,
    },
  },
];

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

function isModelId(value: string): value is ModelId {
  return (MODEL_IDS as readonly string[]).includes(value);
}

function isCacheMode(value: string): value is CacheMode {
  return (CACHE_MODES as readonly string[]).includes(value);
}

function isCacheRetention(value: string): value is CacheRetention {
  return (CACHE_RETENTIONS as readonly string[]).includes(value);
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

function readOptionalRateField(
  record: Record<string, unknown>,
  field: string,
): { ok: true; value: number | null } | CalculatorError {
  const raw = record[field];
  if (raw === undefined || raw === null) return { ok: true, value: null };
  if (typeof raw !== "number" || !Number.isFinite(raw)) {
    return {
      ok: false,
      error: `"${field}" must be null or a finite number between ${MIN_OVERRIDE_RATE} and ${MAX_OVERRIDE_RATE}.`,
      field,
    };
  }
  if (raw < MIN_OVERRIDE_RATE || raw > MAX_OVERRIDE_RATE) {
    return {
      ok: false,
      error: `"${field}" must be between ${MIN_OVERRIDE_RATE} and ${MAX_OVERRIDE_RATE}.`,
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

  const cachedPrefixTokens = readIntegerField(
    record,
    "cachedPrefixTokens",
    0,
    MAX_CACHED_PREFIX_TOKENS,
  );
  if (!cachedPrefixTokens.ok) return cachedPrefixTokens;

  const freshInputTokensPerRequest = readIntegerField(
    record,
    "freshInputTokensPerRequest",
    0,
    MAX_FRESH_INPUT_TOKENS,
  );
  if (!freshInputTokensPerRequest.ok) return freshInputTokensPerRequest;

  const outputTokensPerRequest = readIntegerField(
    record,
    "outputTokensPerRequest",
    0,
    MAX_OUTPUT_TOKENS_PER_REQUEST,
  );
  if (!outputTokensPerRequest.ok) return outputTokensPerRequest;

  const requestsPerMonth = readIntegerField(record, "requestsPerMonth", 0, MAX_REQUESTS_PER_MONTH);
  if (!requestsPerMonth.ok) return requestsPerMonth;

  const cacheModeRaw = record.cacheMode;
  if (typeof cacheModeRaw !== "string" || !isCacheMode(cacheModeRaw)) {
    return {
      ok: false,
      error: `"cacheMode" must be one of: off, on.`,
      field: "cacheMode",
    };
  }

  const cacheHitRatePct = readFiniteNumberField(record, "cacheHitRatePct", 0, 100);
  if (!cacheHitRatePct.ok) return cacheHitRatePct;

  const cacheRetentionRaw = record.cacheRetention;
  if (typeof cacheRetentionRaw !== "string" || !isCacheRetention(cacheRetentionRaw)) {
    return {
      ok: false,
      error: `"cacheRetention" must be one of: short, extended.`,
      field: "cacheRetention",
    };
  }

  const batchRaw = record.batch;
  if (typeof batchRaw !== "boolean") {
    return { ok: false, error: `"batch" must be a boolean.`, field: "batch" };
  }

  const overrideInput = readOptionalRateField(record, "overrideInputPerMTok");
  if (!overrideInput.ok) return overrideInput;

  const overrideOutput = readOptionalRateField(record, "overrideOutputPerMTok");
  if (!overrideOutput.ok) return overrideOutput;

  const overrideCached = readOptionalRateField(record, "overrideCachedPerMTok");
  if (!overrideCached.ok) return overrideCached;

  return {
    ok: true,
    input: {
      model: modelRaw,
      cachedPrefixTokens: cachedPrefixTokens.value,
      freshInputTokensPerRequest: freshInputTokensPerRequest.value,
      outputTokensPerRequest: outputTokensPerRequest.value,
      requestsPerMonth: requestsPerMonth.value,
      cacheMode: cacheModeRaw,
      cacheHitRatePct: cacheHitRatePct.value,
      cacheRetention: cacheRetentionRaw,
      batch: batchRaw,
      overrideInputPerMTok: overrideInput.value,
      overrideOutputPerMTok: overrideOutput.value,
      overrideCachedPerMTok: overrideCached.value,
    },
  };
}

type RateOverrides = Pick<
  CalculatorInput,
  "overrideInputPerMTok" | "overrideOutputPerMTok" | "overrideCachedPerMTok"
>;

const NO_OVERRIDES: RateOverrides = {
  overrideInputPerMTok: null,
  overrideOutputPerMTok: null,
  overrideCachedPerMTok: null,
};

function applyOverridesToRates(
  spec: ModelSpec,
  base: TierRates,
  overrides: RateOverrides,
): TierRates {
  const inputScale =
    (overrides.overrideInputPerMTok ?? spec.inputPerMTokUSD) / spec.inputPerMTokUSD;
  const outputScale =
    (overrides.overrideOutputPerMTok ?? spec.outputPerMTokUSD) / spec.outputPerMTokUSD;
  const cachedOverride = overrides.overrideCachedPerMTok;
  const cachedMultiplier = cachedOverride !== null ? cachedOverride / spec.inputPerMTokUSD : null;
  return {
    inputPerMTokUSD: base.inputPerMTokUSD * inputScale,
    outputPerMTokUSD: base.outputPerMTokUSD * outputScale,
    cachedInputPerMTokUSD:
      cachedMultiplier !== null
        ? base.inputPerMTokUSD * cachedMultiplier
        : base.cachedInputPerMTokUSD * inputScale,
    cacheWriteShortPerMTokUSD:
      base.cacheWriteShortPerMTokUSD === null ? null : base.cacheWriteShortPerMTokUSD * inputScale,
    cacheWriteExtendedPerMTokUSD:
      base.cacheWriteExtendedPerMTokUSD === null
        ? null
        : base.cacheWriteExtendedPerMTokUSD * inputScale,
  };
}

export function hasCustomRates(input: CalculatorInput): boolean {
  return (
    input.overrideInputPerMTok !== null ||
    input.overrideOutputPerMTok !== null ||
    input.overrideCachedPerMTok !== null
  );
}

export interface ResolvedRates {
  rates: TierRates;
  tier: PricingTier;
}

function shortTierBase(spec: ModelSpec): TierRates {
  return {
    inputPerMTokUSD: spec.inputPerMTokUSD,
    outputPerMTokUSD: spec.outputPerMTokUSD,
    cachedInputPerMTokUSD: spec.cachedInputPerMTokUSD,
    cacheWriteShortPerMTokUSD: spec.cacheWriteShortPerMTokUSD,
    cacheWriteExtendedPerMTokUSD: spec.cacheWriteExtendedPerMTokUSD,
  };
}

/**
 * Resolves short- or long-context rates for a model at a given prompt length, applying
 * optional custom rate overrides while preserving published tier and write multipliers.
 */
export function resolveModelRates(
  model: ModelId,
  promptTokens: number,
  input?: RateOverrides,
): ResolvedRates {
  const spec = MODELS[model];
  const overrides = input ?? NO_OVERRIDES;
  const longContext = spec.longContext;
  const longApplies = longContext !== null && promptTokens > longContext.thresholdTokens;
  const base = longApplies && longContext ? longContext.rates : shortTierBase(spec);
  return {
    rates: applyOverridesToRates(spec, base, overrides),
    tier: longApplies ? "long-context" : "standard",
  };
}

function activeWriteRateFor(rates: TierRates, retention: CacheRetention): number | null {
  if (retention === "extended") {
    return rates.cacheWriteExtendedPerMTokUSD ?? rates.cacheWriteShortPerMTokUSD;
  }
  return rates.cacheWriteShortPerMTokUSD;
}

export function activeWriteLabelFor(
  provider: ProviderId,
  retention: CacheRetention,
  hasWriteRate: boolean,
): string {
  if (!hasWriteRate) return "no write premium";
  return CACHE_RETENTION_LABELS[provider][retention];
}

interface RequestTotals {
  rates: TierRates;
  tier: PricingTier;
  activeWritePerMTokUSD: number | null;
  cachingActive: boolean;
  hitTokensPerRequest: number;
  missTokensPerRequest: number;
  freshCostPerRequestUSD: number;
  hitCostPerRequestUSD: number;
  missCostPerRequestUSD: number;
  outputCostPerRequestUSD: number;
  perRequestUSD: number;
  uncachedPerRequestUSD: number;
  fullHitPerRequestUSD: number;
}

function computeRequestTotals(
  input: CalculatorInput,
  promptTokens: number,
  resolved: ResolvedRates,
): RequestTotals {
  const { rates, tier } = resolved;
  const batchMultiplier = input.batch ? BATCH_MULTIPLIER : 1;
  const cachingActive = input.cacheMode === "on" && input.cachedPrefixTokens > 0;
  const hitFraction = Math.min(1, Math.max(0, input.cacheHitRatePct / 100));
  const activeWrite = activeWriteRateFor(rates, input.cacheRetention);

  const hitTokens = cachingActive ? input.cachedPrefixTokens * hitFraction : 0;
  const missTokens = cachingActive
    ? input.cachedPrefixTokens - hitTokens
    : input.cachedPrefixTokens;
  const freshTokens = input.freshInputTokensPerRequest;
  const missRate = cachingActive && activeWrite !== null ? activeWrite : rates.inputPerMTokUSD;

  const freshCost = (freshTokens * rates.inputPerMTokUSD * batchMultiplier) / 1_000_000;
  const hitCost = (hitTokens * rates.cachedInputPerMTokUSD * batchMultiplier) / 1_000_000;
  const missCost = (missTokens * missRate * batchMultiplier) / 1_000_000;
  const outputCost =
    (input.outputTokensPerRequest * rates.outputPerMTokUSD * batchMultiplier) / 1_000_000;
  const perRequestUSD = freshCost + hitCost + missCost + outputCost;
  const uncachedPerRequestUSD =
    ((promptTokens * rates.inputPerMTokUSD +
      input.outputTokensPerRequest * rates.outputPerMTokUSD) *
      batchMultiplier) /
    1_000_000;
  const fullHitPerRequestUSD = cachingActive
    ? ((freshTokens * rates.inputPerMTokUSD +
        input.cachedPrefixTokens * rates.cachedInputPerMTokUSD +
        input.outputTokensPerRequest * rates.outputPerMTokUSD) *
        batchMultiplier) /
      1_000_000
    : uncachedPerRequestUSD;

  return {
    rates,
    tier,
    activeWritePerMTokUSD: activeWrite,
    cachingActive,
    hitTokensPerRequest: hitTokens,
    missTokensPerRequest: missTokens,
    freshCostPerRequestUSD: freshCost,
    hitCostPerRequestUSD: hitCost,
    missCostPerRequestUSD: missCost,
    outputCostPerRequestUSD: outputCost,
    perRequestUSD,
    uncachedPerRequestUSD,
    fullHitPerRequestUSD,
  };
}

function computeBreakEven(input: CalculatorInput, promptTokens: number): CacheBreakEvenInfo {
  const spec = MODELS[input.model];
  const resolved = resolveModelRates(input.model, promptTokens, input);
  const { rates } = resolved;
  const activeWrite = activeWriteRateFor(rates, input.cacheRetention);
  const hitMultiplier = rates.cachedInputPerMTokUSD / rates.inputPerMTokUSD;
  const cachingActive = input.cacheMode === "on" && input.cachedPrefixTokens > 0;
  const providerLabels = CACHE_RETENTION_LABELS[spec.provider];
  const retentionLabel =
    input.cacheRetention === "extended" ? providerLabels.extended : providerLabels.short;

  if (activeWrite === null) {
    const hitSavingsPct = (1 - hitMultiplier) * 100;
    return {
      cachingActive,
      hasWritePremium: false,
      writeRetentionLabel: "no write premium",
      writeMultiplier: null,
      hitMultiplier: roundTo(hitMultiplier, 6),
      minCacheReadsToSave: 0,
      minTotalRequests: 1,
      oneWriteDeltaPct: 0,
      oneReadDeltaPct: 0,
      fullHitSavingsPct: roundTo(hitSavingsPct, 4),
      summary: `${spec.name} has no cache-write premium (${CACHE_MECHANIC_LABELS[spec.cacheMechanic].toLowerCase()}): each cache hit saves ${formatPct(hitSavingsPct)} on cached prefix tokens from the first hit.`,
    };
  }

  const writeMultiplier = activeWrite / rates.inputPerMTokUSD;
  let minReads = 0;
  while (minReads <= 1_000) {
    const cached = writeMultiplier + minReads * hitMultiplier;
    const uncached = 1 + minReads;
    if (cached < uncached - 1e-12) break;
    minReads += 1;
  }
  const oneWriteDeltaPct = (writeMultiplier - 1) * 100;
  const oneReadDeltaPct = ((writeMultiplier + hitMultiplier) / 2 - 1) * 100;
  const fullHitSavingsPct = (1 - hitMultiplier) * 100;
  return {
    cachingActive,
    hasWritePremium: true,
    writeRetentionLabel: retentionLabel,
    writeMultiplier: roundTo(writeMultiplier, 6),
    hitMultiplier: roundTo(hitMultiplier, 6),
    minCacheReadsToSave: minReads,
    minTotalRequests: minReads + 1,
    oneWriteDeltaPct: roundTo(oneWriteDeltaPct, 4),
    oneReadDeltaPct: roundTo(oneReadDeltaPct, 4),
    fullHitSavingsPct: roundTo(fullHitSavingsPct, 4),
    summary: `${retentionLabel} bills ${writeMultiplier.toFixed(2)}x base input on misses and ${hitMultiplier}x on hits: one write pays back from ${minReads} cache read${minReads === 1 ? "" : "s"} (${minReads + 1} requests); a write with no read costs ${formatSignedPct(oneWriteDeltaPct)} vs uncached.`,
  };
}

function buildCliffReport(
  input: CalculatorInput,
  promptTokens: number,
  actualTotals: RequestTotals,
  actualMonthlyUSD: number,
): CliffReport {
  const spec = MODELS[input.model];
  const longContext = spec.longContext;
  if (longContext === null) {
    return {
      status: "not-applicable",
      model: spec.id,
      modelName: spec.name,
      label: "Flat per-token pricing",
      thresholdTokens: null,
      promptTokens,
      headroomTokens: null,
      premiumPerRequestUSD: 0,
      premiumPerMonthUSD: 0,
      standardEquivalentPerMonthUSD: roundTo(actualMonthlyUSD, 4),
      longTierRates: null,
      message: `${spec.name} bills flat per-token rates across its context window; no long-context cliff applies at this prompt size.`,
    };
  }

  const standardResolved: ResolvedRates = {
    rates: applyOverridesToRates(spec, shortTierBase(spec), input),
    tier: "standard",
  };
  const standardTotals = computeRequestTotals(input, promptTokens, standardResolved);
  const standardMonthly = standardTotals.perRequestUSD * input.requestsPerMonth;
  const premiumPerRequest = Math.max(0, actualTotals.perRequestUSD - standardTotals.perRequestUSD);
  const premiumPerMonth = premiumPerRequest * input.requestsPerMonth;
  const headroom = Math.max(0, longContext.thresholdTokens - promptTokens);
  const longRates = longContext.rates;

  const rateSentence = `rates move to ${formatRate(longRates.inputPerMTokUSD)} input / ${formatRate(longRates.outputPerMTokUSD)} output / ${formatRate(longRates.cachedInputPerMTokUSD)} cached per MTok`;

  if (promptTokens > longContext.thresholdTokens) {
    return {
      status: "triggered",
      model: spec.id,
      modelName: spec.name,
      label: longContext.label,
      thresholdTokens: longContext.thresholdTokens,
      promptTokens,
      headroomTokens: 0,
      premiumPerRequestUSD: roundTo(premiumPerRequest, 6),
      premiumPerMonthUSD: roundTo(premiumPerMonth, 4),
      standardEquivalentPerMonthUSD: roundTo(standardMonthly, 4),
      longTierRates: actualTotals.rates,
      message: `${spec.name} long-context pricing triggered: prompt ${formatInt(promptTokens)} tokens exceeds ${formatInt(longContext.thresholdTokens)}; ${rateSentence}, adding ${formatUsd(premiumPerRequest)}/request and ${formatUsd(premiumPerMonth)}/month versus standard rates.`,
    };
  }

  if (promptTokens >= longContext.thresholdTokens * NEAR_CLIFF_RATIO) {
    return {
      status: "near",
      model: spec.id,
      modelName: spec.name,
      label: longContext.label,
      thresholdTokens: longContext.thresholdTokens,
      promptTokens,
      headroomTokens: headroom,
      premiumPerRequestUSD: 0,
      premiumPerMonthUSD: 0,
      standardEquivalentPerMonthUSD: roundTo(actualMonthlyUSD, 4),
      longTierRates: longRates,
      message: `${spec.name} is near its long-context threshold: prompt ${formatInt(promptTokens)} tokens is ${formatInt(headroom)} below ${formatInt(longContext.thresholdTokens)} tokens. Above the threshold, ${rateSentence}.`,
    };
  }

  return {
    status: "safe",
    model: spec.id,
    modelName: spec.name,
    label: longContext.label,
    thresholdTokens: longContext.thresholdTokens,
    promptTokens,
    headroomTokens: headroom,
    premiumPerRequestUSD: 0,
    premiumPerMonthUSD: 0,
    standardEquivalentPerMonthUSD: roundTo(actualMonthlyUSD, 4),
    longTierRates: longRates,
    message: `${spec.name} stays at standard rates: prompt ${formatInt(promptTokens)} tokens is ${formatInt(headroom)} below the ${formatInt(longContext.thresholdTokens)}-token threshold.`,
  };
}

function buildModifiers(input: CalculatorInput): ModifiersSummary {
  const batchMultiplier = input.batch ? BATCH_MULTIPLIER : 1;
  const cachePart =
    input.cacheMode === "on"
      ? `cache on (${formatPct(input.cacheHitRatePct, 0)} hits, ${input.cacheRetention} retention)`
      : "cache off";
  const batchPart = input.batch ? "Batch API (-50%)" : "Standard tier";
  return {
    batch: input.batch,
    batchMultiplier,
    cacheMode: input.cacheMode,
    cacheHitRatePct: input.cacheHitRatePct,
    cacheRetention: input.cacheRetention,
    combinedSummary: `${batchPart} + ${cachePart}`,
  };
}

function simulateModelRow(
  model: ModelId,
  input: CalculatorInput,
  promptTokens: number,
  selectedMonthlyUSD: number,
  customRates: boolean,
): ModelComparisonRow {
  const spec = MODELS[model];
  const resolved = resolveModelRates(
    model,
    promptTokens,
    model === input.model ? input : undefined,
  );
  const totals = computeRequestTotals(input, promptTokens, resolved);
  const perMonthUSD = totals.perRequestUSD * input.requestsPerMonth;
  const uncachedPerMonthUSD = totals.uncachedPerRequestUSD * input.requestsPerMonth;
  const savingsPerMonth = uncachedPerMonthUSD - perMonthUSD;
  const savingsPct = uncachedPerMonthUSD > 0 ? (savingsPerMonth / uncachedPerMonthUSD) * 100 : 0;
  const deltaVsSelectedPct =
    selectedMonthlyUSD > 0 ? ((perMonthUSD - selectedMonthlyUSD) / selectedMonthlyUSD) * 100 : 0;
  return {
    model,
    name: spec.name,
    shortName: spec.shortName,
    provider: spec.provider,
    providerLabel: PROVIDER_LABELS[spec.provider],
    rank: 0,
    tier: totals.tier,
    inputPerMTokUSD: roundTo(totals.rates.inputPerMTokUSD, 6),
    outputPerMTokUSD: roundTo(totals.rates.outputPerMTokUSD, 6),
    cachedInputPerMTokUSD: roundTo(totals.rates.cachedInputPerMTokUSD, 6),
    activeWritePerMTokUSD:
      totals.activeWritePerMTokUSD === null ? null : roundTo(totals.activeWritePerMTokUSD, 6),
    perRequestUSD: roundTo(totals.perRequestUSD, 6),
    perMonthUSD: roundTo(perMonthUSD, 4),
    uncachedPerMonthUSD: roundTo(uncachedPerMonthUSD, 4),
    savingsVsUncachedPerMonthUSD: roundTo(savingsPerMonth, 4),
    savingsVsUncachedPct: roundTo(savingsPct, 4),
    cliffTriggered: totals.tier === "long-context",
    customRates,
    deltaVsSelectedPct: roundTo(deltaVsSelectedPct, 4),
  };
}

function buildWarnings(
  input: CalculatorInput,
  promptTokens: number,
  cliff: CliffReport,
  rows: ModelComparisonRow[],
): string[] {
  const warnings: string[] = [];
  const spec = MODELS[input.model];

  if (cliff.status === "triggered" || cliff.status === "near") {
    warnings.push(cliff.message);
  }

  if (input.cacheMode === "on" && input.cachedPrefixTokens === 0) {
    warnings.push(
      "Caching is on, but cachedPrefixTokens is 0, so every request bills at standard input rates with no cache hits or writes.",
    );
  }

  if (input.cacheMode === "off" && input.cachedPrefixTokens > 0) {
    warnings.push(
      `Prompt caching is off: all ${formatInt(input.cachedPrefixTokens)} prefix tokens in cachedPrefixTokens are billed at the base input rate on every request.`,
    );
  }

  const activeWrite = activeWriteRateFor(
    resolveModelRates(input.model, promptTokens, input).rates,
    input.cacheRetention,
  );
  if (input.cacheMode === "on" && input.cachedPrefixTokens > 0 && input.cacheHitRatePct === 0) {
    if (activeWrite !== null && activeWrite > 0) {
      warnings.push(
        `Cache hit rate is 0%, so every cached-prefix request pays the ${input.cacheRetention} write rate (${formatRate(activeWrite)}/MTok) and caching costs more than turning it off.`,
      );
    } else {
      warnings.push(
        "Cache hit rate is 0%, so no cached-prefix tokens receive the discounted cache-hit rate.",
      );
    }
  }

  if (input.cacheMode === "on" && input.cachedPrefixTokens > 0 && input.cacheHitRatePct === 100) {
    if (activeWrite !== null) {
      warnings.push(
        `Cache hit rate is 100%, which assumes every request hits a warm cache; the first request per cache window still pays the ${input.cacheRetention} write rate. Actual savings are slightly lower.`,
      );
    }
  }

  if (input.cacheRetention === "extended" && activeWrite === null) {
    warnings.push(
      `Extended retention has no write fee for ${spec.name} (${CACHE_MECHANIC_LABELS[spec.cacheMechanic].toLowerCase()}); short and extended caching bill the same cache-hit rate.`,
    );
  }

  if (input.requestsPerMonth === 0) {
    warnings.push("Requests per month is 0, so every monthly cost is $0.00.");
  }

  if (hasCustomRates(input)) {
    warnings.push(
      `${spec.name} uses custom rate overrides; the other comparison rows keep published rates.`,
    );
  }

  const otherTriggered = rows.filter((row) => row.cliffTriggered && row.model !== input.model);
  if (otherTriggered.length > 0 && cliff.status !== "triggered") {
    const names = otherTriggered.slice(0, 4).map((row) => row.shortName);
    const suffix = otherTriggered.length > 4 ? ` (+${otherTriggered.length - 4} more)` : "";
    warnings.push(
      `At ${formatInt(promptTokens)} prompt tokens, long-context pricing also applies to: ${names.join(", ")}${suffix}.`,
    );
  }

  return warnings;
}

function formatRateOrDash(value: number | null): string {
  return value === null ? "—" : formatRate(value);
}

function buildReportText(core: CostReportCore): string {
  const { input, selectedModel, workload, modifiers, selected, cacheBreakEven, cliff } = core;
  const lines: string[] = [];

  lines.push("LLM TOKEN COST COMPARISON REPORT");
  lines.push(`Prices checked ${core.pricesCheckedOn} (USD per 1M tokens) | Local calculation`);
  lines.push("");

  lines.push("SELECTED MODEL");
  lines.push(`  ${selectedModel.name} (${selectedModel.providerLabel})`);
  lines.push(
    `  Billing tier: ${selectedModel.tier === "long-context" ? selectedModel.tierLabel : "standard"} | Cache mechanic: ${selectedModel.cacheMechanicLabel}`,
  );
  lines.push(
    `  Input ${formatRate(selectedModel.rates.inputPerMTokUSD)} | Output ${formatRate(selectedModel.rates.outputPerMTokUSD)} | Cached input ${formatRate(selectedModel.rates.cachedInputPerMTokUSD)} | Write ${formatRateOrDash(selectedModel.activeWritePerMTokUSD)} (${selectedModel.activeWriteLabel})`,
  );
  if (selectedModel.customRates) {
    lines.push(
      "  Custom rate overrides active for this model (comparison rows keep published rates).",
    );
  }
  lines.push("");

  lines.push("MODIFIERS");
  lines.push(
    `  ${modifiers.combinedSummary} | Batch multiplier ${modifiers.batchMultiplier.toFixed(2)}x`,
  );
  lines.push("");

  lines.push("WORKLOAD");
  lines.push(
    `  ${formatInt(input.cachedPrefixTokens)} cached prefix + ${formatInt(input.freshInputTokensPerRequest)} fresh input = ${formatInt(workload.promptTokensPerRequest)} prompt tokens/request (${formatPct(workload.promptCacheSharePct)} cacheable)`,
  );
  lines.push(
    `  ${formatInt(input.outputTokensPerRequest)} output tokens/request | ${formatInt(input.requestsPerMonth)} requests/month`,
  );
  lines.push(
    `  Monthly volume: ${formatInt(workload.totalPromptTokensPerMonth)} prompt tokens, ${formatInt(workload.totalOutputTokensPerMonth)} output tokens`,
  );
  lines.push("");

  lines.push(`MONTHLY COST (${selectedModel.shortName}, ${modifiers.combinedSummary})`);
  lines.push(
    `  Total        ${formatUsd(selected.perMonthUSD)}/month   (${formatUsd(selected.perRequestUSD)}/request)`,
  );
  lines.push(
    `  Fresh input  ${formatUsd(selected.breakdown.freshInputUSD)}   (${formatInt(input.freshInputTokensPerRequest * input.requestsPerMonth)} tokens)`,
  );
  lines.push(
    `  Cache hits   ${formatUsd(selected.breakdown.cacheHitsUSD)}   (${formatInt(selected.hitTokensPerRequest * input.requestsPerMonth)} tokens at ${formatRate(selectedModel.rates.cachedInputPerMTokUSD)})`,
  );
  lines.push(
    `  Cache misses ${formatUsd(selected.breakdown.cacheMissesUSD)}   (${formatInt(selected.missTokensPerRequest * input.requestsPerMonth)} tokens${selected.cachingActive && selectedModel.activeWritePerMTokUSD !== null ? ` at ${formatRate(selectedModel.activeWritePerMTokUSD)} write rate` : ""})`,
  );
  lines.push(
    `  Output       ${formatUsd(selected.breakdown.outputUSD)}   (${formatInt(input.outputTokensPerRequest * input.requestsPerMonth)} tokens)`,
  );
  if (selected.cachingActive) {
    if (selected.savingsVsUncachedPerMonthUSD >= 0) {
      lines.push(
        `  vs no cache  ${formatUsd(selected.uncachedPerMonthUSD)} -> saves ${formatUsd(selected.savingsVsUncachedPerMonthUSD)}/month (${formatPct(selected.savingsVsUncachedPct)})`,
      );
    } else {
      lines.push(
        `  vs no cache  ${formatUsd(selected.uncachedPerMonthUSD)} -> costs ${formatUsd(Math.abs(selected.savingsVsUncachedPerMonthUSD))}/month more (${formatPct(Math.abs(selected.savingsVsUncachedPct))} higher)`,
      );
    }
    lines.push(
      `  At 100% hits ${formatUsd(selected.fullHitPerMonthUSD)}/month (saves ${formatPct(selected.fullHitSavingsPct)} vs uncached)`,
    );
  } else {
    lines.push(
      `  vs no cache  ${formatUsd(selected.uncachedPerMonthUSD)} (caching is off or cachedPrefixTokens is 0)`,
    );
  }
  lines.push("");

  lines.push("PROMPT CACHE BREAK-EVEN");
  lines.push(`  ${cacheBreakEven.summary}`);
  if (cacheBreakEven.hasWritePremium) {
    lines.push(
      `  Write multiplier ${cacheBreakEven.writeMultiplier?.toFixed(2)}x | hit multiplier ${cacheBreakEven.hitMultiplier}x | minimum ${cacheBreakEven.minCacheReadsToSave} cache read${cacheBreakEven.minCacheReadsToSave === 1 ? "" : "s"} after a write (${cacheBreakEven.minTotalRequests} requests)`,
    );
    lines.push(
      `  One write with no read: ${formatSignedPct(cacheBreakEven.oneWriteDeltaPct)} vs uncached | one write + one read: ${formatSignedPct(cacheBreakEven.oneReadDeltaPct)} vs uncached`,
    );
  } else {
    lines.push(
      `  Hit multiplier ${cacheBreakEven.hitMultiplier}x | every cache hit saves ${formatPct(cacheBreakEven.fullHitSavingsPct)} on cached prefix tokens; no break-even delay.`,
    );
  }
  lines.push("");

  lines.push("LONG-CONTEXT CLIFF");
  if (cliff.status === "not-applicable") {
    lines.push(`  Not applicable: ${cliff.message}`);
  } else if (cliff.status === "triggered") {
    lines.push(
      `  TRIGGERED (${cliff.label}): prompt ${formatInt(cliff.promptTokens)} tokens exceeds ${formatInt(cliff.thresholdTokens ?? 0)}.`,
    );
    lines.push(`  ${cliff.message}`);
    lines.push(
      `  Cliff premium: ${formatUsd(cliff.premiumPerRequestUSD)}/request, ${formatUsd(cliff.premiumPerMonthUSD)}/month on top of standard rates (standard equivalent ${formatUsd(cliff.standardEquivalentPerMonthUSD)}/month).`,
    );
  } else if (cliff.status === "near") {
    lines.push(
      `  NEAR THRESHOLD (${cliff.label}): ${formatInt(cliff.promptTokens)} tokens, ${formatInt(cliff.headroomTokens ?? 0)} below the limit.`,
    );
    lines.push(`  ${cliff.message}`);
  } else {
    lines.push(`  Safe: ${cliff.message}`);
  }
  lines.push("");

  lines.push("MODEL COMPARISON (sorted cheapest first; same workload and modifiers)");
  lines.push(
    `  ${"#".padEnd(3)}${"Model".padEnd(24)}${"In".padStart(8)}${"Out".padStart(8)}${"Cached".padStart(9)}${"Write".padStart(8)}  ${"Monthly".padStart(12)}${"Saved".padStart(10)}`,
  );
  for (const row of core.modelComparison) {
    const marker = row.tier === "long-context" ? "*" : " ";
    const custom = row.customRates ? " (custom)" : "";
    lines.push(
      `  ${String(row.rank).padEnd(3)}${`${row.shortName}${marker}${custom}`.padEnd(24)}${formatRate(row.inputPerMTokUSD).padStart(8)}${formatRate(row.outputPerMTokUSD).padStart(8)}${formatRate(row.cachedInputPerMTokUSD).padStart(9)}${formatRateOrDash(row.activeWritePerMTokUSD).padStart(8)}  ${formatUsd(row.perMonthUSD).padStart(12)}${formatPct(row.savingsVsUncachedPct).padStart(10)}`,
    );
  }
  lines.push(
    "  * long-context tier applied. Write column shows the active cache-write rate (— = no write fee). Saved = discount vs uncached prompt billing (negative means caching costs more).",
  );
  const cheapestRow = core.modelComparison.find((row) => row.model === core.cheapestModel);
  if (cheapestRow) {
    lines.push(
      `  Cheapest: ${cheapestRow.name} at ${formatUsd(cheapestRow.perMonthUSD)}/month. Selected ${selectedModel.shortName} at ${formatUsd(selected.perMonthUSD)}/month costs ${formatSignedPct(core.deltaVsCheapestPct)} vs the cheapest model.`,
    );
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
    "  Prompt tokens per request = cachedPrefixTokens + freshInputTokensPerRequest; long-context tiers are decided per request.",
  );
  lines.push(
    "  Cache-hit rates apply to cacheHitRatePct of cachedPrefixTokens; remaining prefix tokens pay the active write rate or base input when no write fee exists.",
  );
  lines.push(
    "  Batch pricing (0.5x) applies to input, cached, write, and output rates. Estimates exclude taxes, negotiated discounts, and search tool fees.",
  );

  return lines.join("\n");
}

function calculateValidated(input: CalculatorInput): CostReport {
  const spec = MODELS[input.model];
  const promptTokens = input.cachedPrefixTokens + input.freshInputTokensPerRequest;
  const requests = input.requestsPerMonth;

  const resolved = resolveModelRates(input.model, promptTokens, input);
  const totals = computeRequestTotals(input, promptTokens, resolved);
  const perRequestUSD = totals.perRequestUSD;
  const perMonthUSD = perRequestUSD * requests;
  const uncachedPerMonthUSD = totals.uncachedPerRequestUSD * requests;
  const savingsPerMonth = uncachedPerMonthUSD - perMonthUSD;
  const savingsPct = uncachedPerMonthUSD > 0 ? (savingsPerMonth / uncachedPerMonthUSD) * 100 : 0;
  const fullHitPerMonthUSD = totals.fullHitPerRequestUSD * requests;
  const fullHitSavingsPct =
    uncachedPerMonthUSD > 0
      ? Math.max(0, ((uncachedPerMonthUSD - fullHitPerMonthUSD) / uncachedPerMonthUSD) * 100)
      : 0;

  const cacheBreakEven = computeBreakEven(input, promptTokens);
  const cliff = buildCliffReport(input, promptTokens, totals, perMonthUSD);

  const rows = MODEL_IDS.map((model) =>
    simulateModelRow(
      model,
      input,
      promptTokens,
      perMonthUSD,
      model === input.model && hasCustomRates(input),
    ),
  ).sort((a, b) => {
    if (a.perMonthUSD !== b.perMonthUSD) return a.perMonthUSD - b.perMonthUSD;
    return MODEL_IDS.indexOf(a.model) - MODEL_IDS.indexOf(b.model);
  });
  rows.forEach((row, index) => {
    row.rank = index + 1;
  });
  const cheapestRow = rows[0];
  const cheapestMonthlyUSD = cheapestRow ? cheapestRow.perMonthUSD : 0;
  const cheapestModel: ModelId = cheapestRow ? cheapestRow.model : MODEL_IDS[0];
  const selectedRawMonthly = perRequestUSD * requests;
  const deltaVsCheapestPct =
    cheapestRow && cheapestRow.perMonthUSD > 0
      ? ((selectedRawMonthly - cheapestRow.perMonthUSD) / cheapestRow.perMonthUSD) * 100
      : 0;

  const warnings = buildWarnings(input, promptTokens, cliff, rows);

  const activeWrite = totals.activeWritePerMTokUSD;
  const selectedModel: ResolvedSelectedModel = {
    model: spec.id,
    name: spec.name,
    shortName: spec.shortName,
    provider: spec.provider,
    providerLabel: PROVIDER_LABELS[spec.provider],
    cacheMechanic: spec.cacheMechanic,
    cacheMechanicLabel: CACHE_MECHANIC_LABELS[spec.cacheMechanic],
    tier: totals.tier,
    tierLabel: spec.longContext?.label ?? "Flat per-token pricing",
    customRates: hasCustomRates(input),
    rates: {
      inputPerMTokUSD: roundTo(totals.rates.inputPerMTokUSD, 6),
      outputPerMTokUSD: roundTo(totals.rates.outputPerMTokUSD, 6),
      cachedInputPerMTokUSD: roundTo(totals.rates.cachedInputPerMTokUSD, 6),
      cacheWriteShortPerMTokUSD:
        totals.rates.cacheWriteShortPerMTokUSD === null
          ? null
          : roundTo(totals.rates.cacheWriteShortPerMTokUSD, 6),
      cacheWriteExtendedPerMTokUSD:
        totals.rates.cacheWriteExtendedPerMTokUSD === null
          ? null
          : roundTo(totals.rates.cacheWriteExtendedPerMTokUSD, 6),
    },
    activeWritePerMTokUSD: activeWrite === null ? null : roundTo(activeWrite, 6),
    activeWriteLabel: activeWriteLabelFor(
      spec.provider,
      input.cacheRetention,
      activeWrite !== null,
    ),
  };

  const breakdown: CostBreakdown = {
    freshInputUSD: roundTo(totals.freshCostPerRequestUSD * requests, 4),
    cacheHitsUSD: roundTo(totals.hitCostPerRequestUSD * requests, 4),
    cacheMissesUSD: roundTo(totals.missCostPerRequestUSD * requests, 4),
    outputUSD: roundTo(totals.outputCostPerRequestUSD * requests, 4),
    totalUSD: roundTo(perMonthUSD, 4),
  };

  const modifiers = buildModifiers(input);

  const core: CostReportCore = {
    pricesCheckedOn: PRICES_CHECKED_ON,
    input,
    selectedModel,
    workload: {
      cachedPrefixTokens: input.cachedPrefixTokens,
      freshInputTokensPerRequest: input.freshInputTokensPerRequest,
      promptTokensPerRequest: promptTokens,
      outputTokensPerRequest: input.outputTokensPerRequest,
      requestsPerMonth: requests,
      totalPromptTokensPerMonth: promptTokens * requests,
      totalOutputTokensPerMonth: input.outputTokensPerRequest * requests,
      promptCacheSharePct: roundTo(
        promptTokens > 0 ? (input.cachedPrefixTokens / promptTokens) * 100 : 0,
        4,
      ),
    },
    modifiers,
    selected: {
      perRequestUSD: roundTo(perRequestUSD, 6),
      perMonthUSD: roundTo(perMonthUSD, 4),
      uncachedPerRequestUSD: roundTo(totals.uncachedPerRequestUSD, 6),
      uncachedPerMonthUSD: roundTo(uncachedPerMonthUSD, 4),
      savingsVsUncachedPerMonthUSD: roundTo(savingsPerMonth, 4),
      savingsVsUncachedPct: roundTo(savingsPct, 4),
      fullHitPerMonthUSD: roundTo(fullHitPerMonthUSD, 4),
      fullHitSavingsPct: roundTo(fullHitSavingsPct, 4),
      cachingActive: totals.cachingActive,
      hitTokensPerRequest: roundTo(totals.hitTokensPerRequest, 4),
      missTokensPerRequest: roundTo(totals.missTokensPerRequest, 4),
      breakdown,
    },
    cacheBreakEven,
    cliff,
    modelComparison: rows,
    cheapestModel,
    cheapestMonthlyUSD: roundTo(cheapestMonthlyUSD, 4),
    deltaVsCheapestPct: roundTo(deltaVsCheapestPct, 4),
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
 * Validates raw JSON-like input and computes cross-provider monthly cost, prompt-cache
 * savings and break-even, long-context cliff status, and a sorted model comparison.
 * Pure and JSON-serializable.
 */
export function calculateLlmCost(raw: unknown): CalculatorResponse {
  const validated = validateInput(raw);
  if (!validated.ok) return validated;
  return { ok: true, data: calculateValidated(validated.input) };
}

/* -------------------------------------------------------------------------- */
/* Heuristic text-to-token estimator                                          */
/* -------------------------------------------------------------------------- */

export type ContentKind = "empty" | "prose" | "json" | "code" | "cjk" | "mixed";

export const ESTIMATOR_RATIOS: Record<
  Exclude<ContentKind, "empty" | "cjk" | "mixed">,
  { charsPerToken: number; label: string }
> = {
  prose: { charsPerToken: 4, label: "English prose (~4 chars/token)" },
  json: { charsPerToken: 3, label: "JSON (~3 chars/token)" },
  code: { charsPerToken: 3.5, label: "Source code (~3.5 chars/token)" },
};

export const CJK_CHARS_PER_TOKEN = 1;
export const MIXED_NON_CJK_CHARS_PER_TOKEN = 3.5;

export interface TokenEstimate {
  characters: number;
  truncated: boolean;
  words: number;
  lines: number;
  utf8Bytes: number;
  cjkCharacters: number;
  punctuationCharacters: number;
  digits: number;
  whitespaceCharacters: number;
  detectedKind: ContentKind;
  kindLabel: string;
  charsPerToken: number;
  tokensPerWord: number | null;
  estimatedTokens: number;
  lowTokens: number;
  highTokens: number;
  summary: string;
}

function isCjkCodePoint(cp: number): boolean {
  return (
    (cp >= 0x3040 && cp <= 0x30ff) ||
    (cp >= 0x3400 && cp <= 0x4dbf) ||
    (cp >= 0x4e00 && cp <= 0x9fff) ||
    (cp >= 0xac00 && cp <= 0xd7af) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0x20000 && cp <= 0x2fa1f)
  );
}

function isWhitespaceCodePoint(cp: number): boolean {
  return (
    cp === 0x20 ||
    cp === 0x09 ||
    cp === 0x0a ||
    cp === 0x0d ||
    cp === 0x0b ||
    cp === 0x0c ||
    cp === 0xa0 ||
    cp === 0x2028 ||
    cp === 0x2029 ||
    cp === 0x3000 ||
    (cp >= 0x2000 && cp <= 0x200a)
  );
}

const PUNCTUATION_SET = new Set(Array.from("{}[]()<>;:=,.!?/\\|&*+-_%$#@~^`'\"".split("")));

function isDigitCodePoint(cp: number): boolean {
  return cp >= 0x30 && cp <= 0x39;
}

function tryParseJsonObject(trimmed: string): boolean {
  if (trimmed.length < 2) return false;
  const first = trimmed.charCodeAt(0);
  const last = trimmed.charCodeAt(trimmed.length - 1);
  const looksObject = first === 0x7b && last === 0x7d;
  const looksArray = first === 0x5b && last === 0x5d;
  if (!looksObject && !looksArray) return false;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    return parsed !== null && typeof parsed === "object";
  } catch {
    return false;
  }
}

const CODE_MARKERS: readonly string[] = [
  "function ",
  "=>",
  "const ",
  "let ",
  "import ",
  "class ",
  "def ",
  "return ",
  "SELECT ",
  "</",
  "::",
  "#include",
  "```",
];

/**
 * Deterministic text-to-token estimate for pasted prose, JSON, source code, or CJK text.
 * Uses character-class ratios (not a model tokenizer), clamps input to MAX_SAMPLE_CHARS,
 * and never throws.
 */
export function estimateTokens(text: string): TokenEstimate {
  const raw = typeof text === "string" ? text : "";
  const truncated = raw.length > MAX_SAMPLE_CHARS;
  const sample = truncated ? raw.slice(0, MAX_SAMPLE_CHARS) : raw;

  let words = 0;
  let lines = 0;
  let cjkCharacters = 0;
  let punctuationCharacters = 0;
  let digits = 0;
  let whitespaceCharacters = 0;
  let nonWhitespaceCharacters = 0;
  let inWord = false;

  for (let i = 0; i < sample.length; ) {
    const cp = sample.codePointAt(i) as number;
    const width = cp > 0xffff ? 2 : 1;
    i += width;
    if (isWhitespaceCodePoint(cp)) {
      whitespaceCharacters += 1;
      inWord = false;
      if (cp === 0x0a) lines += 1;
      continue;
    }
    nonWhitespaceCharacters += 1;
    if (!inWord) {
      words += 1;
      inWord = true;
    }
    if (isCjkCodePoint(cp)) {
      cjkCharacters += 1;
      continue;
    }
    if (isDigitCodePoint(cp)) digits += 1;
    if (cp <= 0xffff) {
      const ch = String.fromCharCode(cp);
      if (PUNCTUATION_SET.has(ch)) punctuationCharacters += 1;
    } else {
      const ch = String.fromCodePoint(cp);
      if (PUNCTUATION_SET.has(ch)) punctuationCharacters += 1;
    }
  }

  if (sample.length > 0) lines += 1;

  const characters = sample.length;
  const utf8Bytes = new TextEncoder().encode(sample).byteLength;
  const trimmed = sample.trim();

  let detectedKind: ContentKind;
  if (trimmed.length === 0) {
    detectedKind = "empty";
  } else if (tryParseJsonObject(trimmed)) {
    detectedKind = "json";
  } else {
    const cjkShare = nonWhitespaceCharacters > 0 ? cjkCharacters / nonWhitespaceCharacters : 0;
    if (cjkShare >= 0.5) {
      detectedKind = "cjk";
    } else if (cjkShare >= 0.08) {
      detectedKind = "mixed";
    } else {
      const nonWs = Math.max(1, nonWhitespaceCharacters);
      const punctuationDensity = punctuationCharacters / nonWs;
      const markerHits = CODE_MARKERS.reduce(
        (count, marker) => (sample.includes(marker) ? count + 1 : count),
        0,
      );
      const looksLikeCode =
        punctuationDensity >= 0.14 ||
        (markerHits >= 2 && lines >= 2) ||
        (markerHits >= 1 && punctuationDensity >= 0.08);
      detectedKind = looksLikeCode ? "code" : "prose";
    }
  }

  let nonCjkCharsPerToken: number;
  let kindLabel: string;
  switch (detectedKind) {
    case "json":
      nonCjkCharsPerToken = ESTIMATOR_RATIOS.json.charsPerToken;
      kindLabel = ESTIMATOR_RATIOS.json.label;
      break;
    case "code":
      nonCjkCharsPerToken = ESTIMATOR_RATIOS.code.charsPerToken;
      kindLabel = ESTIMATOR_RATIOS.code.label;
      break;
    case "cjk":
      nonCjkCharsPerToken = ESTIMATOR_RATIOS.prose.charsPerToken;
      kindLabel = "CJK text (~1 token per CJK character)";
      break;
    case "mixed":
      nonCjkCharsPerToken = MIXED_NON_CJK_CHARS_PER_TOKEN;
      kindLabel = "Mixed CJK + Latin (~1 token per CJK char, ~3.5 chars/token Latin)";
      break;
    case "empty":
      nonCjkCharsPerToken = ESTIMATOR_RATIOS.prose.charsPerToken;
      kindLabel = "Empty input";
      break;
    default:
      nonCjkCharsPerToken = ESTIMATOR_RATIOS.prose.charsPerToken;
      kindLabel = ESTIMATOR_RATIOS.prose.label;
  }

  const nonCjkCharacters = characters - cjkCharacters;
  let estimatedTokens: number;
  if (detectedKind === "empty") {
    estimatedTokens = 0;
  } else {
    const rawTokens = cjkCharacters * CJK_CHARS_PER_TOKEN + nonCjkCharacters / nonCjkCharsPerToken;
    estimatedTokens = Math.max(1, Math.round(rawTokens));
  }
  const lowTokens = Math.max(0, Math.round(estimatedTokens * (1 - ESTIMATE_TOLERANCE_RATIO)));
  const highTokens = Math.round(estimatedTokens * (1 + ESTIMATE_TOLERANCE_RATIO));
  const charsPerToken = estimatedTokens > 0 ? roundTo(characters / estimatedTokens, 2) : 0;
  const tokensPerWord =
    estimatedTokens > 0 && words > 0 && detectedKind !== "cjk"
      ? roundTo(estimatedTokens / words, 2)
      : null;

  const summary =
    detectedKind === "empty"
      ? "No text to estimate."
      : `~${formatInt(estimatedTokens)} tokens (${kindLabel}; ${charsPerToken.toFixed(2)} chars/token${tokensPerWord !== null ? `, ${tokensPerWord.toFixed(2)} tokens/word` : ""}; range ${formatInt(lowTokens)}–${formatInt(highTokens)})${truncated ? `; sample clamped to first ${formatInt(MAX_SAMPLE_CHARS)} characters` : ""}.`;

  return {
    characters,
    truncated,
    words,
    lines,
    utf8Bytes,
    cjkCharacters,
    punctuationCharacters,
    digits,
    whitespaceCharacters,
    detectedKind,
    kindLabel,
    charsPerToken,
    tokensPerWord,
    estimatedTokens,
    lowTokens,
    highTokens,
    summary,
  };
}

export interface SampleText {
  id: "prose" | "json" | "code" | "cjk";
  label: string;
  text: string;
}

export const SAMPLE_TEXTS: readonly SampleText[] = [
  {
    id: "prose",
    label: "Prose",
    text: "Prompt caching works because chat completions are stateless: every request resends the system prompt, tool schemas, and any shared reference material. When a provider recognizes a repeated prefix, it bills those tokens as cache reads at a steep discount instead of full input. The trade-off is that writes can cost more than base input and expire after a short time window, so caching only pays off when the same prefix is reused within that window.",
  },
  {
    id: "json",
    label: "JSON",
    text: '{\n  "order_id": "ORD-2026-04821",\n  "customer": { "id": "cus_9fA21", "tier": "enterprise", "region": "eu-west" },\n  "currency": "USD",\n  "items": [\n    { "sku": "NODE-14", "qty": 2, "unit_price": 49.9, "tax_rate": 0.08 },\n    { "sku": "RACK-02", "qty": 1, "unit_price": 389.0, "tax_rate": 0.08 }\n  ],\n  "status": "awaiting_fulfillment",\n  "metadata": { "source": "api", "retry_count": 0, "webhook_sent": true }\n}',
  },
  {
    id: "code",
    label: "Code",
    // biome-ignore lint/suspicious/noTemplateCurlyInString: literal sample code text
    text: 'export async function fetchOrders(tenantId, cursor = null) {\n  const params = new URLSearchParams({ tenant: tenantId, limit: "50" });\n  if (cursor) params.set("cursor", cursor);\n  const res = await fetch(`/api/orders?${params.toString()}`);\n  if (!res.ok) throw new Error(`Order fetch failed: ${res.status}`);\n  const body = await res.json();\n  return { rows: body.items.map((row) => ({ ...row, total: row.qty * row.unit_price })), next: body.next_cursor ?? null };\n}',
  },
  {
    id: "cjk",
    label: "CJK",
    text: "提示词缓存可以减少重复的系统提示和工具定义费用。每次请求都会重新发送相同的上下文，因此缓存命中时价格通常只有基础输入的一小部分。",
  },
];
