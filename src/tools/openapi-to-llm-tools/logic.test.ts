import { describe, expect, it } from "vitest";
import {
  type ConvertOptions,
  type ConvertSuccess,
  convertOpenApiToTools,
  DEFAULT_OPTIONS,
  parseSpec,
  SAMPLE_SPEC,
  sanitizePropertyName,
  sanitizeToolName,
  toolNameFromPath,
} from "./logic";

const BASE: ConvertOptions = { ...DEFAULT_OPTIONS };

function ok(raw: string, options: Partial<ConvertOptions> = {}): ConvertSuccess {
  const result = convertOpenApiToTools(raw, { ...BASE, ...options });
  if (!result.ok) throw new Error(result.error);
  return result;
}

function toolsOf(raw: string, options: Partial<ConvertOptions> = {}): Record<string, unknown>[] {
  return JSON.parse(ok(raw, options).text) as Record<string, unknown>[];
}

const JSON_SPEC = JSON.stringify({
  openapi: "3.1.0",
  info: { title: "Pets", version: "1.0.0" },
  paths: {
    "/pets": {
      get: {
        operationId: "listPets",
        summary: "List pets",
        parameters: [
          {
            name: "limit",
            in: "query",
            required: false,
            schema: { type: ["integer", "null"], maximum: 50 },
          },
        ],
      },
      post: {
        operationId: "createPet",
        summary: "Create a pet",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/Pet" },
            },
          },
        },
      },
    },
    "/pets/{petId}": {
      parameters: [{ name: "petId", in: "path", required: true, schema: { type: "string" } }],
      delete: {
        operationId: "deletePet",
        summary: "Delete a pet",
        deprecated: true,
      },
    },
  },
  components: {
    schemas: {
      Pet: {
        type: "object",
        required: ["name"],
        properties: {
          name: { type: "string" },
          tag: { type: "string", nullable: true },
        },
      },
    },
  },
});

describe("openapi-to-llm-tools parsing", () => {
  it("parses the YAML sample and the JSON form into the same document", () => {
    const yaml = parseSpec(SAMPLE_SPEC);
    expect(yaml.ok).toBe(true);
    if (yaml.ok) {
      expect(yaml.format).toBe("yaml");
      expect(yaml.doc.openapi).toBe("3.0.3");
      expect(Object.keys(yaml.doc.paths as Record<string, unknown>)).toContain("/orders");
    }

    const json = parseSpec(JSON_SPEC);
    expect(json.ok).toBe(true);
    if (json.ok) expect(json.format).toBe("json");
  });

  it("reports a deterministic line and column for malformed YAML and JSON", () => {
    const yaml = parseSpec("openapi: 3.0.3\npaths:\n  /pets:\n   bad-indent\n");
    expect(yaml.ok).toBe(false);
    if (!yaml.ok) {
      expect(yaml.error).toMatch(/Line \d+, Col \d+/);
      expect(yaml.line).toBeGreaterThanOrEqual(1);
      expect(yaml.column).toBeGreaterThanOrEqual(1);
    }

    const json = parseSpec('{\n  "openapi": "3.1.0",\n  "paths": {\n}');
    expect(json.ok).toBe(false);
    if (!json.ok) {
      expect(json.error).toMatch(/Line \d+, Col \d+/);
      expect(json.line).toBeGreaterThanOrEqual(1);
    }
  });

  it("rejects empty input, Swagger 2.0, YAML anchors, and oversized specs", () => {
    const empty = convertOpenApiToTools("   \n", BASE);
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.error).toContain("Paste an OpenAPI spec");
    expect(convertOpenApiToTools("", BASE).ok).toBe(false);

    const swagger = convertOpenApiToTools("swagger: '2.0'\npaths: {}\n", BASE);
    expect(swagger.ok).toBe(false);
    if (!swagger.ok) expect(swagger.error).toContain("Swagger 2.0");

    const anchored = convertOpenApiToTools(
      "openapi: 3.0.0\npaths:\n  /a:\n    get:\n      responses: &ok\n        '200':\n          description: ok\n",
      BASE,
    );
    expect(anchored.ok).toBe(false);
    if (!anchored.ok) expect(anchored.error).toContain("anchors");

    const huge = convertOpenApiToTools(`openapi: 3.0.0\n${"#".repeat(600_001)}`, BASE);
    expect(huge.ok).toBe(false);
    if (!huge.ok) expect(huge.error).toContain("limit");
  });

  it("rejects an OpenAPI document without a paths object", () => {
    const result = convertOpenApiToTools("openapi: 3.1.0\ninfo:\n  title: Empty\n", BASE);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("No paths object");
  });
});

