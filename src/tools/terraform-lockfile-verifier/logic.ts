/**
 * Pure .terraform.lock.hcl parser and audit helpers.
 * Zero React, DOM, or network imports so the same logic runs in tests,
 * the browser tab, and any future worker or adapter.
 */

export type Severity = "high" | "medium" | "info";

export type ReleaseStatus = "post-cutoff" | "on-or-before-cutoff" | "unknown" | "not-checked";

export type Verdict = "pass" | "review" | "fail";

export interface Finding {
  severity: Severity;
  code: string;
  provider: string;
  message: string;
}

export interface HashSummary {
  total: number;
  h1: number;
  zh: number;
  other: number;
  invalid: number;
  duplicates: number;
}

export interface ProviderAudit {
  source: string;
  version: string | null;
  constraints: string | null;
  pinned: boolean;
  releaseDate: string | null;
  releaseStatus: ReleaseStatus;
  hashes: HashSummary;
  findings: Finding[];
}

export interface AuditSummary {
  providers: number;
  pinned: number;
  unpinned: number;
  postCutoff: number;
  hashIssueProviders: number;
  high: number;
  medium: number;
  info: number;
}

export interface AuditReport {
  ok: true;
  cutoffDate: string | null;
  verdict: Verdict;
  summary: AuditSummary;
  findings: Finding[];
  providers: ProviderAudit[];
  notes: string[];
}

export interface AuditFailure {
  ok: false;
  error: string;
  line?: number;
  column?: number;
}

export type AuditResult = AuditReport | AuditFailure;

export interface AuditOptions {
  /** ISO date (YYYY-MM-DD). Releases dated after this day are flagged. */
  cutoffDate?: string | null;
  /** Optional release metadata: line format or JSON. */
  releaseDatesText?: string | null;
}

export const MAX_INPUT_CHARS = 512 * 1024;
export const DEFAULT_REGISTRY = "registry.terraform.io";
export const DEFAULT_CUTOFF_DATE = "2026-12-07";

const VERSION_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const HASH_H1_RE = /^h1:[A-Za-z0-9+/]{43}=$/;
const HASH_ZH_RE = /^zh:[0-9a-f]{64}$/i;
const CONSTRAINT_TOKEN_RE = /^(=|!=|>=|<=|>|<|~>)\s*v?\d+(?:\.\d+){0,2}(?:-[0-9A-Za-z.-]+)?$/;
const HOST_RE =
  /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?::\d{1,5})?$/i;
const PART_RE = /^[A-Za-z0-9_-]+$/;

type TokenType = "ident" | "string" | "punct";

interface Token {
  type: TokenType;
  value: string;
  line: number;
  column: number;
}

class ParseError extends Error {
  line: number;
  column: number;

  constructor(message: string, line: number, column: number) {
    super(message);
    this.name = "ParseError";
    this.line = line;
    this.column = column;
  }
}

export function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return false;
  return parsed.toISOString().slice(0, 10) === value;
}

