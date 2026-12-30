import { AlertTriangle, Braces, CheckCircle2, FileCode2, Info, Tag } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import { formatPromptToXml, SAMPLE_PROMPT, TEMPLATES, type XmlPromptStyle } from "./logic";
import { meta } from "./meta";

function formatNumber(value: number): string {
  return value.toLocaleString("en-US");
}

interface SharedState {
  input?: string;
  style?: XmlPromptStyle;
  wrapRoot?: boolean;
  escapeMarkup?: boolean;
}

export default function Tool() {
  const [input, setInput] = useState("");
  const [style, setStyle] = useState<XmlPromptStyle>("pretty");
  const [wrapRoot, setWrapRoot] = useState(true);
  const [escapeMarkup, setEscapeMarkup] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      setInput(chained);
      return;
    }
    decodeStateFromHash<SharedState>().then((restored) => {
      if (!restored) return;
      if (typeof restored.input === "string") setInput(restored.input);
      if (restored.style === "compact" || restored.style === "pretty") setStyle(restored.style);
      if (typeof restored.wrapRoot === "boolean") setWrapRoot(restored.wrapRoot);
      if (typeof restored.escapeMarkup === "boolean") setEscapeMarkup(restored.escapeMarkup);
    });
  }, []);

  const result = useMemo(() => {
    if (!input.trim()) return null;
    return formatPromptToXml(input, { style, wrapRoot, escapeMarkup });
  }, [input, style, wrapRoot, escapeMarkup]);

  const outputText = result?.ok ? result.xml : "";
  const liveError = input.trim() && result && !result.ok ? result.error : null;
  const shownError = error ?? liveError;
  const stats = result?.ok ? result.stats : null;
  const warnings = result?.ok ? result.warnings : [];
  const sections = result?.ok ? result.sections : [];
  const hasInput = input.trim().length > 0;
  const lineCount = input ? input.replace(/\r\n?/g, "\n").split("\n").length : 0;

  const handleClear = () => {
    setInput("");
    setError(null);
  };

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Format as XML"
      outputText={outputText}
      error={shownError}
      chainTargets={meta.chainTargets}
      onRun={() => {
        if (!hasInput) {
          setError("Paste a plain system prompt first, or click Load Example.");
          return;
        }
        const outcome = formatPromptToXml(input, { style, wrapRoot, escapeMarkup });
        setError(outcome.ok ? null : outcome.error);
      }}
      onLoadExample={() => {
        setInput(SAMPLE_PROMPT);
        setStyle("pretty");
        setWrapRoot(true);
        setEscapeMarkup(true);
        setError(null);
      }}
      onClear={handleClear}
      onShareState={async () => encodeStateToHash({ input, style, wrapRoot, escapeMarkup })}
    >
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="xml-prompt-input" className="font-medium text-ink">
            Plain system prompt
          </label>
          <span className="font-mono text-[11px] tabular-nums">
            {formatNumber(input.length)} chars · {formatNumber(lineCount)} lines
          </span>
        </div>
        <textarea
          id="xml-prompt-input"
          value={input}
          onChange={(event) => {
            setInput(event.target.value);
            if (error) setError(null);
          }}
          spellCheck={false}
          placeholder={
            "Paste a system prompt with headings like ## Context, ## Rules, ## Constraints, ## Output Format..."
          }
          className="ph-no-capture min-h-[400px] w-full resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          data-ph-no-capture
        />

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-ink-muted">Templates:</span>
          {TEMPLATES.map((template) => (
            <button
              key={template.id}
              type="button"
              title={template.description}
              onClick={() => {
                setInput(template.prompt);
                setError(null);
              }}
              className="rounded-md border border-border-default bg-surface px-2 py-1 text-[11px] font-medium text-ink transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              {template.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md border border-border-default bg-subtle px-3 py-2 text-[11px] text-ink-muted">
          <span className="font-medium text-ink">Options</span>
          <label className="inline-flex cursor-pointer items-center gap-1.5">
            <input
              type="checkbox"
              checked={wrapRoot}
              onChange={(event) => setWrapRoot(event.target.checked)}
              className="h-3.5 w-3.5 accent-[var(--color-accent)]"
            />
            Wrap in `&lt;system_prompt&gt;` root
          </label>
          <label className="inline-flex cursor-pointer items-center gap-1.5">
            <input
              type="checkbox"
              checked={escapeMarkup}
              onChange={(event) => setEscapeMarkup(event.target.checked)}
              className="h-3.5 w-3.5 accent-[var(--color-accent)]"
            />
            Escape bare XML characters
          </label>
          <label className="inline-flex cursor-pointer items-center gap-1.5">
            <span>Style</span>
            <select
              value={style}
              onChange={(event) =>
                setStyle(event.target.value === "compact" ? "compact" : "pretty")
              }
              className="rounded border border-border-default bg-surface px-1.5 py-0.5 text-[11px] text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <option value="pretty">Pretty</option>
              <option value="compact">Compact</option>
            </select>
          </label>
        </div>

        <p className="text-[11px] leading-relaxed text-ink-muted">
          Markdown headings (`## Rules`) and bold labels (`**Output Format:**`) become tags. Without
          headings, blocks are classified from content cues. Fenced code blocks are never split.
        </p>
      </div>

      <div className="flex min-w-0 flex-col gap-3">
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-md border border-border-default bg-surface p-2.5">
            <p className="flex items-center gap-1 text-[11px] text-ink-muted">
              <Tag size={12} strokeWidth={1.75} />
              Sections
            </p>
            <p className="mt-0.5 font-mono text-sm tabular-nums text-ink">
              {stats ? formatNumber(stats.sectionCount) : "—"}
            </p>
            <p className="truncate text-[10px] text-ink-muted">
              {sections.length > 0
                ? sections.map((section) => `#${section.tag}`).join(" ")
                : "tags appear here"}
            </p>
          </div>
          <div className="rounded-md border border-border-default bg-surface p-2.5">
            <p className="flex items-center gap-1 text-[11px] text-ink-muted">
              <Braces size={12} strokeWidth={1.75} />
              Estimated tokens
            </p>
            <p className="mt-0.5 font-mono text-sm tabular-nums text-ink">
              {stats
                ? `${formatNumber(stats.inputTokens)} → ${formatNumber(stats.outputTokens)}`
                : "—"}
            </p>
            <p className="text-[10px] text-ink-muted">
              {stats
                ? `+${formatNumber(Math.max(0, stats.overheadTokens))} for tags (about 4 chars/token)`
                : "before → after"}
            </p>
          </div>
          <div className="rounded-md border border-border-default bg-surface p-2.5">
            <p className="flex items-center gap-1 text-[11px] text-ink-muted">
              <FileCode2 size={12} strokeWidth={1.75} />
              Output size
            </p>
            <p className="mt-0.5 font-mono text-sm tabular-nums text-ink">
              {stats ? `${formatNumber(stats.outputChars)} chars` : "—"}
            </p>
            <p className="text-[10px] text-ink-muted">
              {stats ? `from ${formatNumber(stats.inputChars)} chars` : "input to XML"}
            </p>
          </div>
          <div className="rounded-md border border-border-default bg-surface p-2.5">
            <p className="flex items-center gap-1 text-[11px] text-ink-muted">
              <Info size={12} strokeWidth={1.75} />
              Escaped / kept tags
            </p>
            <p className="mt-0.5 font-mono text-sm tabular-nums text-ink">
              {stats
                ? `${formatNumber(stats.escapedChars)} / ${formatNumber(stats.preservedTags)}`
                : "—"}
            </p>
            <p className="text-[10px] text-ink-muted">bare characters / markup</p>
          </div>
        </div>

        {warnings.length > 0 && (
          <ul className="ph-no-capture space-y-1 rounded-md border border-accent/30 bg-accent/5 p-2.5 text-[11px] leading-relaxed text-ink">
            {warnings.map((warning) => (
              <li key={warning} className="flex gap-1.5" data-ph-no-capture>
                <AlertTriangle
                  size={12}
                  strokeWidth={1.75}
                  className="mt-0.5 shrink-0 text-accent"
                />
                <span className="min-w-0 break-words">{warning}</span>
              </li>
            ))}
          </ul>
        )}

        {sections.length > 0 && (
          <div
            className="ph-no-capture min-w-0 overflow-x-auto rounded-md border border-border-default"
            data-ph-no-capture
          >
            <table className="w-full min-w-[380px] border-collapse text-left text-[11px]">
              <thead className="bg-subtle text-ink-muted">
                <tr>
                  <th scope="col" className="px-2.5 py-1.5 font-medium">
                    Line
                  </th>
                  <th scope="col" className="px-2.5 py-1.5 font-medium">
                    Source heading
                  </th>
                  <th scope="col" className="px-2.5 py-1.5 font-medium">
                    XML tag
                  </th>
                  <th scope="col" className="px-2.5 py-1.5 font-medium">
                    Origin
                  </th>
                </tr>
              </thead>
              <tbody>
                {sections.map((section) => (
                  <tr key={section.tag} className="border-t border-border-default align-top">
                    <td className="whitespace-nowrap px-2.5 py-1.5 font-mono tabular-nums text-ink-muted">
                      {section.line}
                    </td>
                    <td className="max-w-[160px] truncate px-2.5 py-1.5 text-ink">
                      {section.title}
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-1.5 font-mono text-accent">
                      {`<${section.tag}>`}
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-1.5 text-ink-muted">
                      {section.source === "heading" ? "Heading" : "Inferred"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex min-h-6 items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tool-output" className="font-medium text-ink">
            Structured XML prompt
          </label>
          <span className="flex items-center gap-1 font-mono text-[10px]">
            {hasInput && result?.ok && (
              <>
                <CheckCircle2 size={11} strokeWidth={1.75} className="text-success" />
                well-formed tags
              </>
            )}
          </span>
        </div>
        <textarea
          id="tool-output"
          readOnly
          value={outputText}
          spellCheck={false}
          placeholder="The XML-structured prompt appears here as you type..."
          className="ph-no-capture min-h-[440px] w-full resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          data-ph-no-capture
        />
      </div>
    </ToolWorkspace>
  );
}
