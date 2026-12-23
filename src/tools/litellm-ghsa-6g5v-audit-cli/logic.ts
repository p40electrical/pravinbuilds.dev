/**
 * Pure audit, script generator, WAF rule generator, and rotation checklist for
 * the five LiteLLM proxy advisories published on 18 December 2026.
 * Zero React, DOM, or network imports, so the same code runs in unit tests,
 * the browser page, and the MCP adapter.
 */

export type Severity = "critical" | "high" | "medium" | "low" | "info" | "ok";

export interface SemVer {
  major: number;
  minor: number;
  patch: number;
}

export interface VersionRange {
  gte?: string;
  lt?: string;
}

export interface Advisory {
  ghsa: string;
  code: string;
  cvss: number;
  severity: "critical" | "high";
  cwe: string;
  title: string;
  prerequisite: string;
  impact: string;
  affected: VersionRange[];
  fixed: string[];
  mitigation: string;
}

export const MAX_INPUT_BYTES = 131_072;
export const MAX_FILES = 24;
export const MAX_LINE_LENGTH = 2_000;
export const ADVISORY_SET = "litellm-2026-12-18";
export const LATEST_FIXED_VERSION = "1.114.1";
export const FIXED_RELEASES = ["1.108.33", "1.112.9", "1.113.7", "1.114.1"] as const;

const BRANCH_RANGES: VersionRange[] = [
  { lt: "1.108.33" },
  { gte: "1.109.0", lt: "1.112.9" },
  { gte: "1.113.0", lt: "1.113.7" },
  { gte: "1.114.0", lt: "1.114.1" },
];

const RELEASE_NOTES =
  "Upgrade to a fixed release (1.114.1, 1.113.7, 1.112.9, or 1.108.33 for the 1.108 line).";

export const ADVISORIES: readonly Advisory[] = [
  {
    ghsa: "GHSA-6g5v-v6mm-qqfv",
    code: "GHSA_6G5V_V6MM",
    cvss: 9.9,
    severity: "critical",
    cwe: "CWE-436",
    title:
      "Mixed-case form Content-Type header bypasses request body checks and exposes provider keys and proxy environment variables",
    prerequisite: "Any valid virtual key, including one limited to a single model",
    impact:
      "Provider API key theft, SSRF to internal hosts, and read of LITELLM_MASTER_KEY, DATABASE_URL, and cloud credentials from the proxy environment",
    affected: BRANCH_RANGES,
    fixed: [...FIXED_RELEASES],
    mitigation:
      "Upgrade, remove general_settings.parse_request_body_like_route (or set it to true), and reject mixed-case Content-Type headers at the reverse proxy or load balancer.",
  },
  {
    ghsa: "GHSA-pr9m-xfj5-j534",
    code: "GHSA_PR9M_XFJ5",
    cvss: 9.8,
    severity: "critical",
    cwe: "CWE-288, CWE-943",
    title: "Unauthenticated route into spend-log injection that can create a proxy_admin",
    prerequisite: "No credentials; database configured",
    impact: "Unauthenticated path into the same spend-log injection step as GHSA-w3rf-r5cc-8jcg",
    affected: [{ lt: "1.108.21" }, { gte: "1.109.0", lt: "1.111.1" }],
    fixed: ["1.108.21", "1.111.1"],
    mitigation:
      "Upgrade to 1.108.33, 1.112.9, 1.113.7, or 1.114.1 (all include the 1.108.21 and 1.111.1 fixes).",
  },
  {
    ghsa: "GHSA-w3rf-r5cc-8jcg",
    code: "GHSA_W3RF_R5CC",
    cvss: 8.8,
    severity: "high",
    cwe: "CWE-943, CWE-502",
    title:
      "Authenticated spend-log injection creates a proxy_admin; custom_code guardrails allow container command execution",
    prerequisite: "Any valid virtual key; database configured; default spend and error logging",
    impact: "proxy_admin creation followed by command execution through a custom_code guardrail",
    affected: BRANCH_RANGES,
    fixed: [...FIXED_RELEASES],
    mitigation:
      "Upgrade, remove custom_code guardrails, restrict network access to the proxy, and review for unexpected proxy_admin accounts.",
  },
  {
    ghsa: "GHSA-9wxp-g93x-vmcv",
    code: "GHSA_9WXP_G93X",
    cvss: 8.2,
    severity: "high",
    cwe: "CWE-20, CWE-306, CWE-841",
    title:
      "Forged guardrail spend on failed requests; gateway-wide budget denial of service when max_budget is set",
    prerequisite: "No credentials; database configured",
    impact: "Forged spend entries and gateway-wide denial of service on keys with max_budget",
    affected: BRANCH_RANGES,
    fixed: [...FIXED_RELEASES],
    mitigation: "Upgrade and check spend logs for unexplained guardrail cost entries.",
  },
  {
    ghsa: "GHSA-p8hg-wgxh-3m7x",
    code: "GHSA_P8HG_WGXH",
    cvss: 7.5,
    severity: "high",
    cwe: "CWE-918, CWE-200",
    title:
      "Unchecked OAuth MCP discovery endpoints enable SSRF to internal hosts and cloud metadata",
    prerequisite:
      "An OAuth MCP server using discovery that the attacker operates or has compromised",
    impact: "SSRF to internal hosts and cloud instance metadata with readable responses",
    affected: BRANCH_RANGES,
    fixed: [...FIXED_RELEASES],
    mitigation:
      "Upgrade, pin or allowlist MCP OAuth endpoints, and block egress to 169.254.169.254 from the proxy.",
  },
];

const SEVERITY_RANK: Record<Severity, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
  info: 4,
  ok: 5,
};

export interface Finding {
  code: string;
  severity: Severity;
  file: string;
  line: number | null;
  message: string;
  evidence: string;
  nextStep: string;
}

export interface AuditStats {
  files: number;
  configFiles: number;
  versions: number;
  critical: number;
  high: number;
  medium: number;
  low: number;
  info: number;
  ok: number;
  findings: number;
}

export interface AuditStatus {
  status: "action-required" | "review" | "pass";
  label: string;
}

export interface VersionDecl {
  file: string;
  line: number;
  evidence: string;
  pinned: boolean;
  exact: SemVer | null;
  rawVersion: string;
  interval: AllowedInterval;
  specText: string;
  specError: string | null;
}

export interface VersionSummary {
  file: string;
  line: number;
  spec: string;
  affected: string[];
}

export interface AuditReportJson {
  tool: string;
  schemaVersion: number;
  advisorySet: string;
  status: AuditStatus["status"];
  stats: AuditStats;
  files: Array<{ name: string; kind: FileKind }>;
  versions: VersionSummary[];
  findings: Finding[];
  advisories: Array<{
    ghsa: string;
    cvss: number;
    severity: string;
    affected: VersionRange[];
    fixed: string[];
  }>;
}

export interface AuditBundle {
  ok: boolean;
  error: string | null;
  findings: Finding[];
  stats: AuditStats;
  status: AuditStatus;
  files: Array<{ name: string; kind: FileKind }>;
  versions: VersionSummary[];
  reportText: string;
  jsonText: string;
  cliScript: string;
  wafRules: string;
  rotationChecklist: string;
}

// ---------------------------------------------------------------------------
// Semver helpers
// ---------------------------------------------------------------------------

const SEMVER_RE = /^v?(\d{1,6})\.(\d{1,6})\.(\d{1,6})(?:[.\-+][0-9A-Za-z][0-9A-Za-z.\-+]{0,40})?$/;

