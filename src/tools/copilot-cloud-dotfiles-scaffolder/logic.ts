/**
 * Pure logic for scaffolding and linting GitHub Copilot Cloud dotfiles.
 *
 * No React, DOM, or network imports. The same code runs in the browser tab,
 * Vitest, and the MCP adapter. ZIP files are assembled in memory with the
 * standard STORE method so no compression dependency is needed.
 */

export const TOOL_SLUG = "copilot-cloud-dotfiles-scaffolder";
export const MAX_INPUT_BYTES = 131_072;
export const MAX_SKILLS = 30;
export const MAX_AGENTS = 30;
export const MAX_INSTRUCTIONS_CHARS = 20_000;
export const MAX_BODY_CHARS = 20_000;
export const MAX_DESCRIPTION_CHARS = 1_024;
export const MAX_NAME_CHARS = 64;
export const MAX_TOOLS = 30;
export const MAX_FINDINGS = 200;

export const SETTINGS_URL = "https://github.com/settings/copilot/coding_agent";
export const CUSTOMIZE_URL = "https://github.com/copilot/customize?tab=installed";
export const DOCS_URL =
  "https://docs.github.com/en/copilot/how-tos/copilot-on-github/customize-copilot/customize-cloud-agent/personalize-cloud-sessions";
export const CHANGELOG_URL =
  "https://github.blog/changelog/2026-12-17-sync-your-copilot-customizations-to-the-cloud-with-dotfiles/";

export interface SkillInput {
  name: string;
  description: string;
  body?: string;
}

export interface AgentInput {
  name: string;
  description: string;
  /** Optional tool allowlist. Accepts an array or a comma-separated string. Empty means all tools. */
  tools?: string | string[];
  body?: string;
}

export interface ScaffoldInput {
  owner: string;
  repo: string;
  branch?: string;
  instructions?: string;
  skills?: SkillInput[];
  agents?: AgentInput[];
}

export type FindingSeverity = "error" | "warning";

export interface LintFinding {
  severity: FindingSeverity;
  rule: string;
  file: string;
  line?: number;
  column?: number;
  message: string;
  fix?: string;
}

export interface GeneratedFile {
  path: string;
  content: string;
  bytes: number;
}

export interface ScaffoldCounts {
  errors: number;
  warnings: number;
  files: number;
  bytes: number;
  skills: number;
  agents: number;
  zipBytes: number;
}

export interface ScaffoldSuccess {
  ok: true;
  owner: string;
  repo: string;
  branch: string;
  repository: string;
  files: GeneratedFile[];
  zip: Uint8Array;
  zipBase64: string;
  zipFileName: string;
  tree: string;
  bundlePreview: string;
  commands: string;
  lintReport: string;
  findings: LintFinding[];
  counts: ScaffoldCounts;
}

export interface ScaffoldFailure {
  ok: false;
  error: string;
  findings: LintFinding[];
  lintReport: string;
  counts: ScaffoldCounts;
}

export type ScaffoldResult = ScaffoldSuccess | ScaffoldFailure;

export interface GotchaNote {
  title: string;
  detail: string;
}

export const GOTCHA_NOTES: GotchaNote[] = [
  {
    title: "Cloud sandboxes only",
    detail:
      "Dotfiles personalization works in cloud sandbox sessions, not in sessions that run on GitHub Actions. Choose Cloud, not Actions, when you start a session.",
  },
  {
    title: "Shared with Codespaces",
    detail:
      "Copilot uses the same dotfiles repository setting as GitHub Codespaces. Changing it in either settings page changes it for both.",
  },
  {
    title: "Whole repository is copied",
    detail:
      "When the repository has a root .copilot directory, Copilot copies the entire repository into the sandbox home directory, not only the .copilot folder. Keep unrelated files out.",
  },
  {
    title: "No install scripts",
    detail:
      "Copilot does not run dotfiles installation scripts such as install.sh or bootstrap.sh. Include the customization files directly in .copilot.",
  },
];

export const SAMPLE_INPUT: ScaffoldInput = {
  owner: "octocat",
  repo: "copilot-dotfiles",
  branch: "main",
  instructions: `# Personal instructions

- Keep answers short and direct.
- Prefer TypeScript examples unless the repository uses another language.
- Show the exact command you ran and its result.
- Do not commit generated files unless the task asks for them.`,
  skills: [
    {
      name: "release-notes",
      description:
        "Draft release notes from merged pull requests and commits. Use when asked to prepare a changelog or release notes.",
      body: `## Steps

1. Read merged pull requests since the last release tag.
2. Group changes into Added, Changed, Fixed, and Security.
3. Link each item to its pull request.
4. Put breaking changes at the top with migration steps.`,
    },
  ],
  agents: [
    {
      name: "reviewer",
      description:
        "Reviews a change for bugs, missing tests, and risky behavior. Use when asked for a code review or before opening a pull request.",
      tools: "",
      body: `Review the requested change and report findings in this order:

1. Correctness bugs and data loss risks.
2. Missing or weak tests.
3. Security and secret handling.
4. Readability issues that block maintenance.

Cite file paths and line numbers. Do not edit files unless the user asks for fixes.`,
    },
  ],
};

