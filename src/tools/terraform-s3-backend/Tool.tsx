import {
  AlertCircle,
  AlertTriangle,
  Braces,
  CheckCircle2,
  Cloud,
  Database,
  FileText,
  Folder,
  Info,
  KeyRound,
  Lock,
  ShieldCheck,
  Terminal,
  UserCheck,
  XCircle,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  type BackendResult,
  type BackendVerdict,
  type BackendWarning,
  DEFAULT_REGION,
  formatBackendFailure,
  generateBackend,
  type LockMode,
  SAMPLE_BUCKET,
  SAMPLE_KEY,
  SAMPLE_KMS_KEY_ID,
  SAMPLE_PROFILE,
  SAMPLE_ROLE_ARN,
  type WarningSeverity,
} from "./logic";
import { meta } from "./meta";

type OutputTab = "backend" | "bootstrap" | "iam";

interface SharedState {
  bucket?: string;
  key?: string;
  region?: string;
  profile?: string;
  roleArn?: string;
  lockMode?: LockMode;
  dynamodbTable?: string;
  kmsKeyId?: string;
  workspaceKeyPrefix?: string;
  encrypt?: boolean;
  tab?: OutputTab;
}

const REGION_OPTIONS = [
  "us-east-1",
  "us-east-2",
  "us-west-1",
  "us-west-2",
  "eu-west-1",
  "eu-west-2",
  "eu-west-3",
  "eu-central-1",
  "eu-north-1",
  "ap-south-1",
  "ap-southeast-1",
  "ap-southeast-2",
  "ap-northeast-1",
  "ca-central-1",
  "sa-east-1",
  "us-gov-west-1",
  "cn-north-1",
];

const TABS: Array<{ id: OutputTab; label: string; icon: typeof FileText }> = [
  { id: "backend", label: "backend.tf", icon: FileText },
  { id: "bootstrap", label: "bootstrap.sh", icon: Terminal },
  { id: "iam", label: "iam-policy.json", icon: Braces },
];

function lockModeLabel(mode: LockMode): string {
  if (mode === "native") return "S3 native (use_lockfile)";
  if (mode === "dynamodb") return "DynamoDB (deprecated)";
  return "Both (migration)";
}

function verdictLabel(verdict: BackendVerdict): string {
  if (verdict === "pass") return "Pass — no medium or high findings";
  if (verdict === "review") return "Review — warnings to check";
  return "Risk — fix high-severity findings";
}

function verdictClasses(verdict: BackendVerdict): string {
  if (verdict === "pass") return "border-success/30 bg-success/10 text-success";
  if (verdict === "review") return "border-accent/30 bg-accent/10 text-accent";
  return "border-danger/30 bg-danger/10 text-danger";
}

function verdictIcon(verdict: BackendVerdict) {
  if (verdict === "pass") return <CheckCircle2 size={16} strokeWidth={1.75} />;
  if (verdict === "review") return <AlertTriangle size={16} strokeWidth={1.75} />;
  return <XCircle size={16} strokeWidth={1.75} />;
}

function severityClasses(severity: WarningSeverity): string {
  if (severity === "high") return "border-danger/30 bg-danger/10 text-danger";
  if (severity === "medium") return "border-accent/30 bg-accent/10 text-accent";
  return "border-border-default bg-subtle text-ink-muted";
}

