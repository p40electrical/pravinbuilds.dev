/**
 * Pure helpers for the Dirty Wrap (CVE-2026-145930) kTLS audit.
 * No React, DOM, or network imports, so the same code runs in unit tests,
 * the browser page, and the MCP adapter.
 *
 * The generated Bash script is read-only: it prints findings to stdout and never
 * writes files, edits modprobe rules, loads or unloads modules, or restarts services.
 */

export type HostProfile = "generic" | "ci-runner" | "container-host";
export type Severity = "critical" | "high" | "warn" | "info";
export type KernelVerdict =
  | "vulnerable"
  | "fixed"
  | "not-affected"
  | "rhel8-backport"
  | "vendor-check"
  | "unknown";

export interface AuditOptions {
  profile: HostProfile;
  modprobeDirs: string[];
  dockerSocket: string;
  checkKernel: boolean;
  checkModules: boolean;
  checkModprobe: boolean;
  checkDocker: boolean;
}

export interface ValidationIssue {
  field: string;
  message: string;
}

export interface KernelAssessment {
  release: string;
  verdict: KernelVerdict;
  major: number | null;
  minor: number | null;
  patch: number | null;
  message: string;
}

export interface AuditFinding {
  id: string;
  severity: Severity;
  code: string;
  location: string;
  line: number | null;
  message: string;
  evidence: string;
  nextStep: string;
}

export interface AuditStats {
  critical: number;
  high: number;
  warn: number;
  info: number;
  findings: number;
  evidenceLines: number;
  checks: number;
  okChecks: number;
  truncated: boolean;
}

export interface TriageResult {
  findings: AuditFinding[];
  stats: AuditStats;
  report: string;
  json: string;
}

export interface AuditBundle {
  ok: boolean;
  error: string | null;
  issues: ValidationIssue[];
  options: AuditOptions;
  script: string;
  scriptBytes: number;
  triage: TriageResult;
  report: string;
  json: string;
}

export const DEFAULT_MODPROBE_DIRS: readonly string[] = [
  "/etc/modprobe.d",
  "/run/modprobe.d",
  "/usr/lib/modprobe.d",
  "/lib/modprobe.d",
  "/usr/local/lib/modprobe.d",
];

export const DEFAULT_OPTIONS: AuditOptions = {
  profile: "generic",
  modprobeDirs: [...DEFAULT_MODPROBE_DIRS],
  dockerSocket: "/var/run/docker.sock",
  checkKernel: true,
  checkModules: true,
  checkModprobe: true,
  checkDocker: true,
};

export const MAX_MODPROBE_DIRS = 8;
export const FIXED_RELEASES = ["6.1.195", "6.6.165", "6.12.122", "6.18.68", "7.3.9", "7.4-rc6"];
export const CVE_ID = "CVE-2026-145930";

const MAX_PATH_LENGTH = 200;
const MAX_EVIDENCE_LINES = 6_000;
const MAX_EVIDENCE_LINE_CHARS = 4_096;
const MAX_FINDINGS = 500;
const MAX_EVIDENCE_DISPLAY = 240;
const MAX_MESSAGE_CHARS = 360;
const SAFE_PATH_RE = /^\/(?:[A-Za-z0-9._-]+\/)*[A-Za-z0-9._-]+$/;
const PROFILE_LABELS: Record<HostProfile, string> = {
  generic: "Generic Linux host",
  "ci-runner": "Self-hosted CI runner",
  "container-host": "Container host",
};

export const SAMPLE_EVIDENCE = `### uname -r
6.8.0-45-generic

### /etc/os-release
PRETTY_NAME="Ubuntu 24.04.3 LTS"
ID=ubuntu
VERSION_ID="24.04"

### lsmod
Module                  Size  Used by
tls                    98304  2
bonding               167936  0
nf_tables             331776  12
overlay                221184  4

### /etc/modprobe.d/00-dirtywrap.conf
# Attempt to keep kTLS out
blacklist tls

### docker ps
CONTAINER ID   IMAGE                       COMMAND    CREATED   STATUS   PORTS   NAMES
3f2c1a9b7d10   ghcr.io/acme/ci-runner      "/bin/sh"  2h ago    Up 2h            ci-runner-1
9b8e7f6a5d4c   node:24-bookworm            "node"     5h ago    Up 5h            build-cache

### docker inspect
/ci-runner-1 | privileged=true | pid=host | cap_add=[CAP_SYS_ADMIN]
/build-cache | privileged=false | pid= | cap_add=[]

### /var/run/docker.sock
srw-rw---- 1 root docker 0 Dec 24 08:10 /var/run/docker.sock`;

function trimSlashes(value: string): string {
  let path = value.trim();
  while (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);
  return path;
}

function pathProblem(path: string, label: string): string | null {
  if (!path) return `${label} is required.`;
  if (path.length > MAX_PATH_LENGTH) {
    return `${label} must be ${MAX_PATH_LENGTH} characters or fewer.`;
  }
  if (!path.startsWith("/")) {
    return `${label} must be an absolute path that starts with /.`;
  }
  if (path === "/") return `${label} cannot be the filesystem root.`;
  const segments = path.slice(1).split("/");
  if (segments.some((segment) => segment === "." || segment === "..")) {
    return `${label} cannot contain . or .. path segments.`;
  }
  if (!SAFE_PATH_RE.test(path)) {
    return `${label} can use only letters, numbers, dots, dashes, underscores, and slashes (no spaces or shell characters).`;
  }
  return null;
}

/** Normalize whitespace and trailing slashes without changing the meaning of a path. */
export function normalizeOptions(options: AuditOptions): AuditOptions {
  return {
    profile: options.profile,
    modprobeDirs: options.modprobeDirs.map(trimSlashes),
    dockerSocket: trimSlashes(options.dockerSocket),
    checkKernel: options.checkKernel,
    checkModules: options.checkModules,
    checkModprobe: options.checkModprobe,
    checkDocker: options.checkDocker,
  };
}

/** Validate every option that is interpolated into the generated shell script. */
export function validateOptions(options: AuditOptions): ValidationIssue[] {
  const normalized = normalizeOptions(options);
  const issues: ValidationIssue[] = [];

  if (
    normalized.profile !== "generic" &&
    normalized.profile !== "ci-runner" &&
    normalized.profile !== "container-host"
  ) {
    issues.push({
      field: "profile",
      message: "Profile must be generic, ci-runner, or container-host.",
    });
  }

  if (normalized.modprobeDirs.length === 0) {
    issues.push({ field: "modprobeDirs", message: "Add at least one modprobe.d directory." });
  } else if (normalized.modprobeDirs.length > MAX_MODPROBE_DIRS) {
    issues.push({
      field: "modprobeDirs",
      message: `Use at most ${MAX_MODPROBE_DIRS} modprobe.d directories.`,
    });
  }
  const seenDirs = new Set<string>();
  normalized.modprobeDirs.forEach((dir, index) => {
    const problem = pathProblem(dir, `modprobe.d directory ${index + 1}`);
    if (problem) {
      issues.push({ field: "modprobeDirs", message: problem });
      return;
    }
    if (seenDirs.has(dir)) {
      issues.push({ field: "modprobeDirs", message: `Duplicate modprobe.d directory: ${dir}` });
      return;
    }
    seenDirs.add(dir);
  });

  const socketProblem = pathProblem(normalized.dockerSocket, "Docker socket path");
  if (socketProblem) issues.push({ field: "dockerSocket", message: socketProblem });

  if (
    !normalized.checkKernel &&
    !normalized.checkModules &&
    !normalized.checkModprobe &&
    !normalized.checkDocker
  ) {
    issues.push({ field: "checks", message: "Enable at least one check in the audit script." });
  }

  return issues;
}

