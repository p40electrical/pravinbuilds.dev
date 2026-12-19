import { AlertTriangle, FileCode, Info, ListChecks, ShieldCheck } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import { generateOpenGuardrailPolicy, SAMPLE_SPEC } from "./logic";
import { meta } from "./meta";

const SHARE_HASH_LIMIT = 16_000;

type OutputTab = "policy" | "specs" | "audit";

const TABS: { value: OutputTab; label: string; icon: typeof FileCode }[] = [
  { value: "policy", label: "MCP policy", icon: FileCode },
  { value: "specs", label: "Scene specs", icon: ListChecks },
  { value: "audit", label: "Coverage audit", icon: ShieldCheck },
];

interface SharedState {
  input?: string;
  tab?: OutputTab;
}

export default function Tool() {
  const [input, setInput] = useState("");
  const [tab, setTab] = useState<OutputTab>("policy");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      setInput(chained);
      return;
    }
    decodeStateFromHash<SharedState>().then((restored) => {
      if (!restored) return;
      if (typeof restored.input === "string" && restored.input) setInput(restored.input);
      if (restored.tab === "policy" || restored.tab === "specs" || restored.tab === "audit") {
        setTab(restored.tab);
      }
    });
  }, []);

  const result = useMemo(() => generateOpenGuardrailPolicy(input), [input]);

  const outputText = result.ok
    ? tab === "policy"
      ? result.policyYaml
      : tab === "specs"
        ? result.specsText
        : result.auditText
    : "";

  const handleClear = () => {
    setInput("");
    setTab("policy");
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
      primaryLabel="Generate policy"
      chainTargets={meta.chainTargets}
      outputText={outputText}
      error={
        error ??
        (result.ok || !input.trim()
          ? null
          : result.line
            ? `Line ${result.line}, Col ${result.column ?? 1}: ${result.error}`
            : result.error)
      }
      onRun={() => {
        if (!input.trim()) {
          setError("Paste a policy spec first, or click Load Example.");
          return;
        }
        setError(null);
      }}
      onLoadExample={() => {
        setInput(SAMPLE_SPEC);
        setTab("policy");
        setError(null);
      }}
      onClear={handleClear}
      onShareState={
        input.length <= SHARE_HASH_LIMIT ? async () => encodeStateToHash({ input, tab }) : undefined
      }
    >
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="guardrail-spec-input" className="font-medium text-ink">
            Policy spec (JSON)
          </label>
          <span className="font-mono text-[11px] tabular-nums">{inputBytes} B</span>
        </div>

        <textarea
          id="guardrail-spec-input"
          value={input}
          onChange={(event) => {
            setInput(event.target.value);
            setError(null);
          }}
          spellCheck={false}
          placeholder={
            '{\n  "rules": [\n    { "name": "workspace-delete", "tools": ["delete_file", "rm_*"], "scene": "file-cleanup" }\n  ],\n  "destructiveHintPolicy": { "scene": "file-cleanup" },\n  "observedTools": ["read_file", "delete_file"]\n}'
          }
          className="ph-no-capture min-h-[360px] w-full min-w-0 resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[13px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[460px]"
          data-ph-no-capture
        />

        <p className="text-[11px] leading-relaxed text-ink-muted">
          <span className="font-medium text-ink">Rules</span> need{" "}
          <code className="font-mono">name</code>, <code className="font-mono">tools</code> (Go
          path.Match patterns), and <code className="font-mono">scene</code>. Optional{" "}
          <code className="font-mono">when</code> takes <code className="font-mono">arg</code> plus
          one of <code className="font-mono">equals</code>,{" "}
          <code className="font-mono">notEquals</code>,{" "}
          <code className="font-mono">matchesRegex</code>,{" "}
          <code className="font-mono">notMatchesRegex</code>, or{" "}
          <code className="font-mono">notReadOnlySql: true</code>.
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
                <span className="flex items-center gap-1.5 font-medium">
                  <ShieldCheck size={14} strokeWidth={1.75} className="text-accent" />
                  defaultAction: deny
                </span>
                <span className="font-mono text-[11px] tabular-nums text-ink-muted">
                  {result.stats.ruleCount} rule{result.stats.ruleCount === 1 ? "" : "s"} ·{" "}
                  {result.stats.sceneCount} scene{result.stats.sceneCount === 1 ? "" : "s"} ·{" "}
                  {result.stats.checkCount} check{result.stats.checkCount === 1 ? "" : "s"}
                </span>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div className="rounded border border-border-default bg-surface px-2 py-1.5">
                  <div className="text-[10px] uppercase tracking-wide text-ink-muted">
                    Unmatched tools
                  </div>
                  <div className="font-mono text-[13px] tabular-nums text-ink">Denied</div>
                </div>
                <div className="rounded border border-border-default bg-surface px-2 py-1.5">
                  <div className="text-[10px] uppercase tracking-wide text-ink-muted">
                    Gated by rule
                  </div>
                  <div className="font-mono text-[13px] tabular-nums text-ink">
                    {result.stats.gatedByRuleCount}
                  </div>
                </div>
                <div className="rounded border border-border-default bg-surface px-2 py-1.5">
                  <div className="text-[10px] uppercase tracking-wide text-ink-muted">
                    Destructive fallback
                  </div>
                  <div className="font-mono text-[13px] tabular-nums text-ink">
                    {result.stats.gatedFallbackCount}
                  </div>
                </div>
                <div className="rounded border border-border-default bg-surface px-2 py-1.5">
                  <div className="text-[10px] uppercase tracking-wide text-ink-muted">
                    Denied by default
                  </div>
                  <div className="font-mono text-[13px] tabular-nums text-accent">
                    {result.stats.deniedByDefaultCount + result.stats.deniedDestructiveCount}
                  </div>
                </div>
              </div>
              {result.stats.observedCount === 0 && (
                <p className="mt-2 text-[11px] leading-relaxed text-ink-muted">
                  Add <code className="font-mono">observedTools</code> from an MCP tools/list call
                  to audit which tools are gated and which fall through to defaultAction: deny.
                </p>
              )}
            </>
          ) : (
            <span className="flex items-start gap-2 text-ink-muted">
              <Info size={14} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />
              <span>
                {input.trim()
                  ? "Fix the spec to generate the deny-by-default policy and GuardrailSpec files."
                  : "Load Example to see a two-scene policy with a when predicate, destructiveHint fallback, and observed tools."}
              </span>
            </span>
          )}
        </output>

        {result.ok && result.warnings.length > 0 && (
          <ul className="space-y-1 rounded-md border border-border-default bg-surface p-2.5 text-[11px] leading-relaxed text-ink-muted">
            {result.warnings.map((warning) => (
              <li key={warning} className="flex gap-1.5">
                <AlertTriangle
                  size={12}
                  strokeWidth={1.75}
                  className="mt-0.5 shrink-0 text-accent"
                />
                <span className="min-w-0">{warning}</span>
              </li>
            ))}
          </ul>
        )}

        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tool-output" className="font-medium text-ink">
            {tab === "policy"
              ? "MCP proxy policy (guardrail-policy.yaml)"
              : tab === "specs"
                ? "GuardrailSpec files (guardrail.open/v1alpha1)"
                : "Coverage audit and apply commands"}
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
          placeholder="The deny-by-default MCP policy, GuardrailSpec files, and coverage audit appear here."
          className="ph-no-capture min-h-[380px] w-full min-w-0 flex-1 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[480px]"
          data-ph-no-capture
        />

        <p className="text-[11px] leading-relaxed text-ink-muted">
          The generated policy always sets <code className="font-mono">defaultAction: deny</code>.
          Rules are checked in order and the first match wins. Each scene key becomes one
          GuardrailSpec file that you publish with{" "}
          <code className="font-mono">guardrailctl scene create</code>.
        </p>
      </div>
    </ToolWorkspace>
  );
}
