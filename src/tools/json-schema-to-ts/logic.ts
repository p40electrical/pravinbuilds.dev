export const MAX_SCHEMA_DEPTH = 40;

export type DeclarationStyle = "interface" | "type";
export type AllOfMode = "merge" | "intersection";
export type UnknownType = "unknown" | "any";
export type AdditionalPropertiesMode = "schema-only" | "always-unknown" | "ignore";
export type ReadonlyMode = "schema" | "all" | "none";

export interface JsonSchemaToTsOptions {
  rootName: string;
  declarationStyle: DeclarationStyle;
  allOfMode: AllOfMode;
  unknownType: UnknownType;
  additionalPropertiesMode: AdditionalPropertiesMode;
  readonlyMode: ReadonlyMode;
  includeJsDoc: boolean;
  exportDeclarations: boolean;
  sortKeys: boolean;
  useArrayGeneric: boolean;
}

export const DEFAULT_OPTIONS: JsonSchemaToTsOptions = {
  rootName: "",
  declarationStyle: "interface",
  allOfMode: "merge",
  unknownType: "unknown",
  additionalPropertiesMode: "schema-only",
  readonlyMode: "schema",
  includeJsDoc: true,
  exportDeclarations: true,
  sortKeys: false,
  useArrayGeneric: false,
};

export interface SchemaConversionStats {
  declarationCount: number;
  propertyCount: number;
  refCount: number;
  unionCount: number;
  tupleCount: number;
  warningCount: number;
  warnings: string[];
  lineCount: number;
}

export type JsonSchemaToTsResult =
  | {
      ok: true;
      code: string;
      stats: SchemaConversionStats;
    }
  | {
      ok: false;
      error: string;
      line?: number;
      column?: number;
    };

export const SAMPLE_INPUT = JSON.stringify(
  {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    $id: "https://api.example.com/schemas/checkout-event.json",
    title: "CheckoutEvent",
    description: "Webhook event emitted when a customer completes or updates a checkout session.",
    type: "object",
    required: ["id", "eventType", "amount", "paymentMethod", "lineItems", "coordinates"],
    additionalProperties: false,
    properties: {
      id: {
        type: "string",
        format: "uuid",
        readOnly: true,
        description: "Immutable checkout event identifier.",
      },
      "x-request-id": {
        type: "string",
        description: "Optional correlation header propagated from edge gateway.",
      },
      eventType: {
        type: "string",
        enum: ["checkout.created", "checkout.completed", "checkout.expired"],
      },
      amount: {
        $ref: "#/$defs/Money",
      },
      customer: {
        allOf: [
          { $ref: "#/$defs/CustomerSummary" },
          {
            type: "object",
            properties: {
              locale: {
                type: ["string", "null"],
                default: "en-US",
              },
            },
          },
        ],
      },
      paymentMethod: {
        oneOf: [{ $ref: "#/$defs/CardPayment" }, { $ref: "#/$defs/BankTransferPayment" }],
      },
      lineItems: {
        type: "array",
        minItems: 1,
        items: { $ref: "#/$defs/LineItem" },
      },
      coordinates: {
        description: "Geo tuple [latitude, longitude] plus optional accuracy tag.",
        prefixItems: [{ type: "number" }, { type: "number" }],
        items: { type: "string" },
      },
      metadata: {
        type: "object",
        additionalProperties: { type: "string" },
      },
    },
    $defs: {
      Money: {
        type: "object",
        required: ["currency", "cents"],
        additionalProperties: false,
        properties: {
          currency: { type: "string", minLength: 3, maxLength: 3 },
          cents: { type: "integer", minimum: 0 },
        },
      },
      CustomerSummary: {
        type: "object",
        required: ["customerId", "email"],
        properties: {
          customerId: { type: "string" },
          email: { type: "string", format: "email" },
        },
      },
      CardPayment: {
        type: "object",
        required: ["kind", "brand", "last4"],
        additionalProperties: false,
        properties: {
          kind: { const: "card" },
          brand: { type: "string", enum: ["visa", "mastercard", "amex"] },
          last4: { type: "string", pattern: "^[0-9]{4}$" },
        },
      },
      BankTransferPayment: {
        type: "object",
        required: ["kind", "ibanSuffix"],
        additionalProperties: false,
        properties: {
          kind: { const: "bank_transfer" },
          ibanSuffix: { type: "string" },
          referenceNote: { type: ["string", "null"] },
        },
      },
      LineItem: {
        type: "object",
        required: ["sku", "quantity"],
        properties: {
          sku: { type: "string" },
          quantity: { type: "integer", minimum: 1 },
          subItems: {
            type: "array",
            items: { $ref: "#/$defs/LineItem" },
          },
        },
      },
    },
  },
  null,
  2,
);

