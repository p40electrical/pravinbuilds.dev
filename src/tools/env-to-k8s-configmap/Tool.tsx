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
  convertEnv,
  DEFAULT_OPTIONS,
  deriveMaskedName,
  ENCODING_FORMATS,
  type EncodingFormat,
  EXAMPLE_OPTIONS,
  MAX_INPUT_BYTES,
  OUTPUT_TARGETS,
  type OutputTarget,
  SAMPLE_ENV,
  SNIPPET_KINDS,
  type SnippetKind,
} from "./logic";
import { meta } from "./meta";
import type { EnvWorkerRequest, EnvWorkerResponse } from "./worker";

const WORKER_THRESHOLD_BYTES = 100_000;
const TEXTAREA_DISPLAY_LIMIT = 200_000;
const SHARE_HASH_LIMIT = 16_000;
const MAX_WARNINGS_SHOWN = 50;

const TARGETS: { value: OutputTarget; label: string }[] = [
  { value: "configmap", label: "ConfigMap" },
  { value: "secret", label: "Secret" },
  { value: "split", label: "Split ConfigMap + Secret" },
];

const ENCODING_OPTIONS: { value: EncodingFormat; label: string }[] = [
  { value: "stringData", label: "stringData (recommended)" },
  { value: "data", label: "data (base64)" },
];

const SNIPPET_OPTIONS: { value: SnippetKind; label: string }[] = [
  { value: "envFrom", label: "envFrom references" },
  { value: "valueFrom", label: "Individual valueFrom entries" },
  { value: "none", label: "Manifests only (no Deployment)" },
];

const fieldClass =
  "ph-no-capture h-9 w-full min-w-0 rounded-md border border-border-default bg-canvas px-2.5 font-mono text-[12px] text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const labelClass = "text-[11px] font-medium text-ink";

interface FileInfo {
  name: string;
  bytes: number;
}

