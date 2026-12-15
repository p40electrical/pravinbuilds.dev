import { describe, expect, it } from "vitest";
import { MAX_HTTP_BODY_BYTES } from "./http.ts";
import { handleRequest } from "./index.ts";
import { REMOTE_TOOLS } from "./registry.ts";

const BASE = "https://api.pravinbuilds.dev";

function post(path: string, body: unknown, headers: Record<string, string> = {}): Request {
  return new Request(`${BASE}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

async function readJson(response: Response): Promise<Record<string, unknown>> {
  return (await response.json()) as Record<string, unknown>;
}

describe("MCP API worker", () => {
  it("serves health, service metadata, and OpenAPI", async () => {
    const health = await handleRequest(new Request(`${BASE}/health`));
    expect(health.status).toBe(200);
    expect(await readJson(health)).toMatchObject({
      ok: true,
      service: "pravinbuilds-mcp-api",
      tools: REMOTE_TOOLS.length,
    });

    const root = await handleRequest(new Request(`${BASE}/`));
    expect((await readJson(root)).endpoints).toMatchObject({ mcp: "/mcp" });

    const openapi = await handleRequest(new Request(`${BASE}/openapi.json`));
    expect(openapi.status).toBe(200);
    expect(openapi.headers.get("cache-control")).toBe("public, max-age=300");
    const document = await readJson(openapi);
    expect(document.openapi).toBe("3.1.0");
  });

  it("runs a real adapter through the REST endpoint", async () => {
    const response = await handleRequest(
      post("/v1/json-formatter", { json: '{"b":2,"a":1}', indent: 0, sortKeys: true }),
    );

    expect(response.status).toBe(200);
    expect(await readJson(response)).toEqual({
      ok: true,
      data: '{"a":1,"b":2}',
      stats: { inputBytes: 13, outputBytes: 13, keyCount: 2, lineCount: 1 },
    });
  });

  it("maps REST validation, parse, media type, method, and slug failures", async () => {
    const unknown = await handleRequest(post("/v1/not-a-tool", {}));
    expect(unknown.status).toBe(404);

    const malformed = await handleRequest(post("/v1/json-formatter", "{"));
    expect(malformed.status).toBe(400);
    expect((await readJson(malformed)).error).toMatchObject({ code: "invalid_json" });

    const array = await handleRequest(post("/v1/json-formatter", []));
    expect(array.status).toBe(400);
    expect((await readJson(array)).error).toMatchObject({ code: "invalid_arguments" });

    const text = await handleRequest(
      new Request(`${BASE}/v1/json-formatter`, {
        method: "POST",
        headers: { "content-type": "text/plain" },
        body: "{}",
      }),
    );
    expect(text.status).toBe(415);

    const wrongMethod = await handleRequest(new Request(`${BASE}/v1/json-formatter`));
    expect(wrongMethod.status).toBe(405);
    expect(wrongMethod.headers.get("allow")).toBe("POST, OPTIONS");

    const invalid = await handleRequest(post("/v1/json-formatter", { json: "{" }));
    expect(invalid.status).toBe(400);
    expect((await readJson(invalid)).error).toMatchObject({
      code: "invalid_input",
      field: "json",
    });
  });

  it("rejects oversized bodies before parsing and per-tool overages after parsing", async () => {
    const transport = await handleRequest(
      post("/v1/json-formatter", "x".repeat(MAX_HTTP_BODY_BYTES + 1)),
    );
    expect(transport.status).toBe(413);
    expect((await readJson(transport)).error).toMatchObject({ code: "request_too_large" });

    const toolCap = await handleRequest(post("/v1/json-formatter", { json: "x".repeat(262_145) }));
    expect(toolCap.status).toBe(413);
    expect((await readJson(toolCap)).error).toMatchObject({ code: "input_too_large" });
  });

  it("applies strict CORS headers", async () => {
    const allowed = await handleRequest(
      new Request(`${BASE}/health`, { headers: { Origin: "https://pravinbuilds.dev" } }),
    );
    expect(allowed.headers.get("access-control-allow-origin")).toBe("https://pravinbuilds.dev");
    expect(allowed.headers.get("vary")).toBe("Origin");

    const denied = await handleRequest(
      new Request(`${BASE}/health`, { headers: { Origin: "https://evil.example" } }),
    );
    expect(denied.headers.get("access-control-allow-origin")).toBeNull();

    const preflight = await handleRequest(
      new Request(`${BASE}/v1/json-formatter`, {
        method: "OPTIONS",
        headers: {
          Origin: "https://pravinbuilds.dev",
          "Access-Control-Request-Method": "POST",
        },
      }),
    );
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("access-control-allow-origin")).toBe("https://pravinbuilds.dev");
  });

  it("speaks stateless JSON-RPC MCP", async () => {
    const initialize = await handleRequest(
      post("/mcp", {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { protocolVersion: "2025-06-18", capabilities: {} },
      }),
    );
    expect(initialize.status).toBe(200);
    expect((await readJson(initialize)).result).toMatchObject({
      protocolVersion: "2025-06-18",
      serverInfo: { name: "pravinbuilds-tools" },
    });

    const list = await handleRequest(post("/mcp", { jsonrpc: "2.0", id: 2, method: "tools/list" }));
    const tools = (await readJson(list)).result as { tools: Array<Record<string, unknown>> };
    expect(tools.tools.map((tool) => tool.name)).toContain("json_formatter");
    expect(tools.tools[0]).not.toHaveProperty("execute");

    const call = await handleRequest(
      post("/mcp", {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "json_formatter",
          arguments: { json: '{"b":2,"a":1}', indent: 0, sortKeys: true },
        },
      }),
    );
    const callResult = (await readJson(call)).result as {
      isError: boolean;
      content: Array<{ text: string }>;
    };
    expect(callResult.isError).toBe(false);
    expect(JSON.parse(callResult.content[0].text).data).toBe('{"a":1,"b":2}');
  });

  it("handles notifications, protocol errors, and transport failures", async () => {
    const notification = await handleRequest(
      post("/mcp", { jsonrpc: "2.0", method: "notifications/initialized" }),
    );
    expect(notification.status).toBe(202);
    expect(await notification.text()).toBe("");

    const parseError = await handleRequest(post("/mcp", "{"));
    expect(parseError.status).toBe(400);
    expect((await readJson(parseError)).error).toMatchObject({ code: -32700 });

    const batch = await handleRequest(post("/mcp", []));
    expect(batch.status).toBe(400);
    expect((await readJson(batch)).error).toMatchObject({ code: -32600 });

    const version = await handleRequest(
      post(
        "/mcp",
        { jsonrpc: "2.0", id: 4, method: "tools/list" },
        { "mcp-protocol-version": "1999-01-01" },
      ),
    );
    expect(version.status).toBe(400);
    expect((await readJson(version)).error).toMatchObject({ code: -32600 });

    const unknownTool = await handleRequest(
      post("/mcp", {
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: { name: "not_registered", arguments: {} },
      }),
    );
    expect(unknownTool.status).toBe(200);
    expect((await readJson(unknownTool)).error).toMatchObject({ code: -32602 });

    const wrongMethod = await handleRequest(new Request(`${BASE}/mcp`));
    expect(wrongMethod.status).toBe(405);
    expect(wrongMethod.headers.get("allow")).toBe("POST, OPTIONS");
  });

  it("returns 429 when the rate limiter rejects a request", async () => {
    const env = {
      MCP_RATE_LIMITER: { limit: async () => ({ success: false }) },
    };
    const limited = await handleRequest(
      post("/mcp", { jsonrpc: "2.0", id: 1, method: "tools/list" }),
      env,
    );
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBe("60");
    expect((await readJson(limited)).error).toMatchObject({ code: "rate_limited" });

    const health = await handleRequest(new Request(`${BASE}/health`), env);
    expect(health.status).toBe(200);
  });
});
