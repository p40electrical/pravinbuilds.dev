import { describe, expect, it } from "vitest";
import { type ConvertOptions, DEFAULT_OPTIONS, SAMPLE_CSV, convertCsv, parseCsv } from "./logic";

function options(overrides: Partial<ConvertOptions> = {}): ConvertOptions {
  return { ...DEFAULT_OPTIONS, wrapInTransaction: false, ...overrides };
}

describe("csv-to-sql-insert logic", () => {
  it("builds a multi-row PostgreSQL INSERT with inferred column types", () => {
    const csv = 'id,name,active\n1,"Ada, Lovelace",true\n2,Grace,false';
    const result = convertCsv(csv, options({ table: "people" }));

    expect(result.ok).toBe(true);
    expect(result.sql).toBe(
      'INSERT INTO "people" ("id", "name", "active") VALUES\n  (1, \'Ada, Lovelace\', TRUE),\n  (2, \'Grace\', FALSE);\n',
    );
    expect(result.columns.map((column) => column.type)).toEqual(["integer", "text", "boolean"]);
    expect(result.stats).toMatchObject({ rows: 2, columns: 3, statements: 1, nulls: 0 });
    expect(result.issues).toEqual([]);
  });

  it("escapes quotes, keeps Unicode, emits typed dates, and turns empty cells into NULL", () => {
    const csv = `id,note,amount,day
1,"It's ""quoted""",12.50,2024-01-31
2,"path C:\\temp",,2024-02-29
3,名前,0,2024-03-01`;
    const result = convertCsv(csv, options({ table: "t" }));

    expect(result.ok).toBe(true);
    expect(result.sql).toContain("'It''s \"quoted\"'");
    expect(result.sql).toContain("'path C:\\temp'");
    expect(result.sql).toContain("DATE '2024-02-29'");
    expect(result.sql).toContain("'名前'");
    expect(result.sql).toContain("(2, 'path C:\\temp', NULL, DATE '2024-02-29')");
    expect(result.stats.nulls).toBe(1);
    expect(result.columns.find((column) => column.name === "amount")?.type).toBe("decimal");
  });

  it("doubles backslashes and quotes for MySQL, and uses backtick identifiers", () => {
    const csv = `id,note
1,"back\\slash"
2,"it's"`;
    const result = convertCsv(csv, options({ dialect: "mysql", table: "t" }));

    expect(result.ok).toBe(true);
    expect(result.sql).toContain("INSERT INTO `t` (`id`, `note`) VALUES");
    expect(result.sql).toContain("'back\\\\slash'");
    expect(result.sql).toContain("'it''s'");
    expect(result.warnings.some((warning) => warning.includes("doubled"))).toBe(true);
  });

  it("reports an unterminated quote with the line and column where it opened", () => {
    const result = convertCsv('id,name\n1,"oops', options());

    expect(result.ok).toBe(false);
    expect(result.sql).toBe("");
    const unterminated = result.issues.find((issue) => issue.message.includes("never closed"));
    expect(unterminated?.line).toBe(2);
    expect(unterminated?.column).toBe(3);
  });

  it("reports ragged rows by physical line and blocks generation", () => {
    const result = convertCsv("id,name\n1,Ada\n2\n", options());

    expect(result.ok).toBe(false);
    expect(result.sql).toBe("");
    expect(result.issues[0].line).toBe(3);
    expect(result.issues[0].message).toContain("1 field");
    expect(result.issues[0].message).toContain("defines 2");
  });

  it("handles empty, header-only, and invalid-delimiter input without throwing", () => {
    const empty = convertCsv("", options());
    expect(empty.ok).toBe(false);
    expect(empty.sql).toBe("");
    expect(empty.issues).toEqual([]);
    expect(empty.stats.rows).toBe(0);

    const headerOnly = convertCsv("id,name\n", options());
    expect(headerOnly.ok).toBe(false);
    expect(headerOnly.issues[0].message).toContain("no data rows");

    const badDelimiter = convertCsv("id,name\n1,Ada", options({ delimiter: ",," }));
    expect(badDelimiter.ok).toBe(false);
    expect(badDelimiter.issues[0].message).toContain("exactly one character");

    const badTable = convertCsv("id\n1", options({ table: "users; DROP TABLE users" }));
    expect(badTable.ok).toBe(false);
    expect(badTable.issues[0].message).toContain("not a plain table name");
  });

  it("splits rows into the requested number of statements and clamps to the dialect limit", () => {
    const csv = `id,name\n${Array.from({ length: 5 }, (_, index) => `${index + 1},name${index + 1}`).join("\n")}`;
    const chunked = convertCsv(csv, options({ table: "t", rowsPerStatement: 2 }));
    expect(chunked.stats.statements).toBe(3);
    expect((chunked.sql.match(/INSERT INTO/g) ?? []).length).toBe(3);
    expect(chunked.sql.trimEnd().endsWith(";")).toBe(true);

    const wideHeader = Array.from({ length: 60 }, (_, index) => `c${index + 1}`).join(",");
    const wideRow = Array.from({ length: 60 }, () => "1").join(",");
    const wide = convertCsv(`${wideHeader}\n${wideRow}`, {
      ...options({ dialect: "sqlite", table: "wide", rowsPerStatement: 1000 }),
      wrapInTransaction: true,
    });
    expect(wide.ok).toBe(true);
    expect(wide.warnings.some((warning) => warning.includes("32,766"))).toBe(true);
    expect(wide.warnings.some((warning) => warning.includes("reduced from 1000"))).toBe(true);
    expect(wide.stats.statements).toBe(1);
  });

  it("keeps leading-zero ZIP codes as text and merges integer plus decimal into decimal", () => {
    const csv = `zip,mixed,dec,when
00501,1,1.5,2024-01-15
90210,2.5,2,2024-02-15T10:00:00Z`;
    const result = convertCsv(csv, options({ table: "t" }));

    expect(result.ok).toBe(true);
    expect(result.columns.map((column) => column.type)).toEqual([
      "text",
      "decimal",
      "decimal",
      "text",
    ]);
    expect(result.sql).toContain("'00501'");
    expect(result.warnings.some((warning) => warning.includes("leading zeros"))).toBe(true);
    expect(result.warnings.some((warning) => warning.includes("timezone offset"))).toBe(true);
  });

  it("quotes identifiers per dialect and supports a schema-qualified table", () => {
    const csv = 'select,"weird ""name""",total\n1,2,3';
    const postgres = convertCsv(csv, options({ table: "public.orders" }));
    expect(postgres.ok).toBe(true);
    expect(postgres.sql).toContain('INSERT INTO "public"."orders"');
    expect(postgres.sql).toContain('"select", "weird ""name""", "total"');

    const mysql = convertCsv(csv, options({ dialect: "mysql", table: "public.orders" }));
    expect(mysql.sql).toContain("INSERT INTO `public`.`orders`");
    expect(mysql.sql).toContain('`select`, `weird "name"`, `total`');
  });

  it("supports headerless CSV, SQLite literals, and empty strings when NULL mapping is off", () => {
    const headerless = convertCsv("1,Ada\n2,Grace", options({ hasHeader: false, table: "t" }));
    expect(headerless.ok).toBe(true);
    expect(headerless.sql).toContain('("column_1", "column_2")');

    const sqlite = convertCsv(
      "id,day,flag\n1,2024-04-01,true",
      options({ dialect: "sqlite", table: "t" }),
    );
    expect(sqlite.sql).toContain("'2024-04-01'");
    expect(sqlite.sql).toContain("1");
    expect(sqlite.sql).not.toContain("DATE '");

    const keepEmpty = convertCsv("id,note\n1,x\n2,", options({ table: "t", emptyAsNull: false }));
    expect(keepEmpty.sql).toContain("(2, '')");
  });

  it("strips NUL bytes with a warning and survives a 2,000-row payload deterministically", () => {
    const nul = convertCsv('id,note\n1,"a\u0000b"', options({ table: "t" }));
    expect(nul.ok).toBe(true);
    expect(nul.sql).toContain("'ab'");
    expect(nul.warnings.some((warning) => warning.includes("NUL"))).toBe(true);

    const rows = Array.from(
      { length: 2000 },
      (_, index) => `${index + 1},"name ${index}",${index}.5`,
    );
    const csv = `id,name,score\n${rows.join("\n")}`;
    const first = convertCsv(csv, options({ table: "t", rowsPerStatement: 500 }));
    const second = convertCsv(csv, options({ table: "t", rowsPerStatement: 500 }));

    expect(first.ok).toBe(true);
    expect(first.stats.rows).toBe(2000);
    expect(first.stats.statements).toBe(4);
    expect(first.stats.bytes).toBeGreaterThan(10_000);
    expect(first.sql).toBe(second.sql);
    expect(first.sql.endsWith("COMMIT;\n")).toBe(false);
  });

  it("wraps statements in a transaction by default and parses the sample CSV", () => {
    const result = convertCsv(SAMPLE_CSV, DEFAULT_OPTIONS);

    expect(result.ok).toBe(true);
    expect(result.sql.startsWith("BEGIN;\n\n")).toBe(true);
    expect(result.sql.endsWith("COMMIT;\n")).toBe(true);
    expect(result.stats.rows).toBe(5);
    expect(result.stats.columns).toBe(7);
    expect(result.stats.nulls).toBe(1);
    expect(result.columns.map((column) => column.name)).toContain("signup_date");
    expect(result.columns.find((column) => column.name === "signup_date")?.type).toBe("date");
  });

  it("parses embedded newlines and doubled quotes into single cell values", () => {
    const { rows, issues } = parseCsv('id,note\n1,"line one\nline two"\n2,"a ""b"""', ",");

    expect(issues).toEqual([]);
    expect(rows).toHaveLength(3);
    expect(rows[1].values[1]).toBe("line one\nline two");
    expect(rows[1].line).toBe(2);
    expect(rows[2].values[1]).toBe('a "b"');
    expect(rows[2].line).toBe(4);
  });
});
