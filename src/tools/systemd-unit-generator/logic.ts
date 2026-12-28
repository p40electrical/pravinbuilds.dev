/**
 * Pure command → systemd service unit generator. No DOM, React, or network access.
 */

export type RestartPolicy =
  | "no"
  | "on-success"
  | "on-failure"
  | "on-abnormal"
  | "on-abort"
  | "on-watchdog"
  | "always";

export type ServiceType = "simple" | "exec" | "forking" | "notify" | "oneshot";

export const RESTART_POLICIES: readonly RestartPolicy[] = [
  "no",
  "on-success",
  "on-failure",
  "on-abnormal",
  "on-abort",
  "on-watchdog",
  "always",
];

export const SERVICE_TYPES: readonly ServiceType[] = [
  "simple",
  "exec",
  "forking",
  "notify",
  "oneshot",
];

export interface UnitOptions {
  /** Unit file name without `.service`, for example `inventory-api`. */
  serviceName: string;
  /** Human-readable Description=. Falls back to the service name. */
  description: string;
  /** User= value. Empty means root, which the generator flags. */
  user: string;
  group: string;
  workingDirectory: string;
  restart: RestartPolicy;
  restartSec: string;
  serviceType: ServiceType;
  environmentFile: string;
  /** Extra KEY=value lines, one per line. Values from the command prefix win. */
  environment: string;
  afterNetwork: boolean;
  hardening: boolean;
  memoryMax: string;
}

export const DEFAULT_OPTIONS: UnitOptions = {
  serviceName: "my-app",
  description: "",
  user: "",
  group: "",
  workingDirectory: "",
  restart: "on-failure",
  restartSec: "5",
  serviceType: "simple",
  environmentFile: "",
  environment: "",
  afterNetwork: true,
  hardening: true,
  memoryMax: "",
};

export const MAX_INPUT_CHARS = 20_000;

export const HARDENING_DIRECTIVES: readonly string[] = [
  "NoNewPrivileges=true",
  "PrivateTmp=true",
  "ProtectSystem=strict",
  "ProtectHome=true",
  "ProtectKernelTunables=true",
  "ProtectKernelModules=true",
  "ProtectControlGroups=true",
  "RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6",
  "RestrictSUIDSGID=true",
  "LockPersonality=true",
  "RestrictRealtime=true",
];

export type WarningSeverity = "high" | "medium" | "info";

export interface UnitWarning {
  code: string;
  severity: WarningSeverity;
  message: string;
}

export interface UnitStats {
  lines: number;
  directives: number;
  warnings: number;
  environmentVariables: number;
  hardeningDirectives: number;
}

export type UnitResult =
  | {
      ok: true;
      data: string;
      warnings: UnitWarning[];
      stats: UnitStats;
      installCommands: string[];
      unitPath: string;
    }
  | { ok: false; error: string; line?: number; column?: number; field?: string };

export const SAMPLE_COMMAND = `NODE_ENV=production PORT=3000 \\
/usr/bin/node /opt/inventory-api/server.js --config /opt/inventory-api/config.toml`;

export const SAMPLE_OPTIONS: Partial<UnitOptions> = {
  serviceName: "inventory-api",
  description: "Inventory API backend",
  user: "inventory",
  group: "inventory",
  workingDirectory: "/opt/inventory-api",
  restart: "on-failure",
  restartSec: "5",
  serviceType: "simple",
  environmentFile: "/etc/inventory-api/env",
  environment: "LOG_FORMAT=json",
  afterNetwork: true,
  hardening: true,
  memoryMax: "512M",
};

interface CommandToken {
  value: string;
  kind: "word" | "operator";
  line: number;
  column: number;
}

interface EnvEntry {
  key: string;
  value: string;
  line: number;
  column: number;
}

interface ParsedCommand {
  program: string;
  programLine: number;
  programColumn: number;
  args: string[];
  env: EnvEntry[];
  cwd?: string;
  usedSudo: boolean;
}

class UnitParseError extends Error {
  line: number;
  column: number;

  constructor(message: string, line: number, column: number) {
    super(message);
    this.name = "UnitParseError";
    this.line = line;
    this.column = column;
  }
}

