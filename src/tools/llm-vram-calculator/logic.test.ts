import { describe, expect, it } from "vitest";
import {
  CONTEXT_TABLE_TOKENS,
  estimateVram,
  GPUS,
  gpuPresetVram,
  type KvDtypeId,
  kvPerTokenBytes,
  MAX_CONTEXT,
  MAX_HEAD_DIM,
  MAX_KV_HEADS,
  MAX_LAYERS,
  MODEL_IDS,
  MODELS,
  QUANT_IDS,
  QUANTS,
  type QuantId,
  SAMPLE_OPTIONS,
  type VramOptions,
  verdictFor,
} from "./logic";

function estimate(overrides: Partial<VramOptions> = {}) {
  const result = estimateVram({
    model: SAMPLE_OPTIONS.model,
    quant: SAMPLE_OPTIONS.quant,
    contextLength: SAMPLE_OPTIONS.contextLength,
    concurrency: SAMPLE_OPTIONS.concurrency,
    kvDtype: SAMPLE_OPTIONS.kvDtype,
    engine: SAMPLE_OPTIONS.engine,
    overheadGb: SAMPLE_OPTIONS.overheadGb,
    vramGb: SAMPLE_OPTIONS.vramGb,
    ...overrides,
  });
  if (!result.ok) throw new Error(result.error);
  return result.data;
}

