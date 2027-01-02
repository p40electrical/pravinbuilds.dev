/**
 * Pure CSS Grid bento layout generator.
 * No React, DOM, or browser imports so the same code runs in the tab, Vitest, and the MCP adapter.
 */

export type MobileReflow = "stack" | "two-column" | "none";
export type TabletColumns = 0 | 2 | 3;
export type OutputFormat = "css-areas" | "css-placement" | "html" | "tailwind";

export interface BentoConfig {
  columns: number;
  rows: number;
  gap: number;
  cardMinHeight: number;
  cells: string;
  mobileReflow: MobileReflow;
  mobileBreakpoint: number;
  tabletColumns: TabletColumns;
  tabletBreakpoint: number;
  format: OutputFormat;
}

export interface BentoCell {
  name: string;
  colStart: number;
  colSpan: number;
  rowStart: number;
  rowSpan: number;
  line: number;
}

export interface BentoStats {
  columns: number;
  rows: number;
  cellCount: number;
  totalCells: number;
  coveredCells: number;
  emptyCells: number;
  fillPercent: number;
  largestCell: string;
  largestCellArea: number;
  mobileReflow: MobileReflow;
  tabletColumns: TabletColumns;
}

export interface BentoSuccess {
  ok: true;
  config: BentoConfig;
  cells: BentoCell[];
  areaMap: string[][];
  outputs: Record<OutputFormat, string>;
  code: string;
  stats: BentoStats;
  warnings: string[];
}

export interface BentoFailure {
  ok: false;
  error: string;
  field?: string;
  line?: number;
  column?: number;
}

export type BentoOutcome = BentoSuccess | BentoFailure;

export interface BentoPreset {
  id: string;
  label: string;
  description: string;
  config: BentoConfig;
}

export const MIN_COLUMNS = 2;
export const MAX_COLUMNS = 12;
export const MIN_ROWS = 1;
export const MAX_ROWS = 12;
export const MAX_GAP = 64;
export const MIN_CARD_MIN_HEIGHT = 40;
export const MAX_CARD_MIN_HEIGHT = 480;
export const MIN_BREAKPOINT = 320;
export const MAX_BREAKPOINT = 1600;
export const MAX_CELLS = 48;
export const MAX_CELL_TEXT_CHARS = 8_000;
export const MAX_CELL_NAME_LENGTH = 24;

export const MOBILE_REFLOWS: readonly MobileReflow[] = ["stack", "two-column", "none"];
export const TABLET_COLUMNS: readonly TabletColumns[] = [0, 2, 3];
export const OUTPUT_FORMATS: readonly OutputFormat[] = [
  "css-areas",
  "css-placement",
  "html",
  "tailwind",
];

const OUTPUT_FORMAT_LABELS: Record<OutputFormat, string> = {
  "css-areas": "CSS (grid-template-areas)",
  "css-placement": "CSS (line placement)",
  html: "HTML + CSS",
  tailwind: "Tailwind classes",
};

export function getFormatLabel(format: OutputFormat): string {
  return OUTPUT_FORMAT_LABELS[format];
}

const NAME_RE = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const RESERVED_NAMES = new Set([
  "span",
  "auto",
  "inherit",
  "initial",
  "unset",
  "revert",
  "revert-layer",
  "none",
  "default",
  "and",
  "or",
  "not",
  "only",
]);

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isIntegerInRange(value: unknown, min: number, max: number): value is number {
  return isFiniteNumber(value) && Number.isInteger(value) && value >= min && value <= max;
}

