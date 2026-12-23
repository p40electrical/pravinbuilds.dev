/**
 * Pure generator, validator, and row analyzer for Google Search Console
 * Search Analytics API queries using scope="generativeAi".
 * Zero React, DOM, or network dependencies.
 */

export const HISTORY_FLOOR = "2026-05-18";
export const MAX_ROW_LIMIT = 25_000;
export const MIN_ROW_LIMIT = 1;
export const MAX_INPUT_BYTES = 131_072; // 128 KB remote-safe cap
export const MAX_FILTER_LENGTH = 120;
export const MAX_ROWS_ANALYZED = 25_000;
export const OAUTH_READONLY_SCOPE = "https://www.googleapis.com/auth/webmasters.readonly";
export const API_ENDPOINT_BASE = "https://searchconsole.googleapis.com/webmasters/v3/sites";

export const ALLOWED_SEARCH_TYPES = ["web", "webMultimodal", "discover"] as const;
export type SearchType = (typeof ALLOWED_SEARCH_TYPES)[number];

export const ALLOWED_DIMENSIONS = ["page", "country", "device", "date"] as const;
export type GscDimension = (typeof ALLOWED_DIMENSIONS)[number];

export const ALLOWED_DATA_STATES = ["final", "all"] as const;
export type DataState = (typeof ALLOWED_DATA_STATES)[number];

export const ALLOWED_AGGREGATION_TYPES = ["auto", "byPage", "byProperty"] as const;
export type AggregationType = (typeof ALLOWED_AGGREGATION_TYPES)[number];

export const ALLOWED_OUTPUT_FORMATS = ["csv", "json", "both"] as const;
export type OutputFormat = (typeof ALLOWED_OUTPUT_FORMATS)[number];

export const ALLOWED_SORT_BY = ["impressions", "ctr", "clicks", "opportunity"] as const;
export type SortBy = (typeof ALLOWED_SORT_BY)[number];

export const ALLOWED_FILTER_MODES = ["contains", "regex"] as const;
export type FilterMode = (typeof ALLOWED_FILTER_MODES)[number];

export interface GscAuditConfig {
  siteUrl: string;
  startDate: string;
  endDate: string;
  searchType: SearchType;
  dimensions: string[];
  dataState: DataState;
  aggregationType: AggregationType;
  rowLimit: number;
  minImpressions: number;
  maxCtrPct: number;
  pageFilter: string;
  pageFilterMode: FilterMode;
  sortBy: SortBy;
  outputFormat: OutputFormat;
  outputPath: string;
  compareOverall: boolean;
  clampHistoryFloor: boolean;
  utf8Bom: boolean;
}

export interface AuditDiagnostic {
  level: "error" | "warning" | "info";
  code: string;
  message: string;
  field?: string;
}

export interface NormalizedGscConfig extends GscAuditConfig {
  siteUrl: string;
  startDate: string;
  endDate: string;
  dimensions: GscDimension[];
  outputPath: string;
  pageFilter: string;
  requestedStartDate: string;
  wasClamped: boolean;
}

export interface GscRequestPayload {
  startDate: string;
  endDate: string;
  type: SearchType;
  scope: "generativeAi" | "overall";
  dimensions: GscDimension[];
  dataState: DataState;
  aggregationType: AggregationType;
  rowLimit: number;
  startRow: number;
  dimensionFilterGroups?: Array<{
    groupType: "and";
    filters: Array<{
      dimension: "page";
      operator: "contains";
      expression: string;
    }>;
  }>;
}

export interface GscApiRow {
  keys?: string[];
  clicks?: number;
  impressions?: number;
  ctr?: number;
  position?: number;
}

export interface AuditedRow {
  key: string;
  page: string;
  country: string;
  device: string;
  date: string;
  clicks: number;
  impressions: number;
  ctr: number;
  ctrPct: number;
  overallImpressions: number | null;
  overallClicks: number | null;
  aiImpressionSharePct: number | null;
  opportunityClicks: number;
  hasFormulaRisk: boolean;
}

export interface RowAnalysisSummary {
  totalRows: number;
  matchedRows: number;
  filteredOutRows: number;
  totalImpressions: number;
  totalClicks: number;
  weightedCtrPct: number;
  matchedImpressions: number;
  matchedClicks: number;
  matchedCtrPct: number;
  positionFieldSeen: boolean;
  overallComparisonUsed: boolean;
  aiExceedsOverallCount: number;
  formulaRiskCount: number;
  firstIncompleteDate: string | null;
}

export interface GscAuditBundle {
  config: NormalizedGscConfig;
  endpointUrl: string;
  encodedSiteUrl: string;
  requestPayload: GscRequestPayload;
  overallRequestPayload: GscRequestPayload | null;
  pythonScript: string;
  setupCommands: string;
  curlCommand: string;
  diagnostics: AuditDiagnostic[];
  stats: {
    dimensionCount: number;
    rowLimit: number;
    warningCount: number;
    infoCount: number;
    scriptBytes: number;
    wasClamped: boolean;
    compareOverall: boolean;
  };
}

export type GscAuditResult =
  | { ok: true; data: GscAuditBundle }
  | { ok: false; error: string; code: string; field?: string; diagnostics: AuditDiagnostic[] };

export type RowAnalysisResult =
  | {
      ok: true;
      data: {
        rows: AuditedRow[];
        summary: RowAnalysisSummary;
        csv: string;
        json: string;
        warnings: AuditDiagnostic[];
      };
    }
  | { ok: false; error: string; code: string; line?: number; column?: number };

export const DEFAULT_CONFIG: GscAuditConfig = {
  siteUrl: "sc-domain:example.com",
  startDate: "2026-11-01",
  endDate: "2026-11-30",
  searchType: "web",
  dimensions: ["page"],
  dataState: "final",
  aggregationType: "auto",
  rowLimit: 5000,
  minImpressions: 500,
  maxCtrPct: 1.5,
  pageFilter: "",
  pageFilterMode: "contains",
  sortBy: "opportunity",
  outputFormat: "csv",
  outputPath: "gsc_genai_low_ctr",
  compareOverall: true,
  clampHistoryFloor: true,
  utf8Bom: false,
};

export const EXAMPLE_CONFIG: GscAuditConfig = {
  siteUrl: "sc-domain:pravinbuilds.dev",
  startDate: "2026-05-01",
  endDate: "2026-11-30",
  searchType: "web",
  dimensions: ["page", "device"],
  dataState: "final",
  aggregationType: "auto",
  rowLimit: 10000,
  minImpressions: 250,
  maxCtrPct: 2.0,
  pageFilter: "/blog/",
  pageFilterMode: "contains",
  sortBy: "opportunity",
  outputFormat: "both",
  outputPath: "reports/genai_low_ctr_audit",
  compareOverall: true,
  clampHistoryFloor: true,
  utf8Bom: true,
};

