import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { SAMPLE_INPUT } from "./logic";
import { toolDefinition } from "./mcp";

describe("json-to-openapi MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "json-to-openapi")).toEqual([]);
  });

  it("renders a YAML spec from NDJSON response samples", async () => {
    const result = await toolDefinition.execute({
      json: SAMPLE_INPUT,
      path: "/api/v1/orders/{orderId}",
      method: "get",
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data).toContain("openapi: 3.1.0");
      expect(result.data).toContain("/api/v1/orders/{orderId}");
      expect(result.stats?.sampleCount).toBe(3);
    }
  });

  it("renders JSON when requested", async () => {
    const result = await toolDefinition.execute({
      json: '{"id":1}',
      path: "/health",
      outputFormat: "json",
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      const document = JSON.parse(result.data) as { openapi?: string };
      expect(document.openapi).toBe("3.1.0");
    }
  });

  it("rejects a path that does not start with a slash", async () => {
    const result = await toolDefinition.execute({ json: "{}", path: "orders" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('start with "/"');
  });

  it("rejects input over the byte cap before parsing", async () => {
    const result = await toolDefinition.execute({
      json: "x".repeat(toolDefinition.maxInputBytes + 1),
      path: "/health",
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("limit");
  });
});
