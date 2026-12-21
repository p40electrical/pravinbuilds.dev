import type { McpFailure, McpToolDefinition } from "../../lib/mcp-contract.ts";
import {
  checkInputBytes,
  fail,
  ok,
  readArguments,
  readEnum,
  readString,
} from "../../lib/mcp-contract.ts";
import {
  applyPreset,
  type BuilderConfig,
  FIPS_MODULES,
  type FipsModule,
  GO_MOD_VERSION_MAX_LENGTH,
  GO_VERSIONS,
  type GoVersion,
  generateBundle,
  MAX_BASELINE_MS,
  MAX_HANDSHAKES_PER_DAY,
  PRESET_IDS,
  type PresetId,
  SSH_HOST_KEY_MODES,
  SSH_KEX_MODES,
  type SshHostKeyMode,
  type SshKexMode,
  TLS_AUTH_SETTINGS,
  TLS_DEMOTE_SETTINGS,
  TLS_KEX_SETTINGS,
  type TlsAuth,
  type TlsDemote,
  type TlsKex,
} from "./logic.ts";

const MAX_INPUT_BYTES = 8_192;

const FIELD_MAP: Record<string, string> = {
  goVersion: "goVersion",
  tlsKex: "tlsKex",
  tlsAuth: "tlsAuth",
  tlsDemote256: "tlsDemote256ecc",
  fips: "fips140",
  sshKex: "sshKeyExchanges",
  sshHostKey: "sshHostKeyAlgorithms",
  goModVersion: "goModVersion",
  baselineMs: "baselineMs",
  handshakesPerDay: "handshakesPerDay",
  pqPct: "pqSharePct",
  tls13Pct: "tls13SharePct",
  tls12Pct: "tls12SharePct",
};

function mapField(field: string | undefined): string | undefined {
  if (!field) return undefined;
  return FIELD_MAP[field];
}

function readNumberAsString(
  args: Record<string, unknown>,
  key: string,
  defaultValue: string,
  min: number,
  max: number,
  integer = false,
): { ok: true; value: string } | McpFailure {
  const raw = args[key];
  if (raw === undefined || raw === null) return { ok: true, value: defaultValue };
  if (typeof raw !== "number" || !Number.isFinite(raw)) {
    return fail(`"${key}" must be a finite number.`, { field: key });
  }
  if (integer && !Number.isInteger(raw)) {
    return fail(`"${key}" must be a whole number.`, { field: key });
  }
  if (raw < min || raw > max) {
    return fail(`"${key}" must be between ${min} and ${max}.`, { field: key });
  }
  return { ok: true, value: String(raw) };
}