const OPERATOR_CHARS = new Set([";", "|", "&", ">", "<", "(", ")", "`"]);
const ENV_PREFIX_RE = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s;
const ENV_KEY_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const SERVICE_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_.@-]*$/;
const USER_RE = /^(?:[A-Za-z_][A-Za-z0-9_.-]*|\d+)$/;
const MEMORY_RE = /^(?:\d+(?:\.\d+)?[KMGT]?|\d+%|infinity)$/;
const TIMESPAN_RE =
  /^\d+(?:\.\d+)?\s*(?:us|ms|s|sec|second|seconds|m|min|minute|minutes|h|hr|hour|hours)?$/i;
const SECRET_KEY_RE =
  /(?:SECRET|TOKEN|PASSWORD|PASSWD|PASS$|API_?KEY|PRIVATE_?KEY|CREDENTIAL|AUTH)/i;
const SAFE_EXEC_RE = /^[A-Za-z0-9_@.,:/+=%$-]+$/;
const SAFE_ENV_RE = /^[A-Za-z0-9_@.,:/+=%$-]+$/;
const ABSOLUTE_PATH_RE = /^\//;

function tokenize(source: string): CommandToken[] {
  const tokens: CommandToken[] = [];
  const len = source.length;
  let i = 0;
  let line = 1;
  let column = 1;

  const advance = (count = 1) => {
    for (let step = 0; step < count && i < len; step += 1) {
      if (source[i] === "\n") {
        line += 1;
        column = 1;
      } else {
        column += 1;
      }
      i += 1;
    }
  };

  while (i < len) {
    const ch = source[i];
    if (ch === " " || ch === "\t" || ch === "\n") {
      advance();
      continue;
    }
    if (ch === "\\" && source[i + 1] === "\n") {
      advance(2);
      continue;
    }
    if (ch === "#") {
      while (i < len && source[i] !== "\n") advance();
      continue;
    }

    const tokenLine = line;
    const tokenColumn = column;

    const two = source.slice(i, i + 2);
    if (two === "&&" || two === "||" || two === ">>" || two === "$(") {
      tokens.push({ value: two, kind: "operator", line: tokenLine, column: tokenColumn });
      advance(2);
      continue;
    }
    if (OPERATOR_CHARS.has(ch)) {
      tokens.push({ value: ch, kind: "operator", line: tokenLine, column: tokenColumn });
      advance();
      continue;
    }

    let value = "";
    let started = false;

    while (i < len) {
      const c = source[i];
      if (c === " " || c === "\t" || c === "\n") break;
      if (c === "\\") {
        if (source[i + 1] === "\n") {
          advance(2);
          started = true;
          continue;
        }
        if (i + 1 < len) {
          advance();
          value += source[i];
          advance();
          started = true;
          continue;
        }
        value += "\\";
        advance();
        started = true;
        continue;
      }
      if (c === "'") {
        const quoteLine = line;
        const quoteColumn = column;
        advance();
        started = true;
        let closed = false;
        while (i < len) {
          if (source[i] === "'") {
            advance();
            closed = true;
            break;
          }
          value += source[i];
          advance();
        }
        if (!closed) {
          throw new UnitParseError("Unterminated single quote.", quoteLine, quoteColumn);
        }
        continue;
      }
      if (c === '"') {
        const quoteLine = line;
        const quoteColumn = column;
        advance();
        started = true;
        let closed = false;
        while (i < len) {
          const inner = source[i];
          if (inner === '"') {
            advance();
            closed = true;
            break;
          }
          if (inner === "\\") {
            const next = source[i + 1];
            if (next === "\n") {
              advance(2);
              continue;
            }
            if (next === '"' || next === "\\" || next === "$" || next === "`") {
              advance();
              value += next;
              advance();
              continue;
            }
            if (next !== undefined) {
              advance();
              value += `\\${next}`;
              advance();
              continue;
            }
            value += "\\";
            advance();
            continue;
          }
          value += inner;
          advance();
        }
        if (!closed) {
          throw new UnitParseError("Unterminated double quote.", quoteLine, quoteColumn);
        }
        continue;
      }
      if (c === "`" || (c === "$" && source[i + 1] === "(")) break;
      if (OPERATOR_CHARS.has(c)) break;
      value += c;
      advance();
      started = true;
    }

    if (started) {
      tokens.push({ value, kind: "word", line: tokenLine, column: tokenColumn });
    } else {
      // Defensive: an operator character ended the word loop without being consumed.
      advance();
    }
  }

  return tokens;
}

