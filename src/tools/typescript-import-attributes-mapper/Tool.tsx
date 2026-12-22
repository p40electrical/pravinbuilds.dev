import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  FileCode2,
  FileJson,
  Info,
  Layers,
  ShieldAlert,
  Terminal,
  XCircle,
} from "lucide-react";
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  ATTRIBUTE_IDS,
  type AttributeId,
  appendMapper,
  applyPreset,
  formatIssueLocation,
  type GeneratorConfig,
  generateBundle,
  KNOWN_MAPPERS,
  MAX_MAPPERS_CHARS,
  MODULE_SETTINGS,
  type ModuleSetting,
  type ParseIssue,
  PRESET_IDS,
  PRESETS,
  type PresetId,
  SAMPLE_CONFIG,
  TARGET_SETTINGS,
  type TargetSetting,
} from "./logic";
import { meta } from "./meta";

const SHARE_HASH_LIMIT = 12_000;

const fieldClass =
  "ph-no-capture w-full rounded-md border border-border-default bg-canvas px-2.5 py-2 text-xs text-ink placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const selectClass = `${fieldClass} pr-8`;
const copyButtonClass =
  "inline-flex h-7 shrink-0 items-center gap-1 rounded border border-border-default bg-canvas px-2 text-[11px] font-medium text-ink transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

const ATTRIBUTE_INFO: Record<AttributeId, { label: string; syntax: string; tsType: string }> = {
  css: { label: "CSS stylesheet", syntax: 'with { type: "css" }', tsType: "CSSStyleSheet" },
  text: { label: "Text", syntax: 'with { type: "text" }', tsType: "string" },
  bytes: { label: "Bytes", syntax: 'with { type: "bytes" }', tsType: "Uint8Array" },
};

function mergeSharedConfig(raw: unknown): GeneratorConfig {
  const fallback = applyPreset("browser");
  if (!raw || typeof raw !== "object") return fallback;
  const value = raw as Partial<GeneratorConfig> & {
    attributes?: Partial<Record<AttributeId, boolean>>;
  };
  const preset = PRESET_IDS.includes(value.preset as PresetId)
    ? (value.preset as PresetId)
    : fallback.preset;
  const defaults = applyPreset(preset);
  const attributes: Partial<Record<AttributeId, boolean>> =
    value.attributes && typeof value.attributes === "object"
      ? (value.attributes as Partial<Record<AttributeId, boolean>>)
      : {};
  return {
    preset,
    attributes: {
      css: typeof attributes.css === "boolean" ? attributes.css : defaults.attributes.css,
      text: typeof attributes.text === "boolean" ? attributes.text : defaults.attributes.text,
      bytes: typeof attributes.bytes === "boolean" ? attributes.bytes : defaults.attributes.bytes,
    },
    sourceImports:
      typeof value.sourceImports === "boolean" ? value.sourceImports : defaults.sourceImports,
    domLib: typeof value.domLib === "boolean" ? value.domLib : defaults.domLib,
    module: MODULE_SETTINGS.includes(value.module as ModuleSetting)
      ? (value.module as ModuleSetting)
      : defaults.module,
    target: TARGET_SETTINGS.includes(value.target as TargetSetting)
      ? (value.target as TargetSetting)
      : defaults.target,
    mappersText:
      typeof value.mappersText === "string"
        ? value.mappersText.slice(0, MAX_MAPPERS_CHARS)
        : defaults.mappersText,
  };
}

function IssueIcon({ issue }: { issue: ParseIssue }) {
  if (issue.severity === "error") {
    return <XCircle size={14} strokeWidth={1.75} className="mt-0.5 shrink-0 text-danger" />;
  }
  if (issue.severity === "warning") {
    return <AlertTriangle size={14} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />;
  }
  return <Info size={14} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />;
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
        <span className="flex items-center gap-1.5 text-xs font-medium text-ink">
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
      <pre className="max-h-60 min-w-0 overflow-auto rounded border border-border-default bg-subtle p-2.5 font-mono text-[11px] leading-5 text-ink">
        {text}
      </pre>
    </div>
  );
}

