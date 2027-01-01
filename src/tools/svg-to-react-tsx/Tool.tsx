import { CheckCircle2, Info } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  type A11yMode,
  convertSvgToTsx,
  type OutputLanguage,
  SAMPLE_COMPONENT_NAME,
  SAMPLE_INPUT,
} from "./logic";
import { meta } from "./meta";

const SHARE_HASH_LIMIT = 8_000;

interface ToolOptions {
  language: OutputLanguage;
  currentColor: boolean;
  a11y: A11yMode;
  forwardRef: boolean;
  stripSize: boolean;
  prefixIds: boolean;
}

interface ShareState {
  input?: string;
  name?: string;
  options?: Partial<ToolOptions>;
}

const DEFAULT_OPTIONS: ToolOptions = {
  language: "tsx",
  currentColor: true,
  a11y: "decorative",
  forwardRef: false,
  stripSize: true,
  prefixIds: true,
};

const LANGUAGES: { value: OutputLanguage; label: string }[] = [
  { value: "tsx", label: "TSX" },
  { value: "jsx", label: "JSX" },
];

function mergeSharedOptions(raw: Partial<ToolOptions> | undefined): ToolOptions {
  if (!raw || typeof raw !== "object") return DEFAULT_OPTIONS;
  return {
    language: raw.language === "jsx" ? "jsx" : "tsx",
    currentColor:
      typeof raw.currentColor === "boolean" ? raw.currentColor : DEFAULT_OPTIONS.currentColor,
    a11y: raw.a11y === "label" || raw.a11y === "none" ? raw.a11y : "decorative",
    forwardRef: typeof raw.forwardRef === "boolean" ? raw.forwardRef : DEFAULT_OPTIONS.forwardRef,
    stripSize: typeof raw.stripSize === "boolean" ? raw.stripSize : DEFAULT_OPTIONS.stripSize,
    prefixIds: typeof raw.prefixIds === "boolean" ? raw.prefixIds : DEFAULT_OPTIONS.prefixIds,
  };
}

function formatNumber(value: number): string {
  return value.toLocaleString("en-US");
}

