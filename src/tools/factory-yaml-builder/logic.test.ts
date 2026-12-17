import { describe, expect, it } from "vitest";
import {
  buildFactoryYaml,
  DEFAULT_CONFIG,
  EMPTY_CONFIG,
  SAMPLE_YAML,
  validateFactoryYaml,
} from "./logic";

function validYaml(overrides: Record<string, string> = {}): string {
  const base: Record<string, string> = {
    schemaVersion: '"0.2.0"',
    name: "payments-factory",
    repositories: "  - owner: acme\n    name: payments-service",
    workerDefaults: "  model: claude-sonnet-4-6",
    blueprint: `  worker: foreman
  start:
    to: plan
  stages:
    plan:
      worker: foreman
      prompt: Propose a short plan.
      gates:
        plan-review:
          prompt: Approve this plan or request changes.
          outputs: Approval, or requested changes.
      to:
        - stage: plan
          when: The reviewer requests changes.
        - stage: implement
          when: The reviewer approves.
    implement:
      worker: implementer
      prompt: Implement the plan.
      to: end`,
  };
  const merged = { ...base, ...overrides };
  return [
    `schemaVersion: ${merged.schemaVersion}`,
    `name: ${merged.name}`,
    "repositories:",
    merged.repositories,
    "workerDefaults:",
    merged.workerDefaults,
    "blueprint:",
    merged.blueprint,
  ].join("\n");
}

