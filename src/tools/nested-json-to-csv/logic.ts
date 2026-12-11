export const MAX_OUTPUT_ROWS = 50_000;
export const MAX_OUTPUT_COLUMNS = 2_000;
export const MAX_OUTPUT_CELLS = 2_000_000;
export const MAX_CSV_BYTES = 10 * 1024 * 1024;
export const MAX_DEPTH_LIMIT = 32;

export type ArrayStrategy = "explode" | "join" | "json";
export type CsvDelimiter = "," | ";" | "\t";

export interface FlattenOptions {
  /** How arrays of objects and arrays of primitives are represented. */
  arrayStrategy: ArrayStrategy;
  /** Separator used when primitive arrays stay in one cell. */
  joinDelimiter: string;
  /** Nesting depth at which the remaining subtree is serialized as JSON. */
  maxDepth: number;
  /** Excel on Windows and macOS both accept commas; semicolon helps EU locales. */
  delimiter: CsvDelimiter;
  includeBom: boolean;
  formulaGuard: boolean;
  preserveLeadingZeros: boolean;
  /** Unwrap a single known top-level array such as { "data": [...] }. */
  unwrapRoot: boolean;
  sortColumns: boolean;
}

export const DEFAULT_OPTIONS: FlattenOptions = {
  arrayStrategy: "explode",
  joinDelimiter: "; ",
  maxDepth: 12,
  delimiter: ",",
  includeBom: true,
  formulaGuard: true,
  preserveLeadingZeros: true,
  unwrapRoot: true,
  sortColumns: false,
};

export type RecordSource = "array" | "object" | "ndjson" | "wrapped" | "scalar";

export interface FlattenStats {
  source: RecordSource;
  wrapperKey?: string;
  recordCount: number;
  rowCount: number;
  columnCount: number;
  cellCount: number;
  explodedRecordCount: number;
  maxDepthReached: number;
  byteLength: number;
}

export type FlattenResult =
  | {
      ok: true;
      csv: string;
      columns: string[];
      stats: FlattenStats;
    }
  | {
      ok: false;
      error: string;
      line?: number;
      column?: number;
    };

export type ParsedJson =
  | {
      ok: true;
      records: unknown[];
      source: RecordSource;
      wrapperKey?: string;
    }
  | {
      ok: false;
      error: string;
      line?: number;
      column?: number;
    };

type CellKind = "string" | "number" | "boolean" | "json" | "empty";

interface FlatCell {
  text: string;
  kind: CellKind;
}

type Row = Map<string, FlatCell>;

interface ExpandState {
  branchOps: number;
  maxDepthReached: number;
}

const EMPTY_CELL: FlatCell = { text: "", kind: "empty" };
const FORMULA_RE = /^[=+\-@\t\r]/;
const LEADING_ZERO_RE = /^0\d+$/;
const LONG_DIGITS_RE = /^\d{16,}$/;
const IDENTIFIER_RE = /^[\p{L}_$][\p{L}\p{N}_$]*$/u;
const MAX_BRANCH_OPS = 200_000;
const ROW_LIMIT_MESSAGE = `This export expands past the ${MAX_OUTPUT_ROWS.toLocaleString("en-US")}-row limit. Switch Array handling to Join or JSON, or split the source file.`;

const WRAPPER_KEYS = new Set([
  "data",
  "results",
  "records",
  "rows",
  "items",
  "orders",
  "products",
  "customers",
  "transactions",
  "events",
  "charges",
  "refunds",
  "subscriptions",
  "invoices",
  "line_items",
]);

export const SAMPLE_INPUT = `{
  "data": [
    {
      "id": "ord_1042",
      "order_number": "0042",
      "status": "paid",
      "total": 1299.5,
      "currency": "INR",
      "customer": {
        "name": "Ada, Inc.",
        "email": "ops@example.com",
        "address": { "city": "Bengaluru", "postal_code": "560001" }
      },
      "tags": ["priority", "gift-wrap"],
      "items": [
        { "sku": "NOTE-02", "qty": 3, "unit_price": 400 },
        { "sku": "PEN-01", "qty": 2, "unit_price": 49.75 }
      ],
      "notes": null
    },
    {
      "id": "ord_1043",
      "order_number": "0043",
      "status": "pending",
      "total": 250,
      "currency": "INR",
      "customer": {
        "name": "ग्राहक उदाहरण",
        "email": "grace@example.com",
        "address": { "city": "Mysuru", "postal_code": "570001" }
      },
      "tags": [],
      "items": [{ "sku": "BOOK-01", "qty": 1, "unit_price": 250 }],
      "notes": "Leave at reception"
    }
  ],
  "has_more": false
}`;

