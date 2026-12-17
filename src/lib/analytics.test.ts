import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const initMock = vi.fn();
const captureMock = vi.fn();

vi.mock("posthog-js", () => ({
  default: {
    init: initMock,
    capture: captureMock,
  },
}));

import {
  initPrivacySafeAnalytics,
  resetAnalyticsForTests,
  trackContentToToolClick,
  trackSiteSearchOpened,
  trackSiteSearchPerformed,
  trackSiteSearchSelected,
  trackSupportLinkClicked,
  trackThemeToggled,
  trackToolAction,
  trackToolChainStarted,
  trackToolError,
  trackToolExported,
  trackToolFavoriteToggled,
  trackToolOpened,
  trackToolOptionChanged,
} from "./analytics";

describe("privacy-safe PostHog analytics", () => {
  beforeEach(() => {
    resetAnalyticsForTests();
    initMock.mockReset();
    captureMock.mockReset();
    vi.stubGlobal("window", {});
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("does nothing and drops events when PUBLIC_POSTHOG_KEY is unset", async () => {
    vi.stubEnv("PUBLIC_POSTHOG_KEY", "");

    trackToolAction("json-formatter", "run");
    await initPrivacySafeAnalytics();

    expect(initMock).not.toHaveBeenCalled();
    expect(captureMock).not.toHaveBeenCalled();
  });

  it("initializes with privacy-safe defaults and flushes queued pre-init events", async () => {
    vi.stubEnv("PUBLIC_POSTHOG_KEY", "phc_test_key");
    vi.stubEnv("PUBLIC_POSTHOG_HOST", "https://eu.i.posthog.com");

    trackToolOpened("json-formatter", { execution: "local", entrySource: "direct" });
    trackToolAction("json-formatter", "example");

    expect(captureMock).not.toHaveBeenCalled();

    await initPrivacySafeAnalytics();

    expect(initMock).toHaveBeenCalledTimes(1);
    expect(initMock).toHaveBeenCalledWith("phc_test_key", {
      api_host: "https://eu.i.posthog.com",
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

    expect(captureMock).toHaveBeenNthCalledWith(1, "tool_opened", {
      tool_slug: "json-formatter",
      execution: "local",
      entry_source: "direct",
    });
    expect(captureMock).toHaveBeenNthCalledWith(2, "tool_interaction", {
      tool_slug: "json-formatter",
      action: "example",
    });
  });

  it("bounds pre-init queue size to avoid unbounded memory growth", async () => {
    vi.stubEnv("PUBLIC_POSTHOG_KEY", "phc_test_key");

    for (let i = 0; i < 65; i++) {
      trackToolAction("json-formatter", "run");
    }

    await initPrivacySafeAnalytics();

    expect(captureMock).toHaveBeenCalledTimes(50);
  });

  it("emits metadata-only events after initialization", async () => {
    vi.stubEnv("PUBLIC_POSTHOG_KEY", "phc_test_key");
    await initPrivacySafeAnalytics();

    trackToolOpened("json-formatter", { execution: "local", entrySource: "chain" });
    trackToolAction("csv-to-sql-insert", "upload");
    trackToolAction("csv-to-sql-insert", "run", { trigger: "shortcut", hasOutput: true });
    trackToolExported("csv-to-sql-insert", "download", "sql");
    trackToolError("csv-to-sql-insert", "validation");
    trackToolOptionChanged("csv-to-sql-insert", "dialect", "postgres");
    trackToolFavoriteToggled("csv-to-sql-insert", true);
    trackToolChainStarted("csv-to-sql-insert", "json-formatter");
    trackSiteSearchOpened("shortcut");
    trackSiteSearchPerformed(4);
    trackSiteSearchSelected("tool", "json-formatter");
    trackThemeToggled("dark");
    trackContentToToolClick("blog_callout", "json-formatter");
    trackSupportLinkClicked("buy_me_a_coffee");

    expect(captureMock).toHaveBeenCalledWith("tool_opened", {
      tool_slug: "json-formatter",
      execution: "local",
      entry_source: "chain",
    });
    expect(captureMock).toHaveBeenCalledWith("tool_interaction", {
      tool_slug: "csv-to-sql-insert",
      action: "upload",
    });
    expect(captureMock).toHaveBeenCalledWith("tool_interaction", {
      tool_slug: "csv-to-sql-insert",
      action: "run",
      trigger: "shortcut",
      has_output: true,
    });
    expect(captureMock).toHaveBeenCalledWith("tool_output_exported", {
      tool_slug: "csv-to-sql-insert",
      method: "download",
      file_ext: "sql",
    });
    expect(captureMock).toHaveBeenCalledWith("tool_error_shown", {
      tool_slug: "csv-to-sql-insert",
      error_kind: "validation",
    });
    expect(captureMock).toHaveBeenCalledWith("tool_option_changed", {
      tool_slug: "csv-to-sql-insert",
      option_name: "dialect",
      option_value: "postgres",
    });
    expect(captureMock).toHaveBeenCalledWith("tool_favorite_toggled", {
      tool_slug: "csv-to-sql-insert",
      favorited: true,
    });
    expect(captureMock).toHaveBeenCalledWith("tool_chain_started", {
      source_tool_slug: "csv-to-sql-insert",
      target_tool_slug: "json-formatter",
    });
    expect(captureMock).toHaveBeenCalledWith("command_palette_opened", { trigger: "shortcut" });
    expect(captureMock).toHaveBeenCalledWith("site_search_performed", { result_count: 4 });
    expect(captureMock).toHaveBeenCalledWith("command_palette_selected", {
      section: "tool",
      target: "json-formatter",
    });
    expect(captureMock).toHaveBeenCalledWith("theme_toggled", { theme: "dark" });
    expect(captureMock).toHaveBeenCalledWith("content_to_tool_clicked", {
      source_section: "blog_callout",
      target_tool: "json-formatter",
    });
    expect(captureMock).toHaveBeenCalledWith("support_link_clicked", {
      target: "buy_me_a_coffee",
    });
  });
});
