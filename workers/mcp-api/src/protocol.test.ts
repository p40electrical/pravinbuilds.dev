import { describe, expect, it } from "vitest";
import type { JsonRpcErrorResponse, McpToolDefinition } from "../../../src/lib/mcp-contract.ts";
import {
  handleMcpMessage,
  type JsonRpcResponse,
  type JsonRpcSuccess,
  publicTools,
} from "./protocol.ts";

function tool(overrides: Partial<McpToolDefinition> = {}): McpToolDefinition {
  return {
    name: "demo_tool",
    slug: "demo-tool",
    description: "A local demo tool used to exercise the remote protocol.",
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
    execute: (input: unknown) => ({ ok: true, data: input }),
    ...overrides,
  };
}

const definitions = [
  tool(),
  tool({ name: "stdio_only_tool", slug: "stdio-only-tool", exposure: "stdio-only" }),
  tool({ name: "server_tool", slug: "server-tool", exposure: "server-assisted" }),
  tool({
    name: "failing_tool",
    slug: "failing-tool",
    execute: () => ({ ok: false, error: "Rejected input.", field: "text" }),
  }),
  tool({
    name: "throwing_tool",
    slug: "throwing-tool",
    execute: () => {
      throw new Error("boom");
    },
  }),
];

function expectSuccess(response: JsonRpcResponse | null): JsonRpcSuccess {
  if (!response || "error" in response) {
    throw new Error("Expected a JSON-RPC success response.");
  }
  return response;
}

function expectFailure(response: JsonRpcResponse | null): JsonRpcErrorResponse {
  if (!response || "result" in response) {
    throw new Error("Expected a JSON-RPC error response.");
  }
  return response;
}

describe("remote MCP protocol", () => {
  it("lists remote-and-stdio and server-assisted tools only", () => {
    const tools = publicTools(definitions);
    expect(tools.map((entry) => entry.name)).toEqual([
      "demo_tool",
      "failing_tool",
      "server_tool",
      "throwing_tool",
    ]);
    expect(tools[0]).not.toHaveProperty("execute");
  });

  it("negotiates initialize and falls back to the default version", async () => {
    const response = await handleMcpMessage(definitions, {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-03-26" },
    });

    expect(response).toMatchObject({
      jsonrpc: "2.0",
      id: 1,
      result: {
        protocolVersion: "2025-03-26",
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "pravinbuilds-tools" },
      },
    });

    const fallback = expectSuccess(
      await handleMcpMessage(definitions, {
        jsonrpc: "2.0",
        id: 2,
        method: "initialize",
        params: { protocolVersion: "1999-01-01" },
      }),
    );
    expect(fallback.result.protocolVersion).toBe("2025-06-18");
  });

  it("returns tool results as text content and marks failures", async () => {
    const success = expectSuccess(
      await handleMcpMessage(definitions, {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "demo_tool", arguments: { text: "hello" } },
      }),
    );
    expect(success.result.isError).toBe(false);
    expect(JSON.parse(success.result.content?.[0]?.text ?? "")).toEqual({
      ok: true,
      data: { text: "hello" },
    });

    const failure = expectSuccess(
      await handleMcpMessage(definitions, {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: { name: "failing_tool", arguments: {} },
      }),
    );
    expect(failure.result.isError).toBe(true);

    const thrown = expectSuccess(
      await handleMcpMessage(definitions, {
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: { name: "throwing_tool", arguments: {} },
      }),
    );
    expect(thrown.result.isError).toBe(true);
    expect(JSON.parse(thrown.result.content?.[0]?.text ?? "").error).toBe("Tool execution failed.");
  });

  it("rejects unknown and stdio-only tools, bad arguments, and unknown methods", async () => {
    const stdioOnly = expectFailure(
      await handleMcpMessage(definitions, {
        jsonrpc: "2.0",
        id: 6,
        method: "tools/call",
        params: { name: "stdio_only_tool", arguments: {} },
      }),
    );
    expect(stdioOnly.error.code).toBe(-32602);

    const unknown = expectFailure(
      await handleMcpMessage(definitions, {
        jsonrpc: "2.0",
        id: 7,
        method: "tools/call",
        params: { name: "missing_tool", arguments: {} },
      }),
    );
    expect(unknown.error.code).toBe(-32602);

    const badArgs = expectFailure(
      await handleMcpMessage(definitions, {
        jsonrpc: "2.0",
        id: 8,
        method: "tools/call",
        params: { name: "demo_tool", arguments: "hello" },
      }),
    );
    expect(badArgs.error.code).toBe(-32602);

    const badMethod = expectFailure(
      await handleMcpMessage(definitions, {
        jsonrpc: "2.0",
        id: 9,
        method: "resources/list",
      }),
    );
    expect(badMethod.error.code).toBe(-32601);

    const malformed = expectFailure(
      await handleMcpMessage(definitions, { id: 10, method: "tools/list" }),
    );
    expect(malformed.error.code).toBe(-32600);
  });

  it("returns null for notifications", async () => {
    expect(
      await handleMcpMessage(definitions, {
        jsonrpc: "2.0",
        method: "notifications/initialized",
      }),
    ).toBeNull();
    expect(
      await handleMcpMessage(definitions, {
        jsonrpc: "2.0",
        method: "initialize",
        params: {},
      }),
    ).toBeNull();
  });
});
