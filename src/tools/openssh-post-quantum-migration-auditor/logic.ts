/**
 * Static OpenSSH 10.6 post-quantum (ssh-mldsa44-ed25519) migration auditor.
 *
 * Pure TypeScript: no React, DOM, or network imports. Nothing is fetched,
 * executed, or written to disk. The same functions run in the browser tab,
 * unit tests, and the MCP adapter.
 */

export const MAX_INPUT_CHARS = 262_144;
export const MAX_FILE_BYTES = 524_288;
export const MAX_FILES = 40;
export const MAX_FINDINGS = 300;
export const MAX_KEY_LINES = 2_000;
export const MAX_LINE_LENGTH = 4_096;

export const PQ_KEY_TYPES = ["ssh-mldsa44-ed25519", "ssh-mldsa44-ed25519-cert-v01"] as const;

export type PqKeyType = (typeof PQ_KEY_TYPES)[number];

/** Pre-10.6 experimental names. OpenSSH 10.6 removed the vendor suffix. */
export const EXPERIMENTAL_KEY_TYPES = [
  "ssh-mldsa44-ed25519@openssh.com",
  "ssh-mldsa44-ed25519-cert-v01@openssh.com",
] as const;

export type ExperimentalKeyType = (typeof EXPERIMENTAL_KEY_TYPES)[number];

export type KeyTypeStatus = "enabled" | "removed" | "experimental";

export interface KeyTypeEntry {
  status: KeyTypeStatus;
  note: string;
}

export const KEY_TYPE_REGISTRY: Record<string, KeyTypeEntry> = {
  "ssh-ed25519": { status: "enabled", note: "Classical Ed25519, available since OpenSSH 6.5." },
  "ssh-ed25519-cert-v01": {
    status: "enabled",
    note: "Ed25519 certificate authority key type.",
  },
  "ecdsa-sha2-nistp256": { status: "enabled", note: "Classical ECDSA P-256." },
  "ecdsa-sha2-nistp384": { status: "enabled", note: "Classical ECDSA P-384." },
  "ecdsa-sha2-nistp521": { status: "enabled", note: "Classical ECDSA P-521." },
  "sk-ecdsa-sha2-nistp256@openssh.com": {
    status: "enabled",
    note: "FIDO/U2F ECDSA security key.",
  },
  "sk-ecdsa-sha2-nistp256-cert-v01@openssh.com": {
    status: "enabled",
    note: "FIDO/U2F ECDSA security key certificate.",
  },
  "ssh-rsa": { status: "enabled", note: "RSA key type; signatures use rsa-sha2-256/512." },
  "ssh-rsa-cert-v01": { status: "enabled", note: "RSA certificate authority key type." },
  "rsa-sha2-256": { status: "enabled", note: "RSA SHA-256 signature algorithm." },
  "rsa-sha2-512": { status: "enabled", note: "RSA SHA-512 signature algorithm." },
  "sk-ssh-ed25519@openssh.com": {
    status: "enabled",
    note: "FIDO/U2F Ed25519 security key.",
  },
  "sk-ssh-ed25519-cert-v01@openssh.com": {
    status: "enabled",
    note: "FIDO/U2F Ed25519 security key certificate.",
  },
  "ssh-dss": { status: "removed", note: "DSA is disabled by default since OpenSSH 7.0." },
  "ssh-mldsa44-ed25519": {
    status: "enabled",
    note: "Hybrid ML-DSA-44 + Ed25519 signature, enabled by default in OpenSSH 10.6.",
  },
  "ssh-mldsa44-ed25519-cert-v01": {
    status: "enabled",
    note: "Certificate form of the hybrid ML-DSA-44 + Ed25519 key.",
  },
  "ssh-mldsa44-ed25519@openssh.com": {
    status: "removed",
    note: "Experimental 10.4/10.5 name. Removed in 10.6; regenerate the key.",
  },
  "ssh-mldsa44-ed25519-cert-v01@openssh.com": {
    status: "removed",
    note: "Experimental 10.4/10.5 certificate name. Removed in 10.6.",
  },
};

export type Severity = "critical" | "high" | "medium" | "low" | "info";
export type Verdict = "critical" | "high" | "review" | "low" | "clean";
export type FileRole =
  | "known-hosts"
  | "authorized-keys"
  | "ssh-config"
  | "sshd-config"
  | "keyfile"
  | "other";

export type FindingCode =
  | "CLIENT_PRE_10_6"
  | "NO_CLIENT_INFO"
  | "QKEY_EXPERIMENTAL_ONLY"
  | "QKEY_NO_PQ"
  | "QKEY_MISSING_PQ"
  | "QKEY_DSS"
  | "PQ_KNOWN_HOSTS_BREAKS_SSH_KEYGEN"
  | "PQ_KNOWN_HOSTS_UNVERIFIED_CLIENT"
  | "PQ_HOST_KEY_PRESENT"
  | "NO_PQ_KNOWN_HOSTS"
  | "EXPERIMENTAL_MLDSA_KEY"
  | "LEGACY_DSS_KEY"
  | "UNKNOWN_KEY_TYPE"
  | "KNOWN_HOSTS_UNHASHED"
  | "INVALID_KEY_LINE"
  | "DUPLICATE_KEY_LINE"
  | "CLASSICAL_AUTHORIZED_KEY_FALLBACK"
  | "PQ_USER_KEY_PRESENT"
  | "RSA_SHA2_NOTE"
  | "NO_TOUCH_REQUIRED"
  | "PQ_LISTED_AFTER_CLASSICAL"
  | "CLASSICAL_ONLY_ALGORITHMS"
  | "PQ_ALGORITHM_REMOVED"
  | "SSH_RSA_SHA1_LISTED"
  | "SSHD_HOSTKEY_MISSING_PQ"
  | "PRIVATE_KEY_MATERIAL"
  | "FILE_TRUNCATED";

export interface AuditFinding {
  code: FindingCode;
  severity: Severity;
  file: string | null;
  line: number | null;
  title: string;
  detail: string;
  evidence?: string;
  fix?: string;
}

export interface FileInput {
  path: string;
  content: string;
}

export interface ParsedVersion {
  major: number;
  minor: number;
  patch: number;
  raw: string;
}

export interface AuditOptions {
  clientVersion?: string;
  sshQKey?: string;
}

export interface AuditSummary {
  files: number;
  keyLines: number;
  pqKeyLines: number;
  experimentalKeyLines: number;
  findings: number;
  critical: number;
  high: number;
  medium: number;
  low: number;
  info: number;
  truncatedFindings: number;
}

export interface AuditResult {
  ok: true;
  version: ParsedVersion | null;
  pqSupported: boolean | null;
  findings: AuditFinding[];
  summary: AuditSummary;
  verdict: Verdict;
  verdictText: string;
  report: string;
  script: string;
  json: string;
}

export type AuditOutcome = AuditResult | { ok: false; error: string };

const SEVERITY_RANK: Record<Severity, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
  info: 4,
};

const FILE_HEADER_RE = /^\s*#{2,}\s*file:\s*(.+?)\s*$/i;
const BASE64_RE = /^[A-Za-z0-9+/]{8,}={0,2}$/;
const KEY_TYPE_RE = /^[A-Za-z][A-Za-z0-9+._@-]{1,80}$/;
const HOST_TOKEN_RE = /^[A-Za-z0-9|.*?[\]_:@/,=+-]{1,255}$/;

// ---------------------------------------------------------------------------
// Version and algorithm helpers
// ---------------------------------------------------------------------------

export function parseVersion(raw: string | undefined): ParsedVersion | null {
  const text = (raw ?? "").trim().slice(0, 200);
  if (!text) return null;
  const openssh = /OpenSSH[_\s-]+(\d{1,3})\.(\d{1,3})(?:p(\d{1,3}))?/i.exec(text);
  const loose = openssh ?? /^(\d{1,3})\.(\d{1,3})(?:p(\d{1,3}))?/i.exec(text);
  if (!loose) return null;
  const major = Number(loose[1]);
  const minor = Number(loose[2]);
  const patch = loose[3] ? Number(loose[3]) : 0;
  if (
    !Number.isSafeInteger(major) ||
    !Number.isSafeInteger(minor) ||
    !Number.isSafeInteger(patch)
  ) {
    return null;
  }
  return { major, minor, patch, raw: text };
}

