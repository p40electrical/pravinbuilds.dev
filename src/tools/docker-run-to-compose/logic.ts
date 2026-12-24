/**
 * Pure `docker run` → Compose Spec conversion. No DOM, React, or network access.
 */

export interface ComposeOptions {
  /** Add the obsolete top-level `version` key for legacy Compose v1 files. */
  includeVersion: boolean;
  /** Emit long-syntax volume entries instead of `source:target:mode` strings. */
  longVolumes: boolean;
}

export const DEFAULT_OPTIONS: ComposeOptions = {
  includeVersion: false,
  longVolumes: false,
};

export const MAX_INPUT_CHARS = 100_000;

export interface ComposeStats {
  services: number;
  namedVolumes: number;
  externalNetworks: number;
  notes: number;
  lines: number;
}

export type ComposeResult =
  | { ok: true; data: string; notes: string[]; stats: ComposeStats }
  | { ok: false; error: string; line?: number; column?: number };

export const SAMPLE_INPUT = `docker run -d \\
  --name inventory-api \\
  --restart unless-stopped \\
  -p 127.0.0.1:8080:3000 \\
  -e NODE_ENV=production \\
  -e TZ=Asia/Kolkata \\
  -v ./uploads:/app/uploads \\
  -v inventory-cache:/app/.cache \\
  --health-cmd "curl -fsS http://localhost:3000/health || exit 1" \\
  --health-interval 30s \\
  --health-timeout 5s \\
  --health-retries 3 \\
  --log-driver json-file \\
  --log-opt max-size=10m \\
  --memory 512m \\
  --cpus 1.5 \\
  inventory-api:2.4.1

docker run -d \\
  --name inventory-db \\
  --restart unless-stopped \\
  -e POSTGRES_DB=inventory \\
  -e POSTGRES_USER=inventory \\
  -e POSTGRES_PASSWORD=change-me \\
  -v inventory-db:/var/lib/postgresql/data \\
  postgres:16-alpine`;

interface Token {
  value: string;
  line: number;
  col: number;
}

class ComposeParseError extends Error {
  line: number;
  column: number;

  constructor(message: string, line: number, column: number) {
    super(message);
    this.name = "ComposeParseError";
    this.line = line;
    this.column = column;
  }
}

function failAt(message: string, token?: Token, fallbackLine = 1): never {
  throw new ComposeParseError(message, token?.line ?? fallbackLine, token?.col ?? 1);
}

function truncate(value: string, max = 60): string {
  const single = value.replace(/\s+/g, " ");
  return single.length > max ? `${single.slice(0, max - 1)}…` : single;
}

function tokenize(source: string, startLine: number): Token[] {
  const tokens: Token[] = [];
  const len = source.length;
  let i = 0;
  let line = startLine;
  let col = 1;

  const advance = () => {
    if (source[i] === "\n") {
      line += 1;
      col = 1;
    } else {
      col += 1;
    }
    i += 1;
  };

  while (i < len) {
    const ch = source[i];
    if (ch === " " || ch === "\t" || ch === "\n") {
      advance();
      continue;
    }
    if (ch === "\\" && source[i + 1] === "\n") {
      advance();
      advance();
      continue;
    }
    if (ch === "#") {
      while (i < len && source[i] !== "\n") advance();
      continue;
    }

    const tokenLine = line;
    const tokenCol = col;
    let value = "";

    while (i < len) {
      const c = source[i];
      if (c === " " || c === "\t" || c === "\n") break;

      if (c === "\\") {
        if (source[i + 1] === "\n") {
          advance();
          advance();
          continue;
        }
        if (i + 1 < len) {
          const next = source[i + 1];
          if (/[A-Za-z0-9_.]/.test(next)) {
            // Keep Windows path separators such as C:\Users\ada literal in unquoted tokens.
            value += "\\";
            advance();
            continue;
          }
          advance();
          value += source[i];
          advance();
          continue;
        }
        value += "\\";
        advance();
        continue;
      }

      if (c === "'") {
        const quoteLine = line;
        const quoteCol = col;
        advance();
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
          throw new ComposeParseError("Unterminated single quote.", quoteLine, quoteCol);
        }
        continue;
      }

      if (c === "$" && source[i + 1] === "'") {
        const quoteLine = line;
        const quoteCol = col;
        advance();
        advance();
        let closed = false;
        while (i < len) {
          if (source[i] === "'") {
            advance();
            closed = true;
            break;
          }
          if (source[i] === "\\" && i + 1 < len) {
            advance();
            const esc = source[i];
            if (esc === "n") value += "\n";
            else if (esc === "t") value += "\t";
            else if (esc === "r") value += "\r";
            else if (esc === "\\") value += "\\";
            else if (esc === "'") value += "'";
            else if (esc === '"') value += '"';
            else value += esc;
            advance();
            continue;
          }
          value += source[i];
          advance();
        }
        if (!closed) {
          throw new ComposeParseError("Unterminated $'...' string.", quoteLine, quoteCol);
        }
        continue;
      }

      if (c === '"') {
        const quoteLine = line;
        const quoteCol = col;
        advance();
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
              advance();
              advance();
              continue;
            }
            if (next === '"' || next === "\\" || next === "$" || next === "`") {
              advance();
              value += next;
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
          throw new ComposeParseError("Unterminated double quote.", quoteLine, quoteCol);
        }
        continue;
      }

      value += c;
      advance();
    }

    tokens.push({ value, line: tokenLine, col: tokenCol });
  }

  return tokens;
}

function isContinuation(line: string): boolean {
  let end = line.length;
  while (end > 0 && (line[end - 1] === " " || line[end - 1] === "\t")) end -= 1;
  let count = 0;
  while (end - 1 - count >= 0 && line[end - 1 - count] === "\\") count += 1;
  return count % 2 === 1;
}

interface CommandGroup {
  text: string;
  line: number;
}

function splitCommands(normalized: string): { groups: CommandGroup[]; skipped: string[] } {
  const lines = normalized.split("\n");
  const groups: CommandGroup[] = [];
  const skipped: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const raw = lines[i];
    if (!raw.trim()) {
      i += 1;
      continue;
    }
    if (raw.trimStart().startsWith("#")) {
      i += 1;
      continue;
    }

    const start = i;
    const parts: string[] = [];
    let current = raw;
    let continued = isContinuation(current);
    parts.push(continued ? current.replace(/[ \t]+$/, "") : current);

    while (continued && i + 1 < lines.length) {
      i += 1;
      current = lines[i];
      continued = isContinuation(current);
      parts.push(continued ? current.replace(/[ \t]+$/, "") : current);
    }
    i += 1;

    const text = parts.join("\n");
    const trimmed = text.trimStart();
    if (
      /^(?:\$\s+)?(?:sudo\s+)?(?:docker|docker\.exe|podman)\s+(?:container\s+)?run\b/i.test(trimmed)
    ) {
      groups.push({ text, line: start + 1 });
    } else {
      skipped.push(
        `Line ${start + 1}: skipped a command that does not start with \`docker run\`. Only \`docker run\` commands are converted.`,
      );
    }
  }

  return { groups, skipped };
}

interface VolumeMount {
  type: "bind" | "volume";
  source?: string;
  target: string;
  readOnly: boolean;
  rawShort: string;
  consistency?: string;
  selinux?: string;
  nocopy?: boolean;
}

interface UlimitConfig {
  soft: number;
  hard?: number;
}

interface GpuConfig {
  driver: string;
  count?: "all" | number;
  deviceIds?: string[];
}

interface HealthcheckConfig {
  test?: string;
  interval?: string;
  timeout?: string;
  retries?: number;
  startPeriod?: string;
  startInterval?: string;
  disable: boolean;
}

interface LoggingConfig {
  driver?: string;
  options: Map<string, string>;
}

