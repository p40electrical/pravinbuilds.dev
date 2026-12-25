/**
 * Pure cron expression parser, timezone-aware next-run engine, DST warning
 * generator, and UTC cron generator.
 *
 * No React, DOM, network, or storage imports. Timezone math uses the built-in
 * Intl.DateTimeFormat database so the same code runs in the browser tab,
 * Vitest, and the MCP adapter.
 */

export const MAX_EXPRESSION_LENGTH = 1024;
export const MAX_TIME_ZONE_LENGTH = 64;
export const MAX_RUNS = 50;
export const DEFAULT_RUNS = 8;
export const MAX_LOOKAHEAD_DAYS = 366 * 12;
export const DST_HORIZON_DAYS = 366;
export const DEFAULT_SCHEDULE_TIME_ZONE = "UTC";
export const DEFAULT_COMPARE_TIME_ZONE = "Asia/Kolkata";

export const SAMPLE_EXPRESSION = "30 2 * * *";
export const SAMPLE_STATE = {
  expression: SAMPLE_EXPRESSION,
  scheduleTimeZone: "America/New_York",
  compareTimeZone: DEFAULT_COMPARE_TIME_ZONE,
  from: "",
};

export const TIME_ZONE_SUGGESTIONS = [
  "UTC",
  "Asia/Kolkata",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "Europe/London",
  "Europe/Berlin",
  "Europe/Paris",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Australia/Sydney",
] as const;

export const WEEKDAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

export const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

export const MACRO_EXPANSIONS: Record<string, string> = {
  "@yearly": "0 0 1 1 *",
  "@annually": "0 0 1 1 *",
  "@monthly": "0 0 1 * *",
  "@weekly": "0 0 * * 0",
  "@daily": "0 0 * * *",
  "@midnight": "0 0 * * *",
  "@hourly": "0 * * * *",
};

export const SUPPORTED_MACROS = Object.keys(MACRO_EXPANSIONS);

export const REPEAT_VALUES = [
  "daily",
  "weekdays",
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
] as const;

export type CronRepeat = (typeof REPEAT_VALUES)[number];

export type CronFieldName = "minute" | "hour" | "dayOfMonth" | "month" | "dayOfWeek";

export interface CronFailure {
  ok: false;
  error: string;
  field?: string;
  line?: number;
  column?: number;
}

export interface CronFieldResult {
  field: CronFieldName;
  label: string;
  raw: string;
  /** True when the field starts with `*` (Vixie DOM/DOW star flag). */
  star: boolean;
  values: number[];
  summary: string;
}

export interface ParsedCron {
  /** Fields joined by single spaces; macros are expanded. */
  normalizedExpression: string;
  macro: string | null;
  minute: CronFieldResult;
  hour: CronFieldResult;
  dayOfMonth: CronFieldResult;
  month: CronFieldResult;
  dayOfWeek: CronFieldResult;
  /** True only when both day fields are restricted and neither starts with `*`. */
  orRule: boolean;
  headline: string;
}

export type ParseCronResult = { ok: true; parsed: ParsedCron } | CronFailure;

export type RunKind = "normal" | "repeated-first" | "repeated-second";

export interface RunOccurrence {
  instantMs: number;
  isoUtc: string;
  scheduleLocal: string;
  compareLocal: string;
  scheduleOffset: string;
  compareOffset: string;
  kind: RunKind;
}

export type CronWarningCode = "DOM_DOW_OR" | "DST_GAP" | "DST_OVERLAP" | "DST_INFO" | "NEVER_RUNS";

export interface CronWarning {
  code: CronWarningCode;
  severity: "warning" | "info";
  message: string;
}

export interface DstTransition {
  zone: string;
  role: "schedule" | "compare";
  transitionMs: number;
  transitionIso: string;
  localDate: string;
  jumpFrom: string;
  jumpTo: string;
  interval: string;
  beforeOffset: string;
  afterOffset: string;
  kind: "spring-forward" | "fall-back";
  matchedTimes: string[];
  impact: string;
}

export interface CronAnalysis {
  ok: true;
  expression: string;
  normalizedExpression: string;
  macro: string | null;
  scheduleTimeZone: string;
  compareTimeZone: string;
  fromMs: number;
  fromIso: string;
  headline: string;
  fields: CronFieldResult[];
  runs: RunOccurrence[];
  warnings: CronWarning[];
  suggestions: string[];
  dstTransitions: DstTransition[];
  report: string;
}

export type AnalyzeCronResult = CronAnalysis | CronFailure;

export interface AnalyzeCronOptions {
  scheduleTimeZone?: string;
  compareTimeZone?: string;
  from?: string;
  runs?: number;
  /** Injectable clock for deterministic tests. */
  nowMs?: number;
}

const FIELD_SPECS: Record<
  CronFieldName,
  {
    label: string;
    min: number;
    max: number;
    names?: Record<string, number>;
    rangeText: string;
  }
> = {
  minute: {
    label: "Minute",
    min: 0,
    max: 59,
    rangeText: "0-59",
  },
  hour: {
    label: "Hour",
    min: 0,
    max: 23,
    rangeText: "0-23",
  },
  dayOfMonth: {
    label: "Day of month",
    min: 1,
    max: 31,
    rangeText: "1-31",
  },
  month: {
    label: "Month",
    min: 1,
    max: 12,
    names: {
      JAN: 1,
      FEB: 2,
      MAR: 3,
      APR: 4,
      MAY: 5,
      JUN: 6,
      JUL: 7,
      AUG: 8,
      SEP: 9,
      OCT: 10,
      NOV: 11,
      DEC: 12,
    },
    rangeText: "1-12",
  },
  dayOfWeek: {
    label: "Day of week",
    min: 0,
    max: 6,
    names: {
      SUN: 0,
      MON: 1,
      TUE: 2,
      WED: 3,
      THU: 4,
      FRI: 5,
      SAT: 6,
    },
    rangeText: "0-7 (0 and 7 are Sunday)",
  },
};

const TIME_ZONE_RE = /^[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+)*$/;
const NUMBER_RE = /^\d{1,4}$/;
const STEP_RE = /^\d{1,4}$/;
const SIMPLE_STAR_STEP_RE = /^\*\/(\d{1,4})$/;
const FROM_RE =
  /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})?)?$/i;

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

export function formatLocalTime(hour: number, minute: number): string {
  return `${pad2(hour)}:${pad2(minute)}`;
}

