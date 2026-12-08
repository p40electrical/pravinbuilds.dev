/**
 * Pure webhook signature verification helpers built on Web Crypto.
 * No DOM, React, or network imports so the same code runs in Node tests,
 * the browser tab, and a Web Worker.
 */

export type HmacAlgorithm = "sha1" | "sha256" | "sha512";
export type SignatureEncoding = "hex" | "base64";
export type ProviderPreset = "github" | "stripe" | "generic";

export type VerifyStatus = "match" | "mismatch" | "expired" | "incomplete" | "invalid-header";

export interface VerifyOptions {
  provider: ProviderPreset;
  algorithm: HmacAlgorithm;
  outputEncoding: SignatureEncoding;
  /** Seconds a Stripe timestamp may drift. 0 or less disables the check. */
  toleranceSeconds: number;
  /** Injectable clock (seconds since epoch) so timestamp tests stay deterministic. */
  nowSeconds?: number;
}

export interface VerifyInput {
  payload: string;
  secret: string;
  signatureHeader: string;
  options?: Partial<VerifyOptions>;
}

export interface SignatureCandidate {
  value: string;
  decodedBytes: number | null;
  matches: boolean;
}

export interface VerifyResult {
  status: VerifyStatus;
  ok: boolean;
  provider: ProviderPreset;
  algorithm: HmacAlgorithm;
  message: string;
  expected: {
    hex: string;
    base64: string;
    header: string;
  };
  provided: SignatureCandidate[];
  signedBytes: number;
  timestamp: number | null;
  timestampAgeSeconds: number | null;
  toleranceSeconds: number;
  notes: string[];
}

export interface RawBodyDiagnostics {
  characters: number;
  bytes: number;
  sha256: string;
  validJson: boolean;
  reserializedMatches: boolean | null;
  reserializedSha256: string | null;
  firstDifferenceIndex: number | null;
  hints: string[];
}

export const DEFAULT_OPTIONS: VerifyOptions = {
  provider: "github",
  algorithm: "sha256",
  outputEncoding: "hex",
  toleranceSeconds: 300,
};

const HASH_NAMES: Record<HmacAlgorithm, string> = {
  sha1: "SHA-1",
  sha256: "SHA-256",
  sha512: "SHA-512",
};

const SIGNATURE_PREFIX = /^(?:sha1|sha256|sha512|v0|v1)=/i;

const encoder = new TextEncoder();

export function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (const byte of bytes) out += byte.toString(16).padStart(2, "0");
  return out;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function hexToBytes(hex: string): Uint8Array | null {
  const cleaned = hex.trim().replace(/^0x/i, "");
  if (!cleaned || cleaned.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(cleaned)) return null;
  const bytes = new Uint8Array(cleaned.length / 2);
  for (let i = 0; i < cleaned.length; i += 2) {
    bytes[i / 2] = Number.parseInt(cleaned.slice(i, i + 2), 16);
  }
  return bytes;
}

export function base64ToBytes(value: string): Uint8Array | null {
  const cleaned = value
    .trim()
    .replace(/[\r\n\t\s]/g, "")
    .replace(/-/g, "+")
    .replace(/_/g, "/");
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

/** Constant-time byte comparison so failures never leak a matching prefix timing. */
export function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export async function hmacSign(
  payload: string,
  secret: string,
  algorithm: HmacAlgorithm,
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: HASH_NAMES[algorithm] },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(payload));
  return new Uint8Array(signature);
}

export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(input));
  return bytesToHex(new Uint8Array(digest));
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

/** Removes `sha256=`, `sha1=`, `sha512=`, `v1=`, and `v0=` prefixes plus stray quotes. */
export function stripSignaturePrefix(value: string): string {
  return stripWrappingQuotes(stripWrappingQuotes(value).replace(SIGNATURE_PREFIX, ""));
}

function decodeCandidate(value: string): Uint8Array | null {
  const cleaned = stripSignaturePrefix(value).replace(/\s+/g, "");
  if (!cleaned) return null;
  if (/^[0-9a-f]+$/i.test(cleaned) && cleaned.length % 2 === 0) {
    const hexBytes = hexToBytes(cleaned);
    if (hexBytes) return hexBytes;
  }
  return base64ToBytes(cleaned);
}

