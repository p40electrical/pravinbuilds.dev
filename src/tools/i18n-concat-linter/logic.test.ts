// biome-ignore-all lint/suspicious/noTemplateCurlyInString: fixtures intentionally contain template literal source code
import { describe, expect, it } from "vitest";
import { ESLINT_CONFIG_TEXT, lintI18nSource, MAX_SOURCE_CHARS, SAMPLE_SOURCE } from "./logic";

describe("i18n-concat-linter logic", () => {
  it("flags the sample component and leaves safe placeholder usage alone", () => {
    const result = lintI18nSource(SAMPLE_SOURCE);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const rules = result.findings.map((finding) => finding.rule);
    expect(rules).toContain("concat-plus");
    expect(rules).toContain("template-literal-concat");
    expect(rules).toContain("dynamic-key-concat");
    expect(rules).toContain("jsx-fragment-siblings");
    expect(result.stats.byRule["concat-plus"]).toBe(1);
    expect(result.stats.byRule["dynamic-key-concat"]).toBe(1);
    expect(result.stats.byRule["template-literal-concat"]).toBe(1);
    expect(result.stats.translationCalls).toBeGreaterThanOrEqual(5);
    expect(result.stats.transComponents).toBeGreaterThanOrEqual(3);

    // The safe t("cart.items_count", { count }) and single-sentence <Trans> lines are not flagged.
    const flaggedLines = result.findings.map((finding) => finding.line);
    const sampleLines = SAMPLE_SOURCE.split("\n");
    const safeKeyLine = sampleLines.findIndex((line) => line.includes("cart.items_count")) + 1;
    expect(flaggedLines).not.toContain(safeKeyLine);

    expect(result.reportText).toContain("i18n concatenation report");
    expect(result.reportText).toContain("Fix: ");
    const parsed = JSON.parse(result.jsonText) as {
      summary: { findings: number };
      diagnostics: { rule: string; line: number; column: number; snippet: string }[];
    };
    expect(parsed.summary.findings).toBe(result.findings.length);
    expect(parsed.diagnostics[0]).toHaveProperty("hint");
  });

  it("flags + concatenation on both sides and across i18n call styles", () => {
    const source = [
      'const a = t("greeting") + ", " + name;',
      'const b = prefix + i18n.t("suffix");',
      'const c = translate("items") + "!";',
      'const d = $t("price") + total;',
      "const ok = t('greeting', { name });",
      "const notTranslation = obj.t('x') + y;",
      'import { t } from "i18next";',
    ].join("\n");
    const result = lintI18nSource(source);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const plus = result.findings.filter((finding) => finding.rule === "concat-plus");
    expect(plus.map((finding) => finding.line)).toEqual([1, 2, 3, 4]);
    expect(result.findings.some((finding) => finding.rule === "dynamic-key-concat")).toBe(false);
  });

  it("distinguishes mixed template literals from static and collection-only templates", () => {
    const source = [
      'const a = `${t("items")}: ${count}`;',
      'const b = `${t("first")} ${t("last")}`;',
      'const c = `${t("only")}`;',
      'const d = `prefix ${t("suffix")}`;',
      "const e = `plain ${count} items`;",
      'const f = t("static.template");',
    ].join("\n");
    const result = lintI18nSource(source);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const template = result.findings.filter(
      (finding) => finding.rule === "template-literal-concat",
    );
    expect(template.map((finding) => finding.line)).toEqual([1, 2, 4]);
  });

  it("flags split JSX siblings but allows attributes and single <Trans> sentences", () => {
    const source = [
      "const a = <p><Trans>Hello</Trans> and <Trans>World</Trans></p>;",
      'const b = <p>{t("hello")} {name}</p>;',
      'const c = <p>Hello {t("name")}</p>;',
      'const d = <p>{t("first")}{t("second")}</p>;',
      'const okAttr = <button aria-label={t("save")} />;',
      "const okTrans = <Trans>Hello {{ name }}, you have {{ count }} items</Trans>;",
      "const okWrapped = <p><Trans>Click <strong>here</strong> to continue</Trans></p>;",
      'const okSingle = <p>{t("title")}</p>;',
    ].join("\n");
    const result = lintI18nSource(source);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const jsx = result.findings.filter((finding) => finding.rule === "jsx-fragment-siblings");
    expect(jsx.map((finding) => finding.line)).toEqual([1, 2, 3, 4]);
    expect(result.stats.byRule["trans-concat"]).toBe(0);
  });

  it("flags <Trans> children that nest t() or concatenate with +", () => {
    const source = [
      'const a = <Trans>{t("nested")}</Trans>;',
      'const b = <Trans>Hello {first + " " + last}</Trans>;',
      "const c = <Trans>Hello {{ name }}</Trans>;",
    ].join("\n");
    const result = lintI18nSource(source);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const transConcat = result.findings.filter((finding) => finding.rule === "trans-concat");
    expect(transConcat.map((finding) => finding.line)).toEqual([1, 2]);
  });

  it("flags dynamic translation keys built with + or template literals", () => {
    const source = [
      'const a = t("status." + status);',
      "const b = t(`errors.${code}`);",
      "const c = t(`static.key`);",
      'const d = i18n.t("prefix." + suffix);',
    ].join("\n");
    const result = lintI18nSource(source);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const dynamic = result.findings.filter((finding) => finding.rule === "dynamic-key-concat");
    expect(dynamic.map((finding) => finding.line)).toEqual([1, 2, 4]);
    expect(dynamic[0].message).toContain("+ concatenation");
    expect(dynamic[1].message).toContain("template literal");
  });

  it("masks comments and strings and skips disabled lines", () => {
    const source = [
      '// t("comment") + "x"',
      '/* const broken = t("block") + name; */',
      'const text = "t(\\"inside\\") + name";',
      'const a = t("flag") + name; // i18n-concat-ignore',
      'const b = t("flag2") + name; // eslint-disable-line',
      'const c = t("real") + name;',
    ].join("\n");
    const result = lintI18nSource(source);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.findings.map((finding) => finding.rule)).toEqual(["concat-plus"]);
    expect(result.findings[0].line).toBe(6);
  });

  it("handles empty, malformed, boundary, Unicode, and oversized inputs", () => {
    const empty = lintI18nSource("   \n\t ");
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.error).toContain("Paste a React");

    const malformed = lintI18nSource(
      'const a = t("unterminated\nconst b = `open template ${t("x") + y',
    );
    expect(malformed.ok).toBe(true);

    const unicode = 'const msg = t("こんにちは") + " — " + name;\nconst ok = t("済み");';
    const unicodeResult = lintI18nSource(unicode);
    expect(unicodeResult.ok).toBe(true);
    if (unicodeResult.ok) {
      expect(unicodeResult.findings).toHaveLength(1);
      expect(unicodeResult.findings[0]).toMatchObject({ rule: "concat-plus", line: 1 });
      expect(unicodeResult.findings[0].column).toBeGreaterThan(1);
    }

    const repeated = Array.from({ length: 500 }, () => 'const x = t("k") + value;').join("\n");
    const large = lintI18nSource(repeated);
    expect(large.ok).toBe(true);
    if (large.ok) {
      expect(large.stats.lines).toBe(500);
      expect(large.stats.findings).toBe(500);
    }

    const oversized = lintI18nSource("a".repeat(MAX_SOURCE_CHARS + 1));
    expect(oversized.ok).toBe(false);
    if (!oversized.ok) expect(oversized.error).toContain("characters; keep it under");
  });

  it("produces a deterministic ESLint config and clean reports for zero findings", () => {
    const clean = lintI18nSource('const msg = t("hello", { name });\n');
    expect(clean.ok).toBe(true);
    if (clean.ok) {
      expect(clean.findings).toEqual([]);
      expect(clean.reportText).toContain("No concatenated translation strings found.");
      expect(clean.eslintConfigText).toContain("no-restricted-syntax");
      expect(clean.eslintConfigText).toContain("BinaryExpression[operator='+']");
      expect(clean.eslintConfigText).toBe(ESLINT_CONFIG_TEXT);
    }

    const first = lintI18nSource(SAMPLE_SOURCE);
    const second = lintI18nSource(SAMPLE_SOURCE);
    expect(first.ok && second.ok).toBe(true);
    if (first.ok && second.ok) {
      expect(first.reportText).toBe(second.reportText);
      expect(first.jsonText).toBe(second.jsonText);
    }
  });
});
