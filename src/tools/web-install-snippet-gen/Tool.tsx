import { AlertTriangle, CheckCircle2, Code2, Info, Smartphone } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  DEFAULT_CONFIG,
  FALLBACK_MODES,
  type FallbackMode,
  generateSnippet,
  INSTALL_MODES,
  type InstallMode,
  OUTPUT_FORMATS,
  type OutputFormat,
  SAMPLE_CONFIG,
  type SnippetConfig,
} from "./logic";
import { meta } from "./meta";

const fieldClass =
  "ph-no-capture w-full rounded-md border border-border-default bg-canvas px-2.5 py-2 text-xs text-ink placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const selectClass = `${fieldClass} pr-8`;

function mergeSharedConfig(raw: Partial<SnippetConfig> | undefined): SnippetConfig {
  if (!raw || typeof raw !== "object") return DEFAULT_CONFIG;
  const mode = INSTALL_MODES.includes(raw.mode as InstallMode)
    ? (raw.mode as InstallMode)
    : DEFAULT_CONFIG.mode;
  const fallbackRaw = FALLBACK_MODES.includes(raw.fallback as FallbackMode)
    ? (raw.fallback as FallbackMode)
    : DEFAULT_CONFIG.fallback;
  const fallback =
    mode === "target" && fallbackRaw === "beforeinstallprompt" ? "hidden" : fallbackRaw;
  const outputFormat = OUTPUT_FORMATS.includes(raw.outputFormat as OutputFormat)
    ? (raw.outputFormat as OutputFormat)
    : DEFAULT_CONFIG.outputFormat;
  return {
    mode,
    appName: typeof raw.appName === "string" ? raw.appName : DEFAULT_CONFIG.appName,
    buttonLabel: typeof raw.buttonLabel === "string" ? raw.buttonLabel : DEFAULT_CONFIG.buttonLabel,
    manifestUrl: typeof raw.manifestUrl === "string" ? raw.manifestUrl : DEFAULT_CONFIG.manifestUrl,
    manifestId: typeof raw.manifestId === "string" ? raw.manifestId : DEFAULT_CONFIG.manifestId,
    fallback,
    helpUrl: typeof raw.helpUrl === "string" ? raw.helpUrl : DEFAULT_CONFIG.helpUrl,
    outputFormat,
  };
}

