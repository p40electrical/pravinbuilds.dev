/**
 * Pure Postman Collection v2.0/v2.1 -> VS Code REST Client (.http) converter.
 * Zero DOM, React, or network imports so it runs identically in Node tests and the browser.
 *
 * Output targets the syntax documented by the VS Code REST Client extension:
 * `###` separators, `# @name`, `@file = value` variables, `{{name.response.body.$.path}}`
 * request references, `{{$dotenv NAME}}`, and multipart bodies delimited by a boundary.
 */

export interface ConvertOptions {
  envName: string;
  prettyJson: boolean;
  unifyBaseUrl: boolean;
  extractScriptVars: boolean;
  secretsViaDotenv: boolean;
}

export const DEFAULT_OPTIONS: ConvertOptions = {
  envName: "dev",
  prettyJson: true,
  unifyBaseUrl: true,
  extractScriptVars: true,
  secretsViaDotenv: true,
};

export interface ConvertedFile {
  fileName: string;
  language: "http" | "json" | "text";
  content: string;
}

export interface ConversionSummary {
  requests: number;
  folders: number;
  publicVars: number;
  privateVars: number;
  manualPorts: number;
  droppedParams: number;
  missingVars: number;
}

export type ConversionResult =
  | { ok: true; files: ConvertedFile[]; summary: ConversionSummary }
  | { ok: false; error: string; line?: number; column?: number };

interface PostmanVariable {
  key: string;
  value: string;
  enabled: boolean;
}

interface HttpHeader {
  name: string;
  value: string;
}

interface KeyValueField {
  key: string;
  value: string;
  type: "text" | "file";
  src?: string;
  enabled: boolean;
}

type AuthSpec =
  | { type: "none" }
  | { type: "bearer"; token: string }
  | { type: "basic"; username: string; password: string }
  | { type: "apikey"; key: string; value: string; in: "header" | "query" }
  | { type: "oauth2" }
  | { type: "unsupported"; label: string };

type RequestBody =
  | { mode: "none" }
  | { mode: "raw"; text: string; language: string }
  | { mode: "urlencoded"; fields: KeyValueField[] }
  | { mode: "formdata"; fields: KeyValueField[] }
  | { mode: "graphql"; query: string; variables: string }
  | { mode: "file"; src: string };

interface ParsedRequest {
  name: string;
  method: string;
  url: string;
  headers: HttpHeader[];
  body: RequestBody;
  auth: AuthSpec | null;
  scripts: { listen: string; text: string }[];
  pathVariables: PostmanVariable[];
  droppedQuery: string[];
  description: string;
}

interface FlatItem {
  folderPath: string[];
  request: ParsedRequest;
}

export interface CollectionParseResult {
  ok: boolean;
  name: string;
  schema: string;
  items: FlatItem[];
  variables: PostmanVariable[];
  folders: number;
  error?: string;
  line?: number;
  column?: number;
}

export interface EnvironmentParseResult {
  ok: boolean;
  name: string;
  variables: PostmanVariable[];
  error?: string;
}

const MAX_DEPTH = 32;
const MAX_SCRIPT_CHARS = 50_000;
const MAX_NAME_LENGTH = 48;

const SUPPORTED_SYSTEM_VARIABLES = new Set([
  "guid",
  "timestamp",
  "datetime",
  "localDatetime",
  "randomInt",
  "processEnv",
  "dotenv",
  "shared",
  "aadToken",
  "oidcAccessToken",
]);

const SECRET_KEY_PATTERN =
  /(token|secret|password|passwd|apikey|api[-_]key|private|credential|session|cookie|signature|salt|authorization)/i;

const SECRET_VALUE_PATTERN =
  /^(?:eyJ[\w-]{8,}|(?:sk|pk|rk|ghp|gho|ghs|glpat|xox[abps])_[\w-]{8,}|Bearer\s+\S{8,}|[A-Za-z0-9+/=_-]{40,})$/;

const DROPPED_HEADERS = new Set([
  "host",
  "content-length",
  "connection",
  "postman-token",
  "accept-encoding",
  "cache-control",
]);

const MULTIPART_BOUNDARY = "----PostmanToHttpBoundary";

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function positionToLineCol(input: string, pos: number): { line: number; column: number } {
  const clamped = Math.max(0, Math.min(pos, input.length));
  const lines = input.slice(0, clamped).split("\n");
  return { line: lines.length, column: lines[lines.length - 1].length + 1 };
}

function extractJsonErrorLocation(
  input: string,
  message: string,
): { line: number; column: number } | null {
  const lineCol = /\bline\s+(\d+)\s+column\s+(\d+)\b/i.exec(message);
  if (lineCol) {
    return { line: Number(lineCol[1]), column: Number(lineCol[2]) };
  }
  const posMatch = /\bposition\s+(\d+)\b/i.exec(message);
  if (posMatch) {
    return positionToLineCol(input, Number(posMatch[1]));
  }
  return null;
}

/** First-line user-facing error for a malformed paste, with a line/column when available. */
function parseJsonInput(
  input: string,
): { ok: true; value: unknown } | { ok: false; error: string; line?: number; column?: number } {
  try {
    return { ok: true, value: JSON.parse(input) };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Invalid JSON syntax.";
    const loc = extractJsonErrorLocation(input, message);
    if (loc) {
      return { ok: false, error: `Line ${loc.line}, Col ${loc.column}: ${message}`, ...loc };
    }
    return { ok: false, error: `Invalid JSON: ${message}` };
  }
}

function normalizeVariable(raw: unknown): PostmanVariable | null {
  if (!isRecord(raw)) return null;
  const key = asString(raw.key).trim();
  if (!key) return null;

  let value = "";
  if (typeof raw.value === "string") {
    value = raw.value;
  } else if (typeof raw.value === "number" || typeof raw.value === "boolean") {
    value = String(raw.value);
  } else if (raw.value === null || raw.value === undefined) {
    value = "";
  } else {
    value = JSON.stringify(raw.value);
  }

  return {
    key,
    value,
    enabled: raw.enabled !== false && raw.disabled !== true,
  };
}

function normalizeVariables(raw: unknown): PostmanVariable[] {
  if (!Array.isArray(raw)) return [];
  const out: PostmanVariable[] = [];
  for (const item of raw) {
    const variable = normalizeVariable(item);
    if (variable) out.push(variable);
  }
  return out;
}

/** Reads an array-style (`[{key, value}]`) or object-style (`{token: "x"}`) auth parameter. */
function authParam(raw: unknown, key: string): string {
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (isRecord(item) && asString(item.key) === key) {
        return asString(item.value);
      }
    }
    return "";
  }
  if (isRecord(raw)) {
    return asString(raw[key]);
  }
  return "";
}

