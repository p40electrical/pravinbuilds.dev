export const GIB = 1024 ** 3;
export const MAX_PARAMS_B = 2000;
export const MAX_LAYERS = 512;
export const MAX_KV_HEADS = 256;
export const MAX_HEAD_DIM = 2048;
export const MAX_CONTEXT = 2_097_152;
export const MIN_CONTEXT = 128;
export const MAX_CONCURRENCY = 1024;
export const MAX_OVERHEAD_GB = 256;
export const MAX_VRAM_GB = 1024;

export type QuantId =
  | "fp16"
  | "q8_0"
  | "fp8"
  | "q6_k"
  | "q5_k_m"
  | "q4_k_m"
  | "q4_0"
  | "iq4_xs"
  | "q3_k_m"
  | "q2_k";

export interface QuantSpec {
  id: QuantId;
  label: string;
  /** Effective bits per weight, including GGUF block scales. */
  bitsPerWeight: number;
  /** Bytes per weight parameter, including GGUF block scales. */
  bytesPerParam: number;
  note: string;
}

export const QUANTS: Record<QuantId, QuantSpec> = {
  fp16: {
    id: "fp16",
    label: "FP16 / BF16",
    bitsPerWeight: 16,
    bytesPerParam: 2,
    note: "Full 16-bit weights. vLLM and TensorRT-LLM default.",
  },
  q8_0: {
    id: "q8_0",
    label: "Q8_0 (GGUF)",
    bitsPerWeight: 8.5,
    bytesPerParam: 1.0625,
    note: "GGUF 8-bit blocks: 32 weights in 34 bytes with a 2-byte scale.",
  },
  fp8: {
    id: "fp8",
    label: "FP8 (E4M3)",
    bitsPerWeight: 8,
    bytesPerParam: 1,
    note: "1 byte per weight. Needs vLLM or TensorRT-LLM on Hopper or newer.",
  },
  q6_k: {
    id: "q6_k",
    label: "Q6_K (GGUF)",
    bitsPerWeight: 6.5625,
    bytesPerParam: 0.8203125,
    note: "GGUF K-quant: 256 weights in 210 bytes.",
  },
  q5_k_m: {
    id: "q5_k_m",
    label: "Q5_K_M (GGUF)",
    bitsPerWeight: 5.696,
    bytesPerParam: 0.712,
    note: "Mixed 5-bit K-quant with 6-bit tensors kept for quality.",
  },
  q4_k_m: {
    id: "q4_k_m",
    label: "Q4_K_M (GGUF)",
    bitsPerWeight: 4.848,
    bytesPerParam: 0.606,
    note: "Most common local quant: 4-bit blocks plus 6-bit half-block scales.",
  },
  q4_0: {
    id: "q4_0",
    label: "Q4_0 (GGUF)",
    bitsPerWeight: 4.5,
    bytesPerParam: 0.5625,
    note: "Legacy 4-bit blocks with one FP16 scale per 32 weights.",
  },
  iq4_xs: {
    id: "iq4_xs",
    label: "IQ4_XS (GGUF)",
    bitsPerWeight: 4.25,
    bytesPerParam: 0.53125,
    note: "Importance-matrix 4-bit quant, slightly smaller than Q4_K_M.",
  },
  q3_k_m: {
    id: "q3_k_m",
    label: "Q3_K_M (GGUF)",
    bitsPerWeight: 3.904,
    bytesPerParam: 0.488,
    note: "Mixed 3-bit K-quant. Noticeable quality drop on small models.",
  },
  q2_k: {
    id: "q2_k",
    label: "Q2_K (GGUF)",
    bitsPerWeight: 2.625,
    bytesPerParam: 0.328125,
    note: "2-bit K-quant for emergency fits. Expect degraded answers.",
  },
};

/** Highest bytes per parameter first, used to find the best quant that fits. */
export const QUANT_IDS_BY_SIZE: readonly QuantId[] = [
  "fp16",
  "q8_0",
  "fp8",
  "q6_k",
  "q5_k_m",
  "q4_k_m",
  "q4_0",
  "iq4_xs",
  "q3_k_m",
  "q2_k",
];

export const QUANT_IDS: readonly QuantId[] = [
  "fp16",
  "fp8",
  "q8_0",
  "q6_k",
  "q5_k_m",
  "q4_k_m",
  "iq4_xs",
  "q4_0",
  "q3_k_m",
  "q2_k",
];

