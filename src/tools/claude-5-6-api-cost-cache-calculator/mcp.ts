import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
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
  type CacheMode,
  calculateClaudeCost,
  DEFAULT_INPUT,
  INFERENCE_GEOS,
  type InferenceGeo,
  MAX_GAP_SECONDS,
  MAX_HISTORY_GROWTH_TOKENS,
  MAX_OUTPUT_TOKENS_PER_TURN,
  MAX_PREFIX_TOKENS,
  MAX_TASK_RUNS_PER_MONTH,
  MAX_TURNS_PER_RUN,
  MIN_TURNS_PER_RUN,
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
): { ok: true; value: number } | { ok: false; error: string; field: string } {
  const raw = args[key];
  if (raw === undefined || raw === null) return { ok: true, value: defaultValue };
  if (typeof raw !== "number" || !Number.isFinite(raw)) {
    return { ok: false, error: `"${key}" must be a finite number.`, field: key };
  }
  if (raw < min || raw > max) {
    return { ok: false, error: `"${key}" must be between ${min} and ${max}.`, field: key };
  }
  return { ok: true, value: raw };
}

export const toolDefinition: McpToolDefinition<string> = {
  name: "claude_5_6_api_cost_cache_calculator",
  slug: "claude-5-6-api-cost-cache-calculator",
  description:
    "Calculate Claude 5.6 agent-loop API spend across Opus 5.6, Sonnet 5.6, Fable 5.2, and Haiku 5.5 with turn-by-turn 5m vs 1h prompt-cache simulation, break-even request counts, 50% Batch and 1.1x US residency stacking, and Haiku 5.5's 5x price cliff above 100,000 prompt tokens.",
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
          "Claude model to price: opus-5-6 ($4/$20), sonnet-5-6 ($2/$10), fable-5-2 ($8/$40), or haiku-5-5 ($0.10/$0.50, 5x above 100k prompt tokens).",
      },
      prefixTokens: {
        type: "integer",
        minimum: 0,
        maximum: MAX_PREFIX_TOKENS,
        default: DEFAULT_INPUT.prefixTokens,
        description: "Cacheable static prefix tokens per request (system prompt + tool schemas).",
      },
      turnsPerRun: {
        type: "integer",
        minimum: MIN_TURNS_PER_RUN,
        maximum: MAX_TURNS_PER_RUN,
        default: DEFAULT_INPUT.turnsPerRun,
        description: "Number of requests in one agent-loop run.",
      },
      historyGrowthTokensPerTurn: {
        type: "integer",
        minimum: 0,
        maximum: MAX_HISTORY_GROWTH_TOKENS,
        default: DEFAULT_INPUT.historyGrowthTokensPerTurn,
        description: "New transcript tokens added between consecutive turns.",
      },
      outputTokensPerTurn: {
        type: "integer",
        minimum: 0,
        maximum: MAX_OUTPUT_TOKENS_PER_TURN,
        default: DEFAULT_INPUT.outputTokensPerTurn,
        description: "Output tokens generated per turn.",
      },
      taskRunsPerMonth: {
        type: "integer",
        minimum: 0,
        maximum: MAX_TASK_RUNS_PER_MONTH,
        default: DEFAULT_INPUT.taskRunsPerMonth,
        description: "Agent-loop runs per month.",
      },
      gapBetweenTurnsSec: {
        type: "number",
        minimum: 0,
        maximum: MAX_GAP_SECONDS,
        default: DEFAULT_INPUT.gapBetweenTurnsSec,
        description:
          "Wall-clock gap in seconds between successive requests in a run. 300s matches the 5m cache TTL; 3600s matches the 1h TTL.",
      },
      cacheMode: {
        type: "string",
        enum: [...CACHE_MODES],
        default: DEFAULT_INPUT.cacheMode,
        description:
          "Prompt-cache strategy: auto (cheapest of off/5m/1h for this workload), off, 5m, or 1h.",
      },
      batch: {
        type: "boolean",
        default: DEFAULT_INPUT.batch,
        description: "Apply the 50% Batch API discount to input, output, and cache token rates.",
      },
      inferenceGeo: {
        type: "string",
        enum: [...INFERENCE_GEOS],
        default: DEFAULT_INPUT.inferenceGeo,
        description: "global (1.0x) or us (1.1x US-only inference residency multiplier).",
      },
    },
    required: [],
    additionalProperties: false,
  },
  annotations: {
    title: "Claude 5.6 API Cost & Cache Calculator",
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

    const prefixTokens = readInteger(args.args, "prefixTokens", {
      defaultValue: DEFAULT_INPUT.prefixTokens,
      min: 0,
      max: MAX_PREFIX_TOKENS,
    });
    if (!prefixTokens.ok) return prefixTokens;

    const turnsPerRun = readInteger(args.args, "turnsPerRun", {
      defaultValue: DEFAULT_INPUT.turnsPerRun,
      min: MIN_TURNS_PER_RUN,
      max: MAX_TURNS_PER_RUN,
    });
    if (!turnsPerRun.ok) return turnsPerRun;

    const historyGrowthTokensPerTurn = readInteger(args.args, "historyGrowthTokensPerTurn", {
      defaultValue: DEFAULT_INPUT.historyGrowthTokensPerTurn,
      min: 0,
      max: MAX_HISTORY_GROWTH_TOKENS,
    });
    if (!historyGrowthTokensPerTurn.ok) return historyGrowthTokensPerTurn;

    const outputTokensPerTurn = readInteger(args.args, "outputTokensPerTurn", {
      defaultValue: DEFAULT_INPUT.outputTokensPerTurn,
      min: 0,
      max: MAX_OUTPUT_TOKENS_PER_TURN,
    });
    if (!outputTokensPerTurn.ok) return outputTokensPerTurn;

    const taskRunsPerMonth = readInteger(args.args, "taskRunsPerMonth", {
      defaultValue: DEFAULT_INPUT.taskRunsPerMonth,
      min: 0,
      max: MAX_TASK_RUNS_PER_MONTH,
    });
    if (!taskRunsPerMonth.ok) return taskRunsPerMonth;

    const gapBetweenTurnsSec = readFiniteNumber(
      args.args,
      "gapBetweenTurnsSec",
      DEFAULT_INPUT.gapBetweenTurnsSec,
      0,
      MAX_GAP_SECONDS,
    );
    if (!gapBetweenTurnsSec.ok) {
      return fail(gapBetweenTurnsSec.error, { field: gapBetweenTurnsSec.field });
    }

    const cacheMode = readEnum<CacheMode>(
      args.args,
      "cacheMode",
      CACHE_MODES,
      DEFAULT_INPUT.cacheMode,
    );
    if (!cacheMode.ok) return cacheMode;

    const batch = readBoolean(args.args, "batch", DEFAULT_INPUT.batch);
    if (!batch.ok) return batch;

    const inferenceGeo = readEnum<InferenceGeo>(
      args.args,
      "inferenceGeo",
      INFERENCE_GEOS,
      DEFAULT_INPUT.inferenceGeo,
    );
    if (!inferenceGeo.ok) return inferenceGeo;

    const result = calculateClaudeCost({
      model: model.value,
      prefixTokens: prefixTokens.value,
      turnsPerRun: turnsPerRun.value,
      historyGrowthTokensPerTurn: historyGrowthTokensPerTurn.value,
      outputTokensPerTurn: outputTokensPerTurn.value,
      taskRunsPerMonth: taskRunsPerMonth.value,
      gapBetweenTurnsSec: gapBetweenTurnsSec.value,
      cacheMode: cacheMode.value,
      batch: batch.value,
      inferenceGeo: inferenceGeo.value,
    });

    if (!result.ok) {
      return fail(result.error, {
        field: result.field,
        line: result.line,
        column: result.column,
      });
    }

    return ok(result.data.jsonText, {
      resolvedCacheMode: result.data.resolvedCacheMode,
      perRunUSD: result.data.selected.perRunUSD,
      perMonthUSD: result.data.selected.perMonthUSD,
      savingsVsUncachedPerMonthUSD: result.data.selectedSavingsVsOffPerMonthUSD,
      savingsVsUncachedPct: result.data.selectedSavingsVsOffPct,
      cheapestModel: result.data.cheapestModel,
      cliffStatus: result.data.cliff.status,
      cliffPremiumPerMonthUSD: result.data.cliff.premiumPerMonthUSD,
      batchMultiplier: result.data.modifiers.batchMultiplier,
      geoMultiplier: result.data.modifiers.geoMultiplier,
    });
  },
};
