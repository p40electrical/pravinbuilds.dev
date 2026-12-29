import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Gauge,
  Info,
  Layers,
  Scissors,
} from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  type ChunkingSuccess,
  type ChunkStrategy,
  chunkDocument,
  countTokens,
  DEFAULT_CHUNK_SIZE,
  DEFAULT_OVERLAP_TOKENS,
  formatChunkOutput,
  MAX_CHUNK_SIZE,
  MAX_OVERLAP_TOKENS,
  MAX_TEXT_CHARS,
  MIN_CHUNK_SIZE,
  OUTPUT_FORMATS,
  type OutputFormat,
  SAMPLE_DOCUMENT,
  STRATEGIES,
  TOKENIZER_ID,
} from "./logic";
import { meta } from "./meta";

interface SharedState {
  input?: string;
  chunkSize?: number;
  overlapTokens?: number;
  strategy?: string;
  prefixHeadings?: boolean;
  outputFormat?: string;
}

const STRATEGY_INFO: Record<ChunkStrategy, { label: string; hint: string }> = {
  fixed: {
    label: "Fixed",
    hint: "Sliding token window with exact overlap. Predictable, but cuts sentences, tables, and code blocks wherever the budget runs out.",
  },
  sentence: {
    label: "Sentence",
    hint: "Packs whole sentences and paragraphs up to the budget and carries whole sentences as overlap. Oversized sentences fall back to fixed splits.",
  },
  markdown: {
    label: "Markdown",
    hint: "Starts a fresh group at each heading, ignores headings inside fenced code blocks, and optionally prepends the heading path to indexText. No overlap across sections.",
  },
};

const PRESETS: Array<{ chunkSize: number; overlapTokens: number }> = [
  { chunkSize: 128, overlapTokens: 20 },
  { chunkSize: 256, overlapTokens: 40 },
  { chunkSize: 512, overlapTokens: 80 },
];

const CHUNK_MAP_LIMIT = 300;
const CHUNK_LIST_LIMIT = 120;

function formatNumber(value: number): string {
  return value.toLocaleString("en-US");
}

function firstLine(text: string): string {
  const compact = text.replace(/\s+/g, " ").trim();
  return compact.length > 110 ? `${compact.slice(0, 107)}...` : compact;
}

function clampInt(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(value)));
}

function StatCard({
  icon,
  label,
  value,
  sub,
  tone = "default",
}: {
  icon: ReactNode;
  label: string;
  value: string;
  sub: string;
  tone?: "default" | "success" | "danger";
}) {
  const valueClass =
    tone === "success" ? "text-success" : tone === "danger" ? "text-danger" : "text-ink";
  return (
    <div className="min-w-0 rounded-md border border-border-default bg-surface p-2.5">
      <p className="flex items-center gap-1 text-[11px] text-ink-muted">
        {icon}
        {label}
      </p>
      <p className={`mt-0.5 font-mono text-sm tabular-nums ${valueClass}`}>{value}</p>
      <p className="mt-0.5 truncate text-[10px] text-ink-muted" title={sub}>
        {sub}
      </p>
    </div>
  );
}

