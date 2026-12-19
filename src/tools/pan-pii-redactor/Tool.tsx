import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Info, Upload } from "lucide-react";
import { type ChangeEvent, type DragEvent, useEffect, useMemo, useRef, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { trackToolAction, trackToolExported } from "@/lib/analytics";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  CATEGORY_LABELS,
  DEFAULT_REDACT_OPTIONS,
  type DelimiterOption,
  type HeaderMatch,
  MAX_INPUT_CHARS,
  type RedactionCategory,
  type RedactionFinding,
  type RedactionStyle,
  type RedactOptions,
  type RedactResult,
  redactSpreadsheet,
  SAMPLE_CSV,
  STRUCTURED_CATEGORIES,
  sanitizeRedactOptions,
} from "./logic";
import { meta } from "./meta";
import { MAX_XLSX_FILE_BYTES, parseXlsx, type XlsxSheet } from "./xlsx";

const MAX_TEXT_FILE_BYTES = MAX_INPUT_CHARS;
const MAX_LOG_ROWS = 12;

const DELIMITERS: { value: DelimiterOption; label: string }[] = [
  { value: "auto", label: "Auto-detect" },
  { value: ",", label: "Comma (,)" },
  { value: "\t", label: "Tab" },
  { value: ";", label: "Semicolon (;)" },
  { value: "|", label: "Pipe (|)" },
];

const REDACTION_STYLES: { value: RedactionStyle; label: string; hint: string }[] = [
  { value: "label", label: "Labels", hint: "[PAN]" },
  { value: "token", label: "Numbered tokens", hint: "[PAN_1]" },
];

