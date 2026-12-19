/**
 * Pure Standard Webhooks (symmetric v1) verification and signing helpers.
 * Uses Web Crypto only, with no DOM, React, or network imports, so the same
 * code runs in Node tests, the browser tab, and an MCP Worker.
 */

export const DEFAULT_TOLERANCE_SECONDS = 300;
export const MIN_TOLERANCE_SECONDS = 0;
export const MAX_TOLERANCE_SECONDS = 86_400;
export const MIN_SECRET_BYTES = 24;
export const MAX_SECRET_BYTES = 64;
export const MAX_BODY_CHARS = 100_000;
export const MAX_SECRETS = 10;
export const MAX_ID_CHARS = 256;
export const MAX_TIMESTAMP_CHARS = 24;
export const MAX_SIGNATURE_HEADER_CHARS = 8_192;
export const MAX_URL_CHARS = 2_048;
export const DEFAULT_WEBHOOK_URL = "https://example.com/webhooks";

export const SAMPLE_WEBHOOK_ID = "msg_2KWPBgLlAfxdpx2AI54pPJ85f4W";
export const SAMPLE_BODY =
  '{"type":"contact.created","timestamp":"2022-11-03T20:26:10.344522Z","data":{"id":"1f81eb52-5198-4599-803e-771906343485"}}';
export const SAMPLE_SECRET_NEW = "whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw";
export const SAMPLE_SECRET_OLD = "whsec_5WbX5kEWLbfH6C2z4D8Z3f4Fy0pXcQ2n";
export const SAMPLE_SECRETS_TEXT = `${SAMPLE_SECRET_NEW}\n${SAMPLE_SECRET_OLD}`;

export type WebhookStatus =
  | "valid"
  | "invalid-signature"
  | "expired"
  | "invalid-header"
  | "invalid-secret"
  | "incomplete";

export type ReplayBoundary = "inside" | "exact" | "outside";

export interface SecretAnalysis {
  index: number;
  label: string;
  validFormat: boolean;
  error: string | null;
  keyBytes: number | null;
  expectedSignature: string | null;
  matchedSignatureIndexes: number[];
  note: string | null;
}

export interface SignatureEntry {
  index: number;
  raw: string;
  version: string;
  signature: string;
  supported: boolean;
  formatValid: boolean;
  decodedBytes: number | null;
  matchedSecretIndexes: number[];
  note: string | null;
}

export interface ReplayWindow {
  nowSeconds: number;
  timestamp: number | null;
  ageSeconds: number | null;
  toleranceSeconds: number;
  withinTolerance: boolean | null;
  boundary: ReplayBoundary | null;
}

export interface BodyDiagnostics {
  characters: number;
  bytes: number;
  sha256: string;
  validJson: boolean;
  reserializedMatches: boolean | null;
  reserializedSha256: string | null;
  firstDifferenceIndex: number | null;
  hints: string[];
}

export interface VerifyResult {
  status: WebhookStatus;
  ok: boolean;
  message: string;
  notes: string[];
  webhookId: string;
  timestampHeader: string;
  timestamp: number | null;
  signedContentPrefix: string;
  signedBytes: number;
  signatures: SignatureEntry[];
  secrets: SecretAnalysis[];
  replay: ReplayWindow;
  matched: boolean;
  rotationMatched: boolean;
  body: BodyDiagnostics | null;
}

export interface VerifyInput {
  id: string;
  timestamp: string;
  signatureHeader: string;
  body: string;
  secrets: string[];
  toleranceSeconds?: number;
  nowSeconds?: number;
}

export type VerifyResponse =
  | { ok: true; data: VerifyResult }
  | { ok: false; error: string; field?: string };

export interface SignInput {
  id: string;
  timestamp: string | number;
  body: string;
  secret: string;
}

export interface SignData {
  signature: string;
  headerValue: string;
  keyBytes: number;
}

export type SignResponse = { ok: true; data: SignData } | { ok: false; error: string };

export interface CurlInput {
  url: string;
  id: string;
  timestamp: string;
  signatureHeader: string;
  body: string;
}

export type CurlResponse = { ok: true; command: string } | { ok: false; error: string };

const encoder = new TextEncoder();

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function base64ToBytes(value: string): Uint8Array<ArrayBuffer> | null {
  const cleaned = value.trim().replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/");
  if (!cleaned) return null;
  const padded = cleaned + "=".repeat((4 - (cleaned.length % 4)) % 4);
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(padded)) return null;
  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

