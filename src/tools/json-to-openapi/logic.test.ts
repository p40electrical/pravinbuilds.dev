import { describe, expect, it } from "vitest";
import {
  DEFAULT_INFERENCE,
  type JsonSchemaNode,
  type OpenApiBuildOptions,
  SAMPLE_INPUT,
  buildSpecText,
  generateOpenApiSpec,
  inferSchema,
  parseJsonSamples,
  toYaml,
} from "./logic";

const BASE_OPTIONS: OpenApiBuildOptions = {
  method: "get",
  path: "/api/v1/orders/{orderId}",
  statusCode: 200,
  title: "Legacy Orders API",
  apiVersion: "1.0.0",
  serverUrl: "https://api.example.com",
  inference: DEFAULT_INFERENCE,
};

interface OperationShape {
  summary: string;
  responses: Record<
    string,
    { description: string; content?: { "application/json": { schema: JsonSchemaNode } } }
  >;
}

function documentOf(samples: unknown[], options: OpenApiBuildOptions = BASE_OPTIONS) {
  const built = generateOpenApiSpec(samples, options);
  if (!built.ok) throw new Error(built.error);
  return JSON.parse(JSON.stringify(built.document)) as {
    openapi: string;
    paths: Record<string, Record<string, OperationShape>>;
  };
}

describe("json-to-openapi inference", () => {
  it("infers a sorted object schema and marks every present key required", () => {
    const schema = inferSchema([{ zeta: 1, alpha: "x", nested: { b: true, a: 2 } }]);
    expect(schema.type).toBe("object");
    expect(Object.keys(schema.properties ?? {})).toEqual(["alpha", "nested", "zeta"]);
    expect(schema.required).toEqual(["alpha", "nested", "zeta"]);
    expect(Object.keys(schema.properties?.nested.properties ?? {})).toEqual(["a", "b"]);
  });

  it("merges samples: required is the intersection, missing keys stay optional", () => {
    const schema = inferSchema([
      { id: 1, status: "paid" },
      { id: 2, status: "paid", email: "ada@example.com" },
      { id: 3, status: "refunded" },
      { id: 4, status: "fulfilled" },
    ]);
    expect(schema.required).toEqual(["id", "status"]);
    expect(schema.properties?.email.type).toBe("string");
    expect(schema.properties?.email.format).toBe("email");
    expect(schema.properties?.id.type).toBe("integer");
    expect(schema.properties?.status.enum).toEqual(["paid", "refunded", "fulfilled"]);
  });

  it("uses OpenAPI 3.1 type arrays for values that are sometimes null", () => {
    const schema = inferSchema([{ note: null }, { note: "Leave at reception" }]);
    expect(schema.properties?.note.type).toEqual(["string", "null"]);
  });

  it("detects formats, integers, and mixed types", () => {
    const schema = inferSchema([
      {
        email: "ada@example.com",
        id: "3f7c1e04-9d2b-4a6e-8c1f-0b7a2d9e4c11",
        url: "https://carrier.example/track/8f3ca1",
        at: "2026-11-02T09:14:07Z",
        day: "2026-11-02",
        quantity: 2,
        unitPrice: 24.5,
        mixed: 1,
      },
      { mixed: "one" },
    ]);
    expect(schema.properties?.email.format).toBe("email");
    expect(schema.properties?.id.format).toBe("uuid");
    expect(schema.properties?.url.format).toBe("uri");
    expect(schema.properties?.at.format).toBe("date-time");
    expect(schema.properties?.day.format).toBe("date");
    expect(schema.properties?.quantity.type).toBe("integer");
    expect(schema.properties?.unitPrice.type).toBe("number");
    expect(schema.properties?.mixed.anyOf).toHaveLength(2);
  });

  it("emits an empty items schema for empty arrays and merges array elements", () => {
    expect(inferSchema([{ rows: [] }]).properties?.rows).toEqual({ type: "array", items: {} });

    const merged = inferSchema([
      { lineItems: [{ sku: "A", quantity: 1 }] },
      { lineItems: [{ sku: "B", quantity: 2, discount: 0.1 }] },
    ]);
    const items = merged.properties?.lineItems.items;
    expect(items?.required).toEqual(["quantity", "sku"]);
    expect(Object.keys(items?.properties ?? {})).toEqual(["discount", "quantity", "sku"]);
  });

  it("does not turn distinct names into enums", () => {
    const schema = inferSchema([
      { name: "Ada" },
      { name: "Grace" },
      { name: "Alan" },
      { name: "Edsger" },
    ]);
    expect(schema.properties?.name.enum).toBeUndefined();
  });

  it("caps schema depth instead of overflowing the stack on deep payloads", () => {
    let deep: unknown = { leaf: true };
    for (let index = 0; index < 200; index++) deep = { child: deep };
    const schema = inferSchema([deep]);
    expect(schema.type).toBe("object");
    expect(schema.properties?.child.type).toBe("object");
  });

  it("handles a large array payload without dropping fields", () => {
    const payload = Array.from({ length: 5000 }, (_, index) => ({
      id: index,
      name: `user-${index}`,
    }));
    const parsed = parseJsonSamples(JSON.stringify(payload));
    expect(parsed.ok).toBe(true);
    const built = generateOpenApiSpec(parsed.ok ? parsed.samples : [], BASE_OPTIONS);
    if (!built.ok) throw new Error(built.error);
    expect(built.stats.sampleCount).toBe(1);
    expect(built.stats.propertyCount).toBe(2);
    expect(built.schema.items?.required).toEqual(["id", "name"]);
  });
});

