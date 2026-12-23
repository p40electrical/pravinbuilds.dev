import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { SAMPLE_INPUT } from "./logic";
import { toolDefinition } from "./mcp";

describe("litellm-ghsa-6g5v-audit-cli MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "litellm-ghsa-6g5v-audit-cli")).toEqual([]);
  });

  it("audits the example deployment and returns generated artifacts", async () => {
    const result = await toolDefinition.execute({ files: SAMPLE_INPUT });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.status.status).toBe("action-required");
      expect(result.data.findings.some((item) => item.code === "PARSE_BODY_REGRESSION")).toBe(true);
      expect(result.data.findings.some((item) => item.code === "GHSA_6G5V_V6MM")).toBe(true);
      expect(result.data.wafRules).toContain("return 415");
      expect(result.data.rotationChecklist).toContain("LITELLM_MASTER_KEY");
      expect(result.data.cliScript.startsWith("#!/usr/bin/env python3")).toBe(true);
      expect(result.stats?.critical).toBeGreaterThan(0);
    }
  });

  it("requires deployment files", async () => {
    const result = await toolDefinition.execute({});

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.field).toBe("files");
      expect(result.error).toContain("Provide at least one deployment file");
    }
  });

  it("rejects non-object arguments and arguments over the byte cap", async () => {
    const notObject = await toolDefinition.execute("litellm==1.114.0");
    expect(notObject.ok).toBe(false);

    const oversized = await toolDefinition.execute({
      files: "x".repeat(toolDefinition.maxInputBytes + 1),
    });
    expect(oversized.ok).toBe(false);
    if (!oversized.ok) {
      expect(oversized.error).toContain("limit");
      expect(oversized.field).toBe("files");
    }
  });
});
