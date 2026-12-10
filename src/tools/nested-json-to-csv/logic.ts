export const MAX_FLATTEN_DEPTH = 64;
const MAX_OUTPUT_CELLS = 2_000_000;

export type FlattenMode = "flatten" | "explode";
export type ColumnOrder = "first-seen" | "alphabetical";
export type CsvDelimiter = "," | ";" | "\t" | "|";
export type LineEnding = "crlf" | "lf";

export interface NestedJsonToCsvOptions {
  /** "flatten" keeps arrays in one cell, "explode" writes one row per array element. */
  mode: FlattenMode;
  /** Joins nested object keys, for example customer.name with ".". */
  separator: string;
  columnOrder: ColumnOrder;
  delimiter: CsvDelimiter;
  lineEnding: LineEnding;
  includeHeader: boolean;
  quoteAll: boolean;
  /** Prepends a UTF-8 byte order mark so Excel detects UTF-8. */
  bom: boolean;
  /** Cell text used for JSON null and undefined. */
  nullText: string;
  /** Prefixes text that starts with = + - @ with an apostrophe. */
  guardFormulas: boolean;
  /** Wraps zero-padded and long digit strings as ="007" so Excel keeps them as text. */
  excelTextGuard: boolean;
}

export const DEFAULT_OPTIONS: NestedJsonToCsvOptions = {
  mode: "explode",
  separator: ".",
  columnOrder: "first-seen",
  delimiter: ",",
  lineEnding: "crlf",
  includeHeader: true,
  quoteAll: false,
  bom: true,
  nullText: "",
  guardFormulas: true,
  excelTextGuard: true,
};

export interface CsvStats {
  recordCount: number;
  rowCount: number;
  columnCount: number;
  cellCount: number;
  maxDepth: number;
  explodedRecordCount: number;
  emptyArrayCount: number;
  byteCount: number;
  lineCount: number;
}

export type NestedJsonToCsvResult =
  | {
      ok: true;
      csv: string;
      columns: string[];
      stats: CsvStats;
      warnings: string[];
    }
  | {
      ok: false;
      error: string;
      line?: number;
      column?: number;
    };

export const SAMPLE_INPUT = JSON.stringify(
  [
    {
      orderId: "ORD-2026-1042",
      placedAt: "2026-12-09T10:15:30+05:30",
      customer: {
        name: "Aarav Sharma",
        email: "aarav@example.com",
        country: "IN",
      },
      items: [
        { sku: "007-BOOK", qty: 1, price: 499, tax: { rate: 0.05, amount: 24.95 } },
        { sku: "012-GIFT", qty: 2, price: 99, tax: { rate: 0.12, amount: 23.76 } },
      ],
      couponCode: null,
      total: 697,
    },
    {
      orderId: "ORD-2026-1043",
      placedAt: "2026-12-09T11:02:14+05:30",
      customer: {
        name: "Meera Iyer",
        email: "meera@example.com",
        country: "IN",
      },
      items: [{ sku: "003-MUG", qty: 1, price: 349, tax: { rate: 0.05, amount: 17.45 } }],
      couponCode: "SAVE10",
      total: 349,
    },
  ],
  null,
  2,
);

interface Cell {
  text: string;
  isNumber: boolean;
}

interface BuildContext {
  options: NestedJsonToCsvOptions;
  maxDepth: number;
  nestedArrayCount: number;
}

const NUMERIC_TEXT_RE = /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/;
const FORMULA_START_RE = /^[=+\-@\t\r]/;
const EXCEL_TEXT_RE = /^(?:0\d+|[+-]?0\d+|\d{15,})$/;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function positionToLineCol(input: string, position: number): { line: number; column: number } {
  const clamped = Math.max(0, Math.min(position, input.length));
  let line = 1;
  let lastNewline = -1;
  for (let index = 0; index < clamped; index++) {
    if (input.charCodeAt(index) === 0x0a) {
      line++;
      lastNewline = index;
    }
  }
  return { line, column: clamped - lastNewline };
}

export type ParsedJsonResult =
  | { ok: true; data: unknown }
  | { ok: false; error: string; line: number; column: number };

