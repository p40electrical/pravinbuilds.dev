export const GO_VERSIONS = ["go1.26.12", "go1.27.5"] as const;
export type GoVersion = (typeof GO_VERSIONS)[number];

export const TLS_KEX_SETTINGS = ["all", "no256ecc", "pq"] as const;
export type TlsKex = (typeof TLS_KEX_SETTINGS)[number];

export const TLS_AUTH_SETTINGS = ["all", "no256ecc", "pq"] as const;
export type TlsAuth = (typeof TLS_AUTH_SETTINGS)[number];

export const TLS_DEMOTE_SETTINGS = ["1", "0"] as const;
export type TlsDemote = (typeof TLS_DEMOTE_SETTINGS)[number];

export const FIPS_MODULES = ["off", "latest", "v1.26.0", "v1.0.0", "certified"] as const;
export type FipsModule = (typeof FIPS_MODULES)[number];

export const SSH_KEX_MODES = ["default", "require_pq", "explicit_fallback"] as const;
export type SshKexMode = (typeof SSH_KEX_MODES)[number];

export const SSH_HOST_KEY_MODES = ["default", "prefer_mldsa"] as const;
export type SshHostKeyMode = (typeof SSH_HOST_KEY_MODES)[number];

export const PRESET_IDS = ["default", "compat", "strict_pq", "fips"] as const;
export type PresetId = (typeof PRESET_IDS)[number];

export const MAX_BASELINE_MS = 60_000;
export const MAX_HANDSHAKES_PER_DAY = 1_000_000_000_000;
export const GO_MOD_VERSION_MAX_LENGTH = 20;
export const BASELINE_MIN_MS = 0.001;

export interface BuilderConfig {
  preset: PresetId;
  goVersion: GoVersion;
  tlsKex: TlsKex;
  tlsAuth: TlsAuth;
  tlsDemote256: TlsDemote;
  fips: FipsModule;
  sshKex: SshKexMode;
  sshHostKey: SshHostKeyMode;
  goModVersion: string;
  baselineMs: string;
  handshakesPerDay: string;
  pqPct: string;
  tls13Pct: string;
  tls12Pct: string;
}

export type IssueSeverity = "error" | "warning" | "info";

export interface Issue {
  severity: IssueSeverity;
  code: string;
  field?: string;
  message: string;
}

interface PresetDefinition {
  id: PresetId;
  label: string;
  summary: string;
  config: Omit<BuilderConfig, "preset">;
}

const ESTIMATOR_DEFAULTS = {
  baselineMs: "0.5",
  handshakesPerDay: "1000000",
  pqPct: "40",
  tls13Pct: "40",
  tls12Pct: "20",
} as const;

export const PRESETS: PresetDefinition[] = [
  {
    id: "default",
    label: "Default",
    summary: "Go 1.27.5 with the new TLS defaults and package SSH ordering.",
    config: {
      goVersion: "go1.27.5",
      tlsKex: "all",
      tlsAuth: "all",
      tlsDemote256: "1",
      fips: "off",
      sshKex: "default",
      sshHostKey: "default",
      goModVersion: "1.27",
      ...ESTIMATOR_DEFAULTS,
    },
  },
  {
    id: "compat",
    label: "Compatibility",
    summary: "tlskex=no256ecc with tlsdemote256ecc=0 to avoid the proactive key-share cost.",
    config: {
      goVersion: "go1.27.5",
      tlsKex: "no256ecc",
      tlsAuth: "all",
      tlsDemote256: "0",
      fips: "off",
      sshKex: "default",
      sshHostKey: "default",
      goModVersion: "1.27",
      ...ESTIMATOR_DEFAULTS,
    },
  },
  {
    id: "strict_pq",
    label: "Strict PQ",
    summary: "Require PQ TLS key exchange and SSH ML-KEM; reject P-256 and Ed25519 auth keys.",
    config: {
      goVersion: "go1.27.5",
      tlsKex: "pq",
      tlsAuth: "no256ecc",
      tlsDemote256: "1",
      fips: "off",
      sshKex: "require_pq",
      sshHostKey: "prefer_mldsa",
      goModVersion: "1.27",
      ...ESTIMATOR_DEFAULTS,
    },
  },
  {
    id: "fips",
    label: "FIPS 140-3",
    summary: "GOFIPS140=v1.26.0 validated module with ML-DSA, plus stricter TLS key policies.",
    config: {
      goVersion: "go1.27.5",
      tlsKex: "no256ecc",
      tlsAuth: "no256ecc",
      tlsDemote256: "1",
      fips: "v1.26.0",
      sshKex: "default",
      sshHostKey: "default",
      goModVersion: "1.27",
      ...ESTIMATOR_DEFAULTS,
    },
  },
];

export const SAMPLE_CONFIG: BuilderConfig = {
  preset: "compat",
  goVersion: "go1.27.5",
  tlsKex: "no256ecc",
  tlsAuth: "no256ecc",
  tlsDemote256: "0",
  fips: "v1.26.0",
  sshKex: "require_pq",
  sshHostKey: "prefer_mldsa",
  goModVersion: "1.27",
  ...ESTIMATOR_DEFAULTS,
};

export const PUBLISHED_HANDSHAKE_DELTAS = {
  pq: { lowPct: 26, highPct: 33, label: "PQ-capable TLS 1.3" },
  tls13: { lowPct: 110, highPct: 147, label: "Other TLS 1.3" },
  tls12: { lowPct: 129, highPct: 175, label: "TLS 1.2" },
} as const;

export function applyPreset(id: PresetId): BuilderConfig {
  const preset = PRESETS.find((entry) => entry.id === id) ?? PRESETS[0];
  return { preset: preset.id, ...preset.config };
}

export function presetHasCustomEdits(config: BuilderConfig): boolean {
  const base = applyPreset(config.preset);
  return (Object.keys(base) as Array<keyof BuilderConfig>).some(
    (key) => key !== "preset" && base[key] !== config[key],
  );
}

export function describePreset(config: BuilderConfig): string {
  if (presetHasCustomEdits(config)) return "Custom";
  return PRESETS.find((entry) => entry.id === config.preset)?.label ?? "Custom";
}

