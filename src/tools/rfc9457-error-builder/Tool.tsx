import { AlertTriangle, Braces, CheckCircle2, Info, Plus, Send, X, XCircle } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  buildProblem,
  type ExtensionKind,
  emptyProblemInput,
  PROBLEM_PRESETS,
  type ProblemInput,
  type ProblemIssue,
} from "./logic";
import { meta } from "./meta";

const EXTENSION_KINDS: ExtensionKind[] = ["string", "number", "boolean", "object", "array"];

let rowSequence = 0;
function nextRowId(): string {
  rowSequence += 1;
  return `row-${Date.now().toString(36)}-${rowSequence}`;
}

function withRowIds(input: ProblemInput): ProblemInput {
  return {
    ...input,
    errors: input.errors.map((row) => ({ ...row, id: row.id ?? nextRowId() })),
    extensions: input.extensions.map((row) => ({ ...row, id: row.id ?? nextRowId() })),
  };
}

function issueStyles(level: ProblemIssue["level"]): string {
  if (level === "error") return "border-danger/30 bg-danger/10 text-danger";
  if (level === "warning") return "border-accent/30 bg-accent/5 text-ink";
  return "border-border-default bg-subtle text-ink-muted";
}

function IssueIcon({ level }: { level: ProblemIssue["level"] }) {
  if (level === "error") {
    return <XCircle size={13} strokeWidth={1.75} className="mt-0.5 shrink-0" />;
  }
  if (level === "warning") {
    return <AlertTriangle size={13} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />;
  }
  return <Info size={13} strokeWidth={1.75} className="mt-0.5 shrink-0" />;
}

const fieldClass =
  "ph-no-capture h-9 w-full rounded-md border border-border-default bg-canvas px-2.5 font-mono text-[12px] text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const labelClass = "text-[11px] font-medium text-ink";

