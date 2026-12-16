import { AlertTriangle, Download, Settings2, Upload } from "lucide-react";
import { type ChangeEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { trackToolAction, trackToolExported } from "@/lib/analytics";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  type AdditionalPropertiesMode,
  type AllOfMode,
  convertJsonSchemaToTs,
  DEFAULT_OPTIONS,
  type DeclarationStyle,
  type JsonSchemaToTsOptions,
  type JsonSchemaToTsResult,
  type ReadonlyMode,
  SAMPLE_INPUT,
  type SchemaConversionStats,
  type UnknownType,
} from "./logic";
import { meta } from "./meta";
import type { JsonSchemaWorkerResponse } from "./worker";

const WORKER_THRESHOLD_BYTES = 100_000;
const SHARE_HASH_LIMIT = 16_000;

interface SharedState {
  input?: string;
  options?: Partial<JsonSchemaToTsOptions>;
}

const fieldClass =
  "h-8 w-full rounded-md border border-border-default bg-surface px-2 font-mono text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const labelClass = "flex flex-col gap-1 text-[11px] font-medium text-ink-muted";
const checkClass =
  "inline-flex items-center gap-1.5 rounded border border-border-default bg-surface px-2 py-1 text-[11px] text-ink select-none cursor-pointer hover:border-accent";

