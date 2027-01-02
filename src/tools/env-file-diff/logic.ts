export type EnvQuote = "none" | "single" | "double";

export interface EnvEntry {
  key: string;
  value: string;
  line: number;
  wasExported: boolean;
  quote: EnvQuote;
  empty: boolean;
}

export interface DuplicateKey {
  key: string;
  lines: number[];
}

export interface EnvParseStats {
  assignments: number;
  comments: number;
  blanks: number;
}

export interface EnvParseSuccess {
  ok: true;
  entries: EnvEntry[];
  duplicates: DuplicateKey[];
  stats: EnvParseStats;
}

export interface EnvParseFailure {
  ok: false;
  error: string;
  line: number;
  column: number;
}

export type EnvParseResult = EnvParseSuccess | EnvParseFailure;

export interface EnvDiffOptions {
  /** Key names or * globs to skip on both sides. Matching is case-sensitive by default. */
  ignoreKeys?: string[];
  caseInsensitiveKeys?: boolean;
  /** Safety cap on unique keys per file. */
  maxKeys?: number;
}

export interface EnvKeyLine {
  key: string;
  line: number;
}

export interface BlankValue {
  key: string;
  referenceLine: number;
  targetLine: number;
  referenceEmpty: boolean;
}

export interface PlaceholderValue {
  key: string;
  line: number;
  reason: string;
}

export interface ValueChange {
  key: string;
  referenceLine: number;
  targetLine: number;
}

export interface DuplicateFinding {
  side: "reference" | "target";
  key: string;
  lines: number[];
}

export interface EnvDiffSummary {
  referenceKeys: number;
  targetKeys: number;
  ignoredReference: number;
  ignoredTarget: number;
  matched: number;
  missing: number;
  extra: number;
  blank: number;
  placeholder: number;
  valueChanges: number;
  duplicates: number;
  ready: boolean;
}

export interface EnvDiffSuccess {
  ok: true;
  summary: EnvDiffSummary;
  missing: EnvKeyLine[];
  extra: EnvKeyLine[];
  blank: BlankValue[];
  placeholders: PlaceholderValue[];
  valueChanges: ValueChange[];
  duplicates: DuplicateFinding[];
  referenceStats: EnvParseStats;
  targetStats: EnvParseStats;
}

export interface EnvDiffFailure {
  ok: false;
  error: string;
  line?: number;
  column?: number;
}

export type EnvDiffResult = EnvDiffSuccess | EnvDiffFailure;

export const DEFAULT_MAX_KEYS = 5000;

export const SAMPLE_REFERENCE = `# Production environment (reference)
NODE_ENV=production
PORT=8080
DATABASE_URL=postgres://app:secret@db.internal:5432/app
REDIS_URL=redis://cache.internal:6379
STRIPE_SECRET_KEY=sk_live_51Nexample
STRIPE_WEBHOOK_SECRET=whsec_live_example
JWT_SIGNING_KEY=prod-signing-key-value
SENDGRID_API_KEY=SG.prod-example-key
S3_BUCKET=app-prod-assets
S3_REGION=eu-west-1
FEATURE_NEW_CHECKOUT=true
LOG_LEVEL=info`;

export const SAMPLE_TARGET = `# Local deploy target (target)
export NODE_ENV=production
PORT=8080
DATABASE_URL=postgres://app:local@localhost:5432/app
REDIS_URL=
STRIPE_SECRET_KEY=changeme
STRIPE_WEBHOOK_SECRET=whsec_live_example
S3_BUCKET=app-prod-assets
S3_REGION=eu-west-1
FEATURE_NEW_CHECKOUT=false
LOG_LEVEL=info
SENTRY_DSN=https://local@sentry.invalid/1
LEGACY_DEBUG_TOKEN=dev-only
PORT=3000`;

