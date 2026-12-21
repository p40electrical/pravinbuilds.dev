import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Cpu,
  FileCode2,
  Info,
  KeyRound,
  Layers,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Terminal,
  XCircle,
} from "lucide-react";
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  applyPreset,
  type BuilderConfig,
  describePreset,
  FIPS_MODULES,
  type FipsModule,
  formatCpuStat,
  formatEstimatorRowDelta,
  formatEstimatorRowExtra,
  formatExtraCpuStat,
  GO_MOD_VERSION_MAX_LENGTH,
  GO_VERSIONS,
  type GoVersion,
  generateBundle,
  type Issue,
  PRESET_IDS,
  PRESETS,
  type PresetId,
  SAMPLE_CONFIG,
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
} from "./logic";
import { meta } from "./meta";

const SHARE_HASH_LIMIT = 12_000;

const fieldClass =
  "ph-no-capture w-full rounded-md border border-border-default bg-canvas px-2.5 py-2 text-xs text-ink placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const selectClass = `${fieldClass} pr-8`;
const copyButtonClass =
  "inline-flex h-7 shrink-0 items-center gap-1 rounded border border-border-default bg-canvas px-2 text-[11px] font-medium text-ink transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const hintClass = "text-[10px] leading-relaxed text-ink-muted";

function mergeSharedConfig(raw: unknown): BuilderConfig {
  const fallback = applyPreset("default");
  if (!raw || typeof raw !== "object") return fallback;
  const value = raw as Partial<BuilderConfig>;
  const preset = PRESET_IDS.includes(value.preset as PresetId)
    ? (value.preset as PresetId)
    : fallback.preset;
  const defaults = applyPreset(preset);
  const pickEnum = <T extends string>(
    candidate: unknown,
    allowed: readonly T[],
    fallbackValue: T,
  ): T =>
    typeof candidate === "string" && (allowed as readonly string[]).includes(candidate)
      ? (candidate as T)
      : fallbackValue;
  const pickText = (candidate: unknown, fallbackValue: string, max = 32) =>
    typeof candidate === "string" ? candidate.slice(0, max) : fallbackValue;

  return {
    preset,
    goVersion: pickEnum<GoVersion>(value.goVersion, GO_VERSIONS, defaults.goVersion),
    tlsKex: pickEnum<TlsKex>(value.tlsKex, TLS_KEX_SETTINGS, defaults.tlsKex),
    tlsAuth: pickEnum<TlsAuth>(value.tlsAuth, TLS_AUTH_SETTINGS, defaults.tlsAuth),
    tlsDemote256: pickEnum<TlsDemote>(
      value.tlsDemote256,
      TLS_DEMOTE_SETTINGS,
      defaults.tlsDemote256,
    ),
    fips: pickEnum<FipsModule>(value.fips, FIPS_MODULES, defaults.fips),
    sshKex: pickEnum<SshKexMode>(value.sshKex, SSH_KEX_MODES, defaults.sshKex),
    sshHostKey: pickEnum<SshHostKeyMode>(value.sshHostKey, SSH_HOST_KEY_MODES, defaults.sshHostKey),
    goModVersion: pickText(value.goModVersion, defaults.goModVersion, GO_MOD_VERSION_MAX_LENGTH),
    baselineMs: pickText(value.baselineMs, defaults.baselineMs),
    handshakesPerDay: pickText(value.handshakesPerDay, defaults.handshakesPerDay),
    pqPct: pickText(value.pqPct, defaults.pqPct),
    tls13Pct: pickText(value.tls13Pct, defaults.tls13Pct),
    tls12Pct: pickText(value.tls12Pct, defaults.tls12Pct),
  };
}

function IssueIcon({ issue }: { issue: Issue }) {
  if (issue.severity === "error") {
    return <XCircle size={14} strokeWidth={1.75} className="mt-0.5 shrink-0 text-danger" />;
  }
  if (issue.severity === "warning") {
    return <AlertTriangle size={14} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />;
  }
  return <Info size={14} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />;
}

