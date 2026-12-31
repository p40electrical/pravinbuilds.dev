import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "jsonl-finetune-formatter",
  name: "JSONL Fine-Tune Dataset Formatter",
  category: "ai",
  tagline:
    "Convert CSV, JSON, or JSONL conversations into OpenAI chat, Vertex AI Gemini, or prompt-completion fine-tuning JSONL with line-level validation.",
  description:
    "Convert CSV, JSON, or JSONL conversations into valid OpenAI chat or Vertex AI fine-tuning JSONL files with line-level validation errors and token estimates.",
  keywords: [
    "convert csv conversations to openai jsonl format",
    "jsonl fine tuning formatter",
    "openai fine tuning jsonl generator",
    "vertex ai gemini tuning jsonl converter",
    "prompt completion jsonl format",
    "validate jsonl fine tuning dataset",
  ],
  relatedSlugs: ["ndjson-to-json", "postmortem-to-eval-jsonl", "prompt-bloat-checker"],
  chainTargets: [{ slug: "ndjson-to-json", label: "NDJSON to JSON" }],
  execution: "local",
  privacyNote:
    "Your training dataset is parsed, validated, and converted inside this browser tab (inputs over 100 KB run in a local Web Worker); nothing is uploaded, and URL sharing keeps state in the # fragment that browsers never send to a server.",
  howItWorks: [
    "Paste a CSV/TSV export, a JSON array of conversations, or an existing JSONL file, or open a local file. Auto-detect reads the first character and the CSV delimiter, then maps columns such as system/user/assistant, prompt/completion, instruction/input/output, messages, transcript, or numbered user_1/assistant_1 turns.",
    "Pick the target format: OpenAI chat messages, Vertex AI Gemini contents with user/model roles and systemInstruction, or legacy prompt-completion. Each example is validated for role order, a final assistant turn, empty content, and Vertex alternation; errors report the line, column, or example number.",
    "Review the example count, turn counts, estimated tokens, duplicate warnings, and issue list, then copy or download the .jsonl file, share the input and options through the URL hash, or chain the output into NDJSON to JSON for inspection.",
  ],
  faqs: [
    {
      question: "Which CSV column names can I use for conversations?",
      answer:
        "The converter matches column names case-insensitively and ignores spaces, hyphens, and underscores. You can use system/user/assistant, system_prompt/prompt/completion, instruction/input/output, numbered turns such as user_1, assistant_1, user_2, a messages column containing a JSON array of {role, content} objects, or a transcript column with System:, User:, and Assistant: labels. Commas, semicolons, and tabs are detected automatically as delimiters.",
    },
    {
      question: "What is the difference between the OpenAI chat and Vertex AI Gemini JSONL output?",
      answer:
        "OpenAI chat JSONL writes one object per line with a messages array of role and content pairs, where roles are system, user, and assistant. Vertex AI Gemini JSONL writes a contents array where assistant turns become model roles and parts hold text, and system messages are merged into a single systemInstruction object. Vertex AI requires user and model turns to alternate, so consecutive same-role messages are reported as an error in that mode.",
    },
    {
      question: "Why does the last message have to be an assistant turn?",
      answer:
        "A fine-tuning example trains the model to predict the assistant response, so the final turn must be the assistant target. A conversation that ends on a user message has no completion to learn from and is flagged with its line or example number. Move the expected answer into a final assistant turn, or edit the row and run the formatter again.",
    },
    {
      question: "Are blank turns, duplicates, and oversized datasets handled?",
      answer:
        "You can trim whitespace on each message, enable Drop empty turns to remove blank system, user, or assistant messages instead of failing, and enable Remove duplicates to drop repeated conversations. Duplicate examples are always counted, and the formatter caps input at 5 MB, 50,000 examples, and 200 messages per example so the browser tab stays responsive.",
    },
    {
      question: "Is my dataset uploaded, and how accurate is the token estimate?",
      answer:
        "No. Parsing, validation, and serialization run in this browser tab, and inputs over 100 KB are handed to a local Web Worker. Share links keep state in the URL hash when the input is under 16 KB. The token estimate divides total message characters by four, which is close for plain English; count with the exact tokenizer for your model before estimating training cost.",
    },
  ],
  datePublished: "2026-12-31",
  supportsEmbed: true,
};
