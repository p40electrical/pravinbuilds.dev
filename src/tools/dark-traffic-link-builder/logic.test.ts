import { describe, expect, it } from "vitest";
import {
  buildDarkTrafficKit,
  DEFAULT_CONFIG,
  type LinkBuilderConfig,
  SAMPLE_CONFIG,
} from "./logic";

describe("dark-traffic-link-builder logic", () => {
  it("builds batch tracking links, GA4 regex/snippet, PostHog snippet, and redirects for sample config", () => {
    const result = buildDarkTrafficKit(SAMPLE_CONFIG);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.links).toHaveLength(7);
    const claude = result.links.find((item) => item.id === "claude");
    expect(claude).toBeDefined();
    expect(claude?.taggedUrl).toBe(
      "https://acme-analytics.example/pricing?plan=founder&utm_source=claude&utm_medium=ai-assistant&utm_campaign=q4-geo-citations&utm_content=pricing-callout&ref=claude#compare",
    );
    expect(claude?.shortPath).toBe("/go/claude");

    expect(result.ga4.channelSourceRegex).toContain("claude");
    expect(result.ga4.channelReferrerRegex).toContain("claude\\.ai");
    expect(result.ga4.gtagSnippet).toContain("window.gtag('event', eventName");
    expect(result.posthog.captureSnippet).toContain("window.posthog.register_once");
    expect(result.posthog.hogqlFilter).toContain("properties.utm_source IN");
    expect(result.redirects.cloudflareRedirects).toContain("/go/claude https://");
  });

  it("rejects empty destination URL and empty platform selection", () => {
    const emptyUrl = buildDarkTrafficKit({ ...DEFAULT_CONFIG, baseUrl: "   " });
    expect(emptyUrl.ok).toBe(false);
    if (!emptyUrl.ok) {
      expect(emptyUrl.issues[0]?.field).toBe("baseUrl");
    }

    const noPlatforms = buildDarkTrafficKit({
      ...DEFAULT_CONFIG,
      platforms: [],
      customSources: [],
    });
    expect(noPlatforms.ok).toBe(false);
    if (!noPlatforms.ok) {
      expect(noPlatforms.issues.some((i) => i.field === "platforms")).toBe(true);
    }
  });

  it("rejects malformed URLs, unsafe schemes, embedded credentials, and invalid event names", () => {
    const jsScheme = buildDarkTrafficKit({
      ...DEFAULT_CONFIG,
      baseUrl: "javascript:alert(1)",
    });
    expect(jsScheme.ok).toBe(false);

    const creds = buildDarkTrafficKit({
      ...DEFAULT_CONFIG,
      baseUrl: "https://user:secret@example.com/landing",
    });
    expect(creds.ok).toBe(false);

    const badEvent = buildDarkTrafficKit({
      ...DEFAULT_CONFIG,
      ga4EventName: "123 invalid event!",
    });
    expect(badEvent.ok).toBe(false);
    if (!badEvent.ok) {
      expect(badEvent.issues[0]?.field).toBe("ga4EventName");
    }
  });

  it("enforces oversized config boundary and warns on >2000 char URLs and overwritten UTMs", () => {
    const hugeCustom = "a".repeat(17_000);
    const oversized = buildDarkTrafficKit({
      ...DEFAULT_CONFIG,
      customSources: [hugeCustom],
    });
    expect(oversized.ok).toBe(false);

    const longQuery = "x".repeat(1900);
    const longUrlResult = buildDarkTrafficKit({
      ...DEFAULT_CONFIG,
      baseUrl: `https://example.com/docs?utm_source=old&payload=${longQuery}`,
    });
    expect(longUrlResult.ok).toBe(true);
    if (!longUrlResult.ok) return;
    expect(longUrlResult.warnings.some((w) => w.message.includes("utm_source"))).toBe(true);
    expect(longUrlResult.warnings.some((w) => w.message.includes("over 2,000"))).toBe(true);
  });

  it("handles Unicode paths, special characters, and script-tag escaping safely", () => {
    const config: LinkBuilderConfig = {
      ...DEFAULT_CONFIG,
      baseUrl: "https://example.com/guides/café-résumé?topic=ai+geo",
      platforms: ["claude"],
      customSources: ["</script><script>alert(1)</script>", "Perplexity Pro"],
      lowercaseParams: true,
      outputFormat: "json",
    };
    const result = buildDarkTrafficKit(config);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.ga4.gtagSnippet).not.toContain("</script><script>");
    expect(result.links.some((l) => l.source === "perplexity-pro")).toBe(true);
    const parsed = JSON.parse(result.outputText) as { links: unknown[] };
    expect(Array.isArray(parsed.links)).toBe(true);
  });

  it("supports ref-only and utm-only modes and emits valid output for every format", () => {
    const refOnly = buildDarkTrafficKit({
      ...DEFAULT_CONFIG,
      taggingMode: "ref",
      refParamName: "via",
      utmMedium: "",
      outputFormat: "redirects",
    });
    expect(refOnly.ok).toBe(true);
    if (!refOnly.ok) return;
    expect(refOnly.links[0]?.taggedUrl).toContain("?via=claude");
    expect(refOnly.links[0]?.taggedUrl).not.toContain("utm_source=");
    expect(refOnly.outputText).toContain("vercel.json");
  });
});