export default function Tool() {
  const [input, setInput] = useState(SAMPLE_INPUT);
  const [name, setName] = useState(SAMPLE_COMPONENT_NAME);
  const [options, setOptions] = useState<ToolOptions>(DEFAULT_OPTIONS);

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      setInput(chained);
      return;
    }
    decodeStateFromHash<ShareState>().then((restored) => {
      if (!restored) return;
      if (typeof restored.input === "string") setInput(restored.input);
      if (typeof restored.name === "string") setName(restored.name);
      if (restored.options) setOptions(mergeSharedOptions(restored.options));
    });
  }, []);

  const result = useMemo(
    () => convertSvgToTsx(input, { componentName: name, ...options }),
    [input, name, options],
  );

  const outputText = result.ok ? result.code : "";
  const errorMessage = result.ok
    ? null
    : result.line !== undefined && result.column !== undefined
      ? `${result.error} (line ${result.line}, column ${result.column})`
      : result.error;

  const previewSrc = useMemo(() => {
    if (!result.ok || !input.trim()) return null;
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(input.trim())}`;
  }, [input, result.ok]);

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
      primaryLabel={options.language === "tsx" ? "Convert to TSX" : "Convert to JSX"}
      outputText={outputText}
      error={errorMessage}
      onRun={() => setOptions((current) => ({ ...current }))}
      onLoadExample={() => {
        setInput(SAMPLE_INPUT);
        setName(SAMPLE_COMPONENT_NAME);
        setOptions(DEFAULT_OPTIONS);
      }}
      onClear={() => {
        setInput("");
        setName("Icon");
        setOptions(DEFAULT_OPTIONS);
      }}
      onShareState={
        input.length <= SHARE_HASH_LIMIT
          ? async () => encodeStateToHash<ShareState>({ input, name, options })
          : undefined
      }
    >
      <div className="flex min-w-0 flex-col gap-3 rounded-md border border-border-default bg-subtle p-3 lg:col-span-2">
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
          <div className="flex min-w-0 flex-1 basis-52 flex-col gap-1.5">
            <label htmlFor="component-name" className="text-xs font-medium text-ink">
              Component name
            </label>
            <input
              id="component-name"
              type="text"
              value={name}
              onChange={(event) => setName(event.target.value)}
              spellCheck={false}
              autoComplete="off"
              placeholder="Icon"
              className="ph-no-capture h-8 w-full min-w-0 rounded-md border border-border-default bg-canvas px-2.5 font-mono text-xs text-ink placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              data-ph-no-capture
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-ink">Language</span>
            <div className="inline-flex rounded-md border border-border-default bg-surface p-0.5 text-[11px]">
              {LANGUAGES.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={options.language === option.value}
                  onClick={() => updateOption("language", option.value)}
                  className={`inline-flex h-7 items-center rounded px-2.5 font-medium transition-colors ${
                    options.language === option.value
                      ? "bg-subtle text-ink"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="a11y-mode" className="text-xs font-medium text-ink">
              Accessibility
            </label>
            <select
              id="a11y-mode"
              value={options.a11y}
              onChange={(event) => updateOption("a11y", event.target.value as A11yMode)}
              className="h-8 rounded-md border border-border-default bg-surface px-2.5 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <option value="decorative">Decorative (aria-hidden)</option>
              <option value="label">Labeled (role=img + title)</option>
              <option value="none">Keep source attributes</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap gap-x-5 gap-y-2">
          <label className="inline-flex cursor-pointer select-none items-center gap-2 text-xs text-ink">
            <input
              type="checkbox"
              checked={options.currentColor}
              onChange={(event) => updateOption("currentColor", event.target.checked)}
              className="h-3.5 w-3.5 accent-accent"
            />
            Use currentColor for fills and strokes
          </label>
          <label className="inline-flex cursor-pointer select-none items-center gap-2 text-xs text-ink">
            <input
              type="checkbox"
              checked={options.stripSize}
              onChange={(event) => updateOption("stripSize", event.target.checked)}
              className="h-3.5 w-3.5 accent-accent"
            />
            Remove width and height
          </label>
          <label className="inline-flex cursor-pointer select-none items-center gap-2 text-xs text-ink">
            <input
              type="checkbox"
              checked={options.prefixIds}
              onChange={(event) => updateOption("prefixIds", event.target.checked)}
              className="h-3.5 w-3.5 accent-accent"
            />
            Prefix ids with the component name
          </label>
          <label className="inline-flex cursor-pointer select-none items-center gap-2 text-xs text-ink">
            <input
              type="checkbox"
              checked={options.forwardRef}
              onChange={(event) => updateOption("forwardRef", event.target.checked)}
              className="h-3.5 w-3.5 accent-accent"
            />
            forwardRef
          </label>
        </div>
      </div>

      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="svg-input" className="font-medium text-ink">
            Raw SVG input
          </label>
          <span className="font-mono tabular-nums">{formatNumber(input.length)} chars</span>
        </div>
        <textarea
          id="svg-input"
          value={input}
          onChange={(event) => setInput(event.target.value)}
          spellCheck={false}
          placeholder='Paste one or more <svg> documents, for example <svg viewBox="0 0 24 24"><path d="..."/></svg>'
          className="ph-no-capture min-h-[22rem] w-full min-w-0 resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-xs leading-relaxed text-ink placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          data-ph-no-capture
        />
        {previewSrc && (
          <div className="flex items-center gap-3 rounded-md border border-border-default bg-subtle px-3 py-2.5">
            <span className="inline-flex h-14 w-14 shrink-0 items-center justify-center rounded-md border border-border-default bg-canvas">
              <img src={previewSrc} alt="Source SVG preview" className="h-10 w-10 object-contain" />
            </span>
            <span className="min-w-0 text-[11px] leading-relaxed text-ink-muted">
              Preview of the pasted source SVG with its original colors. The component output
              follows the options above.
            </span>
          </div>
        )}
      </div>

      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tool-output" className="font-medium text-ink">
            React component
          </label>
          <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
            <CheckCircle2 size={13} strokeWidth={1.75} />
            {result.ok
              ? `${formatNumber(result.stats.components)} component${result.stats.components === 1 ? "" : "s"} · ${formatNumber(result.stats.elements)} elements · ${formatNumber(result.stats.attributesConverted)} renamed attrs`
              : "0 components"}
          </span>
        </div>
        <textarea
          id="tool-output"
          readOnly
          value={outputText}
          spellCheck={false}
          placeholder="The generated TSX or JSX component appears here..."
          className="ph-no-capture min-h-[22rem] w-full min-w-0 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-xs leading-relaxed text-ink placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          data-ph-no-capture
        />
      </div>

      <div
        className="ph-no-capture flex min-w-0 flex-col gap-2 rounded-md border border-border-default bg-subtle p-3 lg:col-span-2"
        data-ph-no-capture
      >
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink">
          <Info size={14} strokeWidth={1.75} className="text-accent" />
          Conversion notes
        </span>
        {result.ok && result.notices.length > 0 ? (
          <ul className="flex flex-col gap-1.5 text-[11px] leading-relaxed text-ink-muted">
            {result.notices.map((notice) => (
              <li key={notice} className="flex gap-1.5">
                <span
                  aria-hidden="true"
                  className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-accent"
                />
                <span className="min-w-0 break-words">{notice}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[11px] leading-relaxed text-ink-muted">
            {result.ok
              ? "No changes beyond the JSX attribute renames. Check that each component name is unique in your project."
              : "Paste a valid SVG to see rename, id prefixing, and accessibility notes here."}
          </p>
        )}
      </div>
    </ToolWorkspace>
  );
}
