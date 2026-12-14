/**
 * Pure CSV to SQL INSERT generator.
 * No React, DOM, or network imports so the same code runs in unit tests, the page, and a Web Worker.
 */

export type SqlDialect = "postgres" | "mysql" | "sqlite";

export type InferredType =
  | "integer"
  | "decimal"
  | "boolean"
  | "date"
  | "timestamp"
  | "text"
  | "null";

export interface ConvertOptions {
  dialect: SqlDialect;
  table: string;
  rowsPerStatement: number;
  delimiter: string;
  hasHeader: boolean;
  emptyAsNull: boolean;
  inferTypes: boolean;
  wrapInTransaction: boolean;
}

export interface ConvertIssue {
  /** 1-based line in the original CSV. */
  line: number;
  /** 1-based character column when the issue points at one character. */
  column: number | null;
  message: string;
}

export interface ColumnMeta {
  name: string;
  type: InferredType;
  nulls: number;
}

export interface ConvertStats {
  rows: number;
  columns: number;
  statements: number;
  nulls: number;
  bytes: number;
  typeCounts: Record<InferredType, number>;
}

export interface ConvertResult {
  ok: boolean;
  sql: string;
  issues: ConvertIssue[];
  warnings: string[];
  columns: ColumnMeta[];
  stats: ConvertStats;
}

export const DEFAULT_OPTIONS: ConvertOptions = {
  dialect: "postgres",
  table: "imported_rows",
  rowsPerStatement: 500,
  delimiter: ",",
  hasHeader: true,
  emptyAsNull: true,
  inferTypes: true,
  wrapInTransaction: true,
};

/** Errors are reported up to this many, then parsing stops collecting. */
export const MAX_ISSUES = 20;

/**
 * Values per statement for bound parameters, plus the statement text ceiling.
 * The generator emits literals, so the value ceiling only binds after a driver
 * parameterizes the output; the byte ceiling applies to the emitted text itself.
 */
export const DIALECT_LIMITS: Record<
  SqlDialect,
  { valuesPerStatement: number; maxSqlBytes: number }
> = {
  postgres: { valuesPerStatement: 65_535, maxSqlBytes: 1_000_000_000 },
  mysql: { valuesPerStatement: 65_535, maxSqlBytes: 64 * 1024 * 1024 },
  sqlite: { valuesPerStatement: 32_766, maxSqlBytes: 1_000_000_000 },
};

export const SAMPLE_CSV = `id,full_name,email,signup_date,is_active,balance,notes
1,"Ada Lovelace",ada@example.com,2024-01-15,true,120.50,"First programmer; wrote ""Notes"""
2,Grace Hopper,grace@example.com,2024-02-03,false,-12.75,COBOL pioneer
3,李雷,lilei@example.cn,2024-03-21,true,0,"Unicode name — 测试"
4,"O'Brien, Sean",sean@example.ie,2024-04-02,true,1042.00,"Apostrophe in name; Windows path C:\\temp"
5,Yuki Tanaka,yuki@example.jp,2024-05-19,false,,"Empty balance becomes NULL"`;

const INT_RE = /^[+-]?(?:0|[1-9]\d{0,14})$/;
const DECIMAL_RE = /^[+-]?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIMESTAMP_RE =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,6}))?)?(?:Z|[+-]\d{2}:?\d{2})?$/;
const TABLE_RE = /^[A-Za-z_][A-Za-z0-9_$]*(?:\.[A-Za-z_][A-Za-z0-9_$]*)?$/;
const ALL_DIGITS_RE = /^[+-]?\d+$/;
const LEADING_ZERO_RE = /^[+-]?0\d/;

function emptyTypeCounts(): Record<InferredType, number> {
  return { integer: 0, decimal: 0, boolean: 0, date: 0, timestamp: 0, text: 0, null: 0 };
}

function emptyStats(): ConvertStats {
  return { rows: 0, columns: 0, statements: 0, nulls: 0, bytes: 0, typeCounts: emptyTypeCounts() };
}

function utf8Bytes(value: string): number {
  return new TextEncoder().encode(value).length;
}

function isValidDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

