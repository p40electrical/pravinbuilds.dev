/**
 * Pure spreadsheet redaction logic for Indian PAN and common PII.
 * No React, DOM, network, or storage imports so the same code runs in tests and the browser.
 */

export type StructuredCategory = "pan" | "aadhaar" | "gstin" | "email" | "phone" | "ifsc" | "card";

export type HeaderCategory = "name" | "dob" | "address" | "bankAccount";

export type RedactionCategory = StructuredCategory | HeaderCategory | "custom";

export type RedactionStyle = "label" | "token";

export type DelimiterOption = "auto" | "," | "\t" | ";" | "|";

export interface RedactOptions {
  delimiter: DelimiterOption;
  hasHeader: boolean;
  detectColumns: boolean;
  categories: Record<StructuredCategory, boolean>;
  style: RedactionStyle;
  customTerms: string[];
}

export interface RedactionFinding {
  /** 1-based row in the source sheet. Row 1 is the header when hasHeader is true. */
  row: number;
  /** 1-based column index. */
  column: number;
  columnName: string;
  category: RedactionCategory;
  count: number;
}

export interface HeaderMatch {
  column: number;
  name: string;
  category: HeaderCategory | StructuredCategory;
}

export interface RedactStats {
  rows: number;
  columns: number;
  cellsRedacted: number;
  replacements: number;
  byCategory: Record<RedactionCategory, number>;
}

export type RedactResult =
  | {
      ok: false;
      error: string;
      line?: number;
      column?: number;
    }
  | {
      ok: true;
      csv: string;
      stats: RedactStats;
      headerMatches: HeaderMatch[];
      findings: RedactionFinding[];
      findingsTruncated: boolean;
      warnings: string[];
      delimiter: string;
      bytes: number;
    };

export const MAX_INPUT_CHARS = 1_000_000;
export const MAX_ROWS = 50_000;
export const MAX_CELLS = 250_000;
export const MAX_COLUMNS = 400;
export const MAX_FINDINGS = 500;
export const MAX_CUSTOM_TERMS = 50;

export const STRUCTURED_CATEGORIES: { key: StructuredCategory; label: string; hint: string }[] = [
  { key: "pan", label: "PAN", hint: "Permanent Account Number" },
  { key: "aadhaar", label: "Aadhaar", hint: "12 digits with Verhoeff check" },
  { key: "gstin", label: "GSTIN", hint: "15-character GST number" },
  { key: "email", label: "Email", hint: "Email addresses" },
  { key: "phone", label: "Phone", hint: "Indian mobile numbers" },
  { key: "ifsc", label: "IFSC", hint: "11-character bank code" },
  { key: "card", label: "Card", hint: "13–19 digits with Luhn check" },
];

export const CATEGORY_LABELS: Record<RedactionCategory, string> = {
  pan: "PAN",
  aadhaar: "AADHAAR",
  gstin: "GSTIN",
  email: "EMAIL",
  phone: "PHONE",
  ifsc: "IFSC",
  card: "CARD",
  name: "NAME",
  dob: "DOB",
  address: "ADDRESS",
  bankAccount: "BANK_ACCOUNT",
  custom: "TERM",
};

const CATEGORY_PRIORITY: Record<RedactionCategory, number> = {
  email: 0,
  gstin: 1,
  pan: 2,
  aadhaar: 3,
  ifsc: 4,
  card: 5,
  phone: 6,
  custom: 7,
  name: 8,
  dob: 9,
  address: 10,
  bankAccount: 11,
};

export const DEFAULT_REDACT_OPTIONS: RedactOptions = {
  delimiter: "auto",
  hasHeader: true,
  detectColumns: true,
  categories: {
    pan: true,
    aadhaar: true,
    gstin: true,
    email: true,
    phone: true,
    ifsc: true,
    card: true,
  },
  style: "label",
  customTerms: [],
};

