import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "nested-json-to-csv",
  name: "Nested JSON to CSV Flattener",
  category: "developer",
  tagline:
    "Flatten nested JSON arrays into Excel-ready CSV with dot-notation columns, row explosion, UTF-8 BOM, and leading-zero protection.",
  description:
    "Flatten nested JSON arrays into Excel-ready CSV: dot-notation or row explosion, BOM, leading-zero and formula guards, exact JSON error lines.",
  keywords: [
    "flatten nested json array to csv online",
    "nested json to csv converter",
    "convert json to excel csv",
    "dot notation flatten json to csv",
    "json array to csv rows",
    "excel safe csv from json",
  ],
  relatedSlugs: ["json-formatter", "json-to-zod", "json-to-openapi"],
  chainTargets: [],
  execution: "local",
  privacyNote:
    "JSON text and uploaded .json files are parsed, flattened, and encoded inside this tab, including the Web Worker used for large files. Nothing is uploaded.",
  howItWorks: [
    "Paste an array of nested JSON objects, or click Load Example to open a two-order payload with a nested customer object and an items array.",
    "Pick a mode: flatten keeps each array in one cell as JSON text, while explode writes one row per element of the first array in each record.",
    "Set the delimiter, line ending, BOM, and guards, then copy the CSV or download it as a .csv file for Excel, Sheets, or a database import.",
  ],
  faqs: [
    {
      question: "Why does explode mode only expand one array per record?",
      answer:
        "Expanding every nested array at once multiplies rows into a cartesian product, which silently inflates totals: an order with 3 items and 2 refunds becomes 6 rows. The tool expands the first array it finds, keeps deeper arrays as JSON text, and reports how many cells still hold nested data so the row count stays predictable.",
    },
    {
      question: "Why do SKUs such as 007-BOOK or phone numbers lose their leading zeros in Excel?",
      answer:
        'Excel guesses a cell type on import and turns a zero-padded digit string into a number, so 007 becomes 7. With the Excel text guard on, those values export as ="007", which Excel reads as text, and digit strings longer than 15 characters stay intact instead of being rounded.',
    },
    {
      question: "Do I need the UTF-8 BOM?",
      answer:
        "Use it when the file goes to Excel on Windows, which reads a CSV without a BOM as the system code page and turns accented or CJK names into mojibake. Turn it off for PostgreSQL COPY, MySQL LOAD DATA, or pandas, because those tools treat a leading BOM as the first character of the column name.",
    },
    {
      question: "Are cell values that start with =, +, - or @ escaped?",
      answer:
        "Yes. With the formula guard on, any text cell that starts with those characters gets a leading apostrophe, so a name like =cmd|'/c calc'!A0 stays text instead of becoming a spreadsheet formula. Real numbers such as -5 are left alone.",
    },
  ],
  datePublished: "2026-12-10",
  supportsEmbed: true,
};