function titleCase(name: string): string {
  return name
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function formatAreaRows(areaMap: string[][]): string[] {
  const columnCount = areaMap[0]?.length ?? 0;
  const widths: number[] = [];
  for (let column = 0; column < columnCount; column += 1) {
    widths[column] = Math.max(1, ...areaMap.map((row) => row[column].length));
  }
  return areaMap.map((row) => {
    const text = row
      .map((token, column) => token.padEnd(widths[column], " "))
      .join(" ")
      .trimEnd();
    return `    "${text}"`;
  });
}

interface ParsedCells {
  ok: true;
  cells: BentoCell[];
  areaMap: string[][];
}

function parseCells(text: unknown, columns: number, rows: number): ParsedCells | BentoFailure {
  if (typeof text !== "string") {
    return { ok: false, error: "The cell list must be text.", field: "cells" };
  }
  if (text.length > MAX_CELL_TEXT_CHARS) {
    return {
      ok: false,
      error: `The cell list is ${text.length} characters; keep it under ${MAX_CELL_TEXT_CHARS}.`,
      field: "cells",
    };
  }

  const lines = text.split(/\r?\n/);
  const cells: BentoCell[] = [];
  const seen = new Map<string, number>();

  for (let index = 0; index < lines.length; index += 1) {
    const raw = lines[index];
    const lineNumber = index + 1;
    const trimmed = raw.trim();
    if (trimmed === "" || trimmed.startsWith("#")) continue;

    const colon = raw.indexOf(":");
    if (colon === -1) {
      return {
        ok: false,
        error: `Line ${lineNumber}, column 1: expected "name: colStart, colSpan, rowStart, rowSpan".`,
        field: "cells",
        line: lineNumber,
        column: 1,
      };
    }

    const rawName = raw.slice(0, colon);
    const name = rawName.trim();
    const nameOffset = rawName.indexOf(name);
    const nameColumn = name.length === 0 ? 1 : nameOffset + 1;

    if (name.length === 0) {
      return {
        ok: false,
        error: `Line ${lineNumber}, column 1: cell name is missing before the colon.`,
        field: "cells",
        line: lineNumber,
        column: 1,
      };
    }
    if (name.length > MAX_CELL_NAME_LENGTH) {
      return {
        ok: false,
        error: `Line ${lineNumber}, column ${nameColumn}: cell name "${name.slice(0, 12)}..." is longer than ${MAX_CELL_NAME_LENGTH} characters.`,
        field: "cells",
        line: lineNumber,
        column: nameColumn,
      };
    }
    if (!NAME_RE.test(name)) {
      return {
        ok: false,
        error: `Line ${lineNumber}, column ${nameColumn}: cell name "${name}" must start with a lowercase letter and use only lowercase letters, digits, and single hyphens (for example "feature-grid-2").`,
        field: "cells",
        line: lineNumber,
        column: nameColumn,
      };
    }
    if (RESERVED_NAMES.has(name)) {
      return {
        ok: false,
        error: `Line ${lineNumber}, column ${nameColumn}: "${name}" is a reserved CSS keyword and cannot be used as a grid area name.`,
        field: "cells",
        line: lineNumber,
        column: nameColumn,
      };
    }
    const previousLine = seen.get(name);
    if (previousLine !== undefined) {
      return {
        ok: false,
        error: `Line ${lineNumber}, column ${nameColumn}: cell name "${name}" is already defined on line ${previousLine}.`,
        field: "cells",
        line: lineNumber,
        column: nameColumn,
      };
    }

    const rest = raw.slice(colon + 1);
    const tokens: { text: string; column: number }[] = [];
    for (const match of rest.matchAll(/[^\s,]+/g)) {
      tokens.push({
        text: match[0],
        column: colon + 2 + (match.index ?? 0),
      });
    }

    if (tokens.length !== 4) {
      return {
        ok: false,
        error: `Line ${lineNumber}, column ${colon + 2}: expected 4 numbers (colStart, colSpan, rowStart, rowSpan) after the colon, found ${tokens.length}.`,
        field: "cells",
        line: lineNumber,
        column: colon + 2,
      };
    }

    const numbers: number[] = [];
    for (const token of tokens) {
      if (!/^\d{1,2}$/.test(token.text)) {
        return {
          ok: false,
          error: `Line ${lineNumber}, column ${token.column}: "${token.text}" is not a whole number between 1 and ${Math.max(columns, rows)}.`,
          field: "cells",
          line: lineNumber,
          column: token.column,
        };
      }
      numbers.push(Number(token.text));
    }

    const [colStart, colSpan, rowStart, rowSpan] = numbers;
    if (colSpan < 1 || rowSpan < 1) {
      return {
        ok: false,
        error: `Line ${lineNumber}, column ${colon + 2}: spans must be at least 1.`,
        field: "cells",
        line: lineNumber,
        column: colon + 2,
      };
    }
    if (colStart < 1 || colStart + colSpan - 1 > columns) {
      return {
        ok: false,
        error: `Line ${lineNumber}, column ${tokens[0].column}: columns ${colStart} to ${colStart + colSpan - 1} fall outside the ${columns}-column grid.`,
        field: "cells",
        line: lineNumber,
        column: tokens[0].column,
      };
    }
    if (rowStart < 1 || rowStart + rowSpan - 1 > rows) {
      return {
        ok: false,
        error: `Line ${lineNumber}, column ${tokens[2].column}: rows ${rowStart} to ${rowStart + rowSpan - 1} fall outside the ${rows}-row grid.`,
        field: "cells",
        line: lineNumber,
        column: tokens[2].column,
      };
    }

    seen.set(name, lineNumber);
    cells.push({ name, colStart, colSpan, rowStart, rowSpan, line: lineNumber });
  }

  if (cells.length === 0) {
    return {
      ok: false,
      error: 'Add at least one cell: one per line as "name: colStart, colSpan, rowStart, rowSpan".',
      field: "cells",
    };
  }
  if (cells.length > MAX_CELLS) {
    return {
      ok: false,
      error: `A bento grid supports at most ${MAX_CELLS} cells; this list has ${cells.length}.`,
      field: "cells",
    };
  }

  const areaMap: string[][] = Array.from({ length: rows }, () =>
    Array.from({ length: columns }, () => "."),
  );

  for (const cell of cells) {
    for (let row = cell.rowStart; row < cell.rowStart + cell.rowSpan; row += 1) {
      for (let column = cell.colStart; column < cell.colStart + cell.colSpan; column += 1) {
        const occupant = areaMap[row - 1][column - 1];
        if (occupant !== ".") {
          return {
            ok: false,
            error: `Line ${cell.line}: cell "${cell.name}" overlaps cell "${occupant}" at column ${column}, row ${row}.`,
            field: "cells",
            line: cell.line,
            column: 1,
          };
        }
        areaMap[row - 1][column - 1] = cell.name;
      }
    }
  }

  return { ok: true, cells, areaMap };
}

function mobileSpan(cell: BentoCell, columns: number): number {
  return Math.min(cell.colSpan, columns);
}

function buildAreaCss(config: BentoConfig, cells: BentoCell[], areaMap: string[][]): string {
  const lines: string[] = [];
  lines.push(
    `/* Bento grid: ${config.columns} columns x ${config.rows} rows, ${cells.length} cards */`,
  );
  lines.push(".bento {");
  lines.push("  display: grid;");
  lines.push(`  grid-template-columns: repeat(${config.columns}, minmax(0, 1fr));`);
  lines.push(
    `  grid-template-rows: repeat(${config.rows}, minmax(${config.cardMinHeight}px, auto));`,
  );
  lines.push("  grid-template-areas:");
  const areaRows = formatAreaRows(areaMap);
  areaRows.forEach((row, index) => {
    lines.push(index === areaRows.length - 1 ? `${row};` : row);
  });
  lines.push(`  gap: ${config.gap}px;`);
  lines.push("}");
  lines.push("");
  lines.push(".bento > * {");
  lines.push("  min-width: 0;");
  lines.push("}");
  lines.push("");
  for (const cell of cells) {
    lines.push(`.bento-${cell.name} {`);
    lines.push(`  grid-area: ${cell.name};`);
    lines.push("}");
  }

  if (config.tabletColumns > 0) {
    lines.push("");
    lines.push(`@media (max-width: ${config.tabletBreakpoint}px) {`);
    lines.push("  .bento {");
    lines.push(`    grid-template-columns: repeat(${config.tabletColumns}, minmax(0, 1fr));`);
    lines.push("    grid-template-rows: none;");
    lines.push("    grid-template-areas: none;");
    lines.push(`    grid-auto-rows: minmax(${config.cardMinHeight}px, auto);`);
    lines.push("  }");
    lines.push("");
    lines.push("  .bento > * {");
    lines.push("    grid-area: auto;");
    lines.push("  }");
    for (const cell of cells) {
      lines.push("");
      lines.push(`  .bento-${cell.name} {`);
      lines.push(`    grid-column: span ${mobileSpan(cell, config.tabletColumns)};`);
      lines.push("  }");
    }
    lines.push("}");
  }

  if (config.mobileReflow !== "none") {
    lines.push("");
    lines.push(`@media (max-width: ${config.mobileBreakpoint}px) {`);
    if (config.mobileReflow === "stack") {
      lines.push("  .bento {");
      lines.push("    grid-template-columns: 1fr;");
      lines.push("    grid-template-rows: none;");
      lines.push("    grid-template-areas: none;");
      lines.push("    grid-auto-rows: auto;");
      lines.push("  }");
      lines.push("");
      lines.push("  .bento > * {");
      lines.push("    grid-area: auto;");
      lines.push("    grid-column: 1 / -1;");
      lines.push("    grid-row: auto;");
      lines.push("  }");
    } else {
      lines.push("  .bento {");
      lines.push("    grid-template-columns: repeat(2, minmax(0, 1fr));");
      lines.push("    grid-template-rows: none;");
      lines.push("    grid-template-areas: none;");
      lines.push("    grid-auto-rows: auto;");
      lines.push("  }");
      lines.push("");
      lines.push("  .bento > * {");
      lines.push("    grid-area: auto;");
      lines.push("    grid-row: auto;");
      lines.push("  }");
      for (const cell of cells) {
        lines.push("");
        lines.push(`  .bento-${cell.name} {`);
        lines.push(`    grid-column: span ${mobileSpan(cell, 2)};`);
        lines.push("  }");
      }
    }
    lines.push("}");
  }

  return lines.join("\n");
}

function buildPlacementCss(config: BentoConfig, cells: BentoCell[]): string {
  const lines: string[] = [];
  lines.push(
    `/* Bento grid: ${config.columns} columns x ${config.rows} rows, ${cells.length} cards */`,
  );
  lines.push(".bento {");
  lines.push("  display: grid;");
  lines.push(`  grid-template-columns: repeat(${config.columns}, minmax(0, 1fr));`);
  lines.push(`  grid-auto-rows: minmax(${config.cardMinHeight}px, auto);`);
  lines.push(`  gap: ${config.gap}px;`);
  lines.push("}");
  lines.push("");
  lines.push(".bento > * {");
  lines.push("  min-width: 0;");
  lines.push("}");
  lines.push("");
  for (const cell of cells) {
    lines.push(`.bento-${cell.name} {`);
    lines.push(`  grid-column: ${cell.colStart} / span ${cell.colSpan};`);
    lines.push(`  grid-row: ${cell.rowStart} / span ${cell.rowSpan};`);
    lines.push("}");
  }

  if (config.tabletColumns > 0) {
    lines.push("");
    lines.push(`@media (max-width: ${config.tabletBreakpoint}px) {`);
    lines.push("  .bento {");
    lines.push(`    grid-template-columns: repeat(${config.tabletColumns}, minmax(0, 1fr));`);
    lines.push("  }");
    for (const cell of cells) {
      lines.push("");
      lines.push(`  .bento-${cell.name} {`);
      lines.push(`    grid-column: span ${mobileSpan(cell, config.tabletColumns)};`);
      lines.push("    grid-row: auto;");
      lines.push("  }");
    }
    lines.push("}");
  }

  if (config.mobileReflow !== "none") {
    lines.push("");
    lines.push(`@media (max-width: ${config.mobileBreakpoint}px) {`);
    if (config.mobileReflow === "stack") {
      lines.push("  .bento {");
      lines.push("    grid-template-columns: 1fr;");
      lines.push("    grid-auto-rows: auto;");
      lines.push("  }");
      lines.push("");
      lines.push("  .bento > * {");
      lines.push("    grid-column: 1 / -1;");
      lines.push("    grid-row: auto;");
      lines.push("  }");
    } else {
      lines.push("  .bento {");
      lines.push("    grid-template-columns: repeat(2, minmax(0, 1fr));");
      lines.push("    grid-auto-rows: auto;");
      lines.push("  }");
      for (const cell of cells) {
        lines.push("");
        lines.push(`  .bento-${cell.name} {`);
        lines.push(`    grid-column: span ${mobileSpan(cell, 2)};`);
        lines.push("    grid-row: auto;");
        lines.push("  }");
      }
    }
    lines.push("}");
  }

  return lines.join("\n");
}

const CARD_CSS = [
  ".bento-card {",
  "  display: flex;",
  "  flex-direction: column;",
  "  justify-content: flex-end;",
  "  min-width: 0;",
  "  padding: 20px;",
  "  border: 1px solid rgb(15 23 42 / 0.1);",
  "  border-radius: 16px;",
  "  background: rgb(255 255 255);",
  "  color: rgb(15 23 42);",
  "}",
  "",
  ".bento-card h2 {",
  "  margin: 0;",
  "  font-size: 1.125rem;",
  "  line-height: 1.3;",
  "}",
  "",
  ".bento-card p {",
  "  margin: 6px 0 0;",
  "  font-size: 0.875rem;",
  "  line-height: 1.5;",
  "  opacity: 0.75;",
  "}",
].join("\n");

function buildHtml(cells: BentoCell[], areaCss: string): string {
  const lines: string[] = [];
  lines.push("<style>");
  lines.push(areaCss);
  lines.push("");
  lines.push(CARD_CSS);
  lines.push("</style>");
  lines.push("");
  lines.push('<section class="bento" aria-label="Bento grid">');
  for (const cell of cells) {
    lines.push(`  <article class="bento-card bento-${cell.name}">`);
    lines.push(`    <h2>${titleCase(cell.name)}</h2>`);
    lines.push("    <p>Replace with your headline, visual, or metric.</p>");
    lines.push("  </article>");
  }
  lines.push("</section>");
  return lines.join("\n");
}

function buildTailwind(config: BentoConfig, cells: BentoCell[]): string {
  const sectionClasses = [
    "grid",
    `grid-cols-${config.columns}`,
    `auto-rows-[minmax(${config.cardMinHeight}px,auto)]`,
    `gap-[${config.gap}px]`,
  ];
  if (config.tabletColumns > 0) {
    sectionClasses.push(`max-[${config.tabletBreakpoint}px]:grid-cols-${config.tabletColumns}`);
  }
  if (config.mobileReflow === "stack") {
    sectionClasses.push(
      `max-[${config.mobileBreakpoint}px]:grid-cols-1`,
      `max-[${config.mobileBreakpoint}px]:auto-rows-auto`,
    );
  } else if (config.mobileReflow === "two-column") {
    sectionClasses.push(
      `max-[${config.mobileBreakpoint}px]:grid-cols-2`,
      `max-[${config.mobileBreakpoint}px]:auto-rows-auto`,
    );
  }

  const lines: string[] = [];
  lines.push(
    "<!-- Responsive utilities use max-[...] variants; keep the smaller breakpoint last. -->",
  );
  lines.push(`<section class="${sectionClasses.join(" ")}">`);

  for (const cell of cells) {
    const classes = [
      `col-start-${cell.colStart}`,
      `col-span-${cell.colSpan}`,
      `row-start-${cell.rowStart}`,
      `row-span-${cell.rowSpan}`,
    ];
    if (config.tabletColumns > 0) {
      classes.push(
        `max-[${config.tabletBreakpoint}px]:col-start-auto`,
        `max-[${config.tabletBreakpoint}px]:col-span-${mobileSpan(cell, config.tabletColumns)}`,
        `max-[${config.tabletBreakpoint}px]:row-start-auto`,
        `max-[${config.tabletBreakpoint}px]:row-span-auto`,
      );
    }
    if (config.mobileReflow === "stack") {
      classes.push(
        `max-[${config.mobileBreakpoint}px]:col-start-auto`,
        `max-[${config.mobileBreakpoint}px]:col-span-1`,
        `max-[${config.mobileBreakpoint}px]:row-start-auto`,
        `max-[${config.mobileBreakpoint}px]:row-span-auto`,
      );
    } else if (config.mobileReflow === "two-column") {
      classes.push(
        `max-[${config.mobileBreakpoint}px]:col-start-auto`,
        `max-[${config.mobileBreakpoint}px]:col-span-${mobileSpan(cell, 2)}`,
        `max-[${config.mobileBreakpoint}px]:row-start-auto`,
        `max-[${config.mobileBreakpoint}px]:row-span-auto`,
      );
    }
    classes.push(
      "flex min-w-0 flex-col justify-end rounded-2xl border border-slate-200 bg-white p-5",
    );

    lines.push(`  <article class="${classes.join(" ")}">`);
    lines.push(`    <h2 class="text-lg font-semibold">${titleCase(cell.name)}</h2>`);
    lines.push(
      '    <p class="mt-1.5 text-sm text-slate-600">Replace with your headline, visual, or metric.</p>',
    );
    lines.push("  </article>");
  }

  lines.push("</section>");
  return lines.join("\n");
}

function normalizeConfig(config: unknown): BentoFailure | { ok: true; value: BentoConfig } {
  if (config === null || typeof config !== "object" || Array.isArray(config)) {
    return { ok: false, error: "Provide a bento configuration object." };
  }
  const raw = config as Partial<BentoConfig>;

  if (!isIntegerInRange(raw.columns, MIN_COLUMNS, MAX_COLUMNS)) {
    return {
      ok: false,
      error: `Columns must be a whole number between ${MIN_COLUMNS} and ${MAX_COLUMNS}.`,
      field: "columns",
    };
  }
  if (!isIntegerInRange(raw.rows, MIN_ROWS, MAX_ROWS)) {
    return {
      ok: false,
      error: `Rows must be a whole number between ${MIN_ROWS} and ${MAX_ROWS}.`,
      field: "rows",
    };
  }
  if (!isFiniteNumber(raw.gap) || raw.gap < 0 || raw.gap > MAX_GAP) {
    return {
      ok: false,
      error: `Gap must be a number between 0 and ${MAX_GAP}px.`,
      field: "gap",
    };
  }
  if (
    !isFiniteNumber(raw.cardMinHeight) ||
    raw.cardMinHeight < MIN_CARD_MIN_HEIGHT ||
    raw.cardMinHeight > MAX_CARD_MIN_HEIGHT
  ) {
    return {
      ok: false,
      error: `Card minimum height must be between ${MIN_CARD_MIN_HEIGHT} and ${MAX_CARD_MIN_HEIGHT}px.`,
      field: "cardMinHeight",
    };
  }
  if (!MOBILE_REFLOWS.includes(raw.mobileReflow as MobileReflow)) {
    return {
      ok: false,
      error: `Mobile reflow must be one of: ${MOBILE_REFLOWS.join(", ")}.`,
      field: "mobileReflow",
    };
  }
  if (!isIntegerInRange(raw.mobileBreakpoint, MIN_BREAKPOINT, MAX_BREAKPOINT)) {
    return {
      ok: false,
      error: `Mobile breakpoint must be a whole number between ${MIN_BREAKPOINT} and ${MAX_BREAKPOINT}px.`,
      field: "mobileBreakpoint",
    };
  }
  if (!TABLET_COLUMNS.includes(raw.tabletColumns as TabletColumns)) {
    return {
      ok: false,
      error: `Tablet columns must be one of: ${TABLET_COLUMNS.join(", ")}.`,
      field: "tabletColumns",
    };
  }
  if (!isIntegerInRange(raw.tabletBreakpoint, MIN_BREAKPOINT, MAX_BREAKPOINT)) {
    return {
      ok: false,
      error: `Tablet breakpoint must be a whole number between ${MIN_BREAKPOINT} and ${MAX_BREAKPOINT}px.`,
      field: "tabletBreakpoint",
    };
  }
  if (
    (raw.tabletColumns as TabletColumns) > 0 &&
    (raw.tabletBreakpoint as number) <= (raw.mobileBreakpoint as number)
  ) {
    return {
      ok: false,
      error:
        "Tablet breakpoint must be larger than the mobile breakpoint so mobile rules can override it.",
      field: "tabletBreakpoint",
    };
  }
  if (!OUTPUT_FORMATS.includes(raw.format as OutputFormat)) {
    return {
      ok: false,
      error: `Output format must be one of: ${OUTPUT_FORMATS.join(", ")}.`,
      field: "format",
    };
  }

  return {
    ok: true,
    value: {
      columns: raw.columns as number,
      rows: raw.rows as number,
      gap: raw.gap as number,
      cardMinHeight: raw.cardMinHeight as number,
      cells: typeof raw.cells === "string" ? raw.cells : "",
      mobileReflow: raw.mobileReflow as MobileReflow,
      mobileBreakpoint: raw.mobileBreakpoint as number,
      tabletColumns: raw.tabletColumns as TabletColumns,
      tabletBreakpoint: raw.tabletBreakpoint as number,
      format: raw.format as OutputFormat,
    },
  };
}

export function generateBento(input: BentoConfig): BentoOutcome {
  const normalized = normalizeConfig(input);
  if (!normalized.ok) return normalized;
  const config = normalized.value;

  const parsed = parseCells(config.cells, config.columns, config.rows);
  if (!parsed.ok) return parsed;
  const { cells, areaMap } = parsed;

  const areaCss = buildAreaCss(config, cells, areaMap);
  const placementCss = buildPlacementCss(config, cells);
  const html = buildHtml(cells, areaCss);
  const tailwind = buildTailwind(config, cells);

  const outputs: Record<OutputFormat, string> = {
    "css-areas": areaCss,
    "css-placement": placementCss,
    html,
    tailwind,
  };

  const totalCells = config.columns * config.rows;
  let coveredCells = 0;
  for (const cell of cells) coveredCells += cell.colSpan * cell.rowSpan;
  const emptyCells = Math.max(0, totalCells - coveredCells);

  let largestCell = cells[0];
  let largestCellArea = cells[0].colSpan * cells[0].rowSpan;
  for (const cell of cells) {
    const area = cell.colSpan * cell.rowSpan;
    if (area > largestCellArea) {
      largestCell = cell;
      largestCellArea = area;
    }
  }

  const stats: BentoStats = {
    columns: config.columns,
    rows: config.rows,
    cellCount: cells.length,
    totalCells,
    coveredCells,
    emptyCells,
    fillPercent: totalCells === 0 ? 0 : Math.round((coveredCells / totalCells) * 100),
    largestCell: largestCell.name,
    largestCellArea,
    mobileReflow: config.mobileReflow,
    tabletColumns: config.tabletColumns,
  };

  const warnings: string[] = [];
  if (emptyCells > 0) {
    warnings.push(
      `${emptyCells} of ${totalCells} grid cells stay empty; those tracks render as blank holes in the area map and the preview.`,
    );
  }
  if (config.gap === 0) {
    warnings.push("Gap is 0px, so cards touch. Use 12-24px to keep each bento tile readable.");
  }
  if (config.mobileReflow === "none") {
    warnings.push(
      "Mobile reflow is off, so cards keep their desktop spans on phones and can become too narrow.",
    );
  }
  if (cells.length === 1) {
    warnings.push(
      "A single cell renders one full-width card; add more cells for a real bento layout.",
    );
  }

  return {
    ok: true,
    config,
    cells: cells.map((cell) => ({ ...cell })),
    areaMap,
    outputs,
    code: outputs[config.format],
    stats,
    warnings,
  };
}

export const BENTO_PRESETS: BentoPreset[] = [
  {
    id: "saas-hero",
    label: "SaaS hero",
    description: "6x4 landing page bento with a 4x2 hero, signup, metrics, and three proof cards",
    config: {
      columns: 6,
      rows: 4,
      gap: 16,
      cardMinHeight: 120,
      cells: [
        "hero: 1, 4, 1, 2",
        "signup: 5, 2, 1, 1",
        "metrics: 5, 2, 2, 1",
        "features: 1, 2, 3, 2",
        "integrations: 3, 2, 3, 2",
        "testimonial: 5, 2, 3, 2",
      ].join("\n"),
      mobileReflow: "stack",
      mobileBreakpoint: 640,
      tabletColumns: 3,
      tabletBreakpoint: 900,
      format: "css-areas",
    },
  },
  {
    id: "feature-mosaic",
    label: "Feature mosaic",
    description: "4x3 feature grid with two tall cards and four half-width tiles",
    config: {
      columns: 4,
      rows: 3,
      gap: 12,
      cardMinHeight: 110,
      cells: [
        "analytics: 1, 2, 1, 2",
        "automations: 3, 1, 1, 1",
        "alerts: 4, 1, 1, 1",
        "integrations: 3, 2, 2, 1",
        "changelog: 1, 2, 3, 1",
        "docs: 3, 2, 3, 1",
      ].join("\n"),
      mobileReflow: "stack",
      mobileBreakpoint: 640,
      tabletColumns: 0,
      tabletBreakpoint: 900,
      format: "css-areas",
    },
  },
  {
    id: "social-proof",
    label: "Social proof",
    description: "5x2 logo wall with a headline row and five equal logo tiles",
    config: {
      columns: 5,
      rows: 2,
      gap: 12,
      cardMinHeight: 96,
      cells: [
        "headline: 1, 3, 1, 1",
        "rating: 4, 2, 1, 1",
        "logo-a: 1, 1, 2, 1",
        "logo-b: 2, 1, 2, 1",
        "logo-c: 3, 1, 2, 1",
        "logo-d: 4, 1, 2, 1",
        "logo-e: 5, 1, 2, 1",
      ].join("\n"),
      mobileReflow: "two-column",
      mobileBreakpoint: 640,
      tabletColumns: 3,
      tabletBreakpoint: 900,
      format: "css-areas",
    },
  },
  {
    id: "pricing-bento",
    label: "Pricing bento",
    description:
      "3x2 pricing block with two tall plan cards and a stacked enterprise plus FAQ tile",
    config: {
      columns: 3,
      rows: 2,
      gap: 16,
      cardMinHeight: 140,
      cells: [
        "starter: 1, 1, 1, 2",
        "pro: 2, 1, 1, 2",
        "enterprise: 3, 1, 1, 1",
        "faq: 3, 1, 2, 1",
      ].join("\n"),
      mobileReflow: "stack",
      mobileBreakpoint: 640,
      tabletColumns: 0,
      tabletBreakpoint: 900,
      format: "css-areas",
    },
  },
];

export const SAMPLE_BENTO_CONFIG: BentoConfig = {
  ...BENTO_PRESETS[0].config,
};