export function tokenizeLockfile(input: string): Token[] {
  const tokens: Token[] = [];
  let pos = 0;
  let line = 1;
  let column = 1;
  const length = input.length;

  const advance = () => {
    const ch = input[pos];
    pos += 1;
    if (ch === "\n") {
      line += 1;
      column = 1;
    } else {
      column += 1;
    }
    return ch;
  };

  while (pos < length) {
    const ch = input[pos];

    if (ch === "\r") {
      advance();
      continue;
    }
    if (ch === " " || ch === "\t") {
      advance();
      continue;
    }
    if (ch === "\n") {
      advance();
      continue;
    }
    if (ch === "#") {
      while (pos < length && input[pos] !== "\n") advance();
      continue;
    }
    if (ch === "/" && input[pos + 1] === "/") {
      while (pos < length && input[pos] !== "\n") advance();
      continue;
    }
    if (ch === "/" && input[pos + 1] === "*") {
      const startLine = line;
      const startColumn = column;
      advance();
      advance();
      let closed = false;
      while (pos < length) {
        if (input[pos] === "*" && input[pos + 1] === "/") {
          advance();
          advance();
          closed = true;
          break;
        }
        advance();
      }
      if (!closed) {
        throw new ParseError("Unterminated block comment.", startLine, startColumn);
      }
      continue;
    }

    if (ch === '"') {
      const startLine = line;
      const startColumn = column;
      advance();
      let value = "";
      let closed = false;
      while (pos < length) {
        const current = input[pos];
        if (current === "\n" || current === "\r") {
          break;
        }
        if (current === '"') {
          advance();
          closed = true;
          break;
        }
        if (current === "\\") {
          advance();
          if (pos >= length) break;
          const escaped = advance();
          if (escaped === "n") value += "\n";
          else if (escaped === "r") value += "\r";
          else if (escaped === "t") value += "\t";
          else if (escaped === '"') value += '"';
          else if (escaped === "\\") value += "\\";
          else if (escaped === "u") {
            const hex = input.slice(pos, pos + 4);
            if (!/^[0-9a-fA-F]{4}$/.test(hex)) {
              throw new ParseError("Invalid \\u escape inside string.", line, column);
            }
            for (let i = 0; i < 4; i++) advance();
            value += String.fromCharCode(Number.parseInt(hex, 16));
          } else {
            value += escaped;
          }
          continue;
        }
        value += advance();
      }
      if (!closed) {
        throw new ParseError("Unterminated string literal.", startLine, startColumn);
      }
      tokens.push({ type: "string", value, line: startLine, column: startColumn });
      continue;
    }

    if (/[A-Za-z_]/.test(ch)) {
      const startLine = line;
      const startColumn = column;
      let value = "";
      while (pos < length && /[A-Za-z0-9_-]/.test(input[pos])) {
        value += advance();
      }
      tokens.push({ type: "ident", value, line: startLine, column: startColumn });
      continue;
    }

    if ("{}[]=,".includes(ch)) {
      tokens.push({ type: "punct", value: ch, line, column });
      advance();
      continue;
    }

    throw new ParseError(`Unexpected character "${ch}".`, line, column);
  }

  return tokens;
}

interface RawProvider {
  source: string;
  line: number;
  column: number;
  version: string | null;
  constraints: string | null;
  hashes: string[];
  duplicateAttributes: string[];
  extraAttributes: string[];
}

