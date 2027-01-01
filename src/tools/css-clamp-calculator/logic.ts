/**
 * Pure CSS fluid typography clamp() math.
 * No React, DOM, or browser imports so the same code runs in the tab, Vitest, and the MCP adapter.
 */

export type ClampUnitMode = "rem-vw" | "px-vw";

export interface ClampInput {
  minViewport: number;
  maxViewport: number;
  minSize: number;
  maxSize: number;
  rootFontSize?: number;
  unitMode?: ClampUnitMode;
  precision?: number;
}

export interface RampPoint {
  viewport: number;
  value: number;
}

export interface ClampSuccess {
  ok: true;
  clamp: string;
  preferred: string;
  slope: number;
  slopeVw: number;
  intercept: number;
  interceptRem: number;
  minRem: number;
  maxRem: number;
  unitMode: ClampUnitMode;
  zoomSafe: boolean;
  ramp: RampPoint[];
  warnings: string[];
}

export interface ClampFailure {
  ok: false;
  error: string;
  field?: string;
}

export type ClampOutcome = ClampSuccess | ClampFailure;

export interface ScaleInput {
  minViewport: number;
  maxViewport: number;
  baseMin: number;
  baseMax: number;
  ratioMin: number;
  ratioMax: number;
  rootFontSize?: number;
  unitMode?: ClampUnitMode;
}

export interface ScaleStep {
  name: string;
  step: number;
  minSize: number;
  maxSize: number;
  clamp: string;
  preferred: string;
  slopeVw: number;
  interceptRem: number;
  lineHeight: number;
  zoomSafe: boolean;
}

export interface ScaleSuccess {
  ok: true;
  unitMode: ClampUnitMode;
  steps: ScaleStep[];
  warnings: string[];
}

export type ScaleOutcome = ScaleSuccess | ClampFailure;

export interface SinglePreset {
  id: string;
  label: string;
  description: string;
  minSize: number;
  maxSize: number;
}

export interface ScalePreset {
  id: string;
  label: string;
  description: string;
  baseMin: number;
  baseMax: number;
  ratioMin: number;
  ratioMax: number;
}

export const DEFAULT_ROOT_FONT_SIZE = 16;
export const DEFAULT_PRECISION = 4;
export const MIN_ROOT_FONT_SIZE = 8;
export const MAX_ROOT_FONT_SIZE = 32;
export const MAX_VIEWPORT = 10_000;
export const MAX_SIZE_PX = 2_000;
export const MIN_VIEWPORT = 160;

const RAMP_VIEWPORTS = [320, 375, 480, 640, 768, 1024, 1280, 1440, 1920];

const SCALE_STEP_DEFS: { name: string; step: number; lineHeight: number }[] = [
  { name: "xs", step: -2, lineHeight: 1.5 },
  { name: "sm", step: -1, lineHeight: 1.5 },
  { name: "base", step: 0, lineHeight: 1.5 },
  { name: "lg", step: 1, lineHeight: 1.3 },
  { name: "xl", step: 2, lineHeight: 1.2 },
  { name: "2xl", step: 3, lineHeight: 1.15 },
  { name: "3xl", step: 4, lineHeight: 1.1 },
];

export const SINGLE_PRESETS: SinglePreset[] = [
  {
    id: "body",
    label: "Body text",
    description: "16px at 375px grows to 18px at 1440px",
    minSize: 16,
    maxSize: 18,
  },
  {
    id: "h1",
    label: "H1 heading",
    description: "32px at 375px grows to 56px at 1440px",
    minSize: 32,
    maxSize: 56,
  },
  {
    id: "h2",
    label: "H2 heading",
    description: "24px at 375px grows to 36px at 1440px",
    minSize: 24,
    maxSize: 36,
  },
  {
    id: "caption",
    label: "Caption",
    description: "13px at 375px grows to 14px at 1440px",
    minSize: 13,
    maxSize: 14,
  },
  {
    id: "padding",
    label: "Section padding",
    description: "24px at 375px grows to 64px at 1440px",
    minSize: 24,
    maxSize: 64,
  },
];

export const SCALE_PRESETS: ScalePreset[] = [
  {
    id: "product",
    label: "Product UI",
    description: "Body 14px to 16px, ratios 1.125 to 1.167",
    baseMin: 14,
    baseMax: 16,
    ratioMin: 1.125,
    ratioMax: 1.167,
  },
  {
    id: "editorial",
    label: "Editorial",
    description: "Body 16px to 18px, ratios 1.2 to 1.25",
    baseMin: 16,
    baseMax: 18,
    ratioMin: 1.2,
    ratioMax: 1.25,
  },
  {
    id: "marketing",
    label: "Marketing",
    description: "Body 16px to 20px, ratios 1.25 to 1.375",
    baseMin: 16,
    baseMax: 20,
    ratioMin: 1.25,
    ratioMax: 1.375,
  },
];

