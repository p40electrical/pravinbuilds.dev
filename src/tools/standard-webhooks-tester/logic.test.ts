import { describe, expect, it } from "vitest";
import {
  buildCurlCommand,
  buildSampleSignatures,
  DEFAULT_TOLERANCE_SECONDS,
  formatReport,
  MAX_BODY_CHARS,
  parseSecretList,
  SAMPLE_BODY,
  SAMPLE_SECRET_NEW,
  SAMPLE_SECRET_OLD,
  SAMPLE_WEBHOOK_ID,
  signStandardWebhook,
  type VerifyResult,
  verifyStandardWebhook,
} from "./logic";

// Documented Svix manual-verification vector: the same math as Standard Webhooks v1.
const VECTOR = {
  id: "msg_p5jXN8AQM9LWM0D4loKWxJek",
  timestamp: "1614265330",
  body: '{"test": 2432232314}',
  secret: "whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw",
  signature: "v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=",
};

async function verifyValid(overrides: Partial<Parameters<typeof verifyStandardWebhook>[0]> = {}) {
  const id = overrides.id ?? SAMPLE_WEBHOOK_ID;
  const timestamp = overrides.timestamp ?? "1700000000";
  const body = overrides.body ?? SAMPLE_BODY;
  const signed = await signStandardWebhook({
    id,
    timestamp,
    body,
    secret: SAMPLE_SECRET_NEW,
  });
  if (!signed.ok) throw new Error(signed.error);
  const response = await verifyStandardWebhook({
    id,
    timestamp,
    body,
    signatureHeader: signed.data.signature,
    secrets: [SAMPLE_SECRET_NEW],
    nowSeconds: Number(timestamp) + 10,
    ...overrides,
  });
  if (!response.ok) throw new Error(response.error);
  return response.data;
}

