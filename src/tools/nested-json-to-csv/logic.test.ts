import { describe, expect, it } from "vitest";
import { MAX_OUTPUT_ROWS, SAMPLE_INPUT, flattenJsonToCsv, parseJsonRecords } from "./logic";

describe("nested-json-to-csv logic", () => {
  it("flattens the sample wrapper export, explodes line items, and unions columns", () => {
    const result = flattenJsonToCsv(SAMPLE_INPUT);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.stats.source).toBe("wrapped");
    expect(result.stats.wrapperKey).toBe("data");
    expect(result.stats.recordCount).toBe(2);
    expect(result.stats.rowCount).toBe(3);
    expect(result.stats.columnCount).toBe(14);
    expect(result.columns).toEqual([
      "id",
      "order_number",
      "status",
      "total",
      "currency",
      "customer.name",
      "customer.email",
      "customer.address.city",
      "customer.address.postal_code",
      "tags",
      "items.sku",
      "items.qty",
      "items.unit_price",
      "notes",
    ]);
    expect(result.columns).not.toContain("has_more");
    expect(result.csv.startsWith("\uFEFF")).toBe(true);
    expect(result.csv).toContain("'0042");
    expect(result.csv).toContain('"Ada, Inc."');
    expect(result.csv).toContain("priority; gift-wrap");
    expect(result.csv).toContain("ग्राहक उदाहरण");
    expect(result.csv).toContain("\r\n");
  });

  it("handles Unicode keys, dotted keys, nulls, booleans, and prototype-looking keys", () => {
    const raw =
      '{"a.b":"dot","日本語":"値","naïve":true,"empty":null,"zero":0,"__proto__":"safe","constructor":"also"}';
    const result = flattenJsonToCsv(raw);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.stats.source).toBe("object");
    expect(result.stats.rowCount).toBe(1);
    expect(result.columns).toEqual([
      '["a.b"]',
      "日本語",
      "naïve",
      "empty",
      "zero",
      "__proto__",
      "constructor",
    ]);
    expect(result.csv).toContain('"[""a.b""]"');
    expect(result.csv).toContain("dot");
    expect(result.csv).toContain("値");
    expect(result.csv).toContain("true");
    expect(result.csv).toContain("safe");
    expect(result.csv).toContain("also");
    expect(({} as Record<string, unknown>).safe).toBeUndefined();
  });

  it("parses NDJSON, unwraps a single known array, and can keep the wrapper", () => {
    const ndjson = '{"id":1,"meta":{"tag":"a"}}\n{"id":2,"meta":{"tag":"b"}}';
    const ndjsonResult = flattenJsonToCsv(ndjson);
    expect(ndjsonResult.ok).toBe(true);
    if (!ndjsonResult.ok) return;
    expect(ndjsonResult.stats.source).toBe("ndjson");
    expect(ndjsonResult.stats.recordCount).toBe(2);
    expect(ndjsonResult.stats.rowCount).toBe(2);
    expect(ndjsonResult.csv).toContain("meta.tag");

    const wrapper = '{"data":[{"id":1},{"id":2}],"has_more":false}';
    const wrapped = flattenJsonToCsv(wrapper);
    expect(wrapped.ok).toBe(true);
    if (!wrapped.ok) return;
    expect(wrapped.stats.source).toBe("wrapped");
    expect(wrapped.stats.wrapperKey).toBe("data");
    expect(wrapped.columns).toEqual(["id"]);

    const kept = flattenJsonToCsv(wrapper, { unwrapRoot: false, arrayStrategy: "json" });
    expect(kept.ok).toBe(true);
    if (!kept.ok) return;
    expect(kept.stats.source).toBe("object");
    expect(kept.stats.rowCount).toBe(1);
    expect(kept.columns).toEqual(["data", "has_more"]);
  });

  it("switches between row explosion, joined arrays, and compact JSON", () => {
    const input = JSON.stringify({
      id: 1,
      tags: ["a", "b"],
      items: [{ sku: "X" }, { sku: "Y" }],
    });

    const exploded = flattenJsonToCsv(input);
    expect(exploded.ok).toBe(true);
    if (!exploded.ok) return;
    expect(exploded.stats.rowCount).toBe(2);
    expect(exploded.columns).toEqual(["id", "tags", "items.sku"]);

    const joined = flattenJsonToCsv(input, { arrayStrategy: "join", joinDelimiter: " | " });
    expect(joined.ok).toBe(true);
    if (!joined.ok) return;
    expect(joined.stats.rowCount).toBe(1);
    expect(joined.csv).toContain("a | b");
    expect(joined.csv).toContain('{""sku"":""X""} | {""sku"":""Y""}');

    const jsonMode = flattenJsonToCsv(input, { arrayStrategy: "json", includeBom: false });
    expect(jsonMode.ok).toBe(true);
    if (!jsonMode.ok) return;
    expect(jsonMode.stats.rowCount).toBe(1);
    expect(jsonMode.csv.startsWith("id,")).toBe(true);
    expect(jsonMode.csv).toContain('"[{""sku"":""X""},{""sku"":""Y""}]"');
  });

  it("escapes commas, quotes, newlines, and delimiters while guarding Excel formulas", () => {
    const raw = JSON.stringify({
      formula: "=SUM(A1:A2)",
      phone: "+91 98765 43210",
      command: "-2+3+cmd|' /C calc'!A0",
      mention: "@ops",
      negativeNumber: -42,
      zip: "00123",
      longId: "12345678901234567",
      shortId: "12345",
      note: "line1\nline2",
      quote: 'He said "hi"',
      comma: "a,b",
      semicolon: "a;b",
    });

    const result = flattenJsonToCsv(raw);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.csv).toContain("'=SUM(A1:A2)");
    expect(result.csv).toContain("'+91 98765 43210");
    expect(result.csv).toContain("'-2+3+cmd|' /C calc'!A0");
    expect(result.csv).toContain("'@ops");
    expect(result.csv).not.toContain("'-42");
    expect(result.csv).toContain("'00123");
    expect(result.csv).toContain("'12345678901234567");
    expect(result.csv).not.toContain("'12345,");
    expect(result.csv).toContain(",12345,");
    expect(result.csv).toContain('"line1\nline2"');
    expect(result.csv).toContain('"He said ""hi"""');
    expect(result.csv).toContain('"a,b"');
    expect(result.csv).toContain("a;b");

    const plain = flattenJsonToCsv(raw, {
      includeBom: false,
      formulaGuard: false,
      preserveLeadingZeros: false,
      delimiter: ";",
    });
    expect(plain.ok).toBe(true);
    if (!plain.ok) return;
    expect(plain.csv.startsWith("\uFEFF")).toBe(false);
    expect(plain.csv).toContain("=SUM(A1:A2)");
    expect(plain.csv).toContain("00123");
    expect(plain.csv).toContain('"a;b"');
    expect(plain.csv).not.toContain('"a,b"');
  });

  it("reports empty input, empty arrays, and malformed JSON without throwing", () => {
    const empty = flattenJsonToCsv("   \n\t ");
    expect(empty.ok).toBe(false);
    if (empty.ok) return;
    expect(empty.error).toContain("Input is empty");
    expect(empty.line).toBe(1);
    expect(empty.column).toBe(1);

    const emptyArray = flattenJsonToCsv("[]");
    expect(emptyArray.ok).toBe(false);
    if (emptyArray.ok) return;
    expect(emptyArray.error).toContain("No records found");

    const malformed = flattenJsonToCsv('{\n  "ok": true,\n  "broken": 1,\n}');
    expect(malformed.ok).toBe(false);
    if (malformed.ok) return;
    expect(malformed.error).toContain("Invalid JSON at line 4, column 1");
    expect(malformed.line).toBe(4);

    const badNdjson = flattenJsonToCsv('{"id":1}\n{"id":2,}');
    expect(badNdjson.ok).toBe(false);
    if (badNdjson.ok) return;
    expect(badNdjson.error).toContain("Invalid JSON at line 2");
  });

  it("caps runaway row explosion and serializes subtrees past the depth limit", () => {
    const records = Array.from({ length: MAX_OUTPUT_ROWS + 1 }, (_, index) => ({ id: index }));
    const tooMany = flattenJsonToCsv(JSON.stringify(records));
    expect(tooMany.ok).toBe(false);
    if (tooMany.ok) return;
    expect(tooMany.error).toContain("50,000-row limit");

    let deep: Record<string, unknown> = { leaf: "ok" };
    for (let index = 0; index < 30; index += 1) deep = { nested: deep };
    const result = flattenJsonToCsv(JSON.stringify(deep), { maxDepth: 3 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.stats.maxDepthReached).toBeGreaterThanOrEqual(3);
    expect(result.csv).toContain('"{""nested""');

    const cartesian = flattenJsonToCsv(
      JSON.stringify({
        items: Array.from({ length: 300 }, (_, index) => ({ sku: `A-${index}` })),
        discounts: Array.from({ length: 300 }, (_, index) => ({ code: `D-${index}` })),
      }),
    );
    expect(cartesian.ok).toBe(false);
    if (cartesian.ok) return;
    expect(cartesian.error).toContain("50,000-row limit");
  });

  it("parses a known wrapper but refuses to guess when two arrays are present", () => {
    const parsed = parseJsonRecords('{"data":[{"id":1}],"errors":[{"message":"x"}]}');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.source).toBe("object");

    const bom = parseJsonRecords('\uFEFF[{"id":1},{"id":2}]');
    expect(bom.ok).toBe(true);
    if (!bom.ok) return;
    expect(bom.source).toBe("array");
    expect(bom.records).toHaveLength(2);
  });
});
