import { ToolWorkspace } from "@/components/ToolWorkspace";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import { Download, Info, Upload } from "lucide-react";
import { type ChangeEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  type ColumnOrder,
  type CsvDelimiter,
  type CsvStats,
  DEFAULT_OPTIONS,
  type FlattenMode,
  type LineEnding,
  type NestedJsonToCsvOptions,
  type NestedJsonToCsvResult,
  SAMPLE_INPUT,
  convertNestedJsonToCsv,
} from "./logic";
import { meta } from "./meta";
import type { CsvWorkerResponse } from "./worker";

const WORKER_THRESHOLD_BYTES = 120_000;
const SHARE_HASH_LIMIT = 12_000;

interface SharedState {
  input?: string;
  options?: Partial<NestedJsonToCsvOptions>;
}

const selectClass =
  "h-8 w-full rounded-md border border-border-default bg-surface px-2 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const fieldLabelClass = "flex flex-col gap-1 text-[11px] font-medium text-ink-muted";
const checkClass =
  "inline-flex cursor-pointer select-none items-center gap-1.5 rounded border border-border-default bg-surface px-2 py-1 text-[11px] text-ink hover:border-accent";

export default function Tool() {
  const [input, setInput] = useState("");
  const [options, setOptions] = useState<NestedJsonToCsvOptions>(DEFAULT_OPTIONS);
  const [output, setOutput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [stats, setStats] = useState<CsvStats | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [isWorking, setIsWorking] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const workerRef = useRef<Worker | null>(null);
  const requestIdRef = useRef(0);

  const applyResult = useCallback((result: NestedJsonToCsvResult) => {
    if (result.ok) {
      setOutput(result.csv);
      setStats(result.stats);
      setWarnings(result.warnings);
      setError(null);
    } else {
      setOutput("");
      setStats(null);
      setWarnings([]);
      setError(result.error);
    }
  }, []);

  const execute = useCallback(
    (raw: string, nextOptions: NestedJsonToCsvOptions) => {
      if (raw.length > WORKER_THRESHOLD_BYTES && typeof Worker !== "undefined") {
        setIsWorking(true);
        const requestId = ++requestIdRef.current;
        if (!workerRef.current) {
          workerRef.current = new Worker(new URL("./worker.ts", import.meta.url), {
            type: "module",
          });
        }
        workerRef.current.onmessage = (event: MessageEvent<CsvWorkerResponse>) => {
          if (event.data.id !== requestIdRef.current) return;
          setIsWorking(false);
          applyResult(event.data.result);
        };
        workerRef.current.onerror = () => {
          setIsWorking(false);
          applyResult(convertNestedJsonToCsv(raw, nextOptions));
        };
        workerRef.current.postMessage({ id: requestId, raw, options: nextOptions });
        return;
      }

      setIsWorking(false);
      applyResult(convertNestedJsonToCsv(raw, nextOptions));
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
    setOutput("");
    setStats(null);
    setWarnings([]);
    setError(null);
    setIsWorking(false);
  }, []);

  const updateOption = <Key extends keyof NestedJsonToCsvOptions>(
    key: Key,
    value: NestedJsonToCsvOptions[Key],
  ) => {
    const next = { ...options, [key]: value };
    setOptions(next);
    if (output || error) execute(input, next);
  };

  const handleFileUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setInput(text);
    execute(text, options);
    event.target.value = "";
  };

  const handleDownload = () => {
    if (!output) return;
    const blob = new Blob([output], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "flattened.csv";
    link.click();
    URL.revokeObjectURL(url);
  };

  const inputBytes = useMemo(() => (input ? new TextEncoder().encode(input).length : 0), [input]);

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel={isWorking ? "Converting…" : "Convert to CSV"}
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
            Nested JSON input
          </label>
          <span className="font-mono tabular-nums">{inputBytes} B</span>
        </div>

        <div
          className="ph-no-capture rounded-md border border-border-default bg-canvas p-3"
          data-ph-no-capture
        >
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className={fieldLabelClass}>
              Array handling
              <select
                aria-label="Array handling mode"
                value={options.mode}
                onChange={(event) => updateOption("mode", event.target.value as FlattenMode)}
                className={selectClass}
              >
                <option value="explode">Explode first array into rows</option>
                <option value="flatten">Flatten arrays into one cell</option>
              </select>
            </label>

            <label className={fieldLabelClass}>
              Key separator
              <input
                type="text"
                value={options.separator}
                onChange={(event) => updateOption("separator", event.target.value)}
                spellCheck={false}
                maxLength={4}
                aria-label="Nested key separator"
                className={selectClass}
              />
            </label>

            <label className={fieldLabelClass}>
              Delimiter
              <select
                aria-label="CSV delimiter"
                value={options.delimiter}
                onChange={(event) => updateOption("delimiter", event.target.value as CsvDelimiter)}
                className={selectClass}
              >
                <option value=",">Comma ( , )</option>
                <option value=";">Semicolon ( ; )</option>
                <option value={"\t"}>Tab</option>
                <option value="|">Pipe ( | )</option>
              </select>
            </label>

            <label className={fieldLabelClass}>
              Line ending
              <select
                aria-label="CSV line ending"
                value={options.lineEnding}
                onChange={(event) => updateOption("lineEnding", event.target.value as LineEnding)}
                className={selectClass}
              >
                <option value="crlf">CRLF (Windows, Excel)</option>
                <option value="lf">LF (Unix, databases)</option>
              </select>
            </label>

            <label className={fieldLabelClass}>
              Empty value for JSON null
              <input
                type="text"
                value={options.nullText}
                onChange={(event) => updateOption("nullText", event.target.value)}
                placeholder="(blank)"
                maxLength={16}
                aria-label="Text written for JSON null values"
                className={selectClass}
              />
            </label>

            <label className={fieldLabelClass}>
              Column order
              <select
                aria-label="Column order"
                value={options.columnOrder}
                onChange={(event) => updateOption("columnOrder", event.target.value as ColumnOrder)}
                className={selectClass}
              >
                <option value="first-seen">First seen</option>
                <option value="alphabetical">Alphabetical</option>
              </select>
            </label>
          </div>

          <div className="mt-2.5 flex flex-wrap gap-1.5">
            <label className={checkClass}>
              <input
                type="checkbox"
                checked={options.includeHeader}
                onChange={(event) => updateOption("includeHeader", event.target.checked)}
                className="accent-accent"
              />
              Header row
            </label>
            <label className={checkClass}>
              <input
                type="checkbox"
                checked={options.bom}
                onChange={(event) => updateOption("bom", event.target.checked)}
                className="accent-accent"
              />
              UTF-8 BOM
            </label>
            <label className={checkClass}>
              <input
                type="checkbox"
                checked={options.quoteAll}
                onChange={(event) => updateOption("quoteAll", event.target.checked)}
                className="accent-accent"
              />
              Quote all cells
            </label>
            <label className={checkClass}>
              <input
                type="checkbox"
                checked={options.guardFormulas}
                onChange={(event) => updateOption("guardFormulas", event.target.checked)}
                className="accent-accent"
              />
              Formula guard
            </label>
            <label className={checkClass}>
              <input
                type="checkbox"
                checked={options.excelTextGuard}
                onChange={(event) => updateOption("excelTextGuard", event.target.checked)}
                className="accent-accent"
              />
              Keep leading zeros
            </label>
          </div>

          <div className="mt-3 flex items-center justify-between gap-2 border-t border-border-default pt-2 text-[11px] text-ink-muted">
            <span>Accepts an array of objects, a single object, or a top-level scalar.</span>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.txt,application/json,text/plain"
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
          placeholder={'[{"id":1,"customer":{"name":"Ada"},"items":[{"sku":"007-A"}]}]'}
          className="ph-no-capture min-h-[240px] w-full resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[13px] leading-6 text-ink outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[300px]"
          data-ph-no-capture
        />
      </div>

      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tool-output" className="font-medium text-ink">
            CSV output
          </label>
          <div className="flex items-center gap-2 font-mono tabular-nums">
            {stats && (
              <span className="hidden sm:inline">
                {stats.rowCount} rows · {stats.columnCount} cols · {stats.byteCount} B
              </span>
            )}
            <button
              type="button"
              disabled={!output}
              onClick={handleDownload}
              className="inline-flex items-center gap-1 rounded border border-border-default bg-surface px-2 py-0.5 font-sans text-[11px] font-medium text-ink transition-colors hover:border-accent disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Download size={12} strokeWidth={1.75} />
              Save .csv
            </button>
          </div>
        </div>

        <textarea
          id="tool-output"
          readOnly
          value={output}
          spellCheck={false}
          placeholder="CSV rows appear here, one line per flattened record."
          className="ph-no-capture min-h-[340px] w-full flex-1 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[13px] leading-6 text-ink outline-none placeholder:text-ink-muted sm:min-h-[400px]"
          data-ph-no-capture
        />

        {stats && (
          <div className="flex flex-wrap gap-x-3 gap-y-1 font-mono text-[11px] tabular-nums text-ink-muted">
            <span>{stats.recordCount} records</span>
            <span>{stats.rowCount} rows</span>
            <span>{stats.columnCount} columns</span>
            <span>{stats.cellCount} cells</span>
            <span>depth {stats.maxDepth}</span>
            {stats.explodedRecordCount > 0 && <span>{stats.explodedRecordCount} exploded</span>}
          </div>
        )}

        {warnings.length > 0 && (
          <ul className="space-y-1 rounded-md border border-border-default bg-subtle px-3 py-2 text-[11px] leading-relaxed text-ink-muted">
            {warnings.map((warning) => (
              <li key={warning} className="flex items-start gap-1.5">
                <Info size={12} strokeWidth={1.75} className="mt-0.5 shrink-0" />
                <span>{warning}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </ToolWorkspace>
  );
}
