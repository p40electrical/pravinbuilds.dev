import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "dark-traffic-link-builder",
  name: "AI Dark-Traffic Link Builder",
  category: "seo",
  tagline:
    "Generate AI referral tracking links for Claude, ChatGPT, and Perplexity, plus GA4 channel regexes, PostHog snippets, and edge redirects.",
  description:
    "Build batch AI dark-traffic tracking links for Claude, ChatGPT, and Perplexity, plus copy-ready GA4 regex, PostHog snippets, and edge redirects.",
  keywords: [
    "how to track claude perplexity dark traffic google analytics",
    "ai dark traffic link builder",
    "track claude referral traffic ga4",
    "perplexity posthog attribution snippet",
    "llms.txt utm link generator",
    "ga4 ai channel group regex",
  ],
  relatedSlugs: ["web-install-snippet-gen", "json-formatter", "yaml-frontmatter-to-json"],
  chainTargets: [{ slug: "json-formatter", label: "JSON Formatter" }],
  execution: "local",
  privacyNote:
    "All tracking URLs, GA4 regexes, PostHog snippets, and redirect rules are built locally in your browser; nothing is sent to a server or stored externally.",
  howItWorks: [
    "Enter your destination https:// URL, toggle the AI assistants and surfaces you want to track (Claude, ChatGPT, Perplexity, Gemini, Copilot, Grok, llms.txt, MCP tools, or custom slugs), and choose UTM, short ?ref=, or combined tagging.",
    "The builder preserves existing query parameters and hash fragments, warns when existing UTM keys are overwritten or URLs exceed 2,000 characters, and generates matching GA4 Custom Channel Group regexes, gtag.js and PostHog landing snippets, and Cloudflare or Vercel redirect rules.",
    "Copy an individual platform link directly, copy the formatted bundle or JSON manifest from the toolbar, or share the entire setup via a compressed URL hash.",
  ],
  faqs: [
    {
      question: "Why does Google Analytics miss Claude and other AI assistant traffic?",
      answer:
        "Native desktop and mobile AI apps (such as Claude Desktop and iOS/Android clients) and privacy-hardened webviews frequently open outbound links with no HTTP Referer header. Without explicit utm_source or ?ref= query parameters on the link, GA4 and PostHog classify those clicks as Direct traffic.",
    },
    {
      question: "Should I use utm_source, a short ?ref= parameter, or /go/ edge redirects?",
      answer:
        "Standard utm_source and utm_medium parameters work out of the box in GA4 and PostHog, while a short ?ref= parameter or /go/claude redirect is cleaner in llms.txt files, READMEs, and MCP tool descriptions where long query strings may be truncated. Combining both or redirecting /go/claude to the tagged URL gives reliable attribution without cluttering markdown.",
    },
    {
      question: "How do I configure the generated regex in a GA4 Custom Channel Group?",
      answer:
        "In GA4 Admin under Data Display > Channel Groups, create a new channel (for example, AI Assistants) and add an OR condition matching Session source against the generated source regex and Page referrer against the referrer domain regex. Reorder the new channel above Referral and Direct so future sessions classify properly.",
    },
    {
      question: "Does this builder send my URLs or campaign names to any server?",
      answer:
        "No. URL parsing, parameter escaping, GA4/PostHog snippet generation, and redirect formatting run entirely in this browser tab. Share links encode your configuration in the URL hash fragment (#s=...), which browsers never transmit in HTTP requests.",
    },
  ],
  datePublished: "2026-12-17",
  supportsEmbed: true,
};
