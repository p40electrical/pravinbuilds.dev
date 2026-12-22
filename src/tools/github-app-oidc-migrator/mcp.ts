import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import {
  checkCombinedInputBytes,
  fail,
  ok,
  readArguments,
  readString,
} from "../../lib/mcp-contract.ts";
import { migrateGitHubAppOidc } from "./logic.ts";

const MAX_INPUT_BYTES = 131_072;

export const toolDefinition: McpToolDefinition<string> = {
  name: "github_app_oidc_migrator",
  slug: "github-app-oidc-migrator",
  description:
    "Migrate a GitHub Actions workflow from actions/create-github-app-token private-key auth to v3.5.0 OIDC: swap app-id for client-id, remove private-key, add id-token: write, budget workload federation policies against the 10-policy preview cap, and diagnose 401 federated credential errors.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      workflow: {
        type: "string",
        description:
          "GitHub Actions workflow YAML using actions/create-github-app-token. Maximum 200,000 characters.",
      },
      repository: {
        type: "string",
        description: "Repository in owner/repo form for the policy budget and 401 checks.",
      },
      workflowPath: {
        type: "string",
        description:
          "Workflow file path such as .github/workflows/release.yml, used to compare workload federation policies.",
      },
      trustedBranches: {
        type: "string",
        description:
          "Comma-separated branch names to trust. Empty derives concrete branches from triggers, or falls back to main.",
      },
      existingPolicies: {
        type: "string",
        description:
          'Existing app policies, one per line: "repository | workflow file | branch | events". Lines starting with # are ignored.',
      },
      errorLog: {
        type: "string",
        description: "Optional failing step log to match against known OIDC error signatures.",
      },
    },
    required: ["workflow"],
    additionalProperties: false,
  },
  annotations: {
    title: "GitHub App OIDC Migrator & Policy Budgeter",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const args = readArguments(input);
    if (!args.ok) return args;

    const workflow = readString(args.args, "workflow", { required: true });
    if (!workflow.ok) return workflow;
    const repository = readString(args.args, "repository");
    if (!repository.ok) return repository;
    const workflowPath = readString(args.args, "workflowPath");
    if (!workflowPath.ok) return workflowPath;
    const trustedBranches = readString(args.args, "trustedBranches", { maxLength: 600 });
    if (!trustedBranches.ok) return trustedBranches;
    const existingPolicies = readString(args.args, "existingPolicies");
    if (!existingPolicies.ok) return existingPolicies;
    const errorLog = readString(args.args, "errorLog");
    if (!errorLog.ok) return errorLog;

    const tooLarge = checkCombinedInputBytes(
      [
        { field: "workflow", value: workflow.value },
        { field: "repository", value: repository.value },
        { field: "workflowPath", value: workflowPath.value },
        { field: "trustedBranches", value: trustedBranches.value },
        { field: "existingPolicies", value: existingPolicies.value },
        { field: "errorLog", value: errorLog.value },
      ],
      MAX_INPUT_BYTES,
    );
    if (tooLarge) return tooLarge;

    const result = migrateGitHubAppOidc({
      workflow: workflow.value,
      repository: repository.value,
      workflowPath: workflowPath.value,
      trustedBranches: trustedBranches.value,
      existingPolicies: existingPolicies.value,
      errorLog: errorLog.value,
    });
    if (!result.ok) return fail(result.error, { line: result.line, column: result.column });

    const payload = {
      migratedWorkflow: result.migratedWorkflow,
      stats: result.stats,
      workflow: result.workflow,
      jobs: result.jobs,
      budget: result.budget,
      budgetText: result.budgetText,
      warnings: result.warnings,
      debugFindings: result.debugFindings,
      logMatches: result.logMatches,
      debugText: result.debugText,
    };

    return ok(JSON.stringify(payload, null, 2), {
      tokenSteps: result.stats.tokenSteps,
      migratedSteps: result.stats.migratedSteps,
      upgradedRefs: result.stats.upgradedRefs,
      policiesUsed: result.stats.usedPolicies,
      policiesAdded: result.stats.addPolicies,
      policyCap: result.stats.policyCap,
      debugErrors: result.stats.debugErrors,
    });
  },
};
