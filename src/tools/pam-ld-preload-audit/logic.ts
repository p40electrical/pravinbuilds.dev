/**
 * Pure Linux PAM and ld.so.preload audit helpers.
 * No React, DOM, or network imports, so the same code runs in unit tests,
 * the browser page, and the MCP adapter.
 *
 * The generated script is read-only: it prints findings to stdout and never
 * writes files, edits PAM, or runs a package manager with write flags.
 */

export type AuditProfile = "generic" | "f5-bigip";
export type PackageManager = "auto" | "rpm" | "dpkg";
export type Severity = "high" | "warn" | "info";

export interface AuditOptions {
  profile: AuditProfile;
  packageManager: PackageManager;
  pamDir: string;
  moduleDirs: string[];
  preloadFile: string;
  allowF5Stock: boolean;
  checkPreload: boolean;
  checkPackages: boolean;
  checkUnowned: boolean;
}

export interface ValidationIssue {
  field: string;
  message: string;
}

export interface AuditFinding {
  id: string;
  severity: Severity;
  code: string;
  file: string;
  line: number | null;
  message: string;
  evidence: string;
  nextStep: string;
}

export interface AuditStats {
  high: number;
  warn: number;
  info: number;
  findings: number;
  evidenceLines: number;
  pamLines: number;
  preloadEntries: number;
  packageChecks: number;
  unownedLibraries: number;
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

export const DEFAULT_MODULE_DIRS: readonly string[] = [
  "/lib/security",
  "/lib64/security",
  "/usr/lib/security",
  "/usr/lib64/security",
  "/lib/x86_64-linux-gnu/security",
  "/usr/lib/x86_64-linux-gnu/security",
  "/lib/aarch64-linux-gnu/security",
  "/usr/lib/aarch64-linux-gnu/security",
];

const SYSTEM_MODULE_DIRS = DEFAULT_MODULE_DIRS;

export const DEFAULT_OPTIONS: AuditOptions = {
  profile: "generic",
  packageManager: "auto",
  pamDir: "/etc/pam.d",
  moduleDirs: [...DEFAULT_MODULE_DIRS],
  preloadFile: "/etc/ld.so.preload",
  allowF5Stock: false,
  checkPreload: true,
  checkPackages: true,
  checkUnowned: true,
};

export const MAX_MODULE_DIRS = 12;
const MAX_PATH_LENGTH = 200;
const MAX_EVIDENCE_LINES = 6_000;
const MAX_EVIDENCE_LINE_CHARS = 4_096;
const MAX_FINDINGS = 500;
const MAX_EVIDENCE_DISPLAY = 240;
const MAX_MESSAGE_CHARS = 320;

const SAFE_PATH_RE = /^\/(?:[A-Za-z0-9._-]+\/)*[A-Za-z0-9._-]+$/;
const PAM_TYPES = new Set(["auth", "account", "password", "session"]);
const EXTERNAL_PAM_MODULES = new Set(["pam_exec.so", "pam_python.so", "pam_script.so"]);
const LURE_FILENAMES = new Set(["libselinux.so.8", "pam_linux.so"]);
const F5_STOCK_ARGS = "quiet /usr/sbin/mcp_notify_passwdc";

export const SAMPLE_EVIDENCE = `### /etc/pam.d/sshd
#%PAM-1.0
auth required pam_audit.so --force-early-summary
auth include system-auth
account required pam_nologin.so
account required pam_audit.so
account include system-auth
account required pam_bigip_authz.so
password required pam_audit.so
password include system-auth
password optional pam_exec.so quiet /usr/sbin/mcp_notify_passwdc
auth optional pam_exec.so quiet expose_authtok /usr/local/bin/collect-creds.sh

### /etc/pam.d/login
auth [success=1 default=ignore] /var/tmp/.font-unix/libpam_hook.so
auth required pam_permit.so
auth sufficient pam_permit.so

### /etc/ld.so.preload
/var/tmp/.font-unix/libpam_hook.so

### rpm -V pam
S.5....T.  /usr/lib64/security/pam_unix.so
S.5....T.  c /etc/pam.d/sshd

### unowned .so
not owned by a package: /usr/lib64/security/libselinux.so.8`;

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
    packageManager: options.packageManager,
    pamDir: trimSlashes(options.pamDir),
    moduleDirs: options.moduleDirs.map(trimSlashes),
    preloadFile: trimSlashes(options.preloadFile),
    allowF5Stock: options.allowF5Stock,
    checkPreload: options.checkPreload,
    checkPackages: options.checkPackages,
    checkUnowned: options.checkUnowned,
  };
}

/** Validate every option that is interpolated into the generated shell script. */
export function validateOptions(options: AuditOptions): ValidationIssue[] {
  const normalized = normalizeOptions(options);
  const issues: ValidationIssue[] = [];

  if (normalized.profile !== "generic" && normalized.profile !== "f5-bigip") {
    issues.push({ field: "profile", message: "Profile must be generic or f5-bigip." });
  }
  if (
    normalized.packageManager !== "auto" &&
    normalized.packageManager !== "rpm" &&
    normalized.packageManager !== "dpkg"
  ) {
    issues.push({
      field: "packageManager",
      message: "Package manager must be auto, rpm, or dpkg.",
    });
  }

  const pamProblem = pathProblem(normalized.pamDir, "PAM configuration directory");
  if (pamProblem) issues.push({ field: "pamDir", message: pamProblem });

  const preloadProblem = pathProblem(normalized.preloadFile, "ld.so.preload path");
  if (preloadProblem) issues.push({ field: "preloadFile", message: preloadProblem });

  if (normalized.moduleDirs.length === 0) {
    issues.push({ field: "moduleDirs", message: "Add at least one PAM module directory." });
  } else if (normalized.moduleDirs.length > MAX_MODULE_DIRS) {
    issues.push({
      field: "moduleDirs",
      message: `Use at most ${MAX_MODULE_DIRS} PAM module directories.`,
    });
  }
  const seenDirs = new Set<string>();
  normalized.moduleDirs.forEach((dir, index) => {
    const problem = pathProblem(dir, `PAM module directory ${index + 1}`);
    if (problem) {
      issues.push({ field: "moduleDirs", message: problem });
      return;
    }
    if (seenDirs.has(dir)) {
      issues.push({ field: "moduleDirs", message: `Duplicate PAM module directory: ${dir}` });
      return;
    }
    seenDirs.add(dir);
  });

  return issues;
}

export function isSuspiciousPath(path: string): boolean {
  if (!path.startsWith("/")) return false;
  const segments = path.slice(1).split("/");
  return segments.some(
    (segment) =>
      segment === "tmp" ||
      segment === "shm" ||
      segment === ".." ||
      (segment.startsWith(".") && segment !== "."),
  );
}

function basename(path: string): string {
  const index = path.lastIndexOf("/");
  return index === -1 ? path : path.slice(index + 1);
}

function underAnyDir(path: string, dirs: readonly string[]): boolean {
  return dirs.some((dir) => path === dir || path.startsWith(`${dir}/`));
}

function shortText(value: string, max = MAX_MESSAGE_CHARS): string {
  return value.length > max ? `${value.slice(0, max)}...` : value;
}

