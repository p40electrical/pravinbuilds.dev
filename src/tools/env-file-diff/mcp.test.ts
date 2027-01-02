import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { SAMPLE_REFERENCE, SAMPLE_TARGET } from "./logic";
import { toolDefinition } from "./mcp";

describe("env-file-diff MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "env-file-diff")).toEqual([]);
  });

  it("reports missing keys, blanks, placeholders, and duplicates for the sample", async () => {
    const result = await toolDefinition.execute({
      reference: SAMPLE_REFERENCE,
      target: SAMPLE_TARGET,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const parsed = JSON.parse(result.data) as {
      summary: { missing: number; blank: number; placeholder: number; ready: boolean };
      missing: { key: string; line: number }[];
      duplicates: { key: string; lines: number[] }[];
      report: string;
    };
    expect(parsed.summary.ready).toBe(false);
    expect(parsed.summary.missing).toBe(2);
    expect(parsed.summary.blank).toBe(1);
    expect(parsed.summary.placeholder).toBe(1);
    expect(parsed.missing.map((item) => item.key)).toEqual(["JWT_SIGNING_KEY", "SENDGRID_API_KEY"]);
    expect(parsed.duplicates).toEqual([{ side: "target", key: "PORT", lines: [3, 14] }]);
    expect(parsed.report).toContain("Status: NOT READY");
    expect(result.data).not.toContain("sk_live_51Nexample");
  });

  it("supports ignoreKeys and reports a ready pair", async () => {
    const result = await toolDefinition.execute({
      reference: "API_KEY=x\nDEBUG=true\nLOCAL_ONLY=1\n",
      target: "API_KEY=y\n",
      ignoreKeys: ["DEBUG", "LOCAL_*"],
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      const parsed = JSON.parse(result.data) as {
        summary: { ready: boolean; valueChanges: number };
      };
      expect(parsed.summary.ready).toBe(true);
      expect(parsed.summary.valueChanges).toBe(1);
    }
  });

  it("rejects malformed files, missing arguments, and input over the byte cap", async () => {
    const malformed = await toolDefinition.execute({ reference: "A=1", target: "BROKEN" });
    expect(malformed.ok).toBe(false);
    if (!malformed.ok) expect(malformed.line).toBe(1);

    const missingArg = await toolDefinition.execute({ reference: "A=1" });
    expect(missingArg.ok).toBe(false);

    const large = await toolDefinition.execute({
      reference: "x".repeat(toolDefinition.maxInputBytes),
      target: "x".repeat(toolDefinition.maxInputBytes),
    });
    expect(large.ok).toBe(false);
    if (!large.ok) expect(large.error).toContain("limit");
  });
});
