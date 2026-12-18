export const MAX_INPUT_LENGTH = 120_000;
export const DEFAULT_TIME_ZONE = "UTC";
export const MAX_REPORTED_WARNINGS = 200;

export interface ConverterOptions {
  /** IANA time zone used whenever legacy code depended on the runtime local zone. Defaults to UTC. */
  timeZone?: string;
  /** Append a short trailing `//` note to rewritten lines. Defaults to true. */
  annotate?: boolean;
}

export interface LineConversion {
  line: number;
  original: string;
  converted: string;
  changed: boolean;
  notes: string[];
}

export interface ConversionWarning {
  line: number;
  column: number;
  code: string;
  message: string;
}

export interface ConversionStats {
  lines: number;
  changedLines: number;
  dateRewrites: number;
  momentRewrites: number;
  warningCount: number;
  temporalUses: number;
}

export interface ConversionSuccess {
  ok: true;
  code: string;
  lines: LineConversion[];
  warnings: ConversionWarning[];
  stats: ConversionStats;
  timeZone: string;
  annotate: boolean;
}

export interface ConversionFailure {
  ok: false;
  error: string;
  line?: number;
  column?: number;
}

export type ConversionResult = ConversionSuccess | ConversionFailure;

export const SAMPLE_INPUT = `// Migrate legacy Date and moment.js code to Temporal
const now = new Date();
const launchIso = new Date("2027-03-13T09:00:00-05:00");
const localMeeting = new Date(2027, 2, 13, 9, 0);
const dateOnly = new Date("2027-03-15");
const monthIndex = launchIso.getMonth();
const weekday = launchIso.getDay();
const label = launchIso.toLocaleDateString("en-US");
const parsedMs = Date.parse("2027-03-13T09:00:00Z");
const deadline = moment("2027-03-13T09:00:00").add(1, "days");
const nextDay = deadline.clone().add(24, "hours");
const billedDays = moment("2027-03-15").diff(moment("2027-03-13"), "days");
const nyTime = deadline.tz("America/New_York");
const shortDate = nyTime.format("YYYY-MM-DD");
const asIso = nyTime.toISOString();
const legacy = new Date("03/13/2027");`;

export const TIME_ZONE_SUGGESTIONS = [
  "UTC",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "Europe/London",
  "Europe/Berlin",
  "Asia/Kolkata",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Australia/Sydney",
] as const;

