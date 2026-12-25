import { AlertTriangle, CheckCircle2, FileCode, Info, ListChecks, ShieldCheck } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  COMPUTE_TYPES,
  MAX_CONFIG_CHARS,
  MICROVM_COMPUTE_TIERS,
  SAMPLE_CONFIG,
  SUPPORTED_REGION_CODES,
  SUPPORTED_REGIONS,
  SUPPORTED_RUNTIME_TAGS,
} from "./constants";
import type { AnalyzeRequest, AnalyzeResult } from "./logic";
import { meta } from "./meta";

const SHARE_HASH_LIMIT = 16_000;

type OutputTab = "report" | "json" | "cli";

const TABS: { value: OutputTab; label: string; icon: typeof FileCode }[] = [
  { value: "report", label: "Readiness report", icon: ShieldCheck },
  { value: "json", label: "Migrated JSON", icon: FileCode },
  { value: "cli", label: "CLI command", icon: ListChecks },
];

const OUTPUT_LABELS: Record<OutputTab, string> = {
  report: "Readiness report (all 10 rejection rules)",
  json: "Migrated CreateProject JSON",
  cli: "Ready-to-run aws codebuild create-project command",
};

interface SharedState {
  config?: string;
  projectName?: string;
  computeType?: string;
  runtimeTag?: string;
  region?: string;
  tab?: OutputTab;
}

const fieldClass =
  "ph-no-capture h-9 w-full min-w-0 rounded-md border border-border-default bg-canvas px-2.5 font-mono text-[12px] text-ink placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const labelClass = "text-[11px] font-medium text-ink";

function isOutputTab(value: unknown): value is OutputTab {
  return value === "report" || value === "json" || value === "cli";
}

function isSelectableCompute(value: unknown): value is string {
  return typeof value === "string" && (value === "auto" || COMPUTE_TYPES.includes(value));
}

function isSelectableRuntime(value: unknown): value is string {
  return (
    typeof value === "string" &&
    (value === "auto" || (SUPPORTED_RUNTIME_TAGS as readonly string[]).includes(value))
  );
}