const VALID_IDENTIFIER_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const TS_RESERVED_WORDS = new Set([
  "break",
  "case",
  "catch",
  "class",
  "const",
  "continue",
  "debugger",
  "default",
  "delete",
  "do",
  "else",
  "enum",
  "export",
  "extends",
  "false",
  "finally",
  "for",
  "function",
  "if",
  "import",
  "in",
  "instanceof",
  "new",
  "null",
  "return",
  "super",
  "switch",
  "this",
  "throw",
  "true",
  "try",
  "typeof",
  "var",
  "void",
  "while",
  "with",
  "implements",
  "interface",
  "let",
  "package",
  "private",
  "protected",
  "public",
  "static",
  "yield",
  "any",
  "boolean",
  "never",
  "number",
  "object",
  "string",
  "symbol",
  "undefined",
  "unknown",
]);

function hasOwn(target: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(target, key);
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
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
      return { ok: false, error: "Expected digit in exponent.", pos };
    }
    while (pos < input.length && input.charCodeAt(pos) >= 0x30 && input.charCodeAt(pos) <= 0x39) {
      pos++;
    }
  }

  return { ok: true, next: pos };
}

function skipWs(input: string, pos: number): number {
  let idx = pos;
  while (idx < input.length && isWhitespace(input.charCodeAt(idx))) idx++;
  return idx;
}

function scanValue(input: string, start: number, depth = 0): ScanOutcome {
  if (depth > 512) {
    return { ok: false, error: "JSON nesting depth exceeds 512 levels.", pos: start };
  }
  const pos = skipWs(input, start);
  if (pos >= input.length) {
    return { ok: false, error: "Unexpected end of JSON input.", pos };
  }

  const ch = input.charCodeAt(pos);
  if (ch === 0x22) return scanString(input, pos);
  if (ch === 0x2d || (ch >= 0x30 && ch <= 0x39)) return scanNumber(input, pos);

  if (ch === 0x7b) {
    let cur = skipWs(input, pos + 1);
    if (cur < input.length && input.charCodeAt(cur) === 0x7d) {
      return { ok: true, next: cur + 1 };
    }
    while (true) {
      if (cur >= input.length)
        return { ok: false, error: 'Expected "}" or property key.', pos: cur };
      if (input.charCodeAt(cur) !== 0x22) {
        return {
          ok: false,
          error:
            input.charCodeAt(cur) === 0x7d
              ? "Trailing comma before '}' is not valid JSON."
              : "Expected double-quoted property key.",
          pos: cur,
        };
      }
      const keyRes = scanString(input, cur);
      if (!keyRes.ok) return keyRes;
      cur = skipWs(input, keyRes.next);
      if (cur >= input.length || input.charCodeAt(cur) !== 0x3a) {
        return { ok: false, error: 'Expected ":" after property name.', pos: cur };
      }
      const valRes = scanValue(input, cur + 1, depth + 1);
      if (!valRes.ok) return valRes;
      cur = skipWs(input, valRes.next);
      if (cur >= input.length)
        return { ok: false, error: 'Unterminated object, expected "}".', pos: cur };
      const sep = input.charCodeAt(cur);
      if (sep === 0x7d) return { ok: true, next: cur + 1 };
      if (sep === 0x2c) {
        cur = skipWs(input, cur + 1);
        continue;
      }
      return { ok: false, error: 'Expected "," or "}" after object property.', pos: cur };
    }
  }

  if (ch === 0x5b) {
    let cur = skipWs(input, pos + 1);
    if (cur < input.length && input.charCodeAt(cur) === 0x5d) {
      return { ok: true, next: cur + 1 };
    }
    while (true) {
      if (cur >= input.length)
        return { ok: false, error: 'Expected "]" or array element.', pos: cur };
      if (input.charCodeAt(cur) === 0x5d) {
        return { ok: false, error: "Trailing comma before ']' is not valid JSON.", pos: cur };
      }
      const elemRes = scanValue(input, cur, depth + 1);
      if (!elemRes.ok) return elemRes;
      cur = skipWs(input, elemRes.next);
      if (cur >= input.length)
        return { ok: false, error: 'Unterminated array, expected "]".', pos: cur };
      const sep = input.charCodeAt(cur);
      if (sep === 0x5d) return { ok: true, next: cur + 1 };
      if (sep === 0x2c) {
        cur = skipWs(input, cur + 1);
        continue;
      }
      return { ok: false, error: 'Expected "," or "]" after array element.', pos: cur };
    }
  }

  if (input.startsWith("true", pos)) return { ok: true, next: pos + 4 };
  if (input.startsWith("false", pos)) return { ok: true, next: pos + 5 };
  if (input.startsWith("null", pos)) return { ok: true, next: pos + 4 };

  return { ok: false, error: `Unexpected token "${input[pos]}" in JSON.`, pos };
}

