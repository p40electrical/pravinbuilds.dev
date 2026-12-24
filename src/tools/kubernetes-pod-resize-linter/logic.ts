export type SwapBehavior = "NoSwap" | "LimitedSwap";
export type CpuManagerPolicy = "none" | "static";
export type QosClass = "Guaranteed" | "Burstable" | "BestEffort";
export type FindingSeverity = "error" | "warn" | "info";

export interface ResizeOptions {
  swapBehavior: SwapBehavior;
  cpuManagerPolicy: CpuManagerPolicy;
  exclusiveCpusGate: boolean;
  podLevelResourceManagersGate: boolean;
  fullPcpusOnly: boolean;
  cpusPerPhysicalCore: number;
}

export interface LintRequest {
  manifest: string;
  targetManifest?: string;
  options?: Partial<ResizeOptions>;
}

export interface Finding {
  severity: FindingSeverity;
  code: string;
  message: string;
  line?: number;
}

export interface PodSummary {
  kind: string;
  name: string;
  namespace: string;
  isPod: boolean;
  qos: QosClass;
  podLevelResources: boolean;
  swapEligible: boolean;
  containers: number;
}

export interface LintStats {
  errors: number;
  warnings: number;
  infos: number;
  blocked: boolean;
  targetProvided: boolean;
  changesDetected: boolean;
  qos: QosClass;
  targetQos: QosClass | null;
  swapEligible: boolean;
  targetSwapEligible: boolean | null;
  podLevelResources: boolean;
  targetPodLevelResources: boolean | null;
  containers: number;
  swapBehavior: SwapBehavior;
  cpuManagerPolicy: CpuManagerPolicy;
}

export type LintSuccess = {
  ok: true;
  manifest: PodSummary;
  target: PodSummary | null;
  targetProvided: boolean;
  findings: Finding[];
  reportText: string;
  scriptText: string;
  patchJsonText: string;
  patch: Record<string, unknown>;
  stats: LintStats;
};

export type LintFailure = {
  ok: false;
  error: string;
  field?: string;
  line?: number;
  column?: number;
};

export type LintResult = LintSuccess | LintFailure;

export const MAX_MANIFEST_CHARS = 100_000;
export const MAX_YAML_LINES = 4_000;
export const MAX_CONTAINERS = 300;

export const DEFAULT_OPTIONS: ResizeOptions = {
  swapBehavior: "NoSwap",
  cpuManagerPolicy: "none",
  exclusiveCpusGate: false,
  podLevelResourceManagersGate: false,
  fullPcpusOnly: false,
  cpusPerPhysicalCore: 2,
};

export const SAMPLE_OPTIONS: ResizeOptions = {
  swapBehavior: "LimitedSwap",
  cpuManagerPolicy: "static",
  exclusiveCpusGate: true,
  podLevelResourceManagersGate: true,
  fullPcpusOnly: false,
  cpusPerPhysicalCore: 2,
};

export const SAMPLE_MANIFEST = `apiVersion: apps/v1
kind: Deployment
metadata:
  name: checkout-api
  namespace: shop
spec:
  replicas: 3
  template:
    spec:
      initContainers:
        - name: metrics-proxy
          image: registry.example.com/metrics-proxy:1.4
          restartPolicy: Always
          resources:
            requests:
              cpu: 100m
              memory: 128Mi
            limits:
              cpu: 500m
              memory: 256Mi
        - name: migrate
          image: registry.example.com/checkout-api:2026.12
          command: ["sh", "-c", "./migrate.sh"]
          resources:
            requests:
              cpu: "1"
              memory: 512Mi
            limits:
              cpu: "1"
              memory: 512Mi
      containers:
        - name: api
          image: registry.example.com/checkout-api:2026.12
          resizePolicy:
            - resourceName: cpu
              restartPolicy: NotRequired
            - resourceName: memory
              restartPolicy: RestartContainer
          resources:
            requests:
              cpu: 1500m
              memory: 2Gi
            limits:
              cpu: "2"
              memory: 4Gi
        - name: cache-warmer
          image: registry.example.com/cache-warmer:0.9
          resources:
            requests:
              cpu: 200m
              memory: 256Mi
            limits:
              cpu: "1"
              memory: 1Gi
      resources:
        requests:
          cpu: "2"
          memory: 4Gi
        limits:
          cpu: "2"
          memory: 4Gi
`;

export const SAMPLE_TARGET_MANIFEST = `apiVersion: apps/v1
kind: Deployment
metadata:
  name: checkout-api
  namespace: shop
spec:
  replicas: 3
  template:
    spec:
      initContainers:
        - name: metrics-proxy
          image: registry.example.com/metrics-proxy:1.4
          restartPolicy: Always
          resources:
            requests:
              cpu: 100m
              memory: 128Mi
            limits:
              cpu: 500m
              memory: 256Mi
        - name: migrate
          image: registry.example.com/checkout-api:2026.12
          command: ["sh", "-c", "./migrate.sh"]
          resources:
            requests:
              cpu: "1"
              memory: 512Mi
            limits:
              cpu: "1"
              memory: 512Mi
      containers:
        - name: api
          image: registry.example.com/checkout-api:2026.12
          resizePolicy:
            - resourceName: cpu
              restartPolicy: NotRequired
            - resourceName: memory
              restartPolicy: RestartContainer
          resources:
            requests:
              cpu: 1500m
              memory: 2Gi
            limits:
              cpu: "3"
              memory: 6Gi
        - name: cache-warmer
          image: registry.example.com/cache-warmer:0.9
          resources:
            requests:
              cpu: 200m
              memory: 256Mi
            limits:
              cpu: "1"
              memory: 1Gi
      resources:
        requests:
          cpu: "3"
          memory: 4Gi
        limits:
          cpu: "3"
          memory: 6Gi
`;

const EPS = 1e-6;
const SUPPORTED_KINDS = new Set([
  "Pod",
  "Deployment",
  "StatefulSet",
  "DaemonSet",
  "ReplicaSet",
  "Job",
  "CronJob",
]);
const SUFFIXES: Record<string, number> = {
  n: 1e-9,
  u: 1e-6,
  m: 1e-3,
  k: 1e3,
  M: 1e6,
  G: 1e9,
  T: 1e12,
  P: 1e15,
  E: 1e18,
  Ki: 1024,
  Mi: 1024 ** 2,
  Gi: 1024 ** 3,
  Ti: 1024 ** 4,
  Pi: 1024 ** 5,
  Ei: 1024 ** 6,
};
const QUANTITY_RE =
  /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))(?:([eE][+-]?\d+)|(Ki|Mi|Gi|Ti|Pi|Ei|n|u|m|k|M|G|T|P|E))?$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function eq(a: number, b: number): boolean {
  return Math.abs(a - b) <= EPS * Math.max(1, Math.abs(a), Math.abs(b));
}

function isSupportedResource(key: string): boolean {
  return key === "cpu" || key === "memory" || /^hugepages-[A-Za-z0-9]+$/.test(key);
}

function isHugepages(key: string): boolean {
  return key.startsWith("hugepages-");
}

function parseQuantity(raw: string, unit: "cpu" | "bytes"): number | null {
  const match = QUANTITY_RE.exec(raw.trim());
  if (!match) return null;
  const base = Number(match[1]);
  if (!Number.isFinite(base)) return null;
  let multiplier = 1;
  if (match[2]) multiplier = 10 ** Number(match[2].slice(1));
  else if (match[3]) multiplier = SUFFIXES[match[3]] ?? Number.NaN;
  if (!Number.isFinite(multiplier)) return null;
  const value = base * multiplier;
  if (!Number.isFinite(value)) return null;
  return unit === "cpu" ? value * 1000 : value;
}

function isIntegerCpu(milli: number): boolean {
  if (!(milli > 0)) return false;
  const cores = milli / 1000;
  return Math.abs(cores - Math.round(cores)) < 1e-9;
}

function formatCpu(milli: number): string {
  const rounded = Math.round(milli);
  if (rounded % 1000 === 0) return String(rounded / 1000);
  return `${rounded}m`;
}

function formatBytes(bytes: number): string {
  const rounded = Math.round(bytes);
  for (const [suffix, unit] of [
    ["Ei", 1024 ** 6],
    ["Pi", 1024 ** 5],
    ["Ti", 1024 ** 4],
    ["Gi", 1024 ** 3],
    ["Mi", 1024 ** 2],
    ["Ki", 1024],
  ] as const) {
    if (rounded >= unit && rounded % unit === 0) return `${rounded / unit}${suffix}`;
  }
  return `${rounded}B`;
}

function formatQty(resource: string, value: number): string {
  return resource === "cpu" ? formatCpu(value) : formatBytes(value);
}

