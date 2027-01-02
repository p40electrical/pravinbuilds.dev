export type ResourceKind = "cpu" | "memory";
export type QuantityFamily = "plain" | "exponent" | "decimal" | "binary";

export interface QuantityWarning {
  code: string;
  message: string;
}

export interface ParsedCpuQuantity {
  kind: "cpu";
  raw: string;
  suffix: string;
  family: QuantityFamily;
  millicores: number;
  effectiveMillicores: number;
  cores: number;
  canonical: string;
}

export interface ParsedMemoryQuantity {
  kind: "memory";
  raw: string;
  suffix: string;
  family: QuantityFamily;
  bytes: number;
  effectiveBytes: number;
  canonical: string;
  gapNote: string | null;
}

export type ParsedQuantity = ParsedCpuQuantity | ParsedMemoryQuantity;

export type QuantityParseResult =
  | { ok: true; value: ParsedQuantity; warnings: QuantityWarning[] }
  | { ok: false; error: string; column: number };

export const QUANTITY_MAX = 9.223372036854775e18;
export const MIB = 1024 ** 2;

const DECIMAL_SUFFIXES: Record<string, number> = {
  n: 1e-9,
  u: 1e-6,
  m: 1e-3,
  k: 1e3,
  M: 1e6,
  G: 1e9,
  T: 1e12,
  P: 1e15,
  E: 1e18,
};

const BINARY_SUFFIXES: Record<string, number> = {
  Ki: 1024,
  Mi: 1024 ** 2,
  Gi: 1024 ** 3,
  Ti: 1024 ** 4,
  Pi: 1024 ** 5,
  Ei: 1024 ** 6,
};

const BINARY_PREFIXES = ["", "Ki", "Mi", "Gi", "Ti", "Pi", "Ei"] as const;
const DECIMAL_PREFIXES = ["", "k", "M", "G", "T", "P", "E"] as const;

const BYTE_STYLE_SUFFIXES = new Set([
  "k",
  "M",
  "G",
  "T",
  "P",
  "E",
  "Ki",
  "Mi",
  "Gi",
  "Ti",
  "Pi",
  "Ei",
]);
const SUB_BYTE_SUFFIXES = new Set(["n", "u", "m"]);

/** Anchored, linear-time quantity grammar from the Kubernetes Quantity type. */
const QUANTITY_RE =
  /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))(?:([eE])([+-]?\d+)|(Ki|Mi|Gi|Ti|Pi|Ei|[numkMGTPE]))?$/;
const NUMBER_WITH_LETTERS_RE = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))([A-Za-z][A-Za-z0-9]*)$/;

const EPS = 1e-9;

export function formatInt(value: number): string {
  return Math.round(value).toLocaleString("en-US");
}

export function trimNumber(value: number, digits = 2): string {
  if (!Number.isFinite(value)) return String(value);
  const rounded = Number(value.toFixed(digits));
  return rounded.toLocaleString("en-US", { maximumFractionDigits: digits });
}

export function formatCpuMillis(milli: number): string {
  const rounded = Math.round(milli);
  if (rounded !== 0 && rounded % 1000 === 0) return `${rounded / 1000}`;
  return `${rounded}m`;
}

export function formatCores(milli: number): string {
  return String(Number((milli / 1000).toFixed(3)));
}

export function formatPercentOfCore(milli: number): string {
  return `${trimNumber(milli / 10, 1)}%`;
}

export function formatBinaryBytes(bytes: number): string {
  const value = Math.ceil(bytes - 1e-9);
  if (value >= 1024 ** 4) return `${trimNumber(value / 1024 ** 4, 2)} TiB`;
  if (value >= 1024 ** 3) return `${trimNumber(value / 1024 ** 3, 2)} GiB`;
  if (value >= 1024 ** 2) return `${trimNumber(value / 1024 ** 2, 2)} MiB`;
  if (value >= 1024) return `${trimNumber(value / 1024, 2)} KiB`;
  return `${formatInt(value)} B`;
}

export function formatDecimalBytes(bytes: number): string {
  const value = Math.ceil(bytes - 1e-9);
  if (value >= 1e12) return `${trimNumber(value / 1e12, 2)} TB`;
  if (value >= 1e9) return `${trimNumber(value / 1e9, 2)} GB`;
  if (value >= 1e6) return `${trimNumber(value / 1e6, 2)} MB`;
  if (value >= 1e3) return `${trimNumber(value / 1e3, 2)} kB`;
  return `${formatInt(value)} B`;
}

