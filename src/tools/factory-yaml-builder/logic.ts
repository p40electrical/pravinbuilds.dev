export type SpecVersion = "0.2.0" | "v1alpha1";
export type CodeForge = "github" | "gitlab" | "azure-devops";

export interface RepoConfig {
  id: string;
  owner: string;
  name: string;
}

export interface TransitionConfig {
  id: string;
  stage: string;
  when: string;
}

export interface GateConfig {
  enabled: boolean;
  name: string;
  when: string;
  prompt: string;
  outputs: string;
}

export interface StageConfig {
  id: string;
  name: string;
  worker: string;
  prompt: string;
  gate: GateConfig;
  transitions: TransitionConfig[];
}

export interface FactoryConfig {
  specVersion: SpecVersion;
  name: string;
  description: string;
  codeForge: CodeForge;
  repositories: RepoConfig[];
  model: string;
  runner: string;
  stages: StageConfig[];
}

export const DEFAULT_CONFIG: FactoryConfig = {
  specVersion: "0.2.0",
  name: "payments-factory",
  description: "Ships reviewed fixes and features for the payments service.",
  codeForge: "github",
  repositories: [{ id: "repo-1", owner: "acme", name: "payments-service" }],
  model: "claude-sonnet-4-6",
  runner: "",
  stages: [
    {
      id: "stage-1",
      name: "plan",
      worker: "foreman",
      prompt: "Propose a short plan. Do not edit code.",
      gate: {
        enabled: true,
        name: "plan-review",
        when: "Before implementation starts.",
        prompt: "Approve this plan or request changes.",
        outputs: "Approval, or requested changes to the plan.",
      },
      transitions: [
        { id: "transition-1", stage: "plan", when: "The plan-review answer requests changes." },
        {
          id: "transition-2",
          stage: "implement",
          when: "The plan-review answer approves the plan.",
        },
      ],
    },
    {
      id: "stage-2",
      name: "implement",
      worker: "implementer",
      prompt: "Implement the approved plan, run tests and linters, and open a pull request.",
      gate: { enabled: false, name: "", when: "", prompt: "", outputs: "" },
      transitions: [{ id: "transition-3", stage: "review", when: "" }],
    },
    {
      id: "stage-3",
      name: "review",
      worker: "reviewer",
      prompt:
        "Review the pull request against repository standards. Request changes when tests are missing.",
      gate: { enabled: false, name: "", when: "", prompt: "", outputs: "" },
      transitions: [{ id: "transition-4", stage: "end", when: "" }],
    },
  ],
};

export const EMPTY_CONFIG: FactoryConfig = {
  specVersion: "0.2.0",
  name: "",
  description: "",
  codeForge: "github",
  repositories: [{ id: "repo-empty", owner: "", name: "" }],
  model: "claude-sonnet-4-6",
  runner: "",
  stages: [],
};

export type Severity = "error" | "warning" | "info";

export interface Finding {
  severity: Severity;
  path: string;
  message: string;
  line?: number;
  column?: number;
}

export interface ValidationStats {
  stages: number;
  gates: number;
  transitions: number;
  repositories: number;
  workers: number;
}

export interface ValidationResult {
  ok: boolean;
  specVersion: string | null;
  findings: Finding[];
  counts: { errors: number; warnings: number; info: number };
  stats: ValidationStats;
  companionFiles: string[];
  report: string;
}

export type BuildResult = { ok: true; yaml: string } | { ok: false; error: string };

export const MAX_INPUT_BYTES = 262_144;

const RESERVED_STAGE_NAMES = new Set(["start", "end", "foreman"]);
const SHARED_BLUEPRINT_RE = /^warp\/[a-z0-9][a-z0-9_-]*@[^@\s][^@\r\n]*$/;
const WARP_CODE_FORGES = new Set(["GITHUB", "GITLAB", "AZURE_DEVOPS"]);

const ROOT_KEYS_020 = new Set([
  "schemaVersion",
  "name",
  "description",
  "codeForges",
  "repositories",
  "secrets",
  "mcpServers",
  "hooks",
  "networkPolicy",
  "cloudProviders",
  "integrations",
  "workerDefaults",
  "scorerDefaults",
  "blueprint",
]);

const ROOT_KEYS_WARP = new Set([
  "schemaVersion",
  "name",
  "description",
  "alias",
  "repositories",
  "codeForges",
  "secrets",
  "mcpServers",
  "hooks",
  "networkPolicy",
  "cloudProviders",
  "providers",
  "integrations",
  "workerDefaults",
  "agentDefaults",
  "scorerDefaults",
  "blueprint",
  "github",
  "experimental",
  "credentialStrategy",
  "compactOnCacheTTLExpiry",
  "restrictFollowupsToStarter",
  "allowServiceAccountFollowups",
  "automations",
  "selfImprovement",
  "benchmarkRepoSubstitutions",
  "coordinatorAgent",
]);

const WORKER_DEFAULTS_KEYS_020 = new Set([
  "model",
  "harness",
  "runner",
  "secrets",
  "mcpServers",
  "hooks",
]);

const WORKER_DEFAULTS_KEYS_WARP = new Set([
  ...WORKER_DEFAULTS_KEYS_020,
  "environmentId",
  "workerHost",
  "computerUseModel",
  "assignmentCommands",
  "prewarmedPool",
]);

const STAGE_KEYS = new Set([
  "displayName",
  "description",
  "worker",
  "extends",
  "params",
  "staffing",
  "workers",
  "gateOverrides",
  "inputs",
  "outputs",
  "prompt",
  "gates",
  "loopIn",
  "to",
  "start",
  "stages",
]);

const GATE_KEYS = new Set(["when", "prompt", "outputs"]);
const HARNESS_KEYS = new Set(["type", "model", "reasoningLevel", "auth"]);
const AUTH_KEYS = new Set(["source", "secretName"]);
const MCP_ENTRY_KEYS = new Set(["command", "args", "env", "url", "headers", "warpId"]);
const HOOK_KEYS = new Set(["format", "path", "repository", "strict", "onAsk", "allowDeferred"]);
const REPO_KEYS = new Set(["owner", "name", "codeForge", "deferred"]);
const NETWORK_POLICY_KEYS = new Set(["allowedHosts", "deniedHosts"]);
const INTEGRATION_KEYS_020 = new Set(["type"]);
const INTEGRATION_KEYS_WARP = new Set(["type", "slack", "microsoft-teams", "linear", "jira"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isStringOrNull(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function addFinding(
  findings: Finding[],
  severity: Severity,
  path: string,
  message: string,
  line?: number,
  column?: number,
): void {
  const finding: Finding = { severity, path, message };
  if (line !== undefined) finding.line = line;
  if (column !== undefined) finding.column = column;
  findings.push(finding);
}

function checkAllowedKeys(
  value: Record<string, unknown>,
  allowed: Set<string>,
  path: string,
  findings: Finding[],
  allowExtensions: boolean,
): void {
  for (const key of Object.keys(value)) {
    if (allowed.has(key)) continue;
    if (allowExtensions && key.startsWith("x-")) continue;
    addFinding(
      findings,
      "error",
      path ? `${path}.${key}` : key,
      `Unknown field "${key}". Remove it or move platform-specific settings under an "x-" extension key.`,
    );
  }
}

interface ParseSuccess {
  ok: true;
  value: unknown;
}

interface ParseFailure {
  ok: false;
  error: string;
  line?: number;
  column?: number;
}

type ParseResult = ParseSuccess | ParseFailure;

interface SrcLine {
  indent: number;
  text: string;
  lineNo: number;
}

class YamlError extends Error {
  line: number;
  column: number;

  constructor(message: string, line: number, column: number) {
    super(message);
    this.name = "YamlError";
    this.line = line;
    this.column = column;
  }
}

function failYaml(message: string, line: number, column: number): never {
  throw new YamlError(message, line, column);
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
  return value;
}

function unquoteKey(rawKey: string, line: number, column: number): string {
  const key = rawKey.trim();
  if (key === "") failYaml("Found a colon without a key name.", line, column);
  if (key.startsWith('"') || key.startsWith("'")) {
    const parsed = parseQuoted(key, line, column);
    return String(parsed);
  }
  if (key.includes('"') || key.includes("'")) {
    failYaml(`Unquoted key "${key}" contains a quote character.`, line, column);
  }
  return key;
}

function parseDoubleQuoted(text: string, line: number, column: number): string {
  if (!/^"(?:[^"\\]|\\.)*"$/.test(text)) {
    failYaml("Unterminated or invalid double-quoted string.", line, column);
  }
  try {
    return JSON.parse(text) as string;
  } catch {
    failYaml(
      'Invalid escape sequence in double-quoted string. Use \\\\, \\", \\n, \\t, or \\uXXXX.',
      line,
      column,
    );
  }
}

function parseSingleQuoted(text: string, line: number, column: number): string {
  if (!/^'(?:[^']|'')*'$/.test(text)) {
    failYaml("Unterminated single-quoted string.", line, column);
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
    if (ch === undefined) failYaml("Unexpected end of inline value.", line, column + pos);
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
        failYaml("Expected a comma or a closing bracket in the inline array.", line, column + pos);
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
          failYaml("Expected a colon inside the inline object.", line, column + pos);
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
        failYaml("Expected a comma or a closing brace in the inline object.", line, column + pos);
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
    failYaml("Unexpected characters after the inline value.", line, column + pos);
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
      failYaml(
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
        failYaml(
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
      failYaml(
        `Expected "key: value" but found "${trimmed.slice(0, 48)}". A YAML line must be a mapping entry.`,
        lineNo,
        baseColumn,
      );
    }

    const key = unquoteKey(pair.key, lineNo, baseColumn);
    if (Object.hasOwn(result, key)) {
      failYaml(`Duplicate key "${key}". Remove one of the repeated keys.`, lineNo, baseColumn);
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
      failYaml("Tabs cannot indent YAML. Use spaces.", startLine + offset, indent + 1);
    }
    return {
      indent,
      text: raw.slice(indent).trimEnd(),
      lineNo: startLine + offset,
    };
  });
}