export const DEMO_RESPONSE_JSON = JSON.stringify(
  {
    responseAggregationType: "byPage",
    generativeAi: {
      rows: [
        {
          keys: [
            "https://pravinbuilds.dev/blog/rfc-9457-problem-details-rest-api-errors/",
            "MOBILE",
          ],
          clicks: 42,
          impressions: 12400,
          ctr: 0.003387,
        },
        {
          keys: [
            "https://pravinbuilds.dev/blog/why-browser-sends-cors-preflight-options/",
            "DESKTOP",
          ],
          clicks: 88,
          impressions: 9850,
          ctr: 0.008934,
        },
        {
          keys: ["https://pravinbuilds.dev/blog/yaml-frontmatter-syntax-traps/", "MOBILE"],
          clicks: 19,
          impressions: 6420,
          ctr: 0.00296,
        },
        {
          keys: [
            "https://pravinbuilds.dev/blog/stale-while-revalidate-vs-must-revalidate/",
            "DESKTOP",
          ],
          clicks: 165,
          impressions: 5100,
          ctr: 0.032353,
        },
        {
          keys: [
            "https://pravinbuilds.dev/blog/webhook-hmac-verification-fails-raw-body/",
            "MOBILE",
          ],
          clicks: 11,
          impressions: 3890,
          ctr: 0.002828,
        },
        {
          keys: [
            "https://pravinbuilds.dev/blog/what-is-ndjson-json-lines-vs-json-array/",
            "DESKTOP",
          ],
          clicks: 4,
          impressions: 140,
          ctr: 0.028571,
        },
      ],
    },
    overall: {
      rows: [
        {
          keys: [
            "https://pravinbuilds.dev/blog/rfc-9457-problem-details-rest-api-errors/",
            "MOBILE",
          ],
          clicks: 410,
          impressions: 24800,
          ctr: 0.016532,
          position: 4.2,
        },
        {
          keys: [
            "https://pravinbuilds.dev/blog/why-browser-sends-cors-preflight-options/",
            "DESKTOP",
          ],
          clicks: 690,
          impressions: 19700,
          ctr: 0.035025,
          position: 3.1,
        },
        {
          keys: ["https://pravinbuilds.dev/blog/yaml-frontmatter-syntax-traps/", "MOBILE"],
          clicks: 180,
          impressions: 11200,
          ctr: 0.016071,
          position: 5.8,
        },
        {
          keys: [
            "https://pravinbuilds.dev/blog/stale-while-revalidate-vs-must-revalidate/",
            "DESKTOP",
          ],
          clicks: 520,
          impressions: 13000,
          ctr: 0.04,
          position: 2.9,
        },
        {
          keys: [
            "https://pravinbuilds.dev/blog/webhook-hmac-verification-fails-raw-body/",
            "MOBILE",
          ],
          clicks: 155,
          impressions: 8900,
          ctr: 0.017416,
          position: 4.9,
        },
      ],
    },
  },
  null,
  2,
);

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DOMAIN_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;
const CREATOR_PROFILE_RE = /^sc-creator-profile:[a-zA-Z0-9._:-]{2,120}$/;
const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;
const SAFE_OUTPUT_PATH_RE = /^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,120}$/;

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/**
 * Conservative ReDoS guard: rejects nested quantifiers and excessive backreference/group complexity.
 */
export function hasUnsafeRegex(pattern: string): string | null {
  if (pattern.length > MAX_FILTER_LENGTH) {
    return `Regex filter exceeds ${MAX_FILTER_LENGTH} characters.`;
  }
  if (/\\[1-9]/.test(pattern)) {
    return "Backreferences are disallowed in page regex filters to prevent catastrophic backtracking.";
  }
  let groupDepth = 0;
  const groupHasQuantifier: boolean[] = [];
  for (let i = 0; i < pattern.length; i += 1) {
    const ch = pattern[i];
    if (ch === "\\") {
      i += 1;
      continue;
    }
    if (ch === "[") {
      i += 1;
      while (i < pattern.length && pattern[i] !== "]") {
        if (pattern[i] === "\\") i += 1;
        i += 1;
      }
      continue;
    }
    if (ch === "(") {
      groupDepth += 1;
      groupHasQuantifier.push(false);
    } else if (ch === ")") {
      const innerQuantified = groupHasQuantifier.pop() ?? false;
      groupDepth = Math.max(0, groupDepth - 1);
      const next = pattern[i + 1];
      if (innerQuantified && (next === "+" || next === "*" || next === "{")) {
        return "Nested quantifiers in regex filter can cause catastrophic backtracking (ReDoS).";
      }
      if (innerQuantified && groupHasQuantifier.length > 0) {
        groupHasQuantifier[groupHasQuantifier.length - 1] = true;
      }
    } else if (
      (ch === "+" || ch === "*" || ch === "{") &&
      groupDepth > 0 &&
      groupHasQuantifier.length > 0
    ) {
      groupHasQuantifier[groupHasQuantifier.length - 1] = true;
    }
  }
  try {
    // Pattern has passed length, backreference, and nested-quantifier checks.
    new RegExp(pattern, "i");
  } catch (err) {
    return `Invalid regex filter: ${err instanceof Error ? err.message : String(err)}`;
  }
  return null;
}

/**
 * Escapes any string as a safe double-quoted Python 3 string literal.
 */
export function pyStringLiteral(value: string): string {
  let out = '"';
  for (let i = 0; i < value.length; i += 1) {
    const ch = value[i];
    const code = value.charCodeAt(i);
    if (ch === "\\") out += "\\\\";
    else if (ch === '"') out += '\\"';
    else if (ch === "\n") out += "\\n";
    else if (ch === "\r") out += "\\r";
    else if (ch === "\t") out += "\\t";
    else if (code < 0x20 || code === 0x7f) {
      out += `\\x${code.toString(16).padStart(2, "0")}`;
    } else if (code === 0x2028 || code === 0x2029) {
      out += `\\u${code.toString(16).padStart(4, "0")}`;
    } else {
      out += ch;
    }
  }
  out += '"';
  return out;
}

/**
 * Single-quotes a POSIX shell argument safely.
 */
function shellQuote(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`;
}

export function csvCell(value: string | number | null, neutralizeFormulas = true): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const safe = neutralizeFormulas && FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function hasFormulaRisk(value: string): boolean {
  return FORMULA_PREFIX_RE.test(value);
}

function validateSiteUrl(
  raw: string,
):
  | { ok: true; value: string; notes: AuditDiagnostic[] }
  | { ok: false; error: string; code: string } {
  const siteUrl = raw.trim();
  const notes: AuditDiagnostic[] = [];
  if (!siteUrl) {
    return {
      ok: false,
      code: "missing_site_url",
      error:
        "Property URL (siteUrl) is required, e.g. sc-domain:example.com or https://example.com/.",
    };
  }
  if (hasControlChar(siteUrl) || /\s/.test(siteUrl)) {
    return {
      ok: false,
      code: "invalid_site_url",
      error: "Property URL must not contain whitespace or control characters.",
    };
  }
  if (siteUrl.startsWith("sc-domain:")) {
    const domain = siteUrl.slice("sc-domain:".length);
    if (!DOMAIN_RE.test(domain)) {
      return {
        ok: false,
        code: "invalid_domain_property",
        error: `Invalid domain property "${siteUrl}". Expected sc-domain:example.com with no scheme or path.`,
      };
    }
    return { ok: true, value: `sc-domain:${domain.toLowerCase()}`, notes };
  }
  if (siteUrl.startsWith("sc-creator-profile:")) {
    if (!CREATOR_PROFILE_RE.test(siteUrl)) {
      return {
        ok: false,
        code: "invalid_platform_property",
        error: `Invalid platform property "${siteUrl}". Expected sc-creator-profile:<profile-id>.`,
      };
    }
    notes.push({
      level: "info",
      code: "platform_property",
      field: "siteUrl",
      message:
        "Platform properties (sc-creator-profile:) require linked social or video property verification in Search Console.",
    });
    return { ok: true, value: siteUrl, notes };
  }
  try {
    const parsed = new URL(siteUrl);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return {
        ok: false,
        code: "invalid_site_url_scheme",
        error:
          "URL-prefix property must use https:// or http:// (or use sc-domain: / sc-creator-profile:).",
      };
    }
    if (parsed.search || parsed.hash) {
      return {
        ok: false,
        code: "site_url_query_or_hash",
        error: "URL-prefix property must not include query parameters or hash fragments.",
      };
    }
    if (!siteUrl.endsWith("/")) {
      notes.push({
        level: "warning",
        code: "missing_trailing_slash",
        field: "siteUrl",
        message:
          "Search Console URL-prefix properties normally end with a trailing slash (e.g. https://example.com/).",
      });
    }
    return { ok: true, value: siteUrl, notes };
  } catch {
    return {
      ok: false,
      code: "invalid_site_url",
      error: `Invalid property URL "${siteUrl}". Use sc-domain:example.com, https://example.com/, or sc-creator-profile:<id>.`,
    };
  }
}

