import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { SAMPLE_HTML } from "./logic";
import { toolDefinition } from "./mcp";

describe("prompt-injection-highlighter MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "prompt-injection-highlighter")).toEqual([]);
  });

  it("flags the GitLab-style sample HTML as critical with stats", async () => {
    const result = await toolDefinition.execute({ input: SAMPLE_HTML });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.verdict).toBe("critical");
      expect(result.data.riskScore).toBe(100);
      expect(result.data.findings).toHaveLength(1);
      expect(result.data.findings[0].selector).toContain("gl-hidden");
      expect(result.data.report).toBeUndefined();
      expect(result.stats?.verdict).toBe("critical");
      expect(result.stats?.findings).toBe(1);
      expect(result.stats?.critical).toBe(1);
      expect(result.stats?.hiddenElements).toBe(2);
    }
  });

  it("includes the JSON report string when includeReport is true", async () => {
    const result = await toolDefinition.execute({ input: SAMPLE_HTML, includeReport: true });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(typeof result.data.report).toBe("string");
      const report = JSON.parse(result.data.report ?? "{}");
      expect(report.tool).toBe("prompt-injection-highlighter");
      expect(report.findings[0].kind).toBe("hidden");
    }
  });

  it("returns clean verdicts for benign hidden UI", async () => {
    const result = await toolDefinition.execute({
      input: '<button class="sr-only">Skip to content</button><p>Hello</p>',
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.verdict).toBe("clean");
      expect(result.data.riskScore).toBe(0);
      expect(result.data.findings).toEqual([]);
      expect(result.stats?.findings).toBe(0);
    }
  });

  it("returns actionable failures for bad arguments and malformed or oversized input", async () => {
    const missing = await toolDefinition.execute({});
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.field).toBe("input");

    const wrongType = await toolDefinition.execute({ input: 42 });
    expect(wrongType.ok).toBe(false);
    if (!wrongType.ok) expect(wrongType.field).toBe("input");

    const badReport = await toolDefinition.execute({ input: "<p>ok</p>", includeReport: "yes" });
    expect(badReport.ok).toBe(false);
    if (!badReport.ok) expect(badReport.field).toBe("includeReport");

    const malformed = await toolDefinition.execute({ input: "<div><span></div" });
    expect(malformed.ok).toBe(false);
    if (!malformed.ok) {
      expect(malformed.field).toBe("input");
      expect(malformed.line).toBe(1);
      expect(malformed.column).toBe(12);
    }

    const empty = await toolDefinition.execute({ input: "   " });
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.field).toBe("input");

    const oversized = await toolDefinition.execute({
      input: `<p>${"x".repeat(toolDefinition.maxInputBytes)}</p>`,
    });
    expect(oversized.ok).toBe(false);
    if (!oversized.ok) {
      expect(oversized.error).toContain("limit");
      expect(oversized.code).toBe("input_too_large");
      expect(oversized.field).toBe("input");
    }
  });
});
