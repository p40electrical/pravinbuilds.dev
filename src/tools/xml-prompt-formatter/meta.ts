import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "xml-prompt-formatter",
  name: "XML Prompt Formatter for Claude & Gemini",
  category: "developer",
  tagline:
    "Turn a plain system prompt into clean XML-structured tags for Claude and Gemini, with section inference, escaping, and token overhead stats.",
  description:
    "Convert a plain system prompt into XML tags for Claude and Gemini. Auto-classify sections, escape markup, preview tokens, and copy the result.",
  keywords: [
    "format plain prompt into xml tags template",
    "xml prompt formatter",
    "convert system prompt to xml",
    "how to structure a system prompt with xml tags",
    "claude xml tags prompt",
    "gemini xml prompt structure",
    "system prompt xml template",
    "xml prompt generator",
  ],
  relatedSlugs: [
    "prompt-bloat-checker",
    "prompt-injection-highlighter",
    "llm-token-cost-calculator",
    "json-formatter",
  ],
  chainTargets: [{ slug: "prompt-bloat-checker", label: "Prompt Bloat Checker" }],
  execution: "local",
  privacyNote:
    "Your prompt is converted inside this browser tab; nothing is uploaded, and a share link keeps state in the URL hash that browsers never send to a server.",
  howItWorks: [
    "Paste a plain system prompt, or click Load Example or a template preset for coding review, writing, extraction, or injection defense. Markdown headings, bold labels like **Rules:**, bullet lists, and fenced code blocks are all parsed.",
    "The formatter maps each heading to a semantic XML tag (role, context, rules, constraints, output_format, examples, style, and others) or builds a safe tag from custom headings. Heading-less blocks are classified from content cues, and bare < or & characters are escaped while existing XML tags stay as markup.",
    "Review the section count, token estimate before and after, and any warnings, then copy the XML, share a URL hash, or send it to the Prompt Bloat Checker. Switch pretty or compact style and toggle the root wrapper.",
  ],
  faqs: [
    {
      question: "Why use XML tags in a Claude or Gemini system prompt?",
      answer:
        "Anthropic's prompt engineering docs recommend XML tags to separate instructions, context, examples, and user input so the model can tell which text is which. Gemini prompting docs use a similar tag convention such as <example> and <instruction>. Tags reduce ambiguity, but they do not guarantee accuracy; test each prompt on your own inputs and keep tags short and consistent.",
    },
    {
      question: "Does XML formatting change the token count or the meaning of my prompt?",
      answer:
        "The formatter adds one opening and closing tag per section, typically a few tokens each, while preserving your wording. The stats panel shows the character-based estimate before and after so you can see the overhead. Wording inside sections is not rewritten; only indentation and XML escaping change.",
    },
    {
      question: "What happens to < and & characters, or XML tags already in my prompt?",
      answer:
        "Bare < characters and ampersands that are not entities are escaped to &lt; and &amp; so the result is well-formed XML. Well-formed tag tokens such as <context> or <email> and existing entities like &amp; are kept as markup. The warnings panel reports how many characters were escaped and how many tags were preserved.",
    },
    {
      question: "Can I keep my own tag names and nested structure?",
      answer:
        "Yes. Headings that do not match a known category become lowercase underscore tags from the heading text, for example 'Release Checklist' becomes <release_checklist>. Repeated tags are merged into one section. Deeply nested heading levels are flattened into sibling tags, which matches how most Claude and Gemini prompts use XML delimiters.",
    },
    {
      question: "Does the formatter upload or log my prompt?",
      answer:
        "No. The prompt is parsed and converted locally in this browser tab. A share link compresses state into the URL hash, which the browser does not send to a server, and the page makes no network request with your text.",
    },
  ],
  datePublished: "2026-12-30",
  supportsEmbed: true,
};
