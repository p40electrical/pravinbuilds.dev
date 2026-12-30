/**
 * Pure invisible Unicode scanner and cleaner.
 * No React, DOM, or network imports so the same code runs in the browser tab, tests, and MCP.
 */

export const MAX_INPUT_BYTES = 262_144;

export interface CleanOptions {
  removeZeroWidth: boolean;
  removeWatermarks: boolean;
  removeBidiControls: boolean;
  normalizeSpaces: boolean;
  normalizeTypography: boolean;
  normalizeLineEndings: boolean;
}

export const DEFAULT_OPTIONS: CleanOptions = {
  removeZeroWidth: true,
  removeWatermarks: true,
  removeBidiControls: true,
  normalizeSpaces: true,
  normalizeTypography: false,
  normalizeLineEndings: false,
};

export type CharCategory =
  | "zero-width"
  | "watermark"
  | "bidi-control"
  | "space"
  | "typography"
  | "line-ending";

export type CleanOptionKey = keyof CleanOptions;
export type DetectedAction = "removed" | "replaced" | "kept";

interface CharInfo {
  name: string;
  category: CharCategory;
  replacement: string;
  option: CleanOptionKey;
}

const CHAR_TABLE = new Map<number, CharInfo>([
  // Zero-width, format, filler, and invisible operator characters.
  [
    0x00ad,
    { name: "SOFT HYPHEN", category: "zero-width", replacement: "", option: "removeZeroWidth" },
  ],
  [
    0x034f,
    {
      name: "COMBINING GRAPHEME JOINER",
      category: "zero-width",
      replacement: "",
      option: "removeZeroWidth",
    },
  ],
  [
    0x115f,
    {
      name: "HANGUL CHOSEONG FILLER",
      category: "zero-width",
      replacement: "",
      option: "removeZeroWidth",
    },
  ],
  [
    0x1160,
    {
      name: "HANGUL JUNGSEONG FILLER",
      category: "zero-width",
      replacement: "",
      option: "removeZeroWidth",
    },
  ],
  [
    0x17b4,
    {
      name: "KHMER VOWEL INHERENT AQ",
      category: "zero-width",
      replacement: "",
      option: "removeZeroWidth",
    },
  ],
  [
    0x17b5,
    {
      name: "KHMER VOWEL INHERENT AA",
      category: "zero-width",
      replacement: "",
      option: "removeZeroWidth",
    },
  ],
  [
    0x180e,
    {
      name: "MONGOLIAN VOWEL SEPARATOR",
      category: "zero-width",
      replacement: "",
      option: "removeZeroWidth",
    },
  ],
  [
    0x200b,
    {
      name: "ZERO WIDTH SPACE",
      category: "zero-width",
      replacement: "",
      option: "removeZeroWidth",
    },
  ],
  [
    0x200c,
    {
      name: "ZERO WIDTH NON-JOINER",
      category: "zero-width",
      replacement: "",
      option: "removeZeroWidth",
    },
  ],
  [
    0x200d,
    {
      name: "ZERO WIDTH JOINER",
      category: "zero-width",
      replacement: "",
      option: "removeZeroWidth",
    },
  ],
  [
    0x2060,
    { name: "WORD JOINER", category: "zero-width", replacement: "", option: "removeZeroWidth" },
  ],
  [
    0x2061,
    {
      name: "FUNCTION APPLICATION",
      category: "zero-width",
      replacement: "",
      option: "removeZeroWidth",
    },
  ],
  [
    0x2062,
    { name: "INVISIBLE TIMES", category: "zero-width", replacement: "", option: "removeZeroWidth" },
  ],
  [
    0x2063,
    {
      name: "INVISIBLE SEPARATOR",
      category: "zero-width",
      replacement: "",
      option: "removeZeroWidth",
    },
  ],
  [
    0x2064,
    { name: "INVISIBLE PLUS", category: "zero-width", replacement: "", option: "removeZeroWidth" },
  ],
  [
    0x206a,
    {
      name: "INHIBIT SYMMETRIC SWAPPING",
      category: "zero-width",
      replacement: "",
      option: "removeZeroWidth",
    },
  ],
  [
    0x206b,
    {
      name: "ACTIVATE SYMMETRIC SWAPPING",
      category: "zero-width",
      replacement: "",
      option: "removeZeroWidth",
    },
  ],
  [
    0x206c,
    {
      name: "INHIBIT ARABIC FORM SHAPING",
      category: "zero-width",
      replacement: "",
      option: "removeZeroWidth",
    },
  ],
  [
    0x206d,
    {
      name: "ACTIVATE ARABIC FORM SHAPING",
      category: "zero-width",
      replacement: "",
      option: "removeZeroWidth",
    },
  ],
  [
    0x206e,
    {
      name: "NATIONAL DIGIT SHAPES",
      category: "zero-width",
      replacement: "",
      option: "removeZeroWidth",
    },
  ],
  [
    0x206f,
    {
      name: "NOMINAL DIGIT SHAPES",
      category: "zero-width",
      replacement: "",
      option: "removeZeroWidth",
    },
  ],
  [
    0x2800,
    {
      name: "BRAILLE PATTERN BLANK",
      category: "zero-width",
      replacement: "",
      option: "removeZeroWidth",
    },
  ],
  [
    0x3164,
    { name: "HANGUL FILLER", category: "zero-width", replacement: "", option: "removeZeroWidth" },
  ],
  [
    0xfeff,
    {
      name: "ZERO WIDTH NO-BREAK SPACE (BOM)",
      category: "zero-width",
      replacement: "",
      option: "removeZeroWidth",
    },
  ],
  [
    0xffa0,
    {
      name: "HALFWIDTH HANGUL FILLER",
      category: "zero-width",
      replacement: "",
      option: "removeZeroWidth",
    },
  ],

  // Bidi control characters (Trojan Source class).
  [
    0x061c,
    {
      name: "ARABIC LETTER MARK",
      category: "bidi-control",
      replacement: "",
      option: "removeBidiControls",
    },
  ],
  [
    0x200e,
    {
      name: "LEFT-TO-RIGHT MARK",
      category: "bidi-control",
      replacement: "",
      option: "removeBidiControls",
    },
  ],
  [
    0x200f,
    {
      name: "RIGHT-TO-LEFT MARK",
      category: "bidi-control",
      replacement: "",
      option: "removeBidiControls",
    },
  ],
  [
    0x202a,
    {
      name: "LEFT-TO-RIGHT EMBEDDING",
      category: "bidi-control",
      replacement: "",
      option: "removeBidiControls",
    },
  ],
  [
    0x202b,
    {
      name: "RIGHT-TO-LEFT EMBEDDING",
      category: "bidi-control",
      replacement: "",
      option: "removeBidiControls",
    },
  ],
  [
    0x202c,
    {
      name: "POP DIRECTIONAL FORMATTING",
      category: "bidi-control",
      replacement: "",
      option: "removeBidiControls",
    },
  ],
  [
    0x202d,
    {
      name: "LEFT-TO-RIGHT OVERRIDE",
      category: "bidi-control",
      replacement: "",
      option: "removeBidiControls",
    },
  ],
  [
    0x202e,
    {
      name: "RIGHT-TO-LEFT OVERRIDE",
      category: "bidi-control",
      replacement: "",
      option: "removeBidiControls",
    },
  ],
  [
    0x2066,
    {
      name: "LEFT-TO-RIGHT ISOLATE",
      category: "bidi-control",
      replacement: "",
      option: "removeBidiControls",
    },
  ],
  [
    0x2067,
    {
      name: "RIGHT-TO-LEFT ISOLATE",
      category: "bidi-control",
      replacement: "",
      option: "removeBidiControls",
    },
  ],
  [
    0x2068,
    {
      name: "FIRST STRONG ISOLATE",
      category: "bidi-control",
      replacement: "",
      option: "removeBidiControls",
    },
  ],
  [
    0x2069,
    {
      name: "POP DIRECTIONAL ISOLATE",
      category: "bidi-control",
      replacement: "",
      option: "removeBidiControls",
    },
  ],

  // Non-breaking and typographic spaces.
  [
    0x00a0,
    { name: "NO-BREAK SPACE", category: "space", replacement: " ", option: "normalizeSpaces" },
  ],
  [
    0x1680,
    { name: "OGHAM SPACE MARK", category: "space", replacement: " ", option: "normalizeSpaces" },
  ],
  [0x2000, { name: "EN QUAD", category: "space", replacement: " ", option: "normalizeSpaces" }],
  [0x2001, { name: "EM QUAD", category: "space", replacement: " ", option: "normalizeSpaces" }],
  [0x2002, { name: "EN SPACE", category: "space", replacement: " ", option: "normalizeSpaces" }],
  [0x2003, { name: "EM SPACE", category: "space", replacement: " ", option: "normalizeSpaces" }],
  [
    0x2004,
    { name: "THREE-PER-EM SPACE", category: "space", replacement: " ", option: "normalizeSpaces" },
  ],
  [
    0x2005,
    { name: "FOUR-PER-EM SPACE", category: "space", replacement: " ", option: "normalizeSpaces" },
  ],
  [
    0x2006,
    { name: "SIX-PER-EM SPACE", category: "space", replacement: " ", option: "normalizeSpaces" },
  ],
  [
    0x2007,
    { name: "FIGURE SPACE", category: "space", replacement: " ", option: "normalizeSpaces" },
  ],
  [
    0x2008,
    { name: "PUNCTUATION SPACE", category: "space", replacement: " ", option: "normalizeSpaces" },
  ],
  [0x2009, { name: "THIN SPACE", category: "space", replacement: " ", option: "normalizeSpaces" }],
  [0x200a, { name: "HAIR SPACE", category: "space", replacement: " ", option: "normalizeSpaces" }],
  [
    0x202f,
    {
      name: "NARROW NO-BREAK SPACE",
      category: "space",
      replacement: " ",
      option: "normalizeSpaces",
    },
  ],
  [
    0x205f,
    {
      name: "MEDIUM MATHEMATICAL SPACE",
      category: "space",
      replacement: " ",
      option: "normalizeSpaces",
    },
  ],
  [
    0x3000,
    { name: "IDEOGRAPHIC SPACE", category: "space", replacement: " ", option: "normalizeSpaces" },
  ],

  // Smart punctuation and dashes.
  [
    0x00ab,
    {
      name: "LEFT-POINTING DOUBLE ANGLE QUOTATION MARK",
      category: "typography",
      replacement: '"',
      option: "normalizeTypography",
    },
  ],
  [
    0x00bb,
    {
      name: "RIGHT-POINTING DOUBLE ANGLE QUOTATION MARK",
      category: "typography",
      replacement: '"',
      option: "normalizeTypography",
    },
  ],
  [
    0x2010,
    { name: "HYPHEN", category: "typography", replacement: "-", option: "normalizeTypography" },
  ],
  [
    0x2011,
    {
      name: "NON-BREAKING HYPHEN",
      category: "typography",
      replacement: "-",
      option: "normalizeTypography",
    },
  ],
  [
    0x2012,
    {
      name: "FIGURE DASH",
      category: "typography",
      replacement: "-",
      option: "normalizeTypography",
    },
  ],
  [
    0x2013,
    { name: "EN DASH", category: "typography", replacement: "-", option: "normalizeTypography" },
  ],
  [
    0x2014,
    { name: "EM DASH", category: "typography", replacement: "-", option: "normalizeTypography" },
  ],
  [
    0x2015,
    {
      name: "HORIZONTAL BAR",
      category: "typography",
      replacement: "-",
      option: "normalizeTypography",
    },
  ],
  [
    0x2018,
    {
      name: "LEFT SINGLE QUOTATION MARK",
      category: "typography",
      replacement: "'",
      option: "normalizeTypography",
    },
  ],
  [
    0x2019,
    {
      name: "RIGHT SINGLE QUOTATION MARK",
      category: "typography",
      replacement: "'",
      option: "normalizeTypography",
    },
  ],
  [
    0x201a,
    {
      name: "SINGLE LOW-9 QUOTATION MARK",
      category: "typography",
      replacement: "'",
      option: "normalizeTypography",
    },
  ],
  [
    0x201b,
    {
      name: "SINGLE HIGH-REVERSED-9 QUOTATION MARK",
      category: "typography",
      replacement: "'",
      option: "normalizeTypography",
    },
  ],
  [
    0x201c,
    {
      name: "LEFT DOUBLE QUOTATION MARK",
      category: "typography",
      replacement: '"',
      option: "normalizeTypography",
    },
  ],
  [
    0x201d,
    {
      name: "RIGHT DOUBLE QUOTATION MARK",
      category: "typography",
      replacement: '"',
      option: "normalizeTypography",
    },
  ],
  [
    0x201e,
    {
      name: "DOUBLE LOW-9 QUOTATION MARK",
      category: "typography",
      replacement: '"',
      option: "normalizeTypography",
    },
  ],
  [
    0x201f,
    {
      name: "DOUBLE HIGH-REVERSED-9 QUOTATION MARK",
      category: "typography",
      replacement: '"',
      option: "normalizeTypography",
    },
  ],
  [
    0x2026,
    {
      name: "HORIZONTAL ELLIPSIS",
      category: "typography",
      replacement: "...",
      option: "normalizeTypography",
    },
  ],
  [
    0x2039,
    {
      name: "SINGLE LEFT-POINTING ANGLE QUOTATION MARK",
      category: "typography",
      replacement: "'",
      option: "normalizeTypography",
    },
  ],
  [
    0x203a,
    {
      name: "SINGLE RIGHT-POINTING ANGLE QUOTATION MARK",
      category: "typography",
      replacement: "'",
      option: "normalizeTypography",
    },
  ],
  [
    0x2212,
    { name: "MINUS SIGN", category: "typography", replacement: "-", option: "normalizeTypography" },
  ],

  // Line endings.
  [
    0x000d,
    {
      name: "CARRIAGE RETURN",
      category: "line-ending",
      replacement: "\n",
      option: "normalizeLineEndings",
    },
  ],
  [
    0x2028,
    {
      name: "LINE SEPARATOR",
      category: "line-ending",
      replacement: "\n",
      option: "normalizeLineEndings",
    },
  ],
  [
    0x2029,
    {
      name: "PARAGRAPH SEPARATOR",
      category: "line-ending",
      replacement: "\n",
      option: "normalizeLineEndings",
    },
  ],
]);