export function formatMiB(bytes: number): string {
  return `${trimNumber(Math.ceil(bytes - 1e-9) / 1024 ** 2, 2)} MiB`;
}

function canonicalCpu(effectiveMilli: number): string {
  const milli = Math.max(0, Math.round(effectiveMilli));
  if (milli !== 0 && milli % 1000 === 0) return `${milli / 1000}`;
  return `${milli}m`;
}

function canonicalByFamily(bytes: number, family: QuantityFamily): string {
  const value = Math.ceil(bytes - 1e-9);
  if (family === "binary") {
    for (let level = 6; level >= 1; level--) {
      const unit = 1024 ** level;
      if (value >= unit && value % unit === 0) return `${value / unit}${BINARY_PREFIXES[level]}`;
    }
    return `${value}`;
  }
  if (family === "decimal" || family === "exponent") {
    for (let level = 6; level >= 1; level--) {
      const unit = 1000 ** level;
      if (value >= unit && value % unit === 0) return `${value / unit}${DECIMAL_PREFIXES[level]}`;
    }
    return `${value}`;
  }
  return `${value}`;
}

function exactSuggestion(bytes: number): string {
  const value = Math.ceil(bytes - 1e-9);
  for (let level = 6; level >= 1; level--) {
    const unit = 1024 ** level;
    if (value >= unit && value % unit === 0) return `${value / unit}${BINARY_PREFIXES[level]}`;
  }
  for (let level = 6; level >= 1; level--) {
    const unit = 1000 ** level;
    if (value >= unit && value % unit === 0) return `${value / unit}${DECIMAL_PREFIXES[level]}`;
  }
  return `${value}`;
}

function gapNoteFor(family: QuantityFamily, suffix: string): string | null {
  if (family !== "binary" && family !== "decimal") return null;
  const level = BINARY_PREFIXES.indexOf(suffix as (typeof BINARY_PREFIXES)[number]);
  const decimalLevel = DECIMAL_PREFIXES.indexOf(suffix as (typeof DECIMAL_PREFIXES)[number]);
  const index = family === "binary" ? level : decimalLevel;
  if (index < 1) return null;
  const pct = (1 - 1000 ** index / 1024 ** index) * 100;
  return `${DECIMAL_PREFIXES[index]} holds ${pct.toFixed(2)}% fewer bytes than ${BINARY_PREFIXES[index]}`;
}

function suffixError(raw: string, suffix: string): QuantityParseResult {
  const column = raw.length - suffix.length + 1;
  const lower = suffix.toLowerCase();
  if (lower === "k") {
    return {
      ok: false,
      error: `Uppercase K is not a Kubernetes suffix. Use lowercase k for 1000 or Ki for 1024.`,
      column,
    };
  }
  if (
    lower === "mb" ||
    lower === "gb" ||
    lower === "kb" ||
    lower === "tb" ||
    lower === "pb" ||
    lower === "eb"
  ) {
    const hint =
      lower === "kb"
        ? "k (1000) or Ki (1024)"
        : `${lower[0].toUpperCase()} (10^${lower[0] === "m" ? 6 : lower[0] === "g" ? 9 : lower[0] === "t" ? 12 : lower[0] === "p" ? 15 : 18}) or ${lower[0].toUpperCase()}i (2^${lower[0] === "m" ? 20 : lower[0] === "g" ? 30 : lower[0] === "t" ? 40 : lower[0] === "p" ? 50 : 60})`;
    return {
      ok: false,
      error: `"${suffix}" is not a Kubernetes suffix. Use ${hint} bytes.`,
      column,
    };
  }
  if (["mib", "gib", "kib", "tib", "pib", "eib"].includes(lower)) {
    return {
      ok: false,
      error: `"${suffix}" is not a Kubernetes suffix. Binary suffixes are case-sensitive: ${suffix[0].toUpperCase()}i.`,
      column,
    };
  }
  if (["mi", "gi", "ki", "ti", "pi", "ei"].includes(lower)) {
    return {
      ok: false,
      error: `"${suffix}" is not a Kubernetes suffix. Binary suffixes are case-sensitive: ${suffix[0].toUpperCase()}i.`,
      column,
    };
  }
  if (lower === "b") {
    return {
      ok: false,
      error: `Byte suffix "B" is not accepted. Write plain bytes (128974848), M, or Mi.`,
      column,
    };
  }
  return {
    ok: false,
    error: `Unknown suffix "${suffix}". Kubernetes accepts n, u, m, k, M, G, T, P, E, Ki, Mi, Gi, Ti, Pi, Ei, or an exponent such as 129e6.`,
    column,
  };
}