class LimitError extends Error {}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function tryParse(text: string): { ok: true; value: unknown } | { ok: false; error: unknown } {
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch (error) {
    return { ok: false, error };
  }
}

function cleanJsonMessage(message: string): string {
  const cleaned = message
    .replace(/\s*\(line \d+ column \d+\)/i, "")
    .replace(/\s*in JSON at position \d+.*$/is, "")
    .replace(/,?\s*\.\.\..*$/s, "")
    .replace(/\s+is not valid JSON$/i, "")
    .trim();
  if (cleaned.length === 0) return "Invalid JSON syntax.";
  return cleaned.length > 220 ? `${cleaned.slice(0, 217)}...` : cleaned;
}

function toParseError(
  error: unknown,
  source: string,
  lineOffset = 0,
): { ok: false; error: string; line?: number; column?: number } {
  const message = error instanceof Error ? error.message : String(error);
  const location = /line\s+(\d+)\s+column\s+(\d+)/i.exec(message);
  let line: number | undefined;
  let column: number | undefined;

  if (location) {
    line = Number(location[1]) + lineOffset;
    column = Number(location[2]);
  } else {
    const position = /position\s+(\d+)/i.exec(message);
    if (position) {
      const clamped = Math.max(0, Math.min(Number(position[1]), source.length));
      let currentLine = 1;
      let lastNewline = -1;
      for (let index = 0; index < clamped; index += 1) {
        if (source.charCodeAt(index) === 0x0a) {
          currentLine += 1;
          lastNewline = index;
        }
      }
      line = currentLine + lineOffset;
      column = clamped - lastNewline;
    }
  }

  const detail = cleanJsonMessage(message);
  const prefix =
    line !== undefined && column !== undefined
      ? `Invalid JSON at line ${line}, column ${column}`
      : "Invalid JSON";
  return { ok: false, error: `${prefix}: ${detail}`, line, column };
}

function recordsFromRoot(root: unknown, unwrapRoot: boolean): ParsedJson {
  if (Array.isArray(root)) {
    return { ok: true, records: root, source: "array" };
  }

  if (isPlainObject(root)) {
    if (unwrapRoot) {
      const arrayEntries = Object.entries(root).filter((entry): entry is [string, unknown[]] =>
        Array.isArray(entry[1]),
      );
      if (arrayEntries.length === 1 && WRAPPER_KEYS.has(arrayEntries[0][0])) {
        return {
          ok: true,
          records: arrayEntries[0][1],
          source: "wrapped",
          wrapperKey: arrayEntries[0][0],
        };
      }
    }
    return { ok: true, records: [root], source: "object" };
  }

  return { ok: true, records: [root], source: "scalar" };
}

/**
 * Parse a JSON document, a top-level array, a known wrapper object, or NDJSON.
 * JSON.parse supplies the syntax error position where the engine exposes one.
 */
export function parseJsonRecords(raw: string, unwrapRoot = true): ParsedJson {
  const cleaned = raw.replace(/^\uFEFF/, "");
  if (cleaned.trim().length === 0) {
    return {
      ok: false,
      error: "Input is empty. Paste a JSON object, array, or NDJSON export.",
      line: 1,
      column: 1,
    };
  }

  const rootParse = tryParse(cleaned);
  if (rootParse.ok) {
    return recordsFromRoot(rootParse.value, unwrapRoot);
  }

  const lines = cleaned
    .split(/\r?\n/)
    .map((text, index) => ({ text: text.trim(), line: index + 1 }))
    .filter((line) => line.text.length > 0);

  if (lines.length > 1) {
    const first = tryParse(lines[0].text);
    if (first.ok) {
      const records: unknown[] = [first.value];
      for (let index = 1; index < lines.length; index += 1) {
        const parsed = tryParse(lines[index].text);
        if (!parsed.ok) {
          return toParseError(parsed.error, lines[index].text, lines[index].line - 1);
        }
        records.push(parsed.value);
      }
      return { ok: true, records, source: "ndjson" };
    }
  }

  return toParseError(rootParse.error, cleaned);
}

function encodeKey(key: string): string {
  if (IDENTIFIER_RE.test(key)) return key;
  return `[${JSON.stringify(key)}]`;
}

function joinPath(prefix: string, key: string): string {
  const segment = encodeKey(key);
  if (prefix.length === 0) return segment;
  return segment.startsWith("[") ? `${prefix}${segment}` : `${prefix}.${segment}`;
}

function jsonCell(value: unknown): FlatCell {
  const text = JSON.stringify(value);
  return text === undefined ? EMPTY_CELL : { text, kind: "json" };
}

function scalarCell(value: unknown): FlatCell {
  if (value === null) return EMPTY_CELL;
  if (typeof value === "string") return { text: value, kind: "string" };
  if (typeof value === "number") return { text: String(value), kind: "number" };
  if (typeof value === "boolean") return { text: value ? "true" : "false", kind: "boolean" };
  return jsonCell(value);
}

