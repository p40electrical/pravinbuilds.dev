import { AlertTriangle, CheckCircle2, FileJson, Info, ListChecks, Smartphone } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  DEFAULT_CONFIG,
  DISPLAY_MODES,
  type DisplayMode,
  generateManifest,
  type ManifestConfig,
  ORIENTATIONS,
  type Orientation,
  OUTPUT_MODES,
  type OutputMode,
  SAMPLE_CONFIG,
  STATUS_BAR_STYLES,
  type StatusBarStyle,
} from "./logic";
import { meta } from "./meta";

const fieldClass =
  "ph-no-capture w-full min-w-0 rounded-md border border-border-default bg-canvas px-2.5 py-2 text-xs text-ink placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const selectClass = `${fieldClass} pr-8`;
const monoClass = `${fieldClass} font-mono`;

function mergeSharedConfig(raw: Partial<ManifestConfig> | undefined): ManifestConfig {
  if (!raw || typeof raw !== "object") return DEFAULT_CONFIG;
  const display = DISPLAY_MODES.includes(raw.display as DisplayMode)
    ? (raw.display as DisplayMode)
    : DEFAULT_CONFIG.display;
  const orientation = ORIENTATIONS.includes(raw.orientation as Orientation)
    ? (raw.orientation as Orientation)
    : DEFAULT_CONFIG.orientation;
  const statusBarStyle = STATUS_BAR_STYLES.includes(raw.statusBarStyle as StatusBarStyle)
    ? (raw.statusBarStyle as StatusBarStyle)
    : DEFAULT_CONFIG.statusBarStyle;
  const outputMode = OUTPUT_MODES.includes(raw.outputMode as OutputMode)
    ? (raw.outputMode as OutputMode)
    : DEFAULT_CONFIG.outputMode;
  const str = (key: keyof ManifestConfig) =>
    typeof raw[key] === "string" ? (raw[key] as string) : (DEFAULT_CONFIG[key] as string);
  return {
    name: str("name"),
    shortName: str("shortName"),
    description: str("description"),
    startUrl: str("startUrl"),
    scope: str("scope"),
    display,
    orientation,
    themeColor: str("themeColor"),
    backgroundColor: str("backgroundColor"),
    lang: str("lang"),
    categories: str("categories"),
    iconBase: str("iconBase"),
    includeMaskable:
      typeof raw.includeMaskable === "boolean"
        ? raw.includeMaskable
        : DEFAULT_CONFIG.includeMaskable,
    includeAppleMeta:
      typeof raw.includeAppleMeta === "boolean"
        ? raw.includeAppleMeta
        : DEFAULT_CONFIG.includeAppleMeta,
    statusBarStyle,
    outputMode,
  };
}

const STATUS_CLASS = {
  pass: "text-success",
  warn: "text-accent",
  fail: "text-danger",
} as const;

