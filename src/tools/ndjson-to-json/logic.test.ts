import { describe, expect, it } from "vitest";
import { convertNdjsonToJson, MAX_RECORDS, type NdjsonOptions, SAMPLE_INPUT } from "./logic";

function compact(input: string, options: Partial<NdjsonOptions> = {}) {
  return convertNdjsonToJson(input, { pretty: false, ...options });
}

describe("convertNdjsonToJson", () => {
  it("converts the bundled log sample and keeps unsafe integers exact by default", () => {
    const result = convertNdjsonToJson(SAMPLE_INPUT);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const parsed = JSON.parse(result.json) as Record<string, unknown>[];
    expect(parsed).toHaveLength(4);
    expect(parsed[0]?.level).toBe("info");
    expect(parsed[0]?.eventId).toBe("7312456789012345678");
    expect(parsed[3]?.ingestNs).toBe("1765540443221000000");
    expect(parsed[3]?.route).toBe("/blog/café-unicode/");
    expect(parsed[3]?.note).toBe('Unicode routes and "quoted" text survive');
    expect(result.stats.recordCount).toBe(4);
    expect(result.stats.objectCount).toBe(4);
    expect(result.stats.unsafeIntegerCount).toBe(2);
    expect(result.stats.preservedIntegerCount).toBe(2);
    expect(result.stats.invalidLineCount).toBe(0);
    expect(result.issues).toEqual([]);
  });

  it("accepts mixed top-level JSON values and emits a compact array when asked", () => {
    const input = '{"a":1}\n[1,2]\n"text"\n42\ntrue\nnull';
    const result = compact(input);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.json).toBe('[{"a":1},[1,2],"text",42,true,null]');
    expect(result.stats.recordCount).toBe(6);
    expect(result.stats.objectCount).toBe(1);
    expect(result.stats.arrayCount).toBe(1);
    expect(result.stats.scalarCount).toBe(4);
  });

  it("handles a UTF-8 BOM, CRLF endings, blank lines, and a trailing newline", () => {
    const input = '\uFEFF{"id":1}\r\n\r\n   \r\n{"id":2}\r\n';
    const result = compact(input);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.json).toBe('[{"id":1},{"id":2}]');
    expect(result.stats.lineCount).toBe(4);
    expect(result.stats.blankLineCount).toBe(2);
    expect(result.stats.recordCount).toBe(2);
  });

  it("reports the exact line and column for the first malformed record", () => {
    const input = '{"ok":true}\n{"a":1,}\n{"never":"reached"}';
    const result = convertNdjsonToJson(input);

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain("Line 2, Col 8");
    expect(result.issues).toHaveLength(1);
    expect(result.issues[0]?.line).toBe(2);
    expect(result.issues[0]?.column).toBe(8);
    expect(result.issues[0]?.snippet).toBe('{"a":1,}');
    expect(result.stats.recordCount).toBe(1);
    expect(result.stats.invalidLineCount).toBe(1);
    expect(result.stats.outputBytes).toBe(0);
  });

  it("skips malformed lines on request and reports every skipped line", () => {
    const input = '{"id":1}\nnot json\n{"id":2}\n{"broken":}\n{"id":3}';
    const result = compact(input, { skipInvalidLines: true });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(JSON.parse(result.json)).toEqual([{ id: 1 }, { id: 2 }, { id: 3 }]);
    expect(result.stats.recordCount).toBe(3);
    expect(result.stats.invalidLineCount).toBe(2);
    expect(result.issues).toHaveLength(2);
    expect(result.issues[0]?.line).toBe(2);
    expect(result.issues[1]?.line).toBe(4);
  });

  it("rejects empty, whitespace-only, and blank-only input with a usable message", () => {
    for (const input of ["", "   \n\t  ", "\n\n\r\n"]) {
      const result = convertNdjsonToJson(input);
      expect(result.ok).toBe(false);
      if (result.ok) continue;
      expect(result.error.length).toBeGreaterThan(20);
      expect(result.issues).toEqual([]);
    }
  });

  it("unwraps SSE data lines, skips control lines and [DONE], and offsets error columns", () => {
    const stream = [
      "event: message",
      'data: {"id":1}',
      ": keepalive",
      "id: 42",
      "data: [DONE]",
      'data: {"id":2}',
    ].join("\n");
    const result = compact(stream, { parseSseData: true });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(JSON.parse(result.json)).toEqual([{ id: 1 }, { id: 2 }]);
    expect(result.stats.sseSkippedCount).toBe(4);

    const broken = convertNdjsonToJson('data: {"a":1,}', { parseSseData: true });
    expect(broken.ok).toBe(false);
    if (broken.ok) return;
    expect(broken.error).toContain("Line 1, Col 14");
    expect(broken.issues[0]?.column).toBe(14);
  });

  it("can disable unsafe-integer preservation and still flags the risk", () => {
    const input = '{"id":7312456789012345678,"safe":9007199254740991}';
    const exact = compact(input);
    const rounded = compact(input, { preserveUnsafeIntegers: false });

    expect(exact.ok).toBe(true);
    if (exact.ok) {
      expect(JSON.parse(exact.json)[0].id).toBe("7312456789012345678");
      expect(JSON.parse(exact.json)[0].safe).toBe(9007199254740991);
      expect(exact.stats.unsafeIntegerCount).toBe(1);
      expect(exact.stats.preservedIntegerCount).toBe(1);
    }

    expect(rounded.ok).toBe(true);
    if (rounded.ok) {
      expect(typeof JSON.parse(rounded.json)[0].id).toBe("number");
      expect(rounded.stats.unsafeIntegerCount).toBe(1);
      expect(rounded.stats.preservedIntegerCount).toBe(0);
    }
  });

  it("sorts object keys recursively without reordering arrays", () => {
    const input = '{"z":1,"a":{"d":4,"b":2},"m":[{"y":1,"x":2}]}';
    const result = compact(input, { sortKeys: true });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.json).toBe('[{"a":{"b":2,"d":4},"m":[{"x":2,"y":1}],"z":1}]');
  });

  it("preserves Unicode, escaped quotes, control characters, and lone surrogates", () => {
    const record = {
      emoji: "🚀🛰️",
      combining: "cafe\u0301",
      cjk: "日本語",
      quote: 'say "hi"',
      newline: "line1\nline2",
      tab: "a\tb",
      lone: "\uD800",
    };
    const result = compact(JSON.stringify(record));

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(JSON.parse(result.json)).toEqual([record]);
  });

  it("round-trips a large batch and keeps the record count accurate", () => {
    const count = 10_000;
    const input = Array.from({ length: count }, (_, index) =>
      JSON.stringify({ index, ok: index % 2 === 0 }),
    ).join("\n");
    const result = compact(input, { preserveUnsafeIntegers: false });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.stats.recordCount).toBe(count);
    expect(result.stats.lineCount).toBe(count);
    expect(result.stats.invalidLineCount).toBe(0);
    expect(result.stats.outputBytes).toBeGreaterThan(100_000);
    expect(JSON.parse(result.json)).toHaveLength(count);
  });

  it("uses the last value for duplicate keys, matching JSON.parse semantics", () => {
    const result = compact('{"a":1,"a":2}');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(JSON.parse(result.json)).toEqual([{ a: 2 }]);
  });

  it("does not treat a pretty-printed multi-line object as valid NDJSON", () => {
    const result = convertNdjsonToJson('{\n  "id": 1\n}');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain("Line 1");
    expect(result.stats.lineCount).toBe(3);
  });

  it("enforces the record ceiling before building an unbounded array", () => {
    const input = "null\n".repeat(MAX_RECORDS + 1);
    const result = compact(input, { preserveUnsafeIntegers: false });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain(MAX_RECORDS.toLocaleString("en-US"));
    expect(result.stats.recordCount).toBe(MAX_RECORDS);
  });
});
