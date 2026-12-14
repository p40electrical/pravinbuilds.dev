import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { SAMPLE_INPUT } from "./logic";
import { toolDefinition } from "./mcp";

describe("json-to-zod MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "json-to-zod")).toEqual([]);
  });

  it("generates a schema from multiple JSON samples", async () => {
    const result = await toolDefinition.execute({
      json: SAMPLE_INPUT,
      schemaName: "OrderResponseSchema",
      strictness: "strict",
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data).toContain("export const OrderResponseSchema");
      expect(result.data).toContain("z.object");
      expect(result.stats?.sampleCount).toBe(3);
    }
  });

  it("reports a malformed sample with line and column", async () => {
    const result = await toolDefinition.execute({ json: '{"ok": tru}' });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.field).toBe("json");
      expect(result.line).toBe(1);
      expect(result.column).toBeGreaterThan(0);
    }
  });

  it("rejects an unsupported Zod version", async () => {
    const result = await toolDefinition.execute({ json: "{}", zodVersion: "v5" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.field).toBe("zodVersion");
  });

  it("rejects input over the byte cap before parsing", async () => {
    const result = await toolDefinition.execute({
      json: "x".repeat(toolDefinition.maxInputBytes + 1),
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("limit");
  });
});
