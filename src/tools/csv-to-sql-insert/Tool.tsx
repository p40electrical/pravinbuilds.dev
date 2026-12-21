import { AlertTriangle, CheckCircle2, Download, Info, Upload } from "lucide-react";
import {
  type ChangeEvent,
  type DragEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { trackToolAction, trackToolExported } from "@/lib/analytics";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  type ConvertOptions,
  type ConvertResult,
  convertCsv,
  DEFAULT_OPTIONS,
  SAMPLE_CSV,
  type SqlDialect,
} from "./logic";
import { meta } from "./meta";
import type { CsvWorkerRequest, CsvWorkerResponse } from "./worker";

const WORKER_THRESHOLD_BYTES = 100_000;
const TEXTAREA_DISPLAY_LIMIT = 200_000;
const SHARE_HASH_LIMIT = 16_000;

const DIALECTS: { value: SqlDialect; label: string }[] = [
  { value: "postgres", label: "PostgreSQL" },
  { value: "mysql", label: "MySQL" },
  { value: "sqlite", label: "SQLite" },
];

const DELIMITERS = [
  { value: ",", label: "Comma (,)" },
  { value: ";", label: "Semicolon (;)" },
  { value: "\t", label: "Tab" },
  { value: "|", label: "Pipe (|)" },
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

const fieldClass =
  "ph-no-capture h-9 w-full min-w-0 rounded-md border border-border-default bg-canvas px-2.5 font-mono text-[12px] text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const labelClass = "text-[11px] font-medium text-ink";

export default function Tool() {
  const [input, setInput] = useState("");
  const [options, setOptions] = useState<ConvertOptions>(DEFAULT_OPTIONS);
  const [result, setResult] = useState<ConvertResult | null>(null);
  const [fileInfo, setFileInfo] = useState<{ name: string; bytes: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const workerRef = useRef<Worker | null>(null);
  const requestIdRef = useRef(0);

  const runInWorker = useCallback((text: string, nextOptions: ConvertOptions) => {
    if (typeof Worker === "undefined") {
      setResult(convertCsv(text, nextOptions));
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
    worker.onmessage = (event: MessageEvent<CsvWorkerResponse>) => {
      if (event.data.id !== requestIdRef.current) return;
      setIsBusy(false);
      setResult(event.data.result);
    };
    worker.onerror = () => {
      setIsBusy(false);
      setResult(convertCsv(text, nextOptions));
    };
    const request: CsvWorkerRequest = { id, text, options: nextOptions };
    worker.postMessage(request);
  }, []);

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
      return;
    }
    decodeStateFromHash<{ input?: string; options?: Partial<ConvertOptions> }>().then(
      (restored) => {
        if (!restored) return;
        if (restored.options) {
          setOptions({ ...DEFAULT_OPTIONS, ...restored.options });
        }
        if (typeof restored.input === "string" && restored.input) {
          setInput(restored.input);
        }
      },
    );
  }, []);

  useEffect(() => {
    if (!input.trim()) {
      setResult(null);
      setIsBusy(false);
      return;
    }
    const timer = window.setTimeout(() => {
      if (input.length > WORKER_THRESHOLD_BYTES) {
        runInWorker(input, options);
      } else {
        setResult(convertCsv(input, options));
      }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [input, options, runInWorker]);

  const outputText = result?.ok ? result.sql : "";
  const isLarge = input.length > TEXTAREA_DISPLAY_LIMIT;

  const summary = useMemo(() => {
    if (!input.trim()) {
      return {
        ok: false,
        title: "Waiting for CSV",
        detail:
          "Paste rows, drop a file, or load the example. Parsing and generation happen in this tab.",
      };
    }
    if (!result) {
      return {
        ok: false,
        title: "Reading CSV",
        detail: "Preparing the first statements. Large files convert in a Web Worker.",
      };
    }
    if (!result.ok) {
      return {
        ok: false,
        title: `Blocked: ${plural(result.issues.length, "CSV problem")}`,
        detail: "Fix the lines listed below. Nothing is generated until the CSV is consistent.",
      };
    }
    const stats = result.stats;
    return {
      ok: true,
      title: `Ready: ${stats.rows.toLocaleString("en-US")} rows in ${plural(stats.statements, "statement")}`,
      detail: `${plural(stats.columns, "column")} · ${plural(stats.nulls, "NULL value")} · ${formatBytes(stats.bytes)}`,
    };
  }, [input, result]);

  const update = <K extends keyof ConvertOptions>(key: K, value: ConvertOptions[K]) => {
    setOptions((current) => ({ ...current, [key]: value }));
    setError(null);
  };

  const applyFile = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    setFileInfo({ name: file.name, bytes: text.length });
    setInput(text);
    setError(null);
    trackToolAction(meta.slug, "upload");
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    await applyFile(event.target.files?.[0]);
    event.target.value = "";
  };

  const handleDrop = async (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    await applyFile(event.dataTransfer.files?.[0]);
  };

  const handleClear = () => {
    setInput("");
    setResult(null);
    setFileInfo(null);
    setError(null);
    setIsBusy(false);
    setOptions(DEFAULT_OPTIONS);
  };

  const handleDownload = () => {
    if (!outputText) return;
    const base = options.table.replace(/[^a-z0-9_.-]/gi, "").slice(0, 40) || "seed";
    const blob = new Blob([outputText], { type: "application/sql;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${base}.sql`;
    link.click();
    URL.revokeObjectURL(url);
    trackToolExported(meta.slug, "download", "sql");
  };

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Generate SQL"
      outputText={outputText}
      error={
        error ??
        (result && !result.ok && result.issues.length > 0
          ? "The CSV has blocking problems, so no SQL was generated. Details are listed on the right."
          : null)
      }
      onRun={() => {
        if (!input.trim()) {
          setError("Paste a CSV or open a file first.");
          return;
        }
        setError(null);
        if (input.length > WORKER_THRESHOLD_BYTES) {
          runInWorker(input, options);
        } else {
          setResult(convertCsv(input, options));
        }
      }}
      onLoadExample={() => {
        setOptions(DEFAULT_OPTIONS);
        setFileInfo(null);
        setInput(SAMPLE_CSV);
        setError(null);
      }}
      onClear={handleClear}
      onShareState={async () =>
        encodeStateToHash({
          input: input.length <= SHARE_HASH_LIMIT ? input : "",
          options,
        })
      }
    >
      <section
        aria-label="CSV input drop zone"
        onDragOver={(event) => {
          event.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={`ph-no-capture flex min-w-0 flex-col gap-2 rounded-md transition-colors ${
          isDragging ? "ring-2 ring-accent" : ""
        }`}
        data-ph-no-capture
      >
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="csv-input" className="font-medium text-ink">
            CSV data
          </label>
          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums">
            {input && (
              <span>
                {result
                  ? `${result.stats.rows.toLocaleString("en-US")} rows · ${result.stats.columns} cols`
                  : `${input.split("\n").length} lines`}
              </span>
            )}
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.tsv,.txt,text/csv,text/plain"
              onChange={handleFileChange}
              className="hidden"
              data-ph-no-capture
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1 rounded border border-border-default bg-surface px-2 py-0.5 font-sans text-[11px] font-medium text-ink transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Upload size={12} strokeWidth={1.75} />
              Open CSV
            </button>
          </div>
        </div>

        {isLarge ? (
          <div
            className="ph-no-capture flex min-h-[260px] flex-col items-center justify-center gap-2 rounded-md border border-dashed border-border-default bg-canvas p-6 text-center"
            data-ph-no-capture
          >
            <p className="max-w-full truncate text-sm font-medium text-ink">
              {fileInfo?.name ?? "Pasted CSV"}
            </p>
            <p className="font-mono text-xs tabular-nums text-ink-muted">
              {formatBytes(input.length)} ·{" "}
              {isBusy ? "converting in Web Worker" : "held in memory, not rendered"}
            </p>
            <button
              type="button"
              onClick={handleClear}
              className="mt-2 rounded-md border border-border-default bg-surface px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:border-accent"
            >
              Unload file
            </button>
          </div>
        ) : (
          <textarea
            id="csv-input"
            value={input}
            onChange={(event) => {
              setFileInfo(null);
              setInput(event.target.value);
              setError(null);
            }}
            spellCheck={false}
            placeholder={
              'id,full_name,signup_date,is_active,balance\n1,"Ada, Lovelace",2024-01-15,true,120.50\n2,Grace Hopper,2024-02-03,false,\n\nPaste a CSV, drop a .csv file, or click Load Example...'
            }
            className="ph-no-capture min-h-[260px] w-full min-w-0 resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[13px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            data-ph-no-capture
          />
        )}

        <p className="text-[11px] leading-relaxed text-ink-muted">
          {isBusy
            ? "Converting a large CSV in a background Web Worker..."
            : "RFC 4180 parsing handles quoted commas, doubled quotes, and newlines inside quotes. Files over 100 KB convert in a Web Worker."}
        </p>

        <div className="flex flex-col gap-2">
          <span className={labelClass}>SQL dialect</span>
          <div className="inline-flex w-fit max-w-full flex-wrap rounded-md border border-border-default bg-subtle p-0.5 text-xs">
            {DIALECTS.map((dialect) => (
              <button
                key={dialect.value}
                type="button"
                aria-pressed={options.dialect === dialect.value}
                onClick={() => update("dialect", dialect.value)}
                className={`rounded px-2.5 py-1 font-medium transition-colors ${
                  options.dialect === dialect.value
                    ? "bg-surface text-ink shadow-sm"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                {dialect.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className="flex min-w-0 flex-col gap-1">
            <span className={labelClass}>table name</span>
            <input
              id="sql-table"
              value={options.table}
              onChange={(event) => update("table", event.target.value)}
              spellCheck={false}
              placeholder="public.orders"
              className={fieldClass}
              data-ph-no-capture
            />
          </label>
          <label className="flex min-w-0 flex-col gap-1">
            <span className={labelClass}>rows per INSERT</span>
            <input
              id="sql-batch"
              type="number"
              min={1}
              max={10000}
              value={Number.isFinite(options.rowsPerStatement) ? options.rowsPerStatement : ""}
              onChange={(event) => update("rowsPerStatement", Number(event.target.value))}
              className={fieldClass}
              data-ph-no-capture
            />
          </label>
        </div>

        <label className="flex min-w-0 flex-col gap-1">
          <span className={labelClass}>delimiter</span>
          <select
            id="csv-delimiter"
            value={options.delimiter}
            onChange={(event) => update("delimiter", event.target.value)}
            className="ph-no-capture h-9 w-full min-w-0 rounded-md border border-border-default bg-canvas px-2 font-mono text-[12px] text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            data-ph-no-capture
          >
            {DELIMITERS.map((delimiter) => (
              <option key={delimiter.label} value={delimiter.value}>
                {delimiter.label}
              </option>
            ))}
          </select>
        </label>

        <div className="grid grid-cols-1 gap-1.5 rounded-md border border-border-default bg-subtle p-2.5 sm:grid-cols-2">
          {[
            {
              key: "hasHeader" as const,
              label: "First row is the header",
            },
            {
              key: "emptyAsNull" as const,
              label: "Empty cells become NULL",
            },
            {
              key: "inferTypes" as const,
              label: "Infer column types",
            },
            {
              key: "wrapInTransaction" as const,
              label: "Wrap in BEGIN / COMMIT",
            },
          ].map((toggle) => (
            <label
              key={toggle.key}
              className="flex items-center gap-1.5 text-[11px] text-ink-muted"
            >
              <input
                type="checkbox"
                checked={options[toggle.key]}
                onChange={(event) => update(toggle.key, event.target.checked)}
                className="h-3.5 w-3.5 accent-accent"
                data-ph-no-capture
              />
              {toggle.label}
            </label>
          ))}
        </div>
      </section>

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

        {result && result.issues.length > 0 && (
          <div className="flex max-h-48 flex-col gap-1.5 overflow-y-auto">
            {result.issues.map((issue) => (
              <div
                key={`${issue.line}-${issue.column ?? 0}-${issue.message}`}
                className="flex items-start gap-1.5 rounded-md border border-danger/30 bg-danger/10 px-2.5 py-1.5 text-[11px] leading-relaxed text-danger"
              >
                <span className="shrink-0 font-mono tabular-nums">
                  {issue.column === null ? `L${issue.line}` : `L${issue.line}:${issue.column}`}
                </span>
                <span className="min-w-0">{issue.message}</span>
              </div>
            ))}
          </div>
        )}

        {result && result.warnings.length > 0 && (
          <ul className="space-y-1 rounded-md border border-border-default bg-surface p-2.5 text-[11px] leading-relaxed text-ink-muted">
            {result.warnings.map((warning) => (
              <li key={warning} className="flex gap-1.5">
                <Info size={12} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />
                <span className="min-w-0">{warning}</span>
              </li>
            ))}
          </ul>
        )}

        {result?.ok && result.columns.length > 0 && (
          <div className="min-w-0 overflow-hidden rounded-md border border-border-default">
            <div className="flex items-center justify-between gap-2 border-b border-border-default bg-subtle px-2.5 py-1.5">
              <span className="text-[11px] font-medium text-ink">Inferred column types</span>
              <span className="font-mono text-[10px] tabular-nums text-ink-muted">
                {result.stats.typeCounts.text} text · {result.stats.typeCounts.integer} int ·{" "}
                {result.stats.typeCounts.decimal} dec
              </span>
            </div>
            <div className="max-h-36 overflow-y-auto">
              <table className="w-full text-left text-[11px]">
                <thead className="sticky top-0 bg-subtle text-ink-muted">
                  <tr>
                    <th className="w-full px-2.5 py-1 font-medium">column</th>
                    <th className="whitespace-nowrap px-2 py-1 font-medium">type</th>
                    <th className="whitespace-nowrap px-2.5 py-1 font-medium">nulls</th>
                  </tr>
                </thead>
                <tbody>
                  {result.columns.map((column) => (
                    <tr key={column.name} className="border-t border-border-default">
                      <td className="w-full max-w-0 truncate px-2.5 py-1 font-mono text-ink">
                        {column.name}
                      </td>
                      <td className="whitespace-nowrap px-2 py-1 font-mono text-ink-muted">
                        {column.type}
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-1 font-mono tabular-nums text-ink-muted">
                        {column.nulls}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tool-output" className="font-medium text-ink">
            SQL statements
          </label>
          <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
            {outputText && <span>{formatBytes(result?.stats.bytes ?? 0)}</span>}
            <button
              type="button"
              disabled={!outputText}
              onClick={handleDownload}
              className="inline-flex items-center gap-1 rounded border border-border-default bg-surface px-2 py-0.5 font-sans text-[11px] font-medium text-ink transition-colors hover:border-accent disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Download size={12} strokeWidth={1.75} />
              Save .sql
            </button>
          </div>
        </div>

        <textarea
          id="tool-output"
          readOnly
          value={outputText}
          spellCheck={false}
          placeholder="The INSERT statements appear here..."
          className="ph-no-capture min-h-[260px] w-full min-w-0 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          data-ph-no-capture
        />

        <p className="text-[11px] leading-relaxed text-ink-muted">
          Run the file with <code className="font-mono text-[11px]">psql -f</code>,{" "}
          <code className="font-mono text-[11px]">mysql &lt;</code>, or{" "}
          <code className="font-mono text-[11px]">sqlite3 &lt;</code>. Literals are escaped for the
          selected engine, not parameterized.
        </p>
      </div>
    </ToolWorkspace>
  );
}
