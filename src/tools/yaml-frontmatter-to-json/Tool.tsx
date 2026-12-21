import { Download, Upload } from "lucide-react";
import { type ChangeEvent, useCallback, useEffect, useRef, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { trackToolAction, trackToolExported } from "@/lib/analytics";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  convertFrontmatter,
  DEFAULT_OPTIONS,
  type FrontmatterOptions,
  type FrontmatterResult,
  type FrontmatterStats,
  SAMPLE_INPUT,
} from "./logic";
import { meta } from "./meta";

const SHARE_HASH_LIMIT = 12_000;

interface SharedState {
  input?: string;
  options?: Partial<FrontmatterOptions>;
}

export default function Tool() {
  const [input, setInput] = useState("");
  const [options, setOptions] = useState<FrontmatterOptions>(DEFAULT_OPTIONS);
  const [output, setOutput] = useState("");
  const [stats, setStats] = useState<FrontmatterStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [autoConvert, setAutoConvert] = useState(true);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const applyResult = useCallback((result: FrontmatterResult) => {
    if (result.ok) {
      setOutput(result.data);
      setStats(result.stats);
      setError(null);
    } else {
      setOutput("");
      setStats(null);
      setError(result.error);
    }
  }, []);

  const execute = useCallback(
    (raw: string, nextOptions: FrontmatterOptions) => {
      if (!raw.trim()) {
        setOutput("");
        setStats(null);
        setError(null);
        return;
      }
      applyResult(convertFrontmatter(raw, nextOptions));
    },
    [applyResult],
  );

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      setInput(chained);
      execute(chained, DEFAULT_OPTIONS);
      return;
    }
    decodeStateFromHash<SharedState>().then((restored) => {
      if (!restored) return;
      const nextOptions = { ...DEFAULT_OPTIONS, ...restored.options };
      setOptions(nextOptions);
      if (restored.input) {
        setInput(restored.input);
        execute(restored.input, nextOptions);
      }
    });
  }, [execute]);

  const updateOption = <Key extends keyof FrontmatterOptions>(
    key: Key,
    value: FrontmatterOptions[Key],
  ) => {
    const next = { ...options, [key]: value };
    setOptions(next);
    if (input.trim()) execute(input, next);
  };

  const handleFileUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setInput(text);
    execute(text, options);
    trackToolAction(meta.slug, "upload");
    event.target.value = "";
  };

  const handleDownload = () => {
    if (!output) return;
    const blob = new Blob([output], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "frontmatter.json";
    link.click();
    URL.revokeObjectURL(url);
    trackToolExported(meta.slug, "download", "json");
  };

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Convert to JSON"
      outputText={output}
      error={error}
      chainTargets={meta.chainTargets}
      onRun={() => execute(input, options)}
      onLoadExample={() => {
        setInput(SAMPLE_INPUT);
        execute(SAMPLE_INPUT, options);
      }}
      onClear={() => {
        setInput("");
        setOutput("");
        setStats(null);
        setError(null);
      }}
      onShareState={
        input.length <= SHARE_HASH_LIMIT
          ? async () => encodeStateToHash({ input, options })
          : undefined
      }
      extraToolbar={
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border-default bg-surface px-2.5 text-xs text-ink">
            <span className="text-ink-muted">Indent</span>
            <select
              aria-label="JSON indentation"
              value={options.indent}
              onChange={(event) => updateOption("indent", Number(event.target.value) as 2 | 4)}
              className="bg-transparent text-xs text-ink focus-visible:outline-none"
            >
              <option value={2}>2 spaces</option>
              <option value={4}>4 spaces</option>
            </select>
          </label>

          <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-border-default bg-surface px-2.5 text-xs text-ink">
            <input
              type="checkbox"
              checked={options.sortKeys}
              onChange={(event) => updateOption("sortKeys", event.target.checked)}
              className="accent-accent"
            />
            Sort keys
          </label>

          <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-border-default bg-surface px-2.5 text-xs text-ink">
            <input
              type="checkbox"
              checked={options.includeBody}
              onChange={(event) => updateOption("includeBody", event.target.checked)}
              className="accent-accent"
            />
            Include Markdown body
          </label>

          <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-border-default bg-surface px-2.5 text-xs text-ink">
            <input
              type="checkbox"
              checked={autoConvert}
              onChange={(event) => setAutoConvert(event.target.checked)}
              className="accent-accent"
            />
            Auto-convert
          </label>
        </div>
      }
    >
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="frontmatter-input" className="font-medium text-ink">
            Markdown files with YAML frontmatter
          </label>
          <div className="flex items-center gap-2 font-mono tabular-nums">
            <input
              ref={fileInputRef}
              type="file"
              accept=".md,.mdx,.markdown,.yaml,.yml,.txt,text/markdown,text/plain"
              onChange={handleFileUpload}
              className="hidden ph-no-capture"
              data-ph-no-capture
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1 rounded border border-border-default bg-surface px-2 py-0.5 font-sans text-[11px] font-medium text-ink transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Upload size={12} strokeWidth={1.75} />
              Open .md
            </button>
          </div>
        </div>

        <textarea
          id="frontmatter-input"
          value={input}
          onChange={(event) => {
            const next = event.target.value;
            setInput(next);
            if (autoConvert) execute(next, options);
          }}
          spellCheck={false}
          placeholder={
            '---\ntitle: "My post"\npubDate: 2026-12-12\ntags: [astro, yaml]\n---\n\nMarkdown body here.\n'
          }
          className="ph-no-capture min-h-[320px] w-full resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[13px] leading-6 text-ink outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[420px]"
          data-ph-no-capture
        />

        <p className="text-[11px] leading-relaxed text-ink-muted">
          Paste several files back to back to get one JSON array. Tabs are invalid YAML indentation
          — use spaces.
        </p>
      </div>

      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tool-output" className="font-medium text-ink">
            JSON metadata
          </label>
          <div className="flex items-center gap-2 font-mono tabular-nums">
            {stats && (
              <span className="hidden sm:inline">
                {stats.documentCount} doc{stats.documentCount === 1 ? "" : "s"} · {stats.fieldCount}{" "}
                fields · {stats.outputBytes} B
              </span>
            )}
            <button
              type="button"
              disabled={!output}
              onClick={handleDownload}
              className="inline-flex items-center gap-1 rounded border border-border-default bg-surface px-2 py-0.5 font-sans text-[11px] font-medium text-ink transition-colors hover:border-accent disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Download size={12} strokeWidth={1.75} />
              Save .json
            </button>
          </div>
        </div>

        <textarea
          id="tool-output"
          readOnly
          value={output}
          spellCheck={false}
          placeholder="The converted JSON appears here."
          className="ph-no-capture min-h-[320px] w-full flex-1 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[13px] leading-6 text-ink outline-none placeholder:text-ink-muted sm:min-h-[420px]"
          data-ph-no-capture
        />
      </div>
    </ToolWorkspace>
  );
}
