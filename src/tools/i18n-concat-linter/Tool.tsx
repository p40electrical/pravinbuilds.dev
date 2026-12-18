import { AlertTriangle, Braces, FileCode, Info, ListChecks } from "lucide-react";
import { type ChangeEvent, useEffect, useMemo, useRef, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import { lintI18nSource, SAMPLE_SOURCE } from "./logic";
import { meta } from "./meta";

const SHARE_HASH_LIMIT = 16_000;

type OutputTab = "report" | "json" | "eslint";

const TABS: { value: OutputTab; label: string; icon: typeof FileCode }[] = [
  { value: "report", label: "Findings", icon: ListChecks },
  { value: "json", label: "JSON report", icon: Braces },
  { value: "eslint", label: "ESLint config", icon: FileCode },
];

interface SharedState {
  input?: string;
  tab?: OutputTab;
}

export default function Tool() {
  const [input, setInput] = useState("");
  const [tab, setTab] = useState<OutputTab>("report");
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      setInput(chained);
      return;
    }
    decodeStateFromHash<SharedState>().then((restored) => {
      if (!restored) return;
      if (typeof restored.input === "string" && restored.input) setInput(restored.input);
      if (restored.tab === "report" || restored.tab === "json" || restored.tab === "eslint") {
        setTab(restored.tab);
      }
    });
  }, []);

  const result = useMemo(() => lintI18nSource(input), [input]);

  const outputText = result.ok
    ? tab === "report"
      ? result.reportText
      : tab === "json"
        ? result.jsonText
        : result.eslintConfigText
    : "";

  const handleFileUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setInput(text);
    setError(null);
    event.target.value = "";
  };

  const handleClear = () => {
    setInput("");
    setTab("report");
    setError(null);
  };

  const inputBytes = useMemo(() => (input ? new TextEncoder().encode(input).length : 0), [input]);

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Lint source"
      chainTargets={meta.chainTargets}
      outputText={outputText}
      error={error ?? (result.ok || !input.trim() ? null : result.error)}
      onRun={() => {
        if (!input.trim()) {
          setError("Paste a React, JSX, or TSX file first, or click Load Example.");
          return;
        }
        setError(null);
      }}
      onLoadExample={() => {
        setInput(SAMPLE_SOURCE);
        setTab("report");
        setError(null);
      }}
      onClear={handleClear}
      onShareState={
        input.length <= SHARE_HASH_LIMIT ? async () => encodeStateToHash({ input, tab }) : undefined
      }
    >
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="i18n-source-input" className="font-medium text-ink">
            React / JSX / TSX source
          </label>
          <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
            <span>{inputBytes} B</span>
            <input
              ref={fileInputRef}
              type="file"
              accept=".jsx,.tsx,.js,.ts,text/plain"
              onChange={handleFileUpload}
              className="hidden ph-no-capture"
              data-ph-no-capture
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1 rounded border border-border-default bg-surface px-2 py-0.5 font-sans text-[11px] font-medium text-ink transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              Open file
            </button>
          </div>
        </div>

        <textarea
          id="i18n-source-input"
          value={input}
          onChange={(event) => {
            setInput(event.target.value);
            setError(null);
          }}
          spellCheck={false}
          placeholder={
            'const greeting = t("cart.greeting") + ", " + name;\n\n<p><Trans>Hello</Trans> and <Trans>World</Trans></p>'
          }
          className="ph-no-capture min-h-[360px] w-full min-w-0 resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[13px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[480px]"
          data-ph-no-capture
        />

        <p className="text-[11px] leading-relaxed text-ink-muted">
          Calls checked: <code className="font-mono">t()</code>,{" "}
          <code className="font-mono">i18n.t()</code>,{" "}
          <code className="font-mono">translate()</code>, <code className="font-mono">$t()</code>,
          and <code className="font-mono">&lt;Trans&gt;</code>. Lines with{" "}
          <code className="font-mono">eslint-disable</code> or{" "}
          <code className="font-mono">i18n-concat-ignore</code> are skipped.
        </p>
      </div>

      <div className="flex min-w-0 flex-col gap-3">
        <output
          className="ph-no-capture rounded-md border border-border-default bg-subtle px-3 py-2.5 text-xs text-ink"
          data-ph-no-capture
        >
          {result.ok ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">
                  {result.stats.findings === 0
                    ? "No concatenated translation strings found"
                    : `${result.stats.findings} finding${result.stats.findings === 1 ? "" : "s"}`}
                </span>
                <span className="font-mono text-[11px] tabular-nums text-ink-muted">
                  {result.stats.lines.toLocaleString("en-US")} lines ·{" "}
                  {result.stats.translationCalls} call
                  {result.stats.translationCalls === 1 ? "" : "s"} · {result.stats.transComponents}{" "}
                  &lt;Trans&gt;
                </span>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div className="rounded border border-border-default bg-surface px-2 py-1.5">
                  <div className="text-[10px] uppercase tracking-wide text-ink-muted">+ concat</div>
                  <div className="font-mono text-[13px] tabular-nums text-ink">
                    {result.stats.byRule["concat-plus"]}
                  </div>
                </div>
                <div className="rounded border border-border-default bg-surface px-2 py-1.5">
                  <div className="text-[10px] uppercase tracking-wide text-ink-muted">Template</div>
                  <div className="font-mono text-[13px] tabular-nums text-ink">
                    {result.stats.byRule["template-literal-concat"]}
                  </div>
                </div>
                <div className="rounded border border-border-default bg-surface px-2 py-1.5">
                  <div className="text-[10px] uppercase tracking-wide text-ink-muted">
                    JSX split
                  </div>
                  <div className="font-mono text-[13px] tabular-nums text-ink">
                    {result.stats.byRule["jsx-fragment-siblings"] +
                      result.stats.byRule["trans-concat"]}
                  </div>
                </div>
                <div className="rounded border border-border-default bg-surface px-2 py-1.5">
                  <div className="text-[10px] uppercase tracking-wide text-ink-muted">
                    Dynamic key
                  </div>
                  <div className="font-mono text-[13px] tabular-nums text-accent">
                    {result.stats.byRule["dynamic-key-concat"]}
                  </div>
                </div>
              </div>
            </>
          ) : (
            <span className="flex items-start gap-2 text-ink-muted">
              <Info size={14} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />
              <span>
                {input.trim()
                  ? "Fix the input to run the linter."
                  : "Load Example to lint a cart summary component with flagged and safe i18n patterns."}
              </span>
            </span>
          )}
        </output>

        {result.ok && result.findings.length > 0 && (
          <div
            className="flex max-h-40 flex-col gap-1.5 overflow-y-auto ph-no-capture"
            data-ph-no-capture
          >
            {result.findings.map((finding) => (
              <div
                key={`${finding.rule}-${finding.line}-${finding.column}`}
                className="flex items-start gap-1.5 rounded-md border border-danger/30 bg-danger/10 px-2.5 py-1.5 text-[11px] leading-relaxed text-danger"
              >
                <AlertTriangle size={12} strokeWidth={1.75} className="mt-0.5 shrink-0" />
                <span className="min-w-0">
                  <span className="font-mono tabular-nums">
                    L{finding.line}:{finding.column}
                  </span>{" "}
                  <span className="font-mono">{finding.rule}</span> {finding.message}
                </span>
              </div>
            ))}
          </div>
        )}

        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tool-output" className="font-medium text-ink">
            {tab === "report"
              ? "Findings report"
              : tab === "json"
                ? "JSON diagnostics"
                : "ESLint flat config snippet"}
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
          placeholder="Line-numbered findings, JSON diagnostics, and the ESLint config appear here."
          className="ph-no-capture min-h-[380px] w-full min-w-0 flex-1 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[480px]"
          data-ph-no-capture
        />

        <p className="text-[11px] leading-relaxed text-ink-muted">
          Pattern-based scanner: comments and string literals are masked before matching, and
          template literal expressions are scanned recursively. It reports line and column positions
          but does not type-check or resolve variables.
        </p>
      </div>
    </ToolWorkspace>
  );
}
