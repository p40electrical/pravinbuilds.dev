import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Clock,
  Globe2,
  Repeat,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  type AnalyzeCronResult,
  analyzeCron,
  type CronRepeat,
  DEFAULT_COMPARE_TIME_ZONE,
  DEFAULT_SCHEDULE_TIME_ZONE,
  type GenerateCronResult,
  generateCronFromLocalTime,
  MAX_EXPRESSION_LENGTH,
  parseLocalTimeInput,
  REPEAT_VALUES,
  SAMPLE_STATE,
  TIME_ZONE_SUGGESTIONS,
} from "./logic";
import { meta } from "./meta";

const REPEAT_LABELS: Record<CronRepeat, string> = {
  daily: "Every day",
  weekdays: "Weekdays (Mon-Fri)",
  sunday: "Every Sunday",
  monday: "Every Monday",
  tuesday: "Every Tuesday",
  wednesday: "Every Wednesday",
  thursday: "Every Thursday",
  friday: "Every Friday",
  saturday: "Every Saturday",
};

interface SharedGeneratorState {
  localTime?: string;
  timeZone?: string;
  repeat?: string;
  targetTimeZone?: string;
}

interface SharedState {
  expression?: string;
  scheduleTimeZone?: string;
  compareTimeZone?: string;
  from?: string;
  generator?: SharedGeneratorState;
}

const DEFAULT_GENERATOR = {
  localTime: "02:00",
  timeZone: DEFAULT_COMPARE_TIME_ZONE,
  repeat: "daily" as CronRepeat,
  targetTimeZone: "UTC",
};

function isRepeat(value: string): value is CronRepeat {
  return (REPEAT_VALUES as readonly string[]).includes(value);
}

function runKindText(kind: string): string {
  if (kind === "repeated-first") return "Repeated: first occurrence (DST)";
  if (kind === "repeated-second") return "Repeated: second occurrence (standard)";
  return "Normal";
}

