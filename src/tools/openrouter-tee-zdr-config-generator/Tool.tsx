import {
  AlertTriangle,
  Check,
  Code2,
  Copy,
  FileJson,
  Info,
  Layers,
  ListChecks,
  Lock,
  ShieldCheck,
  Terminal,
  XCircle,
} from "lucide-react";
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  DEFAULT_OPTIONS,
  type GeneratorOptions,
  generateConfig,
  type IssueSeverity,
  MAX_INPUT_CHARS,
  REQUEST_STYLES,
  type RequestStyle,
  type RewriteIssue,
  SAMPLE_INPUT,
  TEE_ALIASES,
  TEE_MODELS,
  THREAT_BOUNDARY,
  ZDR_NOTES,
  ZDR_TIERS,
} from "./logic";
import { meta } from "./meta";

const SHARE_HASH_LIMIT = 12_000;

const fieldClass =
  "ph-no-capture w-full rounded-md border border-border-default bg-canvas px-2.5 py-2 text-xs text-ink placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const copyButtonClass =
  "inline-flex h-7 shrink-0 items-center gap-1 rounded border border-border-default bg-canvas px-2 text-[11px] font-medium text-ink transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

function normalizeOptions(raw: unknown): GeneratorOptions {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_OPTIONS };
  const value = raw as Partial<GeneratorOptions>;
  return {
    style: REQUEST_STYLES.includes(value.style as RequestStyle)
      ? (value.style as RequestStyle)
      : DEFAULT_OPTIONS.style,
    zdr: typeof value.zdr === "boolean" ? value.zdr : DEFAULT_OPTIONS.zdr,
  };
}

function IssueIcon({ severity }: { severity: IssueSeverity }) {
  if (severity === "error") {
    return <XCircle size={14} strokeWidth={1.75} className="mt-0.5 shrink-0 text-danger" />;
  }
  if (severity === "warning") {
    return <AlertTriangle size={14} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />;
  }
  return <Info size={14} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />;
}