export function generateGscAuditBundle(input: GscAuditConfig): GscAuditResult {
  const diagnostics: AuditDiagnostic[] = [];

  const siteCheck = validateSiteUrl(input.siteUrl);
  if (!siteCheck.ok) {
    diagnostics.push({
      level: "error",
      code: siteCheck.code,
      message: siteCheck.error,
      field: "siteUrl",
    });
    return {
      ok: false,
      error: siteCheck.error,
      code: siteCheck.code,
      field: "siteUrl",
      diagnostics,
    };
  }
  diagnostics.push(...siteCheck.notes);

  const requestedStartDate = input.startDate.trim();
  const endDate = input.endDate.trim();
  if (!isValidIsoDate(requestedStartDate)) {
    const error = `startDate "${requestedStartDate}" must be a valid calendar date in YYYY-MM-DD format.`;
    diagnostics.push({
      level: "error",
      code: "invalid_start_date",
      message: error,
      field: "startDate",
    });
    return { ok: false, error, code: "invalid_start_date", field: "startDate", diagnostics };
  }
  if (!isValidIsoDate(endDate)) {
    const error = `endDate "${endDate}" must be a valid calendar date in YYYY-MM-DD format.`;
    diagnostics.push({
      level: "error",
      code: "invalid_end_date",
      message: error,
      field: "endDate",
    });
    return { ok: false, error, code: "invalid_end_date", field: "endDate", diagnostics };
  }

  let effectiveStartDate = requestedStartDate;
  let wasClamped = false;
  if (requestedStartDate < HISTORY_FLOOR) {
    if (input.clampHistoryFloor) {
      effectiveStartDate = HISTORY_FLOOR;
      wasClamped = true;
      diagnostics.push({
        level: "warning",
        code: "history_floor_clamped",
        field: "startDate",
        message: `startDate ${requestedStartDate} is earlier than the generativeAi history floor (${HISTORY_FLOOR}). Clamped to ${HISTORY_FLOOR}.`,
      });
    } else {
      const error = `startDate ${requestedStartDate} precedes the Search Console generativeAi history floor (${HISTORY_FLOOR}). Move startDate to ${HISTORY_FLOOR} or later, or enable history-floor clamping.`;
      diagnostics.push({
        level: "error",
        code: "history_floor_violation",
        message: error,
        field: "startDate",
      });
      return { ok: false, error, code: "history_floor_violation", field: "startDate", diagnostics };
    }
  }

  if (effectiveStartDate > endDate) {
    const error = `startDate (${effectiveStartDate}) must be on or before endDate (${endDate}).`;
    diagnostics.push({
      level: "error",
      code: "inverted_date_range",
      message: error,
      field: "endDate",
    });
    return { ok: false, error, code: "inverted_date_range", field: "endDate", diagnostics };
  }

  if (!ALLOWED_SEARCH_TYPES.includes(input.searchType)) {
    const error = `Search type "${String(input.searchType)}" is not supported with scope="generativeAi". Use web, webMultimodal, or discover.`;
    diagnostics.push({
      level: "error",
      code: "unsupported_search_type",
      message: error,
      field: "searchType",
    });
    return { ok: false, error, code: "unsupported_search_type", field: "searchType", diagnostics };
  }

  const rawDims = Array.isArray(input.dimensions) ? input.dimensions : [];
  if (rawDims.length === 0) {
    const error = "Select at least one dimension (page, country, device, or date).";
    diagnostics.push({
      level: "error",
      code: "missing_dimensions",
      message: error,
      field: "dimensions",
    });
    return { ok: false, error, code: "missing_dimensions", field: "dimensions", diagnostics };
  }

  const dedupedDims: GscDimension[] = [];
  for (const rawDim of rawDims) {
    const dim = String(rawDim).trim();
    if (dim === "query") {
      const error =
        'Dimension "query" is not supported when scope="generativeAi". Google excludes query-level breakdowns and average position for generative AI features. Use page, country, device, or date.';
      diagnostics.push({
        level: "error",
        code: "query_dimension_blocked",
        message: error,
        field: "dimensions",
      });
      return {
        ok: false,
        error,
        code: "query_dimension_blocked",
        field: "dimensions",
        diagnostics,
      };
    }
    if (!ALLOWED_DIMENSIONS.includes(dim as GscDimension)) {
      const error = `Dimension "${dim}" is not supported here. Allowed dimensions: ${ALLOWED_DIMENSIONS.join(", ")}.`;
      diagnostics.push({
        level: "error",
        code: "unsupported_dimension",
        message: error,
        field: "dimensions",
      });
      return { ok: false, error, code: "unsupported_dimension", field: "dimensions", diagnostics };
    }
    if (!dedupedDims.includes(dim as GscDimension)) {
      dedupedDims.push(dim as GscDimension);
    } else {
      diagnostics.push({
        level: "info",
        code: "duplicate_dimension",
        field: "dimensions",
        message: `Duplicate dimension "${dim}" was removed.`,
      });
    }
  }

  if (!dedupedDims.includes("page")) {
    diagnostics.push({
      level: "warning",
      code: "page_dimension_omitted",
      field: "dimensions",
      message:
        'Dimension "page" is not selected. Low-CTR page audits normally include "page" to identify URLs to improve.',
    });
  }

  if (!ALLOWED_DATA_STATES.includes(input.dataState)) {
    const error = `Invalid dataState "${String(input.dataState)}". Use final or all.`;
    diagnostics.push({
      level: "error",
      code: "invalid_data_state",
      message: error,
      field: "dataState",
    });
    return { ok: false, error, code: "invalid_data_state", field: "dataState", diagnostics };
  }

  if (!ALLOWED_AGGREGATION_TYPES.includes(input.aggregationType)) {
    const error = `Invalid aggregationType "${String(input.aggregationType)}". Use auto, byPage, or byProperty.`;
    diagnostics.push({
      level: "error",
      code: "invalid_aggregation_type",
      message: error,
      field: "aggregationType",
    });
    return {
      ok: false,
      error,
      code: "invalid_aggregation_type",
      field: "aggregationType",
      diagnostics,
    };
  }

  if (input.aggregationType === "byProperty" && dedupedDims.includes("page")) {
    const error =
      'aggregationType "byProperty" cannot be combined with dimension "page" (Search Console API returns HTTP 400). Use "auto" or "byPage".';
    diagnostics.push({
      level: "error",
      code: "property_agg_conflict",
      message: error,
      field: "aggregationType",
    });
    return {
      ok: false,
      error,
      code: "property_agg_conflict",
      field: "aggregationType",
      diagnostics,
    };
  }

  if (
    !Number.isInteger(input.rowLimit) ||
    input.rowLimit < MIN_ROW_LIMIT ||
    input.rowLimit > MAX_ROW_LIMIT
  ) {
    const error = `rowLimit must be an integer between ${MIN_ROW_LIMIT} and ${MAX_ROW_LIMIT.toLocaleString("en-US")}.`;
    diagnostics.push({
      level: "error",
      code: "invalid_row_limit",
      message: error,
      field: "rowLimit",
    });
    return { ok: false, error, code: "invalid_row_limit", field: "rowLimit", diagnostics };
  }

  if (!Number.isFinite(input.minImpressions) || input.minImpressions < 0) {
    const error = "minImpressions must be a non-negative number.";
    diagnostics.push({
      level: "error",
      code: "invalid_min_impressions",
      message: error,
      field: "minImpressions",
    });
    return {
      ok: false,
      error,
      code: "invalid_min_impressions",
      field: "minImpressions",
      diagnostics,
    };
  }

  if (!Number.isFinite(input.maxCtrPct) || input.maxCtrPct < 0 || input.maxCtrPct > 100) {
    const error = "maxCtrPct must be between 0 and 100.";
    diagnostics.push({
      level: "error",
      code: "invalid_max_ctr",
      message: error,
      field: "maxCtrPct",
    });
    return { ok: false, error, code: "invalid_max_ctr", field: "maxCtrPct", diagnostics };
  }

  const pageFilter = input.pageFilter.trim();
  if (hasControlChar(pageFilter)) {
    const error = "pageFilter must not contain control characters.";
    diagnostics.push({
      level: "error",
      code: "invalid_page_filter",
      message: error,
      field: "pageFilter",
    });
    return { ok: false, error, code: "invalid_page_filter", field: "pageFilter", diagnostics };
  }
  if (pageFilter.length > MAX_FILTER_LENGTH) {
    const error = `pageFilter must be at most ${MAX_FILTER_LENGTH} characters.`;
    diagnostics.push({
      level: "error",
      code: "page_filter_too_long",
      message: error,
      field: "pageFilter",
    });
    return { ok: false, error, code: "page_filter_too_long", field: "pageFilter", diagnostics };
  }
  if (pageFilter && input.pageFilterMode === "regex") {
    const regexErr = hasUnsafeRegex(pageFilter);
    if (regexErr) {
      diagnostics.push({
        level: "error",
        code: "unsafe_page_regex",
        message: regexErr,
        field: "pageFilter",
      });
      return {
        ok: false,
        error: regexErr,
        code: "unsafe_page_regex",
        field: "pageFilter",
        diagnostics,
      };
    }
  }
  if (pageFilter && input.pageFilterMode === "contains" && !dedupedDims.includes("page")) {
    diagnostics.push({
      level: "warning",
      code: "page_filter_without_page_dim",
      field: "pageFilter",
      message: 'API-level page filter works best when "page" is included in dimensions.',
    });
  }

  const rawOutputPath = input.outputPath.trim() || "gsc_genai_low_ctr";
  const outputPath = rawOutputPath.replace(/\.(csv|json)$/i, "");
  if (outputPath.includes("..") || !SAFE_OUTPUT_PATH_RE.test(outputPath)) {
    const error = `outputPath "${rawOutputPath}" must be a safe relative path (letters, numbers, ., _, -, /; no "..").`;
    diagnostics.push({
      level: "error",
      code: "invalid_output_path",
      message: error,
      field: "outputPath",
    });
    return { ok: false, error, code: "invalid_output_path", field: "outputPath", diagnostics };
  }

  // Always remind engineers about the two core generativeAi semantics.
  diagnostics.push({
    level: "info",
    code: "position_omitted",
    message:
      'scope="generativeAi" returns clicks, impressions, and ctr only. Average position is omitted by the Search Console API.',
  });
  if (input.compareOverall) {
    diagnostics.push({
      level: "info",
      code: "no_double_count",
      message:
        'Because scope="overall" already includes generative AI features, the script compares scopes side by side (ai / overall share) and never sums them.',
    });
  }
  if (input.dataState === "all") {
    diagnostics.push({
      level: "info",
      code: "incomplete_data_notice",
      message:
        'dataState="all" includes recent, non-finalized rows; check metadata.first_incomplete_date in the API response.',
    });
  }

  const normalized: NormalizedGscConfig = {
    ...input,
    siteUrl: siteCheck.value,
    startDate: effectiveStartDate,
    endDate,
    dimensions: dedupedDims,
    pageFilter,
    outputPath,
    requestedStartDate,
    wasClamped,
  };

  const dimensionFilterGroups =
    pageFilter && input.pageFilterMode === "contains"
      ? [
          {
            groupType: "and" as const,
            filters: [
              { dimension: "page" as const, operator: "contains" as const, expression: pageFilter },
            ],
          },
        ]
      : undefined;

  const requestPayload: GscRequestPayload = {
    startDate: normalized.startDate,
    endDate: normalized.endDate,
    type: normalized.searchType,
    scope: "generativeAi",
    dimensions: normalized.dimensions,
    dataState: normalized.dataState,
    aggregationType: normalized.aggregationType,
    rowLimit: normalized.rowLimit,
    startRow: 0,
    ...(dimensionFilterGroups ? { dimensionFilterGroups } : {}),
  };

  const overallRequestPayload: GscRequestPayload | null = normalized.compareOverall
    ? { ...requestPayload, scope: "overall" }
    : null;

  const encodedSiteUrl = encodeURIComponent(normalized.siteUrl);
  const endpointUrl = `${API_ENDPOINT_BASE}/${encodedSiteUrl}/searchAnalytics/query`;

  const pythonScript = buildPythonScript(normalized);
  const setupCommands = buildSetupCommands(normalized);
  const curlCommand = buildCurlCommand(endpointUrl, requestPayload);

  return {
    ok: true,
    data: {
      config: normalized,
      endpointUrl,
      encodedSiteUrl,
      requestPayload,
      overallRequestPayload,
      pythonScript,
      setupCommands,
      curlCommand,
      diagnostics,
      stats: {
        dimensionCount: dedupedDims.length,
        rowLimit: normalized.rowLimit,
        warningCount: diagnostics.filter((d) => d.level === "warning").length,
        infoCount: diagnostics.filter((d) => d.level === "info").length,
        scriptBytes: new TextEncoder().encode(pythonScript).byteLength,
        wasClamped,
        compareOverall: normalized.compareOverall,
      },
    },
  };
}

