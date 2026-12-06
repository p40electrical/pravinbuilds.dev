import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "json-formatter",
  name: "JSON Formatter & Validator",
  category: "developer",
  tagline: "Format, minify, sort keys, and validate JSON locally with exact error line numbers.",
  description:
    "Free local JSON formatter and validator with deterministic key sorting, minification, and byte stats. Parsing runs in your browser.",
  keywords: ["json formatter", "json validator", "sort json keys", "offline json beautifier"],
  relatedSlugs: [],
  chainTargets: [],
  execution: "local",
  privacyNote:
    "Parsing, key sorting, formatting, and file reads run in this tab with native JSON APIs. Nothing is uploaded.",
  howItWorks: [
    "Paste raw or minified JSON into the left editor, or click Load Example.",
    "Choose indentation (2 spaces, 4 spaces, or minified) and optionally sort keys alphabetically for clean git diffs.",
    "Copy the formatted output or click Share State to generate a compressed, server-free URL link.",
  ],
  faqs: [
    {
      question: "Is my JSON payload ever uploaded to a server?",
      answer:
        "No. Parsing, key sorting, and formatting run exclusively inside your browser tab via native JSON APIs.",
    },
    {
      question: "Why sort JSON object keys alphabetically?",
      answer:
        "Sorting keys deterministically eliminates noisy property-order diffs when comparing API responses or config files in Git.",
    },
    {
      question: "Does this handle trailing commas or comments?",
      answer:
        "Standard RFC 8259 JSON forbids trailing commas and comments. When invalid syntax is detected, the tool reports the exact syntax error message.",
    },
  ],
  datePublished: "2026-12-04",
  supportsEmbed: true,
};