function formatLimit(resource: string, limit: number | null): string {
  return limit === null ? "unbounded" : formatQty(resource, limit);
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`;
}

/* ------------------------------- YAML parser ------------------------------- */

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

class ManifestError extends Error {
  field: string;
  line?: number;
  column?: number;

  constructor(message: string, field: string, line?: number, column?: number) {
    super(message);
    this.name = "ManifestError";
    this.field = field;
    this.line = line;
    this.column = column;
  }
}

interface SrcLine {
  indent: number;
  text: string;
  lineNo: number;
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
    if (ch === '"') inDouble = true;
    else if (ch === "'") inSingle = true;
    else if (ch === "[" || ch === "{") depth++;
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
  if (/^[-+]?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][-+]?\d+)?$/.test(value)) return Number(value);
  return value;
}

function parseDoubleQuoted(text: string, line: number, column: number): string {
  if (!/^"(?:[^"\\]|\\.|\\\n)*"$/.test(text)) {
    throw new YamlError("Unterminated or invalid double-quoted string.", line, column);
  }
  try {
    return JSON.parse(text.replace(/\\\n/g, "")) as string;
  } catch {
    throw new YamlError("Invalid escape sequence in double-quoted string.", line, column);
  }
}

function parseSingleQuoted(text: string, line: number, column: number): string {
  if (!/^'(?:[^']|'')*'$/.test(text)) {
    throw new YamlError("Unterminated single-quoted string.", line, column);
  }
  return text.slice(1, -1).replace(/''/g, "'");
}

function unquoteKey(rawKey: string, line: number, column: number): string {
  const key = rawKey.trim();
  if (key === "") throw new YamlError("Found a colon without a key name.", line, column);
  if (key.startsWith('"') || key.startsWith("'")) {
    const parsed = key.startsWith('"')
      ? parseDoubleQuoted(key, line, column)
      : parseSingleQuoted(key, line, column);
    return String(parsed);
  }
  return key;
}

function parseFlow(text: string, line: number, column: number): unknown {
  let pos = 0;
  const skipWs = () => {
    while (pos < text.length && /\s/.test(text[pos])) pos++;
  };
  const parseValue = (): unknown => {
    skipWs();
    const ch = text[pos];
    if (ch === undefined)
      throw new YamlError("Unexpected end of inline value.", line, column + pos);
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
        throw new YamlError(
          "Expected a comma or closing bracket in the inline list.",
          line,
          column + pos,
        );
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
          } else if (c === ":") break;
          pos++;
        }
        if (text[pos] !== ":") {
          throw new YamlError("Expected a colon inside the inline mapping.", line, column + pos);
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
        throw new YamlError(
          "Expected a comma or closing brace in the inline mapping.",
          line,
          column + pos,
        );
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
    throw new YamlError("Unexpected characters after the inline value.", line, column + pos);
  }
  return value;
}

function parseInlineValue(text: string, line: number, column: number): unknown {
  const value = text.trim();
  if (value.startsWith("&") || value.startsWith("*") || value.startsWith("!")) {
    throw new YamlError(
      "YAML anchors, aliases, and tags are not supported. Expand the manifest first.",
      line,
      column,
    );
  }
  if (value.startsWith('"') || value.startsWith("'")) {
    return value.startsWith('"')
      ? parseDoubleQuoted(value, line, column)
      : parseSingleQuoted(value, line, column);
  }
  if (value.startsWith("[") || value.startsWith("{")) return parseFlow(value, line, column);
  return parsePlainScalar(value);
}

function isBlockScalarHeader(text: string): boolean {
  return /^[|>][+-]?\d*$/.test(text);
}

function isSequenceLine(text: string): boolean {
  return text === "-" || text.startsWith("- ");
}

function isIgnorable(line: SrcLine): boolean {
  const trimmed = line.text.trim();
  return trimmed === "" || trimmed.startsWith("#");
}

function skipIgnorable(lines: SrcLine[], index: number): number {
  let i = index;
  while (i < lines.length && isIgnorable(lines[i])) i++;
  return i;
}

function readBlockScalar(
  lines: SrcLine[],
  startIndex: number,
  parentIndent: number,
  header: string,
): [string, number] {
  const collected: SrcLine[] = [];
  let i = startIndex;
  while (i < lines.length) {
    const current = lines[i];
    if (current.text.trim() !== "" && current.indent <= parentIndent) break;
    collected.push(current);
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
  while (end > 0 && dedented[end - 1] === "") end--;
  const core = dedented.slice(0, end);
  let body: string;
  if (header.startsWith("|")) {
    body = core.join("\n");
  } else {
    let folded = "";
    for (const entry of core) {
      if (entry === "") folded += "\n";
      else if (folded === "" || folded.endsWith("\n")) folded += entry;
      else folded += ` ${entry}`;
    }
    body = folded;
  }
  const chomp = header.length > 1 && (header[1] === "-" || header[1] === "+") ? header[1] : "";
  if (chomp === "-") return [body, i];
  return [body.endsWith("\n") ? body : `${body}\n`, i];
}

function parseYamlDocument(input: string, field: string) {
  if (input.length > MAX_MANIFEST_CHARS) {
    throw new ManifestError(
      `Manifest is ${input.length.toLocaleString("en-US")} characters; keep each manifest under ${MAX_MANIFEST_CHARS.toLocaleString("en-US")} characters.`,
      field,
    );
  }
  const normalized = input.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const rawLines = normalized.split("\n");
  if (rawLines.length > MAX_YAML_LINES) {
    throw new ManifestError(
      `Manifest has ${rawLines.length} lines; keep each manifest under ${MAX_YAML_LINES} lines.`,
      field,
    );
  }

  const lines: SrcLine[] = [];
  let contentSeen = false;
  let ended = false;
  for (let i = 0; i < rawLines.length; i++) {
    const raw = rawLines[i];
    const trimmed = raw.trim();
    const lineNo = i + 1;
    if (trimmed === "---") {
      if (contentSeen) {
        throw new ManifestError(
          "Multi-document YAML is not supported. Paste one manifest at a time.",
          field,
          lineNo,
          1,
        );
      }
      continue;
    }
    if (trimmed === "...") {
      ended = true;
      continue;
    }
    let indent = 0;
    while (indent < raw.length && raw[indent] === " ") indent++;
    if (raw[indent] === "\t") {
      throw new ManifestError("Tabs cannot indent YAML. Use spaces.", field, lineNo, indent + 1);
    }
    const text = raw.slice(indent).trimEnd();
    if (text === "" || text.startsWith("#")) {
      lines.push({ indent, text, lineNo });
      continue;
    }
    if (ended) {
      throw new ManifestError(
        "Multi-document YAML is not supported. Paste one manifest at a time.",
        field,
        lineNo,
        1,
      );
    }
    contentSeen = true;
    lines.push({ indent, text, lineNo });
  }

  const lineByObject = new WeakMap<object, number>();
  const mark = (value: unknown, lineNo: number) => {
    if (value !== null && typeof value === "object") lineByObject.set(value, lineNo);
  };

  const parseSequence = (index: number, indent: number): [unknown[], number] => {
    const items: unknown[] = [];
    let i = index;
    while (true) {
      i = skipIgnorable(lines, i);
      if (i >= lines.length) break;
      const line = lines[i];
      if (line.indent < indent) break;
      if (line.indent > indent) {
        throw new ManifestError(
          `Unexpected indentation of ${line.indent} spaces inside a list.`,
          field,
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
        const next = skipIgnorable(lines, i + 1);
        if (next < lines.length && lines[next].indent > indent) {
          const [value, after] = parseBlock(next, lines[next].indent);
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
      if (!content.startsWith("[") && !content.startsWith("{") && splitKeyValue(content)) {
        const [obj, after] = parseMapEntries(i + 1, itemIndent, {
          text: rest,
          lineNo: line.lineNo,
          column: itemIndent + 1,
        });
        mark(obj, line.lineNo);
        items.push(obj);
        i = after;
        continue;
      }
      items.push(parseInlineValue(rest, line.lineNo, itemIndent + 1));
      i += 1;
    }
    return [items, i];
  };

  const parseMapEntries = (
    index: number,
    indent: number,
    seed?: { text: string; lineNo: number; column: number },
  ): [Record<string, unknown>, number] => {
    const result: Record<string, unknown> = {};
    if (seed) mark(result, seed.lineNo);
    let i = index;
    let pending: { text: string; lineNo: number; column: number } | null = seed ?? null;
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
        i = skipIgnorable(lines, i);
        if (i >= lines.length) break;
        const line = lines[i];
        if (line.indent < indent) break;
        if (line.indent > indent) {
          throw new ManifestError(
            `Unexpected indentation of ${line.indent} spaces. Sibling keys must align at ${indent} spaces.`,
            field,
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
        throw new ManifestError(
          `Expected "key: value" but found "${trimmed.slice(0, 48)}".`,
          field,
          lineNo,
          baseColumn,
        );
      }
      const key = unquoteKey(pair.key, lineNo, baseColumn);
      if (Object.hasOwn(result, key)) {
        throw new ManifestError(
          `Duplicate key "${key}". Remove one of the repeated keys.`,
          field,
          lineNo,
          baseColumn,
        );
      }
      const rest = pair.rest.trim();
      let value: unknown;
      if (rest === "") {
        const next = skipIgnorable(lines, nextIndex);
        if (next < lines.length && lines[next].indent > indent) {
          const [nested, after] = parseBlock(next, lines[next].indent);
          value = nested;
          if (isRecord(nested)) mark(nested, lineNo);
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
    if (!lineByObject.has(result)) mark(result, lines[index]?.lineNo ?? 1);
    return [result, i];
  };

  const parseBlock = (index: number, indent: number): [unknown, number] => {
    const first = lines[index];
    if (isSequenceLine(first.text)) return parseSequence(index, indent);
    return parseMapEntries(index, indent);
  };

  const first = skipIgnorable(lines, 0);
  if (first >= lines.length) {
    throw new ManifestError(
      `Manifest is empty. Paste a Kubernetes Pod or workload YAML (${field === "manifest" ? "current" : "target"}).`,
      field,
      1,
      1,
    );
  }
  if (lines[first].indent !== 0) {
    throw new ManifestError(
      "Top-level keys must start at column 1 without leading spaces.",
      field,
      lines[first].lineNo,
      lines[first].indent + 1,
    );
  }
  const [value, next] = parseBlock(first, 0);
  const leftover = skipIgnorable(lines, next);
  if (leftover < lines.length) {
    const line = lines[leftover];
    throw new ManifestError(
      `Unexpected content "${line.text.slice(0, 40)}" after the manifest mapping ended.`,
      field,
      line.lineNo,
      line.indent + 1,
    );
  }
  return {
    value,
    lineOf: (target: unknown): number | undefined =>
      target !== null && typeof target === "object" ? lineByObject.get(target) : undefined,
  };
}

/* ------------------------------ Manifest model ----------------------------- */

interface RawResources {
  requests: Record<string, string>;
  limits: Record<string, string>;
  line: number;
}

interface ContainerModel {
  name: string;
  role: "regular" | "init" | "sidecar";
  resizePolicy: Record<string, string>;
  invalidResizePolicies: InvalidResizePolicy[];
  resources: RawResources | undefined;
  line: number;
}

interface InvalidResizePolicy {
  container: string;
  resource: string;
  value: string;
  line: number;
}

interface PodModel {
  field: string;
  kind: string;
  name: string;
  namespace: string;
  isPod: boolean;
  restartPolicy: string;
  priorityClassName: string;
  podResources: RawResources | undefined;
  regularContainers: ContainerModel[];
  initContainers: ContainerModel[];
  invalidResizePolicies: InvalidResizePolicy[];
  invalidRestartPolicy: { value: string; line: number } | null;
  specLine: number;
  containerCount: number;
}

function readResourceSection(
  value: unknown,
  path: string,
  field: string,
  line: number | undefined,
): Record<string, string> {
  const out: Record<string, string> = {};
  if (value === undefined || value === null) return out;
  if (!isRecord(value)) {
    throw new ManifestError(`${path} must be a mapping.`, field, line);
  }
  for (const [key, raw] of Object.entries(value)) {
    if (raw === undefined || raw === null) continue;
    if (typeof raw === "string") out[key] = raw.trim();
    else if (typeof raw === "number" && Number.isFinite(raw)) out[key] = String(raw);
    else {
      throw new ManifestError(`${path}.${key} must be a string or number quantity.`, field, line);
    }
  }
  return out;
}

function toRawResources(
  value: unknown,
  line: number | undefined,
  path: string,
  field: string,
): RawResources | undefined {
  if (value === undefined || value === null) return undefined;
  if (!isRecord(value)) {
    throw new ManifestError(`${path} must be a mapping of resources.`, field, line);
  }
  const lineNo = line ?? 1;
  return {
    requests: readResourceSection(value.requests, `${path}.requests`, field, lineNo),
    limits: readResourceSection(value.limits, `${path}.limits`, field, lineNo),
    line: lineNo,
  };
}

function parseContainerEntry(
  raw: unknown,
  role: "regular" | "init" | "sidecar",
  path: string,
  podSpecLine: number,
  lineOf: (value: unknown) => number | undefined,
  field: string,
): ContainerModel {
  if (!isRecord(raw)) throw new ManifestError(`${path} must be a mapping.`, field, podSpecLine);
  const nameRaw = raw.name;
  if (typeof nameRaw !== "string" || nameRaw.trim() === "") {
    throw new ManifestError(`${path}.name is required.`, field, lineOf(raw) ?? podSpecLine);
  }
  const name = nameRaw.trim();
  const line = lineOf(raw) ?? podSpecLine;
  const resources = toRawResources(
    raw.resources,
    lineOf(raw.resources),
    `${path}.resources`,
    field,
  );
  const resizePolicy: Record<string, string> = {};
  const invalid: InvalidResizePolicy[] = [];
  if (raw.resizePolicy !== undefined && raw.resizePolicy !== null) {
    if (!Array.isArray(raw.resizePolicy)) {
      throw new ManifestError(`${path}.resizePolicy must be a list.`, field, line);
    }
    for (const entry of raw.resizePolicy) {
      if (!isRecord(entry)) continue;
      const resource = typeof entry.resourceName === "string" ? entry.resourceName.trim() : "";
      if (!resource) continue;
      const policy = typeof entry.restartPolicy === "string" ? entry.restartPolicy.trim() : "";
      if (policy === "NotRequired" || policy === "RestartContainer") {
        resizePolicy[resource] = policy;
      } else {
        invalid.push({ container: name, resource, value: policy || "(empty)", line });
      }
    }
  }
  return { name, role, resizePolicy, invalidResizePolicies: invalid, resources, line };
}

function getPodSpec(
  root: Record<string, unknown>,
  kind: string,
  field: string,
  lineOf: (value: unknown) => number | undefined,
): { podSpec: Record<string, unknown>; specLine: number } {
  if (kind === "Pod") {
    if (!isRecord(root.spec)) {
      throw new ManifestError("Pod manifest needs a spec mapping.", field, lineOf(root.spec));
    }
    return { podSpec: root.spec, specLine: lineOf(root.spec) ?? 1 };
  }
  let node: unknown = root.spec;
  if (kind === "CronJob") {
    node = isRecord(node) && isRecord(node.jobTemplate) ? node.jobTemplate.spec : undefined;
  }
  if (isRecord(node) && isRecord(node.template)) node = node.template.spec;
  else node = undefined;
  if (!isRecord(node)) {
    throw new ManifestError(
      `${kind} manifest needs spec.template.spec with containers.`,
      field,
      lineOf(root.spec),
    );
  }
  return { podSpec: node, specLine: lineOf(node) ?? 1 };
}

function parseManifest(input: string, field: string): PodModel {
  let parsed: ReturnType<typeof parseYamlDocument>;
  try {
    parsed = parseYamlDocument(input, field);
  } catch (error) {
    if (error instanceof YamlError) {
      throw new ManifestError(error.message, field, error.line, error.column);
    }
    throw error;
  }
  const root = parsed.value;
  if (!isRecord(root)) {
    throw new ManifestError("Manifest root must be a mapping with kind and metadata.", field, 1, 1);
  }
  const kindRaw = root.kind;
  if (typeof kindRaw !== "string" || kindRaw.trim() === "") {
    throw new ManifestError("Manifest is missing kind.", field, parsed.lineOf(root));
  }
  const kind = kindRaw.trim();
  if (!SUPPORTED_KINDS.has(kind)) {
    throw new ManifestError(
      `Unsupported kind "${kind}". Supported: Pod, Deployment, StatefulSet, DaemonSet, ReplicaSet, Job, CronJob.`,
      field,
      parsed.lineOf(root),
    );
  }
  const metadata = isRecord(root.metadata) ? root.metadata : null;
  const nameRaw = metadata?.name;
  if (typeof nameRaw !== "string" || nameRaw.trim() === "") {
    throw new ManifestError(
      "metadata.name is required. generateName alone cannot target a pod or workload.",
      field,
      parsed.lineOf(metadata),
    );
  }
  const name = nameRaw.trim();
  const namespaceRaw = metadata?.namespace;
  const namespace =
    typeof namespaceRaw === "string" && namespaceRaw.trim() !== ""
      ? namespaceRaw.trim()
      : "default";
  const { podSpec, specLine } = getPodSpec(root, kind, field, parsed.lineOf);

  const rawContainers = podSpec.containers;
  if (!Array.isArray(rawContainers) || rawContainers.length === 0) {
    throw new ManifestError(
      "Pod spec must define at least one container in containers.",
      field,
      parsed.lineOf(podSpec),
    );
  }
  let rawInitContainers: unknown[] = [];
  if (podSpec.initContainers !== undefined && podSpec.initContainers !== null) {
    if (!Array.isArray(podSpec.initContainers)) {
      throw new ManifestError(
        "spec.initContainers must be a list.",
        field,
        parsed.lineOf(podSpec.initContainers),
      );
    }
    rawInitContainers = podSpec.initContainers;
  }
  const total = rawContainers.length + rawInitContainers.length;
  if (total > MAX_CONTAINERS) {
    throw new ManifestError(
      `Manifest defines ${total} containers; keep it under ${MAX_CONTAINERS}.`,
      field,
      specLine,
    );
  }

  const regularContainers: ContainerModel[] = [];
  const initContainers: ContainerModel[] = [];
  const invalidResizePolicies: InvalidResizePolicy[] = [];
  const seen = new Set<string>();
  const register = (container: ContainerModel) => {
    if (seen.has(container.name)) {
      throw new ManifestError(
        `Duplicate container name "${container.name}". Container names must be unique inside a Pod.`,
        field,
        container.line,
      );
    }
    seen.add(container.name);
  };
  rawContainers.forEach((entry, index) => {
    const container = parseContainerEntry(
      entry,
      "regular",
      `spec.containers[${index}]`,
      specLine,
      parsed.lineOf,
      field,
    );
    register(container);
    invalidResizePolicies.push(...container.invalidResizePolicies);
    regularContainers.push(container);
  });
  rawInitContainers.forEach((entry, index) => {
    let role: "init" | "sidecar" = "init";
    if (isRecord(entry) && typeof entry.restartPolicy === "string") {
      if (entry.restartPolicy.trim() === "Always") role = "sidecar";
    }
    const container = parseContainerEntry(
      entry,
      role,
      `spec.initContainers[${index}]`,
      specLine,
      parsed.lineOf,
      field,
    );
    register(container);
    invalidResizePolicies.push(...container.invalidResizePolicies);
    initContainers.push(container);
  });

  let restartPolicy = "Always";
  let invalidRestartPolicy: { value: string; line: number } | null = null;
  if (podSpec.restartPolicy !== undefined && podSpec.restartPolicy !== null) {
    const value = String(podSpec.restartPolicy).trim();
    if (value === "Always" || value === "OnFailure" || value === "Never") {
      restartPolicy = value;
    } else {
      invalidRestartPolicy = { value, line: parsed.lineOf(podSpec.restartPolicy) ?? specLine };
    }
  }
  const priorityClassName =
    typeof podSpec.priorityClassName === "string" ? podSpec.priorityClassName.trim() : "";
  const podResources = toRawResources(
    podSpec.resources,
    parsed.lineOf(podSpec.resources),
    "spec.resources",
    field,
  );
  return {
    field,
    kind,
    name,
    namespace,
    isPod: kind === "Pod",
    restartPolicy,
    priorityClassName,
    podResources,
    regularContainers,
    initContainers,
    invalidResizePolicies,
    invalidRestartPolicy,
    specLine,
    containerCount: total,
  };
}

/* ------------------------------- Calculations ------------------------------ */

interface CalcContainer {
  model: ContainerModel;
  name: string;
  role: "regular" | "init" | "sidecar";
  req: Map<string, number>;
  lim: Map<string, number>;
}

interface AggregateResult {
  request: number;
  limit: number | null;
  afterRequest: number;
  afterLimit: number | null;
  initRequest: number;
  initLimit: number | null;
}

interface EffectiveResult {
  request: number;
  limit: number | null;
}

interface PodCalc {
  model: PodModel;
  regular: CalcContainer[];
  inits: CalcContainer[];
  all: CalcContainer[];
  keys: string[];
  podLevelSet: boolean;
  explicitPodReq: Map<string, number>;
  explicitPodLim: Map<string, number>;
  aggregate: Map<string, AggregateResult>;
  effective: Map<string, EffectiveResult>;
  qos: QosClass;
  swapEligible: boolean;
  swapMemoryRequest: number;
}

function pushInvalidQuantity(
  findings: Finding[],
  prefix: string,
  subject: string,
  raw: string,
  line: number | undefined,
  kind: "invalid" | "negative",
) {
  findings.push({
    severity: "error",
    code: kind === "invalid" ? "invalid-quantity" : "negative-quantity",
    message:
      kind === "invalid"
        ? `${prefix}${subject} value "${raw}" is not a valid Kubernetes quantity.`
        : `${prefix}${subject} must not be negative.`,
    line,
  });
}

function calcContainer(model: ContainerModel, prefix: string, findings: Finding[]): CalcContainer {
  const req = new Map<string, number>();
  const lim = new Map<string, number>();
  const line = model.resources?.line ?? model.line;
  const read = (section: Record<string, string>, kind: "requests" | "limits") => {
    for (const [key, raw] of Object.entries(section)) {
      if (!isSupportedResource(key)) continue;
      const value = parseQuantity(raw, key === "cpu" ? "cpu" : "bytes");
      if (value === null) {
        pushInvalidQuantity(
          findings,
          prefix,
          `container ${model.name} ${kind}.${key}`,
          raw,
          line,
          "invalid",
        );
        continue;
      }
      if (value < 0) {
        pushInvalidQuantity(
          findings,
          prefix,
          `container ${model.name} ${kind}.${key}`,
          raw,
          line,
          "negative",
        );
        continue;
      }
      if (kind === "requests") req.set(key, value);
      else lim.set(key, value);
    }
  };
  if (model.resources) {
    read(model.resources.requests, "requests");
    read(model.resources.limits, "limits");
  }
  for (const [key, value] of lim) {
    if (!req.has(key)) req.set(key, value);
  }
  return { model, name: model.name, role: model.role, req, lim };
}

function computeAggregate(
  regular: CalcContainer[],
  inits: CalcContainer[],
  key: string,
): AggregateResult {
  const huge = isHugepages(key);
  const limitOf = (c: CalcContainer): number | null => {
    const own = c.lim.get(key);
    if (huge) return own ?? 0;
    return own ?? null;
  };
  const reqOf = (c: CalcContainer): number => c.req.get(key) ?? 0;
  const nonInit = [...regular, ...inits.filter((c) => c.role === "sidecar")];

  const afterRequest = nonInit.reduce((sum, c) => sum + reqOf(c), 0);
  let afterLimit: number | null = 0;
  for (const c of nonInit) {
    const own = limitOf(c);
    if (own === null) {
      afterLimit = null;
      break;
    }
    afterLimit += own;
  }

  let maxInitRequest = 0;
  let maxInitLimit: number | null = 0;
  let runningSidecarRequest = 0;
  let runningSidecarLimit: number | null = 0;
  for (const c of inits) {
    const ownReq = reqOf(c);
    maxInitRequest = Math.max(maxInitRequest, ownReq + runningSidecarRequest);
    const ownLim = limitOf(c);
    if (huge) {
      const entry = (ownLim ?? 0) + (runningSidecarLimit ?? 0);
      maxInitLimit = Math.max(maxInitLimit ?? 0, entry);
    } else if (ownLim === null || runningSidecarLimit === null) {
      maxInitLimit = null;
    } else if (maxInitLimit !== null) {
      maxInitLimit = Math.max(maxInitLimit, ownLim + runningSidecarLimit);
    }
    if (c.role === "sidecar") {
      runningSidecarRequest += ownReq;
      if (huge) {
        runningSidecarLimit = (runningSidecarLimit ?? 0) + (ownLim ?? 0);
      } else {
        runningSidecarLimit =
          runningSidecarLimit === null || ownLim === null ? null : runningSidecarLimit + ownLim;
      }
    }
  }

  const request = Math.max(afterRequest, maxInitRequest);
  let limit: number | null;
  if (huge) limit = Math.max(afterLimit ?? 0, maxInitLimit ?? 0);
  else if (afterLimit === null || maxInitLimit === null) limit = null;
  else limit = Math.max(afterLimit, maxInitLimit);

  return {
    request,
    limit,
    afterRequest,
    afterLimit,
    initRequest: maxInitRequest,
    initLimit: maxInitLimit,
  };
}

function computeQos(
  podLevelSet: boolean,
  effective: Map<string, EffectiveResult>,
  all: CalcContainer[],
): QosClass {
  const cpu = effective.get("cpu");
  const mem = effective.get("memory");
  const podCpuReq = cpu?.request ?? 0;
  const podCpuLim = cpu?.limit ?? null;
  const podMemReq = mem?.request ?? 0;
  const podMemLim = mem?.limit ?? null;
  if (podLevelSet) {
    if (
      podCpuReq > 0 &&
      podCpuLim !== null &&
      podCpuLim > 0 &&
      eq(podCpuReq, podCpuLim) &&
      podMemReq > 0 &&
      podMemLim !== null &&
      podMemLim > 0 &&
      eq(podMemReq, podMemLim)
    ) {
      return "Guaranteed";
    }
    const podAny =
      podCpuReq > 0 ||
      (podCpuLim !== null && podCpuLim > 0) ||
      podMemReq > 0 ||
      (podMemLim !== null && podMemLim > 0);
    if (podAny) return "Burstable";
    const containerAny = all.some(
      (c) =>
        (c.req.get("cpu") ?? 0) > 0 ||
        (c.req.get("memory") ?? 0) > 0 ||
        (c.lim.get("cpu") ?? 0) > 0 ||
        (c.lim.get("memory") ?? 0) > 0,
    );
    return containerAny ? "Burstable" : "BestEffort";
  }
  let guaranteed = all.length > 0;
  let any = false;
  for (const c of all) {
    for (const key of ["cpu", "memory"]) {
      const request = c.req.get(key) ?? 0;
      const limit = c.lim.get(key) ?? null;
      if (request > 0 || (limit !== null && limit > 0)) any = true;
      if (!(request > 0 && limit !== null && limit > 0 && eq(request, limit))) {
        guaranteed = false;
      }
    }
  }
  if (guaranteed) return "Guaranteed";
  return any ? "Burstable" : "BestEffort";
}

function computePodCalc(model: PodModel, prefix: string, findings: Finding[]): PodCalc {
  const regular = model.regularContainers.map((c) => calcContainer(c, prefix, findings));
  const inits = model.initContainers.map((c) => calcContainer(c, prefix, findings));
  const all = [...regular, ...inits];

  const keySet = new Set<string>(["cpu", "memory"]);
  for (const c of all) {
    for (const key of [...c.req.keys(), ...c.lim.keys()]) keySet.add(key);
  }
  const rawPod = model.podResources;
  const explicitPodReq = new Map<string, number>();
  const explicitPodLim = new Map<string, number>();
  if (rawPod) {
    for (const [kind, section] of [
      ["requests", rawPod.requests],
      ["limits", rawPod.limits],
    ] as const) {
      for (const [key, raw] of Object.entries(section)) {
        if (!isSupportedResource(key)) {
          findings.push({
            severity: "error",
            code: "unsupported-pod-resource",
            message: `${prefix}spec.resources.${kind}.${key} is not supported at pod level; only cpu, memory, and hugepages-* can be set in spec.resources.`,
            line: rawPod.line,
          });
          continue;
        }
        keySet.add(key);
        const value = parseQuantity(raw, key === "cpu" ? "cpu" : "bytes");
        if (value === null) {
          pushInvalidQuantity(
            findings,
            prefix,
            `spec.resources.${kind}.${key}`,
            raw,
            rawPod.line,
            "invalid",
          );
          continue;
        }
        if (value < 0) {
          pushInvalidQuantity(
            findings,
            prefix,
            `spec.resources.${kind}.${key}`,
            raw,
            rawPod.line,
            "negative",
          );
          continue;
        }
        if (kind === "requests") explicitPodReq.set(key, value);
        else explicitPodLim.set(key, value);
      }
    }
  }
  const keys = [...keySet].sort((a, b) => {
    if (a === "cpu") return -1;
    if (b === "cpu") return 1;
    if (a === "memory") return -1;
    if (b === "memory") return 1;
    return a.localeCompare(b);
  });
  const podLevelSet = explicitPodReq.size > 0 || explicitPodLim.size > 0;
  const aggregate = new Map<string, AggregateResult>();
  for (const key of keys) aggregate.set(key, computeAggregate(regular, inits, key));

  const effective = new Map<string, EffectiveResult>();
  for (const key of keys) {
    const agg = aggregate.get(key) as AggregateResult;
    if (!podLevelSet) {
      effective.set(key, { request: agg.request, limit: agg.limit });
      continue;
    }
    if (isHugepages(key)) {
      const limExplicit = explicitPodLim.get(key);
      const reqExplicit = explicitPodReq.get(key);
      const limit = limExplicit ?? agg.limit ?? 0;
      const request = reqExplicit ?? (limExplicit !== undefined ? limExplicit : agg.request);
      effective.set(key, { request, limit });
      continue;
    }
    const reqExplicit = explicitPodReq.get(key);
    const limExplicit = explicitPodLim.get(key);
    let request: number;
    if (reqExplicit !== undefined) request = reqExplicit;
    else if (agg.request > 0) request = agg.request;
    else if (limExplicit !== undefined) request = limExplicit;
    else request = 0;
    let limit: number | null;
    if (limExplicit !== undefined) limit = limExplicit;
    else {
      const everyHasLimit = all.every((c) => c.lim.has(key));
      limit = everyHasLimit ? Math.max(agg.limit ?? 0, request) : null;
    }
    effective.set(key, { request, limit });
  }

  const qos = computeQos(podLevelSet, effective, all);
  const memReq = effective.get("memory")?.request ?? 0;
  const memLim = effective.get("memory")?.limit ?? null;
  const critical =
    model.priorityClassName === "system-cluster-critical" ||
    model.priorityClassName === "system-node-critical";
  const swapEligible =
    qos === "Burstable" && !critical && memReq > 0 && (memLim === null || !eq(memReq, memLim));

  return {
    model,
    regular,
    inits,
    all,
    keys,
    podLevelSet,
    explicitPodReq,
    explicitPodLim,
    aggregate,
    effective,
    qos,
    swapEligible,
    swapMemoryRequest: memReq,
  };
}

function validatePodIntrinsic(
  calc: PodCalc,
  options: ResizeOptions,
  prefix: string,
  findings: Finding[],
) {
  const m = calc.model;
  if (m.invalidRestartPolicy) {
    findings.push({
      severity: "error",
      code: "invalid-restart-policy",
      message: `${prefix}spec.restartPolicy "${m.invalidRestartPolicy.value}" is not valid; use Always, OnFailure, or Never.`,
      line: m.invalidRestartPolicy.line,
    });
  }
  for (const invalid of m.invalidResizePolicies) {
    findings.push({
      severity: "error",
      code: "invalid-resize-policy",
      message: `${prefix}container ${invalid.container} resizePolicy ${invalid.resource} has invalid restartPolicy "${invalid.value}"; use NotRequired or RestartContainer.`,
      line: invalid.line,
    });
  }
  const restartingContainers: string[] = [];
  const initRestarting: string[] = [];
  for (const c of m.regularContainers) {
    for (const [resource, policy] of Object.entries(c.resizePolicy)) {
      if (policy !== "RestartContainer") continue;
      if (m.restartPolicy === "Never") restartingContainers.push(`${c.name} (${resource})`);
    }
  }
  for (const c of m.initContainers) {
    const badResources = Object.entries(c.resizePolicy)
      .filter(([, policy]) => policy === "RestartContainer")
      .map(([resource]) => resource);
    if (badResources.length === 0) continue;
    if (m.restartPolicy === "Never")
      restartingContainers.push(`${c.name} (${badResources.join(", ")})`);
    if (c.role === "init") initRestarting.push(`${c.name} (${badResources.join(", ")})`);
  }
  if (m.restartPolicy === "Never" && restartingContainers.length > 0) {
    findings.push({
      severity: "error",
      code: "resize-policy-restart-never",
      message: `${prefix}spec.restartPolicy is Never, so every container resizePolicy must be NotRequired; RestartContainer is set for ${restartingContainers.join("; ")}.`,
      line: m.specLine,
    });
  }
  if (initRestarting.length > 0) {
    findings.push({
      severity: "error",
      code: "init-resize-policy",
      message: `${prefix}non-restartable init container cannot use RestartContainer in resizePolicy: ${initRestarting.join("; ")}.`,
      line: m.specLine,
    });
  }

  for (const c of calc.all) {
    const line = c.model.resources?.line ?? c.model.line;
    for (const key of calc.keys) {
      const request = c.req.get(key) ?? 0;
      const limit = c.lim.get(key);
      if (limit !== undefined && request > limit + EPS) {
        findings.push({
          severity: "error",
          code: "container-request-limit",
          message: `${prefix}container ${c.name} ${key} request (${formatQty(key, request)}) is greater than its limit (${formatQty(key, limit)}).`,
          line,
        });
      }
      if (isHugepages(key)) {
        const reqRaw = c.model.resources?.requests[key];
        const limRaw = c.model.resources?.limits[key];
        if (reqRaw !== undefined && limRaw === undefined) {
          findings.push({
            severity: "error",
            code: "hugepages-request-limit-mismatch",
            message: `${prefix}container ${c.name} sets requests.${key} without a matching limits.${key}; huge pages cannot be overcommitted, so request and limit must be equal.`,
            line,
          });
        } else if (reqRaw !== undefined && limRaw !== undefined) {
          const rq = parseQuantity(reqRaw, "bytes");
          const lm = parseQuantity(limRaw, "bytes");
          if (rq !== null && lm !== null && !eq(rq, lm)) {
            findings.push({
              severity: "error",
              code: "hugepages-request-limit-mismatch",
              message: `${prefix}container ${c.name} ${key} request (${formatBytes(rq)}) must equal its limit (${formatBytes(lm)}); huge pages cannot be overcommitted.`,
              line,
            });
          }
        }
      }
    }
  }

  const podLine = m.podResources?.line ?? m.specLine;
  for (const key of calc.keys) {
    const eff = calc.effective.get(key) as EffectiveResult;
    const agg = calc.aggregate.get(key) as AggregateResult;
    if (eff.limit !== null && eff.request > eff.limit + EPS) {
      findings.push({
        severity: "error",
        code: "pod-request-limit",
        message: `${prefix}spec.resources request for ${key} (${formatQty(key, eff.request)}) exceeds the pod-level limit (${formatQty(key, eff.limit)}); a pod-level request must not exceed its limit.`,
        line: podLine,
      });
    }
    const explicitReq = calc.explicitPodReq.get(key);
    if (explicitReq !== undefined && explicitReq + EPS < agg.request) {
      findings.push({
        severity: "error",
        code: "pod-request-below-aggregate",
        message: `${prefix}spec.resources.requests.${key} (${formatQty(key, explicitReq)}) is below the effective aggregate container request of ${formatQty(key, agg.request)} (containers after init ${formatQty(key, agg.afterRequest)}, init peak ${formatQty(key, agg.initRequest)}). Pod-level requests must cover regular containers, sidecars, and the init peak.`,
        line: podLine,
      });
    }
    const explicitLim = calc.explicitPodLim.get(key);
    if (explicitLim === undefined) continue;
    if (isHugepages(key)) {
      const aggLimit = agg.limit ?? 0;
      if (aggLimit > explicitLim + EPS) {
        findings.push({
          severity: "error",
          code: "hugepages-limit-below-aggregate",
          message: `${prefix}spec.resources.limits.${key} (${formatBytes(explicitLim)}) is below the aggregate container huge page limit of ${formatBytes(aggLimit)}; huge pages cannot be overcommitted.`,
          line: podLine,
        });
      }
      continue;
    }
    for (const c of calc.all) {
      const own = c.lim.get(key);
      if (own !== undefined && own > explicitLim + EPS) {
        findings.push({
          severity: "error",
          code: "container-limit-above-pod",
          message: `${prefix}container ${c.name} ${key} limit (${formatQty(key, own)}) exceeds the pod-level limit (${formatQty(key, explicitLim)}); every container limit must be less than or equal to the pod-level limit.`,
          line: c.model.resources?.line ?? c.model.line,
        });
      }
    }
  }

  if (options.swapBehavior === "LimitedSwap" && calc.podLevelSet) {
    const memReq = calc.effective.get("memory")?.request ?? 0;
    const memLim = calc.effective.get("memory")?.limit ?? null;
    if (memReq > 0 && memLim !== null && eq(memReq, memLim)) {
      findings.push({
        severity: "warn",
        code: "limitedswap-pod-level-no-swap",
        message: `${prefix}pod-level memory request equals its limit (${formatBytes(memReq)}), so on Linux cgroup v2 nodes with swapBehavior LimitedSwap in Kubernetes v1.38 this Pod gets no swap at all (memory.swap.max=0) for the Pod and every container, even if a container sets a lower memory request.`,
        line: podLine,
      });
    }
  }
}

/* ------------------------------- Resize checks ------------------------------ */

interface ResourceDiff {
  group: "pod" | "regular" | "init";
  containerName?: string;
  kind: "requests" | "limits";
  resource: "cpu" | "memory";
  raw: string;
  oldValue: number | undefined;
  newValue: number;
}

function findCommonContainers(current: PodCalc, target: PodCalc) {
  const pairs: {
    group: "regular" | "init";
    name: string;
    cur: CalcContainer;
    tgt: CalcContainer;
    curModel: ContainerModel;
    tgtModel: ContainerModel;
  }[] = [];
  for (const [group, curList, tgtList] of [
    ["regular", current.regular, target.regular],
    ["init", current.inits, target.inits],
  ] as const) {
    const tgtByName = new Map(tgtList.map((c) => [c.name, c]));
    for (const cur of curList) {
      const tgt = tgtByName.get(cur.name);
      if (tgt) {
        pairs.push({
          group,
          name: cur.name,
          cur,
          tgt,
          curModel: cur.model,
          tgtModel: tgt.model,
        });
      }
    }
  }
  return pairs;
}

function effectiveContainerLimit(
  calc: PodCalc,
  container: CalcContainer,
  key: "cpu" | "memory",
): number | null {
  const own = container.lim.get(key);
  if (own !== undefined) return own;
  if (calc.podLevelSet) return calc.effective.get(key)?.limit ?? null;
  return null;
}

function addRemovalFindings(current: PodCalc, target: PodCalc, findings: Finding[]) {
  const targetPodLine = target.model.podResources?.line ?? target.model.specLine;
  for (const kind of ["requests", "limits"] as const) {
    const curSection = current.model.podResources?.[kind];
    const tgtSection = target.model.podResources?.[kind];
    if (!curSection) continue;
    for (const key of Object.keys(curSection)) {
      if (key !== "cpu" && key !== "memory") continue;
      if (!tgtSection || tgtSection[key] === undefined) {
        findings.push({
          severity: "error",
          code: "pod-resource-removed",
          message: `spec.resources.${kind}.${key} is set on the current Pod; a pod-level request or limit cannot be removed once set, only changed to another value.`,
          line: targetPodLine,
        });
      }
    }
  }
  for (const pair of findCommonContainers(current, target)) {
    const line = pair.tgtModel.resources?.line ?? pair.tgtModel.line;
    for (const kind of ["requests", "limits"] as const) {
      const curSection = pair.curModel.resources?.[kind];
      const tgtSection = pair.tgtModel.resources?.[kind];
      if (!curSection) continue;
      for (const key of Object.keys(curSection)) {
        if (key !== "cpu" && key !== "memory") continue;
        if (!tgtSection || tgtSection[key] === undefined) {
          findings.push({
            severity: "error",
            code: "container-resource-removed",
            message: `Container ${pair.name} ${kind}.${key} is set on the current Pod; resource requests and limits cannot be removed once set, only changed to another value.`,
            line,
          });
        }
      }
    }
  }
}

function hugepagesChanged(current: PodCalc, target: PodCalc): boolean {
  const compareSection = (
    curRaw: Record<string, string> | undefined,
    tgtRaw: Record<string, string> | undefined,
  ): boolean => {
    const keys = new Set<string>();
    for (const key of Object.keys(curRaw ?? {})) if (isHugepages(key)) keys.add(key);
    for (const key of Object.keys(tgtRaw ?? {})) if (isHugepages(key)) keys.add(key);
    for (const key of keys) {
      const cur = curRaw?.[key];
      const tgt = tgtRaw?.[key];
      if (cur === undefined && tgt === undefined) continue;
      if (cur === undefined || tgt === undefined) return true;
      const a = parseQuantity(cur, "bytes");
      const b = parseQuantity(tgt, "bytes");
      if (a === null || b === null || !eq(a, b)) return true;
    }
    return false;
  };
  for (const kind of ["requests", "limits"] as const) {
    if (compareSection(current.model.podResources?.[kind], target.model.podResources?.[kind])) {
      return true;
    }
  }
  for (const pair of findCommonContainers(current, target)) {
    for (const kind of ["requests", "limits"] as const) {
      if (compareSection(pair.curModel.resources?.[kind], pair.tgtModel.resources?.[kind])) {
        return true;
      }
    }
  }
  return false;
}

function collectDiffs(current: PodCalc, target: PodCalc): ResourceDiff[] {
  const diffs: ResourceDiff[] = [];
  const collect = (
    group: "pod" | "regular" | "init",
    containerName: string | undefined,
    curRes: RawResources | undefined,
    tgtRes: RawResources | undefined,
  ) => {
    if (!tgtRes) return;
    for (const kind of ["requests", "limits"] as const) {
      for (const resource of ["cpu", "memory"] as const) {
        const raw = tgtRes[kind][resource];
        if (raw === undefined) continue;
        const newValue = parseQuantity(raw, resource === "cpu" ? "cpu" : "bytes");
        if (newValue === null || newValue < 0) continue;
        const oldRaw = curRes?.[kind][resource];
        const oldValue =
          oldRaw === undefined
            ? undefined
            : (parseQuantity(oldRaw, resource === "cpu" ? "cpu" : "bytes") ?? undefined);
        if (oldValue !== undefined && eq(oldValue, newValue)) continue;
        diffs.push({ group, containerName, kind, resource, raw, oldValue, newValue });
      }
    }
  };
  collect("pod", undefined, current.model.podResources, target.model.podResources);
  for (const pair of findCommonContainers(current, target)) {
    collect(pair.group, pair.name, pair.curModel.resources, pair.tgtModel.resources);
  }
  return diffs;
}

function checkContainerExclusiveRules(
  name: string,
  oldRequest: number,
  newRequest: number,
  options: ResizeOptions,
  findings: Finding[],
  line: number | undefined,
) {
  if (eq(oldRequest, newRequest)) return;
  const oldInt = isIntegerCpu(oldRequest);
  const newInt = isIntegerCpu(newRequest);
  if (oldInt && newInt) {
    if (newRequest < oldRequest - EPS) {
      findings.push({
        severity: "error",
        code: "exclusive-cpu-below-baseline",
        message: `Container ${name} CPU request decreases from ${formatCpu(oldRequest)} to ${formatCpu(newRequest)}, below its baseline exclusive CPUs (current request assumed as baseline when no resize is pending). Kubelet rejects scaling an exclusive-CPU container below baseline as Infeasible.`,
        line,
      });
    } else if (
      options.fullPcpusOnly &&
      Math.round(newRequest / 1000) % options.cpusPerPhysicalCore !== 0
    ) {
      findings.push({
        severity: "error",
        code: "exclusive-cpu-smt-alignment",
        message: `Container ${name} requests ${formatCpu(newRequest)}, which is not a multiple of ${options.cpusPerPhysicalCore} CPUs per physical core with full-pcpus-only; kubelet reports SMT Alignment Error and marks the resize Infeasible.`,
        line,
      });
    }
    return;
  }
  if (oldInt !== newInt) {
    const direction = oldInt
      ? `moves container ${name} from exclusive CPUs to the shared pool`
      : `moves container ${name} from the shared pool to exclusive CPUs`;
    findings.push({
      severity: "error",
      code: "exclusive-cpu-pool-move",
      message: `CPU request change ${formatCpu(oldRequest)} to ${formatCpu(newRequest)} ${direction}. An integer CPU request can only resize to another integer CPU request (2 to 3, 2 to 2500m, and 800m to 2 fail as Infeasible; 800m to 1500m is allowed).`,
      line,
    });
  }
}

function checkResize(
  current: PodCalc,
  target: PodCalc,
  options: ResizeOptions,
  findings: Finding[],
) {
  const pairs = findCommonContainers(current, target);
  const targetSpecLine = target.model.specLine;

  const added: string[] = [];
  const removed: string[] = [];
  const compareSet = (curList: CalcContainer[], tgtList: CalcContainer[], label: string) => {
    const curNames = new Set(curList.map((c) => c.name));
    const tgtNames = new Set(tgtList.map((c) => c.name));
    for (const name of tgtNames) if (!curNames.has(name)) added.push(`${label}/${name}`);
    for (const name of curNames) if (!tgtNames.has(name)) removed.push(`${label}/${name}`);
  };
  compareSet(current.regular, target.regular, "container");
  compareSet(current.inits, target.inits, "initContainer");
  if (added.length > 0 || removed.length > 0) {
    findings.push({
      severity: "error",
      code: "container-set-changed",
      message: `In-place resize cannot add or remove containers (added: ${added.join(", ") || "none"}; removed: ${removed.join(", ") || "none"}). Only CPU and memory values of existing containers can change through the resize subresource.`,
      line: targetSpecLine,
    });
  }

  addRemovalFindings(current, target, findings);

  if (hugepagesChanged(current, target)) {
    findings.push({
      severity: "error",
      code: "resize-unsupported-resource",
      message:
        "Only CPU and memory can be resized in place; changes to hugepages-* requests or limits require re-creating the Pod.",
      line: target.model.podResources?.line ?? targetSpecLine,
    });
  }

  if (current.qos !== target.qos) {
    findings.push({
      severity: "error",
      code: "qos-class-change",
      message: `QoS class would change from ${current.qos} to ${target.qos}. A Pod's QoS class is fixed at creation, and admission rejects a resize that changes it (Guaranteed requests must stay equal to limits; Burstable must not become equal on both CPU and memory; BestEffort cannot add requests or limits).`,
      line: target.model.podResources?.line ?? targetSpecLine,
    });
  }

  const diffs = collectDiffs(current, target);
  const cpuChanged = diffs.some((d) => d.resource === "cpu");

  if (options.swapBehavior === "LimitedSwap") {
    if (current.swapEligible !== target.swapEligible) {
      findings.push({
        severity: "error",
        code: "swap-eligibility-change",
        message: `On LimitedSwap nodes, this resize changes Pod swap eligibility from ${current.swapEligible ? "eligible" : "ineligible"} to ${target.swapEligible ? "eligible" : "ineligible"}. A swap-eligible Pod's cgroup swap limit is configured at Pod creation, so kubelet rejects the resize as Infeasible with PodResizePending (even when a container sets RestartContainer for memory).`,
        line: target.model.podResources?.line ?? targetSpecLine,
      });
    } else if (
      current.swapEligible &&
      target.swapEligible &&
      !eq(current.swapMemoryRequest, target.swapMemoryRequest)
    ) {
      findings.push({
        severity: "error",
        code: "swap-memory-request-change",
        message: `Effective Pod memory request changes from ${formatBytes(current.swapMemoryRequest)} to ${formatBytes(target.swapMemoryRequest)} for a swap-eligible Pod on a LimitedSwap node. Kubelet rejects this resize as Infeasible because the cgroup swap limit is not resized in place, even with RestartContainer memory policy.`,
        line: target.model.podResources?.line ?? targetSpecLine,
      });
    }
    if (!current.podLevelSet && target.podLevelSet && current.swapEligible) {
      findings.push({
        severity: "error",
        code: "swap-add-pod-level-resources",
        message:
          "Adding pod-level spec.resources to a running swap-eligible container-only Pod on a LimitedSwap node is rejected as Infeasible with PodResizePending.",
        line: target.model.podResources?.line ?? targetSpecLine,
      });
    }
  }

  const staticPolicy = options.cpuManagerPolicy === "static";
  if (staticPolicy && cpuChanged) {
    const podExclusive =
      current.podLevelSet &&
      current.qos === "Guaranteed" &&
      isIntegerCpu(current.effective.get("cpu")?.request ?? 0);
    const anyContainerExclusive = current.all.some((c) => isIntegerCpu(c.req.get("cpu") ?? 0));
    const exclusiveManaged =
      current.qos === "Guaranteed" && (podExclusive || anyContainerExclusive);
    if (!options.exclusiveCpusGate) {
      if (exclusiveManaged) {
        findings.push({
          severity: "error",
          code: "exclusive-cpus-gate-disabled",
          message:
            "Resize is infeasible for Guaranteed Pods: the static CPU manager policy manages this Pod's integer CPUs, and the InPlacePodVerticalScalingExclusiveCPUs feature gate is disabled on the node. Enable the gate or recreate the Pod.",
          line: target.model.podResources?.line ?? targetSpecLine,
        });
      }
    } else {
      const usesPodLevel = current.podLevelSet || target.podLevelSet;
      if (usesPodLevel && current.qos === "Guaranteed") {
        const oldPodCpu = current.effective.get("cpu")?.request ?? 0;
        const newPodCpu = target.effective.get("cpu")?.request ?? 0;
        if (!eq(oldPodCpu, newPodCpu)) {
          if (isIntegerCpu(oldPodCpu) || isIntegerCpu(newPodCpu)) {
            if (options.podLevelResourceManagersGate) {
              findings.push({
                severity: "error",
                code: "exclusive-cpu-pod-level-integer",
                message: `Pod-level CPU request changes from ${formatCpu(oldPodCpu)} to ${formatCpu(newPodCpu)} on a Guaranteed Pod that uses exclusive CPUs. With PodLevelResourceManagers enabled, kubelet rejects any pod-level resize where the previous or new CPU request is an integer CPU count as Infeasible (2 to 3, 800m to 2, and 2 to 1500m all fail; 200m to 300m is allowed).`,
                line: target.model.podResources?.line ?? targetSpecLine,
              });
            } else {
              findings.push({
                severity: "error",
                code: "exclusive-cpus-pod-level-gate",
                message:
                  "Pod-level CPU resize on a Guaranteed Pod that uses exclusive CPUs needs both InPlacePodVerticalScalingExclusiveCPUs and PodLevelResourceManagers enabled on the node; without PodLevelResourceManagers, kubelet marks the resize Infeasible.",
                line: target.model.podResources?.line ?? targetSpecLine,
              });
            }
          }
        }
        for (const pair of pairs) {
          const oldReq = pair.cur.req.get("cpu") ?? 0;
          const newReq = pair.tgt.req.get("cpu") ?? 0;
          if (eq(oldReq, newReq)) continue;
          const line = pair.tgtModel.resources?.line ?? pair.tgtModel.line;
          if (pair.curModel.role === "init" && isIntegerCpu(oldReq)) {
            findings.push({
              severity: "error",
              code: "exclusive-cpu-init",
              message: `Resizing non-restartable init container ${pair.name} that uses exclusive CPUs (current CPU request ${formatCpu(oldReq)}) is Infeasible. Recreate the Pod or remove its integer CPU request.`,
              line,
            });
            continue;
          }
          if (options.podLevelResourceManagersGate) {
            if (isIntegerCpu(oldReq) || isIntegerCpu(newReq)) {
              findings.push({
                severity: "error",
                code: "exclusive-cpu-container-integer",
                message: `Container ${pair.name} CPU request changes from ${formatCpu(oldReq)} to ${formatCpu(newReq)} on a Guaranteed Pod with pod-level resources. With PodLevelResourceManagers enabled, kubelet rejects any change where the previous or new request is an integer CPU count as Infeasible.`,
                line,
              });
            }
          } else {
            checkContainerExclusiveRules(pair.name, oldReq, newReq, options, findings, line);
          }
        }
      } else if (current.qos === "Guaranteed") {
        for (const pair of pairs) {
          const oldReq = pair.cur.req.get("cpu") ?? 0;
          const newReq = pair.tgt.req.get("cpu") ?? 0;
          if (eq(oldReq, newReq)) continue;
          const line = pair.tgtModel.resources?.line ?? pair.tgtModel.line;
          if (pair.curModel.role === "init" && isIntegerCpu(oldReq)) {
            findings.push({
              severity: "error",
              code: "exclusive-cpu-init",
              message: `Resizing non-restartable init container ${pair.name} that uses exclusive CPUs (current CPU request ${formatCpu(oldReq)}) is Infeasible. Recreate the Pod or remove its integer CPU request.`,
              line,
            });
            continue;
          }
          checkContainerExclusiveRules(pair.name, oldReq, newReq, options, findings, line);
        }
      }
    }
  }

  for (const pair of pairs) {
    const line = pair.tgtModel.resources?.line ?? pair.tgtModel.line;
    for (const resource of ["cpu", "memory"] as const) {
      const policy = pair.curModel.resizePolicy[resource];
      const curReq = pair.cur.req.get(resource) ?? 0;
      const tgtReq = pair.tgt.req.get(resource) ?? 0;
      const curLim = effectiveContainerLimit(current, pair.cur, resource);
      const tgtLim = effectiveContainerLimit(target, pair.tgt, resource);
      const limitsDiffer =
        (curLim === null) !== (tgtLim === null) ||
        (curLim !== null && tgtLim !== null && !eq(curLim, tgtLim));
      const reqDiffer = !eq(curReq, tgtReq);
      if (policy === "RestartContainer" && (reqDiffer || limitsDiffer)) {
        const ownLimitMissing = pair.curModel.resources?.limits[resource] === undefined;
        if (ownLimitMissing && current.podLevelSet) {
          findings.push({
            severity: "warn",
            code: "container-inherited-limit-restart",
            message: `Container ${pair.name} has no explicit ${resource} limit, so the pod-level ${resource} change updates its effective limit and its resizePolicy RestartContainer restarts the container.`,
            line,
          });
        } else {
          findings.push({
            severity: "info",
            code: "container-resize-restart",
            message: `Container ${pair.name} uses resizePolicy RestartContainer for ${resource}; this resize changes its effective ${resource}, so kubelet restarts the container.`,
            line,
          });
        }
      }
      if (
        resource === "memory" &&
        policy !== "RestartContainer" &&
        curLim !== null &&
        tgtLim !== null &&
        tgtLim < curLim - EPS
      ) {
        findings.push({
          severity: "warn",
          code: "memory-decrease-best-effort",
          message: `Memory limit for container ${pair.name} decreases from ${formatBytes(curLim)} to ${formatBytes(tgtLim)} with resizePolicy NotRequired; kubelet makes a best-effort check and leaves PodResizeInProgress until memory usage drops below the new limit.`,
          line,
        });
      }
    }
  }

  return diffs;
}

