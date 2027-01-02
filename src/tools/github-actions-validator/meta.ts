import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "github-actions-validator",
  name: "GitHub Actions Workflow Validator",
  category: "developer",
  tagline:
    "Check workflow YAML syntax, triggers, jobs, needs graphs, expressions, runner labels, and cron schedules with line-by-line fixes before you push.",
  description:
    "Validate GitHub Actions workflow YAML syntax, triggers, jobs, needs, expressions, runners, and cron schedules with line and column fixes.",
  keywords: [
    "validate github actions workflow yaml online",
    "github actions yaml syntax error checker",
    "github actions workflow validator",
    "github actions yaml indentation error",
    "github actions cron expression validator",
    "github actions needs cycle check",
    "github actions workflow_dispatch inputs validation",
    "github actions runner label check",
  ],
  relatedSlugs: ["github-app-oidc-migrator", "ci-log-exfil-auditor", "yaml-frontmatter-to-json"],
  execution: "local",
  privacyNote:
    "Workflow YAML, env values, and step commands are parsed and checked in this browser tab; nothing is uploaded, and Share writes the workflow into the URL hash after the #.",
  howItWorks: [
    "Paste a .github/workflows/*.yml file or open one from disk. The parser builds a line and column location for every key, list item, and value as it reads the YAML subset GitHub Actions accepts.",
    "Structural checks catch tabs used for indentation, duplicate keys, unclosed quotes, plain values containing ': ', leading '!' or '&' tags, unsupported anchors and aliases, and messages with a caret column.",
    "Semantic checks then validate triggers and event filters, five-field POSIX cron schedules, permissions scopes, job keys, reusable workflow references, action refs missing @ref, needs existence and cycles, matrix expansion, runner labels, and ${{ }} balance.",
    "Review the errors and warnings with line references, click an issue to jump the caret to it, and copy the plain-text report or share the workflow through the URL hash.",
  ],
  faqs: [
    {
      question:
        "Why does my GitHub Actions YAML throw a syntax error when the file looks fine in my editor?",
      answer:
        "The four most common causes are tabs used for indentation, a plain value containing a colon followed by a space (for example run: echo Hello: world instead of a quoted string or a run: | block scalar), a value starting with ! such as if: !cancelled() which YAML reads as a tag, and duplicate sibling keys. Editors often highlight loosely or auto-convert tabs, while GitHub's YAML parser rejects tabs in indentation and treats an unquoted colon-space as a mapping separator. This validator reports each syntax error with the line, the exact column, and a concrete fix.",
    },
    {
      question: "What does this validator check beyond YAML syntax in a GitHub Actions workflow?",
      answer:
        "After parsing, it checks the workflow mapping for required on: and jobs: keys, valid event names, conflicting branches/paths/tags filters, five-field cron schedules with a five-minute frequency warning, permissions scopes and levels, job IDs and allowed job keys, reusable workflow call forms, runs-on labels including retired images, steps that set both uses and run, action references missing @ref or pinned to @main, duplicate step IDs, balanced ${{ }} expressions, strategy matrix sizes, and needs references including circular dependencies. Each finding carries a line and column when the key exists in the source.",
    },
    {
      question: "Why do some tools read on: as true in my workflow file?",
      answer:
        'In YAML 1.1, unquoted on and off are boolean values, so some generic YAML parsers (including older PyYAML loaders) load the key as true. GitHub Actions uses a YAML 1.2-style parser that keeps on as the string key, which is why every workflow uses on: without quotes. If another script in your pipeline parses the same file, it should read the raw mapping or quote the key as "on":; this validator keeps on as a string so it checks the trigger block the way GitHub runs it.',
    },
    {
      question: "Does the validator catch needs cycles and unknown job names?",
      answer:
        "Yes. It checks that every needs entry matches a job ID defined in the same jobs mapping, flags a job that lists itself, warns on duplicate needs entries, and runs a topological sort over the dependency graph so circular chains such as a -> c -> b -> a are reported once with the cycle path and the line of the job that closes it. Self-hosted runner labels produce a warning rather than an error because custom labels are valid, while retired GitHub-hosted images such as ubuntu-20.04 are called out by name.",
    },
    {
      question: "Is my workflow YAML uploaded to a server when I validate it?",
      answer:
        "No. The YAML parser, cron checker, and semantic rules all run as pure TypeScript in this browser tab, so workflow files, environment values, and step commands are not sent anywhere. The Share button compresses the current editor contents into the URL hash after the # symbol so it stays in your browser; avoid sharing a link that contains values you consider sensitive.",
    },
  ],
  datePublished: "2026-12-26",
  supportsEmbed: true,
};
