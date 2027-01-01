import { AlertTriangle, ArrowLeftRight, CheckCircle2, Info } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  analyzePair,
  auditBatch,
  DARK_PRESETS,
  MAX_FONT_SIZE,
  MAX_FONT_WEIGHT,
  MIN_FONT_SIZE,
  MIN_FONT_WEIGHT,
  type OutputFormat,
  parseColor,
  renderOutput,
  SAMPLE_BACKGROUND,
  SAMPLE_BATCH,
  SAMPLE_SIZE,
  SAMPLE_TEXT,
  SAMPLE_WEIGHT,
} from "./logic";
import { meta } from "./meta";

const SHARE_HASH_LIMIT = 8_000;
const FORMATS: { value: OutputFormat; label: string }[] = [
  { value: "report", label: "Report" },
  { value: "json", label: "JSON" },
  { value: "css", label: "CSS" },
];

const WEIGHTS = [400, 500, 600, 700, 800];

interface ShareState {
  text?: string;
  background?: string;
  fontSize?: number;
  fontWeight?: number;
  batch?: string;
  format?: OutputFormat;
}

function pickerHex(value: string, fallback: string): string {
  const parsed = parseColor(value);
  return parsed.ok ? parsed.color.hex : fallback;
}

function passLabel(pass: boolean): string {
  return pass ? "Pass" : "Fail";
}

