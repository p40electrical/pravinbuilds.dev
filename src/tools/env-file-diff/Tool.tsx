import {
  AlertCircle,
  AlertTriangle,
  Braces,
  CheckCircle2,
  FileCode,
  Info,
  ListChecks,
  Minus,
  Plus,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  buildJsonReport,
  buildMissingTemplate,
  buildTextReport,
  diffEnvFiles,
  type EnvDiffSuccess,
  type EnvParseFailure,
  parseEnvFile,
  parseIgnorePatterns,
  SAMPLE_REFERENCE,
  SAMPLE_TARGET,
} from "./logic";
import { meta } from "./meta";

type OutputTab = "report" | "json" | "template";

const SHARE_HASH_LIMIT = 12_000;

const TABS: { value: OutputTab; label: string; icon: typeof ListChecks }[] = [
  { value: "report", label: "Report", icon: ListChecks },
  { value: "json", label: "JSON", icon: Braces },
  { value: "template", label: "Missing keys", icon: FileCode },
];

interface SharedState {
  reference?: string;
  target?: string;
  ignoreKeys?: string;
  tab?: OutputTab;
}

interface FindingItem {
  kind: "missing" | "blank" | "placeholder" | "duplicate" | "diff" | "extra";
  key: string;
  detail: string;
}

function byteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

