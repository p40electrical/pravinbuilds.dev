import { describe, expect, it } from "vitest";
import { buildOpenApiDocument } from "./openapi.ts";
import { REMOTE_TOOLS } from "./registry.ts";

describe("OpenAPI document", () => {
  const document = buildOpenApiDocument(REMOTE_TOOLS, "https://api.example.test/");
  const paths = document.paths as Record<string, Record<string, Record<string, unknown>>>;

  it("emits OpenAPI 3.1 with one POST path per remote tool", () => {
    expect(document.openapi).toBe("3.1.0");
    expect(document.servers).toEqual([{ url: "https://api.example.test" }]);
    expect(Object.keys(paths).sort()).toEqual(
      REMOTE_TOOLS.map((tool) => `/v1/${tool.slug}`).sort(),
    );
  });

  it("reuses each adapter schema and exposes byte caps", () => {
    for (const tool of REMOTE_TOOLS) {
      const operation = paths[`/v1/${tool.slug}`]?.post;
      expect(operation?.operationId).toBe(tool.name);
      expect(operation?.["x-mcp-tool"]).toBe(tool.name);
      expect(operation?.["x-max-input-bytes"]).toBe(tool.maxInputBytes);
      const requestBody = operation?.requestBody as {
        content: { "application/json": { schema: unknown } };
      };
      expect(requestBody.content["application/json"].schema).toEqual(tool.inputSchema);
    }
  });

  it("keeps operation ids unique", () => {
    const ids = Object.values(paths).map((path) => path.post?.operationId);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