export default function Tool() {
  const [input, setInput] = useState("");
  const [options, setOptions] = useState<JsonSchemaToTsOptions>(DEFAULT_OPTIONS);
  const [output, setOutput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [stats, setStats] = useState<SchemaConversionStats | null>(null);
  const [isWorking, setIsWorking] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const workerRef = useRef<Worker | null>(null);
  const requestIdRef = useRef(0);

  const applyResult = useCallback((result: JsonSchemaToTsResult) => {
    if (result.ok) {
      setOutput(result.code);
      setStats(result.stats);
      setError(null);
    } else {
      setOutput("");
      setStats(null);
      setError(result.error);
    }
  }, []);

  const execute = useCallback(
    (raw: string, nextOptions: JsonSchemaToTsOptions) => {
      if (raw.length > WORKER_THRESHOLD_BYTES && typeof Worker !== "undefined") {
        setIsWorking(true);
        const reqId = ++requestIdRef.current;
        if (!workerRef.current) {
          workerRef.current = new Worker(new URL("./worker.ts", import.meta.url), {
            type: "module",
          });
        }
        workerRef.current.onmessage = (event: MessageEvent<JsonSchemaWorkerResponse>) => {
          if (event.data.id !== requestIdRef.current) return;
          setIsWorking(false);
          applyResult(event.data.result);
        };
        workerRef.current.onerror = () => {
          setIsWorking(false);
          applyResult(convertJsonSchemaToTs(raw, nextOptions));
        };
        workerRef.current.postMessage({ id: reqId, raw, options: nextOptions });
        return;
      }

      setIsWorking(false);
      applyResult(convertJsonSchemaToTs(raw, nextOptions));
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
    setError(null);
    setIsWorking(false);
  }, []);

  const updateOption = <Key extends keyof JsonSchemaToTsOptions>(
    key: Key,
    value: JsonSchemaToTsOptions[Key],
  ) => {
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
    const blob = new Blob([output], { type: "text/typescript;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    const baseName = options.rootName
      .trim()
      .replace(/[^A-Za-z0-9_-]/g, "")
      .toLowerCase();
    link.download = `${baseName || "types"}.ts`;
    link.click();
    URL.revokeObjectURL(url);
    trackToolExported(meta.slug, "download", "ts");
  };

  const inputBytes = useMemo(() => (input ? new TextEncoder().encode(input).length : 0), [input]);

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel={isWorking ? "Generating…" : "Generate Types"}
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
      extraToolbar={
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border-default bg-surface px-2.5 text-xs text-ink">
            <Settings2 size={14} strokeWidth={1.75} className="text-ink-muted" />
            <select
              aria-label="Declaration style"
              value={options.declarationStyle}
              onChange={(event) =>
                updateOption("declarationStyle", event.target.value as DeclarationStyle)
              }
              className="bg-transparent text-xs text-ink focus-visible:outline-none"
            >
              <option value="interface">interface</option>
              <option value="type">type alias</option>
            </select>
          </label>
        </div>
      }
    >
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex min-h-6 items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="schema-input" className="font-medium text-ink">
            JSON Schema input (Draft-07 / 2020-12)
          </label>
          <span className="font-mono tabular-nums">{inputBytes} B</span>
        </div>

        <div
          className="ph-no-capture rounded-md border border-border-default bg-canvas p-3"
          data-ph-no-capture
        >
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className={labelClass}>
              Root type name (optional)
              <input
                type="text"
                value={options.rootName}
                onChange={(event) => updateOption("rootName", event.target.value)}
                spellCheck={false}
                placeholder="Uses schema.title or RootSchema"
                className={fieldClass}
              />
            </label>

            <label className={labelClass}>
              allOf composition
              <select
                value={options.allOfMode}
                onChange={(event) => updateOption("allOfMode", event.target.value as AllOfMode)}
                className={fieldClass}
              >
                <option value="merge">Merge object properties</option>
                <option value="intersection">TypeScript intersection (&amp;)</option>
              </select>
            </label>

            <label className={labelClass}>
              Additional properties
              <select
                value={options.additionalPropertiesMode}
                onChange={(event) =>
                  updateOption(
                    "additionalPropertiesMode",
                    event.target.value as AdditionalPropertiesMode,
                  )
                }
                className={fieldClass}
              >
                <option value="schema-only">Follow schema (default)</option>
                <option value="always-unknown">Index signature on open objects</option>
                <option value="ignore">Omit index signatures</option>
              </select>
            </label>

            <label className={labelClass}>
              Readonly &amp; unconstrained fallback
              <div className="grid grid-cols-2 gap-1.5">
                <select
                  aria-label="Readonly properties mode"
                  value={options.readonlyMode}
                  onChange={(event) =>
                    updateOption("readonlyMode", event.target.value as ReadonlyMode)
                  }
                  className={fieldClass}
                >
                  <option value="schema">readOnly from schema</option>
                  <option value="all">All readonly</option>
                  <option value="none">No readonly</option>
                </select>
                <select
                  aria-label="Fallback type for unconstrained schemas"
                  value={options.unknownType}
                  onChange={(event) =>
                    updateOption("unknownType", event.target.value as UnknownType)
                  }
                  className={fieldClass}
                >
                  <option value="unknown">unknown</option>
                  <option value="any">any</option>
                </select>
              </div>
            </label>
          </div>

          <div className="mt-2.5 flex flex-wrap gap-1.5">
            <label className={checkClass}>
              <input
                type="checkbox"
                checked={options.includeJsDoc}
                onChange={(event) => updateOption("includeJsDoc", event.target.checked)}
                className="accent-accent"
              />
              JSDoc comments
            </label>
            <label className={checkClass}>
              <input
                type="checkbox"
                checked={options.exportDeclarations}
                onChange={(event) => updateOption("exportDeclarations", event.target.checked)}
                className="accent-accent"
              />
              Export declarations
            </label>
            <label className={checkClass}>
              <input
                type="checkbox"
                checked={options.sortKeys}
                onChange={(event) => updateOption("sortKeys", event.target.checked)}
                className="accent-accent"
              />
              Sort properties
            </label>
            <label className={checkClass}>
              <input
                type="checkbox"
                checked={options.useArrayGeneric}
                onChange={(event) => updateOption("useArrayGeneric", event.target.checked)}
                className="accent-accent"
              />
              Use Array&lt;T&gt;
            </label>
          </div>

          <div className="mt-3 flex items-center justify-between gap-2 border-t border-border-default pt-2 text-[11px] text-ink-muted">
            <span>Supports $defs, definitions, $ref, oneOf, anyOf, allOf, and prefixItems.</span>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.schema.json,.txt,application/json,text/plain"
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
          id="schema-input"
          value={input}
          onChange={(event) => {
            setInput(event.target.value);
            resetResult();
          }}
          spellCheck={false}
          placeholder='{"$schema":"https://json-schema.org/draft/2020-12/schema","title":"User","type":"object","properties":{"id":{"type":"string"}}}'
          className="ph-no-capture min-h-[260px] w-full resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[13px] leading-6 text-ink outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[320px]"
          data-ph-no-capture
        />
      </div>

      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tool-output" className="font-medium text-ink">
            TypeScript interfaces &amp; types
          </label>
          <div className="flex items-center gap-2 font-mono tabular-nums">
            {stats && (
              <span className="hidden sm:inline">
                {stats.declarationCount} types · {stats.propertyCount} props · {stats.refCount} refs
                · {stats.unionCount} unions
              </span>
            )}
            <button
              type="button"
              disabled={!output}
              onClick={handleDownload}
              className="inline-flex items-center gap-1 rounded border border-border-default bg-surface px-2 py-0.5 font-sans text-[11px] font-medium text-ink transition-colors hover:border-accent disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Download size={12} strokeWidth={1.75} />
              Save .ts
            </button>
          </div>
        </div>

        {stats && stats.warnings.length > 0 && (
          <output className="flex items-start gap-2 rounded-md border border-border-default bg-subtle px-3 py-2 font-mono text-xs text-ink-muted">
            <AlertTriangle size={14} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />
            <span>{stats.warnings.join(" ")}</span>
          </output>
        )}

        <textarea
          id="tool-output"
          readOnly
          value={output}
          spellCheck={false}
          placeholder="Generated TypeScript interfaces and type aliases appear here."
          className="ph-no-capture min-h-[340px] w-full flex-1 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[13px] leading-6 text-ink outline-none placeholder:text-ink-muted sm:min-h-[420px]"
          data-ph-no-capture
        />
      </div>
    </ToolWorkspace>
  );
}