/** Constant-time byte comparison so failures never leak a matching prefix. */
export function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(input));
  let out = "";
  for (const byte of new Uint8Array(digest)) out += byte.toString(16).padStart(2, "0");
  return out;
}

function stripWrappingQuotes(value: string): string {
  const trimmed = value.trim();
  const first = trimmed.charAt(0);
  const last = trimmed.charAt(trimmed.length - 1);
  if (trimmed.length >= 2 && first === last && (first === '"' || first === "'")) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

export function parseSecretList(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

interface DecodedSecret {
  ok: boolean;
  bytes: Uint8Array<ArrayBuffer> | null;
  error: string | null;
  note: string | null;
}

function decodeSecret(raw: string): DecodedSecret {
  const cleaned = stripWrappingQuotes(raw);
  if (!cleaned) {
    return { ok: false, bytes: null, error: "Secret is empty.", note: null };
  }
  if (!cleaned.startsWith("whsec_")) {
    return {
      ok: false,
      bytes: null,
      error:
        "Secret must start with whsec_ followed by the Base64-encoded key, for example whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw.",
      note: null,
    };
  }
  const encoded = cleaned.slice("whsec_".length);
  if (!encoded) {
    return {
      ok: false,
      bytes: null,
      error: "Secret has nothing after the whsec_ prefix.",
      note: null,
    };
  }
  const decodedBytes = base64ToBytes(encoded);
  const bytes: Uint8Array<ArrayBuffer> | null = decodedBytes as Uint8Array<ArrayBuffer> | null;
  if (!bytes || bytes.length === 0) {
    return {
      ok: false,
      bytes: null,
      error: "Secret after whsec_ is not valid Base64. Copy the whole secret again.",
      note: null,
    };
  }
  if (bytes.length < MIN_SECRET_BYTES || bytes.length > MAX_SECRET_BYTES) {
    return {
      ok: true,
      bytes,
      error: null,
      note: `Key decodes to ${bytes.length} bytes; the spec generates 24 to 64 random bytes.`,
    };
  }
  return { ok: true, bytes, error: null, note: null };
}

interface ParsedSignature {
  version: string;
  signature: string;
  supported: boolean;
  formatValid: boolean;
  decodedBytes: Uint8Array | null;
  note: string | null;
}

function parseSignatureToken(token: string): ParsedSignature {
  const comma = token.indexOf(",");
  if (comma <= 0) {
    return {
      version: "",
      signature: token,
      supported: false,
      formatValid: false,
      decodedBytes: null,
      note: "Missing the version prefix. Signatures look like v1,<base64>.",
    };
  }
  const version = token.slice(0, comma).trim().toLowerCase();
  const signature = token.slice(comma + 1).trim();
  if (version === "v2a") {
    return {
      version,
      signature,
      supported: false,
      formatValid: false,
      decodedBytes: null,
      note: "v2a is an asymmetric ed25519 signature. This tool verifies symmetric whsec_ v1 signatures only.",
    };
  }
  if (version !== "v1") {
    return {
      version,
      signature,
      supported: false,
      formatValid: false,
      decodedBytes: null,
      note: `Skipped unsupported signature version "${version}".`,
    };
  }
  const decoded = base64ToBytes(signature);
  if (!decoded) {
    return {
      version,
      signature,
      supported: true,
      formatValid: false,
      decodedBytes: null,
      note: "Signature after v1, is not valid Base64. Check for a cut-off copy.",
    };
  }
  if (decoded.length !== 32) {
    return {
      version,
      signature,
      supported: true,
      formatValid: false,
      decodedBytes: decoded,
      note: `Signature decodes to ${decoded.length} bytes, but HMAC-SHA256 is 32 bytes.`,
    };
  }
  return {
    version,
    signature,
    supported: true,
    formatValid: true,
    decodedBytes: decoded,
    note: null,
  };
}

async function hmacSha256(
  keyBytes: Uint8Array<ArrayBuffer>,
  content: string,
): Promise<Uint8Array<ArrayBuffer>> {
  const key = await crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(content));
  return new Uint8Array<ArrayBuffer>(signature as ArrayBuffer);
}

function firstDifference(a: string, b: string): number | null {
  if (a === b) return null;
  const length = Math.min(a.length, b.length);
  for (let i = 0; i < length; i++) {
    if (a[i] !== b[i]) return i;
  }
  return length;
}

export async function diagnoseRawBody(raw: string): Promise<BodyDiagnostics> {
  const bytes = encoder.encode(raw).length;
  const sha256 = await sha256Hex(raw);
  const hints: string[] = [];
  const diagnostics: BodyDiagnostics = {
    characters: raw.length,
    bytes,
    sha256,
    validJson: false,
    reserializedMatches: null,
    reserializedSha256: null,
    firstDifferenceIndex: null,
    hints,
  };

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    hints.push(
      "This body is not valid JSON, so it is signed byte for byte. Keep any whitespace exactly as received.",
    );
    return diagnostics;
  }

  diagnostics.validJson = true;
  const reserialized = JSON.stringify(parsed);
  diagnostics.reserializedMatches = reserialized === raw;
  diagnostics.reserializedSha256 = await sha256Hex(reserialized);
  diagnostics.firstDifferenceIndex = firstDifference(raw, reserialized);

  if (reserialized === raw) {
    hints.push(
      "This body is already compact JSON, so JSON.parse plus JSON.stringify keeps the same bytes. Key order and number formatting can still change after a framework parses it.",
    );
    return diagnostics;
  }

  hints.push(
    `A JSON.parse plus JSON.stringify round-trip changes the signed bytes at character ${diagnostics.firstDifferenceIndex}. Verify the raw request body, never a re-serialized object.`,
  );

  if (/\s$/.test(raw)) {
    hints.push(
      "The body ends with whitespace; proxies and editors add it silently, and it is signed too.",
    );
  }
  if (/\n/.test(raw.trimEnd()) || /^\s/.test(raw)) {
    hints.push(
      "It contains newlines or indentation that compact JSON.stringify() output will not reproduce.",
    );
  }
  if (/\\u[0-9a-f]{4}/i.test(raw)) {
    hints.push(
      "It contains \\uXXXX escapes that JSON.stringify() replaces with literal UTF-8 characters.",
    );
  }
  if (/:\s*-?(?:\d+\.\d+|\d+[eE][+-]?\d)/.test(raw)) {
    hints.push(
      "It contains decimal or exponent numbers; re-serializing can normalize 1.0 to 1 or 1e3 to 1000.",
    );
  }

  return diagnostics;
}

