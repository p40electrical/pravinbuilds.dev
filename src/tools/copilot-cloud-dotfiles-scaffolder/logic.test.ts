import { describe, expect, it } from "vitest";
import {
  buildCopilotDotfiles,
  buildZip,
  crc32,
  createSampleInput,
  MAX_AGENTS,
  MAX_BODY_CHARS,
  MAX_DESCRIPTION_CHARS,
  MAX_INPUT_BYTES,
  MAX_NAME_CHARS,
  MAX_SKILLS,
  SAMPLE_INPUT,
  type ScaffoldInput,
  type ScaffoldResult,
  type ScaffoldSuccess,
  utf8Bytes,
} from "./logic";

function decode(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}

/** Minimal reader for STORE-only ZIP files, used to verify the writer round-trip. */
function readStoredZip(zip: Uint8Array): Array<{ path: string; content: string; crc: number }> {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const files: Array<{ path: string; content: string; crc: number }> = [];
  let offset = 0;
  while (offset + 4 <= zip.length && view.getUint32(offset, true) === 0x04034b50) {
    const flags = view.getUint16(offset + 6, true);
    const method = view.getUint16(offset + 8, true);
    const crc = view.getUint32(offset + 14, true);
    const compressedSize = view.getUint32(offset + 18, true);
    const uncompressedSize = view.getUint32(offset + 22, true);
    const nameLength = view.getUint16(offset + 26, true);
    const extraLength = view.getUint16(offset + 28, true);
    expect(flags & 0x0800).toBe(0x0800);
    expect(method).toBe(0);
    expect(compressedSize).toBe(uncompressedSize);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLength + extraLength;
    const path = decode(zip.subarray(nameStart, nameStart + nameLength));
    const data = zip.subarray(dataStart, dataStart + compressedSize);
    files.push({ path, content: decode(data), crc });
    offset = dataStart + compressedSize;
  }
  expect(view.getUint32(offset, true)).toBe(0x02014b50);
  return files;
}

function expectSuccess(result: ScaffoldResult): ScaffoldSuccess {
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(result.error);
  return result;
}