/** Parse the modprobe.d directory textarea: one absolute path per line. */
export function parseModprobeDirsInput(value: string): string[] {
  return value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function shortText(value: string, max = MAX_MESSAGE_CHARS): string {
  const singleLine = value.replace(/\s+/g, " ").trim();
  return singleLine.length > max ? `${singleLine.slice(0, max)}...` : singleLine;
}

function normalizeReleaseInput(input: string): string {
  let value = input.trim();
  const procVersion = /Linux version\s+(\S+)/i.exec(value);
  if (procVersion) value = procVersion[1];
  const unamePrefix = /^uname\s+-r\s*[:=]?\s*(\S+)/i.exec(value);
  if (unamePrefix) value = unamePrefix[1];
  const firstToken = value.split(/\s+/)[0] ?? "";
  return firstToken.replace(/^["'`]+|["'`,;]+$/g, "");
}

/**
 * Classify a uname -r release against the Dirty Wrap affected and fixed ranges.
 * Affected: Linux 4.20 through 6.1.194, 6.6.164, 6.12.121, 6.18.67, 7.3.8,
 * 7.4-rc5, plus the RHEL 8.10 4.18.0-553 backport.
 */
export function classifyKernel(input: string): KernelAssessment {
  const release = normalizeReleaseInput(input) || shortText(input, 80);
  const match = /^[vV]?(\d+)\.(\d+)\.(\d+)(.*)$/.exec(release);
  if (!match) {
    return {
      release,
      verdict: "unknown",
      major: null,
      minor: null,
      patch: null,
      message: `Could not parse a kernel version from "${shortText(release, 80)}". Check uname -r and the vendor advisory manually.`,
    };
  }

  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);
  const rest = match[4];

  const assessment = (verdict: KernelVerdict, message: string): KernelAssessment => ({
    release,
    verdict,
    major,
    minor,
    patch,
    message,
  });

  const rcMatch = /^-(?:rc|RC)(\d+)/.exec(rest);
  if (major === 7 && minor === 4 && patch === 0 && rcMatch) {
    const rc = Number(rcMatch[1]);
    if (rc >= 6) {
      return assessment(
        "fixed",
        `Mainline pre-release ${release} includes the kTLS copy-cursor fix (7.4-rc6 and later).`,
      );
    }
    return assessment(
      "vulnerable",
      `Mainline pre-release ${release} predates 7.4-rc6 and is vulnerable to Dirty Wrap (${CVE_ID}); upgrade to 7.4-rc6+ or a fixed stable release.`,
    );
  }

  // Debian bookworm and similar vendor kernels report 6.1.0-<abi>-<arch>, which hides the upstream patch level.
  if (
    major === 6 &&
    minor === 1 &&
    patch === 0 &&
    /^-\d+-(?:amd64|arm64|armhf|armel|cloud-amd64|rt-amd64|686-pae)(?:$|[-+])/.test(rest)
  ) {
    return assessment(
      "vendor-check",
      `Vendor ABI kernel string ${release} hides the upstream patch level; compare the installed kernel package version with Debian bookworm 6.1.195-1 or later, or another fixed vendor build.`,
    );
  }

  if (major === 4 && minor === 18 && patch === 0) {
    const relMatch = /^-(\d+)/.exec(rest);
    const relnum = relMatch ? Number(relMatch[1]) : 0;
    if (relnum >= 553 && (/el8/i.test(rest) || rest === `-${relnum}`)) {
      return assessment(
        "rhel8-backport",
        `RHEL 8.10 kernel ${release} carries the kTLS backport and is reported vulnerable to Dirty Wrap (${CVE_ID}); apply the vendor erratum when available or block tls until then.`,
      );
    }
    return assessment(
      "not-affected",
      `Kernel ${release} predates Linux 4.20 and is outside the upstream affected range; confirm vendor backport status (RHEL 8.10 4.18.0-553 is affected).`,
    );
  }

  if (major < 4 || (major === 4 && minor < 20)) {
    return assessment(
      "not-affected",
      `Kernel ${release} predates Linux 4.20 and is outside the upstream Dirty Wrap affected range; confirm vendor backport status (RHEL 8.10 4.18.0-553 is affected).`,
    );
  }

  if (major > 7 || (major === 7 && minor >= 4)) {
    return assessment(
      "fixed",
      `Kernel ${release} includes the kTLS copy-cursor fix (commit 80a141905909) for ${CVE_ID}.`,
    );
  }

  if (major === 7) {
    if (minor === 3 && patch >= 9) {
      return assessment(
        "fixed",
        `Kernel ${release} is at or above the fixed 7.3.9 release for ${CVE_ID}.`,
      );
    }
    return assessment(
      "vulnerable",
      `Kernel ${release} is in the Dirty Wrap (${CVE_ID}) affected range; fixed releases are ${FIXED_RELEASES.join(", ")}.`,
    );
  }

  if (major === 6) {
    const fixed =
      (minor === 1 && patch >= 195) ||
      (minor === 6 && patch >= 165) ||
      (minor === 12 && patch >= 122) ||
      (minor === 18 && patch >= 68);
    if (fixed) {
      return assessment(
        "fixed",
        `Kernel ${release} is at or above the fixed release for its branch for ${CVE_ID}.`,
      );
    }
    return assessment(
      "vulnerable",
      `Kernel ${release} is in the Dirty Wrap (${CVE_ID}) affected range; fixed releases are ${FIXED_RELEASES.join(", ")}.`,
    );
  }

  return assessment(
    "vulnerable",
    `Kernel ${release} is in the upstream Dirty Wrap (${CVE_ID}) affected range (Linux 4.20 through 7.3.8); fixed releases are ${FIXED_RELEASES.join(", ")}.`,
  );
}

/** Return the fixed release lines for display. */
export function fixedReleaseSummary(): string {
  return FIXED_RELEASES.join(", ");
}

const SCRIPT_TEMPLATE = String.raw`#!/usr/bin/env bash
# Dirty Wrap (CVE-2026-145930) read-only kTLS audit script
# Generated by the Dirty Wrap kTLS Audit Script tool (pravinbuilds.dev/tools/dirty-wrap-ktls-audit/)
# Profile: __PROFILE__ | Checks: kernel=__CHECK_KERNEL__ modules=__CHECK_MODULES__ modprobe=__CHECK_MODPROBE__ docker=__CHECK_DOCKER__
# Read-only: prints findings to stdout and exits 0. It never writes files, edits modprobe rules,
# loads or unloads modules, or restarts services.

set -u

PROFILE='__PROFILE__'
DOCKER_SOCKET='__DOCKER_SOCKET__'
CHECK_KERNEL='__CHECK_KERNEL__'
CHECK_MODULES='__CHECK_MODULES__'
CHECK_MODPROBE='__CHECK_MODPROBE__'
CHECK_DOCKER='__CHECK_DOCKER__'
MODPROBE_DIRS='__MODPROBE_DIRS__'

CRITICAL=0
HIGH=0
WARN=0
INFO=0
OK=0

KREL='unknown'
KVERDICT='unknown'
TLS_LOADED=0
TLS_BUILTIN=0
BONDING_LOADED=0
MODULE_EVIDENCE=0
TLS_STAT_ACTIVE=0
MODPROBE_SCANNED=0
MODPROBE_LOC='modprobe.d'
MODPROBE_FIRST_DIR=''
WEAK_BLACKLIST=''
WEAK_BLACKLIST_COUNT=0
INSTALL_FALSE=''
INSTALL_OTHER=''
DOCKER_SOCKET_PRESENT=0
DOCKER_DAEMON=0
DOCKER_CONTAINERS=''
DOCKER_PRIVILEGED_NAMES=''
DOCKER_PRIVILEGED_COUNT=0

emit() {
  EMIT_SEV="$1"
  EMIT_CODE="$2"
  EMIT_LOC="$3"
  EMIT_MSG="$4"
  case "$EMIT_SEV" in
    CRITICAL) CRITICAL=$((CRITICAL + 1)) ;;
    HIGH) HIGH=$((HIGH + 1)) ;;
    WARN) WARN=$((WARN + 1)) ;;
    INFO) INFO=$((INFO + 1)) ;;
    OK) OK=$((OK + 1)) ;;
  esac
  printf '[%s] %s %s :: %s\n' "$EMIT_SEV" "$EMIT_CODE" "$EMIT_LOC" "$EMIT_MSG"
}

check_kernel() {
  if [ "$CHECK_KERNEL" != '1' ]; then
    return 0
  fi
  KREL="$(uname -r 2>/dev/null || true)"
  if [ -z "$KREL" ]; then
    KREL='unknown'
    KVERDICT='unknown'
    return 0
  fi
  KVERDICT="$(awk -v rel="$KREL" '
    function emitv(v) { print v; exit }
    BEGIN {
      line = rel
      sub(/^[vV]/, "", line)
      if (!match(line, /^[0-9]+\.[0-9]+\.[0-9]+/)) emitv("unknown")
      base = substr(line, RSTART, RLENGTH)
      n = split(base, p, ".")
      maj = p[1] + 0; min = p[2] + 0; pat = p[3] + 0
      rest = substr(line, RLENGTH + 1)
      if (match(rest, /^-(rc|RC)[0-9]+/)) {
        rc = substr(rest, RSTART + 3, RLENGTH - 3) + 0
        if (maj == 7 && min == 4 && pat == 0) {
          if (rc >= 6) emitv("fixed")
          emitv("vulnerable")
        }
      }
      if (maj == 6 && min == 1 && pat == 0 && rest ~ /^-[0-9]+-(amd64|arm64|armhf|armel|cloud-amd64|rt-amd64|686-pae)/) emitv("vendor-check")
      if (maj == 4 && min == 18 && pat == 0) {
        if (match(rest, /^-[0-9]+/)) {
          relnum = substr(rest, RSTART + 1, RLENGTH - 1) + 0
          if (relnum >= 553 && (rest ~ /el8/ || rest == "-" relnum)) emitv("rhel8-backport")
        }
        emitv("not-affected")
      }
      if (maj < 4 || (maj == 4 && min < 20)) emitv("not-affected")
      if (maj > 7) emitv("fixed")
      if (maj == 7) {
        if (min > 4) emitv("fixed")
        if (min == 4) emitv("fixed")
        if (min == 3) {
          if (pat >= 9) emitv("fixed")
          emitv("vulnerable")
        }
        emitv("vulnerable")
      }
      if (maj == 6) {
        if (min == 1) { if (pat >= 195) emitv("fixed"); emitv("vulnerable") }
        if (min == 6) { if (pat >= 165) emitv("fixed"); emitv("vulnerable") }
        if (min == 12) { if (pat >= 122) emitv("fixed"); emitv("vulnerable") }
        if (min == 18) { if (pat >= 68) emitv("fixed"); emitv("vulnerable") }
        emitv("vulnerable")
      }
      emitv("vulnerable")
    }
  ' 2>/dev/null || true)"
  case "$KVERDICT" in
    vulnerable|fixed|not-affected|rhel8-backport|vendor-check) ;;
    *) KVERDICT='unknown' ;;
  esac
  return 0
}

check_modules() {
  if [ "$CHECK_MODULES" != '1' ]; then
    return 0
  fi
  MODSRC=''
  if command -v lsmod >/dev/null 2>&1; then
    MODSRC="$(lsmod 2>/dev/null || true)"
  fi
  if [ -z "$MODSRC" ] && [ -r /proc/modules ]; then
    MODSRC="$(cat /proc/modules 2>/dev/null || true)"
  fi
  if [ -n "$MODSRC" ]; then
    MODULE_EVIDENCE=1
    if printf '%s\n' "$MODSRC" | awk '$1 == "tls" { found = 1 } END { exit(found ? 0 : 1) }'; then
      TLS_LOADED=1
    fi
    if printf '%s\n' "$MODSRC" | awk '$1 == "bonding" { found = 1 } END { exit(found ? 0 : 1) }'; then
      BONDING_LOADED=1
    fi
  fi
  if [ "$TLS_LOADED" = '0' ] && [ -d /sys/module/tls ]; then
    TLS_BUILTIN=1
    MODULE_EVIDENCE=1
  fi
  if [ -r /proc/net/tls_stat ]; then
    TLS_NONZERO="$(awk '$2 ~ /^[1-9][0-9]*$/ { n++ } END { print n + 0 }' /proc/net/tls_stat 2>/dev/null || printf '0')"
    if [ "$TLS_NONZERO" != '0' ]; then
      TLS_STAT_ACTIVE=1
    fi
  fi
  return 0
}

check_modprobe() {
  if [ "$CHECK_MODPROBE" != '1' ]; then
    return 0
  fi
  MODPROBE_SCANNED=1
  for MP_DIR in $MODPROBE_DIRS; do
    if [ ! -d "$MP_DIR" ]; then
      continue
    fi
    if [ -z "$MODPROBE_FIRST_DIR" ]; then
      MODPROBE_FIRST_DIR="$MP_DIR"
    fi
    for MP_FILE in "$MP_DIR"/*.conf; do
      if [ ! -f "$MP_FILE" ]; then
        continue
      fi
      MP_LN=0
      while IFS= read -r MP_RAW || [ -n "$MP_RAW" ]; do
        MP_LN=$((MP_LN + 1))
        MP_LINE="$(printf '%s' "$MP_RAW" | sed 's/^[[:space:]]*//; s/[[:space:]]*$//')"
        if [ -z "$MP_LINE" ]; then
          continue
        fi
        case "$MP_LINE" in
          \#*) continue ;;
        esac
        if printf '%s\n' "$MP_LINE" | grep -Eq '^blacklist[[:space:]]+tls([[:space:]]|$|#)'; then
          WEAK_BLACKLIST_COUNT=$((WEAK_BLACKLIST_COUNT + 1))
          if [ -z "$WEAK_BLACKLIST" ]; then
            WEAK_BLACKLIST="$MP_FILE:$MP_LN"
          fi
        fi
        if printf '%s\n' "$MP_LINE" | grep -Eq '^install[[:space:]]+tls[[:space:]]+'; then
          if printf '%s\n' "$MP_LINE" | grep -Eq '^install[[:space:]]+tls[[:space:]]+(/usr)?/bin/false([[:space:]]*(#.*)?)?$'; then
            if [ -z "$INSTALL_FALSE" ]; then
              INSTALL_FALSE="$MP_FILE:$MP_LN"
            fi
          else
            if [ -z "$INSTALL_OTHER" ]; then
              INSTALL_OTHER="$MP_FILE:$MP_LN:$MP_LINE"
            fi
          fi
        fi
      done < "$MP_FILE"
    done
  done
  if [ -n "$MODPROBE_FIRST_DIR" ]; then
    MODPROBE_LOC="$MODPROBE_FIRST_DIR"
  fi
  return 0
}

check_docker() {
  if [ "$CHECK_DOCKER" != '1' ]; then
    return 0
  fi
  if [ -S "$DOCKER_SOCKET" ] || [ -e "$DOCKER_SOCKET" ]; then
    DOCKER_SOCKET_PRESENT=1
  fi
  if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
    DOCKER_DAEMON=1
    DOCKER_SOCKET_PRESENT=1
    DOCKER_CONTAINERS="$(docker ps -q 2>/dev/null | wc -l | tr -d ' ')"
    DOCKER_IDS="$(docker ps -q 2>/dev/null | head -n 50)"
    for D_CID in $DOCKER_IDS; do
      D_INFO="$(docker inspect --format '{{.Name}}|{{.HostConfig.Privileged}}|{{.HostConfig.PidMode}}|{{.HostConfig.CapAdd}}' "$D_CID" 2>/dev/null || true)"
      if [ -z "$D_INFO" ]; then
        continue
      fi
      D_NAME="$(printf '%s\n' "$D_INFO" | awk -F'|' '{print $1}')"
      D_FLAGS="$(printf '%s\n' "$D_INFO" | awk -F'|' '{print $2 "|" $3 "|" $4}')"
      case "$D_FLAGS" in
        true*|*host*|*SYS_ADMIN*|*ALL*)
          DOCKER_PRIVILEGED_COUNT=$((DOCKER_PRIVILEGED_COUNT + 1))
          if [ -z "$DOCKER_PRIVILEGED_NAMES" ]; then
            DOCKER_PRIVILEGED_NAMES="$D_NAME"
          else
            DOCKER_PRIVILEGED_NAMES="$DOCKER_PRIVILEGED_NAMES $D_NAME"
          fi
          ;;
      esac
    done
  fi
  return 0
}

emit_findings() {
  if [ "$CHECK_KERNEL" = '1' ]; then
    case "$KVERDICT" in
      vulnerable)
        emit HIGH KERNEL_VULNERABLE "$KREL" "Running kernel $KREL is in the Dirty Wrap (CVE-2026-145930) affected range; patch the host to 6.1.195+, 6.6.165+, 6.12.122+, 6.18.68+, 7.3.9+, or 7.4-rc6+."
        ;;
      rhel8-backport)
        emit HIGH KERNEL_RHEL8_BACKPORT "$KREL" "RHEL 8.10 kernel $KREL carries the kTLS backport and is reported vulnerable to CVE-2026-145930; apply the vendor erratum or block tls until then."
        ;;
      fixed)
        emit OK KERNEL_FIXED "$KREL" "Running kernel $KREL includes the kTLS copy-cursor fix (commit 80a141905909) for CVE-2026-145930; confirm the running kernel after reboot."
        ;;
      not-affected)
        emit INFO KERNEL_PRE_420 "$KREL" "Running kernel $KREL is outside the upstream 4.20+ affected range, but vendor backports exist (RHEL 8.10 4.18.0-553 is affected); check the vendor advisory."
        ;;
      vendor-check)
        emit WARN KERNEL_VENDOR_ABI "$KREL" "Vendor ABI kernel string $KREL hides the upstream patch level; compare the kernel package version with the fixed vendor build (Debian bookworm: 6.1.195-1 or later)."
        ;;
      *)
        emit WARN KERNEL_UNKNOWN "$KREL" "Could not parse a kernel version from $KREL; check uname -r and the vendor advisory manually."
        ;;
    esac
  fi

  KERNEL_BAD=0
  case "$KVERDICT" in
    vulnerable|rhel8-backport) KERNEL_BAD=1 ;;
  esac
  KTLS_NOW=0
  if [ "$TLS_LOADED" = '1' ] || [ "$TLS_BUILTIN" = '1' ]; then
    KTLS_NOW=1
  fi

  if [ "$CHECK_MODULES" = '1' ]; then
    if [ "$TLS_BUILTIN" = '1' ]; then
      if [ "$KERNEL_BAD" = '1' ]; then
        emit CRITICAL KTLS_BUILTIN tls "kTLS is built into the running vulnerable kernel; install tls /bin/false cannot block a built-in module, so patch the kernel to a fixed release."
      else
        emit INFO KTLS_BUILTIN tls "kTLS is built into the kernel; verify the running kernel is fixed and inventory kTLS consumers (web servers, NFS-over-TLS, proxies)."
      fi
    elif [ "$TLS_LOADED" = '1' ]; then
      if [ "$KERNEL_BAD" = '1' ]; then
        if [ "$PROFILE" = 'ci-runner' ] || [ "$PROFILE" = 'container-host' ]; then
          emit CRITICAL KTLS_LOADED tls "The tls module is loaded on a vulnerable kernel for a $PROFILE workload; unprivileged local users, CI jobs, or containers can reach the Dirty Wrap kTLS send path."
        else
          emit HIGH KTLS_LOADED tls "The tls module is loaded on a vulnerable kernel; unprivileged local users can reach the Dirty Wrap (CVE-2026-145930) kTLS send path."
        fi
      else
        emit INFO KTLS_LOADED tls "The tls module is loaded; kTLS is the affected subsystem, so confirm the running kernel is fixed and inventory TLS consumers before blocking tls."
      fi
    elif [ "$MODULE_EVIDENCE" = '1' ]; then
      emit OK KTLS_NOT_LOADED tls "The tls module is not loaded; a container cannot load it itself, but host services or modprobe can load it, so add install tls /bin/false and patch the kernel."
    fi
    if [ "$BONDING_LOADED" = '1' ]; then
      emit INFO BONDING_LOADED bonding "The bonding module is loaded; bonding depends on tls and can pull it in even when blacklist tls is configured."
    fi
    if [ "$TLS_STAT_ACTIVE" = '1' ]; then
      emit INFO KTLS_CONSUMERS_ACTIVE /proc/net/tls_stat "Non-zero kTLS counters show active kTLS sockets; inventory consumers before blocking or unloading tls."
    fi
  fi

  if [ "$CHECK_MODPROBE" = '1' ]; then
    if [ -n "$INSTALL_FALSE" ]; then
      emit OK MODPROBE_INSTALL_TLS_BLOCK "$INSTALL_FALSE" "install tls /bin/false is configured; it blocks tls loads even when bonding or an application requests the module."
      if [ "$TLS_LOADED" = '1' ]; then
        emit WARN KTLS_LOADED_DESPITE_BLOCK "$INSTALL_FALSE" "install tls /bin/false is configured but the tls module is loaded right now; unload it or reboot after patching the kernel."
      fi
    else
      emit WARN MODPROBE_MISSING_INSTALL_TLS_BLOCK "$MODPROBE_LOC" "No install tls /bin/false rule was found in the scanned modprobe directories; blacklist tls alone does not block direct loads or dependencies such as bonding."
    fi
    if [ -n "$INSTALL_OTHER" ]; then
      emit WARN MODPROBE_INSTALL_NOT_FALSE "$INSTALL_OTHER" "An install tls rule exists but does not execute /bin/false; review it, because it may still allow tls to load."
    fi
    if [ -n "$WEAK_BLACKLIST" ] && [ -z "$INSTALL_FALSE" ]; then
      if [ "$BONDING_LOADED" = '1' ]; then
        emit HIGH BONDING_BYPASSES_BLACKLIST "$WEAK_BLACKLIST" "blacklist tls is present but bonding is loaded; bonding pulls in tls as a dependency, so the blacklist silently fails. Replace it with install tls /bin/false."
      elif [ "$TLS_LOADED" = '1' ]; then
        emit HIGH MODPROBE_WEAK_BLACKLIST "$WEAK_BLACKLIST" "blacklist tls is present but tls is loaded; blacklist only blocks autoloading, not direct modprobe or dependencies. Replace it with install tls /bin/false."
      else
        emit WARN MODPROBE_WEAK_BLACKLIST "$WEAK_BLACKLIST" "blacklist tls alone does not stop direct modprobe loads or dependencies such as bonding; use install tls /bin/false instead."
      fi
    fi
  fi

  if [ "$CHECK_DOCKER" = '1' ]; then
    if [ "$DOCKER_SOCKET_PRESENT" = '1' ]; then
      emit INFO DOCKER_SOCKET_PRESENT "$DOCKER_SOCKET" "Docker socket $DOCKER_SOCKET is present; containers on this host share the host kernel."
    fi
    if [ "$DOCKER_DAEMON" = '1' ]; then
      emit INFO DOCKER_DAEMON_REACHABLE docker "Docker daemon is reachable; running containers share the host kernel and are not isolated from kernel bugs."
      if [ -n "$DOCKER_CONTAINERS" ]; then
        emit INFO DOCKER_CONTAINERS_RUNNING docker "$DOCKER_CONTAINERS running container(s) detected; updating container images does not change the host kernel."
      fi
      if [ "$DOCKER_PRIVILEGED_COUNT" -gt 0 ]; then
        emit HIGH DOCKER_PRIVILEGED_CONTAINER "$DOCKER_PRIVILEGED_NAMES" "$DOCKER_PRIVILEGED_COUNT container(s) run privileged, with host PID, or with CAP_SYS_ADMIN; remove those settings and treat the host as high risk."
      fi
    fi
    if [ "$KERNEL_BAD" = '1' ] && [ "$KTLS_NOW" = '1' ] && { [ "$DOCKER_SOCKET_PRESENT" = '1' ] || [ "$DOCKER_DAEMON" = '1' ]; }; then
      emit CRITICAL DOCKER_ESCAPE_EXPOSURE docker "Vulnerable kernel, loaded kTLS, and Docker exposure on the same host: a default container can use Dirty Wrap (CVE-2026-145930) for a page-cache write and escape to host root. Patch the host kernel or block tls and unload it."
    fi
  fi
}

main() {
  check_kernel
  if [ "$CHECK_MODULES" = '1' ]; then
    check_modules
  fi
  check_modprobe
  check_docker
  emit_findings
  printf '\nSummary: %d critical, %d high, %d warn, %d info, %d ok\n' "$CRITICAL" "$HIGH" "$WARN" "$INFO" "$OK"
  printf 'Kernel: %s (%s) | Profile: %s | Docker socket: %s\n' "$KREL" "$KVERDICT" "$PROFILE" "$DOCKER_SOCKET"
  printf 'Read-only audit complete. Dirty Wrap (CVE-2026-145930): fixed releases 6.1.195+, 6.6.165+, 6.12.122+, 6.18.68+, 7.3.9+, and 7.4-rc6+; mitigation: install tls /bin/false.\n'
  exit 0
}

main
`;

/** Build the zero-dependency, read-only Bash audit script. */
export function generateAuditScript(options: AuditOptions): string {
  const normalized = normalizeOptions(options);
  return SCRIPT_TEMPLATE.replaceAll("__PROFILE__", normalized.profile)
    .replaceAll("__DOCKER_SOCKET__", normalized.dockerSocket)
    .replaceAll("__CHECK_KERNEL__", normalized.checkKernel ? "1" : "0")
    .replaceAll("__CHECK_MODULES__", normalized.checkModules ? "1" : "0")
    .replaceAll("__CHECK_MODPROBE__", normalized.checkModprobe ? "1" : "0")
    .replaceAll("__CHECK_DOCKER__", normalized.checkDocker ? "1" : "0")
    .replaceAll("__MODPROBE_DIRS__", normalized.modprobeDirs.join(" "));
}

export { PROFILE_LABELS };

type EvidenceSection =
  | "unknown"
  | "kernel"
  | "modules"
  | "modprobe"
  | "os"
  | "docker"
  | "docker-inspect"
  | "docker-sock"
  | "tlsstat";

interface WeakBlacklistRule {
  location: string;
  line: number | null;
  rule: string;
}

interface InstallRule {
  location: string;
  line: number | null;
  rule: string;
}

interface HostFacts {
  kernel: KernelAssessment | null;
  osName: string | null;
  tlsLoaded: boolean;
  tlsBuiltin: boolean;
  moduleEvidence: boolean;
  bondingLoaded: boolean;
  tlsStatActive: boolean;
  modprobeSeen: boolean;
  modprobeLocation: string;
  weakBlacklist: WeakBlacklistRule[];
  installFalse: InstallRule | null;
  installOther: InstallRule | null;
  dockerEnvironment: boolean;
  dockerSocketPresent: boolean;
  dockerDaemonReachable: boolean;
  containersRunning: number | null;
  privilegedContainers: string[];
}

interface ParsedReportLine {
  severity: Severity | "ok";
  code: string;
  location: string;
  message: string;
  raw: string;
}

function emptyFacts(): HostFacts {
  return {
    kernel: null,
    osName: null,
    tlsLoaded: false,
    tlsBuiltin: false,
    moduleEvidence: false,
    bondingLoaded: false,
    tlsStatActive: false,
    modprobeSeen: false,
    modprobeLocation: "modprobe.d",
    weakBlacklist: [],
    installFalse: null,
    installOther: null,
    dockerEnvironment: false,
    dockerSocketPresent: false,
    dockerDaemonReachable: false,
    containersRunning: null,
    privilegedContainers: [],
  };
}

function emptyStats(): AuditStats {
  return {
    critical: 0,
    high: 0,
    warn: 0,
    info: 0,
    findings: 0,
    evidenceLines: 0,
    checks: 0,
    okChecks: 0,
    truncated: false,
  };
}

function parseLocation(location: string): { file: string; line: number | null } {
  const match = /^(.*):(\d+)$/.exec(location);
  if (!match) return { file: location, line: null };
  return { file: match[1], line: Number(match[2]) };
}

function dirnameOf(path: string): string {
  const index = path.lastIndexOf("/");
  return index > 0 ? path.slice(0, index) : path;
}

function parseReportLine(line: string): ParsedReportLine | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith("[")) return null;
  const close = trimmed.indexOf("]");
  if (close < 3) return null;
  const severityToken = trimmed.slice(1, close);
  if (
    severityToken !== "CRITICAL" &&
    severityToken !== "HIGH" &&
    severityToken !== "WARN" &&
    severityToken !== "INFO" &&
    severityToken !== "OK"
  ) {
    return null;
  }
  const afterBracket = trimmed.slice(close + 1);
  if (!afterBracket.startsWith(" ")) return null;
  const body = afterBracket.trimStart();
  const codeEnd = body.indexOf(" ");
  if (codeEnd <= 0) return null;
  const code = body.slice(0, codeEnd);
  if (!/^[A-Z0-9_]+$/.test(code)) return null;
  const afterCode = body.slice(codeEnd + 1);
  const separator = afterCode.indexOf(" :: ");
  if (separator <= 0) return null;
  const location = afterCode.slice(0, separator).trim();
  const message = afterCode.slice(separator + 4).trim();
  if (!location) return null;
  return {
    severity: severityToken === "OK" ? "ok" : (severityToken.toLowerCase() as Severity),
    code,
    location,
    message,
    raw: trimmed,
  };
}

