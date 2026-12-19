import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { SAMPLE_INPUT } from "./logic";
import { toolDefinition } from "./mcp";

describe("skill-md-auditor MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "skill-md-auditor")).toEqual([]);
  });

  it("audits sample text and returns findings with line numbers", async () => {
    const result = await toolDefinition.execute({ text: SAMPLE_INPUT });

    expect(result.ok).toBe(true);
    if (result.ok) {
      const data = result.data as {
        verdict: string;
        findings: Array<{ rule: string; line: number }>;
        urls: unknown[];
        report: string;
      };
      expect(data.verdict).toBe("critical");
      expect(data.findings.some((finding) => finding.rule === "pipe-to-shell")).toBe(true);
      expect(data.findings.every((finding) => finding.line >= 1)).toBe(true);
      expect(data.urls.length).toBeGreaterThan(0);
      expect(data.report).toContain("SKILL.md audit report");
      expect(result.stats?.skillFiles).toBe(1);
    }
  });

  it("accepts bundle file paths for local reference checks", async () => {
    const result = await toolDefinition.execute({
      text: "---\nname: demo\ndescription: Demo skill\n---\n\nSee references/guide.md.\n",
      files: ["references/guide.md"],
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      const data = result.data as {
        findings: Array<{ rule: string }>;
        localReferences: Array<{ exists: boolean | null }>;
      };
      expect(data.findings.some((finding) => finding.rule === "missing-local-reference")).toBe(
        false,
      );
      expect(data.localReferences[0].exists).toBe(true);
    }
  });

  it("rejects input over the byte cap before parsing", async () => {
    const result = await toolDefinition.execute({
      text: "x".repeat(toolDefinition.maxInputBytes + 1),
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain("limit");
      expect(result.field).toBe("text");
    }
  });

  it("rejects a non-array files argument", async () => {
    const result = await toolDefinition.execute({ text: "hello", files: "SKILL.md" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.field).toBe("files");
  });
});
