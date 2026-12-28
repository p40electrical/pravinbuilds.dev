import {
  COMPUTE_TYPES,
  DEFAULT_COMPUTE_TYPE,
  DEFAULT_RUNTIME_TAG,
  DEFAULT_TIMEOUT_MINUTES,
  MAX_CONFIG_CHARS,
  MAX_PROJECTS,
  MAX_TIMEOUT_MINUTES,
  MICROVM_COMPUTE_TIERS,
  MICROVM_ENV_TYPE,
  MICROVM_IMAGE_PREFIX,
  MICROVM_IMAGE_REPO,
  MIN_TIMEOUT_MINUTES,
  type MicrovmComputeTier,
  RULE_COUNT,
  RULE_DEFINITIONS,
  SUPPORTED_REGION_CODES,
  SUPPORTED_REGIONS,
  SUPPORTED_RUNTIME_TAGS,
} from "./constants";

export * from "./constants";

export interface AnalyzeRequest {
  config: string;
  projectName?: string;
  computeType?: string;
  runtimeTag?: string;
  region?: string;
}

export interface RuleCheck {
  number: number;
  id: string;
  title: string;
  status: "pass" | "fail";
  found: string;
  fix?: string;
  line?: number;
}

export interface MigrationChange {
  field: string;
  from: string;
  to: string;
}

export interface DetectedSettings {
  environmentType: string;
  computeType: string;
  image: string;
  timeout: string;
  cacheType: string;
}

export interface AnalyzedProject {
  label: string;
  format: string;
  name: string;
  line?: number;
  verdict: "ready" | "blocked";
  failedRules: number;
  passedRules: number;
  checks: RuleCheck[];
  warnings: string[];
  changes: MigrationChange[];
  placeholders: string[];
  computeType: string;
  runtimeTag: string;
  timeoutInMinutes: number;
  detected: DetectedSettings;
  migratedPayload: Record<string, unknown>;
  fileName: string;
  cliCommand: string;
}

export interface AnalyzeStats {
  projects: number;
  ready: number;
  blocked: number;
  rulesFailed: number;
  rulesPassed: number;
  warnings: number;
  placeholders: number;
}

export interface AnalyzeSuccess {
  ok: true;
  formatSummary: string;
  projects: AnalyzedProject[];
  reportText: string;
  migratedJsonText: string;
  cliText: string;
  stats: AnalyzeStats;
}

export interface AnalyzeFailure {
  ok: false;
  error: string;
  line?: number;
  column?: number;
}

export type AnalyzeResult = AnalyzeSuccess | AnalyzeFailure;

/* ------------------------------------------------------------------ */
/* Shared helpers                                                      */
/* ------------------------------------------------------------------ */

function truncateText(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 3)}...`;
}

function makePlaceholder(inner: string): string {
  const clean = inner.replace(/[<>]/g, "").replace(/\s+/g, " ").trim();
  return `<REPLACE:${truncateText(clean || "value", 80)}>`;
}

function isPlaceholder(value: string): boolean {
  return value.startsWith("<REPLACE:");
}

function collectPlaceholders(value: unknown, found: Set<string>): void {
  if (typeof value === "string") {
    const matches = value.match(/<REPLACE:[^>]*>/g);
    if (matches) for (const match of matches) found.add(match);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectPlaceholders(item, found);
    return;
  }
  if (value && typeof value === "object") {
    for (const item of Object.values(value as Record<string, unknown>)) {
      collectPlaceholders(item, found);
    }
  }
}

function normalizeKey(key: string): string {
  return key.replace(/[_-]/g, "").toLowerCase();
}

function fieldsOf(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    out[normalizeKey(key)] = item;
  }
  return out;
}

function isIntrinsicObject(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const keys = Object.keys(value as Record<string, unknown>);
  if (keys.length !== 1) return false;
  return keys[0] === "Ref" || keys[0].startsWith("Fn::");
}

function intrinsicPlaceholder(value: Record<string, unknown>): string {
  const key = Object.keys(value)[0];
  const inner = value[key];
  if (key === "Ref") return makePlaceholder(`Ref ${String(inner)}`);
  if (key === "Fn::GetAtt") {
    const parts = Array.isArray(inner) ? inner.map(String) : String(inner).split(".");
    return makePlaceholder(`GetAtt ${parts.join(".")}`);
  }
  if (key === "Fn::Sub") {
    const text = typeof inner === "string" ? inner : JSON.stringify(inner);
    return makePlaceholder(`Sub ${text}`);
  }
  if (key === "Fn::Join") {
    return makePlaceholder(`Join ${JSON.stringify(inner)}`);
  }
  return makePlaceholder(`${key.replace(/^Fn::/, "")} ${JSON.stringify(inner)}`);
}

function coerceStringValue(value: unknown): string | undefined {
  if (value === null || value === undefined) return undefined;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return undefined;
    if (/^![A-Za-z]/.test(trimmed)) return makePlaceholder(trimmed.slice(1));
    return trimmed;
  }
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (isIntrinsicObject(value)) return intrinsicPlaceholder(value as Record<string, unknown>);
  return undefined;
}

function coerceBooleanValue(value: unknown): boolean | undefined {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const lower = value.trim().toLowerCase();
    if (lower === "true") return true;
    if (lower === "false") return false;
  }
  return undefined;
}

function coerceNumberValue(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && /^\s*-?\d+(?:\.\d+)?\s*$/.test(value)) {
    return Number(value.trim());
  }
  return undefined;
}

function sanitizeDeep(value: unknown): unknown {
  if (typeof value === "string") {
    if (/^![A-Za-z]/.test(value.trim())) return makePlaceholder(value.trim().slice(1));
    return value;
  }
  if (Array.isArray(value)) return value.map((item) => sanitizeDeep(item));
  if (isIntrinsicObject(value)) return intrinsicPlaceholder(value as Record<string, unknown>);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      out[key] = sanitizeDeep(item);
    }
    return out;
  }
  return value;
}

function nonEmpty(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === "string") return value.trim().length > 0;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === "object") return Object.keys(value as Record<string, unknown>).length > 0;
  return true;
}

export function isComputeTier(value: string): boolean {
  return COMPUTE_TYPES.includes(value);
}

export function isRuntimeTag(value: string): boolean {
  return (SUPPORTED_RUNTIME_TAGS as readonly string[]).includes(value);
}

export function imageTagOf(image: string): string | undefined {
  const trimmed = image.trim();
  if (!trimmed || trimmed.includes("@")) return undefined;
  const slash = trimmed.lastIndexOf("/");
  const colon = trimmed.lastIndexOf(":");
  if (colon <= slash) return undefined;
  return trimmed.slice(colon + 1);
}

function shellQuote(value: string): string {
  if (/^[A-Za-z0-9_./:@%+=,-]+$/.test(value)) return value;
  return `'${value.replace(/'/g, "'\\''")}'`;
}

/* ------------------------------------------------------------------ */
/* YAML subset parser for CloudFormation templates                     */
/* ------------------------------------------------------------------ */

class YamlParseError extends Error {
  line: number;
  constructor(message: string, line: number) {
    super(message);
    this.line = line;
  }
}

interface YamlSourceLine {
  indent: number;
  text: string;
  line: number;
}

interface YamlBlockResult {
  value: unknown;
  next: number;
}

function stripYamlComment(raw: string): string {
  let quote: string | null = null;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (quote) {
      if (quote === '"' && ch === "\\") {
        i++;
        continue;
      }
      if (ch === quote) {
        if (quote === "'" && raw[i + 1] === "'") {
          i++;
          continue;
        }
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === "#" && (i === 0 || /\s/.test(raw[i - 1]))) return raw.slice(0, i);
  }
  return raw;
}

function splitYamlKeyValue(text: string): { key: string; rest: string } | null {
  let quote: string | null = null;
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (quote === '"' && ch === "\\") {
        i++;
        continue;
      }
      if (ch === quote) {
        if (quote === "'" && text[i + 1] === "'") {
          i++;
          continue;
        }
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === "[" || ch === "{") {
      depth++;
      continue;
    }
    if (ch === "]" || ch === "}") {
      depth--;
      continue;
    }
    if (ch === ":" && depth <= 0) {
      const nextChar = text[i + 1];
      if (nextChar === undefined || nextChar === " " || nextChar === "\t") {
        const key = text.slice(0, i).trim();
        if (!key) return null;
        return { key, rest: text.slice(i + 1) };
      }
    }
  }
  return null;
}

function splitTopLevel(text: string, separator: string): string[] {
  const parts: string[] = [];
  let current = "";
  let quote: string | null = null;
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      current += ch;
      if (quote === '"' && ch === "\\" && i + 1 < text.length) {
        current += text[++i];
        continue;
      }
      if (ch === quote) {
        if (quote === "'" && text[i + 1] === "'") {
          current += text[++i];
        } else {
          quote = null;
        }
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === "[" || ch === "{") depth++;
    if (ch === "]" || ch === "}") depth--;
    if (ch === separator && depth === 0) {
      parts.push(current);
      current = "";
      continue;
    }
    current += ch;
  }
  parts.push(current);
  return parts;
}

function unescapeYamlDouble(inner: string, line: number): string {
  let out = "";
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (ch !== "\\") {
      out += ch;
      continue;
    }
    const next = inner[i + 1];
    if (next === undefined) throw new YamlParseError("Unterminated escape in string.", line);
    if (next === "n") out += "\n";
    else if (next === "t") out += "\t";
    else if (next === "r") out += "\r";
    else if (next === '"') out += '"';
    else if (next === "\\") out += "\\";
    else if (next === "/") out += "/";
    else out += next;
    i++;
  }
  return out;
}

function hasClosingDoubleQuote(text: string): boolean {
  if (!text.endsWith('"')) return false;
  let backslashes = 0;
  for (let i = text.length - 2; i >= 0 && text[i] === "\\"; i--) backslashes++;
  return backslashes % 2 === 0;
}

function parseYamlFlow(text: string, line: number): unknown {
  if (text.startsWith("[")) {
    if (!text.endsWith("]")) {
      throw new YamlParseError("Unterminated flow sequence; expected ] on the same line.", line);
    }
    const inner = text.slice(1, -1).trim();
    if (!inner) return [];
    const parts = splitTopLevel(inner, ",").map((part) => part.trim());
    if (parts.some((part) => part.length === 0)) {
      throw new YamlParseError("Empty item in flow sequence.", line);
    }
    return parts.map((part) => parseYamlScalar(part, line));
  }
  if (!text.endsWith("}")) {
    throw new YamlParseError("Unterminated flow mapping; expected } on the same line.", line);
  }
  const inner = text.slice(1, -1).trim();
  if (!inner) return {};
  const out: Record<string, unknown> = {};
  for (const part of splitTopLevel(inner, ",")) {
    const trimmed = part.trim();
    if (!trimmed) throw new YamlParseError("Empty item in flow mapping.", line);
    const pair = splitYamlKeyValue(trimmed);
    if (!pair) throw new YamlParseError("Flow mapping item is missing a key: value pair.", line);
    const key = String(parseYamlScalar(pair.key.trim(), line));
    const rest = pair.rest.trim();
    out[key] = rest ? parseYamlScalar(rest, line) : null;
  }
  return out;
}

