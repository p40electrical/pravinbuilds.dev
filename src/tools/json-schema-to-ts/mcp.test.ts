import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { SAMPLE_INPUT } from "./logic";
import { toolDefinition } from "./mcp";

describe("json-schema-to-ts MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "json-schema-to-ts")).toEqual([]);
  });

  it("converts a JSON Schema document to TypeScript", async () => {
    const result = await toolDefinition.execute({ jsonSchema: SAMPLE_INPUT });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data).toContain("export interface CheckoutEvent");
      expect(result.stats?.declarationCount).toBeGreaterThan(1);
    }
  });

  it("reports malformed schema JSON with a line", async () => {
    const result = await toolDefinition.execute({ jsonSchema: '{\n  "type": "object",\n}' });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.field).toBe("jsonSchema");
      expect(result.line).toBeGreaterThan(0);
    }
  });

  it("rejects an invalid declaration style", async () => {
    const result = await toolDefinition.execute({
      jsonSchema: "{}",
      declarationStyle: "class",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.field).toBe("declarationStyle");
  });

  it("rejects input over the byte cap before parsing", async () => {
    const result = await toolDefinition.execute({
      jsonSchema: "x".repeat(toolDefinition.maxInputBytes + 1),
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("limit");
  });
});
