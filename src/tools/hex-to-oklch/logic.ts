/**
 * Pure HEX / RGB / HSL to OKLCH conversion and palette formatting.
 * No React, DOM, or network imports so the same code runs in tests, the browser, and MCP.
 *
 * OKLab/OKLCH conversion matrices follow Björn Ottosson's reference definitions (2020):
 * sRGB channels are linearized, converted to LMS, cube-rooted, then rotated into L, a, b.
 */

export const MAX_INPUT_BYTES = 16_384;
export const MAX_COLORS = 500;
export const MAX_LINE_LENGTH = 200;
export const MAX_ISSUES = 200;

export const HEX_FALLBACK_SUPPORTS = "@supports (color: oklch(0.5 0.1 180))";

export const SHADE_STEPS = [
  { step: 50, l: 0.97 },
  { step: 100, l: 0.93 },
  { step: 200, l: 0.86 },
  { step: 300, l: 0.78 },
  { step: 400, l: 0.7 },
  { step: 500, l: 0.62 },
  { step: 600, l: 0.54 },
  { step: 700, l: 0.46 },
  { step: 800, l: 0.38 },
  { step: 900, l: 0.3 },
  { step: 950, l: 0.22 },
] as const;

export type OutputFormat = "css" | "oklch" | "json";

export interface ConvertOptions {
  format?: OutputFormat;
  /** Emit a `:root` HEX block plus an `@supports` OKLCH block for legacy browsers. */
  hexFallback?: boolean;
  /** Generate 50-950 shade steps at fixed OKLCH lightness targets. */
  shades?: boolean;
}

export interface Rgb {
  /** 0 to 255. */
  r: number;
  /** 0 to 255. */
  g: number;
  /** 0 to 255. */
  b: number;
}

export interface Oklch {
  /** Perceptual lightness from 0 to 1. */
  l: number;
  /** Chroma, 0 for grays. */
  c: number;
  /** Hue angle in degrees from 0 to 360. */
  h: number;
}

export interface ParsedColor extends Rgb {
  /** Alpha from 0 to 1. */
  alpha: number;
  /** Normalized lowercase #rrggbb, or #rrggbbaa when alpha is below 1. */
  hex: string;
  /** Trimmed input text. */
  input: string;
}

export type ParseColorResult = { ok: true; color: ParsedColor } | { ok: false; error: string };

export interface ShadeStep {
  step: number;
  oklch: Oklch;
  css: string;
  hex: string;
}

export interface PaletteItem {
  line: number;
  name: string;
  label: string;
  input: string;
  hex: string;
  oklch: Oklch;
  css: string;
  alpha: number;
  shades: ShadeStep[];
}

export interface PaletteIssue {
  line: number;
  message: string;
}

export interface PaletteStats {
  colors: number;
  issues: number;
  shadesPerColor: number;
  lines: number;
}

export interface PaletteSuccess {
  ok: true;
  format: OutputFormat;
  hexFallback: boolean;
  shades: boolean;
  items: PaletteItem[];
  issues: PaletteIssue[];
  output: string;
  stats: PaletteStats;
}

export interface PaletteFailure {
  ok: false;
  error: string;
  line?: number;
  column?: number;
}

export type PaletteResult = PaletteSuccess | PaletteFailure;

export const SAMPLE_INPUT = `// Brand palette - name | color
brand | #0f766e
accent | #14b8a6
ink | #18181b
paper | #fafafa
legacy teal | rgb(15, 118, 110)
translucent | #0f766e80`;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function roundTo(value: number, digits: number): number {
  const factor = 10 ** digits;
  const rounded = Math.round((value + Number.EPSILON) * factor) / factor;
  return rounded === 0 ? 0 : rounded;
}