const CATEGORY_ORDER: Record<CharCategory, number> = {
  "zero-width": 0,
  watermark: 1,
  "bidi-control": 2,
  space: 3,
  typography: 4,
  "line-ending": 5,
};

function classifyCodePoint(codePoint: number): CharInfo | null {
  const direct = CHAR_TABLE.get(codePoint);
  if (direct) return direct;

  if (codePoint >= 0xfe00 && codePoint <= 0xfe0f) {
    return {
      name: `VARIATION SELECTOR-${codePoint - 0xfe00 + 1}`,
      category: "watermark",
      replacement: "",
      option: "removeWatermarks",
    };
  }
  if (codePoint >= 0xe0100 && codePoint <= 0xe01ef) {
    return {
      name: `VARIATION SELECTOR-${codePoint - 0xe0100 + 17}`,
      category: "watermark",
      replacement: "",
      option: "removeWatermarks",
    };
  }
  if (codePoint >= 0xe0000 && codePoint <= 0xe007f) {
    let name = "TAG CHARACTER";
    if (codePoint === 0xe0001) {
      name = "LANGUAGE TAG";
    } else if (codePoint === 0xe007f) {
      name = "CANCEL TAG";
    } else if (codePoint >= 0xe0020 && codePoint <= 0xe007e) {
      name = `TAG CHARACTER (${String.fromCharCode(codePoint - 0xe0000)})`;
    }
    return { name, category: "watermark", replacement: "", option: "removeWatermarks" };
  }
  return null;
}

