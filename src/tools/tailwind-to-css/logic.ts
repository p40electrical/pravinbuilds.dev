/**
 * Pure Tailwind CSS utility class → vanilla CSS conversion.
 * No DOM, React, or network access. Works in browsers, Node, and Workers.
 */

export type ConvertMode = "class-list" | "html";
export type CssUnit = "rem" | "px";

export interface ConvertOptions {
  mode: ConvertMode;
  selector: string;
  unit: CssUnit;
}

export const DEFAULT_OPTIONS: ConvertOptions = {
  mode: "class-list",
  selector: "card",
  unit: "rem",
};

export const MAX_INPUT_BYTES = 65_536;
const MAX_WARNINGS = 50;
const MAX_HTML_ELEMENTS = 5000;

export interface ConversionWarning {
  className: string;
  line: number;
  column: number;
  reason: string;
}

export interface ConversionStats {
  elements: number;
  rules: number;
  declarations: number;
  mediaQueries: number;
  unsupported: number;
}

export interface ElementMapping {
  selector: string;
  tag: string;
  classes: string[];
}

export type ConvertResult =
  | {
      ok: true;
      data: string;
      warnings: ConversionWarning[];
      stats: ConversionStats;
      mappings: ElementMapping[];
    }
  | { ok: false; error: string; line?: number; column?: number; field?: string };

export const SAMPLE_CLASS_LIST = `flex items-center justify-between gap-4 rounded-lg border border-slate-200 bg-white px-6 py-4 shadow-sm hover:border-slate-300 hover:shadow-md md:px-8 dark:border-slate-700 dark:bg-slate-900`;

export const SAMPLE_HTML = `<section class="mx-auto max-w-4xl px-4 py-12" data-component="pricing-page">
  <header class="text-center">
    <p class="text-sm font-semibold uppercase tracking-wide text-teal-700">Pricing</p>
    <h1 class="mt-2 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">Simple plans for every team</h1>
  </header>
  <div class="mt-10 grid gap-6 md:grid-cols-3">
    <article class="flex flex-col rounded-xl border border-slate-200 bg-white p-6 shadow-sm hover:border-teal-600" data-component="plan-card">
      <h2 class="text-lg font-semibold text-slate-900">Starter</h2>
      <p class="mt-2 flex-1 text-sm leading-6 text-slate-600">For side projects that need a clean start.</p>
      <a href="/signup/" class="mt-6 inline-flex items-center justify-center rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 focus-visible:outline-2">Start free</a>
    </article>
    <article class="flex flex-col rounded-xl border border-slate-200 bg-white p-6 shadow-sm hover:border-teal-600" data-component="plan-card">
      <h2 class="text-lg font-semibold text-slate-900">Team</h2>
      <p class="mt-2 flex-1 text-sm leading-6 text-slate-600">Shared billing and role-based access.</p>
      <a href="/signup/?plan=team" class="mt-6 inline-flex items-center justify-center rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 focus-visible:outline-2">Choose Team</a>
    </article>
  </div>
</section>`;

interface Decl {
  prop: string;
  value: string;
}

type Outcome = { ok: true; decls: Decl[] } | { ok: false; reason: string };

const SHADES = [
  "50",
  "100",
  "200",
  "300",
  "400",
  "500",
  "600",
  "700",
  "800",
  "900",
  "950",
] as const;

/** Tailwind CSS v3 default palette (v4 uses oklch equivalents of the same steps). */
const RAW_PALETTE: Record<string, readonly string[]> = {
  slate: [
    "#f8fafc",
    "#f1f5f9",
    "#e2e8f0",
    "#cbd5e1",
    "#94a3b8",
    "#64748b",
    "#475569",
    "#334155",
    "#1e293b",
    "#0f172a",
    "#020617",
  ],
  gray: [
    "#f9fafb",
    "#f3f4f6",
    "#e5e7eb",
    "#d1d5db",
    "#9ca3af",
    "#6b7280",
    "#4b5563",
    "#374151",
    "#1f2937",
    "#111827",
    "#030712",
  ],
  zinc: [
    "#fafafa",
    "#f4f4f5",
    "#e4e4e7",
    "#d4d4d8",
    "#a1a1aa",
    "#71717a",
    "#52525b",
    "#3f3f46",
    "#27272a",
    "#18181b",
    "#09090b",
  ],
  neutral: [
    "#fafafa",
    "#f5f5f5",
    "#e5e5e5",
    "#d4d4d4",
    "#a3a3a3",
    "#737373",
    "#525252",
    "#404040",
    "#262626",
    "#171717",
    "#0a0a0a",
  ],
  stone: [
    "#fafaf9",
    "#f5f5f4",
    "#e7e5e4",
    "#d6d3d1",
    "#a8a29e",
    "#78716c",
    "#57534e",
    "#44403c",
    "#292524",
    "#1c1917",
    "#0c0a09",
  ],
  red: [
    "#fef2f2",
    "#fee2e2",
    "#fecaca",
    "#fca5a5",
    "#f87171",
    "#ef4444",
    "#dc2626",
    "#b91c1c",
    "#991b1b",
    "#7f1d1d",
    "#450a0a",
  ],
  orange: [
    "#fff7ed",
    "#ffedd5",
    "#fed7aa",
    "#fdba74",
    "#fb923c",
    "#f97316",
    "#ea580c",
    "#c2410c",
    "#9a3412",
    "#7c2d12",
    "#431407",
  ],
  amber: [
    "#fffbeb",
    "#fef3c7",
    "#fde68a",
    "#fcd34d",
    "#fbbf24",
    "#f59e0b",
    "#d97706",
    "#b45309",
    "#92400e",
    "#78350f",
    "#451a03",
  ],
  yellow: [
    "#fefce8",
    "#fef9c3",
    "#fef08a",
    "#fde047",
    "#facc15",
    "#eab308",
    "#ca8a04",
    "#a16207",
    "#854d0e",
    "#713f12",
    "#422006",
  ],
  lime: [
    "#f7fee7",
    "#ecfccb",
    "#d9f99d",
    "#bef264",
    "#a3e635",
    "#84cc16",
    "#65a30d",
    "#4d7c0f",
    "#3f6212",
    "#365314",
    "#1a2e05",
  ],
  green: [
    "#f0fdf4",
    "#dcfce7",
    "#bbf7d0",
    "#86efac",
    "#4ade80",
    "#22c55e",
    "#16a34a",
    "#15803d",
    "#166534",
    "#14532d",
    "#052e16",
  ],
  emerald: [
    "#ecfdf5",
    "#d1fae5",
    "#a7f3d0",
    "#6ee7b7",
    "#34d399",
    "#10b981",
    "#059669",
    "#047857",
    "#065f46",
    "#064e3b",
    "#022c22",
  ],
  teal: [
    "#f0fdfa",
    "#ccfbf1",
    "#99f6e4",
    "#5eead4",
    "#2dd4bf",
    "#14b8a6",
    "#0d9488",
    "#0f766e",
    "#115e59",
    "#134e4a",
    "#042f2e",
  ],
  cyan: [
    "#ecfeff",
    "#cffafe",
    "#a5f3fc",
    "#67e8f9",
    "#22d3ee",
    "#06b6d4",
    "#0891b2",
    "#0e7490",
    "#155e75",
    "#164e63",
    "#083344",
  ],
  sky: [
    "#f0f9ff",
    "#e0f2fe",
    "#bae6fd",
    "#7dd3fc",
    "#38bdf8",
    "#0ea5e9",
    "#0284c7",
    "#0369a1",
    "#075985",
    "#0c4a6e",
    "#082f49",
  ],
  blue: [
    "#eff6ff",
    "#dbeafe",
    "#bfdbfe",
    "#93c5fd",
    "#60a5fa",
    "#3b82f6",
    "#2563eb",
    "#1d4ed8",
    "#1e40af",
    "#1e3a8a",
    "#172554",
  ],
  indigo: [
    "#eef2ff",
    "#e0e7ff",
    "#c7d2fe",
    "#a5b4fc",
    "#818cf8",
    "#6366f1",
    "#4f46e5",
    "#4338ca",
    "#3730a3",
    "#312e81",
    "#1e1b4b",
  ],
  violet: [
    "#f5f3ff",
    "#ede9fe",
    "#ddd6fe",
    "#c4b5fd",
    "#a78bfa",
    "#8b5cf6",
    "#7c3aed",
    "#6d28d9",
    "#5b21b6",
    "#4c1d95",
    "#2e1065",
  ],
  purple: [
    "#faf5ff",
    "#f3e8ff",
    "#e9d5ff",
    "#d8b4fe",
    "#c084fc",
    "#a855f7",
    "#9333ea",
    "#7e22ce",
    "#6b21a8",
    "#581c87",
    "#3b0764",
  ],
  fuchsia: [
    "#fdf4ff",
    "#fae8ff",
    "#f5d0fe",
    "#f0abfc",
    "#e879f9",
    "#d946ef",
    "#c026d3",
    "#a21caf",
    "#86198f",
    "#701a75",
    "#4a044e",
  ],
  pink: [
    "#fdf2f8",
    "#fce7f3",
    "#fbcfe8",
    "#f9a8d4",
    "#f472b6",
    "#ec4899",
    "#db2777",
    "#be185d",
    "#9d174d",
    "#831843",
    "#500724",
  ],
  rose: [
    "#fff1f2",
    "#ffe4e6",
    "#fecdd3",
    "#fda4af",
    "#fb7185",
    "#f43f5e",
    "#e11d48",
    "#be123c",
    "#9f1239",
    "#881337",
    "#4c0519",
  ],
};