function parseYaml(input: string): ParseResult {
  const rawText = input.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const rawLines = rawText.split("\n");

  let start = 0;
  while (start < rawLines.length && rawLines[start].trim() === "") start++;
  if (start >= rawLines.length) {
    return { ok: false, error: "Input is empty. Paste a factory.yaml document." };
  }
  if (rawLines[start].trim() === "---") start++;

  let end = rawLines.length;
  while (end > start && rawLines[end - 1].trim() === "") end--;
  if (end > start && rawLines[end - 1].trim() === "...") end--;

  try {
    const lines = buildSrcLines(rawLines.slice(start, end), start + 1);
    const first = skipBlank(lines, 0);
    if (first >= lines.length) {
      return { ok: false, error: "Input is empty. Paste a factory.yaml document." };
    }
    if (lines[first].indent > 0) {
      failYaml(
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
        failYaml("Only one YAML document is supported.", line.lineNo, line.indent + 1);
      }
      failYaml(
        `Unexpected content "${line.text.slice(0, 40)}" after the YAML mapping ended.`,
        line.lineNo,
        line.indent + 1,
      );
    }
    if (!isRecord(value)) {
      failYaml("factory.yaml must be a YAML mapping of key: value pairs.", lines[first].lineNo, 1);
    }
    return { ok: true, value };
  } catch (error) {
    if (error instanceof YamlError) {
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

const RESERVED_PLAIN_SCALARS = /^(true|false|null|yes|no|on|off|y|n|~)$/i;
const NUMERIC_SCALAR_RE = /^-?\d+(\.\d+)?([eE][+-]?\d+)?$/;
const DATE_LIKE_RE = /^\d{4}-\d{2}-\d{2}/;
const PLAIN_SCALAR_RE = /^[A-Za-z0-9_][A-Za-z0-9_ ./@-]*$/;

function isPlainScalar(value: string): boolean {
  if (value.endsWith(" ") || value.length === 0) return false;
  if (RESERVED_PLAIN_SCALARS.test(value)) return false;
  if (NUMERIC_SCALAR_RE.test(value)) return false;
  if (DATE_LIKE_RE.test(value)) return false;
  return PLAIN_SCALAR_RE.test(value);
}

function keyText(key: string): string {
  return /^[A-Za-z_][A-Za-z0-9_-]*$/.test(key) ? key : JSON.stringify(key);
}

function scalarText(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "null";
  if (typeof value === "string") return isPlainScalar(value) ? value : JSON.stringify(value);
  return JSON.stringify(value);
}

function isScalarArray(value: unknown[]): boolean {
  return value.every((item) => item === null || typeof item !== "object");
}

function renderInto(value: unknown, indent: number, lines: string[]): void {
  const pad = "  ".repeat(indent);

  if (Array.isArray(value)) {
    if (value.length === 0) {
      lines.push(`${pad}[]`);
      return;
    }
    for (const item of value) {
      if (item !== null && typeof item === "object") {
        const childLines: string[] = [];
        renderInto(item, indent + 1, childLines);
        const first = childLines[0] ?? "";
        childLines[0] = `${pad}- ${first.slice((indent + 1) * 2)}`;
        lines.push(...childLines);
      } else {
        lines.push(`${pad}- ${scalarText(item)}`);
      }
    }
    return;
  }

  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) {
      lines.push(`${pad}{}`);
      return;
    }
    for (const [key, entry] of entries) {
      const label = `${pad}${keyText(key)}:`;
      if (Array.isArray(entry)) {
        if (entry.length === 0) lines.push(`${label} []`);
        else if (isScalarArray(entry) && entry.length <= 6) {
          lines.push(`${label} [${entry.map(scalarText).join(", ")}]`);
        } else {
          lines.push(label);
          renderInto(entry, indent + 1, lines);
        }
      } else if (entry !== null && typeof entry === "object") {
        if (Object.keys(entry as Record<string, unknown>).length === 0) {
          lines.push(`${label} {}`);
        } else {
          lines.push(label);
          renderInto(entry, indent + 1, lines);
        }
      } else {
        lines.push(`${label} ${scalarText(entry)}`);
      }
    }
    return;
  }

  lines.push(`${pad}${scalarText(value)}`);
}

/** Minimal deterministic YAML writer so the tool adds no dependency. */
export function toYaml(value: unknown): string {
  const lines: string[] = [];
  renderInto(value, 0, lines);
  return `${lines.join("\n")}\n`;
}

function forgeValue(version: SpecVersion, forge: CodeForge): string {
  if (version === "v1alpha1") {
    if (forge === "github") return "GITHUB";
    if (forge === "gitlab") return "GITLAB";
    return "AZURE_DEVOPS";
  }
  return forge;
}

function defaultModel(version: SpecVersion): string {
  return version === "v1alpha1" ? "auto" : "claude-sonnet-4-6";
}

export function buildFactoryYaml(config: FactoryConfig): BuildResult {
  const name = config.name.trim();
  if (!name) return { ok: false, error: "Enter a factory name." };

  const repositories = config.repositories
    .map((repo) => ({ owner: repo.owner.trim(), name: repo.name.trim() }))
    .filter((repo) => repo.owner.length > 0 || repo.name.length > 0);
  if (repositories.length === 0) {
    return { ok: false, error: "Add at least one repository with an owner and name." };
  }
  for (const repo of repositories) {
    if (!repo.owner || !repo.name) {
      return { ok: false, error: "Every repository needs both an owner and a name." };
    }
  }

  const stageNames = new Set<string>();
  for (const stage of config.stages) {
    const stageName = stage.name.trim();
    if (!stageName) return { ok: false, error: "Every blueprint stage needs a name." };
    if (stageNames.has(stageName)) {
      return { ok: false, error: `Duplicate blueprint stage name "${stageName}".` };
    }
    stageNames.add(stageName);
  }

  const root: Record<string, unknown> = {
    name,
  };
  if (config.description.trim()) root.description = config.description.trim();
  root.codeForges = [forgeValue(config.specVersion, config.codeForge)];
  root.repositories = repositories;
  root.workerDefaults = {
    model: config.model.trim() || defaultModel(config.specVersion),
  };
  if (config.runner.trim()) {
    (root.workerDefaults as Record<string, unknown>).runner = config.runner.trim();
  }

  if (config.stages.length > 0) {
    const stages: Record<string, unknown> = {};
    for (const stage of config.stages) {
      const stageName = stage.name.trim();
      const stageObject: Record<string, unknown> = {
        worker: stage.worker.trim() || "foreman",
      };
      if (stage.prompt.trim()) stageObject.prompt = stage.prompt.trim();

      if (stage.gate.enabled) {
        const gateName = stage.gate.name.trim();
        if (!gateName) {
          return { ok: false, error: `Approval gate for stage "${stageName}" needs a name.` };
        }
        const gate: Record<string, unknown> = {
          prompt: stage.gate.prompt.trim(),
          outputs: stage.gate.outputs.trim(),
        };
        if (stage.gate.when.trim()) gate.when = stage.gate.when.trim();
        stageObject.gates = { [gateName]: gate };
      }

      const transitions = stage.transitions
        .map((transition) => ({
          stage: transition.stage.trim(),
          when: transition.when.trim(),
        }))
        .filter((transition) => transition.stage.length > 0 || transition.when.length > 0);
      if (transitions.length === 0) {
        stageObject.to = "end";
      } else {
        for (const transition of transitions) {
          if (!transition.stage) {
            return {
              ok: false,
              error: `Every transition in stage "${stageName}" needs a target stage or end.`,
            };
          }
        }
        if (transitions.length === 1 && !transitions[0].when) {
          stageObject.to = transitions[0].stage;
        } else {
          stageObject.to = transitions.map((transition) => ({
            stage: transition.stage,
            when: transition.when,
          }));
        }
      }
      stages[stageName] = stageObject;
    }

    root.blueprint = {
      worker: "foreman",
      start: { to: config.stages[0].name.trim() },
      stages,
    };
  }

  const body = toYaml(root);
  const header =
    config.specVersion === "0.2.0" ? 'schemaVersion: "0.2.0"\n' : "schemaVersion: v1alpha1\n";
  return { ok: true, yaml: `${header}${body}` };
}

const DEFAULT_BUILT = buildFactoryYaml(DEFAULT_CONFIG);
export const SAMPLE_YAML = DEFAULT_BUILT.ok ? DEFAULT_BUILT.yaml : "";

function validateEdges(
  value: unknown,
  path: string,
  siblingStages: Set<string>,
  allowEnd: boolean,
  findings: Finding[],
  allowExtensions: boolean,
): string[] {
  if (typeof value === "string") {
    const target = value.trim();
    if (!target) {
      addFinding(findings, "error", path, "Transition target cannot be empty.");
      return [];
    }
    if (target === "end") {
      if (!allowEnd) {
        addFinding(findings, "error", path, 'start.to cannot target "end".');
      }
      return [target];
    }
    if (!siblingStages.has(target)) {
      addFinding(
        findings,
        "error",
        path,
        `Transition targets "${target}", which is not a stage in this scope.`,
      );
    }
    return [target];
  }

  if (Array.isArray(value)) {
    if (value.length === 0) {
      addFinding(findings, "error", path, "Conditional transitions need at least one edge.");
      return [];
    }
    const targets: string[] = [];
    value.forEach((item, index) => {
      const itemPath = `${path}[${index}]`;
      if (!isRecord(item)) {
        addFinding(
          findings,
          "error",
          itemPath,
          "Each transition must be an object with stage and when.",
        );
        return;
      }
      checkAllowedKeys(item, new Set(["stage", "when"]), itemPath, findings, allowExtensions);
      if (!isNonEmptyString(item.stage)) {
        addFinding(
          findings,
          "error",
          `${itemPath}.stage`,
          "Transition stage must be a non-empty string.",
        );
      } else {
        const target = item.stage.trim();
        if (target === "end") {
          if (!allowEnd) {
            addFinding(findings, "error", `${itemPath}.stage`, 'start.to cannot target "end".');
          }
          targets.push(target);
        } else if (!siblingStages.has(target)) {
          addFinding(
            findings,
            "error",
            `${itemPath}.stage`,
            `Transition targets "${target}", which is not a stage in this scope.`,
          );
        } else {
          targets.push(target);
        }
      }
      if (!isNonEmptyString(item.when)) {
        addFinding(
          findings,
          "error",
          `${itemPath}.when`,
          "Conditional transitions need a non-empty when condition.",
        );
      }
    });
    return targets;
  }

  addFinding(
    findings,
    "error",
    path,
    "Transitions must be a stage name or an array of {stage, when} objects.",
  );
  return [];
}

function validateGateMap(
  value: unknown,
  path: string,
  findings: Finding[],
  stats: ValidationStats,
  allowExtensions: boolean,
): void {
  if (!isRecord(value)) {
    addFinding(findings, "error", path, "Gates must be a mapping of gate names to gate objects.");
    return;
  }
  const names = Object.keys(value);
  if (names.length === 0) {
    addFinding(findings, "error", path, "Gates must contain at least one gate.");
    return;
  }
  for (const gateName of names) {
    const gatePath = `${path}.${gateName}`;
    if (!gateName.trim()) {
      addFinding(findings, "error", gatePath, "Gate name cannot be empty.");
    }
    if (gateName.includes("/")) {
      addFinding(findings, "error", gatePath, 'Gate name cannot contain "/".');
    }
    const gate = value[gateName];
    if (!isRecord(gate)) {
      addFinding(findings, "error", gatePath, "Gate must be an object with prompt and outputs.");
      continue;
    }
    checkAllowedKeys(gate, GATE_KEYS, gatePath, findings, allowExtensions);
    if (!isNonEmptyString(gate.prompt)) {
      addFinding(
        findings,
        "error",
        `${gatePath}.prompt`,
        "Gate prompt must be a non-empty string.",
      );
    }
    if (!isNonEmptyString(gate.outputs)) {
      addFinding(
        findings,
        "error",
        `${gatePath}.outputs`,
        "Gate outputs must describe the accepted answers.",
      );
    }
    if (gate.when !== undefined && !isNonEmptyString(gate.when)) {
      addFinding(findings, "error", `${gatePath}.when`, "Gate when must be a non-empty string.");
    }
    stats.gates += 1;
  }
}

function validatePrompt(
  value: unknown,
  path: string,
  findings: Finding[],
  companionFiles: Set<string>,
  allowExtensions: boolean,
): void {
  if (typeof value === "string") {
    if (!value.trim()) {
      addFinding(findings, "error", path, "Stage prompt cannot be empty.");
    }
    return;
  }
  if (isRecord(value)) {
    checkAllowedKeys(value, new Set(["file"]), path, findings, allowExtensions);
    if (!isNonEmptyString(value.file)) {
      addFinding(findings, "error", `${path}.file`, "Prompt file must be a non-empty path.");
    } else {
      companionFiles.add(value.file.trim());
    }
    return;
  }
  addFinding(findings, "error", path, "Stage prompt must be text or an object with a file path.");
}

interface ScopeContext {
  rootWorker: string;
  ancestorWorkers: Set<string>;
  globalStageNames: Set<string>;
  findings: Finding[];
  stats: ValidationStats;
  workers: Set<string>;
  companionFiles: Set<string>;
  allowExtensions: boolean;
  isNested: boolean;
}

function validateScope(scope: Record<string, unknown>, path: string, context: ScopeContext): void {
  const { findings, stats, workers, companionFiles, allowExtensions } = context;

  if (!isNonEmptyString(scope.worker)) {
    addFinding(
      findings,
      "error",
      `${path}.worker`,
      "Scope worker must be a non-empty worker name.",
    );
  } else {
    const worker = scope.worker.trim();
    workers.add(worker);
    if (context.isNested && worker === context.rootWorker) {
      addFinding(
        findings,
        "error",
        `${path}.worker`,
        `The root foreman worker "${context.rootWorker}" cannot be staffed inside a nested scope.`,
      );
    }
    if (context.ancestorWorkers.has(worker)) {
      addFinding(
        findings,
        "error",
        `${path}.worker`,
        `Worker containment must be acyclic: worker "${worker}" cannot contain a scope staffed by itself.`,
      );
    }
  }

  if (!isRecord(scope.stages)) {
    addFinding(findings, "error", `${path}.stages`, "Stages must be a mapping of stage names.");
    return;
  }
  const stageEntries = Object.entries(scope.stages);
  if (stageEntries.length === 0) {
    addFinding(findings, "error", `${path}.stages`, "A blueprint scope needs at least one stage.");
    return;
  }

  const siblingStages = new Set<string>();
  for (const [stageName] of stageEntries) {
    const stagePath = `${path}.stages.${stageName}`;
    if (!stageName.trim()) {
      addFinding(findings, "error", stagePath, "Stage name cannot be empty.");
    }
    if (stageName.includes("/")) {
      addFinding(findings, "error", stagePath, 'Stage name cannot contain "/".');
    }
    if (RESERVED_STAGE_NAMES.has(stageName)) {
      addFinding(
        findings,
        "error",
        stagePath,
        `Stage name "${stageName}" is reserved. Use a different name.`,
      );
    }
    if (context.globalStageNames.has(stageName)) {
      addFinding(
        findings,
        "error",
        stagePath,
        `Stage name "${stageName}" is already used elsewhere in the blueprint.`,
      );
    }
    context.globalStageNames.add(stageName);
    siblingStages.add(stageName);
  }

  const adjacency = new Map<string, string[]>();
  const startTargets: string[] = [];
  if (!isRecord(scope.start)) {
    addFinding(
      findings,
      "error",
      `${path}.start`,
      "Scope start must be an object with a to field.",
    );
  } else {
    checkAllowedKeys(scope.start, new Set(["to"]), `${path}.start`, findings, allowExtensions);
    if (scope.start.to === undefined) {
      addFinding(findings, "error", `${path}.start.to`, "start.to is required.");
    } else {
      startTargets.push(
        ...validateEdges(
          scope.start.to,
          `${path}.start.to`,
          siblingStages,
          false,
          findings,
          allowExtensions,
        ),
      );
    }
  }

  for (const [stageName, rawStage] of stageEntries) {
    const stagePath = `${path}.stages.${stageName}`;
    stats.stages += 1;
    if (!isRecord(rawStage)) {
      addFinding(findings, "error", stagePath, "Stage must be an object.");
      continue;
    }
    checkAllowedKeys(rawStage, STAGE_KEYS, stagePath, findings, allowExtensions);

    if (rawStage.displayName !== undefined && rawStage.displayName !== null) {
      if (!isNonEmptyString(rawStage.displayName)) {
        addFinding(
          findings,
          "error",
          `${stagePath}.displayName`,
          "displayName must be a non-empty string or null.",
        );
      }
    }
    if (rawStage.description !== undefined && rawStage.description !== null) {
      if (typeof rawStage.description !== "string") {
        addFinding(
          findings,
          "error",
          `${stagePath}.description`,
          "description must be a string or null.",
        );
      }
    }
    if (rawStage.inputs !== undefined && typeof rawStage.inputs !== "string") {
      addFinding(findings, "error", `${stagePath}.inputs`, "inputs must be a string.");
    }
    if (rawStage.outputs !== undefined && typeof rawStage.outputs !== "string") {
      addFinding(findings, "error", `${stagePath}.outputs`, "outputs must be a string.");
    }

    if (rawStage.gates !== undefined) {
      validateGateMap(rawStage.gates, `${stagePath}.gates`, findings, stats, allowExtensions);
    }
    if (rawStage.loopIn !== undefined) {
      addFinding(
        findings,
        "warning",
        `${stagePath}.loopIn`,
        "loopIn is a deprecated alias. Use gates instead.",
      );
      validateGateMap(rawStage.loopIn, `${stagePath}.loopIn`, findings, stats, allowExtensions);
    }

    if (rawStage.to === undefined) {
      addFinding(findings, "error", `${stagePath}.to`, "Every stage needs a to transition.");
    } else {
      const targets = validateEdges(
        rawStage.to,
        `${stagePath}.to`,
        siblingStages,
        true,
        findings,
        allowExtensions,
      );
      adjacency.set(stageName, targets);
      stats.transitions += Array.isArray(rawStage.to) ? rawStage.to.length : 1;
    }

    if (rawStage.extends !== undefined) {
      if (
        !isNonEmptyString(rawStage.extends) ||
        !SHARED_BLUEPRINT_RE.test(rawStage.extends.trim())
      ) {
        addFinding(
          findings,
          "error",
          `${stagePath}.extends`,
          "extends must be a shared blueprint reference such as warp/core@^1.",
        );
      }
      for (const forbidden of ["worker", "prompt", "start", "stages"]) {
        if (rawStage[forbidden] !== undefined) {
          addFinding(
            findings,
            "error",
            `${stagePath}.${forbidden}`,
            `A stage with extends cannot also declare ${forbidden}.`,
          );
        }
      }
      continue;
    }

    const hasPrompt = rawStage.prompt !== undefined;
    const hasStart = rawStage.start !== undefined;
    const hasStages = rawStage.stages !== undefined;

    if (!isNonEmptyString(rawStage.worker)) {
      addFinding(
        findings,
        "error",
        `${stagePath}.worker`,
        "Stage worker must be a non-empty worker name.",
      );
    } else {
      const worker = rawStage.worker.trim();
      workers.add(worker);
      if (context.isNested && !hasStart && !hasStages && worker === context.rootWorker) {
        addFinding(
          findings,
          "error",
          `${stagePath}.worker`,
          `The root foreman worker "${context.rootWorker}" cannot be staffed inside a nested scope.`,
        );
      }
    }

    if (hasPrompt && (hasStart || hasStages)) {
      addFinding(
        findings,
        "error",
        stagePath,
        "A stage must be either a leaf with prompt or a nested scope with start and stages, not both.",
      );
    }

    if (hasPrompt) {
      validatePrompt(
        rawStage.prompt,
        `${stagePath}.prompt`,
        findings,
        companionFiles,
        allowExtensions,
      );
    }

    if (hasStart || hasStages) {
      if (!hasStart || !hasStages) {
        addFinding(findings, "error", stagePath, "A nested scope needs both start and stages.");
      } else {
        const nestedWorker = isNonEmptyString(rawStage.worker) ? rawStage.worker.trim() : "";
        const nestedScope: Record<string, unknown> = {
          worker: nestedWorker,
          start: rawStage.start,
          stages: rawStage.stages,
        };
        const nextAncestors = new Set(context.ancestorWorkers);
        if (isNonEmptyString(scope.worker)) nextAncestors.add(scope.worker.trim());
        validateScope(nestedScope, stagePath, {
          ...context,
          ancestorWorkers: nextAncestors,
          isNested: true,
        });
      }
    }

    if (!hasPrompt && !hasStart && !hasStages) {
      addFinding(
        findings,
        "error",
        stagePath,
        "Stage must declare either prompt (leaf) or both start and stages (nested scope).",
      );
    }
  }

  const reachable = new Set<string>();
  const queue = [...startTargets];
  while (queue.length > 0) {
    const current = queue.shift() as string;
    if (reachable.has(current)) continue;
    reachable.add(current);
    if (current === "end") continue;
    for (const next of adjacency.get(current) ?? []) {
      if (!reachable.has(next)) queue.push(next);
    }
  }
  if (!reachable.has("end")) {
    addFinding(
      findings,
      "error",
      `${path}.start.to`,
      "end must be reachable from start in this scope. Add a transition to end or fix the stage names.",
    );
  }
}

function validateHarness(
  value: unknown,
  path: string,
  findings: Finding[],
  allowExtensions: boolean,
  requireTypeAndModel: boolean,
): void {
  if (!isRecord(value)) {
    addFinding(findings, "error", path, "harness must be an object.");
    return;
  }
  checkAllowedKeys(value, HARNESS_KEYS, path, findings, allowExtensions);
  if (requireTypeAndModel) {
    if (!isNonEmptyString(value.type)) {
      addFinding(findings, "error", `${path}.type`, "harness.type is required.");
    }
    if (typeof value.model !== "string") {
      addFinding(findings, "error", `${path}.model`, "harness.model is required.");
    }
  } else if (
    value.type === undefined &&
    value.model === undefined &&
    value.reasoningLevel === undefined &&
    value.auth === undefined
  ) {
    addFinding(
      findings,
      "error",
      path,
      "harness override must declare at least one of type, model, reasoningLevel, or auth.",
    );
  }
  if (value.type !== undefined && value.type !== null && !isNonEmptyString(value.type)) {
    addFinding(
      findings,
      "error",
      `${path}.type`,
      "harness.type must be a non-empty string or null.",
    );
  }
  if (value.model !== undefined && value.model !== null && typeof value.model !== "string") {
    addFinding(findings, "error", `${path}.model`, "harness.model must be a string or null.");
  }
  if (
    value.reasoningLevel !== undefined &&
    value.reasoningLevel !== null &&
    !isNonEmptyString(value.reasoningLevel)
  ) {
    addFinding(
      findings,
      "error",
      `${path}.reasoningLevel`,
      "harness.reasoningLevel must be a non-empty string or null.",
    );
  }
  if (value.auth !== undefined && value.auth !== null) {
    if (!isRecord(value.auth)) {
      addFinding(findings, "error", `${path}.auth`, "harness.auth must be an object or null.");
    } else {
      checkAllowedKeys(value.auth, AUTH_KEYS, `${path}.auth`, findings, allowExtensions);
      if (value.auth.source !== "secret" && value.auth.source !== "environment") {
        addFinding(
          findings,
          "error",
          `${path}.auth.source`,
          'harness.auth.source must be "secret" or "environment".',
        );
      }
      if (value.auth.source === "secret" && !isNonEmptyString(value.auth.secretName)) {
        addFinding(
          findings,
          "error",
          `${path}.auth.secretName`,
          "harness.auth.secretName is required when source is secret.",
        );
      }
      if (value.auth.source === "environment" && value.auth.secretName !== undefined) {
        addFinding(
          findings,
          "error",
          `${path}.auth.secretName`,
          "harness.auth.secretName is not allowed when source is environment.",
        );
      }
    }
  }
}

function validateSecrets(
  value: unknown,
  path: string,
  findings: Finding[],
  uniqueRequired: boolean,
): void {
  if (!Array.isArray(value)) {
    addFinding(findings, "error", path, "secrets must be an array of secret names.");
    return;
  }
  const seen = new Set<string>();
  value.forEach((item, index) => {
    if (!isNonEmptyString(item)) {
      addFinding(findings, "error", `${path}[${index}]`, "Secret names must be non-empty strings.");
      return;
    }
    const name = item.trim();
    if (uniqueRequired && seen.has(name)) {
      addFinding(findings, "error", `${path}[${index}]`, `Duplicate secret name "${name}".`);
    }
    seen.add(name);
  });
}

function validateMcpServers(
  value: unknown,
  path: string,
  findings: Finding[],
  allowExtensions: boolean,
): void {
  if (!isRecord(value)) {
    addFinding(findings, "error", path, "mcpServers must be a mapping of server names to entries.");
    return;
  }
  for (const [name, rawEntry] of Object.entries(value)) {
    const entryPath = `${path}.${name}`;
    if (!name.trim()) {
      addFinding(findings, "error", entryPath, "MCP server name cannot be empty.");
    }
    if (!isRecord(rawEntry)) {
      addFinding(findings, "error", entryPath, "MCP server entry must be an object.");
      continue;
    }
    checkAllowedKeys(rawEntry, MCP_ENTRY_KEYS, entryPath, findings, allowExtensions);
    const hasCommand = rawEntry.command !== undefined;
    const hasUrl = rawEntry.url !== undefined;
    const hasWarpId = rawEntry.warpId !== undefined;
    if (hasCommand && hasUrl) {
      addFinding(
        findings,
        "error",
        entryPath,
        "Select either command or url for an MCP server, not both.",
      );
    }
    if (!hasCommand && !hasUrl && !hasWarpId) {
      addFinding(findings, "error", entryPath, "MCP server entry must declare command or url.");
    }
    if (hasCommand) {
      if (!isNonEmptyString(rawEntry.command)) {
        addFinding(
          findings,
          "error",
          `${entryPath}.command`,
          "command must be a non-empty string.",
        );
      }
      if (rawEntry.args !== undefined) {
        if (
          !Array.isArray(rawEntry.args) ||
          !rawEntry.args.every((item) => typeof item === "string")
        ) {
          addFinding(findings, "error", `${entryPath}.args`, "args must be an array of strings.");
        }
      }
      if (rawEntry.env !== undefined) {
        if (
          !isRecord(rawEntry.env) ||
          !Object.values(rawEntry.env).every((item) => typeof item === "string")
        ) {
          addFinding(
            findings,
            "error",
            `${entryPath}.env`,
            "env must be a mapping of string values.",
          );
        }
      }
    } else {
      if (rawEntry.args !== undefined || rawEntry.env !== undefined) {
        addFinding(findings, "error", entryPath, "args and env are only valid with command.");
      }
    }
    if (hasUrl) {
      if (typeof rawEntry.url !== "string" || !/^\s*https?:\/\/[^/\s]+/i.test(rawEntry.url)) {
        addFinding(
          findings,
          "error",
          `${entryPath}.url`,
          "url must be an absolute http or https URL.",
        );
      }
      if (rawEntry.headers !== undefined) {
        if (
          !isRecord(rawEntry.headers) ||
          !Object.values(rawEntry.headers).every((item) => typeof item === "string")
        ) {
          addFinding(
            findings,
            "error",
            `${entryPath}.headers`,
            "headers must be a mapping of string values.",
          );
        }
      }
    } else if (rawEntry.headers !== undefined) {
      addFinding(findings, "error", entryPath, "headers is only valid with url.");
    }
    if (hasWarpId && !isNonEmptyString(rawEntry.warpId)) {
      addFinding(findings, "error", `${entryPath}.warpId`, "warpId must be a non-empty string.");
    }
  }
}

interface RepoRef {
  owner: string;
  name: string;
  codeForge?: string;
}

function validateHooks(
  value: unknown,
  path: string,
  findings: Finding[],
  allowExtensions: boolean,
  repositories: RepoRef[],
): void {
  if (!Array.isArray(value)) {
    addFinding(findings, "error", path, "hooks must be an array of hook sources.");
    return;
  }
  value.forEach((rawHook, index) => {
    const hookPath = `${path}[${index}]`;
    if (!isRecord(rawHook)) {
      addFinding(findings, "error", hookPath, "Each hook source must be an object.");
      return;
    }
    checkAllowedKeys(rawHook, HOOK_KEYS, hookPath, findings, allowExtensions);
    if (!isNonEmptyString(rawHook.format)) {
      addFinding(
        findings,
        "error",
        `${hookPath}.format`,
        "Hook format must be a non-empty string.",
      );
    }
    if (!isNonEmptyString(rawHook.path)) {
      addFinding(findings, "error", `${hookPath}.path`, "Hook path must be a non-empty string.");
    }
    if (rawHook.strict !== undefined && typeof rawHook.strict !== "boolean") {
      addFinding(findings, "error", `${hookPath}.strict`, "strict must be a boolean.");
    }
    if (rawHook.allowDeferred !== undefined && typeof rawHook.allowDeferred !== "boolean") {
      addFinding(
        findings,
        "error",
        `${hookPath}.allowDeferred`,
        "allowDeferred must be a boolean.",
      );
    }
    if (rawHook.onAsk !== undefined && rawHook.onAsk !== "deny" && rawHook.onAsk !== "fail_run") {
      addFinding(findings, "error", `${hookPath}.onAsk`, 'onAsk must be "deny" or "fail_run".');
    }
    if (rawHook.allowDeferred === true && rawHook.repository === undefined) {
      addFinding(
        findings,
        "error",
        `${hookPath}.allowDeferred`,
        "allowDeferred requires a repository.",
      );
    }

    if (rawHook.repository !== undefined) {
      if (!isRecord(rawHook.repository)) {
        addFinding(findings, "error", `${hookPath}.repository`, "repository must be an object.");
      } else {
        checkAllowedKeys(
          rawHook.repository,
          new Set(["owner", "name", "codeForge"]),
          `${hookPath}.repository`,
          findings,
          allowExtensions,
        );
        if (!isNonEmptyString(rawHook.repository.owner)) {
          addFinding(
            findings,
            "error",
            `${hookPath}.repository.owner`,
            "repository.owner must be a non-empty string.",
          );
        }
        if (!isNonEmptyString(rawHook.repository.name)) {
          addFinding(
            findings,
            "error",
            `${hookPath}.repository.name`,
            "repository.name must be a non-empty string.",
          );
        }
        if (
          rawHook.repository.codeForge !== undefined &&
          !isNonEmptyString(rawHook.repository.codeForge)
        ) {
          addFinding(
            findings,
            "error",
            `${hookPath}.repository.codeForge`,
            "repository.codeForge must be a non-empty string.",
          );
        }
        if (
          isNonEmptyString(rawHook.repository.owner) &&
          isNonEmptyString(rawHook.repository.name)
        ) {
          const owner = rawHook.repository.owner.trim();
          const name = rawHook.repository.name.trim();
          const matches = repositories.filter((repo) => repo.owner === owner && repo.name === name);
          if (matches.length === 0) {
            addFinding(
              findings,
              "error",
              `${hookPath}.repository`,
              `Repository ${owner}/${name} is not declared in factory.yaml repositories.`,
            );
          } else if (matches.length > 1 && !isNonEmptyString(rawHook.repository.codeForge)) {
            addFinding(
              findings,
              "error",
              `${hookPath}.repository.codeForge`,
              "codeForge is required when the same owner/name exists on multiple forges.",
            );
          }
        }
      }
      if (isNonEmptyString(rawHook.path)) {
        const hookDir = rawHook.path.trim();
        if (
          hookDir.startsWith("/") ||
          /^[A-Za-z]:[\\/]/.test(hookDir) ||
          hookDir.startsWith("\\")
        ) {
          addFinding(
            findings,
            "error",
            `${hookPath}.path`,
            "A hook path with repository must be relative to the repository root.",
          );
        }
        if (hookDir.includes("\\")) {
          addFinding(findings, "error", `${hookPath}.path`, 'Use "/" separators in hook paths.');
        }
        if (hookDir.split("/").includes("..")) {
          addFinding(findings, "error", `${hookPath}.path`, 'Hook path cannot contain "..".');
        }
      }
    } else if (isNonEmptyString(rawHook.path)) {
      const hookDir = rawHook.path.trim();
      const absolute =
        hookDir.startsWith("/") || /^[A-Za-z]:[\\/]/.test(hookDir) || hookDir.startsWith("\\\\");
      if (!absolute) {
        addFinding(
          findings,
          "error",
          `${hookPath}.path`,
          "Hook path must be absolute when repository is omitted.",
        );
      }
    }
  });
}

function validateNetworkPolicy(
  value: unknown,
  path: string,
  findings: Finding[],
  allowExtensions: boolean,
): void {
  if (value === null) return;
  if (!isRecord(value)) {
    addFinding(findings, "error", path, "networkPolicy must be an object or null.");
    return;
  }
  checkAllowedKeys(value, NETWORK_POLICY_KEYS, path, findings, allowExtensions);
  for (const key of ["allowedHosts", "deniedHosts"] as const) {
    const list = value[key];
    if (list === undefined) continue;
    if (!Array.isArray(list)) {
      addFinding(findings, "error", `${path}.${key}`, `${key} must be an array of hostnames.`);
      continue;
    }
    list.forEach((host, index) => {
      const hostPath = `${path}.${key}[${index}]`;
      if (!isNonEmptyString(host)) {
        addFinding(findings, "error", hostPath, "Host entries must be non-empty strings.");
        return;
      }
      const trimmed = host.trim();
      const hasPortLikeColon = trimmed.includes(":") && !/^[0-9a-fA-F:]+$/.test(trimmed);
      if (
        trimmed.includes("://") ||
        trimmed.includes("/") ||
        trimmed.includes("*") ||
        /\s/.test(trimmed) ||
        hasPortLikeColon
      ) {
        addFinding(
          findings,
          "error",
          hostPath,
          "Host entries must be literal hostnames or IP addresses without URLs, ports, CIDRs, or wildcards.",
        );
      }
    });
  }
}

function validateCloudProviders(
  value: unknown,
  path: string,
  findings: Finding[],
  allowExtensions: boolean,
): void {
  if (!isRecord(value)) {
    addFinding(findings, "error", path, "cloudProviders must be an object.");
    return;
  }
  checkAllowedKeys(value, new Set(["gcp", "aws"]), path, findings, allowExtensions);
  if (value.gcp !== undefined) {
    if (!isRecord(value.gcp)) {
      addFinding(findings, "error", `${path}.gcp`, "gcp must be an object.");
    } else {
      checkAllowedKeys(
        value.gcp,
        new Set([
          "projectNumber",
          "serviceAccountEmail",
          "workloadIdentityFederationPoolId",
          "workloadIdentityFederationProviderId",
        ]),
        `${path}.gcp`,
        findings,
        allowExtensions,
      );
      for (const field of [
        "projectNumber",
        "workloadIdentityFederationPoolId",
        "workloadIdentityFederationProviderId",
      ]) {
        if (!isNonEmptyString(value.gcp[field])) {
          addFinding(findings, "error", `${path}.gcp.${field}`, `${field} is required.`);
        }
      }
      if (
        value.gcp.serviceAccountEmail !== undefined &&
        !isNonEmptyString(value.gcp.serviceAccountEmail)
      ) {
        addFinding(
          findings,
          "error",
          `${path}.gcp.serviceAccountEmail`,
          "serviceAccountEmail must be a non-empty string.",
        );
      }
    }
  }
  if (value.aws !== undefined) {
    if (!isRecord(value.aws)) {
      addFinding(findings, "error", `${path}.aws`, "aws must be an object.");
    } else {
      checkAllowedKeys(value.aws, new Set(["roleArn"]), `${path}.aws`, findings, allowExtensions);
      if (!isNonEmptyString(value.aws.roleArn)) {
        addFinding(findings, "error", `${path}.aws.roleArn`, "roleArn is required.");
      }
    }
  }
}

function validateIntegrations(
  value: unknown,
  path: string,
  findings: Finding[],
  allowExtensions: boolean,
  version: SpecVersion,
): void {
  if (!Array.isArray(value)) {
    addFinding(findings, "error", path, "integrations must be an array.");
    return;
  }
  const seen = new Set<string>();
  let issueTrackers = 0;
  value.forEach((rawIntegration, index) => {
    const integrationPath = `${path}[${index}]`;
    if (!isRecord(rawIntegration)) {
      addFinding(findings, "error", integrationPath, "Each integration must be an object.");
      return;
    }
    checkAllowedKeys(
      rawIntegration,
      version === "v1alpha1" ? INTEGRATION_KEYS_WARP : INTEGRATION_KEYS_020,
      integrationPath,
      findings,
      allowExtensions,
    );
    if (!isNonEmptyString(rawIntegration.type)) {
      addFinding(findings, "error", `${integrationPath}.type`, "Integration type is required.");
      return;
    }
    const type = rawIntegration.type.trim();
    if (seen.has(type)) {
      addFinding(findings, "error", integrationPath, `Duplicate integration type "${type}".`);
    }
    seen.add(type);
    if (type === "linear" || type === "jira") issueTrackers += 1;
    if (version === "v1alpha1") {
      for (const key of ["slack", "microsoft-teams", "linear", "jira"]) {
        if (rawIntegration[key] !== undefined && !isRecord(rawIntegration[key])) {
          addFinding(
            findings,
            "error",
            `${integrationPath}.${key}`,
            `${key} settings must be an object.`,
          );
        }
      }
    }
  });
  if (issueTrackers > 1) {
    addFinding(
      findings,
      "error",
      path,
      "Declare at most one issue tracker: linear and jira are mutually exclusive.",
    );
  }
}

function validateRepositories(
  value: unknown,
  path: string,
  findings: Finding[],
  allowExtensions: boolean,
  codeForges: string[] | undefined,
): RepoRef[] {
  if (!Array.isArray(value)) {
    addFinding(findings, "error", path, "repositories must be an array.");
    return [];
  }
  if (value.length === 0) {
    addFinding(
      findings,
      "warning",
      path,
      "No repositories are declared. Workers will have no repository scope.",
    );
  }
  const repos: RepoRef[] = [];
  const seen = new Set<string>();
  value.forEach((rawRepo, index) => {
    const repoPath = `${path}[${index}]`;
    if (!isRecord(rawRepo)) {
      addFinding(findings, "error", repoPath, "Each repository must be an object.");
      return;
    }
    checkAllowedKeys(rawRepo, REPO_KEYS, repoPath, findings, allowExtensions);
    if (!isNonEmptyString(rawRepo.owner)) {
      addFinding(findings, "error", `${repoPath}.owner`, "Repository owner is required.");
    }
    if (!isNonEmptyString(rawRepo.name)) {
      addFinding(findings, "error", `${repoPath}.name`, "Repository name is required.");
    }
    if (rawRepo.codeForge !== undefined && !isNonEmptyString(rawRepo.codeForge)) {
      addFinding(
        findings,
        "error",
        `${repoPath}.codeForge`,
        "codeForge must be a non-empty string.",
      );
    }
    if (rawRepo.deferred !== undefined && typeof rawRepo.deferred !== "boolean") {
      addFinding(findings, "error", `${repoPath}.deferred`, "deferred must be a boolean.");
    }
    if (isNonEmptyString(rawRepo.owner) && isNonEmptyString(rawRepo.name)) {
      const owner = rawRepo.owner.trim();
      const name = rawRepo.name.trim();
      const codeForge = isNonEmptyString(rawRepo.codeForge) ? rawRepo.codeForge.trim() : undefined;
      const key = `${owner}/${name}/${codeForge ?? ""}`;
      if (seen.has(key)) {
        addFinding(findings, "error", repoPath, `Duplicate repository ${owner}/${name}.`);
      }
      seen.add(key);
      if (codeForges !== undefined) {
        if (codeForges.length > 1 && !codeForge) {
          addFinding(
            findings,
            "error",
            `${repoPath}.codeForge`,
            "codeForge is required when codeForges lists more than one forge.",
          );
        }
        if (codeForge && !codeForges.includes(codeForge)) {
          addFinding(
            findings,
            "error",
            `${repoPath}.codeForge`,
            `codeForge "${codeForge}" is not listed in codeForges.`,
          );
        }
      }
      repos.push({ owner, name, codeForge });
    }
  });
  return repos;
}

function validateCodeForges(
  value: unknown,
  path: string,
  findings: Finding[],
  version: SpecVersion,
): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) {
    addFinding(findings, "error", path, "codeForges must be an array.");
    return undefined;
  }
  const seen = new Set<string>();
  const forges: string[] = [];
  value.forEach((rawForge, index) => {
    const forgePath = `${path}[${index}]`;
    if (!isNonEmptyString(rawForge)) {
      addFinding(findings, "error", forgePath, "Code forge must be a non-empty string.");
      return;
    }
    const forge = rawForge.trim();
    if (seen.has(forge)) {
      addFinding(findings, "error", forgePath, `Duplicate code forge "${forge}".`);
    }
    seen.add(forge);
    if (version === "v1alpha1" && !WARP_CODE_FORGES.has(forge)) {
      addFinding(
        findings,
        "error",
        forgePath,
        'Warp v1alpha1 codeForges must be "GITHUB", "GITLAB", or "AZURE_DEVOPS".',
      );
    }
    forges.push(forge);
  });
  return forges;
}