describe("openapi-to-llm-tools conversion", () => {
  it("wraps tools for OpenAI Chat Completions by default and maps params + body", () => {
    const tools = toolsOf(SAMPLE_SPEC);
    expect(tools).toHaveLength(6);
    const create = tools.find(
      (tool) => (tool.function as Record<string, unknown>).name === "create_order",
    );
    expect(create).toBeDefined();
    expect(create?.type).toBe("function");
    const fn = create?.function as Record<string, unknown>;
    expect(String(fn.description)).toMatch(/^POST \/orders — Create an order/);

    const parameters = fn.parameters as Record<string, unknown>;
    expect(parameters.type).toBe("object");
    expect(parameters.additionalProperties).toBe(false);
    const props = parameters.properties as Record<string, Record<string, unknown>>;
    expect(Object.keys(props)).toEqual(["customerEmail", "note", "items"]);
    expect(props.customerEmail.format).toBe("email");
    expect(props.note.type).toEqual(["string", "null"]);
    expect(parameters.required).toEqual(["customerEmail", "items"]);

    const items = props.items as Record<string, unknown>;
    expect(items.type).toBe("array");
    const itemProps = (items.items as Record<string, unknown>).properties as Record<
      string,
      Record<string, unknown>
    >;
    expect(itemProps.sku.type).toBe("string");
    expect(itemProps.giftWrap.default).toBe(false);
  });

  it("includes path-level parameters in every operation and marks path params required", () => {
    const tools = toolsOf(JSON_SPEC);
    expect(tools).toHaveLength(2);
    const list = tools.find(
      (tool) => (tool.function as Record<string, unknown>).name === "list_pets",
    );
    const fn = list?.function as Record<string, Record<string, unknown>>;
    const props = fn.parameters.properties as Record<string, Record<string, unknown>>;
    expect(props.limit.type).toEqual(["integer", "null"]);
    expect(props.limit.maximum).toBe(50);
    expect(fn.parameters.required).toBeUndefined();

    const create = tools.find(
      (tool) => (tool.function as Record<string, unknown>).name === "create_pet",
    );
    if (!create) throw new Error("create_pet tool missing");
    const createFn = create.function as Record<string, Record<string, unknown>>;
    const createProps = createFn.parameters.properties as Record<string, Record<string, unknown>>;
    expect(createProps.name.type).toBe("string");
    expect(createProps.tag.type).toEqual(["string", "null"]);
    expect(ok(JSON_SPEC).stats.deprecatedSkipped).toBe(1);
    expect(ok(JSON_SPEC).skipped[0]?.reason).toBe("deprecated operation");
  });

  it("flattens path, query, header params and prefixes colliding body properties with body_", () => {
    const spec = {
      openapi: "3.0.3",
      info: { title: "Collide", version: "1" },
      paths: {
        "/orders/{id}": {
          post: {
            operationId: "updateOrder",
            parameters: [
              { name: "id", in: "path", required: true, schema: { type: "string" } },
              { name: "X-Trace", in: "header", schema: { type: "string" } },
              { name: "id", in: "query", schema: { type: "integer" } },
            ],
            requestBody: {
              required: true,
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    required: ["id"],
                    properties: {
                      id: { type: "string", description: "Order id in the body" },
                      total: { type: "number" },
                    },
                  },
                },
              },
            },
          },
        },
      },
    };
    const tools = toolsOf(JSON.stringify(spec));
    const fn = tools[0].function as Record<string, Record<string, unknown>>;
    const props = fn.parameters.properties as Record<string, Record<string, unknown>>;
    expect(Object.keys(props)).toEqual(["id", "X-Trace", "id_2", "body_id", "total"]);
    expect(String(props.id.description)).toContain("[path]");
    expect(String(props["X-Trace"].description)).toContain("[header]");
    expect(String(props.id_2.description)).toContain("[query]");
    expect(fn.parameters.required).toEqual(["id", "body_id"]);
  });

  it("nests non-object request bodies under a body property and skips multipart bodies", () => {
    const spec = {
      openapi: "3.1.0",
      info: { title: "Bodies", version: "1" },
      paths: {
        "/batch": {
          post: {
            operationId: "submitBatch",
            requestBody: {
              required: true,
              content: {
                "application/json": {
                  schema: { type: "array", items: { type: "string" } },
                },
              },
            },
          },
        },
        "/upload": {
          post: {
            operationId: "uploadFile",
            requestBody: {
              content: {
                "multipart/form-data": {
                  schema: { type: "object", properties: { file: { type: "string" } } },
                },
              },
            },
          },
        },
      },
    };
    const result = ok(JSON.stringify(spec));
    const tools = JSON.parse(result.text) as Record<string, unknown>[];
    const batchFn = tools[0].function as Record<string, Record<string, unknown>>;
    const batchProps = batchFn.parameters.properties as Record<string, Record<string, unknown>>;
    expect(batchProps.body.type).toBe("array");
    expect(batchFn.parameters.required).toEqual(["body"]);

    const uploadFn = tools[1].function as Record<string, Record<string, unknown>>;
    expect(Object.keys(uploadFn.parameters.properties as Record<string, unknown>)).toEqual([]);
    expect(result.warnings.some((notice) => notice.includes("multipart/form-data"))).toBe(true);
  });

  it("emits Anthropic, OpenAI Responses, and Gemini shapes with the right schema key", () => {
    const anthropic = toolsOf(SAMPLE_SPEC, { provider: "anthropic" });
    expect(anthropic[0]).toHaveProperty("input_schema");
    expect(anthropic[0]).not.toHaveProperty("type");
    expect((anthropic[0].input_schema as Record<string, unknown>).type).toBe("object");

    const responses = toolsOf(SAMPLE_SPEC, { provider: "openai-responses" });
    expect(responses[0].type).toBe("function");
    expect(responses[0]).toHaveProperty("name");
    expect(responses[0]).toHaveProperty("parameters");
    expect(responses[0]).not.toHaveProperty("function");

    const gemini = toolsOf(SAMPLE_SPEC, { provider: "gemini" });
    expect(gemini[0]).toHaveProperty("parametersJsonSchema");
    expect(gemini[0]).not.toHaveProperty("parameters");
    expect((gemini[0].parametersJsonSchema as Record<string, unknown>).type).toBe("object");
  });

  it("applies OpenAI strict mode: all properties required, optional ones nullable, unsupported keywords removed", () => {
    const result = ok(SAMPLE_SPEC, { strict: true, provider: "openai" });
    const tools = JSON.parse(result.text) as Record<string, unknown>[];
    const listFn = tools.find(
      (tool) => (tool.function as Record<string, unknown>).name === "list_orders",
    )?.function as Record<string, Record<string, unknown>>;
    expect(listFn.strict).toBe(true);
    const params = listFn.parameters as Record<string, unknown>;
    const props = params.properties as Record<string, Record<string, unknown>>;
    expect(params.additionalProperties).toBe(false);
    expect(params.required).toEqual(["status", "limit", "cursor", "X-Request-Id"]);
    expect(props.limit.type).toEqual(["integer", "null"]);
    expect(props.limit.default).toBeUndefined();
    expect(props.limit.minimum).toBeUndefined();

    const createTool = tools.find(
      (tool) => (tool.function as Record<string, unknown>).name === "create_order",
    );
    if (!createTool) throw new Error("create_order tool missing");
    const createFn = createTool.function as Record<string, Record<string, unknown>>;
    const createProps = (createFn.parameters as Record<string, Record<string, unknown>>)
      .properties as Record<string, Record<string, unknown>>;
    expect(createProps.customerEmail.format).toBeUndefined();
    expect(createProps.items.minItems).toBeUndefined();
    const itemSchema = createProps.items.items as Record<string, Record<string, unknown>>;
    expect(itemSchema.required).toEqual(["sku", "quantity", "giftWrap"]);
    expect(
      (itemSchema.properties as Record<string, Record<string, unknown>>).giftWrap.type,
    ).toEqual(["boolean", "null"]);
    expect(result.warnings.some((notice) => notice.includes("Strict mode removed keywords"))).toBe(
      true,
    );
  });

  it("strict mode is ignored for non-OpenAI providers", () => {
    const result = ok(SAMPLE_SPEC, { strict: true, provider: "anthropic" });
    const tools = JSON.parse(result.text) as Record<string, unknown>[];
    const schema = tools[0].input_schema as Record<string, Record<string, unknown>>;
    expect(schema.required).toBeUndefined();
    const props = schema.properties as Record<string, Record<string, unknown>>;
    expect(props.limit.type).toBe("integer");
    expect(props.limit.minimum).toBe(1);
    expect(tools[0].strict).toBeUndefined();
  });

  it("filters by method and tag, skips x-llm-tool: false and deprecated operations", () => {
    const reads = ok(SAMPLE_SPEC, { methods: ["get"] });
    expect(reads.stats.toolCount).toBe(3);
    expect(reads.stats.filteredOut).toBe(4);

    const customers = ok(SAMPLE_SPEC, { includeTags: ["customers"] });
    expect(customers.stats.toolCount).toBe(1);
    expect(customers.tools[0].function).toMatchObject({ name: "list_customer_orders" });

    const all = ok(SAMPLE_SPEC);
    expect(all.stats.extensionSkipped).toBe(1);
    expect(all.skipped.some((item) => item.path === "/internal/reindex")).toBe(true);
    expect(all.warnings.some((notice) => notice.includes("No operations matched"))).toBe(false);

    const none = ok(SAMPLE_SPEC, { includeTags: ["billing"] });
    expect(none.stats.toolCount).toBe(0);
    expect(none.text.trim()).toBe("[]");
    expect(none.warnings.some((notice) => notice.includes("No operations matched"))).toBe(true);
  });

  it("honours x-llm-tool name and description overrides and keeps names unique", () => {
    const spec = {
      openapi: "3.1.0",
      info: { title: "Overrides", version: "1" },
      paths: {
        "/a": {
          get: {
            operationId: "searchItems",
            summary: "Search items",
            "x-llm-tool": { name: "findCatalogItems", description: "Find catalog items by query." },
          },
          post: { operationId: "searchItems", summary: "Duplicate id" },
          put: { operationId: "searchItems", summary: "Third duplicate id" },
        },
      },
    };
    const result = ok(JSON.stringify(spec));
    const tools = JSON.parse(result.text) as Record<string, unknown>[];
    const first = tools[0].function as Record<string, unknown>;
    expect(first.name).toBe("find_catalog_items");
    expect(first.description).toBe("Find catalog items by query.");
    expect((tools[1].function as Record<string, unknown>).name).toBe("search_items");
    expect((tools[2].function as Record<string, unknown>).name).toBe("search_items_2");
    expect(result.warnings.some((notice) => notice.includes("Duplicate tool name"))).toBe(true);
  });

  it("handles allOf, oneOf, recursive $ref cycles, and unresolved $refs without crashing", () => {
    const spec = {
      openapi: "3.1.0",
      info: { title: "Composition", version: "1" },
      paths: {
        "/nodes": {
          post: {
            operationId: "createNode",
            requestBody: {
              required: true,
              content: {
                "application/json": {
                  schema: {
                    allOf: [
                      { $ref: "#/components/schemas/Base" },
                      {
                        type: "object",
                        properties: {
                          parent: { $ref: "#/components/schemas/Node" },
                          mode: { oneOf: [{ type: "string" }, { type: "integer" }] },
                          missing: { $ref: "#/components/schemas/Nope" },
                        },
                      },
                    ],
                  },
                },
              },
            },
          },
        },
      },
      components: {
        schemas: {
          Base: {
            type: "object",
            required: ["id"],
            properties: { id: { type: "string" }, label: { type: "string" } },
          },
          Node: {
            type: "object",
            properties: { child: { $ref: "#/components/schemas/Node" } },
          },
        },
      },
    };
    const result = ok(JSON.stringify(spec));
    const fn = result.tools[0].function as Record<string, Record<string, unknown>>;
    const props = fn.parameters.properties as Record<string, Record<string, unknown>>;
    expect(Object.keys(props)).toContain("id");
    expect(Object.keys(props)).toContain("label");
    expect(fn.parameters.required).toEqual(["id"]);
    expect(props.mode.anyOf).toHaveLength(2);
    expect(props.mode.oneOf).toBeUndefined();
    expect(result.warnings.some((notice) => notice.includes("Recursive $ref"))).toBe(true);
    expect(result.warnings.some((notice) => notice.includes("Unresolved $ref"))).toBe(true);
  });

  it("keeps Unicode names, descriptions, and enum values intact", () => {
    const spec = {
      openapi: "3.0.3",
      info: { title: "Unicode API", version: "1" },
      paths: {
        "/उपयोगकर्ता/{नाम}": {
          get: {
            operationId: "getउपभोगता",
            summary: "Fetch naïve café profile 🚀",
            parameters: [
              {
                name: "नाम",
                in: "path",
                required: true,
                description: "Nom de l'utilisateur",
                schema: { type: "string" },
              },
              {
                name: "rôle",
                in: "query",
                schema: { type: "string", enum: ["café", "naïve"] },
              },
            ],
          },
        },
      },
    };
    const tools = toolsOf(JSON.stringify(spec));
    const fn = tools[0].function as Record<string, Record<string, unknown>>;
    expect(String(fn.name)).toMatch(/^[a-z0-9_]+$/);
    expect(String(fn.description)).toContain("naïve café profile 🚀");
    const props = fn.parameters.properties as Record<string, Record<string, unknown>>;
    // Parameter names must be ASCII for function-calling APIs; descriptions and enums stay untouched.
    expect(Object.keys(props)).toEqual(["param", "r_le"]);
    expect(String(props.param.description)).toContain("[path]");
    expect(String(props.param.description)).toContain("Nom de l'utilisateur");
    expect(props.r_le.enum).toEqual(["café", "naïve"]);
  });

  it("cuts deep schemas at the depth limit and caps very large specs at 500 tools", () => {
    let deep: Record<string, unknown> = { type: "string" };
    for (let index = 0; index < 80; index++) {
      deep = { type: "object", properties: { child: deep } };
    }
    const deepSpec = {
      openapi: "3.1.0",
      info: { title: "Deep", version: "1" },
      paths: {
        "/deep": {
          post: {
            operationId: "postDeep",
            requestBody: {
              required: true,
              content: { "application/json": { schema: deep } },
            },
          },
        },
      },
    };
    const deepResult = ok(JSON.stringify(deepSpec));
    expect(JSON.stringify(deepResult.tools).length).toBeLessThan(20_000);

    const paths: Record<string, unknown> = {};
    for (let index = 0; index < 620; index++) {
      paths[`/items/${index}`] = {
        get: { operationId: `getItem${index}`, summary: `Get item ${index}` },
      };
    }
    const big = ok(
      JSON.stringify({ openapi: "3.1.0", info: { title: "Big", version: "1" }, paths }),
    );
    expect(big.stats.toolCount).toBe(500);
    expect(big.warnings.some((notice) => notice.includes("first 500 operations"))).toBe(true);
  });

  it("compact mode shortens descriptions and drops defaults", () => {
    const full = ok(SAMPLE_SPEC);
    const compact = ok(SAMPLE_SPEC, { compact: true });
    expect(compact.stats.estimatedTokens).toBeLessThan(full.stats.estimatedTokens);
    const tools = JSON.parse(compact.text) as Record<string, unknown>[];
    const listFn = tools.find(
      (tool) => (tool.function as Record<string, unknown>).name === "list_orders",
    )?.function as Record<string, Record<string, unknown>>;
    const props = listFn?.parameters.properties as Record<string, Record<string, unknown>>;
    expect(props.limit.default).toBeUndefined();
    expect(String(listFn?.description).length).toBeLessThanOrEqual(100);
  });
});

describe("openapi-to-llm-tools naming helpers", () => {
  it("sanitizes tool names across camelCase, punctuation, digits, and length", () => {
    expect(sanitizeToolName("getOrderById")).toBe("get_order_by_id");
    expect(sanitizeToolName("HTTPRequest")).toBe("http_request");
    expect(sanitizeToolName("123-start")).toBe("tool_123_start");
    expect(sanitizeToolName("!!!")).toBe("operation");
    expect(sanitizeToolName("a".repeat(100)).length).toBe(64);
    expect(sanitizeToolName("fetch-user.profile")).toBe("fetch_user_profile");
  });

  it("derives a method + path tool name and sanitizes property names", () => {
    expect(toolNameFromPath("get", "/orders/{orderId}/items")).toBe("get_orders_by_orderId_items");
    expect(sanitizePropertyName("X-Request-Id")).toBe("X-Request-Id");
    expect(sanitizePropertyName("1st place")).toBe("p_1st_place");
    expect(sanitizePropertyName("   ")).toBe("param");
    expect(sanitizePropertyName("x".repeat(90)).length).toBeLessThanOrEqual(64);
  });
});
