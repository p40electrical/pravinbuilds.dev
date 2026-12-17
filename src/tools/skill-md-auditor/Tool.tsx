import {
  AlertTriangle,
  Braces,
  CheckCircle2,
  FileText,
  FolderOpen,
  Globe,
  Info,
  ListChecks,
  Package,
  ShieldAlert,
  Terminal,
  Upload,
  X,
} from "lucide-react";
import { type ChangeEvent, type DragEvent, useEffect, useMemo, useRef, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  type AuditResult,
  auditSkill,
  auditSkillFiles,
  SAMPLE_INPUT,
  type Severity,
  type SkillFile,
} from "./logic";
import { meta } from "./meta";

const SHARE_HASH_LIMIT = 14_000;
const MAX_UI_FILE_BYTES = 262_144;
const MAX_UI_FILES = 80;
const MAX_RENDERED_FINDINGS = 150;

const BINARY_EXT_RE =
  /\.(?:png|jpe?g|gif|webp|ico|bmp|pdf|zip|gz|tgz|tar|7z|rar|exe|dll|so|dylib|woff2?|ttf|otf|eot|mp3|mp4|mov|avi|webm|wav|ogg|wasm|class|jar|bin)$/i;

type OutputFormat = "report" | "json";
type TabKey = "findings" | "urls" | "commands" | "dependencies" | "references";

const TABS: { key: TabKey; label: string }[] = [
  { key: "findings", label: "Findings" },
  { key: "urls", label: "URLs" },
  { key: "commands", label: "Commands" },
  { key: "dependencies", label: "Dependencies" },
  { key: "references", label: "References" },
];

