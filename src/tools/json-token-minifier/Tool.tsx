import { Braces, Coins, FileJson, Scissors, Sparkles } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import { MAX_INPUT_CHARS, type MinifyOptions, minifyJson, SAMPLE_JSON } from "./logic";
import { meta } from "./meta";

const DEFAULT_OPTIONS: MinifyOptions = { sortKeys: false, pruneEmpty: false };

function formatNumber(value: number): string {
  return value.toLocaleString("en-US");
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${formatNumber(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatUsd(value: number): string {
  if (value > 0 && value < 0.01) return `$${value.toFixed(4)}`;
  return `$${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function parsePositiveNumber(raw: string, fallback: number): number {
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) return fallback;
  return parsed;
}

export default function Tool() {
  const [input, setInput] = useState("");
  const [options, setOptions] = useState<MinifyOptions>(DEFAULT_OPTIONS);
  const [runError, setRunError] = useState<string | null>(null);
  const [callsPerDay, setCallsPerDay] = useState("1000");
  const [pricePerMillion, setPricePerMillion] = useState("3");

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      setInput(chained);
      return;
    }
    decodeStateFromHash<{ input?: string; options?: Partial<MinifyOptions> }>().then((restored) => {
      if (restored?.input) {
        setInput(restored.input);
        setOptions({
          sortKeys: Boolean(restored.options?.sortKeys),
          pruneEmpty: Boolean(restored.options?.pruneEmpty),
        });
      }
    });
  }, []);

  const hasInput = input.trim().length > 0;
  const result = useMemo(
    () => (hasInput ? minifyJson(input, options) : null),
    [hasInput, input, options],
  );
  const outputText = result?.ok ? result.data : "";
  const liveError = result && !result.ok ? result.error : null;
  const error = runError ?? liveError;
  const stats = result?.ok ? result.stats : null;

  const calls = parsePositiveNumber(callsPerDay, 0);
  const price = parsePositiveNumber(pricePerMillion, 0);
  const monthlyTokensSaved = stats ? Math.max(0, stats.savedEstimatedTokens) * calls * 30 : 0;
  const monthlyCostSaved = (monthlyTokensSaved / 1_000_000) * price;
  const lineCount = input ? input.replace(/\r\n?/g, "\n").split("\n").length : 0;

  const updateOption = (key: keyof MinifyOptions, value: boolean) => {
    setOptions((prev) => ({ ...prev, [key]: value }));
    setRunError(null);
  };

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Minify JSON"
      outputText={outputText}
      error={error}
      chainTargets={meta.chainTargets}
      extraToolbar={
        <div className="flex flex-wrap items-center gap-3 pl-1 text-xs text-ink">
          <label className="inline-flex cursor-pointer items-center gap-1.5">
            <input
              type="checkbox"
              checked={options.sortKeys}
              onChange={(event) => updateOption("sortKeys", event.target.checked)}
              className="h-3.5 w-3.5 accent-accent"
            />
            Sort keys
          </label>
          <label className="inline-flex cursor-pointer items-center gap-1.5">
            <input
              type="checkbox"
              checked={options.pruneEmpty}
              onChange={(event) => updateOption("pruneEmpty", event.target.checked)}
              className="h-3.5 w-3.5 accent-accent"
            />
            Prune empty values
          </label>
        </div>
      }
      onRun={() => {
        if (!hasInput) {
          setRunError("Paste a JSON payload first, or click Load Example.");
          return;
        }
        setRunError(null);
      }}
      onLoadExample={() => {
        setInput(SAMPLE_JSON);
        setOptions(DEFAULT_OPTIONS);
        setRunError(null);
      }}
      onClear={() => {
        setInput("");
        setRunError(null);
      }}
      onShareState={async () => encodeStateToHash({ input, options })}
    >
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="json-token-input" className="font-medium text-ink">
            JSON payload
          </label>
          <span className="font-mono text-[11px] tabular-nums">
            {formatNumber(input.length)} chars · {formatNumber(lineCount)} lines
          </span>
        </div>
        <textarea
          id="json-token-input"
          value={input}
          onChange={(event) => {
            setInput(event.target.value);
            if (runError) setRunError(null);
          }}
          spellCheck={false}
          placeholder={
            'Paste pretty or verbose JSON, for example a tool call result:\n\n{\n  "tool": "search_issues",\n  "ok": true,\n  "items": [...]\n}'
          }
          className="ph-no-capture min-h-[340px] w-full resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[400px]"
          data-ph-no-capture
        />
        <p className="text-[11px] leading-relaxed text-ink-muted">
          Parsed with native JSON.parse, so comments and trailing commas are rejected with a line
          and column. Inputs over {formatNumber(MAX_INPUT_CHARS)} characters are refused.
        </p>
      </div>

      <div className="flex min-w-0 flex-col gap-3">
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tool-output" className="font-medium text-ink">
            Minified JSON
          </label>
          <span className="font-mono text-[11px] tabular-nums">
            {stats
              ? `${formatBytes(stats.outputBytes)} · ${formatNumber(stats.outputEstimatedTokens)} est. tokens`
              : "0 chars"}
          </span>
        </div>
        <textarea
          id="tool-output"
          readOnly
          value={outputText}
          spellCheck={false}
          placeholder="Minified JSON appears here as you type or after you click Minify JSON."
          className="ph-no-capture min-h-[340px] w-full resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[12px] leading-6 break-all text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[400px]"
          data-ph-no-capture
        />

        {stats && (
          <div className="ph-no-capture grid grid-cols-2 gap-2" data-ph-no-capture>
            <div className="rounded-md border border-border-default bg-surface p-2.5">
              <p className="flex items-center gap-1 text-[11px] text-ink-muted">
                <FileJson size={12} strokeWidth={1.75} />
                Payload size
              </p>
              <p className="mt-0.5 font-mono text-sm tabular-nums text-ink">
                {formatBytes(stats.inputBytes)} → {formatBytes(stats.outputBytes)}
              </p>
              <p
                className={`text-[10px] ${stats.savedBytes > 0 ? "text-success" : "text-ink-muted"}`}
              >
                {stats.savedBytes > 0
                  ? `-${stats.savedPercent}% · ${formatNumber(stats.savedBytes)} bytes saved`
                  : "No whitespace to strip"}
              </p>
            </div>
            <div className="rounded-md border border-border-default bg-surface p-2.5">
              <p className="flex items-center gap-1 text-[11px] text-ink-muted">
                <Sparkles size={12} strokeWidth={1.75} />
                Estimated tokens
              </p>
              <p className="mt-0.5 font-mono text-sm tabular-nums text-ink">
                {formatNumber(stats.inputEstimatedTokens)} →{" "}
                {formatNumber(stats.outputEstimatedTokens)}
              </p>
              <p
                className={`text-[10px] ${stats.savedEstimatedTokens > 0 ? "text-success" : "text-ink-muted"}`}
              >
                {stats.savedEstimatedTokens > 0
                  ? `~${formatNumber(stats.savedEstimatedTokens)} tokens saved (${stats.savedTokenPercent}%)`
                  : "about 4 chars per token"}
              </p>
            </div>
            <div className="rounded-md border border-border-default bg-surface p-2.5">
              <p className="flex items-center gap-1 text-[11px] text-ink-muted">
                <Braces size={12} strokeWidth={1.75} />
                Structure
              </p>
              <p className="mt-0.5 font-mono text-sm tabular-nums text-ink">
                {formatNumber(stats.keyCount)} keys · depth {stats.maxDepth}
              </p>
              <p className="text-[10px] text-ink-muted">
                {formatNumber(stats.linesBefore)} → {formatNumber(stats.linesAfter)} lines
              </p>
            </div>
            <div className="rounded-md border border-border-default bg-surface p-2.5">
              <p className="flex items-center gap-1 text-[11px] text-ink-muted">
                <Scissors size={12} strokeWidth={1.75} />
                Pruned values
              </p>
              <p className="mt-0.5 font-mono text-sm tabular-nums text-ink">
                {formatNumber(stats.prunedValues)}
              </p>
              <p className="text-[10px] text-ink-muted">
                {options.pruneEmpty ? "null and empty values removed" : "turn on prune to remove"}
              </p>
            </div>
          </div>
        )}

        {stats && stats.savedEstimatedTokens > 0 && (
          <div
            className="ph-no-capture rounded-md border border-border-default bg-surface p-3"
            data-ph-no-capture
          >
            <p className="flex items-center gap-1.5 text-xs font-medium text-ink">
              <Coins size={13} strokeWidth={1.75} className="text-accent" />
              Savings for repeated calls
            </p>
            <div className="mt-2 flex flex-wrap items-end gap-3">
              <label className="flex flex-col gap-1 text-[11px] text-ink-muted">
                Calls per day
                <input
                  type="number"
                  min={0}
                  step={1}
                  inputMode="numeric"
                  value={callsPerDay}
                  onChange={(event) => setCallsPerDay(event.target.value)}
                  className="ph-no-capture h-8 w-24 rounded-md border border-border-default bg-canvas px-2 font-mono text-xs tabular-nums text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  data-ph-no-capture
                />
              </label>
              <label className="flex flex-col gap-1 text-[11px] text-ink-muted">
                Input price per 1M tokens ($)
                <input
                  type="number"
                  min={0}
                  step={0.01}
                  inputMode="decimal"
                  value={pricePerMillion}
                  onChange={(event) => setPricePerMillion(event.target.value)}
                  className="ph-no-capture h-8 w-28 rounded-md border border-border-default bg-canvas px-2 font-mono text-xs tabular-nums text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  data-ph-no-capture
                />
              </label>
            </div>
            <p className="mt-2.5 font-mono text-xs tabular-nums text-ink">
              ~{formatNumber(Math.round(monthlyTokensSaved))} tokens saved / month (30 days) ·{" "}
              {formatUsd(monthlyCostSaved)} saved / month
            </p>
            <p className="mt-1 text-[10px] leading-relaxed text-ink-muted">
              Estimate only: tokens are approximated at about four characters per token, and real
              billing counts depend on the model tokenizer and cache behavior.
            </p>
          </div>
        )}
      </div>
    </ToolWorkspace>
  );
}
