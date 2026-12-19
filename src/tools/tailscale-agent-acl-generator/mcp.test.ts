import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { SAMPLE_RULES, SAMPLE_TAG_OWNERS } from "./logic";
import { toolDefinition } from "./mcp";

describe("tailscale-agent-acl-generator MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "tailscale-agent-acl-generator")).toEqual([]);
    expect(toolDefinition.exposure).toBe("remote-and-stdio");
    expect(toolDefinition.maxInputBytes).toBeLessThanOrEqual(262_144);
  });

  it("generates the sample grants policy with tests and stats", async () => {
    const result = await toolDefinition.execute({
      agentTag: "tag:ai-agent",
      tagOwners: SAMPLE_TAG_OWNERS,
      rules: SAMPLE_RULES,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.syntax).toBe("grants");
      expect(result.data.grants).toHaveLength(3);
      expect(result.data.verdict).toBe("pass");
      expect(result.data.tests).toHaveLength(1);
      expect(result.data.policyText).toContain("tagOwners");
      expect(result.stats?.rules).toBe(3);
      expect(result.stats?.accessRules).toBe(3);
      expect(result.stats?.tests).toBe(1);
    }
  });

  it("supports strict JSON ACL output and optional tests", async () => {
    const result = await toolDefinition.execute({
      agentTag: "tag:ci",
      rules: "tag:db tcp:5432",
      syntax: "acls",
      includeTests: false,
      includeComments: false,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.syntax).toBe("acls");
      expect(result.data.acls).toEqual([
        { action: "accept", src: ["tag:ci"], proto: "tcp", dst: ["tag:db:5432"] },
      ]);
      expect(result.data.tests).toEqual([]);
      expect(JSON.parse(result.data.policyText)).toEqual(result.data.policy);
    }
  });

  it("rejects missing, non-string, and invalid inputs with field details", async () => {
    const missing = await toolDefinition.execute({});
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.field).toBe("rules");

    const nonString = await toolDefinition.execute({ rules: 42 });
    expect(nonString.ok).toBe(false);
    if (!nonString.ok) expect(nonString.field).toBe("rules");

    const badRule = await toolDefinition.execute({ rules: "tag:db 70000" });
    expect(badRule.ok).toBe(false);
    if (!badRule.ok) {
      expect(badRule.field).toBe("rules");
      expect(badRule.line).toBe(1);
      expect(badRule.column).toBe(8);
    }

    const untagged = await toolDefinition.execute({
      agentTag: "alice@example.com",
      rules: "tag:db tcp:5432",
    });
    expect(untagged.ok).toBe(false);
    if (!untagged.ok) expect(untagged.field).toBe("agentTag");

    const badSyntax = await toolDefinition.execute({ rules: "", syntax: "legacy" });
    expect(badSyntax.ok).toBe(false);
    if (!badSyntax.ok) expect(badSyntax.field).toBe("syntax");

    const badTests = await toolDefinition.execute({ rules: "", includeTests: "yes" });
    expect(badTests.ok).toBe(false);
    if (!badTests.ok) expect(badTests.field).toBe("includeTests");

    const nullArgs = await toolDefinition.execute(null);
    expect(nullArgs.ok).toBe(false);
  });

  it("allows an empty rule set as a deny-all scaffold", async () => {
    const result = await toolDefinition.execute({ rules: "" });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.agentTag).toBe("tag:ai-agent");
      expect(result.data.grants).toEqual([]);
      expect(result.data.warnings.map((warning) => warning.code)).toContain("NO_RULES");
    }
  });

  it("rejects input over the byte cap", async () => {
    const result = await toolDefinition.execute({
      rules: "x".repeat(toolDefinition.maxInputBytes + 1),
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("limit");
  });
});
