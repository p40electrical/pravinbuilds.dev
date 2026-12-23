/**
 * Pure Excel column reference converter.
 * No React, DOM, or network imports so the same code runs in unit tests and the page.
 *
 * Excel addresses columns in bijective base-26: A is 1, Z is 26, AA is 27.
 * There is no zero digit, so the mapping is not plain base-26 and index 0 never exists.
 */

/** Excel's last column, XFD. */
export const MAX_EXCEL_COLUMNS = 16_384;
/** ZZZ, the highest value expressible with three letters. */
export const MAX_LETTER_COLUMNS = 18_278;
/** References accepted in one conversion. */
export const MAX_REFERENCES = 2_000;

export type RowKind = "letter" | "number" | "cell" | "range";

export type OutputFormat = "table" | "json";

export interface ColumnRow {
  /** Token exactly as typed. */
  input: string;
  kind: RowKind;
  /** First column of the reference, as letters. */
  letters: string;
  /** Last column of a range, as letters. */
  endLetters: string | null;
  /** 1-based column number (first column for a range). */
  number: number;
  /** 1-based last column number of a range. */
  endNumber: number | null;
  /** 0-based array index used by xlsx, pandas, and Google Sheets APIs. */
  index: number;
  /** 1-based sheet row of an A1 reference, when the token had digits. */
  row: number | null;
  /** True when the reference used $ anchors. */
  absolute: boolean;
  /** Number of columns covered: 1 for a single reference. */
  count: number;
  /** Per-row remark, such as a column outside Excel's sheet. */
  note: string | null;
}

export interface ConvertIssue {
  /** 1-based line in the pasted input. */
  line: number;
  /** 1-based character position on that line. */
  column: number;
  token: string;
  message: string;
}

export interface ConvertStats {
  references: number;
  columns: number;
  cells: number;
  ranges: number;
  maxNumber: number;
  beyondExcel: number;
}

export interface ConvertResult {
  ok: boolean;
  rows: ColumnRow[];
  issues: ConvertIssue[];
  warnings: string[];
  table: string;
  json: string;
  stats: ConvertStats;
}

const LETTERS_RE = /^\$?([A-Za-z]{1,4})\$?$/;
const NUMBER_RE = /^\d{1,9}$/;
const CELL_RE = /^(\$?)([A-Za-z]{1,4})(\$?)(\d{1,7})$/;
const RANGE_RE = /^\s*(\$?)([A-Za-z]{1,4})(\$?)\s*:\s*(\$?)([A-Za-z]{1,4})(\$?)\s*$/;

export const SAMPLE_INPUT = `A
B
Z
AA
AB
ZZ
AAA
XFD
28
702
16384
AB12
$C$5
A:E`;

/** Convert letters to a 1-based column number, or null when the label is invalid. */
export function lettersToNumber(label: string): number | null {
  const value = label.trim().toUpperCase();
  if (!/^[A-Z]{1,3}$/.test(value)) return null;
  let total = 0;
  for (const char of value) {
    total = total * 26 + (char.charCodeAt(0) - 64);
  }
  if (total < 1 || total > MAX_LETTER_COLUMNS) return null;
  return total;
}

/** Convert a 1-based column number to letters, or null when the number is out of range. */
export function numberToLetters(value: number): string | null {
  if (!Number.isInteger(value) || value < 1 || value > MAX_LETTER_COLUMNS) return null;
  let remaining = value;
  let letters = "";
  while (remaining > 0) {
    const digit = (remaining - 1) % 26;
    letters = String.fromCharCode(65 + digit) + letters;
    remaining = Math.floor((remaining - 1) / 26);
  }
  return letters;
}

function emptyStats(): ConvertStats {
  return { references: 0, columns: 0, cells: 0, ranges: 0, maxNumber: 0, beyondExcel: 0 };
}

interface Token {
  raw: string;
  column: number;
}

/** Split one line into tokens, keeping ranges (A:E) together and tracking character positions. */
function tokenizeLine(line: string): Token[] {
  const tokens: Token[] = [];
  let start = 0;

  const collect = (segment: string, offset: number) => {
    if (!segment.trim()) return;
    if (RANGE_RE.test(segment)) {
      const first = /\S/.exec(segment);
      tokens.push({ raw: segment.trim(), column: offset + (first ? first.index : 0) + 1 });
      return;
    }
    for (const match of segment.matchAll(/\S+/g)) {
      tokens.push({ raw: match[0], column: offset + (match.index ?? 0) + 1 });
    }
  };

  for (let index = 0; index <= line.length; index += 1) {
    const isSeparator = index === line.length || line[index] === "," || line[index] === ";";
    if (!isSeparator) continue;
    const segment = line.slice(start, index);
    collect(segment, start);
    start = index + 1;
  }

  return tokens;
}