function addUnique(list: WeakBlacklistRule[], entry: WeakBlacklistRule): void {
  if (list.some((item) => item.location === entry.location && item.rule === entry.rule)) return;
  list.push(entry);
}

function addPrivilegedContainer(facts: HostFacts, name: string): void {
  const clean = name.trim() || "unknown";
  if (!facts.privilegedContainers.includes(clean)) facts.privilegedContainers.push(clean);
}

/** Apply a report line produced by the generated script (or hand-written lookalike). */
function applyReportLine(
  parsed: ParsedReportLine,
  facts: HostFacts,
  stats: AuditStats,
): AuditFinding | null {
  stats.checks += 1;
  if (parsed.severity === "ok") stats.okChecks += 1;
  const loc = parseLocation(parsed.location);

  switch (parsed.code) {
    case "KERNEL_VULNERABLE":
    case "KERNEL_RHEL8_BACKPORT":
    case "KERNEL_FIXED":
    case "KERNEL_PRE_420":
    case "KERNEL_VENDOR_ABI":
    case "KERNEL_UNKNOWN":
      if (!facts.kernel) facts.kernel = classifyKernel(parsed.location);
      return null;
    case "KTLS_LOADED":
      facts.moduleEvidence = true;
      facts.tlsLoaded = true;
      return null;
    case "KTLS_BUILTIN":
      facts.moduleEvidence = true;
      facts.tlsBuiltin = true;
      return null;
    case "KTLS_NOT_LOADED":
      facts.moduleEvidence = true;
      return null;
    case "BONDING_LOADED":
      facts.moduleEvidence = true;
      facts.bondingLoaded = true;
      return null;
    case "KTLS_CONSUMERS_ACTIVE":
      facts.tlsStatActive = true;
      return null;
    case "BONDING_BYPASSES_BLACKLIST":
    case "MODPROBE_WEAK_BLACKLIST":
      facts.modprobeSeen = true;
      addUnique(facts.weakBlacklist, {
        location: loc.file,
        line: loc.line,
        rule: "blacklist tls",
      });
      return null;
    case "MODPROBE_INSTALL_TLS_BLOCK":
      facts.modprobeSeen = true;
      facts.installFalse = {
        location: loc.file,
        line: loc.line,
        rule: "install tls /bin/false",
      };
      return null;
    case "MODPROBE_INSTALL_NOT_FALSE":
      facts.modprobeSeen = true;
      facts.installOther = {
        location: loc.file,
        line: loc.line,
        rule: parsed.message,
      };
      return null;
    case "MODPROBE_MISSING_INSTALL_TLS_BLOCK":
      facts.modprobeSeen = true;
      facts.modprobeLocation = parsed.location || "modprobe.d";
      return null;
    case "KTLS_LOADED_DESPITE_BLOCK":
      facts.modprobeSeen = true;
      facts.tlsLoaded = true;
      if (!facts.installFalse) {
        facts.installFalse = {
          location: loc.file,
          line: loc.line,
          rule: "install tls /bin/false",
        };
      }
      return null;
    case "DOCKER_SOCKET_PRESENT":
      facts.dockerEnvironment = true;
      facts.dockerSocketPresent = true;
      return null;
    case "DOCKER_DAEMON_REACHABLE":
      facts.dockerEnvironment = true;
      facts.dockerDaemonReachable = true;
      return null;
    case "DOCKER_CONTAINERS_RUNNING": {
      facts.dockerEnvironment = true;
      const countMatch = /^(\d+)/.exec(parsed.message);
      if (countMatch) facts.containersRunning = Number(countMatch[1]);
      return null;
    }
    case "DOCKER_PRIVILEGED_CONTAINER":
      facts.dockerEnvironment = true;
      facts.dockerDaemonReachable = true;
      for (const name of parsed.location.split(/\s+/).filter(Boolean)) {
        addPrivilegedContainer(facts, name);
      }
      return null;
    case "DOCKER_ESCAPE_EXPOSURE":
      facts.dockerEnvironment = true;
      facts.dockerSocketPresent = true;
      return null;
    default:
      return null;
  }
}