function isDateValue(value: string): boolean {
  const match = DATE_RE.exec(value);
  if (!match) return false;
  return isValidDate(Number(match[1]), Number(match[2]), Number(match[3]));
}

function isTimestampValue(value: string): boolean {
  const match = TIMESTAMP_RE.exec(value);
  if (!match) return false;
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] === undefined ? 0 : Number(match[6]);
  if (hour > 23 || minute > 59 || second > 59) return false;
  return isValidDate(Number(match[1]), Number(match[2]), Number(match[3]));
}

function classifyValue(value: string): InferredType {
  const trimmed = value.trim();
  if (!trimmed) return "null";
  const lower = trimmed.toLowerCase();
  if (lower === "true" || lower === "false") return "boolean";
  if (INT_RE.test(trimmed)) return "integer";
  if (DECIMAL_RE.test(trimmed) && (trimmed.includes(".") || /[eE]/.test(trimmed))) {
    return "decimal";
  }
  if (isDateValue(trimmed)) return "date";
  if (isTimestampValue(trimmed)) return "timestamp";
  return "text";
}

function mergeTypes(types: InferredType[]): InferredType {
  const seen = new Set(types.filter((type) => type !== "null"));
  if (seen.size === 0) return "null";
  if (seen.size === 1) return [...seen][0];
  if (seen.size === 2 && seen.has("integer") && seen.has("decimal")) return "decimal";
  return "text";
}

export interface ParsedCsv {
  rows: { values: string[]; line: number }[];
  issues: ConvertIssue[];
}

/**
 * RFC 4180-style parser with quote, CRLF, and embedded-newline support.
 * Line numbers are 1-based and count physical lines, including lines inside
 * quoted values, so a reported line matches what an editor shows.
 */
export function parseCsv(text: string, delimiter: string): ParsedCsv {
  const rows: { values: string[]; line: number }[] = [];
  const issues: ConvertIssue[] = [];
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const separator = delimiter;

  let field = "";
  let row: string[] = [];
  let rowHasContent = false;
  let inQuotes = false;
  let quoteLine = 1;
  let quoteColumn = 1;
  let line = 1;
  let column = 1;
  let rowStartLine = 1;

  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];

    if (inQuotes) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          field += '"';
          rowHasContent = true;
          index += 1;
          column += 2;
          continue;
        }
        inQuotes = false;
        column += 1;
        continue;
      }
      if (char === "\r" || char === "\n") {
        if (char === "\r" && source[index + 1] === "\n") index += 1;
        field += "\n";
        rowHasContent = true;
        line += 1;
        column = 1;
        continue;
      }
      field += char;
      rowHasContent = true;
      column += 1;
      continue;
    }

    if (char === '"') {
      if (field.length === 0) {
        inQuotes = true;
        quoteLine = line;
        quoteColumn = column;
        rowHasContent = true;
        column += 1;
        continue;
      }
      field += char;
      rowHasContent = true;
      column += 1;
      continue;
    }

    if (char === separator) {
      row.push(field);
      field = "";
      rowHasContent = true;
      column += 1;
      continue;
    }

    if (char === "\r" || char === "\n") {
      if (char === "\r" && source[index + 1] === "\n") index += 1;
      row.push(field);
      field = "";
      if (rowHasContent) rows.push({ values: row, line: rowStartLine });
      row = [];
      rowHasContent = false;
      line += 1;
      column = 1;
      rowStartLine = line;
      continue;
    }

    field += char;
    rowHasContent = true;
    column += 1;
  }

  if (inQuotes) {
    issues.push({
      line: quoteLine,
      column: quoteColumn,
      message: `The quoted value starting at line ${quoteLine}, column ${quoteColumn} is never closed. Add the missing double quote.`,
    });
    return { rows, issues };
  }

  if (rowHasContent || field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push({ values: row, line: rowStartLine });
  }

  return { rows, issues };
}

