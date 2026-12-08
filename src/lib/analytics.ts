type EventProperties = Record<string, string | number | boolean>;

type PostHogClient = {
  capture: (event: string, properties?: EventProperties) => void;
  logger?: {
    info: (message: string, attributes?: EventProperties) => void;
  };
};

function getPostHog() {
  return (window as Window & { posthog?: PostHogClient }).posthog;
}

function capture(event: string, properties: EventProperties) {
  getPostHog()?.capture(event, properties);
}

function logInfo(message: string, attributes: EventProperties) {
  getPostHog()?.logger?.info(message, attributes);
}

export function trackToolAction(slug: string, action: "run" | "example" | "copy" | "share") {
  const properties = { tool_slug: slug, action };
  capture("tool_interaction", properties);
  logInfo("tool interaction completed", properties);
}

export function trackToolFavoriteToggled(slug: string, favorited: boolean) {
  capture("tool_favorite_toggled", { tool_slug: slug, favorited });
}

export function trackToolChainStarted(sourceSlug: string, targetSlug: string) {
  capture("tool_chain_started", { source_tool_slug: sourceSlug, target_tool_slug: targetSlug });
}

export function trackSiteSearchPerformed(resultCount: number) {
  const properties = { result_count: resultCount };
  capture("site_search_performed", properties);
  logInfo("site search completed", properties);
}
