import { AlertTriangle, Braces, Calculator, FileJson, Info } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  analyzeDecisionSpec,
  DECISION_MODELS,
  DEFAULT_CALLS_PER_DAY,
  DEFAULT_ENDPOINT,
  DEFAULT_MODEL_ID,
  DEFAULT_OUTPUT_TOKENS,
  type EndpointKind,
  SAMPLE_SPEC,
} from "./logic";
import { meta } from "./meta";

const SHARE_HASH_LIMIT = 16_000;

type OutputTab = "request" | "schema" | "cost";

const TABS: { value: OutputTab; label: string; icon: typeof FileJson }[] = [
  { value: "request", label: "Request JSON", icon: FileJson },
  { value: "schema", label: "Answer schema", icon: Braces },
  { value: "cost", label: "Cost report", icon: Calculator },
];

interface SharedState {
  input?: string;
  modelId?: string;
  endpoint?: EndpointKind;
  callsPerDay?: string;
  outputTokens?: string;
  measuredTokens?: string;
  tab?: OutputTab;
}

function formatUSD(value: number): string {
  if (!Number.isFinite(value)) return "$0.00";
  if (value === 0) return "$0.00";
  const abs = Math.abs(value);
  if (abs < 0.01) return `$${value.toFixed(8).replace(/0+$/, "").replace(/\.$/, "")}`;
  if (abs < 1) return `$${value.toFixed(4)}`;
  return `$${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

const fieldClass =
  "h-8 w-full rounded-md border border-border-default bg-surface px-2 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const labelClass = "flex flex-col gap-1 text-[11px] font-medium text-ink-muted";

export default function Tool() {
  const [input, setInput] = useState("");
  const [modelId, setModelId] = useState(DEFAULT_MODEL_ID);
  const [endpoint, setEndpoint] = useState<EndpointKind>(DEFAULT_ENDPOINT);
  const [callsPerDay, setCallsPerDay] = useState(String(DEFAULT_CALLS_PER_DAY));
  const [outputTokens, setOutputTokens] = useState(String(DEFAULT_OUTPUT_TOKENS));
  const [measuredTokens, setMeasuredTokens] = useState("");
  const [tab, setTab] = useState<OutputTab>("request");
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
      if (restored.modelId && DECISION_MODELS.some((model) => model.id === restored.modelId)) {
        setModelId(restored.modelId);
      }
      if (restored.endpoint === "gemini" || restored.endpoint === "openrouter") {
        setEndpoint(restored.endpoint);
      }
      if (typeof restored.callsPerDay === "string") setCallsPerDay(restored.callsPerDay);
      if (typeof restored.outputTokens === "string") setOutputTokens(restored.outputTokens);
      if (typeof restored.measuredTokens === "string") setMeasuredTokens(restored.measuredTokens);
      if (restored.tab === "request" || restored.tab === "schema" || restored.tab === "cost") {
        setTab(restored.tab);
      }
    });
  }, []);

  const result = useMemo(() => {
    const calls = callsPerDay.trim() === "" ? Number.NaN : Number(callsPerDay);
    const out = outputTokens.trim() === "" ? Number.NaN : Number(outputTokens);
    const measured = measuredTokens.trim() === "" ? null : Number(measuredTokens);
    const precheck = analyzeDecisionSpec(input, {
      modelId,
      endpoint,
      callsPerDay: calls,
      outputTokensPerCall: out,
      measuredInputTokens: measured,
    });
    return precheck;
  }, [input, modelId, endpoint, callsPerDay, outputTokens, measuredTokens]);

  const outputText = result.ok
    ? tab === "request"
      ? result.requestJson
      : tab === "schema"
        ? result.schemaJson
        : result.costReport
    : "";

  const handleSelectModel = (nextModelId: string) => {
    setModelId(nextModelId);
    const model = DECISION_MODELS.find((item) => item.id === nextModelId);
    if (model && model.api !== "gemini") setEndpoint("openrouter");
  };

  const handleLoadExample = () => {
    setInput(SAMPLE_SPEC);
    setModelId(DEFAULT_MODEL_ID);
    setEndpoint(DEFAULT_ENDPOINT);
    setCallsPerDay(String(DEFAULT_CALLS_PER_DAY));
    setOutputTokens(String(DEFAULT_OUTPUT_TOKENS));
    setMeasuredTokens("");
    setTab("request");
    setError(null);
  };

  const handleClear = () => {
    setInput("");
    setModelId(DEFAULT_MODEL_ID);
    setEndpoint(DEFAULT_ENDPOINT);
    setCallsPerDay(String(DEFAULT_CALLS_PER_DAY));
    setOutputTokens(String(DEFAULT_OUTPUT_TOKENS));
    setMeasuredTokens("");
    setTab("request");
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
      primaryLabel="Build schema & cost"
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
          setError("Paste a decision spec first, or click Load Example.");
          return;
        }
        setError(null);
      }}
      onLoadExample={handleLoadExample}
      onClear={handleClear}
      onShareState={
        input.length <= SHARE_HASH_LIMIT
          ? async () =>
              encodeStateToHash({
                input,
                modelId,
                endpoint,
                callsPerDay,
                outputTokens,
                measuredTokens,
                tab,
              })
          : undefined
      }
    >
      <div className="flex min-w-0 flex-col gap-3">
        <div
          className="ph-no-capture rounded-md border border-border-default bg-subtle p-3"
          data-ph-no-capture
        >
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className={labelClass}>
              Decision model
              <select
                aria-label="Decision model"
                value={modelId}
                onChange={(event) => handleSelectModel(event.target.value)}
                className={fieldClass}
              >
                {DECISION_MODELS.map((model) => (
                  <option key={model.id} value={model.id}>
                    {model.label}
                  </option>
                ))}
              </select>
            </label>

            <label className={labelClass}>
              Endpoint shape
              <select
                aria-label="Endpoint shape"
                value={endpoint}
                onChange={(event) => setEndpoint(event.target.value as EndpointKind)}
                className={fieldClass}
              >
                <option value="gemini">Gemini Decisions API</option>
                <option value="openrouter">OpenRouter Decisions API</option>
              </select>
            </label>

            <label className={labelClass}>
              Calls per day
              <input
                type="number"
                min={0}
                step={1}
                inputMode="numeric"
                value={callsPerDay}
                onChange={(event) => setCallsPerDay(event.target.value)}
                className={`${fieldClass} font-mono tabular-nums`}
              />
            </label>

            <label className={labelClass}>
              LLM output tokens / call
              <input
                type="number"
                min={0}
                step={1}
                inputMode="numeric"
                value={outputTokens}
                onChange={(event) => setOutputTokens(event.target.value)}
                className={`${fieldClass} font-mono tabular-nums`}
              />
            </label>

            <label className={`${labelClass} sm:col-span-2`}>
              Measured input tokens per call (optional override)
              <input
                type="number"
                min={1}
                step={1}
                inputMode="numeric"
                value={measuredTokens}
                onChange={(event) => setMeasuredTokens(event.target.value)}
                placeholder="Leave empty to use the bytes / 4 estimate"
                className={`${fieldClass} font-mono tabular-nums`}
              />
            </label>
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-ink-muted">
            Shared state is billed once per request. Output tokens apply only to the generative LLM
            baseline in the comparison, not to decision models.
          </p>
        </div>

        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="decision-spec-input" className="font-medium text-ink">
            Decision spec (JSON)
          </label>
          <span className="font-mono text-[11px] tabular-nums">{inputBytes} B</span>
        </div>

        <textarea
          id="decision-spec-input"
          value={input}
          onChange={(event) => {
            setInput(event.target.value);
            setError(null);
          }}
          spellCheck={false}
          placeholder={
            '{\n  "state": "Customer message ...",\n  "questions": {\n    "is_damaged": { "type": "noul", "instructions": "Did the item arrive damaged?" },\n    "queue": { "type": "choice", "instructions": "Which queue?", "criteria": { "billing": "...", "replacements": "..." } }\n  }\n}'
          }
          className="ph-no-capture min-h-[340px] w-full min-w-0 resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[13px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[400px]"
          data-ph-no-capture
        />

        <p className="text-[11px] leading-relaxed text-ink-muted">
          Question types: <code className="font-mono">noul</code> (yes/no, optional{" "}
          <code className="font-mono">true_description</code> /{" "}
          <code className="font-mono">false_description</code>),{" "}
          <code className="font-mono">choice</code> (2–255 named options), and{" "}
          <code className="font-mono">score</code> (2–255 ordered levels, lowest first).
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
                  {result.costs.model.label} · {result.costs.callsPerDay.toLocaleString("en-US")}{" "}
                  calls/day
                </span>
                <span className="font-mono text-[11px] tabular-nums text-ink-muted">
                  {result.stats.questionCount} question
                  {result.stats.questionCount === 1 ? "" : "s"} ·{" "}
                  {result.stats.inputTokensPerCall.toLocaleString("en-US")} tokens/call
                </span>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div className="rounded border border-border-default bg-surface px-2 py-1.5">
                  <div className="text-[10px] uppercase tracking-wide text-ink-muted">Per call</div>
                  <div className="font-mono text-[13px] tabular-nums text-ink">
                    {formatUSD(result.costs.costPerCallUSD)}
                  </div>
                </div>
                <div className="rounded border border-border-default bg-surface px-2 py-1.5">
                  <div className="text-[10px] uppercase tracking-wide text-ink-muted">
                    Per 1k calls
                  </div>
                  <div className="font-mono text-[13px] tabular-nums text-ink">
                    {formatUSD(result.costs.costPer1kUSD)}
                  </div>
                </div>
                <div className="rounded border border-border-default bg-surface px-2 py-1.5">
                  <div className="text-[10px] uppercase tracking-wide text-ink-muted">
                    30-day month
                  </div>
                  <div className="font-mono text-[13px] tabular-nums text-ink">
                    {formatUSD(result.costs.costPerMonthUSD)}
                  </div>
                </div>
                <div className="rounded border border-border-default bg-surface px-2 py-1.5">
                  <div className="text-[10px] uppercase tracking-wide text-ink-muted">
                    vs LLM baseline
                  </div>
                  <div className="font-mono text-[13px] tabular-nums text-accent">
                    {result.costs.savingsPct >= 0 ? "−" : "+"}
                    {Math.abs(result.costs.savingsPct).toFixed(1)}%
                  </div>
                </div>
              </div>
            </>
          ) : (
            <span className="flex items-start gap-2 text-ink-muted">
              <Info size={14} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />
              <span>
                {input.trim()
                  ? "Fix the spec to build the request, answer schema, and cost report."
                  : "Load Example to see a support-ticket routing spec with noul, choice, and score questions."}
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
            {tab === "request"
              ? "Request body"
              : tab === "schema"
                ? "Answer JSON Schema (draft 2020-12)"
                : "Cost report"}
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
          placeholder="Request JSON, the answer schema, and the cost report appear here."
          className="ph-no-capture min-h-[360px] w-full min-w-0 flex-1 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[440px]"
          data-ph-no-capture
        />

        <p className="text-[11px] leading-relaxed text-ink-muted">
          Prices checked 2026-12-18 from the Gemini API model page and OpenRouter model listings.
          Gemini endpoint uses <code className="font-mono">input</code> and OpenRouter uses{" "}
          <code className="font-mono">state</code>; the tool maps the shared state field and noul
          criteria keys for you.
        </p>
      </div>
    </ToolWorkspace>
  );
}