export type CpuPolicy = "default" | "compat" | "pq_only";
export type ServerClassId = "pq" | "tls13" | "tls12";

export interface ServerClassEstimate {
  id: ServerClassId;
  label: string;
  sharePct: number;
  publishedLowPct: number;
  publishedHighPct: number;
  deltaLowPct: number | null;
  deltaHighPct: number | null;
  extraCpuSecondsPerDayLow: number | null;
  extraCpuSecondsPerDayHigh: number | null;
  status: "estimated" | "fails" | "unquantified";
}

export interface CpuEstimate {
  policy: CpuPolicy;
  baselineCpuSecondsPerDay: number;
  normalized: boolean;
  mixTotalPct: number;
  weightedDeltaLowPct: number | null;
  weightedDeltaHighPct: number | null;
  completedDeltaLowPct: number | null;
  completedDeltaHighPct: number | null;
  extraCpuSecondsPerDayLow: number | null;
  extraCpuSecondsPerDayHigh: number | null;
  extraCpuCoresLow: number | null;
  extraCpuCoresHigh: number | null;
  failingSharePct: number;
  completedSharePct: number;
  published: boolean;
  defaultWeightedLowPct: number;
  defaultWeightedHighPct: number;
  defaultExtraCpuSecondsPerDayLow: number;
  defaultExtraCpuSecondsPerDayHigh: number;
  rows: ServerClassEstimate[];
  notes: string[];
}

export interface GodebugSetting {
  key: "tlskex" | "tlsauth" | "tlsdemote256ecc";
  value: string;
}

export interface GeneratedBundle {
  ok: boolean;
  config: BuilderConfig;
  presetLabel: string;
  policy: CpuPolicy;
  godedebugSettings: GodebugSetting[];
  godedebugText: string;
  envLine: string;
  goModBlock: string;
  goDebugDirectives: string;
  fipsText: string;
  sshText: string;
  estimator: CpuEstimate | null;
  estimatorText: string;
  errors: Issue[];
  warnings: Issue[];
  infos: Issue[];
  notes: Issue[];
  report: string;
  stats: {
    errors: number;
    warnings: number;
    notes: number;
    godedebugSettings: number;
    weightedDeltaLowPct: number | null;
    weightedDeltaHighPct: number | null;
    extraCpuSecondsPerDayLow: number | null;
    extraCpuSecondsPerDayHigh: number | null;
    lines: number;
    chars: number;
  };
}

function formatNumber(value: number, digits = 2): string {
  if (!Number.isFinite(value)) return "0";
  const rounded = Number(value.toFixed(digits));
  const [intPart, fracPart] = rounded.toString().split(".");
  const withCommas = (intPart ?? "0").replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return fracPart ? `${withCommas}.${fracPart}` : withCommas;
}

function formatSmall(value: number, digits: number): string {
  if (!Number.isFinite(value)) return "0";
  if (value !== 0 && Math.abs(value) < 10 ** -digits) {
    return `<${(10 ** -digits).toFixed(digits)}`;
  }
  return formatNumber(value, digits);
}

function formatPct(value: number): string {
  return `${formatNumber(value, 1)}%`;
}

function formatPctRange(low: number, high: number): string {
  return `+${formatNumRaw(low)}% to +${formatNumRaw(high)}%`;
}

function formatNumRaw(value: number): string {
  return formatNumber(value, 1);
}

function quoteValue(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length <= 24) return `"${trimmed}"`;
  return `"${trimmed.slice(0, 24)}…"`;
}

function parseDecimal(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
}

function validateEnum<T extends string>(
  value: unknown,
  allowed: readonly T[],
  fallback: T,
  code: string,
  field: string,
  label: string,
  errors: Issue[],
): T {
  if (typeof value === "string" && (allowed as readonly string[]).includes(value)) {
    return value as T;
  }
  errors.push({
    severity: "error",
    code,
    field,
    message: `Invalid ${label} (expected one of: ${allowed.join(", ")}).`,
  });
  return fallback;
}

function normalizeConfig(raw: BuilderConfig, errors: Issue[]): BuilderConfig {
  const base = applyPreset("default");
  const preset = validateEnum<PresetId>(
    raw.preset,
    PRESET_IDS,
    base.preset,
    "invalid_preset",
    "preset",
    "preset",
    errors,
  );
  return {
    preset,
    goVersion: validateEnum<GoVersion>(
      raw.goVersion,
      GO_VERSIONS,
      base.goVersion,
      "invalid_go_version",
      "goVersion",
      "Go version",
      errors,
    ),
    tlsKex: validateEnum<TlsKex>(
      raw.tlsKex,
      TLS_KEX_SETTINGS,
      base.tlsKex,
      "invalid_tlskex",
      "tlsKex",
      "tlskex setting",
      errors,
    ),
    tlsAuth: validateEnum<TlsAuth>(
      raw.tlsAuth,
      TLS_AUTH_SETTINGS,
      base.tlsAuth,
      "invalid_tlsauth",
      "tlsAuth",
      "tlsauth setting",
      errors,
    ),
    tlsDemote256: validateEnum<TlsDemote>(
      raw.tlsDemote256,
      TLS_DEMOTE_SETTINGS,
      base.tlsDemote256,
      "invalid_tlsdemote256ecc",
      "tlsDemote256",
      "tlsdemote256ecc setting",
      errors,
    ),
    fips: validateEnum<FipsModule>(
      raw.fips,
      FIPS_MODULES,
      base.fips,
      "invalid_gofips140",
      "fips",
      "GOFIPS140 module",
      errors,
    ),
    sshKex: validateEnum<SshKexMode>(
      raw.sshKex,
      SSH_KEX_MODES,
      base.sshKex,
      "invalid_ssh_kex",
      "sshKex",
      "SSH key exchange mode",
      errors,
    ),
    sshHostKey: validateEnum<SshHostKeyMode>(
      raw.sshHostKey,
      SSH_HOST_KEY_MODES,
      base.sshHostKey,
      "invalid_ssh_host_key",
      "sshHostKey",
      "SSH host key mode",
      errors,
    ),
    goModVersion: typeof raw.goModVersion === "string" ? raw.goModVersion : "",
    baselineMs: typeof raw.baselineMs === "string" ? raw.baselineMs : "",
    handshakesPerDay: typeof raw.handshakesPerDay === "string" ? raw.handshakesPerDay : "",
    pqPct: typeof raw.pqPct === "string" ? raw.pqPct : "",
    tls13Pct: typeof raw.tls13Pct === "string" ? raw.tls13Pct : "",
    tls12Pct: typeof raw.tls12Pct === "string" ? raw.tls12Pct : "",
  };
}

