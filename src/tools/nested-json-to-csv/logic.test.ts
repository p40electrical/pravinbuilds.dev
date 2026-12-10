import { describe, expect, it } from "vitest";
import { SAMPLE_INPUT, convertNestedJsonToCsv, parseJsonInput } from "./logic";

function csvOf(input: string, options = {}) {
  const result = convertNestedJsonToCsv(input, options);
  if (!result.ok) throw new Error(result.error);
  return result;
}

describe("nested-json-to-csv logic", () => {
  it("explodes the items array and flattens nested objects with dot notation", () => {
    const result = csvOf(SAMPLE_INPUT, { bom: false });
    const lines = result.csv.split("\r\n");

    expect(lines[0]).toBe(
      "orderId,placedAt,customer.name,customer.email,customer.country,items.sku,items.qty,items.price,items.tax.rate,items.tax.amount,couponCode,total",
    );
    expect(lines).toHaveLength(4);
    expect(lines[1]).toBe(
      "ORD-2026-1042,2026-12-09T10:15:30+05:30,Aarav Sharma,aarav@example.com,IN,007-BOOK,1,499,0.05,24.95,,697",
    );
    expect(result.stats.rowCount).toBe(3);
    expect(result.stats.columnCount).toBe(12);
    expect(result.stats.recordCount).toBe(2);
    expect(result.stats.explodedRecordCount).toBe(2);
  });

  it("keeps arrays in one cell when flatten mode is selected", () => {
    const result = csvOf(SAMPLE_INPUT, { mode: "flatten", bom: false });
    expect(result.stats.rowCount).toBe(2);
    expect(result.columns).toContain("items");
    expect(result.csv).toContain('"[{""sku"":""007-BOOK""');
    expect(result.stats.explodedRecordCount).toBe(0);
  });

  it("returns a structured error for empty and malformed input", () => {
    const empty = convertNestedJsonToCsv("   \n\t ");
    expect(empty.ok).toBe(false);
    if (!empty.ok) {
      expect(empty.error).toContain("Input is empty");
      expect(empty.line).toBe(1);
    }

    const malformed = convertNestedJsonToCsv('[\n  {"id": 1,}\n]');
    expect(malformed.ok).toBe(false);
    if (!malformed.ok) {
      expect(malformed.line).toBe(2);
      expect(malformed.error).toMatch(/^Line 2, Col \d+: /);
    }

    const noRecords = convertNestedJsonToCsv("[]");
    expect(noRecords.ok).toBe(false);
    if (!noRecords.ok) expect(noRecords.error).toContain("no records");
  });

  it("unions sparse keys across records and can sort columns", () => {
    const input = JSON.stringify([
      { zeta: 1, nested: { beta: "b" } },
      { alpha: "a", nested: { beta: "b", gamma: true } },
    ]);
    const firstSeen = csvOf(input, { bom: false, mode: "flatten" });
    expect(firstSeen.columns).toEqual(["zeta", "nested.beta", "alpha", "nested.gamma"]);
    expect(firstSeen.csv.split("\r\n")[1]).toBe("1,b,,");

    const sorted = csvOf(input, { bom: false, mode: "flatten", columnOrder: "alphabetical" });
    expect(sorted.columns).toEqual(["alpha", "nested.beta", "nested.gamma", "zeta"]);
  });

  it("guards formulas, keeps leading zeros, and escapes delimiters and quotes", () => {
    const input = JSON.stringify([
      {
        sku: "00742",
        note: 'He said "hello", then left',
        formula: "=cmd|'/c calc'!A0",
        negative: -5,
        longId: "1234567890123456789",
        blank: null,
      },
    ]);
    const result = csvOf(input, { bom: false });
    const lines = result.csv.split("\r\n");

    expect(lines[0]).toBe("sku,note,formula,negative,longId,blank");
    expect(result.csv).toContain('"=""00742"""');
    expect(result.csv).toContain('"He said ""hello"", then left"');
    expect(result.csv).toContain("'=cmd|'/c calc'!A0");
    expect(lines[1]).toContain(",-5,");
    expect(result.csv).toContain('"=""1234567890123456789"""');
    expect(lines[1].endsWith(",")).toBe(true);
  });

  it("honours delimiter, line ending, BOM, quote-all, and header options", () => {
    const input = JSON.stringify([{ city: "São Paulo", note: "a;b" }]);

    const semicolon = csvOf(input, { bom: false, delimiter: ";", lineEnding: "lf" });
    expect(semicolon.csv).toBe('city;note\nSão Paulo;"a;b"');

    const withBom = csvOf(input);
    expect(withBom.csv.startsWith("\uFEFF")).toBe(true);

    const noHeader = csvOf(input, { bom: false, includeHeader: false });
    expect(noHeader.csv.split("\r\n")).toHaveLength(1);

    const quoted = csvOf(input, { bom: false, quoteAll: true });
    expect(quoted.csv.split("\r\n")[1]).toBe('"São Paulo","a;b"');
  });

  it("handles Unicode values, scalar arrays, and empty arrays without dropping records", () => {
    const input = JSON.stringify([
      { name: "नमस्ते", tags: ["a", "b"] },
      { name: "café ☕", tags: [] },
    ]);
    const result = csvOf(input, { bom: false });

    expect(result.columns).toEqual(["name", "tags"]);
    expect(result.csv).toContain("नमस्ते,a");
    expect(result.csv).toContain("café ☕,");
    expect(result.stats.emptyArrayCount).toBe(1);
    expect(result.stats.rowCount).toBe(3);
    expect(result.warnings.some((warning) => warning.includes("empty array"))).toBe(true);

    const nested = csvOf(JSON.stringify([{ id: 1, items: [{ sku: "007-A", tags: [{ t: 1 }] }] }]));
    expect(nested.warnings.some((warning) => warning.includes("JSON text"))).toBe(true);
  });

  it("rejects payloads nested deeper than the depth limit without throwing", () => {
    let deep: Record<string, unknown> = { leaf: "ok" };
    for (let index = 0; index < 80; index++) deep = { nested: deep };

    const result = convertNestedJsonToCsv(JSON.stringify([deep]), { mode: "flatten" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("deeper than 64 levels");
  });

  it("reports parse locations for BOM-prefixed and truncated payloads", () => {
    expect(parseJsonInput('\uFEFF{"ok":true}').ok).toBe(true);

    const truncated = convertNestedJsonToCsv('[{"a": 1,');
    expect(truncated.ok).toBe(false);
    if (!truncated.ok) {
      expect(truncated.line).toBe(1);
      expect(truncated.column).toBeGreaterThan(1);
    }
  });

  it("scales to a large batch without quadratic slowdown", () => {
    const records = Array.from({ length: 2000 }, (_, index) => ({
      id: index,
      nested: { group: index % 7, label: `row-${index}` },
      items: [{ sku: `SKU-${index}`, qty: 1 }],
    }));
    const startedAt = Date.now();
    const result = csvOf(JSON.stringify(records), { bom: false });
    const elapsed = Date.now() - startedAt;

    expect(result.stats.rowCount).toBe(2000);
    expect(result.stats.columnCount).toBe(5);
    expect(elapsed).toBeLessThan(2000);
  });
});