export function parseQuantity(rawInput: string, kind: ResourceKind): QuantityParseResult {
  const raw = rawInput.trim();
  if (raw === "") {
    return {
      ok: false,
      error: "Quantity is empty. Enter a value such as 250m or 512Mi.",
      column: 1,
    };
  }
  const match = QUANTITY_RE.exec(raw);
  if (!match) {
    const withLetters = NUMBER_WITH_LETTERS_RE.exec(raw);
    if (withLetters) return suffixError(raw, withLetters[2]);
    return {
      ok: false,
      error: `"${raw}" is not a valid Kubernetes quantity. Expected a number with an optional suffix, such as 250m, 0.5, 512Mi, 1G, or 129e6.`,
      column: 1,
    };
  }

  const mantissa = match[1];
  const base = Number(mantissa);
  if (!Number.isFinite(base)) {
    return { ok: false, error: `"${raw}" is not a finite number.`, column: 1 };
  }
  if (base < 0) {
    return { ok: false, error: `Quantity "${raw}" must not be negative.`, column: 1 };
  }

  let suffix = "";
  let family: QuantityFamily = "plain";
  let multiplier = 1;
  if (match[2] && match[3] !== undefined) {
    const exponent = Number(match[3]);
    if (!Number.isFinite(exponent) || Math.abs(exponent) > 30) {
      return { ok: false, error: `Exponent "${match[2]}${match[3]}" is out of range.`, column: 1 };
    }
    suffix = `${match[2]}${match[3]}`;
    family = "exponent";
    multiplier = 10 ** exponent;
  } else if (match[4]) {
    suffix = match[4];
    if (Object.hasOwn(BINARY_SUFFIXES, suffix)) {
      family = "binary";
      multiplier = BINARY_SUFFIXES[suffix];
    } else if (Object.hasOwn(DECIMAL_SUFFIXES, suffix)) {
      family = "decimal";
      multiplier = DECIMAL_SUFFIXES[suffix];
    } else {
      return suffixError(raw, suffix);
    }
  }

  const value = base * multiplier;
  if (!Number.isFinite(value) || value > QUANTITY_MAX) {
    return {
      ok: false,
      error: `Quantity "${raw}" is too large. Kubernetes quantities max out at 2^63-1 (about 9.22e18 base units).`,
      column: 1,
    };
  }

  const warnings: QuantityWarning[] = [];

  if (kind === "cpu") {
    const millicores = value * 1000;
    if (!Number.isFinite(millicores) || millicores > QUANTITY_MAX) {
      return {
        ok: false,
        error: `CPU quantity "${raw}" is too large.`,
        column: 1,
      };
    }
    const effectiveMillicores = millicores === 0 ? 0 : Math.max(1, Math.ceil(millicores - EPS));
    const canonical = canonicalCpu(effectiveMillicores);
    if (Math.abs(millicores - Math.round(millicores)) > 1e-7) {
      warnings.push({
        code: "cpu-sub-millicore",
        message: `${raw} is ${trimNumber(millicores, 3)} millicores. Kubernetes CPU precision stops at 1m and rounds it up to ${canonical}; write ${canonical} to make the rounding explicit.`,
      });
    }
    if (BYTE_STYLE_SUFFIXES.has(suffix)) {
      warnings.push({
        code: "cpu-byte-suffix",
        message: `${raw} uses the byte-style suffix "${suffix}": in cpu it means ${trimNumber(millicores / 1000, 3)} cores. Write ${canonical} or a whole core count instead.`,
      });
    }
    return {
      ok: true,
      value: {
        kind: "cpu",
        raw,
        suffix,
        family,
        millicores,
        effectiveMillicores,
        cores: effectiveMillicores / 1000,
        canonical,
      },
      warnings,
    };
  }

  const bytes = value;
  const effectiveBytes = bytes === 0 ? 0 : Math.max(1, Math.ceil(bytes - EPS));
  const fractional = Math.abs(bytes - effectiveBytes) > 1e-6;
  const canonical = canonicalByFamily(effectiveBytes, family);
  const gapNote = gapNoteFor(family, suffix);

  if (fractional && effectiveBytes < MIB) {
    if (suffix === "m") {
      return {
        ok: false,
        error: `${raw} is ${trimNumber(base, 4)} millibytes (${trimNumber(bytes, 4)} bytes), rounded up to ${formatInt(effectiveBytes)} byte${effectiveBytes === 1 ? "" : "s"}. In Kubernetes, m means milli even for memory; a limit this small is OOMKilled. Use ${trimNumber(base, 4)}Mi or ${trimNumber(base, 4)}M instead.`,
        column: raw.length - suffix.length + 1,
      };
    }
    if (suffix === "u" || suffix === "n") {
      return {
        ok: false,
        error: `${raw} is ${trimNumber(bytes, 6)} bytes (a ${suffix === "u" ? "micro" : "nano"}byte fraction), rounded up to ${formatInt(effectiveBytes)} byte${effectiveBytes === 1 ? "" : "s"}. A memory limit this small is OOMKilled; write bytes, Mi, or M.`,
        column: raw.length - suffix.length + 1,
      };
    }
    return {
      ok: false,
      error: `${raw} is ${trimNumber(bytes, 4)} bytes, a fractional byte value that Kubernetes rounds up to ${formatInt(effectiveBytes)} byte${effectiveBytes === 1 ? "" : "s"}. A limit this small is OOMKilled; write an integer byte count or a Mi/M suffix.`,
      column: 1,
    };
  }

  if (fractional) {
    warnings.push({
      code: "memory-fractional-bytes",
      message: `${raw} is ${trimNumber(bytes, 4)} bytes, a fractional byte value. Kubernetes rounds it up to ${formatInt(effectiveBytes)} bytes and prints a warning; write ${exactSuggestion(effectiveBytes)} for whole bytes.`,
    });
  } else if (SUB_BYTE_SUFFIXES.has(suffix)) {
    warnings.push({
      code: "memory-sub-byte-suffix",
      message: `${raw} uses "${suffix}" (milli/micro/nano); it equals ${formatInt(effectiveBytes)} bytes exactly. Prefer ${exactSuggestion(effectiveBytes)} for readability.`,
    });
  }

  if (effectiveBytes > 0 && effectiveBytes < MIB) {
    const hint =
      suffix === "" && family === "plain"
        ? ` If you meant megabytes, write ${raw}Mi or ${raw}M.`
        : "";
    warnings.push({
      code: "memory-sub-mib",
      message: `${raw} is ${formatInt(effectiveBytes)} byte${effectiveBytes === 1 ? "" : "s"}, less than 1 MiB (1,048,576 bytes).${hint}`,
    });
  }

  return {
    ok: true,
    value: {
      kind: "memory",
      raw,
      suffix,
      family,
      bytes,
      effectiveBytes,
      canonical,
      gapNote,
    },
    warnings,
  };
}

