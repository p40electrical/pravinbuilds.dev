import { AlertTriangle, Grid3x3, Info, LayoutGrid } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  BENTO_PRESETS,
  type BentoConfig,
  generateBento,
  getFormatLabel,
  MOBILE_REFLOWS,
  type MobileReflow,
  OUTPUT_FORMATS,
  type OutputFormat,
  SAMPLE_BENTO_CONFIG,
  TABLET_COLUMNS,
  type TabletColumns,
} from "./logic";
import { meta } from "./meta";

interface FormState {
  columns: string;
  rows: string;
  gap: string;
  cardMinHeight: string;
  cells: string;
  mobileReflow: MobileReflow;
  mobileBreakpoint: string;
  tabletColumns: TabletColumns;
  tabletBreakpoint: string;
  format: OutputFormat;
}

function toForm(config: BentoConfig): FormState {
  return {
    columns: String(config.columns),
    rows: String(config.rows),
    gap: String(config.gap),
    cardMinHeight: String(config.cardMinHeight),
    cells: config.cells,
    mobileReflow: config.mobileReflow,
    mobileBreakpoint: String(config.mobileBreakpoint),
    tabletColumns: config.tabletColumns,
    tabletBreakpoint: String(config.tabletBreakpoint),
    format: config.format,
  };
}

const DEFAULT_FORM: FormState = toForm(SAMPLE_BENTO_CONFIG);

const EMPTY_FORM: FormState = {
  ...DEFAULT_FORM,
  columns: "",
  rows: "",
  gap: "",
  cardMinHeight: "",
  cells: "",
  mobileBreakpoint: "",
  tabletBreakpoint: "",
};

function toNumber(value: string): number {
  const trimmed = value.trim();
  if (trimmed === "") return Number.NaN;
  return Number(trimmed);
}

function toConfig(form: FormState): BentoConfig {
  return {
    columns: toNumber(form.columns),
    rows: toNumber(form.rows),
    gap: toNumber(form.gap),
    cardMinHeight: toNumber(form.cardMinHeight),
    cells: form.cells,
    mobileReflow: form.mobileReflow,
    mobileBreakpoint: toNumber(form.mobileBreakpoint),
    tabletColumns: form.tabletColumns,
    tabletBreakpoint: toNumber(form.tabletBreakpoint),
    format: form.format,
  };
}

function mergeShared(raw: Partial<Record<keyof FormState, unknown>> | null): FormState | null {
  if (!raw || typeof raw !== "object") return null;
  const next: FormState = { ...DEFAULT_FORM };
  const stringKeys: (keyof FormState)[] = [
    "columns",
    "rows",
    "gap",
    "cardMinHeight",
    "cells",
    "mobileBreakpoint",
    "tabletBreakpoint",
  ];
  for (const key of stringKeys) {
    const value = raw[key];
    if (typeof value === "string") {
      (next[key] as string) = value;
    } else if (typeof value === "number" && Number.isFinite(value)) {
      (next[key] as string) = String(value);
    }
  }
  if (MOBILE_REFLOWS.includes(raw.mobileReflow as MobileReflow)) {
    next.mobileReflow = raw.mobileReflow as MobileReflow;
  }
  if (TABLET_COLUMNS.includes(raw.tabletColumns as TabletColumns)) {
    next.tabletColumns = raw.tabletColumns as TabletColumns;
  }
  if (OUTPUT_FORMATS.includes(raw.format as OutputFormat)) {
    next.format = raw.format as OutputFormat;
  }
  return next;
}

interface NumberFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  suffix: string;
  min: number;
  max: number;
  step?: number;
  hint?: string;
}

