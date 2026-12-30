import { AlertTriangle, CheckCircle2, Download, FileText, Info, Settings2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  type CharCategory,
  type CleanOptions,
  cleanInvisibleText,
  DEFAULT_OPTIONS,
  type DetectedChar,
  SAMPLE_OPTIONS,
  SAMPLE_TEXT,
} from "./logic";
import { meta } from "./meta";

const SHARE_HASH_LIMIT = 16_000;

interface SharedState {
  input?: string;
  options?: Partial<CleanOptions>;
}

const OPTION_ROWS: { key: keyof CleanOptions; label: string; hint: string }[] = [
  {
    key: "removeZeroWidth",
    label: "Zero-width & format characters",
    hint: "U+200B, U+200C, U+200D, U+2060, U+FEFF, U+00AD, fillers",
  },
  {
    key: "removeWatermarks",
    label: "Variation selectors & tag characters",
    hint: "U+FE00-FE0F, U+E0100-E01EF, U+E0000-E007F",
  },
  {
    key: "removeBidiControls",
    label: "Bidi control characters",
    hint: "U+202A-202E, U+2066-2069, LRM/RLM/ALM",
  },
  {
    key: "normalizeSpaces",
    label: "Non-breaking & typographic spaces",
    hint: "U+00A0, U+202F, U+2000-200A to space",
  },
  {
    key: "normalizeTypography",
    label: "Smart quotes, dashes & ellipsis",
    hint: "curly quotes, en/em dash, minus, ellipsis to ASCII",
  },
  {
    key: "normalizeLineEndings",
    label: "Line endings",
    hint: "CRLF, CR, U+2028, U+2029 to LF",
  },
];

const CATEGORY_LABELS: Record<CharCategory, string> = {
  "zero-width": "zero-width",
  watermark: "watermark",
  "bidi-control": "bidi",
  space: "space",
  typography: "typography",
  "line-ending": "line ending",
};

const badgeClass =
  "rounded border border-border-default bg-surface px-2 py-0.5 font-mono text-[11px] tabular-nums text-ink-muted";

