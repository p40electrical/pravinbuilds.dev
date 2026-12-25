import {
  AlertTriangle,
  Braces,
  CheckCircle2,
  FileCode,
  Info,
  ListChecks,
  ShieldAlert,
  Terminal,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  type AuditOptions,
  buildAuditBundle,
  DEFAULT_MODPROBE_DIRS,
  DEFAULT_OPTIONS,
  type HostProfile,
  parseModprobeDirsInput,
  SAMPLE_EVIDENCE,
  type Severity,
} from "./logic";
import { meta } from "./meta";

const SHARE_HASH_LIMIT = 14_000;
const PREVIEW_FINDINGS = 12;

type OutputTab = "script" | "report" | "json";
type LeftPanel = "settings" | "evidence";

interface SharedState {
  profile?: string;
  modprobeDirs?: string;
  dockerSocket?: string;
  checkKernel?: boolean;
  checkModules?: boolean;
  checkModprobe?: boolean;
  checkDocker?: boolean;
  evidence?: string;
  tab?: OutputTab;
  panel?: LeftPanel;
}

const TABS: { value: OutputTab; label: string; icon: typeof Terminal }[] = [
  { value: "script", label: "Audit script", icon: Terminal },
  { value: "report", label: "Findings report", icon: ListChecks },
  { value: "json", label: "JSON report", icon: Braces },
];

const PROFILE_OPTIONS: { value: HostProfile; label: string }[] = [
  { value: "generic", label: "Generic Linux host" },
  { value: "ci-runner", label: "Self-hosted CI runner" },
  { value: "container-host", label: "Container host" },
];

const fieldClass =
  "h-8 w-full min-w-0 rounded-md border border-border-default bg-surface px-2 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const labelClass = "flex min-w-0 flex-col gap-1 text-[11px] font-medium text-ink-muted";
const textareaClass =
  "ph-no-capture w-full min-w-0 resize-y rounded-md border border-border-default bg-canvas p-2.5 font-mono text-[12px] leading-5 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

const SEVERITY_LABEL: Record<Severity, string> = {
  critical: "Critical",
  high: "High",
  warn: "Warn",
  info: "Info",
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} kB`;
}

function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count.toLocaleString("en-US")} ${count === 1 ? singular : pluralForm}`;
}

function tabTitle(tab: OutputTab): string {
  if (tab === "script") return "dirty-wrap-audit.sh (read-only Bash script)";
  if (tab === "report") return "Triage findings report";
  return "Triage JSON report";
}

function restoreTab(value: unknown): OutputTab | null {
  return value === "script" || value === "report" || value === "json" ? value : null;
}

function restorePanel(value: unknown): LeftPanel | null {
  return value === "settings" || value === "evidence" ? value : null;
}

function severityClasses(severity: Severity): string {
  if (severity === "critical" || severity === "high") {
    return "border-danger/30 bg-danger/10 text-danger";
  }
  if (severity === "warn") return "border-border-default bg-subtle text-ink";
  return "border-border-default bg-surface text-ink-muted";
}

function locationLabel(location: string, line: number | null): string {
  if (line === null || location.includes(`:${line}`)) return location;
  return `${location}:${line}`;
}