function formatList(items: string[]): string {
  if (items.length === 0) return "";
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(", ")}, and ${items[items.length - 1]}`;
}

function isConsecutive(values: number[]): boolean {
  return values.every((value, index) => index === 0 || value === values[index - 1] + 1);
}

function capitalize(text: string): string {
  return text.length === 0 ? text : `${text[0].toUpperCase()}${text.slice(1)}`;
}

function isoUtcFromMs(ms: number): string {
  return new Date(ms).toISOString().replace(".000Z", "Z");
}

// --- Timezone primitives ----------------------------------------------------

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function partsFormatter(timeZone: string): Intl.DateTimeFormat {
  const cached = formatterCache.get(timeZone);
  if (cached) return cached;
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  formatterCache.set(timeZone, formatter);
  return formatter;
}

export interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekday: number;
}

export function getZonedParts(instantMs: number, timeZone: string): ZonedParts {
  const parts = partsFormatter(timeZone).formatToParts(new Date(instantMs));
  let year = 0;
  let month = 0;
  let day = 0;
  let hour = 0;
  let minute = 0;
  let second = 0;
  for (const part of parts) {
    if (part.type === "year") year = Number(part.value);
    else if (part.type === "month") month = Number(part.value);
    else if (part.type === "day") day = Number(part.value);
    else if (part.type === "hour") hour = Number(part.value);
    else if (part.type === "minute") minute = Number(part.value);
    else if (part.type === "second") second = Number(part.value);
  }
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return { year, month, day, hour, minute, second, weekday };
}

export function resolveTimeZone(timeZone: string): string | null {
  const trimmed = timeZone.trim();
  if (!trimmed || trimmed.length > MAX_TIME_ZONE_LENGTH) return null;
  if (!TIME_ZONE_RE.test(trimmed)) return null;
  try {
    const resolved = new Intl.DateTimeFormat("en-US", { timeZone: trimmed }).resolvedOptions()
      .timeZone;
    if (trimmed.includes("/")) return trimmed;
    return typeof resolved === "string" && resolved.length > 0 ? resolved : trimmed;
  } catch {
    return null;
  }
}

export function isValidTimeZone(timeZone: string): boolean {
  return resolveTimeZone(timeZone) !== null;
}

export function timeZoneOffsetMs(instantMs: number, timeZone: string): number {
  const parts = getZonedParts(instantMs, timeZone);
  const wallMs = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
  return wallMs - Math.floor(instantMs / 1000) * 1000;
}

export function formatUtcOffset(offsetMinutes: number): string {
  const sign = offsetMinutes < 0 ? "-" : "+";
  const abs = Math.abs(offsetMinutes);
  const hours = Math.floor(abs / 60);
  const minutes = Math.abs(Math.round(abs % 60));
  return `UTC${sign}${pad2(hours)}:${pad2(minutes)}`;
}

export function formatZonedDateTime(instantMs: number, timeZone: string): string {
  const p = getZonedParts(instantMs, timeZone);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)} ${pad2(p.hour)}:${pad2(p.minute)}`;
}

function addCivilDays(
  year: number,
  month: number,
  day: number,
  delta: number,
): { year: number; month: number; day: number } {
  const dt = new Date(Date.UTC(year, month - 1, day) + delta * 86400000);
  return { year: dt.getUTCFullYear(), month: dt.getUTCMonth() + 1, day: dt.getUTCDate() };
}

function weekdayOf(year: number, month: number, day: number): number {
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

function monthLabel(month: number): string {
  return MONTH_NAMES[month - 1] ?? String(month);
}

// --- Cron parser ------------------------------------------------------------

function parseAtom(token: string, field: CronFieldName): number | null {
  const spec = FIELD_SPECS[field];
  if (NUMBER_RE.test(token)) {
    const value = Number(token);
    if (field === "dayOfWeek") return value <= 7 ? value : null;
    return value >= spec.min && value <= spec.max ? value : null;
  }
  if (spec.names) {
    const mapped = spec.names[token.toUpperCase()];
    return mapped === undefined ? null : mapped;
  }
  return null;
}

function invalidFieldValue(field: CronFieldName, token: string): string {
  const spec = FIELD_SPECS[field];
  const names = spec.names ? `, or names ${Object.keys(spec.names).join(", ")}` : "";
  return `invalid value "${token}". Use ${spec.rangeText}${names}.`;
}

function parseCronField(
  raw: string,
  field: CronFieldName,
  column: number,
): { ok: true; values: number[]; star: boolean; summary: string } | CronFailure {
  const spec = FIELD_SPECS[field];
  const fail = (error: string): CronFailure => ({
    ok: false,
    error: `${spec.label} field: ${error}`,
    field,
    column,
  });

  const values = new Set<number>();
  const parts = raw.split(",");
  for (const part of parts) {
    if (part.length === 0) {
      return fail(`empty list item in "${raw}". Remove the extra comma.`);
    }
    const slashParts = part.split("/");
    if (slashParts.length > 2) {
      return fail(`invalid step syntax "${part}". Use one "/" such as */15 or 5-55/10.`);
    }
    const base = slashParts[0];
    if (base.length === 0) {
      return fail(`missing value before "/" in "${part}".`);
    }

    let step = 1;
    let hasStep = false;
    if (slashParts.length === 2) {
      const stepText = slashParts[1];
      if (!STEP_RE.test(stepText)) {
        return fail(`invalid step "${stepText}" in "${part}". Use a whole number such as /15.`);
      }
      step = Number(stepText);
      if (step < 1) return fail(`step must be at least 1 in "${part}".`);
      hasStep = true;
    }

    let rawStart = 0;
    let rawEnd = 0;

    if (base === "*") {
      rawStart = spec.min;
      rawEnd = field === "dayOfWeek" ? 6 : spec.max;
    } else if (base.includes("-")) {
      const bounds = base.split("-");
      if (bounds.length !== 2 || bounds[0].length === 0 || bounds[1].length === 0) {
        return fail(`invalid range "${base}". Use start-end such as 1-5 or MON-FRI.`);
      }
      const start = parseAtom(bounds[0], field);
      const end = parseAtom(bounds[1], field);
      if (start === null) return fail(invalidFieldValue(field, bounds[0]));
      if (end === null) return fail(invalidFieldValue(field, bounds[1]));
      if (start > end) {
        return fail(
          `range "${base}" starts after it ends. Wrap-around ranges are not supported; list the parts separately.`,
        );
      }
      rawStart = start;
      rawEnd = end;
    } else {
      const start = parseAtom(base, field);
      if (start === null) return fail(invalidFieldValue(field, base));
      rawStart = start;
      if (field === "dayOfWeek") {
        rawEnd = start === 7 ? 7 : hasStep ? 6 : start;
      } else {
        rawEnd = hasStep ? spec.max : start;
      }
    }

    for (let value = rawStart; value <= rawEnd; value += step) {
      values.add(field === "dayOfWeek" ? value % 7 : value);
    }
  }

  const sorted = [...values].sort((a, b) => a - b);
  const star = raw.startsWith("*");
  return { ok: true, values: sorted, star, summary: summarizeField(field, sorted, raw) };
}

function summarizeMinute(values: number[], raw: string): string {
  const count = values.length;
  if (count === 60) {
    if (raw.startsWith("*")) {
      const stepMatch = SIMPLE_STAR_STEP_RE.exec(raw);
      const step = stepMatch ? Number(stepMatch[1]) : 1;
      return step > 1 ? `every ${step} minutes starting at 0` : "every minute";
    }
    return "every minute";
  }
  if (count === 1) return `minute ${values[0]}`;
  if (isConsecutive(values)) return `minutes ${values[0]} through ${values[count - 1]}`;
  if (count <= 12) return `minutes ${formatList(values.map(String))}`;
  return `minutes ${values.slice(0, 8).join(", ")}, ... (${count} values from ${values[0]} to ${values[count - 1]})`;
}

function summarizeHour(values: number[], raw: string): string {
  const count = values.length;
  if (count === 24) {
    if (raw.startsWith("*")) {
      const stepMatch = SIMPLE_STAR_STEP_RE.exec(raw);
      const step = stepMatch ? Number(stepMatch[1]) : 1;
      return step > 1 ? `every ${step} hours starting at 0` : "every hour";
    }
    return "every hour";
  }
  if (count === 1) return `hour ${pad2(values[0])}`;
  if (isConsecutive(values)) return `hours ${pad2(values[0])} through ${pad2(values[count - 1])}`;
  if (count <= 12) return `hours ${formatList(values.map(pad2))}`;
  return `${count} selected hours from ${pad2(values[0])} to ${pad2(values[count - 1])}`;
}

function summarizeDayOfMonth(values: number[], raw: string): string {
  const count = values.length;
  if (count === 31) {
    return raw.startsWith("*") ? "every day of the month" : "days 1 through 31 of the month";
  }
  if (count === 1) return `day ${values[0]} of the month`;
  if (isConsecutive(values)) return `days ${values[0]} through ${values[count - 1]} of the month`;
  if (count <= 12) return `days of the month ${formatList(values.map(String))}`;
  return `${count} selected days of the month from ${values[0]} to ${values[count - 1]}`;
}

function summarizeMonth(values: number[], raw: string): string {
  const count = values.length;
  if (count === 12) {
    return raw.startsWith("*")
      ? "every month"
      : `every month (${MONTH_NAMES[0]} through ${MONTH_NAMES[11]})`;
  }
  if (count === 1) return `in ${monthLabel(values[0])}`;
  if (isConsecutive(values)) {
    return `in ${monthLabel(values[0])} through ${monthLabel(values[count - 1])}`;
  }
  return `in ${formatList(values.map(monthLabel))}`;
}

function summarizeDayOfWeek(values: number[], raw: string): string {
  const count = values.length;
  if (count === 7) {
    return raw.startsWith("*")
      ? "every day of the week"
      : "every day of the week (Sunday through Saturday)";
  }
  if (count === 1) return `on ${WEEKDAY_NAMES[values[0]]}`;
  if (isConsecutive(values)) {
    return `on ${WEEKDAY_NAMES[values[0]]} through ${WEEKDAY_NAMES[values[count - 1]]}`;
  }
  return `on ${formatList(values.map((value) => WEEKDAY_NAMES[value]))}`;
}

function summarizeField(field: CronFieldName, values: number[], raw: string): string {
  if (field === "minute") return summarizeMinute(values, raw);
  if (field === "hour") return summarizeHour(values, raw);
  if (field === "dayOfMonth") return summarizeDayOfMonth(values, raw);
  if (field === "month") return summarizeMonth(values, raw);
  return summarizeDayOfWeek(values, raw);
}

const FIELD_ORDER: readonly CronFieldName[] = [
  "minute",
  "hour",
  "dayOfMonth",
  "month",
  "dayOfWeek",
];

function tokenizeExpression(text: string): Array<{ token: string; column: number }> {
  const tokens: Array<{ token: string; column: number }> = [];
  const re = /\S+/g;
  let match = re.exec(text);
  while (match !== null) {
    tokens.push({ token: match[0], column: match.index + 1 });
    match = re.exec(text);
  }
  return tokens;
}

function compactDayOfMonth(values: number[]): string {
  if (values.length === 1) return String(values[0]);
  if (isConsecutive(values)) return `${values[0]} through ${values[values.length - 1]}`;
  if (values.length <= 12) return formatList(values.map(String));
  return `${values.length} selected days`;
}

function compactDayOfWeek(values: number[]): string {
  if (values.length === 1) return WEEKDAY_NAMES[values[0]];
  if (isConsecutive(values)) {
    return `${WEEKDAY_NAMES[values[0]]} through ${WEEKDAY_NAMES[values[values.length - 1]]}`;
  }
  return formatList(values.map((value) => WEEKDAY_NAMES[value]));
}

function buildHeadline(fields: {
  minute: CronFieldResult;
  hour: CronFieldResult;
  dayOfMonth: CronFieldResult;
  month: CronFieldResult;
  dayOfWeek: CronFieldResult;
  orRule: boolean;
}): string {
  const { minute, hour, dayOfMonth, month, dayOfWeek, orRule } = fields;
  let timePart: string;
  if (minute.values.length === 1 && hour.values.length === 1) {
    timePart = `At ${pad2(hour.values[0])}:${pad2(minute.values[0])}`;
  } else if (minute.values.length === 60 && hour.values.length === 24) {
    timePart = "Every minute";
  } else if (minute.values.length === 1) {
    timePart = `At minute ${minute.values[0]} ${
      hour.values.length === 24 ? "of every hour" : `during ${hour.summary}`
    }`;
  } else if (minute.values.length === 60) {
    timePart = hour.values.length === 24 ? "Every minute" : `Every minute during ${hour.summary}`;
  } else {
    const minutePhrase = minute.summary.startsWith("minutes")
      ? `At ${minute.summary}`
      : capitalize(minute.summary);
    timePart =
      hour.values.length === 24
        ? `${minutePhrase} of every hour`
        : `${minutePhrase} during ${hour.summary}`;
  }

  const domAll = dayOfMonth.values.length === 31;
  const dowAll = dayOfWeek.values.length === 7;
  let dayPart = ", every day";
  if (!domAll && dowAll) {
    dayPart = `, ${dayOfMonth.summary}`;
  } else if (domAll && !dowAll) {
    dayPart = ` ${dayOfWeek.summary}`;
  } else if (!domAll && !dowAll) {
    if (orRule) {
      dayPart = `, on day-of-month ${compactDayOfMonth(dayOfMonth.values)} or ${compactDayOfWeek(
        dayOfWeek.values,
      )} (POSIX OR rule)`;
    } else {
      dayPart = `, ${dayOfMonth.summary}, and only ${dayOfWeek.summary}`;
    }
  }

  const monthPart = month.values.length === 12 ? "" : ` ${month.summary}`;
  return `${timePart}${dayPart}${monthPart}.`;
}

function hasControlCharacters(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code === 127 || (code < 32 && code !== 9 && code !== 10 && code !== 13)) return true;
  }
  return false;
}