/** Parses JSON text and reports a deterministic Line/Col for malformed input. */
export function parseJsonInput(rawInput: string): ParsedJsonResult {
  const input = rawInput.charCodeAt(0) === 0xfeff ? rawInput.slice(1) : rawInput;

  if (!input.trim()) {
    return {
      ok: false,
      error: "Input is empty. Paste JSON or click Load Example.",
      line: 1,
      column: 1,
    };
  }

  try {
    return { ok: true, data: JSON.parse(input) };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invalid JSON syntax.";
    const lineColMatch = /line\s+(\d+)\s+column\s+(\d+)/i.exec(message);
    if (lineColMatch) {
      const line = Number(lineColMatch[1]);
      const column = Number(lineColMatch[2]);
      return { ok: false, error: `Line ${line}, Col ${column}: ${message}`, line, column };
    }

    const positionMatch = /position\s+(\d+)/i.exec(message);
    const loc = positionToLineCol(input, positionMatch ? Number(positionMatch[1]) : input.length);
    return { ok: false, error: `Line ${loc.line}, Col ${loc.column}: ${message}`, ...loc };
  }
}

function normalizeRecords(data: unknown): Record<string, unknown>[] {
  if (Array.isArray(data)) {
    return data.map((entry) => (isPlainObject(entry) ? entry : { value: entry }));
  }
  if (isPlainObject(data)) return [data];
  return [{ value: data }];
}

interface ArrayLocation {
  path: string[];
  values: unknown[];
}

function findFirstArray(
  record: Record<string, unknown>,
  path: string[] = [],
): ArrayLocation | null {
  if (path.length > MAX_FLATTEN_DEPTH) return null;
  for (const [key, value] of Object.entries(record)) {
    if (Array.isArray(value)) return { path: [...path, key], values: value };
    if (isPlainObject(value)) {
      const nested = findFirstArray(value, [...path, key]);
      if (nested) return nested;
    }
  }
  return null;
}

function replacePath(
  record: Record<string, unknown>,
  path: string[],
  element: unknown,
): Record<string, unknown> {
  if (path.length === 1) return { ...record, [path[0]]: element };
  const [head, ...rest] = path;
  const child = record[head];
  if (!isPlainObject(child)) return record;
  return { ...record, [head]: replacePath(child, rest, element) };
}

function removePath(record: Record<string, unknown>, path: string[]): Record<string, unknown> {
  if (path.length === 1) {
    const copy = { ...record };
    delete copy[path[0]];
    return copy;
  }
  const [head, ...rest] = path;
  const child = record[head];
  if (!isPlainObject(child)) return record;
  return { ...record, [head]: removePath(child, rest) };
}

function toCell(value: unknown, options: NestedJsonToCsvOptions): Cell {
  if (value === null || value === undefined) {
    return { text: options.nullText, isNumber: false };
  }
  if (typeof value === "number") {
    return { text: Number.isFinite(value) ? String(value) : "", isNumber: true };
  }
  if (typeof value === "boolean") {
    return { text: value ? "true" : "false", isNumber: false };
  }
  if (typeof value === "string") {
    return { text: value, isNumber: false };
  }
  return { text: JSON.stringify(value) ?? "", isNumber: false };
}

function flattenRecord(
  record: Record<string, unknown>,
  prefix: string,
  ctx: BuildContext,
  cells: Map<string, Cell>,
  depth: number,
): void {
  if (depth > MAX_FLATTEN_DEPTH) {
    throw new Error(`Nesting is deeper than ${MAX_FLATTEN_DEPTH} levels at "${prefix}".`);
  }
  if (depth > ctx.maxDepth) ctx.maxDepth = depth;

  for (const [key, value] of Object.entries(record)) {
    const path = prefix ? `${prefix}${ctx.options.separator}${key}` : key;
    if (isPlainObject(value)) {
      if (Object.keys(value).length === 0) {
        cells.set(path, { text: "{}", isNumber: false });
      } else {
        flattenRecord(value, path, ctx, cells, depth + 1);
      }
      continue;
    }
    if (Array.isArray(value)) {
      cells.set(path, { text: JSON.stringify(value), isNumber: false });
      if (value.some((item) => Array.isArray(item) || isPlainObject(item))) {
        ctx.nestedArrayCount++;
      }
      continue;
    }
    cells.set(path, toCell(value, ctx.options));
  }
}

function escapeCsvField(text: string, delimiter: string, quoteAll: boolean): string {
  const needsQuotes =
    quoteAll ||
    text.includes(delimiter) ||
    text.includes('"') ||
    text.includes("\n") ||
    text.includes("\r") ||
    /^\s/.test(text) ||
    /\s$/.test(text);

  if (!needsQuotes) return text;
  return `"${text.replace(/"/g, '""')}"`;
}