export function toCodePointLabel(codePoint: number): string {
  return `U+${codePoint.toString(16).toUpperCase().padStart(4, "0")}`;
}

export interface DetectedChar {
  codePoint: number;
  code: string;
  name: string;
  category: CharCategory;
  count: number;
  firstLine: number;
  firstColumn: number;
  action: DetectedAction;
  replacement: string;
  option: CleanOptionKey;
  optionEnabled: boolean;
}

export interface CleanStats {
  inputChars: number;
  outputChars: number;
  inputBytes: number;
  outputBytes: number;
  lineCount: number;
  removedCount: number;
  replacedCount: number;
  keptCount: number;
  changeCount: number;
  flaggedCount: number;
}

export type CleanResult =
  | { ok: true; cleaned: string; detected: DetectedChar[]; report: string; stats: CleanStats }
  | { ok: false; error: string; code: "empty_input" | "input_too_large" };

interface DetectionAcc {
  codePoint: number;
  name: string;
  category: CharCategory;
  replacement: string;
  option: CleanOptionKey;
  count: number;
  firstLine: number;
  firstColumn: number;
}

function byteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

function countCodePoints(value: string): number {
  let count = 0;
  let index = 0;
  while (index < value.length) {
    const codePoint = value.codePointAt(index) ?? 0;
    index += codePoint > 0xffff ? 2 : 1;
    count += 1;
  }
  return count;
}