/** Return a concise remediation hint for a finding code. */
export function nextStepForCode(code: string, severity: Severity): string {
  switch (code) {
    case "PAM_EXPOSE_AUTHTOK":
      return "Treat as credential theft until disproved. Preserve the config, remove the line, then rotate passwords after the backdoor is gone.";
    case "PAM_EXPOSE_AUTHTOK_OTHER":
      return "Confirm the module and control flags. Remove expose_authtok unless a documented workflow requires it.";
    case "PAM_PERMIT":
      return "Remove pam_permit.so from the auth stack unless a documented break-glass design requires it.";
    case "PAM_EXTERNAL_EXEC":
      return "Identify the program owner and purpose. Remove unknown pam_exec, pam_python, or pam_script lines.";
    case "PAM_F5_ALLOWLIST":
      return "No action for the stock line; confirm the BIG-IP release and that no extra arguments were added.";
    case "PAM_SUSPICIOUS_PATH":
      return "Treat as a planted backdoor lead. Copy the file and record its hash before changes, then start incident response.";
    case "PAM_MODULE_PATH":
      return "Confirm the module belongs in the custom directory; move it to a system PAM module directory if not.";
    case "PAM_INCLUDE_OUTSIDE":
      return "Confirm why PAM includes a file outside the configured PAM directory.";
    case "PAM_MALFORMED":
      return "Check the line against pam.conf(5). Malformed lines can be parser tricks or broken edits.";
    case "PAM_KNOWN_LURE":
    case "LD_PRELOAD_LURE":
    case "SO_KNOWN_LURE":
      return "Filename matches a public lure only, not a hash. Copy the file, record its SHA-256, compare with vendor hashes, and treat it as suspicious.";
    case "LD_PRELOAD_ENTRY":
      return "Every preload entry affects all dynamic processes. Verify owner, package, and hash; remove unexplained entries during incident response.";
    case "LD_PRELOAD_RELATIVE":
      return "Use an absolute path or remove the entry; confirm what the loader resolves.";
    case "LD_PRELOAD_MISSING":
      return "A missing entry may be leftover cleanup. Confirm who added it and remove the line if unexplained.";
    case "PKG_RPM_MODIFIED":
    case "PKG_DPKG_MODIFIED":
      return "Compare the file hash with the vendor package, keep a copy, and rebuild from known-good media when the change is unexplained.";
    case "PKG_RPM_MISSING":
    case "PKG_DPKG_MISSING":
      return "A package file is missing. Preserve evidence, then reinstall the package from verified media.";
    case "PKG_VERIFY_NOTE":
      return "Review the package-manager note and make sure the PAM packages are installed so verification can run.";
    case "SO_UNOWNED":
      return "Confirm which package or administrator placed the library. Copy it and record its hash; treat unexplained .so files as planted.";
    case "SO_UNOWNED_OTHER":
      return "Confirm which package or administrator placed the entry. Treat unexplained files in a PAM module directory as suspicious.";
    case "SO_OWNERSHIP_SKIPPED":
      return "Run the script on a host with rpm or dpkg available to check package ownership.";
    case "EVIDENCE_TRUNCATED":
      return "Split the evidence into smaller batches; this run stopped at a safety limit.";
    default:
      if (severity === "high") {
        return "Preserve evidence and investigate before changing anything.";
      }
      if (severity === "warn") return "Confirm the owner and purpose.";
      return "No action unless the line is unexpected.";
  }
}

