import {
  AlertTriangle,
  Braces,
  Calculator,
  Clock,
  DollarSign,
  FileText,
  Info,
  Layers,
  ShieldCheck,
  SlidersHorizontal,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  type CacheMode,
  type CalculatorInput,
  calculateClaudeCost,
  DEFAULT_INPUT,
  formatInt,
  formatPct,
  formatRate,
  formatUsd,
  type InferenceGeo,
  MODEL_IDS,
  MODELS,
  type ModelId,
  type ResolvedCacheMode,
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

const CACHE_MODE_OPTIONS: { value: CacheMode; label: string }[] = [
  { value: "auto", label: "Auto (cheapest of off / 5m / 1h)" },
  { value: "off", label: "Off (no caching)" },
  { value: "5m", label: "5m cache (1.25x write, 300s TTL)" },
  { value: "1h", label: "1h cache (2x write, 3600s TTL)" },
];

const INFERENCE_GEO_OPTIONS: { value: InferenceGeo; label: string }[] = [
  { value: "global", label: "Global routing (1.0x)" },
  { value: "us", label: "US-only inference (1.1x)" },
];

const MODE_VIEWS: { mode: ResolvedCacheMode; label: string; note: string }[] = [
  { mode: "off", label: "No caching", note: "Whole prompt billed at base input rate" },
  { mode: "5m", label: "5m cache", note: "1.25x writes, 300s TTL" },
  { mode: "1h", label: "1h cache", note: "2x writes, 3600s TTL" },
];

const inputClass =
  "ph-no-capture h-8 w-full min-w-0 rounded-md border border-border-default bg-surface px-2 font-mono text-xs tabular-nums text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const labelClass = "flex min-w-0 flex-col gap-1 text-[11px] font-medium text-ink-muted";
const sectionClass = "rounded-md border border-border-default bg-canvas p-3";

function parseNumericInput(raw: string): number {
  const trimmed = raw.trim();
  if (trimmed === "") return Number.NaN;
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
  onChange,
  hint,
}: {
  id: string;
  label: string;
  value: number;
  step?: string | number;
  min?: number;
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
        value={Number.isNaN(value) ? "" : value}
        data-ph-no-capture
        onChange={(e) => onChange(parseNumericInput(e.target.value))}
        className={inputClass}
      />
      {hint && <span className="text-[10px] font-normal text-ink-muted/80">{hint}</span>}
    </label>
  );
}