interface ServiceConfig {
  name: string;
  containerName?: string;
  image: string;
  command: string[];
  restart?: string;
  ports: string[];
  expose: string[];
  environment: Map<string, string | null>;
  envFiles: string[];
  volumes: VolumeMount[];
  tmpfs: string[];
  workdir?: string;
  user?: string;
  entrypoint?: string;
  networkMode?: string;
  networks: string[];
  networkAliases: string[];
  extraHosts: string[];
  dns: string[];
  dnsSearch: string[];
  dnsOpt: string[];
  hostname?: string;
  domainname?: string;
  labels: string[];
  healthcheck: HealthcheckConfig;
  logging: LoggingConfig;
  gpus?: GpuConfig;
  capAdd: string[];
  capDrop: string[];
  securityOpt: string[];
  privileged?: boolean;
  readOnly?: boolean;
  init?: boolean;
  memLimit?: string;
  memReservation?: string;
  memswapLimit?: string;
  cpus?: number;
  cpuShares?: number;
  cpuset?: string;
  pidsLimit?: number;
  shmSize?: string;
  blkioWeight?: number;
  oomScoreAdj?: number;
  ulimits: Map<string, UlimitConfig>;
  devices: string[];
  deviceCgroupRules: string[];
  groupAdd: string[];
  sysctls: string[];
  platform?: string;
  runtime?: string;
  pullPolicy?: string;
  stopSignal?: string;
  stopGracePeriod?: string;
  ipc?: string;
  pid?: string;
  uts?: string;
  usernsMode?: string;
  cgroupParent?: string;
  /** Value from Docker's --mac-address flag, emitted as Compose mac_address. */
  hardwareAddress?: string;
  tty?: boolean;
  stdinOpen?: boolean;
  notes: string[];
}

function createService(): ServiceConfig {
  return {
    name: "",
    image: "",
    command: [],
    ports: [],
    expose: [],
    environment: new Map(),
    envFiles: [],
    volumes: [],
    tmpfs: [],
    networks: [],
    networkAliases: [],
    extraHosts: [],
    dns: [],
    dnsSearch: [],
    dnsOpt: [],
    labels: [],
    healthcheck: { disable: false },
    logging: { options: new Map() },
    capAdd: [],
    capDrop: [],
    securityOpt: [],
    ulimits: new Map(),
    devices: [],
    deviceCgroupRules: [],
    groupAdd: [],
    sysctls: [],
    notes: [],
  };
}

const VALUE_FLAGS = new Set([
  "--name",
  "--restart",
  "--publish",
  "--expose",
  "--env",
  "--env-file",
  "--volume",
  "--mount",
  "--network",
  "--network-alias",
  "--hostname",
  "--domainname",
  "--add-host",
  "--workdir",
  "--user",
  "--entrypoint",
  "--cap-add",
  "--cap-drop",
  "--security-opt",
  "--tmpfs",
  "--shm-size",
  "--memory",
  "--memory-reservation",
  "--memory-swap",
  "--cpus",
  "--cpu-shares",
  "--cpuset-cpus",
  "--pids-limit",
  "--ulimit",
  "--log-driver",
  "--log-opt",
  "--label",
  "--device",
  "--device-cgroup-rule",
  "--gpus",
  "--platform",
  "--pull",
  "--stop-signal",
  "--stop-timeout",
  "--pid",
  "--ipc",
  "--uts",
  "--userns",
  "--cgroup-parent",
  "--mac-address",
  "--dns",
  "--dns-search",
  "--dns-opt",
  "--health-cmd",
  "--health-interval",
  "--health-timeout",
  "--health-retries",
  "--health-start-period",
  "--health-start-interval",
  "--group-add",
  "--sysctl",
  "--oom-score-adj",
  "--blkio-weight",
  "--runtime",
  "--attach",
  "--volumes-from",
  "--volume-driver",
  "--link",
  "--ip",
  "--ip6",
  "--link-local-ip",
  "--cidfile",
  "--detach-keys",
  "--storage-opt",
  "--isolation",
]);

const FLAG_ALIASES: Record<string, string> = {
  "-d": "--detach",
  "--detach": "--detach",
  "-i": "--interactive",
  "--interactive": "--interactive",
  "-t": "--tty",
  "--tty": "--tty",
  "-p": "--publish",
  "--publish": "--publish",
  "-v": "--volume",
  "--volume": "--volume",
  "-e": "--env",
  "--env": "--env",
  "--env-file": "--env-file",
  "--mount": "--mount",
  "--name": "--name",
  "--restart": "--restart",
  "--expose": "--expose",
  "-h": "--hostname",
  "--hostname": "--hostname",
  "--domainname": "--domainname",
  "--add-host": "--add-host",
  "-w": "--workdir",
  "--workdir": "--workdir",
  "-u": "--user",
  "--user": "--user",
  "--entrypoint": "--entrypoint",
  "--network": "--network",
  "--net": "--network",
  "--network-alias": "--network-alias",
  "--cap-add": "--cap-add",
  "--cap-drop": "--cap-drop",
  "--security-opt": "--security-opt",
  "--privileged": "--privileged",
  "--read-only": "--read-only",
  "--tmpfs": "--tmpfs",
  "--shm-size": "--shm-size",
  "-m": "--memory",
  "--memory": "--memory",
  "--memory-reservation": "--memory-reservation",
  "--memory-swap": "--memory-swap",
  "--cpus": "--cpus",
  "--cpu-shares": "--cpu-shares",
  "--cpuset-cpus": "--cpuset-cpus",
  "--pids-limit": "--pids-limit",
  "--ulimit": "--ulimit",
  "--log-driver": "--log-driver",
  "--log-opt": "--log-opt",
  "-l": "--label",
  "--label": "--label",
  "--device": "--device",
  "--device-cgroup-rule": "--device-cgroup-rule",
  "--gpus": "--gpus",
  "--platform": "--platform",
  "--pull": "--pull",
  "--stop-signal": "--stop-signal",
  "--stop-timeout": "--stop-timeout",
  "--init": "--init",
  "--pid": "--pid",
  "--ipc": "--ipc",
  "--uts": "--uts",
  "--userns": "--userns",
  "--cgroup-parent": "--cgroup-parent",
  "--mac-address": "--mac-address",
  "--dns": "--dns",
  "--dns-search": "--dns-search",
  "--dns-opt": "--dns-opt",
  "--health-cmd": "--health-cmd",
  "--health-interval": "--health-interval",
  "--health-timeout": "--health-timeout",
  "--health-retries": "--health-retries",
  "--health-start-period": "--health-start-period",
  "--health-start-interval": "--health-start-interval",
  "--no-healthcheck": "--no-healthcheck",
  "--group-add": "--group-add",
  "--sysctl": "--sysctl",
  "--oom-score-adj": "--oom-score-adj",
  "--blkio-weight": "--blkio-weight",
  "--runtime": "--runtime",
  "--rm": "--rm",
  "-P": "--publish-all",
  "--publish-all": "--publish-all",
  "-a": "--attach",
  "--attach": "--attach",
  "--volumes-from": "--volumes-from",
  "--volume-driver": "--volume-driver",
  "--link": "--link",
  "--ip": "--ip",
  "--ip6": "--ip6",
  "--link-local-ip": "--link-local-ip",
  "--cidfile": "--cidfile",
  "--detach-keys": "--detach-keys",
  "--storage-opt": "--storage-opt",
  "--oom-kill-disable": "--oom-kill-disable",
  "--sig-proxy": "--sig-proxy",
  "--disable-content-trust": "--disable-content-trust",
  "--isolation": "--isolation",
  "-q": "--quiet",
  "--quiet": "--quiet",
};

const RESTART_RE = /^(?:no|always|unless-stopped|on-failure(?::\d+)?)$/;
const SIZE_RE = /^\d+(?:\.\d+)?(?:[bkmg]|kb|mb|gb|kib|mib|gib)?$/i;
const DURATION_RE =
  /^\d+(?:\.\d+)?(?:ns|us|µs|μs|ms|s|m|h)(?:\d+(?:\.\d+)?(?:ns|us|µs|μs|ms|s|m|h))*$/;
const IMAGE_RE = /^[A-Za-z0-9][A-Za-z0-9._/@:-]*$/;
const CONTAINER_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;
const NETWORK_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;
const VOLUME_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;
const PORT_RANGE_RE = /^\d{1,5}(?:-\d{1,5})?$/;

function validPortRange(part: string): boolean {
  if (!PORT_RANGE_RE.test(part)) return false;
  const pieces = part.split("-").map(Number);
  const start = pieces[0];
  const end = pieces[1];
  if (start < 1 || start > 65535) return false;
  if (end !== undefined && (end < start || end > 65535)) return false;
  return true;
}

