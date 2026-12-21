import {
  AlertTriangle,
  Braces,
  Calculator,
  Clock,
  DollarSign,
  FileSpreadsheet,
  FileText,
  Info,
  Mic,
  SlidersHorizontal,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  calculateVoiceComparison,
  DEFAULT_INPUT,
  type DelegationType,
  type OutputFormat,
  SCENARIO_PRESETS,
  type VoiceComparisonInput,
} from "./logic";
import { meta } from "./meta";

const SHARE_HASH_LIMIT = 16_000;

interface SharedState {
  state?: Partial<VoiceComparisonInput>;
  tab?: OutputFormat;
}

const OUTPUT_TABS: { value: OutputFormat; label: string; icon: typeof FileText }[] = [
  { value: "report", label: "Report", icon: FileText },
  { value: "delegation", label: "Delegation JSON", icon: Braces },
  { value: "csv", label: "CSV", icon: FileSpreadsheet },
  { value: "json", label: "JSON", icon: Calculator },
];

const inputClass =
  "ph-no-capture h-8 w-full min-w-0 rounded-md border border-border-default bg-surface px-2 text-xs font-mono text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const labelClass = "flex min-w-0 flex-col gap-1 text-[11px] font-medium text-ink-muted";
const sectionClass = "rounded-md border border-border-default bg-canvas p-3";

