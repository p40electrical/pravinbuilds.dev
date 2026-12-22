import { Download, Settings2, Upload } from "lucide-react";
import { type ChangeEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { trackToolAction, trackToolExported } from "@/lib/analytics";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  DEFAULT_OPTIONS,
  generateZodSchema,
  type JsonToZodOptions,
  type JsonToZodResult,
  type ObjectStrictness,
  SAMPLE_INPUT,
  type ZodGenerationStats,
  type ZodVersion,
} from "./logic";
import { meta } from "./meta";
import type { ZodWorkerResponse } from "./worker";

const WORKER_THRESHOLD_BYTES = 100_000;
const SHARE_HASH_LIMIT = 16_000;

interface SharedState {
  input?: string;
  options?: Partial<JsonToZodOptions>;
}

const fieldClass =
  "h-8 w-full rounded-md border border-border-default bg-surface px-2 font-mono text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const labelClass = "flex flex-col gap-1 text-[11px] font-medium text-ink-muted";
const checkClass =
  "inline-flex items-center gap-1.5 rounded border border-border-default bg-surface px-2 py-1 text-[11px] text-ink select-none cursor-pointer hover:border-accent";

export default function Tool() {
  const [input, setInput] = useState("");
  const [options, setOptions] = useState<JsonToZodOptions>(DEFAULT_OPTIONS);
  const [output, setOutput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [stats, setStats] = useState<ZodGenerationStats | null>(null);
  const [isWorking, setIsWorking] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const workerRef = useRef<Worker | null>(null);
  const requestIdRef = useRef(0);

  const applyResult = useCallback((result: JsonToZodResult) => {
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
    (raw: string, nextOptions: JsonToZodOptions) => {
      if (raw.length > WORKER_THRESHOLD_BYTES && typeof Worker !== "undefined") {
        setIsWorking(true);
        const reqId = ++requestIdRef.current;
        if (!workerRef.current) {
          workerRef.current = new Worker(new URL("./worker.ts", import.meta.url), {
            type: "module",
          });
        }
        workerRef.current.onmessage = (event: MessageEvent<ZodWorkerResponse>) => {
          if (event.data.id !== requestIdRef.current) return;
          setIsWorking(false);
          applyResult(event.data.result);
        };
        workerRef.current.onerror = () => {
          setIsWorking(false);
          applyResult(generateZodSchema(raw, nextOptions));
        };
        workerRef.current.postMessage({ id: reqId, raw, options: nextOptions });
        return;
      }

      setIsWorking(false);
      applyResult(generateZodSchema(raw, nextOptions));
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

  const updateOption = <Key extends keyof JsonToZodOptions>(
    key: Key,
    value: JsonToZodOptions[Key],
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
    link.download = `${options.schemaName.trim() || "schema"}.ts`;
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
      primaryLabel={isWorking ? "Generating…" : "Generate Schema"}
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
              aria-label="Zod version"
              value={options.zodVersion}
              onChange={(event) => updateOption("zodVersion", event.target.value as ZodVersion)}
              className="bg-transparent text-xs text-ink focus-visible:outline-none"
            >
              <option value="v3">Zod v3</option>
              <option value="v4">Zod v4</option>
            </select>
          </label>
        </div>
      }
    >
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex min-h-6 items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="json-input" className="font-medium text-ink">
            JSON input (single or multi-sample)
          </label>
          <span className="font-mono tabular-nums">{inputBytes} B</span>
        </div>

        <div
          className="ph-no-capture rounded-md border border-border-default bg-canvas p-3"
          data-ph-no-capture
        >
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className={labelClass}>
              Schema name
              <input
                type="text"
                value={options.schemaName}
                onChange={(event) => updateOption("schemaName", event.target.value)}
                spellCheck={false}
                placeholder="OrderResponseSchema"
                className={fieldClass}
              />
            </label>

            <label className={labelClass}>
              Unknown keys mode
              <select
                value={options.strictness}
                onChange={(event) =>
                  updateOption("strictness", event.target.value as ObjectStrictness)
                }
                className={fieldClass}
              >
                <option value="strict">Strict (reject extra keys)</option>
                <option value="strip">Strip (default Zod behavior)</option>
                <option value="passthrough">Passthrough (keep extra keys)</option>
              </select>
            </label>
          </div>

          <div className="mt-2.5 flex flex-wrap gap-1.5">
            <label className={checkClass}>
              <input
                type="checkbox"
                checked={options.detectFormats}
                onChange={(event) => updateOption("detectFormats", event.target.checked)}
                className="accent-accent"
              />
              Format checks
            </label>
            <label className={checkClass}>
              <input
                type="checkbox"
                checked={options.detectIntegers}
                onChange={(event) => updateOption("detectIntegers", event.target.checked)}
                className="accent-accent"
              />
              Detect .int()
            </label>
            <label className={checkClass}>
              <input
                type="checkbox"
                checked={options.detectEnums}
                onChange={(event) => updateOption("detectEnums", event.target.checked)}
                className="accent-accent"
              />
              Infer enums
            </label>
            <label className={checkClass}>
              <input
                type="checkbox"
                checked={options.hoistSubSchemas}
                onChange={(event) => updateOption("hoistSubSchemas", event.target.checked)}
                className="accent-accent"
              />
              Hoist sub-schemas
            </label>
            <label className={checkClass}>
              <input
                type="checkbox"
                checked={options.coercePrimitives}
                onChange={(event) => updateOption("coercePrimitives", event.target.checked)}
                className="accent-accent"
              />
              Coerce primitives
            </label>
            <label className={checkClass}>
              <input
                type="checkbox"
                checked={options.sortKeys}
                onChange={(event) => updateOption("sortKeys", event.target.checked)}
                className="accent-accent"
              />
              Sort keys
            </label>
            <label className={checkClass}>
              <input
                type="checkbox"
                checked={options.includeTypeExport}
                onChange={(event) => updateOption("includeTypeExport", event.target.checked)}
                className="accent-accent"
              />
              Export z.infer type
            </label>
          </div>

          <div className="mt-3 flex items-center justify-between gap-2 border-t border-border-default pt-2 text-[11px] text-ink-muted">
            <span>Paste one JSON object or multiple payloads back-to-back.</span>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.ndjson,.txt,application/json,text/plain"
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
          placeholder='{"id": "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d", "email": "ada@example.com"}'
          className="ph-no-capture min-h-[260px] w-full resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[13px] leading-6 text-ink outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[320px]"
          data-ph-no-capture
        />
      </div>

      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tool-output" className="font-medium text-ink">
            TypeScript Zod schema
          </label>
          <div className="flex items-center gap-2 font-mono tabular-nums">
            {stats && (
              <span className="hidden sm:inline">
                {stats.sampleCount} samples · {stats.propertyCount} props · {stats.optionalCount}{" "}
                opt · {stats.formatCount} formats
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

        <textarea
          id="tool-output"
          readOnly
          value={output}
          spellCheck={false}
          placeholder="The generated TypeScript Zod schema appears here."
          className="ph-no-capture min-h-[340px] w-full flex-1 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[13px] leading-6 text-ink outline-none placeholder:text-ink-muted sm:min-h-[420px]"
          data-ph-no-capture
        />
      </div>
    </ToolWorkspace>
  );
}
