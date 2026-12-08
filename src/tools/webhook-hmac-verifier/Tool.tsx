import { ToolWorkspace } from "@/components/ToolWorkspace";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  Fingerprint,
  Info,
  KeyRound,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  DEFAULT_OPTIONS,
  type HmacAlgorithm,
  type ProviderPreset,
  type RawBodyDiagnostics,
  SAMPLE_PAYLOAD,
  SAMPLE_SECRET,
  SAMPLE_SIGNATURE,
  type VerifyOptions,
  type VerifyResult,
  type VerifyStatus,
  buildReport,
  diagnoseRawBody,
  verifySignature,
} from "./logic";
import { meta } from "./meta";

function shortHash(hash: string): string {
  return `${hash.slice(0, 16)}…${hash.slice(-8)}`;
}

function statusClasses(status: VerifyStatus | undefined): string {
  if (status === "match") return "border-success/30 bg-success/10 text-success";
  if (status === "mismatch" || status === "expired" || status === "invalid-header") {
    return "border-danger/30 bg-danger/10 text-danger";
  }
  return "border-border-default bg-subtle text-ink-muted";
}

function statusIcon(status: VerifyStatus | undefined) {
  if (status === "match") return <CheckCircle2 size={16} strokeWidth={1.75} />;
  if (status === "mismatch" || status === "expired" || status === "invalid-header") {
    return <XCircle size={16} strokeWidth={1.75} />;
  }
  return <Info size={16} strokeWidth={1.75} />;
}

function signaturePlaceholder(provider: ProviderPreset): string {
  if (provider === "stripe") return "t=1767225600,v1=8884d9cd…";
  if (provider === "github") return "sha256=6f3c1a…";
  return "Paste the signature your provider sent";
}