function formatUSD(value: number): string {
  if (!Number.isFinite(value) || value === 0) return "$0.00";
  const abs = Math.abs(value);
  if (abs < 0.01) return `$${value.toFixed(6).replace(/0+$/, "").replace(/\.$/, "")}`;
  if (abs < 1) return `$${value.toFixed(4)}`;
  return `$${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function parseFinite(raw: string, fallback: number): number {
  const trimmed = raw.trim();
  if (trimmed === "") return Number.NaN;
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : fallback;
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
        onChange={(e) => onChange(parseFinite(e.target.value, Number.NaN))}
        className={inputClass}
      />
      {hint && <span className="text-[10px] font-normal text-ink-muted/80">{hint}</span>}
    </label>
  );
}

export default function Tool() {
  const [form, setForm] = useState<VoiceComparisonInput>(DEFAULT_INPUT);
  const [activePreset, setActivePreset] = useState<string>("support-async");
  const [tab, setTab] = useState<OutputFormat>("report");
  const [explicitError, setExplicitError] = useState<string | null>(null);

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      setForm((prev) => ({ ...prev, customToolsJson: chained }));
      setTab("delegation");
      return;
    }
    decodeStateFromHash<SharedState>().then((restored) => {
      if (!restored) return;
      if (restored.state && typeof restored.state === "object") {
        setForm((prev) => ({ ...prev, ...restored.state }));
        setActivePreset("");
      }
      if (
        restored.tab === "report" ||
        restored.tab === "delegation" ||
        restored.tab === "csv" ||
        restored.tab === "json"
      ) {
        setTab(restored.tab);
      }
    });
  }, []);

  const update = <K extends keyof VoiceComparisonInput>(key: K, value: VoiceComparisonInput[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setActivePreset("");
    setExplicitError(null);
  };

  const result = useMemo(() => calculateVoiceComparison(form), [form]);

  const errorMessage = useMemo(() => {
    if (explicitError) return explicitError;
    if (result.ok) return null;
    if (result.line && result.column) {
      return `Line ${result.line}, Col ${result.column}: ${result.error}`;
    }
    return result.error;
  }, [explicitError, result]);

  const outputText = useMemo(() => {
    if (!result.ok) return "";
    if (tab === "delegation") return result.data.delegationJson;
    if (tab === "csv") return result.data.csvText;
    if (tab === "json") return result.data.jsonText;
    return result.data.reportText;
  }, [result, tab]);

  const handleRun = useCallback(() => {
    if (!result.ok) {
      setExplicitError(
        result.line && result.column
          ? `Line ${result.line}, Col ${result.column}: ${result.error}`
          : result.error,
      );
      return;
    }
    setExplicitError(null);
  }, [result]);

  const handleLoadExample = useCallback(() => {
    setForm(DEFAULT_INPUT);
    setActivePreset("support-async");
    setTab("report");
    setExplicitError(null);
  }, []);

  const handleClear = useCallback(() => {
    setForm({
      ...DEFAULT_INPUT,
      callsPerMonth: 0,
      avgCallMinutes: 0,
      turnsPerCall: 0,
      customToolsJson: "",
      includeWebSearch: false,
      includeInputAudio: false,
      enableDiarization: false,
      enableVoiceProfile: false,
    });
    setActivePreset("");
    setExplicitError(null);
  }, []);

  const handleShareState = useCallback(async () => {
    const payload: SharedState = { state: form, tab };
    const encodedSize = JSON.stringify(payload).length;
    if (encodedSize > SHARE_HASH_LIMIT) {
      const compact: SharedState = {
        state: { ...form, customToolsJson: "" },
        tab,
      };
      setExplicitError(
        "Custom tools JSON exceeded the 16 KB share-link budget, so the link omitted customToolsJson.",
      );
      return encodeStateToHash(compact);
    }
    return encodeStateToHash(payload);
  }, [form, tab]);

  const applyPreset = (presetId: string) => {
    const preset = SCENARIO_PRESETS.find((item) => item.id === presetId);
    if (!preset) return;
    setForm((prev) => ({ ...prev, ...preset.patch }));
    setActivePreset(preset.id);
    setExplicitError(null);
  };

  const maxLatencyMs = result.ok
    ? Math.max(result.data.latency.museTotalMs, result.data.latency.cascadeTotalMs, 1)
    : 1;

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      outputText={outputText}
      error={errorMessage}
      primaryLabel="Compare"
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

        {/* Traffic & Call Shape */}
        <div className={sectionClass}>
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-ink">
              <DollarSign size={14} strokeWidth={1.75} className="text-accent" />
              Traffic & call shape
            </span>
            <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-ink-muted">
              <input
                type="checkbox"
                checked={form.vadGatedStt}
                data-ph-no-capture
                onChange={(e) => update("vadGatedStt", e.target.checked)}
                className="accent-accent"
              />
              VAD-gate STT silence
            </label>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <NumberField
              id="calls-per-month"
              label="Calls / month"
              step={100}
              value={form.callsPerMonth}
              onChange={(v) => update("callsPerMonth", v)}
            />
            <NumberField
              id="avg-call-minutes"
              label="Avg call (min)"
              step={0.5}
              value={form.avgCallMinutes}
              onChange={(v) => update("avgCallMinutes", v)}
            />
            <NumberField
              id="turns-per-call"
              label="Turns / call"
              step={1}
              value={form.turnsPerCall}
              onChange={(v) => update("turnsPerCall", v)}
            />
            <NumberField
              id="silence-ratio-pct"
              label="Silence (%)"
              step={5}
              value={form.silenceRatioPct}
              onChange={(v) => update("silenceRatioPct", v)}
              hint="Muse bills silence"
            />
            <NumberField
              id="agent-speech-pct"
              label="Agent speech (%)"
              step={5}
              value={form.agentSpeechRatioPct}
              onChange={(v) => update("agentSpeechRatioPct", v)}
              hint="TTS billed share"
            />
          </div>
        </div>

        {/* Meta Muse Realtime Voice */}
        <div className={sectionClass}>
          <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-ink">
            <Mic size={14} strokeWidth={1.75} className="text-accent" />
            Meta Muse Realtime Voice
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <NumberField
              id="muse-rate"
              label="Audio ($/min)"
              step={0.005}
              value={form.museRatePerMinUSD}
              onChange={(v) => update("museRatePerMinUSD", v)}
              hint="Published: $0.02/min"
            />
            <NumberField
              id="muse-ttfa"
              label="TTFA (ms)"
              step={10}
              value={form.museTtfaMs}
              onChange={(v) => update("museTtfaMs", v)}
              hint="Published: 880 ms"
            />
            <label htmlFor="delegation-mode" className={labelClass}>
              <span>Delegation mode</span>
              <select
                id="delegation-mode"
                value={form.delegationMode}
                data-ph-no-capture
                onChange={(e) => update("delegationMode", e.target.value as DelegationType)}
                className={inputClass}
              >
                <option value="RESPONSES">RESPONSES</option>
                <option value="CLIENT">CLIENT</option>
                <option value="NONE">NONE</option>
              </select>
            </label>
            <NumberField
              id="delegation-turns-pct"
              label="Delegated turns (%)"
              step={5}
              value={form.delegationTurnsPct}
              onChange={(v) => update("delegationTurnsPct", v)}
            />
            <NumberField
              id="delegation-wait-ms"
              label="Blocking wait (ms)"
              step={50}
              value={form.delegationBlockingWaitMs}
              onChange={(v) => update("delegationBlockingWaitMs", v)}
              hint="0 if async filler"
            />
            <NumberField
              id="max-tool-calls"
              label="Max tools / answer"
              step={1}
              min={1}
              value={form.maxToolCallsPerAnswer}
              onChange={(v) => update("maxToolCallsPerAnswer", v)}
            />
          </div>

          {form.delegationMode === "RESPONSES" && (
            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <NumberField
                id="delegation-in-tokens"
                label="In tok / call"
                step={100}
                value={form.delegationInputTokensPerCall}
                onChange={(v) => update("delegationInputTokensPerCall", v)}
              />
              <NumberField
                id="delegation-out-tokens"
                label="Out tok / call"
                step={20}
                value={form.delegationOutputTokensPerCall}
                onChange={(v) => update("delegationOutputTokensPerCall", v)}
              />
              <NumberField
                id="delegation-in-rate"
                label="In $/1M (edit)"
                step={0.1}
                value={form.delegationInputPer1MUSD}
                onChange={(v) => update("delegationInputPer1MUSD", v)}
              />
              <NumberField
                id="delegation-out-rate"
                label="Out $/1M (edit)"
                step={0.1}
                value={form.delegationOutputPer1MUSD}
                onChange={(v) => update("delegationOutputPer1MUSD", v)}
              />
            </div>
          )}

          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label htmlFor="muse-voice" className={labelClass}>
              <span>Voice</span>
              <input
                id="muse-voice"
                type="text"
                value={form.museVoice}
                data-ph-no-capture
                onChange={(e) => update("museVoice", e.target.value)}
                className={inputClass}
              />
            </label>
            <label htmlFor="delegation-model" className={labelClass}>
              <span>Backend model (RESPONSES)</span>
              <input
                id="delegation-model"
                type="text"
                value={form.delegationModel}
                data-ph-no-capture
                onChange={(e) => update("delegationModel", e.target.value)}
                className={inputClass}
              />
            </label>
          </div>

          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5 text-[11px] text-ink-muted">
            <label className="flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={form.includeInputAudio}
                data-ph-no-capture
                onChange={(e) => update("includeInputAudio", e.target.checked)}
                className="accent-accent"
              />
              include_input_audio
            </label>
            <label className="flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={form.includeWebSearch}
                data-ph-no-capture
                onChange={(e) => update("includeWebSearch", e.target.checked)}
                className="accent-accent"
              />
              web_search tool
            </label>
            <label className="flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={form.parallelToolCalls}
                data-ph-no-capture
                onChange={(e) => update("parallelToolCalls", e.target.checked)}
                className="accent-accent"
              />
              parallel_tool_calls
            </label>
          </div>

          <label htmlFor="muse-session-instructions" className={`${labelClass} mt-2`}>
            <span>Session instructions</span>
            <textarea
              id="muse-session-instructions"
              rows={2}
              value={form.museSessionInstructions}
              data-ph-no-capture
              onChange={(e) => update("museSessionInstructions", e.target.value)}
              className="ph-no-capture w-full min-w-0 rounded-md border border-border-default bg-surface p-2 font-mono text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            />
          </label>

          <label htmlFor="custom-tools-json" className={`${labelClass} mt-2`}>
            <span>Custom session.delegation tools (JSON array, optional)</span>
            <textarea
              id="custom-tools-json"
              rows={6}
              spellCheck={false}
              value={form.customToolsJson}
              data-ph-no-capture
              onChange={(e) => update("customToolsJson", e.target.value)}
              className="ph-no-capture w-full min-w-0 rounded-md border border-border-default bg-surface p-2 font-mono text-[11px] leading-relaxed text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            />
          </label>
        </div>

        {/* Cascaded Inworld Realtime STT-1.5 */}
        <div className={sectionClass}>
          <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-ink">
            <Clock size={14} strokeWidth={1.75} className="text-accent" />
            Cascaded Inworld Realtime STT-1.5
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <NumberField
              id="inworld-stt-rate"
              label="STT-1.5 ($/hr)"
              step={0.01}
              value={form.inworldSttRatePerHrUSD}
              onChange={(v) => update("inworldSttRatePerHrUSD", v)}
              hint="Published: $0.10/hr"
            />
            <NumberField
              id="inworld-ttfs"
              label="TTFS (ms)"
              step={5}
              value={form.inworldTtfsMs}
              onChange={(v) => update("inworldTtfsMs", v)}
              hint="Published: 58 ms"
            />
            <NumberField
              id="sava-endpoint-ms"
              label="SAVA endpoint (ms)"
              step={10}
              value={form.savaEndpointingMs}
              onChange={(v) => update("savaEndpointingMs", v)}
              hint="Turn buffer"
            />
          </div>

          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="flex items-end gap-2 rounded-md border border-border-default bg-surface p-2">
              <label className="flex shrink-0 cursor-pointer items-center gap-1.5 pb-1.5 text-[11px] font-medium text-ink">
                <input
                  type="checkbox"
                  checked={form.enableDiarization}
                  data-ph-no-capture
                  onChange={(e) => update("enableDiarization", e.target.checked)}
                  className="accent-accent"
                />
                Diarization
              </label>
              <NumberField
                id="diarization-rate"
                label="Add-on $/hr"
                step={0.01}
                value={form.diarizationRatePerHrUSD}
                onChange={(v) => update("diarizationRatePerHrUSD", v)}
              />
            </div>

            <div className="flex items-end gap-2 rounded-md border border-border-default bg-surface p-2">
              <label className="flex shrink-0 cursor-pointer items-center gap-1.5 pb-1.5 text-[11px] font-medium text-ink">
                <input
                  type="checkbox"
                  checked={form.enableVoiceProfile}
                  data-ph-no-capture
                  onChange={(e) => update("enableVoiceProfile", e.target.checked)}
                  className="accent-accent"
                />
                Voice Profile
              </label>
              <NumberField
                id="voice-profile-rate"
                label="Add-on $/hr"
                step={0.01}
                value={form.voiceProfileRatePerHrUSD}
                onChange={(v) => update("voiceProfileRatePerHrUSD", v)}
              />
            </div>
          </div>

          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <NumberField
              id="cascade-llm-in"
              label="LLM in tok/turn"
              step={100}
              value={form.cascadeLlmInputTokensPerTurn}
              onChange={(v) => update("cascadeLlmInputTokensPerTurn", v)}
            />
            <NumberField
              id="cascade-llm-out"
              label="LLM out tok/turn"
              step={20}
              value={form.cascadeLlmOutputTokensPerTurn}
              onChange={(v) => update("cascadeLlmOutputTokensPerTurn", v)}
            />
            <NumberField
              id="cascade-llm-in-rate"
              label="LLM in $/1M"
              step={0.1}
              value={form.cascadeLlmInputPer1MUSD}
              onChange={(v) => update("cascadeLlmInputPer1MUSD", v)}
            />
            <NumberField
              id="cascade-llm-out-rate"
              label="LLM out $/1M"
              step={0.1}
              value={form.cascadeLlmOutputPer1MUSD}
              onChange={(v) => update("cascadeLlmOutputPer1MUSD", v)}
            />
            <NumberField
              id="cascade-llm-ttft"
              label="LLM TTFT (ms)"
              step={10}
              value={form.cascadeLlmTtftMs}
              onChange={(v) => update("cascadeLlmTtftMs", v)}
            />
            <NumberField
              id="cascade-tts-rate"
              label="TTS $/agent min"
              step={0.005}
              value={form.cascadeTtsRatePerMinUSD}
              onChange={(v) => update("cascadeTtsRatePerMinUSD", v)}
            />
            <NumberField
              id="cascade-tts-ttfa"
              label="TTS TTFA (ms)"
              step={10}
              value={form.cascadeTtsTtfaMs}
              onChange={(v) => update("cascadeTtsTtfaMs", v)}
            />
            <NumberField
              id="cascade-net-ms"
              label="Hop overhead (ms)"
              step={10}
              value={form.cascadeNetworkOverheadMs}
              onChange={(v) => update("cascadeNetworkOverheadMs", v)}
            />
          </div>
        </div>
      </div>

      {/* RIGHT COLUMN: Comparison Results + Latency Bars + Output */}
      <div className="flex min-w-0 flex-col gap-3">
        {result.ok && (
          <>
            {/* Cost Comparison Cards */}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div
                className={`rounded-md border p-3 ${
                  result.data.costWinner === "muse"
                    ? "border-accent bg-accent/5"
                    : "border-border-default bg-surface"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-ink-muted">
                    Meta Muse Realtime Voice
                  </span>
                  {result.data.costWinner === "muse" && (
                    <span className="rounded bg-accent px-1.5 py-0.5 text-[10px] font-semibold text-white">
                      Lower cost
                    </span>
                  )}
                </div>
                <div className="mt-1 font-mono text-xl font-semibold text-ink">
                  {formatUSD(result.data.muse.total.perMonthUSD)}
                  <span className="text-xs font-normal text-ink-muted">/mo</span>
                </div>
                <div className="mt-1 font-mono text-[11px] text-ink-muted">
                  {formatUSD(result.data.muse.total.perCallUSD)}/call ·{" "}
                  {formatUSD(result.data.muse.total.perHourUSD)}/hr
                </div>
                <div className="mt-1 text-[11px] text-ink-muted">
                  Audio {formatUSD(result.data.muse.audioSessionUSD)} + Delegation{" "}
                  {formatUSD(result.data.muse.delegationTokensUSD)}
                </div>
              </div>

              <div
                className={`rounded-md border p-3 ${
                  result.data.costWinner === "cascade"
                    ? "border-accent bg-accent/5"
                    : "border-border-default bg-surface"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-ink-muted">
                    Cascaded Inworld STT-1.5
                  </span>
                  {result.data.costWinner === "cascade" && (
                    <span className="rounded bg-accent px-1.5 py-0.5 text-[10px] font-semibold text-white">
                      Lower cost
                    </span>
                  )}
                </div>
                <div className="mt-1 font-mono text-xl font-semibold text-ink">
                  {formatUSD(result.data.cascade.total.perMonthUSD)}
                  <span className="text-xs font-normal text-ink-muted">/mo</span>
                </div>
                <div className="mt-1 font-mono text-[11px] text-ink-muted">
                  {formatUSD(result.data.cascade.total.perCallUSD)}/call ·{" "}
                  {formatUSD(result.data.cascade.total.perHourUSD)}/hr
                </div>
                <div className="mt-1 text-[11px] text-ink-muted">
                  STT-only {formatUSD(result.data.cascade.sttSubtotalUSD)} + LLM{" "}
                  {formatUSD(result.data.cascade.llmUSD)} + TTS{" "}
                  {formatUSD(result.data.cascade.ttsUSD)}
                </div>
              </div>
            </div>

            {/* Break-even Summary */}
            <div className="grid grid-cols-1 gap-2 rounded-md border border-border-default bg-subtle p-3 text-xs sm:grid-cols-3">
              <div className="min-w-0">
                <div className="text-[10px] uppercase tracking-wide text-ink-muted">
                  Monthly delta
                </div>
                <div className="font-mono font-semibold text-ink">
                  {result.data.costWinner === "tie"
                    ? "$0.00 (tie)"
                    : `${formatUSD(result.data.monthlyDeltaUSD)} (${result.data.percentDelta}%)`}
                </div>
              </div>
              <div className="min-w-0">
                <div className="text-[10px] uppercase tracking-wide text-ink-muted">
                  LLM+TTS budget / min
                </div>
                <div className="font-mono font-semibold text-ink">
                  {formatUSD(result.data.breakEven.cascadeLlmTtsBudgetPerMinUSD)}
                </div>
              </div>
              <div className="min-w-0">
                <div className="text-[10px] uppercase tracking-wide text-ink-muted">
                  Muse silence spend
                </div>
                <div className="font-mono font-semibold text-ink">
                  {formatUSD(result.data.breakEven.museSilenceCostMonthUSD)}/mo
                </div>
              </div>
            </div>

            {/* Latency Breakdown */}
            <div className="rounded-md border border-border-default bg-surface p-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-ink">Turn latency budget (TTFA vs TTFS)</span>
                <span className="font-mono text-[11px] text-ink-muted">
                  {result.data.latency.fasterStack === "tie"
                    ? `Tie at ${result.data.latency.museTotalMs} ms`
                    : `${
                        result.data.latency.fasterStack === "muse" ? "Muse" : "Cascaded"
                      } faster by ${result.data.latency.deltaMs} ms`}
                </span>
              </div>

              <div className="flex flex-col gap-2.5 text-[11px]">
                <div>
                  <div className="mb-1 flex justify-between font-mono text-ink-muted">
                    <span>Meta Muse Realtime Voice</span>
                    <span className="font-semibold text-ink">
                      {result.data.latency.museTotalMs} ms
                    </span>
                  </div>
                  <div className="flex h-3 w-full overflow-hidden rounded bg-subtle">
                    {result.data.latency.museSegments.map((seg, i) => (
                      <div
                        key={seg.label}
                        title={`${seg.label}: ${seg.ms} ms — ${seg.note}`}
                        style={{ width: `${(seg.ms / maxLatencyMs) * 100}%` }}
                        className={i === 0 ? "bg-accent" : "bg-ink-muted"}
                      />
                    ))}
                  </div>
                  <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[10px] text-ink-muted">
                    {result.data.latency.museSegments.map((seg) => (
                      <span key={seg.label}>
                        {seg.label}: {seg.ms}ms
                      </span>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="mb-1 flex justify-between font-mono text-ink-muted">
                    <span>Cascaded Inworld STT-1.5</span>
                    <span className="font-semibold text-ink">
                      {result.data.latency.cascadeTotalMs} ms
                    </span>
                  </div>
                  <div className="flex h-3 w-full overflow-hidden rounded bg-subtle">
                    {result.data.latency.cascadeSegments.map((seg, i) => (
                      <div
                        key={seg.label}
                        title={`${seg.label}: ${seg.ms} ms — ${seg.note}`}
                        style={{ width: `${(seg.ms / maxLatencyMs) * 100}%` }}
                        className={
                          i === 0
                            ? "border-r border-surface bg-ink-muted/60"
                            : i === 1
                              ? "border-r border-surface bg-accent"
                              : i === 2
                                ? "border-r border-surface bg-ink/80"
                                : i === 3
                                  ? "border-r border-surface bg-accent/70"
                                  : "bg-ink-muted/40"
                        }
                      />
                    ))}
                  </div>
                  <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[10px] text-ink-muted">
                    {result.data.latency.cascadeSegments.map((seg) => (
                      <span key={seg.label}>
                        {seg.label}: {seg.ms}ms
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {result.data.warnings.length > 0 && (
              <div className="rounded-md border border-border-default bg-subtle p-2.5 text-[11px] text-ink-muted">
                <div className="mb-1 flex items-center gap-1.5 font-medium text-ink">
                  <AlertTriangle size={13} strokeWidth={1.75} className="text-accent" />
                  Modeling notes
                </div>
                <ul className="list-disc space-y-0.5 pl-4">
                  {result.data.warnings.map((warning) => (
                    <li key={warning}>{warning}</li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}

        {/* Output Tabs & Well */}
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
              Editable plan-tier add-on rates
            </span>
          </div>

          <textarea
            id="tool-output"
            readOnly
            aria-label="Comparison output"
            data-ph-no-capture
            value={outputText}
            placeholder="Fix the validation error above to generate the comparison output."
            className="ph-no-capture min-h-[260px] flex-1 resize-y bg-subtle p-3 font-mono text-xs leading-relaxed text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
          />
        </div>
      </div>
    </ToolWorkspace>
  );
}