const PALETTE: Record<string, string> = {};
for (const [name, values] of Object.entries(RAW_PALETTE)) {
  for (let i = 0; i < SHADES.length; i++) {
    const hex = values[i];
    if (hex) PALETTE[`${name}-${SHADES[i]}`] = hex;
  }
}

const SPECIAL_COLORS: Record<string, string> = {
  black: "#000000",
  white: "#ffffff",
  transparent: "transparent",
  current: "currentColor",
  inherit: "inherit",
};

const FONT_SIZES: Record<string, [number, number]> = {
  xs: [0.75, 1],
  sm: [0.875, 1.25],
  base: [1, 1.5],
  lg: [1.125, 1.75],
  xl: [1.25, 1.75],
  "2xl": [1.5, 2],
  "3xl": [1.875, 2.25],
  "4xl": [2.25, 2.5],
  "5xl": [3, 1],
  "6xl": [3.75, 1],
  "7xl": [4.5, 1],
  "8xl": [6, 1],
  "9xl": [8, 1],
};

const FONT_WEIGHTS: Record<string, string> = {
  thin: "100",
  extralight: "200",
  light: "300",
  normal: "400",
  medium: "500",
  semibold: "600",
  bold: "700",
  extrabold: "800",
  black: "900",
};

const FONT_FAMILIES: Record<string, string> = {
  sans: 'ui-sans-serif, system-ui, sans-serif, "Apple Color Emoji", "Segoe UI Emoji"',
  serif: 'ui-serif, Georgia, Cambria, "Times New Roman", Times, serif',
  mono: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
};

const TRACKING: Record<string, string> = {
  tighter: "-0.05em",
  tight: "-0.025em",
  normal: "0em",
  wide: "0.025em",
  wider: "0.05em",
  widest: "0.1em",
};

const LEADING_NAMED: Record<string, string> = {
  none: "1",
  tight: "1.25",
  snug: "1.375",
  normal: "1.5",
  relaxed: "1.625",
  loose: "2",
};

const RADII: Record<string, string> = {
  none: "0",
  sm: "0.125rem",
  DEFAULT: "0.25rem",
  md: "0.375rem",
  lg: "0.5rem",
  xl: "0.75rem",
  "2xl": "1rem",
  "3xl": "1.5rem",
  full: "9999px",
};

const CORNER_PROPS: Record<string, string[]> = {
  "": ["border-radius"],
  t: ["border-top-left-radius", "border-top-right-radius"],
  r: ["border-top-right-radius", "border-bottom-right-radius"],
  b: ["border-bottom-right-radius", "border-bottom-left-radius"],
  l: ["border-top-left-radius", "border-bottom-left-radius"],
  tl: ["border-top-left-radius"],
  tr: ["border-top-right-radius"],
  br: ["border-bottom-right-radius"],
  bl: ["border-bottom-left-radius"],
  s: ["border-top-left-radius", "border-bottom-left-radius"],
  e: ["border-top-right-radius", "border-bottom-right-radius"],
  ss: ["border-top-left-radius"],
  se: ["border-top-right-radius"],
  ee: ["border-bottom-right-radius"],
  es: ["border-bottom-left-radius"],
};

const MAX_WIDTHS: Record<string, string> = {
  xs: "20rem",
  sm: "24rem",
  md: "28rem",
  lg: "32rem",
  xl: "36rem",
  "2xl": "42rem",
  "3xl": "48rem",
  "4xl": "56rem",
  "5xl": "64rem",
  "6xl": "72rem",
  "7xl": "80rem",
  full: "100%",
  min: "min-content",
  max: "max-content",
  fit: "fit-content",
  none: "none",
  prose: "65ch",
};

const SPACING_PROPERTIES: Record<string, string[]> = {
  p: ["padding"],
  px: ["padding-left", "padding-right"],
  py: ["padding-top", "padding-bottom"],
  pt: ["padding-top"],
  pr: ["padding-right"],
  pb: ["padding-bottom"],
  pl: ["padding-left"],
  m: ["margin"],
  mx: ["margin-left", "margin-right"],
  my: ["margin-top", "margin-bottom"],
  mt: ["margin-top"],
  mr: ["margin-right"],
  mb: ["margin-bottom"],
  ml: ["margin-left"],
  gap: ["gap"],
  "gap-x": ["column-gap"],
  "gap-y": ["row-gap"],
  top: ["top"],
  right: ["right"],
  bottom: ["bottom"],
  left: ["left"],
  inset: ["inset"],
  "inset-x": ["left", "right"],
  "inset-y": ["top", "bottom"],
  w: ["width"],
  h: ["height"],
  "min-w": ["min-width"],
  "max-w": ["max-width"],
  "min-h": ["min-height"],
  "max-h": ["max-height"],
  size: ["width", "height"],
  basis: ["flex-basis"],
};

const OBJECT_POSITIONS: Record<string, string> = {
  center: "center",
  top: "top",
  "top-right": "right top",
  right: "right",
  "bottom-right": "right bottom",
  bottom: "bottom",
  "bottom-left": "left bottom",
  left: "left",
  "top-left": "left top",
};

const BREAKPOINTS: Record<string, number> = {
  sm: 640,
  md: 768,
  lg: 1024,
  xl: 1280,
  "2xl": 1536,
};

const PSEUDO_CLASSES: Record<string, string> = {
  hover: ":hover",
  focus: ":focus",
  "focus-visible": ":focus-visible",
  "focus-within": ":focus-within",
  active: ":active",
  disabled: ":disabled",
  enabled: ":enabled",
  checked: ":checked",
  indeterminate: ":indeterminate",
  required: ":required",
  valid: ":valid",
  invalid: ":invalid",
  first: ":first-child",
  last: ":last-child",
  only: ":only-child",
  odd: ":nth-child(odd)",
  even: ":nth-child(even)",
  empty: ":empty",
  visited: ":visited",
  target: ":target",
  open: ":open",
};

const SHADOWS: Record<string, string> = {
  sm: "0 1px 2px 0 rgb(0 0 0 / 0.05)",
  DEFAULT: "0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1)",
  md: "0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)",
  lg: "0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)",
  xl: "0 20px 25px -5px rgb(0 0 0 / 0.1), 0 8px 10px -6px rgb(0 0 0 / 0.1)",
  "2xl": "0 25px 50px -12px rgb(0 0 0 / 0.25)",
  inner: "inset 0 2px 4px 0 rgb(0 0 0 / 0.05)",
  none: "none",
};

function hasOwn<T>(record: Record<string, T>, key: string): boolean {
  return Object.hasOwn(record, key);
}

function decl(prop: string, value: string): Decl {
  return { prop, value };
}

function trimNumber(value: number): string {
  if (!Number.isFinite(value)) return "0";
  return String(Math.round(value * 100000) / 100000);
}

function lengthFromRem(rem: number, unit: CssUnit): string {
  if (rem === 0) return "0";
  if (unit === "px") return `${trimNumber(rem * 16)}px`;
  return `${trimNumber(rem)}rem`;
}

function convertRemString(value: string, unit: CssUnit): string {
  if (unit === "rem") return value;
  const match = /^(-?\d+(?:\.\d+)?)rem$/.exec(value);
  if (!match || !match[1]) return value;
  return lengthFromRem(Number(match[1]), unit);
}

function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const value = hex.trim();
  if (/^#[0-9a-f]{6}$/i.test(value)) {
    return {
      r: Number.parseInt(value.slice(1, 3), 16),
      g: Number.parseInt(value.slice(3, 5), 16),
      b: Number.parseInt(value.slice(5, 7), 16),
    };
  }
  if (/^#[0-9a-f]{3}$/i.test(value)) {
    const r = value.charAt(1);
    const g = value.charAt(2);
    const b = value.charAt(3);
    return {
      r: Number.parseInt(`${r}${r}`, 16),
      g: Number.parseInt(`${g}${g}`, 16),
      b: Number.parseInt(`${b}${b}`, 16),
    };
  }
  return null;
}

function resolveColorName(name: string): string | null {
  if (hasOwn(SPECIAL_COLORS, name)) return SPECIAL_COLORS[name] ?? null;
  if (hasOwn(PALETTE, name)) return PALETTE[name] ?? null;
  return null;
}

function resolveColorValue(raw: string): string | null {
  const slash = raw.lastIndexOf("/");
  if (slash > 0) {
    const opacityText = raw.slice(slash + 1);
    const baseName = raw.slice(0, slash);
    if (/^\d{1,3}$/.test(opacityText) && resolveColorName(baseName)) {
      const color = resolveColorName(baseName);
      if (!color) return null;
      const opacity = Number(opacityText) / 100;
      if (color.startsWith("#")) {
        const rgb = hexToRgb(color);
        if (rgb) {
          return `rgb(${rgb.r} ${rgb.g} ${rgb.b} / ${trimNumber(Math.min(1, Math.max(0, opacity)))})`;
        }
      }
      return color;
    }
  }
  return resolveColorName(raw);
}

function spacingValue(raw: string, unit: CssUnit): string | null {
  if (raw === "px") return "1px";
  if (raw === "0") return "0";
  if (/^\d+(?:\.\d+)?$/.test(raw)) return lengthFromRem(Number(raw) * 0.25, unit);
  return null;
}

function fractionPercent(raw: string): string | null {
  const match = /^(\d+)\/(\d+)$/.exec(raw);
  if (!match || !match[1] || !match[2]) return null;
  const numerator = Number(match[1]);
  const denominator = Number(match[2]);
  if (denominator === 0) return null;
  return `${trimNumber((numerator / denominator) * 100)}%`;
}

