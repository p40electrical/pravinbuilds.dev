import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "json-to-zod",
  name: "JSON to TypeScript Zod Schema Generator",
  category: "developer",
  tagline:
    "Convert JSON objects or multi-sample API responses into strict Zod v3 or v4 schemas with format inference, hoisted sub-schemas, and exact syntax errors.",
  description:
    "Convert JSON payloads to strict TypeScript Zod v3/v4 schemas with multi-sample optionality, format checks, and exact syntax errors in your browser.",
  keywords: [
    "convert json object to zod validation schema",
    "json to zod",
    "json to zod schema generator",
    "typescript zod schema from json",
    "zod v4 schema generator",
    "infer zod schema from api response",
  ],
  relatedSlugs: ["json-formatter", "json-to-openapi", "graphql-query-inspector"],
  chainTargets: [],
  execution: "local",
  privacyNote:
    "JSON payloads and uploaded .json files are parsed and converted inside this tab with native JavaScript; nothing is uploaded or stored.",
  howItWorks: [
    "Paste one JSON object or multiple API response samples (one after another or NDJSON), or click Load Example to inspect a 3-sample merge.",
    "Choose Zod v3 or Zod v4 syntax, strictness (.strict, strip, or passthrough), format inference, and whether nested objects should hoist into named sub-schemas.",
    "Copy the generated TypeScript schema and inferred type, download a .ts file, or share the exact workspace configuration through a compressed URL hash.",
  ],
  faqs: [
    {
      question: "How does multi-sample merging decide between optional, nullable, and nullish?",
      answer:
        "If a property appears in every sample and is never null, it stays required. If it is present in every sample but null in at least one, it becomes .nullable(). If at least one sample omits the key completely, it becomes .optional() — or .nullish() when another sample also sent null.",
    },
    {
      question: "What changes when I switch between Zod v3 and Zod v4 output?",
      answer:
        "Zod v3 chains format validators on z.string() (such as z.string().uuid() and z.string().datetime()) and uses .strict() / .passthrough() on objects. Zod v4 promotes top-level validators like z.uuid(), z.email(), z.url(), z.iso.datetime(), and z.int(), alongside z.strictObject() and z.looseObject().",
    },
    {
      question: "When should I use .strict() instead of the default strip mode?",
      answer:
        "Use .strict() on request DTOs, webhook bodies, or contract tests where unexpected backend keys indicate a typo or breaking API change. Keep the default strip mode when consuming third-party APIs that routinely add non-breaking fields.",
    },
    {
      question: "Does this converter send my JSON payload or API keys to any server?",
      answer:
        "No. Parsing, type inference, and Web Worker execution for large files run entirely in your browser tab. URL sharing writes compressed state into the #s= URL fragment, which browsers never send to a server.",
    },
  ],
  datePublished: "2026-12-09",
  supportsEmbed: true,
};
