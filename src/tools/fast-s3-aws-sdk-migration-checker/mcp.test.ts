import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { SAMPLE_BUNDLE } from "./logic";
import { toolDefinition } from "./mcp";

describe("fast-s3-aws-sdk-migration-checker MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "fast-s3-aws-sdk-migration-checker")).toEqual(
      [],
    );
  });

  it("returns findings, rewrite diff, checklist, and stats for the sample bundle", async () => {
    const result = await toolDefinition.execute({ repoBundle: SAMPLE_BUNDLE });
    expect(result.ok).toBe(true);
    if (result.ok) {
      const parsed = JSON.parse(result.data) as {
        findings: { code: string; severity: string }[];
        files: { path: string; kind: string }[];
        stats: { blocked: boolean; verdict: string; commandCalls: number };
        reportText: string;
        diffText: string;
        checklistText: string;
      };
      expect(parsed.files.some((file) => file.path === "package.json")).toBe(true);
      expect(parsed.findings.some((finding) => finding.code === "aws-chunked-checksum-trap")).toBe(
        true,
      );
      expect(
        parsed.findings.some((finding) => finding.code === "middleware-stack-unsupported"),
      ).toBe(true);
      expect(parsed.diffText).toContain('+import { S3Client } from "@platformatic/fast-s3";');
      expect(parsed.reportText).toContain("Verdict: BLOCKED");
      expect(parsed.checklistText).toContain("@platformatic/fast-s3 migration checklist");
      expect(parsed.stats.blocked).toBe(true);
      expect(parsed.stats.verdict).toBe("blocked");
      expect(parsed.stats.commandCalls).toBe(2);
      expect(result.stats?.blocked).toBe(true);
      expect(result.stats?.verdict).toBe("blocked");
    }
  });

  it("rejects missing, malformed, and oversized arguments", async () => {
    const missing = await toolDefinition.execute({});
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      expect(missing.field).toBe("repoBundle");
      expect(missing.error).toContain("required");
    }

    const nonObject = await toolDefinition.execute(null);
    expect(nonObject.ok).toBe(false);
    if (!nonObject.ok) expect(nonObject.error).toContain("JSON object");

    const wrongType = await toolDefinition.execute({ repoBundle: 42 });
    expect(wrongType.ok).toBe(false);
    if (!wrongType.ok) expect(wrongType.field).toBe("repoBundle");

    const empty = await toolDefinition.execute({ repoBundle: "  " });
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.error).toContain("Paste a repository bundle");

    const tooLarge = await toolDefinition.execute({
      repoBundle: "é".repeat(70_000),
      nodeVersion: ">=22.19",
    });
    expect(tooLarge.ok).toBe(false);
    if (!tooLarge.ok) {
      expect(tooLarge.field).toBe("repoBundle");
      expect(tooLarge.error).toContain("limit");
    }
  });

  it("accepts a runtime override and reports ready verdicts over MCP", async () => {
    const ready = `=== package.json ===
{"name":"app","type":"module","engines":{"node":">=22.19.0"},"dependencies":{"@platformatic/fast-s3":"^1.0.0"}}
=== src/s3.ts ===
import { S3Client } from "@platformatic/fast-s3";
export const s3 = new S3Client({ region: "us-east-1" });
`;
    const result = await toolDefinition.execute({ repoBundle: ready, nodeVersion: "22.19.0" });
    expect(result.ok).toBe(true);
    if (result.ok) {
      const parsed = JSON.parse(result.data) as { stats: { verdict: string; blocked: boolean } };
      expect(parsed.stats.verdict).toBe("ready");
      expect(parsed.stats.blocked).toBe(false);
      expect(result.stats?.verdict).toBe("ready");
    }

    const badOverride = await toolDefinition.execute({ repoBundle: ready, nodeVersion: "20.11.0" });
    expect(badOverride.ok).toBe(true);
    if (badOverride.ok) {
      const parsed = JSON.parse(badOverride.data) as { stats: { blocked: boolean } };
      expect(parsed.stats.blocked).toBe(true);
    }
  });
});