export default function Tool() {
  const [profile, setProfile] = useState<HostProfile>(DEFAULT_OPTIONS.profile);
  const [modprobeDirsText, setModprobeDirsText] = useState(DEFAULT_MODPROBE_DIRS.join("\n"));
  const [dockerSocket, setDockerSocket] = useState(DEFAULT_OPTIONS.dockerSocket);
  const [checkKernel, setCheckKernel] = useState(DEFAULT_OPTIONS.checkKernel);
  const [checkModules, setCheckModules] = useState(DEFAULT_OPTIONS.checkModules);
  const [checkModprobe, setCheckModprobe] = useState(DEFAULT_OPTIONS.checkModprobe);
  const [checkDocker, setCheckDocker] = useState(DEFAULT_OPTIONS.checkDocker);
  const [evidence, setEvidence] = useState("");
  const [panel, setPanel] = useState<LeftPanel>("settings");
  const [tab, setTab] = useState<OutputTab>("script");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    decodeStateFromHash<SharedState>().then((restored) => {
      if (!restored) return;
      if (
        restored.profile === "generic" ||
        restored.profile === "ci-runner" ||
        restored.profile === "container-host"
      ) {
        setProfile(restored.profile);
      }
      if (typeof restored.modprobeDirs === "string") setModprobeDirsText(restored.modprobeDirs);
      if (typeof restored.dockerSocket === "string") setDockerSocket(restored.dockerSocket);
      if (typeof restored.checkKernel === "boolean") setCheckKernel(restored.checkKernel);
      if (typeof restored.checkModules === "boolean") setCheckModules(restored.checkModules);
      if (typeof restored.checkModprobe === "boolean") setCheckModprobe(restored.checkModprobe);
      if (typeof restored.checkDocker === "boolean") setCheckDocker(restored.checkDocker);
      if (typeof restored.evidence === "string") setEvidence(restored.evidence);
      const restoredTab = restoreTab(restored.tab);
      if (restoredTab) setTab(restoredTab);
      const restoredPanel = restorePanel(restored.panel);
      if (restoredPanel) setPanel(restoredPanel);
    });
  }, []);

  const options = useMemo<AuditOptions>(
    () => ({
      profile,
      modprobeDirs: parseModprobeDirsInput(modprobeDirsText),
      dockerSocket,
      checkKernel,
      checkModules,
      checkModprobe,
      checkDocker,
    }),
    [
      profile,
      modprobeDirsText,
      dockerSocket,
      checkKernel,
      checkModules,
      checkModprobe,
      checkDocker,
    ],
  );

  const bundle = useMemo(() => buildAuditBundle(options, evidence), [options, evidence]);

  const outputText = !bundle.ok
    ? ""
    : tab === "script"
      ? bundle.script
      : tab === "report"
        ? bundle.report
        : bundle.json;

  const visibleError = error ?? (bundle.ok ? null : bundle.error);
  const hasEvidence = evidence.trim().length > 0;
  const issueFields = useMemo(
    () => new Set(bundle.issues.map((issue) => issue.field)),
    [bundle.issues],
  );

  const shareState = useMemo(
    () => ({
      profile,
      modprobeDirs: modprobeDirsText,
      dockerSocket,
      checkKernel,
      checkModules,
      checkModprobe,
      checkDocker,
      evidence,
      tab,
      panel,
    }),
    [
      profile,
      modprobeDirsText,
      dockerSocket,
      checkKernel,
      checkModules,
      checkModprobe,
      checkDocker,
      evidence,
      tab,
      panel,
    ],
  );
  const canShare = JSON.stringify(shareState).length <= SHARE_HASH_LIMIT;
  const evidenceLines = evidence ? evidence.replace(/\r\n?/g, "\n").split("\n").length : 0;

  const clearError = () => setError(null);

  const handleLoadExample = () => {
    setProfile("generic");
    setModprobeDirsText(DEFAULT_MODPROBE_DIRS.join("\n"));
    setDockerSocket(DEFAULT_OPTIONS.dockerSocket);
    setCheckKernel(true);
    setCheckModules(true);
    setCheckModprobe(true);
    setCheckDocker(true);
    setEvidence(SAMPLE_EVIDENCE);
    setPanel("evidence");
    setTab("report");
    setError(null);
  };

  const handleClear = () => {
    setProfile(DEFAULT_OPTIONS.profile);
    setModprobeDirsText(DEFAULT_MODPROBE_DIRS.join("\n"));
    setDockerSocket(DEFAULT_OPTIONS.dockerSocket);
    setCheckKernel(DEFAULT_OPTIONS.checkKernel);
    setCheckModules(DEFAULT_OPTIONS.checkModules);
    setCheckModprobe(DEFAULT_OPTIONS.checkModprobe);
    setCheckDocker(DEFAULT_OPTIONS.checkDocker);
    setEvidence("");
    setPanel("settings");
    setTab("script");
    setError(null);
  };

  const previewFindings = bundle.ok ? bundle.triage.findings.slice(0, PREVIEW_FINDINGS) : [];
  const previewLimitReached = bundle.ok && bundle.triage.findings.length > previewFindings.length;
  const stats = bundle.triage.stats;

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Build script"
      chainTargets={bundle.ok && tab === "json" ? meta.chainTargets : []}
      outputText={outputText}
      error={visibleError}
      onRun={() => {
        if (!bundle.ok) {
          setError(bundle.error ?? "Check the audit settings.");
          return;
        }
        setError(null);
      }}
      onLoadExample={handleLoadExample}
      onClear={handleClear}
      onShareState={canShare ? async () => encodeStateToHash(shareState) : undefined}
    >
      <div className="flex min-w-0 flex-col gap-3">
        <div
          className="ph-no-capture rounded-md border border-border-default bg-subtle p-3"
          data-ph-no-capture
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-md border border-border-default bg-surface p-0.5 text-[11px]">
              <button
                type="button"
                aria-pressed={panel === "settings"}
                onClick={() => setPanel("settings")}
                className={`inline-flex items-center gap-1 rounded px-2 py-1 font-medium transition-colors ${
                  panel === "settings"
                    ? "bg-subtle text-ink shadow-sm"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                <FileCode size={12} strokeWidth={1.75} />
                Script settings
              </button>
              <button
                type="button"
                aria-pressed={panel === "evidence"}
                onClick={() => setPanel("evidence")}
                className={`inline-flex items-center gap-1 rounded px-2 py-1 font-medium transition-colors ${
                  panel === "evidence"
                    ? "bg-subtle text-ink shadow-sm"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                <ListChecks size={12} strokeWidth={1.75} />
                Host evidence
              </button>
            </div>
            <span className="font-mono text-[11px] tabular-nums text-ink-muted">
              {plural(evidenceLines, "evidence line")}
            </span>
          </div>

          {panel === "settings" ? (
            <div className="mt-3 flex min-w-0 flex-col gap-3">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <label className={labelClass}>
                  Host profile
                  <select
                    aria-label="Host profile"
                    value={profile}
                    onChange={(event) => {
                      setProfile(event.target.value as HostProfile);
                      clearError();
                    }}
                    className={fieldClass}
                  >
                    {PROFILE_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className={labelClass}>
                  Docker socket path
                  <input
                    id="docker-socket-input"
                    type="text"
                    value={dockerSocket}
                    onChange={(event) => {
                      setDockerSocket(event.target.value);
                      clearError();
                    }}
                    aria-invalid={issueFields.has("dockerSocket")}
                    autoComplete="off"
                    spellCheck={false}
                    placeholder="/var/run/docker.sock"
                    className={`${fieldClass} font-mono`}
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                <label className="flex items-start gap-2 text-[11px] leading-relaxed text-ink">
                  <input
                    type="checkbox"
                    checked={checkKernel}
                    onChange={(event) => {
                      setCheckKernel(event.target.checked);
                      clearError();
                    }}
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-accent"
                  />
                  Kernel range check (uname -r)
                </label>
                <label className="flex items-start gap-2 text-[11px] leading-relaxed text-ink">
                  <input
                    type="checkbox"
                    checked={checkModules}
                    onChange={(event) => {
                      setCheckModules(event.target.checked);
                      clearError();
                    }}
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-accent"
                  />
                  tls, bonding, and kTLS activity check
                </label>
                <label className="flex items-start gap-2 text-[11px] leading-relaxed text-ink">
                  <input
                    type="checkbox"
                    checked={checkModprobe}
                    onChange={(event) => {
                      setCheckModprobe(event.target.checked);
                      clearError();
                    }}
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-accent"
                  />
                  modprobe.d blacklist vs install check
                </label>
                <label className="flex items-start gap-2 text-[11px] leading-relaxed text-ink">
                  <input
                    type="checkbox"
                    checked={checkDocker}
                    onChange={(event) => {
                      setCheckDocker(event.target.checked);
                      clearError();
                    }}
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-accent"
                  />
                  Docker socket, containers, privileged check
                </label>
              </div>

              {bundle.issues.length > 0 && (
                <ul
                  role="alert"
                  className="space-y-1 rounded-md border border-danger/30 bg-danger/10 px-2.5 py-2 text-[11px] leading-relaxed text-danger"
                >
                  {bundle.issues.map((issue) => (
                    <li key={`${issue.field}:${issue.message}`}>{issue.message}</li>
                  ))}
                </ul>
              )}

              <label className={labelClass}>
                modprobe.d directories (one absolute path per line)
                <textarea
                  id="modprobe-dirs-input"
                  value={modprobeDirsText}
                  onChange={(event) => {
                    setModprobeDirsText(event.target.value);
                    clearError();
                  }}
                  aria-invalid={issueFields.has("modprobeDirs")}
                  rows={5}
                  spellCheck={false}
                  placeholder={DEFAULT_MODPROBE_DIRS.slice(0, 4).join("\n")}
                  className={`${textareaClass} min-h-[116px]`}
                  data-ph-no-capture
                />
              </label>

              <p className="text-[11px] leading-relaxed text-ink-muted">
                Paths are validated before they are placed in the script. They can use only letters,
                numbers, dots, dashes, underscores, and slashes. The generated script writes nothing
                to the host and never unloads modules or edits modprobe rules.
              </p>

              <div className="rounded-md border border-border-default bg-surface px-2.5 py-2 text-[11px] leading-relaxed text-ink-muted">
                <span className="font-medium text-ink">Run without copying files: </span>
                <code className="break-all font-mono text-[11px] text-ink">
                  ssh root@host &apos;bash -s&apos; &lt; dirty-wrap-audit.sh
                </code>
                . Docker checks need access to the Docker socket (run as root or a docker-group
                user); without it the script still checks the kernel, modules, and modprobe rules.
              </div>
            </div>
          ) : (
            <div className="mt-3 flex min-w-0 flex-col gap-2">
              <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
                <label htmlFor="host-evidence" className="font-medium text-ink">
                  Pasted host evidence
                </label>
                <span className="font-mono text-[11px] tabular-nums">
                  {evidence ? plural(evidence.length, "character") : "optional"}
                </span>
              </div>
              <textarea
                id="host-evidence"
                value={evidence}
                onChange={(event) => {
                  setEvidence(event.target.value);
                  clearError();
                }}
                spellCheck={false}
                placeholder={
                  "### uname -r\n6.8.0-45-generic\n\n### lsmod\ntls 98304 2\nbonding 167936 0\n\n### /etc/modprobe.d/dirtywrap.conf\nblacklist tls\n\n### docker ps\nCONTAINER ID   IMAGE   COMMAND   CREATED   STATUS   PORTS   NAMES"
                }
                className={`${textareaClass} min-h-[360px] resize-y bg-canvas text-[13px] leading-6 sm:min-h-[460px]`}
                data-ph-no-capture
              />
              <p className="text-[11px] leading-relaxed text-ink-muted">
                Start sections with <code className="font-mono text-[11px]">### uname -r</code>,{" "}
                <code className="font-mono text-[11px]">### lsmod</code>,{" "}
                <code className="font-mono text-[11px]">### /etc/modprobe.d/&lt;file&gt;.conf</code>
                , <code className="font-mono text-[11px]">### docker ps</code>,{" "}
                <code className="font-mono text-[11px]">### docker inspect</code>, or{" "}
                <code className="font-mono text-[11px]">### /var/run/docker.sock</code>. Pasted{" "}
                <code className="font-mono text-[11px]">
                  [CRITICAL|HIGH|WARN|INFO|OK] CODE location :: message
                </code>{" "}
                script lines also work.
              </p>
            </div>
          )}
        </div>

        <div className="rounded-md border border-border-default bg-surface p-3 text-[11px] leading-relaxed text-ink-muted">
          <div className="flex items-center gap-1.5 text-xs font-medium text-ink">
            <ShieldAlert size={14} strokeWidth={1.75} className="text-accent" />
            What the browser triage checks
          </div>
          <ul className="mt-2 space-y-1.5">
            <li>
              <span className="font-medium text-ink">Kernel range:</span> Linux 4.20 through
              6.1.194, 6.6.164, 6.12.121, 6.18.67, and 7.3.8 (fixed: 6.1.195, 6.6.165, 6.12.122,
              6.18.68, 7.3.9, 7.4-rc6+), plus the RHEL 8.10 4.18.0-553 backport and Debian ABI
              strings.
            </li>
            <li>
              <span className="font-medium text-ink">kTLS and modprobe:</span> loaded tls or
              built-in kTLS, bonding pulling tls in, blacklist tls versus install tls /bin/false,
              custom install rules, and tls still loaded despite a block rule.
            </li>
            <li>
              <span className="font-medium text-ink">Docker exposure:</span> socket presence, daemon
              reachability, running containers, privileged or host-PID containers, and the combined
              vulnerable-kernel plus loaded-kTLS plus Docker escape path.
            </li>
          </ul>
        </div>
      </div>

      <div className="flex min-w-0 flex-col gap-3">
        <output
          className="ph-no-capture rounded-md border border-border-default bg-subtle px-3 py-2.5 text-xs text-ink"
          data-ph-no-capture
        >
          {bundle.ok ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">
                  {hasEvidence
                    ? `Triage: ${plural(stats.findings, "finding")}`
                    : "Read-only audit script ready"}
                </span>
                {hasEvidence ? (
                  <span
                    className={`inline-flex items-center gap-1 text-[11px] font-medium ${
                      stats.critical > 0 || stats.high > 0 ? "text-danger" : "text-success"
                    }`}
                  >
                    {stats.critical > 0 || stats.high > 0 ? (
                      <ShieldAlert size={13} strokeWidth={1.75} />
                    ) : (
                      <CheckCircle2 size={13} strokeWidth={1.75} />
                    )}
                    {stats.critical > 0
                      ? `${stats.critical} CRITICAL`
                      : stats.high > 0
                        ? `${stats.high} HIGH`
                        : "No CRITICAL or HIGH findings"}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-success">
                    <CheckCircle2 size={13} strokeWidth={1.75} />
                    Read-only
                  </span>
                )}
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-5">
                {(
                  [
                    ["Critical", stats.critical, stats.critical > 0 ? "text-danger" : "text-ink"],
                    ["High", stats.high, stats.high > 0 ? "text-danger" : "text-ink"],
                    ["Warn", stats.warn, "text-ink"],
                    ["Info", stats.info, "text-ink"],
                  ] as const
                ).map(([label, value, tone]) => (
                  <div
                    key={label}
                    className="rounded border border-border-default bg-surface px-2 py-1.5"
                  >
                    <div className="text-[10px] uppercase tracking-wide text-ink-muted">
                      {label}
                    </div>
                    <div className={`font-mono text-[13px] tabular-nums ${tone}`}>{value}</div>
                  </div>
                ))}
                <div className="rounded border border-border-default bg-surface px-2 py-1.5">
                  <div className="text-[10px] uppercase tracking-wide text-ink-muted">Script</div>
                  <div className="font-mono text-[13px] tabular-nums text-ink">
                    {formatBytes(bundle.scriptBytes)}
                  </div>
                </div>
              </div>
              <p className="mt-2 text-[11px] leading-relaxed text-ink-muted">
                {hasEvidence
                  ? `${plural(stats.evidenceLines, "evidence line")} processed · ${plural(stats.okChecks, "OK check")}${stats.truncated ? " · truncated at a safety limit" : ""}`
                  : "Click Load Example to triage a vulnerable Ubuntu 24.04 CI runner with bonding, a weak blacklist tls rule, and privileged Docker containers."}
              </p>
            </>
          ) : (
            <span className="flex items-start gap-2 text-ink-muted">
              <AlertTriangle size={14} strokeWidth={1.75} className="mt-0.5 shrink-0 text-danger" />
              <span>{bundle.error ?? "Fix the script settings to build the audit script."}</span>
            </span>
          )}
        </output>

        {bundle.ok && previewFindings.length > 0 && (
          <div
            className="ph-no-capture rounded-md border border-border-default bg-surface p-3"
            data-ph-no-capture
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-ink">Triage findings</span>
              <span className="font-mono text-[11px] tabular-nums text-ink-muted">
                {stats.findings > PREVIEW_FINDINGS
                  ? `first ${PREVIEW_FINDINGS} of ${stats.findings}`
                  : plural(stats.findings, "finding")}
              </span>
            </div>
            <ul className="mt-2 max-h-[420px] space-y-2 overflow-y-auto pr-1">
              {previewFindings.map((finding) => (
                <li
                  key={finding.id}
                  className="min-w-0 rounded border border-border-default bg-subtle p-2 text-[11px] leading-relaxed"
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium ${severityClasses(finding.severity)}`}
                    >
                      {finding.severity === "critical" || finding.severity === "high" ? (
                        <ShieldAlert size={11} strokeWidth={1.75} />
                      ) : finding.severity === "warn" ? (
                        <AlertTriangle size={11} strokeWidth={1.75} />
                      ) : (
                        <Info size={11} strokeWidth={1.75} />
                      )}
                      {SEVERITY_LABEL[finding.severity]}
                    </span>
                    <span className="break-all font-mono text-[10px] text-ink-muted">
                      {finding.code}
                    </span>
                  </div>
                  <p className="mt-1 break-words text-ink">{finding.message}</p>
                  <p className="mt-1 break-all font-mono text-[10px] text-ink-muted">
                    {locationLabel(finding.location, finding.line)}
                  </p>
                  {finding.evidence && (
                    <p className="mt-1 break-all font-mono text-[10px] text-ink-muted">
                      Evidence: {finding.evidence}
                    </p>
                  )}
                  <p className="mt-1 text-[11px] leading-relaxed text-ink-muted">
                    Next: {finding.nextStep}
                  </p>
                </li>
              ))}
            </ul>
            {previewLimitReached && (
              <p className="mt-2 text-[11px] leading-relaxed text-ink-muted">
                Showing the first {PREVIEW_FINDINGS} findings. The Findings report tab has the full
                list with next steps.
              </p>
            )}
          </div>
        )}

        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tool-output" className="font-medium text-ink">
            {tabTitle(tab)}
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
          placeholder="The read-only dirty-wrap-audit.sh script, findings report, and JSON report appear here."
          className="ph-no-capture min-h-[340px] w-full min-w-0 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[480px]"
          data-ph-no-capture
        />

        <div className="rounded-md border border-border-default bg-surface p-3 text-[11px] leading-relaxed text-ink-muted">
          <div className="flex items-center gap-1.5 text-xs font-medium text-ink">
            <Info size={14} strokeWidth={1.75} className="text-accent" />
            Review rules before you act
          </div>
          <ul className="mt-2 space-y-1.5">
            <li>
              A fixed uname -r or a clean triage report does not prove the host is patched. Kernels
              before 4.20 can still carry vendor backports, and Debian-style 6.1.0 ABI strings hide
              the upstream patch level.
            </li>
            <li>
              Blocking tls with install tls /bin/false does not unload an already loaded module.
              Check your TLS consumers (bonding, web servers, NFS-over-TLS, proxies), then unload
              tls or reboot in a maintenance window.
            </li>
            <li>
              Updating container images does not change the host kernel. If the host kernel is
              vulnerable and tls is loaded, a default container can still reach the Dirty Wrap
              page-cache write path.
            </li>
          </ul>
          <p className="mt-2">
            Rules follow{" "}
            <a
              href="https://phoenix.security/dirty-wrap-cve-2026-145930-linux-ktls-root/"
              target="_blank"
              rel="noreferrer"
              className="text-accent underline"
            >
              Phoenix Security&apos;s Dirty Wrap (CVE-2026-145930) analysis
            </a>{" "}
            and the upstream kTLS fix commit 80a141905909. Verify findings on the host before you
            change or unload anything.
          </p>
        </div>
      </div>
    </ToolWorkspace>
  );
}