const PLACEHOLDER_RULES: { pattern: RegExp; reason: string }[] = [
  { pattern: /^<[^<>]+>$/, reason: "angle-bracket placeholder" },
  {
    pattern:
      /^(?:changeme|change-me|change_me|replace-?me|replace_?me|todo|tbd|fixme|placeholder|dummy|sample|example|xxx+)$/i,
    reason: "placeholder word",
  },
  { pattern: /^your[-_].*$/i, reason: "your-... placeholder" },
  { pattern: /^.*[-_]here$/i, reason: "..._here placeholder" },
  { pattern: /^(?:insert|put|enter)[-_ ].*$/i, reason: "instruction placeholder" },
  { pattern: /^\*+$/, reason: "masked placeholder" },
];

const KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_.-]*$/;

export function parseIgnorePatterns(input: string): string[] {
  const seen = new Set<string>();
  const patterns: string[] = [];
  for (const token of input.split(/[\n,]+/)) {
    const pattern = token.trim();
    if (!pattern || seen.has(pattern)) continue;
    seen.add(pattern);
    patterns.push(pattern);
    if (patterns.length >= 100) break;
  }
  return patterns;
}

/** Wildcard matching with `*` only. It scans literal segments, so there is no regex to backtrack. */
export function globMatch(value: string, pattern: string): boolean {
  if (!pattern.includes("*")) return value === pattern;
  if (pattern === "*") return true;

  const parts = pattern.split("*");
  let position = 0;

  if (parts[0] !== "") {
    if (!value.startsWith(parts[0])) return false;
    position = parts[0].length;
  }

  for (let index = 1; index < parts.length - 1; index++) {
    const segment = parts[index];
    if (!segment) continue;
    const found = value.indexOf(segment, position);
    if (found === -1) return false;
    position = found + segment.length;
  }

  const last = parts[parts.length - 1];
  if (!last) return true;
  return value.length >= position + last.length && value.endsWith(last);
}

function isSpace(char: string): boolean {
  return char === " " || char === "\t";
}

function fail(error: string, line: number, column: number): EnvParseFailure {
  return { ok: false, error, line, column };
}

function shorten(value: string, max = 32): string {
  return value.length > max ? `${value.slice(0, max)}...` : value;
}

function unescapeDouble(raw: string): string {
  let out = "";
  for (let index = 0; index < raw.length; index++) {
    const char = raw[index];
    if (char === "\\" && index + 1 < raw.length) {
      const next = raw[index + 1];
      if (next === "n") out += "\n";
      else if (next === "r") out += "\r";
      else if (next === "t") out += "\t";
      else if (next === '"') out += '"';
      else if (next === "\\") out += "\\";
      else out += `\\${next}`;
      index += 1;
    } else {
      out += char;
    }
  }
  return out;
}

function parseLineValue(
  line: string,
  valueStart: number,
  lineNo: number,
  label: string,
): { ok: true; value: string; quote: EnvQuote } | EnvParseFailure {
  const first = line[valueStart];

  if (first === '"' || first === "'") {
    const quote: EnvQuote = first === '"' ? "double" : "single";
    const quoteName = quote === "double" ? "double" : "single";
    let cursor = valueStart + 1;
    let closed = false;

    while (cursor < line.length) {
      const char = line[cursor];
      if (quote === "double" && char === "\\") {
        if (cursor + 1 >= line.length) break;
        cursor += 2;
        continue;
      }
      if (char === first) {
        closed = true;
        break;
      }
      cursor += 1;
    }

    if (!closed) {
      return fail(
        `${label}: unterminated ${quoteName} quote on line ${lineNo}, column ${valueStart + 1}.`,
        lineNo,
        valueStart + 1,
      );
    }

    const inner = line.slice(valueStart + 1, cursor);
    let tailStart = cursor + 1;
    while (tailStart < line.length && isSpace(line[tailStart])) tailStart += 1;
    const tail = line.slice(tailStart);
    if (tail !== "" && !tail.startsWith("#")) {
      return fail(
        `${label}: unexpected text after the closing quote on line ${lineNo}, column ${tailStart + 1}.`,
        lineNo,
        tailStart + 1,
      );
    }

    const value = quote === "double" ? unescapeDouble(inner) : inner;
    return { ok: true, value, quote };
  }

  let end = line.length;
  for (let index = valueStart; index < line.length; index++) {
    if (line[index] === "#" && (index === valueStart || isSpace(line[index - 1]))) {
      end = index;
      break;
    }
  }
  const value = line.slice(valueStart, end).trim();
  return { ok: true, value, quote: "none" };
}