function IssueList({ issues }: { issues: RewriteIssue[] }) {
  if (issues.length === 0) return null;
  return (
    <ul className="flex flex-col gap-1.5">
      {issues.map((issue) => {
        const location =
          issue.line !== undefined && issue.column !== undefined
            ? `Line ${issue.line}, Col ${issue.column}`
            : null;
        return (
          <li
            key={`${issue.code}-${issue.line ?? 0}-${issue.column ?? 0}-${issue.message}`}
            className="flex min-w-0 items-start gap-2 rounded-md border border-border-default bg-canvas px-2.5 py-2 text-[11px] leading-relaxed text-ink"
          >
            <IssueIcon severity={issue.severity} />
            <span className="min-w-0 break-words">
              {location && (
                <span className="mr-1.5 font-mono text-[10px] tabular-nums text-ink-muted">
                  {location}
                </span>
              )}
              {issue.message}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function CopySection({
  label,
  icon,
  text,
  copyKey,
  copiedKey,
  onCopy,
}: {
  label: string;
  icon: ReactNode;
  text: string;
  copyKey: string;
  copiedKey: string | null;
  onCopy: (text: string, key: string) => void;
}) {
  if (!text) return null;
  const copied = copiedKey === copyKey;
  return (
    <div
      className="ph-no-capture flex min-w-0 flex-col gap-2 rounded-md border border-border-default bg-surface p-3"
      data-ph-no-capture
    >
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1.5 break-words text-xs font-medium text-ink">
          {icon}
          {label}
        </span>
        <button type="button" onClick={() => onCopy(text, copyKey)} className={copyButtonClass}>
          {copied ? (
            <Check size={12} strokeWidth={1.75} className="text-success" />
          ) : (
            <Copy size={12} strokeWidth={1.75} />
          )}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="max-h-56 min-w-0 overflow-auto rounded border border-border-default bg-subtle p-2.5 font-mono text-[11px] leading-5 text-ink">
        {text}
      </pre>
    </div>
  );
}

export default function Tool() {
  const [input, setInput] = useState("");
  const [options, setOptions] = useState<GeneratorOptions>(() => ({ ...DEFAULT_OPTIONS }));
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    decodeStateFromHash<{ input?: string; options?: Partial<GeneratorOptions> }>().then(
      (restored) => {
        if (typeof restored?.input === "string") {
          setInput(restored.input.slice(0, MAX_INPUT_CHARS));
        }
        if (restored?.options) setOptions(normalizeOptions(restored.options));
      },
    );
  }, []);

  const result = useMemo(
    () => (input.trim() ? generateConfig(input, options) : null),
    [input, options],
  );
  const outputText = result?.ok ? result.report : "";
  const inlineError =
    result && !result.ok
      ? `${result.error}${
          result.line !== undefined
            ? ` (line ${result.line}${result.column !== undefined ? `, col ${result.column}` : ""})`
            : ""
        }`
      : null;

  const updateOptions = (patch: Partial<GeneratorOptions>) => {
    setOptions((current) => ({ ...current, ...patch }));
    setCopiedKey(null);
  };

  const handleCopy = useCallback(async (text: string, key: string) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => {
        setCopiedKey((current) => (current === key ? null : current));
      }, 1500);
    } catch {
      setCopiedKey(null);
    }
  }, []);

  const canShare = JSON.stringify({ input, options }).length <= SHARE_HASH_LIMIT;
  const verdictTone = result?.ok
    ? result.errors.length > 0
      ? "border-danger/30 bg-danger/10 text-danger"
      : result.warnings.length > 0
        ? "border-border-default bg-subtle text-ink"
        : "border-success/30 bg-success/10 text-success"
    : "border-border-default bg-subtle text-ink";

  const selectedModel = result?.ok ? (result.catalogSlug ?? "") : "";

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Generate config"
      outputText={outputText}
      chainTargets={meta.chainTargets}
      error={inlineError}
      onRun={() => {
        document.getElementById("tool-output")?.focus();
      }}
      onLoadExample={() => {
        setInput(SAMPLE_INPUT);
        setOptions({ style: "suffix", zdr: true });
        setCopiedKey(null);
      }}
      onClear={() => {
        setInput("");
        setOptions({ ...DEFAULT_OPTIONS });
        setCopiedKey(null);
      }}
      onShareState={canShare ? async () => encodeStateToHash({ input, options }) : undefined}
    >
      <div className="flex min-w-0 flex-col gap-4">
        <div className="flex min-w-0 flex-col gap-2">
          <label
            htmlFor="model-picker"
            className="flex items-center gap-1.5 text-xs font-medium text-ink"
          >
            <Layers size={14} strokeWidth={1.75} className="text-accent" />
            Model picker ({TEE_MODELS.length} TEE models, {TEE_ALIASES.length} latest aliases)
          </label>
          <select
            id="model-picker"
            value={selectedModel}
            onChange={(event) => {
              if (event.target.value) {
                setInput(event.target.value);
                setCopiedKey(null);
              }
            }}
            className={`${fieldClass} pr-8`}
          >
            <option value="">Choose a :tee model to fill the input...</option>
            <optgroup label="Supported :tee models (16)">
              {TEE_MODELS.map((model) => (
                <option key={model.slug} value={model.slug}>
                  {model.name} — {model.slug}
                </option>
              ))}
            </optgroup>
            <optgroup label="Latest aliases (5)">
              {TEE_ALIASES.map((model) => (
                <option key={model.slug} value={model.slug}>
                  {model.name} — {model.slug}
                </option>
              ))}
            </optgroup>
          </select>
          <p className="text-[10px] leading-relaxed text-ink-muted">
            Choosing a model replaces the input with its slug. The input also accepts a request JSON
            body or an SDK snippet.
          </p>
        </div>

        <div className="flex min-w-0 flex-col gap-2">
          <label htmlFor="tool-input" className="text-xs font-medium text-ink">
            Model slug, request JSON, or SDK snippet
          </label>
          <textarea
            id="tool-input"
            value={input}
            onChange={(event) => {
              setInput(event.target.value.slice(0, MAX_INPUT_CHARS));
              setCopiedKey(null);
            }}
            spellCheck={false}
            placeholder={
              'Paste a slug such as z-ai/glm-5.3-flash, a JSON body {"model": "..."}, or code with model: "provider/model".'
            }
            className="ph-no-capture min-h-[300px] w-full min-w-0 resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            data-ph-no-capture
          />
          <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] tabular-nums text-ink-muted">
            <span>
              {input.length.toLocaleString("en-US")} / {MAX_INPUT_CHARS.toLocaleString("en-US")}{" "}
              chars
            </span>
            <span>21 documented TEE slugs</span>
          </div>
        </div>

        <fieldset className="m-0 flex min-w-0 flex-col gap-3 border-0 p-0">
          <legend className="mb-1 text-xs font-medium text-ink">Options</legend>
          <div className="flex min-w-0 flex-col gap-1.5">
            <span className="text-[11px] text-ink-muted">Routing style</span>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {REQUEST_STYLES.map((style) => {
                const active = options.style === style;
                return (
                  <button
                    key={style}
                    type="button"
                    aria-pressed={active}
                    onClick={() => updateOptions({ style })}
                    className={`min-w-0 rounded-md border px-2.5 py-2 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                      active
                        ? "border-accent bg-accent/5 text-ink"
                        : "border-border-default bg-surface text-ink hover:border-accent"
                    }`}
                  >
                    <span className="block font-mono text-[11px] font-semibold">
                      {style === "suffix" ? ":tee suffix" : "provider.tee: true"}
                    </span>
                    <span className="mt-0.5 block break-words text-[10px] leading-relaxed text-ink-muted">
                      {style === "suffix"
                        ? 'Rewrite the model to "provider/model:tee".'
                        : "Keep the regular model slug and add a provider object."}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <label className="flex items-start gap-2 text-xs text-ink">
            <input
              type="checkbox"
              checked={options.zdr}
              onChange={(event) => updateOptions({ zdr: event.target.checked })}
              className="mt-0.5 h-3.5 w-3.5 accent-accent"
            />
            <span>
              Add <code className="font-mono text-[11px]">provider.zdr: true</code> for per-request
              Zero Data Retention
            </span>
          </label>
        </fieldset>

        <div className="flex min-w-0 flex-col gap-2 rounded-md border border-border-default bg-subtle p-3">
          <span className="flex items-center gap-1.5 text-xs font-medium text-ink">
            <ShieldCheck size={14} strokeWidth={1.75} className="text-accent" />
            Coverage
          </span>
          <p className="text-[11px] leading-relaxed text-ink-muted">
            16 models have a TEE endpoint from NEAR AI, Chutes, Cohere, and Tinfoil, plus 5 latest
            aliases. A TEE request never falls back to a regular endpoint: an unsupported slug
            returns HTTP 404.
          </p>
        </div>
      </div>

      <div className="flex min-w-0 flex-col gap-4">
        {result?.ok && (
          <>
            <div className={`rounded-md border px-3 py-2.5 ${verdictTone}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold">{result.verdictLabel}</span>
                <span className="font-mono text-[10px] tabular-nums">
                  {result.teeApplied ? "TEE request" : "ZDR fallback"}
                </span>
              </div>
              <p className="mt-1 break-all font-mono text-[11px]">{result.model}</p>
              {result.providers.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {result.providers.map((provider) => (
                    <span
                      key={provider}
                      className="inline-flex items-center gap-1 rounded border border-border-default bg-surface px-1.5 py-0.5 text-[10px] font-medium text-ink"
                    >
                      <Lock size={10} strokeWidth={1.75} />
                      {provider}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {result.issues.length > 0 && (
              <div className="flex min-w-0 flex-col gap-2">
                <span className="flex items-center gap-1.5 text-xs font-medium text-ink">
                  <ListChecks size={14} strokeWidth={1.75} className="text-accent" />
                  Checks and notes ({result.issues.length})
                </span>
                <IssueList issues={result.issues} />
              </div>
            )}

            <div className="grid grid-cols-1 gap-3">
              <CopySection
                label="Request JSON"
                icon={<FileJson size={13} strokeWidth={1.75} className="text-accent" />}
                text={result.requestJson}
                copyKey="json"
                copiedKey={copiedKey}
                onCopy={handleCopy}
              />
              <CopySection
                label="cURL"
                icon={<Terminal size={13} strokeWidth={1.75} className="text-accent" />}
                text={result.curl}
                copyKey="curl"
                copiedKey={copiedKey}
                onCopy={handleCopy}
              />
              <CopySection
                label="TypeScript (fetch)"
                icon={<Code2 size={13} strokeWidth={1.75} className="text-accent" />}
                text={result.typescript}
                copyKey="ts"
                copiedKey={copiedKey}
                onCopy={handleCopy}
              />
              <CopySection
                label="Python (OpenAI SDK)"
                icon={<Code2 size={13} strokeWidth={1.75} className="text-accent" />}
                text={result.python}
                copyKey="py"
                copiedKey={copiedKey}
                onCopy={handleCopy}
              />
              {result.codeDiff !== null && (
                <CopySection
                  label="Rewritten SDK snippet"
                  icon={<Code2 size={13} strokeWidth={1.75} className="text-accent" />}
                  text={result.codeDiff}
                  copyKey="code"
                  copiedKey={copiedKey}
                  onCopy={handleCopy}
                />
              )}
            </div>

            <details className="rounded-md border border-border-default bg-surface p-3">
              <summary className="cursor-pointer text-xs font-medium text-ink">
                What :tee protects and what it does not
              </summary>
              <ul className="mt-2 flex list-disc flex-col gap-1.5 pl-4 text-[11px] leading-relaxed text-ink-muted">
                {THREAT_BOUNDARY.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </details>

            <details className="rounded-md border border-border-default bg-surface p-3">
              <summary className="cursor-pointer text-xs font-medium text-ink">
                ZDR provider tiers (effective December 24, 2026)
              </summary>
              <div className="mt-2 overflow-x-auto">
                <table className="w-full min-w-[280px] border-collapse text-left text-[11px]">
                  <thead>
                    <tr className="border-b border-border-default text-ink">
                      <th className="py-1.5 pr-3 font-medium">Tier</th>
                      <th className="py-1.5 font-medium">What it means</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ZDR_TIERS.map((tier) => (
                      <tr key={tier.name} className="border-b border-border-default last:border-0">
                        <td className="whitespace-nowrap py-1.5 pr-3 align-top font-medium text-ink">
                          {tier.name}
                        </td>
                        <td className="py-1.5 align-top leading-relaxed text-ink-muted">
                          {tier.rule}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <ul className="mt-2 flex list-disc flex-col gap-1.5 pl-4 text-[11px] leading-relaxed text-ink-muted">
                {ZDR_NOTES.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            </details>
          </>
        )}

        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label
            htmlFor="tool-output"
            className="inline-flex items-center gap-1.5 font-medium text-ink"
          >
            <Code2 size={14} strokeWidth={1.75} className="text-accent" />
            Full report (model check, snippets, threat boundary, ZDR tiers)
          </label>
          {result?.ok && (
            <span className="font-mono text-[10px] tabular-nums">
              {result.stats.lines} lines · {result.stats.chars} chars
            </span>
          )}
        </div>
        <textarea
          id="tool-output"
          readOnly
          value={outputText}
          spellCheck={false}
          placeholder="Paste a model slug, request JSON, or SDK snippet (or click Load Example) to generate the :tee and ZDR configuration."
          className="ph-no-capture min-h-[260px] w-full min-w-0 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          data-ph-no-capture
        />
        <p className="text-[10px] leading-relaxed text-ink-muted">
          Generated from the OpenRouter <span className="font-medium text-ink">:tee</span>{" "}
          announcement (December 21, 2026) and the inference supply-chain post. Nothing is sent to
          OpenRouter.
        </p>
      </div>
    </ToolWorkspace>
  );
}