function parseJsonWithLocation(
  raw: string,
): { ok: true; value: unknown } | { ok: false; error: string; line: number; column: number } {
  const cleaned = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
  const scanned = scanValue(cleaned, 0);
  if (!scanned.ok) {
    const loc = positionToLineCol(cleaned, scanned.pos);
    return { ok: false, error: `Line ${loc.line}, Col ${loc.column}: ${scanned.error}`, ...loc };
  }
  const trailing = skipWs(cleaned, scanned.next);
  if (trailing < cleaned.length) {
    const loc = positionToLineCol(cleaned, trailing);
    return {
      ok: false,
      error: `Line ${loc.line}, Col ${loc.column}: Unexpected trailing characters after JSON document.`,
      ...loc,
    };
  }
  try {
    return { ok: true, value: JSON.parse(cleaned) };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Invalid JSON input.";
    return { ok: false, error: `Line 1, Col 1: ${message}`, line: 1, column: 1 };
  }
}

function toPascalCase(raw: string, fallback = "SchemaType"): string {
  const words = raw
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean);
  if (words.length === 0) return fallback;
  let joined = words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join("");
  if (!/^[A-Za-z_$]/.test(joined)) joined = `Type${joined}`;
  if (TS_RESERVED_WORDS.has(joined)) joined = `${joined}Type`;
  return joined;
}

function formatPropertyKey(key: string): string {
  if (VALID_IDENTIFIER_RE.test(key)) return key;
  return JSON.stringify(key);
}

function formatLiteral(value: unknown): string {
  if (value === null) return "null";
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) {
    return `[${value.map((item) => formatLiteral(item)).join(", ")}]`;
  }
  if (isPlainRecord(value)) {
    const entries = Object.keys(value).map(
      (k) => `${formatPropertyKey(k)}: ${formatLiteral(value[k])}`,
    );
    return entries.length > 0 ? `{ ${entries.join("; ")} }` : "Record<string, never>";
  }
  return "unknown";
}

function unescapePointerSegment(segment: string): string {
  return segment.replace(/~1/g, "/").replace(/~0/g, "~");
}

function resolveJsonPointer(
  root: unknown,
  pointer: string,
): { found: true; value: unknown } | { found: false } {
  if (pointer === "#" || pointer === "") return { found: true, value: root };
  if (!pointer.startsWith("#/")) return { found: false };
  const segments = pointer.slice(2).split("/").map(unescapePointerSegment);
  let cur: unknown = root;
  for (const seg of segments) {
    if (Array.isArray(cur)) {
      if (!/^\d+$/.test(seg)) return { found: false };
      const idx = Number(seg);
      if (idx < 0 || idx >= cur.length) return { found: false };
      cur = cur[idx];
    } else if (isPlainRecord(cur)) {
      if (!hasOwn(cur, seg)) return { found: false };
      cur = cur[seg];
    } else {
      return { found: false };
    }
  }
  return { found: true, value: cur };
}