export type KvDtypeId = "fp16" | "q8_0" | "q4_0";

export interface KvDtypeSpec {
  id: KvDtypeId;
  label: string;
  bytesPerElement: number;
  note: string;
}

export const KV_DTYPES: Record<KvDtypeId, KvDtypeSpec> = {
  fp16: {
    id: "fp16",
    label: "FP16 / BF16",
    bytesPerElement: 2,
    note: "Default KV cache in vLLM and llama.cpp.",
  },
  q8_0: {
    id: "q8_0",
    label: "Q8_0 (llama.cpp)",
    bytesPerElement: 1.0625,
    note: "8-bit KV cache with block scales. Halves KV VRAM with little quality loss.",
  },
  q4_0: {
    id: "q4_0",
    label: "Q4_0 (llama.cpp)",
    bytesPerElement: 0.5625,
    note: "4-bit KV cache. Saves the most VRAM but can hurt long-context accuracy.",
  },
};

export const KV_DTYPE_IDS: readonly KvDtypeId[] = ["fp16", "q8_0", "q4_0"];

export type EngineId = "ollama" | "llama.cpp" | "vllm";

export interface EngineSpec {
  id: EngineId;
  label: string;
  defaultOverheadGb: number;
  note: string;
}

export const ENGINES: Record<EngineId, EngineSpec> = {
  ollama: {
    id: "ollama",
    label: "Ollama",
    defaultOverheadGb: 0.5,
    note: "llama.cpp backend: about 0.3-0.5 GB for CUDA context and compute buffers.",
  },
  "llama.cpp": {
    id: "llama.cpp",
    label: "llama.cpp server",
    defaultOverheadGb: 0.4,
    note: "Direct llama.cpp: about 0.3-0.5 GB for CUDA context and graph buffers.",
  },
  vllm: {
    id: "vllm",
    label: "vLLM",
    defaultOverheadGb: 1.5,
    note: "vLLM reserves about 0.5-2 GB for the CUDA context, PyTorch, and activation graphs.",
  },
};

export const ENGINE_IDS: readonly EngineId[] = ["ollama", "llama.cpp", "vllm"];

export type ModelId =
  | "llama-3.2-1b"
  | "llama-3.2-3b"
  | "llama-3.1-8b"
  | "qwen2.5-7b"
  | "mistral-7b"
  | "gemma-2-9b"
  | "qwen2.5-14b"
  | "gemma-2-27b"
  | "qwen2.5-32b"
  | "qwen2.5-coder-32b"
  | "llama-3.1-70b"
  | "llama-3.3-70b"
  | "qwen2.5-72b"
  | "custom";

export interface ArchSpec {
  id: ModelId;
  label: string;
  /** Total parameters in billions, including embeddings and output head. */
  paramsB: number;
  layers: number;
  hiddenSize: number;
  attentionHeads: number;
  kvHeads: number;
  headDim: number;
  family: string;
}