function NumberField({
  id,
  label,
  value,
  onChange,
  suffix,
  min,
  max,
  step = 1,
  hint,
}: NumberFieldProps) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-xs font-medium text-ink">
        {label}
      </label>
      <div className="flex items-center gap-1.5">
        <input
          id={id}
          type="number"
          inputMode="numeric"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          spellCheck={false}
          data-ph-no-capture
          className="ph-no-capture h-9 w-full min-w-0 rounded-md border border-border-default bg-canvas px-2.5 font-mono text-[13px] tabular-nums text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        />
        <span className="w-9 shrink-0 font-mono text-[11px] text-ink-muted">{suffix}</span>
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
      setForm((prev) => ({ ...prev, cells: chained }));
      return;
    }
    decodeStateFromHash<Partial<Record<keyof FormState, unknown>>>().then((restored) => {
      const merged = mergeShared(restored);
      if (merged) setForm(merged);
    });
  }, []);

  const update = <Key extends keyof FormState>(key: Key, value: FormState[Key]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setError(null);
  };

  const result = useMemo(() => generateBento(toConfig(form)), [form]);
  const errorMessage = error ?? (result.ok ? null : result.error);

  const preview = useMemo(() => {
    if (!result.ok) return null;
    const { config, areaMap, cells } = result;
    return {
      columns: config.columns,
      rows: config.rows,
      gap: config.gap,
      areas: areaMap.map((row) => `"${row.join(" ")}"`).join(" "),
      cells,
    };
  }, [result]);

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Generate layout"
      outputText={result.ok ? result.code : ""}
      error={errorMessage}
      onRun={() => {
        if (!result.ok) {
          setError(result.error);
          return;
        }
        setError(null);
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
      <div className="ph-no-capture flex min-w-0 flex-col gap-3" data-ph-no-capture>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[11px] font-medium text-ink-muted">Presets:</span>
          {BENTO_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              title={preset.description}
              onClick={() => {
                setForm((prev) => ({
                  ...toForm(preset.config),
                  format: prev.format,
                }));
                setError(null);
              }}
              className="inline-flex h-7 items-center rounded-md border border-border-default bg-surface px-2 text-[11px] font-medium text-ink transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              {preset.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <NumberField
            id="bento-columns"
            label="Columns"
            value={form.columns}
            onChange={(value) => update("columns", value)}
            suffix="cols"
            min={2}
            max={12}
          />
          <NumberField
            id="bento-rows"
            label="Rows"
            value={form.rows}
            onChange={(value) => update("rows", value)}
            suffix="rows"
            min={1}
            max={12}
          />
          <NumberField
            id="bento-gap"
            label="Gap"
            value={form.gap}
            onChange={(value) => update("gap", value)}
            suffix="px"
            min={0}
            max={64}
          />
          <NumberField
            id="bento-card-height"
            label="Min card height"
            value={form.cardMinHeight}
            onChange={(value) => update("cardMinHeight", value)}
            suffix="px"
            min={40}
            max={480}
            step={10}
          />
        </div>

        <div className="flex min-w-0 flex-col gap-1.5">
          <label htmlFor="bento-cells" className="text-xs font-medium text-ink">
            Cells — one per line
          </label>
          <textarea
            id="bento-cells"
            value={form.cells}
            onChange={(event) => update("cells", event.target.value)}
            spellCheck={false}
            placeholder={"hero: 1, 4, 1, 2\nsignup: 5, 2, 1, 1"}
            className="ph-no-capture min-h-[180px] w-full resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            data-ph-no-capture
          />
          <p className="text-[11px] leading-relaxed text-ink-muted">
            Format: <code className="font-mono">name: colStart, colSpan, rowStart, rowSpan</code>{" "}
            with 1-based grid line numbers. Names use lowercase letters, digits, and hyphens; lines
            that start with <code className="font-mono">#</code> are comments.
          </p>
        </div>

        <div className="flex flex-col gap-2 rounded-md border border-border-default bg-subtle p-3">
          <span className="text-xs font-medium text-ink">Responsive breakpoints</span>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-1.5">
              <label htmlFor="bento-mobile-reflow" className="text-xs font-medium text-ink">
                Mobile reflow
              </label>
              <select
                id="bento-mobile-reflow"
                value={form.mobileReflow}
                onChange={(event) => update("mobileReflow", event.target.value as MobileReflow)}
                data-ph-no-capture
                className="ph-no-capture h-9 w-full rounded-md border border-border-default bg-canvas px-2.5 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <option value="stack">Stack to 1 column</option>
                <option value="two-column">Reflow to 2 columns</option>
                <option value="none">No mobile rule</option>
              </select>
            </div>
            <div className="flex min-w-0 flex-col gap-1.5">
              <label htmlFor="bento-tablet-columns" className="text-xs font-medium text-ink">
                Tablet columns
              </label>
              <select
                id="bento-tablet-columns"
                value={String(form.tabletColumns)}
                onChange={(event) =>
                  update("tabletColumns", Number(event.target.value) as TabletColumns)
                }
                data-ph-no-capture
                className="ph-no-capture h-9 w-full rounded-md border border-border-default bg-canvas px-2.5 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <option value="0">No tablet rule</option>
                <option value="2">2 columns</option>
                <option value="3">3 columns</option>
              </select>
            </div>
            <NumberField
              id="bento-mobile-bp"
              label="Mobile breakpoint"
              value={form.mobileBreakpoint}
              onChange={(value) => update("mobileBreakpoint", value)}
              suffix="px"
              min={320}
              max={1600}
              step={10}
              hint="Max-width for the mobile rule"
            />
            <NumberField
              id="bento-tablet-bp"
              label="Tablet breakpoint"
              value={form.tabletBreakpoint}
              onChange={(value) => update("tabletBreakpoint", value)}
              suffix="px"
              min={320}
              max={1600}
              step={10}
              hint="Must be larger than mobile"
            />
          </div>
        </div>

        <div className="rounded-md border border-border-default bg-surface p-3">
          <p className="flex items-center gap-1.5 text-xs font-medium text-ink">
            <Info size={13} strokeWidth={1.75} className="text-accent" />
            How cells map to CSS Grid
          </p>
          <p className="mt-1.5 font-mono text-[11px] leading-relaxed text-ink-muted">
            grid-column: colStart / span colSpan
            <br />
            grid-row: rowStart / span rowSpan
          </p>
          <p className="mt-1.5 text-[11px] leading-relaxed text-ink-muted">
            Spans are clamped to the breakpoint column count, and desktop row placement is cleared
            below each breakpoint so cards flow in DOM order.
          </p>
        </div>
      </div>

      <div className="flex min-w-0 flex-col gap-3">
        <div
          className="ph-no-capture flex flex-col gap-2 rounded-md border border-border-default bg-subtle p-3"
          data-ph-no-capture
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink">
              <LayoutGrid size={13} strokeWidth={1.75} className="text-accent" />
              Live desktop preview
            </span>
            {result.ok && (
              <span className="font-mono text-[11px] tabular-nums text-ink-muted">
                {result.stats.columns}x{result.stats.rows} · {result.stats.fillPercent}% filled
              </span>
            )}
          </div>

          {preview ? (
            <div className="max-h-[360px] overflow-auto rounded-md border border-border-default bg-surface p-2">
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: `repeat(${preview.columns}, minmax(0, 1fr))`,
                  gridTemplateRows: `repeat(${preview.rows}, minmax(56px, auto))`,
                  gridTemplateAreas: preview.areas,
                  gap: `${Math.min(preview.gap, 24)}px`,
                }}
              >
                {preview.cells.map((cell) => (
                  <div
                    key={cell.name}
                    style={{ gridArea: cell.name }}
                    className="flex min-h-[48px] min-w-0 flex-col justify-end overflow-hidden rounded-md border border-accent/30 bg-accent/10 p-1.5"
                  >
                    <span className="truncate font-mono text-[10px] font-medium text-ink">
                      {cell.name}
                    </span>
                    <span className="font-mono text-[9px] tabular-nums text-ink-muted">
                      {cell.colSpan}x{cell.rowSpan}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <p className="flex items-start gap-1.5 rounded-md border border-border-default bg-surface px-2.5 py-2 text-[11px] leading-relaxed text-ink-muted">
              <AlertTriangle size={13} strokeWidth={1.75} className="mt-0.5 shrink-0" />
              <span className="min-w-0">
                Fix the cell list to render the desktop preview. The output stays empty until every
                cell is valid and inside the grid.
              </span>
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink">
            <Grid3x3 size={13} strokeWidth={1.75} className="text-accent" />
            Output
          </span>
          <div className="inline-flex flex-wrap rounded-md border border-border-default bg-surface p-0.5">
            {OUTPUT_FORMATS.map((format) => (
              <button
                key={format}
                type="button"
                aria-pressed={form.format === format}
                onClick={() => update("format", format)}
                className={`inline-flex h-7 items-center rounded px-2.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                  form.format === format ? "bg-accent text-white" : "text-ink-muted hover:text-ink"
                }`}
              >
                {getFormatLabel(format)}
              </button>
            ))}
          </div>
        </div>

        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tool-output" className="font-medium text-ink">
            {getFormatLabel(form.format)}
          </label>
          {result.ok && (
            <span className="font-mono text-[11px] tabular-nums">
              {result.stats.cellCount} cards · {result.stats.coveredCells}/{result.stats.totalCells}{" "}
              cells used
            </span>
          )}
        </div>

        <textarea
          id="tool-output"
          readOnly
          value={result.ok ? result.code : ""}
          spellCheck={false}
          placeholder="The generated CSS, HTML, or Tailwind markup appears here once the grid is valid."
          className="ph-no-capture min-h-[300px] w-full flex-1 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          data-ph-no-capture
        />

        {result.ok && result.warnings.length > 0 && (
          <ul className="flex flex-col gap-1.5">
            {result.warnings.map((warning) => (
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

        {result.ok && (
          <div className="rounded-md border border-border-default bg-surface p-3">
            <p className="text-xs font-medium text-ink">Grid at a glance</p>
            <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px] sm:grid-cols-3">
              <div className="min-w-0">
                <dt className="text-ink-muted">Cells</dt>
                <dd className="font-mono tabular-nums text-ink">{result.stats.cellCount}</dd>
              </div>
              <div className="min-w-0">
                <dt className="text-ink-muted">Empty cells</dt>
                <dd className="font-mono tabular-nums text-ink">{result.stats.emptyCells}</dd>
              </div>
              <div className="min-w-0">
                <dt className="text-ink-muted">Largest card</dt>
                <dd className="truncate font-mono text-ink">
                  {result.stats.largestCell} ({result.stats.largestCellArea})
                </dd>
              </div>
            </dl>
          </div>
        )}
      </div>
    </ToolWorkspace>
  );
}
