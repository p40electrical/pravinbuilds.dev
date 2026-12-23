import { describe, expect, it } from "vitest";
import {
  COMMERCIAL_REVENUE_THRESHOLD_USD,
  CONTEXT_WINDOW_TOKENS,
  calculateMistral5Plan,
  computeApiCost,
  DEFAULT_INPUT,
  evaluateLicense,
  GPU_OPTIONS,
  MODELS,
  SAMPLE_INPUT,
} from "./logic";

describe("mistral 5 deployment sizing", () => {
  it("sizes Nano on a single H100 and reports tight KV headroom", () => {
    const response = calculateMistral5Plan({ ...DEFAULT_INPUT });

    expect(response.ok).toBe(true);
    if (response.ok) {
      const { deployment } = response.data;
      expect(deployment.gpu.id).toBe("nano-1xh100");
      expect(deployment.totalVramGiB).toBe(80);
      expect(deployment.weightsGiB).toBe(58);
      expect(deployment.kvHeadroomGiB).toBeCloseTo(14, 5);
      expect(deployment.fits).toBe(true);
      expect(deployment.serveCommand).toContain("NemoChonk-Nano-95B-A7B-Preview");
      expect(deployment.serveCommand).toContain("--max-model-len 1048576");
      expect(deployment.serveCommand).not.toContain("--tensor-parallel-size");
      expect(deployment.warnings.some((w) => w.includes("KV cache headroom"))).toBe(true);
    }
  });

  it("generates a tensor-parallel vLLM command for Flash on 8x H100", () => {
    const response = calculateMistral5Plan({
      ...SAMPLE_INPUT,
      gpu: "flash-8xh100",
      maxModelLen: 131_072,
    });

    expect(response.ok).toBe(true);
    if (response.ok) {
      const { deployment } = response.data;
      expect(deployment.tensorParallel).toBe(8);
      expect(deployment.totalVramGiB).toBe(640);
      expect(deployment.kvHeadroomGiB).toBeCloseTo(335, 5);
      expect(deployment.serveCommand).toContain("--tensor-parallel-size 8");
      expect(deployment.serveCommand).toContain("--max-model-len 131072");
      expect(deployment.serveCommand).toContain("--enable-auto-tool-choice");
    }
  });

  it("flags Flash on 2x B200 as the minimum with a Blackwell build note", () => {
    const response = calculateMistral5Plan({ ...SAMPLE_INPUT, gpu: "flash-2xb200" });

    expect(response.ok).toBe(true);
    if (response.ok) {
      const { deployment } = response.data;
      expect(deployment.fits).toBe(true);
      expect(deployment.kvHeadroomGiB).toBeCloseTo(83, 5);
      expect(deployment.warnings.some((w) => w.includes("minimum"))).toBe(true);
      expect(deployment.warnings.some((w) => w.includes("Blackwell"))).toBe(true);
    }
  });
});

describe("mistral 5 1M-context API costs", () => {
  it("prices a 1M-input Flash request with 50% cached input", () => {
    const flash = MODELS.flash;
    const result = computeApiCost(
      flash,
      {
        requestsPerDay: 10,
        inputTokens: 1_000_000,
        outputTokens: 0,
        cachedInputSharePct: 50,
        gpuHourlyRate: 2.5,
      },
      1_000,
    );

    // 0.5M uncached * $0.21/M = $0.105, 0.5M cached * $0.025/M = $0.0125
    expect(result.perRequestUsd).toBeCloseTo(0.1175, 8);
    expect(result.monthlyUsd).toBeCloseTo(35.25, 6);
    expect(result.cacheSavingsPerRequestUsd).toBeCloseTo(0.0925, 8);
    expect(result.blendedInputPerMUsd).toBeCloseTo(0.1175, 8);
    expect(result.monthlyCheaper).toBe("api");
    expect(result.breakEvenRequestsPerDay).toBeCloseTo(1000 / 30 / 0.1175, 4);
  });

  it("charges Nano output tokens at $0.30 per million", () => {
    const nano = MODELS.nano;
    const result = computeApiCost(
      nano,
      {
        requestsPerDay: 1_000,
        inputTokens: 1_000,
        outputTokens: 256_000,
        cachedInputSharePct: 0,
        gpuHourlyRate: 2.5,
      },
      0,
    );

    expect(result.outputCostUsd).toBeCloseTo(0.0768, 8);
    expect(result.perRequestUsd).toBeCloseTo(0.0768 + 0.000105, 8);
    expect(result.monthlyUsd).toBeCloseTo((0.0768 + 0.000105) * 1_000 * 30, 6);
  });

  it("rejects input plus output over the 1M-token window and oversized output", () => {
    const overWindow = calculateMistral5Plan({
      ...SAMPLE_INPUT,
      inputTokens: 900_000,
      outputTokens: 200_000,
    });
    expect(overWindow.ok).toBe(false);
    if (!overWindow.ok) {
      expect(overWindow.field).toBe("inputTokens");
      expect(overWindow.error).toContain("1M-token window");
    }

    const tooMuchOutput = calculateMistral5Plan({ ...SAMPLE_INPUT, outputTokens: 262_145 });
    expect(tooMuchOutput.ok).toBe(false);
    if (!tooMuchOutput.ok) expect(tooMuchOutput.field).toBe("outputTokens");
  });

  it("rejects malformed numbers, empty fields, and NaN", () => {
    const cases = [
      { field: "requestsPerDay", patch: { requestsPerDay: 0 } },
      { field: "requestsPerDay", patch: { requestsPerDay: Number.NaN } },
      { field: "inputTokens", patch: { inputTokens: -5 } },
      { field: "cachedInputSharePct", patch: { cachedInputSharePct: 101 } },
      { field: "gpuHourlyRate", patch: { gpuHourlyRate: -1 } },
      { field: "revenueUsd", patch: { revenueUsd: Number.POSITIVE_INFINITY } },
      { field: "maxModelLen", patch: { maxModelLen: 512 } },
    ] as const;

    for (const testCase of cases) {
      const response = calculateMistral5Plan({ ...SAMPLE_INPUT, ...testCase.patch });
      expect(response.ok, testCase.field).toBe(false);
      if (!response.ok) expect(response.field, testCase.field).toBe(testCase.field);
    }
  });

  it("rejects a GPU option from the other model and unknown values", () => {
    const mismatch = calculateMistral5Plan({ ...SAMPLE_INPUT, model: "nano", gpu: "flash-4xh200" });
    expect(mismatch.ok).toBe(false);
    if (!mismatch.ok) expect(mismatch.field).toBe("gpu");

    const malformedModel = calculateMistral5Plan({
      ...SAMPLE_INPUT,
      model: "mistral-5-über" as typeof SAMPLE_INPUT.model,
    });
    expect(malformedModel.ok).toBe(false);
    if (!malformedModel.ok) expect(malformedModel.field).toBe("model");
  });
});

