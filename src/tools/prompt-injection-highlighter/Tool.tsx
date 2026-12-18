import {
  Bookmark,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  EyeOff,
  FileWarning,
  Info,
  MessageSquare,
  ScanSearch,
  ShieldAlert,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  buildBookmarklet,
  buildScanReport,
  type HiddenFinding,
  SAMPLE_HTML,
  type ScanResult,
  type ScanVerdict,
  scanHtml,
} from "./logic";
import { meta } from "./meta";
import type { PromptInjectionWorkerResponse } from "./worker";

const WORKER_THRESHOLD_BYTES = 100_000;

function formatNumber(value: number): string {
  return value.toLocaleString("en-US");
}

function verdictColor(verdict: ScanVerdict): string {
  if (verdict === "critical") return "text-danger";
  if (verdict === "suspicious") return "text-accent";
  if (verdict === "clean") return "text-success";
  return "text-ink-muted";
}

function verdictText(verdict: ScanVerdict): string {
  if (verdict === "critical") return "Critical";
  if (verdict === "suspicious") return "Suspicious";
  if (verdict === "clean") return "Clean";
  return "Low risk";
}

function severityCardClass(severity: HiddenFinding["severity"]): string {
  if (severity === "critical") return "border-danger/40 bg-danger/5";
  if (severity === "high") return "border-danger/25 bg-danger/5";
  if (severity === "medium") return "border-accent/30 bg-accent/5";
  return "border-border-default bg-surface";
}

function severityBadgeClass(severity: HiddenFinding["severity"]): string {
  if (severity === "critical" || severity === "high") return "text-danger";
  if (severity === "medium") return "text-accent";
  return "text-ink-muted";
}

function scanErrorMessage(result: Extract<ScanResult, { ok: false }>): string {
  if (result.line === undefined) return result.error;
  const column = result.column !== undefined ? `, column ${result.column}` : "";
  return `${result.error} (line ${result.line}${column})`;
}

