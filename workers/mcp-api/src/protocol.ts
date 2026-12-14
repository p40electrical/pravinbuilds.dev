import {
  JSON_RPC_ERROR_CODES as CODES,
  type JsonRpcErrorResponse,
  type McpToolDefinition,
  jsonRpcError,
} from "../../../src/lib/mcp-contract.ts";

export const DEFAULT_PROTOCOL_VERSION = "2025-06-18";
export const SUPPORTED_PROTOCOL_VERSIONS = new Set(["2025-03-26", "2025-06-18"]);
export const SERVER_INFO = { name: "pravinbuilds-tools", version: "0.1.0" };

const REMOTE_EXPOSURES = new Set(["remote-and-stdio", "server-assisted"]);

export interface JsonRpcSuccess {
  jsonrpc: "2.0";
  id: string | number | null;
  result: {
    protocolVersion?: string;
    capabilities?: Record<string, unknown>;
    serverInfo?: { name: string; version: string };
    instructions?: string;
    tools?: unknown;
    content?: Array<{ type: string; text: string }>;
    isError?: boolean;
  };
}

export type JsonRpcResponse = JsonRpcSuccess | JsonRpcErrorResponse;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function requestId(message: Record<string, unknown>): string | number | null {
  return typeof message.id === "string" || typeof message.id === "number" ? message.id : null;
}

export function publicTools(tools: readonly McpToolDefinition[]) {
  return tools
    .filter((tool) => REMOTE_EXPOSURES.has(tool.exposure))
    .map(({ name, description, inputSchema, annotations }) => ({
      name,
      description,
      inputSchema,
      annotations,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function publicToolResult(result: unknown) {
  return {
    content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
    isError: isRecord(result) && result.ok === false,
  };
}

/**
 * Stateless JSON-RPC 2.0 dispatch for the Streamable HTTP transport.
 * Returns `null` for notifications, which the HTTP layer answers with 202 Accepted.
 */
export async function handleMcpMessage(
  tools: readonly McpToolDefinition[],
  message: unknown,
): Promise<JsonRpcResponse | null> {
  if (!isRecord(message) || message.jsonrpc !== "2.0" || typeof message.method !== "string") {
    return jsonRpcError(
      isRecord(message) ? requestId(message) : null,
      CODES.invalidRequest,
      "Invalid JSON-RPC 2.0 request.",
    );
  }

  const isNotification = !Object.hasOwn(message, "id");
  const id = requestId(message);

  switch (message.method) {
    case "initialize": {
      if (isNotification) return null;
      const params = isRecord(message.params) ? message.params : {};
      const requested = params.protocolVersion;
      const protocolVersion =
        typeof requested === "string" && SUPPORTED_PROTOCOL_VERSIONS.has(requested)
          ? requested
          : DEFAULT_PROTOCOL_VERSION;
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion,
          capabilities: { tools: { listChanged: false } },
          serverInfo: SERVER_INFO,
          instructions:
            "Stateless MCP endpoint. Call tools/list to discover tools and tools/call to run one. No session or stream is created.",
        },
      };
    }
    case "notifications/initialized":
      return null;
    case "ping":
      return isNotification ? null : { jsonrpc: "2.0", id, result: {} };
    case "tools/list":
      return isNotification ? null : { jsonrpc: "2.0", id, result: { tools: publicTools(tools) } };
    case "tools/call": {
      if (isNotification) return null;
      const params = message.params;
      if (!isRecord(params) || typeof params.name !== "string") {
        return jsonRpcError(
          id,
          CODES.invalidParams,
          "tools/call requires params.name as a string.",
        );
      }
      const args = params.arguments === undefined ? {} : params.arguments;
      if (!isRecord(args)) {
        return jsonRpcError(id, CODES.invalidParams, "params.arguments must be an object.");
      }

      const definition = tools.find(
        (candidate) => candidate.name === params.name && REMOTE_EXPOSURES.has(candidate.exposure),
      );
      if (!definition) {
        return jsonRpcError(id, CODES.invalidParams, `Unknown tool "${params.name}".`);
      }

      try {
        const result = await definition.execute(args);
        return { jsonrpc: "2.0", id, result: publicToolResult(result) };
      } catch {
        return {
          jsonrpc: "2.0",
          id,
          result: publicToolResult({ ok: false, error: "Tool execution failed." }),
        };
      }
    }
    default:
      return isNotification
        ? null
        : jsonRpcError(id, CODES.methodNotFound, `Unknown method "${message.method}".`);
  }
}
