import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "prompt-bloat-checker",
  name: "Prompt Bloat Checker",
  category: "developer",
  tagline:
    "Audit .cursorrules, AGENTS.md, and agent prompts for token bloat, duplicate rules, conflicts, and filler phrases.",
  description:
    "Paste a .cursorrules or agent prompt to estimate token cost, find duplicate or conflicting rules, flag filler phrases, and export a JSON audit report.",
  keywords: [
    "audit cursorrules token bloat cli",
    "cursorrules token counter",
    "reduce agent prompt tokens",
    "AGENTS.md prompt audit",
    "system prompt bloat checker",
    "claude md token bloat",
  ],
  relatedSlugs: ["yaml-frontmatter-to-json", "json-formatter", "json-api-diff-ignore-keys"],
  chainTargets: [{ slug: "json-formatter", label: "JSON Formatter" }],
  execution: "local",
  privacyNote:
    "The rules text is parsed inside this tab; nothing is uploaded, and the share link keeps state in the URL hash that the browser never sends to a server.",
  howItWorks: [
    "Paste a .cursorrules file, AGENTS.md, CLAUDE.md, an .mdc rule, or a system prompt. The parser splits markdown headings, bullets, paragraphs, fenced code blocks, and comment blocks while keeping line numbers.",
    "The audit estimates token cost at about four characters per token, compares rules for exact and near duplicates, detects opposite-polarity conflicts, flags filler phrases, groups repeated process rules (tests, formatting, git, reading, scope), and measures oversized rules and code blocks.",
    "Read the bloat index and context-budget table, then copy the JSON report for a pull request or send it to the JSON Formatter for a clean diff.",
  ],
  faqs: [
    {
      question: "How accurate is the token count in this .cursorrules audit?",
      answer:
        "The tool estimates one token per four characters, which is close for plain English rules. Real BPE tokenizers vary with punctuation, code, and non-ASCII text; code-heavy files usually need about three characters per token. Use the estimate to compare versions and to spot large blocks, then confirm the exact count with the tokenizer your model uses.",
    },
    {
      question:
        "Do .cursorrules, AGENTS.md, CLAUDE.md, and .cursor/rules/*.mdc all count against the context window?",
      answer:
        "Anything your harness pastes into the system prompt or user message on every turn counts on every request. Always-applied rule files are the usual culprit. Scoped .mdc rules with globs only load for matching files, so moving file-specific rules there keeps the always-on budget small. Paste each file separately into the checker to see its own cost.",
    },
    {
      question: "Why do duplicate rules matter if they say the same thing?",
      answer:
        "Duplicate rules cost tokens on every request and add no instruction. Worse, copies drift: you edit one line and leave the old version in place, so the agent reads two versions of the rule. The audit reports exact duplicates and near-duplicates with both line numbers so you can merge them.",
    },
    {
      question: "How does the checker find conflicting rules?",
      answer:
        "It compares rule pairs with almost the same meaningful words but opposite polarity, such as 'Use pnpm for dependency installs' and 'Never use pnpm for dependency installs'. These pairs are reported as possible conflicts with both line numbers. It is a static heuristic, so read each pair before deleting a rule.",
    },
    {
      question: "What token size should an always-on rules file target?",
      answer:
        "Aim under 2,000 estimated tokens for rules loaded on every request. The checker notes files above 2,000 tokens and warns above 8,000. The right limit depends on your model and task, but every token in the always-on file competes with the code, errors, and conversation the agent actually needs.",
    },
    {
      question: "Are fenced code blocks and markdown headings counted as rules?",
      answer:
        "Headings set the section label and are not rules. Fenced code blocks are measured for token cost and flagged when they are long enough to matter, but they are not checked for duplicates or filler. Commented-out blocks are flagged because they still cost tokens when the file is injected.",
    },
  ],
  datePublished: "2026-12-16",
  supportsEmbed: true,
};
