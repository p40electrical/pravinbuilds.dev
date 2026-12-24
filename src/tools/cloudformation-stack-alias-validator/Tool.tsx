import { AlertTriangle, CheckCircle2, FileCode, Info, ListChecks, ShieldCheck } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  type AliasValidationRequest,
  SAMPLE_ACCOUNT_ID,
  SAMPLE_ACTIVE_ALIASES,
  SAMPLE_ALIAS_NAME,
  SAMPLE_EXISTING_ALIAS,
  SAMPLE_EXISTING_STACKS,
  SAMPLE_IAM_POLICY,
  SAMPLE_REGION,
  SAMPLE_STACK_ARN,
  SAMPLE_STACK_NAME,
  validateStackAlias,
} from "./logic";
import { meta } from "./meta";

const SHARE_HASH_LIMIT = 16_000;

type OutputTab = "validation" | "setAlias" | "drift" | "iam";

const TABS: { value: OutputTab; label: string; icon: typeof FileCode }[] = [
  { value: "validation", label: "Validation", icon: ShieldCheck },
  { value: "setAlias", label: "set-alias.sh", icon: FileCode },
  { value: "drift", label: "detect-stack-drift.sh", icon: ListChecks },
  { value: "iam", label: "IAM policy", icon: Info },
];

const OUTPUT_LABELS: Record<OutputTab, string> = {
  validation: "Validation report",
  setAlias: "set-alias Bash script",
  drift: "detect-stack-drift Bash script",
  iam: "Least-privilege IAM policy JSON",
};

interface SharedState {
  stackName?: string;
  aliasName?: string;
  stackArn?: string;
  existingAlias?: string;
  existingStacks?: string;
  activeAliases?: string;
  region?: string;
  accountId?: string;
  iamPolicy?: string;
  tab?: OutputTab;
}

const fieldClass =
  "ph-no-capture h-9 w-full min-w-0 rounded-md border border-border-default bg-canvas px-2.5 font-mono text-[12px] text-ink placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const areaClass =
  "ph-no-capture min-h-[84px] w-full min-w-0 resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[12px] leading-5 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const labelClass = "text-[11px] font-medium text-ink";

function isOutputTab(value: unknown): value is OutputTab {
  return value === "validation" || value === "setAlias" || value === "drift" || value === "iam";
}

