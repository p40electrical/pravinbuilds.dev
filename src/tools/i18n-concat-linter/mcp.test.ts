import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { SAMPLE_SOURCE } from "./logic";
import { toolDefinition } from "./mcp";

describe("i18n-concat-linter MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "i18n-concat-linter")).toEqual([]);
  });

  it("returns diagnostics and summary for the sample component", async () => {
    const result = await toolDefinition.execute({ source: SAMPLE_SOURCE });

    expect(result.ok).toBe(true);
    if (result.ok) {
      const parsed = JSON.parse(result.data) as {
        summary: { findings: number; translationCalls: number };
        diagnostics: { rule: string; line: number }[];
      };
      expect(parsed.summary.findings).toBeGreaterThanOrEqual(4);
      expect(parsed.summary.translationCalls).toBeGreaterThan(0);
      const rules = parsed.diagnostics.map((item) => item.rule);
      expect(rules).toContain("concat-plus");
      expect(rules).toContain("template-literal-concat");
      expect(rules).toContain("jsx-fragment-siblings");
      expect(rules).toContain("dynamic-key-concat");
      expect(parsed.diagnostics.every((item) => item.line >= 1)).toBe(true);
    }
  });

  it("returns zero diagnostics for a clean file", async () => {
    const clean =
      'const label = t("cart.items_count", { count });\nconst rich = <Trans>Hello {{ name }}</Trans>;\n';
    const result = await toolDefinition.execute({ source: clean });
    expect(result.ok).toBe(true);
    if (result.ok) {
      const parsed = JSON.parse(result.data) as { summary: { findings: number } };
      expect(parsed.summary.findings).toBe(0);
    }
  });

  it("rejects empty input and input over the byte cap", async () => {
    const empty = await toolDefinition.execute({ source: "   " });
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.field).toBe("source");

    const large = await toolDefinition.execute({
      source: "x".repeat(toolDefinition.maxInputBytes + 1),
    });
    expect(large.ok).toBe(false);
    if (!large.ok) expect(large.error).toContain("limit");
  });
});
