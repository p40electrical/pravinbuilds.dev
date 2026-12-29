/**
 * Pure OpenAPI 3.x -> LLM function-calling tool schema converter.
 * No React, DOM, or network imports so the same code runs in the tab, tests, and MCP adapters.
 */

export type Provider = "openai" | "openai-responses" | "anthropic" | "gemini";

export const PROVIDERS: Array<{ id: Provider; label: string }> = [
  { id: "openai", label: "OpenAI Chat Completions" },
  { id: "openai-responses", label: "OpenAI Responses API" },
  { id: "anthropic", label: "Anthropic Claude" },
  { id: "gemini", label: "Google Gemini" },
];

export const HTTP_METHODS = [
  "get",
  "post",
  "put",
  "patch",
  "delete",
  "head",
  "options",
  "trace",
] as const;
export type HttpMethod = (typeof HTTP_METHODS)[number];

/** Methods shown as checkboxes in the UI. */
export const UI_METHODS: HttpMethod[] = ["get", "post", "put", "patch", "delete"];

export const MAX_SPEC_CHARS = 600_000;
export const MAX_TOOLS = 500;
export const MAX_SCHEMA_DEPTH = 16;
export const MAX_DESCRIPTION_CHARS = 400;
export const COMPACT_DESCRIPTION_CHARS = 100;
export const MAX_WARNINGS = 20;

export interface ConvertOptions {
  provider: Provider;
  /** Included HTTP methods. An empty list means every method. */
  methods: HttpMethod[];
  /** Include only operations that carry at least one of these tags. Empty means all tags. */
  includeTags: string[];
  /** OpenAI strict mode: additionalProperties false, every property required, unsupported keywords removed. */
  strict: boolean;
  /** Shorten property descriptions and drop default values to cut tokens. */
  compact: boolean;
}

export const DEFAULT_OPTIONS: ConvertOptions = {
  provider: "openai",
  methods: [...UI_METHODS],
  includeTags: [],
  strict: false,
  compact: false,
};

export interface ConvertStats {
  toolCount: number;
  parameterCount: number;
  filteredOut: number;
  deprecatedSkipped: number;
  extensionSkipped: number;
  sourceFormat: "json" | "yaml";
  specVersion: string;
  apiTitle: string;
  estimatedTokens: number;
  outputBytes: number;
}

export interface SkippedOperation {
  method: string;
  path: string;
  reason: string;
}

export type ConvertSuccess = {
  ok: true;
  text: string;
  tools: Record<string, unknown>[];
  stats: ConvertStats;
  warnings: string[];
  skipped: SkippedOperation[];
};

export type ConvertResult =
  | ConvertSuccess
  | { ok: false; error: string; line?: number; column?: number };

type Json = Record<string, unknown>;

function isRecord(value: unknown): value is Json {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasOwn(target: object, key: string): boolean {
  return Object.hasOwn(target, key);
}

function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

/* -------------------------------------------------------------------------- */
/* Minimal YAML parser (block mappings, block sequences, flow collections,     */
/* quoted scalars, block scalars, comments). Anchors/aliases/merge keys are    */
/* rejected with a line number instead of being misread.                       */
/* -------------------------------------------------------------------------- */

interface SrcLine {
  indent: number;
  text: string;
  lineNo: number;
}

class SpecParseError extends Error {
  line: number;
  column: number;

  constructor(message: string, line: number, column: number) {
    super(message);
    this.name = "SpecParseError";
    this.line = line;
    this.column = column;
  }
}

function fail(message: string, line: number, column: number): never {
  throw new SpecParseError(message, line, column);
}

function isSequenceLine(text: string): boolean {
  return text === "-" || text.startsWith("- ");
}

function isFlowStart(text: string): boolean {
  const head = text[0];
  return head === "[" || head === "{";
}

function isBlockScalarHeader(text: string): boolean {
  return /^[|>][+-]?\d*$/.test(text);
}

function skipBlank(lines: SrcLine[], index: number): number {
  let i = index;
  while (i < lines.length && lines[i].text.trim() === "") i++;
  return i;
}

function stripInlineComment(value: string): string {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (inDouble) {
      if (ch === "\\") i++;
      else if (ch === '"') inDouble = false;
      continue;
    }
    if (inSingle) {
      if (ch === "'") {
        if (value[i + 1] === "'") i++;
        else inSingle = false;
      }
      continue;
    }
    if (ch === '"') inDouble = true;
    else if (ch === "'") inSingle = true;
    else if (ch === "#" && (i === 0 || /\s/.test(value[i - 1]))) {
      return value.slice(0, i).trimEnd();
    }
  }
  return value.trimEnd();
}

function splitKeyValue(text: string): { key: string; rest: string } | null {
  let inSingle = false;
  let inDouble = false;
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inDouble) {
      if (ch === "\\") i++;
      else if (ch === '"') inDouble = false;
      continue;
    }
    if (inSingle) {
      if (ch === "'") {
        if (text[i + 1] === "'") i++;
        else inSingle = false;
      }
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      continue;
    }
    if (ch === "'") {
      inSingle = true;
      continue;
    }
    if (ch === "[" || ch === "{") depth++;
    else if (ch === "]" || ch === "}") depth--;
    else if (ch === ":" && depth <= 0) {
      const next = text[i + 1];
      if (next === undefined || /\s/.test(next)) {
        return { key: text.slice(0, i).trim(), rest: text.slice(i + 1) };
      }
    }
  }
  return null;
}

function parsePlainScalar(raw: string): unknown {
  const value = raw.trim();
  if (value === "" || value === "~") return null;
  if (/^null$/i.test(value)) return null;
  if (/^true$/i.test(value)) return true;
  if (/^false$/i.test(value)) return false;
  if (/^[-+]?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][-+]?\d+)?$/.test(value)) {
    return Number(value);
  }
  if (/^[+-]?\.(?:inf|Inf|INF)$/.test(value)) return value;
  return value;
}

function unquoteKey(rawKey: string, line: number, column: number): string {
  const key = rawKey.trim();
  if (key === "") fail("Found a colon without a key name.", line, column);
  if (key.startsWith('"') || key.startsWith("'")) {
    return String(parseQuoted(key, line, column));
  }
  if (key.includes('"') || key.includes("'")) {
    fail(`Unquoted key "${key}" contains a quote character.`, line, column);
  }
  return key;
}

function parseDoubleQuoted(text: string, line: number, column: number): string {
  if (!/^"(?:[^"\\]|\\.)*"$/.test(text)) {
    fail("Unterminated or invalid double-quoted string.", line, column);
  }
  try {
    return JSON.parse(text) as string;
  } catch {
    fail(
      'Invalid escape sequence in double-quoted string. Use \\\\, \\", \\n, \\t, or \\uXXXX.',
      line,
      column,
    );
  }
}