export function createSampleInput(): ScaffoldInput {
  return {
    owner: SAMPLE_INPUT.owner,
    repo: SAMPLE_INPUT.repo,
    branch: SAMPLE_INPUT.branch,
    instructions: SAMPLE_INPUT.instructions,
    skills: (SAMPLE_INPUT.skills ?? []).map((skill) => ({ ...skill })),
    agents: (SAMPLE_INPUT.agents ?? []).map((agent) => ({
      ...agent,
      tools: Array.isArray(agent.tools) ? [...agent.tools] : agent.tools,
    })),
  };
}

const OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const REPO_RE = /^[A-Za-z0-9._-]{1,100}$/;
const NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const BRANCH_RE = /^[A-Za-z0-9._/-]+$/;
const TOOL_TOKEN_RE = /^[A-Za-z0-9_*.:-]+$/;

const encoder = new TextEncoder();

export function utf8Bytes(value: string): number {
  return encoder.encode(value).length;
}

function normalizeText(value: string | undefined): string {
  return (value ?? "").replace(/\r\n?/g, "\n").trim();
}

function normalizeDescription(value: string | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

function lineColumnAt(text: string, index: number): { line: number; column: number } {
  const clamped = Math.max(0, Math.min(index, text.length));
  let line = 1;
  let lineStart = 0;
  for (let i = 0; i < clamped; i += 1) {
    if (text.charCodeAt(i) === 10) {
      line += 1;
      lineStart = i + 1;
    }
  }
  return { line, column: clamped - lineStart + 1 };
}

function collapseSnippet(value: string, max = 80): string {
  const cleaned = value.replace(/\s+/g, " ").trim();
  return cleaned.length <= max ? cleaned : `${cleaned.slice(0, max - 1)}…`;
}

function isPlaceholder(value: string): boolean {
  const lower = value.toLowerCase();
  if (
    lower.startsWith("your") ||
    lower.startsWith("example") ||
    lower.startsWith("placeholder") ||
    lower.startsWith("changeme") ||
    lower.startsWith("change-me") ||
    lower.startsWith("replace") ||
    lower.startsWith("dummy") ||
    lower.startsWith("sample") ||
    lower.startsWith("xxx") ||
    lower.startsWith("...") ||
    lower.startsWith("{{") ||
    lower.startsWith("${")
  ) {
    return true;
  }
  return value.includes("<") || value.includes("YOUR_");
}

interface LeakRule {
  rule: string;
  label: string;
  pattern: string;
  flags: string;
  /** Index of the capture that holds the matched value, or 0 for the whole match. */
  valueGroup: number;
}

const LEAK_RULES: LeakRule[] = [
  {
    rule: "github-token",
    label: "GitHub token",
    pattern: "\\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\\b",
    flags: "g",
    valueGroup: 0,
  },
  {
    rule: "provider-api-key",
    label: "API key (OpenAI, Anthropic, or similar)",
    pattern: "\\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{20,}\\b",
    flags: "g",
    valueGroup: 0,
  },
  {
    rule: "aws-access-key",
    label: "AWS access key ID",
    pattern: "\\b(?:AKIA|ASIA)[0-9A-Z]{16}\\b",
    flags: "g",
    valueGroup: 0,
  },
  {
    rule: "slack-token",
    label: "Slack token",
    pattern: "\\bxox[baprs]-[A-Za-z0-9-]{10,}\\b",
    flags: "g",
    valueGroup: 0,
  },
  {
    rule: "google-api-key",
    label: "Google API key",
    pattern: "\\bAIza[0-9A-Za-z_-]{35}\\b",
    flags: "g",
    valueGroup: 0,
  },
  {
    rule: "private-key-block",
    label: "Private key block",
    pattern: "-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----",
    flags: "g",
    valueGroup: 0,
  },
  {
    rule: "bearer-token",
    label: "Bearer token",
    pattern: "\\bBearer\\s+([A-Za-z0-9._~+/=-]{20,})",
    flags: "g",
    valueGroup: 1,
  },
  {
    rule: "credential-assignment",
    label: "Hardcoded credential assignment",
    pattern:
      "\\b(?:password|passwd|secret|token|api[_-]?key|access[_-]?key|client[_-]?secret)\\s*[:=]\\s*[\"']?([A-Za-z0-9_\\-./+=]{12,})",
    flags: "gi",
    valueGroup: 1,
  },
];

interface PathRule {
  rule: string;
  pattern: string;
  flags: string;
  valueGroup: number;
  message: (snippet: string) => string;
  fix: string;
}

const LOCAL_PATH_RULES: PathRule[] = [
  {
    rule: "local-path-macos",
    pattern: "\\/Users\\/[A-Za-z0-9._-]+\\/",
    flags: "g",
    valueGroup: 0,
    message: (snippet) =>
      `Local macOS path "${snippet}" will not exist in the cloud sandbox. Use a repository-relative path or a path inside the skill directory.`,
    fix: "Replace the absolute path with a path relative to the repository or the skill directory.",
  },
  {
    rule: "local-path-linux",
    pattern: "\\/home\\/[A-Za-z0-9._-]+\\/",
    flags: "g",
    valueGroup: 0,
    message: (snippet) =>
      `Local Linux path "${snippet}" will not exist in the cloud sandbox. Use a repository-relative path or a path inside the skill directory.`,
    fix: "Replace the absolute path with a path relative to the repository or the skill directory.",
  },
  {
    rule: "local-path-windows",
    pattern: "[A-Za-z]:\\\\Users\\\\[^\\\\\\s\"'`]+\\\\",
    flags: "g",
    valueGroup: 0,
    message: (snippet) =>
      `Local Windows path "${snippet}" will not exist in the cloud sandbox. Use a repository-relative path or a path inside the skill directory.`,
    fix: "Replace the absolute path with a path relative to the repository or the skill directory.",
  },
  {
    rule: "home-relative-path",
    pattern: "~\\/[A-Za-z0-9._-][^\\s\"'`)]*",
    flags: "g",
    valueGroup: 0,
    message: (snippet) =>
      `Home-relative path "${snippet}" depends on the sandbox home directory. Prefer a repository-relative path or a skill-relative path.`,
    fix: "Use a path relative to the repository or the skill directory, or confirm the file exists under ~/.copilot in the sandbox.",
  },
  {
    rule: "file-url",
    pattern: "\\bfile:\\/\\/[^\\s\"'`<>)]+",
    flags: "gi",
    valueGroup: 0,
    message: (snippet) =>
      `Local file URL "${snippet}" cannot be resolved inside the cloud sandbox.`,
    fix: "Reference a file in the repository or skill directory instead of a local file URL.",
  },
];

const INSTALL_SCRIPT_RE = /\b(?:install|bootstrap|setup)\.sh\b/gi;

function addUniqueFinding(findings: LintFinding[], finding: LintFinding): void {
  if (findings.length >= MAX_FINDINGS) return;
  const key = `${finding.rule}|${finding.file}|${finding.line ?? 0}|${finding.column ?? 0}`;
  if (
    findings.some(
      (item) => `${item.rule}|${item.file}|${item.line ?? 0}|${item.column ?? 0}` === key,
    )
  ) {
    return;
  }
  findings.push(finding);
}

function scanFileForLint(path: string, content: string, findings: LintFinding[]): void {
  for (const rule of LEAK_RULES) {
    const re = new RegExp(rule.pattern, rule.flags);
    for (const match of content.matchAll(re)) {
      const value = match[rule.valueGroup] ?? match[0];
      if (isPlaceholder(value)) continue;
      const index = match.index ?? 0;
      const { line, column } = lineColumnAt(content, index);
      addUniqueFinding(findings, {
        severity: "error",
        rule: rule.rule,
        file: path,
        line,
        column,
        message: `${rule.label} found. Remove the credential before committing; rotate it if it was ever pushed.`,
        fix: "Delete the secret and load credentials from the sandbox environment instead. Lint reports never print the matched value.",
      });
    }
  }

  for (const rule of LOCAL_PATH_RULES) {
    const re = new RegExp(rule.pattern, rule.flags);
    for (const match of content.matchAll(re)) {
      const snippet = collapseSnippet(match[rule.valueGroup] ?? match[0]);
      if (!snippet) continue;
      const index = match.index ?? 0;
      const { line, column } = lineColumnAt(content, index);
      addUniqueFinding(findings, {
        severity: "warning",
        rule: rule.rule,
        file: path,
        line,
        column,
        message: rule.message(snippet),
        fix: rule.fix,
      });
    }
  }

  {
    const re = new RegExp(INSTALL_SCRIPT_RE.source, INSTALL_SCRIPT_RE.flags);
    for (const match of content.matchAll(re)) {
      const index = match.index ?? 0;
      const { line, column } = lineColumnAt(content, index);
      addUniqueFinding(findings, {
        severity: "warning",
        rule: "install-script-reference",
        file: path,
        line,
        column,
        message: `Reference to "${match[0]}". Copilot does not run dotfiles install scripts, so this step will not run.`,
        fix: "Include the files directly under .copilot instead of relying on an install or bootstrap script.",
      });
    }
  }
}

function yamlQuote(value: string): string {
  return JSON.stringify(value);
}

function normalizeTools(raw: string | string[] | undefined): string[] {
  const parts = Array.isArray(raw) ? raw : (raw ?? "").split(/[,\n]/);
  const tools: string[] = [];
  for (const part of parts) {
    const token = part.trim();
    if (!token) continue;
    if (!tools.includes(token)) tools.push(token);
  }
  return tools;
}

function buildSkillContent(name: string, description: string, body: string): string {
  const header = [
    "---",
    `name: ${yamlQuote(name)}`,
    `description: ${yamlQuote(description)}`,
    "---",
  ];
  return `${header.join("\n")}\n${body ? `\n${body}\n` : ""}`;
}

function buildAgentContent(
  name: string,
  description: string,
  tools: string[],
  body: string,
): string {
  const header = ["---", `name: ${yamlQuote(name)}`, `description: ${yamlQuote(description)}`];
  if (tools.length > 0) {
    header.push(`tools: [${tools.map((tool) => yamlQuote(tool)).join(", ")}]`);
  }
  header.push("---");
  return `${header.join("\n")}\n${body ? `\n${body}\n` : ""}`;
}

function buildInstructionsContent(instructions: string): string {
  return `${instructions}\n`;
}

interface TreeNode {
  name: string;
  isDir: boolean;
  children: Map<string, TreeNode>;
}

function buildTree(files: GeneratedFile[], rootName: string): string {
  const root: TreeNode = { name: rootName, isDir: true, children: new Map() };
  for (const file of files) {
    const parts = file.path.split("/").filter(Boolean);
    let node = root;
    parts.forEach((part, index) => {
      const isDir = index < parts.length - 1;
      let child = node.children.get(part);
      if (!child) {
        child = { name: part, isDir, children: new Map() };
        node.children.set(part, child);
      }
      node = child;
    });
  }

  const lines: string[] = [root.name];
  const renderChildren = (node: TreeNode, prefix: string) => {
    const entries = [...node.children.values()].sort((a, b) => {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    entries.forEach((entry, index) => {
      const last = index === entries.length - 1;
      lines.push(`${prefix}${last ? "└── " : "├── "}${entry.name}${entry.isDir ? "/" : ""}`);
      if (entry.isDir) {
        renderChildren(entry, `${prefix}${last ? "    " : "│   "}`);
      }
    });
  };
  renderChildren(root, "");
  return lines.join("\n");
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} kB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

export function buildCommands(owner: string, repo: string, branch: string): string {
  const repository = `${owner}/${repo}`;
  const zipName = `${repo}.zip`;
  return [
    `# 1. Create the private dotfiles repository (skip if it already exists)`,
    `gh repo create ${repository} --private --disable-issues --disable-wiki`,
    ``,
    `# 2. Clone it and move into the repository root`,
    `gh repo clone ${repository}`,
    `cd ${repo}`,
    ``,
    `# 3. Unzip the scaffold into the repository root (creates .copilot/)`,
    `unzip ~/Downloads/${zipName} -d .`,
    `# Windows PowerShell: Expand-Archive .\\${zipName} -DestinationPath .`,
    ``,
    `# 4. Commit only .copilot and push the default branch`,
    `git add .copilot`,
    `git commit -m "Add Copilot Cloud dotfiles"`,
    `git branch -M ${branch}`,
    `git push -u origin ${branch}`,
    ``,
    `# 5. Enable dotfiles for Copilot Cloud (shared with Codespaces)`,
    `# Open ${SETTINGS_URL}`,
    `# Select ${repository} and turn on "Sync your customizations to the cloud".`,
    `# Then start or resume a cloud sandbox session and check ${CUSTOMIZE_URL}`,
    ``,
    `# Existing repository instead of step 1-2:`,
    `cd path/to/${repo}`,
    `unzip ~/Downloads/${zipName} -d .`,
    `git add .copilot && git commit -m "Add Copilot Cloud dotfiles" && git push`,
  ].join("\n");
}

export function buildLintReport(findings: LintFinding[], counts: ScaffoldCounts): string {
  const lines: string[] = [];
  const errorLabel = plural(counts.errors, "error");
  const warningLabel = plural(counts.warnings, "warning");
  const fileLabel = plural(counts.files, "file");
  lines.push("Copilot Cloud dotfiles lint report");
  lines.push(`${errorLabel} | ${warningLabel} | ${fileLabel} | ${formatBytes(counts.bytes)}`);
  if (findings.length === 0) {
    lines.push("");
    lines.push("No lint findings. The bundle is ready to commit.");
    return lines.join("\n");
  }
  lines.push("");
  for (const finding of findings) {
    const location =
      finding.line !== undefined
        ? `${finding.file}:${finding.line}${finding.column !== undefined ? `:${finding.column}` : ""}`
        : finding.file;
    lines.push(`${finding.severity === "error" ? "ERROR" : "WARN "}  ${finding.rule}  ${location}`);
    lines.push(`  ${finding.message}`);
    if (finding.fix) lines.push(`  Fix: ${finding.fix}`);
  }
  if (counts.errors > 0) {
    lines.push("");
    lines.push("Blocking errors must be fixed before the ZIP can be downloaded.");
  }
  return lines.join("\n");
}

export function buildBundlePreview(repo: string, tree: string, files: GeneratedFile[]): string {
  const totalBytes = files.reduce((sum, file) => sum + file.bytes, 0);
  const lines: string[] = [
    `${repo}.zip - ${plural(files.length, "file")}, ${formatBytes(totalBytes)}`,
    "",
    tree,
  ];
  for (const file of files) {
    lines.push("");
    lines.push(`===== ${file.path} =====`);
    lines.push(file.content.replace(/\n$/, ""));
  }
  return lines.join("\n");
}

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc ^= bytes[i];
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function bytesToBase64(bytes: Uint8Array): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += alphabet[a >> 2];
    out += alphabet[((a & 3) << 4) | (b >> 4)];
    out += i + 1 < bytes.length ? alphabet[((b & 15) << 2) | (c >> 6)] : "=";
    out += i + 2 < bytes.length ? alphabet[c & 63] : "=";
  }
  return out;
}

function writeU16(view: DataView, offset: number, value: number): void {
  view.setUint16(offset, value & 0xffff, true);
}

function writeU32(view: DataView, offset: number, value: number): void {
  view.setUint32(offset, value >>> 0, true);
}

/**
 * Minimal deterministic ZIP writer using STORE (no compression) and UTF-8 names.
 * The fixed DOS timestamp keeps the output identical for identical input.
 */
export function buildZip(files: Array<{ path: string; content: string }>): Uint8Array {
  const zipTime = 0;
  const zipDate = ((2026 - 1980) << 9) | (1 << 5) | 1;
  const entries = files.map((file) => {
    const nameBytes = encoder.encode(file.path);
    const dataBytes = encoder.encode(file.content);
    return {
      path: file.path,
      nameBytes,
      dataBytes,
      crc: crc32(dataBytes),
      offset: 0,
    };
  });

  let localSize = 0;
  for (const entry of entries) {
    localSize += 30 + entry.nameBytes.length + entry.dataBytes.length;
  }
  let centralSize = 0;
  for (const entry of entries) {
    centralSize += 46 + entry.nameBytes.length;
  }
  const totalSize = localSize + centralSize + 22;
  const output = new Uint8Array(totalSize);
  const view = new DataView(output.buffer);
  let offset = 0;

  for (const entry of entries) {
    entry.offset = offset;
    writeU32(view, offset, 0x04034b50);
    writeU16(view, offset + 4, 20);
    writeU16(view, offset + 6, 0x0800);
    writeU16(view, offset + 8, 0);
    writeU16(view, offset + 10, zipTime);
    writeU16(view, offset + 12, zipDate);
    writeU32(view, offset + 14, entry.crc);
    writeU32(view, offset + 18, entry.dataBytes.length);
    writeU32(view, offset + 22, entry.dataBytes.length);
    writeU16(view, offset + 26, entry.nameBytes.length);
    writeU16(view, offset + 28, 0);
    output.set(entry.nameBytes, offset + 30);
    output.set(entry.dataBytes, offset + 30 + entry.nameBytes.length);
    offset += 30 + entry.nameBytes.length + entry.dataBytes.length;
  }

  const centralOffset = offset;
  for (const entry of entries) {
    writeU32(view, offset, 0x02014b50);
    writeU16(view, offset + 4, 0x0314);
    writeU16(view, offset + 6, 20);
    writeU16(view, offset + 8, 0x0800);
    writeU16(view, offset + 10, 0);
    writeU16(view, offset + 12, zipTime);
    writeU16(view, offset + 14, zipDate);
    writeU32(view, offset + 16, entry.crc);
    writeU32(view, offset + 20, entry.dataBytes.length);
    writeU32(view, offset + 24, entry.dataBytes.length);
    writeU16(view, offset + 28, entry.nameBytes.length);
    writeU16(view, offset + 30, 0);
    writeU16(view, offset + 32, 0);
    writeU16(view, offset + 34, 0);
    writeU16(view, offset + 36, 0);
    writeU32(view, offset + 38, 0o100644 << 16);
    writeU32(view, offset + 42, entry.offset);
    output.set(entry.nameBytes, offset + 46);
    offset += 46 + entry.nameBytes.length;
  }

  writeU32(view, offset, 0x06054b50);
  writeU16(view, offset + 4, 0);
  writeU16(view, offset + 6, 0);
  writeU16(view, offset + 8, entries.length);
  writeU16(view, offset + 10, entries.length);
  writeU32(view, offset + 12, offset - centralOffset);
  writeU32(view, offset + 16, centralOffset);
  writeU16(view, offset + 20, 0);
  return output;
}

function normalizeBranch(raw: string | undefined): { value: string; error?: string } {
  const branch = (raw ?? "main").trim();
  if (!branch) return { value: "", error: "Add a branch name, for example main." };
  if (branch.length > 100)
    return { value: branch, error: "Branch names must be 100 characters or fewer." };
  if (
    !BRANCH_RE.test(branch) ||
    branch.startsWith("-") ||
    branch.startsWith("/") ||
    branch.endsWith("/") ||
    branch.endsWith(".") ||
    branch.endsWith(".lock") ||
    branch.includes("..") ||
    branch.includes("//") ||
    branch.includes("@{")
  ) {
    return {
      value: branch,
      error:
        "Use a valid git branch name with letters, numbers, dots, slashes, or hyphens; do not use spaces, '..', '//', a leading '-', or a trailing '.' or '.lock'.",
    };
  }
  return { value: branch };
}

export function buildCopilotDotfiles(input: ScaffoldInput): ScaffoldResult {
  const owner = (input.owner ?? "").trim();
  const repo = (input.repo ?? "").trim();
  const branchResult = normalizeBranch(input.branch);
  const branch = branchResult.value || "main";
  const instructions = normalizeText(input.instructions);
  const rawSkills = Array.isArray(input.skills) ? input.skills : [];
  const rawAgents = Array.isArray(input.agents) ? input.agents : [];

  const totalInputBytes =
    utf8Bytes(owner) +
    utf8Bytes(repo) +
    utf8Bytes(branch) +
    utf8Bytes(instructions) +
    rawSkills.reduce(
      (sum, skill) =>
        sum +
        utf8Bytes(skill?.name ?? "") +
        utf8Bytes(skill?.description ?? "") +
        utf8Bytes(skill?.body ?? ""),
      0,
    ) +
    rawAgents.reduce((sum, agent) => {
      const tools = Array.isArray(agent?.tools) ? agent.tools.join(",") : (agent?.tools ?? "");
      return (
        sum +
        utf8Bytes(agent?.name ?? "") +
        utf8Bytes(agent?.description ?? "") +
        utf8Bytes(agent?.body ?? "") +
        utf8Bytes(tools)
      );
    }, 0);

  const findings: LintFinding[] = [];
  const files: GeneratedFile[] = [];

  const failTooLarge = (): ScaffoldFailure => {
    const finding: LintFinding = {
      severity: "error",
      rule: "input-too-large",
      file: "settings",
      message: `The scaffold content is ${totalInputBytes.toLocaleString("en-US")} bytes, over the ${MAX_INPUT_BYTES.toLocaleString("en-US")}-byte limit. Shorten the instructions, skills, or agents.`,
      fix: "Keep the total scaffold under 128 KB. Move long reference material into separate repository files.",
    };
    const allFindings = [finding];
    const counts: ScaffoldCounts = {
      errors: 1,
      warnings: 0,
      files: 0,
      bytes: 0,
      skills: 0,
      agents: 0,
      zipBytes: 0,
    };
    return {
      ok: false,
      error: finding.message,
      findings: allFindings,
      lintReport: buildLintReport(allFindings, counts),
      counts,
    };
  };

  if (totalInputBytes > MAX_INPUT_BYTES) return failTooLarge();

  if (!owner) {
    addUniqueFinding(findings, {
      severity: "error",
      rule: "owner-required",
      file: "settings.owner",
      message: "Add the GitHub user or organization that will own the dotfiles repository.",
      fix: "Enter your GitHub login or organization name, for example octocat.",
    });
  } else if (!OWNER_RE.test(owner) || owner.includes("--")) {
    addUniqueFinding(findings, {
      severity: "error",
      rule: "owner-invalid",
      file: "settings.owner",
      message: `"${collapseSnippet(owner, 40)}" is not a valid GitHub owner name.`,
      fix: "Use 1-39 letters, numbers, or single hyphens, with no leading or trailing hyphen.",
    });
  }

  if (!repo) {
    addUniqueFinding(findings, {
      severity: "error",
      rule: "repo-required",
      file: "settings.repo",
      message: "Add the repository name for the dotfiles repository.",
      fix: "Use a name such as copilot-dotfiles.",
    });
  } else if (!REPO_RE.test(repo) || repo === "." || repo === "..") {
    addUniqueFinding(findings, {
      severity: "error",
      rule: "repo-invalid",
      file: "settings.repo",
      message: `"${collapseSnippet(repo, 40)}" is not a valid repository name.`,
      fix: "Use 1-100 letters, numbers, dots, underscores, or hyphens; do not use '.' or '..'.",
    });
  }

  if (branchResult.error) {
    addUniqueFinding(findings, {
      severity: "error",
      rule: "branch-invalid",
      file: "settings.branch",
      message: branchResult.error,
      fix: "Use a simple branch name such as main.",
    });
  }

  if (instructions.length > MAX_INSTRUCTIONS_CHARS) {
    addUniqueFinding(findings, {
      severity: "error",
      rule: "instructions-too-long",
      file: ".copilot/copilot-instructions.md",
      message: `Personal instructions are ${instructions.length.toLocaleString("en-US")} characters; keep them under ${MAX_INSTRUCTIONS_CHARS.toLocaleString("en-US")}.`,
      fix: "Move detailed procedures into a skill and keep copilot-instructions.md short.",
    });
  }

  if (rawSkills.length > MAX_SKILLS) {
    addUniqueFinding(findings, {
      severity: "error",
      rule: "too-many-skills",
      file: "skills",
      message: `Found ${rawSkills.length} skills; the scaffolder supports up to ${MAX_SKILLS}.`,
      fix: "Remove extra skills from this scaffold and add them in a later commit.",
    });
  }
  if (rawAgents.length > MAX_AGENTS) {
    addUniqueFinding(findings, {
      severity: "error",
      rule: "too-many-agents",
      file: "agents",
      message: `Found ${rawAgents.length} agents; the scaffolder supports up to ${MAX_AGENTS}.`,
      fix: "Remove extra agents from this scaffold and add them in a later commit.",
    });
  }

  if (instructions) {
    files.push({
      path: ".copilot/copilot-instructions.md",
      content: buildInstructionsContent(instructions),
      bytes: utf8Bytes(buildInstructionsContent(instructions)),
    });
  } else {
    addUniqueFinding(findings, {
      severity: "warning",
      rule: "missing-instructions",
      file: ".copilot/copilot-instructions.md",
      message: "Personal instructions are empty, so copilot-instructions.md will not be included.",
      fix: "Add cross-repository instructions your preferred tone, language, or conventions.",
    });
  }

  const seenSkills = new Set<string>();
  rawSkills.slice(0, MAX_SKILLS).forEach((skill, index) => {
    const name = (skill?.name ?? "").trim();
    const description = normalizeDescription(skill?.description);
    const body = normalizeText(skill?.body);
    const fieldBase = `skills[${index}]`;
    const label = name ? `${fieldBase} (${name})` : fieldBase;

    let nameValid = true;
    if (!name) {
      nameValid = false;
      addUniqueFinding(findings, {
        severity: "error",
        rule: "skill-name-required",
        file: `${fieldBase}.name`,
        message: "Add a skill name. It becomes the folder name under .copilot/skills/.",
        fix: "Use lowercase letters, numbers, and single hyphens, for example release-notes.",
      });
    } else if (!NAME_RE.test(name) || name.length > MAX_NAME_CHARS) {
      nameValid = false;
      addUniqueFinding(findings, {
        severity: "error",
        rule: "skill-name-invalid",
        file: `${fieldBase}.name`,
        message: `Skill name "${collapseSnippet(name, 40)}" is not valid.`,
        fix: `Use lowercase letters, numbers, and single hyphens (max ${MAX_NAME_CHARS}), for example release-notes.`,
      });
    } else if (seenSkills.has(name)) {
      nameValid = false;
      addUniqueFinding(findings, {
        severity: "error",
        rule: "skill-name-duplicate",
        file: `${fieldBase}.name`,
        message: `Duplicate skill name "${name}". Two skills would write to the same SKILL.md path.`,
        fix: "Rename or remove the duplicate skill.",
      });
    }
    if (nameValid) seenSkills.add(name);

    let descriptionValid = true;
    if (!description) {
      descriptionValid = false;
      addUniqueFinding(findings, {
        severity: "error",
        rule: "skill-description-required",
        file: `${fieldBase}.description`,
        message: `Skill "${name || label}" needs a description so Copilot knows when to use it.`,
        fix: "Describe what the skill does and when Copilot should load it.",
      });
    } else if (description.length > MAX_DESCRIPTION_CHARS) {
      descriptionValid = false;
      addUniqueFinding(findings, {
        severity: "error",
        rule: "skill-description-too-long",
        file: `${fieldBase}.description`,
        message: `Skill "${name || label}" description is ${description.length.toLocaleString("en-US")} characters; keep it under ${MAX_DESCRIPTION_CHARS.toLocaleString("en-US")}.`,
        fix: "Shorten the description to one or two sentences.",
      });
    }

    if (body.length > MAX_BODY_CHARS) {
      addUniqueFinding(findings, {
        severity: "error",
        rule: "skill-body-too-long",
        file: `${fieldBase}.body`,
        message: `Skill "${name || label}" instructions are ${body.length.toLocaleString("en-US")} characters; keep them under ${MAX_BODY_CHARS.toLocaleString("en-US")}.`,
        fix: "Move long examples or reference material into files next to SKILL.md.",
      });
    }

    const filePath = nameValid
      ? `.copilot/skills/${name}/SKILL.md`
      : `.copilot/skills/<skill-${index + 1}>/SKILL.md`;
    if (nameValid && descriptionValid && body.length <= MAX_BODY_CHARS) {
      if (!body) {
        addUniqueFinding(findings, {
          severity: "warning",
          rule: "empty-skill-body",
          file: filePath,
          message: `Skill "${name}" has no instructions in the Markdown body.`,
          fix: "Add numbered steps or examples that tell Copilot how to perform the skill.",
        });
      }
      const content = buildSkillContent(name, description, body);
      files.push({ path: filePath, content, bytes: utf8Bytes(content) });
    } else if (nameValid) {
      // Keep lint coverage for partially valid entries without emitting a broken file.
      const probePath = `.copilot/skills/${name}/SKILL.md`;
      if (body) scanFileForLint(probePath, body, findings);
    }
  });

  const seenAgents = new Set<string>();
  rawAgents.slice(0, MAX_AGENTS).forEach((agent, index) => {
    const name = (agent?.name ?? "").trim();
    const description = normalizeDescription(agent?.description);
    const body = normalizeText(agent?.body);
    const tools = normalizeTools(agent?.tools);
    const fieldBase = `agents[${index}]`;
    const label = name ? `${fieldBase} (${name})` : fieldBase;

    let nameValid = true;
    if (!name) {
      nameValid = false;
      addUniqueFinding(findings, {
        severity: "error",
        rule: "agent-name-required",
        file: `${fieldBase}.name`,
        message: "Add an agent name. It becomes the file name <name>.agent.md.",
        fix: "Use lowercase letters, numbers, and single hyphens, for example reviewer.",
      });
    } else if (!NAME_RE.test(name) || name.length > MAX_NAME_CHARS) {
      nameValid = false;
      addUniqueFinding(findings, {
        severity: "error",
        rule: "agent-name-invalid",
        file: `${fieldBase}.name`,
        message: `Agent name "${collapseSnippet(name, 40)}" is not valid.`,
        fix: `Use lowercase letters, numbers, and single hyphens (max ${MAX_NAME_CHARS}), without the .agent.md suffix. The file is named for you.`,
      });
    } else if (seenAgents.has(name)) {
      nameValid = false;
      addUniqueFinding(findings, {
        severity: "error",
        rule: "agent-name-duplicate",
        file: `${fieldBase}.name`,
        message: `Duplicate agent name "${name}". Two agents would write to the same .agent.md path.`,
        fix: "Rename or remove the duplicate agent.",
      });
    }
    if (nameValid) seenAgents.add(name);

    let descriptionValid = true;
    if (!description) {
      descriptionValid = false;
      addUniqueFinding(findings, {
        severity: "error",
        rule: "agent-description-required",
        file: `${fieldBase}.description`,
        message: `Agent "${name || label}" needs a description so Copilot knows when to delegate to it.`,
        fix: "Describe the agent's expertise and when it should be used.",
      });
    } else if (description.length > MAX_DESCRIPTION_CHARS) {
      descriptionValid = false;
      addUniqueFinding(findings, {
        severity: "error",
        rule: "agent-description-too-long",
        file: `${fieldBase}.description`,
        message: `Agent "${name || label}" description is ${description.length.toLocaleString("en-US")} characters; keep it under ${MAX_DESCRIPTION_CHARS.toLocaleString("en-US")}.`,
        fix: "Shorten the description to one or two sentences.",
      });
    }

    let toolsValid = true;
    if (tools.length > MAX_TOOLS) {
      toolsValid = false;
      addUniqueFinding(findings, {
        severity: "error",
        rule: "agent-tools-too-many",
        file: `${fieldBase}.tools`,
        message: `Agent "${name || label}" lists ${tools.length} tools; keep the list to ${MAX_TOOLS} or fewer.`,
        fix: "Leave the tools field empty to allow all available tools, or list only the tools the agent needs.",
      });
    }
    for (const tool of tools) {
      if (!TOOL_TOKEN_RE.test(tool) || tool.length > 40) {
        toolsValid = false;
        addUniqueFinding(findings, {
          severity: "error",
          rule: "agent-tools-invalid",
          file: `${fieldBase}.tools`,
          message: `Tool "${collapseSnippet(tool, 40)}" is not a valid tool name.`,
          fix: "Use tool names such as read, grep, glob, edit, execute, or * separated by commas.",
        });
      }
    }

    if (body.length > MAX_BODY_CHARS) {
      addUniqueFinding(findings, {
        severity: "error",
        rule: "agent-body-too-long",
        file: `${fieldBase}.body`,
        message: `Agent "${name || label}" instructions are ${body.length.toLocaleString("en-US")} characters; keep them under ${MAX_BODY_CHARS.toLocaleString("en-US")}.`,
        fix: "Move long examples or reference material into separate files.",
      });
    }

    const filePath = nameValid
      ? `.copilot/agents/${name}.agent.md`
      : `.copilot/agents/<agent-${index + 1}>.agent.md`;
    if (nameValid && descriptionValid && toolsValid && body.length <= MAX_BODY_CHARS) {
      if (!body) {
        addUniqueFinding(findings, {
          severity: "warning",
          rule: "empty-agent-body",
          file: filePath,
          message: `Agent "${name}" has no instructions in the Markdown body.`,
          fix: "Add the agent's review steps, output format, and constraints.",
        });
      }
      const content = buildAgentContent(name, description, tools, body);
      files.push({ path: filePath, content, bytes: utf8Bytes(content) });
    } else if (nameValid && body) {
      scanFileForLint(filePath, body, findings);
    }
  });

  if (files.length === 0 && !instructions && rawSkills.length === 0 && rawAgents.length === 0) {
    addUniqueFinding(findings, {
      severity: "error",
      rule: "empty-bundle",
      file: "settings",
      message: "The ZIP would be empty. Add personal instructions, a skill, or an agent.",
      fix: "Fill in at least one customization, or click Load Example.",
    });
  }

  for (const file of files) {
    scanFileForLint(file.path, file.content, findings);
  }

  // Sort findings by severity, then file, line, column, rule for deterministic reports.
  findings.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === "error" ? -1 : 1;
    if (a.file !== b.file) return a.file.localeCompare(b.file);
    if ((a.line ?? 0) !== (b.line ?? 0)) return (a.line ?? 0) - (b.line ?? 0);
    if ((a.column ?? 0) !== (b.column ?? 0)) return (a.column ?? 0) - (b.column ?? 0);
    return a.rule.localeCompare(b.rule);
  });

  const errorCount = findings.filter((finding) => finding.severity === "error").length;
  const warningCount = findings.filter((finding) => finding.severity === "warning").length;
  const totalBytes = files.reduce((sum, file) => sum + file.bytes, 0);
  const counts: ScaffoldCounts = {
    errors: errorCount,
    warnings: warningCount,
    files: files.length,
    bytes: totalBytes,
    skills: files.filter((file) => file.path.startsWith(".copilot/skills/")).length,
    agents: files.filter((file) => file.path.startsWith(".copilot/agents/")).length,
    zipBytes: 0,
  };

  if (errorCount > 0) {
    const firstError = findings.find((finding) => finding.severity === "error");
    const errorLabel = plural(errorCount, "blocking error");
    return {
      ok: false,
      error: `${errorLabel}: ${firstError?.message ?? "Fix the lint findings before downloading the ZIP."}`,
      findings,
      lintReport: buildLintReport(findings, counts),
      counts,
    };
  }

  const zip = buildZip(files.map((file) => ({ path: file.path, content: file.content })));
  counts.zipBytes = zip.length;
  const zipFileName = `${repo}.zip`;
  const tree = buildTree(files, zipFileName);
  const commands = buildCommands(owner, repo, branch);
  const bundlePreview = buildBundlePreview(repo, tree, files);
  const lintReport = buildLintReport(findings, counts);

  return {
    ok: true,
    owner,
    repo,
    branch,
    repository: `${owner}/${repo}`,
    files,
    zip,
    zipBase64: bytesToBase64(zip),
    zipFileName,
    tree,
    bundlePreview,
    commands,
    lintReport,
    findings,
    counts,
  };
}
