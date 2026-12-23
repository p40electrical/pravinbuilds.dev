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
} from "lucide-react";
import { type ChangeEvent, useEffect, useMemo, useRef, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { trackToolExported } from "@/lib/analytics";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import { ADVISORIES, auditLitellmDeployment, FIXED_RELEASES, SAMPLE_INPUT } from "./logic";
import { meta } from "./meta";

const SHARE_HASH_LIMIT = 16_000;

type OutputTab = "report" | "cli" | "waf" | "rotation" | "json";

const TABS: { value: OutputTab; label: string; icon: typeof ListChecks }[] = [
  { value: "report", label: "Findings", icon: ListChecks },
  { value: "cli", label: "Python CLI", icon: Code2 },
  { value: "waf", label: "WAF rules", icon: ShieldAlert },
  { value: "rotation", label: "Rotation", icon: KeyRound },
  { value: "json", label: "JSON", icon: Braces },
];

interface SharedState {
  input?: string;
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
  if (severity === "high") return "border-accent/40 bg-subtle text-ink";
  if (severity === "medium") return "border-border-default bg-subtle text-ink";
  if (severity === "ok") return "border-border-default bg-surface text-ink-muted";
  return "border-border-default bg-subtle text-ink-muted";
}

export default function Tool() {
  const [input, setInput] = useState("");
  const [tab, setTab] = useState<OutputTab>("report");
  const [error, setError] = useState<string | null>(null);
  const [downloaded, setDownloaded] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      setInput(chained);
      return;
    }
    void decodeStateFromHash<SharedState>().then((restored) => {
      if (!restored) return;
      if (typeof restored.input === "string" && restored.input) setInput(restored.input);
      if (
        restored.tab === "report" ||
        restored.tab === "cli" ||
        restored.tab === "waf" ||
        restored.tab === "rotation" ||
        restored.tab === "json"
      ) {
        setTab(restored.tab);
      }
    });
  }, []);

  const result = useMemo(() => auditLitellmDeployment(input), [input]);

  const outputText = result.ok
    ? tab === "report"
      ? result.reportText
      : tab === "cli"
        ? result.cliScript
        : tab === "waf"
          ? result.wafRules
          : tab === "rotation"
            ? result.rotationChecklist
            : result.jsonText
    : "";

  const handleFileUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []).slice(0, 12);
    if (files.length === 0) return;
    const sections = await Promise.all(
      files.map(async (file) => {
        const text = await file.text();
        const name = file.name.replace(/[\r\n]/g, " ").slice(0, 120) || "pasted.txt";
        return `### file: ${name}\n${text.slice(0, 24_000)}`;
      }),
    );
    setInput((previous) => [previous.trim(), ...sections].filter(Boolean).join("\n\n"));
    setError(null);
    event.target.value = "";
  };

  const handleClear = () => {
    setInput("");
    setTab("report");
    setError(null);
  };

  const handleDownloadCli = () => {
    if (!result.ok) return;
    triggerDownload(result.cliScript, "litellm_ghsa_audit.py", "text/x-python;charset=utf-8");
    trackToolExported(meta.slug, "download");
    setDownloaded(true);
    setTimeout(() => setDownloaded(false), 1500);
  };

  const inputBytes = useMemo(() => (input ? new TextEncoder().encode(input).length : 0), [input]);

  const extraToolbar = (
    <button
      type="button"
      disabled={!result.ok}
      onClick={handleDownloadCli}
      className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border-default bg-surface px-2.5 text-xs font-medium text-ink transition-colors hover:border-accent disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
    >
      {downloaded ? (
        <Check size={14} strokeWidth={1.75} className="text-success" />
      ) : (
        <Download size={14} strokeWidth={1.75} />
      )}
      {downloaded ? "Saved .py" : "Download .py"}
    </button>
  );

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Audit files"
      chainTargets={meta.chainTargets}
      outputText={outputText}
      error={error ?? (result.ok || !input.trim() ? null : result.error)}
      extraToolbar={extraToolbar}
      onRun={() => {
        if (!input.trim()) {
          setError(
            "Paste at least one LiteLLM deployment file (requirements.txt, pyproject.toml, Dockerfile, or config.yaml) or click Load Example.",
          );
          return;
        }
        setError(null);
      }}
      onLoadExample={() => {
        setInput(SAMPLE_INPUT);
        setTab("report");
        setError(null);
      }}
      onClear={handleClear}
      onShareState={
        input.length <= SHARE_HASH_LIMIT ? async () => encodeStateToHash({ input, tab }) : undefined
      }
    >
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="litellm-audit-input" className="font-medium text-ink">
            Deployment files
          </label>
          <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
            <span>{inputBytes} B</span>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".txt,.toml,.yaml,.yml,.in,.dockerfile,text/plain"
              onChange={handleFileUpload}
              className="hidden ph-no-capture"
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
          id="litellm-audit-input"
          value={input}
          onChange={(event) => {
            setInput(event.target.value);
            setError(null);
          }}
          spellCheck={false}
          placeholder={
            "### file: requirements.txt\nlitellm[proxy]==1.114.0\n\n### file: Dockerfile\nFROM ghcr.io/berriai/litellm:main-v1.113.6\n\n### file: config.yaml\ngeneral_settings:\n  parse_request_body_like_route: false"
          }
          className="ph-no-capture min-h-[340px] w-full min-w-0 resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[13px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[460px]"
          data-ph-no-capture
        />

        <p className="text-[11px] leading-relaxed text-ink-muted">
          Separate files with a <code className="font-mono">### file: &lt;name&gt;</code> line.
          Checks requirements and constraints files, pyproject.toml, Dockerfiles, compose files, and
          config YAML. Fixed releases: {FIXED_RELEASES.join(", ")}.
        </p>
      </div>

      <div className="flex min-w-0 flex-col gap-3">
        <output
          className="ph-no-capture rounded-md border border-border-default bg-subtle px-3 py-2.5 text-xs text-ink"
          data-ph-no-capture
        >
          {result.ok ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">
                  {result.status.label} · {result.stats.findings} finding
                  {result.stats.findings === 1 ? "" : "s"}
                </span>
                <span className="font-mono text-[11px] tabular-nums text-ink-muted">
                  {result.stats.files} files · {result.stats.versions} litellm refs
                </span>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div className="rounded border border-border-default bg-surface px-2 py-1.5">
                  <div className="text-[10px] uppercase tracking-wide text-ink-muted">Critical</div>
                  <div className="font-mono text-[13px] tabular-nums text-danger">
                    {result.stats.critical}
                  </div>
                </div>
                <div className="rounded border border-border-default bg-surface px-2 py-1.5">
                  <div className="text-[10px] uppercase tracking-wide text-ink-muted">High</div>
                  <div className="font-mono text-[13px] tabular-nums text-ink">
                    {result.stats.high}
                  </div>
                </div>
                <div className="rounded border border-border-default bg-surface px-2 py-1.5">
                  <div className="text-[10px] uppercase tracking-wide text-ink-muted">Medium</div>
                  <div className="font-mono text-[13px] tabular-nums text-ink">
                    {result.stats.medium}
                  </div>
                </div>
                <div className="rounded border border-border-default bg-surface px-2 py-1.5">
                  <div className="text-[10px] uppercase tracking-wide text-ink-muted">Low</div>
                  <div className="font-mono text-[13px] tabular-nums text-accent">
                    {result.stats.low}
                  </div>
                </div>
              </div>
              <p className="mt-2 text-[11px] leading-relaxed text-ink-muted">
                Checks {ADVISORIES.length} GitHub Security Advisories published 18 December 2026. No
                CVE IDs were assigned, so CVE-keyed scanners do not match them.
              </p>
            </>
          ) : (
            <span className="flex items-start gap-2 text-ink-muted">
              <Info size={14} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />
              <span>
                {input.trim()
                  ? "Fix the input to run the audit."
                  : "Load Example to audit a vulnerable requirements.txt, Dockerfile, and config.yaml with parse_request_body_like_route: false."}
              </span>
            </span>
          )}
        </output>

        {result.ok && result.findings.length > 0 && (
          <div
            className="flex max-h-44 flex-col gap-1.5 overflow-y-auto ph-no-capture"
            data-ph-no-capture
          >
            {result.findings.map((finding) => (
              <div
                key={`${finding.code}-${finding.file}-${finding.line}`}
                className={`flex items-start gap-1.5 rounded-md border px-2.5 py-1.5 text-[11px] leading-relaxed ${severityClass(finding.severity)}`}
              >
                {finding.severity === "ok" ? (
                  <Check size={12} strokeWidth={2} className="mt-0.5 shrink-0" />
                ) : (
                  <AlertTriangle size={12} strokeWidth={1.75} className="mt-0.5 shrink-0" />
                )}
                <span className="min-w-0">
                  <span className="font-mono tabular-nums">
                    {finding.line === null ? finding.file : `${finding.file}:${finding.line}`}
                  </span>{" "}
                  <span className="font-mono">{finding.code}</span> {finding.message}
                </span>
              </div>
            ))}
          </div>
        )}

        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tool-output" className="font-medium text-ink">
            {tab === "report"
              ? "Findings report"
              : tab === "cli"
                ? "litellm_ghsa_audit.py"
                : tab === "waf"
                  ? "Nginx & ALB Content-Type rules"
                  : tab === "rotation"
                    ? "Rotation & containment checklist"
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
          placeholder="Findings with file and line numbers, the Python CLI, WAF rules, rotation checklist, and JSON report appear here."
          className="ph-no-capture min-h-[380px] w-full min-w-0 flex-1 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[480px]"
          data-ph-no-capture
        />

        <p className="text-[11px] leading-relaxed text-ink-muted">
          Static checks only: this shows the version you declare and config keys present in the
          files you paste. It does not contact your proxy, inspect a running container, or detect
          earlier compromise. Secret values in <code className="font-mono">master_key</code> and URL
          lines are redacted in evidence.
        </p>
      </div>
    </ToolWorkspace>
  );
}
