import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { toolDefinition } from "./mcp";

describe("json-api-diff-ignore-keys MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "json-api-diff-ignore-keys")).toEqual([]);
  });

  it("ignores configured keys and reports equality", async () => {
    const result = await toolDefinition.execute({
      before: '{"id":1,"status":"paid","updatedAt":"2026-01-01T00:00:00Z"}',
      after: '{"id":1,"status":"paid","updatedAt":"2026-01-02T00:00:00Z"}',
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.equal).toBe(true);
      expect(result.data.stats.ignored).toBeGreaterThan(0);
    }
  });

  it("reports changed paths", async () => {
    const result = await toolDefinition.execute({
      before: '{"status":"paid","total":10}',
      after: '{"status":"refunded","total":10}',
      ignoreKeys: [],
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.equal).toBe(false);
      expect(result.data.changes[0]?.path).toContain("status");
    }
  });

  it("reports a malformed baseline with line and column", async () => {
    const result = await toolDefinition.execute({
      before: '{\n  "id": 1\n',
      after: "{}",
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.field).toBe("before");
      expect(result.line).toBeGreaterThan(0);
    }
  });

  it("enforces one combined byte budget for both documents", async () => {
    const half = "x".repeat(Math.ceil(toolDefinition.maxInputBytes / 2) + 1);
    const result = await toolDefinition.execute({ before: half, after: half });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("total");
  });
});