function policyFor(config: BuilderConfig): CpuPolicy {
  if (config.tlsKex === "pq") return "pq_only";
  if (config.tlsDemote256 === "0") return "compat";
  return "default";
}

export function estimateCpuDelta(input: {
  policy: CpuPolicy;
  baselineMs: number;
  handshakesPerDay: number;
  shares: { pq: number; tls13: number; tls12: number };
}): CpuEstimate {
  const { policy, baselineMs, handshakesPerDay, shares } = input;
  const total = shares.pq + shares.tls13 + shares.tls12;
  const pqFrac = total > 0 ? shares.pq / total : 0;
  const tls13Frac = total > 0 ? shares.tls13 / total : 0;
  const tls12Frac = total > 0 ? shares.tls12 / total : 0;
  const fractions: Record<ServerClassId, number> = {
    pq: pqFrac,
    tls13: tls13Frac,
    tls12: tls12Frac,
  };

  const baselineCpuSecondsPerDay = (baselineMs / 1000) * handshakesPerDay;
  const defaultWeightedLowPct =
    pqFrac * PUBLISHED_HANDSHAKE_DELTAS.pq.lowPct +
    tls13Frac * PUBLISHED_HANDSHAKE_DELTAS.tls13.lowPct +
    tls12Frac * PUBLISHED_HANDSHAKE_DELTAS.tls12.lowPct;
  const defaultWeightedHighPct =
    pqFrac * PUBLISHED_HANDSHAKE_DELTAS.pq.highPct +
    tls13Frac * PUBLISHED_HANDSHAKE_DELTAS.tls13.highPct +
    tls12Frac * PUBLISHED_HANDSHAKE_DELTAS.tls12.highPct;
  const defaultExtraCpuSecondsPerDayLow = baselineCpuSecondsPerDay * (defaultWeightedLowPct / 100);
  const defaultExtraCpuSecondsPerDayHigh =
    baselineCpuSecondsPerDay * (defaultWeightedHighPct / 100);

  const order: ServerClassId[] = ["pq", "tls13", "tls12"];
  let weightedDeltaLowPct: number | null = null;
  let weightedDeltaHighPct: number | null = null;
  let completedDeltaLowPct: number | null = null;
  let completedDeltaHighPct: number | null = null;
  let extraCpuSecondsPerDayLow: number | null = null;
  let extraCpuSecondsPerDayHigh: number | null = null;
  let failingSharePct = 0;
  let completedSharePct = 100;
  const notes: string[] = [];

  const rows: ServerClassEstimate[] = order.map((id) => {
    const band = PUBLISHED_HANDSHAKE_DELTAS[id];
    const sharePct = fractions[id] * 100;
    if (policy === "compat") {
      return {
        id,
        label: band.label,
        sharePct,
        publishedLowPct: band.lowPct,
        publishedHighPct: band.highPct,
        deltaLowPct: null,
        deltaHighPct: null,
        extraCpuSecondsPerDayLow: null,
        extraCpuSecondsPerDayHigh: null,
        status: "unquantified",
      };
    }
    if (policy === "pq_only" && id !== "pq") {
      return {
        id,
        label: band.label,
        sharePct,
        publishedLowPct: band.lowPct,
        publishedHighPct: band.highPct,
        deltaLowPct: null,
        deltaHighPct: null,
        extraCpuSecondsPerDayLow: null,
        extraCpuSecondsPerDayHigh: null,
        status: "fails",
      };
    }
    return {
      id,
      label: band.label,
      sharePct,
      publishedLowPct: band.lowPct,
      publishedHighPct: band.highPct,
      deltaLowPct: band.lowPct,
      deltaHighPct: band.highPct,
      extraCpuSecondsPerDayLow: baselineCpuSecondsPerDay * fractions[id] * (band.lowPct / 100),
      extraCpuSecondsPerDayHigh: baselineCpuSecondsPerDay * fractions[id] * (band.highPct / 100),
      status: "estimated",
    };
  });

  if (policy === "default") {
    weightedDeltaLowPct = defaultWeightedLowPct;
    weightedDeltaHighPct = defaultWeightedHighPct;
    completedDeltaLowPct = defaultWeightedLowPct;
    completedDeltaHighPct = defaultWeightedHighPct;
    extraCpuSecondsPerDayLow = defaultExtraCpuSecondsPerDayLow;
    extraCpuSecondsPerDayHigh = defaultExtraCpuSecondsPerDayHigh;
  } else if (policy === "pq_only") {
    const band = PUBLISHED_HANDSHAKE_DELTAS.pq;
    weightedDeltaLowPct = pqFrac * band.lowPct;
    weightedDeltaHighPct = pqFrac * band.highPct;
    completedDeltaLowPct = band.lowPct;
    completedDeltaHighPct = band.highPct;
    extraCpuSecondsPerDayLow = baselineCpuSecondsPerDay * pqFrac * (band.lowPct / 100);
    extraCpuSecondsPerDayHigh = baselineCpuSecondsPerDay * pqFrac * (band.highPct / 100);
    failingSharePct = (1 - pqFrac) * 100;
    completedSharePct = pqFrac * 100;
    notes.push(
      "tlskex=pq requires post-quantum key exchange and TLS 1.3. Connections in the other rows fail; failed attempts still consume CPU that this estimate does not include.",
    );
  } else {
    notes.push(
      "The Go team has not published CPU-delay figures for the restored 256-bit curve combination (tlskex=no256ecc with tlsdemote256ecc=0).",
    );
    notes.push(
      "The Go blog says this combination avoids the proactive key-share cost on PQ-capable servers and still connects to non-PQ TLS 1.3 servers that support P-384 or P-521, at the cost of an extra round-trip.",
    );
    notes.push(
      "Use the default-policy comparison as an upper bound only, then measure the mitigated build with pprof or a handshake benchmark.",
    );
  }

  return {
    policy,
    baselineCpuSecondsPerDay,
    normalized: Math.abs(total - 100) > 0.001,
    mixTotalPct: total,
    weightedDeltaLowPct,
    weightedDeltaHighPct,
    completedDeltaLowPct,
    completedDeltaHighPct,
    extraCpuSecondsPerDayLow,
    extraCpuSecondsPerDayHigh,
    extraCpuCoresLow: extraCpuSecondsPerDayLow === null ? null : extraCpuSecondsPerDayLow / 86_400,
    extraCpuCoresHigh:
      extraCpuSecondsPerDayHigh === null ? null : extraCpuSecondsPerDayHigh / 86_400,
    failingSharePct,
    completedSharePct,
    published: policy !== "compat",
    defaultWeightedLowPct,
    defaultWeightedHighPct,
    defaultExtraCpuSecondsPerDayLow,
    defaultExtraCpuSecondsPerDayHigh,
    rows,
    notes,
  };
}

