import { describe, expect, it } from "vitest";
import {
  formatPolicyFailure,
  generateAgentPolicy,
  MAX_PORT_TOKENS_PER_RULE,
  MAX_RULE_LINES,
  MAX_RULES_CHARS,
  type PolicyFailure,
  type PolicySuccess,
  SAMPLE_AGENT_TAG,
  SAMPLE_DENY_IP,
  SAMPLE_RULES,
  SAMPLE_TAG_OWNERS,
} from "./logic";

function expectSuccess(input: Parameters<typeof generateAgentPolicy>[0]): PolicySuccess {
  const result = generateAgentPolicy(input);
  if (!result.ok) throw new Error(`Expected success, got: ${result.error}`);
  return result;
}

function expectFailure(input: Parameters<typeof generateAgentPolicy>[0]): PolicyFailure {
  const result = generateAgentPolicy(input);
  if (result.ok) throw new Error("Expected failure, got a generated policy");
  return result;
}

describe("generateAgentPolicy", () => {
  it("generates a least-privilege grants policy and tests from the sample", () => {
    const result = expectSuccess({
      agentTag: SAMPLE_AGENT_TAG,
      tagOwners: SAMPLE_TAG_OWNERS,
      rules: SAMPLE_RULES,
    });

    expect(result.syntax).toBe("grants");
    expect(result.agentTag).toBe("tag:ai-agent");
    expect(result.tagOwners).toEqual(["autogroup:admin"]);
    expect(result.verdict).toBe("pass");
    expect(result.grants).toEqual([
      { src: ["tag:ai-agent"], dst: ["tag:postgres"], ip: ["tcp:5432"] },
      { src: ["tag:ai-agent"], dst: ["tag:staging-api"], ip: ["tcp:443"] },
      { src: ["tag:ai-agent"], dst: ["tag:metrics"], ip: ["tcp:9090"] },
    ]);
    expect(result.acls).toEqual([]);
    expect(result.policy.grants).toEqual(result.grants);
    expect(result.policy.acls).toBeUndefined();
    expect(result.tests).toEqual([
      {
        src: "tag:ai-agent",
        proto: "tcp",
        accept: ["tag:postgres:5432", "tag:staging-api:443", "tag:metrics:9090"],
        deny: [SAMPLE_DENY_IP],
      },
    ]);
    expect(result.summary).toMatchObject({
      ruleCount: 3,
      destinationCount: 3,
      accessRuleCount: 3,
      testCount: 1,
      high: 0,
      medium: 0,
    });
    expect(result.policyText).toContain("// Tailscale agent policy for tag:ai-agent");
    expect(result.policyText).toContain('"tagOwners"');
    expect(result.policyText).toContain('"grants"');
    expect(result.warnings.map((warning) => warning.code)).toContain("UNDECLARED_DEST_TAGS");
  });

  it("emits strict JSON when comments are disabled and matches the policy object", () => {
    const result = expectSuccess({
      agentTag: SAMPLE_AGENT_TAG,
      tagOwners: SAMPLE_TAG_OWNERS,
      rules: SAMPLE_RULES,
      includeComments: false,
      includeTests: false,
    });

    expect(result.tests).toEqual([]);
    expect(result.policy.tests).toBeUndefined();
    const parsed = JSON.parse(result.policyText) as Record<string, unknown>;
    expect(parsed).toEqual(result.policy);
    expect(result.policyText).not.toContain("//");
  });

  it("supports classic ACLs, splits mixed protocols, and warns on plain ports", () => {
    const result = expectSuccess({
      agentTag: "tag:ci-runner",
      tagOwners: "group:platform, alice@example.com",
      rules: "tag:registry 443,udp:53\nsvc:metrics tcp:9090\n192.0.2.50 8080",
      syntax: "acls",
    });

    expect(result.syntax).toBe("acls");
    expect(result.grants).toEqual([]);
    expect(result.acls).toEqual([
      { action: "accept", src: ["tag:ci-runner"], dst: ["tag:registry:443"] },
      { action: "accept", src: ["tag:ci-runner"], proto: "udp", dst: ["tag:registry:53"] },
      { action: "accept", src: ["tag:ci-runner"], proto: "tcp", dst: ["svc:metrics:9090"] },
      { action: "accept", src: ["tag:ci-runner"], dst: ["192.0.2.50:8080"] },
    ]);
    expect(result.policy.acls).toEqual(result.acls);
    expect(result.tests).toEqual([
      {
        src: "tag:ci-runner",
        accept: ["tag:registry:443", "192.0.2.50:8080"],
        deny: [SAMPLE_DENY_IP],
      },
      { src: "tag:ci-runner", proto: "udp", accept: ["tag:registry:53"] },
    ]);

    const grantsPlain = expectSuccess({
      agentTag: "tag:ci-runner",
      rules: "tag:postgres 5432",
      includeTests: false,
    });
    expect(grantsPlain.grants[0].ip).toEqual(["5432"]);
    expect(grantsPlain.verdict).toBe("review");
    expect(grantsPlain.warnings.map((warning) => warning.code)).toContain("PLAIN_PORT_PROTOCOL");
  });

  it("allows an empty rule set and produces a deny-all policy", () => {
    const result = expectSuccess({ agentTag: "tag:ai-agent", rules: "  # nothing yet\n\n" });

    expect(result.grants).toEqual([]);
    expect(result.policy).toEqual({
      tagOwners: { "tag:ai-agent": ["autogroup:admin"] },
      grants: [],
    });
    expect(result.tests).toEqual([]);
    expect(result.verdict).toBe("pass");
    expect(result.warnings.map((warning) => warning.code)).toEqual(["NO_RULES"]);
    expect(result.policyText).toContain('"grants": []');
  });

  it("rejects missing, untagged, and malformed agent identities", () => {
    expect(expectFailure({ agentTag: "" }).field).toBe("agentTag");
    expect(expectFailure({ agentTag: "   " }).error).toContain("Agent tag is required");

    const untagged = expectFailure({ agentTag: "alice@example.com" });
    expect(untagged.field).toBe("agentTag");
    expect(untagged.error).toContain('starting with "tag:"');

    const badTag = expectFailure({ agentTag: "tag:1agent" });
    expect(badTag.field).toBe("agentTag");
    expect(badTag.error).toContain("Invalid tag");

    const longTag = expectFailure({ agentTag: `tag:a${"b".repeat(64)}` });
    expect(longTag.error).toContain("Invalid tag");

    const normalized = expectSuccess({ agentTag: " TAG:AI-Agent " });
    expect(normalized.agentTag).toBe("tag:ai-agent");
    expect(normalized.warnings.some((warning) => warning.code === "TAG_NORMALIZED")).toBe(true);
  });

  it("validates tag owners and flags broad ownership", () => {
    const badOwner = expectFailure({
      agentTag: "tag:ai-agent",
      tagOwners: "autogroup:self",
    });
    expect(badOwner.field).toBe("tagOwners");
    expect(badOwner.error).toContain("Invalid autogroup owner");

    const badEmail = expectFailure({ agentTag: "tag:ai-agent", tagOwners: "not-an-owner" });
    expect(badEmail.field).toBe("tagOwners");

    const broad = expectSuccess({
      agentTag: "tag:ai-agent",
      tagOwners: "autogroup:member\n\nADMIN@example.com, group:platform, tag:Ops",
      includeTests: false,
    });
    expect(broad.tagOwners).toEqual([
      "autogroup:member",
      "ADMIN@example.com",
      "group:platform",
      "tag:ops",
    ]);
    expect(broad.verdict).toBe("risk");
    expect(broad.warnings.some((warning) => warning.code === "BROAD_TAG_OWNER")).toBe(true);
    expect(broad.warnings.some((warning) => warning.code === "TAG_NORMALIZED")).toBe(true);
  });

  it("reports deterministic line and column errors for malformed rules", () => {
    const cases: Array<{ rules: string; line: number; column: number; contains: string }> = [
      { rules: "tag:postgres 0", line: 1, column: 14, contains: "out of range" },
      {
        rules: "tag:postgres 5432\n  tag:postgres 70000",
        line: 2,
        column: 16,
        contains: "out of range",
      },
      { rules: "tag:db 9000-8000", line: 1, column: 8, contains: "reversed" },
      { rules: "tag:db 5432 extra", line: 1, column: 13, contains: "Unexpected extra token" },
      { rules: "tag:db", line: 1, column: 1, contains: "Missing port selector" },
      { rules: "tag:db tcp:5432,", line: 1, column: 17, contains: "Empty port entry" },
      { rules: ":5432", line: 1, column: 1, contains: "Missing destination" },
      { rules: "tcp:443", line: 1, column: 1, contains: "Missing destination" },
      { rules: "tag:db ftp:21", line: 1, column: 8, contains: "Unknown protocol" },
      { rules: "tag:db tcp:*,443", line: 1, column: 14, contains: 'cannot be combined with "*"' },
      {
        rules: "tag:db tcp:443,*",
        line: 1,
        column: 16,
        contains: '"*" must be the only port selector',
      },
      { rules: "tag:db icmp:80", line: 1, column: 8, contains: "does not support port numbers" },
      { rules: "not a destination", line: 1, column: 7, contains: "Unexpected extra token" },
      {
        rules: "tag:db 5432\n\n# note\nbogus:dest 80",
        line: 4,
        column: 1,
        contains: "Invalid destination",
      },
      { rules: "autogroup:self 443", line: 1, column: 1, contains: "autogroup:self" },
    ];

    for (const testCase of cases) {
      const failure = expectFailure({ agentTag: "tag:ai-agent", rules: testCase.rules });
      expect(failure.field, testCase.rules).toBe("rules");
      expect(failure.line, testCase.rules).toBe(testCase.line);
      expect(failure.column, testCase.rules).toBe(testCase.column);
      expect(failure.error).toContain(testCase.contains);
    }

    const thirdLine = expectFailure({ agentTag: "tag:ai-agent", rules: "tag:db 5432\n\nbad" });
    expect(thirdLine.line).toBe(3);
    expect(formatPolicyFailure(thirdLine)).toContain("(line 3, column 1)");
  });

  it("accepts compact destination:port lines, IPv6, ranges, and protocol numbers", () => {
    const result = expectSuccess({
      agentTag: "tag:ai-agent",
      rules: [
        "tag:postgres:5432",
        "192.0.2.10:8443",
        "[fd7a:115c:a1e0::1]:443",
        "fd7a:115c:a1e0::2 5432",
        "tag:cache tcp:6379",
        "tag:dns udp:53,53",
        "tag:web 6:8000-8002",
        "tag:ping icmp:*",
        "tag:everything tcp:*",
      ].join("\n"),
      includeTests: true,
    });

    expect(result.grants).toEqual([
      { src: ["tag:ai-agent"], dst: ["tag:postgres"], ip: ["5432"] },
      { src: ["tag:ai-agent"], dst: ["192.0.2.10"], ip: ["8443"] },
      { src: ["tag:ai-agent"], dst: ["fd7a:115c:a1e0::1"], ip: ["443"] },
      { src: ["tag:ai-agent"], dst: ["fd7a:115c:a1e0::2"], ip: ["5432"] },
      { src: ["tag:ai-agent"], dst: ["tag:cache"], ip: ["tcp:6379"] },
      { src: ["tag:ai-agent"], dst: ["tag:dns"], ip: ["udp:53"] },
      { src: ["tag:ai-agent"], dst: ["tag:web"], ip: ["6:8000-8002"] },
      { src: ["tag:ai-agent"], dst: ["tag:ping"], ip: ["icmp:*"] },
      { src: ["tag:ai-agent"], dst: ["tag:everything"], ip: ["tcp:*"] },
    ]);
    expect(result.tests).toEqual([
      {
        src: "tag:ai-agent",
        accept: ["tag:postgres:5432", "192.0.2.10:8443"],
        deny: [SAMPLE_DENY_IP],
      },
      { src: "tag:ai-agent", proto: "tcp", accept: ["tag:cache:6379"] },
      { src: "tag:ai-agent", proto: "udp", accept: ["tag:dns:53"] },
      {
        src: "tag:ai-agent",
        proto: "6",
        accept: ["tag:web:8000", "tag:web:8001", "tag:web:8002"],
      },
      { src: "tag:ai-agent", proto: "icmp", accept: ["tag:ping:0"] },
    ]);
    expect(result.warnings.map((warning) => warning.code)).toContain("TESTS_SKIPPED_IPV6");
    expect(result.warnings.map((warning) => warning.code)).toContain("TESTS_SKIPPED_WILDCARD_PORT");
    expect(result.warnings.map((warning) => warning.code)).toContain("PLAIN_PORT_PROTOCOL");
  });

  it("flags high-risk wildcard, internet, CIDR, and self-access rules", () => {
    const risky = expectSuccess({
      agentTag: "tag:ai-agent",
      rules: "* *\ntag:ai-agent 22\ntag:prod 22-30\nautogroup:internet 443\n0.0.0.0/0 443",
      includeTests: false,
    });
    expect(risky.verdict).toBe("risk");
    const codes = risky.warnings.map((warning) => warning.code);
    expect(codes).toContain("WILDCARD_DESTINATION");
    expect(codes).toContain("AGENT_SELF_ACCESS");
    expect(codes).toContain("WILDCARD_PORTS");
    expect(codes).toContain("EXIT_NODE_ACCESS");
    expect(codes).toContain("ALL_ADDRESSES");
    expect(codes).toContain("SSH_PORT_NOTE");
  });

  it("warns about wide port ranges and self-access at review severity", () => {
    const review = expectSuccess({
      agentTag: "tag:ai-agent",
      rules: "tag:ai-agent 22\ntag:prod 1000-2000",
      includeTests: false,
    });
    expect(review.verdict).toBe("review");
    const codes = review.warnings.map((warning) => warning.code);
    expect(codes).toContain("AGENT_SELF_ACCESS");
    expect(codes).toContain("WIDE_PORT_RANGE");
    expect(codes).toContain("SSH_PORT_NOTE");
  });

  it("skips deny canary when a rule could reach the test IP and handles untestable destinations", () => {
    const openCidr = expectSuccess({
      agentTag: "tag:ai-agent",
      rules: "198.51.100.0/24 tcp:443\n192.0.2.0/24 tcp:443",
    });
    expect(openCidr.tests).toEqual([]);
    expect(openCidr.warnings.map((warning) => warning.code)).toContain("TESTS_SKIPPED_CIDR");

    const groupDest = expectSuccess({
      agentTag: "tag:ai-agent",
      rules: "group:devs tcp:443\ntag:prod tcp:443",
    });
    expect(groupDest.tests).toEqual([
      { src: "tag:ai-agent", proto: "tcp", accept: ["tag:prod:443"], deny: [SAMPLE_DENY_IP] },
    ]);
    expect(groupDest.warnings.map((warning) => warning.code)).toContain("TESTS_SKIPPED_SELECTOR");

    const hostAlias = expectSuccess({
      agentTag: "tag:ai-agent",
      rules: "build-host tcp:443\ntag:prod tcp:8080",
    });
    expect(hostAlias.tests[0]?.deny).toBeUndefined();

    const doesReachTestIp = expectSuccess({
      agentTag: "tag:ai-agent",
      rules: "0.0.0.0/0 tcp:443\ntag:prod tcp:8080",
    });
    expect(doesReachTestIp.tests).toHaveLength(1);
    expect(doesReachTestIp.tests[0]).toEqual({
      src: "tag:ai-agent",
      proto: "tcp",
      accept: ["tag:prod:8080"],
    });
  });

  it("deduplicates repeated rules and normalizes case-insensitive tags", () => {
    const result = expectSuccess({
      agentTag: "tag:ai-agent",
      rules: "TAG:Postgres tcp:5432,tcp:5432\ntag:postgres tcp:5432\n# duplicate proton\n",
      includeTests: true,
    });

    expect(result.grants).toEqual([
      { src: ["tag:ai-agent"], dst: ["tag:postgres"], ip: ["tcp:5432"] },
    ]);
    expect(result.warnings.some((warning) => warning.code === "TAG_NORMALIZED")).toBe(true);
  });

  it("handles unicode comments safely and rejects unicode in identifiers", () => {
    const unicodeComment = expectSuccess({
      agentTag: "tag:ai-agent",
      rules: "# 审查代理 — review 🤖\ntag:postgres tcp:5432 # 数据库",
    });
    expect(unicodeComment.grants).toEqual([
      { src: ["tag:ai-agent"], dst: ["tag:postgres"], ip: ["tcp:5432"] },
    ]);

    const unicodeDest = expectFailure({
      agentTag: "tag:ai-agent",
      rules: "tag:pôstgres 5432",
    });
    expect(unicodeDest.line).toBe(1);
    expect(unicodeDest.column).toBe(1);
    expect(unicodeDest.error).toContain("Invalid tag");

    const unicodeOwner = expectFailure({
      agentTag: "tag:ai-agent",
      tagOwners: "josé@example.com",
    });
    expect(unicodeOwner.field).toBe("tagOwners");

    const fullWidthPort = expectFailure({ agentTag: "tag:ai-agent", rules: "tag:db ５４３２" });
    expect(fullWidthPort.line).toBe(1);
    expect(fullWidthPort.column).toBe(8);
  });

  it("enforces line, character, and port selector bounds", () => {
    const maxLines = Array.from(
      { length: MAX_RULE_LINES },
      (_, i) => `tag:svc${i} tcp:${1000 + i}`,
    ).join("\n");
    const ok = expectSuccess({ agentTag: "tag:ai-agent", rules: maxLines, includeTests: false });
    expect(ok.summary.ruleCount).toBe(MAX_RULE_LINES);

    const tooManyLines = `${maxLines}\ntag:extra tcp:80`;
    const lineFailure = expectFailure({ agentTag: "tag:ai-agent", rules: tooManyLines });
    expect(lineFailure.line).toBe(MAX_RULE_LINES + 1);
    expect(lineFailure.error).toContain("Too many permission rules");

    const tooLarge = expectFailure({
      agentTag: "tag:ai-agent",
      rules: "#".repeat(MAX_RULES_CHARS + 1),
    });
    expect(tooLarge.field).toBe("rules");
    expect(tooLarge.error).toContain("character limit");

    const maxPorts = Array.from({ length: MAX_PORT_TOKENS_PER_RULE }, (_, i) => `${1000 + i}`).join(
      ",",
    );
    const portsOk = expectSuccess({
      agentTag: "tag:ai-agent",
      rules: `tag:db ${maxPorts}`,
      includeTests: false,
    });
    expect(portsOk.grants[0].ip).toHaveLength(MAX_PORT_TOKENS_PER_RULE);

    const portsTooMany = expectFailure({
      agentTag: "tag:ai-agent",
      rules: `tag:db ${maxPorts},9999`,
    });
    expect(portsTooMany.error).toContain("Too many port selectors");

    const longRange = expectSuccess({
      agentTag: "tag:ai-agent",
      rules: "tag:db 8000-9000",
    });
    expect(longRange.tests).toEqual([]);
    expect(longRange.warnings.map((warning) => warning.code)).toContain("TESTS_SKIPPED_WIDE_RANGE");
  });

  it("caps generated test assertions for large valid policies", () => {
    const rules = Array.from(
      { length: 60 },
      (_, i) => `tag:svc${i} tcp:${1000 + i},${2000 + i},${3000 + i},${4000 + i},${5000 + i}`,
    ).join("\n");
    const result = expectSuccess({ agentTag: "tag:ai-agent", rules });
    const acceptCount = result.tests.reduce((total, test) => total + test.accept.length, 0);
    expect(acceptCount).toBe(200);
    expect(result.warnings.map((warning) => warning.code)).toContain("TESTS_TRUNCATED");
  });

  it("rejects wrong option types instead of throwing", () => {
    expect(expectFailure({ agentTag: 42 as unknown as string }).field).toBe("agentTag");
    expect(expectFailure({ rules: [] as unknown as string }).field).toBe("rules");
    expect(expectFailure({ syntax: "legacy" as unknown as "grants" }).field).toBe("syntax");
  });
});