function parseSingleQuoted(text: string, line: number, column: number): string {
  if (!/^'(?:[^']|'')*'$/.test(text)) {
    fail("Unterminated single-quoted string.", line, column);
  }
  return text.slice(1, -1).replace(/''/g, "'");
}

function parseQuoted(text: string, line: number, column: number): string {
  return text.startsWith('"')
    ? parseDoubleQuoted(text, line, column)
    : parseSingleQuoted(text, line, column);
}

function parseFlow(text: string, line: number, column: number): unknown {
  let pos = 0;

  const skipWs = () => {
    while (pos < text.length && /\s/.test(text[pos])) pos++;
  };

  const parseValue = (): unknown => {
    skipWs();
    const ch = text[pos];
    if (ch === undefined) fail("Unexpected end of inline value.", line, column + pos);
    if (ch === "[") {
      pos++;
      const items: unknown[] = [];
      skipWs();
      if (text[pos] === "]") {
        pos++;
        return items;
      }
      while (true) {
        items.push(parseValue());
        skipWs();
        const sep = text[pos];
        if (sep === ",") {
          pos++;
          continue;
        }
        if (sep === "]") {
          pos++;
          return items;
        }
        fail("Expected a comma or a closing bracket in the inline array.", line, column + pos);
      }
    }
    if (ch === "{") {
      pos++;
      const obj: Record<string, unknown> = {};
      skipWs();
      if (text[pos] === "}") {
        pos++;
        return obj;
      }
      while (true) {
        skipWs();
        const keyStart = pos;
        let inQuotes: string | null = null;
        while (pos < text.length) {
          const c = text[pos];
          if (inQuotes === '"') {
            if (c === "\\") pos++;
            else if (c === '"') inQuotes = null;
          } else if (inQuotes === "'") {
            if (c === "'") inQuotes = null;
          } else if (c === '"' || c === "'") {
            inQuotes = c;
          } else if (c === ":") {
            break;
          }
          pos++;
        }
        if (text[pos] !== ":") {
          fail("Expected a colon inside the inline object.", line, column + pos);
        }
        const rawKey = text.slice(keyStart, pos).trim();
        pos++;
        const key = unquoteKey(rawKey, line, column + keyStart);
        obj[key] = parseValue();
        skipWs();
        const sep = text[pos];
        if (sep === ",") {
          pos++;
          continue;
        }
        if (sep === "}") {
          pos++;
          return obj;
        }
        fail("Expected a comma or a closing brace in the inline object.", line, column + pos);
      }
    }
    if (ch === '"') {
      const start = pos;
      pos++;
      while (pos < text.length) {
        if (text[pos] === "\\") pos += 2;
        else if (text[pos] === '"') {
          pos++;
          break;
        } else pos++;
      }
      return parseDoubleQuoted(text.slice(start, pos), line, column + start);
    }
    if (ch === "'") {
      const start = pos;
      pos++;
      while (pos < text.length) {
        if (text[pos] === "'") {
          if (text[pos + 1] === "'") pos += 2;
          else {
            pos++;
            break;
          }
        } else pos++;
      }
      return parseSingleQuoted(text.slice(start, pos), line, column + start);
    }
    const start = pos;
    while (pos < text.length && text[pos] !== "," && text[pos] !== "]" && text[pos] !== "}") {
      pos++;
    }
    return parsePlainScalar(text.slice(start, pos));
  };

  const value = parseValue();
  skipWs();
  if (pos !== text.length) {
    fail("Unexpected characters after the inline value.", line, column + pos);
  }
  return value;
}

function parseInlineValue(text: string, line: number, column: number): unknown {
  const value = text.trim();
  if (value.startsWith('"') || value.startsWith("'")) return parseQuoted(value, line, column);
  if (isFlowStart(value)) return parseFlow(value, line, column);
  return parsePlainScalar(value);
}

function readBlockScalar(
  lines: SrcLine[],
  startIndex: number,
  parentIndent: number,
  header: string,
): [string, number] {
  const collected: { indent: number; text: string }[] = [];
  let i = startIndex;
  while (i < lines.length) {
    const current = lines[i];
    const blank = current.text.trim() === "";
    if (!blank && current.indent <= parentIndent) break;
    collected.push({ indent: current.indent, text: current.text });
    i++;
  }

  const nonEmpty = collected.filter((entry) => entry.text.trim() !== "");
  if (nonEmpty.length === 0) return ["", i];

  const minIndent = Math.min(...nonEmpty.map((entry) => entry.indent));
  const dedented = collected.map((entry) =>
    entry.text.trim() === ""
      ? ""
      : `${" ".repeat(Math.max(0, entry.indent - minIndent))}${entry.text}`,
  );

  let end = dedented.length;
  while (end > 0 && dedented[end - 1].trim() === "") end--;
  const core = dedented.slice(0, end);
  const trailingBlankLines = dedented.length - end;

  let body: string;
  if (header.startsWith("|")) {
    body = core.join("\n");
  } else {
    let folded = "";
    for (const entry of core) {
      if (entry === "") {
        folded += "\n";
      } else if (folded === "" || folded.endsWith("\n")) {
        folded += entry;
      } else {
        folded += ` ${entry}`;
      }
    }
    body = folded;
  }

  const chomp = header.length > 1 && (header[1] === "-" || header[1] === "+") ? header[1] : "";
  if (core.length === 0) {
    if (chomp === "-") return ["", i];
    return ["\n", i];
  }
  if (chomp === "-") return [body, i];
  if (chomp === "+") {
    return [`${body}${"\n".repeat(1 + trailingBlankLines)}`, i];
  }
  return [body.endsWith("\n") ? body : `${body}\n`, i];
}

function parseSequence(lines: SrcLine[], index: number, indent: number): [unknown[], number] {
  const items: unknown[] = [];
  let i = index;

  while (true) {
    i = skipBlank(lines, i);
    if (i >= lines.length) break;
    const line = lines[i];
    if (line.indent < indent) break;
    if (line.indent > indent) {
      fail(
        `Unexpected indentation of ${line.indent} spaces inside a list.`,
        line.lineNo,
        line.indent + 1,
      );
    }
    if (!isSequenceLine(line.text)) break;

    const afterDash = line.text.slice(1);
    const leadingSpaces = afterDash.length - afterDash.trimStart().length;
    const itemIndent = line.indent + 1 + leadingSpaces;
    const rest = afterDash.trimStart();
    const content = stripInlineComment(rest);

    if (content === "") {
      const next = skipBlank(lines, i + 1);
      if (next < lines.length && lines[next].indent > indent) {
        const [value, after] = parseBlock(lines, next, lines[next].indent);
        items.push(value);
        i = after;
      } else {
        items.push(null);
        i += 1;
      }
      continue;
    }

    if (isBlockScalarHeader(content)) {
      const [value, after] = readBlockScalar(lines, i + 1, line.indent, content);
      items.push(value);
      i = after;
      continue;
    }

    if (!isFlowStart(content) && splitKeyValue(content) !== null) {
      const [obj, after] = parseMapEntries(lines, i + 1, itemIndent, {
        text: rest,
        lineNo: line.lineNo,
        column: itemIndent + 1,
      });
      items.push(obj);
      i = after;
      continue;
    }

    items.push(parseInlineValue(rest, line.lineNo, itemIndent + 1));
    i += 1;
  }

  return [items, i];
}