function buildPatch(diffs: ResourceDiff[], target: PodCalc): Record<string, unknown> {
  const spec: Record<string, unknown> = {};
  const podRequests: Record<string, string> = {};
  const podLimits: Record<string, string> = {};
  for (const diff of diffs) {
    if (diff.group !== "pod") continue;
    if (diff.kind === "requests") podRequests[diff.resource] = diff.raw;
    else podLimits[diff.resource] = diff.raw;
  }
  if (Object.keys(podRequests).length > 0 || Object.keys(podLimits).length > 0) {
    const resources: Record<string, unknown> = {};
    if (Object.keys(podRequests).length > 0) resources.requests = podRequests;
    if (Object.keys(podLimits).length > 0) resources.limits = podLimits;
    spec.resources = resources;
  }
  const buildEntries = (
    group: "regular" | "init",
    containers: ContainerModel[],
  ): { name: string; resources: Record<string, unknown> }[] => {
    const entries: { name: string; resources: Record<string, unknown> }[] = [];
    for (const container of containers) {
      const requests: Record<string, string> = {};
      const limits: Record<string, string> = {};
      for (const diff of diffs) {
        if (diff.group !== group || diff.containerName !== container.name) continue;
        if (diff.kind === "requests") requests[diff.resource] = diff.raw;
        else limits[diff.resource] = diff.raw;
      }
      if (Object.keys(requests).length === 0 && Object.keys(limits).length === 0) continue;
      const resources: Record<string, unknown> = {};
      if (Object.keys(requests).length > 0) resources.requests = requests;
      if (Object.keys(limits).length > 0) resources.limits = limits;
      entries.push({ name: container.name, resources });
    }
    return entries;
  };
  const regularEntries = buildEntries("regular", target.model.regularContainers);
  const initEntries = buildEntries("init", target.model.initContainers);
  if (regularEntries.length > 0) spec.containers = regularEntries;
  if (initEntries.length > 0) spec.initContainers = initEntries;
  return Object.keys(spec).length > 0 ? { spec } : {};
}

