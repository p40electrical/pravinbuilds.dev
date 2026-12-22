import {
  AlertCircle,
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  Info,
  ListChecks,
  Minus,
  Pencil,
  Plus,
  XCircle,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  type ArrayMode,
  buildCsvReport,
  buildJsonReport,
  buildTextReport,
  DEFAULT_IGNORE_PATTERNS,
  type DiffOptions,
  type DiffResult,
  diffJson,
  ID_PRESET,
  type ParseFailure,
  parseIgnorePatterns,
  parseJsonDocument,
  SAMPLE_LEFT,
  SAMPLE_RIGHT,
  TIMESTAMP_PRESET,
} from "./logic";
import { meta } from "./meta";

type OutputMode = "text" | "json" | "csv";

interface DiffUiState {
  result: DiffResult | null;
  leftError: ParseFailure | null;
  rightError: ParseFailure | null;
  pending: boolean;
}

interface WorkerResponse {
  id: number;
  result?: DiffResult;
  leftError?: ParseFailure;
  rightError?: ParseFailure;
}

interface SharedState {
  left?: string;
  right?: string;
  ignoreKeys?: string;
  arrayMode?: ArrayMode;
  arrayKey?: string;
  caseInsensitive?: boolean;
  output?: OutputMode;
}

const EMPTY_STATE: DiffUiState = {
  result: null,
  leftError: null,
  rightError: null,
  pending: false,
};

const OUTPUT_MODES: { id: OutputMode; label: string }[] = [
  { id: "text", label: "Text" },
  { id: "json", label: "JSON" },
  { id: "csv", label: "CSV" },
];

function compareSynchronously(left: string, right: string, options: DiffOptions): DiffUiState {
  const parsedLeft = parseJsonDocument(left, "Response A");
  const parsedRight = parseJsonDocument(right, "Response B");
  if (!parsedLeft.ok || !parsedRight.ok) {
    return {
      result: null,
      leftError: parsedLeft.ok ? null : parsedLeft,
      rightError: parsedRight.ok ? null : parsedRight,
      pending: false,
    };
  }
  return {
    result: diffJson(parsedLeft.value, parsedRight.value, options),
    leftError: null,
    rightError: null,
    pending: false,
  };
}

function byteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

function compact(value: unknown, maxLength = 160): string {
  const serialized = JSON.stringify(value);
  if (serialized === undefined) return "undefined";
  return serialized.length > maxLength ? `${serialized.slice(0, maxLength)}...` : serialized;
}

function kindIcon(kind: DiffResult["changes"][number]["kind"], className: string) {
  if (kind === "added") return <Plus size={12} strokeWidth={1.75} className={className} />;
  if (kind === "removed") return <Minus size={12} strokeWidth={1.75} className={className} />;
  if (kind === "type") return <ArrowRightLeft size={12} strokeWidth={1.75} className={className} />;
  return <Pencil size={12} strokeWidth={1.75} className={className} />;
}

function kindClass(kind: DiffResult["changes"][number]["kind"]): string {
  if (kind === "added") return "text-success";
  if (kind === "removed") return "text-danger";
  return "text-accent";
}

function kindLabel(kind: DiffResult["changes"][number]["kind"]): string {
  if (kind === "type") return "type changed";
  return kind;
}