function sizeValue(
  raw: string,
  unit: CssUnit,
  axis: "width" | "height",
  allowAuto: boolean,
): string | null {
  if (raw === "auto") return allowAuto ? "auto" : null;
  if (raw === "full") return "100%";
  if (raw === "screen") return axis === "width" ? "100vw" : "100vh";
  if (raw === "svw" || raw === "lvw" || raw === "dvw") {
    return axis === "width" ? `100${raw}` : null;
  }
  if (raw === "svh" || raw === "lvh" || raw === "dvh") {
    return axis === "height" ? `100${raw}` : null;
  }
  if (raw === "min") return "min-content";
  if (raw === "max") return "max-content";
  if (raw === "fit") return "fit-content";
  const fraction = fractionPercent(raw);
  if (fraction) return fraction;
  return spacingValue(raw, unit);
}

function singleTarget(prop: string, value: string): Outcome {
  return { ok: true, decls: [decl(prop, value)] };
}

function multiTarget(props: string[], value: string): Outcome {
  return { ok: true, decls: props.map((prop) => decl(prop, value)) };
}

function unsupported(reason: string): Outcome {
  return { ok: false, reason };
}

const STATIC_UTILITIES: Record<string, Decl[]> = {};

function addStatic(names: string[], entries: Decl[]): void {
  for (const name of names) STATIC_UTILITIES[name] = entries;
}

addStatic(["block"], [decl("display", "block")]);
addStatic(["inline-block"], [decl("display", "inline-block")]);
addStatic(["inline"], [decl("display", "inline")]);
addStatic(["flex"], [decl("display", "flex")]);
addStatic(["inline-flex"], [decl("display", "inline-flex")]);
addStatic(["grid"], [decl("display", "grid")]);
addStatic(["inline-grid"], [decl("display", "inline-grid")]);
addStatic(["contents"], [decl("display", "contents")]);
addStatic(["table"], [decl("display", "table")]);
addStatic(["inline-table"], [decl("display", "inline-table")]);
addStatic(["table-row"], [decl("display", "table-row")]);
addStatic(["table-cell"], [decl("display", "table-cell")]);
addStatic(["flow-root"], [decl("display", "flow-root")]);
addStatic(["list-item"], [decl("display", "list-item")]);
addStatic(["hidden"], [decl("display", "none")]);

addStatic(["static"], [decl("position", "static")]);
addStatic(["relative"], [decl("position", "relative")]);
addStatic(["absolute"], [decl("position", "absolute")]);
addStatic(["fixed"], [decl("position", "fixed")]);
addStatic(["sticky"], [decl("position", "sticky")]);

addStatic(["visible"], [decl("visibility", "visible")]);
addStatic(["invisible"], [decl("visibility", "hidden")]);
addStatic(["collapse"], [decl("visibility", "collapse")]);

addStatic(["flex-row"], [decl("flex-direction", "row")]);
addStatic(["flex-row-reverse"], [decl("flex-direction", "row-reverse")]);
addStatic(["flex-col"], [decl("flex-direction", "column")]);
addStatic(["flex-col-reverse"], [decl("flex-direction", "column-reverse")]);
addStatic(["flex-wrap"], [decl("flex-wrap", "wrap")]);
addStatic(["flex-wrap-reverse"], [decl("flex-wrap", "wrap-reverse")]);
addStatic(["flex-nowrap"], [decl("flex-wrap", "nowrap")]);
addStatic(["flex-1"], [decl("flex", "1 1 0%")]);
addStatic(["flex-auto"], [decl("flex", "1 1 auto")]);
addStatic(["flex-initial"], [decl("flex", "0 1 auto")]);
addStatic(["flex-none"], [decl("flex", "none")]);
addStatic(["grow"], [decl("flex-grow", "1")]);
addStatic(["grow-0"], [decl("flex-grow", "0")]);
addStatic(["shrink"], [decl("flex-shrink", "1")]);
addStatic(["shrink-0"], [decl("flex-shrink", "0")]);

addStatic(["justify-normal"], [decl("justify-content", "normal")]);
addStatic(["justify-start"], [decl("justify-content", "flex-start")]);
addStatic(["justify-end"], [decl("justify-content", "flex-end")]);
addStatic(["justify-center"], [decl("justify-content", "center")]);
addStatic(["justify-between"], [decl("justify-content", "space-between")]);
addStatic(["justify-around"], [decl("justify-content", "space-around")]);
addStatic(["justify-evenly"], [decl("justify-content", "space-evenly")]);
addStatic(["justify-stretch"], [decl("justify-content", "stretch")]);

addStatic(["items-start"], [decl("align-items", "flex-start")]);
addStatic(["items-end"], [decl("align-items", "flex-end")]);
addStatic(["items-center"], [decl("align-items", "center")]);
addStatic(["items-baseline"], [decl("align-items", "baseline")]);
addStatic(["items-stretch"], [decl("align-items", "stretch")]);

addStatic(["self-auto"], [decl("align-self", "auto")]);
addStatic(["self-start"], [decl("align-self", "flex-start")]);
addStatic(["self-end"], [decl("align-self", "flex-end")]);
addStatic(["self-center"], [decl("align-self", "center")]);
addStatic(["self-stretch"], [decl("align-self", "stretch")]);
addStatic(["self-baseline"], [decl("align-self", "baseline")]);

const CONTENT_VALUES: Record<string, string> = {
  normal: "normal",
  center: "center",
  start: "flex-start",
  end: "flex-end",
  between: "space-between",
  around: "space-around",
  evenly: "space-evenly",
  baseline: "baseline",
  stretch: "stretch",
};
for (const [key, value] of Object.entries(CONTENT_VALUES)) {
  addStatic([`content-${key}`], [decl("align-content", value)]);
}
const PLACE_VALUES: Record<string, string> = {
  center: "center",
  start: "start",
  end: "end",
  between: "space-between",
  around: "space-around",
  evenly: "space-evenly",
  baseline: "baseline",
  stretch: "stretch",
};
for (const [key, value] of Object.entries(PLACE_VALUES)) {
  addStatic([`place-content-${key}`], [decl("place-content", value)]);
}
for (const [key, value] of Object.entries(PLACE_VALUES)) {
  addStatic([`place-items-${key}`], [decl("place-items", value)]);
}
for (const [key, value] of Object.entries({
  auto: "auto",
  start: "start",
  end: "end",
  center: "center",
  stretch: "stretch",
})) {
  addStatic([`place-self-${key}`], [decl("place-self", value)]);
}

addStatic(["italic"], [decl("font-style", "italic")]);
addStatic(["not-italic"], [decl("font-style", "normal")]);
addStatic(["uppercase"], [decl("text-transform", "uppercase")]);
addStatic(["lowercase"], [decl("text-transform", "lowercase")]);
addStatic(["capitalize"], [decl("text-transform", "capitalize")]);
addStatic(["normal-case"], [decl("text-transform", "none")]);
addStatic(["underline"], [decl("text-decoration-line", "underline")]);
addStatic(["overline"], [decl("text-decoration-line", "overline")]);
addStatic(["line-through"], [decl("text-decoration-line", "line-through")]);
addStatic(["no-underline"], [decl("text-decoration-line", "none")]);
addStatic(
  ["truncate"],
  [decl("overflow", "hidden"), decl("text-overflow", "ellipsis"), decl("white-space", "nowrap")],
);
addStatic(["text-ellipsis"], [decl("text-overflow", "ellipsis")]);
addStatic(["text-clip"], [decl("text-overflow", "clip")]);
addStatic(["text-left"], [decl("text-align", "left")]);
addStatic(["text-center"], [decl("text-align", "center")]);
addStatic(["text-right"], [decl("text-align", "right")]);
addStatic(["text-justify"], [decl("text-align", "justify")]);
addStatic(["text-start"], [decl("text-align", "start")]);
addStatic(["text-end"], [decl("text-align", "end")]);
addStatic(["whitespace-normal"], [decl("white-space", "normal")]);
addStatic(["whitespace-nowrap"], [decl("white-space", "nowrap")]);
addStatic(["whitespace-pre"], [decl("white-space", "pre")]);
addStatic(["whitespace-pre-line"], [decl("white-space", "pre-line")]);
addStatic(["whitespace-pre-wrap"], [decl("white-space", "pre-wrap")]);
addStatic(["whitespace-break-spaces"], [decl("white-space", "break-spaces")]);
addStatic(["break-normal"], [decl("overflow-wrap", "normal"), decl("word-break", "normal")]);
addStatic(["break-words"], [decl("overflow-wrap", "break-word")]);
addStatic(["break-all"], [decl("word-break", "break-all")]);
addStatic(["break-keep"], [decl("word-break", "keep-all")]);
addStatic(["list-none"], [decl("list-style-type", "none")]);
addStatic(["list-disc"], [decl("list-style-type", "disc")]);
addStatic(["list-decimal"], [decl("list-style-type", "decimal")]);
addStatic(["list-inside"], [decl("list-style-position", "inside")]);
addStatic(["list-outside"], [decl("list-style-position", "outside")]);
addStatic(
  ["sr-only"],
  [
    decl("position", "absolute"),
    decl("width", "1px"),
    decl("height", "1px"),
    decl("padding", "0"),
    decl("margin", "-1px"),
    decl("overflow", "hidden"),
    decl("clip", "rect(0, 0, 0, 0)"),
    decl("white-space", "nowrap"),
    decl("border-width", "0"),
  ],
);
addStatic(
  ["not-sr-only"],
  [
    decl("position", "static"),
    decl("width", "auto"),
    decl("height", "auto"),
    decl("padding", "0"),
    decl("margin", "0"),
    decl("overflow", "visible"),
    decl("clip", "auto"),
    decl("white-space", "normal"),
  ],
);

