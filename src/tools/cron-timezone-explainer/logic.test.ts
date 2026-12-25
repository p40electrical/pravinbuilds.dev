import { describe, expect, it } from "vitest";
import {
  analyzeCron,
  DEFAULT_COMPARE_TIME_ZONE,
  formatUtcOffset,
  generateCronFromLocalTime,
  generateUtcCronFromLocalTime,
  getZonedParts,
  isValidTimeZone,
  MAX_EXPRESSION_LENGTH,
  parseCronExpression,
  parseLocalTimeInput,
  resolveLocalWallTime,
  resolveTimeZone,
  SAMPLE_STATE,
} from "./logic";

const FROM = "2026-12-25T00:00:00Z";

describe("cron parser", () => {
  it("parses standard 5-field expressions with lists, ranges, steps, and names", () => {
    const result = parseCronExpression("*/15 9-17 * JAN-MAR MON-FRI");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.parsed.minute.values).toEqual([0, 15, 30, 45]);
      expect(result.parsed.hour.values).toEqual([9, 10, 11, 12, 13, 14, 15, 16, 17]);
      expect(result.parsed.dayOfMonth.values).toEqual(Array.from({ length: 31 }, (_, i) => i + 1));
      expect(result.parsed.month.values).toEqual([1, 2, 3]);
      expect(result.parsed.dayOfWeek.values).toEqual([1, 2, 3, 4, 5]);
      expect(result.parsed.normalizedExpression).toBe("*/15 9-17 * JAN-MAR MON-FRI");
      expect(result.parsed.headline).toContain("Monday through Friday");
    }
  });

  it("supports single start steps, weekend names, and 7 as Sunday", () => {
    const stepped = parseCronExpression("5/15 0 1,15 * *");
    expect(stepped.ok).toBe(true);
    if (stepped.ok) {
      expect(stepped.parsed.minute.values).toEqual([5, 20, 35, 50]);
      expect(stepped.parsed.dayOfMonth.values).toEqual([1, 15]);
    }

    const seven = parseCronExpression("0 0 * * 7");
    expect(seven.ok).toBe(true);
    if (seven.ok) expect(seven.parsed.dayOfWeek.values).toEqual([0]);

    const rangeWithSeven = parseCronExpression("0 0 * * 5-7");
    expect(rangeWithSeven.ok).toBe(true);
    if (rangeWithSeven.ok) expect(rangeWithSeven.parsed.dayOfWeek.values).toEqual([0, 5, 6]);

    const weekend = parseCronExpression("0 9 * * SUN,SAT");
    expect(weekend.ok).toBe(true);
    if (weekend.ok) expect(weekend.parsed.dayOfWeek.values).toEqual([0, 6]);
  });

  it("expands supported macros and rejects @reboot and stray macro fields", () => {
    const daily = parseCronExpression("@DAILY");
    expect(daily.ok).toBe(true);
    if (daily.ok) {
      expect(daily.parsed.macro).toBe("@daily");
      expect(daily.parsed.normalizedExpression).toBe("0 0 * * *");
      expect(daily.parsed.headline).toBe("At 00:00, every day.");
    }
    const quarterly = parseCronExpression("@monthly");
    expect(quarterly.ok).toBe(true);
    if (quarterly.ok) expect(quarterly.parsed.dayOfMonth.values).toEqual([1]);

    const reboot = parseCronExpression("@reboot");
    expect(reboot.ok).toBe(false);
    if (!reboot.ok) expect(reboot.error).toContain("@reboot");

    const stray = parseCronExpression("@daily 5");
    expect(stray.ok).toBe(false);

    const unknown = parseCronExpression("@fortnightly");
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) expect(unknown.error).toContain("Supported macros");
  });

  it("rejects empty, malformed, out-of-range, 6-field, and overloaded inputs", () => {
    const cases = [
      "",
      "   ",
      "* * * *",
      "* * * * * *",
      "60 * * * *",
      "* 24 * * *",
      "* * 0 * *",
      "* * * 13 *",
      "* * * * 8",
      "*/0 * * * *",
      "1,,2 * * * *",
      "5-1 * * * *",
      "0 0 ? * MON",
      "0 0 L * *",
      "0 0 * * MON#2",
      "@weekly extra",
      "⏰✨ * * * *",
      "x".repeat(MAX_EXPRESSION_LENGTH + 1),
      "0 0 * * *\u0007",
      "0 0 * * *\n0 1 * * *",
    ];
    for (const expression of cases) {
      expect(parseCronExpression(expression).ok, expression.slice(0, 30)).toBe(false);
    }
    const quartz = parseCronExpression("0 0 12 * * ?");
    expect(quartz.ok).toBe(false);
    if (!quartz.ok) {
      expect(quartz.error).toContain("Six-field");
      expect(quartz.error).toContain("Quartz");
    }
    const range = parseCronExpression("0 0 * * FRI-MON");
    expect(range.ok).toBe(false);
    if (!range.ok) expect(range.error).toContain("starts after it ends");
  });

  it("reports line/column style metadata for field errors", () => {
    const badMinute = parseCronExpression("61 2 * * *");
    expect(badMinute.ok).toBe(false);
    if (!badMinute.ok) {
      expect(badMinute.field).toBe("minute");
      expect(badMinute.column).toBe(1);
    }
    const badDow = parseCronExpression("30 2 * * * *");
    expect(badDow.ok).toBe(false);
    if (!badDow.ok) expect(badDow.column).toBe(1);
    const badHour = parseCronExpression("30  25 * * *");
    expect(badHour.ok).toBe(false);
    if (!badHour.ok) {
      expect(badHour.field).toBe("hour");
      expect(badHour.column).toBe(5);
    }
  });
});