interface SharedState {
  input?: string;
  options?: Partial<ConvertOptions>;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

function restoreOptions(partial: Partial<ConvertOptions> | undefined): ConvertOptions {
  if (!partial || typeof partial !== "object") return DEFAULT_OPTIONS;
  return {
    name: typeof partial.name === "string" ? partial.name : DEFAULT_OPTIONS.name,
    namespace:
      typeof partial.namespace === "string" ? partial.namespace : DEFAULT_OPTIONS.namespace,
    target: OUTPUT_TARGETS.includes(partial.target as OutputTarget)
      ? (partial.target as OutputTarget)
      : DEFAULT_OPTIONS.target,
    secretFormat: ENCODING_FORMATS.includes(partial.secretFormat as EncodingFormat)
      ? (partial.secretFormat as EncodingFormat)
      : DEFAULT_OPTIONS.secretFormat,
    snippet: SNIPPET_KINDS.includes(partial.snippet as SnippetKind)
      ? (partial.snippet as SnippetKind)
      : DEFAULT_OPTIONS.snippet,
    envPrefix:
      typeof partial.envPrefix === "string" ? partial.envPrefix : DEFAULT_OPTIONS.envPrefix,
  };
}

function formatFailure(result: Extract<ConvertResult, { ok: false }>): string {
  if (result.line !== undefined) {
    const column = result.column !== undefined ? `, column ${result.column}` : "";
    return `Line ${result.line}${column}: ${result.error}`;
  }
  return result.error;
}

function getErrorContext(
  input: string,
  lineNumber: number,
  column: number | undefined,
): { lineLabel: string; text: string; caretOffset: number } | null {
  const lines = input.replace(/^\uFEFF/, "").split(/\r?\n/);
  const rawLine = lines[lineNumber - 1];
  if (rawLine === undefined) return null;
  const columnIndex = Math.max(0, (column ?? 1) - 1);
  const maxWindow = 96;
  let start = 0;
  let end = rawLine.length;
  if (rawLine.length > maxWindow) {
    start = Math.max(0, columnIndex - 36);
    end = Math.min(rawLine.length, start + maxWindow);
    if (end === rawLine.length) start = Math.max(0, end - maxWindow);
  }
  const display = rawLine.slice(start, end).replace(/\t/g, " ");
  const prefix = start > 0 ? "…" : "";
  const suffix = end < rawLine.length ? "…" : "";
  const caretOffset = Math.max(0, columnIndex - start);
  return {
    lineLabel: String(lineNumber).padStart(3, " "),
    text: `${prefix}${display}${suffix}`,
    caretOffset: prefix.length + caretOffset,
  };
}

export default function Tool() {
  const [input, setInput] = useState("");
  const [options, setOptions] = useState<ConvertOptions>(DEFAULT_OPTIONS);
  const [result, setResult] = useState<ConvertResult | null>(null);
  const [fileInfo, setFileInfo] = useState<FileInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const workerRef = useRef<Worker | null>(null);
  const requestIdRef = useRef(0);

  const runInWorker = useCallback((text: string, nextOptions: ConvertOptions) => {
    if (typeof Worker === "undefined") {
      setResult(convertEnv(text, nextOptions));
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
    worker.onmessage = (event: MessageEvent<EnvWorkerResponse>) => {
      if (event.data.id !== requestIdRef.current) return;
      setIsBusy(false);
      setResult(event.data.result);
    };
    worker.onerror = () => {
      setIsBusy(false);
      setResult(convertEnv(text, nextOptions));
    };
    const request: EnvWorkerRequest = { id, text, options: nextOptions };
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
    decodeStateFromHash<SharedState>().then((restored) => {
      if (!restored) return;
      if (restored.options) setOptions(restoreOptions(restored.options));
      if (typeof restored.input === "string" && restored.input) setInput(restored.input);
    });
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
        setResult(convertEnv(input, options));
      }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [input, options, runInWorker]);

  const outputText = result?.ok ? result.yaml : "";
  const isLarge = input.length > TEXTAREA_DISPLAY_LIMIT;
  const includesSecret = options.target !== "configmap";

  const summary = useMemo(() => {
    if (!input.trim()) {
      return {
        ok: false,
        title: "Waiting for .env input",
        detail:
          "Paste KEY=value lines, open a .env file, or click Load Example. Parsing and YAML generation happen in this tab.",
      };
    }
    if (!result) {
      return {
        ok: false,
        title: "Reading .env input",
        detail: "Preparing the manifest. Larger files convert in a Web Worker.",
      };
    }
    if (!result.ok) {
      return {
        ok: false,
        title: "Blocked: fix the .env input",
        detail:
          result.line !== undefined
            ? `Line ${result.line}${result.column !== undefined ? `, column ${result.column}` : ""}: ${result.error}`
            : result.error,
      };
    }
    const resolved = result.options;
    const resources: string[] = [];
    if (resolved.configMapName) resources.push(`ConfigMap ${resolved.configMapName}`);
    if (resolved.secretName) {
      const encoding = result.stats.base64Values > 0 ? "data base64" : "stringData";
      resources.push(`Secret ${resolved.secretName} (${encoding})`);
    }
    const stats = result.stats;
    return {
      ok: true,
      title: `Ready: ${plural(stats.total, "variable")} → ${resources.join(" + ")}`,
      detail: `${stats.configKeys} config · ${stats.secretKeys} secret · ${plural(stats.documents, "YAML document")} · ${formatBytes(stats.outputBytes)}${
        stats.warnings > 0 ? ` · ${plural(stats.warnings, "warning")}` : ""
      }`,
    };
  }, [input, result]);

  const failureContext = useMemo(() => {
    if (!result || result.ok || result.line === undefined) return null;
    return getErrorContext(input, result.line, result.column);
  }, [input, result]);

  const update = <K extends keyof ConvertOptions>(key: K, value: ConvertOptions[K]) => {
    setOptions((current) => ({ ...current, [key]: value }));
    setError(null);
  };

  const applyFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_INPUT_BYTES) {
      setError(
        `"${file.name}" is ${formatBytes(file.size)}, over the 1 MiB (${MAX_INPUT_BYTES.toLocaleString("en-US")} bytes) Kubernetes object limit.`,
      );
      return;
    }
    const text = await file.text();
    setFileInfo({ name: file.name, bytes: file.size });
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
    const base = result?.ok ? result.options.name : options.name.trim();
    const safeBase = base.replace(/[^a-z0-9.-]/gi, "").slice(0, 48) || "manifest";
    const blob = new Blob([outputText], { type: "application/yaml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${safeBase}-k8s.yaml`;
    link.click();
    URL.revokeObjectURL(url);
    trackToolExported(meta.slug, "download", "yaml");
  };

  const maskedNamePreview = deriveMaskedName(options.name.trim() || "app-config");
  const configMapNamePreview = options.name.trim() || "app-config";
  const shownWarnings = result?.ok ? result.warnings.slice(0, MAX_WARNINGS_SHOWN) : [];
  const hiddenWarnings = result?.ok ? Math.max(0, result.stats.warnings - shownWarnings.length) : 0;

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Generate YAML"
      outputText={outputText}
      error={error ?? (result && !result.ok ? formatFailure(result) : null)}
      onRun={() => {
        if (!input.trim()) {
          setError("Paste a .env file or open a file first.");
          return;
        }
        setError(null);
        if (input.length > WORKER_THRESHOLD_BYTES) {
          runInWorker(input, options);
        } else {
          setResult(convertEnv(input, options));
        }
      }}
      onLoadExample={() => {
        setOptions(EXAMPLE_OPTIONS);
        setFileInfo(null);
        setInput(SAMPLE_ENV);
        setError(null);
        setResult(convertEnv(SAMPLE_ENV, EXAMPLE_OPTIONS));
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
        aria-label=".env input and conversion options"
        onDragOver={(event) => {
          event.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={`ph-no-capture flex min-w-0 flex-col gap-3 rounded-md transition-colors ${
          isDragging ? "ring-2 ring-accent" : ""
        }`}
        data-ph-no-capture
      >
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="env-input" className="font-medium text-ink">
            .env input
          </label>
          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums">
            {input && (
              <span>
                {result?.ok
                  ? `${result.stats.total} variables`
                  : `${plural(input.split(/\r?\n/).length, "line")}`}
              </span>
            )}
            <input
              ref={fileInputRef}
              type="file"
              accept=".env,.env.*,.txt,text/plain"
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
              Open .env
            </button>
          </div>
        </div>

        {isLarge ? (
          <div
            className="ph-no-capture flex min-h-[260px] flex-col items-center justify-center gap-2 rounded-md border border-dashed border-border-default bg-canvas p-6 text-center"
            data-ph-no-capture
          >
            <p className="max-w-full truncate text-sm font-medium text-ink">
              {fileInfo?.name ?? "Pasted .env input"}
            </p>
            <p className="font-mono text-xs tabular-nums text-ink-muted">
              {formatBytes(input.length)} ·{" "}
              {isBusy ? "converting in Web Worker" : "held in memory, not rendered"}
            </p>
            <button
              type="button"
              onClick={handleClear}
              className="mt-2 rounded-md border border-border-default bg-surface px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              Unload input
            </button>
          </div>
        ) : (
          <textarea
            id="env-input"
            value={input}
            onChange={(event) => {
              setFileInfo(null);
              setInput(event.target.value);
              setError(null);
            }}
            spellCheck={false}
            placeholder={
              "# App configuration\nexport APP_ENV=production\nLOG_LEVEL=info\nDATABASE_URL=postgres://app:password@db:5432/app\n\nPaste a .env file, drop it here, or click Load Example..."
            }
            className="ph-no-capture min-h-[240px] w-full min-w-0 resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[13px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            data-ph-no-capture
          />
        )}

        <p className="text-[11px] leading-relaxed text-ink-muted">
          {isBusy
            ? "Converting a large .env file in a background Web Worker..."
            : "Supports comments, export, quoted and multiline values, escapes, and CRLF. Keys are normalized to the portable A-Z, a-z, 0-9, underscore form; invalid keys or missing '=' report the exact line and column. Inputs over 100 KB convert in a Web Worker."}
        </p>

        <fieldset className="m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0">
          <legend className={`${labelClass} mb-1.5`}>Generate</legend>
          <div className="inline-flex w-fit max-w-full flex-wrap rounded-md border border-border-default bg-subtle p-0.5 text-xs">
            {TARGETS.map((target) => (
              <button
                key={target.value}
                type="button"
                aria-pressed={options.target === target.value}
                onClick={() => update("target", target.value)}
                className={`rounded px-2.5 py-1 font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                  options.target === target.value
                    ? "bg-surface text-ink shadow-sm"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                {target.label}
              </button>
            ))}
          </div>
        </fieldset>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className="flex min-w-0 flex-col gap-1">
            <span className={labelClass}>resource name</span>
            <input
              id="k8s-name"
              value={options.name}
              onChange={(event) => update("name", event.target.value)}
              spellCheck={false}
              placeholder="app-config"
              className={fieldClass}
              data-ph-no-capture
            />
          </label>
          <label className="flex min-w-0 flex-col gap-1">
            <span className={labelClass}>namespace (optional)</span>
            <input
              id="k8s-namespace"
              value={options.namespace}
              onChange={(event) => update("namespace", event.target.value)}
              spellCheck={false}
              placeholder="production"
              className={fieldClass}
              data-ph-no-capture
            />
          </label>
        </div>

        {includesSecret && (
          <fieldset className="m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0">
            <legend className={`${labelClass} mb-1.5`}>Secret encoding</legend>
            <div className="inline-flex w-fit max-w-full flex-wrap rounded-md border border-border-default bg-subtle p-0.5 text-xs">
              {ENCODING_OPTIONS.map((format) => (
                <button
                  key={format.value}
                  type="button"
                  aria-pressed={options.secretFormat === format.value}
                  onClick={() => update("secretFormat", format.value)}
                  className={`rounded px-2.5 py-1 font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                    options.secretFormat === format.value
                      ? "bg-surface text-ink shadow-sm"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  {format.label}
                </button>
              ))}
            </div>
            <p className="text-[11px] leading-relaxed text-ink-muted">
              {options.secretFormat === "stringData"
                ? "stringData: Kubernetes base64-encodes the exact value when the object is saved, so there is no manual newline to get wrong."
                : "data: base64 of the exact UTF-8 value with no trailing newline added, matching printf %s and echo -n."}
            </p>
          </fieldset>
        )}

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className="flex min-w-0 flex-col gap-1">
            <span className={labelClass}>workload snippet</span>
            <select
              id="k8s-snippet"
              value={options.snippet}
              onChange={(event) => update("snippet", event.target.value as SnippetKind)}
              className="ph-no-capture h-9 w-full min-w-0 rounded-md border border-border-default bg-canvas px-2 font-mono text-[12px] text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              data-ph-no-capture
            >
              {SNIPPET_OPTIONS.map((snippet) => (
                <option key={snippet.value} value={snippet.value}>
                  {snippet.label}
                </option>
              ))}
            </select>
          </label>
          {options.snippet === "envFrom" && (
            <label className="flex min-w-0 flex-col gap-1">
              <span className={labelClass}>env prefix (optional)</span>
              <input
                id="k8s-prefix"
                value={options.envPrefix}
                onChange={(event) => update("envPrefix", event.target.value)}
                spellCheck={false}
                placeholder="APP_"
                className={fieldClass}
                data-ph-no-capture
              />
            </label>
          )}
        </div>

        {options.target === "split" && (
          <p className="rounded-md border border-border-default bg-subtle p-2.5 text-[11px] leading-relaxed text-ink-muted">
            Split keeps non-sensitive keys in ConfigMap{" "}
            <code className="font-mono text-[11px] text-ink">{configMapNamePreview}</code> and sends
            keys matching SECRET, TOKEN, PASSWORD, KEY, or DSN (plus credential URLs and PEM private
            keys) to Secret{" "}
            <code className="font-mono text-[11px] text-ink">{maskedNamePreview}</code>. Review the
            parsed variables table before applying.
          </p>
        )}

        <p className="text-[11px] leading-relaxed text-ink-muted">
          Share links place the options and .env text in the URL hash after #. Treat a shared link
          like the .env file itself and avoid pasting production secrets into it.
        </p>
      </section>

      <div className="flex min-w-0 flex-col gap-3">
        <output
          aria-live="polite"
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
            <span className="block break-words font-medium">{summary.title}</span>
            <span className="mt-0.5 block break-words leading-relaxed text-ink-muted">
              {summary.detail}
            </span>
          </span>
        </output>

        {result && !result.ok && failureContext && result.line !== undefined && (
          <div
            className="ph-no-capture rounded-md border border-danger/30 bg-danger/10 p-2.5"
            data-ph-no-capture
          >
            <p className="text-[11px] font-medium text-danger">
              Input problem at line {result.line}
              {result.column !== undefined ? `, column ${result.column}` : ""}
            </p>
            <pre className="mt-2 overflow-x-auto rounded border border-border-default bg-surface px-2.5 py-2 font-mono text-[11px] leading-5 text-ink">
              <code>
                <span className="select-none text-ink-muted">{failureContext.lineLabel} | </span>
                {failureContext.text}
                {"\n"}
                <span className="select-none text-ink-muted">{"    | "}</span>
                <span className="text-danger">{`${" ".repeat(failureContext.caretOffset)}^`}</span>
              </code>
            </pre>
          </div>
        )}

        {result?.ok && shownWarnings.length > 0 && (
          <div className="rounded-md border border-border-default bg-surface p-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-ink">Warnings</span>
              <span className="font-mono text-[10px] tabular-nums text-ink-muted">
                {result.stats.warnings}
              </span>
            </div>
            <ul className="mt-1.5 max-h-40 space-y-1 overflow-y-auto text-[11px] leading-relaxed text-ink-muted">
              {shownWarnings.map((warning) => (
                <li key={warning} className="flex gap-1.5">
                  <Info size={12} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />
                  <span className="min-w-0 break-words">{warning}</span>
                </li>
              ))}
            </ul>
            {hiddenWarnings > 0 && (
              <p className="mt-1.5 text-[11px] text-ink-muted">
                Showing the first {shownWarnings.length} warnings ({hiddenWarnings} more omitted).
              </p>
            )}
          </div>
        )}

        {result?.ok && result.entries.length > 0 && (
          <div className="min-w-0 overflow-hidden rounded-md border border-border-default">
            <div className="flex items-center justify-between gap-2 border-b border-border-default bg-subtle px-2.5 py-1.5">
              <span className="text-[11px] font-medium text-ink">Parsed variables</span>
              <span className="font-mono text-[10px] tabular-nums text-ink-muted">
                {result.stats.total} variables
              </span>
            </div>
            <div className="max-h-44 overflow-y-auto">
              <table className="w-full table-fixed text-left text-[11px]">
                <thead className="sticky top-0 bg-subtle text-ink-muted">
                  <tr>
                    <th className="px-2.5 py-1 font-medium">key</th>
                    <th className="w-[72px] px-2 py-1 font-medium">target</th>
                    <th className="w-[46px] px-2 py-1 font-medium">bytes</th>
                    <th
                      className="w-[90px] px-2.5 py-1 font-medium"
                      title="Exact base64 of the UTF-8 value with no added newline"
                    >
                      base64
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {result.entries.map((entry) => (
                    <tr key={entry.key} className="border-t border-border-default">
                      <td
                        className="max-w-0 truncate px-2.5 py-1 font-mono text-ink"
                        title={entry.key}
                      >
                        {entry.key}
                      </td>
                      <td className="px-2 py-1">
                        <span
                          className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-medium ${
                            entry.destination === "Secret"
                              ? "border-accent/30 bg-accent/10 text-accent"
                              : "border-border-default bg-subtle text-ink-muted"
                          }`}
                        >
                          {entry.destination}
                        </span>
                      </td>
                      <td className="px-2 py-1 font-mono tabular-nums text-ink-muted">
                        {entry.utf8Bytes}
                      </td>
                      <td
                        className="truncate px-2.5 py-1 font-mono tabular-nums text-ink-muted"
                        title={entry.base64 ?? undefined}
                      >
                        {entry.base64
                          ? `${entry.base64.slice(0, 16)}${entry.base64.length > 16 ? "…" : ""}${
                              entry.endsWithNewline ? " LF" : ""
                            }`
                          : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {result?.ok && result.secretChecks.length > 0 && (
          <p className="text-[11px] leading-relaxed text-ink-muted">
            Base64 uses the exact UTF-8 bytes with no trailing newline added.{" "}
            <code className="font-mono text-[11px]">printf %s</code> and{" "}
            <code className="font-mono text-[11px]">echo -n</code> match; plain{" "}
            <code className="font-mono text-[11px]">echo</code> appends{" "}
            <code className="font-mono text-[11px]">0a</code>, which breaks passwords and tokens.
          </p>
        )}

        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tool-output" className="font-medium text-ink">
            Kubernetes YAML
          </label>
          <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
            {outputText && <span>{formatBytes(result?.ok ? result.stats.outputBytes : 0)}</span>}
            <button
              type="button"
              disabled={!outputText}
              onClick={handleDownload}
              className="inline-flex items-center gap-1 rounded border border-border-default bg-surface px-2 py-0.5 font-sans text-[11px] font-medium text-ink transition-colors hover:border-accent disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Download size={12} strokeWidth={1.75} />
              Save .yaml
            </button>
          </div>
        </div>

        <textarea
          id="tool-output"
          readOnly
          value={outputText}
          spellCheck={false}
          placeholder="The ConfigMap, Secret, and optional Deployment snippet appear here..."
          className="ph-no-capture min-h-[260px] w-full min-w-0 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          data-ph-no-capture
        />

        <p className="text-[11px] leading-relaxed text-ink-muted">
          Apply with <code className="font-mono text-[11px]">kubectl apply -f</code>. The Deployment
          snippet uses a placeholder image, and base64 Secret data is shown as{" "}
          <code className="font-mono text-[11px]">data</code> after storage even when you author{" "}
          <code className="font-mono text-[11px]">stringData</code>.
        </p>
      </div>
    </ToolWorkspace>
  );
}
