import { describe, expect, it } from "vitest";
import {
  analyzePair,
  apcaContrast,
  auditBatch,
  classifyTextRole,
  MAX_BATCH_LINES,
  MAX_INPUT_BYTES,
  parseColor,
  renderCss,
  renderJson,
  renderOutput,
  renderReport,
  SAMPLE_BACKGROUND,
  SAMPLE_BATCH,
  SAMPLE_TEXT,
  wcagContrastRatio,
} from "./logic";

describe("apca-contrast-checker logic", () => {
  it("parses hex, rgb(), hsl(), and named colors into normalized hex", () => {
    expect(parseColor("#fff")).toMatchObject({ ok: true, color: { hex: "#ffffff", a: 1 } });
    expect(parseColor("#F0A")).toMatchObject({ ok: true, color: { hex: "#ff00aa", a: 1 } });
    expect(parseColor("#0f0f")).toMatchObject({ ok: true, color: { hex: "#00ff00", a: 1 } });
    expect(parseColor("#11223380")).toMatchObject({
      ok: true,
      color: { hex: "#112233", a: 128 / 255 },
    });
    expect(parseColor("rgb(250 250 250 / 50%)")).toMatchObject({
      ok: true,
      color: { hex: "#fafafa", a: 0.5 },
    });
    expect(parseColor("rgba(255, 0, 0, 0.25)")).toMatchObject({
      ok: true,
      color: { hex: "#ff0000", a: 0.25 },
    });
    expect(parseColor("rgba(100%, 0%, 0%, 50%)")).toMatchObject({
      ok: true,
      color: { hex: "#ff0000", a: 0.5 },
    });
    expect(parseColor("hsl(0 100% 50%)")).toMatchObject({ ok: true, color: { hex: "#ff0000" } });
    expect(parseColor("hsl(120deg, 100%, 25%, 0.5)")).toMatchObject({
      ok: true,
      color: { hex: "#008000", a: 0.5 },
    });
    expect(parseColor("white")).toMatchObject({ ok: true, color: { hex: "#ffffff" } });
  });

  it("rejects empty, malformed, out-of-range, and Unicode color strings", () => {
    for (const bad of [
      "",
      "   ",
      "oops",
      "#12",
      "#gggggg",
      "rgb(1, 2)",
      "rgb(300 0 0)",
      "rgba(0, 0, 0, 2)",
      "hsl(0 200% 50%)",
      "hsl(0 50% 50% / 2)",
      "🎨",
      `#${"f".repeat(80)}`,
    ]) {
      expect(parseColor(bad).ok, bad).toBe(false);
    }
  });

  it("matches APCA-W3 0.0.98G-4g anchors and polarity signs", () => {
    const black = { r: 0, g: 0, b: 0 };
    const white = { r: 255, g: 255, b: 255 };
    const darkOnLight = apcaContrast(black, white);
    const lightOnDark = apcaContrast(white, black);

    expect(darkOnLight).toEqual({ lc: 106, polarity: "dark-on-light" });
    expect(lightOnDark).toEqual({ lc: -107.9, polarity: "light-on-dark" });
    expect(apcaContrast(black, black)).toEqual({ lc: 0, polarity: "none" });
    expect(apcaContrast({ r: 1, g: 1, b: 1 }, black)).toEqual({ lc: 0, polarity: "none" });

    const grayOnWhite = apcaContrast({ r: 119, g: 119, b: 119 }, white);
    expect(grayOnWhite.lc).toBeCloseTo(71.1, 1);
    expect(grayOnWhite.polarity).toBe("dark-on-light");
  });

  it("computes the WCAG 2.1 ratio symmetrically", () => {
    const black = { r: 0, g: 0, b: 0 };
    const white = { r: 255, g: 255, b: 255 };
    expect(wcagContrastRatio(black, white)).toBe(21);
    expect(wcagContrastRatio(white, black)).toBe(21);
    expect(wcagContrastRatio(black, black)).toBe(1);
    expect(wcagContrastRatio({ r: 119, g: 119, b: 119 }, white)).toBe(4.48);
  });

  it("picks WCAG large-text and APCA targets from size and weight", () => {
    expect(classifyTextRole(16, 400)).toEqual({ role: "body", apcaMin: 75, apcaPreferred: 90 });
    expect(classifyTextRole(23, 700)).toEqual({ role: "large", apcaMin: 60, apcaPreferred: 75 });
    expect(classifyTextRole(24, 400)).toEqual({ role: "large", apcaMin: 60, apcaPreferred: 75 });
    expect(classifyTextRole(19, 700)).toEqual({ role: "large", apcaMin: 60, apcaPreferred: 75 });
    expect(classifyTextRole(18, 700)).toEqual({ role: "body", apcaMin: 75, apcaPreferred: 90 });
    expect(classifyTextRole(32, 700)).toEqual({
      role: "headline",
      apcaMin: 45,
      apcaPreferred: 60,
    });
    expect(classifyTextRole(32, 600)).toEqual({ role: "large", apcaMin: 60, apcaPreferred: 75 });
  });

  it("analyzes a dark mode pair with APCA, WCAG, and target badges", () => {
    const result = analyzePair(SAMPLE_TEXT, SAMPLE_BACKGROUND);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { analysis } = result;

    expect(analysis).toMatchObject({
      text: "#fafafa",
      background: "#09090b",
      lc: -104.5,
      lcAbs: 104.5,
      polarity: "light-on-dark",
      wcagRatio: 19.06,
      wcagAANormal: true,
      wcagAAANormal: true,
      wcagLargeText: false,
      textRole: "body",
      apcaMin: 75,
      apcaPreferred: 90,
      passesApcaMin: true,
      passesApcaPreferred: true,
      passesApcaAbsolute: true,
    });
    expect(analysis.passesApcaTiers).toEqual({
      t15: true,
      t30: true,
      t45: true,
      t60: true,
      t75: true,
      t90: true,
    });
  });

  it("flags pairs where WCAG passes but APCA fails, and the reverse", () => {
    const wcagPassesApcaFails = analyzePair("#a1a1aa", "#111113");
    expect(wcagPassesApcaFails.ok).toBe(true);
    if (wcagPassesApcaFails.ok) {
      const { analysis } = wcagPassesApcaFails;
      expect(analysis.wcagRatio).toBe(7.36);
      expect(analysis.wcagAAANormal).toBe(true);
      expect(analysis.lc).toBe(-51.2);
      expect(analysis.passesApcaMin).toBe(false);
      expect(analysis.notes.some((note) => note.includes("WCAG AA passes"))).toBe(true);
    }

    const teal = analyzePair("#14b8a6", "#09090b");
    expect(teal.ok).toBe(true);
    if (teal.ok) {
      expect(teal.analysis.wcagAAANormal).toBe(true);
      expect(teal.analysis.passesApcaMin).toBe(false);
    }
  });

  it("composites translucent text over the background and rejects translucent backgrounds", () => {
    const translucent = analyzePair("rgba(250, 250, 250, 0.5)", "#000000");
    const opaque = analyzePair("#7d7d7d", "#000000");
    expect(translucent.ok).toBe(true);
    expect(opaque.ok).toBe(true);
    if (translucent.ok && opaque.ok) {
      expect(translucent.analysis.lc).toBe(opaque.analysis.lc);
      expect(translucent.analysis.wcagRatio).toBe(opaque.analysis.wcagRatio);
      expect(translucent.analysis.notes[0]).toContain("composited over the background");
    }

    const badBackground = analyzePair("#fafafa", "rgba(9, 9, 11, 0.8)");
    expect(badBackground.ok).toBe(false);
    if (!badBackground.ok) {
      expect(badBackground.field).toBe("background");
      expect(badBackground.error).toContain("must be opaque");
    }
  });

  it("reports invalid text and background fields separately", () => {
    const badText = analyzePair("not-a-color", "#000000");
    expect(badText.ok).toBe(false);
    if (!badText.ok) {
      expect(badText.field).toBe("text");
      expect(badText.error).toContain("Text color:");
    }

    const badBackground = analyzePair("#ffffff", "");
    expect(badBackground.ok).toBe(false);
    if (!badBackground.ok) {
      expect(badBackground.field).toBe("background");
      expect(badBackground.error).toContain("Background color:");
    }
  });

  it("audits a palette batch, skips comments, and keeps line numbers", () => {
    const result = auditBatch(SAMPLE_BATCH);
    expect(result.ok).toBe(true);
    expect(result.issues).toEqual([]);
    expect(result.rows).toHaveLength(5);
    expect(result.rows[0]).toMatchObject({
      line: 2,
      label: "Body text",
      text: "#fafafa",
      background: "#09090b",
      lc: -104.5,
      wcagRatio: 19.06,
      passesAA: true,
      passesAAA: true,
      passesLc75: true,
    });
    expect(result.rows[1]).toMatchObject({
      label: "Muted text",
      lc: -51.2,
      passesAA: true,
      passesAAA: true,
      passesLc75: false,
      passesLc60: false,
      passesLc45: true,
    });
    expect(result.rows[4]).toMatchObject({
      label: "Border icon",
      passesAA: false,
      passesLc45: false,
    });
  });

  it("supports on, pipe, and whitespace batch syntax plus Unicode labels", () => {
    const result = auditBatch(
      [
        "Dark | #fafafa on #09090b",
        "#fafafa on #09090b",
        "#fafafa #09090b",
        "Étiquette 标签 | #fff | #000",
      ].join("\n"),
    );
    expect(result.ok).toBe(true);
    expect(result.rows).toHaveLength(4);
    expect(result.rows[0]).toMatchObject({ label: "Dark", lc: -104.5 });
    expect(result.rows[3]).toMatchObject({ label: "Étiquette 标签", lc: -107.9 });
  });

  it("reports malformed batch lines and invalid colors with line numbers", () => {
    const result = auditBatch(
      [
        "#fafafa on #09090b",
        "onlyone",
        "Bad | nope | #000000",
        "Alpha | #fff | rgba(0,0,0,0.5)",
      ].join("\n"),
    );
    expect(result.ok).toBe(false);
    expect(result.rows).toHaveLength(1);
    expect(result.issues.map((issue) => issue.line)).toEqual([2, 3, 4]);
    expect(result.issues[0]?.message).toContain("Could not read this line");
    expect(result.issues[1]?.message).toContain("Text color");
    expect(result.issues[2]?.message).toContain("must be opaque");
  });

  it("bounds empty, oversized, and over-200-line batch input", () => {
    expect(auditBatch("   \n\t")).toEqual({ ok: true, rows: [], issues: [] });

    const tooMany = Array.from({ length: MAX_BATCH_LINES + 5 }, () => "#fff on #000").join("\n");
    const limited = auditBatch(tooMany);
    expect(limited.rows).toHaveLength(MAX_BATCH_LINES);
    expect(limited.ok).toBe(false);
    expect(limited.issues.at(-1)?.message).toContain(`stopped at ${MAX_BATCH_LINES} lines`);

    const oversized = auditBatch("#fff on #000\n".repeat(MAX_INPUT_BYTES));
    expect(oversized.ok).toBe(false);
    expect(oversized.issues[0]?.message).toContain("over the");
  });

  it("renders deterministic report, JSON, and CSS outputs", () => {
    const pair = analyzePair(SAMPLE_TEXT, SAMPLE_BACKGROUND, { fontSizePx: 32, fontWeight: 700 });
    expect(pair.ok).toBe(true);
    if (!pair.ok) return;
    const { analysis } = pair;
    const batch = auditBatch(SAMPLE_BATCH);

    const report = renderReport(analysis, batch);
    expect(report).toContain("APCA Lc:     -104.5");
    expect(report).toContain("WCAG ratio:  19.06:1");
    expect(report).toContain("Font:        32px / weight 700 (headline)");
    expect(report).toContain("Body text\t#fafafa\t#09090b\t-104.5\t19.06:1");
    expect(renderOutput(analysis, batch, "report")).toBe(report);

    const json = JSON.parse(renderJson(analysis, batch)) as {
      analysis: { lc: number; apca: { min: number } };
      batch: { rows: unknown[] };
    };
    expect(json.analysis.lc).toBe(-104.5);
    expect(json.analysis.apca.min).toBe(45);
    expect(json.batch.rows).toHaveLength(5);
    expect(renderJson(analysis, batch)).toBe(renderJson(analysis, batch));

    const css = renderCss(analysis);
    expect(css).toContain("--contrast-text: #fafafa;");
    expect(css).toContain("--contrast-background: #09090b;");
    expect(css).toContain("--contrast-font-size: 32px;");
    expect(renderOutput(analysis, batch, "css")).toBe(css);
  });
});