interface SeedEntry {
  text: string;
  lineNo: number;
  column: number;
}

function parseMapEntries(
  lines: SrcLine[],
  index: number,
  indent: number,
  seed?: SeedEntry,
): [Record<string, unknown>, number] {
  const result: Record<string, unknown> = {};
  let i = index;
  let pending: SeedEntry | null = seed ?? null;

  while (true) {
    let content: string;
    let lineNo: number;
    let baseColumn: number;
    let nextIndex: number;

    if (pending) {
      content = pending.text;
      lineNo = pending.lineNo;
      baseColumn = pending.column;
      nextIndex = i;
      pending = null;
    } else {
      i = skipBlank(lines, i);
      if (i >= lines.length) break;
      const line = lines[i];
      if (line.indent < indent) break;
      if (line.indent > indent) {
        fail(
          `Unexpected indentation of ${line.indent} spaces. Sibling keys must align at ${indent} spaces.`,
          line.lineNo,
          line.indent + 1,
        );
      }
      content = line.text;
      lineNo = line.lineNo;
      baseColumn = indent + 1;
      nextIndex = i + 1;
    }

    const trimmed = stripInlineComment(content);
    if (trimmed === "") {
      i = nextIndex;
      continue;
    }

    const pair = splitKeyValue(trimmed);
    if (!pair) {
      fail(
        `Expected "key: value" but found "${trimmed.slice(0, 48)}". A YAML line must be a mapping entry.`,
        lineNo,
        baseColumn,
      );
    }

    const key = unquoteKey(pair.key, lineNo, baseColumn);
    if (hasOwn(result, key)) {
      fail(`Duplicate key "${key}". Remove one of the repeated keys.`, lineNo, baseColumn);
    }

    const rest = pair.rest.trim();
    let value: unknown;

    if (rest === "") {
      const next = skipBlank(lines, nextIndex);
      if (next < lines.length && lines[next].indent > indent) {
        const [nested, after] = parseBlock(lines, next, lines[next].indent);
        value = nested;
        i = after;
      } else {
        value = null;
        i = nextIndex;
      }
    } else if (isBlockScalarHeader(rest)) {
      const [scalar, after] = readBlockScalar(lines, nextIndex, indent, rest);
      value = scalar;
      i = after;
    } else {
      value = parseInlineValue(rest, lineNo, baseColumn + pair.key.length + 2);
      i = nextIndex;
    }

    result[key] = value;
  }

  return [result, i];
}

function parseBlock(lines: SrcLine[], index: number, indent: number): [unknown, number] {
  const first = lines[index];
  if (isSequenceLine(first.text)) return parseSequence(lines, index, indent);
  return parseMapEntries(lines, index, indent);
}

function buildSrcLines(rawLines: string[], startLine: number): SrcLine[] {
  return rawLines.map((raw, offset) => {
    let indent = 0;
    while (indent < raw.length && raw[indent] === " ") indent++;
    if (raw[indent] === "\t") {
      fail("Tabs cannot indent YAML. Use spaces.", startLine + offset, indent + 1);
    }
    return {
      indent,
      text: raw.slice(indent).trimEnd(),
      lineNo: startLine + offset,
    };
  });
}

const ANCHOR_VALUE_RE = /(?:^|:\s+|^\s*-\s+)[&*][A-Za-z0-9_.-]+\s*(?:#.*)?$|^\s*<<\s*:/;

function parseYamlDocument(input: string): ParseSpecResult {
  const rawText = input.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const rawLines = rawText.split("\n");

  for (let i = 0; i < rawLines.length; i++) {
    if (ANCHOR_VALUE_RE.test(rawLines[i])) {
      return {
        ok: false,
        error: `Line ${i + 1}: YAML anchors, aliases, and merge keys are not supported. Inline them or convert the spec to JSON first.`,
        line: i + 1,
        column: 1,
      };
    }
  }

  let start = 0;
  while (start < rawLines.length && rawLines[start].trim() === "") start++;
  if (start >= rawLines.length) {
    return { ok: false, error: "Input is empty. Paste an OpenAPI spec or click Load Example." };
  }
  if (rawLines[start].trim() === "---") start++;

  let end = rawLines.length;
  while (end > start && rawLines[end - 1].trim() === "") end--;
  if (end > start && rawLines[end - 1].trim() === "...") end--;

  try {
    const lines = buildSrcLines(rawLines.slice(start, end), start + 1);
    const first = skipBlank(lines, 0);
    if (first >= lines.length) {
      return { ok: false, error: "Input is empty. Paste an OpenAPI spec or click Load Example." };
    }
    if (lines[first].indent > 0) {
      fail(
        "Top-level keys must start at column 1, without leading spaces.",
        lines[first].lineNo,
        lines[first].indent + 1,
      );
    }

    const [value, next] = parseBlock(lines, first, 0);
    const leftover = skipBlank(lines, next);
    if (leftover < lines.length) {
      const line = lines[leftover];
      if (line.text.trim() === "---") {
        fail("Only one YAML document is supported.", line.lineNo, line.indent + 1);
      }
      fail(
        `Unexpected content "${line.text.slice(0, 40)}" after the YAML mapping ended.`,
        line.lineNo,
        line.indent + 1,
      );
    }
    if (!isRecord(value)) {
      fail("The OpenAPI document must be a YAML mapping of key: value pairs.", start + 1, 1);
    }
    return { ok: true, doc: value, format: "yaml" };
  } catch (error) {
    if (error instanceof SpecParseError) {
      return {
        ok: false,
        error: `Line ${error.line}, Col ${error.column}: ${error.message}`,
        line: error.line,
        column: error.column,
      };
    }
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Could not parse this YAML document.",
    };
  }
}

/* -------------------------------------------------------------------------- */
/* Spec parsing                                                                */
/* -------------------------------------------------------------------------- */

export type ParseSpecResult =
  | { ok: true; doc: Json; format: "json" | "yaml" }
  | { ok: false; error: string; line?: number; column?: number };

function positionToLineColumn(input: string, position: number): { line: number; column: number } {
  const clamped = Math.max(0, Math.min(position, input.length));
  const before = input.slice(0, clamped);
  const lines = before.split("\n");
  return { line: lines.length, column: (lines[lines.length - 1]?.length ?? 0) + 1 };
}

