import { describe, expect, it } from "vitest";
import {
  type ConversionResult,
  DEFAULT_OPTIONS,
  SAMPLE_COLLECTION,
  SAMPLE_ENVIRONMENT,
  convertCollection,
  parsePostmanCollection,
  parsePostmanEnvironment,
} from "./logic";

function expectOk(result: ConversionResult) {
  if (!result.ok) throw new Error(`expected a successful conversion, got: ${result.error}`);
  return result;
}

function fileNamed(result: ConversionResult, name: string): string {
  const ok = expectOk(result);
  const file = ok.files.find((entry) => entry.fileName === name);
  if (!file)
    throw new Error(`missing ${name}; got ${ok.files.map((entry) => entry.fileName).join(", ")}`);
  return file.content;
}

const httpFile = (result: ConversionResult) => expectOk(result).files[0].content;

function collectionOf(items: unknown[], extra: Record<string, unknown> = {}): string {
  return JSON.stringify({
    info: {
      name: "Test API",
      schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json",
    },
    item: items,
    ...extra,
  });
}

describe("postman-to-http logic", () => {
  it("converts the sample collection into folder-scoped .http blocks", () => {
    const result = convertCollection(SAMPLE_COLLECTION, SAMPLE_ENVIRONMENT, DEFAULT_OPTIONS);
    const http = httpFile(result);

    expect(result.ok).toBe(true);
    expect(expectOk(result).files[0].fileName).toBe("acme-orders-api.http");
    expect(expectOk(result).summary.requests).toBe(5);
    expect(expectOk(result).summary.folders).toBe(2);

    expect(http).toContain("### Auth / Login");
    expect(http).toContain("# @name Login");
    expect(http).toContain("POST {{baseUrl}}/v1/auth/login");
    expect(http).toContain("email=ada%40example.com");
    expect(http).toContain("&password=correct%20horse%20battery%20staple");

    expect(http).toContain("### Auth / Get current user");
    expect(http).toContain("GET {{baseUrl}}/v1/me?include=tenant");
    expect(http).toContain("# @name CreateOrder");
    expect(http).toContain("### Orders / Attach receipt");

    // Every request block is addressable by name.
    expect(http.match(/# @name /g)?.length).toBe(5);
    expect(http).not.toContain("https://api.example.com/v1");
  });

  it("keeps disabled query parameters and headers out of the request", () => {
    const result = convertCollection(SAMPLE_COLLECTION, SAMPLE_ENVIRONMENT, DEFAULT_OPTIONS);
    const http = httpFile(result);
    const report = fileNamed(result, "conversion-report.txt");

    expect(http).toContain("POST {{baseUrl}}/v1/orders?include=items");
    expect(http).not.toContain("verbose=true");
    expect(http).not.toContain("X-Debug-Mode");
    expect(report).toContain("verbose");
    expect(expectOk(result).summary.droppedParams).toBeGreaterThan(0);
  });

  it("splits public and private variables and never puts a secret in the .http file", () => {
    const result = convertCollection(SAMPLE_COLLECTION, SAMPLE_ENVIRONMENT, DEFAULT_OPTIONS);
    const publicEnv = JSON.parse(fileNamed(result, "http-client.env.json"));
    const privateEnv = JSON.parse(fileNamed(result, "http-client.private.env.json"));
    const settings = JSON.parse(fileNamed(result, "settings.json"));
    const dotenv = fileNamed(result, ".env");

    expect(publicEnv.dev.baseUrl).toBe("https://api.example.com");
    expect(publicEnv.dev.tenantId).toBe("acme-eu");
    expect(publicEnv.dev.apiVersion).toBe("v1");
    expect(publicEnv.dev.orderId).toBe("ord_1001");
    expect(publicEnv.dev.accessToken).toBeUndefined();

    expect(privateEnv.dev.accessToken).toBe("eyJhbGciOiJIUzI1NiJ9.staging-sample-token");
    expect(privateEnv.dev.legacyKey).toBeUndefined();

    expect(settings["rest-client.environmentVariables"].dev.baseUrl).toBe(
      "https://api.example.com",
    );
    expect(dotenv).toContain("ACCESS_TOKEN=eyJhbGciOiJIUzI1NiJ9.staging-sample-token");

    expect(httpFile(result)).not.toContain("staging-sample-token");
  });

  it("resolves inherited authentication into headers and secret references", () => {
    const collection = collectionOf(
      [
        { name: "Inherited basic", request: { method: "GET", url: "https://api.example.com/me" } },
        {
          name: "Key in query",
          request: {
            method: "GET",
            url: "https://api.example.com/items",
            auth: {
              type: "apikey",
              apikey: [
                { key: "key", value: "api_key" },
                { key: "value", value: "k-123" },
                { key: "in", value: "query" },
              ],
            },
          },
        },
        {
          name: "Bearer literal",
          request: {
            method: "GET",
            url: "https://api.example.com/secure",
            auth: { type: "bearer", bearer: [{ key: "token", value: "abc123token" }] },
          },
        },
      ],
      {
        auth: {
          type: "basic",
          basic: [
            { key: "username", value: "ada" },
            { key: "password", value: "secret" },
          ],
        },
      },
    );

    const result = convertCollection(collection, "", DEFAULT_OPTIONS);
    const http = httpFile(result);
    const privateEnv = JSON.parse(fileNamed(result, "http-client.private.env.json"));

    expect(http).toContain("Authorization: Basic {{$dotenv BASIC_AUTH}}");
    expect(privateEnv.dev.basicAuth).toBe("YWRhOnNlY3JldA==");
    expect(http).toContain("GET {{baseUrl}}/items?api_key={{$dotenv API_KEY}}");
    expect(privateEnv.dev.apiKey).toBe("k-123");
    expect(http).toContain("Authorization: Bearer {{$dotenv ACCESS_TOKEN}}");
    expect(privateEnv.dev.accessToken).toBe("abc123token");
  });

  it("switches secret references to environment variables when $dotenv is disabled", () => {
    const collection = collectionOf(
      [
        {
          name: "Ping",
          request: {
            method: "GET",
            url: "https://api.example.com/ping",
            header: [{ key: "Authorization", value: "Bearer {{accessToken}}" }],
          },
        },
      ],
      { variable: [{ key: "accessToken", value: "plain-token" }] },
    );

    const result = convertCollection(collection, "", {
      ...DEFAULT_OPTIONS,
      secretsViaDotenv: false,
    });
    const http = httpFile(result);

    expect(http).toContain("Authorization: Bearer {{accessToken}}");
    expect(http).not.toContain("$dotenv");
  });

  it("ports body modes: urlencoded, raw JSON, form-data, GraphQL, and binary file", () => {
    const collection = collectionOf([
      {
        name: "Form",
        request: {
          method: "POST",
          url: "https://api.example.com/form",
          body: {
            mode: "formdata",
            formdata: [
              { key: "title", value: "December rent", type: "text" },
              { key: "receipt", type: "file", src: "/Users/ada/Downloads/receipt.png" },
            ],
          },
        },
      },
      {
        name: "Query",
        request: {
          method: "POST",
          url: "https://api.example.com/graphql",
          body: {
            mode: "graphql",
            graphql: { query: "query Q { me { id } }", variables: '{"a":1}' },
          },
        },
      },
      {
        name: "Binary",
        request: {
          method: "PUT",
          url: "https://api.example.com/blob",
          body: { mode: "file", file: { src: "C:\\data\\payload.bin" } },
        },
      },
    ]);

    const result = convertCollection(collection, "", DEFAULT_OPTIONS);
    const http = httpFile(result);
    const report = fileNamed(result, "conversion-report.txt");

    expect(http).toContain("Content-Type: multipart/form-data; boundary=----PostmanToHttpBoundary");
    expect(http).toContain(
      'Content-Disposition: form-data; name="receipt"; filename="receipt.png"',
    );
    expect(http).toContain("< ./receipt.png");
    expect(http).toContain("------PostmanToHttpBoundary--");

    expect(http).toContain("X-Request-Type: GraphQL");
    expect(http).toContain('{\n  "a": 1\n}');

    expect(http).toContain("< ./payload.bin");
    expect(report).toContain("receipt.png");
  });

  it("turns Postman scripts into request references and manual-port notes", () => {
    const collection = collectionOf([
      {
        name: "List orders",
        event: [
          {
            listen: "test",
            script: {
              exec: [
                'pm.test("Status code is 200", function () {',
                "  pm.response.to.have.status(200);",
                "});",
                'pm.test("Body has orders", function () {',
                "  pm.expect(pm.response.json().orders).to.be.an('array');",
                "});",
                'pm.environment.set("listId", pm.response.json().items[0].id);',
                'pm.environment.set("sessionToken", pm.response.headers.get("X-Session-Token"));',
                'pm.environment.set("literalKey", "static-value");',
                'pm.sendRequest("https://example.com/audit");',
              ],
            },
          },
        ],
        request: { method: "GET", url: "https://api.example.com/orders" },
      },
    ]);

    const result = convertCollection(collection, "", DEFAULT_OPTIONS);
    const http = httpFile(result);
    const report = fileNamed(result, "conversion-report.txt");
    const publicEnv = JSON.parse(fileNamed(result, "http-client.env.json"));

    expect(http).toContain('# Postman test expects status 200 — "Status code is 200"');
    expect(http).toContain('# Postman test "Body has orders"');
    expect(http).toContain("@listId = {{ListOrders.response.body.$.items[0].id}}");
    expect(http).toContain("@sessionToken = {{ListOrders.response.headers.X-Session-Token}}");
    expect(publicEnv.dev.literalKey).toBe("static-value");
    expect(report).toContain("pm.sendRequest");
  });

  it("reports disabled query parameters that survive in Postman's raw URL", () => {
    const collection = collectionOf([
      {
        name: "Debug",
        request: {
          method: "GET",
          url: {
            raw: "https://api.example.com/v1/items?debug=true&limit=10",
            protocol: "https",
            host: ["api", "example", "com"],
            path: ["v1", "items"],
            query: [
              { key: "debug", value: "true", disabled: true },
              { key: "limit", value: "10" },
            ],
          },
        },
      },
    ]);

    const result = convertCollection(collection, "", { ...DEFAULT_OPTIONS, unifyBaseUrl: false });
    const http = httpFile(result);

    expect(http).toContain("GET https://api.example.com/v1/items?limit=10");
    expect(http).not.toContain("debug=true");
    expect(fileNamed(result, "conversion-report.txt")).toContain("debug");
  });

  it("keeps unicode payloads byte-identical and falls back to a method name for non-latin requests", () => {
    const body = JSON.stringify({ note: "café ☕", city: "Zürich", emoji: "🚀" });
    const collection = JSON.stringify({
      info: {
        name: "Crème Brûlée — Заказы",
        schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json",
      },
      item: [
        {
          name: "Проверить заказ ☕",
          request: {
            method: "POST",
            url: "https://api.example.com/orders",
            body: { mode: "raw", raw: body, options: { raw: { language: "json" } } },
          },
        },
      ],
    });

    const result = convertCollection(collection, "", DEFAULT_OPTIONS);

    expect(expectOk(result).files[0].fileName).toBe("creme-brulee.http");
    expect(httpFile(result)).toContain("# @name postRequest");
    expect(httpFile(result)).toContain('"note": "café ☕"');
    expect(httpFile(result)).toContain('"emoji": "🚀"');
  });

  it("uniquifies duplicate request names across folders", () => {
    const items = Array.from({ length: 250 }, () => ({
      name: "Ping",
      request: { method: "GET", url: "https://api.example.com/ping" },
    }));

    const result = convertCollection(collectionOf(items), "", DEFAULT_OPTIONS);
    const http = httpFile(result);

    expect(expectOk(result).summary.requests).toBe(250);
    expect(http).toContain("# @name Ping");
    expect(http).toContain("# @name Ping2");
    expect(http).toContain("# @name Ping250");
    expect(http.match(/# @name Ping/g)?.length).toBe(250);
  });

  it("ignores collection-level base URLs when unification is disabled", () => {
    const collection = collectionOf([
      { name: "One", request: { method: "GET", url: "https://api.example.com/one" } },
      { name: "Two", request: { method: "GET", url: "https://api.example.com/two" } },
    ]);

    const result = convertCollection(collection, "", { ...DEFAULT_OPTIONS, unifyBaseUrl: false });
    const http = httpFile(result);

    expect(http).toContain("GET https://api.example.com/one");
    expect(http).not.toContain("{{baseUrl}}");
    expect(JSON.parse(fileNamed(result, "http-client.env.json")).dev.baseUrl).toBeUndefined();
  });

  it("leaves raw bodies untouched when pretty printing is off", () => {
    const raw = '{"a":1,"b":[2,3]}';
    const collection = collectionOf([
      {
        name: "Raw",
        request: {
          method: "POST",
          url: "https://api.example.com/raw",
          body: { mode: "raw", raw, options: { raw: { language: "json" } } },
        },
      },
    ]);

    const pretty = httpFile(convertCollection(collection, "", DEFAULT_OPTIONS));
    const compact = httpFile(
      convertCollection(collection, "", { ...DEFAULT_OPTIONS, prettyJson: false }),
    );

    expect(pretty).toContain('{\n  "a": 1,\n  "b": [\n    2,\n    3\n  ]\n}');
    expect(compact).toContain(raw);
    expect(compact).not.toContain('\n  "a": 1');
  });

  it("rewrites Postman dynamic variables that need different syntax", () => {
    const collection = collectionOf([
      {
        name: "Dynamic",
        request: {
          method: "POST",
          url: "https://api.example.com/events",
          header: [
            { key: "X-Id", value: "{{$guid}}" },
            { key: "X-Count", value: "{{$randomInt}}" },
            { key: "X-Name", value: "{{$randomFirstName}}" },
          ],
        },
      },
    ]);

    const result = convertCollection(collection, "", DEFAULT_OPTIONS);
    const http = httpFile(result);

    expect(http).toContain("X-Id: {{$guid}}");
    expect(http).toContain("X-Count: {{$randomInt 1 1000}}");
    expect(fileNamed(result, "conversion-report.txt")).toContain("$randomFirstName");
  });

  it("adds referenced-but-undefined variables to the environment with an empty value", () => {
    const collection = collectionOf([
      {
        name: "Needs var",
        request: { method: "GET", url: "https://{{tenantHost}}/v1/health" },
      },
    ]);

    const result = convertCollection(collection, "", DEFAULT_OPTIONS);
    const publicEnv = JSON.parse(fileNamed(result, "http-client.env.json"));

    expect(publicEnv.dev.tenantHost).toBe("");
    expect(expectOk(result).summary.missingVars).toBe(1);
    expect(fileNamed(result, "conversion-report.txt")).toContain("tenantHost");
  });

  it("rejects empty, malformed, and wrong-document input with actionable errors", () => {
    const empty = convertCollection("   ", "", DEFAULT_OPTIONS);
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.error).toMatch(/Paste a Postman collection/i);

    const malformed = convertCollection('{"item": [}', "", DEFAULT_OPTIONS);
    expect(malformed.ok).toBe(false);
    if (!malformed.ok) expect(malformed.error).toMatch(/Line \d+, Col \d+|Invalid JSON/);

    const environmentInCollectionField = convertCollection(SAMPLE_ENVIRONMENT, "", DEFAULT_OPTIONS);
    expect(environmentInCollectionField.ok).toBe(false);
    if (!environmentInCollectionField.ok) {
      expect(environmentInCollectionField.error).toMatch(/environment export/i);
    }

    const emptyItems = convertCollection(collectionOf([]), "", DEFAULT_OPTIONS);
    expect(emptyItems.ok).toBe(false);
    if (!emptyItems.ok) expect(emptyItems.error).toMatch(/0 requests/i);

    const badEnvironment = convertCollection(SAMPLE_COLLECTION, '{"name":"x"}', DEFAULT_OPTIONS);
    expect(badEnvironment.ok).toBe(false);
    if (!badEnvironment.ok) expect(badEnvironment.error).toMatch(/values/);
  });

  it("parses a Postman environment export and ignores disabled values", () => {
    const env = parsePostmanEnvironment(SAMPLE_ENVIRONMENT);
    expect(env.ok).toBe(true);
    expect(env.name).toBe("Staging");
    expect(env.variables).toHaveLength(4);
    expect(env.variables.filter((variable) => variable.enabled)).toHaveLength(3);

    expect(parsePostmanEnvironment("").ok).toBe(false);
    expect(parsePostmanEnvironment("[]").ok).toBe(false);
  });

  it("accepts a collection wrapped by the Postman API and string request urls", () => {
    const wrapped = JSON.stringify({
      collection: {
        info: {
          name: "Wrapped",
          schema: "https://schema.getpostman.com/json/collection/v2.0.0/collection.json",
        },
        item: [{ name: "Ping", request: { method: "get", url: "https://api.example.com/ping" } }],
      },
    });

    const parsed = parsePostmanCollection(wrapped);
    expect(parsed.ok).toBe(true);
    expect(parsed.name).toBe("Wrapped");
    expect(parsed.items[0].request.method).toBe("GET");
    expect(httpFile(convertCollection(wrapped, "", DEFAULT_OPTIONS))).toContain(
      "GET https://api.example.com/ping",
    );
  });

  it("skips deeply nested folders instead of recursing without a limit", () => {
    let node: Record<string, unknown> = {
      name: "leaf",
      request: { method: "GET", url: "https://api.example.com/leaf" },
    };
    for (let depth = 0; depth < 20; depth += 1) {
      node = { name: `level-${depth}`, item: [node] };
    }

    const result = convertCollection(collectionOf([node]), "", DEFAULT_OPTIONS);
    // 20 levels is inside the depth cap, so the leaf request is still emitted exactly once.
    expect(result.ok).toBe(true);
    expect(expectOk(result).summary.requests).toBe(1);
    expect(httpFile(result)).toContain("GET https://api.example.com/leaf");
  });
});
