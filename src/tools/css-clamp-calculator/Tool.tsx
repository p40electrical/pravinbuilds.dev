import { AlertTriangle, Info, Ruler, Type, ZoomIn } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  buildClampCss,
  buildScale,
  buildScaleCss,
  type ClampUnitMode,
  calculateClamp,
  SAMPLE_CLAMP_INPUT,
  SAMPLE_SCALE_INPUT,
  SCALE_PRESETS,
  SINGLE_PRESETS,
} from "./logic";
import { meta } from "./meta";

type Mode = "single" | "scale";

interface FormState {
  mode: Mode;
  unitMode: ClampUnitMode;
  minViewport: string;
  maxViewport: string;
  minSize: string;
  maxSize: string;
  baseMin: string;
  baseMax: string;
  ratioMin: string;
  ratioMax: string;
  rootFontSize: string;
}

const DEFAULT_FORM: FormState = {
  mode: "single",
  unitMode: SAMPLE_CLAMP_INPUT.unitMode ?? "rem-vw",
  minViewport: String(SAMPLE_CLAMP_INPUT.minViewport),
  maxViewport: String(SAMPLE_CLAMP_INPUT.maxViewport),
  minSize: String(SAMPLE_CLAMP_INPUT.minSize),
  maxSize: String(SAMPLE_CLAMP_INPUT.maxSize),
  baseMin: String(SAMPLE_SCALE_INPUT.baseMin),
  baseMax: String(SAMPLE_SCALE_INPUT.baseMax),
  ratioMin: String(SAMPLE_SCALE_INPUT.ratioMin),
  ratioMax: String(SAMPLE_SCALE_INPUT.ratioMax),
  rootFontSize: String(SAMPLE_CLAMP_INPUT.rootFontSize),
};

const EMPTY_FORM: FormState = {
  ...DEFAULT_FORM,
  minViewport: "",
  maxViewport: "",
  minSize: "",
  maxSize: "",
  baseMin: "",
  baseMax: "",
  ratioMin: "",
  ratioMax: "",
  rootFontSize: "",
};

function toNumber(value: string): number {
  const trimmed = value.trim();
  if (trimmed === "") return Number.NaN;
  return Number(trimmed);
}

function mergeShared(raw: Partial<FormState> | null): FormState | null {
  if (!raw || typeof raw !== "object") return null;
  const next = { ...DEFAULT_FORM };
  for (const key of Object.keys(DEFAULT_FORM) as (keyof FormState)[]) {
    const value = raw[key];
    if (typeof value === "string") {
      (next[key] as string) = value;
    }
  }
  next.mode = raw.mode === "scale" ? "scale" : "single";
  next.unitMode = raw.unitMode === "px-vw" ? "px-vw" : "rem-vw";
  return next;
}

interface NumberFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  suffix: string;
  step?: string;
  hint?: string;
}

function NumberField({ id, label, value, onChange, suffix, step = "1", hint }: NumberFieldProps) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-xs font-medium text-ink">
        {label}
      </label>
      <div className="flex items-center gap-1.5">
        <input
          id={id}
          type="number"
          inputMode="decimal"
          step={step}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          spellCheck={false}
          data-ph-no-capture
          className="ph-no-capture h-9 w-full min-w-0 rounded-md border border-border-default bg-canvas px-2.5 font-mono text-[13px] tabular-nums text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        />
        <span className="w-10 shrink-0 font-mono text-[11px] text-ink-muted">{suffix}</span>
      </div>
      {hint && <p className="text-[11px] leading-relaxed text-ink-muted">{hint}</p>}
    </div>
  );
}

