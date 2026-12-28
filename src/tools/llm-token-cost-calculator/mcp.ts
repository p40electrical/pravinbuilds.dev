import type { McpFailure, McpToolDefinition } from "../../lib/mcp-contract.ts";
import {
  checkInputBytes,
  fail,
  ok,
  readArguments,
  readBoolean,
  readEnum,
  readInteger,
} from "../../lib/mcp-contract.ts";
import {
  CACHE_MODES,
  CACHE_RETENTIONS,
  type CacheMode,
  type CacheRetention,
  calculateLlmCost,
  DEFAULT_INPUT,
  MAX_CACHED_PREFIX_TOKENS,
  MAX_FRESH_INPUT_TOKENS,
  MAX_OUTPUT_TOKENS_PER_REQUEST,
  MAX_OVERRIDE_RATE,
  MAX_REQUESTS_PER_MONTH,
  MIN_OVERRIDE_RATE,
  MODEL_IDS,
  type ModelId,
} from "./logic.ts";

const MAX_INPUT_BYTES = 65_536;

function readFiniteNumber(
  args: Record<string, unknown>,
  key: string,
  defaultValue: number,
  min: number,
  max: number,
): { ok: true; value: number } | McpFailure {
  const raw = args[key];
  if (raw === undefined || raw === null) return { ok: true, value: defaultValue };
  if (typeof raw !== "number" || !Number.isFinite(raw)) {
    return fail(`"${key}" must be a finite number.`, { field: key });
  }
  if (raw < min || raw > max) {
    return fail(`"${key}" must be between ${min} and ${max}.`, { field: key });
  }
  return { ok: true, value: raw };
}

function readOptionalRate(
  args: Record<string, unknown>,
  key: string,
): { ok: true; value: number | null } | McpFailure {
  const raw = args[key];
  if (raw === undefined || raw === null) return { ok: true, value: null };
  if (typeof raw !== "number" || !Number.isFinite(raw)) {
    return fail(`"${key}" must be a finite number or null.`, { field: key });
  }
  if (raw < MIN_OVERRIDE_RATE || raw > MAX_OVERRIDE_RATE) {
    return fail(`"${key}" must be between ${MIN_OVERRIDE_RATE} and ${MAX_OVERRIDE_RATE}.`, {
      field: key,
    });
  }
  return { ok: true, value: raw };
}

