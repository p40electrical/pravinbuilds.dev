import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileArchive,
  FolderTree,
  Info,
  ListChecks,
  Plus,
  ShieldAlert,
  Terminal,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  buildCopilotDotfiles,
  createSampleInput,
  GOTCHA_NOTES,
  MAX_AGENTS,
  MAX_SKILLS,
  type ScaffoldInput,
  type ScaffoldResult,
} from "./logic";
import { meta } from "./meta";

const SHARE_HASH_LIMIT = 14_000;

type OutputTab = "commands" | "bundle" | "lint";

interface SkillDraft {
  id: string;
  name: string;
  description: string;
  body: string;
}

interface AgentDraft {
  id: string;
  name: string;
  description: string;
  tools: string;
  body: string;
}

interface SharedState {
  owner?: string;
  repo?: string;
  branch?: string;
  instructions?: string;
  skills?: Array<{ name?: string; description?: string; body?: string }>;
  agents?: Array<{
    name?: string;
    description?: string;
    tools?: string;
    body?: string;
  }>;
  tab?: OutputTab;
}

const TABS: { value: OutputTab; label: string; icon: typeof Terminal }[] = [
  { value: "commands", label: "gh commands", icon: Terminal },
  { value: "bundle", label: "Bundle preview", icon: FileArchive },
  { value: "lint", label: "Lint report", icon: ListChecks },
];

const fieldClass =
  "h-8 w-full min-w-0 rounded-md border border-border-default bg-surface px-2 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const labelClass = "flex min-w-0 flex-col gap-1 text-[11px] font-medium text-ink-muted";
const textareaClass =
  "ph-no-capture w-full min-w-0 resize-y rounded-md border border-border-default bg-canvas p-2.5 font-mono text-[12px] leading-5 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const secondaryButtonClass =
  "inline-flex h-8 items-center gap-1.5 rounded-md border border-border-default bg-surface px-2.5 text-xs font-medium text-ink transition-colors hover:border-accent disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

let draftSeq = 0;
function nextId(prefix: string): string {
  draftSeq += 1;
  return `${prefix}-${draftSeq}`;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} kB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

function tabTitle(tab: OutputTab): string {
  if (tab === "commands") return "gh repo create --private commands";
  if (tab === "bundle") return "Bundle preview (file tree and generated files)";
  return "Lint report";
}

function restoreTab(value: unknown): OutputTab | null {
  return value === "commands" || value === "bundle" || value === "lint" ? value : null;
}