describe("mistral 5 modified MIT license checks", () => {
  it("allows a sub-$1B end-user company", () => {
    const result = evaluateLicense({
      revenueUsd: 999_000_000,
      operatesMaas: false,
      evaluationOnly: false,
    });
    expect(result.status).toBe("open-license-ok");
    expect(result.label).toContain("Allowed");
  });

  it("treats exactly $1B as allowed because the clause triggers above $1 billion", () => {
    const atThreshold = evaluateLicense({
      revenueUsd: COMMERCIAL_REVENUE_THRESHOLD_USD,
      operatesMaas: false,
      evaluationOnly: false,
    });
    expect(atThreshold.status).toBe("open-license-ok");

    const justAbove = evaluateLicense({
      revenueUsd: COMMERCIAL_REVENUE_THRESHOLD_USD + 1,
      operatesMaas: false,
      evaluationOnly: false,
    });
    expect(justAbove.status).toBe("commercial-license-required");
    expect(justAbove.reasons.some((r) => r.includes("$1 billion"))).toBe(true);
  });

  it("requires a commercial license for any Model-as-a-Service business, even at $0 revenue", () => {
    const result = evaluateLicense({ revenueUsd: 0, operatesMaas: true, evaluationOnly: false });
    expect(result.status).toBe("commercial-license-required");
    expect(result.reasons.some((r) => r.includes("Model-as-a-Service"))).toBe(true);
    expect(result.reasons.some((r) => r.includes("revenue"))).toBe(false);
  });

  it("applies the Section 3 evaluation exemption and lists both triggers when present", () => {
    const evaluation = evaluateLicense({
      revenueUsd: 5_000_000_000,
      operatesMaas: true,
      evaluationOnly: true,
    });
    expect(evaluation.status).toBe("evaluation-exempt");

    const both = evaluateLicense({
      revenueUsd: 5_000_000_000,
      operatesMaas: true,
      evaluationOnly: false,
    });
    expect(both.status).toBe("commercial-license-required");
    expect(both.reasons).toHaveLength(2);
  });

  it("writes a complete report with the Unicode model pricing and license verdict", () => {
    const response = calculateMistral5Plan({ ...SAMPLE_INPUT, revenueUsd: 2_000_000_000 });
    expect(response.ok).toBe(true);
    if (response.ok) {
      const report = response.data.reportText;
      expect(report).toContain("MISTRAL 5 GPU & API COST PLAN");
      expect(report).toContain("DEPLOYMENT SIZING");
      expect(report).toContain("VLLM SERVE COMMAND");
      expect(report).toContain("1M-CONTEXT API COST ESTIMATE");
      expect(report).toContain("Commercial license required");
      expect(report).toContain("--tensor-parallel-size 4");
      expect(report).toContain("Not legal advice");
    }
  });

  it("has GPU options for every supported model", () => {
    expect(GPU_OPTIONS.filter((option) => option.model === "nano").length).toBeGreaterThanOrEqual(
      3,
    );
    expect(GPU_OPTIONS.some((option) => option.id === "flash-8xh100")).toBe(true);
    expect(CONTEXT_WINDOW_TOKENS).toBe(1_048_576);
  });
});
