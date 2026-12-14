import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { toolDefinition } from "./mcp";

describe("cache-control-parser MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "cache-control-parser")).toEqual([]);
  });

  it("explains browser and shared freshness", async () => {
    const result = await toolDefinition.execute({
      header: "public, max-age=300, s-maxage=3600",
      ageSeconds: 120,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.freshness.browserLifetimeSeconds).toBe(300);
      expect(result.data.freshness.sharedLifetimeSeconds).toBe(3600);
      expect(result.data.freshness.browserRemainingSeconds).toBe(180);
      expect(result.data.freshness.sharedRemainingSeconds).toBe(3480);
    }
  });

  it("lets CDN-Cache-Control override the shared lifetime", async () => {
    const result = await toolDefinition.execute({
      header: "public, max-age=60, s-maxage=600",
      cdnHeader: "max-age=30",
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.freshness.sharedLifetimeSource).toBe("cdn-cache-control");
      expect(result.data.freshness.sharedLifetimeSeconds).toBe(30);
    }
  });

  it("rejects a negative Age value", async () => {
    const result = await toolDefinition.execute({ header: "max-age=60", ageSeconds: -1 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.field).toBe("ageSeconds");
  });

  it("rejects a header over the byte cap", async () => {
    const result = await toolDefinition.execute({
      header: "x".repeat(toolDefinition.maxInputBytes + 1),
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("limit");
  });
});