function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count.toLocaleString("en-US")} ${count === 1 ? singular : pluralForm}`;
}

function severityTone(severity: Severity): string {
  if (severity === "critical" || severity === "high") {
    return "border-danger/30 bg-danger/10 text-danger";
  }
  if (severity === "medium") {
    return "border-border-default bg-surface text-ink";
  }
  return "border-border-default bg-subtle text-ink-muted";
}

function verdictTone(verdict: "critical" | "high" | "review" | "low" | "clean"): string {
  if (verdict === "critical" || verdict === "high") return "border-danger/30 bg-danger/10";
  if (verdict === "clean") return "border-success/30 bg-success/10";
  return "border-border-default bg-surface";
}

function verdictIcon(verdict: "critical" | "high" | "review" | "low" | "clean") {
  if (verdict === "critical" || verdict === "high") {
    return <ShieldAlert size={14} strokeWidth={1.75} className="text-danger" />;
  }
  if (verdict === "clean") {
    return <CheckCircle2 size={14} strokeWidth={1.75} className="text-success" />;
  }
  return <AlertTriangle size={14} strokeWidth={1.75} className="text-accent" />;
}

function tabCount(result: AuditResult | null, tab: TabKey): number {
  if (!result?.ok) return 0;
  if (tab === "findings") return result.findings.length;
  if (tab === "urls") return result.urls.length;
  if (tab === "commands") return result.commands.length;
  if (tab === "dependencies") return result.dependencies.length;
  return result.localReferences.length;
}

function filePath(file: File): string {
  const relative = (file as File & { webkitRelativePath?: string }).webkitRelativePath;
  return (relative || file.name).replace(/\\/g, "/");
}

export default function Tool() {
  const [input, setInput] = useState("");
  const [bundleFiles, setBundleFiles] = useState<SkillFile[]>([]);
  const [bundleNote, setBundleNote] = useState<string | null>(null);
  const [format, setFormat] = useState<OutputFormat>("report");
  const [tab, setTab] = useState<TabKey>("findings");
  const [error, setError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const folderInput = folderInputRef.current;
    if (folderInput) {
      folderInput.setAttribute("webkitdirectory", "");
      folderInput.setAttribute("directory", "");
    }
  }, []);

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      setInput(chained);
      return;
    }
    decodeStateFromHash<{ input?: string; format?: OutputFormat }>().then((restored) => {
      if (!restored) return;
      if (restored.format === "json" || restored.format === "report") setFormat(restored.format);
      if (typeof restored.input === "string" && restored.input) setInput(restored.input);
    });
  }, []);

  const hasBundleSkill = useMemo(
    () => bundleFiles.some((file) => /(^|\/)SKILL\.md$/i.test(file.path)),
    [bundleFiles],
  );

  const result = useMemo<AuditResult | null>(() => {
    if (bundleFiles.length > 0) {
      if (hasBundleSkill) return auditSkillFiles(bundleFiles);
      if (input.trim()) {
        return auditSkill(input, { files: bundleFiles.map((file) => file.path) });
      }
      return auditSkillFiles(bundleFiles);
    }
    if (!input.trim()) return null;
    return auditSkill(input);
  }, [input, bundleFiles, hasBundleSkill]);

  const outputText = result?.ok ? (format === "json" ? result.json : result.report) : "";
  const visibleError =
    error ??
    (result && !result.ok && (input.trim().length > 0 || bundleFiles.length > 0)
      ? result.error
      : null);

  const handleSelectedFiles = async (list: FileList | File[]) => {
    const entries = Array.from(list);
    const accepted: SkillFile[] = [];
    let skipped = 0;

    for (const file of entries) {
      if (accepted.length >= MAX_UI_FILES) {
        skipped += 1;
        continue;
      }
      const path = filePath(file);
      if (BINARY_EXT_RE.test(path) || file.size > MAX_UI_FILE_BYTES) {
        skipped += 1;
        continue;
      }
      try {
        const text = await file.text();
        accepted.push({ path, content: text });
      } catch {
        skipped += 1;
      }
    }

    if (accepted.length === 0) {
      setBundleNote(
        "No readable text files were selected. Binary files and files over 256 KB are skipped.",
      );
      return;
    }
    setBundleFiles(accepted);
    setBundleNote(
      skipped > 0
        ? `Loaded ${plural(accepted.length, "file")}. Skipped ${plural(skipped, "binary or oversized file")}.`
        : `Loaded ${plural(accepted.length, "file")}.`,
    );
    setError(null);
    setTab("findings");
  };

  const handleFileInput = (event: ChangeEvent<HTMLInputElement>) => {
    if (event.target.files && event.target.files.length > 0) {
      void handleSelectedFiles(event.target.files);
    }
    event.target.value = "";
  };

  const handleDrop = (event: DragEvent<HTMLFieldSetElement>) => {
    event.preventDefault();
    setDragActive(false);
    if (event.dataTransfer.files && event.dataTransfer.files.length > 0) {
      void handleSelectedFiles(event.dataTransfer.files);
    }
  };

  const clearFiles = () => {
    setBundleFiles([]);
    setBundleNote(null);
  };

  const samplePaths = bundleFiles
    .slice(0, 3)
    .map((file) => file.path)
    .join(", ");

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Audit"
      chainTargets={meta.chainTargets}
      outputText={outputText}
      error={visibleError}
      onRun={() => {
        if (bundleFiles.length === 0 && !input.trim()) {
          setError("Paste a SKILL.md file, load the example, or select a skill folder first.");
          return;
        }
        if (result && !result.ok) {
          setError(result.error);
          return;
        }
        setError(null);
      }}
      onLoadExample={() => {
        clearFiles();
        setInput(SAMPLE_INPUT);
        setFormat("report");
        setTab("findings");
        setError(null);
      }}
      onClear={() => {
        setInput("");
        clearFiles();
        setFormat("report");
        setTab("findings");
        setError(null);
      }}
      onShareState={async () =>
        encodeStateToHash({
          input: input.length <= SHARE_HASH_LIMIT ? input : "",
          format,
        })
      }
    >
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="skill-input" className="font-medium text-ink">
            SKILL.md text or selected skill folder
          </label>
          <span className="font-mono text-[11px] tabular-nums">
            {bundleFiles.length > 0
              ? `${plural(bundleFiles.length, "file")} loaded`
              : result?.ok
                ? plural(result.skills.length, "SKILL.md")
                : "paste or select a folder"}
          </span>
        </div>

        <fieldset
          aria-label="Skill file dropzone"
          onDragOver={(event) => {
            event.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={handleDrop}
          data-ph-no-capture
          className={`ph-no-capture m-0 flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-md border border-dashed px-3 py-2.5 text-[11px] transition-colors ${
            dragActive
              ? "border-accent bg-accent/10 text-ink"
              : "border-border-default bg-subtle text-ink-muted"
          }`}
        >
          <div className="flex min-w-0 items-start gap-2">
            <Upload size={13} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />
            <span className="min-w-0 leading-relaxed">
              {bundleFiles.length > 0 ? (
                <>
                  <span className="block font-medium text-ink">
                    {samplePaths}
                    {bundleFiles.length > 3 ? ` +${bundleFiles.length - 3} more` : ""}
                  </span>
                  <span className="block">
                    {hasBundleSkill
                      ? "Auditing the selected files. Local references and bundled manifests are checked."
                      : "No SKILL.md selected yet; these paths are used to check references in the pasted SKILL.md."}
                  </span>
                </>
              ) : (
                "Drop files or a skill folder here, or choose files. Binary files and files over 256 KB are skipped."
              )}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex h-7 items-center gap-1 rounded border border-border-default bg-surface px-2 text-[11px] font-medium text-ink transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <FileText size={12} strokeWidth={1.75} />
              Choose files
            </button>
            <button
              type="button"
              onClick={() => folderInputRef.current?.click()}
              className="inline-flex h-7 items-center gap-1 rounded border border-border-default bg-surface px-2 text-[11px] font-medium text-ink transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <FolderOpen size={12} strokeWidth={1.75} />
              Choose folder
            </button>
            {bundleFiles.length > 0 && (
              <button
                type="button"
                onClick={clearFiles}
                className="inline-flex h-7 items-center gap-1 rounded px-2 text-[11px] font-medium text-ink-muted transition-colors hover:bg-surface hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <X size={12} strokeWidth={1.75} />
                Remove files
              </button>
            )}
          </div>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="sr-only"
            aria-label="Choose skill files"
            onChange={handleFileInput}
          />
          <input
            ref={folderInputRef}
            type="file"
            multiple
            className="sr-only"
            aria-label="Choose skill folder"
            onChange={handleFileInput}
          />
        </fieldset>

        {bundleNote && <p className="text-[11px] leading-relaxed text-ink-muted">{bundleNote}</p>}

        <textarea
          id="skill-input"
          value={input}
          onChange={(event) => {
            setInput(event.target.value);
            setError(null);
          }}
          spellCheck={false}
          placeholder={
            "---\nname: my-skill\ndescription: What this skill does and when to use it.\n---\n\nPaste SKILL.md text here, or select the skill folder above..."
          }
          className="ph-no-capture min-h-[300px] w-full min-w-0 resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[13px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          data-ph-no-capture
        />

        <p className="text-[11px] leading-relaxed text-ink-muted">
          One or more pasted SKILL.md files are split at their frontmatter. Select the whole skill
          folder to check whether referenced scripts and references exist and to scan{" "}
          <code className="font-mono text-[11px]">package.json</code> and{" "}
          <code className="font-mono text-[11px]">requirements.txt</code>. Links are never opened.
        </p>
      </div>

      <div className="flex min-w-0 flex-col gap-3">
        {!result && (
          <div className="flex items-start gap-2 rounded-md border border-border-default bg-subtle px-3 py-2.5 text-xs text-ink">
            <span className="mt-0.5 shrink-0 rounded bg-accent/10 p-1 text-accent">
              <Info size={12} strokeWidth={1.75} />
            </span>
            <span className="min-w-0">
              <span className="block font-medium">Waiting for a SKILL.md</span>
              <span className="mt-0.5 block leading-relaxed text-ink-muted">
                Paste a skill, select its folder, or click Load Example to audit a skill with hidden
                links and risky commands.
              </span>
            </span>
          </div>
        )}

        {result && !result.ok && (
          <div className="flex items-start gap-2 rounded-md border border-danger/30 bg-danger/10 px-3 py-2.5 text-xs text-danger">
            <AlertTriangle size={14} strokeWidth={1.75} className="mt-0.5 shrink-0" />
            <span className="min-w-0 leading-relaxed">{result.error}</span>
          </div>
        )}

        {result?.ok && (
          <>
            <div
              className={`ph-no-capture flex items-start gap-2 rounded-md border px-3 py-2.5 text-xs text-ink ${verdictTone(result.verdict)}`}
              data-ph-no-capture
            >
              <span className="mt-0.5 shrink-0 rounded bg-surface/70 p-1">
                {verdictIcon(result.verdict)}
              </span>
              <span className="min-w-0">
                <span className="block font-medium">{result.verdictText}</span>
                <span className="mt-1 block font-mono text-[10px] tabular-nums text-ink-muted">
                  {plural(result.stats.skillFiles, "SKILL.md")} ·{" "}
                  {plural(result.stats.companionFiles, "companion file")} ·{" "}
                  {plural(result.stats.urls, "URL")} · {plural(result.stats.commands, "command")} ·{" "}
                  {plural(result.stats.dependencies, "dependency")}
                </span>
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-medium">
              {(
                [
                  ["critical", result.counts.critical],
                  ["high", result.counts.high],
                  ["medium", result.counts.medium],
                  ["low", result.counts.low],
                  ["info", result.counts.info],
                ] as [Severity, number][]
              ).map(([severity, count]) => (
                <span
                  key={severity}
                  className={`rounded border px-1.5 py-0.5 font-mono uppercase tracking-wide tabular-nums ${severityTone(severity)}`}
                >
                  {count} {severity}
                </span>
              ))}
            </div>

            <div className="flex min-w-0 gap-1 overflow-x-auto rounded-md border border-border-default bg-subtle p-1 text-[11px]">
              {TABS.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  aria-pressed={tab === item.key}
                  onClick={() => setTab(item.key)}
                  className={`inline-flex h-7 shrink-0 items-center gap-1.5 rounded px-2 font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                    tab === item.key
                      ? "bg-surface text-ink shadow-sm"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  {item.label}
                  <span className="font-mono text-[10px] tabular-nums text-ink-muted">
                    {tabCount(result, item.key)}
                  </span>
                </button>
              ))}
            </div>

            <div
              className="ph-no-capture min-h-[180px] min-w-0 rounded-md border border-border-default bg-subtle p-2.5"
              data-ph-no-capture
            >
              {tab === "findings" && (
                <div className="flex max-h-72 flex-col gap-1.5 overflow-y-auto pr-1">
                  {result.findings.length === 0 ? (
                    <div className="flex items-start gap-2 px-1 py-2 text-xs text-ink-muted">
                      <CheckCircle2
                        size={14}
                        strokeWidth={1.75}
                        className="mt-0.5 shrink-0 text-success"
                      />
                      <span>
                        No findings from these checks. Review the URLs, commands, and references
                        tabs.
                      </span>
                    </div>
                  ) : (
                    result.findings.slice(0, MAX_RENDERED_FINDINGS).map((finding) => (
                      <div
                        key={`${finding.rule}|${finding.file}|${finding.line}|${finding.evidence ?? finding.title}`}
                        className="min-w-0 rounded-md border border-border-default bg-surface p-2.5 text-[11px] leading-relaxed"
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wide ${severityTone(finding.severity)}`}
                          >
                            {finding.severity}
                          </span>
                          <span className="font-mono text-[10px] text-ink-muted">
                            {finding.file}:{finding.line}
                          </span>
                          <span className="font-mono text-[10px] text-ink-muted">
                            ({finding.rule})
                          </span>
                        </div>
                        <div className="mt-1 font-medium text-ink">{finding.title}</div>
                        {finding.evidence && (
                          <pre className="mt-1 max-h-24 overflow-y-auto whitespace-pre-wrap break-all rounded bg-subtle px-2 py-1 font-mono text-[10px] text-ink">
                            {finding.evidence}
                          </pre>
                        )}
                        <p className="mt-1 text-ink-muted">{finding.detail}</p>
                        {finding.fix && <p className="mt-1 text-ink-muted">Fix: {finding.fix}</p>}
                      </div>
                    ))
                  )}
                  {result.findings.length > MAX_RENDERED_FINDINGS && (
                    <p className="px-1 text-[11px] text-ink-muted">
                      Showing the first {MAX_RENDERED_FINDINGS} of {result.findings.length}{" "}
                      findings. The report and JSON output include every listed finding.
                    </p>
                  )}
                </div>
              )}

              {tab === "urls" && (
                <div className="flex max-h-72 flex-col gap-1.5 overflow-y-auto pr-1">
                  {result.urls.length === 0 ? (
                    <p className="px-1 py-2 text-xs text-ink-muted">No URLs found.</p>
                  ) : (
                    result.urls.map((url) => (
                      <div
                        key={`${url.file}|${url.line}|${url.url}|${url.hiddenIn}`}
                        className="min-w-0 rounded-md border border-border-default bg-surface px-2.5 py-2 text-[11px] leading-relaxed"
                      >
                        <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-ink-muted">
                          <Globe size={12} strokeWidth={1.75} className="shrink-0 text-accent" />
                          <span className="font-medium text-ink">{url.host}</span>
                          <span className="font-mono">action: {url.action}</span>
                          {url.hiddenIn !== "plain" && (
                            <span className="rounded border border-danger/30 bg-danger/10 px-1.5 py-0.5 font-mono text-danger">
                              hidden in {url.hiddenIn}
                            </span>
                          )}
                          <span className="font-mono">
                            {url.file}:{url.line}
                          </span>
                        </div>
                        <div className="mt-1 break-all font-mono text-[10px] text-ink">
                          {url.url}
                        </div>
                        {url.reasons.length > 0 && (
                          <div className="mt-1 text-[10px] text-ink-muted">
                            {url.reasons.join(" · ")}
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              )}

              {tab === "commands" && (
                <div className="flex max-h-72 flex-col gap-1.5 overflow-y-auto pr-1">
                  {result.commands.length === 0 ? (
                    <p className="px-1 py-2 text-xs text-ink-muted">No shell commands extracted.</p>
                  ) : (
                    result.commands.map((command) => (
                      <div
                        key={`${command.file}|${command.line}|${command.command}`}
                        className="min-w-0 rounded-md border border-border-default bg-surface px-2.5 py-2 text-[11px]"
                      >
                        <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-ink-muted">
                          <Terminal size={12} strokeWidth={1.75} className="shrink-0 text-accent" />
                          <span className="rounded border border-border-default bg-subtle px-1.5 py-0.5 font-mono">
                            {command.category}
                          </span>
                          {command.pipeToShell && (
                            <span className="rounded border border-danger/30 bg-danger/10 px-1.5 py-0.5 font-mono text-danger">
                              pipe-to-shell
                            </span>
                          )}
                          <span className="font-mono">
                            {command.file}:{command.line}
                          </span>
                        </div>
                        <pre className="mt-1 whitespace-pre-wrap break-all font-mono text-[10px] text-ink">
                          {command.command}
                        </pre>
                      </div>
                    ))
                  )}
                </div>
              )}

              {tab === "dependencies" && (
                <div className="flex max-h-72 flex-col gap-1.5 overflow-y-auto pr-1">
                  {result.dependencies.length === 0 ? (
                    <p className="px-1 py-2 text-xs text-ink-muted">
                      No package installs or manifest dependencies found.
                    </p>
                  ) : (
                    result.dependencies.map((dep) => (
                      <div
                        key={`${dep.file}|${dep.line}|${dep.ecosystem}|${dep.name}|${dep.version ?? ""}|${dep.source}`}
                        className="min-w-0 rounded-md border border-border-default bg-surface px-2.5 py-2 text-[11px]"
                      >
                        <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-ink-muted">
                          <Package size={12} strokeWidth={1.75} className="shrink-0 text-accent" />
                          <span className="rounded border border-border-default bg-subtle px-1.5 py-0.5 font-mono">
                            {dep.ecosystem}
                          </span>
                          <span className="font-mono text-ink">
                            {dep.name}
                            {dep.version ? ` ${dep.version}` : ""}
                          </span>
                          <span
                            className={`rounded border px-1.5 py-0.5 font-mono ${
                              dep.pinned
                                ? "border-border-default bg-subtle text-ink-muted"
                                : "border-danger/30 bg-danger/10 text-danger"
                            }`}
                          >
                            {dep.pinned ? "pinned" : "unpinned"}
                          </span>
                          <span className="font-mono">
                            {dep.file}:{dep.line}
                          </span>
                        </div>
                        <div className="mt-1 break-words text-[10px] text-ink-muted">
                          {dep.source}
                          {dep.note ? ` — ${dep.note}` : ""}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {tab === "references" && (
                <div className="flex max-h-72 flex-col gap-1.5 overflow-y-auto pr-1">
                  {result.localReferences.length === 0 ? (
                    <p className="px-1 py-2 text-xs text-ink-muted">
                      No local file references found.
                    </p>
                  ) : (
                    result.localReferences.map((ref) => (
                      <div
                        key={`${ref.file}|${ref.line}|${ref.path}`}
                        className="flex min-w-0 flex-wrap items-center gap-1.5 rounded-md border border-border-default bg-surface px-2.5 py-2 text-[11px]"
                      >
                        <ListChecks size={12} strokeWidth={1.75} className="shrink-0 text-accent" />
                        <span className="min-w-0 break-all font-mono text-[10px] text-ink">
                          {ref.path}
                        </span>
                        <span className="rounded border border-border-default bg-subtle px-1.5 py-0.5 font-mono text-[10px] text-ink-muted">
                          {ref.kind}
                        </span>
                        <span
                          className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${
                            ref.exists === false
                              ? "border-danger/30 bg-danger/10 text-danger"
                              : "border-border-default bg-subtle text-ink-muted"
                          }`}
                        >
                          {ref.exists === true
                            ? "found"
                            : ref.exists === false
                              ? "missing"
                              : "not checked"}
                        </span>
                        <span className="font-mono text-[10px] text-ink-muted">
                          {ref.file}:{ref.line}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>

            <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
              <label htmlFor="tool-output" className="font-medium text-ink">
                {format === "json" ? "JSON output" : "Audit report"}
              </label>
              <div className="inline-flex rounded-md border border-border-default bg-subtle p-0.5 text-[11px]">
                {(
                  [
                    { value: "report", label: "Report", icon: FileText },
                    { value: "json", label: "JSON", icon: Braces },
                  ] as const
                ).map((option) => {
                  const Icon = option.icon;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      aria-pressed={format === option.value}
                      onClick={() => setFormat(option.value)}
                      className={`inline-flex items-center gap-1 rounded px-2 py-1 font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                        format === option.value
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
          </>
        )}

        <textarea
          id="tool-output"
          readOnly
          value={outputText}
          spellCheck={false}
          placeholder="The audit report appears here. Findings are grouped by severity, followed by URLs, commands, dependencies, and local references."
          className="ph-no-capture min-h-[300px] w-full min-w-0 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          data-ph-no-capture
        />

        <p className="text-[11px] leading-relaxed text-ink-muted">
          Static text audit only. Nothing is executed and no link is opened or fetched. A clean
          report does not prove a skill is safe.
        </p>
      </div>
    </ToolWorkspace>
  );
}
