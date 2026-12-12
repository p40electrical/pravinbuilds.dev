import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "ndjson-to-json",
  name: "NDJSON to JSON Array Converter",
  category: "data",
  tagline:
    "Wrap newline-delimited JSON logs into a valid JSON array with per-line error coordinates, SSE streaming support, and lossless 64-bit IDs.",
  description:
    "Convert NDJSON or JSON Lines logs into a valid JSON array in your browser, with exact line and column errors, SSE data: support, and exact large integers.",
  keywords: [
    "convert ndjson to json array online",
    "ndjson to json",
    "json lines to json array",
    "convert jsonl to json",
    "newline delimited json converter",
    "ndjson parser with line numbers",
  ],
  relatedSlugs: ["json-formatter", "nested-json-to-csv", "json-to-zod"],
  chainTargets: [
    { slug: "json-formatter", label: "JSON Formatter" },
    { slug: "nested-json-to-csv", label: "JSON to CSV" },
  ],
  execution: "local",
  privacyNote:
    "Your NDJSON logs are parsed and converted inside this browser tab or its Web Worker; nothing is uploaded, and URL sharing keeps state in the # fragment that browsers never send to a server.",
  howItWorks: [
    "Paste NDJSON, open a .ndjson or .jsonl file, or click Load Example to inspect application logs with nested fields and 19-digit IDs.",
    "Choose pretty output, SSE data: parsing, invalid-line skipping, exact unsafe integers, or recursive key sorting; every line is parsed independently with a 1-based location.",
    "Copy the JSON array, save it as .json, share the exact input and options through the URL hash, or chain the result into the JSON Formatter or CSV flattener.",
  ],
  faqs: [
    {
      question:
        "How are blank lines, CRLF endings, a UTF-8 BOM, and a missing final newline handled?",
      answer:
        "Blank and whitespace-only lines are ignored rather than parsed, a UTF-8 BOM at the start of the file or at the start of a line is stripped, CRLF and lone CR endings are accepted, and the final line does not need a trailing newline. Line numbers in errors always refer to the physical line in the pasted text, so they still match your editor.",
    },
    {
      question:
        "Why does a pretty-printed JSON object fail when NDJSON expects one value per line?",
      answer:
        "NDJSON and JSON Lines frame records by newline: every line must contain one complete JSON value. A pretty-printed object spreads a single value across several lines, so the first line is an incomplete object and parsing fails. Use the JSON Formatter for a single multi-line document, or minify each record so it occupies one line before converting.",
    },
    {
      question: "Can it keep 20-digit IDs and nanosecond timestamps exact?",
      answer:
        "JavaScript numbers are IEEE-754 doubles, so integers above 9,007,199,254,740,991 lose precision when passed through JSON.parse. Keep unsafe integers exact is on by default: integer literals outside strings that cannot round-trip are emitted as decimal strings, which preserves every digit in the resulting JSON. Turn it off if downstream consumers require numbers, and expect rounding for values beyond the safe range.",
    },
    {
      question: "Are my log files uploaded, and what happens with very large exports?",
      answer:
        "No. Parsing and serialization run in your browser tab, and inputs larger than 100 KB are handed to a local Web Worker so the interface stays responsive. URL sharing stores compressed state in the #s= fragment, which browsers do not send over HTTP, and nothing is written to a server or storage bucket.",
    },
  ],
  datePublished: "2026-12-12",
  supportsEmbed: true,
};
