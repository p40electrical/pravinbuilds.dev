import { AlertTriangle, Check, Copy, Info, Link2, SlidersHorizontal } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  AI_PLATFORM_IDS,
  AI_PLATFORM_PRESETS,
  type AiPlatformId,
  buildDarkTrafficKit,
  DEFAULT_CONFIG,
  type LinkBuilderConfig,
  OUTPUT_FORMATS,
  type OutputFormat,
  SAMPLE_CONFIG,
  TAGGING_MODES,
  type TaggingMode,
} from "./logic";
import { meta } from "./meta";

const fieldClass =
  "ph-no-capture w-full rounded-md border border-border-default bg-canvas px-2.5 py-2 text-xs text-ink placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const selectClass = `${fieldClass} pr-8`;

const OUTPUT_TABS: ReadonlyArray<{ id: OutputFormat; label: string }> = [
  { id: "bundle", label: "All-in-One" },
  { id: "links", label: "Links" },
  { id: "ga4", label: "GA4" },
  { id: "posthog", label: "PostHog" },
  { id: "redirects", label: "Redirects" },
  { id: "json", label: "JSON" },
];

function mergeSharedConfig(raw: Partial<LinkBuilderConfig> | undefined): LinkBuilderConfig {
  if (!raw || typeof raw !== "object") return DEFAULT_CONFIG;
  const platforms = Array.isArray(raw.platforms)
    ? raw.platforms.filter((p): p is AiPlatformId =>
        (AI_PLATFORM_IDS as readonly string[]).includes(p),
      )
    : DEFAULT_CONFIG.platforms;
  const customSources = Array.isArray(raw.customSources)
    ? raw.customSources.filter((s): s is string => typeof s === "string")
    : DEFAULT_CONFIG.customSources;
  const taggingMode = TAGGING_MODES.includes(raw.taggingMode as TaggingMode)
    ? (raw.taggingMode as TaggingMode)
    : DEFAULT_CONFIG.taggingMode;
  const outputFormat = OUTPUT_FORMATS.includes(raw.outputFormat as OutputFormat)
    ? (raw.outputFormat as OutputFormat)
    : DEFAULT_CONFIG.outputFormat;

  return {
    baseUrl: typeof raw.baseUrl === "string" ? raw.baseUrl : DEFAULT_CONFIG.baseUrl,
    platforms: platforms.length > 0 ? platforms : DEFAULT_CONFIG.platforms,
    customSources,
    taggingMode,
    refParamName:
      typeof raw.refParamName === "string" ? raw.refParamName : DEFAULT_CONFIG.refParamName,
    utmMedium: typeof raw.utmMedium === "string" ? raw.utmMedium : DEFAULT_CONFIG.utmMedium,
    utmCampaign: typeof raw.utmCampaign === "string" ? raw.utmCampaign : DEFAULT_CONFIG.utmCampaign,
    utmContent: typeof raw.utmContent === "string" ? raw.utmContent : DEFAULT_CONFIG.utmContent,
    utmTerm: typeof raw.utmTerm === "string" ? raw.utmTerm : DEFAULT_CONFIG.utmTerm,
    redirectPrefix:
      typeof raw.redirectPrefix === "string" ? raw.redirectPrefix : DEFAULT_CONFIG.redirectPrefix,
    ga4EventName:
      typeof raw.ga4EventName === "string" ? raw.ga4EventName : DEFAULT_CONFIG.ga4EventName,
    posthogEventName:
      typeof raw.posthogEventName === "string"
        ? raw.posthogEventName
        : DEFAULT_CONFIG.posthogEventName,
    outputFormat,
    lowercaseParams:
      typeof raw.lowercaseParams === "boolean"
        ? raw.lowercaseParams
        : DEFAULT_CONFIG.lowercaseParams,
  };
}

