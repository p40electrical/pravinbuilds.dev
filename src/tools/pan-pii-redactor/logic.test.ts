import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_REDACT_OPTIONS,
  isValidAadhaar,
  isValidGstin,
  isValidIfsc,
  isValidPan,
  MAX_INPUT_CHARS,
  redactSpreadsheet,
  SAMPLE_CSV,
  sanitizeRedactOptions,
  verhoeffCheckDigit,
} from "./logic";
import { parseXlsx } from "./xlsx";

function sampleOptions(overrides: Partial<typeof DEFAULT_REDACT_OPTIONS> = {}) {
  return {
    ...DEFAULT_REDACT_OPTIONS,
    categories: { ...DEFAULT_REDACT_OPTIONS.categories },
    ...overrides,
  };
}

describe("PAN and identifier validation", () => {
  it("validates PAN structure and holder codes", () => {
    expect(isValidPan("ABCPD1234E")).toBe(true);
    expect(isValidPan("abcpe1234f")).toBe(true);
    expect(isValidPan("ABCDX1234F")).toBe(false);
    expect(isValidPan("ABCPD12345")).toBe(false);
    expect(isValidPan("ABCP1234E")).toBe(false);
  });

  it("validates Aadhaar with Verhoeff and GSTIN/IFSC shapes", () => {
    expect(verhoeffCheckDigit("236")).toBe("3");
    expect(isValidAadhaar("2345 6789 0124")).toBe(true);
    expect(isValidAadhaar("234567890124")).toBe(true);
    expect(isValidAadhaar("2345 6789 0125")).toBe(false);
    expect(isValidAadhaar("134567890121")).toBe(false);
    expect(isValidGstin("27ABCPD1234E1Z5")).toBe(true);
    expect(isValidGstin("27ABCPD1234E1Z5".toLowerCase())).toBe(true);
    expect(isValidGstin("99ABCPD1234E1Z5")).toBe(false);
    expect(isValidGstin("27ABCPD1234E1Y5")).toBe(false);
    expect(isValidIfsc("HDFC0001234")).toBe(true);
    expect(isValidIfsc("HDFC1001234")).toBe(false);
  });
});