function recordDetection(
  acc: Map<number, DetectionAcc>,
  codePoint: number,
  info: CharInfo,
  line: number,
  column: number,
): void {
  const existing = acc.get(codePoint);
  if (existing) {
    existing.count += 1;
    return;
  }
  acc.set(codePoint, {
    codePoint,
    name: info.name,
    category: info.category,
    replacement: info.replacement,
    option: info.option,
    count: 1,
    firstLine: line,
    firstColumn: column,
  });
}

function formatNumber(value: number): string {
  return value.toLocaleString("en-US");
}

function resolveOptions(options: Partial<CleanOptions>): CleanOptions {
  return {
    removeZeroWidth: options.removeZeroWidth ?? DEFAULT_OPTIONS.removeZeroWidth,
    removeWatermarks: options.removeWatermarks ?? DEFAULT_OPTIONS.removeWatermarks,
    removeBidiControls: options.removeBidiControls ?? DEFAULT_OPTIONS.removeBidiControls,
    normalizeSpaces: options.normalizeSpaces ?? DEFAULT_OPTIONS.normalizeSpaces,
    normalizeTypography: options.normalizeTypography ?? DEFAULT_OPTIONS.normalizeTypography,
    normalizeLineEndings: options.normalizeLineEndings ?? DEFAULT_OPTIONS.normalizeLineEndings,
  };
}

