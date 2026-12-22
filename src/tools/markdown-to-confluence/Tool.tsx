import { AlertTriangle, CheckCircle2, Code2, FileText, Info, Table2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import { convertMarkdown, MAX_INPUT_CHARS, SAMPLE_MARKDOWN } from "./logic";
import { meta } from "./meta";

interface SharedState {
  input?: string;
  tablesOnly?: boolean;
  escapeLiterals?: boolean;
  lineBreaks?: boolean;
}

const SHARE_HASH_LIMIT = 16_000;

function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count.toLocaleString("en-US")} ${count === 1 ? singular : pluralForm}`;
}

export default function Tool() {
  const [input, setInput] = useState("");
  const [tablesOnly, setTablesOnly] = useState(false);
  const [escapeLiterals, setEscapeLiterals] = useState(true);
  const [lineBreaks, setLineBreaks] = useState(true);
  const [manualError, setManualError] = useState<string | null>(null);

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      setInput(chained);
      return;
    }
    decodeStateFromHash<SharedState>().then((restored) => {
      if (!restored) return;
      if (typeof restored.input === "string") setInput(restored.input);
      if (typeof restored.tablesOnly === "boolean") setTablesOnly(restored.tablesOnly);
      if (typeof restored.escapeLiterals === "boolean") setEscapeLiterals(restored.escapeLiterals);
      if (typeof restored.lineBreaks === "boolean") setLineBreaks(restored.lineBreaks);
    });
  }, []);

  const hasInput = input.trim().length > 0;
  const result = useMemo(
    () => convertMarkdown(input, { tablesOnly, escapeLiterals, lineBreaks }),
    [input, tablesOnly, escapeLiterals, lineBreaks],
  );
  const outputText = result.ok ? result.output : "";
  const lineCount = hasInput ? input.split(/\r?\n/).length : 0;

  const summary = useMemo(() => {
    if (!hasInput) {
      return {
        status: "idle" as const,
        title: "Waiting for Markdown",
        detail:
          "Paste a Markdown table or document. It is converted to wiki markup in this browser tab.",
      };
    }
    if (!result.ok) {
      return { status: "error" as const, title: "Conversion blocked", detail: result.error };
    }
    const { stats } = result;
    const detail = [
      plural(stats.tables, "table"),
      plural(stats.tableRows, "row"),
      plural(stats.tableCells, "cell"),
      stats.headings > 0 ? plural(stats.headings, "heading") : null,
      stats.links > 0 ? plural(stats.links, "link") : null,
      stats.codeBlocks > 0 ? plural(stats.codeBlocks, "code block") : null,
    ]
      .filter(Boolean)
      .join(" · ");
    return {
      status: "ok" as const,
      title: tablesOnly
        ? `Converted ${plural(stats.tables, "table")} (tables only)`
        : `Converted ${plural(stats.blocks, "block")}`,
      detail,
    };
  }, [hasInput, result, tablesOnly]);

  const error = manualError ?? (hasInput && !result.ok ? result.error : null);

  const options = [
    {
      checked: tablesOnly,
      onChange: setTablesOnly,
      label: "Tables only",
      hint: "Output only the converted tables, for comment fields and release notes.",
    },
    {
      checked: escapeLiterals,
      onChange: setEscapeLiterals,
      label: "Escape literal { } [ ]",
      hint: "Keep braces and brackets as text so macros and page links do not fire.",
    },
    {
      checked: lineBreaks,
      onChange: setLineBreaks,
      label: "Convert line breaks to \\\\",
      hint: "Turn <br>, hard breaks, and multi-line cells into the wiki line break.",
    },
  ];

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Convert"
      chainTargets={meta.chainTargets}
      outputText={outputText}
      error={error}
      onRun={() => {
        if (!hasInput) {
          setManualError("Paste a Markdown table or document to convert.");
          return;
        }
        setManualError(result.ok ? null : result.error);
      }}
      onLoadExample={() => {
        setInput(SAMPLE_MARKDOWN);
        setTablesOnly(false);
        setEscapeLiterals(true);
        setLineBreaks(true);
        setManualError(null);
      }}
      onClear={() => {
        setInput("");
        setTablesOnly(false);
        setEscapeLiterals(true);
        setLineBreaks(true);
        setManualError(null);
      }}
      onShareState={async () =>
        encodeStateToHash({
          input: input.length <= SHARE_HASH_LIMIT ? input : "",
          tablesOnly,
          escapeLiterals,
          lineBreaks,
        })
      }
    >
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label
            htmlFor="markdown-input"
            className="inline-flex items-center gap-1.5 font-medium text-ink"
          >
            <FileText size={13} strokeWidth={1.75} className="text-accent" />
            Markdown source
          </label>
          <span className="font-mono text-[11px] tabular-nums">
            {hasInput
              ? `${plural(lineCount, "line")} · ${input.length.toLocaleString("en-US")} / ${MAX_INPUT_CHARS.toLocaleString("en-US")} chars`
              : "GFM tables, headings, lists, code, quotes"}
          </span>
        </div>
        <textarea
          id="markdown-input"
          value={input}
          onChange={(event) => {
            setInput(event.target.value);
            if (manualError) setManualError(null);
          }}
          spellCheck={false}
          placeholder={
            "| Field | Value |\n| --- | --- |\n| Status | **In review** |\n| Ticket | [PAY-142](https://example.com) |\n\nPaste a table or a whole document, or click Load Example..."
          }
          className="ph-no-capture min-h-[300px] w-full min-w-0 resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[13px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          data-ph-no-capture
        />

        <fieldset className="m-0 min-w-0 border-0 p-0">
          <legend className="mb-1.5 flex min-h-6 items-center gap-1.5 text-xs font-medium text-ink">
            <Table2 size={13} strokeWidth={1.75} className="text-accent" />
            Options
          </legend>
          <div className="flex min-w-0 flex-col gap-1.5 rounded-md border border-border-default bg-subtle p-2">
            {options.map((option) => (
              <label
                key={option.label}
                className="flex cursor-pointer items-start gap-2 text-[11px] leading-relaxed text-ink"
              >
                <input
                  type="checkbox"
                  checked={option.checked}
                  onChange={(event) => {
                    option.onChange(event.target.checked);
                    if (manualError) setManualError(null);
                  }}
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                />
                <span className="min-w-0">
                  <span className="font-medium">{option.label}</span>
                  <span className="block text-ink-muted">{option.hint}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <p className="text-[11px] leading-relaxed text-ink-muted">
          Markdown headers become <code className="font-mono text-[11px]">||Header||</code> cells
          and the delimiter row is removed. Every data row is written as{" "}
          <code className="font-mono text-[11px]">|cell|</code>, with literal pipes escaped as{" "}
          <code className="font-mono text-[11px]">\|</code>.
        </p>
      </div>

      <div className="flex min-w-0 flex-col gap-3">
        <output
          className="ph-no-capture flex items-start gap-2 rounded-md border border-border-default bg-subtle px-3 py-2.5 text-xs text-ink"
          data-ph-no-capture
        >
          <span className="mt-0.5 shrink-0 rounded bg-accent/10 p-1 text-accent">
            {summary.status === "ok" ? (
              <CheckCircle2 size={12} strokeWidth={1.75} />
            ) : (
              <AlertTriangle size={12} strokeWidth={1.75} />
            )}
          </span>
          <span className="min-w-0">
            <span className="block font-medium">{summary.title}</span>
            <span className="mt-0.5 block leading-relaxed text-ink-muted">{summary.detail}</span>
          </span>
        </output>

        {result.ok && result.warnings.length > 0 && (
          <ul className="flex max-h-40 flex-col gap-1.5 overflow-y-auto">
            {result.warnings.map((warning) => (
              <li
                key={`${warning.line ?? "doc"}-${warning.message}`}
                className="flex items-start gap-1.5 rounded-md border border-accent/30 bg-accent/5 px-2.5 py-1.5 text-[11px] leading-relaxed text-ink-muted"
              >
                {warning.line !== null ? (
                  <span className="shrink-0 font-mono tabular-nums text-accent">
                    L{warning.line}
                  </span>
                ) : (
                  <Info size={12} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />
                )}
                <span className="min-w-0">{warning.message}</span>
              </li>
            ))}
          </ul>
        )}

        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label
            htmlFor="tool-output"
            className="inline-flex items-center gap-1.5 font-medium text-ink"
          >
            <Code2 size={13} strokeWidth={1.75} className="text-accent" />
            Confluence / Jira wiki markup
          </label>
          <span className="font-mono text-[11px] tabular-nums">
            {outputText
              ? `${outputText.length.toLocaleString("en-US")} chars`
              : "paste-ready output"}
          </span>
        </div>

        <textarea
          id="tool-output"
          readOnly
          value={outputText}
          spellCheck={false}
          placeholder="The wiki markup appears here: ||Header|| rows followed by |cell| rows..."
          className="ph-no-capture min-h-[300px] w-full min-w-0 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          data-ph-no-capture
        />

        <p className="text-[11px] leading-relaxed text-ink-muted">
          Copy this into a wiki-rendered field, such as Confluence Data Center's legacy editor
          (Insert &gt; Markup), a Jira Data Center text field, or a Jira REST API v2 text field.
          Confluence Cloud's new editor does not read wiki markup; paste Markdown or a rendered
          table there instead.
        </p>
      </div>
    </ToolWorkspace>
  );
}
