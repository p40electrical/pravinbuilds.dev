import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "yaml-frontmatter-to-json",
  name: "YAML Frontmatter to JSON Converter",
  category: "developer",
  tagline:
    "Convert one or many Markdown YAML frontmatter blocks into clean JSON with exact line and column errors.",
  description:
    "Convert Astro, Hugo, and Next.js Markdown YAML frontmatter into clean JSON. Batch many posts at once and get exact line and column errors for broken YAML.",
  keywords: [
    "extract markdown yaml frontmatter to json",
    "frontmatter to json converter",
    "yaml frontmatter parser",
    "astro frontmatter json",
    "hugo frontmatter json",
    "markdown metadata to json",
  ],
  relatedSlugs: ["json-formatter", "json-to-zod", "json-schema-to-ts"],
  chainTargets: [{ slug: "json-formatter", label: "JSON Formatter" }],
  execution: "local",
  privacyNote:
    "Frontmatter parsing runs in this tab with a built-in YAML reader. Pasted Markdown and uploaded files are never uploaded.",
  howItWorks: [
    "Paste Markdown files that start with a --- frontmatter block, drop .md or .mdx files, or click Load Example to inspect a two-post batch.",
    "Keep Auto-convert on to parse while you type, or press Ctrl+Enter. Multiple files become one JSON array in the order pasted.",
    "Copy or download the JSON, or send it straight to the JSON Formatter for key sorting and minification.",
  ],
  faqs: [
    {
      question:
        "Why does the converter keep dates like 2026-12-12 as strings instead of Date values?",
      answer:
        "JSON has no date type, and YAML 1.1 silently turns an unquoted 2026-12-12 into a UTC timestamp, which shifts the day for anyone west of Greenwich. Keeping the original string preserves the exact frontmatter text that your static site build reads.",
    },
    {
      question: "How do I convert several Markdown files to one JSON array at once?",
      answer:
        "Paste the files one after another. Each file must start with a --- line whose next line is a key such as title:, and the block must close with another --- line. The converter returns one JSON object per file, wrapped in a single array in paste order.",
    },
    {
      question: "Why does my YAML fail with a tab, a colon, or a hash character?",
      answer:
        "YAML forbids tabs for indentation, so use spaces. A colon inside an unquoted value starts a nested mapping, and a # after a space starts a comment. Wrap the whole value in quotes when either character belongs to the text, and the tool reports the exact line and column when it still fails.",
    },
    {
      question: "Does this support TOML frontmatter that uses +++ delimiters?",
      answer:
        "No. Many Hugo sites use TOML instead of YAML, and this converter reads YAML only. It detects +++ blocks and tells you so instead of returning misleading JSON; convert TOML with a TOML parser or switch the site to YAML frontmatter.",
    },
  ],
  datePublished: "2026-12-12",
  supportsEmbed: true,
};