function trimNumber(value: number, precision: number): string {
  if (!Number.isFinite(value)) return "0";
  const rounded = Number(value.toFixed(precision));
  if (rounded === 0) return "0";
  return String(rounded);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function validateViewports(
  minViewport: unknown,
  maxViewport: unknown,
): ClampFailure | { ok: true; minViewport: number; maxViewport: number } {
  if (!isFiniteNumber(minViewport)) {
    return { ok: false, error: "Minimum viewport must be a number in px.", field: "minViewport" };
  }
  if (!isFiniteNumber(maxViewport)) {
    return { ok: false, error: "Maximum viewport must be a number in px.", field: "maxViewport" };
  }
  if (minViewport < MIN_VIEWPORT) {
    return {
      ok: false,
      error: `Minimum viewport must be at least ${MIN_VIEWPORT}px.`,
      field: "minViewport",
    };
  }
  if (maxViewport > MAX_VIEWPORT) {
    return {
      ok: false,
      error: `Maximum viewport must be at most ${MAX_VIEWPORT}px.`,
      field: "maxViewport",
    };
  }
  if (maxViewport <= minViewport) {
    return {
      ok: false,
      error: "Maximum viewport must be larger than the minimum viewport.",
      field: "maxViewport",
    };
  }
  return { ok: true, minViewport, maxViewport };
}

function validateRoot(rootFontSize: unknown): ClampFailure | { ok: true; root: number } {
  if (rootFontSize === undefined) return { ok: true, root: DEFAULT_ROOT_FONT_SIZE };
  if (!isFiniteNumber(rootFontSize)) {
    return { ok: false, error: "Root font size must be a number in px.", field: "rootFontSize" };
  }
  if (rootFontSize < MIN_ROOT_FONT_SIZE || rootFontSize > MAX_ROOT_FONT_SIZE) {
    return {
      ok: false,
      error: `Root font size must be between ${MIN_ROOT_FONT_SIZE}px and ${MAX_ROOT_FONT_SIZE}px.`,
      field: "rootFontSize",
    };
  }
  return { ok: true, root: rootFontSize };
}

function normalizeUnitMode(value: unknown): ClampUnitMode {
  return value === "px-vw" ? "px-vw" : "rem-vw";
}

function normalizePrecision(value: unknown): number {
  if (!isFiniteNumber(value)) return DEFAULT_PRECISION;
  const rounded = Math.round(value);
  if (rounded < 1) return 1;
  if (rounded > 6) return 6;
  return rounded;
}

function buildPreferred(
  unitMode: ClampUnitMode,
  interceptPx: number,
  interceptRem: number,
  slopeVw: number,
  precision: number,
): string {
  const unit = unitMode === "px-vw" ? "px" : "rem";
  const base = unitMode === "px-vw" ? interceptPx : interceptRem;
  const baseText = trimNumber(base, precision);
  if (trimNumber(slopeVw, precision) === "0") {
    return `${baseText}${unit}`;
  }
  const sign = slopeVw < 0 ? "-" : "+";
  const vwText = trimNumber(Math.abs(slopeVw), precision);
  if (baseText === "0") {
    return `${slopeVw < 0 ? "-" : ""}${vwText}vw`;
  }
  return `calc(${baseText}${unit} ${sign} ${vwText}vw)`;
}

export function calculateClamp(input: ClampInput): ClampOutcome {
  if (!input || typeof input !== "object") {
    return { ok: false, error: "Provide a clamp configuration object." };
  }

  const viewports = validateViewports(input.minViewport, input.maxViewport);
  if (!viewports.ok) return viewports;

  const rootCheck = validateRoot(input.rootFontSize);
  if (!rootCheck.ok) return rootCheck;

  const { minViewport, maxViewport } = viewports;
  const root = rootCheck.root;
  const unitMode = normalizeUnitMode(input.unitMode);
  const precision = normalizePrecision(input.precision);
  const { minSize, maxSize } = input;

  if (!isFiniteNumber(minSize)) {
    return { ok: false, error: "Minimum size must be a number in px.", field: "minSize" };
  }
  if (!isFiniteNumber(maxSize)) {
    return { ok: false, error: "Maximum size must be a number in px.", field: "maxSize" };
  }
  if (minSize <= 0 || maxSize <= 0) {
    return {
      ok: false,
      error: "Sizes must be greater than 0px.",
      field: minSize <= 0 ? "minSize" : "maxSize",
    };
  }
  if (minSize > MAX_SIZE_PX || maxSize > MAX_SIZE_PX) {
    return {
      ok: false,
      error: `Sizes must be at most ${MAX_SIZE_PX}px.`,
      field: minSize > MAX_SIZE_PX ? "minSize" : "maxSize",
    };
  }
  if (maxSize < minSize) {
    return {
      ok: false,
      error: "Maximum size must be greater than or equal to the minimum size.",
      field: "maxSize",
    };
  }

  const slope = (maxSize - minSize) / (maxViewport - minViewport);
  const slopeVw = slope * 100;
  const intercept = minSize - slope * minViewport;
  const interceptRem = intercept / root;
  const minRem = minSize / root;
  const maxRem = maxSize / root;

  const unit = unitMode === "px-vw" ? "px" : "rem";
  const minText = trimNumber(unitMode === "px-vw" ? minSize : minRem, precision);
  const maxText = trimNumber(unitMode === "px-vw" ? maxSize : maxRem, precision);
  const preferred = buildPreferred(unitMode, intercept, interceptRem, slopeVw, precision);
  const clamp = `clamp(${minText}${unit}, ${preferred}, ${maxText}${unit})`;

  const zoomSafe = Math.abs(interceptRem) >= 1e-6;
  const warnings: string[] = [];
  if (Math.abs(slopeVw) < 1e-6) {
    warnings.push(
      "Minimum and maximum size are equal, so the slope is 0 and the value never scales. Use clamp() only for a fixed cap when that is intended.",
    );
  } else if (!zoomSafe) {
    warnings.push(
      "The preferred value has a 0rem intercept, which makes it pure vw. Text sized only with vw ignores browser zoom and can fail WCAG 1.4.4; widen the size range or change a viewport.",
    );
  }

  const viewportSet = new Set<number>([...RAMP_VIEWPORTS, minViewport, maxViewport]);
  const ramp: RampPoint[] = [...viewportSet]
    .filter((viewport) => viewport >= 240 && viewport <= 3840)
    .sort((a, b) => a - b)
    .map((viewport) => {
      const raw = intercept + slope * viewport;
      const value = Math.min(maxSize, Math.max(minSize, raw));
      return { viewport, value: Number(value.toFixed(2)) };
    });

  return {
    ok: true,
    clamp,
    preferred,
    slope,
    slopeVw,
    intercept,
    interceptRem,
    minRem,
    maxRem,
    unitMode,
    zoomSafe,
    ramp,
    warnings,
  };
}

export function evaluateClamp(result: ClampSuccess, viewport: number): number {
  const raw = result.intercept + result.slope * viewport;
  const min = result.minRem * DEFAULT_ROOT_FONT_SIZE;
  const max = result.maxRem * DEFAULT_ROOT_FONT_SIZE;
  return Math.min(max, Math.max(min, raw));
}

export function buildClampCss(result: ClampSuccess): string {
  const minSize = result.minRem * DEFAULT_ROOT_FONT_SIZE;
  const maxSize = result.maxRem * DEFAULT_ROOT_FONT_SIZE;
  const rampNote = result.ramp
    .map((point) => `${point.viewport}px = ${trimNumber(point.value, 2)}px`)
    .join(", ");
  return [
    `/* Fluid size: ${trimNumber(result.slopeVw, 4)}vw slope, ${trimNumber(result.interceptRem, 4)}rem intercept */`,
    `font-size: ${result.clamp};`,
    "",
    "/* Linear interpolation */",
    `/* slope = ${trimNumber(result.slope, 6)} px per px = ${trimNumber(result.slopeVw, 4)}vw */`,
    `/* intercept = ${trimNumber(result.intercept, 4)}px = ${trimNumber(result.interceptRem, 4)}rem */`,
    `/* px range: ${trimNumber(minSize, 2)}px to ${trimNumber(maxSize, 2)}px */`,
    `/* ramp: ${rampNote} */`,
  ].join("\n");
}

export function buildScale(input: ScaleInput): ScaleOutcome {
  if (!input || typeof input !== "object") {
    return { ok: false, error: "Provide a type scale configuration object." };
  }

  const viewports = validateViewports(input.minViewport, input.maxViewport);
  if (!viewports.ok) return viewports;

  const rootCheck = validateRoot(input.rootFontSize);
  if (!rootCheck.ok) return rootCheck;

  const { minViewport, maxViewport } = viewports;
  const root = rootCheck.root;
  const unitMode = normalizeUnitMode(input.unitMode);
  const precision = DEFAULT_PRECISION;

  if (!isFiniteNumber(input.baseMin) || input.baseMin <= 0) {
    return {
      ok: false,
      error: "Base minimum size must be a number greater than 0px.",
      field: "baseMin",
    };
  }
  if (!isFiniteNumber(input.baseMax) || input.baseMax <= 0) {
    return {
      ok: false,
      error: "Base maximum size must be a number greater than 0px.",
      field: "baseMax",
    };
  }
  if (input.baseMax < input.baseMin) {
    return {
      ok: false,
      error: "Base maximum size must be greater than or equal to the base minimum size.",
      field: "baseMax",
    };
  }
  if (input.baseMax > MAX_SIZE_PX) {
    return { ok: false, error: `Base sizes must be at most ${MAX_SIZE_PX}px.`, field: "baseMax" };
  }
  if (!isFiniteNumber(input.ratioMin) || input.ratioMin < 1 || input.ratioMin > 2) {
    return { ok: false, error: "Minimum ratio must be between 1 and 2.", field: "ratioMin" };
  }
  if (!isFiniteNumber(input.ratioMax) || input.ratioMax < 1 || input.ratioMax > 2) {
    return { ok: false, error: "Maximum ratio must be between 1 and 2.", field: "ratioMax" };
  }
  if (input.ratioMax < input.ratioMin) {
    return {
      ok: false,
      error: "Maximum ratio must be greater than or equal to the minimum ratio.",
      field: "ratioMax",
    };
  }

  const unit = unitMode === "px-vw" ? "px" : "rem";
  const steps: ScaleStep[] = [];
  const warnings: string[] = [];

  for (const def of SCALE_STEP_DEFS) {
    const minSize = input.baseMin * input.ratioMin ** def.step;
    let maxSize = input.baseMax * input.ratioMax ** def.step;
    if (maxSize > MAX_SIZE_PX) {
      return {
        ok: false,
        error: `Step ${def.name} would reach ${trimNumber(maxSize, 1)}px, over the ${MAX_SIZE_PX}px limit. Lower the base size or ratio.`,
        field: "ratioMax",
      };
    }
    if (maxSize < minSize) {
      maxSize = minSize;
      warnings.push(
        `Step ${def.name} would shrink on wider viewports with these ratios, so it is held flat at ${trimNumber(minSize, 2)}px.`,
      );
    }
    const slope = (maxSize - minSize) / (maxViewport - minViewport);
    const slopeVw = slope * 100;
    const intercept = minSize - slope * minViewport;
    const interceptRem = intercept / root;
    const minText = trimNumber(unitMode === "px-vw" ? minSize : minSize / root, precision);
    const maxText = trimNumber(unitMode === "px-vw" ? maxSize : maxSize / root, precision);
    const preferred = buildPreferred(unitMode, intercept, interceptRem, slopeVw, precision);
    const zoomSafe = Math.abs(interceptRem) >= 1e-6;
    if (!zoomSafe && Math.abs(slopeVw) >= 1e-6) {
      warnings.push(
        `Step ${def.name} has a 0rem intercept (pure vw) and will not respond to browser zoom.`,
      );
    }
    steps.push({
      name: def.name,
      step: def.step,
      minSize: Number(minSize.toFixed(2)),
      maxSize: Number(maxSize.toFixed(2)),
      clamp: `clamp(${minText}${unit}, ${preferred}, ${maxText}${unit})`,
      preferred,
      slopeVw,
      interceptRem,
      lineHeight: def.lineHeight,
      zoomSafe,
    });
  }

  return { ok: true, unitMode, steps, warnings };
}

export function buildScaleCss(scale: ScaleSuccess): string {
  const stepLines = scale.steps.map((step) => `  --text-${step.name}: ${step.clamp};`);
  return [
    ":root {",
    ...stepLines,
    "}",
    "",
    "/* Usage */",
    "h1 { font-size: var(--text-3xl); line-height: 1.1; }",
    "h2 { font-size: var(--text-2xl); line-height: 1.15; }",
    "h3 { font-size: var(--text-xl); line-height: 1.2; }",
    "body { font-size: var(--text-base); line-height: 1.5; }",
    "small { font-size: var(--text-sm); line-height: 1.5; }",
  ].join("\n");
}

export const SAMPLE_CLAMP_INPUT: ClampInput = {
  minViewport: 375,
  maxViewport: 1440,
  minSize: 16,
  maxSize: 24,
  rootFontSize: 16,
  unitMode: "rem-vw",
};

export const SAMPLE_SCALE_INPUT: ScaleInput = {
  minViewport: 375,
  maxViewport: 1440,
  baseMin: 16,
  baseMax: 18,
  ratioMin: 1.2,
  ratioMax: 1.25,
  rootFontSize: 16,
  unitMode: "rem-vw",
};
