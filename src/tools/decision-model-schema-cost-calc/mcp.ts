import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import {
  checkInputBytes,
  fail,
  ok,
  readArguments,
  readEnum,
  readInteger,
  readString,
} from "../../lib/mcp-contract.ts";
import {
  analyzeDecisionSpec,
  DECISION_MODELS,
  DEFAULT_CALLS_PER_DAY,
  DEFAULT_ENDPOINT,
  DEFAULT_MODEL_ID,
  DEFAULT_OUTPUT_TOKENS,
  type EndpointKind,
} from "./logic.ts";

const MAX_INPUT_BYTES = 131_072;
const MODEL_IDS = DECISION_MODELS.map((model) => model.id);

export const toolDefinition: McpToolDefinition<string> = {
  name: "decision_model_schema_cost_calc",
  slug: "decision-model-schema-cost-calc",
  description:
    "Validate a decision model JSON spec (noul, choice, score questions), build a Gemini Decisions or OpenRouter request body and draft 2020-12 answer schema, and estimate per-call and monthly cost against a standard LLM baseline.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      spec: {
        type: "string",
        description:
          'JSON object with a shared "state" (or "input") string and a "questions" map of noul, choice, and score questions.',
      },
      modelId: {
        type: "string",
        enum: MODEL_IDS,
        default: DEFAULT_MODEL_ID,
        description: "Decision model preset used for request shape and cost estimate.",
      },
      endpoint: {
        type: "string",
        enum: ["gemini", "openrouter"],
        default: DEFAULT_ENDPOINT,
        description: "Request schema: Gemini Decisions API (input) or OpenRouter (state).",
      },
      callsPerDay: {
        type: "integer",
        minimum: 0,
        maximum: 1_000_000_000,
        default: DEFAULT_CALLS_PER_DAY,
        description: "Calls per day used for day and 30-day month cost estimates.",
      },
      outputTokensPerCall: {
        type: "integer",
        minimum: 0,
        maximum: 1_000_000,
        default: DEFAULT_OUTPUT_TOKENS,
        description: "Output tokens per call billed only for the standard LLM comparison rows.",
      },
      measuredInputTokens: {
        type: "integer",
        minimum: 1,
        maximum: 10_000_000,
        description: "Measured input tokens per call; replaces the bytes / 4 heuristic when set.",
      },
    },
    required: ["spec"],
    additionalProperties: false,
  },
  annotations: {
    title: "Decision Model Schema & Cost Calculator",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const args = readArguments(input);
    if (!args.ok) return args;

    const spec = readString(args.args, "spec", { required: true });
    if (!spec.ok) return spec;

    const tooLarge = checkInputBytes(spec.value, MAX_INPUT_BYTES, "spec");
    if (tooLarge) return tooLarge;

    const modelId = readEnum(args.args, "modelId", MODEL_IDS, DEFAULT_MODEL_ID);
    if (!modelId.ok) return modelId;

    const endpoint = readEnum<EndpointKind>(
      args.args,
      "endpoint",
      ["gemini", "openrouter"],
      DEFAULT_ENDPOINT,
    );
    if (!endpoint.ok) return endpoint;

    const callsPerDay = readInteger(args.args, "callsPerDay", {
      defaultValue: DEFAULT_CALLS_PER_DAY,
      min: 0,
      max: 1_000_000_000,
    });
    if (!callsPerDay.ok) return callsPerDay;

    const outputTokensPerCall = readInteger(args.args, "outputTokensPerCall", {
      defaultValue: DEFAULT_OUTPUT_TOKENS,
      min: 0,
      max: 1_000_000,
    });
    if (!outputTokensPerCall.ok) return outputTokensPerCall;

    const measured = readInteger(args.args, "measuredInputTokens", {
      defaultValue: 0,
      min: 0,
      max: 10_000_000,
    });
    if (!measured.ok) return measured;

    const result = analyzeDecisionSpec(spec.value, {
      modelId: modelId.value,
      endpoint: endpoint.value,
      callsPerDay: callsPerDay.value,
      outputTokensPerCall: outputTokensPerCall.value,
      measuredInputTokens: measured.value > 0 ? measured.value : null,
    });
    if (!result.ok) {
      return fail(result.error, { line: result.line, column: result.column, field: "spec" });
    }

    const payload = {
      request: result.request,
      answerSchema: result.answerSchema,
      costs: {
        modelId: result.costs.model.id,
        inputTokensPerCall: result.costs.inputTokensPerCall,
        costPerCallUSD: result.costs.costPerCallUSD,
        costPerMonthUSD: result.costs.costPerMonthUSD,
        baselinePerCallUSD: result.costs.baselinePerCallUSD,
        baselinePerMonthUSD: result.costs.baselinePerMonthUSD,
        savingsPct: result.costs.savingsPct,
        rows: result.costs.rows,
      },
      warnings: result.warnings,
    };

    return ok(JSON.stringify(payload, null, 2), {
      questionCount: result.stats.questionCount,
      inputTokensPerCall: result.stats.inputTokensPerCall,
      costPerCallUSD: result.costs.costPerCallUSD,
      costPerMonthUSD: result.costs.costPerMonthUSD,
    });
  },
};
