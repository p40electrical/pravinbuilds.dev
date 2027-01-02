import { describe, expect, it } from "vitest";
import {
  BENTO_PRESETS,
  type BentoConfig,
  generateBento,
  MAX_CARD_MIN_HEIGHT,
  MAX_CELL_TEXT_CHARS,
  MAX_CELLS,
  MAX_GAP,
  SAMPLE_BENTO_CONFIG,
} from "./logic";

function config(overrides: Partial<BentoConfig> = {}): BentoConfig {
  return { ...SAMPLE_BENTO_CONFIG, ...overrides };
}

describe("css-bento-generator logic", () => {
  it("builds a full 6x4 bento with a readable grid-template-areas map", () => {
    const result = generateBento(config());
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.stats.cellCount).toBe(6);
    expect(result.stats.coveredCells).toBe(24);
    expect(result.stats.emptyCells).toBe(0);
    expect(result.stats.fillPercent).toBe(100);
    expect(result.stats.largestCell).toBe("hero");
    expect(result.stats.largestCellArea).toBe(8);
    expect(result.areaMap[0]).toEqual(["hero", "hero", "hero", "hero", "signup", "signup"]);
    expect(result.areaMap[3]).toEqual([
      "features",
      "features",
      "integrations",
      "integrations",
      "testimonial",
      "testimonial",
    ]);

    const css = result.outputs["css-areas"];
    expect(css).toContain("grid-template-columns: repeat(6, minmax(0, 1fr));");
    expect(css).toContain("grid-template-rows: repeat(4, minmax(120px, auto));");
    expect(css).toContain('    "hero     hero     hero         hero         signup      signup"');
    expect(css).toContain("  gap: 16px;");
    expect(css).toContain(".bento-hero {\n  grid-area: hero;\n}");
    expect(css).toContain("@media (max-width: 900px)");
    expect(css).toContain("@media (max-width: 640px)");
    expect(css).toContain("    grid-column: span 3;");
    expect(css).toContain("    grid-column: 1 / -1;");
    expect(result.code).toBe(css);
    expect(result.warnings).toEqual([]);
  });

  it("emits line-placement CSS with explicit spans and responsive resets", () => {
    const result = generateBento(config({ format: "css-placement" }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const css = result.outputs["css-placement"];
    expect(result.code).toBe(css);
    expect(css).toContain(".bento-hero {\n  grid-column: 1 / span 4;\n  grid-row: 1 / span 2;\n}");
    expect(css).toContain("grid-auto-rows: minmax(120px, auto);");
    // Tablet span clamps a 4-column hero to the 3-column tablet grid.
    expect(css).toContain("  .bento-hero {\n    grid-column: span 3;\n    grid-row: auto;\n  }");
    // Signup spans 2 columns so it keeps a two-column mobile span.
    expect(css).toContain("  .bento-signup {\n    grid-column: span 2;\n    grid-row: auto;\n  }");
    expect(css).toContain("  .bento > * {\n    grid-column: 1 / -1;\n    grid-row: auto;\n  }");
  });

  it("supports two-column mobile reflow and skips responsive blocks when disabled", () => {
    const twoColumn = generateBento(
      config({ mobileReflow: "two-column", tabletColumns: 0, format: "css-areas" }),
    );
    expect(twoColumn.ok).toBe(true);
    if (!twoColumn.ok) return;
    const twoColumnCss = twoColumn.outputs["css-areas"];
    expect(twoColumnCss).toContain("  .bento-signup {\n    grid-column: span 2;\n  }");
    expect(twoColumnCss).not.toContain("@media (max-width: 900px)");

    const none = generateBento(config({ mobileReflow: "none", tabletColumns: 0 }));
    expect(none.ok).toBe(true);
    if (!none.ok) return;
    expect(none.outputs["css-areas"]).not.toContain("@media");
  });

  it("generates drop-in HTML and Tailwind output for the same grid", () => {
    const result = generateBento(config({ format: "html" }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const html = result.outputs.html;
    expect(result.code).toBe(html);
    expect(html).toContain("<style>");
    expect(html).toContain('<section class="bento" aria-label="Bento grid">');
    expect(html).toContain('<article class="bento-card bento-hero">');
    expect(html).toContain("<h2>Hero</h2>");
    expect(html).toContain(".bento-card {");

    const tailwind = result.outputs.tailwind;
    expect(tailwind).toContain(
      '<section class="grid grid-cols-6 auto-rows-[minmax(120px,auto)] gap-[16px] max-[900px]:grid-cols-3 max-[640px]:grid-cols-1 max-[640px]:auto-rows-auto">',
    );
    expect(tailwind).toContain(
      "col-start-1 col-span-4 row-start-1 row-span-2 max-[900px]:col-start-auto max-[900px]:col-span-3",
    );
    expect(tailwind).toContain("max-[640px]:col-span-1");
  });

  it("reports malformed, empty, and null input with line and column", () => {
    const empty = generateBento(config({ cells: "" }));
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.field).toBe("cells");

    const commentsOnly = generateBento(config({ cells: "# just a comment\n\n" }));
    expect(commentsOnly.ok).toBe(false);

    const nullInput = generateBento(null as never);
    expect(nullInput.ok).toBe(false);

    const missingColon = generateBento(config({ cells: "hero 1, 4, 1, 2" }));
    expect(missingColon.ok).toBe(false);
    if (!missingColon.ok) {
      expect(missingColon.line).toBe(1);
      expect(missingColon.column).toBe(1);
      expect(missingColon.error).toContain("Line 1, column 1");
    }

    const tooFewFields = generateBento(config({ cells: "hero: 1, 4, 1" }));
    expect(tooFewFields.ok).toBe(false);
    if (!tooFewFields.ok) {
      expect(tooFewFields.line).toBe(1);
      expect(tooFewFields.column).toBe(6);
    }

    const badToken = generateBento({
      ...config({ cells: "hero: 1, 4, 1, 2\nsignup: 5, two, 1, 1" }),
    });
    expect(badToken.ok).toBe(false);
    if (!badToken.ok) {
      expect(badToken.line).toBe(2);
      expect(badToken.column).toBe(12);
      expect(badToken.error).toContain('"two"');
    }
  });

  it("rejects overlap, out-of-bounds, duplicate, and reserved area names", () => {
    const overlap = generateBento({
      ...config({ cells: "hero: 1, 4, 1, 2\nsignup: 4, 2, 1, 1" }),
    });
    expect(overlap.ok).toBe(false);
    if (!overlap.ok) {
      expect(overlap.line).toBe(2);
      expect(overlap.error).toContain('cell "signup" overlaps cell "hero" at column 4, row 1');
    }

    const outsideColumns = generateBento({ ...config({ cells: "hero: 4, 4, 1, 1" }) });
    expect(outsideColumns.ok).toBe(false);
    if (!outsideColumns.ok) expect(outsideColumns.error).toContain("outside the 6-column grid");

    const outsideRows = generateBento({ ...config({ cells: "hero: 1, 2, 4, 2" }) });
    expect(outsideRows.ok).toBe(false);
    if (!outsideRows.ok) expect(outsideRows.error).toContain("outside the 4-row grid");

    const zeroSpan = generateBento({ ...config({ cells: "hero: 1, 0, 1, 1" }) });
    expect(zeroSpan.ok).toBe(false);

    const duplicate = generateBento({
      ...config({ cells: "hero: 1, 2, 1, 1\nhero: 3, 2, 1, 1" }),
    });
    expect(duplicate.ok).toBe(false);
    if (!duplicate.ok) {
      expect(duplicate.line).toBe(2);
      expect(duplicate.error).toContain("already defined on line 1");
    }

    const reserved = generateBento({ ...config({ cells: "span: 1, 2, 1, 1" }) });
    expect(reserved.ok).toBe(false);
    if (!reserved.ok) expect(reserved.error).toContain("reserved CSS keyword");

    const missingName = generateBento({ ...config({ cells: ": 1, 2, 1, 1" }) });
    expect(missingName.ok).toBe(false);
  });

  it("rejects unicode and special characters in names but accepts comments and CRLF", () => {
    const accented = generateBento({ ...config({ cells: "café: 1, 2, 1, 1" }) });
    expect(accented.ok).toBe(false);
    if (!accented.ok) {
      expect(accented.line).toBe(1);
      expect(accented.column).toBe(1);
    }

    const emoji = generateBento({ ...config({ cells: "hero: 1, 2, 1, 1\n🚀: 3, 2, 1, 1" }) });
    expect(emoji.ok).toBe(false);
    if (!emoji.ok) expect(emoji.line).toBe(2);

    const uppercase = generateBento({ ...config({ cells: "Hero: 1, 2, 1, 1" }) });
    expect(uppercase.ok).toBe(false);

    const unicodeNumber = generateBento({ ...config({ cells: "hero: 1, ٢, 1, 1" }) });
    expect(unicodeNumber.ok).toBe(false);

    const valid = generateBento({
      ...config({
        columns: 4,
        rows: 2,
        cells: "# hero row\r\nhero-2: 1, 2, 1, 2\r\n  logo-3 : 3, 2, 1, 1\r\n",
      }),
    });
    expect(valid.ok).toBe(true);
    if (!valid.ok) return;
    expect(valid.cells.map((cell) => cell.name)).toEqual(["hero-2", "logo-3"]);
    expect(valid.stats.emptyCells).toBe(2);
    expect(valid.warnings[0]).toContain("2 of 8 grid cells stay empty");
  });

  it("enforces bounds on grid size, gap, card height, breakpoints, and payload length", () => {
    expect(generateBento(config({ columns: 1 })).ok).toBe(false);
    expect(generateBento(config({ columns: 13 })).ok).toBe(false);
    expect(generateBento(config({ rows: 0 })).ok).toBe(false);
    expect(generateBento(config({ rows: 13 })).ok).toBe(false);
    expect(generateBento(config({ gap: -1 })).ok).toBe(false);
    expect(generateBento(config({ gap: MAX_GAP + 1 })).ok).toBe(false);
    expect(generateBento(config({ cardMinHeight: MAX_CARD_MIN_HEIGHT + 1 })).ok).toBe(false);
    expect(generateBento(config({ mobileBreakpoint: 200 })).ok).toBe(false);
    expect(generateBento(config({ tabletBreakpoint: 640, tabletColumns: 3 })).ok).toBe(false);
    expect(generateBento(config({ mobileReflow: "grid" as never })).ok).toBe(false);
    expect(generateBento(config({ tabletColumns: 4 as never })).ok).toBe(false);
    expect(generateBento(config({ format: "scss" as never })).ok).toBe(false);
    expect(generateBento(config({ cells: "x".repeat(MAX_CELL_TEXT_CHARS + 1) })).ok).toBe(false);

    const tooManyLines: string[] = [];
    for (let index = 0; index < MAX_CELLS + 1; index += 1) {
      tooManyLines.push(`cell-${index}: 1, 1, 1, 1`);
    }
    const tooMany = generateBento(config({ cells: tooManyLines.join("\n") }));
    expect(tooMany.ok).toBe(false);
    if (!tooMany.ok) expect(tooMany.error).toContain(String(MAX_CELLS));

    const gapZero = generateBento(config({ gap: 0 }));
    expect(gapZero.ok).toBe(true);
    if (gapZero.ok) expect(gapZero.warnings.some((w) => w.includes("Gap is 0px"))).toBe(true);

    const noMobile = generateBento(config({ mobileReflow: "none" }));
    expect(noMobile.ok).toBe(true);
    if (noMobile.ok)
      expect(noMobile.warnings.some((w) => w.includes("Mobile reflow is off"))).toBe(true);
  });

  it("keeps every shipped preset valid, non-overlapping, and completely filled", () => {
    expect(BENTO_PRESETS.length).toBeGreaterThanOrEqual(4);
    for (const preset of BENTO_PRESETS) {
      const result = generateBento(preset.config);
      expect(result.ok, preset.id).toBe(true);
      if (!result.ok) continue;
      expect(result.stats.emptyCells, preset.id).toBe(0);
      expect(result.stats.fillPercent, preset.id).toBe(100);
      expect(result.warnings, preset.id).toEqual([]);
      for (const cell of result.cells) {
        expect(Number.isInteger(cell.colStart), `${preset.id}-${cell.name}`).toBe(true);
        expect(cell.colStart + cell.colSpan - 1).toBeLessThanOrEqual(preset.config.columns);
        expect(cell.rowStart + cell.rowSpan - 1).toBeLessThanOrEqual(preset.config.rows);
      }
    }
  });
});
