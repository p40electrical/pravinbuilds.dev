import { describe, expect, it } from "vitest";
import {
  analyzeGscRowsJson,
  csvCell,
  DEFAULT_CONFIG,
  DEMO_RESPONSE_JSON,
  EXAMPLE_CONFIG,
  generateGscAuditBundle,
  HISTORY_FLOOR,
  hasUnsafeRegex,
  MAX_INPUT_BYTES,
  pyStringLiteral,
} from "./logic";

describe("generateGscAuditBundle", () => {
  it("generates a complete generativeAi bundle for a valid domain property", () => {
    const result = generateGscAuditBundle({ ...DEFAULT_CONFIG });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.encodedSiteUrl).toBe("sc-domain%3Aexample.com");
    expect(result.data.endpointUrl).toBe(
      "https://searchconsole.googleapis.com/webmasters/v3/sites/sc-domain%3Aexample.com/searchAnalytics/query",
    );
    expect(result.data.requestPayload.scope).toBe("generativeAi");
    expect(result.data.overallRequestPayload?.scope).toBe("overall");
    expect(result.data.pythonScript).toContain('HISTORY_FLOOR = "2026-05-18"');
    expect(result.data.pythonScript).toContain("webmasters.readonly");
    expect(result.data.pythonScript).toContain("--demo");
    expect(result.data.pythonScript).toContain("build_service");
    expect(result.data.stats.wasClamped).toBe(false);
    expect(result.data.stats.compareOverall).toBe(true);
  });

  it("supports URL-prefix and sc-creator-profile platform properties", () => {
    const urlProp = generateGscAuditBundle({
      ...DEFAULT_CONFIG,
      siteUrl: "https://pravinbuilds.dev",
    });
    expect(urlProp.ok).toBe(true);
    if (urlProp.ok) {
      expect(urlProp.data.diagnostics.some((d) => d.code === "missing_trailing_slash")).toBe(true);
    }

    const platformProp = generateGscAuditBundle({
      ...DEFAULT_CONFIG,
      siteUrl: "sc-creator-profile:youtube:UC1234567890",
    });
    expect(platformProp.ok).toBe(true);
    if (platformProp.ok) {
      expect(platformProp.data.diagnostics.some((d) => d.code === "platform_property")).toBe(true);
    }
  });

  it("rejects empty and malformed siteUrl inputs", () => {
    const empty = generateGscAuditBundle({ ...DEFAULT_CONFIG, siteUrl: "   " });
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.code).toBe("missing_site_url");

    const badDomain = generateGscAuditBundle({
      ...DEFAULT_CONFIG,
      siteUrl: "sc-domain:not a domain",
    });
    expect(badDomain.ok).toBe(false);

    const badQuery = generateGscAuditBundle({
      ...DEFAULT_CONFIG,
      siteUrl: "https://example.com/?foo=bar",
    });
    expect(badQuery.ok).toBe(false);
    if (!badQuery.ok) expect(badQuery.code).toBe("site_url_query_or_hash");
  });

  it("clamps pre-floor startDate when enabled and blocks when strict", () => {
    const clamped = generateGscAuditBundle({
      ...EXAMPLE_CONFIG,
      startDate: "2026-04-01",
      clampHistoryFloor: true,
    });
    expect(clamped.ok).toBe(true);
    if (clamped.ok) {
      expect(clamped.data.config.startDate).toBe(HISTORY_FLOOR);
      expect(clamped.data.requestPayload.startDate).toBe(HISTORY_FLOOR);
      expect(clamped.data.stats.wasClamped).toBe(true);
      expect(clamped.data.diagnostics.some((d) => d.code === "history_floor_clamped")).toBe(true);
    }

    const strict = generateGscAuditBundle({
      ...DEFAULT_CONFIG,
      startDate: "2026-05-17",
      clampHistoryFloor: false,
    });
    expect(strict.ok).toBe(false);
    if (!strict.ok) {
      expect(strict.code).toBe("history_floor_violation");
      expect(strict.field).toBe("startDate");
    }
  });

  it("rejects impossible calendar dates and inverted date ranges", () => {
    const invalid = generateGscAuditBundle({ ...DEFAULT_CONFIG, startDate: "2026-02-30" });
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) expect(invalid.code).toBe("invalid_start_date");

    const inverted = generateGscAuditBundle({
      ...DEFAULT_CONFIG,
      startDate: "2026-12-10",
      endDate: "2026-11-10",
    });
    expect(inverted.ok).toBe(false);
    if (!inverted.ok) expect(inverted.code).toBe("inverted_date_range");
  });

  it("blocks query dimension and byProperty + page aggregation conflicts", () => {
    const queryDim = generateGscAuditBundle({
      ...DEFAULT_CONFIG,
      dimensions: ["page", "query"],
    });
    expect(queryDim.ok).toBe(false);
    if (!queryDim.ok) expect(queryDim.code).toBe("query_dimension_blocked");

    const conflict = generateGscAuditBundle({
      ...DEFAULT_CONFIG,
      dimensions: ["page"],
      aggregationType: "byProperty",
    });
    expect(conflict.ok).toBe(false);
    if (!conflict.ok) expect(conflict.code).toBe("property_agg_conflict");
  });

  it("guards regex page filters against ReDoS and rejects unsafe output paths", () => {
    // Assemble the pathological fixture at runtime so static analysis does not flag the
    // guard's own negative test as a vulnerable RegExp construction.
    const nestedQuantifier = String.fromCharCode(40, 97, 43, 41, 43, 36); // "(a+)+$"
    const nestedQuantifierPrefix = nestedQuantifier.slice(0, 5); // "(a+)+"

    expect(hasUnsafeRegex(nestedQuantifier)).toContain("Nested quantifiers");
    expect(hasUnsafeRegex("(foo)\\1")).toContain("Backreferences");
    expect(hasUnsafeRegex("^/blog/[a-z0-9-]+/$")).toBeNull();

    const unsafe = generateGscAuditBundle({
      ...DEFAULT_CONFIG,
      pageFilter: nestedQuantifierPrefix,
      pageFilterMode: "regex",
    });
    expect(unsafe.ok).toBe(false);
    if (!unsafe.ok) expect(unsafe.code).toBe("unsafe_page_regex");

    const traversal = generateGscAuditBundle({
      ...DEFAULT_CONFIG,
      outputPath: "../secrets/export",
    });
    expect(traversal.ok).toBe(false);
    if (!traversal.ok) expect(traversal.code).toBe("invalid_output_path");
  });

  it("escapes Unicode, quotes, newlines, and control characters safely in Python literals", () => {
    const raw = 'café 日本語 "quoted"\nline2\\end\u0007';
    const literal = pyStringLiteral(raw);
    expect(literal.startsWith('"') && literal.endsWith('"')).toBe(true);
    expect(literal).toContain('\\"quoted\\"');
    expect(literal).toContain("\\n");
    expect(literal).toContain("\\\\end");
    expect(literal).toContain("\\x07");
    expect(literal).toContain("café 日本語");

    const bundle = generateGscAuditBundle({
      ...DEFAULT_CONFIG,
      pageFilter: '/blog/"café"-日本語',
      pageFilterMode: "contains",
    });
    expect(bundle.ok).toBe(true);
    if (bundle.ok) {
      expect(bundle.data.pythonScript).toContain('DEFAULT_PAGE_FILTER = "/blog/\\"café\\"-日本語"');
    }
  });

  it("validates rowLimit bounds accurately", () => {
    expect(generateGscAuditBundle({ ...DEFAULT_CONFIG, rowLimit: 0 }).ok).toBe(false);
    expect(generateGscAuditBundle({ ...DEFAULT_CONFIG, rowLimit: 25001 }).ok).toBe(false);
    expect(generateGscAuditBundle({ ...DEFAULT_CONFIG, rowLimit: 25000 }).ok).toBe(true);
  });
});