export const toolDefinition: McpToolDefinition<string> = {
  name: "post_quantum_godebug_builder",
  slug: "post-quantum-godebug-builder",
  description:
    "Generate Go 1.26.12/1.27.5 post-quantum TLS policy bundles: GODEBUG environment lines, go.mod godebug blocks, //go:debug directives for tlskex, tlsauth, and tlsdemote256ecc, GOFIPS140 build commands, ssh.Config snippets, and handshake CPU-delta estimates from a server mix. Validates incompatible combinations such as tlsauth=pq on Go 1.26 or the v1.0.0 FIPS module and malformed go.mod versions.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      preset: {
        type: "string",
        enum: [...PRESET_IDS],
        default: "default",
        description:
          "Preset that provides defaults for all other settings: default, compat, strict_pq, or fips. Explicit fields override the preset.",
      },
      goVersion: {
        type: "string",
        enum: [...GO_VERSIONS],
        description:
          "Go toolchain release: go1.26.12 or go1.27.5. Both include the new TLS defaults.",
      },
      tlsKex: {
        type: "string",
        enum: [...TLS_KEX_SETTINGS],
        description:
          "GODEBUG tlskex value: all (default, no extra restriction), no256ecc (disable standalone P-256 and X25519 key exchanges except in PQ hybrids), or pq (require post-quantum key exchange and TLS 1.3).",
      },
      tlsAuth: {
        type: "string",
        enum: [...TLS_AUTH_SETTINGS],
        description:
          "GODEBUG tlsauth value: all (default), no256ecc (reject P-256 and Ed25519 authentication keys), or pq (ML-DSA only; not supported in Go 1.26 or with FIPS module v1.0.0).",
      },
      tlsDemote256ecc: {
        type: "string",
        enum: [...TLS_DEMOTE_SETTINGS],
        description:
          'GODEBUG tlsdemote256ecc value: "1" (default: clients send X25519MLKEM768 and P-384 key shares and prefer P-384/P-521) or "0" (restore the previous group order and key shares).',
      },
      fips140: {
        type: "string",
        enum: [...FIPS_MODULES],
        description:
          "GOFIPS140 value: off (default), latest, v1.26.0 (recommended validated module with ML-DSA, CMVP #5581), v1.0.0 (no ML-DSA), or certified (currently selects v1.0.0 until Go 1.28).",
      },
      sshKeyExchanges: {
        type: "string",
        enum: [...SSH_KEX_MODES],
        description:
          "ssh.Config.KeyExchanges mode: default (leave unset; x/crypto v0.62.0+ prefers PQ, P-384, P-521, and 3072+ bit DH), require_pq (only ssh.KeyExchangeMLKEM768X25519), or explicit_fallback (PQ first, then P-384, P-521, curve25519).",
      },
      sshHostKeyAlgorithms: {
        type: "string",
        enum: [...SSH_HOST_KEY_MODES],
        description:
          "ssh.ClientConfig.HostKeyAlgorithms mode: default (leave unset; Go does not signal a PQ host key preference) or prefer_mldsa (prefer ssh-mldsa44-ed25519 with ssh-ed25519 and rsa-sha2-512 fallbacks; needs x/crypto v0.60.0+ and Go 1.27+).",
      },
      goModVersion: {
        type: "string",
        maxLength: GO_MOD_VERSION_MAX_LENGTH,
        description:
          'The go directive version from go.mod, such as "1.27" or "1.24.0". Versions older than 1.24 get a warning because compatibility defaults can disable post-quantum key exchanges.',
      },
      baselineMs: {
        type: "number",
        minimum: 0.001,
        maximum: MAX_BASELINE_MS,
        description:
          "Client CPU milliseconds per TLS handshake before the Go 1.26.12/1.27.5 changes. Default 0.5.",
      },
      handshakesPerDay: {
        type: "integer",
        minimum: 1,
        maximum: MAX_HANDSHAKES_PER_DAY,
        description:
          "TLS handshakes per day used to scale the CPU-delta estimate. Default 1000000.",
      },
      pqSharePct: {
        type: "number",
        minimum: 0,
        maximum: 100,
        description:
          "Percentage of handshakes to PQ-capable TLS 1.3 servers (for example X25519MLKEM768). Default 40.",
      },
      tls13SharePct: {
        type: "number",
        minimum: 0,
        maximum: 100,
        description:
          "Percentage of handshakes to other (non-PQ-capable) TLS 1.3 servers. Default 40.",
      },
      tls12SharePct: {
        type: "number",
        minimum: 0,
        maximum: 100,
        description: "Percentage of handshakes to TLS 1.2 servers. Default 20.",
      },
    },
    additionalProperties: false,
  },
  annotations: {
    title: "GODEBUG & SSH Post-Quantum Policy Builder",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const argsResult = readArguments(input);
    if (!argsResult.ok) return argsResult;
    const args = argsResult.args;

    const preset = readEnum<PresetId>(args, "preset", PRESET_IDS, "default");
    if (!preset.ok) return preset;
    const base = applyPreset(preset.value);

    const goVersion = readEnum<GoVersion>(args, "goVersion", GO_VERSIONS, base.goVersion);
    if (!goVersion.ok) return goVersion;
    const tlsKex = readEnum<TlsKex>(args, "tlsKex", TLS_KEX_SETTINGS, base.tlsKex);
    if (!tlsKex.ok) return tlsKex;
    const tlsAuth = readEnum<TlsAuth>(args, "tlsAuth", TLS_AUTH_SETTINGS, base.tlsAuth);
    if (!tlsAuth.ok) return tlsAuth;
    const tlsDemote256 = readEnum<TlsDemote>(
      args,
      "tlsDemote256ecc",
      TLS_DEMOTE_SETTINGS,
      base.tlsDemote256,
    );
    if (!tlsDemote256.ok) return tlsDemote256;
    const fips = readEnum<FipsModule>(args, "fips140", FIPS_MODULES, base.fips);
    if (!fips.ok) return fips;
    const sshKex = readEnum<SshKexMode>(args, "sshKeyExchanges", SSH_KEX_MODES, base.sshKex);
    if (!sshKex.ok) return sshKex;
    const sshHostKey = readEnum<SshHostKeyMode>(
      args,
      "sshHostKeyAlgorithms",
      SSH_HOST_KEY_MODES,
      base.sshHostKey,
    );
    if (!sshHostKey.ok) return sshHostKey;

    const goModVersion = readString(args, "goModVersion", {
      defaultValue: base.goModVersion,
      maxLength: GO_MOD_VERSION_MAX_LENGTH,
    });
    if (!goModVersion.ok) return goModVersion;
    const tooManyGoModChars = checkInputBytes(goModVersion.value, MAX_INPUT_BYTES, "goModVersion");
    if (tooManyGoModChars) return tooManyGoModChars;

    const baselineMs = readNumberAsString(
      args,
      "baselineMs",
      base.baselineMs,
      0.001,
      MAX_BASELINE_MS,
    );
    if (!baselineMs.ok) return baselineMs;
    const handshakesPerDay = readNumberAsString(
      args,
      "handshakesPerDay",
      base.handshakesPerDay,
      1,
      MAX_HANDSHAKES_PER_DAY,
      true,
    );
    if (!handshakesPerDay.ok) return handshakesPerDay;
    const pqPct = readNumberAsString(args, "pqSharePct", base.pqPct, 0, 100);
    if (!pqPct.ok) return pqPct;
    const tls13Pct = readNumberAsString(args, "tls13SharePct", base.tls13Pct, 0, 100);
    if (!tls13Pct.ok) return tls13Pct;
    const tls12Pct = readNumberAsString(args, "tls12SharePct", base.tls12Pct, 0, 100);
    if (!tls12Pct.ok) return tls12Pct;

    const config: BuilderConfig = {
      preset: preset.value,
      goVersion: goVersion.value,
      tlsKex: tlsKex.value,
      tlsAuth: tlsAuth.value,
      tlsDemote256: tlsDemote256.value,
      fips: fips.value,
      sshKex: sshKex.value,
      sshHostKey: sshHostKey.value,
      goModVersion: goModVersion.value,
      baselineMs: baselineMs.value,
      handshakesPerDay: handshakesPerDay.value,
      pqPct: pqPct.value,
      tls13Pct: tls13Pct.value,
      tls12Pct: tls12Pct.value,
    };

    const result = generateBundle(config);
    if (!result.ok) {
      const first = result.errors[0];
      return fail(first?.message ?? "Invalid post-quantum policy configuration.", {
        code: first?.code,
        field: mapField(first?.field),
      });
    }

    const payload = {
      ok: result.ok,
      settings: {
        goVersion: result.config.goVersion,
        tlsKex: result.config.tlsKex,
        tlsAuth: result.config.tlsAuth,
        tlsDemote256ecc: result.config.tlsDemote256,
        fips140: result.config.fips,
        sshKeyExchanges: result.config.sshKex,
        sshHostKeyAlgorithms: result.config.sshHostKey,
        goModVersion: result.config.goModVersion.trim(),
      },
      godedebug: {
        settings: result.godedebugSettings,
        envLine: result.envLine,
        goModBlock: result.goModBlock,
        goDebugDirectives: result.goDebugDirectives,
        text: result.godedebugText,
      },
      fipsCommand: result.fipsText,
      sshConfig: result.sshText,
      cpuEstimate: result.estimator,
      warnings: result.warnings,
      infos: result.infos,
      errors: result.errors,
      report: result.report,
    };

    return ok(JSON.stringify(payload, null, 2), {
      godebugSettings: result.stats.godedebugSettings,
      notes: result.stats.notes,
      preset: result.config.preset,
      policy: result.policy,
      weightedDeltaLowPct: result.stats.weightedDeltaLowPct,
      weightedDeltaHighPct: result.stats.weightedDeltaHighPct,
      extraCpuSecondsPerDayLow: result.stats.extraCpuSecondsPerDayLow,
      extraCpuSecondsPerDayHigh: result.stats.extraCpuSecondsPerDayHigh,
    });
  },
};