export default function Tool() {
  const [expression, setExpression] = useState("");
  const [scheduleTimeZone, setScheduleTimeZone] = useState(DEFAULT_SCHEDULE_TIME_ZONE);
  const [compareTimeZone, setCompareTimeZone] = useState(DEFAULT_COMPARE_TIME_ZONE);
  const [from, setFrom] = useState("");
  const [referenceNow, setReferenceNow] = useState(() => Date.now());

  const [genTime, setGenTime] = useState(DEFAULT_GENERATOR.localTime);
  const [genZone, setGenZone] = useState(DEFAULT_GENERATOR.timeZone);
  const [genRepeat, setGenRepeat] = useState<CronRepeat>(DEFAULT_GENERATOR.repeat);
  const [genTarget, setGenTarget] = useState(DEFAULT_GENERATOR.targetTimeZone);

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      setExpression(chained.slice(0, MAX_EXPRESSION_LENGTH));
      setReferenceNow(Date.now());
      return;
    }
    let active = true;
    decodeStateFromHash<SharedState>().then((restored) => {
      if (!active || !restored || typeof restored !== "object") return;
      if (typeof restored.expression === "string") {
        setExpression(restored.expression.slice(0, MAX_EXPRESSION_LENGTH));
      }
      if (typeof restored.scheduleTimeZone === "string") {
        setScheduleTimeZone(restored.scheduleTimeZone.slice(0, 64));
      }
      if (typeof restored.compareTimeZone === "string") {
        setCompareTimeZone(restored.compareTimeZone.slice(0, 64));
      }
      if (typeof restored.from === "string") setFrom(restored.from.slice(0, 40));
      const generator = restored.generator;
      if (generator && typeof generator === "object") {
        if (typeof generator.localTime === "string") setGenTime(generator.localTime.slice(0, 5));
        if (typeof generator.timeZone === "string") setGenZone(generator.timeZone.slice(0, 64));
        if (typeof generator.repeat === "string" && isRepeat(generator.repeat)) {
          setGenRepeat(generator.repeat);
        }
        if (typeof generator.targetTimeZone === "string") {
          setGenTarget(generator.targetTimeZone.slice(0, 64));
        }
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const trimmedExpression = expression.trim();
  const analysis = useMemo<AnalyzeCronResult | null>(() => {
    if (!trimmedExpression) return null;
    return analyzeCron(trimmedExpression, {
      scheduleTimeZone,
      compareTimeZone,
      from,
      nowMs: referenceNow,
    });
  }, [trimmedExpression, scheduleTimeZone, compareTimeZone, from, referenceNow]);

  const outputText = analysis && analysis.ok ? analysis.report : "";
  const error =
    analysis && !analysis.ok
      ? analysis.column !== undefined
        ? `${analysis.error} (column ${analysis.column})`
        : analysis.error
      : null;

  const generated = useMemo<GenerateCronResult | null>(() => {
    const time = parseLocalTimeInput(genTime);
    if (!time.ok) return time;
    return generateCronFromLocalTime({
      hour: time.hour,
      minute: time.minute,
      timeZone: genZone,
      repeat: genRepeat,
      targetTimeZone: genTarget,
      referenceMs: referenceNow,
    });
  }, [genTime, genZone, genRepeat, genTarget, referenceNow]);

  const shareState = useCallback(
    async () =>
      encodeStateToHash<SharedState>({
        expression,
        scheduleTimeZone,
        compareTimeZone,
        from,
        generator: {
          localTime: genTime,
          timeZone: genZone,
          repeat: genRepeat,
          targetTimeZone: genTarget,
        },
      }),
    [expression, scheduleTimeZone, compareTimeZone, from, genTime, genZone, genRepeat, genTarget],
  );

  const applyGeneratedSchedule = () => {
    if (!generated?.ok) return;
    setExpression(generated.expression);
    setScheduleTimeZone(generated.targetTimeZone);
    setFrom("");
    setReferenceNow(Date.now());
  };

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Explain schedule"
      outputText={outputText}
      error={error}
      onRun={() => setReferenceNow(Date.now())}
      onLoadExample={() => {
        setExpression(SAMPLE_STATE.expression);
        setScheduleTimeZone(SAMPLE_STATE.scheduleTimeZone);
        setCompareTimeZone(SAMPLE_STATE.compareTimeZone);
        setFrom(SAMPLE_STATE.from);
        setReferenceNow(Date.now());
      }}
      onClear={() => {
        setExpression("");
        setScheduleTimeZone(DEFAULT_SCHEDULE_TIME_ZONE);
        setCompareTimeZone(DEFAULT_COMPARE_TIME_ZONE);
        setFrom("");
        setGenTime(DEFAULT_GENERATOR.localTime);
        setGenZone(DEFAULT_GENERATOR.timeZone);
        setGenRepeat(DEFAULT_GENERATOR.repeat);
        setGenTarget(DEFAULT_GENERATOR.targetTimeZone);
        setReferenceNow(Date.now());
      }}
      onShareState={shareState}
    >
      <div className="flex min-w-0 flex-col gap-3 rounded-md border border-border-default bg-subtle px-3 py-3 lg:col-span-2">
        <div className="flex min-w-0 flex-wrap items-end gap-3">
          <div className="flex min-w-0 flex-1 basis-44 flex-col gap-1">
            <label htmlFor="schedule-tz-input" className="text-[11px] font-medium text-ink">
              Schedule time zone
            </label>
            <input
              id="schedule-tz-input"
              list="cron-tz-suggestions"
              value={scheduleTimeZone}
              onChange={(event) => setScheduleTimeZone(event.target.value)}
              placeholder="UTC"
              spellCheck={false}
              autoComplete="off"
              data-ph-no-capture
              className="ph-no-capture h-8 w-full min-w-0 rounded-md border border-border-default bg-canvas px-2.5 font-mono text-xs text-ink placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            />
          </div>
          <div className="flex min-w-0 flex-1 basis-44 flex-col gap-1">
            <label htmlFor="compare-tz-input" className="text-[11px] font-medium text-ink">
              Compare time zone
            </label>
            <input
              id="compare-tz-input"
              list="cron-tz-suggestions"
              value={compareTimeZone}
              onChange={(event) => setCompareTimeZone(event.target.value)}
              placeholder="Asia/Kolkata"
              spellCheck={false}
              autoComplete="off"
              data-ph-no-capture
              className="ph-no-capture h-8 w-full min-w-0 rounded-md border border-border-default bg-canvas px-2.5 font-mono text-xs text-ink placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            />
          </div>
          <div className="flex min-w-0 flex-1 basis-56 flex-col gap-1">
            <label htmlFor="from-input" className="text-[11px] font-medium text-ink">
              Start from (optional, UTC ISO)
            </label>
            <input
              id="from-input"
              value={from}
              onChange={(event) => setFrom(event.target.value)}
              placeholder="Now, or 2027-03-13T00:00:00Z"
              spellCheck={false}
              autoComplete="off"
              data-ph-no-capture
              className="ph-no-capture h-8 w-full min-w-0 rounded-md border border-border-default bg-canvas px-2.5 font-mono text-xs text-ink placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            />
          </div>
        </div>
        <datalist id="cron-tz-suggestions">
          {TIME_ZONE_SUGGESTIONS.map((zone) => (
            <option key={zone} value={zone} />
          ))}
        </datalist>
        <p className="text-[11px] leading-relaxed text-ink-muted">
          The schedule zone is the IANA zone your scheduler evaluates the expression in (usually
          UTC, and always UTC in GitHub Actions). The compare zone is shown beside every run and
          defaults to Asia/Kolkata (IST, UTC+05:30).
        </p>
      </div>

      <div className="flex min-w-0 flex-col gap-4">
        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
            <label htmlFor="cron-expression-input" className="font-medium text-ink">
              Cron expression (5 fields, schedule time zone)
            </label>
            <span className="font-mono tabular-nums">{trimmedExpression.length} chars</span>
          </div>
          <textarea
            id="cron-expression-input"
            value={expression}
            onChange={(event) => setExpression(event.target.value)}
            spellCheck={false}
            maxLength={MAX_EXPRESSION_LENGTH}
            data-ph-no-capture
            placeholder="30 2 * * *"
            className="ph-no-capture min-h-[4.5rem] w-full resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-sm leading-relaxed text-ink placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          />
          <p className="text-[11px] leading-relaxed text-ink-muted">
            Try <code className="font-mono">*/15 9-17 * * 1-5</code>,{" "}
            <code className="font-mono">30 2 * * *</code>, or{" "}
            <code className="font-mono">@daily</code>. Names like JAN-DEC and SUN-SAT, 7 for Sunday,
            ranges, lists, and steps are supported.
          </p>
        </div>

        {analysis && analysis.ok ? (
          <div
            data-ph-no-capture
            className="ph-no-capture flex min-w-0 flex-col gap-2 rounded-md border border-border-default bg-subtle p-3"
          >
            <p className="flex items-center gap-1.5 text-xs font-medium text-ink">
              <CalendarClock size={14} strokeWidth={1.75} className="text-accent" />
              Field-by-field explanation
            </p>
            <ul className="flex flex-col divide-y divide-border-default">
              {analysis.fields.map((field) => (
                <li key={field.field} className="flex min-w-0 flex-col gap-0.5 py-1.5">
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <span className="font-medium text-ink-muted">{field.label}</span>
                    <code className="break-all rounded bg-surface px-1.5 py-0.5 font-mono text-[11px] text-ink">
                      {field.raw}
                    </code>
                  </div>
                  <p className="break-words text-xs leading-relaxed text-ink">{field.summary}</p>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <div className="rounded-md border border-dashed border-border-default bg-subtle p-4 text-xs leading-relaxed text-ink-muted">
            Field-by-field explanations appear here after you enter a valid 5-field expression.
          </div>
        )}

        <div className="flex min-w-0 flex-col gap-3 rounded-md border border-border-default bg-subtle p-3">
          <p className="flex items-center gap-1.5 text-xs font-medium text-ink">
            <Repeat size={14} strokeWidth={1.75} className="text-accent" />
            Build a UTC cron from a local time
          </p>
          <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-1">
              <label htmlFor="gen-time" className="text-[11px] font-medium text-ink">
                Local time (24-hour)
              </label>
              <input
                id="gen-time"
                type="time"
                value={genTime}
                onChange={(event) => setGenTime(event.target.value)}
                data-ph-no-capture
                className="ph-no-capture h-8 w-full min-w-0 rounded-md border border-border-default bg-canvas px-2.5 font-mono text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              />
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <label htmlFor="gen-zone" className="text-[11px] font-medium text-ink">
                Local time zone
              </label>
              <input
                id="gen-zone"
                list="cron-tz-suggestions"
                value={genZone}
                onChange={(event) => setGenZone(event.target.value)}
                placeholder="Asia/Kolkata"
                spellCheck={false}
                autoComplete="off"
                data-ph-no-capture
                className="ph-no-capture h-8 w-full min-w-0 rounded-md border border-border-default bg-canvas px-2.5 font-mono text-xs text-ink placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              />
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <label htmlFor="gen-repeat" className="text-[11px] font-medium text-ink">
                Repeat
              </label>
              <select
                id="gen-repeat"
                value={genRepeat}
                onChange={(event) => {
                  const value = event.target.value;
                  if (isRepeat(value)) setGenRepeat(value);
                }}
                data-ph-no-capture
                className="ph-no-capture h-8 w-full min-w-0 rounded-md border border-border-default bg-canvas px-2 font-mono text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                {REPEAT_VALUES.map((repeat) => (
                  <option key={repeat} value={repeat}>
                    {REPEAT_LABELS[repeat]}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <label htmlFor="gen-target" className="text-[11px] font-medium text-ink">
                Target cron time zone
              </label>
              <input
                id="gen-target"
                list="cron-tz-suggestions"
                value={genTarget}
                onChange={(event) => setGenTarget(event.target.value)}
                placeholder="UTC"
                spellCheck={false}
                autoComplete="off"
                data-ph-no-capture
                className="ph-no-capture h-8 w-full min-w-0 rounded-md border border-border-default bg-canvas px-2.5 font-mono text-xs text-ink placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              />
            </div>
          </div>

          {generated && generated.ok ? (
            <div
              data-ph-no-capture
              className="ph-no-capture flex min-w-0 flex-col gap-2 rounded-md border border-border-default bg-surface p-3"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <code className="break-all font-mono text-sm font-semibold text-ink">
                  {generated.expression}
                </code>
                <span className="font-mono text-[11px] text-ink-muted">
                  in {generated.targetTimeZone} ({generated.targetTime})
                </span>
              </div>
              <p className="break-words text-xs leading-relaxed text-ink-muted">
                {generated.alignment}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={applyGeneratedSchedule}
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-border-default bg-subtle px-2 text-[11px] font-medium text-ink transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  Use this schedule
                  <ArrowRight size={13} strokeWidth={1.75} />
                </button>
                <span className="break-all font-mono text-[11px] text-ink-muted">
                  Local: {generated.localExpression} in {generated.timeZone}
                </span>
              </div>
              {generated.alternatives.length === 2 && (
                <div className="flex min-w-0 flex-col gap-1 rounded border border-border-default bg-subtle px-2.5 py-2">
                  <p className="text-[11px] font-medium text-ink">DST seasonal alternatives</p>
                  <ul className="flex flex-col gap-1">
                    {generated.alternatives.map((alternative) => (
                      <li
                        key={alternative.label}
                        className="flex flex-wrap items-center gap-2 text-[11px] text-ink-muted"
                      >
                        <span>{alternative.label}</span>
                        <code className="break-all font-mono text-ink">
                          {alternative.expression}
                        </code>
                        <span className="font-mono">
                          {alternative.targetTime} {generated.targetTimeZone}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {generated.warnings.length > 0 && (
                <ul className="flex min-w-0 flex-col gap-1.5">
                  {generated.warnings.map((warning) => (
                    <li
                      key={warning}
                      className="flex items-start gap-1.5 text-[11px] leading-relaxed text-ink-muted"
                    >
                      <AlertTriangle
                        size={13}
                        strokeWidth={1.75}
                        className="mt-0.5 shrink-0 text-accent"
                      />
                      <span className="break-words">{warning}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : (
            <p role="alert" className="text-[11px] leading-relaxed text-danger">
              {generated ? generated.error : "Enter a local time and valid IANA zones."}
            </p>
          )}
        </div>
      </div>

      <div className="flex min-w-0 flex-col gap-4">
        {analysis && analysis.ok ? (
          <div
            data-ph-no-capture
            className="ph-no-capture flex min-w-0 flex-col gap-3 rounded-md border border-border-default bg-surface p-3"
          >
            <div className="flex items-start gap-2">
              <Clock size={15} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />
              <div className="flex min-w-0 flex-col gap-1">
                <p className="break-words text-sm font-medium leading-snug text-ink">
                  {analysis.headline}
                </p>
                <p className="break-words font-mono text-[11px] tabular-nums leading-relaxed text-ink-muted">
                  {analysis.runs.length > 0
                    ? `Next: ${analysis.runs[0].isoUtc} UTC = ${analysis.runs[0].compareLocal} ${analysis.compareTimeZone} (${analysis.runs[0].scheduleLocal} ${analysis.scheduleTimeZone})`
                    : "No matching runs in the next 12 years."}
                </p>
              </div>
            </div>

            {analysis.warnings.length > 0 ? (
              <div className="flex min-w-0 flex-col gap-2 border-t border-border-default pt-3">
                <p className="flex items-center gap-1.5 text-xs font-medium text-ink">
                  <AlertTriangle size={14} strokeWidth={1.75} className="text-accent" />
                  Warnings and notes
                </p>
                <ul className="flex max-h-60 flex-col gap-2 overflow-y-auto pr-1">
                  {analysis.warnings.map((warning) => (
                    <li
                      key={`${warning.code}-${warning.message}`}
                      className={`break-words rounded border px-2.5 py-2 text-xs leading-relaxed ${
                        warning.severity === "warning"
                          ? "border-danger/30 bg-danger/10 text-ink"
                          : "border-border-default bg-subtle text-ink-muted"
                      }`}
                    >
                      {warning.message}
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="flex items-start gap-1.5 border-t border-border-default pt-3 text-xs leading-relaxed text-ink-muted">
                <CheckCircle2
                  size={14}
                  strokeWidth={1.75}
                  className="mt-0.5 shrink-0 text-accent"
                />
                <span>No warning triggers found for this expression and window.</span>
              </p>
            )}

            {analysis.suggestions.length > 0 && (
              <div className="flex min-w-0 flex-col gap-2 border-t border-border-default pt-3">
                <p className="text-xs font-medium text-ink">Scheduling insights</p>
                <ul className="flex min-w-0 flex-col gap-2">
                  {analysis.suggestions.map((suggestion) => (
                    <li
                      key={suggestion}
                      className="break-words rounded border border-border-default bg-subtle px-2.5 py-2 text-xs leading-relaxed text-ink"
                    >
                      {suggestion}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        ) : (
          <div className="rounded-md border border-border-default bg-subtle p-4 text-xs leading-relaxed text-ink-muted">
            {trimmedExpression
              ? "Fix the expression error above to see the plain-English summary, warnings, and next runs."
              : "Paste a cron expression or press Load Example to see a plain-English summary, warnings, and next runs in UTC and IST."}
          </div>
        )}

        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
            <label htmlFor="tool-output" className="font-medium text-ink">
              Copyable report
            </label>
            <span className="font-mono tabular-nums">
              {analysis && analysis.ok ? `${analysis.runs.length} runs` : "0 runs"}
            </span>
          </div>
          <textarea
            id="tool-output"
            readOnly
            value={outputText}
            spellCheck={false}
            data-ph-no-capture
            placeholder="Plain-English report, next runs, warnings, and DST transitions appear here."
            className="ph-no-capture min-h-[15rem] w-full flex-1 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-xs leading-relaxed text-ink placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          />
        </div>
      </div>

      {analysis && analysis.ok && (
        <div className="flex min-w-0 flex-col gap-3 lg:col-span-2">
          <div
            data-ph-no-capture
            className="ph-no-capture flex min-w-0 flex-col gap-2 rounded-md border border-border-default bg-surface p-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 text-xs font-medium text-ink">
                <CalendarClock size={14} strokeWidth={1.75} className="text-accent" />
                Next {analysis.runs.length} run{analysis.runs.length === 1 ? "" : "s"}
              </p>
              <span className="font-mono text-[11px] tabular-nums text-ink-muted">
                from {analysis.fromIso}
              </span>
            </div>
            {analysis.runs.length === 0 ? (
              <p className="text-xs leading-relaxed text-ink-muted">
                No matching run exists within the next 12 years. Check the day-of-month and month
                pair, such as 31 2, or the weekday values.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[44rem] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-border-default text-[11px] text-ink-muted">
                      <th className="py-1.5 pr-3 font-medium">#</th>
                      <th className="py-1.5 pr-3 font-medium">UTC instant</th>
                      <th className="py-1.5 pr-3 font-medium">{analysis.scheduleTimeZone}</th>
                      <th className="py-1.5 pr-3 font-medium">{analysis.compareTimeZone}</th>
                      <th className="py-1.5 font-medium">Offset / note</th>
                    </tr>
                  </thead>
                  <tbody className="font-mono tabular-nums">
                    {analysis.runs.map((run, index) => (
                      <tr
                        key={`${run.instantMs}-${run.kind}`}
                        className="border-b border-border-default/60 last:border-b-0"
                      >
                        <td className="py-1.5 pr-3 text-ink-muted">{index + 1}</td>
                        <td className="whitespace-nowrap py-1.5 pr-3 text-ink">{run.isoUtc}</td>
                        <td className="whitespace-nowrap py-1.5 pr-3 text-ink">
                          {run.scheduleLocal}{" "}
                          <span className="text-ink-muted">{run.scheduleOffset}</span>
                        </td>
                        <td className="whitespace-nowrap py-1.5 pr-3 text-ink">
                          {run.compareLocal}{" "}
                          <span className="text-ink-muted">{run.compareOffset}</span>
                        </td>
                        <td className="py-1.5 font-sans text-ink-muted">{runKindText(run.kind)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {analysis.dstTransitions.length > 0 && (
            <div
              data-ph-no-capture
              className="ph-no-capture flex min-w-0 flex-col gap-2 rounded-md border border-border-default bg-subtle p-3"
            >
              <p className="flex items-center gap-1.5 text-xs font-medium text-ink">
                <Globe2 size={14} strokeWidth={1.75} className="text-accent" />
                DST transitions in the next 12 months
              </p>
              <ul className="flex min-w-0 flex-col gap-2">
                {analysis.dstTransitions.map((transition) => (
                  <li
                    key={`${transition.zone}-${transition.transitionMs}`}
                    className="flex min-w-0 flex-col gap-1 rounded border border-border-default bg-surface px-2.5 py-2 text-xs leading-relaxed"
                  >
                    <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums">
                      <span className="text-ink">{transition.localDate}</span>
                      <span className="rounded bg-subtle px-1.5 py-0.5 text-ink-muted">
                        {transition.zone}
                      </span>
                      <span className="text-ink">
                        {transition.jumpFrom} to {transition.jumpTo}
                      </span>
                      <span className="text-ink-muted">
                        {transition.beforeOffset} to {transition.afterOffset}
                      </span>
                      <span className="rounded bg-subtle px-1.5 py-0.5 text-ink-muted">
                        {transition.role === "schedule" ? "schedule zone" : "compare zone"}
                      </span>
                    </div>
                    <p className="break-words text-ink-muted">{transition.impact}</p>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </ToolWorkspace>
  );
}
