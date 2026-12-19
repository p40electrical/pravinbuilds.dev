import { AlertTriangle, CheckCircle2, Clock } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  type ConversionResult,
  type ConversionStats,
  type ConversionWarning,
  convertDateToTemporal,
  DEFAULT_TIME_ZONE,
  isValidTimeZone,
  SAMPLE_INPUT,
  TIME_ZONE_SUGGESTIONS,
} from "./logic";
import { meta } from "./meta";
import type { TemporalWorkerResponse } from "./worker";

const WORKER_THRESHOLD_CHARS = 30_000;
const SHARE_HASH_LIMIT = 12_000;

interface ToolOptions {
  timeZone: string;
  annotate: boolean;
}

interface SharedState {
  input?: string;
  options?: Partial<ToolOptions>;
}

const DEFAULT_OPTIONS: ToolOptions = {
  timeZone: DEFAULT_TIME_ZONE,
  annotate: true,
};

function mergeSharedOptions(raw: Partial<ToolOptions> | undefined): ToolOptions {
  if (!raw || typeof raw !== "object") return DEFAULT_OPTIONS;
  return {
    timeZone: typeof raw.timeZone === "string" ? raw.timeZone : DEFAULT_OPTIONS.timeZone,
    annotate: typeof raw.annotate === "boolean" ? raw.annotate : DEFAULT_OPTIONS.annotate,
  };
}

function formatNumber(value: number): string {
  return value.toLocaleString("en-US");
}