function shellOperatorError(token: CommandToken): UnitParseError {
  let reason: string;
  switch (token.value) {
    case "&&":
    case "||":
      reason =
        "does not chain commands. Put the folder in WorkingDirectory, move setup steps to a script, or wrap the logic in /bin/sh -c when you really need shell features.";
      break;
    case ";":
      reason =
        "does not run one command after another from your shell syntax. Move the steps into a script or split them into ExecStartPre= lines.";
      break;
    case "|":
      reason =
        "does not support pipes. Move the pipeline into a shell script and start the script instead.";
      break;
    case ">":
    case ">>":
    case "<":
      reason =
        "does not interpret output or input redirection. Use StandardOutput= or StandardError= for logs, or move the redirection into a wrapper script.";
      break;
    case "&":
      reason =
        "does not support background jobs. Run the program in the foreground with Type=simple so systemd can supervise it.";
      break;
    case "`":
    case "$(":
      reason =
        "does not support command substitution. Compute the value before you write the unit file and paste the literal value.";
      break;
    default:
      reason =
        "does not evaluate subshells or grouping. Move the logic into a script and start the script.";
  }
  return new UnitParseError(
    `\`${token.value}\` is shell syntax, and systemd ExecStart runs the program directly: it ${reason}`,
    token.line,
    token.column,
  );
}

function parseCommand(source: string): ParsedCommand {
  const tokens = tokenize(source);
  if (tokens.length === 0) {
    throw new UnitParseError(
      "Enter a command to convert, for example: node /opt/app/server.js",
      1,
      1,
    );
  }

  let index = 0;
  let usedSudo = false;

  const current = () => tokens[index];

  if (current()?.kind === "word" && current().value === "sudo") {
    usedSudo = true;
    index += 1;
    while (index < tokens.length && tokens[index].kind === "word") {
      const option = tokens[index].value;
      if (!/^-[A-Za-z]+$/.test(option)) break;
      index += 1;
      if (/[ug]/.test(option) && index < tokens.length) index += 1;
    }
  }

  if (current()?.kind === "word" && current().value === "env") {
    index += 1;
  }

  let cwd: string | undefined;
  if (current()?.kind === "word" && current().value === "cd") {
    const cdToken = current();
    const dir = tokens[index + 1];
    const separator = tokens[index + 2];
    if (dir?.kind === "word" && separator?.kind === "operator" && separator.value === "&&") {
      cwd = dir.value;
      index += 3;
    } else {
      throw new UnitParseError(
        "`cd` is a shell builtin, not a program. Remove it and set WorkingDirectory=, or write `cd /opt/your-app && your-command` so the generator can move the folder into WorkingDirectory=.",
        cdToken.line,
        cdToken.column,
      );
    }
  }

  const env: EnvEntry[] = [];
  while (index < tokens.length && tokens[index].kind === "word") {
    const match = ENV_PREFIX_RE.exec(tokens[index].value);
    if (!match) break;
    env.push({
      key: match[1],
      value: match[2],
      line: tokens[index].line,
      column: tokens[index].column,
    });
    index += 1;
  }

  if (index < tokens.length && tokens[index].kind === "word" && tokens[index].value === "env") {
    index += 1;
  }

  const programToken = tokens[index];
  if (!programToken) {
    const last = tokens[tokens.length - 1];
    throw new UnitParseError(
      "Add a program to run after the environment variables, for example: node /opt/app/server.js",
      last.line,
      last.column,
    );
  }
  if (programToken.kind === "operator") throw shellOperatorError(programToken);
  if (!programToken.value) {
    throw new UnitParseError(
      "The program name is empty. Enter the executable that systemd should start.",
      programToken.line,
      programToken.column,
    );
  }

  const program = programToken.value;
  if (program.includes("/") && !ABSOLUTE_PATH_RE.test(program)) {
    throw new UnitParseError(
      `\`${program}\` is a relative path. ExecStart needs an absolute path such as /opt/app/${program.replace(/^\.\//, "")} or a bare program name that systemd finds in its fixed search path.`,
      programToken.line,
      programToken.column,
    );
  }

  index += 1;
  const args: string[] = [];
  for (; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token.kind === "operator") throw shellOperatorError(token);
    args.push(token.value);
  }

  return {
    program,
    programLine: programToken.line,
    programColumn: programToken.column,
    args,
    env,
    cwd,
    usedSudo,
  };
}