export const SAMPLE_CSV = `employee_id,full_name,pan_number,aadhaar_number,gstin,email,phone,dob,address,ifsc,bank_account,notes
EMP-1042,Ramesh Kumar,ABCPD1234E,2345 6789 0124,27ABCPD1234E1Z5,ramesh.kumar@example.in,+91 98765 43210,1988-04-12,"14 MG Road, Pune 411001",HDFC0001234,50100234567890,"PAN ABCPD1234E repeated; alt email ramesh.k@example.in"
EMP-1043,Sunita Sharma,BCDPF5678L,3456 7890 1238,29BCDPF5678L1Z2,sunita.sharma@example.in,98765-43211,1992-11-03,"22 Park Street, Kolkata 700016",ICIC0004321,012345678901,"Call 98765 43211 or use PAN BCDPF5678L"
EMP-1044,"Maria D'Souza",CDEPG9012N,4567 8901 2341,07CDEPG9012N1Z9,maria.dsouza@example.in,+91 91234 56789,1979-08-21,"Flat 5B, Goa 403001",SBIN0009876,30111222333444,"Aadhaar 4567 8901 2341 on file; GSTIN 07CDEPG9012N1Z9"
EMP-1045,Arjun Nair,DFGPK3456Q,2678 9012 3456,32DFGPK3456Q1Z4,arjun.nair@example.in,87654 32109,1995-02-17,"8 Lake View, Kochi 682016",KKBK0004567,40100999888777,"No unstructured PII in this note; card 4111 1111 1111 1111 needs review"`;

export function sanitizeRedactOptions(raw: unknown): RedactOptions {
  const next: RedactOptions = {
    ...DEFAULT_REDACT_OPTIONS,
    categories: { ...DEFAULT_REDACT_OPTIONS.categories },
    customTerms: [],
  };
  if (!raw || typeof raw !== "object") return next;
  const value = raw as Record<string, unknown>;
  if (
    typeof value.delimiter === "string" &&
    (value.delimiter === "auto" ||
      value.delimiter === "," ||
      value.delimiter === "\t" ||
      value.delimiter === ";" ||
      value.delimiter === "|")
  ) {
    next.delimiter = value.delimiter;
  }
  if (typeof value.hasHeader === "boolean") next.hasHeader = value.hasHeader;
  if (typeof value.detectColumns === "boolean") next.detectColumns = value.detectColumns;
  if (value.style === "label" || value.style === "token") next.style = value.style;
  if (value.categories && typeof value.categories === "object") {
    const rawCategories = value.categories as Record<string, unknown>;
    for (const category of STRUCTURED_CATEGORIES) {
      if (typeof rawCategories[category.key] === "boolean") {
        next.categories[category.key] = rawCategories[category.key] as boolean;
      }
    }
  }
  return next;
}

export function normalizeCustomTerms(raw: string[] | undefined): string[] {
  const terms: string[] = [];
  for (const item of raw ?? []) {
    if (typeof item !== "string") continue;
    const cleaned = item.trim().replace(/\s+/g, " ");
    if (cleaned.length < 2 || cleaned.length > 120) continue;
    if (terms.length >= MAX_CUSTOM_TERMS) break;
    if (!terms.some((term) => term.toLowerCase() === cleaned.toLowerCase())) terms.push(cleaned);
  }
  return terms;
}

export function stringifyCsv(rows: string[][], delimiter = ","): string {
  return rows
    .map((row) =>
      row
        .map((cell) => {
          const needsQuotes =
            cell.includes(delimiter) ||
            cell.includes('"') ||
            cell.includes("\n") ||
            cell.includes("\r") ||
            /^\s|\s$/.test(cell);
          return needsQuotes ? `"${cell.replaceAll('"', '""')}"` : cell;
        })
        .join(delimiter),
    )
    .join("\n");
}

interface CsvRow {
  values: string[];
  line: number;
}

interface ParsedCsv {
  rows: CsvRow[];
  error?: { message: string; line: number; column: number };
}

function parseCsv(text: string, delimiter: string): ParsedCsv {
  const rows: CsvRow[] = [];
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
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

    if (char === delimiter) {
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
    return {
      rows,
      error: {
        message: `The quoted cell starting at line ${quoteLine}, column ${quoteColumn} is never closed. Add the missing double quote.`,
        line: quoteLine,
        column: quoteColumn,
      },
    };
  }

  if (rowHasContent || field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push({ values: row, line: rowStartLine });
  }

  return { rows };
}

