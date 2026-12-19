import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "decision-model-schema-cost-calc",
  name: "Decision Model Schema & Cost Calculator",
  category: "api",
  tagline:
    "Turn a JSON decision spec into a Decisions API request and typed answer JSON Schema, then estimate per-call cost against standard LLMs.",
  description:
    "Build a Gemini Decision 2 or OpenRouter decision model JSON schema, validate noul, choice, and score questions, and estimate per-call and monthly cost.",
  keywords: [
    "gemini decision 2 pricing calculator",
    "decision model json schema builder",
    "gemini decisions api json schema",
    "nemotron 3.5 decision 8b cost",
    "openrouter decisions api",
    "decision model cost per call",
    "noul choice score json schema",
    "llm agent routing cost calculator",
  ],
  relatedSlugs: ["json-formatter", "json-to-zod", "json-schema-to-ts"],
  chainTargets: [{ slug: "json-formatter", label: "JSON Formatter" }],
  execution: "local",
  privacyNote:
    "Your decision spec and cost inputs are parsed and estimated inside this tab; nothing is uploaded, logged, or sent to any model provider.",
  howItWorks: [
    "Paste a JSON spec with a shared state string and a questions map, or click Load Example. Each question is noul (yes/no), choice (named options), or score (ordered rubric levels).",
    "Pick a decision model and endpoint (Gemini Decisions API or OpenRouter Decisions API), then set calls per day and the output-token allowance used for the standard LLM baseline.",
    "Copy the ready-to-send request JSON, the draft 2020-12 JSON Schema for the answers, or the cost report. Malformed specs and bad criteria are reported with line and column.",
  ],
  faqs: [
    {
      question: "How is Gemini Decision 2 priced compared with a standard LLM for agent routing?",
      answer:
        "Gemini Decision 2 costs $0.10 per 1 million input tokens and $0 for output tokens because it generates no text. A standard LLM such as Gemini 3.1 Flash Lite costs $0.25 per 1M input tokens and $1.50 per 1M output tokens, so each routing reply adds output cost. At 1,000 input tokens and 80 output tokens per call, Decision 2 costs about $0.0001 per call versus $0.00037 for the LLM baseline.",
    },
    {
      question: "Why does a decision model bill shared input only once per request?",
      answer:
        "All questions in a Decisions request evaluate the same state in one forward pass. The provider counts the shared state tokens once, then adds tokens for each question's instructions, criteria, and formatting. Asking ten policy questions about one document is far cheaper than sending ten separate prompts that each repeat the document.",
    },
    {
      question: "Are the answer schemas and token estimates exact?",
      answer:
        "The request JSON follows the documented Decisions API shapes, and the answer schema is a draft 2020-12 contract you can refine. Token counts are estimates: bytes divided by 4 plus 8 tokens per question and 16 for the envelope. Enter a measured input token count from the provider to override the heuristic for cost math.",
    },
    {
      question: "Can I call a non-Gemini decision model through the Gemini Decisions API?",
      answer:
        "No. The Gemini Decisions API serves gemini-decision-1 and gemini-decision-2 only. Nemotron 3.5 Decision 8B, Jev 1.14, and Microsoft-Decision-1.1 are served through OpenRouter's Decisions API at about $0.042 per 1M input tokens. The tool blocks mismatched endpoint and model pairs instead of emitting a request that would fail.",
    },
  ],
  datePublished: "2026-12-18",
  supportsEmbed: true,
};
