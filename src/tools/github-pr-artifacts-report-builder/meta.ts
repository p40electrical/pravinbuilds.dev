import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "github-pr-artifacts-report-builder",
  name: "HTML Benchmark & Diff Report for PRs",
  category: "developer",
  tagline:
    "Build a self-contained HTML benchmark and unified diff report for a GitHub pull request artifact, with copy-ready gh and REST publish commands.",
  description:
    "Attach an interactive benchmark and unified diff HTML report to any GitHub pull request artifact, with copy-ready gh and REST publish commands.",
  keywords: [
    "github pull request artifacts html report generator",
    "github pr artifact benchmark report",
    "gh pr-artifact publish html",
    "pull request artifacts embedded_html",
    "github pr diff report html",
    "self-contained html report for pull request",
  ],
  relatedSlugs: ["json-api-diff-ignore-keys", "har-to-curl", "web-install-snippet-gen"],
  execution: "local",
  privacyNote:
    "Benchmark results, the diff, and report settings are parsed and rendered in this tab; nothing is uploaded, and share links keep only report settings in the URL hash.",
  howItWorks: [
    "Set the report title, artifact file name, repository, PR number, optional commit SHA, labels, regression threshold, and theme. Paste benchmark runs as JSON or CSV and a unified diff from git diff or diff -u.",
    "The builder classifies each metric as a regression, improvement, or unchanged against the threshold, parses hunks with old and new line numbers, and escapes every value before placing it in the self-contained HTML file.",
    "Copy the HTML or download it under the artifact file name, then publish it with the generated gh pr-artifact or REST command. The artifact stays tied to the commit you choose.",
  ],
  faqs: [
    {
      question: "What are GitHub pull request artifacts?",
      answer:
        "Pull request artifacts are files attached to a pull request and shown on its Artifacts tab. A PR can carry Markdown or self-contained HTML attachments, and HTML artifacts can include inline CSS and JavaScript. Each artifact can be tied to a commit, so reviewers see the evidence for the exact revision under review. The feature is in public preview on GitHub.com as of December 2026.",
    },
    {
      question: "How do I publish a self-contained HTML report as a PR artifact?",
      answer:
        "With the gh CLI, install the extension with gh extension install github/gh-pr-artifact and run gh pr-artifact publish <pr> --repo OWNER/REPO report.html. The .html extension makes GitHub store the file as embedded_html. With REST, send a PUT request to the pull request artifacts endpoint with type embedded_html and the HTML in body. The artifact type is immutable after creation.",
    },
    {
      question: "Why does GitHub return 422 for my artifact file name?",
      answer:
        "GitHub artifact identifiers can be up to 231 characters, may contain only letters, numbers, combining marks, spaces, periods, hyphens, and underscores, must start and end with a letter, number, or combining mark, and cannot be digits only. This builder checks those rules for the base name and keeps it to 226 characters so the .html suffix still fits.",
    },
    {
      question: "Does the generated HTML report load anything from the network?",
      answer:
        "No. The report has inline CSS and a static inline script only, with no external fonts, scripts, images, or analytics. All benchmark names, diff paths, and diff lines are HTML-escaped before they are written into the page, so a patch containing script tags cannot inject code into the report.",
    },
    {
      question: "Can I share the report settings without sharing my data?",
      answer:
        "Yes. The Share button writes only report settings, such as the title, repository, PR number, threshold, and theme, into the URL hash. Benchmark values and diff contents never go into the hash, so you can send the settings to a teammate without exposing code or performance numbers.",
    },
  ],
  datePublished: "2026-12-17",
  supportsEmbed: true,
};
