/**
 * Pure planning math for Mistral 5 Nano and Flash self-hosting, 1M-context API
 * billing, and the Mistral 5 Ecosystem Open-Weight License checks.
 * No React, DOM, or network imports.
 */

export const CONTEXT_WINDOW_TOKENS = 1_048_576;
export const MAX_OUTPUT_TOKENS = 262_144;
export const MIN_MODEL_LEN = 1_024;
export const MAX_REQUESTS_PER_DAY = 10_000_000;
export const MAX_REVENUE_USD = 1_000_000_000_000_000;
export const MAX_GPU_HOURLY_RATE = 1_000;
export const DAYS_PER_MONTH = 30;
export const RUNTIME_RESERVE_RATIO = 0.1;
export const COMMERCIAL_REVENUE_THRESHOLD_USD = 1_000_000_000;

export type ModelId = "nano" | "flash";
export type GpuId = "h100" | "h200" | "b200";

export const MODEL_IDS: readonly ModelId[] = ["nano", "flash"];

export interface ModelSpec {
  id: ModelId;
  label: string;
  hfRepo: string;
  totalParamsB: number;
  activeParamsB: number;
  checkpointGiB: number;
  quantization: string;
  contextWindowTokens: number;
  maxOutputTokens: number;
  inputUsdPerM: number;
  cachedInputUsdPerM: number;
  outputUsdPerM: number;
}

export const MODELS: Record<ModelId, ModelSpec> = {
  nano: {
    id: "nano",
    label: "Mistral 5 Nano",
    hfRepo: "mistralai/NemoChonk-Nano-95B-A7B-Preview",
    totalParamsB: 95.2,
    activeParamsB: 6.7,
    checkpointGiB: 58,
    quantization: "MXFP8 trunk + MXFP4 routed experts",
    contextWindowTokens: CONTEXT_WINDOW_TOKENS,
    maxOutputTokens: MAX_OUTPUT_TOKENS,
    inputUsdPerM: 0.105,
    cachedInputUsdPerM: 0.0125,
    outputUsdPerM: 0.3,
  },
  flash: {
    id: "flash",
    label: "Mistral 5 Flash",
    hfRepo: "mistralai/NemoChonk-Flash-422B-A24B-Preview",
    totalParamsB: 422.1,
    activeParamsB: 24.1,
    checkpointGiB: 241,
    quantization: "BF16 trunk + MXFP4 routed experts",
    contextWindowTokens: CONTEXT_WINDOW_TOKENS,
    maxOutputTokens: MAX_OUTPUT_TOKENS,
    inputUsdPerM: 0.21,
    cachedInputUsdPerM: 0.025,
    outputUsdPerM: 0.6,
  },
};

export interface GpuOption {
  id: string;
  model: ModelId;
  gpu: GpuId;
  gpuLabel: string;
  count: number;
  vramPerGpuGiB: number;
  role: string;
  note: string;
}

export const GPU_OPTIONS: readonly GpuOption[] = [
  {
    id: "nano-1xh100",
    model: "nano",
    gpu: "h100",
    gpuLabel: "H100 80 GB",
    count: 1,
    vramPerGpuGiB: 80,
    role: "Minimum",
    note: "Single Hopper GPU with precompiled Mistral vLLM binaries; tight KV headroom after ~58 GiB of weights.",
  },
  {
    id: "nano-1xh200",
    model: "nano",
    gpu: "h200",
    gpuLabel: "H200 141 GB",
    count: 1,
    vramPerGpuGiB: 141,
    role: "Recommended",
    note: "Same TP=1 layout with more memory for KV cache and concurrent 1M-context requests.",
  },
  {
    id: "nano-1xb200",
    model: "nano",
    gpu: "b200",
    gpuLabel: "B200 180 GB",
    count: 1,
    vramPerGpuGiB: 180,
    role: "Blackwell",
    note: "Single Blackwell GPU. Build Mistral's vLLM fork from source for SM100 sparse-MQA kernels.",
  },
  {
    id: "flash-8xh100",
    model: "flash",
    gpu: "h100",
    gpuLabel: "H100 80 GB",
    count: 8,
    vramPerGpuGiB: 80,
    role: "Hopper TP=8",
    note: "Shards ~241 GiB of weights across 8x H100 (TP=8). Lower --max-model-len to protect KV concurrency.",
  },
  {
    id: "flash-4xh200",
    model: "flash",
    gpu: "h200",
    gpuLabel: "H200 141 GB",
    count: 4,
    vramPerGpuGiB: 141,
    role: "Hopper TP=4",
    note: "4x H200 in TP=4. More per-GPU memory than H100, so KV cache headroom is larger.",
  },
  {
    id: "flash-2xb200",
    model: "flash",
    gpu: "b200",
    gpuLabel: "B200 180 GB",
    count: 2,
    vramPerGpuGiB: 180,
    role: "Blackwell minimum",
    note: "Mistral lists 2x B200 as the minimum for Flash (TP=2). 4x B200 is the recommended Blackwell layout.",
  },
  {
    id: "flash-4xb200",
    model: "flash",
    gpu: "b200",
    gpuLabel: "B200 180 GB",
    count: 4,
    vramPerGpuGiB: 180,
    role: "Blackwell recommended",
    note: "4x B200 (TP=4) is Mistral's recommended Blackwell configuration for Flash.",
  },
];

