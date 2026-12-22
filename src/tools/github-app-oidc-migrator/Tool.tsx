import { AlertTriangle, CheckCircle2, FileCode, Info, ListChecks, ShieldCheck } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  type MigrationSuccess,
  migrateGitHubAppOidc,
  SAMPLE_BRANCHES,
  SAMPLE_ERROR_LOG,
  SAMPLE_EXISTING_POLICIES,
  SAMPLE_REPOSITORY,
  SAMPLE_WORKFLOW,
  SAMPLE_WORKFLOW_PATH,
} from "./logic";
import { meta } from "./meta";

const SHARE_HASH_LIMIT = 16_000;

type OutputTab = "workflow" | "budget" | "debug";

const TABS: { value: OutputTab; label: string; icon: typeof FileCode }[] = [
  { value: "workflow", label: "Migrated workflow", icon: FileCode },
  { value: "budget", label: "Policy budget", icon: ListChecks },
  { value: "debug", label: "401 debug", icon: ShieldCheck },
];

interface SharedState {
  workflow?: string;
  repository?: string;
  workflowPath?: string;
  trustedBranches?: string;
  existingPolicies?: string;
  errorLog?: string;
  tab?: OutputTab;
}

const fieldClass =
  "ph-no-capture h-9 w-full min-w-0 rounded-md border border-border-default bg-canvas px-2.5 font-mono text-[12px] text-ink placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const labelClass = "text-[11px] font-medium text-ink";

function budgetDetail(result: MigrationSuccess): string {
  const { budget } = result;
  if (budget.status === "unconfigured") return "Add a repository to count policies";
  if (budget.status === "fits") {
    return `${budget.usedCount} of ${budget.cap} policies used, ${budget.remaining} left`;
  }
  return `Over the ${budget.cap}-policy cap: ${budget.usedCount} would be used`;
}

