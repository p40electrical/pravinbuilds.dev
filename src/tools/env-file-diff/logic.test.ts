import { describe, expect, it } from "vitest";
import {
  buildJsonReport,
  buildMissingTemplate,
  buildTextReport,
  DEFAULT_MAX_KEYS,
  diffEnvFiles,
  globMatch,
  parseEnvFile,
  parseIgnorePatterns,
  SAMPLE_REFERENCE,
  SAMPLE_TARGET,
} from "./logic";

describe("env-file-diff logic", () => {
  it("finds missing keys, blank values, placeholders, duplicates, and value drift in the sample", () => {
    const result = diffEnvFiles(SAMPLE_REFERENCE, SAMPLE_TARGET);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error);

    expect(result.summary).toMatchObject({
      referenceKeys: 12,
      targetKeys: 12,
      missing: 2,
      extra: 2,
      blank: 1,
      placeholder: 1,
      valueChanges: 4,
      duplicates: 1,
      ready: false,
    });
    expect(result.missing).toEqual([
      { key: "JWT_SIGNING_KEY", line: 8 },
      { key: "SENDGRID_API_KEY", line: 9 },
    ]);
    expect(result.blank).toEqual([
      { key: "REDIS_URL", referenceLine: 5, targetLine: 5, referenceEmpty: false },
    ]);
    expect(result.placeholders).toEqual([
      { key: "STRIPE_SECRET_KEY", line: 6, reason: "placeholder word" },
    ]);
    expect(result.valueChanges.map((item) => item.key)).toEqual([
      "PORT",
      "DATABASE_URL",
      "STRIPE_SECRET_KEY",
      "FEATURE_NEW_CHECKOUT",
    ]);
    expect(result.duplicates).toEqual([{ side: "target", key: "PORT", lines: [3, 14] }]);

    const text = buildTextReport(result);
    expect(text).toContain("Status: NOT READY");
    expect(text).toContain("Missing in target (2)");
    expect(text).toContain("- JWT_SIGNING_KEY  (reference line 8)");
    expect(text).toContain("! target: PORT  (lines 3, 14)");
    expect(text).toContain("Values are never printed in this report");
    // No secret values from either file may appear in any output.
    for (const secret of ["sk_live_51Nexample", "whsec_live_example", "dev-only", "postgres://"]) {
      expect(text).not.toContain(secret);
    }

    const json = JSON.parse(buildJsonReport(result));
    expect(JSON.stringify(json)).not.toContain("sk_live_51Nexample");
    expect(json.summary.missing).toBe(2);
    expect(json.duplicates).toHaveLength(1);

    const template = buildMissingTemplate(result);
    expect(template).toContain("JWT_SIGNING_KEY=\nSENDGRID_API_KEY=");
  });

  it("parses export prefixes, quotes, escapes, inline comments, BOM, and CRLF", () => {
    const parsed = parseEnvFile(
      '\uFEFF# comment\r\nexport API_KEY="line1\\nline2\\t\\"quoted\\"" # trailing\r\nSINGLE=\'keep \\n literal\'\r\nURL=https://example.com/a#frag\r\nCOMMENTED=value # inline comment\r\nEMPTY=""\r\n  SPACED = spaced value  \r\n',
      "Reference",
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) throw new Error(parsed.error);

    expect(parsed.entries.map((entry) => [entry.key, entry.value, entry.line])).toEqual([
      ["API_KEY", 'line1\nline2\t"quoted"', 2],
      ["SINGLE", "keep \\n literal", 3],
      ["URL", "https://example.com/a#frag", 4],
      ["COMMENTED", "value", 5],
      ["EMPTY", "", 6],
      ["SPACED", "spaced value", 7],
    ]);
    expect(parsed.entries[0]).toMatchObject({ wasExported: true, quote: "double" });
    expect(parsed.entries[1]).toMatchObject({ wasExported: false, quote: "single" });
    expect(parsed.entries[4].empty).toBe(true);
    expect(parsed.stats).toEqual({ assignments: 6, comments: 1, blanks: 1 });
  });

  it("reports malformed lines with deterministic line and column numbers", () => {
    const missingEquals = parseEnvFile("A=1\n\nNOT A PAIR", "Reference .env");
    expect(missingEquals).toMatchObject({
      ok: false,
      line: 3,
      column: 1,
    });
    if (!missingEquals.ok)
      expect(missingEquals.error).toContain("expected KEY=VALUE on line 3, column 1");

    const badName = parseEnvFile("A=1\n9BAD=2", "Target .env");
    expect(badName).toMatchObject({ ok: false, line: 2, column: 1 });
    if (!badName.ok) expect(badName.error).toContain("invalid variable name");

    const emptyName = parseEnvFile("=value", "Target .env");
    expect(emptyName).toMatchObject({ ok: false, line: 1, column: 1 });

    const unterminated = parseEnvFile('A="open\nB=2', "Reference .env");
    expect(unterminated).toMatchObject({ ok: false, line: 1, column: 3 });
    if (!unterminated.ok) expect(unterminated.error).toContain("unterminated double quote");

    const trailing = parseEnvFile('A="closed" extra', "Target .env");
    expect(trailing).toMatchObject({ ok: false, line: 1, column: 12 });
    if (!trailing.ok) expect(trailing.error).toContain("unexpected text after the closing quote");

    const empty = parseEnvFile("  # only a comment\n\n", "Reference .env");
    expect(empty).toMatchObject({ ok: false, line: 1, column: 1 });
    if (!empty.ok) expect(empty.error).toContain("no KEY=VALUE assignments");

    const diffWithBadTarget = diffEnvFiles("A=1", "A=1\nBROKEN", {});
    expect(diffWithBadTarget).toMatchObject({ ok: false, line: 2, column: 1 });
  });

  it("keeps the last duplicate assignment, lists every line, and flags placeholders only in the target", () => {
    const result = diffEnvFiles(
      "PORT=8080\nOPTIONAL=\nKEY=<your-key>\n",
      "PORT=3000\nPORT=8080\nOPTIONAL=\nKEY=<your-key>\n",
    );
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error);

    expect(result.duplicates).toEqual([{ side: "target", key: "PORT", lines: [1, 2] }]);
    // Target PORT resolves to 8080, which matches the reference, so it is not value drift.
    expect(result.valueChanges).toEqual([]);
    // A blank value in the target is still flagged, and the note says the reference is blank too.
    expect(result.blank).toEqual([
      { key: "OPTIONAL", referenceLine: 2, targetLine: 3, referenceEmpty: true },
    ]);
    expect(result.summary.matched).toBe(2);
    // Placeholder on the target is flagged even when the reference has the same placeholder.
    expect(result.placeholders).toEqual([
      { key: "KEY", line: 4, reason: "angle-bracket placeholder" },
    ]);
    expect(result.summary.ready).toBe(false);
  });

  it("detects placeholder patterns without regex backtracking", () => {
    const values = [
      "changeme",
      "CHANGE_ME",
      "replace-me",
      "TODO",
      "tbd",
      "fixme",
      "placeholder",
      "dummy",
      "example",
      "your-api-key",
      "token_here",
      "insert-value",
      "<secret>",
      "****",
    ];
    const body = values.map((value, index) => `KEY_${index}=${value}`).join("\n");
    const result = diffEnvFiles(body, body);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error);
    expect(result.placeholders).toHaveLength(values.length);

    const realValues = [
      "sk_live_51Nexample",
      "whsec_live_example",
      "postgres://user:pass@host/db",
      "https://app.example.com",
      "8080",
      "true",
      "0",
      "a-b-c-d-e-f",
    ];
    const okBody = realValues.map((value, index) => `REAL_${index}=${value}`).join("\n");
    const clean = diffEnvFiles(okBody, okBody);
    expect(clean.ok).toBe(true);
    if (clean.ok) expect(clean.placeholders).toEqual([]);
  });

  it("ignores keys with glob patterns on both sides, supports case folding, and leaves values out", () => {
    const reference = "API_KEY=a\nDEBUG=true\nLOCAL_ONLY=1\nOptional_Key=x\n";
    const target = "API_KEY=b\nLOCAL_FOO=2\noptional_key=y\n";

    const defaultDiff = diffEnvFiles(reference, target, { ignoreKeys: ["DEBUG", "LOCAL_*"] });
    expect(defaultDiff.ok).toBe(true);
    if (!defaultDiff.ok) throw new Error(defaultDiff.error);
    expect(defaultDiff.missing.map((item) => item.key)).toEqual(["Optional_Key"]);
    expect(defaultDiff.extra.map((item) => item.key)).toEqual(["optional_key"]);
    expect(defaultDiff.valueChanges.map((item) => item.key)).toEqual(["API_KEY"]);
    expect(defaultDiff.summary.ignoredReference).toBe(2);
    expect(defaultDiff.summary.ignoredTarget).toBe(1);

    const caseDiff = diffEnvFiles(reference, target, {
      ignoreKeys: ["debug", "local_*"],
      caseInsensitiveKeys: true,
    });
    expect(caseDiff.ok).toBe(true);
    if (!caseDiff.ok) throw new Error(caseDiff.error);
    expect(caseDiff.missing.map((item) => item.key)).toEqual(["Optional_Key"]);
    expect(caseDiff.extra.map((item) => item.key)).toEqual(["optional_key"]);
    expect(caseDiff.summary.ignoredReference).toBe(2);
    expect(caseDiff.summary.ignoredTarget).toBe(1);

    expect(parseIgnorePatterns(" DEBUG , LOCAL_* \nDEBUG, , ")).toEqual(["DEBUG", "LOCAL_*"]);
    expect(globMatch("LOCAL_FOO", "LOCAL_*")).toBe(true);
    expect(globMatch("API_KEY", "LOCAL_*")).toBe(false);
    expect(globMatch("anything", "*")).toBe(true);
  });

  it("handles Unicode values, spaces in quoted values, empty-target failures, and output formats", () => {
    const unicodeRef = 'GREETING="héllo wörld"\nJAPANESE=こんにちは\nEMOJI=🚀\n';
    const unicodeTarget = 'GREETING="héllo wörld"\nJAPANESE=さようなら\nEMOJI="🚀"\n';
    const unicode = diffEnvFiles(unicodeRef, unicodeTarget);
    expect(unicode.ok).toBe(true);
    if (!unicode.ok) throw new Error(unicode.error);
    expect(unicode.valueChanges.map((item) => item.key)).toEqual(["JAPANESE"]);
    expect(unicode.summary.ready).toBe(true);

    const readyResult = diffEnvFiles("A=1\n", "A=1\nB=2\n");
    expect(readyResult.ok).toBe(true);
    if (readyResult.ok) {
      const report = buildTextReport(readyResult);
      expect(report).toContain("Status: READY");
      expect(report).toContain("Extra in target (1)");
      expect(buildMissingTemplate(readyResult)).toContain("No missing keys");
    }

    const emptyTarget = diffEnvFiles("A=1\n", "   \n# only comments\n");
    expect(emptyTarget).toMatchObject({ ok: false, line: 1, column: 1 });
    if (!emptyTarget.ok)
      expect(emptyTarget.error).toContain("Target .env: no KEY=VALUE assignments");

    const blankBoth = diffEnvFiles("OPTIONAL=\n", "OPTIONAL=\n");
    expect(blankBoth.ok).toBe(true);
    if (blankBoth.ok) {
      expect(blankBoth.summary.ready).toBe(false);
      expect(blankBoth.blank).toEqual([
        { key: "OPTIONAL", referenceLine: 1, targetLine: 1, referenceEmpty: true },
      ]);
    }
  });

  it("caps unique keys at the configured boundary", () => {
    const lines: string[] = [];
    for (let index = 0; index < DEFAULT_MAX_KEYS + 1; index++) {
      lines.push(`KEY_${index}=1`);
    }
    const body = lines.join("\n");

    const overCap = diffEnvFiles(body, "KEY_0=1");
    expect(overCap.ok).toBe(false);
    if (!overCap.ok) expect(overCap.error).toContain(`${DEFAULT_MAX_KEYS}-key limit`);

    const smallCap = diffEnvFiles("A=1\nB=2\n", "A=1\nB=2", { maxKeys: 2 });
    expect(smallCap.ok).toBe(true);

    const exactCap = diffEnvFiles("A=1\nB=2\n", "A=1\nB=2\n", { maxKeys: 2 });
    expect(exactCap.ok).toBe(true);
    if (exactCap.ok) expect(exactCap.summary.ready).toBe(true);

    const underCap = diffEnvFiles("A=1\nB=2", "A=1\nB=2", { maxKeys: 1 });
    expect(underCap.ok).toBe(false);
  });
});
