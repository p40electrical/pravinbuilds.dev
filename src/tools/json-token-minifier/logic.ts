/**
 * Pure JSON minification and pruning logic for LLM prompt payloads.
 * No React, DOM, or network imports so the same code runs in the tab, MCP stdio,
 * and the remote Worker.
 */

export interface MinifyOptions {
  /** Sort object keys with code-unit order at every depth for stable, cache-friendly output. */
  sortKeys: boolean;
  /** Drop null, empty string, empty array, and empty object entries (or array items). */
  pruneEmpty: boolean;
}

export interface MinifyStats {
  inputBytes: number;
  outputBytes: number;
  inputChars: number;
  outputChars: number;
  savedBytes: number;
  savedChars: number;
  savedPercent: number;
  linesBefore: number;
  linesAfter: number;
  inputEstimatedTokens: number;
  outputEstimatedTokens: number;
  savedEstimatedTokens: number;
  savedTokenPercent: number;
  keyCount: number;
  valueCount: number;
  maxDepth: number;
  prunedValues: number;
}

export type MinifyResult =
  | { ok: true; data: string; stats: MinifyStats }
  | { ok: false; error: string; line?: number; column?: number };

/** Inputs above this size are rejected before parsing to keep the tab responsive. */
export const MAX_INPUT_CHARS = 2_000_000;

/**
 * Coarse token estimate: about four characters per token.
 * Real BPE tokenizers vary with punctuation, identifiers, and non-ASCII text,
 * so use this to compare payload versions, not to predict a billed count.
 */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 4);
}

const SAMPLE_PAYLOAD = {
  tool: "search_issues",
  request_id: "req_01JQ8Z3K7A4M2P",
  ok: true,
  query: "agent context window overflow",
  took_ms: 142,
  result: {
    total: 3,
    items: [
      {
        id: "ISS-4102",
        title: "Tool output exceeds context window",
        state: "open",
        priority: "high",
        assignee: { id: "usr_88", name: "Maya Chen", team: "agents" },
        labels: ["tokens", "context"],
        description:
          "fetch_issues returns 50 full records with comments. After three tool calls the prompt is past 120k tokens and the model drops the system rules.",
        notes: null,
        attachments: [],
        internal: {},
      },
      {
        id: "ISS-4103",
        title: "Pretty-printed JSON inflates request cost",
        state: "open",
        priority: "medium",
        assignee: { id: "usr_91", name: "Tomás Rivera", team: "agents" },
        labels: ["cost", "tokens"],
        description: "The MCP bridge serializes every response with 2-space indentation.",
        notes: null,
        attachments: [],
        internal: {},
      },
      {
        id: "ISS-4107",
        title: "Add token estimate to payload preview",
        state: "closed",
        priority: "low",
        assignee: { id: "usr_88", name: "Maya Chen", team: "agents" },
        labels: ["tooling"],
        description: "Show estimated tokens before and after minifying.",
        notes: "Shipped ✓",
        attachments: [],
        internal: {},
      },
    ],
  },
  next_cursor: null,
  warnings: [],
};

export const SAMPLE_JSON = JSON.stringify(SAMPLE_PAYLOAD, null, 2);

function isPrunable(value: unknown): boolean {
  if (value === null || value === "") return true;
  if (Array.isArray(value)) return value.length === 0;
  if (typeof value === "object") return Object.keys(value as Record<string, unknown>).length === 0;
  return false;
}

interface TransformCounters {
  keyCount: number;
  valueCount: number;
  maxDepth: number;
  prunedValues: number;
}

function transformValue(
  value: unknown,
  depth: number,
  options: MinifyOptions,
  counters: TransformCounters,
): unknown {
  if (depth > counters.maxDepth) counters.maxDepth = depth;

  if (Array.isArray(value)) {
    const out: unknown[] = [];
    for (const item of value) {
      const next = transformValue(item, depth + 1, options, counters);
      if (options.pruneEmpty && isPrunable(next)) {
        counters.prunedValues += 1;
        continue;
      }
      out.push(next);
    }
    return out;
  }

  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>);
    if (options.sortKeys) {
      entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    }
    const out: Record<string, unknown> = {};
    for (const [key, child] of entries) {
      counters.keyCount += 1;
      const next = transformValue(child, depth + 1, options, counters);
      if (options.pruneEmpty && isPrunable(next)) {
        counters.prunedValues += 1;
        continue;
      }
      out[key] = next;
    }
    return out;
  }

  counters.valueCount += 1;
  return value;
}

