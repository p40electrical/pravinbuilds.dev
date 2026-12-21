import type { McpFailure, McpToolDefinition } from "../../lib/mcp-contract.ts";
import {
  checkInputBytes,
  fail,
  ok,
  readArguments,
  readString,
  utf8ByteLength,
} from "../../lib/mcp-contract.ts";
import {
  type AgentInput,
  buildCopilotDotfiles,
  MAX_AGENTS,
  MAX_INPUT_BYTES,
  MAX_SKILLS,
  type SkillInput,
} from "./logic.ts";

function readSkills(raw: unknown): { ok: true; value: SkillInput[] } | McpFailure {
  if (raw === undefined || raw === null) return { ok: true, value: [] };
  if (!Array.isArray(raw)) {
    return fail('"skills" must be an array of { name, description, body? } objects.', {
      field: "skills",
    });
  }
  if (raw.length > MAX_SKILLS) {
    return fail(`"skills" must contain at most ${MAX_SKILLS} entries.`, { field: "skills" });
  }
  const skills: SkillInput[] = [];
  for (let index = 0; index < raw.length; index += 1) {
    const item = raw[index];
    if (item === null || typeof item !== "object" || Array.isArray(item)) {
      return fail(`"skills[${index}]" must be an object.`, { field: `skills[${index}]` });
    }
    const record = item as Record<string, unknown>;
    for (const key of Object.keys(record)) {
      if (key !== "name" && key !== "description" && key !== "body") {
        return fail(`"skills[${index}]" has unknown field "${key}".`, {
          field: `skills[${index}].${key}`,
        });
      }
    }
    if (typeof record.name !== "string") {
      return fail(`"skills[${index}].name" must be a string.`, { field: `skills[${index}].name` });
    }
    if (typeof record.description !== "string") {
      return fail(`"skills[${index}].description" must be a string.`, {
        field: `skills[${index}].description`,
      });
    }
    if (record.body !== undefined && typeof record.body !== "string") {
      return fail(`"skills[${index}].body" must be a string.`, { field: `skills[${index}].body` });
    }
    skills.push({
      name: record.name,
      description: record.description,
      body: record.body as string | undefined,
    });
  }
  return { ok: true, value: skills };
}

function readAgents(raw: unknown): { ok: true; value: AgentInput[] } | McpFailure {
  if (raw === undefined || raw === null) return { ok: true, value: [] };
  if (!Array.isArray(raw)) {
    return fail('"agents" must be an array of { name, description, tools?, body? } objects.', {
      field: "agents",
    });
  }
  if (raw.length > MAX_AGENTS) {
    return fail(`"agents" must contain at most ${MAX_AGENTS} entries.`, { field: "agents" });
  }
  const agents: AgentInput[] = [];
  for (let index = 0; index < raw.length; index += 1) {
    const item = raw[index];
    if (item === null || typeof item !== "object" || Array.isArray(item)) {
      return fail(`"agents[${index}]" must be an object.`, { field: `agents[${index}]` });
    }
    const record = item as Record<string, unknown>;
    for (const key of Object.keys(record)) {
      if (key !== "name" && key !== "description" && key !== "tools" && key !== "body") {
        return fail(`"agents[${index}]" has unknown field "${key}".`, {
          field: `agents[${index}].${key}`,
        });
      }
    }
    if (typeof record.name !== "string") {
      return fail(`"agents[${index}].name" must be a string.`, { field: `agents[${index}].name` });
    }
    if (typeof record.description !== "string") {
      return fail(`"agents[${index}].description" must be a string.`, {
        field: `agents[${index}].description`,
      });
    }
    if (record.body !== undefined && typeof record.body !== "string") {
      return fail(`"agents[${index}].body" must be a string.`, { field: `agents[${index}].body` });
    }
    let tools: string | string[] | undefined;
    if (record.tools !== undefined) {
      if (typeof record.tools === "string") {
        tools = record.tools;
      } else if (
        Array.isArray(record.tools) &&
        record.tools.every((tool) => typeof tool === "string")
      ) {
        tools = record.tools as string[];
      } else {
        return fail(`"agents[${index}].tools" must be a string or an array of strings.`, {
          field: `agents[${index}].tools`,
        });
      }
    }
    agents.push({
      name: record.name,
      description: record.description,
      tools,
      body: record.body as string | undefined,
    });
  }
  return { ok: true, value: agents };
}

