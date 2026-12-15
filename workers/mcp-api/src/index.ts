import {
  JSON_RPC_ERROR_CODES as CODES,
  jsonRpcError,
  type McpToolDefinition,
  restErrorEnvelope,
} from "../../../src/lib/mcp-contract.ts";
import {
  checkRateLimit,
  corsHeaders,
  emptyResponse,
  errorResponse,
  isJsonContentType,
  jsonResponse,
  MAX_HTTP_BODY_BYTES,
  readBody,
} from "./http.ts";
import { buildOpenApiDocument } from "./openapi.ts";
import { handleMcpMessage, SUPPORTED_PROTOCOL_VERSIONS } from "./protocol.ts";
import { REMOTE_TOOLS, TOOLS_BY_SLUG } from "./registry.ts";
import type { Env } from "./types.ts";

const SERVICE_NAME = "pravinbuilds-mcp-api";
const SERVICE_VERSION = "0.1.0";

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function jsonRpcStatus(response: unknown): number {
  if (isRecord(response) && isRecord(response.error)) {
    if (response.error.code === CODES.invalidRequest) return 400;
  }
  return 200;
}

function methodNotAllowed(allow: string, headers: Record<string, string>): Response {
  return errorResponse(405, "method_not_allowed", "Method not allowed.", {
    ...headers,
    Allow: allow,
  });
}

async function handleMcp(
  request: Request,
  env: Env,
  headers: Record<string, string>,
): Promise<Response> {
  const limited = await checkRateLimit(request, env, "mcp", headers);
  if (limited) return limited;

  if (!isJsonContentType(request)) {
    return errorResponse(415, "unsupported_media_type", "Content-Type must be application/json.", {
      ...headers,
    });
  }

  const protocolVersion = request.headers.get("mcp-protocol-version");
  if (protocolVersion && !SUPPORTED_PROTOCOL_VERSIONS.has(protocolVersion)) {
    return jsonResponse(
      jsonRpcError(
        null,
        CODES.invalidRequest,
        `Unsupported MCP-Protocol-Version "${protocolVersion}".`,
      ),
      400,
      headers,
    );
  }

  const body = await readBody(request, MAX_HTTP_BODY_BYTES);
  if (!body.ok) {
    return errorResponse(body.status, body.code, body.message, headers);
  }

  let message: unknown;
  try {
    message = JSON.parse(body.text);
  } catch {
    return jsonResponse(jsonRpcError(null, CODES.parseError, "Parse error."), 400, headers);
  }

  if (Array.isArray(message)) {
    return jsonResponse(
      jsonRpcError(null, CODES.invalidRequest, "Batch JSON-RPC requests are not supported."),
      400,
      headers,
    );
  }

  const response = await handleMcpMessage(REMOTE_TOOLS, message);
  if (response === null) return emptyResponse(202, headers);
  return jsonResponse(response, jsonRpcStatus(response), headers);
}

async function handleRest(
  request: Request,
  tool: McpToolDefinition,
  env: Env,
  headers: Record<string, string>,
): Promise<Response> {
  const limited = await checkRateLimit(request, env, "rest", headers);
  if (limited) return limited;

  if (!isJsonContentType(request)) {
    return errorResponse(415, "unsupported_media_type", "Content-Type must be application/json.", {
      ...headers,
    });
  }

  const body = await readBody(request, MAX_HTTP_BODY_BYTES);
  if (!body.ok) {
    return errorResponse(body.status, body.code, body.message, headers);
  }

  let args: unknown;
  try {
    args = JSON.parse(body.text);
  } catch {
    return errorResponse(400, "invalid_json", "Request body must be valid JSON.", headers);
  }

  if (args === null || typeof args !== "object" || Array.isArray(args)) {
    return errorResponse(
      400,
      "invalid_arguments",
      "Request body must be a JSON object of tool arguments.",
      headers,
    );
  }

  try {
    const result = await tool.execute(args);
    if (!result.ok) {
      const tooLarge = result.code === "input_too_large";
      return jsonResponse(
        restErrorEnvelope(result, tooLarge ? "input_too_large" : "invalid_input"),
        tooLarge ? 413 : 400,
        headers,
      );
    }
    return jsonResponse(result, 200, headers);
  } catch {
    return errorResponse(500, "internal_error", "Tool execution failed.", headers);
  }
}

/**
 * Stateless HTTP surface for remote MCP and REST callers.
 *
 * Order of operations: CORS and routing, method and content-type checks, rate limiting,
 * byte-capped body reads, JSON parsing, then the pure tool adapters.
 */
export async function handleRequest(request: Request, env: Env = {}): Promise<Response> {
  const url = new URL(request.url);
  const headers = corsHeaders(request.headers.get("origin"), env);

  if (request.method === "OPTIONS") {
    return emptyResponse(204, headers);
  }

  const rawPath = url.pathname;
  const path = rawPath.length > 1 ? rawPath.replace(/\/+$/, "") : rawPath;

  if (path === "/") {
    if (request.method !== "GET") return methodNotAllowed("GET, OPTIONS", headers);
    return jsonResponse(
      {
        ok: true,
        service: SERVICE_NAME,
        version: SERVICE_VERSION,
        tools: REMOTE_TOOLS.length,
        endpoints: {
          mcp: "/mcp",
          openapi: "/openapi.json",
          health: "/health",
          rest: "/v1/<tool-slug>",
        },
      },
      200,
      headers,
    );
  }

  if (path === "/health") {
    if (request.method !== "GET") return methodNotAllowed("GET, OPTIONS", headers);
    return jsonResponse(
      {
        ok: true,
        service: SERVICE_NAME,
        version: SERVICE_VERSION,
        tools: REMOTE_TOOLS.length,
        protocolVersion: "2025-06-18",
      },
      200,
      headers,
    );
  }

  if (path === "/openapi.json") {
    if (request.method !== "GET") return methodNotAllowed("GET, OPTIONS", headers);
    return jsonResponse(buildOpenApiDocument(REMOTE_TOOLS, env.API_URL), 200, {
      ...headers,
      "Cache-Control": "public, max-age=300",
    });
  }

  if (path === "/mcp") {
    if (request.method !== "POST") return methodNotAllowed("POST, OPTIONS", headers);
    return handleMcp(request, env, headers);
  }

  if (path.startsWith("/v1/")) {
    if (request.method !== "POST") return methodNotAllowed("POST, OPTIONS", headers);
    const slug = path.slice(4);
    if (!slug || slug.includes("/")) {
      return errorResponse(404, "not_found", "Unknown tool endpoint.", headers);
    }
    const tool = TOOLS_BY_SLUG.get(slug);
    if (!tool) {
      return errorResponse(404, "not_found", "Unknown tool endpoint.", headers);
    }
    return handleRest(request, tool, env, headers);
  }

  return errorResponse(404, "not_found", "Unknown endpoint.", headers);
}

export default {
  fetch: handleRequest,
};