function emptyReplay(nowSeconds: number, toleranceSeconds: number): ReplayWindow {
  return {
    nowSeconds,
    timestamp: null,
    ageSeconds: null,
    toleranceSeconds,
    withinTolerance: null,
    boundary: null,
  };
}

export async function verifyStandardWebhook(input: VerifyInput): Promise<VerifyResponse> {
  const toleranceSeconds = input.toleranceSeconds ?? DEFAULT_TOLERANCE_SECONDS;
  const nowSeconds = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  const id = input.id.trim();
  const timestampHeader = input.timestamp.trim();
  const signatureHeader = input.signatureHeader.trim();
  const body = input.body;
  const secretLines = input.secrets
    .map((secret) => secret.trim())
    .filter((secret) => secret.length > 0);

  if (id.length > MAX_ID_CHARS) {
    return {
      ok: false,
      error: `webhook-id is longer than ${MAX_ID_CHARS} characters.`,
      field: "id",
    };
  }
  if (timestampHeader.length > MAX_TIMESTAMP_CHARS) {
    return {
      ok: false,
      error: `webhook-timestamp is longer than ${MAX_TIMESTAMP_CHARS} digits.`,
      field: "timestamp",
    };
  }
  if (signatureHeader.length > MAX_SIGNATURE_HEADER_CHARS) {
    return {
      ok: false,
      error: `webhook-signature is longer than ${MAX_SIGNATURE_HEADER_CHARS} characters.`,
      field: "signature",
    };
  }
  if (body.length > MAX_BODY_CHARS) {
    return {
      ok: false,
      error: `Raw body is ${body.length.toLocaleString("en-US")} characters; the limit is ${MAX_BODY_CHARS.toLocaleString("en-US")}.`,
      field: "body",
    };
  }
  if (secretLines.length > MAX_SECRETS) {
    return {
      ok: false,
      error: `Use at most ${MAX_SECRETS} secrets per verification.`,
      field: "secrets",
    };
  }
  if (
    !Number.isInteger(toleranceSeconds) ||
    toleranceSeconds < MIN_TOLERANCE_SECONDS ||
    toleranceSeconds > MAX_TOLERANCE_SECONDS
  ) {
    return {
      ok: false,
      error: `Tolerance must be a whole number of seconds from ${MIN_TOLERANCE_SECONDS} to ${MAX_TOLERANCE_SECONDS}.`,
      field: "toleranceSeconds",
    };
  }
  if (!Number.isInteger(nowSeconds) || nowSeconds < 0 || nowSeconds > 99_999_999_999) {
    return {
      ok: false,
      error: "The simulated current time must be a whole Unix timestamp in seconds.",
      field: "nowSeconds",
    };
  }

  const base = {
    webhookId: id,
    timestampHeader,
    signedContentPrefix: "",
    signedBytes: 0,
    signatures: [] as SignatureEntry[],
    secrets: [] as SecretAnalysis[],
    replay: emptyReplay(nowSeconds, toleranceSeconds),
    matched: false,
    rotationMatched: false,
    body: null as BodyDiagnostics | null,
  };

  const missing: string[] = [];
  if (!id) missing.push("webhook-id");
  if (!timestampHeader) missing.push("webhook-timestamp");
  if (!signatureHeader) missing.push("webhook-signature");
  if (!body) missing.push("the raw request body");
  if (secretLines.length === 0) missing.push("a whsec_ signing secret");

  if (missing.length > 0) {
    return {
      ok: true,
      data: {
        ...base,
        status: "incomplete",
        timestamp: null,
        ok: false,
        message: `Add ${missing.join(", ")} to verify this webhook.`,
        notes: [],
      },
    };
  }

  const bodyDiagnostics = await diagnoseRawBody(body);
  base.body = bodyDiagnostics;

  if (!/^\d+$/.test(timestampHeader)) {
    return {
      ok: true,
      data: {
        ...base,
        status: "invalid-header",
        ok: false,
        timestamp: null,
        message: `webhook-timestamp "${timestampHeader}" is not an integer Unix timestamp in seconds.`,
        notes: [
          "webhook-timestamp must be digits only, for example 1767225600. The timestamp is part of the signed content.",
        ],
      },
    };
  }

  const timestamp = Number(timestampHeader);
  if (!Number.isSafeInteger(timestamp)) {
    return {
      ok: true,
      data: {
        ...base,
        status: "invalid-header",
        ok: false,
        timestamp: null,
        message: "webhook-timestamp is too large to be a Unix timestamp in seconds.",
        notes: [],
      },
    };
  }

  const signedContent = `${id}.${timestampHeader}.${body}`;
  base.signedContentPrefix = `${id}.${timestampHeader}.`;
  base.signedBytes = encoder.encode(signedContent).length;

  const notes: string[] = [];
  const secrets: SecretAnalysis[] = [];
  const usableSecrets: Array<{
    index: number;
    bytes: Uint8Array<ArrayBuffer>;
    digest: Uint8Array<ArrayBuffer>;
    expected: string;
  }> = [];

  for (let index = 0; index < secretLines.length; index++) {
    const decoded = decodeSecret(secretLines[index]);
    const label = `Key #${index + 1}`;
    if (!decoded.ok || !decoded.bytes) {
      secrets.push({
        index,
        label,
        validFormat: false,
        error: decoded.error ?? "Secret could not be decoded.",
        keyBytes: null,
        expectedSignature: null,
        matchedSignatureIndexes: [],
        note: null,
      });
      continue;
    }
    const digest = await hmacSha256(decoded.bytes, signedContent);
    const expected = `v1,${bytesToBase64(digest)}`;
    usableSecrets.push({ index, bytes: decoded.bytes, digest, expected });
    secrets.push({
      index,
      label,
      validFormat: true,
      error: null,
      keyBytes: decoded.bytes.length,
      expectedSignature: expected,
      matchedSignatureIndexes: [],
      note: decoded.note,
    });
    if (decoded.note) notes.push(`${label}: ${decoded.note}`);
  }

  if (usableSecrets.length === 0) {
    const firstError = secrets.find((secret) => secret.error)?.error ?? "No usable signing secret.";
    return {
      ok: true,
      data: {
        ...base,
        status: "invalid-secret",
        ok: false,
        timestamp: null,
        message: firstError,
        notes: [
          "The secret must be the whsec_ string from the provider dashboard, not the decoded bytes.",
        ],
        secrets,
      },
    };
  }

  const tokens = signatureHeader.split(/\s+/).filter(Boolean);
  const signatures: SignatureEntry[] = tokens.map((token, index) => {
    const parsed = parseSignatureToken(token);
    const entry: SignatureEntry = {
      index,
      raw: token,
      version: parsed.version,
      signature: parsed.signature,
      supported: parsed.supported,
      formatValid: parsed.formatValid,
      decodedBytes: parsed.decodedBytes ? parsed.decodedBytes.length : null,
      matchedSecretIndexes: [],
      note: parsed.note,
    };
    if (parsed.note) notes.push(`Signature #${index + 1}: ${parsed.note}`);
    return entry;
  });

  const supportedSignatures = signatures.filter((entry) => entry.supported && entry.formatValid);
  if (supportedSignatures.length === 0) {
    const onlyUnsupported = signatures.every((entry) => !entry.supported);
    return {
      ok: true,
      data: {
        ...base,
        status: "invalid-header",
        ok: false,
        timestamp: null,
        message: onlyUnsupported
          ? "webhook-signature has no v1 (HMAC-SHA256) signature. This tester verifies symmetric v1 signatures only."
          : "webhook-signature has no well-formed v1,<base64> signature to compare.",
        notes,
        signatures,
        secrets,
      },
    };
  }

  for (const entry of signatures) {
    if (!entry.supported || !entry.formatValid || !entry.decodedBytes) continue;
    const decoded = base64ToBytes(entry.signature);
    if (!decoded) continue;
    for (const secret of usableSecrets) {
      const matches = timingSafeEqual(decoded, secret.digest);
      if (!matches) continue;
      entry.matchedSecretIndexes.push(secret.index);
      const secretRow = secrets.find((row) => row.index === secret.index);
      if (secretRow && !secretRow.matchedSignatureIndexes.includes(entry.index)) {
        secretRow.matchedSignatureIndexes.push(entry.index);
      }
    }
  }

  const matched = signatures.some((entry) => entry.matchedSecretIndexes.length > 0);
  const matchedSecretIndexes = new Set<number>();
  const matchedSignatureCount = signatures.filter(
    (entry) => entry.matchedSecretIndexes.length > 0,
  ).length;
  for (const entry of signatures) {
    for (const index of entry.matchedSecretIndexes) matchedSecretIndexes.add(index);
  }
  const firstMatchedSecret = Math.min(...matchedSecretIndexes);
  const rotationMatched = matched && [...matchedSecretIndexes].some((index) => index > 0);

  const ageSeconds = nowSeconds - timestamp;
  const absAge = Math.abs(ageSeconds);
  const withinTolerance = absAge <= toleranceSeconds;
  const boundary: ReplayBoundary = !withinTolerance
    ? "outside"
    : absAge === toleranceSeconds
      ? "exact"
      : "inside";
  const replay: ReplayWindow = {
    nowSeconds,
    timestamp,
    ageSeconds,
    toleranceSeconds,
    withinTolerance,
    boundary,
  };

  if (id.includes(".")) {
    notes.push(
      "webhook-id contains a dot. The spec forbids dots in message IDs because the signed content uses dots as separators.",
    );
  }
  if (matched && rotationMatched) {
    notes.push(
      `Matched key #${firstMatchedSecret + 1} (not key #1). Verification succeeds during secret rotation while the previous secret is still trusted.`,
    );
  }
  if (matchedSignatureCount > 1) {
    notes.push(
      `Multi-signature rotation: ${matchedSignatureCount} of ${signatures.length} signatures matched trusted keys.`,
    );
  }
  if (!matched) {
    notes.push(
      "No v1 signature matched any trusted key. Check the raw body bytes, webhook-id, webhook-timestamp, and that the secret is the whsec_ Base64 string.",
    );
    if (bodyDiagnostics.reserializedMatches === false) {
      notes.push(
        `JSON round-trip hint: the raw body differs from compact JSON.stringify() at character ${bodyDiagnostics.firstDifferenceIndex}. Re-serialized JSON breaks the HMAC.`,
      );
    }
  }
  if (!withinTolerance) {
    const direction = ageSeconds > 0 ? "in the past" : "in the future";
    notes.push(
      `webhook-timestamp is ${absAge.toLocaleString("en-US")}s ${direction}; the replay window is ±${toleranceSeconds}s. Check clock sync with NTP before widening the window.`,
    );
  } else if (boundary === "exact") {
    notes.push(
      `webhook-timestamp sits exactly on the ±${toleranceSeconds}s replay boundary and is still accepted.`,
    );
  }

  let status: WebhookStatus;
  let ok: boolean;
  let message: string;
  const keyLabel = matched
    ? matchedSecretIndexes.size === 1
      ? `key #${firstMatchedSecret + 1}`
      : `${matchedSecretIndexes.size} trusted keys`
    : "any trusted key";

  if (matched && withinTolerance) {
    status = "valid";
    ok = true;
    message = `Signature verified with ${keyLabel} and the timestamp is inside the ±${toleranceSeconds}s replay window.`;
  } else if (matched) {
    status = "expired";
    ok = false;
    const direction = ageSeconds > 0 ? "in the past" : "in the future";
    message = `Signature bytes match, but webhook-timestamp is ${absAge.toLocaleString("en-US")}s ${direction} and the ±${toleranceSeconds}s replay window rejects it.`;
  } else {
    status = "invalid-signature";
    ok = false;
    message = `No signature matched. Expected ${usableSecrets[0].expected.slice(0, 18)}… calculated with key #1 over webhook-id.timestamp.body.`;
  }

  return {
    ok: true,
    data: {
      ...base,
      status,
      ok,
      message,
      notes,
      timestamp,
      signatures,
      secrets,
      replay,
      matched,
      rotationMatched,
    },
  };
}