function classifySection(label: string): EvidenceSection {
  const lower = label.toLowerCase();
  if (lower.includes("os-release")) return "os";
  if (lower.includes("tls_stat") || lower.includes("ktls_stat")) return "tlsstat";
  if (lower.includes("uname") || lower.includes("kernel")) return "kernel";
  if (lower.includes("lsmod") || lower.includes("proc/modules")) return "modules";
  if (lower.includes("docker.sock") || lower.includes("/var/run/docker.sock")) {
    return "docker-sock";
  }
  if (lower.includes("docker inspect")) return "docker-inspect";
  if (lower.includes("docker") || lower.includes("container")) return "docker";
  if (
    lower.includes("modprobe") ||
    /^\/(?:etc|run|usr\/lib|lib|usr\/local\/lib)\/modprobe\.d(?:\/|$)/.test(label.trim())
  ) {
    return "modprobe";
  }
  return "unknown";
}

function looksLikeKernelLine(line: string): string | null {
  const linuxVersion = /Linux version\s+(\S+)/i.exec(line);
  if (linuxVersion) return linuxVersion[1];
  const unameLine = /^uname\s+-r\s*[:=]?\s*(\S+)/i.exec(line);
  if (unameLine) return unameLine[1];
  if (/^[vV]?\d+\.\d+\.\d+[A-Za-z0-9._+-]*$/.test(line.trim())) return line.trim();
  return null;
}

