/**
 * Pure APCA (WCAG 3 draft) and WCAG 2.1 contrast calculations.
 * No React, DOM, or network imports so the same code runs in tests, the browser, and MCP.
 *
 * APCA constants follow the APCA-W3 0.0.98G-4g reference implementation:
 * polarity-aware exponents on perceptual sRGB luminance, black-level soft clamp,
 * and separate offset/scale constants for dark-on-light and light-on-dark text.
 */

export const MAX_INPUT_BYTES = 16_384;
export const MAX_BATCH_LINES = 200;

export const APCA_CONSTANTS = {
  mainTRC: 2.4,
  sRco: 0.2126729,
  sGco: 0.7151522,
  sBco: 0.072175,
  normBG: 0.56,
  normTXT: 0.57,
  revTXT: 0.62,
  revBG: 0.65,
  blkThrs: 0.022,
  // biome-ignore lint/suspicious/noApproximativeNumericConstant: APCA-W3 defines blkClmp as 1.414.
  blkClmp: 1.414,
  scaleBoW: 1.14,
  scaleWoB: 1.14,
  loBoWoffset: 0.027,
  loWoBoffset: 0.027,
  loClip: 0.1,
} as const;

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export interface ParsedColor extends Rgb {
  /** Alpha from 0 to 1. */
  a: number;
  /** Normalized lowercase #rrggbb. */
  hex: string;
}

export type ParseColorResult = { ok: true; color: ParsedColor } | { ok: false; error: string };

export type Polarity = "light-on-dark" | "dark-on-light" | "none";

export type TextRole = "body" | "large" | "headline";

export interface ContrastOptions {
  fontSizePx?: number;
  fontWeight?: number;
}

export interface ContrastAnalysis {
  text: string;
  background: string;
  /** Signed APCA lightness contrast, rounded to one decimal. Negative means light text on dark. */
  lc: number;
  lcAbs: number;
  polarity: Polarity;
  /** WCAG 2.1 contrast ratio, rounded to two decimals. */
  wcagRatio: number;
  wcagAANormal: boolean;
  wcagAAANormal: boolean;
  wcagAALarge: boolean;
  wcagAAALarge: boolean;
  fontSizePx: number;
  fontWeight: number;
  wcagLargeText: boolean;
  textRole: TextRole;
  apcaMin: number;
  apcaPreferred: number;
  passesApcaMin: boolean;
  passesApcaPreferred: boolean;
  passesApcaAbsolute: boolean;
  passesApcaTiers: {
    t15: boolean;
    t30: boolean;
    t45: boolean;
    t60: boolean;
    t75: boolean;
    t90: boolean;
  };
  notes: string[];
}

export interface PairResult {
  ok: true;
  analysis: ContrastAnalysis;
}

export type AnalyzePairResult =
  | PairResult
  | { ok: false; error: string; field: "text" | "background" | "options" };

export interface BatchRow {
  line: number;
  label: string;
  text: string;
  background: string;
  lc: number;
  lcAbs: number;
  polarity: Polarity;
  wcagRatio: number;
  passesAA: boolean;
  passesAAA: boolean;
  passesLc45: boolean;
  passesLc60: boolean;
  passesLc75: boolean;
}

export interface BatchIssue {
  line: number;
  message: string;
}

export interface BatchResult {
  ok: boolean;
  rows: BatchRow[];
  issues: BatchIssue[];
}

export type OutputFormat = "report" | "json" | "css";

export const MIN_FONT_SIZE = 8;
export const MAX_FONT_SIZE = 200;
export const MIN_FONT_WEIGHT = 100;
export const MAX_FONT_WEIGHT = 900;

export const APCA_TIERS = [
  { lc: 90, label: "Preferred for body text" },
  { lc: 75, label: "Minimum for body text" },
  { lc: 60, label: "Minimum for larger text" },
  { lc: 45, label: "Minimum for large bold headlines" },
  { lc: 30, label: "Absolute floor for any text" },
  { lc: 15, label: "Minimum for non-text elements" },
] as const;