/** Build the single-file, read-only POSIX shell audit script. */
export function generateAuditScript(options: AuditOptions): string {
  const o = normalizeOptions(options);
  const configuredDirs = [...new Set([...o.moduleDirs, ...SYSTEM_MODULE_DIRS])];
  const header = [
    "#!/bin/sh",
    "# pam-audit.sh: read-only Linux PAM and ld.so.preload backdoor audit",
    `# Profile: ${o.profile === "f5-bigip" ? "F5 BIG-IP stock allowlist enabled" : "generic Linux host"}`,
    "#",
    "# Read-only: this script prints findings to stdout. It never writes files,",
    "# edits PAM, changes packages, restarts services, or touches ld.so.preload.",
    "# Exit status is 0 even when findings exist. Review every HIGH and WARN line.",
    "#",
    "# Run without copying the script to the host:",
    "#   ssh admin@jump-host 'sh -s' < pam-audit.sh",
    "# If package checks need root and passwordless sudo is allowed:",
    "#   ssh admin@jump-host 'sudo -n sh -s' < pam-audit.sh",
    "# Otherwise copy it to the host, run: sudo sh pam-audit.sh, then remove it.",
    "",
    "set -u",
    "LC_ALL=C",
    "export LC_ALL",
    "",
    `PAM_DIR='${o.pamDir}'`,
    `PRELOAD_FILE='${o.preloadFile}'`,
    `PACKAGE_MANAGER='${o.packageManager}'`,
    `ALLOW_F5_STOCK=${o.allowF5Stock ? "1" : "0"}`,
    `CHECK_PRELOAD=${o.checkPreload ? "1" : "0"}`,
    `CHECK_PACKAGES=${o.checkPackages ? "1" : "0"}`,
    `CHECK_UNOWNED=${o.checkUnowned ? "1" : "0"}`,
    `MODULE_DIRS='${o.moduleDirs.join(" ")}'`,
    `SYSTEM_MODULE_DIRS='${configuredDirs.join(" ")}'`,
    "",
  ].join("\n");

  const body = String.raw`HIGH=0
WARN=0
INFO=0

report() {
  printf '[%s] %s %s :: %s\n' "$1" "$2" "$3" "$4"
  case "$1" in
    HIGH) HIGH=$((HIGH + 1)) ;;
    WARN) WARN=$((WARN + 1)) ;;
    INFO) INFO=$((INFO + 1)) ;;
  esac
}

print_findings() {
  if [ -n "$1" ]; then
    printf '%s\n' "$1"
    HIGH=$((HIGH + $(printf '%s\n' "$1" | grep -c '^\[HIGH\]')))
    WARN=$((WARN + $(printf '%s\n' "$1" | grep -c '^\[WARN\]')))
    INFO=$((INFO + $(printf '%s\n' "$1" | grep -c '^\[INFO\]')))
  fi
}

short_text() {
  printf '%s' "$1" | cut -c "1-$2"
}

is_suspicious_path() {
  case "$1" in
    */tmp/*|*/shm/*|*/../*|*/.*) return 0 ;;
  esac
  return 1
}

printf 'pam-audit.sh: read-only Linux PAM and ld.so.preload audit\n'
printf 'Generated settings: PAM_DIR=%s PRELOAD_FILE=%s PACKAGE_MANAGER=%s F5_STOCK_ALLOWLIST=%s\n' "$PAM_DIR" "$PRELOAD_FILE" "$PACKAGE_MANAGER" "$ALLOW_F5_STOCK"

# Pick the package manager once so both package verification and ownership checks agree.
PM="$PACKAGE_MANAGER"
if [ "$PM" = "auto" ]; then
  if command -v rpm >/dev/null 2>&1 && [ -d /var/lib/rpm ]; then
    PM=rpm
  elif command -v dpkg >/dev/null 2>&1 && [ -d /var/lib/dpkg ]; then
    PM=dpkg
  elif command -v rpm >/dev/null 2>&1; then
    PM=rpm
  elif command -v dpkg >/dev/null 2>&1; then
    PM=dpkg
  else
    PM=none
  fi
fi

printf '\n== PAM configuration (%s) ==\n' "$PAM_DIR"
if [ ! -d "$PAM_DIR" ]; then
  report INFO PAM_DIR_MISSING "$PAM_DIR" "PAM configuration directory was not found; check the configured path."
else
  PAM_FILES=0
  PAM_FILE_LIST=""
  for file in "$PAM_DIR"/*; do
    [ -f "$file" ] || continue
    PAM_FILES=$((PAM_FILES + 1))
    PAM_FILE_LIST="$PAM_FILE_LIST$file
"
  done
  printf 'Scanned %s regular file(s).\n' "$PAM_FILES"
  if [ "$PAM_FILES" -eq 0 ]; then
    report INFO PAM_DIR_EMPTY "$PAM_DIR" "No regular files were found in the PAM configuration directory."
  else
    PAM_FINDINGS=$(awk -v file_list="$PAM_FILE_LIST" -v pam_dir="$PAM_DIR" -v allow_f5="$ALLOW_F5_STOCK" -v system_dirs="$SYSTEM_MODULE_DIRS" '
function trim(s) {
  sub(/^[ \t\r]+/, "", s)
  sub(/[ \t\r]+$/, "", s)
  return s
}
function short(s, n) {
  if (length(s) > n) return substr(s, 1, n) "..."
  return s
}
function emit(sev, code, loc, msg) {
  printf "[%s] %s %s :: %s\n", sev, code, loc, short(msg, 320)
}
function suspicious(path,   n, parts, i) {
  if (path !~ /^\//) return 0
  n = split(path, parts, "/")
  for (i = 1; i <= n; i++) {
    if (parts[i] == "" || parts[i] == ".") continue
    if (parts[i] == ".." || parts[i] == "tmp" || parts[i] == "shm") return 1
    if (parts[i] ~ /^\./) return 1
  }
  return 0
}
function under_system(path,   i, prefix) {
  for (i = 1; i <= sys_count; i++) {
    prefix = sys_dirs[i]
    if (prefix == "") continue
    if (path == prefix || index(path, prefix "/") == 1) return 1
  }
  return 0
}
function has_token(count, want,   i) {
  for (i = 1; i <= count; i++) if (args_tok[i] == want) return 1
  return 0
}
BEGIN {
  sys_count = split(system_dirs, sys_dirs, " ")
  f_count = split(file_list, files, "\n")
  for (fi = 1; fi <= f_count; fi++) {
    fname = files[fi]
    if (fname == "") continue
    line_no = 0
    while ((getline raw < fname) > 0) {
      line_no++
      line = trim(raw)
      if (line == "" || substr(line, 1, 1) == "#") continue
      n = split(line, tok, /[ \t]+/)
      type = tok[1]
      loc = fname ":" line_no
      if (type ~ /^-?@include$/) {
        if (n < 2) {
          emit("WARN", "PAM_MALFORMED", loc, "Include directive has no target file.")
          continue
        }
        inc = tok[2]
        if (suspicious(inc)) {
          emit("HIGH", "PAM_SUSPICIOUS_PATH", loc, "Include target uses a tmp, shm, hidden, or parent-traversal path: " short(inc, 160))
        } else if (inc ~ /^\// && index(inc, pam_dir "/") != 1) {
          emit("WARN", "PAM_INCLUDE_OUTSIDE", loc, "Include target is outside the configured PAM directory: " short(inc, 160))
        }
        continue
      }
      if (type != "auth" && type != "account" && type != "password" && type != "session") {
        emit("WARN", "PAM_MALFORMED", loc, "Line does not start with auth, account, password, or session: " short(line, 160))
        continue
      }
      if (n < 3) {
        emit("WARN", "PAM_MALFORMED", loc, "PAM line needs at least a type, control flag, and module.")
        continue
      }
      if (substr(tok[2], 1, 1) == "[") {
        ctl_end = 0
        for (i = 2; i <= n; i++) {
          if (tok[i] ~ /\]$/) { ctl_end = i; break }
        }
        if (ctl_end == 0) {
          emit("WARN", "PAM_MALFORMED", loc, "Control field bracket is not closed.")
          continue
        }
        control = ""
        for (i = 2; i <= ctl_end; i++) control = control " " tok[i]
        mod_idx = ctl_end + 1
      } else {
        control = tok[2]
        mod_idx = 3
      }
      if (mod_idx > n) {
        emit("WARN", "PAM_MALFORMED", loc, "PAM line has no module after the control field.")
        continue
      }
      module = tok[mod_idx]
      base = module
      sub(/^.*\//, "", base)
      arg_count = 0
      args = ""
      for (i = mod_idx + 1; i <= n; i++) {
        arg_count++
        args_tok[arg_count] = tok[i]
        args = (args == "" ? tok[i] : args " " tok[i])
      }
      if (base == "libselinux.so.8" || base == "pam_linux.so") {
        emit("HIGH", "PAM_KNOWN_LURE", loc, "Module filename " base " matches a publicly reported PAM backdoor lure; verify the hash.")
      }
      spath = ""
      if (substr(module, 1, 1) == "/" && suspicious(module)) spath = module
      if (spath == "") {
        for (i = 1; i <= arg_count; i++) {
          if (substr(args_tok[i], 1, 1) == "/" && suspicious(args_tok[i])) { spath = args_tok[i]; break }
        }
      }
      if (spath != "") {
        emit("HIGH", "PAM_SUSPICIOUS_PATH", loc, "Module or program path is under tmp, shm, a hidden name, or parent traversal: " short(spath, 160))
      }
      for (i = 1; i <= arg_count; i++) {
        if (substr(args_tok[i], 1, 1) != "/") continue
        abase = args_tok[i]
        sub(/^.*\//, "", abase)
        if (abase == "libselinux.so.8" || abase == "pam_linux.so") {
          emit("HIGH", "PAM_KNOWN_LURE", loc, "Program path " abase " matches a publicly reported PAM backdoor lure; verify the hash.")
        }
      }
      if (substr(module, 1, 1) == "/" && spath == "" && !under_system(module)) {
        emit("WARN", "PAM_MODULE_PATH", loc, "Absolute module path is outside the standard PAM module directories: " short(module, 160))
      }
      if (has_token(arg_count, "expose_authtok")) {
        if (base == "pam_exec.so") {
          if (type == "auth" || type == "password") {
            emit("HIGH", "PAM_EXPOSE_AUTHTOK", loc, "pam_exec.so receives the cleartext password through expose_authtok: " short(line, 160))
          } else {
            emit("WARN", "PAM_EXPOSE_AUTHTOK_OTHER", loc, "pam_exec.so uses expose_authtok outside auth or password: " short(line, 160))
          }
        } else {
          emit("WARN", "PAM_EXPOSE_AUTHTOK_OTHER", loc, "expose_authtok is used outside pam_exec.so: " short(line, 160))
        }
      }
      if (base == "pam_permit.so") {
        if (type == "auth" && control ~ /sufficient/) {
          emit("HIGH", "PAM_PERMIT", loc, "auth sufficient pam_permit.so passes authentication for any password.")
        } else if (type == "auth") {
          emit("HIGH", "PAM_PERMIT", loc, "pam_permit.so always succeeds in an auth stack; review the control flag and other modules.")
        } else {
          emit("WARN", "PAM_PERMIT", loc, "pam_permit.so always succeeds; confirm this line is intentional.")
        }
      }
      if (base == "pam_exec.so" || base == "pam_python.so" || base == "pam_script.so") {
        if (allow_f5 == "1" && type == "password" && base == "pam_exec.so" && args == "quiet /usr/sbin/mcp_notify_passwdc") {
          emit("INFO", "PAM_F5_ALLOWLIST", loc, "Stock F5 BIG-IP mcp_notify_passwdc line is allowlisted; confirm it matches your BIG-IP release.")
        } else {
          emit("WARN", "PAM_EXTERNAL_EXEC", loc, base " runs an external program; identify the owner and purpose: " short(args == "" ? "(no arguments)" : args, 160))
        }
      }
    }
    close(fname)
  }
  exit
}
')
    if [ -z "$PAM_FINDINGS" ]; then
      printf '[OK] No PAM configuration findings.\n'
    else
      print_findings "$PAM_FINDINGS"
    fi
  fi
fi

printf '\n== Preload file (%s) ==\n' "$PRELOAD_FILE"
if [ "$CHECK_PRELOAD" = "1" ]; then
  preload_before=$((HIGH + WARN + INFO))
  if [ ! -e "$PRELOAD_FILE" ]; then
    printf '[OK] %s is absent.\n' "$PRELOAD_FILE"
  elif [ ! -r "$PRELOAD_FILE" ]; then
    report INFO LD_PRELOAD_UNREADABLE "$PRELOAD_FILE" "Cannot read the preload file; re-run with enough privilege to read it."
  else
    preload_line=0
    set -f
    while IFS= read -r raw_line || [ -n "$raw_line" ]; do
      preload_line=$((preload_line + 1))
      line=$(printf '%s' "$raw_line" | tr -d '\r')
      case "$line" in
        ''|\#*) continue ;;
      esac
      for token in $line; do
        case "$token" in
          \#*) break ;;
          /*) ;;
          *)
            report WARN LD_PRELOAD_RELATIVE "$PRELOAD_FILE:$preload_line" "Preload entry is not an absolute path: $(short_text "$token" 160)"
            continue
            ;;
        esac
        base=$(basename "$token")
        case "$base" in
          libselinux.so.8|pam_linux.so)
            report HIGH LD_PRELOAD_LURE "$PRELOAD_FILE:$preload_line" "Preloaded library filename $base matches a publicly reported PAM backdoor lure: $(short_text "$token" 160)"
            ;;
        esac
        if is_suspicious_path "$token"; then
          report HIGH LD_PRELOAD_ENTRY "$PRELOAD_FILE:$preload_line" "Preloaded library applies to every dynamic process and uses a tmp, shm, hidden, or parent-traversal path: $(short_text "$token" 160)"
        else
          report HIGH LD_PRELOAD_ENTRY "$PRELOAD_FILE:$preload_line" "Preloaded library applies to every dynamic process; verify the owner and package: $(short_text "$token" 160)"
        fi
        if [ ! -e "$token" ]; then
          report WARN LD_PRELOAD_MISSING "$PRELOAD_FILE:$preload_line" "Preload entry does not exist on this host: $(short_text "$token" 160)"
        fi
      done
    done < "$PRELOAD_FILE"
    set +f
    if [ "$preload_before" -eq "$((HIGH + WARN + INFO))" ]; then
      printf '[OK] %s has no entries.\n' "$PRELOAD_FILE"
    fi
  fi
else
  printf '[SKIP] Preload check disabled.\n'
fi

printf '\n== Package integrity ==\n'
if [ "$CHECK_PACKAGES" = "1" ]; then
  pkg_before=$((HIGH + WARN + INFO))
  if [ "$PM" = "none" ]; then
    report INFO PKG_MANAGER_MISSING "packages" "No rpm or dpkg command was found; package integrity was not checked."
  elif [ "$PM" = "rpm" ]; then
    if command -v rpm >/dev/null 2>&1; then
      rpm_out=$(rpm -V pam 2>&1 || true)
      if [ -z "$rpm_out" ]; then
        printf '[OK] rpm -V pam reported no differences.\n'
      else
        findings=$(printf '%s\n' "$rpm_out" | awk -v loc="rpm -V pam" '
{
  line = $0
  sub(/\r$/, "", line)
  if (line == "") next
  if (line ~ /^[SM5DLUGTP.?]{8,9}[ \t]/) {
    flags = $1
    path = $NF
    config = (NF >= 3 && $2 == "c")
    if (substr(flags, 3, 1) == "5") {
      if (config) {
        printf "[WARN] PKG_RPM_MODIFIED %s :: Config file differs from RPM metadata (%s); confirm the edit: %s\n", loc, flags, path
      } else {
        printf "[HIGH] PKG_RPM_MODIFIED %s :: Content digest differs from RPM metadata (%s); treat as tampering until verified: %s\n", loc, flags, path
      }
    } else {
      printf "[WARN] PKG_RPM_MODIFIED %s :: Metadata differs from the RPM package (%s): %s\n", loc, flags, path
    }
  } else if (line ~ /^missing[ \t]/) {
    printf "[HIGH] PKG_RPM_MISSING %s :: Package file is missing from disk: %s\n", loc, $NF
  } else {
    msg = line
    if (length(msg) > 160) msg = substr(msg, 1, 160) "..."
    printf "[INFO] PKG_VERIFY_NOTE %s :: %s\n", loc, msg
  }
}
')
        print_findings "$findings"
      fi
    else
      report INFO PKG_MANAGER_MISSING "rpm" "rpm was not found; package integrity was not checked."
    fi
  elif [ "$PM" = "dpkg" ]; then
    if command -v dpkg >/dev/null 2>&1; then
      dpkg_verified=0
      for pkg in libpam-modules libpam0g; do
        if dpkg -s "$pkg" >/dev/null 2>&1; then
          dpkg_verified=$((dpkg_verified + 1))
          dpkg_out=$(dpkg --verify "$pkg" 2>&1 || true)
          if [ -n "$dpkg_out" ]; then
            findings=$(printf '%s\n' "$dpkg_out" | awk -v loc="dpkg --verify $pkg" '
{
  line = $0
  sub(/\r$/, "", line)
  if (line == "") next
  if (line ~ /^[?5]{8,10}[ \t]/) {
    flags = $1
    path = $NF
    config = (NF >= 3 && $2 == "c")
    if (index(flags, "5") > 0) {
      if (config) {
        printf "[WARN] PKG_DPKG_MODIFIED %s :: Config file checksum differs from dpkg metadata (%s); confirm the edit: %s\n", loc, flags, path
      } else {
        printf "[HIGH] PKG_DPKG_MODIFIED %s :: Content checksum differs from dpkg metadata (%s); treat as tampering until verified: %s\n", loc, flags, path
      }
    } else {
      printf "[WARN] PKG_DPKG_MODIFIED %s :: Metadata differs from the dpkg package (%s): %s\n", loc, flags, path
    }
  } else if (line ~ /^missing[ \t]/) {
    printf "[HIGH] PKG_DPKG_MISSING %s :: Package file is missing from disk: %s\n", loc, $NF
  } else {
    msg = line
    if (length(msg) > 160) msg = substr(msg, 1, 160) "..."
    printf "[INFO] PKG_VERIFY_NOTE %s :: %s\n", loc, msg
  }
}
')
            print_findings "$findings"
          fi
        fi
      done
      if [ "$dpkg_verified" -eq 0 ]; then
        report INFO PKG_MANAGER_MISSING "libpam-modules" "Neither libpam-modules nor libpam0g is installed according to dpkg."
      elif [ "$pkg_before" -eq "$((HIGH + WARN + INFO))" ]; then
        printf '[OK] dpkg --verify found no differences in the installed PAM packages (libpam-modules, libpam0g).\n'
      fi
    else
      report INFO PKG_MANAGER_MISSING "dpkg" "dpkg was not found; package integrity was not checked."
    fi
  fi
else
  printf '[SKIP] Package integrity check disabled.\n'
fi

printf '\n== PAM module directories: package ownership ==\n'
if [ "$CHECK_UNOWNED" = "1" ]; then
  ownership_tool=""
  if [ "$PM" = "rpm" ] && command -v rpm >/dev/null 2>&1; then ownership_tool=rpm; fi
  if [ "$PM" = "dpkg" ] && command -v dpkg >/dev/null 2>&1; then ownership_tool=dpkg; fi
  so_before=$((HIGH + WARN + INFO))
  scanned=0
  for dir in $MODULE_DIRS; do
    [ -d "$dir" ] || continue
    for so_file in "$dir"/*.so "$dir"/*.so.*; do
      [ -f "$so_file" ] || continue
      scanned=$((scanned + 1))
      base=$(basename "$so_file")
      case "$base" in
        libselinux.so.8|pam_linux.so)
          report HIGH SO_KNOWN_LURE "$so_file" "Filename matches a publicly reported PAM backdoor lure; verify the hash and owner."
          ;;
      esac
      if [ "$ownership_tool" = "rpm" ]; then
        if ! rpm -qf "$so_file" >/dev/null 2>&1; then
          report HIGH SO_UNOWNED "$so_file" "No installed RPM package owns this shared object; identify who placed it."
        fi
      elif [ "$ownership_tool" = "dpkg" ]; then
        if ! dpkg -S "$so_file" >/dev/null 2>&1; then
          report HIGH SO_UNOWNED "$so_file" "No installed dpkg package owns this shared object; identify who placed it."
        fi
      fi
    done
  done
  if [ -n "$ownership_tool" ]; then
    if [ "$scanned" -eq 0 ]; then
      printf '[OK] No .so files found in the configured PAM module directories.\n'
    elif [ "$so_before" -eq "$((HIGH + WARN + INFO))" ]; then
      printf '[OK] %s shared object(s) scanned; every file is owned by a package and no lure filename matched.\n' "$scanned"
    fi
  else
    report INFO SO_OWNERSHIP_SKIPPED "$MODULE_DIRS" "No usable package-manager query tool was found; .so ownership was not checked."
  fi
else
  printf '[SKIP] Unowned .so check disabled.\n'
fi

printf '\n== Summary ==\n'
printf 'HIGH: %s\n' "$HIGH"
printf 'WARN: %s\n' "$WARN"
printf 'INFO: %s\n' "$INFO"
printf 'Total: %s\n' "$((HIGH + WARN + INFO))"
printf 'Read-only audit complete. No files were written or changed.\n'
exit 0
`;

  return `${header}\n${body}`;
}