export default function Tool() {
  const [config, setConfig] = useState<SnippetConfig>(DEFAULT_CONFIG);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      setConfig((current) => ({
        ...current,
        mode: "target",
        manifestUrl: chained.trim(),
        fallback: current.fallback === "beforeinstallprompt" ? "hidden" : current.fallback,
      }));
      return;
    }
    decodeStateFromHash<{ config?: Partial<SnippetConfig> }>().then((restored) => {
      if (!restored?.config) return;
      setConfig(mergeSharedConfig(restored.config));
    });
  }, []);

  const result = useMemo(() => generateSnippet(config), [config]);

  const update = <Key extends keyof SnippetConfig>(key: Key, value: SnippetConfig[Key]) => {
    setConfig((current) => ({ ...current, [key]: value }));
    if (error) setError(null);
  };

  const setMode = (mode: InstallMode) => {
    setConfig((current) => ({
      ...current,
      mode,
      fallback:
        mode === "target" && current.fallback === "beforeinstallprompt"
          ? "hidden"
          : current.fallback,
    }));
    if (error) setError(null);
  };

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Generate snippet"
      outputText={result.snippet}
      error={error}
      onRun={() => {
        if (!result.ok) {
          setError(result.issues[0]?.message ?? "Fix the configuration first.");
          return;
        }
        setError(null);
      }}
      onLoadExample={() => {
        setConfig(SAMPLE_CONFIG);
        setError(null);
      }}
      onClear={() => {
        setConfig(DEFAULT_CONFIG);
        setError(null);
      }}
      onShareState={async () => encodeStateToHash({ config })}
    >
      <div className="ph-no-capture flex min-w-0 flex-col gap-3" data-ph-no-capture>
        <div className="flex min-h-6 items-center justify-between gap-2 text-xs text-ink-muted">
          <span className="inline-flex items-center gap-1.5 font-medium text-ink">
            <Smartphone size={13} strokeWidth={1.75} />
            Install button settings
          </span>
          <span className="font-mono text-[10px]">changes live</span>
        </div>

        <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0">
          <legend className="mb-1 text-[11px] font-medium text-ink">
            What should the button install?
          </legend>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label
              className={`flex cursor-pointer items-start gap-2 rounded-md border p-2.5 text-xs transition-colors ${
                config.mode === "current"
                  ? "border-accent bg-accent/5"
                  : "border-border-default bg-surface hover:border-accent"
              }`}
            >
              <input
                type="radio"
                name="install-mode"
                className="mt-0.5 accent-accent"
                checked={config.mode === "current"}
                onChange={() => setMode("current")}
              />
              <span className="min-w-0">
                <span className="block font-medium text-ink">This page</span>
                <span className="mt-0.5 block text-[11px] leading-relaxed text-ink-muted">
                  Calls <code className="font-mono">navigator.install()</code> and uses the linked
                  manifest.
                </span>
              </span>
            </label>
            <label
              className={`flex cursor-pointer items-start gap-2 rounded-md border p-2.5 text-xs transition-colors ${
                config.mode === "target"
                  ? "border-accent bg-accent/5"
                  : "border-border-default bg-surface hover:border-accent"
              }`}
            >
              <input
                type="radio"
                name="install-mode"
                className="mt-0.5 accent-accent"
                checked={config.mode === "target"}
                onChange={() => setMode("target")}
              />
              <span className="min-w-0">
                <span className="block font-medium text-ink">Another app</span>
                <span className="mt-0.5 block text-[11px] leading-relaxed text-ink-muted">
                  Passes a manifest URL, including cross-origin app catalogs.
                </span>
              </span>
            </label>
          </div>
        </fieldset>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="app-name" className="text-[11px] font-medium text-ink">
              App name
            </label>
            <input
              id="app-name"
              type="text"
              value={config.appName}
              maxLength={80}
              onChange={(event) => update("appName", event.target.value)}
              placeholder="Acme Notes"
              className={fieldClass}
              data-ph-no-capture
            />
            <span className="text-[10px] leading-relaxed text-ink-muted">
              Used in the status message after a successful install.
            </span>
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="button-label" className="text-[11px] font-medium text-ink">
              Button label
            </label>
            <input
              id="button-label"
              type="text"
              value={config.buttonLabel}
              maxLength={80}
              onChange={(event) => update("buttonLabel", event.target.value)}
              placeholder="Install app"
              className={fieldClass}
              data-ph-no-capture
            />
            <span className="text-[10px] leading-relaxed text-ink-muted">
              Visible text on the custom install button.
            </span>
          </div>
        </div>

        {config.mode === "target" && (
          <div className="flex flex-col gap-2 rounded-md border border-border-default bg-subtle p-2.5">
            <div className="flex min-w-0 flex-col gap-1">
              <label htmlFor="manifest-url" className="text-[11px] font-medium text-ink">
                Manifest URL <span className="text-danger">*</span>
              </label>
              <input
                id="manifest-url"
                type="url"
                value={config.manifestUrl}
                onChange={(event) => update("manifestUrl", event.target.value)}
                placeholder="https://notes.acme.example/manifest.webmanifest"
                spellCheck={false}
                className={fieldClass}
                data-ph-no-capture
              />
              <span className="text-[10px] leading-relaxed text-ink-muted">
                Must be HTTPS, served without redirects or credentials, return a JSON Content-Type,
                and share an origin with its <code className="font-mono">start_url</code>.
              </span>
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <label htmlFor="manifest-id" className="text-[11px] font-medium text-ink">
                Manifest ID <span className="font-normal text-ink-muted">(optional)</span>
              </label>
              <input
                id="manifest-id"
                type="url"
                value={config.manifestId}
                onChange={(event) => update("manifestId", event.target.value)}
                placeholder="https://notes.acme.example/"
                spellCheck={false}
                className={fieldClass}
                data-ph-no-capture
              />
              <span className="text-[10px] leading-relaxed text-ink-muted">
                Omit this when the manifest declares <code className="font-mono">id</code>. If it
                does not, pass the computed ID (the resolved{" "}
                <code className="font-mono">start_url</code>) or install() rejects with DataError.
              </span>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="fallback-mode" className="text-[11px] font-medium text-ink">
              Fallback for unsupported browsers
            </label>
            <select
              id="fallback-mode"
              value={config.fallback}
              onChange={(event) => update("fallback", event.target.value as FallbackMode)}
              className={selectClass}
              data-ph-no-capture
            >
              {config.mode === "current" && (
                <option value="beforeinstallprompt">beforeinstallprompt prompt</option>
              )}
              <option value="hidden">Hide the button</option>
              <option value="help-link">Show a help link</option>
            </select>
            <span className="text-[10px] leading-relaxed text-ink-muted">
              {config.mode === "current"
                ? "beforeinstallprompt installs only this page and fires once."
                : "beforeinstallprompt cannot install another app, so it is not offered here."}
            </span>
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="output-format" className="text-[11px] font-medium text-ink">
              Output format
            </label>
            <select
              id="output-format"
              value={config.outputFormat}
              onChange={(event) => update("outputFormat", event.target.value as OutputFormat)}
              className={selectClass}
              data-ph-no-capture
            >
              <option value="html">Drop-in HTML + CSS + JS</option>
              <option value="js">JavaScript module only</option>
            </select>
            <span className="text-[10px] leading-relaxed text-ink-muted">
              The JS-only option expects <code className="font-mono">#install-app</code> and{" "}
              <code className="font-mono">#install-status</code> in your markup.
            </span>
          </div>
        </div>

        {config.fallback === "help-link" && (
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="help-url" className="text-[11px] font-medium text-ink">
              Help page URL <span className="text-danger">*</span>
            </label>
            <input
              id="help-url"
              type="url"
              value={config.helpUrl}
              onChange={(event) => update("helpUrl", event.target.value)}
              placeholder="/install-help/"
              spellCheck={false}
              className={fieldClass}
              data-ph-no-capture
            />
            <span className="text-[10px] leading-relaxed text-ink-muted">
              Shown as a link only when neither{" "}
              <code className="font-mono">navigator.install()</code> nor the fallback is available.
            </span>
          </div>
        )}

        <div className="rounded-md border border-border-default bg-surface p-2.5">
          <p className="flex items-center gap-1.5 text-[11px] font-medium text-ink">
            <Code2 size={12} strokeWidth={1.75} />
            API call
          </p>
          <code className="mt-1 block break-all font-mono text-[11px] leading-relaxed text-ink-muted">
            {result.ok ? result.apiCall : "Fix the highlighted inputs to generate the call."}
          </code>
          {result.ok && (
            <p className="mt-1.5 text-[10px] leading-relaxed text-ink-muted">
              Fallback: <span className="text-ink">{result.fallbackLabel}</span>
            </p>
          )}
        </div>
      </div>

      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label
            htmlFor="tool-output"
            className="inline-flex items-center gap-1.5 font-medium text-ink"
          >
            Generated snippet
          </label>
          {result.ok && (
            <span className="font-mono text-[10px] tabular-nums">
              {result.summary.lineCount} lines · {result.summary.charCount} chars
            </span>
          )}
        </div>

        {!result.ok && (
          <div
            role="alert"
            className="flex items-start gap-1.5 rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-[11px] leading-relaxed text-danger"
          >
            <AlertTriangle size={13} strokeWidth={1.75} className="mt-0.5 shrink-0" />
            <span className="min-w-0 break-words">
              {result.issues.map((issue) => issue.message).join(" ")}
            </span>
          </div>
        )}

        {result.ok && result.warnings.length > 0 && (
          <div className="flex flex-col gap-1 rounded-md border border-accent/30 bg-accent/5 px-3 py-2 text-[11px] leading-relaxed text-ink">
            {result.warnings.map((warning) => (
              <p key={warning.message} className="flex items-start gap-1.5">
                <Info size={12} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />
                <span className="min-w-0 break-words">{warning.message}</span>
              </p>
            ))}
          </div>
        )}

        <textarea
          id="tool-output"
          readOnly
          value={result.snippet}
          spellCheck={false}
          placeholder="The generated button, styles, and script appear here..."
          className="ph-no-capture min-h-[420px] w-full flex-1 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[11px] leading-5 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          data-ph-no-capture
        />

        <div className="rounded-md border border-border-default bg-surface p-3">
          <p className="flex items-center gap-1.5 text-xs font-medium text-ink">
            <CheckCircle2 size={13} strokeWidth={1.75} className="text-accent" />
            Check before you ship
          </p>
          <ul className="mt-1.5 space-y-1.5 text-[11px] leading-relaxed text-ink-muted">
            <li className="flex gap-1.5">
              <span className="mt-1.5 block h-1 w-1 shrink-0 rounded-full bg-accent" />
              <span className="min-w-0">
                Serve the page over HTTPS from a top-level document. Call{" "}
                <code className="font-mono">install()</code> directly from the click handler so the
                call keeps transient user activation.
              </span>
            </li>
            <li className="flex gap-1.5">
              <span className="mt-1.5 block h-1 w-1 shrink-0 rounded-full bg-accent" />
              <span className="min-w-0">
                Link the manifest with{" "}
                <code className="font-mono">&lt;link rel=&quot;manifest&quot;&gt;</code> and give it
                a stable <code className="font-mono">id</code>. If you send a{" "}
                <code className="font-mono">Permissions-Policy</code> header, keep{" "}
                <code className="font-mono">web-app-installation=(self)</code>.
              </span>
            </li>
            <li className="flex gap-1.5">
              <span className="mt-1.5 block h-1 w-1 shrink-0 rounded-full bg-accent" />
              <span className="min-w-0">
                Edge and Chrome 158+ on desktop support{" "}
                <code className="font-mono">navigator.install()</code>. Safari and Firefox do not,
                so keep the fallback path. The API is experimental, and iframes or prerendered pages
                get <code className="font-mono">InvalidStateError</code>.
              </span>
            </li>
          </ul>
        </div>
      </div>
    </ToolWorkspace>
  );
}