function locateError(input: string, message: string): { line: number; column: number } | undefined {
  const lineColumn = /\bline (\d+) column (\d+)\b/i.exec(message);
  if (lineColumn) {
    return { line: Number(lineColumn[1]), column: Number(lineColumn[2]) };
  }
  const position = /\bposition (\d+)\b/i.exec(message);
  if (position) {
    return positionToLineColumn(input, Number(position[1]));
  }
  return undefined;
}

export function parseSpec(raw: string): ParseSpecResult {
  if (!raw.trim()) {
    return { ok: false, error: "Paste an OpenAPI spec in YAML or JSON, or click Load Example." };
  }
  if (raw.length > MAX_SPEC_CHARS) {
    return {
      ok: false,
      error: `The spec is ${raw.length.toLocaleString("en-US")} characters, over the ${MAX_SPEC_CHARS.toLocaleString("en-US")} character limit. Convert only the paths you expose to an LLM.`,
    };
  }

  const trimmed = raw.replace(/^\uFEFF/, "").trimStart();
  if (trimmed.startsWith("{")) {
    try {
      const value: unknown = JSON.parse(trimmed);
      if (!isRecord(value)) {
        return { ok: false, error: "An OpenAPI spec must be a JSON object." };
      }
      return { ok: true, doc: value, format: "json" };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Invalid JSON.";
      const location = locateError(trimmed, message);
      if (location) {
        return {
          ok: false,
          error: `Line ${location.line}, Col ${location.column}: ${message}`,
          ...location,
        };
      }
      return { ok: false, error: message };
    }
  }
  return parseYamlDocument(raw);
}

/* -------------------------------------------------------------------------- */
/* Schema conversion                                                           */
/* -------------------------------------------------------------------------- */

const ALLOWED_TYPES = new Set([
  "string",
  "number",
  "integer",
  "boolean",
  "array",
  "object",
  "null",
]);
const STRICT_DROP_KEYS = [
  "default",
  "format",
  "minimum",
  "maximum",
  "exclusiveMinimum",
  "exclusiveMaximum",
  "multipleOf",
  "minLength",
  "maxLength",
  "pattern",
  "minItems",
  "maxItems",
  "uniqueItems",
] as const;

interface SchemaContext {
  doc: Json;
  warnings: Set<string>;
  provider: Provider;
  strict: boolean;
  compact: boolean;
}

interface StrictState {
  dropped: Set<string>;
  untyped: number;
}

function warn(ctx: SchemaContext, message: string): void {
  ctx.warnings.add(message);
}

function resolvePointer(doc: Json, ref: string): unknown {
  if (!ref.startsWith("#/")) return undefined;
  let node: unknown = doc;
  for (const rawPart of ref.slice(2).split("/")) {
    let part: string;
    try {
      part = decodeURIComponent(rawPart).replace(/~1/g, "/").replace(/~0/g, "~");
    } catch {
      return undefined;
    }
    if (isRecord(node) && hasOwn(node, part)) {
      node = node[part];
    } else {
      return undefined;
    }
  }
  return node;
}

function resolveRecord(value: unknown, ctx: SchemaContext, stack: string[] = []): Json | null {
  let node: unknown = value;
  let currentStack = stack;
  while (isRecord(node) && typeof node.$ref === "string") {
    const ref = node.$ref;
    if (currentStack.includes(ref) || currentStack.length > MAX_SCHEMA_DEPTH) {
      warn(ctx, `Recursive $ref "${ref}" was cut while resolving a reference.`);
      return null;
    }
    const target = resolvePointer(ctx.doc, ref);
    if (target === undefined) {
      warn(ctx, `Unresolved $ref "${ref}" was skipped.`);
      return null;
    }
    currentStack = [...currentStack, ref];
    const siblings: Json = {};
    for (const [key, sibling] of Object.entries(node)) {
      if (key !== "$ref") siblings[key] = sibling;
    }
    node =
      Object.keys(siblings).length > 0 && isRecord(target) ? { ...target, ...siblings } : target;
  }
  return isRecord(node) ? node : null;
}

function cleanDescription(text: string, ctx: SchemaContext): string {
  const collapsed = text.replace(/\s+/g, " ").trim();
  if (!collapsed) return "";
  const limit = ctx.compact ? COMPACT_DESCRIPTION_CHARS : MAX_DESCRIPTION_CHARS;
  if (collapsed.length <= limit) return collapsed;
  return `${collapsed.slice(0, limit - 1).trimEnd()}…`;
}

function normalizeTypes(typeValue: unknown): string[] {
  const raw = Array.isArray(typeValue) ? typeValue : [typeValue];
  const types: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const lowered = item.toLowerCase();
    if (ALLOWED_TYPES.has(lowered) && !types.includes(lowered)) types.push(lowered);
  }
  return types;
}

export function sanitizePropertyName(rawName: string): string {
  let name = rawName.trim().replace(/[^A-Za-z0-9_.-]/g, "_");
  if (!name) name = "param";
  if (!/^[A-Za-z_]/.test(name)) name = `p_${name}`;
  name = name.slice(0, 64).replace(/[_.-]+$/, "");
  return name || "param";
}

function uniqueKey(target: Record<string, unknown>, base: string): string {
  if (!hasOwn(target, base)) return base;
  let counter = 2;
  while (hasOwn(target, `${base}_${counter}`)) counter++;
  return `${base}_${counter}`;
}

function applyNullable(schema: Json, raw: Json): Json {
  if (raw.nullable !== true) return schema;
  const out: Json = { ...schema };
  if (Array.isArray(out.enum) && !out.enum.includes(null)) out.enum = [...out.enum, null];
  if (typeof out.type === "string") {
    out.type = [out.type, "null"];
    return out;
  }
  if (Array.isArray(out.type)) {
    if (!out.type.includes("null")) out.type = [...out.type, "null"];
    return out;
  }
  if (Array.isArray(out.anyOf)) {
    out.anyOf = [...out.anyOf, { type: "null" }];
    return out;
  }
  if (Object.keys(out).length === 0) return { type: "null" };
  return { anyOf: [out, { type: "null" }] };
}

