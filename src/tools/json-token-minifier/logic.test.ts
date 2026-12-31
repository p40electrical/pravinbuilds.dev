import { describe, expect, it } from "vitest";
import { estimateTokens, locateJsonError, MAX_INPUT_CHARS, minifyJson, SAMPLE_JSON } from "./logic";

const DEFAULT_OPTIONS = { sortKeys: false, pruneEmpty: false };

describe("json-token-minifier logic", () => {
  it("minifies pretty JSON and reports byte and token savings", () => {
    const input = '{\n  "name": "agent",\n  "steps": 3,\n  "ok": true\n}';
    const result = minifyJson(input, DEFAULT_OPTIONS);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data).toBe('{"name":"agent","steps":3,"ok":true}');
      expect(result.stats.inputBytes).toBe(input.length);
      expect(result.stats.outputBytes).toBe(result.data.length);
      expect(result.stats.savedBytes).toBe(input.length - result.data.length);
      expect(result.stats.savedPercent).toBeGreaterThan(0);
      expect(result.stats.linesBefore).toBe(5);
      expect(result.stats.linesAfter).toBe(1);
      expect(result.stats.inputEstimatedTokens).toBe(estimateTokens(input));
      expect(result.stats.outputEstimatedTokens).toBe(estimateTokens(result.data));
      expect(result.stats.savedEstimatedTokens).toBe(
        result.stats.inputEstimatedTokens - result.stats.outputEstimatedTokens,
      );
      expect(result.stats.keyCount).toBe(3);
      expect(result.stats.valueCount).toBe(3);
      expect(result.stats.maxDepth).toBe(2);
      expect(result.stats.prunedValues).toBe(0);
    }
  });

  it("rejects empty, whitespace, and malformed input with a line and column", () => {
    for (const empty of ["", "   ", "\n\t", "\uFEFF  "]) {
      const result = minifyJson(empty, DEFAULT_OPTIONS);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toContain("Paste a JSON payload");
    }

    const malformed = minifyJson('{\n  "ok": true,\n  "broken": \n}', DEFAULT_OPTIONS);
    expect(malformed.ok).toBe(false);
    if (!malformed.ok) {
      expect(malformed.error).toContain("Invalid JSON");
      expect(malformed.line).toBe(4);
      expect(malformed.column).toBeGreaterThanOrEqual(1);
    }

    const trailingComma = minifyJson('{"a": 1,}', DEFAULT_OPTIONS);
    expect(trailingComma.ok).toBe(false);
    if (!trailingComma.ok) {
      expect(trailingComma.line).toBe(1);
      expect(trailingComma.column).toBeGreaterThanOrEqual(1);
    }
  });

  it("extracts locations from common engine error formats", () => {
    expect(locateJsonError("Bad JSON at position 4", "abc\ndef")).toEqual({ line: 2, column: 1 });
    expect(locateJsonError("Unexpected token (line 3 column 7)", "{}")).toEqual({
      line: 3,
      column: 7,
    });
    expect(locateJsonError("Invalid JSON", "{}")).toEqual({});
    expect(locateJsonError("Unexpected end at position 99", "ab")).toEqual({
      line: 1,
      column: 3,
    });
  });

  it("sorts keys at every depth without changing values", () => {
    const input = '{"z":1,"a":{"d":2,"b":[{"y":1,"x":2}]},"m":null}';
    const result = minifyJson(input, { sortKeys: true, pruneEmpty: false });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data).toBe('{"a":{"b":[{"x":2,"y":1}],"d":2},"m":null,"z":1}');
      expect(JSON.parse(result.data)).toEqual(JSON.parse(input));
      expect(result.stats.prunedValues).toBe(0);
    }
  });

  it("prunes null and empty values while keeping false and zero", () => {
    const input = JSON.stringify(
      {
        keep: { zero: 0, flag: false },
        nulls: null,
        emptyString: "",
        emptyArray: [],
        emptyObject: {},
        list: [1, null, "", [], {}, { nested: null }, "ok"],
      },
      null,
      2,
    );
    const result = minifyJson(input, { sortKeys: false, pruneEmpty: true });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data).toBe('{"keep":{"zero":0,"flag":false},"list":[1,"ok"]}');
      expect(result.stats.prunedValues).toBe(10);
    }

    const rootPruned = minifyJson('{"only": null}', { sortKeys: false, pruneEmpty: true });
    expect(rootPruned.ok).toBe(true);
    if (rootPruned.ok) {
      expect(rootPruned.data).toBe("{}");
      expect(rootPruned.stats.prunedValues).toBe(1);
    }
  });

  it("minifies the bundled sample with large, measurable savings", () => {
    const result = minifyJson(SAMPLE_JSON, DEFAULT_OPTIONS);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.stats.savedPercent).toBeGreaterThan(20);
      expect(result.stats.savedEstimatedTokens).toBeGreaterThan(0);
      expect(result.stats.outputBytes).toBeLessThan(result.stats.inputBytes);
      expect(JSON.parse(result.data)).toEqual(JSON.parse(SAMPLE_JSON));
      expect(result.data).not.toContain("\n");

      const pruned = minifyJson(SAMPLE_JSON, { sortKeys: true, pruneEmpty: true });
      expect(pruned.ok).toBe(true);
      if (pruned.ok) {
        expect(pruned.stats.prunedValues).toBeGreaterThan(0);
        expect(pruned.stats.outputBytes).toBeLessThan(result.stats.outputBytes);
      }
    }
  });

  it("handles Unicode, escaped characters, primitives, BOM, and CRLF", () => {
    const unicode =
      '{\n  "emoji": "🚀",\n  "cjk": "東京",\n  "text": "line\\nbreak \\"quoted\\""\n}';
    const result = minifyJson(unicode, DEFAULT_OPTIONS);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(JSON.parse(result.data)).toEqual(JSON.parse(unicode));
      expect(result.stats.inputBytes).toBeGreaterThan(unicode.length - 1);
      expect(result.data).toContain("🚀");
      expect(result.data).toContain("東京");
    }

    for (const primitive of ["42", '"text"', "true", "null", "[]", "{}"]) {
      const primitiveResult = minifyJson(primitive, DEFAULT_OPTIONS);
      expect(primitiveResult.ok).toBe(true);
      if (primitiveResult.ok) expect(primitiveResult.data).toBe(primitive);
    }

    const bomCrlf = minifyJson('\uFEFF{\r\n  "a": 1\r\n}\r\n', DEFAULT_OPTIONS);
    expect(bomCrlf.ok).toBe(true);
    if (bomCrlf.ok) {
      expect(bomCrlf.data).toBe('{"a":1}');
      expect(bomCrlf.stats.inputBytes).toBe(14);
    }
  });

  it("handles a large payload and rejects input over the character cap", () => {
    const records = Array.from({ length: 5_000 }, (_, index) => ({
      id: `rec_${index}`,
      ok: true,
      note: null,
      tags: index % 2 === 0 ? ["a", "b"] : [],
    }));
    const large = JSON.stringify(records, null, 2);
    expect(large.length).toBeGreaterThan(400_000);

    const result = minifyJson(large, { sortKeys: true, pruneEmpty: true });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.stats.savedPercent).toBeGreaterThan(40);
      expect(result.stats.prunedValues).toBeGreaterThanOrEqual(7_500);
      expect(result.data.length).toBeLessThan(large.length / 2);
      expect(JSON.parse(result.data)).toHaveLength(5_000);
    }

    const oversized = minifyJson(`[${"1,".repeat(MAX_INPUT_CHARS / 2)}1]`, DEFAULT_OPTIONS);
    expect(oversized.ok).toBe(false);
    if (!oversized.ok) expect(oversized.error).toContain("character limit");
  });
});
