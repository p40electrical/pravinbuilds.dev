import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import {
  checkInputBytes,
  fail,
  ok,
  readArguments,
  readBoolean,
  readEnum,
  readInteger,
  readString,
  readStringArray,
} from "../../lib/mcp-contract.ts";
import {
  ALLOWED_AGGREGATION_TYPES,
  ALLOWED_DATA_STATES,
  ALLOWED_DIMENSIONS,
  ALLOWED_FILTER_MODES,
  ALLOWED_OUTPUT_FORMATS,
  ALLOWED_SEARCH_TYPES,
  ALLOWED_SORT_BY,
  DEFAULT_CONFIG,
  generateGscAuditBundle,
  MAX_FILTER_LENGTH,
  MAX_INPUT_BYTES,
  MAX_ROW_LIMIT,
  MIN_ROW_LIMIT,
} from "./logic.ts";

function readNumberArg(
  args: Record<string, unknown>,
  key: string,
  defaultValue: number,
  min: number,
  max?: number,
): { ok: true; value: number } | { ok: false; error: string; field: string } {
  const raw = args[key];
  if (raw === undefined || raw === null) return { ok: true, value: defaultValue };
  if (typeof raw !== "number" || !Number.isFinite(raw)) {
    return { ok: false, error: `"${key}" must be a finite number.`, field: key };
  }
  if (raw < min) {
    return { ok: false, error: `"${key}" must be at least ${min}.`, field: key };
  }
  if (max !== undefined && raw > max) {
    return { ok: false, error: `"${key}" must be at most ${max}.`, field: key };
  }
  return { ok: true, value: raw };
}