function utf8Bytes(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}

function positionToLineColumn(input: string, position: number): { line: number; column: number } {
  const clamped = Math.max(0, Math.min(position, input.length));
  let line = 1;
  let column = 1;
  for (let index = 0; index < clamped; index += 1) {
    if (input.charCodeAt(index) === 0x0a) {
      line += 1;
      column = 1;
    } else {
      column += 1;
    }
  }
  return { line, column };
}

/** Extracts a line and column from engine-specific JSON.parse error messages. */
export function locateJsonError(
  message: string,
  input: string,
): { line?: number; column?: number } {
  const lineColumn = message.match(/line (\d+) column (\d+)/i);
  if (lineColumn) {
    return { line: Number(lineColumn[1]), column: Number(lineColumn[2]) };
  }
  const position = message.match(/position (\d+)/i);
  if (position) {
    return positionToLineColumn(input, Number(position[1]));
  }
  return {};
}

const MAX_SCAN_DEPTH = 512;

interface ScanState {
  pos: number;
}

function isDigit(ch: string): boolean {
  return ch >= "0" && ch <= "9";
}

function isHexDigit(ch: string): boolean {
  return isDigit(ch) || (ch >= "a" && ch <= "f") || (ch >= "A" && ch <= "F");
}

function skipWhitespace(text: string, state: ScanState): void {
  while (state.pos < text.length) {
    const ch = text[state.pos];
    if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") state.pos += 1;
    else break;
  }
}

function scanString(text: string, state: ScanState): number | null {
  // state.pos points at the opening quote.
  state.pos += 1;
  while (state.pos < text.length) {
    const ch = text[state.pos];
    if (ch === '"') {
      state.pos += 1;
      return null;
    }
    if (ch.charCodeAt(0) < 0x20) return state.pos;
    if (ch === "\\") {
      state.pos += 1;
      if (state.pos >= text.length) return state.pos;
      const esc = text[state.pos];
      if (
        esc === '"' ||
        esc === "\\" ||
        esc === "/" ||
        esc === "b" ||
        esc === "f" ||
        esc === "n" ||
        esc === "r" ||
        esc === "t"
      ) {
        state.pos += 1;
      } else if (esc === "u") {
        for (let offset = 1; offset <= 4; offset += 1) {
          const hex = text[state.pos + offset];
          if (hex === undefined || !isHexDigit(hex)) return state.pos + offset;
        }
        state.pos += 5;
      } else {
        return state.pos;
      }
    } else {
      state.pos += 1;
    }
  }
  return state.pos;
}

function scanNumber(text: string, state: ScanState): number | null {
  if (text[state.pos] === "-") state.pos += 1;
  if (state.pos >= text.length || !isDigit(text[state.pos])) return state.pos;
  if (text[state.pos] === "0") {
    state.pos += 1;
  } else {
    while (state.pos < text.length && isDigit(text[state.pos])) state.pos += 1;
  }
  if (text[state.pos] === ".") {
    state.pos += 1;
    if (state.pos >= text.length || !isDigit(text[state.pos])) return state.pos;
    while (state.pos < text.length && isDigit(text[state.pos])) state.pos += 1;
  }
  if (text[state.pos] === "e" || text[state.pos] === "E") {
    state.pos += 1;
    if (text[state.pos] === "+" || text[state.pos] === "-") state.pos += 1;
    if (state.pos >= text.length || !isDigit(text[state.pos])) return state.pos;
    while (state.pos < text.length && isDigit(text[state.pos])) state.pos += 1;
  }
  return null;
}

