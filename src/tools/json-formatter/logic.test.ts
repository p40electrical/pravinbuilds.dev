import { describe, expect, it } from "vitest";
import { SAMPLE_JSON, formatJson } from "./logic";

describe("json-formatter logic", () => {
  it("formats valid JSON with 2-space indentation", () => {
    const res = formatJson(SAMPLE_JSON, { indent: 2, sortKeys: false });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data).toContain('\n  "project": "pravinbuilds.dev"');
      expect(res.stats.keyCount).toBeGreaterThan(0);
      expect(res.stats.lineCount).toBeGreaterThan(1);
    }
  });

  it("sorts nested object keys alphabetically when enabled", () => {
    const res = formatJson('{"z":1,"a":{"d":2,"b":3}}', { indent: 0, sortKeys: true });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data).toBe('{"a":{"b":3,"d":2},"z":1}');
      expect(res.stats.lineCount).toBe(1);
    }
  });

  it("returns structured error for empty input", () => {
    const res = formatJson("   ");
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toContain("Input is empty");
    }
  });

  it("reports line and column for multiline malformed JSON", () => {
    const malformed = '{\n  "ok": true,\n  "broken": \n}';
    const res = formatJson(malformed);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.line).toBe(4);
      expect(res.column).toBeGreaterThanOrEqual(1);
      expect(res.error).toContain("Line 4, Col");
    }
  });

  it("reports end-of-input location for truncated JSON", () => {
    const truncated = '{\n  "a": [1, 2';
    const res = formatJson(truncated);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.line).toBe(2);
      expect(res.column).toBe(13);
    }
  });

  it("handles Unicode payloads cleanly", () => {
    const res = formatJson('{"greeting":"नमस्ते 🚀"}', { indent: 2, sortKeys: false });
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.data).toContain("नमस्ते 🚀");
  });
});
