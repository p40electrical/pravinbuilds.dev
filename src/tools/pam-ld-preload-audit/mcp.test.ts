import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { SAMPLE_EVIDENCE } from "./logic";
import { toolDefinition } from "./mcp";

describe("pam-ld-preload-audit MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "pam-ld-preload-audit")).toEqual([]);
  });

  it("builds a read-only audit script by default", async () => {
    const result = await toolDefinition.execute({});

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.script.startsWith("#!/bin/sh")).toBe(true);
      expect(result.data.script).toContain("rpm -V pam");
      expect(result.data.script).toContain("dpkg --verify");
      expect(result.data.script).toContain("expose_authtok");
      expect(result.data.findings).toEqual([]);
      expect(result.stats?.findings).toBe(0);
      expect(result.data.scriptBytes).toBeGreaterThan(1_000);
    }
  });

  it("triages pasted evidence and enables the F5 allowlist for that profile", async () => {
    const result = await toolDefinition.execute({
      profile: "f5-bigip",
      evidence: SAMPLE_EVIDENCE,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.findings.some((finding) => finding.code === "PAM_F5_ALLOWLIST")).toBe(
        true,
      );
      expect(result.data.findings.some((finding) => finding.code === "PAM_EXPOSE_AUTHTOK")).toBe(
        true,
      );
      expect(result.data.summary.high).toBeGreaterThan(0);
    }
  });

  it("rejects unsafe paths and returns the field name", async () => {
    const result = await toolDefinition.execute({ pamDir: "/etc/pam.d; rm -rf /" });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.field).toBe("pamDir");
      expect(result.error).toContain("letters, numbers");
    }
  });

  it("rejects arguments over the byte cap before parsing", async () => {
    const result = await toolDefinition.execute({
      evidence: "x".repeat(toolDefinition.maxInputBytes + 1),
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain("limit");
      expect(result.field).toBe("evidence");
    }
  });
});
