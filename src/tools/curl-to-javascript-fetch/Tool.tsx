import { ToolWorkspace } from "@/components/ToolWorkspace";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import { Info } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  type ConvertOptions,
  DEFAULT_OPTIONS,
  type RequestSummary,
  SAMPLE_CURL,
  convertCurl,
} from "./logic";
import { meta } from "./meta";

export default function Tool() {
  const [input, setInput] = useState("");
  const [output, setOutput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [summary, setSummary] = useState<RequestSummary | null>(null);
  const [options, setOptions] = useState<ConvertOptions>(DEFAULT_OPTIONS);

  const execute = useCallback((raw: string, opts: ConvertOptions) => {
    const res = convertCurl(raw, opts);
    if (res.ok) {
      setOutput(res.data);
      setSummary(res.summary);
      setNotes(res.notes);
      setError(null);
    } else {
      setOutput("");
      setSummary(null);
      setNotes([]);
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
        const nextOptions = restored.options ?? DEFAULT_OPTIONS;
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
      setSummary(null);
      setNotes([]);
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

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Convert to fetch"
      outputText={output}
      error={error}
      chainTargets={meta.chainTargets}
      onRun={() => execute(input, options)}
      onLoadExample={() => {
        setInput(SAMPLE_CURL);
        execute(SAMPLE_CURL, options);
      }}
      onClear={() => {
        setInput("");
        setOutput("");
        setNotes([]);
        setSummary(null);
        setError(null);
      }}
      onShareState={async () => encodeStateToHash({ input, options })}
      extraToolbar={
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Output wrapper"
            value={options.wrap}
            onChange={(e) => updateOptions({ wrap: e.target.value as ConvertOptions["wrap"] })}
            className="h-8 rounded-md border border-border-default bg-surface px-2.5 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <option value="await">Top-level await</option>
            <option value="async">Async function</option>
          </select>

          <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-border-default bg-surface px-2.5 text-xs text-ink">
            <input
              type="checkbox"
              checked={options.jsonBody === "object"}
              onChange={(e) => updateOptions({ jsonBody: e.target.checked ? "object" : "string" })}
              className="accent-accent"
            />
            Inline JSON body
          </label>

          <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-border-default bg-surface px-2.5 text-xs text-ink">
            <input
              type="checkbox"
              checked={options.credentials}
              onChange={(e) => updateOptions({ credentials: e.target.checked })}
              className="accent-accent"
            />
            credentials: include
          </label>
        </div>
      }
    >
      <div className="flex flex-col gap-2">
        <div className="flex min-h-6 items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="curl-input" className="font-medium text-ink">
            curl command
          </label>
          <span className="font-mono text-[11px] tabular-nums">
            {input ? `${input.split("\n").length} lines` : ""}
          </span>
        </div>
        <textarea
          id="curl-input"
          value={input}
          onChange={(e) => handleInputChange(e.target.value)}
          spellCheck={false}
          placeholder={`curl -X POST https://api.example.com/v1/users \\\n  -H "Authorization: Bearer $TOKEN" \\\n  -H "Content-Type: application/json" \\\n  -d '{"name":"Ada"}'`}
          className="ph-no-capture min-h-[320px] w-full resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[13px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[400px]"
          data-ph-no-capture
        />
        <p className="text-[11px] leading-relaxed text-ink-muted">
          Supports <code className="font-mono">-X</code>, <code className="font-mono">-H</code>,{" "}
          <code className="font-mono">-d</code>, <code className="font-mono">--json</code>,{" "}
          <code className="font-mono">-F</code>, <code className="font-mono">-u</code>,{" "}
          <code className="font-mono">-b</code>, <code className="font-mono">-G</code>, backslash
          continuations, and multiple curl commands in one paste.
        </p>
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex min-h-6 items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tool-output" className="font-medium text-ink">
            fetch() code
          </label>
          <span className="font-mono text-[11px] tabular-nums">
            {summary
              ? `${summary.method} · ${summary.headerCount} headers · ${summary.lineCount} lines`
              : ""}
          </span>
        </div>
        <textarea
          id="tool-output"
          readOnly
          value={output}
          spellCheck={false}
          placeholder="Generated fetch code appears here..."
          className="ph-no-capture min-h-[320px] w-full resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[13px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[400px]"
          data-ph-no-capture
        />
        <p className="text-[11px] leading-relaxed text-ink-muted">
          {summary
            ? `${summary.url}`
            : "The generated code assumes the response is JSON unless the request declares a text or binary content type."}
        </p>
      </div>

      {notes.length > 0 && (
        <div className="rounded-md border border-border-default bg-subtle p-3 text-xs text-ink-muted lg:col-span-2">
          <p className="flex items-center gap-1.5 font-medium text-ink">
            <Info size={14} strokeWidth={1.75} className="text-accent" />
            Conversion notes
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </div>
      )}
    </ToolWorkspace>
  );
}