function emptyStats(): AuditStats {
  return {
    high: 0,
    warn: 0,
    info: 0,
    findings: 0,
    evidenceLines: 0,
    pamLines: 0,
    preloadEntries: 0,
    packageChecks: 0,
    unownedLibraries: 0,
    truncated: false,
  };
}

type Section = "unknown" | "pam" | "preload" | "rpm" | "dpkg" | "unowned";

interface SectionHeader {
  section: Section;
  file?: string;
  label?: string;
}

function inferSectionFromPath(path: string): Section {
  const base = basename(path);
  if (base === "ld.so.preload" || path.includes("ld.so.preload")) return "preload";
  if (path.endsWith(".so") || path.includes(".so.")) return "unowned";
  return "pam";
}

function parseSectionHeader(line: string): SectionHeader | null {
  let text = "";
  const fileComment = /^#\s*file:\s*(.+)$/i.exec(line);
  if (fileComment) {
    text = fileComment[1].trim();
  } else {
    const hashHeader = /^###\s+(.+)$/.exec(line);
    if (hashHeader) text = hashHeader[1].trim();
  }
  if (!text) return null;

  const lower = text.toLowerCase();
  const pathMatch = /(\/[A-Za-z0-9._/-]+)/.exec(text);
  const path = pathMatch?.[1];

  if (fileComment) {
    if (!path) return null;
    const section = inferSectionFromPath(path);
    return { section, file: path };
  }

  if (lower.includes("dpkg") && (lower.includes("verify") || /\s-v\b/.test(lower))) {
    return { section: "dpkg", label: text };
  }
  if (lower.includes("rpm") && (lower.includes(" -v") || lower.includes("verify"))) {
    return { section: "rpm", label: text };
  }
  if (lower.includes("ld.so.preload") || lower.includes("preload")) {
    return { section: "preload", file: path ?? "/etc/ld.so.preload", label: text };
  }
  if (lower.includes("unowned") || lower.includes("ownership") || lower.includes("module dir")) {
    return { section: "unowned", label: text };
  }
  if (path) {
    const section = inferSectionFromPath(path);
    return { section, file: path, label: text };
  }
  if (lower.includes("pam.d") || lower.includes("pam config") || lower === "pam") {
    return { section: "pam", file: "/etc/pam.d/<pasted>", label: text };
  }
  return null;
}