describe("copilot-cloud-dotfiles-scaffolder logic", () => {
  it("builds the official .copilot layout, commands, and a valid ZIP from the sample", () => {
    const result = expectSuccess(buildCopilotDotfiles(createSampleInput()));

    expect(result.repository).toBe("octocat/copilot-dotfiles");
    expect(result.files.map((file) => file.path)).toEqual([
      ".copilot/copilot-instructions.md",
      ".copilot/skills/release-notes/SKILL.md",
      ".copilot/agents/reviewer.agent.md",
    ]);
    const skill = result.files.find((file) => file.path.endsWith("SKILL.md"));
    expect(skill?.content).toContain('name: "release-notes"');
    expect(skill?.content).toContain(
      'description: "Draft release notes from merged pull requests and commits.',
    );
    const agent = result.files.find((file) => file.path.endsWith(".agent.md"));
    expect(agent?.content).toContain('name: "reviewer"');
    expect(agent?.content).not.toContain("tools:");
    expect(agent?.content).toContain("Review the requested change");

    expect(result.commands).toContain(
      "gh repo create octocat/copilot-dotfiles --private --disable-issues --disable-wiki",
    );
    expect(result.commands).toContain("gh repo clone octocat/copilot-dotfiles");
    expect(result.commands).toContain("unzip ~/Downloads/copilot-dotfiles.zip -d .");
    expect(result.commands).toContain("git branch -M main");
    expect(result.commands).toContain("https://github.com/settings/copilot/coding_agent");
    expect(result.tree).toContain("copilot-dotfiles.zip");
    expect(result.tree).toContain("└── .copilot/");
    expect(result.tree).toContain("├── agents/");
    expect(result.tree).toContain("├── skills/");
    expect(result.tree).toContain("│   └── reviewer.agent.md");
    expect(result.tree).toContain("│       └── SKILL.md");
    expect(result.tree).toContain("└── copilot-instructions.md");
    expect(result.bundlePreview).toContain("===== .copilot/copilot-instructions.md =====");
    expect(result.lintReport).toContain("No lint findings");
    expect(result.counts).toMatchObject({
      errors: 0,
      warnings: 0,
      files: 3,
      skills: 1,
      agents: 1,
    });

    expect(Array.from(result.zip.subarray(0, 4))).toEqual([0x50, 0x4b, 0x03, 0x04]);
    expect(Array.from(result.zip.subarray(result.zip.length - 22, result.zip.length - 18))).toEqual(
      [0x50, 0x4b, 0x05, 0x06],
    );
    expect(result.zipBase64.startsWith("UEsDB")).toBe(true);

    const entries = readStoredZip(result.zip);
    expect(entries.map((entry) => entry.path)).toEqual(result.files.map((file) => file.path));
    for (const entry of entries) {
      expect(entry.crc).toBe(crc32(new TextEncoder().encode(entry.content)));
      expect(entry.content).toBe(result.files.find((file) => file.path === entry.path)?.content);
    }
    expect(result.counts.zipBytes).toBe(result.zip.length);
  });

  it("writes deterministic bytes and handles the standard CRC32 check value", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array())).toBe(0);

    const first = expectSuccess(buildCopilotDotfiles(createSampleInput()));
    const second = expectSuccess(buildCopilotDotfiles(createSampleInput()));
    expect(Array.from(first.zip)).toEqual(Array.from(second.zip));
    expect(first.zipBase64).toBe(second.zipBase64);
    expect(first.commands).toBe(second.commands);
    expect(first.lintReport).toBe(second.lintReport);

    const tiny = buildZip([
      { path: "a.txt", content: "one" },
      { path: "dir/b.txt", content: "two" },
    ]);
    expect(readStoredZip(tiny).map((entry) => entry.content)).toEqual(["one", "two"]);
  });

  it("rejects empty settings and empty bundles with actionable errors", () => {
    const empty = buildCopilotDotfiles({
      owner: "",
      repo: "",
      instructions: "",
      skills: [],
      agents: [],
    });
    expect(empty.ok).toBe(false);
    if (!empty.ok) {
      const rules = empty.findings.map((finding) => finding.rule);
      expect(rules).toContain("owner-required");
      expect(rules).toContain("repo-required");
      expect(rules).toContain("missing-instructions");
      expect(rules).toContain("empty-bundle");
      expect(empty.counts.errors).toBe(3);
      expect(empty.error).toContain("blocking error");
    }

    const noCustomization = buildCopilotDotfiles({ owner: "octocat", repo: "dotfiles" });
    expect(noCustomization.ok).toBe(false);
    if (!noCustomization.ok) {
      expect(noCustomization.findings.map((finding) => finding.rule)).toContain("empty-bundle");
    }
  });

  it("validates owner, repo, branch, skill and agent names, duplicates, and tools", () => {
    const bad = buildCopilotDotfiles({
      owner: "-octocat",
      repo: "bad name",
      branch: "feature..x",
      instructions: "Keep answers short.",
      skills: [
        { name: "Release Notes", description: "Draft notes." },
        { name: "release-notes", description: "One." },
        { name: "release-notes", description: "Two." },
        { name: "", description: "" },
      ],
      agents: [
        { name: "reviewer.agent.md", description: "Reviews." },
        { name: "reviewer", description: "Reviews.", tools: "read, bad tool!" },
        { name: "reviewer", description: "Duplicate.", tools: "read" },
        { name: "docs", description: "Writes docs.", tools: "read, edit" },
      ],
    });
    expect(bad.ok).toBe(false);
    if (bad.ok) return;
    const rules = bad.findings.map((finding) => finding.rule);
    expect(rules).toContain("owner-invalid");
    expect(rules).toContain("repo-invalid");
    expect(rules).toContain("branch-invalid");
    expect(rules).toContain("skill-name-invalid");
    expect(rules).toContain("skill-name-duplicate");
    expect(rules).toContain("skill-name-required");
    expect(rules).toContain("skill-description-required");
    expect(rules).toContain("agent-name-invalid");
    expect(rules).toContain("agent-tools-invalid");
    expect(rules).toContain("agent-name-duplicate");
    expect(rules.filter((rule) => rule === "skill-name-duplicate")).toHaveLength(1);
    expect(bad.findings.find((finding) => finding.rule === "agent-tools-invalid")?.file).toBe(
      "agents[1].tools",
    );

    const valid = expectSuccess(
      buildCopilotDotfiles({
        owner: "octo-org",
        repo: "copilot-dotfiles",
        branch: "release/v1",
        instructions: "Be brief.",
        agents: [
          {
            name: "reviewer",
            description: "Reviews changes.",
            tools: "read, grep, edit",
            body: "Check the diff.",
          },
        ],
      }),
    );
    const agent = valid.files.find((file) => file.path.endsWith(".agent.md"));
    expect(agent?.content).toContain('tools: ["read", "grep", "edit"]');
    expect(valid.commands).toContain("git branch -M release/v1");
    expect(valid.commands).toContain("git push -u origin release/v1");
  });

  it("flags secrets as blocking errors, does not echo them, and skips placeholders", () => {
    const fakePat = `ghp_${"a".repeat(36)}`;
    const fakeAws = `AKIA${"ABCDEFGHIJKLMNOP"}`;
    const result = buildCopilotDotfiles({
      owner: "octocat",
      repo: "copilot-dotfiles",
      instructions: [
        "First line is clean.",
        fakePat,
        `AWS key: ${fakeAws}`,
        "-----BEGIN OPENSSH PRIVATE KEY-----",
        `api_key=${"abcdef1234567890"}`,
        "Placeholder is allowed: token=YOUR_TOKEN_HERE",
        "Another placeholder: api_key=your-api-key-here",
      ].join("\n"),
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    const rules = result.findings.map((finding) => finding.rule);
    expect(rules).toContain("github-token");
    expect(rules).toContain("aws-access-key");
    expect(rules).toContain("private-key-block");
    expect(rules).toContain("credential-assignment");
    expect(
      result.findings.filter((finding) => finding.rule === "credential-assignment"),
    ).toHaveLength(1);
    expect(result.findings.every((finding) => finding.severity === "error")).toBe(true);
    const githubFinding = result.findings.find((finding) => finding.rule === "github-token");
    expect(githubFinding?.file).toBe(".copilot/copilot-instructions.md");
    expect(githubFinding?.line).toBe(2);
    expect(githubFinding?.column).toBe(1);
    expect(result.lintReport).not.toContain(fakePat);
    expect(result.lintReport).not.toContain(fakeAws);
    expect(result.error).not.toContain(fakePat);
    expect(result.counts.zipBytes).toBe(0);
  });

  it("warns about local paths and install scripts without blocking the ZIP", () => {
    const result = expectSuccess(
      buildCopilotDotfiles({
        owner: "octocat",
        repo: "copilot-dotfiles",
        instructions: [
          "Read /Users/alex/projects/app/README.md first.",
          "Old notes live at /home/alex/docs/notes.md and C:\\Users\\Alex\\notes\\todo.md.",
          "Check ~/scratch/out.txt and file:///tmp/report.html.",
          "Before use, run bootstrap.sh and install.sh.",
        ].join("\n"),
      }),
    );

    const rules = result.findings.map((finding) => finding.rule);
    expect(rules).toContain("local-path-macos");
    expect(rules).toContain("local-path-linux");
    expect(rules).toContain("local-path-windows");
    expect(rules).toContain("home-relative-path");
    expect(rules).toContain("file-url");
    expect(rules).toContain("install-script-reference");
    expect(result.findings.every((finding) => finding.severity === "warning")).toBe(true);
    expect(result.counts.errors).toBe(0);
    expect(result.counts.warnings).toBeGreaterThanOrEqual(6);
    expect(result.lintReport).toContain("WARN");
    expect(result.lintReport).not.toContain(
      "Blocking errors must be fixed before the ZIP can be downloaded.",
    );
    // The warning message should explain why install scripts are ignored.
    const scriptFinding = result.findings.find(
      (finding) => finding.rule === "install-script-reference",
    );
    expect(scriptFinding?.message).toContain("does not run dotfiles install scripts");
    expect(result.zip.length).toBeGreaterThan(0);
  });

  it("enforces count, length, and total byte limits at the boundaries", () => {
    const manySkills = Array.from({ length: MAX_SKILLS }, (_, index) => ({
      name: `skill-${index}`,
      description: "Does a useful thing.",
      body: "Step 1.",
    }));
    const atLimit = expectSuccess(
      buildCopilotDotfiles({
        owner: "octocat",
        repo: "copilot-dotfiles",
        skills: manySkills,
      }),
    );
    expect(atLimit.counts.skills).toBe(MAX_SKILLS);
    expect(atLimit.counts.files).toBe(MAX_SKILLS);

    const overSkills = buildCopilotDotfiles({
      owner: "octocat",
      repo: "copilot-dotfiles",
      skills: [...manySkills, { name: "one-more", description: "Too many." }],
    });
    expect(overSkills.ok).toBe(false);
    if (!overSkills.ok) {
      expect(overSkills.findings.map((finding) => finding.rule)).toContain("too-many-skills");
    }

    const manyAgents = Array.from({ length: MAX_AGENTS }, (_, index) => ({
      name: `agent-${index}`,
      description: "Reviews code.",
    }));
    const agentsAtLimit = expectSuccess(
      buildCopilotDotfiles({ owner: "octocat", repo: "copilot-dotfiles", agents: manyAgents }),
    );
    expect(agentsAtLimit.counts.agents).toBe(MAX_AGENTS);
    const overAgents = buildCopilotDotfiles({
      owner: "octocat",
      repo: "copilot-dotfiles",
      agents: [...manyAgents, { name: "one-more", description: "Too many." }],
    });
    expect(overAgents.ok).toBe(false);
    if (!overAgents.ok) {
      expect(overAgents.findings.map((finding) => finding.rule)).toContain("too-many-agents");
    }

    const nameAtLimit = "a".repeat(MAX_NAME_CHARS);
    const longBody = "x".repeat(MAX_BODY_CHARS);
    const boundariesOk = expectSuccess(
      buildCopilotDotfiles({
        owner: "octocat",
        repo: "copilot-dotfiles",
        skills: [
          {
            name: nameAtLimit,
            description: "d".repeat(MAX_DESCRIPTION_CHARS),
            body: longBody,
          },
        ],
      }),
    );
    expect(boundariesOk.counts.files).toBe(1);

    const tooLong = buildCopilotDotfiles({
      owner: "octocat",
      repo: "copilot-dotfiles",
      instructions: "x".repeat(20_001),
      skills: [
        {
          name: "a".repeat(MAX_NAME_CHARS + 1),
          description: "d".repeat(MAX_DESCRIPTION_CHARS + 1),
          body: "x".repeat(MAX_BODY_CHARS + 1),
        },
      ],
    });
    expect(tooLong.ok).toBe(false);
    if (!tooLong.ok) {
      const rules = tooLong.findings.map((finding) => finding.rule);
      expect(rules).toContain("instructions-too-long");
      expect(rules).toContain("skill-name-invalid");
      expect(rules).toContain("skill-description-too-long");
      expect(rules).toContain("skill-body-too-long");
    }

    const huge = buildCopilotDotfiles({
      owner: "octocat",
      repo: "copilot-dotfiles",
      instructions: "x".repeat(MAX_INPUT_BYTES + 1),
    });
    expect(huge.ok).toBe(false);
    if (!huge.ok) {
      expect(huge.findings.map((finding) => finding.rule)).toEqual(["input-too-large"]);
      expect(huge.error).toContain("byte limit");
    }
  });

  it("keeps Unicode, quotes, and YAML-sensitive text intact in Markdown files and ZIP entries", () => {
    const description = 'Draft "release: notes" for Café, 日本語, and 🚀. Use when: asked.';
    const body = [
      "---",
      "Keep this separator in the body, not in frontmatter.",
      'Quote: "hello" and backslash \\ stay intact.',
      "Unicode: お客様 — naïve 📦",
    ].join("\n");
    const input: ScaffoldInput = {
      owner: "octocat",
      repo: "copilot-dotfiles",
      instructions: "# 指示\n\n- Café ☕\n- 日本語\n",
      skills: [{ name: "unicode-skill", description, body }],
      agents: [
        {
          name: "unicode-agent",
          description: "Agent with tools and Unicode: こんにちは.",
          tools: ["read", "grep"],
          body: "Respond in 日本語 when asked.",
        },
      ],
    };
    const result = expectSuccess(buildCopilotDotfiles(input));
    const skill = result.files.find((file) => file.path.endsWith("SKILL.md"));
    expect(skill?.content).toContain(
      'description: "Draft \\"release: notes\\" for Café, 日本語, and 🚀. Use when: asked."',
    );
    expect(skill?.content).toContain('Quote: "hello" and backslash \\ stay intact.');
    expect(skill?.bytes).toBe(utf8Bytes(skill?.content ?? ""));
    const entries = readStoredZip(result.zip);
    expect(entries.map((entry) => entry.content)).toEqual(result.files.map((file) => file.content));
    const extractedSkill = entries.find((entry) => entry.path.endsWith("SKILL.md"));
    expect(extractedSkill?.content).toContain("お客様 — naïve 📦");
    expect(result.bundlePreview).toContain("Unicode: お客様 — naïve 📦");

    // The sample is a separate value and is not mutated by callers.
    const sample = createSampleInput();
    sample.skills?.push({ name: "extra", description: "Extra." });
    expect(SAMPLE_INPUT.skills).toHaveLength(1);
  });
});