function parseInteger(raw: string, token: Token, flagName: string, min?: number): number {
  if (!/^-?\d+$/.test(raw.trim())) {
    failAt(`Invalid ${flagName} value \`${truncate(raw)}\`. Expected a whole number.`, token);
  }
  const value = Number(raw.trim());
  if (!Number.isSafeInteger(value)) {
    failAt(`Invalid ${flagName} value \`${truncate(raw)}\`. Expected a whole number.`, token);
  }
  if (min !== undefined && value < min) {
    failAt(`Invalid ${flagName} value \`${truncate(raw)}\`. Must be at least ${min}.`, token);
  }
  return value;
}

function validatePortValue(raw: string, token: Token, flagName: string): string {
  const invalid = (): never =>
    failAt(
      `Invalid ${flagName} value \`${truncate(raw)}\`. Expected container-port, host:container, or ip:host:container, with optional /tcp, /udp, or /sctp.`,
      token,
    );
  let body = raw.trim();
  if (!body) invalid();
  const slash = body.lastIndexOf("/");
  if (slash !== -1) {
    const protocol = body.slice(slash + 1).toLowerCase();
    if (protocol !== "tcp" && protocol !== "udp" && protocol !== "sctp") invalid();
    body = body.slice(0, slash);
  }

  let segments: string[];
  const bracket = body.lastIndexOf("]:");
  if (body.startsWith("[") && bracket !== -1) {
    const ip = body.slice(0, bracket + 1);
    if (!/^\[[0-9A-Fa-f:.]+\]$/.test(ip)) invalid();
    segments = [ip, ...body.slice(bracket + 2).split(":")];
  } else {
    segments = body.split(":");
  }
  if (segments.length > 3) invalid();

  const container = segments[segments.length - 1];
  if (!validPortRange(container)) invalid();
  if (segments.length === 2) {
    const host = segments[0];
    if (host !== "" && !validPortRange(host)) invalid();
  }
  if (segments.length === 3) {
    const ip = segments[0];
    const host = segments[1];
    if (!ip) invalid();
    if (host !== "" && !validPortRange(host)) invalid();
  }
  return raw;
}

function isBindSource(source: string): boolean {
  return (
    source.startsWith("/") ||
    source.startsWith("./") ||
    source.startsWith("../") ||
    source.startsWith("~/") ||
    /^[A-Za-z]:[\\/]/.test(source)
  );
}

function isAbsoluteTarget(target: string): boolean {
  return target.startsWith("/") || /^[A-Za-z]:[\\/]/.test(target);
}

function splitVolumeSpec(raw: string): { source?: string; target: string; mode?: string } {
  let searchFrom = 0;
  if (/^[A-Za-z]:[\\/]/.test(raw)) searchFrom = 2;
  const firstColon = raw.indexOf(":", searchFrom);
  if (firstColon === -1) return { target: raw };

  const source = raw.slice(0, firstColon);
  const rest = raw.slice(firstColon + 1);
  if (/^[A-Za-z]:[\\/]/.test(rest)) return { source, target: rest };
  const secondColon = rest.indexOf(":");
  if (secondColon === -1) return { source, target: rest };
  return { source, target: rest.slice(0, secondColon), mode: rest.slice(secondColon + 1) };
}

function applyVolumeModes(
  mount: VolumeMount,
  mode: string | undefined,
  service: ServiceConfig,
  token: Token,
): void {
  if (!mode) return;
  for (const rawOption of mode.split(",")) {
    const option = rawOption.trim();
    if (!option) continue;
    if (option === "ro") mount.readOnly = true;
    else if (option === "rw") mount.readOnly = false;
    else if (option === "z" || option === "Z") mount.selinux = option;
    else if (option === "cached" || option === "delegated" || option === "consistent") {
      mount.consistency = option;
    } else if (option === "nocopy") mount.nocopy = true;
    else {
      service.notes.push(
        `Line ${token.line}: volume option \`${truncate(option, 30)}\` is kept in short syntax but not mapped to long syntax.`,
      );
    }
  }
}

function parseVolume(
  raw: string,
  service: ServiceConfig,
  token: Token,
  flagName: string,
): VolumeMount {
  if (!raw) failAt(`Invalid ${flagName} value: the volume spec is empty.`, token);
  const parsed = splitVolumeSpec(raw);
  const target = parsed.target;
  if (!target || !isAbsoluteTarget(target)) {
    failAt(
      `Invalid ${flagName} value \`${truncate(raw)}\`. The container path must be absolute, for example ./data:/app/data.`,
      token,
    );
  }

  if (parsed.source === undefined) {
    return { type: "volume", target, readOnly: false, rawShort: raw };
  }
  if (!parsed.source) {
    failAt(`Invalid ${flagName} value \`${truncate(raw)}\`: the source path is empty.`, token);
  }

  if (isBindSource(parsed.source)) {
    const mount: VolumeMount = {
      type: "bind",
      source: parsed.source,
      target,
      readOnly: false,
      rawShort: raw,
    };
    applyVolumeModes(mount, parsed.mode, service, token);
    return mount;
  }

  if (!VOLUME_NAME_RE.test(parsed.source)) {
    failAt(
      `Invalid named volume \`${truncate(parsed.source, 40)}\`. Named volumes use letters, digits, dots, underscores, and hyphens; bind mounts start with /, ./, ../, or ~/.`,
      token,
    );
  }
  const mount: VolumeMount = {
    type: "volume",
    source: parsed.source,
    target,
    readOnly: false,
    rawShort: raw,
  };
  applyVolumeModes(mount, parsed.mode, service, token);
  return mount;
}

function splitMountFields(raw: string): string[] {
  const fields: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
      continue;
    }
    if (ch === "," && !inQuotes) {
      fields.push(current);
      current = "";
      continue;
    }
    current += ch;
  }
  fields.push(current);
  return fields;
}

function applyMount(service: ServiceConfig, raw: string, token: Token, flagName: string): void {
  const fields = new Map<string, string>();
  for (const part of splitMountFields(raw)) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) fields.set(trimmed.toLowerCase(), "");
    else fields.set(trimmed.slice(0, eq).trim().toLowerCase(), trimmed.slice(eq + 1).trim());
  }

  const type = (fields.get("type") ?? "volume").toLowerCase();
  const destination = fields.get("target") ?? fields.get("dst") ?? fields.get("destination");
  if (!destination || !isAbsoluteTarget(destination)) {
    failAt(
      `Invalid ${flagName} value \`${truncate(raw)}\`. Add target=/absolute/path, for example type=bind,source=./data,target=/app/data.`,
      token,
    );
  }

  const source = fields.get("source") ?? fields.get("src");
  const readonlyValue = fields.has("readonly")
    ? fields.get("readonly")
    : fields.has("ro")
      ? fields.get("ro")
      : undefined;
  const readOnly =
    readonlyValue !== undefined &&
    readonlyValue !== "false" &&
    readonlyValue !== "0" &&
    readonlyValue !== "no";

  const known = new Set([
    "type",
    "source",
    "src",
    "target",
    "dst",
    "destination",
    "readonly",
    "ro",
    "consistency",
    "bind-propagation",
    "volume-nocopy",
    "tmpfs-size",
    "tmpfs-mode",
  ]);
  for (const key of fields.keys()) {
    if (!known.has(key)) {
      service.notes.push(
        `Line ${token.line}: \`--mount\` option \`${truncate(key, 30)}\` was not mapped.`,
      );
    }
  }

  if (type === "tmpfs") {
    service.tmpfs.push(destination);
    if (fields.has("tmpfs-size") || fields.has("tmpfs-mode")) {
      service.notes.push(
        `Line ${token.line}: \`--mount\` tmpfs size or mode options were not mapped; add them to the tmpfs entry by hand.`,
      );
    }
    return;
  }

  if (type !== "bind" && type !== "volume") {
    failAt(
      `Unsupported ${flagName} type \`${truncate(type, 30)}\`. Use type=bind, type=volume, or type=tmpfs.`,
      token,
    );
  }

  if (type === "bind") {
    if (!source) {
      failAt(`Invalid ${flagName} value: type=bind needs source=/host/path.`, token);
    }
  } else if (source !== undefined && !VOLUME_NAME_RE.test(source)) {
    failAt(
      `Invalid named volume \`${truncate(source, 40)}\` in ${flagName}. Named volumes use letters, digits, dots, underscores, and hyphens.`,
      token,
    );
  }

  const shortSource = source ?? "";
  const rawShort =
    type === "bind"
      ? `${shortSource}:${destination}${readOnly ? ":ro" : ""}`
      : shortSource
        ? `${shortSource}:${destination}${readOnly ? ":ro" : ""}`
        : destination;

  const mount: VolumeMount = {
    type,
    source: source || undefined,
    target: destination,
    readOnly,
    rawShort,
  };
  const consistency = fields.get("consistency");
  if (consistency) mount.consistency = consistency;
  if (fields.has("volume-nocopy")) mount.nocopy = true;
  if (fields.has("bind-propagation")) {
    service.notes.push(
      `Line ${token.line}: \`--mount\` bind-propagation was not mapped; set it under \`bind.propagation\` if needed.`,
    );
  }
  service.volumes.push(mount);
}