/* --------------------------------- Outputs --------------------------------- */

function buildScript(
  current: PodCalc,
  target: PodCalc | null,
  targetProvided: boolean,
  options: ResizeOptions,
  findings: Finding[],
  patch: Record<string, unknown>,
): string {
  const errors = findings.filter((f) => f.severity === "error");
  const warnings = findings.filter((f) => f.severity === "warn");
  const header = `#!/usr/bin/env bash\n# Kubernetes v1.38 in-place resize: ${current.model.kind} ${current.model.namespace}/${current.model.name}\n`;
  if (errors.length > 0) {
    const lines = [
      header,
      `# BLOCKED: ${errors.length} error${errors.length === 1 ? "" : "s"} must be fixed before applying this resize.\n`,
      "set -euo pipefail\n",
      'echo "Resize blocked by the Kubernetes pod resize linter:" >&2\n',
      ...errors.slice(0, 8).map((f) => `echo ${shellQuote(`  [${f.code}] ${f.message}`)} >&2\n`),
    ];
    if (errors.length > 8) {
      lines.push(
        `echo ${shellQuote(`  +${errors.length - 8} more errors in the lint report`)} >&2\n`,
      );
    }
    lines.push("exit 1\n");
    return lines.join("");
  }
  if (!targetProvided || !target) {
    return `${header}# Lint only: paste a target manifest to generate the resize patch.\necho ${shellQuote("No target manifest provided: paste the updated manifest to generate the resize patch.")} >&2\nexit 1\n`;
  }
  if (Object.keys(patch).length === 0) {
    return `${header}# No CPU or memory changes found between the current and target manifests.\necho "No resource changes to patch." >&2\nexit 0\n`;
  }
  const podNameLine = current.model.isPod
    ? `POD_NAME="\${POD_NAME:-${current.model.name}}"`
    : `POD_NAME="\${POD_NAME:?set POD_NAME to a running pod created by ${current.model.kind}/${current.model.name}}"`;
  const patchInline = JSON.stringify(patch);
  const commentLines = warnings
    .slice(0, 6)
    .map((f) => `# WARN [${f.code}] ${f.message}\n`)
    .join("");
  const rolloutNote = current.model.isPod
    ? ""
    : `# ${current.model.kind} note: patching one Pod is temporary. Update spec.template in the workload too, or the controller reverts the resize on the next rollout.\n`;
  return `${header}# Assumptions: swapBehavior=${options.swapBehavior}, cpuManagerPolicy=${options.cpuManagerPolicy}, InPlacePodVerticalScalingExclusiveCPUs=${options.exclusiveCpusGate ? "on" : "off"}, PodLevelResourceManagers=${options.podLevelResourceManagersGate ? "on" : "off"}\n# Requires kubectl v1.32 or newer for the --subresource resize flag.\nset -euo pipefail\n${commentLines}NAMESPACE="\${NAMESPACE:-${current.model.namespace}}"\n${podNameLine}\nPATCH=${shellQuote(patchInline)}\n${rolloutNote}# Preflight: the Pod QoS class (${current.qos}) must stay the same; admission rejects a QoS change.\nkubectl patch pod "$POD_NAME" -n "$NAMESPACE" --subresource resize --patch "$PATCH"\n# Check the resize status: Infeasible means kubelet will not retry; Deferred retries when node capacity frees up.\nkubectl get pod "$POD_NAME" -n "$NAMESPACE" -o jsonpath='{range .status.conditions[?(@.type=="PodResizePending")]}{.type}={.status} reason={.reason} message={.message}{"\\n"}{end}'\nkubectl get pod "$POD_NAME" -n "$NAMESPACE" -o jsonpath='{range .status.conditions[?(@.type=="PodResizeInProgress")]}{.type}={.status} reason={.reason} message={.message}{"\\n"}{end}'\n`;
}

