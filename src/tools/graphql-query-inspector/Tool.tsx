import {
  AlertTriangle,
  Braces,
  CheckCircle2,
  Code2,
  Info,
  List,
  ListChecks,
  type LucideIcon,
  ScanSearch,
  XCircle,
} from "lucide-react";
import { type ChangeEvent, useCallback, useEffect, useRef, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  type BindingStatus,
  type Diagnostic,
  type InspectorResult,
  type InspectorSuccess,
  inspectGraphQL,
  type RequestMode,
  SAMPLE_REQUEST,
  type VariableBinding,
} from "./logic";
import { meta } from "./meta";

type IndentOption = "2" | "4" | "tab";
type TabId = "formatted" | "ast" | "variables" | "checks";

interface SharedState {
  input?: string;
  variablesText?: string;
  indent?: string;
  includeLocations?: boolean;
}

const TABS: { id: TabId; label: string; icon: LucideIcon }[] = [
  { id: "formatted", label: "Formatted", icon: Code2 },
  { id: "ast", label: "AST", icon: Braces },
  { id: "variables", label: "Variables", icon: List },
  { id: "checks", label: "Checks", icon: ListChecks },
];

const MODE_LABELS: Record<RequestMode, string> = {
  document: "Raw document",
  "http-payload": "HTTP body",
  "url-encoded": "URL-encoded",
  "json-string": "JSON string",
};

const STATUS_META: Record<BindingStatus, { label: string; className: string; icon: LucideIcon }> = {
  ok: {
    label: "OK",
    className: "border-success/30 bg-success/10 text-success",
    icon: CheckCircle2,
  },
  missing: {
    label: "Missing",
    className: "border-danger/30 bg-danger/10 text-danger",
    icon: XCircle,
  },
  "type-error": {
    label: "Type error",
    className: "border-danger/30 bg-danger/10 text-danger",
    icon: XCircle,
  },
  coerced: {
    label: "Coerced",
    className: "border-border-default bg-subtle text-ink",
    icon: AlertTriangle,
  },
  unchecked: {
    label: "Needs schema",
    className: "border-border-default bg-subtle text-ink-muted",
    icon: Info,
  },
  undeclared: {
    label: "Not declared",
    className: "border-border-default bg-subtle text-ink",
    icon: AlertTriangle,
  },
};

function utf8Bytes(value: string): number {
  return new TextEncoder().encode(value).length;
}

function lineNumbers(start: number, end: number): string {
  const numbers: number[] = [];
  for (let index = start; index <= end; index += 1) numbers.push(index);
  return numbers.join("\n");
}

function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

interface MonoEditorProps {
  id: string;
  value: string;
  onChange?: (next: string) => void;
  readOnly?: boolean;
  placeholder: string;
  ariaLabel: string;
  errorLine?: number;
  minHeightClass?: string;
  surface: "canvas" | "subtle";
}

function MonoEditor({
  id,
  value,
  onChange,
  readOnly = false,
  placeholder,
  ariaLabel,
  errorLine,
  minHeightClass = "min-h-[300px]",
  surface,
}: MonoEditorProps) {
  const gutterRef = useRef<HTMLDivElement>(null);
  const lineCount = Math.max(1, value ? value.split("\n").length : 1);
  const validHighlight =
    errorLine !== undefined && errorLine >= 1 && errorLine <= lineCount ? errorLine : undefined;

  return (
    <div
      className={`flex w-full min-w-0 overflow-hidden rounded-md border focus-within:ring-2 focus-within:ring-accent ${
        surface === "canvas" ? "bg-canvas" : "bg-subtle"
      } ${validHighlight ? "border-danger/60" : "border-border-default"}`}
    >
      <div
        ref={gutterRef}
        aria-hidden="true"
        className={`w-12 shrink-0 select-none overflow-hidden whitespace-pre border-r border-border-default bg-subtle/70 py-3 pr-2 text-right font-mono text-xs leading-6 tabular-nums text-ink-muted ${minHeightClass}`}
      >
        {validHighlight ? (
          <>
            {validHighlight > 1 && <div>{lineNumbers(1, validHighlight - 1)}</div>}
            <div className="font-semibold text-danger">{validHighlight}</div>
            {validHighlight < lineCount && <div>{lineNumbers(validHighlight + 1, lineCount)}</div>}
          </>
        ) : (
          <div>{lineNumbers(1, lineCount)}</div>
        )}
      </div>

      <textarea
        id={id}
        readOnly={readOnly}
        value={value}
        onChange={onChange ? (event) => onChange(event.target.value) : undefined}
        onScroll={(event) => {
          if (gutterRef.current) gutterRef.current.scrollTop = event.currentTarget.scrollTop;
        }}
        spellCheck={false}
        wrap="off"
        placeholder={placeholder}
        aria-label={ariaLabel}
        className={`ph-no-capture ${minHeightClass} min-w-0 flex-1 resize-y bg-transparent p-3 font-mono text-[13px] leading-6 tabular-nums text-ink outline-none placeholder:text-ink-muted`}
        data-ph-no-capture
      />
    </div>
  );
}