describe("json-to-openapi document output", () => {
  it("builds an OpenAPI 3.1 document with the schema under the response content", () => {
    const doc = documentOf([{ id: 1, status: "paid" }]);
    expect(doc.openapi).toBe("3.1.0");
    const operation = doc.paths["/api/v1/orders/{orderId}"].get;
    expect(operation.summary).toBe("GET /api/v1/orders/{orderId}");
    const schema = operation.responses["200"].content?.["application/json"].schema;
    expect(schema?.required).toEqual(["id", "status"]);
  });

  it("omits the body for a 204 response", () => {
    const doc = documentOf([{ id: 1 }], { ...BASE_OPTIONS, statusCode: 204 });
    expect(doc.paths["/api/v1/orders/{orderId}"].get.responses["204"].content).toBeUndefined();
  });

  it("writes valid YAML with quoted paths, numeric status keys, and type arrays", () => {
    const built = generateOpenApiSpec([{ note: null, count: 2 }], BASE_OPTIONS);
    if (!built.ok) throw new Error(built.error);
    const yaml = toYaml(built.document);
    expect(yaml).toContain("openapi: 3.1.0");
    expect(yaml).toContain('"/api/v1/orders/{orderId}":');
    expect(yaml).toContain('"200":');
    expect(yaml).toContain("description: Successful response");
    expect(yaml).toContain("servers:");
    expect(yaml).toContain("type: integer");
    expect(yaml.endsWith("\n")).toBe(true);
  });

  it("produces parseable JSON when JSON output is selected", () => {
    const result = buildSpecText('{"id": 1}', { ...BASE_OPTIONS, outputFormat: "json" });
    if (!result.ok) throw new Error(result.error);
    const parsed = JSON.parse(result.text) as { openapi: string };
    expect(parsed.openapi).toBe("3.1.0");
    expect(result.stats.propertyCount).toBe(1);
  });

  it("merges the multi-sample example into one spec", () => {
    const result = buildSpecText(SAMPLE_INPUT, { ...BASE_OPTIONS, outputFormat: "yaml" });
    if (!result.ok) throw new Error(result.error);
    expect(result.sampleCount).toBe(3);
    expect(result.text).toContain("enum: [paid, refunded]");
    expect(result.text).toContain('type: [string, "null"]');
  });

  it("keeps Unicode property names and values intact", () => {
    const built = generateOpenApiSpec([{ नमस्ते: "🚀", naïve: "café" }], BASE_OPTIONS);
    if (!built.ok) throw new Error(built.error);
    const yaml = toYaml(built.document);
    expect(yaml).toContain('"नमस्ते":');
    expect(yaml).toContain('"naïve":');
    expect(yaml).toContain('required: ["naïve", "नमस्ते"]');
  });
});

describe("json-to-openapi input handling", () => {
  it("rejects empty input with a readable message", () => {
    const parsed = parseJsonSamples("   \n ");
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.error).toContain("Paste a JSON response body");
  });

  it("reports a deterministic line and column for malformed JSON", () => {
    const parsed = parseJsonSamples('{\n  "a": 1,\n}');
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.error).toMatch(/Line \d+, Col \d+/);
      expect(parsed.line).toBeGreaterThanOrEqual(1);
      expect(parsed.column).toBeGreaterThanOrEqual(1);
    }
  });

  it("parses newline-delimited samples and rejects a bad line", () => {
    const parsed = parseJsonSamples('{"a":1}\n{"a":2}');
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.samples).toHaveLength(2);

    const broken = parseJsonSamples('{"a":1}\n{"a":');
    expect(broken.ok).toBe(false);
  });

  it("validates the path and status code before building a document", () => {
    const badPath = generateOpenApiSpec([{ a: 1 }], { ...BASE_OPTIONS, path: "orders" });
    expect(badPath.ok).toBe(false);
    if (!badPath.ok) expect(badPath.error).toContain('start with "/"');

    const spacedPath = generateOpenApiSpec([{ a: 1 }], { ...BASE_OPTIONS, path: "/api v1" });
    expect(spacedPath.ok).toBe(false);

    const badStatus = generateOpenApiSpec([{ a: 1 }], { ...BASE_OPTIONS, statusCode: 99 });
    expect(badStatus.ok).toBe(false);
    if (!badStatus.ok) expect(badStatus.error).toContain("100 and 599");
  });
});
