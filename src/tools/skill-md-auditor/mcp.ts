import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import {
  checkInputBytes,
  fail,
  ok,
  readArguments,
  readString,
  readStringArray,
} from "../../lib/mcp-contract.ts";
import { auditSkill } from "./logic.ts";

const MAX_INPUT_BYTES = 131_072;

export const toolDefinition: McpToolDefinition = {
  name: "skill_md_auditor",
  slug: "skill-md-auditor",
  description:
    "Statically audit pasted SKILL.md text before running an agent skill. Extracts URLs, downloads, shell commands, package installs, dependencies, and local references, decodes hidden base64 and invisible Unicode, and returns findings with line numbers. Never fetches links or executes commands.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      text: {
        type: "string",
        description:
          "Raw SKILL.md content, or several SKILL.md files pasted back to back with YAML frontmatter.",
      },
      files: {
        type: "array",
        items: { type: "string" },
        description:
          "Optional relative paths of bundled skill files. Used only to check whether local references exist in the bundle.",
      },
    },
    required: ["text"],
    additionalProperties: false,
  },
  annotations: {
    title: "Audit SKILL.md",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const args = readArguments(input);
    if (!args.ok) return args;

    const text = readString(args.args, "text", { required: true });
    if (!text.ok) return text;

    const tooLarge = checkInputBytes(text.value, MAX_INPUT_BYTES, "text");
    if (tooLarge) return tooLarge;

    const files = readStringArray(args.args, "files", {
      defaultValue: [],
      maxItems: 80,
      maxLength: 240,
    });
    if (!files.ok) return files;

    const result = auditSkill(text.value, { files: files.value });
    if (!result.ok) return fail(result.error, { field: "text" });

    return ok(
      {
        verdict: result.verdict,
        verdictText: result.verdictText,
        counts: result.counts,
        findings: result.findings,
        urls: result.urls,
        commands: result.commands,
        dependencies: result.dependencies,
        localReferences: result.localReferences,
        report: result.report,
      },
      {
        skillFiles: result.stats.skillFiles,
        findings: result.stats.findings,
        critical: result.stats.critical,
        high: result.stats.high,
        medium: result.stats.medium,
        urls: result.stats.urls,
        commands: result.stats.commands,
        dependencies: result.stats.dependencies,
      },
    );
  },
};
