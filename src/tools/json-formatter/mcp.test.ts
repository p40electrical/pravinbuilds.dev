import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { toolDefinition } from "./mcp";

describe("json-formatter MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "json-formatter")).toEqual([]);
  });

  it("formats and sorts JSON through the adapter", async () => {
    const result = await toolDefinition.execute({
      json: '{"z":1,"a":{"d":2,"b":3}}',
      indent: 0,
      sortKeys: true,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data).toBe('{"a":{"b":3,"d":2},"z":1}');
      expect(result.stats?.keyCount).toBe(4);
    }
  });

  it("returns the exact line and column for malformed JSON", async () => {
    const result = await toolDefinition.execute({
      json: '{\n  "ok": true,\n  "broken": \n}',
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.field).toBe("json");
      expect(result.line).toBe(4);
      expect(result.column).toBeGreaterThanOrEqual(1);
    }
  });

  it("rejects input over the byte cap before parsing", async () => {
    const result = await toolDefinition.execute({
      json: "x".repeat(toolDefinition.maxInputBytes + 1),
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain("limit");
      expect(result.field).toBe("json");
    }
  });

  it("rejects an unsupported indent value", async () => {
    const result = await toolDefinition.execute({ json: "{}", indent: 3 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.field).toBe("indent");
  });
});
