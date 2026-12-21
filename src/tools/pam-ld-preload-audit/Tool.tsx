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
  type AuditProfile,
  buildAuditBundle,
  DEFAULT_MODULE_DIRS,
  DEFAULT_OPTIONS,
  type PackageManager,
  parseModuleDirsInput,
  SAMPLE_EVIDENCE,
} from "./logic";
import { meta } from "./meta";

const SHARE_HASH_LIMIT = 14_000;
const PREVIEW_FINDINGS = 12;

type OutputTab = "script" | "report" | "json";
type LeftPanel = "settings" | "evidence";

interface SharedState {
  profile?: string;
  packageManager?: string;
  pamDir?: string;
  moduleDirs?: string;
  preloadFile?: string;
  allowF5Stock?: boolean;
  checkPreload?: boolean;
  checkPackages?: boolean;
  checkUnowned?: boolean;
  evidence?: string;
  tab?: OutputTab;
  panel?: LeftPanel;
}

const TABS: { value: OutputTab; label: string; icon: typeof Terminal }[] = [
  { value: "script", label: "Audit script", icon: Terminal },
  { value: "report", label: "Triage report", icon: ListChecks },
  { value: "json", label: "JSON report", icon: Braces },
];

const fieldClass =
  "h-8 w-full min-w-0 rounded-md border border-border-default bg-surface px-2 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const labelClass = "flex min-w-0 flex-col gap-1 text-[11px] font-medium text-ink-muted";
const textareaClass =
  "ph-no-capture w-full min-w-0 resize-y rounded-md border border-border-default bg-canvas p-2.5 font-mono text-[12px] leading-5 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} kB`;
}