function DiagnosticIcon({ severity }: { severity: Diagnostic["severity"] }) {
  if (severity === "error") {
    return <XCircle size={15} strokeWidth={1.75} className="mt-0.5 shrink-0 text-danger" />;
  }
  if (severity === "warning") {
    return (
      <AlertTriangle size={15} strokeWidth={1.75} className="mt-0.5 shrink-0 text-ink-muted" />
    );
  }
  return <Info size={15} strokeWidth={1.75} className="mt-0.5 shrink-0 text-ink-muted" />;
}

function BindingBadge({ status }: { status: BindingStatus }) {
  const metaForStatus = STATUS_META[status];
  const Icon = metaForStatus.icon;
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-medium ${metaForStatus.className}`}
    >
      <Icon size={12} strokeWidth={1.75} />
      {metaForStatus.label}
    </span>
  );
}

function BindingCard({ binding }: { binding: VariableBinding }) {
  const value = binding.provided
    ? (binding.valuePreview ?? "provided")
    : binding.defaultValue
      ? `${binding.defaultValue} (default)`
      : "not provided";

  return (
    <li className="p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="break-words font-mono text-xs font-medium text-ink">${binding.name}</div>
          <div className="mt-0.5 flex flex-wrap gap-x-2 gap-y-1 text-[10px] text-ink-muted">
            <span>{plural(binding.usedCount, "use")}</span>
            {binding.required && <span className="text-danger">required</span>}
            {binding.hasDefault && <span>default</span>}
          </div>
        </div>
        <BindingBadge status={binding.status} />
      </div>

      <dl className="mt-2 grid grid-cols-[3rem_minmax(0,1fr)] gap-x-2 gap-y-1 font-mono text-[11px] tabular-nums">
        <dt className="text-ink-muted">type</dt>
        <dd className="break-all text-ink">{binding.type}</dd>
        <dt className="text-ink-muted">value</dt>
        <dd className="break-all text-ink">{value}</dd>
      </dl>

      {binding.message && (
        <p className="mt-2 text-[11px] leading-relaxed text-ink-muted">{binding.message}</p>
      )}
    </li>
  );
}

interface ChecksPanelProps {
  result: InspectorSuccess;
  onSelectOperation: (name: string) => void;
}

function ChecksPanel({ result, onSelectOperation }: ChecksPanelProps) {
  const { analysis, stats } = result;
  const selected =
    analysis.selectedOperationIndex !== null
      ? analysis.operations[analysis.selectedOperationIndex]
      : undefined;
  const hasDiagnostics = analysis.diagnostics.length > 0;

  return (
    <div
      className="ph-no-capture flex w-full min-w-0 flex-col gap-5 rounded-md border border-border-default bg-subtle p-3 sm:p-4"
      data-ph-no-capture
    >
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded-md border border-border-default bg-surface p-3">
          <div className="text-[11px] font-medium uppercase tracking-wide text-ink-muted">
            Operations
          </div>
          <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-ink">
            {stats.operationCount}
          </div>
          <div className="text-[11px] text-ink-muted">{stats.fragmentCount} fragments</div>
        </div>
        <div className="rounded-md border border-border-default bg-surface p-3">
          <div className="text-[11px] font-medium uppercase tracking-wide text-ink-muted">
            Fields
          </div>
          <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-ink">
            {stats.fieldCount}
          </div>
          <div className="text-[11px] text-ink-muted">depth {stats.maxDepth}</div>
        </div>
        <div className="rounded-md border border-border-default bg-surface p-3">
          <div className="text-[11px] font-medium uppercase tracking-wide text-ink-muted">
            Variables
          </div>
          <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-ink">
            {stats.providedVariableCount}/{stats.variableDefinitionCount}
          </div>
          <div className="text-[11px] text-ink-muted">provided / declared</div>
        </div>
        <div className="rounded-md border border-border-default bg-surface p-3">
          <div className="text-[11px] font-medium uppercase tracking-wide text-ink-muted">
            Diagnostics
          </div>
          <div
            className={`mt-1 font-mono text-xl font-semibold tabular-nums ${
              analysis.counts.errors > 0 ? "text-danger" : "text-ink"
            }`}
          >
            {analysis.counts.errors}
          </div>
          <div className="text-[11px] text-ink-muted">
            {plural(analysis.counts.warnings, "warning")} · {plural(analysis.counts.infos, "note")}
          </div>
        </div>
      </div>

      {selected && (
        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-ink">
                {selected.type} {selected.name ?? "(anonymous)"}
              </h2>
              <p className="mt-0.5 font-mono text-[11px] tabular-nums text-ink-muted">
                {plural(selected.fieldCount, "field")} · depth {selected.maxDepth} ·{" "}
                {plural(selected.variableDefinitions.length, "variable")} ·{" "}
                {plural(selected.variableUses, "use")}
              </p>
            </div>
            {analysis.operations.length > 1 && (
              <div className="flex flex-wrap gap-1.5">
                {analysis.operations.map((operation, index) => (
                  <button
                    key={`${operation.name ?? "anonymous"}-${operation.line}-${operation.column}`}
                    type="button"
                    aria-pressed={index === analysis.selectedOperationIndex}
                    onClick={() => onSelectOperation(operation.name ?? "")}
                    className={`inline-flex items-center rounded-md border px-2 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                      index === analysis.selectedOperationIndex
                        ? "border-accent bg-accent/10 text-accent"
                        : "border-border-default bg-surface text-ink hover:border-accent"
                    }`}
                  >
                    {operation.name ?? `(anonymous ${operation.type})`}
                  </button>
                ))}
              </div>
            )}
          </div>

          {analysis.variablesJsonError ? (
            <div
              role="alert"
              className="rounded-md border border-danger/30 bg-danger/10 px-3 py-2.5 text-xs text-danger"
            >
              <span className="font-semibold">Variables JSON: </span>
              {analysis.variablesJsonError.message}
              {analysis.variablesJsonError.line ? (
                <span className="ml-1 font-mono tabular-nums">
                  (line {analysis.variablesJsonError.line}, column{" "}
                  {analysis.variablesJsonError.column ?? 1})
                </span>
              ) : null}
            </div>
          ) : analysis.bindings.length > 0 ? (
            <ul className="divide-y divide-border-default overflow-hidden rounded-md border border-border-default bg-surface">
              {analysis.bindings.map((binding) => (
                <BindingCard key={binding.name} binding={binding} />
              ))}
            </ul>
          ) : (
            <p className="rounded-md border border-border-default bg-surface px-3 py-2 text-xs text-ink-muted">
              This operation declares no variables. Paste a variables JSON object to check its
              bindings.
            </p>
          )}

          {analysis.bindingsTruncated && (
            <p className="text-[11px] text-ink-muted">
              Bindings are capped at 200 entries to keep the checks panel responsive.
            </p>
          )}
        </section>
      )}

      <section>
        <h2 className="text-sm font-semibold text-ink">Diagnostics</h2>
        {hasDiagnostics ? (
          <ul className="mt-2 space-y-2">
            {analysis.diagnostics.map((diagnostic) => (
              <li
                key={`${diagnostic.code}-${diagnostic.line ?? 0}-${diagnostic.column ?? 0}-${diagnostic.message}`}
                className="flex items-start gap-2 rounded-md border border-border-default bg-surface px-3 py-2"
              >
                <DiagnosticIcon severity={diagnostic.severity} />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-ink-muted">
                    <span className="font-medium uppercase tracking-wide">
                      {diagnostic.severity}
                    </span>
                    {diagnostic.line && (
                      <span className="font-mono tabular-nums">
                        line {diagnostic.line}:{diagnostic.column ?? 1}
                      </span>
                    )}
                    <span className="font-mono">{diagnostic.code}</span>
                  </div>
                  <p className="mt-0.5 text-xs leading-relaxed text-ink">{diagnostic.message}</p>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <div className="mt-2 flex items-center gap-2 rounded-md border border-success/30 bg-success/10 px-3 py-2 text-xs text-success">
            <CheckCircle2 size={15} strokeWidth={1.75} />
            No structural or variable issues found in this document.
          </div>
        )}
      </section>

      {analysis.fragments.length > 0 && (
        <section>
          <h2 className="text-sm font-semibold text-ink">Fragments</h2>
          <ul className="mt-2 space-y-2">
            {analysis.fragments.map((fragment) => (
              <li
                key={fragment.name}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border-default bg-surface px-3 py-2 text-xs"
              >
                <span className="font-mono text-ink">
                  {fragment.name} on {fragment.typeCondition}
                </span>
                <span className="text-[11px] text-ink-muted">
                  {fragment.usedBy.length > 0 ? `used by ${fragment.usedBy.join(", ")}` : "unused"}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function activeTextForTab(result: InspectorSuccess | null, tab: TabId): string {
  if (!result) return "";
  if (tab === "formatted") return result.formatted;
  if (tab === "ast") return result.astJson;
  if (tab === "variables") return result.variablesJson;
  return result.checksReport;
}

export default function Tool() {
  const [input, setInput] = useState("");
  const [variablesText, setVariablesText] = useState("");
  const [indent, setIndent] = useState<IndentOption>("2");
  const [includeLocations, setIncludeLocations] = useState(true);
  const [operationName, setOperationName] = useState("");
  const [activeTab, setActiveTab] = useState<TabId>("formatted");
  const [result, setResult] = useState<InspectorResult | null>(null);

  const runInspection = useCallback(
    (
      nextInput: string,
      nextVariables: string,
      nextIndent: IndentOption,
      nextLocations: boolean,
      nextOperationName: string,
    ) => {
      if (!nextInput.trim()) {
        setResult(null);
        return;
      }
      setResult(
        inspectGraphQL(nextInput, nextVariables, {
          indent: nextIndent === "tab" ? "\t" : Number(nextIndent),
          includeLocations: nextLocations,
          operationName: nextOperationName || undefined,
        }),
      );
    },
    [],
  );

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      setInput(chained);
      runInspection(chained, "", "2", true, "");
      return;
    }

    let cancelled = false;
    decodeStateFromHash<SharedState>().then((restored) => {
      if (!restored || cancelled) return;
      const nextInput = typeof restored.input === "string" ? restored.input : "";
      const nextVariables =
        typeof restored.variablesText === "string" ? restored.variablesText : "";
      const nextIndent: IndentOption =
        restored.indent === "4" || restored.indent === "tab" ? restored.indent : "2";
      const nextLocations = restored.includeLocations !== false;

      setInput(nextInput);
      setVariablesText(nextVariables);
      setIndent(nextIndent);
      setIncludeLocations(nextLocations);
      setOperationName("");
      if (nextInput.trim()) {
        runInspection(nextInput, nextVariables, nextIndent, nextLocations, "");
      }
    });

    return () => {
      cancelled = true;
    };
  }, [runInspection]);

  const handleInputChange = (next: string) => {
    setInput(next);
    setOperationName("");
    runInspection(next, variablesText, indent, includeLocations, "");
  };

  const handleVariablesChange = (next: string) => {
    setVariablesText(next);
    runInspection(input, next, indent, includeLocations, operationName);
  };

  const handleIndentChange = (event: ChangeEvent<HTMLSelectElement>) => {
    const next = event.target.value as IndentOption;
    setIndent(next);
    runInspection(input, variablesText, next, includeLocations, operationName);
  };

  const handleLocationsChange = (next: boolean) => {
    setIncludeLocations(next);
    runInspection(input, variablesText, indent, next, operationName);
  };

  const handleSelectOperation = (name: string) => {
    setOperationName(name);
    runInspection(input, variablesText, indent, includeLocations, name);
  };

  const success = result?.ok ? result : null;
  const error = result && !result.ok ? result.error : null;
  const inputErrorLine = result && !result.ok ? result.line : undefined;
  const variablesErrorLine = success?.variablesJsonError?.line;
  const activeText = activeTextForTab(success, activeTab);
  const canChainJson = Boolean(success) && (activeTab === "ast" || activeTab === "variables");
  const lineCount = activeText ? activeText.split("\n").length : 0;

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Inspect Query"
      outputText={activeText}
      error={error}
      chainTargets={canChainJson ? (meta.chainTargets ?? []) : []}
      onRun={() => {
        setActiveTab("formatted");
        runInspection(input, variablesText, indent, includeLocations, operationName);
      }}
      onLoadExample={() => {
        setInput(SAMPLE_REQUEST);
        setVariablesText("");
        setIndent("2");
        setIncludeLocations(true);
        setOperationName("");
        setActiveTab("formatted");
        runInspection(SAMPLE_REQUEST, "", "2", true, "");
      }}
      onClear={() => {
        setInput("");
        setVariablesText("");
        setIndent("2");
        setIncludeLocations(true);
        setOperationName("");
        setActiveTab("formatted");
        setResult(null);
      }}
      onShareState={async () =>
        encodeStateToHash({ input, variablesText, indent, includeLocations })
      }
      extraToolbar={
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Indentation"
            value={indent}
            onChange={handleIndentChange}
            className="h-8 rounded-md border border-border-default bg-surface px-2.5 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <option value="2">2 spaces</option>
            <option value="4">4 spaces</option>
            <option value="tab">Tab</option>
          </select>

          <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-border-default bg-surface px-2.5 text-xs text-ink">
            <input
              type="checkbox"
              checked={includeLocations}
              onChange={(event) => handleLocationsChange(event.target.checked)}
              className="accent-accent"
            />
            AST locations
          </label>

          {success && (
            <span className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border-default bg-surface px-2.5 font-mono text-[11px] tabular-nums text-ink-muted">
              {success.stats.operationCount} op · {plural(success.stats.fieldCount, "field")} ·
              depth {success.stats.maxDepth}
            </span>
          )}
        </div>
      }
    >
      <div className="ph-no-capture flex min-w-0 flex-col gap-4" data-ph-no-capture>
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="graphql-input" className="text-xs font-medium text-ink">
              GraphQL query or HTTP request body
            </label>
            <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums text-ink-muted">
              {success && (
                <span className="rounded border border-border-default bg-subtle px-1.5 py-0.5">
                  {MODE_LABELS[success.request.mode]}
                </span>
              )}
              <span>{utf8Bytes(input)} B</span>
            </div>
          </div>

          <MonoEditor
            id="graphql-input"
            value={input}
            onChange={handleInputChange}
            placeholder={"query Viewer($id: ID!) {\n  viewer(id: $id) {\n    id\n  }\n}"}
            ariaLabel="GraphQL query or HTTP request body"
            errorLine={inputErrorLine}
            minHeightClass="min-h-[300px]"
            surface="canvas"
          />

          <p className="text-[11px] leading-relaxed text-ink-muted">
            Paste a raw query, a GraphQL-over-HTTP JSON body, or a URL-encoded GET request. Press
            Ctrl+Enter or Cmd+Enter to reformat.
          </p>

          {success?.request.note && (
            <p className="rounded-md border border-border-default bg-subtle px-2.5 py-2 text-[11px] leading-relaxed text-ink-muted">
              {success.request.note}
            </p>
          )}
        </div>

        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="graphql-variables" className="text-xs font-medium text-ink">
              Variables JSON (optional)
            </label>
            <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums text-ink-muted">
              {success?.request.variablesFromPayload && (
                <span className="rounded border border-border-default bg-subtle px-1.5 py-0.5">
                  from body
                </span>
              )}
              {success && <span>{success.analysis.providedVariables.length} provided</span>}
            </div>
          </div>

          <MonoEditor
            id="graphql-variables"
            value={variablesText}
            onChange={handleVariablesChange}
            placeholder={'{\n  "id": "user_42"\n}'}
            ariaLabel="GraphQL operation variables as JSON"
            errorLine={variablesErrorLine}
            minHeightClass="min-h-[140px]"
            surface="canvas"
          />

          {success?.variablesJsonError ? (
            <p role="alert" className="font-mono text-[11px] leading-relaxed text-danger">
              {success.variablesJsonError.line
                ? `Line ${success.variablesJsonError.line}, Col ${success.variablesJsonError.column ?? 1}: `
                : ""}
              {success.variablesJsonError.message}
            </p>
          ) : (
            <p className="text-[11px] leading-relaxed text-ink-muted">
              Leave empty to use variables embedded in the request body. Declared types are checked
              against this object.
            </p>
          )}
        </div>
      </div>

      <div className="ph-no-capture flex min-w-0 flex-col gap-2" data-ph-no-capture>
        <div
          role="tablist"
          aria-label="Inspector output"
          className="flex flex-wrap gap-1 rounded-md border border-border-default bg-subtle p-1"
        >
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls="inspector-output-panel"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex h-8 items-center gap-1.5 rounded px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                  selected
                    ? "border border-border-default bg-surface text-ink"
                    : "border border-transparent text-ink-muted hover:text-ink"
                }`}
              >
                <Icon size={14} strokeWidth={1.75} />
                {tab.label}
                {tab.id === "checks" && success && success.analysis.counts.errors > 0 && (
                  <span className="rounded bg-danger/10 px-1 font-mono text-[10px] text-danger">
                    {success.analysis.counts.errors}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div id="inspector-output-panel" role="tabpanel" className="flex min-w-0 flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted">
            <span className="font-mono tabular-nums">
              {activeTab === "checks"
                ? success
                  ? `${plural(success.analysis.counts.errors, "error")} · ${plural(
                      success.analysis.counts.warnings,
                      "warning",
                    )}`
                  : "Inspection checks"
                : plural(lineCount, "line")}
            </span>
            {success && activeTab !== "checks" && (
              <span className="font-mono tabular-nums">
                {success.stats.astNodeCount} AST nodes · {success.stats.selectionCount} selections
              </span>
            )}
          </div>

          {activeTab === "checks" ? (
            success ? (
              <ChecksPanel result={success} onSelectOperation={handleSelectOperation} />
            ) : (
              <div className="flex min-h-[320px] flex-col items-center justify-center gap-2 rounded-md border border-border-default bg-subtle p-6 text-center">
                <ScanSearch size={20} strokeWidth={1.75} className="text-ink-muted" />
                <p className="text-sm font-medium text-ink">No inspection to check yet</p>
                <p className="max-w-xs text-xs leading-relaxed text-ink-muted">
                  Paste a query or load the example. The Checks tab reports missing variables, type
                  mismatches, unused fragments, and syntax-level structure.
                </p>
              </div>
            )
          ) : null}

          <div hidden={activeTab === "checks"}>
            <MonoEditor
              id="tool-output"
              value={activeText}
              readOnly
              placeholder={
                activeTab === "ast"
                  ? "AST JSON appears here..."
                  : activeTab === "variables"
                    ? "Variables JSON appears here..."
                    : "Formatted GraphQL appears here..."
              }
              ariaLabel={`${TABS.find((tab) => tab.id === activeTab)?.label ?? "Inspector"} output`}
              minHeightClass="min-h-[440px]"
              surface="subtle"
            />
          </div>
        </div>
      </div>
    </ToolWorkspace>
  );
}