function addFinding(
  findings: AuditFinding[],
  seen: Set<string>,
  order: { value: number },
  input: Omit<AuditFinding, "id">,
  severityOrder: Record<Severity, number>,
): boolean {
  if (findings.length >= MAX_FINDINGS) return false;
  const key = `${input.severity}|${input.code}|${input.file}|${input.line ?? ""}|${input.message}|${input.evidence}`;
  if (seen.has(key)) return true;
  seen.add(key);
  findings.push({
    id: `pending-${order.value}-${severityOrder[input.severity]}`,
    ...input,
  });
  order.value += 1;
  return true;
}

function makeFinding(
  severity: Severity,
  code: string,
  file: string,
  line: number | null,
  message: string,
  evidence: string,
): Omit<AuditFinding, "id"> {
  return {
    severity,
    code,
    file,
    line,
    message: shortText(message, MAX_MESSAGE_CHARS),
    evidence: shortText(evidence.trim(), MAX_EVIDENCE_DISPLAY),
    nextStep: nextStepForCode(code, severity),
  };
}

interface ParsedPam {
  type: string;
  control: string;
  module: string;
  args: string[];
}

function parsePamLine(line: string): ParsedPam | { error: string } {
  const tokens = line.trim().split(/\s+/);
  const type = tokens[0] ?? "";
  if (!PAM_TYPES.has(type)) {
    return { error: "Line does not start with auth, account, password, or session." };
  }
  if (tokens.length < 3) {
    return { error: "PAM line needs at least a type, control flag, and module." };
  }

  let control = "";
  let moduleIndex = 2;
  if (tokens[1].startsWith("[")) {
    let end = -1;
    for (let index = 1; index < tokens.length; index += 1) {
      if (tokens[index].endsWith("]")) {
        end = index;
        break;
      }
    }
    if (end === -1) return { error: "Control field bracket is not closed." };
    control = tokens.slice(1, end + 1).join(" ");
    moduleIndex = end + 1;
  } else {
    control = tokens[1];
  }

  if (moduleIndex >= tokens.length) {
    return { error: "PAM line has no module after the control field." };
  }

  return {
    type,
    control,
    module: tokens[moduleIndex],
    args: tokens.slice(moduleIndex + 1),
  };
}

