import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "skill-md-auditor",
  name: "SKILL.md Dependency Auditor",
  category: "developer",
  tagline:
    "Audit a SKILL.md or skill folder before running it: extract every URL, download, shell command, and local file reference, and flag hidden text.",
  description:
    "Audit SKILL.md files before running them: extract URLs, downloads, shell commands, and local file references, and flag hidden text and prompt injection.",
  keywords: [
    "audit skill.md security scanner online",
    "skill.md auditor",
    "claude code skill security",
    "agent skill scanner",
    "skill.md hidden unicode",
    "skill.md allowed-tools",
    "cursor skill security check",
    "codex skill audit",
  ],
  relatedSlugs: ["yaml-frontmatter-to-json", "json-formatter", "curl-to-javascript-fetch"],
  chainTargets: [{ slug: "json-formatter", label: "JSON Formatter" }],
  execution: "local",
  privacyNote:
    "The pasted text and any files you select are read in this browser tab; links are extracted for review and never opened or fetched, and nothing is uploaded.",
  howItWorks: [
    "Paste one or more SKILL.md files, or select the skill folder (SKILL.md plus scripts, references, assets, and manifests) so local file references and bundled dependencies can be checked.",
    "The auditor parses the YAML frontmatter, reads the raw Markdown, decodes base64 and invisible Unicode tags, and lists every URL, shell command, package install, dependency, and local file reference with its line number.",
    "Review findings by severity, copy the Markdown report or JSON, or send the JSON to the JSON Formatter. Nothing is executed and no link is opened.",
  ],
  faqs: [
    {
      question: "Does this SKILL.md auditor send my skill or its links to a server?",
      answer:
        "No. Parsing, decoding, and pattern checks run in this browser tab. Links are listed as text and are never opened or fetched, so the auditor cannot tell whether remote content changed or what a link serves today. Use a tool that fetches and locks external content, such as Cleat, when you need drift detection.",
    },
    {
      question: "What hidden content does it look for in SKILL.md?",
      answer:
        "It decodes Unicode tag characters (U+E0000–U+E007F), flags zero-width and bidirectional control characters, decodes base64 blobs, and reads HTML comments that Markdown previews hide. It also flags long runs of blank lines used to push instructions below the visible end of a file, plus prompt-override and scanner-evasion phrases.",
    },
    {
      question: "Why does it flag allowed-tools in the frontmatter?",
      answer:
        "allowed-tools pre-approves tools the agent may use without asking once a skill is active. Values such as Bash, Bash(*), Bash(curl:*), Write, Edit, WebFetch, or wildcard MCP tools remove a confirmation step, so the auditor reports them as medium severity. Specific read-only entries such as Read or Bash(git status:*) are not flagged.",
    },
    {
      question: "How are local file references checked?",
      answer:
        "When you select a whole skill folder, every scripts/, references/, assets/, or ./ path in SKILL.md is compared with the files you selected, and missing files are reported. If you paste only SKILL.md, references are listed as not checked because the bundle is not available in the tab.",
    },
    {
      question: "Can it tell whether a skill is safe to install?",
      answer:
        "No. It is a static text audit, not a sandbox or a trust verdict. It does not execute the skill, fetch links, inspect binary files, or prove the author is trustworthy. A clean report only means these checks found nothing; review the inventory and run unknown skills in a sandbox.",
    },
  ],
  datePublished: "2026-12-15",
  supportsEmbed: true,
};
