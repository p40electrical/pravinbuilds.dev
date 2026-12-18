import { describe, expect, it } from "vitest";
import {
  convertDateToTemporal,
  DEFAULT_TIME_ZONE,
  MAX_INPUT_LENGTH,
  SAMPLE_INPUT,
  TIME_ZONE_SUGGESTIONS,
} from "./logic";

function expectOk(result: ReturnType<typeof convertDateToTemporal>) {
  if (!result.ok) throw new Error(`Expected success, got: ${result.error}`);
  return result;
}

describe("convertDateToTemporal", () => {
  it("converts the sample input end to end", () => {
    const result = expectOk(convertDateToTemporal(SAMPLE_INPUT));

    expect(result.code).toContain('Temporal.Now.zonedDateTimeISO("UTC")');
    expect(result.code).toContain(
      'Temporal.Instant.from("2027-03-13T09:00:00-05:00").toZonedDateTimeISO("UTC")',
    );
    expect(result.code).toContain(
      'Temporal.ZonedDateTime.from({ year: 2027, month: 3, day: 13, hour: 9, minute: 0, timeZone: "UTC" })',
    );
    expect(result.code).toContain('Temporal.PlainDate.from("2027-03-15")');
    expect(result.code).toContain(".add({ days: 1 })");
    expect(result.code).toContain(".add({ hours: 24 })");
    expect(result.code).toContain('.withTimeZone("America/New_York")');
    expect(result.code).toContain(".toPlainDate().toString()");
    expect(result.code).toContain(".toInstant().toString()");
    expect(result.code).toContain(".since(");
    expect(result.code).toContain(".total({");
    expect(result.code).not.toContain("deadline.clone()");
    expect(result.code).toContain("deadline.add({ hours: 24 })");
    expect(result.code).toContain('const legacy = new Date("03/13/2027");');
    expect(result.stats.changedLines).toBeGreaterThan(8);
    expect(result.stats.dateRewrites).toBeGreaterThan(5);
    expect(result.stats.momentRewrites).toBeGreaterThan(5);
    expect(result.stats.temporalUses).toBeGreaterThan(8);
    expect(result.timeZone).toBe(DEFAULT_TIME_ZONE);

    const codes = new Set(result.warnings.map((warning) => warning.code));
    expect(codes.has("DATE-MONTH-INDEX")).toBe(true);
    expect(codes.has("DATE-GET-MONTH")).toBe(true);
    expect(codes.has("DATE-GET-DAY")).toBe(true);
    expect(codes.has("DATE-LOCAL-STRING")).toBe(true);
    expect(codes.has("DATE-NON-ISO")).toBe(true);
    expect(codes.has("MOMENT-DST")).toBe(true);
    expect(codes.has("MOMENT-DIFF")).toBe(true);
    expect(codes.has("DATE-LOCALE")).toBe(true);
    expect(codes.has("MOMENT-TZ")).toBe(true);
    expect(result.stats.warningCount).toBeGreaterThanOrEqual(result.warnings.length);
  });

  it("rejects empty and whitespace-only input", () => {
    for (const value of ["", "   \n\t "]) {
      const result = convertDateToTemporal(value);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error).toContain("Paste JavaScript Date or moment.js code");
        expect(result.line).toBeUndefined();
      }
    }
  });

  it("reports deterministic line and column for malformed input", () => {
    const unclosed = convertDateToTemporal('const d = new Date(\n  "2026-12-17"');
    expect(unclosed.ok).toBe(false);
    if (!unclosed.ok) {
      expect(unclosed.line).toBe(1);
      expect(unclosed.column).toBe(19);
      expect(unclosed.error).toContain('Unclosed "("');
    }

    const string = convertDateToTemporal('const ok = 1;\nconst s = "oops;\nconst y = 2;');
    expect(string.ok).toBe(false);
    if (!string.ok) {
      expect(string.line).toBe(2);
      expect(string.column).toBe(11);
      expect(string.error).toContain("Unterminated string literal");
    }

    const mismatch = convertDateToTemporal("foo(];");
    expect(mismatch.ok).toBe(false);
    if (!mismatch.ok) {
      expect(mismatch.line).toBe(1);
      expect(mismatch.column).toBe(5);
      expect(mismatch.error).toContain('Mismatched "]"');
    }

    const comment = convertDateToTemporal("/* never closed\nconst d = new Date();");
    expect(comment.ok).toBe(false);
    if (!comment.ok) {
      expect(comment.line).toBe(1);
      expect(comment.column).toBe(1);
      expect(comment.error).toContain("Unterminated block comment");
    }
  });

  it("validates the configured time zone and applies it to zoned rewrites", () => {
    const custom = expectOk(
      convertDateToTemporal('const d = new Date("2026-12-17T10:30:00");', {
        timeZone: "America/New_York",
      }),
    );
    expect(custom.timeZone).toBe("America/New_York");
    expect(custom.code).toContain(
      'Temporal.PlainDateTime.from("2026-12-17T10:30:00").toZonedDateTime("America/New_York")',
    );

    const invalid = convertDateToTemporal("const d = new Date();", { timeZone: "Mars/Olympus" });
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) {
      expect(invalid.error).toContain('Unknown time zone "Mars/Olympus"');
    }

    const blank = convertDateToTemporal("const d = new Date();", { timeZone: "   " });
    expect(blank.ok).toBe(false);
    if (!blank.ok) expect(blank.error).toContain("IANA time zone");

    for (const zone of TIME_ZONE_SUGGESTIONS) {
      expect(expectOk(convertDateToTemporal("new Date()", { timeZone: zone })).timeZone).toBe(zone);
    }
  });

  it("maps ISO string constructors to PlainDate, Instant, or PlainDateTime", () => {
    const result = expectOk(
      convertDateToTemporal(
        [
          'const dateOnly = new Date("2026-12-17");',
          'const withOffset = new Date("2026-12-17T10:30:00+05:30");',
          'const utc = new Date("2026-12-17T10:30:00Z");',
          'const local = new Date("2026-12-17T10:30:00");',
          'const legacy = new Date("12/17/2026");',
        ].join("\n"),
      ),
    );

    expect(result.lines[0].converted).toContain(
      'const dateOnly = Temporal.PlainDate.from("2026-12-17");',
    );
    expect(result.lines[1].converted).toContain(
      'Temporal.Instant.from("2026-12-17T10:30:00+05:30").toZonedDateTimeISO("UTC")',
    );
    expect(result.lines[2].converted).toContain(
      'Temporal.Instant.from("2026-12-17T10:30:00Z").toZonedDateTimeISO("UTC")',
    );
    expect(result.lines[3].converted).toContain(
      'Temporal.PlainDateTime.from("2026-12-17T10:30:00").toZonedDateTime("UTC")',
    );
    expect(result.lines[4].changed).toBe(false);
    expect(result.lines[4].converted).toContain('new Date("12/17/2026")');

    const codes = result.warnings.map((warning) => warning.code);
    expect(codes).toContain("DATE-ONLY-UTC");
    expect(codes).toContain("DATE-LOCAL-STRING");
    expect(codes).toContain("DATE-NON-ISO");
    const nonIso = result.warnings.find((warning) => warning.code === "DATE-NON-ISO");
    expect(nonIso?.line).toBe(5);
    expect(nonIso?.column).toBe(16);
  });

  it("handles multi-argument constructors and 1-based month conversion", () => {
    const result = expectOk(
      convertDateToTemporal(
        [
          "const a = new Date(2026, 11, 17, 9, 30, 15, 250);",
          "const b = new Date(year, month + 1, day);",
          "const c = new Date(99, 0);",
          "const d = new Date(2026, 11);",
          "const e = new Date(...parts);",
        ].join("\n"),
      ),
    );

    expect(result.lines[0].converted).toContain(
      'Temporal.ZonedDateTime.from({ year: 2026, month: 12, day: 17, hour: 9, minute: 30, second: 15, millisecond: 250, timeZone: "UTC" })',
    );
    expect(result.lines[1].converted).toContain("month: (month + 1) + 1");
    expect(result.lines[2].converted).toContain("year: 99, month: 1, day: 1");
    expect(result.lines[3].converted).toContain("month: 12, day: 1");
    expect(result.lines[4].converted).toBe("const e = new Date(...parts);");

    const codes = result.warnings.map((warning) => warning.code);
    expect(codes).toContain("DATE-TWO-DIGIT-YEAR");
    expect(codes).toContain("DATE-SPREAD");
    expect(
      result.warnings.some((warning) => warning.line === 5 && warning.code === "DATE-SPREAD"),
    ).toBe(true);
  });

  it("converts Date statics and numeric timestamps", () => {
    const result = expectOk(
      convertDateToTemporal(
        [
          "const now = Date.now();",
          "const stamped = new Date(Date.now());",
          "const ms = new Date(1_700_000_000_000);",
          "const utc = Date.UTC(2026, 11, 17, 10, 30);",
          'const parsed = Date.parse("2026-12-17T10:30:00Z");',
          'const dayMs = Date.parse("2026-12-17");',
          'const localMs = Date.parse("2026-12-17T10:30:00");',
        ].join("\n"),
      ),
    );

    expect(result.lines[0].converted).toContain("Temporal.Now.instant().epochMilliseconds");
    expect(result.lines[1].converted).toContain(
      'const stamped = Temporal.Now.zonedDateTimeISO("UTC");',
    );
    expect(result.lines[2].converted).toContain(
      "Temporal.Instant.fromEpochMilliseconds(1_700_000_000_000).toZonedDateTimeISO",
    );
    expect(result.lines[3].converted).toContain(
      'Temporal.ZonedDateTime.from({ year: 2026, month: 12, day: 17, hour: 10, minute: 30, timeZone: "UTC" }).epochMilliseconds',
    );
    expect(result.lines[4].converted).toContain(
      'Temporal.Instant.from("2026-12-17T10:30:00Z").epochMilliseconds',
    );
    expect(result.lines[5].converted).toContain(
      'Temporal.ZonedDateTime.from({ year: 2026, month: 12, day: 17, timeZone: "UTC" }).epochMilliseconds',
    );
    expect(result.lines[6].converted).toContain(
      'Temporal.PlainDateTime.from("2026-12-17T10:30:00").toZonedDateTime("UTC").epochMilliseconds',
    );
  });

  it("converts common moment.js constructors and methods", () => {
    const result = expectOk(
      convertDateToTemporal(
        [
          "const a = moment();",
          "const b = moment.utc();",
          'const c = moment.utc("2026-12-17T10:30:00");',
          'const d = moment("2026-12-17T10:30:00").add(2, "weeks").subtract(30, "m");',
          'const e = moment.tz("2026-12-17T10:30:00", "Asia/Tokyo");',
          'const f = deadline.startOf("month");',
          'const g = deadline.endOf("day");',
          "const h = deadline.format();",
          'const i = deadline.format("DD/MM/YYYY");',
          "const j = deadline.utc().local().unix();",
          "const k = deadline.year();",
          "const l = deadline.month();",
          "const m = deadline.day();",
          "const n = deadline.date();",
          'const o = deadline.diff(other, "days");',
          'const p = moment(a).diff(moment(b), "hours");',
        ].join("\n"),
      ),
    );

    expect(result.lines[0].converted).toContain('const a = Temporal.Now.zonedDateTimeISO("UTC");');
    expect(result.lines[1].converted).toContain('const b = Temporal.Now.zonedDateTimeISO("UTC");');
    expect(result.lines[2].converted).toContain(
      'Temporal.PlainDateTime.from("2026-12-17T10:30:00").toZonedDateTime("UTC")',
    );
    expect(result.lines[3].converted).toContain(".add({ weeks: 2 }).subtract({ minutes: 30 })");
    expect(result.lines[4].converted).toContain(
      'Temporal.PlainDateTime.from("2026-12-17T10:30:00").toZonedDateTime("Asia/Tokyo")',
    );
    expect(result.lines[5].converted).toContain(".with({ day: 1 }).startOfDay()");
    expect(result.lines[6].converted).toContain(
      ".startOfDay().add({ days: 1 }).subtract({ nanoseconds: 1 })",
    );
    expect(result.lines[7].converted).toContain(".toString()");
    expect(result.lines[8].changed).toBe(false);
    expect(result.lines[8].converted).toContain('deadline.format("DD/MM/YYYY")');
    expect(result.lines[9].converted).toContain(
      '.withTimeZone("UTC").withTimeZone("UTC").epochSeconds',
    );
    expect(result.lines[10].converted).toContain("deadline.year;");
    expect(result.lines[11].converted).toContain("deadline.month;");
    expect(result.lines[12].converted).toContain("deadline.dayOfWeek;");
    expect(result.lines[13].converted).toContain("deadline.day;");
    expect(result.lines[14].converted).toContain(
      '.since(other, { largestUnit: "days" }).total({ unit: "days", relativeTo: other })',
    );
    expect(result.lines[15].converted).toContain(".since(");

    const codes = result.warnings.map((warning) => warning.code);
    expect(codes).toContain("MOMENT-DST");
    expect(codes).toContain("MOMENT-FORMAT");
    expect(codes).toContain("MOMENT-MONTH");
    expect(codes).toContain("MOMENT-WEEKDAY");
    expect(codes).toContain("MOMENT-DIFF");
    expect(codes).toContain("MOMENT-LOCAL");
    expect(codes).toContain("DATE-LOCAL-STRING");
  });

  it("maps Date getters, UTC getters, and conversion methods with index warnings", () => {
    const result = expectOk(
      convertDateToTemporal(
        [
          "const y = d.getFullYear();",
          "const m = d.getMonth();",
          "const day = d.getDate();",
          "const wd = d.getDay();",
          "const h = d.getHours();",
          "const mi = d.getMinutes();",
          "const s = d.getSeconds();",
          "const ms = d.getMilliseconds();",
          "const ms2 = d.getTime();",
          "const utcYear = d.getUTCFullYear();",
          "const utcMonth = d.getUTCMonth();",
          "const utcHours = d.getUTCHours();",
          "const iso = d.toISOString();",
          "const val = d.valueOf();",
          "const when: Date = d;",
        ].join("\n"),
      ),
    );

    expect(result.lines[0].converted).toContain("d.year;");
    expect(result.lines[1].converted).toContain("d.month;");
    expect(result.lines[2].converted).toContain("d.day;");
    expect(result.lines[3].converted).toContain("d.dayOfWeek;");
    expect(result.lines[4].converted).toContain("d.hour;");
    expect(result.lines[5].converted).toContain("d.minute;");
    expect(result.lines[6].converted).toContain("d.second;");
    expect(result.lines[7].converted).toContain("d.millisecond;");
    expect(result.lines[8].converted).toContain("d.epochMilliseconds;");
    expect(result.lines[9].converted).toContain('d.withTimeZone("UTC").year;');
    expect(result.lines[10].converted).toContain('d.withTimeZone("UTC").month;');
    expect(result.lines[11].converted).toContain('d.withTimeZone("UTC").hour;');
    expect(result.lines[12].converted).toContain("d.toInstant().toString();");
    expect(result.lines[13].converted).toContain("d.epochMilliseconds;");
    expect(result.lines[14].converted).toContain("const when: Date = d;");

    const codes = result.warnings.map((warning) => warning.code);
    expect(codes).toContain("DATE-GET-MONTH");
    expect(codes).toContain("DATE-GET-DAY");
    expect(codes).toContain("VALUE-OF");
    expect(codes).toContain("DATE-TYPE");
  });

  it("leaves unsupported legacy APIs in place with actionable warnings", () => {
    const result = expectOk(
      convertDateToTemporal(
        [
          "d.setFullYear(2027);",
          "const label = d.toLocaleDateString();",
          'const time = d.toLocaleTimeString("en-US");',
          "const text = d.toDateString();",
          "const offset = d.getTimezoneOffset();",
          "const ok = d.isValid();",
          "const before = d.isBefore(other);",
          "const date = d.toDate();",
          'const quarter = d.add(1, "quarters");',
          "let mut = m.add({ days: 1 });",
          'const week = m.startOf("week");',
          'const hour = m.endOf("hour");',
          'const badZone = m.tz("Mars/Olympus");',
          'const multi = moment("2026-12-17", "YYYY-MM-DD");',
        ].join("\n"),
      ),
    );

    expect(result.lines[0].changed).toBe(false);
    expect(result.lines[1].changed).toBe(false);
    expect(result.lines[4].converted).toContain("d.getTimezoneOffset()");
    expect(result.lines[7].converted).toContain("d.toDate()");
    expect(result.lines[8].converted).toContain('d.add(1, "quarters")');
    expect(result.lines[9].converted).toContain("m.add({ days: 1 })");
    expect(result.lines[10].converted).toContain('m.startOf("week")');
    expect(result.lines[11].converted).toContain('m.endOf("hour")');
    expect(result.lines[12].converted).toContain('m.tz("Mars/Olympus")');
    expect(result.lines[13].changed).toBe(false);

    const codes = new Set(result.warnings.map((warning) => warning.code));
    for (const code of [
      "DATE-MUTATION",
      "DATE-LOCALE",
      "DATE-TOSTRING",
      "TZ-OFFSET",
      "MOMENT-ISVALID",
      "MOMENT-COMPARE",
      "MOMENT-TODATE",
      "MOMENT-UNIT",
      "MOMENT-MUTATION",
      "MOMENT-STARTOF",
      "MOMENT-ENDOF",
      "MOMENT-TZ",
      "MOMENT-ARG",
    ]) {
      expect(codes.has(code), code).toBe(true);
    }
  });

  it("does not rewrite strings, template literals, or comments", () => {
    const input = [
      'const text = "new Date().getFullYear() moment().add(1, \\"days\\")";',
      "// new Date() and moment().format()",
      "/* new Date(2026, 11, 17)",
      "   moment().utc().format() */",
      "const tpl = `moment().unix() $" + "{new Date().getTime()}`;",
      "const actual = new Date();",
    ].join("\n");
    const result = expectOk(convertDateToTemporal(input));

    expect(result.lines[0].changed).toBe(false);
    expect(result.lines[1].changed).toBe(false);
    expect(result.lines[2].changed).toBe(false);
    expect(result.lines[3].changed).toBe(false);
    expect(result.lines[4].changed).toBe(false);
    expect(result.lines[5].converted).toContain("Temporal.Now.zonedDateTimeISO");
    expect(result.warnings).toEqual([]);
  });

  it("preserves Unicode and supports annotate on and off", () => {
    const input = 'const 日付 = "2026-12-17"; // 日付\nconst d = new Date(2026, 11, 17);';
    const annotated = expectOk(convertDateToTemporal(input));
    expect(annotated.code).toContain('const 日付 = "2026-12-17"; // 日付');
    expect(annotated.lines[1].converted).toContain("// Multi-argument Date constructor");
    expect(annotated.lines[1].notes.length).toBeGreaterThan(0);

    const plain = expectOk(convertDateToTemporal(input, { annotate: false }));
    expect(plain.code).not.toContain("// Multi-argument Date constructor");
    expect(plain.lines[1].converted).toBe(
      'const d = Temporal.ZonedDateTime.from({ year: 2026, month: 12, day: 17, timeZone: "UTC" });',
    );
    expect(plain.annotate).toBe(false);
  });

  it("normalizes CRLF line endings", () => {
    const result = expectOk(
      convertDateToTemporal("const a = new Date();\r\nconst b = 1;\r\n", { annotate: false }),
    );
    expect(result.code).toContain('const a = Temporal.Now.zonedDateTimeISO("UTC");\nconst b = 1;');
    expect(result.stats.lines).toBe(3);
    expect(result.stats.changedLines).toBe(1);
  });

  it("handles large inputs and enforces the length cap", () => {
    const line = "const d = moment().add(1, 'days');";
    const count = 1500;
    const big = Array.from({ length: count }, () => line).join("\n");
    const result = expectOk(convertDateToTemporal(big));
    expect(result.stats.lines).toBe(count);
    expect(result.stats.changedLines).toBe(count);
    expect(result.stats.momentRewrites).toBe(count * 2);
    expect(result.stats.warningCount).toBeGreaterThanOrEqual(count);
    expect(result.warnings.length).toBeLessThanOrEqual(200);
    expect(result.code.split("\n")).toHaveLength(count);

    const tooLong = convertDateToTemporal("x".repeat(MAX_INPUT_LENGTH + 1));
    expect(tooLong.ok).toBe(false);
    if (!tooLong.ok) {
      expect(tooLong.error).toContain("accepts up to");
      expect(tooLong.line).toBeUndefined();
    }
  });
});
