import { AlertTriangle, Palette } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import { convertPalette, type OutputFormat, SAMPLE_INPUT } from "./logic";
import { meta } from "./meta";

const SHARE_HASH_LIMIT = 8_000;

const FORMATS: { value: OutputFormat; label: string }[] = [
  { value: "css", label: "CSS variables" },
  { value: "oklch", label: "OKLCH list" },
  { value: "json", label: "JSON" },
];

interface ToolOptions {
  format: OutputFormat;
  hexFallback: boolean;
  shades: boolean;
}

const DEFAULT_OPTIONS: ToolOptions = {
  format: "css",
  hexFallback: false,
  shades: false,
};

interface SharedState {
  input?: string;
  options?: Partial<ToolOptions>;
}

function mergeOptions(raw: Partial<ToolOptions> | undefined): ToolOptions {
  if (!raw || typeof raw !== "object") return DEFAULT_OPTIONS;
  return {
    format:
      raw.format === "css" || raw.format === "oklch" || raw.format === "json"
        ? raw.format
        : DEFAULT_OPTIONS.format,
    hexFallback:
      typeof raw.hexFallback === "boolean" ? raw.hexFallback : DEFAULT_OPTIONS.hexFallback,
    shades: typeof raw.shades === "boolean" ? raw.shades : DEFAULT_OPTIONS.shades,
  };
}

