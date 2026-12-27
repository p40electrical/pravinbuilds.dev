export type FindingSeverity = "error" | "warn" | "info" | "ok";
export type FileKind = "package" | "tsconfig" | "runtime" | "workflow" | "env" | "source" | "other";

export interface Finding {
  severity: FindingSeverity;
  code: string;
  message: string;
  file?: string;
  line?: number;
}

export interface BundleFileInfo {
  path: string;
  kind: FileKind;
  lines: number;
  bytes: number;
}

export interface AuditStats {
  files: number;
  sourceFiles: number;
  errors: number;
  warnings: number;
  infos: number;
  passed: number;
  findings: number;
  blocked: boolean;
  verdict: "blocked" | "ready" | "no-s3-usage";
  nodeDeclarations: number;
  s3Clients: number;
  commandCalls: number;
  commandObjects: number;
  middlewareHits: number;
  customEndpoint: boolean;
  checksumGuard: boolean;
  diffFiles: number;
  diffAdded: number;
  diffRemoved: number;
  s3Detected: boolean;
}

export interface AuditSuccess {
  ok: true;
  findings: Finding[];
  files: BundleFileInfo[];
  reportText: string;
  diffText: string;
  checklistText: string;
  stats: AuditStats;
}

export interface AuditFailure {
  ok: false;
  error: string;
  file?: string;
  line?: number;
  column?: number;
}

export type AuditResult = AuditSuccess | AuditFailure;

export interface AuditRequest {
  repoBundle: string;
  nodeVersion?: string;
}

export const MIN_NODE_MAJOR = 22;
export const MIN_NODE_MINOR = 19;
export const MIN_NODE_PATCH = 0;
export const MIN_NODE_LABEL = "22.19.0";
export const MAX_BUNDLE_CHARS = 120_000;
export const MAX_FILES = 200;
export const MAX_FINDINGS = 240;

const MIN_NODE: Version = [MIN_NODE_MAJOR, MIN_NODE_MINOR, MIN_NODE_PATCH];
const ZERO_VERSION: Version = [0, 0, 0];

type Version = [number, number, number];

export const SAMPLE_NODE_VERSION = "";

export const SAMPLE_BUNDLE = `=== package.json ===
{
  "name": "media-gateway",
  "version": "2.4.0",
  "type": "commonjs",
  "engines": {
    "node": ">=20.11.0"
  },
  "scripts": {
    "build": "tsc -p tsconfig.json",
    "start": "node dist/server.js"
  },
  "dependencies": {
    "@aws-sdk/client-s3": "^3.700.0",
    "@aws-sdk/lib-storage": "^3.700.0",
    "@aws-sdk/s3-request-presigner": "^3.700.0",
    "fastify": "^5.2.0"
  },
  "devDependencies": {
    "typescript": "^5.9.3"
  }
}
=== tsconfig.json ===
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "commonjs",
    "moduleResolution": "node",
    "outDir": "dist",
    "strict": true
  }
}
=== .nvmrc ===
20.18.0
=== .github/workflows/ci.yml ===
name: ci
on: [push]
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - run: npm test
=== .env.example ===
S3_ENDPOINT=https://minio.internal:9000
S3_REGION=us-east-1
S3_BUCKET=uploads
=== src/s3.ts ===
import { createReadStream } from "node:fs";
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { Upload } from "@aws-sdk/lib-storage";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

export const s3 = new S3Client({
  endpoint: process.env.S3_ENDPOINT,
  forcePathStyle: true,
  region: process.env.S3_REGION ?? "us-east-1",
});

s3.middlewareStack.add(
  (next) => (args) => next(args),
  { step: "build", name: "addRequestTag" },
);

export async function readObject(key: string) {
  const result = await s3.send(new GetObjectCommand({ Bucket: "uploads", Key: key }));
  return result.Body?.transformToString();
}

export async function uploadObject(key: string, filePath: string) {
  return s3.send(
    new PutObjectCommand({
      Bucket: "uploads",
      Key: key,
      Body: createReadStream(filePath),
    }),
  );
}

export async function archiveFolder(prefix: string, filePath: string) {
  const upload = new Upload({
    client: s3,
    params: { Bucket: "uploads", Key: prefix, Body: createReadStream(filePath) },
  });
  return upload.done();
}

export async function downloadUrl(key: string) {
  return getSignedUrl(s3, new GetObjectCommand({ Bucket: "uploads", Key: key }), {
    expiresIn: 900,
  });
}
`;

/* ------------------------------- Versions ---------------------------------- */

function cmpVersion(a: Version, b: Version): number {
  for (let i = 0; i < 3; i++) {
    const left = a[i] ?? 0;
    const right = b[i] ?? 0;
    if (left !== right) return left - right;
  }
  return 0;
}

function formatVersion(v: Version): string {
  return `${v[0]}.${v[1]}.${v[2]}`;
}

function branchMin(rawBranch: string): Version | "unknown" {
  const branch = rawBranch.trim();
  if (!branch) return "unknown";
  const hyphen = branch.split(/\s+-\s+/);
  if (hyphen.length === 2) {
    const left = parsePartialVersion(hyphen[0] ?? "");
    return left ? left.version : "unknown";
  }
  const compact = branch.replace(/(>=|<=|>|<|=|\^|~)\s+/g, "$1");
  const tokens = compact.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return "unknown";
  let min: Version | null = null;
  for (const rawToken of tokens) {
    const token = rawToken.replace(/^v/i, "");
    if (token === "*" || token === "x" || token === "X") return ZERO_VERSION;
    const match = /^(>=|<=|>|<|=|\^|~)?(\d+)(?:\.(\d+|x|X|\*))?(?:\.(\d+|x|X|\*))?$/.exec(token);
    if (!match) return "unknown";
    const op = match[1] ?? "";
    const major = Number(match[2]);
    const minorRaw = match[3];
    const patchRaw = match[4];
    const minor =
      minorRaw !== undefined && minorRaw !== "x" && minorRaw !== "X" && minorRaw !== "*"
        ? Number(minorRaw)
        : null;
    const patch =
      patchRaw !== undefined && patchRaw !== "x" && patchRaw !== "X" && patchRaw !== "*"
        ? Number(patchRaw)
        : null;
    if (!Number.isFinite(major)) return "unknown";
    if (minor !== null && !Number.isFinite(minor)) return "unknown";
    if (patch !== null && !Number.isFinite(patch)) return "unknown";
    let lower: Version | null = null;
    if (op === ">") {
      if (minor === null) lower = [major + 1, 0, 0];
      else if (patch === null) lower = [major, minor + 1, 0];
      else lower = [major, minor, patch + 1];
    } else if (op === "<" || op === "<=") {
      lower = null;
    } else {
      lower = [major, minor ?? 0, patch ?? 0];
    }
    if (lower && (min === null || cmpVersion(lower, min) > 0)) min = lower;
  }
  return min ?? ZERO_VERSION;
}

function parsePartialVersion(raw: string): { version: Version; parts: number } | null {
  const cleaned = raw.trim().replace(/^v/i, "");
  const match = /^(\d+)(?:\.(\d+|x|X|\*))?(?:\.(\d+|x|X|\*))?$/.exec(cleaned);
  if (!match) return null;
  const major = Number(match[1]);
  const minor = match[2] && !/[xX*]/.test(match[2]) ? Number(match[2]) : 0;
  const patch = match[3] && !/[xX*]/.test(match[3]) ? Number(match[3]) : 0;
  if (!Number.isFinite(major) || !Number.isFinite(minor) || !Number.isFinite(patch)) return null;
  return { version: [major, minor, patch], parts: match[3] ? 3 : match[2] ? 2 : 1 };
}

export interface RangeEvaluation {
  status: "ok" | "below" | "unknown";
  min: Version | null;
}

/**
 * Lowest Node.js version that a semver range can resolve to, compared with
 * the @platformatic/fast-s3 floor of Node 22.19.0.
 */
