import {
  AlertTriangle,
  Check,
  Code2,
  Copy,
  FileJson,
  Info,
  ListChecks,
  Settings2,
  Terminal,
  XCircle,
} from "lucide-react";
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  analyzeCompileReadiness,
  BUILD_PLATFORMS,
  type BuildPlatform,
  CODE_FROM_DISK_MODES,
  type CodeFromDiskMode,
  DEFAULT_OPTIONS,
  EXPLAIN_MODES,
  type ExplainMode,
  type Finding,
  HARDEN_MODES,
  type HardenMode,
  MAX_INPUT_CHARS,
  type ReadinessOptions,
  SAMPLE_INPUT,
} from "./logic";
import { meta } from "./meta";

const SHARE_HASH_LIMIT = 12_000;

const fieldClass =
  "ph-no-capture w-full rounded-md border border-border-default bg-canvas px-2.5 py-2 text-xs text-ink placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const copyButtonClass =
  "inline-flex h-7 shrink-0 items-center gap-1 rounded border border-border-default bg-canvas px-2 text-[11px] font-medium text-ink transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

function normalizeOptions(raw: unknown): ReadinessOptions {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_OPTIONS };
  const value = raw as Partial<ReadinessOptions>;
  return {
    entry: typeof value.entry === "string" ? value.entry : DEFAULT_OPTIONS.entry,
    outfile: typeof value.outfile === "string" ? value.outfile : DEFAULT_OPTIONS.outfile,
    platform: BUILD_PLATFORMS.includes(value.platform as BuildPlatform)
      ? (value.platform as BuildPlatform)
      : DEFAULT_OPTIONS.platform,
    trim: typeof value.trim === "boolean" ? value.trim : DEFAULT_OPTIONS.trim,
    allowCodeFromDisk: CODE_FROM_DISK_MODES.includes(value.allowCodeFromDisk as CodeFromDiskMode)
      ? (value.allowCodeFromDisk as CodeFromDiskMode)
      : DEFAULT_OPTIONS.allowCodeFromDisk,
    autoloadDotenv:
      typeof value.autoloadDotenv === "boolean"
        ? value.autoloadDotenv
        : DEFAULT_OPTIONS.autoloadDotenv,
    autoloadBunfig:
      typeof value.autoloadBunfig === "boolean"
        ? value.autoloadBunfig
        : DEFAULT_OPTIONS.autoloadBunfig,
    harden: HARDEN_MODES.includes(value.harden as HardenMode)
      ? (value.harden as HardenMode)
      : DEFAULT_OPTIONS.harden,
    explain: EXPLAIN_MODES.includes(value.explain as ExplainMode)
      ? (value.explain as ExplainMode)
      : DEFAULT_OPTIONS.explain,
    forceNoAot:
      typeof value.forceNoAot === "boolean" ? value.forceNoAot : DEFAULT_OPTIONS.forceNoAot,
  };
}

function FindingIcon({ severity }: { severity: Finding["severity"] }) {
  if (severity === "error") {
    return <XCircle size={14} strokeWidth={1.75} className="mt-0.5 shrink-0 text-danger" />;
  }
  if (severity === "warning") {
    return <AlertTriangle size={14} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />;
  }
  return <Info size={14} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />;
}

function findingTone(severity: Finding["severity"]): string {
  if (severity === "error") return "border-danger/30 bg-danger/10 text-danger";
  if (severity === "warning") return "border-accent/30 bg-accent/10 text-accent";
  return "border-border-default bg-subtle text-ink-muted";
}