export default function Tool() {
  const [form, setForm] = useState<FormState>(DEFAULT_FORM);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      // Chained text is not numeric input for this tool; ignore it and keep defaults.
      setError("Chained text was ignored: this tool expects viewport and size numbers.");
      return;
    }
    decodeStateFromHash<Partial<FormState>>().then((restored) => {
      const merged = mergeShared(restored);
      if (merged) setForm(merged);
    });
  }, []);

  const set = <Key extends keyof FormState>(key: Key, value: FormState[Key]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setError(null);
  };

  const viewportArgs = useMemo(
    () => ({
      minViewport: toNumber(form.minViewport),
      maxViewport: toNumber(form.maxViewport),
      rootFontSize: toNumber(form.rootFontSize),
      unitMode: form.unitMode,
    }),
    [form.minViewport, form.maxViewport, form.rootFontSize, form.unitMode],
  );

  const single = useMemo(
    () =>
      form.mode === "single"
        ? calculateClamp({
            ...viewportArgs,
            minSize: toNumber(form.minSize),
            maxSize: toNumber(form.maxSize),
          })
        : null,
    [form.mode, form.minSize, form.maxSize, viewportArgs],
  );

  const scale = useMemo(
    () =>
      form.mode === "scale"
        ? buildScale({
            ...viewportArgs,
            baseMin: toNumber(form.baseMin),
            baseMax: toNumber(form.baseMax),
            ratioMin: toNumber(form.ratioMin),
            ratioMax: toNumber(form.ratioMax),
          })
        : null,
    [form.mode, form.baseMin, form.baseMax, form.ratioMin, form.ratioMax, viewportArgs],
  );

  const singleResult = single && single.ok ? single : null;
  const scaleResult = scale && scale.ok ? scale : null;

  const outputText = useMemo(() => {
    if (form.mode === "single" && singleResult) return buildClampCss(singleResult);
    if (form.mode === "scale" && scaleResult) return buildScaleCss(scaleResult);
    return "";
  }, [form.mode, singleResult, scaleResult]);

  const warnings = singleResult?.warnings ?? scaleResult?.warnings ?? [];
  const maxSingleValue = singleResult ? Math.max(...singleResult.ramp.map((p) => p.value), 1) : 1;

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Check formula"
      outputText={outputText}
      error={error}
      chainTargets={meta.chainTargets}
      onRun={() => {
        const outcome = form.mode === "single" ? single : scale;
        if (!outcome) {
          setError("Enter a configuration first, or click Load Example.");
          return;
        }
        setError(outcome.ok ? null : outcome.error);
      }}
      onLoadExample={() => {
        setForm(DEFAULT_FORM);
        setError(null);
      }}
      onClear={() => {
        setForm(EMPTY_FORM);
        setError(null);
      }}
      onShareState={async () => encodeStateToHash(form)}
    >
      <div className="flex min-w-0 flex-col gap-3 rounded-md border border-border-default bg-subtle p-3 lg:col-span-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-md border border-border-default bg-surface p-0.5">
            {(
              [
                { id: "single", label: "Single clamp()", Icon: Type },
                { id: "scale", label: "Type scale", Icon: Ruler },
              ] as const
            ).map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                aria-pressed={form.mode === id}
                onClick={() => set("mode", id)}
                className={`inline-flex h-7 items-center gap-1.5 rounded px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                  form.mode === id ? "bg-accent text-white" : "text-ink-muted hover:text-ink"
                }`}
              >
                <Icon size={13} strokeWidth={1.75} />
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="unit-mode" className="text-[11px] font-medium text-ink-muted">
              Output units
            </label>
            <select
              id="unit-mode"
              value={form.unitMode}
              onChange={(event) => set("unitMode", event.target.value as ClampUnitMode)}
              data-ph-no-capture
              className="ph-no-capture h-7 rounded-md border border-border-default bg-canvas px-2 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <option value="rem-vw">rem + vw (zoom-safe)</option>
              <option value="px-vw">px + vw</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[11px] font-medium text-ink-muted">Presets:</span>
          {form.mode === "single"
            ? SINGLE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  title={preset.description}
                  onClick={() => {
                    setForm((prev) => ({
                      ...prev,
                      mode: "single",
                      minSize: String(preset.minSize),
                      maxSize: String(preset.maxSize),
                    }));
                    setError(null);
                  }}
                  className="inline-flex h-7 items-center rounded-md border border-border-default bg-surface px-2 text-[11px] font-medium text-ink transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  {preset.label}
                </button>
              ))
            : SCALE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  title={preset.description}
                  onClick={() => {
                    setForm((prev) => ({
                      ...prev,
                      mode: "scale",
                      baseMin: String(preset.baseMin),
                      baseMax: String(preset.baseMax),
                      ratioMin: String(preset.ratioMin),
                      ratioMax: String(preset.ratioMax),
                    }));
                    setError(null);
                  }}
                  className="inline-flex h-7 items-center rounded-md border border-border-default bg-surface px-2 text-[11px] font-medium text-ink transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  {preset.label}
                </button>
              ))}
        </div>
      </div>

      <div className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-col gap-2">
          <span className="text-xs font-medium text-ink">Viewport range</span>
          <div className="grid grid-cols-2 gap-3">
            <NumberField
              id="min-viewport"
              label="Min viewport"
              value={form.minViewport}
              onChange={(value) => set("minViewport", value)}
              suffix="px"
              step="1"
            />
            <NumberField
              id="max-viewport"
              label="Max viewport"
              value={form.maxViewport}
              onChange={(value) => set("maxViewport", value)}
              suffix="px"
              step="1"
            />
          </div>
        </div>

        {form.mode === "single" ? (
          <div className="flex flex-col gap-2">
            <span className="text-xs font-medium text-ink">Size range</span>
            <div className="grid grid-cols-2 gap-3">
              <NumberField
                id="min-size"
                label="Min size"
                value={form.minSize}
                onChange={(value) => set("minSize", value)}
                suffix="px"
                step="0.5"
                hint="Applied at the min viewport"
              />
              <NumberField
                id="max-size"
                label="Max size"
                value={form.maxSize}
                onChange={(value) => set("maxSize", value)}
                suffix="px"
                step="0.5"
                hint="Applied at the max viewport"
              />
            </div>
          </div>
        ) : (
          <>
            <div className="flex flex-col gap-2">
              <span className="text-xs font-medium text-ink">Base (body) size</span>
              <div className="grid grid-cols-2 gap-3">
                <NumberField
                  id="base-min"
                  label="Base min"
                  value={form.baseMin}
                  onChange={(value) => set("baseMin", value)}
                  suffix="px"
                  step="0.5"
                />
                <NumberField
                  id="base-max"
                  label="Base max"
                  value={form.baseMax}
                  onChange={(value) => set("baseMax", value)}
                  suffix="px"
                  step="0.5"
                />
              </div>
            </div>
            <div className="flex flex-col gap-2">
              <span className="text-xs font-medium text-ink">Modular scale ratio</span>
              <div className="grid grid-cols-2 gap-3">
                <NumberField
                  id="ratio-min"
                  label="Ratio min"
                  value={form.ratioMin}
                  onChange={(value) => set("ratioMin", value)}
                  suffix="×"
                  step="0.001"
                  hint="Between 1 and 2"
                />
                <NumberField
                  id="ratio-max"
                  label="Ratio max"
                  value={form.ratioMax}
                  onChange={(value) => set("ratioMax", value)}
                  suffix="×"
                  step="0.001"
                  hint="Must be at least the min ratio"
                />
              </div>
            </div>
          </>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <NumberField
            id="root-font-size"
            label="Root font size"
            value={form.rootFontSize}
            onChange={(value) => set("rootFontSize", value)}
            suffix="px"
            step="1"
            hint="Used to convert px sizes to rem (16px is the browser default)"
          />
        </div>

        <div
          className="ph-no-capture rounded-md border border-border-default bg-surface p-3"
          data-ph-no-capture
        >
          <p className="flex items-center gap-1.5 text-xs font-medium text-ink">
            <Info size={13} strokeWidth={1.75} className="text-accent" />
            Linear interpolation
          </p>
          <p className="mt-1.5 font-mono text-[11px] leading-relaxed text-ink-muted">
            slope = (maxSize - minSize) / (maxViewport - minViewport)
            <br />
            intercept = minSize - slope × minViewport
            <br />
            preferred = intercept(rem) + slope×100 (vw)
          </p>
          <p className="mt-1.5 text-[11px] leading-relaxed text-ink-muted">
            Keeping the bounds and intercept in rem makes the text follow browser zoom and the
            user&apos;s default font size, which pure vw ignores.
          </p>
        </div>
      </div>

      <div className="flex min-w-0 flex-col gap-3">
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tool-output" className="font-medium text-ink">
            {form.mode === "single" ? "CSS clamp() output" : "CSS custom properties"}
          </label>
          <span className="inline-flex items-center gap-1.5 font-mono text-[11px] tabular-nums">
            <ZoomIn size={13} strokeWidth={1.75} />
            {singleResult
              ? singleResult.zoomSafe
                ? "zoom-safe (rem + vw)"
                : "pure vw zoom risk"
              : scaleResult
                ? scaleResult.warnings.length === 0
                  ? "all steps zoom-safe"
                  : `${scaleResult.warnings.length} step warning(s)`
                : "waiting for valid numbers"}
          </span>
        </div>

        <textarea
          id="tool-output"
          readOnly
          value={outputText}
          spellCheck={false}
          placeholder="Enter viewport widths and sizes to see the clamp() formula and CSS."
          className="ph-no-capture min-h-[200px] w-full resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          data-ph-no-capture
        />

        {singleResult && (
          <div
            className="ph-no-capture flex flex-col gap-2 rounded-md border border-border-default bg-surface p-3"
            data-ph-no-capture
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-ink">Viewport ramp</span>
              <span className="font-mono text-[11px] tabular-nums text-ink-muted">
                slope {singleResult.slopeVw.toFixed(4)}vw · intercept{" "}
                {singleResult.interceptRem.toFixed(4)}rem
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[280px] border-collapse text-left text-[11px]">
                <thead className="text-ink-muted">
                  <tr>
                    <th scope="col" className="py-1 pr-2 font-medium">
                      Viewport
                    </th>
                    <th scope="col" className="py-1 pr-2 font-medium">
                      Computed
                    </th>
                    <th scope="col" className="py-1 font-medium">
                      Share of max
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {singleResult.ramp.map((point) => (
                    <tr key={point.viewport} className="border-t border-border-default">
                      <td className="whitespace-nowrap py-1 pr-2 font-mono tabular-nums text-ink">
                        {point.viewport}px
                      </td>
                      <td className="whitespace-nowrap py-1 pr-2 font-mono tabular-nums text-ink-muted">
                        {point.value}px
                      </td>
                      <td className="py-1 align-middle">
                        <span className="block h-1.5 w-full overflow-hidden rounded-full bg-subtle">
                          <span
                            className="block h-full rounded-full bg-accent"
                            style={{
                              width: `${Math.max(4, Math.round((point.value / maxSingleValue) * 100))}%`,
                            }}
                          />
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {scaleResult && (
          <div
            className="ph-no-capture flex flex-col gap-2 rounded-md border border-border-default bg-surface p-3"
            data-ph-no-capture
          >
            <span className="text-xs font-medium text-ink">Type scale steps</span>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[340px] border-collapse text-left text-[11px]">
                <thead className="text-ink-muted">
                  <tr>
                    <th scope="col" className="py-1 pr-2 font-medium">
                      Token
                    </th>
                    <th scope="col" className="py-1 pr-2 font-medium">
                      Min → Max
                    </th>
                    <th scope="col" className="py-1 pr-2 font-medium">
                      Line height
                    </th>
                    <th scope="col" className="py-1 font-medium">
                      Zoom
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {scaleResult.steps.map((step) => (
                    <tr key={step.name} className="border-t border-border-default">
                      <td className="whitespace-nowrap py-1 pr-2 font-mono text-ink">
                        --text-{step.name}
                      </td>
                      <td className="whitespace-nowrap py-1 pr-2 font-mono tabular-nums text-ink-muted">
                        {step.minSize}px → {step.maxSize}px
                      </td>
                      <td className="whitespace-nowrap py-1 pr-2 font-mono tabular-nums text-ink-muted">
                        {step.lineHeight}
                      </td>
                      <td className="whitespace-nowrap py-1 text-ink-muted">
                        {step.zoomSafe ? "ok" : "vw risk"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {warnings.length > 0 && (
          <ul className="flex flex-col gap-1.5">
            {warnings.map((warning) => (
              <li
                key={warning}
                className="flex items-start gap-1.5 rounded-md border border-accent/30 bg-accent/5 px-2.5 py-1.5 text-[11px] leading-relaxed text-ink"
              >
                <AlertTriangle
                  size={13}
                  strokeWidth={1.75}
                  className="mt-0.5 shrink-0 text-accent"
                />
                <span className="min-w-0">{warning}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </ToolWorkspace>
  );
}