function srgbToLinear(channel: number): number {
  const s = channel / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

function linearToSrgb(channel: number): number {
  const s = channel <= 0.0031308 ? channel * 12.92 : 1.055 * channel ** (1 / 2.4) - 0.055;
  return s * 255;
}

/** Convert sRGB channels (0-255) to OKLCH. */
export function rgbToOklch({ r, g, b }: Rgb): Oklch {
  const lr = srgbToLinear(clamp(r, 0, 255));
  const lg = srgbToLinear(clamp(g, 0, 255));
  const lb = srgbToLinear(clamp(b, 0, 255));

  const l = 0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb;
  const m = 0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb;
  const s = 0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb;

  const l_ = Math.cbrt(l);
  const m_ = Math.cbrt(m);
  const s_ = Math.cbrt(s);

  const L = 0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_;
  const A = 1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_;
  const B = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_;

  const chroma = Math.hypot(A, B);
  const hue = chroma < 1e-4 ? 0 : ((((Math.atan2(B, A) * 180) / Math.PI) % 360) + 360) % 360;

  return { l: L, c: chroma, h: hue };
}

function oklchToLinearRgb({ l, c, h }: Oklch): { r: number; g: number; b: number } {
  const hueRad = (h * Math.PI) / 180;
  const A = c * Math.cos(hueRad);
  const B = c * Math.sin(hueRad);

  const l_ = l + 0.3963377774 * A + 0.2158037573 * B;
  const m_ = l - 0.1055613458 * A - 0.0638541728 * B;
  const s_ = l - 0.0894841775 * A - 1.291485548 * B;

  const l3 = l_ * l_ * l_;
  const m3 = m_ * m_ * m_;
  const s3 = s_ * s_ * s_;

  return {
    r: 4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3,
    g: -1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3,
    b: -0.0041960863 * l3 - 0.7034186147 * m3 + 1.707614701 * s3,
  };
}

/** Convert OKLCH to sRGB channels. Channels may fall outside 0-255 for wide-gamut values. */
export function oklchToRgb(oklch: Oklch): Rgb {
  const linear = oklchToLinearRgb(oklch);
  return {
    r: linearToSrgb(linear.r),
    g: linearToSrgb(linear.g),
    b: linearToSrgb(linear.b),
  };
}

/** True when an OKLCH color fits inside the sRGB gamut. */
export function isInSrgbGamut(oklch: Oklch): boolean {
  const eps = 1e-5;
  const { r, g, b } = oklchToLinearRgb(oklch);
  return r >= -eps && r <= 1 + eps && g >= -eps && g <= 1 + eps && b >= -eps && b <= 1 + eps;
}

/** Reduce chroma at fixed lightness and hue until the color fits inside the sRGB gamut. */
export function clampChromaToSrgb(l: number, c: number, h: number): number {
  const lightness = clamp(l, 0, 1);
  const chroma = Math.max(0, c);
  if (chroma === 0 || isInSrgbGamut({ l: lightness, c: chroma, h })) return chroma;

  let low = 0;
  let high = chroma;
  for (let i = 0; i < 24; i += 1) {
    const mid = (low + high) / 2;
    if (isInSrgbGamut({ l: lightness, c: mid, h })) low = mid;
    else high = mid;
  }
  return low;
}

function formatAlpha(alpha: number): string {
  return String(roundTo(clamp(alpha, 0, 1), 3));
}

/** Format OKLCH as a CSS Color 4 `oklch()` value with fixed precision. */
export function formatOklchCss(oklch: Oklch, alpha = 1): string {
  const l = (clamp(oklch.l, 0, 1) * 100).toFixed(2);
  const c = roundTo(Math.max(0, oklch.c), 4).toFixed(4);
  const h = roundTo(((oklch.h % 360) + 360) % 360, 2).toFixed(2);
  if (alpha >= 1) return `oklch(${l}% ${c} ${h})`;
  return `oklch(${l}% ${c} ${h} / ${formatAlpha(alpha)})`;
}

function toHexComponent(channel: number): string {
  return Math.round(clamp(channel, 0, 255))
    .toString(16)
    .padStart(2, "0");
}

/** Convert sRGB channels to lowercase hex; adds an alpha byte when alpha is below 1. */
export function rgbToHex({ r, g, b }: Rgb, alpha = 1): string {
  const base = `#${toHexComponent(r)}${toHexComponent(g)}${toHexComponent(b)}`;
  if (alpha >= 1) return base;
  const alphaByte = Math.round(clamp(alpha, 0, 1) * 255)
    .toString(16)
    .padStart(2, "0");
  return `${base}${alphaByte}`;
}

function parseRgbChannel(raw: string): number | null {
  const value = raw.trim();
  if (!/^(?:\d+(?:\.\d+)?|\.\d+)%?$/.test(value)) return null;
  const number = Number(value.endsWith("%") ? value.slice(0, -1) : value);
  if (!Number.isFinite(number)) return null;
  if (value.endsWith("%")) {
    if (number < 0 || number > 100) return null;
    return (number / 100) * 255;
  }
  if (number < 0 || number > 255) return null;
  return number;
}

function parseAlpha(raw: string): number | null {
  const value = raw.trim();
  if (!/^(?:\d+(?:\.\d+)?|\.\d+)%?$/.test(value)) return null;
  const number = Number(value.endsWith("%") ? value.slice(0, -1) : value);
  if (!Number.isFinite(number)) return null;
  if (value.endsWith("%")) {
    if (number < 0 || number > 100) return null;
    return number / 100;
  }
  if (number < 0 || number > 1) return null;
  return number;
}

function parseHue(raw: string): number | null {
  const value = raw.trim().toLowerCase();
  const match = /^(-?(?:\d+(?:\.\d+)?|\.\d+))(deg|rad|grad|turn)?$/.exec(value);
  if (!match?.[1]) return null;
  const number = Number(match[1]);
  if (!Number.isFinite(number)) return null;
  const unit = match[2] ?? "deg";
  if (unit === "rad") return (number * 180) / Math.PI;
  if (unit === "grad") return number * 0.9;
  if (unit === "turn") return number * 360;
  return number;
}

function parsePercent01(raw: string): number | null {
  const value = raw.trim();
  if (!/^(?:\d+(?:\.\d+)?|\.\d+)%?$/.test(value)) return null;
  const number = Number(value.endsWith("%") ? value.slice(0, -1) : value);
  if (!Number.isFinite(number) || number < 0 || number > 100) return null;
  return number / 100;
}

function hueToRgbChannel(p: number, q: number, t: number): number {
  let hue = t;
  if (hue < 0) hue += 1;
  if (hue > 1) hue -= 1;
  if (hue < 1 / 6) return p + (q - p) * 6 * hue;
  if (hue < 1 / 2) return q;
  if (hue < 2 / 3) return p + (q - p) * (2 / 3 - hue) * 6;
  return p;
}

function hslToRgb(h: number, s: number, l: number): Rgb {
  const hue = (((h % 360) + 360) % 360) / 360;
  const sat = clamp(s, 0, 1);
  const light = clamp(l, 0, 1);
  if (sat === 0) {
    const gray = light * 255;
    return { r: gray, g: gray, b: gray };
  }
  const q = light < 0.5 ? light * (1 + sat) : light + sat - light * sat;
  const p = 2 * light - q;
  return {
    r: hueToRgbChannel(p, q, hue + 1 / 3) * 255,
    g: hueToRgbChannel(p, q, hue) * 255,
    b: hueToRgbChannel(p, q, hue - 1 / 3) * 255,
  };
}

function splitFunctionArgs(body: string): string[] | null {
  const trimmed = body.trim();
  if (trimmed.includes("/")) {
    if (trimmed.split("/").length > 2) return null;
    const parts = trimmed.replace("/", " ").split(/\s+/);
    return parts.some((part) => part === "") ? null : parts;
  }
  if (trimmed.includes(",")) {
    const parts = trimmed.split(",").map((part) => part.trim());
    return parts.some((part) => part === "") ? null : parts;
  }
  const parts = trimmed.split(/\s+/);
  return parts.some((part) => part === "") ? null : parts;
}

/** Parse `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`, `rgb()`, `rgba()`, `hsl()`, or `hsla()`. */
export function parseColor(input: string): ParseColorResult {
  const raw = input.trim();
  if (!raw) return { ok: false, error: "Color is empty. Enter a hex value such as #0f766e." };
  if (raw.length > 64) {
    return { ok: false, error: "Color text is too long. Use one hex, rgb(), or hsl() value." };
  }

  const hexMatch = /^#?([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(raw);
  if (hexMatch?.[1]) {
    const digits = hexMatch[1].toLowerCase();
    let r: number;
    let g: number;
    let b: number;
    let alpha = 1;
    if (digits.length === 3 || digits.length === 4) {
      r = Number.parseInt(`${digits[0]}${digits[0]}`, 16);
      g = Number.parseInt(`${digits[1]}${digits[1]}`, 16);
      b = Number.parseInt(`${digits[2]}${digits[2]}`, 16);
      if (digits.length === 4) {
        alpha = Number.parseInt(`${digits[3]}${digits[3]}`, 16) / 255;
      }
    } else {
      r = Number.parseInt(digits.slice(0, 2), 16);
      g = Number.parseInt(digits.slice(2, 4), 16);
      b = Number.parseInt(digits.slice(4, 6), 16);
      if (digits.length === 8) {
        alpha = Number.parseInt(digits.slice(6, 8), 16) / 255;
      }
    }
    const rgb = { r, g, b };
    return {
      ok: true,
      color: { ...rgb, alpha, hex: rgbToHex(rgb, alpha), input: raw },
    };
  }

  const rgbMatch = /^rgba?\(([^()]{1,64})\)$/i.exec(raw);
  if (rgbMatch?.[1]) {
    const parts = splitFunctionArgs(rgbMatch[1]);
    if (!parts || (parts.length !== 3 && parts.length !== 4)) {
      return {
        ok: false,
        error: `Could not read "${raw}". rgb() needs three channels and an optional alpha, such as rgb(15 118 110 / 0.5).`,
      };
    }
    const r = parseRgbChannel(parts[0] ?? "");
    const g = parseRgbChannel(parts[1] ?? "");
    const b = parseRgbChannel(parts[2] ?? "");
    const alpha = parts.length === 4 ? parseAlpha(parts[3] ?? "") : 1;
    if (r === null || g === null || b === null || alpha === null) {
      return {
        ok: false,
        error: `Could not read "${raw}". RGB channels are 0-255 (or 0-100%), and alpha is 0-1 (or 0-100%).`,
      };
    }
    const rgb = { r, g, b };
    return {
      ok: true,
      color: { ...rgb, alpha, hex: rgbToHex(rgb, alpha), input: raw },
    };
  }

  const hslMatch = /^hsla?\(([^()]{1,64})\)$/i.exec(raw);
  if (hslMatch?.[1]) {
    const parts = splitFunctionArgs(hslMatch[1]);
    if (!parts || (parts.length !== 3 && parts.length !== 4)) {
      return {
        ok: false,
        error: `Could not read "${raw}". hsl() needs hue, saturation, lightness, and an optional alpha.`,
      };
    }
    const h = parseHue(parts[0] ?? "");
    const s = parsePercent01(parts[1] ?? "");
    const l = parsePercent01(parts[2] ?? "");
    const alpha = parts.length === 4 ? parseAlpha(parts[3] ?? "") : 1;
    if (h === null || s === null || l === null || alpha === null) {
      return {
        ok: false,
        error: `Could not read "${raw}". Use a hue angle (deg/rad/grad/turn) and saturation/lightness as percentages.`,
      };
    }
    const rgb = hslToRgb(h, s, l);
    return {
      ok: true,
      color: { ...rgb, alpha, hex: rgbToHex(rgb, alpha), input: raw },
    };
  }

  return {
    ok: false,
    error: `Could not read color "${raw}". Use #rgb, #rrggbb, rgb(), rgba(), hsl(), or hsla().`,
  };
}

/** Convert a single HEX/RGB/HSL color string to OKLCH, or null when invalid. */
export function hexToOklch(input: string): Oklch | null {
  const parsed = parseColor(input);
  if (!parsed.ok) return null;
  return rgbToOklch(parsed.color);
}

/** Sanitize a label into a CSS custom-property name segment (without the leading `--`). */
export function sanitizeCssName(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^--+/, "")
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[-_]+|[-_]+$/g, "");
}