function normalizeHeaderNames(raw: string[]): { names: string[]; issues: ConvertIssue[] } {
  const issues: ConvertIssue[] = [];
  const seen = new Set<string>();
  const names = raw.map((value, index) => {
    const trimmed = value.trim().replaceAll("\u0000", "");
    const name = trimmed.length > 0 ? trimmed : `column_${index + 1}`;
    if (seen.has(name)) {
      issues.push({
        line: 1,
        column: index + 1,
        message: `The header row repeats the column name "${name}". Rename one of them, because SQL rejects duplicate column names.`,
      });
    }
    seen.add(name);
    return name;
  });
  return { names, issues };
}

function quoteIdentifier(name: string, dialect: SqlDialect): string {
  const quote = dialect === "mysql" ? "`" : '"';
  return `${quote}${name.split(quote).join(quote + quote)}${quote}`;
}

function quoteTable(table: string, dialect: SqlDialect): string {
  return table
    .split(".")
    .map((part) => quoteIdentifier(part, dialect))
    .join(".");
}

function quoteSqlString(value: string, dialect: SqlDialect): string {
  const withoutNul = value.replaceAll("\u0000", "");
  if (dialect === "mysql") {
    const escaped = withoutNul
      .replaceAll("\\", "\\\\")
      .replaceAll("\u001a", "\\Z")
      .replaceAll("'", "''");
    return `'${escaped}'`;
  }
  return `'${withoutNul.replaceAll("'", "''")}'`;
}

function normalizeTimestamp(value: string): string {
  return value
    .trim()
    .replace("T", " ")
    .replace(/(?:Z|[+-]\d{2}:?\d{2})$/, "");
}

/** Returns a SQL literal, or null when the value maps to SQL NULL. */
function renderLiteral(raw: string, type: InferredType, options: ConvertOptions): string | null {
  if (type === "null") return null;

  if (raw.trim() === "") {
    if (options.emptyAsNull || type !== "text") return null;
    return quoteSqlString("", options.dialect);
  }

  const trimmed = raw.trim();
  switch (type) {
    case "integer":
    case "decimal":
      return trimmed;
    case "boolean": {
      const isTrue = trimmed.toLowerCase() === "true";
      if (options.dialect === "postgres") return isTrue ? "TRUE" : "FALSE";
      return isTrue ? "1" : "0";
    }
    case "date": {
      const literal = quoteSqlString(trimmed, options.dialect);
      return options.dialect === "sqlite" ? literal : `DATE ${literal}`;
    }
    case "timestamp": {
      const literal = quoteSqlString(normalizeTimestamp(trimmed), options.dialect);
      return options.dialect === "sqlite" ? literal : `TIMESTAMP ${literal}`;
    }
    default:
      return quoteSqlString(raw, options.dialect);
  }
}

function clampBatchSize(requested: number, columns: number, dialect: SqlDialect): number {
  const safe = Number.isFinite(requested) ? Math.floor(requested) : 1;
  const floor = Math.max(1, safe);
  const limit = DIALECT_LIMITS[dialect].valuesPerStatement;
  return Math.max(1, Math.min(floor, Math.floor(limit / Math.max(1, columns))));
}

