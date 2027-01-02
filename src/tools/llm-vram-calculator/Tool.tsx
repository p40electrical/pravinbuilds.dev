import { Check, Cpu, Gauge, HardDrive, Layers, TriangleAlert } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  ENGINE_IDS,
  ENGINES,
  type EngineId,
  estimateVram,
  GPUS,
  KV_DTYPE_IDS,
  KV_DTYPES,
  type KvDtypeId,
  MODEL_IDS,
  MODELS,
  type ModelId,
  QUANT_IDS,
  QUANTS,
  type QuantId,
  SAMPLE_OPTIONS,
  VERDICT_LABELS,
  type Verdict,
  type VramEstimate,
} from "./logic";
import { meta } from "./meta";

interface SharedState {
  model?: string;
  quant?: string;
  kv?: string;
  engine?: string;
  params?: string;
  layers?: string;
  kvHeads?: string;
  headDim?: string;
  context?: string;
  concurrency?: string;
  overhead?: string;
  gpuId?: string;
  vram?: string;
}

function parseDecimal(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d+(?:\.\d+)?$/.test(trimmed)) return null;
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : null;
}

function parseWhole(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const num = Number(trimmed);
  return Number.isSafeInteger(num) ? num : null;
}

function modelLabel(id: ModelId): string {
  if (id === "custom") return "Custom architecture";
  return MODELS[id].label;
}

function verdictClasses(verdict: Verdict): string {
  if (verdict === "fits") return "border-success/30 bg-success/10 text-success";
  if (verdict === "tight") return "border-accent/30 bg-accent/10 text-accent";
  return "border-danger/30 bg-danger/10 text-danger";
}

function formatGb(value: number): string {
  return value.toFixed(2);
}

