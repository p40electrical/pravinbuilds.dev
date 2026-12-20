import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "copilot-cloud-dotfiles-scaffolder",
  name: "Copilot Cloud Dotfiles Scaffolder",
  category: "developer",
  tagline:
    "Scaffold a GitHub Copilot Cloud dotfiles repo in your browser: .copilot instructions, skills, agents, lint checks, and gh commands.",
  description:
    "Scaffold a GitHub Copilot Cloud dotfiles repo in your browser: build the .copilot ZIP, lint secrets and local paths, and copy gh repo create --private commands.",
  keywords: [
    "github copilot cloud dotfiles",
    ".copilot folder structure generator",
    "copilot cloud skills and custom agents",
    "copilot dotfiles repository setup",
    "copilot-instructions.md generator",
    "gh repo create private dotfiles",
    "copilot custom agent generator",
    "copilot cloud dotfiles zip",
  ],
  relatedSlugs: ["skill-md-auditor", "yaml-frontmatter-to-json", "json-formatter"],
  execution: "local",
  privacyNote:
    "The repository settings, instructions, skills, and agents you type stay in this browser tab; the ZIP is assembled in memory and nothing is uploaded.",
  howItWorks: [
    "Enter the GitHub owner and repository name, then fill in copilot-instructions.md, skills, and custom agents. Each skill becomes skills/<name>/SKILL.md and each agent becomes agents/<name>.agent.md inside a root .copilot folder.",
    "The linter checks file names, required frontmatter, duplicate names, common secret patterns, local absolute paths, and install-script references. It reports line and column positions and blocks the ZIP when a secret or structural error is present.",
    "Review the file tree and bundle preview, copy the gh repo create --private setup commands, and download the ZIP to unzip at your dotfiles repository root.",
  ],
  faqs: [
    {
      question: "What folder structure does GitHub Copilot Cloud read from my dotfiles repository?",
      answer:
        "Copilot Cloud reads a .copilot directory at the root of your dotfiles repository. Inside it, personal instructions live at .copilot/copilot-instructions.md, personal skills at .copilot/skills/SKILL-NAME/SKILL.md, and personal custom agents at .copilot/agents/AGENT-NAME.agent.md. If the repository has no root .copilot directory, Copilot does not install its dotfiles. The file formats match the personal customizations used by GitHub Copilot CLI under ~/.copilot.",
    },
    {
      question: "Why do my dotfiles not apply to Copilot sessions on GitHub Actions?",
      answer:
        "Dotfiles personalization works only in cloud sandboxes. Sessions that run on GitHub Actions do not apply dotfiles, so setup steps in copilot-setup-steps.yml, larger runners, and Actions-based sessions are separate. Start or resume a session in a cloud sandbox and choose Cloud, not Actions. Changes to the dotfiles repository take effect the next time a sandbox is created or resumed, not in a sandbox that is already running.",
    },
    {
      question: "Are my Codespaces dotfiles settings shared with Copilot Cloud?",
      answer:
        "Yes. Copilot uses the same dotfiles repository setting as GitHub Codespaces. You can enable dotfiles and select the repository in your personal Copilot > Cloud settings or in your Codespaces settings. Both pages share one selection, so changing it in either place changes the repository used for both. You do not need to create a codespace to use dotfiles with Copilot.",
    },
    {
      question: "Does Copilot run install.sh or bootstrap.sh from my dotfiles repository?",
      answer:
        "No. Unlike GitHub Codespaces, Copilot does not run dotfiles installation scripts such as install.sh or bootstrap.sh. Put the customization files directly under .copilot. Also note that when a root .copilot directory exists, Copilot copies the entire repository's contents into the sandbox home directory, not just .copilot, so keep unrelated files and secrets out of that repository.",
    },
    {
      question: "Does this scaffolder upload my instructions, skills, or secrets?",
      answer:
        "No. Validation, lint scanning, and ZIP assembly run in this browser tab, and nothing is sent to a server. The lint checks still block common credential patterns because a dotfiles repository is often public or shared. Never paste a live secret into the tool or commit one to your dotfiles repository; rotate any key that was ever pushed.",
    },
  ],
  datePublished: "2026-12-19",
  supportsEmbed: true,
};
