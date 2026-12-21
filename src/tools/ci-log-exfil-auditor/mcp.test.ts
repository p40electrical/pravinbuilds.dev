import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { SAMPLE_INPUT } from "./logic";
import { toolDefinition } from "./mcp";

describe("ci-log-exfil-auditor MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "ci-log-exfil-auditor")).toEqual([]);
  });

  it("returns findings and summary for the sample workflow, script, and log", async () => {
    const result = await toolDefinition.execute({ content: SAMPLE_INPUT });

    expect(result.ok).toBe(true);
    if (result.ok) {
      const parsed = JSON.parse(result.data) as {
        summary: { findings: number; critical: number; byRule: Record<string, number> };
        findings: { rule: string; line: number; severity: string }[];
      };
      expect(parsed.summary.findings).toBeGreaterThanOrEqual(8);
      expect(parsed.summary.critical).toBeGreaterThanOrEqual(1);
      const rules = parsed.findings.map((item) => item.rule);
      expect(rules).toContain("known-indicator");
      expect(rules).toContain("redactor-bypass");
      expect(rules).toContain("workflow-exposure");
      expect(rules).toContain("encoded-exfil");
      expect(rules).toContain("network-exfil");
      expect(parsed.summary.byRule["log-unmasked-secret"]).toBeGreaterThanOrEqual(1);
      expect(parsed.findings.every((item) => item.line >= 1)).toBe(true);
    }
  });

  it("returns zero findings for clean input", async () => {
    const clean = [
      "name: Test",
      "on: push",
      "jobs:",
      "  test:",
      "    runs-on: ubuntu-latest",
      "    steps:",
      "      - uses: actions/checkout@v4",
      '      - run: echo "all good"',
    ].join("\n");
    const result = await toolDefinition.execute({ content: clean });
    expect(result.ok).toBe(true);
    if (result.ok) {
      const parsed = JSON.parse(result.data) as { summary: { findings: number } };
      expect(parsed.summary.findings).toBe(0);
    }
  });

  it("rejects empty input and input over the byte cap", async () => {
    const empty = await toolDefinition.execute({ content: "   " });
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.field).toBe("content");

    const large = await toolDefinition.execute({
      content: "x".repeat(toolDefinition.maxInputBytes + 1),
    });
    expect(large.ok).toBe(false);
    if (!large.ok) expect(large.error).toContain("limit");
  });
});
