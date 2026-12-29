import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "openapi-to-llm-tools",
  name: "OpenAPI to LLM Tool Calling JSON Converter",
  category: "ai",
  tagline:
    "Turn an OpenAPI 3 spec into OpenAI, Anthropic, or Gemini tool definitions — with $ref inlining, method and tag filters, and token-cutting options.",
  description:
    "Convert OpenAPI 3 YAML or JSON into OpenAI, Anthropic, or Gemini tool-calling JSON. Inline $refs, filter endpoints, cut token bloat, and run strict mode.",
  keywords: [
    "convert openapi yaml to openai tool calling json",
    "openapi to llm tools",
    "openapi to anthropic tool schema",
    "openapi to gemini function declarations",
    "openapi to function calling json",
    "llm tool schema generator",
  ],
  relatedSlugs: ["json-to-openapi", "prompt-bloat-checker", "json-formatter", "json-schema-to-ts"],
  chainTargets: [{ slug: "json-formatter", label: "JSON Formatter" }],
  execution: "local",
  privacyNote:
    "Your OpenAPI spec is parsed and converted inside this tab; nothing is uploaded, and share links keep state in the URL hash that the browser never sends to a server.",
  howItWorks: [
    "Paste an OpenAPI 3.0 or 3.1 document in YAML or JSON, or upload the file. Load Example fills a small orders API with $refs, nullable fields, a path-level parameter, and an internal endpoint marked x-llm-tool: false.",
    "Pick the provider wrapper (OpenAI Chat Completions, OpenAI Responses, Anthropic, or Gemini), choose methods, and optionally filter by tag. Local $refs are inlined, path, query, header, and cookie parameters plus the JSON request body are flattened into one input object, and 3.0 nullable fields become type arrays.",
    "Read the tool list, the skipped-operation notices, and the token estimate. Copy the JSON, save it, share the exact state through the URL hash, or send the output to the JSON Formatter.",
  ],
  faqs: [
    {
      question:
        "How are path parameters, query parameters, and the request body mapped into one tool schema?",
      answer:
        "Every path, query, header, and cookie parameter becomes a top-level property named after the parameter, with a [path], [query], [header], or [cookie] prefix on its description. Path parameters are always required. A JSON object request body is flattened so its properties sit beside the parameters, and a name collision adds a body_ prefix. A body that is an array or scalar is nested under a body property instead.",
    },
    {
      question: "What does strict mode change in the OpenAI output?",
      answer:
        "OpenAI strict function calling requires every object to set additionalProperties to false and list every property in required. Strict mode does that, wraps each originally optional property in a nullable type so it can still be omitted, and removes keywords strict mode rejects such as format, pattern, minimum, maximum, default, and maxLength. A notice lists every keyword that was removed.",
    },
    {
      question: "Why does the Gemini output use parametersJsonSchema instead of parameters?",
      answer:
        "Gemini function declarations accept two mutually exclusive fields. parameters takes a select OpenAPI 3.0 subset with uppercase type names such as OBJECT and STRING, while parametersJsonSchema takes standard JSON Schema. The converter emits parametersJsonSchema so type arrays, anyOf unions, additionalProperties, and every inlined $ref survive without lossy rewriting.",
    },
    {
      question: "Which OpenAPI features are skipped or simplified?",
      answer:
        "Only local $ref pointers under this document are resolved; external file refs and recursive cycles are cut and reported. Callbacks, webhooks, discriminators, XML metadata, examples, and readOnly/writeOnly flags are dropped. Multipart and form-urlencoded request bodies are skipped with a notice. Swagger 2.0 documents and YAML anchors, aliases, or merge keys are rejected with a clear error line.",
    },
    {
      question: "How do I keep an endpoint out of the tool list?",
      answer:
        "Uncheck its method, filter by tag, or mark the operation with x-llm-tool: false in the spec. You can also override the generated tool name and description with x-llm-tool: { name: search_orders, description: ... }. Deprecated operations are skipped automatically and listed in the notices.",
    },
    {
      question: "How do I cut tool schema tokens when an API has 20 or more endpoints?",
      answer:
        "Expose only the endpoints an agent needs by filtering methods and tags, then turn on Compact descriptions to cap each description at 100 characters and drop default values. Keep summaries short in the spec itself, because the converter always starts each tool description with the HTTP method and path and appends the summary and description after it.",
    },
  ],
  datePublished: "2026-12-29",
  supportsEmbed: true,
};
