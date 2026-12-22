import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "llm-image-token-calculator",
  name: "LLM Image Token Calculator",
  category: "ai",
  tagline:
    "Compare screenshot vs. text tokens for Claude, GPT, and Gemini with exact patch math, then download a 1,568px PNG.",
  description:
    "Compare screenshot vs. pasted text tokens for Claude, GPT, and Gemini with exact patch and tile math, then download a 1,568px PNG.",
  keywords: [
    "llm image token calculator screenshot vs text claude gpt gemini",
    "claude image token calculator",
    "gpt image token calculator",
    "gemini 3 image tokens media_resolution",
    "screenshot vs text tokens",
    "base64 image token myth",
    "downsample image to 1568px png",
    "claude 4.7 2691 tokens 1080p",
  ],
  relatedSlugs: ["prompt-bloat-checker", "prompt-injection-highlighter", "json-formatter"],
  execution: "local",
  privacyNote:
    "Screenshots, pasted text, and PNG exports are processed inside this tab with canvas; no image, text, or file is uploaded, logged, or saved.",
  howItWorks: [
    "Drop a screenshot or choose an image file, or type width and height manually, then paste the text you would send instead.",
    "Compare exact image token counts for Claude standard and 4.7+ high-res tiers, GPT-6 Astra, GPT-5.4, GPT-5.1, GPT-4o, and Gemini 3/4 at each media_resolution level.",
    "Click Downsample to PNG to export the image at a 1,568px long edge, see the new token counts, and copy the full budget report.",
  ],
  faqs: [
    {
      question: "Does a screenshot cost more tokens than pasted text because of base64?",
      answer:
        "No. Vision APIs do not run a text tokenizer over base64 strings. The API decodes the image and counts visual patches or tiles, so a 1920x1080 screenshot costs 2,691 tokens on Claude 4.7+ and 1,560 on Claude standard, while a 500-word bug report costs roughly 350 to 700 text tokens. Screenshots win when the text description would be longer than the image budget.",
    },
    {
      question: "How are image tokens calculated for Claude, GPT, and Gemini?",
      answer:
        "Claude counts 28x28 pixel patches with ceil(width/28) x ceil(height/28), after resizing to a 1,568 px and 1,568-token limit on standard models or a 2,576 px and 4,784-token limit on Claude 4.7+ high-res models. OpenAI patch models count 32x32 patches after resizing to a per-model patch budget and multiply by 1.2; GPT-4o and GPT-5.1 use base plus 512 px tiles. Gemini 3 and 4 charge a fixed budget by media_resolution: 280, 560, 1,120, or 2,240 tokens.",
    },
    {
      question: "Does downsampling to 1,568px reduce image tokens?",
      answer:
        "It depends on the model. A 3840x2160 image costs 4,784 tokens on Claude 4.7+; downsampling it to a 1,568px long edge lowers the count, and a 1920x1080 screenshot drops from 2,691 to 1,792 tokens. Claude standard already resizes to its 1,568-token cap, so the count stays near 1,560. Gemini ignores dimensions, so the budget does not change at all.",
    },
    {
      question: "Is my screenshot uploaded, and how accurate are the text estimates?",
      answer:
        "No. The image, pasted text, and PNG export stay in this browser tab and use local canvas; nothing is uploaded or stored. Image counts follow the published vendor formulas and match their worked examples. Text token counts are a deterministic heuristic (about four characters per token, with CJK and punctuation rules), not a model tokenizer, so treat them as an estimate and compare relative sizes.",
    },
  ],
  datePublished: "2026-12-18",
  supportsEmbed: true,
};
