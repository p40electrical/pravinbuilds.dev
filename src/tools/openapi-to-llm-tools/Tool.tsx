import { Code2, Download, FileJson, Info, Upload } from "lucide-react";
import { type ChangeEvent, useEffect, useMemo, useRef, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { trackToolAction, trackToolExported } from "@/lib/analytics";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  convertOpenApiToTools,
  DEFAULT_OPTIONS,
  HTTP_METHODS,
  type HttpMethod,
  PROVIDERS,
  type Provider,
  SAMPLE_SPEC,
  UI_METHODS,
} from "./logic";
import { meta } from "./meta";

interface SharedState {
  input?: string;
  provider?: Provider;
  methods?: HttpMethod[];
  tagInput?: string;
  strict?: boolean;
  compact?: boolean;
}

const PROVIDER_HINTS: Record<Provider, string> = {
  openai: 'Paste this array into "tools" in a /v1/chat/completions request.',
  "openai-responses": 'Paste this array into "tools" in a /v1/responses request.',
  anthropic: 'Paste this array into "tools" in a /v1/messages request.',
  gemini: "Paste this array into tools[0].functionDeclarations in a generateContent request.",
};

function isProvider(value: unknown): value is Provider {
  return PROVIDERS.some((entry) => entry.id === value);
}