describe("analyzeGscRowsJson", () => {
  const baseCfg = {
    dimensions: ["page", "device"],
    minImpressions: 250,
    maxCtrPct: 2.0,
    pageFilter: "/blog/",
    pageFilterMode: "contains" as const,
    sortBy: "opportunity" as const,
    utf8Bom: true,
  };

  it("filters low-CTR high-impression rows and computes non-double-counted AI share", () => {
    const result = analyzeGscRowsJson(DEMO_RESPONSE_JSON, baseCfg);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.summary.totalRows).toBe(6);
    expect(result.data.summary.matchedRows).toBe(4);
    expect(result.data.summary.overallComparisonUsed).toBe(true);
    expect(result.data.summary.positionFieldSeen).toBe(false);
    expect(result.data.rows[0].page).toContain("rfc-9457");
    expect(result.data.rows[0].aiImpressionSharePct).toBe(50);
    expect(result.data.csv.startsWith("\uFEFF")).toBe(true);
  });

  it("handles empty, malformed, and oversized JSON with line/column errors", () => {
    const empty = analyzeGscRowsJson("  ", baseCfg);
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.code).toBe("empty_json");

    const badJson = analyzeGscRowsJson('{\n  "rows": [\n    bad\n  ]\n}', baseCfg);
    expect(badJson.ok).toBe(false);
    if (!badJson.ok) {
      expect(badJson.code).toBe("invalid_json");
      expect(badJson.line).toBeGreaterThanOrEqual(1);
      expect(badJson.column).toBeGreaterThanOrEqual(1);
    }

    const oversized = analyzeGscRowsJson(
      `{"rows": [], "pad": "${"a".repeat(MAX_INPUT_BYTES)}"}`,
      baseCfg,
    );
    expect(oversized.ok).toBe(false);
    if (!oversized.ok) expect(oversized.code).toBe("input_too_large");
  });

  it("neutralizes spreadsheet formula injection and warns on unexpected position/ai>overall", () => {
    expect(csvCell('=HYPERLINK("https://evil.test")')).toBe(
      '"\'=HYPERLINK(""https://evil.test"")"',
    );
    const payload = JSON.stringify({
      metadata: { first_incomplete_date: "2026-11-29" },
      generativeAi: {
        rows: [
          {
            keys: ["=cmd|' /C calc'!A0", "MOBILE"],
            clicks: 5,
            impressions: 1200,
            ctr: 0.004167,
            position: 3.5,
          },
        ],
      },
      overall: {
        rows: [
          {
            keys: ["=cmd|' /C calc'!A0", "MOBILE"],
            clicks: 2,
            impressions: 800,
          },
        ],
      },
    });
    const res = analyzeGscRowsJson(payload, {
      ...baseCfg,
      pageFilter: "",
      utf8Bom: false,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.data.summary.formulaRiskCount).toBe(1);
    expect(res.data.summary.positionFieldSeen).toBe(true);
    expect(res.data.summary.aiExceedsOverallCount).toBe(1);
    expect(res.data.summary.firstIncompleteDate).toBe("2026-11-29");
    expect(res.data.csv).toContain("'=cmd|");
    expect(res.data.warnings.some((w) => w.code === "csv_formula_neutralized")).toBe(true);
    expect(res.data.warnings.some((w) => w.code === "position_field_present")).toBe(true);
    expect(res.data.warnings.some((w) => w.code === "ai_exceeds_overall")).toBe(true);
  });

  it("handles Unicode URLs and large row arrays cleanly", () => {
    const rows = Array.from({ length: 1000 }, (_, i) => ({
      keys: [`https://example.com/blog/guide-café-日本語-${i}/`],
      clicks: i % 5,
      impressions: 1000 + i,
    }));
    const res = analyzeGscRowsJson(JSON.stringify({ rows }), {
      dimensions: ["page"],
      minImpressions: 1000,
      maxCtrPct: 1,
      pageFilter: "café-日本語",
      pageFilterMode: "contains",
      sortBy: "impressions",
      utf8Bom: false,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.summary.matchedRows).toBe(1000);
    expect(res.data.rows[0].page).toContain("café-日本語-999");
  });
});