export async function signStandardWebhook(input: SignInput): Promise<SignResponse> {
  const id = input.id.trim();
  const timestamp =
    typeof input.timestamp === "number" ? String(input.timestamp) : input.timestamp.trim();
  if (!id) return { ok: false, error: "webhook-id is required to sign." };
  if (!/^\d+$/.test(timestamp)) {
    return { ok: false, error: "webhook-timestamp must be an integer Unix timestamp in seconds." };
  }
  if (input.body.length > MAX_BODY_CHARS) {
    return {
      ok: false,
      error: `Raw body is longer than ${MAX_BODY_CHARS.toLocaleString("en-US")} characters.`,
    };
  }
  const decoded = decodeSecret(input.secret);
  if (!decoded.ok || !decoded.bytes) {
    return { ok: false, error: decoded.error ?? "Secret could not be decoded." };
  }
  const content = `${id}.${timestamp}.${input.body}`;
  const digest = await hmacSha256(decoded.bytes, content);
  const signature = `v1,${bytesToBase64(digest)}`;
  return {
    ok: true,
    data: { signature, headerValue: signature, keyBytes: decoded.bytes.length },
  };
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export function normalizeWebhookUrl(value: string): { url: string; error: string | null } {
  const trimmed = value.trim();
  if (!trimmed) return { url: DEFAULT_WEBHOOK_URL, error: null };
  if (trimmed.length > MAX_URL_CHARS) {
    return { url: DEFAULT_WEBHOOK_URL, error: `URL is longer than ${MAX_URL_CHARS} characters.` };
  }
  if (!/^https?:\/\/[^\s]+$/i.test(trimmed)) {
    return {
      url: DEFAULT_WEBHOOK_URL,
      error: "Endpoint URL must start with http:// or https:// and contain no spaces.",
    };
  }
  return { url: trimmed, error: null };
}

export function buildCurlCommand(input: CurlInput): CurlResponse {
  const normalized = normalizeWebhookUrl(input.url);
  if (normalized.error) return { ok: false, error: normalized.error };
  const id = input.id.trim();
  const timestamp = input.timestamp.trim();
  const signatureHeader = input.signatureHeader.trim();
  const lines = [
    `curl -X POST ${shellQuote(normalized.url)} \\`,
    `  -H ${shellQuote("content-type: application/json")} \\`,
    `  -H ${shellQuote(`webhook-id: ${id}`)} \\`,
    `  -H ${shellQuote(`webhook-timestamp: ${timestamp}`)} \\`,
    `  -H ${shellQuote(`webhook-signature: ${signatureHeader}`)} \\`,
    `  --data-binary ${shellQuote(input.body)}`,
  ];
  return { ok: true, command: lines.join("\n") };
}

function formatAge(ageSeconds: number | null): string {
  if (ageSeconds === null) return "unknown age";
  const abs = Math.abs(ageSeconds);
  if (abs === 0) return "now";
  return ageSeconds > 0
    ? `${abs.toLocaleString("en-US")}s ago`
    : `${abs.toLocaleString("en-US")}s in the future`;
}

export function formatReport(result: VerifyResult, extras: { curl?: string } = {}): string {
  const lines: string[] = [];
  lines.push("STANDARD WEBHOOKS VERIFICATION");
  lines.push(`Verdict: ${result.status.toUpperCase()} — ${result.message}`);
  lines.push("");
  lines.push(`webhook-id: ${result.webhookId || "(missing)"}`);
  lines.push(
    `webhook-timestamp: ${result.timestampHeader || "(missing)"}${
      result.timestamp !== null
        ? ` (${formatAge(result.replay.ageSeconds)}, window ±${result.replay.toleranceSeconds}s)`
        : ""
    }`,
  );
  if (result.signedContentPrefix) {
    lines.push(
      `Signed content: ${result.signedContentPrefix}{raw body} (${result.signedBytes.toLocaleString("en-US")} bytes)`,
    );
  }
  lines.push("");

  if (result.signatures.length > 0) {
    lines.push(`SIGNATURES (${result.signatures.length})`);
    for (const entry of result.signatures) {
      const version = entry.version ? `${entry.version},` : "";
      const match =
        entry.matchedSecretIndexes.length > 0
          ? `matched key ${entry.matchedSecretIndexes.map((index) => `#${index + 1}`).join(", ")}`
          : entry.note
            ? entry.note
            : "no match";
      const shortSig =
        entry.signature.length > 24
          ? `${entry.signature.slice(0, 20)}…${entry.signature.slice(-4)}`
          : entry.signature;
      lines.push(`  #${entry.index + 1} ${version}${shortSig} -> ${match}`);
    }
    lines.push("");
  }

  if (result.secrets.length > 0) {
    lines.push(`TRUSTED KEYS (${result.secrets.length})`);
    for (const secret of result.secrets) {
      if (!secret.validFormat) {
        lines.push(`  ${secret.label}: invalid — ${secret.error}`);
        continue;
      }
      const matched =
        secret.matchedSignatureIndexes.length > 0
          ? `matched signature ${secret.matchedSignatureIndexes.map((index) => `#${index + 1}`).join(", ")}`
          : "no signature matched";
      lines.push(
        `  ${secret.label}: ${secret.keyBytes} bytes -> ${secret.expectedSignature} (${matched})`,
      );
    }
    lines.push("");
  }

  if (result.body) {
    lines.push("RAW BODY");
    lines.push(
      `  ${result.body.bytes.toLocaleString("en-US")} bytes, SHA-256 ${result.body.sha256}`,
    );
    if (result.body.validJson) {
      lines.push(
        result.body.reserializedMatches
          ? "  JSON.parse + JSON.stringify keeps the same bytes."
          : `  JSON.parse + JSON.stringify changes the bytes at character ${result.body.firstDifferenceIndex}.`,
      );
    } else {
      lines.push("  Not JSON; signed byte for byte.");
    }
    for (const hint of result.body.hints) lines.push(`  - ${hint}`);
    lines.push("");
  }

  if (result.notes.length > 0) {
    lines.push("NOTES");
    for (const note of result.notes) lines.push(`  - ${note}`);
    lines.push("");
  }

  if (extras.curl) {
    lines.push("cURL REPLAY");
    lines.push(extras.curl);
    lines.push("");
  }

  return lines.join("\n").trimEnd();
}

export async function buildSampleSignatures(
  id: string,
  timestamp: string,
  body: string,
): Promise<{ headerValue: string; secretsText: string }> {
  const results = await Promise.all([
    signStandardWebhook({ id, timestamp, body, secret: SAMPLE_SECRET_NEW }),
    signStandardWebhook({ id, timestamp, body, secret: SAMPLE_SECRET_OLD }),
  ]);
  const signatures = results
    .map((result) => (result.ok ? result.data.signature : ""))
    .filter(Boolean);
  return { headerValue: signatures.join(" "), secretsText: SAMPLE_SECRETS_TEXT };
}