function parseYamlScalar(raw: string, line: number): unknown {
  const text = raw.trim();
  if (text.startsWith("[") || text.startsWith("{")) return parseYamlFlow(text, line);
  if (text.startsWith('"')) {
    if (!hasClosingDoubleQuote(text) || text.length < 2) {
      throw new YamlParseError("Unterminated double-quoted string.", line);
    }
    return unescapeYamlDouble(text.slice(1, -1), line);
  }
  if (text.startsWith("'")) {
    if (text.length < 2 || !text.endsWith("'")) {
      throw new YamlParseError("Unterminated single-quoted string.", line);
    }
    return text.slice(1, -1).replace(/''/g, "'");
  }
  if (text.startsWith("!")) {
    const match = /^(![A-Za-z:]+)\s*(.*)$/.exec(text);
    if (match) {
      const tag = match[1];
      let rest = match[2].trim();
      if (rest.startsWith('"') && hasClosingDoubleQuote(rest) && rest.length >= 2) {
        rest = unescapeYamlDouble(rest.slice(1, -1), line);
      } else if (rest.startsWith("'") && rest.endsWith("'") && rest.length >= 2) {
        rest = rest.slice(1, -1).replace(/''/g, "'");
      }
      return rest ? `${tag} ${rest}` : tag;
    }
  }
  if (/^(null|~)$/i.test(text)) return null;
  if (/^(true|false)$/i.test(text)) return text.toLowerCase() === "true";
  if (/^[-+]?\d+$/.test(text)) return Number(text);
  if (/^[-+]?(?:\d+\.\d*|\.\d+)(?:[eE][-+]?\d+)?$/.test(text)) return Number(text);
  return text;
}

function readYamlBlockScalar(
  rawLines: string[],
  parentLine: number,
  parentIndent: number,
  lines: YamlSourceLine[],
  nextIndex: number,
): { value: string; next: number } {
  const collected: string[] = [];
  let endLine = parentLine;
  for (let j = parentLine; j < rawLines.length; j++) {
    const raw = rawLines[j];
    if (raw.trim() === "") {
      collected.push("");
      continue;
    }
    const indent = /^ */.exec(raw)?.[0].length ?? 0;
    if (indent <= parentIndent) break;
    collected.push(raw);
    endLine = j + 1;
  }
  while (collected.length > 0 && collected[collected.length - 1] === "") collected.pop();
  const nonEmpty = collected.filter((item) => item.trim().length > 0);
  const minIndent =
    nonEmpty.length > 0
      ? Math.min(...nonEmpty.map((item) => /^ */.exec(item)?.[0].length ?? 0))
      : 0;
  const value = collected.map((item) => item.slice(minIndent)).join("\n");
  let next = nextIndex;
  while (next < lines.length && lines[next].line <= endLine) next++;
  return { value, next };
}

function parseYamlMapping(
  lines: YamlSourceLine[],
  start: number,
  indent: number,
  rawLines: string[],
): YamlBlockResult {
  const result: Record<string, unknown> = {};
  let i = start;
  while (i < lines.length) {
    const line = lines[i];
    if (line.indent < indent) break;
    if (line.indent > indent) {
      throw new YamlParseError(`Unexpected indentation at line ${line.line}.`, line.line);
    }
    if (line.text === "-" || line.text.startsWith("- ")) break;
    const pair = splitYamlKeyValue(line.text);
    if (!pair) {
      throw new YamlParseError(`Expected "key: value" at line ${line.line}.`, line.line);
    }
    const key = String(parseYamlScalar(pair.key.trim(), line.line));
    const rest = pair.rest.trim();
    i++;
    if (rest === "") {
      if (i < lines.length && lines[i].indent > indent) {
        const child = parseYamlBlock(lines, i, lines[i].indent, rawLines);
        result[key] = child.value;
        i = child.next;
      } else {
        result[key] = null;
      }
      continue;
    }
    if (/^[|>][+-]?\d*$/.test(rest)) {
      const block = readYamlBlockScalar(rawLines, line.line, indent, lines, i);
      result[key] = block.value;
      i = block.next;
      continue;
    }
    result[key] = parseYamlScalar(rest, line.line);
  }
  return { value: result, next: i };
}

function parseYamlSequence(
  lines: YamlSourceLine[],
  start: number,
  indent: number,
  rawLines: string[],
): YamlBlockResult {
  const result: unknown[] = [];
  let i = start;
  while (i < lines.length) {
    const line = lines[i];
    if (line.indent < indent) break;
    if (line.indent > indent) {
      throw new YamlParseError(`Unexpected indentation at line ${line.line}.`, line.line);
    }
    if (!(line.text === "-" || line.text.startsWith("- "))) break;
    const after = line.text === "-" ? "" : line.text.slice(2).trim();
    if (after === "") {
      i++;
      if (i < lines.length && lines[i].indent > indent) {
        const child = parseYamlBlock(lines, i, lines[i].indent, rawLines);
        result.push(child.value);
        i = child.next;
      } else {
        result.push(null);
      }
      continue;
    }
    if (splitYamlKeyValue(after)) {
      const contentIndent = indent + (line.text.length - after.length);
      lines[i] = { indent: contentIndent, text: after, line: line.line };
      const child = parseYamlMapping(lines, i, contentIndent, rawLines);
      result.push(child.value);
      i = child.next;
      continue;
    }
    if (/^[|>][+-]?\d*$/.test(after)) {
      const block = readYamlBlockScalar(rawLines, line.line, indent, lines, i + 1);
      result.push(block.value);
      i = block.next;
      continue;
    }
    result.push(parseYamlScalar(after, line.line));
    i++;
    if (i < lines.length && lines[i].indent > indent) {
      throw new YamlParseError(
        `Unexpected nested block under a scalar at line ${lines[i].line}.`,
        lines[i].line,
      );
    }
  }
  return { value: result, next: i };
}

function parseYamlBlock(
  lines: YamlSourceLine[],
  start: number,
  indent: number,
  rawLines: string[],
): YamlBlockResult {
  const first = lines[start];
  if (first.text === "-" || first.text.startsWith("- ")) {
    return parseYamlSequence(lines, start, indent, rawLines);
  }
  return parseYamlMapping(lines, start, indent, rawLines);
}

function parseYamlDocument(
  text: string,
): { ok: true; value: unknown } | { ok: false; error: string; line: number } {
  const rawLines = text.replace(/\r\n?/g, "\n").split("\n");
  const lines: YamlSourceLine[] = [];
  for (let i = 0; i < rawLines.length; i++) {
    const raw = rawLines[i];
    const leading = /^[ \t]*/.exec(raw)?.[0] ?? "";
    if (leading.includes("\t")) {
      return { ok: false, error: "Tab found in YAML indentation; use spaces.", line: i + 1 };
    }
    const withoutComment = stripYamlComment(raw).replace(/\s+$/, "");
    const trimmed = withoutComment.trim();
    if (!trimmed || trimmed === "---" || trimmed === "...") continue;
    if (trimmed.startsWith("%")) continue;
    const indent = /^ */.exec(withoutComment)?.[0].length ?? 0;
    lines.push({ indent, text: withoutComment.slice(indent), line: i + 1 });
  }
  if (lines.length === 0) return { ok: false, error: "YAML document is empty.", line: 1 };
  try {
    const parsed = parseYamlBlock(lines, 0, lines[0].indent, rawLines);
    if (parsed.next < lines.length) {
      const line = lines[parsed.next].line;
      return { ok: false, error: `Unexpected content at line ${line}.`, line };
    }
    return { ok: true, value: parsed.value };
  } catch (error) {
    if (error instanceof YamlParseError) {
      return { ok: false, error: error.message, line: error.line };
    }
    return { ok: false, error: "YAML could not be parsed.", line: 1 };
  }
}

/* ------------------------------------------------------------------ */
/* Terraform HCL parser for aws_codebuild_project                     */
/* ------------------------------------------------------------------ */

class HclParseError extends Error {
  line: number;
  constructor(message: string, line: number) {
    super(message);
    this.line = line;
  }
}

interface HclAttr {
  kind: "attr";
  name: string;
  raw: string;
  line: number;
}

interface HclBlockNode {
  kind: "block";
  name: string;
  labels: string[];
  attrs: Record<string, HclAttr>;
  blocks: Record<string, HclBlockNode[]>;
  line: number;
}

interface HclResourceHeader {
  label: string;
  line: number;
  headerIndex: number;
  endIndex: number;
}

function stripHclComments(source: string): string[] {
  const out: string[] = [];
  let inBlock = false;
  for (const raw of source.replace(/\r\n?/g, "\n").split("\n")) {
    let result = "";
    let quote = false;
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i];
      if (inBlock) {
        if (ch === "*" && raw[i + 1] === "/") {
          inBlock = false;
          i++;
        }
        continue;
      }
      if (quote) {
        result += ch;
        if (ch === "\\" && i + 1 < raw.length) {
          result += raw[++i];
          continue;
        }
        if (ch === '"') quote = false;
        continue;
      }
      if (ch === '"') {
        quote = true;
        result += ch;
        continue;
      }
      if (ch === "#") break;
      if (ch === "/" && raw[i + 1] === "/") break;
      if (ch === "/" && raw[i + 1] === "*") {
        inBlock = true;
        i++;
        continue;
      }
      result += ch;
    }
    out.push(result.replace(/\s+$/, ""));
  }
  return out;
}

function hclBraceBalance(line: string): number {
  let balance = 0;
  let quote = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === "\\" && i + 1 < line.length) {
        i++;
        continue;
      }
      if (ch === '"') quote = false;
      continue;
    }
    if (ch === '"') {
      quote = true;
      continue;
    }
    if (ch === "{" || ch === "[") balance++;
    if (ch === "}" || ch === "]") balance--;
  }
  return balance;
}

function bracketBalance(text: string): number {
  let balance = 0;
  let quote = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === "\\" && i + 1 < text.length) {
        i++;
        continue;
      }
      if (ch === '"') quote = false;
      continue;
    }
    if (ch === '"') {
      quote = true;
      continue;
    }
    if (ch === "{" || ch === "[") balance++;
    if (ch === "}" || ch === "]") balance--;
  }
  return balance;
}

function heredocMarker(line: string): string | null {
  const match = /(?:^|=)\s*<<-?\s*([A-Za-z_][A-Za-z0-9_]*)\s*$/.exec(line);
  return match ? match[1] : null;
}

function findHclResourceHeaders(codeLines: string[]): HclResourceHeader[] {
  const headerPattern = /^\s*resource\s+"aws_codebuild_project"\s+"([^"]+)"\s*\{\s*$/;
  const headers: HclResourceHeader[] = [];
  for (let i = 0; i < codeLines.length; i++) {
    const match = headerPattern.exec(codeLines[i]);
    if (!match) continue;
    let depth = 1;
    let endIndex = -1;
    let marker: string | null = null;
    for (let j = i + 1; j < codeLines.length; j++) {
      if (marker) {
        if (codeLines[j].trim() === marker) marker = null;
        continue;
      }
      marker = heredocMarker(codeLines[j]);
      if (marker) continue;
      depth += hclBraceBalance(codeLines[j]);
      if (depth <= 0) {
        endIndex = j;
        break;
      }
    }
    if (endIndex === -1) {
      throw new HclParseError("Unterminated aws_codebuild_project resource block.", i + 1);
    }
    headers.push({ label: match[1], line: i + 1, headerIndex: i, endIndex });
    i = endIndex;
  }
  return headers;
}