export default function Tool() {
  const [config, setConfig] = useState<LinkBuilderConfig>(DEFAULT_CONFIG);
  const [customSourcesText, setCustomSourcesText] = useState<string>(
    DEFAULT_CONFIG.customSources.join(", "),
  );
  const [error, setError] = useState<string | null>(null);
  const [copiedLinkId, setCopiedLinkId] = useState<string | null>(null);

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      const trimmed = chained.trim();
      if (/^https?:\/\//i.test(trimmed)) {
        setConfig((current) => ({ ...current, baseUrl: trimmed }));
      }
      return;
    }
    decodeStateFromHash<{ config?: Partial<LinkBuilderConfig> }>().then((restored) => {
      if (!restored?.config) return;
      const merged = mergeSharedConfig(restored.config);
      setConfig(merged);
      setCustomSourcesText(merged.customSources.join(", "));
    });
  }, []);

  const result = useMemo(() => buildDarkTrafficKit(config), [config]);

  const update = <Key extends keyof LinkBuilderConfig>(key: Key, value: LinkBuilderConfig[Key]) => {
    setConfig((current) => ({ ...current, [key]: value }));
    if (error) setError(null);
  };

  const togglePlatform = (id: AiPlatformId) => {
    setConfig((current) => {
      const exists = current.platforms.includes(id);
      const next = exists
        ? current.platforms.filter((item) => item !== id)
        : [...current.platforms, id];
      return { ...current, platforms: next };
    });
    if (error) setError(null);
  };

  const handleCopyLink = async (id: string, url: string) => {
    await navigator.clipboard.writeText(url);
    setCopiedLinkId(id);
    setTimeout(() => setCopiedLinkId(null), 1500);
  };

  const showUtmFields = config.taggingMode === "utm" || config.taggingMode === "both";
  const showRefField = config.taggingMode === "ref" || config.taggingMode === "both";

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Build links"
      outputText={result.outputText}
      error={error}
      chainTargets={config.outputFormat === "json" ? meta.chainTargets : []}
      onRun={() => {
        if (!result.ok) {
          setError(result.issues[0]?.message ?? "Fix the highlighted inputs first.");
          return;
        }
        setError(null);
      }}
      onLoadExample={() => {
        setConfig(SAMPLE_CONFIG);
        setCustomSourcesText(SAMPLE_CONFIG.customSources.join(", "));
        setError(null);
      }}
      onClear={() => {
        setConfig(DEFAULT_CONFIG);
        setCustomSourcesText(DEFAULT_CONFIG.customSources.join(", "));
        setError(null);
      }}
      onShareState={async () => encodeStateToHash({ config })}
    >
      <div className="ph-no-capture flex min-w-0 flex-col gap-3" data-ph-no-capture>
        <div className="flex min-h-6 items-center justify-between gap-2 text-xs text-ink-muted">
          <span className="inline-flex items-center gap-1.5 font-medium text-ink">
            <SlidersHorizontal size={13} strokeWidth={1.75} />
            Destination &amp; AI platforms
          </span>
          <span className="font-mono text-[10px]">updates live</span>
        </div>

        <div className="flex min-w-0 flex-col gap-1">
          <label htmlFor="destination-url" className="text-[11px] font-medium text-ink">
            Destination URL <span className="text-danger">*</span>
          </label>
          <input
            id="destination-url"
            type="url"
            value={config.baseUrl}
            onChange={(event) => update("baseUrl", event.target.value)}
            placeholder="https://example.com/pricing"
            spellCheck={false}
            className={fieldClass}
            data-ph-no-capture
          />
          <span className="text-[10px] leading-relaxed text-ink-muted">
            Existing query parameters and <code className="font-mono">#hash</code> fragments are
            preserved.
          </span>
        </div>

        <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0">
          <legend className="mb-1 text-[11px] font-medium text-ink">
            AI surfaces to tag ({config.platforms.length} selected)
          </legend>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-2">
            {AI_PLATFORM_PRESETS.map((preset) => {
              const checked = config.platforms.includes(preset.id);
              return (
                <label
                  key={preset.id}
                  className={`flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-2 text-xs transition-colors ${
                    checked
                      ? "border-accent bg-accent/5 text-ink"
                      : "border-border-default bg-surface text-ink-muted hover:border-accent"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => togglePlatform(preset.id)}
                    className="accent-accent"
                    data-ph-no-capture
                  />
                  <span className="min-w-0 truncate font-medium text-ink">{preset.label}</span>
                </label>
              );
            })}
          </div>
        </fieldset>

        <div className="flex min-w-0 flex-col gap-1">
          <label htmlFor="custom-sources" className="text-[11px] font-medium text-ink">
            Custom AI / agent sources <span className="font-normal text-ink-muted">(optional)</span>
          </label>
          <input
            id="custom-sources"
            type="text"
            value={customSourcesText}
            onChange={(event) => {
              const text = event.target.value;
              setCustomSourcesText(text);
              update(
                "customSources",
                text
                  .split(",")
                  .map((s) => s.trim())
                  .filter(Boolean),
              );
            }}
            placeholder="cursor-docs, raycast, windsurf"
            spellCheck={false}
            className={fieldClass}
            data-ph-no-capture
          />
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="tagging-mode" className="text-[11px] font-medium text-ink">
              Tagging strategy
            </label>
            <select
              id="tagging-mode"
              value={config.taggingMode}
              onChange={(event) => update("taggingMode", event.target.value as TaggingMode)}
              className={selectClass}
              data-ph-no-capture
            >
              <option value="both">UTM + short ?ref= param</option>
              <option value="utm">Standard UTM parameters only</option>
              <option value="ref">Short ?ref= parameter only</option>
            </select>
          </div>

          {showRefField && (
            <div className="flex min-w-0 flex-col gap-1">
              <label htmlFor="ref-param" className="text-[11px] font-medium text-ink">
                Short param name
              </label>
              <input
                id="ref-param"
                type="text"
                value={config.refParamName}
                onChange={(event) => update("refParamName", event.target.value)}
                placeholder="ref"
                spellCheck={false}
                className={fieldClass}
                data-ph-no-capture
              />
            </div>
          )}
        </div>

        {showUtmFields && (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-1">
              <label htmlFor="utm-medium" className="text-[11px] font-medium text-ink">
                utm_medium <span className="text-danger">*</span>
              </label>
              <input
                id="utm-medium"
                type="text"
                value={config.utmMedium}
                onChange={(event) => update("utmMedium", event.target.value)}
                placeholder="ai-assistant"
                spellCheck={false}
                className={fieldClass}
                data-ph-no-capture
              />
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <label htmlFor="utm-campaign" className="text-[11px] font-medium text-ink">
                utm_campaign
              </label>
              <input
                id="utm-campaign"
                type="text"
                value={config.utmCampaign}
                onChange={(event) => update("utmCampaign", event.target.value)}
                placeholder="ai-citations"
                spellCheck={false}
                className={fieldClass}
                data-ph-no-capture
              />
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <label htmlFor="utm-content" className="text-[11px] font-medium text-ink">
                utm_content <span className="font-normal text-ink-muted">(optional)</span>
              </label>
              <input
                id="utm-content"
                type="text"
                value={config.utmContent}
                onChange={(event) => update("utmContent", event.target.value)}
                placeholder="pricing-callout"
                spellCheck={false}
                className={fieldClass}
                data-ph-no-capture
              />
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <label htmlFor="redirect-prefix" className="text-[11px] font-medium text-ink">
                Short redirect prefix
              </label>
              <input
                id="redirect-prefix"
                type="text"
                value={config.redirectPrefix}
                onChange={(event) => update("redirectPrefix", event.target.value)}
                placeholder="/go"
                spellCheck={false}
                className={fieldClass}
                data-ph-no-capture
              />
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="ga4-event" className="text-[11px] font-medium text-ink">
              GA4 event name
            </label>
            <input
              id="ga4-event"
              type="text"
              value={config.ga4EventName}
              onChange={(event) => update("ga4EventName", event.target.value)}
              placeholder="ai_referral_landing"
              spellCheck={false}
              className={fieldClass}
              data-ph-no-capture
            />
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="posthog-event" className="text-[11px] font-medium text-ink">
              PostHog event name
            </label>
            <input
              id="posthog-event"
              type="text"
              value={config.posthogEventName}
              onChange={(event) => update("posthogEventName", event.target.value)}
              placeholder="ai_referral_landing"
              spellCheck={false}
              className={fieldClass}
              data-ph-no-capture
            />
          </div>
        </div>

        <label className="flex cursor-pointer items-center gap-2 text-xs text-ink-muted">
          <input
            type="checkbox"
            checked={config.lowercaseParams}
            onChange={(event) => update("lowercaseParams", event.target.checked)}
            className="accent-accent"
            data-ph-no-capture
          />
          <span>Normalize UTM and short parameter values to lowercase</span>
        </label>

        {result.ok && (
          <div className="rounded-md border border-border-default bg-surface p-2.5">
            <p className="mb-2 flex items-center gap-1.5 text-[11px] font-medium text-ink">
              <Link2 size={12} strokeWidth={1.75} className="text-accent" />
              Quick-copy tracking links
            </p>
            <div className="flex flex-col gap-1.5">
              {result.links.map((link) => (
                <div
                  key={link.id}
                  className="flex items-center justify-between gap-2 rounded border border-border-default bg-canvas px-2 py-1.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-medium text-ink">{link.label}</span>
                      <span className="font-mono text-[10px] text-ink-muted">{link.shortPath}</span>
                    </div>
                    <p className="truncate font-mono text-[10px] text-ink-muted">
                      {link.taggedUrl}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopyLink(link.id, link.taggedUrl)}
                    aria-label={`Copy ${link.label} link`}
                    className="inline-flex h-7 shrink-0 items-center gap-1 rounded border border-border-default bg-surface px-2 text-[11px] font-medium text-ink transition-colors hover:border-accent"
                  >
                    {copiedLinkId === link.id ? (
                      <Check size={12} strokeWidth={1.75} className="text-success" />
                    ) : (
                      <Copy size={12} strokeWidth={1.75} />
                    )}
                    {copiedLinkId === link.id ? "Copied" : "Copy"}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label
            htmlFor="tool-output"
            className="inline-flex items-center gap-1.5 font-medium text-ink"
          >
            Generated links &amp; snippets
          </label>
          {result.ok && (
            <span className="font-mono text-[10px] tabular-nums">
              {result.summary.linkCount} links · max {result.summary.maxUrlLength} chars
            </span>
          )}
        </div>

        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Output format">
          {OUTPUT_TABS.map((tab) => {
            const active = config.outputFormat === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => update("outputFormat", tab.id)}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                  active
                    ? "border-accent bg-accent text-white"
                    : "border-border-default bg-surface text-ink-muted hover:border-accent hover:text-ink"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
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
          value={result.outputText}
          spellCheck={false}
          placeholder="Your tagged AI links, GA4 regexes, PostHog snippets, and redirect rules appear here..."
          className="ph-no-capture min-h-[420px] w-full flex-1 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[11px] leading-5 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          data-ph-no-capture
        />
      </div>
    </ToolWorkspace>
  );
}