function buildJsDoc(schema: Record<string, unknown>, indent: string): string[] {
  const lines: string[] = [];
  const rawTitle = typeof schema.title === "string" ? schema.title.trim() : "";
  const rawDesc = typeof schema.description === "string" ? schema.description.trim() : "";

  const textParts: string[] = [];
  if (rawDesc) {
    textParts.push(rawDesc);
  } else if (rawTitle) {
    textParts.push(rawTitle);
  }

  const tags: string[] = [];
  if (typeof schema.format === "string" && schema.format.trim()) {
    tags.push(`@format ${schema.format.trim()}`);
  }
  if (typeof schema.pattern === "string" && schema.pattern) {
    tags.push(`@pattern ${schema.pattern}`);
  }
  if (hasOwn(schema, "default")) {
    tags.push(`@default ${JSON.stringify(schema.default)}`);
  }
  if (typeof schema.minimum === "number") {
    tags.push(`@minimum ${schema.minimum}`);
  }
  if (typeof schema.maximum === "number") {
    tags.push(`@maximum ${schema.maximum}`);
  }
  if (typeof schema.minLength === "number") {
    tags.push(`@minLength ${schema.minLength}`);
  }
  if (typeof schema.maxLength === "number") {
    tags.push(`@maxLength ${schema.maxLength}`);
  }
  if (schema.deprecated === true) {
    tags.push("@deprecated");
  }

  if (textParts.length === 0 && tags.length === 0) return [];

  const sanitize = (s: string) => s.replace(/\*\//g, "*\\/");
  const bodyLines: string[] = [];
  for (const part of textParts) {
    for (const line of part.split(/\r?\n/)) {
      bodyLines.push(sanitize(line));
    }
  }
  for (const tag of tags) {
    bodyLines.push(sanitize(tag));
  }

  if (bodyLines.length === 1) {
    lines.push(`${indent}/** ${bodyLines[0]} */`);
    return lines;
  }

  lines.push(`${indent}/**`);
  for (const line of bodyLines) {
    lines.push(line ? `${indent} * ${line}` : `${indent} *`);
  }
  lines.push(`${indent} */`);
  return lines;
}

interface PropertyDef {
  key: string;
  typeExpr: string;
  optional: boolean;
  readOnly: boolean;
  jsDoc: string[];
}

interface ObjectShape {
  properties: PropertyDef[];
  indexSignature?: string;
}

interface CompilerContext {
  rootSchema: unknown;
  options: JsonSchemaToTsOptions;
  defNames: Map<string, string>;
  usedNames: Set<string>;
  warnings: Set<string>;
  refHits: number;
  unionCount: number;
  tupleCount: number;
  propertyCount: number;
}

function allocateUniqueName(ctx: CompilerContext, desired: string): string {
  const base = toPascalCase(desired, "SchemaType");
  if (!ctx.usedNames.has(base)) {
    ctx.usedNames.add(base);
    return base;
  }
  let idx = 2;
  while (ctx.usedNames.has(`${base}${idx}`)) idx++;
  const candidate = `${base}${idx}`;
  ctx.usedNames.add(candidate);
  return candidate;
}

function needsArrayParens(typeExpr: string): boolean {
  const trimmed = typeExpr.trim();
  if (!trimmed) return false;
  if (
    (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
    (trimmed.startsWith("[") && trimmed.endsWith("]")) ||
    (trimmed.startsWith("(") && trimmed.endsWith(")"))
  ) {
    return false;
  }
  let depth = 0;
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === "{" || ch === "(" || ch === "[" || ch === "<") depth++;
    else if (ch === "}" || ch === ")" || ch === "]" || ch === ">") depth = Math.max(0, depth - 1);
    else if (depth === 0 && (ch === "|" || ch === "&")) return true;
  }
  return false;
}

function formatArrayOf(ctx: CompilerContext, elemType: string): string {
  if (ctx.options.useArrayGeneric) {
    return `Array<${elemType}>`;
  }
  return needsArrayParens(elemType) ? `(${elemType})[]` : `${elemType}[]`;
}

function deduplicateUnion(parts: string[]): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of parts) {
    const clean = part.trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  if (out.length === 0) return "never";
  return out.join(" | ");
}

function wrapIntersectionMember(expr: string): string {
  const trimmed = expr.trim();
  if (needsArrayParens(trimmed)) return `(${trimmed})`;
  return trimmed;
}

