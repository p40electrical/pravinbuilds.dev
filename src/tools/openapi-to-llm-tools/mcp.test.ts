import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { SAMPLE_SPEC } from "./logic";
import { toolDefinition } from "./mcp";

describe("openapi-to-llm-tools MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "openapi-to-llm-tools")).toEqual([]);
  });

  it("converts the YAML sample into OpenAI tools", async () => {
    const result = await toolDefinition.execute({ spec: SAMPLE_SPEC });
    expect(result.ok).toBe(true);
    if (result.ok) {
      const tools = JSON.parse(result.data) as Array<{
        type: string;
        function: { name: string };
      }>;
      expect(tools).toHaveLength(6);
      expect(tools[0].type).toBe("function");
      expect(result.stats?.toolCount).toBe(6);
    }
  });

  it("supports provider, method, and tag options", async () => {
    const result = await toolDefinition.execute({
      spec: SAMPLE_SPEC,
      provider: "anthropic",
      methods: ["get"],
      includeTags: ["customers"],
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      const tools = JSON.parse(result.data) as Array<{
        name: string;
        input_schema: { type: string };
      }>;
      expect(tools).toHaveLength(1);
      expect(tools[0].name).toBe("list_customer_orders");
      expect(tools[0].input_schema.type).toBe("object");
    }
  });

  it("rejects invalid input with useful errors", async () => {
    const badProvider = await toolDefinition.execute({ spec: SAMPLE_SPEC, provider: "cohere" });
    expect(badProvider.ok).toBe(false);

    const badMethod = await toolDefinition.execute({ spec: SAMPLE_SPEC, methods: ["fetch"] });
    expect(badMethod.ok).toBe(false);

    const badSpec = await toolDefinition.execute({ spec: "swagger: '2.0'\npaths: {}\n" });
    expect(badSpec.ok).toBe(false);
    if (!badSpec.ok) expect(badSpec.error).toContain("Swagger 2.0");
  });

  it("rejects input over the byte cap before parsing", async () => {
    const result = await toolDefinition.execute({
      spec: "x".repeat(toolDefinition.maxInputBytes + 1),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("limit");
  });
});
