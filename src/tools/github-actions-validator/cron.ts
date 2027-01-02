export interface CronValidation {
  valid: boolean;
  error?: string;
  hint?: string;
  /** True when the schedule runs more often than GitHub Actions' 5-minute floor. */
  tooFrequent?: boolean;
}

const MONTH_NAMES: Record<string, number> = {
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
};

const DOW_NAMES: Record<string, number> = {
  SUN: 0,
  MON: 1,
  TUE: 2,
  WED: 3,
  THU: 4,
  FRI: 5,
  SAT: 6,
};

interface CronFieldSpec {
  label: string;
  min: number;
  max: number;
  names?: Record<string, number>;
}

const CRON_FIELDS: CronFieldSpec[] = [
  { label: "minute", min: 0, max: 59 },
  { label: "hour", min: 0, max: 23 },
  { label: "day of month", min: 1, max: 31 },
  { label: "month", min: 1, max: 12, names: MONTH_NAMES },
  { label: "day of week", min: 0, max: 6, names: DOW_NAMES },
];

function parseFieldValue(raw: string, spec: CronFieldSpec): number | null {
  const token = raw.trim().toUpperCase();
  if (token === "") return null;
  if (spec.names && Object.hasOwn(spec.names, token)) {
    return spec.names[token];
  }
  if (token.length > 3) return null;
  for (const ch of token) {
    if (ch < "0" || ch > "9") return null;
  }
  const value = Number(token);
  if (!Number.isInteger(value) || value < spec.min || value > spec.max) return null;
  return value;
}

function validateCronField(field: string, spec: CronFieldSpec): string | null {
  if (field === "") return `the ${spec.label} field is empty`;
  if (field.includes("?")) {
    return `the ${spec.label} field uses "?", which POSIX cron (used by GitHub Actions) does not support; use "*"`;
  }
  const terms = field.split(",");
  if (terms.length > 64) return `the ${spec.label} field has too many comma-separated values`;
  for (const term of terms) {
    if (term === "") return `the ${spec.label} field has an empty item`;
    const parts = term.split("/");
    if (parts.length > 2) return `"${term}" in the ${spec.label} field has more than one "/"`;
    const base = parts[0];
    const stepPart = parts[1];
    if (stepPart !== undefined) {
      let digitsOnly = stepPart.length > 0 && stepPart.length <= 3;
      if (digitsOnly) {
        for (const ch of stepPart) {
          if (ch < "0" || ch > "9") digitsOnly = false;
        }
      }
      if (!digitsOnly)
        return `"${term}" in the ${spec.label} field has an invalid step "${stepPart}"`;
      const step = Number(stepPart);
      if (step <= 0) return `"${term}" in the ${spec.label} field needs a step of at least 1`;
      if (step > spec.max - spec.min + 1) {
        return `"${term}" in the ${spec.label} field has a step larger than the field range`;
      }
    }
    if (base === "*") continue;
    const range = base.split("-");
    if (range.length > 2) return `"${base}" in the ${spec.label} field is not a valid range`;
    if (range.length === 1) {
      if (parseFieldValue(range[0], spec) === null) {
        return `"${base}" is not a valid ${spec.label} value (${rangeHint(spec)})`;
      }
      continue;
    }
    const start = parseFieldValue(range[0], spec);
    const end = parseFieldValue(range[1], spec);
    if (start === null || end === null) {
      return `"${base}" is not a valid ${spec.label} range (${rangeHint(spec)})`;
    }
    if (start > end) {
      return `"${base}" in the ${spec.label} field starts after it ends`;
    }
  }
  return null;
}

function rangeHint(spec: CronFieldSpec): string {
  const base = `${spec.min}-${spec.max}`;
  if (spec.names) {
    const names = Object.keys(spec.names).join(", ");
    return `${base} or names ${names}`;
  }
  return base;
}

function isTooFrequent(minute: string, hour: string): boolean {
  const hourEvery = hour === "*" || hour === "*/1";
  if (!hourEvery) return false;
  if (minute === "*" || minute === "*/1") return true;
  if (minute.startsWith("*/")) {
    const stepPart = minute.slice(2);
    if (stepPart.length > 0 && stepPart.length <= 3) {
      let digits = true;
      for (const ch of stepPart) {
        if (ch < "0" || ch > "9") digits = false;
      }
      if (digits) {
        const step = Number(stepPart);
        return step >= 1 && step < 5;
      }
    }
  }
  return false;
}

export function validateCronExpression(expression: string): CronValidation {
  const trimmed = expression.trim();
  if (trimmed === "") {
    return {
      valid: false,
      error: "Cron expression is empty.",
      hint: "Use five fields: minute hour day-of-month month day-of-week, for example 0 17 * * 1-5.",
    };
  }
  if (trimmed.startsWith("@")) {
    return {
      valid: false,
      error: `"${trimmed.slice(0, 24)}" is a cron macro, not a five-field schedule.`,
      hint: "GitHub Actions does not accept @daily or @hourly; write the five fields instead, for example 0 0 * * *.",
    };
  }
  const fields = trimmed.split(/\s+/);
  if (fields.length !== 5) {
    if (fields.length === 6) {
      return {
        valid: false,
        error: `Cron expression has 6 fields; GitHub Actions expects 5.`,
        hint: "Remove the seconds field: minute hour day-of-month month day-of-week (for example 0 0 17 * * 1-5, not 0 0 17 * * 1-5 0).",
      };
    }
    return {
      valid: false,
      error: `Cron expression has ${fields.length} field${fields.length === 1 ? "" : "s"}; GitHub Actions expects 5.`,
      hint: "Use minute hour day-of-month month day-of-week, for example 30 6 * * 1-5 for 06:30 UTC on weekdays.",
    };
  }
  for (let i = 0; i < CRON_FIELDS.length; i++) {
    const problem = validateCronField(fields[i], CRON_FIELDS[i]);
    if (problem) {
      return {
        valid: false,
        error: `Invalid cron expression: ${problem}.`,
        hint:
          CRON_FIELDS[i].label === "day of week"
            ? "Day of week is 0-6 or SUN-SAT (0 or SUN is Sunday); GitHub Actions cron uses UTC."
            : "Fields use *, lists (a,b), ranges (a-b), and steps (*/n or a-b/n) within each field's range.",
      };
    }
  }
  return {
    valid: true,
    tooFrequent: isTooFrequent(fields[0], fields[1]),
  };
}