export default function Tool() {
  const [config, setConfig] = useState<ManifestConfig>(DEFAULT_CONFIG);
  const [runError, setRunError] = useState<string | null>(null);

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      try {
        const parsed = JSON.parse(chained) as Partial<ManifestConfig>;
        setConfig((current) => mergeSharedConfig({ ...current, ...parsed }));
      } catch {
        setRunError("The chained input was not a plain JSON form configuration.");
      }
      return;
    }
    decodeStateFromHash<{ config?: Partial<ManifestConfig> }>().then((restored) => {
      if (!restored?.config) return;
      setConfig(mergeSharedConfig(restored.config));
    });
  }, []);

  const result = useMemo(() => generateManifest(config), [config]);
  const effectiveError = runError ?? (result.ok ? null : (result.issues[0]?.message ?? null));

  const update = <Key extends keyof ManifestConfig>(key: Key, value: ManifestConfig[Key]) => {
    setConfig((current) => ({ ...current, [key]: value }));
    if (runError) setRunError(null);
  };

  const outputLabel =
    config.outputMode === "head"
      ? "HTML head tags"
      : config.outputMode === "checklist"
        ? "Installability checklist"
        : config.outputMode === "bundle"
          ? "All files"
          : "manifest.webmanifest";

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Generate manifest"
      chainTargets={meta.chainTargets}
      outputText={result.output}
      error={effectiveError}
      onRun={() => {
        if (!result.ok) {
          setRunError(result.issues[0]?.message ?? "Fix the highlighted fields first.");
          return;
        }
        setRunError(null);
      }}
      onLoadExample={() => {
        setConfig(SAMPLE_CONFIG);
        setRunError(null);
      }}
      onClear={() => {
        setConfig({
          ...DEFAULT_CONFIG,
          name: "",
          shortName: "",
          description: "",
        });
        setRunError(null);
      }}
      onShareState={async () => encodeStateToHash({ config })}
    >
      <div className="ph-no-capture flex min-w-0 flex-col gap-3" data-ph-no-capture>
        <div className="flex min-h-6 items-center justify-between gap-2 text-xs text-ink-muted">
          <span className="inline-flex items-center gap-1.5 font-medium text-ink">
            <Smartphone size={13} strokeWidth={1.75} />
            App settings
          </span>
          <span className="font-mono text-[10px]">changes live</span>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="pwa-name" className="text-[11px] font-medium text-ink">
              App name <span className="text-danger">*</span>
            </label>
            <input
              id="pwa-name"
              type="text"
              value={config.name}
              maxLength={80}
              onChange={(event) => update("name", event.target.value)}
              placeholder="Acme Notes"
              className={fieldClass}
              data-ph-no-capture
            />
            <span className="text-[10px] leading-relaxed text-ink-muted">
              Shown in the install dialog and app switcher.
            </span>
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="pwa-short-name" className="text-[11px] font-medium text-ink">
              Short name
            </label>
            <input
              id="pwa-short-name"
              type="text"
              value={config.shortName}
              maxLength={30}
              onChange={(event) => update("shortName", event.target.value)}
              placeholder="Acme Notes"
              className={fieldClass}
              data-ph-no-capture
            />
            <span className="text-[10px] leading-relaxed text-ink-muted">
              Home screen label. Keep it to 12 characters or fewer.
            </span>
          </div>
          <div className="flex min-w-0 flex-col gap-1 sm:col-span-2">
            <label htmlFor="pwa-description" className="text-[11px] font-medium text-ink">
              Description
            </label>
            <input
              id="pwa-description"
              type="text"
              value={config.description}
              maxLength={300}
              onChange={(event) => update("description", event.target.value)}
              placeholder="Fast offline notes for quick capture."
              className={fieldClass}
              data-ph-no-capture
            />
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="pwa-start-url" className="text-[11px] font-medium text-ink">
              Start URL <span className="text-danger">*</span>
            </label>
            <input
              id="pwa-start-url"
              type="text"
              value={config.startUrl}
              maxLength={2048}
              spellCheck={false}
              onChange={(event) => update("startUrl", event.target.value)}
              placeholder="/"
              className={monoClass}
              data-ph-no-capture
            />
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="pwa-scope" className="text-[11px] font-medium text-ink">
              Scope
            </label>
            <input
              id="pwa-scope"
              type="text"
              value={config.scope}
              maxLength={2048}
              spellCheck={false}
              onChange={(event) => update("scope", event.target.value)}
              placeholder="/"
              className={monoClass}
              data-ph-no-capture
            />
            <span className="text-[10px] leading-relaxed text-ink-muted">
              Start URL must fall inside this path.
            </span>
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="pwa-display" className="text-[11px] font-medium text-ink">
              Display mode
            </label>
            <select
              id="pwa-display"
              value={config.display}
              onChange={(event) => update("display", event.target.value as DisplayMode)}
              className={selectClass}
              data-ph-no-capture
            >
              <option value="standalone">standalone — app window without browser UI</option>
              <option value="minimal-ui">minimal-ui — small navigation controls</option>
              <option value="fullscreen">fullscreen — hides all browser UI</option>
              <option value="browser">browser — normal tab</option>
            </select>
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="pwa-orientation" className="text-[11px] font-medium text-ink">
              Orientation
            </label>
            <select
              id="pwa-orientation"
              value={config.orientation}
              onChange={(event) => update("orientation", event.target.value as Orientation)}
              className={selectClass}
              data-ph-no-capture
            >
              {ORIENTATIONS.map((orientation) => (
                <option key={orientation} value={orientation}>
                  {orientation}
                </option>
              ))}
            </select>
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="pwa-theme-color" className="text-[11px] font-medium text-ink">
              Theme color <span className="text-danger">*</span>
            </label>
            <input
              id="pwa-theme-color"
              type="text"
              value={config.themeColor}
              maxLength={7}
              spellCheck={false}
              onChange={(event) => update("themeColor", event.target.value)}
              placeholder="#0F766E"
              className={monoClass}
              data-ph-no-capture
            />
            <span className="text-[10px] leading-relaxed text-ink-muted">
              Hex color for the title bar and task switcher.
            </span>
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="pwa-background-color" className="text-[11px] font-medium text-ink">
              Background color <span className="text-danger">*</span>
            </label>
            <input
              id="pwa-background-color"
              type="text"
              value={config.backgroundColor}
              maxLength={7}
              spellCheck={false}
              onChange={(event) => update("backgroundColor", event.target.value)}
              placeholder="#FAFAFA"
              className={monoClass}
              data-ph-no-capture
            />
            <span className="text-[10px] leading-relaxed text-ink-muted">
              Fills the splash screen before your app paints.
            </span>
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="pwa-lang" className="text-[11px] font-medium text-ink">
              Language
            </label>
            <input
              id="pwa-lang"
              type="text"
              value={config.lang}
              maxLength={20}
              spellCheck={false}
              onChange={(event) => update("lang", event.target.value)}
              placeholder="en"
              className={monoClass}
              data-ph-no-capture
            />
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="pwa-categories" className="text-[11px] font-medium text-ink">
              Categories
            </label>
            <input
              id="pwa-categories"
              type="text"
              value={config.categories}
              maxLength={200}
              onChange={(event) => update("categories", event.target.value)}
              placeholder="productivity, utilities"
              className={fieldClass}
              data-ph-no-capture
            />
            <span className="text-[10px] leading-relaxed text-ink-muted">
              Comma-separated lowercase words or hyphenated phrases.
            </span>
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="pwa-icon-base" className="text-[11px] font-medium text-ink">
              Icon folder
            </label>
            <input
              id="pwa-icon-base"
              type="text"
              value={config.iconBase}
              maxLength={200}
              spellCheck={false}
              onChange={(event) => update("iconBase", event.target.value)}
              placeholder="/icons"
              className={monoClass}
              data-ph-no-capture
            />
            <span className="text-[10px] leading-relaxed text-ink-muted">
              Generated files: icon-192.png, icon-512.png, icon-maskable-512.png,
              apple-touch-icon.png.
            </span>
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="pwa-output-mode" className="text-[11px] font-medium text-ink">
              Output
            </label>
            <select
              id="pwa-output-mode"
              value={config.outputMode}
              onChange={(event) => update("outputMode", event.target.value as OutputMode)}
              className={selectClass}
              data-ph-no-capture
            >
              <option value="manifest">manifest.webmanifest</option>
              <option value="head">HTML head tags</option>
              <option value="checklist">Installability checklist</option>
              <option value="bundle">All files</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2 rounded-md border border-border-default bg-subtle p-2.5 sm:grid-cols-2">
          <label className="flex cursor-pointer items-start gap-2 text-xs">
            <input
              type="checkbox"
              className="mt-0.5 accent-accent"
              checked={config.includeMaskable}
              onChange={(event) => update("includeMaskable", event.target.checked)}
              data-ph-no-capture
            />
            <span className="min-w-0">
              <span className="block font-medium text-ink">Include maskable icon</span>
              <span className="mt-0.5 block text-[10px] leading-relaxed text-ink-muted">
                Adds a 512px maskable entry so Android can crop the icon to its launcher shape. Keep
                the artwork inside the center 80% safe zone.
              </span>
            </span>
          </label>
          <div className="flex min-w-0 flex-col gap-2">
            <label className="flex cursor-pointer items-start gap-2 text-xs">
              <input
                type="checkbox"
                className="mt-0.5 accent-accent"
                checked={config.includeAppleMeta}
                onChange={(event) => update("includeAppleMeta", event.target.checked)}
                data-ph-no-capture
              />
              <span className="min-w-0">
                <span className="block font-medium text-ink">Include iOS Safari head tags</span>
                <span className="mt-0.5 block text-[10px] leading-relaxed text-ink-muted">
                  apple-touch-icon 180x180, standalone mode, status bar style, and title.
                </span>
              </span>
            </label>
            {config.includeAppleMeta && (
              <div className="flex min-w-0 flex-col gap-1">
                <label htmlFor="pwa-status-bar" className="text-[11px] font-medium text-ink">
                  iOS status bar style
                </label>
                <select
                  id="pwa-status-bar"
                  value={config.statusBarStyle}
                  onChange={(event) =>
                    update("statusBarStyle", event.target.value as StatusBarStyle)
                  }
                  className={selectClass}
                  data-ph-no-capture
                >
                  <option value="default">default — dark text on light background</option>
                  <option value="black">black — dark bar with light text</option>
                  <option value="black-translucent">
                    black-translucent — content under the status bar
                  </option>
                </select>
              </div>
            )}
          </div>
        </div>

        {result.icons.length > 0 && (
          <div className="rounded-md border border-border-default bg-surface p-2.5">
            <p className="flex items-center gap-1.5 text-[11px] font-medium text-ink">
              <FileJson size={12} strokeWidth={1.75} />
              Icon files to create
            </p>
            <ul className="mt-1.5 space-y-1 font-mono text-[10px] leading-relaxed text-ink-muted">
              {result.icons.map((icon) => (
                <li key={icon.path} className="break-all">
                  <span className="text-ink">{icon.path}</span> · {icon.size} · {icon.purpose}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label
            htmlFor="tool-output"
            className="inline-flex items-center gap-1.5 font-medium text-ink"
          >
            <ListChecks size={13} strokeWidth={1.75} />
            {outputLabel}
          </label>
          {result.ok && (
            <span className="font-mono text-[10px] tabular-nums">
              {result.summary.iconCount} icons · {result.summary.headTagCount} head tags ·{" "}
              {result.summary.manifestBytes} bytes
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
          value={result.output}
          spellCheck={false}
          placeholder="The manifest, head tags, or checklist appear here after you fill in the app settings."
          className="ph-no-capture min-h-[340px] w-full flex-1 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[11px] leading-5 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          data-ph-no-capture
        />

        {result.ok && result.checklist.length > 0 && (
          <div className="rounded-md border border-border-default bg-surface p-3">
            <p className="flex items-center gap-1.5 text-xs font-medium text-ink">
              <CheckCircle2 size={13} strokeWidth={1.75} className="text-accent" />
              Installability checks
            </p>
            <ul className="mt-1.5 space-y-1.5 text-[11px] leading-relaxed">
              {result.checklist.map((item) => (
                <li key={item.id} className="flex gap-1.5">
                  <span
                    className={`mt-1.5 block h-1 w-1 shrink-0 rounded-full bg-current ${STATUS_CLASS[item.status]}`}
                  />
                  <span className="min-w-0">
                    <span className="text-ink">{item.label}</span>{" "}
                    <span className={STATUS_CLASS[item.status]}>({item.status})</span>
                    <span className="block text-[10px] text-ink-muted">{item.detail}</span>
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-[10px] leading-relaxed text-ink-muted">
              The icon files must exist at those paths as real PNGs at the exact pixel sizes. The
              manifest must be served as JSON (for example{" "}
              <code className="font-mono">application/manifest+json</code>) over HTTPS.
            </p>
          </div>
        )}
      </div>
    </ToolWorkspace>
  );
}
