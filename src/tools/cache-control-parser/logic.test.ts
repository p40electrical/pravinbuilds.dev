import { describe, expect, it } from "vitest";
import {
  HEADER_PRESETS,
  SAMPLE_AGE_SECONDS,
  SAMPLE_HEADER,
  analyzeCacheControl,
  buildReport,
  describeDirective,
  humanizeSeconds,
  parseCacheControl,
} from "./logic";

describe("cache-control-parser logic", () => {
  it("parses a realistic header into ordered directives with seconds", () => {
    const parsed = parseCacheControl(SAMPLE_HEADER);

    expect(parsed.ok).toBe(true);
    expect(parsed.issues).toEqual([]);
    expect(parsed.directives.map((directive) => directive.name)).toEqual([
      "public",
      "max-age",
      "s-maxage",
      "stale-while-revalidate",
      "stale-if-error",
    ]);
    expect(parsed.directives[1].seconds).toBe(300);
    expect(parsed.directives[3].seconds).toBe(600);
    expect(parsed.directives.every((directive) => directive.known)).toBe(true);
  });

  it("handles empty, whitespace, and comma-only headers without throwing", () => {
    for (const header of ["", "   ", "\n\t"]) {
      const parsed = parseCacheControl(header);
      expect(parsed.directives).toEqual([]);
      expect(parsed.ok).toBe(true);
      expect(parsed.issues[0].code).toBe("empty");
    }

    const commas = parseCacheControl(", ,");
    expect(commas.directives).toEqual([]);
    expect(commas.ok).toBe(false);
    expect(commas.issues.some((issue) => issue.code === "no-directives")).toBe(true);

    const analysis = analyzeCacheControl({ header: "" });
    expect(analysis.summary).toContain("no explicit lifetime");
    expect(JSON.parse(buildReport(analysis)).directives).toEqual([]);
  });

  it("reports malformed directives: bad tokens, missing values, and non-numeric seconds", () => {
    const parsed = parseCacheControl("max-age=abc, s-maxage=, public=1, bad name=2, no-cache");

    expect(parsed.ok).toBe(false);
    const codes = parsed.issues.map((issue) => issue.code);
    expect(codes).toContain("invalid-delta-seconds");
    expect(codes).toContain("empty-value");
    expect(codes).toContain("unexpected-value");
    expect(codes).toContain("invalid-name");

    const missing = parseCacheControl("max-age");
    expect(missing.ok).toBe(false);
    expect(missing.issues.some((issue) => issue.code === "missing-value")).toBe(true);

    const negative = parseCacheControl("max-age=-1");
    expect(negative.ok).toBe(false);
    expect(negative.directives[0].seconds).toBeNull();
  });

  it("flags duplicates, unknown extensions, and oversized delta-seconds", () => {
    const parsed = parseCacheControl("max-age=60, MAX-AGE=600, x-custom=edge, max-age=7");

    expect(parsed.directives[0].name).toBe("max-age");
    expect(parsed.directives[1].name).toBe("max-age");
    expect(parsed.directives[1].duplicate).toBe(true);
    expect(parsed.directives[2].known).toBe(false);
    expect(parsed.issues.filter((issue) => issue.code === "duplicate-directive")).toHaveLength(2);
    expect(parsed.issues.some((issue) => issue.code === "unknown-directive")).toBe(true);

    const huge = parseCacheControl("max-age=9999999999");
    expect(huge.issues.some((issue) => issue.code === "delta-seconds-overflow")).toBe(true);
  });

  it("keeps quoted field lists together and normalizes them back", () => {
    const parsed = parseCacheControl('private="set-cookie, authorization", max-age=0');
    expect(parsed.ok).toBe(true);
    expect(parsed.directives[0].value).toBe("set-cookie, authorization");
    expect(parsed.directives[0].quoted).toBe(true);

    const analysis = analyzeCacheControl({
      header: 'private="set-cookie, authorization", max-age=0',
    });
    expect(analysis.normalizedHeader).toBe('private="set-cookie, authorization", max-age=0');
    expect(analysis.freshness.storedInSharedCache).toBe(false);

    const unbalanced = parseCacheControl('private="set-cookie, max-age=60');
    expect(unbalanced.issues.some((issue) => issue.code === "unbalanced-quote")).toBe(true);
  });

  it("computes browser and shared lifetimes with Age subtracted", () => {
    const analysis = analyzeCacheControl({ header: SAMPLE_HEADER, ageSeconds: SAMPLE_AGE_SECONDS });

    expect(analysis.freshness.maxAgeSeconds).toBe(300);
    expect(analysis.freshness.sMaxAgeSeconds).toBe(3600);
    expect(analysis.freshness.browserLifetimeSeconds).toBe(300);
    expect(analysis.freshness.sharedLifetimeSeconds).toBe(3600);
    expect(analysis.freshness.sharedRemainingSeconds).toBe(3480);
    expect(analysis.freshness.browserRemainingSeconds).toBe(180);
    expect(analysis.freshness.storedInSharedCache).toBe(true);
    expect(analysis.summary).toContain("5 min");
    expect(analysis.summary).toContain("1 h");
    expect(analysis.summary).toContain("stale");

    const staleOnArrival = analyzeCacheControl({
      header: "public, max-age=60, s-maxage=300",
      ageSeconds: 900,
    });
    expect(staleOnArrival.freshness.sharedRemainingSeconds).toBe(0);
    expect(staleOnArrival.issues.some((issue) => issue.code === "stale-on-arrival")).toBe(true);
  });

  it("applies RFC 9111 precedence across no-store, no-cache, private, and immutable", () => {
    const noStore = analyzeCacheControl({ header: "no-store, max-age=3600, public" });
    expect(noStore.freshness.storedInBrowser).toBe(false);
    expect(noStore.freshness.storedInSharedCache).toBe(false);
    expect(noStore.summary).toContain("No cache may store");
    expect(noStore.notes.join(" ")).toContain("no-store wins");

    const noCache = analyzeCacheControl({ header: "no-cache, max-age=600" });
    expect(noCache.freshness.storedInBrowser).toBe(true);
    expect(noCache.freshness.alwaysRevalidateInBrowser).toBe(true);
    expect(noCache.notes.join(" ")).toContain("still allows storage");

    const contradiction = analyzeCacheControl({ header: "no-cache, immutable, max-age=600" });
    expect(contradiction.ok).toBe(false);
    expect(contradiction.issues.some((issue) => issue.code === "immutable-with-no-cache")).toBe(
      true,
    );

    const both = analyzeCacheControl({ header: "public, private" });
    expect(both.ok).toBe(false);

    const privateWithEdge = analyzeCacheControl({ header: "private, s-maxage=3600" });
    expect(privateWithEdge.freshness.storedInSharedCache).toBe(false);
    expect(privateWithEdge.issues.some((issue) => issue.code === "private-with-s-maxage")).toBe(
      true,
    );

    const noMaxAge = analyzeCacheControl({ header: "public, s-maxage=3600" });
    expect(noMaxAge.freshness.heuristicFreshness).toBe(true);
    expect(noMaxAge.issues.some((issue) => issue.code === "s-maxage-without-max-age")).toBe(true);
  });

  it("lets a CDN header override Cache-Control for shared caches only", () => {
    const analysis = analyzeCacheControl({
      header: "public, max-age=600, s-maxage=600",
      cdnHeader: "max-age=86400, stale-while-revalidate=3600",
    });

    expect(analysis.freshness.sharedLifetimeSource).toBe("cdn-cache-control");
    expect(analysis.freshness.sharedLifetimeSeconds).toBe(86_400);
    expect(analysis.freshness.browserLifetimeSeconds).toBe(600);
    expect(analysis.summary).toContain("CDN header wins");
    expect(analysis.notes.join(" ")).toContain("Surrogate-Control");
    expect(analysis.cdn?.directives).toHaveLength(2);

    const cdnNoStore = analyzeCacheControl({
      header: "public, max-age=3600",
      cdnHeader: "no-store",
    });
    expect(cdnNoStore.freshness.storedInSharedCache).toBe(false);
    expect(cdnNoStore.freshness.browserLifetimeSeconds).toBe(3600);
  });

  it("explains stale-while-revalidate, stale-if-error, and must-revalidate together", () => {
    const analysis = analyzeCacheControl({
      header: "public, max-age=60, stale-while-revalidate=30, stale-if-error=600, must-revalidate",
    });

    expect(analysis.freshness.staleWhileRevalidateSeconds).toBe(30);
    expect(analysis.freshness.staleIfErrorSeconds).toBe(600);
    expect(analysis.freshness.mustRevalidate).toBe(true);
    expect(analysis.notes.join(" ")).toContain("stale-while-revalidate runs first");
    expect(analysis.notes.join(" ")).toContain("5xx");

    const orphan = analyzeCacheControl({ header: "stale-while-revalidate=600" });
    expect(orphan.issues.some((issue) => issue.code === "swr-without-lifetime")).toBe(true);
  });

  it("handles every preset and a large Unicode-ish header deterministically", () => {
    for (const preset of HEADER_PRESETS) {
      const analysis = analyzeCacheControl({ header: preset.header });
      expect(analysis.directives.length).toBeGreaterThan(0);
      expect(analysis.ok).toBe(true);
      expect(analysis.summary.length).toBeGreaterThan(10);
    }

    const large = `public, max-age=600, ${Array.from(
      { length: 400 },
      (_, index) => `x-extension-${index}=value-${index}`,
    ).join(", ")}`;
    const analysis = analyzeCacheControl({ header: large });
    expect(analysis.directives).toHaveLength(402);
    expect(analysis.issues.filter((issue) => issue.code === "unknown-directive")).toHaveLength(400);

    const report = buildReport(analysis);
    expect(report).toBe(buildReport(analysis));
    expect(JSON.parse(report).directives).toHaveLength(402);

    expect(describeDirective("S-MAXAGE")).toContain("Shared-cache");
    expect(describeDirective("x-unknown")).toContain("Extension");
    expect(humanizeSeconds(0)).toBe("0s");
    expect(humanizeSeconds(45)).toBe("45s");
    expect(humanizeSeconds(90)).toBe("1 min 30s");
    expect(humanizeSeconds(7200)).toBe("2 h");
    expect(humanizeSeconds(31_536_000)).toBe("1 year");
    expect(humanizeSeconds(null)).toBe("unknown");
  });
});