export function parseCronExpression(expression: string): ParseCronResult {
  if (typeof expression !== "string") {
    return { ok: false, error: "Enter a cron expression as text.", field: "expression" };
  }
  if (expression.length > MAX_EXPRESSION_LENGTH) {
    return {
      ok: false,
      error: `Cron expression is too long (${expression.length} characters; maximum ${MAX_EXPRESSION_LENGTH}).`,
      field: "expression",
    };
  }
  if (hasControlCharacters(expression)) {
    return {
      ok: false,
      error: "Cron expression contains control characters. Paste a single plain-text expression.",
      field: "expression",
    };
  }

  const trimmed = expression.trim();
  if (trimmed.length === 0) {
    return {
      ok: false,
      error: "Enter a cron expression with 5 fields, such as 30 2 * * * or */15 9-17 * * 1-5.",
      field: "expression",
    };
  }

  let working = trimmed;
  let macro: string | null = null;
  if (trimmed.startsWith("@")) {
    const lowered = trimmed.replace(/\s+/g, " ").toLowerCase();
    if (lowered.includes(" ")) {
      return {
        ok: false,
        error: "Cron macros such as @daily must stand alone, without extra fields.",
        field: "expression",
        column: 1,
      };
    }
    if (lowered === "@reboot") {
      return {
        ok: false,
        error:
          "@reboot runs once when the cron daemon starts and has no calendar schedule to preview.",
        field: "expression",
        column: 1,
      };
    }
    const expansion = MACRO_EXPANSIONS[lowered];
    if (!expansion) {
      return {
        ok: false,
        error: `Unsupported macro "${trimmed}". Supported macros: ${SUPPORTED_MACROS.join(", ")}.`,
        field: "expression",
        column: 1,
      };
    }
    macro = lowered;
    working = expansion;
  }

  const tokens = tokenizeExpression(working);
  if (tokens.length !== 5) {
    const detail =
      tokens.length === 6 && !macro
        ? " Six-field Quartz/Spring expressions with seconds and AWS EventBridge expressions with a year field are not supported."
        : "";
    return {
      ok: false,
      error: `Expected 5 fields (minute hour day-of-month month day-of-week), found ${tokens.length}.${detail}`,
      field: "expression",
      column: 1,
    };
  }

  const results: Partial<Record<CronFieldName, CronFieldResult>> = {};
  for (let index = 0; index < FIELD_ORDER.length; index += 1) {
    const field = FIELD_ORDER[index];
    const { token, column } = tokens[index];
    const parsedField = parseCronField(token, field, column);
    if (!parsedField.ok) return parsedField;
    results[field] = {
      field,
      label: FIELD_SPECS[field].label,
      raw: token,
      star: parsedField.star,
      values: parsedField.values,
      summary: parsedField.summary,
    };
  }

  const minute = results.minute as CronFieldResult;
  const hour = results.hour as CronFieldResult;
  const dayOfMonth = results.dayOfMonth as CronFieldResult;
  const month = results.month as CronFieldResult;
  const dayOfWeek = results.dayOfWeek as CronFieldResult;
  const orRule = !dayOfMonth.star && !dayOfWeek.star;
  const headline = buildHeadline({
    minute,
    hour,
    dayOfMonth,
    month,
    dayOfWeek,
    orRule,
  });

  return {
    ok: true,
    parsed: {
      normalizedExpression: tokens.map((item) => item.token).join(" "),
      macro,
      minute,
      hour,
      dayOfMonth,
      month,
      dayOfWeek,
      orRule,
      headline,
    },
  };
}