export default function Tool() {
  const [owner, setOwner] = useState("");
  const [repo, setRepo] = useState("");
  const [branch, setBranch] = useState("main");
  const [instructions, setInstructions] = useState("");
  const [skills, setSkills] = useState<SkillDraft[]>([]);
  const [agents, setAgents] = useState<AgentDraft[]>([]);
  const [tab, setTab] = useState<OutputTab>("commands");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    decodeStateFromHash<SharedState>().then((restored) => {
      if (!restored) return;
      if (typeof restored.owner === "string") setOwner(restored.owner);
      if (typeof restored.repo === "string") setRepo(restored.repo);
      if (typeof restored.branch === "string") setBranch(restored.branch);
      if (typeof restored.instructions === "string") setInstructions(restored.instructions);
      if (Array.isArray(restored.skills)) {
        setSkills(
          restored.skills.map((skill) => ({
            id: nextId("skill"),
            name: typeof skill?.name === "string" ? skill.name : "",
            description: typeof skill?.description === "string" ? skill.description : "",
            body: typeof skill?.body === "string" ? skill.body : "",
          })),
        );
      }
      if (Array.isArray(restored.agents)) {
        setAgents(
          restored.agents.map((agent) => ({
            id: nextId("agent"),
            name: typeof agent?.name === "string" ? agent.name : "",
            description: typeof agent?.description === "string" ? agent.description : "",
            tools: typeof agent?.tools === "string" ? agent.tools : "",
            body: typeof agent?.body === "string" ? agent.body : "",
          })),
        );
      }
      const restoredTab = restoreTab(restored.tab);
      if (restoredTab) setTab(restoredTab);
    });
  }, []);

  const hasInput = useMemo(
    () =>
      Boolean(
        owner.trim() ||
          repo.trim() ||
          instructions.trim() ||
          skills.length > 0 ||
          agents.length > 0,
      ),
    [owner, repo, instructions, skills.length, agents.length],
  );

  const scaffoldInput = useMemo<ScaffoldInput>(
    () => ({
      owner,
      repo,
      branch,
      instructions,
      skills: skills.map((skill) => ({
        name: skill.name,
        description: skill.description,
        body: skill.body,
      })),
      agents: agents.map((agent) => ({
        name: agent.name,
        description: agent.description,
        tools: agent.tools,
        body: agent.body,
      })),
    }),
    [owner, repo, branch, instructions, skills, agents],
  );

  const result = useMemo<ScaffoldResult | null>(
    () => (hasInput ? buildCopilotDotfiles(scaffoldInput) : null),
    [hasInput, scaffoldInput],
  );

  const outputText = !result
    ? ""
    : tab === "lint"
      ? result.lintReport
      : result.ok
        ? tab === "commands"
          ? result.commands
          : result.bundlePreview
        : "";

  const visibleError = error ?? (result && !result.ok ? result.error : null);

  const shareState = useMemo(
    () => ({
      owner,
      repo,
      branch,
      instructions,
      skills: skills.map((skill) => ({
        name: skill.name,
        description: skill.description,
        body: skill.body,
      })),
      agents: agents.map((agent) => ({
        name: agent.name,
        description: agent.description,
        tools: agent.tools,
        body: agent.body,
      })),
      tab,
    }),
    [owner, repo, branch, instructions, skills, agents, tab],
  );

  const canShare = hasInput && JSON.stringify(shareState).length <= SHARE_HASH_LIMIT;

  const handleLoadExample = () => {
    const sample = createSampleInput();
    setOwner(sample.owner);
    setRepo(sample.repo);
    setBranch(sample.branch ?? "main");
    setInstructions(sample.instructions ?? "");
    setSkills(
      (sample.skills ?? []).map((skill) => ({
        id: nextId("skill"),
        name: skill.name,
        description: skill.description,
        body: skill.body ?? "",
      })),
    );
    setAgents(
      (sample.agents ?? []).map((agent) => ({
        id: nextId("agent"),
        name: agent.name,
        description: agent.description,
        tools: Array.isArray(agent.tools) ? agent.tools.join(", ") : (agent.tools ?? ""),
        body: agent.body ?? "",
      })),
    );
    setTab("commands");
    setError(null);
  };

  const handleClear = () => {
    setOwner("");
    setRepo("");
    setBranch("main");
    setInstructions("");
    setSkills([]);
    setAgents([]);
    setTab("commands");
    setError(null);
  };

  const handleDownload = () => {
    if (!result?.ok) {
      setError("Fix the blocking lint errors before downloading the ZIP.");
      return;
    }
    const copy = new Uint8Array(result.zip.length);
    copy.set(result.zip);
    const blob = new Blob([copy.buffer], { type: "application/zip" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = result.zipFileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const updateSkill = (id: string, patch: Partial<Omit<SkillDraft, "id">>) => {
    setError(null);
    setSkills((current) =>
      current.map((skill) => (skill.id === id ? { ...skill, ...patch } : skill)),
    );
  };

  const updateAgent = (id: string, patch: Partial<Omit<AgentDraft, "id">>) => {
    setError(null);
    setAgents((current) =>
      current.map((agent) => (agent.id === id ? { ...agent, ...patch } : agent)),
    );
  };

  const addSkill = () => {
    setError(null);
    setSkills((current) =>
      current.length >= MAX_SKILLS
        ? current
        : [...current, { id: nextId("skill"), name: "", description: "", body: "" }],
    );
  };

  const addAgent = () => {
    setError(null);
    setAgents((current) =>
      current.length >= MAX_AGENTS
        ? current
        : [...current, { id: nextId("agent"), name: "", description: "", tools: "", body: "" }],
    );
  };

  const downloadToolbar = (
    <button
      type="button"
      onClick={handleDownload}
      disabled={!result?.ok}
      className={secondaryButtonClass}
    >
      <Download size={14} strokeWidth={1.75} />
      Download ZIP
    </button>
  );

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Validate & build"
      outputText={outputText}
      error={visibleError}
      extraToolbar={downloadToolbar}
      onRun={() => {
        if (!hasInput) {
          setError("Fill in the repository owner and name, or click Load Example.");
          return;
        }
        setError(null);
      }}
      onLoadExample={handleLoadExample}
      onClear={handleClear}
      onShareState={canShare ? async () => encodeStateToHash(shareState) : undefined}
    >
      <div className="flex min-w-0 flex-col gap-3">
        <div
          className="ph-no-capture rounded-md border border-border-default bg-subtle p-3"
          data-ph-no-capture
        >
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <label className={labelClass}>
              GitHub owner (user or org)
              <input
                type="text"
                aria-label="GitHub owner"
                value={owner}
                onChange={(event) => {
                  setOwner(event.target.value);
                  setError(null);
                }}
                placeholder="octocat"
                autoComplete="off"
                spellCheck={false}
                className={fieldClass}
              />
            </label>
            <label className={labelClass}>
              Repository name
              <input
                type="text"
                aria-label="Repository name"
                value={repo}
                onChange={(event) => {
                  setRepo(event.target.value);
                  setError(null);
                }}
                placeholder="copilot-dotfiles"
                autoComplete="off"
                spellCheck={false}
                className={fieldClass}
              />
            </label>
            <label className={labelClass}>
              Default branch
              <input
                type="text"
                aria-label="Default branch"
                value={branch}
                onChange={(event) => {
                  setBranch(event.target.value);
                  setError(null);
                }}
                placeholder="main"
                autoComplete="off"
                spellCheck={false}
                className={`${fieldClass} font-mono`}
              />
            </label>
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-ink-muted">
            The ZIP contains only <code className="font-mono">.copilot/</code>. When that folder
            exists at the repository root, Copilot copies the whole repository into the sandbox home
            directory, so keep unrelated files and secrets out.
          </p>
        </div>

        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="copilot-instructions-input" className="font-medium text-ink">
            Personal instructions (.copilot/copilot-instructions.md)
          </label>
          <span className="font-mono text-[11px] tabular-nums">
            {instructions.length.toLocaleString("en-US")} chars
          </span>
        </div>
        <textarea
          id="copilot-instructions-input"
          value={instructions}
          onChange={(event) => {
            setInstructions(event.target.value);
            setError(null);
          }}
          spellCheck={false}
          placeholder={
            "# Personal instructions\n\n- Keep answers short and direct.\n- Prefer TypeScript examples unless the repository uses another language."
          }
          className={`${textareaClass} min-h-[140px] bg-canvas text-[13px] leading-6`}
          data-ph-no-capture
        />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-medium text-ink">
            Skills{" "}
            <span className="font-normal text-ink-muted">
              (.copilot/skills/&lt;name&gt;/SKILL.md)
            </span>
          </span>
          <button
            type="button"
            onClick={addSkill}
            disabled={skills.length >= MAX_SKILLS}
            className={secondaryButtonClass}
          >
            <Plus size={14} strokeWidth={1.75} />
            Add skill
          </button>
        </div>
        {skills.length === 0 && (
          <p className="rounded-md border border-dashed border-border-default bg-surface px-3 py-2 text-[11px] leading-relaxed text-ink-muted">
            No skills yet. Add one to create{" "}
            <code className="font-mono">.copilot/skills/&lt;name&gt;/SKILL.md</code> with{" "}
            <code className="font-mono">name</code> and{" "}
            <code className="font-mono">description</code> frontmatter.
          </p>
        )}
        {skills.map((skill, index) => (
          <div
            key={skill.id}
            className="ph-no-capture rounded-md border border-border-default bg-subtle p-3"
            data-ph-no-capture
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-ink">Skill {index + 1}</span>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setSkills((current) => current.filter((item) => item.id !== skill.id));
                }}
                aria-label={`Remove skill ${index + 1}`}
                className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-medium text-ink-muted transition-colors hover:bg-surface hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <Trash2 size={13} strokeWidth={1.75} />
                Remove
              </button>
            </div>
            <div className="mt-2 grid grid-cols-1 gap-2">
              <label className={labelClass}>
                Skill name (folder name)
                <input
                  type="text"
                  aria-label={`Skill ${index + 1} name`}
                  value={skill.name}
                  onChange={(event) => updateSkill(skill.id, { name: event.target.value })}
                  placeholder="release-notes"
                  autoComplete="off"
                  spellCheck={false}
                  className={`${fieldClass} font-mono`}
                />
              </label>
              <label className={labelClass}>
                Description (what it does and when to use it)
                <input
                  type="text"
                  aria-label={`Skill ${index + 1} description`}
                  value={skill.description}
                  onChange={(event) => updateSkill(skill.id, { description: event.target.value })}
                  placeholder="Draft release notes from merged pull requests. Use when asked to prepare a release."
                  autoComplete="off"
                  className={fieldClass}
                />
              </label>
              <label className={labelClass}>
                Instructions (Markdown body)
                <textarea
                  aria-label={`Skill ${index + 1} instructions`}
                  value={skill.body}
                  onChange={(event) => updateSkill(skill.id, { body: event.target.value })}
                  rows={4}
                  spellCheck={false}
                  placeholder={
                    "## Steps\n\n1. Read merged pull requests since the last release tag.\n2. Group changes into Added, Changed, Fixed, and Security."
                  }
                  className={textareaClass}
                  data-ph-no-capture
                />
              </label>
            </div>
          </div>
        ))}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-medium text-ink">
            Agents{" "}
            <span className="font-normal text-ink-muted">
              (.copilot/agents/&lt;name&gt;.agent.md)
            </span>
          </span>
          <button
            type="button"
            onClick={addAgent}
            disabled={agents.length >= MAX_AGENTS}
            className={secondaryButtonClass}
          >
            <Plus size={14} strokeWidth={1.75} />
            Add agent
          </button>
        </div>
        {agents.length === 0 && (
          <p className="rounded-md border border-dashed border-border-default bg-surface px-3 py-2 text-[11px] leading-relaxed text-ink-muted">
            No agents yet. Add one to create{" "}
            <code className="font-mono">.copilot/agents/&lt;name&gt;.agent.md</code>. The agent ID
            comes from the file name; add optional tools only when you want to restrict access.
          </p>
        )}
        {agents.map((agent, index) => (
          <div
            key={agent.id}
            className="ph-no-capture rounded-md border border-border-default bg-subtle p-3"
            data-ph-no-capture
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-ink">Agent {index + 1}</span>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setAgents((current) => current.filter((item) => item.id !== agent.id));
                }}
                aria-label={`Remove agent ${index + 1}`}
                className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-medium text-ink-muted transition-colors hover:bg-surface hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <Trash2 size={13} strokeWidth={1.75} />
                Remove
              </button>
            </div>
            <div className="mt-2 grid grid-cols-1 gap-2">
              <label className={labelClass}>
                Agent name (becomes &lt;name&gt;.agent.md)
                <input
                  type="text"
                  aria-label={`Agent ${index + 1} name`}
                  value={agent.name}
                  onChange={(event) => updateAgent(agent.id, { name: event.target.value })}
                  placeholder="reviewer"
                  autoComplete="off"
                  spellCheck={false}
                  className={`${fieldClass} font-mono`}
                />
              </label>
              <label className={labelClass}>
                Description (expertise and when to delegate)
                <input
                  type="text"
                  aria-label={`Agent ${index + 1} description`}
                  value={agent.description}
                  onChange={(event) => updateAgent(agent.id, { description: event.target.value })}
                  placeholder="Reviews a change for bugs, missing tests, and risky behavior. Use when asked for a code review."
                  autoComplete="off"
                  className={fieldClass}
                />
              </label>
              <label className={labelClass}>
                Tools (optional, comma-separated; leave empty for all tools)
                <input
                  type="text"
                  aria-label={`Agent ${index + 1} tools`}
                  value={agent.tools}
                  onChange={(event) => updateAgent(agent.id, { tools: event.target.value })}
                  placeholder="read, grep, edit"
                  autoComplete="off"
                  spellCheck={false}
                  className={`${fieldClass} font-mono`}
                />
              </label>
              <label className={labelClass}>
                Instructions (Markdown body)
                <textarea
                  aria-label={`Agent ${index + 1} instructions`}
                  value={agent.body}
                  onChange={(event) => updateAgent(agent.id, { body: event.target.value })}
                  rows={4}
                  spellCheck={false}
                  placeholder={
                    "Review the requested change and report findings in this order:\n\n1. Correctness bugs.\n2. Missing tests."
                  }
                  className={textareaClass}
                  data-ph-no-capture
                />
              </label>
            </div>
          </div>
        ))}
      </div>

      <div className="flex min-w-0 flex-col gap-3">
        <output
          className="ph-no-capture rounded-md border border-border-default bg-subtle px-3 py-2.5 text-xs text-ink"
          data-ph-no-capture
        >
          {result ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">
                  {result.ok
                    ? `${result.repository} · ${plural(result.counts.files, "file")}`
                    : `${plural(result.counts.errors, "blocking error")} to fix`}
                </span>
                {result.ok ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-success">
                    <CheckCircle2 size={13} strokeWidth={1.75} />
                    ZIP ready
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-danger">
                    <ShieldAlert size={13} strokeWidth={1.75} />
                    ZIP blocked
                  </span>
                )}
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div className="rounded border border-border-default bg-surface px-2 py-1.5">
                  <div className="text-[10px] uppercase tracking-wide text-ink-muted">Files</div>
                  <div className="font-mono text-[13px] tabular-nums text-ink">
                    {result.counts.files}
                  </div>
                </div>
                <div className="rounded border border-border-default bg-surface px-2 py-1.5">
                  <div className="text-[10px] uppercase tracking-wide text-ink-muted">ZIP size</div>
                  <div className="font-mono text-[13px] tabular-nums text-ink">
                    {result.ok
                      ? formatBytes(result.counts.zipBytes)
                      : formatBytes(result.counts.bytes)}
                  </div>
                </div>
                <div className="rounded border border-border-default bg-surface px-2 py-1.5">
                  <div className="text-[10px] uppercase tracking-wide text-ink-muted">
                    Skills / agents
                  </div>
                  <div className="font-mono text-[13px] tabular-nums text-ink">
                    {result.counts.skills} / {result.counts.agents}
                  </div>
                </div>
                <div className="rounded border border-border-default bg-surface px-2 py-1.5">
                  <div className="text-[10px] uppercase tracking-wide text-ink-muted">Warnings</div>
                  <div className="font-mono text-[13px] tabular-nums text-ink">
                    {result.counts.warnings}
                  </div>
                </div>
              </div>
            </>
          ) : (
            <span className="flex items-start gap-2 text-ink-muted">
              <Info size={14} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />
              <span>
                Enter an owner and repository name, or click Load Example to scaffold the official{" "}
                <code className="font-mono">.copilot/</code> layout with one skill and one agent.
              </span>
            </span>
          )}
        </output>

        <button
          type="button"
          onClick={handleDownload}
          disabled={!result?.ok}
          className="inline-flex h-9 items-center justify-center gap-1.5 rounded-md bg-accent px-3 text-xs font-medium text-white transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:text-sm"
        >
          <Download size={15} strokeWidth={1.75} />
          {result?.ok ? `Download ${result.zipFileName}` : "Download ZIP"}
        </button>

        {result && result.findings.length > 0 && (
          <div
            className="ph-no-capture rounded-md border border-border-default bg-surface p-3"
            data-ph-no-capture
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-ink">Lint findings</span>
              <span className="font-mono text-[11px] tabular-nums text-ink-muted">
                {result.counts.errors} errors · {result.counts.warnings} warnings
              </span>
            </div>
            <ul className="mt-2 space-y-2">
              {result.findings.slice(0, 40).map((finding) => {
                const location =
                  finding.line !== undefined
                    ? `${finding.file}:${finding.line}${finding.column !== undefined ? `:${finding.column}` : ""}`
                    : finding.file;
                return (
                  <li
                    key={`${finding.rule}-${finding.file}-${finding.line ?? ""}-${finding.column ?? ""}`}
                    className="rounded border border-border-default bg-subtle p-2 text-[11px] leading-relaxed"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium ${
                          finding.severity === "error"
                            ? "border-danger/30 bg-danger/10 text-danger"
                            : "border-border-default bg-surface text-ink"
                        }`}
                      >
                        {finding.severity === "error" ? (
                          <ShieldAlert size={11} strokeWidth={1.75} />
                        ) : (
                          <AlertTriangle size={11} strokeWidth={1.75} />
                        )}
                        {finding.severity === "error" ? "Error" : "Warning"}
                      </span>
                      <span className="font-mono text-ink-muted">{finding.rule}</span>
                    </div>
                    <p className="mt-1 text-ink">{finding.message}</p>
                    {finding.fix && <p className="mt-1 text-ink-muted">Fix: {finding.fix}</p>}
                    <p className="mt-1 break-all font-mono text-[10px] text-ink-muted">
                      {location}
                    </p>
                  </li>
                );
              })}
            </ul>
            {result.findings.length > 40 && (
              <p className="mt-2 text-[11px] leading-relaxed text-ink-muted">
                Showing the first 40 of {result.findings.length} findings. The Lint report tab has
                the full list.
              </p>
            )}
            {result.counts.errors > 0 && (
              <p className="mt-2 text-[11px] leading-relaxed text-danger">
                Fix blocking errors to enable the ZIP download.
              </p>
            )}
          </div>
        )}

        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tool-output" className="font-medium text-ink">
            {tabTitle(tab)}
          </label>
          <div className="inline-flex flex-wrap rounded-md border border-border-default bg-subtle p-0.5 text-[11px]">
            {TABS.map((option) => {
              const Icon = option.icon;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={tab === option.value}
                  onClick={() => setTab(option.value)}
                  className={`inline-flex items-center gap-1 rounded px-2 py-1 font-medium transition-colors ${
                    tab === option.value
                      ? "bg-surface text-ink shadow-sm"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  <Icon size={12} strokeWidth={1.75} />
                  {option.label}
                </button>
              );
            })}
          </div>
        </div>

        <textarea
          id="tool-output"
          readOnly
          value={outputText}
          spellCheck={false}
          placeholder="Load Example to see the file tree, gh repo create --private commands, and lint report."
          className="ph-no-capture min-h-[300px] w-full min-w-0 flex-1 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[420px]"
          data-ph-no-capture
        />

        <div className="rounded-md border border-border-default bg-surface p-3 text-[11px] leading-relaxed text-ink-muted">
          <div className="flex items-center gap-1.5 text-xs font-medium text-ink">
            <FolderTree size={14} strokeWidth={1.75} className="text-accent" />
            Four setup gotchas to keep in mind
          </div>
          <ul className="mt-2 space-y-1.5">
            {GOTCHA_NOTES.map((note) => (
              <li key={note.title}>
                <span className="font-medium text-ink">{note.title}:</span> {note.detail}
              </li>
            ))}
          </ul>
        </div>

        <p className="text-[11px] leading-relaxed text-ink-muted">
          File formats match the GitHub Copilot CLI personal customizations guide and the Copilot
          Cloud dotfiles documentation checked 2026-12-19. The ZIP is built in this tab and is not
          uploaded.
        </p>
      </div>
    </ToolWorkspace>
  );
}
