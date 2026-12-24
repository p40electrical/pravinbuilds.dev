import { describe, expect, it } from "vitest";
import {
  MAX_WORKFLOW_CHARS,
  type MigrationRequest,
  type MigrationSuccess,
  migrateGitHubAppOidc,
  POLICY_CAP,
  SAMPLE_BRANCHES,
  SAMPLE_ERROR_LOG,
  SAMPLE_EXISTING_POLICIES,
  SAMPLE_REPOSITORY,
  SAMPLE_WORKFLOW,
  SAMPLE_WORKFLOW_PATH,
  TARGET_VERSION,
} from "./logic";

function runSample(overrides: Partial<MigrationRequest> = {}) {
  return migrateGitHubAppOidc({
    workflow: SAMPLE_WORKFLOW,
    repository: SAMPLE_REPOSITORY,
    workflowPath: SAMPLE_WORKFLOW_PATH,
    trustedBranches: SAMPLE_BRANCHES,
    existingPolicies: SAMPLE_EXISTING_POLICIES,
    errorLog: SAMPLE_ERROR_LOG,
    ...overrides,
  });
}

function expectSuccess(result: ReturnType<typeof migrateGitHubAppOidc>): MigrationSuccess {
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(`Expected success, got: ${result.error}`);
  return result;
}

const MINIMAL_WORKFLOW = `name: Tiny
on:
  push:
    branches: [main]
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/create-github-app-token@v3.5.0
        with:
          client-id: Iv23liExampleClientId`;