export function parseSemVer(input: string): SemVer | null {
  const match = SEMVER_RE.exec(input.trim());
  if (!match) return null;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);
  if (
    !Number.isSafeInteger(major) ||
    !Number.isSafeInteger(minor) ||
    !Number.isSafeInteger(patch)
  ) {
    return null;
  }
  return { major, minor, patch };
}

export function compareSemVer(a: SemVer, b: SemVer): number {
  if (a.major !== b.major) return a.major < b.major ? -1 : 1;
  if (a.minor !== b.minor) return a.minor < b.minor ? -1 : 1;
  if (a.patch !== b.patch) return a.patch < b.patch ? -1 : 1;
  return 0;
}

export function formatSemVer(v: SemVer): string {
  return `${v.major}.${v.minor}.${v.patch}`;
}

function matchesRange(v: SemVer, range: VersionRange): boolean {
  if (range.gte) {
    const lower = parseSemVer(range.gte);
    if (lower && compareSemVer(v, lower) < 0) return false;
  }
  if (range.lt) {
    const upper = parseSemVer(range.lt);
    if (upper && compareSemVer(v, upper) >= 0) return false;
  }
  return true;
}

export function isAffected(v: SemVer, advisory: Advisory): boolean {
  return advisory.affected.some((range) => matchesRange(v, range));
}

export interface AllowedInterval {
  min?: SemVer;
  minInclusive: boolean;
  max?: SemVer;
  maxInclusive: boolean;
  any: boolean;
}

export function anyInterval(): AllowedInterval {
  return { minInclusive: true, maxInclusive: true, any: true };
}

export function exactInterval(v: SemVer): AllowedInterval {
  return {
    min: v,
    minInclusive: true,
    max: v,
    maxInclusive: true,
    any: false,
  };
}

function raiseMin(interval: AllowedInterval, v: SemVer, inclusive: boolean): void {
  interval.any = false;
  if (!interval.min) {
    interval.min = v;
    interval.minInclusive = inclusive;
    return;
  }
  const cmp = compareSemVer(v, interval.min);
  if (cmp > 0) {
    interval.min = v;
    interval.minInclusive = inclusive;
  } else if (cmp === 0) {
    interval.minInclusive = interval.minInclusive && inclusive;
  }
}

function lowerMax(interval: AllowedInterval, v: SemVer, inclusive: boolean): void {
  interval.any = false;
  if (!interval.max) {
    interval.max = v;
    interval.maxInclusive = inclusive;
    return;
  }
  const cmp = compareSemVer(v, interval.max);
  if (cmp < 0) {
    interval.max = v;
    interval.maxInclusive = inclusive;
  } else if (cmp === 0) {
    interval.maxInclusive = interval.maxInclusive && inclusive;
  }
}

export interface ParsedSpecifier {
  interval: AllowedInterval;
  exact: SemVer | null;
  error: string | null;
}

export function parseSpecifier(raw: string): ParsedSpecifier {
  const text = raw.trim();
  if (!text || text === "*" || text.toLowerCase() === "latest") {
    return { interval: anyInterval(), exact: null, error: null };
  }

  // Poetry caret and tilde ranges.
  if (text.startsWith("^") || (text.startsWith("~") && !text.startsWith("~="))) {
    const v = parseSemVer(text.slice(1));
    if (!v) {
      return {
        interval: anyInterval(),
        exact: null,
        error: `Cannot parse version "${text.slice(0, 40)}".`,
      };
    }
    const interval = anyInterval();
    raiseMin(interval, v, true);
    if (text.startsWith("^")) {
      const upper: SemVer =
        v.major > 0
          ? { major: v.major + 1, minor: 0, patch: 0 }
          : { major: 0, minor: v.minor + 1, patch: 0 };
      lowerMax(interval, upper, false);
    } else {
      lowerMax(interval, { major: v.major, minor: v.minor + 1, patch: 0 }, false);
    }
    return { interval, exact: null, error: null };
  }

  const interval = anyInterval();
  let exact: SemVer | null = null;
  const tokens = text
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  if (tokens.length === 0) {
    return { interval: anyInterval(), exact: null, error: null };
  }

  for (const token of tokens) {
    const match = /^(===|==|~=|>=|<=|!=|>|<|=)?\s*(.+)$/.exec(token);
    if (!match) {
      return {
        interval: anyInterval(),
        exact: null,
        error: `Cannot parse version specifier "${token.slice(0, 40)}".`,
      };
    }
    const op = match[1] ?? "==";
    const versionText = match[2].trim();
    const v = parseSemVer(versionText);
    if (!v) {
      return {
        interval: anyInterval(),
        exact: null,
        error: `Cannot parse version "${versionText.slice(0, 40)}".`,
      };
    }
    if (op === "===" || op === "==" || op === "=") {
      exact = v;
      raiseMin(interval, v, true);
      lowerMax(interval, v, true);
    } else if (op === ">=") {
      raiseMin(interval, v, true);
    } else if (op === ">") {
      raiseMin(interval, v, false);
    } else if (op === "<=") {
      lowerMax(interval, v, true);
    } else if (op === "<") {
      lowerMax(interval, v, false);
    } else if (op === "~=") {
      raiseMin(interval, v, true);
      lowerMax(interval, { major: v.major, minor: v.minor + 1, patch: 0 }, false);
    }
    // "!=" is ignored: it excludes one version but leaves affected ones possible.
  }

  return { interval, exact, error: null };
}

export function intervalOverlapsAffected(
  interval: AllowedInterval,
  ranges: readonly VersionRange[],
): boolean {
  if (interval.any) return true;
  return ranges.some((range) => {
    if (range.gte) {
      const lower = parseSemVer(range.gte);
      if (lower && interval.max) {
        const cmp = compareSemVer(interval.max, lower);
        if (cmp < 0) return false;
        if (cmp === 0 && !interval.maxInclusive) return false;
      }
    }
    if (range.lt) {
      const upper = parseSemVer(range.lt);
      if (upper && interval.min) {
        const cmp = compareSemVer(interval.min, upper);
        if (cmp >= 0) return false;
      }
    }
    return true;
  });
}

// ---------------------------------------------------------------------------
// Deployment file parsing
// ---------------------------------------------------------------------------

export type FileKind =
  | "requirements"
  | "pyproject"
  | "dockerfile"
  | "compose"
  | "config"
  | "generic";

export interface DeployFile {
  name: string;
  kind: FileKind;
  lines: string[];
}

const FILE_HEADER_RE = /^\s*(?:#+|={2,})\s*file:\s*(.+?)\s*(?:={2,})?\s*$/i;

export function detectKind(name: string): FileKind {
  const base = name.toLowerCase().split(/[\\/]/).pop() ?? name.toLowerCase();
  if (base === "pyproject.toml") return "pyproject";
  if (/^(docker-)?compose.*\.ya?ml$/.test(base) || /compose.*\.ya?ml$/.test(base)) {
    return "compose";
  }
  if (base === "dockerfile" || base.startsWith("dockerfile.") || base.endsWith(".dockerfile")) {
    return "dockerfile";
  }
  if (/^(requirements|constraints)[^/]*\.(txt|in)$/.test(base)) return "requirements";
  if (base.endsWith(".yaml") || base.endsWith(".yml")) return "config";
  return "generic";
}

function sniffKind(content: string): FileKind {
  if (/^\s*FROM\s+\S+/m.test(content)) return "dockerfile";
  if (/^\s*services\s*:/m.test(content) && /litellm/i.test(content)) return "compose";
  if (/^\s*(general_settings|model_list|litellm_settings)\s*:/m.test(content)) return "config";
  if (/^\s*litellm(?:\[[^\]]*\])?\s*(==|>=|<=|~=|>|<)/im.test(content)) return "requirements";
  return "generic";
}

