import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "webhook-hmac-verifier",
  name: "Webhook HMAC SHA256 Signature Verifier",
  category: "api",
  tagline:
    "Recompute and compare GitHub, Stripe, or custom webhook signatures byte for byte — and see whether JSON re-serialization changed the signed body.",
  description:
    "Verify GitHub, Stripe, and custom webhook HMAC SHA256 signatures in your browser. Compare timing-safe, inspect raw-body drift, and check timestamp tolerance.",
  keywords: [
    "verify hmac sha256 webhook signature online",
    "github webhook signature verification",
    "stripe webhook signature check",
    "webhook signature mismatch debug",
    "hmac signature calculator",
    "timing safe hmac compare",
  ],
  relatedSlugs: ["json-formatter", "json-to-openapi", "cors-preflight-tester"],
  chainTargets: [{ slug: "json-formatter", label: "JSON Formatter" }],
  execution: "local",
  privacyNote:
    "The request body, signing secret, and signature header are processed with Web Crypto inside this tab; no payload, secret, or hash is uploaded.",
  howItWorks: [
    "Paste the raw request body exactly as your endpoint received it, the signing secret, and the signature header (X-Hub-Signature-256, Stripe-Signature, or your own).",
    "Pick a provider preset: GitHub signs the raw body, Stripe signs the string timestamp.body, and Generic signs whatever bytes you paste. The expected hex and base64 signatures appear as you type.",
    "Read the JSON report for a constant-time match verdict, the expected header value, timestamp age, and whether JSON.parse plus JSON.stringify would have changed the signed bytes.",
  ],
  faqs: [
    {
      question:
        "Why does webhook signature verification fail in Express even though the HMAC is correct?",
      answer:
        "express.json() parses the body into an object before your handler runs, so signing JSON.stringify(req.body) signs different bytes than the provider sent. Capture the raw buffer with express.raw({ type: 'application/json' }) or app.use(express.json({ verify })), then verify that exact buffer. The Raw body panel here shows the SHA-256 of your input and whether a round-trip changes it.",
    },
    {
      question: "Does GitHub send the webhook signature as hex or base64?",
      answer:
        "GitHub sends X-Hub-Signature-256 as hex with a sha256= prefix, for example sha256=6f…, computed over the raw request body. The legacy X-Hub-Signature header uses sha1= hex. Paste the whole header value; the verifier strips the prefix and accepts either encoding automatically.",
    },
    {
      question: "Why is my Stripe signature valid but rejected as outside the tolerance?",
      answer:
        "Stripe includes t= in the signed payload and expects your server to reject timestamps older than your tolerance, defaulting to 300 seconds. A correct v1= signature with a stale t= is a replay-window failure, not a secret mismatch, so check the server clock and the tolerance before rotating keys.",
    },
    {
      question: "Why does adding a trailing newline break the signature?",
      answer:
        "HMAC covers every byte, so one added newline, space, or BOM produces a completely different digest. Editors, curl -d @file, and proxies often add a trailing newline; sign and compare the exact bytes that arrived, and compare the byte count in the raw body panel with what the provider sent.",
    },
    {
      question: "Is it safe to paste a live signing secret here?",
      answer:
        "The secret is used by Web Crypto in this tab and never sent to a server, but a production secret still should not be pasted into any web page. Test with a throwaway or local signing secret, and rotate the secret if it has ever appeared in a ticket, log, or shared link.",
    },
  ],
  datePublished: "2026-12-08",
  supportsEmbed: true,
};
