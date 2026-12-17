import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "postmortem-to-eval-jsonl",
  name: "Postmortem to AI Eval JSONL",
  category: "developer",
  tagline:
    "Convert incident postmortem Markdown files into structured AI agent eval JSONL cases with secret redaction, schema presets, and completeness checks.",
  description:
    "Convert incident postmortem Markdown files into structured AI agent eval JSONL cases for OpenAI Evals, Promptfoo, and Langfuse locally in-browser.",
  keywords: [
    "convert incident postmortem markdown to ai eval jsonl",
    "postmortem to eval dataset converter",
    "incident response llm eval jsonl",
    "promptfoo incident eval generator",
    "openai evals postmortem jsonl",
    "markdown postmortem parser",
  ],
  relatedSlugs: ["ndjson-to-json", "prompt-bloat-checker", "yaml-frontmatter-to-json"],
  chainTargets: [{ slug: "ndjson-to-json", label: "NDJSON to JSON" }],
  execution: "local",
  privacyNote:
    "Your incident postmortem Markdown is parsed and redacted locally in this browser tab; files over 100 KB run in a local Web Worker, and nothing is uploaded.",
  howItWorks: [
    "Paste one or more Markdown incident postmortems (separated by YAML frontmatter blocks or top-level H1 headings) or upload a .md file.",
    "The parser extracts metadata (ID, severity, service, date, tags) and classifies Summary, Impact/Symptoms, Timeline, Root Cause, Remediation, and Action Items sections while optionally masking API keys, Bearer tokens, emails, and IPv4 addresses.",
    "Pick your eval format (Canonical Agent Eval, OpenAI Evals, or Promptfoo) and task focus, then copy or download the .jsonl file or pipe it straight into NDJSON to JSON.",
  ],
  faqs: [
    {
      question: "How does the converter split multiple postmortems in a single Markdown paste?",
      answer:
        "It tracks fenced code blocks so --- or # lines inside code samples are ignored, then starts a new case whenever a YAML frontmatter block opens or a top-level H1 heading appears after an earlier postmortem already has sections or body text.",
    },
    {
      question: "Which AI eval schemas can I export from incident postmortems?",
      answer:
        "You can export a canonical agent-eval JSONL schema (with input prompt, symptoms, timeline, expected root cause, remediation, and assertions), OpenAI Evals chat-sample JSONL ({ item, sample }), or Promptfoo test-case JSONL ({ description, vars, assert, metadata }).",
    },
    {
      question: "Does it redact secrets or internal IPs before exporting eval cases?",
      answer:
        "Yes, when Mask secrets & PII is enabled (on by default), Bearer tokens, common API key prefixes (such as sk-, ghp_, AKIA), email addresses, and IPv4 addresses are replaced with [REDACTED_*] placeholders locally in your browser before the JSONL is built.",
    },
    {
      question: "Is my incident postmortem uploaded to a server or LLM?",
      answer:
        "No. Parsing, redaction, and JSONL serialization run locally in your browser tab, offloading batches over 100 KB to a local Web Worker. Share links store state in the URL hash (#s=...) when under 16 KB.",
    },
  ],
  datePublished: "2026-12-17",
  supportsEmbed: true,
};
