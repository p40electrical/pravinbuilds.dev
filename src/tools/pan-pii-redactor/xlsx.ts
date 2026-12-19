/**
 * Zero-dependency XLSX reader.
 * Reads the ZIP central directory, inflates XML entries with the browser's built-in
 * DecompressionStream, and converts worksheets to CSV. Nothing is uploaded or evaluated.
 */

import { stringifyCsv } from "./logic";

export const MAX_XLSX_FILE_BYTES = 8 * 1024 * 1024;
const MAX_XML_BYTES = 25_000_000;
const MAX_TOTAL_XML_BYTES = 40_000_000;
const MAX_ZIP_ENTRIES = 2_000;
const MAX_SHEETS = 12;
const MAX_SHEET_ROWS = 50_000;
const MAX_SHEET_COLUMNS = 400;
const MAX_WORKBOOK_CELLS = 250_000;

export interface XlsxSheet {
  name: string;
  csv: string;
  rows: number;
  columns: number;
}

export type XlsxParseResult =
  | { ok: true; sheets: XlsxSheet[]; warnings: string[] }
  | { ok: false; error: string };

interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  uncompressedSize: number;
  localOffset: number;
}

function decodeXml(value: string): string {
  return value
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    })
    .replace(/&#(\d+);/g, (_, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    })
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&amp;", "&");
}

function getUint16(view: DataView, offset: number): number {
  return view.getUint16(offset, true);
}

function getUint32(view: DataView, offset: number): number {
  return view.getUint32(offset, true);
}

function findEndOfCentralDirectory(view: DataView): number {
  const minimum = Math.max(0, view.byteLength - 65_557);
  for (let offset = view.byteLength - 22; offset >= minimum; offset -= 1) {
    if (getUint32(view, offset) === 0x06054b50) return offset;
  }
  return -1;
}

function readZipEntries(bytes: Uint8Array): ZipEntry[] | null {
  if (bytes.length < 22) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocd = findEndOfCentralDirectory(view);
  if (eocd === -1) return null;

  const entryCount = getUint16(view, eocd + 10);
  const directorySize = getUint32(view, eocd + 12);
  const directoryOffset = getUint32(view, eocd + 16);
  if (entryCount === 0xffff || directoryOffset === 0xffffffff || directorySize === 0xffffffff) {
    return null;
  }
  if (entryCount > MAX_ZIP_ENTRIES) return null;
  if (directoryOffset + directorySize > bytes.length) return null;

  const decoder = new TextDecoder("utf-8");
  const entries: ZipEntry[] = [];
  let cursor = directoryOffset;
  const directoryEnd = directoryOffset + directorySize;

  for (let index = 0; index < entryCount; index += 1) {
    if (cursor + 46 > directoryEnd || getUint32(view, cursor) !== 0x02014b50) return null;
    const method = getUint16(view, cursor + 10);
    const compressedSize = getUint32(view, cursor + 20);
    const uncompressedSize = getUint32(view, cursor + 24);
    const nameLength = getUint16(view, cursor + 28);
    const extraLength = getUint16(view, cursor + 30);
    const commentLength = getUint16(view, cursor + 32);
    const localOffset = getUint32(view, cursor + 42);
    const nameStart = cursor + 46;
    const nameEnd = nameStart + nameLength;
    if (nameEnd > directoryEnd) return null;
    const rawName = decoder.decode(bytes.subarray(nameStart, nameEnd)).replaceAll("\\", "/");
    const name = rawName.replace(/^\/+/, "");
    entries.push({ name, method, compressedSize, uncompressedSize, localOffset });
    cursor = nameEnd + extraLength + commentLength;
  }

  return entries;
}

function getEntryData(bytes: Uint8Array, entry: ZipEntry): Uint8Array | null {
  if (entry.localOffset + 30 > bytes.length) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (getUint32(view, entry.localOffset) !== 0x04034b50) return null;
  const nameLength = getUint16(view, entry.localOffset + 26);
  const extraLength = getUint16(view, entry.localOffset + 28);
  const dataStart = entry.localOffset + 30 + nameLength + extraLength;
  const dataEnd = dataStart + entry.compressedSize;
  if (dataStart > bytes.length || dataEnd > bytes.length) return null;
  return bytes.subarray(dataStart, dataEnd);
}

