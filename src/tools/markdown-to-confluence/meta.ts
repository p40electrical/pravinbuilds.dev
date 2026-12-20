import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "markdown-to-confluence",
  name: "Markdown Table to Confluence Wiki Converter",
  category: "data",
  tagline:
    "Turn Markdown tables and documents into Confluence and Jira wiki markup with escaped pipes, header rows, and line warnings.",
  description:
    "Convert Markdown tables to Confluence or Jira wiki markup: || header rows, escaped pipes and braces, links, code, and line warnings. Runs in your browser.",
  keywords: [
    "markdown to confluence wiki markup",
    "convert markdown table to confluence",
    "markdown table to jira wiki markup",
    "paste markdown table into jira",
    "confluence table syntax converter",
    "jira wiki markup table generator",
    "markdown to jira converter",
    "confluence wiki markup escape pipe",
  ],
  relatedSlugs: ["yaml-frontmatter-to-json", "json-formatter", "csv-to-sql-insert"],
  execution: "local",
  privacyNote:
    "Markdown is converted in this browser tab; your text and tables are never uploaded, and share links keep state only in the URL hash.",
  howItWorks: [
    "Paste a Markdown table or a whole document with headings, lists, quotes, and fenced code blocks. The GFM delimiter row is removed and the header row becomes ||Header|| cells, with one |cell| row per data row.",
    "Inline Markdown is translated to wiki markup: bold becomes *bold*, italic becomes _italic_, inline code becomes {{code}}, links become [text|url], and <br> becomes a wiki line break. Literal pipes and braces are escaped so cells never split and macros never fire.",
    "The tool reports line-numbered warnings for ragged table rows, unclosed code fences, dropped column alignment, and unsupported inline HTML. Turn on Tables only to copy just the tables, or share the state through the URL hash.",
  ],
  faqs: [
    {
      question: "How do I convert a Markdown table to Confluence wiki markup?",
      answer:
        "Remove the delimiter row (| --- | --- |) and write the header cells between double pipes, then each data row between single pipes. The Markdown table | Field | Value | with the row | Owner | Platform | becomes ||Field||Value|| followed by |Owner|Platform|. Confluence and Jira use the same table syntax, and the converter does this for every table in the document, including escaped pipes and inline links.",
    },
    {
      question: "Why do pipes and braces need escaping in wiki table cells?",
      answer:
        "A single pipe (|) separates table cells, so a literal pipe inside a cell has to be written as \\| or the row gains a column. Curly braces open macros such as {code} or {color}, and square brackets open links, so plain text containing them is escaped as \\{ \\} \\[ \\]. Markdown already escapes pipes inside cells as \\|, and the converter carries that literal pipe through as \\| in the output.",
    },
    {
      question: "Does Confluence Cloud still accept wiki markup?",
      answer:
        "Atlassian's documentation limits Insert > Markup to the legacy editor and states that the new Confluence Cloud editor does not support markup; the new editor converts pasted Markdown or rich tables instead, and tables are the part that breaks most often. Wiki markup is still the native syntax for Confluence Data Center and Server, Jira Data Center fields, the Jira REST API v2 text renderer, and Confluence admin screens such as space headers and footers and the link browser's Advanced tab.",
    },
    {
      question: "Does the conversion run in my browser?",
      answer:
        "Yes. The Markdown is parsed and converted in this browser tab, and nothing is uploaded, logged, or saved. The Share button stores the input and options in the URL hash so it never reaches a server, and the page works offline once loaded.",
    },
  ],
  datePublished: "2026-12-20",
  supportsEmbed: true,
};
