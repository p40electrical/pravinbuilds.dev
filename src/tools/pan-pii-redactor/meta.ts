import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "pan-pii-redactor",
  name: "Redact PAN & PII in CSV and Excel Files",
  category: "data",
  tagline:
    "Redact Indian PAN numbers, Aadhaar, GSTIN, emails, phones, and name or address columns from CSV or Excel spreadsheets in your browser.",
  description:
    "Redact Indian PAN, Aadhaar, GSTIN, emails, phones, and PII columns from CSV or Excel files in your browser, then export a clean CSV.",
  keywords: [
    "redact pan numbers in excel csv online offline",
    "redact pan number in excel",
    "mask pan card number in csv",
    "remove pii from excel spreadsheet",
    "aadhaar redaction tool browser",
    "anonymize shareholder spreadsheet",
    "redact pii before sharing",
    "xlsx pii redactor",
  ],
  relatedSlugs: ["csv-to-sql-insert", "excel-column-index", "nested-json-to-csv"],
  chainTargets: [{ slug: "csv-to-sql-insert", label: "CSV to SQL" }],
  execution: "local",
  privacyNote:
    "The CSV text, selected XLSX workbook, cell values, and redacted output stay in this browser tab; XLSX files are unzipped locally, extra terms are never shared, and no file or identifier is uploaded.",
  howItWorks: [
    "Paste CSV or TSV data, or open and drop a .csv, .tsv, or .xlsx file. XLSX workbooks are unzipped in the tab with the browser's built-in decompression; choose a worksheet when the workbook has more than one.",
    "The first row is read as headers by default. Columns named full_name, pan_number, aadhaar_number, gstin, email, phone, dob, address, ifsc, bank_account, or card are redacted cell by cell, while every other cell is scanned for structured identifiers.",
    "Detection covers PAN structure and holder codes, Aadhaar numbers with a valid Verhoeff check digit, GSTIN before its embedded PAN, IFSC codes, emails, Indian mobile numbers, and Luhn-valid card numbers. Add extra names or addresses as exact terms when a header is unclear.",
    "Pick clear labels like [PAN] or deterministic numbered tokens like [PAN_1] that preserve row linkage. Review counts and header matches without exposing original values, then download the redacted CSV. XLSX formatting and formulas are not preserved.",
  ],
  faqs: [
    {
      question: "Does this redactor upload my CSV or XLSX file to a server?",
      answer:
        "No. Parsing, XLSX decompression, header detection, and replacement run in this browser tab. The selected file, cell values, extra terms, and output are not sent to a server, logged, or saved. The Share button copies only your redaction settings through the URL hash, never cell data or extra terms. Review the downloaded file before you send it anywhere.",
    },
    {
      question: "Which Indian PAN formats are detected?",
      answer:
        "The tool matches the ten-character PAN shape: five letters, four digits, and one letter, with a valid fourth-character holder code (A, B, C, F, G, H, J, L, P, or T). Lowercase PANs are accepted. Free-text detection checks structure only, because the tenth check digit algorithm is not published; if a column header is pan_number or pan, every non-empty value in that column is redacted even when the format is malformed.",
    },
    {
      question: "How are Aadhaar numbers and checksums handled?",
      answer:
        "A 12-digit number is treated as Aadhaar only when the first digit is 2–9 and the twelfth digit passes the Verhoeff checksum. Spaced or hyphenated 4-4-4 forms such as 2345 6789 0124 are detected. A 12-digit number that starts with 0 or 1 or fails the checksum is not auto-redacted in free text, but a column with an aadhaar_number or aadhaar header is redacted in full. The sample data uses synthetic numbers generated for the example.",
    },
    {
      question: "Are legacy .xls files supported, and what happens to XLSX formatting?",
      answer:
        "No. Legacy .xls, macro-enabled .xlsm, and binary .xlsb files are rejected with a message; save the workbook as .xlsx or CSV first. For .xlsx files, each worksheet is converted to rows for redaction and exported as a plain redacted CSV. Formulas are not evaluated or rewritten (cached values are read), and formulas, cell formatting, merged-cell layout, and extra sheets are not preserved in the CSV. Use the worksheet selector for multi-sheet workbooks.",
    },
    {
      question: "Why was a name, date of birth, or address not redacted?",
      answer:
        "Names, dates of birth, addresses, and bank account numbers are redacted by header name, not guessed from free text. Rename generic headers to clear names such as full_name, dob, address_line_1, or account_number, or list the exact names and addresses under Extra terms to redact. Headers such as product_name, project_name, and bank_name are intentionally excluded from automatic column redaction so normal business columns survive.",
    },
  ],
  datePublished: "2026-12-17",
  supportsEmbed: true,
};