function mergeSchemas(parts: Json[]): Json {
  const result: Json = {};
  const properties: Record<string, Json> = {};
  const required = new Set<string>();
  let additional: unknown;

  for (const part of parts) {
    for (const [key, value] of Object.entries(part)) {
      if (key === "properties" && isRecord(value)) {
        for (const [prop, propSchema] of Object.entries(value)) {
          if (!hasOwn(properties, prop)) properties[prop] = propSchema as Json;
        }
      } else if (key === "required" && Array.isArray(value)) {
        for (const name of value) if (typeof name === "string") required.add(name);
      } else if (key === "additionalProperties") {
        if (value === false || additional === undefined) additional = value;
      } else if (key === "description") {
        if (typeof value === "string" && value && !result.description) result.description = value;
      } else if (!hasOwn(result, key)) {
        result[key] = value;
      }
    }
  }

  const propKeys = Object.keys(properties);
  if (propKeys.length > 0) {
    result.properties = properties;
    const req = [...required].filter((name) => propKeys.includes(name));
    if (req.length > 0) result.required = req;
  }
  if (additional !== undefined) result.additionalProperties = additional;
  if (!result.type && (result.properties || result.anyOf)) result.type = "object";
  return result;
}

function copyConstraints(raw: Json, out: Json): void {
  if (typeof raw.minimum === "number" && Number.isFinite(raw.minimum)) out.minimum = raw.minimum;
  if (typeof raw.maximum === "number" && Number.isFinite(raw.maximum)) out.maximum = raw.maximum;
  if (raw.exclusiveMinimum === true && typeof raw.minimum === "number") {
    out.exclusiveMinimum = raw.minimum;
    delete out.minimum;
  } else if (typeof raw.exclusiveMinimum === "number" && Number.isFinite(raw.exclusiveMinimum)) {
    out.exclusiveMinimum = raw.exclusiveMinimum;
  }
  if (raw.exclusiveMaximum === true && typeof raw.maximum === "number") {
    out.exclusiveMaximum = raw.maximum;
    delete out.maximum;
  } else if (typeof raw.exclusiveMaximum === "number" && Number.isFinite(raw.exclusiveMaximum)) {
    out.exclusiveMaximum = raw.exclusiveMaximum;
  }
  if (typeof raw.multipleOf === "number" && Number.isFinite(raw.multipleOf) && raw.multipleOf > 0) {
    out.multipleOf = raw.multipleOf;
  }

  for (const key of ["minLength", "maxLength", "minItems", "maxItems"] as const) {
    const value = raw[key];
    if (typeof value === "number" && Number.isInteger(value) && value >= 0) out[key] = value;
  }
  if (typeof raw.pattern === "string" && raw.pattern.length > 0 && raw.pattern.length <= 300) {
    out.pattern = raw.pattern;
  }
  if (typeof raw.uniqueItems === "boolean") out.uniqueItems = raw.uniqueItems;
  if (typeof raw.format === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(raw.format)) {
    out.format = raw.format;
  }
}

function convertSchema(
  raw: unknown,
  ctx: SchemaContext,
  depth: number,
  stack: string[] = [],
): Json {
  if (!isRecord(raw)) return {};
  if (depth > MAX_SCHEMA_DEPTH) return {};

  const ref = typeof raw.$ref === "string" ? raw.$ref : null;
  if (ref) {
    if (stack.includes(ref) || depth >= MAX_SCHEMA_DEPTH) {
      const name = ref.split("/").pop() || "object";
      warn(
        ctx,
        `Recursive $ref "${ref}" was cut after ${MAX_SCHEMA_DEPTH} levels and replaced with an object schema.`,
      );
      return { type: "object", description: `Nested ${name} object (recursive schema truncated).` };
    }
    const target = resolvePointer(ctx.doc, ref);
    if (target === undefined) {
      warn(ctx, `Unresolved $ref "${ref}" was replaced with an empty object schema.`);
      return { type: "object" };
    }
    const resolved = convertSchema(target, ctx, depth + 1, [...stack, ref]);
    const siblings: Json = {};
    for (const [key, value] of Object.entries(raw)) {
      if (key !== "$ref") siblings[key] = value;
    }
    if (Object.keys(siblings).length === 0) return resolved;
    const rest = convertSchema(siblings, ctx, depth + 1, stack);
    return applyNullable({ ...resolved, ...rest }, raw);
  }

  if (Array.isArray(raw.allOf)) {
    const parent: Json = {};
    for (const [key, value] of Object.entries(raw)) {
      if (key !== "allOf") parent[key] = value;
    }
    const parts = raw.allOf.map((member) => convertSchema(member, ctx, depth + 1, stack));
    const parentConverted = convertSchema(parent, ctx, depth + 1, stack);
    if (Object.keys(parentConverted).length > 0) parts.push(parentConverted);
    return mergeSchemas(parts);
  }

  const out: Json = {};
  const description =
    typeof raw.description === "string" ? cleanDescription(raw.description, ctx) : "";
  if (description) out.description = description;

  if (raw.type === "file") {
    out.type = "string";
    out.format = "binary";
    if (!out.description) out.description = "Binary file content.";
    return out;
  }

  const types = normalizeTypes(raw.type);
  if (types.length === 1) out.type = types[0];
  else if (types.length > 1) out.type = types;

  if (isRecord(raw.properties)) {
    const props: Record<string, Json> = {};
    const renamed = new Map<string, string>();
    for (const [key, value] of Object.entries(raw.properties)) {
      const safe = uniqueKey(props, sanitizePropertyName(key));
      renamed.set(key, safe);
      props[safe] = convertSchema(value, ctx, depth + 1, stack);
    }
    if (Object.keys(props).length > 0) out.properties = props;

    if (Array.isArray(raw.required)) {
      const req: string[] = [];
      for (const item of raw.required) {
        if (typeof item !== "string") continue;
        const mapped = renamed.get(item) ?? item;
        if (hasOwn(props, mapped) && !req.includes(mapped)) req.push(mapped);
      }
      if (req.length > 0) out.required = req;
    }
  }

  if (isRecord(raw.items) || typeof raw.items === "boolean") {
    out.items = convertSchema(raw.items, ctx, depth + 1, stack);
  }

  const branches = Array.isArray(raw.oneOf)
    ? raw.oneOf
    : Array.isArray(raw.anyOf)
      ? raw.anyOf
      : null;
  if (branches && branches.length > 0) {
    const converted = branches.map((item) => convertSchema(item, ctx, depth + 1, stack));
    if (converted.length > 0) out.anyOf = converted;
  }

  if (Array.isArray(raw.enum)) {
    const values = raw.enum.filter(
      (value) =>
        value === null ||
        typeof value === "string" ||
        typeof value === "number" ||
        typeof value === "boolean",
    );
    if (values.length > 0) out.enum = values;
  }

  if (
    raw.const === null ||
    typeof raw.const === "string" ||
    typeof raw.const === "number" ||
    typeof raw.const === "boolean"
  ) {
    out.const = raw.const;
  }

  if (!out.type && Array.isArray(out.enum)) {
    const kinds = new Set(
      (out.enum as unknown[]).filter((value) => value !== null).map((value) => typeof value),
    );
    if (kinds.size === 1) {
      const kind = [...kinds][0];
      out.type = kind === "number" ? "number" : kind;
    }
  }

  copyConstraints(raw, out);

  if (isRecord(raw.additionalProperties)) {
    out.additionalProperties = convertSchema(raw.additionalProperties, ctx, depth + 1, stack);
  } else if (typeof raw.additionalProperties === "boolean") {
    out.additionalProperties = raw.additionalProperties;
  }

  if (!ctx.strict && !ctx.compact && raw.default !== undefined) {
    try {
      const serialized = JSON.stringify(raw.default);
      if (serialized !== undefined && serialized.length <= 200) out.default = raw.default;
    } catch {
      // Non-serializable defaults are skipped.
    }
  }

  return applyNullable(out, raw);
}