function formatNumber(value: number): string {
  return value.toLocaleString("en-US");
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function actionText(item: DetectedChar): string {
  if (item.action === "removed") return "removed";
  if (item.action === "kept") return "kept (option off)";
  if (item.replacement === " ") return "replaced with space";
  if (item.replacement === "\n") return "replaced with LF";
  if (item.replacement === "") return "removed";
  return `replaced with ${item.replacement}`;
}

function offsetForLineColumn(text: string, targetLine: number, targetColumn: number): number {
  let line = 1;
  let column = 1;
  let index = 0;
  while (index < text.length) {
    if (line === targetLine && column >= targetColumn) return index;
    if (line > targetLine) return index;
    const codePoint = text.codePointAt(index) ?? 0;
    if (codePoint === 0x0d && text.charCodeAt(index + 1) === 0x0a) {
      index += 2;
      line += 1;
      column = 1;
      continue;
    }
    if (codePoint === 0x0a || codePoint === 0x0d || codePoint === 0x2028 || codePoint === 0x2029) {
      index += 1;
      line += 1;
      column = 1;
      continue;
    }
    index += codePoint > 0xffff ? 2 : 1;
    column += 1;
  }
  return Math.min(index, text.length);
}

export default function Tool() {
  const [input, setInput] = useState("");
  const [options, setOptions] = useState<CleanOptions>(DEFAULT_OPTIONS);
  const [showError, setShowError] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      setInput(chained);
      return;
    }
    decodeStateFromHash<SharedState>().then((restored) => {
      if (!restored) return;
      if (typeof restored.input === "string") setInput(restored.input);
      if (restored.options) setOptions({ ...DEFAULT_OPTIONS, ...restored.options });
    });
  }, []);

  const result = useMemo(() => cleanInvisibleText(input, options), [input, options]);
  const outputText = result.ok ? result.cleaned : "";
  const stats = result.ok ? result.stats : null;
  const detected = result.ok ? result.detected : [];
  const error = !result.ok && (input.length > 0 || showError) ? result.error : null;
  const hasResult = result.ok;

  const updateOption = (key: keyof CleanOptions, value: boolean) => {
    setOptions((current) => ({ ...current, [key]: value }));
  };

  const handleDownload = () => {
    if (!outputText) return;
    const blob = new Blob([outputText], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "cleaned.txt";
    link.click();
    URL.revokeObjectURL(url);
  };

  const jumpToDetection = (item: DetectedChar) => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    const start = offsetForLineColumn(input, item.firstLine, item.firstColumn);
    const length = item.codePoint > 0xffff ? 2 : 1;
    textarea.focus();
    textarea.setSelectionRange(start, Math.min(start + length, input.length));
  };

  const summaryText = (() => {
    if (!stats) return "";
    if (stats.flaggedCount === 0) {
      return "Clean already: no invisible, watermark, bidi, typographic-space, or smart-punctuation characters found.";
    }
    if (stats.keptCount > 0) {
      return `${formatNumber(stats.keptCount)} flagged occurrence${stats.keptCount === 1 ? "" : "s"} kept because the matching option is off.`;
    }
    return `${formatNumber(stats.removedCount)} removed and ${formatNumber(stats.replacedCount)} replaced; no flagged characters remain.`;
  })();

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Clean invisible characters"
      outputText={outputText}
      error={error}
      chainTargets={meta.chainTargets}
      onRun={() => setShowError(true)}
      onLoadExample={() => {
        setInput(SAMPLE_TEXT);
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
          ? async () => encodeStateToHash({ input, options })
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
            Cleanup options
          </div>
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {OPTION_ROWS.map(({ key, label, hint }) => (
              <label
                key={key}
                title={hint}
                className="flex cursor-pointer select-none items-start gap-1.5 rounded border border-border-default bg-surface px-2 py-1.5 text-[11px] leading-tight text-ink transition-colors hover:border-accent"
              >
                <input
                  type="checkbox"
                  checked={options[key]}
                  onChange={(event) => updateOption(key, event.target.checked)}
                  className="mt-0.5 accent-accent"
                />
                <span className="min-w-0">
                  <span className="block font-medium">{label}</span>
                  <span className="block break-words font-mono text-[10px] text-ink-muted">
                    {hint}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </div>

        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="invisible-unicode-input" className="font-medium text-ink">
            Input text
          </label>
          <span className="font-mono text-[11px] tabular-nums">
            {stats
              ? `${formatNumber(stats.inputChars)} chars · ${formatBytes(stats.inputBytes)}`
              : `${formatNumber(input.length)} chars`}
          </span>
        </div>

        <textarea
          ref={textareaRef}
          id="invisible-unicode-input"
          value={input}
          onChange={(event) => setInput(event.target.value)}
          spellCheck={false}
          placeholder={
            "Paste an LLM draft, code snippet, JSON, or CSV here. Hidden characters are removed as each option above is enabled.\n\nClick Load Example to see a BOM, zero-width spaces, non-breaking spaces, smart quotes, variation selectors, tag characters, a bidi override, and CRLF line endings."
          }
          className="ph-no-capture min-h-[300px] w-full resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[12px] leading-6 text-ink outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-accent"
          data-ph-no-capture
        />

        <p className="text-[11px] leading-relaxed text-ink-muted">
          Click a detected character on the right to select its first occurrence in the input.
          Columns count Unicode code points. Text is scanned in this tab and is capped at 256 KB per
          run.
        </p>
      </div>

      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tool-output" className="font-medium text-ink">
            Cleaned text
          </label>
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

        {hasResult && stats && (
          <div className="flex flex-wrap gap-1.5" aria-live="polite">
            <span className={badgeClass}>{formatNumber(stats.removedCount)} removed</span>
            <span className={badgeClass}>{formatNumber(stats.replacedCount)} replaced</span>
            {stats.keptCount > 0 && (
              <span className={badgeClass}>{formatNumber(stats.keptCount)} kept</span>
            )}
            <span className={badgeClass}>{formatNumber(stats.outputChars)} chars</span>
            <span className={badgeClass}>{formatBytes(stats.outputBytes)}</span>
          </div>
        )}

        {hasResult && stats && input.length > 0 && (
          <div
            className="ph-no-capture rounded-md border border-border-default bg-subtle px-3 py-2.5 text-[11px] leading-relaxed text-ink-muted"
            data-ph-no-capture
          >
            <div className="flex items-start gap-1.5 font-medium text-ink">
              {stats.keptCount > 0 ? (
                <AlertTriangle
                  size={14}
                  strokeWidth={1.75}
                  className="mt-0.5 shrink-0 text-accent"
                />
              ) : (
                <CheckCircle2
                  size={14}
                  strokeWidth={1.75}
                  className="mt-0.5 shrink-0 text-success"
                />
              )}
              <span className="min-w-0">{summaryText}</span>
            </div>
          </div>
        )}

        {hasResult && stats && detected.length > 0 && (
          <div
            className="ph-no-capture rounded-md border border-border-default bg-canvas p-3"
            data-ph-no-capture
          >
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-ink">
              <Info size={14} strokeWidth={1.75} className="shrink-0 text-accent" />
              Detected in input
              <span className="ml-auto font-mono tabular-nums text-ink-muted">
                {formatNumber(stats.flaggedCount)} occurrence
                {stats.flaggedCount === 1 ? "" : "s"} · {detected.length} code point
                {detected.length === 1 ? "" : "s"}
              </span>
            </div>
            <ul className="mt-1.5 max-h-48 space-y-1 overflow-auto">
              {detected.map((item) => (
                <li key={item.codePoint}>
                  <button
                    type="button"
                    onClick={() => jumpToDetection(item)}
                    className="flex w-full flex-wrap items-center gap-x-2 gap-y-0.5 rounded px-1.5 py-1 text-left text-[11px] leading-tight text-ink-muted transition-colors hover:bg-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    <span className="font-mono font-medium text-ink">{item.code}</span>
                    <span className="min-w-0 flex-1 basis-32 truncate text-ink" title={item.name}>
                      {item.name}
                    </span>
                    <span className={badgeClass}>{CATEGORY_LABELS[item.category]}</span>
                    <span className="font-mono tabular-nums">×{formatNumber(item.count)}</span>
                    <span className="font-mono tabular-nums">
                      line {item.firstLine}, col {item.firstColumn}
                    </span>
                    <span
                      className={
                        item.action === "removed"
                          ? "font-medium text-success"
                          : item.action === "kept"
                            ? "font-medium text-accent"
                            : "font-medium text-ink"
                      }
                    >
                      {actionText(item)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="flex min-h-6 items-center gap-1.5 text-xs text-ink-muted">
          <FileText size={14} strokeWidth={1.75} />
          <label htmlFor="tool-output" className="font-medium text-ink">
            Cleaned output
          </label>
        </div>

        <textarea
          id="tool-output"
          readOnly
          value={outputText}
          spellCheck={false}
          placeholder="Cleaned text appears here. Click Load Example to see a draft with a BOM, zero-width spaces, non-breaking spaces, smart quotes, variation selectors, tag characters, a bidi override, and CRLF line endings."
          className="ph-no-capture min-h-[300px] w-full flex-1 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[12px] leading-6 text-ink outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[360px]"
          data-ph-no-capture
        />
      </div>
    </ToolWorkspace>
  );
}