export function evaluateNodeRange(rawInput: string): RangeEvaluation {
  const raw = rawInput
    .trim()
    .replace(/^["']|["']$/g, "")
    .trim();
  if (!raw) return { status: "unknown", min: null };
  const branches = raw.split("||");
  let min: Version | null = null;
  let unknown = false;
  for (const branch of branches) {
    const result = branchMin(branch);
    if (result === "unknown") {
      unknown = true;
      continue;
    }
    if (min === null || cmpVersion(result, min) < 0) min = result;
  }
  if (unknown) return { status: "unknown", min: null };
  const resolved = min ?? ZERO_VERSION;
  return {
    status: cmpVersion(resolved, MIN_NODE) >= 0 ? "ok" : "below",
    min: resolved,
  };
}

export interface PinEvaluation extends RangeEvaluation {
  floating?: boolean;
}

/**
 * Evaluates a pinned runtime declaration (.nvmrc, Dockerfile tag, CI
 * node-version). A bare major such as "22" resolves to the latest 22.x today,
 * so it is reported as floating instead of failing outright.
 */
export function evaluateNodePin(rawInput: string): PinEvaluation {
  const raw = rawInput
    .trim()
    .replace(/^["']|["']$/g, "")
    .trim();
  if (!raw) return { status: "unknown", min: null };
  const majorOnly = /^v?(\d+)(?:\.(?:x|X|\*))?$/.exec(raw);
  if (majorOnly) {
    const major = Number(majorOnly[1]);
    if (!Number.isFinite(major)) return { status: "unknown", min: null };
    if (major > MIN_NODE_MAJOR) return { status: "ok", min: [major, 0, 0] };
    if (major === MIN_NODE_MAJOR) {
      return { status: "below", min: [major, 0, 0], floating: true };
    }
    return { status: "below", min: [major, 0, 0] };
  }
  const cleaned = raw.replace(/^v/i, "").replace(/[-+][A-Za-z0-9._-]*$/, "");
  if (/[A-Za-z]/.test(cleaned)) return { status: "unknown", min: null };
  return evaluateNodeRange(cleaned);
}

/* ------------------------------- Source masking ----------------------------- */

/**
 * Replaces string literal contents and comments with spaces while preserving
 * offsets and newlines, so regex scans never match inside strings or comments.
 */
export function maskNonCode(source: string): string {
  const out: string[] = new Array(source.length);
  let i = 0;
  let state: "code" | "single" | "double" | "template" | "line" | "block" = "code";
  while (i < source.length) {
    const ch = source[i] ?? "";
    const next = source[i + 1] ?? "";
    if (state === "code") {
      if (ch === "/" && next === "/") {
        out[i] = " ";
        out[i + 1] = " ";
        i += 2;
        state = "line";
        continue;
      }
      if (ch === "/" && next === "*") {
        out[i] = " ";
        out[i + 1] = " ";
        i += 2;
        state = "block";
        continue;
      }
      if (ch === "'" || ch === '"' || ch === "`") {
        state = ch === "'" ? "single" : ch === '"' ? "double" : "template";
        out[i] = " ";
        i++;
        continue;
      }
      out[i] = ch;
      i++;
      continue;
    }
    if (state === "line") {
      out[i] = ch === "\n" ? "\n" : " ";
      if (ch === "\n") state = "code";
      i++;
      continue;
    }
    if (state === "block") {
      if (ch === "*" && next === "/") {
        out[i] = " ";
        out[i + 1] = " ";
        i += 2;
        state = "code";
        continue;
      }
      out[i] = ch === "\n" ? "\n" : " ";
      i++;
      continue;
    }
    if (ch === "\\" && i + 1 < source.length) {
      out[i] = " ";
      out[i + 1] = next === "\n" ? "\n" : " ";
      i += 2;
      continue;
    }
    const quote = state === "single" ? "'" : state === "double" ? '"' : "`";
    if (ch === quote) {
      out[i] = " ";
      i++;
      state = "code";
      continue;
    }
    out[i] = ch === "\n" ? "\n" : " ";
    i++;
  }
  return out.join("");
}

function findMatching(masked: string, openIndex: number): number {
  const open = masked[openIndex];
  const close = open === "(" ? ")" : open === "{" ? "}" : open === "[" ? "]" : "";
  if (!close) return -1;
  let depth = 0;
  for (let i = openIndex; i < masked.length; i++) {
    const ch = masked[i];
    if (ch === open) depth++;
    else if (ch === close) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function buildLineLocator(text: string): (index: number) => number {
  const starts: number[] = [0];
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) starts.push(i + 1);
  }
  return (index: number) => {
    const clamped = Math.max(0, Math.min(index, text.length));
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if ((starts[mid] ?? 0) <= clamped) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
}

function utf8Bytes(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

/* ------------------------------- Bundle parser ------------------------------ */

interface ParsedFile {
  path: string;
  content: string;
}

type BundleParse = { ok: true; files: ParsedFile[] } | AuditFailure;

const PATH_RE = /^[\p{L}\p{N}._@/+~-]+$/u;
const EXTENSIONLESS_NAMES = new Set(["Dockerfile", "Containerfile"]);

function parseHeaderLine(rawLine: string): string | null {
  const line = rawLine.trim();
  if (!line) return null;
  let candidate: string | null = null;
  let strict = false;
  let match = /^===\s*(?:file:\s*)?(.+?)\s*===$/.exec(line);
  if (match) {
    candidate = match[1] ?? null;
    strict = true;
  }
  if (candidate === null) {
    match = /^---\s*(?:file:\s*)?(.+?)\s*---$/.exec(line);
    if (match) candidate = match[1] ?? null;
  }
  if (candidate === null) {
    match = /^(?:\/\/|#|<!--|\/\*)\s*(?:file|path):\s*(.+?)\s*(?:\*\/|-->)?$/.exec(line);
    if (match) candidate = match[1] ?? null;
  }
  if (candidate === null) return null;
  const path = candidate.trim().replace(/^["']|["']$/g, "");
  if (path.length === 0 || path.length > 160) return null;
  if (!PATH_RE.test(path)) return null;
  if (path.includes("..")) return null;
  const base = path.split("/").pop() ?? path;
  if (!strict && !path.includes("/") && !path.includes(".") && !EXTENSIONLESS_NAMES.has(base)) {
    return null;
  }
  return path;
}

function parseBundle(bundle: string): BundleParse {
  const normalized = bundle.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  const files: ParsedFile[] = [];
  const usedPaths = new Set<string>();
  let currentPath: string | null = null;
  let buffer: string[] = [];
  let sawHeader = false;
  const preamble: string[] = [];

  const pushFile = (path: string, content: string) => {
    let unique = path;
    let counter = 2;
    while (usedPaths.has(unique)) {
      unique = `${path} (${counter})`;
      counter++;
    }
    usedPaths.add(unique);
    files.push({ path: unique, content });
  };

  for (const line of lines) {
    const header = parseHeaderLine(line);
    if (header) {
      if (currentPath !== null) pushFile(currentPath, buffer.join("\n"));
      currentPath = header;
      buffer = [];
      sawHeader = true;
      continue;
    }
    if (currentPath === null) {
      if (!sawHeader) preamble.push(line);
      continue;
    }
    buffer.push(line);
  }
  if (currentPath !== null) pushFile(currentPath, buffer.join("\n"));

  if (!sawHeader) {
    const single = preamble.join("\n");
    const trimmed = single.trim();
    if (!trimmed) {
      return {
        ok: false,
        error:
          "Paste a repository bundle with file headers such as === package.json ===, or click Load Example.",
      };
    }
    const looksLikePackageJson =
      trimmed.startsWith("{") &&
      /"(name|dependencies|devDependencies|engines|scripts|type)"\s*:/.test(trimmed);
    const path = looksLikePackageJson ? "package.json" : "src/snippet.ts";
    pushFile(path, single);
  }

  if (files.length === 0) {
    return { ok: false, error: "No files were found in the bundle." };
  }
  if (files.length > MAX_FILES) {
    return {
      ok: false,
      error: `Bundle has ${files.length} files; keep it under ${MAX_FILES} files.`,
    };
  }
  return { ok: true, files };
}

function classifyPath(path: string): FileKind {
  const base = path.split("/").pop() ?? path;
  if (base === "package.json") return "package";
  if (/^tsconfig.*\.json$/.test(base)) return "tsconfig";
  if (base === ".nvmrc" || base === ".node-version" || base === ".tool-versions") return "runtime";
  if (/^(Dockerfile|Containerfile|.+\.dockerfile)$/i.test(base)) return "runtime";
  if (/^\.github\/workflows\/.+\.ya?ml$/i.test(path)) return "workflow";
  if (/^\.env(\.|$)/.test(base)) return "env";
  if (/^(docker-compose|compose).*\.ya?ml$/i.test(base)) return "env";
  if (/\.(?:[cm]?[jt]sx?)$/.test(base)) return "source";
  return "other";
}

export function stripJsonComments(input: string): string {
  let out = "";
  let i = 0;
  let inString = false;
  while (i < input.length) {
    const ch = input[i] ?? "";
    const next = input[i + 1] ?? "";
    if (inString) {
      out += ch;
      if (ch === "\\" && i + 1 < input.length) {
        out += next;
        i += 2;
        continue;
      }
      if (ch === '"') inString = false;
      i++;
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      i++;
      continue;
    }
    if (ch === "/" && next === "/") {
      i += 2;
      while (i < input.length && input[i] !== "\n") {
        out += " ";
        i++;
      }
      continue;
    }
    if (ch === "/" && next === "*") {
      i += 2;
      out += "  ";
      while (i < input.length && !(input[i] === "*" && input[i + 1] === "/")) {
        out += input[i] === "\n" ? "\n" : " ";
        i++;
      }
      if (i < input.length) {
        out += "  ";
        i += 2;
      }
      continue;
    }
    out += ch;
    i++;
  }
  let cleaned = "";
  inString = false;
  for (let j = 0; j < out.length; j++) {
    const ch = out[j] ?? "";
    if (inString) {
      cleaned += ch;
      if (ch === "\\" && j + 1 < out.length) {
        cleaned += out[j + 1] ?? "";
        j++;
        continue;
      }
      if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      cleaned += ch;
      continue;
    }
    if (ch === ",") {
      let k = j + 1;
      while (k < out.length && /\s/.test(out[k] ?? "")) k++;
      const after = out[k];
      if (after === "}" || after === "]") continue;
    }
    cleaned += ch;
  }
  return cleaned;
}

/* ------------------------------- Rewrite diff ------------------------------- */

function rewriteAwsS3Imports(source: string): { text: string; changes: number } {
  const masked = maskNonCode(source);
  const re =
    /import\s+(type\s+)?(\{[^}]*\}|[A-Za-z_$][\w$]*)\s*(?:,\s*(\{[^}]*\}))?\s+from\s+(["'])@aws-sdk\/client-s3\4[ \t]*;?/g;
  let result = "";
  let last = 0;
  let changes = 0;
  let match: RegExpExecArray | null = re.exec(source);
  while (match !== null) {
    if (masked[match.index] !== "i") {
      match = re.exec(source);
      continue;
    }
    const typeOnly = Boolean(match[1]);
    const firstClause = match[2] ?? "";
    const secondClause = match[3];
    const filterClause = (clause: string): string[] => {
      const inner = clause.trim().replace(/^\{/, "").replace(/\}$/, "").trim();
      if (!inner) return [];
      return inner
        .split(",")
        .map((spec) => spec.trim())
        .filter(Boolean)
        .filter((spec) => {
          const withoutType = spec.replace(/^type\s+/, "").trim();
          const imported = withoutType.split(/\s+as\s+/)[0]?.trim() ?? "";
          return !/Command(?:Input|Output)?$/.test(imported);
        });
    };
    const defaultPart = firstClause.startsWith("{") ? "" : firstClause;
    const named = [
      ...(firstClause.startsWith("{") ? filterClause(firstClause) : []),
      ...(secondClause ? filterClause(secondClause) : []),
    ];
    const chunks: string[] = [];
    if (defaultPart) chunks.push(defaultPart);
    if (named.length > 0) chunks.push(`{ ${named.join(", ")} }`);
    const end = match.index + match[0].length;
    let replacement = "";
    if (chunks.length > 0) {
      replacement = `import ${typeOnly ? "type " : ""}${chunks.join(", ")} from "@platformatic/fast-s3";`;
    }
    result += source.slice(last, match.index) + replacement;
    last = source[end] === "\n" && replacement === "" ? end + 1 : end;
    changes++;
    match = re.exec(source);
  }
  if (changes === 0) return { text: source, changes: 0 };
  result += source.slice(last);
  return { text: result, changes };
}

function rewriteSendCalls(source: string): { text: string; changes: number } {
  let text = source;
  let changes = 0;
  for (let guard = 0; guard < 400; guard++) {
    const masked = maskNonCode(text);
    const matches = [...masked.matchAll(/\.send\s*\(/g)];
    let rewritten = false;
    for (let idx = matches.length - 1; idx >= 0; idx--) {
      const match = matches[idx];
      if (!match) continue;
      const matchIndex = match.index ?? 0;
      const openParen = matchIndex + match[0].lastIndexOf("(");
      const closeParen = findMatching(masked, openParen);
      if (closeParen < 0) continue;
      const beforeStart = Math.max(0, matchIndex - 160);
      const before = masked.slice(beforeStart, matchIndex);
      const receiverMatch = /([A-Za-z_$][\w$]*(?:\s*\??\.\s*[A-Za-z_$][\w$]*)*)\s*$/.exec(before);
      if (!receiverMatch) continue;
      const receiver = receiverMatch[1]?.replace(/\s+/g, "") ?? "";
      if (!receiver) continue;
      const receiverStart = beforeStart + (receiverMatch.index ?? 0);
      const innerMasked = masked.slice(openParen + 1, closeParen);
      const cmdMatch = /^\s*new\s+([A-Za-z_$][\w$]*)Command\s*\(/.exec(innerMasked);
      if (!cmdMatch) continue;
      const commandName = cmdMatch[1];
      if (!commandName) continue;
      const cmdParenOpen = openParen + 1 + (cmdMatch.index ?? 0) + cmdMatch[0].length - 1;
      const cmdParenClose = findMatching(masked, cmdParenOpen);
      if (cmdParenClose < 0) continue;
      const cmdArgs = text.slice(cmdParenOpen + 1, cmdParenClose).trim();
      let rest = text.slice(cmdParenClose + 1, closeParen).trim();
      if (rest.startsWith(",")) rest = rest.slice(1).trim();
      const method = commandName.charAt(0).toLowerCase() + commandName.slice(1);
      let callArgs = cmdArgs;
      if (rest) {
        const options = rest.replace(/\babortSignal\b/g, "signal");
        callArgs = cmdArgs ? `${cmdArgs}, ${options}` : options;
      }
      const replacement = `${receiver}.${method}(${callArgs})`;
      text = text.slice(0, receiverStart) + replacement + text.slice(closeParen + 1);
      changes++;
      rewritten = true;
      break;
    }
    if (!rewritten) break;
  }
  return { text, changes };
}

function injectChecksumOptions(
  source: string,
  repoCompatible: boolean,
): { text: string; changes: number } {
  if (!repoCompatible) return { text: source, changes: 0 };
  const masked = maskNonCode(source);
  const inserts: { pos: number; text: string }[] = [];
  for (const match of masked.matchAll(/\bnew\s+S3Client\s*\(/g)) {
    const matchIndex = match.index ?? 0;
    const open = matchIndex + match[0].lastIndexOf("(");
    const close = findMatching(masked, open);
    if (close < 0) continue;
    const configStart = open + 1;
    const config = source.slice(configStart, close);
    const hasOwnEndpoint =
      /\bendpoint\s*:/.test(config) || /\bforcePathStyle\s*:\s*true\b/.test(config);
    if (!hasOwnEndpoint && !repoCompatible) continue;
    if (/\brequestChecksumCalculation\b/.test(config)) continue;
    let brace = configStart;
    while (brace < close && /\s/.test(masked[brace] ?? "")) brace++;
    if (masked[brace] !== "{") continue;
    const lineStart = source.lastIndexOf("\n", matchIndex - 1) + 1;
    const baseIndent = /^[ \t]*/.exec(source.slice(lineStart, matchIndex))?.[0] ?? "";
    const indent = `${baseIndent}  `;
    inserts.push({
      pos: brace + 1,
      text: `\n${indent}requestChecksumCalculation: "WHEN_REQUIRED",\n${indent}responseChecksumValidation: "WHEN_REQUIRED",`,
    });
  }
  let text = source;
  for (let i = inserts.length - 1; i >= 0; i--) {
    const insert = inserts[i];
    if (!insert) continue;
    text = text.slice(0, insert.pos) + insert.text + text.slice(insert.pos);
  }
  return { text, changes: inserts.length };
}

interface TransformResult {
  before: string;
  after: string;
  changes: number;
  notes: string[];
}

function transformSource(source: string, repoCompatible: boolean): TransformResult {
  const notes: string[] = [];
  let text = source;
  let changes = 0;
  const imports = rewriteAwsS3Imports(text);
  if (imports.changes > 0) {
    text = imports.text;
    changes += imports.changes;
    notes.push("Rewrote @aws-sdk/client-s3 imports and removed Command type imports.");
  }
  const sends = rewriteSendCalls(text);
  if (sends.changes > 0) {
    text = sends.text;
    changes += sends.changes;
    notes.push(
      `Rewrote ${sends.changes} client.send(new XxxCommand(...)) call(s) to direct methods.`,
    );
  }
  const checksum = injectChecksumOptions(text, repoCompatible);
  if (checksum.changes > 0) {
    text = checksum.text;
    changes += checksum.changes;
    notes.push(
      `Added checksum guards to ${checksum.changes} S3Client configuration(s) for S3-compatible endpoints.`,
    );
  }
  if (/\bimport\s*\(/.test(text)) {
    notes.push("Dynamic import() calls are left as-is; review them manually.");
  }
  return { before: source, after: text, changes, notes };
}

/* ------------------------------- Line diff ---------------------------------- */

interface DiffOp {
  type: "ctx" | "del" | "add";
  text: string;
}

function computeOps(a: string[], b: string[]): DiffOp[] {
  const n = a.length;
  const m = b.length;
  if (n === 0) return b.map((text) => ({ type: "add" as const, text }));
  if (m === 0) return a.map((text) => ({ type: "del" as const, text }));
  if (n * m > 250_000) {
    return [
      ...a.map((text) => ({ type: "del" as const, text })),
      ...b.map((text) => ({ type: "add" as const, text })),
    ];
  }
  const width = m + 1;
  const dp = new Int32Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[i * width + j] = (dp[(i + 1) * width + j + 1] ?? 0) + 1;
      } else {
        dp[i * width + j] = Math.max(dp[(i + 1) * width + j] ?? 0, dp[i * width + j + 1] ?? 0);
      }
    }
  }
  const ops: DiffOp[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      ops.push({ type: "ctx", text: a[i] ?? "" });
      i++;
      j++;
    } else if ((dp[(i + 1) * width + j] ?? 0) >= (dp[i * width + j + 1] ?? 0)) {
      ops.push({ type: "del", text: a[i] ?? "" });
      i++;
    } else {
      ops.push({ type: "add", text: b[j] ?? "" });
      j++;
    }
  }
  while (i < n) {
    ops.push({ type: "del", text: a[i] ?? "" });
    i++;
  }
  while (j < m) {
    ops.push({ type: "add", text: b[j] ?? "" });
    j++;
  }
  return ops;
}

function formatHunks(ops: DiffOp[], context = 2): string[] {
  const annotated: { type: DiffOp["type"]; text: string; oldLine: number; newLine: number }[] = [];
  let oldLine = 1;
  let newLine = 1;
  for (const op of ops) {
    annotated.push({ type: op.type, text: op.text, oldLine, newLine });
    if (op.type !== "add") oldLine++;
    if (op.type !== "del") newLine++;
  }
  const changed: number[] = [];
  annotated.forEach((op, index) => {
    if (op.type !== "ctx") changed.push(index);
  });
  if (changed.length === 0) return [];
  const ranges: [number, number][] = [];
  for (const index of changed) {
    const start = Math.max(0, index - context);
    const end = Math.min(annotated.length, index + context + 1);
    const lastRange = ranges[ranges.length - 1];
    if (lastRange && start <= lastRange[1]) {
      lastRange[1] = Math.max(lastRange[1], end);
    } else {
      ranges.push([start, end]);
    }
  }
  return ranges.map(([start, end]) => {
    const slice = annotated.slice(start, end);
    const oldCount = slice.filter((op) => op.type !== "add").length;
    const newCount = slice.filter((op) => op.type !== "del").length;
    const first = slice[0];
    const oldStart =
      oldCount === 0 ? Math.max(0, (first?.oldLine ?? 1) - 1) : (first?.oldLine ?? 1);
    const newStart =
      newCount === 0 ? Math.max(0, (first?.newLine ?? 1) - 1) : (first?.newLine ?? 1);
    const body = slice.map(
      (op) => `${op.type === "ctx" ? " " : op.type === "del" ? "-" : "+"}${op.text}`,
    );
    return [`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`, ...body].join("\n");
  });
}

/* ------------------------------- Audit helpers ------------------------------ */

interface FindContext {
  findings: Finding[];
  stats: AuditStats;
  truncated: boolean;
}

function addFinding(
  context: FindContext,
  severity: FindingSeverity,
  code: string,
  message: string,
  file?: string,
  line?: number,
): void {
  if (context.findings.length >= MAX_FINDINGS) {
    context.truncated = true;
    return;
  }
  const finding: Finding = { severity, code, message };
  if (file !== undefined) finding.file = file;
  if (line !== undefined && line > 0) finding.line = line;
  context.findings.push(finding);
}

function findLineOf(content: string, pattern: RegExp): number | undefined {
  const match = pattern.exec(content);
  if (!match) return undefined;
  return buildLineLocator(content)(match.index);
}

function hasStreamBody(argsText: string): boolean {
  const match = /\bBody\s*:/.exec(argsText);
  if (!match) return false;
  const tail = argsText.slice(match.index, match.index + 700);
  return (
    tail.includes("createReadStream") ||
    tail.includes("Readable.from") ||
    tail.includes("ReadableStream") ||
    tail.includes("new ReadableStream") ||
    tail.includes("PassThrough") ||
    tail.includes("Transform") ||
    tail.includes("pipeline(")
  );
}

const AWS_S3_PACKAGES = new Set([
  "@aws-sdk/client-s3",
  "@aws-sdk/lib-storage",
  "@aws-sdk/s3-request-presigner",
  "@aws-sdk/s3-presigned-post",
]);

/* ------------------------------- Main audit --------------------------------- */

interface EnvEndpoint {
  file: string;
  line: number;
  name: string;
}

export function auditFastS3Migration(request: AuditRequest): AuditResult {
  const repoBundle = typeof request.repoBundle === "string" ? request.repoBundle : "";
  if (repoBundle.trim() === "") {
    return {
      ok: false,
      error:
        "Paste a repository bundle with file headers such as === package.json ===, or click Load Example.",
    };
  }
  if (repoBundle.length > MAX_BUNDLE_CHARS) {
    return {
      ok: false,
      error: `Repository bundle is ${repoBundle.length.toLocaleString("en-US")} characters; keep it under ${MAX_BUNDLE_CHARS.toLocaleString("en-US")} characters.`,
    };
  }
  const parsed = parseBundle(repoBundle);
  if (!parsed.ok) return parsed;

  const nodeVersionOverride =
    typeof request.nodeVersion === "string" ? request.nodeVersion.trim() : "";

  const findings: Finding[] = [];
  const stats: AuditStats = {
    files: parsed.files.length,
    sourceFiles: 0,
    errors: 0,
    warnings: 0,
    infos: 0,
    passed: 0,
    findings: 0,
    blocked: false,
    verdict: "no-s3-usage",
    nodeDeclarations: 0,
    s3Clients: 0,
    commandCalls: 0,
    commandObjects: 0,
    middlewareHits: 0,
    customEndpoint: false,
    checksumGuard: false,
    diffFiles: 0,
    diffAdded: 0,
    diffRemoved: 0,
    s3Detected: false,
  };
  const context: FindContext = { findings, stats, truncated: false };
  const fileInfos: BundleFileInfo[] = parsed.files.map((file) => ({
    path: file.path,
    kind: classifyPath(file.path),
    lines: file.content.split("\n").length,
    bytes: utf8Bytes(file.content),
  }));

  const add = (
    severity: FindingSeverity,
    code: string,
    message: string,
    file?: string,
    line?: number,
  ) => addFinding(context, severity, code, message, file, line);

  const packageFiles = parsed.files.filter((file) => classifyPath(file.path) === "package");
  const tsconfigFiles = parsed.files.filter((file) => classifyPath(file.path) === "tsconfig");
  const sourceFiles = parsed.files.filter((file) => classifyPath(file.path) === "source");
  const envFiles = parsed.files.filter((file) => classifyPath(file.path) === "env");

  stats.sourceFiles = sourceFiles.length;
  const envEndpoints: EnvEndpoint[] = [];
  for (const file of envFiles) {
    const lines = file.content.split("\n");
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i] ?? "";
      const match =
        /^\s*(?:export\s+)?([A-Z0-9_]*(?:S3_ENDPOINT|S3_ENDPOINT_URL|AWS_ENDPOINT_URL|MINIO_ENDPOINT)[A-Z0-9_]*)\s*=\s*(\S+)/i.exec(
          line,
        );
      if (match?.[1] && match[2]) {
        envEndpoints.push({ file: file.path, line: i + 1, name: match[1] });
      }
    }
  }

  /* ------------------------------ Node versions ----------------------------- */

  const evaluateDeclaration = (
    file: string,
    line: number,
    label: string,
    rawValue: string,
    mode: "range" | "pin",
  ) => {
    const raw = rawValue.trim();
    if (!raw) return;
    stats.nodeDeclarations++;
    const evaluation: PinEvaluation =
      mode === "pin" ? evaluateNodePin(raw) : evaluateNodeRange(raw);
    if (evaluation.status === "ok") {
      add(
        "ok",
        "node-version-ok",
        `${label} "${raw}" requires Node ${formatVersion(evaluation.min ?? MIN_NODE)} or later (needs >=${MIN_NODE_LABEL}).`,
        file,
        line,
      );
      return;
    }
    if (evaluation.status === "below" && evaluation.floating) {
      add(
        "warn",
        "node-version-floating",
        `${label} "${raw}" is a floating major. It resolves to the latest 22.x today, but pin >=${MIN_NODE_LABEL} so CI and production stay reproducible.`,
        file,
        line,
      );
      return;
    }
    if (evaluation.status === "below") {
      add(
        "error",
        "node-version-below-22-19",
        `${label} "${raw}" allows Node versions below ${MIN_NODE_LABEL}. @platformatic/fast-s3 requires Node >=22.19.`,
        file,
        line,
      );
      return;
    }
    add(
      "warn",
      "node-version-unverified",
      `${label} "${raw}" could not be checked against Node >=${MIN_NODE_LABEL}; pin an explicit version such as 22.19.0.`,
      file,
      line,
    );
  };

  /* ------------------------------- package.json ------------------------------ */

  let anyAwsS3Dep = false;
  let anyFastS3Dep = false;

  for (const file of packageFiles) {
    let data: Record<string, unknown>;
    try {
      const parsedJson: unknown = JSON.parse(file.content);
      if (!parsedJson || typeof parsedJson !== "object" || Array.isArray(parsedJson)) {
        add(
          "error",
          "invalid-package-json",
          "package.json must contain a JSON object.",
          file.path,
          1,
        );
        continue;
      }
      data = parsedJson as Record<string, unknown>;
    } catch (error) {
      const detail = error instanceof Error ? error.message : "invalid JSON";
      add(
        "error",
        "invalid-package-json",
        `${file.path} is not valid JSON: ${detail}`,
        file.path,
        findLineOf(file.content, /^\s*[{[]/),
      );
      continue;
    }

    const typeLine = findLineOf(file.content, /"type"\s*:/);
    if (data.type !== "module") {
      add(
        "error",
        "esm-type-module-missing",
        `package.json does not set "type": "module"${typeof data.type === "string" ? ` (found "${data.type}")` : ""}. @platformatic/fast-s3 is ESM-only; switch the package to ESM or use .mjs files and dynamic import() from CommonJS.`,
        file.path,
        typeLine ?? 1,
      );
    } else {
      add(
        "ok",
        "esm-type-module",
        'package.json sets "type": "module" (ESM).',
        file.path,
        typeLine ?? 1,
      );
    }

    const engines = data.engines;
    if (engines && typeof engines === "object" && !Array.isArray(engines)) {
      const nodeRange = (engines as Record<string, unknown>).node;
      if (typeof nodeRange === "string" && nodeRange.trim()) {
        evaluateDeclaration(
          file.path,
          findLineOf(file.content, /"node"\s*:/) ?? 1,
          "package.json engines.node",
          nodeRange,
          "range",
        );
      }
    } else if (engines !== undefined) {
      add("warn", "engines-invalid", "package.json engines must be an object.", file.path, 1);
    }

    const depSections = [
      "dependencies",
      "devDependencies",
      "peerDependencies",
      "optionalDependencies",
    ] as const;
    const seenInFile = new Set<string>();
    for (const section of depSections) {
      const deps = data[section];
      if (!deps || typeof deps !== "object" || Array.isArray(deps)) continue;
      for (const name of Object.keys(deps as Record<string, unknown>)) {
        if (seenInFile.has(name)) continue;
        seenInFile.add(name);
        const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const lineOfDep = findLineOf(file.content, new RegExp(`"${escaped}"\\s*:`)) ?? 1;
        if (name === "@platformatic/fast-s3") {
          anyFastS3Dep = true;
          add(
            "ok",
            "fast-s3-present",
            "package.json declares @platformatic/fast-s3.",
            file.path,
            lineOfDep,
          );
        } else if (name === "@aws-sdk/client-s3") {
          anyAwsS3Dep = true;
          stats.s3Detected = true;
          add(
            "info",
            "aws-sdk-client-s3-dep",
            "package.json still depends on @aws-sdk/client-s3. Install @platformatic/fast-s3, rewrite the calls, then remove @aws-sdk/client-s3.",
            file.path,
            lineOfDep,
          );
        } else if (name === "@aws-sdk/lib-storage") {
          anyAwsS3Dep = true;
          add(
            "warn",
            "lib-storage-dep",
            "Replace @aws-sdk/lib-storage Upload with client.upload(input) from @platformatic/fast-s3, which handles multipart uploads natively.",
            file.path,
            lineOfDep,
          );
        } else if (name === "@aws-sdk/s3-request-presigner") {
          anyAwsS3Dep = true;
          add(
            "warn",
            "presigner-dep",
            "Replace getSignedUrl() from @aws-sdk/s3-request-presigner with client.presign(...) from @platformatic/fast-s3.",
            file.path,
            lineOfDep,
          );
        } else if (name === "@aws-sdk/s3-presigned-post") {
          anyAwsS3Dep = true;
          add(
            "info",
            "presigned-post-dep",
            "createPresignedPost() is built into @platformatic/fast-s3; remove @aws-sdk/s3-presigned-post after switching.",
            file.path,
            lineOfDep,
          );
        } else if (name.startsWith("@aws-sdk/middleware-")) {
          add(
            "error",
            "middleware-dep",
            `${name} has no @platformatic/fast-s3 counterpart. Move header, signing, or logging logic into onRequest/onResponse hooks.`,
            file.path,
            lineOfDep,
          );
        } else if (
          name === "@aws-sdk/node-http-handler" ||
          name === "@aws-sdk/fetch-http-handler"
        ) {
          add(
            "warn",
            "http-handler-dep",
            `${name} configures the AWS SDK v3 requestHandler. @platformatic/fast-s3 runs on undici; pass a dispatcher or use onRequest hooks instead.`,
            file.path,
            lineOfDep,
          );
        }
      }
    }
  }

  if (packageFiles.length === 0) {
    add(
      "warn",
      "package-json-missing",
      "No package.json found in the bundle. ESM readiness, engines.node, and dependency checks were skipped; add package.json for a full audit.",
    );
  }

  /* ------------------------------- tsconfig.json ----------------------------- */

  for (const file of tsconfigFiles) {
    let data: Record<string, unknown>;
    try {
      const parsedJson: unknown = JSON.parse(stripJsonComments(file.content));
      if (!parsedJson || typeof parsedJson !== "object" || Array.isArray(parsedJson)) {
        add("warn", "tsconfig-invalid", `${file.path} must contain a JSON object.`, file.path, 1);
        continue;
      }
      data = parsedJson as Record<string, unknown>;
    } catch {
      add(
        "warn",
        "tsconfig-parse-error",
        `${file.path} could not be parsed as JSON with comments; the TypeScript module checks were skipped.`,
        file.path,
        1,
      );
      continue;
    }
    const compilerOptions = data.compilerOptions;
    if (!compilerOptions || typeof compilerOptions !== "object" || Array.isArray(compilerOptions)) {
      continue;
    }
    const options = compilerOptions as Record<string, unknown>;
    const loc = buildLineLocator(file.content);
    const moduleValue = typeof options.module === "string" ? options.module : null;
    const moduleMatch = /"module"\s*:\s*"([^"]*)"/.exec(file.content);
    const moduleLine = moduleMatch ? loc(moduleMatch.index) : 1;
    if (moduleValue) {
      const normalized = moduleValue.toLowerCase();
      if (["commonjs", "amd", "umd", "system", "none"].includes(normalized)) {
        add(
          "error",
          "tsconfig-cjs-module",
          `compilerOptions.module is "${moduleValue}". @platformatic/fast-s3 is ESM-only; use NodeNext, Node16, ESNext, or Preserve and set "type": "module".`,
          file.path,
          moduleLine,
        );
      } else if (
        ["nodenext", "node16", "node18", "esnext", "es2022", "preserve"].includes(normalized)
      ) {
        add(
          "ok",
          "tsconfig-esm-module",
          `compilerOptions.module is "${moduleValue}" (ESM-capable).`,
          file.path,
          moduleLine,
        );
      } else {
        add(
          "warn",
          "tsconfig-module-unverified",
          `compilerOptions.module is "${moduleValue}"; verify it emits ESM that can import @platformatic/fast-s3 (NodeNext, Node16, ESNext, or Preserve).`,
          file.path,
          moduleLine,
        );
      }
    }
    const resolutionValue =
      typeof options.moduleResolution === "string" ? options.moduleResolution : null;
    if (resolutionValue) {
      const normalized = resolutionValue.toLowerCase();
      const resMatch = /"moduleResolution"\s*:\s*"([^"]*)"/.exec(file.content);
      const resLine = resMatch ? loc(resMatch.index) : 1;
      if (["node", "node10", "classic"].includes(normalized)) {
        add(
          "warn",
          "tsconfig-legacy-resolution",
          `compilerOptions.moduleResolution is "${resolutionValue}"; it does not read ESM exports maps reliably. Use NodeNext, Node16, or Bundler.`,
          file.path,
          resLine,
        );
      }
    }
  }

  /* ---------------------------- Runtime declarations ------------------------- */

  for (const file of parsed.files) {
    const kind = classifyPath(file.path);
    const base = file.path.split("/").pop() ?? file.path;
    if (kind === "runtime" && [".nvmrc", ".node-version"].includes(base)) {
      const lines = file.content.split("\n");
      for (let i = 0; i < lines.length; i++) {
        const value = (lines[i] ?? "").trim();
        if (!value || value.startsWith("#")) continue;
        evaluateDeclaration(file.path, i + 1, base, value.replace(/\s+#.*$/, ""), "pin");
        break;
      }
    } else if (kind === "runtime" && base === ".tool-versions") {
      const lines = file.content.split("\n");
      for (let i = 0; i < lines.length; i++) {
        const match = /^\s*nodejs\s+(\S+)/.exec(lines[i] ?? "");
        if (match?.[1]) {
          evaluateDeclaration(file.path, i + 1, ".tool-versions nodejs", match[1], "pin");
          break;
        }
      }
    } else if (kind === "runtime") {
      const lines = file.content.split("\n");
      for (let i = 0; i < lines.length; i++) {
        const line = (lines[i] ?? "").trim();
        if (!/^FROM\s+/i.test(line)) continue;
        const match = /\bnode:([^\s@]+)/i.exec(line);
        if (!match?.[1]) continue;
        const tag = match[1];
        const numeric = /^v?(\d+(?:\.(?:\d+|x|\*)){0,2})/i.exec(tag);
        evaluateDeclaration(
          file.path,
          i + 1,
          `Dockerfile base image node:${tag}`,
          numeric?.[1] ?? tag,
          "pin",
        );
      }
    } else if (kind === "workflow") {
      const lines = file.content.split("\n");
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i] ?? "";
        const match = /^\s*node-version\s*:\s*(.+?)\s*$/.exec(line);
        if (!match?.[1]) continue;
        let value = match[1].trim().replace(/\s+#.*$/, "");
        if (value.includes("${{")) continue;
        if (value.startsWith("[") && value.endsWith("]")) {
          const items = value
            .slice(1, -1)
            .split(",")
            .map((item) => item.trim().replace(/^["']|["']$/g, ""))
            .filter(Boolean);
          for (const item of items) {
            if (item.includes("${{")) continue;
            evaluateDeclaration(file.path, i + 1, "workflow node-version", item, "pin");
          }
          continue;
        }
        value = value.replace(/^["']|["']$/g, "");
        evaluateDeclaration(file.path, i + 1, "workflow node-version", value, "pin");
      }
    }
  }

  if (nodeVersionOverride) {
    evaluateDeclaration("runtime override", 0, "runtime override", nodeVersionOverride, "pin");
  }

  if (stats.nodeDeclarations === 0) {
    add(
      "warn",
      "node-version-missing",
      `No Node version declaration found. @platformatic/fast-s3 requires Node >=${MIN_NODE_LABEL}; set engines.node, .nvmrc, or CI setup-node to >=${MIN_NODE_LABEL}.`,
    );
  }

  /* --------------------------------- Sources --------------------------------- */

  let sourceMentionsS3 = false;
  let sourceMentionsAwsSdk = false;
  const envEndpoint = envEndpoints[0] ?? null;

  for (const file of sourceFiles) {
    const content = file.content;
    const loc = buildLineLocator(content);
    const masked = maskNonCode(content);
    const mentionsAwsSdk =
      content.includes("@aws-sdk/client-s3") || AWS_S3_PACKAGES_MENTION.test(content);
    const mentionsFastS3 = content.includes("@platformatic/fast-s3");
    const hasClient = /\bnew\s+S3Client\s*\(/.test(masked);
    const s3Related = mentionsAwsSdk || mentionsFastS3 || hasClient;
    if (mentionsAwsSdk) sourceMentionsAwsSdk = true;
    if (s3Related) sourceMentionsS3 = true;

    // require() of ESM or AWS SDK S3 packages.
    for (const match of masked.matchAll(/\brequire\s*\(/g)) {
      const open = (match.index ?? 0) + match[0].length - 1;
      const close = masked.indexOf(")", open + 1);
      if (close < 0 || close - open > 140) continue;
      const rawArg = content.slice(open + 1, close).trim();
      const moduleMatch = /^(['"])([^'"]+)\1$/.exec(rawArg);
      const moduleName = moduleMatch?.[2];
      if (!moduleName) continue;
      if (moduleName === "@platformatic/fast-s3") {
        add(
          "error",
          "cjs-require-fast-s3",
          'require("@platformatic/fast-s3") is CommonJS. The package is ESM-only; use import (or await import() from CommonJS).',
          file.path,
          loc(match.index ?? 0),
        );
      } else if (AWS_S3_PACKAGES.has(moduleName)) {
        add(
          "error",
          "cjs-require-aws-sdk",
          `require("${moduleName}") is CommonJS. Switch to ESM import before replacing it with @platformatic/fast-s3.`,
          file.path,
          loc(match.index ?? 0),
        );
      }
    }

    // middlewareStack usage is never supported.
    for (const match of masked.matchAll(/\bmiddlewareStack\b/g)) {
      stats.middlewareHits++;
      add(
        "error",
        "middleware-stack-unsupported",
        "middlewareStack is not supported by @platformatic/fast-s3. Move this logic into onRequest/onResponse hooks or an undici dispatcher.",
        file.path,
        loc(match.index ?? 0),
      );
    }

    // AWS SDK middleware and handler imports.
    for (const match of content.matchAll(
      /from\s+(['"])(@aws-sdk\/(?:middleware-[^'"]+|node-http-handler|fetch-http-handler))\1/g,
    )) {
      const pkg = match[2] ?? "";
      const line = loc(match.index ?? 0);
      if (pkg.startsWith("@aws-sdk/middleware-")) {
        add(
          "error",
          "aws-middleware-import",
          `Import from "${pkg}" has no @platformatic/fast-s3 counterpart. Rebuild this behavior with onRequest/onResponse hooks.`,
          file.path,
          line,
        );
      } else {
        add(
          "warn",
          "http-handler-import",
          `Import from "${pkg}" configures the AWS SDK request handler. Pass an undici dispatcher to S3Client, or use onRequest hooks.`,
          file.path,
          line,
        );
      }
    }

    for (const match of content.matchAll(
      /from\s+(['"])@aws-sdk\/(lib-storage|s3-request-presigner|s3-presigned-post)\1/g,
    )) {
      const pkg = match[2] ?? "";
      const line = loc(match.index ?? 0);
      if (pkg === "lib-storage") {
        add(
          "warn",
          "lib-storage-import",
          "Replace Upload from @aws-sdk/lib-storage with client.upload(input) from @platformatic/fast-s3.",
          file.path,
          line,
        );
      } else if (pkg === "s3-request-presigner") {
        add(
          "warn",
          "presigner-import",
          "Replace getSignedUrl() from @aws-sdk/s3-request-presigner with client.presign(...) from @platformatic/fast-s3.",
          file.path,
          line,
        );
      } else {
        add(
          "info",
          "presigned-post-import",
          "createPresignedPost() exists as a client method in @platformatic/fast-s3; remove @aws-sdk/s3-presigned-post after switching.",
          file.path,
          line,
        );
      }
    }

    // XXHASH checksum algorithms need a supplied implementation.
    for (const match of content.matchAll(/\bChecksumAlgorithm\s*:\s*['"](XXHASH\d+)['"]/g)) {
      add(
        "warn",
        "xxhash-checksum-algorithm",
        `ChecksumAlgorithm "${match[1]}" needs a supplied XXHASH implementation in @platformatic/fast-s3; CRC32/CRC32C/CRC64NVME/SHA* are built in.`,
        file.path,
        loc(match.index ?? 0),
      );
    }

    if (!s3Related) continue;

    // stream bodies on PutObject/UploadPart.
    const inspectCallArgs = (
      argsText: string,
      line: number,
      label: string,
      isPutObject: boolean,
      allowContentLength: boolean,
    ) => {
      if (!hasStreamBody(argsText)) return;
      add(
        "warn",
        "stream-body-not-retried",
        `${label} Body is a stream. @platformatic/fast-s3 does not retry stream-bodied requests because a stream cannot be replayed; use a Buffer or Blob, or client.upload() where retries matter.`,
        file.path,
        line,
      );
      if (isPutObject && allowContentLength && !/\bContentLength\s*:/.test(argsText)) {
        add(
          "warn",
          "stream-missing-content-length",
          "putObject() with a stream needs ContentLength unless the stream comes from createReadStream(); supply ContentLength or use client.upload().",
          file.path,
          line,
        );
      }
    };

    for (const match of masked.matchAll(/\bnew\s+(PutObject|UploadPart)Command\s*\(/g)) {
      const open = (match.index ?? 0) + match[0].length - 1;
      const close = findMatching(masked, open);
      if (close < 0) continue;
      const argsText = content.slice(open + 1, close).slice(0, 8000);
      const isPut = match[1] === "PutObject";
      inspectCallArgs(
        argsText,
        loc(match.index ?? 0),
        isPut ? "PutObject" : "UploadPart",
        isPut,
        true,
      );
    }
    for (const match of masked.matchAll(/\.(putObject|uploadPart)\s*\(/g)) {
      const open = (match.index ?? 0) + match[0].lastIndexOf("(");
      const close = findMatching(masked, open);
      if (close < 0) continue;
      const argsText = content.slice(open + 1, close).slice(0, 8000);
      const isPut = match[1] === "putObject";
      inspectCallArgs(
        argsText,
        loc(match.index ?? 0),
        isPut ? "putObject" : "uploadPart",
        isPut,
        true,
      );
    }

    // S3Client configuration audit.
    for (const match of masked.matchAll(/\bnew\s+S3Client\s*\(/g)) {
      const matchIndex = match.index ?? 0;
      const open = matchIndex + match[0].lastIndexOf("(");
      const close = findMatching(masked, open);
      if (close < 0) continue;
      const configText = content.slice(open + 1, close).slice(0, 8000);
      const line = loc(matchIndex);
      stats.s3Clients++;
      const hasEndpoint = /\bendpoint\s*:/.test(configText);
      const hasForcePathStyle = /\bforcePathStyle\s*:\s*true\b/.test(configText);
      const hasRequestHandler = /\brequestHandler\s*:/.test(configText);
      const requestChecksum =
        /\brequestChecksumCalculation\s*:\s*['"]([A-Za-z_]+)['"]/.exec(configText)?.[1] ?? null;
      const responseChecksum =
        /\bresponseChecksumValidation\s*:\s*['"]([A-Za-z_]+)['"]/.exec(configText)?.[1] ?? null;
      const compatible = hasEndpoint || hasForcePathStyle || envEndpoint !== null;

      if (hasRequestHandler) {
        add(
          "warn",
          "request-handler-option",
          "requestHandler is an AWS SDK v3 option. @platformatic/fast-s3 uses undici; pass a dispatcher or move this logic into onRequest/onResponse hooks.",
          file.path,
          line,
        );
      }

      if (compatible) {
        stats.customEndpoint = true;
        const sourceNote = hasEndpoint
          ? "S3Client sets a custom endpoint"
          : hasForcePathStyle
            ? "S3Client sets forcePathStyle: true"
            : `${envEndpoint?.file ?? "env file"} declares ${envEndpoint?.name ?? "an S3 endpoint"}`;
        if (requestChecksum === "WHEN_REQUIRED") {
          if (responseChecksum === "WHEN_REQUIRED") {
            add(
              "ok",
              "checksum-guard-present",
              `${sourceNote}; requestChecksumCalculation and responseChecksumValidation are set to WHEN_REQUIRED.`,
              file.path,
              line,
            );
          } else {
            add(
              "warn",
              "response-checksum-validation",
              `${sourceNote} and requestChecksumCalculation is WHEN_REQUIRED, but responseChecksumValidation is missing. S3-compatible providers often return checksum headers that fast-s3 does not verify; set responseChecksumValidation: 'WHEN_REQUIRED'.`,
              file.path,
              line,
            );
          }
        } else if (requestChecksum === "WHEN_SUPPORTED") {
          add(
            "error",
            "checksum-when-supported-trap",
            `${sourceNote} with requestChecksumCalculation: 'WHEN_SUPPORTED'. Flexible checksums can send aws-chunked bodies that S3-compatible services reject with 4xx; set 'WHEN_REQUIRED'.`,
            file.path,
            line,
          );
        } else {
          add(
            "error",
            "aws-chunked-checksum-trap",
            `${sourceNote} without requestChecksumCalculation: 'WHEN_REQUIRED'. Default flexible checksums can send aws-chunked bodies that S3-compatible services reject with 4xx upload errors; add requestChecksumCalculation: 'WHEN_REQUIRED' and responseChecksumValidation: 'WHEN_REQUIRED'.`,
            file.path,
            line,
          );
        }
      } else {
        if (requestChecksum === "WHEN_REQUIRED") {
          add(
            "info",
            "checksum-guard-aws-endpoint",
            "requestChecksumCalculation: 'WHEN_REQUIRED' is set without a custom endpoint; it skips checksums when the operation does not require them (valid on AWS, but it reduces checksum coverage).",
            file.path,
            line,
          );
        }
      }
    }

    // Command-style calls and command objects created outside send().
    for (const match of masked.matchAll(/\.send\s*\(/g)) {
      const open = (match.index ?? 0) + match[0].lastIndexOf("(");
      const close = findMatching(masked, open);
      if (close < 0) continue;
      const innerMasked = masked.slice(open + 1, close);
      const cmdMatch = /^\s*new\s+([A-Za-z_$][\w$]*)Command\s*\(/.exec(innerMasked);
      if (!cmdMatch?.[1]) continue;
      stats.commandCalls++;
      const newIndex = open + 1 + innerMasked.indexOf("new");
      add(
        "info",
        "command-style-call",
        `client.send(new ${cmdMatch[1]}Command(...)) can be called directly as client.${cmdMatch[1].charAt(0).toLowerCase()}${cmdMatch[1].slice(1)}(...). The S3Client diff tab shows the rewrite.`,
        file.path,
        loc(newIndex),
      );
    }
    for (const match of masked.matchAll(/\bnew\s+([A-Za-z_$][\w$]*)Command\s*\(/g)) {
      const matchIndex = match.index ?? 0;
      const prefix = masked.slice(Math.max(0, matchIndex - 160), matchIndex);
      if (/\.send\s*\(\s*$/.test(prefix)) continue;
      const commandName = match[1] ?? "";
      if (!commandName) continue;
      stats.commandObjects++;
      add(
        "info",
        "command-object-rewrite",
        `new ${commandName}Command(...) can be replaced with a direct client.${commandName.charAt(0).toLowerCase()}${commandName.slice(1)}(...) call. The S3Client diff tab rewrites calls passed straight to send().`,
        file.path,
        loc(matchIndex),
      );
    }
  }

  /* ------------------------------ Cross checks ------------------------------- */

  const s3Detected =
    anyAwsS3Dep || anyFastS3Dep || sourceMentionsAwsSdk || stats.s3Clients > 0 || sourceMentionsS3;
  stats.s3Detected = s3Detected;

  if (anyAwsS3Dep && !anyFastS3Dep) {
    const rootPackage =
      packageFiles.find((file) => file.path === "package.json") ?? packageFiles[0];
    add(
      "info",
      "fast-s3-missing",
      "Add @platformatic/fast-s3 to package.json and remove @aws-sdk/client-s3 after the rewrite.",
      rootPackage?.path,
      rootPackage ? (findLineOf(rootPackage.content, /"dependencies"\s*:/) ?? 1) : undefined,
    );
  }

  if (stats.s3Clients === 0 && (sourceMentionsAwsSdk || anyAwsS3Dep)) {
    add(
      "info",
      "s3client-config-not-found",
      "No new S3Client(...) configuration found in the bundle. Add the module that creates the client so endpoint and checksum options can be audited.",
    );
  }

  if (!s3Detected) {
    add(
      "warn",
      "no-s3-usage",
      "No @aws-sdk/client-s3 dependency, import, or S3Client configuration found in this bundle. Add package.json and your S3 module to audit a fast-s3 migration.",
    );
  }

  if (envEndpoint !== null) {
    // Make the env endpoint visible even when no S3Client config exists in the bundle.
    if (stats.s3Clients === 0) {
      add(
        "info",
        "custom-endpoint-env",
        `${envEndpoint.file}:${envEndpoint.line} declares ${envEndpoint.name}. S3-compatible endpoints need requestChecksumCalculation: 'WHEN_REQUIRED' and responseChecksumValidation: 'WHEN_REQUIRED'.`,
        envEndpoint.file,
        envEndpoint.line,
      );
    }
  }

  /* ------------------------------- Rewrite diff ------------------------------ */

  const repoCompatible = stats.customEndpoint || envEndpoint !== null;
  const diffSections: string[] = [];
  let diffFiles = 0;
  let diffAdded = 0;
  let diffRemoved = 0;
  for (const file of sourceFiles) {
    if (
      !file.content.includes("@aws-sdk/client-s3") &&
      !/\bnew\s+S3Client\s*\(/.test(maskNonCode(file.content)) &&
      !/\.send\s*\(/.test(maskNonCode(file.content))
    ) {
      continue;
    }
    const transformed = transformSource(file.content, repoCompatible);
    if (transformed.changes === 0) continue;
    const ops = computeOps(transformed.before.split("\n"), transformed.after.split("\n"));
    const hunks = formatHunks(ops);
    if (hunks.length === 0) continue;
    const added = ops.filter((op) => op.type === "add").length;
    const removed = ops.filter((op) => op.type === "del").length;
    diffFiles++;
    diffAdded += added;
    diffRemoved += removed;
    const noteLines = transformed.notes.map((note) => `# ${note}`);
    diffSections.push(
      [`--- a/${file.path}`, `+++ b/${file.path}`, ...noteLines, ...hunks].join("\n"),
    );
  }
  stats.diffFiles = diffFiles;
  stats.diffAdded = diffAdded;
  stats.diffRemoved = diffRemoved;

  const diffText =
    diffSections.length > 0
      ? [
          "@platformatic/fast-s3 S3Client migration diff (preview, not applied)",
          "# Review every hunk: type imports are dropped, requestHandler/middlewareStack need manual hooks,",
          "# and streams still need a Buffer/Blob or client.upload() for retries.",
          "",
          diffSections.join("\n\n"),
          "",
        ].join("\n")
      : "No mechanical S3Client rewrites were needed in this bundle.\n\nManual steps remain for middlewareStack hooks, requestHandler, lib-storage Upload, getSignedUrl, and stream bodies. Open the checklist tab.\n";

  /* --------------------------------- Stats ---------------------------------- */

  for (const finding of findings) {
    if (finding.severity === "error") stats.errors++;
    else if (finding.severity === "warn") stats.warnings++;
    else if (finding.severity === "info") stats.infos++;
    else stats.passed++;
  }
  stats.findings = findings.length;
  stats.blocked = stats.errors > 0;
  stats.verdict = stats.blocked ? "blocked" : s3Detected ? "ready" : "no-s3-usage";

  const reportText = buildReportText(findings, fileInfos, stats, context.truncated);
  const checklistText = buildChecklistText(findings, stats);

  return {
    ok: true,
    findings,
    files: fileInfos,
    reportText,
    diffText,
    checklistText,
    stats,
  };
}

const AWS_S3_PACKAGES_MENTION =
  /@aws-sdk\/(?:client-s3|lib-storage|s3-request-presigner|s3-presigned-post|middleware-|node-http-handler|fetch-http-handler)/;

/* --------------------------------- Report ----------------------------------- */

function plural(count: number, singular: string, pluralForm?: string): string {
  return count === 1 ? singular : (pluralForm ?? `${singular}s`);
}

function formatFindingLine(finding: Finding): string {
  const location = finding.file
    ? finding.line
      ? `${finding.file}:${finding.line}`
      : finding.file
    : "";
  const prefix = location ? `  ${location}  ` : "  ";
  return `${prefix}[${finding.code}] ${finding.message}`;
}

function buildReportText(
  findings: Finding[],
  files: BundleFileInfo[],
  stats: AuditStats,
  truncated: boolean,
): string {
  const verdictLabel =
    stats.verdict === "blocked"
      ? `BLOCKED (${stats.errors} ${plural(stats.errors, "error")})`
      : stats.verdict === "ready"
        ? `READY (${stats.warnings} ${plural(stats.warnings, "warning")}, ${stats.passed} passed)`
        : "NO S3 USAGE FOUND";
  const lines: string[] = [
    "@platformatic/fast-s3 migration audit",
    `Verdict: ${verdictLabel}`,
    `Files audited: ${files.length} (${stats.sourceFiles} source) · Node declarations: ${stats.nodeDeclarations} · S3Client configs: ${stats.s3Clients} · command-style calls: ${stats.commandCalls} · middlewareStack uses: ${stats.middlewareHits}`,
    `Checksum guards: ${stats.customEndpoint ? (repoChecksumGuardFromFindings(findings) ? "present" : "missing") : "not required (no custom endpoint detected)"}`,
    "",
  ];
  const groups: { title: string; severity: FindingSeverity }[] = [
    { title: "ERRORS", severity: "error" },
    { title: "WARNINGS", severity: "warn" },
    { title: "INFO", severity: "info" },
    { title: "PASSED CHECKS", severity: "ok" },
  ];
  for (const group of groups) {
    const items = findings.filter((finding) => finding.severity === group.severity);
    if (items.length === 0) continue;
    lines.push(`${group.title} (${items.length})`);
    for (const finding of items) lines.push(formatFindingLine(finding));
    lines.push("");
  }
  if (truncated) {
    lines.push(`Note: findings stopped at ${MAX_FINDINGS}. Split the bundle to see every file.`);
    lines.push("");
  }
  lines.push("Next: open the S3Client diff tab for mechanical rewrites, then the checklist tab.");
  return lines.join("\n");
}

function repoChecksumGuardFromFindings(findings: Finding[]): boolean {
  return findings.some((finding) => finding.code === "checksum-guard-present");
}

function buildChecklistText(findings: Finding[], stats: AuditStats): string {
  const hasCodes = (...codes: string[]) => findings.some((finding) => codes.includes(finding.code));
  const nodeOk =
    !hasCodes(
      "node-version-below-22-19",
      "node-version-floating",
      "node-version-unverified",
      "node-version-missing",
    ) && stats.nodeDeclarations > 0;
  const esmOk = !hasCodes(
    "esm-type-module-missing",
    "tsconfig-cjs-module",
    "cjs-require-aws-sdk",
    "cjs-require-fast-s3",
  );
  const depsOk = !hasCodes(
    "aws-sdk-client-s3-dep",
    "lib-storage-dep",
    "presigner-dep",
    "presigned-post-dep",
    "middleware-dep",
    "http-handler-dep",
  );
  const callsOk = stats.commandCalls === 0 && stats.commandObjects === 0;
  const middlewareOk = stats.middlewareHits === 0 && !hasCodes("aws-middleware-import");
  const checksumOk = !hasCodes(
    "aws-chunked-checksum-trap",
    "checksum-when-supported-trap",
    "response-checksum-validation",
  );
  const streamsOk = !hasCodes("stream-body-not-retried", "stream-missing-content-length");
  const box = (ok: boolean) => (ok ? "[x]" : "[ ]");

  const lines: string[] = [
    "@platformatic/fast-s3 migration checklist",
    `Based on ${stats.findings} finding${stats.findings === 1 ? "" : "s"} across ${stats.files} file${stats.files === 1 ? "" : "s"}.`,
    "",
    `${box(nodeOk)} 1. Runtime: set Node >=22.19.0 in engines.node, .nvmrc, Dockerfile, and CI setup-node.`,
    `${box(esmOk)} 2. ESM: set "type": "module" and tsconfig module NodeNext (or Node16/ESNext/Preserve); replace require() of S3 packages with import.`,
    `${box(depsOk)} 3. Dependencies: install @platformatic/fast-s3 and remove @aws-sdk/client-s3.`,
    "       npm install @platformatic/fast-s3 && npm uninstall @aws-sdk/client-s3",
    "       Map @aws-sdk/lib-storage Upload -> client.upload(input); getSignedUrl -> client.presign(...); createPresignedPost -> client.createPresignedPost().",
    `${box(callsOk)} 4. Calls: ${stats.commandCalls} command-style client.send(new XxxCommand(...)) call(s) and ${stats.commandObjects} standalone command object(s). Replace with direct client.getObject(input, { signal }) methods (see the S3Client diff tab).`,
    `${box(middlewareOk)} 5. middlewareStack: ${middlewareOk ? "none found" : `${stats.middlewareHits} use(s) found`}. Rebuild the logic with onRequest/onResponse hooks or pass an undici dispatcher.`,
    `${box(checksumOk)} 6. S3-compatible endpoints: add requestChecksumCalculation: "WHEN_REQUIRED" and responseChecksumValidation: "WHEN_REQUIRED" to every S3Client that talks to MinIO, R2, Ceph, or another S3-compatible service. This prevents aws-chunked request bodies from causing 4xx upload errors.`,
    `${box(streamsOk)} 7. Streams: use a Buffer or Blob (or client.upload()) where retries matter; fast-s3 does not retry stream-bodied requests. Pass ContentLength for non-createReadStream streams in putObject().`,
    "[ ] 8. Body handling: consume every response body (Body.text(), Body.bytes()) or destroy it so the connection can be reused.",
    "[ ] 9. Checksums: range responses are not verified except for a whole part requested with PartNumber; XXHASH* algorithms need a supplied implementation.",
    "[ ] 10. Verify: run your test suite on Node >=22.19 with ESM output and against your real S3-compatible provider before removing the AWS SDK v3 client.",
    "",
    "Notes",
    "- fast-s3 does not send Expect: 100-continue, so a rejected upload may still have its body sent.",
    "- Platformatic's published benchmark reports ~125 us of client CPU per small AWS SDK v3 request versus a ~15 us target for fast-s3 (about 6-8x faster small-object operations and ~30x faster presigning in their tests). These numbers measure client CPU, not network latency.",
    "- Type names differ: review imports such as S3ClientConfig and *CommandInput/*CommandOutput after the rewrite.",
  ];
  return `${lines.join("\n")}\n`;
}
