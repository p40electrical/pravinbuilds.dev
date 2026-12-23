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
  type CalculatorInput,
  CONTEXT_WINDOW_TOKENS,
  calculateMistral5Plan,
  GPU_OPTIONS,
  MAX_GPU_HOURLY_RATE,
  MAX_REQUESTS_PER_DAY,
  MAX_REVENUE_USD,
  MODEL_IDS,
} from "./logic.ts";

const MAX_INPUT_BYTES = 16_384;
const GPU_IDS = GPU_OPTIONS.map((option) => option.id);

function readRevenue(
  input: Record<string, unknown>,
): { ok: true; value: number } | ReturnType<typeof fail> {
  const raw = input.revenueUsd;
  if (raw === undefined || raw === null) return { ok: true, value: 1_500_000_000 };
  if (typeof raw !== "number" || !Number.isFinite(raw)) {
    return fail('"revenueUsd" must be a number.', { field: "revenueUsd" });
  }
  if (raw < 0 || raw > MAX_REVENUE_USD) {
    return fail('"revenueUsd" must be between 0 and 1000000000000000.', { field: "revenueUsd" });
  }
  return { ok: true, value: raw };
}

export const toolDefinition: McpToolDefinition = {
  name: "mistral_5_gpu_cost_license_calculator",
  slug: "mistral-5-gpu-cost-license-calculator",
  description:
    "Size Mistral 5 Nano or Flash self-hosting on H100, H200, or B200 GPUs, generate the Mistral vLLM serve command, estimate 1M-context API vs self-host monthly cost, and check the modified MIT $1B revenue and Model-as-a-Service license triggers.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      model: {
        type: "string",
        enum: [...MODEL_IDS],
        default: "flash",
        description: "Model to deploy: nano (95.2B total / 6.7B active) or flash (422.1B / 24.1B).",
      },
      gpu: {
        type: "string",
        enum: GPU_IDS,
        default: "flash-4xh200",
        description: `GPU configuration ID. Options: ${GPU_IDS.join(", ")}.`,
      },
      maxModelLen: {
        type: "integer",
        minimum: 1_024,
        maximum: CONTEXT_WINDOW_TOKENS,
        default: CONTEXT_WINDOW_TOKENS,
        description: "vLLM --max-model-len value, from 1024 up to 1048576.",
      },
      requestsPerDay: {
        type: "integer",
        minimum: 1,
        maximum: MAX_REQUESTS_PER_DAY,
        default: 500,
        description: "API requests per day for the cost comparison.",
      },
      inputTokens: {
        type: "integer",
        minimum: 1,
        maximum: CONTEXT_WINDOW_TOKENS,
        default: 1_000_000,
        description: "Input tokens per request. Input plus output must stay within 1048576.",
      },
      outputTokens: {
        type: "integer",
        minimum: 0,
        maximum: 262_144,
        default: 4_096,
        description: "Output tokens per request, up to the 256K max output.",
      },
      cachedInputSharePct: {
        type: "number",
        minimum: 0,
        maximum: 100,
        default: 50,
        description: "Percent of input tokens billed at the cached input rate.",
      },
      gpuHourlyRate: {
        type: "number",
        minimum: 0,
        maximum: MAX_GPU_HOURLY_RATE,
        default: 2.5,
        description: "Rented price per GPU-hour used for the self-host comparison.",
      },
      revenueUsd: {
        type: "number",
        minimum: 0,
        maximum: MAX_REVENUE_USD,
        default: 1_500_000_000,
        description:
          "Aggregate trailing 12-month revenue of the company and its affiliates, in USD.",
      },
      operatesMaas: {
        type: "boolean",
        default: false,
        description:
          "True when third parties get model access with control over inputs, parameters, or training data.",
      },
      evaluationOnly: {
        type: "boolean",
        default: false,
        description:
          "True for temporary internal testing, evaluation, or benchmarking with no third-party access.",
      },
    },
    additionalProperties: false,
  },
  annotations: {
    title: "Mistral 5 GPU Sizing & API Cost Calculator",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    let serialized = "";
    try {
      serialized = JSON.stringify(input ?? null);
    } catch {
      serialized = "";
    }
    const tooLarge = checkInputBytes(serialized, MAX_INPUT_BYTES, "arguments");
    if (tooLarge) return tooLarge;

    const args = readArguments(input);
    if (!args.ok) return args;

    const model = readEnum(args.args, "model", MODEL_IDS, "flash");
    if (!model.ok) return model;

    const gpu = readEnum(args.args, "gpu", GPU_IDS, "flash-4xh200");
    if (!gpu.ok) return gpu;

    const maxModelLen = readInteger(args.args, "maxModelLen", {
      defaultValue: CONTEXT_WINDOW_TOKENS,
      min: 1_024,
      max: CONTEXT_WINDOW_TOKENS,
    });
    if (!maxModelLen.ok) return maxModelLen;

    const requestsPerDay = readInteger(args.args, "requestsPerDay", {
      defaultValue: 500,
      min: 1,
      max: MAX_REQUESTS_PER_DAY,
    });
    if (!requestsPerDay.ok) return requestsPerDay;

    const inputTokens = readInteger(args.args, "inputTokens", {
      defaultValue: 1_000_000,
      min: 1,
      max: CONTEXT_WINDOW_TOKENS,
    });
    if (!inputTokens.ok) return inputTokens;

    const outputTokens = readInteger(args.args, "outputTokens", {
      defaultValue: 4_096,
      min: 0,
      max: 262_144,
    });
    if (!outputTokens.ok) return outputTokens;

    const cachedInputSharePct = args.args.cachedInputSharePct;
    if (
      cachedInputSharePct !== undefined &&
      (typeof cachedInputSharePct !== "number" ||
        !Number.isFinite(cachedInputSharePct) ||
        cachedInputSharePct < 0 ||
        cachedInputSharePct > 100)
    ) {
      return fail('"cachedInputSharePct" must be a number between 0 and 100.', {
        field: "cachedInputSharePct",
      });
    }

    const gpuHourlyRate = args.args.gpuHourlyRate;
    if (
      gpuHourlyRate !== undefined &&
      (typeof gpuHourlyRate !== "number" ||
        !Number.isFinite(gpuHourlyRate) ||
        gpuHourlyRate < 0 ||
        gpuHourlyRate > MAX_GPU_HOURLY_RATE)
    ) {
      return fail('"gpuHourlyRate" must be a number between 0 and 1000.', {
        field: "gpuHourlyRate",
      });
    }

    const revenue = readRevenue(args.args);
    if (!revenue.ok) return revenue;

    const operatesMaas = readBoolean(args.args, "operatesMaas", false);
    if (!operatesMaas.ok) return operatesMaas;

    const evaluationOnly = readBoolean(args.args, "evaluationOnly", false);
    if (!evaluationOnly.ok) return evaluationOnly;

    const planInput: CalculatorInput = {
      model: model.value,
      gpu: gpu.value,
      maxModelLen: maxModelLen.value,
      requestsPerDay: requestsPerDay.value,
      inputTokens: inputTokens.value,
      outputTokens: outputTokens.value,
      cachedInputSharePct: (cachedInputSharePct as number | undefined) ?? 50,
      gpuHourlyRate: (gpuHourlyRate as number | undefined) ?? 2.5,
      revenueUsd: revenue.value,
      operatesMaas: operatesMaas.value,
      evaluationOnly: evaluationOnly.value,
    };

    const result = calculateMistral5Plan(planInput);
    if (!result.ok) return fail(result.error, { field: result.field });

    const { deployment, api, license, reportText } = result.data;
    return ok(
      { deployment, api, license, reportText },
      {
        model: deployment.model.id,
        gpuCount: deployment.gpu.count,
        fits: deployment.fits,
        monthlyApiUsd: Number(api.monthlyUsd.toFixed(2)),
        licenseStatus: license.status,
      },
    );
  },
};