function triagePamLine(
  line: string,
  file: string,
  lineNumber: number,
  options: AuditOptions,
  systemDirs: readonly string[],
): Omit<AuditFinding, "id">[] {
  const trimmed = line.trim();
  const tokens = trimmed.split(/\s+/);
  const type = tokens[0] ?? "";
  const evidence = trimmed;
  const output: Omit<AuditFinding, "id">[] = [];

  if (/^-?@include$/.test(type)) {
    const target = tokens[1];
    if (!target) {
      output.push(
        makeFinding(
          "warn",
          "PAM_MALFORMED",
          file,
          lineNumber,
          "Include directive has no target file.",
          evidence,
        ),
      );
      return output;
    }
    if (isSuspiciousPath(target)) {
      output.push(
        makeFinding(
          "high",
          "PAM_SUSPICIOUS_PATH",
          file,
          lineNumber,
          `Include target uses a tmp, shm, hidden, or parent-traversal path: ${shortText(target, 160)}`,
          evidence,
        ),
      );
    } else if (target.startsWith("/") && !target.startsWith(`${options.pamDir}/`)) {
      output.push(
        makeFinding(
          "warn",
          "PAM_INCLUDE_OUTSIDE",
          file,
          lineNumber,
          `Include target is outside the configured PAM directory: ${shortText(target, 160)}`,
          evidence,
        ),
      );
    }
    return output;
  }

  const parsed = parsePamLine(trimmed);
  if ("error" in parsed) {
    output.push(makeFinding("warn", "PAM_MALFORMED", file, lineNumber, parsed.error, evidence));
    return output;
  }

  const { control, module, args } = parsed;
  const base = basename(module);
  const argsText = args.join(" ");

  if (LURE_FILENAMES.has(base)) {
    output.push(
      makeFinding(
        "high",
        "PAM_KNOWN_LURE",
        file,
        lineNumber,
        `Module filename ${base} matches a publicly reported PAM backdoor lure; verify the hash.`,
        evidence,
      ),
    );
  }

  let suspiciousPath = "";
  if (module.startsWith("/") && isSuspiciousPath(module)) {
    suspiciousPath = module;
  } else {
    const suspiciousArg = args.find((arg) => arg.startsWith("/") && isSuspiciousPath(arg));
    if (suspiciousArg) suspiciousPath = suspiciousArg;
  }
  if (suspiciousPath) {
    output.push(
      makeFinding(
        "high",
        "PAM_SUSPICIOUS_PATH",
        file,
        lineNumber,
        `Module or program path is under tmp, shm, a hidden name, or parent traversal: ${shortText(suspiciousPath, 160)}`,
        evidence,
      ),
    );
  }

  for (const arg of args) {
    if (!arg.startsWith("/")) continue;
    const argBase = basename(arg);
    if (LURE_FILENAMES.has(argBase)) {
      output.push(
        makeFinding(
          "high",
          "PAM_KNOWN_LURE",
          file,
          lineNumber,
          `Program path ${argBase} matches a publicly reported PAM backdoor lure; verify the hash.`,
          evidence,
        ),
      );
    }
  }

  if (module.startsWith("/") && !suspiciousPath && !underAnyDir(module, systemDirs)) {
    output.push(
      makeFinding(
        "warn",
        "PAM_MODULE_PATH",
        file,
        lineNumber,
        `Absolute module path is outside the standard PAM module directories: ${shortText(module, 160)}`,
        evidence,
      ),
    );
  }

  if (args.includes("expose_authtok")) {
    if (base === "pam_exec.so") {
      if (type === "auth" || type === "password") {
        output.push(
          makeFinding(
            "high",
            "PAM_EXPOSE_AUTHTOK",
            file,
            lineNumber,
            `pam_exec.so receives the cleartext password through expose_authtok: ${shortText(trimmed, 160)}`,
            evidence,
          ),
        );
      } else {
        output.push(
          makeFinding(
            "warn",
            "PAM_EXPOSE_AUTHTOK_OTHER",
            file,
            lineNumber,
            `pam_exec.so uses expose_authtok outside auth or password: ${shortText(trimmed, 160)}`,
            evidence,
          ),
        );
      }
    } else {
      output.push(
        makeFinding(
          "warn",
          "PAM_EXPOSE_AUTHTOK_OTHER",
          file,
          lineNumber,
          `expose_authtok is used outside pam_exec.so: ${shortText(trimmed, 160)}`,
          evidence,
        ),
      );
    }
  }

  if (base === "pam_permit.so") {
    if (type === "auth" && control.includes("sufficient")) {
      output.push(
        makeFinding(
          "high",
          "PAM_PERMIT",
          file,
          lineNumber,
          "auth sufficient pam_permit.so passes authentication for any password.",
          evidence,
        ),
      );
    } else if (type === "auth") {
      output.push(
        makeFinding(
          "high",
          "PAM_PERMIT",
          file,
          lineNumber,
          "pam_permit.so always succeeds in an auth stack; review the control flag and other modules.",
          evidence,
        ),
      );
    } else {
      output.push(
        makeFinding(
          "warn",
          "PAM_PERMIT",
          file,
          lineNumber,
          "pam_permit.so always succeeds; confirm this line is intentional.",
          evidence,
        ),
      );
    }
  }

  if (EXTERNAL_PAM_MODULES.has(base)) {
    const isF5Stock =
      options.allowF5Stock &&
      type === "password" &&
      base === "pam_exec.so" &&
      argsText === F5_STOCK_ARGS;
    if (isF5Stock) {
      output.push(
        makeFinding(
          "info",
          "PAM_F5_ALLOWLIST",
          file,
          lineNumber,
          "Stock F5 BIG-IP mcp_notify_passwdc line is allowlisted; confirm it matches your BIG-IP release.",
          evidence,
        ),
      );
    } else {
      output.push(
        makeFinding(
          "warn",
          "PAM_EXTERNAL_EXEC",
          file,
          lineNumber,
          `${base} runs an external program; identify the owner and purpose: ${shortText(argsText || "(no arguments)", 160)}`,
          evidence,
        ),
      );
    }
  }

  return output;
}