export default function Tool() {
  const [modelId, setModelId] = useState<ModelId>(SAMPLE_OPTIONS.model);
  const [paramsInput, setParamsInput] = useState(String(MODELS["llama-3.1-8b"].paramsB));
  const [layersInput, setLayersInput] = useState(String(MODELS["llama-3.1-8b"].layers));
  const [kvHeadsInput, setKvHeadsInput] = useState(String(MODELS["llama-3.1-8b"].kvHeads));
  const [headDimInput, setHeadDimInput] = useState(String(MODELS["llama-3.1-8b"].headDim));
  const [quant, setQuant] = useState<QuantId>(SAMPLE_OPTIONS.quant);
  const [kvDtype, setKvDtype] = useState<KvDtypeId>(SAMPLE_OPTIONS.kvDtype);
  const [engine, setEngine] = useState<EngineId>(SAMPLE_OPTIONS.engine);
  const [contextInput, setContextInput] = useState(String(SAMPLE_OPTIONS.contextLength));
  const [concurrencyInput, setConcurrencyInput] = useState(String(SAMPLE_OPTIONS.concurrency));
  const [overheadInput, setOverheadInput] = useState(String(SAMPLE_OPTIONS.overheadGb));
  const [gpuId, setGpuId] = useState<string>(SAMPLE_OPTIONS.gpuId);
  const [vramInput, setVramInput] = useState(String(SAMPLE_OPTIONS.vramGb));
  const [runError, setRunError] = useState<string | null>(null);

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) setContextInput(chained.trim().slice(0, 12));
    decodeStateFromHash<SharedState>().then((restored) => {
      if (!restored) return;
      if (typeof restored.model === "string" && MODEL_IDS.includes(restored.model as ModelId)) {
        setModelId(restored.model as ModelId);
      }
      if (typeof restored.quant === "string" && QUANT_IDS.includes(restored.quant as QuantId)) {
        setQuant(restored.quant as QuantId);
      }
      if (typeof restored.kv === "string" && KV_DTYPE_IDS.includes(restored.kv as KvDtypeId)) {
        setKvDtype(restored.kv as KvDtypeId);
      }
      if (typeof restored.engine === "string" && ENGINE_IDS.includes(restored.engine as EngineId)) {
        setEngine(restored.engine as EngineId);
      }
      if (typeof restored.params === "string") setParamsInput(restored.params);
      if (typeof restored.layers === "string") setLayersInput(restored.layers);
      if (typeof restored.kvHeads === "string") setKvHeadsInput(restored.kvHeads);
      if (typeof restored.headDim === "string") setHeadDimInput(restored.headDim);
      if (typeof restored.context === "string") setContextInput(restored.context);
      if (typeof restored.concurrency === "string") setConcurrencyInput(restored.concurrency);
      if (typeof restored.overhead === "string") setOverheadInput(restored.overhead);
      if (typeof restored.gpuId === "string") setGpuId(restored.gpuId);
      if (typeof restored.vram === "string") setVramInput(restored.vram);
    });
  }, []);

  const result = useMemo<{ data: VramEstimate | null; error: string | null }>(() => {
    const contextLength = parseWhole(contextInput);
    const concurrency = parseWhole(concurrencyInput);
    const overheadGb = parseDecimal(overheadInput);
    const vramGb = parseDecimal(vramInput);
    let custom: { paramsB: number; layers: number; kvHeads: number; headDim: number } | undefined;

    if (modelId === "custom") {
      const paramsB = parseDecimal(paramsInput);
      const layers = parseWhole(layersInput);
      const kvHeads = parseWhole(kvHeadsInput);
      const headDim = parseWhole(headDimInput);
      if (paramsB === null || layers === null || kvHeads === null || headDim === null) {
        return {
          data: null,
          error:
            "Custom models need a positive parameter count and whole numbers for layers, KV heads, and head dim.",
        };
      }
      custom = { paramsB, layers, kvHeads, headDim };
    }

    if (contextLength === null || concurrency === null || overheadGb === null || vramGb === null) {
      return {
        data: null,
        error:
          "Context length and concurrency must be whole numbers; overhead and VRAM must be non-negative numbers.",
      };
    }

    const response = estimateVram({
      model: modelId,
      custom,
      quant,
      contextLength,
      concurrency,
      kvDtype,
      engine,
      overheadGb,
      vramGb,
    });
    if (!response.ok) return { data: null, error: response.error };
    return { data: response.data, error: null };
  }, [
    modelId,
    paramsInput,
    layersInput,
    kvHeadsInput,
    headDimInput,
    quant,
    kvDtype,
    engine,
    contextInput,
    concurrencyInput,
    overheadInput,
    vramInput,
  ]);

  const data = result.data;
  const outputText = data?.reportText ?? "";
  const effectiveError = runError ?? result.error;

  const shareState: SharedState = {
    model: modelId,
    quant,
    kv: kvDtype,
    engine,
    params: paramsInput,
    layers: layersInput,
    kvHeads: kvHeadsInput,
    headDim: headDimInput,
    context: contextInput,
    concurrency: concurrencyInput,
    overhead: overheadInput,
    gpuId,
    vram: vramInput,
  };
  const canShare = JSON.stringify(shareState).length <= 12_000;

  const handleModelChange = (next: ModelId) => {
    setModelId(next);
    setRunError(null);
    if (next !== "custom") {
      const arch = MODELS[next];
      setParamsInput(String(arch.paramsB));
      setLayersInput(String(arch.layers));
      setKvHeadsInput(String(arch.kvHeads));
      setHeadDimInput(String(arch.headDim));
    }
  };

  const handleEngineChange = (next: EngineId) => {
    setEngine(next);
    setOverheadInput(String(ENGINES[next].defaultOverheadGb));
    setRunError(null);
  };

  const handleGpuChange = (next: string) => {
    setGpuId(next);
    const preset = GPUS.find((gpu) => gpu.id === next);
    if (preset) setVramInput(String(preset.vramGb));
    setRunError(null);
  };

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Calculate VRAM"
      outputText={outputText}
      error={effectiveError}
      onRun={() => {
        if (!data) {
          setRunError(
            result.error ??
              "Enter valid model, context, overhead, and VRAM values, or click Load Example.",
          );
          return;
        }
        setRunError(null);
      }}
      onLoadExample={() => {
        setModelId(SAMPLE_OPTIONS.model);
        setParamsInput(String(MODELS["llama-3.1-8b"].paramsB));
        setLayersInput(String(MODELS["llama-3.1-8b"].layers));
        setKvHeadsInput(String(MODELS["llama-3.1-8b"].kvHeads));
        setHeadDimInput(String(MODELS["llama-3.1-8b"].headDim));
        setQuant(SAMPLE_OPTIONS.quant);
        setKvDtype(SAMPLE_OPTIONS.kvDtype);
        setEngine(SAMPLE_OPTIONS.engine);
        setContextInput(String(SAMPLE_OPTIONS.contextLength));
        setConcurrencyInput(String(SAMPLE_OPTIONS.concurrency));
        setOverheadInput(String(SAMPLE_OPTIONS.overheadGb));
        setGpuId(SAMPLE_OPTIONS.gpuId);
        setVramInput(String(SAMPLE_OPTIONS.vramGb));
        setRunError(null);
      }}
      onClear={() => {
        setModelId(SAMPLE_OPTIONS.model);
        setParamsInput("");
        setLayersInput("");
        setKvHeadsInput("");
        setHeadDimInput("");
        setQuant(SAMPLE_OPTIONS.quant);
        setKvDtype(SAMPLE_OPTIONS.kvDtype);
        setEngine(SAMPLE_OPTIONS.engine);
        setContextInput("");
        setConcurrencyInput("1");
        setOverheadInput(String(SAMPLE_OPTIONS.overheadGb));
        setGpuId(SAMPLE_OPTIONS.gpuId);
        setVramInput("");
        setRunError(null);
      }}
      onShareState={canShare ? async () => encodeStateToHash(shareState) : undefined}
    >
      <div className="flex min-w-0 flex-col gap-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-1 sm:col-span-2">
            <label htmlFor="vram-model" className="text-[11px] font-medium text-ink-muted">
              Model architecture
            </label>
            <select
              id="vram-model"
              value={modelId}
              onChange={(event) => handleModelChange(event.target.value as ModelId)}
              className="ph-no-capture h-9 w-full min-w-0 rounded-md border border-border-default bg-surface px-2 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              data-ph-no-capture
            >
              {MODEL_IDS.map((id) => (
                <option key={id} value={id}>
                  {modelLabel(id)}
                </option>
              ))}
            </select>
          </div>

          {modelId === "custom" && (
            <>
              <div className="flex min-w-0 flex-col gap-1">
                <label htmlFor="vram-params" className="text-[11px] font-medium text-ink-muted">
                  Parameters (billions)
                </label>
                <input
                  id="vram-params"
                  type="text"
                  inputMode="decimal"
                  value={paramsInput}
                  onChange={(event) => {
                    setParamsInput(event.target.value);
                    setRunError(null);
                  }}
                  placeholder="8.03"
                  className="ph-no-capture h-9 w-full min-w-0 rounded-md border border-border-default bg-canvas px-2 font-mono text-xs tabular-nums text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  data-ph-no-capture
                />
              </div>
              <div className="flex min-w-0 flex-col gap-1">
                <label htmlFor="vram-layers" className="text-[11px] font-medium text-ink-muted">
                  Layers
                </label>
                <input
                  id="vram-layers"
                  type="text"
                  inputMode="numeric"
                  value={layersInput}
                  onChange={(event) => {
                    setLayersInput(event.target.value);
                    setRunError(null);
                  }}
                  placeholder="32"
                  className="ph-no-capture h-9 w-full min-w-0 rounded-md border border-border-default bg-canvas px-2 font-mono text-xs tabular-nums text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  data-ph-no-capture
                />
              </div>
              <div className="flex min-w-0 flex-col gap-1">
                <label htmlFor="vram-kv-heads" className="text-[11px] font-medium text-ink-muted">
                  KV heads
                </label>
                <input
                  id="vram-kv-heads"
                  type="text"
                  inputMode="numeric"
                  value={kvHeadsInput}
                  onChange={(event) => {
                    setKvHeadsInput(event.target.value);
                    setRunError(null);
                  }}
                  placeholder="8"
                  className="ph-no-capture h-9 w-full min-w-0 rounded-md border border-border-default bg-canvas px-2 font-mono text-xs tabular-nums text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  data-ph-no-capture
                />
              </div>
              <div className="flex min-w-0 flex-col gap-1">
                <label htmlFor="vram-head-dim" className="text-[11px] font-medium text-ink-muted">
                  Head dim
                </label>
                <input
                  id="vram-head-dim"
                  type="text"
                  inputMode="numeric"
                  value={headDimInput}
                  onChange={(event) => {
                    setHeadDimInput(event.target.value);
                    setRunError(null);
                  }}
                  placeholder="128"
                  className="ph-no-capture h-9 w-full min-w-0 rounded-md border border-border-default bg-canvas px-2 font-mono text-xs tabular-nums text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  data-ph-no-capture
                />
              </div>
            </>
          )}

          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="vram-quant" className="text-[11px] font-medium text-ink-muted">
              Weight quantization
            </label>
            <select
              id="vram-quant"
              value={quant}
              onChange={(event) => {
                setQuant(event.target.value as QuantId);
                setRunError(null);
              }}
              className="ph-no-capture h-9 w-full min-w-0 rounded-md border border-border-default bg-surface px-2 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              data-ph-no-capture
            >
              {QUANT_IDS.map((id) => (
                <option key={id} value={id}>
                  {QUANTS[id].label} — {QUANTS[id].bitsPerWeight} bits/weight
                </option>
              ))}
            </select>
          </div>

          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="vram-kv-dtype" className="text-[11px] font-medium text-ink-muted">
              KV cache type
            </label>
            <select
              id="vram-kv-dtype"
              value={kvDtype}
              onChange={(event) => {
                setKvDtype(event.target.value as KvDtypeId);
                setRunError(null);
              }}
              className="ph-no-capture h-9 w-full min-w-0 rounded-md border border-border-default bg-surface px-2 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              data-ph-no-capture
            >
              {KV_DTYPE_IDS.map((id) => (
                <option key={id} value={id}>
                  {KV_DTYPES[id].label} — {KV_DTYPES[id].bytesPerElement} bytes/element
                </option>
              ))}
            </select>
          </div>

          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="vram-context" className="text-[11px] font-medium text-ink-muted">
              Context length (tokens)
            </label>
            <input
              id="vram-context"
              type="text"
              inputMode="numeric"
              value={contextInput}
              onChange={(event) => {
                setContextInput(event.target.value);
                setRunError(null);
              }}
              placeholder="8192"
              className="ph-no-capture h-9 w-full min-w-0 rounded-md border border-border-default bg-canvas px-2 font-mono text-xs tabular-nums text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              data-ph-no-capture
            />
          </div>

          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="vram-concurrency" className="text-[11px] font-medium text-ink-muted">
              Concurrent sequences
            </label>
            <input
              id="vram-concurrency"
              type="text"
              inputMode="numeric"
              value={concurrencyInput}
              onChange={(event) => {
                setConcurrencyInput(event.target.value);
                setRunError(null);
              }}
              placeholder="1"
              className="ph-no-capture h-9 w-full min-w-0 rounded-md border border-border-default bg-canvas px-2 font-mono text-xs tabular-nums text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              data-ph-no-capture
            />
          </div>

          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="vram-engine" className="text-[11px] font-medium text-ink-muted">
              Runtime
            </label>
            <select
              id="vram-engine"
              value={engine}
              onChange={(event) => handleEngineChange(event.target.value as EngineId)}
              className="ph-no-capture h-9 w-full min-w-0 rounded-md border border-border-default bg-surface px-2 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              data-ph-no-capture
            >
              {ENGINE_IDS.map((id) => (
                <option key={id} value={id}>
                  {ENGINES[id].label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="vram-overhead" className="text-[11px] font-medium text-ink-muted">
              Overhead (GB)
            </label>
            <input
              id="vram-overhead"
              type="text"
              inputMode="decimal"
              value={overheadInput}
              onChange={(event) => {
                setOverheadInput(event.target.value);
                setRunError(null);
              }}
              placeholder="0.5"
              className="ph-no-capture h-9 w-full min-w-0 rounded-md border border-border-default bg-canvas px-2 font-mono text-xs tabular-nums text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              data-ph-no-capture
            />
          </div>

          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="vram-gpu" className="text-[11px] font-medium text-ink-muted">
              GPU preset
            </label>
            <select
              id="vram-gpu"
              value={gpuId}
              onChange={(event) => handleGpuChange(event.target.value)}
              className="ph-no-capture h-9 w-full min-w-0 rounded-md border border-border-default bg-surface px-2 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              data-ph-no-capture
            >
              {GPUS.map((gpu) => (
                <option key={gpu.id} value={gpu.id}>
                  {gpu.label}
                </option>
              ))}
              {!GPUS.some((gpu) => gpu.id === gpuId) && <option value={gpuId}>Custom VRAM</option>}
            </select>
          </div>

          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="vram-gb" className="text-[11px] font-medium text-ink-muted">
              GPU VRAM (GB)
            </label>
            <input
              id="vram-gb"
              type="text"
              inputMode="decimal"
              value={vramInput}
              onChange={(event) => {
                setVramInput(event.target.value);
                setRunError(null);
              }}
              placeholder="8"
              className="ph-no-capture h-9 w-full min-w-0 rounded-md border border-border-default bg-canvas px-2 font-mono text-xs tabular-nums text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              data-ph-no-capture
            />
          </div>
        </div>

        <p className="text-[11px] leading-relaxed text-ink-muted">
          Weights = parameters × bytes per quant. KV cache = 2 × layers × KV heads × head dim × KV
          bytes × context × sequences. Overhead covers CUDA context, compute buffers, and activation
          graphs. Sizes use GiB (1,024³ bytes).
        </p>
      </div>

      <div className="ph-no-capture flex min-w-0 flex-col gap-3" data-ph-no-capture>
        <div className="flex flex-col gap-1">
          <label htmlFor="tool-output" className="text-[11px] font-medium text-ink-muted">
            VRAM report
          </label>
          <textarea
            id="tool-output"
            readOnly
            value={outputText}
            spellCheck={false}
            placeholder="Pick a model and click Calculate VRAM, or click Load Example for Llama 3.1 8B Q4_K_M on an 8 GB GPU."
            className="ph-no-capture min-h-[300px] w-full min-w-0 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[11px] leading-5 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            data-ph-no-capture
          />
        </div>

        {data && (
          <>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div className="min-w-0 rounded-md border border-border-default bg-surface px-2.5 py-2">
                <p className="flex items-center gap-1 text-[10px] uppercase tracking-wide text-ink-muted">
                  <HardDrive size={11} strokeWidth={1.75} />
                  Weights
                </p>
                <p className="mt-0.5 font-mono text-sm tabular-nums text-ink">
                  {formatGb(data.weightsGb)} GB
                </p>
              </div>
              <div className="min-w-0 rounded-md border border-border-default bg-surface px-2.5 py-2">
                <p className="flex items-center gap-1 text-[10px] uppercase tracking-wide text-ink-muted">
                  <Layers size={11} strokeWidth={1.75} />
                  KV cache
                </p>
                <p className="mt-0.5 font-mono text-sm tabular-nums text-ink">
                  {formatGb(data.kvCacheGb)} GB
                </p>
                <p className="mt-0.5 truncate text-[10px] text-ink-muted">
                  {data.kvPerTokenKb.toFixed(1)} KB per token
                </p>
              </div>
              <div className="min-w-0 rounded-md border border-border-default bg-surface px-2.5 py-2">
                <p className="flex items-center gap-1 text-[10px] uppercase tracking-wide text-ink-muted">
                  <Gauge size={11} strokeWidth={1.75} />
                  Total
                </p>
                <p className="mt-0.5 font-mono text-sm tabular-nums text-ink">
                  {formatGb(data.totalGb)} GB
                </p>
                <p className="mt-0.5 truncate text-[10px] text-ink-muted">
                  {data.utilizationPct.toFixed(1)}% of {data.vramGb} GB
                </p>
              </div>
              <div
                className={`min-w-0 rounded-md border px-2.5 py-2 ${verdictClasses(data.verdict)}`}
              >
                <p className="flex items-center gap-1 text-[10px] uppercase tracking-wide">
                  <Cpu size={11} strokeWidth={1.75} />
                  Verdict
                </p>
                <p className="mt-0.5 text-sm font-medium">{data.verdictLabel}</p>
                <p className="mt-0.5 truncate text-[10px]">
                  {data.headroomGb >= 0
                    ? `${formatGb(data.headroomGb)} GB free`
                    : `${formatGb(Math.abs(data.headroomGb))} GB over`}
                </p>
              </div>
            </div>

            {data.suggestions.length > 0 && (
              <div className="flex min-w-0 flex-col gap-1.5 rounded-md border border-border-default bg-surface px-2.5 py-2 text-[11px] leading-relaxed text-ink-muted">
                {data.suggestions.map((suggestion) => (
                  <p key={suggestion} className="flex items-start gap-1.5 break-words">
                    {data.verdict === "exceeds" ? (
                      <TriangleAlert
                        size={13}
                        strokeWidth={1.75}
                        className="mt-0.5 shrink-0 text-danger"
                      />
                    ) : (
                      <Check size={13} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />
                    )}
                    <span className="min-w-0">{suggestion}</span>
                  </p>
                ))}
              </div>
            )}

            <div className="flex min-w-0 flex-col gap-1.5">
              <p className="text-[11px] font-medium text-ink">
                Quantization at {data.contextLength.toLocaleString("en-US")} tokens
              </p>
              <div className="min-w-0 overflow-x-auto rounded-md border border-border-default bg-surface">
                <table className="w-full min-w-[380px] border-collapse text-left text-[11px]">
                  <thead className="bg-subtle text-ink-muted">
                    <tr>
                      <th className="px-2 py-1.5 font-medium">Quant</th>
                      <th className="px-2 py-1.5 text-right font-medium">Weights</th>
                      <th className="px-2 py-1.5 text-right font-medium">Total</th>
                      <th className="px-2 py-1.5 text-right font-medium">Fit</th>
                    </tr>
                  </thead>
                  <tbody className="font-mono tabular-nums">
                    {data.quantTable.map((row) => (
                      <tr
                        key={row.quantId}
                        className={`border-t border-border-default ${
                          row.quantId === data.quant.id ? "bg-subtle" : ""
                        }`}
                      >
                        <td className="px-2 py-1.5 font-sans">{row.label}</td>
                        <td className="px-2 py-1.5 text-right">{formatGb(row.weightsGb)} GB</td>
                        <td className="px-2 py-1.5 text-right">{formatGb(row.totalGb)} GB</td>
                        <td
                          className={`px-2 py-1.5 text-right font-sans ${
                            row.verdict === "exceeds"
                              ? "text-danger"
                              : row.verdict === "tight"
                                ? "text-accent"
                                : "text-success"
                          }`}
                        >
                          {VERDICT_LABELS[row.verdict]}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="flex min-w-0 flex-col gap-1.5">
              <p className="text-[11px] font-medium text-ink">Context length vs VRAM</p>
              <div className="min-w-0 overflow-x-auto rounded-md border border-border-default bg-surface">
                <table className="w-full min-w-[340px] border-collapse text-left text-[11px]">
                  <thead className="bg-subtle text-ink-muted">
                    <tr>
                      <th className="px-2 py-1.5 font-medium">Tokens</th>
                      <th className="px-2 py-1.5 text-right font-medium">KV cache</th>
                      <th className="px-2 py-1.5 text-right font-medium">Total</th>
                      <th className="px-2 py-1.5 text-right font-medium">Fit</th>
                    </tr>
                  </thead>
                  <tbody className="font-mono tabular-nums">
                    {data.contextTable.map((row) => (
                      <tr
                        key={row.contextLength}
                        className={`border-t border-border-default ${
                          row.contextLength === data.contextLength ? "bg-subtle" : ""
                        }`}
                      >
                        <td className="px-2 py-1.5">{row.contextLength.toLocaleString("en-US")}</td>
                        <td className="px-2 py-1.5 text-right">{formatGb(row.kvCacheGb)} GB</td>
                        <td className="px-2 py-1.5 text-right">{formatGb(row.totalGb)} GB</td>
                        <td
                          className={`px-2 py-1.5 text-right font-sans ${
                            row.verdict === "exceeds"
                              ? "text-danger"
                              : row.verdict === "tight"
                                ? "text-accent"
                                : "text-success"
                          }`}
                        >
                          {VERDICT_LABELS[row.verdict]}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="flex min-w-0 flex-col gap-1.5">
              <p className="text-[11px] font-medium text-ink">GPU fit for this configuration</p>
              <div className="flex flex-wrap gap-1.5">
                {data.gpuFits.map((row) => (
                  <span
                    key={row.gpuId}
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 font-mono text-[11px] tabular-nums ${verdictClasses(
                      row.verdict,
                    )}`}
                    title={`${row.label}: ${formatGb(row.totalGb)} GB total, ${VERDICT_LABELS[row.verdict]}`}
                  >
                    {row.vramGb} GB
                  </span>
                ))}
              </div>
            </div>
          </>
        )}
      </div>
    </ToolWorkspace>
  );
}
