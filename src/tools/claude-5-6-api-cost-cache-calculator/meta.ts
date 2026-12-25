import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "claude-5-6-api-cost-cache-calculator",
  name: "Claude 5.6 API Cost & Cache Calculator",
  category: "ai",
  tagline:
    "Compare Claude Opus 5.6, Sonnet 5.6, Fable 5.2, and Haiku 5.5 agent-loop costs with exact 5m vs 1h prompt-cache break-even, 50% Batch stacking, and Haiku 5.5's 5x price jump over 100k prompt tokens.",
  description:
    "Compare Claude Opus 5.6, Sonnet 5.6, Fable 5.2, and Haiku 5.5 API costs: 5m vs 1h prompt-cache break-even, Batch stacking, and Haiku's 100k 5x cliff.",
  keywords: [
    "claude opus 5.6 sonnet 5.6 api pricing calculator",
    "claude 5.6 api pricing prompt cache break even 100k",
    "claude haiku 5.5 100k 5x price jump",
    "claude prompt cache 5m vs 1h break even",
    "claude fable 5.2 api pricing",
    "anthropic batch api 50% discount calculator",
    "claude sonnet 5.6 cache write cost",
    "claude agent loop token cost calculator",
  ],
  relatedSlugs: [
    "voice-agent-cost-latency-calculator",
    "decision-model-schema-cost-calc",
    "llm-image-token-calculator",
    "json-formatter",
  ],
  chainTargets: [{ slug: "json-formatter", label: "JSON Formatter" }],
  execution: "local",
  privacyNote:
    "Every rate lookup, cache simulation, and cost comparison runs locally in this browser tab, so your token counts and workload inputs never leave your device.",
  howItWorks: [
    "Pick one of the four Claude models (Opus 5.6, Sonnet 5.6, Fable 5.2, or Haiku 5.5) or load a scenario preset for an agent loop, the Haiku 100k cliff, or a Batch + 1h pause workload.",
    "Enter the cacheable prefix tokens (system prompt and tool schemas), turns per run, transcript growth per turn, output tokens per turn, monthly runs, and the gap between turns so the calculator can simulate 5-minute and 1-hour cache writes, hits, and expirations turn by turn.",
    "Compare auto, off, 5m, and 1h cache costs, review exact break-even request counts, stack the 50% Batch discount and 1.1x US-only inference residency, and check the Haiku 5.5 5x cliff alert before copying the report or JSON.",
  ],
  faqs: [
    {
      question: "How do 5-minute and 1-hour prompt caching break even on Claude 5.6 models?",
      answer:
        "A 5-minute cache write bills 1.25x base input and a 1-hour write bills 2x base input, while cache reads bill 0.025x on Fable 5.2, 0.05x on Opus 5.6 and Sonnet 5.6, and 0.1x on Haiku 5.5. One 5-minute write pays for itself on the very next read (2 requests total), and a 1-hour write pays off from the second read (3 requests total). If turns are more than 5 minutes apart but within 1 hour, 1-hour caching beats repeated 5-minute writes from request 2 and beats no caching from request 3.",
    },
    {
      question:
        "Why does Claude Haiku 5.5 jump to 5x pricing above 100,000 prompt tokens, and which tokens count toward the threshold?",
      answer:
        "Haiku 5.5 keeps standard rates ($0.10 input, $0.50 output, $0.01 cache hits, $0.125 5m cache writes, $0.20 1h cache writes per MTok) when a request's prompt is 100,000 tokens or fewer, and switches that request to 5x rates ($0.50 input, $2.50 output, $0.05 cache hits, $0.625 5m writes, $1.00 1h writes per MTok) once its prompt exceeds 100,000 tokens. Prompt length counts all input tokens on that request, including cache reads and cache writes, and each request is priced on its own, so earlier turns in the same run keep standard rates. Opus 5.6, Sonnet 5.6, and Fable 5.2 do not have this cliff.",
    },
    {
      question:
        "Do the 50% Batch API discount and 1.1x US-only inference pricing stack with prompt caching?",
      answer:
        "Yes. Batch API pricing halves input, output, and cache token rates (0.5x), and US-only inference residency multiplies all token pricing by 1.1x. Both modifiers stack multiplicatively with each other and with prompt-cache multipliers, so Batch plus US residency is 0.55x standard rates, and a 5m cache write in that configuration costs 1.25 x 0.55 = 0.6875x base input instead of 1.25x.",
    },
    {
      question: "What does the auto cache mode choose, and when should I override it?",
      answer:
        "Auto simulates uncached, 5-minute cache, and 1-hour cache billing for your exact turns, gaps, and token growth, then picks the cheapest mode (ties stay uncached). It keeps caching off when a run has only one request or gaps exceed the 1-hour TTL, picks 5m when gaps are 300 seconds or less, and picks 1h when gaps are between 5 minutes and 1 hour with at least three requests. Override it only when you need to match a production client that cannot change its cache_control TTL; the calculator flags any manual mode that leaves cheaper savings on the table.",
    },
  ],
  datePublished: "2026-12-24",
  supportsEmbed: true,
};