describe("timezone helpers", () => {
  it("validates IANA zones and formats offsets", () => {
    expect(isValidTimeZone("UTC")).toBe(true);
    expect(isValidTimeZone("Asia/Kolkata")).toBe(true);
    expect(isValidTimeZone("America/New_York")).toBe(true);
    expect(isValidTimeZone("Mars/Olympus")).toBe(false);
    expect(isValidTimeZone("")).toBe(false);
    expect(isValidTimeZone("+05:30")).toBe(false);
    expect(isValidTimeZone("UTC; DROP TABLE")).toBe(false);
    expect(resolveTimeZone("Asia/Kolkata")).toBe("Asia/Kolkata");
    expect(resolveTimeZone("utc")).toBe("UTC");
    expect(formatUtcOffset(330)).toBe("UTC+05:30");
    expect(formatUtcOffset(-300)).toBe("UTC-05:00");
    expect(formatUtcOffset(-210)).toBe("UTC-03:30");
    expect(formatUtcOffset(0)).toBe("UTC+00:00");
  });

  it("resolves wall-clock gaps and overlaps", () => {
    expect(resolveLocalWallTime(2027, 3, 14, 2, 30, "America/New_York")).toEqual({
      instants: [],
      kind: "gap",
    });
    const overlap = resolveLocalWallTime(2027, 11, 7, 1, 30, "America/New_York");
    expect(overlap.kind).toBe("overlap");
    expect(overlap.instants).toEqual([
      Date.parse("2027-11-07T05:30:00Z"),
      Date.parse("2027-11-07T06:30:00Z"),
    ]);
    const normal = resolveLocalWallTime(2026, 12, 25, 17, 30, "Asia/Kolkata");
    expect(normal.instants).toEqual([Date.parse("2026-12-25T12:00:00Z")]);
    expect(getZonedParts(Date.parse("2026-12-25T12:00:00Z"), "Asia/Kolkata")).toMatchObject({
      hour: 17,
      minute: 30,
      weekday: 5,
    });
  });
});