function describeToken(token: string): string {
  return `"${token}" is not a column reference. Use letters (AB), a number (28), a cell (AB12), or a range (A:E).`;
}

function buildRow(
  token: Token,
  kind: RowKind,
  letters: string,
  number: number,
  extra: { endLetters?: string; endNumber?: number; row?: number; absolute?: boolean } = {},
): ColumnRow {
  const endLetters = extra.endLetters ?? null;
  const endNumber = extra.endNumber ?? number;
  const count = Math.abs(endNumber - number) + 1;
  const notes: string[] = [];
  if (number > MAX_EXCEL_COLUMNS || endNumber > MAX_EXCEL_COLUMNS) {
    notes.push(
      `Outside Excel's sheet: the last column is XFD (${MAX_EXCEL_COLUMNS.toLocaleString("en-US")}). The base-26 math still reaches ZZZ (${MAX_LETTER_COLUMNS.toLocaleString("en-US")}).`,
    );
  }
  if (extra.absolute) notes.push("$ anchors were removed; column letters and row stayed the same.");
  return {
    input: token.raw,
    kind,
    letters,
    endLetters,
    number,
    endNumber: extra.endNumber ?? null,
    index: number - 1,
    row: extra.row ?? null,
    absolute: Boolean(extra.absolute),
    count,
    note: notes.length > 0 ? notes.join(" ") : null,
  };
}

/**
 * Convert a batch of column references in either direction.
 * Letters, 1-based numbers, A1 cells, and ranges are all accepted in one list.
 */