function tryMergeAllOfSchemas(
  ctx: CompilerContext,
  branches: unknown[],
  depth: number,
  resolvingRefs: Set<string>,
): { mergedSchema: Record<string, unknown> } | null {
  const mergedProps: Record<string, unknown> = {};
  const mergedRequired = new Set<string>();
  let additionalProps: unknown = undefined;
  let sawObjectShape = false;

  const unwrap = (item: unknown, localDepth: number, seenRefs: Set<string>): unknown => {
    if (localDepth > MAX_SCHEMA_DEPTH) return null;
    if (!isPlainRecord(item)) return item;
    if (typeof item.$ref === "string") {
      if (seenRefs.has(item.$ref)) return null;
      const resolved = resolveJsonPointer(ctx.rootSchema, item.$ref);
      if (!resolved.found) return null;
      const nextSeen = new Set(seenRefs);
      nextSeen.add(item.$ref);
      const target = unwrap(resolved.value, localDepth + 1, nextSeen);
      if (!isPlainRecord(target)) return target;
      const { $ref: _ignored, ...siblings } = item;
      if (Object.keys(siblings).length === 0) return target;
      return { ...target, ...siblings };
    }
    return item;
  };

  for (const rawBranch of branches) {
    const branch = unwrap(rawBranch, depth, resolvingRefs);
    if (!isPlainRecord(branch)) return null;
    if (branch.oneOf || branch.anyOf || branch.if) return null;
    if (Array.isArray(branch.allOf)) {
      const nested = tryMergeAllOfSchemas(ctx, branch.allOf, depth + 1, resolvingRefs);
      if (!nested) return null;
      Object.assign(
        mergedProps,
        isPlainRecord(nested.mergedSchema.properties) ? nested.mergedSchema.properties : {},
      );
      if (Array.isArray(nested.mergedSchema.required)) {
        for (const r of nested.mergedSchema.required) {
          if (typeof r === "string") mergedRequired.add(r);
        }
      }
      if (hasOwn(nested.mergedSchema, "additionalProperties")) {
        additionalProps = nested.mergedSchema.additionalProperties;
      }
      sawObjectShape = true;
    }

    const typeVal = branch.type;
    if (typeVal !== undefined && typeVal !== "object") {
      return null;
    }
    if (isPlainRecord(branch.properties)) {
      sawObjectShape = true;
      for (const key of Object.keys(branch.properties)) {
        mergedProps[key] = branch.properties[key];
      }
    }
    if (Array.isArray(branch.required)) {
      sawObjectShape = true;
      for (const req of branch.required) {
        if (typeof req === "string") mergedRequired.add(req);
      }
    }
    if (hasOwn(branch, "additionalProperties")) {
      sawObjectShape = true;
      additionalProps = branch.additionalProperties;
    }
  }

  if (!sawObjectShape) return null;
  const mergedSchema: Record<string, unknown> = {
    type: "object",
    properties: mergedProps,
    required: [...mergedRequired],
  };
  if (additionalProps !== undefined) {
    mergedSchema.additionalProperties = additionalProps;
  }
  return { mergedSchema };
}

function extractObjectShape(
  ctx: CompilerContext,
  schema: Record<string, unknown>,
  depth: number,
  resolvingRefs: Set<string>,
): ObjectShape {
  const propsObj = isPlainRecord(schema.properties) ? schema.properties : {};
  const requiredSet = new Set<string>(
    Array.isArray(schema.required)
      ? schema.required.filter((item): item is string => typeof item === "string")
      : [],
  );

  const keys = Object.keys(propsObj);
  if (ctx.options.sortKeys) keys.sort((a, b) => a.localeCompare(b));

  const properties: PropertyDef[] = [];
  for (const key of keys) {
    const propSchema = propsObj[key];
    const propRecord = isPlainRecord(propSchema) ? propSchema : null;
    const typeExpr = compileSchemaExpr(ctx, propSchema, depth + 1, resolvingRefs);
    const readOnly =
      ctx.options.readonlyMode === "all" ||
      (ctx.options.readonlyMode === "schema" && propRecord?.readOnly === true);
    const jsDoc = ctx.options.includeJsDoc && propRecord ? buildJsDoc(propRecord, "  ") : [];
    properties.push({
      key,
      typeExpr,
      optional: !requiredSet.has(key),
      readOnly,
      jsDoc,
    });
    ctx.propertyCount++;
  }

  let indexSignature: string | undefined;
  if (ctx.options.additionalPropertiesMode !== "ignore") {
    const ap = hasOwn(schema, "additionalProperties")
      ? schema.additionalProperties
      : hasOwn(schema, "unevaluatedProperties")
        ? schema.unevaluatedProperties
        : undefined;

    if (ap === false) {
      indexSignature = undefined;
    } else if (isPlainRecord(ap)) {
      const valueType = compileSchemaExpr(ctx, ap, depth + 1, resolvingRefs);
      indexSignature = `[key: string]: ${valueType};`;
    } else if (ap === true || ctx.options.additionalPropertiesMode === "always-unknown") {
      indexSignature = `[key: string]: ${ctx.options.unknownType};`;
    }
  }

  return { properties, indexSignature };
}