function parseHclBlockBody(
  codeLines: string[],
  rawLines: string[],
  startIndex: number,
  endIndex: number,
): { attrs: Record<string, HclAttr>; blocks: Record<string, HclBlockNode[]> } {
  const attrs: Record<string, HclAttr> = {};
  const blocks: Record<string, HclBlockNode[]> = {};
  let i = startIndex;
  while (i < endIndex) {
    const code = codeLines[i].trim();
    if (!code || code === "}") {
      i++;
      continue;
    }
    const singleLineBlock = /^([A-Za-z_][A-Za-z0-9_-]*)(?:\s+"[^"]*")*\s*\{\s*(.*?)\s*\}\s*$/.exec(
      code,
    );
    if (singleLineBlock && !singleLineBlock[2].includes("{")) {
      const name = singleLineBlock[1];
      const virtualLines = [...codeLines];
      const virtualRaw = [...rawLines];
      virtualLines[i] = singleLineBlock[2];
      virtualRaw[i] = singleLineBlock[2];
      const inner = parseHclBlockBody(virtualLines, virtualRaw, i, i + 1);
      const node: HclBlockNode = {
        kind: "block",
        name,
        labels: [],
        attrs: inner.attrs,
        blocks: inner.blocks,
        line: i + 1,
      };
      blocks[name] ??= [];
      blocks[name].push(node);
      i++;
      continue;
    }
    const blockStart = /^([A-Za-z_][A-Za-z0-9_-]*)((?:\s+"[^"]*")*)\s*\{\s*$/.exec(code);
    if (blockStart) {
      const name = blockStart[1];
      const labels = [...blockStart[2].matchAll(/"([^"]*)"/g)].map((match) => match[1]);
      let depth = 1;
      let closeIndex = -1;
      let marker: string | null = null;
      for (let j = i + 1; j < endIndex; j++) {
        if (marker) {
          if (codeLines[j].trim() === marker) marker = null;
          continue;
        }
        marker = heredocMarker(codeLines[j]);
        if (marker) continue;
        depth += hclBraceBalance(codeLines[j]);
        if (depth <= 0) {
          closeIndex = j;
          break;
        }
      }
      if (closeIndex === -1) {
        throw new HclParseError(`Unterminated ${name} block.`, i + 1);
      }
      const inner = parseHclBlockBody(codeLines, rawLines, i + 1, closeIndex);
      const node: HclBlockNode = {
        kind: "block",
        name,
        labels,
        attrs: inner.attrs,
        blocks: inner.blocks,
        line: i + 1,
      };
      blocks[name] ??= [];
      blocks[name].push(node);
      i = closeIndex + 1;
      continue;
    }
    const attrMatch = /^([A-Za-z_][A-Za-z0-9_-]*)\s*=\s*(.*)$/.exec(code);
    if (attrMatch) {
      const name = attrMatch[1];
      const startLine = i + 1;
      let rawValue = attrMatch[2].trim();
      let consumedTo = i;
      const marker = heredocMarker(rawValue);
      if (marker) {
        const collected: string[] = [];
        let j = i + 1;
        let closed = false;
        for (; j < endIndex; j++) {
          if (rawLines[j].trim() === marker) {
            closed = true;
            break;
          }
          collected.push(rawLines[j]);
        }
        if (!closed) throw new HclParseError(`Unterminated heredoc ${marker}.`, i + 1);
        rawValue = JSON.stringify(collected.join("\n"));
        consumedTo = j;
      } else {
        let guard = 0;
        while (bracketBalance(rawValue) > 0 && i + 1 < endIndex && guard < 200) {
          i++;
          rawValue += `\n${codeLines[i].trim()}`;
          consumedTo = i;
          guard++;
        }
      }
      attrs[name] = { kind: "attr", name, raw: rawValue, line: startLine };
      i = consumedTo + 1;
      continue;
    }
    i++;
  }
  return { attrs, blocks };
}

function resolveTfString(value: string): string {
  if (!value.includes("${")) return value;
  return value.replace(/\$\{[^}]*\}/g, (match) => makePlaceholder(match.slice(2, -1)));
}

function unescapeHclString(inner: string): string {
  let out = "";
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (ch !== "\\" || i + 1 >= inner.length) {
      out += ch;
      continue;
    }
    const next = inner[++i];
    if (next === "n") out += "\n";
    else if (next === "t") out += "\t";
    else if (next === "r") out += "\r";
    else if (next === '"') out += '"';
    else if (next === "\\") out += "\\";
    else out += next;
  }
  return out;
}

function parseHclExpression(expression: string): unknown {
  const text = expression.trim();
  if (!text) return undefined;
  if (text.startsWith('"') && text.endsWith('"') && text.length >= 2) {
    const inner = text.slice(1, -1);
    const previous = text[text.length - 2];
    if (text.length === 2 || previous !== "\\") {
      return resolveTfString(unescapeHclString(inner));
    }
  }
  if (text.startsWith("[") && text.endsWith("]")) {
    const inner = text.slice(1, -1).trim();
    if (!inner) return [];
    return splitTopLevel(inner, ",").map((part) => parseHclExpression(part));
  }
  if (text.startsWith("{") && text.endsWith("}")) {
    const inner = text.slice(1, -1).trim();
    if (!inner) return {};
    const out: Record<string, unknown> = {};
    for (const part of splitTopLevel(inner.replace(/\n/g, ","), ",")) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      const match = /^"?([A-Za-z0-9_-]+)"?\s*(?:=|:)\s*(.+)$/.exec(trimmed);
      if (!match) {
        out[trimmed] = `<REPLACE:${truncateText(trimmed, 60)}>`;
        continue;
      }
      out[match[1]] = parseHclExpression(match[2]);
    }
    return out;
  }
  if (text === "true") return true;
  if (text === "false") return false;
  if (text === "null") return null;
  if (/^-?\d+$/.test(text)) return Number(text);
  if (/^-?\d+\.\d+$/.test(text)) return Number(text);
  return makePlaceholder(text);
}

interface CanonicalProject {
  label: string;
  format: string;
  line?: number;
  name?: string;
  description?: string;
  environmentType?: string;
  computeType?: string;
  image?: string;
  privilegedMode?: boolean;
  imagePullCredentialsType?: string;
  hasRegistryCredential: boolean;
  hasDockerServer: boolean;
  hostKernel?: string;
  hasComputeConfiguration: boolean;
  fleetArn?: string;
  timeoutInMinutes?: number;
  timeoutRaw?: string;
  cacheType?: string;
  cacheLocation?: string;
  cacheModes?: string[];
  hasVpcConfig: boolean;
  vpcSummary?: string;
  fileSystemLocationCount: number;
  hasBuildBatchConfig: boolean;
  webhookBuildType?: string;
  debugSessionEnabled: boolean;
  buildspecText?: string;
  serviceRole?: string;
  source?: Record<string, unknown>;
  artifacts?: Record<string, unknown>;
  environmentVariables?: unknown[];
  logsConfig?: unknown;
  tags?: unknown;
  lines: Record<string, number>;
  warnings: string[];
}

function emptyCanonical(label: string, format: string, line?: number): CanonicalProject {
  return {
    label,
    format,
    line,
    hasRegistryCredential: false,
    hasDockerServer: false,
    hasComputeConfiguration: false,
    timeoutInMinutes: undefined,
    hasVpcConfig: false,
    fileSystemLocationCount: 0,
    hasBuildBatchConfig: false,
    debugSessionEnabled: false,
    lines: {},
    warnings: [],
  };
}