function joinValue(value: unknown): string {
  if (value === null) return "null";
  if (typeof value === "string") return value;
  if (typeof value === "number") return String(value);
  if (typeof value === "boolean") return value ? "true" : "false";
  return JSON.stringify(value) ?? "";
}

function joinArray(values: unknown[], delimiter: string): string {
  return values.map(joinValue).join(delimiter);
}

function expandArray(
  value: unknown[],
  path: string,
  row: Row,
  depth: number,
  options: FlattenOptions,
  state: ExpandState,
): Row[] {
  const target = path || "value";

  if (value.length === 0) {
    row.set(target, EMPTY_CELL);
    return [row];
  }

  if (options.arrayStrategy === "json") {
    row.set(target, jsonCell(value));
    return [row];
  }

  if (options.arrayStrategy === "join") {
    row.set(target, { text: joinArray(value, options.joinDelimiter), kind: "string" });
    return [row];
  }

  const hasObject = value.some(isPlainObject);
  if (!hasObject) {
    row.set(target, { text: joinArray(value, options.joinDelimiter), kind: "string" });
    return [row];
  }

  const branches: Row[] = [];
  for (const item of value) {
    state.branchOps += 1;
    if (state.branchOps > MAX_BRANCH_OPS) {
      throw new LimitError(
        "This export expands past the safe work limit (200,000 array branches). Switch Array handling to Join or JSON, or split the source file.",
      );
    }
    const base = new Map(row);
    const produced = expand(item, path, base, depth + 1, options, state);
    for (const branch of produced) branches.push(branch);
    if (branches.length > MAX_OUTPUT_ROWS) throw new LimitError(ROW_LIMIT_MESSAGE);
  }
  return branches;
}

function expandObject(
  value: Record<string, unknown>,
  path: string,
  row: Row,
  depth: number,
  options: FlattenOptions,
  state: ExpandState,
): Row[] {
  const entries = Object.entries(value);
  if (entries.length === 0) {
    if (path.length > 0) row.set(path, jsonCell(value));
    return [row];
  }

  let rows: Row[] = [row];
  for (const [key, child] of entries) {
    const childPath = joinPath(path, key);
    const next: Row[] = [];
    for (const current of rows) {
      const produced = expand(child, childPath, current, depth + 1, options, state);
      for (const branch of produced) next.push(branch);
    }
    if (next.length > MAX_OUTPUT_ROWS) throw new LimitError(ROW_LIMIT_MESSAGE);
    rows = next;
  }
  return rows;
}

function expand(
  value: unknown,
  path: string,
  row: Row,
  depth: number,
  options: FlattenOptions,
  state: ExpandState,
): Row[] {
  state.maxDepthReached = Math.max(state.maxDepthReached, depth);

  if (depth > options.maxDepth) {
    row.set(path || "value", jsonCell(value));
    return [row];
  }

  if (Array.isArray(value)) {
    return expandArray(value, path, row, depth, options, state);
  }

  if (isPlainObject(value)) {
    return expandObject(value, path, row, depth, options, state);
  }

  row.set(path || "value", scalarCell(value));
  return [row];
}

function collectColumns(rows: Row[], sortColumns: boolean): string[] {
  const seen = new Set<string>();
  const columns: string[] = [];
  for (const row of rows) {
    for (const key of row.keys()) {
      if (!seen.has(key)) {
        seen.add(key);
        columns.push(key);
      }
    }
  }
  if (sortColumns) {
    columns.sort((left, right) => (left < right ? -1 : left > right ? 1 : 0));
  }
  return columns;
}

function guardText(text: string, kind: CellKind, options: FlattenOptions): string {
  if (text.length === 0 || kind !== "string") return text;
  const needsFormulaGuard = options.formulaGuard && FORMULA_RE.test(text);
  const needsTextGuard =
    options.preserveLeadingZeros && (LEADING_ZERO_RE.test(text) || LONG_DIGITS_RE.test(text));
  return needsFormulaGuard || needsTextGuard ? `'${text}` : text;
}

function csvEscape(text: string, delimiter: CsvDelimiter): string {
  const mustQuote =
    text.includes('"') || text.includes("\n") || text.includes("\r") || text.includes(delimiter);
  return mustQuote ? `"${text.replace(/"/g, '""')}"` : text;
}

function renderCsv(columns: string[], rows: Row[], options: FlattenOptions): string {
  const lines: string[] = [
    columns
      .map((column) => csvEscape(guardText(column, "string", options), options.delimiter))
      .join(options.delimiter),
  ];

  for (const row of rows) {
    const cells: string[] = [];
    for (const column of columns) {
      const cell = row.get(column);
      if (!cell) {
        cells.push("");
        continue;
      }
      cells.push(csvEscape(guardText(cell.text, cell.kind, options), options.delimiter));
    }
    lines.push(cells.join(options.delimiter));
  }

  return `${options.includeBom ? "\uFEFF" : ""}${lines.join("\r\n")}\r\n`;
}