function validateWorkerDefaults(
  value: unknown,
  path: string,
  findings: Finding[],
  allowExtensions: boolean,
  version: SpecVersion,
  repositories: RepoRef[],
): void {
  if (!isRecord(value)) {
    addFinding(findings, "error", path, "workerDefaults must be an object.");
    return;
  }
  checkAllowedKeys(
    value,
    version === "v1alpha1" ? WORKER_DEFAULTS_KEYS_WARP : WORKER_DEFAULTS_KEYS_020,
    path,
    findings,
    allowExtensions,
  );
  const hasModel = value.model !== undefined;
  const hasHarness = value.harness !== undefined;
  if (hasModel && hasHarness) {
    addFinding(findings, "error", path, "Declare exactly one of model or harness, not both.");
  } else if (!hasModel && !hasHarness) {
    addFinding(
      findings,
      "error",
      path,
      "workerDefaults must declare exactly one of model or harness.",
    );
  }
  if (hasModel && !isNonEmptyString(value.model)) {
    addFinding(findings, "error", `${path}.model`, "model must be a non-empty string.");
  }
  if (hasHarness)
    validateHarness(value.harness, `${path}.harness`, findings, allowExtensions, true);
  if (value.runner !== undefined && value.runner !== null && !isNonEmptyString(value.runner)) {
    addFinding(findings, "error", `${path}.runner`, "runner must be a non-empty string or null.");
  }
  if (value.secrets !== undefined) {
    validateSecrets(value.secrets, `${path}.secrets`, findings, false);
  }
  if (value.mcpServers !== undefined) {
    validateMcpServers(value.mcpServers, `${path}.mcpServers`, findings, allowExtensions);
  }
  if (value.hooks !== undefined) {
    validateHooks(value.hooks, `${path}.hooks`, findings, allowExtensions, repositories);
  }
  if (version === "v1alpha1") {
    if (value.environmentId !== undefined && !isNonEmptyString(value.environmentId)) {
      addFinding(
        findings,
        "error",
        `${path}.environmentId`,
        "environmentId must be a non-empty string.",
      );
    }
    if (value.workerHost !== undefined && typeof value.workerHost !== "string") {
      addFinding(findings, "error", `${path}.workerHost`, "workerHost must be a string.");
    }
    if (value.computerUseModel !== undefined && !isNonEmptyString(value.computerUseModel)) {
      addFinding(
        findings,
        "error",
        `${path}.computerUseModel`,
        "computerUseModel must be a non-empty string.",
      );
    }
    if (
      value.assignmentCommands !== undefined &&
      (!Array.isArray(value.assignmentCommands) ||
        !value.assignmentCommands.every((item) => typeof item === "string"))
    ) {
      addFinding(
        findings,
        "error",
        `${path}.assignmentCommands`,
        "assignmentCommands must be an array of strings.",
      );
    }
  }
}