export default function Tool() {
  const [input, setInput] = useState("");
  const [chunkSizeRaw, setChunkSizeRaw] = useState(String(DEFAULT_CHUNK_SIZE));
  const [overlapRaw, setOverlapRaw] = useState(String(DEFAULT_OVERLAP_TOKENS));
  const [strategy, setStrategy] = useState<ChunkStrategy>("fixed");
  const [prefixHeadings, setPrefixHeadings] = useState(true);
  const [outputFormat, setOutputFormat] = useState<OutputFormat>("json");
  const [selected, setSelected] = useState(0);
  const [manualError, setManualError] = useState<string | null>(null);

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      setInput(chained);
      return;
    }
    decodeStateFromHash<SharedState>().then((restored) => {
      if (!restored || typeof restored !== "object") return;
      if (typeof restored.input === "string") setInput(restored.input);
      if (typeof restored.chunkSize === "number" && Number.isFinite(restored.chunkSize)) {
        setChunkSizeRaw(String(clampInt(restored.chunkSize, MIN_CHUNK_SIZE, MAX_CHUNK_SIZE)));
      }
      if (typeof restored.overlapTokens === "number" && Number.isFinite(restored.overlapTokens)) {
        setOverlapRaw(String(clampInt(restored.overlapTokens, 0, MAX_OVERLAP_TOKENS)));
      }
      if (
        typeof restored.strategy === "string" &&
        STRATEGIES.includes(restored.strategy as ChunkStrategy)
      ) {
        setStrategy(restored.strategy as ChunkStrategy);
      }
      if (typeof restored.prefixHeadings === "boolean") setPrefixHeadings(restored.prefixHeadings);
      if (
        typeof restored.outputFormat === "string" &&
        OUTPUT_FORMATS.includes(restored.outputFormat as OutputFormat)
      ) {
        setOutputFormat(restored.outputFormat as OutputFormat);
      }
    });
  }, []);

  const chunkSize = Number(chunkSizeRaw);
  const overlapTokens = Number(overlapRaw);

  const result = useMemo(() => {
    if (!input.trim()) return null;
    return chunkDocument({
      text: input,
      chunkSize,
      overlapTokens,
      strategy,
      prefixHeadings,
    });
  }, [input, chunkSize, overlapTokens, strategy, prefixHeadings]);

  const success: ChunkingSuccess | null = result?.ok ? result : null;
  const error = manualError ?? (result && !result.ok ? result.error : null);
  const outputText = useMemo(
    () => (success ? formatChunkOutput(success, outputFormat) : ""),
    [success, outputFormat],
  );

  const hasInput = input.trim().length > 0;
  const lineCount = input ? input.replace(/\r\n?/g, "\n").split("\n").length : 0;
  const tokenEstimate = success ? success.stats.totalTokens : input ? countTokens(input) : 0;
  const inputOversized = input.length > MAX_TEXT_CHARS;

  const selectedIndex = success ? Math.min(selected, success.chunks.length - 1) : 0;
  const selectedChunk = success ? success.chunks[selectedIndex] : null;
  const overlapRatio =
    Number.isFinite(chunkSize) && chunkSize > 0 && Number.isFinite(overlapTokens)
      ? Math.round((overlapTokens / chunkSize) * 100)
      : null;
  const step = chunkSize - overlapTokens;

  const clearManualError = () => {
    if (manualError) setManualError(null);
  };

  const handleStrategy = (next: ChunkStrategy) => {
    setStrategy(next);
    setSelected(0);
    clearManualError();
  };

  const handlePreset = (preset: { chunkSize: number; overlapTokens: number }) => {
    setChunkSizeRaw(String(preset.chunkSize));
    setOverlapRaw(String(preset.overlapTokens));
    clearManualError();
  };

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Chunk document"
      outputText={outputText}
      error={error}
      chainTargets={meta.chainTargets}
      onRun={() => {
        if (!hasInput) {
          setManualError("Paste a document to chunk, or click Load Example.");
          return;
        }
        if (result && !result.ok) {
          setManualError(result.error);
          return;
        }
        setManualError(null);
      }}
      onLoadExample={() => {
        setInput(SAMPLE_DOCUMENT);
        setChunkSizeRaw(String(DEFAULT_CHUNK_SIZE));
        setOverlapRaw(String(DEFAULT_OVERLAP_TOKENS));
        setStrategy("fixed");
        setPrefixHeadings(true);
        setSelected(0);
        setManualError(null);
      }}
      onClear={() => {
        setInput("");
        setManualError(null);
        setSelected(0);
      }}
      onShareState={async () =>
        encodeStateToHash({
          input,
          chunkSize: Number.isFinite(chunkSize) ? chunkSize : DEFAULT_CHUNK_SIZE,
          overlapTokens: Number.isFinite(overlapTokens) ? overlapTokens : DEFAULT_OVERLAP_TOKENS,
          strategy,
          prefixHeadings,
          outputFormat,
        })
      }
    >
      <div className="flex min-w-0 flex-col gap-3">
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="rag-doc-input" className="font-medium text-ink">
            Document to chunk
          </label>
          <span className="font-mono text-[11px] tabular-nums">
            {formatNumber(input.length)} chars · {formatNumber(lineCount)} lines · ~
            {formatNumber(tokenEstimate)} tokens
          </span>
        </div>
        <textarea
          id="rag-doc-input"
          value={input}
          onChange={(event) => {
            setInput(event.target.value);
            clearManualError();
          }}
          spellCheck={false}
          placeholder="Paste a runbook, Markdown doc, API reference, or plain text..."
          className="ph-no-capture min-h-[340px] w-full resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          data-ph-no-capture
        />
        {inputOversized && (
          <p className="font-mono text-[11px] text-danger" data-ph-no-capture>
            {formatNumber(input.length)} chars is over the {formatNumber(MAX_TEXT_CHARS)}-character
            limit.
          </p>
        )}

        <div
          className="ph-no-capture flex flex-col gap-3 rounded-md border border-border-default bg-surface p-3"
          data-ph-no-capture
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-ink">Chunk settings</span>
            <div className="flex flex-wrap items-center gap-1">
              <span className="text-[10px] text-ink-muted">Presets</span>
              {PRESETS.map((preset) => {
                const active =
                  chunkSize === preset.chunkSize && overlapTokens === preset.overlapTokens;
                return (
                  <button
                    key={preset.chunkSize}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handlePreset(preset)}
                    className={`h-6 rounded-md border px-1.5 font-mono text-[10px] tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                      active
                        ? "border-accent bg-accent/10 text-ink"
                        : "border-border-default bg-subtle text-ink-muted hover:border-accent hover:text-ink"
                    }`}
                  >
                    {preset.chunkSize}/{preset.overlapTokens}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="min-w-0">
              <label htmlFor="rag-chunk-size" className="block text-[11px] font-medium text-ink">
                Chunk size (tokens)
              </label>
              <input
                id="rag-chunk-size"
                type="number"
                inputMode="numeric"
                min={MIN_CHUNK_SIZE}
                max={MAX_CHUNK_SIZE}
                step={1}
                value={chunkSizeRaw}
                onChange={(event) => {
                  setChunkSizeRaw(event.target.value);
                  clearManualError();
                }}
                className="ph-no-capture mt-1 h-8 w-full rounded-md border border-border-default bg-canvas px-2 font-mono text-xs tabular-nums text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                data-ph-no-capture
              />
              <p className="mt-1 font-mono text-[10px] tabular-nums text-ink-muted">
                {Number.isInteger(chunkSize) &&
                chunkSize >= MIN_CHUNK_SIZE &&
                chunkSize <= MAX_CHUNK_SIZE &&
                Number.isInteger(overlapTokens) &&
                overlapTokens >= 0 &&
                overlapTokens < chunkSize
                  ? `step ${step} tokens`
                  : `${MIN_CHUNK_SIZE}–${formatNumber(MAX_CHUNK_SIZE)} tokens`}
              </p>
            </div>
            <div className="min-w-0">
              <label htmlFor="rag-overlap" className="block text-[11px] font-medium text-ink">
                Overlap (tokens)
              </label>
              <input
                id="rag-overlap"
                type="number"
                inputMode="numeric"
                min={0}
                max={MAX_OVERLAP_TOKENS}
                step={1}
                value={overlapRaw}
                onChange={(event) => {
                  setOverlapRaw(event.target.value);
                  clearManualError();
                }}
                className="ph-no-capture mt-1 h-8 w-full rounded-md border border-border-default bg-canvas px-2 font-mono text-xs tabular-nums text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                data-ph-no-capture
              />
              <p className="mt-1 font-mono text-[10px] tabular-nums text-ink-muted">
                {overlapRatio !== null && overlapRatio >= 0
                  ? `${overlapRatio}% of chunk size`
                  : "must be below chunk size"}
              </p>
            </div>
          </div>

          <div>
            <span className="block text-[11px] font-medium text-ink">Strategy</span>
            <div className="mt-1 grid grid-cols-3 gap-1 rounded-md border border-border-default bg-subtle p-1">
              {STRATEGIES.map((item) => (
                <button
                  key={item}
                  type="button"
                  aria-pressed={strategy === item}
                  onClick={() => handleStrategy(item)}
                  className={`h-7 rounded px-1.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                    strategy === item
                      ? "bg-accent text-white"
                      : "text-ink-muted hover:bg-surface hover:text-ink"
                  }`}
                >
                  {STRATEGY_INFO[item].label}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-ink-muted">
              {STRATEGY_INFO[strategy].hint}
            </p>
          </div>

          {strategy === "markdown" && (
            <label className="flex items-start gap-2 text-[11px] leading-relaxed text-ink">
              <input
                type="checkbox"
                checked={prefixHeadings}
                onChange={(event) => {
                  setPrefixHeadings(event.target.checked);
                  clearManualError();
                }}
                className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              />
              <span>
                Prepend the heading path to indexText before embedding
                <span className="block text-[10px] text-ink-muted">
                  Adds prefix tokens to every chunk in that section; raw chunk text stays unchanged.
                </span>
              </span>
            </label>
          )}

          <p className="border-t border-border-default pt-2 text-[10px] leading-relaxed text-ink-muted">
            Token estimates use a deterministic local heuristic ({TOKENIZER_ID}): words, ~4-char
            subwords, one token per CJK character, and punctuation each count. Confirm final budgets
            with your embedding model&apos;s tokenizer.
          </p>
        </div>
      </div>

      <div className="flex min-w-0 flex-col gap-3">
        <div className="grid grid-cols-2 gap-2">
          <StatCard
            icon={<Layers size={12} strokeWidth={1.75} />}
            label="Chunks"
            value={success ? formatNumber(success.stats.chunkCount) : "—"}
            sub={
              success
                ? `${formatNumber(success.stats.totalTokens)} est. tokens · ${success.stats.coveragePercent}% covered`
                : "paste text to preview"
            }
          />
          <StatCard
            icon={<Gauge size={12} strokeWidth={1.75} />}
            label="Avg chunk tokens"
            value={success ? formatNumber(success.stats.avgChunkTokens) : "—"}
            sub={
              success
                ? `${formatNumber(success.stats.minChunkTokens)}–${formatNumber(success.stats.maxChunkTokens)} tokens per chunk`
                : "min and max appear here"
            }
          />
          <StatCard
            icon={<Scissors size={12} strokeWidth={1.75} />}
            label="Overlap duplication"
            value={success ? `${success.stats.duplicatePercent}%` : "—"}
            sub={
              success
                ? `×${success.stats.embeddingMultiplier} indexed tokens vs raw`
                : "shared tokens / chunk tokens"
            }
            tone={success && success.stats.duplicatePercent > 35 ? "danger" : "default"}
          />
          <StatCard
            icon={<CheckCircle2 size={12} strokeWidth={1.75} />}
            label="Clean boundaries"
            value={success ? `${success.stats.cleanBoundaryPercent}%` : "—"}
            sub={
              success
                ? `${success.stats.cleanBoundaries}/${success.stats.totalBoundaries} cuts at sentence or block edges`
                : "sentence, list, table, or fence edges"
            }
            tone={
              success
                ? success.stats.cleanBoundaryPercent === 100
                  ? "success"
                  : success.stats.totalBoundaries > 0 && success.stats.cleanBoundaryPercent < 50
                    ? "danger"
                    : "default"
                : "default"
            }
          />
        </div>

        <output
          className="ph-no-capture flex items-start gap-2 rounded-md border border-border-default bg-subtle px-3 py-2.5 text-xs text-ink"
          data-ph-no-capture
        >
          <span className="mt-0.5 shrink-0 rounded bg-accent/10 p-1 text-accent">
            {success ? (
              <CheckCircle2 size={12} strokeWidth={1.75} />
            ) : (
              <Info size={12} strokeWidth={1.75} />
            )}
          </span>
          <span className="min-w-0 break-words">
            <span className="block font-medium">
              {success ? "What the chunker sees" : "Waiting for a document"}
            </span>
            <span className="mt-0.5 block leading-relaxed text-ink-muted">
              {success
                ? success.headline
                : "Paste text or click Load Example to preview chunk sizes, overlaps, and boundaries."}
            </span>
          </span>
        </output>

        {success && (
          <>
            {success.stats.totalIndexedTokens !== success.stats.totalChunkTokens && (
              <p className="font-mono text-[10px] tabular-nums text-ink-muted">
                Indexed tokens: {formatNumber(success.stats.totalIndexedTokens)} total (
                {formatNumber(success.stats.avgIndexedTokens)} avg/chunk;{" "}
                {formatNumber(success.stats.totalIndexedTokens - success.stats.totalChunkTokens)}{" "}
                added by heading prefixes)
              </p>
            )}

            {success.warnings.length > 0 && (
              <div className="flex max-h-40 flex-col gap-1.5 overflow-y-auto pr-0.5">
                {success.warnings.map((warning) => (
                  <div
                    key={warning.code}
                    className={`flex items-start gap-1.5 rounded-md border px-2.5 py-1.5 text-[11px] leading-relaxed ${
                      warning.severity === "warning"
                        ? "border-accent/30 bg-accent/5 text-ink"
                        : "border-border-default bg-surface text-ink-muted"
                    }`}
                    data-ph-no-capture
                  >
                    {warning.severity === "warning" ? (
                      <AlertTriangle
                        size={13}
                        strokeWidth={1.75}
                        className="mt-0.5 shrink-0 text-accent"
                      />
                    ) : (
                      <Info size={13} strokeWidth={1.75} className="mt-0.5 shrink-0" />
                    )}
                    <span className="min-w-0 break-words">{warning.message}</span>
                  </div>
                ))}
              </div>
            )}

            <div
              className="ph-no-capture rounded-md border border-border-default bg-surface p-2.5"
              data-ph-no-capture
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-ink">Chunk map</span>
                <span className="font-mono text-[10px] tabular-nums text-ink-muted">
                  doc 0–{formatNumber(success.stats.totalTokens)} tokens
                </span>
              </div>
              {success.chunks.length <= CHUNK_MAP_LIMIT ? (
                <div
                  className="relative mt-2 h-5 w-full overflow-hidden rounded-md border border-border-default bg-subtle"
                  role="img"
                  aria-label={`Coverage map of ${success.chunks.length} chunks across ${success.stats.totalTokens} estimated tokens`}
                >
                  {success.chunks
                    .filter((chunk) => chunk.index !== selectedIndex)
                    .map((chunk) => (
                      <span
                        key={chunk.index}
                        aria-hidden="true"
                        className="absolute inset-y-0 border-r border-surface bg-accent/35"
                        style={{
                          left: `${(chunk.tokenStart / success.stats.totalTokens) * 100}%`,
                          width: `${Math.max(1.2, (chunk.tokenCount / success.stats.totalTokens) * 100)}%`,
                        }}
                      />
                    ))}
                  {selectedChunk && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-y-0 z-10 border-r border-surface bg-accent"
                      style={{
                        left: `${(selectedChunk.tokenStart / success.stats.totalTokens) * 100}%`,
                        width: `${Math.max(1.2, (selectedChunk.tokenCount / success.stats.totalTokens) * 100)}%`,
                      }}
                    />
                  )}
                </div>
              ) : (
                <p className="mt-2 rounded-md border border-border-default bg-subtle px-2 py-1.5 text-[11px] text-ink-muted">
                  Map hidden for more than {CHUNK_MAP_LIMIT} chunks. Use the chunk inspector and
                  report below.
                </p>
              )}
              <p className="mt-1.5 text-[10px] leading-relaxed text-ink-muted">
                Each band is one chunk placed by token position. Darker bands are tokens shared with
                a neighboring chunk.
              </p>
            </div>

            {selectedChunk && (
              <div
                className="ph-no-capture rounded-md border border-border-default bg-surface p-2.5"
                data-ph-no-capture
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-ink">
                      Chunk {selectedIndex + 1} of {success.chunks.length}
                    </p>
                    <p className="mt-0.5 font-mono text-[10px] tabular-nums text-ink-muted">
                      tokens [{formatNumber(selectedChunk.tokenStart)},{" "}
                      {formatNumber(selectedChunk.tokenEnd)}) ·{" "}
                      {formatNumber(selectedChunk.tokenCount)}t · chars{" "}
                      {formatNumber(selectedChunk.charStart)}–{formatNumber(selectedChunk.charEnd)}{" "}
                      · indexed {formatNumber(selectedChunk.indexedTokens)}t
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      aria-label="Previous chunk"
                      disabled={selectedIndex === 0}
                      onClick={() => setSelected(Math.max(0, selectedIndex - 1))}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border-default bg-surface text-ink transition-colors hover:border-accent disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    >
                      <ChevronLeft size={14} strokeWidth={1.75} />
                    </button>
                    <button
                      type="button"
                      aria-label="Next chunk"
                      disabled={selectedIndex >= success.chunks.length - 1}
                      onClick={() =>
                        setSelected(Math.min(success.chunks.length - 1, selectedIndex + 1))
                      }
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border-default bg-surface text-ink transition-colors hover:border-accent disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    >
                      <ChevronRight size={14} strokeWidth={1.75} />
                    </button>
                  </div>
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-1">
                  {selectedChunk.headingPath.length > 0 && (
                    <span className="max-w-full truncate rounded-md border border-border-default bg-subtle px-1.5 py-0.5 text-[10px] text-ink-muted">
                      {selectedChunk.headingPath.join(" > ")}
                    </span>
                  )}
                  {selectedChunk.overlapPrevTokens > 0 && (
                    <span className="rounded-md border border-accent/30 bg-accent/10 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-ink">
                      {selectedChunk.overlapPrevTokens}t from #{selectedIndex}
                    </span>
                  )}
                  {selectedChunk.overlapNextTokens > 0 && (
                    <span className="rounded-md border border-accent/30 bg-accent/10 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-ink">
                      {selectedChunk.overlapNextTokens}t shared with #{selectedIndex + 2}
                    </span>
                  )}
                  {selectedChunk.boundaryFlags.length === 0 ? (
                    <span className="inline-flex items-center gap-1 rounded-md border border-border-default bg-subtle px-1.5 py-0.5 text-[10px] text-success">
                      <CheckCircle2 size={11} strokeWidth={1.75} />
                      clean edges
                    </span>
                  ) : (
                    selectedChunk.boundaryFlags.map((flag) => (
                      <span
                        key={flag}
                        className="rounded-md border border-accent/30 bg-accent/5 px-1.5 py-0.5 text-[10px] text-ink"
                      >
                        {flag}
                      </span>
                    ))
                  )}
                </div>

                {selectedChunk.indexText !== selectedChunk.text && (
                  <p className="mt-2 break-words rounded-md border border-border-default bg-subtle px-2 py-1 font-mono text-[10px] leading-relaxed text-ink-muted">
                    <span className="font-medium text-ink">Heading prefix:</span>{" "}
                    {selectedChunk.indexText
                      .slice(0, selectedChunk.indexText.length - selectedChunk.text.length)
                      .trimEnd()}
                  </p>
                )}

                <pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-md border border-border-default bg-canvas p-2 font-mono text-[11px] leading-5 text-ink">
                  {selectedChunk.overlapPrevChars > 0 && (
                    <span className="rounded-sm bg-accent/25 text-ink">
                      {selectedChunk.text.slice(
                        0,
                        Math.min(selectedChunk.overlapPrevChars, selectedChunk.text.length),
                      )}
                    </span>
                  )}
                  {(() => {
                    const prevChars = Math.min(
                      selectedChunk.overlapPrevChars,
                      selectedChunk.text.length,
                    );
                    const nextChars = Math.min(
                      selectedChunk.overlapNextChars,
                      selectedChunk.text.length - prevChars,
                    );
                    const middle = selectedChunk.text.slice(
                      prevChars,
                      selectedChunk.text.length - nextChars,
                    );
                    const suffix =
                      nextChars > 0
                        ? selectedChunk.text.slice(selectedChunk.text.length - nextChars)
                        : "";
                    return (
                      <>
                        {middle}
                        {suffix && (
                          <span className="rounded-sm bg-accent/10 text-ink underline decoration-accent decoration-dashed underline-offset-2">
                            {suffix}
                          </span>
                        )}
                      </>
                    );
                  })()}
                </pre>
                <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-ink-muted">
                  <span>
                    <span className="mr-1 inline-block h-2 w-2 rounded-sm bg-accent/25 align-middle" />
                    shaded prefix repeats from the previous chunk
                  </span>
                  <span>
                    <span className="mr-1 inline-block h-2 w-2 rounded-sm bg-accent/10 align-middle ring-1 ring-accent/40" />
                    dashed suffix repeats in the next chunk
                  </span>
                </div>
              </div>
            )}

            <div className="ph-no-capture flex flex-col gap-1.5" data-ph-no-capture>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-ink">Chunk list</span>
                {success.chunks.length > CHUNK_LIST_LIMIT && (
                  <span className="font-mono text-[10px] tabular-nums text-ink-muted">
                    showing first {CHUNK_LIST_LIMIT} of {formatNumber(success.chunks.length)}
                  </span>
                )}
              </div>
              <div className="flex max-h-72 flex-col gap-1 overflow-y-auto pr-0.5">
                {success.chunks.slice(0, CHUNK_LIST_LIMIT).map((chunk) => {
                  const active = chunk.index === selectedIndex;
                  return (
                    <button
                      key={chunk.index}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setSelected(chunk.index)}
                      className={`w-full rounded-md border px-2.5 py-1.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                        active
                          ? "border-accent bg-accent/5"
                          : "border-border-default bg-surface hover:border-accent"
                      }`}
                    >
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px] tabular-nums">
                        <span className="font-medium text-ink">#{chunk.index + 1}</span>
                        <span className="text-ink-muted">{chunk.tokenCount}t</span>
                        {chunk.overlapPrevTokens > 0 && (
                          <span className="text-accent">+{chunk.overlapPrevTokens} overlap</span>
                        )}
                        {chunk.headingPath.length > 0 && (
                          <span className="min-w-0 truncate text-ink-muted">
                            {chunk.headingPath.join(" > ")}
                          </span>
                        )}
                        {chunk.boundaryFlags.length > 0 && (
                          <span className="text-ink-muted">
                            {chunk.boundaryFlags.length} flag
                            {chunk.boundaryFlags.length === 1 ? "" : "s"}
                          </span>
                        )}
                      </span>
                      <span className="mt-0.5 block truncate font-mono text-[11px] text-ink-muted">
                        {firstLine(chunk.text)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        )}

        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tool-output" className="font-medium text-ink">
            Report ({outputFormat.toUpperCase()})
          </label>
          <div className="flex items-center gap-2">
            <span className="font-mono text-[10px]">
              {success
                ? `${success.stats.chunkCount} chunk${success.stats.chunkCount === 1 ? "" : "s"} · ${outputFormat === "jsonl" ? "one JSON object per line" : "stats + warnings + chunks"}`
                : "settings + chunks"}
            </span>
            <div className="inline-flex rounded-md border border-border-default bg-subtle p-0.5">
              {OUTPUT_FORMATS.map((format) => (
                <button
                  key={format}
                  type="button"
                  aria-pressed={outputFormat === format}
                  aria-label={`Show ${format.toUpperCase()} report`}
                  onClick={() => setOutputFormat(format)}
                  className={`h-6 rounded px-2 font-mono text-[10px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                    outputFormat === format
                      ? "bg-accent text-white"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  {format.toUpperCase()}
                </button>
              ))}
            </div>
          </div>
        </div>
        <textarea
          id="tool-output"
          readOnly
          value={outputText}
          spellCheck={false}
          placeholder="Chunk report with token ranges, overlap counts, boundary flags, warnings, and chunk text appears here..."
          className="ph-no-capture min-h-[200px] w-full resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          data-ph-no-capture
        />
      </div>
    </ToolWorkspace>
  );
}