function buildPythonScript(cfg: NormalizedGscConfig): string {
  const dimsPy = `[${cfg.dimensions.map((d) => pyStringLiteral(d)).join(", ")}]`;
  const lines = [
    "#!/usr/bin/env python3",
    '"""Single-file Google Search Console scope=generativeAi low-CTR page audit CLI.',
    "",
    "Run offline with zero third-party packages:",
    "  python3 gsc_genai_audit.py --demo",
    "",
    "Run live against Search Console API:",
    "  pip install google-api-python-client google-auth",
    "  python3 gsc_genai_audit.py --credentials service-account.json",
    '"""',
    "from __future__ import annotations",
    "",
    "import argparse",
    "import csv",
    "import datetime as dt",
    "import json",
    "import re",
    "import sys",
    "import time",
    "from pathlib import Path",
    "from typing import Any",
    "",
    `HISTORY_FLOOR = ${pyStringLiteral(HISTORY_FLOOR)}`,
    `OAUTH_SCOPE = ${pyStringLiteral(OAUTH_READONLY_SCOPE)}`,
    'ALLOWED_SEARCH_TYPES = ("web", "webMultimodal", "discover")',
    'ALLOWED_DIMENSIONS = ("page", "country", "device", "date")',
    'FORMULA_PREFIXES = ("=", "+", "-", "@", "\\t", "\\r")',
    "RETRYABLE_STATUS_CODES = {429, 500, 502, 503, 504}",
    "",
    `DEFAULT_SITE_URL = ${pyStringLiteral(cfg.siteUrl)}`,
    `DEFAULT_START_DATE = ${pyStringLiteral(cfg.startDate)}`,
    `DEFAULT_END_DATE = ${pyStringLiteral(cfg.endDate)}`,
    `DEFAULT_SEARCH_TYPE = ${pyStringLiteral(cfg.searchType)}`,
    `DEFAULT_DIMENSIONS = ${dimsPy}`,
    `DEFAULT_DATA_STATE = ${pyStringLiteral(cfg.dataState)}`,
    `DEFAULT_AGGREGATION_TYPE = ${pyStringLiteral(cfg.aggregationType)}`,
    `DEFAULT_ROW_LIMIT = ${cfg.rowLimit}`,
    `DEFAULT_MIN_IMPRESSIONS = ${cfg.minImpressions}`,
    `DEFAULT_MAX_CTR_PCT = ${cfg.maxCtrPct}`,
    `DEFAULT_PAGE_FILTER = ${pyStringLiteral(cfg.pageFilter)}`,
    `DEFAULT_PAGE_FILTER_MODE = ${pyStringLiteral(cfg.pageFilterMode)}`,
    `DEFAULT_SORT_BY = ${pyStringLiteral(cfg.sortBy)}`,
    `DEFAULT_OUTPUT_FORMAT = ${pyStringLiteral(cfg.outputFormat)}`,
    `DEFAULT_OUTPUT_PATH = ${pyStringLiteral(cfg.outputPath)}`,
    `DEFAULT_COMPARE_OVERALL = ${cfg.compareOverall ? "True" : "False"}`,
    `DEFAULT_CLAMP_FLOOR = ${cfg.clampHistoryFloor ? "True" : "False"}`,
    `DEFAULT_UTF8_BOM = ${cfg.utf8Bom ? "True" : "False"}`,
    "",
    "",
    "def parse_iso_date(value: str, field: str) -> str:",
    "    try:",
    "        parsed = dt.date.fromisoformat(value)",
    "    except ValueError as exc:",
    '        raise SystemExit(f"Error: {field} must be YYYY-MM-DD, got {value!r}") from exc',
    "    return parsed.isoformat()",
    "",
    "",
    "def sanitize_csv_cell(value: Any) -> Any:",
    '    """Neutralize spreadsheet formula injection in exported CSV cells."""',
    "    if value is None or isinstance(value, (int, float)):",
    '        return "" if value is None else value',
    "    text = str(value)",
    "    if text.startswith(FORMULA_PREFIXES):",
    '        return "\'" + text',
    "    return text",
    "",
    "",
    "def validate_options(",
    "    start_date: str,",
    "    end_date: str,",
    "    search_type: str,",
    "    dimensions: list[str],",
    "    aggregation_type: str,",
    "    row_limit: int,",
    "    clamp_floor: bool,",
    ") -> str:",
    '    start_date = parse_iso_date(start_date, "start-date")',
    '    end_date = parse_iso_date(end_date, "end-date")',
    "    if start_date < HISTORY_FLOOR:",
    "        if clamp_floor:",
    "            print(",
    '                f"Warning: start-date {start_date} precedes the generativeAi floor "',
    '                f"({HISTORY_FLOOR}); clamping to {HISTORY_FLOOR}.",',
    "                file=sys.stderr,",
    "            )",
    "            start_date = HISTORY_FLOOR",
    "        else:",
    "            raise SystemExit(",
    '                f"Error: start-date {start_date} precedes the Search Console generativeAi "',
    '                f"history floor ({HISTORY_FLOOR}). Pass --clamp-floor to adjust automatically."',
    "            )",
    "    if start_date > end_date:",
    '        raise SystemExit(f"Error: start-date ({start_date}) must be <= end-date ({end_date}).")',
    "    if search_type not in ALLOWED_SEARCH_TYPES:",
    '        raise SystemExit(f"Error: unsupported type {search_type!r}; choose from {ALLOWED_SEARCH_TYPES}.")',
    '    if "query" in dimensions:',
    "        raise SystemExit(",
    "            \"Error: dimension 'query' is unavailable with scope=generativeAi. \"",
    '            "Use page, country, device, or date instead."',
    "        )",
    "    for dim in dimensions:",
    "        if dim not in ALLOWED_DIMENSIONS:",
    '            raise SystemExit(f"Error: unsupported dimension {dim!r}; choose from {ALLOWED_DIMENSIONS}.")',
    '    if aggregation_type == "byProperty" and "page" in dimensions:',
    "        raise SystemExit(",
    "            \"Error: aggregationType='byProperty' cannot be combined with dimension 'page'. \"",
    "            \"Use 'auto' or 'byPage'.\"",
    "        )",
    "    if not 1 <= row_limit <= 25000:",
    '        raise SystemExit(f"Error: row-limit must be between 1 and 25000, got {row_limit}.")',
    "    return start_date",
    "",
    "",
    "def build_demo_rows(dimensions: list[str], site_url: str) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:",
    '    """Deterministic offline sample rows for testing without Google credentials."""',
    '    base = site_url.removeprefix("sc-domain:").rstrip("/")',
    '    origin = base if base.startswith(("http://", "https://")) else f"https://{base}"',
    "    samples = [",
    '        (f"{origin}/blog/rfc-9457-problem-details-rest-api-errors/", "usa", "MOBILE", "2026-11-12", 42, 12400, 410, 24800),',
    '        (f"{origin}/blog/why-browser-sends-cors-preflight-options/", "usa", "DESKTOP", "2026-11-13", 88, 9850, 690, 19700),',
    '        (f"{origin}/blog/yaml-frontmatter-syntax-traps/", "ind", "MOBILE", "2026-11-14", 19, 6420, 180, 11200),',
    '        (f"{origin}/blog/stale-while-revalidate-vs-must-revalidate/", "gbr", "DESKTOP", "2026-11-15", 165, 5100, 520, 13000),',
    '        (f"{origin}/blog/webhook-hmac-verification-fails-raw-body/", "deu", "MOBILE", "2026-11-16", 11, 3890, 155, 8900),',
    '        (f"{origin}/blog/what-is-ndjson-json-lines-vs-json-array/", "can", "DESKTOP", "2026-11-17", 4, 140, 60, 1200),',
    "    ]",
    "    genai_rows: list[dict[str, Any]] = []",
    "    overall_rows: list[dict[str, Any]] = []",
    "    for page, country, device, date_str, ai_c, ai_i, ov_c, ov_i in samples:",
    '        dim_map = {"page": page, "country": country, "device": device, "date": date_str}',
    "        keys = [dim_map[d] for d in dimensions]",
    '        genai_rows.append({"keys": keys, "clicks": ai_c, "impressions": ai_i, "ctr": ai_c / ai_i})',
    '        overall_rows.append({"keys": keys, "clicks": ov_c, "impressions": ov_i, "ctr": ov_c / ov_i})',
    "    return genai_rows, overall_rows",
    "",
    "",
    "def fetch_scope_rows(",
    "    service: Any,",
    "    site_url: str,",
    "    start_date: str,",
    "    end_date: str,",
    "    search_type: str,",
    "    scope: str,",
    "    dimensions: list[str],",
    "    data_state: str,",
    "    aggregation_type: str,",
    "    row_limit: int,",
    "    page_filter: str,",
    "    page_filter_mode: str,",
    "    max_retries: int = 4,",
    ") -> list[dict[str, Any]]:",
    '    """Paginate searchanalytics.query with retries on HTTP 429/5xx."""',
    "    from googleapiclient.errors import HttpError",
    "",
    "    collected: list[dict[str, Any]] = []",
    "    start_row = 0",
    "    while True:",
    "        body: dict[str, Any] = {",
    '            "startDate": start_date,',
    '            "endDate": end_date,',
    '            "type": search_type,',
    '            "scope": scope,',
    '            "dimensions": dimensions,',
    '            "dataState": data_state,',
    '            "aggregationType": aggregation_type,',
    '            "rowLimit": row_limit,',
    '            "startRow": start_row,',
    "        }",
    '        if page_filter and page_filter_mode == "contains":',
    '            body["dimensionFilterGroups"] = [',
    '                {"groupType": "and", "filters": [{"dimension": "page", "operator": "contains", "expression": page_filter}]}',
    "            ]",
    "        response = None",
    "        for attempt in range(max_retries + 1):",
    "            try:",
    "                response = service.searchanalytics().query(siteUrl=site_url, body=body).execute()",
    "                break",
    "            except HttpError as err:",
    '                status = getattr(err.resp, "status", None)',
    "                if status in RETRYABLE_STATUS_CODES and attempt < max_retries:",
    "                    time.sleep(2 ** attempt)",
    "                    continue",
    "                raise",
    "        assert response is not None",
    '        meta = response.get("metadata") or {}',
    '        incomplete = meta.get("first_incomplete_date") or meta.get("firstIncompleteDate")',
    "        if start_row == 0 and incomplete:",
    '            print(f"Note ({scope}): first_incomplete_date={incomplete}", file=sys.stderr)',
    '        rows = response.get("rows") or []',
    "        collected.extend(rows)",
    "        if len(rows) < row_limit:",
    "            break",
    "        start_row += row_limit",
    "    return collected",
    "",
    "",
    "def build_service(credentials_path: str | None) -> Any:",
    '    """Lazy-import Google client libs so --demo works on pure Python stdlib."""',
    "    try:",
    "        import google.auth",
    "        from google.oauth2 import service_account",
    "        from googleapiclient.discovery import build",
    "    except ImportError as exc:",
    "        raise SystemExit(",
    '            "Missing Google API libraries. Run: pip install google-api-python-client google-auth"',
    "        ) from exc",
    "",
    "    if credentials_path:",
    "        creds = service_account.Credentials.from_service_account_file(",
    "            credentials_path, scopes=[OAUTH_SCOPE]",
    "        )",
    "    else:",
    "        creds, _ = google.auth.default(scopes=[OAUTH_SCOPE])",
    '    return build("searchconsole", "v1", credentials=creds, cache_discovery=False)',
    "",
    "",
    "def analyze_rows(",
    "    genai_rows: list[dict[str, Any]],",
    "    overall_rows: list[dict[str, Any]] | None,",
    "    dimensions: list[str],",
    "    min_impressions: float,",
    "    max_ctr_pct: float,",
    "    page_filter: str,",
    "    page_filter_mode: str,",
    "    sort_by: str,",
    ") -> list[dict[str, Any]]:",
    '    """Filter high-impression, low-CTR AI rows without summing overall + generativeAi."""',
    "    overall_by_key: dict[tuple[str, ...], dict[str, Any]] = {}",
    "    if overall_rows is not None:",
    "        for row in overall_rows:",
    '            overall_by_key[tuple(row.get("keys") or ())] = row',
    "",
    "    regex = None",
    '    if page_filter and page_filter_mode == "regex":',
    "        regex = re.compile(page_filter, re.IGNORECASE)",
    "",
    '    page_idx = dimensions.index("page") if "page" in dimensions else -1',
    "    target_ctr = max_ctr_pct / 100.0",
    "    results: list[dict[str, Any]] = []",
    "    for row in genai_rows:",
    '        keys = list(row.get("keys") or [])',
    '        page_val = keys[page_idx] if 0 <= page_idx < len(keys) else ""',
    "        if page_filter:",
    '            if page_filter_mode == "contains" and page_filter.lower() not in page_val.lower():',
    "                continue",
    "            if regex is not None and not regex.search(page_val):",
    "                continue",
    '        impressions = float(row.get("impressions") or 0)',
    '        clicks = float(row.get("clicks") or 0)',
    '        ctr = float(row["ctr"]) if "ctr" in row else (clicks / impressions if impressions > 0 else 0.0)',
    "        ctr_pct = round(ctr * 100.0, 4)",
    "        if impressions < min_impressions or ctr_pct > max_ctr_pct:",
    "            continue",
    "        ov = overall_by_key.get(tuple(keys))",
    '        ov_imp = float(ov.get("impressions") or 0) if ov else None',
    '        ov_clicks = float(ov.get("clicks") or 0) if ov else None',
    "        ai_share = round((impressions / ov_imp) * 100.0, 2) if (ov_imp and ov_imp > 0) else None",
    "        opportunity = round(max(0.0, impressions * (target_ctr - ctr)), 2)",
    "        record: dict[str, Any] = {}",
    "        for idx, dim in enumerate(dimensions):",
    '            record[dim] = keys[idx] if idx < len(keys) else ""',
    '        record["ai_clicks"] = int(clicks) if clicks.is_integer() else round(clicks, 2)',
    '        record["ai_impressions"] = int(impressions) if impressions.is_integer() else round(impressions, 2)',
    '        record["ai_ctr_pct"] = ctr_pct',
    '        record["overall_clicks"] = (',
    "            (int(ov_clicks) if ov_clicks.is_integer() else round(ov_clicks, 2)) if ov_clicks is not None else None",
    "        )",
    '        record["overall_impressions"] = (',
    "            (int(ov_imp) if ov_imp.is_integer() else round(ov_imp, 2)) if ov_imp is not None else None",
    "        )",
    '        record["ai_impression_share_pct"] = ai_share',
    '        record["opportunity_clicks"] = opportunity',
    "        results.append(record)",
    "",
    "    sort_keys = {",
    '        "impressions": lambda r: (-float(r["ai_impressions"]), r["ai_ctr_pct"]),',
    '        "ctr": lambda r: (r["ai_ctr_pct"], -float(r["ai_impressions"])),',
    '        "clicks": lambda r: (-float(r["ai_clicks"]), -float(r["ai_impressions"])),',
    '        "opportunity": lambda r: (-float(r["opportunity_clicks"]), -float(r["ai_impressions"])),',
    "    }",
    "    results.sort(key=sort_keys[sort_by])",
    "    return results",
    "",
    "",
    "def write_outputs(",
    "    records: list[dict[str, Any]],",
    "    dimensions: list[str],",
    "    output_base: str,",
    "    output_format: str,",
    "    utf8_bom: bool,",
    ") -> list[Path]:",
    "    written: list[Path] = []",
    "    base_path = Path(output_base)",
    "    base_path.parent.mkdir(parents=True, exist_ok=True)",
    "    fieldnames = dimensions + [",
    '        "ai_clicks",',
    '        "ai_impressions",',
    '        "ai_ctr_pct",',
    '        "overall_clicks",',
    '        "overall_impressions",',
    '        "ai_impression_share_pct",',
    '        "opportunity_clicks",',
    "    ]",
    '    if output_format in ("csv", "both"):',
    '        csv_path = base_path.with_suffix(".csv")',
    '        encoding = "utf-8-sig" if utf8_bom else "utf-8"',
    '        with csv_path.open("w", encoding=encoding, newline="") as fh:',
    "            writer = csv.DictWriter(fh, fieldnames=fieldnames)",
    "            writer.writeheader()",
    "            for rec in records:",
    "                writer.writerow({k: sanitize_csv_cell(rec.get(k)) for k in fieldnames})",
    "        written.append(csv_path)",
    '    if output_format in ("json", "both"):',
    '        json_path = base_path.with_suffix(".json")',
    '        with json_path.open("w", encoding="utf-8") as fh:',
    "            json.dump(records, fh, indent=2, ensure_ascii=False)",
    '            fh.write("\\n")',
    "        written.append(json_path)",
    "    return written",
    "",
    "",
    "def main() -> int:",
    '    parser = argparse.ArgumentParser(description="Export high-impression, low-CTR scope=generativeAi pages.")',
    '    parser.add_argument("--site-url", default=DEFAULT_SITE_URL)',
    '    parser.add_argument("--start-date", default=DEFAULT_START_DATE)',
    '    parser.add_argument("--end-date", default=DEFAULT_END_DATE)',
    '    parser.add_argument("--type", dest="search_type", default=DEFAULT_SEARCH_TYPE, choices=ALLOWED_SEARCH_TYPES)',
    '    parser.add_argument("--dimensions", default=",".join(DEFAULT_DIMENSIONS))',
    '    parser.add_argument("--data-state", default=DEFAULT_DATA_STATE, choices=("final", "all"))',
    '    parser.add_argument("--aggregation-type", default=DEFAULT_AGGREGATION_TYPE, choices=("auto", "byPage", "byProperty"))',
    '    parser.add_argument("--row-limit", type=int, default=DEFAULT_ROW_LIMIT)',
    '    parser.add_argument("--min-impressions", type=float, default=DEFAULT_MIN_IMPRESSIONS)',
    '    parser.add_argument("--max-ctr", type=float, default=DEFAULT_MAX_CTR_PCT)',
    '    parser.add_argument("--page-filter", default=DEFAULT_PAGE_FILTER)',
    '    parser.add_argument("--page-filter-mode", default=DEFAULT_PAGE_FILTER_MODE, choices=("contains", "regex"))',
    '    parser.add_argument("--sort-by", default=DEFAULT_SORT_BY, choices=("impressions", "ctr", "clicks", "opportunity"))',
    '    parser.add_argument("--output", default=DEFAULT_OUTPUT_PATH)',
    '    parser.add_argument("--format", dest="output_format", default=DEFAULT_OUTPUT_FORMAT, choices=("csv", "json", "both"))',
    '    parser.add_argument("--credentials", default=None, help="Path to service account JSON (omit for ADC).")',
    '    parser.add_argument("--compare-overall", action="store_true", default=DEFAULT_COMPARE_OVERALL)',
    '    parser.add_argument("--no-compare-overall", action="store_false", dest="compare_overall")',
    '    parser.add_argument("--clamp-floor", action="store_true", default=DEFAULT_CLAMP_FLOOR)',
    '    parser.add_argument("--strict-floor", action="store_false", dest="clamp_floor")',
    '    parser.add_argument("--bom", action="store_true", default=DEFAULT_UTF8_BOM)',
    '    parser.add_argument("--demo", action="store_true", help="Use offline sample rows without calling Google APIs.")',
    "    args = parser.parse_args()",
    "",
    '    dimensions = [d.strip() for d in args.dimensions.split(",") if d.strip()]',
    "    start_date = validate_options(",
    "        args.start_date,",
    "        args.end_date,",
    "        args.search_type,",
    "        dimensions,",
    "        args.aggregation_type,",
    "        args.row_limit,",
    "        args.clamp_floor,",
    "    )",
    "",
    "    if args.demo:",
    "        genai_rows, overall_rows = build_demo_rows(dimensions, args.site_url)",
    "        if not args.compare_overall:",
    "            overall_rows = None",
    "    else:",
    "        service = build_service(args.credentials)",
    "        genai_rows = fetch_scope_rows(",
    '            service, args.site_url, start_date, args.end_date, args.search_type, "generativeAi",',
    "            dimensions, args.data_state, args.aggregation_type, args.row_limit,",
    "            args.page_filter, args.page_filter_mode,",
    "        )",
    "        overall_rows = None",
    "        if args.compare_overall:",
    "            overall_rows = fetch_scope_rows(",
    '                service, args.site_url, start_date, args.end_date, args.search_type, "overall",',
    "                dimensions, args.data_state, args.aggregation_type, args.row_limit,",
    "                args.page_filter, args.page_filter_mode,",
    "            )",
    "",
    "    records = analyze_rows(",
    "        genai_rows, overall_rows, dimensions,",
    "        args.min_impressions, args.max_ctr,",
    "        args.page_filter, args.page_filter_mode, args.sort_by,",
    "    )",
    "    written = write_outputs(records, dimensions, args.output, args.output_format, args.bom)",
    '    mode = "DEMO" if args.demo else "LIVE"',
    '    paths = ", ".join(str(p) for p in written)',
    '    print(f"[{mode}] Exported {len(records)}/{len(genai_rows)} row(s) to {paths}")',
    "    return 0",
    "",
    "",
    'if __name__ == "__main__":',
    "    raise SystemExit(main())",
    "",
  ];
  return lines.join("\n");
}