function cleanFileName(raw: string): string {
  let visible = "";
  for (const char of raw) {
    const code = char.charCodeAt(0);
    if (code >= 32 && code !== 127) visible += char;
  }
  const trimmed = visible.trim().replace(/^\.\//, "");
  return (trimmed || "pasted.txt").slice(0, 120);
}

export interface ParsedFiles {
  files: DeployFile[];
  error: string | null;
}

export function parseDeployFiles(input: string): ParsedFiles {
  const normalized = input.replace(/\r\n?/g, "\n");
  const rawLines = normalized.split("\n");
  const files: DeployFile[] = [];
  let current: DeployFile | null = null;

  const pushCurrent = () => {
    if (!current) return;
    // Trim leading and trailing blank lines but keep internal line numbers stable.
    files.push(current);
    current = null;
  };

  for (const rawLine of rawLines) {
    const header = FILE_HEADER_RE.exec(rawLine);
    if (header) {
      pushCurrent();
      if (files.length >= MAX_FILES) {
        return {
          files: [],
          error: `Too many file sections (limit ${MAX_FILES}). Split the deployment into smaller runs.`,
        };
      }
      const name = cleanFileName(header[1]);
      const kind = detectKind(name);
      current = { name, kind: kind === "generic" ? "generic" : kind, lines: [] };
      continue;
    }
    const line = rawLine.length > MAX_LINE_LENGTH ? rawLine.slice(0, MAX_LINE_LENGTH) : rawLine;
    if (!current) {
      if (!line.trim()) continue;
      current = { name: "pasted.txt", kind: "generic", lines: [] };
    }
    current.lines.push(line);
  }
  pushCurrent();

  for (const file of files) {
    const content = file.lines.join("\n");
    if (file.kind === "generic") {
      file.kind = sniffKind(content);
    }
    // Generic fallback: sniffed kinds can still be checked by all extractors.
  }

  if (files.length === 0) {
    return {
      files: [],
      error: "Paste at least one LiteLLM deployment file or click Load Example.",
    };
  }
  return { files, error: null };
}

// ---------------------------------------------------------------------------
// Secret redaction for evidence lines
// ---------------------------------------------------------------------------

export function redactSensitive(line: string): string {
  let out = line.slice(0, 200);
  out = out.replace(/sk-[A-Za-z0-9_-]{6,}/g, "sk-***");
  out = out.replace(/(\/\/[^/\s:@]{1,40}):[^@\s/]{1,80}@/g, "$1:***@");
  out = out.replace(
    /\b(master_key|api_key|secret|password|token|database_url|authorization)(\s*[:=]\s*)(\S+)/gi,
    "$1$2<redacted>",
  );
  return out.trim();
}

// ---------------------------------------------------------------------------
// Version extraction
// ---------------------------------------------------------------------------

const REQ_LINE_RE = /^\s*litellm(?:\[[^\]]{0,80}\])?(?=\s|$|[<>=!~@;#])\s*(.*)$/i;
const PIP_PIN_RE =
  /\blitellm(?:\[[^\]]{0,80}\])?\s*==\s*v?(\d{1,6}\.\d{1,6}\.\d{1,6}(?:[.\-+][0-9A-Za-z][0-9A-Za-z.\-+]{0,40})?)/i;
const IMAGE_RE =
  /(?:ghcr\.io\/berriai\/litellm|litellm\/litellm|docker\.litellm\.ai\/berriai\/litellm|berriai\/litellm)[^\s"']{0,60}?:[^\s"']{0,40}?v?(\d{1,6}\.\d{1,6}\.\d{1,6})/i;
const ARG_RE = /\bLITELLM_VERSION\s*[:=]\s*["']?v?(\d{1,6}\.\d{1,6}\.\d{1,6})/i;
const PYPROJECT_ARRAY_RE = /["']\s*litellm(?:\[[^\]]{0,80}\])?\s*([<>=!~^][^"']{0,60})?\s*["']/i;
const PYPROJECT_POETRY_RE =
  /^\s*litellm(?:\[[^\]]{0,80}\])?\s*=\s*(?:"([^"]{1,60})"|\{[^}]{0,120}version\s*=\s*"([^"]{1,60})"[^}]{0,80}\})/i;

function declFromExact(
  file: string,
  line: number,
  evidence: string,
  rawVersion: string,
): VersionDecl {
  const exact = parseSemVer(rawVersion);
  return {
    file,
    line,
    evidence: redactSensitive(evidence),
    pinned: exact !== null,
    exact,
    rawVersion,
    interval: exact ? exactInterval(exact) : anyInterval(),
    specText: `==${rawVersion}`,
    specError: exact ? null : `Cannot parse version "${rawVersion.slice(0, 40)}".`,
  };
}

function declFromSpec(file: string, line: number, evidence: string, specText: string): VersionDecl {
  const parsed = parseSpecifier(specText);
  return {
    file,
    line,
    evidence: redactSensitive(evidence),
    pinned: parsed.exact !== null && specText.trim() !== "",
    exact: parsed.exact,
    rawVersion: parsed.exact ? formatSemVer(parsed.exact) : specText.trim(),
    interval: parsed.error ? anyInterval() : parsed.interval,
    specText: specText.trim() || "(any)",
    specError: parsed.error,
  };
}

export function extractVersionDecls(file: DeployFile): VersionDecl[] {
  const decls: VersionDecl[] = [];
  const kind = file.kind;

  for (let index = 0; index < file.lines.length; index += 1) {
    const lineNumber = index + 1;
    const rawLine = file.lines[index];
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    if (kind === "requirements") {
      const match = REQ_LINE_RE.exec(rawLine);
      if (match) {
        const rest = match[1].split(";")[0].split(" #")[0].trim();
        if (!rest) {
          decls.push(declFromSpec(file.name, lineNumber, trimmed, ""));
        } else if (rest.startsWith("@")) {
          decls.push(declFromSpec(file.name, lineNumber, trimmed, ""));
        } else {
          decls.push(declFromSpec(file.name, lineNumber, trimmed, rest));
        }
      }
      continue;
    }

    if (kind === "pyproject") {
      const poetry = PYPROJECT_POETRY_RE.exec(rawLine);
      if (poetry) {
        const spec = poetry[1] ?? poetry[2] ?? "";
        decls.push(declFromSpec(file.name, lineNumber, trimmed, spec));
        continue;
      }
      const arrayMatch = PYPROJECT_ARRAY_RE.exec(rawLine);
      if (arrayMatch) {
        const spec = (arrayMatch[1] ?? "").trim();
        decls.push(declFromSpec(file.name, lineNumber, trimmed, spec));
      }
      continue;
    }

    if (kind === "dockerfile" || kind === "compose") {
      const pin = PIP_PIN_RE.exec(rawLine);
      if (pin) {
        decls.push(declFromExact(file.name, lineNumber, trimmed, pin[1]));
        continue;
      }
      const image = IMAGE_RE.exec(rawLine);
      if (image) {
        decls.push(declFromExact(file.name, lineNumber, trimmed, image[1]));
        continue;
      }
      const arg = ARG_RE.exec(rawLine);
      if (arg) {
        decls.push(declFromExact(file.name, lineNumber, trimmed, arg[1]));
      }
      continue;
    }

    if (kind === "generic") {
      const pin = PIP_PIN_RE.exec(rawLine);
      if (pin) {
        decls.push(declFromExact(file.name, lineNumber, trimmed, pin[1]));
        continue;
      }
      const image = IMAGE_RE.exec(rawLine);
      if (image) {
        decls.push(declFromExact(file.name, lineNumber, trimmed, image[1]));
        continue;
      }
      const arg = ARG_RE.exec(rawLine);
      if (arg) {
        decls.push(declFromExact(file.name, lineNumber, trimmed, arg[1]));
      }
    }
  }

  return decls;
}

