import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { createSampleInput, MAX_INPUT_BYTES } from "./logic";
import { toolDefinition } from "./mcp";

describe("copilot-cloud-dotfiles-scaffolder MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "copilot-cloud-dotfiles-scaffolder")).toEqual(
      [],
    );
  });

  it("returns files, lint, commands, and a ZIP from the sample input", async () => {
    const sample = createSampleInput();
    const result = await toolDefinition.execute({
      owner: sample.owner,
      repo: sample.repo,
      branch: sample.branch,
      instructions: sample.instructions,
      skills: sample.skills,
      agents: sample.agents,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const data = result.data as {
      files: Array<{ path: string }>;
      commands: string;
      lint: { findings: unknown[]; counts: { errors: number; warnings: number } };
      zip: { fileName: string; bytes: number; base64: string };
    };
    expect(data.files.map((file) => file.path)).toEqual([
      ".copilot/copilot-instructions.md",
      ".copilot/skills/release-notes/SKILL.md",
      ".copilot/agents/reviewer.agent.md",
    ]);
    expect(data.commands).toContain("gh repo create octocat/copilot-dotfiles --private");
    expect(data.lint.findings).toEqual([]);
    expect(data.lint.counts).toMatchObject({ errors: 0, warnings: 0 });
    expect(data.zip.fileName).toBe("copilot-dotfiles.zip");
    expect(data.zip.bytes).toBeGreaterThan(100);
    expect(data.zip.base64.startsWith("UEsDB")).toBe(true);
  });

  it("reports structural errors and secrets as field failures", async () => {
    const badName = await toolDefinition.execute({
      owner: "octocat",
      repo: "copilot-dotfiles",
      skills: [{ name: "Release Notes", description: "Draft notes." }],
    });
    expect(badName.ok).toBe(false);
    if (!badName.ok) {
      expect(badName.code).toBe("lint_failed");
      expect(badName.field).toBe("skills[0].name");
      expect(badName.error).toContain("Skill name");
    }

    const secret = await toolDefinition.execute({
      owner: "octocat",
      repo: "copilot-dotfiles",
      instructions: `${"ghp_"}${"a".repeat(36)}`,
    });
    expect(secret.ok).toBe(false);
    if (!secret.ok) {
      expect(secret.field).toBe(".copilot/copilot-instructions.md");
      expect(secret.error).toContain("GitHub token");
      expect(secret.error).not.toContain("ghp_aaaa");
    }
  });

  it("rejects malformed nested arguments, unknown fields, and oversized input", async () => {
    const badSkills = await toolDefinition.execute({
      owner: "octocat",
      repo: "copilot-dotfiles",
      skills: "release-notes",
    });
    expect(badSkills.ok).toBe(false);
    if (!badSkills.ok) expect(badSkills.field).toBe("skills");

    const unknownField = await toolDefinition.execute({
      owner: "octocat",
      repo: "copilot-dotfiles",
      agents: [{ name: "reviewer", description: "Reviews code.", model: "x" }],
    });
    expect(unknownField.ok).toBe(false);
    if (!unknownField.ok) expect(unknownField.field).toBe("agents[0].model");

    const tooMany = await toolDefinition.execute({
      owner: "octocat",
      repo: "copilot-dotfiles",
      skills: Array.from({ length: 31 }, (_, index) => ({
        name: `skill-${index}`,
        description: "Does a thing.",
      })),
    });
    expect(tooMany.ok).toBe(false);
    if (!tooMany.ok) expect(tooMany.field).toBe("skills");

    const oversized = await toolDefinition.execute({
      owner: "octocat",
      repo: "copilot-dotfiles",
      instructions: "x".repeat(MAX_INPUT_BYTES + 1),
    });
    expect(oversized.ok).toBe(false);
    if (!oversized.ok) expect(oversized.error).toContain("limit");
  });
});