function applyLsmodLine(line: string, facts: HostFacts): boolean {
  const match = /^([A-Za-z0-9_]+)\s+(\d+)\s+(\d+)/.exec(line.trim());
  if (!match) return false;
  facts.moduleEvidence = true;
  if (match[1] === "tls") facts.tlsLoaded = true;
  if (match[1] === "bonding") facts.bondingLoaded = true;
  return true;
}

function applyModprobeRule(
  rawLine: string,
  file: string | null,
  lineNumber: number,
  facts: HostFacts,
): void {
  let line = rawLine.trim();
  let effectiveFile = file;
  const prefixed = /^(\/[^\s:]+):\s*(.+)$/.exec(line);
  if (prefixed) {
    effectiveFile = prefixed[1];
    line = prefixed[2].trim();
  }
  if (!line || line.startsWith("#")) return;
  facts.modprobeSeen = true;
  if (effectiveFile) facts.modprobeLocation = dirnameOf(effectiveFile);
  const lower = line.toLowerCase();
  if (lower.startsWith("blacklist")) {
    const rule = /^blacklist[ \t]+tls(?:[ \t]*(?:#.*)?)?$/i.exec(line);
    if (rule) {
      addUnique(facts.weakBlacklist, {
        location: effectiveFile ?? facts.modprobeLocation,
        line: effectiveFile ? lineNumber : null,
        rule: line,
      });
    }
    return;
  }
  if (lower.startsWith("install")) {
    const rule = /^install[ \t]+tls[ \t]+(.*)$/i.exec(line);
    if (!rule) return;
    const command = rule[1].trim();
    const isFalse = /^(?:\/usr)?\/bin\/false(?:[ \t]*(?:#.*)?)?$/.test(command);
    const entry: InstallRule = {
      location: effectiveFile ?? facts.modprobeLocation,
      line: effectiveFile ? lineNumber : null,
      rule: line,
    };
    if (isFalse) {
      if (!facts.installFalse) facts.installFalse = entry;
    } else if (!facts.installOther) {
      facts.installOther = entry;
    }
  }
}

function applyDockerInspectLine(line: string, facts: HostFacts): void {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith("$")) return;
  facts.dockerEnvironment = true;
  facts.dockerDaemonReachable = true;
  const lower = trimmed.toLowerCase();
  const pipeParts = trimmed.split("|").map((part) => part.trim());
  const flags = pipeParts.length > 1 ? pipeParts.slice(1).join("|").toLowerCase() : lower;
  const privileged =
    /\bprivileged=true\b/.test(flags) ||
    /\bpid=host\b/.test(flags) ||
    /\bsys_admin\b/.test(flags) ||
    /\bcap_add=\[all\]/.test(flags) ||
    /"privileged"\s*:\s*true/.test(lower);
  if (!privileged) return;
  const jsonName = /"name"\s*:\s*"\/?([^"]+)"/.exec(lower);
  const pipeName = pipeParts.length > 1 ? pipeParts[0].replace(/^"|"$/g, "") : "";
  addPrivilegedContainer(facts, jsonName?.[1] ?? pipeName ?? "unknown");
}

/** Parse report lines and raw host evidence into a single facts model. */
function parseEvidence(
  evidence: string,
  facts: HostFacts,
  stats: AuditStats,
): { findings: AuditFinding[]; truncated: boolean } {
  const normalized = evidence.replace(/\r\n?/g, "\n");
  const rawLines = normalized.split("\n");
  const linesToProcess = Math.min(rawLines.length, MAX_EVIDENCE_LINES);
  let truncated = rawLines.length > MAX_EVIDENCE_LINES;
  const extraFindings: AuditFinding[] = [];

  let section: EvidenceSection = "unknown";
  let modprobeFile: string | null = null;
  let modprobeLineNumber = 0;
  let sawDockerPsHeader = false;

  for (let index = 0; index < linesToProcess; index += 1) {
    let line = rawLines[index];
    if (line.length > MAX_EVIDENCE_LINE_CHARS) {
      line = line.slice(0, MAX_EVIDENCE_LINE_CHARS);
      truncated = true;
    }
    stats.evidenceLines += 1;
    const trimmed = line.trim();

    const report = parseReportLine(trimmed);
    if (report) {
      const extra = applyReportLine(report, facts, stats);
      if (extra) extraFindings.push(extra);
      continue;
    }

    if (trimmed.startsWith("###")) {
      const label = trimmed.replace(/^#+\s*/, "").trim();
      section = classifySection(label);
      modprobeFile = section === "modprobe" && label.startsWith("/") ? label : null;
      modprobeLineNumber = 0;
      sawDockerPsHeader = false;
      if (section === "modules") facts.moduleEvidence = true;
      if (section === "docker-sock") facts.dockerEnvironment = true;
      if (section === "docker-inspect") {
        facts.dockerEnvironment = true;
        facts.dockerDaemonReachable = true;
      }
      if (section === "modprobe") facts.modprobeSeen = true;
      continue;
    }

    if (!trimmed || trimmed.startsWith("==")) continue;

    if (section === "kernel") {
      if (trimmed.startsWith("#")) continue;
      if (!facts.kernel) {
        const release = looksLikeKernelLine(trimmed) ?? trimmed.split(/\s+/)[0];
        if (release) facts.kernel = classifyKernel(release);
      }
      continue;
    }

    if (section === "os") {
      const pretty = /^PRETTY_NAME="?([^"]+)"?$/.exec(trimmed);
      if (pretty) facts.osName = pretty[1];
      continue;
    }

    if (section === "modules") {
      applyLsmodLine(trimmed, facts);
      continue;
    }

    if (section === "modprobe") {
      modprobeLineNumber += 1;
      if (trimmed.startsWith("#")) continue;
      applyModprobeRule(trimmed, modprobeFile, modprobeLineNumber, facts);
      continue;
    }

    if (section === "docker-sock") {
      if (trimmed.startsWith("#")) continue;
      facts.dockerEnvironment = true;
      facts.dockerSocketPresent = true;
      continue;
    }

    if (section === "docker-inspect") {
      applyDockerInspectLine(trimmed, facts);
      continue;
    }

    if (section === "docker") {
      if (trimmed.startsWith("$") || trimmed.startsWith("#")) continue;
      if (/^CONTAINER ID\b/i.test(trimmed)) {
        sawDockerPsHeader = true;
        facts.dockerEnvironment = true;
        facts.dockerDaemonReachable = true;
        continue;
      }
      const socketLine = /^socket\s+(\/\S+)/i.exec(trimmed);
      if (socketLine) {
        facts.dockerEnvironment = true;
        facts.dockerSocketPresent = true;
        continue;
      }
      if (trimmed.includes("docker.sock")) {
        facts.dockerEnvironment = true;
        facts.dockerSocketPresent = true;
        continue;
      }
      const containerCount = /^containers\s+(\d+)/i.exec(trimmed);
      if (containerCount) {
        facts.dockerEnvironment = true;
        facts.containersRunning = Number(containerCount[1]);
        continue;
      }
      if (/^privileged\s+/i.test(trimmed)) {
        facts.dockerEnvironment = true;
        facts.dockerDaemonReachable = true;
        const name = trimmed.split(/\s+/)[1] ?? "unknown";
        addPrivilegedContainer(facts, name);
        continue;
      }
      if (sawDockerPsHeader) {
        facts.containersRunning = (facts.containersRunning ?? 0) + 1;
        continue;
      }
      if (/\bprivileged\b|"privileged"\s*:/.test(trimmed.toLowerCase())) {
        applyDockerInspectLine(trimmed, facts);
      }
      continue;
    }

    if (section === "tlsstat") {
      const fields = trimmed.split(/\s+/);
      if (fields.length >= 2 && /^[1-9]\d*$/.test(fields[1])) facts.tlsStatActive = true;
      continue;
    }

    // Unknown section: accept common raw snippets without headings.
    const kernelLine = looksLikeKernelLine(trimmed);
    if (kernelLine && !facts.kernel) {
      facts.kernel = classifyKernel(kernelLine);
      continue;
    }
    if (/^(?:blacklist|install)[ \t]+tls\b/i.test(trimmed)) {
      applyModprobeRule(trimmed, null, 0, facts);
      continue;
    }
    if (/^(?:tls|bonding)\s+\d+\s+\d+/.test(trimmed)) {
      applyLsmodLine(trimmed, facts);
    }
  }

  return { findings: extraFindings, truncated };
}