interface ParsedEstimatorInput {
  baselineMs: number;
  handshakesPerDay: number;
  shares: { pq: number; tls13: number; tls12: number };
}

function parseEstimatorInput(
  config: BuilderConfig,
  errors: Issue[],
  warnings: Issue[],
): ParsedEstimatorInput | null {
  const before = errors.length;

  const baselineRaw = config.baselineMs;
  const baselineMs = parseDecimal(baselineRaw);
  if (baselineMs === null || baselineMs < BASELINE_MIN_MS || baselineMs > MAX_BASELINE_MS) {
    errors.push({
      severity: "error",
      code: "invalid_baseline_ms",
      field: "baselineMs",
      message: `Baseline client CPU per handshake must be a number from ${BASELINE_MIN_MS} to ${formatNumber(MAX_BASELINE_MS)} ms (found ${quoteValue(baselineRaw)}).`,
    });
  }

  const handshakesRaw = config.handshakesPerDay;
  const handshakesPerDay = parseDecimal(handshakesRaw);
  if (
    handshakesPerDay === null ||
    !Number.isInteger(handshakesPerDay) ||
    handshakesPerDay < 1 ||
    handshakesPerDay > MAX_HANDSHAKES_PER_DAY
  ) {
    errors.push({
      severity: "error",
      code: "invalid_handshakes_per_day",
      field: "handshakesPerDay",
      message: `Handshakes per day must be a whole number from 1 to ${formatNumber(MAX_HANDSHAKES_PER_DAY)} (found ${quoteValue(handshakesRaw)}).`,
    });
  }

  const mixFields: Array<{ id: ServerClassId; label: string; raw: string }> = [
    { id: "pq", label: "Post-quantum capable TLS 1.3 share", raw: config.pqPct },
    { id: "tls13", label: "Other TLS 1.3 share", raw: config.tls13Pct },
    { id: "tls12", label: "TLS 1.2 share", raw: config.tls12Pct },
  ];
  const mixValues: Partial<Record<ServerClassId, number>> = {};
  for (const field of mixFields) {
    const value = parseDecimal(field.raw);
    if (value === null || value < 0 || value > 100) {
      errors.push({
        severity: "error",
        code: `invalid_${field.id}_share`,
        field: `${field.id}Pct`,
        message: `${field.label} must be a number from 0 to 100 (found ${quoteValue(field.raw)}).`,
      });
    } else {
      mixValues[field.id] = value;
    }
  }

  if (errors.length > before) return null;

  const shares = {
    pq: mixValues.pq ?? 0,
    tls13: mixValues.tls13 ?? 0,
    tls12: mixValues.tls12 ?? 0,
  };
  const total = shares.pq + shares.tls13 + shares.tls12;
  if (total <= 0) {
    errors.push({
      severity: "error",
      code: "empty_server_mix",
      field: "mix",
      message: "Server mix must total more than 0%.",
    });
    return null;
  }
  if (Math.abs(total - 100) > 0.001) {
    warnings.push({
      severity: "warning",
      code: "mix_normalized",
      message: `Server mix totals ${formatPct(total)}; the CPU estimate normalizes the shares to 100%.`,
    });
  }

  return {
    baselineMs: baselineMs as number,
    handshakesPerDay: handshakesPerDay as number,
    shares,
  };
}

function buildGodebugSettings(config: BuilderConfig): GodebugSetting[] {
  const settings: GodebugSetting[] = [];
  if (config.tlsKex !== "all") settings.push({ key: "tlskex", value: config.tlsKex });
  if (config.tlsAuth !== "all") settings.push({ key: "tlsauth", value: config.tlsAuth });
  if (config.tlsDemote256 === "0") settings.push({ key: "tlsdemote256ecc", value: "0" });
  return settings;
}

function buildGodebugText(
  config: BuilderConfig,
  settings: GodebugSetting[],
): {
  godedebugText: string;
  envLine: string;
  goModBlock: string;
  goDebugDirectives: string;
} {
  const pairs = settings.map((setting) => `${setting.key}=${setting.value}`);
  if (pairs.length === 0) {
    const defaults = `No GODEBUG override needed: the ${config.goVersion} defaults apply (tlsdemote256ecc=1, tlskex=all, tlsauth=all).`;
    return {
      envLine: `# ${defaults}`,
      goModBlock: "# No godebug block needed (no non-default settings).",
      goDebugDirectives: "# No //go:debug directives needed (no non-default settings).",
      godedebugText: [
        `# ${defaults}`,
        "",
        "# go.mod: no godebug block needed.",
        "# //go:debug: no directives needed in the main package.",
      ].join("\n"),
    };
  }

  const commaList = pairs.join(",");
  const envLine = `GODEBUG=${commaList} ./your-binary`;
  const goModBlock = [
    "godebug (",
    ...settings.map((setting) => `\t${setting.key}=${setting.value}`),
    ")",
  ].join("\n");
  const goDebugDirectives = settings
    .map((setting) => `//go:debug ${setting.key}=${setting.value}`)
    .join("\n");
  const godedebugText = [
    "# 1. Environment override (also overrides go.mod and //go:debug settings)",
    envLine,
    "",
    "# 2. go.mod (Go 1.23+; main module only; unrecognized settings are errors)",
    goModBlock,
    "",
    "# 3. //go:debug directives (main package, before package main)",
    goDebugDirectives,
  ].join("\n");

  return { godedebugText, envLine, goModBlock, goDebugDirectives };
}

