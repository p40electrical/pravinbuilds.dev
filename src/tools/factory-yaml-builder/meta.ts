import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "factory-yaml-builder",
  name: "Factory YAML Builder",
  category: "developer",
  tagline:
    "Build and validate a Warp Open Factory factory.yaml with blueprint stages, approval gates, and exact error paths.",
  description:
    "Generate and validate a Warp Open Factory factory.yaml with blueprint stages, approval gates, transitions, and exact error paths.",
  keywords: [
    "open factory spec factory.yaml generator validator",
    "warp factory yaml",
    "factory.yaml approval gates",
    "open factory blueprint",
    "warp factories config",
    "factory yaml validator",
  ],
  relatedSlugs: ["yaml-frontmatter-to-json", "json-formatter", "json-to-zod"],
  execution: "local",
  privacyNote:
    "The factory.yaml text is generated, parsed, and validated in this tab; no spec, repository name, or prompt is uploaded.",
  howItWorks: [
    "Use Builder to fill in the factory name, repository, worker defaults, and blueprint stages. Each stage can declare an approval gate and one or more transitions.",
    "Switch to Validate YAML to paste an existing factory.yaml. The validator checks required fields, unknown keys, stage names, transitions, gate fields, reachability, and nested-scope containment.",
    "Review the findings and companion file list, then copy or download the generated factory.yaml. The tool validates both Open Factory Spec 0.2.0 and Warp Factories v1alpha1.",
  ],
  faqs: [
    {
      question: "What is Warp's Open Factory Spec and what goes in factory.yaml?",
      answer:
        "The Open Factory Spec is a declarative file format for a software factory. Its root file, factory.yaml, declares schemaVersion, name, repositories, and workerDefaults, plus optional secrets, MCP servers, hooks, networkPolicy, integrations, and a blueprint workflow. Supporting files under workers/, stages/, runners/, and automations/ hold the prompts and runtime settings. This tool validates the root document and lists the companion files you still need to add.",
    },
    {
      question: "How do approval gates work in a factory.yaml blueprint?",
      answer:
        "Add a gates mapping to a stage. Each gate needs a prompt and an outputs string that names the accepted answers, and it can include an optional when condition. The stage pauses until a person replies in that vocabulary, and the stage's outgoing transitions can reference the gate answer in their when conditions. A gate without prompt or outputs is rejected by the validator.",
    },
    {
      question: "Why does validation say end must be reachable from start?",
      answer:
        "Every blueprint scope must be able to finish. The validator follows start.to and each stage's to edges inside the scope and fails when no path reaches end. Add a transition to end, fix a misspelled stage name, or connect a disconnected stage. Cycles are allowed because review loops are normal; unreachable end is not.",
    },
    {
      question: "What is the difference between schemaVersion 0.2.0 and v1alpha1?",
      answer:
        "0.2.0 is the Open Factory Spec repository revision. It requires workerDefaults and uses lowercase code forge examples such as github. v1alpha1 is the Warp Factories runtime schema. It requires workerDefaults or the legacy agentDefaults and uses uppercase codeForges values such as GITHUB. This tool detects the declared version and applies the matching rules.",
    },
    {
      question: "Does a valid factory.yaml guarantee the factory will run?",
      answer:
        "No. The validator checks single-file schema rules and blueprint graph rules. It cannot see workers/<name>/worker.md, runners/, secrets, or runtime support. A factory also needs exactly one worker with workerRole: FOREMAN, and any prompt file referenced by a stage must exist. The companion files list shows the files to add next.",
    },
  ],
  datePublished: "2026-12-16",
  supportsEmbed: true,
};