// --- Wall-time resolution and day matching ----------------------------------

interface DayContext {
  months: Set<number>;
  doms: Set<number>;
  dows: Set<number>;
  orRule: boolean;
}

function makeDayContext(parsed: ParsedCron): DayContext {
  return {
    months: new Set(parsed.month.values),
    doms: new Set(parsed.dayOfMonth.values),
    dows: new Set(parsed.dayOfWeek.values),
    orRule: parsed.orRule,
  };
}

function dayMatches(ctx: DayContext, year: number, month: number, day: number): boolean {
  if (!ctx.months.has(month)) return false;
  const domOk = ctx.doms.has(day);
  const dowOk = ctx.dows.has(weekdayOf(year, month, day));
  return ctx.orRule ? domOk || dowOk : domOk && dowOk;
}

export interface WallTimeResolution {
  instants: number[];
  kind: "normal" | "gap" | "overlap";
}

/**
 * Resolve a local wall-clock time in an IANA zone to zero, one, or two instants.
 * Zero means a spring-forward gap; two means a fall-back repeat.
 */
export function resolveLocalWallTime(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string,
): WallTimeResolution {
  const guess = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  const offsets = new Set<number>();
  for (const deltaHours of [-36, -12, 0, 12, 36]) {
    offsets.add(timeZoneOffsetMs(guess + deltaHours * 3600000, timeZone));
  }
  const matches = new Set<number>();
  for (const offset of offsets) {
    const candidate = guess - offset;
    const parts = getZonedParts(candidate, timeZone);
    if (
      parts.year === year &&
      parts.month === month &&
      parts.day === day &&
      parts.hour === hour &&
      parts.minute === minute &&
      parts.second === 0
    ) {
      matches.add(candidate);
    }
  }
  const instants = [...matches].sort((a, b) => a - b);
  const kind = instants.length === 0 ? "gap" : instants.length > 1 ? "overlap" : "normal";
  return { instants, kind };
}

function findMatchingWallTimes(
  parsed: ParsedCron,
  ctx: DayContext,
  year: number,
  month: number,
  day: number,
  startMinute: number,
  endMinute: number,
): string[] {
  if (!dayMatches(ctx, year, month, day)) return [];
  const matches: string[] = [];
  for (const hour of parsed.hour.values) {
    for (const minute of parsed.minute.values) {
      const minuteOfDay = hour * 60 + minute;
      if (minuteOfDay >= startMinute && minuteOfDay < endMinute) {
        matches.push(formatLocalTime(hour, minute));
      }
    }
  }
  return matches;
}

function buildRun(
  instantMs: number,
  kind: RunKind,
  scheduleTimeZone: string,
  compareTimeZone: string,
): RunOccurrence {
  const scheduleOffsetMin = Math.round(timeZoneOffsetMs(instantMs, scheduleTimeZone) / 60000);
  const compareOffsetMin = Math.round(timeZoneOffsetMs(instantMs, compareTimeZone) / 60000);
  return {
    instantMs,
    isoUtc: isoUtcFromMs(instantMs),
    scheduleLocal: formatZonedDateTime(instantMs, scheduleTimeZone),
    compareLocal: formatZonedDateTime(instantMs, compareTimeZone),
    scheduleOffset: formatUtcOffset(scheduleOffsetMin),
    compareOffset: formatUtcOffset(compareOffsetMin),
    kind,
  };
}

function computeOccurrences(
  parsed: ParsedCron,
  ctx: DayContext,
  scheduleTimeZone: string,
  compareTimeZone: string,
  fromMs: number,
  count: number,
): RunOccurrence[] {
  const runs: RunOccurrence[] = [];
  const start = getZonedParts(fromMs, scheduleTimeZone);
  const hours = parsed.hour.values;
  const minutes = parsed.minute.values;

  for (let dayOffset = 0; dayOffset <= MAX_LOOKAHEAD_DAYS && runs.length < count; dayOffset += 1) {
    const date = addCivilDays(start.year, start.month, start.day, dayOffset);
    if (!dayMatches(ctx, date.year, date.month, date.day)) continue;

    const dayStartGuess = Date.UTC(date.year, date.month - 1, date.day);
    const dayEndGuess = dayStartGuess + 86400000;
    const sampleInstants = [
      dayStartGuess - 18 * 3600000,
      dayStartGuess,
      dayStartGuess + 18 * 3600000,
      dayEndGuess - 18 * 3600000,
      dayEndGuess,
      dayEndGuess + 18 * 3600000,
    ];
    const dayOffsets = new Set<number>();
    for (const sample of sampleInstants) {
      dayOffsets.add(timeZoneOffsetMs(sample, scheduleTimeZone));
    }

    const dayInstants: Array<{ instant: number; kind: RunKind }> = [];
    if (dayOffsets.size === 1) {
      const [offset] = [...dayOffsets];
      for (const hour of hours) {
        for (const minute of minutes) {
          const wall = Date.UTC(date.year, date.month - 1, date.day, hour, minute, 0, 0);
          const instant = wall - offset;
          if (instant > fromMs) dayInstants.push({ instant, kind: "normal" });
        }
      }
    } else {
      const offsets = [...dayOffsets];
      for (const hour of hours) {
        for (const minute of minutes) {
          const wall = Date.UTC(date.year, date.month - 1, date.day, hour, minute, 0, 0);
          const candidates = new Set<number>();
          for (const offset of offsets) {
            const candidate = wall - offset;
            const parts = getZonedParts(candidate, scheduleTimeZone);
            if (
              parts.year === date.year &&
              parts.month === date.month &&
              parts.day === date.day &&
              parts.hour === hour &&
              parts.minute === minute &&
              parts.second === 0
            ) {
              candidates.add(candidate);
            }
          }
          const sorted = [...candidates].sort((a, b) => a - b);
          sorted.forEach((instant, index) => {
            if (instant <= fromMs) return;
            const kind: RunKind =
              sorted.length > 1 ? (index === 0 ? "repeated-first" : "repeated-second") : "normal";
            dayInstants.push({ instant, kind });
          });
        }
      }
    }

    dayInstants.sort((a, b) => a.instant - b.instant);
    for (const item of dayInstants) {
      if (runs.length >= count) break;
      runs.push(buildRun(item.instant, item.kind, scheduleTimeZone, compareTimeZone));
    }
  }
  return runs;
}

// --- DST transitions --------------------------------------------------------

interface RawZoneTransition {
  transitionMs: number;
  beforeOffsetMs: number;
  afterOffsetMs: number;
}

