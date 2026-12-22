import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import {
  SAMPLE_BRANCHES,
  SAMPLE_ERROR_LOG,
  SAMPLE_EXISTING_POLICIES,
  SAMPLE_REPOSITORY,
  SAMPLE_WORKFLOW,
  SAMPLE_WORKFLOW_PATH,
} from "./logic";
import { toolDefinition } from "./mcp";

describe("github-app-oidc-migrator MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "github-app-oidc-migrator")).toEqual([]);
  });

  it("returns the migrated workflow, policy budget, and debug report", async () => {
    const result = await toolDefinition.execute({
      workflow: SAMPLE_WORKFLOW,
      repository: SAMPLE_REPOSITORY,
      workflowPath: SAMPLE_WORKFLOW_PATH,
      trustedBranches: SAMPLE_BRANCHES,
      existingPolicies: SAMPLE_EXISTING_POLICIES,
      errorLog: SAMPLE_ERROR_LOG,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      const parsed = JSON.parse(result.data) as {
        migratedWorkflow: string;
        stats: { tokenSteps: number; migratedSteps: number; usedPolicies: number };
        budget: { status: string; cap: number; addCount: number };
        debugText: string;
      };
      expect(parsed.migratedWorkflow).toContain("actions/create-github-app-token@v3.5.0");
      expect(parsed.migratedWorkflow).not.toContain("private-key");
      expect(parsed.stats.tokenSteps).toBe(2);
      expect(parsed.stats.migratedSteps).toBe(2);
      expect(parsed.budget.status).toBe("fits");
      expect(parsed.budget.cap).toBe(10);
      expect(parsed.budget.addCount).toBe(1);
      expect(parsed.stats.usedPolicies).toBe(2);
      expect(parsed.debugText).toContain("401 Federated credential authentication failed");
    }
  });

  it("rejects malformed workflow YAML and bad policy lines", async () => {
    const noJobs = await toolDefinition.execute({ workflow: "name: only\nfoo: bar\n" });
    expect(noJobs.ok).toBe(false);
    if (!noJobs.ok) expect(noJobs.error).toContain("jobs");

    const badPolicy = await toolDefinition.execute({
      workflow: SAMPLE_WORKFLOW,
      existingPolicies: "acme/app | .github/workflows/ci.yml | main",
    });
    expect(badPolicy.ok).toBe(false);
    if (!badPolicy.ok) expect(badPolicy.error).toContain("line 1");
  });

  it("rejects combined input over the byte cap before parsing", async () => {
    const result = await toolDefinition.execute({
      workflow: SAMPLE_WORKFLOW,
      errorLog: "x".repeat(toolDefinition.maxInputBytes + 1),
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("limit");
  });
});
