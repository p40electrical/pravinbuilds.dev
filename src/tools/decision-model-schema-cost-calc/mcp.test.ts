import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { SAMPLE_SPEC } from "./logic";
import { toolDefinition } from "./mcp";

describe("decision-model-schema-cost-calc MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "decision-model-schema-cost-calc")).toEqual(
      [],
    );
  });

  it("returns request, answer schema, and cost summary", async () => {
    const result = await toolDefinition.execute({
      spec: SAMPLE_SPEC,
      modelId: "gemini-decision-2",
      callsPerDay: 1_000,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      const parsed = JSON.parse(result.data) as {
        request: { model: string; input: string };
        answerSchema: { $schema: string };
        costs: { costPerMonthUSD: number; rows: unknown[] };
      };
      expect(parsed.request.model).toBe("gemini-decision-2");
      expect(parsed.request.input).toContain("blue mug");
      expect(parsed.answerSchema.$schema).toContain("2020-12");
      expect(parsed.costs.costPerMonthUSD).toBeGreaterThan(0);
      expect(parsed.costs.rows.length).toBeGreaterThan(3);
    }
  });

  it("reports malformed specs with field and line", async () => {
    const result = await toolDefinition.execute({ spec: '{"state": "x", "questions": }' });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.field).toBe("spec");
      expect(result.error).toContain("Invalid JSON");
    }
  });

  it("rejects an unknown model and oversized input", async () => {
    const unknown = await toolDefinition.execute({ spec: SAMPLE_SPEC, modelId: "nope" });
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) expect(unknown.field).toBe("modelId");

    const large = await toolDefinition.execute({
      spec: "x".repeat(toolDefinition.maxInputBytes + 1),
    });
    expect(large.ok).toBe(false);
    if (!large.ok) expect(large.error).toContain("limit");
  });
});
