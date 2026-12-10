import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "nested-json-to-csv",
  name: "Nested JSON to Excel-Ready CSV Flattener",
  category: "data",
  tagline:
    "Flatten nested API JSON into Excel-ready rows with dot-notation columns, array row explosion, UTF-8 BOM, and formula-safe cells.",
  description:
    "Flatten nested JSON and API exports into Excel-ready CSV with dot-notation columns, row explosion for arrays, UTF-8 BOM, and formula-safe cells.",
  keywords: [
    "flatten nested json to csv",
    "nested json to csv",
    "json to excel csv",
    "flatten json array to csv",
    "convert api json export to csv",
    "json flatten online",
  ],
  relatedSlugs: ["json-formatter", "json-to-openapi", "json-api-diff-ignore-keys"],
  chainTargets: [],
  execution: "local",
  privacyNote:
    "Your JSON or NDJSON export is parsed, flattened, and converted inside this browser tab; nothing is uploaded or logged, and URL sharing keeps state in the # fragment that browsers never send to a server.",
  howItWorks: [
    "Paste a JSON array, a single object, an NDJSON export, or a { data: [...] } wrapper, or open a saved .json file.",
    "Choose how arrays behave: explode object arrays into child rows, join primitive arrays into one cell, or keep arrays as compact JSON text.",
    "Download the UTF-8 CSV, copy it, or share the exact input and options through a compressed URL hash, with BOM, CRLF, and optional Excel text guards.",
  ],
  faqs: [
    {
      question: "How does row explosion handle an order with three line items?",
      answer:
        "The order becomes three CSV rows and every parent field, such as the order id and customer email, is repeated on each row. One nested array becomes its own columns like items.sku and items.qty. Two sibling arrays multiply into a cartesian product, so keep the primary line-item array on Explode and switch secondary arrays to Join.",
    },
    {
      question: "Why does Excel still drop leading zeros when the CSV has a UTF-8 BOM?",
      answer:
        "The BOM only tells Excel that the file is UTF-8; it does not change how Excel guesses cell types. Keep IDs as text is a separate guard that prefixes matching values with an apostrophe, and long 16+ digit IDs are guarded too. If you skip the guard, import the CSV through Data > From Text/CSV and set the ID column to Text.",
    },
    {
      question: "What happens to a { data: [...] } wrapper and its pagination fields?",
      answer:
        "When an object contains exactly one known array such as data, results, orders, or items, the tool unwraps that array and ignores sibling metadata such as has_more or page counts. Turn off auto-unwrap and choose the JSON array strategy if you need the wrapper preserved in one row instead.",
    },
    {
      question: "Is my Stripe, Shopify, or internal API export uploaded anywhere?",
      answer:
        "No. Parsing, flattening, CSV assembly, and Web Worker execution for large files all run in your browser tab. URL sharing writes compressed state to the #s= fragment, which browsers do not send to a server, and no export is saved or uploaded.",
    },
  ],
  datePublished: "2026-12-10",
  supportsEmbed: true,
};
