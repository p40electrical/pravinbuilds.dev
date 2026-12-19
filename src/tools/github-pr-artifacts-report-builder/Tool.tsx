import { AlertTriangle, CheckCircle2, Download, Info } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { trackToolAction, trackToolExported } from "@/lib/analytics";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  buildReport,
  DEFAULT_CONFIG,
  formatBytes,
  REPORT_THEMES,
  type ReportConfig,
  type ReportResult,
  type ReportTheme,
  SAMPLE_BENCHMARK,
  SAMPLE_CONFIG,
  SAMPLE_DIFF,
  sanitizeReportConfig,
} from "./logic";
import { meta } from "./meta";
import type { ReportWorkerRequest, ReportWorkerResponse } from "./worker";

const WORKER_THRESHOLD_CHARS = 100_000;

const fieldClass =
  "ph-no-capture h-9 w-full min-w-0 rounded-md border border-border-default bg-canvas px-2.5 font-mono text-[12px] text-ink placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const labelClass = "text-[11px] font-medium text-ink";

function readyDetail(result: Extract<ReportResult, { ok: true }>): string {
  const { stats } = result;
  return `${stats.regressions} regression${stats.regressions === 1 ? "" : "s"} · ${stats.improvements} improvement${stats.improvements === 1 ? "" : "s"} · +${stats.additions} / -${stats.deletions} lines · ${formatBytes(stats.htmlBytes)}`;
}