function parseLockfileBlocks(input: string): RawProvider[] {
  const tokens = tokenizeLockfile(input);

  const providers: RawProvider[] = [];
  let index = 0;

  const peek = () => tokens[index];
  const next = () => tokens[index++];
  const expectPunct = (value: string, context: string) => {
    const token = peek();
    if (!token || token.type !== "punct" || token.value !== value) {
      if (!token) {
        throw new ParseError(`Expected "${value}" ${context}, but reached end of file.`, 1, 1);
      }
      throw new ParseError(
        `Expected "${value}" ${context}, found "${token.value}".`,
        token.line,
        token.column,
      );
    }
    return next();
  };

  while (index < tokens.length) {
    const token = next();
    if (token.type !== "ident" || token.value !== "provider") {
      throw new ParseError(
        `Expected a provider block, found "${token.value}".`,
        token.line,
        token.column,
      );
    }
    const sourceToken = peek();
    if (!sourceToken || sourceToken.type !== "string") {
      const at = sourceToken ?? token;
      throw new ParseError(
        "Expected a quoted provider source address after provider.",
        at.line,
        at.column,
      );
    }
    next();
    expectPunct("{", `after provider "${sourceToken.value}"`);

    const entry: RawProvider = {
      source: sourceToken.value,
      line: sourceToken.line,
      column: sourceToken.column,
      version: null,
      constraints: null,
      hashes: [],
      duplicateAttributes: [],
      extraAttributes: [],
    };
    const seen = new Set<string>();

    while (true) {
      const current = peek();
      if (!current) {
        throw new ParseError(
          `Unterminated provider block for "${sourceToken.value}".`,
          sourceToken.line,
          sourceToken.column,
        );
      }
      if (current.type === "punct" && current.value === "}") {
        next();
        break;
      }
      if (current.type !== "ident") {
        throw new ParseError(
          `Expected an attribute name or "}", found "${current.value}".`,
          current.line,
          current.column,
        );
      }
      next();
      const name = current.value;
      if (seen.has(name)) entry.duplicateAttributes.push(name);
      seen.add(name);

      expectPunct("=", `after attribute "${name}"`);
      const valueToken = peek();

      if (name === "hashes") {
        const open = expectPunct("[", `for "${name}"`);
        const list: string[] = [];
        while (true) {
          const item = peek();
          if (!item) {
            throw new ParseError("Unterminated hashes list.", open.line, open.column);
          }
          if (item.type === "punct" && item.value === "]") {
            next();
            break;
          }
          if (item.type === "punct" && item.value === ",") {
            next();
            continue;
          }
          if (item.type !== "string") {
            throw new ParseError(
              `Expected a quoted hash string, found "${item.value}".`,
              item.line,
              item.column,
            );
          }
          next();
          list.push(item.value);
        }
        entry.hashes = list;
        continue;
      }

      if (!valueToken || valueToken.type !== "string") {
        const at = valueToken ?? current;
        throw new ParseError(`Expected a quoted string for "${name}".`, at.line, at.column);
      }
      next();
      if (name === "version") {
        if (entry.version === null) entry.version = valueToken.value;
      } else if (name === "constraints") {
        if (entry.constraints === null) entry.constraints = valueToken.value;
      } else {
        entry.extraAttributes.push(name);
      }
    }

    providers.push(entry);
  }

  return providers;
}

interface SourceInfo {
  source: string;
  valid: boolean;
  reason?: string;
}

export function normalizeSourceAddress(raw: string): SourceInfo {
  const trimmed = raw.trim().toLowerCase();
  const parts = trimmed.split("/");
  if (parts.length === 2) {
    const [namespace, type] = parts;
    if (!PART_RE.test(namespace) || !PART_RE.test(type)) {
      return {
        source: trimmed,
        valid: false,
        reason: "namespace and provider type must match [A-Za-z0-9_-]+",
      };
    }
    return { source: `${DEFAULT_REGISTRY}/${namespace}/${type}`, valid: true };
  }
  if (parts.length === 3) {
    const [host, namespace, type] = parts;
    const hostIsValid = HOST_RE.test(host) || host === "localhost";
    if (!hostIsValid || !PART_RE.test(namespace) || !PART_RE.test(type)) {
      return {
        source: trimmed,
        valid: false,
        reason: "expected host.tld/namespace/type with valid host and name parts",
      };
    }
    return { source: trimmed, valid: true };
  }
  return {
    source: trimmed,
    valid: false,
    reason: "expected namespace/type or host/namespace/type",
  };
}

interface ConstraintAnalysis {
  pinned: boolean;
  finding?: { severity: Severity; code: string; message: string };
}

export function analyzeConstraints(raw: string | null): ConstraintAnalysis {
  if (raw === null || raw.trim() === "") {
    return {
      pinned: false,
      finding: {
        severity: "high",
        code: "UNPINNED",
        message:
          "No constraints attribute in the lockfile; the next terraform init can select a version outside any pin.",
      },
    };
  }

  const tokens = raw
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  if (tokens.length === 0) {
    return {
      pinned: false,
      finding: {
        severity: "high",
        code: "UNPINNED",
        message: "The constraints attribute is empty; no version range is recorded.",
      },
    };
  }

  const invalid = tokens.filter((token) => !CONSTRAINT_TOKEN_RE.test(token));
  if (invalid.length > 0) {
    return {
      pinned: false,
      finding: {
        severity: "medium",
        code: "INVALID_CONSTRAINT",
        message: `Unrecognized constraint token${invalid.length === 1 ? "" : "s"}: ${invalid.join(", ")}.`,
      },
    };
  }

  const bounded = tokens.some((token) => /^(=|~>|<=|<)/.test(token));
  if (!bounded) {
    return {
      pinned: false,
      finding: {
        severity: "medium",
        code: "UNBOUNDED_CONSTRAINT",
        message: `Constraint "${raw.trim()}" has no upper bound, so a newer release can be selected on the next init.`,
      },
    };
  }

  return { pinned: true };
}

