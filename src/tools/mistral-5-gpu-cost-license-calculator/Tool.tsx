import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  Cpu,
  DollarSign,
  Info,
  type LucideIcon,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  type CalculatorInput,
  CONTEXT_WINDOW_TOKENS,
  calculateMistral5Plan,
  computeDeployment,
  DEFAULT_INPUT,
  formatNumber,
  formatUsd,
  formatUsdCompact,
  GPU_OPTIONS,
  gpuOptionsForModel,
  type LicenseStatus,
  MODEL_IDS,
  MODELS,
  type ModelId,
  SAMPLE_INPUT,
} from "./logic";
import { meta } from "./meta";

interface FieldState {
  model: ModelId;
  gpu: string;
  maxModelLen: string;
  requestsPerDay: string;
  inputTokens: string;
  outputTokens: string;
  cachedInputSharePct: string;
  gpuHourlyRate: string;
  revenueUsd: string;
  operatesMaas: boolean;
  evaluationOnly: boolean;
}

type BuildResult =
  | { status: "empty" }
  | { status: "error"; error: string }
  | {
      status: "ok";
      input: Parameters<typeof calculateMistral5Plan>[0];
    };

const LICENSE_STYLE: Record<
  LicenseStatus,
  { className: string; icon: LucideIcon; cardClass: string }
> = {
  "open-license-ok": {
    className: "border-success/30 bg-success/10 text-success",
    cardClass: "text-success",
    icon: ShieldCheck,
  },
  "evaluation-exempt": {
    className: "border-accent/30 bg-accent/10 text-accent",
    cardClass: "text-accent",
    icon: Scale,
  },
  "commercial-license-required": {
    className: "border-danger/30 bg-danger/10 text-danger",
    cardClass: "text-danger",
    icon: ShieldAlert,
  },
};

const NUMERIC_FIELDS: Array<{ key: keyof FieldState; label: string }> = [
  { key: "inputTokens", label: "input tokens" },
  { key: "outputTokens", label: "output tokens" },
  { key: "cachedInputSharePct", label: "cached input share" },
  { key: "requestsPerDay", label: "requests per day" },
  { key: "maxModelLen", label: "max model length" },
  { key: "gpuHourlyRate", label: "GPU hourly rate" },
  { key: "revenueUsd", label: "trailing 12-month revenue" },
];

function fromDefaults(base: CalculatorInput): FieldState {
  return {
    model: base.model,
    gpu: base.gpu,
    maxModelLen: String(base.maxModelLen ?? CONTEXT_WINDOW_TOKENS),
    requestsPerDay: String(base.requestsPerDay),
    inputTokens: String(base.inputTokens),
    outputTokens: String(base.outputTokens),
    cachedInputSharePct: String(base.cachedInputSharePct),
    gpuHourlyRate: String(base.gpuHourlyRate),
    revenueUsd: String(base.revenueUsd),
    operatesMaas: base.operatesMaas,
    evaluationOnly: base.evaluationOnly,
  };
}

const EMPTY_STATE: FieldState = {
  model: "nano",
  gpu: "nano-1xh100",
  maxModelLen: "",
  requestsPerDay: "",
  inputTokens: "",
  outputTokens: "",
  cachedInputSharePct: "",
  gpuHourlyRate: "",
  revenueUsd: "",
  operatesMaas: false,
  evaluationOnly: false,
};

function parseNumber(raw: string): number | null {
  const trimmed = raw.trim().replace(/,/g, "");
  if (trimmed === "") return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : Number.NaN;
}

