import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "standard-webhooks-tester",
  name: "Standard Webhooks Tester",
  category: "api",
  tagline:
    "Verify Standard Webhooks v1 HMAC-SHA256 signatures with whsec_ secrets, key rotation, raw-body JSON checks, and the 300-second replay window.",
  description:
    "Verify Standard Webhooks HMAC-SHA256 signatures with whsec_ secrets, multi-signature rotation, raw-body JSON checks, a 300s replay window test, and cURL output.",
  keywords: [
    "standard webhooks signature verifier hmac sha256 whsec tester",
    "standard webhooks tester",
    "verify whsec_ webhook secret",
    "openai webhook signature verification",
    "anthropic webhook signature verification",
    "gemini webhook signing secret verify",
    "webhook key rotation multiple signatures",
    "webhook replay window 300 seconds",
    "standard webhooks curl generator",
  ],
  relatedSlugs: ["webhook-hmac-verifier", "curl-to-javascript-fetch", "json-formatter"],
  execution: "local",
  privacyNote:
    "The raw body, webhook headers, and whsec_ signing secrets are processed with Web Crypto in this tab; no payload, secret, or signature leaves your browser, and share links never include secrets.",
  howItWorks: [
    "Paste the raw request body and the webhook-id, webhook-timestamp, and webhook-signature headers exactly as your endpoint received them.",
    "Add one or more whsec_ signing secrets, one per line, to test key rotation. The tool decodes each secret, recomputes HMAC-SHA256 over id.timestamp.body, and compares every v1 signature in constant time.",
    "Read the verdict: signature match, which trusted key matched, the timestamp age against the replay window, raw-body JSON drift, and the cURL replay command with a fresh signature.",
  ],
  faqs: [
    {
      question: "How do I verify a Standard Webhooks signature with a whsec_ secret?",
      answer:
        "Strip the whsec_ prefix, Base64-decode the rest to get the raw HMAC key, then compute HMAC-SHA256 over the exact string webhook-id + '.' + webhook-timestamp + '.' + raw request body. Base64-encode the digest and compare it in constant time with each v1,<signature> entry in webhook-signature, separated by spaces. Accept only when a signature matches and the timestamp is inside your replay window.",
    },
    {
      question:
        "Why does my Standard Webhooks signature fail after JSON is parsed and re-serialized?",
      answer:
        "The HMAC covers the raw request bytes. JSON.parse plus JSON.stringify removes whitespace, may reorder keys, and normalizes numbers such as 1.0, so the signed string changes and the digest no longer matches. Read the raw body as text or a Buffer before parsing, and check the raw-body panel for the first byte where a round-trip diverges.",
    },
    {
      question: "How does multi-signature key rotation work in webhook-signature?",
      answer:
        "During rotation the producer signs each delivery with both the current and the previous secret and sends both v1 signatures separated by a space. The consumer tries each signature against each trusted secret and accepts the webhook when any pair matches, so both sides can swap secrets at different times without dropped deliveries. This tester shows which key matched each signature; v2a asymmetric signatures are listed but not verified here.",
    },
    {
      question: "What is the 300-second replay window and why is webhook-timestamp rejected?",
      answer:
        "Standard Webhooks recommends rejecting a delivery when webhook-timestamp is more than 300 seconds away from your server clock in either direction, and because the timestamp is part of the signed string an attacker cannot move it without breaking the HMAC. This tester checks the boundary exactly and can simulate a clock value so you can test stale and future timestamps. Use webhook-id as an idempotency key inside the window.",
    },
  ],
  datePublished: "2026-12-18",
  supportsEmbed: true,
};