export const MODELS: Record<Exclude<ModelId, "custom">, ArchSpec> = {
  "llama-3.2-1b": {
    id: "llama-3.2-1b",
    label: "Llama 3.2 1B",
    paramsB: 1.24,
    layers: 16,
    hiddenSize: 2048,
    attentionHeads: 32,
    kvHeads: 8,
    headDim: 64,
    family: "Llama 3",
  },
  "llama-3.2-3b": {
    id: "llama-3.2-3b",
    label: "Llama 3.2 3B",
    paramsB: 3.21,
    layers: 28,
    hiddenSize: 3072,
    attentionHeads: 24,
    kvHeads: 8,
    headDim: 128,
    family: "Llama 3",
  },
  "llama-3.1-8b": {
    id: "llama-3.1-8b",
    label: "Llama 3.1 8B",
    paramsB: 8.03,
    layers: 32,
    hiddenSize: 4096,
    attentionHeads: 32,
    kvHeads: 8,
    headDim: 128,
    family: "Llama 3",
  },
  "qwen2.5-7b": {
    id: "qwen2.5-7b",
    label: "Qwen2.5 7B",
    paramsB: 7.61,
    layers: 28,
    hiddenSize: 3584,
    attentionHeads: 28,
    kvHeads: 4,
    headDim: 128,
    family: "Qwen2.5",
  },
  "mistral-7b": {
    id: "mistral-7b",
    label: "Mistral 7B v0.3",
    paramsB: 7.25,
    layers: 32,
    hiddenSize: 4096,
    attentionHeads: 32,
    kvHeads: 8,
    headDim: 128,
    family: "Mistral",
  },
  "gemma-2-9b": {
    id: "gemma-2-9b",
    label: "Gemma 2 9B",
    paramsB: 9.24,
    layers: 42,
    hiddenSize: 3584,
    attentionHeads: 16,
    kvHeads: 8,
    headDim: 256,
    family: "Gemma 2",
  },
  "qwen2.5-14b": {
    id: "qwen2.5-14b",
    label: "Qwen2.5 14B",
    paramsB: 14.7,
    layers: 48,
    hiddenSize: 5120,
    attentionHeads: 40,
    kvHeads: 8,
    headDim: 128,
    family: "Qwen2.5",
  },
  "gemma-2-27b": {
    id: "gemma-2-27b",
    label: "Gemma 2 27B",
    paramsB: 27.2,
    layers: 46,
    hiddenSize: 4608,
    attentionHeads: 32,
    kvHeads: 16,
    headDim: 128,
    family: "Gemma 2",
  },
  "qwen2.5-32b": {
    id: "qwen2.5-32b",
    label: "Qwen2.5 32B",
    paramsB: 32.5,
    layers: 64,
    hiddenSize: 5120,
    attentionHeads: 40,
    kvHeads: 8,
    headDim: 128,
    family: "Qwen2.5",
  },
  "qwen2.5-coder-32b": {
    id: "qwen2.5-coder-32b",
    label: "Qwen2.5 Coder 32B",
    paramsB: 32.8,
    layers: 64,
    hiddenSize: 5120,
    attentionHeads: 40,
    kvHeads: 8,
    headDim: 128,
    family: "Qwen2.5",
  },
  "llama-3.1-70b": {
    id: "llama-3.1-70b",
    label: "Llama 3.1 70B",
    paramsB: 70.6,
    layers: 80,
    hiddenSize: 8192,
    attentionHeads: 64,
    kvHeads: 8,
    headDim: 128,
    family: "Llama 3",
  },
  "llama-3.3-70b": {
    id: "llama-3.3-70b",
    label: "Llama 3.3 70B",
    paramsB: 70.6,
    layers: 80,
    hiddenSize: 8192,
    attentionHeads: 64,
    kvHeads: 8,
    headDim: 128,
    family: "Llama 3",
  },
  "qwen2.5-72b": {
    id: "qwen2.5-72b",
    label: "Qwen2.5 72B",
    paramsB: 72.7,
    layers: 80,
    hiddenSize: 8192,
    attentionHeads: 64,
    kvHeads: 8,
    headDim: 128,
    family: "Qwen2.5",
  },
};

export const MODEL_IDS: readonly ModelId[] = [...(Object.keys(MODELS) as ModelId[]), "custom"];

export interface GpuSpec {
  id: string;
  label: string;
  vramGb: number;
}

export const GPUS: readonly GpuSpec[] = [
  { id: "4gb", label: "4 GB (GTX 1650 / RTX 3050)", vramGb: 4 },
  { id: "6gb", label: "6 GB (RTX 2060 / laptop RTX 3060)", vramGb: 6 },
  { id: "8gb", label: "8 GB (RTX 3060 Ti / RTX 4060)", vramGb: 8 },
  { id: "12gb", label: "12 GB (RTX 3060 12GB / RTX 4070)", vramGb: 12 },
  { id: "16gb", label: "16 GB (RTX 4060 Ti 16GB / RTX 5070 Ti)", vramGb: 16 },
  { id: "24gb", label: "24 GB (RTX 3090 / RTX 4090)", vramGb: 24 },
  { id: "32gb", label: "32 GB (RTX 5090)", vramGb: 32 },
  { id: "48gb", label: "48 GB (RTX A6000 / RTX 6000 Ada)", vramGb: 48 },
  { id: "80gb", label: "80 GB (A100 / H100)", vramGb: 80 },
];

export const CONTEXT_TABLE_TOKENS: readonly number[] = [
  2048, 4096, 8192, 16384, 32768, 65536, 131072,
];

export const SAMPLE_OPTIONS = {
  model: "llama-3.1-8b" as ModelId,
  quant: "q4_k_m" as QuantId,
  contextLength: 8192,
  concurrency: 1,
  kvDtype: "fp16" as KvDtypeId,
  engine: "ollama" as EngineId,
  overheadGb: 0.5,
  gpuId: "8gb",
  vramGb: 8,
} as const;

