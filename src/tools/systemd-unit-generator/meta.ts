import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "systemd-unit-generator",
  name: "Systemd Service Unit File Generator",
  category: "developer",
  tagline:
    "Turn a shell command into a systemd .service unit file with escaped ExecStart, restart policy, non-root user, EnvironmentFile, and hardening directives.",
  description:
    "Turn a command into a systemd .service unit with Restart=, User, EnvironmentFile, and hardening directives. Flags shell syntax errors. Runs in your browser.",
  keywords: [
    "generate linux systemd service unit file online",
    "convert systemd service command to unit file",
    "systemd service file generator",
    "run node app as systemd service",
    "systemd unit file restart on failure",
    "harden systemd service non root user",
    "systemd execstart escaping",
    "systemd environmentfile generator",
  ],
  relatedSlugs: ["docker-run-to-compose", "json-formatter", "har-to-curl"],
  execution: "local",
  privacyNote:
    "The command, environment values, and unit options you enter are parsed and turned into a unit file in this browser tab; nothing is uploaded, and share links keep state in the URL hash only.",
  howItWorks: [
    "Paste the command you would run in a terminal, including leading KEY=value assignments, a `sudo` prefix, `cd /path &&`, and backslash line continuations, or click Load Example.",
    "Set the service name, user, working directory, restart policy, Type, EnvironmentFile, MemoryMax, and the hardening profile. The ExecStart line is escaped for systemd: quotes for spaces, `%%` for percent signs, and `$$` for dollar signs.",
    "Review the warnings (root user, literal secrets, PATH lookup, ProtectHome conflicts, oneshot with Restart=always) and the install commands, then copy the unit to /etc/systemd/system/<name>.service and run systemctl daemon-reload.",
  ],
  faqs: [
    {
      question: "How do I convert a command into a systemd service file?",
      answer:
        "Paste the command into the generator and copy the generated unit to /etc/systemd/system/<name>.service. The first word becomes ExecStart, leading KEY=value assignments move to Environment= lines, and a leading `cd /path &&` moves to WorkingDirectory=. Then run `sudo systemctl daemon-reload` and `sudo systemctl enable --now <name>.service`.",
    },
    {
      question: "Why does the generator reject &&, pipes, and redirection in my command?",
      answer:
        "systemd starts ExecStart directly with execve, not through a shell, so &&, ||, |, ;, >, <, and command substitution are not evaluated there. The generator stops at the first shell operator and reports its line and column instead of writing an ExecStart line that would pass the operator as a literal argument. Put the folder in WorkingDirectory, move setup steps into a script or ExecStartPre=, and use StandardOutput= for log redirection.",
    },
    {
      question: "Why does ExecStart show $$ for dollar signs and %% for percent signs?",
      answer:
        "systemd expands % specifiers in unit files and expands $VAR inside ExecStart= from Environment= values, so the generator doubles both characters to pass them literally. If you want systemd to substitute a variable, edit the unit and write $VARIABLE yourself. Environment= values keep a literal $, so only % is doubled there.",
    },
    {
      question: "Is it safe to put API keys or passwords in Environment= lines?",
      answer:
        "No. Environment= values are stored in plain text in the unit file, which every local user can read. The generator warns when a key name looks like a secret and recommends EnvironmentFile=/etc/<name>/env owned by root with chmod 600, because systemd reads that file as root before dropping to User=. Move the literal value there and remove it from the command and from the extra environment box.",
    },
    {
      question: "Does the tool upload my command or environment values?",
      answer:
        "No. Parsing, escaping, and unit generation run in this browser tab, so the command and environment values are never sent to a server. Share links keep state in the URL hash fragment, which is not sent to the server either. The generated unit still contains any literal environment values, so keep secrets out of the unit file and out of shared links.",
    },
  ],
  datePublished: "2026-12-28",
  supportsEmbed: true,
};