export default function Tool() {
  const [workflow, setWorkflow] = useState("");
  const [repository, setRepository] = useState("");
  const [workflowPath, setWorkflowPath] = useState("");
  const [trustedBranches, setTrustedBranches] = useState("");
  const [existingPolicies, setExistingPolicies] = useState("");
  const [errorLog, setErrorLog] = useState("");
  const [tab, setTab] = useState<OutputTab>("workflow");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      setWorkflow(chained);
      return;
    }
    decodeStateFromHash<SharedState>().then((restored) => {
      if (!restored) return;
      if (typeof restored.workflow === "string") setWorkflow(restored.workflow);
      if (typeof restored.repository === "string") setRepository(restored.repository);
      if (typeof restored.workflowPath === "string") setWorkflowPath(restored.workflowPath);
      if (typeof restored.trustedBranches === "string")
        setTrustedBranches(restored.trustedBranches);
      if (typeof restored.existingPolicies === "string") {
        setExistingPolicies(restored.existingPolicies);
      }
      if (typeof restored.errorLog === "string") setErrorLog(restored.errorLog);
      if (restored.tab === "workflow" || restored.tab === "budget" || restored.tab === "debug") {
        setTab(restored.tab);
      }
    });
  }, []);

  const result = useMemo(() => {
    if (!workflow.trim()) return null;
    return migrateGitHubAppOidc({
      workflow,
      repository,
      workflowPath,
      trustedBranches,
      existingPolicies,
      errorLog,
    });
  }, [workflow, repository, workflowPath, trustedBranches, existingPolicies, errorLog]);

  const resultError =
    result && !result.ok
      ? result.line
        ? `Line ${result.line}: ${result.error}`
        : result.error
      : null;

  const outputText = result?.ok
    ? tab === "workflow"
      ? result.migratedWorkflow
      : tab === "budget"
        ? result.budgetText
        : result.debugText
    : "";

  const summary = useMemo(() => {
    if (!workflow.trim() || !result) {
      return {
        ok: false,
        title: "Waiting for a workflow",
        detail:
          "Paste a GitHub Actions workflow YAML or click Load Example. Migration, policy budget, and 401 debugging run in this tab.",
      };
    }
    if (!result.ok) {
      return {
        ok: false,
        title: "Blocked: fix the input",
        detail: resultError ?? result.error,
      };
    }
    if (result.stats.tokenSteps === 0) {
      return {
        ok: false,
        title: "No create-github-app-token steps found",
        detail:
          "The YAML is unchanged. Enter a repository and existing policies to use the budget and debug report.",
      };
    }
    const { stats } = result;
    return {
      ok: true,
      title: `Ready: ${stats.migratedSteps} of ${stats.tokenSteps} token step${stats.tokenSteps === 1 ? "" : "s"} on OIDC`,
      detail: `${stats.upgradedRefs} ref upgrade${stats.upgradedRefs === 1 ? "" : "s"} · ${stats.removedPrivateKeys} private-key input${stats.removedPrivateKeys === 1 ? "" : "s"} removed · ${stats.permissionsUpdated} permission update${stats.permissionsUpdated === 1 ? "" : "s"} · ${budgetDetail(result)}`,
    };
  }, [workflow, result, resultError]);

  const totalShareLength =
    workflow.length +
    repository.length +
    workflowPath.length +
    trustedBranches.length +
    existingPolicies.length +
    errorLog.length;

  const handleClear = () => {
    setWorkflow("");
    setRepository("");
    setWorkflowPath("");
    setTrustedBranches("");
    setExistingPolicies("");
    setErrorLog("");
    setTab("workflow");
    setError(null);
  };

  const budget = result?.ok ? result.budget : null;
  const meterPercent =
    budget && budget.status !== "unconfigured"
      ? Math.min(100, Math.round((budget.usedCount / budget.cap) * 100))
      : 0;
  const overCap = budget ? budget.status === "over" || budget.status === "existing-over" : false;
  const tokenStepsMissing = result?.ok && result.stats.tokenSteps === 0;

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Migrate workflow"
      outputText={outputText}
      error={
        error ??
        resultError ??
        (tokenStepsMissing
          ? "No actions/create-github-app-token step was found in this workflow. Check the YAML or click Load Example."
          : null)
      }
      onRun={() => {
        if (!workflow.trim()) {
          setError("Paste a GitHub Actions workflow YAML first, or click Load Example.");
          return;
        }
        setError(null);
      }}
      onLoadExample={() => {
        setWorkflow(SAMPLE_WORKFLOW);
        setRepository(SAMPLE_REPOSITORY);
        setWorkflowPath(SAMPLE_WORKFLOW_PATH);
        setTrustedBranches(SAMPLE_BRANCHES);
        setExistingPolicies(SAMPLE_EXISTING_POLICIES);
        setErrorLog(SAMPLE_ERROR_LOG);
        setTab("workflow");
        setError(null);
      }}
      onClear={handleClear}
      onShareState={
        totalShareLength <= SHARE_HASH_LIMIT
          ? async () =>
              encodeStateToHash({
                workflow,
                repository,
                workflowPath,
                trustedBranches,
                existingPolicies,
                errorLog,
                tab,
              })
          : undefined
      }
    >
      <div className="ph-no-capture flex min-w-0 flex-col gap-3" data-ph-no-capture>
        <div className="flex min-h-6 items-center justify-between gap-2 text-xs text-ink-muted">
          <span className="font-medium text-ink">Workflow and policy inputs</span>
          <span className="font-mono text-[10px]">
            {workflow.length.toLocaleString("en-US")} chars
          </span>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className="flex min-w-0 flex-col gap-1">
            <span className={labelClass}>repository (owner/repo)</span>
            <input
              id="oidc-repo"
              value={repository}
              maxLength={120}
              onChange={(event) => {
                setRepository(event.target.value);
                setError(null);
              }}
              spellCheck={false}
              placeholder="acme/checkout-api"
              className={fieldClass}
              data-ph-no-capture
            />
          </label>
          <label className="flex min-w-0 flex-col gap-1">
            <span className={labelClass}>workflow file path</span>
            <input
              id="oidc-workflow-path"
              value={workflowPath}
              maxLength={200}
              onChange={(event) => {
                setWorkflowPath(event.target.value);
                setError(null);
              }}
              spellCheck={false}
              placeholder=".github/workflows/release.yml"
              className={fieldClass}
              data-ph-no-capture
            />
          </label>
          <label className="flex min-w-0 flex-col gap-1 sm:col-span-2">
            <span className={labelClass}>trusted branches (comma-separated)</span>
            <input
              id="oidc-branches"
              value={trustedBranches}
              maxLength={600}
              onChange={(event) => {
                setTrustedBranches(event.target.value);
                setError(null);
              }}
              spellCheck={false}
              placeholder="main, release/v2"
              className={fieldClass}
              data-ph-no-capture
            />
            <span className="text-[10px] leading-relaxed text-ink-muted">
              One policy per concrete branch. Leave empty to derive concrete branches from the
              workflow triggers, or fall back to main.
            </span>
          </label>
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
            <label htmlFor="oidc-workflow" className="font-medium text-ink">
              Workflow YAML
            </label>
            <span className="font-mono text-[11px] tabular-nums">
              {workflow.length.toLocaleString("en-US")} chars
            </span>
          </div>
          <textarea
            id="oidc-workflow"
            value={workflow}
            onChange={(event) => {
              setWorkflow(event.target.value);
              setError(null);
            }}
            spellCheck={false}
            rows={18}
            placeholder={
              "name: Release Bot\non:\n  push:\n    branches: [main]\njobs:\n  release:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/create-github-app-token@v3.4.0\n        with:\n          app-id: ${{ vars.APP_ID }}\n          private-key: ${{ secrets.APP_PRIVATE_KEY }}"
            }
            className="ph-no-capture min-h-[300px] w-full min-w-0 resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[12px] leading-5 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            data-ph-no-capture
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
            <label htmlFor="oidc-policies" className="font-medium text-ink">
              Existing workload federation policies (optional)
            </label>
            <span className="font-mono text-[11px] tabular-nums">
              {existingPolicies.length.toLocaleString("en-US")} chars
            </span>
          </div>
          <textarea
            id="oidc-policies"
            value={existingPolicies}
            onChange={(event) => {
              setExistingPolicies(event.target.value);
              setError(null);
            }}
            spellCheck={false}
            rows={4}
            placeholder={
              "# repository | workflow file | branch | events\nacme/checkout-api | .github/workflows/release.yml | main | push, workflow_dispatch"
            }
            className="ph-no-capture min-h-[96px] w-full min-w-0 resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[12px] leading-5 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            data-ph-no-capture
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
            <label htmlFor="oidc-error-log" className="font-medium text-ink">
              Failing step log (optional)
            </label>
            <span className="font-mono text-[11px] tabular-nums">
              {errorLog.length.toLocaleString("en-US")} chars
            </span>
          </div>
          <textarea
            id="oidc-error-log"
            value={errorLog}
            onChange={(event) => {
              setErrorLog(event.target.value);
              setError(null);
            }}
            spellCheck={false}
            rows={4}
            placeholder={
              'Error: 401 Federated credential authentication failed\nclaims: {"repository":"acme/checkout-api", ...}'
            }
            className="ph-no-capture min-h-[96px] w-full min-w-0 resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[12px] leading-5 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            data-ph-no-capture
          />
        </div>

        <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-ink-muted">
          <Info size={12} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />
          <span className="min-w-0">
            Limits: 200,000 workflow characters, 50,000 error-log characters, 100 policy lines. The
            migrator keeps comments and formatting outside the lines it edits. Workload federation
            is a GitHub public preview dated 18 December 2026; the policy cap is 10 per app.
          </span>
        </p>
      </div>

      <div className="flex min-w-0 flex-col gap-3">
        <output
          className="ph-no-capture flex items-start gap-2 rounded-md border border-border-default bg-subtle px-3 py-2.5 text-xs text-ink"
          data-ph-no-capture
        >
          <span className="mt-0.5 shrink-0 rounded bg-accent/10 p-1 text-accent">
            {summary.ok ? (
              <CheckCircle2 size={12} strokeWidth={1.75} />
            ) : (
              <AlertTriangle size={12} strokeWidth={1.75} />
            )}
          </span>
          <span className="min-w-0">
            <span className="block font-medium">{summary.title}</span>
            <span className="mt-0.5 block break-words leading-relaxed text-ink-muted">
              {summary.detail}
            </span>
          </span>
        </output>

        {budget && budget.status !== "unconfigured" && (
          <div
            className="ph-no-capture rounded-md border border-border-default bg-surface p-3"
            data-ph-no-capture
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-medium text-ink">Policy budget</span>
              <span
                className={`font-mono text-[11px] tabular-nums ${overCap ? "text-danger" : "text-ink-muted"}`}
              >
                {budget.usedCount} / {budget.cap} policies used
              </span>
            </div>
            <div
              role="progressbar"
              aria-label="Workload federation policies used against the 10-policy cap"
              aria-valuemin={0}
              aria-valuemax={budget.cap}
              aria-valuenow={Math.min(budget.usedCount, budget.cap)}
              className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-subtle"
            >
              <div
                className={`h-full rounded-full ${overCap ? "bg-danger" : "bg-accent"}`}
                style={{ width: `${meterPercent}%` }}
              />
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-ink-muted">
              {budget.addCount} new polic{budget.addCount === 1 ? "y" : "ies"} needed for{" "}
              {budget.branches.map((branch) => branch.branch).join(", ")};{" "}
              {budget.remaining >= 0
                ? `${budget.remaining} slot${budget.remaining === 1 ? "" : "s"} remain.`
                : `${Math.abs(budget.remaining)} over the cap.`}
            </p>
          </div>
        )}

        {result?.ok && result.warnings.length > 0 && (
          <ul className="space-y-1 rounded-md border border-border-default bg-surface p-2.5 text-[11px] leading-relaxed text-ink-muted">
            {result.warnings.map((warning) => (
              <li key={warning} className="flex gap-1.5">
                <AlertTriangle
                  size={12}
                  strokeWidth={1.75}
                  className="mt-0.5 shrink-0 text-accent"
                />
                <span className="min-w-0 break-words">{warning}</span>
              </li>
            ))}
          </ul>
        )}

        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tool-output" className="font-medium text-ink">
            {tab === "workflow"
              ? "Migrated workflow YAML"
              : tab === "budget"
                ? "Policy budget report"
                : "401 debug report"}
          </label>
          <div className="inline-flex rounded-md border border-border-default bg-subtle p-0.5 text-[11px]">
            {TABS.map((option) => {
              const Icon = option.icon;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={tab === option.value}
                  onClick={() => setTab(option.value)}
                  className={`inline-flex items-center gap-1 rounded px-2 py-1 font-medium transition-colors ${
                    tab === option.value
                      ? "bg-surface text-ink shadow-sm"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  <Icon size={12} strokeWidth={1.75} />
                  {option.label}
                </button>
              );
            })}
          </div>
        </div>

        <textarea
          id="tool-output"
          readOnly
          value={outputText}
          spellCheck={false}
          placeholder="The migrated workflow, policy budget, and 401 debug report appear here."
          className="ph-no-capture min-h-[360px] w-full min-w-0 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[460px]"
          data-ph-no-capture
        />

        <p className="text-[11px] leading-relaxed text-ink-muted">
          The migrator upgrades the action to v3.5.0, removes private-key, swaps app-id for
          client-id, and adds id-token: write per job. It stops on steps that set enterprise,
          because those still need a private key in the preview. Copy the policy budget lines into
          the app&apos;s Workload federation tab, then delete the APP_PRIVATE_KEY secret once every
          workflow has moved.
        </p>
      </div>
    </ToolWorkspace>
  );
}