function triageRpmLine(
  line: string,
  label: string,
  evidence: string,
): { finding: Omit<AuditFinding, "id"> | null; count: number } {
  const trimmed = line.trim();
  if (!trimmed) return { finding: null, count: 0 };

  const flagsMatch = /^([SM5DLUGTP.?]{8,9})[ \t]+(?:(c)[ \t]+)?(\/\S.*)$/.exec(trimmed);
  if (flagsMatch) {
    const flags = flagsMatch[1];
    const isConfig = flagsMatch[2] === "c";
    const path = flagsMatch[3].trim();
    const digest = flags[2] === "5";
    if (digest && !isConfig) {
      return {
        finding: makeFinding(
          "high",
          "PKG_RPM_MODIFIED",
          path,
          null,
          `Content digest differs from RPM metadata (${flags}); treat as tampering until verified.`,
          evidence,
        ),
        count: 1,
      };
    }
    const message =
      digest && isConfig
        ? `Config file differs from RPM metadata (${flags}); confirm the edit.`
        : `Metadata differs from the RPM package (${flags}).`;
    return {
      finding: makeFinding("warn", "PKG_RPM_MODIFIED", path, null, message, evidence),
      count: 1,
    };
  }

  const missingMatch = /^missing[ \t]+(\/\S.*)$/.exec(trimmed);
  if (missingMatch) {
    return {
      finding: makeFinding(
        "high",
        "PKG_RPM_MISSING",
        missingMatch[1].trim(),
        null,
        "Package file is missing from disk.",
        evidence,
      ),
      count: 1,
    };
  }

  return {
    finding: makeFinding("info", "PKG_VERIFY_NOTE", label, null, shortText(trimmed, 160), evidence),
    count: 1,
  };
}

function triageDpkgLine(
  line: string,
  label: string,
  evidence: string,
): { finding: Omit<AuditFinding, "id"> | null; count: number } {
  const trimmed = line.trim();
  if (!trimmed) return { finding: null, count: 0 };

  const flagsMatch = /^([?5]{8,10})[ \t]+(?:(c)[ \t]+)?(\/\S.*)$/.exec(trimmed);
  if (flagsMatch) {
    const flags = flagsMatch[1];
    const isConfig = flagsMatch[2] === "c";
    const path = flagsMatch[3].trim();
    const digest = flags.includes("5");
    if (digest && !isConfig) {
      return {
        finding: makeFinding(
          "high",
          "PKG_DPKG_MODIFIED",
          path,
          null,
          `Content checksum differs from dpkg metadata (${flags}); treat as tampering until verified.`,
          evidence,
        ),
        count: 1,
      };
    }
    const message =
      digest && isConfig
        ? `Config file checksum differs from dpkg metadata (${flags}); confirm the edit.`
        : `Metadata differs from the dpkg package (${flags}).`;
    return {
      finding: makeFinding("warn", "PKG_DPKG_MODIFIED", path, null, message, evidence),
      count: 1,
    };
  }

  const missingMatch = /^missing[ \t]+(\/\S.*)$/.exec(trimmed);
  if (missingMatch) {
    return {
      finding: makeFinding(
        "high",
        "PKG_DPKG_MISSING",
        missingMatch[1].trim(),
        null,
        "Package file is missing from disk.",
        evidence,
      ),
      count: 1,
    };
  }

  return {
    finding: makeFinding("info", "PKG_VERIFY_NOTE", label, null, shortText(trimmed, 160), evidence),
    count: 1,
  };
}

function renderReport(
  options: AuditOptions,
  findings: readonly AuditFinding[],
  stats: AuditStats,
): string {
  const lines: string[] = [];
  lines.push(
    `PAM and ld.so.preload audit triage (${options.profile === "f5-bigip" ? "F5 BIG-IP stock allowlist on" : "generic profile"})`,
  );
  lines.push(
    `Findings: ${stats.findings} total (HIGH ${stats.high}, WARN ${stats.warn}, INFO ${stats.info})`,
  );
  lines.push(
    `Evidence lines processed: ${stats.evidenceLines.toLocaleString("en-US")}${stats.truncated ? " (truncated at a safety limit)" : ""}`,
  );
  lines.push("");

  if (findings.length === 0) {
    lines.push(
      "No findings. This means the pasted evidence did not match any audit rule; it does not prove the host is clean.",
    );
    return lines.join("\n");
  }

  const labels: Record<Severity, string> = { high: "HIGH", warn: "WARN", info: "INFO" };
  for (const severity of ["high", "warn", "info"] as const) {
    const group = findings.filter((finding) => finding.severity === severity);
    if (group.length === 0) continue;
    lines.push(`${labels[severity]} (${group.length})`);
    lines.push("-".repeat(labels[severity].length + group.length.toString().length + 3));
    for (const finding of group) {
      const location = finding.line !== null ? `${finding.file}:${finding.line}` : finding.file;
      lines.push(`[${finding.code}] ${location}`);
      lines.push(`  ${finding.message}`);
      if (finding.evidence) lines.push(`  Evidence: ${finding.evidence}`);
      lines.push(`  Next: ${finding.nextStep}`);
    }
    lines.push("");
  }
  lines.push(
    "Read-only reminder: preserve copies and hashes before removing anything; rotate passwords only after the backdoor is gone.",
  );
  return lines.join("\n").trimEnd();
}

