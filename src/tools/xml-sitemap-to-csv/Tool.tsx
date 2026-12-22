import {
  AlertTriangle,
  CheckCircle2,
  Circle,
  Download,
  FileText,
  Info,
  Settings2,
  Upload,
} from "lucide-react";
import { type ChangeEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  DEFAULT_OPTIONS,
  MAX_INPUT_BYTES,
  parseSitemapToCsv,
  SAMPLE_INPUT,
  type SitemapOptions,
  type SitemapResult,
} from "./logic";
import { meta } from "./meta";
import type { SitemapWorkerResponse } from "./worker";

const WORKER_THRESHOLD_BYTES = 200_000;
const MAX_SINGLE_FILE_BYTES = 25 * 1024 * 1024;
const MAX_TOTAL_FILE_BYTES = 25 * 1024 * 1024;
const SHARE_HASH_LIMIT = 16_000;
const PREVIEW_CHAR_LIMIT = 300_000;

interface SharedState {
  input?: string;
  options?: Partial<SitemapOptions>;
}

const fieldClass =
  "h-8 w-full rounded-md border border-border-default bg-surface px-2 font-mono text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50";
const labelClass = "flex flex-col gap-1 text-[11px] font-medium text-ink-muted";
const checkClass =
  "inline-flex items-center gap-1.5 rounded border border-border-default bg-surface px-2 py-1 text-[11px] text-ink select-none cursor-pointer hover:border-accent";
const badgeClass =
  "rounded border border-border-default bg-surface px-2 py-0.5 font-mono text-[11px] tabular-nums text-ink-muted";

