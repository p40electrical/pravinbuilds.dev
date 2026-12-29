import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { toolDefinition } from "./mcp";
import { SAMPLE_TOOL_DEFINITION } from "./sample";

describe("mcp-schema-validator MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "mcp-schema-validator")).toEqual([]);
  });

  it("validates the sample tool definition and returns structured stats", async () => {
    const result = await toolDefinition.execute({ input: SAMPLE_TOOL_DEFINITION });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.mode).toBe("tool");
      expect(result.data.valid).toBe(true);
      expect(result.data.findings).toEqual([]);
      expect(result.stats).toMatchObject({ valid: true, toolCount: 1, score: 100, errors: 0 });
    }
  });

  it("reports invalid JSON and schema errors without throwing", async () => {
    const badJson = await toolDefinition.execute({ input: "{ not json" });
    expect(badJson.ok).toBe(true);
    if (badJson.ok) {
      expect(badJson.data.mode).toBe("parse-error");
      expect(badJson.data.valid).toBe(false);
      expect(badJson.data.findings[0]?.code).toBe("invalid-json");
    }

    const badSchema = await toolDefinition.execute({
      input: JSON.stringify({ name: "tool", description: "A tool.", inputSchema: {} }),
    });
    expect(badSchema.ok).toBe(true);
    if (badSchema.ok) {
      expect(badSchema.data.valid).toBe(false);
      expect(
        badSchema.data.findings.some((finding) => finding.code === "input-schema-root-type"),
      ).toBe(true);
    }
  });

  it("rejects missing, non-string, and whitespace-only input", async () => {
    const missing = await toolDefinition.execute({});
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.field).toBe("input");

    const nonString = await toolDefinition.execute({ input: 42 });
    expect(nonString.ok).toBe(false);
    if (!nonString.ok) expect(nonString.field).toBe("input");

    const blank = await toolDefinition.execute({ input: "   \n" });
    expect(blank.ok).toBe(false);
    if (!blank.ok) expect(blank.field).toBe("input");
  });

  it("rejects input over the byte cap", async () => {
    const result = await toolDefinition.execute({
      input: "x".repeat(toolDefinition.maxInputBytes + 1),
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("limit");
  });
});
