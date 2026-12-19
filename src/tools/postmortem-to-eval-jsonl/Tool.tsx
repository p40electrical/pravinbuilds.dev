import { AlertTriangle, Download, FileText, Info, Upload } from "lucide-react";
import { type ChangeEvent, useCallback, useEffect, useRef, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { trackToolAction, trackToolExported } from "@/lib/analytics";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  convertPostmortemsToEvalJsonl,
  DEFAULT_OPTIONS,
  EVAL_FORMATS,
  type EvalConverterOptions,
  type EvalConvertResult,
  type EvalFormat,
  type EvalStats,
  type EvalWarning,
  SAMPLE_INPUT,
  TASK_MODES,
  type TaskMode,
} from "./logic";
import { meta } from "./meta";
import type { PostmortemWorkerResponse } from "./worker";

const WORKER_THRESHOLD_BYTES = 100_000;
const SHARE_HASH_LIMIT = 16_000;
const VISIBLE_WARNINGS = 5;

const fieldClass =
  "ph-no-capture w-full rounded-md border border-border-default bg-canvas px-2.5 py-2 text-xs text-ink placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const selectClass = `${fieldClass} pr-8`;
const checkClass =
  "inline-flex cursor-pointer select-none items-center gap-1.5 rounded border border-border-default bg-surface px-2 py-1 text-[11px] text-ink hover:border-accent";

interface SharedState {
  input?: string;
  options?: Partial<EvalConverterOptions>;
}

function mergeOptions(raw: Partial<EvalConverterOptions> | undefined): EvalConverterOptions {
  if (!raw || typeof raw !== "object") return DEFAULT_OPTIONS;
  return {
    format: EVAL_FORMATS.includes(raw.format as EvalFormat)
      ? (raw.format as EvalFormat)
      : DEFAULT_OPTIONS.format,
    taskMode: TASK_MODES.includes(raw.taskMode as TaskMode)
      ? (raw.taskMode as TaskMode)
      : DEFAULT_OPTIONS.taskMode,
    redactSensitive:
      typeof raw.redactSensitive === "boolean"
        ? raw.redactSensitive
        : DEFAULT_OPTIONS.redactSensitive,
    includeTimeline:
      typeof raw.includeTimeline === "boolean"
        ? raw.includeTimeline
        : DEFAULT_OPTIONS.includeTimeline,
    requireRootCause:
      typeof raw.requireRootCause === "boolean"
        ? raw.requireRootCause
        : DEFAULT_OPTIONS.requireRootCause,
  };
}