describe("redactSpreadsheet", () => {
  it("redacts the built-in sample across headers and free text", () => {
    const result = redactSpreadsheet(SAMPLE_CSV, sampleOptions());
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.stats.rows).toBe(4);
    expect(result.stats.columns).toBe(12);
    expect(result.stats.replacements).toBeGreaterThan(30);
    expect(result.headerMatches.map((match) => match.category)).toEqual(
      expect.arrayContaining([
        "name",
        "pan",
        "aadhaar",
        "gstin",
        "email",
        "phone",
        "dob",
        "address",
        "ifsc",
        "bankAccount",
      ]),
    );

    for (const secret of [
      "ABCPD1234E",
      "BCDPF5678L",
      "Ramesh Kumar",
      "ramesh.kumar@example.in",
      "98765 43210",
      "2345 6789 0124",
      "4567 8901 2341",
      "14 MG Road",
      "HDFC0001234",
      "50100234567890",
      "07CDEPG9012N1Z9",
      "4111 1111 1111 1111",
    ]) {
      expect(result.csv).not.toContain(secret);
    }

    expect(result.csv).toContain("EMP-1042");
    expect(result.csv).toContain("employee_id,full_name,pan_number");
    for (const label of [
      "[PAN]",
      "[NAME]",
      "[AADHAAR]",
      "[GSTIN]",
      "[EMAIL]",
      "[PHONE]",
      "[DOB]",
      "[ADDRESS]",
      "[IFSC]",
      "[BANK_ACCOUNT]",
      "[CARD]",
    ]) {
      expect(result.csv).toContain(label);
    }
    expect(result.findings.every((finding) => !finding.columnName.includes("ABCPD"))).toBe(true);
  });

  it("does not echo PII from header cells into findings or matched headers", () => {
    const input = "ABCPD1234E,pan_number,full_name\nid-1,BCDPF5678L,Ramesh Kumar";
    const result = redactSpreadsheet(input, sampleOptions());
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.csv.split("\n")[0]).toBe("[PAN],pan_number,full_name");
    expect(result.findings.some((finding) => finding.columnName.includes("ABCPD"))).toBe(false);
    expect(result.findings.some((finding) => finding.columnName.includes("pan_number"))).toBe(true);
    expect(JSON.stringify(result.findings)).not.toContain("ABCPD1234E");
    expect(JSON.stringify(result.headerMatches)).not.toContain("ABCPD1234E");
  });

  it("uses deterministic numbered tokens that preserve repeated identities", () => {
    const input = [
      "id,notes",
      '1,"ABCPD1234E abcpd1234e ramesh@example.in RAMESH@example.in"',
      '2,"BCDPF5678L +91 98765 43210 98765-43210"',
    ].join("\n");
    const result = redactSpreadsheet(input, sampleOptions({ style: "token" }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.csv).toContain("[PAN_1] [PAN_1] [EMAIL_1] [EMAIL_1]");
    expect(result.csv).toContain("[PAN_2] [PHONE_1] [PHONE_1]");
    expect(result.csv).not.toContain("ABCPD1234E");
    expect(result.csv).not.toContain("ramesh@example.in");
  });

  it("supports custom terms with whole-word matching and header-free input", () => {
    const input = "id,name,notes\n1,Ramesh Kumar,Ramesh and Rameshwar work here";
    const result = redactSpreadsheet(input, sampleOptions({ customTerms: ["Ramesh", "ramesh"] }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.csv).toContain("1,[NAME],[TERM] and Rameshwar work here");
    expect(result.csv).toContain("Rameshwar");

    const noHeader = redactSpreadsheet(
      "ABCPD1234E,ramesh@example.in\nBCDPF5678L",
      sampleOptions({ hasHeader: false }),
    );
    expect(noHeader.ok).toBe(true);
    if (!noHeader.ok) return;
    expect(noHeader.csv).toBe("[PAN],[EMAIL]\n[PAN]");
    expect(noHeader.warnings.some((warning) => warning.includes("Header-aware"))).toBe(true);
    expect(noHeader.headerMatches).toEqual([]);
  });

  it("reports empty input, malformed quotes, and ragged rows", () => {
    const empty = redactSpreadsheet("   \n", sampleOptions());
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.error).toContain("Paste CSV");

    const malformed = redactSpreadsheet('id,name\n1,"Unclosed name', sampleOptions());
    expect(malformed.ok).toBe(false);
    if (!malformed.ok) {
      expect(malformed.line).toBe(2);
      expect(malformed.column).toBe(3);
      expect(malformed.error).toContain("never closed");
    }

    const ragged = redactSpreadsheet(
      "id,pan_number,notes\n1,ABCPD1234E\n2,BCDPF5678L,ok,extra",
      sampleOptions(),
    );
    expect(ragged.ok).toBe(true);
    if (!ragged.ok) return;
    expect(ragged.warnings.some((warning) => warning.includes("column count"))).toBe(true);
    expect(ragged.csv).toContain("[PAN]");
  });

  it("auto-detects tab and semicolon delimiters and preserves BOM-prefixed data", () => {
    const tsv = "\uFEFFid\tpan_number\temail\n1\tABCPD1234E\tramesh@example.in";
    const result = redactSpreadsheet(tsv, sampleOptions());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.delimiter).toBe("\t");
    expect(result.csv).toBe("id\tpan_number\temail\n1\t[PAN]\t[EMAIL]");

    const semicolon = "id;phone\n1;+91 98765 43210";
    const semicolonResult = redactSpreadsheet(semicolon, sampleOptions());
    expect(semicolonResult.ok).toBe(true);
    if (semicolonResult.ok) {
      expect(semicolonResult.delimiter).toBe(";");
      expect(semicolonResult.csv).toBe("id;phone\n1;[PHONE]");
    }
  });

  it("keeps Unicode, quotes, commas, and embedded newlines intact while redacting", () => {
    const input = [
      "id,full_name,notes",
      `1,"अमित शर्मा","Call +91 98765 43210`,
      `पैन ABCPD1234E, email test@example.in"`,
      `2,"O'Brien, Sean","Line one"`,
    ].join("\n");
    const result = redactSpreadsheet(input, sampleOptions());
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.csv).toContain(`1,[NAME],"Call [PHONE]\nपैन [PAN], email [EMAIL]"`);
    expect(result.csv).toContain(`2,[NAME],Line one`);
    expect(result.csv).not.toContain("अमित शर्मा");
    expect(result.csv).not.toContain("O'Brien");
    expect(result.csv).not.toContain("ABCPD1234E");
  });

  it("redacts a large 2,000-row payload deterministically", () => {
    const lines = ["id,full_name,pan_number,email,phone"];
    for (let index = 0; index < 2_000; index += 1) {
      lines.push(
        `${index + 1},Person ${index},ABCPD${String(index).padStart(4, "0")}E,person${index}@example.in,98765${String(index).padStart(5, "0")}`,
      );
    }
    const input = lines.join("\n");
    const started = performance.now();
    const result = redactSpreadsheet(input, sampleOptions());
    const elapsed = performance.now() - started;

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.stats.rows).toBe(2_000);
    expect(result.stats.byCategory.name).toBe(2_000);
    expect(result.stats.byCategory.email).toBe(2_000);
    expect(result.stats.replacements).toBeGreaterThanOrEqual(6_000);
    expect(result.csv).not.toContain("Person 1999");
    expect(result.csv).not.toContain("person1999@example.in");
    expect(result.csv.split("\n")).toHaveLength(2_001);
    expect(elapsed).toBeLessThan(10_000);
  });

  it("rejects input above the character limit and ignores unsafe hash options", () => {
    const tooLarge = redactSpreadsheet("a".repeat(MAX_INPUT_CHARS + 1), sampleOptions());
    expect(tooLarge.ok).toBe(false);
    if (!tooLarge.ok) expect(tooLarge.error).toContain("character limit");

    const sanitized = sanitizeRedactOptions({
      delimiter: ";",
      style: "token",
      hasHeader: false,
      detectColumns: false,
      categories: { pan: false, phone: true, unknown: true },
      input: "ABCPD1234E",
      customTerms: ["Ramesh"],
    });
    expect(sanitized.delimiter).toBe(";");
    expect(sanitized.style).toBe("token");
    expect(sanitized.hasHeader).toBe(false);
    expect(sanitized.detectColumns).toBe(false);
    expect(sanitized.categories.pan).toBe(false);
    expect(sanitized.categories.phone).toBe(true);
    expect(sanitized.customTerms).toEqual([]);

    const disabled = redactSpreadsheet("pan,email\nABCPD1234E,ramesh@example.in", sanitized);
    expect(disabled.ok).toBe(true);
    if (disabled.ok) {
      expect(disabled.csv).toContain("ABCPD1234E");
      expect(disabled.csv).not.toContain("ramesh@example.in");
    }
  });
});

