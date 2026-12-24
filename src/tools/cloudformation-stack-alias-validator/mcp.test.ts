import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import {
  SAMPLE_ACCOUNT_ID,
  SAMPLE_ACTIVE_ALIASES,
  SAMPLE_ALIAS_NAME,
  SAMPLE_EXISTING_ALIAS,
  SAMPLE_EXISTING_STACKS,
  SAMPLE_IAM_POLICY,
  SAMPLE_REGION,
  SAMPLE_STACK_ARN,
  SAMPLE_STACK_NAME,
} from "./logic";
import { toolDefinition } from "./mcp";

describe("cloudformation-stack-alias-validator MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(
      validateMcpToolDefinition(toolDefinition, "cloudformation-stack-alias-validator"),
    ).toEqual([]);
  });

  it("returns the validation report, scripts, IAM policy, and findings", async () => {
    const result = await toolDefinition.execute({
      stackName: SAMPLE_STACK_NAME,
      aliasName: SAMPLE_ALIAS_NAME,
      stackArn: SAMPLE_STACK_ARN,
      existingAlias: SAMPLE_EXISTING_ALIAS,
      existingStacks: SAMPLE_EXISTING_STACKS,
      activeAliases: SAMPLE_ACTIVE_ALIASES,
      region: SAMPLE_REGION,
      accountId: SAMPLE_ACCOUNT_ID,
      iamPolicy: SAMPLE_IAM_POLICY,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      const parsed = JSON.parse(result.data) as {
        stack: { stackArnPattern: string; existingAlias: string | null };
        stats: { blocked: boolean; iamErrors: number; aliasErrors: number };
        scriptSetAlias: string;
        scriptDrift: string;
        iamPolicyText: string;
        validationText: string;
        iamFindings: { code: string; severity: string }[];
      };
      expect(parsed.stack.stackArnPattern).toBe(
        "arn:aws:cloudformation:us-east-1:123456789012:stack/poc-orders-db/*",
      );
      expect(parsed.stack.existingAlias).toBe("legacy-orders-db");
      expect(parsed.stats.blocked).toBe(false);
      expect(parsed.stats.iamErrors).toBe(1);
      expect(parsed.scriptSetAlias).toContain("remove-alias");
      expect(parsed.scriptSetAlias).toContain("set-alias");
      expect(parsed.scriptDrift).toContain("detect-stack-drift");
      expect(parsed.iamPolicyText).toContain("cloudformation:SetAlias");
      expect(parsed.validationText).toContain("Status: ALIAS READY");
      expect(parsed.iamFindings.some((finding) => finding.code === "iam-alias-in-resource")).toBe(
        true,
      );
      expect(result.stats?.blocked).toBe(false);
      expect(result.stats?.iamErrors).toBe(1);
    }
  });

  it("blocks invalid aliases and missing required fields", async () => {
    const badAlias = await toolDefinition.execute({ stackName: "legacy-app", aliasName: "1bad" });
    expect(badAlias.ok).toBe(true);
    if (badAlias.ok) {
      const parsed = JSON.parse(badAlias.data) as {
        stats: { blocked: boolean; aliasErrors: number };
        scriptSetAlias: string;
      };
      expect(parsed.stats.blocked).toBe(true);
      expect(parsed.stats.aliasErrors).toBe(1);
      expect(parsed.scriptSetAlias).toContain("exit 1");
    }

    const missing = await toolDefinition.execute({ stackName: "legacy-app" });
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      expect(missing.field).toBe("aliasName");
      expect(missing.error).toContain("required");
    }

    const nonObject = await toolDefinition.execute(null);
    expect(nonObject.ok).toBe(false);
    if (!nonObject.ok) expect(nonObject.error).toContain("JSON object");
  });

  it("rejects malformed IAM JSON with a line and field, and oversized input", async () => {
    const malformed = await toolDefinition.execute({
      stackName: "legacy-app",
      aliasName: "prod-app",
      iamPolicy: '{\n  "Statement": [\n    {]\n  }',
    });
    expect(malformed.ok).toBe(false);
    if (!malformed.ok) {
      expect(malformed.field).toBe("iamPolicy");
      expect(malformed.error).toContain("not valid JSON");
      expect(malformed.line).toBeGreaterThanOrEqual(2);
    }

    const tooLarge = await toolDefinition.execute({
      stackName: "legacy-app",
      aliasName: "prod-app",
      existingStacks: "x".repeat(49_000),
      activeAliases: "x".repeat(49_000),
      iamPolicy: "x".repeat(40_000),
    });
    expect(tooLarge.ok).toBe(false);
    if (!tooLarge.ok) {
      expect(tooLarge.error).toContain("limit");
    }
  });
});