function applyEnvironment(
  service: ServiceConfig,
  raw: string,
  token: Token,
  flagName: string,
): void {
  if (!raw) failAt(`Invalid ${flagName} value: expected KEY=value or KEY.`, token);
  const eq = raw.indexOf("=");
  if (eq === 0)
    failAt(`Invalid ${flagName} value \`${truncate(raw)}\`: the variable name is empty.`, token);
  if (eq === -1) service.environment.set(raw, null);
  else service.environment.set(raw.slice(0, eq), raw.slice(eq + 1));
}

function applyUlimit(service: ServiceConfig, raw: string, token: Token, flagName: string): void {
  const eq = raw.indexOf("=");
  if (eq <= 0) {
    failAt(
      `Invalid ${flagName} value \`${truncate(raw)}\`. Expected name=soft or name=soft:hard, for example nofile=1024:2048.`,
      token,
    );
  }
  const name = raw.slice(0, eq).trim();
  const numbers = raw.slice(eq + 1).split(":");
  if (!/^[a-z][a-z0-9_]*$/i.test(name) || numbers.length > 2) {
    failAt(
      `Invalid ${flagName} value \`${truncate(raw)}\`. Expected name=soft or name=soft:hard.`,
      token,
    );
  }
  const softRaw = numbers[0]?.trim() ?? "";
  const hardRaw = numbers[1]?.trim();
  if (!/^\d+$/.test(softRaw) || (hardRaw !== undefined && !/^\d+$/.test(hardRaw))) {
    failAt(
      `Invalid ${flagName} value \`${truncate(raw)}\`. Limits must be non-negative whole numbers.`,
      token,
    );
  }
  const soft = Number(softRaw);
  const hard = hardRaw !== undefined ? Number(hardRaw) : undefined;
  if (!Number.isSafeInteger(soft) || (hard !== undefined && !Number.isSafeInteger(hard))) {
    failAt(`Invalid ${flagName} value \`${truncate(raw)}\`. Limits are too large.`, token);
  }
  service.ulimits.set(name, hard !== undefined ? { soft, hard } : { soft });
}

function parseGpus(raw: string, token: Token, flagName: string): GpuConfig {
  const value = raw.trim();
  if (!value) failAt(`Invalid ${flagName} value: expected all, a count, or device=0,1.`, token);
  const gpu: GpuConfig = { driver: "nvidia" };
  if (value === "all") {
    gpu.count = "all";
    return gpu;
  }
  if (/^\d+$/.test(value)) {
    gpu.count = Number(value);
    return gpu;
  }
  if (value.startsWith("device=")) {
    const ids = value
      .slice("device=".length)
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean);
    if (ids.length === 0)
      failAt(`Invalid ${flagName} value \`${truncate(raw)}\`: no device IDs found.`, token);
    gpu.deviceIds = ids;
    return gpu;
  }

  let parsedAny = false;
  for (const part of value.split(",")) {
    const piece = part.trim();
    if (!piece) continue;
    if (/^\d+$/.test(piece)) {
      gpu.count = Number(piece);
      parsedAny = true;
      continue;
    }
    const eq = piece.indexOf("=");
    if (eq <= 0) {
      failAt(
        `Invalid ${flagName} value \`${truncate(raw)}\`. Use all, a count, device=0,1, or driver=nvidia,count=1.`,
        token,
      );
    }
    const key = piece.slice(0, eq).trim();
    const val = piece.slice(eq + 1).trim();
    if (key === "driver") {
      if (!val) failAt(`Invalid ${flagName} value: driver is empty.`, token);
      gpu.driver = val;
      parsedAny = true;
    } else if (key === "count") {
      if (val === "all") gpu.count = "all";
      else if (/^\d+$/.test(val)) gpu.count = Number(val);
      else
        failAt(
          `Invalid ${flagName} count \`${truncate(val, 30)}\`. Use all or a whole number.`,
          token,
        );
      parsedAny = true;
    } else if (key === "device" || key === "device_ids") {
      const ids = val
        .split(/[,+]/)
        .map((id) => id.trim())
        .filter(Boolean);
      if (ids.length === 0) failAt(`Invalid ${flagName} device list.`, token);
      gpu.deviceIds = ids;
      parsedAny = true;
    } else if (key === "capabilities") {
      // Compose output always requests the gpu capability, so this is accepted as-is.
      parsedAny = true;
    } else {
      failAt(`Unsupported ${flagName} option \`${truncate(key, 30)}\`.`, token);
    }
  }
  if (!parsedAny) failAt(`Invalid ${flagName} value \`${truncate(raw)}\`.`, token);
  if (gpu.count === undefined && gpu.deviceIds === undefined) gpu.count = "all";
  return gpu;
}