function evaluateVersions(decls: VersionDecl[]): {
  findings: Finding[];
  versions: VersionSummary[];
} {
  const findings: Finding[] = [];
  const versions: VersionSummary[] = [];

  for (const decl of decls) {
    if (decl.pinned && decl.exact) {
      const affected = ADVISORIES.filter((advisory) => isAffected(decl.exact as SemVer, advisory));
      versions.push({
        file: decl.file,
        line: decl.line,
        spec: decl.specText,
        affected: affected.map((advisory) => advisory.ghsa),
      });

      if (affected.length === 0) {
        findings.push({
          code: "LITELLM_VERSION_CLEAN",
          severity: "ok",
          file: decl.file,
          line: decl.line,
          message: `litellm ${decl.rawVersion} is outside every affected range for the five 18 December 2026 advisories.`,
          evidence: decl.evidence,
          nextStep:
            "Keep general_settings.parse_request_body_like_route unset or true so the fixed body parser stays active.",
        });
        continue;
      }

      for (const advisory of affected) {
        findings.push({
          code: advisory.code,
          severity: advisory.severity,
          file: decl.file,
          line: decl.line,
          message: `litellm ${decl.rawVersion} is affected by ${advisory.ghsa} (CVSS ${advisory.cvss}): ${advisory.title}. ${RELEASE_NOTES}`,
          evidence: decl.evidence,
          nextStep: advisory.mitigation,
        });
      }
      continue;
    }

    // Range or unpinned dependency.
    const overlapping = ADVISORIES.filter((advisory) =>
      intervalOverlapsAffected(decl.interval, advisory.affected),
    );
    versions.push({
      file: decl.file,
      line: decl.line,
      spec: decl.specText,
      affected: overlapping.map((advisory) => advisory.ghsa),
    });

    if (overlapping.length === 0) {
      findings.push({
        code: "LITELLM_RANGE_CLEAN",
        severity: "ok",
        file: decl.file,
        line: decl.line,
        message: `Range "${decl.specText}" for litellm excludes all affected releases.`,
        evidence: decl.evidence,
        nextStep:
          "Keep the lower bound at or above 1.114.1 and remove parse_request_body_like_route.",
      });
      continue;
    }

    const ids = overlapping.map((advisory) => advisory.ghsa).join(", ");
    const severity: Severity = overlapping.some((advisory) => advisory.severity === "critical")
      ? "critical"
      : "high";
    findings.push({
      code: "LITELLM_RANGE_RISKY",
      severity,
      file: decl.file,
      line: decl.line,
      message: `${decl.specError ? `${decl.specError} ` : ""}Dependency spec "${decl.specText}" allows releases affected by ${ids}. ${RELEASE_NOTES}`,
      evidence: decl.evidence,
      nextStep:
        "Pin an exact fixed version (litellm==1.114.1, or 1.113.7, 1.112.9, 1.108.33 for older lines) or set a lower bound of at least 1.114.1.",
    });
  }

  return { findings, versions };
}

// ---------------------------------------------------------------------------
// Config checks
// ---------------------------------------------------------------------------

const CONFIG_LINE_RE = /^\s*([A-Za-z_][\w.-]{0,60})\s*:\s*(.*)$/;
const PLAINTEXT_MASTER_KEY_RE = /(?:sk-|Bearer\s+)[A-Za-z0-9_-]{6,}/i;
const DATABASE_KEY_RE = /^(database_url|DATABASE_URL|db_url)$/;