function CopySection({
  label,
  icon,
  text,
  copyKey,
  copiedKey,
  onCopy,
}: {
  label: string;
  icon: ReactNode;
  text: string;
  copyKey: string;
  copiedKey: string | null;
  onCopy: (text: string, key: string) => void;
}) {
  if (!text) return null;
  const copied = copiedKey === copyKey;
  return (
    <div
      className="ph-no-capture flex min-w-0 flex-col gap-2 rounded-md border border-border-default bg-surface p-3"
      data-ph-no-capture
    >
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1.5 break-words text-xs font-medium text-ink">
          {icon}
          {label}
        </span>
        <button type="button" onClick={() => onCopy(text, copyKey)} className={copyButtonClass}>
          {copied ? (
            <Check size={12} strokeWidth={1.75} className="text-success" />
          ) : (
            <Copy size={12} strokeWidth={1.75} />
          )}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="max-h-64 min-w-0 overflow-auto rounded border border-border-default bg-subtle p-2.5 font-mono text-[11px] leading-5 text-ink">
        {text}
      </pre>
    </div>
  );
}

export default function Tool() {
  const [config, setConfig] = useState<BuilderConfig>(() => applyPreset("default"));
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    decodeStateFromHash<{ config?: Partial<BuilderConfig> }>().then((restored) => {
      if (restored?.config) setConfig(mergeSharedConfig(restored.config));
    });
  }, []);

  const result = useMemo(() => generateBundle(config), [config]);
  const firstError = result.errors[0] ?? null;
  const inlineError = firstError ? firstError.message : null;
  const errorFields = useMemo(
    () =>
      new Set(
        result.errors
          .map((issue) => issue.field)
          .filter((field): field is string => Boolean(field)),
      ),
    [result.errors],
  );
  const invalidClass = (field: string) => (errorFields.has(field) ? " border-danger" : "");

  const update = <Key extends keyof BuilderConfig>(key: Key, value: BuilderConfig[Key]) => {
    setConfig((current) => ({ ...current, [key]: value }));
    setCopiedKey(null);
  };

  const selectPreset = (id: PresetId) => {
    setConfig(applyPreset(id));
    setCopiedKey(null);
  };

  const handleCopy = useCallback(async (text: string, key: string) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => {
        setCopiedKey((current) => (current === key ? null : current));
      }, 1500);
    } catch {
      setCopiedKey(null);
    }
  }, []);

  const sharePayload = { config };
  const canShare = JSON.stringify(sharePayload).length <= SHARE_HASH_LIMIT;

  const estimator = result.estimator;
  const deltaLabel = estimator?.policy === "pq_only" ? "Completed CPU delta" : "Weighted CPU delta";
  const verdictTone = result.ok
    ? result.warnings.length > 0
      ? "border-border-default bg-subtle text-ink"
      : "border-success/30 bg-success/10 text-success"
    : "border-danger/30 bg-danger/10 text-danger";
  const verdictTitle = result.ok
    ? result.warnings.length > 0
      ? "Ready with notes"
      : "Ready"
    : "Needs fixes";
  const verdictMessage = result.ok
    ? `${result.godedebugSettings.length} GODEBUG override${result.godedebugSettings.length === 1 ? "" : "s"}, ${result.warnings.length} warning${result.warnings.length === 1 ? "" : "s"}, ${result.infos.length} note${result.infos.length === 1 ? "" : "s"}.`
    : `${result.errors.length} error${result.errors.length === 1 ? "" : "s"} must be fixed before the bundle is final.`;

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Show policy bundle"
      outputText={result.report}
      error={inlineError}
      onRun={() => {
        document.getElementById("tool-output")?.focus();
      }}
      onLoadExample={() => {
        setConfig({ ...SAMPLE_CONFIG });
        setCopiedKey(null);
      }}
      onClear={() => {
        setConfig(applyPreset("default"));
        setCopiedKey(null);
      }}
      onShareState={canShare ? async () => encodeStateToHash(sharePayload) : undefined}
    >
      <div className="flex min-w-0 flex-col gap-4">
        <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
          <legend className="mb-1 flex items-center gap-1.5 text-xs font-medium text-ink">
            <Layers size={14} strokeWidth={1.75} className="text-accent" />
            Preset
          </legend>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {PRESETS.map((preset) => {
              const active =
                config.preset === preset.id && !describePreset(config).startsWith("Custom");
              return (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => selectPreset(preset.id)}
                  className={`flex min-w-0 flex-col gap-0.5 rounded-md border px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                    active
                      ? "border-accent bg-accent/5"
                      : "border-border-default bg-surface hover:border-accent"
                  }`}
                >
                  <span className="text-xs font-semibold text-ink">{preset.label}</span>
                  <span className="break-words text-[10px] leading-relaxed text-ink-muted">
                    {preset.summary}
                  </span>
                </button>
              );
            })}
          </div>
          {describePreset(config) === "Custom" && (
            <p className="text-[10px] leading-relaxed text-ink-muted">
              Custom settings based on the{" "}
              {PRESETS.find((preset) => preset.id === config.preset)?.label ?? "Default"} preset.
            </p>
          )}
        </fieldset>

        <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
          <legend className="mb-1 flex items-center gap-1.5 text-xs font-medium text-ink">
            <SlidersHorizontal size={14} strokeWidth={1.75} className="text-accent" />
            TLS policy (GODEBUG)
          </legend>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-1">
              <label htmlFor="go-version" className="text-[11px] font-medium text-ink">
                Go toolchain
              </label>
              <select
                id="go-version"
                value={config.goVersion}
                onChange={(event) => update("goVersion", event.target.value as GoVersion)}
                className={selectClass}
                data-ph-no-capture
              >
                {GO_VERSIONS.map((value) => (
                  <option key={value} value={value}>
                    {value} ({value === "go1.26.12" ? "no ML-DSA / tlsauth=pq" : "ML-DSA available"}
                    )
                  </option>
                ))}
              </select>
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <label htmlFor="fips-module" className="text-[11px] font-medium text-ink">
                GOFIPS140
              </label>
              <select
                id="fips-module"
                value={config.fips}
                onChange={(event) => update("fips", event.target.value as FipsModule)}
                className={selectClass}
                data-ph-no-capture
              >
                {FIPS_MODULES.map((value) => (
                  <option key={value} value={value}>
                    {value}
                    {value === "v1.26.0"
                      ? " (recommended, ML-DSA, CMVP #5581)"
                      : value === "certified"
                        ? " (still v1.0.0 until Go 1.28)"
                        : value === "v1.0.0"
                          ? " (no ML-DSA)"
                          : value === "latest"
                            ? " (stdlib module files; FIPS on)"
                            : " (default; no FIPS mode)"}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <label htmlFor="tls-kex" className="text-[11px] font-medium text-ink">
                tlskex
              </label>
              <select
                id="tls-kex"
                value={config.tlsKex}
                onChange={(event) => update("tlsKex", event.target.value as TlsKex)}
                className={selectClass}
                data-ph-no-capture
              >
                {TLS_KEX_SETTINGS.map((value) => (
                  <option key={value} value={value}>
                    {value}
                    {value === "all"
                      ? " (default: no extra restriction)"
                      : value === "no256ecc"
                        ? " (disable standalone P-256 and X25519)"
                        : " (require PQ key exchange and TLS 1.3)"}
                  </option>
                ))}
              </select>
              <span className={hintClass}>
                no256ecc keeps PQ hybrids. pq also applies to ECH and rejects TLS 1.2.
              </span>
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <label htmlFor="tls-auth" className="text-[11px] font-medium text-ink">
                tlsauth
              </label>
              <select
                id="tls-auth"
                value={config.tlsAuth}
                onChange={(event) => update("tlsAuth", event.target.value as TlsAuth)}
                aria-invalid={errorFields.has("tlsAuth") || undefined}
                className={`${selectClass}${invalidClass("tlsAuth")}`}
                data-ph-no-capture
              >
                {TLS_AUTH_SETTINGS.map((value) => (
                  <option key={value} value={value}>
                    {value}
                    {value === "all"
                      ? " (default: no extra restriction)"
                      : value === "no256ecc"
                        ? " (reject P-256 and Ed25519 keys)"
                        : " (ML-DSA only; Go 1.27.5+)"}
                  </option>
                ))}
              </select>
              <span className={hintClass}>
                no256ecc keeps RSA, P-384, P-521, and ML-DSA. pq checks the whole chain.
              </span>
            </div>
            <div className="flex min-w-0 flex-col gap-1 sm:col-span-2">
              <label htmlFor="tls-demote" className="text-[11px] font-medium text-ink">
                tlsdemote256ecc
              </label>
              <select
                id="tls-demote"
                value={config.tlsDemote256}
                onChange={(event) => update("tlsDemote256", event.target.value as TlsDemote)}
                className={selectClass}
                data-ph-no-capture
              >
                {TLS_DEMOTE_SETTINGS.map((value) => (
                  <option key={value} value={value}>
                    {value === "1"
                      ? "1 (default: send X25519MLKEM768 + P-384 shares; prefer P-384/P-521)"
                      : "0 (restore previous group order and key shares)"}
                  </option>
                ))}
              </select>
              <span className={hintClass}>
                Requires Go 1.26.12, 1.27.5, or newer. Other values of tlskex and tlsauth panic at
                startup.
              </span>
            </div>
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="go-mod-version" className="text-[11px] font-medium text-ink">
              go directive in go.mod
            </label>
            <input
              id="go-mod-version"
              type="text"
              inputMode="decimal"
              value={config.goModVersion}
              maxLength={GO_MOD_VERSION_MAX_LENGTH}
              onChange={(event) => update("goModVersion", event.target.value)}
              placeholder="1.27"
              autoComplete="off"
              spellCheck={false}
              aria-invalid={errorFields.has("goModVersion") || undefined}
              className={`${fieldClass} font-mono${invalidClass("goModVersion")}`}
              data-ph-no-capture
            />
            <span className={hintClass}>
              Must be go 1.24 or newer: older go directives can amend GODEBUG defaults (for example{" "}
              <code className="font-mono">tlsmlkem=0</code>) and disable post-quantum key exchanges.
            </span>
          </div>
        </fieldset>

        <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
          <legend className="mb-1 flex items-center gap-1.5 text-xs font-medium text-ink">
            <KeyRound size={14} strokeWidth={1.75} className="text-accent" />
            SSH policy (golang.org/x/crypto/ssh)
          </legend>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-1">
              <label htmlFor="ssh-kex" className="text-[11px] font-medium text-ink">
                ssh.Config.KeyExchanges
              </label>
              <select
                id="ssh-kex"
                value={config.sshKex}
                onChange={(event) => update("sshKex", event.target.value as SshKexMode)}
                className={selectClass}
                data-ph-no-capture
              >
                {SSH_KEX_MODES.map((value) => (
                  <option key={value} value={value}>
                    {value === "default"
                      ? "default (leave unset: package preference order)"
                      : value === "require_pq"
                        ? "require_pq (only ssh.KeyExchangeMLKEM768X25519)"
                        : "explicit_fallback (PQ first, then P-384/P-521/curve25519)"}
                  </option>
                ))}
              </select>
              <span className={hintClass}>
                Since x/crypto v0.62.0 the package prefers PQ, P-384, P-521, and 3072+ bit DH ahead
                of curve25519 and P-256 (PQ since v0.38.0, Go 1.24+).
              </span>
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <label htmlFor="ssh-hostkey" className="text-[11px] font-medium text-ink">
                ssh.ClientConfig.HostKeyAlgorithms
              </label>
              <select
                id="ssh-hostkey"
                value={config.sshHostKey}
                onChange={(event) => update("sshHostKey", event.target.value as SshHostKeyMode)}
                aria-invalid={errorFields.has("sshHostKey") || undefined}
                className={`${selectClass}${invalidClass("sshHostKey")}`}
                data-ph-no-capture
              >
                {SSH_HOST_KEY_MODES.map((value) => (
                  <option key={value} value={value}>
                    {value === "default"
                      ? "default (leave unset; no PQ preference signaled)"
                      : "prefer_mldsa (ssh-mldsa44-ed25519, then Ed25519/RSA-SHA512)"}
                  </option>
                ))}
              </select>
              <span className={hintClass}>
                ssh-mldsa44-ed25519 needs x/crypto v0.60.0+, a Go 1.27+ build, and OpenSSH 10.6+.
                Distribute the new host key before enabling it.
              </span>
            </div>
          </div>
        </fieldset>

        <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
          <legend className="mb-1 flex items-center gap-1.5 text-xs font-medium text-ink">
            <Cpu size={14} strokeWidth={1.75} className="text-accent" />
            Handshake CPU-delta estimator
          </legend>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-1">
              <label htmlFor="baseline-ms" className="text-[11px] font-medium text-ink">
                Baseline client CPU per handshake (ms)
              </label>
              <input
                id="baseline-ms"
                type="number"
                inputMode="decimal"
                min={0.001}
                max={60_000}
                step="any"
                value={config.baselineMs}
                onChange={(event) => update("baselineMs", event.target.value)}
                aria-invalid={errorFields.has("baselineMs") || undefined}
                className={`${fieldClass} font-mono${invalidClass("baselineMs")}`}
                data-ph-no-capture
              />
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <label htmlFor="handshakes-day" className="text-[11px] font-medium text-ink">
                TLS handshakes per day
              </label>
              <input
                id="handshakes-day"
                type="number"
                inputMode="numeric"
                min={1}
                max={1_000_000_000_000}
                step={1}
                value={config.handshakesPerDay}
                onChange={(event) => update("handshakesPerDay", event.target.value)}
                aria-invalid={errorFields.has("handshakesPerDay") || undefined}
                className={`${fieldClass} font-mono${invalidClass("handshakesPerDay")}`}
                data-ph-no-capture
              />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <div className="flex min-w-0 flex-col gap-1">
              <label htmlFor="pq-share" className="text-[11px] font-medium text-ink">
                PQ-capable TLS 1.3 (%)
              </label>
              <input
                id="pq-share"
                type="number"
                inputMode="decimal"
                min={0}
                max={100}
                step="any"
                value={config.pqPct}
                onChange={(event) => update("pqPct", event.target.value)}
                aria-invalid={errorFields.has("pqPct") || undefined}
                className={`${fieldClass} font-mono${invalidClass("pqPct")}`}
                data-ph-no-capture
              />
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <label htmlFor="tls13-share" className="text-[11px] font-medium text-ink">
                Other TLS 1.3 (%)
              </label>
              <input
                id="tls13-share"
                type="number"
                inputMode="decimal"
                min={0}
                max={100}
                step="any"
                value={config.tls13Pct}
                onChange={(event) => update("tls13Pct", event.target.value)}
                aria-invalid={errorFields.has("tls13Pct") || undefined}
                className={`${fieldClass} font-mono${invalidClass("tls13Pct")}`}
                data-ph-no-capture
              />
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <label htmlFor="tls12-share" className="text-[11px] font-medium text-ink">
                TLS 1.2 (%)
              </label>
              <input
                id="tls12-share"
                type="number"
                inputMode="decimal"
                min={0}
                max={100}
                step="any"
                value={config.tls12Pct}
                onChange={(event) => update("tls12Pct", event.target.value)}
                aria-invalid={errorFields.has("tls12Pct") || undefined}
                className={`${fieldClass} font-mono${invalidClass("tls12Pct")}`}
                data-ph-no-capture
              />
            </div>
          </div>
          <div
            className="ph-no-capture flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-md border border-border-default bg-subtle px-2.5 py-2 text-[11px]"
            data-ph-no-capture
          >
            <span className="text-ink-muted">
              {estimator
                ? estimator.policy === "compat"
                  ? `Restored-curve policy: CPU delta not published. Default at this mix: +${estimator.defaultWeightedLowPct.toFixed(1)}% to +${estimator.defaultWeightedHighPct.toFixed(1)}%.`
                  : estimator.policy === "pq_only"
                    ? `PQ-only: +${(estimator.completedDeltaLowPct ?? 0).toFixed(1)}% to +${(estimator.completedDeltaHighPct ?? 0).toFixed(1)}% per completed handshake; ${estimator.failingSharePct.toFixed(1)}% fail.`
                    : `Weighted delta: +${(estimator.weightedDeltaLowPct ?? 0).toFixed(1)}% to +${(estimator.weightedDeltaHighPct ?? 0).toFixed(1)}% (${formatExtraCpuStat(estimator)} CPU/day).`
                : "Fix the estimator inputs to see the CPU delta."}
            </span>
            <span className="font-mono text-[10px] tabular-nums text-ink-muted">
              Go-published ranges, linear estimate
            </span>
          </div>
          <span className={hintClass}>
            Mix shares are normalized to 100%. Published client CPU deltas from the Go team: 26%–33%
            (PQ-capable TLS 1.3), 110%–147% (other TLS 1.3), 129%–175% (TLS 1.2). Measure your own
            build with pprof before sizing capacity.
          </span>
        </fieldset>
      </div>

      <div className="flex min-w-0 flex-col gap-3">
        <div
          className={`flex min-w-0 items-start gap-2 rounded-md border px-3 py-2.5 ${verdictTone}`}
        >
          {result.ok ? (
            result.warnings.length > 0 ? (
              <AlertTriangle size={16} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />
            ) : (
              <CheckCircle2 size={16} strokeWidth={1.75} className="mt-0.5 shrink-0" />
            )
          ) : (
            <ShieldAlert size={16} strokeWidth={1.75} className="mt-0.5 shrink-0" />
          )}
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold">{verdictTitle}</p>
            <p className="mt-0.5 break-words text-[11px] leading-relaxed">{verdictMessage}</p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[
            { label: "Overrides", value: String(result.stats.godedebugSettings) },
            { label: deltaLabel, value: formatCpuStat(estimator) },
            { label: "Extra CPU / day", value: formatExtraCpuStat(estimator) },
            { label: "Notes", value: String(result.stats.notes) },
          ].map((stat) => (
            <div
              key={stat.label}
              className="min-w-0 rounded border border-border-default bg-subtle px-2.5 py-1.5"
            >
              <p className="break-words text-[10px] uppercase tracking-wide text-ink-muted">
                {stat.label}
              </p>
              <p className="break-words font-mono text-sm tabular-nums text-ink">{stat.value}</p>
            </div>
          ))}
        </div>

        {result.errors.length > 0 && (
          <ul className="ph-no-capture flex min-w-0 flex-col gap-2" data-ph-no-capture>
            {result.errors.map((issue) => (
              <li
                key={`${issue.code}-${issue.field ?? "general"}-${issue.message}`}
                className="flex min-w-0 items-start gap-2 rounded-md border border-danger/30 bg-danger/10 px-2.5 py-2"
              >
                <IssueIcon issue={issue} />
                <div className="min-w-0 flex-1">
                  <p className="break-words text-[11px] font-medium leading-relaxed text-ink">
                    {issue.message}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}

        <CopySection
          label="GODEBUG: environment line, go.mod godebug block, //go:debug directives"
          icon={<Terminal size={14} strokeWidth={1.75} className="text-accent" />}
          text={result.godedebugText}
          copyKey="godebug"
          copiedKey={copiedKey}
          onCopy={handleCopy}
        />
        <CopySection
          label="GOFIPS140 build command"
          icon={<ShieldCheck size={14} strokeWidth={1.75} className="text-accent" />}
          text={result.fipsText}
          copyKey="fips"
          copiedKey={copiedKey}
          onCopy={handleCopy}
        />
        <CopySection
          label="ssh.Config policy snippet"
          icon={<FileCode2 size={14} strokeWidth={1.75} className="text-accent" />}
          text={result.sshText}
          copyKey="ssh"
          copiedKey={copiedKey}
          onCopy={handleCopy}
        />

        <div
          className="ph-no-capture flex min-w-0 flex-col gap-2 rounded-md border border-border-default bg-surface p-3"
          data-ph-no-capture
        >
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-medium text-ink">
              <Cpu size={14} strokeWidth={1.75} className="text-accent" />
              Handshake CPU-delta estimate
            </span>
            <span className="font-mono text-[10px] text-ink-muted">
              {estimator ? `${estimator.policy} policy` : "unavailable"}
            </span>
          </div>
          {estimator ? (
            <>
              <div className="min-w-0 overflow-x-auto">
                <table
                  className="w-full min-w-[400px] border-collapse text-left text-[10px]"
                  aria-label="Estimated client handshake CPU delta by server class"
                >
                  <thead>
                    <tr className="text-ink-muted">
                      <th
                        scope="col"
                        className="border-b border-border-default py-1 pr-2 font-medium"
                      >
                        Server class
                      </th>
                      <th
                        scope="col"
                        className="border-b border-border-default py-1 pr-2 font-medium"
                      >
                        Share
                      </th>
                      <th
                        scope="col"
                        className="border-b border-border-default py-1 pr-2 font-medium"
                      >
                        Client CPU delta
                      </th>
                      <th scope="col" className="border-b border-border-default py-1 font-medium">
                        Extra CPU / day
                      </th>
                    </tr>
                  </thead>
                  <tbody className="font-mono tabular-nums text-ink">
                    {estimator.rows.map((row) => (
                      <tr key={row.id}>
                        <td className="border-b border-border-default py-1 pr-2 font-sans">
                          {row.label}
                        </td>
                        <td className="border-b border-border-default py-1 pr-2">
                          {row.sharePct.toFixed(1)}%
                        </td>
                        <td className="border-b border-border-default py-1 pr-2">
                          {formatEstimatorRowDelta(row)}
                        </td>
                        <td className="border-b border-border-default py-1">
                          {formatEstimatorRowExtra(row)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="break-words text-[10px] leading-relaxed text-ink-muted">
                {estimator.policy === "compat" ? (
                  <>
                    Go has not published CPU-delay figures for{" "}
                    <code className="font-mono">tlskex=no256ecc</code> with{" "}
                    <code className="font-mono">tlsdemote256ecc=0</code>. At this mix the default
                    policy would add +{estimator.defaultWeightedLowPct.toFixed(1)}% to +
                    {estimator.defaultWeightedHighPct.toFixed(1)}% (
                    {estimator.defaultExtraCpuSecondsPerDayLow.toFixed(1)}–
                    {estimator.defaultExtraCpuSecondsPerDayHigh.toFixed(1)} CPU-seconds/day); treat
                    that as an upper bound, not a measurement of the mitigated build.
                  </>
                ) : estimator.policy === "pq_only" ? (
                  <>
                    Completed PQ handshakes add {formatCpuStat(estimator)} client CPU. Connections
                    to {estimator.failingSharePct.toFixed(1)}% of the mix (other TLS 1.3 + TLS 1.2)
                    fail without fallback; failed attempts still spend CPU that is not counted here.
                  </>
                ) : (
                  <>
                    Weighted from the Go team&apos;s measured ranges: 26%–33% for PQ-capable TLS 1.3
                    servers, 110%–147% for other TLS 1.3 servers, and 129%–175% for TLS 1.2 servers.
                    Estimates scale linearly with baseline CPU and traffic mix.
                  </>
                )}
              </p>
            </>
          ) : (
            <p className="text-[11px] leading-relaxed text-ink-muted">
              The estimate appears after the baseline CPU, handshakes per day, and server mix inputs
              are valid.
            </p>
          )}
        </div>

        {result.notes.length > 0 && (
          <div className="flex min-w-0 flex-col gap-2">
            <div className="flex min-h-6 items-center justify-between gap-2 text-xs text-ink-muted">
              <span className="font-medium text-ink">Checks and notes</span>
              <span className="font-mono text-[11px] tabular-nums">{result.notes.length}</span>
            </div>
            <ul
              className="ph-no-capture flex max-h-[380px] min-w-0 flex-col gap-2 overflow-y-auto pr-1"
              data-ph-no-capture
            >
              {result.notes.map((issue) => (
                <li
                  key={`${issue.severity}-${issue.code}-${issue.message}`}
                  className="flex min-w-0 items-start gap-2 rounded-md border border-border-default bg-subtle px-2.5 py-2"
                >
                  <IssueIcon issue={issue} />
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] font-medium uppercase tracking-wide text-ink-muted">
                      <span>{issue.severity}</span>
                      <span className="font-mono normal-case">{issue.code}</span>
                    </p>
                    <p className="mt-0.5 break-words text-[11px] leading-relaxed text-ink">
                      {issue.message}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label
            htmlFor="tool-output"
            className="inline-flex items-center gap-1.5 font-medium text-ink"
          >
            <Code2 size={14} strokeWidth={1.75} className="text-accent" />
            Full policy bundle (GODEBUG, GOFIPS140, SSH, CPU estimate, checks)
          </label>
          <span className="font-mono text-[10px] tabular-nums">
            {result.stats.lines} lines · {result.stats.chars} chars
          </span>
        </div>
        <textarea
          id="tool-output"
          readOnly
          value={result.report}
          spellCheck={false}
          placeholder="The generated GODEBUG overrides, go.mod block, //go:debug directives, GOFIPS140 build command, ssh.Config snippet, CPU-delta estimate, and checks appear here."
          className="ph-no-capture min-h-[340px] w-full min-w-0 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          data-ph-no-capture
        />
      </div>
    </ToolWorkspace>
  );
}