export function parseEnvFile(text: string, label = "File"): EnvParseResult {
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const lines = source.split(/\r\n|\n|\r/);
  const entries: EnvEntry[] = [];
  const indexByKey = new Map<string, number>();
  const linesByKey = new Map<string, number[]>();
  const stats: EnvParseStats = { assignments: 0, comments: 0, blanks: 0 };

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    const lineNo = index + 1;
    let offset = 0;
    while (offset < line.length && isSpace(line[offset])) offset += 1;

    if (offset >= line.length) {
      stats.blanks += 1;
      continue;
    }
    if (line[offset] === "#") {
      stats.comments += 1;
      continue;
    }

    let wasExported = false;
    if (line.startsWith("export", offset) && isSpace(line[offset + 6] ?? "")) {
      wasExported = true;
      offset += 6;
      while (offset < line.length && isSpace(line[offset])) offset += 1;
    }

    const eq = line.indexOf("=", offset);
    if (eq === -1) {
      const snippet = shorten(line.slice(offset).trim());
      return fail(
        `${label}: expected KEY=VALUE on line ${lineNo}, column ${offset + 1} (found "${snippet}").`,
        lineNo,
        offset + 1,
      );
    }

    const key = line.slice(offset, eq).trim();
    if (key === "") {
      return fail(
        `${label}: missing variable name before "=" on line ${lineNo}, column ${eq + 1}.`,
        lineNo,
        eq + 1,
      );
    }
    if (!KEY_PATTERN.test(key)) {
      return fail(
        `${label}: invalid variable name "${shorten(key)}" on line ${lineNo}, column ${offset + 1}. Use letters, digits, "_", "." or "-", starting with a letter or "_".`,
        lineNo,
        offset + 1,
      );
    }

    let valueStart = eq + 1;
    while (valueStart < line.length && isSpace(line[valueStart])) valueStart += 1;

    const parsedValue = parseLineValue(line, valueStart, lineNo, label);
    if (!parsedValue.ok) return parsedValue;

    stats.assignments += 1;
    const entry: EnvEntry = {
      key,
      value: parsedValue.value,
      line: lineNo,
      wasExported,
      quote: parsedValue.quote,
      empty: parsedValue.value === "",
    };

    const existingIndex = indexByKey.get(key);
    const seenLines = linesByKey.get(key);
    if (seenLines) {
      seenLines.push(lineNo);
    } else {
      linesByKey.set(key, [lineNo]);
    }
    if (existingIndex !== undefined) {
      entries[existingIndex] = entry;
    } else {
      indexByKey.set(key, entries.length);
      entries.push(entry);
    }
  }

  if (entries.length === 0) {
    return fail(`${label}: no KEY=VALUE assignments found on line 1, column 1.`, 1, 1);
  }

  const duplicates: DuplicateKey[] = [];
  for (const [key, seenLines] of linesByKey) {
    if (seenLines.length > 1) duplicates.push({ key, lines: seenLines });
  }

  return { ok: true, entries, duplicates, stats };
}

export function detectPlaceholder(value: string): string | null {
  if (value === "") return null;
  const trimmed = value.trim();
  for (const rule of PLACEHOLDER_RULES) {
    if (rule.pattern.test(trimmed)) return rule.reason;
  }
  return null;
}

function buildMatcher(patterns: string[], caseInsensitive: boolean): (key: string) => boolean {
  if (patterns.length === 0) return () => false;
  const normalized = patterns.map((pattern) => (caseInsensitive ? pattern.toLowerCase() : pattern));
  return (key: string) => {
    const candidate = caseInsensitive ? key.toLowerCase() : key;
    return normalized.some((pattern) => globMatch(candidate, pattern));
  };
}

