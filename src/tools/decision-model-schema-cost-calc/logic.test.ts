import { describe, expect, it } from "vitest";
import {
  analyzeDecisionSpec,
  DEFAULT_CALLS_PER_DAY,
  DEFAULT_OUTPUT_TOKENS,
  estimateTokens,
  MAX_SPEC_CHARS,
  MODEL_PRESETS,
  SAMPLE_SPEC,
} from "./logic";

const BASE_OPTIONS = {
  modelId: "gemini-decision-2",
  endpoint: "gemini" as const,
  callsPerDay: 10_000,
  outputTokensPerCall: 80,
  measuredInputTokens: null,
};

describe("decision-model-schema-cost-calc logic", () => {
  it("builds a Gemini Decisions request and typed answer schema from the sample spec", () => {
    const result = analyzeDecisionSpec(SAMPLE_SPEC, BASE_OPTIONS);

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const request = JSON.parse(result.requestJson) as {
      model: string;
      input: string;
      state?: string;
      questions: Record<string, Record<string, unknown>>;
    };
    expect(request.model).toBe("gemini-decision-2");
    expect(request.input).toContain("blue mug");
    expect(request.state).toBeUndefined();
    expect(request.questions.is_damaged.type).toBe("noul");
    expect(request.questions.is_damaged.criteria).toEqual({
      true_description: "The customer says the item arrived cracked, broken, or defective.",
      false_description:
        "The customer reports a non-damage issue such as a late delivery or wrong color.",
    });
    expect(Object.keys(request.questions.queue.criteria as Record<string, string>)).toEqual([
      "billing",
      "replacements",
      "general",
    ]);
    expect(request.questions.urgency.criteria).toHaveLength(3);

    expect(result.answerSchema.$schema).toBe("https://json-schema.org/draft/2020-12/schema");
    const answers = result.answerSchema.properties as {
      answers: { required: string[]; properties: Record<string, Record<string, unknown>> };
    };
    expect(answers.answers.required).toEqual(["is_damaged", "queue", "urgency"]);
    expect(answers.answers.properties.is_damaged.required).toEqual(["type", "noul", "confidence"]);
    expect(answers.answers.properties.queue.required).toEqual([
      "type",
      "choice",
      "probabilities",
      "confidence",
    ]);
    expect(result.stats).toMatchObject({ questionCount: 3, choiceOptions: 3, scoreLevels: 3 });
  });

  it("switches to the OpenRouter envelope and maps noul criteria keys", () => {
    const result = analyzeDecisionSpec(SAMPLE_SPEC, {
      ...BASE_OPTIONS,
      modelId: "typesafe/jev-1.14",
      endpoint: "openrouter",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const request = JSON.parse(result.requestJson) as {
      model: string;
      state: string;
      input?: string;
      questions: { is_damaged: { criteria: Record<string, string> } };
    };
    expect(request.model).toBe("typesafe/jev-1.14");
    expect(request.state).toContain("blue mug");
    expect(request.input).toBeUndefined();
    expect(request.questions.is_damaged.criteria).toEqual({
      true: "The customer says the item arrived cracked, broken, or defective.",
      false: "The customer reports a non-damage issue such as a late delivery or wrong color.",
    });
  });

  it("prices Gemini Decision 2 and the standard LLM baseline with shared input billed once", () => {
    const spec = JSON.stringify({
      state: "x".repeat(4_000),
      questions: {
        route: {
          type: "choice",
          instructions: "Route.",
          criteria: { a: "Option A.", b: "Option B." },
        },
      },
    });
    const result = analyzeDecisionSpec(spec, BASE_OPTIONS);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { costs } = result;
    expect(costs.estimatedInputTokens).toBe(costs.inputTokensPerCall);
    expect(costs.stateTokens).toBe(1_000);
    expect(costs.inputTokensPerCall).toBe(1_000 + costs.questionTokens + 16);
    expect(costs.costPerCallUSD).toBeCloseTo((costs.inputTokensPerCall / 1_000_000) * 0.1, 12);
    expect(costs.baselinePerCallUSD).toBeCloseTo(
      (costs.inputTokensPerCall / 1_000_000) * 0.25 + (80 / 1_000_000) * 1.5,
      12,
    );
    expect(costs.costPerMonthUSD).toBeCloseTo(costs.costPerCallUSD * 10_000 * 30, 12);
    expect(costs.savingsPct).toBeGreaterThan(0);
    expect(costs.rows).toHaveLength(MODEL_PRESETS.length);
    expect(result.costReport).toContain("Gemini Decision 2");
    expect(result.costReport).toContain("Gemini 3.1 Flash Lite");
    expect(result.costReport).toContain("Per month:");
  });

  it("uses a measured input token override instead of the heuristic", () => {
    const result = analyzeDecisionSpec(SAMPLE_SPEC, {
      ...BASE_OPTIONS,
      measuredInputTokens: 1_000,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.costs.inputTokensPerCall).toBe(1_000);
    expect(result.costs.costPerCallUSD).toBeCloseTo(0.0001, 12);
    expect(result.costs.costPerMonthUSD).toBeCloseTo(30, 10);
    expect(result.warnings[0]).toContain("measured input count");
  });

  it("rejects empty, malformed, and non-object specs with useful locations", () => {
    const empty = analyzeDecisionSpec("   ", BASE_OPTIONS);
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.error).toContain("Paste a decision spec");

    const malformed = analyzeDecisionSpec(
      '{\n  "state": "x",\n  "questions": {,}\n}',
      BASE_OPTIONS,
    );
    expect(malformed.ok).toBe(false);
    if (!malformed.ok) {
      expect(malformed.error).toContain("Invalid JSON");
      expect(malformed.line).toBeGreaterThan(1);
    }

    const arraySpec = analyzeDecisionSpec("[]", BASE_OPTIONS);
    expect(arraySpec.ok).toBe(false);

    const unknown = analyzeDecisionSpec(
      JSON.stringify({ state: "x", model: "gemini-decision-2", questions: {} }),
      BASE_OPTIONS,
    );
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) expect(unknown.error).toContain('Unknown top-level field "model"');
  });

  it("validates question types, criteria shapes, and option bounds with line and column", () => {
    const badType = analyzeDecisionSpec(
      JSON.stringify({ state: "x", questions: { q: { type: "extract_text", instructions: "x" } } }),
      BASE_OPTIONS,
    );
    expect(badType.ok).toBe(false);
    if (!badType.ok) expect(badType.error).toContain('Use "noul" (yes/no), "choice", or "score"');

    const oneChoice = analyzeDecisionSpec(
      JSON.stringify({
        state: "x",
        questions: { q: { type: "choice", instructions: "Pick", criteria: { only: "One" } } },
      }),
      BASE_OPTIONS,
    );
    expect(oneChoice.ok).toBe(false);
    if (!oneChoice.ok) expect(oneChoice.error).toContain("between 2 and 255 options");

    const oneLevel = analyzeDecisionSpec(
      JSON.stringify({
        state: "x",
        questions: { q: { type: "score", instructions: "Rate", criteria: ["Only"] } },
      }),
      BASE_OPTIONS,
    );
    expect(oneLevel.ok).toBe(false);
    if (!oneLevel.ok) expect(oneLevel.error).toContain("between 2 and 255 rubric levels");

    const badNoul = analyzeDecisionSpec(
      '{\n  "state": "x",\n  "questions": {\n    "q": {\n      "type": "noul",\n      "instructions": "Did it break?",\n      "criteria": { "true": "It broke." }\n    }\n  }\n}',
      BASE_OPTIONS,
    );
    expect(badNoul.ok).toBe(false);
    if (!badNoul.ok) {
      expect(badNoul.error).toContain('unknown noul criteria field "true"');
      expect(badNoul.line).toBe(4);
    }

    const missingInstructions = analyzeDecisionSpec(
      JSON.stringify({ state: "x", questions: { q: { type: "noul", instructions: "  " } } }),
      BASE_OPTIONS,
    );
    expect(missingInstructions.ok).toBe(false);
    if (!missingInstructions.ok) expect(missingInstructions.error).toContain("non-empty string");
  });

  it("blocks mismatched endpoint/model pairs and context overflow", () => {
    const mismatch = analyzeDecisionSpec(SAMPLE_SPEC, {
      ...BASE_OPTIONS,
      modelId: "nvidia/nemotron-3.5-decision-8b",
      endpoint: "gemini",
    });
    expect(mismatch.ok).toBe(false);
    if (!mismatch.ok) expect(mismatch.error).toContain("OpenRouter endpoint");

    const big = analyzeDecisionSpec(
      JSON.stringify({
        state: "€".repeat(43_700),
        questions: { q: { type: "noul", instructions: "Is it true?" } },
      }),
      { ...BASE_OPTIONS, modelId: "microsoft/microsoft-decision-1.1", endpoint: "openrouter" },
    );
    expect(big.ok).toBe(false);
    if (!big.ok) expect(big.error).toContain("32,768-token context limit");

    const badCalls = analyzeDecisionSpec(SAMPLE_SPEC, { ...BASE_OPTIONS, callsPerDay: -1 });
    expect(badCalls.ok).toBe(false);
    if (!badCalls.ok) expect(badCalls.error).toContain("Calls per day");
  });

  it("handles Unicode state, 255-level rubrics, and oversized input without throwing", () => {
    const spec = JSON.stringify({
      state: "お客様は返金を希望しています。Café — 返品 📦".repeat(20),
      questions: {
        level: {
          type: "score",
          instructions: "Rate the urgency.",
          criteria: Array.from({ length: 255 }, (_, index) => `Level ${index}: 説明`),
        },
      },
    });
    const result = analyzeDecisionSpec(spec, BASE_OPTIONS);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.stats.scoreLevels).toBe(255);
      expect(result.requestJson).toContain("お客様");
    }

    const tooManyLevels = analyzeDecisionSpec(
      JSON.stringify({
        state: "x",
        questions: {
          level: {
            type: "score",
            instructions: "Rate.",
            criteria: Array.from({ length: 256 }, (_, index) => `L${index}`),
          },
        },
      }),
      BASE_OPTIONS,
    );
    expect(tooManyLevels.ok).toBe(false);

    const oversized = analyzeDecisionSpec(
      `{"state":"${"a".repeat(MAX_SPEC_CHARS)}"}`,
      BASE_OPTIONS,
    );
    expect(oversized.ok).toBe(false);
    if (!oversized.ok) expect(oversized.error).toContain("characters; keep it under");
  });

  it("estimates tokens deterministically and keeps default options stable", () => {
    expect(estimateTokens("")).toBe(0);
    expect(estimateTokens("abcd")).toBe(1);
    expect(estimateTokens("éé")).toBe(1);
    expect(estimateTokens("hello world")).toBe(3);
    expect(estimateTokens("hello world")).toBe(estimateTokens("hello world"));

    const first = analyzeDecisionSpec(SAMPLE_SPEC, {});
    const second = analyzeDecisionSpec(SAMPLE_SPEC, {});
    expect(first.ok && second.ok).toBe(true);
    if (first.ok && second.ok) {
      expect(first.requestJson).toBe(second.requestJson);
      expect(first.costReport).toBe(second.costReport);
      expect(first.costs.callsPerDay).toBe(DEFAULT_CALLS_PER_DAY);
      expect(first.costs.outputTokensPerCall).toBe(DEFAULT_OUTPUT_TOKENS);
    }
  });
});