export function detectDelimiter(text: string): string {
  const sample = text.slice(0, 4_000);
  const counts: Record<string, number> = { ",": 0, "\t": 0, ";": 0, "|": 0 };
  let inQuotes = false;
  for (let index = 0; index < sample.length; index += 1) {
    const char = sample[index];
    if (char === '"') {
      if (inQuotes && sample[index + 1] === '"') {
        index += 1;
        continue;
      }
      inQuotes = !inQuotes;
      continue;
    }
    if (inQuotes) continue;
    if (char === "\n" || char === "\r") break;
    if (char in counts) counts[char] += 1;
  }
  let best = ",";
  let bestCount = 0;
  for (const candidate of [",", "\t", ";", "|"]) {
    if (counts[candidate] > bestCount) {
      best = candidate;
      bestCount = counts[candidate];
    }
  }
  return best;
}

type ColumnKind = HeaderCategory | StructuredCategory;

const COMPACT_HEADER_ALIASES: Record<string, ColumnKind> = {
  name: "name",
  fullname: "name",
  firstname: "name",
  lastname: "name",
  surname: "name",
  middlename: "name",
  fathername: "name",
  mothersname: "name",
  mothername: "name",
  spousename: "name",
  applicantname: "name",
  customername: "name",
  employeename: "name",
  vendorname: "name",
  suppliername: "name",
  shareholdername: "name",
  holdername: "name",
  nomineename: "name",
  beneficiaryname: "name",
  contactname: "name",
  pannumber: "pan",
  pannum: "pan",
  panno: "pan",
  pancard: "pan",
  pancardnumber: "pan",
  permanentaccountnumber: "pan",
  aadhaarnumber: "aadhaar",
  aadhaarnum: "aadhaar",
  aadhaarno: "aadhaar",
  aadharnumber: "aadhaar",
  aadharnum: "aadhaar",
  aadharno: "aadhaar",
  aadhaar: "aadhaar",
  aadhar: "aadhaar",
  adhar: "aadhaar",
  uidai: "aadhaar",
  gstin: "gstin",
  gstnumber: "gstin",
  gstnum: "gstin",
  gstno: "gstin",
  email: "email",
  emailid: "email",
  emailaddress: "email",
  mail: "email",
  mailid: "email",
  phone: "phone",
  phonenumber: "phone",
  phonenum: "phone",
  phoneno: "phone",
  mobile: "phone",
  mobilenumber: "phone",
  mobilenum: "phone",
  mobileno: "phone",
  whatsapp: "phone",
  whatsappnumber: "phone",
  contact: "phone",
  contactnumber: "phone",
  contactno: "phone",
  ifsc: "ifsc",
  ifsccode: "ifsc",
  ifscnumber: "ifsc",
  accountnumber: "bankAccount",
  accountno: "bankAccount",
  accountnum: "bankAccount",
  acno: "bankAccount",
  acctno: "bankAccount",
  bankaccount: "bankAccount",
  bankaccountnumber: "bankAccount",
  bankaccountno: "bankAccount",
  bankacno: "bankAccount",
  cardnumber: "card",
  cardno: "card",
  cardnum: "card",
  creditcard: "card",
  debitcard: "card",
  dob: "dob",
  dateofbirth: "dob",
  birthdate: "dob",
  birthday: "dob",
  address: "address",
  addressline: "address",
  addr: "address",
  street: "address",
  streetaddress: "address",
  residentialaddress: "address",
};

const NAME_EXCLUSIONS = new Set([
  "bank",
  "company",
  "organisation",
  "organization",
  "institution",
  "branch",
  "product",
  "item",
  "file",
  "project",
  "plan",
  "scheme",
  "brand",
  "category",
  "model",
  "status",
  "type",
  "table",
  "sheet",
  "column",
  "field",
  "event",
  "task",
  "role",
  "team",
  "department",
]);

function headerTokens(header: string): string[] {
  const spaced = header.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase();
  return spaced
    .split(/[^a-z0-9]+/)
    .map((token) => token.replace(/\d+$/, ""))
    .filter((token) => token.length > 0);
}

