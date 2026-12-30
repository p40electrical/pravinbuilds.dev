import { AlertTriangle, CheckCircle2, Download, FileText, Info, Settings2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  DEFAULT_OPTIONS,
  generateLlmsTxt,
  type LlmsTxtOptions,
  SAMPLE_OPTIONS,
  SAMPLE_PAGES,
} from "./logic";
import { meta } from "./meta";

const SHARE_HASH_LIMIT = 16_000;

interface SharedState {
  pages?: string;
  options?: Partial<LlmsTxtOptions>;
}

const inputClass =
  "h-8 w-full rounded-md border border-border-default bg-canvas px-2 text-xs text-ink outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-accent";
const labelClass = "flex flex-col gap-1 text-[11px] font-medium text-ink-muted";
const checkClass =
  "inline-flex cursor-pointer select-none items-center gap-1.5 rounded border border-border-default bg-surface px-2 py-1 text-[11px] text-ink hover:border-accent";
const badgeClass =
  "rounded border border-border-default bg-surface px-2 py-0.5 font-mono text-[11px] tabular-nums text-ink-muted";

function formatNumber(value: number): string {
  return value.toLocaleString("en-US");
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export default function Tool() {
  const [input, setInput] = useState("");
  const [options, setOptions] = useState<LlmsTxtOptions>(DEFAULT_OPTIONS);
  const [showError, setShowError] = useState(false);

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      setInput(chained);
      return;
    }
    decodeStateFromHash<SharedState>().then((restored) => {
      if (!restored) return;
      if (restored.pages) setInput(restored.pages);
      if (restored.options) setOptions({ ...DEFAULT_OPTIONS, ...restored.options });
    });
  }, []);

  const result = useMemo(() => generateLlmsTxt(input, options), [input, options]);
  const outputText = result.ok ? result.output : "";
  const stats = result.stats;
  const issues = result.issues;
  const sections = result.sections;
  const hasInput = input.trim().length > 0;
  const error = !result.ok && (hasInput || showError) ? result.error : null;
  const fileName = options.mode === "full" ? "llms-full.txt" : "llms.txt";

  const updateOption = <Key extends keyof LlmsTxtOptions>(key: Key, value: LlmsTxtOptions[Key]) => {
    setOptions((current) => ({ ...current, [key]: value }));
  };

  const handleDownload = () => {
    if (!outputText) return;
    const blob = new Blob([outputText], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Generate llms.txt"
      outputText={outputText}
      error={error}
      chainTargets={meta.chainTargets}
      onRun={() => setShowError(true)}
      onLoadExample={() => {
        setInput(SAMPLE_PAGES);
        setOptions(SAMPLE_OPTIONS);
        setShowError(false);
      }}
      onClear={() => {
        setInput("");
        setOptions(DEFAULT_OPTIONS);
        setShowError(false);
      }}
      onShareState={
        input.length > 0 && input.length <= SHARE_HASH_LIMIT
          ? async () => encodeStateToHash({ pages: input, options })
          : undefined
      }
    >
      <div className="flex min-w-0 flex-col gap-2">
        <div
          className="ph-no-capture rounded-md border border-border-default bg-canvas p-3"
          data-ph-no-capture
        >
          <div className="mb-2 flex items-center gap-1.5 text-[11px] font-medium text-ink-muted">
            <Settings2 size={14} strokeWidth={1.75} />
            Site header &amp; output format
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className={labelClass}>
              Site name (H1)
              <input
                type="text"
                value={options.siteName}
                onChange={(event) => updateOption("siteName", event.target.value)}
                placeholder="Acme Analytics"
                className={inputClass}
              />
            </label>
            <label className={labelClass}>
              Base URL
              <input
                type="url"
                value={options.baseUrl}
                onChange={(event) => updateOption("baseUrl", event.target.value)}
                placeholder="https://example.com"
                spellCheck={false}
                className={inputClass}
              />
            </label>
          </div>

          <label className={`${labelClass} mt-2`}>
            Summary (blockquote line)
            <input
              type="text"
              value={options.summary}
              onChange={(event) => updateOption("summary", event.target.value)}
              placeholder="One sentence that says what the site or product does."
              className={inputClass}
            />
          </label>

          <label className={`${labelClass} mt-2`}>
            Details (optional paragraph)
            <input
              type="text"
              value={options.details}
              onChange={(event) => updateOption("details", event.target.value)}
              placeholder="Extra context placed under the blockquote."
              className={inputClass}
            />
          </label>

          <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-border-default pt-2">
            <label className={labelClass}>
              Output file
              <select
                value={options.mode}
                onChange={(event) =>
                  updateOption("mode", event.target.value as LlmsTxtOptions["mode"])
                }
                className={inputClass}
              >
                <option value="llms">llms.txt (link index)</option>
                <option value="full">llms-full.txt (expanded blocks)</option>
              </select>
            </label>
            <div className={labelClass}>
              <span>Title format</span>
              <div className="flex h-8 items-center rounded-md border border-border-default bg-subtle px-2 font-mono text-[11px] text-ink-muted">
                # H1 · &gt; quote · ## section
              </div>
            </div>
          </div>

          <div className="mt-2.5 flex flex-wrap gap-1.5">
            <label className={checkClass}>
              <input
                type="checkbox"
                checked={options.groupBySection}
                onChange={(event) => updateOption("groupBySection", event.target.checked)}
                className="accent-accent"
              />
              Group by section
            </label>
            <label className={checkClass}>
              <input
                type="checkbox"
                checked={options.normalizeTrailingSlash}
                onChange={(event) => updateOption("normalizeTrailingSlash", event.target.checked)}
                className="accent-accent"
              />
              Trailing slash on pages
            </label>
            <label className={checkClass}>
              <input
                type="checkbox"
                checked={options.dedupe}
                onChange={(event) => updateOption("dedupe", event.target.checked)}
                className="accent-accent"
              />
              Remove duplicate URLs
            </label>
            <label className={checkClass}>
              <input
                type="checkbox"
                checked={options.sortWithinSections}
                onChange={(event) => updateOption("sortWithinSections", event.target.checked)}
                className="accent-accent"
              />
              Sort titles A–Z
            </label>
          </div>
        </div>

        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="llms-pages-input" className="font-medium text-ink">
            Page list
          </label>
          <span className="font-mono text-[11px] tabular-nums">
            {formatNumber(stats.lineCount)} lines · {formatBytes(stats.inputBytes)}
          </span>
        </div>

        <textarea
          id="llms-pages-input"
          value={input}
          onChange={(event) => setInput(event.target.value)}
          spellCheck={false}
          placeholder={
            "URL | Title | Description | Section\n/ | Acme Analytics | One sentence about the page. | Overview\n/docs/install/ | Install guide | Setup steps. | Docs\n\n- [Markdown links also work](https://example.com/pricing/): One-line note.\n## Optional\n- [Changelog](/changelog/): Release notes."
          }
          className="ph-no-capture min-h-[300px] w-full resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[12px] leading-6 text-ink outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-accent"
          data-ph-no-capture
        />

        <p className="text-[11px] leading-relaxed text-ink-muted">
          One page per line: <span className="font-mono">URL | Title | Description | Section</span>.
          Markdown link lists and plain URLs also work, and a{" "}
          <span className="font-mono">## Section</span> heading sets the section for the lines below
          it. Entries in an Optional section always render last.
        </p>
      </div>

      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tool-output" className="font-medium text-ink">
            {fileName} output
          </label>
          <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
            <button
              type="button"
              disabled={!outputText}
              onClick={handleDownload}
              className="inline-flex items-center gap-1 rounded border border-border-default bg-surface px-2 py-0.5 font-sans text-[11px] font-medium text-ink transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Download size={14} strokeWidth={1.75} />
              Save .txt
            </button>
          </div>
        </div>

        {result.ok && outputText && (
          <div className="flex flex-wrap gap-1.5" aria-live="polite">
            <span className={badgeClass}>{formatNumber(stats.pageCount)} pages</span>
            <span className={badgeClass}>{formatNumber(stats.sectionCount)} sections</span>
            <span className={badgeClass}>{formatNumber(stats.outputBytes)} bytes</span>
            <span className={badgeClass}>~{formatNumber(stats.estimatedTokens)} tokens</span>
            {stats.duplicateCount > 0 && (
              <span className={badgeClass}>{formatNumber(stats.duplicateCount)} dupes removed</span>
            )}
            {stats.invalidEntryCount > 0 && (
              <span className={badgeClass}>{formatNumber(stats.invalidEntryCount)} skipped</span>
            )}
          </div>
        )}

        {result.ok && outputText && (
          <div
            className="ph-no-capture rounded-md border border-border-default bg-subtle px-3 py-2.5 text-[11px] leading-relaxed text-ink-muted"
            data-ph-no-capture
          >
            <div className="flex items-center gap-1.5 font-medium text-ink">
              <CheckCircle2 size={14} strokeWidth={1.75} className="text-success" />
              {options.mode === "full"
                ? "Expanded blocks ready: paste each page body under its heading before publishing."
                : `${formatNumber(stats.pageCount)} valid pages across ${formatNumber(stats.sectionCount)} section${stats.sectionCount === 1 ? "" : "s"}. Publish as ${fileName} at the site root.`}
            </div>
            {sections.length > 0 && (
              <p className="mt-1">
                Sections:{" "}
                {sections.map((section, index) => (
                  <span key={section.name}>
                    {index > 0 ? " · " : ""}
                    <span className="font-mono text-ink">{section.name}</span>{" "}
                    <span className="font-mono tabular-nums">{section.entries.length}</span>
                  </span>
                ))}
              </p>
            )}
          </div>
        )}

        {issues.length > 0 && (
          <div
            className="ph-no-capture rounded-md border border-border-default bg-canvas p-3"
            data-ph-no-capture
          >
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-ink">
              <AlertTriangle size={14} strokeWidth={1.75} className="text-accent" />
              Review notes
              <span className="ml-auto font-mono tabular-nums text-ink-muted">
                {formatNumber(stats.issueCount)}
              </span>
            </div>
            <ul className="mt-1 max-h-36 space-y-1 overflow-auto text-[11px] leading-relaxed text-ink-muted">
              {issues.slice(0, 8).map((issue) => (
                <li
                  key={`${issue.line ?? "x"}-${issue.message}`}
                  className="flex items-start gap-1.5"
                >
                  <Info
                    size={12}
                    strokeWidth={1.75}
                    className={`mt-0.5 shrink-0 ${issue.severity === "warning" ? "text-accent" : ""}`}
                  />
                  <span className="min-w-0 break-words">{issue.message}</span>
                </li>
              ))}
            </ul>
            {stats.issueCount > 8 && (
              <p className="mt-1 text-[11px] text-ink-muted">
                +{formatNumber(stats.issueCount - 8)} more notes in this pass.
              </p>
            )}
          </div>
        )}

        <div className="flex min-h-6 items-center gap-1.5 text-xs text-ink-muted">
          <FileText size={14} strokeWidth={1.75} />
          <label htmlFor="tool-output" className="font-medium text-ink">
            Generated {fileName}
          </label>
        </div>

        <textarea
          id="tool-output"
          readOnly
          value={outputText}
          spellCheck={false}
          placeholder="The generated llms.txt appears here. Click Load Example to see sections, an Optional block, a removed duplicate, and a skipped invalid URL."
          className="ph-no-capture min-h-[380px] w-full flex-1 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[12px] leading-6 text-ink outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[460px]"
          data-ph-no-capture
        />
      </div>
    </ToolWorkspace>
  );
}