const VERTICAL_ALIGN: Record<string, string> = {
  baseline: "baseline",
  top: "top",
  middle: "middle",
  bottom: "bottom",
  "text-top": "text-top",
  "text-bottom": "text-bottom",
  sub: "sub",
  super: "super",
};
for (const [key, value] of Object.entries(VERTICAL_ALIGN)) {
  addStatic([`align-${key}`], [decl("vertical-align", value)]);
}

for (const value of ["auto", "hidden", "clip", "visible", "scroll"]) {
  addStatic([`overflow-${value}`], [decl("overflow", value)]);
  addStatic([`overflow-x-${value}`], [decl("overflow-x", value)]);
  addStatic([`overflow-y-${value}`], [decl("overflow-y", value)]);
}

addStatic(["pointer-events-none"], [decl("pointer-events", "none")]);
addStatic(["pointer-events-auto"], [decl("pointer-events", "auto")]);
addStatic(["select-none"], [decl("user-select", "none")]);
addStatic(["select-text"], [decl("user-select", "text")]);
addStatic(["select-all"], [decl("user-select", "all")]);
addStatic(["select-auto"], [decl("user-select", "auto")]);

for (const cursor of [
  "pointer",
  "default",
  "not-allowed",
  "wait",
  "text",
  "move",
  "help",
  "progress",
  "crosshair",
  "grab",
  "grabbing",
  "zoom-in",
  "zoom-out",
  "row-resize",
  "col-resize",
]) {
  addStatic([`cursor-${cursor}`], [decl("cursor", cursor)]);
}

addStatic(["object-contain"], [decl("object-fit", "contain")]);
addStatic(["object-cover"], [decl("object-fit", "cover")]);
addStatic(["object-fill"], [decl("object-fit", "fill")]);
addStatic(["object-none"], [decl("object-fit", "none")]);
addStatic(["object-scale-down"], [decl("object-fit", "scale-down")]);
for (const [key, value] of Object.entries(OBJECT_POSITIONS)) {
  addStatic([`object-${key}`], [decl("object-position", value)]);
}

addStatic(["bg-fixed"], [decl("background-attachment", "fixed")]);
addStatic(["bg-local"], [decl("background-attachment", "local")]);
addStatic(["bg-scroll"], [decl("background-attachment", "scroll")]);
addStatic(["bg-cover"], [decl("background-size", "cover")]);
addStatic(["bg-contain"], [decl("background-size", "contain")]);
addStatic(["bg-auto"], [decl("background-size", "auto")]);
addStatic(["bg-no-repeat"], [decl("background-repeat", "no-repeat")]);
addStatic(["bg-repeat"], [decl("background-repeat", "repeat")]);
addStatic(["bg-repeat-x"], [decl("background-repeat", "repeat-x")]);
addStatic(["bg-repeat-y"], [decl("background-repeat", "repeat-y")]);
for (const [key, value] of Object.entries(OBJECT_POSITIONS)) {
  addStatic([`bg-${key}`], [decl("background-position", value)]);
}

addStatic(["border-collapse"], [decl("border-collapse", "collapse")]);
addStatic(["border-separate"], [decl("border-collapse", "separate")]);
addStatic(["border-solid"], [decl("border-style", "solid")]);
addStatic(["border-dashed"], [decl("border-style", "dashed")]);
addStatic(["border-dotted"], [decl("border-style", "dotted")]);
addStatic(["border-double"], [decl("border-style", "double")]);
addStatic(["border-hidden"], [decl("border-style", "hidden")]);
addStatic(["border-none"], [decl("border-style", "none")]);
addStatic(["table-auto"], [decl("table-layout", "auto")]);
addStatic(["table-fixed"], [decl("table-layout", "fixed")]);

addStatic(
  ["transition"],
  [
    decl(
      "transition-property",
      "color, background-color, border-color, text-decoration-color, fill, stroke, opacity, box-shadow, transform, translate, scale, rotate",
    ),
    decl("transition-timing-function", "cubic-bezier(0.4, 0, 0.2, 1)"),
    decl("transition-duration", "150ms"),
  ],
);
addStatic(["transition-none"], [decl("transition-property", "none")]);
addStatic(
  ["transition-all"],
  [
    decl("transition-property", "all"),
    decl("transition-timing-function", "cubic-bezier(0.4, 0, 0.2, 1)"),
    decl("transition-duration", "150ms"),
  ],
);
addStatic(
  ["transition-colors"],
  [
    decl(
      "transition-property",
      "color, background-color, border-color, text-decoration-color, fill, stroke",
    ),
    decl("transition-timing-function", "cubic-bezier(0.4, 0, 0.2, 1)"),
    decl("transition-duration", "150ms"),
  ],
);
addStatic(
  ["transition-opacity"],
  [
    decl("transition-property", "opacity"),
    decl("transition-timing-function", "cubic-bezier(0.4, 0, 0.2, 1)"),
    decl("transition-duration", "150ms"),
  ],
);
addStatic(
  ["transition-shadow"],
  [
    decl("transition-property", "box-shadow"),
    decl("transition-timing-function", "cubic-bezier(0.4, 0, 0.2, 1)"),
    decl("transition-duration", "150ms"),
  ],
);
addStatic(
  ["transition-transform"],
  [
    decl("transition-property", "transform, translate, scale, rotate"),
    decl("transition-timing-function", "cubic-bezier(0.4, 0, 0.2, 1)"),
    decl("transition-duration", "150ms"),
  ],
);
addStatic(["ease-linear"], [decl("transition-timing-function", "linear")]);
addStatic(["ease-in"], [decl("transition-timing-function", "cubic-bezier(0.4, 0, 1, 1)")]);
addStatic(["ease-out"], [decl("transition-timing-function", "cubic-bezier(0, 0, 0.2, 1)")]);
addStatic(["ease-in-out"], [decl("transition-timing-function", "cubic-bezier(0.4, 0, 0.2, 1)")]);
addStatic(["transform-none"], [decl("transform", "none")]);

addStatic(["shadow"], [decl("box-shadow", SHADOWS.DEFAULT ?? "none")]);
addStatic(["shadow-sm"], [decl("box-shadow", SHADOWS.sm ?? "none")]);
addStatic(["shadow-md"], [decl("box-shadow", SHADOWS.md ?? "none")]);
addStatic(["shadow-lg"], [decl("box-shadow", SHADOWS.lg ?? "none")]);
addStatic(["shadow-xl"], [decl("box-shadow", SHADOWS.xl ?? "none")]);
addStatic(["shadow-2xl"], [decl("box-shadow", SHADOWS["2xl"] ?? "none")]);
addStatic(["shadow-inner"], [decl("box-shadow", SHADOWS.inner ?? "none")]);
addStatic(["shadow-none"], [decl("box-shadow", "none")]);

addStatic(
  ["outline-none"],
  [decl("outline", "2px solid transparent"), decl("outline-offset", "2px")],
);
addStatic(["outline"], [decl("outline-style", "solid")]);

addStatic(["aspect-auto"], [decl("aspect-ratio", "auto")]);
addStatic(["aspect-square"], [decl("aspect-ratio", "1 / 1")]);
addStatic(["aspect-video"], [decl("aspect-ratio", "16 / 9")]);

addStatic(["grid-flow-row"], [decl("grid-auto-flow", "row")]);
addStatic(["grid-flow-col"], [decl("grid-auto-flow", "column")]);
addStatic(["grid-flow-dense"], [decl("grid-auto-flow", "dense")]);
addStatic(["grid-flow-row-dense"], [decl("grid-auto-flow", "row dense")]);
addStatic(["grid-flow-col-dense"], [decl("grid-auto-flow", "column dense")]);

addStatic(["resize-none"], [decl("resize", "none")]);
addStatic(["resize-y"], [decl("resize", "vertical")]);
addStatic(["resize-x"], [decl("resize", "horizontal")]);
addStatic(["resize"], [decl("resize", "both")]);