describe("analyzeCron next runs", () => {
  it("shows the 5.5 hour UTC to IST offset on every run", () => {
    const result = analyzeCron("0 2 * * *", {
      scheduleTimeZone: "UTC",
      compareTimeZone: "Asia/Kolkata",
      from: FROM,
      runs: 2,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.scheduleTimeZone).toBe("UTC");
    expect(result.compareTimeZone).toBe(DEFAULT_COMPARE_TIME_ZONE);
    expect(result.runs.map((run) => run.isoUtc)).toEqual([
      "2026-12-25T02:00:00Z",
      "2026-12-26T02:00:00Z",
    ]);
    expect(result.runs[0].scheduleLocal).toBe("2026-12-25 02:00");
    expect(result.runs[0].compareLocal).toBe("2026-12-25 07:30");
    expect(result.runs[0].scheduleOffset).toBe("UTC+00:00");
    expect(result.runs[0].compareOffset).toBe("UTC+05:30");
    expect(result.headline).toBe("At 02:00, every day.");
    expect(result.report).toContain("Asia/Kolkata 2026-12-25 07:30 UTC+05:30");
  });

  it("advances weekday schedules correctly across a weekend", () => {
    const result = analyzeCron("30 2 * * 1-5", {
      scheduleTimeZone: "UTC",
      compareTimeZone: "Asia/Kolkata",
      from: "2026-12-25T12:00:00Z",
      runs: 2,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.runs.map((run) => run.isoUtc)).toEqual([
      "2026-12-28T02:30:00Z",
      "2026-12-29T02:30:00Z",
    ]);
    expect(result.runs[0].compareLocal).toBe("2026-12-28 08:00");
  });

  it("applies the POSIX OR rule only when both day fields are restricted and unstarred", () => {
    const orResult = analyzeCron("0 0 1 * 1", {
      scheduleTimeZone: "UTC",
      compareTimeZone: "UTC",
      from: FROM,
      runs: 4,
    });
    expect(orResult.ok).toBe(true);
    if (!orResult.ok) return;
    expect(orResult.runs.map((run) => run.isoUtc)).toEqual([
      "2026-12-28T00:00:00Z",
      "2027-01-01T00:00:00Z",
      "2027-01-04T00:00:00Z",
      "2027-01-11T00:00:00Z",
    ]);
    expect(orResult.warnings.some((warning) => warning.code === "DOM_DOW_OR")).toBe(true);

    const starredResult = analyzeCron("0 0 */2 * 1", {
      scheduleTimeZone: "UTC",
      compareTimeZone: "UTC",
      from: FROM,
      runs: 2,
    });
    expect(starredResult.ok).toBe(true);
    if (!starredResult.ok) return;
    expect(starredResult.runs.map((run) => run.isoUtc)).toEqual([
      "2027-01-11T00:00:00Z",
      "2027-01-25T00:00:00Z",
    ]);
    expect(starredResult.warnings.some((warning) => warning.code === "DOM_DOW_OR")).toBe(false);
  });

  it("treats 7 as Sunday and finds the next Sunday", () => {
    const result = analyzeCron("0 0 * * 7", {
      scheduleTimeZone: "UTC",
      compareTimeZone: "UTC",
      from: FROM,
      runs: 1,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.runs[0].isoUtc).toBe("2026-12-27T00:00:00Z");
    expect(result.headline).toBe("At 00:00 on Sunday.");
  });

  it("handles leap days, never-run schedules, and large valid run counts", () => {
    const leap = analyzeCron("0 0 29 2 *", {
      scheduleTimeZone: "UTC",
      compareTimeZone: "UTC",
      from: "2026-01-01T00:00:00Z",
      runs: 3,
    });
    expect(leap.ok).toBe(true);
    if (leap.ok) {
      expect(leap.runs.map((run) => run.isoUtc)).toEqual([
        "2028-02-29T00:00:00Z",
        "2032-02-29T00:00:00Z",
        "2036-02-29T00:00:00Z",
      ]);
    }

    const never = analyzeCron("0 0 30 2 *", {
      scheduleTimeZone: "UTC",
      compareTimeZone: "UTC",
      from: FROM,
      runs: 5,
    });
    expect(never.ok).toBe(true);
    if (never.ok) {
      expect(never.runs).toEqual([]);
      expect(never.warnings.some((warning) => warning.code === "NEVER_RUNS")).toBe(true);
      expect(never.report).toContain("none within 12 years");
    }

    const everyMinute = analyzeCron("* * * * *", {
      scheduleTimeZone: "UTC",
      compareTimeZone: "Asia/Kolkata",
      from: "2026-12-25T12:00:30Z",
      runs: 50,
    });
    expect(everyMinute.ok).toBe(true);
    if (everyMinute.ok) {
      expect(everyMinute.runs).toHaveLength(50);
      expect(everyMinute.runs[0].isoUtc).toBe("2026-12-25T12:01:00Z");
      expect(everyMinute.runs[49].isoUtc).toBe("2026-12-25T12:50:00Z");
    }
  });

  it("flags midnight and macro schedules clearly", () => {
    const result = analyzeCron("@midnight", {
      scheduleTimeZone: "Asia/Kolkata",
      compareTimeZone: "UTC",
      from: FROM,
      runs: 1,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.macro).toBe("@midnight");
    expect(result.runs[0].isoUtc).toBe("2026-12-25T18:30:00Z");
    expect(result.runs[0].scheduleLocal).toBe("2026-12-26 00:00");
    expect(result.runs[0].compareLocal).toBe("2026-12-25 18:30");
    expect(result.report).toContain("from @midnight");
  });
});

describe("DST handling", () => {
  it("skips a spring-forward gap and warns with the missing wall time", () => {
    const result = analyzeCron("30 2 * * *", {
      scheduleTimeZone: "America/New_York",
      compareTimeZone: "Asia/Kolkata",
      from: "2027-03-13T00:00:00Z",
      runs: 3,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.runs.map((run) => run.isoUtc)).toEqual([
      "2027-03-13T07:30:00Z",
      "2027-03-15T06:30:00Z",
      "2027-03-16T06:30:00Z",
    ]);
    expect(result.runs[0].scheduleLocal).toBe("2027-03-13 02:30");
    expect(result.runs[1].scheduleLocal).toBe("2027-03-15 02:30");
    const gap = result.warnings.find((warning) => warning.code === "DST_GAP");
    expect(gap?.message).toContain("02:30");
    expect(gap?.message).toContain("2027-03-14");
    const transition = result.dstTransitions.find(
      (item) => item.role === "schedule" && item.kind === "spring-forward",
    );
    expect(transition).toMatchObject({
      localDate: "2027-03-14",
      jumpFrom: "02:00",
      jumpTo: "03:00",
      beforeOffset: "UTC-05:00",
      afterOffset: "UTC-04:00",
    });
    expect(transition?.matchedTimes).toEqual(["02:30"]);
  });

  it("lists both instants of a fall-back repeated hour", () => {
    const result = analyzeCron("30 1 * * *", {
      scheduleTimeZone: "America/New_York",
      compareTimeZone: "UTC",
      from: "2027-11-06T12:00:00Z",
      runs: 3,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.runs.map((run) => run.isoUtc)).toEqual([
      "2027-11-07T05:30:00Z",
      "2027-11-07T06:30:00Z",
      "2027-11-08T06:30:00Z",
    ]);
    expect(result.runs[0].kind).toBe("repeated-first");
    expect(result.runs[1].kind).toBe("repeated-second");
    expect(result.runs[0].scheduleLocal).toBe("2027-11-07 01:30");
    expect(result.runs[1].scheduleLocal).toBe("2027-11-07 01:30");
    expect(result.runs[0].scheduleOffset).toBe("UTC-04:00");
    expect(result.runs[1].scheduleOffset).toBe("UTC-05:00");
    expect(result.warnings.some((warning) => warning.code === "DST_OVERLAP")).toBe(true);
    expect(result.report).toContain("repeated first (DST)");
    expect(result.report).toContain("repeated second (standard)");
  });

  it("tracks compare-zone DST without skipping UTC runs", () => {
    const result = analyzeCron("30 2 * * *", {
      scheduleTimeZone: "UTC",
      compareTimeZone: "America/New_York",
      from: "2027-03-13T00:00:00Z",
      runs: 3,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.runs.map((run) => run.isoUtc)).toEqual([
      "2027-03-13T02:30:00Z",
      "2027-03-14T02:30:00Z",
      "2027-03-15T02:30:00Z",
    ]);
    expect(result.warnings.some((warning) => warning.code === "DST_GAP")).toBe(false);
    const compareTransition = result.dstTransitions.find((item) => item.role === "compare");
    expect(compareTransition?.zone).toBe("America/New_York");
    expect(compareTransition?.impact).toContain("Compare-zone display");
  });

  it("recommends UTC for fixed cadence and reports no transitions for UTC", () => {
    const result = analyzeCron("0 * * * *", {
      scheduleTimeZone: "UTC",
      compareTimeZone: "Asia/Kolkata",
      from: FROM,
      runs: 2,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.dstTransitions).toEqual([]);
    expect(result.report).toContain("No DST transitions");
  });
});

describe("timezone-shift insight", () => {
  it("suggests the UTC cron for the written clock time in IST", () => {
    const result = analyzeCron("30 2 * * *", {
      scheduleTimeZone: "UTC",
      compareTimeZone: "Asia/Kolkata",
      from: FROM,
      runs: 1,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.runs[0].compareLocal).toBe("2026-12-25 08:00");
    const insight = result.suggestions.join("\n");
    expect(insight).toContain("fires at 08:00 in Asia/Kolkata");
    expect(insight).toContain("`0 21 * * *` in UTC");
    expect(insight).toContain("the UTC date is the previous day");
    expect(insight).toContain("CRON_TZ");
  });

  it("shifts weekday ranges when local time crosses the UTC date boundary", () => {
    const result = analyzeCron("30 2 * * 1-5", {
      scheduleTimeZone: "UTC",
      compareTimeZone: "Asia/Kolkata",
      from: "2026-12-25T00:00:00Z",
      runs: 1,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.suggestions.join("\n")).toContain("`0 21 * * 0-4` in UTC");
  });

  it("does not suggest a shift for schedules with multiple times per day", () => {
    const result = analyzeCron("0 9,17 * * *", {
      scheduleTimeZone: "UTC",
      compareTimeZone: "Asia/Kolkata",
      from: FROM,
      runs: 2,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.suggestions).toEqual([]);
  });
});

describe("cron generator from local time", () => {
  it("generates a UTC cron from 02:00 IST with the previous-day shift", () => {
    const result = generateCronFromLocalTime({
      hour: 2,
      minute: 0,
      timeZone: "Asia/Kolkata",
      repeat: "daily",
      referenceMs: Date.parse("2026-12-25T00:00:00Z"),
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.expression).toBe("30 20 * * *");
    expect(result.localExpression).toBe("0 2 * * *");
    expect(result.targetTimeZone).toBe("UTC");
    expect(result.dayShift).toBe("previous-day");
    expect(result.alignment).toContain("02:00 Asia/Kolkata");
    expect(result.alignment).toContain("20:30 UTC");
    expect(result.warnings).toEqual([]);
    expect(result.alternatives).toEqual([]);
  });

  it("generates weekdays and weekly UTC crons with shifted weekdays", () => {
    const weekdays = generateUtcCronFromLocalTime({
      hour: 2,
      minute: 0,
      timeZone: "Asia/Kolkata",
      repeat: "weekdays",
      referenceMs: Date.parse("2026-12-25T00:00:00Z"),
    });
    expect(weekdays.ok).toBe(true);
    if (weekdays.ok) {
      expect(weekdays.expression).toBe("30 20 * * 0-4");
      expect(weekdays.localExpression).toBe("0 2 * * 1-5");
    }

    const weekly = generateUtcCronFromLocalTime({
      hour: 2,
      minute: 0,
      timeZone: "Asia/Kolkata",
      repeat: "sunday",
      referenceMs: Date.parse("2026-12-23T12:00:00Z"),
    });
    expect(weekly.ok).toBe(true);
    if (weekly.ok) {
      expect(weekly.expression).toBe("30 20 * * 6");
      expect(weekly.localExpression).toBe("0 2 * * 0");
      expect(weekly.alignment).toContain("Saturday");
      expect(weekly.alignment).toContain("Sunday");
    }
  });

  it("keeps same-day offsets and supports other target zones", () => {
    const result = generateCronFromLocalTime({
      hour: 9,
      minute: 15,
      timeZone: "Europe/Berlin",
      repeat: "weekdays",
      targetTimeZone: "UTC",
      referenceMs: Date.parse("2027-01-15T00:00:00Z"),
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.expression).toBe("15 8 * * 1-5");
      expect(result.dayShift).toBe("same-day");
    }
  });

  it("warns about DST and lists seasonal UTC expressions", () => {
    const result = generateCronFromLocalTime({
      hour: 2,
      minute: 30,
      timeZone: "America/New_York",
      repeat: "daily",
      referenceMs: Date.parse("2026-12-25T12:00:00Z"),
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.expression).toBe("30 7 * * *");
    expect(result.alternatives.map((item) => item.expression)).toEqual([
      "30 7 * * *",
      "30 6 * * *",
    ]);
    expect(result.warnings.join(" ")).toContain("daylight saving time");
  });

  it("skips a spring-forward gap day when choosing the next occurrence", () => {
    const result = generateCronFromLocalTime({
      hour: 2,
      minute: 30,
      timeZone: "America/New_York",
      repeat: "daily",
      referenceMs: Date.parse("2027-03-14T06:00:00Z"),
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.expression).toBe("30 6 * * *");
    expect(result.alignment).toContain("2027-03-15");
  });

  it("validates inputs and parses HH:MM", () => {
    expect(generateCronFromLocalTime({ hour: 24, minute: 0, timeZone: "UTC" }).ok).toBe(false);
    expect(generateCronFromLocalTime({ hour: 1, minute: 60, timeZone: "UTC" }).ok).toBe(false);
    expect(generateCronFromLocalTime({ hour: 1, minute: 0, timeZone: "Mars/Olympus" }).ok).toBe(
      false,
    );
    expect(
      generateCronFromLocalTime({
        hour: 1,
        minute: 0,
        timeZone: "UTC",
        repeat: "hourly" as unknown as "daily",
      }).ok,
    ).toBe(false);
    expect(parseLocalTimeInput("2:05")).toEqual({
      ok: true,
      hour: 2,
      minute: 5,
      text: "02:05",
    });
    expect(parseLocalTimeInput("24:00").ok).toBe(false);
    expect(parseLocalTimeInput("02:60").ok).toBe(false);
    expect(parseLocalTimeInput("2am").ok).toBe(false);
  });
});

describe("analyzeCron validation and error handling", () => {
  it("rejects invalid zones, start times, and run counts", () => {
    expect(analyzeCron("0 0 * * *", { scheduleTimeZone: "Mars/Olympus" }).ok).toBe(false);
    expect(analyzeCron("0 0 * * *", { compareTimeZone: "Not/AZone" }).ok).toBe(false);
    const badFrom = analyzeCron("0 0 * * *", { from: "next tuesday" });
    expect(badFrom.ok).toBe(false);
    if (!badFrom.ok) expect(badFrom.field).toBe("from");
    const badRuns = analyzeCron("0 0 * * *", { runs: 100 });
    expect(badRuns.ok).toBe(false);
    if (!badRuns.ok) expect(badRuns.field).toBe("runs");
    expect(analyzeCron("bad").ok).toBe(false);
  });

  it("treats naive start times and date-only starts as UTC", () => {
    const naive = analyzeCron("0 0 * * *", {
      scheduleTimeZone: "UTC",
      compareTimeZone: "UTC",
      from: "2026-12-25T12:00",
    });
    expect(naive.ok).toBe(true);
    if (naive.ok) expect(naive.runs[0].isoUtc).toBe("2026-12-26T00:00:00Z");

    const dateOnly = analyzeCron("0 0 * * *", {
      scheduleTimeZone: "UTC",
      compareTimeZone: "UTC",
      from: "2026-12-25",
    });
    expect(dateOnly.ok).toBe(true);
    if (dateOnly.ok) expect(dateOnly.runs[0].isoUtc).toBe("2026-12-26T00:00:00Z");

    const offset = analyzeCron("0 0 * * *", {
      scheduleTimeZone: "UTC",
      compareTimeZone: "Asia/Kolkata",
      from: "2026-12-25T23:59:00+05:30",
    });
    expect(offset.ok).toBe(true);
    if (offset.ok) {
      expect(offset.fromIso).toBe("2026-12-25T18:29:00Z");
      expect(offset.runs[0].isoUtc).toBe("2026-12-26T00:00:00Z");
    }
  });

  it("defaults blank zones and uses the sample state for a rich example", () => {
    const defaults = analyzeCron("0 0 * * *", {
      scheduleTimeZone: "",
      compareTimeZone: "  ",
      from: FROM,
      runs: 1,
    });
    expect(defaults.ok).toBe(true);
    if (defaults.ok) {
      expect(defaults.scheduleTimeZone).toBe("UTC");
      expect(defaults.compareTimeZone).toBe("Asia/Kolkata");
    }

    const sample = analyzeCron(SAMPLE_STATE.expression, {
      scheduleTimeZone: SAMPLE_STATE.scheduleTimeZone,
      compareTimeZone: SAMPLE_STATE.compareTimeZone,
      from: "2026-12-25T00:00:00Z",
      runs: 3,
    });
    expect(sample.ok).toBe(true);
    if (sample.ok) {
      expect(sample.runs[0].scheduleLocal).toBe("2026-12-25 02:30");
      expect(sample.runs[0].compareLocal).toBe("2026-12-25 13:00");
      expect(sample.warnings.some((warning) => warning.code === "DST_GAP")).toBe(true);
      expect(sample.dstTransitions.length).toBeGreaterThan(0);
      expect(sample.report).toContain("Cron schedule report");
    }
  });

  it("returns structured error for non-string expression at runtime", () => {
    const result = parseCronExpression(123 as unknown as string);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.field).toBe("expression");
  });
});
