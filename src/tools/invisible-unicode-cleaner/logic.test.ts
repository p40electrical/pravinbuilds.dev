import { describe, expect, it } from "vitest";
import {
  cleanInvisibleText,
  DEFAULT_OPTIONS,
  MAX_INPUT_BYTES,
  SAMPLE_OPTIONS,
  SAMPLE_TEXT,
} from "./logic";

describe("invisible-unicode-cleaner logic", () => {
  it("removes hidden characters from the sample and reports every code point", () => {
    const result = cleanInvisibleText(SAMPLE_TEXT, SAMPLE_OPTIONS);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.cleaned).toBe(
      [
        "Here is a polished paragraph from the model.",
        'It uses non-breaking spaces, "smart quotes," and an em-dash plus an ellipsis...',
        "A zerowidth space is hiding inside this word.",
        "Softhyphen and a wordjoiner are also present.",
        "A watermark payload can hide in variation selectors: AB",
        "A tag character can smuggle invisible text: A",
        'The loader failed: "Unexpected token" in JSON.',
        "invoicetxt.exe",
      ].join("\n"),
    );
    expect(result.detected.length).toBeGreaterThan(10);
    expect(result.stats.keptCount).toBe(0);

    const feff = result.detected.find((item) => item.codePoint === 0xfeff);
    expect(feff).toMatchObject({
      code: "U+FEFF",
      category: "zero-width",
      count: 1,
      firstLine: 1,
      firstColumn: 1,
      action: "removed",
    });

    const zwsp = result.detected.find((item) => item.codePoint === 0x200b);
    expect(zwsp).toMatchObject({ firstLine: 3, firstColumn: 7, action: "removed" });

    const nbsp = result.detected.find((item) => item.codePoint === 0x00a0);
    expect(nbsp).toMatchObject({ category: "space", action: "replaced", replacement: " " });

    const emDash = result.detected.find((item) => item.codePoint === 0x2014);
    expect(emDash).toMatchObject({ category: "typography", replacement: "-" });

    const rlo = result.detected.find((item) => item.codePoint === 0x202e);
    expect(rlo).toMatchObject({ category: "bidi-control", firstLine: 8, action: "removed" });

    const tag = result.detected.find((item) => item.code === "U+E0041");
    expect(tag).toMatchObject({
      name: "TAG CHARACTER (A)",
      category: "watermark",
      action: "removed",
    });

    expect(result.report).toContain("Invisible Unicode Cleaner report");
    expect(result.report).toContain("Result:  clean - no flagged characters remain.");
    expect(result.report).toContain("U+200B ZERO WIDTH SPACE [zero-width] x1 at line 3, col 7");
    expect(result.report).toContain("U+202E RIGHT-TO-LEFT OVERRIDE [bidi-control]");
    expect(result.cleaned).not.toContain("\u200b");
    expect(result.cleaned).not.toContain("\ufeff");
    expect(result.stats.flaggedCount).toBe(
      result.detected.reduce((sum, item) => sum + item.count, 0),
    );
    expect(result.stats.changeCount).toBe(result.stats.removedCount + result.stats.replacedCount);
  });

  it("reports empty input and leaves plain ASCII clean and unchanged", () => {
    const empty = cleanInvisibleText("");
    expect(empty.ok).toBe(false);
    if (!empty.ok) {
      expect(empty.code).toBe("empty_input");
      expect(empty.error).toContain("Paste or type text");
    }

    const plain = cleanInvisibleText("Plain ASCII line 1\nLine 2 with tab\tand 100% symbols.");
    expect(plain.ok).toBe(true);
    if (!plain.ok) return;
    expect(plain.cleaned).toBe("Plain ASCII line 1\nLine 2 with tab\tand 100% symbols.");
    expect(plain.detected).toEqual([]);
    expect(plain.stats.changeCount).toBe(0);
    expect(plain.stats.lineCount).toBe(2);
    expect(plain.report).toContain("Result:  clean - no flagged characters found.");
    expect(plain.report).toContain("(none)");
  });

  it("keeps characters when their option is off and reports action kept", () => {
    const text = "smart \u201Cquotes\u201D\u00A0here\u200B";
    const result = cleanInvisibleText(text, {
      removeZeroWidth: false,
      removeWatermarks: false,
      removeBidiControls: false,
      normalizeSpaces: false,
      normalizeTypography: false,
      normalizeLineEndings: false,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.cleaned).toBe(text);
    expect(result.stats.keptCount).toBe(4);
    expect(result.stats.removedCount).toBe(0);
    expect(result.stats.changeCount).toBe(0);
    expect(result.detected.every((item) => item.action === "kept")).toBe(true);
    expect(result.report).toContain("kept because the matching option is off");
    expect(result.report).toContain("kept (option off)");
  });

  it("defaults keep smart typography while normalizing hidden characters and spaces", () => {
    const text = "Hello\u200B \u201Cworld\u201D\u00A0\u2014\u2026";
    const result = cleanInvisibleText(text);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.cleaned).toBe("Hello \u201Cworld\u201D \u2014\u2026");
    expect(DEFAULT_OPTIONS.normalizeTypography).toBe(false);
    const typography = result.detected.find((item) => item.codePoint === 0x201c);
    expect(typography?.action).toBe("kept");
  });

  it("normalizes CRLF pairs once and reports line and column positions", () => {
    const text = "first line\r\nsecond\u200Bline\rthird\u2028fourth";
    const result = cleanInvisibleText(text, {
      ...DEFAULT_OPTIONS,
      normalizeLineEndings: true,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.cleaned).toBe("first line\nsecondline\nthird\nfourth");
    expect(result.stats.lineCount).toBe(4);

    const cr = result.detected.find((item) => item.codePoint === 0x0d);
    expect(cr).toMatchObject({
      category: "line-ending",
      count: 2,
      firstLine: 1,
      firstColumn: 11,
      action: "replaced",
      replacement: "\n",
    });

    const zwsp = result.detected.find((item) => item.codePoint === 0x200b);
    expect(zwsp).toMatchObject({ firstLine: 2, firstColumn: 7 });

    const lineSeparator = result.detected.find((item) => item.codePoint === 0x2028);
    expect(lineSeparator).toMatchObject({ firstLine: 3, firstColumn: 6, replacement: "\n" });
  });

  it("handles emoji joiners, astral variation selectors, and tag characters", () => {
    const family = "\u{1F468}\u200D\u{1F469}\u200D\u{1F467}";
    const keepJoiners = cleanInvisibleText(family, { ...DEFAULT_OPTIONS, removeZeroWidth: false });
    expect(keepJoiners.ok).toBe(true);
    if (keepJoiners.ok) {
      expect(keepJoiners.cleaned).toBe(family);
      expect(keepJoiners.detected.find((item) => item.codePoint === 0x200d)?.count).toBe(2);
    }

    const removedJoiners = cleanInvisibleText(family);
    expect(removedJoiners.ok).toBe(true);
    if (removedJoiners.ok) {
      expect(removedJoiners.cleaned).toBe("\u{1F468}\u{1F469}\u{1F467}");
      expect(removedJoiners.stats.removedCount).toBe(2);
    }

    const astral = cleanInvisibleText("A\u{E0100}\u{E01EF}\u{FE0F}\u{E007F}");
    expect(astral.ok).toBe(true);
    if (!astral.ok) return;
    expect(astral.cleaned).toBe("A");
    expect(astral.stats.removedCount).toBe(4);
    expect(astral.detected.find((item) => item.codePoint === 0xe0100)?.name).toBe(
      "VARIATION SELECTOR-17",
    );
    expect(astral.detected.find((item) => item.codePoint === 0xe01ef)?.name).toBe(
      "VARIATION SELECTOR-256",
    );
    expect(astral.detected.find((item) => item.codePoint === 0xe007f)?.name).toBe("CANCEL TAG");
    expect(astral.detected.find((item) => item.codePoint === 0xfe0f)?.name).toBe(
      "VARIATION SELECTOR-16",
    );
  });

  it("counts code points rather than UTF-16 units and is idempotent", () => {
    const emojiText = "\u{1F680} launch\u200B\u{1F680}";
    const result = cleanInvisibleText(emojiText);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.stats.inputChars).toBe(10);
    expect(result.stats.outputChars).toBe(9);
    expect(result.detected.find((item) => item.codePoint === 0x200b)).toMatchObject({
      firstLine: 1,
      firstColumn: 9,
    });

    const again = cleanInvisibleText(result.cleaned);
    expect(again.ok).toBe(true);
    if (!again.ok) return;
    expect(again.cleaned).toBe(result.cleaned);
    expect(again.detected).toEqual([]);
    expect(again.stats.changeCount).toBe(0);
  });

  it("caps oversized payloads at the remote limit", () => {
    const oversized = cleanInvisibleText("a".repeat(MAX_INPUT_BYTES + 1));
    expect(oversized.ok).toBe(false);
    if (!oversized.ok) {
      expect(oversized.code).toBe("input_too_large");
      expect(oversized.error).toContain("limit is 256 KB");
    }

    const large = `${"word\u200B ".repeat(20_000)}end`;
    const result = cleanInvisibleText(large);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.stats.removedCount).toBe(20_000);
    expect(result.cleaned).toBe(`${"word ".repeat(20_000)}end`);
  });
});