function findZoneTransitions(zone: string, fromMs: number, horizonMs: number): RawZoneTransition[] {
  const transitions: RawZoneTransition[] = [];
  const endMs = fromMs + horizonMs;
  const stepMs = 6 * 3600000;
  let prevT = fromMs;
  let prevOff = timeZoneOffsetMs(prevT, zone);
  let cursor = Math.min(fromMs + stepMs, endMs);

  while (transitions.length < 6) {
    const off = timeZoneOffsetMs(cursor, zone);
    if (off !== prevOff) {
      let lo = prevT;
      let hi = cursor;
      while (hi - lo > 1) {
        const mid = Math.floor((lo + hi) / 2);
        if (timeZoneOffsetMs(mid, zone) === prevOff) lo = mid;
        else hi = mid;
      }
      const newOff = timeZoneOffsetMs(hi, zone);
      transitions.push({ transitionMs: hi, beforeOffsetMs: prevOff, afterOffsetMs: newOff });
      prevT = hi;
      prevOff = newOff;
      if (hi >= endMs) break;
      cursor = Math.min(hi + stepMs, endMs);
      continue;
    }
    prevT = cursor;
    prevOff = off;
    if (cursor >= endMs) break;
    cursor = Math.min(cursor + stepMs, endMs);
  }
  return transitions;
}

function buildDstEntries(
  parsed: ParsedCron,
  ctx: DayContext,
  zone: string,
  role: "schedule" | "compare",
  fromMs: number,
  horizonMs: number,
): DstTransition[] {
  const raw = findZoneTransitions(zone, fromMs, horizonMs);
  const entries: DstTransition[] = [];
  for (const item of raw) {
    const beforeOffsetMin = Math.round(item.beforeOffsetMs / 60000);
    const afterOffsetMin = Math.round(item.afterOffsetMs / 60000);
    const spring = item.afterOffsetMs > item.beforeOffsetMs;
    const shiftMinutes = Math.abs(afterOffsetMin - beforeOffsetMin);
    const afterParts = getZonedParts(item.transitionMs, zone);
    const afterLocalMinutes = afterParts.hour * 60 + afterParts.minute;
    const jumpFromMinutes = spring
      ? afterLocalMinutes - shiftMinutes
      : afterLocalMinutes + shiftMinutes;
    const jumpToMinutes = afterLocalMinutes;
    const intervalStart = spring ? jumpFromMinutes : afterLocalMinutes;
    const intervalEnd = spring ? jumpToMinutes : afterLocalMinutes + shiftMinutes;
    const localDate = `${afterParts.year}-${pad2(afterParts.month)}-${pad2(afterParts.day)}`;
    const jumpFrom = formatLocalTime(
      Math.floor((((jumpFromMinutes % 1440) + 1440) % 1440) / 60),
      ((jumpFromMinutes % 60) + 60) % 60,
    );
    const jumpTo = formatLocalTime(afterParts.hour, afterParts.minute);
    const beforeOffset = formatUtcOffset(beforeOffsetMin);
    const afterOffset = formatUtcOffset(afterOffsetMin);
    const matchedTimes =
      role === "schedule"
        ? findMatchingWallTimes(
            parsed,
            ctx,
            afterParts.year,
            afterParts.month,
            afterParts.day,
            intervalStart,
            intervalEnd,
          )
        : [];
    const intervalStartText = formatLocalTime(
      Math.floor((((intervalStart % 1440) + 1440) % 1440) / 60),
      ((intervalStart % 60) + 60) % 60,
    );
    const intervalEndMinute = ((intervalEnd % 1440) + 1440) % 1440;
    const intervalEndHours = Math.floor(intervalEndMinute / 60);
    const intervalEndMinutes = intervalEndMinute % 60;
    const intervalText = `${intervalStartText}-${formatLocalTime(intervalEndHours, intervalEndMinutes)}`;

    let impact: string;
    if (role === "compare") {
      impact = `Compare-zone display shifts ${jumpFrom} to ${jumpTo} in ${zone} on ${localDate} (${beforeOffset} to ${afterOffset}); scheduled instants are unchanged.`;
    } else {
      const matchedText = matchedTimes.slice(0, 3).join(", ");
      const extra = matchedTimes.length > 3 ? ` (+${matchedTimes.length - 3} more)` : "";
      if (spring) {
        impact =
          matchedTimes.length > 0
            ? `Skipped on ${localDate}: ${matchedText}${extra} does not exist in ${zone} (clocks jump ${jumpFrom} to ${jumpTo}). Vixie/cronie skips missing wall times.`
            : `Clocks jump ${jumpFrom} to ${jumpTo} in ${zone} on ${localDate} (${beforeOffset} to ${afterOffset}); no scheduled run falls inside the skipped hour.`;
      } else {
        impact =
          matchedTimes.length > 0
            ? `Repeated on ${localDate}: ${matchedText}${extra} occurs twice in ${zone} (clocks fall back ${jumpFrom} to ${jumpTo}). Vixie/cronie and many schedulers run the job twice; make it idempotent or avoid the repeated hour.`
            : `Clocks fall back ${jumpFrom} to ${jumpTo} in ${zone} on ${localDate} (${beforeOffset} to ${afterOffset}); no scheduled run falls inside the repeated hour.`;
      }
    }

    entries.push({
      zone,
      role,
      transitionMs: item.transitionMs,
      transitionIso: isoUtcFromMs(item.transitionMs),
      localDate,
      jumpFrom,
      jumpTo,
      interval: intervalText,
      beforeOffset,
      afterOffset,
      kind: spring ? "spring-forward" : "fall-back",
      matchedTimes,
      impact,
    });
  }
  return entries;
}

// --- Cron generator from a local wall-clock time ----------------------------

const WEEKDAY_TO_REPEAT: readonly CronRepeat[] = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
];

export interface GenerateCronOptions {
  hour: number;
  minute: number;
  timeZone: string;
  repeat?: CronRepeat;
  targetTimeZone?: string;
  /** Injectable clock for deterministic tests. */
  referenceMs?: number;
}

export interface CronAlternative {
  label: string;
  expression: string;
  targetTime: string;
  offset: string;
}

export interface GeneratedCron {
  ok: true;
  expression: string;
  localExpression: string;
  timeZone: string;
  targetTimeZone: string;
  repeat: CronRepeat;
  localTime: string;
  targetTime: string;
  alignment: string;
  sourceDate: string;
  targetDate: string;
  dayShift: "same-day" | "previous-day" | "next-day";
  targetWeekday: number;
  alternatives: CronAlternative[];
  warnings: string[];
}

export type GenerateCronResult = GeneratedCron | CronFailure;

interface CivilDate {
  year: number;
  month: number;
  day: number;
}

interface CronCore {
  expression: string;
  localExpression: string;
  primaryInstant: number;
  sourceParts: ZonedParts;
  targetParts: ZonedParts;
  sourceDate: CivilDate;
  targetDate: CivilDate;
}

function formatDowSet(values: number[]): string {
  const sorted = [...new Set(values)].sort((a, b) => a - b);
  const parts: string[] = [];
  let index = 0;
  while (index < sorted.length) {
    let end = index;
    while (end + 1 < sorted.length && sorted[end + 1] === sorted[end] + 1) end += 1;
    if (end - index >= 2) {
      parts.push(`${sorted[index]}-${sorted[end]}`);
    } else {
      for (let cursor = index; cursor <= end; cursor += 1) parts.push(String(sorted[cursor]));
    }
    index = end + 1;
  }
  return parts.join(",");
}

function repeatAllowsWeekday(repeat: CronRepeat, weekday: number): boolean {
  if (repeat === "daily") return true;
  if (repeat === "weekdays") return weekday >= 1 && weekday <= 5;
  return repeat === WEEKDAY_TO_REPEAT[weekday];
}

