import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract.ts";
import { HISTORY_FLOOR, MAX_INPUT_BYTES } from "./logic.ts";
import { toolDefinition } from "./mcp.ts";

describe("gsc-generative-ai-audit-cli MCP adapter", () => {
  it("conforms to the MCP tool contract", () => {
    expect(validateMcpToolDefinition(toolDefinition, "gsc-generative-ai-audit-cli")).toEqual([]);
    expect(toolDefinition.exposure).toBe("remote-and-stdio");
  });

  it("generates a valid bundle with defaults", async () => {
    const result = await toolDefinition.execute({});
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const data = result.data as {
      requestPayload: { scope: string };
      pythonScript: string;
    };
    expect(data.requestPayload.scope).toBe("generativeAi");
    expect(data.pythonScript).toContain(HISTORY_FLOOR);
  });

  it("clamps dates before May 18, 2026 when clampHistoryFloor is true and rejects when false", async () => {
    const clamped = await toolDefinition.execute({
      startDate: "2026-04-15",
      endDate: "2026-06-01",
      clampHistoryFloor: true,
    });
    expect(clamped.ok).toBe(true);
    if (clamped.ok) {
      expect(clamped.stats?.wasClamped).toBe(true);
    }

    const strict = await toolDefinition.execute({
      startDate: "2026-04-15",
      endDate: "2026-06-01",
      clampHistoryFloor: false,
    });
    expect(strict.ok).toBe(false);
    if (!strict.ok) expect(strict.code).toBe("history_floor_violation");
  });

  it("rejects query dimension, unknown arguments, and oversized inputs", async () => {
    const queryDim = await toolDefinition.execute({ dimensions: ["page", "query"] });
    expect(queryDim.ok).toBe(false);

    const unknown = await toolDefinition.execute({ apiKey: "nope" });
    expect(unknown.ok).toBe(false);

    const huge = await toolDefinition.execute({
      pageFilter: "x".repeat(MAX_INPUT_BYTES),
    });
    expect(huge.ok).toBe(false);
  });
});
