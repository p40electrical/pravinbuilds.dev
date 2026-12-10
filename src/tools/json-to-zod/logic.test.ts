import { describe, expect, it } from "vitest";
import { SAMPLE_INPUT, generateZodSchema, parseJsonSamples } from "./logic";

describe("json-to-zod logic", () => {
  it("generates a strict Zod schema from the multi-sample default input", () => {
    const result = generateZodSchema(SAMPLE_INPUT);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.stats.sampleCount).toBe(3);
    expect(result.code).toContain('import { z } from "zod";');
    expect(result.code).toContain("export const OrderResponseSchema = z.object({");
    expect(result.code).toContain("id: z.string().uuid(),");
    expect(result.code).toContain("orderNumber: z.number().int(),");
    expect(result.code).toContain('status: z.enum(["paid", "pending"]),');
    expect(result.code).toContain("taxRate: z.number(),");
    expect(result.code).toContain("createdAt: z.string().datetime({ offset: true }),");
    expect(result.code).toContain("email: z.string().email(),");
    expect(result.code).toContain("profileUrl: z.string().url(),");
    expect(result.code).toContain("notes: z.string().nullish(),");
    expect(result.code).toContain("}).strict();");
    expect(result.code).toContain(
      "export type OrderResponse = z.infer<typeof OrderResponseSchema>;",
    );
  });

  it("handles empty input cleanly without throwing", () => {
    const result = generateZodSchema("   \n\t  ");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain("Input is empty");
    expect(result.line).toBe(1);
    expect(result.column).toBe(1);
  });

  it("reports exact line and column for malformed JSON", () => {
    const badJson = '{\n  "ok": true,\n  "broken": [1, 2, ]\n}';
    const result = generateZodSchema(badJson);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.line).toBe(3);
    expect(result.column).toBe(20);
    expect(result.error).toContain("Line 3, Col 20");
    expect(result.error).toContain("Trailing comma");
  });

  it("supports Zod v4 syntax, coercion, and hoisted nested schemas", () => {
    const payload = JSON.stringify({
      user_id: "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d",
      "x-rate-limit": 60,
      billing: {
        city: "Bengaluru",
        postal: "560001",
      },
    });
    const result = generateZodSchema(payload, {
      schemaName: "Account",
      zodVersion: "v4",
      strictness: "strict",
      coercePrimitives: true,
      hoistSubSchemas: true,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.code).toContain("export const BillingSchema = z.strictObject({");
    expect(result.code).toContain("export const AccountSchema = z.strictObject({");
    expect(result.code).toContain("user_id: z.uuid(),");
    expect(result.code).toContain('"x-rate-limit": z.coerce.number().int(),');
    expect(result.code).toContain("billing: BillingSchema,");
    expect(result.code).toContain("export type Account = z.infer<typeof AccountSchema>;");
    expect(result.stats.hoistedCount).toBe(1);
  });

  it("handles Unicode keys, special characters, and deep nesting boundaries", () => {
    const unicodePayload = JSON.stringify({
      "emoji-🚀": "launch",
      naïve_key: "café",
      日本語: 42,
      emptyArr: [],
      mixed: "hello",
    });
    const secondPayload = JSON.stringify({
      "emoji-🚀": "launch",
      naïve_key: null,
      日本語: 42,
      emptyArr: [],
      mixed: 123,
    });
    const result = generateZodSchema(`${unicodePayload}\n${secondPayload}`);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.code).toContain('"emoji-🚀": z.string(),');
    expect(result.code).toContain('"naïve_key": z.string().nullable(),');
    expect(result.code).toContain('"日本語": z.number().int(),');
    expect(result.code).toContain("emptyArr: z.array(z.unknown()),");
    expect(result.code).toContain("mixed: z.union([z.string(), z.number().int()]),");

    // Deeply nested boundary (> MAX_ZOD_DEPTH) stays safe and does not stack overflow.
    let deep: Record<string, unknown> = { leaf: "ok" };
    for (let i = 0; i < 45; i++) deep = { nested: deep };
    const deepResult = generateZodSchema(JSON.stringify(deep));
    expect(deepResult.ok).toBe(true);
    if (deepResult.ok) {
      expect(deepResult.code).toContain("z.unknown()");
    }
  });

  it("handles UTF-8 BOM and top-level arrays", () => {
    const parsed = parseJsonSamples('\uFEFF[{"id": 1}, {"id": 2, "tag": "alpha"}]');
    expect(parsed.ok).toBe(true);
    const result = generateZodSchema('\uFEFF[{"id": 1}, {"id": 2, "tag": "alpha"}]');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.code).toContain("export const OrderResponseSchema = z.array(z.object({");
    expect(result.code).toContain("tag: z.string().optional(),");
  });
});