export default function Tool() {
  const [input, setInput] = useState("");
  const [options, setOptions] = useState<ToolOptions>(DEFAULT_OPTIONS);
  const [output, setOutput] = useState("");
  const [warnings, setWarnings] = useState<ConversionWarning[]>([]);
  const [stats, setStats] = useState<ConversionStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isWorking, setIsWorking] = useState(false);

  const workerRef = useRef<Worker | null>(null);
  const requestIdRef = useRef(0);

  const applyResult = useCallback((result: ConversionResult) => {
    if (result.ok) {
      setOutput(result.code);
      setWarnings(result.warnings);
      setStats(result.stats);
      setError(null);
      return;
    }
    setOutput("");
    setWarnings([]);
    setStats(null);
    setError(
      result.line !== undefined && result.column !== undefined
        ? `${result.error} (line ${result.line}, column ${result.column})`
        : result.error,
    );
  }, []);

  const execute = useCallback(
    (value: string, nextOptions: ToolOptions) => {
      if (value.length > WORKER_THRESHOLD_CHARS && typeof Worker !== "undefined") {
        setIsWorking(true);
        const requestId = ++requestIdRef.current;
        if (!workerRef.current) {
          workerRef.current = new Worker(new URL("./worker.ts", import.meta.url), {
            type: "module",
          });
        }
        workerRef.current.onmessage = (event: MessageEvent<TemporalWorkerResponse>) => {
          if (event.data.id !== requestIdRef.current) return;
          setIsWorking(false);
          applyResult(event.data.result);
        };
        workerRef.current.onerror = () => {
          setIsWorking(false);
          applyResult(convertDateToTemporal(value, nextOptions));
        };
        workerRef.current.postMessage({ id: requestId, input: value, options: nextOptions });
        return;
      }

      requestIdRef.current += 1;
      setIsWorking(false);
      applyResult(convertDateToTemporal(value, nextOptions));
    },
    [applyResult],
  );

  useEffect(() => {
    return () => {
      workerRef.current?.terminate();
      workerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      setInput(chained);
      execute(chained, DEFAULT_OPTIONS);
      return;
    }
    decodeStateFromHash<SharedState>().then((restored) => {
      if (!restored) return;
      const nextOptions = mergeSharedOptions(restored.options);
      setOptions(nextOptions);
      if (typeof restored.input === "string") {
        setInput(restored.input);
        execute(restored.input, nextOptions);
      }
    });
  }, [execute]);

  const resetResult = useCallback(() => {
    requestIdRef.current += 1;
    setOutput("");
    setWarnings([]);
    setStats(null);
    setError(null);
    setIsWorking(false);
  }, []);

  const updateOption = <Key extends keyof ToolOptions>(key: Key, value: ToolOptions[Key]) => {
    const next = { ...options, [key]: value };
    setOptions(next);
    if (stats || error) execute(input, next);
  };

  const inputChars = useMemo(() => input.length, [input]);
  const trimmedZone = options.timeZone.trim();
  const zoneInvalid = trimmedZone !== "" && !isValidTimeZone(trimmedZone);

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel={isWorking ? "Converting..." : "Convert to Temporal"}
      outputText={output}
      error={error}
      onRun={() => execute(input, options)}
      onLoadExample={() => {
        setInput(SAMPLE_INPUT);
        execute(SAMPLE_INPUT, options);
      }}
      onClear={() => {
        setInput("");
        setOptions(DEFAULT_OPTIONS);
        resetResult();
      }}
      onShareState={
        input.length <= SHARE_HASH_LIMIT
          ? async () => encodeStateToHash({ input, options })
          : undefined
      }
    >
      <div className="flex min-w-0 flex-wrap items-end gap-3 rounded-md border border-border-default bg-subtle px-3 py-2.5 lg:col-span-2">
        <div className="flex min-w-0 flex-1 basis-56 flex-col gap-1">
          <label htmlFor="tz-input" className="text-[11px] font-medium text-ink">
            Time zone for implicit local-time rewrites
          </label>
          <input
            id="tz-input"
            list="tz-suggestions"
            value={options.timeZone}
            onChange={(event) => updateOption("timeZone", event.target.value)}
            placeholder="UTC"
            spellCheck={false}
            autoComplete="off"
            aria-invalid={zoneInvalid || undefined}
            data-ph-no-capture
            className={`ph-no-capture h-8 w-full rounded-md border bg-canvas px-2.5 font-mono text-xs text-ink placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
              zoneInvalid ? "border-danger" : "border-border-default"
            }`}
          />
          <datalist id="tz-suggestions">
            {TIME_ZONE_SUGGESTIONS.map((zone) => (
              <option key={zone} value={zone} />
            ))}
          </datalist>
          {zoneInvalid ? (
            <p role="alert" className="text-[11px] leading-relaxed text-danger">
              Unknown IANA time zone. Use a name such as UTC, Europe/London, or America/New_York.
            </p>
          ) : (
            <p className="text-[11px] leading-relaxed text-ink-muted">
              IANA zone used where Date or moment relied on the runtime local zone. Use{" "}
              <code className="font-mono">Temporal.Now.timeZoneId()</code> at runtime for the device
              zone.
            </p>
          )}
        </div>
        <label className="inline-flex h-8 cursor-pointer select-none items-center gap-2 text-xs text-ink">
          <input
            type="checkbox"
            checked={options.annotate}
            onChange={(event) => updateOption("annotate", event.target.checked)}
            className="h-3.5 w-3.5 accent-accent"
          />
          Annotate rewritten lines
        </label>
      </div>

      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="date-temporal-input" className="font-medium text-ink">
            Legacy Date / moment.js input
          </label>
          <span className="font-mono tabular-nums">{formatNumber(inputChars)} chars</span>
        </div>
        <textarea
          id="date-temporal-input"
          value={input}
          onChange={(event) => setInput(event.target.value)}
          spellCheck={false}
          data-ph-no-capture
          placeholder='Paste JavaScript or TypeScript such as new Date(), moment().add(1, "days"), or d.getMonth()...'
          className="ph-no-capture min-h-[22rem] w-full resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-xs leading-relaxed text-ink placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        />
      </div>

      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tool-output" className="font-medium text-ink">
            Temporal code
          </label>
          <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
            <Clock size={13} strokeWidth={1.75} />
            {stats
              ? `${formatNumber(stats.changedLines)}/${formatNumber(stats.lines)} lines rewritten`
              : isWorking
                ? "Converting..."
                : "0 lines rewritten"}
          </span>
        </div>
        <textarea
          id="tool-output"
          readOnly
          value={output}
          spellCheck={false}
          aria-busy={isWorking}
          data-ph-no-capture
          placeholder="Converted Temporal code appears here. Warnings flag any lines that still need manual review."
          className="ph-no-capture min-h-[22rem] w-full resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-xs leading-relaxed text-ink placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        />
      </div>

      {stats && (
        <div
          data-ph-no-capture
          className="ph-no-capture flex min-w-0 flex-col gap-2 rounded-md border border-border-default bg-subtle p-3 lg:col-span-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-medium text-ink">
              <AlertTriangle size={14} strokeWidth={1.75} className="text-accent" />
              Pitfalls and manual checks
            </div>
            <span className="font-mono text-[11px] tabular-nums text-ink-muted">
              {formatNumber(stats.dateRewrites)} Date · {formatNumber(stats.momentRewrites)} moment
              · {formatNumber(stats.temporalUses)} Temporal · {formatNumber(stats.warningCount)}{" "}
              warning{stats.warningCount === 1 ? "" : "s"}
            </span>
          </div>

          {warnings.length === 0 ? (
            <p className="flex items-start gap-1.5 text-xs leading-relaxed text-ink-muted">
              <CheckCircle2 size={14} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />
              <span>
                No compatibility warnings. Temporal values are immutable and months are 1-12; check
                callers that relied on mutation or getMonth() numbering.
              </span>
            </p>
          ) : (
            <>
              <ul className="flex max-h-72 flex-col gap-1.5 overflow-y-auto pr-1">
                {warnings.map((warning) => (
                  <li
                    key={`${warning.line}:${warning.column}:${warning.code}:${warning.message}`}
                    className="flex min-w-0 flex-col gap-1 rounded border border-border-default bg-surface px-2.5 py-2"
                  >
                    <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] tabular-nums">
                      <span className="rounded bg-subtle px-1.5 py-0.5 text-ink">
                        L{warning.line}:C{warning.column}
                      </span>
                      <span className="rounded bg-subtle px-1.5 py-0.5 text-ink-muted">
                        {warning.code}
                      </span>
                    </div>
                    <p className="min-w-0 break-words text-xs leading-relaxed text-ink-muted">
                      {warning.message}
                    </p>
                  </li>
                ))}
              </ul>
              {stats.warningCount > warnings.length && (
                <p className="text-[11px] text-ink-muted">
                  Showing the first {formatNumber(warnings.length)} of{" "}
                  {formatNumber(stats.warningCount)} warnings.
                </p>
              )}
            </>
          )}
        </div>
      )}
    </ToolWorkspace>
  );
}