function parseAuth(raw: unknown): AuthSpec | null {
  if (!isRecord(raw)) return null;
  const type = asString(raw.type).toLowerCase();

  switch (type) {
    case "":
    case "noauth":
      return { type: "none" };
    case "bearer":
      return { type: "bearer", token: authParam(raw.bearer, "token") };
    case "basic":
      return {
        type: "basic",
        username: authParam(raw.basic, "username"),
        password: authParam(raw.basic, "password"),
      };
    case "apikey":
      return {
        type: "apikey",
        key: authParam(raw.apikey, "key") || "X-Api-Key",
        value: authParam(raw.apikey, "value"),
        in: authParam(raw.apikey, "in").toLowerCase() === "query" ? "query" : "header",
      };
    case "oauth2":
      return { type: "oauth2" };
    case "inherit":
      return null;
    default:
      return { type: "unsupported", label: type };
  }
}

function normalizeHeaders(raw: unknown): HttpHeader[] {
  if (!Array.isArray(raw)) return [];
  const out: HttpHeader[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    if (item.disabled === true) continue;
    const name = asString(item.key, asString(item.name)).trim();
    if (!name || name.startsWith(":")) continue;
    if (DROPPED_HEADERS.has(name.toLowerCase())) continue;
    out.push({ name, value: asString(item.value) });
  }
  return out;
}

function encodePreservingVariables(value: string): string {
  const parts = value.split(/(\{\{[^{}]+\}\})/g);
  return parts
    .map((part) => (part.startsWith("{{") && part.endsWith("}}") ? part : encodeURIComponent(part)))
    .join("");
}

function isSegmentVariableEnabled(raw: unknown): boolean {
  if (!isRecord(raw)) return true;
  return raw.disabled !== true && raw.enabled !== false;
}

/** Replaces `:pathVar` segments with `{{pathVar}}`, leaving the scheme and host untouched. */
function applyPathVariables(url: string, variables: PostmanVariable[]): string {
  const schemeEnd = url.indexOf("://");
  const pathStart = schemeEnd === -1 ? 0 : url.indexOf("/", schemeEnd + 3);
  if (pathStart === -1) return url;

  const head = url.slice(0, pathStart);
  const tail = url.slice(pathStart);
  const known = new Set(variables.map((variable) => variable.key));

  const rewritten = tail
    .split("/")
    .map((segment) => {
      if (!segment.startsWith(":") || segment.length < 2) return segment;
      let end = 1;
      while (end < segment.length && /[A-Za-z0-9_]/.test(segment[end])) end += 1;
      const name = segment.slice(1, end);
      if (!name) return segment;
      if (!known.has(name)) variables.push({ key: name, value: "", enabled: true });
      return `{{${name}}}${segment.slice(end)}`;
    })
    .join("/");

  return head + rewritten;
}

function hostToString(raw: unknown): string {
  if (Array.isArray(raw)) {
    return raw
      .map((part) => asString(part))
      .filter(Boolean)
      .join(".");
  }
  return asString(raw);
}

function parseRequestBody(raw: unknown): RequestBody {
  if (!isRecord(raw)) return { mode: "none" };
  const mode = asString(raw.mode).toLowerCase();

  if (mode === "raw") {
    const text = asString(raw.raw);
    if (!text) return { mode: "none" };
    const options = isRecord(raw.options) ? raw.options : {};
    const rawOptions = isRecord(options.raw) ? options.raw : {};
    return { mode: "raw", text, language: asString(rawOptions.language, "text") };
  }

  if (mode === "urlencoded" || mode === "formdata") {
    const source = mode === "urlencoded" ? raw.urlencoded : raw.formdata;
    if (!Array.isArray(source)) return { mode: "none" };
    const fields: KeyValueField[] = [];
    for (const item of source) {
      if (!isRecord(item)) continue;
      const key = asString(item.key);
      if (!key) continue;
      fields.push({
        key,
        value: asString(item.value),
        type: asString(item.type).toLowerCase() === "file" ? "file" : "text",
        src: asString(item.src) || undefined,
        enabled: isSegmentVariableEnabled(item),
      });
    }
    if (fields.length === 0) return { mode: "none" };
    return mode === "urlencoded" ? { mode: "urlencoded", fields } : { mode: "formdata", fields };
  }

  if (mode === "graphql") {
    const graphql = isRecord(raw.graphql) ? raw.graphql : {};
    const query = asString(graphql.query);
    if (!query) return { mode: "none" };
    return { mode: "graphql", query, variables: asString(graphql.variables) };
  }

  if (mode === "file") {
    const file = isRecord(raw.file) ? raw.file : {};
    return { mode: "file", src: asString(file.src) };
  }

  return { mode: "none" };
}

function normalizeScripts(raw: unknown): { listen: string; text: string }[] {
  if (!Array.isArray(raw)) return [];
  const out: { listen: string; text: string }[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    const listen = asString(item.listen).toLowerCase();
    if (listen !== "test" && listen !== "prerequest") continue;
    const script = isRecord(item.script) ? item.script : {};
    const exec = script.exec;
    const text = Array.isArray(exec)
      ? exec.map((line) => asString(line)).join("\n")
      : asString(exec);
    if (!text.trim()) continue;
    out.push({ listen, text: text.slice(0, MAX_SCRIPT_CHARS) });
  }
  return out;
}

function parseUrl(raw: unknown): {
  url: string;
  pathVariables: PostmanVariable[];
  droppedQuery: string[];
} {
  if (typeof raw === "string") {
    return { url: raw.trim(), pathVariables: [], droppedQuery: [] };
  }
  if (!isRecord(raw)) {
    return { url: "", pathVariables: [], droppedQuery: [] };
  }

  const pathVariables = normalizeVariables(raw.variable);
  let base = asString(raw.raw).trim();

  if (!base) {
    const protocol = asString(raw.protocol);
    const host = hostToString(raw.host);
    const pathRaw = Array.isArray(raw.path)
      ? raw.path.map((part) => asString(part)).join("/")
      : asString(raw.path);
    if (host) {
      base = `${protocol ? `${protocol}://` : ""}${host}${pathRaw ? `/${pathRaw}` : ""}`;
    } else if (pathRaw) {
      base = pathRaw;
    }
  }

  const queryIndex = base.indexOf("?");
  if (queryIndex !== -1) base = base.slice(0, queryIndex);

  const droppedQuery: string[] = [];
  if (Array.isArray(raw.query)) {
    const kept: string[] = [];
    for (const item of raw.query) {
      if (!isRecord(item)) continue;
      const key = asString(item.key);
      if (!key) continue;
      if (!isSegmentVariableEnabled(item)) {
        droppedQuery.push(key);
        continue;
      }
      kept.push(
        `${encodePreservingVariables(key)}=${encodePreservingVariables(asString(item.value))}`,
      );
    }
    if (kept.length > 0) base = `${base}?${kept.join("&")}`;
  }

  return {
    url: applyPathVariables(base, pathVariables),
    pathVariables,
    droppedQuery,
  };
}