function renderObjectLiteral(shape: ObjectShape, indent = ""): string {
  const lines: string[] = [];
  if (shape.properties.length === 0 && !shape.indexSignature) {
    return "{}";
  }

  for (const prop of shape.properties) {
    if (prop.jsDoc.length > 0) {
      for (const docLine of prop.jsDoc) {
        lines.push(`${indent}${docLine}`);
      }
    }
    const roPrefix = prop.readOnly ? "readonly " : "";
    const optMark = prop.optional ? "?" : "";
    const formattedValue = prop.typeExpr.includes("\n")
      ? prop.typeExpr
          .split("\n")
          .map((line, idx) => (idx === 0 ? line : `${indent}  ${line}`))
          .join("\n")
      : prop.typeExpr;
    lines.push(
      `${indent}  ${roPrefix}${formatPropertyKey(prop.key)}${optMark}: ${formattedValue};`,
    );
  }

  if (shape.indexSignature) {
    lines.push(`${indent}  ${shape.indexSignature}`);
  }

  return `{\n${lines.join("\n")}\n${indent}}`;
}

function compilePrimitiveType(typeName: string, unknownType: UnknownType): string {
  switch (typeName) {
    case "string":
      return "string";
    case "number":
    case "integer":
      return "number";
    case "boolean":
      return "boolean";
    case "null":
      return "null";
    case "array":
      return `${unknownType}[]`;
    case "object":
      return `Record<string, ${unknownType}>`;
    default:
      return unknownType;
  }
}

function compileTuple(
  ctx: CompilerContext,
  prefixSchemas: unknown[],
  restSchema: unknown,
  depth: number,
  resolvingRefs: Set<string>,
): string {
  ctx.tupleCount++;
  const items = prefixSchemas.map((item) => compileSchemaExpr(ctx, item, depth + 1, resolvingRefs));
  if (restSchema !== undefined && restSchema !== false) {
    const restType =
      restSchema === true
        ? ctx.options.unknownType
        : compileSchemaExpr(ctx, restSchema, depth + 1, resolvingRefs);
    items.push(`...${formatArrayOf(ctx, restType)}`);
  }
  return `[${items.join(", ")}]`;
}

function compileSchemaExpr(
  ctx: CompilerContext,
  schema: unknown,
  depth: number,
  resolvingRefs: Set<string>,
): string {
  if (depth > MAX_SCHEMA_DEPTH) {
    ctx.warnings.add(
      `Maximum schema depth (${MAX_SCHEMA_DEPTH}) reached; emitted ${ctx.options.unknownType}.`,
    );
    return ctx.options.unknownType;
  }

  if (schema === true) return ctx.options.unknownType;
  if (schema === false) return "never";
  if (!isPlainRecord(schema)) return ctx.options.unknownType;

  // Handle $ref (with sibling annotations if present)
  if (typeof schema.$ref === "string") {
    ctx.refHits++;
    const refTarget = schema.$ref;
    const mappedName = ctx.defNames.get(refTarget);
    if (mappedName) {
      return schema.nullable === true ? `${mappedName} | null` : mappedName;
    }

    if (resolvingRefs.has(refTarget)) {
      ctx.warnings.add(
        `Circular $ref detected at "${refTarget}"; emitted ${ctx.options.unknownType}.`,
      );
      return ctx.options.unknownType;
    }

    const resolved = resolveJsonPointer(ctx.rootSchema, refTarget);
    if (!resolved.found) {
      ctx.warnings.add(`Unresolved $ref "${refTarget}".`);
      return `${ctx.options.unknownType} /* Unresolved $ref: ${refTarget} */`;
    }

    const nextRefs = new Set(resolvingRefs);
    nextRefs.add(refTarget);
    const base = compileSchemaExpr(ctx, resolved.value, depth + 1, nextRefs);
    return schema.nullable === true ? deduplicateUnion([base, "null"]) : base;
  }

  let expr: string | null = null;

  if (hasOwn(schema, "const")) {
    expr = formatLiteral(schema.const);
  } else if (Array.isArray(schema.enum)) {
    const members = schema.enum.map((val) => formatLiteral(val));
    if (members.length > 1) ctx.unionCount++;
    expr = deduplicateUnion(members);
  } else if (Array.isArray(schema.oneOf) || Array.isArray(schema.anyOf)) {
    const branches = Array.isArray(schema.oneOf) ? schema.oneOf : (schema.anyOf as unknown[]);
    const compiled = branches.map((b) => compileSchemaExpr(ctx, b, depth + 1, resolvingRefs));
    if (compiled.length > 1) ctx.unionCount++;
    expr = deduplicateUnion(compiled);
  } else if (Array.isArray(schema.allOf)) {
    if (ctx.options.allOfMode === "merge") {
      const merged = tryMergeAllOfSchemas(ctx, schema.allOf, depth + 1, resolvingRefs);
      if (merged) {
        const shape = extractObjectShape(ctx, merged.mergedSchema, depth + 1, resolvingRefs);
        expr = renderObjectLiteral(shape);
      }
    }
    if (!expr) {
      const parts = schema.allOf.map((b) =>
        wrapIntersectionMember(compileSchemaExpr(ctx, b, depth + 1, resolvingRefs)),
      );
      expr = parts.length > 0 ? parts.join(" & ") : ctx.options.unknownType;
    }
  } else if (isPlainRecord(schema.if) && (hasOwn(schema, "then") || hasOwn(schema, "else"))) {
    const baseShape = isPlainRecord(schema.properties)
      ? renderObjectLiteral(extractObjectShape(ctx, schema, depth + 1, resolvingRefs))
      : null;
    const branches: string[] = [];
    if (hasOwn(schema, "then")) {
      const thenExpr = compileSchemaExpr(ctx, schema.then, depth + 1, resolvingRefs);
      branches.push(
        baseShape
          ? `${wrapIntersectionMember(baseShape)} & ${wrapIntersectionMember(thenExpr)}`
          : thenExpr,
      );
    }
    if (hasOwn(schema, "else")) {
      const elseExpr = compileSchemaExpr(ctx, schema.else, depth + 1, resolvingRefs);
      branches.push(
        baseShape
          ? `${wrapIntersectionMember(baseShape)} & ${wrapIntersectionMember(elseExpr)}`
          : elseExpr,
      );
    }
    ctx.unionCount++;
    expr = deduplicateUnion(branches);
  }

  if (!expr) {
    const rawType = schema.type;
    if (Array.isArray(rawType)) {
      const typeParts = rawType
        .filter((item): item is string => typeof item === "string")
        .map((typeName) =>
          compileSingleTypeSchema(ctx, { ...schema, type: typeName }, depth, resolvingRefs),
        );
      if (typeParts.length > 1) ctx.unionCount++;
      expr = deduplicateUnion(typeParts);
    } else {
      expr = compileSingleTypeSchema(ctx, schema, depth, resolvingRefs);
    }
  }

  if (schema.nullable === true) {
    ctx.unionCount++;
    expr = deduplicateUnion([expr, "null"]);
  }

  return expr;
}