async function inflateEntry(bytes: Uint8Array, entry: ZipEntry): Promise<Uint8Array | null> {
  const compressed = getEntryData(bytes, entry);
  if (!compressed) return null;
  if (entry.method === 0) {
    if (compressed.length > MAX_XML_BYTES) return null;
    return compressed.slice();
  }
  if (entry.method !== 8) return null;
  if (typeof DecompressionStream === "undefined") {
    throw new Error(
      "This browser cannot decompress .xlsx files. Export the sheet as CSV and paste it instead.",
    );
  }
  const raw = compressed.buffer.slice(
    compressed.byteOffset,
    compressed.byteOffset + compressed.byteLength,
  ) as ArrayBuffer;
  const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > MAX_XML_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }
  return merged;
}

function normalizeZipPath(baseDir: string, target: string): string {
  const raw = target.startsWith("/") ? target.slice(1) : `${baseDir}${target}`;
  const parts: string[] = [];
  for (const part of raw.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  return parts.join("/");
}

function extractTextDecimal(xml: string): string {
  return xml.replace(/\r\n?/g, "\n");
}

function parseSharedStrings(xml: string): string[] {
  const strings: string[] = [];
  const cleaned = xml.replace(/<rPh\b[^>]*>[\s\S]*?<\/rPh>/g, "");
  const blocks = cleaned.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g);
  for (const block of blocks) {
    const inner = block[1];
    let value = "";
    for (const text of inner.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)) {
      value += decodeXml(text[1]);
    }
    strings.push(value);
  }
  return strings;
}

interface Relationship {
  id: string;
  target: string;
}

function parseRelationships(xml: string): Relationship[] {
  const relationships: Relationship[] = [];
  for (const tag of xml.matchAll(/<Relationship\b[^>]*>/g)) {
    const raw = tag[0];
    const id = raw.match(/\bId="([^"]+)"/)?.[1];
    const target = raw.match(/\bTarget="([^"]+)"/)?.[1];
    if (id && target) relationships.push({ id, target: decodeXml(target) });
  }
  return relationships;
}

function parseWorkbookSheets(xml: string): { name: string; relId: string }[] {
  const sheets: { name: string; relId: string }[] = [];
  for (const tag of xml.matchAll(/<sheet\b[^>]*>/g)) {
    const raw = tag[0];
    const name = raw.match(/\bname="([^"]+)"/)?.[1];
    const relId = raw.match(/\br:id="([^"]+)"/)?.[1] ?? raw.match(/\bid="([^"]+)"/)?.[1];
    if (name && relId) sheets.push({ name: decodeXml(name), relId });
  }
  return sheets;
}

const BUILTIN_DATE_FORMAT_IDS = new Set([
  14, 15, 16, 17, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 50, 51, 52, 53, 54, 55, 56, 57, 58,
]);

function parseDateStyles(xml: string): boolean[] {
  const customDateIds = new Set<number>();
  for (const tag of xml.matchAll(/<numFmt\b[^>]*>/g)) {
    const raw = tag[0];
    const id = Number(raw.match(/\bnumFmtId="(\d+)"/)?.[1] ?? Number.NaN);
    const code = raw.match(/\bformatCode="([^"]*)"/)?.[1];
    if (!Number.isFinite(id) || !code) continue;
    const normalized = decodeXml(code)
      .replace(/"[^"]*"/g, "")
      .replace(/\[[^\]]*\]/g, "")
      .toLowerCase();
    if (normalized.includes("y") || normalized.includes("d")) customDateIds.add(id);
  }

  const section = xml.match(/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/)?.[1];
  if (!section) return [];
  const styles: boolean[] = [];
  for (const tag of section.matchAll(/<xf\b[^>]*?\/?>/g)) {
    const id = Number(tag[0].match(/\bnumFmtId="(\d+)"/)?.[1] ?? 0);
    styles.push(BUILTIN_DATE_FORMAT_IDS.has(id) || customDateIds.has(id));
  }
  return styles;
}

function formatExcelDate(serial: number, use1904: boolean): string {
  if (!Number.isFinite(serial)) return "";
  const daysSinceUnix = use1904 ? serial - 24107 : serial - 25569;
  const milliseconds = Math.round(daysSinceUnix * 86_400_000);
  const date = new Date(milliseconds);
  if (Number.isNaN(date.getTime())) return "";
  const year = date.getUTCFullYear();
  if (year < 1900 || year > 9999) return "";
  const pad = (value: number) => String(value).padStart(2, "0");
  const day = `${year}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
  const hours = date.getUTCHours();
  const minutes = date.getUTCMinutes();
  const seconds = date.getUTCSeconds();
  if (hours === 0 && minutes === 0 && seconds === 0) return day;
  if (seconds === 0) return `${day} ${pad(hours)}:${pad(minutes)}`;
  return `${day} ${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
}

function columnIndexFromRef(ref: string): number | null {
  const letters = ref.match(/^([A-Za-z]+)/)?.[1];
  if (!letters) return null;
  let index = 0;
  for (const char of letters.toUpperCase()) {
    index = index * 26 + (char.charCodeAt(0) - 64);
    if (index > 16_384) return null;
  }
  return index - 1;
}

function extractInlineString(xml: string): string {
  let value = "";
  for (const text of xml.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)) {
    value += decodeXml(text[1]);
  }
  return value;
}