function findNextOccurrence(
  referenceMs: number,
  zone: string,
  hour: number,
  minute: number,
  repeat: CronRepeat,
): { date: CivilDate; instant: number } | null {
  const base = getZonedParts(referenceMs, zone);
  for (let offset = 0; offset <= 21; offset += 1) {
    const date = addCivilDays(base.year, base.month, base.day, offset);
    const weekday = weekdayOf(date.year, date.month, date.day);
    if (!repeatAllowsWeekday(repeat, weekday)) continue;
    const resolved = resolveLocalWallTime(date.year, date.month, date.day, hour, minute, zone);
    for (const instant of resolved.instants) {
      if (instant >= referenceMs) return { date, instant };
    }
  }
  return null;
}

function findOccurrenceForWeekday(
  base: CivilDate,
  targetWeekday: number,
  zone: string,
  hour: number,
  minute: number,
): { date: CivilDate; instant: number } | null {
  for (let offset = 0; offset <= 13; offset += 1) {
    const date = addCivilDays(base.year, base.month, base.day, offset);
    if (weekdayOf(date.year, date.month, date.day) !== targetWeekday) continue;
    const resolved = resolveLocalWallTime(date.year, date.month, date.day, hour, minute, zone);
    if (resolved.instants.length > 0) return { date, instant: resolved.instants[0] };
  }
  return null;
}

function buildCronCore(
  referenceMs: number,
  hour: number,
  minute: number,
  sourceZone: string,
  targetZone: string,
  repeat: CronRepeat,
): CronCore | null {
  const found = findNextOccurrence(referenceMs, sourceZone, hour, minute, repeat);
  if (!found) return null;
  const sourceParts = getZonedParts(found.instant, sourceZone);
  const targetParts = getZonedParts(found.instant, targetZone);
  const sourceDate: CivilDate = {
    year: found.date.year,
    month: found.date.month,
    day: found.date.day,
  };
  const targetDate: CivilDate = {
    year: targetParts.year,
    month: targetParts.month,
    day: targetParts.day,
  };

  let expression: string;
  if (repeat === "daily") {
    expression = `${targetParts.minute} ${targetParts.hour} * * *`;
  } else if (repeat === "weekdays") {
    const mapped = new Set<number>();
    for (let weekday = 1; weekday <= 5; weekday += 1) {
      const occurrence = findOccurrenceForWeekday(sourceDate, weekday, sourceZone, hour, minute);
      if (!occurrence) return null;
      mapped.add(getZonedParts(occurrence.instant, targetZone).weekday);
    }
    expression = `${targetParts.minute} ${targetParts.hour} * * ${formatDowSet([...mapped])}`;
  } else {
    expression = `${targetParts.minute} ${targetParts.hour} * * ${targetParts.weekday}`;
  }

  let localExpression: string;
  if (repeat === "daily") {
    localExpression = `${minute} ${hour} * * *`;
  } else if (repeat === "weekdays") {
    localExpression = `${minute} ${hour} * * 1-5`;
  } else {
    localExpression = `${minute} ${hour} * * ${weekdayOf(
      sourceDate.year,
      sourceDate.month,
      sourceDate.day,
    )}`;
  }

  return {
    expression,
    localExpression,
    primaryInstant: found.instant,
    sourceParts,
    targetParts,
    sourceDate,
    targetDate,
  };
}

function dateSerial(date: CivilDate): number {
  return Date.UTC(date.year, date.month - 1, date.day);
}

function dateText(date: CivilDate): string {
  return `${date.year}-${pad2(date.month)}-${pad2(date.day)}`;
}

function alignmentText(core: CronCore, sourceZone: string, targetZone: string): string {
  const sourceWeekday = WEEKDAY_NAMES[core.sourceParts.weekday];
  const targetWeekday = WEEKDAY_NAMES[core.targetParts.weekday];
  return `${formatLocalTime(core.sourceParts.hour, core.sourceParts.minute)} ${sourceZone} on ${sourceWeekday} ${dateText(core.sourceDate)} = ${formatLocalTime(core.targetParts.hour, core.targetParts.minute)} ${targetZone} on ${targetWeekday} ${dateText(core.targetDate)}`;
}

function zoneHasTransitions(zone: string, year: number): boolean {
  const start = Date.UTC(year, 0, 1);
  return findZoneTransitions(zone, start, 365 * 86400000).length > 0;
}

export function generateCronFromLocalTime(options: GenerateCronOptions): GenerateCronResult {
  const { hour, minute } = options;
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) {
    return { ok: false, error: "Hour must be a whole number from 0 to 23.", field: "hour" };
  }
  if (!Number.isInteger(minute) || minute < 0 || minute > 59) {
    return { ok: false, error: "Minute must be a whole number from 0 to 59.", field: "minute" };
  }
  const repeat = options.repeat ?? "daily";
  if (!REPEAT_VALUES.includes(repeat)) {
    return {
      ok: false,
      error: `Repeat must be one of: ${REPEAT_VALUES.join(", ")}.`,
      field: "repeat",
    };
  }
  const sourceZone = resolveTimeZone(options.timeZone ?? "");
  if (!sourceZone) {
    return {
      ok: false,
      error: `Unknown local IANA time zone "${options.timeZone ?? ""}". Try Asia/Kolkata or America/New_York.`,
      field: "timeZone",
    };
  }
  const targetZone = resolveTimeZone(options.targetTimeZone ?? "UTC");
  if (!targetZone) {
    return {
      ok: false,
      error: `Unknown target IANA time zone "${options.targetTimeZone ?? ""}". Try UTC.`,
      field: "targetTimeZone",
    };
  }
  const referenceMs = options.referenceMs ?? Date.now();
  if (!Number.isFinite(referenceMs)) {
    return { ok: false, error: "Reference time must be a valid timestamp.", field: "referenceMs" };
  }
  const refYear = new Date(referenceMs).getUTCFullYear();
  if (refYear < 1970 || refYear > 2200) {
    return {
      ok: false,
      error: "Reference time must be between 1970 and 2200.",
      field: "referenceMs",
    };
  }

  const core = buildCronCore(referenceMs, hour, minute, sourceZone, targetZone, repeat);
  if (!core) {
    return {
      ok: false,
      error: `Could not resolve ${formatLocalTime(hour, minute)} in ${sourceZone}; the time falls in a DST gap or the zone has no matching date.`,
    };
  }

  const refLocal = getZonedParts(referenceMs, sourceZone);
  const year = refLocal.year;
  const sourceTransitions = zoneHasTransitions(sourceZone, year);
  const sourceJan = timeZoneOffsetMs(Date.UTC(year, 0, 15, 12), sourceZone);
  const sourceJul = timeZoneOffsetMs(Date.UTC(year, 6, 15, 12), sourceZone);
  const targetJan = timeZoneOffsetMs(Date.UTC(year, 0, 15, 12), targetZone);
  const targetJul = timeZoneOffsetMs(Date.UTC(year, 6, 15, 12), targetZone);
  const targetTransitions = zoneHasTransitions(targetZone, year);
  const sourceDst = sourceJan !== sourceJul || sourceTransitions;
  const targetDst = targetJan !== targetJul || targetTransitions;

  const alternatives: CronAlternative[] = [];
  const warnings: string[] = [];
  const localTimeText = formatLocalTime(hour, minute);

  if (sourceDst && sourceJan !== sourceJul) {
    const janCore = buildCronCore(
      Date.UTC(year, 0, 15, 12),
      hour,
      minute,
      sourceZone,
      targetZone,
      repeat,
    );
    const julCore = buildCronCore(
      Date.UTC(year, 6, 15, 12),
      hour,
      minute,
      sourceZone,
      targetZone,
      repeat,
    );
    if (janCore && julCore) {
      const janOffset = formatUtcOffset(Math.round(sourceJan / 60000));
      const julOffset = formatUtcOffset(Math.round(sourceJul / 60000));
      alternatives.push({
        label: `mid-January (${janOffset})`,
        expression: janCore.expression,
        targetTime: formatLocalTime(janCore.targetParts.hour, janCore.targetParts.minute),
        offset: formatUtcOffset(
          Math.round(timeZoneOffsetMs(janCore.primaryInstant, targetZone) / 60000),
        ),
      });
      alternatives.push({
        label: `mid-July (${julOffset})`,
        expression: julCore.expression,
        targetTime: formatLocalTime(julCore.targetParts.hour, julCore.targetParts.minute),
        offset: formatUtcOffset(
          Math.round(timeZoneOffsetMs(julCore.primaryInstant, targetZone) / 60000),
        ),
      });
      if (targetZone !== sourceZone) {
        warnings.push(
          `${sourceZone} observes daylight saving time: ${localTimeText} local maps to \`${janCore.expression}\` in ${targetZone} around mid-January (${janOffset}) and \`${julCore.expression}\` around mid-July (${julOffset}). A single ${targetZone} cron cannot hold ${localTimeText} ${sourceZone} all year; pick the seasonal expression or use a timezone-aware scheduler such as CRON_TZ.`,
        );
      } else {
        warnings.push(
          `${sourceZone} observes daylight saving time: this cron follows the local wall clock, so its UTC instant shifts across DST transitions.`,
        );
      }
    }
  } else if (sourceDst) {
    warnings.push(
      `${sourceZone} has UTC offset changes in ${year}; a single fixed-offset cron in ${targetZone} cannot track its local wall clock all year.`,
    );
  }

  if (targetDst && targetZone !== sourceZone) {
    warnings.push(
      `${targetZone} observes daylight saving time, so a cron written in ${targetZone} follows its local wall clock: the UTC instant shifts by the DST offset change across the year.`,
    );
  }

  const dayDiff = Math.round(
    (dateSerial(core.targetDate) - dateSerial(core.sourceDate)) / 86400000,
  );
  const dayShift = dayDiff === 0 ? "same-day" : dayDiff < 0 ? "previous-day" : "next-day";

  return {
    ok: true,
    expression: core.expression,
    localExpression: core.localExpression,
    timeZone: sourceZone,
    targetTimeZone: targetZone,
    repeat,
    localTime: localTimeText,
    targetTime: formatLocalTime(core.targetParts.hour, core.targetParts.minute),
    alignment: alignmentText(core, sourceZone, targetZone),
    sourceDate: dateText(core.sourceDate),
    targetDate: dateText(core.targetDate),
    dayShift,
    targetWeekday: core.targetParts.weekday,
    alternatives,
    warnings,
  };
}