function buildSetupCommands(cfg: NormalizedGscConfig): string {
  const lines = [
    "# 1. Offline smoke test (zero third-party packages required)",
    "python3 gsc_genai_audit.py --demo",
    "",
    "# 2. Install Google API client libraries for live Search Console queries",
    "python3 -m pip install --upgrade google-api-python-client google-auth",
    "",
    "# 3. Enable the Search Console API in Google Cloud Console and grant",
    `#    your service account Restricted/Full access on ${cfg.siteUrl}`,
    `#    Required OAuth scope: ${OAUTH_READONLY_SCOPE}`,
    "",
    "# 4. Run live export (uses Application Default Credentials if --credentials is omitted)",
    `python3 gsc_genai_audit.py --credentials ./service-account.json --site-url ${shellQuote(cfg.siteUrl)} --start-date ${cfg.startDate} --end-date ${cfg.endDate}`,
    "",
    '# Note: scope="overall" already includes generative AI features.',
    "# Never sum overall + generativeAi totals; use --compare-overall for AI share.",
  ];
  return lines.join("\n");
}

function buildCurlCommand(endpointUrl: string, payload: GscRequestPayload): string {
  const body = JSON.stringify(payload, null, 2);
  return [
    `curl -X POST ${shellQuote(endpointUrl)} \\`,
    '  -H "Authorization: Bearer $GSC_ACCESS_TOKEN" \\',
    '  -H "Content-Type: application/json" \\',
    `  -d ${shellQuote(body)}`,
  ].join("\n");
}