/** Return a concise remediation hint for a finding code. */
export function nextStepForCode(code: string, severity: Severity): string {
  switch (code) {
    case "KERNEL_VULNERABLE":
      return "Patch the host kernel to 6.1.195+, 6.6.165+, 6.12.122+, 6.18.68+, 7.3.9+, or 7.4-rc6+ (or a fixed vendor build), then reboot and confirm the running kernel with uname -r.";
    case "KERNEL_RHEL8_BACKPORT":
      return "Apply the RHEL 8.10 kernel erratum with the kTLS fix when available; until then add install tls /bin/false and unload tls or reboot.";
    case "KERNEL_VENDOR_ABI":
      return "Check the installed kernel package version with dpkg-query or rpm -q and compare it with the fixed vendor build.";
    case "KERNEL_UNKNOWN":
      return "Record uname -r and check the vendor advisory manually instead of assuming the host is safe.";
    case "KERNEL_PRE_420":
      return "Confirm with the vendor whether a kTLS fix was backported (RHEL 8.10 4.18.0-553 is reported affected).";
    case "KTLS_LOADED":
    case "KTLS_BUILTIN":
      return severity === "info"
        ? "Confirm the running kernel is fixed and inventory kTLS consumers before blocking or unloading tls."
        : "Patch the kernel; if kTLS is not required, add install tls /bin/false to /etc/modprobe.d/dirtywrap.conf and unload tls (or reboot) during a maintenance window.";
    case "KTLS_NOT_LOADED":
      return "Add install tls /bin/false so host services or bonding cannot load tls before the kernel is patched.";
    case "BONDING_LOADED":
      return "Check whether bonding pulled in tls; plan an interface failover before unloading bonding or tls.";
    case "KTLS_CONSUMERS_ACTIVE":
      return "Inventory TLS consumers (web servers, NFS-over-TLS, proxies) before blocking tls.";
    case "BONDING_BYPASSES_BLACKLIST":
    case "MODPROBE_WEAK_BLACKLIST":
      return "Replace blacklist tls with install tls /bin/false in /etc/modprobe.d/dirtywrap.conf, then unload tls or reboot during a maintenance window.";
    case "MODPROBE_MISSING_INSTALL_TLS_BLOCK":
      return "Add install tls /bin/false to a file in /etc/modprobe.d (for example dirtywrap.conf) if kTLS is not required.";
    case "MODPROBE_INSTALL_NOT_FALSE":
      return "Replace the custom install tls rule with install tls /bin/false unless you have a reviewed reason to allow tls.";
    case "KTLS_LOADED_DESPITE_BLOCK":
      return "Unload tls after confirming no bonding or kTLS consumers need it, or reboot so the install rule takes effect.";
    case "DOCKER_SOCKET_PRESENT":
      return "Treat containers as sharing the host kernel; patch the host kernel rather than only rebuilding images.";
    case "DOCKER_DAEMON_REACHABLE":
      return "Patch the host kernel and avoid privileged containers; container image rebuilds do not change the kernel.";
    case "DOCKER_CONTAINERS_RUNNING":
      return "Updating images does not change the host kernel; patch the host and recreate containers after reboot.";
    case "DOCKER_PRIVILEGED_CONTAINER":
      return "Remove privileged mode, host PID, and CAP_SYS_ADMIN unless a reviewed workload requires them.";
    case "DOCKER_ESCAPE_EXPOSURE":
      return "Patch the host kernel or add install tls /bin/false and unload tls, then confirm lsmod no longer lists tls before relying on containers.";
    default:
      return "Review the finding on the host before changing anything.";
  }
}