function prepareCellText(cell: Cell, options: NestedJsonToCsvOptions): string {
  if (cell.isNumber) return cell.text;
  let text = cell.text;

  if (options.guardFormulas && FORMULA_START_RE.test(text) && !NUMERIC_TEXT_RE.test(text)) {
    text = `'${text}`;
  }

  if (options.excelTextGuard && EXCEL_TEXT_RE.test(text)) {
    text = `="${text}"`;
  }

  return text;
}

/**
 * Flattens nested JSON into CSV text. Works on arrays of objects, a single object,
 * or arrays of scalars, and unions every key found across all records.
 */
export function convertNestedJsonToCsv(
  rawInput: string,
  partialOptions: Partial<NestedJsonToCsvOptions> = {},
): NestedJsonToCsvResult {
  const options: NestedJsonToCsvOptions = { ...DEFAULT_OPTIONS, ...partialOptions };
  const parsed = parseJsonInput(rawInput);
  if (!parsed.ok) return parsed;

  const records = normalizeRecords(parsed.data);
  if (records.length === 0) {
    return { ok: false, error: "The JSON array contains no records to convert." };
  }

  const ctx: BuildContext = { options, maxDepth: 0, nestedArrayCount: 0 };
  const rows: Map<string, Cell>[] = [];
  let explodedRecordCount = 0;
  let emptyArrayCount = 0;

  try {
    for (const record of records) {
      const arrayAt = options.mode === "explode" ? findFirstArray(record) : null;

      if (!arrayAt) {
        const cells = new Map<string, Cell>();
        flattenRecord(record, "", ctx, cells, 0);
        rows.push(cells);
        continue;
      }

      explodedRecordCount++;

      if (arrayAt.values.length === 0) {
        emptyArrayCount++;
        const cells = new Map<string, Cell>();
        flattenRecord(removePath(record, arrayAt.path), "", ctx, cells, 0);
        rows.push(cells);
        continue;
      }

      for (const element of arrayAt.values) {
        const cells = new Map<string, Cell>();
        flattenRecord(replacePath(record, arrayAt.path, element), "", ctx, cells, 0);
        rows.push(cells);
      }
    }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Could not flatten this payload.",
    };
  }

  if (rows.length === 0) {
    return { ok: false, error: "The JSON array contains no records to convert." };
  }

  const seenColumns: string[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    for (const key of row.keys()) {
      if (!seen.has(key)) {
        seen.add(key);
        seenColumns.push(key);
      }
    }
  }

  const columns =
    options.columnOrder === "alphabetical"
      ? [...seenColumns].sort((a, b) => a.localeCompare(b))
      : seenColumns;

  const cellCount = rows.length * columns.length;
  if (cellCount > MAX_OUTPUT_CELLS) {
    return {
      ok: false,
      error: `Output has ${cellCount.toLocaleString("en-US")} cells, above the ${MAX_OUTPUT_CELLS.toLocaleString("en-US")} cell limit. Reduce the payload or switch to flatten mode.`,
    };
  }

  const lineEnding = options.lineEnding === "lf" ? "\n" : "\r\n";
  const lines: string[] = [];

  if (options.includeHeader) {
    lines.push(
      columns
        .map((column) => escapeCsvField(column, options.delimiter, options.quoteAll))
        .join(options.delimiter),
    );
  }

  for (const row of rows) {
    const fields = columns.map((column) => {
      const cell = row.get(column) ?? toCell(null, options);
      return escapeCsvField(prepareCellText(cell, options), options.delimiter, options.quoteAll);
    });
    lines.push(fields.join(options.delimiter));
  }

  const body = lines.join(lineEnding);
  const csv = options.bom ? `\uFEFF${body}` : body;
  const byteCount = new TextEncoder().encode(csv).length;

  const warnings: string[] = [];
  if (options.mode === "explode") {
    if (emptyArrayCount > 0) {
      warnings.push(
        `${emptyArrayCount} record(s) had an empty array; those rows keep the parent columns and leave the array columns blank.`,
      );
    }
    if (ctx.nestedArrayCount > 0) {
      warnings.push(
        `${ctx.nestedArrayCount} array cell(s) still hold nested objects or arrays as JSON text. Explode only expands the first array found in each record.`,
      );
    }
  }

  return {
    ok: true,
    csv,
    columns,
    stats: {
      recordCount: records.length,
      rowCount: rows.length,
      columnCount: columns.length,
      cellCount,
      maxDepth: ctx.maxDepth,
      explodedRecordCount,
      emptyArrayCount,
      byteCount,
      lineCount: lines.length,
    },
    warnings,
  };
}