export const toolDefinition: McpToolDefinition<string> = {
  name: "llm_token_cost_calculator",
  slug: "llm-token-cost-calculator",
  description:
    "Compare LLM API token costs across OpenAI GPT, Anthropic Claude, and Google Gemini models for one workload: prompt-cache savings and break-even reads, 50% Batch pricing, long-context price cliffs (OpenAI 272k, Haiku 5.5 5x above 100k, Gemini 3.1 Pro 200k), and optional custom per-MTok rate overrides. Returns a sorted 15-model comparison as JSON.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      model: {
        type: "string",
        enum: [...MODEL_IDS],
        default: DEFAULT_INPUT.model,
        description:
          "Model used for the selected-model breakdown and custom overrides. All 15 models are compared for the same workload.",
      },
      cachedPrefixTokens: {
        type: "integer",
        minimum: 0,
        maximum: MAX_CACHED_PREFIX_TOKENS,
        default: DEFAULT_INPUT.cachedPrefixTokens,
        description:
          "Static prefix tokens resent on every request (system prompt, tool schemas, repo context).",
      },
      freshInputTokensPerRequest: {
        type: "integer",
        minimum: 0,
        maximum: MAX_FRESH_INPUT_TOKENS,
        default: DEFAULT_INPUT.freshInputTokensPerRequest,
        description:
          "New uncached input tokens per request (message, transcript growth, documents).",
      },
      outputTokensPerRequest: {
        type: "integer",
        minimum: 0,
        maximum: MAX_OUTPUT_TOKENS_PER_REQUEST,
        default: DEFAULT_INPUT.outputTokensPerRequest,
        description: "Output tokens generated per request.",
      },
      requestsPerMonth: {
        type: "integer",
        minimum: 0,
        maximum: MAX_REQUESTS_PER_MONTH,
        default: DEFAULT_INPUT.requestsPerMonth,
        description: "Requests per month.",
      },
      cacheMode: {
        type: "string",
        enum: [...CACHE_MODES],
        default: DEFAULT_INPUT.cacheMode,
        description:
          "off (bill the whole prompt at base input) or on (apply cache hit/write rates).",
      },
      cacheHitRatePct: {
        type: "number",
        minimum: 0,
        maximum: 100,
        default: DEFAULT_INPUT.cacheHitRatePct,
        description:
          "Share of cachedPrefixTokens per request billed at the cache-hit rate (0-100).",
      },
      cacheRetention: {
        type: "string",
        enum: [...CACHE_RETENTIONS],
        default: DEFAULT_INPUT.cacheRetention,
        description:
          "short (5m Claude / 30m GPT-6 writes) or extended (1h Claude / 12h GPT-6 writes); Gemini uses implicit caching.",
      },
      batch: {
        type: "boolean",
        default: DEFAULT_INPUT.batch,
        description: "Apply 50% Batch API pricing to input, cached, write, and output rates.",
      },
      overrideInputPerMTok: {
        type: ["number", "null"],
        minimum: MIN_OVERRIDE_RATE,
        maximum: MAX_OVERRIDE_RATE,
        default: null,
        description: "Optional custom input rate for the selected model in USD per 1M tokens.",
      },
      overrideOutputPerMTok: {
        type: ["number", "null"],
        minimum: MIN_OVERRIDE_RATE,
        maximum: MAX_OVERRIDE_RATE,
        default: null,
        description: "Optional custom output rate for the selected model in USD per 1M tokens.",
      },
      overrideCachedPerMTok: {
        type: ["number", "null"],
        minimum: MIN_OVERRIDE_RATE,
        maximum: MAX_OVERRIDE_RATE,
        default: null,
        description:
          "Optional custom cached-input rate for the selected model in USD per 1M tokens.",
      },
    },
    required: [],
    additionalProperties: false,
  },
  annotations: {
    title: "LLM Token Cost Calculator",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const args = readArguments(input);
    if (!args.ok) return args;

    const payloadError = checkInputBytes(JSON.stringify(args.args), MAX_INPUT_BYTES, "input");
    if (payloadError) return payloadError;

    const model = readEnum<ModelId>(args.args, "model", MODEL_IDS, DEFAULT_INPUT.model);
    if (!model.ok) return model;

    const cachedPrefixTokens = readInteger(args.args, "cachedPrefixTokens", {
      defaultValue: DEFAULT_INPUT.cachedPrefixTokens,
      min: 0,
      max: MAX_CACHED_PREFIX_TOKENS,
    });
    if (!cachedPrefixTokens.ok) return cachedPrefixTokens;

    const freshInputTokensPerRequest = readInteger(args.args, "freshInputTokensPerRequest", {
      defaultValue: DEFAULT_INPUT.freshInputTokensPerRequest,
      min: 0,
      max: MAX_FRESH_INPUT_TOKENS,
    });
    if (!freshInputTokensPerRequest.ok) return freshInputTokensPerRequest;

    const outputTokensPerRequest = readInteger(args.args, "outputTokensPerRequest", {
      defaultValue: DEFAULT_INPUT.outputTokensPerRequest,
      min: 0,
      max: MAX_OUTPUT_TOKENS_PER_REQUEST,
    });
    if (!outputTokensPerRequest.ok) return outputTokensPerRequest;

    const requestsPerMonth = readInteger(args.args, "requestsPerMonth", {
      defaultValue: DEFAULT_INPUT.requestsPerMonth,
      min: 0,
      max: MAX_REQUESTS_PER_MONTH,
    });
    if (!requestsPerMonth.ok) return requestsPerMonth;

    const cacheMode = readEnum<CacheMode>(
      args.args,
      "cacheMode",
      CACHE_MODES,
      DEFAULT_INPUT.cacheMode,
    );
    if (!cacheMode.ok) return cacheMode;

    const cacheHitRatePct = readFiniteNumber(
      args.args,
      "cacheHitRatePct",
      DEFAULT_INPUT.cacheHitRatePct,
      0,
      100,
    );
    if (!cacheHitRatePct.ok) return cacheHitRatePct;

    const cacheRetention = readEnum<CacheRetention>(
      args.args,
      "cacheRetention",
      CACHE_RETENTIONS,
      DEFAULT_INPUT.cacheRetention,
    );
    if (!cacheRetention.ok) return cacheRetention;

    const batch = readBoolean(args.args, "batch", DEFAULT_INPUT.batch);
    if (!batch.ok) return batch;

    const overrideInputPerMTok = readOptionalRate(args.args, "overrideInputPerMTok");
    if (!overrideInputPerMTok.ok) return overrideInputPerMTok;

    const overrideOutputPerMTok = readOptionalRate(args.args, "overrideOutputPerMTok");
    if (!overrideOutputPerMTok.ok) return overrideOutputPerMTok;

    const overrideCachedPerMTok = readOptionalRate(args.args, "overrideCachedPerMTok");
    if (!overrideCachedPerMTok.ok) return overrideCachedPerMTok;

    const result = calculateLlmCost({
      model: model.value,
      cachedPrefixTokens: cachedPrefixTokens.value,
      freshInputTokensPerRequest: freshInputTokensPerRequest.value,
      outputTokensPerRequest: outputTokensPerRequest.value,
      requestsPerMonth: requestsPerMonth.value,
      cacheMode: cacheMode.value,
      cacheHitRatePct: cacheHitRatePct.value,
      cacheRetention: cacheRetention.value,
      batch: batch.value,
      overrideInputPerMTok: overrideInputPerMTok.value,
      overrideOutputPerMTok: overrideOutputPerMTok.value,
      overrideCachedPerMTok: overrideCachedPerMTok.value,
    });

    if (!result.ok) {
      return fail(result.error, {
        field: result.field,
        line: result.line,
        column: result.column,
      });
    }

    return ok(result.data.jsonText, {
      selectedModel: result.data.selectedModel.model,
      tier: result.data.selectedModel.tier,
      perRequestUSD: result.data.selected.perRequestUSD,
      perMonthUSD: result.data.selected.perMonthUSD,
      uncachedPerMonthUSD: result.data.selected.uncachedPerMonthUSD,
      savingsVsUncachedPct: result.data.selected.savingsVsUncachedPct,
      cacheHitRatePct: result.data.modifiers.cacheHitRatePct,
      batchMultiplier: result.data.modifiers.batchMultiplier,
      cheapestModel: result.data.cheapestModel,
      cheapestMonthlyUSD: result.data.cheapestMonthlyUSD,
      cliffStatus: result.data.cliff.status,
      cliffPremiumPerMonthUSD: result.data.cliff.premiumPerMonthUSD,
    });
  },
};