function applyValueFlag(
  service: ServiceConfig,
  canonical: string,
  rawValue: string,
  token: Token,
  flagName: string,
): void {
  const value = rawValue;
  switch (canonical) {
    case "--name":
      if (!CONTAINER_NAME_RE.test(value)) {
        failAt(
          `Invalid container name \`${truncate(value, 40)}\`. Use letters, digits, dots, underscores, and hyphens.`,
          token,
        );
      }
      service.containerName = value;
      service.name = sanitizeServiceName(value);
      return;
    case "--restart":
      if (!RESTART_RE.test(value)) {
        failAt(
          `Invalid ${flagName} value \`${truncate(value, 30)}\`. Use no, always, unless-stopped, or on-failure[:max-retries].`,
          token,
        );
      }
      service.restart = value;
      return;
    case "--publish":
      service.ports.push(validatePortValue(value, token, flagName));
      return;
    case "--expose": {
      const [portPart] = value.split("/");
      if (!validPortRange(portPart ?? "") || !/^\d+(?:-\d+)?(?:\/(?:tcp|udp|sctp))?$/.test(value)) {
        failAt(
          `Invalid ${flagName} value \`${truncate(value, 30)}\`. Expected a port or range such as 80 or 8000-8010.`,
          token,
        );
      }
      service.expose.push(value);
      return;
    }
    case "--env":
      applyEnvironment(service, value, token, flagName);
      return;
    case "--env-file":
      if (!value.trim()) failAt(`Invalid ${flagName} value: the path is empty.`, token);
      service.envFiles.push(value);
      service.notes.push(
        `Line ${token.line}: \`--env-file\` becomes \`env_file\`. Compose reads that file at \`up\` time and does not inline its values.`,
      );
      return;
    case "--volume":
      service.volumes.push(parseVolume(value, service, token, flagName));
      return;
    case "--mount":
      applyMount(service, value, token, flagName);
      return;
    case "--network":
      applyNetwork(service, value, token, flagName);
      return;
    case "--network-alias":
      if (!/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(value)) {
        failAt(
          `Invalid ${flagName} value \`${truncate(value, 40)}\`. Use letters, digits, dots, underscores, and hyphens.`,
          token,
        );
      }
      if (!service.networkAliases.includes(value)) service.networkAliases.push(value);
      return;
    case "--hostname":
      if (!value) failAt(`Invalid ${flagName} value: the hostname is empty.`, token);
      service.hostname = value;
      return;
    case "--domainname":
      if (!value) failAt(`Invalid ${flagName} value: the domain name is empty.`, token);
      service.domainname = value;
      return;
    case "--add-host":
      if (!/[=:]/.test(value)) {
        failAt(
          `Invalid ${flagName} value \`${truncate(value, 40)}\`. Expected host:ip or host=ip.`,
          token,
        );
      }
      service.extraHosts.push(value);
      return;
    case "--workdir":
      if (!value) failAt(`Invalid ${flagName} value: the working directory is empty.`, token);
      service.workdir = value;
      return;
    case "--user":
      if (!value) failAt(`Invalid ${flagName} value: the user is empty.`, token);
      service.user = value;
      return;
    case "--entrypoint":
      if (!value) failAt(`Invalid ${flagName} value: the entrypoint is empty.`, token);
      service.entrypoint = value;
      return;
    case "--cap-add":
      if (!value) failAt(`Invalid ${flagName} value.`, token);
      service.capAdd.push(value);
      return;
    case "--cap-drop":
      if (!value) failAt(`Invalid ${flagName} value.`, token);
      service.capDrop.push(value);
      return;
    case "--security-opt":
      if (!value) failAt(`Invalid ${flagName} value.`, token);
      service.securityOpt.push(value);
      return;
    case "--tmpfs":
      if (!value || !value.startsWith("/")) {
        failAt(
          `Invalid ${flagName} value \`${truncate(value, 40)}\`. Expected an absolute path such as /run.`,
          token,
        );
      }
      service.tmpfs.push(value);
      return;
    case "--shm-size":
      if (!SIZE_RE.test(value)) {
        failAt(
          `Invalid ${flagName} value \`${truncate(value, 30)}\`. Expected a size such as 64m or 1g.`,
          token,
        );
      }
      service.shmSize = value;
      return;
    case "--memory":
      if (!SIZE_RE.test(value)) {
        failAt(
          `Invalid ${flagName} value \`${truncate(value, 30)}\`. Expected a size such as 512m or 2g.`,
          token,
        );
      }
      service.memLimit = value;
      return;
    case "--memory-reservation":
      if (!SIZE_RE.test(value)) {
        failAt(
          `Invalid ${flagName} value \`${truncate(value, 30)}\`. Expected a size such as 256m.`,
          token,
        );
      }
      service.memReservation = value;
      return;
    case "--memory-swap":
      if (value !== "-1" && !SIZE_RE.test(value)) {
        failAt(
          `Invalid ${flagName} value \`${truncate(value, 30)}\`. Expected a size such as 1g or -1.`,
          token,
        );
      }
      service.memswapLimit = value;
      return;
    case "--cpus": {
      if (!/^\d+(?:\.\d+)?$/.test(value) || Number(value) <= 0) {
        failAt(
          `Invalid ${flagName} value \`${truncate(value, 30)}\`. Expected a positive number such as 1.5.`,
          token,
        );
      }
      service.cpus = Number(value);
      return;
    }
    case "--cpu-shares":
      service.cpuShares = parseInteger(value, token, flagName, 0);
      return;
    case "--cpuset-cpus":
      if (!value) failAt(`Invalid ${flagName} value.`, token);
      service.cpuset = value;
      return;
    case "--pids-limit":
      service.pidsLimit = parseInteger(value, token, flagName, -1);
      return;
    case "--ulimit":
      applyUlimit(service, value, token, flagName);
      return;
    case "--log-driver":
      if (!value) failAt(`Invalid ${flagName} value.`, token);
      service.logging.driver = value;
      return;
    case "--log-opt": {
      const eq = value.indexOf("=");
      if (eq <= 0) {
        failAt(
          `Invalid ${flagName} value \`${truncate(value, 40)}\`. Expected key=value, for example max-size=10m.`,
          token,
        );
      }
      service.logging.options.set(value.slice(0, eq), value.slice(eq + 1));
      return;
    }
    case "--label":
      if (!value) failAt(`Invalid ${flagName} value.`, token);
      service.labels.push(value);
      return;
    case "--device":
      if (!value) failAt(`Invalid ${flagName} value.`, token);
      service.devices.push(value);
      return;
    case "--device-cgroup-rule":
      if (!value) failAt(`Invalid ${flagName} value.`, token);
      service.deviceCgroupRules.push(value);
      return;
    case "--gpus":
      service.gpus = parseGpus(value, token, flagName);
      return;
    case "--platform":
      if (!value) failAt(`Invalid ${flagName} value.`, token);
      service.platform = value;
      return;
    case "--pull":
      if (value === "newer") {
        service.notes.push(
          `Line ${token.line}: \`--pull newer\` has no Compose \`pull_policy\` equivalent and was skipped.`,
        );
        return;
      }
      if (value !== "always" && value !== "missing" && value !== "never") {
        failAt(
          `Invalid ${flagName} value \`${truncate(value, 30)}\`. Use always, missing, or never.`,
          token,
        );
      }
      service.pullPolicy = value;
      return;
    case "--stop-signal":
      if (!value) failAt(`Invalid ${flagName} value.`, token);
      service.stopSignal = value;
      return;
    case "--stop-timeout": {
      const seconds = parseInteger(value, token, flagName, 0);
      service.stopGracePeriod = `${seconds}s`;
      return;
    }
    case "--pid":
      if (!value) failAt(`Invalid ${flagName} value.`, token);
      service.pid = value;
      return;
    case "--ipc":
      if (!value) failAt(`Invalid ${flagName} value.`, token);
      service.ipc = value;
      return;
    case "--uts":
      if (!value) failAt(`Invalid ${flagName} value.`, token);
      service.uts = value;
      return;
    case "--userns":
      if (!value) failAt(`Invalid ${flagName} value.`, token);
      service.usernsMode = value;
      return;
    case "--cgroup-parent":
      if (!value) failAt(`Invalid ${flagName} value.`, token);
      service.cgroupParent = value;
      return;
    case "--mac-address":
      if (!/^[0-9A-Fa-f]{2}(?::[0-9A-Fa-f]{2}){5}$/.test(value)) {
        failAt(
          `Invalid ${flagName} value \`${truncate(value, 30)}\`. Expected a MAC address such as 02:42:ac:11:00:02.`,
          token,
        );
      }
      service.hardwareAddress = value;
      return;
    case "--dns":
      if (!value) failAt(`Invalid ${flagName} value.`, token);
      service.dns.push(value);
      return;
    case "--dns-search":
      if (!value) failAt(`Invalid ${flagName} value.`, token);
      service.dnsSearch.push(value);
      return;
    case "--dns-opt":
      if (!value) failAt(`Invalid ${flagName} value.`, token);
      service.dnsOpt.push(value);
      return;
    case "--health-cmd":
      if (!value) failAt(`Invalid ${flagName} value.`, token);
      service.healthcheck.test = value;
      service.healthcheck.disable = false;
      return;
    case "--health-interval":
    case "--health-timeout":
    case "--health-start-period":
    case "--health-start-interval": {
      if (!DURATION_RE.test(value)) {
        failAt(
          `Invalid ${flagName} value \`${truncate(value, 30)}\`. Expected a duration such as 30s, 1m30s, or 500ms.`,
          token,
        );
      }
      if (canonical === "--health-interval") service.healthcheck.interval = value;
      else if (canonical === "--health-timeout") service.healthcheck.timeout = value;
      else if (canonical === "--health-start-period") service.healthcheck.startPeriod = value;
      else service.healthcheck.startInterval = value;
      return;
    }
    case "--health-retries":
      service.healthcheck.retries = parseInteger(value, token, flagName, 0);
      return;
    case "--group-add":
      if (!value) failAt(`Invalid ${flagName} value.`, token);
      service.groupAdd.push(value);
      return;
    case "--sysctl":
      if (!value.includes("=")) {
        failAt(`Invalid ${flagName} value \`${truncate(value, 40)}\`. Expected key=value.`, token);
      }
      service.sysctls.push(value);
      return;
    case "--oom-score-adj":
      service.oomScoreAdj = parseInteger(value, token, flagName, -1000);
      return;
    case "--blkio-weight":
      service.blkioWeight = parseInteger(value, token, flagName, 10);
      return;
    case "--runtime":
      if (!value) failAt(`Invalid ${flagName} value.`, token);
      service.runtime = value;
      return;
    case "--ip":
    case "--ip6":
      service.notes.push(
        `Line ${token.line}: \`${flagName} ${truncate(value, 40)}\` was not mapped. Assign static addresses in the network definition after creating the network with a matching subnet.`,
      );
      return;
    case "--attach":
      service.notes.push(`Line ${token.line}: \`${flagName}\` has no Compose key and was skipped.`);
      return;
    case "--volumes-from":
      service.notes.push(
        `Line ${token.line}: \`${flagName} ${truncate(value, 40)}\` was not mapped. Add the shared volumes to each service instead.`,
      );
      return;
    case "--volume-driver":
      service.notes.push(
        `Line ${token.line}: \`${flagName} ${truncate(value, 40)}\` was not mapped. Set \`driver:\` on the top-level volume instead.`,
      );
      return;
    case "--link":
      service.notes.push(
        `Line ${token.line}: legacy \`${flagName} ${truncate(value, 40)}\` was not mapped. Services on the same Compose network resolve each other by service name.`,
      );
      return;
    case "--link-local-ip":
      service.notes.push(`Line ${token.line}: \`${flagName}\` was not mapped.`);
      return;
    case "--cidfile":
    case "--detach-keys":
    case "--storage-opt":
    case "--isolation":
      service.notes.push(
        `Line ${token.line}: \`${flagName}\` has no Compose equivalent and was skipped.`,
      );
      return;
    default:
      service.notes.push(
        `Line ${token.line}: flag \`${flagName}\` is not supported and was skipped.`,
      );
  }
}