export function gpuOptionsForModel(model: ModelId): GpuOption[] {
  return GPU_OPTIONS.filter((option) => option.model === model);
}

export function getGpuOption(id: string): GpuOption | undefined {
  return GPU_OPTIONS.find((option) => option.id === id);
}

export function formatUsd(value: number): string {
  if (!Number.isFinite(value)) return "$0.00";
  const abs = Math.abs(value);
  if (abs === 0) return "$0.00";
  if (abs < 0.01) return `$${value.toFixed(6)}`;
  if (abs < 1) return `$${value.toFixed(4)}`;
  if (abs < 1000) return `$${value.toFixed(2)}`;
  return `$${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatUsdCompact(value: number): string {
  if (!Number.isFinite(value)) return "$0";
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return `$${(value / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `$${(value / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `$${(value / 1_000).toFixed(1)}K`;
  return formatUsd(value);
}

export function formatNumber(value: number, digits = 1): string {
  return value.toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export interface DeploymentResult {
  model: ModelSpec;
  gpu: GpuOption;
  tensorParallel: number;
  totalVramGiB: number;
  weightsGiB: number;
  weightsPerGpuGiB: number;
  runtimeReserveGiB: number;
  kvHeadroomGiB: number;
  kvHeadroomRatio: number;
  fits: boolean;
  maxModelLen: number;
  selfHostMonthlyUsd: number;
  serveCommand: string;
  warnings: string[];
}

function buildServeCommand(model: ModelSpec, tensorParallel: number, maxModelLen: number): string {
  const lines = [
    `vllm serve ${model.hfRepo} \\`,
    "  --tokenizer-mode mistral \\",
    "  --config-format mistral \\",
    "  --load-format mistral \\",
    `  --speculative-config '{"method": "mtp", "num_speculative_tokens": 3}' \\`,
    "  --reasoning-parser mistral \\",
    "  --tool-call-parser mistral \\",
    "  --enable-auto-tool-choice \\",
    `  --max-model-len ${maxModelLen}${tensorParallel > 1 ? " \\" : ""}`,
  ];
  if (tensorParallel > 1) {
    lines.push(`  --tensor-parallel-size ${tensorParallel}`);
  }
  return lines.join("\n");
}

export function computeDeployment(
  modelId: ModelId,
  gpuOption: GpuOption,
  maxModelLen: number,
  gpuHourlyRate: number,
): DeploymentResult {
  const model = MODELS[modelId];
  const totalVramGiB = gpuOption.count * gpuOption.vramPerGpuGiB;
  const weightsGiB = model.checkpointGiB;
  const weightsPerGpuGiB = weightsGiB / gpuOption.count;
  const runtimeReserveGiB = totalVramGiB * RUNTIME_RESERVE_RATIO;
  const kvHeadroomGiB = totalVramGiB - weightsGiB - runtimeReserveGiB;
  const fits = kvHeadroomGiB > 0;
  const kvHeadroomRatio = totalVramGiB > 0 ? kvHeadroomGiB / totalVramGiB : 0;
  const selfHostMonthlyUsd = gpuOption.count * DAYS_PER_MONTH * 24 * gpuHourlyRate;

  const warnings: string[] = [];
  if (!fits) {
    warnings.push(
      `${gpuOption.count}x ${gpuOption.gpuLabel} cannot hold the ~${weightsGiB} GiB checkpoint plus a 10% runtime reserve. Add GPUs or use a larger-memory configuration.`,
    );
  } else if (kvHeadroomRatio < 0.2) {
    warnings.push(
      `KV cache headroom is ${formatNumber(kvHeadroomRatio * 100)}% of total VRAM. Lower --max-model-len below ${maxModelLen.toLocaleString("en-US")} to match your real prompt distribution and protect concurrency.`,
    );
  }
  if (gpuOption.gpu === "b200") {
    warnings.push(
      "On Blackwell (SM100/SM103), build Mistral's vLLM fork from source to unlock FlashMLA sparse-MQA and FlashInfer CuTe-DSL W4A8 MoE kernels.",
    );
  }
  if (gpuOption.id === "flash-2xb200") {
    warnings.push(
      "2x B200 is the minimum for Mistral 5 Flash; Mistral recommends 4x B200 (TP=4) for production load.",
    );
  }
  if (modelId === "flash" && gpuOption.gpu !== "b200" && totalVramGiB < weightsGiB) {
    warnings.push("The checkpoint does not fit in total VRAM.");
  }

  return {
    model,
    gpu: gpuOption,
    tensorParallel: gpuOption.count,
    totalVramGiB,
    weightsGiB,
    weightsPerGpuGiB,
    runtimeReserveGiB,
    kvHeadroomGiB,
    kvHeadroomRatio,
    fits,
    maxModelLen,
    selfHostMonthlyUsd,
    serveCommand: buildServeCommand(model, gpuOption.count, maxModelLen),
    warnings,
  };
}

export interface ApiCostParams {
  requestsPerDay: number;
  inputTokens: number;
  outputTokens: number;
  cachedInputSharePct: number;
  gpuHourlyRate: number;
}

export interface ApiCostResult {
  requestsPerDay: number;
  requestsPerMonth: number;
  inputTokens: number;
  outputTokens: number;
  cachedInputSharePct: number;
  uncachedInputCostUsd: number;
  cachedInputCostUsd: number;
  outputCostUsd: number;
  perRequestUsd: number;
  dailyUsd: number;
  monthlyUsd: number;
  annualUsd: number;
  blendedInputPerMUsd: number;
  cacheSavingsPerRequestUsd: number;
  cacheSavingsMonthlyUsd: number;
  selfHostMonthlyUsd: number;
  monthlyCheaper: "api" | "self-host" | "tie";
  monthlyDifferenceUsd: number;
  breakEvenRequestsPerDay: number | null;
}

export function computeApiCost(
  model: ModelSpec,
  params: ApiCostParams,
  selfHostMonthlyUsd: number,
): ApiCostResult {
  const uncachedShare = 1 - params.cachedInputSharePct / 100;
  const uncachedInputTokens = params.inputTokens * uncachedShare;
  const cachedInputTokens = params.inputTokens * (params.cachedInputSharePct / 100);

  const uncachedInputCostUsd = (uncachedInputTokens / 1_000_000) * model.inputUsdPerM;
  const cachedInputCostUsd = (cachedInputTokens / 1_000_000) * model.cachedInputUsdPerM;
  const outputCostUsd = (params.outputTokens / 1_000_000) * model.outputUsdPerM;
  const perRequestUsd = uncachedInputCostUsd + cachedInputCostUsd + outputCostUsd;

  const requestsPerMonth = params.requestsPerDay * DAYS_PER_MONTH;
  const dailyUsd = perRequestUsd * params.requestsPerDay;
  const monthlyUsd = dailyUsd * DAYS_PER_MONTH;
  const annualUsd = monthlyUsd * 12;

  const blendedInputPerMUsd =
    params.inputTokens > 0
      ? ((uncachedInputCostUsd + cachedInputCostUsd) / params.inputTokens) * 1_000_000
      : 0;

  const cacheSavingsPerRequestUsd =
    cachedInputTokens > 0
      ? (cachedInputTokens / 1_000_000) * (model.inputUsdPerM - model.cachedInputUsdPerM)
      : 0;
  const cacheSavingsMonthlyUsd = cacheSavingsPerRequestUsd * requestsPerMonth;

  let monthlyCheaper: "api" | "self-host" | "tie" = "tie";
  if (Math.abs(monthlyUsd - selfHostMonthlyUsd) > 0.005) {
    monthlyCheaper = monthlyUsd < selfHostMonthlyUsd ? "api" : "self-host";
  }
  const monthlyDifferenceUsd = Math.abs(monthlyUsd - selfHostMonthlyUsd);

  const breakEvenRequestsPerDay =
    perRequestUsd > 0 && selfHostMonthlyUsd > 0
      ? selfHostMonthlyUsd / DAYS_PER_MONTH / perRequestUsd
      : null;

  return {
    requestsPerDay: params.requestsPerDay,
    requestsPerMonth,
    inputTokens: params.inputTokens,
    outputTokens: params.outputTokens,
    cachedInputSharePct: params.cachedInputSharePct,
    uncachedInputCostUsd,
    cachedInputCostUsd,
    outputCostUsd,
    perRequestUsd,
    dailyUsd,
    monthlyUsd,
    annualUsd,
    blendedInputPerMUsd,
    cacheSavingsPerRequestUsd,
    cacheSavingsMonthlyUsd,
    selfHostMonthlyUsd,
    monthlyCheaper,
    monthlyDifferenceUsd,
    breakEvenRequestsPerDay,
  };
}

export type LicenseStatus = "open-license-ok" | "evaluation-exempt" | "commercial-license-required";

export interface LicenseResult {
  status: LicenseStatus;
  label: string;
  reasons: string[];
  notes: string[];
}

export interface LicenseInput {
  revenueUsd: number;
  operatesMaas: boolean;
  evaluationOnly: boolean;
}

export function evaluateLicense(input: LicenseInput): LicenseResult {
  const notes = [
    "Not legal advice. Read Section 2 and Section 3 of the Mistral 5 Ecosystem Open-Weight License and ask counsel before production.",
    "End-user products with model capabilities solely embedded inside specific features or harnesses are excluded from the Model-as-a-Service definition. A general chat box with user-supplied instructions is a grey area.",
  ];

  if (input.evaluationOnly) {
    return {
      status: "evaluation-exempt",
      label: "Evaluation exemption (Section 3)",
      reasons: [
        "Temporary internal use solely to test, evaluate, or benchmark the model is exempt while it is not made available to third parties.",
      ],
      notes: [
        "Keep the deployment internal and time-boxed. Any production use, or any access by third parties, ends this exemption.",
        ...notes,
      ],
    };
  }

  const reasons: string[] = [];
  if (input.operatesMaas) {
    reasons.push(
      "You operate a Model-as-a-Service business: third parties get access to the model for inference or post-training with meaningful control over inputs, parameters, or training data.",
    );
  }
  if (input.revenueUsd > COMMERCIAL_REVENUE_THRESHOLD_USD) {
    reasons.push(
      `Aggregate revenue of you and your affiliates (${formatUsdCompact(input.revenueUsd)}) exceeds the $1 billion threshold over any consecutive 12 months.`,
    );
  }

  if (reasons.length > 0) {
    return {
      status: "commercial-license-required",
      label: "Commercial license required",
      reasons,
      notes: [
        "Enter a separate commercial license with Mistral before using the model or derivative works for any purpose. Temporary internal testing and benchmarking stays exempt under Section 3.",
        ...notes,
      ],
    };
  }

  return {
    status: "open-license-ok",
    label: "Allowed under the open-weight license",
    reasons: [
      "Aggregate revenue is at or below $1 billion over the trailing 12 months and you do not operate a Model-as-a-Service business.",
      "The clause triggers above $1 billion, so exactly $1 billion does not require a commercial license.",
    ],
    notes,
  };
}

export interface CalculatorInput {
  model: ModelId;
  gpu: string;
  maxModelLen?: number;
  requestsPerDay: number;
  inputTokens: number;
  outputTokens: number;
  cachedInputSharePct: number;
  gpuHourlyRate: number;
  revenueUsd: number;
  operatesMaas: boolean;
  evaluationOnly: boolean;
}

export interface CalculatorResult {
  deployment: DeploymentResult;
  api: ApiCostResult;
  license: LicenseResult;
  reportText: string;
}

export type CalculatorResponse =
  | { ok: true; data: CalculatorResult }
  | { ok: false; error: string; field?: string };

const CONFIG_LABELS: Record<GpuId, string> = {
  h100: "Hopper (H100 / H200)",
  h200: "Hopper (H100 / H200)",
  b200: "Blackwell (B200 / GB200 / B300 / GB300)",
};

function displayGpuName(gpu: GpuId): string {
  if (gpu === "b200") return "Blackwell";
  return "Hopper";
}

export function formatReport(result: CalculatorResult, input: CalculatorInput): string {
  const { deployment, api, license } = result;
  const { model } = deployment;
  const lines: string[] = [];

  lines.push("MISTRAL 5 GPU & API COST PLAN");
  lines.push("=============================");
  lines.push(
    `Model: ${model.label} (${model.totalParamsB}B total / ${model.activeParamsB}B active, checkpoint ~${model.checkpointGiB} GiB)`,
  );
  lines.push(`Checkpoint: ${model.quantization}`);
  lines.push(
    `Context window: ${model.contextWindowTokens.toLocaleString("en-US")} tokens, max output ${model.maxOutputTokens.toLocaleString("en-US")} tokens`,
  );
  lines.push("");

  lines.push("DEPLOYMENT SIZING");
  lines.push(
    `  GPUs: ${deployment.gpu.count}x ${deployment.gpu.gpuLabel} (TP=${deployment.tensorParallel}, ${deployment.gpu.role})`,
  );
  lines.push(`  Family: ${CONFIG_LABELS[deployment.gpu.gpu]}`);
  lines.push(`  Total VRAM: ${formatNumber(deployment.totalVramGiB)} GiB`);
  lines.push(
    `  Weights: ${formatNumber(deployment.weightsGiB)} GiB (${formatNumber(deployment.weightsPerGpuGiB)} GiB per GPU)`,
  );
  lines.push(
    `  Runtime reserve (${Math.round(RUNTIME_RESERVE_RATIO * 100)}% assumption): ${formatNumber(deployment.runtimeReserveGiB)} GiB`,
  );
  lines.push(
    `  KV cache headroom: ${formatNumber(deployment.kvHeadroomGiB)} GiB (${formatNumber(deployment.kvHeadroomRatio * 100)}% of total VRAM)`,
  );
  lines.push(
    `  Fit: ${deployment.fits ? "PASS — checkpoint and reserve fit in total VRAM" : "FAIL — not enough VRAM"}`,
  );
  lines.push(
    `  Self-host infra at ${formatUsd(input.gpuHourlyRate)}/GPU-hour: ${formatUsd(deployment.selfHostMonthlyUsd)}/month (${deployment.gpu.count} GPUs, 24x30 hours)`,
  );
  if (deployment.warnings.length > 0) {
    lines.push("  Warnings:");
    for (const warning of deployment.warnings) lines.push(`    - ${warning}`);
  }
  lines.push("");

  lines.push("VLLM SERVE COMMAND (Mistral-maintained fork)");
  for (const line of deployment.serveCommand.split("\n")) lines.push(`  ${line}`);
  lines.push("  Note: pass reasoning_effort explicitly (low, high, or max);");
  lines.push(
    "  Mistral's card defaults to high while the vLLM README defaults omitted values to low.",
  );
  lines.push("");

  lines.push("1M-CONTEXT API COST ESTIMATE (30-day month)");
  lines.push(
    `  Pricing (${model.label}): ${formatUsd(model.inputUsdPerM)}/M input, ${formatUsd(model.cachedInputUsdPerM)}/M cached input, ${formatUsd(model.outputUsdPerM)}/M output`,
  );
  lines.push(
    `  Workload: ${api.requestsPerDay.toLocaleString("en-US")} requests/day, ${api.inputTokens.toLocaleString("en-US")} input tokens, ${api.outputTokens.toLocaleString("en-US")} output tokens, ${formatNumber(api.cachedInputSharePct, 0)}% of input cached`,
  );
  lines.push(
    `  Per request: ${formatUsd(api.perRequestUsd)} (uncached input ${formatUsd(api.uncachedInputCostUsd)}, cached input ${formatUsd(api.cachedInputCostUsd)}, output ${formatUsd(api.outputCostUsd)})`,
  );
  lines.push(`  Daily: ${formatUsd(api.dailyUsd)}`);
  lines.push(
    `  Monthly (${api.requestsPerMonth.toLocaleString("en-US")} requests): ${formatUsd(api.monthlyUsd)}`,
  );
  lines.push(`  Annual: ${formatUsd(api.annualUsd)}`);
  lines.push(
    `  Blended input price: ${formatUsd(api.blendedInputPerMUsd)}/M tokens; cache saves ${formatUsd(api.cacheSavingsPerRequestUsd)}/request (${formatUsd(api.cacheSavingsMonthlyUsd)}/month)`,
  );
  lines.push(
    `  API vs self-host: ${
      api.monthlyCheaper === "api"
        ? `API is ${formatUsd(api.monthlyDifferenceUsd)}/month cheaper`
        : api.monthlyCheaper === "self-host"
          ? `Self-hosting is ${formatUsd(api.monthlyDifferenceUsd)}/month cheaper`
          : "API and self-host cost the same"
    }`,
  );
  if (api.breakEvenRequestsPerDay !== null) {
    lines.push(
      `  Break-even: self-hosting matches the API at ${Math.ceil(api.breakEvenRequestsPerDay).toLocaleString("en-US")} requests/day at this workload`,
    );
  }
  lines.push("");

  lines.push("LICENSE CHECK — Mistral 5 Ecosystem Open-Weight License (modified MIT)");
  lines.push(`  Verdict: ${license.label}`);
  lines.push(
    `  Inputs: trailing 12-month aggregate revenue ${formatUsdCompact(input.revenueUsd)}; Model-as-a-Service business ${input.operatesMaas ? "yes" : "no"}; evaluation-only use ${input.evaluationOnly ? "yes" : "no"}`,
  );
  for (const reason of license.reasons) lines.push(`  - ${reason}`);
  for (const note of license.notes) lines.push(`  Note: ${note}`);
  lines.push("");
  lines.push(
    "Estimates only. Verify cloud GPU prices, preview rates, and LICENSE.md before committing.",
  );
  lines.push(
    "Hardware and pricing figures follow Mistral's December 17-18, 2026 release material.",
  );

  return lines.join("\n");
}

export function calculateMistral5Plan(input: CalculatorInput): CalculatorResponse {
  if (!MODEL_IDS.includes(input.model)) {
    return {
      ok: false,
      error: `Unknown model "${String(input.model)}". Use nano or flash.`,
      field: "model",
    };
  }

  const gpuOption = getGpuOption(input.gpu);
  if (!gpuOption) {
    return { ok: false, error: `Unknown GPU configuration "${String(input.gpu)}".`, field: "gpu" };
  }
  if (gpuOption.model !== input.model) {
    return {
      ok: false,
      error: `${gpuOption.count}x ${gpuOption.gpuLabel} (${gpuOption.role}) is a ${MODELS[gpuOption.model].label} configuration. Pick a ${MODELS[input.model].label} GPU option.`,
      field: "gpu",
    };
  }

  const maxModelLen = input.maxModelLen ?? CONTEXT_WINDOW_TOKENS;
  if (
    !Number.isInteger(maxModelLen) ||
    maxModelLen < MIN_MODEL_LEN ||
    maxModelLen > CONTEXT_WINDOW_TOKENS
  ) {
    return {
      ok: false,
      error: `Max model length must be a whole number between ${MIN_MODEL_LEN.toLocaleString("en-US")} and ${CONTEXT_WINDOW_TOKENS.toLocaleString("en-US")} tokens.`,
      field: "maxModelLen",
    };
  }

  if (!Number.isInteger(input.requestsPerDay) || input.requestsPerDay < 1) {
    return {
      ok: false,
      error: "Requests per day must be a whole number of at least 1.",
      field: "requestsPerDay",
    };
  }
  if (input.requestsPerDay > MAX_REQUESTS_PER_DAY) {
    return {
      ok: false,
      error: `Requests per day cannot exceed ${MAX_REQUESTS_PER_DAY.toLocaleString("en-US")}.`,
      field: "requestsPerDay",
    };
  }

  if (!Number.isInteger(input.inputTokens) || input.inputTokens < 1) {
    return {
      ok: false,
      error: "Input tokens must be a whole number of at least 1.",
      field: "inputTokens",
    };
  }
  if (!Number.isInteger(input.outputTokens) || input.outputTokens < 0) {
    return {
      ok: false,
      error: "Output tokens must be a whole number of 0 or more.",
      field: "outputTokens",
    };
  }
  if (input.outputTokens > MAX_OUTPUT_TOKENS) {
    return {
      ok: false,
      error: `Output tokens cannot exceed ${MAX_OUTPUT_TOKENS.toLocaleString("en-US")} (the 256K max output).`,
      field: "outputTokens",
    };
  }
  if (input.inputTokens + input.outputTokens > CONTEXT_WINDOW_TOKENS) {
    return {
      ok: false,
      error: `Input plus output (${(input.inputTokens + input.outputTokens).toLocaleString("en-US")}) exceeds the 1M-token window of ${CONTEXT_WINDOW_TOKENS.toLocaleString("en-US")} tokens.`,
      field: "inputTokens",
    };
  }

  if (
    !Number.isFinite(input.cachedInputSharePct) ||
    input.cachedInputSharePct < 0 ||
    input.cachedInputSharePct > 100
  ) {
    return {
      ok: false,
      error: "Cached input share must be between 0 and 100 percent.",
      field: "cachedInputSharePct",
    };
  }

  if (
    !Number.isFinite(input.gpuHourlyRate) ||
    input.gpuHourlyRate < 0 ||
    input.gpuHourlyRate > MAX_GPU_HOURLY_RATE
  ) {
    return {
      ok: false,
      error: `GPU hourly rate must be between $0 and $${MAX_GPU_HOURLY_RATE} per GPU.`,
      field: "gpuHourlyRate",
    };
  }

  if (
    !Number.isFinite(input.revenueUsd) ||
    input.revenueUsd < 0 ||
    input.revenueUsd > MAX_REVENUE_USD
  ) {
    return {
      ok: false,
      error: "Revenue must be a number between $0 and $1 quadrillion.",
      field: "revenueUsd",
    };
  }

  const deployment = computeDeployment(input.model, gpuOption, maxModelLen, input.gpuHourlyRate);
  const api = computeApiCost(
    deployment.model,
    {
      requestsPerDay: input.requestsPerDay,
      inputTokens: input.inputTokens,
      outputTokens: input.outputTokens,
      cachedInputSharePct: input.cachedInputSharePct,
      gpuHourlyRate: input.gpuHourlyRate,
    },
    deployment.selfHostMonthlyUsd,
  );
  const license = evaluateLicense({
    revenueUsd: input.revenueUsd,
    operatesMaas: input.operatesMaas,
    evaluationOnly: input.evaluationOnly,
  });

  const result: CalculatorResult = { deployment, api, license, reportText: "" };
  result.reportText = formatReport(result, input);
  return { ok: true, data: result };
}

export const SAMPLE_INPUT: CalculatorInput = {
  model: "flash",
  gpu: "flash-4xh200",
  maxModelLen: CONTEXT_WINDOW_TOKENS,
  requestsPerDay: 500,
  inputTokens: 1_000_000,
  outputTokens: 4_096,
  cachedInputSharePct: 50,
  gpuHourlyRate: 2.5,
  revenueUsd: 1_500_000_000,
  operatesMaas: false,
  evaluationOnly: false,
};

export const DEFAULT_INPUT: CalculatorInput = {
  model: "nano",
  gpu: "nano-1xh100",
  maxModelLen: CONTEXT_WINDOW_TOKENS,
  requestsPerDay: 200,
  inputTokens: 128_000,
  outputTokens: 2_048,
  cachedInputSharePct: 25,
  gpuHourlyRate: 2.5,
  revenueUsd: 250_000_000,
  operatesMaas: false,
  evaluationOnly: false,
};

export function displayGpuFamily(gpu: GpuId): string {
  return displayGpuName(gpu);
}