/** Returns the index of the first syntax error, or null when the text is valid JSON. */
function findSyntaxError(text: string): number | null {
  const state: ScanState = { pos: 0 };

  const scanValue = (depth: number): number | null => {
    if (depth > MAX_SCAN_DEPTH) return state.pos;
    skipWhitespace(text, state);
    if (state.pos >= text.length) return state.pos;
    const ch = text[state.pos];

    if (ch === "{") {
      state.pos += 1;
      skipWhitespace(text, state);
      if (text[state.pos] === "}") {
        state.pos += 1;
        return null;
      }
      while (true) {
        skipWhitespace(text, state);
        if (text[state.pos] !== '"') return state.pos;
        const keyError = scanString(text, state);
        if (keyError !== null) return keyError;
        skipWhitespace(text, state);
        if (text[state.pos] !== ":") return state.pos;
        state.pos += 1;
        const valueError = scanValue(depth + 1);
        if (valueError !== null) return valueError;
        skipWhitespace(text, state);
        if (text[state.pos] === ",") {
          state.pos += 1;
          continue;
        }
        if (text[state.pos] === "}") {
          state.pos += 1;
          return null;
        }
        return state.pos;
      }
    }

    if (ch === "[") {
      state.pos += 1;
      skipWhitespace(text, state);
      if (text[state.pos] === "]") {
        state.pos += 1;
        return null;
      }
      while (true) {
        const itemError = scanValue(depth + 1);
        if (itemError !== null) return itemError;
        skipWhitespace(text, state);
        if (text[state.pos] === ",") {
          state.pos += 1;
          continue;
        }
        if (text[state.pos] === "]") {
          state.pos += 1;
          return null;
        }
        return state.pos;
      }
    }

    if (ch === '"') return scanString(text, state);
    if (ch === "-" || isDigit(ch)) return scanNumber(text, state);

    for (const literal of ["true", "false", "null"]) {
      if (text.startsWith(literal, state.pos)) {
        state.pos += literal.length;
        return null;
      }
    }
    return state.pos;
  };

  const error = scanValue(0);
  if (error !== null) return error;
  skipWhitespace(text, state);
  if (state.pos < text.length) return state.pos;
  return null;
}

function locateFallbackError(input: string): { line?: number; column?: number } {
  const position = findSyntaxError(input);
  if (position === null) return {};
  return positionToLineColumn(input, position);
}

function countLines(text: string): number {
  if (!text) return 0;
  const normalized = text.replace(/\r\n?/g, "\n");
  const trimmedEnd = normalized.endsWith("\n") ? normalized.slice(0, -1) : normalized;
  return trimmedEnd.split("\n").length;
}

function roundPercent(part: number, whole: number): number {
  if (whole <= 0) return 0;
  return Math.round((part / whole) * 1000) / 10;
}

export function minifyJson(input: string, options: MinifyOptions): MinifyResult {
  const source = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const trimmed = source.trim();

  if (!trimmed) {
    return {
      ok: false,
      error: "Paste a JSON payload first, or click Load Example.",
    };
  }

  if (source.length > MAX_INPUT_CHARS) {
    return {
      ok: false,
      error: `Input is ${source.length.toLocaleString("en-US")} characters, over the ${MAX_INPUT_CHARS.toLocaleString("en-US")}-character limit. Split the payload first.`,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invalid JSON.";
    let location = locateJsonError(message, trimmed);
    if (location.line === undefined) location = locateFallbackError(trimmed);
    const prefix =
      location.line !== undefined
        ? `Invalid JSON at line ${location.line}, column ${location.column}: `
        : "Invalid JSON: ";
    return {
      ok: false,
      error: `${prefix}${message}`,
      ...(location.line !== undefined ? { line: location.line, column: location.column } : {}),
    };
  }

  const counters: TransformCounters = {
    keyCount: 0,
    valueCount: 0,
    maxDepth: 1,
    prunedValues: 0,
  };
  const transformed = transformValue(parsed, 1, options, counters);
  const data = JSON.stringify(transformed);
  const linesBefore = countLines(source);
  const linesAfter = countLines(data);

  const inputBytes = utf8Bytes(trimmed);
  const outputBytes = utf8Bytes(data);
  const savedBytes = inputBytes - outputBytes;
  const savedChars = trimmed.length - data.length;
  const inputEstimatedTokens = estimateTokens(trimmed);
  const outputEstimatedTokens = estimateTokens(data);
  const savedEstimatedTokens = inputEstimatedTokens - outputEstimatedTokens;

  const stats: MinifyStats = {
    inputBytes,
    outputBytes,
    inputChars: trimmed.length,
    outputChars: data.length,
    savedBytes,
    savedChars,
    savedPercent: roundPercent(savedBytes, inputBytes),
    linesBefore,
    linesAfter,
    inputEstimatedTokens,
    outputEstimatedTokens,
    savedEstimatedTokens,
    savedTokenPercent: roundPercent(savedEstimatedTokens, inputEstimatedTokens),
    keyCount: counters.keyCount,
    valueCount: counters.valueCount,
    maxDepth: counters.maxDepth,
    prunedValues: counters.prunedValues,
  };

  return { ok: true, data, stats };
}
