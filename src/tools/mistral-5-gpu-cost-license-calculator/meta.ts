import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "mistral-5-gpu-cost-license-calculator",
  name: "Mistral 5 GPU Sizing & Cost Calculator",
  category: "ai",
  tagline:
    "Size Mistral 5 Nano and Flash GPUs, generate vLLM serve commands, compare 1M-context API bills, and check the modified MIT license limits.",
  description:
    "Calculate Mistral 5 Nano and Flash GPU needs on H100, H200, or B200, generate the vLLM serve command, estimate 1M-context API cost, and check license limits.",
  keywords: [
    "mistral 5 flash nano gpu requirements pricing modified mit license calculator",
    "mistral 5 nano gpu requirements",
    "mistral 5 flash 8x h100 4x h200 2x b200",
    "mistral 5 nano single h100 mxfp4",
    "mistral 5 flash vllm serve command",
    "mistral 5 ecosystem open weight license",
    "mistral 5 api cost 1m context",
    "mistral 5 $1 billion revenue license",
  ],
  relatedSlugs: ["llm-image-token-calculator", "prompt-bloat-checker", "json-formatter"],
  execution: "local",
  privacyNote:
    "Your GPU sizing, workload, and revenue inputs stay in this browser tab; every estimate and command is computed locally and nothing is uploaded.",
  howItWorks: [
    "Pick Mistral 5 Nano or Flash and a GPU layout: 1x H100/H200/B200 for Nano, or 8x H100, 4x H200, 2x B200, or 4x B200 for Flash. Load Example fills a 1M-context Flash workload that trips the $1B revenue clause.",
    "Enter input tokens, output tokens, cached input share, requests per day, GPU hourly rate, and trailing 12-month revenue, then mark whether you sell Model-as-a-Service access or only run a temporary internal evaluation.",
    "Read the KV cache headroom, generated vLLM serve command, monthly API cost with cache savings, API vs self-host break-even, and the license verdict, then copy the full plan.",
  ],
  faqs: [
    {
      question: "How many GPUs does Mistral 5 Flash vs Nano need to self-host?",
      answer:
        "Mistral's preview vLLM repository lists Mistral 5 Nano at about 58 GiB in MXFP4, running on 1x H100, 1x H200, or 1x Blackwell GPU at TP=1. Mistral 5 Flash is about 241 GiB and needs 8x H100 (TP=8), 4x H200 (TP=4), 2x B200 minimum, or 4x B200 recommended on Blackwell. The calculator shows total VRAM, weights per GPU, and KV cache headroom after a 10% runtime reserve.",
    },
    {
      question: "What does a 1M-context Mistral 5 API call cost?",
      answer:
        "At Mistral's December 17, 2026 preview prices, Mistral 5 Flash costs $0.21 per million input tokens ($0.025 cached) and $0.60 per million output tokens; Nano costs $0.105 input ($0.0125 cached) and $0.30 output. A 1M-input Flash request with 50% cached input and 4,096 output tokens costs about $0.1087. The tool multiplies that by daily volume for monthly and annual bills and shows the self-host break-even.",
    },
    {
      question: "When do the modified MIT $1B-revenue and MaaS restrictions apply?",
      answer:
        "Section 2 of the Mistral 5 Ecosystem Open-Weight License requires a separate commercial license if you or your affiliates operate a Model-as-a-Service business, or if aggregate revenue exceeds $1 billion USD over any consecutive 12 months. The clause triggers above $1 billion, not at exactly $1 billion. Section 3 exempts temporary internal testing, evaluation, and benchmarking that is not made available to third parties. This is a reading of the license, not legal advice.",
    },
    {
      question: "Is the serve command and cost estimate ready for production?",
      answer:
        "The vLLM command follows Mistral's preview README flags (--tokenizer-mode mistral, --config-format mistral, --load-format mistral, MTP speculative config, mistral reasoning and tool-call parsers, --max-model-len, and --tensor-parallel-size). Quantization is auto-detected, so no flag is emitted. Cost figures are estimates from preview API prices and an editable GPU hourly rate; Blackwell needs a source build of Mistral's vLLM fork, and preview terms can change.",
    },
  ],
  datePublished: "2026-12-21",
  supportsEmbed: true,
};
