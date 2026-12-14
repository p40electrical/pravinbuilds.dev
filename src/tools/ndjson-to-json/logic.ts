export const MAX_RECORDS = 250_000;
export const MAX_LINES = 1_000_000;
export const MAX_ISSUES = 25;

export interface NdjsonOptions {
  /** Pretty-print the resulting JSON array with two-space indentation. */
  pretty: boolean;
  /** Keep converting after a malformed line and report every skipped line. */
  skipInvalidLines: boolean;
  /** Strip SSE `data:` prefixes and ignore `event:`/`id:`/comment lines. */
  parseSseData: boolean;
  /** Emit integers beyond Number.MAX_SAFE_INTEGER as exact decimal strings. */
  preserveUnsafeIntegers: boolean;
  /** Sort object keys recursively so repeated conversions are byte-stable. */
  sortKeys: boolean;
}

export const DEFAULT_OPTIONS: NdjsonOptions = {
  pretty: true,
  skipInvalidLines: false,
  parseSseData: false,
  preserveUnsafeIntegers: true,
  sortKeys: false,
};

export interface NdjsonIssue {
  /** 1-based physical line number in the pasted input. */
  line: number;
  /** 1-based column reported by the JSON parser, when available. */
  column?: number;
  message: string;
  /** Short excerpt of the offending line; rendered in a ph-no-capture panel. */
  snippet: string;
}

export interface NdjsonStats {
  inputBytes: number;
  outputBytes: number;
  lineCount: number;
  recordCount: number;
  blankLineCount: number;
  invalidLineCount: number;
  sseSkippedCount: number;
  unsafeIntegerCount: number;
  preservedIntegerCount: number;
  objectCount: number;
  arrayCount: number;
  scalarCount: number;
}

export type NdjsonResult =
  | { ok: true; json: string; stats: NdjsonStats; issues: NdjsonIssue[] }
  | { ok: false; error: string; issues: NdjsonIssue[]; stats: NdjsonStats };

const MAX_SAFE_BIGINT = 9_007_199_254_740_991n;
const SNIPPET_LIMIT = 120;

export const SAMPLE_INPUT = [
  '{"ts":"2026-12-12T09:14:03.221Z","level":"info","service":"edge-render","requestId":"req_01JGD3M8T9","eventId":7312456789012345678,"route":"/blog/ndjson-to-json/","status":200,"latencyMs":38,"cache":"HIT","region":"bom1"}',
  '{"ts":"2026-12-12T09:14:04.018Z","level":"warn","service":"image-resizer","requestId":"req_01JGD3M9A1","route":"/images/hero.avif","status":304,"latencyMs":12,"cache":"HIT","region":"bom1","tags":["avif","edge"]}',
  '{"ts":"2026-12-12T09:14:05.512Z","level":"error","service":"search-index","requestId":"req_01JGD3MA22","route":"/api/search","status":503,"latencyMs":1204,"cache":"MISS","region":"sin1","error":{"code":"UPSTREAM_TIMEOUT","retryable":true,"attempts":3}}',
  '{"ts":"2026-12-12T09:14:06.004Z","level":"info","service":"edge-render","requestId":"req_01JGD3MB33","ingestNs":1765540443221000000,"route":"/blog/café-unicode/","status":200,"latencyMs":41,"cache":"MISS","region":"bom1","note":"Unicode routes and \\"quoted\\" text survive"}',
].join("\n");

function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

function snippetOf(line: string): string {
  const trimmed = line.trim();
  if (trimmed.length <= SNIPPET_LIMIT) return trimmed;
  return `${trimmed.slice(0, SNIPPET_LIMIT - 1)}…`;
}

interface ParsedIssue {
  message: string;
  column?: number;
}

function normalizeParseError(error: unknown): ParsedIssue {
  const raw = error instanceof Error ? error.message : String(error);
  const lineColumn = raw.match(/\(line \d+ column (\d+)\)/i);
  if (lineColumn) {
    return {
      message: raw.replace(/\s*\(line \d+ column \d+\)\s*$/i, "").trim(),
      column: Number(lineColumn[1]),
    };
  }
  const position = raw.match(/\bposition\s+(\d+)/i);
  if (position) {
    return {
      message: raw.replace(/\s*in JSON at position \d+.*$/i, "").trim(),
      column: Number(position[1]) + 1,
    };
  }
  return { message: raw };
}

