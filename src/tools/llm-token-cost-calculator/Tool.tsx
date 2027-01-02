import {
  AlertTriangle,
  ArrowRight,
  Braces,
  Calculator,
  Clock,
  DollarSign,
  FileText,
  Info,
  Layers,
  ShieldCheck,
  SlidersHorizontal,
  Type,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  CACHE_RETENTION_LABELS,
  type CacheMode,
  type CacheRetention,
  type CalculatorInput,
  calculateLlmCost,
  DEFAULT_INPUT,
  estimateTokens,
  formatInt,
  formatPct,
  formatRate,
  formatSignedPct,
  formatUsd,
  hasCustomRates,
  MAX_CACHED_PREFIX_TOKENS,
  MAX_FRESH_INPUT_TOKENS,
  MAX_OUTPUT_TOKENS_PER_REQUEST,
  MAX_OVERRIDE_RATE,
  MAX_REQUESTS_PER_MONTH,
  MAX_SAMPLE_CHARS,
  MIN_OVERRIDE_RATE,
  MODEL_IDS,
  MODELS,
  PROVIDER_LABELS,
  PROVIDER_ORDER,
  SAMPLE_TEXTS,
  SCENARIO_PRESETS,
} from "./logic";
import { meta } from "./meta";

type OutputTab = "report" | "json";

interface SharedState {
  state?: Partial<CalculatorInput>;
  tab?: OutputTab;
}

const OUTPUT_TABS: { value: OutputTab; label: string; icon: typeof FileText }[] = [
  { value: "report", label: "Report", icon: FileText },
  { value: "json", label: "JSON", icon: Braces },
];

const inputClass =
  "ph-no-capture h-8 w-full min-w-0 rounded-md border border-border-default bg-surface px-2 font-mono text-xs tabular-nums text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const labelClass = "flex min-w-0 flex-col gap-1 text-[11px] font-medium text-ink-muted";
const sectionClass = "min-w-0 rounded-md border border-border-default bg-canvas p-3";

function parseNumericInput(raw: string): number {
  const trimmed = raw.trim();
  if (trimmed === "") return Number.NaN;
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : Number.NaN;
}

function parseNullableRateInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : Number.NaN;
}

function readsLabel(count: number): string {
  return `${count} read${count === 1 ? "" : "s"}`;
}

function NumberField({
  id,
  label,
  value,
  step = "any",
  min = 0,
  max,
  onChange,
  hint,
}: {
  id: string;
  label: string;
  value: number;
  step?: string | number;
  min?: number;
  max?: number;
  onChange: (value: number) => void;
  hint?: string;
}) {
  return (
    <label htmlFor={id} className={labelClass}>
      <span>{label}</span>
      <input
        id={id}
        type="number"
        inputMode="decimal"
        step={step}
        min={min}
        max={max}
        value={Number.isNaN(value) ? "" : value}
        data-ph-no-capture
        onChange={(e) => onChange(parseNumericInput(e.target.value))}
        className={inputClass}
      />
      {hint && <span className="text-[10px] font-normal text-ink-muted/80">{hint}</span>}
    </label>
  );
}

function NullableRateField({
  id,
  label,
  value,
  placeholder,
  onChange,
}: {
  id: string;
  label: string;
  value: number | null;
  placeholder: string;
  onChange: (value: number | null) => void;
}) {
  const display = value === null || Number.isNaN(value) ? "" : String(value);
  return (
    <label htmlFor={id} className={labelClass}>
      <span>{label}</span>
      <input
        id={id}
        type="number"
        inputMode="decimal"
        step="any"
        min={MIN_OVERRIDE_RATE}
        max={MAX_OVERRIDE_RATE}
        value={display}
        placeholder={placeholder}
        data-ph-no-capture
        onChange={(e) => onChange(parseNullableRateInput(e.target.value))}
        className={inputClass}
      />
    </label>
  );
}