export const toolDefinition: McpToolDefinition = {
  name: "copilot_cloud_dotfiles_scaffolder",
  slug: "copilot-cloud-dotfiles-scaffolder",
  description:
    "Scaffold a GitHub Copilot Cloud dotfiles repository: build .copilot/copilot-instructions.md, skills/<name>/SKILL.md, and agents/<name>.agent.md, lint secrets and local paths, return the file tree, gh repo create --private commands, and an in-memory ZIP as base64. Limit 128 KB total input.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      owner: {
        type: "string",
        description: "GitHub user or organization that will own the dotfiles repository.",
        minLength: 1,
        maxLength: 39,
      },
      repo: {
        type: "string",
        description:
          "Repository name for the private dotfiles repository, for example copilot-dotfiles.",
        minLength: 1,
        maxLength: 100,
      },
      branch: {
        type: "string",
        default: "main",
        description: "Default branch name used in the setup commands.",
      },
      instructions: {
        type: "string",
        description:
          "Markdown body for .copilot/copilot-instructions.md. Omit to skip the personal instructions file.",
      },
      skills: {
        type: "array",
        maxItems: MAX_SKILLS,
        description: "Personal skills written to .copilot/skills/<name>/SKILL.md.",
        items: {
          type: "object",
          properties: {
            name: {
              type: "string",
              description: "Lowercase skill name with single hyphens; becomes the folder name.",
            },
            description: {
              type: "string",
              description: "What the skill does and when Copilot should use it.",
            },
            body: {
              type: "string",
              description: "Markdown instructions for the skill body.",
            },
          },
          required: ["name", "description"],
          additionalProperties: false,
        },
      },
      agents: {
        type: "array",
        maxItems: MAX_AGENTS,
        description: "Personal custom agents written to .copilot/agents/<name>.agent.md.",
        items: {
          type: "object",
          properties: {
            name: {
              type: "string",
              description: "Lowercase agent name with single hyphens; becomes the file name.",
            },
            description: {
              type: "string",
              description: "The agent's expertise and when it should be used.",
            },
            tools: {
              anyOf: [{ type: "string" }, { type: "array", items: { type: "string" } }],
              description:
                "Optional tool allowlist as a comma-separated string or string array. Omit to allow all tools.",
            },
            body: {
              type: "string",
              description: "Markdown instructions for the agent body.",
            },
          },
          required: ["name", "description"],
          additionalProperties: false,
        },
      },
    },
    required: ["owner", "repo"],
    additionalProperties: false,
  },
  annotations: {
    title: "Copilot Cloud Dotfiles Scaffolder",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const args = readArguments(input);
    if (!args.ok) return args;

    const serialized = JSON.stringify(args.args);
    const tooLarge = checkInputBytes(serialized, MAX_INPUT_BYTES, "input");
    if (tooLarge) return tooLarge;

    const owner = readString(args.args, "owner", { required: true });
    if (!owner.ok) return owner;
    const repo = readString(args.args, "repo", { required: true });
    if (!repo.ok) return repo;
    const branch = readString(args.args, "branch", { defaultValue: "main" });
    if (!branch.ok) return branch;
    const instructions = readString(args.args, "instructions", { defaultValue: "" });
    if (!instructions.ok) return instructions;

    const skills = readSkills(args.args.skills);
    if (!skills.ok) return skills;
    const agents = readAgents(args.args.agents);
    if (!agents.ok) return agents;

    const result = buildCopilotDotfiles({
      owner: owner.value,
      repo: repo.value,
      branch: branch.value,
      instructions: instructions.value,
      skills: skills.value,
      agents: agents.value,
    });

    if (!result.ok) {
      const firstError = result.findings.find((finding) => finding.severity === "error");
      return fail(result.error, {
        code: "lint_failed",
        field: firstError?.file,
      });
    }

    return ok(
      {
        repository: result.repository,
        branch: result.branch,
        files: result.files,
        tree: result.tree,
        commands: result.commands,
        lint: {
          findings: result.findings,
          report: result.lintReport,
          counts: result.counts,
        },
        zip: {
          fileName: result.zipFileName,
          bytes: result.zip.length,
          base64: result.zipBase64,
        },
      },
      {
        files: result.counts.files,
        errors: result.counts.errors,
        warnings: result.counts.warnings,
        zipBytes: result.counts.zipBytes,
        inputBytes: utf8ByteLength(serialized),
      },
    );
  },
};
