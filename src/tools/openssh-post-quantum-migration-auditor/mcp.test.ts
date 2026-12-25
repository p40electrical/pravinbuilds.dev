import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { SAMPLE_FILES_TEXT, SAMPLE_QKEY, SAMPLE_VERSION } from "./logic";
import { toolDefinition } from "./mcp";

describe("openssh-post-quantum-migration-auditor MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(
      validateMcpToolDefinition(toolDefinition, "openssh-post-quantum-migration-auditor"),
    ).toEqual([]);
  });

  it("audits sample SSH files with version and ssh -Q key output", async () => {
    const result = await toolDefinition.execute({
      files: SAMPLE_FILES_TEXT,
      clientVersion: SAMPLE_VERSION,
      sshQKey: SAMPLE_QKEY,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.verdict).toBe("high");
      expect(
        result.data.findings.some((item) => item.code === "PQ_KNOWN_HOSTS_BREAKS_SSH_KEYGEN"),
      ).toBe(true);
      expect(result.data.script.startsWith("#!/usr/bin/env bash")).toBe(true);
      expect(result.data.report).toContain("ssh-keygen -R");
      expect(result.stats?.high).toBeGreaterThan(0);
    }
  });

  it("accepts a single known_hosts body without headers", async () => {
    const result = await toolDefinition.execute({
      files:
        "hf.co ssh-mldsa44-ed25519 AAAAE3NzaC1tbGRzYTQ0LWVkMjU1MTkAAAVA2xOEEJMkk3wAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA\n",
      clientVersion: "OpenSSH_10.5p1",
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.summary.files).toBe(1);
      expect(
        result.data.findings.some((item) => item.code === "PQ_KNOWN_HOSTS_BREAKS_SSH_KEYGEN"),
      ).toBe(true);
    }
  });

  it("rejects missing files and over-limit payloads before parsing", async () => {
    const missing = await toolDefinition.execute({ files: "   " });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.field).toBe("files");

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