export function generateUtcCronFromLocalTime(
  options: Omit<GenerateCronOptions, "targetTimeZone">,
): GenerateCronResult {
  return generateCronFromLocalTime({ ...options, targetTimeZone: "UTC" });
}

export function parseLocalTimeInput(
  value: string,
): { ok: true; hour: number; minute: number; text: string } | CronFailure {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) {
    return {
      ok: false,
      error: "Use 24-hour HH:MM, for example 02:30.",
      field: "localTime",
    };
  }
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) {
    return {
      ok: false,
      error: "Hour must be 00-23 and minute must be 00-59.",
      field: "localTime",
    };
  }
  return { ok: true, hour, minute, text: formatLocalTime(hour, minute) };
}

// --- Timezone-shift insight -------------------------------------------------

function buildTimezoneSuggestion(
  parsed: ParsedCron,
  scheduleTimeZone: string,
  compareTimeZone: string,
  fromMs: number,
): string | null {
  if (scheduleTimeZone === compareTimeZone) return null;
  if (parsed.minute.values.length !== 1 || parsed.hour.values.length !== 1) return null;
  if (parsed.dayOfMonth.values.length !== 31 || parsed.month.values.length !== 12) return null;

  const dows = parsed.dayOfWeek.values;
  let repeat: CronRepeat | null = null;
  if (dows.length === 7) {
    repeat = "daily";
  } else if (dows.length === 5 && dows.every((value, index) => value === index + 1)) {
    repeat = "weekdays";
  } else if (dows.length === 1) {
    repeat = WEEKDAY_TO_REPEAT[dows[0]];
  }
  if (!repeat) return null;

  const hour = parsed.hour.values[0];
  const minute = parsed.minute.values[0];
  const found = findNextOccurrence(fromMs, scheduleTimeZone, hour, minute, repeat);
  if (!found) return null;
  const compareParts = getZonedParts(found.instant, compareTimeZone);
  const writtenClock = formatLocalTime(hour, minute);
  const compareClock = formatLocalTime(compareParts.hour, compareParts.minute);
  if (compareClock === writtenClock) return null;

  const generated = generateCronFromLocalTime({
    hour,
    minute,
    timeZone: compareTimeZone,
    repeat,
    targetTimeZone: scheduleTimeZone,
    referenceMs: fromMs,
  });
  if (!generated.ok) return null;

  const shiftNote =
    generated.dayShift === "previous-day"
      ? ` (the ${scheduleTimeZone} date is the previous day)`
      : generated.dayShift === "next-day"
        ? ` (the ${scheduleTimeZone} date is the next day)`
        : "";
  let message = `\`${parsed.normalizedExpression}\` runs in ${scheduleTimeZone}: ${writtenClock} ${scheduleTimeZone} fires at ${compareClock} in ${compareTimeZone}. If you meant ${writtenClock} ${compareTimeZone}, use \`${generated.expression}\` in ${scheduleTimeZone}${shiftNote}, or \`${generated.localExpression}\` with ${compareTimeZone} as the cron time zone (for example CRON_TZ).`;

  if (generated.alternatives.length === 2) {
    const [jan, jul] = generated.alternatives;
    message += ` ${compareTimeZone} observes DST, so ${writtenClock} local maps to \`${jan.expression}\` ${jan.label} and \`${jul.expression}\` ${jul.label} in ${scheduleTimeZone}; one ${scheduleTimeZone} cron cannot track local DST all year.`;
  }
  return message;
}

// --- Analysis ---------------------------------------------------------------

type CronAnalysisDraft = Omit<CronAnalysis, "report">;

function parseFromInput(
  raw: string | undefined,
  nowMs: number,
): { ok: true; ms: number } | CronFailure {
  const nowFloor = Number.isFinite(nowMs) ? Math.floor(nowMs / 1000) * 1000 : Date.now();
  const trimmed = (raw ?? "").trim();
  if (trimmed.length === 0) return { ok: true, ms: nowFloor };
  const invalid = {
    ok: false as const,
    error:
      "Invalid start time. Use ISO-8601 such as 2027-03-13T00:00:00Z; times without an offset are treated as UTC.",
    field: "from",
  };
  if (trimmed.length > 40 || !FROM_RE.test(trimmed)) return invalid;
  const normalized = trimmed.replace(" ", "T");
  let parseable: string;
  if (/^\d{4}-\d{2}-\d{2}$/.test(normalized)) {
    parseable = `${normalized}T00:00:00Z`;
  } else if (/(?:Z|[+-]\d{2}:\d{2})$/i.test(normalized)) {
    parseable = normalized;
  } else {
    parseable = `${normalized}Z`;
  }
  const ms = Date.parse(parseable);
  if (!Number.isFinite(ms)) return invalid;
  const year = new Date(ms).getUTCFullYear();
  if (year < 1970 || year > 2200) {
    return {
      ok: false,
      error: "Start time must be between the years 1970 and 2200.",
      field: "from",
    };
  }
  return { ok: true, ms: Math.floor(ms / 1000) * 1000 };
}

function runKindLabel(kind: RunKind): string {
  if (kind === "repeated-first") return "repeated first (DST)";
  if (kind === "repeated-second") return "repeated second (standard)";
  return "normal";
}