export type Verdict = "fits" | "tight" | "exceeds";

export const VERDICT_LABELS: Record<Verdict, string> = {
  fits: "Fits comfortably",
  tight: "Tight fit",
  exceeds: "Exceeds VRAM",
};

export interface CustomArchInput {
  paramsB: number;
  layers: number;
  kvHeads: number;
  headDim: number;
}

export interface VramOptions {
  model: ModelId;
  custom?: CustomArchInput;
  quant: QuantId;
  contextLength: number;
  concurrency?: number;
  kvDtype?: KvDtypeId;
  overheadGb?: number;
  vramGb?: number;
  engine?: EngineId;
  modelLabel?: string;
}

export interface GpuFitRow {
  gpuId: string;
  label: string;
  vramGb: number;
  totalGb: number;
  headroomGb: number;
  utilizationPct: number;
  verdict: Verdict;
}

export interface QuantRow {
  quantId: QuantId;
  label: string;
  weightsGb: number;
  kvCacheGb: number;
  totalGb: number;
  headroomGb: number;
  verdict: Verdict;
  fits: boolean;
}

export interface ContextRow {
  contextLength: number;
  totalTokens: number;
  kvCacheGb: number;
  kvPerTokenMb: number;
  totalGb: number;
  headroomGb: number;
  verdict: Verdict;
}

export interface VramEstimate {
  arch: ArchSpec;
  quant: QuantSpec;
  kvDtype: KvDtypeSpec;
  engine: EngineId | null;
  contextLength: number;
  concurrency: number;
  totalTokens: number;
  weightsGb: number;
  kvPerTokenKb: number;
  kvPerTokenMb: number;
  kvCacheGb: number;
  activationAndOverheadGb: number;
  overheadGb: number;
  totalGb: number;
  vramGb: number;
  headroomGb: number;
  utilizationPct: number;
  verdict: Verdict;
  verdictLabel: string;
  gpuFits: GpuFitRow[];
  quantTable: QuantRow[];
  contextTable: ContextRow[];
  maxContextAtVram: number | null;
  bestQuantFitting: QuantId | null;
  suggestions: string[];
  reportText: string;
}

export type VramResponse =
  | { ok: true; data: VramEstimate }
  | { ok: false; error: string; field?: string };

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function formatGb(value: number): string {
  return value.toFixed(2);
}

function formatNumber(value: number): string {
  return value.toLocaleString("en-US");
}

export function verdictFor(totalGb: number, vramGb: number): Verdict {
  const ratio = totalGb / vramGb;
  if (ratio <= 0.85) return "fits";
  if (ratio <= 1.0) return "tight";
  return "exceeds";
}

export function weightsGb(paramsB: number, quant: QuantId): number {
  return (paramsB * 1e9 * QUANTS[quant].bytesPerParam) / GIB;
}

export function kvPerTokenBytes(
  layers: number,
  kvHeads: number,
  headDim: number,
  bytesPerElement: number,
): number {
  // Two tensors (K and V) per layer, each with kvHeads * headDim elements per token.
  return 2 * layers * kvHeads * headDim * bytesPerElement;
}

export function kvCacheGb(
  layers: number,
  kvHeads: number,
  headDim: number,
  bytesPerElement: number,
  contextLength: number,
  concurrency: number,
): number {
  return (
    (kvPerTokenBytes(layers, kvHeads, headDim, bytesPerElement) * contextLength * concurrency) / GIB
  );
}

export function resolveArch(model: ModelId, custom?: CustomArchInput): ArchSpec | null {
  if (model === "custom") {
    if (!custom) return null;
    return {
      id: "custom",
      label: "Custom architecture",
      paramsB: custom.paramsB,
      layers: custom.layers,
      hiddenSize: 0,
      attentionHeads: 0,
      kvHeads: custom.kvHeads,
      headDim: custom.headDim,
      family: "Custom",
    };
  }
  return MODELS[model] ?? null;
}