type ZipFile = { name: string; content: string };

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildZip(files: ZipFile[], compressed: boolean): ArrayBuffer {
  const encoder = new TextEncoder();
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const name = encoder.encode(file.name);
    const raw = encoder.encode(file.content);
    const data = compressed ? new Uint8Array(deflateRawSync(raw)) : raw;
    const method = compressed ? 8 : 0;
    const checksum = crc32(raw);

    const local = new Uint8Array(30 + name.length);
    const localView = new DataView(local.buffer);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(4, 20, true);
    localView.setUint16(8, method, true);
    localView.setUint32(14, checksum, true);
    localView.setUint32(18, data.length, true);
    localView.setUint32(22, raw.length, true);
    localView.setUint16(26, name.length, true);
    local.set(name, 30);
    locals.push(local, data);

    const central = new Uint8Array(46 + name.length);
    const centralView = new DataView(central.buffer);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(4, 20, true);
    centralView.setUint16(6, 20, true);
    centralView.setUint16(10, method, true);
    centralView.setUint32(16, checksum, true);
    centralView.setUint32(20, data.length, true);
    centralView.setUint32(24, raw.length, true);
    centralView.setUint16(28, name.length, true);
    centralView.setUint32(42, offset, true);
    central.set(name, 46);
    centrals.push(central);

    offset += local.length + data.length;
  }

  const centralSize = centrals.reduce((sum, part) => sum + part.length, 0);
  const eocd = new Uint8Array(22);
  const eocdView = new DataView(eocd.buffer);
  eocdView.setUint32(0, 0x06054b50, true);
  eocdView.setUint16(8, files.length, true);
  eocdView.setUint16(10, files.length, true);
  eocdView.setUint32(12, centralSize, true);
  eocdView.setUint32(16, offset, true);

  const output = new Uint8Array(offset + centralSize + eocd.length);
  let cursor = 0;
  for (const part of [...locals, ...centrals, eocd]) {
    output.set(part, cursor);
    cursor += part.length;
  }
  return output.buffer;
}

