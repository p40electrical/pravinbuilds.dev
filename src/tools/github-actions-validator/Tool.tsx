import { AlertCircle, AlertTriangle, CheckCircle2, Upload } from "lucide-react";
import { type ChangeEvent, useCallback, useEffect, useRef, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { trackToolAction } from "@/lib/analytics";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import { SAMPLE_INPUT, validateWorkflow, type WorkflowIssue, type WorkflowStats } from "./logic";
import { meta } from "./meta";

const SHARE_HASH_LIMIT = 16_000;

interface SharedState {
  input?: string;
}

interface ValidationView {
  valid: boolean;
  issues: WorkflowIssue[];
  stats: WorkflowStats;
}

function lineStartOffset(text: string, line: number): number {
  const lines = text.split("\n");
  const clamped = Math.max(1, Math.min(line, lines.length));
  let offset = 0;
  for (let i = 0; i < clamped - 1; i++) offset += lines[i].length + 1;
  return offset;
}

export default function Tool() {
  const [input, setInput] = useState("");
  const [output, setOutput] = useState("");
  const [view, setView] = useState<ValidationView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [autoValidate, setAutoValidate] = useState(true);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const execute = useCallback((raw: string) => {
    if (!raw.trim()) {
      setOutput("");
      setView(null);
      setError(null);
      return;
    }
    const result = validateWorkflow(raw);
    if (result.ok) {
      setOutput(result.report);
      setView({ valid: result.valid, issues: result.issues, stats: result.stats });
      setError(null);
    } else {
      setOutput("");
      setView(null);
      setError(result.error);
    }
  }, []);

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      setInput(chained);
      execute(chained);
      return;
    }
    decodeStateFromHash<SharedState>().then((restored) => {
      if (!restored?.input) return;
      setInput(restored.input);
      execute(restored.input);
    });
  }, [execute]);

  const handleFileUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setInput(text);
    execute(text);
    trackToolAction(meta.slug, "upload");
    event.target.value = "";
  };

  const jumpToIssue = (issue: WorkflowIssue) => {
    const textarea = textareaRef.current;
    if (!textarea || issue.line === undefined) return;
    const start = lineStartOffset(input, issue.line) + Math.max(0, (issue.column ?? 1) - 1);
    const clamped = Math.min(start, input.length);
    textarea.focus();
    textarea.setSelectionRange(clamped, Math.min(clamped + 1, input.length));
  };

  const statusBanner = (() => {
    if (!view) return null;
    const { errorCount, warningCount, jobCount, stepCount, eventCount, lineCount, inputBytes } =
      view.stats;
    const summary = `${errorCount} error${errorCount === 1 ? "" : "s"} · ${warningCount} warning${warningCount === 1 ? "" : "s"} · ${jobCount} job${jobCount === 1 ? "" : "s"} · ${stepCount} step${stepCount === 1 ? "" : "s"} · ${eventCount} trigger${eventCount === 1 ? "" : "s"} · ${lineCount} line${lineCount === 1 ? "" : "s"} · ${inputBytes} B`;
    if (errorCount > 0) {
      return (
        <div
          data-ph-no-capture
          className="ph-no-capture flex flex-wrap items-start gap-2 rounded-md border border-danger/30 bg-danger/10 px-3 py-2.5 text-xs text-danger lg:col-span-2"
        >
          <AlertCircle size={15} strokeWidth={1.75} className="mt-0.5 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">
              {errorCount} error{errorCount === 1 ? "" : "s"} must be fixed before this workflow
              loads.
            </p>
            <p className="mt-0.5 font-mono tabular-nums">{summary}</p>
          </div>
        </div>
      );
    }
    if (warningCount > 0) {
      return (
        <div
          data-ph-no-capture
          className="ph-no-capture flex flex-wrap items-start gap-2 rounded-md border border-border-default bg-subtle px-3 py-2.5 text-xs text-ink lg:col-span-2"
        >
          <AlertTriangle size={15} strokeWidth={1.75} className="mt-0.5 shrink-0 text-ink-muted" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">
              Valid workflow with {warningCount} warning{warningCount === 1 ? "" : "s"}.
            </p>
            <p className="mt-0.5 font-mono tabular-nums text-ink-muted">{summary}</p>
          </div>
        </div>
      );
    }
    return (
      <div
        data-ph-no-capture
        className="ph-no-capture flex flex-wrap items-start gap-2 rounded-md border border-success/30 bg-success/10 px-3 py-2.5 text-xs text-success lg:col-span-2"
      >
        <CheckCircle2 size={15} strokeWidth={1.75} className="mt-0.5 shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="font-semibold">Valid GitHub Actions workflow.</p>
          <p className="mt-0.5 font-mono tabular-nums">{summary}</p>
        </div>
      </div>
    );
  })();

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Validate workflow"
      outputText={output}
      error={error}
      chainTargets={meta.chainTargets}
      onRun={() => execute(input)}
      onLoadExample={() => {
        setInput(SAMPLE_INPUT);
        execute(SAMPLE_INPUT);
      }}
      onClear={() => {
        setInput("");
        setOutput("");
        setView(null);
        setError(null);
      }}
      onShareState={
        input.length <= SHARE_HASH_LIMIT ? async () => encodeStateToHash({ input }) : undefined
      }
      extraToolbar={
        <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-border-default bg-surface px-2.5 text-xs text-ink">
          <input
            type="checkbox"
            checked={autoValidate}
            onChange={(event) => setAutoValidate(event.target.checked)}
            className="accent-accent"
          />
          Auto-validate
        </label>
      }
    >
      {statusBanner}

      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="workflow-input" className="font-medium text-ink">
            Workflow YAML (.github/workflows/*.yml)
          </label>
          <div className="flex items-center gap-2 font-mono tabular-nums">
            <span className="hidden sm:inline">{input.length} chars</span>
            <input
              ref={fileInputRef}
              type="file"
              accept=".yml,.yaml,text/yaml,text/plain"
              onChange={handleFileUpload}
              className="ph-no-capture hidden"
              data-ph-no-capture
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1 rounded border border-border-default bg-surface px-2 py-0.5 font-sans text-[11px] font-medium text-ink transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Upload size={12} strokeWidth={1.75} />
              Open .yml
            </button>
          </div>
        </div>

        <textarea
          ref={textareaRef}
          id="workflow-input"
          value={input}
          onChange={(event) => {
            const next = event.target.value;
            setInput(next);
            if (autoValidate) execute(next);
          }}
          spellCheck={false}
          placeholder={
            "name: CI\non:\n  push:\n    branches: [main]\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - run: npm test\n"
          }
          className="ph-no-capture min-h-[320px] w-full resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[13px] leading-6 text-ink outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[420px]"
          data-ph-no-capture
        />

        <p className="text-[11px] leading-relaxed text-ink-muted">
          Indent with spaces only. The validator parses a GitHub Actions YAML subset, so it runs
          entirely in this tab without calling GitHub.
        </p>
      </div>

      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tool-output" className="font-medium text-ink">
            Validation report
          </label>
          <span className="font-mono tabular-nums">line, col · path · fix</span>
        </div>

        <textarea
          id="tool-output"
          readOnly
          value={output}
          spellCheck={false}
          placeholder="Errors and warnings with line numbers, columns, paths, and fixes appear here."
          className="ph-no-capture min-h-[320px] w-full flex-1 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[13px] leading-6 text-ink outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[420px]"
          data-ph-no-capture
        />
      </div>

      {view && view.issues.length > 0 && (
        <div data-ph-no-capture className="ph-no-capture flex min-w-0 flex-col gap-2 lg:col-span-2">
          <div className="flex min-h-6 items-center justify-between gap-2 text-xs text-ink-muted">
            <span className="font-medium text-ink">Issues ({view.issues.length})</span>
            <span>Click an issue with a line number to jump to it</span>
          </div>
          <ul className="max-h-80 divide-y divide-border-default overflow-y-auto rounded-md border border-border-default bg-subtle">
            {view.issues.map((issue) => (
              <li
                key={`${issue.code}-${issue.line ?? "x"}-${issue.column ?? "x"}-${issue.path ?? ""}-${issue.message}`}
              >
                <button
                  type="button"
                  onClick={() => jumpToIssue(issue)}
                  disabled={issue.line === undefined}
                  className="flex w-full flex-col gap-1 px-3 py-2 text-left transition-colors hover:bg-surface disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
                >
                  <span className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums text-ink-muted">
                    <span
                      className={
                        issue.severity === "error"
                          ? "inline-flex items-center gap-1 rounded border border-danger/30 bg-danger/10 px-1.5 py-0.5 font-sans font-medium text-danger"
                          : "inline-flex items-center gap-1 rounded border border-border-default bg-surface px-1.5 py-0.5 font-sans font-medium text-ink-muted"
                      }
                    >
                      {issue.severity === "error" ? "ERROR" : "WARNING"}
                    </span>
                    <span>
                      {issue.line !== undefined
                        ? `line ${issue.line}${issue.column !== undefined ? `, col ${issue.column}` : ""}`
                        : "workflow"}
                    </span>
                    {issue.path && <span className="truncate">({issue.path})</span>}
                    <span className="ml-auto">{issue.code}</span>
                  </span>
                  <span className="text-xs leading-relaxed text-ink">{issue.message}</span>
                  {issue.hint && (
                    <span className="text-xs leading-relaxed text-ink-muted">
                      Fix: {issue.hint}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </ToolWorkspace>
  );
}