function formatIssue(issue: NdjsonIssue): string {
  const location = issue.column ? `Line ${issue.line}, Col ${issue.column}` : `Line ${issue.line}`;
  return `${location}: ${issue.message}`;
}

interface IntegerScan {
  text: string;
  count: number;
}

/**
 * Walks a single line and counts integer literals that cannot round-trip through
 * IEEE-754 double precision. When `rewrite` is true those literals become quoted
 * strings, which keeps otherwise-lost digits in the emitted JSON.
 */
function scanUnsafeIntegers(line: string, rewrite: boolean): IntegerScan {
  const rewritten: string[] | null = rewrite ? [] : null;
  let inString = false;
  let escaped = false;
  let count = 0;
  let index = 0;

  while (index < line.length) {
    const char = line[index];

    if (inString) {
      if (rewritten) rewritten.push(char);
      if (escaped) {
        escaped = false;
      } else if (char === "\\") {
        escaped = true;
      } else if (char === '"') {
        inString = false;
      }
      index += 1;
      continue;
    }

    if (char === '"') {
      inString = true;
      if (rewritten) rewritten.push(char);
      index += 1;
      continue;
    }

    if (char === "-" || (char >= "0" && char <= "9")) {
      const start = index;
      if (char === "-") index += 1;
      const digitsStart = index;
      while (index < line.length && line[index] >= "0" && line[index] <= "9") index += 1;
      const digits = line.slice(digitsStart, index);
      const next = line[index];
      const integerOnly = digits.length > 0 && next !== "." && next !== "e" && next !== "E";
      const noInvalidLeadingZero = digits.length === 1 || digits[0] !== "0";

      if (integerOnly && noInvalidLeadingZero && digits.length >= 16) {
        const literal = line.slice(start, index);
        let unsafe = digits.length > 309;
        if (!unsafe) {
          const value = BigInt(literal);
          unsafe = value > MAX_SAFE_BIGINT || value < -MAX_SAFE_BIGINT;
        }
        if (unsafe) {
          count += 1;
          if (rewritten) rewritten.push(`"${literal}"`);
          continue;
        }
      }

      if (rewritten) rewritten.push(line.slice(start, index));
      continue;
    }

    if (rewritten) rewritten.push(char);
    index += 1;
  }

  return { text: rewritten ? rewritten.join("") : line, count };
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortValue);
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>);
    entries.sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
    return Object.fromEntries(entries.map(([key, nested]) => [key, sortValue(nested)]));
  }
  return value;
}

interface SseLine {
  text: string;
  removed: number;
  skip: boolean;
}

function unwrapSseLine(line: string): SseLine {
  const trimmed = line.trimStart();
  const indent = line.length - trimmed.length;

  if (trimmed.startsWith(":")) {
    return { text: line, removed: 0, skip: true };
  }

  if (/^(event|id|retry):/i.test(trimmed)) {
    return { text: line, removed: 0, skip: true };
  }

  const prefix = trimmed.match(/^data:\s?/);
  if (!prefix) return { text: line, removed: 0, skip: false };

  const payload = trimmed.slice(prefix[0].length);
  if (payload.trim() === "[DONE]") {
    return { text: payload, removed: indent + prefix[0].length, skip: true };
  }

  return { text: payload, removed: indent + prefix[0].length, skip: false };
}