describe("github-app-oidc-migrator logic", () => {
  it("migrates the sample workflow end to end", () => {
    const result = expectSuccess(runSample());
    const output = result.migratedWorkflow;

    expect(output).toContain(`actions/create-github-app-token@${TARGET_VERSION}`);
    expect(output).not.toContain("private-key");
    expect(output).not.toContain("app-id");
    expect(output).toContain("client-id: ${{ vars.APP_CLIENT_ID }}");
    expect(output).toContain("client-id: ${{ vars.APP_CLIENT_ID }}\n");
    expect(output).toContain("id-token: write");
    expect(output).toContain("permission-contents: write");
    expect(output).toContain("repositories: shared-config");
    expect(output).not.toContain("@v3.4.0");
    expect(output).not.toContain("create-github-app-token@v3\n");

    expect(result.stats.tokenSteps).toBe(2);
    expect(result.stats.migratedSteps).toBe(2);
    expect(result.stats.upgradedRefs).toBe(2);
    expect(result.stats.removedPrivateKeys).toBe(2);
    expect(result.stats.clientIdFixes).toBe(1);
    expect(result.stats.permissionsUpdated).toBe(2);
    expect(result.stats.blockedSteps).toBe(0);
    expect(result.workflow.events).toEqual(["push", "workflow_dispatch"]);

    const releaseIndex = output.indexOf("  release:");
    const releasePermissions = output.indexOf("    permissions:", releaseIndex);
    expect(releasePermissions).toBeGreaterThan(-1);
    expect(output.slice(releasePermissions, releasePermissions + 90)).toContain(
      "    permissions:\n      contents: read\n      id-token: write",
    );
    const syncIndex = output.indexOf("  sync-mirror:");
    expect(output.slice(syncIndex)).toContain(
      "    permissions:\n      contents: read\n      id-token: write",
    );

    expect(result.budget.status).toBe("fits");
    expect(result.budget.cap).toBe(POLICY_CAP);
    expect(result.budget.existingCount).toBe(1);
    expect(result.budget.addCount).toBe(1);
    expect(result.budget.usedCount).toBe(2);
    expect(result.budget.remaining).toBe(8);
    expect(result.budget.branches.map((branch) => [branch.branch, branch.status])).toEqual([
      ["main", "covered"],
      ["release/v2", "add"],
    ]);
    expect(result.budgetText).toContain("Result: FITS");
    expect(result.budgetText).toContain(
      "acme/checkout-api | .github/workflows/release.yml | release/v2 | push, workflow_dispatch",
    );

    expect(result.warnings.some((warning) => warning.includes("switched to"))).toBe(true);
    const debugCodes = result.debugFindings.map((finding) => finding.code);
    expect(debugCodes).toContain("policy-branch-mismatch");
    expect(debugCodes).toContain("id-token-write");
    expect(result.logMatches.map((match) => match.code)).toContain("oidc-401");
    expect(result.debugText).toContain("401 Federated credential authentication failed");
    expect(result.stats.debugErrors).toBeGreaterThanOrEqual(1);
  });

  it("rejects empty, malformed, and non-workflow input", () => {
    const empty = migrateGitHubAppOidc({ workflow: "   \n" });
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.error).toContain("Paste a GitHub Actions workflow");

    const noJobs = migrateGitHubAppOidc({ workflow: "name: only\nfoo: bar\n" });
    expect(noJobs.ok).toBe(false);
    if (!noJobs.ok) expect(noJobs.error).toContain("jobs");

    const plainText = migrateGitHubAppOidc({ workflow: "hello world" });
    expect(plainText.ok).toBe(false);
    if (!plainText.ok) expect(plainText.error).toContain("not a GitHub Actions workflow");
  });

  it("reports tab indentation and oversized workflows with a line or limit error", () => {
    const tabs = migrateGitHubAppOidc({ workflow: "name: tabs\non: push\n\tjobs:\n" });
    expect(tabs.ok).toBe(false);
    if (!tabs.ok) {
      expect(tabs.line).toBe(3);
      expect(tabs.error).toContain("Tabs cannot indent YAML");
    }

    const oversized = migrateGitHubAppOidc({
      workflow: `name: big\n${"a".repeat(MAX_WORKFLOW_CHARS)}\n`,
    });
    expect(oversized.ok).toBe(false);
    if (!oversized.ok) expect(oversized.error).toContain("limit");
  });

  it("leaves an already migrated workflow byte-identical", () => {
    const workflow = `name: Already Migrated

on:
  push:
    branches: [main]

jobs:
  release:
    runs-on: ubuntu-latest
    permissions:
      contents: read
      id-token: write
    steps:
      - uses: actions/create-github-app-token@v3.5.0
        with:
          client-id: Iv23liExampleClientId`;

    const result = expectSuccess(
      migrateGitHubAppOidc({
        workflow,
        repository: "acme/app",
        workflowPath: ".github/workflows/ci.yml",
      }),
    );
    expect(result.migratedWorkflow).toBe(workflow);
    expect(result.stats.migratedSteps).toBe(1);
    expect(result.stats.upgradedRefs).toBe(0);
    expect(result.stats.removedPrivateKeys).toBe(0);
    expect(result.stats.permissionsUpdated).toBe(0);
    expect(result.jobs[0].idTokenWrite).toBe(true);
  });

  it("keeps a SHA pin and flags it for verification", () => {
    const sha = "acaece7d8da19e4b5d04e168913c70a76932682e";
    const workflow = `name: Pinned
on: push
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/create-github-app-token@${sha}
        with:
          client-id: Iv23liExampleClientId`;

    const result = expectSuccess(migrateGitHubAppOidc({ workflow }));
    expect(result.migratedWorkflow).toContain(`actions/create-github-app-token@${sha}`);
    expect(result.warnings.some((warning) => warning.includes("commit SHA"))).toBe(true);
    expect(result.debugFindings.map((finding) => finding.code)).toContain("action-sha-pin");
    expect(result.stats.upgradedRefs).toBe(0);
  });

  it("keeps private-key on enterprise steps because the preview does not federate them", () => {
    const workflow = `name: Enterprise
on: push
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/create-github-app-token@v3.5.0
        with:
          client-id: Iv23liExampleClientId
          private-key: \${{ secrets.KEY }}
          enterprise: acme-enterprise`;

    const result = expectSuccess(migrateGitHubAppOidc({ workflow }));
    expect(result.migratedWorkflow).toBe(workflow);
    expect(result.stats.blockedSteps).toBe(1);
    expect(result.stats.migratedSteps).toBe(0);
    expect(result.warnings.some((warning) => warning.includes("enterprise"))).toBe(true);
    expect(result.debugFindings.map((finding) => finding.code)).toContain("enterprise-blocked");
    expect(result.stats.debugErrors).toBeGreaterThanOrEqual(1);
  });

  it("replaces a numeric app-id with the client-id variable and explains why", () => {
    const workflow = `name: Numeric
on: push
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/create-github-app-token@v3.5.0
        with:
          app-id: 123456
          private-key: \${{ secrets.KEY }}`;

    const result = expectSuccess(migrateGitHubAppOidc({ workflow }));
    expect(result.migratedWorkflow).not.toContain("app-id");
    expect(result.migratedWorkflow).toContain("client-id: ${{ vars.APP_CLIENT_ID }}");
    expect(result.warnings.some((warning) => warning.includes("numeric app ID"))).toBe(true);
  });

  it("drops app-id when client-id is already set and repairs a numeric client-id", () => {
    const both = `name: Both
on: push
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/create-github-app-token@v3.5.0
        with:
          app-id: 987654
          client-id: Iv23liExampleClientId
          private-key: \${{ secrets.KEY }}`;

    const bothResult = expectSuccess(migrateGitHubAppOidc({ workflow: both }));
    expect(bothResult.migratedWorkflow).not.toContain("app-id");
    expect(bothResult.migratedWorkflow).not.toContain("private-key");
    expect(bothResult.migratedWorkflow).toContain("client-id: Iv23liExampleClientId");
    expect(
      bothResult.warnings.some((warning) => warning.includes("both app-id and client-id")),
    ).toBe(true);

    const numericClient = `name: NumericClient
on: push
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/create-github-app-token@v3.5.0
        with:
          client-id: 123456`;
    const numericResult = expectSuccess(migrateGitHubAppOidc({ workflow: numericClient }));
    expect(numericResult.migratedWorkflow).toContain("client-id: ${{ vars.APP_CLIENT_ID }}");
    expect(numericResult.migratedWorkflow).not.toContain("123456");
    expect(numericResult.warnings.some((warning) => warning.includes("numeric"))).toBe(true);
  });

  it("adds a with block and client-id when a step has neither", () => {
    const workflow = `name: Bare
on: push
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/create-github-app-token@v2`;

    const result = expectSuccess(migrateGitHubAppOidc({ workflow }));
    expect(result.migratedWorkflow).toContain(
      [
        "      - uses: actions/create-github-app-token@v3.5.0",
        "        with:",
        "          client-id: ${{ vars.APP_CLIENT_ID }}",
      ].join("\n"),
    );
    expect(result.migratedWorkflow).toContain(
      "    permissions:\n      contents: read\n      id-token: write",
    );
    expect(result.stats.upgradedRefs).toBe(1);
    expect(result.stats.clientIdFixes).toBe(1);
  });

  it("copies inherited workflow-level permissions into the job and adds id-token", () => {
    const workflow = `name: Inherited
on: push
permissions:
  contents: read
  pull-requests: write
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/create-github-app-token@v3.5.0
        with:
          client-id: Iv23liExampleClientId`;

    const result = expectSuccess(migrateGitHubAppOidc({ workflow }));
    expect(result.migratedWorkflow).toContain(
      [
        "  build:",
        "    permissions:",
        "      contents: read",
        "      pull-requests: write",
        "      id-token: write",
        "    runs-on: ubuntu-latest",
      ].join("\n"),
    );
    expect(result.stats.permissionsUpdated).toBe(1);
    expect(result.warnings.some((warning) => warning.includes("inherited workflow-level"))).toBe(
      true,
    );
  });

  it("updates flow-style permissions without converting them", () => {
    const workflow = `name: Flow
on: push
jobs:
  build:
    runs-on: ubuntu-latest
    permissions: { contents: read }
    steps:
      - uses: actions/create-github-app-token@v3.5.0
        with:
          client-id: Iv23liExampleClientId`;

    const result = expectSuccess(migrateGitHubAppOidc({ workflow }));
    expect(result.migratedWorkflow).toContain("permissions: { contents: read, id-token: write }");
    expect(result.stats.permissionsUpdated).toBe(1);
  });

  it("warns when the workflow has no create-github-app-token step and leaves YAML unchanged", () => {
    const workflow = `name: Plain
on: push
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4`;

    const result = expectSuccess(migrateGitHubAppOidc({ workflow }));
    expect(result.migratedWorkflow).toBe(workflow);
    expect(result.stats.tokenSteps).toBe(0);
    expect(result.stats.migratedSteps).toBe(0);
    expect(
      result.warnings.some((warning) =>
        warning.includes("No actions/create-github-app-token step"),
      ),
    ).toBe(true);
  });

  it("reports the policy budget as over the 10-policy cap", () => {
    const policies = Array.from(
      { length: POLICY_CAP },
      (_, index) => `acme/app | .github/workflows/ci.yml | b${index + 1} | push`,
    ).join("\n");

    const result = expectSuccess(
      migrateGitHubAppOidc({
        workflow: MINIMAL_WORKFLOW,
        repository: "acme/app",
        workflowPath: ".github/workflows/ci.yml",
        trustedBranches: "main",
        existingPolicies: policies,
      }),
    );

    expect(result.budget.status).toBe("over");
    expect(result.budget.existingCount).toBe(POLICY_CAP);
    expect(result.budget.addCount).toBe(1);
    expect(result.budget.usedCount).toBe(POLICY_CAP + 1);
    expect(result.budget.remaining).toBe(-1);
    expect(result.budgetText).toContain("Result: OVER CAP");
    expect(result.debugFindings.map((finding) => finding.code)).toContain("policy-cap-exceeded");
  });

  it("counts wildcard branches separately and keeps the budget at concrete branches", () => {
    const workflow = `name: Wild
on:
  push:
    branches: [main]
  workflow_dispatch:
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/create-github-app-token@v3.5.0
        with:
          client-id: Iv23liExampleClientId`;

    const result = expectSuccess(
      migrateGitHubAppOidc({
        workflow,
        repository: "acme/app",
        workflowPath: ".github/workflows/ci.yml",
        trustedBranches: "main, release/**",
        existingPolicies: "acme/app | .github/workflows/ci.yml | main | push, workflow_dispatch",
      }),
    );

    expect(result.budget.status).toBe("fits");
    expect(result.budget.branches).toHaveLength(1);
    expect(result.budget.branches[0].branch).toBe("main");
    expect(result.budget.globs).toEqual(["release/**"]);
    expect(result.budget.usedCount).toBe(1);
    expect(result.budget.remaining).toBe(9);
    expect(result.warnings.some((warning) => warning.includes("release/**"))).toBe(true);
  });

  it("marks the budget unconfigured when the repository is missing and assumes a workflow path", () => {
    const result = expectSuccess(
      migrateGitHubAppOidc({
        workflow: SAMPLE_WORKFLOW,
        trustedBranches: SAMPLE_BRANCHES,
      }),
    );
    expect(result.budget.status).toBe("unconfigured");
    expect(result.budget.assumedWorkflowPath).toBe(true);
    expect(result.budget.workflowPath).toBe(".github/workflows/release-bot.yml");
    expect(result.warnings.some((warning) => warning.includes("Repository is not set"))).toBe(true);
    expect(result.warnings.some((warning) => warning.includes("assumed"))).toBe(true);
  });

  it("rejects a malformed policy inventory line with its line number", () => {
    const result = migrateGitHubAppOidc({
      workflow: SAMPLE_WORKFLOW,
      existingPolicies: "# comment\nacme/app | .github/workflows/ci.yml | main",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain("line 2");
      expect(result.error).toContain("repository | workflow file | branch | events");
    }

    const badBranch = migrateGitHubAppOidc({
      workflow: SAMPLE_WORKFLOW,
      existingPolicies:
        "acme/app | .github/workflows/ci.yml | main | push\nacme/app | ci.yml | main | push",
    });
    expect(badBranch.ok).toBe(false);
    if (!badBranch.ok) expect(badBranch.error).toContain("line 2");
  });

  it("matches known signatures in the error log and explains each one", () => {
    const result = expectSuccess(
      runSample({
        errorLog:
          "Run actions/create-github-app-token@v3.5.0\nError: The workflow can't get an OIDC token\nInput required and not supplied: private-key",
      }),
    );
    const codes = result.logMatches.map((match) => match.code);
    expect(codes).toContain("oidc-token");
    expect(codes).toContain("private-key");
    expect(result.logMatches[0].line).toBe(2);
    expect(result.logMatches[0].fix).toContain("id-token: write");
    expect(result.debugText).toContain("Error log matches");
    expect(result.debugText).toContain("The workflow can't get an OIDC token");
  });

  it("warns about reusable workflow callers and keeps a caller policy note", () => {
    const workflow = `name: Caller
on:
  push:
    branches: [main]
jobs:
  call:
    uses: ./.github/workflows/reusable.yml
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/create-github-app-token@v3.5.0
        with:
          client-id: Iv23liExampleClientId`;

    const result = expectSuccess(
      migrateGitHubAppOidc({
        workflow,
        repository: "acme/app",
        workflowPath: ".github/workflows/caller.yml",
        trustedBranches: "main",
      }),
    );
    expect(result.jobs.find((job) => job.id === "call")?.usesReusableWorkflow).toBe(
      "./.github/workflows/reusable.yml",
    );
    expect(result.warnings.some((warning) => warning.includes("calls reusable workflow"))).toBe(
      true,
    );
    expect(result.budgetText).toContain("Reusable workflow callers in this workflow");
    expect(result.debugFindings.map((finding) => finding.code)).toContain("reusable-caller");
  });

  it("reads inline trigger lists and derives main when no branch is set", () => {
    const workflow = `name: Inline
on: [push, pull_request]
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/create-github-app-token@v3.5.0
        with:
          client-id: Iv23liExampleClientId`;

    const result = expectSuccess(
      migrateGitHubAppOidc({
        workflow,
        repository: "acme/app",
        workflowPath: ".github/workflows/ci.yml",
      }),
    );
    expect(result.workflow.events).toEqual(["push", "pull_request"]);
    expect(result.budget.branches.map((branch) => branch.branch)).toEqual(["main"]);
    expect(result.warnings.some((warning) => warning.includes("assumed main"))).toBe(true);
  });

  it("preserves Unicode names, branches, and step labels", () => {
    const workflow = `name: Déploiement 🚀
on:
  push:
    branches: [main, "release/café"]
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - name: Étape
        uses: actions/create-github-app-token@v3.5.0
        with:
          client-id: Iv23liExampleClientId`;

    const result = expectSuccess(
      migrateGitHubAppOidc({
        workflow,
        repository: "acme/app",
        workflowPath: ".github/workflows/ci.yml",
        trustedBranches: "main, release/café",
      }),
    );
    expect(result.workflow.name).toBe("Déploiement 🚀");
    expect(result.migratedWorkflow).toContain("name: Déploiement 🚀");
    expect(result.migratedWorkflow).toContain("name: Étape");
    expect(result.budget.branches.map((branch) => branch.branch)).toEqual(["main", "release/café"]);
    expect(result.budget.addCount).toBe(2);
  });

  it("normalizes CRLF input and keeps comments outside edited lines", () => {
    const workflow = `# Release workflow
name: Comments
on:
  push:
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      # token step
      - uses: actions/create-github-app-token@v3.4.0
        with:
          app-id: \${{ vars.LEGACY_APP }}
          private-key: \${{ secrets.KEY }}
`.replace(/\n/g, "\r\n");

    const result = expectSuccess(migrateGitHubAppOidc({ workflow }));
    expect(result.migratedWorkflow).not.toContain("\r");
    expect(result.migratedWorkflow).toContain("# Release workflow");
    expect(result.migratedWorkflow).toContain("# token step");
    expect(result.migratedWorkflow).toContain("client-id: ${{ vars.LEGACY_APP }}");
    expect(result.warnings.some((warning) => warning.includes("confirm"))).toBe(true);
  });

  it("handles a 60,000-character workflow without backtracking or truncation", () => {
    const longName = "x".repeat(60_000);
    const workflow = `name: ${longName}
on: push
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/create-github-app-token@v3.5.0
        with:
          client-id: Iv23liExampleClientId`;

    const result = expectSuccess(migrateGitHubAppOidc({ workflow }));
    expect(result.workflow.name).toBe(longName);
    expect(result.stats.migratedSteps).toBe(1);
  });
});