function validateOptions(options: VramOptions): { ok: false; error: string; field: string } | null {
  const quant = QUANTS[options.quant];
  if (!quant) {
    return { ok: false, error: `Unknown quant "${String(options.quant)}".`, field: "quant" };
  }
  const kv = KV_DTYPES[options.kvDtype ?? "fp16"];
  if (!kv) {
    return {
      ok: false,
      error: `Unknown KV cache type "${String(options.kvDtype)}".`,
      field: "kvDtype",
    };
  }
  if (options.model !== "custom" && !MODELS[options.model as Exclude<ModelId, "custom">]) {
    return { ok: false, error: `Unknown model "${String(options.model)}".`, field: "model" };
  }

  const arch = resolveArch(options.model, options.custom);
  if (!arch) {
    return { ok: false, error: "Custom architecture details are required.", field: "custom" };
  }
  if (!Number.isFinite(arch.paramsB) || arch.paramsB <= 0) {
    return { ok: false, error: "Parameter count must be a positive number.", field: "paramsB" };
  }
  if (arch.paramsB > MAX_PARAMS_B) {
    return {
      ok: false,
      error: `Parameter count must be at most ${MAX_PARAMS_B} billion.`,
      field: "paramsB",
    };
  }
  if (!Number.isInteger(arch.layers) || arch.layers < 1 || arch.layers > MAX_LAYERS) {
    return {
      ok: false,
      error: `Layer count must be a whole number between 1 and ${MAX_LAYERS}.`,
      field: "layers",
    };
  }
  if (!Number.isInteger(arch.kvHeads) || arch.kvHeads < 1 || arch.kvHeads > MAX_KV_HEADS) {
    return {
      ok: false,
      error: `KV head count must be a whole number between 1 and ${MAX_KV_HEADS}.`,
      field: "kvHeads",
    };
  }
  if (!Number.isInteger(arch.headDim) || arch.headDim < 1 || arch.headDim > MAX_HEAD_DIM) {
    return {
      ok: false,
      error: `Head dimension must be a whole number between 1 and ${MAX_HEAD_DIM}.`,
      field: "headDim",
    };
  }

  const context = options.contextLength;
  if (!Number.isInteger(context) || context < MIN_CONTEXT || context > MAX_CONTEXT) {
    return {
      ok: false,
      error: `Context length must be a whole number between ${MIN_CONTEXT} and ${formatNumber(MAX_CONTEXT)} tokens.`,
      field: "contextLength",
    };
  }

  const concurrency = options.concurrency ?? 1;
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > MAX_CONCURRENCY) {
    return {
      ok: false,
      error: `Concurrent sequences must be a whole number between 1 and ${MAX_CONCURRENCY}.`,
      field: "concurrency",
    };
  }

  const overhead =
    options.overheadGb ?? ENGINES[options.engine ?? "ollama"]?.defaultOverheadGb ?? 0.5;
  if (!Number.isFinite(overhead) || overhead < 0 || overhead > MAX_OVERHEAD_GB) {
    return {
      ok: false,
      error: `Overhead must be between 0 and ${MAX_OVERHEAD_GB} GB.`,
      field: "overheadGb",
    };
  }

  const vram = options.vramGb ?? 24;
  if (!Number.isFinite(vram) || vram < 1 || vram > MAX_VRAM_GB) {
    return {
      ok: false,
      error: `GPU VRAM must be between 1 and ${MAX_VRAM_GB} GB.`,
      field: "vramGb",
    };
  }
  return null;
}

/** Resolve a GPU preset id to its VRAM size in GB, or null when it is not a preset. */
export function gpuPresetVram(gpuId: string): number | null {
  return GPUS.find((gpu) => gpu.id === gpuId)?.vramGb ?? null;
}

