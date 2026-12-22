import { AlertTriangle, Check, Copy, Download, Terminal, Upload } from "lucide-react";
import { type ChangeEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { trackToolAction, trackToolExported } from "@/lib/analytics";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  DEFAULT_OPTIONS,
  type FieldNamingMode,
  generateProtoSampleJson,
  type OneofMode,
  type ProtoConversionStats,
  type ProtoRpcSummary,
  type ProtoToJsonOptions,
  type ProtoToJsonResult,
  SAMPLE_PROTO,
  type ValueStyle,
} from "./logic";
import { meta } from "./meta";
import type { ProtoWorkerResponse } from "./worker";

const WORKER_THRESHOLD_BYTES = 100_000;
const SHARE_HASH_LIMIT = 16_000;

interface SharedState {
  input?: string;
  options?: Partial<ProtoToJsonOptions>;
}

const fieldClass =
  "h-8 w-full rounded-md border border-border-default bg-surface px-2 font-mono text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const labelClass = "flex flex-col gap-1 text-[11px] font-medium text-ink-muted";
const checkClass =
  "inline-flex items-center gap-1.5 rounded border border-border-default bg-surface px-2 py-1 text-[11px] text-ink select-none cursor-pointer hover:border-accent";

export default function Tool() {
  const [input, setInput] = useState("");
  const [options, setOptions] = useState<ProtoToJsonOptions>(DEFAULT_OPTIONS);
  const [output, setOutput] = useState("");
  const [grpcurlCommand, setGrpcurlCommand] = useState("");
  const [selectedMessage, setSelectedMessage] = useState("");
  const [availableMessages, setAvailableMessages] = useState<string[]>([]);
  const [availableRpcs, setAvailableRpcs] = useState<ProtoRpcSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [stats, setStats] = useState<ProtoConversionStats | null>(null);
  const [isWorking, setIsWorking] = useState(false);
  const [copiedCurl, setCopiedCurl] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const workerRef = useRef<Worker | null>(null);
  const requestIdRef = useRef(0);

  const applyResult = useCallback((result: ProtoToJsonResult) => {
    if (result.ok) {
      setOutput(result.json);
      setGrpcurlCommand(result.grpcurlCommand);
      setSelectedMessage(result.selectedMessage);
      setAvailableMessages(result.availableMessages);
      setAvailableRpcs(result.availableRpcs);
      setStats(result.stats);
      setError(null);
    } else {
      setOutput("");
      setGrpcurlCommand("");
      setSelectedMessage("");
      setAvailableMessages([]);
      setAvailableRpcs([]);
      setStats(null);
      setError(result.error);
    }
  }, []);

  const execute = useCallback(
    (raw: string, nextOptions: ProtoToJsonOptions) => {
      if (raw.length > WORKER_THRESHOLD_BYTES && typeof Worker !== "undefined") {
        setIsWorking(true);
        const reqId = ++requestIdRef.current;
        if (!workerRef.current) {
          workerRef.current = new Worker(new URL("./worker.ts", import.meta.url), {
            type: "module",
          });
        }
        workerRef.current.onmessage = (event: MessageEvent<ProtoWorkerResponse>) => {
          if (event.data.id !== requestIdRef.current) return;
          setIsWorking(false);
          applyResult(event.data.result);
        };
        workerRef.current.onerror = () => {
          setIsWorking(false);
          applyResult(generateProtoSampleJson(raw, nextOptions));
        };
        workerRef.current.postMessage({ id: reqId, raw, options: nextOptions });
        return;
      }

      setIsWorking(false);
      applyResult(generateProtoSampleJson(raw, nextOptions));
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
    setGrpcurlCommand("");
    setSelectedMessage("");
    setAvailableMessages([]);
    setAvailableRpcs([]);
    setStats(null);
    setError(null);
    setIsWorking(false);
  }, []);

  const updateOption = <Key extends keyof ProtoToJsonOptions>(
    key: Key,
    value: ProtoToJsonOptions[Key],
  ) => {
    const next = { ...options, [key]: value };
    if (key === "targetMessage") {
      next.targetRpc = "";
    } else if (key === "targetRpc" && value) {
      next.targetMessage = "";
    }
    setOptions(next);
    if (stats || error) execute(input, next);
  };

  const handleFileUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const nextOptions = { ...options, targetMessage: "", targetRpc: "" };
    setOptions(nextOptions);
    setInput(text);
    execute(text, nextOptions);
    trackToolAction(meta.slug, "upload");
    event.target.value = "";
  };

  const handleDownload = () => {
    if (!output) return;
    const blob = new Blob([output], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    const baseName = (selectedMessage || "sample").replace(/[^A-Za-z0-9_-]/g, "-").toLowerCase();
    link.download = `${baseName}.json`;
    link.click();
    URL.revokeObjectURL(url);
    trackToolExported(meta.slug, "download", "json");
  };

  const handleCopyCurl = async () => {
    if (!grpcurlCommand) return;
    await navigator.clipboard.writeText(grpcurlCommand);
    setCopiedCurl(true);
    setTimeout(() => setCopiedCurl(false), 1500);
  };

  const inputBytes = useMemo(() => (input ? new TextEncoder().encode(input).length : 0), [input]);

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel={isWorking ? "Generating…" : "Generate JSON"}
      outputText={output}
      error={error}
      chainTargets={meta.chainTargets}
      onRun={() => execute(input, options)}
      onLoadExample={() => {
        const nextOptions = { ...options, targetMessage: "", targetRpc: "" };
        setOptions(nextOptions);
        setInput(SAMPLE_PROTO);
        execute(SAMPLE_PROTO, nextOptions);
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
        <select
          aria-label="Field naming"
          value={options.fieldNaming}
          onChange={(event) => updateOption("fieldNaming", event.target.value as FieldNamingMode)}
          className="h-8 rounded-md border border-border-default bg-surface px-2.5 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <option value="camelCase">camelCase (ProtoJSON)</option>
          <option value="protoName">snake_case (proto name)</option>
        </select>
      }
    >
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex min-h-6 items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="proto-input" className="font-medium text-ink">
            Protobuf schema (.proto)
          </label>
          <span className="font-mono tabular-nums">{inputBytes} B</span>
        </div>

        <div
          className="ph-no-capture rounded-md border border-border-default bg-canvas p-3"
          data-ph-no-capture
        >
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className={labelClass}>
              Target message
              <select
                aria-label="Target message"
                value={options.targetMessage || selectedMessage}
                disabled={availableMessages.length === 0}
                onChange={(event) => updateOption("targetMessage", event.target.value)}
                className={fieldClass}
              >
                {availableMessages.length === 0 ? (
                  <option value="">Auto-detect after Run</option>
                ) : (
                  availableMessages.map((msgName) => (
                    <option key={msgName} value={msgName}>
                      {msgName}
                    </option>
                  ))
                )}
              </select>
            </label>

            <label className={labelClass}>
              Service RPC (for grpcurl)
              <select
                aria-label="Service RPC"
                value={options.targetRpc}
                disabled={availableRpcs.length === 0}
                onChange={(event) => updateOption("targetRpc", event.target.value)}
                className={fieldClass}
              >
                <option value="">
                  {availableRpcs.length === 0 ? "No service RPCs in schema" : "Auto-match request"}
                </option>
                {availableRpcs.map((rpc) => (
                  <option key={rpc.id} value={rpc.id}>
                    {rpc.label}
                  </option>
                ))}
              </select>
            </label>

            <label className={labelClass}>
              Sample value style
              <select
                value={options.valueStyle}
                onChange={(event) => updateOption("valueStyle", event.target.value as ValueStyle)}
                className={fieldClass}
              >
                <option value="realistic">Realistic test values</option>
                <option value="minimal">Minimal defaults (&quot;&quot;, 0, false)</option>
              </select>
            </label>

            <label className={labelClass}>
              oneof &amp; repeated items
              <div className="grid grid-cols-2 gap-1.5">
                <select
                  aria-label="oneof handling"
                  value={options.oneofMode}
                  onChange={(event) => updateOption("oneofMode", event.target.value as OneofMode)}
                  className={fieldClass}
                >
                  <option value="first">oneof: 1st branch</option>
                  <option value="all">oneof: all branches</option>
                </select>
                <select
                  aria-label="Repeated item count"
                  value={options.repeatedCount}
                  onChange={(event) =>
                    updateOption("repeatedCount", Number(event.target.value) as 1 | 2)
                  }
                  className={fieldClass}
                >
                  <option value={1}>1 item</option>
                  <option value={2}>2 items</option>
                </select>
              </div>
            </label>
          </div>

          <div className="mt-2.5 flex flex-wrap gap-1.5">
            <label className={checkClass}>
              <input
                type="checkbox"
                checked={options.int64AsString}
                onChange={(event) => updateOption("int64AsString", event.target.checked)}
                className="accent-accent"
              />
              int64 as string
            </label>
            <label className={checkClass}>
              <input
                type="checkbox"
                checked={options.enumsAsStrings}
                onChange={(event) => updateOption("enumsAsStrings", event.target.checked)}
                className="accent-accent"
              />
              Enums as names
            </label>
            <label className={checkClass}>
              <span className="text-ink-muted">Indent</span>
              <select
                aria-label="JSON indentation"
                value={options.indent}
                onChange={(event) =>
                  updateOption("indent", Number(event.target.value) as 0 | 2 | 4)
                }
                className="bg-transparent font-mono text-[11px] text-ink focus-visible:outline-none"
              >
                <option value={2}>2sp</option>
                <option value={4}>4sp</option>
                <option value={0}>min</option>
              </select>
            </label>
            <label className={checkClass}>
              <span className="text-ink-muted">Depth</span>
              <select
                aria-label="Max recursion depth"
                value={options.maxDepth}
                onChange={(event) => updateOption("maxDepth", Number(event.target.value))}
                className="bg-transparent font-mono text-[11px] text-ink focus-visible:outline-none"
              >
                <option value={2}>2</option>
                <option value={3}>3</option>
                <option value={5}>5</option>
              </select>
            </label>
          </div>

          <div className="mt-3 flex items-center justify-between gap-2 border-t border-border-default pt-2 text-[11px] text-ink-muted">
            <span>Supports Proto3/Proto2 messages, enums, maps, oneof, and google.protobuf.*.</span>
            <input
              ref={fileInputRef}
              type="file"
              accept=".proto,.txt,text/plain"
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
              Open .proto
            </button>
          </div>
        </div>

        <textarea
          id="proto-input"
          value={input}
          onChange={(event) => {
            setInput(event.target.value);
            resetResult();
          }}
          spellCheck={false}
          placeholder={
            'syntax = "proto3";\n\nmessage HelloRequest {\n  string user_id = 1;\n  int64 created_at_ms = 2;\n}'
          }
          className="ph-no-capture min-h-[260px] w-full resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[13px] leading-6 text-ink outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[320px]"
          data-ph-no-capture
        />
      </div>

      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tool-output" className="font-medium text-ink">
            Sample JSON payload {selectedMessage ? `(${selectedMessage})` : ""}
          </label>
          <div className="flex items-center gap-2 font-mono tabular-nums">
            {stats && (
              <span className="hidden sm:inline">
                {stats.messageCount} msgs · {stats.fieldCount} fields · {stats.outputBytes} B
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
          placeholder="Canonical Proto3 sample JSON appears here."
          className="ph-no-capture min-h-[280px] w-full flex-1 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[13px] leading-6 text-ink outline-none placeholder:text-ink-muted sm:min-h-[340px]"
          data-ph-no-capture
        />

        {grpcurlCommand && (
          <div
            className="ph-no-capture rounded-md border border-border-default bg-subtle p-2.5"
            data-ph-no-capture
          >
            <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px] text-ink-muted">
              <span className="inline-flex items-center gap-1 font-medium text-ink">
                <Terminal size={12} strokeWidth={1.75} className="text-accent" />
                Ready-to-run grpcurl command
              </span>
              <button
                type="button"
                onClick={handleCopyCurl}
                className="inline-flex items-center gap-1 rounded border border-border-default bg-surface px-2 py-0.5 font-sans text-[11px] font-medium text-ink transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                {copiedCurl ? (
                  <Check size={12} strokeWidth={1.75} className="text-success" />
                ) : (
                  <Copy size={12} strokeWidth={1.75} />
                )}
                {copiedCurl ? "Copied" : "Copy grpcurl"}
              </button>
            </div>
            <pre className="overflow-x-auto font-mono text-[11px] leading-relaxed text-ink-muted">
              <code>{grpcurlCommand}</code>
            </pre>
          </div>
        )}
      </div>
    </ToolWorkspace>
  );
}