function applyNetwork(service: ServiceConfig, raw: string, token: Token, flagName: string): void {
  const value = raw.trim();
  if (!value) failAt(`Invalid ${flagName} value: the network name is empty.`, token);
  if (value === "default") return;

  if (
    value === "host" ||
    value === "none" ||
    value === "bridge" ||
    value.startsWith("container:")
  ) {
    if (value.startsWith("container:") && !value.slice("container:".length)) {
      failAt(
        `Invalid ${flagName} value \`${truncate(value, 40)}\`: the container name is empty.`,
        token,
      );
    }
    if (service.networks.length > 0) {
      failAt(
        `\`${flagName} ${truncate(value, 30)}\` cannot be combined with user-defined networks.`,
        token,
      );
    }
    service.networkMode = value;
    return;
  }

  if (service.networkMode) {
    failAt(
      `\`${flagName} ${truncate(value, 30)}\` cannot be combined with network mode \`${service.networkMode}\`.`,
      token,
    );
  }
  if (!NETWORK_NAME_RE.test(value)) {
    failAt(
      `Invalid network name \`${truncate(value, 40)}\`. Use letters, digits, dots, underscores, and hyphens.`,
      token,
    );
  }
  if (service.networks.includes(value)) return;
  service.networks.push(value);
  service.notes.push(
    `Line ${token.line}: network \`${value}\` becomes \`external: true\` because \`docker run\` never creates networks. Create it with \`docker network create ${value}\`, or remove \`external: true\` to let Compose create it.`,
  );
}

function applyBoolFlag(
  service: ServiceConfig,
  canonical: string,
  enabled: boolean,
  token: Token,
): void {
  switch (canonical) {
    case "--detach":
    case "--sig-proxy":
    case "--disable-content-trust":
    case "--quiet":
      return;
    case "--interactive":
      service.stdinOpen = enabled ? true : undefined;
      return;
    case "--tty":
      service.tty = enabled ? true : undefined;
      return;
    case "--privileged":
      service.privileged = enabled ? true : undefined;
      return;
    case "--read-only":
      service.readOnly = enabled ? true : undefined;
      return;
    case "--init":
      service.init = enabled ? true : undefined;
      return;
    case "--no-healthcheck":
      service.healthcheck.disable = enabled;
      return;
    case "--rm":
      if (enabled) {
        service.notes.push(
          `Line ${token.line}: \`--rm\` has no Compose key; Compose containers persist after exit. Use \`docker compose run --rm <service>\` for one-off commands.`,
        );
      }
      return;
    case "--publish-all":
      if (enabled) {
        service.notes.push(
          `Line ${token.line}: \`-P\`/\`--publish-all\` was not mapped. List the ports under \`ports:\` instead.`,
        );
      }
      return;
    case "--oom-kill-disable":
      if (enabled) {
        service.notes.push(
          `Line ${token.line}: \`--oom-kill-disable\` has no Compose key and was skipped.`,
        );
      }
      return;
    default:
      service.notes.push(
        `Line ${token.line}: flag \`${canonical}\` is not supported and was skipped.`,
      );
  }
}

function sanitizeServiceName(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^[^a-z0-9]+/, "")
    .replace(/[-._]+$/, "");
  return cleaned || "app";
}

function deriveServiceName(image: string): string {
  let base = image.split("@")[0] ?? image;
  const lastSlash = base.lastIndexOf("/");
  const colon = base.lastIndexOf(":");
  if (colon > lastSlash) base = base.slice(0, colon);
  const segment = base.split("/").filter(Boolean).pop() ?? "app";
  return sanitizeServiceName(segment);
}

function parseRunCommand(text: string, baseLine: number): ServiceConfig {
  const tokens = tokenize(text, baseLine);
  let i = 0;
  if (tokens[i]?.value === "$") i += 1;
  if (tokens[i]?.value.toLowerCase() === "sudo") i += 1;
  const first = tokens[i];
  if (!first || !/^(?:docker|docker\.exe|podman)$/i.test(first.value)) {
    failAt("Expected the command to start with `docker run`.", first, baseLine);
  }
  i += 1;
  if (tokens[i]?.value.toLowerCase() === "container") i += 1;
  const runToken = tokens[i];
  if (!runToken || runToken.value.toLowerCase() !== "run") {
    failAt("Expected `docker run`.", runToken, baseLine);
  }
  i += 1;

  const service = createService();
  let imageToken: Token | null = null;

  while (i < tokens.length) {
    const token = tokens[i];

    if (token.value === "--") {
      i += 1;
      if (i < tokens.length) {
        imageToken = tokens[i];
        service.command = tokens.slice(i + 1).map((item) => item.value);
      }
      break;
    }

    if (!token.value.startsWith("-") || token.value === "-") {
      imageToken = token;
      service.command = tokens.slice(i + 1).map((item) => item.value);
      break;
    }

    if (token.value.startsWith("--")) {
      const eq = token.value.indexOf("=");
      const rawName = eq === -1 ? token.value : token.value.slice(0, eq);
      const inline = eq === -1 ? undefined : token.value.slice(eq + 1);
      const canonical = FLAG_ALIASES[rawName];
      i += 1;
      if (!canonical) {
        service.notes.push(
          `Line ${token.line}: flag \`${truncate(rawName, 40)}\` is not supported and was skipped.`,
        );
        continue;
      }
      if (VALUE_FLAGS.has(canonical)) {
        let value: string;
        if (inline !== undefined) {
          value = inline;
        } else {
          const next = tokens[i];
          if (!next) failAt(`Missing value for \`${rawName}\`.`, token);
          value = next.value;
          i += 1;
        }
        applyValueFlag(service, canonical, value, token, rawName);
      } else {
        let enabled = true;
        if (inline !== undefined) {
          const lowered = inline.toLowerCase();
          if (lowered === "true" || lowered === "1") enabled = true;
          else if (lowered === "false" || lowered === "0") enabled = false;
          else {
            failAt(
              `Invalid boolean value \`${truncate(inline, 20)}\` for \`${rawName}\`. Use true or false.`,
              token,
            );
          }
        }
        applyBoolFlag(service, canonical, enabled, token);
      }
      continue;
    }

    const chars = token.value.slice(1);
    i += 1;
    for (let ci = 0; ci < chars.length; ci += 1) {
      const shortName = `-${chars[ci]}`;
      const canonical = FLAG_ALIASES[shortName];
      if (!canonical) {
        service.notes.push(
          `Line ${token.line}: flag \`${shortName}\` is not supported and was skipped.`,
        );
        continue;
      }
      if (VALUE_FLAGS.has(canonical)) {
        let rawValue = chars.slice(ci + 1);
        if (rawValue.startsWith("=")) rawValue = rawValue.slice(1);
        let value: string;
        if (rawValue.length > 0) {
          value = rawValue;
        } else {
          const next = tokens[i];
          if (!next) failAt(`Missing value for \`${shortName}\`.`, token);
          value = next.value;
          i += 1;
        }
        applyValueFlag(service, canonical, value, token, shortName);
        break;
      }
      applyBoolFlag(service, canonical, true, token);
    }
  }

  if (!imageToken) {
    failAt(
      "No image specified. Add an image after the flags, for example: docker run --name app nginx:1.27-alpine",
      undefined,
      baseLine,
    );
  }

  const image = imageToken.value.trim();
  if (!image) failAt("Image name is empty.", imageToken);
  if (image.includes("$")) {
    failAt(
      `Image \`${truncate(image, 40)}\` looks like a shell variable. Replace it with the real image name before converting.`,
      imageToken,
    );
  }
  if (!IMAGE_RE.test(image)) failAt(`Invalid image name \`${truncate(image, 60)}\`.`, imageToken);
  service.image = image;
  if (!service.containerName) service.name = deriveServiceName(image);

  if (service.networkAliases.length > 0 && service.networks.length === 0) {
    service.notes.push(
      "Network aliases need a user-defined network. Add `--network <name>` or set aliases under `networks:` by hand.",
    );
  }
  if (service.healthcheck.disable && service.healthcheck.test) {
    service.healthcheck.test = undefined;
  }
  if (!service.healthcheck.disable && !service.healthcheck.test) {
    const hc = service.healthcheck;
    if (
      hc.interval ||
      hc.timeout ||
      hc.retries !== undefined ||
      hc.startPeriod ||
      hc.startInterval
    ) {
      service.notes.push(
        "Health timing flags were emitted without `--health-cmd`; Compose inherits `test` from the image healthcheck. Add a `test` if the image has no HEALTHCHECK.",
      );
    }
  }
  if (containsDollar(service)) {
    service.notes.push(
      "Dollar signs are kept as Compose variable interpolation. Compose resolves them from the shell or `.env` at `up` time; write `$$` for a literal `$`.",
    );
  }

  return service;
}