export const CPU_REFERENCE: { millicores: string; cores: string; percent: string }[] = [
  { millicores: "50m", cores: "0.05", percent: "5%" },
  { millicores: "100m", cores: "0.1", percent: "10%" },
  { millicores: "250m", cores: "0.25", percent: "25%" },
  { millicores: "500m", cores: "0.5", percent: "50%" },
  { millicores: "750m", cores: "0.75", percent: "75%" },
  { millicores: "1000m", cores: "1", percent: "100%" },
  { millicores: "1500m", cores: "1.5", percent: "150%" },
  { millicores: "2000m", cores: "2", percent: "200%" },
];

export const MEMORY_REFERENCE: {
  binary: string;
  bytes: string;
  decimal: string;
  decimalBytes: string;
  gap: string;
}[] = [
  {
    binary: "128Mi",
    bytes: "134,217,728",
    decimal: "128M",
    decimalBytes: "128,000,000",
    gap: "M holds 4.63% fewer bytes",
  },
  {
    binary: "512Mi",
    bytes: "536,870,912",
    decimal: "512M",
    decimalBytes: "512,000,000",
    gap: "M holds 4.63% fewer bytes",
  },
  {
    binary: "1Gi",
    bytes: "1,073,741,824",
    decimal: "1G",
    decimalBytes: "1,000,000,000",
    gap: "G holds 6.87% fewer bytes",
  },
  {
    binary: "2Gi",
    bytes: "2,147,483,648",
    decimal: "2G",
    decimalBytes: "2,000,000,000",
    gap: "G holds 6.87% fewer bytes",
  },
  {
    binary: "1Ti",
    bytes: "1,099,511,627,776",
    decimal: "1T",
    decimalBytes: "1,000,000,000,000",
    gap: "T holds 9.05% fewer bytes",
  },
];
