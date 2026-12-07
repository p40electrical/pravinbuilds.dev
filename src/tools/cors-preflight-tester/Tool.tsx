import { ToolWorkspace } from "@/components/ToolWorkspace";
import { decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import { AlertTriangle, Check, CheckCircle2, Copy, Info, Wand2, XCircle } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  type CheckStatus,
  type CorsInput,
  type CorsSimulation,
  EMPTY_CORS_INPUT,
  type FixStack,
  SAMPLE_CORS_INPUT,
  buildFixSnippet,
  simulateCors,
} from "./logic";
import { meta } from "./meta";

type SharedState = Partial<CorsInput> & { stack?: FixStack };

const INPUT_CLASS =
  "h-9 w-full rounded-md border border-border-default bg-canvas px-3 text-sm text-ink placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const MONO_INPUT_CLASS =
  "ph-no-capture w-full resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[13px] leading-6 text-ink placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

const PHASES = [
  { id: "request", label: "Request" },
  { id: "preflight", label: "Preflight response (OPTIONS)" },
  { id: "actual", label: "Actual response" },
] as const;

const STACK_LABELS: Record<FixStack, string> = {
  express: "Express",
  spring: "Spring Boot",
  nginx: "Nginx",
};

function StatusIcon({ status }: { status: CheckStatus }) {
  if (status === "pass") {
    return <CheckCircle2 size={15} strokeWidth={1.75} className="mt-0.5 shrink-0 text-success" />;
  }
  if (status === "fail") {
    return <XCircle size={15} strokeWidth={1.75} className="mt-0.5 shrink-0 text-danger" />;
  }
  if (status === "warn") {
    return (
      <AlertTriangle size={15} strokeWidth={1.75} className="mt-0.5 shrink-0 text-ink-muted" />
    );
  }
  return <Info size={15} strokeWidth={1.75} className="mt-0.5 shrink-0 text-ink-muted" />;
}

function VerdictIcon({ simulation }: { simulation: CorsSimulation }) {
  if (simulation.verdict === "blocked") {
    return <XCircle size={18} strokeWidth={1.75} className="mt-0.5 shrink-0 text-danger" />;
  }
  if (simulation.verdict === "allowed") {
    return <CheckCircle2 size={18} strokeWidth={1.75} className="mt-0.5 shrink-0 text-success" />;
  }
  return <Info size={18} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />;
}

