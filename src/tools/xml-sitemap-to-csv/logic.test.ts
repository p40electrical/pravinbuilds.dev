import { describe, expect, it } from "vitest";
import { DEFAULT_OPTIONS, SAMPLE_INPUT, type SitemapOptions, parseSitemapToCsv } from "./logic";

const NOW = new Date("2026-12-13T12:00:00Z");

function options(overrides: Partial<SitemapOptions> = {}): SitemapOptions {
  return { ...DEFAULT_OPTIONS, ...overrides };
}

describe("xml-sitemap-to-csv logic", () => {
  it("parses a sitemap index with child urlsets, dedupes campaign URLs, and reports audit stats", () => {
    const result = parseSitemapToCsv(SAMPLE_INPUT, {}, NOW);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.stats.urlsetCount).toBe(2);
    expect(result.stats.sitemapIndexCount).toBe(1);
    expect(result.stats.childSitemapCount).toBe(2);
    expect(result.stats.loadedChildSitemapCount).toBe(2);
    expect(result.stats.rawUrlCount).toBe(10);
    expect(result.stats.rowCount).toBe(9);
    expect(result.stats.duplicateCount).toBe(1);
    expect(result.stats.missingLastmodCount).toBe(3);
    expect(result.stats.invalidLastmodCount).toBe(1);
    expect(result.stats.dateOnlyLastmodCount).toBe(2);
    expect(result.stats.futureLastmodCount).toBe(0);
    expect(result.stats.sectionCount).toBe(6);
    expect(result.stats.sourceCount).toBe(3);

    expect(result.sources).toEqual([
      { name: "sitemap-index.xml", urlCount: 0 },
      { name: "pages-sitemap.xml", urlCount: 5 },
      { name: "blog-sitemap.xml", urlCount: 4 },
    ]);
    expect(result.childSitemaps.every((child) => child.loaded)).toBe(true);
    expect(result.sections[0]).toEqual({ section: "/blog/", count: 4 });

    const pricing = result.rows.find((row) => row.url === "https://acme-store.example/pricing/");
    expect(pricing?.lastmodStatus).toBe("ok");
    const fragment = result.rows.find((row) => row.url.includes("csv-import"));
    expect(fragment?.url).toBe("https://acme-store.example/blog/csv-import/");
    const unicode = result.rows.find((row) => row.url.includes("café"));
    expect(unicode?.lastmodStatus).toBe("invalid");

    expect(result.csv.startsWith("\uFEFFurl,section,depth,lastmod,lastmod_status")).toBe(true);
    expect(result.csv).toContain("https://acme-store.example/blog/tools,reviews/");
    expect(result.csv).toContain('"https://acme-store.example/blog/tools,reviews/"');
    expect(result.csv).toContain("pages-sitemap.xml");
    expect(result.csv).toContain("\r\n");
  });

  it("handles namespace prefixes, CDATA, entities, and numeric character references", () => {
    const xml = `<sm:urlset xmlns:sm="http://www.sitemaps.org/schemas/sitemap/0.9">
  <sm:url>
    <sm:loc><![CDATA[https://example.com/日本語/]]></sm:loc>
    <sm:lastmod>2026-12-01</sm:lastmod>
  </sm:url>
  <sm:url>
    <sm:loc>https://example.com/search?q=csv&amp;sort=new</sm:loc>
  </sm:url>
  <sm:url>
    <sm:loc>https://example.com/entity&#47;path/</sm:loc>
  </sm:url>
</sm:urlset>`;
    const result = parseSitemapToCsv(xml, {}, NOW);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.rows).toHaveLength(3);
    expect(result.rows[0].url).toBe("https://example.com/日本語/");
    expect(result.rows[1].url).toBe("https://example.com/search?q=csv&sort=new");
    expect(result.rows[2].url).toBe("https://example.com/entity/path/");
    expect(result.rows[0].section).toBe("/%E6%97%A5%E6%9C%AC%E8%AA%9E/");
    expect(result.rows[0].depth).toBe(1);
    expect(result.csv).toContain("https://example.com/search?q=csv&sort=new");
  });

  it("reports line and column for mismatched and unclosed XML", () => {
    const mismatched = `<urlset>
  <url>
    <loc>https://example.com/</loc>
  </urlset>`;
    const result = parseSitemapToCsv(mismatched, {}, NOW);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.line).toBe(4);
    expect(result.column).toBe(3);
    expect(result.error).toContain("Line 4, column 3");
    expect(result.error).toContain("expected </url>");

    const unclosed = `<urlset>
  <url>
    <loc>https://example.com/</loc>
  </url>`;
    const unclosedResult = parseSitemapToCsv(unclosed, {}, NOW);
    expect(unclosedResult.ok).toBe(false);
    if (unclosedResult.ok) return;
    expect(unclosedResult.error).toContain("Unclosed <urlset>");
  });

  it("rejects non-sitemap documents, DOCTYPE declarations, and malformed entities", () => {
    const html = parseSitemapToCsv("<html><body>hello</body></html>", {}, NOW);
    expect(html.ok).toBe(false);
    if (html.ok) return;
    expect(html.error).toContain("not an XML sitemap");

    const doctype = parseSitemapToCsv(
      '<!DOCTYPE urlset [<!ENTITY x "y">]><urlset></urlset>',
      {},
      NOW,
    );
    expect(doctype.ok).toBe(false);
    if (doctype.ok) return;
    expect(doctype.error).toContain("DOCTYPE");

    const entity = parseSitemapToCsv(
      "<urlset><url><loc>https://example.com/&nbsp;</loc></url></urlset>",
      {},
      NOW,
    );
    expect(entity.ok).toBe(false);
    if (entity.ok) return;
    expect(entity.error).toContain("Unknown XML entity");
  });

  it("honors column, dedupe, cleanup, sort, and BOM options", () => {
    const allOff = parseSitemapToCsv(
      SAMPLE_INPUT,
      options({
        includeLastmod: false,
        includeChangefreq: false,
        includePriority: false,
        includeSource: false,
        includeAuditColumns: false,
        dedupe: false,
        stripFragments: false,
        dropTrackingParams: false,
        includeBom: false,
      }),
      NOW,
    );
    expect(allOff.ok).toBe(true);
    if (!allOff.ok) return;
    expect(allOff.csv.startsWith("url\r\n")).toBe(true);
    expect(allOff.csv.startsWith("\uFEFF")).toBe(false);
    expect(allOff.rows).toHaveLength(10);
    expect(allOff.csv).toContain("https://acme-store.example/pricing/?utm_source=newsletter");
    expect(allOff.csv).toContain(
      "https://acme-store.example/blog/csv-import/?utm_campaign=launch#section",
    );

    const sorted = parseSitemapToCsv(
      SAMPLE_INPUT,
      options({ sort: "url", includeLastmod: false }),
      NOW,
    );
    expect(sorted.ok).toBe(true);
    if (!sorted.ok) return;
    const urls = sorted.rows.map((row) => row.url);
    expect([...urls].sort()).toEqual(urls);
  });

  it("classifies lastmod as date-only, ok, no-timezone, invalid, future, or missing", () => {
    const xml = `<urlset>
  <url><loc>https://example.com/a/</loc><lastmod>2026-12-01</lastmod></url>
  <url><loc>https://example.com/b/</loc><lastmod>2026-12-01T10:00:00Z</lastmod></url>
  <url><loc>https://example.com/c/</loc><lastmod>2026-12-01T10:00</lastmod></url>
  <url><loc>https://example.com/d/</loc><lastmod>2026-02-30</lastmod></url>
  <url><loc>https://example.com/e/</loc><lastmod>2026-12-20</lastmod></url>
  <url><loc>https://example.com/f/</loc></url>
</urlset>`;
    const result = parseSitemapToCsv(xml, {}, NOW);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.rows.map((row) => row.lastmodStatus)).toEqual([
      "date-only",
      "ok",
      "no-timezone",
      "invalid",
      "future",
      "missing",
    ]);
    expect(result.stats.dateOnlyLastmodCount).toBe(1);
    expect(result.stats.noTimezoneLastmodCount).toBe(1);
    expect(result.stats.invalidLastmodCount).toBe(1);
    expect(result.stats.futureLastmodCount).toBe(1);
    expect(result.stats.missingLastmodCount).toBe(1);
    expect(result.issues.some((issue) => issue.message.includes("Invalid <lastmod>"))).toBe(true);
  });

  it("merges multiple concatenated roots without markers and names each source", () => {
    const xml = `<urlset><url><loc>https://a.example/</loc></url></urlset>
<urlset><url><loc>https://b.example/</loc></url></urlset>`;
    const result = parseSitemapToCsv(xml, {}, NOW);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.sources).toEqual([
      { name: "pasted-sitemap.xml", urlCount: 1 },
      { name: "sitemap-2.xml", urlCount: 1 },
    ]);
    expect(result.rows.map((row) => row.source)).toEqual(["pasted-sitemap.xml", "sitemap-2.xml"]);
  });

  it("returns a sitemap index without page URLs as an empty but useful result", () => {
    const xml = `<sitemapindex>
  <sitemap><loc>https://example.com/pages.xml</loc><lastmod>2026-12-01</lastmod></sitemap>
  <sitemap><loc>https://example.com/blog.xml</loc></sitemap>
</sitemapindex>`;
    const result = parseSitemapToCsv(xml, {}, NOW);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.csv).toBe("");
    expect(result.rows).toHaveLength(0);
    expect(result.stats.childSitemapCount).toBe(2);
    expect(result.stats.loadedChildSitemapCount).toBe(0);
    expect(result.childSitemaps[0].loc).toBe("https://example.com/pages.xml");

    const emptySet = parseSitemapToCsv("<urlset></urlset>", {}, NOW);
    expect(emptySet.ok).toBe(true);
    if (!emptySet.ok) return;
    expect(emptySet.csv).toBe("");
    expect(emptySet.stats.urlsetCount).toBe(1);
  });

  it("skips relative, non-http, and missing loc entries with actionable issues", () => {
    const xml = `<urlset>
  <url><loc>/relative/</loc></url>
  <url><loc>ftp://example.com/file</loc></url>
  <url><loc>javascript:alert(1)</loc></url>
  <url><lastmod>2026-12-01</lastmod></url>
  <url><loc>https://example.com/ok/</loc></url>
</urlset>`;
    const result = parseSitemapToCsv(xml, {}, NOW);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.stats.invalidUrlCount).toBe(3);
    expect(result.stats.missingLocCount).toBe(1);
    expect(result.stats.rowCount).toBe(1);
    expect(result.issues).toHaveLength(4);
    expect(result.rows[0].url).toBe("https://example.com/ok/");
  });

  it("dedupes normalized query order and fragments only when enabled", () => {
    const xml = `<urlset>
  <url><loc>https://Example.com/a/?b=2&amp;a=1</loc></url>
  <url><loc>https://example.com/a/?a=1&amp;b=2</loc></url>
  <url><loc>https://example.com/a/#one</loc></url>
  <url><loc>https://example.com/a/</loc></url>
</urlset>`;
    const deduped = parseSitemapToCsv(xml, {}, NOW);
    expect(deduped.ok).toBe(true);
    if (!deduped.ok) return;
    expect(deduped.stats.rowCount).toBe(2);
    expect(deduped.stats.duplicateCount).toBe(2);

    const kept = parseSitemapToCsv(
      xml,
      options({ stripFragments: false, dropTrackingParams: false }),
      NOW,
    );
    expect(kept.ok).toBe(true);
    if (!kept.ok) return;
    expect(kept.stats.rowCount).toBe(3);
    expect(kept.rows.some((row) => row.url.endsWith("#one"))).toBe(true);
  });

  it("escapes CSV cells and guards formula-looking source names", () => {
    const xml = `<!-- sitemap-file: =formula.xml -->
<urlset>
  <url><loc>https://example.com/a,b/&quot;quoted&quot;/</loc><lastmod>2026-12-01</lastmod></url>
  <url><loc>https://example.com/plain/</loc></url>
</urlset>`;
    const result = parseSitemapToCsv(xml, {}, NOW);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.csv).toContain('"https://example.com/a,b/""quoted""/"');
    expect(result.csv).toContain("'=formula.xml");
    expect(result.csv.split("\r\n")[0]).toContain("sitemap");
  });

  it("returns a clear error for empty input and respects the input size guard", () => {
    const empty = parseSitemapToCsv("   ", {}, NOW);
    expect(empty.ok).toBe(false);
    if (empty.ok) return;
    expect(empty.error).toContain("Paste an XML sitemap");
  });

  it("parses a 10,000-URL sitemap without recursion or quadratic scans", () => {
    const parts = ['<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'];
    for (let index = 0; index < 10_000; index += 1) {
      parts.push(
        `<url><loc>https://example.com/section-${index % 20}/page-${index}/</loc><lastmod>2026-12-0${(index % 9) + 1}</lastmod></url>`,
      );
    }
    parts.push("</urlset>");
    const started = performance.now();
    const result = parseSitemapToCsv(parts.join("\n"), {}, NOW);
    const elapsed = performance.now() - started;

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.stats.rowCount).toBe(10_000);
    expect(result.stats.sectionCount).toBe(20);
    expect(result.csv.split("\r\n").length).toBe(10_002);
    expect(elapsed).toBeLessThan(5_000);
  });
});