function uniqueName(base: string, used: Set<string>): string {
  let candidate = base;
  let suffix = 2;
  while (used.has(candidate)) {
    candidate = `${base}-${suffix}`;
    suffix += 1;
  }
  used.add(candidate);
  return candidate;
}

/** Build the 11-step 50-950 ramp at fixed lightness targets, clamping chroma to sRGB. */
export function buildShades(base: Oklch, alpha = 1): ShadeStep[] {
  return SHADE_STEPS.map(({ step, l }) => {
    const c = clampChromaToSrgb(l, base.c, base.h);
    const oklch: Oklch = { l, c, h: base.h };
    const rgb = oklchToRgb(oklch);
    return {
      step,
      oklch,
      css: formatOklchCss(oklch, alpha),
      hex: rgbToHex(rgb, alpha),
    };
  });
}

function cssEntries(
  items: PaletteItem[],
  shades: boolean,
): { name: string; css: string; hex: string }[] {
  const entries: { name: string; css: string; hex: string }[] = [];
  for (const item of items) {
    if (shades) {
      for (const shade of item.shades) {
        entries.push({ name: `${item.name}-${shade.step}`, css: shade.css, hex: shade.hex });
      }
    } else {
      entries.push({ name: item.name, css: item.css, hex: item.hex });
    }
  }
  return entries;
}