export default function Tool() {
  const [form, setForm] = useState<CalculatorInput>(DEFAULT_INPUT);
  const [activePreset, setActivePreset] = useState<string>("opus-agent-loop");
  const [tab, setTab] = useState<OutputTab>("report");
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
      const check = calculateClaudeCost(merged);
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
        setForm((prev) => ({ ...prev, ...restored.state }));
        setActivePreset("");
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

  const result = useMemo(() => calculateClaudeCost(form), [form]);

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
    setActivePreset("opus-agent-loop");
    setTab("report");
    setExplicitError(null);
  }, []);

  const handleClear = useCallback(() => {
    setForm({
      ...DEFAULT_INPUT,
      prefixTokens: 0,
      turnsPerRun: 1,
      historyGrowthTokensPerTurn: 0,
      outputTokensPerTurn: 0,
      taskRunsPerMonth: 0,
      gapBetweenTurnsSec: 0,
      cacheMode: "auto",
      batch: false,
      inferenceGeo: "global",
    });
    setActivePreset("");
    setTab("report");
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

  const data = result.ok ? result.data : null;
  const haikuRow = data?.modelComparison.find((row) => row.model === "haiku-5-5");
  const showCliffCard = data !== null && (form.model === "haiku-5-5" || haikuRow?.cliffTriggered);
  const haikuCliffForOtherModel =
    data !== null && data.input.model !== "haiku-5-5" && haikuRow?.cliffTriggered === true;
  const breakdown = data
    ? [
        {
          label: "Uncached input",
          usd: data.selected.uncachedInputCostPerRunUSD * data.input.taskRunsPerMonth,
          bar: "bg-ink/70",
        },
        {
          label: "Cache writes",
          usd: data.selected.cacheWriteCostPerRunUSD * data.input.taskRunsPerMonth,
          bar: "bg-accent",
        },
        {
          label: "Cache reads",
          usd: data.selected.cacheReadCostPerRunUSD * data.input.taskRunsPerMonth,
          bar: "bg-accent/50",
        },
        {
          label: "Output",
          usd: data.selected.outputCostPerRunUSD * data.input.taskRunsPerMonth,
          bar: "bg-ink-muted/70",
        },
      ]
    : [];
  const breakdownTotal = breakdown.reduce((sum, item) => sum + item.usd, 0);
  const five = data?.breakEven.fiveMinute;
  const hour = data?.breakEven.oneHour;

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      outputText={outputText}
      error={errorMessage}
      primaryLabel="Calculate cost"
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
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {MODEL_IDS.map((id: ModelId) => {
              const spec = MODELS[id];
              const selected = form.model === id;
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
                    <span className="text-xs font-semibold text-ink">{spec.shortName}</span>
                    {spec.longContextCliff && (
                      <span className="rounded bg-danger/10 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-danger">
                        5x &gt; 100k
                      </span>
                    )}
                  </div>
                  <div className="mt-1 font-mono text-[11px] tabular-nums text-ink-muted">
                    {formatRate(spec.inputPerMTokUSD)} in · {formatRate(spec.outputPerMTokUSD)} out
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] tabular-nums text-ink-muted">
                    hit {spec.cacheHitMultiplier}x · 5m write{" "}
                    {formatRate(spec.cacheWrite5mPerMTokUSD)} · 1h write{" "}
                    {formatRate(spec.cacheWrite1hPerMTokUSD)}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Agent loop workload */}
        <div className={sectionClass}>
          <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-ink">
            <Clock size={14} strokeWidth={1.75} className="text-accent" />
            Agent loop workload
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <NumberField
              id="prefix-tokens"
              label="Cacheable prefix"
              step={500}
              value={form.prefixTokens}
              onChange={(v) => update("prefixTokens", v)}
              hint="System + tool schemas"
            />
            <NumberField
              id="turns-per-run"
              label="Turns / run"
              step={1}
              min={1}
              value={form.turnsPerRun}
              onChange={(v) => update("turnsPerRun", v)}
            />
            <NumberField
              id="history-growth"
              label="Growth / turn"
              step={100}
              value={form.historyGrowthTokensPerTurn}
              onChange={(v) => update("historyGrowthTokensPerTurn", v)}
              hint="New transcript tokens"
            />
            <NumberField
              id="output-tokens"
              label="Output / turn"
              step={50}
              value={form.outputTokensPerTurn}
              onChange={(v) => update("outputTokensPerTurn", v)}
            />
            <NumberField
              id="runs-per-month"
              label="Runs / month"
              step={100}
              value={form.taskRunsPerMonth}
              onChange={(v) => update("taskRunsPerMonth", v)}
            />
            <NumberField
              id="gap-seconds"
              label="Gap between turns (s)"
              step={5}
              value={form.gapBetweenTurnsSec}
              onChange={(v) => update("gapBetweenTurnsSec", v)}
              hint="300s = 5m TTL · 3600s = 1h TTL"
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
              <span>Cache mode</span>
              <select
                id="cache-mode"
                value={form.cacheMode}
                data-ph-no-capture
                onChange={(e) => update("cacheMode", e.target.value as CacheMode)}
                className={inputClass}
              >
                {CACHE_MODE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <label htmlFor="inference-geo" className={labelClass}>
              <span>Inference region</span>
              <select
                id="inference-geo"
                value={form.inferenceGeo}
                data-ph-no-capture
                onChange={(e) => update("inferenceGeo", e.target.value as InferenceGeo)}
                className={inputClass}
              >
                {INFERENCE_GEO_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="mt-2 flex cursor-pointer items-start gap-2 rounded-md border border-border-default bg-surface p-2 text-[11px] text-ink">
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
                Halves input, output, and cache token rates; stacks multiplicatively with US-only
                residency and cache multipliers.
              </span>
            </span>
          </label>

          {data && (
            <div className="mt-2 flex flex-wrap items-center justify-between gap-1 font-mono text-[10px] tabular-nums text-ink-muted">
              <span>
                Prompt range: {formatInt(data.workload.minPromptTokens)} →{" "}
                {formatInt(data.workload.maxPromptTokens)} tokens
              </span>
              <span>
                {data.modifiers.combinedMultiplier.toFixed(2)}x modifier · {data.modifiers.summary}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* RIGHT COLUMN: Results + Output */}
      <div className="flex min-w-0 flex-col gap-3">
        {data && five && hour && (
          <>
            {/* Summary stat cards */}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="min-w-0 rounded-md border border-accent bg-surface p-3">
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span className="text-[11px] font-medium text-ink-muted">
                    Estimated monthly cost
                  </span>
                  <span className="rounded bg-accent px-1.5 py-0.5 text-[10px] font-semibold text-white">
                    {data.resolvedCacheMode === "off"
                      ? "No caching"
                      : `${data.resolvedCacheMode} cache`}
                  </span>
                </div>
                <div className="mt-1 break-words font-mono text-xl font-semibold tabular-nums text-ink">
                  {formatUsd(data.selected.perMonthUSD)}
                  <span className="text-xs font-normal text-ink-muted">/mo</span>
                </div>
                <div className="mt-1 font-mono text-[11px] tabular-nums text-ink-muted">
                  {formatUsd(data.selected.perRunUSD)}/run ·{" "}
                  {formatUsd(data.selected.perRequestUSD)}/request · {data.input.turnsPerRun} turns
                </div>
              </div>

              <div className="min-w-0 rounded-md border border-border-default bg-surface p-3">
                <div className="text-[11px] font-medium text-ink-muted">Savings vs no caching</div>
                <div className="mt-1 break-words font-mono text-xl font-semibold tabular-nums text-ink">
                  {formatUsd(data.selectedSavingsVsOffPerMonthUSD)}
                  <span className="text-xs font-normal text-ink-muted">/mo</span>
                </div>
                <div className="mt-1 font-mono text-[11px] tabular-nums text-ink-muted">
                  {formatUsd(data.modes.off.perMonthUSD)} uncached →{" "}
                  {formatPct(data.selectedSavingsVsOffPct)} lower
                </div>
                {data.savingsIfBestModePerMonthUSD > 0.005 ? (
                  <div className="mt-1 text-[11px] font-medium text-accent">
                    Auto ({data.autoBest.mode}) would save{" "}
                    {formatUsd(data.savingsIfBestModePerMonthUSD)} more/mo
                  </div>
                ) : (
                  <div className="mt-1 text-[11px] text-ink-muted">
                    Auto mode agrees with this strategy
                  </div>
                )}
              </div>

              <div className="min-w-0 rounded-md border border-border-default bg-surface p-3">
                <div className="text-[11px] font-medium text-ink-muted">
                  Cache-hit share of prompt
                </div>
                <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-ink">
                  {formatPct(data.selected.cacheReadShareOfPromptPct)}
                </div>
                <div className="mt-1 font-mono text-[11px] tabular-nums text-ink-muted">
                  hit {data.model.cacheHitMultiplier}x ·{" "}
                  {formatInt(data.selected.cacheReadTokensPerRun)} read tokens/run
                </div>
              </div>

              <div className="min-w-0 rounded-md border border-border-default bg-surface p-3">
                <div className="text-[11px] font-medium text-ink-muted">Cache break-even</div>
                <div className="mt-1 font-mono text-[15px] font-semibold tabular-nums text-ink">
                  5m: {five.minTotalRequests} req · 1h: {hour.minTotalRequests} req
                </div>
                <div className="mt-1 font-mono text-[11px] tabular-nums text-ink-muted">
                  5m saves after {readsLabel(five.minReadsToSave)} · 1h after{" "}
                  {readsLabel(hour.minReadsToSave)}
                </div>
              </div>
            </div>

            {/* Haiku 5.5 100k cliff alert */}
            {showCliffCard &&
              (haikuCliffForOtherModel ? (
                <div className="rounded-md border border-accent/50 bg-accent/5 p-3 text-[11px] leading-relaxed">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                    <AlertTriangle size={14} strokeWidth={1.75} className="text-accent" />
                    Haiku 5.5 comparison alert: 100k cliff triggered
                  </div>
                  <p className="mt-1.5 text-ink-muted">
                    {data.model.shortName} has flat per-token pricing, but Claude Haiku 5.5 would
                    cross its 100,000-token cliff on this workload (peak prompt{" "}
                    {formatInt(data.cliff.maxPromptTokens)} tokens). Haiku requests above 100k
                    prompt tokens bill at 5x rates ($0.50 input, $2.50 output, $0.05 cache hits per
                    MTok).
                  </p>
                </div>
              ) : (
                <div
                  className={`rounded-md border p-3 text-[11px] leading-relaxed ${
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
                          className={
                            data.cliff.status === "triggered" ? "text-danger" : "text-accent"
                          }
                        />
                      ) : (
                        <ShieldCheck size={14} strokeWidth={1.75} className="text-success" />
                      )}
                      Haiku 5.5 100k cliff:{" "}
                      {data.cliff.status === "triggered"
                        ? "triggered"
                        : data.cliff.status === "near"
                          ? "near threshold"
                          : "safe"}
                    </span>
                    {data.cliff.status === "triggered" && (
                      <span className="font-mono text-[11px] font-semibold tabular-nums text-danger">
                        +{formatUsd(data.cliff.premiumPerRunUSD)}/run · +
                        {formatUsd(data.cliff.premiumPerMonthUSD)}/mo
                      </span>
                    )}
                  </div>
                  <p className="mt-1.5 text-ink-muted">{data.cliff.message}</p>
                  {data.cliff.status === "triggered" &&
                    data.cliff.firstTurnOverThreshold !== null && (
                      <p className="mt-1 font-mono text-[10px] tabular-nums text-ink-muted">
                        First over 100,000: turn {data.cliff.firstTurnOverThreshold} ·{" "}
                        {data.cliff.turnsOverThreshold} of {data.input.turnsPerRun} requests at 5x
                      </p>
                    )}
                </div>
              ))}

            {/* Monthly cost split */}
            <div className="rounded-md border border-border-default bg-surface p-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-ink">
                  Monthly cost split (
                  {data.resolvedCacheMode === "off"
                    ? "no caching"
                    : `${data.resolvedCacheMode} cache`}
                  )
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
            </div>

            {/* Cache strategy comparison + break-even */}
            <div className="rounded-md border border-border-default bg-surface p-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                  <Calculator size={14} strokeWidth={1.75} className="text-accent" />
                  Cache strategy comparison
                </span>
                <span className="font-mono text-[10px] tabular-nums text-ink-muted">
                  {data.input.gapBetweenTurnsSec}s gap ·{" "}
                  {data.workload.resolvedModeTtlSeconds === null
                    ? "no TTL"
                    : `${data.workload.resolvedModeTtlSeconds}s TTL`}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {MODE_VIEWS.map(({ mode, label, note }) => {
                  const modeCost = data.modes[mode];
                  const isSelected = data.resolvedCacheMode === mode;
                  return (
                    <div
                      key={mode}
                      className={`min-w-0 rounded-md border p-2 ${
                        isSelected ? "border-accent bg-accent/5" : "border-border-default bg-canvas"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[11px] font-semibold text-ink">{label}</span>
                        {isSelected && (
                          <span className="rounded bg-accent px-1.5 py-0.5 text-[9px] font-semibold text-white">
                            Selected
                          </span>
                        )}
                      </div>
                      <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-ink">
                        {formatUsd(modeCost.perMonthUSD)}
                        <span className="text-[10px] font-normal text-ink-muted">/mo</span>
                      </div>
                      <div className="mt-0.5 font-mono text-[10px] tabular-nums text-ink-muted">
                        {formatUsd(modeCost.perRunUSD)}/run ·{" "}
                        {modeCost.savingsVsOffPct === 0
                          ? "baseline"
                          : `${modeCost.savingsVsOffPct > 0 ? "saves" : "costs"} ${formatPct(
                              Math.abs(modeCost.savingsVsOffPct),
                            )}`}
                      </div>
                      <div className="mt-1 text-[10px] text-ink-muted">{note}</div>
                    </div>
                  );
                })}
              </div>
              <p className="mt-2 text-[11px] text-ink-muted">
                Auto chooses{" "}
                <span className="font-mono font-semibold text-ink">{data.autoBest.mode}</span> at{" "}
                {formatUsd(data.autoBest.perMonthUSD)}/month (cheapest of off, 5m, and 1h).
              </p>

              <div className="mt-3 border-t border-border-default pt-2.5">
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-ink">
                    Prompt-cache break-even ({data.model.shortName})
                  </span>
                  <span className="font-mono text-[10px] tabular-nums text-ink-muted">
                    cache hit {data.breakEven.cacheHitMultiplier}x base input
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-1.5 font-mono text-[11px] tabular-nums sm:grid-cols-2">
                  <div className="rounded border border-border-default bg-canvas p-2">
                    <div className="text-[10px] text-ink-muted">5m write 1.25x · TTL 300s</div>
                    <div className="text-ink">
                      Saves from {readsLabel(five.minReadsToSave)} after write (
                      {five.minTotalRequests} requests)
                    </div>
                    <div className="text-[10px] text-ink-muted">
                      {formatPct(five.savingsPctAtBreakEven)} cheaper at break-even ·{" "}
                      {five.costFactorAtBreakEven}x vs {five.uncachedFactorAtBreakEven}x uncached
                    </div>
                  </div>
                  <div className="rounded border border-border-default bg-canvas p-2">
                    <div className="text-[10px] text-ink-muted">1h write 2x · TTL 3600s</div>
                    <div className="text-ink">
                      Saves from {readsLabel(hour.minReadsToSave)} after write (
                      {hour.minTotalRequests} requests)
                    </div>
                    <div className="text-[10px] text-ink-muted">
                      {formatPct(hour.savingsPctAtBreakEven)} cheaper at break-even ·{" "}
                      {hour.costFactorAtBreakEven}x vs {hour.uncachedFactorAtBreakEven}x uncached
                    </div>
                  </div>
                </div>
                <p className="mt-2 text-[11px] text-ink-muted">
                  Gap over 5 minutes, within 1 hour: 1h beats repeated 5m writes from request{" "}
                  {data.breakEven.staggeredGap.oneHourBeatsFiveMinuteMinRequests} and beats uncached
                  from request {data.breakEven.staggeredGap.oneHourBeatsUncachedMinRequests}.
                </p>
              </div>
            </div>

            {/* Model comparison */}
            <div className="rounded-md border border-border-default bg-surface p-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-ink">
                  Model comparison (same workload &amp; modifiers)
                </span>
                <span className="font-mono text-[10px] tabular-nums text-ink-muted">
                  Prices checked {data.pricesCheckedOn}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[460px] border-collapse text-left font-mono text-[11px] tabular-nums">
                  <thead>
                    <tr className="border-b border-border-default text-[10px] uppercase tracking-wide text-ink-muted">
                      <th className="py-1.5 pr-2 font-medium">Model</th>
                      <th className="py-1.5 pr-2 text-right font-medium">Input</th>
                      <th className="py-1.5 pr-2 text-right font-medium">Output</th>
                      <th className="py-1.5 pr-2 text-right font-medium">Hit</th>
                      <th className="py-1.5 pr-2 font-medium">Cache</th>
                      <th className="py-1.5 pr-2 text-right font-medium">Monthly</th>
                      <th className="py-1.5 text-right font-medium">vs Opus</th>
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
                        <td className="py-1.5 pr-2 font-sans text-[11px] font-medium text-ink">
                          {row.shortName}
                          {row.cliffTriggered && (
                            <span className="ml-1 rounded bg-danger/10 px-1 py-0.5 font-mono text-[9px] font-semibold text-danger">
                              5x cliff
                            </span>
                          )}
                        </td>
                        <td className="py-1.5 pr-2 text-right text-ink-muted">
                          {formatRate(row.inputPerMTokUSD)}
                        </td>
                        <td className="py-1.5 pr-2 text-right text-ink-muted">
                          {formatRate(row.outputPerMTokUSD)}
                        </td>
                        <td className="py-1.5 pr-2 text-right text-ink-muted">
                          {formatRate(row.cacheHitPerMTokUSD)}{" "}
                          <span className="text-[9px]">({row.cacheHitMultiplier}x)</span>
                        </td>
                        <td className="py-1.5 pr-2 text-ink-muted">{row.resolvedCacheMode}</td>
                        <td className="py-1.5 pr-2 text-right font-semibold text-ink">
                          {formatUsd(row.perMonthUSD)}
                        </td>
                        <td className="py-1.5 text-right text-ink-muted">
                          {row.model === "opus-5-6"
                            ? "—"
                            : `${row.deltaVsOpusPct > 0 ? "+" : ""}${formatPct(row.deltaVsOpusPct)}`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-2 text-[10px] text-ink-muted">
                Table lists standard per-MTok rates; Haiku 5.5&apos;s over-100k turns are already
                priced at 5x in its monthly figure. Lowest estimated monthly cost:{" "}
                <span className="font-mono font-semibold text-ink">
                  {MODELS[data.cheapestModel].shortName}
                </span>{" "}
                at{" "}
                {formatUsd(
                  data.modelComparison.find((row) => row.model === data.cheapestModel)
                    ?.perMonthUSD ?? 0,
                )}
                .
              </p>
            </div>

            {/* Modeling warnings */}
            {data.warnings.length > 0 && (
              <div className="rounded-md border border-border-default bg-subtle p-2.5 text-[11px] text-ink-muted">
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
            aria-label="Claude API cost report or JSON"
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
