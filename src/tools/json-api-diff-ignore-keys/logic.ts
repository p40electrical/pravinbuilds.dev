export type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { [key: string]: JsonValue };

export type JsonObject = { [key: string]: JsonValue };
export type ArrayMode = "key" | "index" | "unordered";
export type ChangeKind = "added" | "removed" | "changed" | "type";

export interface DiffOptions {
  /** Property names or * globs to skip at any depth. Matching is case-sensitive by default. */
  ignoreKeys?: string[];
  /** How arrays are aligned before comparing items. */
  arrayMode?: ArrayMode;
  /** Dot path to a scalar property used as the array key, for example `id` or `attributes.sku`. */
  arrayKey?: string;
  caseInsensitiveKeys?: boolean;
  /** Safety cap so a pathological payload cannot build an unbounded report. */
  maxChanges?: number;
}

export type NormalizedDiffOptions = Required<DiffOptions>;

export interface DiffChange {
  path: string;
  kind: ChangeKind;
  before?: JsonValue;
  after?: JsonValue;
  beforeType?: string;
  afterType?: string;
}

export interface DiffStats {
  added: number;
  removed: number;
  changed: number;
  typeChanged: number;
  ignored: number;
  reorderedArrays: number;
  total: number;
  truncated: boolean;
}

export interface DiffResult {
  equal: boolean;
  changes: DiffChange[];
  stats: DiffStats;
  warnings: string[];
  options: NormalizedDiffOptions;
}

export interface ParseFailure {
  ok: false;
  label: string;
  message: string;
  line: number | null;
  column: number | null;
  position: number | null;
}

export type ParseResult = { ok: true; value: JsonValue } | ParseFailure;

export const DEFAULT_IGNORE_PATTERNS = [
  "createdAt",
  "updatedAt",
  "deletedAt",
  "created_at",
  "updated_at",
  "deleted_at",
  "timestamp",
  "requestId",
  "traceId",
  "correlationId",
  "spanId",
];

export const TIMESTAMP_PRESET = [
  "createdAt",
  "updatedAt",
  "deletedAt",
  "created_at",
  "updated_at",
  "deleted_at",
  "timestamp",
  "date",
  "time",
];

export const ID_PRESET = [
  "id",
  "uuid",
  "requestId",
  "traceId",
  "correlationId",
  "spanId",
  "nonce",
  "etag",
];

export const DEFAULT_DIFF_OPTIONS: NormalizedDiffOptions = {
  ignoreKeys: DEFAULT_IGNORE_PATTERNS,
  arrayMode: "key",
  arrayKey: "id",
  caseInsensitiveKeys: false,
  maxChanges: 1000,
};

export const SAMPLE_LEFT = `{
  "requestId": "req_8f21c",
  "timestamp": "2026-12-09T09:14:02Z",
  "data": {
    "orderId": "ord_1042",
    "status": "processing",
    "customer": {
      "id": "cus_77",
      "name": "Ada Lovelace",
      "email": "ada@example.com"
    },
    "items": [
      {
        "id": "sku_1",
        "name": "Mechanical Keyboard",
        "quantity": 1,
        "unitPrice": 129.00,
        "updatedAt": "2026-12-09T09:13:58Z"
      },
      {
        "id": "sku_2",
        "name": "USB-C Cable",
        "quantity": 2,
        "unitPrice": 12.50,
        "updatedAt": "2026-12-09T09:13:58Z"
      }
    ],
    "totals": {
      "subtotal": 154.00,
      "shipping": 0,
      "tax": 12.32,
      "grandTotal": 166.32
    }
  }
}`;

export const SAMPLE_RIGHT = `{
  "requestId": "req_8f22d",
  "timestamp": "2026-12-09T09:14:09Z",
  "data": {
    "orderId": "ord_1042",
    "status": "shipped",
    "customer": {
      "id": "cus_77",
      "name": "Ada Lovelace",
      "email": "ada@example.com"
    },
    "items": [
      {
        "id": "sku_2",
        "name": "USB-C Cable",
        "quantity": 2,
        "unitPrice": 12.50,
        "updatedAt": "2026-12-09T09:14:05Z"
      },
      {
        "id": "sku_1",
        "name": "Mechanical Keyboard",
        "quantity": 1,
        "unitPrice": 129.00,
        "updatedAt": "2026-12-09T09:14:05Z"
      },
      {
        "id": "sku_3",
        "name": "Laptop Stand",
        "quantity": 1,
        "unitPrice": 45.00,
        "updatedAt": "2026-12-09T09:14:05Z"
      }
    ],
    "totals": {
      "subtotal": 199.00,
      "tax": 15.92,
      "grandTotal": 214.92
    },
    "estimatedDelivery": "2026-12-12"
  }
}`;

