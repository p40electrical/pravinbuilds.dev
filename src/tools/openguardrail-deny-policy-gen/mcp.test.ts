import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { SAMPLE_SPEC } from "./logic";
import { toolDefinition } from "./mcp";

describe("openguardrail-deny-policy-gen MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "openguardrail-deny-policy-gen")).toEqual([]);
  });

  it("returns a deny-by-default policy, scene specs, and coverage", async () => {
    const result = await toolDefinition.execute({ spec: SAMPLE_SPEC });

    expect(result.ok).toBe(true);
    if (result.ok) {
      const parsed = JSON.parse(result.data) as {
        policyYaml: string;
        specs: { scene: string; yaml: string }[];
        coverage: { tool: string; status: string }[];
        stats: { deniedByDefaultCount: number };
      };
      expect(parsed.policyYaml).toContain("defaultAction: deny");
      expect(parsed.specs.map((spec) => spec.scene)).toEqual(["db-write-guard", "file-cleanup"]);
      expect(parsed.coverage.find((row) => row.tool === "send_email")?.status).toBe(
        "denied-by-default",
      );
      expect(parsed.stats.deniedByDefaultCount).toBe(2);
    }
  });

  it("rejects pass_through and malformed specs", async () => {
    const passThrough = await toolDefinition.execute({
      spec: JSON.stringify({ defaultAction: "pass_through", rules: [] }),
    });
    expect(passThrough.ok).toBe(false);
    if (!passThrough.ok) {
      expect(passThrough.field).toBe("spec");
      expect(passThrough.error).toContain("defaultAction: deny");
    }

    const malformed = await toolDefinition.execute({ spec: '{"rules": }' });
    expect(malformed.ok).toBe(false);
    if (!malformed.ok) expect(malformed.error).toContain("Invalid JSON");
  });

  it("rejects input over the byte cap before parsing", async () => {
    const result = await toolDefinition.execute({
      spec: "x".repeat(toolDefinition.maxInputBytes + 1),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("limit");
  });
});
