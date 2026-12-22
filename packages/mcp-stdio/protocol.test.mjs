import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { handleMessage, publicTools, startServer } from "./protocol.mjs";

function tool(overrides) {
  return {
    name: "demo_tool",
    slug: "demo-tool",
    description: "A local demo tool used to exercise the stdio protocol.",
    exposure: "remote-and-stdio",
    maxInputBytes: 1024,
    inputSchema: {
      type: "object",
      properties: { text: { type: "string" } },
      required: ["text"],
      additionalProperties: false,
    },
    annotations: {
      title: "Demo",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    execute: (input) => ({ ok: true, data: input }),
    ...overrides,
  };
}

const definitions = [
  tool({}),
  tool({ name: "stdio_only_tool", slug: "stdio-only-tool", exposure: "stdio-only" }),
  tool({ name: "server_tool", slug: "server-tool", exposure: "server-assisted" }),
  tool({
    name: "failing_tool",
    slug: "failing-tool",
    execute: () => ({ ok: false, error: "Rejected input.", field: "text" }),
  }),
];

describe("mcp stdio protocol", () => {
  it("lists only remote-and-stdio and stdio-only tools", () => {
    const tools = publicTools(definitions);
    expect(tools.map((entry) => entry.name)).toEqual([
      "demo_tool",
      "failing_tool",
      "stdio_only_tool",
    ]);
    expect(tools[0]).not.toHaveProperty("execute");
  });

  it("negotiates initialize and reports tool capabilities", async () => {
    const response = await handleMessage(definitions, {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test" } },
    });

    expect(response).toMatchObject({
      jsonrpc: "2.0",
      id: 1,
      result: {
        protocolVersion: "2025-06-18",
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "pravinbuilds-tools" },
      },
    });
  });

  it("falls back to the default protocol version for unknown clients", async () => {
    const response = await handleMessage(definitions, {
      jsonrpc: "2.0",
      id: 2,
      method: "initialize",
      params: { protocolVersion: "1999-01-01" },
    });
    expect(response.result.protocolVersion).toBe("2024-11-05");
  });

  it("returns tool results as text content", async () => {
    const response = await handleMessage(definitions, {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "demo_tool", arguments: { text: "hello" } },
    });

    expect(response.result.isError).toBe(false);
    const payload = JSON.parse(response.result.content[0].text);
    expect(payload).toEqual({ ok: true, data: { text: "hello" } });
  });

  it("marks tool-level failures with isError", async () => {
    const response = await handleMessage(definitions, {
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "failing_tool", arguments: {} },
    });

    expect(response.result.isError).toBe(true);
    expect(JSON.parse(response.result.content[0].text).error).toBe("Rejected input.");
  });

  it("rejects unknown tools and non-object arguments as invalid params", async () => {
    const unknown = await handleMessage(definitions, {
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: { name: "missing_tool", arguments: {} },
    });
    expect(unknown.error.code).toBe(-32602);

    const badArgs = await handleMessage(definitions, {
      jsonrpc: "2.0",
      id: 6,
      method: "tools/call",
      params: { name: "demo_tool", arguments: "hello" },
    });
    expect(badArgs.error.code).toBe(-32602);
  });

  it("rejects unknown methods and malformed requests", async () => {
    const unknown = await handleMessage(definitions, {
      jsonrpc: "2.0",
      id: 7,
      method: "resources/list",
    });
    expect(unknown.error.code).toBe(-32601);

    const malformed = await handleMessage(definitions, { id: 8, method: "tools/list" });
    expect(malformed.error.code).toBe(-32600);
  });

  it("does not answer notifications", async () => {
    expect(
      await handleMessage(definitions, { jsonrpc: "2.0", method: "notifications/initialized" }),
    ).toBeNull();
    expect(
      await handleMessage(definitions, { jsonrpc: "2.0", method: "initialize", params: {} }),
    ).toBeNull();
  });

  it("frames newline-delimited requests and parse errors over stdio", async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    const error = new PassThrough();
    const chunks = [];
    output.on("data", (chunk) => chunks.push(chunk));

    const done = startServer(definitions, { input, output, error });
    input.write('{"jsonrpc":"2.0","id":1,"method":"tools/list"}\n');
    input.write("not json\n");
    input.end();
    await done;

    const responses = Buffer.concat(chunks)
      .toString("utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));

    expect(responses).toHaveLength(2);
    expect(responses[0].result.tools).toHaveLength(3);
    expect(responses[1].error.code).toBe(-32700);
  });
});
