import { Download, Upload, WrapText } from "lucide-react";
import { type ChangeEvent, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { trackToolAction, trackToolExported } from "@/lib/analytics";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import { type FormatOptions, formatJson, SAMPLE_JSON } from "./logic";
import { meta } from "./meta";

const DEFAULT_OPTIONS: FormatOptions = { indent: 2, sortKeys: false };

interface CodePaneProps {
  id: string;
  label: string;
  value: string;
  placeholder: string;
  readOnly?: boolean;
  wrapLines: boolean;
  highlightLine?: number;
  headerRight?: ReactNode;
  surfaceClass: string;
  onChange?: (next: string) => void;
}

function CodePane({
  id,
  label,
  value,
  placeholder,
  readOnly = false,
  wrapLines,
  highlightLine,
  headerRight,
  surfaceClass,
  onChange,
}: CodePaneProps) {
  const gutterRef = useRef<HTMLDivElement>(null);
  const lineCount = Math.max(1, value ? value.split("\n").length : 1);

  const rangeText = (start: number, end: number) => {
    const out: number[] = [];
    for (let i = start; i <= end; i++) out.push(i);
    return out.join("\n");
  };

  const validHighlight =
    highlightLine !== undefined && highlightLine >= 1 && highlightLine <= lineCount
      ? highlightLine
      : undefined;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex min-h-6 items-center justify-between gap-2 text-xs text-ink-muted">
        <label htmlFor={id} className="font-medium text-ink">
          {label}
        </label>
        <div className="flex items-center gap-2 font-mono tabular-nums">{headerRight}</div>
      </div>

      <div
        className={`flex min-h-[340px] overflow-hidden rounded-md border focus-within:ring-2 focus-within:ring-accent sm:min-h-[400px] ${
          highlightLine ? "border-danger/60" : "border-border-default"
        } ${surfaceClass}`}
      >
        {!wrapLines && (
          <div
            ref={gutterRef}
            aria-hidden="true"
            className="w-11 shrink-0 select-none overflow-hidden whitespace-pre border-r border-border-default bg-subtle/70 py-3 pr-2 text-right font-mono text-xs leading-6 tabular-nums text-ink-muted"
          >
            {validHighlight ? (
              <>
                {validHighlight > 1 && <div>{rangeText(1, validHighlight - 1)}</div>}
                <div className="font-semibold text-danger">{validHighlight}</div>
                {validHighlight < lineCount && (
                  <div>{rangeText(validHighlight + 1, lineCount)}</div>
                )}
              </>
            ) : (
              <div>{rangeText(1, lineCount)}</div>
            )}
          </div>
        )}

        <textarea
          id={id}
          readOnly={readOnly}
          value={value}
          onChange={onChange ? (e) => onChange(e.target.value) : undefined}
          onScroll={(e) => {
            if (gutterRef.current) {
              gutterRef.current.scrollTop = e.currentTarget.scrollTop;
            }
          }}
          spellCheck={false}
          wrap={wrapLines ? "soft" : "off"}
          placeholder={placeholder}
          className="ph-no-capture min-h-[340px] w-full flex-1 resize-y bg-transparent p-3 font-mono text-[13px] leading-6 tabular-nums text-ink outline-none placeholder:text-ink-muted sm:min-h-[400px]"
          data-ph-no-capture
        />
      </div>
    </div>
  );
}