describe("Standard Webhooks verification", () => {
  it("matches the documented Svix HMAC-SHA256 test vector", async () => {
    const response = await verifyStandardWebhook({
      id: VECTOR.id,
      timestamp: VECTOR.timestamp,
      body: VECTOR.body,
      signatureHeader: VECTOR.signature,
      secrets: [VECTOR.secret],
      nowSeconds: 1_614_265_400,
    });
    expect(response.ok).toBe(true);
    if (!response.ok) return;
    const data = response.data;
    expect(data.status).toBe("valid");
    expect(data.matched).toBe(true);
    expect(data.secrets[0].expectedSignature).toBe(VECTOR.signature);
    expect(data.secrets[0].keyBytes).toBe(24);
    expect(data.replay.ageSeconds).toBe(70);
    expect(data.replay.withinTolerance).toBe(true);
    expect(data.body?.validJson).toBe(true);
    expect(data.body?.reserializedMatches).toBe(false);
  });

  it("accepts a dual-signed header and detects rotation matches on an older key", async () => {
    const id = SAMPLE_WEBHOOK_ID;
    const timestamp = "1700000000";
    const sample = await buildSampleSignatures(id, timestamp, SAMPLE_BODY);
    expect(sample.headerValue.split(" ")).toHaveLength(2);

    const both = await verifyStandardWebhook({
      id,
      timestamp,
      body: SAMPLE_BODY,
      signatureHeader: sample.headerValue,
      secrets: parseSecretList(sample.secretsText),
      nowSeconds: 1_700_000_060,
    });
    expect(both.ok).toBe(true);
    if (both.ok) {
      expect(both.data.status).toBe("valid");
      expect(both.data.secrets[0].matchedSignatureIndexes).toEqual([0]);
      expect(both.data.secrets[1].matchedSignatureIndexes).toEqual([1]);
      expect(both.data.rotationMatched).toBe(true);
      expect(both.data.notes.some((note) => note.includes("Multi-signature rotation"))).toBe(true);
    }

    const oldOnly = await signStandardWebhook({
      id,
      timestamp,
      body: SAMPLE_BODY,
      secret: SAMPLE_SECRET_OLD,
    });
    if (!oldOnly.ok) throw new Error(oldOnly.error);
    const rotated = await verifyStandardWebhook({
      id,
      timestamp,
      body: SAMPLE_BODY,
      signatureHeader: oldOnly.data.signature,
      secrets: [SAMPLE_SECRET_NEW, SAMPLE_SECRET_OLD],
      nowSeconds: 1_700_000_060,
    });
    expect(rotated.ok).toBe(true);
    if (rotated.ok) {
      expect(rotated.data.status).toBe("valid");
      expect(rotated.data.signatures[0].matchedSecretIndexes).toEqual([1]);
      expect(rotated.data.rotationMatched).toBe(true);
      expect(rotated.data.notes.some((note) => note.includes("Matched key #2"))).toBe(true);
    }
  });

  it("enforces the 300 second replay window on both past and future timestamps", async () => {
    const timestamp = "1700000000";
    const signed = await signStandardWebhook({
      id: SAMPLE_WEBHOOK_ID,
      timestamp,
      body: SAMPLE_BODY,
      secret: SAMPLE_SECRET_NEW,
    });
    if (!signed.ok) throw new Error(signed.error);

    const run = (nowSeconds: number, toleranceSeconds = DEFAULT_TOLERANCE_SECONDS) =>
      verifyStandardWebhook({
        id: SAMPLE_WEBHOOK_ID,
        timestamp,
        body: SAMPLE_BODY,
        signatureHeader: signed.data.signature,
        secrets: [SAMPLE_SECRET_NEW],
        nowSeconds,
        toleranceSeconds,
      });

    const inside = await run(1_700_000_299);
    expect(inside.ok && inside.data.status).toBe("valid");

    const exact = await run(1_700_000_300);
    expect(exact.ok).toBe(true);
    if (exact.ok) {
      expect(exact.data.status).toBe("valid");
      expect(exact.data.replay.boundary).toBe("exact");
      expect(exact.data.notes.some((note) => note.includes("exactly on"))).toBe(true);
    }

    const past = await run(1_700_000_301);
    expect(past.ok).toBe(true);
    if (past.ok) {
      expect(past.data.status).toBe("expired");
      expect(past.data.ok).toBe(false);
      expect(past.data.matched).toBe(true);
      expect(past.data.replay.withinTolerance).toBe(false);
      expect(past.data.replay.ageSeconds).toBe(301);
      expect(past.data.message).toContain("301s in the past");
    }

    const futureBoundary = await run(1_699_999_700);
    expect(futureBoundary.ok && futureBoundary.data.status).toBe("valid");

    const future = await run(1_699_999_699);
    expect(future.ok).toBe(true);
    if (future.ok) {
      expect(future.data.status).toBe("expired");
      expect(future.data.replay.ageSeconds).toBe(-301);
      expect(future.data.message).toContain("301s in the future");
    }

    const strict = await run(1_700_000_001, 0);
    expect(strict.ok && strict.data.status).toBe("expired");
    const exactNow = await run(1_700_000_000, 0);
    expect(exactNow.ok && exactNow.data.status).toBe("valid");
  });

  it("rejects a re-serialized or edited JSON body and explains the byte drift", async () => {
    const signed = await signStandardWebhook({
      id: SAMPLE_WEBHOOK_ID,
      timestamp: "1700000000",
      body: SAMPLE_BODY,
      secret: SAMPLE_SECRET_NEW,
    });
    if (!signed.ok) throw new Error(signed.error);

    const reordered = JSON.stringify(JSON.parse(SAMPLE_BODY), null, 2);
    const response = await verifyStandardWebhook({
      id: SAMPLE_WEBHOOK_ID,
      timestamp: "1700000000",
      body: reordered,
      signatureHeader: signed.data.signature,
      secrets: [SAMPLE_SECRET_NEW],
      nowSeconds: 1_700_000_010,
    });
    expect(response.ok).toBe(true);
    if (!response.ok) return;
    expect(response.data.status).toBe("invalid-signature");
    expect(response.data.matched).toBe(false);
    expect(response.data.body?.reserializedMatches).toBe(false);
    expect(response.data.body?.firstDifferenceIndex).toBeGreaterThanOrEqual(0);
    expect(response.data.notes.some((note) => note.includes("JSON round-trip hint"))).toBe(true);

    const trailing = await verifyStandardWebhook({
      id: SAMPLE_WEBHOOK_ID,
      timestamp: "1700000000",
      body: `${SAMPLE_BODY}\n`,
      signatureHeader: signed.data.signature,
      secrets: [SAMPLE_SECRET_NEW],
      nowSeconds: 1_700_000_010,
    });
    expect(trailing.ok && trailing.data.status).toBe("invalid-signature");
  });

  it("handles Unicode bodies and pretty-printed JSON when the raw bytes are signed correctly", async () => {
    const body =
      '{\n  "type": "invoice.paid",\n  "note": "支付成功 ✅ caf\u00e9",\n  "amount": 1.0\n}';
    const data = await verifyValid({ body, timestamp: "1700000000" });
    expect(data.status).toBe("valid");
    expect(data.body?.validJson).toBe(true);
    expect(data.body?.reserializedMatches).toBe(false);
    expect(data.signedBytes).toBe(
      new TextEncoder().encode(`${SAMPLE_WEBHOOK_ID}.1700000000.${body}`).length,
    );
    expect(data.body?.hints.some((hint) => hint.includes("newlines or indentation"))).toBe(true);
  });

  it("reports incomplete, malformed, and oversized inputs without throwing", async () => {
    const incomplete = await verifyStandardWebhook({
      id: "",
      timestamp: "",
      signatureHeader: "",
      body: "",
      secrets: [],
    });
    expect(incomplete.ok).toBe(true);
    if (incomplete.ok) {
      expect(incomplete.data.status).toBe("incomplete");
      expect(incomplete.data.message).toContain("webhook-id");
      expect(incomplete.data.message).toContain("webhook-timestamp");
      expect(incomplete.data.message).toContain("webhook-signature");
    }

    const badTimestamp = await verifyStandardWebhook({
      id: SAMPLE_WEBHOOK_ID,
      timestamp: "17e8",
      signatureHeader: VECTOR.signature,
      body: VECTOR.body,
      secrets: [SAMPLE_SECRET_NEW],
      nowSeconds: 1_700_000_000,
    });
    expect(badTimestamp.ok).toBe(true);
    if (badTimestamp.ok) {
      expect(badTimestamp.data.status).toBe("invalid-header");
      expect(badTimestamp.data.message).toContain("not an integer Unix timestamp");
    }

    const noPrefix = await verifyStandardWebhook({
      id: SAMPLE_WEBHOOK_ID,
      timestamp: "1700000000",
      signatureHeader: VECTOR.signature,
      body: VECTOR.body,
      secrets: ["MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw"],
      nowSeconds: 1_700_000_000,
    });
    expect(noPrefix.ok).toBe(true);
    if (noPrefix.ok) {
      expect(noPrefix.data.status).toBe("invalid-secret");
      expect(noPrefix.data.message).toContain("whsec_");
      expect(noPrefix.data.secrets[0].validFormat).toBe(false);
    }

    const asymmetricOnly = await verifyStandardWebhook({
      id: SAMPLE_WEBHOOK_ID,
      timestamp: "1700000000",
      signatureHeader: "v2a,aGVsbG8=",
      body: VECTOR.body,
      secrets: [SAMPLE_SECRET_NEW],
      nowSeconds: 1_700_000_000,
    });
    expect(asymmetricOnly.ok).toBe(true);
    if (asymmetricOnly.ok) {
      expect(asymmetricOnly.data.status).toBe("invalid-header");
      expect(asymmetricOnly.data.message).toContain("no v1");
      expect(asymmetricOnly.data.notes.some((note) => note.includes("v2a is an asymmetric"))).toBe(
        true,
      );
    }

    const tooLong = await verifyStandardWebhook({
      id: SAMPLE_WEBHOOK_ID,
      timestamp: "1700000000",
      signatureHeader: VECTOR.signature,
      body: "a".repeat(MAX_BODY_CHARS + 1),
      secrets: [SAMPLE_SECRET_NEW],
    });
    expect(tooLong.ok).toBe(false);
    if (!tooLong.ok) expect(tooLong.field).toBe("body");

    const badTolerance = await verifyStandardWebhook({
      id: SAMPLE_WEBHOOK_ID,
      timestamp: "1700000000",
      signatureHeader: VECTOR.signature,
      body: VECTOR.body,
      secrets: [SAMPLE_SECRET_NEW],
      toleranceSeconds: -1,
    });
    expect(badTolerance.ok).toBe(false);
    if (!badTolerance.ok) expect(badTolerance.field).toBe("toleranceSeconds");

    const tooManySecrets = await verifyStandardWebhook({
      id: SAMPLE_WEBHOOK_ID,
      timestamp: "1700000000",
      signatureHeader: VECTOR.signature,
      body: VECTOR.body,
      secrets: Array.from({ length: 11 }, () => SAMPLE_SECRET_NEW),
    });
    expect(tooManySecrets.ok).toBe(false);
    if (!tooManySecrets.ok) expect(tooManySecrets.field).toBe("secrets");
  });

  it("keeps valid v1 verification when a v2a signature sits beside it and flags dot IDs", async () => {
    const signed = await signStandardWebhook({
      id: "msg.with.dot",
      timestamp: "1700000000",
      body: SAMPLE_BODY,
      secret: SAMPLE_SECRET_NEW,
    });
    if (!signed.ok) throw new Error(signed.error);
    const response = await verifyStandardWebhook({
      id: "msg.with.dot",
      timestamp: "1700000000",
      body: SAMPLE_BODY,
      signatureHeader: `v2a,aGVsbG8= ${signed.data.signature}`,
      secrets: [SAMPLE_SECRET_NEW],
      nowSeconds: 1_700_000_005,
    });
    expect(response.ok).toBe(true);
    if (!response.ok) return;
    expect(response.data.status).toBe("valid");
    expect(response.data.signatures[0].supported).toBe(false);
    expect(response.data.signatures[1].matchedSecretIndexes).toEqual([0]);
    expect(response.data.notes.some((note) => note.includes("contains a dot"))).toBe(true);
    const report = formatReport(response.data);
    expect(report).toContain("Verdict: VALID");
    expect(report).not.toContain(SAMPLE_SECRET_NEW);
  });

  it("formats a report and cURL replay without echoing raw secrets", async () => {
    const data: VerifyResult = await verifyValid({ timestamp: "1700000000" });
    const curl = buildCurlCommand({
      url: "https://hooks.example.com/inbox?x=1",
      id: data.webhookId,
      timestamp: data.timestampHeader,
      signatureHeader: data.signatures[0].raw,
      body: data.body ? SAMPLE_BODY : "",
    });
    expect(curl.ok).toBe(true);
    if (!curl.ok) return;
    expect(curl.command).toContain("--data-binary");
    expect(curl.command).toContain("webhook-signature: v1,");
    expect(curl.command).toContain("content-type: application/json");

    const report = formatReport(data, { curl: curl.command });
    expect(report).toContain("STANDARD WEBHOOKS VERIFICATION");
    expect(report).toContain("TRUSTED KEYS (1)");
    expect(report).toContain("Key #1: 24 bytes");
    expect(report).toContain("cURL REPLAY");
    expect(report).not.toContain(SAMPLE_SECRET_NEW);
    expect(report).not.toContain("MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw");
  });

  it("signs deterministically and validates inputs for signing and cURL output", async () => {
    const signed = await signStandardWebhook({
      id: VECTOR.id,
      timestamp: Number(VECTOR.timestamp),
      body: VECTOR.body,
      secret: VECTOR.secret,
    });
    expect(signed).toEqual({
      ok: true,
      data: { signature: VECTOR.signature, headerValue: VECTOR.signature, keyBytes: 24 },
    });

    const badSecret = await signStandardWebhook({
      id: VECTOR.id,
      timestamp: VECTOR.timestamp,
      body: VECTOR.body,
      secret: "whsec_***not-base64***",
    });
    expect(badSecret.ok).toBe(false);
    const badTimestamp = await signStandardWebhook({
      id: VECTOR.id,
      timestamp: "17e8",
      body: VECTOR.body,
      secret: VECTOR.secret,
    });
    expect(badTimestamp.ok).toBe(false);

    const quoted = buildCurlCommand({
      url: "",
      id: "msg_1",
      timestamp: "1700000000",
      signatureHeader: "v1,abc",
      body: `{"note":"it's fine"}`,
    });
    expect(quoted.ok).toBe(true);
    if (quoted.ok) {
      expect(quoted.command).toContain("https://example.com/webhooks");
      expect(quoted.command).toContain(`'{"note":"it'\\''s fine"}'`);
    }

    const badUrl = buildCurlCommand({
      url: "ftp://example.com/hook",
      id: "msg_1",
      timestamp: "1700000000",
      signatureHeader: "v1,abc",
      body: "{}",
    });
    expect(badUrl.ok).toBe(false);
  });
});
