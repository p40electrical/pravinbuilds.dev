import { AlertTriangle, Download, Upload } from "lucide-react";
import { type ChangeEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { trackToolAction, trackToolExported } from "@/lib/analytics";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  DEFAULT_OPTIONS,
  type FinetuneIssue,
  type FinetuneOptions,
  type FinetuneResult,
  type FinetuneStats,
  formatFinetuneJsonl,
  type InputFormat,
  type OutputFormat,
  SAMPLE_CSV,
} from "./logic";
import { meta } from "./meta";
import type { FinetuneWorkerResponse } from "./worker";

const WORKER_THRESHOLD_CHARS = 100_000;
const SHARE_HASH_LIMIT = 16_000;
const VISIBLE_ISSUES = 6;

interface SharedState {
  input?: string;
  options?: Partial<FinetuneOptions>;
}

const selectClass =
  "h-8 w-full rounded-md border border-border-default bg-surface px-2 text-xs text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent";

const checkClass =
  "inline-flex items-center gap-1.5 rounded border border-border-default bg-surface px-2 py-1 text-[11px] text-ink select-none cursor-pointer hover:border-accent";

function formatNumber(value: number): string {
  return value.toLocaleString("en-US");
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function issueLocation(issue: FinetuneIssue): string {
  if (issue.line !== undefined) {
    return issue.column !== undefined ? `L${issue.line}:${issue.column}` : `L${issue.line}`;
  }
  if (issue.record !== undefined) return `#${issue.record}`;
  return "Input";
}

function downloadName(format: OutputFormat): string {
  if (format === "vertex-gemini") return "finetune-vertex.jsonl";
  if (format === "openai-prompt-completion") return "finetune-prompt-completion.jsonl";
  return "finetune-openai.jsonl";
}

export default function Tool() {
  const [input, setInput] = useState("");
  const [options, setOptions] = useState<FinetuneOptions>(DEFAULT_OPTIONS);
  const [output, setOutput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [stats, setStats] = useState<FinetuneStats | null>(null);
  const [issues, setIssues] = useState<FinetuneIssue[]>([]);
  const [isWorking, setIsWorking] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const workerRef = useRef<Worker | null>(null);
  const requestIdRef = useRef(0);

  const applyResult = useCallback((result: FinetuneResult) => {
    setStats(result.stats);
    setIssues(result.issues);
    if (result.ok) {
      setOutput(result.jsonl);
      setError(null);
    } else {
      setOutput("");
      setError(result.error);
    }
  }, []);

  const execute = useCallback(
    (raw: string, nextOptions: FinetuneOptions) => {
      if (raw.length > WORKER_THRESHOLD_CHARS && typeof Worker !== "undefined") {
        setIsWorking(true);
        const requestId = ++requestIdRef.current;
        if (!workerRef.current) {
          workerRef.current = new Worker(new URL("./worker.ts", import.meta.url), {
            type: "module",
          });
        }
        workerRef.current.onmessage = (event: MessageEvent<FinetuneWorkerResponse>) => {
          if (event.data.id !== requestIdRef.current) return;
          setIsWorking(false);
          applyResult(event.data.result);
        };
        workerRef.current.onerror = () => {
          setIsWorking(false);
          applyResult(formatFinetuneJsonl(raw, nextOptions));
        };
        workerRef.current.postMessage({ id: requestId, raw, options: nextOptions });
        return;
      }

      requestIdRef.current += 1;
      setIsWorking(false);
      applyResult(formatFinetuneJsonl(raw, nextOptions));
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
    requestIdRef.current += 1;
    setOutput("");
    setStats(null);
    setIssues([]);
    setError(null);
    setIsWorking(false);
  }, []);

  const updateOption = <Key extends keyof FinetuneOptions>(
    key: Key,
    value: FinetuneOptions[Key],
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
    const blob = new Blob([output], { type: "application/x-ndjson;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = downloadName(options.outputFormat);
    link.click();
    URL.revokeObjectURL(url);
    trackToolExported(meta.slug, "download", "jsonl");
  };

  const inputBytes = useMemo(() => (input ? new TextEncoder().encode(input).length : 0), [input]);

  const errorCount = issues.filter((issue) => issue.severity === "error").length;
  const warningCount = issues.filter((issue) => issue.severity === "warning").length;
  const visibleIssues = issues.slice(0, VISIBLE_ISSUES);
  const remainingIssues = Math.max(0, issues.length - visibleIssues.length);

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel={isWorking ? "Formatting…" : "Format JSONL"}
      outputText={output}
      error={error}
      chainTargets={meta.chainTargets}
      onRun={() => execute(input, options)}
      onLoadExample={() => {
        setInput(SAMPLE_CSV);
        setOptions((current) => ({ ...current, inputFormat: "auto" }));
        execute(SAMPLE_CSV, { ...options, inputFormat: "auto" });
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
    >
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex min-h-6 items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="finetune-input" className="font-medium text-ink">
            Conversation dataset input
          </label>
          <span className="font-mono tabular-nums">{formatBytes(inputBytes)}</span>
        </div>

        <div
          className="ph-no-capture rounded-md border border-border-default bg-canvas p-3"
          data-ph-no-capture
        >
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-1">
              <label htmlFor="input-format" className="text-[11px] font-medium text-ink">
                Input format
              </label>
              <select
                id="input-format"
                value={options.inputFormat}
                onChange={(event) => updateOption("inputFormat", event.target.value as InputFormat)}
                className={selectClass}
                data-ph-no-capture
              >
                <option value="auto">Auto-detect</option>
                <option value="csv">CSV / TSV / delimited</option>
                <option value="json-array">JSON array</option>
                <option value="jsonl">JSONL (one object per line)</option>
              </select>
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <label htmlFor="output-format" className="text-[11px] font-medium text-ink">
                Output fine-tuning format
              </label>
              <select
                id="output-format"
                value={options.outputFormat}
                onChange={(event) =>
                  updateOption("outputFormat", event.target.value as OutputFormat)
                }
                className={selectClass}
                data-ph-no-capture
              >
                <option value="openai-chat">OpenAI chat (messages)</option>
                <option value="vertex-gemini">Vertex AI Gemini (contents)</option>
                <option value="openai-prompt-completion">Prompt-completion</option>
              </select>
            </div>
          </div>

          <fieldset
            aria-label="Formatting options"
            className="m-0 mt-3 flex flex-wrap gap-x-2 gap-y-1.5 border-0 p-0"
          >
            <label className={checkClass} title="Trim leading and trailing whitespace in messages.">
              <input
                type="checkbox"
                checked={options.trimWhitespace}
                onChange={(event) => updateOption("trimWhitespace", event.target.checked)}
                className="accent-accent"
                data-ph-no-capture
              />
              Trim whitespace
            </label>
            <label
              className={checkClass}
              title="Drop empty system, user, or assistant turns instead of reporting an error."
            >
              <input
                type="checkbox"
                checked={options.dropEmptyTurns}
                onChange={(event) => updateOption("dropEmptyTurns", event.target.checked)}
                className="accent-accent"
                data-ph-no-capture
              />
              Drop empty turns
            </label>
            <label
              className={checkClass}
              title="Keep valid examples and list every skipped example with its line or number."
            >
              <input
                type="checkbox"
                checked={options.skipInvalid}
                onChange={(event) => updateOption("skipInvalid", event.target.checked)}
                className="accent-accent"
                data-ph-no-capture
              />
              Skip invalid examples
            </label>
            <label
              className={checkClass}
              title="Remove examples that repeat an earlier conversation exactly."
            >
              <input
                type="checkbox"
                checked={options.dedupe}
                onChange={(event) => updateOption("dedupe", event.target.checked)}
                className="accent-accent"
              />
              Remove duplicates
            </label>
          </fieldset>

          <div className="mt-3 flex items-center justify-between gap-2 border-t border-border-default pt-2 text-[11px] text-ink-muted">
            <span>
              Columns: system, user/assistant, prompt/completion, instruction/input/output,
              messages, or transcript. Text labels inside transcripts work too.
            </span>
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.tsv,.json,.jsonl,.txt,text/csv,text/plain,application/json"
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
              Open file
            </button>
          </div>
        </div>

        <textarea
          id="finetune-input"
          value={input}
          onChange={(event) => {
            setInput(event.target.value);
            resetResult();
          }}
          spellCheck={false}
          placeholder={
            'system,user,assistant\n"You are a terse assistant.","How do I reverse a list in Python?","Use my_list[::-1] or list(reversed(my_list))."'
          }
          className="ph-no-capture min-h-[300px] w-full resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[13px] leading-6 text-ink outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[380px]"
          data-ph-no-capture
        />
      </div>

      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tool-output" className="font-medium text-ink">
            Fine-tuning JSONL output
          </label>
          <div className="flex items-center gap-2 font-mono tabular-nums">
            {stats && stats.outputExamples > 0 && (
              <span className="hidden sm:inline">
                {formatNumber(stats.outputExamples)} examples · {formatNumber(stats.messages)} msgs
                · ~{formatNumber(stats.estimatedTokens)} tokens
              </span>
            )}
            <button
              type="button"
              disabled={!output}
              onClick={handleDownload}
              className="inline-flex items-center gap-1 rounded border border-border-default bg-surface px-2 py-0.5 font-sans text-[11px] font-medium text-ink transition-colors hover:border-accent disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Download size={12} strokeWidth={1.75} />
              Save .jsonl
            </button>
          </div>
        </div>

        {stats && output && (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              { label: "Examples", value: formatNumber(stats.outputExamples) },
              { label: "Messages", value: formatNumber(stats.messages) },
              { label: "Est. tokens", value: `~${formatNumber(stats.estimatedTokens)}` },
              { label: "Output", value: formatBytes(stats.outputBytes) },
            ].map((item) => (
              <div
                key={item.label}
                className="rounded-md border border-border-default bg-subtle px-2.5 py-1.5"
              >
                <div className="text-[10px] text-ink-muted">{item.label}</div>
                <div className="font-mono text-xs font-medium tabular-nums text-ink">
                  {item.value}
                </div>
              </div>
            ))}
          </div>
        )}

        {visibleIssues.length > 0 && (
          <div
            className="ph-no-capture rounded-md border border-border-default bg-subtle px-3 py-2"
            data-ph-no-capture
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted">
              <span className="inline-flex items-center gap-1.5 font-medium text-ink">
                <AlertTriangle
                  size={13}
                  strokeWidth={1.75}
                  className={errorCount > 0 ? "text-danger" : "text-accent"}
                />
                Validation issues
              </span>
              <span className="font-mono tabular-nums">
                {errorCount} {errorCount === 1 ? "error" : "errors"} · {warningCount}{" "}
                {warningCount === 1 ? "warning" : "warnings"}
              </span>
            </div>
            <ol className="mt-1.5 space-y-1.5">
              {visibleIssues.map((issue) => (
                <li
                  key={`${issue.severity}-${issue.record ?? "x"}-${issue.line ?? "x"}-${issue.message}`}
                  className="font-mono text-[11px] leading-5"
                >
                  <span
                    className={
                      issue.severity === "error"
                        ? "font-semibold text-danger"
                        : "font-semibold text-accent"
                    }
                  >
                    {issueLocation(issue)}
                  </span>{" "}
                  <span className="text-ink">{issue.message}</span>
                </li>
              ))}
            </ol>
            {remainingIssues > 0 && (
              <p className="mt-1.5 font-mono text-[11px] text-ink-muted">
                + {formatNumber(remainingIssues)} more {remainingIssues === 1 ? "issue" : "issues"}
              </p>
            )}
          </div>
        )}

        <textarea
          id="tool-output"
          readOnly
          value={output}
          spellCheck={false}
          placeholder="One fine-tuning JSON object per line appears here after Format JSONL."
          className="ph-no-capture min-h-[340px] w-full flex-1 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[13px] leading-6 text-ink outline-none placeholder:text-ink-muted sm:min-h-[420px]"
          data-ph-no-capture
        />
      </div>
    </ToolWorkspace>
  );
}
