import { describe, expect, it } from "vitest";
import { handleMessage } from "./protocol.mjs";
import { loadToolDefinitions } from "./server.mjs";

const definitions = await loadToolDefinitions();

describe("mcp stdio discovery", () => {
  it("loads every adapter in src/tools", () => {
    expect(definitions.length).toBeGreaterThanOrEqual(7);
    expect(new Set(definitions.map((definition) => definition.name)).size).toBe(definitions.length);
  });

  it("calls a real adapter through the MCP message envelope", async () => {
    const response = await handleMessage(definitions, {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: "json_formatter",
        arguments: { json: '{"b":2,"a":1}', indent: 0, sortKeys: true },
      },
    });

    expect(response.result.isError).toBe(false);
    const payload = JSON.parse(response.result.content[0].text);
    expect(payload).toEqual({
      ok: true,
      data: '{"a":1,"b":2}',
      stats: { inputBytes: 13, outputBytes: 13, keyCount: 2, lineCount: 1 },
    });
  });

  it("advertises the loaded adapters in tools/list", async () => {
    const response = await handleMessage(definitions, {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/list",
    });

    const names = response.result.tools.map((tool) => tool.name);
    expect(names).toContain("json_formatter");
    expect(names).toContain("json_to_zod");
    expect(names).toContain("cache_control_parser");
  });

  it("invokes every discovered adapter through the message envelope", async () => {
    for (const definition of definitions) {
      const response = await handleMessage(definitions, {
        jsonrpc: "2.0",
        id: definition.name,
        method: "tools/call",
        params: { name: definition.name, arguments: {} },
      });

      expect(response.result, definition.name).toBeDefined();
      const payload = JSON.parse(response.result.content[0].text);
      expect(typeof payload.ok, definition.name).toBe("boolean");
    }
  });
});