export function convertCsv(text: string, options: ConvertOptions): ConvertResult {
  const warnings: string[] = [];

  if (!text.trim()) {
    return {
      ok: false,
      sql: "",
      issues: [],
      warnings,
      columns: [],
      stats: emptyStats(),
    };
  }

  const delimiter = options.delimiter;
  if (Array.from(delimiter).length !== 1) {
    return {
      ok: false,
      sql: "",
      issues: [{ line: 1, column: null, message: "The delimiter must be exactly one character." }],
      warnings,
      columns: [],
      stats: emptyStats(),
    };
  }

  const table = options.table.trim();
  if (!table) {
    return {
      ok: false,
      sql: "",
      issues: [
        {
          line: 1,
          column: null,
          message: "Enter the target table name, for example public.orders.",
        },
      ],
      warnings,
      columns: [],
      stats: emptyStats(),
    };
  }
  if (!TABLE_RE.test(table)) {
    return {
      ok: false,
      sql: "",
      issues: [
        {
          line: 1,
          column: null,
          message: `"${table}" is not a plain table name. Use letters, digits, underscores, and at most one dot, such as public.orders.`,
        },
      ],
      warnings,
      columns: [],
      stats: emptyStats(),
    };
  }

  const parsed = parseCsv(text, delimiter);
  const issues = [...parsed.issues];

  let headerNames: string[] | null = null;
  let dataRows = parsed.rows;

  if (options.hasHeader) {
    if (parsed.rows.length === 0) {
      issues.push({
        line: 1,
        column: null,
        message: "The CSV has no header row. Paste the header line or turn off the header option.",
      });
      return { ok: false, sql: "", issues, warnings, columns: [], stats: emptyStats() };
    }
    const normalized = normalizeHeaderNames(parsed.rows[0].values);
    headerNames = normalized.names;
    issues.push(...normalized.issues);
    dataRows = parsed.rows.slice(1);
  }

  if (dataRows.length === 0) {
    issues.push({
      line: parsed.rows[0]?.line ?? 1,
      column: null,
      message: options.hasHeader
        ? "The header row has no data rows below it, so there is nothing to insert."
        : "The CSV has no data rows.",
    });
    return { ok: false, sql: "", issues, warnings, columns: [], stats: emptyStats() };
  }

  if (!headerNames) {
    const width = dataRows[0].values.length;
    headerNames = Array.from({ length: width }, (_, index) => `column_${index + 1}`);
  }

  const expected = headerNames.length;
  if (expected === 0) {
    return {
      ok: false,
      sql: "",
      issues: [...issues, { line: 1, column: null, message: "No columns were detected." }],
      warnings,
      columns: [],
      stats: emptyStats(),
    };
  }

  for (const row of dataRows) {
    if (row.values.length !== expected) {
      issues.push({
        line: row.line,
        column: null,
        message: `Line ${row.line} has ${row.values.length} field${row.values.length === 1 ? "" : "s"} but the header defines ${expected}. A delimiter or quote inside an unquoted value is the usual cause.`,
      });
    }
    if (issues.length >= MAX_ISSUES) break;
  }

  if (issues.length > 0) {
    return {
      ok: false,
      sql: "",
      issues: issues.slice(0, MAX_ISSUES),
      warnings,
      columns: [],
      stats: { ...emptyStats(), rows: dataRows.length, columns: expected },
    };
  }

  const columns: ColumnMeta[] = headerNames.map((name, index) => {
    const values = dataRows.map((row) => row.values[index] ?? "");
    const nulls = values.filter((value) => value.trim() === "").length;
    const type = options.inferTypes ? mergeTypes(values.map(classifyValue)) : "text";
    return { name, type, nulls };
  });

  const typeCounts = emptyTypeCounts();
  for (const column of columns) typeCounts[column.type] += 1;

  const duplicateTypeWarning =
    options.inferTypes &&
    columns.some((column) => column.type === "text") &&
    columns.some((column) => column.type !== "text" && column.type !== "null");
  if (duplicateTypeWarning) {
    warnings.push(
      "Column types are inferred per column. Check the type table before you run the SQL, because one non-numeric row turns its whole column into text.",
    );
  }

  const leadingZeroColumns = columns.filter((column, index) => {
    if (column.type !== "text") return false;
    const values = dataRows.map((row) => (row.values[index] ?? "").trim());
    return (
      values.every((value) => value === "" || ALL_DIGITS_RE.test(value)) &&
      values.some((value) => LEADING_ZERO_RE.test(value))
    );
  });
  for (const column of leadingZeroColumns.slice(0, 2)) {
    warnings.push(
      `Column "${column.name}" has leading zeros, so it stays text. Emitting it as a number would drop them.`,
    );
  }

  if (options.dialect === "postgres") {
    const longNames = columns.filter((column) => utf8Bytes(column.name) > 63);
    if (longNames.length > 0) {
      warnings.push(
        `${longNames.length} column name${longNames.length === 1 ? "" : "s"} exceed PostgreSQL's 63-byte identifier limit and would be truncated. Shorten the header before importing.`,
      );
    }
  }

  let nulCount = 0;
  let backslashCount = 0;
  let zonedTimestampCount = 0;
  for (const row of dataRows) {
    for (const value of row.values) {
      if (value.includes("\u0000")) nulCount += 1;
      if (value.includes("\\")) backslashCount += 1;
      const trimmed = value.trim();
      if (
        /[T ]/.test(trimmed) &&
        /(?:Z|[+-]\d{2}:?\d{2})$/.test(trimmed) &&
        isTimestampValue(trimmed)
      ) {
        zonedTimestampCount += 1;
      }
    }
  }

  if (nulCount > 0) {
    warnings.push(
      `${nulCount} value${nulCount === 1 ? "" : "s"} contained a NUL (0x00) byte. PostgreSQL cannot store it in text, so it was removed from the output.`,
    );
  }
  if (backslashCount > 0 && options.dialect === "postgres") {
    warnings.push(
      "Backslashes were kept literally, which is correct when standard_conforming_strings is on (the PostgreSQL default since 9.1).",
    );
  }
  if (backslashCount > 0 && options.dialect === "mysql") {
    warnings.push(
      `MySQL treats a backslash as an escape character, so ${backslashCount} value${backslashCount === 1 ? "" : "s"} had each backslash doubled.`,
    );
  }
  if (zonedTimestampCount > 0) {
    warnings.push(
      `${zonedTimestampCount} timestamp${zonedTimestampCount === 1 ? "" : "s"} carried a timezone offset that was dropped. Use a timestamptz column and add the offset back if the zone matters.`,
    );
  }

  const requestedBatch = Math.floor(Number(options.rowsPerStatement));
  const safeRequested = Number.isFinite(requestedBatch) && requestedBatch > 0 ? requestedBatch : 1;
  if (safeRequested !== options.rowsPerStatement) {
    warnings.push("Rows per statement must be a whole number of at least 1, so it was set to 1.");
  }

  const batchSize = clampBatchSize(requestedBatch, columns.length, options.dialect);
  if (batchSize < safeRequested) {
    warnings.push(
      `The batch was reduced from ${safeRequested} to ${batchSize} rows per statement. ${columns.length} columns × ${safeRequested} rows would pass the dialect's ${DIALECT_LIMITS[options.dialect].valuesPerStatement.toLocaleString("en-US")}-value statement limit.`,
    );
  }

  const columnList = columns
    .map((column) => quoteIdentifier(column.name, options.dialect))
    .join(", ");
  const tableSql = quoteTable(table, options.dialect);
  const statements: string[] = [];
  let nullCount = 0;

  for (let start = 0; start < dataRows.length; start += batchSize) {
    const chunk = dataRows.slice(start, start + batchSize);
    const tuples = chunk.map((row) => {
      const literals = columns.map((column, index) => {
        const literal = renderLiteral(row.values[index] ?? "", column.type, options);
        if (literal === null) nullCount += 1;
        return literal === null ? "NULL" : literal;
      });
      return `  (${literals.join(", ")})`;
    });
    statements.push(`INSERT INTO ${tableSql} (${columnList}) VALUES\n${tuples.join(",\n")};`);
  }

  const largestStatement = statements.reduce(
    (largest, statement) => Math.max(largest, utf8Bytes(statement)),
    0,
  );
  const limit = DIALECT_LIMITS[options.dialect];
  if (largestStatement > limit.maxSqlBytes) {
    warnings.push(
      `The largest statement is ${Math.ceil(largestStatement / 1024)} KB, above this dialect's statement text limit. Lower rows per statement or split the file.`,
    );
  }
  if (options.dialect === "mysql" && largestStatement > 4 * 1024 * 1024) {
    warnings.push(
      "A statement above 4 MB needs max_allowed_packet raised on older MySQL servers (4 MB was the 5.7 default; 8.0 defaults to 64 MB).",
    );
  }

  const body = statements.join("\n\n");
  const sql = options.wrapInTransaction ? `BEGIN;\n\n${body}\n\nCOMMIT;\n` : `${body}\n`;

  return {
    ok: true,
    sql,
    issues: [],
    warnings,
    columns,
    stats: {
      rows: dataRows.length,
      columns: columns.length,
      statements: statements.length,
      nulls: nullCount,
      bytes: utf8Bytes(sql),
      typeCounts,
    },
  };
}
