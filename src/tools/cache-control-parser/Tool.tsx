import { AlertTriangle, Clock, Globe, Info, Smartphone, Timer, XCircle } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  analyzeCacheControl,
  buildReport,
  describeDirective,
  HEADER_PRESETS,
  humanizeSeconds,
  SAMPLE_AGE_SECONDS,
  SAMPLE_HEADER,
} from "./logic";
import { meta } from "./meta";

function lifetimeLabel(seconds: number | null, stored: boolean): string {
  if (!stored) return "not stored";
  if (seconds === null) return "heuristic";
  return humanizeSeconds(seconds);
}

function issueStyles(level: "error" | "warning" | "info"): string {
  if (level === "error") return "border-danger/30 bg-danger/10 text-danger";
  if (level === "warning") return "border-accent/30 bg-accent/5 text-ink";
  return "border-border-default bg-subtle text-ink-muted";
}

function IssueIcon({ level }: { level: "error" | "warning" | "info" }) {
  if (level === "error")
    return <XCircle size={13} strokeWidth={1.75} className="mt-0.5 shrink-0" />;
  if (level === "warning") {
    return <AlertTriangle size={13} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />;
  }
  return <Info size={13} strokeWidth={1.75} className="mt-0.5 shrink-0" />;
}

export default function Tool() {
  const [header, setHeader] = useState("");
  const [cdnHeader, setCdnHeader] = useState("");
  const [ageInput, setAgeInput] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      setHeader(chained.trim());
      return;
    }
    decodeStateFromHash<{ header?: string; cdnHeader?: string; age?: string }>().then(
      (restored) => {
        if (!restored) return;
        if (restored.header) setHeader(restored.header);
        if (restored.cdnHeader) setCdnHeader(restored.cdnHeader);
        if (restored.age) setAgeInput(restored.age);
      },
    );
  }, []);

  const ageSeconds = useMemo(() => {
    const value = Number(ageInput.trim() === "" ? 0 : ageInput);
    return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
  }, [ageInput]);

  const analysis = useMemo(
    () => analyzeCacheControl({ header, cdnHeader, ageSeconds }),
    [header, cdnHeader, ageSeconds],
  );

  const outputText = useMemo(
    () => (header.trim() ? buildReport(analysis) : ""),
    [analysis, header],
  );

  const { freshness } = analysis;
  const handleClear = () => {
    setHeader("");
    setCdnHeader("");
    setAgeInput("");
    setError(null);
  };

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Parse header"
      outputText={outputText}
      error={error}
      chainTargets={meta.chainTargets}
      onRun={() => {
        if (!header.trim()) {
          setError("Paste a Cache-Control value first, or click Load Example.");
          return;
        }
        setError(null);
      }}
      onLoadExample={() => {
        setHeader(SAMPLE_HEADER);
        setAgeInput(String(SAMPLE_AGE_SECONDS));
        setCdnHeader("");
        setError(null);
      }}
      onClear={handleClear}
      onShareState={async () => encodeStateToHash({ header, cdnHeader, age: ageInput })}
    >
      <div className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-ink">Header presets</span>
          <div className="flex flex-wrap gap-1.5">
            {HEADER_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                title={preset.description}
                onClick={() => {
                  setHeader(preset.header);
                  setError(null);
                }}
                className="inline-flex h-7 items-center rounded-md border border-border-default bg-surface px-2 text-[11px] font-medium text-ink transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
            <label htmlFor="cache-control-header" className="font-medium text-ink">
              Cache-Control header value
            </label>
            <span className="font-mono text-[11px] tabular-nums">{header.length} chars</span>
          </div>
          <textarea
            id="cache-control-header"
            value={header}
            onChange={(e) => setHeader(e.target.value)}
            spellCheck={false}
            rows={4}
            placeholder="public, max-age=300, s-maxage=3600, stale-while-revalidate=600"
            className="ph-no-capture min-h-[104px] w-full resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[13px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            data-ph-no-capture
          />
          <p className="text-[11px] leading-relaxed text-ink-muted">
            Paste only the header value, without the <code>Cache-Control:</code> prefix. Comma
            splitting ignores commas inside quoted field lists.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-2">
            <label
              htmlFor="cache-age"
              className="flex items-center gap-1.5 text-xs font-medium text-ink"
            >
              <Clock size={13} strokeWidth={1.75} className="text-accent" />
              Age header (optional)
            </label>
            <input
              id="cache-age"
              inputMode="numeric"
              value={ageInput}
              onChange={(e) => setAgeInput(e.target.value)}
              placeholder="0"
              className="ph-no-capture h-9 w-full rounded-md border border-border-default bg-canvas px-3 font-mono text-[13px] text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              data-ph-no-capture
            />
            <p className="text-[11px] leading-relaxed text-ink-muted">
              Seconds a CDN reports in <code>Age</code>. They are subtracted from the lifetime.
            </p>
          </div>

          <div className="flex min-w-0 flex-col gap-2">
            <label
              htmlFor="cdn-header"
              className="flex items-center gap-1.5 text-xs font-medium text-ink"
            >
              <Globe size={13} strokeWidth={1.75} className="text-accent" />
              CDN-Cache-Control (optional)
            </label>
            <input
              id="cdn-header"
              value={cdnHeader}
              onChange={(e) => setCdnHeader(e.target.value)}
              spellCheck={false}
              placeholder="max-age=3600, stale-while-revalidate=600"
              className="ph-no-capture h-9 w-full rounded-md border border-border-default bg-canvas px-3 font-mono text-[13px] text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              data-ph-no-capture
            />
            <p className="text-[11px] leading-relaxed text-ink-muted">
              Governs shared caches only. Surrogate-Control outranks it where supported.
            </p>
          </div>
        </div>

        <div
          className="ph-no-capture rounded-md border border-border-default bg-surface p-3"
          data-ph-no-capture
        >
          <p className="flex items-center gap-1.5 text-xs font-medium text-ink">
            <Info size={13} strokeWidth={1.75} className="text-accent" />
            Precedence used here
          </p>
          <ul className="mt-1.5 space-y-1 text-[11px] leading-relaxed text-ink-muted">
            <li>1. no-store beats every lifetime and every other cache directive.</li>
            <li>2. s-maxage beats max-age for shared caches; browsers keep max-age.</li>
            <li>3. A CDN header beats Cache-Control at the edge, never in the browser.</li>
          </ul>
        </div>
      </div>

      <div className="flex min-w-0 flex-col gap-3">
        <output
          className="ph-no-capture flex items-start gap-2 rounded-md border border-border-default bg-subtle px-3 py-2.5 text-xs text-ink"
          data-ph-no-capture
        >
          <ShieldIcon />
          <span className="min-w-0">
            <span className="block font-medium">
              {header.trim() ? "What a cache will do" : "Waiting for a header value"}
            </span>
            <span className="mt-0.5 block leading-relaxed text-ink-muted">
              {header.trim()
                ? analysis.summary
                : "Paste a header or load an example to see the browser and shared-cache behavior."}
            </span>
          </span>
        </output>

        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-md border border-border-default bg-surface p-2.5">
            <p className="flex items-center gap-1 text-[11px] text-ink-muted">
              <Smartphone size={12} strokeWidth={1.75} />
              Browser TTL
            </p>
            <p className="mt-0.5 font-mono text-sm tabular-nums text-ink">
              {lifetimeLabel(freshness.browserLifetimeSeconds, freshness.storedInBrowser)}
            </p>
          </div>
          <div className="rounded-md border border-border-default bg-surface p-2.5">
            <p className="flex items-center gap-1 text-[11px] text-ink-muted">
              <Globe size={12} strokeWidth={1.75} />
              Shared TTL
            </p>
            <p className="mt-0.5 font-mono text-sm tabular-nums text-ink">
              {lifetimeLabel(freshness.sharedLifetimeSeconds, freshness.storedInSharedCache)}
            </p>
          </div>
          <div className="rounded-md border border-border-default bg-surface p-2.5">
            <p className="flex items-center gap-1 text-[11px] text-ink-muted">
              <Timer size={12} strokeWidth={1.75} />
              Left at edge
            </p>
            <p className="mt-0.5 font-mono text-sm tabular-nums text-ink">
              {freshness.storedInSharedCache
                ? lifetimeLabel(freshness.sharedRemainingSeconds, true)
                : "not stored"}
            </p>
          </div>
          <div className="rounded-md border border-border-default bg-surface p-2.5">
            <p className="flex items-center gap-1 text-[11px] text-ink-muted">
              <Clock size={12} strokeWidth={1.75} />
              Age counted
            </p>
            <p className="mt-0.5 font-mono text-sm tabular-nums text-ink">
              {freshness.ageSeconds}s
            </p>
          </div>
        </div>

        {analysis.directives.length > 0 && (
          <div className="min-w-0 overflow-x-auto rounded-md border border-border-default">
            <table className="w-full min-w-[420px] border-collapse text-left text-[11px]">
              <thead className="bg-subtle text-ink-muted">
                <tr>
                  <th scope="col" className="px-2.5 py-1.5 font-medium">
                    Directive
                  </th>
                  <th scope="col" className="px-2.5 py-1.5 font-medium">
                    Value
                  </th>
                  <th scope="col" className="px-2.5 py-1.5 font-medium">
                    Meaning
                  </th>
                </tr>
              </thead>
              <tbody>
                {analysis.directives.map((directive) => (
                  <tr
                    key={`${directive.name}-${directive.index}`}
                    className="border-t border-border-default align-top"
                  >
                    <td className="whitespace-nowrap px-2.5 py-1.5 font-mono text-ink">
                      {directive.name}
                      {directive.duplicate && (
                        <span className="ml-1 text-[10px] text-danger">dup</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-1.5 font-mono tabular-nums text-ink-muted">
                      {directive.seconds !== null
                        ? `${directive.seconds}s`
                        : directive.value === null
                          ? "—"
                          : directive.value}
                    </td>
                    <td className="px-2.5 py-1.5 leading-relaxed text-ink-muted">
                      {describeDirective(directive.name)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {analysis.issues.length > 0 && (
          <div className="flex max-h-52 flex-col gap-1.5 overflow-y-auto">
            {analysis.issues.map((issue) => (
              <div
                key={`${issue.code}-${issue.level}-${issue.message}`}
                className={`flex items-start gap-1.5 rounded-md border px-2.5 py-1.5 text-[11px] leading-relaxed ${issueStyles(issue.level)}`}
              >
                <IssueIcon level={issue.level} />
                <span className="min-w-0">{issue.message}</span>
              </div>
            ))}
          </div>
        )}

        {analysis.notes.length > 0 && (
          <ul className="space-y-1 rounded-md border border-border-default bg-surface p-2.5 text-[11px] leading-relaxed text-ink-muted">
            {analysis.notes.map((note) => (
              <li key={note} className="flex gap-1.5">
                <span className="mt-1.5 block h-1 w-1 shrink-0 rounded-full bg-accent" />
                <span className="min-w-0">{note}</span>
              </li>
            ))}
          </ul>
        )}

        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tool-output" className="font-medium text-ink">
            Parse report (JSON)
          </label>
          {analysis.normalizedHeader && (
            <span className="break-all font-mono text-[10px]">{analysis.normalizedHeader}</span>
          )}
        </div>

        <textarea
          id="tool-output"
          readOnly
          value={outputText}
          spellCheck={false}
          placeholder="Parsed directives, lifetimes, and issues appear here..."
          className="ph-no-capture min-h-[220px] w-full resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          data-ph-no-capture
        />
      </div>
    </ToolWorkspace>
  );
}

function ShieldIcon() {
  return (
    <span className="mt-0.5 shrink-0 rounded bg-accent/10 p-1 text-accent">
      <Globe size={12} strokeWidth={1.75} />
    </span>
  );
}
