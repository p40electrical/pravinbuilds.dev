import { Info } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  type ComposeOptions,
  type ComposeStats,
  convertDockerRunToCompose,
  DEFAULT_OPTIONS,
  SAMPLE_INPUT,
} from "./logic";
import { meta } from "./meta";

const SHARE_HASH_LIMIT = 12_000;

interface SharedState {
  input?: string;
  options?: Partial<ComposeOptions>;
}

export default function Tool() {
  const [input, setInput] = useState("");
  const [output, setOutput] = useState("");
  const [notes, setNotes] = useState<string[]>([]);
  const [stats, setStats] = useState<ComposeStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [options, setOptions] = useState<ComposeOptions>(DEFAULT_OPTIONS);

  const execute = useCallback((raw: string, nextOptions: ComposeOptions) => {
    if (!raw.trim()) {
      setOutput("");
      setNotes([]);
      setStats(null);
      setError(null);
      return;
    }
    const result = convertDockerRunToCompose(raw, nextOptions);
    if (result.ok) {
      setOutput(result.data);
      setNotes(result.notes);
      setStats(result.stats);
      setError(null);
    } else {
      setOutput("");
      setNotes([]);
      setStats(null);
      const location =
        result.line !== undefined
          ? `Line ${result.line}${result.column !== undefined ? `, Col ${result.column}` : ""}: `
          : "";
      setError(`${location}${result.error}`);
    }
  }, []);

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      setInput(chained);
      execute(chained, DEFAULT_OPTIONS);
      return;
    }
    decodeStateFromHash<SharedState>().then((restored) => {
      if (!restored) return;
      const nextOptions: ComposeOptions = { ...DEFAULT_OPTIONS, ...restored.options };
      setOptions(nextOptions);
      if (restored.input) {
        setInput(restored.input);
        execute(restored.input, nextOptions);
      }
    });
  }, [execute]);

  const handleInputChange = (next: string) => {
    setInput(next);
    execute(next, options);
  };

  const updateOptions = (patch: Partial<ComposeOptions>) => {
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
      primaryLabel="Convert to Compose"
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
        setNotes([]);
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
          <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-border-default bg-surface px-2.5 text-xs text-ink">
            <input
              type="checkbox"
              checked={options.longVolumes}
              onChange={(event) => updateOptions({ longVolumes: event.target.checked })}
              className="accent-accent"
            />
            Long volume syntax
          </label>

          <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-border-default bg-surface px-2.5 text-xs text-ink">
            <input
              type="checkbox"
              checked={options.includeVersion}
              onChange={(event) => updateOptions({ includeVersion: event.target.checked })}
              className="accent-accent"
            />
            Legacy version key
          </label>
        </div>
      }
    >
      <div className="ph-no-capture flex min-w-0 flex-col gap-2" data-ph-no-capture>
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="docker-run-input" className="font-medium text-ink">
            docker run command(s)
          </label>
          <span className="font-mono text-[11px] tabular-nums">
            {input ? `${input.split("\n").length} lines` : ""}
          </span>
        </div>
        <textarea
          id="docker-run-input"
          value={input}
          onChange={(event) => handleInputChange(event.target.value)}
          spellCheck={false}
          placeholder={`docker run -d \\\n  --name web \\\n  --restart unless-stopped \\\n  -p 8080:80 \\\n  -e NODE_ENV=production \\\n  -v ./site:/usr/share/nginx/html:ro \\\n  nginx:1.27-alpine`}
          className="ph-no-capture min-h-[320px] w-full resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[13px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[420px]"
          data-ph-no-capture
        />
        <p className="text-[11px] leading-relaxed text-ink-muted">
          Supports backslash continuations, multiple commands (one service each), `-p`, `-v`,
          `--mount`, `-e`, `--env-file`, `--restart`, `--network`, `--health-*`, `--log-*`,
          `--cap-*`, limits, and more. Paste secrets at your own risk: generated YAML keeps literal
          env values.
        </p>
      </div>

      <div className="ph-no-capture flex min-w-0 flex-col gap-2" data-ph-no-capture>
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tool-output" className="font-medium text-ink">
            docker-compose.yml
          </label>
          <span className="font-mono text-[11px] tabular-nums">
            {stats
              ? `${stats.services} service${stats.services === 1 ? "" : "s"} · ${stats.lines} lines · ${stats.notes} note${stats.notes === 1 ? "" : "s"}`
              : ""}
          </span>
        </div>
        <textarea
          id="tool-output"
          readOnly
          value={output}
          spellCheck={false}
          placeholder="The generated Compose Spec file appears here..."
          className="ph-no-capture min-h-[320px] w-full resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[13px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[420px]"
          data-ph-no-capture
        />
        <p className="text-[11px] leading-relaxed text-ink-muted">
          Compose v2 ignores the top-level version key, so it is omitted unless you turn on Legacy
          version key. Validate the file with{" "}
          <code className="font-mono">docker compose config</code> before deploying.
        </p>
      </div>

      {notes.length > 0 && (
        <div
          className="ph-no-capture rounded-md border border-border-default bg-subtle p-3 text-xs text-ink-muted lg:col-span-2"
          data-ph-no-capture
        >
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