function apiSourceFrom(raw: unknown): Record<string, unknown> | undefined {
  const fields = fieldsOf(raw);
  if (!fields) return undefined;
  const out: Record<string, unknown> = {};
  const type = coerceStringValue(fields["type"]);
  if (type !== undefined) out.type = type;
  const location = coerceStringValue(fields["location"]);
  if (location !== undefined) out.location = location;
  const buildspec = coerceStringValue(fields["buildspec"]);
  if (buildspec !== undefined) out.buildspec = buildspec;
  const gitCloneDepth = coerceNumberValue(fields["gitclonedepth"]);
  if (gitCloneDepth !== undefined) out.gitCloneDepth = gitCloneDepth;
  const insecureSsl = coerceBooleanValue(fields["insecuressl"]);
  if (insecureSsl !== undefined) out.insecureSsl = insecureSsl;
  const reportBuildStatus = coerceBooleanValue(fields["reportbuildstatus"]);
  if (reportBuildStatus !== undefined) out.reportBuildStatus = reportBuildStatus;
  const sourceIdentifier = coerceStringValue(fields["sourceidentifier"]);
  if (sourceIdentifier !== undefined) out.sourceIdentifier = sourceIdentifier;
  if (nonEmpty(fields["gitsubmodulesconfig"])) {
    out.gitSubmodulesConfig = sanitizeDeep(fields["gitsubmodulesconfig"]);
  }
  if (nonEmpty(fields["auth"])) out.auth = sanitizeDeep(fields["auth"]);
  if (nonEmpty(fields["buildstatusconfig"])) {
    out.buildStatusConfig = sanitizeDeep(fields["buildstatusconfig"]);
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function apiArtifactsFrom(raw: unknown): Record<string, unknown> | undefined {
  const fields = fieldsOf(raw);
  if (!fields) return undefined;
  const out: Record<string, unknown> = {};
  const type = coerceStringValue(fields["type"]);
  if (type !== undefined) out.type = type;
  for (const [key, target] of [
    ["location", "location"],
    ["name", "name"],
    ["namespacetype", "namespaceType"],
    ["packaging", "packaging"],
    ["path", "path"],
    ["artifactidentifier", "artifactIdentifier"],
    ["bucketowneraccess", "bucketOwnerAccess"],
  ] as const) {
    const value = coerceStringValue(fields[key]);
    if (value !== undefined) out[target] = value;
  }
  for (const [key, target] of [
    ["overrideartifactname", "overrideArtifactName"],
    ["encryptiondisabled", "encryptionDisabled"],
  ] as const) {
    const value = coerceBooleanValue(fields[key]);
    if (value !== undefined) out[target] = value;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function apiLogsConfigFrom(raw: unknown): unknown {
  const fields = fieldsOf(raw);
  if (!fields) return undefined;
  const out: Record<string, unknown> = {};
  const cloudWatch = fieldsOf(fields["cloudwatchlogs"]);
  if (cloudWatch) {
    const entry: Record<string, unknown> = {};
    const groupName = coerceStringValue(cloudWatch["groupname"]);
    if (groupName !== undefined) entry.groupName = groupName;
    const streamName = coerceStringValue(cloudWatch["streamname"]);
    if (streamName !== undefined) entry.streamName = streamName;
    const status = coerceStringValue(cloudWatch["status"]);
    if (status !== undefined) entry.status = status;
    if (Object.keys(entry).length > 0) out.cloudWatchLogs = entry;
  }
  const s3 = fieldsOf(fields["s3logs"]);
  if (s3) {
    const entry: Record<string, unknown> = {};
    const status = coerceStringValue(s3["status"]);
    if (status !== undefined) entry.status = status;
    const location = coerceStringValue(s3["location"]);
    if (location !== undefined) entry.location = location;
    const encryptionDisabled = coerceBooleanValue(s3["encryptiondisabled"]);
    if (encryptionDisabled !== undefined) entry.encryptionDisabled = encryptionDisabled;
    const bucketOwnerAccess = coerceStringValue(s3["bucketowneraccess"]);
    if (bucketOwnerAccess !== undefined) entry.bucketOwnerAccess = bucketOwnerAccess;
    if (Object.keys(entry).length > 0) out.s3Logs = entry;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function apiEnvironmentVariablesFrom(raw: unknown): unknown[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: unknown[] = [];
  for (const item of raw) {
    const fields = fieldsOf(item);
    if (!fields) continue;
    const name = coerceStringValue(fields["name"]);
    if (name === undefined) continue;
    const value = coerceStringValue(fields["value"]);
    const type = coerceStringValue(fields["type"]);
    const entry: Record<string, unknown> = { name };
    if (value !== undefined) entry.value = value;
    if (type !== undefined) entry.type = type;
    out.push(entry);
  }
  return out.length > 0 ? out : undefined;
}

function apiTagsFrom(raw: unknown): unknown[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: unknown[] = [];
  for (const item of raw) {
    const fields = fieldsOf(item);
    if (!fields) continue;
    const key = coerceStringValue(fields["key"]);
    const value = coerceStringValue(fields["value"]);
    if (key === undefined) continue;
    out.push({ key, value: value ?? "" });
  }
  return out.length > 0 ? out : undefined;
}

function vpcSummaryFrom(raw: unknown): string | undefined {
  const fields = fieldsOf(raw);
  if (!fields) return undefined;
  const pieces: string[] = [];
  const vpcId = coerceStringValue(fields["vpcid"]);
  if (vpcId) pieces.push(`vpcId ${vpcId}`);
  const subnetValue = fields["subnets"];
  if (Array.isArray(subnetValue))
    pieces.push(`${subnetValue.length} subnet${subnetValue.length === 1 ? "" : "s"}`);
  const groupValue = fields["securitygroupids"];
  if (Array.isArray(groupValue)) {
    pieces.push(`${groupValue.length} security group${groupValue.length === 1 ? "" : "s"}`);
  }
  return pieces.length > 0 ? pieces.join(", ") : undefined;
}

function canonicalFromObject(
  raw: unknown,
  ctx: { label: string; format: string; line?: number },
): CanonicalProject {
  const project = emptyCanonical(ctx.label, ctx.format, ctx.line);
  const fields = fieldsOf(raw);
  if (!fields) {
    project.warnings.push("Project entry is not an object; no settings were read.");
    return project;
  }
  const env = fieldsOf(fields["environment"]);
  project.name = coerceStringValue(fields["name"]);
  project.description = coerceStringValue(fields["description"]);
  project.serviceRole = coerceStringValue(fields["servicerole"]);
  project.environmentType = env ? coerceStringValue(env["type"]) : undefined;
  project.computeType = env ? coerceStringValue(env["computetype"]) : undefined;
  project.image = env ? coerceStringValue(env["image"]) : undefined;
  project.privilegedMode = env ? coerceBooleanValue(env["privilegedmode"]) : undefined;
  project.imagePullCredentialsType = env
    ? coerceStringValue(env["imagepullcredentialstype"])
    : undefined;
  project.hasRegistryCredential = Boolean(env && nonEmpty(env["registrycredential"]));
  project.hasDockerServer = Boolean(env && nonEmpty(env["dockerserver"]));
  project.hostKernel = env ? coerceStringValue(env["hostkernel"]) : undefined;
  project.hasComputeConfiguration = Boolean(env && nonEmpty(env["computeconfiguration"]));
  const fleetRaw = env?.["fleet"];
  if (fleetRaw !== undefined && nonEmpty(fleetRaw)) {
    const fleetFields = fieldsOf(fleetRaw);
    project.fleetArn = fleetFields
      ? (coerceStringValue(fleetFields["fleetarn"]) ?? "(set)")
      : (coerceStringValue(fleetRaw) ?? "(set)");
  }
  project.environmentVariables = env
    ? apiEnvironmentVariablesFrom(env["environmentvariables"])
    : undefined;

  const timeoutValue = fields["timeoutinminutes"] ?? fields["timeout"];
  if (timeoutValue !== undefined && timeoutValue !== null) {
    const parsed = coerceNumberValue(timeoutValue);
    if (parsed !== undefined) project.timeoutInMinutes = parsed;
    else project.timeoutRaw = coerceStringValue(timeoutValue) ?? "unreadable value";
  }

  const cache = fieldsOf(fields["cache"]);
  if (cache) {
    project.cacheType = coerceStringValue(cache["type"]);
    project.cacheLocation = coerceStringValue(cache["location"]);
    const modesRaw = cache["modes"] ?? cache["mode"];
    if (Array.isArray(modesRaw)) {
      project.cacheModes = modesRaw
        .map((mode) => coerceStringValue(mode))
        .filter((mode): mode is string => Boolean(mode));
    } else if (typeof modesRaw === "string") {
      project.cacheModes = [modesRaw];
    }
  }

  const vpcConfig = fields["vpcconfig"];
  if (nonEmpty(vpcConfig)) {
    project.hasVpcConfig = true;
    project.vpcSummary = vpcSummaryFrom(vpcConfig);
  }
  const fileSystems = fields["filesystemlocations"] ?? fields["filesystemlocation"];
  if (Array.isArray(fileSystems)) project.fileSystemLocationCount = fileSystems.length;
  else if (nonEmpty(fileSystems)) project.fileSystemLocationCount = 1;

  project.hasBuildBatchConfig = nonEmpty(fields["buildbatchconfig"]);
  const webhook = fieldsOf(fields["webhook"]);
  project.webhookBuildType =
    coerceStringValue(fields["buildtype"]) ??
    (webhook ? coerceStringValue(webhook["buildtype"]) : undefined);

  const debugTop = coerceBooleanValue(fields["debugsessionenabled"]);
  const debugEnv = env ? coerceBooleanValue(env["debugsessionenabled"]) : undefined;
  project.debugSessionEnabled = debugTop === true || debugEnv === true;

  project.source = apiSourceFrom(fields["source"]);
  project.artifacts = apiArtifactsFrom(fields["artifacts"]);
  project.logsConfig = apiLogsConfigFrom(fields["logsconfig"]);
  project.tags = apiTagsFrom(fields["tags"]);
  if (typeof project.source?.buildspec === "string") {
    project.buildspecText = project.source.buildspec;
  }
  return project;
}

function tfAttrString(node: HclBlockNode, name: string): string | undefined {
  const attr = node.attrs[name];
  if (!attr) return undefined;
  const value = parseHclExpression(attr.raw);
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return undefined;
}

function tfAttrBoolean(node: HclBlockNode, name: string): boolean | undefined {
  const attr = node.attrs[name];
  if (!attr) return undefined;
  return coerceBooleanValue(parseHclExpression(attr.raw));
}

function tfAttrStringList(node: HclBlockNode, name: string): string[] | undefined {
  const attr = node.attrs[name];
  if (!attr) return undefined;
  const value = parseHclExpression(attr.raw);
  if (!Array.isArray(value)) return undefined;
  return value
    .map((item) => (typeof item === "string" ? item : undefined))
    .filter((item): item is string => Boolean(item));
}

function canonicalFromTerraform(node: HclBlockNode, label: string): CanonicalProject {
  const project = emptyCanonical(label, "Terraform HCL", node.line);
  const touch = (key: string, line?: number) => {
    if (line !== undefined) project.lines[key] = line;
  };
  touch("resource", node.line);
  project.name = tfAttrString(node, "name");
  project.description = tfAttrString(node, "description");
  project.serviceRole = tfAttrString(node, "service_role");
  const timeoutAttr = node.attrs["build_timeout"] ?? node.attrs["timeout_in_minutes"];
  if (timeoutAttr) {
    touch("timeoutInMinutes", timeoutAttr.line);
    const parsed = coerceNumberValue(parseHclExpression(timeoutAttr.raw));
    if (parsed !== undefined) project.timeoutInMinutes = parsed;
    else project.timeoutRaw = tfAttrString(node, timeoutAttr.name) ?? "unreadable value";
  }
  const debugAttr = node.attrs["debug_session_enabled"];
  if (debugAttr) {
    touch("debugSessionEnabled", debugAttr.line);
    project.debugSessionEnabled = coerceBooleanValue(parseHclExpression(debugAttr.raw)) === true;
  }
  const webhookBuildType = tfAttrString(node, "build_type");
  if (webhookBuildType) project.webhookBuildType = webhookBuildType;

  const environment = node.blocks["environment"]?.[0];
  if (environment) {
    touch("environment", environment.line);
    project.environmentType = tfAttrString(environment, "type");
    touch("environment.type", environment.attrs["type"]?.line);
    project.computeType = tfAttrString(environment, "compute_type");
    touch("environment.computeType", environment.attrs["compute_type"]?.line);
    project.image = tfAttrString(environment, "image");
    touch("environment.image", environment.attrs["image"]?.line);
    project.privilegedMode = tfAttrBoolean(environment, "privileged_mode");
    project.imagePullCredentialsType = tfAttrString(environment, "image_pull_credentials_type");
    touch(
      "environment.imagePullCredentialsType",
      environment.attrs["image_pull_credentials_type"]?.line,
    );
    project.hostKernel = tfAttrString(environment, "host_kernel");
    touch("environment.hostKernel", environment.attrs["host_kernel"]?.line);
    project.hasRegistryCredential = Boolean(environment.blocks["registry_credential"]?.length);
    touch("environment.registryCredential", environment.blocks["registry_credential"]?.[0]?.line);
    project.hasDockerServer = Boolean(environment.blocks["docker_server"]?.length);
    touch("environment.dockerServer", environment.blocks["docker_server"]?.[0]?.line);
    const fleet = environment.blocks["fleet"]?.[0];
    if (fleet) {
      project.fleetArn = tfAttrString(fleet, "fleet_arn") ?? "";
      touch("environment.fleet", fleet.line);
    }
    const computeConfigBlock = environment.blocks["compute_configuration"]?.[0];
    const computeConfigAttr = environment.attrs["compute_configuration"];
    if (computeConfigBlock || computeConfigAttr) {
      project.hasComputeConfiguration = true;
      touch(
        "environment.computeConfiguration",
        computeConfigBlock?.line ?? computeConfigAttr?.line,
      );
    }
    const envVars = environment.blocks["environment_variable"] ?? [];
    if (envVars.length > 0) {
      project.environmentVariables = envVars.map((item) => {
        const entry: Record<string, unknown> = {};
        const name = tfAttrString(item, "name");
        const value = tfAttrString(item, "value");
        const type = tfAttrString(item, "type");
        if (name !== undefined) entry.name = name;
        if (value !== undefined) entry.value = value;
        if (type !== undefined) entry.type = type;
        return entry;
      });
    }
  }

  const cache = node.blocks["cache"]?.[0];
  if (cache) {
    project.cacheType = tfAttrString(cache, "type");
    touch("cache.type", cache.attrs["type"]?.line ?? cache.line);
    project.cacheLocation = tfAttrString(cache, "location");
    project.cacheModes =
      tfAttrStringList(cache, "modes") ?? tfAttrStringList(cache, "mode") ?? undefined;
  }

  const vpc = node.blocks["vpc_config"]?.[0];
  if (vpc) {
    project.hasVpcConfig = true;
    touch("vpcConfig", vpc.line);
    const subnets = tfAttrStringList(vpc, "subnets") ?? [];
    const groups = tfAttrStringList(vpc, "security_group_ids") ?? [];
    const pieces: string[] = [];
    const vpcId = tfAttrString(vpc, "vpc_id");
    if (vpcId) pieces.push(`vpc_id ${vpcId}`);
    if (subnets.length > 0)
      pieces.push(`${subnets.length} subnet${subnets.length === 1 ? "" : "s"}`);
    if (groups.length > 0) {
      pieces.push(`${groups.length} security group${groups.length === 1 ? "" : "s"}`);
    }
    project.vpcSummary = pieces.length > 0 ? pieces.join(", ") : undefined;
  }

  const fileSystems =
    node.blocks["file_system_locations"] ?? node.blocks["file_system_location"] ?? [];
  if (fileSystems.length > 0) {
    project.fileSystemLocationCount = fileSystems.length;
    touch("fileSystemLocations", fileSystems[0].line);
  }

  const batch = node.blocks["build_batch_config"]?.[0];
  if (batch) {
    project.hasBuildBatchConfig = true;
    touch("buildBatchConfig", batch.line);
  }

  const source = node.blocks["source"]?.[0];
  if (source) {
    const sourceOut: Record<string, unknown> = {};
    const type = tfAttrString(source, "type");
    const location = tfAttrString(source, "location");
    const buildspec = tfAttrString(source, "buildspec");
    if (type !== undefined) sourceOut.type = type;
    if (location !== undefined) sourceOut.location = location;
    if (buildspec !== undefined) sourceOut.buildspec = buildspec;
    if (Object.keys(sourceOut).length > 0) project.source = sourceOut;
    if (buildspec !== undefined) project.buildspecText = buildspec;
  }

  const artifacts = node.blocks["artifacts"]?.[0];
  if (artifacts) {
    const artifactsOut: Record<string, unknown> = {};
    for (const [attr, target] of [
      ["type", "type"],
      ["location", "location"],
      ["name", "name"],
      ["namespace_type", "namespaceType"],
      ["packaging", "packaging"],
      ["path", "path"],
      ["artifact_identifier", "artifactIdentifier"],
      ["bucket_owner_access", "bucketOwnerAccess"],
    ] as const) {
      const value = tfAttrString(artifacts, attr);
      if (value !== undefined) artifactsOut[target] = value;
    }
    for (const [attr, target] of [
      ["override_artifact_name", "overrideArtifactName"],
      ["encryption_disabled", "encryptionDisabled"],
    ] as const) {
      const value = tfAttrBoolean(artifacts, attr);
      if (value !== undefined) artifactsOut[target] = value;
    }
    if (Object.keys(artifactsOut).length > 0) project.artifacts = artifactsOut;
  }

  const logs = node.blocks["logs_config"]?.[0];
  if (logs) {
    const logsOut: Record<string, unknown> = {};
    const cw = logs.blocks["cloudwatch_logs"]?.[0];
    if (cw) {
      const entry: Record<string, unknown> = {};
      const groupName = tfAttrString(cw, "group_name");
      const streamName = tfAttrString(cw, "stream_name");
      const status = tfAttrString(cw, "status");
      if (groupName !== undefined) entry.groupName = groupName;
      if (streamName !== undefined) entry.streamName = streamName;
      if (status !== undefined) entry.status = status;
      if (Object.keys(entry).length > 0) logsOut.cloudWatchLogs = entry;
    }
    const s3 = logs.blocks["s3_logs"]?.[0];
    if (s3) {
      const entry: Record<string, unknown> = {};
      const status = tfAttrString(s3, "status");
      const location = tfAttrString(s3, "location");
      if (status !== undefined) entry.status = status;
      if (location !== undefined) entry.location = location;
      if (Object.keys(entry).length > 0) logsOut.s3Logs = entry;
    }
    if (Object.keys(logsOut).length > 0) project.logsConfig = logsOut;
  }

  if (!project.name) {
    project.name = label;
    project.warnings.push(
      `No name attribute was found in the Terraform resource; used the resource label "${label}". Set name explicitly before running the command.`,
    );
  }
  return project;
}

function parseTerraformProjects(text: string): CanonicalProject[] | AnalyzeFailure {
  const rawLines = text.replace(/\r\n?/g, "\n").split("\n");
  const codeLines = stripHclComments(text);
  let headers: HclResourceHeader[];
  try {
    headers = findHclResourceHeaders(codeLines);
  } catch (error) {
    if (error instanceof HclParseError)
      return { ok: false, error: error.message, line: error.line };
    return { ok: false, error: "Terraform HCL could not be parsed.", line: 1 };
  }
  if (headers.length === 0) {
    return {
      ok: false,
      error: 'No resource "aws_codebuild_project" block was found in this Terraform config.',
      line: 1,
    };
  }
  const projects: CanonicalProject[] = [];
  for (const header of headers) {
    try {
      const body = parseHclBlockBody(codeLines, rawLines, header.headerIndex + 1, header.endIndex);
      const node: HclBlockNode = {
        kind: "block",
        name: "aws_codebuild_project",
        labels: [header.label],
        attrs: body.attrs,
        blocks: body.blocks,
        line: header.line,
      };
      projects.push(canonicalFromTerraform(node, header.label));
    } catch (error) {
      if (error instanceof HclParseError)
        return { ok: false, error: error.message, line: error.line };
      return { ok: false, error: "Terraform HCL could not be parsed.", line: header.line };
    }
  }
  return projects;
}

/* ------------------------------------------------------------------ */
/* Input detection                                                     */
/* ------------------------------------------------------------------ */

function jsonErrorFromMessage(message: string, text: string): AnalyzeFailure {
  const lineColumn = /line (\d+) column (\d+)/.exec(message);
  if (lineColumn) {
    return {
      ok: false,
      error: `Invalid JSON: ${message.replace(/\s*\(line \d+ column \d+\)/, "")}`,
      line: Number(lineColumn[1]),
      column: Number(lineColumn[2]),
    };
  }
  const position = /at position (\d+)/.exec(message);
  if (position) {
    const index = Math.min(Number(position[1]), Math.max(0, text.length - 1));
    const before = text.slice(0, index);
    const line = before.split("\n").length;
    const column = index - before.lastIndexOf("\n");
    const clean = message.replace(/\s*\(line \d+ column \d+\)/, "");
    return { ok: false, error: `Invalid JSON: ${clean}`, line, column };
  }
  return { ok: false, error: `Invalid JSON: ${message}`, line: 1, column: 1 };
}

function cfnProjectsFromTemplate(
  template: Record<string, unknown>,
  format: string,
): CanonicalProject[] | AnalyzeFailure {
  const resources = template["Resources"] ?? template["resources"];
  if (!resources || typeof resources !== "object" || Array.isArray(resources)) {
    return { ok: false, error: "CloudFormation template has no Resources section." };
  }
  const projects: CanonicalProject[] = [];
  for (const [logicalId, rawResource] of Object.entries(resources as Record<string, unknown>)) {
    const resource = fieldsOf(rawResource);
    if (!resource) continue;
    const type = coerceStringValue(resource["type"]);
    if (type !== "AWS::CodeBuild::Project") continue;
    const properties = resource["properties"] ?? {};
    const project = canonicalFromObject(properties, {
      label: logicalId,
      format,
    });
    if (!project.name) project.name = logicalId;
    projects.push(project);
  }
  if (projects.length === 0) {
    return {
      ok: false,
      error: "CloudFormation template has no AWS::CodeBuild::Project resource.",
    };
  }
  return projects;
}

function parseJsonProjects(value: unknown): CanonicalProject[] | AnalyzeFailure {
  const asCfn = (item: unknown): CanonicalProject[] | AnalyzeFailure | null => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null;
    const fields = fieldsOf(item);
    if (fields?.["resources"] !== undefined)
      return cfnProjectsFromTemplate(item as Record<string, unknown>, "CloudFormation JSON");
    return null;
  };

  if (Array.isArray(value)) {
    if (value.length === 0) return { ok: false, error: "JSON array is empty." };
    return value.map((item, index) =>
      canonicalFromObject(item, {
        label: `Project ${index + 1}`,
        format: "CodeBuild project JSON",
      }),
    );
  }
  if (!value || typeof value !== "object") {
    return { ok: false, error: "JSON is not a CodeBuild project, template, or project list." };
  }
  const cfn = asCfn(value);
  if (cfn) return cfn;
  const fields = fieldsOf(value) as Record<string, unknown>;
  const projectsField = fields["projects"];
  if (Array.isArray(projectsField)) {
    if (projectsField.length === 0) {
      return { ok: false, error: "projects array is empty." };
    }
    return projectsField.map((item, index) =>
      canonicalFromObject(item, {
        label: `Project ${index + 1}`,
        format: "BatchGetProjects JSON",
      }),
    );
  }
  const singleProject = fields["project"];
  if (
    singleProject &&
    typeof singleProject === "object" &&
    !Array.isArray(singleProject) &&
    fieldsOf(singleProject)?.["environment"]
  ) {
    return [
      canonicalFromObject(singleProject, { label: "Project", format: "CodeBuild project JSON" }),
    ];
  }
  if (
    fields["environment"] !== undefined ||
    fields["name"] !== undefined ||
    fields["source"] !== undefined
  ) {
    return [canonicalFromObject(value, { label: "Project", format: "CodeBuild project JSON" })];
  }
  return {
    ok: false,
    error:
      "JSON does not look like a CodeBuild project (missing environment), BatchGetProjects output, or a CloudFormation template with Resources.",
  };
}

function parseConfigInput(
  config: string,
): { ok: true; formatSummary: string; projects: CanonicalProject[] } | AnalyzeFailure {
  const trimmed = config.trim();
  const looksJson = trimmed.startsWith("{") || trimmed.startsWith("[");
  const looksTerraform = /resource\s+"aws_codebuild_project"\s+"/.test(trimmed);
  const looksCfnYaml =
    /^AWSTemplateFormatVersion\s*:/m.test(trimmed) ||
    /^\s*Type\s*:\s*AWS::CodeBuild::Project\s*$/m.test(trimmed) ||
    /AWS::CodeBuild::Project/.test(trimmed);

  if (looksJson) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch (error) {
      return jsonErrorFromMessage((error as Error).message, trimmed);
    }
    const projects = parseJsonProjects(parsed);
    if (!Array.isArray(projects)) return projects;
    if (projects.length > MAX_PROJECTS) {
      return {
        ok: false,
        error: `Config contains ${projects.length} projects, over the ${MAX_PROJECTS}-project limit.`,
      };
    }
    return { ok: true, formatSummary: projects[0]?.format ?? "CodeBuild project JSON", projects };
  }

  if (looksTerraform) {
    const projects = parseTerraformProjects(trimmed);
    if (!Array.isArray(projects)) return projects;
    if (projects.length > MAX_PROJECTS) {
      return {
        ok: false,
        error: `Config contains ${projects.length} projects, over the ${MAX_PROJECTS}-project limit.`,
      };
    }
    return { ok: true, formatSummary: "Terraform HCL (aws_codebuild_project)", projects };
  }

  if (looksCfnYaml) {
    const parsed = parseYamlDocument(trimmed);
    if (!parsed.ok) {
      return {
        ok: false,
        error: `CloudFormation YAML: ${parsed.error}`,
        line: parsed.line,
      };
    }
    if (!parsed.value || typeof parsed.value !== "object" || Array.isArray(parsed.value)) {
      return { ok: false, error: "CloudFormation YAML must be a mapping template." };
    }
    const projects = cfnProjectsFromTemplate(
      parsed.value as Record<string, unknown>,
      "CloudFormation YAML",
    );
    if (!Array.isArray(projects)) return projects;
    if (projects.length > MAX_PROJECTS) {
      return {
        ok: false,
        error: `Template contains ${projects.length} CodeBuild projects, over the ${MAX_PROJECTS}-project limit.`,
      };
    }
    return { ok: true, formatSummary: "CloudFormation YAML", projects };
  }

  if (trimmed.includes("aws_codebuild_project")) {
    return {
      ok: false,
      error:
        'Terraform config has no resource "aws_codebuild_project" block with a quoted label and opening brace.',
      line: 1,
    };
  }

  return {
    ok: false,
    error:
      "Unrecognized config. Paste a CodeBuild project JSON (or BatchGetProjects output), a CloudFormation template (JSON or YAML) with AWS::CodeBuild::Project, or a Terraform aws_codebuild_project resource.",
  };
}

/* ------------------------------------------------------------------ */
/* Rule analysis and migration                                         */
/* ------------------------------------------------------------------ */

function resolveRuntimeTag(option: string | undefined, originalImage: string | undefined): string {
  const chosen = option?.trim();
  if (chosen && chosen !== "auto" && isRuntimeTag(chosen)) return chosen;
  const originalTag = originalImage ? imageTagOf(originalImage) : undefined;
  if (originalTag && isRuntimeTag(originalTag)) return originalTag;
  return DEFAULT_RUNTIME_TAG;
}

function resolveComputeType(option: string | undefined, original: string | undefined): string {
  const chosen = option?.trim();
  if (chosen && chosen !== "auto" && isComputeTier(chosen)) return chosen;
  if (original && isComputeTier(original)) return original;
  return DEFAULT_COMPUTE_TYPE;
}

function resolveTimeout(project: CanonicalProject): number {
  const value = project.timeoutInMinutes;
  if (value === undefined || !Number.isFinite(value)) return DEFAULT_TIMEOUT_MINUTES;
  if (value > MAX_TIMEOUT_MINUTES) return MAX_TIMEOUT_MINUTES;
  if (value < MIN_TIMEOUT_MINUTES) return MIN_TIMEOUT_MINUTES;
  return Math.round(value);
}

function slugifyFileName(name: string): string {
  if (!name || isPlaceholder(name)) return "codebuild-project";
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return slug || "codebuild-project";
}

function formatTierSummary(tier: MicrovmComputeTier): string {
  const baseVcpu = tier.baseVcpu === 1 ? "1 vCPU" : `${tier.baseVcpu} vCPUs`;
  const peakVcpu = tier.peakVcpu === 1 ? "1 vCPU" : `${tier.peakVcpu} vCPUs`;
  return `${tier.computeType} — ${tier.baseMemory} base / ${tier.peakMemory} peak (${baseVcpu} base, ${peakVcpu} peak), ${tier.maxDisk} max disk`;
}

function analyzeProject(
  project: CanonicalProject,
  options: {
    tier: string;
    runtimeTag: string;
    region: string;
    nameOverride: string;
    multiProject: boolean;
  },
): AnalyzedProject {
  const warnings = [...project.warnings];
  const lines = project.lines;
  const envType = project.environmentType?.trim() ?? "";
  const originalCompute = project.computeType?.trim() ?? "";
  const originalImage = project.image?.trim() ?? "";
  const originalPull = project.imagePullCredentialsType?.trim() ?? "";
  const cacheType = project.cacheType?.trim() ?? "";
  const cacheUpper = cacheType.toUpperCase();
  const selectedTier = options.tier;
  const selectedTag = options.runtimeTag;
  const migratedImage = `${MICROVM_IMAGE_PREFIX}${selectedTag}`;
  const tierInfo =
    MICROVM_COMPUTE_TIERS.find((tier) => tier.computeType === selectedTier) ??
    MICROVM_COMPUTE_TIERS[2];

  const checks: RuleCheck[] = [];
  const addCheck = (
    index: number,
    status: "pass" | "fail",
    found: string,
    fix?: string,
    lineKey?: string,
  ) => {
    const definition = RULE_DEFINITIONS[index];
    const check: RuleCheck = {
      number: definition.number,
      id: definition.id,
      title: definition.title,
      status,
      found,
    };
    if (fix) check.fix = fix;
    if (lineKey && lines[lineKey] !== undefined) check.line = lines[lineKey];
    checks.push(check);
  };

  // 1. ARM_LAMBDA_MICROVM only
  {
    const armPass = envType === MICROVM_ENV_TYPE;
    addCheck(
      0,
      armPass ? "pass" : "fail",
      armPass
        ? `environment.type is ${MICROVM_ENV_TYPE}`
        : envType
          ? `environment.type is ${envType}`
          : "environment.type is missing",
      armPass
        ? undefined
        : `Set environment.type to ${MICROVM_ENV_TYPE}. Lambda MicroVM does not offer x86_64; rebuild native binaries and Docker base images for arm64.`,
      "environment.type",
    );
  }

  // 2. Timeout 5..480 minutes
  {
    const timeout = project.timeoutInMinutes;
    if (project.timeoutRaw !== undefined && timeout === undefined) {
      addCheck(
        1,
        "fail",
        `timeoutInMinutes is "${project.timeoutRaw}", not an integer`,
        `Set timeoutInMinutes to an integer between ${MIN_TIMEOUT_MINUTES} and ${MAX_TIMEOUT_MINUTES} (default ${DEFAULT_TIMEOUT_MINUTES}).`,
        "timeoutInMinutes",
      );
    } else if (timeout === undefined) {
      addCheck(
        1,
        "pass",
        `timeoutInMinutes is not set; CodeBuild defaults to ${DEFAULT_TIMEOUT_MINUTES} minutes`,
        undefined,
        "timeoutInMinutes",
      );
    } else if (!Number.isInteger(timeout)) {
      addCheck(
        1,
        "fail",
        `timeoutInMinutes is ${timeout}, not an integer`,
        `Set timeoutInMinutes to an integer between ${MIN_TIMEOUT_MINUTES} and ${MAX_TIMEOUT_MINUTES}.`,
        "timeoutInMinutes",
      );
    } else if (timeout > MAX_TIMEOUT_MINUTES) {
      addCheck(
        1,
        "fail",
        `timeoutInMinutes is ${timeout} (over ${MAX_TIMEOUT_MINUTES})`,
        `Lower timeoutInMinutes to ${MAX_TIMEOUT_MINUTES} or less. Lambda MicroVM builds can run from ${MIN_TIMEOUT_MINUTES} to ${MAX_TIMEOUT_MINUTES} minutes.`,
        "timeoutInMinutes",
      );
    } else if (timeout < MIN_TIMEOUT_MINUTES) {
      addCheck(
        1,
        "fail",
        `timeoutInMinutes is ${timeout} (under ${MIN_TIMEOUT_MINUTES})`,
        `Raise timeoutInMinutes to at least ${MIN_TIMEOUT_MINUTES}. Lambda MicroVM builds can run from ${MIN_TIMEOUT_MINUTES} to ${MAX_TIMEOUT_MINUTES} minutes.`,
        "timeoutInMinutes",
      );
    } else {
      addCheck(1, "pass", `timeoutInMinutes is ${timeout}`, undefined, "timeoutInMinutes");
    }
  }

  // 3. Managed Lambda MicroVM image, CODEBUILD pull creds, no private registry
  {
    const imageTag = imageTagOf(originalImage);
    const repoOk = originalImage.startsWith(MICROVM_IMAGE_PREFIX);
    const tagOk = imageTag !== undefined && isRuntimeTag(imageTag);
    const pullOk = originalPull.toUpperCase() !== "SERVICE_ROLE";
    const issues: string[] = [];
    if (!originalImage) issues.push("environment.image is missing");
    else if (!repoOk) {
      issues.push(`environment.image is ${originalImage} (not ${MICROVM_IMAGE_REPO}:<tag>)`);
    } else if (!tagOk) {
      issues.push(`image tag ${imageTag ?? "(none)"} is not a supported Lambda MicroVM runtime`);
    }
    if (!pullOk) issues.push(`imagePullCredentialsType is ${originalPull}`);
    if (project.hasRegistryCredential) {
      issues.push("registryCredential is set (private registry credentials are not supported)");
    }
    const imagePass = issues.length === 0;
    const imageLine = imagePass ? "environment.image" : "environment.image";
    addCheck(
      2,
      imagePass ? "pass" : "fail",
      imagePass
        ? `environment.image is ${originalImage} (managed Lambda MicroVM image)`
        : issues.join("; "),
      imagePass
        ? undefined
        : `Use ${migratedImage} (supported tags: ${SUPPORTED_RUNTIME_TAGS.join(", ")}), set imagePullCredentialsType to CODEBUILD, and remove registryCredential. Custom images, private registries, SERVICE_ROLE image pulls, and custom entrypoints are rejected.`,
      imageLine,
    );
  }

  // 4. No VPC config and no EFS file systems
  {
    const issues: string[] = [];
    if (project.hasVpcConfig) {
      issues.push(`vpcConfig is set${project.vpcSummary ? ` (${project.vpcSummary})` : ""}`);
    }
    if (project.fileSystemLocationCount > 0) {
      issues.push(
        `${project.fileSystemLocationCount} fileSystemLocation${project.fileSystemLocationCount === 1 ? "" : "s"} (Amazon EFS)`,
      );
    }
    const pass = issues.length === 0;
    addCheck(
      3,
      pass ? "pass" : "fail",
      pass ? "No vpcConfig and no EFS fileSystemLocations" : issues.join("; "),
      pass
        ? undefined
        : "Remove vpcConfig and fileSystemLocations. MicroVM builds run outside your VPC and cannot mount Amazon EFS; fetch private dependencies through public endpoints or avoid EFS.",
      project.hasVpcConfig ? "vpcConfig" : "fileSystemLocations",
    );
  }

  // 5. No reserved capacity fleets or computeConfiguration
  {
    const issues: string[] = [];
    if (project.fleetArn !== undefined) {
      issues.push(
        project.fleetArn
          ? `environment.fleet is set (${project.fleetArn})`
          : "environment.fleet is set",
      );
    }
    if (project.hasComputeConfiguration) {
      issues.push("environment.computeConfiguration is set");
    }
    const pass = issues.length === 0;
    addCheck(
      4,
      pass ? "pass" : "fail",
      pass ? "No fleet and no computeConfiguration" : issues.join("; "),
      pass
        ? undefined
        : "Remove environment.fleet and environment.computeConfiguration. Reserved capacity fleets and attribute-based compute are EC2-only; on-demand BUILD_MICROVM_* tiers are the only MicroVM compute.",
      "environment.fleet",
    );
  }

  // 6. No batch builds or BUILD_BATCH webhooks
  {
    const issues: string[] = [];
    if (project.hasBuildBatchConfig) issues.push("buildBatchConfig is set");
    if (project.webhookBuildType?.toUpperCase() === "BUILD_BATCH") {
      issues.push("webhook buildType is BUILD_BATCH");
    }
    const pass = issues.length === 0;
    addCheck(
      5,
      pass ? "pass" : "fail",
      pass ? "No buildBatchConfig and no BUILD_BATCH webhook" : issues.join("; "),
      pass
        ? undefined
        : "Remove buildBatchConfig and change any webhook buildType to BUILD. Restructure the pipeline as separate projects or sequential start-build calls.",
      "buildBatchConfig",
    );
  }

  // 7. No local cache
  {
    const pass = !cacheUpper || cacheUpper === "NO_CACHE" || cacheUpper === "S3";
    addCheck(
      6,
      pass ? "pass" : "fail",
      pass
        ? cacheUpper
          ? `cache.type is ${cacheUpper}`
          : "cache is not set (treated as NO_CACHE)"
        : `cache.type is ${cacheType}`,
      pass
        ? undefined
        : "Set cache.type to NO_CACHE (or S3 with a bucket location). LOCAL and LOCAL_CUSTOM_CACHE are rejected on Lambda MicroVM.",
      "cache.type",
    );
  }
  addCheck(
    7,
    project.hasDockerServer ? "fail" : "pass",
    project.hasDockerServer ? "environment.dockerServer is set" : "No environment.dockerServer",
    project.hasDockerServer
      ? "Remove environment.dockerServer. To build Docker images on Lambda MicroVM, enable privilegedMode instead."
      : undefined,
    "environment.dockerServer",
  );

  // 9. No hostKernel
  {
    const pass = !project.hostKernel;
    addCheck(
      8,
      pass ? "pass" : "fail",
      pass ? "No environment.hostKernel" : `environment.hostKernel is ${project.hostKernel}`,
      pass
        ? undefined
        : "Remove environment.hostKernel. Lambda MicroVM manages the host kernel; hostKernel is an EC2-only setting.",
      "environment.hostKernel",
    );
  }
  addCheck(
    9,
    project.debugSessionEnabled ? "fail" : "pass",
    project.debugSessionEnabled
      ? "debugSessionEnabled is true"
      : "debugSessionEnabled is not enabled",
    project.debugSessionEnabled
      ? "Remove debugSessionEnabled or set it to false. Session Manager debugging is not supported on Lambda MicroVM."
      : undefined,
    "debugSessionEnabled",
  );

  const failedRules = checks.filter((check) => check.status === "fail").length;
  const passedRules = checks.length - failedRules;
  const verdict: "ready" | "blocked" = failedRules === 0 ? "ready" : "blocked";

  // Warnings
  if (options.region && !SUPPORTED_REGION_CODES.includes(options.region)) {
    warnings.push(
      `Region "${options.region}" is not one of the ${SUPPORTED_REGIONS.length} Regions that support Lambda MicroVM compute: ${SUPPORTED_REGION_CODES.join(", ")}.`,
    );
  }
  if (originalImage && /x86|windows|amazonlinux2-|amazonlinux-2/i.test(originalImage)) {
    warnings.push(
      `The original image ${originalImage} targets x86_64 or Windows. Lambda MicroVM is ARM64-only, so native binaries and Docker base images must be rebuilt for arm64.`,
    );
  }
  if (cacheUpper === "S3" && !project.cacheLocation) {
    warnings.push(
      "cache.type is S3 but no cache location is set. Add an S3 bucket location or use NO_CACHE.",
    );
  }
  if (
    project.buildspecText &&
    /\bdocker\s+(?:build|run|compose)\b/i.test(project.buildspecText) &&
    project.privilegedMode !== true
  ) {
    warnings.push(
      "The inline buildspec runs Docker commands but privilegedMode is not true. Set environment.privilegedMode to true so Docker works inside the MicroVM.",
    );
  }
  if (!project.environmentType && !project.image) {
    warnings.push(
      "The environment block is missing or empty; environment.type and image are required.",
    );
  }

  // Migration changes
  const changes: MigrationChange[] = [];
  const addChange = (field: string, from: string, to: string) => {
    if (from !== to) changes.push({ field, from, to });
  };
  addChange("environment.type", envType || "(missing)", MICROVM_ENV_TYPE);
  addChange("environment.computeType", originalCompute || "(missing)", selectedTier);
  addChange("environment.image", originalImage || "(missing)", migratedImage);
  if (originalPull && originalPull.toUpperCase() !== "CODEBUILD") {
    addChange("environment.imagePullCredentialsType", originalPull, "CODEBUILD");
  }
  if (project.hasRegistryCredential) {
    changes.push({ field: "environment.registryCredential", from: "(set)", to: "(removed)" });
  }
  if (project.hasDockerServer) {
    changes.push({ field: "environment.dockerServer", from: "(set)", to: "(removed)" });
  }
  if (project.hostKernel) {
    changes.push({ field: "environment.hostKernel", from: project.hostKernel, to: "(removed)" });
  }
  if (project.hasComputeConfiguration) {
    changes.push({
      field: "environment.computeConfiguration",
      from: "(set)",
      to: "(removed)",
    });
  }
  if (project.fleetArn !== undefined) {
    changes.push({
      field: "environment.fleet",
      from: project.fleetArn || "(set)",
      to: "(removed)",
    });
  }
  if (project.hasVpcConfig) {
    changes.push({ field: "vpcConfig", from: "(set)", to: "(removed)" });
  }
  if (project.fileSystemLocationCount > 0) {
    changes.push({
      field: "fileSystemLocations",
      from: `${project.fileSystemLocationCount} location${project.fileSystemLocationCount === 1 ? "" : "s"}`,
      to: "(removed)",
    });
  }
  if (project.hasBuildBatchConfig) {
    changes.push({ field: "buildBatchConfig", from: "(set)", to: "(removed)" });
  }
  if (project.webhookBuildType?.toUpperCase() === "BUILD_BATCH") {
    changes.push({ field: "webhook.buildType", from: "BUILD_BATCH", to: "BUILD" });
  }
  if (project.debugSessionEnabled) {
    changes.push({ field: "debugSessionEnabled", from: "true", to: "(removed)" });
  }
  const fixedTimeout = resolveTimeout(project);
  if (project.timeoutInMinutes !== undefined && fixedTimeout !== project.timeoutInMinutes) {
    addChange("timeoutInMinutes", String(project.timeoutInMinutes), String(fixedTimeout));
  } else if (project.timeoutInMinutes === undefined) {
    addChange("timeoutInMinutes", project.timeoutRaw ?? "(not set)", String(fixedTimeout));
  }
  if (cacheUpper && cacheUpper !== "NO_CACHE" && cacheUpper !== "S3") {
    changes.push({
      field: "cache.type",
      from: cacheType,
      to: project.cacheLocation ? "S3" : "NO_CACHE",
    });
  } else if (cacheUpper === "S3" && !project.cacheLocation) {
    changes.push({ field: "cache.type", from: "S3", to: "NO_CACHE" });
  }

  // Project name
  const name = options.nameOverride || project.name?.trim() || project.label || "codebuild-project";
  if (!options.nameOverride && !project.name?.trim()) {
    warnings.push(
      `Project name is missing; used "${name}". Set name explicitly before running the command.`,
    );
  }
  if (!isPlaceholder(name) && !/^[A-Za-z0-9][A-Za-z0-9_-]{1,149}$/.test(name)) {
    warnings.push(
      `Project name "${name}" does not match the CodeBuild pattern [A-Za-z0-9][A-Za-z0-9_-]{1,149}.`,
    );
  }

  // Migrated payload
  const envOut: Record<string, unknown> = {
    type: MICROVM_ENV_TYPE,
    computeType: selectedTier,
    image: migratedImage,
  };
  if (project.privilegedMode === true) envOut.privilegedMode = true;
  envOut.imagePullCredentialsType = "CODEBUILD";
  if (project.environmentVariables && project.environmentVariables.length > 0) {
    envOut.environmentVariables = project.environmentVariables;
  }

  let sourceOut: Record<string, unknown>;
  if (project.source && Object.keys(project.source).length > 0) {
    sourceOut = sanitizeDeep(project.source) as Record<string, unknown>;
  } else {
    sourceOut = { type: "NO_SOURCE" };
    warnings.push("No source block was found; the migrated JSON uses source.type=NO_SOURCE.");
  }

  let artifactsOut: Record<string, unknown>;
  if (project.artifacts && Object.keys(project.artifacts).length > 0) {
    artifactsOut = sanitizeDeep(project.artifacts) as Record<string, unknown>;
    if (typeof artifactsOut.type !== "string") artifactsOut.type = "NO_ARTIFACTS";
  } else {
    artifactsOut = { type: "NO_ARTIFACTS" };
  }

  let serviceRole = project.serviceRole?.trim();
  if (!serviceRole) {
    serviceRole = "<REPLACE:SERVICE_ROLE_ARN>";
  }

  let cacheOut: Record<string, unknown> | undefined;
  if (cacheUpper === "S3" && project.cacheLocation) {
    cacheOut = { type: "S3", location: project.cacheLocation };
    if (project.cacheModes && project.cacheModes.length > 0) cacheOut.modes = project.cacheModes;
  }

  const payload: Record<string, unknown> = {
    name,
    ...(project.description ? { description: project.description } : {}),
    source: sourceOut,
    artifacts: artifactsOut,
    environment: envOut,
    serviceRole,
    timeoutInMinutes: fixedTimeout,
    ...(cacheOut ? { cache: cacheOut } : {}),
    ...(project.logsConfig ? { logsConfig: sanitizeDeep(project.logsConfig) } : {}),
    ...(project.tags ? { tags: sanitizeDeep(project.tags) } : {}),
  };

  // Placeholders in the migrated payload
  const placeholderSet = new Set<string>();
  collectPlaceholders(payload, placeholderSet);
  const placeholders = [...placeholderSet];
  if (placeholders.length > 0) {
    warnings.push(
      placeholders.length === 1
        ? `Unresolved value kept as a placeholder: ${placeholders[0]}. Replace it before running the command.`
        : `Unresolved values kept as placeholders: ${placeholders.slice(0, 4).join(", ")}${placeholders.length > 4 ? ` (+${placeholders.length - 4} more)` : ""}. Replace them before running the command.`,
    );
  }

  const detected: DetectedSettings = {
    environmentType: envType || "(missing)",
    computeType: originalCompute || "(missing)",
    image: originalImage || "(missing)",
    timeout:
      project.timeoutInMinutes !== undefined
        ? `${project.timeoutInMinutes} min`
        : (project.timeoutRaw ?? "default 60 min"),
    cacheType: cacheType || "none",
  };

  const envParts = [
    `type=${MICROVM_ENV_TYPE}`,
    `computeType=${selectedTier}`,
    `image=${migratedImage}`,
  ];
  if (project.privilegedMode === true) envParts.push("privilegedMode=true");
  const sourceArgParts: string[] = [];
  if (typeof sourceOut.type === "string") sourceArgParts.push(`type=${sourceOut.type}`);
  if (typeof sourceOut.location === "string") {
    sourceArgParts.push(`location=${sourceOut.location}`);
  }
  const artifactsArgParts = [
    `type=${typeof artifactsOut.type === "string" ? artifactsOut.type : "NO_ARTIFACTS"}`,
  ];
  if (typeof artifactsOut.location === "string") {
    artifactsArgParts.push(`location=${artifactsOut.location}`);
  }
  const cliParts = [
    `  --name ${shellQuote(name)}`,
    ...(sourceArgParts.length > 0 ? [`  --source ${shellQuote(sourceArgParts.join(","))}`] : []),
    `  --artifacts ${shellQuote(artifactsArgParts.join(","))}`,
    `  --service-role ${shellQuote(serviceRole)}`,
    `  --timeout-in-minutes ${fixedTimeout}`,
    `  --environment ${shellQuote(envParts.join(","))}`,
    ...(cacheOut
      ? [`  --cache ${shellQuote(`type=S3,location=${project.cacheLocation ?? ""}`)}`]
      : []),
    ...(options.region ? [`  --region ${shellQuote(options.region)}`] : []),
  ];
  const cliCommand = `aws codebuild create-project \\\n${cliParts.join(" \\\n")}`;

  if (tierInfo.computeType !== selectedTier) {
    warnings.push(
      `Selected compute type ${selectedTier} is not a recognized BUILD_MICROVM_* tier.`,
    );
  }

  return {
    label: project.label,
    format: project.format,
    name,
    line: project.line,
    verdict,
    failedRules,
    passedRules,
    checks,
    warnings,
    changes,
    placeholders,
    computeType: selectedTier,
    runtimeTag: selectedTag,
    timeoutInMinutes: fixedTimeout,
    detected,
    migratedPayload: payload,
    fileName: `${slugifyFileName(name)}.json`,
    cliCommand,
  };
}

/* ------------------------------------------------------------------ */
/* Text output builders                                                */
/* ------------------------------------------------------------------ */

function buildReportText(result: {
  formatSummary: string;
  projects: AnalyzedProject[];
  stats: AnalyzeStats;
}): string {
  const { projects } = result;
  const out: string[] = [];
  out.push("AWS CodeBuild Lambda MicroVM readiness report");
  out.push(
    'Rules source: AWS CodeBuild User Guide, "Run builds on Lambda MicroVM compute" (Limitations).',
  );
  out.push(`Input format: ${result.formatSummary}`);
  out.push(`Projects analyzed: ${projects.length}`);
  if (result.stats.blocked > 0) {
    out.push(
      `Verdict: BLOCKED — ${result.stats.rulesFailed} rule failure${result.stats.rulesFailed === 1 ? "" : "s"} across ${result.stats.blocked} of ${projects.length} project${projects.length === 1 ? "" : "s"}`,
    );
  } else {
    out.push(
      `Verdict: READY — all ${RULE_COUNT} rules pass for every project (${result.stats.rulesPassed} of ${projects.length * RULE_COUNT} checks)`,
    );
  }

  projects.forEach((project, index) => {
    out.push("");
    out.push("------------------------------------------------------------------------");
    const labelSuffix =
      project.label && project.label !== project.name && !/^Project(?: \d+)?$/.test(project.label)
        ? ` (${project.label})`
        : "";
    out.push(`Project ${index + 1}: ${project.name}${labelSuffix} — ${project.format}`);
    if (project.line !== undefined) out.push(`Location: line ${project.line}`);
    out.push(
      `Verdict: ${
        project.verdict === "ready"
          ? `READY — ${RULE_COUNT} of ${RULE_COUNT} rules pass`
          : `BLOCKED — ${project.failedRules} of ${RULE_COUNT} rules failed`
      }`,
    );
    out.push(
      `Detected: type=${project.detected.environmentType} · computeType=${project.detected.computeType} · image=${project.detected.image} · timeout=${project.detected.timeout} · cache=${project.detected.cacheType}`,
    );
    out.push(
      `Selected target: ${formatTierSummary(MICROVM_COMPUTE_TIERS.find((tier) => tier.computeType === project.computeType) ?? MICROVM_COMPUTE_TIERS[2])}`,
    );
    out.push(`Runtime image: ${MICROVM_IMAGE_PREFIX}${project.runtimeTag}`);
    out.push("");
    out.push(`Hard rejection rules (${RULE_COUNT} checked)`);
    for (const check of project.checks) {
      const lineSuffix = check.line !== undefined ? ` (line ${check.line})` : "";
      out.push(
        `  [${check.status === "pass" ? "PASS" : "FAIL"}] ${check.number}. ${check.title}${lineSuffix}`,
      );
      out.push(`         Found: ${check.found}`);
      if (check.fix) out.push(`         Fix: ${check.fix}`);
    }
    out.push("");
    if (project.warnings.length > 0) {
      out.push("Warnings");
      for (const warning of project.warnings) out.push(`  - ${warning}`);
      out.push("");
    }
    out.push("Migration changes (applied to Migrated JSON and CLI command)");
    if (project.changes.length === 0) {
      out.push(
        "  - None. The config already matches the selected Lambda MicroVM tier and runtime.",
      );
    } else {
      for (const change of project.changes) {
        out.push(`  - ${change.field}: ${change.from} -> ${change.to}`);
      }
    }
  });

  out.push("");
  out.push("------------------------------------------------------------------------");
  out.push("Summary");
  out.push(
    `  Projects: ${projects.length} (${result.stats.blocked} blocked, ${result.stats.ready} ready)`,
  );
  out.push(`  Rules passed: ${result.stats.rulesPassed} / ${projects.length * RULE_COUNT}`);
  out.push(`  Warnings: ${result.stats.warnings}`);
  if (result.stats.placeholders > 0) {
    out.push(`  Placeholders to replace before running: ${result.stats.placeholders}`);
  }
  const tiers = [...new Set(projects.map((project) => project.computeType))];
  if (tiers.length === 1) {
    const tier = MICROVM_COMPUTE_TIERS.find((item) => item.computeType === tiers[0]);
    out.push(`  Tier: ${tier ? formatTierSummary(tier) : tiers[0]}`);
  } else {
    out.push(`  Tiers: ${tiers.join(", ")}`);
  }
  out.push(
    "  Next step: review the Migrated JSON tab, then run the command in the CLI command tab.",
  );
  return out.join("\n");
}

function buildCliText(projects: AnalyzedProject[], region: string, fileNames: string[]): string {
  const out: string[] = [];
  projects.forEach((project, index) => {
    const tier = MICROVM_COMPUTE_TIERS.find((item) => item.computeType === project.computeType);
    out.push(
      `# Project ${index + 1}: ${project.name} — ${project.format} — ${project.verdict === "ready" ? `READY (${RULE_COUNT}/${RULE_COUNT} rules pass)` : `BLOCKED (${project.failedRules}/${RULE_COUNT} rules failed before migration)`}`,
    );
    if (tier) out.push(`# Tier: ${formatTierSummary(tier)}`);
    out.push(project.cliCommand);
    out.push("");
    out.push(`# Full project JSON (environment variables, logs, inline buildspec):`);
    out.push(`# Save the Migrated JSON tab as '${fileNames[index]}', then run:`);
    out.push(
      `aws codebuild create-project --cli-input-json file://${fileNames[index]}${region ? ` --region ${shellQuote(region)}` : ""}`,
    );
    out.push(
      "# Existing project? Use the same flags with update-project instead of create-project.",
    );
    out.push("");
  });

  out.push("# BUILD_MICROVM_* compute types (base -> peak, max disk)");
  for (const tier of MICROVM_COMPUTE_TIERS) {
    const baseVcpu = tier.baseVcpu === 1 ? "1 vCPU" : `${tier.baseVcpu} vCPUs`;
    const peakVcpu = tier.peakVcpu === 1 ? "1 vCPU" : `${tier.peakVcpu} vCPUs`;
    out.push(
      `#   ${tier.computeType.padEnd(25)} ${tier.baseMemory.padEnd(9)} base / ${tier.peakMemory.padEnd(7)} peak (${baseVcpu} -> ${peakVcpu})  ${tier.maxDisk} disk`,
    );
  }
  if (projects.length > 0) {
    out.push("# Change the tier for a single build with computeTypeOverride:");
    out.push(
      `aws codebuild start-build --project-name ${shellQuote(projects[0].name)} --compute-type-override BUILD_MICROVM_BASE_4GB`,
    );
  }
  return out.join("\n");
}

/* ------------------------------------------------------------------ */
/* Public entrypoint                                                   */
/* ------------------------------------------------------------------ */

export function analyzeCodeBuildConfig(request: AnalyzeRequest): AnalyzeResult {
  const config = typeof request.config === "string" ? request.config : "";
  if (!config.trim()) {
    return {
      ok: false,
      error:
        "Paste a CodeBuild project JSON, CloudFormation template, or Terraform aws_codebuild_project config first, or click Load Example.",
    };
  }
  if (config.length > MAX_CONFIG_CHARS) {
    return {
      ok: false,
      error: `Config is ${config.length.toLocaleString("en-US")} characters, over the ${MAX_CONFIG_CHARS.toLocaleString("en-US")}-character limit.`,
    };
  }
  const requestedTier = (request.computeType ?? "").trim();
  if (requestedTier && requestedTier !== "auto" && !isComputeTier(requestedTier)) {
    return {
      ok: false,
      error: `computeType "${requestedTier}" is not a BUILD_MICROVM_* tier. Use one of: ${COMPUTE_TYPES.join(", ")}.`,
    };
  }
  const requestedRuntime = (request.runtimeTag ?? "").trim();
  if (requestedRuntime && requestedRuntime !== "auto" && !isRuntimeTag(requestedRuntime)) {
    return {
      ok: false,
      error: `runtimeTag "${requestedRuntime}" is not a supported Lambda MicroVM image tag. Use one of: ${SUPPORTED_RUNTIME_TAGS.join(", ")}.`,
    };
  }

  const parsed = parseConfigInput(config);
  if (!parsed.ok) return parsed;
  const region = (request.region ?? "").trim();
  const nameOverride = (request.projectName ?? "").trim();
  const multiProject = parsed.projects.length > 1;
  const projects = parsed.projects.map((project) =>
    analyzeProject(project, {
      tier: resolveComputeType(requestedTier, project.computeType),
      runtimeTag: resolveRuntimeTag(requestedRuntime, project.image),
      region,
      nameOverride: multiProject ? "" : nameOverride,
      multiProject,
    }),
  );

  // Ensure unique CLI JSON file names.
  const usedNames = new Map<string, number>();
  const fileNames = projects.map((project) => {
    const base = project.fileName.replace(/\.json$/, "");
    const count = (usedNames.get(base) ?? 0) + 1;
    usedNames.set(base, count);
    const fileName = count === 1 ? `${base}.json` : `${base}-${count}.json`;
    project.fileName = fileName;
    return fileName;
  });

  const stats: AnalyzeStats = {
    projects: projects.length,
    ready: projects.filter((project) => project.verdict === "ready").length,
    blocked: projects.filter((project) => project.verdict === "blocked").length,
    rulesFailed: projects.reduce((total, project) => total + project.failedRules, 0),
    rulesPassed: projects.reduce((total, project) => total + project.passedRules, 0),
    warnings: projects.reduce((total, project) => total + project.warnings.length, 0),
    placeholders: new Set(projects.flatMap((project) => project.placeholders)).size,
  };

  const reportText = buildReportText({
    formatSummary: parsed.formatSummary,
    projects,
    stats,
  });
  const migratedJsonText = JSON.stringify(
    projects.length === 1
      ? projects[0].migratedPayload
      : projects.map((project) => project.migratedPayload),
    null,
    2,
  );
  const cliText = buildCliText(projects, region, fileNames);

  return {
    ok: true,
    formatSummary: parsed.formatSummary,
    projects,
    reportText,
    migratedJsonText,
    cliText,
    stats,
  };
}