export default function Tool() {
  const [form, setForm] = useState<CalculatorInput>(DEFAULT_INPUT);
  const [activePreset, setActivePreset] = useState<string>("agent-coding-loop");
  const [tab, setTab] = useState<OutputTab>("report");
  const [sampleText, setSampleText] = useState("");
  const [explicitError, setExplicitError] = useState<string | null>(null);

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      if (chained.length > 16_384) {
        setExplicitError("Chained input exceeded 16 KB and was not applied.");
        return;
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(chained);
      } catch {
        setExplicitError("Chained input must be a JSON object of calculator fields.");
        return;
      }
      if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
        setExplicitError("Chained input must be a JSON object of calculator fields.");
        return;
      }
      const merged: CalculatorInput = {
        ...DEFAULT_INPUT,
        ...(parsed as Partial<CalculatorInput>),
      };
      const check = calculateLlmCost(merged);
      if (!check.ok) {
        setExplicitError(`Chained input was rejected: ${check.error}`);
        return;
      }
      setForm(merged);
      setActivePreset("");
      setTab("report");
      return;
    }
    decodeStateFromHash<SharedState>().then((restored) => {
      if (!restored) return;
      if (restored.state && typeof restored.state === "object") {
        const merged: CalculatorInput = { ...DEFAULT_INPUT, ...restored.state };
        const check = calculateLlmCost(merged);
        if (check.ok) {
          setForm(merged);
          setActivePreset("");
        }
      }
      if (restored.tab === "report" || restored.tab === "json") {
        setTab(restored.tab);
      }
    });
  }, []);

  const update = <K extends keyof CalculatorInput>(key: K, value: CalculatorInput[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setActivePreset("");
    setExplicitError(null);
  };

  const result = useMemo(() => calculateLlmCost(form), [form]);
  const estimate = useMemo(() => estimateTokens(sampleText), [sampleText]);

  const errorMessage = useMemo(() => {
    if (explicitError) return explicitError;
    if (result.ok) return null;
    return result.error;
  }, [explicitError, result]);

  const outputText = useMemo(() => {
    if (!result.ok) return "";
    return tab === "json" ? result.data.jsonText : result.data.reportText;
  }, [result, tab]);

  const handleRun = useCallback(() => {
    if (!result.ok) {
      setExplicitError(result.error);
      return;
    }
    setExplicitError(null);
  }, [result]);

  const handleLoadExample = useCallback(() => {
    setForm(DEFAULT_INPUT);
    setActivePreset("agent-coding-loop");
    setTab("report");
    setSampleText("");
    setExplicitError(null);
  }, []);

  const handleClear = useCallback(() => {
    setForm({
      ...DEFAULT_INPUT,
      cachedPrefixTokens: 0,
      freshInputTokensPerRequest: 0,
      outputTokensPerRequest: 0,
      requestsPerMonth: 0,
      cacheMode: "off",
      cacheHitRatePct: 0,
      cacheRetention: "short",
      batch: false,
    });
    setActivePreset("");
    setTab("report");
    setSampleText("");
    setExplicitError(null);
  }, []);

  const handleShareState = useCallback(async () => {
    const payload: SharedState = { state: form, tab };
    return encodeStateToHash(payload);
  }, [form, tab]);

  const applyPreset = (presetId: string) => {
    const preset = SCENARIO_PRESETS.find((item) => item.id === presetId);
    if (!preset) return;
    setForm(preset.input);
    setActivePreset(preset.id);
    setTab("report");
    setExplicitError(null);
  };

  const applyEstimateAsFreshInput = () => {
    if (estimate.estimatedTokens <= 0) return;
    update(
      "freshInputTokensPerRequest",
      Math.min(MAX_FRESH_INPUT_TOKENS, estimate.estimatedTokens),
    );
  };

  const data = result.ok ? result.data : null;
  const selectedSpec = MODELS[form.model];
  const retentionLabels = CACHE_RETENTION_LABELS[selectedSpec.provider];
  const customRatesActive = hasCustomRates(form);

  const breakdown = data
    ? [
        {
          label: "Fresh input",
          usd: data.selected.breakdown.freshInputUSD,
          bar: "bg-ink/70",
        },
        {
          label: "Cache hits",
          usd: data.selected.breakdown.cacheHitsUSD,
          bar: "bg-accent/50",
        },
        {
          label: "Cache misses",
          usd: data.selected.breakdown.cacheMissesUSD,
          bar: "bg-accent",
        },
        {
          label: "Output",
          usd: data.selected.breakdown.outputUSD,
          bar: "bg-ink-muted/70",
        },
      ]
    : [];
  const breakdownTotal = breakdown.reduce((sum, item) => sum + item.usd, 0);

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      outputText={outputText}
      error={errorMessage}
      primaryLabel="Compare costs"
      chainTargets={meta.chainTargets}
      onRun={handleRun}
      onLoadExample={handleLoadExample}
      onClear={handleClear}
      onShareState={handleShareState}
    >
      {/* LEFT COLUMN: Inputs */}
      <div className="ph-no-capture flex min-w-0 flex-col gap-3" data-ph-no-capture>
        {/* Scenario Presets */}
        <div className={sectionClass}>
          <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-ink">
            <SlidersHorizontal size={14} strokeWidth={1.75} className="text-accent" />
            Scenario presets
          </div>
          <div className="flex flex-wrap gap-1.5">
            {SCENARIO_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                title={preset.description}
                aria-pressed={activePreset === preset.id}
                onClick={() => applyPreset(preset.id)}
                className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                  activePreset === preset.id
                    ? "border-accent bg-accent text-white"
                    : "border-border-default bg-surface text-ink hover:border-accent"
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>
          {activePreset && (
            <p className="mt-2 text-[10px] leading-relaxed text-ink-muted">
              {SCENARIO_PRESETS.find((preset) => preset.id === activePreset)?.description}
            </p>
          )}
        </div>

        {/* Text-to-token estimator */}
        <div className={sectionClass}>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-ink">
              <Type size={14} strokeWidth={1.75} className="text-accent" />
              Text-to-token estimator
            </span>
            <span className="font-mono text-[10px] tabular-nums text-ink-muted">
              heuristic · no tokenizer upload
            </span>
          </div>
          <div className="mb-2 flex flex-wrap gap-1.5">
            {SAMPLE_TEXTS.map((sample) => (
              <button
                key={sample.id}
                type="button"
                aria-pressed={sampleText === sample.text}
                onClick={() => setSampleText(sample.text)}
                className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                  sampleText === sample.text
                    ? "border-accent bg-accent text-white"
                    : "border-border-default bg-surface text-ink hover:border-accent"
                }`}
              >
                {sample.label}
              </button>
            ))}
            {sampleText.length > 0 && (
              <button
                type="button"
                onClick={() => setSampleText("")}
                className="rounded-md border border-border-default bg-surface px-2 py-1 text-[11px] font-medium text-ink-muted transition-colors hover:border-accent hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                Clear text
              </button>
            )}
          </div>
          <textarea
            id="sample-text"
            aria-label="Sample prompt, JSON, or code to estimate tokens"
            data-ph-no-capture
            value={sampleText}
            onChange={(e) => setSampleText(e.target.value)}
            placeholder="Paste a prompt, JSON payload, or code snippet to estimate its token count."
            rows={4}
            className="ph-no-capture w-full min-w-0 resize-y rounded-md border border-border-default bg-surface p-2 font-mono text-xs tabular-nums leading-relaxed text-ink placeholder:text-ink-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          />
          <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 font-mono text-[10px] tabular-nums text-ink-muted sm:grid-cols-3">
            <span>Chars: {formatInt(estimate.characters)}</span>
            <span>Words: {formatInt(estimate.words)}</span>
            <span>Lines: {formatInt(estimate.lines)}</span>
            <span>UTF-8 bytes: {formatInt(estimate.utf8Bytes)}</span>
            <span>CJK chars: {formatInt(estimate.cjkCharacters)}</span>
            <span>Punctuation: {formatInt(estimate.punctuationCharacters)}</span>
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-md border border-border-default bg-surface p-2">
            <div className="min-w-0 text-[11px] leading-relaxed text-ink-muted">
              <span className="block font-mono text-sm font-semibold tabular-nums text-ink">
                {estimate.estimatedTokens > 0
                  ? `~${formatInt(estimate.estimatedTokens)} tokens`
                  : "0 tokens"}
              </span>
              <span>{estimate.kindLabel}</span>
              {estimate.estimatedTokens > 0 && (
                <span className="block font-mono text-[10px] tabular-nums">
                  range {formatInt(estimate.lowTokens)}–{formatInt(estimate.highTokens)}
                  {estimate.tokensPerWord !== null
                    ? ` · ${estimate.tokensPerWord.toFixed(2)} tokens/word`
                    : ""}
                </span>
              )}
              {estimate.truncated && (
                <span className="block text-[10px] text-danger">
                  Sample clamped to the first {formatInt(MAX_SAMPLE_CHARS)} characters.
                </span>
              )}
            </div>
            <button
              type="button"
              disabled={estimate.estimatedTokens <= 0}
              onClick={applyEstimateAsFreshInput}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-border-default bg-canvas px-2 text-[11px] font-medium text-ink transition-colors hover:border-accent disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              Use as fresh input
              <ArrowRight size={12} strokeWidth={1.75} />
            </button>
          </div>
        </div>

        {/* Model & published rates */}
        <div className={sectionClass}>
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-ink">
              <Layers size={14} strokeWidth={1.75} className="text-accent" />
              Model &amp; published rates
            </span>
            <span className="font-mono text-[10px] tabular-nums text-ink-muted">USD / 1M tok</span>
          </div>
          <div className="flex flex-col gap-2.5">
            {PROVIDER_ORDER.map((provider) => (
              <div key={provider} className="min-w-0">
                <div className="mb-1 flex items-center justify-between gap-2 text-[10px] font-medium uppercase tracking-wide text-ink-muted">
                  <span>{PROVIDER_LABELS[provider]}</span>
                  <span className="font-mono tabular-nums normal-case">
                    {MODEL_IDS.filter((id) => MODELS[id].provider === provider).length} models
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {MODEL_IDS.filter((id) => MODELS[id].provider === provider).map((id) => {
                    const spec = MODELS[id];
                    const selected = form.model === id;
                    const cliffLabel = spec.longContext
                      ? spec.longContext.thresholdTokens === 272_000
                        ? ">272k 2x"
                        : spec.longContext.thresholdTokens === 100_000
                          ? "5x >100k"
                          : ">200k"
                      : null;
                    return (
                      <button
                        key={id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => update("model", id)}
                        className={`min-w-0 rounded-md border p-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                          selected
                            ? "border-accent bg-accent/5"
                            : "border-border-default bg-surface hover:border-accent"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="truncate text-xs font-semibold text-ink">
                            {spec.shortName}
                          </span>
                          {cliffLabel && (
                            <span className="shrink-0 rounded bg-danger/10 px-1.5 py-0.5 font-mono text-[9px] tabular-nums text-danger">
                              {cliffLabel}
                            </span>
                          )}
                        </div>
                        <div className="mt-1 font-mono text-[10px] tabular-nums text-ink-muted">
                          {formatRate(spec.inputPerMTokUSD)} in ·{" "}
                          {formatRate(spec.outputPerMTokUSD)} out
                        </div>
                        <div className="mt-0.5 font-mono text-[10px] tabular-nums text-ink-muted">
                          hit {formatRate(spec.cachedInputPerMTokUSD)} ·{" "}
                          {spec.cacheWriteShortPerMTokUSD === null
                            ? "no write fee"
                            : `write ${formatRate(spec.cacheWriteShortPerMTokUSD)}`}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Workload */}
        <div className={sectionClass}>
          <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-ink">
            <Clock size={14} strokeWidth={1.75} className="text-accent" />
            Request workload
          </div>
          <div className="grid grid-cols-2 gap-2">
            <NumberField
              id="cached-prefix-tokens"
              label="Cached prefix tokens"
              step={500}
              value={form.cachedPrefixTokens}
              max={MAX_CACHED_PREFIX_TOKENS}
              onChange={(v) => update("cachedPrefixTokens", v)}
              hint="System + tools + shared context"
            />
            <NumberField
              id="fresh-input-tokens"
              label="Fresh input / request"
              step={500}
              value={form.freshInputTokensPerRequest}
              max={MAX_FRESH_INPUT_TOKENS}
              onChange={(v) => update("freshInputTokensPerRequest", v)}
              hint="New text resent every call"
            />
            <NumberField
              id="output-tokens"
              label="Output tokens / request"
              step={100}
              value={form.outputTokensPerRequest}
              max={MAX_OUTPUT_TOKENS_PER_REQUEST}
              onChange={(v) => update("outputTokensPerRequest", v)}
            />
            <NumberField
              id="requests-per-month"
              label="Requests / month"
              step={100}
              value={form.requestsPerMonth}
              max={MAX_REQUESTS_PER_MONTH}
              onChange={(v) => update("requestsPerMonth", v)}
            />
          </div>
        </div>

        {/* Caching & modifiers */}
        <div className={sectionClass}>
          <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-ink">
            <DollarSign size={14} strokeWidth={1.75} className="text-accent" />
            Prompt caching &amp; modifiers
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label htmlFor="cache-mode" className={labelClass}>
              <span>Prompt caching</span>
              <select
                id="cache-mode"
                value={form.cacheMode}
                data-ph-no-capture
                onChange={(e) => update("cacheMode", e.target.value as CacheMode)}
                className={inputClass}
              >
                <option value="off">Off (bill all prefix at input rate)</option>
                <option value="on">On (cache reads and writes)</option>
              </select>
            </label>
            <NumberField
              id="cache-hit-rate"
              label="Cache hit rate (%)"
              step={5}
              min={0}
              max={100}
              value={form.cacheHitRatePct}
              onChange={(v) => update("cacheHitRatePct", v)}
              hint="Share of prefix billed as cache reads"
            />
            <label htmlFor="cache-retention" className={labelClass}>
              <span>Cache retention</span>
              <select
                id="cache-retention"
                value={form.cacheRetention}
                data-ph-no-capture
                onChange={(e) => update("cacheRetention", e.target.value as CacheRetention)}
                className={inputClass}
              >
                <option value="short">Short — {retentionLabels.short}</option>
                <option value="extended">Extended — {retentionLabels.extended}</option>
              </select>
            </label>
            <div className="flex min-w-0 items-end">
              <label className="flex w-full cursor-pointer items-start gap-2 rounded-md border border-border-default bg-surface p-2 text-[11px] text-ink">
                <input
                  type="checkbox"
                  checked={form.batch}
                  data-ph-no-capture
                  onChange={(e) => update("batch", e.target.checked)}
                  className="mt-0.5 accent-accent"
                />
                <span>
                  <span className="font-medium">Batch API (-50%)</span>
                  <span className="block text-[10px] text-ink-muted">
                    Halves input, output, and cache token rates.
                  </span>
                </span>
              </label>
            </div>
          </div>
          <p className="mt-2 text-[10px] leading-relaxed text-ink-muted">
            {selectedSpec.cacheMechanic === "write-premium"
              ? `${selectedSpec.name} bills ${retentionLabels.short} misses above base input and bills cache hits at ${formatRate(selectedSpec.cachedInputPerMTokUSD)}.`
              : selectedSpec.cacheMechanic === "automatic"
                ? `${selectedSpec.name} uses automatic cache-hit discounts: misses bill base input (${formatRate(selectedSpec.inputPerMTokUSD)}) and hits bill ${formatRate(selectedSpec.cachedInputPerMTokUSD)} with no write fee.`
                : `${selectedSpec.name} uses implicit caching only: hits bill ${formatRate(selectedSpec.cachedInputPerMTokUSD)} with no write fee and no retention choice.`}
          </p>
        </div>

        {/* Custom rates */}
        <div className={sectionClass}>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-ink">
              <Calculator size={14} strokeWidth={1.75} className="text-accent" />
              Custom rate overrides (optional)
            </span>
            {customRatesActive && (
              <button
                type="button"
                onClick={() => {
                  setForm((prev) => ({
                    ...prev,
                    overrideInputPerMTok: null,
                    overrideOutputPerMTok: null,
                    overrideCachedPerMTok: null,
                  }));
                  setExplicitError(null);
                }}
                className="rounded border border-border-default bg-surface px-1.5 py-0.5 text-[10px] font-medium text-ink-muted transition-colors hover:border-accent hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                Reset to list rates
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <NullableRateField
              id="override-input"
              label="Input $/MTok"
              value={form.overrideInputPerMTok}
              placeholder={String(selectedSpec.inputPerMTokUSD)}
              onChange={(v) => update("overrideInputPerMTok", v)}
            />
            <NullableRateField
              id="override-output"
              label="Output $/MTok"
              value={form.overrideOutputPerMTok}
              placeholder={String(selectedSpec.outputPerMTokUSD)}
              onChange={(v) => update("overrideOutputPerMTok", v)}
            />
            <NullableRateField
              id="override-cached"
              label="Cached input $/MTok"
              value={form.overrideCachedPerMTok}
              placeholder={String(selectedSpec.cachedInputPerMTokUSD)}
              onChange={(v) => update("overrideCachedPerMTok", v)}
            />
          </div>
          <p className="mt-2 text-[10px] leading-relaxed text-ink-muted">
            Blank fields use published {selectedSpec.shortName} list rates. Overrides apply to the
            selected model, keep published long-context tiers and cache-write multipliers, and leave
            comparison rows at list prices.
          </p>
        </div>
      </div>

      {/* RIGHT COLUMN: Results + Output */}
      <div className="flex min-w-0 flex-col gap-3">
        {data && (
          <>
            {/* Summary stat cards */}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="min-w-0 rounded-md border border-accent bg-surface p-3">
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span className="text-[11px] font-medium text-ink-muted">
                    Estimated monthly cost
                  </span>
                  <span className="rounded bg-accent px-1.5 py-0.5 text-[10px] font-semibold text-white">
                    {data.selectedModel.shortName}
                  </span>
                </div>
                <div className="mt-1 break-words font-mono text-xl font-semibold tabular-nums text-ink">
                  {formatUsd(data.selected.perMonthUSD)}
                  <span className="text-xs font-normal text-ink-muted">/mo</span>
                </div>
                <div className="mt-1 font-mono text-[11px] tabular-nums text-ink-muted">
                  {formatUsd(data.selected.perRequestUSD)}/request ·{" "}
                  {formatInt(data.input.requestsPerMonth)} requests
                </div>
                <div className="mt-0.5 font-mono text-[10px] tabular-nums text-ink-muted">
                  {data.selectedModel.providerLabel} ·{" "}
                  {data.selectedModel.tier === "long-context"
                    ? "long-context tier"
                    : "standard tier"}
                  {data.selectedModel.customRates ? " · custom rates" : ""}
                </div>
              </div>

              <div className="min-w-0 rounded-md border border-border-default bg-surface p-3">
                <div className="text-[11px] font-medium text-ink-muted">
                  {data.selected.savingsVsUncachedPerMonthUSD >= 0
                    ? "Savings vs no caching"
                    : "Extra cost vs no caching"}
                </div>
                <div className="mt-1 break-words font-mono text-xl font-semibold tabular-nums text-ink">
                  {formatUsd(Math.abs(data.selected.savingsVsUncachedPerMonthUSD))}
                  <span className="text-xs font-normal text-ink-muted">/mo</span>
                </div>
                <div className="mt-1 font-mono text-[11px] tabular-nums text-ink-muted">
                  {formatUsd(data.selected.uncachedPerMonthUSD)} uncached →{" "}
                  {data.selected.savingsVsUncachedPerMonthUSD >= 0 ? (
                    <>{formatPct(data.selected.savingsVsUncachedPct)} lower</>
                  ) : (
                    <>{formatPct(Math.abs(data.selected.savingsVsUncachedPct))} higher</>
                  )}
                </div>
                <div className="mt-0.5 font-mono text-[10px] tabular-nums text-ink-muted">
                  At 100% hits: {formatUsd(data.selected.fullHitPerMonthUSD)}/mo (saves{" "}
                  {formatPct(data.selected.fullHitSavingsPct)})
                </div>
              </div>

              <div className="min-w-0 rounded-md border border-border-default bg-surface p-3">
                <div className="text-[11px] font-medium text-ink-muted">Cheapest model</div>
                <div className="mt-1 break-words font-mono text-[15px] font-semibold tabular-nums text-ink">
                  {MODELS[data.cheapestModel].shortName}
                </div>
                <div className="mt-1 font-mono text-[11px] tabular-nums text-ink-muted">
                  {formatUsd(data.cheapestMonthlyUSD)}/mo · selected is{" "}
                  {formatSignedPct(data.deltaVsCheapestPct)}
                </div>
                <div className="mt-0.5 font-mono text-[10px] tabular-nums text-ink-muted">
                  Same workload, cache settings, and Batch flag across 15 models
                </div>
              </div>

              <div className="min-w-0 rounded-md border border-border-default bg-surface p-3">
                <div className="text-[11px] font-medium text-ink-muted">Cache break-even</div>
                <div className="mt-1 font-mono text-[15px] font-semibold tabular-nums text-ink">
                  {data.cacheBreakEven.hasWritePremium
                    ? `Break-even after ${readsLabel(data.cacheBreakEven.minCacheReadsToSave)}`
                    : "No write fee — saves on first hit"}
                </div>
                <div className="mt-1 font-mono text-[11px] tabular-nums text-ink-muted">
                  {data.cacheBreakEven.writeRetentionLabel} · hit{" "}
                  {data.cacheBreakEven.hitMultiplier}x base input
                  {data.cacheBreakEven.hasWritePremium
                    ? ` · ${data.cacheBreakEven.minTotalRequests} requests including write`
                    : ""}
                </div>
              </div>
            </div>

            {/* Long-context cliff card */}
            <div
              className={`min-w-0 rounded-md border p-3 text-[11px] leading-relaxed ${
                data.cliff.status === "triggered"
                  ? "border-danger/50 bg-danger/5"
                  : data.cliff.status === "near"
                    ? "border-accent/50 bg-accent/5"
                    : "border-border-default bg-subtle"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                  {data.cliff.status === "triggered" || data.cliff.status === "near" ? (
                    <AlertTriangle
                      size={14}
                      strokeWidth={1.75}
                      className={data.cliff.status === "triggered" ? "text-danger" : "text-accent"}
                    />
                  ) : (
                    <ShieldCheck size={14} strokeWidth={1.75} className="text-success" />
                  )}
                  Long-context cliff:{" "}
                  {data.cliff.status === "triggered"
                    ? "triggered"
                    : data.cliff.status === "near"
                      ? "near threshold"
                      : data.cliff.status === "safe"
                        ? "safe"
                        : "not applicable"}
                </span>
                {data.cliff.status === "triggered" && (
                  <span className="font-mono text-[11px] font-semibold tabular-nums text-danger">
                    +{formatUsd(data.cliff.premiumPerRequestUSD)}/req · +
                    {formatUsd(data.cliff.premiumPerMonthUSD)}/mo
                  </span>
                )}
              </div>
              <p className="mt-1.5 break-words text-ink-muted">{data.cliff.message}</p>
              {data.cliff.thresholdTokens !== null && (
                <p className="mt-1 font-mono text-[10px] tabular-nums text-ink-muted">
                  Prompt {formatInt(data.workload.promptTokensPerRequest)} tokens · threshold{" "}
                  {formatInt(data.cliff.thresholdTokens)}
                  {data.cliff.headroomTokens !== null
                    ? ` · headroom ${formatInt(data.cliff.headroomTokens)}`
                    : ""}
                </p>
              )}
            </div>

            {/* Monthly cost split */}
            <div className="min-w-0 rounded-md border border-border-default bg-surface p-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-ink">
                  Monthly cost split ({data.selectedModel.shortName})
                </span>
                <span className="font-mono text-[10px] tabular-nums text-ink-muted">
                  {formatUsd(breakdownTotal)}/mo
                </span>
              </div>
              <div className="flex h-2.5 w-full overflow-hidden rounded bg-subtle">
                {breakdown.map((part) => (
                  <div
                    key={part.label}
                    title={`${part.label}: ${formatUsd(part.usd)}/mo`}
                    style={{
                      width: `${breakdownTotal > 0 ? (part.usd / breakdownTotal) * 100 : 0}%`,
                    }}
                    className={part.bar}
                  />
                ))}
              </div>
              <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 font-mono text-[10px] tabular-nums text-ink-muted sm:grid-cols-4">
                {breakdown.map((part) => (
                  <div key={part.label} className="flex min-w-0 items-center gap-1.5">
                    <span className={`inline-block h-2 w-2 shrink-0 rounded-sm ${part.bar}`} />
                    <span className="truncate">{part.label}</span>
                    <span className="ml-auto text-ink">{formatUsd(part.usd)}</span>
                  </div>
                ))}
              </div>
              <div className="mt-2 font-mono text-[10px] leading-relaxed tabular-nums text-ink-muted">
                Fresh{" "}
                {formatInt(data.input.freshInputTokensPerRequest * data.input.requestsPerMonth)}{" "}
                tokens · hits{" "}
                {formatInt(data.selected.hitTokensPerRequest * data.input.requestsPerMonth)} ·
                misses {formatInt(data.selected.missTokensPerRequest * data.input.requestsPerMonth)}{" "}
                · output{" "}
                {formatInt(data.input.outputTokensPerRequest * data.input.requestsPerMonth)}
              </div>
            </div>

            {/* Cache break-even card */}
            <div className="min-w-0 rounded-md border border-border-default bg-surface p-3">
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                  <Calculator size={14} strokeWidth={1.75} className="text-accent" />
                  Prompt-cache economics ({data.selectedModel.shortName})
                </span>
                <span className="font-mono text-[10px] tabular-nums text-ink-muted">
                  cached {formatRate(data.selectedModel.rates.cachedInputPerMTokUSD)} · write{" "}
                  {data.selectedModel.activeWritePerMTokUSD === null
                    ? "none"
                    : formatRate(data.selectedModel.activeWritePerMTokUSD)}
                </span>
              </div>
              <p className="text-[11px] leading-relaxed text-ink-muted">
                {data.cacheBreakEven.summary}
              </p>
              <div className="mt-2 grid grid-cols-1 gap-1.5 font-mono text-[11px] tabular-nums sm:grid-cols-2">
                {data.cacheBreakEven.hasWritePremium ? (
                  <>
                    <div className="rounded border border-border-default bg-canvas p-2">
                      <div className="text-[10px] text-ink-muted">
                        Write retention: {data.cacheBreakEven.writeRetentionLabel} (
                        {data.cacheBreakEven.writeMultiplier?.toFixed(2)}x base input)
                      </div>
                      <div className="text-ink">
                        Saves from {readsLabel(data.cacheBreakEven.minCacheReadsToSave)} after write
                        ({data.cacheBreakEven.minTotalRequests} requests)
                      </div>
                    </div>
                    <div className="rounded border border-border-default bg-canvas p-2">
                      <div className="text-[10px] text-ink-muted">
                        One write with no read / one write + one read
                      </div>
                      <div className="text-ink">
                        {formatSignedPct(data.cacheBreakEven.oneWriteDeltaPct)} /{" "}
                        {formatSignedPct(data.cacheBreakEven.oneReadDeltaPct)} vs uncached
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="rounded border border-border-default bg-canvas p-2 sm:col-span-2">
                    <div className="text-[10px] text-ink-muted">
                      No write premium · hit multiplier {data.cacheBreakEven.hitMultiplier}x
                    </div>
                    <div className="text-ink">
                      Every cache hit saves {formatPct(data.cacheBreakEven.fullHitSavingsPct)} on
                      cached prefix tokens from the first request.
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Model comparison */}
            <div className="min-w-0 rounded-md border border-border-default bg-surface p-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-ink">
                  Model comparison (same workload &amp; modifiers)
                </span>
                <span className="font-mono text-[10px] tabular-nums text-ink-muted">
                  Prices checked {data.pricesCheckedOn}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] border-collapse text-left font-mono text-[11px] tabular-nums">
                  <thead>
                    <tr className="border-b border-border-default text-[10px] uppercase tracking-wide text-ink-muted">
                      <th className="py-1.5 pr-2 font-medium">#</th>
                      <th className="py-1.5 pr-2 font-medium">Model</th>
                      <th className="py-1.5 pr-2 text-right font-medium">Input</th>
                      <th className="py-1.5 pr-2 text-right font-medium">Output</th>
                      <th className="py-1.5 pr-2 text-right font-medium">Cached</th>
                      <th className="py-1.5 pr-2 text-right font-medium">Write</th>
                      <th className="py-1.5 pr-2 text-right font-medium">Monthly</th>
                      <th className="py-1.5 text-right font-medium">Saved</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.modelComparison.map((row) => (
                      <tr
                        key={row.model}
                        className={`border-b border-border-default/60 last:border-b-0 ${
                          row.model === data.input.model ? "bg-accent/5" : ""
                        }`}
                      >
                        <td className="py-1.5 pr-2 text-ink-muted">{row.rank}</td>
                        <td className="py-1.5 pr-2 font-sans text-[11px] font-medium text-ink">
                          <span className="flex flex-wrap items-center gap-1">
                            <span>{row.shortName}</span>
                            {row.cliffTriggered && (
                              <span className="rounded bg-danger/10 px-1 py-0.5 font-mono text-[9px] font-semibold text-danger">
                                long context
                              </span>
                            )}
                            {row.customRates && (
                              <span className="rounded bg-accent/10 px-1 py-0.5 font-mono text-[9px] font-semibold text-accent">
                                custom
                              </span>
                            )}
                          </span>
                          <span className="block font-mono text-[9px] font-normal text-ink-muted">
                            {row.providerLabel}
                          </span>
                        </td>
                        <td className="py-1.5 pr-2 text-right text-ink-muted">
                          {formatRate(row.inputPerMTokUSD)}
                        </td>
                        <td className="py-1.5 pr-2 text-right text-ink-muted">
                          {formatRate(row.outputPerMTokUSD)}
                        </td>
                        <td className="py-1.5 pr-2 text-right text-ink-muted">
                          {formatRate(row.cachedInputPerMTokUSD)}
                        </td>
                        <td className="py-1.5 pr-2 text-right text-ink-muted">
                          {row.activeWritePerMTokUSD === null
                            ? "—"
                            : formatRate(row.activeWritePerMTokUSD)}
                        </td>
                        <td className="py-1.5 pr-2 text-right font-semibold text-ink">
                          {formatUsd(row.perMonthUSD)}
                        </td>
                        <td className="py-1.5 text-right text-ink-muted">
                          {formatPct(row.savingsVsUncachedPct)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-2 text-[10px] leading-relaxed text-ink-muted">
                Table shows rates active for this prompt size and retention: &ldquo;long
                context&rdquo; rows use their long-context tier, &ldquo;—&rdquo; means no
                cache-write fee, and &ldquo;Saved&rdquo; is the discount versus uncached prompt
                billing (a negative value means caching costs more). Lowest estimated monthly cost:{" "}
                <span className="font-mono font-semibold text-ink">
                  {MODELS[data.cheapestModel].shortName}
                </span>{" "}
                at{" "}
                <span className="font-mono font-semibold text-ink">
                  {formatUsd(data.cheapestMonthlyUSD)}
                </span>
                .
              </p>
            </div>

            {/* Modeling warnings */}
            {data.warnings.length > 0 && (
              <div className="min-w-0 rounded-md border border-border-default bg-subtle p-2.5 text-[11px] text-ink-muted">
                <div className="mb-1 flex items-center gap-1.5 font-medium text-ink">
                  <Info size={13} strokeWidth={1.75} className="text-accent" />
                  Modeling notes
                </div>
                <ul className="list-disc space-y-0.5 pl-4">
                  {data.warnings.map((warning) => (
                    <li key={warning}>{warning}</li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}

        {/* Output tabs & read-only well */}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-md border border-border-default bg-subtle">
          <div
            role="tablist"
            aria-label="Output format"
            className="flex flex-wrap items-center justify-between gap-2 border-b border-border-default bg-surface px-2 py-1.5"
          >
            <div className="flex flex-wrap gap-1">
              {OUTPUT_TABS.map(({ value, label, icon: Icon }) => (
                <button
                  key={value}
                  type="button"
                  role="tab"
                  aria-selected={tab === value}
                  onClick={() => setTab(value)}
                  className={`inline-flex h-7 items-center gap-1.5 rounded px-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                    tab === value
                      ? "bg-accent text-white"
                      : "text-ink-muted hover:bg-subtle hover:text-ink"
                  }`}
                >
                  <Icon size={13} strokeWidth={1.75} />
                  {label}
                </button>
              ))}
            </div>
            <span className="hidden items-center gap-1 text-[10px] text-ink-muted sm:inline-flex">
              <Info size={12} strokeWidth={1.75} />
              Editable workload · local simulation
            </span>
          </div>

          <textarea
            id="tool-output"
            readOnly
            aria-label="LLM token cost comparison report or JSON"
            data-ph-no-capture
            value={outputText}
            placeholder="Fix the validation error above to generate the cost report."
            className="ph-no-capture min-h-[280px] flex-1 resize-y bg-subtle p-3 font-mono text-xs tabular-nums leading-relaxed text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
          />
        </div>
      </div>
    </ToolWorkspace>
  );
}
