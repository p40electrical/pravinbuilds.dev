import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "curl-to-javascript-fetch",
  name: "cURL to JavaScript fetch Converter",
  category: "api",
  tagline:
    "Turn curl commands into readable fetch() code — auth headers, JSON bodies, multipart forms, and multi-command batches parsed locally.",
  description:
    "Convert curl commands into clean JavaScript fetch code with auth headers, JSON bodies, and multipart forms. Parses locally — nothing is uploaded.",
  keywords: [
    "curl to fetch",
    "curl to javascript fetch",
    "convert curl command to fetch online",
    "curl headers to fetch",
    "curl to fetch converter",
  ],
  relatedSlugs: ["json-formatter"],
  chainTargets: [{ slug: "json-formatter", label: "JSON Formatter" }],
  execution: "local",
  privacyNote:
    "The command, headers, tokens, and body stay in this tab. Conversion makes no network requests.",
  howItWorks: [
    "Paste a curl command — including multi-line commands joined with backslash continuations — or click Load Example.",
    "The parser maps -X, -H, -d/--data-raw/--json, -F, -u, -b, and -G onto fetch options and reports malformed input with an exact line and column.",
    "Copy the generated fetch() code, share it through a compressed URL hash, or send the JSON payload into the JSON Formatter.",
  ],
  faqs: [
    {
      question: "How do I convert a curl command with an Authorization header to JS fetch?",
      answer:
        'Each -H flag becomes a key in the fetch headers object, so -H "Authorization: Bearer abc" becomes headers: { "Authorization": "Bearer abc" }. The converter keeps the value verbatim and never normalizes or logs it.',
    },
    {
      question: "Why is my converted -d payload sent as text instead of JSON?",
      answer:
        'curl sends -d bodies as application/x-www-form-urlencoded unless you add -H "Content-Type: application/json" or the newer --json flag. fetch has the same behavior, so a missing content-type is usually the cause of a 415 response.',
    },
    {
      question: "Does this tool upload my token or request body anywhere?",
      answer:
        "No. Parsing and code generation run entirely in your browser tab with no network requests, so live bearer tokens, cookies, and customer payloads stay on your device.",
    },
    {
      question: "How are -u and -b handled?",
      answer:
        "-u user:pass is converted into an Authorization: Basic header using a local base64 encoder, and -b converts the cookie string into a Cookie header. Cookie jar files (-b @cookies.txt) are not read in the browser.",
    },
    {
      question: "Which curl flags are not translated?",
      answer:
        "Proxy flags, client certificates, --resolve, output redirection (-o, -w), and file uploads via -T are reported in the notes list and left out of the generated code. -F still converts into a FormData example.",
    },
  ],
  datePublished: "2026-12-06",
  supportsEmbed: true,
};