function validateScorerDefaults(
  value: unknown,
  path: string,
  findings: Finding[],
  allowExtensions: boolean,
): void {
  if (!isRecord(value)) {
    addFinding(findings, "error", path, "scorerDefaults must be an object.");
    return;
  }
  checkAllowedKeys(
    value,
    new Set(["model", "harness", "runner", "secrets", "mcpServers"]),
    path,
    findings,
    allowExtensions,
  );
  if (value.model !== undefined && value.harness !== undefined) {
    addFinding(findings, "error", path, "model and harness are mutually exclusive.");
  }
  if (value.model !== undefined && !isNonEmptyString(value.model)) {
    addFinding(findings, "error", `${path}.model`, "model must be a non-empty string.");
  }
  if (value.harness !== undefined) {
    validateHarness(value.harness, `${path}.harness`, findings, allowExtensions, false);
  }
  if (value.runner !== undefined && value.runner !== null && !isNonEmptyString(value.runner)) {
    addFinding(findings, "error", `${path}.runner`, "runner must be a non-empty string or null.");
  }
  if (value.secrets !== undefined) {
    validateSecrets(value.secrets, `${path}.secrets`, findings, false);
  }
  if (value.mcpServers !== undefined) {
    validateMcpServers(value.mcpServers, `${path}.mcpServers`, findings, allowExtensions);
  }
}