/** Escape one ExecStart argument: `%` specifiers and `$` variable expansion become literal. */
export function escapeExecArg(value: string): string {
  const escaped = value.replace(/%/g, "%%").replace(/\$/g, () => "$$");
  if (escaped.length === 0) return '""';
  if (SAFE_EXEC_RE.test(escaped)) return escaped;
  let quoted = "";
  for (const ch of escaped) {
    if (ch === "\\") quoted += "\\\\";
    else if (ch === '"') quoted += '\\"';
    else if (ch === "\n") quoted += "\\n";
    else if (ch === "\r") quoted += "\\r";
    else if (ch === "\t") quoted += "\\t";
    else quoted += ch;
  }
  return `"${quoted}"`;
}

/** Escape a KEY=value assignment for Environment= / EnvironmentFile-style parsing. */
function envAssignment(key: string, value: string): string {
  // `%` is a specifier everywhere in unit files; `$` is literal in Environment=.
  const escaped = value.replace(/%/g, "%%");
  const assignment = `${key}=${escaped}`;
  if (escaped.length === 0) return assignment;
  if (SAFE_ENV_RE.test(assignment)) return assignment;
  let quoted = "";
  for (const ch of assignment) {
    if (ch === "\\") quoted += "\\\\";
    else if (ch === '"') quoted += '\\"';
    else if (ch === "\n") quoted += "\\n";
    else if (ch === "\r") quoted += "\\r";
    else if (ch === "\t") quoted += "\\t";
    else quoted += ch;
  }
  return `"${quoted}"`;
}