export const SAMPLE_TEXT = "#fafafa";
export const SAMPLE_BACKGROUND = "#09090b";
export const SAMPLE_SIZE = 16;
export const SAMPLE_WEIGHT = 400;

export const SAMPLE_BATCH = `// label | text | background
Body text | #fafafa | #09090b
Muted text | #a1a1aa | #111113
Teal link | #14b8a6 | #09090b
Placeholder fail | #52525b | #18181b
Border icon | #3f3f46 | #09090b`;

export interface DarkPreset {
  label: string;
  text: string;
  background: string;
}

export const DARK_PRESETS: DarkPreset[] = [
  { label: "Zinc dark", text: "#fafafa", background: "#09090b" },
  { label: "OLED black", text: "#e4e4e7", background: "#000000" },
  { label: "Slate panel", text: "#cbd5e1", background: "#1e293b" },
  { label: "Teal accent", text: "#5eead4", background: "#09090b" },
  { label: "Light paper", text: "#18181b", background: "#fafafa" },
];

const NAMED_COLORS: Record<string, string> = {
  black: "#000000",
  white: "#ffffff",
  red: "#ff0000",
  green: "#008000",
  blue: "#0000ff",
  gray: "#808080",
  grey: "#808080",
  silver: "#c0c0c0",
  yellow: "#ffff00",
  teal: "#008080",
  navy: "#000080",
  maroon: "#800000",
  olive: "#808000",
  lime: "#00ff00",
  aqua: "#00ffff",
  cyan: "#00ffff",
  fuchsia: "#ff00ff",
  magenta: "#ff00ff",
  purple: "#800080",
  orange: "#ffa500",
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function toHexComponent(value: number): string {
  return Math.round(clamp(value, 0, 255))
    .toString(16)
    .padStart(2, "0");
}

export function rgbToHex({ r, g, b }: Rgb): string {
  return `#${toHexComponent(r)}${toHexComponent(g)}${toHexComponent(b)}`;
}

function parseAlpha(raw: string): number | null {
  const value = raw.trim();
  if (value.endsWith("%")) {
    const number = Number(value.slice(0, -1));
    if (!Number.isFinite(number) || number < 0 || number > 100) return null;
    return number / 100;
  }
  if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(value)) return null;
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0 || number > 1) return null;
  return number;
}

function parseRgbChannel(raw: string): number | null {
  const value = raw.trim();
  if (value.endsWith("%")) {
    const number = Number(value.slice(0, -1));
    if (!Number.isFinite(number) || number < 0 || number > 100) return null;
    return (number / 100) * 255;
  }
  if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(value)) return null;
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0 || number > 255) return null;
  return number;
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

