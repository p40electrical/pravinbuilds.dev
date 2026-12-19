import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  FileCode2,
  Info,
  KeyRound,
  ShieldAlert,
  ShieldCheck,
  ShieldX,
  Terminal,
  XCircle,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  buildCurlCommand,
  buildSampleSignatures,
  DEFAULT_TOLERANCE_SECONDS,
  DEFAULT_WEBHOOK_URL,
  formatReport,
  MAX_TOLERANCE_SECONDS,
  parseSecretList,
  SAMPLE_BODY,
  SAMPLE_WEBHOOK_ID,
  type VerifyResult,
  verifyStandardWebhook,
  type WebhookStatus,
} from "./logic";
import { meta } from "./meta";

const SHARE_HASH_LIMIT = 12_000;

interface SharedState {
  id?: string;
  ts?: string;
  sig?: string;
  body?: string;
  tol?: string;
  now?: string;
  url?: string;
}

function statusClasses(status: WebhookStatus | undefined): string {
  if (status === "valid") return "border-success/30 bg-success/10 text-success";
  if (
    status === "invalid-signature" ||
    status === "expired" ||
    status === "invalid-header" ||
    status === "invalid-secret"
  ) {
    return "border-danger/30 bg-danger/10 text-danger";
  }
  return "border-border-default bg-subtle text-ink-muted";
}

function statusLabel(status: WebhookStatus): string {
  if (status === "valid") return "Verified";
  if (status === "expired") return "Outside replay window";
  if (status === "invalid-signature") return "Signature mismatch";
  if (status === "invalid-header") return "Unreadable header";
  if (status === "invalid-secret") return "Unreadable secret";
  return "Missing input";
}

function StatusIcon({ status }: { status: WebhookStatus }) {
  if (status === "valid") return <ShieldCheck size={18} strokeWidth={1.75} className="shrink-0" />;
  if (status === "expired") return <Clock size={18} strokeWidth={1.75} className="shrink-0" />;
  if (
    status === "invalid-signature" ||
    status === "invalid-header" ||
    status === "invalid-secret"
  ) {
    return <ShieldX size={18} strokeWidth={1.75} className="shrink-0" />;
  }
  return <ShieldAlert size={18} strokeWidth={1.75} className="shrink-0" />;
}

function shortSignature(value: string): string {
  if (value.length <= 30) return value;
  return `${value.slice(0, 16)}…${value.slice(-8)}`;
}

function formatAge(ageSeconds: number | null): string {
  if (ageSeconds === null) return "—";
  const abs = Math.abs(ageSeconds);
  if (abs === 0) return "now";
  return ageSeconds > 0
    ? `${abs.toLocaleString("en-US")}s ago`
    : `${abs.toLocaleString("en-US")}s in the future`;
}

