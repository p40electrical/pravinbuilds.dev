import { Download, Settings2, Upload } from "lucide-react";
import { type ChangeEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { trackToolAction, trackToolExported } from "@/lib/analytics";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  type ArrayStrategy,
  type CsvDelimiter,
  DEFAULT_OPTIONS,
  type FlattenOptions,
  type FlattenResult,
  type FlattenStats,
  flattenJsonToCsv,
  SAMPLE_INPUT,
} from "./logic";
import { meta } from "./meta";
import type { NestedJsonWorkerResponse } from "./worker";

const WORKER_THRESHOLD_BYTES = 200_000;
const MAX_INPUT_FILE_BYTES = 25 * 1024 * 1024;
const SHARE_HASH_LIMIT = 16_000;
const PREVIEW_CHAR_LIMIT = 250_000;

interface SharedState {
  input?: string;
  options?: Partial<FlattenOptions>;
}

const fieldClass =
  "h-8 w-full rounded-md border border-border-default bg-surface px-2 font-mono text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50";
const labelClass = "flex flex-col gap-1 text-[11px] font-medium text-ink-muted";
const checkClass =
  "inline-flex items-center gap-1.5 rounded border border-border-default bg-surface px-2 py-1 text-[11px] text-ink select-none cursor-pointer hover:border-accent";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function Tool() {
  const [input, setInput] = useState("");
  const [options, setOptions] = useState<FlattenOptions>(DEFAULT_OPTIONS);
  const [output, setOutput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [stats, setStats] = useState<FlattenStats | null>(null);
  const [hasRun, setHasRun] = useState(false);
  const [isWorking, setIsWorking] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const workerRef = useRef<Worker | null>(null);
  const requestIdRef = useRef(0);

  const applyResult = useCallback((result: FlattenResult) => {
    if (result.ok) {
      setOutput(result.csv);
      setStats(result.stats);
      setError(null);
    } else {
      setOutput("");
      setStats(null);
      setError(result.error);
    }
    setHasRun(true);
  }, []);

  const execute = useCallback(
    (raw: string, nextOptions: FlattenOptions) => {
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
          worker.onmessage = (event: MessageEvent<NestedJsonWorkerResponse>) => {
            if (event.data.id !== requestIdRef.current) return;
            setIsWorking(false);
            applyResult(event.data.result);
          };
          worker.onerror = () => {
            if (requestId !== requestIdRef.current) return;
            setIsWorking(false);
            worker.terminate();
            if (workerRef.current === worker) workerRef.current = null;
            applyResult(flattenJsonToCsv(raw, nextOptions));
          };
          worker.postMessage({ id: requestId, raw, options: nextOptions });
          return;
        } catch {
          workerRef.current?.terminate();
          workerRef.current = null;
        }
      }

      setIsWorking(false);
      applyResult(flattenJsonToCsv(raw, nextOptions));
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
    setError(null);
    setHasRun(false);
    setIsWorking(false);
  }, []);

  const updateOption = <Key extends keyof FlattenOptions>(key: Key, value: FlattenOptions[Key]) => {
    const next = { ...options, [key]: value };
    setOptions(next);
    if (hasRun) execute(input, next);
  };

  const handleFileUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      if (file.size > MAX_INPUT_FILE_BYTES) {
        resetResult();
        setError(
          "That file is larger than 25 MB. Split the export or paste only the records you need.",
        );
        return;
      }
      const text = await file.text();
      setInput(text);
      execute(text, options);
      trackToolAction(meta.slug, "upload");
    } catch {
      resetResult();
      setError("Could not read that file. Choose a UTF-8 JSON or NDJSON file and try again.");
    } finally {
      event.target.value = "";
    }
  };

  const handleDownload = () => {
    if (!output) return;
    const isTsv = options.delimiter === "\t";
    const blob = new Blob([output], {
      type: isTsv ? "text/tab-separated-values;charset=utf-8" : "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    const ext = isTsv ? "tsv" : "csv";
    link.download = `flattened-export.${ext}`;
    link.click();
    URL.revokeObjectURL(url);
    trackToolExported(meta.slug, "download", ext);
  };

  const inputBytes = useMemo(
    () => (input.length > 0 ? new TextEncoder().encode(input).length : 0),
    [input],
  );

  const preview = useMemo(
    () =>
      output.length > PREVIEW_CHAR_LIMIT
        ? `${output.slice(0, PREVIEW_CHAR_LIMIT)}\n\n… preview truncated; copy or download for the full CSV …`
        : output,
    [output],
  );

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel={isWorking ? "Flattening…" : "Flatten to CSV"}
      outputText={output}
      error={error}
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
          <label htmlFor="json-input" className="font-medium text-ink">
            JSON, NDJSON, or API export
          </label>
          <span className="font-mono tabular-nums">{formatBytes(inputBytes)}</span>
        </div>

        <div
          className="ph-no-capture rounded-md border border-border-default bg-canvas p-3"
          data-ph-no-capture
        >
          <div className="mb-2 flex items-center gap-1.5 text-[11px] font-medium text-ink-muted">
            <Settings2 size={14} strokeWidth={1.75} />
            Flattening options
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className={labelClass}>
              Array handling
              <select
                value={options.arrayStrategy}
                onChange={(event) =>
                  updateOption("arrayStrategy", event.target.value as ArrayStrategy)
                }
                className={fieldClass}
              >
                <option value="explode">Explode object arrays to rows</option>
                <option value="join">Join arrays in one cell</option>
                <option value="json">Keep arrays as JSON</option>
              </select>
            </label>

            <label className={labelClass}>
              CSV delimiter
              <select
                value={options.delimiter}
                onChange={(event) => updateOption("delimiter", event.target.value as CsvDelimiter)}
                className={fieldClass}
              >
                <option value=",">Comma (,)</option>
                <option value=";">Semicolon (;)</option>
                <option value={"\t"}>Tab (TSV)</option>
              </select>
            </label>

            <label className={labelClass}>
              Max nesting depth
              <input
                type="number"
                min={1}
                max={32}
                value={options.maxDepth}
                onChange={(event) => updateOption("maxDepth", Number(event.target.value) || 1)}
                className={fieldClass}
              />
            </label>

            <label className={labelClass}>
              Primitive array join
              <input
                type="text"
                value={options.joinDelimiter}
                onChange={(event) => updateOption("joinDelimiter", event.target.value)}
                disabled={options.arrayStrategy === "json"}
                spellCheck={false}
                placeholder="; "
                className={fieldClass}
              />
            </label>
          </div>

          <div className="mt-2.5 flex flex-wrap gap-1.5">
            <label className={checkClass}>
              <input
                type="checkbox"
                checked={options.includeBom}
                onChange={(event) => updateOption("includeBom", event.target.checked)}
                className="accent-accent"
              />
              UTF-8 BOM for Excel
            </label>
            <label className={checkClass}>
              <input
                type="checkbox"
                checked={options.formulaGuard}
                onChange={(event) => updateOption("formulaGuard", event.target.checked)}
                className="accent-accent"
              />
              Escape formula cells
            </label>
            <label className={checkClass}>
              <input
                type="checkbox"
                checked={options.preserveLeadingZeros}
                onChange={(event) => updateOption("preserveLeadingZeros", event.target.checked)}
                className="accent-accent"
              />
              Keep IDs as text
            </label>
            <label className={checkClass}>
              <input
                type="checkbox"
                checked={options.unwrapRoot}
                onChange={(event) => updateOption("unwrapRoot", event.target.checked)}
                className="accent-accent"
              />
              Auto-unwrap data[] wrapper
            </label>
            <label className={checkClass}>
              <input
                type="checkbox"
                checked={options.sortColumns}
                onChange={(event) => updateOption("sortColumns", event.target.checked)}
                className="accent-accent"
              />
              Sort columns A–Z
            </label>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border-default pt-2 text-[11px] text-ink-muted">
            <span>Object arrays explode; primitive arrays use the join delimiter.</span>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.jsonl,.ndjson,.txt,application/json,text/plain"
              onChange={handleFileUpload}
              className="hidden ph-no-capture"
              data-ph-no-capture
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex shrink-0 items-center gap-1 rounded border border-border-default bg-surface px-2 py-0.5 font-sans text-[11px] font-medium text-ink transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Upload size={14} strokeWidth={1.75} />
              Open .json
            </button>
          </div>
        </div>

        <textarea
          id="json-input"
          value={input}
          onChange={(event) => {
            setInput(event.target.value);
            resetResult();
          }}
          spellCheck={false}
          placeholder='[{"id": 1, "customer": {"email": "ops@example.com"}, "items": [{"sku": "A-1"}]}]'
          className="ph-no-capture min-h-[280px] w-full resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[13px] leading-6 text-ink outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[340px]"
          data-ph-no-capture
        />
      </div>

      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tool-output" className="font-medium text-ink">
            Excel-ready CSV
          </label>
          <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
            {stats && (
              <span>
                {stats.wrapperKey ? `${stats.wrapperKey}[]: ` : ""}
                {stats.recordCount} rec → {stats.rowCount} rows · {stats.columnCount} cols ·{" "}
                {formatBytes(stats.byteLength)}
              </span>
            )}
            <button
              type="button"
              disabled={!output}
              onClick={handleDownload}
              className="inline-flex items-center gap-1 rounded border border-border-default bg-surface px-2 py-0.5 font-sans text-[11px] font-medium text-ink transition-colors hover:border-accent disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Download size={14} strokeWidth={1.75} />
              Save {options.delimiter === "\t" ? ".tsv" : ".csv"}
            </button>
          </div>
        </div>

        {output.length > PREVIEW_CHAR_LIMIT && (
          <p className="text-[11px] text-ink-muted">
            Preview truncated. Copy and Save include all {stats?.rowCount ?? 0} rows.
          </p>
        )}

        <textarea
          id="tool-output"
          readOnly
          value={preview}
          spellCheck={false}
          placeholder="The flattened CSV appears here. Load Example to see line items become rows."
          className="ph-no-capture min-h-[340px] w-full flex-1 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[13px] leading-6 text-ink outline-none placeholder:text-ink-muted sm:min-h-[420px]"
          data-ph-no-capture
        />
      </div>
    </ToolWorkspace>
  );
}