describe("factory-yaml-builder logic", () => {
  it("builds a valid Open Factory Spec 0.2.0 document from the default config", () => {
    const built = buildFactoryYaml(DEFAULT_CONFIG);
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.yaml).toContain('schemaVersion: "0.2.0"');
    expect(built.yaml).toContain("name: payments-factory");
    expect(built.yaml).toContain("plan-review:");
    expect(built.yaml).toContain("stage: implement");
    const validation = validateFactoryYaml(built.yaml);
    expect(validation.ok).toBe(true);
    expect(validation.specVersion).toBe("0.2.0");
    expect(validation.stats.stages).toBe(3);
    expect(validation.stats.gates).toBe(1);
    expect(validation.companionFiles).toContain("workers/foreman/worker.md");
    expect(validation.companionFiles).toContain("workers/implementer/worker.md");
    expect(validation.companionFiles).toContain("workers/reviewer/worker.md");
  });

  it("builds a valid Warp Factories v1alpha1 document with uppercase codeForges", () => {
    const built = buildFactoryYaml({
      ...DEFAULT_CONFIG,
      specVersion: "v1alpha1",
      model: "auto",
    });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.yaml).toContain("schemaVersion: v1alpha1");
    expect(built.yaml).toContain("codeForges: [GITHUB]");
    const validation = validateFactoryYaml(built.yaml);
    expect(validation.ok).toBe(true);
    expect(validation.specVersion).toBe("v1alpha1");
  });

  it("validates the sample YAML and reports companion files", () => {
    const result = validateFactoryYaml(SAMPLE_YAML);
    expect(result.ok).toBe(true);
    expect(result.counts.errors).toBe(0);
    expect(result.report).toContain("Factory spec validation: VALID");
    expect(result.report).toContain("Companion files to add:");
  });

  it("rejects empty input and empty builder config", () => {
    expect(validateFactoryYaml("   ").ok).toBe(false);
    const built = buildFactoryYaml(EMPTY_CONFIG);
    expect(built.ok).toBe(false);
    if (!built.ok) expect(built.error).toContain("factory name");
  });

  it("reports YAML syntax errors with exact line and column", () => {
    const duplicate = validateFactoryYaml('schemaVersion: "0.2.0"\nname: one\nname: two\n');
    expect(duplicate.ok).toBe(false);
    const duplicateFinding = duplicate.findings.find((finding) => finding.severity === "error");
    expect(duplicateFinding?.line).toBe(3);
    expect(duplicateFinding?.message).toContain('Duplicate key "name"');

    const tab = validateFactoryYaml('schemaVersion: "0.2.0"\n\tname: bad\n');
    expect(tab.ok).toBe(false);
    expect(tab.findings[0]?.message).toContain("Tabs cannot indent YAML");
  });

  it("rejects missing required root fields and unknown keys", () => {
    const missing = validateFactoryYaml('schemaVersion: "0.2.0"\nname: test\n');
    expect(missing.ok).toBe(false);
    expect(missing.findings.some((finding) => finding.path === "repositories")).toBe(true);
    expect(missing.findings.some((finding) => finding.path === "workerDefaults")).toBe(true);

    const unknown = validateFactoryYaml(`${validYaml()}\nunknownKey: true\n`);
    expect(unknown.ok).toBe(false);
    expect(
      unknown.findings.some((finding) => finding.message.includes('Unknown field "unknownKey"')),
    ).toBe(true);
  });

  it("requires exactly one of model or harness in workerDefaults", () => {
    const both = validateFactoryYaml(
      validYaml({
        workerDefaults:
          "  model: auto\n  harness:\n    type: claude-code\n    model: claude-opus-4-6",
      }),
    );
    expect(both.ok).toBe(false);
    expect(
      both.findings.some((finding) => finding.message.includes("exactly one of model or harness")),
    ).toBe(true);

    const neither = validateFactoryYaml(validYaml({ workerDefaults: "  runner: linux-standard" }));
    expect(neither.ok).toBe(false);
    expect(
      neither.findings.some((finding) =>
        finding.message.includes("exactly one of model or harness"),
      ),
    ).toBe(true);
  });

  it("requires repo codeForge when multiple codeForges are listed", () => {
    const yaml = `${validYaml()}\ncodeForges:\n  - github\n  - gitlab\n`;
    const result = validateFactoryYaml(yaml);
    expect(result.ok).toBe(false);
    expect(result.findings.some((finding) => finding.path === "repositories[0].codeForge")).toBe(
      true,
    );
  });

  it("rejects reserved, duplicated, and slash-containing stage names", () => {
    const reserved = validateFactoryYaml(
      validYaml({
        blueprint: `  worker: foreman
  start:
    to: end
  stages:
    end:
      worker: foreman
      prompt: Do work.
      to: end`,
      }),
    );
    expect(reserved.ok).toBe(false);
    expect(reserved.findings.some((finding) => finding.message.includes("reserved"))).toBe(true);

    const slash = validateFactoryYaml(
      validYaml({
        blueprint: `  worker: foreman
  start:
    to: bad/name
  stages:
    bad/name:
      worker: foreman
      prompt: Do work.
      to: end`,
      }),
    );
    expect(slash.ok).toBe(false);
    expect(slash.findings.some((finding) => finding.message.includes('cannot contain "/"'))).toBe(
      true,
    );
  });

  it("rejects transitions to missing stages and unreachable end", () => {
    const missingTarget = validateFactoryYaml(
      validYaml({
        blueprint: `  worker: foreman
  start:
    to: plan
  stages:
    plan:
      worker: foreman
      prompt: Plan.
      to: missing`,
      }),
    );
    expect(missingTarget.ok).toBe(false);
    expect(
      missingTarget.findings.some((finding) =>
        finding.message.includes("not a stage in this scope"),
      ),
    ).toBe(true);

    const unreachable = validateFactoryYaml(
      validYaml({
        blueprint: `  worker: foreman
  start:
    to: plan
  stages:
    plan:
      worker: foreman
      prompt: Plan.
      to: plan`,
      }),
    );
    expect(unreachable.ok).toBe(false);
    expect(
      unreachable.findings.some((finding) => finding.message.includes("end must be reachable")),
    ).toBe(true);
  });

  it("requires gate prompt and outputs", () => {
    const result = validateFactoryYaml(
      validYaml({
        blueprint: `  worker: foreman
  start:
    to: plan
  stages:
    plan:
      worker: foreman
      prompt: Plan.
      gates:
        plan-review:
          when: Always.
      to: end`,
      }),
    );
    expect(result.ok).toBe(false);
    expect(
      result.findings.some(
        (finding) => finding.path === "blueprint.stages.plan.gates.plan-review.prompt",
      ),
    ).toBe(true);
    expect(
      result.findings.some(
        (finding) => finding.path === "blueprint.stages.plan.gates.plan-review.outputs",
      ),
    ).toBe(true);
  });

  it("rejects nested scopes staffed by an ancestor worker or the root foreman", () => {
    const ancestor = validateFactoryYaml(
      validYaml({
        blueprint: `  worker: foreman
  start:
    to: outer
  stages:
    outer:
      worker: lead
      start:
        to: inner
      stages:
        inner:
          worker: lead
          start:
            to: work
          stages:
            work:
              worker: implementer
              prompt: Do work.
              to: end
          to: end
      to: end`,
      }),
    );
    expect(ancestor.ok).toBe(false);
    expect(ancestor.findings.some((finding) => finding.message.includes("acyclic"))).toBe(true);

    const rootForeman = validateFactoryYaml(
      validYaml({
        blueprint: `  worker: foreman
  start:
    to: outer
  stages:
    outer:
      worker: lead
      start:
        to: inner
      stages:
        inner:
          worker: foreman
          prompt: Do work.
          to: end
      to: end`,
      }),
    );
    expect(rootForeman.ok).toBe(false);
    expect(
      rootForeman.findings.some((finding) => finding.message.includes("root foreman worker")),
    ).toBe(true);
  });

  it("validates hooks, networkPolicy, and MCP server rules", () => {
    const badHook = validateFactoryYaml(
      `${validYaml()}\nhooks:\n  - format: cursor\n    path: .cursor\n    allowDeferred: true\n`,
    );
    expect(badHook.ok).toBe(false);
    expect(
      badHook.findings.some((finding) =>
        finding.message.includes("allowDeferred requires a repository"),
      ),
    ).toBe(true);

    const badHost = validateFactoryYaml(
      `${validYaml()}\nnetworkPolicy:\n  allowedHosts:\n    - https://api.example.com\n`,
    );
    expect(badHost.ok).toBe(false);
    expect(badHost.findings.some((finding) => finding.message.includes("literal hostnames"))).toBe(
      true,
    );

    const badMcp = validateFactoryYaml(
      `${validYaml()}\nmcpServers:\n  linear:\n    command: npx\n    url: https://mcp.linear.app/sse\n`,
    );
    expect(badMcp.ok).toBe(false);
    expect(
      badMcp.findings.some((finding) => finding.message.includes("either command or url")),
    ).toBe(true);
  });

  it("validates Warp v1alpha1 aliases and rejects both defaults", () => {
    const bothDefaults = validateFactoryYaml(
      `schemaVersion: v1alpha1
name: payments-factory
repositories:
  - owner: acme
    name: payments-service
workerDefaults:
  model: auto
agentDefaults:
  model: auto
`,
    );
    expect(bothDefaults.ok).toBe(false);
    expect(bothDefaults.findings.some((finding) => finding.message.includes("not both"))).toBe(
      true,
    );

    const alias = validateFactoryYaml(
      `schemaVersion: v1alpha2
name: payments-factory
repositories:
  - owner: acme
    name: payments-service
workerDefaults:
  model: auto
`,
    );
    expect(alias.ok).toBe(true);
    expect(alias.findings.some((finding) => finding.severity === "warning")).toBe(true);
  });

  it("preserves Unicode names and descriptions", () => {
    const built = buildFactoryYaml({
      ...DEFAULT_CONFIG,
      name: "भुगतान-factory",
      description: "Ships fixes for café and naïve services.",
    });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.yaml).toContain("भुगतान-factory");
    const validation = validateFactoryYaml(built.yaml);
    expect(validation.ok).toBe(true);
  });
});