function validateBlueprint(
  value: unknown,
  path: string,
  findings: Finding[],
  stats: ValidationStats,
  workers: Set<string>,
  companionFiles: Set<string>,
  allowExtensions: boolean,
): void {
  if (!isRecord(value)) {
    addFinding(findings, "error", path, "blueprint must be an object.");
    return;
  }
  checkAllowedKeys(
    value,
    new Set([
      "extends",
      "params",
      "staffing",
      "workers",
      "gateOverrides",
      "worker",
      "start",
      "stages",
    ]),
    path,
    findings,
    allowExtensions,
  );

  if (value.extends !== undefined) {
    if (!isNonEmptyString(value.extends) || !SHARED_BLUEPRINT_RE.test(value.extends.trim())) {
      addFinding(
        findings,
        "error",
        `${path}.extends`,
        "extends must be a shared blueprint reference such as warp/core@^1.",
      );
    }
    for (const forbidden of ["worker", "start", "stages"]) {
      if (value[forbidden] !== undefined) {
        addFinding(
          findings,
          "error",
          `${path}.${forbidden}`,
          `A blueprint with extends cannot also declare ${forbidden}.`,
        );
      }
    }
    return;
  }

  for (const forbidden of ["params", "staffing", "workers", "gateOverrides"]) {
    if (value[forbidden] !== undefined) {
      addFinding(
        findings,
        "error",
        `${path}.${forbidden}`,
        `${forbidden} is only valid when blueprint.extends is set.`,
      );
    }
  }

  if (!isNonEmptyString(value.worker)) {
    addFinding(findings, "error", `${path}.worker`, "blueprint.worker is required.");
  } else if (value.worker.trim() !== "foreman") {
    addFinding(
      findings,
      "warning",
      `${path}.worker`,
      `blueprint.worker is "${value.worker.trim()}". Confirm workers/${value.worker.trim()}/worker.md declares workerRole: FOREMAN.`,
    );
  }
  if (value.start === undefined) {
    addFinding(findings, "error", `${path}.start`, "blueprint.start is required.");
  }
  if (value.stages === undefined) {
    addFinding(findings, "error", `${path}.stages`, "blueprint.stages is required.");
  }
  if (value.start === undefined || value.stages === undefined) return;

  const rootWorker = isNonEmptyString(value.worker) ? value.worker.trim() : "foreman";
  validateScope({ worker: value.worker, start: value.start, stages: value.stages }, path, {
    rootWorker,
    ancestorWorkers: new Set(),
    globalStageNames: new Set(),
    findings,
    stats,
    workers,
    companionFiles,
    allowExtensions,
    isNested: false,
  });
}

