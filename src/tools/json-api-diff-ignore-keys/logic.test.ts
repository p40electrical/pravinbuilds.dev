import { describe, expect, it } from "vitest";
import {
  DEFAULT_DIFF_OPTIONS,
  type JsonObject,
  type JsonValue,
  SAMPLE_LEFT,
  SAMPLE_RIGHT,
  buildCsvReport,
  buildJsonReport,
  buildTextReport,
  diffJson,
  globMatch,
  parseIgnorePatterns,
  parseJsonDocument,
} from "./logic";

function parseBoth(left: string, right: string): { left: JsonValue; right: JsonValue } {
  const parsedLeft = parseJsonDocument(left, "Response A");
  const parsedRight = parseJsonDocument(right, "Response B");
  if (!parsedLeft.ok) throw new Error(parsedLeft.message);
  if (!parsedRight.ok) throw new Error(parsedRight.message);
  return { left: parsedLeft.value, right: parsedRight.value };
}

describe("json-api-diff-ignore-keys logic", () => {
  it("diffs the sample payload, masks dynamic keys, and aligns reordered items by id", () => {
    const { left, right } = parseBoth(SAMPLE_LEFT, SAMPLE_RIGHT);
    const result = diffJson(left, right, DEFAULT_DIFF_OPTIONS);

    expect(result.equal).toBe(false);
    expect(result.changes.map((change) => change.path)).toEqual([
      "$.data.status",
      "$.data.items[2]",
      "$.data.totals.subtotal",
      "$.data.totals.shipping",
      "$.data.totals.tax",
      "$.data.totals.grandTotal",
      "$.data.estimatedDelivery",
    ]);
    expect(result.stats).toMatchObject({
      added: 2,
      removed: 1,
      changed: 4,
      typeChanged: 0,
      ignored: 4,
      reorderedArrays: 1,
      total: 7,
      truncated: false,
    });
    expect(result.warnings.some((warning) => warning.includes("$.data.items"))).toBe(true);
    expect(result.changes.find((change) => change.path === "$.data.items[2]")?.after).toEqual({
      id: "sku_3",
      name: "Laptop Stand",
      quantity: 1,
      unitPrice: 45,
      updatedAt: "2026-12-09T09:14:05Z",
    });

    const text = buildTextReport(result);
    expect(text).toContain("7 differences found");
    expect(text).toContain("~ $.data.status");
    expect(text).toContain("+ $.data.estimatedDelivery");

    const report = JSON.parse(buildJsonReport(result));
    expect(report.changes).toHaveLength(7);
    expect(report.options.arrayMode).toBe("key");

    const csv = buildCsvReport(result);
    expect(csv.split("\n")[0]).toBe('"path","change","before","after","before_type","after_type"');
    expect(csv).toContain('"$.data.status","changed","""processing""","""shipped"""');
  });

  it("ignores timestamp keys by default but never hides a changed value under another key", () => {
    const left = {
      id: 7,
      createdAt: "2026-01-01T00:00:00Z",
      nested: { updatedAt: "2026-01-01T00:00:00Z", format: "json" },
    };
    const right = {
      id: 7,
      createdAt: "2026-02-02T00:00:00Z",
      nested: { updatedAt: "2026-02-02T00:00:00Z", format: "yaml" },
    };
    const result = diffJson(left, right, DEFAULT_DIFF_OPTIONS);

    expect(result.changes).toEqual([
      {
        path: "$.nested.format",
        kind: "changed",
        before: "json",
        after: "yaml",
        beforeType: "string",
        afterType: "string",
      },
    ]);
    expect(result.stats.ignored).toBe(2);

    const globResult = diffJson(left, right, { ignoreKeys: ["created*"] });
    expect(globResult.changes.map((change) => change.path)).toEqual([
      "$.nested.updatedAt",
      "$.nested.format",
    ]);
    expect(globResult.stats.ignored).toBe(1);
  });

  it("matches arrays by key in any order, and reports order changes without inventing value changes", () => {
    const left = [
      { id: 1, value: "a" },
      { id: 2, value: "b" },
    ];
    const right = [
      { id: 2, value: "b" },
      { id: 1, value: "a" },
    ];

    const keyed = diffJson(left, right, { arrayMode: "key", arrayKey: "id" });
    expect(keyed.equal).toBe(true);
    expect(keyed.stats.reorderedArrays).toBe(1);
    expect(keyed.warnings[0]).toContain('matched by "id"');

    const indexed = diffJson(left, right, { arrayMode: "index" });
    expect(indexed.equal).toBe(false);
    expect(indexed.stats.changed).toBe(4);
    expect(indexed.stats.reorderedArrays).toBe(0);
    expect(indexed.changes.map((change) => change.path)).toEqual([
      "$[0].id",
      "$[0].value",
      "$[1].id",
      "$[1].value",
    ]);

    const unordered = diffJson(left, right, { arrayMode: "unordered" });
    expect(unordered.equal).toBe(true);
    expect(unordered.stats.reorderedArrays).toBe(1);

    const changed = diffJson(
      [
        { id: 2, value: "old" },
        { id: 1, value: "a" },
      ],
      [
        { id: 2, value: "new" },
        { id: 1, value: "a" },
      ],
      { arrayMode: "key", arrayKey: "id" },
    );
    expect(changed.changes).toEqual([
      {
        path: "$[0].value",
        kind: "changed",
        before: "old",
        after: "new",
        beforeType: "string",
        afterType: "string",
      },
    ]);
  });

  it("supports a nested array key path and warns when object rows have no usable key", () => {
    const keyed = diffJson(
      [{ attributes: { sku: "A-1" }, stock: 2 }],
      [{ attributes: { sku: "A-1" }, stock: 3 }],
      { arrayMode: "key", arrayKey: "attributes.sku" },
    );
    expect(keyed.changes).toEqual([
      {
        path: "$[0].stock",
        kind: "changed",
        before: 2,
        after: 3,
        beforeType: "number",
        afterType: "number",
      },
    ]);
    expect(keyed.warnings).toEqual([]);

    const unkeyed = diffJson([{ label: "one", active: true }], [{ label: "one", active: false }], {
      arrayMode: "key",
      arrayKey: "id",
    });
    expect(unkeyed.changes).toEqual([
      {
        path: "$[0].active",
        kind: "changed",
        before: true,
        after: false,
        beforeType: "boolean",
        afterType: "boolean",
      },
    ]);
    expect(unkeyed.warnings.some((warning) => warning.includes('no scalar "id" key'))).toBe(true);
  });

  it("distinguishes null, missing keys, and type changes with precise paths", () => {
    const left: JsonObject = {
      nullValue: null,
      removed: { deep: [1, 2] },
      typeShift: 1,
      "a.b": true,
      café: "café",
      list: [1, 2],
    };
    const right: JsonObject = {
      nullValue: null,
      typeShift: "1",
      "a.b": true,
      café: "naïve",
      list: [1, 2, 3],
      added: false,
    };
    const result = diffJson(left, right, { ignoreKeys: [] });

    expect(result.changes.map((change) => change.path)).toEqual([
      "$.removed",
      "$.typeShift",
      '$["café"]',
      "$.list[2]",
      "$.added",
    ]);
    expect(result.changes[1]).toMatchObject({
      kind: "type",
      beforeType: "number",
      afterType: "string",
    });
    expect(result.stats).toMatchObject({ added: 2, removed: 1, typeChanged: 1, changed: 1 });
  });

  it("keeps Unicode and escaped property names addressable", () => {
    const result = diffJson(
      { ключ: "старое", emoji: "🙂", nested: { "with space": 1 } },
      { ключ: "новое", emoji: "🙂", nested: { "with space": 2 } },
      { ignoreKeys: [] },
    );
    expect(result.changes.map((change) => change.path)).toEqual([
      '$["ключ"]',
      '$.nested["with space"]',
    ]);
  });

  it("caps pathological change lists and marks the report truncated", () => {
    const left: JsonObject = {};
    const right: JsonObject = {};
    for (let index = 0; index < 1500; index++) {
      left[`key_${index}`] = index;
      right[`key_${index}`] = index + 1;
    }

    const result = diffJson(left, right, { ignoreKeys: [], maxChanges: 100 });
    expect(result.changes).toHaveLength(100);
    expect(result.stats.truncated).toBe(true);
    expect(result.stats.total).toBe(100);
    expect(result.warnings.at(-1)).toContain("stopped at 100 entries");
  });

  it("parses empty, BOM-prefixed, primitive, and malformed documents with a line and column", () => {
    const empty = parseJsonDocument("   ", "Response A");
    expect(empty.ok).toBe(false);
    if (empty.ok) throw new Error("expected failure");
    expect(empty.message).toContain("Response A is empty");

    const bom = parseJsonDocument('\uFEFF{"ok":true}', "Response B");
    expect(bom.ok).toBe(true);

    const primitive = parseJsonDocument('"hello"', "Response C");
    expect(primitive.ok).toBe(true);
    if (!primitive.ok) throw new Error(primitive.message);
    expect(primitive.value).toBe("hello");

    const malformed = parseJsonDocument('{\n  "a": 1,\n  "b": }\n', "Response A");
    expect(malformed.ok).toBe(false);
    if (malformed.ok) throw new Error("expected failure");
    expect(malformed.line).toBe(3);
    expect(malformed.column).toBe(8);
    expect(malformed.message).toContain("line 3, column 8");

    const trailing = parseJsonDocument('{"a":1} trailing', "Response B");
    expect(trailing.ok).toBe(false);
    if (trailing.ok) throw new Error("expected failure");
    expect(trailing.position).toBe(8);
    expect(trailing.line).toBe(1);
  });

  it("matches globs without regex backtracking and lifts case only on request", () => {
    expect(globMatch("createdAt", "*At")).toBe(true);
    expect(globMatch("format", "*At")).toBe(false);
    expect(globMatch("request_id", "*_id")).toBe(true);
    expect(globMatch("aXXbYYc", "a*b*c")).toBe(true);
    expect(globMatch("abc", "a*d")).toBe(false);
    expect(globMatch("anything", "*")).toBe(true);
    expect(parseIgnorePatterns(" id, updatedAt\nid, , traceId ")).toEqual([
      "id",
      "updatedAt",
      "traceId",
    ]);

    const left = { RequestId: "a", Name: "Ada" };
    const right = { RequestId: "b", Name: "Grace" };
    const sensitive = diffJson(left, right, { ignoreKeys: ["request*"] });
    expect(sensitive.changes.map((change) => change.path)).toEqual(["$.RequestId", "$.Name"]);

    const insensitive = diffJson(left, right, {
      ignoreKeys: ["request*"],
      caseInsensitiveKeys: true,
    });
    expect(insensitive.changes.map((change) => change.path)).toEqual(["$.Name"]);
  });

  it("handles root-level arrays and primitives without a special case", () => {
    expect(diffJson(["a"], ["a"], { ignoreKeys: [] }).equal).toBe(true);
    expect(diffJson(1, 2, { ignoreKeys: [] }).changes).toEqual([
      {
        path: "$",
        kind: "changed",
        before: 1,
        after: 2,
        beforeType: "number",
        afterType: "number",
      },
    ]);
    expect(diffJson(null, false, { ignoreKeys: [] }).changes).toEqual([
      {
        path: "$",
        kind: "type",
        before: null,
        after: false,
        beforeType: "null",
        afterType: "boolean",
      },
    ]);
  });
});
