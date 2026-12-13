import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "excel-column-index",
  name: "Excel Column Letter to Number Converter",
  category: "data",
  tagline:
    "Convert Excel column letters to numbers and back in one batch, with 0-based indexes, A1 references, and range counts.",
  description:
    "Convert Excel column letters to numbers and back: A is 1, XFD is 16,384, AB12 gives column 28, and A:E counts five columns.",
  keywords: [
    "excel column letter to number",
    "convert column letters to index",
    "excel column number converter",
    "xfd column number",
    "column letter to number formula",
    "google sheets column letter to index",
    "ab12 column number",
    "base 26 column numbering",
  ],
  relatedSlugs: ["csv-to-sql-insert", "nested-json-to-csv", "json-formatter"],
  execution: "local",
  privacyNote:
    "Column references are converted in this tab; the list you paste and the table it produces are never uploaded, logged, or saved.",
  howItWorks: [
    "Paste column letters (A, AB, XFD), 1-based numbers (28, 16384), A1 cell references (AB12, $C$5), or ranges (A:E). Separate them with spaces, commas, or new lines.",
    "Each token is converted both ways at once: letters to a 1-based column number and a 0-based index, or a number back to letters. A malformed token is reported with its line and character position instead of being skipped.",
    "Copy the tab-separated table straight into a spreadsheet, or switch the output to JSON for a script. Nothing is generated until every token parses.",
  ],
  faqs: [
    {
      question: "What column number is XFD?",
      answer:
        "XFD is column 16,384, the last column of an Excel worksheet, so its 0-based index is 16,383. Three letters is the maximum, and ZZZ would be 18,278 in plain bijective base-26, which no Excel sheet has. This converter accepts values past XFD as valid math but marks them as outside the sheet.",
    },
    {
      question: "Why is there no column 0, and how does the base-26 math work?",
      answer:
        "Excel letters are bijective base-26: there is no zero digit, so A is 1 rather than 0. Use number = number * 26 + (letter - 64) for each letter, which gives A = 1, Z = 26, AA = 27, and AZ = 52. Going back needs the same shift: subtract 1 before taking the remainder, or 26 maps to A instead of Z.",
    },
    {
      question: "Which index does my library expect: 0-based or 1-based?",
      answer:
        "openpyxl exposes cell.column and worksheet.cell(row=1, column=1) as 1-based, Google Apps Script getRange(row, column) is 1-based, Pandas read_excel yields 0-based positional indexes, and SheetJS utils.decode_cell returns a 0-based .c. Subtract 1 when moving an Excel number into a 0-based library, and add 1 on the way back.",
    },
    {
      question: "Does the converter read my spreadsheet or upload my column list?",
      answer:
        "No. Only the text you paste is parsed, and the conversion runs in this browser tab. No file is opened, no cell value is read, and the list is not sent to a server or stored in an account.",
    },
  ],
  datePublished: "2026-12-13",
  supportsEmbed: true,
};