export default function Tool() {
  const [stackName, setStackName] = useState("");
  const [aliasName, setAliasName] = useState("");
  const [stackArn, setStackArn] = useState("");
  const [existingAlias, setExistingAlias] = useState("");
  const [existingStacks, setExistingStacks] = useState("");
  const [activeAliases, setActiveAliases] = useState("");
  const [region, setRegion] = useState("");
  const [accountId, setAccountId] = useState("");
  const [iamPolicy, setIamPolicy] = useState("");
  const [tab, setTab] = useState<OutputTab>("validation");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      setIamPolicy(chained);
      return;
    }
    decodeStateFromHash<SharedState>().then((restored) => {
      if (!restored) return;
      if (typeof restored.stackName === "string") setStackName(restored.stackName);
      if (typeof restored.aliasName === "string") setAliasName(restored.aliasName);
      if (typeof restored.stackArn === "string") setStackArn(restored.stackArn);
      if (typeof restored.existingAlias === "string") setExistingAlias(restored.existingAlias);
      if (typeof restored.existingStacks === "string") setExistingStacks(restored.existingStacks);
      if (typeof restored.activeAliases === "string") setActiveAliases(restored.activeAliases);
      if (typeof restored.region === "string") setRegion(restored.region);
      if (typeof restored.accountId === "string") setAccountId(restored.accountId);
      if (typeof restored.iamPolicy === "string") setIamPolicy(restored.iamPolicy);
      if (isOutputTab(restored.tab)) setTab(restored.tab);
    });
  }, []);

  const hasAnyInput = [
    stackName,
    aliasName,
    stackArn,
    existingAlias,
    existingStacks,
    activeAliases,
    region,
    accountId,
    iamPolicy,
  ].some((value) => value.trim().length > 0);

  const result = useMemo(() => {
    if (!hasAnyInput) return null;
    const request: AliasValidationRequest = {
      stackName,
      aliasName,
      stackArn,
      existingAlias,
      existingStacks,
      activeAliases,
      region,
      accountId,
      iamPolicy,
    };
    return validateStackAlias(request);
  }, [
    hasAnyInput,
    stackName,
    aliasName,
    stackArn,
    existingAlias,
    existingStacks,
    activeAliases,
    region,
    accountId,
    iamPolicy,
  ]);

  const resultError =
    result && !result.ok
      ? result.line
        ? `Line ${result.line}${result.column ? `, column ${result.column}` : ""}: ${result.error}`
        : result.error
      : null;

  const outputText = result?.ok
    ? tab === "validation"
      ? result.validationText
      : tab === "setAlias"
        ? result.scriptSetAlias
        : tab === "drift"
          ? result.scriptDrift
          : result.iamPolicyText
    : "";

  const summary = useMemo(() => {
    if (!result) {
      return {
        ok: false,
        title: "Waiting for a stack name and alias",
        detail:
          "Enter the current stack name and the desired alias, or click Load Example. Validation, IAM audit, and script generation run in this tab.",
      };
    }
    if (!result.ok) {
      return { ok: false, title: "Blocked: fix the input", detail: resultError ?? result.error };
    }
    const { stats } = result;
    if (stats.blocked) {
      return {
        ok: false,
        title: `Blocked: ${stats.aliasErrors} alias error${stats.aliasErrors === 1 ? "" : "s"}`,
        detail: `${stats.aliasValid ? "Alias pattern is valid" : "Alias pattern is invalid"} · ${stats.aliasWarnings} warning${stats.aliasWarnings === 1 ? "" : "s"} · ${stats.iamErrors} IAM error${stats.iamErrors === 1 ? "" : "s"} · set-alias script replaced with a blocked stub`,
      };
    }
    if (stats.iamErrors > 0) {
      return {
        ok: false,
        title: `Alias valid: ${result.alias.name} on ${result.stack.name}`,
        detail: `Fix ${stats.iamErrors} IAM policy error${stats.iamErrors === 1 ? "" : "s"} (alias in Resource grants zero access) · ${stats.totalWarnings} warning${stats.totalWarnings === 1 ? "" : "s"}`,
      };
    }
    return {
      ok: true,
      title: `Ready: alias ${result.alias.name} on stack ${result.stack.name}`,
      detail: `${stats.existingAliasPresent ? `two-step: remove ${result.stack.existingAlias} first` : "no existing alias to remove"} · ${stats.aliasLength} characters · ${stats.iamStatements > 0 ? `${stats.iamStatements} IAM statement${stats.iamStatements === 1 ? "" : "s"} audited` : "IAM audit skipped"}${stats.totalWarnings > 0 ? ` · ${stats.totalWarnings} warning${stats.totalWarnings === 1 ? "" : "s"}` : ""}`,
    };
  }, [result, resultError]);

  const issues = useMemo(() => {
    if (!result?.ok) return [];
    const order = { error: 0, warn: 1, info: 2, ok: 3 } as const;
    return result.findings
      .filter((finding) => finding.severity === "error" || finding.severity === "warn")
      .sort((a, b) => order[a.severity] - order[b.severity]);
  }, [result]);

  const totalShareLength =
    stackName.length +
    aliasName.length +
    stackArn.length +
    existingAlias.length +
    existingStacks.length +
    activeAliases.length +
    region.length +
    accountId.length +
    iamPolicy.length;

  const clearError = () => setError(null);

  const handleClear = () => {
    setStackName("");
    setAliasName("");
    setStackArn("");
    setExistingAlias("");
    setExistingStacks("");
    setActiveAliases("");
    setRegion("");
    setAccountId("");
    setIamPolicy("");
    setTab("validation");
    setError(null);
  };

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Validate alias"
      chainTargets={meta.chainTargets}
      outputText={outputText}
      error={error ?? resultError}
      onRun={() => {
        if (!stackName.trim()) {
          setError("Enter the current CloudFormation stack name first, or click Load Example.");
          return;
        }
        if (!aliasName.trim()) {
          setError("Enter the desired stack alias name first.");
          return;
        }
        setError(null);
      }}
      onLoadExample={() => {
        setStackName(SAMPLE_STACK_NAME);
        setAliasName(SAMPLE_ALIAS_NAME);
        setStackArn(SAMPLE_STACK_ARN);
        setExistingAlias(SAMPLE_EXISTING_ALIAS);
        setExistingStacks(SAMPLE_EXISTING_STACKS);
        setActiveAliases(SAMPLE_ACTIVE_ALIASES);
        setRegion(SAMPLE_REGION);
        setAccountId(SAMPLE_ACCOUNT_ID);
        setIamPolicy(SAMPLE_IAM_POLICY);
        setTab("validation");
        setError(null);
      }}
      onClear={handleClear}
      onShareState={
        totalShareLength <= SHARE_HASH_LIMIT
          ? async () =>
              encodeStateToHash({
                stackName,
                aliasName,
                stackArn,
                existingAlias,
                existingStacks,
                activeAliases,
                region,
                accountId,
                iamPolicy,
                tab,
              })
          : undefined
      }
    >
      <div className="ph-no-capture flex min-w-0 flex-col gap-3" data-ph-no-capture>
        <div className="flex min-h-6 items-center justify-between gap-2 text-xs text-ink-muted">
          <span className="font-medium text-ink">Stack, alias, and inventory inputs</span>
          <span className="font-mono text-[10px]">
            {totalShareLength.toLocaleString("en-US")} chars
          </span>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className="flex min-w-0 flex-col gap-1">
            <span className={labelClass}>current stack name</span>
            <input
              id="cfn-stack-name"
              value={stackName}
              maxLength={512}
              onChange={(event) => {
                setStackName(event.target.value);
                clearError();
              }}
              spellCheck={false}
              autoComplete="off"
              placeholder="poc-orders-db"
              className={fieldClass}
              data-ph-no-capture
            />
          </label>
          <label className="flex min-w-0 flex-col gap-1">
            <span className={labelClass}>desired alias name</span>
            <input
              id="cfn-alias-name"
              value={aliasName}
              maxLength={512}
              onChange={(event) => {
                setAliasName(event.target.value);
                clearError();
              }}
              spellCheck={false}
              autoComplete="off"
              placeholder="prod-orders-db"
              className={fieldClass}
              data-ph-no-capture
            />
          </label>
          <label className="flex min-w-0 flex-col gap-1 sm:col-span-2">
            <span className={labelClass}>stack ARN or StackId (optional)</span>
            <input
              id="cfn-stack-arn"
              value={stackArn}
              maxLength={2048}
              onChange={(event) => {
                setStackArn(event.target.value);
                clearError();
              }}
              spellCheck={false}
              autoComplete="off"
              placeholder="arn:aws:cloudformation:us-east-1:123456789012:stack/poc-orders-db/abc9dbf0-43c2-11e3-a6e8-50fa526be49c"
              className={fieldClass}
              data-ph-no-capture
            />
            <span className="text-[10px] leading-relaxed text-ink-muted">
              When present, the ARN&apos;s partition, Region, account, and stack name are
              authoritative and the set-alias script targets the ARN.
            </span>
          </label>
          <label className="flex min-w-0 flex-col gap-1">
            <span className={labelClass}>existing alias on this stack (optional)</span>
            <input
              id="cfn-existing-alias"
              value={existingAlias}
              maxLength={512}
              onChange={(event) => {
                setExistingAlias(event.target.value);
                clearError();
              }}
              spellCheck={false}
              autoComplete="off"
              placeholder="legacy-orders-db"
              className={fieldClass}
              data-ph-no-capture
            />
          </label>
          <div className="grid min-w-0 grid-cols-2 gap-2">
            <label className="flex min-w-0 flex-col gap-1">
              <span className={labelClass}>region</span>
              <input
                id="cfn-region"
                value={region}
                maxLength={64}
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
            </label>
            <label className="flex min-w-0 flex-col gap-1">
              <span className={labelClass}>account ID</span>
              <input
                id="cfn-account-id"
                value={accountId}
                maxLength={64}
                onChange={(event) => {
                  setAccountId(event.target.value);
                  clearError();
                }}
                spellCheck={false}
                autoComplete="off"
                placeholder="123456789012"
                className={fieldClass}
                data-ph-no-capture
              />
            </label>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-1.5">
            <div className="flex min-h-5 items-center justify-between gap-2 text-xs text-ink-muted">
              <label htmlFor="cfn-existing-stacks" className="font-medium text-ink">
                existing stack names (optional)
              </label>
              <span className="font-mono text-[10px] tabular-nums">
                {existingStacks.length.toLocaleString("en-US")} chars
              </span>
            </div>
            <textarea
              id="cfn-existing-stacks"
              value={existingStacks}
              onChange={(event) => {
                setExistingStacks(event.target.value);
                clearError();
              }}
              spellCheck={false}
              rows={4}
              placeholder={"# one name per line or comma-separated\npoc-orders-db\nlegacy-vpc"}
              className={areaClass}
              data-ph-no-capture
            />
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <div className="flex min-h-5 items-center justify-between gap-2 text-xs text-ink-muted">
              <label htmlFor="cfn-active-aliases" className="font-medium text-ink">
                active aliases: alias | stack (optional)
              </label>
              <span className="font-mono text-[10px] tabular-nums">
                {activeAliases.length.toLocaleString("en-US")} chars
              </span>
            </div>
            <textarea
              id="cfn-active-aliases"
              value={activeAliases}
              onChange={(event) => {
                setActiveAliases(event.target.value);
                clearError();
              }}
              spellCheck={false}
              rows={4}
              placeholder={"# alias | stack that owns it\nlegacy-orders-db | poc-orders-db"}
              className={areaClass}
              data-ph-no-capture
            />
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex min-h-5 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
            <label htmlFor="cfn-iam-policy" className="font-medium text-ink">
              IAM policy JSON to audit (optional)
            </label>
            <span className="font-mono text-[10px] tabular-nums">
              {iamPolicy.length.toLocaleString("en-US")} chars
            </span>
          </div>
          <textarea
            id="cfn-iam-policy"
            value={iamPolicy}
            onChange={(event) => {
              setIamPolicy(event.target.value);
              clearError();
            }}
            spellCheck={false}
            rows={8}
            placeholder={
              '{\n  "Version": "2012-10-17",\n  "Statement": [\n    {\n      "Effect": "Allow",\n      "Action": "cloudformation:DescribeStacks",\n      "Resource": "arn:aws:cloudformation:us-east-1:123456789012:stack/poc-orders-db/*"\n    }\n  ]\n}'
            }
            className="ph-no-capture min-h-[150px] w-full min-w-0 resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[12px] leading-5 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            data-ph-no-capture
          />
        </div>

        <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-ink-muted">
          <Info size={12} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />
          <span className="min-w-0">
            Alias rules:{" "}
            <code className="font-mono text-[10px]">^[A-Za-z][A-Za-z0-9-]&#123;0,127&#125;$</code>{" "}
            (ASCII letters, digits, hyphens; starts with a letter; case-sensitive). Limits: 100,000
            IAM policy characters, 50,000 characters per inventory list, 500 stack names, 500 active
            aliases, 200 statements. Everything runs in this tab.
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

        {issues.length > 0 && (
          <ul
            className="ph-no-capture space-y-1 rounded-md border border-border-default bg-surface p-2.5 text-[11px] leading-relaxed text-ink-muted"
            data-ph-no-capture
          >
            {issues.slice(0, 8).map((finding) => (
              <li key={`${finding.code}-${finding.message}`} className="flex gap-1.5">
                <AlertTriangle
                  size={12}
                  strokeWidth={1.75}
                  className={`mt-0.5 shrink-0 ${finding.severity === "error" ? "text-danger" : "text-accent"}`}
                />
                <span
                  className={`min-w-0 break-words ${finding.severity === "error" ? "text-danger" : ""}`}
                >
                  {finding.message}
                </span>
              </li>
            ))}
            {issues.length > 8 && (
              <li className="pl-4 text-[10px] text-ink-muted">
                +{issues.length - 8} more in the Validation tab.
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
          placeholder="The validation report, set-alias script, drift detection script, and IAM policy appear here."
          className="ph-no-capture min-h-[360px] w-full min-w-0 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[460px]"
          data-ph-no-capture
        />

        <p className="text-[11px] leading-relaxed text-ink-muted">
          SetAlias adds a second name; the stack ARN, stack ID, physical resource IDs, and
          deployment history do not change. A stack holds one alias, so the set-alias script removes
          the current alias before setting the new one. The IAM policy keeps Resource &quot;*&quot;
          only for DescribeStackDriftDetectionStatus and BatchDescribeTypeConfigurations, which do
          not support resource-level permissions; stack actions stay scoped to the stack ARN because
          an alias in Resource grants zero access.
        </p>
      </div>
    </ToolWorkspace>
  );
}
