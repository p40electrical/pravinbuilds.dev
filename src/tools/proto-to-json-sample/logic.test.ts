import { describe, expect, it } from "vitest";
import { SAMPLE_PROTO, generateProtoSampleJson } from "./logic";

describe("generateProtoSampleJson", () => {
  it("generates canonical Proto3 JSON for SAMPLE_PROTO with int64 strings, WKTs, and grpcurl", () => {
    const result = generateProtoSampleJson(SAMPLE_PROTO);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.selectedMessage).toBe("CreateOrderRequest");
    expect(result.availableMessages).toContain("CreateOrderResponse");
    expect(result.availableRpcs).toHaveLength(1);
    expect(result.availableRpcs[0]?.fullMethod).toBe("acme.orders.v1.OrderService/CreateOrder");

    const parsed = JSON.parse(result.json) as Record<string, unknown>;
    expect(parsed.customerId).toBeTypeOf("string");
    expect(parsed.customerEmail).toBe("dev@example.com");
    expect(parsed.status).toBe("ORDER_STATUS_PENDING");
    expect(parsed.requestedAt).toBe("2026-12-12T10:30:00Z");
    expect(parsed.timeout).toBe("3.500s");
    expect(parsed.idempotencyKey).toBe("9007199254740993");
    expect(parsed.signature).toBe("SGVsbG8gcHJvdG8=");
    // oneof defaults to first branch only
    expect(parsed.warehouseCode).toBeTypeOf("string");
    expect(parsed.dropShipUrl).toBeUndefined();

    const items = parsed.items as Array<Record<string, unknown>>;
    expect(items).toHaveLength(1);
    const unitPrice = items[0]?.unitPrice as Record<string, unknown>;
    expect(typeof unitPrice.units).toBe("string");

    expect(result.grpcurlCommand).toContain("grpcurl -plaintext -d");
    expect(result.grpcurlCommand).toContain("acme.orders.v1.OrderService/CreateOrder");
  });

  it("supports protoName casing, numeric int64/enums, and all oneof branches with warning", () => {
    const result = generateProtoSampleJson(SAMPLE_PROTO, {
      fieldNaming: "protoName",
      int64AsString: false,
      enumsAsStrings: false,
      oneofMode: "all",
      repeatedCount: 2,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const parsed = JSON.parse(result.json) as Record<string, unknown>;
    expect(parsed.customer_id).toBeTypeOf("string");
    expect(parsed.customer_email).toBe("dev@example.com");
    expect(parsed.status).toBe(1);
    expect(typeof parsed.idempotency_key).toBe("number");
    expect(parsed.warehouse_code).toBeTypeOf("string");
    expect(parsed.drop_ship_url).toBeTypeOf("string");
    expect(Array.isArray(parsed.items)).toBe(true);
    expect((parsed.items as unknown[]).length).toBe(2);
    expect(result.stats.warnings.some((w) => w.includes("oneof 'fulfillment'"))).toBe(true);
  });

  it("resolves nested messages, nested enums, maps, and recursive self-references safely", () => {
    const proto = `
      syntax = "proto3";
      package tree.v1;

      message CategoryNode {
        enum Kind {
          KIND_UNSPECIFIED = 0;
          KIND_BRANCH = 1;
        }
        message Meta {
          string label = 1;
          map<int32, string> tags = 2;
        }
        string node_id = 1;
        Kind kind = 2;
        Meta meta = 3;
        repeated CategoryNode children = 4;
      }
    `;

    const result = generateProtoSampleJson(proto, { maxDepth: 2 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const parsed = JSON.parse(result.json) as Record<string, unknown>;
    expect(parsed.kind).toBe("KIND_BRANCH");
    expect((parsed.meta as Record<string, unknown>).tags).toEqual({ "1": "sample_tags_value" });
    expect(Array.isArray(parsed.children)).toBe(true);
    expect(result.stats.warnings.some((w) => w.includes("Stopped recursive expansion"))).toBe(true);
  });

  it("returns actionable error for empty and comment-only inputs", () => {
    const emptyRes = generateProtoSampleJson("   \n\t  ");
    expect(emptyRes.ok).toBe(false);
    if (!emptyRes.ok) {
      expect(emptyRes.error).toContain("Paste a .proto schema");
    }

    const commentOnly = generateProtoSampleJson("// just a comment\n/* block */");
    expect(commentOnly.ok).toBe(false);
    if (!commentOnly.ok) {
      expect(commentOnly.error).toContain("only comments");
      expect(commentOnly.line).toBe(1);
    }
  });

  it("reports exact Line X, Col Y syntax errors on malformed .proto files", () => {
    const badProto = `syntax = "proto3";
message Broken {
  string id = 1
  int32 count = 2;
}`;
    const result = generateProtoSampleJson(badProto);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.line).toBe(4);
      expect(result.error).toContain("Line 4, Col");
    }

    const unterminatedComment = `syntax = "proto3";
/* never closed
message Foo { string bar = 1; }`;
    const commentErr = generateProtoSampleJson(unterminatedComment);
    expect(commentErr.ok).toBe(false);
    if (!commentErr.ok) {
      expect(commentErr.line).toBe(2);
      expect(commentErr.column).toBe(1);
    }
  });

  it("handles Unicode comments, json_name overrides, and large schemas cleanly", () => {
    const fields = Array.from(
      { length: 250 },
      (_, idx) => `  string field_${idx} = ${idx + 1};`,
    ).join("\n");
    const largeProto = `
      syntax = "proto3";
      package unicode.test.v1;
      // 日本語コメント & café 🚀
      option (custom_doc) = "日本語 & café 🚀";
      message HugePayload {
        string cafe_note = 1 [json_name = "caféNote"];
        google.protobuf.Struct extra_json = 2;
        google.protobuf.FieldMask update_mask = 3;
${fields.replace(/field_0 = 1;/, "field_0 = 4;\n  string extra_0 = 5;").replace(/= (\d+);/g, (_, n) => `= ${Number(n) + 10};`)}
      }
    `;
    const result = generateProtoSampleJson(largeProto);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const parsed = JSON.parse(result.json) as Record<string, unknown>;
    expect(parsed.caféNote).toBeTypeOf("string");
    expect(parsed.extraJson).toEqual({ environment: "staging", retries: 2 });
    expect(parsed.updateMask).toBe("status,updatedAt");
    expect(result.stats.fieldCount).toBeGreaterThan(250);
  });

  it("supports minimal zero-value mode, proto2 required fields, and selecting specific RPCs", () => {
    const proto2 = `
      syntax = "proto2";
      package billing.v1;

      message ChargeReq {
        required string account_id = 1;
        optional int64 amount_cents = 2;
        optional bool dry_run = 3;
      }

      message ChargeResp {
        required string receipt_id = 1;
      }

      service BillingService {
        rpc StreamCharges (stream ChargeReq) returns (stream ChargeResp);
      }
    `;

    const result = generateProtoSampleJson(proto2, {
      targetRpc: "BillingService.StreamCharges",
      valueStyle: "minimal",
      indent: 0,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.stats.syntax).toBe("proto2");
    expect(result.availableRpcs[0]?.clientStreaming).toBe(true);
    expect(result.availableRpcs[0]?.serverStreaming).toBe(true);
    expect(result.json).toBe('{"accountId":"","amountCents":"0","dryRun":false}');
  });
});