export default function Tool() {
  const [config, setConfig] = useState<GeneratorConfig>(() => applyPreset("browser"));
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    decodeStateFromHash<{ config?: Partial<GeneratorConfig> }>().then((restored) => {
      if (restored?.config) setConfig(mergeSharedConfig(restored.config));
    });
  }, []);

  const result = useMemo(() => generateBundle(config), [config]);
  const mapperErrors = result.errors.filter((issue) => issue.field === "mappers");
  const firstError = result.errors[0] ?? null;
  const inlineError = firstError ? `${formatIssueLocation(firstError)}${firstError.message}` : null;

  const update = <Key extends keyof GeneratorConfig>(key: Key, value: GeneratorConfig[Key]) => {
    setConfig((current) => ({ ...current, [key]: value }));
  };

  const toggleAttribute = (id: AttributeId) => {
    setConfig((current) => ({
      ...current,
      attributes: { ...current.attributes, [id]: !current.attributes[id] },
    }));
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

  const sharePayload = { config };
  const canShare = JSON.stringify(sharePayload).length <= SHARE_HASH_LIMIT;

  const verdictTone = result.ok
    ? result.warnings.length > 0
      ? "border-border-default bg-subtle text-ink"
      : "border-success/30 bg-success/10 text-success"
    : "border-danger/30 bg-danger/10 text-danger";
  const verdictTitle = result.ok
    ? result.warnings.length > 0
      ? "Ready with notes"
      : "Ready"
    : "Needs fixes";
  const verdictMessage = result.ok
    ? `${result.stats.declarations} declaration${result.stats.declarations === 1 ? "" : "s"}, ${result.stats.mappers} content mapper${result.stats.mappers === 1 ? "" : "s"}, ${result.stats.notes} note${result.stats.notes === 1 ? "" : "s"}.`
    : `${result.errors.length} error${result.errors.length === 1 ? "" : "s"} must be fixed before the bundle can be copied.`;

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Show full bundle"
      outputText={result.report}
      error={inlineError}
      onRun={() => {
        document.getElementById("tool-output")?.focus();
      }}
      onLoadExample={() => {
        setConfig({
          ...SAMPLE_CONFIG,
          attributes: { ...SAMPLE_CONFIG.attributes },
        });
        setCopiedKey(null);
      }}
      onClear={() => {
        setConfig(applyPreset("browser"));
        setCopiedKey(null);
      }}
      onShareState={canShare ? async () => encodeStateToHash(sharePayload) : undefined}
    >
      <div className="flex min-w-0 flex-col gap-4">
        <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
          <legend className="mb-1 flex items-center gap-1.5 text-xs font-medium text-ink">
            <Layers size={14} strokeWidth={1.75} className="text-accent" />
            Preset
          </legend>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {PRESETS.map((preset) => {
              const active = config.preset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setConfig(applyPreset(preset.id));
                    setCopiedKey(null);
                  }}
                  className={`flex min-w-0 flex-col gap-0.5 rounded-md border px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                    active
                      ? "border-accent bg-accent/5"
                      : "border-border-default bg-surface hover:border-accent"
                  }`}
                >
                  <span className="text-xs font-semibold text-ink">{preset.label}</span>
                  <span className="text-[10px] leading-relaxed text-ink-muted">
                    {preset.summary}
                  </span>
                </button>
              );
            })}
          </div>
        </fieldset>

        <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
          <legend className="mb-1 flex items-center gap-1.5 text-xs font-medium text-ink">
            <FileCode2 size={14} strokeWidth={1.75} className="text-accent" />
            Ambient declarations (global .d.ts)
          </legend>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {ATTRIBUTE_IDS.map((id) => {
              const info = ATTRIBUTE_INFO[id];
              const checked = config.attributes[id];
              return (
                <label
                  key={id}
                  className={`flex min-w-0 cursor-pointer items-start gap-2 rounded-md border p-2.5 text-xs transition-colors ${
                    checked
                      ? "border-accent bg-accent/5"
                      : "border-border-default bg-surface hover:border-accent"
                  }`}
                >
                  <input
                    type="checkbox"
                    className="mt-0.5 shrink-0 accent-accent"
                    checked={checked}
                    onChange={() => toggleAttribute(id)}
                  />
                  <span className="min-w-0">
                    <span className="block font-medium text-ink">{info.label}</span>
                    <span className="mt-0.5 block break-all font-mono text-[10px] text-ink-muted">
                      {info.syntax} → {info.tsType}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>

          <div className="flex flex-col gap-2 rounded-md border border-border-default bg-surface p-2.5">
            <label className="flex min-w-0 cursor-pointer items-start gap-2 text-xs">
              <input
                type="checkbox"
                className="mt-0.5 shrink-0 accent-accent"
                checked={config.sourceImports}
                onChange={(event) => update("sourceImports", event.target.checked)}
              />
              <span className="min-w-0">
                <span className="block font-medium text-ink">Wasm source-phase imports</span>
                <span className="mt-0.5 block text-[10px] leading-relaxed text-ink-muted">
                  No ambient declaration is needed for{" "}
                  <code className="font-mono">import source x from "./x.wasm"</code>. TypeScript
                  types it as <code className="font-mono">AbstractModuleSource</code> (
                  <code className="font-mono">WebAssembly.Module</code> for Wasm) and requires
                  esnext in lib or target (TS2318).
                </span>
              </span>
            </label>
            <label className="flex min-w-0 cursor-pointer items-start gap-2 text-xs">
              <input
                type="checkbox"
                className="mt-0.5 shrink-0 accent-accent"
                checked={config.domLib}
                onChange={(event) => update("domLib", event.target.checked)}
              />
              <span className="min-w-0">
                <span className="block font-medium text-ink">
                  DOM lib (<code className="font-mono">dom</code>,{" "}
                  <code className="font-mono">dom.iterable</code>)
                </span>
                <span className="mt-0.5 block text-[10px] leading-relaxed text-ink-muted">
                  Required for <code className="font-mono">CSSStyleSheet</code> from{" "}
                  <code className="font-mono">lib.dom.d.ts</code>.
                </span>
              </span>
            </label>
          </div>
        </fieldset>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="module-setting" className="text-[11px] font-medium text-ink">
              tsconfig module
            </label>
            <select
              id="module-setting"
              value={config.module}
              onChange={(event) => update("module", event.target.value as ModuleSetting)}
              className={selectClass}
              data-ph-no-capture
            >
              {MODULE_SETTINGS.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
            <span className="text-[10px] leading-relaxed text-ink-muted">
              Import attributes need an explicit ESM value; leaving module unset gives TS2823, and a
              CommonJS file gives TS2856.
            </span>
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="target-setting" className="text-[11px] font-medium text-ink">
              tsconfig target
            </label>
            <select
              id="target-setting"
              value={config.target}
              onChange={(event) => update("target", event.target.value as TargetSetting)}
              className={selectClass}
              data-ph-no-capture
            >
              {TARGET_SETTINGS.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
            <span className="text-[10px] leading-relaxed text-ink-muted">
              Source-phase imports add <code className="font-mono">esnext.modulesource</code> unless
              target is <code className="font-mono">esnext</code> (the default target es2026 is not
              enough).
            </span>
          </div>
        </div>

        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
            <label htmlFor="mappers-input" className="font-medium text-ink">
              Content mappers (tsconfig top-level contentMappers)
            </label>
            <span className="font-mono text-[11px] tabular-nums">
              {result.mappers.length} parsed · {mapperErrors.length} errors
            </span>
          </div>
          <textarea
            id="mappers-input"
            value={config.mappersText}
            maxLength={MAX_MAPPERS_CHARS}
            onChange={(event) => update("mappersText", event.target.value)}
            spellCheck={false}
            autoComplete="off"
            placeholder={
              '@vue/content-mapper .vue {"target":3.5}\ncss-modules-content-mapper .module.css'
            }
            className="ph-no-capture min-h-[130px] w-full min-w-0 resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            data-ph-no-capture
          />
          {mapperErrors.length > 0 && (
            <ul
              className="ph-no-capture flex min-w-0 flex-col gap-1 rounded-md border border-danger/30 bg-danger/10 px-2.5 py-2 font-mono text-[11px] leading-relaxed text-danger"
              data-ph-no-capture
            >
              {mapperErrors.slice(0, 3).map((issue) => (
                <li key={`${issue.line}-${issue.column}-${issue.message}`} className="break-words">
                  {formatIssueLocation(issue)}
                  {issue.message}
                </li>
              ))}
            </ul>
          )}
          <p className="text-[11px] leading-relaxed text-ink-muted">
            One mapper per line:{" "}
            <span className="font-mono">package [extensions...] [options JSON]</span>. Lines
            starting with <span className="font-mono">#</span> are comments. Omit extensions to use
            the mapper package defaults. Options must be one JSON object.
          </p>
          <div className="flex min-w-0 flex-col gap-1.5 rounded-md border border-border-default bg-surface p-2.5">
            <span className="text-[10px] uppercase tracking-wide text-ink-muted">
              Add a known mapper line
            </span>
            <div className="flex flex-wrap gap-1.5">
              {KNOWN_MAPPERS.map((mapper) => {
                const present = config.mappersText
                  .split(/\r?\n/)
                  .some((line) => line.trim().startsWith(mapper.package));
                return (
                  <button
                    key={mapper.package}
                    type="button"
                    disabled={present}
                    onClick={() =>
                      update("mappersText", appendMapper(config.mappersText, mapper.package))
                    }
                    title={mapper.package}
                    className="inline-flex h-7 items-center rounded border border-border-default bg-canvas px-2 text-[11px] font-medium text-ink transition-colors hover:border-accent disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    {mapper.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      <div className="flex min-w-0 flex-col gap-3">
        <div
          className={`flex min-w-0 items-start gap-2 rounded-md border px-3 py-2.5 ${verdictTone}`}
        >
          {result.ok ? (
            result.warnings.length > 0 ? (
              <AlertTriangle size={16} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />
            ) : (
              <CheckCircle2 size={16} strokeWidth={1.75} className="mt-0.5 shrink-0" />
            )
          ) : (
            <ShieldAlert size={16} strokeWidth={1.75} className="mt-0.5 shrink-0" />
          )}
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold">{verdictTitle}</p>
            <p className="mt-0.5 break-words text-[11px] leading-relaxed">{verdictMessage}</p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[
            { label: "Declarations", value: result.stats.declarations },
            { label: "Mappers", value: result.stats.mappers },
            { label: "Errors", value: result.stats.errors },
            { label: "Notes", value: result.stats.notes },
          ].map((stat) => (
            <div
              key={stat.label}
              className="min-w-0 rounded border border-border-default bg-subtle px-2.5 py-1.5"
            >
              <p className="text-[10px] uppercase tracking-wide text-ink-muted">{stat.label}</p>
              <p className="font-mono text-base tabular-nums text-ink">{stat.value}</p>
            </div>
          ))}
        </div>

        {result.errors.length > 0 && (
          <ul className="ph-no-capture flex min-w-0 flex-col gap-2" data-ph-no-capture>
            {result.errors.map((issue) => (
              <li
                key={`${issue.line ?? 0}-${issue.column ?? 0}-${issue.code}-${issue.message}`}
                className="flex min-w-0 items-start gap-2 rounded-md border border-danger/30 bg-danger/10 px-2.5 py-2"
              >
                <IssueIcon issue={issue} />
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-medium text-ink">
                    {issue.line !== undefined && (
                      <span className="rounded border border-border-default bg-surface px-1 font-mono text-[10px] font-normal text-ink-muted">
                        L{issue.line}
                        {issue.column !== undefined ? `:${issue.column}` : ""}
                      </span>
                    )}
                    <span className="break-words">{issue.message}</span>
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}

        <CopySection
          label="src/import-attributes.d.ts"
          icon={<FileCode2 size={14} strokeWidth={1.75} className="text-accent" />}
          text={result.declarationsText}
          copyKey="declarations"
          copiedKey={copiedKey}
          onCopy={handleCopy}
        />
        <CopySection
          label="tsconfig.json"
          icon={<FileJson size={14} strokeWidth={1.75} className="text-accent" />}
          text={result.tsconfigText}
          copyKey="tsconfig"
          copiedKey={copiedKey}
          onCopy={handleCopy}
        />
        <CopySection
          label="tsc commands"
          icon={<Terminal size={14} strokeWidth={1.75} className="text-accent" />}
          text={result.commandsText}
          copyKey="commands"
          copiedKey={copiedKey}
          onCopy={handleCopy}
        />

        {result.warnings.length > 0 && (
          <div className="flex min-w-0 flex-col gap-2">
            <div className="flex min-h-6 items-center justify-between gap-2 text-xs text-ink-muted">
              <span className="font-medium text-ink">Checks and notes</span>
              <span className="font-mono text-[11px] tabular-nums">{result.warnings.length}</span>
            </div>
            <ul
              className="ph-no-capture flex max-h-[360px] min-w-0 flex-col gap-2 overflow-y-auto pr-1"
              data-ph-no-capture
            >
              {result.warnings.map((issue) => (
                <li
                  key={`${issue.code}-${issue.line ?? 0}-${issue.message}`}
                  className="flex min-w-0 items-start gap-2 rounded-md border border-border-default bg-subtle px-2.5 py-2"
                >
                  <IssueIcon issue={issue} />
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] font-medium uppercase tracking-wide text-ink-muted">
                      <span>{issue.severity}</span>
                      {issue.line !== undefined && (
                        <span className="font-mono normal-case">L{issue.line}</span>
                      )}
                    </p>
                    <p className="mt-0.5 break-words text-[11px] leading-relaxed text-ink">
                      {issue.message}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label
            htmlFor="tool-output"
            className="inline-flex items-center gap-1.5 font-medium text-ink"
          >
            <Code2 size={14} strokeWidth={1.75} className="text-accent" />
            Full bundle (declarations, tsconfig, commands, notes)
          </label>
          <span className="font-mono text-[10px] tabular-nums">
            {result.stats.lines} lines · {result.stats.chars} chars
          </span>
        </div>
        <textarea
          id="tool-output"
          readOnly
          value={result.report}
          spellCheck={false}
          placeholder="The generated .d.ts declarations, tsconfig.json, tsc commands, and checks appear here."
          className="ph-no-capture min-h-[340px] w-full min-w-0 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          data-ph-no-capture
        />
      </div>
    </ToolWorkspace>
  );
}