const CATEGORY_ORDER: RedactionCategory[] = [
  "pan",
  "aadhaar",
  "gstin",
  "email",
  "phone",
  "ifsc",
  "card",
  "name",
  "dob",
  "address",
  "bankAccount",
  "custom",
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count.toLocaleString("en-US")} ${count === 1 ? singular : pluralForm}`;
}

function delimiterLabel(delimiter: string): string {
  if (delimiter === "\t") return "Tab";
  if (delimiter === ",") return "Comma";
  if (delimiter === ";") return "Semicolon";
  if (delimiter === "|") return "Pipe";
  return delimiter;
}

function downloadBaseName(name: string | null): string {
  if (!name) return "spreadsheet";
  const base = name
    .replace(/\.[^.]+$/, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return base || "spreadsheet";
}

const labelClass = "text-[11px] font-medium text-ink";

export default function Tool() {
  const [input, setInput] = useState("");
  const [options, setOptions] = useState<RedactOptions>(DEFAULT_REDACT_OPTIONS);
  const [customTermsText, setCustomTermsText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [fileInfo, setFileInfo] = useState<{ name: string; bytes: number } | null>(null);
  const [xlsxSheets, setXlsxSheets] = useState<XlsxSheet[]>([]);
  const [xlsxWarnings, setXlsxWarnings] = useState<string[]>([]);
  const [activeSheet, setActiveSheet] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      setInput(chained);
      return;
    }
    decodeStateFromHash<{ options?: unknown }>().then((restored) => {
      if (!restored) return;
      const restoredOptions = sanitizeRedactOptions(restored.options);
      setOptions((current) => ({ ...restoredOptions, customTerms: current.customTerms }));
    });
  }, []);

  const optionsWithTerms = useMemo<RedactOptions>(
    () => ({
      ...options,
      customTerms: customTermsText.split(/\r?\n/),
    }),
    [options, customTermsText],
  );

  const result = useMemo<RedactResult | null>(
    () => (input.trim() ? redactSpreadsheet(input, optionsWithTerms) : null),
    [input, optionsWithTerms],
  );

  const outputText = result?.ok ? result.csv : "";
  const visibleError = error ?? (result && !result.ok ? result.error : null);

  const summary = useMemo(() => {
    if (!input.trim()) {
      return {
        tone: "wait" as const,
        title: "Waiting for a spreadsheet",
        detail:
          "Paste CSV or TSV data, open a .csv or .xlsx file, or click Load Example. Everything runs in this tab.",
      };
    }
    if (!result) {
      return {
        tone: "wait" as const,
        title: "Reading input",
        detail: "Preparing the redaction preview.",
      };
    }
    if (!result.ok) {
      return {
        tone: "wait" as const,
        title: "Blocked: fix the input",
        detail: "No redacted CSV was generated. The problem is listed above.",
      };
    }
    const stats = result.stats;
    if (stats.replacements === 0) {
      return {
        tone: "warn" as const,
        title: "No matching PII found",
        detail: `${plural(stats.rows, "data row")} and ${plural(stats.columns, "column")} scanned. Check enabled categories, header names, or extra terms before sharing.`,
      };
    }
    return {
      tone: "ok" as const,
      title: `Redacted ${plural(stats.replacements, "value")} across ${plural(stats.cellsRedacted, "cell")}`,
      detail: `${plural(stats.rows, "data row")} · ${plural(stats.columns, "column")} · ${delimiterLabel(result.delimiter)} delimiter`,
    };
  }, [input, result]);

  const allWarnings = useMemo(
    () => [...xlsxWarnings, ...(result?.ok ? result.warnings : [])],
    [xlsxWarnings, result],
  );

  const categoryBadges = useMemo(() => {
    if (!result?.ok) return [];
    return CATEGORY_ORDER.map((category) => ({
      category,
      label: CATEGORY_LABELS[category],
      count: result.stats.byCategory[category],
    })).filter((item) => item.count > 0);
  }, [result]);

  const updateCategory = (key: keyof RedactOptions["categories"], value: boolean) => {
    setOptions((current) => ({
      ...current,
      categories: { ...current.categories, [key]: value },
    }));
    setError(null);
  };

  const applyFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    const lowerName = file.name.toLowerCase();
    const isXlsx =
      lowerName.endsWith(".xlsx") ||
      file.type === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

    if (lowerName.endsWith(".xls") || lowerName.endsWith(".xlsm") || lowerName.endsWith(".xlsb")) {
      setError(
        "Legacy or macro Excel formats (.xls, .xlsm, .xlsb) are not supported. Save the workbook as .xlsx or CSV, then open it again.",
      );
      return;
    }

    try {
      if (isXlsx) {
        if (file.size > MAX_XLSX_FILE_BYTES) {
          setError(
            `The XLSX file is ${formatBytes(file.size)}, above the ${formatBytes(MAX_XLSX_FILE_BYTES)} limit. Split the workbook before redacting.`,
          );
          return;
        }
        const parsed = await parseXlsx(await file.arrayBuffer());
        if (!parsed.ok) {
          setError(parsed.error);
          return;
        }
        setXlsxSheets(parsed.sheets);
        setXlsxWarnings(parsed.warnings);
        setActiveSheet(0);
        setFileInfo({ name: file.name, bytes: file.size });
        setInput(parsed.sheets[0].csv);
        setError(null);
        trackToolAction(meta.slug, "upload");
        return;
      }

      if (file.size > MAX_TEXT_FILE_BYTES) {
        setError(
          `The file is ${formatBytes(file.size)}, above the ${formatBytes(MAX_TEXT_FILE_BYTES)} CSV limit. Split the sheet before redacting.`,
        );
        return;
      }
      const text = await file.text();
      if (text.includes("\u0000")) {
        setError(
          "This file is binary or not UTF-8 text. Open .xlsx workbooks directly or export the sheet as UTF-8 CSV.",
        );
        return;
      }
      setXlsxSheets([]);
      setXlsxWarnings([]);
      setActiveSheet(0);
      setFileInfo({ name: file.name, bytes: file.size });
      setInput(text);
      setError(null);
      trackToolAction(meta.slug, "upload");
    } catch {
      setError(
        "The browser could not read this file. Try exporting it again as UTF-8 CSV or .xlsx.",
      );
    }
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    await applyFile(event.target.files?.[0]);
    event.target.value = "";
  };

  const handleDrop = async (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    await applyFile(event.dataTransfer.files?.[0]);
  };

  const handleSheetSelect = (index: number) => {
    const sheet = xlsxSheets[index];
    if (!sheet) return;
    setActiveSheet(index);
    setInput(sheet.csv);
    setError(null);
  };

  const handleClear = () => {
    setInput("");
    setOptions(DEFAULT_REDACT_OPTIONS);
    setCustomTermsText("");
    setError(null);
    setFileInfo(null);
    setXlsxSheets([]);
    setXlsxWarnings([]);
    setActiveSheet(0);
  };

  const handleDownload = () => {
    if (!outputText) return;
    const blob = new Blob(["\uFEFF", outputText], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${downloadBaseName(fileInfo?.name ?? null)}-redacted.csv`;
    link.click();
    URL.revokeObjectURL(url);
    trackToolExported(meta.slug, "download", "csv");
  };

  const toneClass =
    summary.tone === "ok" ? "border-success/30 bg-success/10" : "border-border-default bg-subtle";

  const iconClass =
    summary.tone === "ok"
      ? "text-success"
      : summary.tone === "warn"
        ? "text-accent"
        : "text-ink-muted";

  const activeSheetName = xlsxSheets[activeSheet]?.name;

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Redact PII"
      chainTargets={meta.chainTargets}
      outputText={outputText}
      error={visibleError}
      onRun={() => {
        if (!input.trim()) {
          setError("Paste CSV or TSV data, or open a .csv, .tsv, or .xlsx file first.");
          return;
        }
        if (result && !result.ok) {
          setError(result.error);
          return;
        }
        setError(null);
      }}
      onLoadExample={() => {
        setOptions(DEFAULT_REDACT_OPTIONS);
        setCustomTermsText("");
        setFileInfo(null);
        setXlsxSheets([]);
        setXlsxWarnings([]);
        setActiveSheet(0);
        setInput(SAMPLE_CSV);
        setError(null);
      }}
      onClear={handleClear}
      onShareState={async () =>
        encodeStateToHash({
          options: {
            delimiter: options.delimiter,
            hasHeader: options.hasHeader,
            detectColumns: options.detectColumns,
            categories: options.categories,
            style: options.style,
          },
        })
      }
    >
      <div className="ph-no-capture flex min-w-0 flex-col gap-2" data-ph-no-capture>
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="pan-input" className="font-medium text-ink">
            CSV or TSV data
          </label>
          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums">
            {input && (
              <span>
                {result?.ok
                  ? `${plural(result.stats.rows, "row")} · ${result.stats.columns} cols`
                  : `${input.split("\n").length} lines`}
              </span>
            )}
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.tsv,.txt,.xlsx,text/csv,text/tab-separated-values,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={handleFileChange}
              className="ph-no-capture hidden"
              data-ph-no-capture
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1 rounded border border-border-default bg-surface px-2 py-0.5 font-sans text-[11px] font-medium text-ink transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Upload size={12} strokeWidth={1.75} />
              Open CSV / XLSX
            </button>
          </div>
        </div>

        <section
          aria-label="Spreadsheet input drop zone"
          onDragOver={(event) => {
            event.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`ph-no-capture flex min-w-0 flex-col gap-2 rounded-md transition-colors ${
            isDragging ? "ring-2 ring-accent" : ""
          }`}
          data-ph-no-capture
        >
          <textarea
            id="pan-input"
            value={input}
            onChange={(event) => {
              setFileInfo(null);
              setXlsxSheets([]);
              setXlsxWarnings([]);
              setActiveSheet(0);
              setInput(event.target.value);
              setError(null);
            }}
            spellCheck={false}
            placeholder={
              'employee_id,full_name,pan_number,email,phone,dob,address\nEMP-1042,Ramesh Kumar,ABCPD1234E,ramesh@example.in,+91 98765 43210,1988-04-12,"14 MG Road, Pune"\n\nPaste CSV or TSV, drop a .csv / .xlsx file, or click Load Example...'
            }
            className="ph-no-capture min-h-[300px] w-full min-w-0 resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[13px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            data-ph-no-capture
          />

          {fileInfo && (
            <div className="flex min-w-0 flex-wrap items-center gap-2 rounded-md border border-border-default bg-subtle px-2.5 py-2 text-[11px] text-ink-muted">
              <FileSpreadsheet size={13} strokeWidth={1.75} className="shrink-0 text-accent" />
              <span className="min-w-0 flex-1 break-words">
                <span className="font-medium text-ink">{fileInfo.name}</span>
                {" · "}
                {formatBytes(fileInfo.bytes)}
                {xlsxSheets.length > 0
                  ? ` · XLSX reading ${activeSheetName ? `"${activeSheetName}"` : "worksheet"} (${plural(xlsxSheets.length, "sheet")})`
                  : " · CSV text"}
              </span>
              {xlsxSheets.length > 1 && (
                <label className="flex min-w-0 items-center gap-1.5">
                  <span>Sheet</span>
                  <select
                    aria-label="Choose worksheet"
                    value={activeSheet}
                    onChange={(event) => handleSheetSelect(Number(event.target.value))}
                    className="ph-no-capture h-7 max-w-[180px] min-w-0 rounded border border-border-default bg-surface px-2 font-mono text-[11px] text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    data-ph-no-capture
                  >
                    {xlsxSheets.map((sheet, index) => (
                      <option key={sheet.name} value={index}>
                        {sheet.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          )}
        </section>

        <p className="text-[11px] leading-relaxed text-ink-muted">
          CSV stays text; .xlsx workbooks are unzipped locally with the browser's built-in
          decompression and converted to rows. Export is always redacted CSV, and XLSX formatting or
          formulas are not preserved.
        </p>

        <div className="flex flex-col gap-1.5">
          <span className={labelClass}>Detect and redact</span>
          <div className="grid grid-cols-1 gap-1.5 rounded-md border border-border-default bg-subtle p-2.5 sm:grid-cols-2">
            {STRUCTURED_CATEGORIES.map((category) => (
              <label
                key={category.key}
                className="flex min-w-0 items-start gap-1.5 text-[11px] text-ink-muted"
              >
                <input
                  type="checkbox"
                  checked={options.categories[category.key]}
                  onChange={(event) => updateCategory(category.key, event.target.checked)}
                  className="ph-no-capture mt-0.5 h-3.5 w-3.5 shrink-0 accent-accent"
                  data-ph-no-capture
                />
                <span className="min-w-0 leading-snug">
                  <span className="font-medium text-ink">{category.label}</span>
                  <span className="block text-[10px] text-ink-muted">{category.hint}</span>
                </span>
              </label>
            ))}
            <label className="flex min-w-0 items-start gap-1.5 text-[11px] text-ink-muted">
              <input
                type="checkbox"
                checked={options.detectColumns}
                onChange={(event) => {
                  setOptions((current) => ({ ...current, detectColumns: event.target.checked }));
                  setError(null);
                }}
                className="ph-no-capture mt-0.5 h-3.5 w-3.5 shrink-0 accent-accent"
                data-ph-no-capture
              />
              <span className="min-w-0 leading-snug">
                <span className="font-medium text-ink">Header-aware columns</span>
                <span className="block text-[10px] text-ink-muted">
                  name, DOB, address, bank account
                </span>
              </span>
            </label>
            <label className="flex min-w-0 items-start gap-1.5 text-[11px] text-ink-muted">
              <input
                type="checkbox"
                checked={options.hasHeader}
                onChange={(event) => {
                  setOptions((current) => ({ ...current, hasHeader: event.target.checked }));
                  setError(null);
                }}
                className="ph-no-capture mt-0.5 h-3.5 w-3.5 shrink-0 accent-accent"
                data-ph-no-capture
              />
              <span className="min-w-0 leading-snug">
                <span className="font-medium text-ink">First row is header</span>
                <span className="block text-[10px] text-ink-muted">
                  keep column titles; detect PII columns
                </span>
              </span>
            </label>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-1">
            <span className={labelClass}>Replacement style</span>
            <div className="inline-flex w-fit max-w-full flex-wrap rounded-md border border-border-default bg-subtle p-0.5 text-xs">
              {REDACTION_STYLES.map((style) => (
                <button
                  key={style.value}
                  type="button"
                  aria-pressed={options.style === style.value}
                  onClick={() => {
                    setOptions((current) => ({ ...current, style: style.value }));
                    setError(null);
                  }}
                  className={`rounded px-2.5 py-1 font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                    options.style === style.value
                      ? "bg-surface text-ink shadow-sm"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  {style.label}{" "}
                  <span className="font-mono text-[10px] text-ink-muted">{style.hint}</span>
                </button>
              ))}
            </div>
          </div>

          <label className="flex min-w-0 flex-col gap-1">
            <span className={labelClass}>delimiter (for pasted data)</span>
            <select
              id="csv-delimiter"
              value={options.delimiter}
              onChange={(event) => {
                setOptions((current) => ({
                  ...current,
                  delimiter: event.target.value as DelimiterOption,
                }));
                setError(null);
              }}
              className="ph-no-capture h-9 w-full min-w-0 rounded-md border border-border-default bg-canvas px-2 font-mono text-[12px] text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              data-ph-no-capture
            >
              {DELIMITERS.map((delimiter) => (
                <option key={delimiter.label} value={delimiter.value}>
                  {delimiter.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label className="flex min-w-0 flex-col gap-1">
          <span className={labelClass}>
            Extra terms to redact (optional, one per line, whole-word match)
          </span>
          <textarea
            id="custom-terms"
            value={customTermsText}
            onChange={(event) => {
              setCustomTermsText(event.target.value);
              setError(null);
            }}
            spellCheck={false}
            rows={2}
            placeholder={"Ramesh Kumar\n14 MG Road, Pune"}
            className="ph-no-capture min-h-[56px] w-full min-w-0 resize-y rounded-md border border-border-default bg-canvas px-2.5 py-2 font-mono text-[12px] leading-5 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            data-ph-no-capture
          />
        </label>

        <p className="text-[11px] leading-relaxed text-ink-muted">
          Named columns use header rules; free text is scanned for structured IDs only. Share copies
          redaction settings through the URL hash, never cell data or extra terms.
        </p>
      </div>

      <div className="ph-no-capture flex min-w-0 flex-col gap-3" data-ph-no-capture>
        <output
          className={`ph-no-capture flex items-start gap-2 rounded-md border px-3 py-2.5 text-xs text-ink ${toneClass}`}
          data-ph-no-capture
        >
          <span className="mt-0.5 shrink-0 rounded bg-surface/70 p-1">
            {summary.tone === "ok" ? (
              <CheckCircle2 size={12} strokeWidth={1.75} className={iconClass} />
            ) : (
              <AlertTriangle size={12} strokeWidth={1.75} className={iconClass} />
            )}
          </span>
          <span className="min-w-0">
            <span className="block font-medium">{summary.title}</span>
            <span className="mt-0.5 block leading-relaxed text-ink-muted">{summary.detail}</span>
          </span>
        </output>

        {categoryBadges.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-medium">
            {categoryBadges.map((item) => (
              <span
                key={item.category}
                className="rounded border border-border-default bg-surface px-1.5 py-0.5 font-mono uppercase tracking-wide text-ink-muted tabular-nums"
              >
                {item.label} <span className="text-ink">{item.count.toLocaleString("en-US")}</span>
              </span>
            ))}
          </div>
        )}

        {allWarnings.length > 0 && (
          <ul className="space-y-1 rounded-md border border-border-default bg-surface p-2.5 text-[11px] leading-relaxed text-ink-muted">
            {allWarnings.map((warning) => (
              <li key={warning} className="flex gap-1.5">
                <Info size={12} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />
                <span className="min-w-0">{warning}</span>
              </li>
            ))}
          </ul>
        )}

        {result?.ok && result.headerMatches.length > 0 && (
          <div className="min-w-0 overflow-hidden rounded-md border border-border-default">
            <div className="flex items-center justify-between gap-2 border-b border-border-default bg-subtle px-2.5 py-1.5">
              <span className="text-[11px] font-medium text-ink">
                Sensitive columns matched by header
              </span>
              <span className="font-mono text-[10px] tabular-nums text-ink-muted">
                {plural(result.headerMatches.length, "column")}
              </span>
            </div>
            <div className="max-h-36 overflow-y-auto">
              <table className="w-full table-fixed text-left text-[11px]">
                <thead className="sticky top-0 bg-subtle text-ink-muted">
                  <tr>
                    <th className="w-1/2 px-2.5 py-1 font-medium">column</th>
                    <th className="w-1/2 px-2.5 py-1 font-medium">redacted as</th>
                  </tr>
                </thead>
                <tbody>
                  {result.headerMatches.map((match: HeaderMatch) => (
                    <tr
                      key={`${match.column}-${match.name}`}
                      className="border-t border-border-default"
                    >
                      <td className="truncate px-2.5 py-1 font-mono text-ink">{match.name}</td>
                      <td className="truncate px-2.5 py-1 font-mono uppercase text-ink-muted">
                        {CATEGORY_LABELS[match.category]}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {result?.ok && result.findings.length > 0 && (
          <div className="min-w-0 overflow-hidden rounded-md border border-border-default">
            <div className="flex items-center justify-between gap-2 border-b border-border-default bg-subtle px-2.5 py-1.5">
              <span className="text-[11px] font-medium text-ink">
                Redaction log (row and type only)
              </span>
              <span className="font-mono text-[10px] tabular-nums text-ink-muted">
                {result.findingsTruncated
                  ? "first 500 cells"
                  : plural(result.findings.length, "entry", "entries")}
              </span>
            </div>
            <div className="max-h-36 overflow-y-auto divide-y divide-border-default">
              {result.findings.slice(0, MAX_LOG_ROWS).map((finding: RedactionFinding) => (
                <div
                  key={`${finding.row}-${finding.column}-${finding.category}`}
                  className="flex min-w-0 items-center gap-2 px-2.5 py-1.5 text-[11px]"
                >
                  <span className="w-14 shrink-0 font-mono tabular-nums text-ink-muted">
                    row {finding.row}
                  </span>
                  <span className="min-w-0 flex-1 truncate font-mono text-ink">
                    {finding.columnName}
                  </span>
                  <span className="shrink-0 rounded border border-border-default bg-subtle px-1.5 py-0.5 font-mono text-[10px] uppercase text-ink-muted">
                    {CATEGORY_LABELS[finding.category]}
                    {finding.count > 1 ? ` ×${finding.count}` : ""}
                  </span>
                </div>
              ))}
              {result.findings.length > MAX_LOG_ROWS && (
                <p className="px-2.5 py-1.5 text-[10px] text-ink-muted">
                  Showing the first {MAX_LOG_ROWS} of{" "}
                  {plural(result.findings.length, "logged cell")}
                  {result.findingsTruncated ? "+" : ""}. The output includes every replacement.
                </p>
              )}
            </div>
          </div>
        )}

        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tool-output" className="font-medium text-ink">
            Redacted CSV
          </label>
          <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
            {outputText && <span>{formatBytes(result?.ok ? result.bytes : 0)}</span>}
            <button
              type="button"
              disabled={!outputText}
              onClick={handleDownload}
              className="inline-flex items-center gap-1 rounded border border-border-default bg-surface px-2 py-0.5 font-sans text-[11px] font-medium text-ink transition-colors hover:border-accent disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Download size={12} strokeWidth={1.75} />
              Save .csv
            </button>
          </div>
        </div>

        <textarea
          id="tool-output"
          readOnly
          value={outputText}
          spellCheck={false}
          placeholder="The redacted CSV appears here. Original values are replaced in this tab as you type or load a file."
          className="ph-no-capture min-h-[300px] w-full min-w-0 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          data-ph-no-capture
        />

        <p className="text-[11px] leading-relaxed text-ink-muted">
          Output is plain CSV with the same rows and delimiter. Review the redacted file before
          sharing. The log never prints original cell values.
        </p>
      </div>
    </ToolWorkspace>
  );
}
