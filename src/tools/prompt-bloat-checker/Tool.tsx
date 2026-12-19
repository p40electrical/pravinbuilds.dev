import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  Gauge,
  Info,
  Scissors,
  XCircle,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import { analyzePromptBloat, buildBloatReport, SAMPLE_RULES } from "./logic";
import { meta } from "./meta";

function formatNumber(value: number): string {
  return value.toLocaleString("en-US");
}

function levelStyles(level: "error" | "warning" | "info"): string {
  if (level === "error") return "border-danger/30 bg-danger/10 text-danger";
  if (level === "warning") return "border-accent/30 bg-accent/5 text-ink";
  return "border-border-default bg-subtle text-ink-muted";
}

function LevelIcon({ level }: { level: "error" | "warning" | "info" }) {
  if (level === "error")
    return <XCircle size={13} strokeWidth={1.75} className="mt-0.5 shrink-0" />;
  if (level === "warning")
    return <AlertTriangle size={13} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />;
  return <Info size={13} strokeWidth={1.75} className="mt-0.5 shrink-0" />;
}

function bloatStyles(label: "empty" | "tidy" | "moderate" | "heavy"): string {
  if (label === "heavy") return "text-danger";
  if (label === "moderate") return "text-accent";
  if (label === "tidy") return "text-success";
  return "text-ink-muted";
}

function bloatLabelText(label: "empty" | "tidy" | "moderate" | "heavy"): string {
  if (label === "heavy") return "Heavy bloat";
  if (label === "moderate") return "Moderate bloat";
  if (label === "tidy") return "Tidy";
  return "Waiting";
}