function looksLikeColor(value: string): boolean {
  return (
    /^#[0-9a-f]{3,8}$/i.test(value) ||
    /^(?:rgb|rgba|hsl|hsla|oklch|oklab|lab|lch|color|color-mix|var)\(/i.test(value) ||
    value === "transparent" ||
    value === "currentColor" ||
    value === "white" ||
    value === "black"
  );
}

function decodeArbitrary(raw: string): string {
  let out = "";
  for (let i = 0; i < raw.length; i++) {
    const ch = raw.charAt(i);
    if (ch === "\\" && raw.charAt(i + 1) === "_") {
      out += "_";
      i++;
    } else if (ch === "_") {
      out += " ";
    } else {
      out += ch;
    }
  }
  return out.trim();
}

function resolveArbitrary(prefix: string, rawValue: string): Outcome {
  let value = decodeArbitrary(rawValue);
  let forcedType: "length" | "color" | null = null;

  if (value.startsWith("length:")) {
    forcedType = "length";
    value = value.slice(7);
  } else if (value.startsWith("color:")) {
    forcedType = "color";
    value = value.slice(6);
  }
  if (!value) return unsupported(`Empty arbitrary value in \`${prefix}-[]\`.`);

  if (prefix === "translate-x" || prefix === "translate-y") {
    const axis = prefix === "translate-x" ? "x" : "y";
    return {
      ok: true,
      decls: [
        decl(`--tw-translate-${axis}`, value),
        decl("translate", "var(--tw-translate-x, 0) var(--tw-translate-y, 0)"),
      ],
    };
  }
  if (prefix === "scale" || prefix === "scale-x" || prefix === "scale-y") {
    if (prefix === "scale") {
      return {
        ok: true,
        decls: [
          decl("--tw-scale-x", value),
          decl("--tw-scale-y", value),
          decl("scale", "var(--tw-scale-x, 1) var(--tw-scale-y, 1)"),
        ],
      };
    }
    const axis = prefix === "scale-x" ? "x" : "y";
    return {
      ok: true,
      decls: [
        decl(`--tw-scale-${axis}`, value),
        decl("scale", "var(--tw-scale-x, 1) var(--tw-scale-y, 1)"),
      ],
    };
  }
  if (prefix === "rotate") {
    const rotation = /^-?\d+(?:\.\d+)?$/.test(value) ? `${value}deg` : value;
    return singleTarget("rotate", rotation);
  }
  if (prefix === "opacity") return singleTarget("opacity", value);
  if (prefix === "z") return singleTarget("z-index", value);
  if (prefix === "flex") return singleTarget("flex", value);
  if (prefix === "grow") return singleTarget("flex-grow", value);
  if (prefix === "shrink") return singleTarget("flex-shrink", value);
  if (prefix === "order") return singleTarget("order", value);
  if (prefix === "duration" || prefix === "delay") {
    const ms = /^\d+(?:\.\d+)?$/.test(value) ? `${value}ms` : value;
    return singleTarget(prefix === "duration" ? "transition-duration" : "transition-delay", ms);
  }
  if (prefix === "leading") return singleTarget("line-height", value);
  if (prefix === "tracking") return singleTarget("letter-spacing", value);
  if (prefix === "rounded" || prefix.startsWith("rounded-")) {
    const corner = prefix.slice("rounded".length + 1);
    const props = CORNER_PROPS[corner];
    if (props) return multiTarget(props, value);
    return unsupported(`Unsupported rounded corner \`${prefix}\`.`);
  }
  if (prefix === "shadow") return singleTarget("box-shadow", value);
  if (prefix === "aspect") return singleTarget("aspect-ratio", value);
  if (prefix === "grid-cols") return singleTarget("grid-template-columns", value);
  if (prefix === "grid-rows") return singleTarget("grid-template-rows", value);
  if (prefix === "col-span") return singleTarget("grid-column", `span ${value} / span ${value}`);
  if (prefix === "row-span") return singleTarget("grid-row", `span ${value} / span ${value}`);
  if (prefix === "content") {
    return {
      ok: true,
      decls: [decl("--tw-content", value), decl("content", "var(--tw-content)")],
    };
  }
  if (prefix === "bg") {
    if (/^(?:url|linear-gradient|radial-gradient|conic-gradient|image-set)\(/i.test(value)) {
      return singleTarget("background-image", value);
    }
    return singleTarget("background-color", value);
  }
  if (prefix === "text") {
    const isColor = forcedType === "color" || (forcedType === null && looksLikeColor(value));
    return singleTarget(isColor ? "color" : "font-size", value);
  }
  if (prefix === "border") {
    const isColor = forcedType === "color" || (forcedType === null && looksLikeColor(value));
    return singleTarget(isColor ? "border-color" : "border-width", value);
  }
  if (prefix === "divide") return singleTarget("border-color", value);
  if (prefix === "fill") return singleTarget("fill", value);
  if (prefix === "stroke") return singleTarget("stroke", value);
  if (prefix === "font") {
    const isWeight = forcedType === null && /^\d{3}$/.test(value);
    return singleTarget(isWeight ? "font-weight" : "font-family", value);
  }
  const spacingProps = SPACING_PROPERTIES[prefix];
  if (spacingProps) {
    const converted = forcedType === "length" ? value : value;
    return multiTarget(spacingProps, converted);
  }
  if (prefix === "basis") return singleTarget("flex-basis", value);
  if (prefix === "outline") return singleTarget("outline-color", value);
  return unsupported(`No mapping is defined for arbitrary utility \`${prefix}-[${rawValue}]\`.`);
}

function resolveUtility(utility: string, unit: CssUnit): Outcome {
  if (hasOwn(STATIC_UTILITIES, utility)) {
    const found = STATIC_UTILITIES[utility];
    if (found) return { ok: true, decls: found };
  }

  if (utility.startsWith("[") && utility.endsWith("]")) {
    const inner = decodeArbitrary(utility.slice(1, -1));
    const colon = inner.indexOf(":");
    if (colon > 0) {
      const prop = inner.slice(0, colon).trim();
      const value = inner.slice(colon + 1).trim();
      if (/^[a-zA-Z-]+$/.test(prop) && value) return singleTarget(prop, value);
    }
    return unsupported("Arbitrary properties need the form [property:value].");
  }

  const bracket = utility.indexOf("-[");
  if (bracket > 0 && utility.endsWith("]")) {
    return resolveArbitrary(utility.slice(0, bracket), utility.slice(bracket + 2, -1));
  }

  const spacingMatch = /^(p|px|py|pt|pr|pb|pl|m|mx|my|mt|mr|mb|ml)-(.+)$/.exec(utility);
  if (spacingMatch && spacingMatch[1] && spacingMatch[2]) {
    const prefix = spacingMatch[1];
    const raw = spacingMatch[2];
    const props = SPACING_PROPERTIES[prefix];
    if (!props) return unsupported(`Unknown spacing utility \`${utility}\`.`);
    if (raw === "auto") {
      if (prefix.startsWith("m")) return multiTarget(props, "auto");
      return unsupported(`\`auto\` is not valid for ${utility}.`);
    }
    const value = spacingValue(raw, unit);
    if (value) return multiTarget(props, value);
    return unsupported(`Unknown spacing value in \`${utility}\`.`);
  }

  const gapMatch = /^gap(?:-(x|y))?-(.+)$/.exec(utility);
  if (gapMatch && gapMatch[2]) {
    const axis = gapMatch[1];
    const value = spacingValue(gapMatch[2], unit);
    if (!value) return unsupported(`Unknown gap value in \`${utility}\`.`);
    return singleTarget(axis === "x" ? "column-gap" : axis === "y" ? "row-gap" : "gap", value);
  }

  if (/^space-(x|y)-/.test(utility)) {
    return unsupported(
      "space-x/space-y needs sibling selectors; replace it with gap on a flex or grid container.",
    );
  }
  if (/^divide-/.test(utility)) {
    return unsupported("divide-* needs a child combinator rule; write `> * + *` by hand.");
  }
  if (/^ring(-|$)/.test(utility)) {
    return unsupported(
      "ring-* uses --tw-ring custom properties; use box-shadow or outline instead.",
    );
  }
  if (/^animate-/.test(utility)) {
    return unsupported("animate-* needs @keyframes that Tailwind ships in its theme.");
  }
  if (/^backdrop-/.test(utility)) {
    return unsupported("backdrop-* needs a filter pipeline; write backdrop-filter by hand.");
  }

  const roundedMatch =
    /^rounded(?:-(t|r|b|l|s|e|tl|tr|br|bl|ss|se|ee|es))?(?:-(none|sm|md|lg|xl|2xl|3xl|full))?$/.exec(
      utility,
    );
  if (roundedMatch) {
    const corner = roundedMatch[1] ?? "";
    const size = roundedMatch[2] ?? "DEFAULT";
    const props = CORNER_PROPS[corner];
    const rem = RADII[size];
    if (!props || rem === undefined) return unsupported(`Unknown radius in \`${utility}\`.`);
    const value = size === "full" ? "9999px" : convertRemString(rem, unit);
    return multiTarget(props, value);
  }

  if (utility === "border") return singleTarget("border-width", "1px");
  const borderWidthMatch = /^border-(0|2|4|8)$/.exec(utility);
  if (borderWidthMatch && borderWidthMatch[1]) {
    const width = borderWidthMatch[1];
    return singleTarget("border-width", width === "0" ? "0" : `${width}px`);
  }
  const borderSideMatch = /^border-(x|y|t|r|b|l)(?:-(0|2|4|8))?$/.exec(utility);
  if (borderSideMatch && borderSideMatch[1]) {
    const side = borderSideMatch[1];
    const widthRaw = borderSideMatch[2] ?? "1";
    const width = widthRaw === "0" ? "0" : `${widthRaw}px`;
    const sideMap: Record<string, string[]> = {
      x: ["border-left-width", "border-right-width"],
      y: ["border-top-width", "border-bottom-width"],
      t: ["border-top-width"],
      r: ["border-right-width"],
      b: ["border-bottom-width"],
      l: ["border-left-width"],
    };
    const props = sideMap[side];
    if (props) return multiTarget(props, width);
  }
  if (utility.startsWith("border-")) {
    const color = resolveColorValue(utility.slice(7));
    if (color) return singleTarget("border-color", color);
    return unsupported(`Unknown border utility \`${utility}\`.`);
  }

  if (utility.startsWith("bg-")) {
    const rest = utility.slice(3);
    if (/^(?:gradient|linear|radial|conic|clip-|origin-|blend-)/.test(rest)) {
      return unsupported(
        "Gradient and background-clip utilities need custom properties or multiple stops; write them by hand.",
      );
    }
    const color = resolveColorValue(rest);
    if (color) return singleTarget("background-color", color);
    return unsupported(`Unknown background utility \`${utility}\`.`);
  }

  if (utility.startsWith("text-")) {
    const rest = utility.slice(5);
    const size = FONT_SIZES[rest];
    if (size) {
      return {
        ok: true,
        decls: [
          decl("font-size", lengthFromRem(size[0], unit)),
          decl("line-height", lengthFromRem(size[1], unit)),
        ],
      };
    }
    const color = resolveColorValue(rest);
    if (color) return singleTarget("color", color);
    return unsupported(`Unknown text utility \`${utility}\`.`);
  }

  if (utility.startsWith("font-")) {
    const rest = utility.slice(5);
    const weight = FONT_WEIGHTS[rest];
    if (weight) return singleTarget("font-weight", weight);
    const family = FONT_FAMILIES[rest];
    if (family) return singleTarget("font-family", family);
    return unsupported(`Unknown font utility \`${utility}\`.`);
  }

  if (utility.startsWith("tracking-")) {
    const value = TRACKING[utility.slice(9)];
    if (value) return singleTarget("letter-spacing", value);
    return unsupported(`Unknown tracking value in \`${utility}\`.`);
  }

  if (utility.startsWith("leading-")) {
    const rest = utility.slice(8);
    const named = LEADING_NAMED[rest];
    if (named) return singleTarget("line-height", named);
    const value = spacingValue(rest, unit);
    if (value) return singleTarget("line-height", value);
    return unsupported(`Unknown leading value in \`${utility}\`.`);
  }

  if (utility === "size-full") return multiTarget(["width", "height"], "100%");

  const sizeMatch = /^(w|h|min-w|max-w|min-h|max-h|size)-(.+)$/.exec(utility);
  if (sizeMatch && sizeMatch[1] && sizeMatch[2]) {
    const prefix = sizeMatch[1];
    const raw = sizeMatch[2];
    if (prefix === "max-w") {
      const named = MAX_WIDTHS[raw];
      if (named) return singleTarget("max-width", convertRemString(named, unit));
    }
    if (prefix === "min-w" && (raw === "min" || raw === "max" || raw === "fit")) {
      return singleTarget("min-width", `${raw}-content`);
    }
    if (prefix === "min-h" && (raw === "min" || raw === "max" || raw === "fit")) {
      return singleTarget("min-height", `${raw}-content`);
    }
    if (prefix === "max-h" && (raw === "min" || raw === "max" || raw === "fit")) {
      return singleTarget("max-height", `${raw}-content`);
    }
    const axis = prefix.includes("h") ? "height" : "width";
    const value = sizeValue(raw, unit, axis, prefix === "w" || prefix === "h");
    if (value) {
      if (prefix === "w") return singleTarget("width", value);
      if (prefix === "h") return singleTarget("height", value);
      if (prefix === "min-w") return singleTarget("min-width", value);
      if (prefix === "max-w") return singleTarget("max-width", value);
      if (prefix === "min-h") return singleTarget("min-height", value);
      if (prefix === "max-h") return singleTarget("max-height", value);
      return multiTarget(["width", "height"], value);
    }
    return unsupported(`Unknown sizing value in \`${utility}\`.`);
  }

  const insetMatch = /^(inset|inset-x|inset-y|top|right|bottom|left)-(.+)$/.exec(utility);
  if (insetMatch && insetMatch[1] && insetMatch[2]) {
    const prefix = insetMatch[1];
    const raw = insetMatch[2];
    const props = SPACING_PROPERTIES[prefix];
    if (!props) return unsupported(`Unknown inset utility \`${utility}\`.`);
    if (raw === "auto") return multiTarget(props, "auto");
    if (raw === "full") return multiTarget(props, "100%");
    if (raw === "0") return multiTarget(props, "0");
    const fraction = fractionPercent(raw);
    if (fraction) return multiTarget(props, fraction);
    const value = spacingValue(raw, unit);
    if (value) return multiTarget(props, value);
    return unsupported(`Unknown inset value in \`${utility}\`.`);
  }

  const translateMatch = /^translate-(x|y)-(.+)$/.exec(utility);
  if (translateMatch && translateMatch[1] && translateMatch[2]) {
    const axis = translateMatch[1];
    const raw = translateMatch[2];
    let value: string | null = null;
    if (raw === "full") value = "100%";
    else if (raw === "px") value = "1px";
    else if (raw === "0") value = "0";
    else value = fractionPercent(raw) ?? spacingValue(raw, unit);
    if (!value) return unsupported(`Unknown translate value in \`${utility}\`.`);
    return {
      ok: true,
      decls: [
        decl(`--tw-translate-${axis}`, value),
        decl("translate", "var(--tw-translate-x, 0) var(--tw-translate-y, 0)"),
      ],
    };
  }

  const scaleMatch = /^scale-(x|y)-(.+)$/.exec(utility);
  if (scaleMatch && scaleMatch[1] && scaleMatch[2]) {
    const axis = scaleMatch[1];
    const value = scaleMatch[2];
    if (!/^\d+(?:\.\d+)?$/.test(value)) {
      return unsupported(`Unknown scale value in \`${utility}\`.`);
    }
    return {
      ok: true,
      decls: [
        decl(`--tw-scale-${axis}`, value),
        decl("scale", "var(--tw-scale-x, 1) var(--tw-scale-y, 1)"),
      ],
    };
  }
  if (utility.startsWith("scale-")) {
    const value = utility.slice(6);
    if (!/^\d+(?:\.\d+)?$/.test(value)) {
      return unsupported(`Unknown scale value in \`${utility}\`.`);
    }
    return {
      ok: true,
      decls: [
        decl("--tw-scale-x", value),
        decl("--tw-scale-y", value),
        decl("scale", "var(--tw-scale-x, 1) var(--tw-scale-y, 1)"),
      ],
    };
  }
  if (utility.startsWith("rotate-")) {
    const raw = utility.slice(7);
    if (/^-?\d+(?:\.\d+)?$/.test(raw)) return singleTarget("rotate", `${raw}deg`);
    return unsupported(`Unknown rotate value in \`${utility}\`.`);
  }

  const gridCols = /^grid-cols-(\d+)$/.exec(utility);
  if (gridCols && gridCols[1]) {
    return singleTarget("grid-template-columns", `repeat(${gridCols[1]}, minmax(0, 1fr))`);
  }
  const gridRows = /^grid-rows-(\d+)$/.exec(utility);
  if (gridRows && gridRows[1]) {
    return singleTarget("grid-template-rows", `repeat(${gridRows[1]}, minmax(0, 1fr))`);
  }
  const colSpan = /^col-span-(\d+|full)$/.exec(utility);
  if (colSpan && colSpan[1]) {
    if (colSpan[1] === "full") return singleTarget("grid-column", "1 / -1");
    return singleTarget("grid-column", `span ${colSpan[1]} / span ${colSpan[1]}`);
  }
  const rowSpan = /^row-span-(\d+|full)$/.exec(utility);
  if (rowSpan && rowSpan[1]) {
    if (rowSpan[1] === "full") return singleTarget("grid-row", "1 / -1");
    return singleTarget("grid-row", `span ${rowSpan[1]} / span ${rowSpan[1]}`);
  }

  if (hasOwn(SPACING_PROPERTIES, utility)) {
    return unsupported(`Unknown utility \`${utility}\`.`);
  }

  const orderMatch = /^order-(first|last|none|\d+)$/.exec(utility);
  if (orderMatch && orderMatch[1]) {
    const raw = orderMatch[1];
    if (raw === "first") return singleTarget("order", "-9999");
    if (raw === "last") return singleTarget("order", "9999");
    if (raw === "none") return singleTarget("order", "0");
    return singleTarget("order", raw);
  }

  const zMatch = /^z-(auto|\d+)$/.exec(utility);
  if (zMatch && zMatch[1]) return singleTarget("z-index", zMatch[1]);

  const opacityMatch = /^opacity-(\d{1,3})$/.exec(utility);
  if (opacityMatch && opacityMatch[1]) {
    const value = Number(opacityMatch[1]);
    if (value > 100) return unsupported(`Opacity must be between 0 and 100 in \`${utility}\`.`);
    return singleTarget("opacity", trimNumber(value / 100));
  }

  const durationMatch = /^(duration|delay)-(\d+)$/.exec(utility);
  if (durationMatch && durationMatch[1] && durationMatch[2]) {
    const prop = durationMatch[1] === "duration" ? "transition-duration" : "transition-delay";
    return singleTarget(prop, `${durationMatch[2]}ms`);
  }

  if (utility.startsWith("fill-")) {
    const color = resolveColorValue(utility.slice(5));
    if (color) return singleTarget("fill", color);
    return unsupported(`Unknown fill utility \`${utility}\`.`);
  }
  if (utility.startsWith("stroke-")) {
    const rest = utility.slice(7);
    if (/^\d+$/.test(rest)) return singleTarget("stroke-width", rest);
    const color = resolveColorValue(rest);
    if (color) return singleTarget("stroke", color);
    return unsupported(`Unknown stroke utility \`${utility}\`.`);
  }
  if (utility.startsWith("outline-")) {
    const rest = utility.slice(8);
    if (/^\d+$/.test(rest)) {
      const width = rest === "0" ? "2px" : `${rest}px`;
      return singleTarget("outline-width", width);
    }
    const color = resolveColorValue(rest);
    if (color) return singleTarget("outline-color", color);
    if (rest === "dashed" || rest === "dotted" || rest === "double") {
      return singleTarget("outline-style", rest);
    }
    return unsupported(`Unknown outline utility \`${utility}\`.`);
  }
  if (utility.startsWith("shadow-")) {
    return unsupported(
      `Shadow color or custom shadow \`${utility}\` is not mapped; use shadow, shadow-sm..2xl, or an arbitrary value.`,
    );
  }

  return unsupported(`Unsupported class \`${utility}\`. No mapping is defined.`);
}

function stripImportant(raw: string): { utility: string; important: boolean } {
  if (raw.startsWith("!") && raw.length > 1) return { utility: raw.slice(1), important: true };
  if (raw.endsWith("!") && raw.length > 1) return { utility: raw.slice(0, -1), important: true };
  return { utility: raw, important: false };
}

function negateValue(value: string): string {
  if (value === "0" || value.startsWith("0 ")) return value;
  if (/^\d/.test(value) || /^\.\d/.test(value)) return `-${value}`;
  return value;
}

function entryPropNegatable(props: string[]): boolean {
  return props.every(
    (prop) =>
      prop.startsWith("--") ||
      prop.includes("margin") ||
      prop.includes("padding") ||
      prop.includes("gap") ||
      prop === "top" ||
      prop === "right" ||
      prop === "bottom" ||
      prop === "left" ||
      prop === "inset" ||
      prop === "translate" ||
      prop === "rotate" ||
      prop === "flex-basis" ||
      prop === "text-indent" ||
      prop === "letter-spacing",
  );
}

function resolveWithModifiers(raw: string, unit: CssUnit): Outcome {
  const { utility, important } = stripImportant(raw);
  let base = utility;
  let negative = false;
  if (base.startsWith("-") && base.length > 1) {
    negative = true;
    base = base.slice(1);
  }
  const outcome = resolveUtility(base, unit);
  if (!outcome.ok) return outcome;
  const negatable = entryPropNegatable(outcome.decls.map((entry) => entry.prop));
  let declsOut = outcome.decls.map((entry) =>
    negative && negatable ? { prop: entry.prop, value: negateValue(entry.value) } : { ...entry },
  );
  if (important) {
    declsOut = declsOut.map((entry) => ({ prop: entry.prop, value: `${entry.value} !important` }));
  }
  return { ok: true, decls: declsOut };
}

function splitVariants(token: string): { variants: string[]; utility: string } {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < token.length; i++) {
    const ch = token.charAt(i);
    if (ch === "[" || ch === "(") depth++;
    else if ((ch === "]" || ch === ")") && depth > 0) depth--;
    else if (ch === ":" && depth === 0) {
      parts.push(token.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(token.slice(start));
  return { variants: parts.slice(0, -1), utility: parts[parts.length - 1] ?? "" };
}

interface VariantContext {
  media: string | null;
  prefix: string;
  suffix: string;
  dark: boolean;
}

function buildVariants(
  variants: string[],
): { ok: true; context: VariantContext } | { ok: false; reason: string } {
  let mediaWidth: number | null = null;
  let prefix = "";
  let suffix = "";
  let dark = false;

  for (const variant of variants) {
    if (variant === "") return { ok: false, reason: "Empty variant before `:`." };
    if (hasOwn(BREAKPOINTS, variant)) {
      const width = BREAKPOINTS[variant] ?? 0;
      mediaWidth = mediaWidth === null ? width : Math.max(mediaWidth, width);
      continue;
    }
    if (variant === "dark") {
      dark = true;
      continue;
    }
    if (hasOwn(PSEUDO_CLASSES, variant)) {
      suffix += PSEUDO_CLASSES[variant] ?? "";
      continue;
    }
    if (variant.startsWith("group-")) {
      const rest = variant.slice(6);
      if (rest === "focus-within") {
        prefix += ".group:focus-within ";
        continue;
      }
      const pseudo = PSEUDO_CLASSES[rest];
      if (pseudo) {
        prefix += `.group${pseudo} `;
        continue;
      }
      return { ok: false, reason: `Group variant \`${variant}:\` is not supported.` };
    }
    if (variant.startsWith("peer-")) {
      return {
        ok: false,
        reason: "peer-* variants need a sibling combinator; write `~` selectors by hand.",
      };
    }
    if (
      variant === "before" ||
      variant === "after" ||
      variant === "placeholder" ||
      variant === "file" ||
      variant === "marker" ||
      variant === "selection" ||
      variant === "first-line" ||
      variant === "first-letter"
    ) {
      return {
        ok: false,
        reason: `Variant \`${variant}:\` is a pseudo-element and needs extra declarations; write it by hand.`,
      };
    }
    return { ok: false, reason: `Variant \`${variant}:\` is not supported.` };
  }

  return {
    ok: true,
    context: {
      media: mediaWidth === null ? null : `(min-width: ${mediaWidth}px)`,
      prefix,
      suffix,
      dark,
    },
  };
}

interface CssBlock {
  media: string | null;
  selector: string;
  decls: Decl[];
}

interface ClassToken {
  value: string;
  offset: number;
}

class PositionIndex {
  private readonly starts: number[] = [0];

  constructor(source: string) {
    for (let i = 0; i < source.length; i++) {
      if (source.charAt(i) === "\n") this.starts.push(i + 1);
    }
  }

  lineCol(offset: number): { line: number; column: number } {
    let low = 0;
    let high = this.starts.length - 1;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      const start = this.starts[mid] ?? 0;
      if (start <= offset) low = mid;
      else high = mid - 1;
    }
    const lineStart = this.starts[low] ?? 0;
    return { line: low + 1, column: offset - lineStart + 1 };
  }
}

class HtmlParseError extends Error {
  offset: number;

  constructor(message: string, offset: number) {
    super(message);
    this.name = "HtmlParseError";
    this.offset = offset;
  }
}

interface ParsedElement {
  tag: string;
  component?: string;
  classes: ClassToken[];
  offset: number;
}

function tokenizeClasses(value: string, valueOffset: number): ClassToken[] {
  const tokens: ClassToken[] = [];
  const regex = /\S+/g;
  let match = regex.exec(value);
  while (match !== null) {
    tokens.push({ value: match[0], offset: valueOffset + match.index });
    match = regex.exec(value);
  }
  return tokens;
}

function isWhitespace(ch: string): boolean {
  return ch === " " || ch === "\t" || ch === "\n" || ch === "\r" || ch === "\f";
}

function isNameChar(ch: string): boolean {
  return /[A-Za-z0-9:._-]/.test(ch);
}

function skipBraces(source: string, start: number): number {
  let depth = 0;
  let i = start;
  while (i < source.length) {
    const ch = source.charAt(i);
    if (ch === '"' || ch === "'" || ch === "`") {
      const end = source.indexOf(ch, i + 1);
      if (end === -1) throw new HtmlParseError("Unterminated quote inside a JSX expression.", i);
      i = end + 1;
      continue;
    }
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) return i + 1;
    }
    i++;
  }
  throw new HtmlParseError("Unterminated JSX expression.", start);
}

function readJsxStringValue(
  source: string,
  start: number,
): { value: string; valueOffset: number; end: number } | null {
  // `start` points at "{". Accept {"text"} or {'text'} or {`text`}; otherwise skip the expression.
  let i = start + 1;
  while (i < source.length && isWhitespace(source.charAt(i))) i++;
  const quote = source.charAt(i);
  if (quote !== '"' && quote !== "'" && quote !== "`") {
    return null;
  }
  const valueStart = i + 1;
  const close = source.indexOf(quote, valueStart);
  if (close === -1) {
    throw new HtmlParseError("Unterminated string inside a JSX expression.", i);
  }
  let j = close + 1;
  while (j < source.length && isWhitespace(source.charAt(j))) j++;
  if (source.charAt(j) !== "}") {
    return null;
  }
  return { value: source.slice(valueStart, close), valueOffset: valueStart, end: j + 1 };
}

function parseHtmlElements(source: string): ParsedElement[] {
  const elements: ParsedElement[] = [];
  const lower = source.toLowerCase();
  const n = source.length;
  let i = 0;

  while (i < n) {
    const lt = source.indexOf("<", i);
    if (lt === -1) break;
    i = lt;

    if (source.startsWith("<!--", i)) {
      const end = source.indexOf("-->", i + 4);
      if (end === -1) throw new HtmlParseError("Unterminated HTML comment.", i);
      i = end + 3;
      continue;
    }
    if (
      source.charAt(i + 1) === "/" ||
      source.charAt(i + 1) === "!" ||
      source.charAt(i + 1) === "?"
    ) {
      const gt = source.indexOf(">", i + 1);
      if (gt === -1) throw new HtmlParseError("Unterminated tag.", i);
      i = gt + 1;
      continue;
    }
    if (!/[A-Za-z]/.test(source.charAt(i + 1))) {
      i++;
      continue;
    }

    const tagStart = i + 1;
    let j = tagStart;
    while (j < n && isNameChar(source.charAt(j))) j++;
    const tag = source.slice(tagStart, j);
    const element: ParsedElement = { tag, classes: [], offset: i };
    let selfClosing = false;

    while (j < n) {
      while (j < n && isWhitespace(source.charAt(j))) j++;
      if (j >= n) throw new HtmlParseError("Unterminated start tag.", i);
      if (source.charAt(j) === ">") {
        j++;
        break;
      }
      if (source.charAt(j) === "/" && source.charAt(j + 1) === ">") {
        selfClosing = true;
        j += 2;
        break;
      }
      if (source.charAt(j) === "{") {
        j = skipBraces(source, j);
        continue;
      }
      const attrStart = j;
      while (j < n) {
        const ch = source.charAt(j);
        if (isWhitespace(ch) || ch === "=" || ch === ">" || ch === "/" || ch === "{") break;
        j++;
      }
      if (j === attrStart) {
        j++;
        continue;
      }
      const attrName = source.slice(attrStart, j);
      while (j < n && isWhitespace(source.charAt(j))) j++;
      let value: string | null = null;
      let valueOffset = j;
      if (source.charAt(j) === "=") {
        j++;
        while (j < n && isWhitespace(source.charAt(j))) j++;
        const ch = source.charAt(j);
        if (ch === '"' || ch === "'") {
          const valueStart = j + 1;
          const end = source.indexOf(ch, valueStart);
          if (end === -1) throw new HtmlParseError("Unterminated attribute quote.", j);
          value = source.slice(valueStart, end);
          valueOffset = valueStart;
          j = end + 1;
        } else if (ch === "{") {
          const jsxValue = readJsxStringValue(source, j);
          if (jsxValue) {
            value = jsxValue.value;
            valueOffset = jsxValue.valueOffset;
            j = jsxValue.end;
          } else {
            j = skipBraces(source, j);
          }
        } else {
          const valueStart = j;
          while (j < n) {
            const c = source.charAt(j);
            if (isWhitespace(c) || c === ">") break;
            j++;
          }
          value = source.slice(valueStart, j);
          valueOffset = valueStart;
        }
      }

      if (value !== null) {
        if (attrName === "class" || attrName === "className") {
          element.classes = tokenizeClasses(value, valueOffset);
        } else if (attrName === "data-component") {
          element.component = value;
        }
      }
    }

    if (tag && element.classes.length > 0) {
      if (elements.length >= MAX_HTML_ELEMENTS) {
        throw new HtmlParseError(
          `Too many elements with classes (limit ${MAX_HTML_ELEMENTS}). Split the markup into smaller parts.`,
          element.offset,
        );
      }
      elements.push(element);
    }

    const tagLower = tag.toLowerCase();
    if (!selfClosing && (tagLower === "script" || tagLower === "style")) {
      const closing = lower.indexOf(`</${tagLower}`, j);
      if (closing !== -1) {
        const gt = source.indexOf(">", closing);
        j = gt === -1 ? n : gt + 1;
      }
    }
    i = j;
  }

  return elements;
}

function sanitizeClassName(input: string): string {
  const kebab = input
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!kebab) return "";
  return /^[0-9]/.test(kebab) ? `el-${kebab}` : kebab;
}

