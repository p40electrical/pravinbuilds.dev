export const MAX_ZOD_DEPTH = 32;

export type ZodVersion = "v3" | "v4";
export type ObjectStrictness = "strip" | "strict" | "passthrough";

export interface JsonToZodOptions {
  schemaName: string;
  zodVersion: ZodVersion;
  strictness: ObjectStrictness;
  detectFormats: boolean;
  detectIntegers: boolean;
  detectEnums: boolean;
  coercePrimitives: boolean;
  hoistSubSchemas: boolean;
  sortKeys: boolean;
  includeImports: boolean;
  includeTypeExport: boolean;
}

export const DEFAULT_OPTIONS: JsonToZodOptions = {
  schemaName: "OrderResponseSchema",
  zodVersion: "v3",
  strictness: "strict",
  detectFormats: true,
  detectIntegers: true,
  detectEnums: true,
  coercePrimitives: false,
  hoistSubSchemas: false,
  sortKeys: false,
  includeImports: true,
  includeTypeExport: true,
};

export interface ZodGenerationStats {
  sampleCount: number;
  propertyCount: number;
  optionalCount: number;
  nullableCount: number;
  formatCount: number;
  hoistedCount: number;
  lineCount: number;
}

export type JsonToZodResult =
  | {
      ok: true;
      code: string;
      stats: ZodGenerationStats;
    }
  | {
      ok: false;
      error: string;
      line?: number;
      column?: number;
    };

export const SAMPLE_INPUT = [
  JSON.stringify(
    {
      id: "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d",
      orderNumber: 1042,
      status: "paid",
      totalCents: 4990,
      taxRate: 0.0825,
      createdAt: "2026-12-09T10:15:30Z",
      customer: {
        email: "ada@example.com",
        name: "Ada Lovelace",
        verified: true,
        profileUrl: "https://example.com/users/ada",
      },
      notes: null,
      items: [
        { sku: "BOOK-01", qty: 1, unitPriceCents: 4990 },
        { sku: "GIFT-WRAP", qty: 2, unitPriceCents: 0 },
      ],
    },
    null,
    2,
  ),
  JSON.stringify({
    id: "1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed",
    orderNumber: 1043,
    status: "pending",
    totalCents: 1200,
    taxRate: 0.0825,
    createdAt: "2026-12-09T11:02:14+05:30",
    customer: {
      email: "grace@example.com",
      name: "Grace Hopper",
      verified: false,
      profileUrl: "https://example.com/users/grace",
    },
    notes: "Leave at front desk",
    items: [{ sku: "NOTE-02", qty: 3, unitPriceCents: 400 }],
  }),
  JSON.stringify({
    id: "6ec0bd7f-11c0-43da-975e-2a8ad9ebae0b",
    orderNumber: 1044,
    status: "paid",
    totalCents: 850,
    taxRate: 0.0825,
    createdAt: "2026-12-09T11:45:00Z",
    customer: {
      email: "alan@example.com",
      name: "Alan Turing",
      verified: true,
      profileUrl: "https://example.com/users/alan",
    },
    items: [],
  }),
].join("\n\n");

type ValueKind = "object" | "array" | "string" | "number" | "boolean" | "null";