function summaryOf(calc: PodCalc): PodSummary {
  return {
    kind: calc.model.kind,
    name: calc.model.name,
    namespace: calc.model.namespace,
    isPod: calc.model.isPod,
    qos: calc.qos,
    podLevelResources: calc.podLevelSet,
    swapEligible: calc.swapEligible,
    containers: calc.model.containerCount,
  };
}

function sortFindings(findings: Finding[]): Finding[] {
  const order: Record<FindingSeverity, number> = { error: 0, warn: 1, info: 2 };
  return findings
    .map((finding, index) => ({ finding, index }))
    .sort((a, b) => order[a.finding.severity] - order[b.finding.severity] || a.index - b.index)
    .map((entry) => entry.finding);
}

function buildReport(
  current: PodCalc,
  target: PodCalc | null,
  targetProvided: boolean,
  options: ResizeOptions,
  findings: Finding[],
): string {
  const lines: string[] = [];
  lines.push("Kubernetes v1.38 pod-level resources and in-place resize lint");
  lines.push(
    `Current manifest: ${current.model.kind} ${current.model.namespace}/${current.model.name}${current.model.isPod ? " (Pod)" : " (pod template)"}`,
  );
  lines.push(
    target
      ? `Target manifest: ${target.model.kind} ${target.model.namespace}/${target.model.name}${target.model.isPod ? " (Pod)" : " (pod template)"}`
      : "Target manifest: not provided (lint only)",
  );
  lines.push(
    `Node assumptions: swapBehavior=${options.swapBehavior}, cpuManagerPolicy=${options.cpuManagerPolicy}, InPlacePodVerticalScalingExclusiveCPUs=${options.exclusiveCpusGate ? "on" : "off"}, PodLevelResourceManagers=${options.podLevelResourceManagersGate ? "on" : "off"}, full-pcpus-only=${options.fullPcpusOnly ? `on (${options.cpusPerPhysicalCore} CPUs per physical core)` : "off"}`,
  );
  lines.push("");
  lines.push("Effective pod resources (after pod-level defaulting)");
  lines.push("Resource             Current (req/limit)      Target (req/limit)");
  for (const key of current.keys) {
    const cur = current.effective.get(key) as EffectiveResult;
    const curText = `${formatQty(key, cur.request)} / ${formatLimit(key, cur.limit)}`;
    const tgtText = target
      ? (() => {
          const tgt = target.effective.get(key) as EffectiveResult;
          return `${formatQty(key, tgt.request)} / ${formatLimit(key, tgt.limit)}`;
        })()
      : "-";
    lines.push(`${key.padEnd(20)} ${curText.padEnd(24)} ${tgtText}`);
  }
  lines.push(`QoS class: ${current.qos}${target ? ` -> ${target.qos}` : ""}`);
  lines.push(
    `Swap eligibility on LimitedSwap nodes: ${current.swapEligible ? "yes" : "no"}${target ? ` -> ${target.swapEligible ? "yes" : "no"}` : ""}`,
  );
  lines.push("");
  lines.push("Effective container aggregate requests");
  lines.push("Resource             Current                  Target");
  for (const key of current.keys) {
    const curAgg = current.aggregate.get(key) as AggregateResult;
    const curText = formatQty(key, curAgg.request);
    const tgtText = target
      ? formatQty(key, (target.aggregate.get(key) as AggregateResult).request)
      : "-";
    lines.push(`${key.padEnd(20)} ${curText.padEnd(24)} ${tgtText}`);
  }
  lines.push("");
  const errors = findings.filter((f) => f.severity === "error").length;
  const warnings = findings.filter((f) => f.severity === "warn").length;
  const infos = findings.filter((f) => f.severity === "info").length;
  lines.push(
    `Findings: ${errors} error${errors === 1 ? "" : "s"}, ${warnings} warning${warnings === 1 ? "" : "s"}, ${infos} info`,
  );
  if (findings.length === 0) {
    lines.push("No findings.");
  } else {
    for (const finding of sortFindings(findings)) {
      const tag =
        finding.severity === "error" ? "ERROR" : finding.severity === "warn" ? "WARN" : "INFO";
      const where = finding.line ? ` (line ${finding.line})` : "";
      lines.push(`[${tag}] ${finding.code}${where}: ${finding.message}`);
    }
  }
  lines.push("");
  if (errors > 0) {
    lines.push(
      `Verdict: BLOCKED - fix ${errors} error${errors === 1 ? "" : "s"} before you run the resize command.`,
    );
  } else if (!targetProvided) {
    lines.push(
      "Verdict: LINT OK - no blocking findings. Add a target manifest to get resize checks, Patch JSON, and kubectl commands.",
    );
  } else {
    lines.push(
      "Verdict: READY - the resize plan has no blocking findings. Review warnings before applying the patch.",
    );
  }
  return lines.join("\n");
}