export function checkConfigLines(file: DeployFile): { findings: Finding[]; sawConfigKey: boolean } {
  const findings: Finding[] = [];
  let sawConfigKey = false;
  let reportedCustomCode = false;
  let reportedMcp = false;

  for (let index = 0; index < file.lines.length; index += 1) {
    const lineNumber = index + 1;
    const rawLine = file.lines[index];
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    if (/custom_code/i.test(trimmed) && !reportedCustomCode) {
      reportedCustomCode = true;
      sawConfigKey = true;
      findings.push({
        code: "CUSTOM_CODE_GUARDRAIL",
        severity: "high",
        file: file.name,
        line: lineNumber,
        message:
          "custom_code guardrail is configured. GHSA-w3rf-r5cc-8jcg reaches container command execution through custom_code guardrails after proxy_admin creation.",
        evidence: redactSensitive(trimmed),
        nextStep:
          "Remove custom_code guardrails or run custom logic outside the proxy, upgrade litellm, and restrict who can reach the admin API.",
      });
      continue;
    }

    const match = CONFIG_LINE_RE.exec(rawLine);
    if (!match) continue;
    const key = match[1];
    const value = match[2].replace(/\s+#.*$/, "").trim();
    const normalizedValue = value.replace(/^["']|["']$/g, "").trim();
    const lowerValue = normalizedValue.toLowerCase();

    if (key === "parse_request_body_like_route") {
      sawConfigKey = true;
      if (lowerValue === "false") {
        findings.push({
          code: "PARSE_BODY_REGRESSION",
          severity: "critical",
          file: file.name,
          line: lineNumber,
          message:
            "general_settings.parse_request_body_like_route: false restores the old authentication body parsing and reintroduces GHSA-6g5v-v6mm-qqfv even on fixed releases.",
          evidence: redactSensitive(trimmed),
          nextStep:
            "Remove the setting or set it to true, then redeploy every proxy instance and worker.",
        });
      } else if (lowerValue === "true") {
        findings.push({
          code: "PARSE_BODY_HARDENED",
          severity: "ok",
          file: file.name,
          line: lineNumber,
          message: "parse_request_body_like_route is true, so the fixed body parser stays active.",
          evidence: redactSensitive(trimmed),
          nextStep: "You can remove the override unless another internal runbook requires it.",
        });
      } else {
        findings.push({
          code: "PARSE_BODY_INVALID",
          severity: "medium",
          file: file.name,
          line: lineNumber,
          message: `parse_request_body_like_route has an unexpected value "${normalizedValue.slice(0, 30)}". Remove it or set it to true.`,
          evidence: redactSensitive(trimmed),
          nextStep: "Remove the setting or set it to true.",
        });
      }
      continue;
    }

    if (key === "master_key") {
      sawConfigKey = true;
      const fromEnv =
        /^os\.environ\//i.test(normalizedValue) || /^\$\{?[A-Z_]+\}?$/.test(normalizedValue);
      if (fromEnv) {
        findings.push({
          code: "MASTER_KEY_ENV",
          severity: "info",
          file: file.name,
          line: lineNumber,
          message:
            "master_key is read from the environment. Rotate LITELLM_MASTER_KEY if this proxy ran an affected release.",
          evidence: redactSensitive(trimmed),
          nextStep:
            "Follow the key rotation checklist and keep the key out of config files and logs.",
        });
      } else if (PLAINTEXT_MASTER_KEY_RE.test(value) || normalizedValue.length > 0) {
        findings.push({
          code: "MASTER_KEY_PLAINTEXT",
          severity: "high",
          file: file.name,
          line: lineNumber,
          message:
            "master_key is set to a literal value in config. Anyone who reads this file or the advisory path gains full proxy admin access.",
          evidence: redactSensitive(trimmed),
          nextStep:
            "Move the master key to an environment variable (os.environ/LITELLM_MASTER_KEY) and rotate the exposed key.",
        });
      }
      continue;
    }

    if (DATABASE_KEY_RE.test(key)) {
      sawConfigKey = true;
      findings.push({
        code: "DATABASE_CONFIGURED",
        severity: "medium",
        file: file.name,
        line: lineNumber,
        message:
          "Database-backed spend logging is configured. GHSA-pr9m-xfj5-j534, GHSA-w3rf-r5cc-8jcg, and GHSA-9wxp-g93x-vmcv need a configured database.",
        evidence: redactSensitive(trimmed),
        nextStep:
          "Upgrade litellm and review spend logs for unexpected proxy_admin accounts or forged guardrail cost.",
      });
      continue;
    }

    if (key === "mcp_servers" && !reportedMcp) {
      reportedMcp = true;
      sawConfigKey = true;
      findings.push({
        code: "MCP_OAUTH_SSRF",
        severity: "medium",
        file: file.name,
        line: lineNumber,
        message:
          "mcp_servers is configured. GHSA-p8hg-wgxh-3m7x abuses OAuth MCP discovery endpoints to reach internal hosts and cloud metadata.",
        evidence: redactSensitive(trimmed),
        nextStep:
          "Upgrade litellm, allowlist MCP OAuth endpoints, and block egress to 169.254.169.254 from the proxy.",
      });
      continue;
    }

    if (key === "max_budget") {
      sawConfigKey = true;
      findings.push({
        code: "BUDGET_DOS_RISK",
        severity: "low",
        file: file.name,
        line: lineNumber,
        message:
          "max_budget is set. On unfixed releases GHSA-9wxp-g93x-vmcv can forge spend entries and exhaust gateway-wide budget.",
        evidence: redactSensitive(trimmed),
        nextStep: "Upgrade litellm and monitor spend anomalies for keys with budgets.",
      });
      continue;
    }

    if (key === "host" && /^0\.0\.0\.0(?::\d{1,5})?$/.test(normalizedValue)) {
      sawConfigKey = true;
      findings.push({
        code: "PUBLIC_LISTENER",
        severity: "low",
        file: file.name,
        line: lineNumber,
        message:
          "The proxy listens on 0.0.0.0. An unfixed instance with any virtual key is reachable from its network.",
        evidence: redactSensitive(trimmed),
        nextStep:
          "Restrict access with security groups or a private load balancer and put the Content-Type rule in front.",
      });
    }
  }

  return { findings, sawConfigKey };
}

// ---------------------------------------------------------------------------
// WAF rules, rotation checklist, CLI script
// ---------------------------------------------------------------------------

export function generateWafRules(): string {
  return [
    "# LiteLLM GHSA-6g5v-v6mm-qqfv containment: reject mixed-case Content-Type headers",
    "# The bypass used a form Content-Type such as: Content-Type: Multipart/Form-Data; boundary=x",
    "# Upgrade to a fixed release and remove parse_request_body_like_route: false first.",
    "",
    "## 1. Nginx (http context map + server location)",
    "map $http_content_type $litellm_ct_has_upper {",
    "    default 0;",
    '    "~[A-Z]" 1;',
    "}",
    "",
    "server {",
    "    listen 443 ssl;",
    "    server_name llm.example.com;",
    "",
    "    location / {",
    "        if ($litellm_ct_has_upper) {",
    "            add_header Content-Type application/json always;",
    '            return 415 \'{"error":"mixed-case Content-Type rejected"}\';',
    "        }",
    "        proxy_pass http://litellm:4000;",
    "        proxy_set_header Host $host;",
    "        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;",
    "    }",
    "}",
    "",
    "# Optional stricter mode: only allow lowercase Content-Type values.",
    "# map $http_content_type $litellm_ct_ok {",
    "#     default 0;",
    '#     "~^[a-z0-9./;= _-]+$" 1;',
    "# }",
    "",
    "## 2. AWS ALB listener rule (fixed 415 response for mixed-case Content-Type)",
    "## RegexValues on http-header requires a recent elbv2 API version; set priorities and ARNs for your listener.",
    JSON.stringify(
      {
        Priority: 10,
        Conditions: [
          {
            Field: "http-header",
            HttpHeaderConfig: {
              HttpHeaderName: "Content-Type",
              RegexValues: [".*[A-Z].*"],
            },
          },
        ],
        Actions: [
          {
            Type: "fixed-response",
            FixedResponseConfig: {
              StatusCode: "415",
              ContentType: "application/json",
              MessageBody: '{"error":"mixed-case Content-Type rejected"}',
            },
          },
        ],
      },
      null,
      2,
    ),
    "",
    "## 3. Create the rule with the AWS CLI",
    "aws elbv2 create-rule \\",
    "  --listener-arn arn:aws:elasticloadbalancing:REGION:ACCOUNT:listener/app/NAME/ID/ID \\",
    "  --priority 10 \\",
    "  --conditions 'Field=http-header,HttpHeaderConfig={HttpHeaderName=Content-Type,RegexValues=[.*[A-Z].*]}' \\",
    '  --actions \'Type=fixed-response,FixedResponseConfig={StatusCode=415,ContentType=application/json,MessageBody="{\\"error\\":\\"mixed-case Content-Type rejected\\"}"}\'',
    "",
    "## Notes",
    "- Rejecting uppercase characters in Content-Type blocks the documented bypass header (Multipart/Form-Data).",
    "- Lowercase JSON clients (application/json) keep working. Test with your own client before rollout.",
    "- A WAF rule is containment only. It does not fix GHSA-w3rf-r5cc-8jcg, GHSA-pr9m-xfj5-j534, GHSA-9wxp-g93x-vmcv, or GHSA-p8hg-wgxh-3m7x.",
  ].join("\n");
}

export function generateRotationChecklist(): string {
  return [
    "# LiteLLM 18 December 2026 advisories: key rotation and containment checklist",
    "",
    "Treat secrets as exposed when a proxy on an affected release (or with parse_request_body_like_route: false) was reachable by anyone holding a virtual key. Change the order to match your incident process.",
    "",
    "## 1. Stop the exposure",
    "- [ ] Upgrade every LiteLLM proxy, worker, and container image to 1.114.1, 1.113.7, 1.112.9, or 1.108.33 (match your release line).",
    "- [ ] Remove general_settings.parse_request_body_like_route, or set it to true, in every config.yaml and deployment overlay.",
    "- [ ] Deploy the mixed-case Content-Type rule at Nginx, ALB, or your gateway while upgrades roll out.",
    "- [ ] Restrict the proxy port to trusted networks and block egress to 169.254.169.254 (cloud metadata) from proxy containers.",
    "",
    "## 2. Rotate exposed credentials",
    "- [ ] Rotate LITELLM_MASTER_KEY. Store the new value in a secret manager or environment variable, never in config.yaml.",
    "- [ ] Re-issue virtual keys after rotating the master key, and remove keys you cannot account for.",
    "- [ ] Rotate every provider API key listed in model_list (OpenAI, Anthropic, Azure, Bedrock, and others).",
    "- [ ] Rotate the database password in DATABASE_URL.",
    "- [ ] Rotate cloud credentials or instance profile tokens reachable from the proxy environment.",
    "- [ ] Rotate any credential referenced through os.environ/... in user_config, litellm_params, or guardrail settings.",
    "",
    "## 3. Check for abuse",
    "- [ ] List proxy_admin accounts and confirm each one. GHSA-w3rf-r5cc-8jcg and GHSA-pr9m-xfj5-j534 can create proxy_admin from spend-log injection.",
    "- [ ] Review spend logs for forged guardrail cost entries and unexpected budget exhaustion (GHSA-9wxp-g93x-vmcv).",
    "- [ ] Remove custom_code guardrails. GHSA-w3rf-r5cc-8jcg reaches container command execution through them.",
    "- [ ] Review proxy and egress logs for requests to internal hosts, 169.254.169.254, or unusual provider api_base addresses.",
    "- [ ] Review MCP OAuth discovery URLs and pin or allowlist them (GHSA-p8hg-wgxh-3m7x).",
    "",
    "## 4. Verify and document",
    "- [ ] Re-run litellm_ghsa_audit.py (or this page) on requirements.txt, pyproject.toml, Dockerfile, and config.yaml. Expect zero critical and high findings.",
    "- [ ] Confirm the deployed pod or container reports a fixed version (for example: pip show litellm).",
    "- [ ] Record the upgrade time, rotated secret names (not values), and approver in the incident ticket.",
  ].join("\n");
}

function pythonAdvisoriesLiteral(): string {
  return JSON.stringify(
    ADVISORIES.map((advisory) => ({
      ghsa: advisory.ghsa,
      code: advisory.code,
      cvss: advisory.cvss,
      severity: advisory.severity,
      title: advisory.title,
      affected: advisory.affected,
      fixed: advisory.fixed,
    })),
    null,
    2,
  )
    .split("\n")
    .map((line, index) => (index === 0 ? line : `    ${line}`))
    .join("\n");
}

export function generateCliScript(): string {
  return String.raw`#!/usr/bin/env python3
"""Static auditor for the five 18 December 2026 LiteLLM proxy GHSAs.

Scans a repository or deployment directory for requirements and constraints files,
pyproject.toml, Dockerfiles, compose files, and LiteLLM config YAML.
Standard library only. No network calls. Secrets are never printed.

Exit codes: 0 = no critical or high findings, 1 = critical or high findings, 2 = usage error.
"""

import argparse
import json
import re
import sys
from pathlib import Path

SKIP_DIRS = {".git", "node_modules", ".venv", "venv", "__pycache__", "dist", "build", ".next"}
MAX_FILE_BYTES = 512 * 1024
TOOL = "litellm-ghsa-6g5v-audit-cli"

ADVISORIES = ${pythonAdvisoriesLiteral()}

REQ_RE = re.compile(r"^\s*litellm(?:\[[^\]]{0,80}\])?(?=\s|$|[<>=!~@;#])\s*(.*)$", re.IGNORECASE)
PIP_PIN_RE = re.compile(r"\blitellm(?:\[[^\]]{0,80}\])?\s*==\s*v?(\d{1,6}\.\d{1,6}\.\d{1,6})", re.IGNORECASE)
IMAGE_RE = re.compile(r"(?:ghcr\.io/berriai/litellm|litellm/litellm|docker\.litellm\.ai/berriai/litellm|berriai/litellm)[^\s\x22\x27]{0,60}?:[^\s\x22\x27]{0,40}?v?(\d{1,6}\.\d{1,6}\.\d{1,6})", re.IGNORECASE)
ARG_RE = re.compile(r"\bLITELLM_VERSION\s*[:=]\s*[\x22\x27]?v?(\d{1,6}\.\d{1,6}\.\d{1,6})", re.IGNORECASE)
PYPROJECT_PIN_RE = re.compile(r"litellm(?:\[[^\]]{0,80}\])?\s*(?:==|=)\s*[\x22\x27]?v?(\d{1,6}\.\d{1,6}\.\d{1,6})")
PYPROJECT_RANGE_RE = re.compile(r"litellm(?:\[[^\]]{0,80}\])?\s*(?:>=|<=|~=|==|\^|~|>|<)")
PYPROJECT_BARE_RE = re.compile(r"[\x22\x27]\s*litellm(?:\[[^\]]{0,80}\])?\s*[\x22\x27]")
CONFIG_LINE_RE = re.compile(r"^\s*([A-Za-z_][\w.-]{0,60})\s*:\s*(.*)$")
DATABASE_KEY_RE = re.compile(r"^(database_url|DATABASE_URL|db_url)$")
SEVERITY_RANK = {"critical": 0, "high": 1, "medium": 2, "low": 3, "info": 4, "ok": 5}


def parse_version(text):
    m = re.match(r"^v?(\d{1,6})\.(\d{1,6})\.(\d{1,6})$", text.strip())
    if not m:
        return None
    return (int(m.group(1)), int(m.group(2)), int(m.group(3)))


def in_range(version, value_range):
    lower = parse_version(value_range["gte"]) if value_range.get("gte") else None
    upper = parse_version(value_range["lt"]) if value_range.get("lt") else None
    if lower and version < lower:
        return False
    if upper and version >= upper:
        return False
    return True


def is_affected(version, advisory):
    return any(in_range(version, item) for item in advisory["affected"])


def classify(path):
    name = path.name.lower()
    if name == "pyproject.toml":
        return "pyproject"
    if name.startswith(("requirements", "constraints")) and name.endswith((".txt", ".in")):
        return "requirements"
    if name == "dockerfile" or name.startswith("dockerfile.") or name.endswith(".dockerfile"):
        return "dockerfile"
    if ("compose" in name) and name.endswith((".yml", ".yaml")):
        return "compose"
    if name.endswith((".yml", ".yaml")) and ("litellm" in name or "config" in name):
        return "config"
    return None


def spec_result(spec):
    text = spec.strip()
    if not text or text.startswith("@"):
        return ("risky", "Dependency is unpinned. Pin litellm==1.114.1.")
    m = re.match(r"^==\s*v?(\d{1,6})\.(\d{1,6})\.(\d{1,6})", text)
    if m:
        return ("exact", (int(m.group(1)), int(m.group(2)), int(m.group(3))))
    m = re.match(r"^>=\s*v?(\d{1,6})\.(\d{1,6})\.(\d{1,6})$", text)
    if m and (int(m.group(1)), int(m.group(2)), int(m.group(3))) >= (1, 114, 1):
        return ("clean", None)
    return ("risky", "Range " + text[:60] + " allows affected releases. Pin 1.114.1.")


def add(findings, severity, code, file, line, message):
    findings.append({"severity": severity, "code": code, "file": file, "line": line, "message": message})


def check_exact(findings, version, file, line, raw):
    matched = [item for item in ADVISORIES if is_affected(version, item)]
    if not matched:
        add(findings, "ok", "LITELLM_VERSION_CLEAN", file, line,
            "litellm " + raw + " is outside every affected range for the five 18 December 2026 advisories.")
        return
    for advisory in matched:
        add(findings, advisory["severity"], advisory["code"], file, line,
            "litellm " + raw + " is affected by " + advisory["ghsa"] + " (CVSS " + str(advisory["cvss"]) + "): " + advisory["title"])


def scan(root):
    findings = []
    files_scanned = 0
    config_seen = False
    for path in sorted(root.rglob("*")):
        if not path.is_file():
            continue
        if any(part in SKIP_DIRS for part in path.parts):
            continue
        kind = classify(path)
        if not kind:
            continue
        try:
            if path.stat().st_size > MAX_FILE_BYTES:
                continue
            text = path.read_text(encoding="utf-8", errors="replace")
        except OSError:
            continue
        files_scanned += 1
        rel = str(path.relative_to(root)).replace("\\", "/")
        if kind == "config":
            config_seen = True
        custom_code_seen = False
        mcp_seen = False
        for number, line in enumerate(text.splitlines(), 1):
            stripped = line.strip()
            if not stripped or stripped.startswith("#"):
                continue
            if kind == "requirements":
                m = REQ_RE.match(line)
                if not m:
                    continue
                rest = m.group(1).split(";")[0].split(" #")[0].strip()
                status, value = spec_result(rest)
                if status == "exact":
                    check_exact(findings, value, rel, number, "==" + ".".join(str(x) for x in value))
                elif status == "clean":
                    add(findings, "ok", "LITELLM_RANGE_CLEAN", rel, number,
                        "Lower bound excludes affected releases.")
                else:
                    add(findings, "high", "LITELLM_RANGE_RISKY", rel, number, value)
            elif kind == "pyproject":
                if "litellm" not in line:
                    continue
                m = PYPROJECT_PIN_RE.search(line)
                if m:
                    version = parse_version(m.group(1))
                    if version:
                        check_exact(findings, version, rel, number, m.group(1))
                elif PYPROJECT_RANGE_RE.search(line):
                    add(findings, "high", "LITELLM_RANGE_RISKY", rel, number,
                        "pyproject.toml dependency range allows affected releases. Pin litellm==1.114.1.")
                elif PYPROJECT_BARE_RE.search(line):
                    add(findings, "high", "LITELLM_RANGE_RISKY", rel, number,
                        "pyproject.toml dependency is unpinned. Pin litellm==1.114.1.")
            elif kind in ("dockerfile", "compose"):
                m = PIP_PIN_RE.search(line) or IMAGE_RE.search(line) or ARG_RE.search(line)
                if m:
                    version = parse_version(m.group(1))
                    if version:
                        check_exact(findings, version, rel, number, m.group(1))
            elif kind == "config":
                if re.search(r"custom_code", line, re.IGNORECASE) and not custom_code_seen:
                    custom_code_seen = True
                    add(findings, "high", "CUSTOM_CODE_GUARDRAIL", rel, number,
                        "custom_code guardrail configured; GHSA-w3rf-r5cc-8jcg reaches command execution through it.")
                    continue
                m = CONFIG_LINE_RE.match(line)
                if not m:
                    continue
                key = m.group(1)
                value = m.group(2).split(" #")[0].strip().strip("\"'")
                low = value.lower()
                if key == "parse_request_body_like_route":
                    if low == "false":
                        add(findings, "critical", "PARSE_BODY_REGRESSION", rel, number,
                            "parse_request_body_like_route: false reintroduces GHSA-6g5v-v6mm-qqfv on fixed releases.")
                    elif low == "true":
                        add(findings, "ok", "PARSE_BODY_HARDENED", rel, number,
                            "parse_request_body_like_route is true; fixed body parser stays active.")
                    else:
                        add(findings, "medium", "PARSE_BODY_INVALID", rel, number,
                            "Unexpected parse_request_body_like_route value. Remove it or set it to true.")
                elif key == "master_key":
                    from_env = low.startswith("os.environ/") or re.match(r"^\$\{?[a-z_]+\}?$", low)
                    if from_env:
                        add(findings, "info", "MASTER_KEY_ENV", rel, number,
                            "master_key is read from the environment. Rotate it if this proxy ran an affected release.")
                    elif value:
                        add(findings, "high", "MASTER_KEY_PLAINTEXT", rel, number,
                            "master_key has a literal value in config. Move it to os.environ/LITELLM_MASTER_KEY and rotate it.")
                elif DATABASE_KEY_RE.match(key):
                    add(findings, "medium", "DATABASE_CONFIGURED", rel, number,
                        "Database-backed spend logging is configured; three advisories need a database.")
                elif key == "mcp_servers" and not mcp_seen:
                    mcp_seen = True
                    add(findings, "medium", "MCP_OAUTH_SSRF", rel, number,
                        "mcp_servers configured; GHSA-p8hg-wgxh-3m7x abuses OAuth MCP discovery for SSRF.")
                elif key == "max_budget":
                    add(findings, "low", "BUDGET_DOS_RISK", rel, number,
                        "max_budget is set; GHSA-9wxp-g93x-vmcv can forge spend and exhaust budget on unfixed releases.")
                elif key == "host" and re.match(r"^0\.0\.0\.0(:\d{1,5})?$", value):
                    add(findings, "low", "PUBLIC_LISTENER", rel, number,
                        "Proxy listens on 0.0.0.0. Restrict network access while unfixed.")
    if not config_seen:
        add(findings, "medium", "NO_CONFIG_FILE", "-", None,
            "No LiteLLM config YAML found. Add config.yaml to check parse_request_body_like_route and guardrails.")
    findings.sort(key=lambda item: (SEVERITY_RANK[item["severity"]], item["file"], item["line"] or 0, item["code"]))
    return findings, files_scanned


def main(argv=None):
    parser = argparse.ArgumentParser(description="Audit a LiteLLM deployment for the 18 December 2026 advisories.")
    parser.add_argument("path", nargs="?", default=".", help="Repository or deployment directory to scan.")
    parser.add_argument("--json", action="store_true", help="Print JSON instead of text.")
    args = parser.parse_args(argv)
    root = Path(args.path)
    if not root.exists() or not root.is_dir():
        print("error: directory not found: " + str(root), file=sys.stderr)
        return 2
    findings, files_scanned = scan(root)
    counts = {"critical": 0, "high": 0, "medium": 0, "low": 0, "info": 0, "ok": 0}
    for item in findings:
        counts[item["severity"]] += 1
    if counts["critical"] + counts["high"] > 0:
        status = "action-required"
    elif counts["medium"] > 0:
        status = "review"
    else:
        status = "pass"
    if args.json:
        print(json.dumps({"tool": TOOL, "status": status, "filesScanned": files_scanned, "counts": counts, "findings": findings}, indent=2, sort_keys=True))
    else:
        print("LiteLLM GHSA-6g5v audit")
        print("Scanned files: %d" % files_scanned)
        print("Status: %s" % status)
        print("Critical: %d  High: %d  Medium: %d  Low: %d  Info: %d  OK: %d" % (counts["critical"], counts["high"], counts["medium"], counts["low"], counts["info"], counts["ok"]))
        print("")
        for item in findings:
            location = item["file"] if item["line"] is None else "%s:%d" % (item["file"], item["line"])
            print("[%s] %s %s" % (item["severity"].upper(), item["code"], location))
            print("  " + item["message"])
        if counts["critical"] + counts["high"] > 0:
            print("")
            print("Next: upgrade litellm to 1.114.1 (or 1.113.7, 1.112.9, 1.108.33), remove parse_request_body_like_route, and rotate exposed keys.")
    return 1 if counts["critical"] + counts["high"] > 0 else 0


if __name__ == "__main__":
    sys.exit(main())
`;
}

// ---------------------------------------------------------------------------
// Main audit entry point
// ---------------------------------------------------------------------------

export const SAMPLE_INPUT = [
  "### file: requirements.txt",
  "fastapi==0.115.6",
  "litellm[proxy]==1.114.0",
  "uvicorn==0.34.0",
  "",
  "### file: Dockerfile",
  "FROM ghcr.io/berriai/litellm:main-v1.113.6",
  "COPY config.yaml /app/config.yaml",
  'CMD ["litellm", "--config", "/app/config.yaml", "--port", "4000"]',
  "",
  "### file: config.yaml",
  "model_list:",
  "  - model_name: gpt-4o-mini",
  "    litellm_params:",
  "      model: openai/gpt-4o-mini",
  "      api_key: os.environ/OPENAI_API_KEY",
  "",
  "general_settings:",
  "  master_key: os.environ/LITELLM_MASTER_KEY",
  "  database_url: os.environ/DATABASE_URL",
  "  parse_request_body_like_route: false",
  "",
  "guardrails:",
  "  - guardrail_name: custom-rules",
  "    litellm_params:",
  "      guardrail: custom_code",
  '      mode: "during_call"',
  "",
  "mcp_servers:",
  "  - server_name: internal-tools",
  "    url: https://mcp.internal.example/sse",
].join("\n");

export function describeStatus(stats: AuditStats): AuditStatus {
  if (stats.critical + stats.high > 0) {
    return { status: "action-required", label: "ACTION REQUIRED" };
  }
  if (stats.medium > 0) {
    return { status: "review", label: "REVIEW" };
  }
  return { status: "pass", label: "PASS" };
}

function renderReport(
  stats: AuditStats,
  status: AuditStatus,
  findings: Finding[],
  files: Array<{ name: string; kind: FileKind }>,
): string {
  const lines: string[] = [];
  lines.push("LiteLLM GHSA-6g5v Audit Report");
  lines.push(`Advisory set: ${ADVISORY_SET} (5 GHSAs, no CVE IDs)`);
  lines.push(
    `Files: ${stats.files} · Litellm versions: ${stats.versions} · Status: ${status.label}`,
  );
  lines.push(
    `Critical: ${stats.critical}  High: ${stats.high}  Medium: ${stats.medium}  Low: ${stats.low}  Info: ${stats.info}  OK: ${stats.ok}`,
  );
  lines.push("");
  lines.push("Files analyzed:");
  for (const file of files) {
    lines.push(`  - ${file.name} (${file.kind})`);
  }
  lines.push("");

  if (findings.length === 0) {
    lines.push("No findings.");
  } else {
    lines.push("Findings:");
    for (const finding of findings) {
      const location = finding.line === null ? finding.file : `${finding.file}:${finding.line}`;
      lines.push(`[${finding.severity.toUpperCase()}] ${finding.code} ${location}`);
      lines.push(`  ${finding.message}`);
      if (finding.evidence) lines.push(`  Evidence: ${finding.evidence}`);
      lines.push(`  Next: ${finding.nextStep}`);
    }
  }

  lines.push("");
  lines.push("Advisories checked:");
  for (const advisory of ADVISORIES) {
    const ranges = advisory.affected
      .map((range) => {
        if (range.gte && range.lt) return `>=${range.gte}, <${range.lt}`;
        if (range.lt) return `<${range.lt}`;
        return `>=${range.gte ?? "0.0.0"}`;
      })
      .join(" | ");
    lines.push(
      `  - ${advisory.ghsa} (CVSS ${advisory.cvss}, ${advisory.severity}): affected ${ranges}; fixed ${advisory.fixed.join(", ")}`,
    );
  }
  return lines.join("\n");
}

export function auditLitellmDeployment(input: string): AuditBundle {
  const emptyOutputs = {
    cliScript: generateCliScript(),
    wafRules: generateWafRules(),
    rotationChecklist: generateRotationChecklist(),
  };

  if (!input.trim()) {
    const stats: AuditStats = {
      files: 0,
      configFiles: 0,
      versions: 0,
      critical: 0,
      high: 0,
      medium: 0,
      low: 0,
      info: 0,
      ok: 0,
      findings: 0,
    };
    return {
      ok: false,
      error: "Paste at least one LiteLLM deployment file or click Load Example.",
      findings: [],
      stats,
      status: { status: "pass", label: "PASS" },
      files: [],
      versions: [],
      reportText: "",
      jsonText: "",
      ...emptyOutputs,
    };
  }

  const bytes = new TextEncoder().encode(input).length;
  if (bytes > MAX_INPUT_BYTES) {
    const stats: AuditStats = {
      files: 0,
      configFiles: 0,
      versions: 0,
      critical: 0,
      high: 0,
      medium: 0,
      low: 0,
      info: 0,
      ok: 0,
      findings: 0,
    };
    return {
      ok: false,
      error: `Input is ${bytes} bytes, over the ${MAX_INPUT_BYTES} byte limit. Split the deployment into smaller runs.`,
      findings: [],
      stats,
      status: { status: "pass", label: "PASS" },
      files: [],
      versions: [],
      reportText: "",
      jsonText: "",
      ...emptyOutputs,
    };
  }

  const parsed = parseDeployFiles(input);
  if (parsed.error) {
    const stats: AuditStats = {
      files: 0,
      configFiles: 0,
      versions: 0,
      critical: 0,
      high: 0,
      medium: 0,
      low: 0,
      info: 0,
      ok: 0,
      findings: 0,
    };
    return {
      ok: false,
      error: parsed.error,
      findings: [],
      stats,
      status: { status: "pass", label: "PASS" },
      files: [],
      versions: [],
      reportText: "",
      jsonText: "",
      ...emptyOutputs,
    };
  }

  const findings: Finding[] = [];
  const versionDecls: VersionDecl[] = [];
  let configFiles = 0;
  let sawConfigKey = false;

  for (const file of parsed.files) {
    if (file.kind === "config") configFiles += 1;
    versionDecls.push(...extractVersionDecls(file));
    if (file.kind === "config" || file.kind === "generic" || file.kind === "compose") {
      const configResult = checkConfigLines(file);
      findings.push(...configResult.findings);
      if (configResult.sawConfigKey) sawConfigKey = true;
    }
  }

  const versionResult = evaluateVersions(versionDecls);
  findings.push(...versionResult.findings);

  if (versionDecls.length === 0) {
    findings.push({
      code: "NO_LITELLM_VERSION",
      severity: "medium",
      file: "-",
      line: null,
      message:
        "No litellm package version or Docker image tag was found in the pasted files. Add requirements.txt, pyproject.toml, or a Dockerfile with a litellm image.",
      evidence: "",
      nextStep:
        "Paste requirements.txt or pyproject.toml and the Dockerfile or compose image tag for the proxy.",
    });
  }

  if (!sawConfigKey && configFiles === 0) {
    findings.push({
      code: "NO_CONFIG_FILE",
      severity: "medium",
      file: "-",
      line: null,
      message:
        "No LiteLLM config.yaml was found. Add it to check parse_request_body_like_route, master_key, custom_code guardrails, and mcp_servers.",
      evidence: "",
      nextStep:
        "Paste config.yaml with a '### file: config.yaml' header or open it with Open files.",
    });
  }

  findings.sort((a, b) => {
    const rank = SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
    if (rank !== 0) return rank;
    if (a.file !== b.file) return a.file < b.file ? -1 : 1;
    const lineA = a.line ?? 0;
    const lineB = b.line ?? 0;
    if (lineA !== lineB) return lineA - lineB;
    return a.code < b.code ? -1 : a.code > b.code ? 1 : 0;
  });

  const stats: AuditStats = {
    files: parsed.files.length,
    configFiles,
    versions: versionDecls.length,
    critical: findings.filter((item) => item.severity === "critical").length,
    high: findings.filter((item) => item.severity === "high").length,
    medium: findings.filter((item) => item.severity === "medium").length,
    low: findings.filter((item) => item.severity === "low").length,
    info: findings.filter((item) => item.severity === "info").length,
    ok: findings.filter((item) => item.severity === "ok").length,
    findings: findings.filter((item) => item.severity !== "ok").length,
  };
  const status = describeStatus(stats);
  const reportText = renderReport(stats, status, findings, parsed.files);

  const jsonPayload: AuditReportJson = {
    tool: "litellm-ghsa-6g5v-audit-cli",
    schemaVersion: 1,
    advisorySet: ADVISORY_SET,
    status: status.status,
    stats,
    files: parsed.files.map((file) => ({ name: file.name, kind: file.kind })),
    versions: versionResult.versions,
    findings,
    advisories: ADVISORIES.map((advisory) => ({
      ghsa: advisory.ghsa,
      cvss: advisory.cvss,
      severity: advisory.severity,
      affected: advisory.affected,
      fixed: advisory.fixed,
    })),
  };

  return {
    ok: true,
    error: null,
    findings,
    stats,
    status,
    files: parsed.files.map((file) => ({ name: file.name, kind: file.kind })),
    versions: versionResult.versions,
    reportText,
    jsonText: JSON.stringify(jsonPayload, null, 2),
    ...emptyOutputs,
  };
}