const KIND_ORDER: ValueKind[] = ["object", "array", "string", "number", "boolean", "null"];

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,63}$/;
const URL_RE = /^https?:\/\/[^\s/$.?#][^\s]{0,2048}$/;
const DATETIME_RE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const IPV4_RE = /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;
const ENUM_VALUE_RE = /^[A-Za-z0-9][A-Za-z0-9 _.:-]{0,48}$/;
const VALID_IDENTIFIER_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

type StringFormat = "uuid" | "email" | "url" | "datetime" | "datetime-offset" | "date" | "ipv4";

type ZodAstNode =
  | { kind: "string"; format?: StringFormat }
  | { kind: "enum"; values: string[] }
  | { kind: "number"; isInt: boolean; coerce: boolean }
  | { kind: "boolean"; coerce: boolean }
  | { kind: "null" }
  | { kind: "unknown" }
  | { kind: "array"; element: ZodAstNode }
  | { kind: "union"; options: ZodAstNode[] }
  | {
      kind: "object";
      hintName: string;
      fields: Array<{
        key: string;
        node: ZodAstNode;
        optional: boolean;
        nullable: boolean;
      }>;
    };

function hasOwn(target: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(target, key);
}

function positionToLineCol(input: string, pos: number): { line: number; column: number } {
  const clamped = Math.max(0, Math.min(pos, input.length));
  let line = 1;
  let lastNewline = -1;
  for (let i = 0; i < clamped; i++) {
    if (input.charCodeAt(i) === 0x0a) {
      line++;
      lastNewline = i;
    }
  }
  return { line, column: clamped - lastNewline };
}

function isWhitespace(ch: number): boolean {
  return ch === 0x20 || ch === 0x09 || ch === 0x0a || ch === 0x0d;
}

function isHexDigit(ch: number): boolean {
  return (ch >= 0x30 && ch <= 0x39) || (ch >= 0x41 && ch <= 0x46) || (ch >= 0x61 && ch <= 0x66);
}

interface ScanError {
  ok: false;
  error: string;
  pos: number;
}

type ScanSuccess = { ok: true; next: number };
type ScanOutcome = ScanSuccess | ScanError;

function scanString(input: string, start: number): ScanOutcome {
  let pos = start + 1;
  while (pos < input.length) {
    const ch = input.charCodeAt(pos);
    if (ch === 0x22) return { ok: true, next: pos + 1 };
    if (ch < 0x20) {
      return { ok: false, error: "Unescaped control character in JSON string.", pos };
    }
    if (ch === 0x5c) {
      pos++;
      if (pos >= input.length) {
        return { ok: false, error: "Unterminated escape sequence in JSON string.", pos };
      }
      const esc = input.charCodeAt(pos);
      if (
        esc === 0x22 ||
        esc === 0x5c ||
        esc === 0x2f ||
        esc === 0x62 ||
        esc === 0x66 ||
        esc === 0x6e ||
        esc === 0x72 ||
        esc === 0x74
      ) {
        pos++;
      } else if (esc === 0x75) {
        if (pos + 4 >= input.length) {
          return { ok: false, error: "Incomplete Unicode escape sequence.", pos };
        }
        for (let i = 1; i <= 4; i++) {
          if (!isHexDigit(input.charCodeAt(pos + i))) {
            return { ok: false, error: "Invalid hex digit in Unicode escape.", pos: pos + i };
          }
        }
        pos += 5;
      } else {
        return { ok: false, error: `Invalid escape "\\${input[pos]}".`, pos };
      }
    } else {
      pos++;
    }
  }
  return { ok: false, error: "Unterminated JSON string.", pos: input.length };
}

function scanNumber(input: string, start: number): ScanOutcome {
  let pos = start;
  if (input.charCodeAt(pos) === 0x2d) pos++;
  if (pos >= input.length) {
    return { ok: false, error: "Expected digit after minus sign.", pos };
  }

  const first = input.charCodeAt(pos);
  if (first === 0x30) {
    pos++;
  } else if (first >= 0x31 && first <= 0x39) {
    pos++;
    while (pos < input.length && input.charCodeAt(pos) >= 0x30 && input.charCodeAt(pos) <= 0x39) {
      pos++;
    }
  } else {
    return { ok: false, error: "Invalid number syntax.", pos };
  }

  if (pos < input.length && input.charCodeAt(pos) === 0x2e) {
    pos++;
    if (pos >= input.length || input.charCodeAt(pos) < 0x30 || input.charCodeAt(pos) > 0x39) {
      return { ok: false, error: "Expected digit after decimal point.", pos };
    }
    while (pos < input.length && input.charCodeAt(pos) >= 0x30 && input.charCodeAt(pos) <= 0x39) {
      pos++;
    }
  }

  if (pos < input.length && (input.charCodeAt(pos) === 0x65 || input.charCodeAt(pos) === 0x45)) {
    pos++;
    if (pos < input.length && (input.charCodeAt(pos) === 0x2b || input.charCodeAt(pos) === 0x2d)) {
      pos++;
    }
    if (pos >= input.length || input.charCodeAt(pos) < 0x30 || input.charCodeAt(pos) > 0x39) {
      return { ok: false, error: "Expected exponent digit.", pos };
    }
    while (pos < input.length && input.charCodeAt(pos) >= 0x30 && input.charCodeAt(pos) <= 0x39) {
      pos++;
    }
  }

  return { ok: true, next: pos };
}

function skipWs(input: string, start: number): number {
  let pos = start;
  while (pos < input.length && isWhitespace(input.charCodeAt(pos))) pos++;
  return pos;
}

function scanValue(input: string, start: number, depth = 0): ScanOutcome {
  if (depth > 512) {
    return { ok: false, error: "JSON nesting exceeds maximum parser depth (512).", pos: start };
  }

  const pos = skipWs(input, start);
  if (pos >= input.length) {
    return { ok: false, error: "Unexpected end of JSON input.", pos };
  }

  const ch = input.charCodeAt(pos);
  if (ch === 0x22) return scanString(input, pos);
  if (ch === 0x2d || (ch >= 0x30 && ch <= 0x39)) return scanNumber(input, pos);

  if (input.startsWith("true", pos)) return { ok: true, next: pos + 4 };
  if (input.startsWith("false", pos)) return { ok: true, next: pos + 5 };
  if (input.startsWith("null", pos)) return { ok: true, next: pos + 4 };

  if (ch === 0x5b) {
    let cur = skipWs(input, pos + 1);
    if (cur < input.length && input.charCodeAt(cur) === 0x5d) {
      return { ok: true, next: cur + 1 };
    }
    while (true) {
      const elem = scanValue(input, cur, depth + 1);
      if (!elem.ok) return elem;
      cur = skipWs(input, elem.next);
      if (cur >= input.length) {
        return { ok: false, error: "Unterminated JSON array.", pos: cur };
      }
      const sep = input.charCodeAt(cur);
      if (sep === 0x5d) return { ok: true, next: cur + 1 };
      if (sep !== 0x2c) {
        return {
          ok: false,
          error: `Expected "," or "]" in array, found "${input[cur]}".`,
          pos: cur,
        };
      }
      cur = skipWs(input, cur + 1);
      if (cur < input.length && input.charCodeAt(cur) === 0x5d) {
        return { ok: false, error: "Trailing comma in JSON array.", pos: cur };
      }
    }
  }

  if (ch === 0x7b) {
    let cur = skipWs(input, pos + 1);
    if (cur < input.length && input.charCodeAt(cur) === 0x7d) {
      return { ok: true, next: cur + 1 };
    }
    while (true) {
      if (cur >= input.length || input.charCodeAt(cur) !== 0x22) {
        return { ok: false, error: "Expected double-quoted property key in object.", pos: cur };
      }
      const keyRes = scanString(input, cur);
      if (!keyRes.ok) return keyRes;

      cur = skipWs(input, keyRes.next);
      if (cur >= input.length || input.charCodeAt(cur) !== 0x3a) {
        return { ok: false, error: 'Expected ":" after object property key.', pos: cur };
      }

      const valRes = scanValue(input, cur + 1, depth + 1);
      if (!valRes.ok) return valRes;

      cur = skipWs(input, valRes.next);
      if (cur >= input.length) {
        return { ok: false, error: "Unterminated JSON object.", pos: cur };
      }
      const sep = input.charCodeAt(cur);
      if (sep === 0x7d) return { ok: true, next: cur + 1 };
      if (sep !== 0x2c) {
        return {
          ok: false,
          error: `Expected "," or "}" in object, found "${input[cur]}".`,
          pos: cur,
        };
      }
      cur = skipWs(input, cur + 1);
      if (cur < input.length && input.charCodeAt(cur) === 0x7d) {
        return { ok: false, error: "Trailing comma in JSON object.", pos: cur };
      }
    }
  }

  return { ok: false, error: `Unexpected token "${input[pos]}".`, pos };
}

export type ParseSamplesResult =
  | { ok: true; samples: unknown[] }
  | { ok: false; error: string; line: number; column: number };

/**
 * Parses either a single JSON document or multiple concatenated / NDJSON payloads,
 * reporting exact Line and Column on malformed syntax.
 */
export function parseJsonSamples(rawInput: string): ParseSamplesResult {
  const input = rawInput.startsWith("\uFEFF") ? rawInput.slice(1) : rawInput;
  let pos = skipWs(input, 0);
  if (pos >= input.length) {
    return {
      ok: false,
      error: "Input is empty. Paste a JSON payload or click Load Example.",
      line: 1,
      column: 1,
    };
  }

  const samples: unknown[] = [];
  while (pos < input.length) {
    const start = pos;
    const scanned = scanValue(input, start, 0);
    if (!scanned.ok) {
      const loc = positionToLineCol(input, scanned.pos);
      return {
        ok: false,
        error: `Line ${loc.line}, Col ${loc.column}: ${scanned.error}`,
        line: loc.line,
        column: loc.column,
      };
    }

    const slice = input.slice(start, scanned.next);
    try {
      samples.push(JSON.parse(slice));
    } catch (err) {
      const loc = positionToLineCol(input, start);
      const message = err instanceof Error ? err.message : "Invalid JSON value.";
      return {
        ok: false,
        error: `Line ${loc.line}, Col ${loc.column}: ${message}`,
        line: loc.line,
        column: loc.column,
      };
    }

    pos = skipWs(input, scanned.next);
  }

  return { ok: true, samples };
}

function kindOf(value: unknown): ValueKind {
  if (value === null || value === undefined) return "null";
  if (Array.isArray(value)) return "array";
  switch (typeof value) {
    case "boolean":
      return "boolean";
    case "number":
      return "number";
    case "string":
      return "string";
    case "object":
      return "object";
    default:
      return "null";
  }
}

function detectStringFormat(values: string[]): StringFormat | undefined {
  if (values.length === 0 || values.some((v) => v.length === 0)) return undefined;
  if (values.every((v) => UUID_RE.test(v))) return "uuid";
  if (values.every((v) => EMAIL_RE.test(v))) return "email";
  if (values.every((v) => URL_RE.test(v))) return "url";
  if (values.every((v) => DATETIME_RE.test(v))) {
    const needsOffset = values.some((v) => !v.endsWith("Z"));
    return needsOffset ? "datetime-offset" : "datetime";
  }
  if (values.every((v) => DATE_RE.test(v))) return "date";
  if (values.every((v) => IPV4_RE.test(v))) return "ipv4";
  return undefined;
}

function detectEnum(values: string[]): string[] | undefined {
  if (values.length < 3) return undefined;
  const distinct = [...new Set(values)];
  if (distinct.length < 2 || distinct.length > 8) return undefined;
  if (distinct.length >= values.length) return undefined;
  if (!distinct.every((v) => ENUM_VALUE_RE.test(v))) return undefined;
  return distinct;
}

function toPascalIdentifier(raw: string, fallback = "Item"): string {
  const words = raw
    .replace(/[^A-Za-z0-9_$]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return fallback;
  const joined = words.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join("");
  if (!/^[A-Za-z_$]/.test(joined)) return `${fallback}${joined}`;
  return joined;
}

function normalizeRootNames(rawName: string): { schemaVar: string; typeName: string } {
  const trimmed = rawName.trim();
  const base = toPascalIdentifier(trimmed, "Payload");
  if (base.endsWith("Schema") && base.length > "Schema".length) {
    return { schemaVar: base, typeName: base.slice(0, -"Schema".length) };
  }
  return { schemaVar: `${base}Schema`, typeName: base };
}

function inferAst(
  samples: unknown[],
  hintName: string,
  options: JsonToZodOptions,
  depth = 0,
): ZodAstNode {
  if (samples.length === 0 || depth >= MAX_ZOD_DEPTH) {
    return { kind: "unknown" };
  }

  const buckets = new Map<ValueKind, unknown[]>();
  for (const sample of samples) {
    const kind = kindOf(sample);
    const list = buckets.get(kind);
    if (list) list.push(sample);
    else buckets.set(kind, [sample]);
  }

  const present = KIND_ORDER.filter((k) => buckets.has(k));
  if (present.length === 0) return { kind: "unknown" };

  if (present.length === 1) {
    return inferSingleKind(present[0], buckets.get(present[0]) ?? [], hintName, options, depth);
  }

  return {
    kind: "union",
    options: present.map((k) => inferSingleKind(k, buckets.get(k) ?? [], hintName, options, depth)),
  };
}

function inferSingleKind(
  kind: ValueKind,
  values: unknown[],
  hintName: string,
  options: JsonToZodOptions,
  depth: number,
): ZodAstNode {
  switch (kind) {
    case "null":
      return { kind: "null" };
    case "boolean":
      return { kind: "boolean", coerce: options.coercePrimitives };
    case "number": {
      const nums = values.filter((v): v is number => typeof v === "number");
      const isInt = options.detectIntegers && nums.length > 0 && nums.every(Number.isInteger);
      return { kind: "number", isInt, coerce: options.coercePrimitives };
    }
    case "string": {
      const strs = values.filter((v): v is string => typeof v === "string");
      if (options.detectEnums) {
        const enumValues = detectEnum(strs);
        if (enumValues) return { kind: "enum", values: enumValues };
      }
      const format = options.detectFormats ? detectStringFormat(strs) : undefined;
      return { kind: "string", format };
    }
    case "array": {
      const elements = values.flatMap((v) => (Array.isArray(v) ? v : []));
      return {
        kind: "array",
        element: inferAst(elements, `${hintName}Item`, options, depth + 1),
      };
    }
    case "object": {
      const objects = values.filter(
        (v): v is Record<string, unknown> =>
          v !== null && typeof v === "object" && !Array.isArray(v),
      );
      const keys: string[] = [];
      const seen = new Set<string>();
      for (const obj of objects) {
        for (const key of Object.keys(obj)) {
          if (!seen.has(key)) {
            seen.add(key);
            keys.push(key);
          }
        }
      }
      if (options.sortKeys) keys.sort((a, b) => a.localeCompare(b));

      const fields = keys.map((key) => {
        const presentValues: unknown[] = [];
        let missingCount = 0;
        for (const obj of objects) {
          if (hasOwn(obj, key)) presentValues.push(obj[key]);
          else missingCount++;
        }

        const nonNullValues = presentValues.filter((v) => v !== null && v !== undefined);
        const hasNull = presentValues.some((v) => v === null);
        const optional = missingCount > 0;

        // If every observed value is null, keep explicit z.null() rather than z.unknown().nullable().
        const node =
          nonNullValues.length > 0
            ? inferAst(nonNullValues, toPascalIdentifier(key, "Nested"), options, depth + 1)
            : ({ kind: "null" } as const);

        const nullable = nonNullValues.length > 0 && hasNull;

        return { key, node, optional, nullable };
      });

      return { kind: "object", hintName, fields };
    }
  }
}

interface EmitContext {
  options: JsonToZodOptions;
  declarations: string[];
  usedNames: Set<string>;
  stats: {
    propertyCount: number;
    optionalCount: number;
    nullableCount: number;
    formatCount: number;
    hoistedCount: number;
  };
}

function allocateSchemaName(hint: string, usedNames: Set<string>): string {
  const base = toPascalIdentifier(hint, "Sub");
  const candidateBase = base.endsWith("Schema") ? base : `${base}Schema`;
  if (!usedNames.has(candidateBase)) {
    usedNames.add(candidateBase);
    return candidateBase;
  }
  let idx = 2;
  while (usedNames.has(`${candidateBase}${idx}`)) idx++;
  const finalName = `${candidateBase}${idx}`;
  usedNames.add(finalName);
  return finalName;
}

function formatKey(key: string): string {
  return VALID_IDENTIFIER_RE.test(key) ? key : JSON.stringify(key);
}

function wrapNullability(expr: string, optional: boolean, nullable: boolean): string {
  if (optional && nullable) return `${expr}.nullish()`;
  if (nullable) return `${expr}.nullable()`;
  if (optional) return `${expr}.optional()`;
  return expr;
}

function emitObjectExpression(
  node: Extract<ZodAstNode, { kind: "object" }>,
  indentLevel: number,
  ctx: EmitContext,
): string {
  const { zodVersion, strictness } = ctx.options;
  const openFn =
    zodVersion === "v4" && strictness === "strict"
      ? "z.strictObject"
      : zodVersion === "v4" && strictness === "passthrough"
        ? "z.looseObject"
        : "z.object";

  const suffix =
    zodVersion === "v3" && strictness === "strict"
      ? ".strict()"
      : zodVersion === "v3" && strictness === "passthrough"
        ? ".passthrough()"
        : "";

  if (node.fields.length === 0) {
    return `${openFn}({})${suffix}`;
  }

  const indent = "  ".repeat(indentLevel);
  const childIndent = "  ".repeat(indentLevel + 1);
  const lines: string[] = [`${openFn}({`];

  for (const field of node.fields) {
    ctx.stats.propertyCount++;
    if (field.optional) ctx.stats.optionalCount++;
    if (field.nullable) ctx.stats.nullableCount++;

    const valueExpr = emitNode(field.node, indentLevel + 1, ctx, false);
    const wrapped = wrapNullability(valueExpr, field.optional, field.nullable);
    lines.push(`${childIndent}${formatKey(field.key)}: ${wrapped},`);
  }

  lines.push(`${indent}})${suffix}`);
  return lines.join("\n");
}

function emitNode(
  node: ZodAstNode,
  indentLevel: number,
  ctx: EmitContext,
  isRoot: boolean,
): string {
  const { zodVersion, hoistSubSchemas } = ctx.options;

  switch (node.kind) {
    case "unknown":
      return "z.unknown()";
    case "null":
      return "z.null()";
    case "boolean":
      return node.coerce ? "z.coerce.boolean()" : "z.boolean()";
    case "number": {
      const base = node.coerce ? "z.coerce.number()" : "z.number()";
      if (!node.isInt) return base;
      if (zodVersion === "v4" && !node.coerce) return "z.int()";
      return `${base}.int()`;
    }
    case "enum":
      return `z.enum([${node.values.map((v) => JSON.stringify(v)).join(", ")}])`;
    case "string": {
      if (!node.format) return "z.string()";
      ctx.stats.formatCount++;
      const formatMap: Record<ZodVersion, Record<StringFormat, string>> = {
        v4: {
          uuid: "z.uuid()",
          email: "z.email()",
          url: "z.url()",
          datetime: "z.iso.datetime()",
          "datetime-offset": "z.iso.datetime({ offset: true })",
          date: "z.iso.date()",
          ipv4: "z.ipv4()",
        },
        v3: {
          uuid: "z.string().uuid()",
          email: "z.string().email()",
          url: "z.string().url()",
          datetime: "z.string().datetime()",
          "datetime-offset": "z.string().datetime({ offset: true })",
          date: "z.string().date()",
          ipv4: 'z.string().ip({ version: "v4" })',
        },
      };
      return formatMap[zodVersion][node.format];
    }
    case "array": {
      const inner = emitNode(node.element, indentLevel, ctx, false);
      return `z.array(${inner})`;
    }
    case "union": {
      const parts = node.options.map((opt) => emitNode(opt, indentLevel, ctx, false));
      if (parts.length === 1) return parts[0];
      return `z.union([${parts.join(", ")}])`;
    }
    case "object": {
      if (hoistSubSchemas && !isRoot && node.fields.length > 0) {
        const expr = emitObjectExpression(node, 0, ctx);
        const schemaVar = allocateSchemaName(node.hintName, ctx.usedNames);
        ctx.declarations.push(`export const ${schemaVar} = ${expr};`);
        ctx.stats.hoistedCount++;
        return schemaVar;
      }
      return emitObjectExpression(node, indentLevel, ctx);
    }
  }
}

export function generateZodSchema(
  rawInput: string,
  partialOptions: Partial<JsonToZodOptions> = {},
): JsonToZodResult {
  const options: JsonToZodOptions = { ...DEFAULT_OPTIONS, ...partialOptions };
  const parsed = parseJsonSamples(rawInput);
  if (!parsed.ok) return parsed;

  const { schemaVar, typeName } = normalizeRootNames(options.schemaName);
  const rootAst = inferAst(parsed.samples, typeName, options, 0);

  const ctx: EmitContext = {
    options,
    declarations: [],
    usedNames: new Set([schemaVar]),
    stats: {
      propertyCount: 0,
      optionalCount: 0,
      nullableCount: 0,
      formatCount: 0,
      hoistedCount: 0,
    },
  };

  const rootExpr = emitNode(rootAst, 0, ctx, true);

  const sections: string[] = [];
  if (options.includeImports) {
    sections.push('import { z } from "zod";');
  }
  if (ctx.declarations.length > 0) {
    sections.push(ctx.declarations.join("\n\n"));
  }
  sections.push(`export const ${schemaVar} = ${rootExpr};`);
  if (options.includeTypeExport) {
    sections.push(`export type ${typeName} = z.infer<typeof ${schemaVar}>;`);
  }

  const code = `${sections.join("\n\n")}\n`;
  const lineCount = code.trimEnd().split("\n").length;

  return {
    ok: true,
    code,
    stats: {
      sampleCount: parsed.samples.length,
      propertyCount: ctx.stats.propertyCount,
      optionalCount: ctx.stats.optionalCount,
      nullableCount: ctx.stats.nullableCount,
      formatCount: ctx.stats.formatCount,
      hoistedCount: ctx.stats.hoistedCount,
      lineCount,
    },
  };
}