function validateRoot(
  root: Record<string, unknown>,
  findings: Finding[],
  stats: ValidationStats,
  companionFiles: Set<string>,
): string | null {
  const rawVersion = root.schemaVersion;
  let version: SpecVersion | null = null;
  if (rawVersion === "0.2.0") {
    version = "0.2.0";
  } else if (rawVersion === "v1alpha1") {
    version = "v1alpha1";
  } else if (rawVersion === "v1alpha2") {
    version = "v1alpha1";
    addFinding(
      findings,
      "warning",
      "schemaVersion",
      'v1alpha2 is a compatible alias. Use "v1alpha1" for new files.',
    );
  } else if (rawVersion === "0.1") {
    addFinding(
      findings,
      "error",
      "schemaVersion",
      'Open Factory Spec 0.1 is historical. Use "0.2.0" or Warp Factories "v1alpha1".',
    );
    return null;
  } else if (rawVersion === undefined) {
    addFinding(findings, "error", "schemaVersion", "schemaVersion is required.");
    return null;
  } else {
    addFinding(
      findings,
      "error",
      "schemaVersion",
      'schemaVersion must be "0.2.0" (Open Factory Spec) or "v1alpha1" (Warp Factories).',
    );
    return null;
  }

  const allowExtensions = version === "0.2.0";
  checkAllowedKeys(
    root,
    version === "v1alpha1" ? ROOT_KEYS_WARP : ROOT_KEYS_020,
    "",
    findings,
    allowExtensions,
  );

  if (!isNonEmptyString(root.name)) {
    addFinding(findings, "error", "name", "name is required and must be a non-empty string.");
  }
  if (root.description !== undefined && !isStringOrNull(root.description)) {
    addFinding(findings, "error", "description", "description must be a string or null.");
  }

  const codeForges = validateCodeForges(root.codeForges, "codeForges", findings, version);
  const repositories = validateRepositories(
    root.repositories,
    "repositories",
    findings,
    allowExtensions,
    codeForges,
  );
  stats.repositories = repositories.length;

  if (root.secrets !== undefined) {
    validateSecrets(root.secrets, "secrets", findings, true);
  }
  if (root.mcpServers !== undefined) {
    validateMcpServers(root.mcpServers, "mcpServers", findings, allowExtensions);
  }
  if (root.hooks !== undefined) {
    validateHooks(root.hooks, "hooks", findings, allowExtensions, repositories);
  }
  if (root.networkPolicy !== undefined) {
    validateNetworkPolicy(root.networkPolicy, "networkPolicy", findings, allowExtensions);
  }
  if (root.cloudProviders !== undefined) {
    validateCloudProviders(root.cloudProviders, "cloudProviders", findings, allowExtensions);
  }
  if (root.integrations !== undefined) {
    validateIntegrations(root.integrations, "integrations", findings, allowExtensions, version);
  }

  if (version === "0.2.0") {
    if (root.workerDefaults === undefined) {
      addFinding(findings, "error", "workerDefaults", "workerDefaults is required.");
    } else {
      validateWorkerDefaults(
        root.workerDefaults,
        "workerDefaults",
        findings,
        allowExtensions,
        version,
        repositories,
      );
    }
  } else {
    const hasWorkerDefaults = root.workerDefaults !== undefined;
    const hasAgentDefaults = root.agentDefaults !== undefined;
    if (hasWorkerDefaults && hasAgentDefaults) {
      addFinding(
        findings,
        "error",
        "workerDefaults",
        "Declare exactly one of workerDefaults or agentDefaults, not both.",
      );
    } else if (!hasWorkerDefaults && !hasAgentDefaults) {
      addFinding(
        findings,
        "error",
        "workerDefaults",
        "workerDefaults (or the legacy agentDefaults) is required.",
      );
    } else {
      if (hasAgentDefaults) {
        addFinding(
          findings,
          "warning",
          "agentDefaults",
          "agentDefaults is a deprecated alias. Use workerDefaults for new files.",
        );
      }
      validateWorkerDefaults(
        hasWorkerDefaults ? root.workerDefaults : root.agentDefaults,
        hasWorkerDefaults ? "workerDefaults" : "agentDefaults",
        findings,
        allowExtensions,
        version,
        repositories,
      );
    }
    if (root.alias !== undefined && !isNonEmptyString(root.alias)) {
      addFinding(findings, "error", "alias", "alias must be a non-empty string.");
    }
    if (root.github !== undefined) {
      if (!isRecord(root.github)) {
        addFinding(findings, "error", "github", "github must be an object.");
      } else {
        checkAllowedKeys(
          root.github,
          new Set(["mcpEnabled", "factoryConfigChecks"]),
          "github",
          findings,
          allowExtensions,
        );
        if (root.github.mcpEnabled !== undefined && typeof root.github.mcpEnabled !== "boolean") {
          addFinding(findings, "error", "github.mcpEnabled", "mcpEnabled must be a boolean.");
        }
        if (
          root.github.factoryConfigChecks !== undefined &&
          root.github.factoryConfigChecks !== "main" &&
          root.github.factoryConfigChecks !== "all"
        ) {
          addFinding(
            findings,
            "error",
            "github.factoryConfigChecks",
            'factoryConfigChecks must be "main" or "all".',
          );
        }
      }
    }
    for (const key of [
      "compactOnCacheTTLExpiry",
      "restrictFollowupsToStarter",
      "allowServiceAccountFollowups",
    ]) {
      if (root[key] !== undefined && typeof root[key] !== "boolean") {
        addFinding(findings, "error", key, `${key} must be a boolean.`);
      }
    }
    if (root.automations !== undefined) {
      if (!isRecord(root.automations)) {
        addFinding(findings, "error", "automations", "automations must be an object.");
      } else {
        checkAllowedKeys(
          root.automations,
          new Set(["githubOnboardingNotices"]),
          "automations",
          findings,
          allowExtensions,
        );
        if (
          root.automations.githubOnboardingNotices !== undefined &&
          typeof root.automations.githubOnboardingNotices !== "boolean"
        ) {
          addFinding(
            findings,
            "error",
            "automations.githubOnboardingNotices",
            "githubOnboardingNotices must be a boolean.",
          );
        }
      }
    }
    if (root.experimental !== undefined && !isRecord(root.experimental)) {
      addFinding(findings, "error", "experimental", "experimental must be an object.");
    }
    if (root.providers !== undefined) {
      validateCloudProviders(root.providers, "providers", findings, allowExtensions);
    }
    if (root.coordinatorAgent !== undefined && !isStringOrNull(root.coordinatorAgent)) {
      addFinding(
        findings,
        "error",
        "coordinatorAgent",
        "coordinatorAgent must be a string or null.",
      );
    }
  }

  if (root.scorerDefaults !== undefined) {
    validateScorerDefaults(root.scorerDefaults, "scorerDefaults", findings, allowExtensions);
  }

  const workers = new Set<string>();
  if (root.blueprint !== undefined) {
    validateBlueprint(
      root.blueprint,
      "blueprint",
      findings,
      stats,
      workers,
      companionFiles,
      allowExtensions,
    );
  } else {
    workers.add("foreman");
  }
  if (workers.size === 0) workers.add("foreman");
  stats.workers = workers.size;

  for (const worker of workers) {
    companionFiles.add(`workers/${worker}/worker.md`);
  }
  const workerDefaults = isRecord(root.workerDefaults)
    ? root.workerDefaults
    : isRecord(root.agentDefaults)
      ? root.agentDefaults
      : null;
  if (workerDefaults && isNonEmptyString(workerDefaults.runner)) {
    companionFiles.add(`runners/${workerDefaults.runner.trim()}.yaml`);
  }

  return version;
}

