import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "json-token-minifier",
  name: "JSON Token Minifier",
  category: "ai",
  tagline:
    "Minify and prune JSON payloads to cut LLM tokens, with before/after size, token, and cost savings.",
  description:
    "Minify and prune JSON payloads to cut LLM tokens. Compare pretty vs compact size, estimate token and cost savings, and copy the result.",
  keywords: [
    "minify json llm tokens",
    "minify json for llm prompts",
    "json token counter",
    "reduce json prompt tokens",
    "prune empty json fields",
    "json minifier token savings",
    "compress tool call output tokens",
  ],
  relatedSlugs: [
    "prompt-bloat-checker",
    "json-formatter",
    "json-api-diff-ignore-keys",
    "ndjson-to-json",
  ],
  chainTargets: [{ slug: "json-formatter", label: "JSON Formatter" }],
  execution: "local",
  privacyNote:
    "The JSON payload is parsed, minified, and measured inside this browser tab with native JSON APIs; nothing is uploaded, and share links keep state in the URL hash that the browser never sends to a server.",
  howItWorks: [
    "Paste a pretty-printed or verbose JSON payload, such as a tool call result, API response, or log record, or click Load Example.",
    "The tool validates the JSON, strips all insignificant whitespace, and optionally sorts keys for stable prompt caching or prunes null, empty string, empty array, and empty object values.",
    "Compare bytes, lines, estimated tokens, and monthly cost savings, then copy the minified JSON or send it to the JSON Formatter to inspect it again.",
  ],
  faqs: [
    {
      question: "How many tokens does minifying JSON actually save?",
      answer:
        "It depends on how the payload was formatted. A 2-space pretty-printed object typically loses 15 to 35 percent of its characters when whitespace is stripped, and each removed newline and indent run can be a token of its own. The tool shows exact byte savings and estimates tokens at about four characters per token. Confirm the real count with your model tokenizer before quoting a number.",
    },
    {
      question: "Does minifying JSON change the data?",
      answer:
        "No. Whitespace between tokens is insignificant in RFC 8259 JSON, so stripping it produces the same values. Two inputs can still be lossy in other ways: duplicate keys keep only the last value (standard JSON.parse behavior), and integers larger than 2^53 lose precision when parsed as JavaScript numbers. Keep IDs above 9,007,199,254,740,991 as strings.",
    },
    {
      question: "Should I sort JSON keys before sending a payload to an LLM?",
      answer:
        "Sorting keys does not save many tokens on its own, but it makes output deterministic. Identical payloads produce identical prefixes, which helps prompt caching on providers that cache shared prefixes, and it makes diffs between two tool responses readable. The option is off by default because some consumers care about field order.",
    },
    {
      question: "Is pruning null and empty values safe for tool outputs?",
      answer:
        "Only when the consumer treats a missing field the same as an empty one. Model prompts usually can, and pruning removes real token weight from repeated nulls, empty strings, empty arrays, and empty objects. Do not prune payloads that feed a strict schema or code that checks for explicit null, and keep false and 0 because they are meaningful values.",
    },
    {
      question: "Is my JSON payload uploaded to a server?",
      answer:
        "No. Parsing, minifying, pruning, and measurement run inside this browser tab with native JSON APIs. Nothing is uploaded or stored, and a share link keeps the payload compressed in the URL hash, which the browser does not send to a server.",
    },
  ],
  datePublished: "2026-12-31",
  supportsEmbed: true,
};