function buildInput(state: FieldState): BuildResult {
  const numeric: Partial<Record<keyof FieldState, number | null>> = {};
  let filled = 0;
  for (const field of NUMERIC_FIELDS) {
    const value = parseNumber(String(state[field.key] ?? ""));
    numeric[field.key] = value;
    if (value !== null) filled += 1;
  }

  if (filled === 0) return { status: "empty" };

  for (const field of NUMERIC_FIELDS) {
    const value = numeric[field.key];
    if (value === null) {
      return { status: "error", error: `Enter ${field.label} or click Load Example.` };
    }
    if (Number.isNaN(value)) {
      return { status: "error", error: `Enter a valid number for ${field.label}.` };
    }
  }

  return {
    status: "ok",
    input: {
      model: state.model,
      gpu: state.gpu,
      maxModelLen: numeric.maxModelLen as number,
      requestsPerDay: numeric.requestsPerDay as number,
      inputTokens: numeric.inputTokens as number,
      outputTokens: numeric.outputTokens as number,
      cachedInputSharePct: numeric.cachedInputSharePct as number,
      gpuHourlyRate: numeric.gpuHourlyRate as number,
      revenueUsd: numeric.revenueUsd as number,
      operatesMaas: state.operatesMaas,
      evaluationOnly: state.evaluationOnly,
    },
  };
}

function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  valueClass = "text-ink",
}: {
  label: string;
  value: string;
  hint: string;
  icon: LucideIcon;
  valueClass?: string;
}) {
  return (
    <div className="min-w-0 rounded-md border border-border-default bg-surface p-3">
      <p className="flex items-center gap-1 text-[10px] font-medium uppercase tracking-wide text-ink-muted">
        <Icon size={11} strokeWidth={1.75} />
        {label}
      </p>
      <p className={`mt-1 truncate font-mono text-base font-semibold tabular-nums ${valueClass}`}>
        {value}
      </p>
      <p className="mt-0.5 text-[11px] leading-snug text-ink-muted">{hint}</p>
    </div>
  );
}