export default function Tool() {
  const [id, setId] = useState("");
  const [timestamp, setTimestamp] = useState("");
  const [signatureHeader, setSignatureHeader] = useState("");
  const [body, setBody] = useState("");
  const [secretsText, setSecretsText] = useState("");
  const [toleranceInput, setToleranceInput] = useState(String(DEFAULT_TOLERANCE_SECONDS));
  const [nowInput, setNowInput] = useState("");
  const [url, setUrl] = useState(DEFAULT_WEBHOOK_URL);
  const [result, setResult] = useState<VerifyResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedCurl, setCopiedCurl] = useState(false);

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      setBody(chained);
      return;
    }
    decodeStateFromHash<SharedState>().then((restored) => {
      if (!restored) return;
      if (typeof restored.id === "string") setId(restored.id);
      if (typeof restored.ts === "string") setTimestamp(restored.ts);
      if (typeof restored.sig === "string") setSignatureHeader(restored.sig);
      if (typeof restored.body === "string") setBody(restored.body);
      if (typeof restored.tol === "string") setToleranceInput(restored.tol);
      if (typeof restored.now === "string") setNowInput(restored.now);
      if (typeof restored.url === "string") setUrl(restored.url);
    });
  }, []);

  useEffect(() => {
    let cancelled = false;

    const secretLines = parseSecretList(secretsText);
    const nothingEntered =
      !id && !timestamp && !signatureHeader && !body && secretLines.length === 0;
    if (nothingEntered) {
      setResult(null);
      setError(null);
      return;
    }

    const toleranceTrimmed = toleranceInput.trim();
    if (!/^\d+$/.test(toleranceTrimmed) || Number(toleranceTrimmed) > MAX_TOLERANCE_SECONDS) {
      setResult(null);
      setError(
        `Tolerance must be a whole number of seconds from 0 to ${MAX_TOLERANCE_SECONDS.toLocaleString("en-US")}.`,
      );
      return;
    }

    const nowTrimmed = nowInput.trim();
    if (nowTrimmed !== "" && !/^\d+$/.test(nowTrimmed)) {
      setResult(null);
      setError(
        "Simulated current time must be a whole Unix timestamp in seconds, or leave it empty.",
      );
      return;
    }

    const run = async () => {
      if (!globalThis.crypto?.subtle) {
        throw new Error(
          "Web Crypto is unavailable in this browser context. Open the tool over HTTPS or on localhost.",
        );
      }
      const response = await verifyStandardWebhook({
        id,
        timestamp,
        signatureHeader,
        body,
        secrets: secretLines,
        toleranceSeconds: Number(toleranceTrimmed),
        ...(nowTrimmed !== "" ? { nowSeconds: Number(nowTrimmed) } : {}),
      });
      if (cancelled) return;
      if (!response.ok) {
        setResult(null);
        setError(response.error);
        return;
      }
      setResult(response.data);
      setError(null);
    };

    run().catch((err: unknown) => {
      if (cancelled) return;
      setResult(null);
      setError(err instanceof Error ? err.message : "Verification failed.");
    });

    return () => {
      cancelled = true;
    };
  }, [id, timestamp, signatureHeader, body, secretsText, toleranceInput, nowInput]);

  const curlResult = useMemo(() => {
    if (!result?.webhookId || !result.timestampHeader) return null;
    const expected = result.secrets.find((secret) => secret.validFormat)?.expectedSignature ?? "";
    const headerValue =
      result.signatures.length > 0
        ? result.signatures.map((entry) => entry.raw).join(" ")
        : expected;
    if (!headerValue) return null;
    return buildCurlCommand({
      url,
      id: result.webhookId,
      timestamp: result.timestampHeader,
      signatureHeader: headerValue,
      body,
    });
  }, [result, url, body]);

  const curlCommand = curlResult?.ok ? curlResult.command : "";
  const outputText = useMemo(
    () => (result ? formatReport(result, curlCommand ? { curl: curlCommand } : {}) : ""),
    [result, curlCommand],
  );

  const effectiveError =
    error ?? (result && result.status === "incomplete" ? result.message : null);
  const sharePayload: SharedState = {
    id,
    ts: timestamp,
    sig: signatureHeader,
    body,
    tol: toleranceInput,
    now: nowInput,
    url,
  };
  const canShare = JSON.stringify(sharePayload).length <= SHARE_HASH_LIMIT;

  const handleCopyCurl = useCallback(async () => {
    if (!curlCommand) return;
    await navigator.clipboard.writeText(curlCommand);
    setCopiedCurl(true);
    setTimeout(() => setCopiedCurl(false), 1500);
  }, [curlCommand]);

  const handleClear = () => {
    setId("");
    setTimestamp("");
    setSignatureHeader("");
    setBody("");
    setSecretsText("");
    setToleranceInput(String(DEFAULT_TOLERANCE_SECONDS));
    setNowInput("");
    setUrl(DEFAULT_WEBHOOK_URL);
    setResult(null);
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
      outputText={outputText}
      error={effectiveError}
      onRun={() => {
        if (
          !id.trim() ||
          !timestamp.trim() ||
          !signatureHeader.trim() ||
          !body ||
          parseSecretList(secretsText).length === 0
        ) {
          setError(
            "Add webhook-id, webhook-timestamp, webhook-signature, the raw body, and at least one whsec_ secret, or click Load Example.",
          );
          return;
        }
        setError(null);
      }}
      onLoadExample={() => {
        const now = String(Math.floor(Date.now() / 1000));
        setError(null);
        setToleranceInput(String(DEFAULT_TOLERANCE_SECONDS));
        setNowInput("");
        setUrl(DEFAULT_WEBHOOK_URL);
        buildSampleSignatures(SAMPLE_WEBHOOK_ID, now, SAMPLE_BODY).then((sample) => {
          setId(SAMPLE_WEBHOOK_ID);
          setTimestamp(now);
          setBody(SAMPLE_BODY);
          setSecretsText(sample.secretsText);
          setSignatureHeader(sample.headerValue);
        });
      }}
      onClear={handleClear}
      onShareState={canShare ? async () => encodeStateToHash(sharePayload) : undefined}
    >
      <div className="flex min-w-0 flex-col gap-4">
        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex min-h-6 items-center justify-between gap-2 text-xs text-ink-muted">
            <span className="font-medium text-ink">Webhook headers</span>
            <span className="font-mono text-[11px]">webhook-&lt;name&gt;</span>
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="swh-id" className="text-[11px] font-medium text-ink-muted">
              webhook-id
            </label>
            <input
              id="swh-id"
              type="text"
              value={id}
              onChange={(event) => setId(event.target.value)}
              spellCheck={false}
              autoComplete="off"
              placeholder="msg_2KWPBgLlAfxdpx2AI54pPJ85f4W"
              className="ph-no-capture h-9 w-full min-w-0 rounded-md border border-border-default bg-canvas px-2 font-mono text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              data-ph-no-capture
            />
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="swh-timestamp" className="text-[11px] font-medium text-ink-muted">
              webhook-timestamp (Unix seconds)
            </label>
            <div className="flex min-w-0 items-center gap-2">
              <input
                id="swh-timestamp"
                type="text"
                inputMode="numeric"
                value={timestamp}
                onChange={(event) => setTimestamp(event.target.value)}
                spellCheck={false}
                autoComplete="off"
                placeholder="1767225600"
                className="ph-no-capture h-9 w-full min-w-0 rounded-md border border-border-default bg-canvas px-2 font-mono text-xs tabular-nums text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                data-ph-no-capture
              />
              <button
                type="button"
                onClick={() => setTimestamp(String(Math.floor(Date.now() / 1000)))}
                className="inline-flex h-9 shrink-0 items-center gap-1 rounded-md border border-border-default bg-surface px-2.5 text-[11px] font-medium text-ink transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <Clock size={12} strokeWidth={1.75} />
                Use current time
              </button>
            </div>
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="swh-signature" className="text-[11px] font-medium text-ink-muted">
              webhook-signature (space-delimited v1, signatures for key rotation)
            </label>
            <textarea
              id="swh-signature"
              value={signatureHeader}
              onChange={(event) => setSignatureHeader(event.target.value)}
              spellCheck={false}
              placeholder="v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE="
              className="ph-no-capture min-h-[64px] w-full min-w-0 resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              data-ph-no-capture
            />
          </div>
        </div>

        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex min-h-6 items-center justify-between gap-2 text-xs text-ink-muted">
            <label htmlFor="swh-secrets" className="font-medium text-ink">
              whsec_ signing secrets (one per line)
            </label>
            <span className="font-mono text-[11px] tabular-nums">
              {parseSecretList(secretsText).length} key
              {parseSecretList(secretsText).length === 1 ? "" : "s"}
            </span>
          </div>
          <textarea
            id="swh-secrets"
            value={secretsText}
            onChange={(event) => setSecretsText(event.target.value)}
            spellCheck={false}
            autoComplete="off"
            placeholder="whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw"
            className="ph-no-capture min-h-[96px] w-full min-w-0 resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            data-ph-no-capture
          />
          <p className="text-[11px] leading-relaxed text-ink-muted">
            Put the current key first and older rotation keys below it. Secrets never appear in the
            report, the copied output, or a share link.
          </p>
        </div>

        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex min-h-6 items-center justify-between gap-2 text-xs text-ink-muted">
            <label htmlFor="swh-body" className="font-medium text-ink">
              Raw request body
            </label>
            <span className="font-mono text-[11px] tabular-nums">
              {body.length.toLocaleString("en-US")} chars ·{" "}
              {new TextEncoder().encode(body).length.toLocaleString("en-US")} bytes
            </span>
          </div>
          <textarea
            id="swh-body"
            value={body}
            onChange={(event) => setBody(event.target.value)}
            spellCheck={false}
            placeholder='{"type":"contact.created","data":{"id":"msg_123"}}'
            className="ph-no-capture min-h-[160px] w-full min-w-0 resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            data-ph-no-capture
          />
          <p className="text-[11px] leading-relaxed text-ink-muted">
            Paste the exact bytes your endpoint received. Do not pretty-print, reorder keys, or run
            the body through JSON.parse and JSON.stringify first.
          </p>
        </div>

        <div className="flex min-w-0 flex-col gap-2 rounded-md border border-border-default bg-surface p-3">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-1">
              <label htmlFor="swh-tolerance" className="text-[11px] font-medium text-ink-muted">
                Replay window (seconds)
              </label>
              <input
                id="swh-tolerance"
                type="number"
                inputMode="numeric"
                min={0}
                max={MAX_TOLERANCE_SECONDS}
                step={1}
                value={toleranceInput}
                onChange={(event) => setToleranceInput(event.target.value)}
                className="ph-no-capture h-9 w-full min-w-0 rounded-md border border-border-default bg-canvas px-2 font-mono text-xs tabular-nums text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                data-ph-no-capture
              />
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <label htmlFor="swh-now" className="text-[11px] font-medium text-ink-muted">
                Simulated now (optional)
              </label>
              <input
                id="swh-now"
                type="text"
                inputMode="numeric"
                value={nowInput}
                onChange={(event) => setNowInput(event.target.value)}
                spellCheck={false}
                autoComplete="off"
                placeholder="Leave empty for real clock"
                className="ph-no-capture h-9 w-full min-w-0 rounded-md border border-border-default bg-canvas px-2 font-mono text-xs tabular-nums text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                data-ph-no-capture
              />
            </div>
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="swh-url" className="text-[11px] font-medium text-ink-muted">
              Endpoint URL (for the cURL replay command only)
            </label>
            <input
              id="swh-url"
              type="url"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              spellCheck={false}
              autoComplete="off"
              placeholder={DEFAULT_WEBHOOK_URL}
              className="ph-no-capture h-9 w-full min-w-0 rounded-md border border-border-default bg-canvas px-2 font-mono text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              data-ph-no-capture
            />
          </div>
          <p className="text-[11px] leading-relaxed text-ink-muted">
            Default window is ±300 seconds, the Standard Webhooks recommendation. Set a simulated
            now to test stale deliveries, future clock skew, or the exact boundary.
          </p>
        </div>
      </div>

      <div className="flex min-w-0 flex-col gap-3">
        <output
          className="ph-no-capture flex min-w-0 flex-col gap-3 rounded-md border border-border-default bg-subtle p-3 text-xs text-ink"
          data-ph-no-capture
        >
          {result ? (
            <>
              <div
                className={`flex min-w-0 items-start gap-2 rounded-md border px-2.5 py-2 ${statusClasses(result.status)}`}
              >
                <StatusIcon status={result.status} />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{statusLabel(result.status)}</p>
                  <p className="mt-0.5 break-words leading-relaxed">{result.message}</p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <div className="min-w-0 rounded border border-border-default bg-surface px-2.5 py-2">
                  <p className="flex items-center gap-1 text-[10px] uppercase tracking-wide text-ink-muted">
                    <KeyRound size={11} strokeWidth={1.75} />
                    Matched keys
                  </p>
                  <p className="mt-0.5 font-mono text-base tabular-nums text-ink">
                    {result.matched
                      ? result.secrets
                          .filter((secret) => secret.matchedSignatureIndexes.length > 0)
                          .map((secret) => `#${secret.index + 1}`)
                          .join(", ")
                      : "None"}
                  </p>
                  <p className="mt-0.5 truncate text-[10px] text-ink-muted">
                    {result.rotationMatched
                      ? "Rotation match on an older key"
                      : `${result.secrets.length} trusted key${result.secrets.length === 1 ? "" : "s"}`}
                  </p>
                </div>
                <div className="min-w-0 rounded border border-border-default bg-surface px-2.5 py-2">
                  <p className="flex items-center gap-1 text-[10px] uppercase tracking-wide text-ink-muted">
                    <Clock size={11} strokeWidth={1.75} />
                    Timestamp age
                  </p>
                  <p className="mt-0.5 font-mono text-base tabular-nums text-ink">
                    {formatAge(result.replay.ageSeconds)}
                  </p>
                  <p className="mt-0.5 truncate text-[10px] text-ink-muted">
                    Window ±{result.replay.toleranceSeconds.toLocaleString("en-US")}s
                    {result.replay.boundary ? ` · ${result.replay.boundary}` : ""}
                  </p>
                </div>
                <div className="min-w-0 rounded border border-border-default bg-surface px-2.5 py-2">
                  <p className="flex items-center gap-1 text-[10px] uppercase tracking-wide text-ink-muted">
                    <FileCode2 size={11} strokeWidth={1.75} />
                    Signed bytes
                  </p>
                  <p className="mt-0.5 font-mono text-base tabular-nums text-ink">
                    {result.signedBytes.toLocaleString("en-US")}
                  </p>
                  <p className="mt-0.5 truncate text-[10px] text-ink-muted">
                    webhook-id.timestamp.body
                  </p>
                </div>
              </div>

              {result.signatures.length > 0 && (
                <div className="min-w-0 overflow-x-auto rounded-md border border-border-default">
                  <table className="w-full min-w-[440px] border-collapse text-left text-[11px]">
                    <thead className="bg-subtle text-ink-muted">
                      <tr>
                        <th scope="col" className="px-2.5 py-1.5 font-medium">
                          Signature
                        </th>
                        <th scope="col" className="px-2.5 py-1.5 font-medium">
                          Version
                        </th>
                        <th scope="col" className="px-2.5 py-1.5 font-medium">
                          Match
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.signatures.map((entry) => (
                        <tr key={entry.index} className="border-t border-border-default align-top">
                          <td className="px-2.5 py-1.5 font-mono text-ink">
                            #{entry.index + 1} {shortSignature(entry.signature)}
                          </td>
                          <td className="px-2.5 py-1.5 font-mono text-ink-muted">
                            {entry.version || "—"}
                          </td>
                          <td className="px-2.5 py-1.5 text-ink">
                            {entry.matchedSecretIndexes.length > 0 ? (
                              <span className="inline-flex items-center gap-1 text-success">
                                <CheckCircle2 size={12} strokeWidth={1.75} />
                                key{" "}
                                {entry.matchedSecretIndexes
                                  .map((index) => `#${index + 1}`)
                                  .join(", ")}
                              </span>
                            ) : (
                              <span className="inline-flex items-start gap-1 text-ink-muted">
                                <XCircle size={12} strokeWidth={1.75} className="mt-0.5 shrink-0" />
                                <span className="break-words">{entry.note ?? "no match"}</span>
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {result.secrets.length > 0 && (
                <div className="flex min-w-0 flex-col gap-1.5 rounded-md border border-border-default bg-surface px-2.5 py-2">
                  <p className="flex items-center gap-1 text-[10px] uppercase tracking-wide text-ink-muted">
                    <KeyRound size={11} strokeWidth={1.75} />
                    Expected signature per trusted key
                  </p>
                  {result.secrets.map((secret) => (
                    <div
                      key={secret.index}
                      className="min-w-0 border-t border-border-default pt-1.5 first:border-t-0 first:pt-0"
                    >
                      <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
                        <span className="font-medium text-ink">{secret.label}</span>
                        {secret.validFormat ? (
                          <span className="text-ink-muted">
                            {secret.keyBytes} bytes
                            {secret.matchedSignatureIndexes.length > 0
                              ? ` · matched signature ${secret.matchedSignatureIndexes.map((index) => `#${index + 1}`).join(", ")}`
                              : " · no signature matched"}
                          </span>
                        ) : (
                          <span className="text-danger">invalid secret</span>
                        )}
                      </p>
                      {secret.expectedSignature ? (
                        <p className="mt-0.5 break-all font-mono text-[10px] leading-5 text-ink-muted">
                          {secret.expectedSignature}
                        </p>
                      ) : (
                        <p className="mt-0.5 break-words text-[11px] text-danger">{secret.error}</p>
                      )}
                      {secret.note && (
                        <p className="mt-0.5 break-words text-[10px] text-ink-muted">
                          {secret.note}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {result.notes.length > 0 && (
                <div className="flex min-w-0 flex-col gap-1 rounded-md border border-border-default bg-surface px-2.5 py-2">
                  <p className="flex items-center gap-1 text-[10px] uppercase tracking-wide text-ink-muted">
                    <Info size={11} strokeWidth={1.75} />
                    Notes
                  </p>
                  <ul className="flex list-disc flex-col gap-1 pl-4 text-[11px] leading-relaxed text-ink-muted">
                    {result.notes.map((note) => (
                      <li key={note} className="break-words">
                        {note}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {result.body && (
                <div className="flex min-w-0 flex-col gap-1 rounded-md border border-border-default bg-surface px-2.5 py-2">
                  <p className="flex items-center gap-1 text-[10px] uppercase tracking-wide text-ink-muted">
                    <FileCode2 size={11} strokeWidth={1.75} />
                    Raw body diagnostics
                  </p>
                  <p className="break-all font-mono text-[10px] leading-5 text-ink-muted">
                    {result.body.bytes.toLocaleString("en-US")} bytes · sha256{" "}
                    {result.body.sha256.slice(0, 24)}…
                  </p>
                  <p className="text-[11px] leading-relaxed text-ink">
                    {result.body.validJson
                      ? result.body.reserializedMatches
                        ? "JSON round-trip keeps the same bytes."
                        : `JSON round-trip changes the signed bytes at character ${result.body.firstDifferenceIndex}.`
                      : "Body is not JSON; it is signed byte for byte."}
                  </p>
                  {result.body.hints.length > 0 && (
                    <ul className="flex list-disc flex-col gap-1 pl-4 text-[11px] leading-relaxed text-ink-muted">
                      {result.body.hints.map((hint) => (
                        <li key={hint} className="break-words">
                          {hint}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </>
          ) : (
            <span className="flex items-start gap-2 text-ink-muted">
              <Info size={14} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />
              <span>
                Paste the webhook headers, raw body, and a whsec_ secret, or click Load Example to
                verify a dual-signed Standard Webhooks delivery with key rotation.
              </span>
            </span>
          )}
        </output>

        {result && (
          <div
            className="ph-no-capture flex min-w-0 flex-col gap-2 rounded-md border border-border-default bg-surface p-3"
            data-ph-no-capture
          >
            <div className="flex min-w-0 items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 text-[11px] font-medium text-ink">
                <Terminal size={13} strokeWidth={1.75} className="text-accent" />
                cURL replay command
              </p>
              <button
                type="button"
                onClick={handleCopyCurl}
                disabled={!curlCommand}
                className="inline-flex h-7 shrink-0 items-center gap-1 rounded border border-border-default bg-canvas px-2 text-[11px] font-medium text-ink transition-colors hover:border-accent disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                {copiedCurl ? (
                  <Check size={12} strokeWidth={1.75} className="text-success" />
                ) : (
                  <Copy size={12} strokeWidth={1.75} />
                )}
                {copiedCurl ? "Copied" : "Copy cURL"}
              </button>
            </div>
            {curlResult?.ok ? (
              <pre className="max-h-64 min-w-0 overflow-auto whitespace-pre-wrap break-all rounded border border-border-default bg-subtle p-2.5 font-mono text-[11px] leading-5 text-ink">
                {curlCommand}
              </pre>
            ) : (
              <p className="break-words text-[11px] leading-relaxed text-danger">
                {curlResult?.error ??
                  "Add a webhook-id, timestamp, and signature to build a cURL command."}
              </p>
            )}
            <p className="text-[11px] leading-relaxed text-ink-muted">
              The command uses --data-binary so whitespace in the raw body is preserved.
            </p>
          </div>
        )}

        <div className="flex min-h-6 items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tool-output" className="font-medium text-ink">
            Verification report
          </label>
          <span className="font-mono text-[10px]">v1 HMAC-SHA256</span>
        </div>
        <textarea
          id="tool-output"
          readOnly
          value={outputText}
          spellCheck={false}
          placeholder="Load the example or paste a Standard Webhooks delivery to see the verdict, per-key expected signatures, replay window math, raw-body diagnostics, and a cURL command."
          className="ph-no-capture min-h-[320px] w-full min-w-0 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          data-ph-no-capture
        />

        <p className="text-[11px] leading-relaxed text-ink-muted">
          Math follows the Standard Webhooks spec: Base64-decode the key after whsec_, compute
          HMAC-SHA256 over webhook-id + "." + webhook-timestamp + "." + raw body, compare in
          constant time, and reject timestamps outside the replay window. v2a ed25519 signatures are
          listed but not verified in the browser.
        </p>
      </div>
    </ToolWorkspace>
  );
}
