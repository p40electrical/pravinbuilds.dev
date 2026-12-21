import { createInterface } from "node:readline";
import { JSON_RPC_ERROR_CODES as CODES, jsonRpcError } from "../../src/lib/mcp-contract.ts";

export const DEFAULT_PROTOCOL_VERSION = "2024-11-05";
export const SERVER_INFO = { name: "pravinbuilds-tools", version: "0.1.0" };

const SUPPORTED_PROTOCOL_VERSIONS = new Set(["2024-11-05", "2025-03-26", "2025-06-18"]);

const STDIO_EXPOSURES = new Set(["remote-and-stdio", "stdio-only"]);

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function requestId(message) {
  return typeof message.id === "string" || typeof message.id === "number" ? message.id : null;
}

export function exposesOverStdio(definition) {
  return STDIO_EXPOSURES.has(definition.exposure);
}

export function publicTools(definitions) {
  return definitions
    .filter(exposesOverStdio)
    .map(({ name, description, inputSchema, annotations }) => ({
      name,
      description,
      inputSchema,
      annotations,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function publicToolResult(result) {
  return {
    content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
    isError: result?.ok === false,
  };
}

export async function handleMessage(definitions, message) {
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
      const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.has(requested)
        ? requested
        : DEFAULT_PROTOCOL_VERSION;
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion,
          capabilities: { tools: { listChanged: false } },
          serverInfo: SERVER_INFO,
        },
      };
    }
    case "notifications/initialized":
      return null;
    case "ping":
      return isNotification ? null : { jsonrpc: "2.0", id, result: {} };
    case "tools/list":
      return isNotification
        ? null
        : { jsonrpc: "2.0", id, result: { tools: publicTools(definitions) } };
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

      const definition = definitions.find(
        (candidate) => candidate.name === params.name && exposesOverStdio(candidate),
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

export function createServer(definitions) {
  return {
    handle: (message) => handleMessage(definitions, message),
    start: (streams) => startServer(definitions, streams),
  };
}

/**
 * Newline-delimited JSON-RPC 2.0 on stdin/stdout. Protocol traffic is the only thing written
 * to stdout; diagnostics go to stderr so an MCP client never sees an unparseable line.
 */
export function startServer(definitions, streams = {}) {
  const input = streams.input ?? process.stdin;
  const output = streams.output ?? process.stdout;
  const error = streams.error ?? process.stderr;

  const write = (payload) => {
    output.write(`${JSON.stringify(payload)}\n`);
  };

  const lines = createInterface({ input, crlfDelay: Number.POSITIVE_INFINITY });
  let queue = Promise.resolve();

  lines.on("line", (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;

    queue = queue
      .then(async () => {
        let message;
        try {
          message = JSON.parse(trimmed);
        } catch {
          write(jsonRpcError(null, CODES.parseError, "Parse error."));
          return;
        }
        const response = await handleMessage(definitions, message);
        if (response) write(response);
      })
      .catch((cause) => {
        error.write(`[mcp-stdio] ${cause instanceof Error ? cause.message : String(cause)}\n`);
        write(jsonRpcError(null, CODES.internalError, "Internal error."));
      });
  });

  return new Promise((resolve) => {
    lines.on("close", () => {
      queue.then(resolve, resolve);
    });
  });
}