function descriptionToText(raw: unknown): string {
  if (typeof raw === "string") return raw.trim();
  if (isRecord(raw)) return asString(raw.content).trim();
  return "";
}

function parseRequest(
  item: Record<string, unknown>,
  inheritedAuth: AuthSpec | null,
): ParsedRequest {
  const rawRequest = item.request;
  const source = isRecord(rawRequest) ? rawRequest : {};
  const { url, pathVariables, droppedQuery } = parseUrl(
    isRecord(rawRequest) ? source.url : rawRequest,
  );

  const ownAuth = parseAuth(source.auth);
  const auth = ownAuth ?? inheritedAuth;

  return {
    name: asString(item.name).trim(),
    method: (asString(source.method, "GET").trim() || "GET").toUpperCase(),
    url,
    headers: normalizeHeaders(source.header),
    body: parseRequestBody(source.body),
    auth,
    scripts: normalizeScripts(item.event),
    pathVariables,
    droppedQuery,
    description: descriptionToText(source.description) || descriptionToText(item.description),
  };
}

function detectEnvironmentExport(value: unknown): boolean {
  return isRecord(value) && Array.isArray(value.values) && !Array.isArray(value.item);
}

export function parsePostmanCollection(rawInput: string): CollectionParseResult {
  const input = rawInput.charCodeAt(0) === 0xfeff ? rawInput.slice(1) : rawInput;
  const empty: CollectionParseResult = {
    ok: false,
    name: "",
    schema: "",
    items: [],
    variables: [],
    folders: 0,
  };

  if (!input.trim()) {
    return {
      ...empty,
      error: "Paste a Postman collection JSON, open a .json file, or click Load Example.",
    };
  }

  const parsed = parseJsonInput(input);
  if (!parsed.ok) {
    return { ...empty, error: parsed.error, line: parsed.line, column: parsed.column };
  }

  let root = parsed.value;
  if (isRecord(root) && isRecord(root.collection)) {
    root = root.collection;
  }

  if (detectEnvironmentExport(root)) {
    return {
      ...empty,
      error:
        "That is a Postman environment export, not a collection. Paste it into the Environment panel instead.",
    };
  }

  if (!isRecord(root) || !Array.isArray(root.item)) {
    return {
      ...empty,
      error:
        "Not a Postman collection: expected a top-level 'item' array (Collection v2.0/v2.1 export).",
    };
  }

  const info = isRecord(root.info) ? root.info : {};
  const name = asString(info.name, "Postman collection");
  const schema = asString(info.schema);
  const collectionAuth = parseAuth(root.auth);
  const variables = normalizeVariables(root.variable);

  const items: FlatItem[] = [];
  let folders = 0;

  const walk = (
    list: unknown[],
    folderPath: string[],
    inheritedAuth: AuthSpec | null,
    depth: number,
  ) => {
    if (depth > MAX_DEPTH) return;
    for (const entry of list) {
      if (!isRecord(entry)) continue;

      if (Array.isArray(entry.item)) {
        folders += 1;
        const folderName = asString(entry.name, "Folder").trim() || "Folder";
        const folderAuth = parseAuth(entry.auth) ?? inheritedAuth;
        walk(entry.item, [...folderPath, folderName], folderAuth, depth + 1);
        continue;
      }

      if (entry.request === undefined) continue;
      items.push({ folderPath, request: parseRequest(entry, inheritedAuth) });
    }
  };

  walk(root.item, [], collectionAuth, 0);

  if (items.length === 0) {
    return {
      ...empty,
      error: "This collection contains 0 requests. Export it again with requests inside folders.",
    };
  }

  return { ok: true, name, schema, items, variables, folders };
}

export function parsePostmanEnvironment(rawInput: string): EnvironmentParseResult {
  const empty: EnvironmentParseResult = { ok: false, name: "", variables: [] };
  if (!rawInput.trim()) return { ...empty, error: "Environment JSON is empty." };

  const parsed = parseJsonInput(rawInput);
  if (!parsed.ok) return { ...empty, error: parsed.error };

  const root = parsed.value;
  if (!isRecord(root) || !Array.isArray(root.values)) {
    return {
      ...empty,
      error: "Not a Postman environment export: expected a top-level 'values' array.",
    };
  }

  return {
    ok: true,
    name: asString(root.name, "Environment").trim(),
    variables: normalizeVariables(root.values),
  };
}

function toFileSlug(value: string): string {
  const slug = value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return slug || "collection";
}

function toRequestName(value: string, fallback: string): string {
  const cleaned = value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[^A-Za-z0-9]+(.)?/g, (_, next: string | undefined) =>
      next ? next.toUpperCase() : "",
    )
    .replace(/^[0-9]+/, "");
  const base = cleaned || fallback;
  return base.slice(0, MAX_NAME_LENGTH) || "request";
}

function toEnvVariableName(raw: string): string {
  const cleaned = raw
    .replace(/[^A-Za-z0-9]+(.)?/g, (_, next: string | undefined) =>
      next ? next.toUpperCase() : "",
    )
    .replace(/^[0-9]+/, "");
  return (cleaned || "secret").slice(0, MAX_NAME_LENGTH);
}

function looksLikeSecret(key: string, value: string): boolean {
  if (SECRET_KEY_PATTERN.test(key)) return true;
  if (!value) return false;
  if (SECRET_VALUE_PATTERN.test(value)) return true;
  return value.length >= 40 && /\d/.test(value) && /[A-Za-z]/.test(value) && !/\s/.test(value);
}

/** Reads a quoted literal starting at `start` (which must index the quote character). */
function readQuoted(text: string, start: number): { value: string; end: number } | null {
  const quote = text[start];
  if (quote !== '"' && quote !== "'" && quote !== "`") return null;
  let out = "";
  let i = start + 1;
  while (i < text.length && i - start < 300) {
    const char = text[i];
    if (char === "\\") {
      const next = text[i + 1];
      if (next === undefined) break;
      out += next === "n" ? "\n" : next === "t" ? "\t" : next;
      i += 2;
      continue;
    }
    if (char === quote) return { value: out, end: i + 1 };
    out += char;
    i += 1;
  }
  return null;
}