function resolveOptions(input?: Partial<ResizeOptions>): ResizeOptions {
  const merged = { ...DEFAULT_OPTIONS, ...input };
  const swapBehavior: SwapBehavior =
    merged.swapBehavior === "LimitedSwap" ? "LimitedSwap" : "NoSwap";
  const cpuManagerPolicy: CpuManagerPolicy =
    merged.cpuManagerPolicy === "static" ? "static" : "none";
  let cores = Number(merged.cpusPerPhysicalCore);
  if (!Number.isFinite(cores) || !Number.isInteger(cores) || cores < 1) cores = 2;
  if (cores > 256) cores = 256;
  return {
    swapBehavior,
    cpuManagerPolicy,
    exclusiveCpusGate: Boolean(merged.exclusiveCpusGate),
    podLevelResourceManagersGate: Boolean(merged.podLevelResourceManagersGate),
    fullPcpusOnly: Boolean(merged.fullPcpusOnly),
    cpusPerPhysicalCore: cores,
  };
}

export function lintPodResize(request: LintRequest): LintResult {
  const options = resolveOptions(request.options);
  const manifestText = typeof request.manifest === "string" ? request.manifest : "";
  if (manifestText.trim() === "") {
    return {
      ok: false,
      field: "manifest",
      error:
        "Paste a Kubernetes Pod, Deployment, StatefulSet, DaemonSet, ReplicaSet, Job, or CronJob manifest.",
    };
  }
  let currentModel: PodModel;
  let targetModel: PodModel | null = null;
  try {
    currentModel = parseManifest(manifestText, "manifest");
    const targetText = typeof request.targetManifest === "string" ? request.targetManifest : "";
    if (targetText.trim() !== "") {
      targetModel = parseManifest(targetText, "targetManifest");
      if (targetModel.kind !== currentModel.kind) {
        return {
          ok: false,
          field: "targetManifest",
          error: `Target manifest kind ${targetModel.kind} does not match current manifest kind ${currentModel.kind}.`,
        };
      }
      if (targetModel.name !== currentModel.name) {
        return {
          ok: false,
          field: "targetManifest",
          error: `Target manifest name "${targetModel.name}" does not match current manifest name "${currentModel.name}".`,
        };
      }
      if (targetModel.namespace !== currentModel.namespace) {
        return {
          ok: false,
          field: "targetManifest",
          error: `Target manifest namespace "${targetModel.namespace}" does not match current manifest namespace "${currentModel.namespace}".`,
        };
      }
    }
  } catch (error) {
    if (error instanceof ManifestError) {
      return {
        ok: false,
        error: error.message,
        field: error.field,
        line: error.line,
        column: error.column,
      };
    }
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Could not parse the manifest.",
    };
  }

  const findings: Finding[] = [];
  const current = computePodCalc(currentModel, "", findings);
  validatePodIntrinsic(current, options, "", findings);

  let target: PodCalc | null = null;
  if (targetModel) {
    target = computePodCalc(targetModel, "Target manifest: ", findings);
    validatePodIntrinsic(target, options, "Target manifest: ", findings);
  }

  const targetProvided = target !== null;
  let diffs: ResourceDiff[] = [];
  let patch: Record<string, unknown> = {};
  if (target) {
    diffs = checkResize(current, target, options, findings);
    patch = buildPatch(diffs, target);
  } else {
    const podExclusive =
      current.podLevelSet &&
      current.qos === "Guaranteed" &&
      isIntegerCpu(current.effective.get("cpu")?.request ?? 0);
    const anyContainerExclusive = current.all.some((c) => isIntegerCpu(c.req.get("cpu") ?? 0));
    if (options.cpuManagerPolicy === "static" && current.qos === "Guaranteed") {
      if (podExclusive || anyContainerExclusive) {
        if (!options.exclusiveCpusGate) {
          findings.push({
            severity: "info",
            code: "exclusive-cpus-gate-info",
            message:
              "Guaranteed Pod with integer CPU requests uses exclusive CPUs under the static CPU manager policy; a CPU resize is Infeasible unless InPlacePodVerticalScalingExclusiveCPUs is enabled on the node.",
            line: current.model.podResources?.line ?? current.model.specLine,
          });
        } else if (podExclusive && !options.podLevelResourceManagersGate) {
          findings.push({
            severity: "info",
            code: "exclusive-cpus-pod-level-info",
            message:
              "Guaranteed Pod with integer pod-level CPU request uses exclusive CPUs; pod-level CPU resizes need PodLevelResourceManagers enabled on the node.",
            line: current.model.podResources?.line ?? current.model.specLine,
          });
        }
      }
    }
  }

  const patchJsonText = JSON.stringify(patch, null, 2);
  const scriptText = buildScript(current, target, targetProvided, options, findings, patch);
  const reportText = buildReport(current, target, targetProvided, options, findings);
  const errors = findings.filter((f) => f.severity === "error").length;
  const warnings = findings.filter((f) => f.severity === "warn").length;
  const infos = findings.filter((f) => f.severity === "info").length;

  return {
    ok: true,
    manifest: summaryOf(current),
    target: target ? summaryOf(target) : null,
    targetProvided,
    findings: sortFindings(findings),
    reportText,
    scriptText,
    patchJsonText,
    patch,
    stats: {
      errors,
      warnings,
      infos,
      blocked: errors > 0,
      targetProvided,
      changesDetected: diffs.length > 0,
      qos: current.qos,
      targetQos: target ? target.qos : null,
      swapEligible: current.swapEligible,
      targetSwapEligible: target ? target.swapEligible : null,
      podLevelResources: current.podLevelSet,
      targetPodLevelResources: target ? target.podLevelSet : null,
      containers: current.model.containerCount,
      swapBehavior: options.swapBehavior,
      cpuManagerPolicy: options.cpuManagerPolicy,
    },
  };
}