function offsetToLineColumn(raw: string, offset: number): { line: number; column: number } {
  const clamped = Math.max(0, Math.min(offset, raw.length));
  let line = 1;
  let lastNewline = -1;
  for (let i = 0; i < clamped; i += 1) {
    if (raw.charCodeAt(i) === 10) {
      line += 1;
      lastNewline = i;
    }
  }
  return { line, column: clamped - lastNewline };
}

function findFirstJsonErrorOffset(raw: string): number {
  let i = 0;
  const n = raw.length;
  const skipWs = () => {
    while (i < n && (raw[i] === " " || raw[i] === "\t" || raw[i] === "\r" || raw[i] === "\n")) {
      i += 1;
    }
  };
  const expectLit = (lit: string): boolean => {
    if (raw.startsWith(lit, i)) {
      i += lit.length;
      return true;
    }
    return false;
  };
  const parseString = (): boolean => {
    if (raw[i] !== '"') return false;
    i += 1;
    while (i < n) {
      const ch = raw[i];
      if (ch === "\\") {
        i += 2;
        continue;
      }
      if (ch === '"') {
        i += 1;
        return true;
      }
      if (raw.charCodeAt(i) < 0x20) return false;
      i += 1;
    }
    return false;
  };
  const parseNumber = (): boolean => {
    const m = raw.slice(i).match(/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/);
    if (!m) return false;
    i += m[0].length;
    return true;
  };
  const parseValue = (depth: number): boolean => {
    if (depth > 64) return false;
    skipWs();
    const ch = raw[i];
    if (ch === "{") {
      i += 1;
      skipWs();
      if (raw[i] === "}") {
        i += 1;
        return true;
      }
      while (i < n) {
        skipWs();
        if (!parseString()) return false;
        skipWs();
        if (raw[i] !== ":") return false;
        i += 1;
        if (!parseValue(depth + 1)) return false;
        skipWs();
        if (raw[i] === "}") {
          i += 1;
          return true;
        }
        if (raw[i] !== ",") return false;
        i += 1;
      }
      return false;
    }
    if (ch === "[") {
      i += 1;
      skipWs();
      if (raw[i] === "]") {
        i += 1;
        return true;
      }
      while (i < n) {
        if (!parseValue(depth + 1)) return false;
        skipWs();
        if (raw[i] === "]") {
          i += 1;
          return true;
        }
        if (raw[i] !== ",") return false;
        i += 1;
      }
      return false;
    }
    if (ch === '"') return parseString();
    if (ch === "t") return expectLit("true");
    if (ch === "f") return expectLit("false");
    if (ch === "n") return expectLit("null");
    return parseNumber();
  };
  parseValue(0);
  return i;
}