export default function Tool() {
  const [payload, setPayload] = useState("");
  const [secret, setSecret] = useState("");
  const [signature, setSignature] = useState("");
  const [options, setOptions] = useState<VerifyOptions>(DEFAULT_OPTIONS);
  const [result, setResult] = useState<VerifyResult | null>(null);
  const [diagnostics, setDiagnostics] = useState<RawBodyDiagnostics | null>(null);
  const [report, setReport] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [showSecret, setShowSecret] = useState(false);
  const [copiedHeader, setCopiedHeader] = useState(false);

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      setPayload(chained);
      return;
    }
    decodeStateFromHash<{
      payload?: string;
      signature?: string;
      options?: VerifyOptions;
    }>().then((restored) => {
      if (!restored) return;
      if (restored.payload) setPayload(restored.payload);
      if (restored.signature) setSignature(restored.signature);
      if (restored.options) setOptions({ ...DEFAULT_OPTIONS, ...restored.options });
    });
  }, []);

  useEffect(() => {
    let cancelled = false;

    if (!payload && !secret && !signature) {
      setResult(null);
      setDiagnostics(null);
      setReport("");
      setError(null);
      return;
    }

    const run = async () => {
      if (!globalThis.crypto?.subtle) {
        throw new Error(
          "Web Crypto is unavailable in this browser context. Open the tool over HTTPS or on localhost.",
        );
      }
      const nextDiagnostics = payload ? await diagnoseRawBody(payload) : null;
      const nextResult = await verifySignature({
        payload,
        secret,
        signatureHeader: signature,
        options,
      });
      if (cancelled) return;
      setDiagnostics(nextDiagnostics);
      setResult(nextResult);
      setReport(buildReport(nextResult, nextDiagnostics));
      setError(null);
    };

    run().catch((err: unknown) => {
      if (cancelled) return;
      setResult(null);
      setDiagnostics(null);
      setReport("");
      setError(err instanceof Error ? err.message : "Verification failed.");
    });

    return () => {
      cancelled = true;
    };
  }, [payload, secret, signature, options]);

  const copyExpectedHeader = useCallback(async () => {
    if (!result?.expected.header) return;
    await navigator.clipboard.writeText(result.expected.header);
    setCopiedHeader(true);
    setTimeout(() => setCopiedHeader(false), 1500);
  }, [result]);

  const updateOptions = (patch: Partial<VerifyOptions>) => {
    setOptions((prev) => ({ ...prev, ...patch }));
  };

  const bannerText = useMemo(() => {
    if (!result) return "Paste a body, secret, and signature header to begin.";
    return result.message;
  }, [result]);

  const statusLabel = useMemo(() => {
    if (!result) return "Waiting for input";
    if (result.status === "match") return "Signature matches";
    if (result.status === "expired") return "Timestamp outside replay window";
    if (result.status === "invalid-header") return "Unreadable signature header";
    if (result.status === "incomplete") return "Missing input";
    return "Signature does not match";
  }, [result]);

  const handleClear = () => {
    setPayload("");
    setSecret("");
    setSignature("");
    setOptions(DEFAULT_OPTIONS);
    setResult(null);
    setDiagnostics(null);
    setReport("");
    setError(null);
  };

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Verify signature"
      outputText={report}
      error={error}
      chainTargets={meta.chainTargets}
      onRun={() => {
        verifySignature({ payload, secret, signatureHeader: signature, options })
          .then(async (nextResult) => {
            const nextDiagnostics = payload ? await diagnoseRawBody(payload) : null;
            setResult(nextResult);
            setDiagnostics(nextDiagnostics);
            setReport(buildReport(nextResult, nextDiagnostics));
            setError(null);
          })
          .catch((err: unknown) => {
            setError(err instanceof Error ? err.message : "Verification failed.");
          });
      }}
      onLoadExample={() => {
        setPayload(SAMPLE_PAYLOAD);
        setSecret(SAMPLE_SECRET);
        setSignature(SAMPLE_SIGNATURE);
        setOptions({ ...DEFAULT_OPTIONS, provider: "github" });
      }}
      onClear={handleClear}
      onShareState={async () => encodeStateToHash({ payload, signature, options })}
      extraToolbar={
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Signature provider"
            value={options.provider}
            onChange={(e) => updateOptions({ provider: e.target.value as ProviderPreset })}
            className="h-8 rounded-md border border-border-default bg-surface px-2.5 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <option value="github">GitHub</option>
            <option value="stripe">Stripe</option>
            <option value="generic">Generic</option>
          </select>

          <select
            aria-label="HMAC digest algorithm"
            value={options.algorithm}
            onChange={(e) => updateOptions({ algorithm: e.target.value as HmacAlgorithm })}
            className="h-8 rounded-md border border-border-default bg-surface px-2.5 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <option value="sha256">SHA-256</option>
            <option value="sha1">SHA-1</option>
            <option value="sha512">SHA-512</option>
          </select>

          <label className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border-default bg-surface px-2.5 text-xs text-ink">
            Replay window
            <input
              type="number"
              min={0}
              max={86400}
              step={60}
              value={options.toleranceSeconds}
              onChange={(e) =>
                updateOptions({
                  toleranceSeconds: Math.max(0, Number(e.target.value) || 0),
                })
              }
              aria-label="Timestamp tolerance in seconds"
              className="w-14 rounded bg-transparent font-mono text-xs tabular-nums text-ink focus-visible:outline-none"
            />
            <span className="text-ink-muted">s</span>
          </label>
        </div>
      }
    >
      <div className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-col gap-2">
          <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
            <label htmlFor="webhook-payload" className="font-medium text-ink">
              Raw request body
            </label>
            <span className="font-mono text-[11px] tabular-nums">
              {payload ? `${payload.length} chars` : ""}
            </span>
          </div>
          <textarea
            id="webhook-payload"
            value={payload}
            onChange={(e) => setPayload(e.target.value)}
            spellCheck={false}
            placeholder={
              'Paste the exact bytes your endpoint received, or click Load Example.\n\n{"id":"evt_1Pdemo","type":"payment_intent.succeeded"}'
            }
            className="ph-no-capture min-h-[220px] w-full resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[13px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[260px]"
            data-ph-no-capture
          />
          <p className="text-[11px] leading-relaxed text-ink-muted">
            Paste before any framework parses it. Whitespace, key order, and a trailing newline are
            part of the signed bytes.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-2">
            <label
              htmlFor="webhook-secret"
              className="flex items-center gap-1.5 text-xs font-medium text-ink"
            >
              <KeyRound size={13} strokeWidth={1.75} className="text-accent" />
              Signing secret
            </label>
            <div className="relative ph-no-capture" data-ph-no-capture>
              <input
                id="webhook-secret"
                type={showSecret ? "text" : "password"}
                value={secret}
                onChange={(e) => setSecret(e.target.value)}
                spellCheck={false}
                autoComplete="off"
                placeholder="whsec_…"
                className="ph-no-capture h-9 w-full rounded-md border border-border-default bg-canvas px-3 pr-10 font-mono text-[13px] text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                data-ph-no-capture
              />
              <button
                type="button"
                onClick={() => setShowSecret((prev) => !prev)}
                aria-label={showSecret ? "Hide signing secret" : "Show signing secret"}
                className="absolute right-1 top-1 inline-flex h-7 w-7 items-center justify-center rounded text-ink-muted transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                {showSecret ? (
                  <EyeOff size={14} strokeWidth={1.75} />
                ) : (
                  <Eye size={14} strokeWidth={1.75} />
                )}
              </button>
            </div>
          </div>

          <div className="flex min-w-0 flex-col gap-2">
            <label
              htmlFor="webhook-signature"
              className="flex items-center gap-1.5 text-xs font-medium text-ink"
            >
              <Fingerprint size={13} strokeWidth={1.75} className="text-accent" />
              Signature header
            </label>
            <input
              id="webhook-signature"
              value={signature}
              onChange={(e) => setSignature(e.target.value)}
              spellCheck={false}
              autoComplete="off"
              placeholder={signaturePlaceholder(options.provider)}
              className="ph-no-capture h-9 w-full rounded-md border border-border-default bg-canvas px-3 font-mono text-[13px] text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              data-ph-no-capture
            />
          </div>
        </div>

        {diagnostics && (
          <div
            className="ph-no-capture rounded-md border border-border-default bg-surface p-3"
            data-ph-no-capture
          >
            <p className="flex items-center gap-1.5 text-xs font-medium text-ink">
              <ShieldCheck size={14} strokeWidth={1.75} className="text-accent" />
              Raw body fingerprint
            </p>
            <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 font-mono text-[11px] tabular-nums">
              <dt className="text-ink-muted">Bytes</dt>
              <dd className="text-ink">
                {diagnostics.bytes}
                {diagnostics.bytes !== diagnostics.characters && (
                  <span className="text-ink-muted"> ({diagnostics.characters} chars)</span>
                )}
              </dd>
              <dt className="text-ink-muted">SHA-256</dt>
              <dd className="truncate text-ink" title={diagnostics.sha256}>
                {shortHash(diagnostics.sha256)}
              </dd>
              <dt className="text-ink-muted">Round-trip</dt>
              <dd
                className={diagnostics.reserializedMatches === false ? "text-danger" : "text-ink"}
              >
                {diagnostics.reserializedMatches === null
                  ? "not JSON"
                  : diagnostics.reserializedMatches
                    ? "identical bytes"
                    : `differs at char ${diagnostics.firstDifferenceIndex}`}
              </dd>
            </dl>
            <ul className="mt-2 space-y-1.5 text-[11px] leading-relaxed text-ink-muted">
              {diagnostics.hints.map((hint) => (
                <li key={hint} className="flex gap-1.5">
                  <span className="mt-1.5 block h-1 w-1 shrink-0 rounded-full bg-accent" />
                  <span>{hint}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <div className="flex min-w-0 flex-col gap-2">
        <output
          className={`flex items-start gap-2 rounded-md border px-3 py-2.5 text-xs ${statusClasses(result?.status)}`}
        >
          <span className="mt-0.5 shrink-0">{statusIcon(result?.status)}</span>
          <span className="min-w-0">
            <span className="block font-medium">{statusLabel}</span>
            <span className="mt-0.5 block leading-relaxed">{bannerText}</span>
          </span>
        </output>

        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tool-output" className="font-medium text-ink">
            Verification report (JSON)
          </label>
          <div className="flex items-center gap-2">
            {result && (
              <span className="font-mono text-[11px] tabular-nums">
                {result.signedBytes} B signed
              </span>
            )}
            <button
              type="button"
              disabled={!result?.expected.header}
              onClick={copyExpectedHeader}
              className="inline-flex items-center gap-1 rounded border border-border-default bg-surface px-2 py-0.5 font-sans text-[11px] font-medium text-ink transition-colors hover:border-accent disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              {copiedHeader ? (
                <Check size={12} strokeWidth={1.75} className="text-success" />
              ) : (
                <Copy size={12} strokeWidth={1.75} />
              )}
              {copiedHeader ? "Copied" : "Expected header"}
            </button>
          </div>
        </div>

        <textarea
          id="tool-output"
          readOnly
          value={report}
          spellCheck={false}
          placeholder="Verification report appears here..."
          className="ph-no-capture min-h-[300px] w-full resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[13px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[340px]"
          data-ph-no-capture
        />

        {result?.expected.header ? (
          <p className="break-all font-mono text-[11px] leading-relaxed text-ink-muted">
            <span className="font-sans text-ink">Expected header:</span> {result.expected.header}
          </p>
        ) : (
          <p className="text-[11px] leading-relaxed text-ink-muted">
            The report includes the expected hex and base64 digest, each candidate signature's
            decoded length, timestamp age, and the raw-body SHA-256.
          </p>
        )}

        {result && result.provided.length > 1 && (
          <div className="rounded-md border border-border-default bg-surface p-3 text-[11px] text-ink-muted">
            <p className="flex items-center gap-1.5 font-medium text-ink">
              <AlertCircle size={13} strokeWidth={1.75} className="text-accent" />
              Checked {result.provided.length} candidate signatures
            </p>
            <ul className="mt-1.5 space-y-1 font-mono">
              {result.provided.map((candidate) => (
                <li key={candidate.value} className="truncate">
                  {candidate.matches ? "match" : "no match"} · {candidate.value.slice(0, 24)}…
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </ToolWorkspace>
  );
}