function buildFipsText(config: BuilderConfig): string {
  switch (config.fips) {
    case "off":
      return [
        "# GOFIPS140=off (default): builds are not in FIPS 140-3 mode",
        "go build ./...",
      ].join("\n");
    case "v1.26.0":
      return [
        "# Final validated Go Cryptographic Module v1.26.0 with ML-DSA (CMVP certificate #5581)",
        "GOFIPS140=v1.26.0 go build ./...",
      ].join("\n");
    case "v1.0.0":
      return [
        "# Go Cryptographic Module v1.0.0: validated, but no ML-DSA support",
        "GOFIPS140=v1.0.0 go build ./...",
      ].join("\n");
    case "certified":
      return [
        "# Warning: GOFIPS140=certified still selects Go Cryptographic Module v1.0.0 until Go 1.28",
        "GOFIPS140=certified go build ./...",
      ].join("\n");
    case "latest":
      return [
        "# GOFIPS140=latest uses the module files in the standard library tree and enables FIPS mode by default",
        "GOFIPS140=latest go build ./...",
      ].join("\n");
  }
}

function buildSshText(config: BuilderConfig): string {
  const lines: string[] = [
    "// golang.org/x/crypto/ssh policy (client)",
    "cfg := &ssh.ClientConfig{",
    '\tUser:            "deploy",',
    "\tAuth:            authMethods,",
    "\tHostKeyCallback: hostKeyCallback,",
  ];

  if (config.sshHostKey === "prefer_mldsa") {
    lines.push("\t// Distribute the new host key to clients before enabling this list.");
    lines.push("\tHostKeyAlgorithms: []string{");
    lines.push('\t\t"ssh-mldsa44-ed25519",');
    lines.push("\t\tssh.KeyAlgoED25519,");
    lines.push("\t\tssh.KeyAlgoRSASHA512,");
    lines.push("\t},");
  } else {
    lines.push(
      "\t// HostKeyAlgorithms: left unset; Go clients do not signal a PQ host key preference by default.",
    );
  }

  if (config.sshKex === "require_pq") {
    lines.push(
      "\t// Require post-quantum key exchange; peers without ML-KEM fail instead of falling back.",
    );
    lines.push("\tConfig: ssh.Config{");
    lines.push("\t\tKeyExchanges: []string{ssh.KeyExchangeMLKEM768X25519},");
    lines.push("\t},");
  } else if (config.sshKex === "explicit_fallback") {
    lines.push(
      "\t// Explicit list replaces the package defaults; PQ is first, then P-384, P-521, and curve25519.",
    );
    lines.push("\tConfig: ssh.Config{");
    lines.push("\t\tKeyExchanges: []string{");
    lines.push("\t\t\tssh.KeyExchangeMLKEM768X25519,");
    lines.push("\t\t\tssh.KeyExchangeECDHP384,");
    lines.push("\t\t\tssh.KeyExchangeECDHP521,");
    lines.push("\t\t\tssh.KeyExchangeCurve25519,");
    lines.push("\t\t},");
    lines.push("\t},");
  } else {
    lines.push("\t// Config: leave KeyExchanges unset to use the package preference order");
    lines.push(
      "\t// (PQ, P-384, P-521, and 3072+ bit DH ahead of curve25519 and P-256 on x/crypto v0.62.0+).",
    );
  }

  lines.push("}");
  return lines.join("\n");
}

function policyLabel(policy: CpuPolicy): string {
  if (policy === "pq_only") return "tlskex=pq (TLS 1.3 + post-quantum key exchange required)";
  if (policy === "compat")
    return "Restored 256-bit curves (tlskex=no256ecc with tlsdemote256ecc=0)";
  return "Go 1.26.12/1.27.5 defaults (tlsdemote256ecc=1, tlskex=all, tlsauth=all)";
}

function buildEstimatorText(estimator: CpuEstimate): string {
  const lines: string[] = [`Policy: ${policyLabel(estimator.policy)}`];
  const shareSummary = estimator.rows
    .map((row) => `${formatPct(row.sharePct)} ${row.label}`)
    .join(", ");
  lines.push(`Server mix: ${shareSummary}`);

  if (!estimator.published) {
    lines.push("CPU delta: not published by the Go team for this combination.");
    for (const note of estimator.notes) lines.push(`- ${note}`);
    lines.push(
      `Default-policy comparison at this mix: +${formatNumRaw(estimator.defaultWeightedLowPct)}% to +${formatNumRaw(estimator.defaultWeightedHighPct)}% (${formatNumber(estimator.defaultExtraCpuSecondsPerDayLow, 1)} to ${formatNumber(estimator.defaultExtraCpuSecondsPerDayHigh, 1)} CPU-seconds/day).`,
    );
    lines.push("Per class: not quantified (see published bands below).");
  } else {
    const low = estimator.weightedDeltaLowPct ?? 0;
    const high = estimator.weightedDeltaHighPct ?? 0;
    const extraLow = estimator.extraCpuSecondsPerDayLow ?? 0;
    const extraHigh = estimator.extraCpuSecondsPerDayHigh ?? 0;
    const coresLow = estimator.extraCpuCoresLow ?? 0;
    const coresHigh = estimator.extraCpuCoresHigh ?? 0;
    lines.push(
      `Baseline client CPU: ${formatNumber(estimator.baselineCpuSecondsPerDay, 1)} CPU-seconds/day.`,
    );
    if (estimator.policy === "pq_only") {
      lines.push(
        `Completed handshake delta: +${formatNumRaw(estimator.completedDeltaLowPct ?? 0)}% to +${formatNumRaw(estimator.completedDeltaHighPct ?? 0)}% (from the Go team's PQ-capable server measurement).`,
      );
      lines.push(
        `Weighted delta across all attempted handshakes: +${formatNumRaw(low)}% to +${formatNumRaw(high)}%.`,
      );
      lines.push(
        `Connections that fail: ${formatPct(estimator.failingSharePct)}; completed share: ${formatPct(estimator.completedSharePct)}.`,
      );
    } else {
      lines.push(
        `Weighted delta (from the Go team's measured ranges): +${formatNumRaw(low)}% to +${formatNumRaw(high)}%.`,
      );
    }
    lines.push(
      `Extra client CPU: ${formatNumber(extraLow, 1)} to ${formatNumber(extraHigh, 1)} CPU-seconds/day (${formatSmall(coresLow, 4)} to ${formatSmall(coresHigh, 4)} cores).`,
    );
    for (const note of estimator.notes) lines.push(`- ${note}`);
    lines.push("Per server class:");
    for (const row of estimator.rows) {
      if (row.status === "estimated") {
        lines.push(
          `- ${row.label}: ${formatPct(row.sharePct)} share, +${formatNumRaw(row.deltaLowPct ?? 0)}% to +${formatNumRaw(row.deltaHighPct ?? 0)}%, ${formatNumber(row.extraCpuSecondsPerDayLow ?? 0, 1)} to ${formatNumber(row.extraCpuSecondsPerDayHigh ?? 0, 1)} CPU-seconds/day`,
        );
      } else if (row.status === "fails") {
        lines.push(
          `- ${row.label}: ${formatPct(row.sharePct)} share, fails (no completed handshake)`,
        );
      }
    }
  }

  lines.push(
    "Source: Go blog measured 26%-33% (PQ-capable server), 110%-147% (other TLS 1.3), and 129%-175% (TLS 1.2) higher client CPU per handshake. Estimates scale linearly with baseline CPU and traffic mix; benchmark your own build.",
  );
  return lines.join("\n");
}

