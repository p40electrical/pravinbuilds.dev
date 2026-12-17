import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { SAMPLE_RULES } from "./logic";
import { toolDefinition } from "./mcp";

describe("prompt-bloat-checker MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "prompt-bloat-checker")).toEqual([]);
  });

  it("audits the sample prompt and returns structured stats", async () => {
    const result = await toolDefinition.execute({ input: SAMPLE_RULES });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.summary.ruleCount).toBeGreaterThan(15);
      expect(result.data.summary.duplicateCount).toBeGreaterThanOrEqual(2);
      expect(result.data.summary.conflictCount).toBeGreaterThanOrEqual(1);
      expect(result.data.findings.length).toBeGreaterThan(0);
      expect(result.stats?.estimatedTokens).toBe(result.data.summary.estimatedTokens);
    }
  });

  it("rejects missing, non-string, and whitespace-only input", async () => {
    const missing = await toolDefinition.execute({});
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.field).toBe("input");

    const nonString = await toolDefinition.execute({ input: 42 });
    expect(nonString.ok).toBe(false);
    if (!nonString.ok) expect(nonString.field).toBe("input");

    const blank = await toolDefinition.execute({ input: "   \n" });
    expect(blank.ok).toBe(false);
    if (!blank.ok) expect(blank.field).toBe("input");
  });

  it("rejects input over the byte cap", async () => {
    const result = await toolDefinition.execute({
      input: "x".repeat(toolDefinition.maxInputBytes + 1),
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("limit");
  });
});