function ResponseEditor({
  id,
  label,
  value,
  onChange,
  error,
  pending,
  checked,
  bytes,
  placeholder,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error: ParseFailure | null;
  pending: boolean;
  checked: boolean;
  bytes: number;
  placeholder: string;
}) {
  const empty = value.trim() === "";
  const lines = empty ? 0 : value.split("\n").length;
  const status = error
    ? "Invalid JSON"
    : empty
      ? "Empty"
      : pending
        ? "Checking"
        : checked
          ? "Valid JSON"
          : "Not compared yet";

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs">
        <label htmlFor={id} className="font-medium text-ink">
          {label}
        </label>
        <span
          className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px] ${
            error
              ? "border-danger/30 bg-danger/10 text-danger"
              : checked && !empty
                ? "border-success/30 bg-success/10 text-success"
                : "border-border-default bg-subtle text-ink-muted"
          }`}
        >
          {error ? (
            <XCircle size={11} strokeWidth={1.75} />
          ) : checked && !empty ? (
            <CheckCircle2 size={11} strokeWidth={1.75} />
          ) : (
            <AlertCircle size={11} strokeWidth={1.75} />
          )}
          {status}
        </span>
      </div>
      <textarea
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        spellCheck={false}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : undefined}
        placeholder={placeholder}
        className="ph-no-capture min-h-[196px] w-full resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        data-ph-no-capture
      />
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted">
        <span>{error ? "Fix the syntax before the response can be compared." : placeholder}</span>
        <span className="font-mono tabular-nums">
          {bytes.toLocaleString()} B | {lines} line{lines === 1 ? "" : "s"}
        </span>
      </div>
      {error && (
        <p
          id={`${id}-error`}
          role="alert"
          className="flex items-start gap-1.5 rounded-md border border-danger/30 bg-danger/10 px-2.5 py-2 font-mono text-[11px] leading-relaxed text-danger"
        >
          <AlertCircle size={13} strokeWidth={1.75} className="mt-0.5 shrink-0" />
          <span className="min-w-0 break-words">{error.message}</span>
        </p>
      )}
    </div>
  );
}

export default function Tool() {
  const [left, setLeft] = useState("");
  const [right, setRight] = useState("");
  const [ignoreInput, setIgnoreInput] = useState(DEFAULT_IGNORE_PATTERNS.join(", "));
  const [arrayMode, setArrayMode] = useState<ArrayMode>("key");
  const [arrayKey, setArrayKey] = useState("id");
  const [caseInsensitive, setCaseInsensitive] = useState(false);
  const [outputMode, setOutputMode] = useState<OutputMode>("text");
  const [diffState, setDiffState] = useState<DiffUiState>(EMPTY_STATE);
  const [runError, setRunError] = useState<string | null>(null);

  const workerRef = useRef<Worker | null>(null);
  const requestIdRef = useRef(0);
  const latestRequestRef = useRef(0);
  const latestPayloadRef = useRef<{
    left: string;
    right: string;
    options: DiffOptions;
  } | null>(null);

  const leftBytes = useMemo(() => byteLength(left), [left]);
  const rightBytes = useMemo(() => byteLength(right), [right]);
  const ignorePatterns = useMemo(() => parseIgnorePatterns(ignoreInput), [ignoreInput]);

  const execute = useCallback((leftText: string, rightText: string, options: DiffOptions) => {
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    latestRequestRef.current = requestId;

    if (!leftText.trim() || !rightText.trim()) {
      latestPayloadRef.current = null;
      setDiffState(EMPTY_STATE);
      return;
    }

    latestPayloadRef.current = { left: leftText, right: rightText, options };
    const worker = workerRef.current;
    if (worker) {
      setDiffState({ result: null, leftError: null, rightError: null, pending: true });
      worker.postMessage({
        id: requestId,
        left: leftText,
        right: rightText,
        options,
      });
      return;
    }

    setDiffState(compareSynchronously(leftText, rightText, options));
  }, []);

  useEffect(() => {
    let worker: Worker | null = null;
    try {
      worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    } catch {
      worker = null;
    }
    if (!worker) return;

    workerRef.current = worker;
    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const message = event.data;
      if (message.id !== latestRequestRef.current) return;
      setDiffState({
        result: message.result ?? null,
        leftError: message.leftError ?? null,
        rightError: message.rightError ?? null,
        pending: false,
      });
    };
    worker.onerror = (event) => {
      event.preventDefault();
      workerRef.current = null;
      const latest = latestPayloadRef.current;
      if (latest) {
        setDiffState(compareSynchronously(latest.left, latest.right, latest.options));
      }
      worker?.terminate();
      worker = null;
    };

    return () => {
      workerRef.current = null;
      worker?.terminate();
    };
  }, []);

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      setLeft(chained);
      return;
    }
    decodeStateFromHash<SharedState>().then((restored) => {
      if (!restored) return;
      if (typeof restored.left === "string") setLeft(restored.left);
      if (typeof restored.right === "string") setRight(restored.right);
      if (typeof restored.ignoreKeys === "string") setIgnoreInput(restored.ignoreKeys);
      if (
        restored.arrayMode === "key" ||
        restored.arrayMode === "index" ||
        restored.arrayMode === "unordered"
      ) {
        setArrayMode(restored.arrayMode);
      }
      if (typeof restored.arrayKey === "string") setArrayKey(restored.arrayKey);
      if (typeof restored.caseInsensitive === "boolean") {
        setCaseInsensitive(restored.caseInsensitive);
      }
      if (restored.output === "text" || restored.output === "json" || restored.output === "csv") {
        setOutputMode(restored.output);
      }
    });
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      execute(left, right, {
        ignoreKeys: parseIgnorePatterns(ignoreInput),
        arrayMode,
        arrayKey,
        caseInsensitiveKeys: caseInsensitive,
        maxChanges: 1000,
      });
    }, 140);
    return () => window.clearTimeout(timer);
  }, [left, right, ignoreInput, arrayMode, arrayKey, caseInsensitive, execute]);

  const outputText = useMemo(() => {
    if (!diffState.result) return "";
    if (outputMode === "json") return buildJsonReport(diffState.result);
    if (outputMode === "csv") return buildCsvReport(diffState.result);
    return buildTextReport(diffState.result);
  }, [diffState.result, outputMode]);

  const checked = Boolean(diffState.result);
  const hasParseError = Boolean(diffState.leftError || diffState.rightError);
  const stats = diffState.result?.stats;

  const status = (() => {
    if (!left.trim() && !right.trim()) {
      return {
        icon: "idle" as const,
        title: "Waiting for two responses",
        detail:
          "Paste the JSON bodies, or load the example to see timestamp masking and id-matched arrays.",
      };
    }
    if (diffState.pending) {
      return {
        icon: "pending" as const,
        title: "Comparing responses",
        detail: "Parsing and diffing in a background worker so the editors stay responsive.",
      };
    }
    if (hasParseError) {
      return {
        icon: "error" as const,
        title: "JSON syntax needs attention",
        detail: "The exact error line and column are shown under the editor that failed to parse.",
      };
    }
    if (stats) {
      if (stats.total === 0) {
        return {
          icon: "equal" as const,
          title: "Responses match after masking",
          detail:
            stats.reorderedArrays > 0
              ? `No value changes. ${stats.reorderedArrays} array(s) are in a different order; see the notes.`
              : `No value changes after ignoring ${stats.ignored} key occurrence${stats.ignored === 1 ? "" : "s"}.`,
        };
      }
      return {
        icon: "changed" as const,
        title: `${stats.total} difference${stats.total === 1 ? "" : "s"} found`,
        detail: `${stats.added} added, ${stats.removed} removed, ${stats.changed} changed, ${stats.typeChanged} type change${stats.typeChanged === 1 ? "" : "s"}. ${stats.ignored} key occurrence${stats.ignored === 1 ? "" : "s"} masked.`,
      };
    }
    return {
      icon: "idle" as const,
      title: "Waiting for both responses",
      detail: "Paste a JSON body into each editor to start the comparison.",
    };
  })();

  const statusStyles =
    status.icon === "error"
      ? "border-danger/30 bg-danger/10 text-danger"
      : status.icon === "equal"
        ? "border-success/30 bg-success/10 text-ink"
        : "border-border-default bg-subtle text-ink";

  const statusIcon =
    status.icon === "error" ? (
      <AlertTriangle size={14} strokeWidth={1.75} className="text-danger" />
    ) : status.icon === "equal" ? (
      <CheckCircle2 size={14} strokeWidth={1.75} className="text-success" />
    ) : status.icon === "pending" ? (
      <ListChecks size={14} strokeWidth={1.75} className="text-accent" />
    ) : (
      <Info size={14} strokeWidth={1.75} className="text-accent" />
    );

  const addPatterns = (patterns: string[]) => {
    const current = parseIgnorePatterns(ignoreInput);
    const merged = [...current];
    for (const pattern of patterns) {
      if (!merged.includes(pattern)) merged.push(pattern);
    }
    setIgnoreInput(merged.join(", "));
    setRunError(null);
  };

  const currentOptions = (): DiffOptions => ({
    ignoreKeys: parseIgnorePatterns(ignoreInput),
    arrayMode,
    arrayKey,
    caseInsensitiveKeys: caseInsensitive,
    maxChanges: 1000,
  });

  const outputLabel =
    outputMode === "json"
      ? "Diff report (JSON)"
      : outputMode === "csv"
        ? "Diff report (CSV)"
        : "Diff report (text)";

  const visibleChanges = diffState.result?.changes.slice(0, 250) ?? [];

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Compare responses"
      outputText={outputText}
      error={runError}
      chainTargets={outputMode === "json" ? meta.chainTargets : []}
      onRun={() => {
        if (!left.trim() || !right.trim()) {
          setRunError("Paste a JSON response into both editors first, or click Load Example.");
          return;
        }
        setRunError(null);
        execute(left, right, currentOptions());
      }}
      onLoadExample={() => {
        setLeft(SAMPLE_LEFT);
        setRight(SAMPLE_RIGHT);
        setIgnoreInput(DEFAULT_IGNORE_PATTERNS.join(", "));
        setArrayMode("key");
        setArrayKey("id");
        setCaseInsensitive(false);
        setOutputMode("text");
        setRunError(null);
      }}
      onClear={() => {
        setLeft("");
        setRight("");
        setIgnoreInput(DEFAULT_IGNORE_PATTERNS.join(", "));
        setArrayMode("key");
        setArrayKey("id");
        setCaseInsensitive(false);
        setOutputMode("text");
        setDiffState(EMPTY_STATE);
        setRunError(null);
        latestPayloadRef.current = null;
      }}
      onShareState={async () =>
        encodeStateToHash<SharedState>({
          left,
          right,
          ignoreKeys: ignoreInput,
          arrayMode,
          arrayKey,
          caseInsensitive,
          output: outputMode,
        })
      }
    >
      <div className="flex min-w-0 flex-col gap-4">
        <ResponseEditor
          id="response-left"
          label="Response A (before)"
          value={left}
          onChange={(value) => {
            setLeft(value);
            setRunError(null);
          }}
          error={diffState.leftError}
          pending={diffState.pending}
          checked={checked}
          bytes={leftBytes}
          placeholder="Paste the earlier API response body here..."
        />
        <ResponseEditor
          id="response-right"
          label="Response B (after)"
          value={right}
          onChange={(value) => {
            setRight(value);
            setRunError(null);
          }}
          error={diffState.rightError}
          pending={diffState.pending}
          checked={checked}
          bytes={rightBytes}
          placeholder="Paste the newer API response body here..."
        />

        <section
          className="ph-no-capture rounded-md border border-border-default bg-surface p-3"
          data-ph-no-capture
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="ignore-keys" className="text-xs font-medium text-ink">
              Ignore property names
            </label>
            <span className="font-mono text-[11px] tabular-nums text-ink-muted">
              {ignorePatterns.length} pattern{ignorePatterns.length === 1 ? "" : "s"}
            </span>
          </div>
          <textarea
            id="ignore-keys"
            value={ignoreInput}
            onChange={(event) => {
              setIgnoreInput(event.target.value);
              setRunError(null);
            }}
            spellCheck={false}
            rows={2}
            placeholder="createdAt, updatedAt, *At, requestId, *_id"
            className="ph-no-capture mt-2 w-full resize-y rounded-md border border-border-default bg-canvas p-2.5 font-mono text-[12px] leading-5 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            data-ph-no-capture
          />
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => addPatterns(TIMESTAMP_PRESET)}
              className="inline-flex h-7 items-center rounded-md border border-border-default bg-surface px-2 text-[11px] font-medium text-ink transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              Add timestamps
            </button>
            <button
              type="button"
              onClick={() => addPatterns(ID_PRESET)}
              className="inline-flex h-7 items-center rounded-md border border-border-default bg-surface px-2 text-[11px] font-medium text-ink transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              Add request IDs
            </button>
            <button
              type="button"
              onClick={() => {
                setIgnoreInput(DEFAULT_IGNORE_PATTERNS.join(", "));
                setRunError(null);
              }}
              className="inline-flex h-7 items-center rounded-md px-2 text-[11px] font-medium text-ink-muted transition-colors hover:bg-subtle hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              Default set
            </button>
            <label className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md border border-border-default bg-surface px-2 text-[11px] text-ink">
              <input
                type="checkbox"
                checked={caseInsensitive}
                onChange={(event) => {
                  setCaseInsensitive(event.target.checked);
                  setRunError(null);
                }}
                className="accent-accent"
              />
              Case-insensitive
            </label>
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-ink-muted">
            Comma or newline separated. <code>*</code> is the only wildcard and matches any run of
            characters. Patterns apply to property names at every depth, so <code>updatedAt</code>{" "}
            covers nested rows too.
          </p>
        </section>

        <section
          className="ph-no-capture rounded-md border border-border-default bg-surface p-3"
          data-ph-no-capture
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-1.5">
              <label htmlFor="array-mode" className="text-xs font-medium text-ink">
                Array alignment
              </label>
              <select
                id="array-mode"
                value={arrayMode}
                onChange={(event) => {
                  setArrayMode(event.target.value as ArrayMode);
                  setRunError(null);
                }}
                className="h-9 w-full rounded-md border border-border-default bg-canvas px-2.5 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <option value="key">Match objects by key</option>
                <option value="index">Compare by position</option>
                <option value="unordered">Ignore order entirely</option>
              </select>
            </div>
            <div className="flex min-w-0 flex-col gap-1.5">
              <label htmlFor="array-key" className="text-xs font-medium text-ink">
                Array key path
              </label>
              <input
                id="array-key"
                value={arrayKey}
                onChange={(event) => {
                  setArrayKey(event.target.value);
                  setRunError(null);
                }}
                disabled={arrayMode !== "key"}
                spellCheck={false}
                placeholder="id or attributes.sku"
                className="ph-no-capture h-9 w-full rounded-md border border-border-default bg-canvas px-2.5 font-mono text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:bg-subtle disabled:text-ink-muted"
                data-ph-no-capture
              />
            </div>
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-ink-muted">
            Key mode reads the array key before ignore patterns, so masking <code>id</code> still
            keeps rows aligned. Rows without a scalar key are compared by position and called out in
            the notes.
          </p>
        </section>
      </div>

      <div className="flex min-w-0 flex-col gap-3">
        <output
          aria-live="polite"
          className={`flex items-start gap-2 rounded-md border px-3 py-2.5 text-xs ${statusStyles}`}
          data-ph-no-capture
        >
          <span className="mt-0.5 shrink-0">{statusIcon}</span>
          <span className="min-w-0">
            <span className="block font-medium">{status.title}</span>
            <span className="mt-0.5 block leading-relaxed text-ink-muted">{status.detail}</span>
          </span>
        </output>

        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-md border border-border-default bg-surface p-2.5">
            <p className="flex items-center gap-1 text-[11px] text-ink-muted">
              <Plus size={12} strokeWidth={1.75} className="text-success" />
              Added in B
            </p>
            <p className="mt-0.5 font-mono text-sm tabular-nums text-ink">{stats?.added ?? "-"}</p>
          </div>
          <div className="rounded-md border border-border-default bg-surface p-2.5">
            <p className="flex items-center gap-1 text-[11px] text-ink-muted">
              <Minus size={12} strokeWidth={1.75} className="text-danger" />
              Removed from B
            </p>
            <p className="mt-0.5 font-mono text-sm tabular-nums text-ink">
              {stats?.removed ?? "-"}
            </p>
          </div>
          <div className="rounded-md border border-border-default bg-surface p-2.5">
            <p className="flex items-center gap-1 text-[11px] text-ink-muted">
              <Pencil size={12} strokeWidth={1.75} className="text-accent" />
              Changed value
            </p>
            <p className="mt-0.5 font-mono text-sm tabular-nums text-ink">
              {stats?.changed ?? "-"}
            </p>
          </div>
          <div className="rounded-md border border-border-default bg-surface p-2.5">
            <p className="flex items-center gap-1 text-[11px] text-ink-muted">
              <ArrowRightLeft size={12} strokeWidth={1.75} className="text-accent" />
              Type changed
            </p>
            <p className="mt-0.5 font-mono text-sm tabular-nums text-ink">
              {stats?.typeChanged ?? "-"}
            </p>
          </div>
        </div>

        {stats && (
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[10px] tabular-nums text-ink-muted">
            <span>{stats.ignored} ignored key occurrences</span>
            <span aria-hidden="true">/</span>
            <span>
              {stats.reorderedArrays} reordered array{stats.reorderedArrays === 1 ? "" : "s"}
            </span>
            {stats.truncated && (
              <>
                <span aria-hidden="true">/</span>
                <span className="text-danger">report truncated</span>
              </>
            )}
          </p>
        )}

        {diffState.result && diffState.result.changes.length > 0 && (
          <div className="flex min-w-0 flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-medium text-ink">Changes</h2>
              <span className="font-mono text-[11px] tabular-nums text-ink-muted">
                {diffState.result.changes.length}
                {diffState.result.stats.truncated ? "+" : ""}
              </span>
            </div>
            <div
              className="ph-no-capture max-h-[320px] divide-y divide-border-default overflow-y-auto rounded-md border border-border-default"
              data-ph-no-capture
            >
              {visibleChanges.map((change) => (
                <div
                  key={`${change.path}-${change.kind}-${change.beforeType ?? ""}-${change.afterType ?? ""}`}
                  className="px-2.5 py-2"
                >
                  <div className="flex items-start gap-1.5">
                    <span className="mt-0.5 shrink-0">
                      {kindIcon(change.kind, kindClass(change.kind))}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                        <code className="break-all font-mono text-[11px] text-ink">
                          {change.path}
                        </code>
                        <span className={`font-mono text-[10px] ${kindClass(change.kind)}`}>
                          {kindLabel(change.kind)}
                        </span>
                      </div>
                      {change.kind === "type" ? (
                        <p className="mt-1 font-mono text-[10px] text-ink-muted">
                          {change.beforeType} to {change.afterType}
                        </p>
                      ) : null}
                      <div className="mt-1 space-y-0.5 font-mono text-[10px] leading-relaxed text-ink-muted">
                        {change.before !== undefined && (
                          <p className="break-all">
                            <span className="text-ink">before</span> {compact(change.before)}
                          </p>
                        )}
                        {change.after !== undefined && (
                          <p className="break-all">
                            <span className="text-ink">after</span> {compact(change.after)}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
            {diffState.result.changes.length > visibleChanges.length && (
              <p className="text-[11px] text-ink-muted">
                Showing the first {visibleChanges.length} of {diffState.result.changes.length}{" "}
                changes. Copy the report for the complete list.
              </p>
            )}
          </div>
        )}

        {diffState.result && diffState.result.warnings.length > 0 && (
          <div className="rounded-md border border-accent/30 bg-accent/5 p-2.5">
            <p className="flex items-center gap-1.5 text-[11px] font-medium text-ink">
              <Info size={12} strokeWidth={1.75} className="text-accent" />
              Notes
            </p>
            <ul className="mt-1.5 space-y-1 text-[11px] leading-relaxed text-ink-muted">
              {diffState.result.warnings.map((warning) => (
                <li key={warning} className="flex gap-1.5">
                  <span className="mt-1.5 block h-1 w-1 shrink-0 rounded-full bg-accent" />
                  <span className="min-w-0">{warning}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="tool-output" className="text-xs font-medium text-ink">
              {outputLabel}
            </label>
            <fieldset className="m-0 inline-flex min-w-0 rounded-md border border-border-default bg-subtle p-0.5">
              <legend className="sr-only">Report format</legend>
              {OUTPUT_MODES.map((mode) => (
                <button
                  key={mode.id}
                  type="button"
                  aria-pressed={outputMode === mode.id}
                  onClick={() => setOutputMode(mode.id)}
                  className={`inline-flex h-6 items-center rounded px-2 font-mono text-[10px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                    outputMode === mode.id
                      ? "bg-surface text-ink shadow-sm"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  {mode.label}
                </button>
              ))}
            </fieldset>
          </div>
          <textarea
            id="tool-output"
            readOnly
            value={outputText}
            spellCheck={false}
            placeholder="Differences, ignored keys, and array notes appear here..."
            className="ph-no-capture min-h-[240px] w-full resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            data-ph-no-capture
          />
          <p className="text-[11px] leading-relaxed text-ink-muted">
            The text report is for a bug ticket; JSON keeps paths, types, and options; CSV opens in
            a spreadsheet. Hash links compress locally and are never uploaded.
          </p>
        </div>
      </div>
    </ToolWorkspace>
  );
}