export default function Tool() {
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [bookmarkletCopied, setBookmarkletCopied] = useState(false);
  const [scan, setScan] = useState<ScanResult | null>(null);
  const [report, setReport] = useState("");
  const [isScanning, setIsScanning] = useState(false);

  const workerRef = useRef<Worker | null>(null);
  const requestIdRef = useRef(0);

  const applySync = useCallback((value: string) => {
    const next = scanHtml(value);
    setScan(next);
    setReport(next.ok ? buildScanReport(next) : "");
    setIsScanning(false);
  }, []);

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      setInput(chained);
      return;
    }
    decodeStateFromHash<{ input?: unknown }>().then((restored) => {
      if (typeof restored?.input === "string") setInput(restored.input);
    });
  }, []);

  useEffect(() => {
    return () => {
      workerRef.current?.terminate();
      workerRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!input.trim()) {
      requestIdRef.current += 1;
      setScan(null);
      setReport("");
      setIsScanning(false);
      return;
    }
    if (input.length > WORKER_THRESHOLD_BYTES && typeof Worker !== "undefined") {
      const requestId = ++requestIdRef.current;
      setIsScanning(true);
      setScan(null);
      setReport("");
      if (!workerRef.current) {
        workerRef.current = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
      }
      workerRef.current.onmessage = (event: MessageEvent<PromptInjectionWorkerResponse>) => {
        if (event.data.id !== requestIdRef.current) return;
        setScan(event.data.result);
        setReport(event.data.report);
        setIsScanning(false);
      };
      workerRef.current.onerror = () => {
        if (requestId !== requestIdRef.current) return;
        applySync(input);
      };
      workerRef.current.postMessage({ id: requestId, input });
      return;
    }
    requestIdRef.current += 1;
    applySync(input);
  }, [input, applySync]);

  const bookmarklet = useMemo(() => buildBookmarklet(), []);

  const success = scan?.ok ? scan : null;
  const liveError = scan && !scan.ok ? scanErrorMessage(scan) : null;
  const outputText = report;

  const hasInput = input.trim().length > 0;
  const lineCount = input ? input.replace(/\r\n?/g, "\n").split("\n").length : 0;
  const summary = success?.summary ?? null;

  const handleClear = () => {
    setInput("");
    setError(null);
  };

  const copyBookmarklet = async () => {
    await navigator.clipboard.writeText(bookmarklet);
    setBookmarkletCopied(true);
    setTimeout(() => setBookmarkletCopied(false), 1500);
  };

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Scan HTML"
      outputText={outputText}
      error={error ?? liveError}
      chainTargets={meta.chainTargets}
      onRun={() => {
        if (!hasInput) {
          setError("Paste page HTML from View Source or DevTools first, or click Load Example.");
          return;
        }
        setError(null);
      }}
      onLoadExample={() => {
        setInput(SAMPLE_HTML);
        setError(null);
      }}
      onClear={handleClear}
      onShareState={async () => encodeStateToHash({ input })}
    >
      <div className="ph-no-capture flex min-w-0 flex-col gap-2" data-ph-no-capture>
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="html-source-input" className="font-medium text-ink">
            Page HTML source
          </label>
          <span className="font-mono text-[11px] tabular-nums">
            {formatNumber(input.length)} chars · {formatNumber(lineCount)} lines
          </span>
        </div>
        <textarea
          id="html-source-input"
          value={input}
          onChange={(event) => {
            setInput(event.target.value);
            if (error) setError(null);
          }}
          spellCheck={false}
          placeholder={
            "View Source (Ctrl+U), DevTools > Elements > Copy outerHTML, or a saved .html file..."
          }
          className="ph-no-capture min-h-[440px] w-full resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          data-ph-no-capture
        />
        <p className="text-[11px] leading-relaxed text-ink-muted">
          Markup is parsed as plain text and never rendered or executed. Hidden channels checked
          include inline styles, the hidden attribute, utility classes such as gl-hidden and
          sr-only, templates, JSON scripts, comments, meta content, and data-* attributes.
        </p>

        <div
          className="ph-no-capture flex min-w-0 flex-col gap-2 rounded-md border border-border-default bg-surface p-3"
          data-ph-no-capture
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 text-xs font-medium text-ink">
              <Bookmark size={13} strokeWidth={1.75} className="text-accent" />
              Live page highlighter (bookmarklet)
            </p>
            <button
              type="button"
              onClick={copyBookmarklet}
              className="inline-flex h-7 items-center gap-1.5 rounded-md border border-border-default bg-surface px-2.5 text-[11px] font-medium text-ink transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              {bookmarkletCopied ? (
                <Check size={13} strokeWidth={1.75} className="text-success" />
              ) : (
                <Copy size={13} strokeWidth={1.75} />
              )}
              {bookmarkletCopied ? "Copied" : "Copy bookmarklet"}
            </button>
          </div>
          <p className="text-[11px] leading-relaxed text-ink-muted">
            No extension or store install: copy this link, create a bookmark, and paste it as the
            URL. On any loaded page, clicking the bookmark reads computed styles, outlines matching
            hidden elements, and lists each flagged element, comment, attribute, or inert block in a
            click-to-clear panel. Clicking the panel restores the outlines.
          </p>
          <code className="block max-h-16 overflow-hidden break-all rounded-md border border-border-default bg-subtle p-2 font-mono text-[10px] leading-relaxed text-ink-muted">
            {bookmarklet.slice(0, 180)}…
          </code>
        </div>
      </div>

      <div className="ph-no-capture flex min-w-0 flex-col gap-3" data-ph-no-capture>
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-md border border-border-default bg-surface p-2.5">
            <p className="flex items-center gap-1 text-[11px] text-ink-muted">
              <ShieldAlert size={12} strokeWidth={1.75} />
              Risk score
            </p>
            <p
              className={`mt-0.5 font-mono text-sm tabular-nums ${
                summary ? verdictColor(summary.verdict) : "text-ink-muted"
              }`}
            >
              {summary ? summary.riskScore : "—"}
              <span className="text-[11px] text-ink-muted"> / 100</span>
            </p>
            <p className="text-[10px] text-ink-muted">
              {summary ? verdictText(summary.verdict) : "Waiting for HTML"}
            </p>
          </div>
          <div className="rounded-md border border-border-default bg-surface p-2.5">
            <p className="flex items-center gap-1 text-[11px] text-ink-muted">
              <ScanSearch size={12} strokeWidth={1.75} />
              Findings
            </p>
            <p className="mt-0.5 font-mono text-sm tabular-nums text-ink">
              {summary ? formatNumber(summary.findings) : "0"}
            </p>
            <p className="text-[10px] text-ink-muted">
              {summary
                ? `${summary.critical} critical · ${summary.high} high · ${summary.medium} medium · ${summary.low} low`
                : "hidden + visible signals"}
            </p>
          </div>
          <div className="rounded-md border border-border-default bg-surface p-2.5">
            <p className="flex items-center gap-1 text-[11px] text-ink-muted">
              <EyeOff size={12} strokeWidth={1.75} />
              Hidden / inert nodes
            </p>
            <p className="mt-0.5 font-mono text-sm tabular-nums text-ink">
              {summary ? formatNumber(summary.hiddenElements) : "0"}
            </p>
            <p className="text-[10px] text-ink-muted">
              {summary ? `${formatNumber(summary.elements)} elements parsed` : "styles + classes"}
            </p>
          </div>
          <div className="rounded-md border border-border-default bg-surface p-2.5">
            <p className="flex items-center gap-1 text-[11px] text-ink-muted">
              <MessageSquare size={12} strokeWidth={1.75} />
              HTML comments
            </p>
            <p className="mt-0.5 font-mono text-sm tabular-nums text-ink">
              {summary ? formatNumber(summary.comments) : "0"}
            </p>
            <p className="text-[10px] text-ink-muted">never rendered in the page</p>
          </div>
        </div>

        <output
          className="flex items-start gap-2 rounded-md border border-border-default bg-subtle px-3 py-2.5 text-xs text-ink"
          data-ph-no-capture
        >
          <span
            className={`mt-0.5 shrink-0 rounded p-1 ${
              summary?.verdict === "critical"
                ? "bg-danger/10 text-danger"
                : summary?.verdict === "clean"
                  ? "bg-success/10 text-success"
                  : "bg-accent/10 text-accent"
            }`}
          >
            {summary?.verdict === "clean" ? (
              <CheckCircle2 size={12} strokeWidth={1.75} />
            ) : summary?.verdict === "critical" ? (
              <ShieldAlert size={12} strokeWidth={1.75} />
            ) : (
              <Info size={12} strokeWidth={1.75} />
            )}
          </span>
          <span className="min-w-0 break-words">
            <span className="block font-medium">
              {success
                ? "What the scan sees"
                : liveError
                  ? "Markup could not be parsed"
                  : isScanning
                    ? "Scanning large markup"
                    : "Waiting for page HTML"}
            </span>
            <span className="mt-0.5 block leading-relaxed text-ink-muted">
              {success
                ? success.headline
                : liveError
                  ? "Fix the reported line and column, or load the example to see a flagged block."
                  : isScanning
                    ? "Running the static scan in a background worker so typing stays responsive."
                    : "Paste page source on the left, or load the GitLab 19.2-style example to flag a gl-hidden ai-context block."}
            </span>
          </span>
        </output>

        {success && success.findings.length > 0 && (
          <ol className="flex max-h-80 flex-col gap-2 overflow-y-auto pr-0.5">
            {success.findings.map((finding) => (
              <li
                key={finding.id}
                className={`flex min-w-0 flex-col gap-1.5 rounded-md border px-2.5 py-2 text-[11px] leading-relaxed ${severityCardClass(
                  finding.severity,
                )}`}
              >
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span
                    className={`inline-flex items-center gap-1 font-medium uppercase tracking-wide ${severityBadgeClass(
                      finding.severity,
                    )}`}
                  >
                    <FileWarning size={12} strokeWidth={1.75} />
                    {finding.severity}
                  </span>
                  <span className="text-ink-muted">{finding.kindLabel}</span>
                  <span className="ml-auto font-mono text-[10px] tabular-nums text-ink-muted">
                    L{finding.line}:{finding.column}
                    {finding.endLine !== finding.line ? `–${finding.endLine}` : ""}
                  </span>
                  <span className="font-mono text-[10px] tabular-nums text-ink-muted">
                    risk {finding.riskScore}/100
                  </span>
                </div>
                <p className="break-words font-medium text-ink">{finding.message}</p>
                <code className="block break-all rounded bg-subtle px-1.5 py-1 font-mono text-[10px] text-ink-muted">
                  {finding.selector}
                </code>
                {finding.excerpt && (
                  <p className="break-words text-ink-muted">
                    <span className="font-medium text-ink">Excerpt: </span>
                    <span className="font-mono text-[10px]">{finding.excerpt}</span>
                  </p>
                )}
                <div className="flex flex-wrap gap-1">
                  {finding.hidingReasons.map((reason) => (
                    <span
                      key={reason}
                      className="rounded border border-border-default bg-surface px-1.5 py-0.5 text-[10px] text-ink-muted"
                    >
                      {reason}
                    </span>
                  ))}
                  {finding.signals.map((signal) => (
                    <span
                      key={signal}
                      className="rounded border border-accent/30 bg-accent/5 px-1.5 py-0.5 text-[10px] text-accent"
                    >
                      {signal}
                    </span>
                  ))}
                </div>
              </li>
            ))}
          </ol>
        )}

        {success && success.findings.length === 0 && (
          <p className="rounded-md border border-border-default bg-surface px-3 py-2 text-[11px] leading-relaxed text-ink-muted">
            No hidden carrier paired a hiding technique with agent-directed instruction signals.
            Benign screen-reader labels, collapsed menus, and hidden inputs stay unflagged.
          </p>
        )}

        {success && success.notes.length > 0 && (
          <ul className="space-y-1 rounded-md border border-border-default bg-surface p-2.5 text-[11px] leading-relaxed text-ink-muted">
            {success.notes.map((note) => (
              <li key={note} className="flex gap-1.5">
                <span className="mt-1.5 block h-1 w-1 shrink-0 rounded-full bg-accent" />
                <span className="min-w-0 break-words">{note}</span>
              </li>
            ))}
          </ul>
        )}

        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label
            htmlFor="tool-output"
            className="inline-flex items-center gap-1.5 font-medium text-ink"
          >
            <Code2 size={13} strokeWidth={1.75} />
            Scan report (JSON)
          </label>
          <span className="font-mono text-[10px]">verdict, summary, findings, notes</span>
        </div>
        <textarea
          id="tool-output"
          readOnly
          value={outputText}
          spellCheck={false}
          placeholder="Risk score, hidden carrier findings with line/column/selector, and notes appear here..."
          className="ph-no-capture min-h-[220px] w-full resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[11px] leading-5 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          data-ph-no-capture
        />
      </div>
    </ToolWorkspace>
  );
}