export function estimateVram(options: VramOptions): VramResponse {
  const invalid = validateOptions(options);
  if (invalid) return invalid;

  const arch = resolveArch(options.model, options.custom);
  if (!arch)
    return { ok: false, error: "Custom architecture details are required.", field: "custom" };
  const quant = QUANTS[options.quant];
  const kv = KV_DTYPES[options.kvDtype ?? "fp16"];
  const contextLength = options.contextLength;
  const concurrency = options.concurrency ?? 1;
  const overheadGb =
    options.overheadGb ?? ENGINES[options.engine ?? "ollama"]?.defaultOverheadGb ?? 0.5;
  const vramGb = options.vramGb ?? 24;

  const perTokenBytes = kvPerTokenBytes(
    arch.layers,
    arch.kvHeads,
    arch.headDim,
    kv.bytesPerElement,
  );
  const kvPerTokenKb = perTokenBytes / 1024;
  const kvPerTokenMb = perTokenBytes / (1024 * 1024);
  const totalTokens = contextLength * concurrency;

  const weights = weightsGb(arch.paramsB, quant.id);
  const kvGb = (perTokenBytes * totalTokens) / GIB;
  const total = weights + kvGb + overheadGb;
  const headroom = vramGb - total;
  const utilizationPct = round2((total / vramGb) * 100);
  const verdict = verdictFor(total, vramGb);

  const gpuFits: GpuFitRow[] = GPUS.map((gpu) => {
    const rowHeadroom = gpu.vramGb - total;
    return {
      gpuId: gpu.id,
      label: gpu.label,
      vramGb: gpu.vramGb,
      totalGb: round2(total),
      headroomGb: round2(rowHeadroom),
      utilizationPct: round2((total / gpu.vramGb) * 100),
      verdict: verdictFor(total, gpu.vramGb),
    };
  });

  const quantTable: QuantRow[] = QUANT_IDS_BY_SIZE.map((quantId) => {
    const rowWeights = weightsGb(arch.paramsB, quantId);
    const rowTotal = rowWeights + kvGb + overheadGb;
    const rowVerdict = verdictFor(rowTotal, vramGb);
    return {
      quantId,
      label: QUANTS[quantId].label,
      weightsGb: round2(rowWeights),
      kvCacheGb: round2(kvGb),
      totalGb: round2(rowTotal),
      headroomGb: round2(vramGb - rowTotal),
      verdict: rowVerdict,
      fits: rowVerdict !== "exceeds",
    };
  });

  const contextTable: ContextRow[] = CONTEXT_TABLE_TOKENS.map((tokens) => {
    const rowKvBytes = perTokenBytes * tokens * concurrency;
    const rowKvGb = rowKvBytes / GIB;
    const rowTotal = weights + rowKvGb + overheadGb;
    return {
      contextLength: tokens,
      totalTokens: tokens * concurrency,
      kvCacheGb: round2(rowKvGb),
      kvPerTokenMb: round2(kvPerTokenMb),
      totalGb: round2(rowTotal),
      headroomGb: round2(vramGb - rowTotal),
      verdict: verdictFor(rowTotal, vramGb),
    };
  });

  const availableForKvBytes = vramGb * GIB - weights * GIB - overheadGb * GIB;
  const maxContextAtVram =
    availableForKvBytes <= 0 || perTokenBytes <= 0
      ? null
      : Math.floor(availableForKvBytes / perTokenBytes / concurrency);

  const bestQuantFitting = quantTable.find((row) => row.fits)?.quantId ?? null;

  const suggestions: string[] = [];
  if (verdict === "exceeds") {
    if (bestQuantFitting && bestQuantFitting !== quant.id) {
      suggestions.push(
        `Use ${QUANTS[bestQuantFitting].label} instead: ${formatGb(weightsGb(arch.paramsB, bestQuantFitting))} GB of weights vs ${formatGb(weights)} GB, and the full stack fits in ${vramGb} GB.`,
      );
    } else if (!bestQuantFitting) {
      suggestions.push(
        `No quant in the list fits ${vramGb} GB with this context. Pick a smaller model or split across multiple GPUs.`,
      );
    }
    if (maxContextAtVram !== null && maxContextAtVram < contextLength) {
      suggestions.push(
        `Lower the context to ${formatNumber(Math.max(0, maxContextAtVram))} tokens per sequence (or less) to stay inside ${vramGb} GB.`,
      );
    }
    if (maxContextAtVram === null) {
      suggestions.push(
        `Weights and overhead alone are ${formatGb(weights + overheadGb)} GB, already over ${vramGb} GB. Use a smaller quant or offload layers to system RAM.`,
      );
    }
    suggestions.push(
      `Offload some layers to CPU RAM with Ollama or llama.cpp, or split the model across GPUs with vLLM tensor parallelism (--tensor-parallel-size 2).`,
    );
  } else if (verdict === "tight") {
    suggestions.push(
      `Less than 15% headroom is left. Close other GPU apps, lower the context, or use ${kv.id === "fp16" ? "a Q8_0 KV cache" : "a smaller quant"} to avoid out-of-memory errors.`,
    );
  } else {
    suggestions.push(
      `About ${formatGb(Math.max(0, headroom))} GB is free for KV cache growth, CUDA graphs, or desktop apps.`,
    );
  }

  const estimate: VramEstimate = {
    arch,
    quant,
    kvDtype: kv,
    engine: options.engine ?? null,
    contextLength,
    concurrency,
    totalTokens,
    weightsGb: round2(weights),
    kvPerTokenKb: round2(kvPerTokenKb),
    kvPerTokenMb: round2(kvPerTokenMb),
    kvCacheGb: round2(kvGb),
    activationAndOverheadGb: round2(overheadGb),
    overheadGb: round2(overheadGb),
    totalGb: round2(total),
    vramGb,
    headroomGb: round2(headroom),
    utilizationPct,
    verdict,
    verdictLabel: VERDICT_LABELS[verdict],
    gpuFits,
    quantTable,
    contextTable,
    maxContextAtVram,
    bestQuantFitting,
    suggestions,
    reportText: "",
  };
  estimate.reportText = formatReport(estimate);
  return { ok: true, data: estimate };
}