function containsDollar(service: ServiceConfig): boolean {
  for (const [key, value] of service.environment) {
    if (key.includes("$") || (value?.includes("$") ?? false)) return true;
  }
  if (service.labels.some((item) => item.includes("$"))) return true;
  if (service.command.some((item) => item.includes("$"))) return true;
  if (service.entrypoint?.includes("$")) return true;
  if (service.envFiles.some((item) => item.includes("$"))) return true;
  if (service.healthcheck.test?.includes("$")) return true;
  if (service.volumes.some((v) => (v.source?.includes("$") ?? false) || v.target.includes("$"))) {
    return true;
  }
  return false;
}

function quote(value: string): string {
  return JSON.stringify(value);
}

function yamlKey(key: string): string {
  if (/^[A-Za-z_][A-Za-z0-9_.-]*$/.test(key) && !/^(?:true|false|null|yes|no|on|off)$/i.test(key)) {
    return key;
  }
  return JSON.stringify(key);
}

function emitList(lines: string[], indent: string, key: string, values: string[]): void {
  if (values.length === 0) return;
  lines.push(`${indent}${key}:`);
  for (const value of values) lines.push(`${indent}  - ${quote(value)}`);
}

function emitService(lines: string[], service: ServiceConfig, options: ComposeOptions): void {
  const ind = "    ";
  lines.push(`  ${yamlKey(service.name)}:`);
  lines.push(`${ind}image: ${quote(service.image)}`);
  if (service.containerName) lines.push(`${ind}container_name: ${quote(service.containerName)}`);
  if (service.restart) lines.push(`${ind}restart: ${quote(service.restart)}`);

  emitList(lines, ind, "ports", service.ports);
  emitList(lines, ind, "expose", service.expose);

  if (service.environment.size > 0) {
    lines.push(`${ind}environment:`);
    for (const [key, value] of service.environment) {
      lines.push(`${ind}  - ${quote(value === null ? key : `${key}=${value}`)}`);
    }
  }
  emitList(lines, ind, "env_file", service.envFiles);

  if (service.volumes.length > 0) {
    lines.push(`${ind}volumes:`);
    for (const mount of service.volumes) {
      if (!options.longVolumes) {
        lines.push(`${ind}  - ${quote(mount.rawShort)}`);
        continue;
      }
      lines.push(`${ind}  - type: ${quote(mount.type)}`);
      if (mount.source !== undefined) lines.push(`${ind}    source: ${quote(mount.source)}`);
      lines.push(`${ind}    target: ${quote(mount.target)}`);
      if (mount.readOnly) lines.push(`${ind}    read_only: true`);
      if (mount.consistency) lines.push(`${ind}    consistency: ${quote(mount.consistency)}`);
      if (mount.type === "bind" && mount.selinux) {
        lines.push(`${ind}    bind:`);
        lines.push(`${ind}      selinux: ${quote(mount.selinux)}`);
      }
      if (mount.type === "volume" && mount.nocopy) {
        lines.push(`${ind}    volume:`);
        lines.push(`${ind}      nocopy: true`);
      }
    }
  }
  emitList(lines, ind, "tmpfs", service.tmpfs);

  if (service.workdir) lines.push(`${ind}working_dir: ${quote(service.workdir)}`);
  if (service.user) lines.push(`${ind}user: ${quote(service.user)}`);
  if (service.entrypoint) {
    lines.push(`${ind}entrypoint:`);
    lines.push(`${ind}  - ${quote(service.entrypoint)}`);
  }
  if (service.command.length > 0) {
    lines.push(`${ind}command:`);
    for (const arg of service.command) lines.push(`${ind}  - ${quote(arg)}`);
  }

  if (service.networkMode) {
    lines.push(`${ind}network_mode: ${quote(service.networkMode)}`);
  } else if (service.networks.length > 0) {
    if (service.networkAliases.length > 0) {
      lines.push(`${ind}networks:`);
      for (const network of service.networks) {
        lines.push(`${ind}  ${yamlKey(network)}:`);
        lines.push(`${ind}    aliases:`);
        for (const alias of service.networkAliases) {
          lines.push(`${ind}      - ${quote(alias)}`);
        }
      }
    } else {
      emitList(lines, ind, "networks", service.networks);
    }
  }

  emitList(lines, ind, "extra_hosts", service.extraHosts);
  emitList(lines, ind, "dns", service.dns);
  emitList(lines, ind, "dns_search", service.dnsSearch);
  emitList(lines, ind, "dns_opt", service.dnsOpt);
  if (service.hostname) lines.push(`${ind}hostname: ${quote(service.hostname)}`);
  if (service.domainname) lines.push(`${ind}domainname: ${quote(service.domainname)}`);
  emitList(lines, ind, "labels", service.labels);

  const hc = service.healthcheck;
  if (hc.disable) {
    lines.push(`${ind}healthcheck:`);
    lines.push(`${ind}  disable: true`);
  } else if (
    hc.test ||
    hc.interval ||
    hc.timeout ||
    hc.retries !== undefined ||
    hc.startPeriod ||
    hc.startInterval
  ) {
    lines.push(`${ind}healthcheck:`);
    if (hc.test) {
      lines.push(`${ind}  test:`);
      lines.push(`${ind}    - "CMD-SHELL"`);
      lines.push(`${ind}    - ${quote(hc.test)}`);
    }
    if (hc.interval) lines.push(`${ind}  interval: ${quote(hc.interval)}`);
    if (hc.timeout) lines.push(`${ind}  timeout: ${quote(hc.timeout)}`);
    if (hc.retries !== undefined) lines.push(`${ind}  retries: ${hc.retries}`);
    if (hc.startPeriod) lines.push(`${ind}  start_period: ${quote(hc.startPeriod)}`);
    if (hc.startInterval) lines.push(`${ind}  start_interval: ${quote(hc.startInterval)}`);
  }

  if (service.logging.driver || service.logging.options.size > 0) {
    lines.push(`${ind}logging:`);
    if (service.logging.driver) lines.push(`${ind}  driver: ${quote(service.logging.driver)}`);
    if (service.logging.options.size > 0) {
      lines.push(`${ind}  options:`);
      for (const [key, value] of service.logging.options) {
        lines.push(`${ind}    ${yamlKey(key)}: ${quote(value)}`);
      }
    }
  }

  if (service.gpus) {
    const g = service.gpus;
    lines.push(`${ind}deploy:`);
    lines.push(`${ind}  resources:`);
    lines.push(`${ind}    reservations:`);
    lines.push(`${ind}      devices:`);
    lines.push(`${ind}        - driver: ${quote(g.driver)}`);
    if (g.count !== undefined) {
      lines.push(`${ind}          count: ${g.count === "all" ? quote("all") : g.count}`);
    }
    if (g.deviceIds && g.deviceIds.length > 0) {
      lines.push(`${ind}          device_ids:`);
      for (const id of g.deviceIds) lines.push(`${ind}            - ${quote(id)}`);
    }
    lines.push(`${ind}          capabilities:`);
    lines.push(`${ind}            - "gpu"`);
  }

  emitList(lines, ind, "cap_add", service.capAdd);
  emitList(lines, ind, "cap_drop", service.capDrop);
  emitList(lines, ind, "security_opt", service.securityOpt);
  if (service.privileged) lines.push(`${ind}privileged: true`);
  if (service.readOnly) lines.push(`${ind}read_only: true`);
  if (service.init) lines.push(`${ind}init: true`);

  if (service.memLimit) lines.push(`${ind}mem_limit: ${quote(service.memLimit)}`);
  if (service.memReservation) lines.push(`${ind}mem_reservation: ${quote(service.memReservation)}`);
  if (service.memswapLimit) lines.push(`${ind}memswap_limit: ${quote(service.memswapLimit)}`);
  if (service.cpus !== undefined) lines.push(`${ind}cpus: ${service.cpus}`);
  if (service.cpuShares !== undefined) lines.push(`${ind}cpu_shares: ${service.cpuShares}`);
  if (service.cpuset) lines.push(`${ind}cpuset: ${quote(service.cpuset)}`);
  if (service.pidsLimit !== undefined) lines.push(`${ind}pids_limit: ${service.pidsLimit}`);
  if (service.shmSize) lines.push(`${ind}shm_size: ${quote(service.shmSize)}`);
  if (service.blkioWeight !== undefined) lines.push(`${ind}blkio_weight: ${service.blkioWeight}`);
  if (service.oomScoreAdj !== undefined) lines.push(`${ind}oom_score_adj: ${service.oomScoreAdj}`);

  if (service.ulimits.size > 0) {
    lines.push(`${ind}ulimits:`);
    for (const [name, limit] of service.ulimits) {
      if (limit.hard === undefined) {
        lines.push(`${ind}  ${yamlKey(name)}: ${limit.soft}`);
      } else {
        lines.push(`${ind}  ${yamlKey(name)}:`);
        lines.push(`${ind}    soft: ${limit.soft}`);
        lines.push(`${ind}    hard: ${limit.hard}`);
      }
    }
  }

  emitList(lines, ind, "devices", service.devices);
  emitList(lines, ind, "device_cgroup_rules", service.deviceCgroupRules);
  emitList(lines, ind, "group_add", service.groupAdd);
  emitList(lines, ind, "sysctls", service.sysctls);

  if (service.platform) lines.push(`${ind}platform: ${quote(service.platform)}`);
  if (service.runtime) lines.push(`${ind}runtime: ${quote(service.runtime)}`);
  if (service.pullPolicy) lines.push(`${ind}pull_policy: ${quote(service.pullPolicy)}`);
  if (service.stopSignal) lines.push(`${ind}stop_signal: ${quote(service.stopSignal)}`);
  if (service.stopGracePeriod)
    lines.push(`${ind}stop_grace_period: ${quote(service.stopGracePeriod)}`);
  if (service.ipc) lines.push(`${ind}ipc: ${quote(service.ipc)}`);
  if (service.pid) lines.push(`${ind}pid: ${quote(service.pid)}`);
  if (service.uts) lines.push(`${ind}uts: ${quote(service.uts)}`);
  if (service.usernsMode) lines.push(`${ind}userns_mode: ${quote(service.usernsMode)}`);
  if (service.cgroupParent) lines.push(`${ind}cgroup_parent: ${quote(service.cgroupParent)}`);
  if (service.hardwareAddress) {
    lines.push(`${ind}mac_address: ${quote(service.hardwareAddress)}`);
  }
  if (service.tty) lines.push(`${ind}tty: true`);
  if (service.stdinOpen) lines.push(`${ind}stdin_open: true`);
}