function normalizeOptions(overrides: Partial<FlattenOptions>): FlattenOptions {
  const maxDepth = Math.max(
    1,
    Math.min(
      MAX_DEPTH_LIMIT,
      Number.isFinite(overrides.maxDepth)
        ? Math.floor(overrides.maxDepth as number)
        : DEFAULT_OPTIONS.maxDepth,
    ),
  );
  const delimiter: CsvDelimiter =
    overrides.delimiter === ";" || overrides.delimiter === "\t" ? overrides.delimiter : ",";
  const arrayStrategy: ArrayStrategy =
    overrides.arrayStrategy === "join" || overrides.arrayStrategy === "json"
      ? overrides.arrayStrategy
      : "explode";

  return {
    arrayStrategy,
    joinDelimiter: overrides.joinDelimiter ?? DEFAULT_OPTIONS.joinDelimiter,
    maxDepth,
    delimiter,
    includeBom: overrides.includeBom ?? DEFAULT_OPTIONS.includeBom,
    formulaGuard: overrides.formulaGuard ?? DEFAULT_OPTIONS.formulaGuard,
    preserveLeadingZeros: overrides.preserveLeadingZeros ?? DEFAULT_OPTIONS.preserveLeadingZeros,
    unwrapRoot: overrides.unwrapRoot ?? DEFAULT_OPTIONS.unwrapRoot,
    sortColumns: overrides.sortColumns ?? DEFAULT_OPTIONS.sortColumns,
  };
}

/**
 * Flatten JSON into an RFC 4180 compatible, Excel-oriented CSV string.
 * Runs synchronously; the UI moves payloads over 200 KB to a Web Worker.
 */
export function flattenJsonToCsv(
  raw: string,
  overrides: Partial<FlattenOptions> = {},
): FlattenResult {
  const options = normalizeOptions(overrides);

  try {
    const parsed = parseJsonRecords(raw, options.unwrapRoot);
    if (!parsed.ok) return parsed;

    if (parsed.records.length === 0) {
      const location = parsed.wrapperKey ? ` in ${parsed.wrapperKey}[]` : "";
      return {
        ok: false,
        error: `No records found${location}. Add at least one object to the export and try again.`,
      };
    }

    const state: ExpandState = { branchOps: 0, maxDepthReached: 0 };
    const rows: Row[] = [];
    for (const record of parsed.records) {
      const expanded = expand(record, "", new Map<string, FlatCell>(), 0, options, state);
      for (const row of expanded) {
        rows.push(row);
        if (rows.length > MAX_OUTPUT_ROWS) throw new LimitError(ROW_LIMIT_MESSAGE);
      }
    }

    const columns = collectColumns(rows, options.sortColumns);
    if (columns.length === 0) {
      return {
        ok: false,
        error: "No columns were produced. Add at least one property to each record.",
      };
    }
    if (columns.length > MAX_OUTPUT_COLUMNS) {
      throw new LimitError(
        `This export needs ${columns.length.toLocaleString("en-US")} columns, past the ${MAX_OUTPUT_COLUMNS.toLocaleString("en-US")}-column limit. Split the source file or flatten fewer fields.`,
      );
    }

    const cellCount = rows.length * columns.length;
    if (cellCount > MAX_OUTPUT_CELLS) {
      throw new LimitError(
        `This export needs ${cellCount.toLocaleString("en-US")} cells, past the ${MAX_OUTPUT_CELLS.toLocaleString("en-US")}-cell limit. Switch Array handling to Join or JSON, or split the source file.`,
      );
    }

    const csv = renderCsv(columns, rows, options);
    const byteLength = new TextEncoder().encode(csv).length;
    if (byteLength > MAX_CSV_BYTES) {
      throw new LimitError(
        "The CSV would exceed 10 MB. Switch Array handling to Join or JSON, or split the source file.",
      );
    }

    return {
      ok: true,
      csv,
      columns,
      stats: {
        source: parsed.source,
        wrapperKey: parsed.wrapperKey,
        recordCount: parsed.records.length,
        rowCount: rows.length,
        columnCount: columns.length,
        cellCount,
        explodedRecordCount: rows.length - parsed.records.length,
        maxDepthReached: state.maxDepthReached,
        byteLength,
      },
    };
  } catch (error) {
    if (error instanceof LimitError) {
      return { ok: false, error: error.message };
    }
    return {
      ok: false,
      error: `Could not flatten this JSON: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}
