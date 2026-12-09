import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "cache-control-parser",
  name: "Cache-Control Directive Parser and Explainer",
  category: "api",
  tagline:
    "Turn a Cache-Control string into a directive table, a browser TTL, a CDN TTL, and the conflicts that cause cache misses.",
  description:
    "Parse Cache-Control headers into directives, compare browser and CDN lifetimes, and catch no-cache, s-maxage, and immutable conflicts before a cache miss does.",
  keywords: [
    "explain http cache control header directives",
    "cache control header parser",
    "max-age s-maxage difference",
    "stale-while-revalidate meaning",
    "cache control validator",
    "cloudflare cache control checker",
  ],
  relatedSlugs: ["cors-preflight-tester", "curl-to-javascript-fetch", "har-to-curl"],
  chainTargets: [{ slug: "json-formatter", label: "JSON Formatter" }],
  execution: "local",
  privacyNote:
    "The header text, Age value, and optional CDN header are parsed inside this tab; nothing is uploaded or kept after you close the page.",
  howItWorks: [
    "Paste the Cache-Control value from DevTools, curl -I, or your framework config. Optionally add the Age header a CDN returned and a CDN-Cache-Control or Surrogate-Control value.",
    "The parser splits the header into directives, flags duplicates, missing values, non-numeric seconds, and unknown extensions, then applies RFC 9111 precedence: no-store beats every lifetime, s-maxage beats max-age for shared caches, and a CDN header beats both.",
    "Read the freshness panel for the browser and shared-cache lifetimes with Age already subtracted, then copy the normalized header or the JSON report for a review or a bug ticket.",
  ],
  faqs: [
    {
      question: "What is the difference between max-age and s-maxage?",
      answer:
        "max-age sets the freshness lifetime for every cache, including the browser. s-maxage overrides it for shared caches only: CDNs, reverse proxies, and service workers are not shared caches, so the browser keeps using max-age. A response with max-age=0, s-maxage=3600 stays fresh for an hour at the edge but revalidates on every browser request.",
    },
    {
      question:
        "Why does a CDN still return a cache MISS when Cache-Control says public, max-age=3600?",
      answer:
        "The Cache-Control header is only one input. A CDN also needs a cacheable status code, a cacheable method, and its own rules for cookies, Authorization, and query strings. If CDN-Cache-Control or Surrogate-Control is present, that header governs the edge instead of Cache-Control. Compare the Age header on a repeat request: a value that resets to 0 means the edge did not store the response.",
    },
    {
      question: "Does no-cache mean the response is not stored?",
      answer:
        "No. no-cache means store it but revalidate before every reuse, which is why it produces 304 responses instead of full downloads. no-store is the directive that forbids storage. A page that must never be written to disk needs no-store, not no-cache.",
    },
    {
      question: "Why does immutable not stop my browser from reloading an asset?",
      answer:
        "immutable only applies while the response is fresh, so it needs a positive max-age. With max-age=0 the copy is stale on arrival and a reload revalidates as usual. Browsers also treat a manual reload differently from a normal navigation, so immutable is a promise about the cache, not a command to skip the network.",
    },
    {
      question: "What happens when stale-while-revalidate and must-revalidate are both present?",
      answer:
        "They run in sequence. Inside the stale-while-revalidate window the cache serves the stale copy and refreshes in the background. After that window ends, must-revalidate forbids serving a stale copy, so the next request waits for the origin. Both can appear together when you want a fast path first and a hard guarantee later.",
    },
  ],
  datePublished: "2026-12-09",
  supportsEmbed: true,
};
