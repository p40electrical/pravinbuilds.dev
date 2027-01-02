import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "llm-token-cost-calculator",
  name: "LLM Token Cost Calculator",
  category: "ai",
  tagline:
    "Compare GPT, Claude, and Gemini API token costs side by side with prompt-caching savings, long-context cliffs, batch discounts, and a text-to-token estimator.",
  description:
    "Compare GPT, Claude, and Gemini API token costs with prompt-caching savings, long-context price cliffs, batch discounts, and a text token estimator.",
  keywords: [
    "llm api pricing comparison claude gemini gpt",
    "llm prompt caching cost savings",
    "how many tokens per word code json",
    "llm token cost calculator",
    "gpt vs claude vs gemini api cost",
    "prompt cache break even calculator",
    "long context pricing 272k 100k tokens",
    "text to tokens estimator",
  ],
  relatedSlugs: [
    "claude-5-6-api-cost-cache-calculator",
    "llm-image-token-calculator",
    "decision-model-schema-cost-calc",
    "prompt-bloat-checker",
    "json-formatter",
  ],
  chainTargets: [{ slug: "json-formatter", label: "JSON Formatter" }],
  execution: "local",
  privacyNote:
    "All token estimation, rate lookups, and cross-provider cost comparisons run locally in this browser tab, so pasted text samples and workload numbers never leave your device.",
  howItWorks: [
    "Optionally paste a prompt, JSON payload, or code sample into the token estimator to get a heuristic token count (about 4 chars/token for prose, 3 for JSON, 3.5 for code, and 1 token per CJK character) and apply it as fresh input tokens.",
    "Pick a model from OpenAI GPT, Anthropic Claude, or Google Gemini, or load a scenario preset, then enter cached prefix tokens, fresh input tokens, output tokens, monthly requests, cache hit rate, cache retention, and Batch pricing.",
    "Review the selected model's monthly cost split, cache break-even reads, long-context cliff alert, and a sorted 15-model comparison table, then copy or share the report or JSON output.",
  ],
  faqs: [
    {
      question: "How does the text-to-token estimator convert words, code, and JSON into tokens?",
      answer:
        "It uses character-class rules of thumb rather than a vendor tokenizer: English prose is estimated at about 4 characters per token (roughly 1.25–1.5 tokens per word once punctuation is included), compact JSON at 3 characters per token because quotes and braces split into many short tokens, source code at 3.5 characters per token, and CJK text at about 1 token per character. Valid JSON objects and arrays are detected automatically, mixed CJK and Latin text blends both ratios, and every estimate shows a ±15% range. Treat it as a budgeting estimate and measure with your provider's tokenizer for final billing checks.",
    },
    {
      question: "How does prompt caching change LLM API costs across Claude, GPT, and Gemini?",
      answer:
        "Claude charges a write premium (1.25x base input for 5-minute caches, 2x for 1-hour caches) and bills cache reads at 0.025x–0.1x input, so a 5-minute write pays back after one cache read (2 requests) and a 1-hour write after two reads (3 requests). GPT-6 models bill 30-minute or 12-hour cache writes above base input with cached reads at 0.05x–0.1x, while older GPT models and Gemini use automatic or implicit caching where misses pay base input and hits bill the cached rate with no write fee. On a 40,000-token prefix with 90% hits, caching can cut the prompt bill by 60–80%.",
    },
    {
      question:
        "When do long-context price cliffs apply, and what does a 500,000-token prompt cost?",
      answer:
        "Long-context tiers are decided per request from all prompt tokens: cached prefix plus fresh input. On a 500,000-token prompt (400k cached prefix plus 100k fresh) with 2,000 output tokens, GPT-6.3 Astra moves above 272,000 tokens to $16 input / $60 output per MTok and costs about $8.12 per request, Claude Haiku 5.5 jumps 5x above 100,000 tokens to $0.50 input / $2.50 output per MTok, and Gemini 3.1 Pro Preview moves above 200,000 tokens to $4 input / $18 output per MTok. The calculator flags triggered and near-threshold models and quantifies the monthly premium.",
    },
    {
      question: "Are the model prices live, and how do I use negotiated or future rates?",
      answer:
        "Published list prices are checked as of 2026-12-28 and bundled into the tool, so it makes no network requests and produces the same result offline every time. Enter optional input, output, or cached input overrides in USD per 1M tokens to model enterprise discounts, regional pricing, or announced price changes; overrides apply to the selected model and preserve published write and long-context multipliers, while comparison rows keep list rates. Workspace token counts are modeled; it never uploads your prompts or calls a provider API.",
    },
  ],
  datePublished: "2026-12-28",
  supportsEmbed: true,
};