export function analyzeHashes(hashes: string[]): {
  summary: HashSummary;
  findings: Array<{ severity: Severity; code: string; message: string }>;
} {
  const summary: HashSummary = {
    total: hashes.length,
    h1: 0,
    zh: 0,
    other: 0,
    invalid: 0,
    duplicates: 0,
  };
  const seen = new Set<string>();

  for (const raw of hashes) {
    const value = raw.trim();
    if (seen.has(value)) summary.duplicates += 1;
    seen.add(value);

    if (value.startsWith("h1:")) {
      if (HASH_H1_RE.test(value)) summary.h1 += 1;
      else summary.invalid += 1;
    } else if (value.startsWith("zh:")) {
      if (HASH_ZH_RE.test(value)) summary.zh += 1;
      else summary.invalid += 1;
    } else {
      summary.other += 1;
    }
  }

  const findings: Array<{ severity: Severity; code: string; message: string }> = [];
  if (summary.total === 0) {
    findings.push({
      severity: "high",
      code: "MISSING_HASHES",
      message: "No hashes recorded; terraform init would trust the registry without a checksum.",
    });
  } else {
    if (summary.h1 === 0) {
      findings.push({
        severity: "high",
        code: "MISSING_H1_HASH",
        message:
          "No platform-independent h1: hash is recorded; other platforms will fail verification or rewrite the lockfile.",
      });
    }
    if (summary.invalid > 0) {
      findings.push({
        severity: "high",
        code: "INVALID_HASH",
        message: `${summary.invalid} hash entr${summary.invalid === 1 ? "y is" : "ies are"} malformed (h1: needs 43 base64 chars plus "="; zh: needs 64 hex chars).`,
      });
    }
    if (summary.other > 0) {
      findings.push({
        severity: "medium",
        code: "UNSUPPORTED_HASH",
        message: `${summary.other} hash entr${summary.other === 1 ? "y uses" : "ies use"} an unknown scheme; only h1: and zh: are recognized.`,
      });
    }
    if (summary.duplicates > 0) {
      findings.push({
        severity: "medium",
        code: "DUPLICATE_HASH",
        message: `${summary.duplicates} duplicate hash entr${summary.duplicates === 1 ? "y" : "ies"}; remove the repeats to keep diffs clean.`,
      });
    }
  }

  return { summary, findings };
}

export interface ReleaseDatesResult {
  ok: true;
  dates: Map<string, string>;
  entries: number;
}

export interface ReleaseDatesFailure {
  ok: false;
  error: string;
  line?: number;
}

function releaseKey(source: string, version: string): string {
  return `${source}@${version}`;
}

function addReleaseEntry(
  map: Map<string, string>,
  sourceRaw: string,
  versionRaw: string,
  dateRaw: string,
  line?: number,
): ReleaseDatesFailure | null {
  const sourceInfo = normalizeSourceAddress(sourceRaw);
  if (!sourceInfo.valid) {
    return {
      ok: false,
      error: `Invalid provider source "${sourceRaw}" in release dates: ${sourceInfo.reason}.`,
      line,
    };
  }
  const version = versionRaw.trim().replace(/^v/, "");
  if (!VERSION_RE.test(version)) {
    return {
      ok: false,
      error: `Invalid version "${versionRaw}" in release dates.`,
      line,
    };
  }
  const date = dateRaw.trim();
  if (!isValidIsoDate(date)) {
    return {
      ok: false,
      error: `Invalid date "${dateRaw}" in release dates; use YYYY-MM-DD.`,
      line,
    };
  }
  map.set(releaseKey(sourceInfo.source, version), date);
  return null;
}