export interface StripeHeaderParse {
  ok: boolean;
  timestamp: number | null;
  signatures: string[];
  ignoredEntries: number;
  error?: string;
}

export function parseStripeSignatureHeader(header: string): StripeHeaderParse {
  const entries = header
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);

  let timestamp: number | null = null;
  const signatures: string[] = [];
  let ignoredEntries = 0;

  for (const entry of entries) {
    const separator = entry.indexOf("=");
    if (separator === -1) {
      ignoredEntries += 1;
      continue;
    }
    const key = entry.slice(0, separator).trim().toLowerCase();
    const value = stripWrappingQuotes(entry.slice(separator + 1));
    if (!value) {
      ignoredEntries += 1;
      continue;
    }
    if (key === "t") {
      const parsed = Number(value);
      if (Number.isFinite(parsed) && parsed > 0) {
        timestamp = Math.floor(parsed);
      } else {
        ignoredEntries += 1;
      }
    } else if (key === "v1") {
      signatures.push(value);
    } else {
      ignoredEntries += 1;
    }
  }

  if (timestamp === null) {
    return {
      ok: false,
      timestamp,
      signatures,
      ignoredEntries,
      error: "Stripe-Signature is missing its t= timestamp. Copy the whole header value.",
    };
  }
  if (signatures.length === 0) {
    return {
      ok: false,
      timestamp,
      signatures,
      ignoredEntries,
      error: "Stripe-Signature has a t= timestamp but no v1= signature to compare.",
    };
  }

  return { ok: true, timestamp, signatures, ignoredEntries };
}

function toHeaderValue(
  provider: ProviderPreset,
  algorithm: HmacAlgorithm,
  hex: string,
  base64: string,
  timestamp: number | null,
  outputEncoding: SignatureEncoding,
): string {
  if (provider === "stripe" && timestamp !== null) {
    return `t=${timestamp},v1=${hex}`;
  }
  if (provider === "github") {
    const scheme = algorithm === "sha1" ? "sha1" : algorithm;
    return `${scheme}=${hex}`;
  }
  return outputEncoding === "base64" ? base64 : hex;
}