function collectChecks(config: BuilderConfig): {
  errors: Issue[];
  warnings: Issue[];
  infos: Issue[];
} {
  const errors: Issue[] = [];
  const warnings: Issue[] = [];
  const infos: Issue[] = [];

  const goModRaw = config.goModVersion;
  const goModTrimmed = goModRaw.trim();
  if (goModTrimmed.length === 0) {
    errors.push({
      severity: "error",
      code: "missing_go_mod_version",
      field: "goModVersion",
      message: "Enter the go directive version from go.mod, for example 1.27 or 1.24.0.",
    });
  } else if (goModTrimmed.length > GO_MOD_VERSION_MAX_LENGTH) {
    errors.push({
      severity: "error",
      code: "invalid_go_mod_version",
      field: "goModVersion",
      message: `go.mod go version must be at most ${GO_MOD_VERSION_MAX_LENGTH} characters (found ${quoteValue(goModRaw)}).`,
    });
  } else {
    const match = /^1\.(\d+)(?:\.(\d+))?$/.exec(goModTrimmed);
    if (!match) {
      errors.push({
        severity: "error",
        code: "invalid_go_mod_version",
        field: "goModVersion",
        message: `go.mod go version must look like 1.24 or 1.24.0 (found ${quoteValue(goModRaw)}).`,
      });
    } else {
      const minor = Number(match[1]);
      if (minor < 24) {
        warnings.push({
          severity: "warning",
          code: "go_mod_older_than_1_24",
          message: `go.mod go ${goModTrimmed} is older than go 1.24; the toolchain may amend GODEBUG defaults (for example tlsmlkem=0), which can disable post-quantum key exchanges. Raise the go directive to at least 1.24.`,
        });
      }
    }
  }

  if (config.tlsAuth === "pq" && config.goVersion === "go1.26.12") {
    errors.push({
      severity: "error",
      code: "tlsauth_pq_go126",
      field: "tlsAuth",
      message:
        "tlsauth=pq is not supported in Go 1.26: Go 1.26 has no ML-DSA, so the program panics at startup. Select Go 1.27.5 or change tlsauth to no256ecc.",
    });
  }
  if (config.tlsAuth === "pq" && (config.fips === "v1.0.0" || config.fips === "certified")) {
    errors.push({
      severity: "error",
      code: "tlsauth_pq_fips_v1_0_0",
      field: "tlsAuth",
      message:
        "tlsauth=pq needs ML-DSA, which Go Cryptographic Module v1.0.0 does not include; the program panics at startup. Use GOFIPS140=v1.26.0 or change tlsauth to no256ecc.",
    });
  }
  if (config.sshHostKey === "prefer_mldsa" && config.goVersion === "go1.26.12") {
    errors.push({
      severity: "error",
      code: "ssh_mldsa_needs_go127",
      field: "sshHostKey",
      message:
        "ssh-mldsa44-ed25519 composite host keys need golang.org/x/crypto v0.60.0+ and a Go 1.27+ build; Go 1.26.12 cannot use this key type. Select Go 1.27.5 or keep the package default host key algorithms.",
    });
  }

  if (config.tlsKex === "pq" && config.tlsDemote256 === "0") {
    warnings.push({
      severity: "warning",
      code: "pq_with_demote",
      message:
        "tlskex=pq already requires post-quantum key exchange and TLS 1.3. tlsdemote256ecc=0 restores the previous group order and key shares, so the pair is unnecessary and sends a mixed signal. Use tlskex=no256ecc with tlsdemote256ecc=0, or drop tlsdemote256ecc=0.",
    });
  } else if (config.tlsDemote256 === "0" && config.tlsKex === "all") {
    warnings.push({
      severity: "warning",
      code: "demote_without_no256ecc",
      message:
        "tlsdemote256ecc=0 alone restores the previous group order and key shares. The Go team recommends combining it with tlskex=no256ecc to avoid the proactive key-share cost on PQ-capable servers.",
    });
  }

  if (config.tlsKex === "no256ecc") {
    infos.push({
      severity: "info",
      code: "tlskex_no256ecc",
      message:
        "tlskex=no256ecc disables standalone X25519/P-256 key exchanges while keeping post-quantum hybrids. Peers that only support P-256 or X25519 fail. The Go team expects this setting to be practical in many deployments and recommends rolling it out now if possible.",
    });
  }
  if (config.tlsKex === "pq") {
    infos.push({
      severity: "info",
      code: "tlskex_pq",
      message:
        "tlskex=pq requires post-quantum key exchange and TLS 1.3; TLS 1.2 peers and peers without a PQ hybrid fail. tlskex also applies to Encrypted Client Hello (ECH).",
    });
  }
  if (config.tlsAuth === "no256ecc") {
    infos.push({
      severity: "info",
      code: "tlsauth_no256ecc",
      message:
        "tlsauth=no256ecc rejects P-256 and Ed25519 keys; RSA, P-384, P-521, and ML-DSA keys continue to work. Check private roots, server certificates, and client certificates before rollout.",
    });
  }
  if (config.tlsAuth === "pq") {
    warnings.push({
      severity: "warning",
      code: "tlsauth_pq_chain",
      message:
        "tlsauth=pq accepts only ML-DSA keys, enforced for the entire verified chain. Publicly trusted ML-DSA CAs are not broadly available, so use it with private ML-DSA roots and clients, and test for the Go 1.27.4 middlebox workaround interoperability issue with some ML-DSA chains (go.dev/issue/84037).",
    });
  } else {
    infos.push({
      severity: "info",
      code: "p256_ca_deadline",
      message:
        "Chrome, Apple, Mozilla, and Microsoft plan to stop trusting P-256 CA certificates before March 15, 2027; Go plans a similar change for publicly trusted chains. Private roots can move to ML-DSA (Go 1.27+), P-384, P-521, or RSA now.",
    });
  }

  switch (config.fips) {
    case "off":
      infos.push({
        severity: "info",
        code: "fips_off",
        message:
          "GOFIPS140=off (the default) builds outside FIPS 140-3 mode. If you need the validated module with ML-DSA, build with GOFIPS140=v1.26.0.",
      });
      break;
    case "v1.26.0":
      infos.push({
        severity: "info",
        code: "fips_v1260",
        message:
          "GOFIPS140=v1.26.0 builds with the final validated Go Cryptographic Module v1.26.0 (CMVP certificate #5581), the first validated module with ML-DSA. GOFIPS140=certified still selects v1.0.0 until Go 1.28.",
      });
      break;
    case "v1.0.0":
      warnings.push({
        severity: "warning",
        code: "fips_v100_no_mldsa",
        message:
          "GOFIPS140=v1.0.0 selects the older validated module without ML-DSA: ML-DSA options, tlsauth=pq, and ML-DSA Checksum Database signatures are unavailable. Prefer GOFIPS140=v1.26.0.",
      });
      break;
    case "certified":
      warnings.push({
        severity: "warning",
        code: "fips_certified_v100",
        message:
          "GOFIPS140=certified still selects Go Cryptographic Module v1.0.0 until Go 1.28. v1.0.0 has no ML-DSA, so ML-DSA options, tlsauth=pq, and ML-DSA Checksum Database signatures are unavailable. Use GOFIPS140=v1.26.0 for ML-DSA.",
      });
      break;
    case "latest":
      warnings.push({
        severity: "warning",
        code: "fips_latest",
        message:
          "GOFIPS140=latest builds with the FIPS module files in the standard library tree and enables FIPS mode by default. Pin GOFIPS140=v1.26.0 for reproducible validated builds.",
      });
      break;
  }
  if (config.fips !== "off") {
    infos.push({
      severity: "info",
      code: "fips_runtime_limits",
      message:
        "FIPS mode is unsupported on OpenBSD, Wasm, AIX, and 32-bit Windows; it enables FIPS by default, adds integrity self-checks and key tests (key generation can be up to 2x slower), and v1.26.0 reserves 32 MiB of BSS for its CPU jitter entropy source.",
    });
  }

  switch (config.sshKex) {
    case "default":
      infos.push({
        severity: "info",
        code: "ssh_default_order",
        message:
          "No ssh.Config.KeyExchanges override: since golang.org/x/crypto v0.62.0 the ssh package prefers post-quantum, P-384, P-521, and 3072+ bit Diffie-Hellman key exchanges over curve25519-sha256 and ecdh-sha2-nistp256 (PQ preference since v0.38.0 when built with Go 1.24+).",
      });
      break;
    case "require_pq":
      infos.push({
        severity: "info",
        code: "ssh_require_pq",
        message:
          "ssh.Config.KeyExchanges contains only ssh.KeyExchangeMLKEM768X25519 (mlkem768x25519-sha256). Peers that do not support it, including older OpenSSH versions, fail instead of falling back to a classical key exchange.",
      });
      break;
    case "explicit_fallback":
      warnings.push({
        severity: "warning",
        code: "ssh_explicit_keyexchanges",
        message:
          "Setting ssh.Config.KeyExchanges replaces the package preference order. This list starts with ssh.KeyExchangeMLKEM768X25519 and keeps P-384, P-521, and curve25519 fallbacks; review it whenever you upgrade golang.org/x/crypto/ssh, and never ship a list that omits ssh.KeyExchangeMLKEM768X25519.",
      });
      break;
  }

  if (config.sshHostKey === "prefer_mldsa") {
    warnings.push({
      severity: "warning",
      code: "ssh_mldsa_hostkey",
      message:
        "HostKeyAlgorithms prefers ssh-mldsa44-ed25519 with ssh-ed25519 and rsa-sha2-512 fallbacks. This needs golang.org/x/crypto v0.60.0+ and a Go 1.27+ build, and the peer must support the composite key (OpenSSH 10.6+). Distribute the new host key to clients before enabling this list; standalone ML-DSA keys (v0.58.0+) are not supported by OpenSSH.",
    });
  } else {
    infos.push({
      severity: "info",
      code: "ssh_hostkey_default",
      message:
        "Go clients do not signal a preference for post-quantum host keys by default, to avoid breaking ssh.FixedHostKey. To migrate, distribute the new ssh-mldsa44-ed25519 host key to clients first, then configure ssh.ClientConfig.HostKeyAlgorithms to prefer it.",
    });
  }

  infos.push({
    severity: "info",
    code: "curve_preferences",
    message:
      "Ensure the code does not set tls.Config.CurvePreferences: an explicit list replaces the Go defaults and may unintentionally disable X25519MLKEM768 and the new P-384/P-521 preference. Leave CurvePreferences nil to keep the toolchain defaults.",
  });
  infos.push({
    severity: "info",
    code: "godebug_verification",
    message:
      "Inspect compiled defaults with go list -f '{{.DefaultGODEBUG}}' . and go version -m ./your-binary. An invalid GODEBUG value for tlskex or tlsauth panics at startup, go.mod godebug lines need Go 1.23+ (main module only), and //go:debug lines go before package main. Go 1.26.12 and 1.27.5 also verify both Ed25519 and ML-DSA-44 signatures on the Go Checksum Database, so update local and CI toolchains that fetch modules.",
  });

  return { errors, warnings, infos };
}