describe("llm-vram-calculator logic", () => {
  it("computes Llama 3.1 8B Q4_K_M weights, KV cache, and total for 8K context", () => {
    const data = estimate();
    expect(MODELS["llama-3.1-8b"].paramsB).toBe(8.03);
    // 8.03e9 * 0.606 bytes / GiB = 4.53 GB
    expect(data.weightsGb).toBeCloseTo(4.53, 2);
    // 2 * 32 layers * 8 kv heads * 128 head dim * 2 bytes = 131072 bytes/token = 128 KB
    expect(kvPerTokenBytes(32, 8, 128, 2)).toBe(131_072);
    expect(data.kvPerTokenKb).toBe(128);
    expect(data.kvPerTokenMb).toBe(0.13);
    // 128 KB * 8192 tokens = 1 GiB
    expect(data.kvCacheGb).toBe(1);
    expect(data.overheadGb).toBe(0.5);
    expect(data.totalGb).toBeCloseTo(6.03, 2);
    expect(data.vramGb).toBe(8);
    expect(data.headroomGb).toBeCloseTo(1.97, 2);
    expect(data.verdict).toBe("fits");
    expect(data.verdictLabel).toBe("Fits comfortably");
    expect(data.utilizationPct).toBeCloseTo(75.42, 1);
    expect(data.bestQuantFitting).toBe("q6_k");
    expect(data.gpuFits).toHaveLength(GPUS.length);
    expect(data.contextTable).toHaveLength(CONTEXT_TABLE_TOKENS.length);
    expect(data.quantTable).toHaveLength(QUANT_IDS.length);
  });

  it("matches the Llama 3.1 70B Q4_K_M case: about 46 GB total and a 48 GB fit", () => {
    const data = estimate({
      model: "llama-3.1-70b",
      quant: "q4_k_m",
      contextLength: 8192,
      vramGb: 24,
    });
    // 70.6e9 * 0.606 / GiB = 39.85 GB
    expect(data.weightsGb).toBeCloseTo(39.85, 2);
    // 2 * 80 * 8 * 128 * 2 = 327680 bytes/token = 0.3125 MiB; 8192 tokens = 2.5 GiB
    expect(data.kvCacheGb).toBe(2.5);
    expect(data.totalGb).toBeCloseTo(42.85, 1);
    expect(data.verdict).toBe("exceeds");
    expect(data.vramGb).toBe(24);
    const gpu48 = data.gpuFits.find((row) => row.vramGb === 48);
    expect(gpu48?.verdict).toBe("tight");
    const gpu80 = data.gpuFits.find((row) => row.vramGb === 80);
    expect(gpu80?.verdict).toBe("fits");
    const gpu24 = data.gpuFits.find((row) => row.vramGb === 24);
    expect(gpu24?.verdict).toBe("exceeds");
    // With only 24 GB, even Q2_K weights plus 8K KV cache and overhead exceed the card.
    expect(data.bestQuantFitting).toBeNull();
    expect(data.maxContextAtVram).toBeNull();
    expect(data.suggestions.length).toBeGreaterThan(0);
    expect(data.reportText).toContain("LLM VRAM ESTIMATE");
    expect(data.reportText).toContain("Llama 3.1 70B (70.6 B params)");
    expect(data.reportText).toContain("Exceeds VRAM");
  });

  it("shows KV cache growth with context length and concurrency", () => {
    // Llama 3.1 8B FP16 KV: 1 GB at 8K, 2 GB at 16K, 4 GB at 32K, 8 GB at 64K, 16 GB at 128K.
    const rowAt = (tokens: number) =>
      estimate({ contextLength: tokens, vramGb: 24 }).contextTable.find(
        (row) => row.contextLength === tokens,
      );
    expect(rowAt(8192)?.kvCacheGb).toBe(1);
    expect(rowAt(16384)?.kvCacheGb).toBe(2);
    expect(rowAt(32768)?.kvCacheGb).toBe(4);
    expect(rowAt(65536)?.kvCacheGb).toBe(8);
    expect(rowAt(131072)?.kvCacheGb).toBe(16);

    const single = estimate({ contextLength: 8192, concurrency: 1, vramGb: 24 });
    const batched = estimate({ contextLength: 8192, concurrency: 4, vramGb: 24 });
    expect(batched.totalTokens).toBe(32768);
    expect(batched.kvCacheGb).toBeCloseTo(single.kvCacheGb * 4, 2);
    expect(batched.maxContextAtVram).toBeCloseTo((single.maxContextAtVram ?? 0) / 4, 0);

    // Q8_0 KV cache is about half of FP16 and Q4_0 is about a quarter.
    const q8 = estimate({ kvDtype: "q8_0", vramGb: 24 } as Partial<VramOptions>);
    const q4 = estimate({ kvDtype: "q4_0", vramGb: 24 } as Partial<VramOptions>);
    expect(q8.kvCacheGb).toBeCloseTo(0.53, 2);
    expect(q4.kvCacheGb).toBeCloseTo(0.28, 2);
  });

  it("produces quant and GPU fit tables with monotonic weight sizes", () => {
    const data = estimate({
      model: "qwen2.5-coder-32b",
      quant: "q4_k_m",
      contextLength: 16384,
      vramGb: 24,
    });
    const weightByQuant = Object.fromEntries(
      data.quantTable.map((row) => [row.quantId, row.weightsGb]),
    );
    expect(weightByQuant.fp16).toBeGreaterThan(weightByQuant.q8_0);
    expect(weightByQuant.q8_0).toBeGreaterThan(weightByQuant.fp8);
    expect(weightByQuant.fp8).toBeGreaterThan(weightByQuant.q6_k);
    expect(weightByQuant.q4_k_m).toBeGreaterThan(weightByQuant.q4_0);
    expect(weightByQuant.q4_0).toBeGreaterThan(weightByQuant.iq4_xs);
    expect(weightByQuant.q3_k_m).toBeGreaterThan(weightByQuant.q2_k);
    // 32.8 B at FP16 is about 61 GB, so only small quants fit 24 GB.
    expect(weightByQuant.fp16).toBeCloseTo(61.1, 1);
    // Q4_K_M on 24 GB at 16K context is a tight fit (96%), while larger quants exceed it.
    expect(data.verdict).toBe("tight");
    expect(data.bestQuantFitting).toBe("q4_k_m");
    const fits = data.quantTable.filter((row) => row.fits).map((row) => row.quantId);
    expect(fits).toContain("q4_k_m");
    expect(fits).not.toContain("q8_0");

    // GPU table verdicts follow the total size.
    for (const row of data.gpuFits) {
      expect(row.verdict).toBe(verdictFor(data.totalGb, row.vramGb));
    }
    expect(gpuPresetVram("24gb")).toBe(24);
    expect(gpuPresetVram("nope")).toBeNull();
  });

  it("supports every model preset, quant, KV type, and custom architecture", () => {
    for (const model of MODEL_IDS) {
      if (model === "custom") continue;
      for (const quant of QUANT_IDS as readonly QuantId[]) {
        const result = estimateVram({
          model,
          quant,
          contextLength: 4096,
          vramGb: 24,
        });
        expect(result.ok, `${model} ${quant}`).toBe(true);
      }
    }
    for (const kvDtype of ["fp16", "q8_0", "q4_0"] as readonly KvDtypeId[]) {
      expect(
        estimateVram({ model: "mistral-7b", quant: "q4_k_m", contextLength: 4096, kvDtype }).ok,
      ).toBe(true);
    }
    for (const q of QUANT_IDS) {
      expect(QUANTS[q].bytesPerParam).toBeGreaterThan(0);
      expect(QUANTS[q].bytesPerParam).toBeLessThanOrEqual(2);
    }

    const custom = estimate({
      model: "custom",
      custom: { paramsB: 13.5, layers: 40, kvHeads: 8, headDim: 128 },
      quant: "q4_k_m",
      contextLength: 4096,
      vramGb: 12,
    });
    expect(custom.arch.label).toBe("Custom architecture");
    expect(custom.weightsGb).toBeCloseTo((13.5e9 * 0.606) / 1024 ** 3, 2);
    // 2 * 40 * 8 * 128 * 2 = 163840 bytes/token
    expect(custom.kvPerTokenKb).toBe(160);
    expect(custom.kvCacheGb).toBeCloseTo((163_840 * 4096) / 1024 ** 3, 1);

    // Gemma 2 9B uses a wider 256-dim head, so its KV cache is bigger than Llama 3.1 8B's.
    const gemma = estimate({ model: "gemma-2-9b", contextLength: 8192 });
    const llama = estimate({ model: "llama-3.1-8b", contextLength: 8192 });
    expect(gemma.kvCacheGb).toBeGreaterThan(llama.kvCacheGb);

    // vLLM preset overhead is 1.5 GB when overheadGb is omitted.
    const vllm = estimateVram({
      model: "llama-3.1-8b",
      quant: "q4_k_m",
      contextLength: 8192,
      engine: "vllm",
    });
    expect(vllm.ok).toBe(true);
    if (vllm.ok) expect(vllm.data.overheadGb).toBe(1.5);
  });

  it("reports tight fits and still returns useful output for boundary configs", () => {
    // 7B Q4_K_M on 8 GB with 24K context leaves less than 15% headroom.
    const tight = estimate({
      model: "mistral-7b",
      quant: "q4_k_m",
      contextLength: 24576,
      vramGb: 8,
    });
    expect(tight.verdict).toBe("tight");
    expect(tight.verdictLabel).toBe("Tight fit");
    expect(tight.suggestions.join(" ")).toContain("headroom");

    const exact = estimate({ model: "llama-3.2-1b", quant: "q2_k", contextLength: 128, vramGb: 4 });
    expect(exact.verdict).toBe("fits");
    expect(exact.maxContextAtVram).toBeGreaterThan(0);

    const big = estimate({
      model: "qwen2.5-72b",
      quant: "fp16",
      contextLength: MAX_CONTEXT,
      vramGb: 80,
    });
    expect(big.verdict).toBe("exceeds");
    expect(big.totalGb).toBeGreaterThan(700);
    expect(big.maxContextAtVram).toBeNull();
    expect(big.reportText).toContain("NOTES");

    // Weights fit 24 GB but the long context pushes the total over; the report prints max context.
    const longContext = estimate({
      model: "qwen2.5-32b",
      quant: "q4_k_m",
      contextLength: 32768,
      vramGb: 24,
    });
    expect(longContext.verdict).toBe("exceeds");
    expect(longContext.maxContextAtVram).not.toBeNull();
    expect(longContext.reportText).toContain("Max context per sequence inside 24 GB");
  });

  it("rejects malformed, missing, and out-of-range input", () => {
    const badParams = estimateVram({
      model: "custom",
      custom: { paramsB: 0, layers: 32, kvHeads: 8, headDim: 128 },
      quant: "q4_k_m",
      contextLength: 4096,
    });
    expect(badParams.ok).toBe(false);
    if (!badParams.ok) expect(badParams.field).toBe("paramsB");

    const missingCustom = estimateVram({
      model: "custom",
      quant: "q4_k_m",
      contextLength: 4096,
    });
    expect(missingCustom.ok).toBe(false);
    if (!missingCustom.ok) expect(missingCustom.field).toBe("custom");

    const badLayers = estimateVram({
      model: "custom",
      custom: { paramsB: 8, layers: MAX_LAYERS + 1, kvHeads: 8, headDim: 128 },
      quant: "q4_k_m",
      contextLength: 4096,
    });
    expect(badLayers.ok).toBe(false);
    if (!badLayers.ok) expect(badLayers.field).toBe("layers");

    const badHeads = estimateVram({
      model: "custom",
      custom: { paramsB: 8, layers: 32, kvHeads: MAX_KV_HEADS + 1, headDim: 128 },
      quant: "q4_k_m",
      contextLength: 4096,
    });
    expect(badHeads.ok).toBe(false);
    if (!badHeads.ok) expect(badHeads.field).toBe("kvHeads");

    const badHeadDim = estimateVram({
      model: "custom",
      custom: { paramsB: 8, layers: 32, kvHeads: 8, headDim: MAX_HEAD_DIM + 1 },
      quant: "q4_k_m",
      contextLength: 4096,
    });
    expect(badHeadDim.ok).toBe(false);
    if (!badHeadDim.ok) expect(badHeadDim.field).toBe("headDim");

    const badContext = estimateVram({
      model: "llama-3.1-8b",
      quant: "q4_k_m",
      contextLength: 64,
    });
    expect(badContext.ok).toBe(false);
    if (!badContext.ok) expect(badContext.field).toBe("contextLength");

    const fractionalContext = estimateVram({
      model: "llama-3.1-8b",
      quant: "q4_k_m",
      contextLength: 8192.5,
    });
    expect(fractionalContext.ok).toBe(false);

    const badConcurrency = estimateVram({
      model: "llama-3.1-8b",
      quant: "q4_k_m",
      contextLength: 8192,
      concurrency: 0,
    });
    expect(badConcurrency.ok).toBe(false);
    if (!badConcurrency.ok) expect(badConcurrency.field).toBe("concurrency");

    const badOverhead = estimateVram({
      model: "llama-3.1-8b",
      quant: "q4_k_m",
      contextLength: 8192,
      overheadGb: -1,
    });
    expect(badOverhead.ok).toBe(false);
    if (!badOverhead.ok) expect(badOverhead.field).toBe("overheadGb");

    const badVram = estimateVram({
      model: "llama-3.1-8b",
      quant: "q4_k_m",
      contextLength: 8192,
      vramGb: 0,
    });
    expect(badVram.ok).toBe(false);
    if (!badVram.ok) expect(badVram.field).toBe("vramGb");

    const badModel = estimateVram({
      model: "not-a-model" as VramOptions["model"],
      quant: "q4_k_m",
      contextLength: 8192,
    });
    expect(badModel.ok).toBe(false);
    if (!badModel.ok) expect(badModel.field).toBe("model");

    const badQuant = estimateVram({
      model: "llama-3.1-8b",
      quant: "q9_9" as VramOptions["quant"],
      contextLength: 8192,
    });
    expect(badQuant.ok).toBe(false);
    if (!badQuant.ok) expect(badQuant.field).toBe("quant");

    const badKv = estimateVram({
      model: "llama-3.1-8b",
      quant: "q4_k_m",
      contextLength: 8192,
      kvDtype: "int3" as KvDtypeId,
    });
    expect(badKv.ok).toBe(false);
    if (!badKv.ok) expect(badKv.field).toBe("kvDtype");

    const nanContext = estimateVram({
      model: "llama-3.1-8b",
      quant: "q4_k_m",
      contextLength: Number.NaN,
    });
    expect(nanContext.ok).toBe(false);
  });

  it("formats a deterministic report with Unicode model labels", () => {
    const data = estimate({
      model: "custom",
      custom: { paramsB: 7.5, layers: 32, kvHeads: 8, headDim: 128 },
      quant: "q4_k_m",
      contextLength: 32768,
      vramGb: 16,
    });
    expect(data.reportText).toContain("CONTEXT LENGTH VS VRAM");
    expect(data.reportText).toContain("QUANTIZATION COMPARISON AT 32,768 TOKENS ON 16 GB");
    expect(data.reportText).toContain("GPU FIT");
    expect(data.reportText).toContain("KB per token");
    const again = estimate({
      model: "custom",
      custom: { paramsB: 7.5, layers: 32, kvHeads: 8, headDim: 128 },
      quant: "q4_k_m",
      contextLength: 32768,
      vramGb: 16,
    });
    expect(again.reportText).toBe(data.reportText);
  });
});
