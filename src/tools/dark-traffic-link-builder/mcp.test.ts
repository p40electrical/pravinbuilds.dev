import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract.ts";
import { toolDefinition } from "./mcp.ts";

describe("dark-traffic-link-builder mcp", () => {
  it("conforms to the shared MCP tool contract", () => {
    expect(validateMcpToolDefinition(toolDefinition, "dark-traffic-link-builder")).toEqual([]);
  });

  it("generates tracking links and snippets for valid input", async () => {
    const result = await toolDefinition.execute({
      baseUrl: "https://example.com/pricing",
      platforms: ["claude", "perplexity"],
      utmCampaign: "geo-launch",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.links).toHaveLength(2);
    expect(result.data.ga4.channelSourceRegex).toContain("claude");
    expect(result.stats?.linkCount).toBe(2);
  });

  it("rejects missing baseUrl and invalid platform IDs", async () => {
    const missing = await toolDefinition.execute({});
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.field).toBe("baseUrl");

    const badPlatform = await toolDefinition.execute({
      baseUrl: "https://example.com",
      platforms: ["unknown-ai"],
    });
    expect(badPlatform.ok).toBe(false);
    if (!badPlatform.ok) expect(badPlatform.field).toBe("platforms");
  });

  it("enforces the byte cap before parsing", async () => {
    const oversized = await toolDefinition.execute({
      baseUrl: `https://example.com/?q=${"a".repeat(2000)}`,
      customSources: ["x".repeat(60)],
    });
    expect(oversized.ok).toBe(true);

    const tooBig = await toolDefinition.execute({
      baseUrl: `https://example.com/?q=${"a".repeat(33_000)}`,
    });
    expect(tooBig.ok).toBe(false);
  });
});