export function generateBundle(rawConfig: BuilderConfig): GeneratedBundle {
  const enumErrors: Issue[] = [];
  const config = normalizeConfig(rawConfig, enumErrors);
  const policy = policyFor(config);
  const presetLabel = describePreset(config);

  const checks = collectChecks(config);
  const errors = [...enumErrors, ...checks.errors];
  const warnings = [...checks.warnings];
  const infos = [...checks.infos];

  const parsedEstimator = parseEstimatorInput(config, errors, warnings);
  const estimator = parsedEstimator
    ? estimateCpuDelta({
        policy,
        baselineMs: parsedEstimator.baselineMs,
        handshakesPerDay: parsedEstimator.handshakesPerDay,
        shares: parsedEstimator.shares,
      })
    : null;

  const godedebugSettings = buildGodebugSettings(config);
  const godedebug = buildGodebugText(config, godedebugSettings);
  const fipsText = buildFipsText(config);
  const sshText = buildSshText(config);
  const estimatorText = estimator
    ? buildEstimatorText(estimator)
    : "CPU delta estimate unavailable: fix the estimator input errors first.";
  const ok = errors.length === 0;

  const reportLines: string[] = [
    "Go post-quantum TLS, GODEBUG, GOFIPS140, and SSH policy bundle",
    `Go toolchain: ${config.goVersion}`,
    `Preset: ${presetLabel}`,
    "",
  ];

  if (errors.length > 0) {
    reportLines.push(`Errors (${errors.length})`);
    for (const issue of errors) reportLines.push(`- [${issue.code}] ${issue.message}`);
    reportLines.push("");
  }

  reportLines.push(
    `Status: ${ok ? (warnings.length > 0 ? "Ready with notes" : "Ready") : "Needs fixes"}`,
    "",
    "=== 1. GODEBUG overrides ===",
    `Environment: ${godedebug.envLine}`,
    "",
    "go.mod:",
    godedebug.goModBlock,
    "",
    "//go:debug (main package, before package main):",
    godedebug.goDebugDirectives,
    "",
    "=== 2. GOFIPS140 build command ===",
    fipsText,
    "",
    "=== 3. ssh.Config policy (golang.org/x/crypto/ssh) ===",
    sshText,
    "",
    "=== 4. Handshake CPU-delta estimate ===",
    estimatorText,
    "",
  );

  const allNotes = [...warnings, ...infos];
  if (allNotes.length > 0) {
    reportLines.push(`=== 5. Checks and notes (${allNotes.length}) ===`);
    for (const issue of allNotes) {
      reportLines.push(`${issue.severity.toUpperCase()} [${issue.code}]: ${issue.message}`);
    }
    reportLines.push("");
  }

  reportLines.push(
    "=== 6. Verification commands ===",
    "go list -f '{{.DefaultGODEBUG}}' .",
    "go version -m ./your-binary",
  );

  const report = reportLines.join("\n");

  return {
    ok,
    config,
    presetLabel,
    policy,
    godedebugSettings,
    godedebugText: godedebug.godedebugText,
    envLine: godedebug.envLine,
    goModBlock: godedebug.goModBlock,
    goDebugDirectives: godedebug.goDebugDirectives,
    fipsText,
    sshText,
    estimator,
    estimatorText,
    errors,
    warnings,
    infos,
    notes: allNotes,
    report,
    stats: {
      errors: errors.length,
      warnings: warnings.length,
      notes: allNotes.length,
      godedebugSettings: godedebugSettings.length,
      weightedDeltaLowPct: estimator?.weightedDeltaLowPct ?? null,
      weightedDeltaHighPct: estimator?.weightedDeltaHighPct ?? null,
      extraCpuSecondsPerDayLow: estimator?.extraCpuSecondsPerDayLow ?? null,
      extraCpuSecondsPerDayHigh: estimator?.extraCpuSecondsPerDayHigh ?? null,
      lines: report.split("\n").length,
      chars: report.length,
    },
  };
}