function normalizeSelector(
  raw: string,
): { ok: true; selector: string } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: "Selector is empty. Enter a class name such as card or .card." };
  }
  if (/^[A-Za-z_][A-Za-z0-9_-]*$/.test(trimmed)) return { ok: true, selector: `.${trimmed}` };
  if (/^\.[A-Za-z_][A-Za-z0-9_-]*$/.test(trimmed)) return { ok: true, selector: trimmed };
  if (/^#[A-Za-z_][A-Za-z0-9_-]*$/.test(trimmed)) return { ok: true, selector: trimmed };
  return {
    ok: false,
    error: `Invalid selector \`${trimmed}\`. Use a class name such as card or .card, or an id such as #hero.`,
  };
}

interface BlockRegistry {
  blocks: CssBlock[];
  byKey: Map<string, CssBlock>;
}

function addDeclaration(block: CssBlock, entry: Decl): void {
  const existing = block.decls.findIndex((item) => item.prop === entry.prop);
  if (existing >= 0) block.decls[existing] = { ...entry };
  else block.decls.push({ ...entry });
}

function collectBlocks(
  tokens: ClassToken[],
  baseSelector: string,
  unit: CssUnit,
  positions: PositionIndex,
  registry: BlockRegistry,
  warnings: ConversionWarning[],
  state: { unsupported: number },
): void {
  for (const token of tokens) {
    if (token.value === "group") continue;
    const { variants, utility } = splitVariants(token.value);
    const location = positions.lineCol(token.offset);
    const recordWarning = (reason: string) => {
      state.unsupported++;
      if (warnings.length < MAX_WARNINGS) {
        warnings.push({
          className: token.value,
          line: location.line,
          column: location.column,
          reason,
        });
      }
    };
    if (!utility) {
      recordWarning("Class name ends with `:` and has no utility.");
      continue;
    }
    const variantResult = buildVariants(variants);
    if (!variantResult.ok) {
      recordWarning(variantResult.reason);
      continue;
    }
    const resolved = resolveWithModifiers(utility, unit);
    if (!resolved.ok) {
      recordWarning(resolved.reason);
      continue;
    }
    const { context } = variantResult;
    const selector = `${context.dark ? ".dark " : ""}${context.prefix}${baseSelector}${context.suffix}`;
    const key = `${context.media ?? ""}|${selector}`;
    let block = registry.byKey.get(key);
    if (!block) {
      block = { media: context.media, selector, decls: [] };
      registry.byKey.set(key, block);
      registry.blocks.push(block);
    }
    for (const entry of resolved.decls) addDeclaration(block, entry);
  }
}