function parseSheetRows(
  xml: string,
  sharedStrings: string[],
  dateStyles: boolean[],
  use1904: boolean,
): { rows: string[][]; columns: number; truncated: boolean } {
  const rows: string[][] = [];
  let maxColumns = 0;
  let truncated = false;

  for (const rowMatch of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    if (rows.length >= MAX_SHEET_ROWS) {
      truncated = true;
      break;
    }
    const rowXml = rowMatch[1];
    const cells: string[] = [];
    let nextColumn = 0;

    for (const cellMatch of rowXml.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cellMatch[1];
      const body = cellMatch[2] ?? "";
      const ref = attrs.match(/\br="([^"]+)"/)?.[1];
      const parsedColumn = ref ? columnIndexFromRef(ref) : null;
      const column = parsedColumn ?? nextColumn;
      if (column >= MAX_SHEET_COLUMNS) {
        truncated = true;
        nextColumn = column + 1;
        continue;
      }
      nextColumn = column + 1;

      const type = attrs.match(/\bt="([^"]+)"/)?.[1] ?? "n";
      const styleIndex = Number(attrs.match(/\bs="(\d+)"/)?.[1] ?? Number.NaN);
      const valueXml = body.match(/<v\b[^>]*>([\s\S]*?)<\/v>/)?.[1];
      let value = "";

      if (type === "inlineStr") {
        const inlineXml = body.match(/<is\b[^>]*>([\s\S]*?)<\/is>/)?.[1];
        value = inlineXml ? extractInlineString(inlineXml) : "";
      } else if (type === "s") {
        const sharedIndex = Number.parseInt(valueXml ?? "", 10);
        value = Number.isFinite(sharedIndex) ? (sharedStrings[sharedIndex] ?? "") : "";
      } else if (type === "b") {
        value = valueXml === "1" ? "TRUE" : valueXml === "0" ? "FALSE" : "";
      } else if (type === "str" || type === "e") {
        value = valueXml ? decodeXml(valueXml) : "";
      } else if (valueXml !== undefined) {
        const raw = decodeXml(valueXml).trim();
        const isDateStyle =
          Number.isFinite(styleIndex) && styleIndex >= 0 && styleIndex < dateStyles.length
            ? dateStyles[styleIndex]
            : false;
        if (isDateStyle && /^-?\d+(?:\.\d+)?$/.test(raw)) {
          value = formatExcelDate(Number(raw), use1904);
        } else {
          value = raw;
        }
      }

      while (cells.length < column) cells.push("");
      cells[column] = value;
    }

    while (cells.length > 0 && cells[cells.length - 1] === "") cells.pop();
    if (cells.length > 0) {
      rows.push(cells);
      maxColumns = Math.max(maxColumns, cells.length);
    }
  }

  return { rows, columns: maxColumns, truncated };
}

function xmlToString(bytes: Uint8Array): string {
  return extractTextDecimal(new TextDecoder("utf-8").decode(bytes));
}

function findFallbackSheets(entries: ZipEntry[]): Relationship[] {
  return entries
    .filter((entry) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(entry.name))
    .sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }))
    .map((entry, index) => ({ id: `fallback-${index}`, target: entry.name }));
}