export function versionAtLeast(
  version: ParsedVersion | null,
  major: number,
  minor: number,
  patch = 0,
): boolean {
  if (!version) return false;
  if (version.major !== major) return version.major > major;
  if (version.minor !== minor) return version.minor > minor;
  return version.patch >= patch;
}

export function isPqKeyType(type: string): boolean {
  return (PQ_KEY_TYPES as readonly string[]).includes(type);
}

export function isExperimentalKeyType(type: string): boolean {
  return (EXPERIMENTAL_KEY_TYPES as readonly string[]).includes(type);
}

export function parseSshQKey(raw: string | undefined): string[] {
  const text = (raw ?? "").replace(/\r\n?/g, "\n").slice(0, 16_384);
  const tokens: string[] = [];
  const seen = new Set<string>();
  for (const rawLine of text.split("\n")) {
    const token = rawLine.trim();
    if (!token || /\s/.test(token) || !KEY_TYPE_RE.test(token)) continue;
    if (seen.has(token)) continue;
    seen.add(token);
    tokens.push(token);
  }
  return tokens;
}

export function detectFileRole(path: string): FileRole {
  const lower = path.toLowerCase().replace(/\\/g, "/");
  const base = lower.split("/").pop() ?? "";
  if (/^authorized_keys(\.[a-z0-9_-]+)?$/.test(base)) return "authorized-keys";
  if (/^known_hosts(\.[a-z0-9_-]+)?$/.test(base)) return "known-hosts";
  if (/^sshd_config(\.[a-z0-9_-]+)?$/.test(base)) return "sshd-config";
  if (/^(ssh_)?config(\.[a-z0-9_-]+)?$/.test(base)) return "ssh-config";
  if (/\.pub$/.test(base)) return "other";
  if (/^id_(rsa|dsa|ecdsa|ed25519|mldsa44_ed25519)(\.[a-z0-9_-]+)?$/.test(base)) return "keyfile";
  return "other";
}

function looksLikeKnownHosts(text: string): boolean {
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const parts = trimmed.split(/\s+/);
    const offset = parts[0]?.startsWith("@") ? 1 : 0;
    return parts.length >= offset + 3 && Boolean(parts[offset + 1]?.match(KEY_TYPE_RE));
  }
  return false;
}

function looksLikeAuthorizedKeys(text: string): boolean {
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const parts = trimmed.split(/\s+/);
    return parts.some((part, index) => {
      const next = parts[index + 1];
      return Boolean(next && KEY_TYPE_RE.test(part) && BASE64_RE.test(next));
    });
  }
  return false;
}

const DIRECTIVE_LINE_RE =
  /^\s*(Host|Match|HostName|Port|User|HostKey|HostKeyAlgorithms|PubkeyAcceptedAlgorithms|CASignatureAlgorithms|KexAlgorithms|IdentityFile|Include|WarnWeakCrypto)\b/i;

function sniffPath(text: string): string {
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    if (DIRECTIVE_LINE_RE.test(trimmed)) {
      return /^\s*(HostKey|WarnWeakCrypto|Port)\b/i.test(trimmed) && !/^\s*Host\b/i.test(trimmed)
        ? "sshd_config"
        : "~/.ssh/config";
    }
    break;
  }
  if (looksLikeKnownHosts(text)) return "~/.ssh/known_hosts";
  if (looksLikeAuthorizedKeys(text)) return "~/.ssh/authorized_keys";
  return "pasted.txt";
}

export interface ParsedFilesResult {
  ok: boolean;
  files: FileInput[];
  error?: string;
}