function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count.toLocaleString("en-US")} ${count === 1 ? singular : pluralForm}`;
}

function tabTitle(tab: OutputTab): string {
  if (tab === "script") return "pam-audit.sh (read-only POSIX script)";
  if (tab === "report") return "Triage findings report";
  return "Triage JSON report";
}

function restoreTab(value: unknown): OutputTab | null {
  return value === "script" || value === "report" || value === "json" ? value : null;
}

function restorePanel(value: unknown): LeftPanel | null {
  return value === "settings" || value === "evidence" ? value : null;
}

function severityClasses(severity: "high" | "warn" | "info"): string {
  if (severity === "high") return "border-danger/30 bg-danger/10 text-danger";
  if (severity === "warn") return "border-border-default bg-subtle text-ink";
  return "border-border-default bg-surface text-ink-muted";
}

export default function Tool() {
  const [profile, setProfile] = useState<AuditProfile>(DEFAULT_OPTIONS.profile);
  const [packageManager, setPackageManager] = useState<PackageManager>(
    DEFAULT_OPTIONS.packageManager,
  );
  const [pamDir, setPamDir] = useState(DEFAULT_OPTIONS.pamDir);
  const [moduleDirsText, setModuleDirsText] = useState(DEFAULT_MODULE_DIRS.join("\n"));
  const [preloadFile, setPreloadFile] = useState(DEFAULT_OPTIONS.preloadFile);
  const [allowF5Stock, setAllowF5Stock] = useState(DEFAULT_OPTIONS.allowF5Stock);
  const [checkPreload, setCheckPreload] = useState(DEFAULT_OPTIONS.checkPreload);
  const [checkPackages, setCheckPackages] = useState(DEFAULT_OPTIONS.checkPackages);
  const [checkUnowned, setCheckUnowned] = useState(DEFAULT_OPTIONS.checkUnowned);
  const [evidence, setEvidence] = useState("");
  const [panel, setPanel] = useState<LeftPanel>("settings");
  const [tab, setTab] = useState<OutputTab>("script");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    decodeStateFromHash<SharedState>().then((restored) => {
      if (!restored) return;
      if (restored.profile === "generic" || restored.profile === "f5-bigip") {
        setProfile(restored.profile);
      }
      if (
        restored.packageManager === "auto" ||
        restored.packageManager === "rpm" ||
        restored.packageManager === "dpkg"
      ) {
        setPackageManager(restored.packageManager);
      }
      if (typeof restored.pamDir === "string") setPamDir(restored.pamDir);
      if (typeof restored.moduleDirs === "string") setModuleDirsText(restored.moduleDirs);
      if (typeof restored.preloadFile === "string") setPreloadFile(restored.preloadFile);
      if (typeof restored.allowF5Stock === "boolean") setAllowF5Stock(restored.allowF5Stock);
      if (typeof restored.checkPreload === "boolean") setCheckPreload(restored.checkPreload);
      if (typeof restored.checkPackages === "boolean") setCheckPackages(restored.checkPackages);
      if (typeof restored.checkUnowned === "boolean") setCheckUnowned(restored.checkUnowned);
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
      packageManager,
      pamDir,
      moduleDirs: parseModuleDirsInput(moduleDirsText),
      preloadFile,
      allowF5Stock,
      checkPreload,
      checkPackages,
      checkUnowned,
    }),
    [
      profile,
      packageManager,
      pamDir,
      moduleDirsText,
      preloadFile,
      allowF5Stock,
      checkPreload,
      checkPackages,
      checkUnowned,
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
      packageManager,
      pamDir,
      moduleDirs: moduleDirsText,
      preloadFile,
      allowF5Stock,
      checkPreload,
      checkPackages,
      checkUnowned,
      evidence,
      tab,
      panel,
    }),
    [
      profile,
      packageManager,
      pamDir,
      moduleDirsText,
      preloadFile,
      allowF5Stock,
      checkPreload,
      checkPackages,
      checkUnowned,
      evidence,
      tab,
      panel,
    ],
  );
  const canShare = JSON.stringify(shareState).length <= SHARE_HASH_LIMIT;
  const evidenceLines = evidence ? evidence.replace(/\r\n?/g, "\n").split("\n").length : 0;

  const clearError = () => setError(null);

  const handleLoadExample = () => {
    setProfile("f5-bigip");
    setPackageManager("auto");
    setPamDir(DEFAULT_OPTIONS.pamDir);
    setModuleDirsText(DEFAULT_MODULE_DIRS.join("\n"));
    setPreloadFile(DEFAULT_OPTIONS.preloadFile);
    setAllowF5Stock(true);
    setCheckPreload(true);
    setCheckPackages(true);
    setCheckUnowned(true);
    setEvidence(SAMPLE_EVIDENCE);
    setPanel("evidence");
    setTab("script");
    setError(null);
  };

  const handleClear = () => {
    setProfile(DEFAULT_OPTIONS.profile);
    setPackageManager(DEFAULT_OPTIONS.packageManager);
    setPamDir(DEFAULT_OPTIONS.pamDir);
    setModuleDirsText(DEFAULT_MODULE_DIRS.join("\n"));
    setPreloadFile(DEFAULT_OPTIONS.preloadFile);
    setAllowF5Stock(DEFAULT_OPTIONS.allowF5Stock);
    setCheckPreload(DEFAULT_OPTIONS.checkPreload);
    setCheckPackages(DEFAULT_OPTIONS.checkPackages);
    setCheckUnowned(DEFAULT_OPTIONS.checkUnowned);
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
                Evidence triage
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
                      const next = event.target.value as AuditProfile;
                      setProfile(next);
                      setAllowF5Stock(next === "f5-bigip");
                      clearError();
                    }}
                    className={fieldClass}
                  >
                    <option value="generic">Generic Linux host</option>
                    <option value="f5-bigip">F5 BIG-IP (stock allowlist)</option>
                  </select>
                </label>
                <label className={labelClass}>
                  Package manager
                  <select
                    aria-label="Package manager"
                    value={packageManager}
                    onChange={(event) => {
                      setPackageManager(event.target.value as PackageManager);
                      clearError();
                    }}
                    className={fieldClass}
                  >
                    <option value="auto">Auto-detect rpm or dpkg</option>
                    <option value="rpm">rpm (RHEL, Fedora, BIG-IP)</option>
                    <option value="dpkg">dpkg (Debian, Ubuntu)</option>
                  </select>
                </label>
              </div>

              <label className="flex items-start gap-2 text-[11px] leading-relaxed text-ink">
                <input
                  type="checkbox"
                  checked={allowF5Stock}
                  onChange={(event) => {
                    setAllowF5Stock(event.target.checked);
                    clearError();
                  }}
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-accent"
                />
                <span>
                  Allow the exact stock F5 BIG-IP line{" "}
                  <code className="break-all font-mono text-[10px]">
                    password optional pam_exec.so quiet /usr/sbin/mcp_notify_passwdc
                  </code>
                </span>
              </label>

              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                <label className="flex items-start gap-2 text-[11px] leading-relaxed text-ink">
                  <input
                    type="checkbox"
                    checked={checkPreload}
                    onChange={(event) => {
                      setCheckPreload(event.target.checked);
                      clearError();
                    }}
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-accent"
                  />
                  ld.so.preload check
                </label>
                <label className="flex items-start gap-2 text-[11px] leading-relaxed text-ink">
                  <input
                    type="checkbox"
                    checked={checkPackages}
                    onChange={(event) => {
                      setCheckPackages(event.target.checked);
                      clearError();
                    }}
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-accent"
                  />
                  Package integrity check
                </label>
                <label className="flex items-start gap-2 text-[11px] leading-relaxed text-ink">
                  <input
                    type="checkbox"
                    checked={checkUnowned}
                    onChange={(event) => {
                      setCheckUnowned(event.target.checked);
                      clearError();
                    }}
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-accent"
                  />
                  Unowned .so check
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

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <label className={labelClass}>
                  PAM configuration directory
                  <input
                    id="pam-dir-input"
                    type="text"
                    value={pamDir}
                    onChange={(event) => {
                      setPamDir(event.target.value);
                      clearError();
                    }}
                    aria-invalid={issueFields.has("pamDir")}
                    autoComplete="off"
                    spellCheck={false}
                    placeholder="/etc/pam.d"
                    className={`${fieldClass} font-mono`}
                  />
                </label>
                <label className={labelClass}>
                  ld.so.preload path
                  <input
                    id="preload-file-input"
                    type="text"
                    value={preloadFile}
                    onChange={(event) => {
                      setPreloadFile(event.target.value);
                      clearError();
                    }}
                    aria-invalid={issueFields.has("preloadFile")}
                    autoComplete="off"
                    spellCheck={false}
                    placeholder="/etc/ld.so.preload"
                    className={`${fieldClass} font-mono`}
                  />
                </label>
              </div>

              <label className={labelClass}>
                PAM module directories (one absolute path per line)
                <textarea
                  id="module-dirs-input"
                  value={moduleDirsText}
                  onChange={(event) => {
                    setModuleDirsText(event.target.value);
                    clearError();
                  }}
                  aria-invalid={issueFields.has("moduleDirs")}
                  rows={4}
                  spellCheck={false}
                  placeholder={DEFAULT_MODULE_DIRS.slice(0, 4).join("\n")}
                  className={`${textareaClass} min-h-[96px]`}
                  data-ph-no-capture
                />
              </label>

              <p className="text-[11px] leading-relaxed text-ink-muted">
                Paths are validated before they are placed in the script. They can use only letters,
                numbers, dots, dashes, underscores, and slashes. The generated script writes nothing
                to the host.
              </p>

              <div className="rounded-md border border-border-default bg-surface px-2.5 py-2 text-[11px] leading-relaxed text-ink-muted">
                <span className="font-medium text-ink">Run without copying files: </span>
                <code className="break-all font-mono text-[11px] text-ink">
                  ssh admin@jump-host &apos;sh -s&apos; &lt; pam-audit.sh
                </code>
                . Package checks may need root; use{" "}
                <code className="break-all font-mono text-[11px] text-ink">sudo -n sh -s</code> when
                passwordless sudo is allowed.
              </div>
            </div>
          ) : (
            <div className="mt-3 flex min-w-0 flex-col gap-2">
              <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
                <label htmlFor="audit-evidence" className="font-medium text-ink">
                  Pasted audit evidence
                </label>
                <span className="font-mono text-[11px] tabular-nums">
                  {evidence ? plural(evidence.length, "character") : "optional"}
                </span>
              </div>
              <textarea
                id="audit-evidence"
                value={evidence}
                onChange={(event) => {
                  setEvidence(event.target.value);
                  clearError();
                }}
                spellCheck={false}
                placeholder={
                  "### /etc/pam.d/sshd\npassword optional pam_exec.so quiet /usr/sbin/mcp_notify_passwdc\n\n### /etc/ld.so.preload\n/usr/local/lib/example.so\n\n### rpm -V pam\nS.5....T.  /usr/lib64/security/pam_unix.so"
                }
                className={`${textareaClass} min-h-[360px] resize-y bg-canvas text-[13px] leading-6 sm:min-h-[460px]`}
                data-ph-no-capture
              />
              <p className="text-[11px] leading-relaxed text-ink-muted">
                Start sections with{" "}
                <code className="font-mono text-[11px]">### /etc/pam.d/sshd</code>,{" "}
                <code className="font-mono text-[11px]">### /etc/ld.so.preload</code>,{" "}
                <code className="font-mono text-[11px]">### rpm -V pam</code>,{" "}
                <code className="font-mono text-[11px]">### dpkg --verify libpam-modules</code>, or{" "}
                <code className="font-mono text-[11px]">### unowned .so</code>. Unheaded PAM lines
                and pasted <code className="font-mono text-[11px]">[HIGH] ... :: ...</code> script
                report lines also work.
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
              <span className="font-medium text-ink">PAM config:</span> expose_authtok on
              pam_exec.so, auth pam_permit.so, external program modules, tmp/shm/hidden paths,
              absolute module paths outside system directories, @include targets, and known lure
              filenames.
            </li>
            <li>
              <span className="font-medium text-ink">Preload and packages:</span> every
              ld.so.preload entry, rpm -V digest mismatches, dpkg --verify checksum mismatches, and
              missing package files.
            </li>
            <li>
              <span className="font-medium text-ink">Unowned libraries:</span> .so paths from the
              module directories, with lure filenames called out separately.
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
                      stats.high > 0 ? "text-danger" : "text-success"
                    }`}
                  >
                    {stats.high > 0 ? (
                      <ShieldAlert size={13} strokeWidth={1.75} />
                    ) : (
                      <CheckCircle2 size={13} strokeWidth={1.75} />
                    )}
                    {stats.high > 0 ? `${stats.high} HIGH` : "No HIGH findings"}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-success">
                    <CheckCircle2 size={13} strokeWidth={1.75} />
                    Read-only
                  </span>
                )}
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div className="rounded border border-border-default bg-surface px-2 py-1.5">
                  <div className="text-[10px] uppercase tracking-wide text-ink-muted">High</div>
                  <div
                    className={`font-mono text-[13px] tabular-nums ${
                      stats.high > 0 ? "text-danger" : "text-ink"
                    }`}
                  >
                    {stats.high}
                  </div>
                </div>
                <div className="rounded border border-border-default bg-surface px-2 py-1.5">
                  <div className="text-[10px] uppercase tracking-wide text-ink-muted">Warn</div>
                  <div className="font-mono text-[13px] tabular-nums text-ink">{stats.warn}</div>
                </div>
                <div className="rounded border border-border-default bg-surface px-2 py-1.5">
                  <div className="text-[10px] uppercase tracking-wide text-ink-muted">Info</div>
                  <div className="font-mono text-[13px] tabular-nums text-ink">{stats.info}</div>
                </div>
                <div className="rounded border border-border-default bg-surface px-2 py-1.5">
                  <div className="text-[10px] uppercase tracking-wide text-ink-muted">Script</div>
                  <div className="font-mono text-[13px] tabular-nums text-ink">
                    {formatBytes(bundle.scriptBytes)}
                  </div>
                </div>
              </div>
              <p className="mt-2 text-[11px] leading-relaxed text-ink-muted">
                {hasEvidence
                  ? `${plural(stats.evidenceLines, "evidence line")} processed · ${plural(stats.pamLines, "PAM line")} · ${plural(stats.preloadEntries, "preload entry")} · ${plural(stats.packageChecks, "package line")} · ${plural(stats.unownedLibraries, "unowned library")}${stats.truncated ? " · truncated at a safety limit" : ""}`
                  : "Click Load Example to see an F5 BIG-IP PAM and ld.so.preload evidence bundle triaged."}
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
              {previewFindings.map((finding) => {
                const location =
                  finding.line !== null ? `${finding.file}:${finding.line}` : finding.file;
                return (
                  <li
                    key={finding.id}
                    className="min-w-0 rounded border border-border-default bg-subtle p-2 text-[11px] leading-relaxed"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium ${severityClasses(finding.severity)}`}
                      >
                        {finding.severity === "high" ? (
                          <ShieldAlert size={11} strokeWidth={1.75} />
                        ) : finding.severity === "warn" ? (
                          <AlertTriangle size={11} strokeWidth={1.75} />
                        ) : (
                          <Info size={11} strokeWidth={1.75} />
                        )}
                        {finding.severity === "high"
                          ? "High"
                          : finding.severity === "warn"
                            ? "Warn"
                            : "Info"}
                      </span>
                      <span className="break-all font-mono text-[10px] text-ink-muted">
                        {finding.code}
                      </span>
                    </div>
                    <p className="mt-1 break-words text-ink">{finding.message}</p>
                    <p className="mt-1 break-all font-mono text-[10px] text-ink-muted">
                      {location}
                    </p>
                    <p className="mt-1 text-[11px] leading-relaxed text-ink-muted">
                      Next: {finding.nextStep}
                    </p>
                  </li>
                );
              })}
            </ul>
            {previewLimitReached && (
              <p className="mt-2 text-[11px] leading-relaxed text-ink-muted">
                Showing the first {PREVIEW_FINDINGS} findings. The Triage report tab has the full
                list with evidence lines.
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
          placeholder="The read-only pam-audit.sh script, triage findings report, and JSON report appear here."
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
              A clean script result or triage report does not prove a host is clean. PAM abuse needs
              root first, and an attacker with root can alter the RPM or dpkg database that rpm -V
              and dpkg --verify trust.
            </li>
            <li>
              The F5 allowlist suppresses only the exact stock{" "}
              <code className="break-all font-mono text-[10px]">
                password optional pam_exec.so quiet /usr/sbin/mcp_notify_passwdc
              </code>{" "}
              line. Any extra argument or different path is still flagged.
            </li>
            <li>
              If a line or module is not yours: copy the file, record its SHA-256, remove the
              backdoor first, then change every password that authenticated through the host.
            </li>
          </ul>
          <p className="mt-2">
            Rules follow{" "}
            <a
              href="https://eclypsium.com/blog/linux-pam-backdoors-network-edge"
              target="_blank"
              rel="noreferrer"
              className="text-accent underline"
            >
              Eclypsium&apos;s December 17, 2026 Linux PAM backdoor research
            </a>{" "}
            and{" "}
            <a
              href="https://attack.mitre.org/techniques/T1556/003/"
              target="_blank"
              rel="noreferrer"
              className="text-accent underline"
            >
              MITRE ATT&amp;CK T1556.003
            </a>
            . Check findings on the host before you change or remove anything.
          </p>
        </div>
      </div>
    </ToolWorkspace>
  );
}