/** Render palette items as CSS custom properties, an OKLCH list, or JSON. */
export function renderPaletteOutput(
  items: PaletteItem[],
  options: Required<Pick<ConvertOptions, "format" | "hexFallback" | "shades">>,
): string {
  const { format, hexFallback, shades } = options;

  if (format === "json") {
    return JSON.stringify(
      {
        colors: items.map((item) => ({
          name: item.name,
          input: item.input,
          hex: item.hex,
          oklch: item.css,
          l: roundTo(item.oklch.l, 4),
          c: roundTo(item.oklch.c, 4),
          h: roundTo(item.oklch.h, 2),
          alpha: roundTo(item.alpha, 3),
          ...(shades
            ? {
                shades: item.shades.map((shade) => ({
                  step: shade.step,
                  hex: shade.hex,
                  oklch: shade.css,
                  l: roundTo(shade.oklch.l, 4),
                  c: roundTo(shade.oklch.c, 4),
                  h: roundTo(shade.oklch.h, 2),
                })),
              }
            : {}),
        })),
      },
      null,
      2,
    );
  }

  const entries = cssEntries(items, shades);

  if (format === "oklch") {
    return entries.map((entry) => `${entry.name}: ${entry.css}`).join("\n");
  }

  if (hexFallback) {
    return [
      ":root {",
      ...entries.map((entry) => `  --${entry.name}: ${entry.hex};`),
      "}",
      "",
      `${HEX_FALLBACK_SUPPORTS} {`,
      "  :root {",
      ...entries.map((entry) => `    --${entry.name}: ${entry.css};`),
      "  }",
      "}",
    ].join("\n");
  }

  return [":root {", ...entries.map((entry) => `  --${entry.name}: ${entry.css};`), "}"].join("\n");
}