export const toolDefinition: McpToolDefinition = {
  name: "gsc_generative_ai_audit_cli",
  slug: "gsc-generative-ai-audit-cli",
  description:
    "Validate Google Search Console Search Analytics API scope=generativeAi parameters (including the May 18, 2026 history floor and dimension rules) and generate a single-file gsc_genai_audit.py CLI with an offline --demo mode, API request JSON, and setup commands.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      siteUrl: {
        type: "string",
        description:
          "Search Console property URL (sc-domain:example.com, https://example.com/, or sc-creator-profile:<id>).",
        default: DEFAULT_CONFIG.siteUrl,
      },
      startDate: {
        type: "string",
        description: "Start date in YYYY-MM-DD format. generativeAi history starts 2026-05-18.",
        default: DEFAULT_CONFIG.startDate,
      },
      endDate: {
        type: "string",
        description: "End date in YYYY-MM-DD format.",
        default: DEFAULT_CONFIG.endDate,
      },
      searchType: {
        type: "string",
        enum: [...ALLOWED_SEARCH_TYPES],
        description: "Search type supported by scope=generativeAi.",
        default: DEFAULT_CONFIG.searchType,
      },
      dimensions: {
        type: "array",
        items: { type: "string", enum: [...ALLOWED_DIMENSIONS] },
        minItems: 1,
        maxItems: 4,
        description: "Dimensions to group by. 'query' is forbidden under scope=generativeAi.",
        default: DEFAULT_CONFIG.dimensions,
      },
      dataState: {
        type: "string",
        enum: [...ALLOWED_DATA_STATES],
        description:
          "Return finalized rows only ('final') or include incomplete recent data ('all').",
        default: DEFAULT_CONFIG.dataState,
      },
      aggregationType: {
        type: "string",
        enum: [...ALLOWED_AGGREGATION_TYPES],
        description: "Aggregation mode; 'byProperty' cannot be paired with 'page'.",
        default: DEFAULT_CONFIG.aggregationType,
      },
      rowLimit: {
        type: "integer",
        minimum: MIN_ROW_LIMIT,
        maximum: MAX_ROW_LIMIT,
        description: "Rows per paginated API request (1–25000).",
        default: DEFAULT_CONFIG.rowLimit,
      },
      minImpressions: {
        type: "number",
        minimum: 0,
        description: "Minimum AI impressions threshold for export.",
        default: DEFAULT_CONFIG.minImpressions,
      },
      maxCtrPct: {
        type: "number",
        minimum: 0,
        maximum: 100,
        description: "Maximum AI CTR percentage (0–100) for low-CTR export.",
        default: DEFAULT_CONFIG.maxCtrPct,
      },
      pageFilter: {
        type: "string",
        maxLength: MAX_FILTER_LENGTH,
        description: "Optional page substring or regex filter.",
        default: DEFAULT_CONFIG.pageFilter,
      },
      pageFilterMode: {
        type: "string",
        enum: [...ALLOWED_FILTER_MODES],
        description: "Whether pageFilter is a literal substring ('contains') or regex.",
        default: DEFAULT_CONFIG.pageFilterMode,
      },
      sortBy: {
        type: "string",
        enum: [...ALLOWED_SORT_BY],
        description: "Sort order for exported rows.",
        default: DEFAULT_CONFIG.sortBy,
      },
      outputFormat: {
        type: "string",
        enum: [...ALLOWED_OUTPUT_FORMATS],
        description: "Export file format produced by the CLI.",
        default: DEFAULT_CONFIG.outputFormat,
      },
      outputPath: {
        type: "string",
        description: "Relative output path stem (no extension).",
        default: DEFAULT_CONFIG.outputPath,
      },
      compareOverall: {
        type: "boolean",
        description:
          "Fetch scope='overall' side by side to compute AI share without double-counting.",
        default: DEFAULT_CONFIG.compareOverall,
      },
      clampHistoryFloor: {
        type: "boolean",
        description: "Clamp startDate earlier than 2026-05-18 instead of failing validation.",
        default: DEFAULT_CONFIG.clampHistoryFloor,
      },
      utf8Bom: {
        type: "boolean",
        description: "Prefix exported CSV with a UTF-8 BOM for spreadsheet compatibility.",
        default: DEFAULT_CONFIG.utf8Bom,
      },
    },
  },
  annotations: {
    title: "GSC generativeAi Audit CLI",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input: unknown) {
    const parsed = readArguments(input);
    if (!parsed.ok) return parsed;
    const args = parsed.args;

    const allowedKeys = new Set([
      "siteUrl",
      "startDate",
      "endDate",
      "searchType",
      "dimensions",
      "dataState",
      "aggregationType",
      "rowLimit",
      "minImpressions",
      "maxCtrPct",
      "pageFilter",
      "pageFilterMode",
      "sortBy",
      "outputFormat",
      "outputPath",
      "compareOverall",
      "clampHistoryFloor",
      "utf8Bom",
    ]);
    for (const key of Object.keys(args)) {
      if (!allowedKeys.has(key)) {
        return fail(`Unknown argument "${key}".`, { field: key });
      }
    }

    const sizeErr = checkInputBytes(JSON.stringify(args), MAX_INPUT_BYTES, "arguments");
    if (sizeErr) return sizeErr;

    const siteUrl = readString(args, "siteUrl", {
      defaultValue: DEFAULT_CONFIG.siteUrl,
      maxLength: 512,
    });
    if (!siteUrl.ok) return siteUrl;
    const startDate = readString(args, "startDate", {
      defaultValue: DEFAULT_CONFIG.startDate,
      maxLength: 32,
    });
    if (!startDate.ok) return startDate;
    const endDate = readString(args, "endDate", {
      defaultValue: DEFAULT_CONFIG.endDate,
      maxLength: 32,
    });
    if (!endDate.ok) return endDate;
    const searchType = readEnum(
      args,
      "searchType",
      ALLOWED_SEARCH_TYPES,
      DEFAULT_CONFIG.searchType,
    );
    if (!searchType.ok) return searchType;
    const dimensions = readStringArray(args, "dimensions", {
      defaultValue: [...DEFAULT_CONFIG.dimensions],
      maxItems: 8,
      maxLength: 32,
    });
    if (!dimensions.ok) return dimensions;
    const dataState = readEnum(args, "dataState", ALLOWED_DATA_STATES, DEFAULT_CONFIG.dataState);
    if (!dataState.ok) return dataState;
    const aggregationType = readEnum(
      args,
      "aggregationType",
      ALLOWED_AGGREGATION_TYPES,
      DEFAULT_CONFIG.aggregationType,
    );
    if (!aggregationType.ok) return aggregationType;
    const rowLimit = readInteger(args, "rowLimit", {
      defaultValue: DEFAULT_CONFIG.rowLimit,
      min: MIN_ROW_LIMIT,
      max: MAX_ROW_LIMIT,
    });
    if (!rowLimit.ok) return rowLimit;
    const minImpressions = readNumberArg(args, "minImpressions", DEFAULT_CONFIG.minImpressions, 0);
    if (!minImpressions.ok) return fail(minImpressions.error, { field: minImpressions.field });
    const maxCtrPct = readNumberArg(args, "maxCtrPct", DEFAULT_CONFIG.maxCtrPct, 0, 100);
    if (!maxCtrPct.ok) return fail(maxCtrPct.error, { field: maxCtrPct.field });
    const pageFilter = readString(args, "pageFilter", {
      defaultValue: DEFAULT_CONFIG.pageFilter,
      maxLength: MAX_FILTER_LENGTH,
    });
    if (!pageFilter.ok) return pageFilter;
    const pageFilterMode = readEnum(
      args,
      "pageFilterMode",
      ALLOWED_FILTER_MODES,
      DEFAULT_CONFIG.pageFilterMode,
    );
    if (!pageFilterMode.ok) return pageFilterMode;
    const sortBy = readEnum(args, "sortBy", ALLOWED_SORT_BY, DEFAULT_CONFIG.sortBy);
    if (!sortBy.ok) return sortBy;
    const outputFormat = readEnum(
      args,
      "outputFormat",
      ALLOWED_OUTPUT_FORMATS,
      DEFAULT_CONFIG.outputFormat,
    );
    if (!outputFormat.ok) return outputFormat;
    const outputPath = readString(args, "outputPath", {
      defaultValue: DEFAULT_CONFIG.outputPath,
      maxLength: 140,
    });
    if (!outputPath.ok) return outputPath;
    const compareOverall = readBoolean(args, "compareOverall", DEFAULT_CONFIG.compareOverall);
    if (!compareOverall.ok) return compareOverall;
    const clampHistoryFloor = readBoolean(
      args,
      "clampHistoryFloor",
      DEFAULT_CONFIG.clampHistoryFloor,
    );
    if (!clampHistoryFloor.ok) return clampHistoryFloor;
    const utf8Bom = readBoolean(args, "utf8Bom", DEFAULT_CONFIG.utf8Bom);
    if (!utf8Bom.ok) return utf8Bom;

    const result = generateGscAuditBundle({
      siteUrl: siteUrl.value,
      startDate: startDate.value,
      endDate: endDate.value,
      searchType: searchType.value,
      dimensions: dimensions.value,
      dataState: dataState.value,
      aggregationType: aggregationType.value,
      rowLimit: rowLimit.value,
      minImpressions: minImpressions.value,
      maxCtrPct: maxCtrPct.value,
      pageFilter: pageFilter.value,
      pageFilterMode: pageFilterMode.value,
      sortBy: sortBy.value,
      outputFormat: outputFormat.value,
      outputPath: outputPath.value,
      compareOverall: compareOverall.value,
      clampHistoryFloor: clampHistoryFloor.value,
      utf8Bom: utf8Bom.value,
    });

    if (!result.ok) {
      return fail(result.error, { code: result.code, field: result.field });
    }

    return ok(result.data, result.data.stats);
  },
};