function renderBlocks(blocks: CssBlock[]): string {
  const out: string[] = [];
  let index = 0;
  while (index < blocks.length) {
    const media = blocks[index]?.media ?? null;
    if (media !== null) {
      const group: CssBlock[] = [];
      while (index < blocks.length && blocks[index]?.media === media) {
        const block = blocks[index];
        if (block) group.push(block);
        index++;
      }
      out.push(`@media ${media} {`);
      for (let g = 0; g < group.length; g++) {
        const block = group[g];
        if (!block) continue;
        out.push(`  ${block.selector} {`);
        for (const entry of block.decls) out.push(`    ${entry.prop}: ${entry.value};`);
        out.push("  }");
        if (g < group.length - 1) out.push("");
      }
      out.push("}");
      if (index < blocks.length) out.push("");
    } else {
      const block = blocks[index];
      index++;
      if (!block) continue;
      out.push(`${block.selector} {`);
      for (const entry of block.decls) out.push(`  ${entry.prop}: ${entry.value};`);
      out.push("}");
      if (index < blocks.length) out.push("");
    }
  }
  return out.join("\n");
}

function mergeOptions(options?: Partial<ConvertOptions>): ConvertOptions {
  return {
    mode: options?.mode === "html" ? "html" : "class-list",
    selector: typeof options?.selector === "string" ? options.selector : DEFAULT_OPTIONS.selector,
    unit: options?.unit === "px" ? "px" : "rem",
  };
}

