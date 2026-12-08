import { describe, expect, it } from "vitest";
import {
  SAMPLE_PAYLOAD,
  SAMPLE_SECRET,
  SAMPLE_SIGNATURE,
  buildReport,
  bytesToBase64,
  bytesToHex,
  diagnoseRawBody,
  hmacSign,
  parseStripeSignatureHeader,
  stripSignaturePrefix,
  timingSafeEqual,
  verifySignature,
} from "./logic";

const STRIPE_SECRET = "whsec_stripe_demo_secret";
const STRIPE_TIMESTAMP = 1767225600;

async function stripeHeader(payload: string, timestamp = STRIPE_TIMESTAMP): Promise<string> {
  const digest = await hmacSign(`${timestamp}.${payload}`, STRIPE_SECRET, "sha256");
  return `t=${timestamp},v1=${bytesToHex(digest)}`;
}

async function hexSignature(payload: string, secret = SAMPLE_SECRET): Promise<string> {
  return bytesToHex(await hmacSign(payload, secret, "sha256"));
}

describe("webhook-hmac-verifier logic", () => {
  it("verifies the GitHub sample signature and exposes hex, base64, and header forms", async () => {
    const result = await verifySignature({
      payload: SAMPLE_PAYLOAD,
      secret: SAMPLE_SECRET,
      signatureHeader: SAMPLE_SIGNATURE,
    });

    expect(result.status).toBe("match");
    expect(result.ok).toBe(true);
    expect(result.expected.hex).toBe(
      "d73b6ef5af9b98f6f95cccae358fdafdfa0a9919e25c7c45c9237089281c4659",
    );
    expect(result.expected.base64).toBe("1ztu9a+bmPb5XMyuNY/a/foKmRniXHxFySNwiSgcRlk=");
    expect(result.expected.header).toBe(SAMPLE_SIGNATURE);
    expect(result.provided[0].decodedBytes).toBe(32);
    expect(result.signedBytes).toBe(new TextEncoder().encode(SAMPLE_PAYLOAD).length);
  });

  it("rejects a tampered payload, a wrong secret, and a truncated signature", async () => {
    const tampered = await verifySignature({
      payload: SAMPLE_PAYLOAD.replace("4200", "4201"),
      secret: SAMPLE_SECRET,
      signatureHeader: SAMPLE_SIGNATURE,
    });
    expect(tampered.status).toBe("mismatch");
    expect(tampered.ok).toBe(false);

    const wrongSecret = await verifySignature({
      payload: SAMPLE_PAYLOAD,
      secret: "whsec_wrong_secret",
      signatureHeader: SAMPLE_SIGNATURE,
    });
    expect(wrongSecret.status).toBe("mismatch");

    const truncated = await verifySignature({
      payload: SAMPLE_PAYLOAD,
      secret: SAMPLE_SECRET,
      signatureHeader: `sha256=${SAMPLE_SIGNATURE.slice(7, 30)}`,
    });
    expect(truncated.status).toBe("mismatch");
    expect(truncated.provided[0].decodedBytes).not.toBe(32);
    expect(truncated.notes.join(" ")).toMatch(/truncated/);
  });

  it("verifies Stripe headers over timestamp.body and enforces the replay window", async () => {
    const header = await stripeHeader(SAMPLE_PAYLOAD);

    const fresh = await verifySignature({
      payload: SAMPLE_PAYLOAD,
      secret: STRIPE_SECRET,
      signatureHeader: header,
      options: { provider: "stripe", nowSeconds: STRIPE_TIMESTAMP + 60 },
    });
    expect(fresh.status).toBe("match");
    expect(fresh.timestamp).toBe(STRIPE_TIMESTAMP);
    expect(fresh.timestampAgeSeconds).toBe(60);
    expect(fresh.expected.header.startsWith(`t=${STRIPE_TIMESTAMP},v1=`)).toBe(true);

    const stale = await verifySignature({
      payload: SAMPLE_PAYLOAD,
      secret: STRIPE_SECRET,
      signatureHeader: header,
      options: { provider: "stripe", nowSeconds: STRIPE_TIMESTAMP + 3600 },
    });
    expect(stale.status).toBe("expired");
    expect(stale.ok).toBe(false);
    expect(stale.message).toMatch(/replay window|tolerance/);

    const missingV1 = await verifySignature({
      payload: SAMPLE_PAYLOAD,
      secret: STRIPE_SECRET,
      signatureHeader: `t=${STRIPE_TIMESTAMP}`,
      options: { provider: "stripe" },
    });
    expect(missingV1.status).toBe("invalid-header");
    expect(missingV1.message).toMatch(/no v1=/);

    const zeroTolerance = await verifySignature({
      payload: SAMPLE_PAYLOAD,
      secret: STRIPE_SECRET,
      signatureHeader: header,
      options: { provider: "stripe", nowSeconds: STRIPE_TIMESTAMP + 4000, toleranceSeconds: 0 },
    });
    expect(zeroTolerance.status).toBe("match");

    const preview = parseStripeSignatureHeader(`t=${STRIPE_TIMESTAMP},v1=abc, v1=def, v0=legacy`);
    expect(preview.ok).toBe(true);
    expect(preview.signatures).toEqual(["abc", "def"]);
    expect(preview.ignoredEntries).toBe(1);
  });

  it("accepts base64 signatures for generic endpoints and strips known prefixes", async () => {
    const digest = await hmacSign(SAMPLE_PAYLOAD, SAMPLE_SECRET, "sha256");
    const base64 = bytesToBase64(digest);
    expect(stripSignaturePrefix(`sha256="${base64}"`)).toBe(base64);

    const result = await verifySignature({
      payload: SAMPLE_PAYLOAD,
      secret: SAMPLE_SECRET,
      signatureHeader: base64,
      options: { provider: "generic", outputEncoding: "base64" },
    });
    expect(result.status).toBe("match");
    expect(result.expected.header).toBe(base64);

    const urlSafe = base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    const fromUrlSafe = await verifySignature({
      payload: SAMPLE_PAYLOAD,
      secret: SAMPLE_SECRET,
      signatureHeader: urlSafe,
      options: { provider: "generic" },
    });
    expect(fromUrlSafe.status).toBe("match");
  });

  it("handles empty, whitespace-only, and malformed inputs without throwing", async () => {
    const empty = await verifySignature({ payload: "", secret: "", signatureHeader: "" });
    expect(empty.status).toBe("incomplete");
    expect(empty.message).toMatch(/raw request body/);
    expect(empty.expected.hex).toBe("");

    const blank = await verifySignature({
      payload: "{}",
      secret: "   ",
      signatureHeader: "sha256=abc",
    });
    expect(blank.status).toBe("mismatch");

    const junk = await verifySignature({
      payload: "{}",
      secret: "secret",
      signatureHeader: "not-a-signature!",
      options: { provider: "generic" },
    });
    expect(junk.status).toBe("mismatch");
    expect(junk.notes.join(" ")).toMatch(/neither valid hex nor base64/);

    const badStripe = await verifySignature({
      payload: "{}",
      secret: STRIPE_SECRET,
      signatureHeader: "v1=deadbeef",
      options: { provider: "stripe" },
    });
    expect(badStripe.status).toBe("invalid-header");
  });

  it("matches Unicode, quotes, CRLF, and large 200 KB payloads exactly", async () => {
    const unicode = '{"name":"O\'Brien café ☕ 東京","note":"line1\\r\\nline2","emoji":"🔐"}';
    const unicodeSignature = await hexSignature(unicode);
    const unicodeResult = await verifySignature({
      payload: unicode,
      secret: SAMPLE_SECRET,
      signatureHeader: unicodeSignature,
    });
    expect(unicodeResult.status).toBe("match");

    const crlfPayload = '{\r\n  "event": "push"\r\n}';
    const crlfSignature = await hexSignature(crlfPayload);
    const crlfResult = await verifySignature({
      payload: crlfPayload,
      secret: SAMPLE_SECRET,
      signatureHeader: crlfSignature,
    });
    expect(crlfResult.status).toBe("match");

    const largePayload = JSON.stringify({
      items: Array.from({ length: 7000 }, (_, i) => ({ id: i, label: `évent-${i}` })),
    });
    expect(largePayload.length).toBeGreaterThan(200_000);
    const largeResult = await verifySignature({
      payload: largePayload,
      secret: SAMPLE_SECRET,
      signatureHeader: await hexSignature(largePayload),
    });
    expect(largeResult.status).toBe("match");
    expect(largeResult.signedBytes).toBeGreaterThan(200_000);
  });

  it("detects raw-body drift, trailing newlines, escapes, and non-JSON bodies", async () => {
    const compact = await diagnoseRawBody(SAMPLE_PAYLOAD);
    expect(compact.validJson).toBe(true);
    expect(compact.reserializedMatches).toBe(true);
    expect(compact.hints[0]).toMatch(/compact JSON/);

    const pretty = await diagnoseRawBody(JSON.stringify(JSON.parse(SAMPLE_PAYLOAD), null, 2));
    expect(pretty.validJson).toBe(true);
    expect(pretty.reserializedMatches).toBe(false);
    expect(pretty.firstDifferenceIndex).not.toBeNull();
    expect(pretty.reserializedSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(pretty.hints.join(" ")).toMatch(/raw body|round-trip/);

    const trailing = await diagnoseRawBody(`${SAMPLE_PAYLOAD}\n`);
    expect(trailing.reserializedMatches).toBe(false);
    expect(trailing.hints.join(" ")).toMatch(/trailing whitespace/);

    const escapes = await diagnoseRawBody('{"name":"caf\\u00e9"}');
    expect(escapes.hints.join(" ")).toMatch(/uXXXX escapes/);

    const form = await diagnoseRawBody("event=push&id=42");
    expect(form.validJson).toBe(false);
    expect(form.reserializedMatches).toBeNull();
    expect(form.hints[0]).toMatch(/not valid JSON/);

    expect(timingSafeEqual(new Uint8Array([1, 2]), new Uint8Array([1, 2]))).toBe(true);
    expect(timingSafeEqual(new Uint8Array([1, 2]), new Uint8Array([1, 3]))).toBe(false);
    expect(timingSafeEqual(new Uint8Array([1]), new Uint8Array([1, 2]))).toBe(false);
  });

  it("builds a deterministic JSON report that can be chained into the formatter", async () => {
    const result = await verifySignature({
      payload: SAMPLE_PAYLOAD,
      secret: SAMPLE_SECRET,
      signatureHeader: SAMPLE_SIGNATURE,
    });
    const diagnostics = await diagnoseRawBody(SAMPLE_PAYLOAD);
    const report = buildReport(result, diagnostics);
    const parsed = JSON.parse(report);

    expect(parsed.status).toBe("match");
    expect(parsed.signatureMatches).toBe(true);
    expect(parsed.expected.header).toBe(SAMPLE_SIGNATURE);
    expect(parsed.rawBody.bytes).toBe(diagnostics.bytes);
    expect(parsed.timestamp).toEqual({
      value: null,
      ageSeconds: null,
      toleranceSeconds: 300,
    });
    expect(report).toBe(buildReport(result, diagnostics));
  });
});
