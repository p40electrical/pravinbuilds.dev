import type { McpToolDefinition } from "../../../src/lib/mcp-contract.ts";
import { errorSchema, successSchema } from "./http.ts";

export const DEFAULT_API_URL = "https://api.pravinbuilds.dev";

export function buildOpenApiDocument(
  tools: readonly McpToolDefinition[],
  apiUrl = DEFAULT_API_URL,
): Record<string, unknown> {
  const base = apiUrl.replace(/\/$/, "");
  const paths: Record<string, unknown> = {};

  for (const tool of tools) {
    paths[`/v1/${tool.slug}`] = {
      post: {
        tags: ["tools"],
        operationId: tool.name,
        summary: tool.annotations.title ?? tool.name,
        description: `${tool.description}\n\nInput cap: ${tool.maxInputBytes} UTF-8 bytes.`,
        "x-mcp-tool": tool.name,
        "x-max-input-bytes": tool.maxInputBytes,
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: tool.inputSchema,
            },
          },
        },
        responses: {
          "200": {
            description: "Tool result",
            content: { "application/json": { schema: successSchema() } },
          },
          "400": {
            description: "Invalid arguments or malformed JSON",
            content: {
              "application/json": { schema: { $ref: "#/components/schemas/ErrorResponse" } },
            },
          },
          "413": {
            description: "Request body over the transport or tool byte cap",
            content: {
              "application/json": { schema: { $ref: "#/components/schemas/ErrorResponse" } },
            },
          },
          "429": {
            description: "Rate limited",
            content: {
              "application/json": { schema: { $ref: "#/components/schemas/ErrorResponse" } },
            },
          },
          "500": {
            description: "Unexpected tool failure",
            content: {
              "application/json": { schema: { $ref: "#/components/schemas/ErrorResponse" } },
            },
          },
        },
      },
    };
  }

  return {
    openapi: "3.1.0",
    jsonSchemaDialect: "https://json-schema.org/draft/2020-12/schema",
    info: {
      title: "PravinBuilds Tool API",
      version: "0.1.0",
      description:
        "Stateless HTTP API for the pravinbuilds.dev utility tools. Each endpoint runs the same pure logic as the browser tool and returns JSON; inputs are not logged. Tools that handle secrets or multi-megabyte payloads are available only through the local stdio MCP server and are not listed here.",
    },
    servers: [{ url: base }],
    tags: [{ name: "tools", description: "One endpoint per remote-capable tool." }],
    paths,
    components: {
      schemas: {
        ErrorResponse: errorSchema(),
      },
    },
  };
}
