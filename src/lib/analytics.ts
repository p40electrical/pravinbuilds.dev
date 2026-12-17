import type { PostHog } from "posthog-js";

type EventPropertyValue = string | number | boolean;
export type EventProperties = Record<string, EventPropertyValue>;

interface QueuedEvent {
  event: string;
  properties: EventProperties;
}

const MAX_QUEUED_EVENTS = 50;

let posthogClient: PostHog | null = null;
let initPromise: Promise<void> | null = null;
const pendingEvents: QueuedEvent[] = [];

function isAnalyticsConfigured(): boolean {
  return typeof window !== "undefined" && Boolean(import.meta.env.PUBLIC_POSTHOG_KEY?.trim());
}

function capture(event: string, properties: EventProperties = {}) {
  if (!isAnalyticsConfigured()) return;

  if (posthogClient) {
    posthogClient.capture(event, properties);
    return;
  }

  if (pendingEvents.length < MAX_QUEUED_EVENTS) {
    pendingEvents.push({ event, properties });
  }
}

export async function initPrivacySafeAnalytics() {
  if (posthogClient || typeof window === "undefined") return;
  if (initPromise) return initPromise;

  const key = import.meta.env.PUBLIC_POSTHOG_KEY?.trim();
  if (!key) return;

  initPromise = (async () => {
    try {
      const { default: posthog } = await import("posthog-js");
      posthog.init(key, {
        api_host: import.meta.env.PUBLIC_POSTHOG_HOST?.trim() || "https://us.i.posthog.com",
        person_profiles: "identified_only",
        autocapture: false,
        capture_pageview: true,
        capture_pageleave: true,
        capture_performance: { web_vitals: true },
        capture_exceptions: true,
        respect_dnt: true,
        disable_session_recording: false,
        session_recording: {
          maskAllInputs: true,
          maskTextSelector: ".ph-no-capture, [data-ph-no-capture]",
        },
      });
      posthogClient = posthog;

      while (pendingEvents.length > 0) {
        const next = pendingEvents.shift();
        if (next) posthogClient.capture(next.event, next.properties);
      }
    } catch {
      pendingEvents.length = 0;
    } finally {
      initPromise = null;
    }
  })();

  return initPromise;
}

export function trackToolOpened(
  slug: string,
  options: {
    execution: "local" | "server-assisted";
    entrySource: "direct" | "shared_hash" | "chain" | "embed";
  },
) {
  capture("tool_opened", {
    tool_slug: slug,
    execution: options.execution,
    entry_source: options.entrySource,
  });
}

export function trackToolAction(
  slug: string,
  action: "run" | "example" | "copy" | "share" | "clear" | "upload",
  options?: { trigger?: "button" | "shortcut"; hasOutput?: boolean },
) {
  const properties: EventProperties = { tool_slug: slug, action };
  if (options?.trigger) properties.trigger = options.trigger;
  if (options?.hasOutput !== undefined) properties.has_output = options.hasOutput;
  capture("tool_interaction", properties);
}

export function trackToolExported(
  slug: string,
  method: "copy" | "download" | "share_hash",
  fileExt?: string,
) {
  const properties: EventProperties = { tool_slug: slug, method };
  if (fileExt) properties.file_ext = fileExt;
  capture("tool_output_exported", properties);
}

export function trackToolError(slug: string, errorKind: string) {
  capture("tool_error_shown", { tool_slug: slug, error_kind: errorKind });
}

export function trackToolOptionChanged(
  slug: string,
  optionName: string,
  optionValue: string | boolean,
) {
  capture("tool_option_changed", {
    tool_slug: slug,
    option_name: optionName,
    option_value: optionValue,
  });
}

export function trackToolFavoriteToggled(slug: string, favorited: boolean) {
  capture("tool_favorite_toggled", { tool_slug: slug, favorited });
}

export function trackToolChainStarted(sourceSlug: string, targetSlug: string) {
  capture("tool_chain_started", {
    source_tool_slug: sourceSlug,
    target_tool_slug: targetSlug,
  });
}

export function trackSiteSearchOpened(trigger: "button" | "shortcut") {
  capture("command_palette_opened", { trigger });
}

export function trackSiteSearchPerformed(resultCount: number) {
  capture("site_search_performed", { result_count: resultCount });
}

export function trackSiteSearchSelected(
  section: "pinned" | "recent" | "tool" | "blog" | "journey" | "pagefind",
  target: string,
) {
  capture("command_palette_selected", { section, target });
}

export function trackThemeToggled(theme: "light" | "dark") {
  capture("theme_toggled", { theme });
}

export function trackContentToToolClick(
  sourceSection: "blog_callout" | "companion_guide" | "related_tools",
  targetTool: string,
) {
  capture("content_to_tool_clicked", {
    source_section: sourceSection,
    target_tool: targetTool,
  });
}

export function trackSupportLinkClicked(target: "buy_me_a_coffee") {
  capture("support_link_clicked", { target });
}

export function resetAnalyticsForTests() {
  posthogClient = null;
  initPromise = null;
  pendingEvents.length = 0;
}