export function parseReleaseDates(
  text: string | null | undefined,
): ReleaseDatesResult | ReleaseDatesFailure {
  const map = new Map<string, string>();
  if (!text || !text.trim()) return { ok: true, dates: map, entries: 0 };

  const trimmed = text.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch (error) {
      return {
        ok: false,
        error: `Release dates JSON could not be parsed: ${error instanceof Error ? error.message : "invalid JSON"}.`,
      };
    }

    if (Array.isArray(parsed)) {
      for (let i = 0; i < parsed.length; i++) {
        const item = parsed[i] as Record<string, unknown> | null;
        if (!item || typeof item !== "object") {
          return { ok: false, error: `Release dates array item ${i} must be an object.` };
        }
        const { source, version, date } = item;
        if (typeof source !== "string" || typeof version !== "string" || typeof date !== "string") {
          return {
            ok: false,
            error: `Release dates array item ${i} needs string source, version, and date fields.`,
          };
        }
        const failure = addReleaseEntry(map, source, version, date);
        if (failure) return failure;
      }
      return { ok: true, dates: map, entries: map.size };
    }

    if (parsed && typeof parsed === "object") {
      for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
        if (typeof value !== "string") {
          return { ok: false, error: `Release date for "${key}" must be a YYYY-MM-DD string.` };
        }
        const at = key.lastIndexOf("@");
        if (at <= 0 || at === key.length - 1) {
          return {
            ok: false,
            error: `Release date key "${key}" must use the form source@version.`,
          };
        }
        const failure = addReleaseEntry(map, key.slice(0, at), key.slice(at + 1), value);
        if (failure) return failure;
      }
      return { ok: true, dates: map, entries: map.size };
    }

    return { ok: false, error: "Release dates JSON must be an object or an array." };
  }

  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const withoutComment = lines[i].replace(/\s+#.*$/, "").trim();
    if (!withoutComment || withoutComment.startsWith("#")) continue;
    const parts = withoutComment.split(/\s+/);
    let sourceRaw: string;
    let versionRaw: string;
    let dateRaw: string;
    if (parts.length === 2 && parts[0].includes("@")) {
      const at = parts[0].lastIndexOf("@");
      sourceRaw = parts[0].slice(0, at);
      versionRaw = parts[0].slice(at + 1);
      dateRaw = parts[1];
    } else if (parts.length === 3) {
      sourceRaw = parts[0];
      versionRaw = parts[1];
      dateRaw = parts[2];
    } else {
      return {
        ok: false,
        error: `Release dates line ${i + 1}: use "source@version YYYY-MM-DD" or "source version YYYY-MM-DD".`,
        line: i + 1,
      };
    }
    const failure = addReleaseEntry(map, sourceRaw, versionRaw, dateRaw, i + 1);
    if (failure) return failure;
  }

  return { ok: true, dates: map, entries: map.size };
}

function failure(error: string, line?: number, column?: number): AuditFailure {
  const result: AuditFailure = { ok: false, error };
  if (line !== undefined) result.line = line;
  if (column !== undefined) result.column = column;
  return result;
}

