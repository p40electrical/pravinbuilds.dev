import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import {
  checkInputBytes,
  fail,
  ok,
  readArguments,
  readEnum,
  readInteger,
  readString,
} from "../../lib/mcp-contract.ts";
import {
  type BentoConfig,
  generateBento,
  MAX_CELL_TEXT_CHARS,
  type MobileReflow,
  OUTPUT_FORMATS,
  type OutputFormat,
  type TabletColumns,
} from "./logic.ts";

const MAX_INPUT_BYTES = 65_536;

export interface BentoMcpOutput {
  format: OutputFormat;
  code: string;
  areaMap: string[];
  stats: Record<string, string | number>;
  warnings: string[];
}

export const toolDefinition: McpToolDefinition<BentoMcpOutput> = {
  name: "css_bento_generator",
  slug: "css-bento-generator",
  description:
    "Generate responsive CSS Grid bento layout code. Accepts a column and row count plus a cell list of 'name: colStart, colSpan, rowStart, rowSpan' lines and returns grid-template-areas CSS, line-placement CSS, HTML, or Tailwind classes with mobile and tablet reflow. Reports the exact line and column for invalid or overlapping cells.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      cells: {
        type: "string",
        description:
          "One cell per line as 'name: colStart, colSpan, rowStart, rowSpan' with 1-based grid line numbers. Lines starting with # are comments.",
      },
      columns: {
        type: "integer",
        minimum: 2,
        maximum: 12,
        default: 6,
        description: "Number of grid columns.",
      },
      rows: {
        type: "integer",
        minimum: 1,
        maximum: 12,
        default: 4,
        description: "Number of grid rows.",
      },
      gap: {
        type: "integer",
        minimum: 0,
        maximum: 64,
        default: 16,
        description: "Gap between cards in px.",
      },
      cardMinHeight: {
        type: "integer",
        minimum: 40,
        maximum: 480,
        default: 120,
        description: "Minimum card height in px.",
      },
      mobileReflow: {
        type: "string",
        enum: ["stack", "two-column", "none"],
        default: "stack",
        description: "How cards reflow below the mobile breakpoint.",
      },
      mobileBreakpoint: {
        type: "integer",
        minimum: 320,
        maximum: 1600,
        default: 640,
        description: "Mobile max-width breakpoint in px.",
      },
      tabletColumns: {
        type: "integer",
        enum: [0, 2, 3],
        default: 0,
        description: "Tablet column count, or 0 to skip the tablet breakpoint.",
      },
      tabletBreakpoint: {
        type: "integer",
        minimum: 320,
        maximum: 1600,
        default: 900,
        description: "Tablet max-width breakpoint in px.",
      },
      format: {
        type: "string",
        enum: ["css-areas", "css-placement", "html", "tailwind"],
        default: "css-areas",
        description: "Output format to return in the code field.",
      },
    },
    required: ["cells"],
    additionalProperties: false,
  },
  annotations: {
    title: "Generate CSS Grid Bento Layout",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const args = readArguments(input);
    if (!args.ok) return args;

    const cells = readString(args.args, "cells", {
      required: true,
      maxLength: MAX_CELL_TEXT_CHARS,
    });
    if (!cells.ok) return cells;

    const tooLarge = checkInputBytes(cells.value, MAX_INPUT_BYTES, "cells");
    if (tooLarge) return tooLarge;

    const columns = readInteger(args.args, "columns", { defaultValue: 6, min: 2, max: 12 });
    if (!columns.ok) return columns;
    const rows = readInteger(args.args, "rows", { defaultValue: 4, min: 1, max: 12 });
    if (!rows.ok) return rows;
    const gap = readInteger(args.args, "gap", { defaultValue: 16, min: 0, max: 64 });
    if (!gap.ok) return gap;
    const cardMinHeight = readInteger(args.args, "cardMinHeight", {
      defaultValue: 120,
      min: 40,
      max: 480,
    });
    if (!cardMinHeight.ok) return cardMinHeight;
    const mobileReflow = readEnum<MobileReflow>(
      args.args,
      "mobileReflow",
      ["stack", "two-column", "none"],
      "stack",
    );
    if (!mobileReflow.ok) return mobileReflow;
    const mobileBreakpoint = readInteger(args.args, "mobileBreakpoint", {
      defaultValue: 640,
      min: 320,
      max: 1600,
    });
    if (!mobileBreakpoint.ok) return mobileBreakpoint;
    const tabletColumns = readEnum<TabletColumns>(args.args, "tabletColumns", [0, 2, 3], 0);
    if (!tabletColumns.ok) return tabletColumns;
    const tabletBreakpoint = readInteger(args.args, "tabletBreakpoint", {
      defaultValue: 900,
      min: 320,
      max: 1600,
    });
    if (!tabletBreakpoint.ok) return tabletBreakpoint;
    const format = readEnum<OutputFormat>(args.args, "format", OUTPUT_FORMATS, "css-areas");
    if (!format.ok) return format;

    const config: BentoConfig = {
      columns: columns.value,
      rows: rows.value,
      gap: gap.value,
      cardMinHeight: cardMinHeight.value,
      cells: cells.value,
      mobileReflow: mobileReflow.value,
      mobileBreakpoint: mobileBreakpoint.value,
      tabletColumns: tabletColumns.value,
      tabletBreakpoint: tabletBreakpoint.value,
      format: format.value,
    };

    const result = generateBento(config);
    if (!result.ok) {
      return fail(result.error, {
        line: result.line,
        column: result.column,
        field: result.field,
      });
    }

    return ok<BentoMcpOutput>(
      {
        format: result.config.format,
        code: result.code,
        areaMap: result.areaMap.map((row) => row.join(" ")),
        stats: {
          columns: result.stats.columns,
          rows: result.stats.rows,
          cellCount: result.stats.cellCount,
          coveredCells: result.stats.coveredCells,
          emptyCells: result.stats.emptyCells,
          fillPercent: result.stats.fillPercent,
        },
        warnings: result.warnings,
      },
      { format: result.config.format, cellCount: result.stats.cellCount },
    );
  },
};