function buildReport(
  ok: boolean,
  specVersion: string | null,
  findings: Finding[],
  stats: ValidationStats,
  companionFiles: string[],
): string {
  const errors = findings.filter((finding) => finding.severity === "error").length;
  const warnings = findings.filter((finding) => finding.severity === "warning").length;
  const info = findings.filter((finding) => finding.severity === "info").length;
  const lines: string[] = [];
  lines.push(`Factory spec validation: ${ok ? "VALID" : "INVALID"}`);
  lines.push(`Spec version: ${specVersion ?? "unknown"}`);
  lines.push(`Errors: ${errors} · Warnings: ${warnings} · Info: ${info}`);
  lines.push(
    `Stages: ${stats.stages} · Gates: ${stats.gates} · Transitions: ${stats.transitions} · Repositories: ${stats.repositories} · Workers: ${stats.workers}`,
  );
  lines.push("");
  if (findings.length === 0) {
    lines.push("No schema or graph problems found.");
  } else {
    for (const finding of findings) {
      const location = finding.line !== undefined ? ` (line ${finding.line})` : "";
      lines.push(
        `[${finding.severity.toUpperCase()}] ${finding.path || "$"}${location}: ${finding.message}`,
      );
    }
  }
  lines.push("");
  if (companionFiles.length > 0) {
    lines.push("Companion files to add:");
    for (const file of companionFiles) lines.push(`- ${file}`);
  } else {
    lines.push("Companion files: none detected.");
  }
  lines.push("");
  lines.push(
    "Note: this validator checks factory.yaml only. It cannot see workers/, runners/, secrets, or runtime support.",
  );
  return `${lines.join("\n")}\n`;
}

