import type { PostHog } from "posthog-js";

let posthogClient: PostHog | null = null;

export async function initPrivacySafeAnalytics() {
  if (posthogClient || typeof window === "undefined") return;
  const key = import.meta.env.PUBLIC_POSTHOG_KEY;
  if (!key) return;

  const { default: posthog } = await import("posthog-js");
  posthog.init(key, {
    api_host: import.meta.env.PUBLIC_POSTHOG_HOST || "https://us.i.posthog.com",
    autocapture: false,
    capture_pageview: true,
    disable_session_recording: false,
    session_recording: {
      maskAllInputs: true,
      maskTextSelector: ".ph-no-capture",
    },
  });
  posthogClient = posthog;
}

export function trackToolAction(slug: string, action: "run" | "example" | "copy" | "share") {
  if (!posthogClient) return;
  posthogClient.capture("tool_interaction", { tool_slug: slug, action });
}
