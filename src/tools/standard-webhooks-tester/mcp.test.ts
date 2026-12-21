import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import {
  buildSampleSignatures,
  SAMPLE_BODY,
  SAMPLE_KEY_NEW,
  SAMPLE_KEYS_TEXT,
  SAMPLE_WEBHOOK_ID,
} from "./logic";
import { toolDefinition } from "./mcp";

interface ParsedPayload {
  verdict: string;
  ok: boolean;
  message: string;
  matched: boolean;
  rotationMatched: boolean;
  replay: { ageSeconds: number; withinTolerance: boolean; boundary: string };
  signatures: { matchedKeyIndexes: number[] }[];
  keyChecks: { expectedSignature: string | null; keyBytes: number | null }[];
  signed: { signature: string } | null;
  curl: string | null;
  curlError: string | null;
  reportText: string;
}

describe("standard-webhooks-tester MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "standard-webhooks-tester")).toEqual([]);
  });

  it("verifies a dual-signed webhook during key rotation and returns a cURL command", async () => {
    const timestamp = "1700000000";
    const sample = await buildSampleSignatures(SAMPLE_WEBHOOK_ID, timestamp, SAMPLE_BODY);
    const result = await toolDefinition.execute({
      id: SAMPLE_WEBHOOK_ID,
      timestamp,
      signatureHeader: sample.headerValue,
      body: SAMPLE_BODY,
      secrets: sample.keysText,
      nowSeconds: 1_700_000_060,
      url: "https://hooks.example.com/inbox",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const parsed = JSON.parse(result.data) as ParsedPayload;
    expect(parsed.verdict).toBe("valid");
    expect(parsed.ok).toBe(true);
    expect(parsed.matched).toBe(true);
    expect(parsed.rotationMatched).toBe(true);
    expect(parsed.replay.ageSeconds).toBe(60);
    expect(parsed.replay.withinTolerance).toBe(true);
    expect(parsed.keyChecks[0].keyBytes).toBe(24);
    expect(parsed.signed?.signature).toBe(sample.headerValue.split(" ")[0]);
    expect(parsed.curl).toContain("curl -X POST 'https://hooks.example.com/inbox'");
    expect(parsed.curl).toContain("webhook-id: msg_2KWPBgLlAfxdpx2AI54pPJ85f4W");
    expect(parsed.reportText).toContain("Verdict: VALID");
    expect(parsed.reportText).not.toContain("MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw");
    expect(result.stats?.verdict).toBe("valid");
    expect(result.stats?.rotationMatched).toBe(true);
  });

  it("reports an expired replay window and an invalid signature as data, not tool errors", async () => {
    const timestamp = "1700000000";
    const sample = await buildSampleSignatures(SAMPLE_WEBHOOK_ID, timestamp, SAMPLE_BODY);
    const expired = await toolDefinition.execute({
      id: SAMPLE_WEBHOOK_ID,
      timestamp,
      signatureHeader: sample.headerValue,
      body: SAMPLE_BODY,
      secrets: SAMPLE_KEYS_TEXT,
      nowSeconds: 1_700_000_301,
    });
    expect(expired.ok).toBe(true);
    if (expired.ok) {
      const parsed = JSON.parse(expired.data) as ParsedPayload;
      expect(parsed.verdict).toBe("expired");
      expect(parsed.ok).toBe(false);
      expect(parsed.matched).toBe(true);
      expect(parsed.replay.boundary).toBe("outside");
      expect(parsed.curlError).toBeNull();
    }

    const tampered = await toolDefinition.execute({
      id: SAMPLE_WEBHOOK_ID,
      timestamp,
      signatureHeader: sample.headerValue,
      body: `${SAMPLE_BODY} `,
      secrets: SAMPLE_KEYS_TEXT,
      nowSeconds: 1_700_000_060,
    });
    expect(tampered.ok).toBe(true);
    if (tampered.ok) {
      const parsed = JSON.parse(tampered.data) as ParsedPayload;
      expect(parsed.verdict).toBe("invalid-signature");
      expect(parsed.matched).toBe(false);
      expect(parsed.reportText).toContain("RAW BODY");
    }

    const epochClock = await toolDefinition.execute({
      id: SAMPLE_WEBHOOK_ID,
      timestamp,
      signatureHeader: sample.headerValue,
      body: SAMPLE_BODY,
      secrets: SAMPLE_KEYS_TEXT,
      nowSeconds: 0,
    });
    expect(epochClock.ok).toBe(true);
    if (epochClock.ok) {
      const parsed = JSON.parse(epochClock.data) as ParsedPayload;
      expect(parsed.verdict).toBe("expired");
      expect(parsed.replay.ageSeconds).toBe(-1_700_000_000);
      expect(parsed.replay.boundary).toBe("outside");
    }
  });

  it("rejects missing, oversized, out-of-range, and non-object input", async () => {
    const missing = await toolDefinition.execute({
      id: "msg_1",
      timestamp: "1700000000",
      signatureHeader: "v1,abc",
      body: "{}",
    });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.field).toBe("secrets");

    const oversized = await toolDefinition.execute({
      id: "msg_1",
      timestamp: "1700000000",
      signatureHeader: "v1,abc",
      body: "{}",
      secrets: "a".repeat(toolDefinition.maxInputBytes + 1),
    });
    expect(oversized.ok).toBe(false);
    if (!oversized.ok) expect(oversized.error).toContain("limit");

    const badTolerance = await toolDefinition.execute({
      id: "msg_1",
      timestamp: "1700000000",
      signatureHeader: "v1,abc",
      body: "{}",
      secrets: SAMPLE_KEY_NEW,
      toleranceSeconds: 99_999,
    });
    expect(badTolerance.ok).toBe(false);
    if (!badTolerance.ok) expect(badTolerance.field).toBe("toleranceSeconds");

    const badUrl = await toolDefinition.execute({
      id: "msg_1",
      timestamp: "1700000000",
      signatureHeader: "v1,abc",
      body: "{}",
      secrets: SAMPLE_KEY_NEW,
      url: "not a url",
    });
    expect(badUrl.ok).toBe(true);
    if (badUrl.ok) {
      const parsed = JSON.parse(badUrl.data) as ParsedPayload;
      expect(parsed.curl).toBeNull();
      expect(parsed.curlError).toContain("http:// or https://");
    }

    const nonObject = await toolDefinition.execute(null);
    expect(nonObject.ok).toBe(false);
  });
});
