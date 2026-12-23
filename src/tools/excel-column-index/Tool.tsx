import { AlertTriangle, Braces, CheckCircle2, Columns3, Info, type Rows3 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  type ColumnRow,
  convertColumns,
  MAX_EXCEL_COLUMNS,
  type OutputFormat,
  SAMPLE_INPUT,
} from "./logic";
import { meta } from "./meta";

const SHARE_HASH_LIMIT = 16_000;
const PREVIEW_ROWS = 200;

const FORMATS: { value: OutputFormat; label: string; icon: typeof Rows3 }[] = [
  { value: "table", label: "Table", icon: Columns3 },
  { value: "json", label: "JSON", icon: Braces },
];

function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count.toLocaleString("en-US")} ${count === 1 ? singular : pluralForm}`;
}

function describeRow(row: ColumnRow): string {
  return row.endLetters ? `${row.letters}:${row.endLetters}` : row.letters;
}

export default function Tool() {
  const [input, setInput] = useState("");
  const [format, setFormat] = useState<OutputFormat>("table");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      setInput(chained);
      return;
    }
    decodeStateFromHash<{ input?: string; format?: OutputFormat }>().then((restored) => {
      if (!restored) return;
      if (restored.format === "json" || restored.format === "table") setFormat(restored.format);
      if (typeof restored.input === "string" && restored.input) setInput(restored.input);
    });
  }, []);

  const result = useMemo(() => convertColumns(input), [input]);
  const outputText = result.ok ? (format === "json" ? result.json : result.table) : "";
  const previewRows = useMemo(() => {
    const seen = new Map<string, number>();
    return result.rows.slice(0, PREVIEW_ROWS).map((row) => {
      const base = [
        row.input,
        row.kind,
        row.number,
        row.endNumber ?? "",
        row.row ?? "",
        row.absolute ? "abs" : "rel",
        row.count,
      ].join("\u0000");
      const occurrence = (seen.get(base) ?? 0) + 1;
      seen.set(base, occurrence);
      return { row, key: `${base}\u0000${occurrence}` };
    });
  }, [result]);

  const summary = useMemo(() => {
    if (!input.trim()) {
      return {
        ok: false,
        title: "Waiting for column references",
        detail:
          "Paste letters, numbers, cell references, or ranges. Everything is converted in this tab.",
      };
    }
    if (result.issues.length > 0) {
      return {
        ok: false,
        title: `Blocked: ${plural(result.issues.length, "invalid reference")}`,
        detail: "Fix the tokens listed below. No output is produced until every token parses.",
      };
    }
    if (result.rows.length === 0) {
      return {
        ok: false,
        title: "No references found",
        detail: "Separate tokens with spaces, commas, or new lines.",
      };
    }
    const { stats } = result;
    const detail = [
      plural(stats.columns, "column"),
      stats.ranges > 0 ? plural(stats.ranges, "range") : null,
      `highest ${result.rows.reduce((best, row) => (row.number > best.number ? row : best), result.rows[0]).letters} (${stats.maxNumber.toLocaleString("en-US")})`,
    ]
      .filter(Boolean)
      .join(" · ");
    return {
      ok: true,
      title: `Converted ${plural(stats.references, "reference")}`,
      detail,
    };
  }, [input, result]);

  const handleClear = () => {
    setInput("");
    setFormat("table");
    setError(null);
  };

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
      error={
        error ??
        (result.issues.length > 0
          ? "Some references could not be parsed, so no output was generated. Details are listed on the right."
          : null)
      }
      onRun={() => {
        if (!input.trim()) {
          setError("Paste at least one column reference first.");
          return;
        }
        const issues = convertColumns(input).issues;
        setError(
          issues.length > 0 ? `${plural(issues.length, "reference")} could not be parsed.` : null,
        );
      }}
      onLoadExample={() => {
        setInput(SAMPLE_INPUT);
        setFormat("table");
        setError(null);
      }}
      onClear={handleClear}
      onShareState={async () =>
        encodeStateToHash({
          input: input.length <= SHARE_HASH_LIMIT ? input : "",
          format,
        })
      }
    >
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="column-input" className="font-medium text-ink">
            Column references
          </label>
          <span className="font-mono text-[11px] tabular-nums">
            {input.trim()
              ? plural(result.rows.length, "parsed reference")
              : "letters, numbers, A1 cells, ranges"}
          </span>
        </div>
        <textarea
          id="column-input"
          value={input}
          onChange={(event) => {
            setInput(event.target.value);
            setError(null);
          }}
          spellCheck={false}
          placeholder={
            "A\nAB\nXFD\n28\n16384\nAB12\n$C$5\nA:E\n\nPaste a list, or click Load Example..."
          }
          className="ph-no-capture min-h-[300px] w-full min-w-0 resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[13px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          data-ph-no-capture
        />
        <p className="text-[11px] leading-relaxed text-ink-muted">
          Letters convert to 1-based numbers and 0-based indexes; numbers convert back to letters.
          Ranges such as A:E keep both ends. Excel stops at XFD (
          {MAX_EXCEL_COLUMNS.toLocaleString("en-US")} columns).
        </p>
      </div>

      <div className="flex min-w-0 flex-col gap-3">
        <output
          className="ph-no-capture flex items-start gap-2 rounded-md border border-border-default bg-subtle px-3 py-2.5 text-xs text-ink"
          data-ph-no-capture
        >
          <span className="mt-0.5 shrink-0 rounded bg-accent/10 p-1 text-accent">
            {summary.ok ? (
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

        {result.issues.length > 0 && (
          <div className="flex max-h-40 flex-col gap-1.5 overflow-y-auto">
            {result.issues.map((issue) => (
              <div
                key={`${issue.line}-${issue.column}-${issue.token}`}
                className="flex items-start gap-1.5 rounded-md border border-danger/30 bg-danger/10 px-2.5 py-1.5 text-[11px] leading-relaxed text-danger"
              >
                <span className="shrink-0 font-mono tabular-nums">
                  L{issue.line}:{issue.column}
                </span>
                <span className="min-w-0">{issue.message}</span>
              </div>
            ))}
          </div>
        )}

        {result.warnings.length > 0 && (
          <ul className="space-y-1 rounded-md border border-border-default bg-surface p-2.5 text-[11px] leading-relaxed text-ink-muted">
            {result.warnings.map((warning) => (
              <li key={warning} className="flex gap-1.5">
                <Info size={12} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />
                <span className="min-w-0">{warning}</span>
              </li>
            ))}
          </ul>
        )}

        {result.rows.length > 0 && (
          <div className="min-w-0 overflow-hidden rounded-md border border-border-default">
            <div className="flex items-center justify-between gap-2 border-b border-border-default bg-subtle px-2.5 py-1.5">
              <span className="text-[11px] font-medium text-ink">Converted references</span>
              <span className="font-mono text-[10px] tabular-nums text-ink-muted">
                {result.rows.length > PREVIEW_ROWS
                  ? `first ${PREVIEW_ROWS} of ${result.rows.length.toLocaleString("en-US")}`
                  : plural(result.rows.length, "row")}
              </span>
            </div>
            <div className="max-h-44 overflow-y-auto">
              <table className="w-full text-left text-[11px]">
                <thead className="sticky top-0 bg-subtle text-ink-muted">
                  <tr>
                    <th className="px-2.5 py-1 font-medium">input</th>
                    <th className="whitespace-nowrap px-2 py-1 font-medium">column</th>
                    <th className="whitespace-nowrap px-2 py-1 font-medium text-right">1-based</th>
                    <th className="whitespace-nowrap px-2.5 py-1 font-medium text-right">
                      0-based
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {previewRows.map(({ row, key }) => (
                    <tr key={key} className="border-t border-border-default">
                      <td className="max-w-0 truncate px-2.5 py-1 font-mono text-ink">
                        {row.input}
                      </td>
                      <td className="whitespace-nowrap px-2 py-1 font-mono text-ink-muted">
                        {describeRow(row)}
                      </td>
                      <td className="whitespace-nowrap px-2 py-1 text-right font-mono tabular-nums text-ink">
                        {row.endNumber
                          ? `${row.number.toLocaleString("en-US")}–${row.endNumber.toLocaleString("en-US")}`
                          : row.number.toLocaleString("en-US")}
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-1 text-right font-mono tabular-nums text-ink-muted">
                        {row.endNumber
                          ? `${row.index.toLocaleString("en-US")}–${(row.endNumber - 1).toLocaleString("en-US")}`
                          : row.index.toLocaleString("en-US")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tool-output" className="font-medium text-ink">
            {format === "json" ? "JSON output" : "Table output"}
          </label>
          <div className="inline-flex rounded-md border border-border-default bg-subtle p-0.5 text-[11px]">
            {FORMATS.map((option) => {
              const Icon = option.icon;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={format === option.value}
                  onClick={() => setFormat(option.value)}
                  className={`inline-flex items-center gap-1 rounded px-2 py-1 font-medium transition-colors ${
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

        <textarea
          id="tool-output"
          readOnly
          value={outputText}
          spellCheck={false}
          placeholder="The converted table appears here..."
          className="ph-no-capture min-h-[300px] w-full min-w-0 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          data-ph-no-capture
        />

        <p className="text-[11px] leading-relaxed text-ink-muted">
          Table output is tab-separated, so it pastes into a spreadsheet as columns. JSON output
          keeps <code className="font-mono text-[11px]">number</code> (1-based) and{" "}
          <code className="font-mono text-[11px]">index</code> (0-based) side by side.
        </p>
      </div>
    </ToolWorkspace>
  );
}
