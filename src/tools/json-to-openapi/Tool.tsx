import { Code2, Download, Upload } from "lucide-react";
import { type ChangeEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { trackToolAction, trackToolExported } from "@/lib/analytics";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  buildSpecText,
  HTTP_METHODS,
  type HttpMethod,
  type OutputFormat,
  SAMPLE_INPUT,
  type SpecStats,
} from "./logic";
import { meta } from "./meta";

interface OperationState {
  method: HttpMethod;
  path: string;
  statusCode: number;
  title: string;
  apiVersion: string;
  serverUrl: string;
}

const DEFAULT_OPERATION: OperationState = {
  method: "get",
  path: "/api/v1/orders/{orderId}",
  statusCode: 200,
  title: "Legacy Orders API",
  apiVersion: "1.0.0",
  serverUrl: "https://api.example.com",
};

interface SharedState {
  input?: string;
  operation?: Partial<OperationState>;
  outputFormat?: OutputFormat;
}

const fieldClass =
  "h-8 w-full rounded-md border border-border-default bg-surface px-2 font-mono text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const labelClass = "flex flex-col gap-1 text-[11px] font-medium text-ink-muted";

export default function Tool() {
  const [input, setInput] = useState("");
  const [operation, setOperation] = useState<OperationState>(DEFAULT_OPERATION);
  const [outputFormat, setOutputFormat] = useState<OutputFormat>("yaml");
  const [output, setOutput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [stats, setStats] = useState<SpecStats | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const execute = useCallback(
    (raw: string, nextOperation: OperationState, nextFormat: OutputFormat) => {
      const built = buildSpecText(raw, { ...nextOperation, outputFormat: nextFormat });
      if (built.ok) {
        setOutput(built.text);
        setStats(built.stats);
        setError(null);
      } else {
        setOutput("");
        setStats(null);
        setError(built.error);
      }
    },
    [],
  );

  const resetResult = useCallback(() => {
    setOutput("");
    setStats(null);
    setError(null);
  }, []);

  const inputBytes = useMemo(() => (input ? new TextEncoder().encode(input).length : 0), [input]);

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      setInput(chained);
      execute(chained, DEFAULT_OPERATION, "yaml");
      return;
    }
    decodeStateFromHash<SharedState>().then((restored) => {
      if (!restored) return;
      const nextOperation = { ...DEFAULT_OPERATION, ...restored.operation };
      const nextFormat = restored.outputFormat ?? "yaml";
      setOperation(nextOperation);
      setOutputFormat(nextFormat);
      if (restored.input) {
        setInput(restored.input);
        execute(restored.input, nextOperation, nextFormat);
      }
    });
  }, [execute]);

  const handleFileUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setInput(text);
    execute(text, operation, outputFormat);
    trackToolAction(meta.slug, "upload");
    event.target.value = "";
  };

  const handleDownload = () => {
    if (!output) return;
    const extension = outputFormat === "yaml" ? "yaml" : "json";
    const blob = new Blob([output], {
      type: outputFormat === "yaml" ? "text/yaml;charset=utf-8" : "application/json;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `openapi.${extension}`;
    link.click();
    URL.revokeObjectURL(url);
    trackToolExported(meta.slug, "download", extension);
  };

  // Editing the operation re-runs only once a spec exists, so the visible document never lags the fields.
  const updateOperation = <Key extends keyof OperationState>(
    key: Key,
    value: OperationState[Key],
  ) => {
    const next = { ...operation, [key]: value };
    setOperation(next);
    if (stats || error) execute(input, next, outputFormat);
  };

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Generate Spec"
      outputText={output}
      error={error}
      onRun={() => execute(input, operation, outputFormat)}
      onLoadExample={() => {
        setInput(SAMPLE_INPUT);
        execute(SAMPLE_INPUT, operation, outputFormat);
      }}
      onClear={() => {
        setInput("");
        setOperation(DEFAULT_OPERATION);
        setOutputFormat("yaml");
        resetResult();
      }}
      onShareState={async () => encodeStateToHash({ input, operation, outputFormat })}
      extraToolbar={
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border-default bg-surface px-2.5 text-xs text-ink">
            <Code2 size={14} strokeWidth={1.75} className="text-ink-muted" />
            <select
              aria-label="Output format"
              value={outputFormat}
              onChange={(event) => {
                const next = event.target.value as OutputFormat;
                setOutputFormat(next);
                if (stats || error) execute(input, operation, next);
              }}
              className="bg-transparent text-xs text-ink focus-visible:outline-none"
            >
              <option value="yaml">YAML</option>
              <option value="json">JSON</option>
            </select>
          </label>
        </div>
      }
    >
      <div className="flex flex-col gap-2">
        <div className="flex min-h-6 items-center justify-between gap-2 text-xs text-ink-muted">
          <span className="font-medium text-ink">Operation &amp; samples</span>
          <span className="font-mono tabular-nums">{inputBytes} B</span>
        </div>

        <div
          className="ph-no-capture rounded-md border border-border-default bg-canvas p-3"
          data-ph-no-capture
        >
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className={labelClass}>
              Method
              <select
                value={operation.method}
                onChange={(event) => updateOperation("method", event.target.value as HttpMethod)}
                className={fieldClass}
              >
                {HTTP_METHODS.map((method) => (
                  <option key={method} value={method}>
                    {method.toUpperCase()}
                  </option>
                ))}
              </select>
            </label>

            <label className={labelClass}>
              Path
              <input
                type="text"
                value={operation.path}
                onChange={(event) => updateOperation("path", event.target.value)}
                spellCheck={false}
                className={fieldClass}
              />
            </label>

            <label className={labelClass}>
              Status code
              <input
                type="number"
                min={100}
                max={599}
                value={operation.statusCode}
                onChange={(event) =>
                  updateOperation("statusCode", Number.parseInt(event.target.value, 10) || 0)
                }
                className={fieldClass}
              />
            </label>

            <label className={labelClass}>
              API title
              <input
                type="text"
                value={operation.title}
                onChange={(event) => updateOperation("title", event.target.value)}
                className={fieldClass}
              />
            </label>

            <label className={labelClass}>
              Version
              <input
                type="text"
                value={operation.apiVersion}
                onChange={(event) => updateOperation("apiVersion", event.target.value)}
                className={fieldClass}
              />
            </label>

            <label className={labelClass}>
              Server URL
              <input
                type="text"
                value={operation.serverUrl}
                onChange={(event) => updateOperation("serverUrl", event.target.value)}
                spellCheck={false}
                className={fieldClass}
              />
            </label>
          </div>

          <div className="mt-3 flex items-center justify-between gap-2 border-t border-border-default pt-2 text-[11px] text-ink-muted">
            <span>One JSON body, or one captured response per line to merge samples.</span>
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
          placeholder='{"id": 1, "email": "ada@example.com", "createdAt": "2026-11-02T09:14:07Z"}'
          className="ph-no-capture min-h-[260px] w-full resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[13px] leading-6 text-ink outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[320px]"
          data-ph-no-capture
        />
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex min-h-6 items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tool-output" className="font-medium text-ink">
            OpenAPI 3.1 document
          </label>
          <div className="flex items-center gap-2 font-mono tabular-nums">
            {stats && (
              <span className="hidden sm:inline">
                {stats.sampleCount} samples · {stats.propertyCount} properties ·{" "}
                {stats.requiredCount} required
              </span>
            )}
            <button
              type="button"
              disabled={!output}
              onClick={handleDownload}
              className="inline-flex items-center gap-1 rounded border border-border-default bg-surface px-2 py-0.5 font-sans text-[11px] font-medium text-ink transition-colors hover:border-accent disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Download size={12} strokeWidth={1.75} />
              Save .{outputFormat}
            </button>
          </div>
        </div>

        <textarea
          id="tool-output"
          readOnly
          value={output}
          spellCheck={false}
          placeholder="The generated OpenAPI document appears here."
          className="ph-no-capture min-h-[260px] w-full resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[13px] leading-6 text-ink outline-none placeholder:text-ink-muted sm:min-h-[320px]"
          data-ph-no-capture
        />
      </div>
    </ToolWorkspace>
  );
}