export function convertTailwindToCss(
  input: string,
  rawOptions?: Partial<ConvertOptions>,
): ConvertResult {
  if (typeof input !== "string" || !input.trim()) {
    return {
      ok: false,
      error: "Input is empty. Paste Tailwind classes or HTML and click Load Example.",
    };
  }
  const byteLength = new TextEncoder().encode(input).byteLength;
  if (byteLength > MAX_INPUT_BYTES) {
    return {
      ok: false,
      error: `Input is ${byteLength} bytes, over the ${MAX_INPUT_BYTES}-byte limit. Split the markup into smaller parts.`,
    };
  }
  const options = mergeOptions(rawOptions);
  const positions = new PositionIndex(input);
  const warnings: ConversionWarning[] = [];
  const registry: BlockRegistry = { blocks: [], byKey: new Map() };
  const state = { unsupported: 0 };
  const mappings: ElementMapping[] = [];

  if (options.mode === "class-list") {
    const normalized = normalizeSelector(options.selector);
    if (!normalized.ok) {
      return { ok: false, error: normalized.error, field: "selector" };
    }
    const tokens = tokenizeClasses(input, 0);
    if (tokens.length === 0) {
      return { ok: false, error: "No Tailwind classes found in the input." };
    }
    collectBlocks(tokens, normalized.selector, options.unit, positions, registry, warnings, state);
    mappings.push({
      selector: normalized.selector,
      tag: "element",
      classes: tokens.map((token) => token.value),
    });
  } else {
    let elements: ParsedElement[];
    try {
      elements = parseHtmlElements(input);
    } catch (error) {
      if (error instanceof HtmlParseError) {
        const location = positions.lineCol(error.offset);
        return {
          ok: false,
          error: `Line ${location.line}, Col ${location.column}: ${error.message}`,
          line: location.line,
          column: location.column,
        };
      }
      return {
        ok: false,
        error: error instanceof Error ? error.message : "Could not parse the HTML input.",
      };
    }
    if (elements.length === 0) {
      return {
        ok: false,
        error: 'No class="..." or className="..." attributes with Tailwind classes were found.',
      };
    }
    const used = new Set<string>();
    let groupClaimed = false;
    for (const element of elements) {
      const isGroup = element.classes.some((token) => token.value === "group");
      let base = "";
      if (isGroup && !groupClaimed) {
        base = "group";
        groupClaimed = true;
      } else if (element.component) {
        base = sanitizeClassName(element.component);
      }
      if (!base) base = sanitizeClassName(element.tag) || "element";
      let selectorName = base;
      if (used.has(selectorName)) {
        let counter = 2;
        while (used.has(`${base}-${counter}`)) counter++;
        selectorName = `${base}-${counter}`;
      }
      used.add(selectorName);
      const selector = `.${selectorName}`;
      collectBlocks(element.classes, selector, options.unit, positions, registry, warnings, state);
      mappings.push({
        selector,
        tag: element.tag,
        classes: element.classes.map((token) => token.value),
      });
    }
  }

  const blocks = registry.blocks;
  let declarationCount = 0;
  let mediaQueries = 0;
  for (const block of blocks) {
    declarationCount += block.decls.length;
    if (block.media) mediaQueries++;
  }

  const css = renderBlocks(blocks);
  const data = css ? `${css}\n` : "/* No supported utility classes were converted. */\n";

  return {
    ok: true,
    data,
    warnings,
    mappings,
    stats: {
      elements: mappings.length,
      rules: blocks.length,
      declarations: declarationCount,
      mediaQueries,
      unsupported: state.unsupported,
    },
  };
}