export function formatReport(data: VramEstimate): string {
  const lines: string[] = [];
  lines.push("LLM VRAM ESTIMATE");
  lines.push(`Model: ${data.arch.label} (${data.arch.paramsB} B params)`);
  lines.push(
    `Architecture: ${data.arch.layers} layers, ${data.arch.kvHeads} KV heads x ${data.arch.headDim} head dim`,
  );
  lines.push(`Quant: ${data.quant.label} (${data.quant.bytesPerParam} bytes/param)`);
  lines.push(
    `Context: ${formatNumber(data.contextLength)} tokens x ${data.concurrency} sequence${data.concurrency === 1 ? "" : "s"} = ${formatNumber(data.totalTokens)} KV tokens`,
  );
  lines.push(`KV cache type: ${data.kvDtype.label}`);
  lines.push(
    `GPU: ${data.vramGb} GB${data.engine ? ` · engine: ${ENGINES[data.engine].label}` : ""}`,
  );
  lines.push("");
  lines.push("BREAKDOWN (GB, GiB)");
  lines.push(`  Weights:              ${formatGb(data.weightsGb).padStart(8)}`);
  lines.push(
    `  KV cache:             ${formatGb(data.kvCacheGb).padStart(8)}  (${data.kvPerTokenKb.toFixed(1)} KB per token)`,
  );
  lines.push(`  Overhead:             ${formatGb(data.overheadGb).padStart(8)}`);
  lines.push(
    `  Total:                ${formatGb(data.totalGb).padStart(8)}  / ${data.vramGb} GB (${data.utilizationPct.toFixed(1)}%)`,
  );
  lines.push(`  Headroom:             ${formatGb(data.headroomGb).padStart(8)}`);
  lines.push(`  Verdict:              ${data.verdictLabel}`);
  lines.push("");
  lines.push("CONTEXT LENGTH VS VRAM (same quant, KV type, and concurrency)");
  for (const row of data.contextTable) {
    lines.push(
      `  ${formatNumber(row.contextLength).padStart(7)} tokens  KV ${formatGb(row.kvCacheGb).padStart(6)} GB  total ${formatGb(row.totalGb).padStart(6)} GB  ${VERDICT_LABELS[row.verdict]}`,
    );
  }
  lines.push("");
  lines.push(
    `QUANTIZATION COMPARISON AT ${formatNumber(data.contextLength)} TOKENS ON ${data.vramGb} GB`,
  );
  for (const row of data.quantTable) {
    lines.push(
      `  ${row.label.padEnd(18, " ")} weights ${formatGb(row.weightsGb).padStart(6)} GB  KV ${formatGb(row.kvCacheGb).padStart(5)} GB  total ${formatGb(row.totalGb).padStart(6)} GB  ${VERDICT_LABELS[row.verdict]}`,
    );
  }
  lines.push("");
  lines.push("GPU FIT (for this exact configuration)");
  for (const row of data.gpuFits) {
    lines.push(
      `  ${String(row.vramGb).padStart(3)} GB  ${VERDICT_LABELS[row.verdict].padEnd(17, " ")} headroom ${formatGb(row.headroomGb).padStart(7)} GB`,
    );
  }
  if (data.maxContextAtVram !== null) {
    lines.push("");
    lines.push(
      `Max context per sequence inside ${data.vramGb} GB: ${formatNumber(Math.max(0, data.maxContextAtVram))} tokens`,
    );
  }
  if (data.suggestions.length > 0) {
    lines.push("");
    lines.push("NOTES");
    for (const suggestion of data.suggestions) lines.push(`  - ${suggestion}`);
  }
  return lines.join("\n");
}