export function isValidTimeZone(timeZone: string): boolean {
  if (!timeZone || timeZone.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

interface ValidationIssue {
  error: string;
  line: number;
  column: number;
}

function validateSource(source: string): ValidationIssue | null {
  let line = 1;
  let column = 1;
  const stack: Array<{ char: string; line: number; column: number }> = [];
  let i = 0;
  const len = source.length;
  const advance = (ch: string) => {
    if (ch === "\n") {
      line += 1;
      column = 1;
    } else {
      column += 1;
    }
  };

  while (i < len) {
    const ch = source[i];
    const next = source[i + 1];

    if (ch === "/" && next === "/") {
      while (i < len && source[i] !== "\n") {
        advance(source[i]);
        i += 1;
      }
      continue;
    }

    if (ch === "/" && next === "*") {
      const startLine = line;
      const startColumn = column;
      advance(ch);
      i += 1;
      advance("/");
      i += 1;
      let closed = false;
      while (i < len) {
        if (source[i] === "*" && source[i + 1] === "/") {
          advance("*");
          i += 1;
          advance("/");
          i += 1;
          closed = true;
          break;
        }
        advance(source[i]);
        i += 1;
      }
      if (!closed) {
        return { error: "Unterminated block comment.", line: startLine, column: startColumn };
      }
      continue;
    }

    if (ch === "'" || ch === '"') {
      const quote = ch;
      const startLine = line;
      const startColumn = column;
      advance(ch);
      i += 1;
      let closed = false;
      while (i < len) {
        const current = source[i];
        if (current === "\\") {
          advance(current);
          i += 1;
          if (i < len) {
            advance(source[i]);
            i += 1;
          }
          continue;
        }
        if (current === "\n" || current === "\r") break;
        advance(current);
        i += 1;
        if (current === quote) {
          closed = true;
          break;
        }
      }
      if (!closed) {
        return { error: "Unterminated string literal.", line: startLine, column: startColumn };
      }
      continue;
    }

    if (ch === "`") {
      const startLine = line;
      const startColumn = column;
      advance(ch);
      i += 1;
      let closed = false;
      while (i < len) {
        const current = source[i];
        if (current === "\\") {
          advance(current);
          i += 1;
          if (i < len) {
            advance(source[i]);
            i += 1;
          }
          continue;
        }
        advance(current);
        i += 1;
        if (current === "`") {
          closed = true;
          break;
        }
      }
      if (!closed) {
        return { error: "Unterminated template literal.", line: startLine, column: startColumn };
      }
      continue;
    }

    if (ch === "(" || ch === "[" || ch === "{") {
      stack.push({ char: ch, line, column });
      advance(ch);
      i += 1;
      continue;
    }

    if (ch === ")" || ch === "]" || ch === "}") {
      const expected = ch === ")" ? "(" : ch === "]" ? "[" : "{";
      const top = stack.pop();
      if (!top) {
        return {
          error: `Unexpected "${ch}" with no matching "${expected}".`,
          line,
          column,
        };
      }
      if (top.char !== expected) {
        return {
          error: `Mismatched "${ch}": expected closing for "${top.char}" opened at line ${top.line}, column ${top.column}.`,
          line,
          column,
        };
      }
      advance(ch);
      i += 1;
      continue;
    }

    advance(ch);
    i += 1;
  }

  const unclosed = stack[stack.length - 1];
  if (unclosed) {
    const closing = unclosed.char === "(" ? ")" : unclosed.char === "[" ? "]" : "}";
    return {
      error: `Unclosed "${unclosed.char}": add the matching "${closing}" or remove the bracket.`,
      line: unclosed.line,
      column: unclosed.column,
    };
  }

  return null;
}

interface ScanState {
  inBlockComment: boolean;
  inTemplate: boolean;
}

interface ProtectedSpan {
  start: number;
  end: number;
}

function scanSpans(line: string, start: ScanState): { spans: ProtectedSpan[]; next: ScanState } {
  const spans: ProtectedSpan[] = [];
  let inBlockComment = start.inBlockComment;
  let inTemplate = start.inTemplate;
  let i = 0;
  const len = line.length;

  while (i < len) {
    if (inBlockComment) {
      const close = line.indexOf("*/", i);
      if (close === -1) {
        spans.push({ start: i, end: len });
        i = len;
        break;
      }
      spans.push({ start: i, end: close + 2 });
      i = close + 2;
      inBlockComment = false;
      continue;
    }

    if (inTemplate) {
      let j = i;
      let closed = false;
      while (j < len) {
        if (line[j] === "\\") {
          j += 2;
          continue;
        }
        if (line[j] === "`") {
          j += 1;
          closed = true;
          break;
        }
        j += 1;
      }
      const end = Math.min(j, len);
      spans.push({ start: i, end });
      if (closed) {
        inTemplate = false;
        i = end;
        continue;
      }
      i = len;
      break;
    }

    const ch = line[i];
    const next = line[i + 1];
    if (ch === "/" && next === "/") {
      spans.push({ start: i, end: len });
      i = len;
      break;
    }
    if (ch === "/" && next === "*") {
      const close = line.indexOf("*/", i + 2);
      if (close === -1) {
        spans.push({ start: i, end: len });
        inBlockComment = true;
        i = len;
        break;
      }
      spans.push({ start: i, end: close + 2 });
      i = close + 2;
      continue;
    }
    if (ch === "'" || ch === '"') {
      let j = i + 1;
      while (j < len) {
        if (line[j] === "\\") {
          j += 2;
          continue;
        }
        if (line[j] === ch) {
          j += 1;
          break;
        }
        j += 1;
      }
      const end = Math.min(j, len);
      spans.push({ start: i, end });
      i = end;
      continue;
    }
    if (ch === "`") {
      let j = i + 1;
      let closed = false;
      while (j < len) {
        if (line[j] === "\\") {
          j += 2;
          continue;
        }
        if (line[j] === "`") {
          j += 1;
          closed = true;
          break;
        }
        j += 1;
      }
      const end = Math.min(j, len);
      spans.push({ start: i, end });
      if (!closed) {
        inTemplate = true;
        i = len;
        break;
      }
      i = end;
      continue;
    }
    i += 1;
  }

  return { spans, next: { inBlockComment, inTemplate } };
}

function isProtected(spans: ProtectedSpan[], index: number): boolean {
  for (const span of spans) {
    if (index < span.start) return false;
    if (index < span.end) return true;
  }
  return false;
}

function findMatchingParen(line: string, openIndex: number): number {
  let depth = 0;
  let i = openIndex;
  const len = line.length;
  while (i < len) {
    const ch = line[i];
    if (ch === "'" || ch === '"' || ch === "`") {
      const quote = ch;
      i += 1;
      while (i < len) {
        if (line[i] === "\\") {
          i += 2;
          continue;
        }
        if (line[i] === quote) {
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }
    if (ch === "/" && line[i + 1] === "/") return -1;
    if (ch === "/" && line[i + 1] === "*") {
      const close = line.indexOf("*/", i + 2);
      if (close === -1) return -1;
      i = close + 2;
      continue;
    }
    if (ch === "(") depth += 1;
    else if (ch === ")") {
      depth -= 1;
      if (depth === 0) return i;
    }
    i += 1;
  }
  return -1;
}

function splitTopLevelArgs(text: string): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  const args: string[] = [];
  let depth = 0;
  let start = 0;
  let i = 0;
  while (i < trimmed.length) {
    const ch = trimmed[i];
    if (ch === "'" || ch === '"' || ch === "`") {
      const quote = ch;
      i += 1;
      while (i < trimmed.length) {
        if (trimmed[i] === "\\") {
          i += 2;
          continue;
        }
        if (trimmed[i] === quote) {
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }
    if (ch === "(" || ch === "[" || ch === "{") depth += 1;
    else if (ch === ")" || ch === "]" || ch === "}") depth = Math.max(0, depth - 1);
    else if (ch === "," && depth === 0) {
      args.push(trimmed.slice(start, i).trim());
      start = i + 1;
    }
    i += 1;
  }
  args.push(trimmed.slice(start).trim());
  return args;
}

interface ParsedStringLiteral {
  quote: string;
  raw: string;
  value: string;
}

function parseStringLiteral(text: string): ParsedStringLiteral | null {
  const trimmed = text.trim();
  if (trimmed.length < 2) return null;
  const quote = trimmed[0];
  if (quote !== "'" && quote !== '"') return null;
  if (trimmed[trimmed.length - 1] !== quote) return null;
  let value = "";
  for (let i = 1; i < trimmed.length - 1; i += 1) {
    const ch = trimmed[i];
    if (ch === "\\") {
      const next = trimmed[i + 1];
      if (next === undefined) return null;
      if (next === quote || next === "\\") value += next;
      else if (next === "n") value += "\n";
      else if (next === "t") value += "\t";
      else value += `\\${next}`;
      i += 1;
      continue;
    }
    if (ch === quote) return null;
    value += ch;
  }
  return { quote, raw: trimmed, value };
}

const NUMERIC_LITERAL = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
const ISO_DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_DATETIME_OFFSET =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|[+-]\d{2}:\d{2})$/;
const ISO_DATETIME_LOCAL = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?$/;

function isNumericLiteral(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  return NUMERIC_LITERAL.test(trimmed.replace(/_/g, ""));
}

function isNumericLike(value: string): boolean {
  const trimmed = value.trim();
  return (
    isNumericLiteral(trimmed) ||
    /\.epochMilliseconds$/.test(trimmed) ||
    /\bDate\.now\(\)/.test(trimmed)
  );
}

function truncate(value: string, maxLength: number): string {
  return value.length <= maxLength ? value : `${value.slice(0, maxLength - 1)}…`;
}

function quoteTimeZone(timeZone: string): string {
  return JSON.stringify(timeZone);
}

interface WarningSink {
  warnings: ConversionWarning[];
  totalWarnings: number;
  warningKeys: Set<string>;
  counts: { date: number; moment: number };
}

interface LineContext {
  timeZone: string;
  line: number;
  sink: WarningSink;
  notes: string[];
  noteKeys: Set<string>;
  warn: (code: string, message: string, column: number) => void;
  note: (text: string) => void;
}

function createLineContext(timeZone: string, line: number, sink: WarningSink): LineContext {
  const notes: string[] = [];
  const noteKeys = new Set<string>();
  return {
    timeZone,
    line,
    sink,
    notes,
    noteKeys,
    warn(code, message, column) {
      const key = `${line}:${column}:${code}:${message}`;
      if (sink.warningKeys.has(key)) return;
      sink.warningKeys.add(key);
      sink.totalWarnings += 1;
      if (sink.warnings.length < MAX_REPORTED_WARNINGS) {
        sink.warnings.push({ line, column, code, message });
      }
    },
    note(text) {
      if (noteKeys.has(text)) return;
      noteKeys.add(text);
      notes.push(text);
    },
  };
}

type RegexHandler = (match: RegExpExecArray, ctx: LineContext) => string | null;

interface RegexRule {
  pattern: RegExp;
  handler: RegexHandler;
}

function applyRegexRule(
  line: string,
  state: ScanState,
  pattern: RegExp,
  handler: RegexHandler,
  ctx: LineContext,
): string {
  const spans = scanSpans(line, state).spans;
  pattern.lastIndex = 0;
  let result = "";
  let last = 0;
  let changed = false;
  let match = pattern.exec(line);

  while (match !== null) {
    if (match[0].length === 0) {
      pattern.lastIndex += 1;
      match = pattern.exec(line);
      continue;
    }
    if (!isProtected(spans, match.index)) {
      const replacement = handler(match, ctx);
      if (replacement !== null) {
        result += line.slice(last, match.index) + replacement;
        last = match.index + match[0].length;
        changed = true;
      }
    }
    match = pattern.exec(line);
  }

  return changed ? result + line.slice(last) : line;
}

type CallHandler = (
  argsText: string,
  match: RegExpExecArray,
  ctx: LineContext,
  column: number,
) => string | null;

function applyBalancedCallRule(
  line: string,
  state: ScanState,
  pattern: RegExp,
  handler: CallHandler,
  ctx: LineContext,
): string {
  let current = line;
  let cursor = 0;
  let guard = 0;

  while (cursor < current.length && guard < 1_000) {
    guard += 1;
    const spans = scanSpans(current, state).spans;
    pattern.lastIndex = cursor;
    const match = pattern.exec(current);
    if (!match) break;
    const start = match.index;
    if (isProtected(spans, start)) {
      cursor = start + match[0].length;
      continue;
    }
    const openIndex = start + match[0].length - 1;
    const closeIndex = findMatchingParen(current, openIndex);
    if (closeIndex === -1) break;
    const replacement = handler(current.slice(openIndex + 1, closeIndex), match, ctx, start + 1);
    if (replacement === null) {
      cursor = closeIndex + 1;
      continue;
    }
    const original = current.slice(start, closeIndex + 1);
    if (replacement === original) {
      cursor = closeIndex + 1;
      continue;
    }
    current = current.slice(0, start) + replacement + current.slice(closeIndex + 1);
    cursor = start + replacement.length;
  }

  return current;
}

const MOMENT_UNITS = new Map<string, string>([
  ["year", "years"],
  ["years", "years"],
  ["y", "years"],
  ["month", "months"],
  ["months", "months"],
  ["M", "months"],
  ["week", "weeks"],
  ["weeks", "weeks"],
  ["w", "weeks"],
  ["day", "days"],
  ["days", "days"],
  ["d", "days"],
  ["hour", "hours"],
  ["hours", "hours"],
  ["h", "hours"],
  ["minute", "minutes"],
  ["minutes", "minutes"],
  ["m", "minutes"],
  ["second", "seconds"],
  ["seconds", "seconds"],
  ["s", "seconds"],
  ["millisecond", "milliseconds"],
  ["milliseconds", "milliseconds"],
  ["ms", "milliseconds"],
]);

const CALENDAR_UNITS = new Set(["years", "months", "weeks", "days"]);

function toTemporalMonth(monthArg: string): string {
  const trimmed = monthArg.trim();
  if (/^[+-]?\d+$/.test(trimmed)) return String(Number(trimmed) + 1);
  return `(${trimmed}) + 1`;
}

function dateOnlyToZonedDateTime(args: RegExpExecArray, timeZoneExpression: string): string {
  return `Temporal.ZonedDateTime.from({ year: ${Number(args[1])}, month: ${Number(args[2])}, day: ${Number(args[3])}, timeZone: ${timeZoneExpression} })`;
}

type StringFlavor = "date" | "moment" | "utc" | "moment-utc" | "zone";

function convertFromStringLiteral(
  arg: string,
  ctx: LineContext,
  column: number,
  flavor: StringFlavor,
  zoneArg?: string,
): string | null {
  const literal = parseStringLiteral(arg);
  if (!literal) return null;
  const { raw, value } = literal;
  const utcFlavor = flavor === "utc" || flavor === "moment-utc";
  const zoneExpr = utcFlavor
    ? '"UTC"'
    : flavor === "zone" && zoneArg !== undefined
      ? zoneArg
      : quoteTimeZone(ctx.timeZone);

  const dateOnly = ISO_DATE_ONLY.exec(value);
  if (dateOnly) {
    if (flavor === "date") {
      ctx.warn(
        "DATE-ONLY-UTC",
        "new Date('YYYY-MM-DD') parses as UTC midnight, while the multi-argument constructor uses local time. Temporal.PlainDate.from keeps a calendar date with no time zone; use PlainDateTime or ZonedDateTime if you need a timestamp.",
        column,
      );
      ctx.note("Date-only ISO string becomes PlainDate (no time or zone)");
      return `Temporal.PlainDate.from(${raw})`;
    }
    if (flavor === "moment") {
      ctx.warn(
        "MOMENT-DATE-ONLY",
        "Moment parses date-only strings like 'YYYY-MM-DD' as local midnight. Temporal.PlainDate.from gives a calendar date with no time zone; use PlainDateTime or ZonedDateTime if you need midnight.",
        column,
      );
      ctx.note("Date-only string becomes PlainDate (no time or zone)");
      return `Temporal.PlainDate.from(${raw})`;
    }
    ctx.note("Date-only string becomes a midnight ZonedDateTime in the target zone");
    return dateOnlyToZonedDateTime(dateOnly, zoneExpr);
  }

  if (ISO_DATETIME_OFFSET.test(value)) {
    ctx.note(
      utcFlavor
        ? "Offset string becomes an Instant in UTC"
        : "Offset string becomes an Instant projected into the target zone",
    );
    return `Temporal.Instant.from(${raw}).toZonedDateTimeISO(${zoneExpr})`;
  }

  if (ISO_DATETIME_LOCAL.test(value)) {
    if (!utcFlavor && !(flavor === "zone" && zoneArg !== undefined)) {
      ctx.warn(
        "DATE-LOCAL-STRING",
        `Offset-less date-time strings were parsed in the runtime's local zone by Date/Moment. This rewrite resolves it in ${ctx.timeZone}; use Temporal.Now.timeZoneId() if you need the device zone.`,
        column,
      );
    }
    ctx.note("Offset-less date-time becomes a PlainDateTime in the target zone");
    return `Temporal.PlainDateTime.from(${raw}).toZonedDateTime(${zoneExpr})`;
  }

  ctx.warn(
    "DATE-NON-ISO",
    "Temporal only parses ISO 8601 strings. This string relied on the legacy parser; normalize it to ISO 8601 or parse it with an explicit format before converting.",
    column,
  );
  return null;
}

const NEW_DATE_CALL = /\bnew\s+Date\s*\(/g;
const DATE_UTC_CALL = /\bDate\.UTC\s*\(/g;
const DATE_PARSE_CALL = /\bDate\.parse\s*\(/g;
const MOMENT_TZ_CALL = /\bmoment\.tz\s*\(/g;
const MOMENT_CALL = /\bmoment(?:\.utc)?\s*\(/g;
const DIFF_CALL = /\.diff\s*\(/g;

function handleNewDate(
  argsText: string,
  _match: RegExpExecArray,
  ctx: LineContext,
  column: number,
): string | null {
  const args = splitTopLevelArgs(argsText);
  const tz = quoteTimeZone(ctx.timeZone);

  if (args.some((arg) => arg.startsWith("..."))) {
    ctx.warn(
      "DATE-SPREAD",
      "Spread arguments in new Date(...) cannot be translated statically; construct the Temporal value manually.",
      column,
    );
    return null;
  }

  if (args.length === 0) {
    ctx.sink.counts.date += 1;
    ctx.note("new Date() becomes the current zoned time in the configured zone");
    return `Temporal.Now.zonedDateTimeISO(${tz})`;
  }

  if (args.length === 1) {
    const arg = args[0];
    if (!arg) return null;
    if (parseStringLiteral(arg)) {
      const replacement = convertFromStringLiteral(arg, ctx, column, "date");
      if (replacement) ctx.sink.counts.date += 1;
      return replacement;
    }
    ctx.sink.counts.date += 1;
    if (/^Date\.now\(\s*\)$/.test(arg.trim())) {
      ctx.note("new Date(Date.now()) becomes the current time in the configured zone");
      return `Temporal.Now.zonedDateTimeISO(${tz})`;
    }
    ctx.note("Epoch milliseconds become an Instant projected into the configured zone");
    if (isNumericLike(arg)) {
      return `Temporal.Instant.fromEpochMilliseconds(${arg}).toZonedDateTimeISO(${tz})`;
    }
    ctx.warn(
      "DATE-COERCE",
      "new Date(value) accepts millisecond numbers, date strings, or another Date. This rewrite assumes a numeric timestamp; convert values explicitly before passing them.",
      column,
    );
    return `Temporal.Instant.fromEpochMilliseconds(Number(${arg})).toZonedDateTimeISO(${tz})`;
  }

  if (args.some((arg) => arg === "")) {
    ctx.warn(
      "DATE-ARGUMENTS",
      "new Date(...) has an empty argument slot; fix the call before converting.",
      column,
    );
    return null;
  }

  if (parseStringLiteral(args[0])) {
    ctx.warn(
      "DATE-EXTRA-ARGS",
      "new Date(string, ...) ignores the extra arguments in JavaScript; remove them and convert the string explicitly.",
      column,
    );
    return null;
  }

  ctx.sink.counts.date += 1;
  ctx.warn(
    "DATE-MONTH-INDEX",
    "The Date constructor takes a 0-based month (0 = January). This rewrite converts it to Temporal's 1-based month; review any surrounding arithmetic.",
    column,
  );
  if (/^\d{1,2}$/.test(args[0].trim()) && Number(args[0].trim()) < 100) {
    ctx.warn(
      "DATE-TWO-DIGIT-YEAR",
      "The Date constructor maps years 0-99 to 1900-1999. Temporal uses the literal year; write the full four-digit year.",
      column,
    );
  }
  ctx.note("Multi-argument Date constructor becomes a ZonedDateTime in the configured zone");
  const [year, month, day, hour, minute, second, millisecond] = args;
  const props = [`year: ${year}`, `month: ${toTemporalMonth(month)}`, `day: ${day ?? "1"}`];
  if (hour !== undefined) props.push(`hour: ${hour}`);
  if (minute !== undefined) props.push(`minute: ${minute}`);
  if (second !== undefined) props.push(`second: ${second}`);
  if (millisecond !== undefined) props.push(`millisecond: ${millisecond}`);
  props.push(`timeZone: ${tz}`);
  return `Temporal.ZonedDateTime.from({ ${props.join(", ")} })`;
}

function handleDateUtc(
  argsText: string,
  _match: RegExpExecArray,
  ctx: LineContext,
  column: number,
): string | null {
  const args = splitTopLevelArgs(argsText);
  if (args.length < 2 || args.some((arg) => arg === "" || arg.startsWith("..."))) {
    ctx.warn(
      "DATE-UTC",
      "Date.UTC() needs at least a year and a 0-based month as explicit arguments so the rewrite can map them.",
      column,
    );
    return null;
  }

  ctx.sink.counts.date += 1;
  ctx.warn(
    "DATE-MONTH-INDEX",
    "Date.UTC() takes a 0-based month (0 = January). This rewrite converts it to Temporal's 1-based month.",
    column,
  );
  if (/^\d{1,2}$/.test(args[0].trim()) && Number(args[0].trim()) < 100) {
    ctx.warn(
      "DATE-TWO-DIGIT-YEAR",
      "Date.UTC() maps years 0-99 to 1900-1999. Temporal uses the literal year; write the full four-digit year.",
      column,
    );
  }
  ctx.note("Date.UTC() becomes epoch milliseconds from a UTC ZonedDateTime");
  const [year, month, day, hour, minute, second, millisecond] = args;
  const props = [`year: ${year}`, `month: ${toTemporalMonth(month)}`, `day: ${day ?? "1"}`];
  if (hour !== undefined) props.push(`hour: ${hour}`);
  if (minute !== undefined) props.push(`minute: ${minute}`);
  if (second !== undefined) props.push(`second: ${second}`);
  if (millisecond !== undefined) props.push(`millisecond: ${millisecond}`);
  props.push(`timeZone: "UTC"`);
  return `Temporal.ZonedDateTime.from({ ${props.join(", ")} }).epochMilliseconds`;
}

function handleDateParse(
  argsText: string,
  _match: RegExpExecArray,
  ctx: LineContext,
  column: number,
): string | null {
  const args = splitTopLevelArgs(argsText);
  if (args.length !== 1 || !args[0]) {
    ctx.warn(
      "DATE-PARSE",
      "Date.parse() expects one ISO string argument here; pass a single literal so the rewrite can inspect it.",
      column,
    );
    return null;
  }
  const literal = parseStringLiteral(args[0]);
  if (!literal) {
    ctx.warn(
      "DATE-PARSE",
      "Date.parse() accepts implementation-defined formats and non-string values. Pass an explicit ISO 8601 string literal so it can be mapped to Temporal.",
      column,
    );
    return null;
  }
  const { raw, value } = literal;
  const dateOnly = ISO_DATE_ONLY.exec(value);
  if (dateOnly) {
    ctx.sink.counts.date += 1;
    ctx.note("Date.parse('YYYY-MM-DD') becomes UTC epoch milliseconds at midnight");
    return `${dateOnlyToZonedDateTime(dateOnly, '"UTC"')}.epochMilliseconds`;
  }
  if (ISO_DATETIME_OFFSET.test(value)) {
    ctx.sink.counts.date += 1;
    ctx.note("ISO offset string becomes Instant epochMilliseconds");
    return `Temporal.Instant.from(${raw}).epochMilliseconds`;
  }
  if (ISO_DATETIME_LOCAL.test(value)) {
    ctx.sink.counts.date += 1;
    ctx.warn(
      "DATE-LOCAL-STRING",
      `Offset-less date-time strings were parsed in the runtime's local zone by Date.parse(). This rewrite resolves it in ${ctx.timeZone}; use Temporal.Now.timeZoneId() if you need the device zone.`,
      column,
    );
    ctx.note("Offset-less ISO string becomes ZonedDateTime epochMilliseconds");
    return `Temporal.PlainDateTime.from(${raw}).toZonedDateTime(${quoteTimeZone(ctx.timeZone)}).epochMilliseconds`;
  }
  ctx.warn(
    "DATE-NON-ISO",
    "Temporal only parses ISO 8601 strings. This Date.parse() input relied on the legacy parser; normalize it to ISO 8601 before converting.",
    column,
  );
  return null;
}

function handleMomentTz(
  argsText: string,
  _match: RegExpExecArray,
  ctx: LineContext,
  column: number,
): string | null {
  const args = splitTopLevelArgs(argsText);
  if (args.some((arg) => arg.startsWith("..."))) {
    ctx.warn(
      "MOMENT-TZ",
      "Spread arguments in moment.tz(...) cannot be translated statically; build the ZonedDateTime manually.",
      column,
    );
    return null;
  }
  if (args.length === 0) {
    ctx.sink.counts.moment += 1;
    ctx.note("moment.tz() with no arguments becomes the current time in the configured zone");
    return `Temporal.Now.zonedDateTimeISO(${quoteTimeZone(ctx.timeZone)})`;
  }
  if (args.length === 1) {
    const zoneLiteral = parseStringLiteral(args[0]);
    if (zoneLiteral && isValidTimeZone(zoneLiteral.value)) {
      ctx.sink.counts.moment += 1;
      ctx.note("moment.tz(zone) with no input becomes the current time in that zone");
      return `Temporal.Now.zonedDateTimeISO(${zoneLiteral.raw})`;
    }
    ctx.warn(
      "MOMENT-TZ",
      "moment.tz() needs an explicit IANA zone or an input plus a zone; pass a valid zone literal so the rewrite can use it.",
      column,
    );
    return null;
  }
  if (args.length === 2) {
    const [inputArg, zoneArg] = args;
    if (!inputArg || !zoneArg) return null;
    const zoneLiteral = parseStringLiteral(zoneArg);
    if (zoneLiteral && !isValidTimeZone(zoneLiteral.value)) {
      ctx.warn(
        "MOMENT-TZ",
        `Unknown IANA time zone "${truncate(zoneLiteral.value, 40)}" in moment.tz(); fix the zone before converting.`,
        column,
      );
      return null;
    }
    if (!parseStringLiteral(inputArg)) {
      ctx.warn(
        "MOMENT-ARG",
        "moment.tz() input is not a string literal. Convert the input to Temporal.PlainDateTime or Temporal.Instant explicitly, then call toZonedDateTime(zone).",
        column,
      );
      return null;
    }
    const replacement = convertFromStringLiteral(inputArg, ctx, column, "zone", zoneArg);
    if (!replacement) return null;
    ctx.sink.counts.moment += 1;
    ctx.note("moment.tz(input, zone) becomes an explicit ZonedDateTime in that zone");
    return replacement;
  }
  ctx.warn(
    "MOMENT-TZ",
    "moment.tz() with more than two arguments is not supported by this converter; convert it manually.",
    column,
  );
  return null;
}

function handleMoment(
  argsText: string,
  match: RegExpExecArray,
  ctx: LineContext,
  column: number,
): string | null {
  const isUtc = match[0].includes(".utc");
  const args = splitTopLevelArgs(argsText);
  const tz = isUtc ? '"UTC"' : quoteTimeZone(ctx.timeZone);

  if (args.some((arg) => arg.startsWith("..."))) {
    ctx.warn(
      "MOMENT-ARG",
      "Spread arguments in moment(...) cannot be translated statically; construct the Temporal value manually.",
      column,
    );
    return null;
  }

  if (args.length === 0) {
    ctx.sink.counts.moment += 1;
    ctx.note(
      isUtc
        ? "moment.utc() becomes the current time in UTC"
        : "moment() becomes the current time in the configured zone",
    );
    return `Temporal.Now.zonedDateTimeISO(${tz})`;
  }

  if (args.length > 1) {
    ctx.warn(
      "MOMENT-ARG",
      "Moment's multi-argument parser (input, format, locale) is not directly translatable; parse the input into an ISO string or PlainDateTime first.",
      column,
    );
    return null;
  }

  const arg = args[0];
  if (!arg) return null;
  if (parseStringLiteral(arg)) {
    const replacement = convertFromStringLiteral(arg, ctx, column, isUtc ? "utc" : "moment");
    if (replacement) ctx.sink.counts.moment += 1;
    return replacement;
  }

  ctx.sink.counts.moment += 1;
  if (isNumericLike(arg)) {
    ctx.note("Epoch milliseconds become an Instant projected into the target zone");
    return `Temporal.Instant.fromEpochMilliseconds(${arg}).toZonedDateTimeISO(${tz})`;
  }
  ctx.warn(
    "MOMENT-ARG",
    "Moment accepts numbers, arrays, objects, and Date values; Temporal constructors are strict. This rewrite treats the argument as epoch milliseconds via Number(); convert non-numeric inputs explicitly.",
    column,
  );
  return `Temporal.Instant.fromEpochMilliseconds(Number(${arg})).toZonedDateTimeISO(${tz})`;
}

function handleDiff(
  argsText: string,
  _match: RegExpExecArray,
  ctx: LineContext,
  column: number,
): string | null {
  const args = splitTopLevelArgs(argsText);
  if (args.length === 0 || args.length > 2) {
    ctx.warn(
      "MOMENT-DIFF",
      "This converter handles moment .diff(other) and .diff(other, unit). A third float argument is unnecessary because Temporal Duration.total() already returns a floating-point number.",
      column,
    );
    return null;
  }
  const other = args[0];
  if (!other) return null;
  let unitRaw = "milliseconds";
  if (args.length === 2) {
    const literal = parseStringLiteral(args[1]);
    if (!literal) {
      ctx.warn(
        "MOMENT-DIFF",
        "The .diff() unit must be a string literal so it can be mapped to a Temporal unit.",
        column,
      );
      return null;
    }
    unitRaw = literal.value;
  }
  const unit = MOMENT_UNITS.get(unitRaw);
  if (!unit) {
    ctx.warn(
      "MOMENT-UNIT",
      `Moment unit "${truncate(unitRaw, 24)}" has no direct Temporal duration field; use units like days, hours, or months.`,
      column,
    );
    return null;
  }
  ctx.sink.counts.moment += 1;
  ctx.warn(
    "MOMENT-DIFF",
    "moment .diff() truncates toward zero by default; Temporal Duration.total() returns a floating-point number. Wrap the result in Math.trunc() if you need Moment's behaviour.",
    column,
  );
  ctx.note(
    `moment .diff(other${args.length === 2 ? `, "${unitRaw}"` : ""}) becomes .since(other).total()`,
  );
  return `.since(${other}, { largestUnit: "${unit}" }).total({ unit: "${unit}", relativeTo: ${other} })`;
}

function simplePropertyRule(
  pattern: RegExp,
  replacement: string,
  noteText: string,
  kind: "date" | "moment",
): RegexRule {
  return {
    pattern,
    handler: (_match, ctx) => {
      if (kind === "date") ctx.sink.counts.date += 1;
      else ctx.sink.counts.moment += 1;
      ctx.note(noteText);
      return replacement;
    },
  };
}

const GETTER_NOTE = "Date getters become Temporal properties";
const UTC_GETTER_NOTE =
  "UTC getters become .withTimeZone('UTC') properties; the receiver must be a ZonedDateTime (or use .toZonedDateTimeISO('UTC') on an Instant)";
const MOMENT_GETTER_NOTE = "Moment getter methods become Temporal properties";

const REGEX_RULES: RegexRule[] = [
  {
    pattern: /\bDate\.now\(\s*\)/g,
    handler: (_match, ctx) => {
      ctx.sink.counts.date += 1;
      ctx.note("Date.now() becomes exact epoch milliseconds from Temporal.Now.instant()");
      return "Temporal.Now.instant().epochMilliseconds";
    },
  },
  {
    pattern: /\.(?:add|subtract)\(\s*\{/g,
    handler: (match, ctx) => {
      ctx.warn(
        "MOMENT-MUTATION",
        "Moment .add()/.subtract() mutate the original moment and return it; Temporal .add()/.subtract() return a new immutable value. Assign the result, e.g. x = x.add(...).",
        match.index + 1,
      );
      return null;
    },
  },
  {
    pattern: /\.(add|subtract)\(\s*([^,;]+?)\s*,\s*(['"])([A-Za-z]+)\3\s*\)/g,
    handler: (match, ctx) => {
      const method = match[1];
      const amount = match[2].trim();
      const unitRaw = match[4];
      const unit = MOMENT_UNITS.get(unitRaw);
      const column = match.index + 1;
      if (!unit) {
        ctx.warn(
          "MOMENT-UNIT",
          `Moment unit "${truncate(unitRaw, 24)}" has no direct Temporal duration field; use units like days, hours, or months.`,
          column,
        );
        return null;
      }
      ctx.sink.counts.moment += 1;
      ctx.note(`moment .${method}(amount, "${unitRaw}") becomes .${method}({ ${unit}: amount })`);
      if (CALENDAR_UNITS.has(unit)) {
        ctx.warn(
          "MOMENT-DST",
          `Moment .${method}(amount, "${unitRaw}") adds calendar units in local time; Temporal ZonedDateTime.${method}({ ${unit}: ... }) is DST-aware. Use { hours: 24 } or an Instant if you meant exact elapsed time.`,
          column,
        );
      }
      return `.${method}({ ${unit}: ${amount} })`;
    },
  },
  {
    pattern: /\.startOf\(\s*(['"])([A-Za-z]+)\1\s*\)/g,
    handler: (match, ctx) => {
      const unit = match[2].toLowerCase();
      const column = match.index + 1;
      if (unit === "day") {
        ctx.sink.counts.moment += 1;
        ctx.note("moment .startOf('day') becomes .startOfDay()");
        return ".startOfDay()";
      }
      if (unit === "month") {
        ctx.sink.counts.moment += 1;
        ctx.note("moment .startOf('month') becomes .with({ day: 1 }).startOfDay()");
        return ".with({ day: 1 }).startOfDay()";
      }
      if (unit === "year") {
        ctx.sink.counts.moment += 1;
        ctx.note("moment .startOf('year') becomes .with({ month: 1, day: 1 }).startOfDay()");
        return ".with({ month: 1, day: 1 }).startOfDay()";
      }
      if (unit === "week") {
        ctx.warn(
          "MOMENT-STARTOF",
          "moment .startOf('week') depends on locale week-start rules. Temporal has no week-start operation; compute it explicitly from .dayOfWeek.",
          column,
        );
        return null;
      }
      ctx.warn(
        "MOMENT-STARTOF",
        `moment .startOf('${truncate(unit, 20)}') has no one-call Temporal equivalent. Use .with({ ... }) or .round({ smallestUnit: '${truncate(unit, 20)}', roundingMode: 'floor' }).`,
        column,
      );
      return null;
    },
  },
  {
    pattern: /\.endOf\(\s*(['"])([A-Za-z]+)\1\s*\)/g,
    handler: (match, ctx) => {
      const unit = match[2].toLowerCase();
      const column = match.index + 1;
      let replacement: string | null = null;
      if (unit === "day") {
        replacement = ".startOfDay().add({ days: 1 }).subtract({ nanoseconds: 1 })";
      } else if (unit === "month") {
        replacement =
          ".with({ day: 1 }).add({ months: 1 }).startOfDay().subtract({ nanoseconds: 1 })";
      } else if (unit === "year") {
        replacement =
          ".with({ month: 1, day: 1 }).add({ years: 1 }).startOfDay().subtract({ nanoseconds: 1 })";
      }
      if (!replacement) {
        ctx.warn(
          "MOMENT-ENDOF",
          `moment .endOf('${truncate(unit, 20)}') has no direct Temporal equivalent. Use .round() or build the boundary explicitly with .with()/.add()/.subtract().`,
          column,
        );
        return null;
      }
      ctx.sink.counts.moment += 1;
      const period = unit === "day" ? "day" : unit;
      ctx.warn(
        "MOMENT-ENDOF",
        `moment .endOf('${unit}') stopped at .999 ms; this Temporal expression stops one nanosecond before the next ${period}.`,
        column,
      );
      ctx.note(`moment .endOf('${unit}') becomes one nanosecond before the next ${period}`);
      return replacement;
    },
  },
  {
    pattern: /\.format\(\s*(['"])YYYY-MM-DD\1\s*\)/g,
    handler: (_match, ctx) => {
      ctx.sink.counts.moment += 1;
      ctx.note("moment .format('YYYY-MM-DD') becomes .toPlainDate().toString()");
      return ".toPlainDate().toString()";
    },
  },
  {
    pattern: /\.format\(\s*\)/g,
    handler: (match, ctx) => {
      ctx.sink.counts.moment += 1;
      ctx.warn(
        "MOMENT-FORMAT",
        "moment .format() returns a local-offset string without brackets; Temporal .toString() includes the offset and bracketed time zone. Use Intl.DateTimeFormat or .toLocaleString() for display text.",
        match.index + 1,
      );
      ctx.note("moment .format() becomes .toString() (includes the bracketed zone)");
      return ".toString()";
    },
  },
  {
    pattern: /\.format\s*\(/g,
    handler: (match, ctx) => {
      ctx.warn(
        "MOMENT-FORMAT",
        "Temporal has no .format(formatString). Replace moment tokens with Intl.DateTimeFormat options or extract parts with .toPlainDate().toString() / .toPlainTime().toString().",
        match.index + 1,
      );
      return null;
    },
  },
  {
    pattern: /\.tz\(\s*(['"])([^'"]*)\1\s*\)/g,
    handler: (match, ctx) => {
      const zone = match[2];
      const column = match.index + 1;
      if (!isValidTimeZone(zone)) {
        ctx.warn(
          "MOMENT-TZ",
          `Unknown IANA time zone "${truncate(zone, 40)}" in .tz(); fix the zone before converting.`,
          column,
        );
        return null;
      }
      ctx.sink.counts.moment += 1;
      ctx.warn(
        "MOMENT-TZ",
        "moment-timezone .tz(zone) keeps the same instant and changes the display zone, like ZonedDateTime.withTimeZone(zone). If the receiver is an Instant, call .toZonedDateTimeISO(zone) instead.",
        column,
      );
      ctx.note("moment .tz(zone) becomes .withTimeZone(zone)");
      return `.withTimeZone(${JSON.stringify(zone)})`;
    },
  },
  simplePropertyRule(
    /\.utc\(\s*\)/g,
    '.withTimeZone("UTC")',
    "moment .utc() becomes .withTimeZone('UTC')",
    "moment",
  ),
  {
    pattern: /\.local\(\s*\)/g,
    handler: (match, ctx) => {
      ctx.sink.counts.moment += 1;
      ctx.warn(
        "MOMENT-LOCAL",
        `Moment .local() converts to the runtime's local zone; this rewrite uses the configured zone ${ctx.timeZone}. Use Temporal.Now.timeZoneId() for the device zone.`,
        match.index + 1,
      );
      ctx.note("moment .local() becomes .withTimeZone(configured zone)");
      return `.withTimeZone(${quoteTimeZone(ctx.timeZone)})`;
    },
  },
  {
    pattern: /\.clone\(\s*\)/g,
    handler: (_match, ctx) => {
      ctx.sink.counts.moment += 1;
      ctx.note("moment .clone() removed: Temporal values are immutable");
      return "";
    },
  },
  {
    pattern: /\.unix\(\s*\)/g,
    handler: (_match, ctx) => {
      ctx.sink.counts.moment += 1;
      ctx.note("moment .unix() becomes .epochSeconds");
      return ".epochSeconds";
    },
  },
  {
    pattern: /\.toDate\(\s*\)/g,
    handler: (match, ctx) => {
      ctx.warn(
        "MOMENT-TODATE",
        "Temporal has no .toDate(). Keep Temporal values inside the app; convert at a legacy boundary with new Date(value.epochMilliseconds) if needed.",
        match.index + 1,
      );
      return null;
    },
  },
  {
    pattern: /\.isValid\(\s*\)/g,
    handler: (match, ctx) => {
      ctx.warn(
        "MOMENT-ISVALID",
        "Temporal.from() throws RangeError on invalid input instead of returning an invalid object. Wrap parsing in try/catch.",
        match.index + 1,
      );
      return null;
    },
  },
  {
    pattern: /\.(?:isBefore|isAfter|isSame|isSameOrBefore|isSameOrAfter|isBetween)\(/g,
    handler: (match, ctx) => {
      ctx.warn(
        "MOMENT-COMPARE",
        "Temporal has no instance comparison methods: use Temporal.ZonedDateTime.compare(a, b) (or Instant.compare / PlainDate.compare) and check the returned -1, 0, or 1.",
        match.index + 1,
      );
      return null;
    },
  },
  {
    pattern: /\.month\(\s*\)/g,
    handler: (match, ctx) => {
      ctx.sink.counts.moment += 1;
      ctx.warn(
        "MOMENT-MONTH",
        "Moment .month() is 0-11; Temporal .month is 1-12. Subtract 1 if you need a zero-based index.",
        match.index + 1,
      );
      ctx.note("moment .month() becomes .month (1-based in Temporal)");
      return ".month";
    },
  },
  {
    pattern: /\.date\(\s*\)/g,
    handler: (_match, ctx) => {
      ctx.sink.counts.moment += 1;
      ctx.note("moment .date() becomes .day (day of month)");
      return ".day";
    },
  },
  {
    pattern: /\.day\(\s*\)/g,
    handler: (match, ctx) => {
      ctx.sink.counts.moment += 1;
      ctx.warn(
        "MOMENT-WEEKDAY",
        "Moment .day() is 0 (Sunday)-6 (Saturday); Temporal .dayOfWeek is 1 (Monday)-7 (Sunday). Use value.dayOfWeek % 7 for the old numbering.",
        match.index + 1,
      );
      ctx.note("moment .day() becomes .dayOfWeek (1 = Monday to 7 = Sunday)");
      return ".dayOfWeek";
    },
  },
  simplePropertyRule(/\.year\(\s*\)/g, ".year", MOMENT_GETTER_NOTE, "moment"),
  simplePropertyRule(/\.hour\(\s*\)/g, ".hour", MOMENT_GETTER_NOTE, "moment"),
  simplePropertyRule(/\.minute\(\s*\)/g, ".minute", MOMENT_GETTER_NOTE, "moment"),
  simplePropertyRule(/\.second\(\s*\)/g, ".second", MOMENT_GETTER_NOTE, "moment"),
  simplePropertyRule(/\.millisecond\(\s*\)/g, ".millisecond", MOMENT_GETTER_NOTE, "moment"),
  simplePropertyRule(/\.getFullYear\(\s*\)/g, ".year", GETTER_NOTE, "date"),
  {
    pattern: /\.getMonth\(\s*\)/g,
    handler: (match, ctx) => {
      ctx.sink.counts.date += 1;
      ctx.warn(
        "DATE-GET-MONTH",
        "Date.getMonth() returns 0-11; Temporal .month is 1-12. Subtract 1 for a zero-based index, watching operator precedence.",
        match.index + 1,
      );
      ctx.note("getMonth() becomes .month (1-based in Temporal)");
      return ".month";
    },
  },
  simplePropertyRule(/\.getDate\(\s*\)/g, ".day", GETTER_NOTE, "date"),
  {
    pattern: /\.getDay\(\s*\)/g,
    handler: (match, ctx) => {
      ctx.sink.counts.date += 1;
      ctx.warn(
        "DATE-GET-DAY",
        "Date.getDay() returns 0 (Sunday)-6 (Saturday); Temporal .dayOfWeek is 1 (Monday)-7 (Sunday). value.dayOfWeek % 7 gives the old Sunday=0 numbering.",
        match.index + 1,
      );
      ctx.note("getDay() becomes .dayOfWeek (1 = Monday to 7 = Sunday)");
      return ".dayOfWeek";
    },
  },
  simplePropertyRule(/\.getHours\(\s*\)/g, ".hour", GETTER_NOTE, "date"),
  simplePropertyRule(/\.getMinutes\(\s*\)/g, ".minute", GETTER_NOTE, "date"),
  simplePropertyRule(/\.getSeconds\(\s*\)/g, ".second", GETTER_NOTE, "date"),
  simplePropertyRule(/\.getMilliseconds\(\s*\)/g, ".millisecond", GETTER_NOTE, "date"),
  simplePropertyRule(
    /\.getUTCFullYear\(\s*\)/g,
    '.withTimeZone("UTC").year',
    UTC_GETTER_NOTE,
    "date",
  ),
  {
    pattern: /\.getUTCMonth\(\s*\)/g,
    handler: (match, ctx) => {
      ctx.sink.counts.date += 1;
      ctx.warn(
        "DATE-GET-MONTH",
        "Date.getUTCMonth() returns 0-11; Temporal .month is 1-12. Subtract 1 for a zero-based index, watching operator precedence.",
        match.index + 1,
      );
      ctx.note("getUTCMonth() becomes .withTimeZone('UTC').month (1-based in Temporal)");
      return '.withTimeZone("UTC").month';
    },
  },
  simplePropertyRule(/\.getUTCDate\(\s*\)/g, '.withTimeZone("UTC").day', UTC_GETTER_NOTE, "date"),
  {
    pattern: /\.getUTCDay\(\s*\)/g,
    handler: (match, ctx) => {
      ctx.sink.counts.date += 1;
      ctx.warn(
        "DATE-GET-DAY",
        "Date.getUTCDay() returns 0 (Sunday)-6 (Saturday); Temporal .dayOfWeek is 1 (Monday)-7 (Sunday). Use value.withTimeZone('UTC').dayOfWeek % 7 for the old numbering.",
        match.index + 1,
      );
      ctx.note("getUTCDay() becomes .withTimeZone('UTC').dayOfWeek (1 = Monday to 7 = Sunday)");
      return '.withTimeZone("UTC").dayOfWeek';
    },
  },
  simplePropertyRule(/\.getUTCHours\(\s*\)/g, '.withTimeZone("UTC").hour', UTC_GETTER_NOTE, "date"),
  simplePropertyRule(
    /\.getUTCMinutes\(\s*\)/g,
    '.withTimeZone("UTC").minute',
    UTC_GETTER_NOTE,
    "date",
  ),
  simplePropertyRule(
    /\.getUTCSeconds\(\s*\)/g,
    '.withTimeZone("UTC").second',
    UTC_GETTER_NOTE,
    "date",
  ),
  simplePropertyRule(
    /\.getUTCMilliseconds\(\s*\)/g,
    '.withTimeZone("UTC").millisecond',
    UTC_GETTER_NOTE,
    "date",
  ),
  {
    pattern: /\.getTime\(\s*\)/g,
    handler: (_match, ctx) => {
      ctx.sink.counts.date += 1;
      ctx.note("getTime() becomes .epochMilliseconds");
      return ".epochMilliseconds";
    },
  },
  {
    pattern: /\.valueOf\(\s*\)/g,
    handler: (match, ctx) => {
      ctx.sink.counts.date += 1;
      ctx.warn(
        "VALUE-OF",
        "Mapped .valueOf() to .epochMilliseconds. Only do this when the receiver is a Date, moment, or Temporal value with an epoch; other objects are unaffected.",
        match.index + 1,
      );
      ctx.note("valueOf() becomes .epochMilliseconds");
      return ".epochMilliseconds";
    },
  },
  {
    pattern: /\.getTimezoneOffset\(\s*\)/g,
    handler: (match, ctx) => {
      ctx.warn(
        "TZ-OFFSET",
        "Temporal has no getTimezoneOffset(): read ZonedDateTime.offset (a string such as '-05:00') or offsetNanoseconds / 60e9 for signed minutes.",
        match.index + 1,
      );
      return null;
    },
  },
  {
    pattern: /\.toISOString\(\s*\)/g,
    handler: (_match, ctx) => {
      ctx.sink.counts.date += 1;
      ctx.note("toISOString() becomes .toInstant().toString() (UTC ISO with Z)");
      return ".toInstant().toString()";
    },
  },
  {
    pattern: /\.toLocaleDateString\s*\(/g,
    handler: (match, ctx) => {
      ctx.warn(
        "DATE-LOCALE",
        "Temporal has no toLocaleDateString(). Use .toLocaleString(locales, { dateStyle: 'short' }) or .toLocaleString(locales, { year: 'numeric', month: 'short', day: 'numeric' }).",
        match.index + 1,
      );
      return null;
    },
  },
  {
    pattern: /\.toLocaleTimeString\s*\(/g,
    handler: (match, ctx) => {
      ctx.warn(
        "DATE-LOCALE",
        "Temporal has no toLocaleTimeString(). Use .toLocaleString(locales, { timeStyle: 'short' }) or .toLocaleString(locales, { hour: 'numeric', minute: '2-digit' }).",
        match.index + 1,
      );
      return null;
    },
  },
  {
    pattern: /\.(?:toDateString|toTimeString|toUTCString)\s*\(/g,
    handler: (match, ctx) => {
      ctx.warn(
        "DATE-TOSTRING",
        "Temporal has no toDateString(), toTimeString(), or toUTCString(). Use .toPlainDate().toString() for ISO dates, .toLocaleString(...) for localized text, or Intl.DateTimeFormat for RFC-style UTC output.",
        match.index + 1,
      );
      return null;
    },
  },
  {
    pattern:
      /\.(?:setTime|setMilliseconds|setUTCMilliseconds|setSeconds|setUTCSeconds|setMinutes|setUTCMinutes|setHours|setUTCHours|setDate|setUTCDate|setMonth|setUTCMonth|setFullYear|setUTCFullYear)\(/g,
    handler: (match, ctx) => {
      ctx.warn(
        "DATE-MUTATION",
        "Date setters mutate the original object and return epoch milliseconds. Temporal values are immutable: rewrite as value = value.with({ ... }), .add(), or .subtract().",
        match.index + 1,
      );
      return null;
    },
  },
  {
    pattern: /(?::\s*|as\s+|<\s*)Date\b/g,
    handler: (match, ctx) => {
      ctx.warn(
        "DATE-TYPE",
        "TypeScript type Date: use Temporal.ZonedDateTime for zone-aware timestamps, Temporal.Instant for exact instants, or Temporal.PlainDate for calendar dates.",
        match.index + 1,
      );
      return null;
    },
  },
];

interface ProcessedLine {
  line: string;
  changed: boolean;
  notes: string[];
  nextState: ScanState;
}

function processLine(
  original: string,
  lineNumber: number,
  startState: ScanState,
  timeZone: string,
  sink: WarningSink,
  annotate: boolean,
): ProcessedLine {
  const ctx = createLineContext(timeZone, lineNumber, sink);
  let current = original;

  current = applyBalancedCallRule(current, startState, MOMENT_TZ_CALL, handleMomentTz, ctx);
  current = applyBalancedCallRule(current, startState, MOMENT_CALL, handleMoment, ctx);
  current = applyBalancedCallRule(current, startState, NEW_DATE_CALL, handleNewDate, ctx);
  current = applyBalancedCallRule(current, startState, DATE_UTC_CALL, handleDateUtc, ctx);
  current = applyBalancedCallRule(current, startState, DATE_PARSE_CALL, handleDateParse, ctx);
  current = applyBalancedCallRule(current, startState, DIFF_CALL, handleDiff, ctx);

  for (const rule of REGEX_RULES) {
    current = applyRegexRule(current, startState, rule.pattern, rule.handler, ctx);
  }

  const nextState = scanSpans(current, startState).next;
  const changed = current !== original;
  const finalLine =
    changed && annotate && ctx.notes.length > 0 ? `${current} // ${ctx.notes.join("; ")}` : current;
  return { line: finalLine, changed, notes: ctx.notes, nextState };
}

function failure(error: string, line?: number, column?: number): ConversionFailure {
  const result: ConversionFailure = { ok: false, error };
  if (line !== undefined) result.line = line;
  if (column !== undefined) result.column = column;
  return result;
}

export function convertDateToTemporal(
  source: string,
  options: ConverterOptions = {},
): ConversionResult {
  if (typeof source !== "string" || !source.trim()) {
    return failure("Paste JavaScript Date or moment.js code to convert.");
  }

  const normalized = source.replace(/\r\n?/g, "\n");
  if (normalized.length > MAX_INPUT_LENGTH) {
    return failure(
      `Input is ${normalized.length.toLocaleString("en-US")} characters; the converter accepts up to ${MAX_INPUT_LENGTH.toLocaleString("en-US")} characters per run.`,
    );
  }

  const timeZone = options.timeZone === undefined ? DEFAULT_TIME_ZONE : options.timeZone.trim();
  if (!timeZone) {
    return failure("Enter an IANA time zone such as UTC or America/New_York.");
  }
  if (!isValidTimeZone(timeZone)) {
    return failure(
      `Unknown time zone "${truncate(timeZone, 48)}". Use an IANA name such as UTC, Europe/London, or America/New_York.`,
    );
  }

  const annotate = options.annotate !== false;
  const issue = validateSource(normalized);
  if (issue) return failure(issue.error, issue.line, issue.column);

  const sink: WarningSink = {
    warnings: [],
    totalWarnings: 0,
    warningKeys: new Set<string>(),
    counts: { date: 0, moment: 0 },
  };

  const sourceLines = normalized.split("\n");
  const convertedLines: string[] = [];
  const lineDetails: LineConversion[] = [];
  let state: ScanState = { inBlockComment: false, inTemplate: false };
  let changedLines = 0;

  for (let index = 0; index < sourceLines.length; index += 1) {
    const original = sourceLines[index];
    const processed = processLine(original, index + 1, state, timeZone, sink, annotate);
    state = processed.nextState;
    convertedLines.push(processed.line);
    if (processed.changed) changedLines += 1;
    lineDetails.push({
      line: index + 1,
      original,
      converted: processed.line,
      changed: processed.changed,
      notes: processed.notes,
    });
  }

  const code = convertedLines.join("\n");
  const temporalUses = (code.match(/Temporal\./g) ?? []).length;
  const warnings = [...sink.warnings].sort(
    (a, b) => a.line - b.line || a.column - b.column || a.code.localeCompare(b.code),
  );

  return {
    ok: true,
    code,
    lines: lineDetails,
    warnings,
    stats: {
      lines: sourceLines.length,
      changedLines,
      dateRewrites: sink.counts.date,
      momentRewrites: sink.counts.moment,
      warningCount: sink.totalWarnings,
      temporalUses,
    },
    timeZone,
    annotate,
  };
}