export default function Tool() {
  const [input, setInput] = useState("");
  const [options, setOptions] = useState<EvalConverterOptions>(DEFAULT_OPTIONS);
  const [output, setOutput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [stats, setStats] = useState<EvalStats | null>(null);
  const [warnings, setWarnings] = useState<EvalWarning[]>([]);
  const [isWorking, setIsWorking] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const workerRef = useRef<Worker | null>(null);
  const requestIdRef = useRef(0);

  const applyResult = useCallback((result: EvalConvertResult) => {
    setWarnings(result.warnings);
    if (result.ok) {
      setOutput(result.jsonl);
      setStats(result.stats);
      setError(null);
    } else {
      setOutput("");
      setStats(null);
      const loc = result.line ? ` (Line ${result.line}, Col ${result.column ?? 1})` : "";
      setError(`${result.error}${loc}`);
    }
  }, []);

  const execute = useCallback(
    (raw: string, nextOptions: EvalConverterOptions) => {
      if (!raw.trim()) {
        requestIdRef.current += 1;
        setIsWorking(false);
        setOutput("");
        setStats(null);
        setWarnings([]);
        setError(null);
        return;
      }

      if (raw.length > WORKER_THRESHOLD_BYTES && typeof Worker !== "undefined") {
        setIsWorking(true);
        const requestId = ++requestIdRef.current;
        if (!workerRef.current) {
          workerRef.current = new Worker(new URL("./worker.ts", import.meta.url), {
            type: "module",
          });
        }
        workerRef.current.onmessage = (event: MessageEvent<PostmortemWorkerResponse>) => {
          if (event.data.id !== requestIdRef.current) return;
          setIsWorking(false);
          applyResult(event.data.result);
        };
        workerRef.current.onerror = () => {
          setIsWorking(false);
          applyResult(convertPostmortemsToEvalJsonl(raw, nextOptions));
        };
        workerRef.current.postMessage({ id: requestId, raw, options: nextOptions });
        return;
      }

      requestIdRef.current += 1;
      setIsWorking(false);
      applyResult(convertPostmortemsToEvalJsonl(raw, nextOptions));
    },
    [applyResult],
  );

  useEffect(() => {
    return () => {
      workerRef.current?.terminate();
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
      const merged = mergeOptions(restored.options);
      setOptions(merged);
      if (typeof restored.input === "string") {
        setInput(restored.input);
        execute(restored.input, merged);
      }
    });
  }, [execute]);

  const updateOption = <Key extends keyof EvalConverterOptions>(
    key: Key,
    value: EvalConverterOptions[Key],
  ) => {
    const next = { ...options, [key]: value };
    setOptions(next);
    if (input.trim()) {
      execute(input, next);
    }
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const text = await file.text();
    setInput(text);
    trackToolAction(meta.slug, "upload");
    execute(text, options);
  };

  const handleDownloadJsonl = () => {
    if (!output) return;
    const blob = new Blob([output], { type: "application/x-ndjson;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `postmortem-evals-${options.format}.jsonl`;
    a.click();
    URL.revokeObjectURL(url);
    trackToolExported(meta.slug, "download", "jsonl");
  };

  const handleRun = () => {
    if (!input.trim()) {
      setError("Paste one or more Markdown incident postmortems first (Line 1, Col 1).");
      return;
    }
    execute(input, options);
  };

  const extraToolbar = (
    <>
      <input
        ref={fileInputRef}
        type="file"
        accept=".md,.markdown,.mdx,.txt"
        onChange={handleFileChange}
        className="ph-no-capture hidden"
        data-ph-no-capture
      />
      <button
        type="button"
        onClick={() => fileInputRef.current?.click()}
        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border-default bg-surface px-2.5 text-xs font-medium text-ink transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        <Upload size={14} strokeWidth={1.75} />
        Upload .md
      </button>
      <button
        type="button"
        disabled={!output}
        onClick={handleDownloadJsonl}
        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border-default bg-surface px-2.5 text-xs font-medium text-ink transition-colors hover:border-accent disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        <Download size={14} strokeWidth={1.75} />
        Download .jsonl
      </button>
    </>
  );

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel={isWorking ? "Converting..." : "Convert to JSONL"}
      outputText={output}
      error={error}
      chainTargets={meta.chainTargets}
      extraToolbar={extraToolbar}
      onRun={handleRun}
      onLoadExample={() => {
        setInput(SAMPLE_INPUT);
        execute(SAMPLE_INPUT, options);
      }}
      onClear={() => {
        requestIdRef.current += 1;
        setInput("");
        setOutput("");
        setStats(null);
        setWarnings([]);
        setError(null);
      }}
      onShareState={
        input.length <= SHARE_HASH_LIMIT
          ? async () => encodeStateToHash({ input, options })
          : undefined
      }
    >
      <div className="ph-no-capture flex min-w-0 flex-col gap-3" data-ph-no-capture>
        <div className="flex min-h-6 items-center justify-between gap-2 text-xs text-ink-muted">
          <label
            htmlFor="postmortem-input"
            className="inline-flex items-center gap-1.5 font-medium text-ink"
          >
            <FileText size={13} strokeWidth={1.75} />
            Incident Postmortem Markdown
          </label>
          <span className="font-mono text-[10px] tabular-nums">
            {input.length.toLocaleString()} chars
          </span>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="eval-format" className="text-[11px] font-medium text-ink">
              Eval JSONL format
            </label>
            <select
              id="eval-format"
              value={options.format}
              onChange={(event) => {
                updateOption("format", event.target.value as EvalFormat);
              }}
              className={selectClass}
              data-ph-no-capture
            >
              <option value="canonical">Canonical Agent Eval</option>
              <option value="openai">OpenAI Evals (item + sample)</option>
              <option value="promptfoo">Promptfoo (vars + assert)</option>
            </select>
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="task-mode" className="text-[11px] font-medium text-ink">
              Eval task focus
            </label>
            <select
              id="task-mode"
              value={options.taskMode}
              onChange={(event) => updateOption("taskMode", event.target.value as TaskMode)}
              className={selectClass}
              data-ph-no-capture
            >
              <option value="triage">Full Incident Triage</option>
              <option value="root-cause">Root-Cause Diagnosis</option>
              <option value="remediation">Remediation &amp; Actions</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          <label className={checkClass}>
            <input
              type="checkbox"
              checked={options.redactSensitive}
              onChange={(event) => updateOption("redactSensitive", event.target.checked)}
              className="accent-accent"
              data-ph-no-capture
            />
            <span>Mask secrets &amp; PII</span>
          </label>
          <label className={checkClass}>
            <input
              type="checkbox"
              checked={options.includeTimeline}
              onChange={(event) => updateOption("includeTimeline", event.target.checked)}
              className="accent-accent"
              data-ph-no-capture
            />
            <span>Include timeline</span>
          </label>
          <label className={checkClass}>
            <input
              type="checkbox"
              checked={options.requireRootCause}
              onChange={(event) => updateOption("requireRootCause", event.target.checked)}
              className="accent-accent"
              data-ph-no-capture
            />
            <span>Require root cause</span>
          </label>
        </div>

        <textarea
          id="postmortem-input"
          value={input}
          onChange={(event) => {
            const val = event.target.value;
            setInput(val);
            execute(val, options);
          }}
          spellCheck={false}
          placeholder="Paste one or more Markdown postmortems (YAML frontmatter or # Title + ## Summary, ## Symptoms, ## Timeline, ## Root Cause, ## Action Items)..."
          className="ph-no-capture min-h-[380px] w-full flex-1 resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-xs leading-5 text-ink placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          data-ph-no-capture
        />
      </div>

      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label
            htmlFor="tool-output"
            className="inline-flex items-center gap-1.5 font-medium text-ink"
          >
            Eval JSONL Output
          </label>
          {stats && (
            <span className="font-mono text-[10px] tabular-nums">
              {stats.caseCount} {stats.caseCount === 1 ? "case" : "cases"} · {stats.redactionCount}{" "}
              redacted · {stats.charCount.toLocaleString()} chars
            </span>
          )}
        </div>

        {warnings.length > 0 && (
          <div className="flex flex-col gap-1 rounded-md border border-accent/30 bg-accent/5 px-3 py-2 text-[11px] leading-relaxed text-ink">
            {warnings.slice(0, VISIBLE_WARNINGS).map((warning) => (
              <p
                key={`${warning.caseId}-${warning.line}-${warning.message}`}
                className="flex items-start gap-1.5"
              >
                <Info size={12} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />
                <span className="min-w-0 break-words">
                  <span className="font-mono">L{warning.line}</span>: {warning.message}
                </span>
              </p>
            ))}
            {warnings.length > VISIBLE_WARNINGS && (
              <p className="flex items-center gap-1.5 text-ink-muted">
                <AlertTriangle size={12} strokeWidth={1.75} />
                <span>+{warnings.length - VISIBLE_WARNINGS} more completeness warnings</span>
              </p>
            )}
          </div>
        )}

        <textarea
          id="tool-output"
          readOnly
          value={output}
          spellCheck={false}
          placeholder="One JSON eval case per line (.jsonl) will appear here..."
          className="ph-no-capture min-h-[420px] w-full flex-1 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[11px] leading-5 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          data-ph-no-capture
        />
      </div>
    </ToolWorkspace>
  );
}
