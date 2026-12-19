import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Code2,
  Info,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  type AuditFailure,
  type AuditReport,
  type AuditResult,
  auditLockfile,
  DEFAULT_CUTOFF_DATE,
  SAMPLE_LOCKFILE,
  SAMPLE_RELEASE_DATES,
  type Severity,
  type Verdict,
} from "./logic";
import { meta } from "./meta";

interface SharedState {
  lockfile?: string;
  cutoffDate?: string;
  releaseDates?: string;
}

function normalizeAuditResult(result: AuditResult): AuditResult {
  return result;
}

function verdictLabel(verdict: Verdict): string {
  if (verdict === "pass") return "Pass — no findings";
  if (verdict === "review") return "Review — warnings to check";
  return "Fail — high-severity findings";
}

function verdictClasses(verdict: Verdict): string {
  if (verdict === "pass") return "border-success/30 bg-success/10 text-success";
  if (verdict === "review") return "border-accent/30 bg-accent/10 text-accent";
  return "border-danger/30 bg-danger/10 text-danger";
}

function verdictIcon(verdict: Verdict) {
  if (verdict === "pass") return <CheckCircle2 size={16} strokeWidth={1.75} />;
  if (verdict === "review") return <AlertTriangle size={16} strokeWidth={1.75} />;
  return <XCircle size={16} strokeWidth={1.75} />;
}

function severityClasses(severity: Severity): string {
  if (severity === "high") return "border-danger/30 bg-danger/10 text-danger";
  if (severity === "medium") return "border-accent/30 bg-accent/10 text-accent";
  return "border-border-default bg-subtle text-ink-muted";
}

function formatFailure(failure: AuditFailure): string {
  if (failure.line === undefined) return failure.error;
  const column = failure.column === undefined ? "" : `, column ${failure.column}`;
  return `${failure.error} (line ${failure.line}${column})`;
}

function releaseStatusLabel(status: AuditReport["providers"][number]["releaseStatus"]): string {
  if (status === "post-cutoff") return "after cutoff";
  if (status === "on-or-before-cutoff") return "on or before cutoff";
  if (status === "unknown") return "date unknown";
  return "not checked";
}