function compileSingleTypeSchema(
  ctx: CompilerContext,
  schema: Record<string, unknown>,
  depth: number,
  resolvingRefs: Set<string>,
): string {
  const schemaType = typeof schema.type === "string" ? schema.type : undefined;

  // Draft 2020-12 prefixItems tuple OR Draft-07 tuple items array
  if (Array.isArray(schema.prefixItems)) {
    return compileTuple(ctx, schema.prefixItems, schema.items, depth, resolvingRefs);
  }
  if (Array.isArray(schema.items)) {
    return compileTuple(ctx, schema.items, schema.additionalItems, depth, resolvingRefs);
  }

  // Object schema (explicit type: "object" or implicit via properties/additionalProperties)
  if (
    schemaType === "object" ||
    isPlainRecord(schema.properties) ||
    isPlainRecord(schema.additionalProperties) ||
    schema.additionalProperties === false
  ) {
    const shape = extractObjectShape(ctx, schema, depth, resolvingRefs);
    if (shape.properties.length === 0 && shape.indexSignature) {
      const ap = isPlainRecord(schema.additionalProperties)
        ? compileSchemaExpr(ctx, schema.additionalProperties, depth + 1, resolvingRefs)
        : ctx.options.unknownType;
      return `Record<string, ${ap}>`;
    }
    if (shape.properties.length === 0 && !shape.indexSignature) {
      return schema.additionalProperties === false
        ? "Record<string, never>"
        : `Record<string, ${ctx.options.unknownType}>`;
    }
    return renderObjectLiteral(shape);
  }

  // Array schema
  if (schemaType === "array" || hasOwn(schema, "items")) {
    if (schema.items === false) return "[]";
    if (schema.items === true || schema.items === undefined) {
      return formatArrayOf(ctx, ctx.options.unknownType);
    }
    const itemType = compileSchemaExpr(ctx, schema.items, depth + 1, resolvingRefs);
    return formatArrayOf(ctx, itemType);
  }

  if (schemaType) {
    return compilePrimitiveType(schemaType, ctx.options.unknownType);
  }

  return ctx.options.unknownType;
}

