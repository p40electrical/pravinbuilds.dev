import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "csv-to-sql-insert",
  name: "CSV to SQL INSERT Batch Generator",
  category: "data",
  tagline:
    "Turn CSV rows into multi-row INSERT statements for PostgreSQL, MySQL, or SQLite with escaped literals, NULL handling, and safe batch sizes.",
  description:
    "Convert CSV rows into PostgreSQL, MySQL, or SQLite INSERT statements with dialect-aware escaping, NULL handling, type inference, and safe batch sizes.",
  keywords: [
    "convert csv to sql insert statements",
    "csv to postgres insert",
    "csv to mysql insert generator",
    "csv to sqlite insert",
    "multi row insert generator",
    "escape csv for sql",
  ],
  relatedSlugs: ["json-to-openapi", "json-to-zod", "json-formatter"],
  execution: "local",
  privacyNote:
    "The CSV is parsed and the SQL is assembled in this tab; the file, its column values, and the generated statements are never uploaded.",
  howItWorks: [
    "Paste a CSV or open a .csv/.tsv file. Choose the delimiter, say whether the first row holds column names, and pick PostgreSQL, MySQL, or SQLite. Quotes, doubled quotes, CRLF line endings, and newlines inside quoted cells are parsed per RFC 4180.",
    "The generator infers a type per column (integer, decimal, boolean, date, timestamp, or text), escapes string literals for the chosen engine, maps empty cells to NULL, and quotes the table and column identifiers.",
    "Set rows per INSERT and the batch is automatically clamped below the dialect's value limit. Review row-level line numbers for any CSV problem, then copy or download the .sql file and run it with psql, mysql, or sqlite3.",
  ],
  faqs: [
    {
      question: "How do I escape single quotes when converting CSV to SQL?",
      answer:
        "Double every single quote inside the value: O'Brien becomes 'O''Brien'. That form is standard SQL and works in PostgreSQL, MySQL, and SQLite. MySQL additionally treats a backslash as an escape character in its default sql_mode, so each backslash must be doubled as well, or a value like C:\\temp is silently read as a tab. This generator applies both rules automatically and never wraps values in double quotes, which are identifiers in standard SQL.",
    },
    {
      question: "Why did my ZIP codes or phone numbers lose their leading zeros?",
      answer:
        "A column like 00501 or 01234 would be stored as the number 501 if it were emitted unquoted. This tool only treats a column as numeric when every value is a valid number without a leading zero, so those columns stay text and keep their zeros. Always verify the inferred type table before running the SQL, and cast the target column to text when the identifier is not arithmetic.",
    },
    {
      question: "What is the maximum number of rows I can put in one INSERT?",
      answer:
        "It depends on the engine and the column count. PostgreSQL and MySQL cap a prepared statement at 65,535 bound parameters, and SQLite allows 32,766 host parameters on 3.32.0 and later (999 before that). With 8 columns, PostgreSQL's ceiling is about 8,191 rows per statement. Because this generator writes literals rather than placeholders, those parameter caps only bind after a driver parameterizes the SQL, but the row count still controls packet and statement size, so the batch is clamped to the same safe ceiling.",
    },
    {
      question: "How are empty CSV cells and the word NULL handled?",
      answer:
        "With the default 'Empty cells become NULL' setting, an empty cell renders as the SQL keyword NULL, which is what most exports mean. Turn it off to emit an empty string instead. A literal cell containing the word NULL stays a string ('NULL') because a CSV cannot tell you whether the author meant a value or a missing value, and guessing there quietly deletes data. Empty cells inside an inferred numeric, date, or boolean column always become NULL, because those types cannot hold an empty string.",
    },
    {
      question: "Are date and boolean values converted for each database?",
      answer:
        "Dates use the standard DATE literal in PostgreSQL and MySQL and a plain text literal in SQLite, which has no dedicated date type. Booleans become TRUE and FALSE in PostgreSQL and 1 and 0 in MySQL and SQLite, matching their integer storage. Timestamps keep their wall-clock value, and a timezone offset is dropped with a warning because MySQL's TIMESTAMP literal does not accept one.",
    },
  ],
  datePublished: "2026-12-11",
  supportsEmbed: true,
};