export default function Tool() {
  const [lockfile, setLockfile] = useState("");
  const [cutoffDate, setCutoffDate] = useState(DEFAULT_CUTOFF_DATE);
  const [releaseDates, setReleaseDates] = useState("");
  const [manualError, setManualError] = useState<string | null>(null);

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      setLockfile(chained);
      return;
    }
    decodeStateFromHash<SharedState>().then((restored) => {
      if (!restored) return;
      if (typeof restored.lockfile === "string") setLockfile(restored.lockfile);
      if (typeof restored.cutoffDate === "string") setCutoffDate(restored.cutoffDate);
      if (typeof restored.releaseDates === "string") setReleaseDates(restored.releaseDates);
    });
  }, []);

  const result: AuditResult | null = useMemo(() => {
    if (!lockfile.trim() && !releaseDates.trim()) return null;
    return normalizeAuditResult(
      auditLockfile(lockfile, { cutoffDate, releaseDatesText: releaseDates }),
    );
  }, [lockfile, cutoffDate, releaseDates]);

  const report: AuditReport | null = result?.ok ? result : null;
  const failure: AuditFailure | null = result && !result.ok ? result : null;
  const error = manualError ?? (failure ? formatFailure(failure) : null);
  const outputText = report ? JSON.stringify(report, null, 2) : "";

  const providerRows = useMemo(() => {
    const counts = new Map<string, number>();
    return (report?.providers ?? []).map((provider) => {
      const base = `${provider.source}-${provider.version ?? "none"}`;
      const occurrence = counts.get(base) ?? 0;
      counts.set(base, occurrence + 1);
      return { key: `${base}-${occurrence}`, provider };
    });
  }, [report]);

  const findingRows = useMemo(() => {
    const counts = new Map<string, number>();
    return (report?.findings ?? []).map((finding) => {
      const base = `${finding.provider}-${finding.code}-${finding.message}`;
      const occurrence = counts.get(base) ?? 0;
      counts.set(base, occurrence + 1);
      return { key: `${base}-${occurrence}`, finding };
    });
  }, [report]);

  const updateLockfile = (value: string) => {
    setLockfile(value);
    if (manualError) setManualError(null);
  };

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Audit lockfile"
      outputText={outputText}
      error={error}
      onRun={() => {
        if (!lockfile.trim()) {
          setManualError("Paste a .terraform.lock.hcl file to audit.");
          return;
        }
        const next = auditLockfile(lockfile, { cutoffDate, releaseDatesText: releaseDates });
        setManualError(next.ok ? null : formatFailure(next));
      }}
      onLoadExample={() => {
        setLockfile(SAMPLE_LOCKFILE);
        setCutoffDate(DEFAULT_CUTOFF_DATE);
        setReleaseDates(SAMPLE_RELEASE_DATES);
        setManualError(null);
      }}
      onClear={() => {
        setLockfile("");
        setCutoffDate("");
        setReleaseDates("");
        setManualError(null);
      }}
      onShareState={async () => encodeStateToHash({ lockfile, cutoffDate, releaseDates })}
    >
      <div className="ph-no-capture flex min-w-0 flex-col gap-3" data-ph-no-capture>
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="lockfile-input" className="font-medium text-ink">
            .terraform.lock.hcl
          </label>
          <span className="font-mono text-[11px] tabular-nums">
            {lockfile ? `${lockfile.split("\n").length} lines · ${lockfile.length} chars` : ""}
          </span>
        </div>
        <textarea
          id="lockfile-input"
          value={lockfile}
          onChange={(event) => updateLockfile(event.target.value)}
          spellCheck={false}
          placeholder={
            'Paste the full lockfile, or click Load Example.\n\nprovider "registry.terraform.io/hashicorp/aws" {\n  version     = "5.84.0"\n  constraints = "~> 5.0"\n  hashes = [\n    "h1:...",\n    "zh:...",\n  ]\n}'
          }
          className="ph-no-capture min-h-[240px] w-full resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[13px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[280px]"
          data-ph-no-capture
        />

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-1.5">
            <label htmlFor="cutoff-date" className="text-xs font-medium text-ink">
              Cutoff date
            </label>
            <input
              id="cutoff-date"
              type="date"
              value={cutoffDate}
              onChange={(event) => {
                setCutoffDate(event.target.value);
                if (manualError) setManualError(null);
              }}
              className="ph-no-capture h-9 w-full rounded-md border border-border-default bg-canvas px-2.5 font-mono text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              data-ph-no-capture
            />
            <span className="text-[11px] leading-relaxed text-ink-muted">
              Releases dated after this day are flagged. Clear the field to skip date checks.
            </span>
          </div>
          <div className="flex min-w-0 flex-col gap-1.5 rounded-md border border-border-default bg-subtle p-2.5">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink">
              <Info size={13} strokeWidth={1.75} className="text-accent" />
              Offline by design
            </span>
            <span className="text-[11px] leading-relaxed text-ink-muted">
              The tool does not call the Terraform Registry. Paste release dates below to run the
              cutoff check.
            </span>
          </div>
        </div>

        <div className="flex min-w-0 flex-col gap-1.5">
          <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
            <label htmlFor="release-dates" className="font-medium text-ink">
              Release dates <span className="font-normal text-ink-muted">(optional)</span>
            </label>
            <span className="font-mono text-[10px]">source@version YYYY-MM-DD</span>
          </div>
          <textarea
            id="release-dates"
            value={releaseDates}
            onChange={(event) => {
              setReleaseDates(event.target.value);
              if (manualError) setManualError(null);
            }}
            spellCheck={false}
            placeholder={
              'registry.terraform.io/hashicorp/aws@5.84.0 2026-11-18\n# or JSON: {"hashicorp/aws@5.84.0": "2026-11-18"}'
            }
            className="ph-no-capture min-h-[110px] w-full resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-xs leading-5 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            data-ph-no-capture
          />
        </div>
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
              {[
                { label: "Providers", value: report.summary.providers },
                { label: "Pinned", value: report.summary.pinned },
                { label: "Unpinned", value: report.summary.unpinned },
                { label: "After cutoff", value: report.summary.postCutoff },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="min-w-0 rounded-md border border-border-default bg-surface px-2.5 py-2"
                >
                  <dt className="truncate text-[10px] uppercase tracking-wide text-ink-muted">
                    {stat.label}
                  </dt>
                  <dd className="mt-0.5 font-mono text-lg tabular-nums text-ink">{stat.value}</dd>
                </div>
              ))}
            </dl>

            <div className="flex min-w-0 flex-col gap-1.5">
              <div className="flex min-h-5 items-center justify-between gap-2 text-[11px] text-ink-muted">
                <span className="font-medium text-ink">Providers</span>
                <span className="font-mono tabular-nums">
                  {report.summary.high} high · {report.summary.medium} medium ·{" "}
                  {report.summary.info} info
                </span>
              </div>
              <ul className="flex max-h-[168px] flex-col gap-1.5 overflow-auto rounded-md border border-border-default bg-surface p-2">
                {providerRows.map(({ key, provider }) => (
                  <li
                    key={key}
                    className="flex min-w-0 flex-col gap-1 rounded border border-border-default bg-subtle px-2.5 py-2"
                  >
                    <div className="flex min-w-0 flex-wrap items-center justify-between gap-1.5">
                      <span className="min-w-0 break-all font-mono text-[11px] text-ink">
                        {provider.source}
                      </span>
                      <span
                        className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-[10px] ${
                          provider.pinned
                            ? "border-success/30 bg-success/10 text-success"
                            : "border-danger/30 bg-danger/10 text-danger"
                        }`}
                      >
                        {provider.pinned ? "pinned" : "unpinned"}
                      </span>
                    </div>
                    <div className="flex min-w-0 flex-wrap gap-x-3 gap-y-0.5 font-mono text-[10px] text-ink-muted">
                      <span>v{provider.version ?? "missing"}</span>
                      <span>constraints {provider.constraints ?? "none"}</span>
                      <span>
                        h1={provider.hashes.h1} zh={provider.hashes.zh}
                      </span>
                      <span>
                        release {provider.releaseDate ?? "unknown"} (
                        {releaseStatusLabel(provider.releaseStatus)})
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            </div>

            <div className="flex min-w-0 flex-col gap-1.5">
              <span className="text-[11px] font-medium text-ink">Findings</span>
              {report.findings.length === 0 ? (
                <p className="flex items-center gap-1.5 rounded-md border border-success/30 bg-success/10 px-3 py-2 text-[11px] text-success">
                  <CheckCircle2 size={13} strokeWidth={1.75} className="shrink-0" />
                  No findings for the supplied inputs.
                </p>
              ) : (
                <ul className="flex max-h-[220px] flex-col gap-1.5 overflow-auto rounded-md border border-border-default bg-surface p-2">
                  {findingRows.map(({ key, finding }) => (
                    <li
                      key={key}
                      className="flex min-w-0 flex-col gap-1 rounded border border-border-default bg-subtle px-2.5 py-2"
                    >
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        <span
                          className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-[10px] uppercase ${severityClasses(finding.severity)}`}
                        >
                          {finding.severity}
                        </span>
                        <span className="font-mono text-[10px] text-ink">{finding.code}</span>
                        <span className="min-w-0 break-all font-mono text-[10px] text-ink-muted">
                          {finding.provider}
                        </span>
                      </div>
                      <p className="min-w-0 break-words text-[11px] leading-relaxed text-ink-muted">
                        {finding.message}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        ) : (
          <div className="flex flex-col gap-1.5 rounded-md border border-border-default bg-subtle p-3 text-xs text-ink-muted">
            <p className="flex items-center gap-1.5 font-medium text-ink">
              <ShieldCheck size={14} strokeWidth={1.75} className="text-accent" />
              Waiting for a lockfile
            </p>
            <p className="leading-relaxed">
              Paste a .terraform.lock.hcl file or click Load Example. The verdict, provider checks,
              and JSON report appear here as you type.
            </p>
          </div>
        )}

        {report && report.findings.length > 0 && (
          <div className="flex items-start gap-1.5 rounded-md border border-border-default bg-surface px-3 py-2 text-[11px] leading-relaxed text-ink-muted">
            <AlertCircle size={13} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />
            <span className="min-w-0 break-words">{report.notes[0]}</span>
          </div>
        )}

        <div className="flex min-w-0 flex-col gap-1.5">
          <label
            htmlFor="tool-output"
            className="inline-flex items-center gap-1.5 text-[11px] font-medium text-ink"
          >
            <Code2 size={12} strokeWidth={1.75} className="text-accent" />
            JSON audit report
          </label>
          <textarea
            id="tool-output"
            readOnly
            value={outputText}
            spellCheck={false}
            placeholder="The JSON audit report appears here after a lockfile is parsed..."
            className="ph-no-capture min-h-[220px] w-full flex-1 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[11px] leading-5 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            data-ph-no-capture
          />
        </div>
      </div>
    </ToolWorkspace>
  );
}