function escapePathSetting(value: string): string {
  const escaped = value.replace(/%/g, "%%");
  if (!/[\s"'\\]/.test(escaped)) return escaped;
  const quoted = escaped.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  return `"${quoted}"`;
}

function escapeDescription(value: string): string {
  return value.replace(/\s+/g, " ").trim().replace(/%/g, "%%");
}

function parseEnvironmentLines(source: string): EnvEntry[] {
  const entries: EnvEntry[] = [];
  const lines = source.split(/\r\n|\n|\r/);
  for (let index = 0; index < lines.length; index += 1) {
    const raw = lines[index];
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const lineNumber = index + 1;
    const equalIndex = raw.indexOf("=");
    if (equalIndex === -1) {
      throw new UnitParseError(
        `Environment line "${trimmed.slice(0, 40)}" has no "=". Use KEY=value, one per line.`,
        lineNumber,
        1,
      );
    }
    const key = raw.slice(0, equalIndex).trim();
    if (!ENV_KEY_RE.test(key)) {
      throw new UnitParseError(
        `Invalid environment variable name "${key.slice(0, 40)}". Names start with a letter or underscore and use letters, digits, and underscores.`,
        lineNumber,
        raw.indexOf(key) + 1,
      );
    }
    let value = raw.slice(equalIndex + 1).trim();
    if (
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'")))
    ) {
      value = value.slice(1, -1);
    }
    entries.push({ key, value, line: lineNumber, column: raw.indexOf("=") + 1 });
  }
  return entries;
}

function fail(message: string, field: string): UnitResult {
  return { ok: false, error: message, field };
}

export function generateSystemdUnit(
  command: string,
  options: Partial<UnitOptions> = {},
): UnitResult {
  const opts: UnitOptions = { ...DEFAULT_OPTIONS, ...options };

  if (typeof command !== "string") {
    return fail("The command must be text.", "command");
  }
  if (command.length > MAX_INPUT_CHARS) {
    return fail(
      `The command is ${command.length} characters, over the ${MAX_INPUT_CHARS}-character limit. Move long scripts into a file and start the script instead.`,
      "command",
    );
  }
  if (!command.trim()) {
    return fail(
      "Enter a command to convert, for example: node /opt/inventory-api/server.js",
      "command",
    );
  }

  let name = opts.serviceName.trim();
  if (name.toLowerCase().endsWith(".service")) {
    name = name.slice(0, -".service".length);
  }
  if (!name) {
    return fail("Service name is required, for example inventory-api.", "serviceName");
  }
  if (name.length > 64 || !SERVICE_NAME_RE.test(name)) {
    return fail(
      "Invalid service name. Use letters, digits, dots, underscores, hyphens, or @, start with a letter or digit, and keep it at most 64 characters. Do not include slashes or spaces.",
      "serviceName",
    );
  }

  if (!RESTART_POLICIES.includes(opts.restart)) {
    return fail(`Invalid Restart= value. Use one of: ${RESTART_POLICIES.join(", ")}.`, "restart");
  }
  if (!SERVICE_TYPES.includes(opts.serviceType)) {
    return fail(`Invalid Type= value. Use one of: ${SERVICE_TYPES.join(", ")}.`, "serviceType");
  }
  if (
    opts.serviceType === "oneshot" &&
    (opts.restart === "always" || opts.restart === "on-success")
  ) {
    return fail(
      `Restart=${opts.restart} is not allowed with Type=oneshot. Use Restart=on-failure or Restart=no, or change Type=simple.`,
      "restart",
    );
  }

  const user = opts.user.trim();
  if (user && !USER_RE.test(user)) {
    return fail(
      "Invalid user name. Use a Linux user name or numeric UID, without spaces or special characters.",
      "user",
    );
  }
  const group = opts.group.trim();
  if (group && !USER_RE.test(group)) {
    return fail(
      "Invalid group name. Use a Linux group name or numeric GID, without spaces or special characters.",
      "group",
    );
  }

  let workingDirectory = opts.workingDirectory.trim();
  if (workingDirectory && !ABSOLUTE_PATH_RE.test(workingDirectory)) {
    return fail(
      "WorkingDirectory must be an absolute path, for example /opt/inventory-api.",
      "workingDirectory",
    );
  }

  const environmentFile = opts.environmentFile.trim();
  if (environmentFile && !ABSOLUTE_PATH_RE.test(environmentFile)) {
    return fail(
      "EnvironmentFile must be an absolute path, for example /etc/inventory-api/env.",
      "environmentFile",
    );
  }

  const memoryMax = opts.memoryMax.trim();
  if (memoryMax && !MEMORY_RE.test(memoryMax)) {
    return fail(
      "MemoryMax must be a size such as 512M or 2G, a percentage such as 60%, or infinity.",
      "memoryMax",
    );
  }

  const restartSec = opts.restartSec.trim();
  if (restartSec && !TIMESPAN_RE.test(restartSec)) {
    return fail(
      "RestartSec must be a duration such as 5, 5s, 500ms, or 1min. Leave it empty to use the systemd default of 100ms.",
      "restartSec",
    );
  }

  let parsed: ParsedCommand;
  try {
    parsed = parseCommand(command);
  } catch (error) {
    if (error instanceof UnitParseError) {
      return { ok: false, error: error.message, line: error.line, column: error.column };
    }
    return fail("Could not parse the command.", "command");
  }

  const warnings: UnitWarning[] = [];
  const addWarning = (code: string, severity: WarningSeverity, message: string) => {
    warnings.push({ code, severity, message });
  };

  if (parsed.cwd !== undefined) {
    if (!ABSOLUTE_PATH_RE.test(parsed.cwd)) {
      return fail(
        `The folder in \`cd ${parsed.cwd}\` must be an absolute path, for example /opt/inventory-api.`,
        "workingDirectory",
      );
    }
    if (!workingDirectory) {
      workingDirectory = parsed.cwd;
      addWarning(
        "CD_MOVED",
        "info",
        `\`cd ${parsed.cwd}\` was removed from ExecStart and written as WorkingDirectory=${parsed.cwd}.`,
      );
    } else if (workingDirectory !== parsed.cwd) {
      addWarning(
        "CD_REPLACED",
        "medium",
        `\`cd ${parsed.cwd}\` was removed from ExecStart, but WorkingDirectory is set to ${workingDirectory}. Keep the folder you actually want.`,
      );
    }
  }

  let extraEnv: EnvEntry[] = [];
  try {
    extraEnv = parseEnvironmentLines(opts.environment);
  } catch (error) {
    if (error instanceof UnitParseError) {
      return { ok: false, error: error.message, line: error.line, column: error.column };
    }
    return fail("Could not parse the extra environment lines.", "environment");
  }

  const envMap = new Map<string, string>();
  for (const entry of parsed.env) envMap.set(entry.key, entry.value);
  for (const entry of extraEnv) envMap.set(entry.key, entry.value);

  if (parsed.env.length > 0) {
    addWarning(
      "PREFIX_ENV_MOVED",
      "info",
      `Leading KEY=value assignments (${parsed.env.map((entry) => entry.key).join(", ")}) are not shell syntax for systemd; they were moved into Environment= lines.`,
    );
  }

  if (parsed.usedSudo) {
    addWarning(
      "SUDO_REMOVED",
      "medium",
      "`sudo` was removed from ExecStart. systemd starts the service as root by default or as the User= you set. Never put sudo inside a unit file, because the process cannot prompt for a password.",
    );
  }

  if (!parsed.program.startsWith("/")) {
    addWarning(
      "PATH_LOOKUP",
      "medium",
      `\`${parsed.program}\` is not an absolute path. systemd searches only /usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin, not your shell PATH, so nvm, pyenv, or virtualenv binaries need the full path. Find it with \`command -v ${parsed.program}\`.`,
    );
  }

  if (!user || user === "root") {
    addWarning(
      "ROOT_USER",
      "high",
      "The service runs as root because User= is empty or root. Create an unprivileged system user, for example `sudo useradd --system --no-create-home --shell /usr/sbin/nologin inventory`, and set User= and Group=.",
    );
  } else if (group && group !== user) {
    addWarning(
      "GROUP_DIFFERS",
      "info",
      `Group=${group} differs from User=${user}. Make sure that group exists and that the app files are readable by it.`,
    );
  }

  if (group && !user) {
    addWarning(
      "GROUP_WITHOUT_USER",
      "medium",
      "Group= is set without User=, so the process still runs as root (uid 0) with that group.",
    );
  }

  const secretKeys = [...envMap.keys()].filter(
    (key) => SECRET_KEY_RE.test(key) && (envMap.get(key) ?? "").length > 0,
  );
  if (secretKeys.length > 0) {
    const suggestedFile = environmentFile || `/etc/${name}/env`;
    addWarning(
      "SECRET_IN_ENVIRONMENT",
      "high",
      `Environment variable ${secretKeys.map((key) => `\`${key}\``).join(", ")} looks like a secret and is written in plain text into the unit file. Move it to EnvironmentFile=${suggestedFile} with \`chmod 600\`, and remove the literal value here.`,
    );
  }

  if (environmentFile) {
    addWarning(
      "ENV_FILE_PERMISSIONS",
      "info",
      `systemd reads EnvironmentFile=${environmentFile} as root before dropping to User=${user || "root"}. Keep the file owned by root with \`chmod 600\`, and quote values that contain spaces.`,
    );
  }

  if (opts.serviceType === "forking") {
    addWarning(
      "FORKING_TYPE",
      "info",
      "Type=forking expects the program to daemonize (fork a child and let the parent exit). Most Node.js, Python, and Go apps stay in the foreground, so Type=simple is usually correct.",
    );
  }
  if (opts.serviceType === "oneshot") {
    addWarning(
      "ONESHOT_TYPE",
      "info",
      "Type=oneshot runs the command once and then exits. Add RemainAfterExit=yes to [Service] if the unit should stay active (exited) after it finishes.",
    );
  }

  if (opts.hardening) {
    if (workingDirectory && /^\/(?:home|root)(?:\/|$)/.test(workingDirectory)) {
      addWarning(
        "PROTECT_HOME_CONFLICT",
        "medium",
        `ProtectHome=true hides /home and /root, including WorkingDirectory=${workingDirectory}. Move the app to /opt or /srv, or remove ProtectHome=true from the unit.`,
      );
    }
    if (workingDirectory) {
      addWarning(
        "READ_WRITE_PATHS",
        "medium",
        `ProtectSystem=strict mounts the filesystem read-only except /dev, /proc, and /sys. If the app writes files inside ${workingDirectory} or another folder, add ReadWritePaths=${workingDirectory} (or the data folder) to [Service].`,
      );
    }
  }

  const dollarInArgs = [parsed.program, ...parsed.args].some((value) => /\$[A-Za-z_{]/.test(value));
  if (dollarInArgs) {
    addWarning(
      "DOLLAR_ESCAPED",
      "info",
      "Dollar signs in the command were escaped as `$$` so systemd passes them literally. To let systemd expand a variable from Environment= inside ExecStart, edit the unit and write `$VARIABLE` yourself.",
    );
  }

  if (workingDirectory && !/^[A-Za-z0-9_@.,:/=+-]+$/.test(workingDirectory)) {
    addWarning(
      "WORKING_DIRECTORY_QUOTED",
      "info",
      `WorkingDirectory=${workingDirectory} contains spaces or special characters and was quoted in the unit file. Double-check the path.`,
    );
  }

  const description = escapeDescription(opts.description) || escapeDescription(name);
  const execParts = [parsed.program, ...parsed.args].map(escapeExecArg).join(" ");

  const unitLines: string[] = [];
  unitLines.push(`# /etc/systemd/system/${name}.service`);
  unitLines.push("");
  unitLines.push("[Unit]");
  unitLines.push(`Description=${description}`);
  if (opts.afterNetwork) {
    unitLines.push("After=network-online.target");
    unitLines.push("Wants=network-online.target");
  }
  unitLines.push("");
  unitLines.push("[Service]");
  unitLines.push(`Type=${opts.serviceType}`);
  if (user) unitLines.push(`User=${user}`);
  if (group) unitLines.push(`Group=${group}`);
  if (workingDirectory) {
    unitLines.push(`WorkingDirectory=${escapePathSetting(workingDirectory)}`);
  }
  for (const [key, value] of envMap) {
    unitLines.push(`Environment=${envAssignment(key, value)}`);
  }
  if (environmentFile) {
    unitLines.push(`EnvironmentFile=${escapePathSetting(environmentFile)}`);
  }
  unitLines.push(`ExecStart=${execParts}`);
  unitLines.push(`Restart=${opts.restart}`);
  if (restartSec) unitLines.push(`RestartSec=${restartSec}`);
  if (memoryMax) unitLines.push(`MemoryMax=${memoryMax}`);
  let hardeningCount = 0;
  if (opts.hardening) {
    for (const directive of HARDENING_DIRECTIVES) {
      unitLines.push(directive);
      hardeningCount += 1;
    }
  }
  unitLines.push("");
  unitLines.push("[Install]");
  unitLines.push("WantedBy=multi-user.target");

  const data = `${unitLines.join("\n")}\n`;
  const directives = unitLines.filter(
    (line) => line.trim().length > 0 && !line.trimStart().startsWith("#") && !line.startsWith("["),
  ).length;

  const installCommands = [
    `sudo install -m 644 ${name}.service /etc/systemd/system/${name}.service`,
    "sudo systemctl daemon-reload",
    `sudo systemctl enable --now ${name}.service`,
    `journalctl -u ${name}.service -f`,
  ];

  return {
    ok: true,
    data,
    warnings,
    stats: {
      lines: unitLines.length,
      directives,
      warnings: warnings.length,
      environmentVariables: envMap.size,
      hardeningDirectives: hardeningCount,
    },
    installCommands,
    unitPath: `/etc/systemd/system/${name}.service`,
  };
}