export default function Tool() {
  const [bucket, setBucket] = useState("");
  const [key, setKey] = useState("");
  const [region, setRegion] = useState(DEFAULT_REGION);
  const [profile, setProfile] = useState("");
  const [roleArn, setRoleArn] = useState("");
  const [lockMode, setLockMode] = useState<LockMode>("native");
  const [dynamodbTable, setDynamodbTable] = useState("");
  const [kmsKeyId, setKmsKeyId] = useState("");
  const [workspaceKeyPrefix, setWorkspaceKeyPrefix] = useState("");
  const [encrypt, setEncrypt] = useState(true);
  const [activeTab, setActiveTab] = useState<OutputTab>("backend");
  const [manualError, setManualError] = useState<string | null>(null);

  useEffect(() => {
    decodeStateFromHash<SharedState>().then((restored) => {
      if (!restored) return;
      if (typeof restored.bucket === "string") setBucket(restored.bucket);
      if (typeof restored.key === "string") setKey(restored.key);
      if (typeof restored.region === "string") setRegion(restored.region);
      if (typeof restored.profile === "string") setProfile(restored.profile);
      if (typeof restored.roleArn === "string") setRoleArn(restored.roleArn);
      if (
        restored.lockMode === "native" ||
        restored.lockMode === "dynamodb" ||
        restored.lockMode === "both"
      ) {
        setLockMode(restored.lockMode);
      }
      if (typeof restored.dynamodbTable === "string") setDynamodbTable(restored.dynamodbTable);
      if (typeof restored.kmsKeyId === "string") setKmsKeyId(restored.kmsKeyId);
      if (typeof restored.workspaceKeyPrefix === "string") {
        setWorkspaceKeyPrefix(restored.workspaceKeyPrefix);
      }
      if (typeof restored.encrypt === "boolean") setEncrypt(restored.encrypt);
      if (restored.tab === "backend" || restored.tab === "bootstrap" || restored.tab === "iam") {
        setActiveTab(restored.tab);
      }
    });
  }, []);

  const idle = !bucket.trim() && !key.trim();

  const result: BackendResult | null = useMemo(() => {
    if (idle) return null;
    return generateBackend({
      bucket,
      key,
      region,
      profile,
      roleArn,
      lockMode,
      dynamodbTable,
      kmsKeyId,
      workspaceKeyPrefix,
      encrypt,
    });
  }, [
    idle,
    bucket,
    key,
    region,
    profile,
    roleArn,
    lockMode,
    dynamodbTable,
    kmsKeyId,
    workspaceKeyPrefix,
    encrypt,
  ]);

  const report = result?.ok ? result : null;
  const failure = result && !result.ok ? result : null;
  const error = manualError ?? (failure ? formatBackendFailure(failure) : null);

  const outputText = report
    ? activeTab === "backend"
      ? report.backendText
      : activeTab === "bootstrap"
        ? report.bootstrapText
        : report.iamPolicyText
    : "";

  const update = (setter: (value: string) => void) => (value: string) => {
    setter(value);
    if (manualError) setManualError(null);
  };

  const warningRows = useMemo(() => {
    return (report?.warnings ?? []).map((warning: BackendWarning, index: number) => ({
      key: `${warning.code}-${index}`,
      warning,
    }));
  }, [report]);

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Validate config"
      outputText={outputText}
      error={error}
      chainTargets={activeTab === "iam" ? meta.chainTargets : []}
      onRun={() => {
        if (!result) {
          setManualError("Enter a bucket name and state key to generate the backend.");
          return;
        }
        setManualError(result.ok ? null : formatBackendFailure(result));
      }}
      onLoadExample={() => {
        setBucket(SAMPLE_BUCKET);
        setKey(SAMPLE_KEY);
        setRegion(DEFAULT_REGION);
        setProfile(SAMPLE_PROFILE);
        setRoleArn(SAMPLE_ROLE_ARN);
        setLockMode("native");
        setDynamodbTable("");
        setKmsKeyId(SAMPLE_KMS_KEY_ID);
        setWorkspaceKeyPrefix("");
        setEncrypt(true);
        setActiveTab("backend");
        setManualError(null);
      }}
      onClear={() => {
        setBucket("");
        setKey("");
        setRegion(DEFAULT_REGION);
        setProfile("");
        setRoleArn("");
        setLockMode("native");
        setDynamodbTable("");
        setKmsKeyId("");
        setWorkspaceKeyPrefix("");
        setEncrypt(true);
        setActiveTab("backend");
        setManualError(null);
      }}
      onShareState={async () =>
        encodeStateToHash({
          bucket,
          key,
          region,
          profile,
          roleArn,
          lockMode,
          dynamodbTable,
          kmsKeyId,
          workspaceKeyPrefix,
          encrypt,
          tab: activeTab,
        })
      }
    >
      <div className="ph-no-capture flex min-w-0 flex-col gap-3" data-ph-no-capture>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-1.5">
            <label
              htmlFor="state-bucket"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-ink"
            >
              <Cloud size={13} strokeWidth={1.75} className="text-accent" />
              S3 bucket
            </label>
            <input
              id="state-bucket"
              type="text"
              value={bucket}
              onChange={(event) => update(setBucket)(event.target.value)}
              spellCheck={false}
              autoComplete="off"
              placeholder="acme-terraform-state-prod"
              className="ph-no-capture h-9 w-full rounded-md border border-border-default bg-canvas px-2.5 font-mono text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              data-ph-no-capture
            />
            <span className="text-[11px] leading-relaxed text-ink-muted">
              Lowercase, 3 to 63 characters. The bucket must exist before terraform init.
            </span>
          </div>

          <div className="flex min-w-0 flex-col gap-1.5">
            <label
              htmlFor="state-key"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-ink"
            >
              <FileText size={13} strokeWidth={1.75} className="text-accent" />
              State key
            </label>
            <input
              id="state-key"
              type="text"
              value={key}
              onChange={(event) => update(setKey)(event.target.value)}
              spellCheck={false}
              autoComplete="off"
              placeholder="network/prod/terraform.tfstate"
              className="ph-no-capture h-9 w-full rounded-md border border-border-default bg-canvas px-2.5 font-mono text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              data-ph-no-capture
            />
            <span className="text-[11px] leading-relaxed text-ink-muted">
              Object path inside the bucket. The lock file is written at{" "}
              <span className="font-mono text-ink">&lt;key&gt;.tflock</span>.
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-1.5">
            <label
              htmlFor="state-region"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-ink"
            >
              <Cloud size={13} strokeWidth={1.75} className="text-accent" />
              AWS Region
            </label>
            <input
              id="state-region"
              type="text"
              list="aws-region-options"
              value={region}
              onChange={(event) => update(setRegion)(event.target.value)}
              spellCheck={false}
              autoComplete="off"
              placeholder="us-east-1"
              className="ph-no-capture h-9 w-full rounded-md border border-border-default bg-canvas px-2.5 font-mono text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              data-ph-no-capture
            />
            <datalist id="aws-region-options">
              {REGION_OPTIONS.map((option) => (
                <option key={option} value={option} />
              ))}
            </datalist>
            <span className="text-[11px] leading-relaxed text-ink-muted">
              The bucket's Region, which is not always the Region of the resources it describes.
            </span>
          </div>

          <div className="flex min-w-0 flex-col gap-1.5">
            <label
              htmlFor="state-profile"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-ink"
            >
              <UserCheck size={13} strokeWidth={1.75} className="text-accent" />
              AWS profile (optional)
            </label>
            <input
              id="state-profile"
              type="text"
              value={profile}
              onChange={(event) => update(setProfile)(event.target.value)}
              spellCheck={false}
              autoComplete="off"
              placeholder="platform-admin"
              className="ph-no-capture h-9 w-full rounded-md border border-border-default bg-canvas px-2.5 font-mono text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              data-ph-no-capture
            />
            <span className="text-[11px] leading-relaxed text-ink-muted">
              Named profile for backend credentials only. Never put access keys in the block.
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-1.5">
            <label
              htmlFor="state-role-arn"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-ink"
            >
              <ShieldCheck size={13} strokeWidth={1.75} className="text-accent" />
              Assume role ARN (optional)
            </label>
            <input
              id="state-role-arn"
              type="text"
              value={roleArn}
              onChange={(event) => update(setRoleArn)(event.target.value)}
              spellCheck={false}
              autoComplete="off"
              placeholder="arn:aws:iam::111122223333:role/tfstate-admin"
              className="ph-no-capture h-9 w-full rounded-md border border-border-default bg-canvas px-2.5 font-mono text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              data-ph-no-capture
            />
            <span className="text-[11px] leading-relaxed text-ink-muted">
              Adds an assume_role block so state access uses a role separate from the provider.
            </span>
          </div>

          <div className="flex min-w-0 flex-col gap-1.5">
            <label
              htmlFor="state-kms-key"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-ink"
            >
              <KeyRound size={13} strokeWidth={1.75} className="text-accent" />
              KMS key (optional)
            </label>
            <input
              id="state-kms-key"
              type="text"
              value={kmsKeyId}
              onChange={(event) => update(setKmsKeyId)(event.target.value)}
              spellCheck={false}
              autoComplete="off"
              placeholder="arn:aws:kms:us-east-1:111122223333:key/..."
              className="ph-no-capture h-9 w-full rounded-md border border-border-default bg-canvas px-2.5 font-mono text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              data-ph-no-capture
            />
            <span className="text-[11px] leading-relaxed text-ink-muted">
              Key ARN, alias, or key ID for SSE-KMS. Used only when encrypt is true.
            </span>
          </div>
        </div>

        <div className="flex min-w-0 flex-col gap-1.5">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink">
            <Lock size={13} strokeWidth={1.75} className="text-accent" />
            State locking
          </span>
          <fieldset className="m-0 min-w-0 border-0 p-0">
            <legend className="sr-only">State locking mode</legend>
            <div className="grid grid-cols-1 gap-1 rounded-md border border-border-default bg-subtle p-1 sm:grid-cols-3">
              {(
                [
                  { id: "native", label: "S3 native (recommended)" },
                  { id: "dynamodb", label: "DynamoDB (deprecated)" },
                  { id: "both", label: "Both (migration)" },
                ] as Array<{ id: LockMode; label: string }>
              ).map((option) => (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={lockMode === option.id}
                  onClick={() => {
                    setLockMode(option.id);
                    if (manualError) setManualError(null);
                  }}
                  className={`h-8 rounded px-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                    lockMode === option.id ? "bg-surface text-ink" : "text-ink-muted hover:text-ink"
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </fieldset>
          <span className="text-[11px] leading-relaxed text-ink-muted">
            use_lockfile is false by default; pick a mode so the block always sets a lock. Native
            locking requires Terraform 1.11 or later.
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-1.5">
            <label
              htmlFor="state-dynamodb-table"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-ink"
            >
              <Database size={13} strokeWidth={1.75} className="text-accent" />
              DynamoDB lock table
            </label>
            <input
              id="state-dynamodb-table"
              type="text"
              value={dynamodbTable}
              onChange={(event) => update(setDynamodbTable)(event.target.value)}
              disabled={lockMode === "native"}
              spellCheck={false}
              autoComplete="off"
              placeholder="terraform-state-locks"
              className="ph-no-capture h-9 w-full rounded-md border border-border-default bg-canvas px-2.5 font-mono text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-60"
              data-ph-no-capture
            />
            <span className="text-[11px] leading-relaxed text-ink-muted">
              Required for DynamoDB or Both. The table needs a String partition key named LockID.
            </span>
          </div>

          <div className="flex min-w-0 flex-col gap-1.5">
            <label
              htmlFor="state-workspace-prefix"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-ink"
            >
              <Folder size={13} strokeWidth={1.75} className="text-accent" />
              workspace_key_prefix (optional)
            </label>
            <input
              id="state-workspace-prefix"
              type="text"
              value={workspaceKeyPrefix}
              onChange={(event) => update(setWorkspaceKeyPrefix)(event.target.value)}
              spellCheck={false}
              autoComplete="off"
              placeholder="env"
              className="ph-no-capture h-9 w-full rounded-md border border-border-default bg-canvas px-2.5 font-mono text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              data-ph-no-capture
            />
            <span className="text-[11px] leading-relaxed text-ink-muted">
              Non-default workspaces store state at &lt;prefix&gt;/&lt;workspace&gt;/&lt;key&gt;.
              Defaults to env: when omitted.
            </span>
          </div>
        </div>

        <label className="flex cursor-pointer items-start gap-2 rounded-md border border-border-default bg-subtle p-2.5 text-[11px] leading-relaxed text-ink">
          <input
            type="checkbox"
            checked={encrypt}
            onChange={(event) => {
              setEncrypt(event.target.checked);
              if (manualError) setManualError(null);
            }}
            className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          />
          <span>
            <span className="font-medium">Encrypt state and lock files (encrypt = true)</span>
            <span className="block text-ink-muted">
              Without encrypt, the backend ignores kms_key_id and relies on bucket default
              encryption.
            </span>
          </span>
        </label>
      </div>

      <div className="ph-no-capture flex min-w-0 flex-col gap-3" data-ph-no-capture>
        {report ? (
          <>
            <div
              className={`flex items-center gap-2 rounded-md border px-3 py-2 text-xs font-medium ${verdictClasses(report.verdict)}`}
            >
              {verdictIcon(report.verdict)}
              <span className="min-w-0 break-words">{verdictLabel(report.verdict)}</span>
            </div>

            <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div className="min-w-0 rounded-md border border-border-default bg-surface px-2.5 py-2">
                <dt className="truncate text-[10px] uppercase tracking-wide text-ink-muted">
                  Locking
                </dt>
                <dd
                  className="mt-0.5 truncate font-mono text-xs text-ink"
                  title={lockModeLabel(report.lockMode)}
                >
                  {lockModeLabel(report.lockMode)}
                </dd>
              </div>
              <div className="min-w-0 rounded-md border border-border-default bg-surface px-2.5 py-2">
                <dt className="truncate text-[10px] uppercase tracking-wide text-ink-muted">
                  Terraform
                </dt>
                <dd className="mt-0.5 font-mono text-xs tabular-nums text-ink">
                  {report.requiredVersion}
                </dd>
              </div>
              <div className="min-w-0 rounded-md border border-border-default bg-surface px-2.5 py-2">
                <dt className="truncate text-[10px] uppercase tracking-wide text-ink-muted">
                  Lock object
                </dt>
                <dd
                  className="mt-0.5 truncate font-mono text-[11px] text-ink"
                  title={report.lockObjectKey}
                >
                  {report.lockObjectKey}
                </dd>
              </div>
              <div className="min-w-0 rounded-md border border-border-default bg-surface px-2.5 py-2">
                <dt className="truncate text-[10px] uppercase tracking-wide text-ink-muted">
                  IAM statements
                </dt>
                <dd className="mt-0.5 font-mono text-lg tabular-nums text-ink">
                  {report.summary.iamStatementCount}
                </dd>
              </div>
            </dl>

            <div className="flex min-w-0 flex-col gap-1.5">
              <div className="flex min-h-5 flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted">
                <span className="inline-flex items-center gap-1.5 font-medium text-ink">
                  <Info size={12} strokeWidth={1.75} className="text-accent" />
                  Warnings and migration notes
                </span>
                <span className="font-mono tabular-nums">
                  {report.summary.warningsHigh} high · {report.summary.warningsMedium} medium ·{" "}
                  {report.summary.warningsInfo} info
                </span>
              </div>
              {report.warnings.length === 0 ? (
                <p className="flex items-center gap-1.5 rounded-md border border-success/30 bg-success/10 px-3 py-2 text-[11px] text-success">
                  <CheckCircle2 size={13} strokeWidth={1.75} className="shrink-0" />
                  No findings for this backend configuration.
                </p>
              ) : (
                <ul className="flex max-h-[190px] flex-col gap-1.5 overflow-auto rounded-md border border-border-default bg-surface p-2">
                  {warningRows.map(({ key: rowKey, warning }) => (
                    <li
                      key={rowKey}
                      className="flex min-w-0 flex-col gap-1 rounded border border-border-default bg-subtle px-2.5 py-2"
                    >
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        <span
                          className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-[10px] uppercase ${severityClasses(warning.severity)}`}
                        >
                          {warning.severity}
                        </span>
                        <span className="min-w-0 break-all font-mono text-[10px] text-ink">
                          {warning.code}
                        </span>
                      </div>
                      <p className="min-w-0 break-words text-[11px] leading-relaxed text-ink-muted">
                        {warning.message}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted">
                <span className="inline-flex items-center gap-1.5 font-medium text-ink">
                  <FileText size={12} strokeWidth={1.75} className="text-accent" />
                  Generated files
                </span>
                <span className="font-mono text-[10px]">Copy copies the selected file</span>
              </div>
              <fieldset className="m-0 min-w-0 border-0 p-0">
                <legend className="sr-only">Generated file</legend>
                <div className="grid grid-cols-3 gap-1 rounded-md border border-border-default bg-subtle p-1">
                  {TABS.map((tab) => {
                    const Icon = tab.icon;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        aria-pressed={activeTab === tab.id}
                        onClick={() => setActiveTab(tab.id)}
                        className={`inline-flex h-8 min-w-0 items-center justify-center gap-1.5 rounded px-2 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                          activeTab === tab.id
                            ? "bg-surface text-ink"
                            : "text-ink-muted hover:text-ink"
                        }`}
                      >
                        <Icon size={12} strokeWidth={1.75} className="shrink-0" />
                        <span className="truncate font-mono">{tab.label}</span>
                      </button>
                    );
                  })}
                </div>
              </fieldset>
              <label htmlFor="tool-output" className="sr-only">
                Generated{" "}
                {activeTab === "backend"
                  ? "backend.tf"
                  : activeTab === "bootstrap"
                    ? "bootstrap.sh"
                    : "iam-policy.json"}
              </label>
              <textarea
                id="tool-output"
                readOnly
                value={outputText}
                spellCheck={false}
                placeholder="The generated backend block appears here..."
                className="ph-no-capture min-h-[300px] w-full flex-1 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[11px] leading-5 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                data-ph-no-capture
              />
            </div>

            <div className="flex items-start gap-1.5 rounded-md border border-border-default bg-surface px-3 py-2 text-[11px] leading-relaxed text-ink-muted">
              <AlertCircle size={13} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />
              <span className="min-w-0 break-words">
                Set credentials through the AWS profile, environment variables, or the assume_role
                block, never as access_key and secret_key in the backend. Run the bootstrap script
                before <span className="font-mono text-ink">terraform init</span>.
              </span>
            </div>
          </>
        ) : (
          <div className="flex flex-col gap-1.5 rounded-md border border-border-default bg-subtle p-3 text-xs text-ink-muted">
            <p className="flex items-center gap-1.5 font-medium text-ink">
              <Lock size={14} strokeWidth={1.75} className="text-accent" />
              Waiting for a bucket name and state key
            </p>
            <p className="leading-relaxed">
              Enter the S3 bucket, state key, and Region, or click Load Example. The backend block,
              bootstrap script, IAM policy, and warnings appear here as you type.
            </p>
          </div>
        )}
      </div>
    </ToolWorkspace>
  );
}