function nullableCopy(schema: Json): Json {
  const out: Json = { ...schema };
  if (Array.isArray(out.enum) && !out.enum.includes(null)) out.enum = [...out.enum, null];
  if (typeof out.type === "string") {
    out.type = [out.type, "null"];
    return out;
  }
  if (Array.isArray(out.type)) {
    if (!out.type.includes("null")) out.type = [...out.type, "null"];
    return out;
  }
  if (Array.isArray(out.anyOf)) {
    out.anyOf = [...out.anyOf, { type: "null" }];
    return out;
  }
  return { anyOf: [out, { type: "null" }] };
}

function applyStrict(schema: Json, state: StrictState): Json {
  const out: Json = {};
  const dropped = STRICT_DROP_KEYS as readonly string[];

  for (const [key, value] of Object.entries(schema)) {
    if (dropped.includes(key)) {
      state.dropped.add(key);
      continue;
    }
    if (key === "properties" && isRecord(value)) {
      const props: Record<string, Json> = {};
      for (const [propName, propSchema] of Object.entries(value)) {
        props[propName] = applyStrict(isRecord(propSchema) ? propSchema : {}, state);
      }
      out.properties = props;
    } else if (key === "items" && isRecord(value)) {
      out.items = applyStrict(value, state);
    } else if (key === "anyOf" && Array.isArray(value)) {
      out.anyOf = value.map((branch) => applyStrict(isRecord(branch) ? branch : {}, state));
    } else if (key === "additionalProperties" && isRecord(value)) {
      out.additionalProperties = false;
    } else {
      out[key] = value;
    }
  }

  if (isRecord(out.properties)) {
    const props = out.properties as Record<string, Json>;
    const required = new Set(
      Array.isArray(out.required)
        ? out.required.filter((v): v is string => typeof v === "string")
        : [],
    );
    for (const propName of Object.keys(props)) {
      if (!required.has(propName)) props[propName] = nullableCopy(props[propName]);
    }
    out.required = Object.keys(props);
    out.additionalProperties = false;
  }

  if (out.type === "array" && !isRecord(out.items)) {
    out.items = { type: "string" };
    state.untyped += 1;
  }

  if (!out.type && !out.properties && !out.anyOf && !out.enum && !hasOwn(out, "const")) {
    out.type = "string";
    state.untyped += 1;
  }

  return out;
}

/* -------------------------------------------------------------------------- */
/* Operation -> parameters                                                     */
/* -------------------------------------------------------------------------- */

const JSON_MEDIA_PRIORITY = ["application/json", "application/problem+json"];

function pickJsonContent(content: Json): { mediaType: string; schema: unknown } | null {
  const keys = Object.keys(content).map((key) => ({
    raw: key,
    lower: key.split(";")[0].trim().toLowerCase(),
  }));
  if (keys.length === 0) return null;

  let picked = keys.find((entry) => JSON_MEDIA_PRIORITY.includes(entry.lower));
  if (!picked) picked = keys.find((entry) => entry.lower.endsWith("+json"));
  if (!picked) picked = keys.find((entry) => entry.lower === "*/*");

  if (!picked) {
    const firstNonJson = keys.find(
      (entry) =>
        entry.lower.startsWith("multipart/") ||
        entry.lower === "application/x-www-form-urlencoded" ||
        entry.lower.startsWith("text/") ||
        entry.lower.startsWith("application/octet-stream"),
    );
    if (firstNonJson) return { mediaType: firstNonJson.raw, schema: undefined };
    const first = keys[0];
    return { mediaType: first.raw, schema: undefined };
  }

  const media = content[picked.raw];
  return { mediaType: picked.raw, schema: isRecord(media) ? media.schema : undefined };
}

function isJsonMediaType(mediaType: string): boolean {
  const lower = mediaType.split(";")[0].trim().toLowerCase();
  return lower === "application/json" || lower.endsWith("+json") || lower === "*/*";
}

interface ParameterBuild {
  schema: Json;
  parameterCount: number;
}

function buildParameters(op: Json, pathItem: Json, ctx: SchemaContext): ParameterBuild {
  const properties: Record<string, Json> = {};
  const required: string[] = [];

  const addProperty = (rawName: string, schema: Json, isRequired: boolean): void => {
    const key = uniqueKey(properties, sanitizePropertyName(rawName));
    properties[key] = schema;
    if (isRequired) required.push(key);
  };

  const rawParams: unknown[] = [
    ...(Array.isArray(pathItem.parameters) ? pathItem.parameters : []),
    ...(Array.isArray(op.parameters) ? op.parameters : []),
  ];
  const paramMap = new Map<string, Json>();
  for (const item of rawParams) {
    const resolved = resolveRecord(item, ctx);
    if (!resolved) continue;
    const name = typeof resolved.name === "string" ? resolved.name.trim() : "";
    const location = typeof resolved.in === "string" ? resolved.in.trim().toLowerCase() : "";
    if (!name || !location) continue;
    if (location === "body" || location === "formdata") {
      warn(
        ctx,
        "Swagger 2.0 body/formData parameters are not supported. Use an OpenAPI 3 requestBody instead.",
      );
      continue;
    }
    if (!["path", "query", "header", "cookie"].includes(location)) continue;
    paramMap.set(`${location}:${name}`, resolved);
  }

  for (const resolved of paramMap.values()) {
    const name = resolved.name as string;
    const location = resolved.in as string;
    let rawSchema: unknown = resolved.schema;
    if (!isRecord(rawSchema) && isRecord(resolved.content)) {
      const picked = pickJsonContent(resolved.content);
      if (picked) rawSchema = picked.schema;
    }
    const schema = convertSchema(rawSchema, ctx, 0);
    const paramDesc = typeof resolved.description === "string" ? resolved.description : "";
    const schemaDesc = typeof schema.description === "string" ? schema.description : "";
    const source = paramDesc || schemaDesc;
    const prefixed = source ? `[${location}] ${source}` : `[${location}] ${name}`;
    schema.description = cleanDescription(prefixed, ctx);
    addProperty(name, schema, resolved.required === true || location === "path");
  }

  const requestBody = resolveRecord(op.requestBody, ctx);
  if (requestBody && isRecord(requestBody.content)) {
    const picked = pickJsonContent(requestBody.content);
    if (picked && !isJsonMediaType(picked.mediaType)) {
      warn(
        ctx,
        `Request body media type "${picked.mediaType}" is not JSON and was skipped for ${op.operationId ?? "an operation"}.`,
      );
    } else if (picked) {
      const bodySchema = convertSchema(picked.schema, ctx, 0);
      const bodyRequired = requestBody.required === true;
      const bodyProps = isRecord(bodySchema.properties)
        ? (bodySchema.properties as Record<string, Json>)
        : null;

      if (bodyProps && !bodySchema.anyOf) {
        const bodyReq = new Set(
          Array.isArray(bodySchema.required) ? (bodySchema.required as string[]) : [],
        );
        for (const [propName, propSchema] of Object.entries(bodyProps)) {
          const prefixed = sanitizePropertyName(`body_${propName}`);
          const key = uniqueKey(properties, hasOwn(properties, propName) ? prefixed : propName);
          properties[key] = propSchema;
          if (bodyReq.has(propName)) required.push(key);
        }
        if (typeof bodySchema.description === "string" && bodySchema.description.length > 0) {
          warn(
            ctx,
            `Request body description for ${op.operationId ?? "an operation"} was dropped when its properties were flattened.`,
          );
        }
      } else {
        const key = uniqueKey(properties, "body");
        properties[key] = bodySchema;
        if (bodyRequired) required.push(key);
      }
    }
  }

  const schema: Json = { type: "object", properties, additionalProperties: false };
  if (required.length > 0) schema.required = [...new Set(required)];
  return { schema, parameterCount: Object.keys(properties).length };
}