export default function Tool() {
  const [input, setInput] = useState<CorsInput>({ ...EMPTY_CORS_INPUT });
  const [stack, setStack] = useState<FixStack>("express");
  const [snippetCopied, setSnippetCopied] = useState(false);
  const resultRef = useRef<HTMLDivElement>(null);

  const update = (patch: Partial<CorsInput>) => {
    setInput((previous) => ({ ...previous, ...patch }));
  };

  useEffect(() => {
    let cancelled = false;
    decodeStateFromHash<SharedState>().then((restored) => {
      if (!restored || cancelled) return;
      const { stack: restoredStack, ...restoredInput } = restored;
      setInput((previous) => ({
        origin: restoredInput.origin ?? previous.origin,
        method: restoredInput.method ?? previous.method,
        url: restoredInput.url ?? previous.url,
        requestHeaders: restoredInput.requestHeaders ?? previous.requestHeaders,
        responseHeaders: restoredInput.responseHeaders ?? previous.responseHeaders,
        credentials: restoredInput.credentials ?? previous.credentials,
        preflightStatus: restoredInput.preflightStatus ?? previous.preflightStatus,
      }));
      if (restoredStack === "express" || restoredStack === "spring" || restoredStack === "nginx") {
        setStack(restoredStack);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const simulation = useMemo(() => {
    if (!input.origin.trim() || !input.method.trim()) return null;
    return simulateCors(input);
  }, [input]);

  const result = simulation?.ok ? simulation.data : null;
  const error = simulation && !simulation.ok ? simulation.error : null;
  const output = result?.report ?? "";
  const snippet = result ? buildFixSnippet(result, stack) : "";
  const passCount = result?.checks.filter((check) => check.status === "pass").length ?? 0;
  const failCount = result?.checks.filter((check) => check.status === "fail").length ?? 0;
  const warnCount = result?.checks.filter((check) => check.status === "warn").length ?? 0;

  const applyPassingHeaders = () => {
    if (!result) return;
    update({ responseHeaders: result.passingHeaders, preflightStatus: "204" });
  };

  const copySnippet = async () => {
    if (!snippet) return;
    try {
      await navigator.clipboard.writeText(snippet);
      setSnippetCopied(true);
      setTimeout(() => setSnippetCopied(false), 1500);
    } catch {
      setSnippetCopied(false);
    }
  };

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Run check"
      outputText={output}
      error={error}
      chainTargets={meta.chainTargets}
      onRun={() => {
        resultRef.current?.focus();
      }}
      onLoadExample={() => {
        setInput({ ...SAMPLE_CORS_INPUT });
      }}
      onClear={() => {
        setInput({ ...EMPTY_CORS_INPUT });
        setStack("express");
      }}
      onShareState={async () => encodeStateToHash({ ...input, stack })}
    >
      <div className="ph-no-capture flex min-w-0 flex-col gap-3" data-ph-no-capture>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="cors-origin" className="text-xs font-medium text-ink">
              Page origin
            </label>
            <input
              id="cors-origin"
              type="url"
              value={input.origin}
              onChange={(event) => update({ origin: event.target.value })}
              placeholder="https://app.example.com"
              autoComplete="off"
              spellCheck={false}
              className={INPUT_CLASS}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="cors-method" className="text-xs font-medium text-ink">
              Request method
            </label>
            <input
              id="cors-method"
              type="text"
              value={input.method}
              onChange={(event) => update({ method: event.target.value })}
              placeholder="PUT"
              list="cors-methods"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              className={`${INPUT_CLASS} font-mono uppercase`}
            />
            <datalist id="cors-methods">
              <option value="GET" />
              <option value="POST" />
              <option value="PUT" />
              <option value="PATCH" />
              <option value="DELETE" />
              <option value="HEAD" />
              <option value="OPTIONS" />
            </datalist>
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="cors-url" className="text-xs font-medium text-ink">
            Request URL <span className="font-normal text-ink-muted">(optional)</span>
          </label>
          <input
            id="cors-url"
            type="url"
            value={input.url}
            onChange={(event) => update({ url: event.target.value })}
            placeholder="https://api.example.com/v1/orders/42"
            autoComplete="off"
            spellCheck={false}
            className={INPUT_CLASS}
          />
          <p className="text-[11px] leading-relaxed text-ink-muted">
            Used to detect same-origin calls and in the copied report. It is never requested.
          </p>
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="cors-request-headers" className="text-xs font-medium text-ink">
            Request headers
          </label>
          <textarea
            id="cors-request-headers"
            value={input.requestHeaders}
            onChange={(event) => update({ requestHeaders: event.target.value })}
            spellCheck={false}
            placeholder={
              "Content-Type: application/json\nAuthorization: Bearer demo-token\nX-Request-Id: 9f2c1a"
            }
            className={`${MONO_INPUT_CLASS} min-h-[132px]`}
            data-ph-no-capture
          />
          <p className="text-[11px] leading-relaxed text-ink-muted">
            One <code className="font-mono">Name: value</code> per line. Do not add{" "}
            <code className="font-mono">Cookie</code>, <code className="font-mono">Origin</code>, or{" "}
            <code className="font-mono">Host</code>; the browser controls them.
          </p>
        </div>

        <label className="flex cursor-pointer items-start gap-2 rounded-md border border-border-default bg-subtle p-3 text-xs">
          <input
            type="checkbox"
            checked={input.credentials}
            onChange={(event) => update({ credentials: event.target.checked })}
            className="mt-0.5 accent-accent"
          />
          <span>
            <span className="font-medium text-ink">Credentials: include</span>
            <span className="mt-0.5 block text-ink-muted">
              Cookies, TLS client certificates, or auth entries. Enables the exact-origin and
              Allow-Credentials rules.
            </span>
          </span>
        </label>

        {result && (
          <p className="font-mono text-[11px] leading-5 text-ink-muted">
            {result.preflightRequired ? "PREFLIGHT" : "SIMPLE"} ·{" "}
            {result.unsafeHeaders.length === 0
              ? "no non-safelisted headers"
              : `${result.unsafeHeaders.length} non-safelisted header${result.unsafeHeaders.length === 1 ? "" : "s"}`}
            {result.preflightRequired ? ` · OPTIONS ${result.status}` : ""}
          </p>
        )}
      </div>

      <div className="ph-no-capture flex min-w-0 flex-col gap-3" data-ph-no-capture>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="cors-response-headers" className="text-xs font-medium text-ink">
            CORS response headers
          </label>
          <textarea
            id="cors-response-headers"
            value={input.responseHeaders}
            onChange={(event) => update({ responseHeaders: event.target.value })}
            spellCheck={false}
            placeholder={
              "Access-Control-Allow-Origin: https://app.example.com\nAccess-Control-Allow-Methods: PUT\nAccess-Control-Allow-Headers: content-type, authorization\nAccess-Control-Allow-Credentials: true"
            }
            className={`${MONO_INPUT_CLASS} min-h-[200px] sm:min-h-[248px]`}
            data-ph-no-capture
          />
          <p className="text-[11px] leading-relaxed text-ink-muted">
            Paste the headers from the <code className="font-mono">OPTIONS</code> response. The same
            block is checked against the actual response; if your server sends different headers,
            run the check again with those.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="cors-status" className="text-xs font-medium text-ink">
            OPTIONS status
          </label>
          <input
            id="cors-status"
            type="number"
            min={100}
            max={599}
            value={input.preflightStatus}
            onChange={(event) => update({ preflightStatus: event.target.value })}
            className="h-9 w-24 rounded-md border border-border-default bg-canvas px-3 font-mono text-sm tabular-nums text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          />
          <span className="text-[11px] text-ink-muted">Must be 2xx for the preflight to pass.</span>
        </div>

        <div className="rounded-md border border-border-default bg-subtle p-3 text-[11px] leading-relaxed text-ink-muted">
          <p className="flex items-center gap-1.5 font-medium text-ink">
            <Info size={14} strokeWidth={1.75} className="text-accent" />
            Simulated, not sent
          </p>
          <p className="mt-1">
            This page runs the Fetch Standard checks locally. It does not send an OPTIONS request,
            so the result describes what a browser would do with these headers.
          </p>
        </div>
      </div>

      {!simulation && (
        <div className="rounded-md border border-dashed border-border-default bg-subtle p-4 text-sm text-ink-muted lg:col-span-2">
          <p className="font-medium text-ink">Paste a request and the server response headers</p>
          <p className="mt-1 max-w-2xl">
            Enter the page origin and request method, then paste the{" "}
            <code className="font-mono text-xs">Access-Control-*</code> headers your server returns.
            The verdict updates as you type, or click Load Example for a failing credentials setup.
          </p>
        </div>
      )}

      {result && (
        <div
          ref={resultRef}
          tabIndex={-1}
          className="flex min-w-0 flex-col gap-3 focus:outline-none lg:col-span-2"
        >
          <div
            className={`rounded-md border p-4 ${
              result.verdict === "blocked"
                ? "border-danger/30 bg-danger/10"
                : result.verdict === "allowed"
                  ? "border-success/30 bg-success/10"
                  : "border-border-default bg-subtle"
            }`}
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex min-w-0 items-start gap-2">
                <VerdictIcon simulation={result} />
                <div className="min-w-0">
                  <output aria-live="polite" className="block text-sm font-semibold text-ink">
                    {result.headline}
                  </output>
                  <p className="mt-1 text-xs text-ink-muted">
                    {result.preflightRequired
                      ? "Checks the preflight and the actual response."
                      : result.verdict === "same-origin"
                        ? "The target URL shares the page's origin."
                        : "A simple request skips the preflight."}
                  </p>
                </div>
              </div>

              {result.verdict === "blocked" && (
                <button
                  type="button"
                  onClick={applyPassingHeaders}
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-border-default bg-surface px-2.5 text-xs font-medium text-ink transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <Wand2 size={14} strokeWidth={1.75} />
                  Apply passing headers
                </button>
              )}
            </div>

            {result.browserError && (
              <p className="mt-3 break-words rounded-md border border-border-default bg-surface p-2.5 font-mono text-[11px] leading-5 text-danger">
                <span className="font-sans font-medium text-ink">Browser-style error: </span>
                {result.browserError}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {PHASES.map((phase) => {
              const checks = result.checks.filter((check) => check.phase === phase.id);
              if (checks.length === 0) return null;
              return (
                <div
                  key={phase.id}
                  className="min-w-0 rounded-md border border-border-default bg-subtle p-3"
                >
                  <p className="text-xs font-medium text-ink">{phase.label}</p>
                  <ul className="mt-2 space-y-2.5">
                    {checks.map((check) => (
                      <li key={check.id} className="flex min-w-0 items-start gap-2">
                        <StatusIcon status={check.status} />
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-ink">{check.label}</p>
                          <p className="mt-0.5 break-words text-[11px] leading-relaxed text-ink-muted">
                            {check.detail}
                          </p>
                          {check.fix && (
                            <p className="mt-1 break-words font-mono text-[11px] leading-5 text-ink">
                              {check.fix}
                            </p>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="ph-no-capture flex min-w-0 flex-col gap-1.5 lg:col-span-2" data-ph-no-capture>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label htmlFor="tool-output" className="text-xs font-medium text-ink">
            Diagnostic report
          </label>
          {result && (
            <span className="font-mono text-[11px] tabular-nums text-ink-muted">
              {passCount} pass · {failCount} fail · {warnCount} warn
            </span>
          )}
        </div>
        <textarea
          id="tool-output"
          readOnly
          value={output}
          placeholder="The report appears here once the origin and method are filled in."
          spellCheck={false}
          className="ph-no-capture min-h-[220px] w-full resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[12px] leading-5 text-ink placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          data-ph-no-capture
        />
      </div>

      {result && (
        <div
          className="ph-no-capture min-w-0 rounded-md border border-border-default bg-subtle p-3 lg:col-span-2"
          data-ph-no-capture
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-medium text-ink">
                Server config for {STACK_LABELS[stack]}
              </p>
              <p className="mt-0.5 text-[11px] text-ink-muted">
                Generated from this request. Change the route path and add any other methods your
                API supports.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="cors-stack" className="sr-only">
                Server stack
              </label>
              <select
                id="cors-stack"
                value={stack}
                onChange={(event) => setStack(event.target.value as FixStack)}
                className="h-8 rounded-md border border-border-default bg-surface px-2 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <option value="express">Express</option>
                <option value="spring">Spring Boot</option>
                <option value="nginx">Nginx</option>
              </select>
              <button
                type="button"
                onClick={copySnippet}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border-default bg-surface px-2.5 text-xs font-medium text-ink transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                {snippetCopied ? (
                  <Check size={14} strokeWidth={1.75} className="text-success" />
                ) : (
                  <Copy size={14} strokeWidth={1.75} />
                )}
                {snippetCopied ? "Copied" : "Copy config"}
              </button>
            </div>
          </div>
          <pre className="mt-3 max-w-full overflow-x-auto rounded-md border border-border-default bg-canvas p-3 font-mono text-[11px] leading-5 text-ink">
            <code>{snippet}</code>
          </pre>
        </div>
      )}
    </ToolWorkspace>
  );
}