export function validateFactoryYaml(input: string): ValidationResult {
  const findings: Finding[] = [];
  const stats: ValidationStats = {
    stages: 0,
    gates: 0,
    transitions: 0,
    repositories: 0,
    workers: 0,
  };
  const companionFiles = new Set<string>();

  if (!input.trim()) {
    addFinding(findings, "error", "$", "Input is empty. Paste a factory.yaml document.");
    return finalizeValidation(null, findings, stats, companionFiles);
  }
  if (new TextEncoder().encode(input).length > MAX_INPUT_BYTES) {
    addFinding(
      findings,
      "error",
      "$",
      `Input is over the ${MAX_INPUT_BYTES}-byte limit. Remove large comments or split the file.`,
    );
    return finalizeValidation(null, findings, stats, companionFiles);
  }

  const parsed = parseYaml(input);
  if (!parsed.ok) {
    addFinding(findings, "error", "$", parsed.error, parsed.line, parsed.column);
    return finalizeValidation(null, findings, stats, companionFiles);
  }
  if (!isRecord(parsed.value)) {
    addFinding(findings, "error", "$", "factory.yaml must be a YAML mapping of key: value pairs.");
    return finalizeValidation(null, findings, stats, companionFiles);
  }

  const specVersion = validateRoot(parsed.value, findings, stats, companionFiles);
  return finalizeValidation(specVersion, findings, stats, companionFiles);
}

function finalizeValidation(
  specVersion: string | null,
  findings: Finding[],
  stats: ValidationStats,
  companionFiles: Set<string>,
): ValidationResult {
  const errors = findings.filter((finding) => finding.severity === "error").length;
  const warnings = findings.filter((finding) => finding.severity === "warning").length;
  const info = findings.filter((finding) => finding.severity === "info").length;
  const sortedCompanionFiles = [...companionFiles].sort((a, b) => a.localeCompare(b));
  const ok = errors === 0;
  return {
    ok,
    specVersion,
    findings,
    counts: { errors, warnings, info },
    stats,
    companionFiles: sortedCompanionFiles,
    report: buildReport(ok, specVersion, findings, stats, sortedCompanionFiles),
  };
}