export function auditLockfile(lockfile: string, options: AuditOptions = {}): AuditResult {
  if (lockfile.length > MAX_INPUT_CHARS) {
    return failure(
      `Lockfile is too large (${lockfile.length.toLocaleString("en-US")} chars). The limit is ${MAX_INPUT_CHARS.toLocaleString("en-US")} chars.`,
    );
  }
  if (!lockfile.trim()) {
    return failure("Paste a .terraform.lock.hcl file to audit.");
  }

  const cutoffRaw = (options.cutoffDate ?? "").trim();
  let cutoffDate: string | null = null;
  if (cutoffRaw) {
    if (!isValidIsoDate(cutoffRaw)) {
      return failure(`Cutoff date "${cutoffRaw}" is not a valid YYYY-MM-DD date.`);
    }
    cutoffDate = cutoffRaw;
  }

  const releaseParsed = parseReleaseDates(options.releaseDatesText);
  if (!releaseParsed.ok) {
    return failure(releaseParsed.error, releaseParsed.line);
  }

  let rawProviders: RawProvider[];
  try {
    rawProviders = parseLockfileBlocks(lockfile);
  } catch (error) {
    if (error instanceof ParseError) {
      return failure(error.message, error.line, error.column);
    }
    return failure(error instanceof Error ? error.message : "Could not parse the lockfile.");
  }

  if (rawProviders.length === 0) {
    return failure(
      'No provider blocks found. Expected blocks like provider "registry.terraform.io/hashicorp/aws" { ... }.',
    );
  }

  const providers: ProviderAudit[] = [];
  const allFindings: Finding[] = [];
  const notes: string[] = [];
  const seenSources = new Map<string, number>();
  let metadataMissingNoted = false;

  for (const raw of rawProviders) {
    const sourceInfo = normalizeSourceAddress(raw.source);
    const source = sourceInfo.source;
    const findings: Finding[] = [];
    const add = (severity: Severity, code: string, message: string) => {
      findings.push({ severity, code, provider: source, message });
    };

    if (!sourceInfo.valid) {
      add(
        "high",
        "INVALID_PROVIDER_ADDRESS",
        `Invalid provider source address: ${sourceInfo.reason}.`,
      );
    }

    const priorIndex = seenSources.get(source);
    if (priorIndex !== undefined) {
      add(
        "high",
        "DUPLICATE_PROVIDER",
        `Duplicate provider block for ${source}; the first block starts at line ${priorIndex}.`,
      );
    } else {
      seenSources.set(source, raw.line);
    }

    if (raw.duplicateAttributes.length > 0) {
      add(
        "medium",
        "DUPLICATE_ATTRIBUTE",
        `Attribute ${raw.duplicateAttributes.join(", ")} is declared more than once; only the first value was audited.`,
      );
    }
    if (raw.extraAttributes.length > 0) {
      add(
        "info",
        "UNKNOWN_ATTRIBUTE",
        `Ignored unknown attribute${raw.extraAttributes.length === 1 ? "" : "s"}: ${raw.extraAttributes.join(", ")}.`,
      );
    }

    let version: string | null = null;
    if (raw.version === null || raw.version.trim() === "") {
      add("high", "MISSING_VERSION", "No version attribute is recorded for this provider.");
    } else {
      const trimmedVersion = raw.version.trim();
      if (!VERSION_RE.test(trimmedVersion)) {
        add(
          "high",
          "INVALID_VERSION",
          `Version "${trimmedVersion}" is not a valid semantic version.`,
        );
      } else {
        version = trimmedVersion;
      }
    }

    const constraintAnalysis = analyzeConstraints(raw.constraints);
    if (constraintAnalysis.finding) {
      add(
        constraintAnalysis.finding.severity,
        constraintAnalysis.finding.code,
        constraintAnalysis.finding.message,
      );
    }

    const hashAnalysis = analyzeHashes(raw.hashes);
    for (const hashFinding of hashAnalysis.findings) {
      add(hashFinding.severity, hashFinding.code, hashFinding.message);
    }

    let releaseDate: string | null = null;
    let releaseStatus: ReleaseStatus = "not-checked";
    const key = version ? releaseKey(source, version) : null;
    if (key && releaseParsed.dates.has(key)) {
      releaseDate = releaseParsed.dates.get(key) ?? null;
    }

    if (cutoffDate) {
      if (releaseDate && version) {
        if (releaseDate > cutoffDate) {
          releaseStatus = "post-cutoff";
          add(
            "high",
            "POST_CUTOFF_RELEASE",
            `${source} ${version} was released on ${releaseDate}, after the ${cutoffDate} cutoff.`,
          );
        } else {
          releaseStatus = "on-or-before-cutoff";
        }
      } else if (version) {
        releaseStatus = "unknown";
        add(
          "info",
          "RELEASE_DATE_UNKNOWN",
          `No release date supplied for ${source} ${version}; add it to the release dates to compare against the ${cutoffDate} cutoff.`,
        );
        metadataMissingNoted = true;
      } else {
        releaseStatus = "unknown";
      }
    }

    providers.push({
      source,
      version,
      constraints: raw.constraints,
      pinned: constraintAnalysis.pinned,
      releaseDate,
      releaseStatus,
      hashes: hashAnalysis.summary,
      findings,
    });
    allFindings.push(...findings);
  }

  const severityOrder: Record<Severity, number> = { high: 0, medium: 1, info: 2 };
  allFindings.sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity]);

  const summary: AuditSummary = {
    providers: providers.length,
    pinned: providers.filter((provider) => provider.pinned).length,
    unpinned: providers.filter((provider) => !provider.pinned).length,
    postCutoff: providers.filter((provider) => provider.releaseStatus === "post-cutoff").length,
    hashIssueProviders: providers.filter((provider) =>
      provider.findings.some((finding) =>
        [
          "MISSING_HASHES",
          "MISSING_H1_HASH",
          "INVALID_HASH",
          "UNSUPPORTED_HASH",
          "DUPLICATE_HASH",
        ].includes(finding.code),
      ),
    ).length,
    high: allFindings.filter((finding) => finding.severity === "high").length,
    medium: allFindings.filter((finding) => finding.severity === "medium").length,
    info: allFindings.filter((finding) => finding.severity === "info").length,
  };

  const verdict: Verdict =
    summary.high > 0 ? "fail" : summary.medium > 0 || summary.info > 0 ? "review" : "pass";

  notes.push(
    "The audit parses the lockfile in this tab and does not call the Terraform Registry; release dates come only from the metadata you paste.",
  );
  if (cutoffDate && releaseParsed.entries > 0) {
    notes.push(
      `Compared ${releaseParsed.entries} supplied release date${releaseParsed.entries === 1 ? "" : "s"} against the ${cutoffDate} cutoff.`,
    );
  }
  if (cutoffDate && metadataMissingNoted) {
    notes.push(
      "Providers without a supplied release date are marked RELEASE_DATE_UNKNOWN instead of being assumed safe.",
    );
  }
  if (!cutoffDate) {
    notes.push("No cutoff date was set, so release-date checks were skipped.");
  }

  return {
    ok: true,
    cutoffDate,
    verdict,
    summary,
    findings: allFindings,
    providers,
    notes,
  };
}

export const SAMPLE_LOCKFILE = `# This file is maintained automatically by "terraform init".
# Manual edits may be lost in future updates.

provider "registry.terraform.io/hashicorp/aws" {
  version     = "5.84.0"
  constraints = "~> 5.0"
  hashes = [
    "h1:${"A".repeat(43)}=",
    "zh:${"a".repeat(64)}",
  ]
}

provider "registry.terraform.io/hashicorp/null" {
  version = "3.2.4"
  hashes = [
    "zh:${"b".repeat(64)}",
  ]
}

provider "registry.terraform.io/hashicorp/random" {
  version     = "3.7.2"
  constraints = ">= 3.0"
  hashes = [
    "h1:${"B".repeat(43)}=",
    "zh:${"c".repeat(64)}",
  ]
}
`;

export const SAMPLE_RELEASE_DATES = `# provider@version release-date
registry.terraform.io/hashicorp/aws@5.84.0 2026-11-18
registry.terraform.io/hashicorp/null@3.2.4 2026-12-10
registry.terraform.io/hashicorp/random@3.7.2 2026-12-12`;
