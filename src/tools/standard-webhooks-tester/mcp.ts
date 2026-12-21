import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import {
  checkCombinedInputBytes,
  fail,
  ok,
  readArguments,
  readInteger,
  readString,
} from "../../lib/mcp-contract.ts";
import {
  buildCurlCommand,
  DEFAULT_TOLERANCE_SECONDS,
  DEFAULT_WEBHOOK_URL,
  formatReport,
  MAX_BODY_CHARS,
  MAX_ID_CHARS,
  MAX_SIGNATURE_HEADER_CHARS,
  MAX_TIMESTAMP_CHARS,
  MAX_TOLERANCE_SECONDS,
  MAX_URL_CHARS,
  MIN_TOLERANCE_SECONDS,
  parseKeyList,
  signStandardWebhook,
  verifyStandardWebhook,
} from "./logic.ts";

const MAX_INPUT_BYTES = 65_536;

export const toolDefinition: McpToolDefinition<string> = {
  name: "standard_webhooks_tester",
  slug: "standard-webhooks-tester",
  description:
    "Verify a Standard Webhooks v1 HMAC-SHA256 webhook delivery from its webhook-id, webhook-timestamp, webhook-signature headers, raw body, and one or more whsec_ secrets. Supports multi-signature key rotation, raw-body JSON drift checks, a configurable replay window (default 300 seconds), an optional simulated clock, and a cURL replay command.",
  exposure: "stdio-only",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      id: {
        type: "string",
        maxLength: MAX_ID_CHARS,
        description: "Value of the webhook-id header.",
      },
      timestamp: {
        type: "string",
        maxLength: MAX_TIMESTAMP_CHARS,
        description: "Value of the webhook-timestamp header (integer Unix seconds as a string).",
      },
      signatureHeader: {
        type: "string",
        maxLength: MAX_SIGNATURE_HEADER_CHARS,
        description:
          "Value of the webhook-signature header: space-delimited v1,<base64> signatures.",
      },
      body: {
        type: "string",
        maxLength: MAX_BODY_CHARS,
        description: "Raw request body, exactly as received. Do not re-serialize JSON.",
      },
      secrets: {
        type: "string",
        description:
          "One or more whsec_ signing secrets separated by newlines. The first key is the current key; later keys are older keys kept during rotation. Up to 10 keys.",
      },
      toleranceSeconds: {
        type: "integer",
        minimum: MIN_TOLERANCE_SECONDS,
        maximum: MAX_TOLERANCE_SECONDS,
        default: DEFAULT_TOLERANCE_SECONDS,
        description: "Replay window in seconds applied in both directions. Defaults to 300.",
      },
      nowSeconds: {
        type: "integer",
        minimum: 0,
        maximum: 99_999_999_999,
        description:
          "Optional Unix timestamp in seconds to use as the current time for replay-window tests. Omit to use the real clock.",
      },
      url: {
        type: "string",
        maxLength: MAX_URL_CHARS,
        default: DEFAULT_WEBHOOK_URL,
        description: "Endpoint URL used only to build the cURL replay command.",
      },
    },
    required: ["id", "timestamp", "signatureHeader", "body", "secrets"],
    additionalProperties: false,
  },
  annotations: {
    title: "Standard Webhooks Tester",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  async execute(input) {
    const args = readArguments(input);
    if (!args.ok) return args;

    const id = readString(args.args, "id", { required: true, maxLength: MAX_ID_CHARS });
    if (!id.ok) return id;
    const timestamp = readString(args.args, "timestamp", {
      required: true,
      maxLength: MAX_TIMESTAMP_CHARS,
    });
    if (!timestamp.ok) return timestamp;
    const signatureHeader = readString(args.args, "signatureHeader", {
      required: true,
      maxLength: MAX_SIGNATURE_HEADER_CHARS,
    });
    if (!signatureHeader.ok) return signatureHeader;
    const body = readString(args.args, "body", { required: true, maxLength: MAX_BODY_CHARS });
    if (!body.ok) return body;
    const keysText = readString(args.args, "secrets", { required: true });
    if (!keysText.ok) return keysText;

    const toleranceSeconds = readInteger(args.args, "toleranceSeconds", {
      defaultValue: DEFAULT_TOLERANCE_SECONDS,
      min: MIN_TOLERANCE_SECONDS,
      max: MAX_TOLERANCE_SECONDS,
    });
    if (!toleranceSeconds.ok) return toleranceSeconds;

    const nowProvided = args.args.nowSeconds !== undefined && args.args.nowSeconds !== null;
    const nowRaw = readInteger(args.args, "nowSeconds", {
      defaultValue: 0,
      min: 0,
      max: 99_999_999_999,
    });
    if (!nowRaw.ok) return nowRaw;

    const url = readString(args.args, "url", { maxLength: MAX_URL_CHARS });
    if (!url.ok) return url;

    const tooLarge = checkCombinedInputBytes(
      [
        { field: "id", value: id.value },
        { field: "signatureHeader", value: signatureHeader.value },
        { field: "body", value: body.value },
        { field: "secrets", value: keysText.value },
      ],
      MAX_INPUT_BYTES,
    );
    if (tooLarge) return tooLarge;

    const response = await verifyStandardWebhook({
      id: id.value,
      timestamp: timestamp.value,
      signatureHeader: signatureHeader.value,
      body: body.value,
      keys: parseKeyList(keysText.value),
      toleranceSeconds: toleranceSeconds.value,
      ...(nowProvided ? { nowSeconds: nowRaw.value } : {}),
    });
    if (!response.ok) {
      return fail(response.error, { field: response.field });
    }

    const data = response.data;
    const firstUsableKey = data.keyChecks.find((keyCheck) => keyCheck.validFormat);
    const firstSignature =
      data.signatures.find((entry) => entry.matchedKeyIndexes.length > 0) ??
      data.signatures.find((entry) => entry.supported && entry.formatValid);

    let signed: { signature: string; headerValue: string } | null = null;
    const firstSignatureHeader = firstSignature?.raw ?? firstUsableKey?.expectedSignature ?? "";
    const rawKey = parseKeyList(keysText.value).find(
      (key) => key.trim().length > 0 && key.startsWith("whsec_"),
    );
    if (rawKey && firstUsableKey && /^\d+$/.test(timestamp.value.trim())) {
      const signedResult = await signStandardWebhook({
        id: id.value,
        timestamp: timestamp.value,
        body: body.value,
        key: rawKey,
      });
      if (signedResult.ok) {
        signed = {
          signature: signedResult.data.signature,
          headerValue: signedResult.data.headerValue,
        };
      }
    }

    const curl = buildCurlCommand({
      url: url.value || DEFAULT_WEBHOOK_URL,
      id: data.webhookId,
      timestamp: data.timestampHeader,
      signatureHeader:
        data.signatures.length > 0
          ? data.signatures.map((entry) => entry.raw).join(" ")
          : firstSignatureHeader,
      body: body.value,
    });

    const reportText = formatReport(data, curl.ok ? { curl: curl.command } : {});
    const payload = {
      verdict: data.status,
      ok: data.ok,
      message: data.message,
      webhookId: data.webhookId,
      timestamp: data.timestamp,
      replay: data.replay,
      matched: data.matched,
      rotationMatched: data.rotationMatched,
      signatures: data.signatures,
      keyChecks: data.keyChecks,
      body: data.body,
      notes: data.notes,
      signed,
      curl: curl.ok ? curl.command : null,
      curlError: curl.ok ? null : curl.error,
      reportText,
    };

    const matchedKeyIndexes = data.signatures.flatMap((entry) => entry.matchedKeyIndexes);
    return ok(JSON.stringify(payload, null, 2), {
      verdict: data.status,
      matched: data.matched,
      matchedKeys: [...new Set(matchedKeyIndexes)].map((index) => `#${index + 1}`),
      rotationMatched: data.rotationMatched,
      timestampAgeSeconds: data.replay.ageSeconds,
      withinTolerance: data.replay.withinTolerance,
    });
  },
};