type FindingDraft = Omit<AuditFinding, "id" | "nextStep">;

function analyzeFacts(facts: HostFacts, options: AuditOptions): AuditFinding[] {
  const drafts: FindingDraft[] = [];
  const push = (
    severity: Severity,
    code: string,
    location: string,
    line: number | null,
    message: string,
    evidence = "",
  ) => {
    drafts.push({ severity, code, location, line, message, evidence });
  };

  const kernel = facts.kernel;
  const kernelBad = kernel?.verdict === "vulnerable" || kernel?.verdict === "rhel8-backport";
  const ktlsPresent = facts.tlsLoaded || facts.tlsBuiltin;
  const dockerExposed = facts.dockerSocketPresent || facts.dockerDaemonReachable;
  const elevatedProfile = options.profile === "ci-runner" || options.profile === "container-host";

  if (kernel) {
    if (kernel.verdict === "vulnerable") {
      push("high", "KERNEL_VULNERABLE", kernel.release, null, kernel.message, kernel.release);
    } else if (kernel.verdict === "rhel8-backport") {
      push("high", "KERNEL_RHEL8_BACKPORT", kernel.release, null, kernel.message, kernel.release);
    } else if (kernel.verdict === "vendor-check") {
      push("warn", "KERNEL_VENDOR_ABI", kernel.release, null, kernel.message, kernel.release);
    } else if (kernel.verdict === "not-affected") {
      push("info", "KERNEL_PRE_420", kernel.release, null, kernel.message, kernel.release);
    } else if (kernel.verdict === "unknown") {
      push("warn", "KERNEL_UNKNOWN", kernel.release, null, kernel.message, kernel.release);
    }
  }

  if (facts.moduleEvidence) {
    if (facts.tlsBuiltin) {
      if (kernelBad) {
        push(
          "critical",
          "KTLS_BUILTIN",
          "tls",
          null,
          `kTLS is built into the vulnerable kernel${kernel?.release ? ` ${kernel.release}` : ""}; install tls /bin/false cannot block a built-in module, so patch the kernel to a fixed release.`,
          kernel?.release ?? "",
        );
      } else {
        push(
          "info",
          "KTLS_BUILTIN",
          "tls",
          null,
          "kTLS is built into the kernel; verify the running kernel is fixed and inventory kTLS consumers (web servers, NFS-over-TLS, proxies).",
        );
      }
    } else if (facts.tlsLoaded) {
      if (kernelBad) {
        if (elevatedProfile) {
          push(
            "critical",
            "KTLS_LOADED",
            "tls",
            null,
            `The tls module is loaded on a vulnerable kernel for a ${options.profile} workload; unprivileged local users, CI jobs, or containers can reach the Dirty Wrap (${CVE_ID}) kTLS send path.`,
          );
        } else {
          push(
            "high",
            "KTLS_LOADED",
            "tls",
            null,
            `The tls module is loaded on a vulnerable kernel; unprivileged local users can reach the Dirty Wrap (${CVE_ID}) kTLS send path.`,
          );
        }
      } else {
        push(
          "info",
          "KTLS_LOADED",
          "tls",
          null,
          "The tls module is loaded; kTLS is the affected subsystem, so confirm the running kernel is fixed and inventory TLS consumers before blocking tls.",
        );
      }
    } else if (kernelBad) {
      push(
        "info",
        "KTLS_NOT_LOADED",
        "tls",
        null,
        "The tls module is not loaded; a container cannot load it itself, but host services or modprobe can load it, so add install tls /bin/false and patch the kernel.",
      );
    }

    if (facts.bondingLoaded) {
      push(
        "info",
        "BONDING_LOADED",
        "bonding",
        null,
        "The bonding module is loaded; bonding depends on tls and can pull it in even when blacklist tls is configured.",
      );
    }
    if (facts.tlsStatActive) {
      push(
        "info",
        "KTLS_CONSUMERS_ACTIVE",
        "/proc/net/tls_stat",
        null,
        "Non-zero kTLS counters show active kTLS sockets; inventory consumers before blocking or unloading tls.",
      );
    }
  }

  if (facts.modprobeSeen) {
    if (facts.installFalse) {
      if (facts.tlsLoaded && !facts.tlsBuiltin) {
        push(
          "warn",
          "KTLS_LOADED_DESPITE_BLOCK",
          facts.installFalse.location,
          facts.installFalse.line,
          "install tls /bin/false is configured but the tls module is loaded right now; unload it or reboot after patching the kernel.",
          facts.installFalse.rule,
        );
      }
    } else {
      push(
        "warn",
        "MODPROBE_MISSING_INSTALL_TLS_BLOCK",
        facts.modprobeLocation,
        null,
        "No install tls /bin/false rule was found in the scanned modprobe directories; blacklist tls alone does not block direct loads or dependencies such as bonding.",
      );
    }
    if (facts.installOther) {
      push(
        "warn",
        "MODPROBE_INSTALL_NOT_FALSE",
        facts.installOther.location,
        facts.installOther.line,
        "An install tls rule exists but does not execute /bin/false; review it, because it may still allow tls to load.",
        facts.installOther.rule,
      );
    }
    if (!facts.installFalse) {
      for (const rule of facts.weakBlacklist) {
        if (facts.bondingLoaded) {
          push(
            "high",
            "BONDING_BYPASSES_BLACKLIST",
            rule.location,
            rule.line,
            "blacklist tls is present but bonding is loaded; bonding pulls in tls as a dependency, so the blacklist silently fails. Replace it with install tls /bin/false.",
            rule.rule,
          );
        } else if (facts.tlsLoaded) {
          push(
            "high",
            "MODPROBE_WEAK_BLACKLIST",
            rule.location,
            rule.line,
            "blacklist tls is present but tls is loaded; blacklist only blocks autoloading, not direct modprobe or dependencies. Replace it with install tls /bin/false.",
            rule.rule,
          );
        } else {
          push(
            "warn",
            "MODPROBE_WEAK_BLACKLIST",
            rule.location,
            rule.line,
            "blacklist tls alone does not stop direct modprobe loads or dependencies such as bonding; use install tls /bin/false instead.",
            rule.rule,
          );
        }
      }
    }
  }

  if (facts.dockerEnvironment) {
    if (facts.dockerSocketPresent) {
      push(
        "info",
        "DOCKER_SOCKET_PRESENT",
        options.dockerSocket,
        null,
        `Docker socket ${options.dockerSocket} is present; containers on this host share the host kernel.`,
      );
    }
    if (facts.dockerDaemonReachable) {
      push(
        "info",
        "DOCKER_DAEMON_REACHABLE",
        "docker",
        null,
        "Docker daemon is reachable; running containers share the host kernel and are not isolated from kernel bugs.",
      );
    }
    if (facts.containersRunning !== null && facts.containersRunning > 0) {
      push(
        "info",
        "DOCKER_CONTAINERS_RUNNING",
        "docker",
        null,
        `${facts.containersRunning} running container(s) detected; updating container images does not change the host kernel.`,
      );
    }
    for (const name of facts.privilegedContainers) {
      push(
        "high",
        "DOCKER_PRIVILEGED_CONTAINER",
        name,
        null,
        `Container ${name} runs privileged, with host PID, or with CAP_SYS_ADMIN; remove those settings and treat the host as high risk.`,
      );
    }
    if (kernelBad && ktlsPresent && dockerExposed) {
      push(
        "critical",
        "DOCKER_ESCAPE_EXPOSURE",
        "docker",
        null,
        `Vulnerable kernel${kernel?.release ? ` ${kernel.release}` : ""}, loaded kTLS, and Docker exposure on the same host: a default container can use Dirty Wrap (${CVE_ID}) for a page-cache write and escape to host root. Patch the host kernel or block tls and unload it.`,
      );
    }
  }

  const severityOrder: Record<Severity, number> = { critical: 0, high: 1, warn: 2, info: 3 };
  return drafts
    .map((draft, index) => ({ draft, index }))
    .sort((a, b) => {
      const diff = severityOrder[a.draft.severity] - severityOrder[b.draft.severity];
      return diff !== 0 ? diff : a.index - b.index;
    })
    .map(({ draft }, index) => ({
      id: `F${index + 1}`,
      ...draft,
      nextStep: nextStepForCode(draft.code, draft.severity),
    }));
}