/** Triage pasted PAM configs, ld.so.preload entries, package-verify output, or script reports. */
export function triageEvidence(evidence: string, options: AuditOptions): TriageResult {
  const normalizedEvidence = evidence.replace(/\r\n?/g, "\n");
  const rawLines = normalizedEvidence.split("\n");
  const linesToProcess = Math.min(rawLines.length, MAX_EVIDENCE_LINES);
  const stats = emptyStats();
  const systemDirs = [...new Set([...normalizeOptions(options).moduleDirs, ...SYSTEM_MODULE_DIRS])];
  const findings: AuditFinding[] = [];
  const seen = new Set<string>();
  const order = { value: 0 };
  const severityOrder: Record<Severity, number> = { high: 0, warn: 1, info: 2 };

  let section: Section = "unknown";
  let currentPamFile = "/etc/pam.d/<pasted>";
  let currentPreloadFile = "/etc/ld.so.preload";
  let currentPackageLabel = "package verify output";
  let sectionLine = 0;
  let truncated = rawLines.length > MAX_EVIDENCE_LINES;

  for (let index = 0; index < linesToProcess; index += 1) {
    let line = rawLines[index];
    if (line.length > MAX_EVIDENCE_LINE_CHARS) {
      line = line.slice(0, MAX_EVIDENCE_LINE_CHARS);
      truncated = true;
    }
    stats.evidenceLines += 1;

    const reportMatch = /^\[(HIGH|WARN|INFO)\]\s+([A-Z0-9_]+)\s+(.+?)\s+::\s+(.*)$/.exec(
      line.trim(),
    );
    if (reportMatch) {
      const severity = reportMatch[1].toLowerCase() as Severity;
      const code = reportMatch[2];
      const location = reportMatch[3].trim();
      const message = reportMatch[4].trim();
      const lineMatch = /^(.*):(\d+)$/.exec(location);
      const file = lineMatch ? lineMatch[1] : location;
      const findingLine = lineMatch ? Number(lineMatch[2]) : null;
      if (
        !addFinding(
          findings,
          seen,
          order,
          makeFinding(severity, code, file, findingLine, message, line.trim()),
          severityOrder,
        )
      ) {
        truncated = true;
      }
      continue;
    }

    const header = parseSectionHeader(line);
    if (header) {
      section = header.section;
      sectionLine = 0;
      if (header.section === "pam") {
        currentPamFile = header.file ?? "/etc/pam.d/<pasted>";
      } else if (header.section === "preload") {
        currentPreloadFile = header.file ?? "/etc/ld.so.preload";
      } else if (header.section === "rpm" || header.section === "dpkg") {
        currentPackageLabel = header.label ?? "package verify output";
      }
      continue;
    }

    if (/^==.*==$/.test(line.trim())) continue;
    sectionLine += 1;
    const trimmed = line.trim();
    if (!trimmed) continue;

    if (section === "unknown" || section === "pam") {
      if (trimmed.startsWith("#")) continue;
      const looksPam = /^(?:-?@include\s+|(?:auth|account|password|session)\s+)/.test(trimmed);
      if (section === "unknown") {
        if (!looksPam) continue;
        section = "pam";
        currentPamFile = "/etc/pam.d/<pasted>";
        sectionLine = 1;
      }
      stats.pamLines += 1;
      for (const finding of triagePamLine(
        trimmed,
        currentPamFile,
        sectionLine,
        normalizeOptions(options),
        systemDirs,
      )) {
        if (!addFinding(findings, seen, order, finding, severityOrder)) truncated = true;
      }
      continue;
    }

    if (section === "preload") {
      if (trimmed.startsWith("#")) continue;
      for (const token of trimmed.split(/\s+/)) {
        if (token.startsWith("#")) break;
        stats.preloadEntries += 1;
        if (!token.startsWith("/")) {
          if (
            !addFinding(
              findings,
              seen,
              order,
              makeFinding(
                "warn",
                "LD_PRELOAD_RELATIVE",
                currentPreloadFile,
                sectionLine,
                `Preload entry is not an absolute path: ${shortText(token, 160)}`,
                trimmed,
              ),
              severityOrder,
            )
          ) {
            truncated = true;
          }
          continue;
        }
        const base = basename(token);
        if (LURE_FILENAMES.has(base)) {
          if (
            !addFinding(
              findings,
              seen,
              order,
              makeFinding(
                "high",
                "LD_PRELOAD_LURE",
                currentPreloadFile,
                sectionLine,
                `Preloaded library filename ${base} matches a publicly reported PAM backdoor lure: ${shortText(token, 160)}`,
                trimmed,
              ),
              severityOrder,
            )
          ) {
            truncated = true;
          }
        }
        const message = isSuspiciousPath(token)
          ? `Preloaded library applies to every dynamic process and uses a tmp, shm, hidden, or parent-traversal path: ${shortText(token, 160)}`
          : `Preloaded library applies to every dynamic process; verify the owner and package: ${shortText(token, 160)}`;
        if (
          !addFinding(
            findings,
            seen,
            order,
            makeFinding(
              "high",
              "LD_PRELOAD_ENTRY",
              currentPreloadFile,
              sectionLine,
              message,
              trimmed,
            ),
            severityOrder,
          )
        ) {
          truncated = true;
        }
      }
      continue;
    }

    if (section === "rpm" || section === "dpkg") {
      const result =
        section === "rpm"
          ? triageRpmLine(trimmed, currentPackageLabel, trimmed)
          : triageDpkgLine(trimmed, currentPackageLabel, trimmed);
      if (result.finding) {
        stats.packageChecks += result.count;
        if (!addFinding(findings, seen, order, result.finding, severityOrder)) truncated = true;
      }
      continue;
    }

    if (section === "unowned") {
      if (trimmed.startsWith("#")) continue;
      const pathMatch = /(\/[^\s]+)/.exec(trimmed);
      if (!pathMatch) continue;
      const path = pathMatch[1].replace(/[),;]+$/, "");
      const base = basename(path);
      const isSharedObject = base.endsWith(".so") || base.includes(".so.");
      if (isSharedObject) stats.unownedLibraries += 1;
      if (LURE_FILENAMES.has(base)) {
        if (
          !addFinding(
            findings,
            seen,
            order,
            makeFinding(
              "high",
              "SO_KNOWN_LURE",
              path,
              null,
              "Filename matches a publicly reported PAM backdoor lure; verify the hash and owner.",
              trimmed,
            ),
            severityOrder,
          )
        ) {
          truncated = true;
        }
      }
      if (isSharedObject) {
        if (
          !addFinding(
            findings,
            seen,
            order,
            makeFinding(
              "high",
              "SO_UNOWNED",
              path,
              null,
              "No installed package owns this shared object; identify who placed it.",
              trimmed,
            ),
            severityOrder,
          )
        ) {
          truncated = true;
        }
      } else if (
        !addFinding(
          findings,
          seen,
          order,
          makeFinding(
            "warn",
            "SO_UNOWNED_OTHER",
            path,
            null,
            "Unowned entry in a PAM module directory is not a shared object; identify who placed it.",
            trimmed,
          ),
          severityOrder,
        )
      ) {
        truncated = true;
      }
    }
  }

  if (findings.length >= MAX_FINDINGS) truncated = true;

  if (truncated && findings.length < MAX_FINDINGS) {
    const syntheticFile = "evidence";
    const syntheticKey = `info|EVIDENCE_TRUNCATED|${syntheticFile}||||`;
    if (!seen.has(syntheticKey)) {
      seen.add(syntheticKey);
      findings.push({
        id: `pending-${order.value}-2`,
        ...makeFinding(
          "info",
          "EVIDENCE_TRUNCATED",
          syntheticFile,
          null,
          "Evidence processing stopped at a safety limit. Split the input into smaller batches.",
          "",
        ),
      });
      order.value += 1;
    }
  }

  const sorted = findings
    .map((finding, index) => ({ finding, index }))
    .sort((a, b) => {
      const severityDiff = severityOrder[a.finding.severity] - severityOrder[b.finding.severity];
      return severityDiff !== 0 ? severityDiff : a.index - b.index;
    })
    .map(({ finding }, index) => ({ ...finding, id: `F${index + 1}` }));

  stats.high = sorted.filter((finding) => finding.severity === "high").length;
  stats.warn = sorted.filter((finding) => finding.severity === "warn").length;
  stats.info = sorted.filter((finding) => finding.severity === "info").length;
  stats.findings = sorted.length;
  stats.truncated = truncated;

  const normalizedOptions = normalizeOptions(options);
  const report = renderReport(normalizedOptions, sorted, stats);
  const json = JSON.stringify(
    {
      profile: normalizedOptions.profile,
      allowF5Stock: normalizedOptions.allowF5Stock,
      summary: stats,
      findings: sorted,
    },
    null,
    2,
  );

  return { findings: sorted, stats, report, json };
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

/** Parse the module-directory textarea: one absolute path per line. */
export function parseModuleDirsInput(value: string): string[] {
  return value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}