export async function verifySignature(input: VerifyInput): Promise<VerifyResult> {
  const options: VerifyOptions = { ...DEFAULT_OPTIONS, ...input.options };
  const provider = options.provider;
  const algorithm = options.algorithm;

  const emptyResult: VerifyResult = {
    status: "incomplete",
    ok: false,
    provider,
    algorithm,
    message: "",
    expected: { hex: "", base64: "", header: "" },
    provided: [],
    signedBytes: 0,
    timestamp: null,
    timestampAgeSeconds: null,
    toleranceSeconds: options.toleranceSeconds,
    notes: [],
  };

  const missing: string[] = [];
  if (!input.payload) missing.push("the raw request body");
  if (!input.secret) missing.push("the signing secret");
  if (!input.signatureHeader.trim()) missing.push("the signature header");

  if (missing.length > 0) {
    return {
      ...emptyResult,
      message: `Paste ${missing.join(", ")} to compare signatures.`,
    };
  }

  let timestamp: number | null = null;
  let candidates: string[] = [];
  let signedPayload = input.payload;
  const notes: string[] = [];

  if (provider === "stripe") {
    const parsed = parseStripeSignatureHeader(input.signatureHeader);
    timestamp = parsed.timestamp;
    if (!parsed.ok) {
      return {
        ...emptyResult,
        status: "invalid-header",
        message: parsed.error ?? "Stripe-Signature header could not be parsed.",
        timestamp,
        notes:
          parsed.ignoredEntries > 0
            ? [
                `Ignored ${parsed.ignoredEntries} unrecognized header entr${parsed.ignoredEntries === 1 ? "y" : "ies"}.`,
              ]
            : [],
      };
    }
    candidates = parsed.signatures;
    signedPayload = `${parsed.timestamp}.${input.payload}`;
    notes.push("Stripe signs the string `${t}.${rawBody}`, so the timestamp is part of the MAC.");
    if (parsed.ignoredEntries > 0) {
      notes.push(
        `Ignored ${parsed.ignoredEntries} header entr${parsed.ignoredEntries === 1 ? "y" : "ies"} that were not t= or v1=.`,
      );
    }
  } else {
    candidates = input.signatureHeader
      .split(",")
      .map((entry) => stripSignaturePrefix(entry))
      .filter(Boolean);
  }

  if (candidates.length === 0) {
    return {
      ...emptyResult,
      status: "invalid-header",
      message: "No candidate signature found in the header value.",
    };
  }

  const secretBytes = encoder.encode(input.secret);
  if (secretBytes.length === 0) {
    return {
      ...emptyResult,
      status: "incomplete",
      message: "The signing secret is empty. Use the exact secret the provider shows you.",
    };
  }

  const digest = await hmacSign(signedPayload, input.secret, algorithm);
  const expectedHex = bytesToHex(digest);
  const expectedBase64 = bytesToBase64(digest);

  const provided: SignatureCandidate[] = candidates.map((value) => {
    const decoded = decodeCandidate(value);
    return {
      value,
      decodedBytes: decoded ? decoded.length : null,
      matches: decoded ? timingSafeEqual(decoded, digest) : false,
    };
  });

  const anyMatch = provided.some((candidate) => candidate.matches);
  const signedBytes = encoder.encode(signedPayload).length;

  let status: VerifyStatus = anyMatch ? "match" : "mismatch";
  let message = anyMatch
    ? `The ${algorithm.toUpperCase()} signature matches the signed bytes.`
    : `No candidate signature matches. Expected ${algorithm.toUpperCase()} ${expectedHex}.`;

  let timestampAgeSeconds: number | null = null;
  if (provider === "stripe" && timestamp !== null) {
    const now = options.nowSeconds ?? Math.floor(Date.now() / 1000);
    timestampAgeSeconds = now - timestamp;
    if (Math.abs(timestampAgeSeconds) > options.toleranceSeconds && options.toleranceSeconds > 0) {
      status = "expired";
      message = anyMatch
        ? `Signature bytes match, but the timestamp is ${Math.abs(timestampAgeSeconds)}s from now and the replay window is ${options.toleranceSeconds}s.`
        : `Signature does not match and the timestamp is ${Math.abs(timestampAgeSeconds)}s from now (window ${options.toleranceSeconds}s).`;
      notes.push(
        "A Stripe timestamp outside your tolerance is rejected even when v1= is correct. Compare the server clock before rotating the secret.",
      );
    }
  }

  const undecodable = provided.filter((candidate) => candidate.decodedBytes === null);
  if (undecodable.length > 0) {
    notes.push(
      `${undecodable.length} candidate${undecodable.length === 1 ? " is" : "s are"} neither valid hex nor base64; check for a copy-paste truncation.`,
    );
  }
  const wrongLength = provided.filter(
    (candidate) => candidate.decodedBytes !== null && candidate.decodedBytes !== digest.length,
  );
  if (wrongLength.length > 0) {
    notes.push(
      `${wrongLength.length} candidate${wrongLength.length === 1 ? "" : "s"} decoded to ${wrongLength[0].decodedBytes} bytes while ${algorithm.toUpperCase()} produces ${digest.length}; the value is truncated or uses a different digest.`,
    );
  }
  if (!anyMatch && input.payload !== input.payload.trim()) {
    notes.push("The pasted body has leading or trailing whitespace; those bytes are signed too.");
  }

  return {
    status,
    ok: status === "match",
    provider,
    algorithm,
    message,
    expected: {
      hex: expectedHex,
      base64: expectedBase64,
      header: toHeaderValue(
        provider,
        algorithm,
        expectedHex,
        expectedBase64,
        timestamp,
        options.outputEncoding,
      ),
    },
    provided,
    signedBytes,
    timestamp,
    timestampAgeSeconds,
    toleranceSeconds: options.toleranceSeconds,
    notes,
  };
}

function firstDifference(a: string, b: string): number | null {
  if (a === b) return null;
  const length = Math.min(a.length, b.length);
  for (let i = 0; i < length; i++) {
    if (a[i] !== b[i]) return i;
  }
  return length;
}

function countTrailingWhitespace(value: string): number {
  const match = /[\s\uFEFF]+$/.exec(value);
  return match ? match[0].length : 0;
}