export default function Tool() {
  const [config, setConfig] = useState("");
  const [projectName, setProjectName] = useState("");
  const [computeType, setComputeType] = useState("auto");
  const [runtimeTag, setRuntimeTag] = useState("auto");
  const [region, setRegion] = useState("us-east-1");
  const [tab, setTab] = useState<OutputTab>("report");
  const [error, setError] = useState<string | null>(null);
  const [analyze, setAnalyze] = useState<((request: AnalyzeRequest) => AnalyzeResult) | null>(null);

  useEffect(() => {
    let active = true;
    import("./logic")
      .then((module) => {
        if (active) setAnalyze(() => module.analyzeCodeBuildConfig);
      })
      .catch(() => {
        if (active) {
          setError("Could not load the analyzer module. Reload the page and try again.");
        }
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      setConfig(chained);
      return;
    }
    decodeStateFromHash<SharedState>().then((restored) => {
      if (!restored) return;
      if (typeof restored.config === "string") setConfig(restored.config);
      if (typeof restored.projectName === "string") setProjectName(restored.projectName);
      if (isSelectableCompute(restored.computeType)) setComputeType(restored.computeType);
      if (isSelectableRuntime(restored.runtimeTag)) setRuntimeTag(restored.runtimeTag);
      if (typeof restored.region === "string") setRegion(restored.region);
      if (isOutputTab(restored.tab)) setTab(restored.tab);
    });
  }, []);

  const result = useMemo(() => {
    if (!analyze || !config.trim()) return null;
    return analyze({
      config,
      projectName,
      computeType,
      runtimeTag,
      region,
    });
  }, [analyze, config, projectName, computeType, runtimeTag, region]);

  const resultError =
    result && !result.ok
      ? result.line
        ? `Line ${result.line}${result.column ? `, column ${result.column}` : ""}: ${result.error}`
        : result.error
      : null;

  const outputText = result?.ok
    ? tab === "report"
      ? result.reportText
      : tab === "json"
        ? result.migratedJsonText
        : result.cliText
    : "";

  const summary = useMemo(() => {
    if (!result) {
      return {
        ok: false,
        title: "Waiting for a CodeBuild config",
        detail:
          "Paste CodeBuild project JSON, a CloudFormation template, or a Terraform aws_codebuild_project resource, or click Load Example. All 10 rules and the generator run in this tab.",
      };
    }
    if (!result.ok) {
      return { ok: false, title: "Blocked: fix the input", detail: resultError ?? result.error };
    }
    const { stats } = result;
    if (stats.blocked > 0) {
      return {
        ok: false,
        title: `Blocked: ${stats.rulesFailed} rule failure${stats.rulesFailed === 1 ? "" : "s"} across ${stats.blocked} of ${stats.projects} project${stats.projects === 1 ? "" : "s"}`,
        detail: `${stats.rulesPassed} of ${stats.projects * 10} checks pass · ${stats.warnings} warning${stats.warnings === 1 ? "" : "s"}${stats.placeholders > 0 ? ` · ${stats.placeholders} placeholder${stats.placeholders === 1 ? "" : "s"} to replace` : ""} · fixes are applied in the Migrated JSON and CLI tabs`,
      };
    }
    return {
      ok: true,
      title: `Ready: all 10 rules pass for ${stats.projects} project${stats.projects === 1 ? "" : "s"}`,
      detail: `${stats.warnings} warning${stats.warnings === 1 ? "" : "s"}${stats.placeholders > 0 ? ` · ${stats.placeholders} placeholder${stats.placeholders === 1 ? "" : "s"} to replace` : ""} · ${result.formatSummary}`,
    };
  }, [result, resultError]);

  const checklists = useMemo(() => {
    if (!result?.ok) return [];
    return result.projects.slice(0, 3).map((project) => ({
      key: `${project.format}-${project.label}-${project.name}`,
      name: project.name,
      verdict: project.verdict,
      checks: project.checks,
    }));
  }, [result]);

  const warnings = useMemo(() => {
    if (!result?.ok) return [];
    const seen = new Set<string>();
    const list: string[] = [];
    for (const project of result.projects) {
      for (const warning of project.warnings) {
        if (!seen.has(warning)) {
          seen.add(warning);
          list.push(warning);
        }
      }
    }
    return list;
  }, [result]);

  const totalShareLength =
    config.length + projectName.length + computeType.length + runtimeTag.length + region.length;

  const clearError = () => setError(null);

  const handleClear = () => {
    setConfig("");
    setProjectName("");
    setComputeType("auto");
    setRuntimeTag("auto");
    setRegion("us-east-1");
    setTab("report");
    setError(null);
  };

  const selectedTier = MICROVM_COMPUTE_TIERS.find((tier) => tier.computeType === computeType);

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Check readiness"
      chainTargets={meta.chainTargets}
      outputText={outputText}
      error={error ?? resultError}
      onRun={() => {
        if (!config.trim()) {
          setError(
            "Paste a CodeBuild project JSON, CloudFormation template, or Terraform config first, or click Load Example.",
          );
          return;
        }
        setError(null);
      }}
      onLoadExample={() => {
        setConfig(SAMPLE_CONFIG);
        setProjectName("");
        setComputeType("auto");
        setRuntimeTag("auto");
        setRegion("us-east-1");
        setTab("report");
        setError(null);
      }}
      onClear={handleClear}
      onShareState={
        totalShareLength <= SHARE_HASH_LIMIT
          ? async () =>
              encodeStateToHash({
                config,
                projectName,
                computeType,
                runtimeTag,
                region,
                tab,
              })
          : undefined
      }
    >
      <div className="ph-no-capture flex min-w-0 flex-col gap-3" data-ph-no-capture>
        <div className="flex min-h-6 items-center justify-between gap-2 text-xs text-ink-muted">
          <span className="font-medium text-ink">Project config and migration target</span>
          <span className="font-mono text-[10px] tabular-nums">
            {config.length.toLocaleString("en-US")} chars
          </span>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className="flex min-w-0 flex-col gap-1 sm:col-span-2">
            <span className={labelClass}>project name override (optional, single project)</span>
            <input
              id="microvm-project-name"
              value={projectName}
              maxLength={150}
              onChange={(event) => {
                setProjectName(event.target.value);
                clearError();
              }}
              spellCheck={false}
              autoComplete="off"
              placeholder="checkout-api-microvm"
              className={fieldClass}
              data-ph-no-capture
            />
          </label>
          <label className="flex min-w-0 flex-col gap-1">
            <span className={labelClass}>BUILD_MICROVM_* compute type</span>
            <select
              id="microvm-compute-type"
              value={computeType}
              onChange={(event) => {
                setComputeType(event.target.value);
                clearError();
              }}
              className={fieldClass}
              data-ph-no-capture
            >
              <option value="auto">Auto (keep MicroVM tier, else 2GB)</option>
              {MICROVM_COMPUTE_TIERS.map((tier) => (
                <option key={tier.computeType} value={tier.computeType}>
                  {tier.computeType} — {tier.baseMemory} base / {tier.peakMemory} peak
                </option>
              ))}
            </select>
          </label>
          <label className="flex min-w-0 flex-col gap-1">
            <span className={labelClass}>runtime image tag</span>
            <select
              id="microvm-runtime-tag"
              value={runtimeTag}
              onChange={(event) => {
                setRuntimeTag(event.target.value);
                clearError();
              }}
              className={fieldClass}
              data-ph-no-capture
            >
              <option value="auto">Auto (keep valid tag, else python3.14)</option>
              {SUPPORTED_RUNTIME_TAGS.map((tag) => (
                <option key={tag} value={tag}>
                  {tag}
                </option>
              ))}
            </select>
          </label>
          <label className="flex min-w-0 flex-col gap-1 sm:col-span-2">
            <span className={labelClass}>AWS Region for the CLI command</span>
            <input
              id="microvm-region"
              value={region}
              maxLength={32}
              list="microvm-region-list"
              onChange={(event) => {
                setRegion(event.target.value);
                clearError();
              }}
              spellCheck={false}
              autoComplete="off"
              placeholder="us-east-1"
              className={fieldClass}
              data-ph-no-capture
            />
            <datalist id="microvm-region-list">
              {SUPPORTED_REGION_CODES.map((code) => (
                <option key={code} value={code} />
              ))}
            </datalist>
            <span className="text-[10px] leading-relaxed text-ink-muted">
              Supported in {SUPPORTED_REGIONS.length} Regions. Leave empty to omit --region.
            </span>
          </label>
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
            <label htmlFor="microvm-config" className="font-medium text-ink">
              CodeBuild project JSON, CloudFormation template, or Terraform HCL
            </label>
            <span className="font-mono text-[11px] tabular-nums">
              {config.length.toLocaleString("en-US")} chars
            </span>
          </div>
          <textarea
            id="microvm-config"
            value={config}
            onChange={(event) => {
              setConfig(event.target.value);
              clearError();
            }}
            spellCheck={false}
            rows={18}
            placeholder={
              '{\n  "name": "checkout-api",\n  "source": { "type": "GITHUB", "location": "https://github.com/acme/checkout-api" },\n  "artifacts": { "type": "NO_ARTIFACTS" },\n  "environment": {\n    "type": "LINUX_CONTAINER",\n    "computeType": "BUILD_GENERAL1_MEDIUM",\n    "image": "aws/codebuild/amazonlinux-x86_64-standard:5.0"\n  },\n  "serviceRole": "arn:aws:iam::111122223333:role/codebuild-role",\n  "timeoutInMinutes": 720,\n  "cache": { "type": "LOCAL" },\n  "vpcConfig": { "vpcId": "vpc-123", "subnets": ["subnet-1"], "securityGroupIds": ["sg-1"] }\n}'
            }
            className="ph-no-capture min-h-[300px] w-full min-w-0 resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[12px] leading-5 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            data-ph-no-capture
          />
        </div>

        <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-ink-muted">
          <Info size={12} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />
          <span className="min-w-0">
            Accepts CodeBuild project JSON, BatchGetProjects output, CloudFormation JSON or YAML
            with AWS::CodeBuild::Project, and Terraform aws_codebuild_project resources (up to 100
            projects, {MAX_CONFIG_CHARS.toLocaleString("en-US")} characters). CloudFormation !Ref or
            !GetAtt values and Terraform references stay as REPLACE placeholders.{" "}
            {selectedTier
              ? `${selectedTier.computeType}: ${selectedTier.baseMemory} base, up to ${selectedTier.peakMemory} peak, ${selectedTier.maxDisk} disk.`
              : "Auto keeps an existing BUILD_MICROVM_* tier or selects BUILD_MICROVM_BASE_2GB."}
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

        {checklists.length > 0 && (
          <div
            className="ph-no-capture flex flex-col gap-2.5 rounded-md border border-border-default bg-surface p-2.5"
            data-ph-no-capture
          >
            {checklists.map((entry) => (
              <div key={entry.key} className="min-w-0">
                <div className="mb-1 flex items-center justify-between gap-2 text-[11px]">
                  <span className="truncate font-medium text-ink">{entry.name}</span>
                  <span
                    className={`shrink-0 font-mono text-[10px] ${entry.verdict === "ready" ? "text-success" : "text-danger"}`}
                  >
                    {entry.verdict === "ready"
                      ? "10/10 PASS"
                      : `${entry.checks.filter((c) => c.status === "pass").length}/10 PASS`}
                  </span>
                </div>
                <ul className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                  {entry.checks.map((check) => (
                    <li
                      key={check.id}
                      className="flex min-w-0 items-start gap-1.5 text-[10px] leading-snug"
                    >
                      {check.status === "pass" ? (
                        <CheckCircle2
                          size={11}
                          strokeWidth={1.75}
                          className="mt-0.5 shrink-0 text-success"
                        />
                      ) : (
                        <AlertTriangle
                          size={11}
                          strokeWidth={1.75}
                          className="mt-0.5 shrink-0 text-danger"
                        />
                      )}
                      <span
                        className={`min-w-0 break-words ${check.status === "pass" ? "text-ink-muted" : "text-ink"}`}
                      >
                        {check.number}. {check.title}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            {result?.ok && result.projects.length > checklists.length && (
              <p className="text-[10px] text-ink-muted">
                +{result.projects.length - checklists.length} more project
                {result.projects.length - checklists.length === 1 ? "" : "s"} in the Readiness
                report tab.
              </p>
            )}
          </div>
        )}

        {warnings.length > 0 && (
          <ul
            className="ph-no-capture space-y-1 rounded-md border border-border-default bg-surface p-2.5 text-[11px] leading-relaxed text-ink-muted"
            data-ph-no-capture
          >
            {warnings.slice(0, 4).map((warning) => (
              <li key={warning} className="flex gap-1.5">
                <AlertTriangle
                  size={12}
                  strokeWidth={1.75}
                  className="mt-0.5 shrink-0 text-accent"
                />
                <span className="min-w-0 break-words">{warning}</span>
              </li>
            ))}
            {warnings.length > 4 && (
              <li className="pl-4 text-[10px] text-ink-muted">
                +{warnings.length - 4} more warning{warnings.length - 4 === 1 ? "" : "s"} in the
                Readiness report tab.
              </li>
            )}
          </ul>
        )}

        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tool-output" className="font-medium text-ink">
            {OUTPUT_LABELS[tab]}
          </label>
          <div className="inline-flex flex-wrap rounded-md border border-border-default bg-subtle p-0.5 text-[11px]">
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
          placeholder="The 10-rule readiness report, migrated create-project JSON, and create-project CLI command appear here."
          className="ph-no-capture min-h-[360px] w-full min-w-0 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[460px]"
          data-ph-no-capture
        />

        <p className="text-[11px] leading-relaxed text-ink-muted">
          AWS rejects a Lambda MicroVM project or build that uses x86, a timeout over 480 minutes, a
          custom image, registry credentials, SERVICE_ROLE image pulls, VPC or EFS, fleets or
          computeConfiguration, batch builds, local cache, a Docker image server, hostKernel, or
          Session Manager debugging. The migrated JSON removes those fields, sets ARM_LAMBDA_MICROVM
          with a managed image, keeps privilegedMode for Docker, and clamps the timeout to 480
          minutes. Buildspec files work unchanged, but Docker images and native binaries must target
          arm64.
        </p>
      </div>
    </ToolWorkspace>
  );
}