export function formatCpuStat(estimator: CpuEstimate | null): string {
  if (!estimator) return "—";
  if (!estimator.published) return "Not published";
  const low =
    estimator.policy === "pq_only"
      ? (estimator.completedDeltaLowPct ?? 0)
      : (estimator.weightedDeltaLowPct ?? 0);
  const high =
    estimator.policy === "pq_only"
      ? (estimator.completedDeltaHighPct ?? 0)
      : (estimator.weightedDeltaHighPct ?? 0);
  return formatPctRange(low, high);
}

export function formatExtraCpuStat(estimator: CpuEstimate | null): string {
  if (!estimator || estimator.extraCpuSecondsPerDayLow === null) return "—";
  return `${formatNumber(estimator.extraCpuSecondsPerDayLow, 1)}–${formatNumber(estimator.extraCpuSecondsPerDayHigh ?? 0, 1)} s`;
}

export function formatEstimatorRowDelta(row: ServerClassEstimate): string {
  if (row.status === "fails") return "Fails (no fallback)";
  if (row.status === "unquantified" || row.deltaLowPct === null || row.deltaHighPct === null) {
    return `Published: +${row.publishedLowPct}%–${row.publishedHighPct}% (not measured)`;
  }
  return `+${formatNumRaw(row.deltaLowPct)}%–${formatNumRaw(row.deltaHighPct)}%`;
}

export function formatEstimatorRowExtra(row: ServerClassEstimate): string {
  if (
    row.status !== "estimated" ||
    row.extraCpuSecondsPerDayLow === null ||
    row.extraCpuSecondsPerDayHigh === null
  ) {
    return "—";
  }
  return `${formatNumber(row.extraCpuSecondsPerDayLow, 1)}–${formatNumber(row.extraCpuSecondsPerDayHigh, 1)} s`;
}