export async function parseXlsx(buffer: ArrayBuffer): Promise<XlsxParseResult> {
  try {
    if (buffer.byteLength === 0) return { ok: false, error: "The selected XLSX file is empty." };
    if (buffer.byteLength > MAX_XLSX_FILE_BYTES) {
      return {
        ok: false,
        error: `The XLSX file is ${(buffer.byteLength / (1024 * 1024)).toFixed(1)} MB, above the ${MAX_XLSX_FILE_BYTES / (1024 * 1024)} MB limit.`,
      };
    }

    const bytes = new Uint8Array(buffer);
    const entries = readZipEntries(bytes);
    if (!entries) {
      return {
        ok: false,
        error:
          "This file is not a readable .xlsx workbook. Re-save it as .xlsx or CSV. Legacy .xls files are not supported.",
      };
    }
    const byName = new Map(entries.map((entry) => [entry.name, entry]));
    let totalXmlBytes = 0;

    const readXml = async (path: string): Promise<string | null> => {
      const entry = byName.get(path);
      if (!entry) return null;
      const inflated = await inflateEntry(bytes, entry);
      if (!inflated) return null;
      totalXmlBytes += inflated.length;
      if (inflated.length > MAX_XML_BYTES || totalXmlBytes > MAX_TOTAL_XML_BYTES) return null;
      return xmlToString(inflated);
    };

    const workbookXml = await readXml("xl/workbook.xml");
    if (!workbookXml) {
      return {
        ok: false,
        error:
          "The workbook is missing xl/workbook.xml. Re-save it from Excel, LibreOffice, or Google Sheets as .xlsx.",
      };
    }
    const use1904 = /\bdate1904="(?:1|true)"/i.test(workbookXml);

    const relsXml = await readXml("xl/_rels/workbook.xml.rels");
    const relationships = relsXml ? parseRelationships(relsXml) : [];
    const relById = new Map(relationships.map((rel) => [rel.id, rel.target]));

    const workbookSheets = parseWorkbookSheets(workbookXml);
    const sheetSources: { name: string; path: string }[] = [];
    for (const sheet of workbookSheets) {
      const target = relById.get(sheet.relId);
      if (!target) continue;
      const path = normalizeZipPath("xl/", target);
      if (byName.has(path)) sheetSources.push({ name: sheet.name, path });
    }
    if (sheetSources.length === 0) {
      for (const fallback of findFallbackSheets(entries)) {
        sheetSources.push({ name: pathToSheetName(fallback.target), path: fallback.target });
      }
    }
    if (sheetSources.length === 0) {
      return { ok: false, error: "No worksheets were found in the workbook." };
    }

    const sharedStringsXml = await readXml("xl/sharedStrings.xml");
    const sharedStrings = sharedStringsXml ? parseSharedStrings(sharedStringsXml) : [];
    const stylesXml = await readXml("xl/styles.xml");
    const dateStyles = stylesXml ? parseDateStyles(stylesXml) : [];

    const warnings: string[] = [];
    if (sheetSources.length > MAX_SHEETS) {
      warnings.push(
        `The workbook has ${sheetSources.length} sheets; only the first ${MAX_SHEETS} are listed.`,
      );
    }

    const sheets: XlsxSheet[] = [];
    let totalCells = 0;
    for (const source of sheetSources.slice(0, MAX_SHEETS)) {
      const sheetXml = await readXml(source.path);
      if (!sheetXml) {
        warnings.push(`Sheet "${source.name}" could not be read and was skipped.`);
        continue;
      }
      const parsed = parseSheetRows(sheetXml, sharedStrings, dateStyles, use1904);
      if (parsed.truncated) {
        warnings.push(
          `Sheet "${source.name}" exceeded the ${MAX_SHEET_ROWS.toLocaleString("en-US")}-row or ${MAX_SHEET_COLUMNS}-column display limit; the remaining rows were skipped.`,
        );
      }
      if (parsed.rows.length === 0) {
        warnings.push(`Sheet "${source.name}" is empty.`);
        continue;
      }
      totalCells += parsed.rows.reduce((sum, row) => sum + row.length, 0);
      if (totalCells > MAX_WORKBOOK_CELLS) {
        warnings.push(
          `The workbook exceeded the ${MAX_WORKBOOK_CELLS.toLocaleString("en-US")}-cell limit. Split the workbook before redacting.`,
        );
        break;
      }
      sheets.push({
        name: source.name,
        csv: stringifyCsv(parsed.rows, ","),
        rows: parsed.rows.length,
        columns: parsed.columns,
      });
    }

    if (sheets.length === 0) {
      return { ok: false, error: "No readable worksheet data was found in the workbook." };
    }

    if (sheets.length > 1) {
      warnings.unshift(
        "This workbook has multiple sheets. Choose the worksheet to redact; each sheet exports as its own redacted CSV.",
      );
    }

    return { ok: true, sheets, warnings };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown XLSX read error.";
    return {
      ok: false,
      error: `Could not read the XLSX workbook: ${message}`,
    };
  }
}

function pathToSheetName(path: string): string {
  const base = path.split("/").pop() ?? "Sheet";
  return base.replace(/\.xml$/i, "");
}
