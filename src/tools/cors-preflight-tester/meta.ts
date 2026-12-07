import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "cors-preflight-tester",
  name: "CORS Preflight Tester",
  category: "api",
  tagline:
    "Paste the CORS headers your server returns and see which preflight or response check blocks the browser — then copy the combination that fixes it.",
  description:
    "Test CORS preflight and actual-response headers in your browser. See the exact failing check, the browser error, and a fix for Express, Spring Boot, or Nginx.",
  keywords: [
    "test cors preflight headers online",
    "cors preflight simulator",
    "access-control-allow-origin tester",
    "cors error checker",
    "access-control-allow-headers",
  ],
  relatedSlugs: ["curl-to-javascript-fetch", "json-formatter"],
  chainTargets: [],
  execution: "local",
  privacyNote:
    "The origin, URLs, and header values you paste stay in this tab; the check is a local Fetch Standard rules engine and sends no request to your API.",
  howItWorks: [
    "Describe the request: origin, method, target URL, request headers, and whether the call sends credentials.",
    "Paste the Access-Control-* headers your server returns, plus the OPTIONS status code. The same header block is checked against the preflight and the actual response.",
    "Read the per-check verdict, click Apply passing headers to see the fix take effect, and copy the generated config for Express, Spring Boot, or Nginx.",
  ],
  faqs: [
    {
      question: "Does this CORS tester send an OPTIONS request to my API?",
      answer:
        "No. It replays the Fetch Standard's CORS algorithms against the headers you paste, so no network request leaves the tab. To capture the real headers, open DevTools, filter Network by the request name, click the OPTIONS row, and copy its response headers.",
    },
    {
      question: "Why does Access-Control-Allow-Origin: * fail when credentials are enabled?",
      answer:
        "When a request uses credentials mode include, the wildcard is not allowed. The server must echo the exact request origin and send Access-Control-Allow-Credentials: true. The browser still sends cookies only if the server's Access-Control-Allow-Credentials check passes.",
    },
    {
      question: "Why does Access-Control-Allow-Headers: * still block Authorization?",
      answer:
        "Authorization is a CORS non-wildcard request-header name in the Fetch Standard, so it never matches the * wildcard. List authorization explicitly in Access-Control-Allow-Headers, and note that wildcards are ignored entirely when credentials mode is include.",
    },
    {
      question: "Why is my POST request preflighted when POST is a simple method?",
      answer:
        "The method is only one half of the simple-request test. A Content-Type such as application/json, any custom header, or a header value longer than 128 bytes makes the request non-simple, so the browser sends OPTIONS first.",
    },
  ],
  datePublished: "2026-12-07",
  supportsEmbed: true,
};