function describeAction(action: DetectedAction, replacement: string): string {
  if (action === "removed") return "removed";
  if (action === "kept") return "kept (option off)";
  if (replacement === " ") return "replaced with space";
  if (replacement === "\n") return "replaced with LF";
  if (replacement === "") return "removed";
  return `replaced with ${replacement}`;
}

function buildReport(stats: CleanStats, detected: DetectedChar[], options: CleanOptions): string {
  const lines = [
    "Invisible Unicode Cleaner report",
    "================================",
    `Input:   ${formatNumber(stats.inputChars)} characters | ${formatNumber(stats.inputBytes)} bytes | ${formatNumber(stats.lineCount)} lines`,
    `Output:  ${formatNumber(stats.outputChars)} characters | ${formatNumber(stats.outputBytes)} bytes`,
    `Changes: ${formatNumber(stats.removedCount)} removed | ${formatNumber(stats.replacedCount)} replaced | ${formatNumber(stats.keptCount)} kept`,
    `Options: zero-width=${options.removeZeroWidth ? "on" : "off"} | watermarks=${options.removeWatermarks ? "on" : "off"} | bidi-controls=${options.removeBidiControls ? "on" : "off"} | spaces=${options.normalizeSpaces ? "on" : "off"} | typography=${options.normalizeTypography ? "on" : "off"} | line-endings=${options.normalizeLineEndings ? "on" : "off"}`,
  ];

  if (detected.length === 0) {
    lines.push("Result:  clean - no flagged characters found.");
    lines.push("", "Detected characters", "--------------------", "(none)");
    return lines.join("\n");
  }

  if (stats.keptCount > 0) {
    lines.push(
      `Result:  ${formatNumber(stats.keptCount)} flagged occurrence${stats.keptCount === 1 ? "" : "s"} kept because the matching option is off.`,
    );
  } else {
    lines.push("Result:  clean - no flagged characters remain.");
  }

  lines.push("", "Detected characters", "--------------------");
  for (const item of detected) {
    lines.push(
      `${item.code} ${item.name} [${item.category}] x${formatNumber(item.count)} at line ${item.firstLine}, col ${item.firstColumn} -> ${describeAction(item.action, item.replacement)}`,
    );
  }
  return lines.join("\n");
}

