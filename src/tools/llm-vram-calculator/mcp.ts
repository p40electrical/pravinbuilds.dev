import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import {
  checkInputBytes,
  fail,
  ok,
  readArguments,
  readBoolean,
  readEnum,
  readInteger,
  readString,
} from "../../lib/mcp-contract.ts";
import {
  ENGINE_IDS,
  type EngineId,
  estimateVram,
  GPUS,
  KV_DTYPE_IDS,
  type KvDtypeId,
  MAX_CONCURRENCY,
  MAX_CONTEXT,
  MAX_HEAD_DIM,
  MAX_KV_HEADS,
  MAX_LAYERS,
  MAX_OVERHEAD_GB,
  MAX_PARAMS_B,
  MAX_VRAM_GB,
  MIN_CONTEXT,
  MODEL_IDS,
  type ModelId,
  QUANT_IDS,
  type QuantId,
} from "./logic.ts";

const MAX_INPUT_BYTES = 65_536;

export const toolDefinition: McpToolDefinition<string> = {
  name: "llm_vram_calculator",
  slug: "llm-vram-calculator",
  description:
    "Estimate GPU VRAM for local open-weight LLMs from model architecture, quantization, context length, concurrent sequences, KV cache type, engine overhead, and GPU size. Returns a weights, KV cache, and overhead breakdown in GiB, a verdict, quantization and context-length comparison tables, GPU fit rows, and the max context that fits the GPU.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      model: {
        type: "string",
        enum: [...MODEL_IDS],
        default: "llama-3.1-8b",
        description:
          'Model preset id. Use "custom" with paramsB, layers, kvHeads, and headDim for other architectures.',
      },
      quant: {
        type: "string",
        enum: [...QUANT_IDS],
        default: "q4_k_m",
        description:
          "Weight quantization: fp16, fp8, q8_0, q6_k, q5_k_m, q4_k_m, iq4_xs, q4_0, q3_k_m, or q2_k.",
      },
      contextLength: {
        type: "integer",
        minimum: MIN_CONTEXT,
        maximum: MAX_CONTEXT,
        default: 8192,
        description: "Context length in tokens per sequence.",
      },
      concurrency: {
        type: "integer",
        minimum: 1,
        maximum: MAX_CONCURRENCY,
        default: 1,
        description: "Concurrent sequences sharing the KV cache. vLLM batches requests this way.",
      },
      kvDtype: {
        type: "string",
        enum: [...KV_DTYPE_IDS],
        default: "fp16",
        description: "KV cache precision: fp16, q8_0, or q4_0 (llama.cpp only).",
      },
      engine: {
        type: "string",
        enum: [...ENGINE_IDS],
        default: "ollama",
        description: "Engine used to pick the default overhead when overheadGb is omitted.",
      },
      overheadGb: {
        type: "number",
        minimum: 0,
        maximum: MAX_OVERHEAD_GB,
        description: "Activation and runtime overhead in GB. Defaults to the engine preset.",
      },
      vramGb: {
        type: "number",
        minimum: 1,
        maximum: MAX_VRAM_GB,
        default: 8,
        description: "Target GPU VRAM in GB.",
      },
      paramsB: {
        type: "number",
        minimum: 0.01,
        maximum: MAX_PARAMS_B,
        description: "Custom model total parameters in billions (model = custom).",
      },
      layers: {
        type: "integer",
        minimum: 1,
        maximum: MAX_LAYERS,
        description: "Custom model transformer layer count (model = custom).",
      },
      kvHeads: {
        type: "integer",
        minimum: 1,
        maximum: MAX_KV_HEADS,
        description: "Custom model KV head count (model = custom).",
      },
      headDim: {
        type: "integer",
        minimum: 1,
        maximum: MAX_HEAD_DIM,
        description: "Custom model head dimension (model = custom).",
      },
    },
    required: [],
    additionalProperties: false,
  },
  annotations: {
    title: "LLM VRAM Calculator",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const args = readArguments(input);
    if (!args.ok) return args;

    const model = readEnum<ModelId>(args.args, "model", MODEL_IDS, "llama-3.1-8b");
    if (!model.ok) return model;
    const quant = readEnum<QuantId>(args.args, "quant", QUANT_IDS, "q4_k_m");
    if (!quant.ok) return quant;
    const kvDtype = readEnum<KvDtypeId>(args.args, "kvDtype", KV_DTYPE_IDS, "fp16");
    if (!kvDtype.ok) return kvDtype;
    const engine = readEnum<EngineId>(args.args, "engine", ENGINE_IDS, "ollama");
    if (!engine.ok) return engine;

    const contextLength = readInteger(args.args, "contextLength", {
      defaultValue: 8192,
      min: MIN_CONTEXT,
      max: MAX_CONTEXT,
    });
    if (!contextLength.ok) return contextLength;
    const concurrency = readInteger(args.args, "concurrency", {
      defaultValue: 1,
      min: 1,
      max: MAX_CONCURRENCY,
    });
    if (!concurrency.ok) return concurrency;
    const vramGb = readInteger(args.args, "vramGb", {
      defaultValue: 8,
      min: 1,
      max: MAX_VRAM_GB,
    });
    if (!vramGb.ok) return vramGb;

    const paramText = readString(args.args, "paramsB");
    if (!paramText.ok) return paramText;
    const paramsB = paramText.value === "" ? Number.NaN : Number(paramText.value);
    const layersArg = readInteger(args.args, "layers", {
      defaultValue: 0,
      min: 0,
      max: MAX_LAYERS,
    });
    if (!layersArg.ok) return layersArg;
    const kvHeadsArg = readInteger(args.args, "kvHeads", {
      defaultValue: 0,
      min: 0,
      max: MAX_KV_HEADS,
    });
    if (!kvHeadsArg.ok) return kvHeadsArg;
    const headDimArg = readInteger(args.args, "headDim", {
      defaultValue: 0,
      min: 0,
      max: MAX_HEAD_DIM,
    });
    if (!headDimArg.ok) return headDimArg;

    const rawOverhead = args.args.overheadGb;
    let overheadArg: number | undefined;
    if (rawOverhead === undefined || rawOverhead === null) {
      overheadArg = undefined;
    } else if (typeof rawOverhead === "number") {
      overheadArg = rawOverhead;
    } else if (typeof rawOverhead === "string" && rawOverhead.trim() !== "") {
      overheadArg = Number(rawOverhead);
    } else if (typeof rawOverhead === "string") {
      overheadArg = undefined;
    } else {
      return fail('"overheadGb" must be a number.', { field: "overheadGb" });
    }
    if (overheadArg !== undefined && !Number.isFinite(overheadArg)) {
      return fail('"overheadGb" must be a number.', { field: "overheadGb" });
    }

    const tooLarge = checkInputBytes(JSON.stringify(args.args), MAX_INPUT_BYTES);
    if (tooLarge) return tooLarge;

    const custom =
      model.value === "custom"
        ? {
            paramsB,
            layers: layersArg.value,
            kvHeads: kvHeadsArg.value,
            headDim: headDimArg.value,
          }
        : undefined;

    const result = estimateVram({
      model: model.value,
      custom,
      quant: quant.value,
      contextLength: contextLength.value,
      concurrency: concurrency.value,
      kvDtype: kvDtype.value,
      engine: engine.value,
      overheadGb: overheadArg,
      vramGb: vramGb.value,
    });
    if (!result.ok) return fail(result.error, { field: result.field });

    const { data } = result;
    const payload = {
      model: {
        id: data.arch.id,
        label: data.arch.label,
        paramsB: data.arch.paramsB,
        layers: data.arch.layers,
        kvHeads: data.arch.kvHeads,
        headDim: data.arch.headDim,
      },
      quant: data.quant.id,
      kvDtype: data.kvDtype.id,
      contextLength: data.contextLength,
      concurrency: data.concurrency,
      totalTokens: data.totalTokens,
      weightsGb: data.weightsGb,
      kvPerTokenKb: data.kvPerTokenKb,
      kvCacheGb: data.kvCacheGb,
      overheadGb: data.overheadGb,
      totalGb: data.totalGb,
      vramGb: data.vramGb,
      headroomGb: data.headroomGb,
      utilizationPct: data.utilizationPct,
      verdict: data.verdict,
      verdictLabel: data.verdictLabel,
      maxContextAtVram: data.maxContextAtVram,
      bestQuantFitting: data.bestQuantFitting,
      gpuFits: data.gpuFits,
      quantTable: data.quantTable,
      contextTable: data.contextTable,
      suggestions: data.suggestions,
      reportText: data.reportText,
    };

    return ok(JSON.stringify(payload, null, 2), {
      weightsGb: data.weightsGb,
      kvCacheGb: data.kvCacheGb,
      totalGb: data.totalGb,
      vramGb: data.vramGb,
      verdict: data.verdict,
      maxContextAtVram: data.maxContextAtVram,
      gpuPresets: GPUS.length,
    });
  },
};