export default function Tool() {
  const [input, setInput] = useState("");
  const [output, setOutput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [errorLine, setErrorLine] = useState<number | undefined>(undefined);
  const [stats, setStats] = useState<{
    inputBytes: number;
    outputBytes: number;
    keyCount: number;
    lineCount: number;
  } | null>(null);
  const [options, setOptions] = useState<FormatOptions>(DEFAULT_OPTIONS);
  const [autoFormat, setAutoFormat] = useState(true);
  const [wrapLines, setWrapLines] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const execute = useCallback((raw: string, opts: FormatOptions) => {
    const res = formatJson(raw, opts);
    if (res.ok) {
      setOutput(res.data);
      setStats(res.stats);
      setError(null);
      setErrorLine(undefined);
    } else {
      setOutput("");
      setStats(null);
      setError(res.error);
      setErrorLine(res.line);
    }
  }, []);

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      setInput(chained);
      execute(chained, DEFAULT_OPTIONS);
      return;
    }
    decodeStateFromHash<{ input?: string; options?: FormatOptions }>().then((restored) => {
      if (restored?.input) {
        const nextOpts = restored.options || DEFAULT_OPTIONS;
        setInput(restored.input);
        setOptions(nextOpts);
        execute(restored.input, nextOpts);
      }
    });
  }, [execute]);

  const handleInputChange = (next: string) => {
    setInput(next);
    if (!next.trim()) {
      setOutput("");
      setStats(null);
      setError(null);
      setErrorLine(undefined);
      return;
    }
    if (autoFormat) {
      execute(next, options);
    }
  };

  const handleFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setInput(text);
    execute(text, options);
    trackToolAction(meta.slug, "upload");
    e.target.value = "";
  };

  const handleDownload = () => {
    if (!output) return;
    const blob = new Blob([output], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "formatted.json";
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
      primaryLabel="Format JSON"
      outputText={output}
      error={error}
      chainTargets={meta.chainTargets}
      onRun={() => execute(input, options)}
      onLoadExample={() => {
        setInput(SAMPLE_JSON);
        execute(SAMPLE_JSON, options);
      }}
      onClear={() => {
        setInput("");
        setOutput("");
        setStats(null);
        setError(null);
        setErrorLine(undefined);
      }}
      onShareState={async () => encodeStateToHash({ input, options })}
      extraToolbar={
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Indentation"
            value={options.indent}
            onChange={(e) => {
              const next = { ...options, indent: Number(e.target.value) as 0 | 2 | 4 };
              setOptions(next);
              if (input.trim()) execute(input, next);
            }}
            className="h-8 rounded-md border border-border-default bg-surface px-2.5 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <option value={2}>2 Spaces</option>
            <option value={4}>4 Spaces</option>
            <option value={0}>Minify</option>
          </select>

          <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-border-default bg-surface px-2.5 text-xs text-ink">
            <input
              type="checkbox"
              checked={options.sortKeys}
              onChange={(e) => {
                const next = { ...options, sortKeys: e.target.checked };
                setOptions(next);
                if (input.trim()) execute(input, next);
              }}
              className="accent-accent"
            />
            Sort keys
          </label>

          <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-border-default bg-surface px-2.5 text-xs text-ink">
            <input
              type="checkbox"
              checked={autoFormat}
              onChange={(e) => setAutoFormat(e.target.checked)}
              className="accent-accent"
            />
            Auto-format
          </label>

          <button
            type="button"
            aria-pressed={wrapLines}
            onClick={() => setWrapLines((prev) => !prev)}
            className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
              wrapLines
                ? "border-accent bg-accent/10 text-accent"
                : "border-border-default bg-surface text-ink hover:border-accent"
            }`}
          >
            <WrapText size={14} strokeWidth={1.75} />
            Wrap
          </button>
        </div>
      }
    >
      <CodePane
        id="json-input"
        label="Raw JSON"
        value={input}
        placeholder='{"paste": "json here"}'
        wrapLines={wrapLines}
        highlightLine={errorLine}
        surfaceClass="bg-canvas"
        onChange={handleInputChange}
        headerRight={
          <>
            {stats && <span>{stats.inputBytes} B</span>}
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json,text/plain"
              onChange={handleFileUpload}
              className="hidden ph-no-capture"
              data-ph-no-capture
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1 rounded border border-border-default bg-surface px-2 py-0.5 font-sans text-[11px] font-medium text-ink transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Upload size={12} strokeWidth={1.75} />
              Open .json
            </button>
          </>
        }
      />

      <CodePane
        id="json-output"
        label="Formatted Output"
        value={output}
        placeholder="Formatted JSON appears here..."
        readOnly
        wrapLines={wrapLines}
        surfaceClass="bg-subtle"
        headerRight={
          <>
            {stats && (
              <span>
                {stats.outputBytes} B · {stats.keyCount} keys · {stats.lineCount} lines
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
          </>
        }
      />
    </ToolWorkspace>
  );
}
