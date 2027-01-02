import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { toolDefinition } from "./mcp";

interface ParsedPayload {
  model: { id: string; paramsB: number; layers: number; kvHeads: number; headDim: number };
  quant: string;
  kvDtype: string;
  totalTokens: number;
  weightsGb: number;
  kvCacheGb: number;
  overheadGb: number;
  totalGb: number;
  vramGb: number;
  verdict: string;
  maxContextAtVram: number | null;
  bestQuantFitting: string | null;
  gpuFits: { vramGb: number; verdict: string }[];
  quantTable: { quantId: string; fits: boolean }[];
  contextTable: { contextLength: number; kvCacheGb: number }[];
  reportText: string;
}

describe("llm-vram-calculator MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "llm-vram-calculator")).toEqual([]);
  });

  it("returns the Llama 3.1 8B Q4_K_M breakdown at 8K context", async () => {
    const result = await toolDefinition.execute({});
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const parsed = JSON.parse(result.data) as ParsedPayload;
    expect(parsed.model.id).toBe("llama-3.1-8b");
    expect(parsed.quant).toBe("q4_k_m");
    expect(parsed.totalTokens).toBe(8192);
    expect(parsed.weightsGb).toBeCloseTo(4.53, 2);
    expect(parsed.kvCacheGb).toBe(1);
    expect(parsed.overheadGb).toBe(0.5);
    expect(parsed.totalGb).toBeCloseTo(6.03, 2);
    expect(parsed.verdict).toBe("fits");
    expect(parsed.bestQuantFitting).toBe("q6_k");
    expect(parsed.gpuFits).toHaveLength(9);
    expect(parsed.quantTable).toHaveLength(10);
    expect(parsed.contextTable).toHaveLength(7);
    expect(parsed.reportText).toContain("LLM VRAM ESTIMATE");
    expect(result.stats?.totalGb).toBeCloseTo(6.03, 2);
  });

  it("supports engine defaults, KV cache types, batching, and custom models", async () => {
    const vllm = await toolDefinition.execute({
      model: "llama-3.1-70b",
      quant: "q4_k_m",
      contextLength: 8192,
      vramGb: 24,
      engine: "vllm",
    });
    expect(vllm.ok).toBe(true);
    if (vllm.ok) {
      const parsed = JSON.parse(vllm.data) as ParsedPayload;
      expect(parsed.overheadGb).toBe(1.5);
      expect(parsed.weightsGb).toBeCloseTo(39.85, 2);
      expect(parsed.verdict).toBe("exceeds");
      expect(parsed.bestQuantFitting).toBeNull();
      expect(parsed.maxContextAtVram).toBeNull();
      const gpu80 = parsed.gpuFits.find((row) => row.vramGb === 80);
      expect(gpu80?.verdict).toBe("fits");
    }

    const batched = await toolDefinition.execute({
      model: "llama-3.1-8b",
      quant: "q4_k_m",
      contextLength: 8192,
      concurrency: 4,
      kvDtype: "q8_0",
      overheadGb: 0.5,
      vramGb: 24,
    });
    expect(batched.ok).toBe(true);
    if (batched.ok) {
      const parsed = JSON.parse(batched.data) as ParsedPayload;
      expect(parsed.totalTokens).toBe(32768);
      expect(parsed.kvDtype).toBe("q8_0");
      expect(parsed.kvCacheGb).toBeCloseTo(2.13, 2);
      expect(parsed.maxContextAtVram).toBeGreaterThan(0);
    }

    const custom = await toolDefinition.execute({
      model: "custom",
      paramsB: "13.5",
      layers: 40,
      kvHeads: 8,
      headDim: 128,
      quant: "q4_k_m",
      contextLength: 4096,
      vramGb: 12,
    });
    expect(custom.ok).toBe(true);
    if (custom.ok) {
      const parsed = JSON.parse(custom.data) as ParsedPayload;
      expect(parsed.model.paramsB).toBe(13.5);
      expect(parsed.model.layers).toBe(40);
      expect(parsed.weightsGb).toBeCloseTo(7.62, 2);
    }
  });

  it("rejects malformed, missing, and oversized input", async () => {
    const nonObject = await toolDefinition.execute(null);
    expect(nonObject.ok).toBe(false);

    const badModel = await toolDefinition.execute({ model: "gpt-99" });
    expect(badModel.ok).toBe(false);
    if (!badModel.ok) expect(badModel.field).toBe("model");

    const badQuant = await toolDefinition.execute({ quant: "q9_9" });
    expect(badQuant.ok).toBe(false);
    if (!badQuant.ok) expect(badQuant.field).toBe("quant");

    const badKv = await toolDefinition.execute({ kvDtype: "fp8" });
    expect(badKv.ok).toBe(false);
    if (!badKv.ok) expect(badKv.field).toBe("kvDtype");

    const missingCustom = await toolDefinition.execute({ model: "custom" });
    expect(missingCustom.ok).toBe(false);
    if (!missingCustom.ok) expect(missingCustom.field).toBe("paramsB");

    const zeroContext = await toolDefinition.execute({ contextLength: 0 });
    expect(zeroContext.ok).toBe(false);
    if (!zeroContext.ok) expect(zeroContext.field).toBe("contextLength");

    const hugeVram = await toolDefinition.execute({ vramGb: 100_000 });
    expect(hugeVram.ok).toBe(false);
    if (!hugeVram.ok) expect(hugeVram.field).toBe("vramGb");

    const badOverhead = await toolDefinition.execute({ overheadGb: "not-a-number" });
    expect(badOverhead.ok).toBe(false);
    if (!badOverhead.ok) expect(badOverhead.field).toBe("overheadGb");

    const oversized = await toolDefinition.execute({
      model: "custom",
      paramsB: "8",
      layers: 32,
      kvHeads: 8,
      headDim: 128,
      unknown: "x".repeat(toolDefinition.maxInputBytes + 1),
    });
    expect(oversized.ok).toBe(false);
  });
});