export default function Tool() {
  const [input, setInput] = useState("");
  const [provider, setProvider] = useState<Provider>(DEFAULT_OPTIONS.provider);
  const [methods, setMethods] = useState<HttpMethod[]>([...DEFAULT_OPTIONS.methods]);
  const [tagInput, setTagInput] = useState("");
  const [strict, setStrict] = useState(false);
  const [compact, setCompact] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      setInput(chained);
      return;
    }
    decodeStateFromHash<SharedState>().then((restored) => {
      if (!restored) return;
      if (typeof restored.input === "string") setInput(restored.input);
      if (isProvider(restored.provider)) setProvider(restored.provider);
      if (Array.isArray(restored.methods)) {
        const valid = restored.methods.filter(
          (method): method is HttpMethod =>
            typeof method === "string" && (HTTP_METHODS as readonly string[]).includes(method),
        );
        if (valid.length > 0) setMethods(valid);
      }
      if (typeof restored.tagInput === "string") setTagInput(restored.tagInput);
      if (typeof restored.strict === "boolean") setStrict(restored.strict);
      if (typeof restored.compact === "boolean") setCompact(restored.compact);
    });
  }, []);

  const result = useMemo(() => {
    if (!input.trim()) return null;
    return convertOpenApiToTools(input, {
      provider,
      methods,
      includeTags: tagInput.split(","),
      strict,
      compact,
    });
  }, [input, provider, methods, tagInput, strict, compact]);

  const output = result?.ok ? result.text : "";
  const error = result && !result.ok ? result.error : runError;
  const stats = result?.ok ? result.stats : null;
  const warnings = result?.ok ? result.warnings : [];
  const inputBytes = useMemo(() => (input ? new TextEncoder().encode(input).length : 0), [input]);
  const strictAvailable = provider === "openai" || provider === "openai-responses";

  const toggleMethod = (method: HttpMethod) => {
    setRunError(null);
    setMethods((current) => {
      if (current.includes(method)) {
        if (current.length === 1) return current;
        return current.filter((item) => item !== method);
      }
      return UI_METHODS.filter((item) => item === method || current.includes(item));
    });
  };

  const handleFileUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setInput(text);
    setRunError(null);
    trackToolAction(meta.slug, "upload");
    event.target.value = "";
  };

  const handleDownload = () => {
    if (!output) return;
    const blob = new Blob([output], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${provider}-tools.json`;
    link.click();
    URL.revokeObjectURL(url);
    trackToolExported(meta.slug, "download", "json");
  };

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Convert"
      outputText={output}
      error={error}
      chainTargets={meta.chainTargets}
      onRun={() => {
        if (!input.trim()) {
          setRunError("Paste an OpenAPI spec in YAML or JSON first, or click Load Example.");
          return;
        }
        setRunError(null);
      }}
      onLoadExample={() => {
        setInput(SAMPLE_SPEC);
        setRunError(null);
      }}
      onClear={() => {
        setInput("");
        setProvider(DEFAULT_OPTIONS.provider);
        setMethods([...DEFAULT_OPTIONS.methods]);
        setTagInput("");
        setStrict(false);
        setCompact(false);
        setRunError(null);
      }}
      onShareState={async () =>
        encodeStateToHash({ input, provider, methods, tagInput, strict, compact })
      }
      extraToolbar={
        <label className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border-default bg-surface px-2.5 text-xs text-ink">
          <Code2 size={14} strokeWidth={1.75} className="text-ink-muted" />
          <select
            aria-label="Tool calling format"
            value={provider}
            onChange={(event) => {
              setProvider(event.target.value as Provider);
              setRunError(null);
            }}
            className="bg-transparent text-xs text-ink focus-visible:outline-none"
          >
            {PROVIDERS.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.label}
              </option>
            ))}
          </select>
        </label>
      }
    >
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex min-h-6 items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="openapi-input" className="font-medium text-ink">
            OpenAPI spec (YAML or JSON)
          </label>
          <span className="font-mono text-[11px] tabular-nums">{inputBytes} B</span>
        </div>

        <div
          className="ph-no-capture rounded-md border border-border-default bg-canvas p-3"
          data-ph-no-capture
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[11px] font-medium text-ink-muted">Methods</span>
            {UI_METHODS.map((method) => {
              const active = methods.includes(method);
              return (
                <button
                  key={method}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleMethod(method)}
                  className={`h-6 rounded border px-2 font-mono text-[10px] font-medium uppercase transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                    active
                      ? "border-accent bg-accent text-white"
                      : "border-border-default bg-surface text-ink-muted hover:border-accent hover:text-ink"
                  }`}
                >
                  {method}
                </button>
              );
            })}
          </div>

          <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-[11px] font-medium text-ink-muted">
              Only tags (comma-separated, blank = all)
              <input
                type="text"
                value={tagInput}
                onChange={(event) => {
                  setTagInput(event.target.value);
                  setRunError(null);
                }}
                placeholder="orders, customers"
                spellCheck={false}
                className="h-8 w-full rounded-md border border-border-default bg-surface px-2 font-mono text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              />
            </label>
            <div className="flex flex-col justify-end gap-1.5 pb-1">
              <label
                className={`flex items-center gap-2 text-xs ${
                  strictAvailable ? "text-ink" : "text-ink-muted"
                }`}
              >
                <input
                  type="checkbox"
                  checked={strict && strictAvailable}
                  disabled={!strictAvailable}
                  onChange={(event) => {
                    setStrict(event.target.checked);
                    setRunError(null);
                  }}
                  className="h-3.5 w-3.5 accent-accent disabled:opacity-50"
                />
                Strict mode (OpenAI only)
              </label>
              <label className="flex items-center gap-2 text-xs text-ink">
                <input
                  type="checkbox"
                  checked={compact}
                  onChange={(event) => {
                    setCompact(event.target.checked);
                    setRunError(null);
                  }}
                  className="h-3.5 w-3.5 accent-accent"
                />
                Compact descriptions
              </label>
            </div>
          </div>

          <div className="mt-3 flex items-center justify-between gap-2 border-t border-border-default pt-2 text-[11px] text-ink-muted">
            <span>Local $refs are inlined. x-llm-tool: false hides an operation.</span>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.yaml,.yml,application/json,text/yaml,application/yaml,text/plain"
              onChange={handleFileUpload}
              className="ph-no-capture hidden"
              data-ph-no-capture
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex shrink-0 items-center gap-1 rounded border border-border-default bg-surface px-2 py-0.5 font-sans text-[11px] font-medium text-ink transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Upload size={12} strokeWidth={1.75} />
              Open file
            </button>
          </div>
        </div>

        <textarea
          id="openapi-input"
          value={input}
          onChange={(event) => {
            setInput(event.target.value);
            setRunError(null);
          }}
          spellCheck={false}
          placeholder={
            "openapi: 3.0.3\ninfo:\n  title: Orders API\n  version: 1.0.0\npaths:\n  /orders:\n    get:\n      operationId: listOrders\n      ..."
          }
          className="ph-no-capture min-h-[300px] w-full resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[13px] leading-6 text-ink outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[380px]"
          data-ph-no-capture
        />
      </div>

      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex min-h-6 items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tool-output" className="font-medium text-ink">
            Tool definitions (JSON)
          </label>
          <div className="flex items-center gap-2 font-mono tabular-nums">
            {stats && (
              <span className="hidden sm:inline">
                {stats.toolCount} tool{stats.toolCount === 1 ? "" : "s"} · {stats.parameterCount}{" "}
                params · ~{stats.estimatedTokens} tokens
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

        {warnings.length > 0 && (
          <ul
            className="ph-no-capture space-y-1 rounded-md border border-border-default bg-subtle px-3 py-2 text-[11px] leading-relaxed text-ink-muted"
            data-ph-no-capture
          >
            {warnings.slice(0, 3).map((notice) => (
              <li key={notice} className="flex items-start gap-1.5">
                <Info size={12} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />
                <span className="min-w-0 break-words">{notice}</span>
              </li>
            ))}
            {warnings.length > 3 && (
              <li className="pl-[18px]">
                {warnings.length - 3} more notice{warnings.length - 3 === 1 ? "" : "s"} (kept in the
                skipped list below).
              </li>
            )}
            {result?.ok && result.skipped.length > 0 && (
              <li className="pl-[18px] font-mono text-[10px]">
                skipped:{" "}
                {result.skipped
                  .slice(0, 4)
                  .map((item) => `${item.method} ${item.path} (${item.reason})`)
                  .join(", ")}
                {result.skipped.length > 4 ? ` +${result.skipped.length - 4} more` : ""}
              </li>
            )}
          </ul>
        )}

        <textarea
          id="tool-output"
          readOnly
          value={output}
          spellCheck={false}
          placeholder="Tool definitions for the selected provider appear here."
          className="ph-no-capture min-h-[300px] w-full resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[13px] leading-6 text-ink outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[380px]"
          data-ph-no-capture
        />

        <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-ink-muted">
          <FileJson size={12} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />
          <span>
            {PROVIDER_HINTS[provider]}
            {stats && stats.filteredOut > 0
              ? ` ${stats.filteredOut} operation${stats.filteredOut === 1 ? "" : "s"} filtered out.`
              : ""}
          </span>
        </p>
      </div>
    </ToolWorkspace>
  );
}