export function classifyHeader(header: string): ColumnKind | null {
  const compact = header
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "")
    .replace(/\d+$/, "");
  if (compact && COMPACT_HEADER_ALIASES[compact]) return COMPACT_HEADER_ALIASES[compact];

  const tokens = headerTokens(header);
  if (tokens.length === 0) return null;
  const has = (token: string) => tokens.includes(token);
  const hasAny = (...list: string[]) => list.some((token) => has(token));

  if (hasAny("name", "naam") && !tokens.some((token) => NAME_EXCLUSIONS.has(token))) {
    return "name";
  }
  if (hasAny("email", "emails", "mail") || (has("e") && has("mail"))) return "email";
  if (
    has("gstin") ||
    (has("gst") && hasAny("no", "number", "num", "id", "in", "registration", "code"))
  ) {
    return "gstin";
  }
  if (hasAny("aadhaar", "aadhar", "adhar", "uidai")) return "aadhaar";
  if (has("ifsc")) return "ifsc";
  if (has("pan") || (has("permanent") && has("account"))) return "pan";
  if (has("card") && !hasAny("status", "type", "network", "expiry", "exp", "month", "year")) {
    return "card";
  }
  if (hasAny("account", "acct", "acno", "accno")) return "bankAccount";
  if (
    hasAny("phone", "mobile", "whatsapp", "telephone", "tel", "cell") ||
    (tokens.length === 1 && has("contact"))
  ) {
    return "phone";
  }
  if (hasAny("dob", "birth", "birthdate", "birthday")) return "dob";
  if (hasAny("address", "addr", "street")) return "address";
  return null;
}

export function detectColumnsForHeader(header: string[]): HeaderMatch[] {
  const matches: HeaderMatch[] = [];
  header.forEach((name, index) => {
    const category = classifyHeader(name);
    if (category)
      matches.push({ column: index + 1, name: name.trim() || `column ${index + 1}`, category });
  });
  return matches;
}

function emptyCategoryCounts(): Record<RedactionCategory, number> {
  return {
    pan: 0,
    aadhaar: 0,
    gstin: 0,
    email: 0,
    phone: 0,
    ifsc: 0,
    card: 0,
    name: 0,
    dob: 0,
    address: 0,
    bankAccount: 0,
    custom: 0,
  };
}

const PAN_HOLDER_CODES = new Set(["A", "B", "C", "F", "G", "H", "J", "L", "P", "T"]);

const VERHOEFF_D = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
  [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8],
  [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2],
  [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
];

