import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "llm-vram-calculator",
  name: "LLM VRAM Calculator",
  category: "ai",
  tagline:
    "Estimate GPU VRAM for local LLMs: weights, KV cache, and overhead across quants, context lengths, and Ollama or vLLM.",
  description:
    "Calculate GPU VRAM for local open-weight LLMs: weights, KV cache, and overhead for FP16, Q8, and Q4, with context growth tables and GPU fit checks.",
  keywords: [
    "llm vram calculator",
    "calculate gpu vram needed for quantized llm",
    "how much vram for 70b q4_k_m",
    "kv cache vram calculator",
    "ollama vram calculator",
    "vllm gpu memory calculator",
    "llama 3.1 8b vram q4",
    "fp16 q8 q4 vram table",
  ],
  relatedSlugs: [
    "llm-image-token-calculator",
    "prompt-bloat-checker",
    "mistral-5-gpu-cost-license-calculator",
  ],
  execution: "local",
  privacyNote:
    "Model settings, context lengths, and GPU sizes are calculated inside this tab; nothing is sent, logged, or stored on a server.",
  howItWorks: [
    "Pick a model preset or enter custom parameters, layers, KV heads, and head dimension, then choose a quantization and KV cache type.",
    "Set the context length, concurrent sequences, engine overhead, and GPU VRAM to get the weights, KV cache, and total GB.",
    "Compare quants and context lengths, check which GPU sizes fit, and copy the full report or share the settings as a link.",
  ],
  faqs: [
    {
      question: "How much VRAM does a 70B Q4_K_M model need?",
      answer:
        "Llama 3.1 70B at Q4_K_M needs about 39.8 GB (GiB) for weights, plus 2.5 GB of FP16 KV cache at an 8K context and 0.5 GB of Ollama overhead. That is about 42.8 GB, so it fits on a 48 GB card with little room left and does not fit on a 24 GB card.",
    },
    {
      question: "Why does the KV cache grow faster than the weights at long context?",
      answer:
        "Weights are fixed once loaded, but KV cache scales linearly with context length and concurrent sequences. Each token stores a key and a value vector for every layer, so a model with many layers and KV heads adds a fixed cost per token. Llama 3.1 8B at FP16 is 128 KB per token: 1 GB at 8K, 4 GB at 32K, and 16 GB at 128K.",
    },
    {
      question: "Does the calculator include vLLM and Ollama overhead?",
      answer:
        "Yes. Ollama and llama.cpp reserve about 0.4 to 0.5 GB for the CUDA context and compute buffers, and vLLM reserves about 1.5 GB for PyTorch and activation graphs. You can override the overhead field. The estimate is for the model, KV cache, and that reserve, so leave 10 to 15 percent headroom for desktop apps and fragmentation.",
    },
    {
      question: "Is my hardware data uploaded?",
      answer:
        "No. Model settings, context lengths, and GPU sizes stay in this browser tab and are calculated locally. A shared link encodes only the settings in the URL hash.",
    },
  ],
  datePublished: "2026-12-31",
  supportsEmbed: true,
};
