import { AlertTriangle, Info } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  type ConversionStats,
  type ConversionWarning,
  type ConvertMode,
  type ConvertOptions,
  type CssUnit,
  convertTailwindToCss,
  DEFAULT_OPTIONS,
  type ElementMapping,
  SAMPLE_CLASS_LIST,
  SAMPLE_HTML,
} from "./logic";
import { meta } from "./meta";

export default function Tool() {
  const [input, setInput] = useState("");
  const [output, setOutput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<ConversionWarning[]>([]);
  const [stats, setStats] = useState<ConversionStats | null>(null);
  const [mappings, setMappings] = useState<ElementMapping[]>([]);
  const [options, setOptions] = useState<ConvertOptions>(DEFAULT_OPTIONS);

  const execute = useCallback((raw: string, opts: ConvertOptions) => {
    const res = convertTailwindToCss(raw, opts);
    if (res.ok) {
      setOutput(res.data);
      setStats(res.stats);
      setWarnings(res.warnings);
      setMappings(res.mappings);
      setError(null);
    } else {
      setOutput("");
      setStats(null);
      setWarnings([]);
      setMappings([]);
      setError(res.error);
    }
  }, []);

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      setInput(chained);
      execute(chained, DEFAULT_OPTIONS);
      return;
    }
    decodeStateFromHash<{ input?: string; options?: ConvertOptions }>().then((restored) => {
      if (restored?.input) {
        const nextOptions = { ...DEFAULT_OPTIONS, ...(restored.options ?? {}) };
        setInput(restored.input);
        setOptions(nextOptions);
        execute(restored.input, nextOptions);
      }
    });
  }, [execute]);

  const handleInputChange = (next: string) => {
    setInput(next);
    if (!next.trim()) {
      setOutput("");
      setStats(null);
      setWarnings([]);
      setMappings([]);
      setError(null);
      return;
    }
    execute(next, options);
  };

  const updateOptions = (patch: Partial<ConvertOptions>) => {
    const next = { ...options, ...patch };
    setOptions(next);
    if (input.trim()) execute(input, next);
  };

  const sample = options.mode === "html" ? SAMPLE_HTML : SAMPLE_CLASS_LIST;
  const placeholder =
    options.mode === "html"
      ? `<section class="mx-auto max-w-4xl px-4 py-12" data-component="hero">\n  <h1 class="text-3xl font-bold text-slate-900 sm:text-4xl">Title</h1>\n</section>`
      : "flex items-center gap-4 rounded-lg bg-slate-900 px-6 py-4 text-white hover:bg-slate-800 md:px-8";

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Convert to CSS"
      outputText={output}
      error={error}
      chainTargets={meta.chainTargets}
      onRun={() => execute(input, options)}
      onLoadExample={() => {
        setInput(sample);
        execute(sample, options);
      }}
      onClear={() => {
        setInput("");
        setOutput("");
        setWarnings([]);
        setStats(null);
        setMappings([]);
        setError(null);
      }}
      onShareState={async () => encodeStateToHash({ input, options })}
      extraToolbar={
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Input mode"
            value={options.mode}
            onChange={(e) => updateOptions({ mode: e.target.value as ConvertMode })}
            className="h-8 rounded-md border border-border-default bg-surface px-2.5 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <option value="class-list">Class list</option>
            <option value="html">HTML / JSX</option>
          </select>

          <select
            aria-label="Length unit"
            value={options.unit}
            onChange={(e) => updateOptions({ unit: e.target.value as CssUnit })}
            className="h-8 rounded-md border border-border-default bg-surface px-2.5 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <option value="rem">rem</option>
            <option value="px">px</option>
          </select>

          {options.mode === "class-list" && (
            <input
              type="text"
              aria-label="CSS selector"
              value={options.selector}
              onChange={(e) => updateOptions({ selector: e.target.value })}
              spellCheck={false}
              placeholder=".card"
              className="ph-no-capture h-8 w-28 rounded-md border border-border-default bg-canvas px-2.5 font-mono text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              data-ph-no-capture
            />
          )}
        </div>
      }
    >
      <div className="flex flex-col gap-2">
        <div className="flex min-h-6 items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tailwind-input" className="font-medium text-ink">
            {options.mode === "html" ? "HTML or JSX markup" : "Tailwind class list"}
          </label>
          <span className="font-mono text-[11px] tabular-nums">
            {input ? `${input.split("\n").length} lines` : ""}
          </span>
        </div>
        <textarea
          id="tailwind-input"
          value={input}
          onChange={(e) => handleInputChange(e.target.value)}
          spellCheck={false}
          placeholder={placeholder}
          className="ph-no-capture min-h-[320px] w-full resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[13px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[400px]"
          data-ph-no-capture
        />
        <p className="text-[11px] leading-relaxed text-ink-muted">
          Supports spacing, flex, grid, typography, the default color palette, border and radius
          utilities, arbitrary values like <code className="font-mono">w-[320px]</code>, important
          markers, and hover, focus, dark, group-hover, sm–2xl variants.
        </p>
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex min-h-6 items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tool-output" className="font-medium text-ink">
            Vanilla CSS output
          </label>
          <span className="font-mono text-[11px] tabular-nums">
            {stats
              ? `${stats.rules} rules · ${stats.declarations} declarations · ${stats.mediaQueries} media`
              : ""}
          </span>
        </div>
        <textarea
          id="tool-output"
          readOnly
          value={output}
          spellCheck={false}
          placeholder="Plain CSS appears here..."
          className="ph-no-capture min-h-[320px] w-full resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[13px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[400px]"
          data-ph-no-capture
        />
        <p className="text-[11px] leading-relaxed text-ink-muted">
          {options.mode === "html"
            ? "Selectors come from data-component, the group class, or the tag name; duplicates get a numeric suffix."
            : `Rules are written for ${options.selector.trim() || ".card"}. Theme spacing uses 0.25rem per unit.`}
        </p>
      </div>

      {warnings.length > 0 && (
        <div className="rounded-md border border-border-default bg-subtle p-3 text-xs text-ink-muted lg:col-span-2">
          <p className="flex items-center gap-1.5 font-medium text-ink">
            <AlertTriangle size={14} strokeWidth={1.75} className="text-accent" />
            Unsupported classes ({stats?.unsupported ?? warnings.length})
          </p>
          <ul className="mt-2 space-y-1.5">
            {warnings.map((warning) => (
              <li
                key={`${warning.line}:${warning.column}:${warning.className}`}
                className="flex flex-wrap gap-x-2 leading-relaxed"
              >
                <span className="font-mono text-[11px] tabular-nums text-ink-muted">
                  Line {warning.line}, Col {warning.column}
                </span>
                <code className="font-mono text-[11px] text-ink">{warning.className}</code>
                <span>{warning.reason}</span>
              </li>
            ))}
          </ul>
          {stats && stats.unsupported > warnings.length && (
            <p className="mt-2 text-[11px]">
              {stats.unsupported - warnings.length} more unsupported classes were omitted from this
              list.
            </p>
          )}
        </div>
      )}

      {options.mode === "html" && mappings.length > 0 && (
        <div className="rounded-md border border-border-default bg-subtle p-3 text-xs text-ink-muted lg:col-span-2">
          <p className="flex items-center gap-1.5 font-medium text-ink">
            <Info size={14} strokeWidth={1.75} className="text-accent" />
            Element to selector map ({mappings.length})
          </p>
          <ul className="mt-2 space-y-1.5">
            {mappings.map((mapping) => (
              <li
                key={mapping.selector}
                className="flex flex-wrap items-baseline gap-x-2 leading-relaxed"
              >
                <code className="font-mono text-[11px] text-ink">{mapping.selector}</code>
                <span className="font-mono text-[11px]">&lt;{mapping.tag}&gt;</span>
                <span className="font-mono text-[11px] break-all">{mapping.classes.join(" ")}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </ToolWorkspace>
  );
}
