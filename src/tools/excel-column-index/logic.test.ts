import { describe, expect, it } from "vitest";
import {
  MAX_EXCEL_COLUMNS,
  MAX_LETTER_COLUMNS,
  MAX_REFERENCES,
  SAMPLE_INPUT,
  convertColumns,
  lettersToNumber,
  numberToLetters,
  renderTable,
} from "./logic";

describe("excel-column-index logic", () => {
  it("maps the bijective base-26 landmarks", () => {
    expect(lettersToNumber("A")).toBe(1);
    expect(lettersToNumber("B")).toBe(2);
    expect(lettersToNumber("Z")).toBe(26);
    expect(lettersToNumber("AA")).toBe(27);
    expect(lettersToNumber("AZ")).toBe(52);
    expect(lettersToNumber("BA")).toBe(53);
    expect(lettersToNumber("ZZ")).toBe(702);
    expect(lettersToNumber("AAA")).toBe(703);
    expect(lettersToNumber("XFD")).toBe(16_384);
    expect(lettersToNumber("ZZZ")).toBe(MAX_LETTER_COLUMNS);

    expect(numberToLetters(1)).toBe("A");
    expect(numberToLetters(26)).toBe("Z");
    expect(numberToLetters(27)).toBe("AA");
    expect(numberToLetters(52)).toBe("AZ");
    expect(numberToLetters(702)).toBe("ZZ");
    expect(numberToLetters(703)).toBe("AAA");
    expect(numberToLetters(MAX_EXCEL_COLUMNS)).toBe("XFD");
    expect(numberToLetters(MAX_LETTER_COLUMNS)).toBe("ZZZ");
  });

  it("round-trips every column from 1 to ZZZ", () => {
    for (let value = 1; value <= MAX_LETTER_COLUMNS; value += 1) {
      const letters = numberToLetters(value);
      expect(letters).not.toBeNull();
      expect(lettersToNumber(letters as string)).toBe(value);
    }
  });

  it("rejects values outside the addressable range", () => {
    expect(lettersToNumber("")).toBeNull();
    expect(lettersToNumber("ABCD")).toBeNull();
    expect(lettersToNumber("A1")).toBeNull();
    expect(lettersToNumber("Ä")).toBeNull();
    expect(numberToLetters(0)).toBeNull();
    expect(numberToLetters(-5)).toBeNull();
    expect(numberToLetters(MAX_LETTER_COLUMNS + 1)).toBeNull();
    expect(numberToLetters(2.5)).toBeNull();
    expect(numberToLetters(Number.NaN)).toBeNull();
  });

  it("converts a mixed batch of letters, numbers, cells, and ranges", () => {
    const result = convertColumns("A, Z\nAA 702\nAB12\n$C$5\nA:E");

    expect(result.ok).toBe(true);
    expect(result.issues).toEqual([]);
    expect(
      result.rows.map((row) => [row.input, row.kind, row.letters, row.number, row.index]),
    ).toEqual([
      ["A", "letter", "A", 1, 0],
      ["Z", "letter", "Z", 26, 25],
      ["AA", "letter", "AA", 27, 26],
      ["702", "number", "ZZ", 702, 701],
      ["AB12", "cell", "AB", 28, 27],
      ["$C$5", "cell", "C", 3, 2],
      ["A:E", "range", "A", 1, 0],
    ]);
    expect(result.rows[4].row).toBe(12);
    expect(result.rows[5].absolute).toBe(true);
    expect(result.rows[6]).toMatchObject({ endLetters: "E", endNumber: 5, count: 5 });
    expect(result.stats).toMatchObject({ references: 7, cells: 2, ranges: 1, columns: 11 });
  });

  it("normalizes lowercase letters and reports the warning once", () => {
    const result = convertColumns("ab, xfd");

    expect(result.ok).toBe(true);
    expect(result.rows.map((row) => row.letters)).toEqual(["AB", "XFD"]);
    expect(result.warnings).toEqual([
      "Lowercase letters were normalized to uppercase. Column letters are case-insensitive in Excel.",
    ]);
  });

  it("rejects column 0 and numbers past ZZZ with the reason", () => {
    const zero = convertColumns("0");
    expect(zero.ok).toBe(false);
    expect(zero.rows).toEqual([]);
    expect(zero.issues[0]).toMatchObject({
      line: 1,
      column: 1,
      token: "0",
      message: "Column numbers start at 1, so 0 has no column. A is 1 and Z is 26.",
    });

    const tooBig = convertColumns("18279");
    expect(tooBig.ok).toBe(false);
    expect(tooBig.issues[0].message).toContain("more than three letters");
  });

  it("flags columns past XFD as valid math but outside a sheet", () => {
    const result = convertColumns("16385");

    expect(result.ok).toBe(true);
    expect(result.rows[0]).toMatchObject({ letters: "XFE", number: 16_385 });
    expect(result.rows[0].note).toContain("Outside Excel's sheet");
    expect(result.warnings[0]).toContain("past XFD");
    expect(result.stats.beyondExcel).toBe(1);
  });

  it("reports the line and column of each malformed token", () => {
    const result = convertColumns("A\nAB1C\nZZZ\nABCD\nÄ");

    expect(result.ok).toBe(false);
    const [first, second, third] = result.issues;
    expect(first).toMatchObject({ line: 2, column: 1, token: "AB1C" });
    expect(first.message).toContain("not a column reference");
    expect(second).toMatchObject({ line: 4, column: 1, token: "ABCD" });
    expect(second.message).toContain("4 letters");
    expect(third).toMatchObject({ line: 5, column: 1, token: "Ä" });
  });

  it("swaps a reversed range and counts its columns", () => {
    const result = convertColumns("E:A");

    expect(result.ok).toBe(true);
    expect(result.rows[0]).toMatchObject({
      letters: "A",
      endLetters: "E",
      number: 1,
      endNumber: 5,
      count: 5,
    });
    expect(result.stats.columns).toBe(5);
  });

  it("handles empty, punctuation-only, and oversized input without throwing", () => {
    const empty = convertColumns("   \n\t ");
    expect(empty.ok).toBe(false);
    expect(empty.rows).toEqual([]);
    expect(empty.issues).toEqual([]);
    expect(empty.table).toBe("");
    expect(empty.json).toBe("[]");

    const commas = convertColumns(",,, ;;;");
    expect(commas.ok).toBe(false);
    expect(commas.issues).toEqual([]);

    const many = Array.from({ length: MAX_REFERENCES + 1 }, (_, index) =>
      String((index % MAX_LETTER_COLUMNS) + 1),
    ).join(",");
    const oversized = convertColumns(many);
    expect(oversized.rows).toHaveLength(MAX_REFERENCES);
    expect(oversized.ok).toBe(false);
    expect(oversized.issues.at(-1)?.message).toContain("2,000 references");
  });

  it("renders a tab-separated table with a header row", () => {
    const rows = convertColumns("AB12\nA:E").rows;
    const table = renderTable(rows);
    const lines = table.split("\n");

    expect(lines[0]).toBe("input\tletters\tnumber\tindex\ta1\tcount");
    expect(lines[1]).toBe("AB12\tAB\t28\t27\tAB12\t1");
    expect(lines[2]).toBe("A:E\tA:E\t1:5\t0\t\t5");
    expect(renderTable([])).toBe("");
  });

  it("produces JSON that keeps both index bases and is deterministic", () => {
    const first = convertColumns(SAMPLE_INPUT);
    const second = convertColumns(SAMPLE_INPUT);

    expect(first.ok).toBe(true);
    expect(first.json).toBe(second.json);
    const parsed = JSON.parse(first.json) as { letters: string; number: number; index: number }[];
    expect(parsed).toHaveLength(first.rows.length);
    expect(parsed[0]).toMatchObject({ letters: "A", number: 1, index: 0 });
    expect(parsed.some((row) => row.letters === "XFD" && row.number === MAX_EXCEL_COLUMNS)).toBe(
      true,
    );
    expect(first.table.split("\n")[0]).toBe("input\tletters\tnumber\tindex\ta1\tcount");
  });
});