function parsePercent(raw: string): number | null {
  const value = raw.trim();
  if (!/^(?:\d+(?:\.\d+)?|\.\d+)%?$/.test(value)) return null;
  const number = Number(value.endsWith("%") ? value.slice(0, -1) : value);
  if (!Number.isFinite(number) || number < 0 || number > 100) return null;
  return number / 100;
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

/** Parse a CSS sRGB color string into opaque/alpha channels plus a normalized hex value. */
export function parseColor(input: string): ParseColorResult {
  const raw = input.trim();
  if (!raw) return { ok: false, error: "Color is empty. Enter a hex value such as #fafafa." };
  if (raw.length > 64) {
    return { ok: false, error: "Color text is too long. Use a hex, rgb(), or hsl() value." };
  }

  const lower = raw.toLowerCase();
  if (Object.hasOwn(NAMED_COLORS, lower)) {
    const hex = NAMED_COLORS[lower];
    if (!hex) return { ok: false, error: `Could not read color "${raw}".` };
    const parsed = parseColor(hex);
    return parsed;
  }

  const hexMatch = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(raw);
  if (hexMatch?.[1]) {
    const digits = hexMatch[1].toLowerCase();
    let r: number;
    let g: number;
    let b: number;
    let a = 1;
    if (digits.length === 3 || digits.length === 4) {
      const rgb = digits.slice(0, 3);
      r = Number.parseInt(`${rgb.charAt(0)}${rgb.charAt(0)}`, 16);
      g = Number.parseInt(`${rgb.charAt(1)}${rgb.charAt(1)}`, 16);
      b = Number.parseInt(`${rgb.charAt(2)}${rgb.charAt(2)}`, 16);
      if (digits.length === 4) {
        const alpha = digits.charAt(3);
        a = Number.parseInt(`${alpha}${alpha}`, 16) / 255;
      }
    } else {
      r = Number.parseInt(digits.slice(0, 2), 16);
      g = Number.parseInt(digits.slice(2, 4), 16);
      b = Number.parseInt(digits.slice(4, 6), 16);
      if (digits.length === 8) {
        a = Number.parseInt(digits.slice(6, 8), 16) / 255;
      }
    }
    return { ok: true, color: { r, g, b, a, hex: rgbToHex({ r, g, b }) } };
  }

  const rgbMatch = /^rgba?\(([^()]{1,64})\)$/i.exec(raw);
  if (rgbMatch?.[1]) {
    const body = rgbMatch[1].trim();
    const hasComma = body.includes(",");
    const parts = body.includes("/")
      ? body.replace("/", " ").split(/\s+/)
      : hasComma
        ? body.split(",").map((part) => part.trim())
        : body.split(/\s+/);
    if (parts.some((part) => part === "")) {
      return {
        ok: false,
        error: `Could not read rgb() color "${raw}". Use rgb(250 250 250) or rgba(250, 250, 250, 0.9).`,
      };
    }
    if (parts.length !== 3 && parts.length !== 4) {
      return {
        ok: false,
        error: `rgb() needs three channels and an optional alpha. Got ${parts.length} values.`,
      };
    }
    const r = parseRgbChannel(parts[0] ?? "");
    const g = parseRgbChannel(parts[1] ?? "");
    const b = parseRgbChannel(parts[2] ?? "");
    const a = parts.length === 4 ? parseAlpha(parts[3] ?? "") : 1;
    if (r === null || g === null || b === null || a === null) {
      return {
        ok: false,
        error: `Could not read rgb() color "${raw}". Channels are 0-255 (or 0-100%) and alpha is 0-1.`,
      };
    }
    return { ok: true, color: { r, g, b, a, hex: rgbToHex({ r, g, b }) } };
  }

  const hslMatch = /^hsla?\(([^()]{1,64})\)$/i.exec(raw);
  if (hslMatch?.[1]) {
    const body = hslMatch[1].trim();
    const hasComma = body.includes(",");
    const parts = body.includes("/")
      ? body.replace("/", " ").split(/\s+/)
      : hasComma
        ? body.split(",").map((part) => part.trim())
        : body.split(/\s+/);
    if (parts.some((part) => part === "")) {
      return {
        ok: false,
        error: `Could not read hsl() color "${raw}". Use hsl(240 5% 96%) or hsla(240, 5%, 96%, 0.9).`,
      };
    }
    if (parts.length !== 3 && parts.length !== 4) {
      return {
        ok: false,
        error: `hsl() needs hue, saturation, lightness, and an optional alpha. Got ${parts.length} values.`,
      };
    }
    const h = parseHue(parts[0] ?? "");
    const s = parsePercent(parts[1] ?? "");
    const l = parsePercent(parts[2] ?? "");
    const a = parts.length === 4 ? parseAlpha(parts[3] ?? "") : 1;
    if (h === null || s === null || l === null || a === null) {
      return {
        ok: false,
        error: `Could not read hsl() color "${raw}". Use hue in degrees and saturation/lightness as percentages.`,
      };
    }
    const rgb = hslToRgb(h, s, l);
    return { ok: true, color: { ...rgb, a, hex: rgbToHex(rgb) } };
  }

  return {
    ok: false,
    error: `Could not read color "${raw}". Use #rgb, #rrggbb, rgb(), rgba(), hsl(), or hsla().`,
  };
}

function compositeOver(fg: ParsedColor, bg: ParsedColor): Rgb {
  if (fg.a >= 1) return { r: fg.r, g: fg.g, b: fg.b };
  return {
    r: fg.r * fg.a + bg.r * (1 - fg.a),
    g: fg.g * fg.a + bg.g * (1 - fg.a),
    b: fg.b * fg.a + bg.b * (1 - fg.a),
  };
}

/** APCA perceptual luminance (sRGB 2.4 power curve weighted for blue-green-red). */
function apcaLuminance({ r, g, b }: Rgb): number {
  const { mainTRC, sRco, sGco, sBco, blkThrs, blkClmp } = APCA_CONSTANTS;
  const y =
    sRco * (clamp(r, 0, 255) / 255) ** mainTRC +
    sGco * (clamp(g, 0, 255) / 255) ** mainTRC +
    sBco * (clamp(b, 0, 255) / 255) ** mainTRC;
  return y > blkThrs ? y : y + (blkThrs - y) ** blkClmp;
}

/** Signed APCA Lc from opaque sRGB colors. Light text on dark returns a negative value. */
export function apcaContrast(text: Rgb, background: Rgb): { lc: number; polarity: Polarity } {
  const { normBG, normTXT, revTXT, revBG, scaleBoW, scaleWoB, loBoWoffset, loWoBoffset, loClip } =
    APCA_CONSTANTS;
  const yText = apcaLuminance(text);
  const yBackground = apcaLuminance(background);
  if (Math.abs(yBackground - yText) < 0.0005) {
    return { lc: 0, polarity: "none" };
  }
  if (yBackground > yText) {
    const sapc = (yBackground ** normBG - yText ** normTXT) * scaleBoW;
    const output = sapc < loClip ? 0 : (sapc - loBoWoffset) * 100;
    return { lc: round(output, 1), polarity: output === 0 ? "none" : "dark-on-light" };
  }
  const sapc = (yBackground ** revBG - yText ** revTXT) * scaleWoB;
  const output = sapc > -loClip ? 0 : (sapc + loWoBoffset) * 100;
  return { lc: round(output, 1), polarity: output === 0 ? "none" : "light-on-dark" };
}

function wcagChannel(channel: number): number {
  const srgb = clamp(channel, 0, 255) / 255;
  return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
}

/** WCAG 2.x relative luminance from opaque sRGB colors. */
export function wcagLuminance({ r, g, b }: Rgb): number {
  return 0.2126 * wcagChannel(r) + 0.7152 * wcagChannel(g) + 0.0722 * wcagChannel(b);
}

/** WCAG 2.x contrast ratio, always >= 1 and symmetric regardless of polarity. */
export function wcagContrastRatio(text: Rgb, background: Rgb): number {
  const first = wcagLuminance(text);
  const second = wcagLuminance(background);
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return round((lighter + 0.05) / (darker + 0.05), 2);
}

export function isWcagLargeText(fontSizePx: number, fontWeight: number): boolean {
  return fontSizePx >= 24 || (fontSizePx >= 18.66 && fontWeight >= 700);
}

export function classifyTextRole(
  fontSizePx: number,
  fontWeight: number,
): { role: TextRole; apcaMin: number; apcaPreferred: number } {
  if (fontSizePx >= 32 && fontWeight >= 700) {
    return { role: "headline", apcaMin: 45, apcaPreferred: 60 };
  }
  if (isWcagLargeText(fontSizePx, fontWeight)) {
    return { role: "large", apcaMin: 60, apcaPreferred: 75 };
  }
  return { role: "body", apcaMin: 75, apcaPreferred: 90 };
}

function normalizeOptions(options: ContrastOptions = {}): {
  fontSizePx: number;
  fontWeight: number;
} {
  const rawSize = options.fontSizePx ?? SAMPLE_SIZE;
  const rawWeight = options.fontWeight ?? SAMPLE_WEIGHT;
  const fontSizePx = Number.isFinite(rawSize)
    ? clamp(Math.round(rawSize), MIN_FONT_SIZE, MAX_FONT_SIZE)
    : SAMPLE_SIZE;
  const fontWeight = Number.isFinite(rawWeight)
    ? clamp(Math.round(rawWeight / 100) * 100, MIN_FONT_WEIGHT, MAX_FONT_WEIGHT)
    : SAMPLE_WEIGHT;
  return { fontSizePx, fontWeight };
}

/** Check a text and background pair with APCA and WCAG 2.1, using font size and weight for targets. */
export function analyzePair(
  textInput: string,
  backgroundInput: string,
  options: ContrastOptions = {},
): AnalyzePairResult {
  const text = parseColor(textInput);
  if (!text.ok) return { ok: false, error: `Text color: ${text.error}`, field: "text" };
  const background = parseColor(backgroundInput);
  if (!background.ok) {
    return { ok: false, error: `Background color: ${background.error}`, field: "background" };
  }
  if (background.color.a < 1) {
    return {
      ok: false,
      error:
        "Background color must be opaque (alpha 1). Composite it over the page background before checking.",
      field: "background",
    };
  }

  const { fontSizePx, fontWeight } = normalizeOptions(options);
  const effectiveText = compositeOver(text.color, background.color);
  const bg: Rgb = { r: background.color.r, g: background.color.g, b: background.color.b };
  const { lc, polarity } = apcaContrast(effectiveText, bg);
  const lcAbs = Math.abs(lc);
  const wcagRatio = wcagContrastRatio(effectiveText, bg);
  const wcagLargeText = isWcagLargeText(fontSizePx, fontWeight);
  const { role, apcaMin, apcaPreferred } = classifyTextRole(fontSizePx, fontWeight);

  const notes: string[] = [];
  if (text.color.a < 1) {
    notes.push(
      `Text alpha ${round(text.color.a, 3)} was composited over the background before measuring.`,
    );
  }
  if (fontSizePx < 12) {
    notes.push(
      "Font size is below 12px; small text is harder to read even when it passes a ratio.",
    );
  }
  if (polarity === "light-on-dark" && lcAbs >= 90) {
    notes.push(
      "Very high light-on-dark contrast can cause halation for some readers. Check the dark-mode level you pick with a real screen.",
    );
  }
  if (wcagRatio >= 4.5 && lcAbs < apcaMin) {
    notes.push(
      `WCAG AA passes at ${wcagRatio}:1, but APCA Lc ${lcAbs} is below the ${apcaMin} target for this text size.`,
    );
  }

  return {
    ok: true,
    analysis: {
      text: text.color.hex,
      background: background.color.hex,
      lc,
      lcAbs,
      polarity,
      wcagRatio,
      wcagAANormal: wcagRatio >= 4.5,
      wcagAAANormal: wcagRatio >= 7,
      wcagAALarge: wcagRatio >= 3,
      wcagAAALarge: wcagRatio >= 4.5,
      fontSizePx,
      fontWeight,
      wcagLargeText,
      textRole: role,
      apcaMin,
      apcaPreferred,
      passesApcaMin: lcAbs >= apcaMin,
      passesApcaPreferred: lcAbs >= apcaPreferred,
      passesApcaAbsolute: lcAbs >= 30,
      passesApcaTiers: {
        t15: lcAbs >= 15,
        t30: lcAbs >= 30,
        t45: lcAbs >= 45,
        t60: lcAbs >= 60,
        t75: lcAbs >= 75,
        t90: lcAbs >= 90,
      },
      notes,
    },
  };
}

function splitBatchLine(
  line: string,
): { label: string; text: string; background: string } | { error: string } {
  const pipeParts = line.split("|").map((part) => part.trim());
  if (pipeParts.length === 3) {
    const [label, text, background] = pipeParts;
    if (label !== undefined && text && background) return { label, text, background };
  }
  if (pipeParts.length === 2) {
    const [first, second] = pipeParts;
    if (first && second) {
      const labelOnParts = second.split(/\s+on\s+/i).map((part) => part.trim());
      if (labelOnParts.length === 2 && labelOnParts[0] && labelOnParts[1]) {
        return { label: first, text: labelOnParts[0], background: labelOnParts[1] };
      }
      return { label: "", text: first, background: second };
    }
  }
  const onParts = line.split(/\s+on\s+/i).map((part) => part.trim());
  if (onParts.length === 2) {
    const [text, background] = onParts;
    if (text && background) return { label: "", text, background };
  }
  const tokens = line.split(/\s+/).filter(Boolean);
  if (tokens.length === 2) {
    const [text, background] = tokens;
    if (text && background) return { label: "", text, background };
  }
  if (tokens.length === 3) {
    const [label, text, background] = tokens;
    if (label && text && background) return { label, text, background };
  }
  return {
    error:
      'Could not read this line. Use "text on background" or "label | text | background", for example "Body | #fafafa | #09090b".',
  };
}

/** Audit a palette list. One pair per line; blank lines and // or ; comments are skipped. */
export function auditBatch(input: string, options: ContrastOptions = {}): BatchResult {
  const rows: BatchRow[] = [];
  const issues: BatchIssue[] = [];
  if (!input.trim()) return { ok: true, rows, issues };

  const bytes = new TextEncoder().encode(input).byteLength;
  if (bytes > MAX_INPUT_BYTES) {
    return {
      ok: false,
      rows,
      issues: [
        {
          line: 1,
          message: `Palette input is ${bytes} bytes, over the ${MAX_INPUT_BYTES}-byte limit. Split the list.`,
        },
      ],
    };
  }

  const lines = input.split(/\r?\n/);
  let skippedForLimit = false;

  for (let index = 0; index < lines.length; index += 1) {
    const lineNumber = index + 1;
    const rawLine = (lines[index] ?? "").trim();
    if (!rawLine || rawLine.startsWith("//") || rawLine.startsWith(";")) continue;
    if (rows.length + issues.length >= MAX_BATCH_LINES) {
      skippedForLimit = true;
      break;
    }

    const parsed = splitBatchLine(rawLine);
    if ("error" in parsed) {
      issues.push({ line: lineNumber, message: parsed.error });
      continue;
    }
    const pair = analyzePair(parsed.text, parsed.background, options);
    if (!pair.ok) {
      issues.push({ line: lineNumber, message: pair.error });
      continue;
    }
    const { analysis } = pair;
    rows.push({
      line: lineNumber,
      label: parsed.label.slice(0, 80),
      text: analysis.text,
      background: analysis.background,
      lc: analysis.lc,
      lcAbs: analysis.lcAbs,
      polarity: analysis.polarity,
      wcagRatio: analysis.wcagRatio,
      passesAA: analysis.wcagAANormal,
      passesAAA: analysis.wcagAAANormal,
      passesLc45: analysis.passesApcaTiers.t45,
      passesLc60: analysis.passesApcaTiers.t60,
      passesLc75: analysis.passesApcaTiers.t75,
    });
  }

  if (skippedForLimit) {
    issues.push({
      line: lines.length,
      message: `The audit stopped at ${MAX_BATCH_LINES} lines. Split the palette into smaller lists.`,
    });
  }

  return { ok: issues.length === 0, rows, issues };
}

function polarityText(polarity: Polarity): string {
  if (polarity === "light-on-dark") return "light text on dark background";
  if (polarity === "dark-on-light") return "dark text on light background";
  return "no contrast";
}

function passWord(pass: boolean): string {
  return pass ? "PASS" : "FAIL";
}

export function renderReport(analysis: ContrastAnalysis, batch?: BatchResult): string {
  const lines = [
    "APCA + WCAG 2.1 Contrast Report",
    "===============================",
    `Text:        ${analysis.text}`,
    `Background:  ${analysis.background}`,
    `Polarity:    ${polarityText(analysis.polarity)}`,
    `Font:        ${analysis.fontSizePx}px / weight ${analysis.fontWeight} (${analysis.textRole})`,
    "",
    `APCA Lc:     ${analysis.lc.toFixed(1)} (|Lc| ${analysis.lcAbs.toFixed(1)})`,
    `APCA target: ${analysis.apcaMin} minimum, ${analysis.apcaPreferred} preferred`,
    `APCA check:  ${passWord(analysis.passesApcaMin)} minimum, ${passWord(analysis.passesApcaPreferred)} preferred`,
    `WCAG ratio:  ${analysis.wcagRatio.toFixed(2)}:1`,
    `WCAG AA:     ${passWord(analysis.wcagAANormal)} normal (4.5), ${passWord(analysis.wcagAALarge)} large (3)`,
    `WCAG AAA:    ${passWord(analysis.wcagAAANormal)} normal (7), ${passWord(analysis.wcagAAALarge)} large (4.5)`,
  ];

  if (analysis.notes.length > 0) {
    lines.push("", "Notes:");
    for (const note of analysis.notes) lines.push(`- ${note}`);
  }

  if (batch && batch.rows.length > 0) {
    lines.push(
      "",
      "Palette audit:",
      "label\ttext\tbackground\tLc\tWCAG\tAA\tAAA\tLc75\tLc60\tLc45",
    );
    for (const row of batch.rows) {
      lines.push(
        [
          row.label || `line ${row.line}`,
          row.text,
          row.background,
          row.lc.toFixed(1),
          `${row.wcagRatio.toFixed(2)}:1`,
          passWord(row.passesAA),
          passWord(row.passesAAA),
          passWord(row.passesLc75),
          passWord(row.passesLc60),
          passWord(row.passesLc45),
        ].join("\t"),
      );
    }
  }

  return lines.join("\n");
}

export function renderJson(analysis: ContrastAnalysis, batch?: BatchResult): string {
  return JSON.stringify(
    {
      analysis: {
        text: analysis.text,
        background: analysis.background,
        polarity: analysis.polarity,
        lc: analysis.lc,
        lcAbs: analysis.lcAbs,
        wcagRatio: analysis.wcagRatio,
        wcag: {
          aaNormal: analysis.wcagAANormal,
          aaaNormal: analysis.wcagAAANormal,
          aaLarge: analysis.wcagAALarge,
          aaaLarge: analysis.wcagAAALarge,
          largeText: analysis.wcagLargeText,
        },
        apca: {
          min: analysis.apcaMin,
          preferred: analysis.apcaPreferred,
          passesMin: analysis.passesApcaMin,
          passesPreferred: analysis.passesApcaPreferred,
          passesAbsolute: analysis.passesApcaAbsolute,
          tiers: analysis.passesApcaTiers,
        },
        fontSizePx: analysis.fontSizePx,
        fontWeight: analysis.fontWeight,
        textRole: analysis.textRole,
        notes: analysis.notes,
      },
      batch: batch ? { rows: batch.rows, issues: batch.issues } : { rows: [], issues: [] },
    },
    null,
    2,
  );
}

export function renderCss(analysis: ContrastAnalysis): string {
  return [
    `/* APCA Lc ${analysis.lc.toFixed(1)} | WCAG ${analysis.wcagRatio.toFixed(2)}:1 | ${polarityText(analysis.polarity)} */`,
    ":root {",
    `  --contrast-text: ${analysis.text};`,
    `  --contrast-background: ${analysis.background};`,
    `  --contrast-font-size: ${analysis.fontSizePx}px;`,
    `  --contrast-font-weight: ${analysis.fontWeight};`,
    "}",
  ].join("\n");
}

export function renderOutput(
  analysis: ContrastAnalysis,
  batch: BatchResult | undefined,
  format: OutputFormat,
): string {
  if (format === "json") return renderJson(analysis, batch);
  if (format === "css") return renderCss(analysis);
  return renderReport(analysis, batch);
}