export async function diagnoseRawBody(raw: string): Promise<RawBodyDiagnostics> {
  const bytes = encoder.encode(raw).length;
  const sha256 = await sha256Hex(raw);
  const hints: string[] = [];
  const diagnostics: RawBodyDiagnostics = {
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
      "This body is not valid JSON, so it is being signed byte for byte. Form-encoded and XML payloads break on the same re-encoding step as JSON.",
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
      "This body is already compact JSON, so a JSON.parse + JSON.stringify round-trip keeps the same bytes. Once a framework touches the body, key order, whitespace, and number formatting can still drift.",
    );
    return diagnostics;
  }

  hints.push(
    `A JSON.parse + JSON.stringify round-trip changes the signed bytes at character ${diagnostics.firstDifferenceIndex}. Hash the exact raw body, never a re-serialized object.`,
  );

  const trailing = countTrailingWhitespace(raw);
  if (trailing > 0) {
    hints.push(
      `The body ends with ${trailing} trailing whitespace character${trailing === 1 ? "" : "s"}; proxies and editors add these silently.`,
    );
  }
  if (/\n/.test(raw.trimEnd())) {
    hints.push(
      "It contains newlines or indentation, which a compact JSON.stringify() output will not reproduce.",
    );
  }
  if (/\\u[0-9a-f]{4}/i.test(raw)) {
    hints.push(
      "It contains \\uXXXX escapes that JSON.stringify() replaces with literal UTF-8 characters.",
    );
  }
  if (/\\\//.test(raw)) {
    hints.push("It contains escaped slashes (\\/) that JSON.stringify() would emit unescaped.");
  }
  if (/:\s*-?(?:\d+\.\d+|\d+[eE][+-]?\d)/.test(raw)) {
    hints.push(
      "It contains decimal or exponent numbers; re-serializing can normalize 1.0 to 1 or 1e3 to 1000.",
    );
  }

  return diagnostics;
}

export interface VerificationReport {
  summary: string;
  status: VerifyStatus;
  ok: boolean;
  provider: ProviderPreset;
  algorithm: HmacAlgorithm;
  signatureMatches: boolean;
  expected: { hex: string; base64: string; header: string };
  provided: { value: string; bytes: number | null; matches: boolean }[];
  timestamp: { value: number | null; ageSeconds: number | null; toleranceSeconds: number };
  signedBytes: number;
  rawBody: {
    characters: number;
    bytes: number;
    sha256: string;
    validJson: boolean;
    reserializedMatches: boolean | null;
    reserializedSha256: string | null;
    firstDifferenceIndex: number | null;
  } | null;
  notes: string[];
}

export function buildReport(result: VerifyResult, diagnostics: RawBodyDiagnostics | null): string {
  const report: VerificationReport = {
    summary: result.message,
    status: result.status,
    ok: result.ok,
    provider: result.provider,
    algorithm: result.algorithm,
    signatureMatches: result.provided.some((candidate) => candidate.matches),
    expected: result.expected,
    provided: result.provided.map((candidate) => ({
      value: candidate.value,
      bytes: candidate.decodedBytes,
      matches: candidate.matches,
    })),
    timestamp: {
      value: result.timestamp,
      ageSeconds: result.timestampAgeSeconds,
      toleranceSeconds: result.toleranceSeconds,
    },
    signedBytes: result.signedBytes,
    rawBody: diagnostics
      ? {
          characters: diagnostics.characters,
          bytes: diagnostics.bytes,
          sha256: diagnostics.sha256,
          validJson: diagnostics.validJson,
          reserializedMatches: diagnostics.reserializedMatches,
          reserializedSha256: diagnostics.reserializedSha256,
          firstDifferenceIndex: diagnostics.firstDifferenceIndex,
        }
      : null,
    notes: [...result.notes, ...(diagnostics?.hints ?? [])],
  };
  return JSON.stringify(report, null, 2);
}

export const SAMPLE_SECRET = "whsec_test_51NxDemoSecretForLocalTesting";

export const SAMPLE_PAYLOAD =
  '{"id":"evt_1Pdemo","type":"payment_intent.succeeded","data":{"object":{"id":"pi_3Pdemo","amount":4200,"currency":"usd","status":"succeeded"}}}';

export const SAMPLE_SIGNATURE =
  "sha256=d73b6ef5af9b98f6f95cccae358fdafdfa0a9919e25c7c45c9237089281c4659";