/* -------------------------------------------------------------------------- */
/* Naming and descriptions                                                     */
/* -------------------------------------------------------------------------- */

export function toolNameFromPath(method: string, path: string): string {
  const parts = path
    .split("/")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => part.replace(/^\{(.+)\}$/, "by_$1"));
  const joined = [method, ...parts].join("_");
  return joined;
}

export function sanitizeToolName(rawName: string): string {
  let name = rawName
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1_$2");
  name = name
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "");
  if (!name) name = "operation";
  if (!/^[a-z_]/.test(name)) name = `tool_${name}`;
  name = name.slice(0, 64).replace(/_+$/g, "");
  return name || "operation";
}

function uniqueToolName(used: Set<string>, base: string): string {
  if (!used.has(base)) {
    used.add(base);
    return base;
  }
  let counter = 2;
  while (true) {
    const suffix = `_${counter}`;
    const candidate = `${base.slice(0, 64 - suffix.length)}${suffix}`;
    if (!used.has(candidate)) {
      used.add(candidate);
      return candidate;
    }
    counter++;
  }
}

function buildDescription(op: Json, method: string, path: string, ctx: SchemaContext): string {
  const summary = typeof op.summary === "string" ? op.summary.trim() : "";
  const description = typeof op.description === "string" ? op.description.trim() : "";
  const endpoint = `${method.toUpperCase()} ${path}`;
  let body = summary;
  if (description && summary && !description.startsWith(summary)) {
    body = `${summary}. ${description}`;
  } else if (description) {
    body = description;
  }
  const combined = body ? `${endpoint} — ${body}` : endpoint;
  return cleanDescription(combined, ctx);
}

function wrapTool(
  provider: Provider,
  name: string,
  description: string,
  parameters: Json,
  strict: boolean,
): Record<string, unknown> {
  if (provider === "openai") {
    const fn: Record<string, unknown> = { name, description, parameters };
    if (strict) fn.strict = true;
    return { type: "function", function: fn };
  }
  if (provider === "openai-responses") {
    const fn: Record<string, unknown> = { type: "function", name, description, parameters };
    if (strict) fn.strict = true;
    return fn;
  }
  if (provider === "anthropic") {
    return { name, description, input_schema: parameters };
  }
  return { name, description, parametersJsonSchema: parameters };
}

/* -------------------------------------------------------------------------- */
/* Main converter                                                              */
/* -------------------------------------------------------------------------- */