export function diffEnvFiles(
  referenceText: string,
  targetText: string,
  options: EnvDiffOptions = {},
): EnvDiffResult {
  const maxKeys = Number.isFinite(options.maxKeys)
    ? Math.min(50_000, Math.max(1, Math.floor(options.maxKeys ?? DEFAULT_MAX_KEYS)))
    : DEFAULT_MAX_KEYS;

  const reference = parseEnvFile(referenceText, "Reference .env");
  if (!reference.ok) {
    return { ok: false, error: reference.error, line: reference.line, column: reference.column };
  }
  const target = parseEnvFile(targetText, "Target .env");
  if (!target.ok) {
    return { ok: false, error: target.error, line: target.line, column: target.column };
  }
  if (reference.entries.length > maxKeys) {
    return {
      ok: false,
      error: `Reference .env has ${reference.entries.length} unique keys, over the ${maxKeys}-key limit.`,
      line: 1,
      column: 1,
    };
  }
  if (target.entries.length > maxKeys) {
    return {
      ok: false,
      error: `Target .env has ${target.entries.length} unique keys, over the ${maxKeys}-key limit.`,
      line: 1,
      column: 1,
    };
  }

  const matcher = buildMatcher(options.ignoreKeys ?? [], Boolean(options.caseInsensitiveKeys));

  const referenceMap = new Map<string, EnvEntry>();
  const targetMap = new Map<string, EnvEntry>();
  const missing: EnvKeyLine[] = [];
  const extra: EnvKeyLine[] = [];
  const blank: BlankValue[] = [];
  const placeholders: PlaceholderValue[] = [];
  const valueChanges: ValueChange[] = [];
  let ignoredReference = 0;
  let ignoredTarget = 0;
  let matched = 0;

  for (const entry of reference.entries) {
    if (matcher(entry.key)) {
      ignoredReference += 1;
      continue;
    }
    referenceMap.set(entry.key, entry);
  }
  for (const entry of target.entries) {
    if (matcher(entry.key)) {
      ignoredTarget += 1;
      continue;
    }
    targetMap.set(entry.key, entry);
  }

  for (const entry of referenceMap.values()) {
    const targetEntry = targetMap.get(entry.key);
    if (!targetEntry) {
      missing.push({ key: entry.key, line: entry.line });
      continue;
    }
    if (targetEntry.empty) {
      blank.push({
        key: entry.key,
        referenceLine: entry.line,
        targetLine: targetEntry.line,
        referenceEmpty: entry.empty,
      });
      continue;
    }
    if (entry.empty) {
      // The reference documents the key as optional or blank, so a blank reference is not drift.
      matched += 1;
      continue;
    }
    if (entry.value !== targetEntry.value) {
      valueChanges.push({
        key: entry.key,
        referenceLine: entry.line,
        targetLine: targetEntry.line,
      });
    } else {
      matched += 1;
    }
  }

  for (const entry of targetMap.values()) {
    if (!referenceMap.has(entry.key)) extra.push({ key: entry.key, line: entry.line });
  }

  for (const entry of targetMap.values()) {
    if (entry.empty) continue;
    const reason = detectPlaceholder(entry.value);
    if (reason) placeholders.push({ key: entry.key, line: entry.line, reason });
  }

  const duplicates: DuplicateFinding[] = [
    ...reference.duplicates
      .filter((item) => !matcher(item.key))
      .map((item) => ({ side: "reference" as const, key: item.key, lines: item.lines })),
    ...target.duplicates
      .filter((item) => !matcher(item.key))
      .map((item) => ({ side: "target" as const, key: item.key, lines: item.lines })),
  ];

  const ready = missing.length === 0 && blank.length === 0 && placeholders.length === 0;

  return {
    ok: true,
    summary: {
      referenceKeys: referenceMap.size,
      targetKeys: targetMap.size,
      ignoredReference,
      ignoredTarget,
      matched,
      missing: missing.length,
      extra: extra.length,
      blank: blank.length,
      placeholder: placeholders.length,
      valueChanges: valueChanges.length,
      duplicates: duplicates.length,
      ready,
    },
    missing,
    extra,
    blank,
    placeholders,
    valueChanges,
    duplicates,
    referenceStats: reference.stats,
    targetStats: target.stats,
  };
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

export function buildTextReport(result: EnvDiffSuccess): string {
  const { summary } = result;
  const lines: string[] = [".env parity report", "==================="];

  lines.push(
    `Reference: ${plural(summary.referenceKeys, "key")} (${plural(result.referenceStats.assignments, "assignment")})`,
    `Target:    ${plural(summary.targetKeys, "key")} (${plural(result.targetStats.assignments, "assignment")})`,
    "",
  );

  if (summary.ready) {
    lines.push(
      "Status: READY",
      "  Every reference key exists in the target with a non-empty, non-placeholder value.",
    );
  } else {
    lines.push("Status: NOT READY");
    if (summary.missing > 0) {
      lines.push(
        `  ${plural(summary.missing, "key")} from the reference ${summary.missing === 1 ? "is" : "are"} missing in the target.`,
      );
    }
    if (summary.blank > 0) {
      lines.push(
        `  ${plural(summary.blank, "key")} present in both files ${summary.blank === 1 ? "has" : "have"} a blank target value.`,
      );
    }
    if (summary.placeholder > 0) {
      lines.push(
        `  ${plural(summary.placeholder, "key")} still hold${summary.placeholder === 1 ? "s" : ""} a placeholder value in the target.`,
      );
    }
  }

  if (result.missing.length > 0) {
    lines.push("", `Missing in target (${result.missing.length})`);
    for (const item of result.missing) {
      lines.push(`  - ${item.key}  (reference line ${item.line})`);
    }
  }

  if (result.blank.length > 0) {
    lines.push("", `Blank target value (${result.blank.length})`);
    for (const item of result.blank) {
      const note = item.referenceEmpty
        ? "reference is also blank"
        : `reference line ${item.referenceLine}`;
      lines.push(`  - ${item.key}  (target line ${item.targetLine}, ${note})`);
    }
  }

  if (result.placeholders.length > 0) {
    lines.push("", `Placeholder values in target (${result.placeholders.length})`);
    for (const item of result.placeholders) {
      lines.push(`  - ${item.key}  (target line ${item.line}, ${item.reason})`);
    }
  }

  if (result.duplicates.length > 0) {
    lines.push("", `Duplicate keys (${result.duplicates.length}) - last assignment wins`);
    for (const item of result.duplicates) {
      lines.push(`  ! ${item.side}: ${item.key}  (lines ${item.lines.join(", ")})`);
    }
  }

  if (result.valueChanges.length > 0) {
    lines.push("", `Values differ (${result.valueChanges.length}) - values are not shown`);
    for (const item of result.valueChanges) {
      lines.push(
        `  ~ ${item.key}  (reference line ${item.referenceLine}, target line ${item.targetLine})`,
      );
    }
  }

  if (result.extra.length > 0) {
    lines.push("", `Extra in target (${result.extra.length}) - not in reference`);
    for (const item of result.extra) {
      lines.push(`  + ${item.key}  (target line ${item.line})`);
    }
  }

  const ignoredTotal = summary.ignoredReference + summary.ignoredTarget;
  lines.push(
    "",
    `Ignored keys: ${ignoredTotal === 0 ? "none" : `${summary.ignoredReference} in reference, ${summary.ignoredTarget} in target`}`,
    "Values are never printed in this report. Review the files themselves to confirm a value.",
  );

  return lines.join("\n");
}

export function buildJsonReport(result: EnvDiffSuccess): string {
  return JSON.stringify(
    {
      ok: true,
      summary: result.summary,
      missing: result.missing,
      extra: result.extra,
      blank: result.blank,
      placeholders: result.placeholders,
      valueChanges: result.valueChanges,
      duplicates: result.duplicates,
    },
    null,
    2,
  );
}

export function buildMissingTemplate(result: EnvDiffSuccess): string {
  if (result.missing.length === 0) {
    return "# No missing keys. The target has every key from the reference.";
  }
  const lines = [
    `# Missing keys from the reference (${result.missing.length}). Fill each value before deploy.`,
  ];
  for (const item of result.missing) lines.push(`${item.key}=`);
  return lines.join("\n");
}
