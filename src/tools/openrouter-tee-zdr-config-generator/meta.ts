import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "openrouter-tee-zdr-config-generator",
  name: "OpenRouter :tee & ZDR Config Generator",
  category: "ai",
  tagline:
    "Rewrite OpenRouter requests and SDK snippets for :tee encrypted inference and ZDR, pick from 16 TEE models and 5 latest aliases, and catch slugs that fail closed with HTTP 404.",
  description:
    "Rewrite OpenRouter requests for :tee encrypted inference and ZDR. Pick 16 TEE models and 5 aliases, catch 404 slugs, and see what :tee does not encrypt.",
  keywords: [
    "openrouter tee encrypted inference",
    "openrouter tee model slug generator",
    "openrouter provider tee true",
    "openrouter zdr verified zdr provider tiers",
    "openrouter tee 404 no tee endpoint",
    "deepseek v4.1 flash tee",
    "z-ai glm 5.3 flash tee",
    "tinfoil chutes near ai cohere tee",
  ],
  relatedSlugs: ["decision-model-schema-cost-calc", "prompt-bloat-checker", "json-formatter"],
  chainTargets: [{ slug: "json-formatter", label: "JSON Formatter" }],
  execution: "local",
  privacyNote:
    "Model slugs, request JSON, and SDK snippets are parsed and rewritten in this browser tab; nothing is uploaded, and Share stores only the input and options in the URL hash.",
  howItWorks: [
    "Pick one of the 16 :tee models or 5 latest aliases, or paste a model slug, an OpenRouter request JSON body, or an SDK snippet with a quoted model value.",
    "Choose the routing style (:tee suffix or provider.tee: true) and whether to add provider.zdr: true for per-request Zero Data Retention.",
    "Review the model verdict, provider list, rewritten JSON, cURL, TypeScript, Python, and SDK diff; unsupported slugs are flagged with HTTP 404 and get a ZDR fallback request.",
    "Copy any section, send the request JSON to the JSON Formatter, or share the input and options through the URL hash.",
  ],
  faqs: [
    {
      question: "Why does my OpenRouter :tee request return HTTP 404?",
      answer:
        "A :tee request never falls back to a regular endpoint. It returns 404 when the model has no attested TEE endpoint at that moment, which includes any slug outside the 16 supported models and 5 latest aliases, and endpoints whose hardware attestation failed verification. Check the exact model ID and provider prefix (z-ai for GLM, thinkingmachines for Inkling, qwen for Qwen, google for Gemma, moonshotai for Kimi, amazon for Ergo, deepseek for DeepSeek). This tool flags unlisted slugs and removes :tee or provider.tee in the rewritten request so the call does not fail closed.",
    },
    {
      question: "Is :tee end-to-end encryption from my device?",
      answer:
        "No. OpenRouter sees the request in plaintext before it seals it to the attested enclave key, so this is encryption from OpenRouter to the provider's enclave, not from your device. The provider's operators, host machines, and network handle only ciphertext, and OpenRouter does not store prompt or completion content for :tee requests. An attestation proves which known software stack is running in confidential-computing mode; it does not prove the model's answer is correct.",
    },
    {
      question: "Does :tee replace Zero Data Retention, and what are the four ZDR provider tiers?",
      answer:
        "No. TEE sits on top of ZDR: ZDR is a contractual commitment tested with canary probes and fingerprinting, while TEE enforces privacy with hardware for supported models. The tiers take effect on December 24, 2026: Provisional (never ZDR, excluded from the default router, opt-in only), Safety Retention (abuse-only retention, never training, you choose whether ZDR requests may use it), Standard ZDR (self-attested no retention or training), and Verified ZDR (Standard ZDR plus a quarterly independent audit). Per-request ZDR uses provider.zdr: true; Verified-ZDR-only routing is an account or guardrail toggle, not a documented request field.",
    },
    {
      question:
        "What happens if I combine :tee with another variant such as :nitro, or use a model with no TEE endpoint?",
      answer:
        "OpenRouter documents :tee as the routing variant for encrypted inference, so combining it with another suffix such as :nitro or :free is a conflict; the tool warns and rewrites the request to use :tee only. If the model has no documented TEE endpoint, adding :tee or provider.tee: true causes HTTP 404, so the tool removes both and emits a regular request with provider.zdr: true as the ZDR fallback. Most frontier closed models do not run in TEEs yet.",
    },
    {
      question: "Is my request or API key uploaded by this tool?",
      answer:
        "No. Model slugs, request JSON, SDK snippets, and options are parsed and rewritten locally in this browser tab. The tool never calls OpenRouter and never asks for an API key. Share writes only the input text and option flags into the URL hash.",
    },
  ],
  datePublished: "2026-12-23",
  supportsEmbed: true,
};
