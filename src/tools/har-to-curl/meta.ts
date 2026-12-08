import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "har-to-curl",
  name: "HAR to cURL Converter",
  category: "api",
  tagline:
    "Extract runnable curl commands from browser HAR files — filter requests, redact auth tokens, and replay bugs locally.",
  description:
    "Extract runnable cURL commands from Chrome and Firefox HAR captures locally. Filter by status, redact auth tokens and cookies, and replay bugs.",
  keywords: [
    "extract curl commands from chrome har file",
    "har to curl",
    "har file to curl converter",
    "sanitize har file",
    "remove cookies from har",
    "reproduce browser bug curl",
  ],
  relatedSlugs: ["curl-to-javascript-fetch", "json-formatter"],
  chainTargets: [{ slug: "curl-to-javascript-fetch", label: "cURL to fetch" }],
  execution: "local",
  privacyNote:
    "Your HAR file, session cookies, authorization headers, and request payloads stay in this browser tab. Nothing is uploaded.",
  howItWorks: [
    "Export a HAR capture from Chrome, Edge, or Firefox DevTools Network tab (or click Load Example) and paste or drop the .har file.",
    "Filter captured entries by URL, HTTP method, API traffic, or 4xx/5xx error status, and optionally enable Redact secrets before sharing.",
    "Copy the generated Bash, single-line, or PowerShell curl.exe command, download it as a script, or send it directly to cURL to fetch.",
  ],
  faqs: [
    {
      question: "How do I export a HAR file from Chrome DevTools to convert to cURL?",
      answer:
        "Open Chrome DevTools, switch to the Network tab, check Preserve log, reproduce the bug, and click the Export HAR icon (downward arrow) or right-click any row and choose Save all as HAR with content. Drop the saved .har file here to extract individual or batched curl commands.",
    },
    {
      question: "Does this tool upload my HAR file, cookies, or bearer tokens?",
      answer:
        "No. Parsing, request filtering, secret redaction, and cURL formatting run exclusively inside your browser tab (with a Web Worker for large files). No network request is made with your capture.",
    },
    {
      question: "How does Redact secrets sanitize a HAR capture for bug reports?",
      answer:
        "When Redact secrets is enabled, the generator masks Authorization, Cookie, X-Api-Key, and CSRF headers, replaces sensitive query parameters such as token or api_key, and scrubs password or secret keys inside JSON request bodies with <REDACTED>.",
    },
    {
      question: "Why does the converter strip :authority, :method, and sec-fetch-* headers?",
      answer:
        "Browsers record HTTP/2 pseudo-headers (:method, :path, :authority) and Chromium sec-fetch-* metadata in HAR files. Passing pseudo-headers to curl causes request errors, and browser telemetry headers add noise without affecting API replay.",
    },
  ],
  datePublished: "2026-12-07",
  supportsEmbed: true,
};