export default function Tool() {
  const [input, setInput] = useState<ProblemInput>(() => withRowIds(emptyProblemInput()));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      try {
        const parsed = JSON.parse(chained) as Record<string, unknown>;
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          const extensions = Object.entries(parsed)
            .filter(
              ([key]) => !["type", "title", "status", "detail", "instance", "errors"].includes(key),
            )
            .map(([name, value]) => ({
              name,
              kind: (Array.isArray(value)
                ? "array"
                : typeof value === "number"
                  ? "number"
                  : typeof value === "boolean"
                    ? "boolean"
                    : typeof value === "object" && value !== null
                      ? "object"
                      : "string") as ExtensionKind,
              value: typeof value === "string" ? value : JSON.stringify(value),
            }));
          setInput(
            withRowIds({
              type: typeof parsed.type === "string" ? parsed.type : "",
              title: typeof parsed.title === "string" ? parsed.title : "",
              status: typeof parsed.status === "number" ? String(parsed.status) : "",
              detail: typeof parsed.detail === "string" ? parsed.detail : "",
              instance: typeof parsed.instance === "string" ? parsed.instance : "",
              extensions,
              errorsEnabled: false,
              errors: [],
            }),
          );
        }
      } catch {
        setError("The chained input is not a JSON object, so no fields were filled.");
      }
    } else {
      decodeStateFromHash<ProblemInput>().then((restored) => {
        if (restored && typeof restored === "object") {
          setInput(withRowIds({ ...emptyProblemInput(), ...restored }));
        }
      });
    }
  }, []);

  const build = useMemo(() => buildProblem(input), [input]);

  const outputText = build.ok ? build.body : "";

  const update = <K extends keyof ProblemInput>(key: K, value: ProblemInput[K]) => {
    setInput((current) => ({ ...current, [key]: value }));
    setError(null);
  };

  const updateError = (index: number, key: "detail" | "pointer" | "parameter", value: string) => {
    setInput((current) => ({
      ...current,
      errors: current.errors.map((row, rowIndex) =>
        rowIndex === index ? { ...row, [key]: value } : row,
      ),
    }));
  };

  const updateExtension = (index: number, key: "name" | "kind" | "value", value: string) => {
    setInput((current) => ({
      ...current,
      extensions: current.extensions.map((row, rowIndex) =>
        rowIndex === index ? { ...row, [key]: value } : row,
      ),
    }));
  };

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Build body"
      outputText={outputText}
      error={error}
      chainTargets={meta.chainTargets}
      onRun={() => {
        if (!build.ok) {
          setError("Fix the errors listed on the right before you copy this body.");
          return;
        }
        setError(null);
      }}
      onLoadExample={() => {
        setInput(withRowIds(PROBLEM_PRESETS[0].input));
        setError(null);
      }}
      onClear={() => {
        setInput(withRowIds(emptyProblemInput()));
        setError(null);
      }}
      onShareState={async () => encodeStateToHash(input)}
    >
      <div className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-ink">Presets</span>
          <div className="flex flex-wrap gap-1.5">
            {PROBLEM_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                title={preset.description}
                onClick={() => {
                  setInput(withRowIds(preset.input));
                  setError(null);
                }}
                className="inline-flex h-7 items-center rounded-md border border-border-default bg-surface px-2 text-[11px] font-medium text-ink transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-[92px_1fr]">
          <label className="flex min-w-0 flex-col gap-1">
            <span className={labelClass}>status</span>
            <input
              id="problem-status"
              inputMode="numeric"
              value={input.status}
              onChange={(event) => update("status", event.target.value)}
              placeholder="422"
              className={fieldClass}
              data-ph-no-capture
            />
          </label>
          <label className="flex min-w-0 flex-col gap-1">
            <span className={labelClass}>type (URI reference)</span>
            <input
              id="problem-type"
              value={input.type}
              onChange={(event) => update("type", event.target.value)}
              spellCheck={false}
              placeholder="https://api.example.com/problems/validation-error"
              className={fieldClass}
              data-ph-no-capture
            />
          </label>
        </div>

        <label className="flex min-w-0 flex-col gap-1">
          <span className={labelClass}>title (summary of the problem type)</span>
          <input
            id="problem-title"
            value={input.title}
            onChange={(event) => update("title", event.target.value)}
            placeholder="Your request is not valid."
            className={fieldClass}
            data-ph-no-capture
          />
        </label>

        <label className="flex min-w-0 flex-col gap-1">
          <span className={labelClass}>detail (this occurrence only)</span>
          <textarea
            id="problem-detail"
            value={input.detail}
            onChange={(event) => update("detail", event.target.value)}
            rows={2}
            placeholder="The age field must be a positive integer."
            className="ph-no-capture w-full resize-y rounded-md border border-border-default bg-canvas p-2.5 font-mono text-[12px] leading-5 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            data-ph-no-capture
          />
        </label>

        <label className="flex min-w-0 flex-col gap-1">
          <span className={labelClass}>instance (URI reference for this occurrence)</span>
          <input
            id="problem-instance"
            value={input.instance}
            onChange={(event) => update("instance", event.target.value)}
            spellCheck={false}
            placeholder="/requests/8f21c7a4"
            className={fieldClass}
            data-ph-no-capture
          />
        </label>

        <section className="flex min-w-0 flex-col gap-2 rounded-md border border-border-default p-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-medium text-ink">
              <Braces size={13} strokeWidth={1.75} className="text-accent" />
              Validation errors
            </span>
            <label className="flex items-center gap-1.5 text-[11px] text-ink-muted">
              <input
                type="checkbox"
                checked={input.errorsEnabled}
                onChange={(event) => update("errorsEnabled", event.target.checked)}
                className="h-3.5 w-3.5 accent-accent"
                data-ph-no-capture
              />
              add errors[]
            </label>
          </div>

          {input.errorsEnabled && (
            <>
              <div className="flex flex-col gap-1.5">
                {input.errors.map((row, index) => (
                  <div
                    key={row.id}
                    className="ph-no-capture flex min-w-0 flex-col gap-1 rounded border border-border-default bg-subtle p-1.5"
                    data-ph-no-capture
                  >
                    <div className="flex min-w-0 items-center gap-1.5">
                      <input
                        aria-label={`Error ${index + 1} JSON Pointer`}
                        value={row.pointer}
                        onChange={(event) => updateError(index, "pointer", event.target.value)}
                        spellCheck={false}
                        placeholder="#/profile/color"
                        className="h-7 min-w-0 flex-1 rounded border border-border-default bg-canvas px-2 font-mono text-[11px] text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                        data-ph-no-capture
                      />
                      <input
                        aria-label={`Error ${index + 1} parameter name`}
                        value={row.parameter}
                        onChange={(event) => updateError(index, "parameter", event.target.value)}
                        spellCheck={false}
                        placeholder="parameter"
                        className="h-7 w-24 shrink-0 rounded border border-border-default bg-canvas px-2 font-mono text-[11px] text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:w-28"
                        data-ph-no-capture
                      />
                      <button
                        type="button"
                        aria-label={`Remove error ${index + 1}`}
                        onClick={() =>
                          update(
                            "errors",
                            input.errors.filter((_, rowIndex) => rowIndex !== index),
                          )
                        }
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded border border-transparent text-ink-muted transition-colors hover:border-border-default hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                      >
                        <X size={13} strokeWidth={1.75} />
                      </button>
                    </div>
                    <input
                      aria-label={`Error ${index + 1} detail`}
                      value={row.detail}
                      onChange={(event) => updateError(index, "detail", event.target.value)}
                      placeholder="must be 'green', 'red' or 'blue'"
                      className="h-7 w-full rounded border border-border-default bg-canvas px-2 font-mono text-[11px] text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                      data-ph-no-capture
                    />
                  </div>
                ))}
              </div>
              <button
                type="button"
                onClick={() =>
                  update("errors", [
                    ...input.errors,
                    { id: nextRowId(), detail: "", pointer: "", parameter: "" },
                  ])
                }
                className="inline-flex h-7 w-fit items-center gap-1 rounded-md border border-border-default bg-surface px-2 text-[11px] font-medium text-ink transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <Plus size={12} strokeWidth={1.75} />
                Add field error
              </button>
            </>
          )}
        </section>

        <section className="flex min-w-0 flex-col gap-2 rounded-md border border-border-default p-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-medium text-ink">
              <Plus size={13} strokeWidth={1.75} className="text-accent" />
              Extension members
            </span>
            <span className="font-mono text-[10px] text-ink-muted">
              {input.extensions.length} row{input.extensions.length === 1 ? "" : "s"}
            </span>
          </div>

          {input.extensions.map((row, index) => (
            <div
              key={row.id}
              className="ph-no-capture flex min-w-0 flex-col gap-1 rounded border border-border-default bg-subtle p-1.5"
              data-ph-no-capture
            >
              <div className="flex min-w-0 items-center gap-1.5">
                <input
                  aria-label={`Extension ${index + 1} name`}
                  value={row.name}
                  onChange={(event) => updateExtension(index, "name", event.target.value)}
                  spellCheck={false}
                  placeholder="balance"
                  className="h-7 min-w-0 flex-1 rounded border border-border-default bg-canvas px-2 font-mono text-[11px] text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  data-ph-no-capture
                />
                <select
                  aria-label={`Extension ${index + 1} type`}
                  value={row.kind}
                  onChange={(event) => updateExtension(index, "kind", event.target.value)}
                  className="h-7 w-[86px] shrink-0 rounded border border-border-default bg-canvas px-1 font-mono text-[11px] text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  data-ph-no-capture
                >
                  {EXTENSION_KINDS.map((kind) => (
                    <option key={kind} value={kind}>
                      {kind}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  aria-label={`Remove extension ${index + 1}`}
                  onClick={() =>
                    update(
                      "extensions",
                      input.extensions.filter((_, rowIndex) => rowIndex !== index),
                    )
                  }
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded border border-transparent text-ink-muted transition-colors hover:border-border-default hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <X size={13} strokeWidth={1.75} />
                </button>
              </div>
              {row.kind === "object" || row.kind === "array" ? (
                <textarea
                  aria-label={`Extension ${index + 1} JSON value`}
                  value={row.value}
                  onChange={(event) => updateExtension(index, "value", event.target.value)}
                  spellCheck={false}
                  rows={2}
                  placeholder={row.kind === "array" ? '["a", "b"]' : '{"limit": 50}'}
                  className="w-full resize-y rounded border border-border-default bg-canvas p-1.5 font-mono text-[11px] leading-5 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  data-ph-no-capture
                />
              ) : (
                <input
                  aria-label={`Extension ${index + 1} value`}
                  value={row.value}
                  onChange={(event) => updateExtension(index, "value", event.target.value)}
                  spellCheck={false}
                  placeholder={
                    row.kind === "number" ? "30" : row.kind === "boolean" ? "true" : "value"
                  }
                  className="h-7 w-full rounded border border-border-default bg-canvas px-2 font-mono text-[11px] text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  data-ph-no-capture
                />
              )}
            </div>
          ))}

          <button
            type="button"
            onClick={() =>
              update("extensions", [
                ...input.extensions,
                { id: nextRowId(), name: "", kind: "string", value: "" },
              ])
            }
            className="inline-flex h-7 w-fit items-center gap-1 rounded-md border border-border-default bg-surface px-2 text-[11px] font-medium text-ink transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <Plus size={12} strokeWidth={1.75} />
            Add extension
          </button>
        </section>
      </div>

      <div className="flex min-w-0 flex-col gap-3">
        <output
          className="ph-no-capture flex items-start gap-2 rounded-md border border-border-default bg-subtle px-3 py-2.5 text-xs text-ink"
          data-ph-no-capture
        >
          <span className="mt-0.5 shrink-0 rounded bg-accent/10 p-1 text-accent">
            {build.ok ? (
              <CheckCircle2 size={12} strokeWidth={1.75} />
            ) : (
              <AlertTriangle size={12} strokeWidth={1.75} />
            )}
          </span>
          <span className="min-w-0">
            <span className="block font-medium">
              {build.ok ? "Valid problem details object" : "This body would be invalid"}
            </span>
            <span className="mt-0.5 block leading-relaxed text-ink-muted">{build.summary}</span>
          </span>
        </output>

        <div className="flex min-w-0 flex-wrap items-center gap-1.5 rounded-md border border-border-default bg-surface px-2.5 py-2">
          <Send size={12} strokeWidth={1.75} className="text-accent" />
          <span className="text-[11px] text-ink-muted">Response header</span>
          <code className="rounded bg-subtle px-1.5 py-0.5 font-mono text-[11px] text-ink">
            Content-Type: application/problem+json
          </code>
        </div>

        {build.issues.length > 0 && (
          <div className="flex max-h-56 flex-col gap-1.5 overflow-y-auto">
            {build.issues.map((issue) => (
              <div
                key={`${issue.code}-${issue.level}-${issue.message}`}
                className={`flex items-start gap-1.5 rounded-md border px-2.5 py-1.5 text-[11px] leading-relaxed ${issueStyles(issue.level)}`}
              >
                <IssueIcon level={issue.level} />
                <span className="min-w-0">{issue.message}</span>
              </div>
            ))}
          </div>
        )}

        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tool-output" className="font-medium text-ink">
            Problem details body (JSON)
          </label>
          <span className="font-mono text-[10px] tabular-nums">
            {outputText ? `${outputText.length} chars` : "—"}
          </span>
        </div>

        <textarea
          id="tool-output"
          readOnly
          value={outputText}
          spellCheck={false}
          placeholder="The application/problem+json body appears here..."
          className="ph-no-capture min-h-[210px] w-full resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          data-ph-no-capture
        />

        {build.notes.length > 0 && (
          <ul className="space-y-1 rounded-md border border-border-default bg-surface p-2.5 text-[11px] leading-relaxed text-ink-muted">
            {build.notes.map((note) => (
              <li key={note} className="flex gap-1.5">
                <span className="mt-1.5 block h-1 w-1 shrink-0 rounded-full bg-accent" />
                <span className="min-w-0">{note}</span>
              </li>
            ))}
          </ul>
        )}

        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-ink">Full HTTP response</span>
          <pre
            className="ph-no-capture max-h-64 min-w-0 overflow-auto rounded-md border border-border-default bg-subtle p-3 font-mono text-[11px] leading-5 text-ink"
            data-ph-no-capture
          >
            {build.httpResponse || "Set a valid status code to see the response line."}
          </pre>
        </div>
      </div>
    </ToolWorkspace>
  );
}