export default function Tool() {
  const [input, setInput] = useState("");
  const [options, setOptions] = useState<ToolOptions>(DEFAULT_OPTIONS);

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      setInput(chained);
      return;
    }
    decodeStateFromHash<SharedState>().then((restored) => {
      if (!restored) return;
      if (typeof restored.input === "string") setInput(restored.input);
      setOptions(mergeOptions(restored.options));
    });
  }, []);

  const result = useMemo(() => convertPalette(input, options), [input, options]);

  const displayError = input.trim() && !result.ok ? result.error : null;
  const outputText = result.ok ? result.output : "";
  const items = result.ok ? result.items : [];
  const issues = result.ok ? result.issues : [];
  const stats = result.ok ? result.stats : null;

  const updateOption = <Key extends keyof ToolOptions>(key: Key, value: ToolOptions[Key]) => {
    setOptions((current) => ({ ...current, [key]: value }));
  };

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Convert to OKLCH"
      outputText={outputText}
      error={displayError}
      chainTargets={meta.chainTargets}
      onRun={() => setInput((current) => current)}
      onLoadExample={() => {
        setInput(SAMPLE_INPUT);
        setOptions(DEFAULT_OPTIONS);
      }}
      onClear={() => {
        setInput("");
        setOptions(DEFAULT_OPTIONS);
      }}
      onShareState={
        input.length <= SHARE_HASH_LIMIT
          ? async () => encodeStateToHash({ input, options })
          : undefined
      }
      extraToolbar={
        <div className="inline-flex rounded-md border border-border-default bg-surface p-0.5 text-[11px]">
          {FORMATS.map((option) => (
            <button
              key={option.value}
              type="button"
              aria-pressed={options.format === option.value}
              onClick={() => updateOption("format", option.value)}
              className={`inline-flex h-7 items-center rounded px-2 font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                options.format === option.value
                  ? "bg-subtle text-ink"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
      }
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 rounded-md border border-border-default bg-subtle px-3 py-2.5 lg:col-span-2">
        <label className="inline-flex cursor-pointer select-none items-center gap-2 text-xs text-ink">
          <input
            type="checkbox"
            checked={options.shades}
            onChange={(event) => updateOption("shades", event.target.checked)}
            className="h-3.5 w-3.5 accent-accent"
          />
          50–950 shade ramp
        </label>
        <label
          className={`inline-flex select-none items-center gap-2 text-xs ${
            options.format === "css" ? "cursor-pointer text-ink" : "text-ink-muted"
          }`}
        >
          <input
            type="checkbox"
            checked={options.format === "css" && options.hexFallback}
            disabled={options.format !== "css"}
            onChange={(event) => updateOption("hexFallback", event.target.checked)}
            className="h-3.5 w-3.5 accent-accent disabled:cursor-not-allowed"
          />
          HEX fallback via @supports
        </label>
        <span className="ml-auto font-mono text-[11px] tabular-nums text-ink-muted">
          {stats
            ? `${stats.colors} color${stats.colors === 1 ? "" : "s"} · ${stats.issues} issue${stats.issues === 1 ? "" : "s"}`
            : "waiting for colors"}
        </span>
      </div>

      <div className="flex min-w-0 flex-col gap-2">
        <label htmlFor="tool-input" className="text-xs font-medium text-ink">
          Colors — one per line, optional name | color
        </label>
        <textarea
          id="tool-input"
          value={input}
          onChange={(event) => setInput(event.target.value)}
          spellCheck={false}
          autoComplete="off"
          data-ph-no-capture
          placeholder={"brand | #0f766e\naccent | rgb(20 184 166)\n#fafafa"}
          className="ph-no-capture min-h-[20rem] w-full min-w-0 resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-xs leading-relaxed text-ink placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        />
        <p className="text-[11px] leading-relaxed text-ink-muted">
          Accepts <code className="font-mono">#rgb</code>,{" "}
          <code className="font-mono">#rrggbb</code>, 4/8-digit alpha hex,{" "}
          <code className="font-mono">rgb()</code>, <code className="font-mono">rgba()</code>,{" "}
          <code className="font-mono">hsl()</code>, and <code className="font-mono">hsla()</code>.
          Lines starting with <code className="font-mono">{"//"}</code> or{" "}
          <code className="font-mono">;</code> are comments.
        </p>
      </div>

      <div className="flex min-w-0 flex-col gap-2">
        <label htmlFor="tool-output" className="text-xs font-medium text-ink">
          {options.format === "css"
            ? "OKLCH CSS variables"
            : options.format === "oklch"
              ? "OKLCH values"
              : "JSON output"}
        </label>
        <textarea
          id="tool-output"
          readOnly
          value={outputText}
          spellCheck={false}
          data-ph-no-capture
          placeholder="Converted OKLCH output appears here..."
          className="ph-no-capture min-h-[20rem] w-full min-w-0 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-xs leading-relaxed text-ink placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        />
        <p className="text-[11px] leading-relaxed text-ink-muted">
          OKLCH values use CSS Color 4 units: lightness as a percentage, chroma with four decimals,
          and hue in degrees. Alpha is appended as <code className="font-mono">/ alpha</code>.
        </p>
      </div>

      {items.length > 0 && (
        <div
          data-ph-no-capture
          className="ph-no-capture flex min-w-0 flex-col gap-3 rounded-md border border-border-default bg-surface p-4 lg:col-span-2"
        >
          <div className="flex items-center gap-1.5 text-xs font-medium text-ink">
            <Palette size={14} strokeWidth={1.75} className="text-accent" />
            Palette preview
          </div>

          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {items.map((item) => (
              <li
                key={`${item.line}-${item.name}`}
                className="flex min-w-0 items-center gap-3 rounded-md border border-border-default bg-canvas px-2.5 py-2"
              >
                <span
                  aria-hidden="true"
                  className="h-9 w-9 shrink-0 rounded-md border border-border-default"
                  style={{ backgroundColor: item.hex }}
                />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-ink">
                    <span className="truncate">--{item.name}</span>
                    <span className="shrink-0 font-mono text-[10px] font-normal text-ink-muted">
                      {item.hex}
                    </span>
                  </span>
                  <span className="truncate font-mono text-[11px] tabular-nums text-ink-muted">
                    {item.css}
                  </span>
                </span>
              </li>
            ))}
          </ul>

          {issues.length > 0 && (
            <div className="flex flex-col gap-1.5 border-t border-border-default pt-3">
              <div className="flex items-center gap-1.5 text-xs font-medium text-danger">
                <AlertTriangle size={14} strokeWidth={1.75} />
                {issues.length} skipped line{issues.length === 1 ? "" : "s"}
              </div>
              <ul className="flex max-h-40 flex-col gap-1.5 overflow-y-auto pr-1">
                {issues.map((issue) => (
                  <li
                    key={`${issue.line}-${issue.message}`}
                    className="flex items-start gap-1.5 rounded-md border border-danger/30 bg-danger/10 px-2.5 py-1.5 text-[11px] leading-relaxed text-danger"
                  >
                    <span className="shrink-0 font-mono tabular-nums">L{issue.line}</span>
                    <span className="min-w-0 break-words">{issue.message}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </ToolWorkspace>
  );
}