function EnvEditor({
  id,
  label,
  value,
  onChange,
  error,
  placeholder,
  bytes,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error: EnvParseFailure | null;
  placeholder: string;
  bytes: number;
}) {
  const lines = value === "" ? 0 : value.split(/\r\n|\n|\r/).length;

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
              : value.trim() === ""
                ? "border-border-default bg-subtle text-ink-muted"
                : "border-success/30 bg-success/10 text-success"
          }`}
        >
          {error ? (
            <AlertCircle size={11} strokeWidth={1.75} />
          ) : value.trim() === "" ? (
            <Minus size={11} strokeWidth={1.75} />
          ) : (
            <CheckCircle2 size={11} strokeWidth={1.75} />
          )}
          {error ? "Parse error" : value.trim() === "" ? "Empty" : "Parsed"}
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
        className="ph-no-capture min-h-[180px] w-full min-w-0 resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        data-ph-no-capture
      />
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted">
        <span>
          {error ? "Fix the line shown below before the files can be compared." : placeholder}
        </span>
        <span className="font-mono tabular-nums">
          {bytes.toLocaleString("en-US")} B | {lines} line{lines === 1 ? "" : "s"}
        </span>
      </div>
      {error && (
        <p
          id={`${id}-error`}
          role="alert"
          className="flex items-start gap-1.5 rounded-md border border-danger/30 bg-danger/10 px-2.5 py-2 font-mono text-[11px] leading-relaxed text-danger"
        >
          <AlertCircle size={13} strokeWidth={1.75} className="mt-0.5 shrink-0" />
          <span className="min-w-0 break-words">{error.error}</span>
        </p>
      )}
    </div>
  );
}

function collectFindings(result: EnvDiffSuccess): FindingItem[] {
  const items: FindingItem[] = [];
  for (const item of result.missing) {
    items.push({
      kind: "missing",
      key: item.key,
      detail: `reference line ${item.line}`,
    });
  }
  for (const item of result.blank) {
    items.push({
      kind: "blank",
      key: item.key,
      detail: `target line ${item.targetLine}`,
    });
  }
  for (const item of result.placeholders) {
    items.push({
      kind: "placeholder",
      key: item.key,
      detail: `target line ${item.line}, ${item.reason}`,
    });
  }
  for (const item of result.duplicates) {
    items.push({
      kind: "duplicate",
      key: item.key,
      detail: `${item.side} lines ${item.lines.join(", ")}`,
    });
  }
  for (const item of result.extra) {
    items.push({
      kind: "extra",
      key: item.key,
      detail: `target line ${item.line}`,
    });
  }
  for (const item of result.valueChanges) {
    items.push({
      kind: "diff",
      key: item.key,
      detail: `reference line ${item.referenceLine}, target line ${item.targetLine}`,
    });
  }
  return items;
}

const KIND_STYLE: Record<FindingItem["kind"], string> = {
  missing: "border-danger/30 bg-danger/10 text-danger",
  blank: "border-danger/30 bg-danger/10 text-danger",
  placeholder: "border-danger/30 bg-danger/10 text-danger",
  duplicate: "border-border-default bg-subtle text-ink",
  extra: "border-border-default bg-subtle text-ink",
  diff: "border-border-default bg-subtle text-ink",
};

const KIND_LABEL: Record<FindingItem["kind"], string> = {
  missing: "missing",
  blank: "blank",
  placeholder: "placeholder",
  duplicate: "duplicate",
  extra: "extra",
  diff: "differs",
};

export default function Tool() {
  const [reference, setReference] = useState("");
  const [target, setTarget] = useState("");
  const [ignoreInput, setIgnoreInput] = useState("");
  const [tab, setTab] = useState<OutputTab>("report");
  const [runError, setRunError] = useState<string | null>(null);

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      setReference(chained);
      return;
    }
    decodeStateFromHash<SharedState>().then((restored) => {
      if (!restored) return;
      if (typeof restored.reference === "string") setReference(restored.reference);
      if (typeof restored.target === "string") setTarget(restored.target);
      if (typeof restored.ignoreKeys === "string") setIgnoreInput(restored.ignoreKeys);
      if (restored.tab === "report" || restored.tab === "json" || restored.tab === "template") {
        setTab(restored.tab);
      }
    });
  }, []);

  const referenceBytes = useMemo(() => byteLength(reference), [reference]);
  const targetBytes = useMemo(() => byteLength(target), [target]);
  const ignorePatterns = useMemo(() => parseIgnorePatterns(ignoreInput), [ignoreInput]);

  const referenceError = useMemo(() => {
    if (reference.trim() === "") return null;
    const parsed = parseEnvFile(reference, "Reference .env");
    return parsed.ok ? null : parsed;
  }, [reference]);

  const targetError = useMemo(() => {
    if (target.trim() === "") return null;
    const parsed = parseEnvFile(target, "Target .env");
    return parsed.ok ? null : parsed;
  }, [target]);

  const result = useMemo(() => {
    if (reference.trim() === "" || target.trim() === "") return null;
    return diffEnvFiles(reference, target, { ignoreKeys: ignorePatterns });
  }, [reference, target, ignorePatterns]);

  const diffSuccess = result?.ok ? result : null;
  const diffError = result && !result.ok ? result.error : null;

  const outputText = useMemo(() => {
    if (!diffSuccess) return "";
    if (tab === "json") return buildJsonReport(diffSuccess);
    if (tab === "template") return buildMissingTemplate(diffSuccess);
    return buildTextReport(diffSuccess);
  }, [diffSuccess, tab]);

  const findings = useMemo(() => (diffSuccess ? collectFindings(diffSuccess) : []), [diffSuccess]);
  const visibleFindings = findings.slice(0, 150);

  const status = (() => {
    if (reference.trim() === "" && target.trim() === "") {
      return {
        tone: "idle" as const,
        title: "Waiting for two .env files",
        detail:
          "Paste the reference file and the target file, or click Load Example to see a release check with missing keys, a blank value, and a stale placeholder.",
      };
    }
    if (referenceError || targetError) {
      return {
        tone: "error" as const,
        title: "Fix the parse error to compare",
        detail: "The exact line and column are shown under the file that failed to parse.",
      };
    }
    if (diffError) {
      return { tone: "error" as const, title: "Comparison failed", detail: diffError };
    }
    if (!diffSuccess) {
      return {
        tone: "idle" as const,
        title: "Waiting for both files",
        detail: "Paste a .env file into Reference and into Target to start the parity check.",
      };
    }
    const { summary } = diffSuccess;
    if (summary.ready) {
      return {
        tone: "ready" as const,
        title: "READY - every reference key is set in the target",
        detail: `${summary.matched} matching, ${summary.valueChanges} with a different value${
          summary.valueChanges === 1 ? "" : "s"
        }, ${summary.extra} extra in target, ${summary.duplicates} duplicate key warning${
          summary.duplicates === 1 ? "" : "s"
        }.`,
      };
    }
    const parts: string[] = [];
    if (summary.missing > 0) parts.push(`${summary.missing} missing`);
    if (summary.blank > 0) parts.push(`${summary.blank} blank`);
    if (summary.placeholder > 0) parts.push(`${summary.placeholder} placeholder`);
    return {
      tone: "blocked" as const,
      title: `NOT READY - ${parts.join(", ")} in the target`,
      detail: `${summary.referenceKeys} reference keys, ${summary.targetKeys} target keys. Review the findings below before deploy.`,
    };
  })();

  const statusClass =
    status.tone === "error" || status.tone === "blocked"
      ? "border-danger/30 bg-danger/10 text-danger"
      : status.tone === "ready"
        ? "border-success/30 bg-success/10 text-ink"
        : "border-border-default bg-subtle text-ink";

  const statusIcon =
    status.tone === "error" || status.tone === "blocked" ? (
      <AlertTriangle size={14} strokeWidth={1.75} className="text-danger" />
    ) : status.tone === "ready" ? (
      <CheckCircle2 size={14} strokeWidth={1.75} className="text-success" />
    ) : (
      <Info size={14} strokeWidth={1.75} className="text-accent" />
    );

  const summary = diffSuccess?.summary;

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Compare files"
      outputText={outputText}
      error={runError}
      chainTargets={tab === "json" ? meta.chainTargets : []}
      onRun={() => {
        if (reference.trim() === "" || target.trim() === "") {
          setRunError(
            "Paste a .env file into both Reference and Target first, or click Load Example.",
          );
          return;
        }
        if (referenceError || targetError) {
          setRunError("Fix the parse error shown under the file before comparing.");
          return;
        }
        setRunError(null);
      }}
      onLoadExample={() => {
        setReference(SAMPLE_REFERENCE);
        setTarget(SAMPLE_TARGET);
        setIgnoreInput("");
        setTab("report");
        setRunError(null);
      }}
      onClear={() => {
        setReference("");
        setTarget("");
        setIgnoreInput("");
        setTab("report");
        setRunError(null);
      }}
      onShareState={
        reference.length + target.length <= SHARE_HASH_LIMIT
          ? async () =>
              encodeStateToHash<SharedState>({
                reference,
                target,
                ignoreKeys: ignoreInput,
                tab,
              })
          : undefined
      }
    >
      <div className="flex min-w-0 flex-col gap-4">
        <EnvEditor
          id="env-reference"
          label="Reference .env (production or .env.example)"
          value={reference}
          onChange={(value) => {
            setReference(value);
            setRunError(null);
          }}
          error={referenceError}
          placeholder="STRIPE_SECRET_KEY=...\nDATABASE_URL=..."
          bytes={referenceBytes}
        />
        <EnvEditor
          id="env-target"
          label="Target .env (the file you deploy with)"
          value={target}
          onChange={(value) => {
            setTarget(value);
            setRunError(null);
          }}
          error={targetError}
          placeholder="STRIPE_SECRET_KEY=\nDATABASE_URL=..."
          bytes={targetBytes}
        />

        <section
          className="ph-no-capture rounded-md border border-border-default bg-surface p-3"
          data-ph-no-capture
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="ignore-keys" className="text-xs font-medium text-ink">
              Ignore keys on both sides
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
            placeholder="OPTIONAL_KEY, DEBUG_*, *_ONLY_IN_LOCAL"
            className="ph-no-capture mt-2 w-full resize-y rounded-md border border-border-default bg-canvas p-2.5 font-mono text-[12px] leading-5 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            data-ph-no-capture
          />
          <p className="mt-2 text-[11px] leading-relaxed text-ink-muted">
            Comma or newline separated, matched against key names only. <code>*</code> is the only
            wildcard. Use it for keys that are meant to exist in one environment only, such as{" "}
            <code>DEBUG</code> or <code>LOCAL_*</code>.
          </p>
        </section>

        <p className="text-[11px] leading-relaxed text-ink-muted">
          Values are compared in memory but never written to the report. A share link embeds a
          compressed copy of both files, so treat a shared URL like the files themselves.
        </p>
      </div>

      <div className="flex min-w-0 flex-col gap-3">
        <output
          aria-live="polite"
          className={`ph-no-capture flex items-start gap-2 rounded-md border px-3 py-2.5 text-xs ${statusClass}`}
          data-ph-no-capture
        >
          <span className="mt-0.5 shrink-0">{statusIcon}</span>
          <span className="min-w-0">
            <span className="block font-medium">{status.title}</span>
            <span className="mt-0.5 block break-words leading-relaxed text-ink-muted">
              {status.detail}
            </span>
          </span>
        </output>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div className="rounded-md border border-border-default bg-surface p-2.5">
            <p className="flex items-center gap-1 text-[11px] text-ink-muted">
              <Minus size={12} strokeWidth={1.75} className="text-danger" />
              Missing
            </p>
            <p className="mt-0.5 font-mono text-sm tabular-nums text-ink">
              {summary?.missing ?? "-"}
            </p>
          </div>
          <div className="rounded-md border border-border-default bg-surface p-2.5">
            <p className="flex items-center gap-1 text-[11px] text-ink-muted">
              <AlertCircle size={12} strokeWidth={1.75} className="text-danger" />
              Blank
            </p>
            <p className="mt-0.5 font-mono text-sm tabular-nums text-ink">
              {summary?.blank ?? "-"}
            </p>
          </div>
          <div className="rounded-md border border-border-default bg-surface p-2.5">
            <p className="flex items-center gap-1 text-[11px] text-ink-muted">
              <AlertTriangle size={12} strokeWidth={1.75} className="text-danger" />
              Placeholder
            </p>
            <p className="mt-0.5 font-mono text-sm tabular-nums text-ink">
              {summary?.placeholder ?? "-"}
            </p>
          </div>
          <div className="rounded-md border border-border-default bg-surface p-2.5">
            <p className="flex items-center gap-1 text-[11px] text-ink-muted">
              <Plus size={12} strokeWidth={1.75} className="text-accent" />
              Extra
            </p>
            <p className="mt-0.5 font-mono text-sm tabular-nums text-ink">
              {summary?.extra ?? "-"}
            </p>
          </div>
        </div>

        {visibleFindings.length > 0 && (
          <div
            className="ph-no-capture flex max-h-56 flex-col gap-1.5 overflow-y-auto"
            data-ph-no-capture
          >
            {visibleFindings.map((item) => (
              <div
                key={`${item.kind}-${item.key}-${item.detail}`}
                className={`flex items-start justify-between gap-2 rounded-md border px-2.5 py-1.5 text-[11px] leading-relaxed ${KIND_STYLE[item.kind]}`}
              >
                <span className="min-w-0 break-all font-mono font-medium">{item.key}</span>
                <span className="shrink-0 text-ink-muted">
                  <span className="font-mono">{KIND_LABEL[item.kind]}</span> · {item.detail}
                </span>
              </div>
            ))}
            {findings.length > visibleFindings.length && (
              <p className="px-1 text-[11px] text-ink-muted">
                Showing {visibleFindings.length} of {findings.length} findings. Copy the report for
                the full list.
              </p>
            )}
          </div>
        )}

        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tool-output" className="font-medium text-ink">
            {tab === "report"
              ? "Parity report (text)"
              : tab === "json"
                ? "Parity report (JSON)"
                : "Template for missing keys"}
          </label>
          <div className="inline-flex rounded-md border border-border-default bg-subtle p-0.5 text-[11px]">
            {TABS.map((option) => {
              const Icon = option.icon;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={tab === option.value}
                  onClick={() => setTab(option.value)}
                  className={`inline-flex items-center gap-1 rounded px-2 py-1 font-medium transition-colors ${
                    tab === option.value
                      ? "bg-surface text-ink shadow-sm"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  <Icon size={12} strokeWidth={1.75} />
                  {option.label}
                </button>
              );
            })}
          </div>
        </div>

        <textarea
          id="tool-output"
          readOnly
          value={outputText}
          spellCheck={false}
          placeholder="Missing keys, blank values, placeholders, duplicates, and differing values appear here with line numbers."
          className="ph-no-capture min-h-[360px] w-full min-w-0 flex-1 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[460px]"
          data-ph-no-capture
        />

        <p className="text-[11px] leading-relaxed text-ink-muted">
          The check answers one question: does the target define every key the reference needs with
          a real value? It does not read secret managers, validate value formats, or prove that a
          secret is correct. Those checks belong in the deploy pipeline.
        </p>
      </div>
    </ToolWorkspace>
  );
}