export function cleanInvisibleText(text: string, options: Partial<CleanOptions> = {}): CleanResult {
  const inputBytes = byteLength(text);
  if (inputBytes > MAX_INPUT_BYTES) {
    return {
      ok: false,
      code: "input_too_large",
      error: `This text is ${(inputBytes / 1024).toFixed(0)} KB; the limit is ${MAX_INPUT_BYTES / 1024} KB per run. Split the text and clean each part.`,
    };
  }
  if (text.length === 0) {
    return {
      ok: false,
      code: "empty_input",
      error: "Paste or type text to scan. Empty input has nothing to clean.",
    };
  }

  const opts = resolveOptions(options);
  const out: string[] = [];
  const acc = new Map<number, DetectionAcc>();
  let line = 1;
  let column = 1;
  let removedCount = 0;
  let replacedCount = 0;
  let keptCount = 0;
  let index = 0;

  while (index < text.length) {
    const codePoint = text.codePointAt(index) ?? 0;
    const unitLength = codePoint > 0xffff ? 2 : 1;
    const raw = text.slice(index, index + unitLength);

    // A CRLF pair is one line break, so consume both code units together.
    if (codePoint === 0x0d) {
      const hasLf = text.charCodeAt(index + 1) === 0x0a;
      const crInfo = classifyCodePoint(0x0d);
      if (crInfo) recordDetection(acc, 0x0d, crInfo, line, column);
      if (opts.normalizeLineEndings) {
        out.push("\n");
        replacedCount += 1;
      } else {
        out.push(hasLf ? "\r\n" : "\r");
        keptCount += 1;
      }
      index += hasLf ? 2 : 1;
      line += 1;
      column = 1;
      continue;
    }

    const info = classifyCodePoint(codePoint);
    if (!info) {
      out.push(raw);
      if (codePoint === 0x0a) {
        line += 1;
        column = 1;
      } else {
        column += 1;
      }
      index += unitLength;
      continue;
    }

    recordDetection(acc, codePoint, info, line, column);
    if (!opts[info.option]) {
      keptCount += 1;
      out.push(raw);
    } else if (info.replacement === "") {
      removedCount += 1;
    } else {
      replacedCount += 1;
      out.push(info.replacement);
    }

    if (codePoint === 0x2028 || codePoint === 0x2029) {
      line += 1;
      column = 1;
    } else {
      column += 1;
    }
    index += unitLength;
  }

  const cleaned = out.join("");
  const detected: DetectedChar[] = [...acc.values()]
    .sort(
      (a, b) =>
        CATEGORY_ORDER[a.category] - CATEGORY_ORDER[b.category] || a.codePoint - b.codePoint,
    )
    .map((item) => {
      const optionEnabled = opts[item.option];
      const action: DetectedAction = !optionEnabled
        ? "kept"
        : item.replacement === ""
          ? "removed"
          : "replaced";
      return {
        codePoint: item.codePoint,
        code: toCodePointLabel(item.codePoint),
        name: item.name,
        category: item.category,
        count: item.count,
        firstLine: item.firstLine,
        firstColumn: item.firstColumn,
        action,
        replacement: item.replacement,
        option: item.option,
        optionEnabled,
      };
    });

  const flaggedCount = detected.reduce((sum, item) => sum + item.count, 0);
  const stats: CleanStats = {
    inputChars: countCodePoints(text),
    outputChars: countCodePoints(cleaned),
    inputBytes,
    outputBytes: byteLength(cleaned),
    lineCount: line,
    removedCount,
    replacedCount,
    keptCount,
    changeCount: removedCount + replacedCount,
    flaggedCount,
  };

  return {
    ok: true,
    cleaned,
    detected,
    report: buildReport(stats, detected, opts),
    stats,
  };
}

export const SAMPLE_OPTIONS: CleanOptions = {
  ...DEFAULT_OPTIONS,
  normalizeTypography: true,
  normalizeLineEndings: true,
};

export const SAMPLE_TEXT = [
  "\uFEFFHere is a polished paragraph from the model.",
  "It uses\u00A0non-breaking spaces, \u201Csmart quotes,\u201D and an em\u2014dash plus an ellipsis\u2026",
  "A zero\u200Bwidth space is hiding inside this word.",
  "Soft\u00ADhyphen and a word\u2060joiner are also present.",
  "A watermark payload can hide in variation selectors: A\uFE0F\u0042\uFE0E",
  "A tag character can smuggle invisible text: A\uDB40\uDC41\uDB40\uDC42",
  "The loader failed: \u201CUnexpected token\u201D in JSON.",
  "invoice\u202Etxt.exe",
].join("\n");
