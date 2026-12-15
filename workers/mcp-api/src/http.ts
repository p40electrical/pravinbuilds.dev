import { MAX_REMOTE_INPUT_BYTES, type McpJsonSchema } from "../../../src/lib/mcp-contract.ts";
import type { Env } from "./types.ts";

/** Transport envelope limit; each adapter still enforces its own decoded-input cap. */
export const MAX_HTTP_BODY_BYTES = MAX_REMOTE_INPUT_BYTES + 65_536;

export const DEFAULT_ALLOWED_ORIGINS = [
  "https://pravinbuilds.dev",
  "https://www.pravinbuilds.dev",
] as const;

export function resolveAllowedOrigins(env: Env): Set<string> {
  const configured = env.ALLOWED_ORIGINS?.split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
  return new Set(configured && configured.length > 0 ? configured : DEFAULT_ALLOWED_ORIGINS);
}

export function corsHeaders(origin: string | null, env: Env): Record<string, string> {
  const headers: Record<string, string> = { Vary: "Origin" };
  if (origin && resolveAllowedOrigins(env).has(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS";
    headers["Access-Control-Allow-Headers"] =
      "Content-Type, Authorization, MCP-Protocol-Version, MCP-Session-Id";
    headers["Access-Control-Max-Age"] = "86400";
  }
  return headers;
}

export function jsonResponse(
  body: unknown,
  status: number,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...headers,
    },
  });
}

export function emptyResponse(status: number, headers: Record<string, string> = {}): Response {
  return new Response(null, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...headers,
    },
  });
}

export function errorResponse(
  status: number,
  code: string,
  message: string,
  headers: Record<string, string> = {},
): Response {
  return jsonResponse({ ok: false, error: { code, message } }, status, headers);
}

export function isJsonContentType(request: Request): boolean {
  const type = request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
  return type === "application/json";
}

export type BodyResult =
  | { ok: true; text: string; bytes: number }
  | { ok: false; status: number; code: string; message: string };

/**
 * Reads a request body with a hard byte ceiling. The Content-Length header is checked first so
 * an oversized request is rejected before the body is buffered or parsed.
 */
export async function readBody(request: Request, maxBytes: number): Promise<BodyResult> {
  const declared = request.headers.get("content-length");
  if (declared !== null) {
    if (!/^\d+$/.test(declared)) {
      return {
        ok: false,
        status: 400,
        code: "invalid_content_length",
        message: "Content-Length must be a non-negative integer.",
      };
    }
    const bytes = Number(declared);
    if (bytes > maxBytes) {
      return {
        ok: false,
        status: 413,
        code: "request_too_large",
        message: `Request body is ${bytes} bytes, over the ${maxBytes}-byte limit.`,
      };
    }
  }

  if (!request.body) return { ok: true, text: "", bytes: 0 };

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return {
        ok: false,
        status: 413,
        code: "request_too_large",
        message: `Request body exceeds the ${maxBytes}-byte limit.`,
      };
    }
    chunks.push(value);
  }

  const buffer = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    buffer.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return { ok: true, text: new TextDecoder().decode(buffer), bytes: total };
}

/**
 * Uses the Workers rate limiting binding when it is configured. Missing or failing bindings fail
 * open; zone-level WAF rate limiting remains the primary guard.
 */
export async function checkRateLimit(
  request: Request,
  env: Env,
  bucket: string,
  headers: Record<string, string>,
): Promise<Response | null> {
  const limiter = env.MCP_RATE_LIMITER;
  if (!limiter) return null;

  const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
  try {
    const { success } = await limiter.limit({ key: `${bucket}:${ip}` });
    if (success) return null;
  } catch {
    return null;
  }

  return jsonResponse(
    {
      ok: false,
      error: { code: "rate_limited", message: "Too many requests. Retry in about a minute." },
    },
    429,
    { ...headers, "Retry-After": "60" },
  );
}

export function successSchema(): Record<string, unknown> {
  return {
    type: "object",
    required: ["ok", "data"],
    properties: {
      ok: { type: "boolean", const: true },
      data: { description: "Tool-specific result." },
      stats: { type: "object", additionalProperties: true },
    },
    additionalProperties: false,
  };
}

export function errorSchema(): McpJsonSchema {
  return {
    type: "object",
    required: ["ok", "error"],
    properties: {
      ok: { type: "boolean", const: false },
      error: {
        type: "object",
        required: ["code", "message"],
        properties: {
          code: { type: "string" },
          message: { type: "string" },
          field: { type: "string" },
          line: { type: "integer" },
          column: { type: "integer" },
        },
        additionalProperties: false,
      },
    },
    additionalProperties: false,
  };
}