export default function Tool() {
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      setInput(chained);
      return;
    }
    decodeStateFromHash<{ input?: string }>().then((restored) => {
      if (restored?.input) setInput(restored.input);
    });
  }, []);

  const analysis = useMemo(() => analyzePromptBloat(input), [input]);
  const outputText = useMemo(
    () => (input.trim() ? buildBloatReport(analysis) : ""),
    [analysis, input],
  );

  const hasInput = input.trim().length > 0;
  const lineCount = input ? input.replace(/\r\n?/g, "\n").split("\n").length : 0;

  const handleClear = () => {
    setInput("");
    setError(null);
  };

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Audit prompt"
      outputText={outputText}
      error={error}
      chainTargets={meta.chainTargets}
      onRun={() => {
        if (!hasInput) {
          setError("Paste a .cursorrules file or system prompt first, or click Load Example.");
          return;
        }
        setError(null);
      }}
      onLoadExample={() => {
        setInput(SAMPLE_RULES);
        setError(null);
      }}
      onClear={handleClear}
      onShareState={async () => encodeStateToHash({ input })}
    >
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="prompt-rules-input" className="font-medium text-ink">
            Rules file or system prompt
          </label>
          <span className="font-mono text-[11px] tabular-nums">
            {formatNumber(input.length)} chars · {formatNumber(lineCount)} lines
          </span>
        </div>
        <textarea
          id="prompt-rules-input"
          value={input}
          onChange={(event) => {
            setInput(event.target.value);
            if (error) setError(null);
          }}
          spellCheck={false}
          placeholder={
            ".cursorrules, AGENTS.md, CLAUDE.md, .cursor/rules/*.mdc, or a system prompt..."
          }
          className="ph-no-capture min-h-[440px] w-full resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          data-ph-no-capture
        />
        <p className="text-[11px] leading-relaxed text-ink-muted">
          Markdown headings label a section. Bullets and paragraphs become rules. Fenced code blocks
          are measured for token cost but are not scanned as rules.
        </p>
      </div>

      <div className="flex min-w-0 flex-col gap-3">
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-md border border-border-default bg-surface p-2.5">
            <p className="flex items-center gap-1 text-[11px] text-ink-muted">
              <Gauge size={12} strokeWidth={1.75} />
              Bloat index
            </p>
            <p
              className={`mt-0.5 font-mono text-sm tabular-nums ${bloatStyles(
                analysis.summary.bloatLabel,
              )}`}
            >
              {analysis.summary.bloatIndex}
              <span className="text-[11px] text-ink-muted"> / 100</span>
            </p>
            <p className="text-[10px] text-ink-muted">
              {bloatLabelText(analysis.summary.bloatLabel)}
            </p>
          </div>
          <div className="rounded-md border border-border-default bg-surface p-2.5">
            <p className="flex items-center gap-1 text-[11px] text-ink-muted">
              <FileText size={12} strokeWidth={1.75} />
              Estimated tokens
            </p>
            <p className="mt-0.5 font-mono text-sm tabular-nums text-ink">
              ~{formatNumber(analysis.summary.estimatedTokens)}
            </p>
            <p className="text-[10px] text-ink-muted">about 4 chars per token</p>
          </div>
          <div className="rounded-md border border-border-default bg-surface p-2.5">
            <p className="flex items-center gap-1 text-[11px] text-ink-muted">
              <FileText size={12} strokeWidth={1.75} />
              Rules found
            </p>
            <p className="mt-0.5 font-mono text-sm tabular-nums text-ink">
              {formatNumber(analysis.summary.ruleCount)}
            </p>
            <p className="text-[10px] text-ink-muted">
              {formatNumber(analysis.findings.length)} finding
              {analysis.findings.length === 1 ? "" : "s"}
            </p>
          </div>
          <div className="rounded-md border border-border-default bg-surface p-2.5">
            <p className="flex items-center gap-1 text-[11px] text-ink-muted">
              <Scissors size={12} strokeWidth={1.75} />
              Trimmable
            </p>
            <p className="mt-0.5 font-mono text-sm tabular-nums text-ink">
              ~{formatNumber(analysis.summary.potentialSavingsTokens)}
            </p>
            <p className="text-[10px] text-ink-muted">tokens per request</p>
          </div>
        </div>

        <output
          className="ph-no-capture flex items-start gap-2 rounded-md border border-border-default bg-subtle px-3 py-2.5 text-xs text-ink"
          data-ph-no-capture
        >
          <span className="mt-0.5 shrink-0 rounded bg-accent/10 p-1 text-accent">
            {analysis.summary.bloatLabel === "tidy" ? (
              <CheckCircle2 size={12} strokeWidth={1.75} />
            ) : (
              <Info size={12} strokeWidth={1.75} />
            )}
          </span>
          <span className="min-w-0 break-words">
            <span className="block font-medium">
              {hasInput ? "What the audit sees" : "Waiting for a rules file"}
            </span>
            <span className="mt-0.5 block leading-relaxed text-ink-muted">{analysis.headline}</span>
          </span>
        </output>

        {hasInput && (
          <div
            className="ph-no-capture rounded-md border border-border-default bg-surface p-2.5"
            data-ph-no-capture
          >
            <p className="text-xs font-medium text-ink">Share of a context window</p>
            <div className="mt-2 flex flex-col gap-1.5">
              {analysis.budgets.map((budget) => (
                <div key={budget.windowTokens} className="flex items-center gap-2 text-[11px]">
                  <span className="w-14 shrink-0 font-mono tabular-nums text-ink-muted">
                    {budget.windowTokens / 1000}k
                  </span>
                  <span className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-subtle">
                    <span
                      className="block h-full rounded-full bg-accent"
                      style={{
                        width: `${Math.min(
                          100,
                          budget.sharePercent > 0 ? Math.max(2, budget.sharePercent) : 0,
                        )}%`,
                      }}
                    />
                  </span>
                  <span className="w-14 shrink-0 text-right font-mono tabular-nums text-ink">
                    {budget.sharePercent}%
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {hasInput && analysis.findings.length > 0 && (
          <div className="flex max-h-72 flex-col gap-1.5 overflow-y-auto">
            {analysis.findings.map((finding) => (
              <div
                key={finding.id}
                className={`flex items-start gap-1.5 rounded-md border px-2.5 py-1.5 text-[11px] leading-relaxed ${levelStyles(
                  finding.level,
                )}`}
              >
                <LevelIcon level={finding.level} />
                <span className="min-w-0 break-words">
                  <span className="mr-1 font-mono text-[10px] text-ink-muted">
                    L{finding.line}
                    {finding.endLine && finding.endLine !== finding.line
                      ? `–${finding.endLine}`
                      : ""}
                  </span>
                  {finding.message}
                  <span className="mt-0.5 block text-ink-muted">{finding.suggestion}</span>
                </span>
                {finding.tokens > 0 && (
                  <span className="ml-auto shrink-0 font-mono text-[10px] tabular-nums text-ink-muted">
                    ~{finding.tokens}t
                  </span>
                )}
              </div>
            ))}
          </div>
        )}

        {hasInput && analysis.rules.length > 0 && (
          <div className="min-w-0 overflow-x-auto rounded-md border border-border-default">
            <table className="w-full min-w-[440px] border-collapse text-left text-[11px]">
              <thead className="bg-subtle text-ink-muted">
                <tr>
                  <th scope="col" className="px-2.5 py-1.5 font-medium">
                    Line
                  </th>
                  <th scope="col" className="px-2.5 py-1.5 font-medium">
                    Rule
                  </th>
                  <th scope="col" className="px-2.5 py-1.5 font-medium">
                    Tokens
                  </th>
                  <th scope="col" className="px-2.5 py-1.5 font-medium">
                    Topics
                  </th>
                </tr>
              </thead>
              <tbody>
                {analysis.rules.map((rule) => (
                  <tr key={rule.id} className="border-t border-border-default align-top">
                    <td className="whitespace-nowrap px-2.5 py-1.5 font-mono tabular-nums text-ink-muted">
                      {rule.line}
                    </td>
                    <td className="px-2.5 py-1.5 leading-relaxed text-ink">
                      <span className="line-clamp-2">{rule.text}</span>
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-1.5 font-mono tabular-nums text-ink-muted">
                      {rule.tokens}
                    </td>
                    <td className="px-2.5 py-1.5 text-ink-muted">
                      {rule.intents.length > 0 ? rule.intents.join(", ") : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {hasInput && analysis.notes.length > 0 && (
          <ul className="space-y-1 rounded-md border border-border-default bg-surface p-2.5 text-[11px] leading-relaxed text-ink-muted">
            {analysis.notes.map((note) => (
              <li key={note} className="flex gap-1.5">
                <span className="mt-1.5 block h-1 w-1 shrink-0 rounded-full bg-accent" />
                <span className="min-w-0 break-words">{note}</span>
              </li>
            ))}
          </ul>
        )}

        <div className="flex min-h-6 items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tool-output" className="font-medium text-ink">
            Audit report (JSON)
          </label>
          <span className="font-mono text-[10px]">findings, rules, budgets</span>
        </div>
        <textarea
          id="tool-output"
          readOnly
          value={outputText}
          spellCheck={false}
          placeholder="Token estimate, findings, rule table, and context budgets appear here..."
          className="ph-no-capture min-h-[220px] w-full resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          data-ph-no-capture
        />
      </div>
    </ToolWorkspace>
  );
}