export default function Tool() {
  const [state, setState] = useState<FieldState>(() => fromDefaults(DEFAULT_INPUT));
  const [runError, setRunError] = useState<string | null>(null);

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      try {
        const parsed = JSON.parse(chained) as Partial<FieldState>;
        setState((current) => ({ ...current, ...parsed }));
      } catch {
        // Chained input was not a field state; keep defaults.
      }
    }
    decodeStateFromHash<Partial<FieldState>>().then((restored) => {
      if (!restored) return;
      setState((current) => {
        const next: FieldState = { ...current };
        if (restored.model && MODEL_IDS.includes(restored.model)) next.model = restored.model;
        if (
          typeof restored.gpu === "string" &&
          GPU_OPTIONS.some((option) => option.id === restored.gpu && option.model === next.model)
        ) {
          next.gpu = restored.gpu;
        }
        for (const key of [
          "maxModelLen",
          "requestsPerDay",
          "inputTokens",
          "outputTokens",
          "cachedInputSharePct",
          "gpuHourlyRate",
          "revenueUsd",
        ] as const) {
          if (typeof restored[key] === "string") next[key] = restored[key] as string;
        }
        if (typeof restored.operatesMaas === "boolean") next.operatesMaas = restored.operatesMaas;
        if (typeof restored.evaluationOnly === "boolean") {
          next.evaluationOnly = restored.evaluationOnly;
        }
        return next;
      });
    });
  }, []);

  const build = useMemo(() => buildInput(state), [state]);
  const result = useMemo(
    () => (build.status === "ok" ? calculateMistral5Plan(build.input) : null),
    [build],
  );
  const data = result?.ok ? result.data : null;
  const effectiveError =
    runError ??
    (result && !result.ok ? result.error : build.status === "error" ? build.error : null);

  const options = gpuOptionsForModel(state.model);
  const selectedOption = options.find((option) => option.id === state.gpu) ?? options[0];
  const maxLenForTable = data?.deployment.maxModelLen ?? CONTEXT_WINDOW_TOKENS;
  const parsedRate = parseNumber(state.gpuHourlyRate);
  const rateForTable =
    parsedRate !== null && Number.isFinite(parsedRate) && parsedRate >= 0 ? parsedRate : 0;

  const update = <K extends keyof FieldState>(key: K, value: FieldState[K]) => {
    setState((current) => ({ ...current, [key]: value }));
    setRunError(null);
  };

  const handleModelChange = (next: ModelId) => {
    const nextOptions = gpuOptionsForModel(next);
    setState((current) => ({
      ...current,
      model: next,
      gpu: nextOptions[0]?.id ?? current.gpu,
    }));
    setRunError(null);
  };

  const licenseStyle = data ? LICENSE_STYLE[data.license.status] : null;
  const LicenseIcon = licenseStyle?.icon ?? Scale;

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Calculate plan"
      outputText={data?.reportText ?? ""}
      error={effectiveError}
      onRun={() => {
        if (build.status === "empty") {
          setRunError(
            "Enter your workload inputs or click Load Example to see a 1M-context Flash plan.",
          );
          return;
        }
        if (build.status === "error") {
          setRunError(build.error);
          return;
        }
        const response = calculateMistral5Plan(build.input);
        setRunError(response.ok ? null : response.error);
      }}
      onLoadExample={() => {
        setState(fromDefaults(SAMPLE_INPUT));
        setRunError(null);
      }}
      onClear={() => {
        setState(EMPTY_STATE);
        setRunError(null);
      }}
      onShareState={async () => encodeStateToHash(state)}
    >
      <div className="ph-no-capture flex min-w-0 flex-col gap-4" data-ph-no-capture>
        <section className="flex min-w-0 flex-col gap-2">
          <span className="text-xs font-medium text-ink">Model</span>
          <div className="grid grid-cols-2 gap-2">
            {MODEL_IDS.map((id) => {
              const spec = MODELS[id];
              const active = state.model === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleModelChange(id)}
                  className={`flex min-w-0 flex-col rounded-md border px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                    active
                      ? "border-accent bg-accent/5"
                      : "border-border-default bg-surface hover:border-accent"
                  }`}
                >
                  <span className="text-xs font-semibold text-ink">
                    {id === "nano" ? "Mistral 5 Nano" : "Mistral 5 Flash"}
                  </span>
                  <span className="mt-0.5 font-mono text-[10px] tabular-nums text-ink-muted">
                    {spec.totalParamsB}B / {spec.activeParamsB}B active
                  </span>
                  <span className="font-mono text-[10px] tabular-nums text-ink-muted">
                    ~{spec.checkpointGiB} GiB MXFP4
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        <section className="flex min-w-0 flex-col gap-1.5">
          <label htmlFor="m5-gpu" className="text-xs font-medium text-ink">
            GPU configuration
          </label>
          <select
            id="m5-gpu"
            value={selectedOption?.id ?? state.gpu}
            onChange={(event) => update("gpu", event.target.value)}
            className="h-9 w-full min-w-0 rounded-md border border-border-default bg-surface px-2 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {options.map((option) => (
              <option key={option.id} value={option.id}>
                {option.count}x {option.gpuLabel} — {option.role}
              </option>
            ))}
          </select>
          {selectedOption && (
            <p className="text-[11px] leading-relaxed text-ink-muted">{selectedOption.note}</p>
          )}
        </section>

        <section className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="m5-input-tokens" className="text-[11px] font-medium text-ink-muted">
              Input tokens per request
            </label>
            <input
              id="m5-input-tokens"
              type="text"
              inputMode="numeric"
              value={state.inputTokens}
              onChange={(event) => update("inputTokens", event.target.value)}
              placeholder="1000000"
              className="ph-no-capture h-9 w-full min-w-0 rounded-md border border-border-default bg-canvas px-2 font-mono text-xs tabular-nums text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              data-ph-no-capture
            />
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="m5-output-tokens" className="text-[11px] font-medium text-ink-muted">
              Output tokens per request
            </label>
            <input
              id="m5-output-tokens"
              type="text"
              inputMode="numeric"
              value={state.outputTokens}
              onChange={(event) => update("outputTokens", event.target.value)}
              placeholder="4096"
              className="ph-no-capture h-9 w-full min-w-0 rounded-md border border-border-default bg-canvas px-2 font-mono text-xs tabular-nums text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              data-ph-no-capture
            />
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="m5-cached" className="text-[11px] font-medium text-ink-muted">
              Cached input share (%)
            </label>
            <input
              id="m5-cached"
              type="text"
              inputMode="decimal"
              value={state.cachedInputSharePct}
              onChange={(event) => update("cachedInputSharePct", event.target.value)}
              placeholder="50"
              className="ph-no-capture h-9 w-full min-w-0 rounded-md border border-border-default bg-canvas px-2 font-mono text-xs tabular-nums text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              data-ph-no-capture
            />
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="m5-requests" className="text-[11px] font-medium text-ink-muted">
              Requests per day
            </label>
            <input
              id="m5-requests"
              type="text"
              inputMode="numeric"
              value={state.requestsPerDay}
              onChange={(event) => update("requestsPerDay", event.target.value)}
              placeholder="500"
              className="ph-no-capture h-9 w-full min-w-0 rounded-md border border-border-default bg-canvas px-2 font-mono text-xs tabular-nums text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              data-ph-no-capture
            />
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="m5-max-len" className="text-[11px] font-medium text-ink-muted">
              Max model length (tokens)
            </label>
            <input
              id="m5-max-len"
              type="text"
              inputMode="numeric"
              value={state.maxModelLen}
              onChange={(event) => update("maxModelLen", event.target.value)}
              placeholder="1048576"
              className="ph-no-capture h-9 w-full min-w-0 rounded-md border border-border-default bg-canvas px-2 font-mono text-xs tabular-nums text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              data-ph-no-capture
            />
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="m5-gpu-rate" className="text-[11px] font-medium text-ink-muted">
              GPU price ($ per GPU-hour)
            </label>
            <input
              id="m5-gpu-rate"
              type="text"
              inputMode="decimal"
              value={state.gpuHourlyRate}
              onChange={(event) => update("gpuHourlyRate", event.target.value)}
              placeholder="2.50"
              className="ph-no-capture h-9 w-full min-w-0 rounded-md border border-border-default bg-canvas px-2 font-mono text-xs tabular-nums text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              data-ph-no-capture
            />
          </div>
        </section>

        <p className="text-[11px] leading-relaxed text-ink-muted">
          Input plus output must stay within the 1,048,576-token window, and output is capped at
          256K tokens. The KV headroom assumes a 10% runtime reserve on total VRAM.
        </p>

        <section className="flex min-w-0 flex-col gap-3 rounded-md border border-border-default bg-surface p-3">
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="m5-revenue" className="text-[11px] font-medium text-ink-muted">
              Trailing 12-month revenue, you plus affiliates (USD)
            </label>
            <input
              id="m5-revenue"
              type="text"
              inputMode="decimal"
              value={state.revenueUsd}
              onChange={(event) => update("revenueUsd", event.target.value)}
              placeholder="250000000"
              className="ph-no-capture h-9 w-full min-w-0 rounded-md border border-border-default bg-canvas px-2 font-mono text-xs tabular-nums text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              data-ph-no-capture
            />
          </div>
          <label className="flex cursor-pointer items-start gap-2 text-xs text-ink">
            <input
              type="checkbox"
              checked={state.operatesMaas}
              onChange={(event) => update("operatesMaas", event.target.checked)}
              className="mt-0.5 accent-accent"
            />
            <span>
              You operate a Model-as-a-Service business (third parties control inputs, parameters,
              or training data)
            </span>
          </label>
          <label className="flex cursor-pointer items-start gap-2 text-xs text-ink">
            <input
              type="checkbox"
              checked={state.evaluationOnly}
              onChange={(event) => update("evaluationOnly", event.target.checked)}
              className="mt-0.5 accent-accent"
            />
            <span>
              Temporary internal test, evaluation, or benchmark only (no third-party access, Section
              3)
            </span>
          </label>
          <p className="text-[11px] leading-relaxed text-ink-muted">
            License check covers Section 2 of the Mistral 5 Ecosystem Open-Weight License (modified
            MIT). It is not legal advice.
          </p>
        </section>
      </div>

      <div className="ph-no-capture flex min-w-0 flex-col gap-3" data-ph-no-capture>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <StatCard
            icon={Cpu}
            label="GPU layout"
            value={
              data
                ? `${data.deployment.gpu.count}x ${data.deployment.gpu.gpuLabel.split(" ")[0]}`
                : "—"
            }
            hint={
              data
                ? `TP=${data.deployment.tensorParallel} · ${formatNumber(data.deployment.totalVramGiB)} GiB total VRAM`
                : "Pick a model and GPU layout"
            }
            valueClass={data && !data.deployment.fits ? "text-danger" : "text-ink"}
          />
          <StatCard
            icon={Calculator}
            label="KV cache headroom"
            value={data ? `${formatNumber(data.deployment.kvHeadroomGiB)} GiB` : "—"}
            hint={
              data
                ? `${formatNumber(data.deployment.kvHeadroomRatio * 100)}% of VRAM after ${formatNumber(data.deployment.weightsGiB, 0)} GiB weights`
                : "Weights plus a 10% runtime reserve"
            }
            valueClass={data && !data.deployment.fits ? "text-danger" : "text-ink"}
          />
          <StatCard
            icon={DollarSign}
            label="Monthly API cost"
            value={data ? formatUsdCompact(data.api.monthlyUsd) : "—"}
            hint={
              data
                ? `${formatUsd(data.api.perRequestUsd)}/request · self-host ${formatUsdCompact(data.api.selfHostMonthlyUsd)}/mo`
                : "Enter workload volume"
            }
          />
          <StatCard
            icon={LicenseIcon}
            label="License verdict"
            value={data ? data.license.label.split(" (")[0] : "—"}
            hint={
              data
                ? data.license.status === "commercial-license-required"
                  ? "Section 2 trigger found"
                  : data.license.status === "evaluation-exempt"
                    ? "Temporary internal use only"
                    : "Below $1B and not MaaS"
                : "Enter revenue and license flags"
            }
            valueClass={data ? (licenseStyle?.cardClass ?? "text-ink") : "text-ink"}
          />
        </div>

        <section className="flex min-w-0 flex-col gap-2">
          <div className="flex items-center gap-1.5 text-xs font-medium text-ink">
            <Terminal size={14} strokeWidth={1.75} className="text-accent" />
            vLLM serve command
          </div>
          {data ? (
            <pre
              className="ph-no-capture max-w-full overflow-x-auto rounded-md border border-border-default bg-surface p-3 font-mono text-[11px] leading-5 text-ink"
              data-ph-no-capture
            >
              <code>{data.deployment.serveCommand}</code>
            </pre>
          ) : (
            <p className="rounded-md border border-border-default bg-subtle px-3 py-2 text-[11px] text-ink-muted">
              The generated command appears after you enter valid workload inputs.
            </p>
          )}
          {data && data.deployment.warnings.length > 0 && (
            <ul className="flex min-w-0 flex-col gap-1.5">
              {data.deployment.warnings.map((warning) => (
                <li
                  key={warning}
                  className="flex items-start gap-1.5 rounded-md border border-border-default bg-subtle px-2.5 py-2 text-[11px] leading-relaxed text-ink"
                >
                  <AlertTriangle
                    size={13}
                    strokeWidth={1.75}
                    className="mt-0.5 shrink-0 text-accent"
                  />
                  <span className="min-w-0 break-words">{warning}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        {data && (
          <section className="flex min-w-0 flex-col gap-3 rounded-md border border-border-default bg-subtle p-3">
            <div className="flex min-w-0 items-start gap-2">
              <LicenseIcon
                size={16}
                strokeWidth={1.75}
                className={`mt-0.5 shrink-0 ${licenseStyle?.cardClass ?? "text-accent"}`}
              />
              <div className="min-w-0">
                <h2 className="text-xs font-semibold text-ink">{data.license.label}</h2>
                <ul className="mt-1.5 flex flex-col gap-1.5">
                  {data.license.reasons.map((reason) => (
                    <li
                      key={reason}
                      className="break-words text-[11px] leading-relaxed text-ink-muted"
                    >
                      {reason}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              {data.license.notes.map((note) => (
                <p
                  key={note}
                  className="flex items-start gap-1.5 text-[11px] leading-relaxed text-ink-muted"
                >
                  <Info size={12} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />
                  <span className="min-w-0 break-words">{note}</span>
                </p>
              ))}
            </div>
          </section>
        )}

        {data && selectedOption && (
          <div className="min-w-0 overflow-x-auto rounded-md border border-border-default">
            <table className="w-full min-w-[460px] border-collapse text-left text-[11px]">
              <thead className="bg-subtle text-ink-muted">
                <tr>
                  <th scope="col" className="px-2.5 py-1.5 font-medium">
                    {state.model === "nano" ? "Nano layout" : "Flash layout"}
                  </th>
                  <th scope="col" className="px-2.5 py-1.5 text-right font-medium">
                    Total VRAM
                  </th>
                  <th scope="col" className="px-2.5 py-1.5 text-right font-medium">
                    KV headroom
                  </th>
                  <th scope="col" className="px-2.5 py-1.5 text-right font-medium">
                    Self-host / mo
                  </th>
                </tr>
              </thead>
              <tbody>
                {options.map((option) => {
                  const row = computeDeployment(state.model, option, maxLenForTable, rateForTable);
                  const active = option.id === selectedOption.id;
                  return (
                    <tr
                      key={option.id}
                      className={`border-t border-border-default align-top ${
                        active ? "bg-accent/5" : ""
                      }`}
                    >
                      <td className="px-2.5 py-1.5 text-ink">
                        <span className="font-medium">
                          {option.count}x {option.gpuLabel}
                        </span>
                        <span className="mt-0.5 block text-[10px] text-ink-muted">
                          {option.role}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-1.5 text-right font-mono tabular-nums text-ink">
                        {formatNumber(row.totalVramGiB, 0)} GiB
                      </td>
                      <td
                        className={`whitespace-nowrap px-2.5 py-1.5 text-right font-mono tabular-nums ${
                          row.fits ? "text-ink" : "text-danger"
                        }`}
                      >
                        {formatNumber(row.kvHeadroomGiB)} GiB
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-1.5 text-right font-mono tabular-nums text-ink-muted">
                        {formatUsdCompact(row.selfHostMonthlyUsd)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex min-h-6 items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tool-output" className="font-medium text-ink">
            Deployment, cost & license report
          </label>
          <span className="inline-flex items-center gap-1 font-mono text-[10px]">
            {data ? (
              <>
                <CheckCircle2 size={11} strokeWidth={1.75} className="text-success" />
                {formatUsd(data.api.monthlyUsd)}/mo API
              </>
            ) : (
              "waiting for inputs"
            )}
          </span>
        </div>
        <textarea
          id="tool-output"
          readOnly
          value={data?.reportText ?? ""}
          spellCheck={false}
          placeholder="Pick a model and GPU layout, enter your workload and revenue, or click Load Example to see a 1M-context Flash plan."
          className="ph-no-capture min-h-[340px] w-full min-w-0 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          data-ph-no-capture
        />

        <p className="text-[11px] leading-relaxed text-ink-muted">
          Hardware figures and preview API prices follow Mistral's December 17–18, 2026 release
          material. GPU prices are editable assumptions. Estimates are not legal advice.
        </p>
      </div>
    </ToolWorkspace>
  );
}