/**
 * Convert a palette list, one color per line. Lines support `name | color`,
 * a bare color, and `//` or `;` comments. Invalid lines are reported with line numbers.
 */
export function convertPalette(input: string, options: ConvertOptions = {}): PaletteResult {
  const format: OutputFormat =
    options.format === "oklch" || options.format === "json" ? options.format : "css";
  const hexFallback = Boolean(options.hexFallback);
  const shades = Boolean(options.shades);

  if (!input.trim()) {
    return {
      ok: false,
      error: "Input is empty. Paste HEX or RGB colors, one per line, or click Load Example.",
    };
  }

  const bytes = new TextEncoder().encode(input).byteLength;
  if (bytes > MAX_INPUT_BYTES) {
    return {
      ok: false,
      error: `Palette input is ${bytes} bytes, over the ${MAX_INPUT_BYTES}-byte limit. Split the list.`,
    };
  }

  const lines = input.replace(/\r\n?/g, "\n").split("\n");
  const items: PaletteItem[] = [];
  const issues: PaletteIssue[] = [];
  const usedNames = new Set<string>();

  for (let index = 0; index < lines.length; index += 1) {
    const line = index + 1;
    const rawLine = (lines[index] ?? "").trim();
    if (!rawLine || rawLine.startsWith("//") || rawLine.startsWith(";")) continue;

    if (rawLine.length > MAX_LINE_LENGTH) {
      issues.push({
        line,
        message: `Line is longer than ${MAX_LINE_LENGTH} characters. Keep one color per line.`,
      });
      continue;
    }

    if (items.length >= MAX_COLORS) {
      issues.push({
        line,
        message: `Stopped at ${MAX_COLORS} colors. Split the palette into smaller lists.`,
      });
      break;
    }

    const pipeParts = rawLine.split("|");
    let label = "";
    let colorText = rawLine;
    if (pipeParts.length > 2) {
      issues.push({
        line,
        message: 'Use at most one "|" between the name and the color.',
      });
      continue;
    }
    if (pipeParts.length === 2) {
      label = (pipeParts[0] ?? "").trim();
      colorText = (pipeParts[1] ?? "").trim();
    }

    const parsed = parseColor(colorText);
    if (!parsed.ok) {
      issues.push({ line, message: parsed.error });
      continue;
    }

    const color = parsed.color;
    const fallbackName = `color-${items.length + 1}`;
    const baseName = (label ? sanitizeCssName(label) : "") || fallbackName;
    const name = uniqueName(baseName, usedNames);
    const oklch = rgbToOklch(color);
    const item: PaletteItem = {
      line,
      name,
      label,
      input: color.input,
      hex: color.hex,
      oklch,
      css: formatOklchCss(oklch, color.alpha),
      alpha: color.alpha,
      shades: shades ? buildShades(oklch, color.alpha) : [],
    };
    items.push(item);
  }

  if (items.length === 0) {
    const first = issues[0];
    if (first) return { ok: false, error: first.message, line: first.line };
    return {
      ok: false,
      error: "No colors found. Add at least one HEX, RGB, or HSL color, one per line.",
    };
  }

  const normalizedOptions = { format, hexFallback, shades };
  return {
    ok: true,
    ...normalizedOptions,
    items,
    issues: issues.slice(0, MAX_ISSUES),
    output: renderPaletteOutput(items, normalizedOptions),
    stats: {
      colors: items.length,
      issues: issues.length,
      shadesPerColor: shades ? SHADE_STEPS.length : 0,
      lines: lines.length,
    },
  };
}