export function convertOpenApiToTools(raw: string, options: ConvertOptions): ConvertResult {
  const parsed = parseSpec(raw);
  if (!parsed.ok) return parsed;
  const doc = parsed.doc;

  if (typeof doc.swagger === "string") {
    return {
      ok: false,
      error: "Swagger 2.0 is not supported. Convert the spec to OpenAPI 3.0 or 3.1 first.",
    };
  }
  const specVersion = typeof doc.openapi === "string" ? doc.openapi.trim() : "";
  if (!/^3\.\d+(?:\.\d+)?(?:[-+][\w.-]+)?$/.test(specVersion)) {
    return {
      ok: false,
      error:
        'Only OpenAPI 3.x documents are supported. Add an "openapi: 3.0.0" or "openapi: 3.1.0" field at the top of the spec.',
    };
  }
  if (!isRecord(doc.paths)) {
    return {
      ok: false,
      error: "No paths object found. Add a paths section with at least one endpoint.",
    };
  }

  const strictEnabled =
    options.strict && (options.provider === "openai" || options.provider === "openai-responses");
  const ctx: SchemaContext = {
    doc,
    warnings: new Set<string>(),
    provider: options.provider,
    strict: strictEnabled,
    compact: options.compact,
  };

  const methodFilter = new Set(
    options.methods
      .map((method) => method.toLowerCase())
      .filter((method) => ALL_METHODS.has(method)),
  );
  const tagFilter = new Set(
    options.includeTags.map((tag) => tag.trim().toLowerCase()).filter((tag) => tag.length > 0),
  );

  const tools: Record<string, unknown>[] = [];
  const skipped: SkippedOperation[] = [];
  const usedNames = new Set<string>();
  const strictState: StrictState = { dropped: new Set(), untyped: 0 };

  let parameterCount = 0;
  let filteredOut = 0;
  let deprecatedSkipped = 0;
  let extensionSkipped = 0;
  let truncated = false;

  outer: for (const [path, rawPathItem] of Object.entries(doc.paths)) {
    if (!path.startsWith("/")) continue;
    const pathItem = resolveRecord(rawPathItem, ctx);
    if (!pathItem) continue;

    for (const method of HTTP_METHODS) {
      const op = pathItem[method];
      if (!isRecord(op)) continue;

      if (methodFilter.size > 0 && !methodFilter.has(method)) {
        filteredOut += 1;
        continue;
      }

      const opTags = Array.isArray(op.tags)
        ? op.tags.filter((tag): tag is string => typeof tag === "string")
        : [];
      if (tagFilter.size > 0 && !opTags.some((tag) => tagFilter.has(tag.trim().toLowerCase()))) {
        filteredOut += 1;
        continue;
      }

      const extension = op["x-llm-tool"];
      if (extension === false || (isRecord(extension) && extension.expose === false)) {
        extensionSkipped += 1;
        skipped.push({ method: method.toUpperCase(), path, reason: "x-llm-tool: false" });
        continue;
      }

      if (op.deprecated === true) {
        deprecatedSkipped += 1;
        skipped.push({ method: method.toUpperCase(), path, reason: "deprecated operation" });
        continue;
      }

      if (tools.length >= MAX_TOOLS) {
        truncated = true;
        break outer;
      }

      const built = buildParameters(op, pathItem, ctx);
      parameterCount += built.parameterCount;

      const rawName =
        isRecord(extension) && typeof extension.name === "string" && extension.name.trim()
          ? extension.name
          : typeof op.operationId === "string" && op.operationId.trim()
            ? op.operationId
            : toolNameFromPath(method, path);
      const baseName = sanitizeToolName(rawName);
      const name = uniqueToolName(usedNames, baseName);
      if (name !== baseName) {
        warn(ctx, `Duplicate tool name "${baseName}" was renamed to "${name}".`);
      }

      let description =
        isRecord(extension) &&
        typeof extension.description === "string" &&
        extension.description.trim()
          ? cleanDescription(extension.description, ctx)
          : buildDescription(op, method, path, ctx);

      let parameters = built.schema;
      if (strictEnabled) {
        parameters = applyStrict(parameters, strictState);
      }
      if (!description) description = `${method.toUpperCase()} ${path}`;

      tools.push(wrapTool(options.provider, name, description, parameters, strictEnabled));
    }
  }

  if (strictEnabled) {
    if (strictState.dropped.size > 0) {
      warn(
        ctx,
        `Strict mode removed keywords that strict function calling does not accept: ${[
          ...strictState.dropped,
        ]
          .sort()
          .join(", ")}.`,
      );
    }
    if (strictState.untyped > 0) {
      warn(
        ctx,
        `Strict mode typed ${strictState.untyped} untyped schema${strictState.untyped === 1 ? "" : "s"} as string because strict mode needs a type on every node.`,
      );
    }
  }

  if (truncated) {
    warn(
      ctx,
      `Only the first ${MAX_TOOLS} operations were converted. Filter by tag or method to fit the rest.`,
    );
  }
  if (tools.length === 0) {
    warn(ctx, "No operations matched. Check the method and tag filters, or add paths to the spec.");
  }

  const text = `${JSON.stringify(tools, null, 2)}\n`;
  const info = isRecord(doc.info) ? doc.info : {};
  const warnings = [...ctx.warnings].slice(0, MAX_WARNINGS);
  if (ctx.warnings.size > MAX_WARNINGS) {
    warnings.push(`…and ${ctx.warnings.size - MAX_WARNINGS} more notices.`);
  }

  return {
    ok: true,
    text,
    tools,
    stats: {
      toolCount: tools.length,
      parameterCount,
      filteredOut,
      deprecatedSkipped,
      extensionSkipped,
      sourceFormat: parsed.format,
      specVersion,
      apiTitle: typeof info.title === "string" ? info.title : "Untitled API",
      estimatedTokens: Math.ceil(text.length / 4),
      outputBytes: utf8ByteLength(text),
    },
    warnings,
    skipped,
  };
}

const ALL_METHODS = new Set<string>(HTTP_METHODS);

/* -------------------------------------------------------------------------- */
/* Sample spec                                                                 */
/* -------------------------------------------------------------------------- */

export const SAMPLE_SPEC = `openapi: 3.0.3
info:
  title: Acme Orders API
  version: 2.1.0
servers:
  - url: https://api.acme.example/v2
paths:
  /orders:
    get:
      operationId: listOrders
      summary: List orders
      description: Returns orders newest first. Pass the cursor from the previous page to fetch the next page.
      tags: [orders]
      parameters:
        - name: status
          in: query
          description: Filter by order status.
          schema:
            type: string
            enum: [pending, paid, shipped, cancelled]
        - name: limit
          in: query
          description: Maximum number of orders to return.
          schema:
            type: integer
            minimum: 1
            maximum: 100
            default: 20
        - name: cursor
          in: query
          description: Opaque cursor from the previous page.
          schema:
            type: string
        - name: X-Request-Id
          in: header
          description: Optional caller trace ID.
          schema:
            type: string
            format: uuid
      responses:
        "200":
          description: A page of orders
    post:
      operationId: createOrder
      summary: Create an order
      tags: [orders]
      requestBody:
        required: true
        content:
          application/json:
            schema:
              $ref: "#/components/schemas/CreateOrder"
      responses:
        "201":
          description: Created
  /orders/{orderId}:
    parameters:
      - $ref: "#/components/parameters/OrderId"
    get:
      operationId: getOrder
      summary: Get one order
      tags: [orders]
      responses:
        "200":
          description: The order
    patch:
      operationId: updateOrder
      summary: Update a shipping address or delivery note
      tags: [orders]
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              properties:
                shippingAddress:
                  $ref: "#/components/schemas/Address"
                note:
                  type: string
                  nullable: true
      responses:
        "200":
          description: Updated
    delete:
      operationId: cancelOrder
      summary: Cancel an order
      description: Cancels a paid order and starts a refund. This cannot be undone.
      tags: [orders]
      responses:
        "204":
          description: Cancelled
  /customers/{customerId}/orders:
    get:
      operationId: listCustomerOrders
      summary: List orders for one customer
      tags: [customers]
      parameters:
        - name: customerId
          in: path
          required: true
          schema:
            type: string
        - name: since
          in: query
          schema:
            type: string
            format: date
      responses:
        "200":
          description: Orders
  /internal/reindex:
    post:
      operationId: reindexOrders
      x-llm-tool: false
      summary: Rebuild the search index (maintenance)
      responses:
        "202":
          description: Queued
components:
  parameters:
    OrderId:
      name: orderId
      in: path
      required: true
      description: Order identifier, for example ord_8f3ca1.
      schema:
        type: string
  schemas:
    CreateOrder:
      type: object
      required: [customerEmail, items]
      properties:
        customerEmail:
          type: string
          format: email
          description: Email address for the receipt.
        note:
          type: string
          nullable: true
          description: Optional delivery note.
        items:
          type: array
          minItems: 1
          description: Line items to order.
          items:
            $ref: "#/components/schemas/OrderItem"
    OrderItem:
      type: object
      required: [sku, quantity]
      properties:
        sku:
          type: string
        quantity:
          type: integer
          minimum: 1
        giftWrap:
          type: boolean
          default: false
    Address:
      type: object
      required: [line1, city, country]
      properties:
        line1:
          type: string
        line2:
          type: string
          nullable: true
        city:
          type: string
        postalCode:
          type: string
        country:
          type: string
          description: ISO 3166-1 alpha-2 country code.
`;
