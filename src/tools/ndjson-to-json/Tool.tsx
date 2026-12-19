import { AlertTriangle, Download, Upload } from "lucide-react";
import { type ChangeEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { trackToolAction, trackToolExported } from "@/lib/analytics";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  convertNdjsonToJson,
  DEFAULT_OPTIONS,
  type NdjsonIssue,
  type NdjsonOptions,
  type NdjsonResult,
  type NdjsonStats,
  SAMPLE_INPUT,
} from "./logic";
import { meta } from "./meta";
import type { NdjsonWorkerResponse } from "./worker";

const WORKER_THRESHOLD_BYTES = 100_000;
const SHARE_HASH_LIMIT = 16_000;
const VISIBLE_ISSUES = 5;

interface SharedState {
  input?: string;
  options?: Partial<NdjsonOptions>;
}

const checkClass =
  "inline-flex items-center gap-1.5 rounded border border-border-default bg-surface px-2 py-1 text-[11px] text-ink select-none cursor-pointer hover:border-accent";

function formatNumber(value: number): string {
  return value.toLocaleString("en-US");
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function Tool() {
  const [input, setInput] = useState("");
  const [options, setOptions] = useState<NdjsonOptions>(DEFAULT_OPTIONS);
  const [output, setOutput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [stats, setStats] = useState<NdjsonStats | null>(null);
  const [issues, setIssues] = useState<NdjsonIssue[]>([]);
  const [isWorking, setIsWorking] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const workerRef = useRef<Worker | null>(null);
  const requestIdRef = useRef(0);

  const applyResult = useCallback((result: NdjsonResult) => {
    setStats(result.stats);
    setIssues(result.issues);
    if (result.ok) {
      setOutput(result.json);
      setError(null);
    } else {
      setOutput("");
      setError(result.error);
    }
  }, []);

  const execute = useCallback(
    (raw: string, nextOptions: NdjsonOptions) => {
      if (raw.length > WORKER_THRESHOLD_BYTES && typeof Worker !== "undefined") {
        setIsWorking(true);
        const requestId = ++requestIdRef.current;
        if (!workerRef.current) {
          workerRef.current = new Worker(new URL("./worker.ts", import.meta.url), {
            type: "module",
          });
        }
        workerRef.current.onmessage = (event: MessageEvent<NdjsonWorkerResponse>) => {
          if (event.data.id !== requestIdRef.current) return;
          setIsWorking(false);
          applyResult(event.data.result);
        };
        workerRef.current.onerror = () => {
          setIsWorking(false);
          applyResult(convertNdjsonToJson(raw, nextOptions));
        };
        workerRef.current.postMessage({ id: requestId, raw, options: nextOptions });
        return;
      }

      requestIdRef.current += 1;
      setIsWorking(false);
      applyResult(convertNdjsonToJson(raw, nextOptions));
    },
    [applyResult],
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

  const resetResult = useCallback(() => {
    requestIdRef.current += 1;
    setOutput("");
    setStats(null);
    setIssues([]);
    setError(null);
    setIsWorking(false);
  }, []);

  const updateOption = <Key extends keyof NdjsonOptions>(key: Key, value: NdjsonOptions[Key]) => {
    const next = { ...options, [key]: value };
    setOptions(next);
    if (stats || error) execute(input, next);
  };

  const handleFileUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setInput(text);
    execute(text, options);
    trackToolAction(meta.slug, "upload");
    event.target.value = "";
  };

  const handleDownload = () => {
    if (!output) return;
    const blob = new Blob([output], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "ndjson-to-json.json";
    link.click();
    URL.revokeObjectURL(url);
    trackToolExported(meta.slug, "download", "json");
  };

  const inputBytes = useMemo(() => (input ? new TextEncoder().encode(input).length : 0), [input]);

  const precisionWarning =
    stats && !options.preserveUnsafeIntegers && stats.unsafeIntegerCount > 0
      ? `${formatNumber(stats.unsafeIntegerCount)} integer${stats.unsafeIntegerCount === 1 ? "" : "s"} exceed Number.MAX_SAFE_INTEGER. JavaScript may round ${stats.unsafeIntegerCount === 1 ? "it" : "them"} in this output; enable Keep unsafe integers exact to emit exact decimal strings.`
      : null;

  const visibleIssues = issues.slice(0, VISIBLE_ISSUES);
  const remainingIssues = stats ? Math.max(0, stats.invalidLineCount - visibleIssues.length) : 0;

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel={isWorking ? "Converting…" : "Convert to Array"}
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
        input.length <= SHARE_HASH_LIMIT
          ? async () => encodeStateToHash({ input, options })
          : undefined
      }
    >
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex min-h-6 items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="ndjson-input" className="font-medium text-ink">
            NDJSON / JSON Lines input
          </label>
          <span className="font-mono tabular-nums">{formatBytes(inputBytes)}</span>
        </div>

        <div
          className="ph-no-capture rounded-md border border-border-default bg-canvas p-3"
          data-ph-no-capture
        >
          <fieldset
            aria-label="Conversion options"
            className="m-0 flex flex-wrap gap-x-3 gap-y-1.5 border-0 p-0"
          >
            <label className={checkClass} title="Indent the JSON array with two spaces.">
              <input
                type="checkbox"
                checked={options.pretty}
                onChange={(event) => updateOption("pretty", event.target.checked)}
                className="accent-accent"
              />
              Pretty-print
            </label>
            <label
              className={checkClass}
              title="Convert valid records and list the lines that were skipped."
            >
              <input
                type="checkbox"
                checked={options.skipInvalidLines}
                onChange={(event) => updateOption("skipInvalidLines", event.target.checked)}
                className="accent-accent"
              />
              Skip invalid lines
            </label>
            <label
              className={checkClass}
              title="Strip data: prefixes and ignore event:, id:, retry:, and comment lines from Server-Sent Events streams."
            >
              <input
                type="checkbox"
                checked={options.parseSseData}
                onChange={(event) => updateOption("parseSseData", event.target.checked)}
                className="accent-accent"
              />
              SSE data: lines
            </label>
            <label
              className={checkClass}
              title="Unsafe integers are emitted as exact decimal strings so 19-digit IDs and nanosecond timestamps do not round."
            >
              <input
                type="checkbox"
                checked={options.preserveUnsafeIntegers}
                onChange={(event) => updateOption("preserveUnsafeIntegers", event.target.checked)}
                className="accent-accent"
              />
              Keep unsafe integers exact
            </label>
            <label
              className={checkClass}
              title="Sort object keys recursively for byte-stable output."
            >
              <input
                type="checkbox"
                checked={options.sortKeys}
                onChange={(event) => updateOption("sortKeys", event.target.checked)}
                className="accent-accent"
              />
              Sort keys
            </label>
          </fieldset>

          <div className="mt-3 flex items-center justify-between gap-2 border-t border-border-default pt-2 text-[11px] text-ink-muted">
            <span>
              One JSON value per line. BOM, CRLF, blank lines, and a missing final newline work.
            </span>
            <input
              ref={fileInputRef}
              type="file"
              accept=".ndjson,.jsonl,.json,.txt,application/x-ndjson,application/json,text/plain"
              onChange={handleFileUpload}
              className="hidden ph-no-capture"
              data-ph-no-capture
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex shrink-0 items-center gap-1 rounded border border-border-default bg-surface px-2 py-0.5 font-sans text-[11px] font-medium text-ink transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Upload size={12} strokeWidth={1.75} />
              Open .ndjson
            </button>
          </div>
        </div>

        <textarea
          id="ndjson-input"
          value={input}
          onChange={(event) => {
            setInput(event.target.value);
            resetResult();
          }}
          spellCheck={false}
          placeholder={
            '{"ts":"2026-12-12T09:14:03Z","level":"info","status":200}\n{"ts":"2026-12-12T09:14:04Z","level":"warn","status":304}'
          }
          className="ph-no-capture min-h-[300px] w-full resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[13px] leading-6 text-ink outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[380px]"
          data-ph-no-capture
        />
      </div>

      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tool-output" className="font-medium text-ink">
            JSON array output
          </label>
          <div className="flex items-center gap-2 font-mono tabular-nums">
            {stats && (
              <span className="hidden sm:inline">
                {formatNumber(stats.recordCount)} records · {formatNumber(stats.invalidLineCount)}{" "}
                skipped · {formatBytes(stats.outputBytes)}
              </span>
            )}
            <button
              type="button"
              disabled={!output}
              onClick={handleDownload}
              className="inline-flex items-center gap-1 rounded border border-border-default bg-surface px-2 py-0.5 font-sans text-[11px] font-medium text-ink transition-colors hover:border-accent disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Download size={12} strokeWidth={1.75} />
              Save .json
            </button>
          </div>
        </div>

        {precisionWarning && (
          <output className="flex items-start gap-2 rounded-md border border-border-default bg-subtle px-3 py-2 text-xs leading-relaxed text-ink-muted">
            <AlertTriangle size={14} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />
            <span>{precisionWarning}</span>
          </output>
        )}

        {visibleIssues.length > 0 && (
          <div
            className="ph-no-capture rounded-md border border-border-default bg-subtle px-3 py-2"
            data-ph-no-capture
          >
            <div className="flex items-center justify-between gap-2 text-[11px] text-ink-muted">
              <span className="inline-flex items-center gap-1.5 font-medium text-ink">
                <AlertTriangle size={13} strokeWidth={1.75} className="text-danger" />
                Line diagnostics
              </span>
              <span className="font-mono tabular-nums">
                {formatNumber(stats?.invalidLineCount ?? visibleIssues.length)} invalid
              </span>
            </div>
            <ol className="mt-1.5 space-y-1.5">
              {visibleIssues.map((issue) => (
                <li key={issue.line} className="font-mono text-[11px] leading-5">
                  <span className="font-semibold text-danger">
                    L{issue.line}
                    {issue.column ? `:${issue.column}` : ""}
                  </span>{" "}
                  <span className="text-ink">{issue.message}</span>
                  {issue.snippet && (
                    <span className="mt-0.5 block truncate text-ink-muted">{issue.snippet}</span>
                  )}
                </li>
              ))}
            </ol>
            {remainingIssues > 0 && (
              <p className="mt-1.5 font-mono text-[11px] text-ink-muted">
                + {formatNumber(remainingIssues)} more invalid{" "}
                {remainingIssues === 1 ? "line" : "lines"}
              </p>
            )}
          </div>
        )}

        <textarea
          id="tool-output"
          readOnly
          value={output}
          spellCheck={false}
          placeholder="The JSON array appears here with one record per input line."
          className="ph-no-capture min-h-[340px] w-full flex-1 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[13px] leading-6 text-ink outline-none placeholder:text-ink-muted sm:min-h-[420px]"
          data-ph-no-capture
        />
      </div>
    </ToolWorkspace>
  );
}