export function convertDockerRunToCompose(
  input: string,
  options: ComposeOptions = DEFAULT_OPTIONS,
): ComposeResult {
  if (!input.trim()) {
    return {
      ok: false,
      error: "Input is empty. Paste a docker run command or click Load Example.",
    };
  }
  if (input.length > MAX_INPUT_CHARS) {
    return {
      ok: false,
      error: `Input is ${input.length.toLocaleString("en-US")} characters, over the ${MAX_INPUT_CHARS.toLocaleString("en-US")}-character limit. Convert one batch at a time.`,
    };
  }

  const normalized = input.replace(/\r\n?/g, "\n");
  const { groups, skipped } = splitCommands(normalized);
  if (groups.length === 0) {
    return {
      ok: false,
      error:
        "No `docker run` command found. Start each command with `docker run`, for example: docker run -d --name app -p 8080:80 nginx:1.27-alpine",
      line: 1,
      column: 1,
    };
  }

  const services: ServiceConfig[] = [];
  for (const group of groups) {
    try {
      services.push(parseRunCommand(group.text, group.line));
    } catch (error) {
      if (error instanceof ComposeParseError) {
        return {
          ok: false,
          error: error.message,
          line: error.line,
          column: error.column,
        };
      }
      return {
        ok: false,
        error: error instanceof Error ? error.message : "Could not parse the docker run command.",
      };
    }
  }

  const seenContainerNames = new Set<string>();
  for (const service of services) {
    if (service.containerName) {
      if (seenContainerNames.has(service.containerName)) {
        return {
          ok: false,
          error: `Duplicate container name \`${service.containerName}\`. Docker requires each container name to be unique.`,
        };
      }
      seenContainerNames.add(service.containerName);
    }
  }

  const takenNames = new Set<string>();
  for (const service of services) {
    let name = service.name;
    if (takenNames.has(name)) {
      let suffix = 2;
      while (takenNames.has(`${name}-${suffix}`)) suffix += 1;
      name = `${name}-${suffix}`;
    }
    service.name = name;
    takenNames.add(name);
  }

  const namedVolumes = new Set<string>();
  const externalNetworks = new Set<string>();
  let hasRelativeBind = false;

  for (const service of services) {
    for (const mount of service.volumes) {
      if (mount.type === "volume" && mount.source) namedVolumes.add(mount.source);
      if (
        mount.type === "bind" &&
        mount.source &&
        (mount.source.startsWith("./") || mount.source.startsWith("../"))
      ) {
        hasRelativeBind = true;
      }
    }
    for (const network of service.networks) externalNetworks.add(network);
  }

  const lines: string[] = [];
  if (options.includeVersion) {
    lines.push(
      "# Top-level version is obsolete in Compose v2 (Compose Spec). Kept only for legacy Compose v1.",
    );
    lines.push('version: "3.8"');
    lines.push("");
  }
  lines.push("services:");
  for (const service of services) emitService(lines, service, options);

  if (namedVolumes.size > 0) {
    lines.push("");
    lines.push("volumes:");
    for (const volume of namedVolumes) lines.push(`  ${yamlKey(volume)}: {}`);
  }
  if (externalNetworks.size > 0) {
    lines.push("");
    lines.push("networks:");
    for (const network of externalNetworks) {
      lines.push(`  ${yamlKey(network)}:`);
      lines.push("    external: true");
    }
  }

  const multi = services.length > 1;
  const collectedNotes: string[] = [...skipped];
  if (hasRelativeBind) {
    collectedNotes.push(
      "Relative bind paths resolve from the folder that contains the compose file when you run `docker compose up`.",
    );
  }
  for (const service of services) {
    for (const note of service.notes) {
      collectedNotes.push(multi ? `[${service.name}] ${note}` : note);
    }
  }
  const notes = [...new Set(collectedNotes)];

  const data = `${lines.join("\n")}\n`;
  return {
    ok: true,
    data,
    notes,
    stats: {
      services: services.length,
      namedVolumes: namedVolumes.size,
      externalNetworks: externalNetworks.size,
      notes: notes.length,
      lines: lines.length,
    },
  };
}