function emitTopLevelDeclaration(ctx: CompilerContext, name: string, schema: unknown): string {
  const exportPrefix = ctx.options.exportDeclarations ? "export " : "";
  const docLines = ctx.options.includeJsDoc && isPlainRecord(schema) ? buildJsDoc(schema, "") : [];

  let body: string | null = null;
  let canBeInterface = false;

  if (
    isPlainRecord(schema) &&
    !schema.$ref &&
    !schema.oneOf &&
    !schema.anyOf &&
    !hasOwn(schema, "const") &&
    !Array.isArray(schema.enum)
  ) {
    if (Array.isArray(schema.allOf) && ctx.options.allOfMode === "merge") {
      const merged = tryMergeAllOfSchemas(ctx, schema.allOf, 1, new Set());
      if (merged) {
        const shape = extractObjectShape(ctx, merged.mergedSchema, 1, new Set());
        if (shape.properties.length > 0 || shape.indexSignature) {
          body = renderObjectLiteral(shape);
          canBeInterface = schema.nullable !== true;
        }
      }
    } else if (
      (schema.type === "object" || isPlainRecord(schema.properties)) &&
      !Array.isArray(schema.type) &&
      schema.nullable !== true
    ) {
      const shape = extractObjectShape(ctx, schema, 1, new Set());
      if (shape.properties.length > 0 || shape.indexSignature) {
        body = renderObjectLiteral(shape);
        canBeInterface = true;
      }
    }
  }

  if (canBeInterface && body && ctx.options.declarationStyle === "interface") {
    return [...docLines, `${exportPrefix}interface ${name} ${body}`].join("\n");
  }

  const expr = body ?? compileSchemaExpr(ctx, schema, 0, new Set());
  return [...docLines, `${exportPrefix}type ${name} = ${expr};`].join("\n");
}

export function convertJsonSchemaToTs(
  rawInput: string,
  partialOptions: Partial<JsonSchemaToTsOptions> = {},
): JsonSchemaToTsResult {
  const options: JsonSchemaToTsOptions = { ...DEFAULT_OPTIONS, ...partialOptions };
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { ok: false, error: "Paste a JSON Schema document to generate TypeScript interfaces." };
  }

  const parsed = parseJsonWithLocation(rawInput);
  if (!parsed.ok) {
    return {
      ok: false,
      error: parsed.error,
      line: parsed.line,
      column: parsed.column,
    };
  }

  const root = parsed.value;
  if (!isPlainRecord(root) && typeof root !== "boolean") {
    return {
      ok: false,
      error: "JSON Schema root must be a JSON object or boolean schema.",
      line: 1,
      column: 1,
    };
  }

  const ctx: CompilerContext = {
    rootSchema: root,
    options,
    defNames: new Map(),
    usedNames: new Set(),
    warnings: new Set(),
    refHits: 0,
    unionCount: 0,
    tupleCount: 0,
    propertyCount: 0,
  };

  const explicitRootName = options.rootName.trim();
  const titleName = isPlainRecord(root) && typeof root.title === "string" ? root.title.trim() : "";
  const rootName = allocateUniqueName(ctx, explicitRootName || titleName || "RootSchema");
  ctx.defNames.set("#", rootName);

  const defEntries: Array<{ pointer: string; name: string; schema: unknown }> = [];
  if (isPlainRecord(root)) {
    for (const containerKey of ["$defs", "definitions"] as const) {
      const container = root[containerKey];
      if (!isPlainRecord(container)) continue;
      const defKeys = Object.keys(container);
      if (options.sortKeys) defKeys.sort((a, b) => a.localeCompare(b));
      for (const key of defKeys) {
        const pointer = `#/${containerKey}/${key.replace(/~/g, "~0").replace(/\//g, "~1")}`;
        const assignedName = allocateUniqueName(ctx, key);
        ctx.defNames.set(pointer, assignedName);
        defEntries.push({ pointer, name: assignedName, schema: container[key] });
      }
    }
  }

  const blocks: string[] = [];
  blocks.push(emitTopLevelDeclaration(ctx, rootName, root));

  for (const def of defEntries) {
    blocks.push(emitTopLevelDeclaration(ctx, def.name, def.schema));
  }

  const code = blocks.join("\n\n");
  const warnings = [...ctx.warnings];

  return {
    ok: true,
    code,
    stats: {
      declarationCount: blocks.length,
      propertyCount: ctx.propertyCount,
      refCount: ctx.refHits,
      unionCount: ctx.unionCount,
      tupleCount: ctx.tupleCount,
      warningCount: warnings.length,
      warnings,
      lineCount: code.split("\n").length,
    },
  };
}