function parseResponseJsonPath(expression: string): string | null {
  // Accepts `pm.response.json().a.b`, `pm.response.json()["a"].b`, `pm.response.json().a[0].id`.
  let rest = expression.trim();
  const prefix = "pm.response.json()";
  if (!rest.startsWith(prefix)) return null;
  rest = rest.slice(prefix.length);

  let jsonPath = "$";
  let i = 0;
  while (i < rest.length) {
    const char = rest[i];
    if (char === ".") {
      let end = i + 1;
      while (end < rest.length && /[A-Za-z0-9_$-]/.test(rest[end])) end += 1;
      const key = rest.slice(i + 1, end);
      if (!key) return null;
      jsonPath += `.${key}`;
      i = end;
      continue;
    }
    if (char === "[") {
      const close = rest.indexOf("]", i);
      if (close === -1) return null;
      const inner = rest.slice(i + 1, close).trim();
      if (/^\d+$/.test(inner)) {
        jsonPath += `[${inner}]`;
      } else if (inner.startsWith('"') || inner.startsWith("'")) {
        const key = inner.replace(/^["']|["']$/g, "");
        jsonPath += /^[A-Za-z_][A-Za-z0-9_]*$/.test(key) ? `.${key}` : `['${key}']`;
      } else {
        return null;
      }
      i = close + 1;
      continue;
    }
    // Anything else (method calls, operators) cannot be expressed as JSONPath.
    return null;
  }
  return jsonPath === "$" ? null : jsonPath;
}

interface ExtractedVariable {
  key: string;
  jsonPath?: string;
  header?: string;
  literal?: string;
}

function extractScriptVariables(script: string): ExtractedVariable[] {
  const out: ExtractedVariable[] = [];
  const markers = [
    "pm.environment.set(",
    "pm.collectionVariables.set(",
    "pm.variables.set(",
    "postman.setEnvironmentVariable(",
  ];

  for (const marker of markers) {
    let index = script.indexOf(marker);
    while (index !== -1 && out.length < 40) {
      const argStart = index + marker.length;
      let cursor = argStart;
      while (cursor < script.length && /\s/.test(script[cursor])) cursor += 1;
      const keyLiteral = readQuoted(script, cursor);
      if (!keyLiteral) {
        index = script.indexOf(marker, argStart);
        continue;
      }

      let valueCursor = keyLiteral.end;
      while (valueCursor < script.length && /\s/.test(script[valueCursor])) valueCursor += 1;
      if (script[valueCursor] !== ",") {
        index = script.indexOf(marker, argStart);
        continue;
      }
      valueCursor += 1;
      const lineEnd = script.indexOf("\n", valueCursor);
      let valueExpression = script.slice(valueCursor, lineEnd === -1 ? script.length : lineEnd);
      const closeParen = valueExpression.lastIndexOf(")");
      if (closeParen !== -1) valueExpression = valueExpression.slice(0, closeParen);
      valueExpression = valueExpression.trim().replace(/;$/, "").trim();

      const jsonPath = parseResponseJsonPath(valueExpression);
      if (jsonPath) {
        out.push({ key: keyLiteral.value, jsonPath });
      } else if (valueExpression.startsWith("pm.response.headers.get(")) {
        const open = valueExpression.indexOf("(");
        const quoted = readQuoted(valueExpression, open + 1);
        if (quoted) out.push({ key: keyLiteral.value, header: quoted.value });
      } else {
        const literal = readQuoted(valueExpression, 0);
        if (literal && literal.end >= valueExpression.length) {
          out.push({ key: keyLiteral.value, literal: literal.value });
        } else if (
          /^[\d."'`[]/.test(valueExpression) &&
          !/pm\.|response|request/.test(valueExpression)
        ) {
          out.push({ key: keyLiteral.value, literal: valueExpression });
        }
      }

      index = script.indexOf(marker, argStart);
    }
  }

  return out;
}

function extractTestNotes(script: string): string[] {
  const notes: string[] = [];
  let index = script.indexOf("pm.test(");
  while (index !== -1 && notes.length < 6) {
    const argStart = index + "pm.test(".length;
    let cursor = argStart;
    while (cursor < script.length && /\s/.test(script[cursor])) cursor += 1;
    const nameLiteral = readQuoted(script, cursor);
    if (!nameLiteral) {
      index = script.indexOf("pm.test(", argStart);
      continue;
    }
    const windowEnd = Math.min(script.length, nameLiteral.end + 400);
    const window = script.slice(nameLiteral.end, windowEnd);
    const statusMatch = /to\.have\.status\(\s*(\d{3})\s*\)/.exec(window);
    if (statusMatch) {
      notes.push(`expects status ${statusMatch[1]} — "${nameLiteral.value}"`);
    } else {
      notes.push(`"${nameLiteral.value}"`);
    }
    index = script.indexOf("pm.test(", argStart);
  }
  return notes;
}

const UNSUPPORTED_SCRIPT_MARKERS: { marker: string; note: string }[] = [
  {
    marker: "pm.sendRequest",
    note: "pm.sendRequest chains a second HTTP call; write it as its own request block.",
  },
  {
    marker: "pm.visualizer.set",
    note: "pm.visualizer templates have no .http equivalent; report the values instead.",
  },
  {
    marker: "pm.iterationData",
    note: "pm.iterationData comes from a Postman runner data file; use environment variables instead.",
  },
  {
    marker: "pm.execution",
    note: "pm.execution helpers depend on the Postman runtime and must be rewritten.",
  },
];

function systemVariableWarnings(text: string): { text: string; warnings: string[] } {
  const warnings: string[] = [];
  let output = text;

  if (output.includes("{{$randomInt}}")) {
    output = output.replace(/\{\{\$randomInt\}\}/g, "{{$randomInt 1 1000}}");
    warnings.push("{{$randomInt}} needs a range in REST Client; wrote {{$randomInt 1 1000}}.");
  }

  let index = output.indexOf("{{$");
  while (index !== -1) {
    const close = output.indexOf("}}", index);
    if (close === -1) break;
    const token = output.slice(index + 3, close).trim();
    const name = token.split(/\s+/)[0];
    if (name && !SUPPORTED_SYSTEM_VARIABLES.has(name)) {
      warnings.push(`{{$${name}}} is a Postman dynamic variable with no REST Client equivalent.`);
    }
    index = output.indexOf("{{$", close);
  }

  return { text: output, warnings };
}

function prettyJsonIfPossible(text: string, language: string): string {
  const looksJson = language === "json" || /^[[{]/.test(text.trim());
  if (!looksJson) return text;
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

interface EmitContext {
  options: ConvertOptions;
  publicVars: Map<string, string>;
  privateVars: Map<string, string>;
  warnings: string[];
  manualPorts: string[];
  droppedParams: string[];
  fileVariables: { from: string; key: string; reference: string; comment: string }[];
  secretRef: (name: string) => string;
  registerSecret: (key: string, value: string) => string;
}

function isPlaceholderReference(value: string): boolean {
  return value.includes("{{");
}

function buildEnvName(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned.slice(0, 32) || "dev";
}

function applyAuth(
  request: ParsedRequest,
  ctx: EmitContext,
): { headers: HttpHeader[]; query: string } {
  const auth = request.auth;
  if (!auth || auth.type === "none") return { headers: [], query: "" };

  if (auth.type === "bearer") {
    const token = auth.token.trim();
    if (!token) {
      ctx.warnings.push(
        `${request.method} ${request.url}: bearer auth has no token value; wrote a secret reference instead.`,
      );
      return {
        headers: [{ name: "Authorization", value: `Bearer ${ctx.secretRef("accessToken")}` }],
        query: "",
      };
    }
    if (isPlaceholderReference(token)) {
      return { headers: [{ name: "Authorization", value: `Bearer ${token}` }], query: "" };
    }
    return {
      headers: [
        { name: "Authorization", value: `Bearer ${ctx.registerSecret("accessToken", token)}` },
      ],
      query: "",
    };
  }

  if (auth.type === "basic") {
    const { username, password } = auth;
    if (!isPlaceholderReference(username) && !isPlaceholderReference(password)) {
      const encoded = base64(`${username}:${password}`);
      return {
        headers: [
          { name: "Authorization", value: `Basic ${ctx.registerSecret("basicAuth", encoded)}` },
        ],
        query: "",
      };
    }
    ctx.manualPorts.push(
      `${request.method} ${request.url}: basic auth uses variables, so compute it once with \`printf '%s' 'user:pass' | base64\` and set basicAuth.`,
    );
    return {
      headers: [{ name: "Authorization", value: `Basic ${ctx.secretRef("basicAuth")}` }],
      query: "",
    };
  }

  if (auth.type === "apikey") {
    const variableName = toEnvVariableName(auth.key);
    const value = isPlaceholderReference(auth.value)
      ? auth.value
      : ctx.registerSecret(variableName, auth.value);
    if (auth.in === "query") {
      const separator = request.url.includes("?") ? "&" : "?";
      return { headers: [], query: `${separator}${encodeURIComponent(auth.key)}=${value}` };
    }
    return { headers: [{ name: auth.key, value }], query: "" };
  }

  if (auth.type === "oauth2") {
    ctx.warnings.push(
      `${request.method} ${request.url}: Postman keeps OAuth2 tokens outside the collection, so the generated file references a token variable.`,
    );
    if (!ctx.privateVars.has("accessToken")) {
      ctx.privateVars.set("accessToken", "");
    }
    return {
      headers: [{ name: "Authorization", value: `Bearer ${ctx.secretRef("accessToken")}` }],
      query: "",
    };
  }

  ctx.manualPorts.push(
    `${request.method} ${request.url}: "${auth.label}" auth has no REST Client directive; port it by hand.`,
  );
  return { headers: [], query: "" };
}

function base64(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function renderBody(request: ParsedRequest, ctx: EmitContext): string[] {
  const body = request.body;
  if (body.mode === "none") return [];

  if (body.mode === "raw") {
    const text = ctx.options.prettyJson
      ? prettyJsonIfPossible(body.text, body.language)
      : body.text;
    return [text];
  }

  if (body.mode === "urlencoded") {
    const pairs = body.fields
      .filter((field) => field.enabled)
      .map(
        (field) =>
          `${encodePreservingVariables(field.key)}=${encodePreservingVariables(field.value)}`,
      );
    if (pairs.length === 0) return [];
    return [pairs[0], ...pairs.slice(1).map((pair) => `&${pair}`)];
  }

  if (body.mode === "formdata") {
    const lines: string[] = [];
    for (const field of body.fields) {
      if (!field.enabled) continue;
      lines.push(`--${MULTIPART_BOUNDARY}`);
      if (field.type === "file") {
        const fileName = (field.src ?? "").split(/[\\/]/).pop() || `${field.key}.bin`;
        lines.push(`Content-Disposition: form-data; name="${field.key}"; filename="${fileName}"`);
        lines.push("Content-Type: application/octet-stream");
        lines.push("");
        lines.push(`< ./${fileName}`);
        ctx.manualPorts.push(
          `${request.method} ${request.url}: upload "${field.key}" points at ./${fileName}; copy the real file next to the .http file.`,
        );
      } else {
        lines.push(`Content-Disposition: form-data; name="${field.key}"`);
        lines.push("");
        lines.push(field.value);
      }
    }
    if (lines.length === 0) return [];
    lines.push(`--${MULTIPART_BOUNDARY}--`);
    return lines;
  }

  if (body.mode === "graphql") {
    let variables = body.variables.trim();
    if (variables) {
      try {
        variables = JSON.stringify(JSON.parse(variables), null, 2);
      } catch {
        // Keep the raw variables text; it may contain variables Postman never validated.
      }
    }
    return variables ? [body.query, "", variables] : [body.query];
  }

  const fileName = body.src.split(/[\\/]/).pop() || "payload.bin";
  ctx.manualPorts.push(
    `${request.method} ${request.url}: binary body points at ./${fileName}; copy the file next to the .http file.`,
  );
  return [`< ./${fileName}`];
}

function renderRequest(request: ParsedRequest, requestName: string, ctx: EmitContext): string[] {
  const lines: string[] = [];

  const testEvents = request.scripts.filter((script) => script.listen === "test");
  for (const event of testEvents) {
    for (const note of extractTestNotes(event.text)) {
      // A plain comment, not # @note: @note makes REST Client ask for confirmation on every send.
      lines.push(`# Postman test ${note}`);
    }
  }

  lines.push(`# @name ${requestName}`);

  const authResult = applyAuth(request, ctx);
  lines.push(`${request.method} ${request.url}${authResult.query}`);

  const headers: HttpHeader[] = [...request.headers];

  for (const header of authResult.headers) {
    if (!headers.some((existing) => existing.name.toLowerCase() === header.name.toLowerCase())) {
      headers.push(header);
    }
  }

  const bodyLines = renderBody(request, ctx);

  if (request.body.mode === "formdata" && bodyLines.length > 0) {
    const contentTypeIndex = headers.findIndex(
      (header) => header.name.toLowerCase() === "content-type",
    );
    const contentType = `multipart/form-data; boundary=${MULTIPART_BOUNDARY}`;
    if (contentTypeIndex === -1) {
      headers.push({ name: "Content-Type", value: contentType });
    } else if (!headers[contentTypeIndex].value.includes(MULTIPART_BOUNDARY)) {
      headers[contentTypeIndex] = { name: headers[contentTypeIndex].name, value: contentType };
    }
  }

  if (request.body.mode === "graphql") {
    if (!headers.some((header) => header.name.toLowerCase() === "x-request-type")) {
      headers.push({ name: "X-Request-Type", value: "GraphQL" });
    }
    if (!headers.some((header) => header.name.toLowerCase() === "content-type")) {
      headers.push({ name: "Content-Type", value: "application/json" });
    }
  }

  if (
    request.body.mode === "raw" &&
    !headers.some((header) => header.name.toLowerCase() === "content-type")
  ) {
    const language = request.body.language;
    const inferred =
      language === "json"
        ? "application/json"
        : language === "xml"
          ? "application/xml"
          : language === "html"
            ? "text/html"
            : language === "javascript"
              ? "application/javascript"
              : "";
    if (inferred) headers.push({ name: "Content-Type", value: inferred });
  }

  if (
    request.body.mode === "urlencoded" &&
    !headers.some((header) => header.name.toLowerCase() === "content-type")
  ) {
    headers.push({ name: "Content-Type", value: "application/x-www-form-urlencoded" });
  }

  for (const header of headers) {
    lines.push(`${header.name}: ${header.value}`);
  }

  if (bodyLines.length > 0) {
    lines.push("");
    lines.push(...bodyLines);
  }

  return lines;
}

function renderReport(
  collectionName: string,
  schema: string,
  envName: string,
  ctx: EmitContext,
  summary: ConversionSummary,
): string {
  const lines: string[] = [];
  lines.push("Conversion report");
  lines.push("=================");
  lines.push(`Collection: "${collectionName}"${schema ? ` (${schema.split("/").pop()})` : ""}`);
  lines.push(`Environment: ${envName}`);
  lines.push(
    `Requests: ${summary.requests} · Folders: ${summary.folders} · Public vars: ${summary.publicVars} · Private vars: ${summary.privateVars}`,
  );
  lines.push("");
  lines.push("Before you commit");
  lines.push("-----------------");
  lines.push("Keep generated secrets out of Git:");
  lines.push('  echo "http-client.private.env.json" >> .gitignore');
  lines.push('  echo ".env" >> .gitignore');
  lines.push("");
  lines.push(
    "VS Code REST Client reads environments from settings.json, not http-client.env.json.",
  );
  lines.push("Paste the settings.json tab into your User or Workspace settings.");
  lines.push(
    "JetBrains and Visual Studio read http-client.env.json plus http-client.private.env.json.",
  );
  lines.push("");

  if (summary.privateVars > 0) {
    lines.push(`Secrets written to http-client.private.env.json (${summary.privateVars})`);
    lines.push("-----------------------------------------------------------");
    for (const key of ctx.privateVars.keys()) lines.push(`  - ${key}`);
    lines.push("");
  }

  if (summary.missingVars > 0) {
    lines.push("Referenced but undefined variables");
    lines.push("----------------------------------");
    for (const key of ctx.publicVars.keys()) {
      if (ctx.publicVars.get(key) !== "") continue;
      lines.push(`  - {{${key}}} was added with an empty value; fill it in before sending.`);
    }
    lines.push("");
  }

  if (ctx.droppedParams.length > 0) {
    lines.push(`Disabled query parameters dropped (${ctx.droppedParams.length})`);
    lines.push("------------------------------------------");
    for (const item of ctx.droppedParams.slice(0, 40)) lines.push(`  - ${item}`);
    lines.push("");
  }

  if (ctx.manualPorts.length > 0) {
    lines.push(`Needs a manual port (${ctx.manualPorts.length})`);
    lines.push("----------------------------");
    for (const item of ctx.manualPorts.slice(0, 60)) lines.push(`  - ${item}`);
    lines.push("");
  }

  const uniqueWarnings = [...new Set(ctx.warnings)].slice(0, 60);
  if (uniqueWarnings.length > 0) {
    lines.push(`Warnings (${uniqueWarnings.length})`);
    lines.push("----------");
    for (const item of uniqueWarnings) lines.push(`  - ${item}`);
    lines.push("");
  }

  if (ctx.fileVariables.length > 0) {
    lines.push("Response values wired into variables");
    lines.push("------------------------------------");
    for (const variable of ctx.fileVariables) {
      lines.push(`  - @${variable.key} = ${variable.reference}`);
    }
    lines.push("");
  }

  lines.push("Not converted automatically");
  lines.push("---------------------------");
  lines.push("  - Postman tests become # @note comments; REST Client has no assertion runtime.");
  lines.push(
    "  - Pre-request scripts run inside Postman only; anything they compute must be a variable.",
  );
  lines.push("  - Collection-level auth is applied to every request that inherits it.");
  return `${lines.join("\n")}\n`;
}

function uniqueName(base: string, used: Set<string>): string {
  if (!used.has(base)) {
    used.add(base);
    return base;
  }
  let counter = 2;
  while (used.has(`${base}${counter}`)) counter += 1;
  const next = `${base}${counter}`;
  used.add(next);
  return next;
}

export function convertCollection(
  rawCollection: string,
  rawEnvironment: string,
  options: ConvertOptions = DEFAULT_OPTIONS,
): ConversionResult {
  const parsed = parsePostmanCollection(rawCollection);
  if (!parsed.ok) {
    return {
      ok: false,
      error: parsed.error ?? "Could not parse the collection.",
      line: parsed.line,
      column: parsed.column,
    };
  }

  let envVariables: PostmanVariable[] = [];
  if (rawEnvironment.trim()) {
    const env = parsePostmanEnvironment(rawEnvironment);
    if (!env.ok) {
      return { ok: false, error: env.error ?? "Could not parse the environment." };
    }
    envVariables = env.variables.filter((variable) => variable.enabled);
  }

  const envName = buildEnvName(options.envName);
  const publicVars = new Map<string, string>();
  const privateVars = new Map<string, string>();

  const registerVariable = (key: string, value: string) => {
    if (!key) return;
    if (looksLikeSecret(key, value)) {
      privateVars.set(key, value);
      publicVars.delete(key);
    } else if (!privateVars.has(key)) {
      publicVars.set(key, value);
    }
  };

  for (const variable of parsed.variables) {
    if (variable.enabled) registerVariable(variable.key, variable.value);
  }
  for (const variable of envVariables) registerVariable(variable.key, variable.value);

  for (const item of parsed.items) {
    for (const variable of item.request.pathVariables) {
      if (!variable.key) continue;
      if (!publicVars.has(variable.key) && !privateVars.has(variable.key)) {
        registerVariable(variable.key, variable.value);
      }
    }
  }

  // A single shared host makes environment switching a one-line change.
  let sharedOrigin = "";
  if (options.unifyBaseUrl) {
    const origins: string[] = [];
    for (const item of parsed.items) {
      const match = /^(https?:\/\/[^/?#]+)/i.exec(item.request.url);
      if (match) origins.push(match[1]);
    }
    if (origins.length > 1) {
      const counts = new Map<string, number>();
      for (const origin of origins) counts.set(origin, (counts.get(origin) ?? 0) + 1);
      let best = "";
      let bestCount = 0;
      for (const [origin, count] of counts) {
        if (count > bestCount) {
          best = origin;
          bestCount = count;
        }
      }
      if (bestCount > 1) sharedOrigin = best;
    }
  }

  let baseHost = publicVars.get("baseUrl") ?? privateVars.get("baseUrl") ?? "";
  if (!baseHost && sharedOrigin) {
    publicVars.set("baseUrl", sharedOrigin);
    baseHost = sharedOrigin;
  }
  const baseUrlVariable = baseHost ? "baseUrl" : "";

  const usedNames = new Set<string>();
  const blocks: string[] = [];
  const fileVariables: EmitContext["fileVariables"] = [];
  const manualPorts: string[] = [];
  const droppedParams: string[] = [];
  const warnings: string[] = [];

  const resolvedNames: string[] = [];
  for (const item of parsed.items) {
    const fallback = `${item.request.method.toLowerCase()}Request`;
    resolvedNames.push(uniqueName(toRequestName(item.request.name, fallback), usedNames));
  }

  const ctx: EmitContext = {
    options,
    publicVars,
    privateVars,
    warnings,
    manualPorts,
    droppedParams,
    fileVariables,
    secretRef: (name: string) => {
      if (!privateVars.has(name)) privateVars.set(name, "");
      return options.secretsViaDotenv ? `{{$dotenv ${envVariableKey(name)}}}` : `{{${name}}}`;
    },
    registerSecret: (name: string, value: string) => {
      privateVars.set(name, value);
      return options.secretsViaDotenv ? `{{$dotenv ${envVariableKey(name)}}}` : `{{${name}}}`;
    },
  };

  parsed.items.forEach((item, index) => {
    const request = item.request;
    let requestUrl = request.url;

    if (baseUrlVariable && baseHost && requestUrl.startsWith(baseHost)) {
      requestUrl = `{{${baseUrlVariable}}}${requestUrl.slice(baseHost.length)}`;
    }

    const normalized: ParsedRequest = { ...request, url: requestUrl };
    const requestName = resolvedNames[index];

    const blockLines: string[] = [];
    const heading = [...item.folderPath, normalized.name || requestName]
      .filter(Boolean)
      .join(" / ");
    blockLines.push(`### ${heading}`);
    blockLines.push(...renderRequest(normalized, requestName, ctx));

    const extracted: string[] = [];
    if (options.extractScriptVars) {
      for (const script of normalized.scripts) {
        for (const variable of extractScriptVariables(script.text)) {
          if (variable.jsonPath) {
            const reference = `{{${requestName}.response.body.${variable.jsonPath}}}`;
            extracted.push(`@${variable.key} = ${reference}`);
            fileVariables.push({
              from: requestName,
              key: variable.key,
              reference,
              comment: "body",
            });
          } else if (variable.header) {
            const reference = `{{${requestName}.response.headers.${variable.header}}}`;
            extracted.push(`@${variable.key} = ${reference}`);
            fileVariables.push({
              from: requestName,
              key: variable.key,
              reference,
              comment: "header",
            });
          } else if (variable.literal !== undefined) {
            registerVariable(variable.key, variable.literal);
          }
        }
      }
    }

    for (const script of normalized.scripts) {
      for (const marker of UNSUPPORTED_SCRIPT_MARKERS) {
        if (script.text.includes(marker.marker)) {
          manualPorts.push(
            `${normalized.method} ${normalized.url} (${requestName}): ${marker.note}`,
          );
        }
      }
    }

    for (const key of normalized.droppedQuery) {
      droppedParams.push(`${normalized.method} ${normalized.url}?${key}`);
    }

    blocks.push(blockLines.join("\n").trimEnd());

    if (extracted.length > 0) {
      blocks.push(
        `###\n\n# Values extracted from the ${requestName} response above\n${[...new Set(extracted)].join("\n")}`,
      );
    }
  });

  // Postman dynamic variables that REST Client spells differently are rewritten once, here.
  const systemResult = systemVariableWarnings(blocks.join("\n\n"));
  ctx.warnings.push(...systemResult.warnings);

  // Any {{var}} still referenced but undefined becomes a visible empty environment entry.
  const body = systemResult.text;
  const undefinedVars = new Set<string>();
  let scanIndex = body.indexOf("{{");
  while (scanIndex !== -1) {
    const close = body.indexOf("}}", scanIndex);
    if (close === -1) break;
    const token = body.slice(scanIndex + 2, close).trim();
    if (token && !token.startsWith("$") && !token.includes(".response.") && !token.includes(" ")) {
      if (!publicVars.has(token) && !privateVars.has(token)) undefinedVars.add(token);
    }
    scanIndex = body.indexOf("{{", close);
  }
  for (const key of undefinedVars) {
    if (!publicVars.has(key) && !privateVars.has(key)) publicVars.set(key, "");
  }

  const headerLines: string[] = [];
  headerLines.push(`# Converted from the Postman collection "${parsed.name}".`);
  headerLines.push(
    `# ${parsed.items.length} request${parsed.items.length === 1 ? "" : "s"} in ${parsed.folders} folder${parsed.folders === 1 ? "" : "s"}. Open with the VS Code REST Client extension.`,
  );
  headerLines.push("#");
  headerLines.push('# Run a request: click "Send Request" above it, or press Ctrl+Alt+R.');
  headerLines.push("# Switch environments: Ctrl+Alt+E (variables come from settings.json).");

  const httpContent = `${headerLines.join("\n")}\n\n${body}\n`;

  const publicEnvContent = `${JSON.stringify({ [envName]: Object.fromEntries(publicVars) }, null, 2)}\n`;
  const privateEnvContent = `${JSON.stringify({ [envName]: Object.fromEntries(privateVars) }, null, 2)}\n`;

  const settingsContent = `${JSON.stringify(
    { "rest-client.environmentVariables": { [envName]: Object.fromEntries(publicVars) } },
    null,
    2,
  )}\n`;

  const dotenvContent = `${[...privateVars.entries()]
    .map(([key, value]) => `${envVariableKey(key)}=${value}`)
    .join("\n")}\n`;

  const summary: ConversionSummary = {
    requests: parsed.items.length,
    folders: parsed.folders,
    publicVars: publicVars.size,
    privateVars: privateVars.size,
    manualPorts: manualPorts.length,
    droppedParams: droppedParams.length,
    missingVars:
      [...publicVars.values()].filter((value) => value === "").length +
      [...privateVars.values()].filter((value) => value === "").length,
  };

  const reportContent = renderReport(parsed.name, parsed.schema, envName, ctx, summary);
  const fileBase = toFileSlug(parsed.name);

  return {
    ok: true,
    summary,
    files: [
      { fileName: `${fileBase}.http`, language: "http", content: httpContent },
      { fileName: "http-client.env.json", language: "json", content: publicEnvContent },
      { fileName: "http-client.private.env.json", language: "json", content: privateEnvContent },
      { fileName: "settings.json", language: "json", content: settingsContent },
      { fileName: ".env", language: "text", content: dotenvContent },
      { fileName: "conversion-report.txt", language: "text", content: reportContent },
    ],
  };
}

/** Uppercases secret names for .env / $dotenv, which conventionally use SCREAMING_SNAKE_CASE. */
function envVariableKey(name: string): string {
  const snake = name
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toUpperCase();
  return snake || "SECRET";
}

export const SAMPLE_ENVIRONMENT = JSON.stringify(
  {
    id: "f3a1c2d4-sample-environment",
    name: "Staging",
    values: [
      { key: "baseUrl", value: "https://api.example.com", enabled: true, type: "default" },
      {
        key: "accessToken",
        value: "eyJhbGciOiJIUzI1NiJ9.staging-sample-token",
        enabled: true,
        type: "secret",
      },
      { key: "tenantId", value: "acme-eu", enabled: true, type: "default" },
      { key: "legacyKey", value: "sk_sample_disabled_value", enabled: false, type: "secret" },
    ],
    _postman_variable_scope: "environment",
  },
  null,
  2,
);

export const SAMPLE_COLLECTION = JSON.stringify(
  {
    info: {
      _postman_id: "8c1c2e64-0000-4000-8000-sample00001",
      name: "Acme Orders API",
      description: "Sample collection used by the converter example.",
      schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json",
    },
    auth: {
      type: "bearer",
      bearer: [{ key: "token", value: "{{accessToken}}", type: "string" }],
    },
    variable: [
      { key: "tenantId", value: "acme-eu" },
      { key: "apiVersion", value: "v1" },
    ],
    item: [
      {
        name: "Auth",
        item: [
          {
            name: "Login",
            event: [
              {
                listen: "test",
                script: {
                  type: "text/javascript",
                  exec: [
                    'pm.test("Status code is 200", function () {',
                    "    pm.response.to.have.status(200);",
                    "});",
                    'pm.test("Login returns a token", function () {',
                    "    pm.expect(pm.response.json().token).to.be.a('string');",
                    "});",
                    'pm.environment.set("accessToken", pm.response.json().token);',
                  ],
                },
              },
            ],
            request: {
              method: "POST",
              header: [{ key: "Content-Type", value: "application/x-www-form-urlencoded" }],
              auth: { type: "noauth" },
              body: {
                mode: "urlencoded",
                urlencoded: [
                  { key: "email", value: "ada@example.com", type: "text" },
                  { key: "password", value: "correct horse battery staple", type: "text" },
                  { key: "grant_type", value: "password", type: "text" },
                ],
              },
              url: {
                raw: "https://api.example.com/v1/auth/login",
                protocol: "https",
                host: ["api", "example", "com"],
                path: ["v1", "auth", "login"],
              },
            },
          },
          {
            name: "Get current user",
            request: {
              method: "GET",
              header: [{ key: "Accept", value: "application/json" }],
              url: {
                raw: "https://api.example.com/v1/me?include=tenant",
                protocol: "https",
                host: ["api", "example", "com"],
                path: ["v1", "me"],
                query: [{ key: "include", value: "tenant" }],
              },
            },
          },
        ],
      },
      {
        name: "Orders",
        item: [
          {
            name: "Create order",
            request: {
              method: "POST",
              header: [
                { key: "Content-Type", value: "application/json" },
                { key: "X-Request-Id", value: "{{$guid}}" },
                { key: "X-Debug-Mode", value: "true", disabled: true },
              ],
              body: {
                mode: "raw",
                raw: '{"customer":"Ada Lovelace","note":"Deliver to café ☕","items":[{"sku":"SKU-1","qty":2}],"coupon":"QA-REPRO"}',
                options: { raw: { language: "json" } },
              },
              url: {
                raw: "https://api.example.com/v1/orders?include=items&verbose=true",
                protocol: "https",
                host: ["api", "example", "com"],
                path: ["v1", "orders"],
                query: [
                  { key: "include", value: "items" },
                  { key: "verbose", value: "true", disabled: true },
                ],
              },
            },
          },
          {
            name: "Attach receipt",
            request: {
              method: "POST",
              header: [],
              body: {
                mode: "formdata",
                formdata: [
                  { key: "title", value: "December rent receipt", type: "text" },
                  {
                    key: "receipt",
                    type: "file",
                    src: "/Users/ada/Downloads/receipt.png",
                  },
                ],
              },
              url: {
                raw: "https://api.example.com/v1/orders/:orderId/receipts",
                protocol: "https",
                host: ["api", "example", "com"],
                path: ["v1", "orders", ":orderId", "receipts"],
                variable: [{ key: "orderId", value: "ord_1001" }],
              },
            },
          },
          {
            name: "Order summary",
            request: {
              method: "POST",
              header: [{ key: "Content-Type", value: "application/json" }],
              body: {
                mode: "graphql",
                graphql: {
                  query:
                    "query OrderSummary($id: ID!, $tenant: String!) {\n  order(id: $id, tenant: $tenant) {\n    id\n    total {\n      amount\n      currency\n    }\n  }\n}",
                  variables: '{"id":"ord_1001","tenant":"acme-eu"}',
                },
              },
              url: {
                raw: "https://api.example.com/graphql",
                protocol: "https",
                host: ["api", "example", "com"],
                path: ["graphql"],
              },
            },
          },
        ],
      },
    ],
  },
  null,
  2,
);
