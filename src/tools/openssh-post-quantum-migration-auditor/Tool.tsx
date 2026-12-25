import {
  AlertTriangle,
  Braces,
  Check,
  Code2,
  Download,
  Info,
  KeyRound,
  ListChecks,
  ShieldAlert,
  Terminal,
} from "lucide-react";
import { type ChangeEvent, useEffect, useMemo, useRef, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { trackToolExported } from "@/lib/analytics";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  auditSsh,
  formatSummaryLine,
  MAX_FILES,
  parseFilesText,
  SAMPLE_FILES_TEXT,
  SAMPLE_QKEY,
  SAMPLE_VERSION,
} from "./logic";
import { meta } from "./meta";

const SHARE_HASH_LIMIT = 16_000;

type OutputTab = "findings" | "script" | "json";

const TABS: { value: OutputTab; label: string; icon: typeof ListChecks }[] = [
  { value: "findings", label: "Findings", icon: ListChecks },
  { value: "script", label: "Fix script", icon: Terminal },
  { value: "json", label: "JSON", icon: Braces },
];

interface SharedState {
  clientVersion?: string;
  sshQKey?: string;
  filesText?: string;
  tab?: OutputTab;
}

function triggerDownload(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function severityClass(severity: string): string {
  if (severity === "critical") return "border-danger/30 bg-danger/10 text-danger";
  if (severity === "high") return "border-danger/30 bg-danger/10 text-ink";
  if (severity === "medium") return "border-accent/40 bg-subtle text-ink";
  if (severity === "low") return "border-border-default bg-subtle text-ink";
  return "border-border-default bg-surface text-ink-muted";
}

export default function Tool() {
  const [clientVersion, setClientVersion] = useState("");
  const [sshQKey, setSshQKey] = useState("");
  const [filesText, setFilesText] = useState("");
  const [tab, setTab] = useState<OutputTab>("findings");
  const [downloaded, setDownloaded] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      setFilesText(chained);
      return;
    }
    void decodeStateFromHash<SharedState>().then((restored) => {
      if (!restored) return;
      if (typeof restored.clientVersion === "string") setClientVersion(restored.clientVersion);
      if (typeof restored.sshQKey === "string") setSshQKey(restored.sshQKey);
      if (typeof restored.filesText === "string" && restored.filesText) {
        setFilesText(restored.filesText);
      }
      if (restored.tab === "findings" || restored.tab === "script" || restored.tab === "json") {
        setTab(restored.tab);
      }
    });
  }, []);

  const audit = useMemo(() => {
    if (!filesText.trim()) return null;
    const parsed = parseFilesText(filesText);
    if (!parsed.ok) return { ok: false as const, error: parsed.error ?? "Invalid SSH files." };
    const result = auditSsh(parsed.files, { clientVersion, sshQKey });
    if (!result.ok) return { ok: false as const, error: result.error };
    return { ok: true as const, result };
  }, [clientVersion, sshQKey, filesText]);

  const result = audit?.ok ? audit.result : null;
  const error = audit && !audit.ok ? audit.error : null;
  const outputText = result
    ? tab === "findings"
      ? result.report
      : tab === "script"
        ? result.script
        : result.json
    : "";

  const handleFileUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []).slice(0, 12);
    if (files.length === 0) return;
    const sections = await Promise.all(
      files.map(async (file) => {
        const text = await file.text();
        const name = file.name.replace(/[\r\n]/g, " ").slice(0, 120) || "pasted.txt";
        return `### file: ${name}\n${text.slice(0, 32_000)}`;
      }),
    );
    setFilesText((previous) => [previous.trim(), ...sections].filter(Boolean).join("\n\n"));
    event.target.value = "";
  };

  const handleDownload = () => {
    if (!result) return;
    triggerDownload(
      result.script,
      "openssh-pq-fix-known-hosts.sh",
      "text/x-shellscript;charset=utf-8",
    );
    trackToolExported(meta.slug, "download");
    setDownloaded(true);
    setTimeout(() => setDownloaded(false), 1500);
  };

  const shareState =
    filesText.length <= SHARE_HASH_LIMIT
      ? async () => encodeStateToHash({ clientVersion, sshQKey, filesText, tab })
      : undefined;

  const extraToolbar = (
    <button
      type="button"
      disabled={!result}
      onClick={handleDownload}
      className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border-default bg-surface px-2.5 text-xs font-medium text-ink transition-colors hover:border-accent disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
    >
      {downloaded ? (
        <Check size={14} strokeWidth={1.75} className="text-success" />
      ) : (
        <Download size={14} strokeWidth={1.75} />
      )}
      {downloaded ? "Saved .sh" : "Download .sh"}
    </button>
  );

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Show audit"
      chainTargets={meta.chainTargets}
      extraToolbar={extraToolbar}
      outputText={outputText}
      error={error}
      onRun={() => {
        document.getElementById("tool-output")?.focus();
      }}
      onLoadExample={() => {
        setClientVersion(SAMPLE_VERSION);
        setSshQKey(SAMPLE_QKEY);
        setFilesText(SAMPLE_FILES_TEXT);
        setTab("findings");
      }}
      onClear={() => {
        setClientVersion("");
        setSshQKey("");
        setFilesText("");
        setTab("findings");
      }}
      onShareState={shareState}
    >
      <div className="flex min-w-0 flex-col gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <label htmlFor="openssh-version" className="text-xs font-medium text-ink">
            Client version (<code className="font-mono">ssh -V</code> output)
          </label>
          <input
            id="openssh-version"
            type="text"
            value={clientVersion}
            onChange={(event) => setClientVersion(event.target.value)}
            maxLength={200}
            spellCheck={false}
            autoComplete="off"
            placeholder="OpenSSH_10.5p1 Ubuntu-6ubuntu0.1, OpenSSL 3.5.1 1 Jul 2025"
            className="ph-no-capture w-full min-w-0 rounded-md border border-border-default bg-canvas px-3 py-2 font-mono text-[12px] text-ink placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            data-ph-no-capture
          />
        </div>

        <div className="flex min-w-0 flex-col gap-1">
          <label htmlFor="openssh-qkey" className="text-xs font-medium text-ink">
            Key algorithms (<code className="font-mono">ssh -Q key</code> output)
          </label>
          <textarea
            id="openssh-qkey"
            value={sshQKey}
            onChange={(event) => setSshQKey(event.target.value)}
            spellCheck={false}
            placeholder={"ssh-ed25519\nssh-rsa\nrsa-sha2-512\nssh-mldsa44-ed25519"}
            className="ph-no-capture min-h-[96px] w-full min-w-0 resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[12px] leading-5 text-ink placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            data-ph-no-capture
          />
        </div>

        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
            <label htmlFor="openssh-files" className="font-medium text-ink">
              SSH files (known_hosts, authorized_keys, ssh_config, sshd_config)
            </label>
            <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
              <span>{filesText.length} chars</span>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".txt,.pub,.old,config,known_hosts,authorized_keys,text/plain"
                aria-label="Open SSH files"
                onChange={handleFileUpload}
                className="ph-no-capture hidden"
                data-ph-no-capture
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1 rounded border border-border-default bg-surface px-2 py-0.5 font-sans text-[11px] font-medium text-ink transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                Open files
              </button>
            </div>
          </div>
          <textarea
            id="openssh-files"
            value={filesText}
            onChange={(event) => setFilesText(event.target.value)}
            spellCheck={false}
            placeholder={
              "### file: ~/.ssh/known_hosts\nhf.co ssh-ed25519 AAAA...\nhf.co ssh-mldsa44-ed25519 AAAA...\n\n### file: ~/.ssh/authorized_keys\nssh-ed25519 AAAA... me@laptop\n\n### file: ~/.ssh/config\nHost *\n  HostKeyAlgorithms ssh-ed25519"
            }
            className="ph-no-capture min-h-[320px] w-full min-w-0 resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[12px] leading-6 text-ink placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[420px]"
            data-ph-no-capture
          />
          <div className="flex items-start gap-2 rounded-md border border-danger/30 bg-subtle px-2.5 py-2 text-[11px] leading-relaxed text-ink-muted">
            <KeyRound size={14} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />
            <span>
              Separate files with a <code className="font-mono">### file: &lt;name&gt;</code> line.
              File names decide which checks run. Up to {MAX_FILES} files. Do not paste private key
              bodies; private key files are flagged by name and their content is hidden.
            </span>
          </div>
        </div>
      </div>

      <div className="flex min-w-0 flex-col gap-3">
        <output
          className="ph-no-capture rounded-md border border-border-default bg-subtle px-3 py-2.5 text-xs text-ink"
          data-ph-no-capture
        >
          {result ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <span className="flex min-w-0 items-start gap-2 font-medium">
                  {result.verdict === "high" || result.verdict === "critical" ? (
                    <ShieldAlert
                      size={15}
                      strokeWidth={1.75}
                      className="mt-0.5 shrink-0 text-danger"
                    />
                  ) : result.verdict === "clean" ? (
                    <Check size={15} strokeWidth={1.75} className="mt-0.5 shrink-0 text-success" />
                  ) : (
                    <AlertTriangle
                      size={15}
                      strokeWidth={1.75}
                      className="mt-0.5 shrink-0 text-accent"
                    />
                  )}
                  <span className="min-w-0 break-words">{result.verdictText}</span>
                </span>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-5">
                {[
                  { label: "High", value: result.summary.high, tone: "text-danger" },
                  { label: "Medium", value: result.summary.medium, tone: "text-ink" },
                  { label: "Low", value: result.summary.low, tone: "text-accent" },
                  { label: "Info", value: result.summary.info, tone: "text-ink-muted" },
                  { label: "Key lines", value: result.summary.keyLines, tone: "text-ink" },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    className="rounded border border-border-default bg-surface px-2 py-1.5"
                  >
                    <div className="text-[10px] uppercase tracking-wide text-ink-muted">
                      {stat.label}
                    </div>
                    <div className={`font-mono text-[13px] tabular-nums ${stat.tone}`}>
                      {stat.value}
                    </div>
                  </div>
                ))}
              </div>
              <p className="mt-2 break-words font-mono text-[10px] leading-relaxed text-ink-muted">
                {formatSummaryLine(result.summary)}
              </p>
            </>
          ) : (
            <span className="flex items-start gap-2 text-ink-muted">
              <Info size={14} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />
              <span>
                Load Example to audit a pre-10.6 Ubuntu client with ssh-mldsa44-ed25519 known_hosts
                lines, experimental @openssh.com keys, and an Ed25519-only authorized_keys file.
              </span>
            </span>
          )}
        </output>

        {result && result.findings.length > 0 && (
          <div
            className="ph-no-capture flex max-h-52 flex-col gap-1.5 overflow-y-auto pr-1"
            data-ph-no-capture
          >
            {result.findings.map((finding) => (
              <div
                key={`${finding.code}|${finding.file ?? "client"}|${finding.line ?? 0}|${finding.evidence ?? finding.title}`}
                className={`flex items-start gap-1.5 rounded-md border px-2.5 py-1.5 text-[11px] leading-relaxed ${severityClass(finding.severity)}`}
              >
                {finding.severity === "info" ? (
                  <Info size={12} strokeWidth={1.75} className="mt-0.5 shrink-0" />
                ) : (
                  <AlertTriangle size={12} strokeWidth={1.75} className="mt-0.5 shrink-0" />
                )}
                <span className="min-w-0 break-words">
                  {`${finding.file ? `${finding.file}${finding.line ? `:${finding.line}` : ""}` : "client"} · ${finding.code} · ${finding.title}`}
                </span>
              </div>
            ))}
          </div>
        )}

        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label
            htmlFor="tool-output"
            className="inline-flex items-center gap-1.5 font-medium text-ink"
          >
            <Code2 size={14} strokeWidth={1.75} className="text-accent" />
            {tab === "findings"
              ? "Findings report"
              : tab === "script"
                ? "openssh-pq-fix-known_hosts.sh (dry-run by default)"
                : "JSON audit report"}
          </label>
          <div className="flex flex-wrap gap-1 rounded-md border border-border-default bg-subtle p-0.5 text-[11px]">
            {TABS.map((option) => {
              const Icon = option.icon;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={tab === option.value}
                  onClick={() => setTab(option.value)}
                  className={`inline-flex items-center gap-1 rounded px-2 py-1 font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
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
          placeholder="Findings with file and line numbers, the dry-run fix script, and the JSON report appear here."
          className="ph-no-capture min-h-[360px] w-full min-w-0 flex-1 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[460px]"
          data-ph-no-capture
        />

        <p className="text-[11px] leading-relaxed text-ink-muted">
          Static text checks only: this compares the version and algorithm list you paste with the
          files you provide. It does not run ssh, contact hosts, verify host key fingerprints, or
          prove that a host is authentic.
        </p>
      </div>
    </ToolWorkspace>
  );
}