export function convertColumns(input: string): ConvertResult {
  const rows: ColumnRow[] = [];
  const issues: ConvertIssue[] = [];
  const warnings: string[] = [];
  const stats = emptyStats();

  if (!input.trim()) {
    return {
      ok: false,
      rows: [],
      issues: [],
      warnings,
      table: "",
      json: "[]",
      stats,
    };
  }

  const lines = input.split(/\r?\n/);
  let sawLowercase = false;
  let truncated = false;

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const tokens = tokenizeLine(lines[lineIndex]);
    for (const token of tokens) {
      if (rows.length >= MAX_REFERENCES) {
        truncated = true;
        break;
      }
      const line = lineIndex + 1;
      const { raw } = token;

      if (RANGE_RE.test(raw)) {
        const match = RANGE_RE.exec(raw);
        if (!match) continue;
        const [, startAnchor, startLetters, , endAnchor, endLetters] = match;
        const startValue = lettersToNumber(startLetters);
        const endValue = lettersToNumber(endLetters);
        if (startLetters !== startLetters.toUpperCase()) sawLowercase = true;
        if (startValue === null || endValue === null) {
          issues.push({
            line,
            column: token.column,
            token: raw,
            message: `"${raw}" is not a valid range. Both sides need one to three letters, such as A:E or AA:XFD.`,
          });
          continue;
        }
        const from = Math.min(startValue, endValue);
        const to = Math.max(startValue, endValue);
        rows.push(
          buildRow(token, "range", numberToLetters(from) ?? startLetters.toUpperCase(), from, {
            endLetters: numberToLetters(to) ?? endLetters.toUpperCase(),
            endNumber: to,
            absolute: Boolean(startAnchor || endAnchor),
          }),
        );
        stats.ranges += 1;
        stats.columns += to - from + 1;
        stats.maxNumber = Math.max(stats.maxNumber, to);
        if (to > MAX_EXCEL_COLUMNS) stats.beyondExcel += 1;
        continue;
      }

      const cellMatch = CELL_RE.exec(raw);
      if (cellMatch) {
        const [, columnAnchor, letters, rowAnchor, rowText] = cellMatch;
        const value = lettersToNumber(letters);
        if (letters !== letters.toUpperCase()) sawLowercase = true;
        if (value === null) {
          issues.push({
            line,
            column: token.column,
            token: raw,
            message: `"${raw}" has more than three letters. Excel stops at XFD (${MAX_EXCEL_COLUMNS.toLocaleString("en-US")} columns), so four-letter columns do not exist in a sheet.`,
          });
          continue;
        }
        const rowNumber = Number(rowText);
        if (rowNumber < 1) {
          issues.push({
            line,
            column: token.column,
            token: raw,
            message: `"${raw}" has row ${rowText}. Sheet rows start at 1.`,
          });
          continue;
        }
        rows.push(
          buildRow(token, "cell", letters.toUpperCase(), value, {
            row: rowNumber,
            absolute: Boolean(columnAnchor || rowAnchor),
          }),
        );
        stats.cells += 1;
        stats.columns += 1;
        stats.maxNumber = Math.max(stats.maxNumber, value);
        if (value > MAX_EXCEL_COLUMNS) stats.beyondExcel += 1;
        continue;
      }

      const letterMatch = LETTERS_RE.exec(raw);
      if (letterMatch) {
        const letters = letterMatch[1];
        if (letters.length > 3) {
          issues.push({
            line,
            column: token.column,
            token: raw,
            message: `"${raw}" has ${letters.length} letters. Excel stops at XFD (${MAX_EXCEL_COLUMNS.toLocaleString("en-US")} columns); the math reaches ZZZ (${MAX_LETTER_COLUMNS.toLocaleString("en-US")}) with three letters.`,
          });
          continue;
        }
        if (letters !== letters.toUpperCase()) sawLowercase = true;
        const value = lettersToNumber(letters);
        if (value === null) {
          issues.push({ line, column: token.column, token: raw, message: describeToken(raw) });
          continue;
        }
        rows.push(
          buildRow(token, "letter", letters.toUpperCase(), value, {
            absolute: raw.startsWith("$"),
          }),
        );
        stats.columns += 1;
        stats.maxNumber = Math.max(stats.maxNumber, value);
        continue;
      }

      if (NUMBER_RE.test(raw)) {
        const value = Number(raw);
        if (value === 0) {
          issues.push({
            line,
            column: token.column,
            token: raw,
            message: "Column numbers start at 1, so 0 has no column. A is 1 and Z is 26.",
          });
          continue;
        }
        if (value > MAX_LETTER_COLUMNS) {
          issues.push({
            line,
            column: token.column,
            token: raw,
            message: `${raw} needs more than three letters. Excel stops at XFD (${MAX_EXCEL_COLUMNS.toLocaleString("en-US")}) and the base-26 math stops at ZZZ (${MAX_LETTER_COLUMNS.toLocaleString("en-US")}).`,
          });
          continue;
        }
        const letters = numberToLetters(value);
        if (!letters) {
          issues.push({ line, column: token.column, token: raw, message: describeToken(raw) });
          continue;
        }
        rows.push(buildRow(token, "number", letters, value));
        stats.columns += 1;
        stats.maxNumber = Math.max(stats.maxNumber, value);
        if (value > MAX_EXCEL_COLUMNS) stats.beyondExcel += 1;
        continue;
      }

      issues.push({ line, column: token.column, token: raw, message: describeToken(raw) });
    }
    if (truncated) break;
  }

  if (truncated) {
    issues.push({
      line: lines.length,
      column: 1,
      token: "",
      message: `The list stopped at ${MAX_REFERENCES.toLocaleString("en-US")} references. Convert the rest in a second batch.`,
    });
  }

  if (sawLowercase) {
    warnings.push(
      "Lowercase letters were normalized to uppercase. Column letters are case-insensitive in Excel.",
    );
  }
  if (stats.beyondExcel > 0) {
    warnings.push(
      `${stats.beyondExcel} reference${stats.beyondExcel === 1 ? "" : "s"} lie past XFD, outside any Excel sheet. Keep them only for math, not for a cell address.`,
    );
  }

  stats.references = rows.length;

  const table = renderTable(rows);
  const json = JSON.stringify(
    rows.map((row) => ({
      input: row.input,
      kind: row.kind,
      letters: row.letters,
      number: row.number,
      index: row.index,
      endLetters: row.endLetters,
      endNumber: row.endNumber,
      row: row.row,
      count: row.count,
    })),
    null,
    2,
  );

  return { ok: issues.length === 0 && rows.length > 0, rows, issues, warnings, table, json, stats };
}

/** Tab-separated table: the fastest path into a spreadsheet cell grid. */
export function renderTable(rows: ColumnRow[]): string {
  if (rows.length === 0) return "";
  const header = ["input", "letters", "number", "index", "a1", "count"];
  const lines = [header.join("\t")];
  for (const row of rows) {
    const letters = row.endLetters ? `${row.letters}:${row.endLetters}` : row.letters;
    const number = row.endNumber ? `${row.number}:${row.endNumber}` : String(row.number);
    const a1 = row.row === null ? "" : `${row.letters}${row.row}`;
    lines.push([row.input, letters, number, String(row.index), a1, String(row.count)].join("\t"));
  }
  return lines.join("\n");
}
