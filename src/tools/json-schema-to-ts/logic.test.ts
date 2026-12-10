import { describe, expect, it } from "vitest";
import { MAX_SCHEMA_DEPTH, SAMPLE_INPUT, convertJsonSchemaToTs } from "./logic";

describe("convertJsonSchemaToTs", () => {
  it("converts the Draft 2020-12 sample schema with $defs, oneOf, allOf, prefixItems, and recursive refs", () => {
    const res = convertJsonSchemaToTs(SAMPLE_INPUT);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.code).toContain("export interface CheckoutEvent {");
    expect(res.code).toContain("readonly id: string;");
    expect(res.code).toContain('"x-request-id"?: string;');
    expect(res.code).toContain(
      'eventType: "checkout.created" | "checkout.completed" | "checkout.expired";',
    );
    expect(res.code).toContain("amount: Money;");
    expect(res.code).toContain("paymentMethod: CardPayment | BankTransferPayment;");
    expect(res.code).toContain("coordinates: [number, number, ...string[]];");
    expect(res.code).toContain("metadata?: Record<string, string>;");
    expect(res.code).toContain("locale?: string | null;");
    expect(res.code).toContain("export interface LineItem {");
    expect(res.code).toContain("subItems?: LineItem[];");
    expect(res.stats.declarationCount).toBe(6);
    expect(res.stats.warningCount).toBe(0);
  });

  it("rejects empty and whitespace-only inputs cleanly", () => {
    const empty = convertJsonSchemaToTs("");
    expect(empty.ok).toBe(false);

    const spaces = convertJsonSchemaToTs("   \n\t  ");
    expect(spaces.ok).toBe(false);
  });

  it("reports exact Line and Column for malformed JSON syntax errors", () => {
    const trailingComma =
      '{\n  "type": "object",\n  "properties": {\n    "id": { "type": "string" },\n  }\n}';
    const res = convertJsonSchemaToTs(trailingComma);
    expect(res.ok).toBe(false);
    if (res.ok) return;

    expect(res.line).toBe(5);
    expect(res.column).toBe(3);
    expect(res.error).toContain("Line 5, Col 3");
  });

  it("supports Draft-07 definitions, tuple items, OpenAPI nullable, allOf intersection, and type declarations", () => {
    const draft07 = JSON.stringify({
      title: "LegacyPayload",
      type: "object",
      required: ["pair", "meta"],
      properties: {
        pair: {
          items: [{ type: "string" }, { type: "integer" }],
          additionalItems: false,
        },
        legacyId: {
          type: "string",
          nullable: true,
        },
        meta: {
          allOf: [
            { $ref: "#/definitions/BaseMeta" },
            { type: "object", properties: { region: { type: "string" } } },
          ],
        },
      },
      definitions: {
        BaseMeta: {
          type: "object",
          required: ["version"],
          properties: {
            version: { type: "number" },
          },
        },
      },
    });

    const res = convertJsonSchemaToTs(draft07, {
      declarationStyle: "type",
      allOfMode: "intersection",
      useArrayGeneric: true,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.code).toContain("export type LegacyPayload = {");
    expect(res.code).toContain("pair: [string, number];");
    expect(res.code).toContain("legacyId?: string | null;");
    expect(res.code).toContain("meta: BaseMeta & {");
    expect(res.code).toContain("export type BaseMeta = {");
  });

  it("handles unresolved $ref, recursive inline pointers, and deep schema nesting without crashing", () => {
    const schemaWithIssues = JSON.stringify({
      type: "object",
      properties: {
        broken: { $ref: "#/$defs/DoesNotExist" },
        nestedPtr: { $ref: "#/properties/leaf" },
        leaf: { type: "boolean" },
      },
    });

    const res = convertJsonSchemaToTs(schemaWithIssues);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.code).toContain("broken?: unknown /* Unresolved $ref: #/$defs/DoesNotExist */;");
    expect(res.code).toContain("nestedPtr?: boolean;");
    expect(res.stats.warningCount).toBe(1);

    // Build schema deeper than MAX_SCHEMA_DEPTH
    let deep: Record<string, unknown> = { type: "string" };
    for (let i = 0; i < MAX_SCHEMA_DEPTH + 10; i++) {
      deep = { type: "object", properties: { child: deep } };
    }
    const deepRes = convertJsonSchemaToTs(JSON.stringify(deep));
    expect(deepRes.ok).toBe(true);
    if (!deepRes.ok) return;
    expect(deepRes.stats.warningCount).toBeGreaterThan(0);
  });

  it("handles large payloads, Unicode keys, JSDoc */ escaping, and RFC 6901 pointer escaping", () => {
    const largeProps: Record<string, unknown> = {};
    for (let i = 0; i < 350; i++) {
      largeProps[`field_${i}`] = { type: i % 2 === 0 ? "string" : "number" };
    }

    const unicodeAndEscaped = JSON.stringify({
      title: "SpecialCases",
      type: "object",
      required: ["café-name", "tilde~key"],
      properties: {
        ...largeProps,
        "café-name": {
          type: "string",
          description: "Handles Unicode & closing comment */ safely.",
        },
        "tilde~key": {
          $ref: "#/$defs/slash~1node~0v1",
        },
      },
      $defs: {
        "slash/node~v1": {
          type: "object",
          properties: {
            ok: { const: true },
          },
        },
      },
    });

    const res = convertJsonSchemaToTs(unicodeAndEscaped);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.code).toContain('"café-name": string;');
    expect(res.code).toContain("Handles Unicode & closing comment *\\/ safely.");
    expect(res.code).toContain('"tilde~key": SlashNodeV1;');
    expect(res.code).toContain("export interface SlashNodeV1 {");
    expect(res.stats.propertyCount).toBeGreaterThanOrEqual(352);
  });
});