function locateJsonError(raw: string, message: string): { line?: number; column?: number } {
  const lineColMatch = message.match(/line\s+(\d+)\s+column\s+(\d+)/i);
  if (lineColMatch) {
    return { line: Number(lineColMatch[1]), column: Number(lineColMatch[2]) };
  }
  const posMatch = message.match(/position\s+(\d+)/i);
  if (posMatch) {
    const pos = Number(posMatch[1]);
    if (Number.isFinite(pos) && pos >= 0) {
      return offsetToLineColumn(raw, pos);
    }
  }
  return offsetToLineColumn(raw, findFirstJsonErrorOffset(raw));
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function asRows(value: unknown): GscApiRow[] | null {
  if (!Array.isArray(value)) return null;
  const rows: GscApiRow[] = [];
  for (const item of value) {
    if (item === null || typeof item !== "object" || Array.isArray(item)) continue;
    rows.push(item as GscApiRow);
  }
  return rows;
}

/**
 * Parses a pasted Search Console searchanalytics.query JSON response (or a combined
 * { generativeAi: { rows }, overall: { rows } } wrapper) and runs the same
 * high-impression, low-CTR filter locally.
 */
export function analyzeGscRowsJson(
  rawJson: string,
  config: Pick<
    GscAuditConfig,
    | "dimensions"
    | "minImpressions"
    | "maxCtrPct"
    | "pageFilter"
    | "pageFilterMode"
    | "sortBy"
    | "utf8Bom"
  >,
): RowAnalysisResult {
  const trimmed = rawJson.trim();
  if (!trimmed) {
    return {
      ok: false,
      code: "empty_json",
      error: "Paste a Search Console searchanalytics.query JSON response (or load the example).",
    };
  }
  if (new TextEncoder().encode(trimmed).byteLength > MAX_INPUT_BYTES) {
    return {
      ok: false,
      code: "input_too_large",
      error: `JSON input exceeds the ${MAX_INPUT_BYTES}-byte limit.`,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const loc = locateJsonError(trimmed, message);
    return {
      ok: false,
      code: "invalid_json",
      error: `Invalid JSON${loc.line ? ` at Line ${loc.line}, Col ${loc.column}` : ""}: ${message}`,
      ...loc,
    };
  }

  const warnings: AuditDiagnostic[] = [];
  let genaiRows: GscApiRow[] | null = null;
  let overallRows: GscApiRow[] | null = null;
  let firstIncompleteDate: string | null = null;

  if (Array.isArray(parsed)) {
    genaiRows = asRows(parsed);
  } else if (parsed !== null && typeof parsed === "object") {
    const obj = parsed as Record<string, unknown>;
    const meta = obj.metadata as Record<string, unknown> | undefined;
    if (meta && typeof meta === "object") {
      const inc = meta.first_incomplete_date ?? meta.firstIncompleteDate;
      if (typeof inc === "string" && inc) firstIncompleteDate = inc;
    }
    if (
      obj.generativeAi &&
      typeof obj.generativeAi === "object" &&
      !Array.isArray(obj.generativeAi)
    ) {
      const genObj = obj.generativeAi as Record<string, unknown>;
      genaiRows = asRows(genObj.rows);
      if (obj.overall && typeof obj.overall === "object" && !Array.isArray(obj.overall)) {
        overallRows = asRows((obj.overall as Record<string, unknown>).rows);
      }
      if (genObj.metadata && typeof genObj.metadata === "object") {
        const gMeta = genObj.metadata as Record<string, unknown>;
        const inc = gMeta.first_incomplete_date ?? gMeta.firstIncompleteDate;
        if (typeof inc === "string" && inc) firstIncompleteDate = inc;
      }
    } else if ("rows" in obj) {
      genaiRows = asRows(obj.rows);
    }
  }

  if (!genaiRows) {
    return {
      ok: false,
      code: "missing_rows",
      error:
        'Expected a JSON object with a "rows" array, a { "generativeAi": { "rows": [...] }, "overall": { "rows": [...] } } wrapper, or a top-level array of row objects.',
    };
  }

  if (genaiRows.length > MAX_ROWS_ANALYZED) {
    return {
      ok: false,
      code: "too_many_rows",
      error: `Payload contains ${genaiRows.length} rows, exceeding the ${MAX_ROWS_ANALYZED}-row browser limit.`,
    };
  }

  const pageFilter = config.pageFilter.trim();
  let regex: RegExp | null = null;
  if (pageFilter && config.pageFilterMode === "regex") {
    const regexErr = hasUnsafeRegex(pageFilter);
    if (regexErr) {
      return { ok: false, code: "unsafe_page_regex", error: regexErr };
    }
    regex = new RegExp(pageFilter, "i");
  }

  const dims = config.dimensions.filter((d): d is GscDimension =>
    ALLOWED_DIMENSIONS.includes(d as GscDimension),
  );
  const effectiveDims: GscDimension[] = dims.length > 0 ? dims : ["page"];
  const pageIdx = effectiveDims.indexOf("page");
  const countryIdx = effectiveDims.indexOf("country");
  const deviceIdx = effectiveDims.indexOf("device");
  const dateIdx = effectiveDims.indexOf("date");

  const overallMap = new Map<string, GscApiRow>();
  if (overallRows) {
    for (const row of overallRows) {
      const key = (Array.isArray(row.keys) ? row.keys : []).join("\u001f");
      overallMap.set(key, row);
    }
  }

  let totalImpressions = 0;
  let totalClicks = 0;
  let matchedImpressions = 0;
  let matchedClicks = 0;
  let positionFieldSeen = false;
  let aiExceedsOverallCount = 0;
  let formulaRiskCount = 0;
  const targetCtr = config.maxCtrPct / 100;
  const matched: AuditedRow[] = [];

  for (const row of genaiRows) {
    if ("position" in row && row.position !== undefined) positionFieldSeen = true;
    const keys = Array.isArray(row.keys) ? row.keys.map((k) => String(k)) : [];
    const impressions = Math.max(0, asNumber(row.impressions, 0));
    const clicks = Math.max(0, asNumber(row.clicks, 0));
    const ctr =
      typeof row.ctr === "number" && Number.isFinite(row.ctr)
        ? Math.max(0, row.ctr)
        : impressions > 0
          ? clicks / impressions
          : 0;
    totalImpressions += impressions;
    totalClicks += clicks;

    const page = pageIdx >= 0 ? (keys[pageIdx] ?? "") : "";
    const country = countryIdx >= 0 ? (keys[countryIdx] ?? "") : "";
    const device = deviceIdx >= 0 ? (keys[deviceIdx] ?? "") : "";
    const date = dateIdx >= 0 ? (keys[dateIdx] ?? "") : "";

    if (pageFilter) {
      const match =
        config.pageFilterMode === "regex" && regex
          ? regex.test(page)
          : page.toLowerCase().includes(pageFilter.toLowerCase());
      if (!match) continue;
    }

    const ctrPct = Number((ctr * 100).toFixed(4));
    if (impressions < config.minImpressions || ctrPct > config.maxCtrPct) continue;

    const joinKey = keys.join("\u001f");
    const ov = overallRows ? overallMap.get(joinKey) : undefined;
    const overallImpressions = ov ? Math.max(0, asNumber(ov.impressions, 0)) : null;
    const overallClicks = ov ? Math.max(0, asNumber(ov.clicks, 0)) : null;
    const aiImpressionSharePct =
      overallImpressions && overallImpressions > 0
        ? Number(((impressions / overallImpressions) * 100).toFixed(2))
        : null;
    if (overallImpressions !== null && impressions > overallImpressions) {
      aiExceedsOverallCount += 1;
    }

    const risk = keys.some((k) => hasFormulaRisk(k));
    if (risk) formulaRiskCount += 1;

    const opportunityClicks = Number(Math.max(0, impressions * (targetCtr - ctr)).toFixed(2));
    matchedImpressions += impressions;
    matchedClicks += clicks;

    matched.push({
      key: joinKey || `${page}|${country}|${device}|${date}`,
      page,
      country,
      device,
      date,
      clicks,
      impressions,
      ctr,
      ctrPct,
      overallImpressions,
      overallClicks,
      aiImpressionSharePct,
      opportunityClicks,
      hasFormulaRisk: risk,
    });
  }

  matched.sort((a, b) => {
    switch (config.sortBy) {
      case "impressions":
        return b.impressions - a.impressions || a.ctrPct - b.ctrPct;
      case "ctr":
        return a.ctrPct - b.ctrPct || b.impressions - a.impressions;
      case "clicks":
        return b.clicks - a.clicks || b.impressions - a.impressions;
      case "opportunity":
        return b.opportunityClicks - a.opportunityClicks || b.impressions - a.impressions;
      default:
        return 0;
    }
  });

  if (positionFieldSeen) {
    warnings.push({
      level: "warning",
      code: "position_field_present",
      message:
        'A generativeAi row contained a "position" field. Verify the payload actually came from scope="generativeAi", which omits average position.',
    });
  }
  if (aiExceedsOverallCount > 0) {
    warnings.push({
      level: "warning",
      code: "ai_exceeds_overall",
      message: `${aiExceedsOverallCount} row(s) have AI impressions higher than overall impressions. Check that both queries used the same dates, dataState, and filters.`,
    });
  }
  if (formulaRiskCount > 0) {
    warnings.push({
      level: "warning",
      code: "csv_formula_neutralized",
      message: `${formulaRiskCount} row(s) start with =, +, -, @, tab, or CR and were prefixed with a single quote in the CSV export.`,
    });
  }
  if (firstIncompleteDate) {
    warnings.push({
      level: "info",
      code: "incomplete_data",
      message: `API metadata reports first_incomplete_date=${firstIncompleteDate}.`,
    });
  }

  const header = [
    ...effectiveDims,
    "ai_clicks",
    "ai_impressions",
    "ai_ctr_pct",
    "overall_clicks",
    "overall_impressions",
    "ai_impression_share_pct",
    "opportunity_clicks",
  ];
  const csvLines = [header.join(",")];
  for (const row of matched) {
    const dimValues = effectiveDims.map((dim) => csvCell(row[dim], true));
    csvLines.push(
      [
        ...dimValues,
        csvCell(row.clicks, false),
        csvCell(row.impressions, false),
        csvCell(row.ctrPct, false),
        csvCell(row.overallClicks, false),
        csvCell(row.overallImpressions, false),
        csvCell(row.aiImpressionSharePct, false),
        csvCell(row.opportunityClicks, false),
      ].join(","),
    );
  }
  const csvBody = `${csvLines.join("\n")}\n`;
  const csv = config.utf8Bom ? `\uFEFF${csvBody}` : csvBody;

  const summary: RowAnalysisSummary = {
    totalRows: genaiRows.length,
    matchedRows: matched.length,
    filteredOutRows: genaiRows.length - matched.length,
    totalImpressions,
    totalClicks,
    weightedCtrPct:
      totalImpressions > 0 ? Number(((totalClicks / totalImpressions) * 100).toFixed(4)) : 0,
    matchedImpressions,
    matchedClicks,
    matchedCtrPct:
      matchedImpressions > 0 ? Number(((matchedClicks / matchedImpressions) * 100).toFixed(4)) : 0,
    positionFieldSeen,
    overallComparisonUsed: Boolean(overallRows),
    aiExceedsOverallCount,
    formulaRiskCount,
    firstIncompleteDate,
  };

  return {
    ok: true,
    data: {
      rows: matched,
      summary,
      csv,
      json: JSON.stringify({ summary, rows: matched }, null, 2),
      warnings,
    },
  };
}