function CopySection({
  label,
  icon,
  text,
  copyKey,
  copiedKey,
  onCopy,
}: {
  label: string;
  icon: ReactNode;
  text: string;
  copyKey: string;
  copiedKey: string | null;
  onCopy: (text: string, key: string) => void;
}) {
  if (!text) return null;
  const copied = copiedKey === copyKey;
  return (
    <div
      className="ph-no-capture flex min-w-0 flex-col gap-2 rounded-md border border-border-default bg-surface p-3"
      data-ph-no-capture
    >
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1.5 break-words text-xs font-medium text-ink">
          {icon}
          {label}
        </span>
        <button type="button" onClick={() => onCopy(text, copyKey)} className={copyButtonClass}>
          {copied ? (
            <Check size={12} strokeWidth={1.75} className="text-success" />
          ) : (
            <Copy size={12} strokeWidth={1.75} />
          )}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="max-h-56 min-w-0 overflow-auto rounded border border-border-default bg-subtle p-2.5 font-mono text-[11px] leading-5 text-ink">
        {text}
      </pre>
    </div>
  );
}

export default function Tool() {
  const [input, setInput] = useState("");
  const [options, setOptions] = useState<ReadinessOptions>(() => ({ ...DEFAULT_OPTIONS }));
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    decodeStateFromHash<{ input?: string; options?: Partial<ReadinessOptions> }>().then(
      (restored) => {
        if (typeof restored?.input === "string") {
          setInput(restored.input.slice(0, MAX_INPUT_CHARS));
        }
        if (restored?.options) setOptions(normalizeOptions(restored.options));
      },
    );
  }, []);

  const result = useMemo(
    () => (input.trim() ? analyzeCompileReadiness(input, options) : null),
    [input, options],
  );
  const report = result?.ok ? result : null;
  const outputText = report?.report ?? "";
  const inlineError =
    result && !result.ok
      ? `${result.error}${
          result.line !== undefined
            ? ` (line ${result.line}${result.column !== undefined ? `, col ${result.column}` : ""})`
            : ""
        }`
      : null;

  const updateOptions = (patch: Partial<ReadinessOptions>) => {
    setOptions((current) => ({ ...current, ...patch }));
    setCopiedKey(null);
  };

  const handleCopy = useCallback(async (text: string, key: string) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => {
        setCopiedKey((current) => (current === key ? null : current));
      }, 1500);
    } catch {
      setCopiedKey(null);
    }
  }, []);

  const canShare = JSON.stringify({ input, options }).length <= SHARE_HASH_LIMIT;
  const verdictTone = report
    ? report.verdict === "blocked"
      ? "border-danger/30 bg-danger/10 text-danger"
      : report.verdict === "ready-with-flags"
        ? "border-accent/30 bg-accent/10 text-accent"
        : "border-success/30 bg-success/10 text-success"
    : "border-border-default bg-subtle text-ink";

  const findingRows = useMemo(() => {
    const counts = new Map<string, number>();
    return (report?.findings ?? []).map((finding) => {
      const base = `${finding.code}-${finding.file}-${finding.line}-${finding.column}-${finding.severity}`;
      const occurrence = counts.get(base) ?? 0;
      counts.set(base, occurrence + 1);
      return { key: `${base}-${occurrence}`, finding };
    });
  }, [report]);

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Check readiness"
      outputText={outputText}
      chainTargets={meta.chainTargets}
      error={inlineError}
      onRun={() => {
        document.getElementById("tool-output")?.focus();
      }}
      onLoadExample={() => {
        setInput(SAMPLE_INPUT);
        setOptions({ ...DEFAULT_OPTIONS });
        setCopiedKey(null);
      }}
      onClear={() => {
        setInput("");
        setOptions({ ...DEFAULT_OPTIONS });
        setCopiedKey(null);
      }}
      onShareState={canShare ? async () => encodeStateToHash({ input, options }) : undefined}
    >
      <div className="flex min-w-0 flex-col gap-4">
        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-1.5">
            <label
              htmlFor="entry-input"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-ink"
            >
              <Terminal size={13} strokeWidth={1.75} className="text-accent" />
              Entry point
            </label>
            <input
              id="entry-input"
              type="text"
              value={options.entry}
              onChange={(event) => updateOptions({ entry: event.target.value })}
              spellCheck={false}
              autoComplete="off"
              placeholder="./src/index.ts"
              className={`${fieldClass} font-mono`}
              data-ph-no-capture
            />
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <label htmlFor="outfile-input" className="text-xs font-medium text-ink">
              Outfile
            </label>
            <input
              id="outfile-input"
              type="text"
              value={options.outfile}
              onChange={(event) => updateOptions({ outfile: event.target.value })}
              spellCheck={false}
              autoComplete="off"
              placeholder="./dist/app"
              className={`${fieldClass} font-mono`}
              data-ph-no-capture
            />
          </div>
        </div>

        <div className="flex min-w-0 flex-col gap-2">
          <label htmlFor="tool-input" className="text-xs font-medium text-ink">
            Repo files (split with --- file: path --- headers)
          </label>
          <textarea
            id="tool-input"
            value={input}
            onChange={(event) => {
              setInput(event.target.value.slice(0, MAX_INPUT_CHARS));
              setCopiedKey(null);
            }}
            spellCheck={false}
            placeholder={
              '--- file: src/index.ts ---\nimport fs from "node:fs";\nconst text = fs.readFileSync("./template.html", "utf8");\n\n--- file: package.json ---\n{ "dependencies": {} }'
            }
            className="ph-no-capture min-h-[280px] w-full min-w-0 resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            data-ph-no-capture
          />
          <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] tabular-nums text-ink-muted">
            <span>
              {input.length.toLocaleString("en-US")} / {MAX_INPUT_CHARS.toLocaleString("en-US")}{" "}
              chars
            </span>
            <span>Single file? Paste it with no headers.</span>
          </div>
        </div>

        <fieldset className="m-0 flex min-w-0 flex-col gap-3 border-0 p-0">
          <legend className="mb-1 inline-flex items-center gap-1.5 text-xs font-medium text-ink">
            <Settings2 size={13} strokeWidth={1.75} className="text-accent" />
            Build options
          </legend>
          <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-1.5">
              <label htmlFor="platform-select" className="text-[11px] text-ink-muted">
                Platform (--target for --no-aot builds)
              </label>
              <select
                id="platform-select"
                value={options.platform}
                onChange={(event) =>
                  updateOptions({ platform: event.target.value as BuildPlatform })
                }
                className={`${fieldClass} pr-8 font-mono`}
              >
                {BUILD_PLATFORMS.map((platform) => (
                  <option key={platform} value={platform}>
                    {platform}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex min-w-0 flex-col gap-1.5">
              <label htmlFor="from-disk-select" className="text-[11px] text-ink-muted">
                --aot-allow-code-from-disk
              </label>
              <select
                id="from-disk-select"
                value={options.allowCodeFromDisk}
                onChange={(event) =>
                  updateOptions({ allowCodeFromDisk: event.target.value as CodeFromDiskMode })
                }
                className={`${fieldClass} pr-8`}
              >
                <option value="auto">Auto (add when a computed import needs it)</option>
                <option value="on">Always add</option>
                <option value="off">Never add</option>
              </select>
            </div>
            <div className="flex min-w-0 flex-col gap-1.5">
              <label htmlFor="harden-select" className="text-[11px] text-ink-muted">
                --aot-harden (untrusted input)
              </label>
              <select
                id="harden-select"
                value={options.harden}
                onChange={(event) => updateOptions({ harden: event.target.value as HardenMode })}
                className={`${fieldClass} pr-8`}
              >
                <option value="off">Off (fastest)</option>
                <option value="bounds-checks">bounds-checks (about 1.7x slower)</option>
                <option value="proof-checks">proof-checks (about 5x slower)</option>
                <option value="both">proof-checks + bounds-checks</option>
              </select>
            </div>
            <div className="flex min-w-0 flex-col gap-1.5">
              <label htmlFor="explain-select" className="text-[11px] text-ink-muted">
                --explain (slow-line report)
              </label>
              <select
                id="explain-select"
                value={options.explain}
                onChange={(event) => updateOptions({ explain: event.target.value as ExplainMode })}
                className={`${fieldClass} pr-8`}
              >
                <option value="text">Text report (--explain)</option>
                <option value="json">JSON lines (--explain=json)</option>
                <option value="off">Off</option>
              </select>
            </div>
          </div>
          <div className="grid min-w-0 grid-cols-1 gap-2 rounded-md border border-border-default bg-subtle p-2.5 sm:grid-cols-2">
            <label className="flex items-start gap-2 text-[11px] leading-relaxed text-ink">
              <input
                type="checkbox"
                checked={options.trim}
                onChange={(event) => updateOptions({ trim: event.target.checked })}
                className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-accent"
              />
              <span>
                <span className="font-medium">--trim</span>
                <span className="block text-ink-muted">
                  Remove unused Bun and Node.js APIs (hello world 69.5 MB to 19.4 MB).
                </span>
              </span>
            </label>
            <label className="flex items-start gap-2 text-[11px] leading-relaxed text-ink">
              <input
                type="checkbox"
                checked={options.forceNoAot}
                onChange={(event) => updateOptions({ forceNoAot: event.target.checked })}
                className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-accent"
              />
              <span>
                <span className="font-medium">--no-aot</span>
                <span className="block text-ink-muted">
                  Build the JIT bundle instead, for comparison or cross-compiling.
                </span>
              </span>
            </label>
            <label className="flex items-start gap-2 text-[11px] leading-relaxed text-ink">
              <input
                type="checkbox"
                checked={options.autoloadDotenv}
                onChange={(event) => updateOptions({ autoloadDotenv: event.target.checked })}
                className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-accent"
              />
              <span>
                <span className="font-medium">--compile-autoload-dotenv</span>
                <span className="block text-ink-muted">Add when a .env file is present.</span>
              </span>
            </label>
            <label className="flex items-start gap-2 text-[11px] leading-relaxed text-ink">
              <input
                type="checkbox"
                checked={options.autoloadBunfig}
                onChange={(event) => updateOptions({ autoloadBunfig: event.target.checked })}
                className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-accent"
              />
              <span>
                <span className="font-medium">--compile-autoload-bunfig</span>
                <span className="block text-ink-muted">Add when bunfig.toml is present.</span>
              </span>
            </label>
          </div>
        </fieldset>

        <div className="flex min-w-0 flex-col gap-2 rounded-md border border-border-default bg-subtle p-3">
          <span className="flex items-center gap-1.5 text-xs font-medium text-ink">
            <Info size={14} strokeWidth={1.75} className="text-accent" />
            What bun compile changes
          </span>
          <ul className="flex list-disc flex-col gap-1 pl-4 text-[11px] leading-relaxed text-ink-muted">
            <li>Type errors stop the build; your code builds only for the platform running it.</li>
            <li>Executables do not read .env or bunfig.toml unless you pass the autoload flags.</li>
            <li>
              A built-in member cannot be replaced; module loader hooks, macros, and breakpoints do
              not work.
            </li>
            <li>
              A warmed JIT can be 11% (Express) to 20% (Fastify) faster; compare with --no-aot.
            </li>
          </ul>
        </div>
      </div>

      <div className="flex min-w-0 flex-col gap-4">
        {report && (
          <>
            <div className={`rounded-md border px-3 py-2.5 ${verdictTone}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold">{report.verdictLabel}</span>
                <span className="font-mono text-[10px] tabular-nums">
                  {report.verdict === "blocked" || report.options.forceNoAot
                    ? "--no-aot command"
                    : "AOT command"}
                </span>
              </div>
              <p className="mt-1 break-all font-mono text-[11px]">{report.command}</p>
            </div>

            <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[
                { label: "Errors", value: report.stats.errors },
                { label: "Warnings", value: report.stats.warnings },
                { label: "Notes", value: report.stats.notes },
                { label: "Assets", value: report.stats.assets },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="min-w-0 rounded-md border border-border-default bg-surface px-2.5 py-2"
                >
                  <dt className="truncate text-[10px] uppercase tracking-wide text-ink-muted">
                    {stat.label}
                  </dt>
                  <dd className="mt-0.5 font-mono text-lg tabular-nums text-ink">{stat.value}</dd>
                </div>
              ))}
            </dl>

            <div className="flex min-w-0 flex-col gap-2">
              <span className="flex items-center gap-1.5 text-xs font-medium text-ink">
                <ListChecks size={14} strokeWidth={1.75} className="text-accent" />
                Findings and fixes ({report.findings.length})
              </span>
              {report.findings.length === 0 ? (
                <p className="flex items-center gap-1.5 rounded-md border border-success/30 bg-success/10 px-3 py-2 text-[11px] text-success">
                  <Check size={13} strokeWidth={1.75} className="shrink-0" />
                  No blockers or warnings detected in the pasted files.
                </p>
              ) : (
                <ul className="flex max-h-[260px] min-w-0 flex-col gap-1.5 overflow-auto rounded-md border border-border-default bg-surface p-2">
                  {findingRows.map(({ key, finding }) => (
                    <li
                      key={key}
                      className="flex min-w-0 flex-col gap-1 rounded border border-border-default bg-subtle px-2.5 py-2"
                    >
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        <FindingIcon severity={finding.severity} />
                        <span
                          className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-[10px] uppercase ${findingTone(finding.severity)}`}
                        >
                          {finding.severity}
                        </span>
                        <span className="min-w-0 break-all font-mono text-[10px] text-ink">
                          {finding.code}
                          {finding.tsCode ? ` (${finding.tsCode})` : ""} · {finding.file}:
                          {finding.line}:{finding.column}
                        </span>
                      </div>
                      <p className="min-w-0 break-words text-[11px] leading-relaxed text-ink">
                        {finding.message}
                      </p>
                      <p className="min-w-0 break-words text-[11px] leading-relaxed text-ink-muted">
                        Fix: {finding.fix}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="grid min-w-0 grid-cols-1 gap-3">
              <CopySection
                label="Recommended command"
                icon={<Terminal size={13} strokeWidth={1.75} className="text-accent" />}
                text={report.command}
                copyKey="command"
                copiedKey={copiedKey}
                onCopy={handleCopy}
              />
              <CopySection
                label="AOT command"
                icon={<Terminal size={13} strokeWidth={1.75} className="text-accent" />}
                text={report.aotCommand}
                copyKey="aot"
                copiedKey={copiedKey}
                onCopy={handleCopy}
              />
              <CopySection
                label="JIT comparison command"
                icon={<Terminal size={13} strokeWidth={1.75} className="text-accent" />}
                text={report.jitCommand}
                copyKey="jit"
                copiedKey={copiedKey}
                onCopy={handleCopy}
              />
              <CopySection
                label="Preflight (no build)"
                icon={<Code2 size={13} strokeWidth={1.75} className="text-accent" />}
                text={report.preflightCommand}
                copyKey="preflight"
                copiedKey={copiedKey}
                onCopy={handleCopy}
              />
              <CopySection
                label="Repo scanner script (bun-compile-readiness.sh)"
                icon={<FileJson size={13} strokeWidth={1.75} className="text-accent" />}
                text={report.scannerScript}
                copyKey="script"
                copiedKey={copiedKey}
                onCopy={handleCopy}
              />
            </div>
          </>
        )}

        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label
            htmlFor="tool-output"
            className="inline-flex items-center gap-1.5 font-medium text-ink"
          >
            <Code2 size={14} strokeWidth={1.75} className="text-accent" />
            Full readiness report
          </label>
          {report && (
            <span className="font-mono text-[10px] tabular-nums">
              {report.stats.files} files · {report.stats.lines} lines · {report.stats.flags} flags
            </span>
          )}
        </div>
        <textarea
          id="tool-output"
          readOnly
          value={outputText}
          spellCheck={false}
          placeholder="Paste repo files with --- file: path --- headers (or click Load Example) to check bun compile AOT readiness."
          className="ph-no-capture min-h-[260px] w-full min-w-0 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          data-ph-no-capture
        />
        <p className="text-[10px] leading-relaxed text-ink-muted">
          Built from the Bun 1.5 release notes and compiler docs for bun compile, compatibility, and
          --explain. The tool does not run bun; it scans the files you paste.
        </p>
      </div>
    </ToolWorkspace>
  );
}