export function convertNdjsonToJson(
  input: string,
  options: Partial<NdjsonOptions> = {},
): NdjsonResult {
  const settings: NdjsonOptions = { ...DEFAULT_OPTIONS, ...options };
  const inputBytes = byteLength(input);

  const stats: NdjsonStats = {
    inputBytes,
    outputBytes: 0,
    lineCount: 0,
    recordCount: 0,
    blankLineCount: 0,
    invalidLineCount: 0,
    sseSkippedCount: 0,
    unsafeIntegerCount: 0,
    preservedIntegerCount: 0,
    objectCount: 0,
    arrayCount: 0,
    scalarCount: 0,
  };

  if (!input.trim()) {
    return {
      ok: false,
      error: "Paste NDJSON to convert. Each line must contain one complete JSON value.",
      issues: [],
      stats,
    };
  }

  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const lines = text.split(/\r\n|\r|\n/);
  if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  stats.lineCount = lines.length;

  if (lines.length > MAX_LINES) {
    return {
      ok: false,
      error: `This input has ${lines.length.toLocaleString("en-US")} lines, which exceeds the ${MAX_LINES.toLocaleString("en-US")}-line limit. Split the export into smaller batches.`,
      issues: [],
      stats,
    };
  }

  const records: unknown[] = [];
  const issues: NdjsonIssue[] = [];

  for (let index = 0; index < lines.length; index += 1) {
    let rawLine = lines[index];
    if (rawLine.charCodeAt(0) === 0xfeff) rawLine = rawLine.slice(1);

    let line = rawLine;
    let sseOffset = 0;

    if (settings.parseSseData) {
      const unwrapped = unwrapSseLine(line);
      if (unwrapped.skip) {
        stats.sseSkippedCount += 1;
        continue;
      }
      line = unwrapped.text;
      sseOffset = unwrapped.removed;
    }

    if (!line.trim()) {
      stats.blankLineCount += 1;
      continue;
    }

    const scanned = scanUnsafeIntegers(line, settings.preserveUnsafeIntegers);
    stats.unsafeIntegerCount += scanned.count;

    let parsed: unknown;
    try {
      parsed = JSON.parse(scanned.text);
    } catch (error) {
      let parseError: unknown = error;
      if (scanned.count > 0) {
        try {
          JSON.parse(line);
        } catch (originalError) {
          parseError = originalError;
        }
      }

      const normalized = normalizeParseError(parseError);
      const issue: NdjsonIssue = {
        line: index + 1,
        column:
          normalized.column !== undefined ? normalized.column + sseOffset : sseOffset || undefined,
        message: normalized.message,
        snippet: snippetOf(rawLine),
      };
      issues.push(issue);
      stats.invalidLineCount += 1;
      stats.recordCount = records.length;

      if (!settings.skipInvalidLines) {
        return {
          ok: false,
          error: formatIssue(issue),
          issues: [issue],
          stats,
        };
      }
      continue;
    }

    if (records.length >= MAX_RECORDS) {
      stats.recordCount = records.length;
      return {
        ok: false,
        error: `This input contains more than ${MAX_RECORDS.toLocaleString("en-US")} records. Split the export into smaller batches.`,
        issues: issues.slice(0, MAX_ISSUES),
        stats,
      };
    }

    records.push(parsed);
    if (settings.preserveUnsafeIntegers) stats.preservedIntegerCount += scanned.count;
    if (Array.isArray(parsed)) stats.arrayCount += 1;
    else if (parsed !== null && typeof parsed === "object") stats.objectCount += 1;
    else stats.scalarCount += 1;
  }

  stats.recordCount = records.length;

  if (records.length === 0) {
    const skipped = stats.invalidLineCount;
    return {
      ok: false,
      error: skipped
        ? `No valid JSON records found. ${skipped} ${skipped === 1 ? "line was" : "lines were"} skipped because ${skipped === 1 ? "it is" : "they are"} not valid JSON.`
        : "No JSON records found. The input contains only blank lines.",
      issues: issues.slice(0, MAX_ISSUES),
      stats,
    };
  }

  let outputRecords: unknown[] = records;
  if (settings.sortKeys) {
    try {
      outputRecords = records.map(sortValue);
    } catch {
      return {
        ok: false,
        error: "The parsed records are nested too deeply to sort safely. Turn off Sort keys.",
        issues: issues.slice(0, MAX_ISSUES),
        stats,
      };
    }
  }

  let json: string;
  try {
    json = JSON.stringify(outputRecords, null, settings.pretty ? 2 : undefined);
  } catch {
    return {
      ok: false,
      error: "The parsed records are nested too deeply to serialize safely.",
      issues: issues.slice(0, MAX_ISSUES),
      stats,
    };
  }

  stats.outputBytes = byteLength(json);
  return {
    ok: true,
    json,
    stats,
    issues: issues.slice(0, MAX_ISSUES),
  };
}
