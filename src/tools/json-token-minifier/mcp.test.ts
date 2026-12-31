import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { toolDefinition } from "./mcp";

describe("json-token-minifier MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "json-token-minifier")).toEqual([]);
  });

  it("minifies JSON and returns savings stats", async () => {
    const result = await toolDefinition.execute({
      json: '{\n  "b": 2,\n  "a": [1, 2]\n}\n',
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data).toBe('{"b":2,"a":[1,2]}');
      expect(result.stats?.savedBytes).toBeGreaterThan(0);
      expect(result.stats?.outputEstimatedTokens).toBeLessThan(
        Number(result.stats?.inputEstimatedTokens),
      );
    }
  });

  it("sorts keys and prunes empty values when asked", async () => {
    const result = await toolDefinition.execute({
      json: '{"z":null,"b":{"n":null,"v":0},"a":[{},[],""]}',
      sortKeys: true,
      pruneEmpty: true,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data).toBe('{"b":{"v":0}}');
      expect(result.stats?.prunedValues).toBe(6);
    }
  });

  it("returns line and column for malformed JSON", async () => {
    const result = await toolDefinition.execute({
      json: '{\n  "ok": true,\n  "broken": \n}',
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.field).toBe("json");
      expect(result.line).toBe(4);
      expect(result.column).toBeGreaterThanOrEqual(1);
      expect(result.error).toContain("line 4");
    }
  });

  it("rejects input over the byte cap and malformed arguments", async () => {
    const oversized = await toolDefinition.execute({
      json: "x".repeat(toolDefinition.maxInputBytes + 1),
    });
    expect(oversized.ok).toBe(false);
    if (!oversized.ok) expect(oversized.error).toContain("limit");

    const wrongType = await toolDefinition.execute({ json: "{}", sortKeys: "yes" });
    expect(wrongType.ok).toBe(false);
    if (!wrongType.ok) expect(wrongType.field).toBe("sortKeys");

    const missing = await toolDefinition.execute({});
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.field).toBe("json");
  });
});
