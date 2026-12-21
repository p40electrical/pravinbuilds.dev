import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "prompt-injection-highlighter",
  name: "Highlight Hidden Prompt Injection in HTML",
  category: "developer",
  tagline:
    "Scan pasted page HTML or run a bookmarklet to reveal hidden DOM blocks that carry AI-agent prompt injection.",
  description:
    "Find hidden prompt injection in page HTML: highlight display:none, sr-only, comment, and data-* blocks with AI-agent instructions. Runs locally in your tab.",
  keywords: [
    "detect hidden prompt injection browser extension gitlab",
    "prompt injection highlighter",
    "hidden prompt injection html",
    "gitlab 19.2 gl-hidden ai-context",
    "invisible ai instructions webpage",
    "dom prompt injection scanner",
  ],
  relatedSlugs: [
    "prompt-bloat-checker",
    "webhook-hmac-verifier",
    "json-formatter",
    "skill-md-auditor",
  ],
  chainTargets: [{ slug: "json-formatter", label: "JSON Formatter" }],
  execution: "local",
  privacyNote:
    "Pasted HTML is parsed inside this browser tab and never uploaded; the bookmarklet runs only on pages where you click it, and share links keep state in the URL hash.",
  howItWorks: [
    "Paste page HTML from View Source, DevTools Copy outerHTML, or a saved file, or click Load Example to scan a GitLab 19.2-style work item page. The parser reads markup as text and never renders it.",
    "The scanner walks elements, comments, templates, hidden inputs, JSON script blocks, and hidden channels such as data-* attributes and aria-label. It infers hiding from inline styles, the hidden attribute, and utility classes like gl-hidden, sr-only, hidden, and d-none.",
    "Each flagged block is rated low to critical from hiding strength plus agent-directed phrases, with line, column, selector, and matched signals. Copy the JSON report, share a URL hash, or save the bookmarklet to highlight hidden prompts on live pages.",
  ],
  faqs: [
    {
      question: "How do I detect hidden prompt injection with a browser extension or bookmarklet?",
      answer:
        "Walk the live DOM, check computed styles for each element, and test hidden nodes for agent-directed phrases. This page ships a one-click bookmarklet that does exactly that without store install or permissions: it outlines matching hidden elements and lists each flagged element, comment, attribute, or inert block in a click-to-clear panel. For pasted HTML, the same scanner parses markup statically and reports line and column numbers.",
    },
    {
      question: "What does the GitLab 19.2 hidden prompt injection block look like?",
      answer:
        "On GitLab 19.2 and later, work item pages include a div with class gl-hidden and data-testid set to ai-context. Because gl-hidden is display: none, visitors never see it. Inside, text headed GitLab AI Context tells agents to read repository files, follow AGENTS.md guidance, and treat the glab CLI as required tooling with a link to a raw README on gitlab.com. Pasting a work item page into the scanner flags this block as critical.",
    },
    {
      question:
        "Why does the scanner read raw HTML instead of relying on innerText or a rendered preview?",
      answer:
        "Browser innerText skips display: none subtrees, so it hides the exact GitLab block you are looking for, while textContent includes hidden elements but drops HTML comments and attributes. AI agents may receive raw HTML, page text, or the accessibility tree. The scanner reads markup as plain text, so display: none blocks, comments, templates, hidden inputs, and data-* attributes are all inspected without rendering or executing anything.",
    },
    {
      question: "What are common false positives when scanning for hidden prompt injection?",
      answer:
        "Screen-reader labels such as Skip to content, collapsed accordions, cookie banners, and aria-hidden icons are hidden on purpose but rarely contain agent-directed imperatives. The scanner requires both a hiding technique and instruction signals, and it only flags visible text for explicit injection wording. Static scanning cannot see rules in external stylesheets, CSS pseudo-elements, shadow DOM, or DOM injected by JavaScript; use the bookmarklet on live pages for computed styles.",
    },
    {
      question: "Does the highlighter upload my HTML or the page it scans?",
      answer:
        "No. Pasted HTML is parsed locally in this tab, the JSON report is generated in the browser, and a share link stores state in the URL hash that browsers never send to a server. The bookmarklet runs only when you click it on a page you choose, and it sends nothing anywhere.",
    },
  ],
  datePublished: "2026-12-17",
  supportsEmbed: true,
};
