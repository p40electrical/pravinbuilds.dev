import { Download, Filter, Info, ShieldAlert, Upload } from "lucide-react";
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
  DEFAULT_FILTER,
  DEFAULT_OPTIONS,
  entriesToCurlScript,
  entryToCurl,
  type FilterPreset,
  filterEntries,
  type HarEntryRecord,
  type HarFilterOptions,
  type HarParseResult,
  type HarToCurlOptions,
  type MethodFilter,
  parseHar,
  SAMPLE_HAR,
  type ShellFlavor,
} from "./logic";
import { meta } from "./meta";
import type { HarWorkerResponse } from "./worker";

const WORKER_THRESHOLD_BYTES = 100_000;
const TEXTAREA_DISPLAY_LIMIT = 250_000;
const SHARE_HASH_LIMIT = 16_000;

type ExportScope = "selected" | "filtered";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function statusBadgeClass(status: number): string {
  if (status === 0 || status >= 500) {
    return "border-danger/40 bg-danger/10 text-danger";
  }
  if (status >= 400) {
    return "border-danger/30 bg-danger/10 text-danger";
  }
  if (status >= 300) {
    return "border-border-default bg-subtle text-ink-muted";
  }
  return "border-success/30 bg-success/10 text-success";
}

export default function Tool() {
  const [input, setInput] = useState("");
  const [largeFileInfo, setLargeFileInfo] = useState<{ name: string; bytes: number } | null>(null);
  const [entries, setEntries] = useState<HarEntryRecord[]>([]);
  const [parseMeta, setParseMeta] = useState<{
    creatorName: string;
    inputBytes: number;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isParsingWorker, setIsParsingWorker] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const [options, setOptions] = useState<HarToCurlOptions>(DEFAULT_OPTIONS);
  const [filter, setFilter] = useState<HarFilterOptions>(DEFAULT_FILTER);
  const [selectedIndex, setSelectedIndex] = useState<number>(0);
  const [exportScope, setExportScope] = useState<ExportScope>("selected");

  const fileInputRef = useRef<HTMLInputElement>(null);
  const workerRef = useRef<Worker | null>(null);
  const requestIdRef = useRef(0);
  const rawPayloadRef = useRef("");

  const applyParseResult = useCallback((res: HarParseResult) => {
    if (res.ok) {
      setEntries(res.entries);
      setParseMeta({ creatorName: res.creatorName, inputBytes: res.inputBytes });
      setSelectedIndex(res.entries[0]?.index ?? 0);
      setError(null);
    } else {
      setEntries([]);
      setParseMeta(null);
      setError(res.error);
    }
  }, []);

  const runParse = useCallback(
    (raw: string, fileName?: string) => {
      rawPayloadRef.current = raw;
      if (!raw.trim()) {
        setEntries([]);
        setParseMeta(null);
        setLargeFileInfo(null);
        setError(null);
        setIsParsingWorker(false);
        return;
      }

      const byteLen = raw.length;
      if (byteLen > TEXTAREA_DISPLAY_LIMIT) {
        setLargeFileInfo({ name: fileName ?? "Pasted HAR capture", bytes: byteLen });
        setInput("");
      } else {
        setLargeFileInfo(null);
        setInput(raw);
      }

      if (byteLen > WORKER_THRESHOLD_BYTES && typeof Worker !== "undefined") {
        setIsParsingWorker(true);
        const reqId = ++requestIdRef.current;
        if (!workerRef.current) {
          workerRef.current = new Worker(new URL("./worker.ts", import.meta.url), {
            type: "module",
          });
        }
        const worker = workerRef.current;
        worker.onmessage = (event: MessageEvent<HarWorkerResponse>) => {
          if (event.data.id !== requestIdRef.current) return;
          setIsParsingWorker(false);
          applyParseResult(event.data.result);
        };
        worker.onerror = () => {
          setIsParsingWorker(false);
          applyParseResult(parseHar(raw));
        };
        worker.postMessage({ id: reqId, raw });
        return;
      }

      setIsParsingWorker(false);
      applyParseResult(parseHar(raw));
    },
    [applyParseResult],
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
      runParse(chained);
      return;
    }
    decodeStateFromHash<{
      input?: string;
      options?: HarToCurlOptions;
      selectedIndex?: number;
    }>().then((restored) => {
      if (restored?.options) {
        setOptions(restored.options);
      }
      if (restored?.input) {
        runParse(restored.input);
        if (typeof restored.selectedIndex === "number") {
          setSelectedIndex(restored.selectedIndex);
        }
      }
    });
  }, [runParse]);

  const filteredEntries = useMemo(() => filterEntries(entries, filter), [entries, filter]);

  const activeEntry = useMemo(() => {
    if (filteredEntries.length === 0) return null;
    return filteredEntries.find((e) => e.index === selectedIndex) ?? filteredEntries[0];
  }, [filteredEntries, selectedIndex]);

  const generated = useMemo(() => {
    if (filteredEntries.length === 0) {
      return { output: "", totalRedacted: 0, notes: [] as string[] };
    }
    if (exportScope === "filtered") {
      return entriesToCurlScript(filteredEntries, options);
    }
    if (!activeEntry) {
      return { output: "", totalRedacted: 0, notes: [] as string[] };
    }
    const single = entryToCurl(activeEntry, options);
    return {
      output: single.command,
      totalRedacted: single.redactedCount,
      notes: single.notes,
    };
  }, [activeEntry, exportScope, filteredEntries, options]);

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    runParse(text, file.name);
    trackToolAction(meta.slug, "upload");
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    await handleFile(e.target.files?.[0]);
    e.target.value = "";
  };

  const handleDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    await handleFile(e.dataTransfer.files?.[0]);
  };

  const handleClear = () => {
    rawPayloadRef.current = "";
    setInput("");
    setLargeFileInfo(null);
    setEntries([]);
    setParseMeta(null);
    setError(null);
    setFilter(DEFAULT_FILTER);
    setSelectedIndex(0);
    setIsParsingWorker(false);
  };

  const handleDownload = () => {
    if (!generated.output) return;
    const isPs = options.shell === "powershell";
    const blob = new Blob([generated.output], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = isPs ? "replay.ps1" : "replay.sh";
    link.click();
    URL.revokeObjectURL(url);
    trackToolExported(meta.slug, "download", isPs ? "ps1" : "sh");
  };

  const handleShare = async () => {
    const raw = rawPayloadRef.current || input;
    if (raw.length > SHARE_HASH_LIMIT) {
      return encodeStateToHash({ options });
    }
    return encodeStateToHash({ input: raw, options, selectedIndex });
  };

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Convert HAR"
      outputText={generated.output}
      error={error}
      chainTargets={meta.chainTargets}
      onRun={() => runParse(rawPayloadRef.current || input, largeFileInfo?.name)}
      onLoadExample={() => {
        setFilter(DEFAULT_FILTER);
        setExportScope("selected");
        runParse(SAMPLE_HAR);
      }}
      onClear={handleClear}
      onShareState={handleShare}
      extraToolbar={
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Shell format"
            value={options.shell}
            onChange={(e) =>
              setOptions((prev) => ({ ...prev, shell: e.target.value as ShellFlavor }))
            }
            className="h-8 rounded-md border border-border-default bg-surface px-2.5 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <option value="bash">Bash (\)</option>
            <option value="single">Single-line</option>
            <option value="powershell">PowerShell (curl.exe)</option>
          </select>

          <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-border-default bg-surface px-2.5 text-xs text-ink">
            <input
              type="checkbox"
              checked={options.redactSecrets}
              onChange={(e) => setOptions((prev) => ({ ...prev, redactSecrets: e.target.checked }))}
              className="accent-accent"
            />
            Redact secrets
          </label>

          <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-border-default bg-surface px-2.5 text-xs text-ink">
            <input
              type="checkbox"
              checked={options.skipBrowserNoise}
              onChange={(e) =>
                setOptions((prev) => ({ ...prev, skipBrowserNoise: e.target.checked }))
              }
              className="accent-accent"
            />
            Strip sec-* headers
          </label>

          <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-border-default bg-surface px-2.5 text-xs text-ink">
            <input
              type="checkbox"
              checked={options.compressed}
              onChange={(e) => setOptions((prev) => ({ ...prev, compressed: e.target.checked }))}
              className="accent-accent"
            />
            --compressed
          </label>

          <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-border-default bg-surface px-2.5 text-xs text-ink">
            <input
              type="checkbox"
              checked={options.includeHeaders}
              onChange={(e) =>
                setOptions((prev) => ({ ...prev, includeHeaders: e.target.checked }))
              }
              className="accent-accent"
            />
            -i headers
          </label>
        </div>
      }
    >
      <section
        aria-label="HAR input drop zone"
        onDragOver={(e) => {
          e.preventDefault();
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
          <label htmlFor="har-input" className="font-medium text-ink">
            HAR capture (.har / JSON)
          </label>
          <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
            {parseMeta && (
              <span>
                {entries.length} req · {formatBytes(parseMeta.inputBytes)}
              </span>
            )}
            <input
              ref={fileInputRef}
              type="file"
              accept=".har,.json,application/json,text/plain"
              onChange={handleFileChange}
              className="hidden ph-no-capture"
              data-ph-no-capture
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1 rounded border border-border-default bg-surface px-2 py-0.5 font-sans text-[11px] font-medium text-ink transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Upload size={12} strokeWidth={1.75} />
              Open .har
            </button>
          </div>
        </div>

        {largeFileInfo ? (
          <div
            className="ph-no-capture flex min-h-[300px] flex-col items-center justify-center gap-2 rounded-md border border-dashed border-border-default bg-canvas p-6 text-center sm:min-h-[340px]"
            data-ph-no-capture
          >
            <p className="text-sm font-medium text-ink">{largeFileInfo.name}</p>
            <p className="font-mono text-xs tabular-nums text-ink-muted">
              {formatBytes(largeFileInfo.bytes)} · parsed in Web Worker
            </p>
            <button
              type="button"
              onClick={handleClear}
              className="mt-2 rounded-md border border-border-default bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:border-accent"
            >
              Unload file
            </button>
          </div>
        ) : (
          <textarea
            id="har-input"
            value={input}
            onChange={(e) => runParse(e.target.value)}
            spellCheck={false}
            placeholder='Paste HAR 1.2 JSON here, drop a .har file, or click Load Example...\n\n{\n  "log": {\n    "version": "1.2",\n    "entries": [ ... ]\n  }\n}'
            className="ph-no-capture min-h-[300px] w-full resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[13px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[340px]"
            data-ph-no-capture
          />
        )}

        <p className="text-[11px] leading-relaxed text-ink-muted">
          {isParsingWorker
            ? "Parsing large HAR file in Web Worker..."
            : "Supports Chrome, Edge, Firefox, and Charles Proxy HAR 1.2 exports. Captures over 100 KB parse in a background Web Worker."}
        </p>
      </section>

      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tool-output" className="font-medium text-ink">
            cURL command
          </label>
          <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
            {options.redactSecrets && generated.totalRedacted > 0 && (
              <span className="inline-flex items-center gap-1 rounded border border-accent/30 bg-accent/10 px-1.5 py-0.5 font-sans text-[11px] font-medium text-accent">
                <ShieldAlert size={11} strokeWidth={1.75} />
                {generated.totalRedacted} redacted
              </span>
            )}
            {generated.output && <span>{generated.output.split("\n").length} lines</span>}
            <button
              type="button"
              disabled={!generated.output}
              onClick={handleDownload}
              className="inline-flex items-center gap-1 rounded border border-border-default bg-surface px-2 py-0.5 font-sans text-[11px] font-medium text-ink transition-colors hover:border-accent disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Download size={12} strokeWidth={1.75} />
              Save .{options.shell === "powershell" ? "ps1" : "sh"}
            </button>
          </div>
        </div>

        <textarea
          id="tool-output"
          readOnly
          value={generated.output}
          spellCheck={false}
          placeholder="Generated cURL command appears here..."
          className="ph-no-capture min-h-[300px] w-full resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[13px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[340px]"
          data-ph-no-capture
        />

        <p className="truncate text-[11px] leading-relaxed text-ink-muted">
          {exportScope === "filtered" && filteredEntries.length > 1
            ? `Exporting ${filteredEntries.length} matching requests as a multi-command script.`
            : activeEntry
              ? `${activeEntry.method} ${activeEntry.url}`
              : "Select a captured request below to inspect or copy its cURL command."}
        </p>
      </div>

      {entries.length > 0 && (
        <div className="rounded-md border border-border-default bg-surface p-3 lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-default pb-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink">
                <Filter size={13} strokeWidth={1.75} className="text-accent" />
                Captured requests ({filteredEntries.length}/{entries.length})
              </span>

              <div className="inline-flex rounded-md border border-border-default bg-subtle p-0.5 text-xs">
                {(
                  [
                    ["all", "All"],
                    ["api", "API / XHR"],
                    ["errors", "Errors (4xx/5xx)"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setFilter((prev) => ({ ...prev, preset: key as FilterPreset }))}
                    className={`rounded px-2 py-1 text-xs font-medium transition-colors ${
                      filter.preset === key
                        ? "bg-surface text-ink"
                        : "text-ink-muted hover:text-ink"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <select
                aria-label="Filter by HTTP method"
                value={filter.method}
                onChange={(e) =>
                  setFilter((prev) => ({ ...prev, method: e.target.value as MethodFilter }))
                }
                className="h-7 rounded-md border border-border-default bg-canvas px-2 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <option value="ALL">All methods</option>
                <option value="GET">GET</option>
                <option value="POST">POST</option>
                <option value="PUT">PUT</option>
                <option value="PATCH">PATCH</option>
                <option value="DELETE">DELETE</option>
                <option value="OTHER">Other</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="search"
                aria-label="Filter requests by URL"
                value={filter.query}
                onChange={(e) => setFilter((prev) => ({ ...prev, query: e.target.value }))}
                placeholder="Filter URL or status..."
                className="ph-no-capture h-7 w-44 rounded-md border border-border-default bg-canvas px-2.5 text-xs text-ink placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:w-56"
                data-ph-no-capture
              />

              <div className="inline-flex rounded-md border border-border-default bg-subtle p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setExportScope("selected")}
                  className={`rounded px-2 py-1 text-xs font-medium transition-colors ${
                    exportScope === "selected"
                      ? "bg-surface text-ink"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  Selected
                </button>
                <button
                  type="button"
                  onClick={() => setExportScope("filtered")}
                  className={`rounded px-2 py-1 text-xs font-medium transition-colors ${
                    exportScope === "filtered"
                      ? "bg-surface text-ink"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  All matching ({filteredEntries.length})
                </button>
              </div>
            </div>
          </div>

          {filteredEntries.length === 0 ? (
            <p className="py-6 text-center text-xs text-ink-muted">
              No requests match the current filter.
            </p>
          ) : (
            <div className="mt-2 max-h-56 divide-y divide-border-default overflow-y-auto">
              {filteredEntries.map((entry) => {
                const isSelected = activeEntry?.index === entry.index && exportScope === "selected";
                return (
                  <button
                    key={entry.index}
                    type="button"
                    onClick={() => {
                      setSelectedIndex(entry.index);
                      setExportScope("selected");
                    }}
                    className={`flex w-full items-center justify-between gap-3 px-2.5 py-2 text-left text-xs transition-colors ${
                      isSelected ? "bg-accent/10" : "hover:bg-subtle"
                    }`}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      <span
                        className={`inline-flex w-11 shrink-0 justify-center rounded border px-1.5 py-0.5 font-mono text-[11px] tabular-nums ${statusBadgeClass(entry.status)}`}
                      >
                        {entry.status || "ERR"}
                      </span>
                      <span className="w-14 shrink-0 font-mono text-[11px] font-semibold text-ink">
                        {entry.method}
                      </span>
                      <span className="min-w-0 truncate font-mono text-[12px] text-ink">
                        {entry.pathname}
                      </span>
                    </div>
                    <div className="hidden shrink-0 items-center gap-3 font-mono text-[11px] tabular-nums text-ink-muted sm:flex">
                      <span className="max-w-36 truncate">{entry.host}</span>
                      {entry.timeMs !== null && <span>{entry.timeMs} ms</span>}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {generated.notes.length > 0 && (
        <div className="rounded-md border border-border-default bg-subtle p-3 text-xs text-ink-muted lg:col-span-2">
          <p className="flex items-center gap-1.5 font-medium text-ink">
            <Info size={14} strokeWidth={1.75} className="text-accent" />
            Conversion notes
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {generated.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </div>
      )}
    </ToolWorkspace>
  );
}