const MISSING = Symbol("missing");

interface DiffContext {
  changes: DiffChange[];
  warnings: string[];
  warningSet: Set<string>;
  stats: DiffStats;
  options: NormalizedDiffOptions;
  keyMatcher: (key: string) => boolean;
}

type KeyedItem = { ok: true; key: string } | { ok: false };

function hasOwn(value: JsonObject, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function isJsonObject(value: JsonValue): value is JsonObject {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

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

function normalizeOptions(options: DiffOptions = {}): NormalizedDiffOptions {
  const arrayMode: ArrayMode =
    options.arrayMode === "index" || options.arrayMode === "unordered" ? options.arrayMode : "key";
  const rawKey = (options.arrayKey ?? DEFAULT_DIFF_OPTIONS.arrayKey).trim();
  const requestedMax = options.maxChanges ?? DEFAULT_DIFF_OPTIONS.maxChanges;
  const maxChanges = Number.isFinite(requestedMax)
    ? Math.min(50_000, Math.max(1, Math.floor(requestedMax)))
    : DEFAULT_DIFF_OPTIONS.maxChanges;

  const patterns: string[] = [];
  const seen = new Set<string>();
  for (const pattern of options.ignoreKeys ?? DEFAULT_DIFF_OPTIONS.ignoreKeys) {
    const trimmed = pattern.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    patterns.push(trimmed);
    if (patterns.length >= 200) break;
  }

  return {
    ignoreKeys: patterns,
    arrayMode,
    arrayKey: rawKey || DEFAULT_DIFF_OPTIONS.arrayKey,
    caseInsensitiveKeys: Boolean(options.caseInsensitiveKeys),
    maxChanges,
  };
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

function buildKeyMatcher(patterns: string[], caseInsensitive: boolean): (key: string) => boolean {
  if (patterns.length === 0) return () => false;
  const normalized = patterns.map((pattern) => (caseInsensitive ? pattern.toLowerCase() : pattern));
  return (key: string) => {
    const candidate = caseInsensitive ? key.toLowerCase() : key;
    return normalized.some((pattern) => globMatch(candidate, pattern));
  };
}

function emptyStats(): DiffStats {
  return {
    added: 0,
    removed: 0,
    changed: 0,
    typeChanged: 0,
    ignored: 0,
    reorderedArrays: 0,
    total: 0,
    truncated: false,
  };
}

function valueType(value: JsonValue): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
}

function pathForProperty(path: string, key: string): string {
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key)
    ? `${path}.${key}`
    : `${path}[${JSON.stringify(key)}]`;
}

function warn(ctx: DiffContext, message: string): void {
  if (ctx.warningSet.has(message)) return;
  if (ctx.warnings.length >= 20) return;
  ctx.warningSet.add(message);
  ctx.warnings.push(message);
}

function pushChange(ctx: DiffContext, change: DiffChange): void {
  if (ctx.changes.length >= ctx.options.maxChanges) {
    ctx.stats.truncated = true;
    return;
  }
  ctx.changes.push(change);
  if (change.kind === "added") ctx.stats.added += 1;
  else if (change.kind === "removed") ctx.stats.removed += 1;
  else if (change.kind === "changed") ctx.stats.changed += 1;
  else ctx.stats.typeChanged += 1;
}

function diffValue(
  ctx: DiffContext,
  path: string,
  before: JsonValue,
  after: JsonValue,
  depth = 0,
): void {
  if (ctx.stats.truncated) return;
  if (depth > 512) {
    warn(ctx, `Comparison stopped at ${path}: nesting is deeper than 512 levels.`);
    return;
  }

  const beforeType = valueType(before);
  const afterType = valueType(after);

  if (beforeType !== afterType) {
    pushChange(ctx, {
      path,
      kind: "type",
      before,
      after,
      beforeType,
      afterType,
    });
    return;
  }

  if (beforeType === "array" && beforeType === afterType) {
    diffArray(ctx, path, before as JsonValue[], after as JsonValue[], depth);
    return;
  }

  if (beforeType === "object") {
    diffObject(ctx, path, before as JsonObject, after as JsonObject, depth);
    return;
  }

  if (before !== after) {
    pushChange(ctx, { path, kind: "changed", before, after, beforeType, afterType });
  }
}

function diffObject(
  ctx: DiffContext,
  path: string,
  before: JsonObject,
  after: JsonObject,
  depth: number,
): void {
  const keys: string[] = [];
  const seen = new Set<string>();
  for (const key of Object.keys(before)) {
    seen.add(key);
    keys.push(key);
  }
  for (const key of Object.keys(after)) {
    if (!seen.has(key)) keys.push(key);
  }

  for (const key of keys) {
    if (ctx.stats.truncated) return;
    const inBefore = hasOwn(before, key);
    const inAfter = hasOwn(after, key);

    if (ctx.keyMatcher(key)) {
      if (inBefore || inAfter) ctx.stats.ignored += 1;
      continue;
    }

    const childPath = pathForProperty(path, key);
    if (!inAfter) {
      pushChange(ctx, { path: childPath, kind: "removed", before: before[key] });
    } else if (!inBefore) {
      pushChange(ctx, { path: childPath, kind: "added", after: after[key] });
    } else {
      diffValue(ctx, childPath, before[key], after[key], depth + 1);
    }
  }
}

function diffByIndex(
  ctx: DiffContext,
  path: string,
  before: JsonValue[],
  after: JsonValue[],
  depth: number,
): void {
  const length = Math.max(before.length, after.length);
  for (let index = 0; index < length; index++) {
    if (ctx.stats.truncated) return;
    const childPath = `${path}[${index}]`;
    if (index >= before.length) {
      pushChange(ctx, { path: childPath, kind: "added", after: after[index] });
    } else if (index >= after.length) {
      pushChange(ctx, { path: childPath, kind: "removed", before: before[index] });
    } else {
      diffValue(ctx, childPath, before[index], after[index], depth + 1);
    }
  }
}

function readKeyPath(item: JsonValue, segments: string[]): JsonValue | typeof MISSING {
  let current: JsonValue = item;
  for (const segment of segments) {
    if (!isJsonObject(current) || !hasOwn(current, segment)) return MISSING;
    current = current[segment];
  }
  return current;
}

function itemKey(item: JsonValue, segments: string[]): KeyedItem {
  const value = readKeyPath(item, segments);
  if (value === MISSING || value === null) return { ok: false };
  if (typeof value === "string") return { ok: true, key: `s:${JSON.stringify(value)}` };
  if (typeof value === "number" && Number.isFinite(value))
    return { ok: true, key: `n:${JSON.stringify(value)}` };
  if (typeof value === "boolean") return { ok: true, key: `b:${value}` };
  return { ok: false };
}

function countKey(counts: Map<string, number>, key: string): void {
  counts.set(key, (counts.get(key) ?? 0) + 1);
}

function pairByOrder(
  ctx: DiffContext,
  path: string,
  before: JsonValue[],
  after: JsonValue[],
  leftIndices: number[],
  rightIndices: number[],
  depth: number,
): void {
  const paired = Math.min(leftIndices.length, rightIndices.length);
  for (let index = 0; index < paired; index++) {
    const leftIndex = leftIndices[index];
    const rightIndex = rightIndices[index];
    diffValue(ctx, `${path}[${leftIndex}]`, before[leftIndex], after[rightIndex], depth + 1);
  }
  for (let index = paired; index < leftIndices.length; index++) {
    const leftIndex = leftIndices[index];
    pushChange(ctx, { path: `${path}[${leftIndex}]`, kind: "removed", before: before[leftIndex] });
  }
  for (let index = paired; index < rightIndices.length; index++) {
    const rightIndex = rightIndices[index];
    pushChange(ctx, { path: `${path}[${rightIndex}]`, kind: "added", after: after[rightIndex] });
  }
}

function detectReorderedPair(
  ctx: DiffContext,
  path: string,
  pairs: { left: number; right: number }[],
  label: string,
): void {
  if (pairs.length < 2) return;
  let previous = -1;
  let reordered = false;
  for (const pair of pairs) {
    if (pair.right < previous) {
      reordered = true;
      break;
    }
    previous = pair.right;
  }
  if (!reordered) return;
  ctx.stats.reorderedArrays += 1;
  warn(ctx, `Array ${path}: ${pairs.length} items matched ${label}, but their order differs.`);
}

function diffKeyedArray(
  ctx: DiffContext,
  path: string,
  before: JsonValue[],
  after: JsonValue[],
  depth: number,
): void {
  const keyPath = ctx.options.arrayKey.split(".").filter(Boolean);
  const rightByKey = new Map<string, number[]>();
  const rightKeyCounts = new Map<string, number>();
  const rightUnkeyed: number[] = [];
  let rightObjectsMissingKey = 0;

  for (let rightIndex = 0; rightIndex < after.length; rightIndex++) {
    const item = after[rightIndex];
    const keyed = itemKey(item, keyPath);
    if (!keyed.ok) {
      rightUnkeyed.push(rightIndex);
      if (isJsonObject(item)) rightObjectsMissingKey += 1;
      continue;
    }
    const queue = rightByKey.get(keyed.key);
    if (queue) queue.push(rightIndex);
    else rightByKey.set(keyed.key, [rightIndex]);
    countKey(rightKeyCounts, keyed.key);
  }

  const pairs: { left: number; right: number }[] = [];
  const leftUnkeyed: number[] = [];
  const unmatchedLeft: number[] = [];
  const leftKeyCounts = new Map<string, number>();
  let leftObjectsMissingKey = 0;

  for (let leftIndex = 0; leftIndex < before.length; leftIndex++) {
    const item = before[leftIndex];
    const keyed = itemKey(item, keyPath);
    if (!keyed.ok) {
      leftUnkeyed.push(leftIndex);
      if (isJsonObject(item)) leftObjectsMissingKey += 1;
      continue;
    }
    countKey(leftKeyCounts, keyed.key);
    const queue = rightByKey.get(keyed.key);
    if (queue && queue.length > 0) {
      const rightIndex = queue.shift() as number;
      pairs.push({ left: leftIndex, right: rightIndex });
    } else {
      unmatchedLeft.push(leftIndex);
    }
  }

  const duplicateLeft = [...leftKeyCounts.entries()].find(([, count]) => count > 1);
  const duplicateRight = [...rightKeyCounts.entries()].find(([, count]) => count > 1);
  if (duplicateLeft || duplicateRight) {
    const sample = (duplicateLeft ?? duplicateRight) as [string, number];
    warn(
      ctx,
      `Array ${path}: key "${ctx.options.arrayKey}" repeats at ${sample[0]}; repeated items were matched in order.`,
    );
  }
  if (leftObjectsMissingKey + rightObjectsMissingKey > 0) {
    warn(
      ctx,
      `Array ${path}: ${leftObjectsMissingKey + rightObjectsMissingKey} object item(s) have no scalar "${ctx.options.arrayKey}" key; unkeyed items were compared by position.`,
    );
  }

  const matchedRight = new Set(pairs.map((pair) => pair.right));
  const unmatchedRight: number[] = [];
  for (let rightIndex = 0; rightIndex < after.length; rightIndex++) {
    const item = after[rightIndex];
    const keyed = itemKey(item, keyPath);
    if (keyed.ok && !matchedRight.has(rightIndex)) unmatchedRight.push(rightIndex);
  }

  const keyedPairs = [...pairs];
  const unkeyedPaired = Math.min(leftUnkeyed.length, rightUnkeyed.length);
  for (let index = 0; index < unkeyedPaired; index++) {
    pairs.push({ left: leftUnkeyed[index], right: rightUnkeyed[index] });
  }

  detectReorderedPair(ctx, path, keyedPairs, `by "${ctx.options.arrayKey}"`);

  pairs.sort((a, b) => a.left - b.left);
  for (const pair of pairs) {
    if (ctx.stats.truncated) return;
    diffValue(ctx, `${path}[${pair.left}]`, before[pair.left], after[pair.right], depth + 1);
  }

  for (let index = unkeyedPaired; index < leftUnkeyed.length; index++) {
    const leftIndex = leftUnkeyed[index];
    pushChange(ctx, { path: `${path}[${leftIndex}]`, kind: "removed", before: before[leftIndex] });
  }
  for (let index = 0; index < unmatchedLeft.length; index++) {
    const leftIndex = unmatchedLeft[index];
    pushChange(ctx, { path: `${path}[${leftIndex}]`, kind: "removed", before: before[leftIndex] });
  }
  for (let index = unkeyedPaired; index < rightUnkeyed.length; index++) {
    const rightIndex = rightUnkeyed[index];
    pushChange(ctx, { path: `${path}[${rightIndex}]`, kind: "added", after: after[rightIndex] });
  }
  for (let index = 0; index < unmatchedRight.length; index++) {
    const rightIndex = unmatchedRight[index];
    pushChange(ctx, { path: `${path}[${rightIndex}]`, kind: "added", after: after[rightIndex] });
  }
}

function canonicalize(value: JsonValue, matcher: (key: string) => boolean): string {
  if (value === null) return "null";
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalize(item, matcher)).join(",")}]`;
  }
  if (typeof value === "object") {
    const keys = Object.keys(value)
      .filter((key) => !matcher(key))
      .sort();
    return `{${keys
      .map((key) => `${JSON.stringify(key)}:${canonicalize(value[key], matcher)}`)
      .join(",")}}`;
  }
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "null";
  if (typeof value === "string") return JSON.stringify(value);
  return value ? "true" : "false";
}

function diffUnorderedArray(
  ctx: DiffContext,
  path: string,
  before: JsonValue[],
  after: JsonValue[],
  depth: number,
): void {
  const rightByValue = new Map<string, number[]>();
  for (let rightIndex = 0; rightIndex < after.length; rightIndex++) {
    const canonical = canonicalize(after[rightIndex], ctx.keyMatcher);
    const queue = rightByValue.get(canonical);
    if (queue) queue.push(rightIndex);
    else rightByValue.set(canonical, [rightIndex]);
  }

  const exactPairs: { left: number; right: number }[] = [];
  const unmatchedLeft: number[] = [];
  for (let leftIndex = 0; leftIndex < before.length; leftIndex++) {
    const canonical = canonicalize(before[leftIndex], ctx.keyMatcher);
    const queue = rightByValue.get(canonical);
    if (queue && queue.length > 0) {
      exactPairs.push({ left: leftIndex, right: queue.shift() as number });
    } else {
      unmatchedLeft.push(leftIndex);
    }
  }

  detectReorderedPair(ctx, path, exactPairs, "by exact value");

  const matchedRight = new Set(exactPairs.map((pair) => pair.right));
  const unmatchedRight: number[] = [];
  for (let rightIndex = 0; rightIndex < after.length; rightIndex++) {
    if (!matchedRight.has(rightIndex)) unmatchedRight.push(rightIndex);
  }

  for (const pair of exactPairs) {
    if (ctx.stats.truncated) return;
    diffValue(ctx, `${path}[${pair.left}]`, before[pair.left], after[pair.right], depth + 1);
  }
  pairByOrder(ctx, path, before, after, unmatchedLeft, unmatchedRight, depth);
}

function diffArray(
  ctx: DiffContext,
  path: string,
  before: JsonValue[],
  after: JsonValue[],
  depth: number,
): void {
  if (ctx.options.arrayMode === "index") {
    diffByIndex(ctx, path, before, after, depth);
    return;
  }
  if (ctx.options.arrayMode === "unordered") {
    diffUnorderedArray(ctx, path, before, after, depth);
    return;
  }
  diffKeyedArray(ctx, path, before, after, depth);
}

export function diffJson(
  before: JsonValue,
  after: JsonValue,
  options: DiffOptions = {},
): DiffResult {
  const normalized = normalizeOptions(options);
  const ctx: DiffContext = {
    changes: [],
    warnings: [],
    warningSet: new Set<string>(),
    stats: emptyStats(),
    options: normalized,
    keyMatcher: buildKeyMatcher(normalized.ignoreKeys, normalized.caseInsensitiveKeys),
  };

  diffValue(ctx, "$", before, after);

  if (ctx.stats.truncated) {
    warn(
      ctx,
      `The change list stopped at ${normalized.maxChanges} entries. Narrow the payload or mask more keys to see the rest.`,
    );
  }

  return {
    equal: ctx.changes.length === 0,
    changes: ctx.changes,
    stats: { ...ctx.stats, total: ctx.changes.length },
    warnings: ctx.warnings,
    options: normalized,
  };
}

class JsonScanError extends Error {
  position: number;

  constructor(position: number) {
    super("Invalid JSON");
    this.position = position;
  }
}

/**
 * JSON.parse gives an exact position for most errors, but older messages only include the
 * offending token. This scanner walks the same grammar to recover an index without building a
 * second value or using a regex.
 */
function locateJsonError(source: string): number | null {
  let index = 0;
  const fail = (): never => {
    throw new JsonScanError(index);
  };
  const isDigit = (value: string | undefined) =>
    value !== undefined && value >= "0" && value <= "9";
  const skipWhitespace = () => {
    while (index < source.length) {
      const code = source.charCodeAt(index);
      if (code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0d) index += 1;
      else break;
    }
  };

  const parseString = () => {
    if (source[index] !== '"') fail();
    index += 1;
    while (index < source.length) {
      const code = source.charCodeAt(index);
      if (code === 0x22) {
        index += 1;
        return;
      }
      if (code < 0x20) fail();
      if (source[index] === "\\") {
        index += 1;
        if (index >= source.length) fail();
        const escapeChar = source[index];
        if (escapeChar === "u") {
          for (let offset = 1; offset <= 4; offset++) {
            const digit = source[index + offset];
            if (!digit || !/[0-9a-fA-F]/.test(digit)) fail();
          }
          index += 5;
        } else {
          if (!'"\\/bfnrt'.includes(escapeChar)) fail();
          index += 1;
        }
      } else {
        index += 1;
      }
    }
    fail();
  };

  const parseNumber = () => {
    if (source[index] === "-") index += 1;
    if (source[index] === "0") {
      index += 1;
    } else if (isDigit(source[index]) && source[index] !== "0") {
      while (isDigit(source[index])) index += 1;
    } else {
      fail();
    }
    if (source[index] === ".") {
      index += 1;
      if (!isDigit(source[index])) fail();
      while (isDigit(source[index])) index += 1;
    }
    if (source[index] === "e" || source[index] === "E") {
      index += 1;
      if (source[index] === "+" || source[index] === "-") index += 1;
      if (!isDigit(source[index])) fail();
      while (isDigit(source[index])) index += 1;
    }
  };

  const parseValue = (): void => {
    skipWhitespace();
    const current = source[index];
    if (current === '"') {
      parseString();
      return;
    }
    if (current === "{") {
      index += 1;
      skipWhitespace();
      if (source[index] === "}") {
        index += 1;
        return;
      }
      while (index < source.length) {
        skipWhitespace();
        if (source[index] !== '"') fail();
        parseString();
        skipWhitespace();
        if (source[index] !== ":") fail();
        index += 1;
        parseValue();
        skipWhitespace();
        if (source[index] === ",") {
          index += 1;
          continue;
        }
        if (source[index] === "}") {
          index += 1;
          return;
        }
        fail();
      }
      fail();
    }
    if (current === "[") {
      index += 1;
      skipWhitespace();
      if (source[index] === "]") {
        index += 1;
        return;
      }
      while (index < source.length) {
        parseValue();
        skipWhitespace();
        if (source[index] === ",") {
          index += 1;
          continue;
        }
        if (source[index] === "]") {
          index += 1;
          return;
        }
        fail();
      }
      fail();
    }
    if (source.startsWith("true", index)) {
      index += 4;
      return;
    }
    if (source.startsWith("false", index)) {
      index += 5;
      return;
    }
    if (source.startsWith("null", index)) {
      index += 4;
      return;
    }
    if (current === "-" || isDigit(current)) {
      parseNumber();
      return;
    }
    fail();
  };

  try {
    skipWhitespace();
    parseValue();
    skipWhitespace();
    if (index < source.length) return index;
    return null;
  } catch (error) {
    if (error instanceof JsonScanError) return error.position;
    return null;
  }
}

export function parseJsonDocument(text: string, label = "JSON"): ParseResult {
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  if (source.trim() === "") {
    return {
      ok: false,
      label,
      message: `${label} is empty.`,
      line: null,
      column: null,
      position: null,
    };
  }

  try {
    return { ok: true, value: JSON.parse(source) as JsonValue };
  } catch (error) {
    const raw = error instanceof Error ? error.message : String(error);
    const positionMatch = /position\s+(\d+)/i.exec(raw);
    const lineColumnMatch = /line\s+(\d+)\s+column\s+(\d+)/i.exec(raw);
    let position = positionMatch ? Number(positionMatch[1]) : null;
    let line = lineColumnMatch ? Number(lineColumnMatch[1]) : null;
    let column = lineColumnMatch ? Number(lineColumnMatch[2]) : null;

    if (position === null || line === null) {
      const fallback = locateJsonError(source);
      if (fallback !== null) {
        position = fallback;
        if (line === null) {
          const prefix = source.slice(0, fallback);
          const lastNewline = prefix.lastIndexOf("\n");
          line = prefix.split("\n").length;
          column = fallback - lastNewline;
        }
      }
    }

    const hasLineColumn = /line\s+\d+\s+column\s+\d+/i.test(raw);
    const location =
      line !== null && !hasLineColumn ? ` (line ${line}, column ${column ?? 1})` : "";
    return {
      ok: false,
      label,
      message: `${label}: ${raw}${location}`,
      line,
      column,
      position,
    };
  }
}

function preview(value: JsonValue, maxLength = 160): string {
  const serialized = JSON.stringify(value);
  if (serialized === undefined) return "undefined";
  return serialized.length > maxLength ? `${serialized.slice(0, maxLength)}...` : serialized;
}

export function buildTextReport(result: DiffResult): string {
  const lines: string[] = ["JSON API diff report", "==================="];
  const { stats, options } = result;

  if (result.equal) {
    lines.push("No differences found under the current ignore rules.");
  } else {
    lines.push(`${stats.total} difference${stats.total === 1 ? "" : "s"} found after masking.`);
  }
  lines.push("");
  lines.push(
    `Added ${stats.added} | Removed ${stats.removed} | Changed ${stats.changed} | Type ${stats.typeChanged}`,
  );
  lines.push(`Ignored key occurrences: ${stats.ignored}`);
  lines.push(
    `Array mode: ${options.arrayMode}${options.arrayMode === "key" ? ` (key: ${options.arrayKey})` : ""}`,
  );
  if (stats.reorderedArrays > 0) {
    lines.push(`Reordered arrays: ${stats.reorderedArrays}`);
  }
  lines.push(
    `Ignore patterns: ${options.ignoreKeys.length > 0 ? options.ignoreKeys.join(", ") : "(none)"}`,
  );

  if (result.changes.length > 0) {
    lines.push("", "Changes");
    for (const change of result.changes) {
      const marker =
        change.kind === "added"
          ? "+"
          : change.kind === "removed"
            ? "-"
            : change.kind === "type"
              ? "!"
              : "~";
      lines.push(`${marker} ${change.path}`);
      if (change.before !== undefined) {
        const typeLabel = change.kind === "type" ? ` (${change.beforeType})` : "";
        lines.push(`    before: ${preview(change.before)}${typeLabel}`);
      }
      if (change.after !== undefined) {
        const typeLabel = change.kind === "type" ? ` (${change.afterType})` : "";
        lines.push(`    after:  ${preview(change.after)}${typeLabel}`);
      }
    }
  }

  if (result.warnings.length > 0) {
    lines.push("", "Notes");
    for (const warning of result.warnings) lines.push(`- ${warning}`);
  }

  lines.push(
    "",
    "Legend: + added in B, - removed from B, ~ value changed, ! type changed.",
    "Ignored keys are skipped on both sides. Send this report to a teammate only if the payload is safe to share.",
  );

  return lines.join("\n");
}

export function buildJsonReport(result: DiffResult): string {
  return JSON.stringify(result, null, 2);
}

function csvCell(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

export function buildCsvReport(result: DiffResult): string {
  const rows: string[][] = [["path", "change", "before", "after", "before_type", "after_type"]];
  for (const change of result.changes) {
    rows.push([
      change.path,
      change.kind === "type" ? "type-changed" : change.kind,
      change.before === undefined ? "" : JSON.stringify(change.before),
      change.after === undefined ? "" : JSON.stringify(change.after),
      change.beforeType ?? "",
      change.afterType ?? "",
    ]);
  }
  return rows.map((row) => row.map(csvCell).join(",")).join("\n");
}