export default function Tool() {
  const [config, setConfig] = useState<ReportConfig>(DEFAULT_CONFIG);
  const [benchmarkText, setBenchmarkText] = useState("");
  const [diffText, setDiffText] = useState("");
  const [result, setResult] = useState<ReportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const workerRef = useRef<Worker | null>(null);
  const requestIdRef = useRef(0);

  const computeSync = useCallback((nextConfig: ReportConfig, benchmark: string, diff: string) => {
    setResult(buildReport({ config: nextConfig, benchmarkText: benchmark, diffText: diff }));
  }, []);

  const compute = useCallback(
    (nextConfig: ReportConfig, benchmark: string, diff: string) => {
      const combined = benchmark.length + diff.length;
      if (combined <= WORKER_THRESHOLD_CHARS || typeof Worker === "undefined") {
        computeSync(nextConfig, benchmark, diff);
        return;
      }
      const id = ++requestIdRef.current;
      if (!workerRef.current) {
        workerRef.current = new Worker(new URL("./worker.ts", import.meta.url), {
          type: "module",
        });
      }
      const worker = workerRef.current;
      setIsBusy(true);
      worker.onmessage = (event: MessageEvent<ReportWorkerResponse>) => {
        if (event.data.id !== requestIdRef.current) return;
        setIsBusy(false);
        setResult(event.data.result);
      };
      worker.onerror = () => {
        setIsBusy(false);
        computeSync(nextConfig, benchmark, diff);
      };
      const request: ReportWorkerRequest = {
        id,
        config: nextConfig,
        benchmarkText: benchmark,
        diffText: diff,
      };
      worker.postMessage(request);
    },
    [computeSync],
  );

  useEffect(() => {
    return () => {
      workerRef.current?.terminate();
      workerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      setDiffText(chained);
      return;
    }
    decodeStateFromHash<{ config?: unknown }>().then((restored) => {
      if (!restored?.config) return;
      setConfig(sanitizeReportConfig(restored.config));
    });
  }, []);

  useEffect(() => {
    if (!benchmarkText.trim() && !diffText.trim()) {
      setResult(null);
      setIsBusy(false);
      return;
    }
    const timer = window.setTimeout(() => {
      compute(config, benchmarkText, diffText);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [config, benchmarkText, diffText, compute]);

  const update = <Key extends keyof ReportConfig>(key: Key, value: ReportConfig[Key]) => {
    setConfig((current) => ({ ...current, [key]: value }));
    setError(null);
  };

  const outputText = result?.ok ? result.html : "";
  const fileName = result?.ok ? result.fileName : "";

  const summary = useMemo(() => {
    if (!benchmarkText.trim() && !diffText.trim()) {
      return {
        ok: false,
        title: "Waiting for benchmark results or a diff",
        detail:
          "Paste benchmark runs and a unified diff, or click Load Example. Rendering happens in this tab.",
      };
    }
    if (!result) {
      return {
        ok: false,
        title: "Building report",
        detail: "Preparing the self-contained HTML file.",
      };
    }
    if (!result.ok) {
      return {
        ok: false,
        title: "Blocked: fix the inputs",
        detail: result.error,
      };
    }
    return {
      ok: true,
      title: `Ready: ${result.stats.benchmarkRuns} metric${result.stats.benchmarkRuns === 1 ? "" : "s"} and ${result.stats.diffFiles} diff file${result.stats.diffFiles === 1 ? "" : "s"}`,
      detail: readyDetail(result),
    };
  }, [benchmarkText, diffText, result]);

  const handleDownload = () => {
    if (!result?.ok) return;
    const blob = new Blob([result.html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = result.fileName;
    link.click();
    URL.revokeObjectURL(url);
    trackToolExported(meta.slug, "download", "html");
  };

  const handleClear = () => {
    setConfig(DEFAULT_CONFIG);
    setBenchmarkText("");
    setDiffText("");
    setResult(null);
    setError(null);
    setIsBusy(false);
  };

  const visibleError =
    error ??
    (result && !result.ok && (benchmarkText.trim() || diffText.trim()) ? result.error : null);

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Build report"
      outputText={outputText}
      error={visibleError}
      onRun={() => {
        if (!benchmarkText.trim() && !diffText.trim()) {
          setError("Paste benchmark results or a unified diff first, or click Load Example.");
          return;
        }
        setError(null);
        compute(config, benchmarkText, diffText);
        trackToolAction(meta.slug, "run", { trigger: "button" });
      }}
      onLoadExample={() => {
        setConfig(SAMPLE_CONFIG);
        setBenchmarkText(SAMPLE_BENCHMARK);
        setDiffText(SAMPLE_DIFF);
        setError(null);
      }}
      onClear={handleClear}
      onShareState={async () =>
        encodeStateToHash({
          config: sanitizeReportConfig(config),
        })
      }
    >
      <div className="ph-no-capture flex min-w-0 flex-col gap-3" data-ph-no-capture>
        <div className="flex min-h-6 items-center justify-between gap-2 text-xs text-ink-muted">
          <span className="font-medium text-ink">Report settings</span>
          <span className="font-mono text-[10px]">
            {isBusy ? "rendering in Web Worker" : "changes live"}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className="flex min-w-0 flex-col gap-1 sm:col-span-2">
            <span className={labelClass}>report title</span>
            <input
              id="report-title"
              value={config.title}
              maxLength={120}
              onChange={(event) => update("title", event.target.value)}
              spellCheck={false}
              placeholder="Checkout API latency and retry diff"
              className={fieldClass}
              data-ph-no-capture
            />
          </label>
          <label className="flex min-w-0 flex-col gap-1">
            <span className={labelClass}>artifact file name</span>
            <input
              id="artifact-name"
              value={config.artifactName}
              maxLength={226}
              onChange={(event) => update("artifactName", event.target.value)}
              spellCheck={false}
              placeholder="checkout-benchmark-report"
              className={fieldClass}
              data-ph-no-capture
            />
            <span className="text-[10px] leading-relaxed text-ink-muted">
              Letters, numbers, spaces, periods, hyphens, underscores. ".html" is added.
            </span>
          </label>
          <label className="flex min-w-0 flex-col gap-1">
            <span className={labelClass}>repository (owner/repo)</span>
            <input
              id="report-repo"
              value={config.repo}
              maxLength={100}
              onChange={(event) => update("repo", event.target.value)}
              spellCheck={false}
              placeholder="acme/checkout-api"
              className={fieldClass}
              data-ph-no-capture
            />
          </label>
          <label className="flex min-w-0 flex-col gap-1">
            <span className={labelClass}>PR number</span>
            <input
              id="report-pr"
              value={config.prNumber}
              maxLength={12}
              inputMode="numeric"
              onChange={(event) => update("prNumber", event.target.value)}
              spellCheck={false}
              placeholder="482"
              className={fieldClass}
              data-ph-no-capture
            />
          </label>
          <label className="flex min-w-0 flex-col gap-1">
            <span className={labelClass}>commit SHA (optional)</span>
            <input
              id="report-sha"
              value={config.commitSha}
              maxLength={64}
              onChange={(event) => update("commitSha", event.target.value)}
              spellCheck={false}
              placeholder="40 or 64 lowercase hex"
              className={fieldClass}
              data-ph-no-capture
            />
            <span className="text-[10px] leading-relaxed text-ink-muted">
              Empty ties the artifact to the PR head commit.
            </span>
          </label>
          <label className="flex min-w-0 flex-col gap-1">
            <span className={labelClass}>baseline label</span>
            <input
              id="report-baseline-label"
              value={config.baselineLabel}
              maxLength={80}
              onChange={(event) => update("baselineLabel", event.target.value)}
              spellCheck={false}
              placeholder="main @ 5c48fea"
              className={fieldClass}
              data-ph-no-capture
            />
          </label>
          <label className="flex min-w-0 flex-col gap-1">
            <span className={labelClass}>head label</span>
            <input
              id="report-head-label"
              value={config.headLabel}
              maxLength={80}
              onChange={(event) => update("headLabel", event.target.value)}
              spellCheck={false}
              placeholder="PR #482 head"
              className={fieldClass}
              data-ph-no-capture
            />
          </label>
          <label className="flex min-w-0 flex-col gap-1">
            <span className={labelClass}>regression threshold (%)</span>
            <input
              id="report-threshold"
              type="number"
              min={0}
              max={1000}
              step="0.1"
              value={Number.isFinite(config.thresholdPct) ? config.thresholdPct : ""}
              onChange={(event) => {
                const value = Number(event.target.value);
                update("thresholdPct", Number.isFinite(value) ? value : 0);
              }}
              className={fieldClass}
              data-ph-no-capture
            />
          </label>
          <label className="flex min-w-0 flex-col gap-1">
            <span className={labelClass}>theme</span>
            <select
              id="report-theme"
              value={config.theme}
              onChange={(event) => update("theme", event.target.value as ReportTheme)}
              className={`${fieldClass} font-sans`}
              data-ph-no-capture
            >
              {REPORT_THEMES.map((theme) => (
                <option key={theme} value={theme}>
                  {theme === "auto"
                    ? "Auto (follow browser)"
                    : theme === "light"
                      ? "Light"
                      : "Dark"}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
            <label htmlFor="benchmark-input" className="font-medium text-ink">
              Benchmark runs (JSON or CSV)
            </label>
            <span className="font-mono text-[11px] tabular-nums">
              {benchmarkText.length.toLocaleString("en-US")} chars
            </span>
          </div>
          <textarea
            id="benchmark-input"
            value={benchmarkText}
            onChange={(event) => {
              setBenchmarkText(event.target.value);
              setError(null);
            }}
            spellCheck={false}
            rows={8}
            placeholder={
              '{"runs":[{"name":"api p95","unit":"ms","baseline":118.4,"head":131.2,"higherIsBetter":false}]}\n\nor CSV:\nname,baseline,head,unit,higherIsBetter\napi p95,118.4,131.2,ms,false'
            }
            className="ph-no-capture min-h-[150px] w-full min-w-0 resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[12px] leading-5 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            data-ph-no-capture
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
            <label htmlFor="diff-input" className="font-medium text-ink">
              Unified diff (git diff or diff -u)
            </label>
            <span className="font-mono text-[11px] tabular-nums">
              {diffText.length.toLocaleString("en-US")} chars
            </span>
          </div>
          <textarea
            id="diff-input"
            value={diffText}
            onChange={(event) => {
              setDiffText(event.target.value);
              setError(null);
            }}
            spellCheck={false}
            rows={10}
            placeholder={
              "diff --git a/src/api.ts b/src/api.ts\n--- a/src/api.ts\n+++ b/src/api.ts\n@@ -1,3 +1,3 @@\n-old line\n+new line"
            }
            className="ph-no-capture min-h-[190px] w-full min-w-0 resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[12px] leading-5 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            data-ph-no-capture
          />
        </div>

        <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-ink-muted">
          <Info size={12} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />
          <span className="min-w-0">
            Limits: 300 runs, 150 files, 6,000 diff lines. The report has inline CSS and a static
            script only, and every metric, path, and diff line is HTML-escaped.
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
            <span className="mt-0.5 block leading-relaxed text-ink-muted">{summary.detail}</span>
          </span>
        </output>

        {result?.ok && result.warnings.length > 0 && (
          <ul className="space-y-1 rounded-md border border-border-default bg-surface p-2.5 text-[11px] leading-relaxed text-ink-muted">
            {result.warnings.map((warning) => (
              <li key={warning} className="flex gap-1.5">
                <Info size={12} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />
                <span className="min-w-0">{warning}</span>
              </li>
            ))}
          </ul>
        )}

        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tool-output" className="font-medium text-ink">
            Self-contained HTML report
          </label>
          <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
            {result?.ok && <span>{fileName}</span>}
            <button
              type="button"
              disabled={!outputText}
              onClick={handleDownload}
              className="inline-flex items-center gap-1 rounded border border-border-default bg-surface px-2 py-0.5 font-sans text-[11px] font-medium text-ink transition-colors hover:border-accent disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Download size={12} strokeWidth={1.75} />
              Save .html
            </button>
          </div>
        </div>

        <textarea
          id="tool-output"
          readOnly
          value={outputText}
          spellCheck={false}
          placeholder="The self-contained HTML report appears here..."
          className="ph-no-capture min-h-[240px] w-full min-w-0 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[11px] leading-5 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          data-ph-no-capture
        />

        <div
          className="ph-no-capture rounded-md border border-border-default bg-surface p-3"
          data-ph-no-capture
        >
          <p className="text-xs font-medium text-ink">Publish with the gh CLI</p>
          <pre className="mt-1.5 overflow-x-auto whitespace-pre-wrap break-all rounded bg-subtle p-2.5 font-mono text-[11px] leading-5 text-ink">
            {result?.ok
              ? result.cliSnippet
              : "gh extension install github/gh-pr-artifact\ngh pr-artifact publish <pr> --repo OWNER/REPO report.html"}
          </pre>
        </div>

        <div
          className="ph-no-capture rounded-md border border-border-default bg-surface p-3"
          data-ph-no-capture
        >
          <p className="text-xs font-medium text-ink">Publish with the REST API</p>
          <pre className="mt-1.5 overflow-x-auto whitespace-pre-wrap break-all rounded bg-subtle p-2.5 font-mono text-[11px] leading-5 text-ink">
            {result?.ok
              ? result.restSnippet
              : 'PUT /repos/{owner}/{repo}/pulls/{pull_number}/artifacts/{identifier}\n{ "type": "embedded_html", "body": "..." }'}
          </pre>
        </div>

        <p className="text-[11px] leading-relaxed text-ink-muted">
          Save the file with the same name used in the command before you publish. The{" "}
          <code className="font-mono text-[11px]">.html</code> extension makes GitHub store the
          artifact as <code className="font-mono text-[11px]">embedded_html</code>, and publishing
          the same name again updates the existing artifact.
        </p>
      </div>
    </ToolWorkspace>
  );
}