export function parseFilesText(input: string): ParsedFilesResult {
  const normalized = input.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  if (!normalized.trim()) {
    return {
      ok: false,
      files: [],
      error:
        "Paste at least one SSH file (known_hosts, authorized_keys, ssh_config, or sshd_config) or click Load Example.",
    };
  }
  const lines = normalized.split("\n");
  const sections: Array<{ path: string; lines: string[] }> = [];
  let current: { path: string; lines: string[] } | null = null;
  let sawHeader = false;

  for (const rawLine of lines) {
    const line = rawLine.length > MAX_LINE_LENGTH ? rawLine.slice(0, MAX_LINE_LENGTH) : rawLine;
    const header = FILE_HEADER_RE.exec(line);
    if (header) {
      sawHeader = true;
      const name = header[1]
        .replace(/[\r\n\t]/g, " ")
        .replace(/[^\x20-\x7E\u00A0-\uFFFF]/g, "")
        .trim()
        .replace(/^\.\//, "");
      if (sections.length >= MAX_FILES) {
        return {
          ok: false,
          files: [],
          error: `Too many file sections (limit ${MAX_FILES}). Audit one client or host group at a time.`,
        };
      }
      current = { path: (name || "pasted.txt").slice(0, 120), lines: [] };
      sections.push(current);
      continue;
    }
    if (!current) {
      if (!line.trim()) continue;
      current = { path: "", lines: [] };
      sections.push(current);
    }
    current.lines.push(line);
  }

  if (!sawHeader) {
    return { ok: true, files: [{ path: sniffPath(normalized), content: normalized }] };
  }

  const files: FileInput[] = sections
    .filter((section) => section.lines.some((line) => line.trim()))
    .map((section) => ({
      path: section.path || sniffPath(section.lines.join("\n")),
      content: section.lines.join("\n"),
    }));

  if (files.length === 0) {
    return { ok: false, files: [], error: "No file content found after the ### file: headers." };
  }

  return { ok: true, files };
}

// ---------------------------------------------------------------------------
// Key line parsing
// ---------------------------------------------------------------------------

interface ParsedKeyLine {
  host: string;
  hashed: boolean;
  options: string;
  type: string;
  key: string;
  comment: string;
  marker: string | null;
}

function splitTokens(line: string): string[] {
  const tokens: string[] = [];
  let current = "";
  let quote: string | null = null;
  for (const char of line) {
    if (quote) {
      if (char === quote) quote = null;
      else current += char;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      continue;
    }
    if (/\s/.test(char)) {
      if (current) {
        tokens.push(current);
        current = "";
      }
      continue;
    }
    current += char;
  }
  if (current) tokens.push(current);
  return tokens;
}

function parseKnownHostsLine(line: string): ParsedKeyLine | null {
  const parts = splitTokens(line.trim());
  if (parts.length < 3) return null;
  let index = 0;
  let marker: string | null = null;
  if (parts[0].startsWith("@")) {
    marker = parts[0];
    if (marker !== "@cert-authority" && marker !== "@revoked") return null;
    index = 1;
  }
  const host = parts[index];
  const type = parts[index + 1];
  const key = parts[index + 2];
  if (!host || !type || !key) return null;
  if (!HOST_TOKEN_RE.test(host)) return null;
  if (!KEY_TYPE_RE.test(type)) return null;
  if (!BASE64_RE.test(key)) return null;
  return {
    host,
    hashed: host.startsWith("|"),
    options: "",
    type,
    key,
    comment: parts
      .slice(index + 3)
      .join(" ")
      .slice(0, 160),
    marker,
  };
}

function parseAuthorizedKeysLine(line: string): ParsedKeyLine | null {
  const parts = splitTokens(line.trim());
  if (parts.length < 2) return null;
  let index = 0;
  let options = "";
  const isKeyStart = (at: number): boolean => {
    const type = parts[at];
    const key = parts[at + 1];
    return Boolean(type && key && KEY_TYPE_RE.test(type) && BASE64_RE.test(key));
  };
  while (index < parts.length && !isKeyStart(index)) {
    if (index > 40) return null;
    options = options ? `${options} ${parts[index]}` : parts[index];
    index += 1;
  }
  if (!isKeyStart(index)) return null;
  const type = parts[index];
  const key = parts[index + 1];
  return {
    host: "",
    hashed: false,
    options,
    type,
    key,
    comment: parts
      .slice(index + 2)
      .join(" ")
      .slice(0, 160),
    marker: null,
  };
}

function keyFingerprintPart(key: string): string {
  return key.slice(0, 24);
}

// ---------------------------------------------------------------------------
// Auditor
// ---------------------------------------------------------------------------

function makeFinding(
  code: FindingCode,
  severity: Severity,
  title: string,
  detail: string,
  file: string | null,
  line: number | null,
  options: { evidence?: string; fix?: string } = {},
): AuditFinding {
  return {
    code,
    severity,
    file,
    line,
    title,
    detail,
    evidence: options.evidence,
    fix: options.fix,
  };
}

function detectConfigName(path: string): "client" | "server" {
  const base = (path.toLowerCase().split("/").pop() ?? "").trim();
  return base.startsWith("sshd_config") ? "server" : "client";
}

export function auditSsh(filesInput: FileInput[], options: AuditOptions = {}): AuditOutcome {
  const allInputChars = filesInput.reduce((total, file) => total + (file?.content?.length ?? 0), 0);
  if (allInputChars > MAX_INPUT_CHARS) {
    return {
      ok: false,
      error: `The combined files are ${allInputChars} characters, over the ${MAX_INPUT_CHARS}-character limit. Audit one client or host group at a time.`,
    };
  }

  const version = parseVersion(options.clientVersion);
  const qKeyTokens = parseSshQKey(options.sshQKey);
  const hasQKeyInput = qKeyTokens.length > 0;
  const qKeyHasPq = qKeyTokens.includes("ssh-mldsa44-ed25519");
  const qKeyHasExperimental = qKeyTokens.some((token) => isExperimentalKeyType(token));
  const versionAt106 = version ? versionAtLeast(version, 10, 6) : null;
  let pqSupported: boolean | null = null;
  if (hasQKeyInput) pqSupported = qKeyHasPq;
  else if (versionAt106 !== null) pqSupported = versionAt106;

  const findings: AuditFinding[] = [];
  const seenFindings = new Set<string>();
  let truncatedFindings = 0;

  const add = (finding: AuditFinding): void => {
    const key = `${finding.code}|${finding.file ?? ""}|${finding.line ?? 0}|${finding.evidence ?? ""}`;
    if (seenFindings.has(key)) return;
    seenFindings.add(key);
    if (findings.length >= MAX_FINDINGS) {
      truncatedFindings += 1;
      return;
    }
    findings.push(finding);
  };

  // --- Version and ssh -Q key checks ---
  if (!version && !hasQKeyInput) {
    add(
      makeFinding(
        "NO_CLIENT_INFO",
        "low",
        "No ssh -V or ssh -Q key input",
        "Without the client version or ssh -Q key output, the auditor cannot tell whether ssh-keygen -R accepts ssh-mldsa44-ed25519 lines on that client. Run ssh -V and ssh -Q key on the oldest client that shares these files and paste both outputs.",
        null,
        null,
        { fix: "Run ssh -V 2>&1 and ssh -Q key, then paste the results above." },
      ),
    );
  } else if (version && !versionAt106) {
    add(
      makeFinding(
        "CLIENT_PRE_10_6",
        "info",
        `Client ${version.raw.split(",")[0]} is older than OpenSSH 10.6`,
        "This client does not know ssh-mldsa44-ed25519. It still connects when such lines exist in known_hosts, but ssh-keygen -R and ssh-keygen -H refuse to edit the whole file and leave it unchanged.",
        null,
        null,
        {
          evidence: version.raw.slice(0, 120),
          fix: "Remove ssh-mldsa44-ed25519 lines from known_hosts on this client, or upgrade the client to OpenSSH 10.6 or later.",
        },
      ),
    );
  }

  if (hasQKeyInput) {
    if (!qKeyHasPq) {
      if (qKeyHasExperimental) {
        add(
          makeFinding(
            "QKEY_EXPERIMENTAL_ONLY",
            "high",
            "ssh -Q key lists only the experimental @openssh.com ML-DSA name",
            "This client knows ssh-mldsa44-ed25519@openssh.com from the OpenSSH 10.4/10.5 experimental implementation. OpenSSH 10.6 renamed the algorithm to ssh-mldsa44-ed25519 and removed the vendor suffix, so keys generated by this client must be regenerated and their known_hosts entries replaced.",
            null,
            null,
            {
              evidence:
                "ssh -Q key includes ssh-mldsa44-ed25519@openssh.com but not ssh-mldsa44-ed25519",
              fix: "Upgrade to OpenSSH 10.6 or later and run ssh-keygen -t mldsa44-ed25519 to create new keys.",
            },
          ),
        );
      } else if (version && versionAt106) {
        add(
          makeFinding(
            "QKEY_MISSING_PQ",
            "medium",
            "Reported version is 10.6+ but ssh -Q key does not list ssh-mldsa44-ed25519",
            "The version string and the algorithm query disagree. A build can be patched, restricted, or come from a vendor backport that differs from upstream 10.6.",
            null,
            null,
            {
              evidence: "ssh-mldsa44-ed25519 missing from ssh -Q key",
              fix: "Check which ssh binary is on PATH (type -a ssh) and re-run ssh -V 2>&1 and ssh -Q key from the same binary.",
            },
          ),
        );
      } else {
        add(
          makeFinding(
            "QKEY_NO_PQ",
            "medium",
            "Client does not list ssh-mldsa44-ed25519 in ssh -Q key",
            "This client cannot use the hybrid ML-DSA host key or user key. Keep classical Ed25519 keys working for this client until it is upgraded.",
            null,
            null,
            {
              evidence: "ssh-mldsa44-ed25519 missing from ssh -Q key",
              fix: "Upgrade to OpenSSH 10.6 or later before you rely on ssh-mldsa44-ed25519.",
            },
          ),
        );
      }
    }
    if (qKeyTokens.includes("ssh-dss")) {
      add(
        makeFinding(
          "QKEY_DSS",
          "low",
          "ssh -Q key still lists ssh-dss",
          "DSA keys rely on SHA-1 and are disabled by default in current OpenSSH servers. A listing can remain for legacy builds.",
          null,
          null,
          {
            evidence: "ssh-dss in ssh -Q key",
            fix: "Do not deploy ssh-dss keys; use Ed25519 or ML-DSA hybrid keys.",
          },
        ),
      );
    }
  }

  // --- File loop ---
  const cleanFiles: FileInput[] = [];
  for (const file of filesInput) {
    if (!file || typeof file.path !== "string" || typeof file.content !== "string") continue;
    cleanFiles.push({
      path: file.path.replace(/\\/g, "/").replace(/^\.\//, "").slice(0, 160),
      content: file.content.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n"),
    });
  }

  if (cleanFiles.length === 0) {
    return {
      ok: false,
      error:
        "No files loaded. Paste a known_hosts, authorized_keys, or ssh_config entry, or open the files.",
    };
  }
  if (cleanFiles.length > MAX_FILES) {
    return {
      ok: false,
      error: `${cleanFiles.length} files loaded, over the ${MAX_FILES}-file limit. Audit one client or host group at a time.`,
    };
  }
  const duplicatePaths = new Set<string>();
  const seenPaths = new Set<string>();
  for (const file of cleanFiles) {
    if (seenPaths.has(file.path)) duplicatePaths.add(file.path);
    seenPaths.add(file.path);
  }
  if (duplicatePaths.size > 0) {
    return {
      ok: false,
      error: `Duplicate file path(s): ${[...duplicatePaths].join(", ")}. Each path must appear once.`,
    };
  }
  for (const file of cleanFiles) {
    if (file.content.length > MAX_FILE_BYTES) {
      return {
        ok: false,
        error: `${file.path} is ${file.content.length} bytes, over the ${MAX_FILE_BYTES}-byte file limit. Remove unrelated content or split the file.`,
      };
    }
  }

  let totalKeyLines = 0;
  let pqKeyLines = 0;
  let experimentalKeyLines = 0;

  for (const file of cleanFiles) {
    const role = detectFileRole(file.path);
    const rawLines = file.content.split("\n");
    const effectiveLimit = Math.min(rawLines.length, MAX_KEY_LINES);
    if (rawLines.length > effectiveLimit) {
      add(
        makeFinding(
          "FILE_TRUNCATED",
          "medium",
          "File truncated at the line limit",
          `${file.path} has ${rawLines.length} lines; only the first ${effectiveLimit} lines were checked.`,
          file.path,
          effectiveLimit,
          {
            evidence: `${effectiveLimit} of ${rawLines.length} lines scanned`,
            fix: "Split the file or remove unrelated lines, then audit again.",
          },
        ),
      );
    }

    // Private key files: flag and stop. Never echo the content.
    if (role === "keyfile") {
      add(
        makeFinding(
          "PRIVATE_KEY_MATERIAL",
          "medium",
          "Private key file included in the audit",
          "This path looks like a private key. Do not share, commit, or paste private keys. The key body is not analyzed or echoed on this page.",
          file.path,
          1,
          {
            evidence: "private key material detected (content hidden)",
            fix: "Remove private keys from shared bundles and rotate the key if it was ever exposed.",
          },
        ),
      );
      continue;
    }

    const isKnownHosts = role === "known-hosts";
    const isAuthorized = role === "authorized-keys";
    const isClientConfig = role === "ssh-config" && detectConfigName(file.path) === "client";
    const isServerConfig =
      role === "sshd-config" || (role === "ssh-config" && detectConfigName(file.path) === "server");

    const fileKeys: ParsedKeyLine[] = [];
    let sawPrivateKey = false;
    let firstUnhashedLine: number | null = null;
    let unhashedCount = 0;
    let firstClassicalEd25519Line: number | null = null;
    let classicalEd25519Count = 0;
    let pqInFile = 0;
    let experimentalInFile = 0;
    let pqHostKeyInSshdConfig = false;
    let explicitHostKeyCount = 0;
    const duplicateKeys = new Set<string>();

    for (let index = 0; index < effectiveLimit; index += 1) {
      const lineNumber = index + 1;
      const rawLine = rawLines[index] ?? "";
      const line = rawLine.length > MAX_LINE_LENGTH ? rawLine.slice(0, MAX_LINE_LENGTH) : rawLine;
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;

      if (trimmed.includes("-----BEGIN") && trimmed.includes("PRIVATE KEY")) {
        if (!sawPrivateKey) {
          sawPrivateKey = true;
          add(
            makeFinding(
              "PRIVATE_KEY_MATERIAL",
              "high",
              "Private key material in a non-key file",
              "A private key header was found in this file. The key body is not analyzed or printed. Private keys must never be bundled or pasted with config and known_hosts files.",
              file.path,
              lineNumber,
              {
                evidence: "private key header detected (content hidden)",
                fix: "Remove the key from this file, rotate it if it was shared, and store it with 0600 permissions outside project folders.",
              },
            ),
          );
        }
        continue;
      }

      if (isKnownHosts) {
        const parsed = parseKnownHostsLine(line);
        if (!parsed) {
          add(
            makeFinding(
              "INVALID_KEY_LINE",
              "medium",
              "Line is not a valid known_hosts entry",
              "A known_hosts line needs a host pattern, a key type, and a base64 key. ssh-keygen ignores or refuses malformed lines, and a broken file can block ssh-keygen -R.",
              file.path,
              lineNumber,
              {
                evidence: trimmed.slice(0, 120),
                fix: "Remove the line or restore it from a backup taken before the host key rotation.",
              },
            ),
          );
          continue;
        }
        fileKeys.push(parsed);
        totalKeyLines += 1;

        if (!parsed.hashed && firstUnhashedLine === null) {
          firstUnhashedLine = lineNumber;
        }
        if (!parsed.hashed) unhashedCount += 1;

        const dupKey = `${parsed.host}|${parsed.type}|${keyFingerprintPart(parsed.key)}`;
        if (duplicateKeys.has(dupKey)) {
          add(
            makeFinding(
              "DUPLICATE_KEY_LINE",
              "low",
              "Duplicate known_hosts entry",
              "The same host, key type, and key appear more than once. Duplicates make rotation and cleanup confusing.",
              file.path,
              lineNumber,
              {
                evidence: `${parsed.host} ${parsed.type} (duplicate)`,
                fix: "Keep one entry per host and key type.",
              },
            ),
          );
        } else {
          duplicateKeys.add(dupKey);
        }

        if (isExperimentalKeyType(parsed.type)) {
          experimentalInFile += 1;
          experimentalKeyLines += 1;
          add(
            makeFinding(
              "EXPERIMENTAL_MLDSA_KEY",
              "high",
              "Experimental @openssh.com ML-DSA key in known_hosts",
              `${parsed.type} is the experimental OpenSSH 10.4/10.5 name. OpenSSH 10.6 removed the vendor suffix and rejected these keys; the entry must be removed and the host key regenerated.`,
              file.path,
              lineNumber,
              {
                evidence: `${parsed.host.slice(0, 60)} ${parsed.type}`,
                fix: "On the server, generate a new host key with ssh-keygen -t mldsa44-ed25519 (or ssh-keygen -A on 10.6+). Then replace this line with the new ssh-mldsa44-ed25519 key from ssh-keyscan.",
              },
            ),
          );
        } else if (isPqKeyType(parsed.type)) {
          pqInFile += 1;
          pqKeyLines += 1;
          if (pqSupported === false) {
            const reason = hasQKeyInput
              ? "The client's ssh -Q key output does not list ssh-mldsa44-ed25519."
              : "The client version is older than OpenSSH 10.6.";
            add(
              makeFinding(
                "PQ_KNOWN_HOSTS_BREAKS_SSH_KEYGEN",
                "high",
                "ssh-mldsa44-ed25519 entry breaks ssh-keygen -R on this client",
                `${reason} ssh still connects with this line present, but ssh-keygen -R and ssh-keygen -H refuse the whole known_hosts file and leave it unchanged for every host. ssh-keygen -R exits 0 even when it refuses the file, so removal fails without an error message.`,
                file.path,
                lineNumber,
                {
                  evidence: `${parsed.host.slice(0, 60)} ${parsed.type}`,
                  fix: "Remove every ssh-mldsa44-ed25519 line from this client's known_hosts (see the Fix script tab), or upgrade the client to OpenSSH 10.6 or later.",
                },
              ),
            );
          } else if (pqSupported === null) {
            add(
              makeFinding(
                "PQ_KNOWN_HOSTS_UNVERIFIED_CLIENT",
                "medium",
                "ssh-mldsa44-ed25519 entry with unknown client version",
                "This file records a post-quantum host key. If any client sharing this file runs OpenSSH older than 10.6, ssh-keygen -R and ssh-keygen -H refuse the whole file. Paste ssh -V or ssh -Q key for the oldest client to resolve this.",
                file.path,
                lineNumber,
                {
                  evidence: `${parsed.host.slice(0, 60)} ${parsed.type}`,
                  fix: "Paste ssh -V and ssh -Q key from the oldest client, or keep a separate known_hosts file for pre-10.6 clients.",
                },
              ),
            );
          }
        } else if (parsed.type === "ssh-dss") {
          add(
            makeFinding(
              "LEGACY_DSS_KEY",
              "high",
              "DSA host key in known_hosts",
              "DSA (ssh-dss) uses SHA-1 and is disabled by default in modern OpenSSH. Hosts that still present only a DSA key cannot be verified safely.",
              file.path,
              lineNumber,
              {
                evidence: `${parsed.host.slice(0, 60)} ssh-dss`,
                fix: "Remove the ssh-dss line after the server enables Ed25519, ECDSA, or RSA-SHA2 host keys.",
              },
            ),
          );
        } else if (!(parsed.type in KEY_TYPE_REGISTRY)) {
          add(
            makeFinding(
              "UNKNOWN_KEY_TYPE",
              "medium",
              "Unknown key type in known_hosts",
              `${parsed.type} is not in this tool's OpenSSH key type list. A typo or a vendor name can make the line unreadable to standard clients.`,
              file.path,
              lineNumber,
              {
                evidence: `${parsed.host.slice(0, 60)} ${parsed.type}`,
                fix: "Check the key type with ssh-keygen -l -f known_hosts and replace the line with the key from ssh-keyscan.",
              },
            ),
          );
        }
        continue;
      }

      if (isAuthorized) {
        const parsed = parseAuthorizedKeysLine(line);
        if (!parsed) {
          add(
            makeFinding(
              "INVALID_KEY_LINE",
              "medium",
              "Line is not a valid authorized_keys entry",
              "An authorized_keys line needs a key type, a base64 key, and optional options or a comment. A malformed line is ignored by sshd, so the user cannot log in with it.",
              file.path,
              lineNumber,
              {
                evidence: trimmed.slice(0, 120),
                fix: "Remove the line or restore the key in the format '<type> <base64-key> <comment>'.",
              },
            ),
          );
          continue;
        }
        fileKeys.push(parsed);
        totalKeyLines += 1;

        if (isExperimentalKeyType(parsed.type)) {
          experimentalInFile += 1;
          experimentalKeyLines += 1;
          add(
            makeFinding(
              "EXPERIMENTAL_MLDSA_KEY",
              "high",
              "Experimental @openssh.com ML-DSA key in authorized_keys",
              `${parsed.type} is the OpenSSH 10.4/10.5 experimental name. OpenSSH 10.6 removed the vendor suffix, so this entry no longer authenticates and must be replaced with a key generated on 10.6 or later.`,
              file.path,
              lineNumber,
              {
                evidence: `${parsed.type}${parsed.comment ? ` ${parsed.comment.slice(0, 60)}` : ""}`,
                fix: "Generate a new user key with ssh-keygen -t mldsa44-ed25519 and append the new .pub line. Remove the old entry.",
              },
            ),
          );
        } else if (isPqKeyType(parsed.type)) {
          pqInFile += 1;
          pqKeyLines += 1;
        } else if (parsed.type === "ssh-dss") {
          add(
            makeFinding(
              "LEGACY_DSS_KEY",
              "high",
              "DSA key in authorized_keys",
              "ssh-dss relies on SHA-1 and current OpenSSH servers reject it by default. The key cannot authenticate and should be replaced.",
              file.path,
              lineNumber,
              {
                evidence: `ssh-dss${parsed.comment ? ` ${parsed.comment.slice(0, 60)}` : ""}`,
                fix: "Replace the DSA key with an Ed25519 or ssh-mldsa44-ed25519 key and remove the old line.",
              },
            ),
          );
        } else if (parsed.type === "ssh-rsa") {
          add(
            makeFinding(
              "RSA_SHA2_NOTE",
              "info",
              "RSA key in authorized_keys",
              "The key type is ssh-rsa, but modern OpenSSH servers sign with rsa-sha2-256 or rsa-sha2-512. This key keeps working unless a client or server is restricted to SHA-1.",
              file.path,
              lineNumber,
              {
                evidence: `ssh-rsa${parsed.comment ? ` ${parsed.comment.slice(0, 60)}` : ""}`,
                fix: "No change required. Prefer Ed25519 or ssh-mldsa44-ed25519 for new keys.",
              },
            ),
          );
        } else if (parsed.type === "ssh-ed25519") {
          classicalEd25519Count += 1;
          if (firstClassicalEd25519Line === null) firstClassicalEd25519Line = lineNumber;
        } else if (!(parsed.type in KEY_TYPE_REGISTRY)) {
          add(
            makeFinding(
              "UNKNOWN_KEY_TYPE",
              "medium",
              "Unknown key type in authorized_keys",
              `${parsed.type} is not in this tool's OpenSSH key type list. sshd may ignore this key.`,
              file.path,
              lineNumber,
              {
                evidence: `${parsed.type}${parsed.comment ? ` ${parsed.comment.slice(0, 60)}` : ""}`,
                fix: "Check the key type with ssh-keygen -l -f authorized_keys and re-add the key from its .pub file.",
              },
            ),
          );
        }

        if (/\bno-touch-required\b/.test(parsed.options)) {
          add(
            makeFinding(
              "NO_TOUCH_REQUIRED",
              "medium",
              "no-touch-required option on an authorized key",
              "no-touch-required lets a security key sign without a user presence touch. Only use it for unattended automation with a dedicated key.",
              file.path,
              lineNumber,
              {
                evidence: `no-touch-required on ${parsed.type}`,
                fix: "Remove no-touch-required if a human touch is acceptable, or move automation to its own restricted key.",
              },
            ),
          );
        }
        continue;
      }

      if (isClientConfig || isServerConfig) {
        const directiveMatch = /^([A-Za-z][A-Za-z0-9]*)\s+(.+)$/.exec(trimmed);
        if (!directiveMatch) continue;
        const directive = directiveMatch[1];
        const value = directiveMatch[2].trim();
        const lowerDirective = directive.toLowerCase();
        const tokens = value
          .split(/[\s,]+/)
          .map((token) => token.trim())
          .filter(Boolean);
        if (lowerDirective === "hostkey") {
          explicitHostKeyCount += 1;
          if (tokens.some((token) => token.includes("ssh_host_mldsa44_ed25519_key"))) {
            pqHostKeyInSshdConfig = true;
          }
          continue;
        }
        if (
          lowerDirective !== "hostkeyalgorithms" &&
          lowerDirective !== "pubkeyacceptedalgorithms" &&
          lowerDirective !== "casignaturealgorithms"
        ) {
          continue;
        }

        const algorithmTokens = tokens.map((token) => {
          const prefix = /^[+^-]/.test(token) ? token[0] : "";
          return { prefix, name: prefix ? token.slice(1) : token, raw: token };
        });
        const names = algorithmTokens.map((token) => token.name);
        const experimental = algorithmTokens.filter((token) => isExperimentalKeyType(token.name));
        const removedPq = algorithmTokens.filter(
          (token) => token.prefix === "-" && isPqKeyType(token.name),
        );
        const unknown = algorithmTokens.filter(
          (token) =>
            token.name !== "any" &&
            token.name !== "none" &&
            !token.name.includes("*") &&
            !token.name.startsWith("^") &&
            !(token.name in KEY_TYPE_REGISTRY),
        );
        const positiveList = algorithmTokens.every((token) => token.prefix !== "-");
        const hasStandardPq = names.some((name) => isPqKeyType(name));

        if (experimental.length > 0) {
          add(
            makeFinding(
              "EXPERIMENTAL_MLDSA_KEY",
              "high",
              `Experimental @openssh.com ML-DSA name in ${directive}`,
              `${directive} contains ${experimental.map((token) => token.name).join(", ")}. OpenSSH 10.6 removed the vendor suffix; this name is ignored or rejected.`,
              file.path,
              lineNumber,
              {
                evidence: trimmed.slice(0, 140),
                fix: "Replace the name with ssh-mldsa44-ed25519 (or ssh-mldsa44-ed25519-cert-v01 for certificates) and regenerate keys made with the experimental name.",
              },
            ),
          );
        }
        if (removedPq.length > 0) {
          add(
            makeFinding(
              "PQ_ALGORITHM_REMOVED",
              "medium",
              `Post-quantum algorithm removed from ${directive}`,
              `${directive} removes ${removedPq.map((token) => token.name).join(", ")}. That keeps clients on classical host keys even after the upgrade.`,
              file.path,
              lineNumber,
              {
                evidence: trimmed.slice(0, 140),
                fix: "Remove the -ssh-mldsa44-ed25519 entry once the migration is complete.",
              },
            ),
          );
        }
        if (unknown.length > 0) {
          add(
            makeFinding(
              "UNKNOWN_KEY_TYPE",
              "medium",
              `Unknown key type in ${directive}`,
              `${directive} lists ${unknown.map((token) => token.name).join(", ")}, which is not in this tool's OpenSSH key type list. A typo can silently disable a key.`,
              file.path,
              lineNumber,
              {
                evidence: trimmed.slice(0, 140),
                fix: "Check the spelling against ssh -Q key and the OpenSSH 10.6 algorithm list.",
              },
            ),
          );
        }

        if (
          (lowerDirective === "hostkeyalgorithms" ||
            lowerDirective === "pubkeyacceptedalgorithms") &&
          positiveList &&
          !hasStandardPq
        ) {
          add(
            makeFinding(
              "CLASSICAL_ONLY_ALGORITHMS",
              "low",
              `Classical-only algorithm list in ${directive}`,
              `${directive} lists only classical algorithms. Since OpenSSH 10.6 puts ssh-mldsa44-ed25519 last in its defaults, an explicit list without it prevents the hybrid key from being used.`,
              file.path,
              lineNumber,
              {
                evidence: trimmed.slice(0, 140),
                fix: "Add ssh-mldsa44-ed25519 (or prefix the list with ^) when every peer supports 10.6 or later.",
              },
            ),
          );
        }

        if (lowerDirective === "hostkeyalgorithms" && positiveList && hasStandardPq) {
          const firstEd25519 = names.indexOf("ssh-ed25519");
          const firstPq = names.findIndex((name) => isPqKeyType(name));
          if (firstEd25519 !== -1 && firstPq !== -1 && firstEd25519 < firstPq) {
            add(
              makeFinding(
                "PQ_LISTED_AFTER_CLASSICAL",
                "low",
                "ssh-ed25519 is listed before ssh-mldsa44-ed25519 in HostKeyAlgorithms",
                "SSH picks the first host key algorithm that both sides support. With Ed25519 first, a 10.6 client still verifies the classical host key even when the server offers ssh-mldsa44-ed25519.",
                file.path,
                lineNumber,
                {
                  evidence: trimmed.slice(0, 140),
                  fix: "Put ssh-mldsa44-ed25519 first, or prefix the list with ^ssh-mldsa44-ed25519, once every client supports 10.6 or later.",
                },
              ),
            );
          }
        }

        if (
          names.includes("ssh-rsa") &&
          !names.includes("rsa-sha2-512") &&
          !names.includes("rsa-sha2-256")
        ) {
          add(
            makeFinding(
              "SSH_RSA_SHA1_LISTED",
              "low",
              `ssh-rsa listed without rsa-sha2 in ${directive}`,
              "An explicit list that names ssh-rsa but not rsa-sha2-512 or rsa-sha2-256 can force SHA-1 RSA signatures, which servers such as Hugging Face and GitLab reject.",
              file.path,
              lineNumber,
              {
                evidence: trimmed.slice(0, 140),
                fix: "Use rsa-sha2-512 and rsa-sha2-256 instead of ssh-rsa, or prefer Ed25519 and ssh-mldsa44-ed25519.",
              },
            ),
          );
        }
      }

      // Other files that contain private key headers are handled above; remaining content is ignored.
    }

    if (isKnownHosts) {
      if (unhashedCount > 0 && firstUnhashedLine !== null) {
        add(
          makeFinding(
            "KNOWN_HOSTS_UNHASHED",
            "low",
            "Unhashed known_hosts entries",
            `${unhashedCount} entr${unhashedCount === 1 ? "y stores a" : "ies store"} host names in plain text. Anyone who reads the file can see which hosts this client connects to.`,
            file.path,
            firstUnhashedLine,
            {
              evidence: `${unhashedCount} unhashed entr${unhashedCount === 1 ? "y" : "ies"}`,
              fix: "Run ssh-keygen -H -f ~/.ssh/known_hosts when you no longer need plain host names. On clients older than 10.6, remove ssh-mldsa44-ed25519 lines first.",
            },
          ),
        );
      }
      if (pqInFile === 0 && experimentalInFile === 0 && fileKeys.length > 0) {
        add(
          makeFinding(
            "NO_PQ_KNOWN_HOSTS",
            "low",
            "No ssh-mldsa44-ed25519 host key in known_hosts",
            "This file only records classical host keys. A 10.6 client learns the hybrid key with UpdateHostKeys or when you add it explicitly. It does not exist in this file yet.",
            file.path,
            1,
            {
              evidence: `${fileKeys.length} classical key line${fileKeys.length === 1 ? "" : "s"}`,
              fix: "On an OpenSSH 10.6+ client run: ssh-keyscan -t ssh-mldsa44-ed25519 <host> >> ~/.ssh/known_hosts. Verify the fingerprint out of band first.",
            },
          ),
        );
      }
      if (pqInFile > 0 && experimentalInFile === 0) {
        add(
          makeFinding(
            "PQ_HOST_KEY_PRESENT",
            "info",
            "Post-quantum host key present",
            `${pqInFile} ssh-mldsa44-ed25519 key line${pqInFile === 1 ? "" : "s"} recorded for this host. A 10.6 client accepts the hybrid key; clients older than 10.6 ignore it when connecting but fail to edit the file with ssh-keygen -R.`,
            file.path,
            fileKeys.find((key) => isPqKeyType(key.type))?.type ? 1 : 1,
            {
              evidence: `${pqInFile} ssh-mldsa44-ed25519 key line${pqInFile === 1 ? "" : "s"}`,
              fix: "Keep the classical host key lines for pre-10.6 clients. Prefer ssh-mldsa44-ed25519 in HostKeyAlgorithms only after every client is on 10.6+.",
            },
          ),
        );
      }
    }

    if (isAuthorized) {
      if (classicalEd25519Count > 0 && pqInFile === 0 && experimentalInFile === 0) {
        add(
          makeFinding(
            "CLASSICAL_AUTHORIZED_KEY_FALLBACK",
            "medium",
            "Classical Ed25519 fallback path in authorized_keys",
            `${classicalEd25519Count} ssh-ed25519 key${classicalEd25519Count === 1 ? "" : "s"} and no ssh-mldsa44-ed25519 key. Users on 10.6+ clients still authenticate with the classical key, so the server-side migration is incomplete. Keep the classical key as the fallback for pre-10.6 clients until you add a hybrid key.`,
            file.path,
            firstClassicalEd25519Line,
            {
              evidence: `${classicalEd25519Count} ssh-ed25519 key${classicalEd25519Count === 1 ? "" : "s"}, 0 ssh-mldsa44-ed25519 keys`,
              fix: "Create a user key on OpenSSH 10.6+ with ssh-keygen -t mldsa44-ed25519, append the new .pub line to authorized_keys, and keep the Ed25519 key until every client is 10.6 or later.",
            },
          ),
        );
      } else if (pqInFile > 0 && experimentalInFile === 0) {
        add(
          makeFinding(
            "PQ_USER_KEY_PRESENT",
            "info",
            "Post-quantum user key present in authorized_keys",
            `${pqInFile} ssh-mldsa44-ed25519 key${pqInFile === 1 ? "" : "s"} can authenticate clients on OpenSSH 10.6 or later.${classicalEd25519Count > 0 ? ` The ${classicalEd25519Count} classical Ed25519 key${classicalEd25519Count === 1 ? " stays as the fallback for older clients." : "s stay as fallback for older clients."}` : ""}`,
            file.path,
            1,
            {
              evidence: `${pqInFile} ssh-mldsa44-ed25519 key${pqInFile === 1 ? "" : "s"}`,
              fix: "Test login with a 10.6 client using -o PubkeyAcceptedAlgorithms=ssh-mldsa44-ed25519 before you retire classical keys.",
            },
          ),
        );
      }
    }

    if (isServerConfig && explicitHostKeyCount > 0 && !pqHostKeyInSshdConfig) {
      add(
        makeFinding(
          "SSHD_HOSTKEY_MISSING_PQ",
          "medium",
          "Explicit HostKey lines omit ssh_host_mldsa44_ed25519_key",
          "sshd_config lists HostKey files explicitly and none is ssh_host_mldsa44_ed25519_key. When HostKey is set explicitly, the 10.6 default paths no longer apply, so the server never offers the hybrid host key.",
          file.path,
          1,
          {
            evidence: `${explicitHostKeyCount} HostKey line${explicitHostKeyCount === 1 ? "" : "s"}, no ssh_host_mldsa44_ed25519_key`,
            fix: "Add: HostKey /etc/ssh/ssh_host_mldsa44_ed25519_key. Create the key on 10.6+ with ssh-keygen -A, then run sshd -t before reload.",
          },
        ),
      );
    }
  }

  findings.sort(
    (a, b) =>
      SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
      (a.file ?? "").localeCompare(b.file ?? "") ||
      (a.line ?? 0) - (b.line ?? 0) ||
      a.code.localeCompare(b.code),
  );

  const summary: AuditSummary = {
    files: cleanFiles.length,
    keyLines: totalKeyLines,
    pqKeyLines,
    experimentalKeyLines,
    findings: findings.length,
    critical: findings.filter((item) => item.severity === "critical").length,
    high: findings.filter((item) => item.severity === "high").length,
    medium: findings.filter((item) => item.severity === "medium").length,
    low: findings.filter((item) => item.severity === "low").length,
    info: findings.filter((item) => item.severity === "info").length,
    truncatedFindings,
  };

  const { verdict, verdictText } = buildVerdict(summary);
  const base = {
    ok: true as const,
    version,
    pqSupported,
    findings,
    summary,
    verdict,
    verdictText,
  };
  const report = renderReport(base, options);
  const script = generateFixScript(options, findings);
  const json = JSON.stringify(
    {
      tool: "openssh-post-quantum-migration-auditor",
      schemaVersion: 1,
      target: "OpenSSH_10.6_ssh-mldsa44-ed25519",
      clientVersion: version,
      pqSupported,
      verdict,
      verdictText,
      summary,
      findings,
      script,
      report,
    },
    null,
    2,
  );

  return { ...base, report, script, json };
}

// ---------------------------------------------------------------------------
// Report, verdict, and fix script
// ---------------------------------------------------------------------------

export function formatSummaryLine(summary: AuditSummary): string {
  return `${summary.files} file(s), ${summary.keyLines} key line(s), ${summary.findings} finding(s): ${summary.critical} critical, ${summary.high} high, ${summary.medium} medium, ${summary.low} low, ${summary.info} info`;
}

export function formatVerdict(verdict: Verdict): string {
  switch (verdict) {
    case "critical":
      return "Critical";
    case "high":
      return "High";
    case "review":
      return "Review";
    case "low":
      return "Low";
    default:
      return "Clean";
  }
}

function buildVerdict(summary: AuditSummary): { verdict: Verdict; verdictText: string } {
  if (summary.critical > 0) {
    return {
      verdict: "critical",
      verdictText:
        "CRITICAL: fix these items before you connect or deploy. They can break authentication or expose private key material.",
    };
  }
  if (summary.high > 0) {
    return {
      verdict: "high",
      verdictText:
        "HIGH: fix the high items. Experimental @openssh.com keys, DSA entries, or ssh-mldsa44-ed25519 lines on pre-10.6 clients break ssh-keygen -R or authentication.",
    };
  }
  if (summary.medium > 0) {
    return {
      verdict: "review",
      verdictText:
        "REVIEW: no critical or high findings. Read the medium items before you finish the migration.",
    };
  }
  if (summary.low > 0) {
    return {
      verdict: "low",
      verdictText:
        "LOW: only low-signal findings. Confirm the file matches the host keys you expect.",
    };
  }
  return {
    verdict: "clean",
    verdictText:
      "NO FINDINGS from these checks. This does not prove the keys are authentic or that the host is not impersonated; verify fingerprints out of band.",
  };
}

const VERSION_SOURCE_LABEL = "pasted ssh -V / ssh -Q key output";

function renderReport(
  result: Omit<AuditResult, "report" | "script" | "json">,
  options: AuditOptions,
): string {
  const lines: string[] = [];
  const versionText = result.version
    ? (result.version.raw.split("\n")[0]?.slice(0, 120) ?? "")
    : "not provided";
  const qKeyCount = parseSshQKey(options.sshQKey).length;
  lines.push("OpenSSH 10.6 post-quantum (ssh-mldsa44-ed25519) migration audit");
  lines.push("");
  lines.push(`Verdict: ${result.verdictText}`);
  lines.push(`Client version: ${versionText} (source: ${VERSION_SOURCE_LABEL}).`);
  lines.push(
    `ssh -Q key: ${qKeyCount > 0 ? `${qKeyCount} algorithm(s), ssh-mldsa44-ed25519 ${result.pqSupported ? "supported" : "not confirmed"}` : "not provided"}.`,
  );
  lines.push(formatSummaryLine(result.summary));
  if (result.summary.truncatedFindings > 0) {
    lines.push(
      `Note: ${result.summary.truncatedFindings} finding(s) were omitted after the ${MAX_FINDINGS}-finding limit.`,
    );
  }
  lines.push("");
  lines.push("--- 1. What was checked ---");
  lines.push(
    "Inputs: known_hosts, authorized_keys, ssh_config, sshd_config, and private key file paths. Files are parsed as text only. Nothing is fetched, no command runs, and private key content is never printed.",
  );
  lines.push(
    "Checks: OpenSSH version vs 10.6, ssh -Q key support for ssh-mldsa44-ed25519, experimental 10.4/10.5 @openssh.com names, ssh-mldsa44-ed25519 lines in known_hosts on pre-10.6 clients, classical Ed25519 fallback in authorized_keys, DSA and no-touch-required entries, HostKeyAlgorithms order, explicit HostKey lines in sshd_config, duplicate and malformed lines, unhashed host names.",
  );
  lines.push("");
  lines.push(`--- 2. Findings (${result.findings.length}) ---`);
  if (result.findings.length === 0) {
    lines.push("  None from these checks.");
  } else {
    for (const finding of result.findings) {
      const location = finding.file
        ? `${finding.file}${finding.line ? `:${finding.line}` : ""}`
        : "client";
      lines.push(
        `[${finding.severity.toUpperCase()}] ${finding.code} - ${finding.title} (${location})`,
      );
      if (finding.evidence) lines.push(`  Evidence: ${finding.evidence}`);
      lines.push(`  ${finding.detail}`);
      if (finding.fix) lines.push(`  Fix: ${finding.fix}`);
    }
  }
  lines.push("");
  lines.push("--- 3. Key facts for recovery ---");
  lines.push(
    "- ssh-keygen -R exits 0 even when it refuses the file. Check that the host line is actually gone, or test ssh-keygen -F <host>.",
  );
  lines.push(
    "- On OpenSSH older than 10.6, ssh-keygen -R and ssh-keygen -H refuse the whole known_hosts file when it contains ssh-mldsa44-ed25519 lines. ssh itself still connects. Remove those lines on old clients, or keep a separate known_hosts file for them.",
  );
  lines.push(
    "- OpenSSH 10.6 (2026-10-06) enabled ssh-mldsa44-ed25519 and dropped the @openssh.com suffix used in 10.4/10.5. Keys from the experimental name must be regenerated or removed.",
  );
  lines.push(
    "- OpenSSH 10.6 lists ssh-mldsa44-ed25519 last in the default HostKeyAlgorithms and PubkeyAcceptedAlgorithms. A client that already knows the host's Ed25519 key keeps using Ed25519 unless known_hosts has only the hybrid key or HostKeyAlgorithms prefers it.",
  );
  lines.push(
    "- ssh-mldsa44-ed25519 is a composite signature: one ML-DSA-44 signature and one Ed25519 signature must both verify. It is not available in FIPS mode.",
  );
  lines.push(
    "- GitLab 19.7 (2026-12-17), GitLab.com, Hugging Face (hf.co, ssh.hf.space, ssh.hf.jobs) accept ssh-mldsa44-ed25519 user keys and host keys, with OpenSSH 10.6+ on the client.",
  );
  lines.push("");
  lines.push(
    "This is a static text audit. It does not verify host key fingerprints, contact servers, or prove that a host is authentic.",
  );
  return lines.join("\n");
}

export function generateFixScript(options: AuditOptions, findings: AuditFinding[]): string {
  const version = parseVersion(options.clientVersion);
  const versionLabel = version ? (version.raw.split(",")[0]?.slice(0, 80) ?? "unknown") : "unknown";
  const highCount = findings.filter((item) => item.severity === "high").length;
  const mediumCount = findings.filter((item) => item.severity === "medium").length;
  return `#!/usr/bin/env bash
# OpenSSH 10.6 post-quantum migration helper
# Client version: ${versionLabel}
# Audit findings: ${highCount} high, ${mediumCount} medium
# Dry-run by default. Pass --apply to back up and edit known_hosts.
# Optional: KNOWN_HOSTS=/path/to/known_hosts ./fix-known-hosts.sh --apply
set -euo pipefail

APPLY=0
if [ "\${1:-}" = "--apply" ]; then
  APPLY=1
fi
KNOWN_HOSTS="\${KNOWN_HOSTS:-$HOME/.ssh/known_hosts}"
PQ_TYPES="ssh-mldsa44-ed25519 ssh-mldsa44-ed25519-cert-v01"
PQ_TYPES="$PQ_TYPES ssh-mldsa44-ed25519@openssh.com ssh-mldsa44-ed25519-cert-v01@openssh.com"

say() { printf '%s\\n' "$*"; }

pq_supported=0
if command -v ssh >/dev/null 2>&1 && ssh -Q key 2>/dev/null | grep -qx 'ssh-mldsa44-ed25519'; then
  pq_supported=1
fi
ssh -V 2>&1 || true
if [ "$pq_supported" -eq 1 ]; then
  say "[ok] ssh -Q key lists ssh-mldsa44-ed25519: this client can use the hybrid host key."
else
  say "[warn] This client does not list ssh-mldsa44-ed25519 in ssh -Q key (OpenSSH older than 10.6)."
  say "       ssh-keygen -R and ssh-keygen -H will refuse a known_hosts file that contains PQ lines."
fi

# 1. Remove experimental @openssh.com ML-DSA lines from known_hosts (any client).
# 2. On clients without PQ support, also remove standard PQ lines so ssh-keygen -R works.
strip_known_hosts() {
  file="$1"
  if [ ! -f "$file" ]; then
    say "[skip] $file not found."
    return 0
  fi
  tmp="\${file}.pq-audit.$$"
  count_file="\${file}.pq-count.$$"
  if [ "$pq_supported" -eq 1 ]; then
    # OpenSSH 10.6+ understands the standard name, so keep it and drop only the experimental name.
    types="ssh-mldsa44-ed25519@openssh.com ssh-mldsa44-ed25519-cert-v01@openssh.com"
  else
    # Pre-10.6 clients cannot parse the standard name; strip both so ssh-keygen -R works again.
    types="$PQ_TYPES"
  fi
  awk -v types="$types" -v countfile="$count_file" '
    BEGIN { n = split(types, t, " "); for (i = 1; i <= n; i++) bad[t[i]] = 1 }
    /^[[:space:]]*$/ { print; next }
    /^[[:space:]]*#/ { print; next }
    {
      off = ($1 ~ /^@/) ? 1 : 0
      if (($(off + 2) in bad)) { removed++; next }
      print
    }
    END { printf "%d", removed > countfile }
  ' "$file" > "$tmp" || { rm -f "$tmp" "$count_file"; say "[error] awk failed on $file"; return 1; }
  removed=$(cat "$count_file" 2>/dev/null || printf '0')
  rm -f "$count_file"
  if [ "$removed" -eq 0 ]; then
    rm -f "$tmp"
    say "[ok] $file: no removable PQ lines."
    return 0
  fi
  if [ "$APPLY" -eq 1 ]; then
    backup="\${file}.bak.$(date +%Y%m%d%H%M%S)"
    cp -p "$file" "$backup"
    mv "$tmp" "$file"
    chmod 600 "$file"
    say "[fixed] $file: removed $removed line(s); backup at $backup"
    if command -v ssh-keygen >/dev/null 2>&1; then
      ssh-keygen -F example.invalid -f "$file" >/dev/null 2>&1 || true
      say "        ssh-keygen can read the file again. Test with: ssh-keygen -F <host> -f $file"
    fi
  else
    rm -f "$tmp"
    say "[dry-run] $file: would remove $removed line(s). Re-run with --apply to edit."
  fi
}

strip_known_hosts "$KNOWN_HOSTS"
if [ -f "\${KNOWN_HOSTS}.old" ]; then
  strip_known_hosts "\${KNOWN_HOSTS}.old"
fi

if [ "$pq_supported" -eq 1 ] && [ "$APPLY" -eq 1 ]; then
  say ""
  say "On OpenSSH 10.6+ you can add a verified hybrid host key:"
  say "  ssh-keyscan -t ssh-mldsa44-ed25519 <host> >> $KNOWN_HOSTS"
  say "  ssh -o HostKeyAlgorithms=ssh-mldsa44-ed25519 <host>"
fi

say ""
say "On servers that ran the 10.4/10.5 experimental ssh-mldsa44-ed25519@openssh.com key:"
say "  ssh-keygen -A                       # 10.6+ creates ssh_host_mldsa44_ed25519_key when missing"
say "  ssh-keygen -t mldsa44-ed25519 -f ~/.ssh/id_mldsa44_ed25519"
say "  sshd -t && systemctl reload ssh     # or ssh"
say "Then remove the old @openssh.com lines from known_hosts, authorized_keys, and ssh_config."
say ""
say "To keep a classical Ed25519 fallback for pre-10.6 clients, leave the ssh-ed25519 lines in known_hosts and authorized_keys until every client reports OpenSSH 10.6 or later."
say ""
say "No changes were made if --apply was not passed."
`;
}

export const SAMPLE_VERSION = "OpenSSH_10.5p1 Ubuntu-6ubuntu0.1, OpenSSL 3.5.1 1 Jul 2025";

export const SAMPLE_QKEY = [
  "ssh-ed25519",
  "ssh-rsa",
  "rsa-sha2-256",
  "rsa-sha2-512",
  "ecdsa-sha2-nistp256",
  "ecdsa-sha2-nistp384",
  "ecdsa-sha2-nistp521",
  "sk-ssh-ed25519@openssh.com",
  "sk-ecdsa-sha2-nistp256@openssh.com",
  "ssh-mldsa44-ed25519@openssh.com",
  "ssh-dss",
].join("\n");

export const SAMPLE_FILES_TEXT = [
  "### file: ~/.ssh/known_hosts",
  "hf.co ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIGNYgm/8BnQtYUvEuKYVv0k7zbhdJO7P+EdZMOlMqVVb",
  "hf.co ssh-mldsa44-ed25519 AAAAE3NzaC1tbGRzYTQ0LWVkMjU1MTkAAAVA2xOEEJMkk3wAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
  "github.com ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl",
  "github.com ssh-mldsa44-ed25519@openssh.com AAAAE3NzaC1tbGRzYTQ0LWVkMjU1MTkAAAVBdummyExperimentalKeyPlaceholderForAudit1234567890",
  "hf.co ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIGNYgm/8BnQtYUvEuKYVv0k7zbhdJO7P+EdZMOlMqVVb",
  "",
  "# Host key rotation on 2026-12-09",
  "",
  "### file: ~/.ssh/authorized_keys",
  "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIExampleExampleExampleExampleExampleExample admin@laptop",
  "ssh-rsa AAAAB3NzaC1yc2EAAAADAQABAAABgQExampleRsaKeyPlaceholder admin@legacy",
  "ssh-dss AAAAB3NzaC1kc3MAAACBAPlaceholderDsaKeyPlaceholder deploy@old",
  'no-touch-required,command="/usr/local/bin/deploy" ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIAnotherExampleAnotherExampleAnother admin@ci',
  "",
  "### file: ~/.ssh/config",
  "Host gitlab.com hf.co",
  "  HostKeyAlgorithms ssh-ed25519,ssh-mldsa44-ed25519@openssh.com",
  "  PubkeyAcceptedAlgorithms ssh-mldsa44-ed25519@openssh.com,ssh-ed25519",
  "",
  "Host legacy-host",
  "  HostKeyAlgorithms ssh-rsa",
  "",
  "### file: ~/.ssh/id_ed25519",
  "-----BEGIN OPENSSH PRIVATE KEY-----", // gitleaks:allow (synthetic placeholder private key fixture, not a real key)
  "b3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQAAAAAAAAABAAAAMwAAAAtzc2gtZW",
  "-----END OPENSSH PRIVATE KEY-----",
].join("\n");

export function sampleFiles(): FileInput[] {
  const parsed = parseFilesText(SAMPLE_FILES_TEXT);
  return parsed.ok ? parsed.files : [];
}