const VERHOEFF_P = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
  [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
  [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
  [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];

export function verhoeffValid(digits: string): boolean {
  if (!/^\d+$/.test(digits)) return false;
  let checksum = 0;
  for (let index = 0; index < digits.length; index += 1) {
    const digit = Number(digits[digits.length - 1 - index]);
    checksum = VERHOEFF_D[checksum][VERHOEFF_P[index % 8][digit]];
  }
  return checksum === 0;
}

export function verhoeffCheckDigit(prefix: string): string | null {
  if (!/^\d+$/.test(prefix)) return null;
  for (let digit = 0; digit <= 9; digit += 1) {
    if (verhoeffValid(`${prefix}${digit}`)) return String(digit);
  }
  return null;
}

export function isValidAadhaar(raw: string): boolean {
  const digits = raw.replace(/[ -]/g, "");
  return /^[2-9]\d{11}$/.test(digits) && verhoeffValid(digits);
}

export function isValidPan(raw: string): boolean {
  const value = raw.trim().toUpperCase();
  return /^[A-Z]{5}\d{4}[A-Z]$/.test(value) && PAN_HOLDER_CODES.has(value[3]);
}

export function isValidGstin(raw: string): boolean {
  const value = raw.trim().toUpperCase();
  if (!/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z0-9]Z[A-Z0-9]$/.test(value)) return false;
  const state = Number(value.slice(0, 2));
  if (!((state >= 1 && state <= 38) || state === 97)) return false;
  return PAN_HOLDER_CODES.has(value[5]);
}

export function isValidIfsc(raw: string): boolean {
  return /^[A-Za-z]{4}0[A-Za-z0-9]{6}$/.test(raw.trim());
}

function luhnValid(digits: string): boolean {
  let sum = 0;
  let double = false;
  for (let index = digits.length - 1; index >= 0; index -= 1) {
    let digit = Number(digits[index]);
    if (double) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    double = !double;
  }
  return digits.length > 0 && sum % 10 === 0;
}

interface MatchSpan {
  start: number;
  end: number;
  category: RedactionCategory;
}

function hasAlnumBoundary(value: string, start: number, end: number): boolean {
  const before = start > 0 ? value[start - 1] : "";
  const after = end < value.length ? value[end] : "";
  return !/[A-Za-z0-9]/.test(before) && !/[A-Za-z0-9]/.test(after);
}

function hasDigitBoundary(value: string, start: number, end: number): boolean {
  const before = start > 0 ? value[start - 1] : "";
  const after = end < value.length ? value[end] : "";
  return !/[0-9]/.test(before) && !/[0-9]/.test(after);
}

const LOCAL_EMAIL_CHARS = /[A-Za-z0-9._%+-]/;
const DOMAIN_EMAIL_CHARS = /[A-Za-z0-9.-]/;

function findEmails(value: string): MatchSpan[] {
  const spans: MatchSpan[] = [];
  if (!value.includes("@")) return spans;
  let searchFrom = 0;

  while (searchFrom < value.length) {
    const at = value.indexOf("@", searchFrom);
    if (at === -1) break;
    searchFrom = at + 1;

    let start = at;
    while (start > 0 && at - start < 64 && LOCAL_EMAIL_CHARS.test(value[start - 1])) start -= 1;
    if (start === at) continue;
    if (start > 0 && LOCAL_EMAIL_CHARS.test(value[start - 1])) continue;

    let end = at + 1;
    while (end < value.length && end - at <= 254 && DOMAIN_EMAIL_CHARS.test(value[end])) end += 1;
    while (end > at + 1 && (value[end - 1] === "." || value[end - 1] === "-")) end -= 1;
    if (end <= at + 1 || end - start > 254) continue;
    if (end < value.length && /[A-Za-z0-9@]/.test(value[end])) continue;

    const local = value.slice(start, at);
    const domain = value.slice(at + 1, end);
    if (local.length > 64 || local.startsWith(".") || local.endsWith(".") || local.includes("..")) {
      continue;
    }
    if (!domain.includes(".")) continue;
    const labels = domain.split(".");
    if (
      labels.length < 2 ||
      labels.some(
        (label) =>
          label.length === 0 || label.length > 63 || label.startsWith("-") || label.endsWith("-"),
      )
    ) {
      continue;
    }
    if (!/^[A-Za-z]{2,}$/.test(labels[labels.length - 1])) continue;

    spans.push({ start, end, category: "email" });
    searchFrom = end;
  }

  return spans;
}

const GSTIN_RE = /\d{2}[A-Za-z]{5}\d{4}[A-Za-z][A-Za-z0-9][A-Za-z][A-Za-z0-9]/g;
const PAN_RE = /[A-Za-z]{5}\d{4}[A-Za-z]/g;
const AADHAAR_RE = /[2-9]\d{3}[ -]?\d{4}[ -]?\d{4}/g;
const IFSC_RE = /[A-Za-z]{4}0[A-Za-z0-9]{6}/g;
const CARD_RE = /\d(?:[ -]?\d){12,18}/g;
const PHONE_RE =
  /(?:\+?91[\s.-]?|0[\s.-]?)?(?:[6-9]\d{4}[\s.-]?\d{5}|[6-9]\d{2}[\s.-]\d{3}[\s.-]\d{4})/g;

function findStructuredSpans(
  value: string,
  enabled: Record<StructuredCategory, boolean>,
): MatchSpan[] {
  const spans: MatchSpan[] = [];

  if (enabled.email) spans.push(...findEmails(value));

  if (enabled.gstin && /\d/.test(value)) {
    GSTIN_RE.lastIndex = 0;
    for (let match = GSTIN_RE.exec(value); match; match = GSTIN_RE.exec(value)) {
      const token = match[0];
      const start = match.index;
      const end = start + token.length;
      if (!hasAlnumBoundary(value, start, end)) continue;
      if (isValidGstin(token)) spans.push({ start, end, category: "gstin" });
    }
  }

  if (enabled.pan) {
    PAN_RE.lastIndex = 0;
    for (let match = PAN_RE.exec(value); match; match = PAN_RE.exec(value)) {
      const token = match[0];
      const start = match.index;
      const end = start + token.length;
      if (!hasAlnumBoundary(value, start, end)) continue;
      if (isValidPan(token)) spans.push({ start, end, category: "pan" });
    }
  }

  if (enabled.aadhaar && /\d/.test(value)) {
    AADHAAR_RE.lastIndex = 0;
    for (let match = AADHAAR_RE.exec(value); match; match = AADHAAR_RE.exec(value)) {
      const token = match[0];
      const start = match.index;
      const end = start + token.length;
      if (!hasDigitBoundary(value, start, end)) continue;
      if (isValidAadhaar(token)) spans.push({ start, end, category: "aadhaar" });
    }
  }

  if (enabled.ifsc) {
    IFSC_RE.lastIndex = 0;
    for (let match = IFSC_RE.exec(value); match; match = IFSC_RE.exec(value)) {
      const token = match[0];
      const start = match.index;
      const end = start + token.length;
      if (!hasAlnumBoundary(value, start, end)) continue;
      spans.push({ start, end, category: "ifsc" });
    }
  }

  if (enabled.card && /\d/.test(value)) {
    CARD_RE.lastIndex = 0;
    for (let match = CARD_RE.exec(value); match; match = CARD_RE.exec(value)) {
      const token = match[0];
      const start = match.index;
      const end = start + token.length;
      if (!hasDigitBoundary(value, start, end)) continue;
      const digits = token.replace(/[ -]/g, "");
      if (digits.length >= 13 && digits.length <= 19 && luhnValid(digits)) {
        spans.push({ start, end, category: "card" });
      }
    }
  }

  if (enabled.phone) {
    PHONE_RE.lastIndex = 0;
    for (let match = PHONE_RE.exec(value); match; match = PHONE_RE.exec(value)) {
      const token = match[0];
      const start = match.index;
      const end = start + token.length;
      if (!hasAlnumBoundary(value, start, end)) continue;
      const digits = token.replace(/\D/g, "");
      if (digits.length < 10 || digits.length > 13) continue;
      spans.push({ start, end, category: "phone" });
    }
  }

  return spans;
}

function isWordCharacter(char: string): boolean {
  return char.length > 0 && /[\p{L}\p{N}_]/u.test(char);
}

function findCustomSpans(value: string, terms: string[]): MatchSpan[] {
  const spans: MatchSpan[] = [];
  if (terms.length === 0) return spans;
  const lowerValue = value.toLowerCase();
  for (const term of terms) {
    const needle = term.toLowerCase();
    let from = 0;
    while (from < lowerValue.length) {
      const start = lowerValue.indexOf(needle, from);
      if (start === -1) break;
      const end = start + needle.length;
      const before = start > 0 ? value[start - 1] : "";
      const after = end < value.length ? value[end] : "";
      if (!isWordCharacter(before) && !isWordCharacter(after)) {
        spans.push({ start, end, category: "custom" });
      }
      from = start + Math.max(1, needle.length);
    }
  }
  return spans;
}

function selectSpans(spans: MatchSpan[]): MatchSpan[] {
  if (spans.length === 0) return spans;
  const sorted = [...spans].sort(
    (a, b) =>
      a.start - b.start ||
      b.end - a.end ||
      CATEGORY_PRIORITY[a.category] - CATEGORY_PRIORITY[b.category],
  );
  const selected: MatchSpan[] = [];
  let cursor = -1;
  for (const span of sorted) {
    if (span.start >= cursor) {
      selected.push(span);
      cursor = span.end;
    }
  }
  return selected;
}

function canonicalValue(category: RedactionCategory, raw: string): string {
  const compact = raw.trim().replace(/\s+/g, " ");
  if (category === "email") return compact.toLowerCase();
  if (category === "phone") {
    const digits = compact.replace(/\D/g, "");
    if (digits.length === 12 && digits.startsWith("91")) return digits.slice(2);
    if (digits.length === 11 && digits.startsWith("0")) return digits.slice(1);
    return digits;
  }
  if (category === "aadhaar" || category === "card") {
    return compact.replace(/[ -]/g, "");
  }
  return compact.toUpperCase();
}

interface Replacer {
  replace(category: RedactionCategory, raw: string): string;
}

function createReplacer(style: RedactionStyle): Replacer {
  const counts = new Map<RedactionCategory, number>();
  const tokens = new Map<string, string>();
  return {
    replace(category, raw) {
      const label = CATEGORY_LABELS[category];
      if (style === "label") return `[${label}]`;
      const key = `${category}:${canonicalValue(category, raw)}`;
      const existing = tokens.get(key);
      if (existing) return existing;
      const next = (counts.get(category) ?? 0) + 1;
      counts.set(category, next);
      const token = `[${label}_${next}]`;
      tokens.set(key, token);
      return token;
    },
  };
}

interface CellResult {
  text: string;
  categories: [RedactionCategory, number][];
}

function redactCell(
  value: string,
  columnKind: ColumnKind | null,
  categories: Record<StructuredCategory, boolean>,
  customTerms: string[],
  replacer: Replacer,
): CellResult {
  if (columnKind) {
    if (value.trim() === "") return { text: value, categories: [] };
    return { text: replacer.replace(columnKind, value), categories: [[columnKind, 1]] };
  }

  const spans = selectSpans([
    ...findStructuredSpans(value, categories),
    ...findCustomSpans(value, customTerms),
  ]);
  if (spans.length === 0) return { text: value, categories: [] };

  const counts = new Map<RedactionCategory, number>();
  let output = "";
  let cursor = 0;
  for (const span of spans) {
    output += value.slice(cursor, span.start);
    output += replacer.replace(span.category, value.slice(span.start, span.end));
    counts.set(span.category, (counts.get(span.category) ?? 0) + 1);
    cursor = span.end;
  }
  output += value.slice(cursor);
  return { text: output, categories: [...counts.entries()] };
}

function headerKindEnabled(kind: ColumnKind, options: RedactOptions): boolean {
  if (!options.detectColumns) return false;
  if (kind === "name" || kind === "dob" || kind === "address" || kind === "bankAccount") {
    return true;
  }
  return options.categories[kind];
}

export function redactSpreadsheet(input: string, options: RedactOptions): RedactResult {
  if (!input.trim()) {
    return { ok: false, error: "Paste CSV data or open a .csv, .tsv, or .xlsx file first." };
  }
  if (input.length > MAX_INPUT_CHARS) {
    return {
      ok: false,
      error: `The input is ${input.length.toLocaleString("en-US")} characters, above the ${MAX_INPUT_CHARS.toLocaleString("en-US")}-character limit. Split the sheet or remove extra columns first.`,
    };
  }

  const delimiter = options.delimiter === "auto" ? detectDelimiter(input) : options.delimiter;
  const parsed = parseCsv(input, delimiter);
  if (parsed.error) {
    return {
      ok: false,
      error: parsed.error.message,
      line: parsed.error.line,
      column: parsed.error.column,
    };
  }
  if (parsed.rows.length === 0) {
    return { ok: false, error: "No CSV rows were found in the input." };
  }

  const rows = parsed.rows;
  const maxColumns = rows.reduce((max, row) => Math.max(max, row.values.length), 0);
  const totalCells = rows.reduce((total, row) => total + row.values.length, 0);
  if (rows.length > MAX_ROWS) {
    return {
      ok: false,
      error: `The sheet has ${rows.length.toLocaleString("en-US")} rows, above the ${MAX_ROWS.toLocaleString("en-US")}-row limit. Split the sheet before redacting.`,
    };
  }
  if (maxColumns > MAX_COLUMNS) {
    return {
      ok: false,
      error: `The sheet has ${maxColumns.toLocaleString("en-US")} columns, above the ${MAX_COLUMNS}-column limit. Remove unused columns before redacting.`,
    };
  }
  if (totalCells > MAX_CELLS) {
    return {
      ok: false,
      error: `The sheet has ${totalCells.toLocaleString("en-US")} cells, above the ${MAX_CELLS.toLocaleString("en-US")}-cell limit. Split the sheet before redacting.`,
    };
  }

  const warnings: string[] = [];
  const hasHeader = options.hasHeader;
  const headerRow = hasHeader ? rows[0] : null;
  const dataRows = hasHeader ? rows.slice(1) : rows;
  const headerNames = headerRow ? headerRow.values : [];
  const expectedColumns = headerRow ? headerRow.values.length : rows[0].values.length;
  const ragged = dataRows.filter((row) => row.values.length !== expectedColumns);
  if (ragged.length > 0) {
    const sample = ragged
      .slice(0, 3)
      .map((row) => row.line)
      .join(", ");
    warnings.push(
      `${ragged.length.toLocaleString("en-US")} row${ragged.length === 1 ? "" : "s"} have a column count different from the ${hasHeader ? "header" : "first row"} (${expectedColumns}). Redaction still runs cell by cell. Lines: ${sample}${ragged.length > 3 ? ", ..." : ""}.`,
    );
  }
  if (!hasHeader && options.detectColumns) {
    warnings.push(
      "Header-aware column redaction is skipped because “First row is header” is off. Structured patterns still run in every cell.",
    );
  }

  const headerMatches: HeaderMatch[] = [];
  const columnKinds: (ColumnKind | null)[] = new Array(maxColumns).fill(null);
  if (hasHeader && options.detectColumns) {
    for (const match of detectColumnsForHeader(headerNames)) {
      if (headerKindEnabled(match.category, options)) {
        headerMatches.push(match);
        columnKinds[match.column - 1] = match.category;
      }
    }
  }

  const customTerms = normalizeCustomTerms(options.customTerms);
  const replacer = createReplacer(options.style);
  const byCategory = emptyCategoryCounts();
  const findings: RedactionFinding[] = [];
  let findingsTruncated = false;
  let cellsRedacted = 0;
  let replacements = 0;

  const record = (
    rowNumber: number,
    columnIndex: number,
    columnName: string,
    categories: [RedactionCategory, number][],
  ) => {
    if (categories.length === 0) return;
    cellsRedacted += 1;
    for (const [category, count] of categories) {
      replacements += count;
      byCategory[category] += count;
      if (findings.length < MAX_FINDINGS) {
        findings.push({
          row: rowNumber,
          column: columnIndex + 1,
          columnName: columnName || `column ${columnIndex + 1}`,
          category,
          count,
        });
      } else {
        findingsTruncated = true;
      }
    }
  };

  const outputRows: string[][] = [];
  let displayHeaderNames: string[] = [];

  if (headerRow) {
    const headerResults = headerRow.values.map((cell) =>
      redactCell(cell, null, options.categories, customTerms, replacer),
    );
    displayHeaderNames = headerResults.map((result) => result.text);
    headerResults.forEach((result, index) => {
      record(1, index, displayHeaderNames[index] ?? "", result.categories);
    });
    for (const match of headerMatches) {
      match.name = displayHeaderNames[match.column - 1]?.trim() || match.name;
    }
    outputRows.push(displayHeaderNames);
  }

  dataRows.forEach((row, rowIndex) => {
    const rowNumber = hasHeader ? rowIndex + 2 : rowIndex + 1;
    const redactedRow = row.values.map((cell, index) => {
      const kind = index < columnKinds.length ? columnKinds[index] : null;
      const result = redactCell(cell, kind, options.categories, customTerms, replacer);
      record(rowNumber, index, displayHeaderNames[index] ?? "", result.categories);
      return result.text;
    });
    outputRows.push(redactedRow);
  });

  const csv = stringifyCsv(outputRows, delimiter);

  return {
    ok: true,
    csv,
    stats: {
      rows: dataRows.length,
      columns: maxColumns,
      cellsRedacted,
      replacements,
      byCategory,
    },
    headerMatches,
    findings,
    findingsTruncated,
    warnings,
    delimiter,
    bytes: new TextEncoder().encode(csv).length,
  };
}