function VerdictBadge({ pass, label }: { pass: boolean; label: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium ${
        pass
          ? "border-success/30 bg-success/10 text-success"
          : "border-danger/30 bg-danger/10 text-danger"
      }`}
    >
      <span className="font-mono text-[10px] font-semibold">{passLabel(pass)}</span>
      {label}
    </span>
  );
}

export default function Tool() {
  const [text, setText] = useState(SAMPLE_TEXT);
  const [background, setBackground] = useState(SAMPLE_BACKGROUND);
  const [fontSizeInput, setFontSizeInput] = useState(String(SAMPLE_SIZE));
  const [fontWeight, setFontWeight] = useState(SAMPLE_WEIGHT);
  const [batch, setBatch] = useState("");
  const [format, setFormat] = useState<OutputFormat>("report");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      setText(chained.trim());
      return;
    }
    decodeStateFromHash<ShareState>().then((restored) => {
      if (!restored) return;
      if (typeof restored.text === "string") setText(restored.text);
      if (typeof restored.background === "string") setBackground(restored.background);
      if (typeof restored.fontSize === "number" && Number.isFinite(restored.fontSize)) {
        setFontSizeInput(String(restored.fontSize));
      }
      if (
        typeof restored.fontWeight === "number" &&
        restored.fontWeight >= MIN_FONT_WEIGHT &&
        restored.fontWeight <= MAX_FONT_WEIGHT
      ) {
        setFontWeight(restored.fontWeight);
      }
      if (typeof restored.batch === "string") setBatch(restored.batch);
      if (restored.format === "report" || restored.format === "json" || restored.format === "css") {
        setFormat(restored.format);
      }
    });
  }, []);

  const fontSizePx = useMemo(() => {
    const parsed = Number(fontSizeInput);
    if (!Number.isFinite(parsed) || fontSizeInput.trim() === "") return SAMPLE_SIZE;
    return Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, Math.round(parsed)));
  }, [fontSizeInput]);

  const options = useMemo(() => ({ fontSizePx, fontWeight }), [fontSizePx, fontWeight]);

  const single = useMemo(() => analyzePair(text, background, options), [text, background, options]);
  const batchResult = useMemo(() => auditBatch(batch, options), [batch, options]);

  const analysis = single.ok ? single.analysis : null;
  const outputText = useMemo(() => {
    if (!analysis) return "";
    return renderOutput(analysis, batchResult, format);
  }, [analysis, batchResult, format]);

  const textPicker = pickerHex(text, "#fafafa");
  const backgroundPicker = pickerHex(background, "#09090b");
  const previewText = analysis?.text ?? textPicker;
  const previewBackground = analysis?.background ?? backgroundPicker;
  const displayError = error ?? (single.ok ? null : single.error);

  const batchSummary = useMemo(() => {
    if (batchResult.rows.length === 0) return "";
    const passAA = batchResult.rows.filter((row) => row.passesAA).length;
    const passLc75 = batchResult.rows.filter((row) => row.passesLc75).length;
    return `${batchResult.rows.length} pair${batchResult.rows.length === 1 ? "" : "s"} · ${passAA} pass WCAG AA · ${passLc75} pass APCA Lc 75`;
  }, [batchResult]);

  const applyPreset = (nextText: string, nextBackground: string) => {
    setText(nextText);
    setBackground(nextBackground);
    setError(null);
  };

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Check contrast"
      outputText={outputText}
      error={displayError}
      onRun={() => setError(single.ok ? null : single.error)}
      onLoadExample={() => {
        setText(SAMPLE_TEXT);
        setBackground(SAMPLE_BACKGROUND);
        setFontSizeInput(String(SAMPLE_SIZE));
        setFontWeight(SAMPLE_WEIGHT);
        setBatch(SAMPLE_BATCH);
        setFormat("report");
        setError(null);
      }}
      onClear={() => {
        setText("");
        setBackground("");
        setFontSizeInput(String(SAMPLE_SIZE));
        setFontWeight(SAMPLE_WEIGHT);
        setBatch("");
        setFormat("report");
        setError(null);
      }}
      onShareState={async () =>
        encodeStateToHash<ShareState>({
          text,
          background,
          fontSize: fontSizePx,
          fontWeight,
          batch: batch.length <= SHARE_HASH_LIMIT ? batch : "",
          format,
        })
      }
    >
      <div className="flex min-w-0 flex-col gap-4">
        <div
          className="flex flex-col gap-3 rounded-md border border-border-default bg-canvas p-3 ph-no-capture"
          data-ph-no-capture
        >
          <div className="flex flex-col gap-2">
            <label htmlFor="text-color" className="text-xs font-medium text-ink">
              Text color
            </label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                aria-label="Text color picker"
                value={textPicker}
                onChange={(event) => {
                  setText(event.target.value);
                  setError(null);
                }}
                className="h-8 w-10 shrink-0 cursor-pointer rounded-md border border-border-default bg-surface p-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              />
              <input
                id="text-color"
                type="text"
                value={text}
                onChange={(event) => {
                  setText(event.target.value);
                  setError(null);
                }}
                spellCheck={false}
                autoComplete="off"
                placeholder="#fafafa"
                className="ph-no-capture h-8 w-full min-w-0 rounded-md border border-border-default bg-surface px-2.5 font-mono text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                data-ph-no-capture
              />
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <label htmlFor="background-color" className="text-xs font-medium text-ink">
              Background color
            </label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                aria-label="Background color picker"
                value={backgroundPicker}
                onChange={(event) => {
                  setBackground(event.target.value);
                  setError(null);
                }}
                className="h-8 w-10 shrink-0 cursor-pointer rounded-md border border-border-default bg-surface p-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              />
              <input
                id="background-color"
                type="text"
                value={background}
                onChange={(event) => {
                  setBackground(event.target.value);
                  setError(null);
                }}
                spellCheck={false}
                autoComplete="off"
                placeholder="#09090b"
                className="ph-no-capture h-8 w-full min-w-0 rounded-md border border-border-default bg-surface px-2.5 font-mono text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                data-ph-no-capture
              />
            </div>
          </div>

          <div>
            <button
              type="button"
              onClick={() => {
                setText(background);
                setBackground(text);
                setError(null);
              }}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border-default bg-surface px-2.5 text-xs font-medium text-ink transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <ArrowLeftRight size={13} strokeWidth={1.75} />
              Swap text and background
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <span className="text-xs font-medium text-ink">Dark mode presets</span>
          <div className="flex flex-wrap gap-1.5">
            {DARK_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => applyPreset(preset.text, preset.background)}
                className="inline-flex h-7 items-center gap-1.5 rounded-md border border-border-default bg-surface px-2 text-[11px] font-medium text-ink transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <span
                  aria-hidden="true"
                  className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-sm border border-border-default"
                  style={{ backgroundColor: preset.background, color: preset.text }}
                >
                  A
                </span>
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="font-size" className="text-xs font-medium text-ink">
              Font size (px)
            </label>
            <input
              id="font-size"
              type="number"
              min={MIN_FONT_SIZE}
              max={MAX_FONT_SIZE}
              step={1}
              value={fontSizeInput}
              onChange={(event) => setFontSizeInput(event.target.value)}
              className="ph-no-capture h-8 w-24 rounded-md border border-border-default bg-canvas px-2.5 font-mono text-xs tabular-nums text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              data-ph-no-capture
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="font-weight" className="text-xs font-medium text-ink">
              Font weight
            </label>
            <select
              id="font-weight"
              value={fontWeight}
              onChange={(event) => setFontWeight(Number(event.target.value))}
              className="h-8 rounded-md border border-border-default bg-surface px-2.5 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              {WEIGHTS.map((weight) => (
                <option key={weight} value={weight}>
                  {weight}
                </option>
              ))}
            </select>
          </div>
          {analysis && (
            <span className="pb-1.5 text-[11px] text-ink-muted">
              {analysis.wcagLargeText ? "Large text" : "Normal text"} · APCA target{" "}
              {analysis.apcaMin} / {analysis.apcaPreferred}
            </span>
          )}
        </div>

        <div
          className="ph-no-capture flex min-h-[116px] min-w-0 flex-col justify-center gap-2 overflow-hidden rounded-md border border-border-default p-4"
          style={{
            backgroundColor: previewBackground,
            color: previewText,
            fontSize: `${Math.min(fontSizePx, 40)}px`,
            fontWeight,
          }}
          data-ph-no-capture
        >
          <span className="break-words">The quick brown fox jumps over the lazy dog.</span>
          <span className="font-sans text-[11px] font-normal opacity-80">
            Preview · {fontSizePx}px / {fontWeight}
            {fontSizePx > 40 ? " (scaled to 40px)" : ""}
          </span>
        </div>
      </div>

      <div className="flex min-w-0 flex-col gap-3">
        {analysis ? (
          <output
            className="ph-no-capture flex items-start gap-3 rounded-md border border-border-default bg-subtle px-3 py-3 text-xs text-ink"
            data-ph-no-capture
          >
            <span
              className={`mt-0.5 shrink-0 rounded bg-surface p-1.5 ${
                analysis.passesApcaMin ? "text-success" : "text-danger"
              }`}
            >
              {analysis.passesApcaMin ? (
                <CheckCircle2 size={16} strokeWidth={1.75} />
              ) : (
                <AlertTriangle size={16} strokeWidth={1.75} />
              )}
            </span>
            <span className="min-w-0">
              <span className="block font-mono text-2xl font-semibold leading-none tracking-tight tabular-nums text-ink">
                Lc {analysis.lc.toFixed(1)}
              </span>
              <span className="mt-1.5 block leading-relaxed text-ink-muted">
                {analysis.polarity === "light-on-dark"
                  ? "Light text on dark background"
                  : analysis.polarity === "dark-on-light"
                    ? "Dark text on light background"
                    : "No measurable contrast"}
                {" · "}
                {analysis.passesApcaMin
                  ? `Passes the Lc ${analysis.apcaMin} minimum for this text size`
                  : `Below the Lc ${analysis.apcaMin} minimum for this text size`}
                {analysis.passesApcaPreferred ? " and the preferred target." : "."}
              </span>
              <span className="mt-1 block font-mono text-[11px] tabular-nums text-ink-muted">
                WCAG 2.1 {analysis.wcagRatio.toFixed(2)}:1 · {analysis.textRole} text
                {" · "}
                {analysis.fontSizePx}px / {analysis.fontWeight}
              </span>
            </span>
          </output>
        ) : (
          <div className="flex items-start gap-2 rounded-md border border-border-default bg-subtle px-3 py-2.5 text-xs text-ink-muted">
            <Info size={14} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />
            <span>Enter a valid text and background color to see APCA and WCAG results.</span>
          </div>
        )}

        {analysis && (
          <div className="flex flex-col gap-2 rounded-md border border-border-default bg-surface p-3">
            <div className="flex flex-wrap gap-1.5">
              <VerdictBadge
                pass={analysis.passesApcaMin}
                label={`APCA Lc ${analysis.apcaMin} min`}
              />
              <VerdictBadge
                pass={analysis.passesApcaPreferred}
                label={`APCA Lc ${analysis.apcaPreferred} preferred`}
              />
              <VerdictBadge pass={analysis.wcagAANormal} label="WCAG AA normal 4.5:1" />
              <VerdictBadge pass={analysis.wcagAAANormal} label="WCAG AAA normal 7:1" />
              <VerdictBadge pass={analysis.wcagAALarge} label="WCAG AA large 3:1" />
              <VerdictBadge pass={analysis.wcagAAALarge} label="WCAG AAA large 4.5:1" />
            </div>
            <div className="grid grid-cols-2 gap-1.5 text-[11px] text-ink-muted sm:grid-cols-3">
              {[
                { key: "t90", label: "Lc 90 preferred" },
                { key: "t75", label: "Lc 75 body" },
                { key: "t60", label: "Lc 60 larger" },
                { key: "t45", label: "Lc 45 headline" },
                { key: "t30", label: "Lc 30 floor" },
                { key: "t15", label: "Lc 15 non-text" },
              ].map((tier) => {
                const pass =
                  analysis.passesApcaTiers[tier.key as keyof typeof analysis.passesApcaTiers];
                return (
                  <span key={tier.key} className="flex items-center gap-1.5">
                    <span
                      className={`inline-block h-1.5 w-1.5 rounded-full ${
                        pass ? "bg-success" : "bg-border-default"
                      }`}
                    />
                    <span className={pass ? "text-ink" : ""}>{tier.label}</span>
                  </span>
                );
              })}
            </div>
            {analysis.notes.length > 0 && (
              <ul className="space-y-1 border-t border-border-default pt-2 text-[11px] leading-relaxed text-ink-muted">
                {analysis.notes.map((note) => (
                  <li key={note} className="flex gap-1.5">
                    <Info size={12} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />
                    <span className="min-w-0">{note}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tool-output" className="font-medium text-ink">
            Copy-ready output
          </label>
          <div className="inline-flex rounded-md border border-border-default bg-subtle p-0.5 text-[11px]">
            {FORMATS.map((option) => (
              <button
                key={option.value}
                type="button"
                aria-pressed={format === option.value}
                onClick={() => setFormat(option.value)}
                className={`inline-flex items-center rounded px-2 py-1 font-medium transition-colors ${
                  format === option.value
                    ? "bg-surface text-ink shadow-sm"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        <textarea
          id="tool-output"
          readOnly
          value={outputText}
          spellCheck={false}
          placeholder="The contrast report, JSON, or CSS appears here..."
          className="ph-no-capture min-h-[300px] w-full min-w-0 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          data-ph-no-capture
        />

        <p className="text-[11px] leading-relaxed text-ink-muted">
          APCA uses the APCA-W3 0.0.98G-4g constants on sRGB channels. WCAG 2.1 shows the 2.x ratio
          for conformance. HTML and PDF checks: keep WCAG AA; visual design: tune to APCA.
        </p>
      </div>

      <div
        className="flex min-w-0 flex-col gap-3 rounded-md border border-border-default bg-subtle p-3 ph-no-capture lg:col-span-2"
        data-ph-no-capture
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label htmlFor="batch-input" className="text-xs font-medium text-ink">
            Palette batch audit
          </label>
          <span className="font-mono text-[11px] tabular-nums text-ink-muted">
            {batch.trim() ? batchSummary || "no valid lines yet" : "one pair per line"}
          </span>
        </div>
        <textarea
          id="batch-input"
          value={batch}
          onChange={(event) => setBatch(event.target.value)}
          spellCheck={false}
          placeholder={
            "Body | #fafafa | #09090b\nMuted text on #111113\n// comment lines start with // or ;"
          }
          className="ph-no-capture min-h-[120px] w-full min-w-0 resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          data-ph-no-capture
        />
        <p className="text-[11px] leading-relaxed text-ink-muted">
          Use <code className="font-mono">label | text | background</code>,{" "}
          <code className="font-mono">text on background</code>, or{" "}
          <code className="font-mono">text background</code>. Font size and weight above set the
          WCAG large-text rule and APCA target for every row. Up to 200 lines.
        </p>

        {batchResult.issues.length > 0 && (
          <div className="flex max-h-40 flex-col gap-1.5 overflow-y-auto">
            {batchResult.issues.map((issue) => (
              <div
                key={`${issue.line}-${issue.message}`}
                role="alert"
                className="flex items-start gap-1.5 rounded-md border border-danger/30 bg-danger/10 px-2.5 py-1.5 text-[11px] leading-relaxed text-danger"
              >
                <span className="shrink-0 font-mono tabular-nums">L{issue.line}</span>
                <span className="min-w-0">{issue.message}</span>
              </div>
            ))}
          </div>
        )}

        {batchResult.rows.length > 0 && (
          <div className="min-w-0 overflow-hidden rounded-md border border-border-default bg-surface">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[620px] text-left text-[11px]">
                <thead className="bg-subtle text-ink-muted">
                  <tr>
                    <th className="px-2.5 py-1.5 font-medium">pair</th>
                    <th className="px-2 py-1.5 font-medium">Lc</th>
                    <th className="px-2 py-1.5 font-medium">WCAG</th>
                    <th className="px-2 py-1.5 font-medium">AA</th>
                    <th className="px-2 py-1.5 font-medium">AAA</th>
                    <th className="px-2 py-1.5 font-medium">Lc 75</th>
                    <th className="px-2 py-1.5 font-medium">Lc 60</th>
                    <th className="px-2.5 py-1.5 font-medium">Lc 45</th>
                  </tr>
                </thead>
                <tbody>
                  {batchResult.rows.map((row) => (
                    <tr
                      key={`${row.line}-${row.text}-${row.background}`}
                      className="border-t border-border-default"
                    >
                      <td className="h-8 max-w-[220px] px-2.5 py-1">
                        <span className="flex min-w-0 items-center gap-1.5">
                          <span
                            aria-hidden="true"
                            className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-sm border border-border-default font-mono text-[8px]"
                            style={{ backgroundColor: row.background, color: row.text }}
                          >
                            Aa
                          </span>
                          <span className="truncate text-ink">
                            {row.label || `line ${row.line}`}
                          </span>
                          <span className="shrink-0 font-mono text-[10px] text-ink-muted">
                            {row.text} / {row.background}
                          </span>
                        </span>
                      </td>
                      <td className="px-2 py-1 font-mono tabular-nums text-ink">
                        {row.lc.toFixed(1)}
                      </td>
                      <td className="px-2 py-1 font-mono tabular-nums text-ink-muted">
                        {row.wcagRatio.toFixed(2)}:1
                      </td>
                      <td
                        className={`px-2 py-1 font-medium ${row.passesAA ? "text-success" : "text-danger"}`}
                      >
                        {passLabel(row.passesAA)}
                      </td>
                      <td
                        className={`px-2 py-1 font-medium ${row.passesAAA ? "text-success" : "text-danger"}`}
                      >
                        {passLabel(row.passesAAA)}
                      </td>
                      <td
                        className={`px-2 py-1 font-medium ${row.passesLc75 ? "text-success" : "text-danger"}`}
                      >
                        {passLabel(row.passesLc75)}
                      </td>
                      <td
                        className={`px-2 py-1 font-medium ${row.passesLc60 ? "text-success" : "text-danger"}`}
                      >
                        {passLabel(row.passesLc60)}
                      </td>
                      <td
                        className={`px-2.5 py-1 font-medium ${row.passesLc45 ? "text-success" : "text-danger"}`}
                      >
                        {passLabel(row.passesLc45)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </ToolWorkspace>
  );
}
