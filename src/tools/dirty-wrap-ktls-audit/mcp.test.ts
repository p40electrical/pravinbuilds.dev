import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { SAMPLE_EVIDENCE } from "./logic";
import { toolDefinition } from "./mcp";

describe("dirty-wrap-ktls-audit MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "dirty-wrap-ktls-audit")).toEqual([]);
  });

  it("builds a read-only Bash audit script by default", async () => {
    const result = await toolDefinition.execute({});

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.script.startsWith("#!/usr/bin/env bash")).toBe(true);
      expect(result.data.script).toContain("uname -r");
      expect(result.data.script).toContain("install tls /bin/false");
      expect(result.data.script).toContain("DOCKER_ESCAPE_EXPOSURE");
      expect(result.data.findings).toEqual([]);
      expect(result.stats?.findings).toBe(0);
      expect(result.data.scriptBytes).toBeGreaterThan(4_000);
    }
  });

  it("triages pasted evidence and escalates for a CI runner profile", async () => {
    const result = await toolDefinition.execute({
      profile: "ci-runner",
      evidence: SAMPLE_EVIDENCE,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.findings.find((finding) => finding.code === "KTLS_LOADED")?.severity).toBe(
        "critical",
      );
      expect(
        result.data.findings.some((finding) => finding.code === "BONDING_BYPASSES_BLACKLIST"),
      ).toBe(true);
      expect(
        result.data.findings.some((finding) => finding.code === "DOCKER_ESCAPE_EXPOSURE"),
      ).toBe(true);
      expect(result.data.summary.critical).toBeGreaterThan(0);
      expect(result.data.report).toContain("Dirty Wrap (CVE-2026-145930)");
      expect(JSON.parse(result.data.json).cve).toBe("CVE-2026-145930");
    }
  });

  it("rejects unsafe paths and returns the field name", async () => {
    const result = await toolDefinition.execute({
      modprobeDirs: ["/etc/modprobe.d; rm -rf /"],
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.field).toBe("modprobeDirs");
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
