import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { SAMPLE_CONFIG } from "./logic";
import { toolDefinition } from "./mcp";

describe("codebuild-lambda-microvm-migrator MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "codebuild-lambda-microvm-migrator")).toEqual(
      [],
    );
  });

  it("returns the readiness report, migrated JSON, and CLI command", async () => {
    const result = await toolDefinition.execute({ config: SAMPLE_CONFIG });
    expect(result.ok).toBe(true);
    if (result.ok) {
      const parsed = JSON.parse(result.data) as {
        stats: { blocked: number; rulesFailed: number };
        reportText: string;
        migratedJsonText: string;
        cliText: string;
        projects: Array<{ checks: unknown[]; verdict: string }>;
      };
      expect(parsed.stats.blocked).toBe(1);
      expect(parsed.stats.rulesFailed).toBe(10);
      expect(parsed.reportText).toContain("Verdict: BLOCKED");
      expect(parsed.projects[0].checks).toHaveLength(10);
      expect(parsed.projects[0].verdict).toBe("blocked");
      const migrated = JSON.parse(parsed.migratedJsonText) as {
        environment: { type: string; computeType: string };
      };
      expect(migrated.environment.type).toBe("ARM_LAMBDA_MICROVM");
      expect(migrated.environment.computeType).toBe("BUILD_MICROVM_BASE_2GB");
      expect(parsed.cliText).toContain("aws codebuild create-project");
    }
  });

  it("applies tier, runtime, and region options", async () => {
    const result = await toolDefinition.execute({
      config: SAMPLE_CONFIG,
      computeType: "BUILD_MICROVM_BASE_8GB",
      runtimeTag: "nodejs24",
      region: "ap-southeast-2",
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      const parsed = JSON.parse(result.data) as { cliText: string; migratedJsonText: string };
      expect(parsed.cliText).toContain("computeType=BUILD_MICROVM_BASE_8GB");
      expect(parsed.cliText).toContain(
        "image=aws/codebuild/amazonlinux-aarch64-lambda-microvm-standard:nodejs24",
      );
      expect(parsed.cliText).toContain("--region ap-southeast-2");
    }
  });

  it("rejects malformed configs and invalid options", async () => {
    const badJson = await toolDefinition.execute({ config: '{"name":' });
    expect(badJson.ok).toBe(false);
    if (!badJson.ok) expect(badJson.error).toContain("Invalid JSON");

    const badTier = await toolDefinition.execute({
      config: SAMPLE_CONFIG,
      computeType: "BUILD_GENERAL1_SMALL",
    });
    expect(badTier.ok).toBe(false);
    if (!badTier.ok) expect(badTier.error).toContain("BUILD_MICROVM_*");

    const nonObject = await toolDefinition.execute("not an object");
    expect(nonObject.ok).toBe(false);
  });

  it("rejects combined input over the byte cap before parsing", async () => {
    const result = await toolDefinition.execute({
      config: "x".repeat(toolDefinition.maxInputBytes + 1),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("limit");
  });
});