function renderReport(
  options: AuditOptions,
  facts: HostFacts,
  findings: AuditFinding[],
  stats: AuditStats,
): string {
  const lines: string[] = [];
  const kernelLabel = facts.kernel
    ? `${facts.kernel.release} (${facts.kernel.verdict})`
    : "not provided";
  lines.push(`Dirty Wrap (${CVE_ID}) kTLS audit triage`);
  lines.push(
    `Profile: ${options.profile} | Kernel: ${kernelLabel}${facts.osName ? ` | OS: ${facts.osName}` : ""}`,
  );
  lines.push(
    `Summary: ${stats.critical} critical, ${stats.high} high, ${stats.warn} warn, ${stats.info} info, ${stats.findings} finding(s)`,
  );
  lines.push(
    `Evidence lines processed: ${stats.evidenceLines.toLocaleString("en-US")}${stats.truncated ? " (truncated at a safety limit)" : ""} | Checks parsed: ${stats.checks} | OK checks: ${stats.okChecks}`,
  );
  lines.push("");
  lines.push(
    "Signals: tls=" +
      (facts.tlsBuiltin
        ? "built-in"
        : facts.tlsLoaded
          ? "loaded"
          : facts.moduleEvidence
            ? "not loaded"
            : "unknown") +
      ` | bonding=${facts.bondingLoaded ? "loaded" : facts.moduleEvidence ? "not loaded" : "unknown"}` +
      ` | modprobe=${!facts.modprobeSeen ? "unknown" : facts.installFalse ? "install tls /bin/false" : facts.weakBlacklist.length > 0 ? "weak blacklist tls" : "no install block"}` +
      ` | docker=${facts.dockerEnvironment ? `${facts.dockerSocketPresent ? "socket" : "daemon"}${facts.privilegedContainers.length > 0 ? `, ${facts.privilegedContainers.length} privileged` : ""}` : "unknown"}`,
  );
  lines.push("");

  if (findings.length === 0) {
    lines.push(
      "No findings. This means the pasted evidence did not match any audit rule; it does not prove the host is clean or patched.",
    );
    return lines.join("\n").trimEnd();
  }

  const labels: Record<Severity, string> = {
    critical: "CRITICAL",
    high: "HIGH",
    warn: "WARN",
    info: "INFO",
  };
  for (const severity of ["critical", "high", "warn", "info"] as const) {
    const group = findings.filter((finding) => finding.severity === severity);
    if (group.length === 0) continue;
    lines.push(`${labels[severity]} (${group.length})`);
    lines.push("-".repeat(labels[severity].length + group.length.toString().length + 3));
    for (const finding of group) {
      const location =
        finding.line !== null && !finding.location.includes(`:${finding.line}`)
          ? `${finding.location}:${finding.line}`
          : finding.location;
      lines.push(`[${finding.code}] ${location}`);
      lines.push(`  ${finding.message}`);
      if (finding.evidence)
        lines.push(`  Evidence: ${shortText(finding.evidence, MAX_EVIDENCE_DISPLAY)}`);
      lines.push(`  Next: ${finding.nextStep}`);
    }
    lines.push("");
  }
  lines.push(
    "Reminder: updating container images does not change the host kernel. Patch the kernel to 6.1.195+, 6.6.165+, 6.12.122+, 6.18.68+, 7.3.9+, or 7.4-rc6+, or add install tls /bin/false and unload tls before relying on it.",
  );
  return lines.join("\n").trimEnd();
}

/** Triage pasted script output or raw host evidence for Dirty Wrap exposure. */
export function triageEvidence(evidence: string, options: AuditOptions): TriageResult {
  const normalizedOptions = normalizeOptions(options);
  const facts = emptyFacts();
  const stats = emptyStats();
  const parsed = parseEvidence(evidence, facts, stats);
  const allFindings = [...analyzeFacts(facts, normalizedOptions), ...parsed.findings];
  let truncated = parsed.truncated;

  const severityOrder: Record<Severity, number> = { critical: 0, high: 1, warn: 2, info: 3 };
  const deduped: AuditFinding[] = [];
  const seen = new Set<string>();
  for (const finding of allFindings) {
    const key = `${finding.severity}|${finding.code}|${finding.location}|${finding.line ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(finding);
  }
  deduped.sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity]);

  let limited = deduped;
  if (limited.length > MAX_FINDINGS) {
    limited = limited.slice(0, MAX_FINDINGS);
    truncated = true;
  }
  const findings = limited.map((finding, index) => ({ ...finding, id: `F${index + 1}` }));

  stats.critical = findings.filter((finding) => finding.severity === "critical").length;
  stats.high = findings.filter((finding) => finding.severity === "high").length;
  stats.warn = findings.filter((finding) => finding.severity === "warn").length;
  stats.info = findings.filter((finding) => finding.severity === "info").length;
  stats.findings = findings.length;
  stats.truncated = truncated;

  const report = renderReport(normalizedOptions, facts, findings, stats);
  const json = JSON.stringify(
    {
      cve: CVE_ID,
      name: "Dirty Wrap",
      profile: normalizedOptions.profile,
      kernel: facts.kernel
        ? {
            release: facts.kernel.release,
            verdict: facts.kernel.verdict,
            major: facts.kernel.major,
            minor: facts.kernel.minor,
            patch: facts.kernel.patch,
          }
        : null,
      osName: facts.osName,
      signals: {
        tlsLoaded: facts.tlsLoaded,
        tlsBuiltin: facts.tlsBuiltin,
        moduleEvidence: facts.moduleEvidence,
        bondingLoaded: facts.bondingLoaded,
        tlsStatActive: facts.tlsStatActive,
        modprobeSeen: facts.modprobeSeen,
        weakBlacklist: facts.weakBlacklist,
        installTlsFalse: facts.installFalse,
        installOther: facts.installOther,
        dockerEnvironment: facts.dockerEnvironment,
        dockerSocketPresent: facts.dockerSocketPresent,
        dockerDaemonReachable: facts.dockerDaemonReachable,
        containersRunning: facts.containersRunning,
        privilegedContainers: facts.privilegedContainers,
      },
      summary: stats,
      findings,
    },
    null,
    2,
  );

  return { findings, stats, report, json };
}

/** Build the script and triage bundle for the UI and MCP adapter. */
export function buildAuditBundle(options: AuditOptions, evidence: string): AuditBundle {
  const normalized = normalizeOptions(options);
  const issues = validateOptions(normalized);
  if (issues.length > 0) {
    return {
      ok: false,
      error: issues[0]?.message ?? "Check the audit settings.",
      issues,
      options: normalized,
      script: "",
      scriptBytes: 0,
      triage: {
        findings: [],
        stats: emptyStats(),
        report: "",
        json: "{}",
      },
      report: "",
      json: "{}",
    };
  }

  const script = generateAuditScript(normalized);
  const triage = triageEvidence(evidence, normalized);
  return {
    ok: true,
    error: null,
    issues: [],
    options: normalized,
    script,
    scriptBytes: new TextEncoder().encode(script).byteLength,
    triage,
    report: triage.report,
    json: triage.json,
  };
}