function buildWorkbook(): ArrayBuffer {
  return buildZip(
    [
      {
        name: "xl/workbook.xml",
        content:
          '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Beneficiaries" sheetId="1" r:id="rId1"/><sheet name="Summary" sheetId="2" r:id="rId2"/></sheets></workbook>',
      },
      {
        name: "xl/_rels/workbook.xml.rels",
        content:
          '<Relationships><Relationship Id="rId1" Type="worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="worksheet" Target="worksheets/sheet2.xml"/></Relationships>',
      },
      {
        name: "xl/sharedStrings.xml",
        content:
          "<sst><si><t>full_name</t></si><si><t>pan_number</t></si><si><t>Email</t></si><si><t>Ramesh &amp; Sons</t></si><si><t>ABCPD1234E</t></si><si><t>ramesh@example.in</t></si><si><t>dob</t></si></sst>",
      },
      {
        name: "xl/styles.xml",
        content:
          '<styleSheet><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>',
      },
      {
        name: "xl/worksheets/sheet1.xml",
        content:
          "<worksheet><sheetData>" +
          '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c><c r="D1" t="s"><v>6</v></c></row>' +
          '<row r="2"><c r="A2" t="s"><v>3</v></c><c r="B2" t="s"><v>4</v></c><c r="C2" t="s"><v>5</v></c><c r="D2" s="1"><v>25569</v></c></row>' +
          '<row r="3"><c r="A3" t="inlineStr"><is><t>Sunita Sharma</t></is></c><c r="B3" t="inlineStr"><is><t>bcdpf5678l</t></is></c><c r="C3" t="str"><v>sunita@example.in</v></c></row>' +
          "</sheetData></worksheet>",
      },
      {
        name: "xl/worksheets/sheet2.xml",
        content:
          '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>metric</t></is></c><c r="B1" t="inlineStr"><is><t>value</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>rows</t></is></c><c r="B2"><v>2</v></c></row></sheetData></worksheet>',
      },
    ],
    true,
  );
}

describe("parseXlsx", () => {
  it("reads compressed XLSX sheets, shared strings, inline strings, and dates", async () => {
    const parsed = await parseXlsx(buildWorkbook());
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.sheets.map((sheet) => sheet.name)).toEqual(["Beneficiaries", "Summary"]);
    expect(parsed.warnings.some((warning) => warning.includes("multiple sheets"))).toBe(true);
    const sheet = parsed.sheets[0];
    expect(sheet.csv).toBe(
      [
        "full_name,pan_number,Email,dob",
        "Ramesh & Sons,ABCPD1234E,ramesh@example.in,1970-01-01",
        "Sunita Sharma,bcdpf5678l,sunita@example.in",
      ].join("\n"),
    );
    expect(parsed.sheets[1].csv).toBe("metric,value\nrows,2");

    const redacted = redactSpreadsheet(sheet.csv, sampleOptions());
    expect(redacted.ok).toBe(true);
    if (!redacted.ok) return;
    expect(redacted.csv).not.toContain("Ramesh & Sons");
    expect(redacted.csv).not.toContain("ABCPD1234E");
    expect(redacted.csv).not.toContain("sunita@example.in");
    expect(redacted.csv).toContain("[NAME],[PAN],[EMAIL],[DOB]");
  });

  it("reads stored-entry XLSX files and rejects invalid bytes", async () => {
    const workbook = buildWorkbook();
    const stored = buildZip(
      [
        {
          name: "xl/workbook.xml",
          content:
            '<workbook xmlns:r="r"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/></sheets></workbook>',
        },
        {
          name: "xl/_rels/workbook.xml.rels",
          content:
            '<Relationships><Relationship Id="rId1" Target="/xl/worksheets/sheet1.xml"/></Relationships>',
        },
        {
          name: "xl/worksheets/sheet1.xml",
          content:
            '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>pan</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>ABCPD1234E</t></is></c></row></sheetData></worksheet>',
        },
      ],
      false,
    );
    const parsed = await parseXlsx(stored);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.sheets[0].csv).toBe("pan\nABCPD1234E");
    }

    const invalid = await parseXlsx(workbook.slice(0, 40));
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) expect(invalid.error).toContain("not a readable .xlsx");
  });
});