function formatNumber(value: number): string {
  return value.toLocaleString("en-US");
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function markerName(name: string): string {
  const cleaned = name
    .replace(/--+/g, "-")
    .replace(/[\r\n<>]/g, " ")
    .trim()
    .slice(0, 120);
  return cleaned || "sitemap.xml";
}

function basenameOfLoc(value: string): string {
  try {
    const url = new URL(value);
    const path = url.pathname;
    return decodeURIComponent(path.slice(path.lastIndexOf("/") + 1) || url.hostname);
  } catch {
    return value.split(/[\\/]/).pop() || value;
  }
}

export default function Tool() {
  const [input, setInput] = useState("");
  const [options, setOptions] = useState<SitemapOptions>(DEFAULT_OPTIONS);
  const [output, setOutput] = useState("");
  const [result, setResult] = useState<SitemapResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isWorking, setIsWorking] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const workerRef = useRef<Worker | null>(null);
  const requestIdRef = useRef(0);

  const stats = result?.stats ?? null;
  const issues = result?.issues ?? [];
  const childSitemaps = result?.childSitemaps ?? [];
  const sections = result?.sections ?? [];

  const keyedChildSitemaps = useMemo(() => {
    const seen = new Map<string, number>();
    return childSitemaps.map((child) => {
      const occurrence = (seen.get(child.loc) ?? 0) + 1;
      seen.set(child.loc, occurrence);
      return { child, key: `${child.loc}#${occurrence}` };
    });
  }, [childSitemaps]);

  const keyedIssues = useMemo(() => {
    const seen = new Map<string, number>();
    return issues.slice(0, 5).map((issue) => {
      const base = `${issue.line ?? ""}:${issue.column ?? ""}:${issue.source ?? ""}:${issue.message}`;
      const occurrence = (seen.get(base) ?? 0) + 1;
      seen.set(base, occurrence);
      return { issue, key: `${base}#${occurrence}` };
    });
  }, [issues]);

  const applyResult = useCallback((next: SitemapResult) => {
    setResult(next);
    setOutput(next.ok ? next.csv : "");
    setError(next.ok ? null : next.error);
  }, []);

  const resetResult = useCallback(() => {
    requestIdRef.current += 1;
    setResult(null);
    setOutput("");
    setError(null);
    setIsWorking(false);
  }, []);

  const execute = useCallback(
    (raw: string, nextOptions: SitemapOptions) => {
      if (!raw.trim()) {
        resetResult();
        setError("Paste an XML sitemap, open a .xml file, or click Load Example to start.");
        return;
      }

      if (raw.length > WORKER_THRESHOLD_BYTES && typeof Worker !== "undefined") {
        const requestId = ++requestIdRef.current;
        try {
          if (!workerRef.current) {
            workerRef.current = new Worker(new URL("./worker.ts", import.meta.url), {
              type: "module",
            });
          }
          const worker = workerRef.current;
          setIsWorking(true);
          worker.onmessage = (event: MessageEvent<SitemapWorkerResponse>) => {
            if (event.data.id !== requestIdRef.current) return;
            setIsWorking(false);
            applyResult(event.data.result);
          };
          worker.onerror = () => {
            if (requestId !== requestIdRef.current) return;
            setIsWorking(false);
            worker.terminate();
            if (workerRef.current === worker) workerRef.current = null;
            applyResult(parseSitemapToCsv(raw, nextOptions));
          };
          worker.postMessage({ id: requestId, raw, options: nextOptions });
          return;
        } catch {
          workerRef.current?.terminate();
          workerRef.current = null;
        }
      }

      requestIdRef.current += 1;
      setIsWorking(false);
      applyResult(parseSitemapToCsv(raw, nextOptions));
    },
    [applyResult, resetResult],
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
      setInput(chained);
      execute(chained, DEFAULT_OPTIONS);
      return;
    }

    decodeStateFromHash<SharedState>().then((restored) => {
      if (!restored) return;
      const nextOptions = { ...DEFAULT_OPTIONS, ...restored.options };
      setOptions(nextOptions);
      if (restored.input) {
        setInput(restored.input);
        execute(restored.input, nextOptions);
      }
    });
  }, [execute]);

  const updateOption = <Key extends keyof SitemapOptions>(key: Key, value: SitemapOptions[Key]) => {
    const next = { ...options, [key]: value };
    setOptions(next);
    if (input.trim()) execute(input, next);
  };

  const handleFileUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    if (files.length === 0) return;

    try {
      const selectedBytes = files.reduce((total, file) => total + file.size, 0);
      if (selectedBytes > MAX_TOTAL_FILE_BYTES) {
        resetResult();
        setError(
          `Those files total ${formatBytes(selectedBytes)}. Open at most ${formatBytes(MAX_TOTAL_FILE_BYTES)} per batch, or split the sitemap set.`,
        );
        return;
      }

      const chunks: string[] = [];
      for (const file of files) {
        if (file.size > MAX_SINGLE_FILE_BYTES) {
          throw new Error(
            `${file.name} is ${formatBytes(file.size)}; the per-file limit is ${formatBytes(MAX_SINGLE_FILE_BYTES)}.`,
          );
        }
        const text = await file.text();
        if (text.includes("\u0000")) {
          throw new Error(
            `${file.name} looks like a compressed or binary file. Unzip .xml.gz files and open the .xml file.`,
          );
        }
        chunks.push(`<!-- sitemap-file: ${markerName(file.name)} -->\n${text}`);
      }

      const combined = [input.trim(), ...chunks].filter(Boolean).join("\n\n");
      if (new TextEncoder().encode(combined).length > MAX_INPUT_BYTES) {
        resetResult();
        setError(
          `The combined input is larger than ${formatBytes(MAX_INPUT_BYTES)}. Convert the index and child sitemaps in smaller batches.`,
        );
        return;
      }

      setInput(combined);
      execute(combined, options);
    } catch (caught) {
      resetResult();
      setError(caught instanceof Error ? caught.message : "Could not read those files.");
    } finally {
      event.target.value = "";
    }
  };

  const handleDownload = () => {
    if (!output) return;
    const blob = new Blob([output], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "sitemap-urls.csv";
    link.click();
    URL.revokeObjectURL(url);
  };

  const inputBytes = useMemo(
    () => (input.length > 0 ? new TextEncoder().encode(input).length : 0),
    [input],
  );

  const inputLines = useMemo(() => {
    if (!input) return 0;
    let count = 1;
    for (let index = 0; index < input.length; index += 1) {
      if (input.charCodeAt(index) === 10) count += 1;
    }
    return count;
  }, [input]);

  const preview = useMemo(
    () =>
      output.length > PREVIEW_CHAR_LIMIT
        ? `${output.slice(0, PREVIEW_CHAR_LIMIT)}\n\n… preview truncated; copy or download for the full CSV …`
        : output,
    [output],
  );

  const topSections = sections.slice(0, 4);
  const loadedChildren = stats?.loadedChildSitemapCount ?? 0;

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel={isWorking ? "Parsing…" : "Extract URLs to CSV"}
      outputText={output}
      error={error}
      chainTargets={meta.chainTargets}
      onRun={() => execute(input, options)}
      onLoadExample={() => {
        setInput(SAMPLE_INPUT);
        execute(SAMPLE_INPUT, options);
      }}
      onClear={() => {
        setInput("");
        setOptions(DEFAULT_OPTIONS);
        resetResult();
      }}
      onShareState={
        input.length > 0 && input.length <= SHARE_HASH_LIMIT
          ? async () => encodeStateToHash({ input, options })
          : undefined
      }
    >
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="sitemap-input" className="font-medium text-ink">
            Sitemap XML input
          </label>
          <span className="font-mono tabular-nums">
            {formatNumber(inputLines)} lines · {formatBytes(inputBytes)}
          </span>
        </div>

        <div
          className="ph-no-capture rounded-md border border-border-default bg-canvas p-3"
          data-ph-no-capture
        >
          <div className="mb-2 flex items-center gap-1.5 text-[11px] font-medium text-ink-muted">
            <Settings2 size={14} strokeWidth={1.75} />
            CSV columns &amp; cleanup
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className={labelClass}>
              Row order
              <select
                value={options.sort}
                onChange={(event) =>
                  updateOption("sort", event.target.value as SitemapOptions["sort"])
                }
                className={fieldClass}
              >
                <option value="document">Sitemap order</option>
                <option value="url">URL A–Z</option>
              </select>
            </label>
            <span className="self-end pb-1 text-[11px] leading-relaxed text-ink-muted">
              Column choices apply to the CSV and the copy button.
            </span>
          </div>

          <div className="mt-2.5 flex flex-wrap gap-1.5">
            <label className={checkClass}>
              <input
                type="checkbox"
                checked={options.includeLastmod}
                onChange={(event) => updateOption("includeLastmod", event.target.checked)}
                className="accent-accent"
              />
              Lastmod + status
            </label>
            <label className={checkClass}>
              <input
                type="checkbox"
                checked={options.includeAuditColumns}
                onChange={(event) => updateOption("includeAuditColumns", event.target.checked)}
                className="accent-accent"
              />
              Section + depth
            </label>
            <label className={checkClass}>
              <input
                type="checkbox"
                checked={options.includeChangefreq}
                onChange={(event) => updateOption("includeChangefreq", event.target.checked)}
                className="accent-accent"
              />
              Changefreq
            </label>
            <label className={checkClass}>
              <input
                type="checkbox"
                checked={options.includePriority}
                onChange={(event) => updateOption("includePriority", event.target.checked)}
                className="accent-accent"
              />
              Priority
            </label>
            <label className={checkClass}>
              <input
                type="checkbox"
                checked={options.includeSource}
                onChange={(event) => updateOption("includeSource", event.target.checked)}
                className="accent-accent"
              />
              Sitemap source
            </label>
            <label className={checkClass}>
              <input
                type="checkbox"
                checked={options.includeBom}
                onChange={(event) => updateOption("includeBom", event.target.checked)}
                className="accent-accent"
              />
              UTF-8 BOM for Excel
            </label>
          </div>

          <div className="mt-2 flex flex-wrap gap-1.5 border-t border-border-default pt-2">
            <label className={checkClass}>
              <input
                type="checkbox"
                checked={options.dedupe}
                onChange={(event) => updateOption("dedupe", event.target.checked)}
                className="accent-accent"
              />
              Deduplicate URLs
            </label>
            <label className={checkClass}>
              <input
                type="checkbox"
                checked={options.stripFragments}
                onChange={(event) => updateOption("stripFragments", event.target.checked)}
                className="accent-accent"
              />
              Drop #fragments
            </label>
            <label className={checkClass}>
              <input
                type="checkbox"
                checked={options.dropTrackingParams}
                onChange={(event) => updateOption("dropTrackingParams", event.target.checked)}
                className="accent-accent"
              />
              Drop tracking parameters
            </label>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border-default pt-2 text-[11px] text-ink-muted">
            <span>Add a sitemap index and its child files together to merge nested sitemaps.</span>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".xml,text/xml,application/xml"
              onChange={handleFileUpload}
              aria-label="Open sitemap XML files"
              className="hidden ph-no-capture"
              data-ph-no-capture
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex shrink-0 items-center gap-1 rounded border border-border-default bg-surface px-2 py-0.5 font-sans text-[11px] font-medium text-ink transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Upload size={14} strokeWidth={1.75} />
              Open .xml files
            </button>
          </div>
        </div>

        <textarea
          id="sitemap-input"
          value={input}
          onChange={(event) => {
            setInput(event.target.value);
            resetResult();
          }}
          spellCheck={false}
          placeholder={
            '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>https://example.com/page/</loc></url>\n</urlset>'
          }
          className="ph-no-capture min-h-[280px] w-full resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[13px] leading-6 text-ink outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[340px]"
          data-ph-no-capture
        />

        <p className="text-[11px] leading-relaxed text-ink-muted">
          Each opened file is labelled with a small sitemap-file comment so the CSV keeps the source
          file name. Paste a sitemap index and its child sitemaps to audit a nested set in one pass.
        </p>
      </div>

      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tool-output" className="font-medium text-ink">
            CSV URL inventory
          </label>
          <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
            {stats && (
              <span>
                {formatNumber(stats.rowCount)} URLs · {formatNumber(stats.sourceCount)} sitemaps
                {stats.duplicateCount > 0 ? ` · ${formatNumber(stats.duplicateCount)} dupes` : ""}
              </span>
            )}
            <button
              type="button"
              disabled={!output}
              onClick={handleDownload}
              className="inline-flex items-center gap-1 rounded border border-border-default bg-surface px-2 py-0.5 font-sans text-[11px] font-medium text-ink transition-colors hover:border-accent disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Download size={14} strokeWidth={1.75} />
              Save .csv
            </button>
          </div>
        </div>

        {stats && (
          <div className="flex flex-wrap gap-1.5" aria-live="polite">
            <span className={badgeClass}>{formatNumber(stats.sectionCount)} sections</span>
            <span className={badgeClass}>{formatNumber(stats.missingLastmodCount)} no lastmod</span>
            {stats.invalidLastmodCount > 0 && (
              <span className={badgeClass}>
                {formatNumber(stats.invalidLastmodCount)} bad dates
              </span>
            )}
            {stats.futureLastmodCount > 0 && (
              <span className={badgeClass}>{formatNumber(stats.futureLastmodCount)} future</span>
            )}
            {stats.invalidUrlCount > 0 && (
              <span className={badgeClass}>{formatNumber(stats.invalidUrlCount)} bad URLs</span>
            )}
          </div>
        )}

        {topSections.length > 0 && (
          <p className="text-[11px] leading-relaxed text-ink-muted">
            Top sections:{" "}
            {topSections.map((entry, index) => (
              <span key={entry.section}>
                {index > 0 ? " · " : ""}
                <span className="font-mono text-ink">{entry.section}</span>{" "}
                <span className="font-mono tabular-nums">{formatNumber(entry.count)}</span>
              </span>
            ))}
          </p>
        )}

        {childSitemaps.length > 0 && (
          <div
            className="ph-no-capture rounded-md border border-border-default bg-canvas p-3"
            data-ph-no-capture
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-medium text-ink">
              <span className="inline-flex items-center gap-1.5">
                <FileText size={14} strokeWidth={1.75} />
                Sitemap index
              </span>
              <span className="font-mono tabular-nums text-ink-muted">
                {formatNumber(loadedChildren)}/{formatNumber(childSitemaps.length)} loaded
              </span>
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-ink-muted">
              {loadedChildren === childSitemaps.length
                ? "Every child sitemap in this index is loaded in the current batch."
                : "Open the missing child .xml files together with the index to merge their page URLs."}
            </p>
            <ul className="mt-2 max-h-40 space-y-1 overflow-auto pr-1">
              {keyedChildSitemaps.map(({ child, key }) => (
                <li key={key} className="flex min-w-0 items-start gap-2">
                  {child.loaded ? (
                    <CheckCircle2
                      size={14}
                      strokeWidth={1.75}
                      className="mt-0.5 shrink-0 text-accent"
                    />
                  ) : (
                    <Circle
                      size={14}
                      strokeWidth={1.75}
                      className="mt-0.5 shrink-0 text-ink-muted"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <a
                      href={child.loc}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block break-all font-mono text-[11px] text-ink underline decoration-border-default underline-offset-2 hover:text-accent"
                    >
                      {basenameOfLoc(child.loc)}
                    </a>
                    <div className="font-mono text-[11px] tabular-nums text-ink-muted">
                      {child.loaded ? `${formatNumber(child.loadedUrls)} URLs` : "not loaded"}
                      {child.lastmod ? ` · lastmod ${child.lastmod}` : ""}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}

        {issues.length > 0 && (
          <div
            className="ph-no-capture rounded-md border border-border-default bg-canvas p-3"
            data-ph-no-capture
          >
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-ink">
              <AlertTriangle size={14} strokeWidth={1.75} className="text-danger" />
              Issues to review
            </div>
            <ul className="mt-1 max-h-32 space-y-1 overflow-auto text-[11px] leading-relaxed text-ink-muted">
              {keyedIssues.map(({ issue, key }) => (
                <li key={key} className="break-words">
                  {issue.line ? <span className="font-mono">Line {issue.line}: </span> : null}
                  {issue.message}
                </li>
              ))}
            </ul>
            {stats && stats.issueCount > 5 && (
              <p className="mt-1 text-[11px] text-ink-muted">
                +{formatNumber(stats.issueCount - 5)} more in the parser summary.
              </p>
            )}
          </div>
        )}

        {result?.ok && stats?.rowCount === 0 && (
          <div className="rounded-md border border-border-default bg-subtle p-3 text-[11px] leading-relaxed text-ink-muted">
            <div className="flex items-center gap-1.5 font-medium text-ink">
              <Info size={14} strokeWidth={1.75} />
              No page URLs in this pass
            </div>
            <p className="mt-1">
              {childSitemaps.length > 0
                ? "This is a sitemap index. Open the child .xml files listed above, together with the index, to merge their page URLs."
                : "The input contains a urlset but no usable url entries. Check the Issues list for missing or invalid loc values."}
            </p>
          </div>
        )}

        {output.length > PREVIEW_CHAR_LIMIT && (
          <p className="text-[11px] text-ink-muted">
            Preview truncated. Copy and Save include all {formatNumber(stats?.rowCount ?? 0)} rows.
          </p>
        )}

        <textarea
          id="tool-output"
          readOnly
          value={preview}
          spellCheck={false}
          placeholder="The CSV appears here. Load Example to see a nested sitemap index and its child sitemaps merge into one URL inventory."
          className="ph-no-capture min-h-[340px] w-full flex-1 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[13px] leading-6 text-ink outline-none placeholder:text-ink-muted sm:min-h-[420px]"
          data-ph-no-capture
        />
      </div>
    </ToolWorkspace>
  );
}