function formatRunReport(result: CronAnalysisDraft): string {
  const lines: string[] = [];
  lines.push("Cron schedule report");
  lines.push("====================");
  lines.push(
    `Expression: ${result.normalizedExpression}${result.macro ? ` (from ${result.macro})` : ""}`,
  );
  lines.push(
    `Schedule time zone: ${result.scheduleTimeZone} (${formatUtcOffset(
      Math.round(timeZoneOffsetMs(result.fromMs, result.scheduleTimeZone) / 60000),
    )} at start)`,
  );
  lines.push(`Compare time zone: ${result.compareTimeZone}`);
  lines.push(`Start from (UTC): ${result.fromIso}`);
  lines.push(`Plain English: ${result.headline}`);
  lines.push("");
  lines.push("Field breakdown");
  for (const item of result.fields) {
    lines.push(`  ${item.field.padEnd(11)} ${item.raw.padEnd(12)} ${item.summary}`);
  }
  lines.push("");
  lines.push(`Next runs (${result.runs.length})`);
  if (result.runs.length === 0) {
    lines.push(`  (none within ${MAX_LOOKAHEAD_DAYS / 366} years)`);
  } else {
    result.runs.forEach((run, index) => {
      lines.push(
        `  ${String(index + 1).padStart(2)}. ${run.isoUtc} UTC | ${result.scheduleTimeZone} ${run.scheduleLocal} ${run.scheduleOffset} | ${result.compareTimeZone} ${run.compareLocal} ${run.compareOffset} | ${runKindLabel(run.kind)}`,
      );
    });
  }
  lines.push("");
  lines.push(`Warnings (${result.warnings.length})`);
  if (result.warnings.length === 0) {
    lines.push("  None.");
  } else {
    for (const warning of result.warnings) {
      lines.push(`  - [${warning.severity}] ${warning.message}`);
    }
  }
  lines.push("");
  lines.push("Scheduling insights");
  if (result.suggestions.length === 0) {
    lines.push("  None.");
  } else {
    for (const suggestion of result.suggestions) {
      lines.push(`  - ${suggestion}`);
    }
  }
  lines.push("");
  lines.push(`DST transitions (next ${Math.round(DST_HORIZON_DAYS / 365)} months)`);
  if (result.dstTransitions.length === 0) {
    lines.push("  No DST transitions in this window for the selected zone(s).");
  } else {
    for (const transition of result.dstTransitions) {
      lines.push(
        `  - ${transition.localDate} ${transition.zone} (${transition.role}): ${transition.jumpFrom} -> ${transition.jumpTo} (${transition.beforeOffset} -> ${transition.afterOffset}, ${transition.kind}); ${transition.impact}`,
      );
    }
  }
  return lines.join("\n");
}

export function analyzeCron(
  expression: string,
  options: AnalyzeCronOptions = {},
): AnalyzeCronResult {
  const runCount = options.runs ?? DEFAULT_RUNS;
  if (!Number.isInteger(runCount) || runCount < 1 || runCount > MAX_RUNS) {
    return {
      ok: false,
      error: `runs must be a whole number from 1 to ${MAX_RUNS}.`,
      field: "runs",
    };
  }

  const parsedResult = parseCronExpression(expression);
  if (!parsedResult.ok) return parsedResult;
  const parsed = parsedResult.parsed;

  const scheduleRaw = (options.scheduleTimeZone ?? "").trim();
  const scheduleTimeZone =
    scheduleRaw.length === 0 ? DEFAULT_SCHEDULE_TIME_ZONE : resolveTimeZone(scheduleRaw);
  if (!scheduleTimeZone) {
    return {
      ok: false,
      error: `Unknown schedule time zone "${scheduleRaw}". Use an IANA name such as UTC, Asia/Kolkata, or America/New_York.`,
      field: "scheduleTimeZone",
    };
  }
  const compareRaw = (options.compareTimeZone ?? "").trim();
  const compareTimeZone =
    compareRaw.length === 0 ? DEFAULT_COMPARE_TIME_ZONE : resolveTimeZone(compareRaw);
  if (!compareTimeZone) {
    return {
      ok: false,
      error: `Unknown compare time zone "${compareRaw}". Use an IANA name such as Asia/Kolkata, UTC, or Europe/Berlin.`,
      field: "compareTimeZone",
    };
  }

  const nowMs = options.nowMs ?? Date.now();
  const fromResult = parseFromInput(options.from, nowMs);
  if (!fromResult.ok) return fromResult;
  const fromMs = fromResult.ms;

  const ctx = makeDayContext(parsed);
  const runs = computeOccurrences(parsed, ctx, scheduleTimeZone, compareTimeZone, fromMs, runCount);

  const horizonMs = DST_HORIZON_DAYS * 86400000;
  const dstTransitions = buildDstEntries(
    parsed,
    ctx,
    scheduleTimeZone,
    "schedule",
    fromMs,
    horizonMs,
  );
  if (compareTimeZone !== scheduleTimeZone) {
    dstTransitions.push(
      ...buildDstEntries(parsed, ctx, compareTimeZone, "compare", fromMs, horizonMs),
    );
  }
  dstTransitions.sort((a, b) => a.transitionMs - b.transitionMs);

  const warnings: CronWarning[] = [];
  if (parsed.orRule) {
    warnings.push({
      code: "DOM_DOW_OR",
      severity: "warning",
      message: `Both day-of-month (${parsed.dayOfMonth.raw}) and day-of-week (${parsed.dayOfWeek.raw}) are restricted. POSIX/Vixie cron combines them with OR, not AND: this schedule fires on dates matching either field. Set one of them to * if you meant the intersection.`,
    });
  }
  let hasDstImpact = false;
  for (const transition of dstTransitions) {
    if (transition.role !== "schedule") continue;
    if (transition.kind === "spring-forward" && transition.matchedTimes.length > 0) {
      hasDstImpact = true;
      warnings.push({ code: "DST_GAP", severity: "warning", message: transition.impact });
    } else if (transition.kind === "fall-back" && transition.matchedTimes.length > 0) {
      hasDstImpact = true;
      warnings.push({ code: "DST_OVERLAP", severity: "warning", message: transition.impact });
    } else {
      warnings.push({ code: "DST_INFO", severity: "info", message: transition.impact });
    }
  }
  if (runs.length === 0) {
    warnings.push({
      code: "NEVER_RUNS",
      severity: "warning",
      message: `No matching run exists within the next ${MAX_LOOKAHEAD_DAYS / 366} years. Check the day-of-month and month pair (for example 31 2) and the weekday values.`,
    });
  }

  const suggestions: string[] = [];
  const timezoneSuggestion = buildTimezoneSuggestion(
    parsed,
    scheduleTimeZone,
    compareTimeZone,
    fromMs,
  );
  if (timezoneSuggestion) suggestions.push(timezoneSuggestion);
  if (hasDstImpact) {
    suggestions.push(
      `If this job must run at a fixed cadence, schedule it in UTC (or a zone without DST) instead of ${scheduleTimeZone} so a skipped or repeated local hour cannot drop or duplicate a run.`,
    );
  }

  const draft: CronAnalysisDraft = {
    ok: true,
    expression: expression.trim(),
    normalizedExpression: parsed.normalizedExpression,
    macro: parsed.macro,
    scheduleTimeZone,
    compareTimeZone,
    fromMs,
    fromIso: isoUtcFromMs(fromMs),
    headline: parsed.headline,
    fields: [parsed.minute, parsed.hour, parsed.dayOfMonth, parsed.month, parsed.dayOfWeek],
    runs,
    warnings,
    suggestions,
    dstTransitions,
  };
  return { ...draft, report: formatRunReport(draft) };
}
