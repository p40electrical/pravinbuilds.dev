import { describe, expect, it } from "vitest";
import {
  buildShades,
  clampChromaToSrgb,
  convertPalette,
  formatOklchCss,
  HEX_FALLBACK_SUPPORTS,
  hexToOklch,
  isInSrgbGamut,
  MAX_COLORS,
  MAX_INPUT_BYTES,
  MAX_LINE_LENGTH,
  oklchToRgb,
  parseColor,
  rgbToHex,
  rgbToOklch,
  SAMPLE_INPUT,
  SHADE_STEPS,
  sanitizeCssName,
} from "./logic";

describe("hex-to-oklch color math", () => {
  it("converts primary hex colors to reference OKLCH values", () => {
    expect(formatOklchCss(rgbToOklch({ r: 255, g: 0, b: 0 }))).toBe("oklch(62.80% 0.2577 29.23)");
    expect(formatOklchCss(rgbToOklch({ r: 255, g: 255, b: 255 }))).toBe(
      "oklch(100.00% 0.0000 0.00)",
    );
    expect(formatOklchCss(rgbToOklch({ r: 0, g: 0, b: 0 }))).toBe("oklch(0.00% 0.0000 0.00)");

    const red = hexToOklch("#ff0000");
    expect(red).not.toBeNull();
    if (red) {
      expect(red.l).toBeCloseTo(0.627955, 5);
      expect(red.c).toBeCloseTo(0.257683, 5);
      expect(red.h).toBeCloseTo(29.2339, 3);
    }
  });

  it("round-trips sRGB colors through OKLCH within one channel step", () => {
    const samples = [
      { r: 15, g: 118, b: 110 },
      { r: 20, g: 184, b: 166 },
      { r: 24, g: 24, b: 27 },
      { r: 250, g: 250, b: 250 },
      { r: 255, g: 0, b: 255 },
      { r: 0, g: 255, b: 0 },
      { r: 128, g: 128, b: 128 },
      { r: 1, g: 2, b: 3 },
    ];
    for (const sample of samples) {
      const roundTripped = oklchToRgb(rgbToOklch(sample));
      expect(Math.abs(roundTripped.r - sample.r)).toBeLessThan(0.01);
      expect(Math.abs(roundTripped.g - sample.g)).toBeLessThan(0.01);
      expect(Math.abs(roundTripped.b - sample.b)).toBeLessThan(0.01);
    }
  });

  it("reports hue 0 and near-zero chroma for neutral grays", () => {
    for (const value of ["#000000", "#808080", "#ffffff"]) {
      const oklch = hexToOklch(value);
      expect(oklch).not.toBeNull();
      if (oklch) {
        expect(oklch.h).toBe(0);
        expect(oklch.c).toBeLessThan(1e-4);
      }
    }
    const gray = parseColor("#808080");
    expect(gray.ok).toBe(true);
    if (gray.ok) {
      expect(formatOklchCss(rgbToOklch(gray.color))).toMatch(/^oklch\(5\d\.\d\d% 0\.0000 0\.00\)$/);
    }
  });

  it("keeps every sRGB input and generated shade inside the sRGB gamut", () => {
    expect(isInSrgbGamut({ l: 0.5, c: 0.3, h: 145 })).toBe(false);
    expect(clampChromaToSrgb(0.5, 0.3, 145)).toBeLessThan(0.3);
    expect(isInSrgbGamut({ l: 0.5, c: clampChromaToSrgb(0.5, 0.3, 145), h: 145 })).toBe(true);

    const shades = buildShades({ l: 0.54, c: 0.12, h: 180 });
    expect(shades).toHaveLength(SHADE_STEPS.length);
    for (const shade of shades) {
      expect(isInSrgbGamut(shade.oklch)).toBe(true);
      expect(shade.hex).toMatch(/^#[0-9a-f]{6}$/);
      expect(shade.oklch.h).toBe(180);
    }
    expect(shades[0]?.oklch.l).toBe(0.97);
    expect(shades[shades.length - 1]?.oklch.l).toBe(0.22);
  });
});

describe("hex-to-oklch color parsing", () => {
  it("parses 3, 4, 6, and 8 digit hex plus optional hash", () => {
    expect(parseColor("#f00")).toMatchObject({ ok: true });
    const short = parseColor("#f00");
    const long = parseColor("ff0000");
    expect(short.ok && long.ok).toBe(true);
    if (short.ok && long.ok) {
      expect(short.color.hex).toBe("#ff0000");
      expect(long.color.hex).toBe("#ff0000");
      expect(short.color.alpha).toBe(1);
    }

    const shortAlpha = parseColor("#f008");
    expect(shortAlpha.ok).toBe(true);
    if (shortAlpha.ok) {
      expect(shortAlpha.color.hex).toBe("#ff000088");
      expect(shortAlpha.color.alpha).toBeCloseTo(136 / 255, 5);
    }

    const longAlpha = parseColor("#0f766e80");
    expect(longAlpha.ok).toBe(true);
    if (longAlpha.ok) {
      expect(longAlpha.color.hex).toBe("#0f766e80");
      expect(formatOklchCss(rgbToOklch(longAlpha.color), longAlpha.color.alpha)).toMatch(
        /^oklch\([\d.]+% [\d.]+ [\d.]+ \/ 0\.502\)$/,
      );
    }
  });

  it("normalizes rgb()/rgba() syntax and matches the equivalent hex color", () => {
    const hex = parseColor("#0f766e");
    for (const value of [
      "rgb(15, 118, 110)",
      "rgb(15 118 110)",
      "rgba(15, 118, 110, 1)",
      "rgb(15 118 110 / 100%)",
    ]) {
      const parsed = parseColor(value);
      expect(parsed.ok, value).toBe(true);
      if (parsed.ok && hex.ok) {
        expect(parsed.color.hex).toBe(hex.color.hex);
        expect(rgbToOklch(parsed.color)).toEqual(rgbToOklch(hex.color));
      }
    }

    const percent = parseColor("rgb(100% 0% 0%)");
    expect(percent.ok).toBe(true);
    if (percent.ok) expect(percent.color.hex).toBe("#ff0000");

    const alpha = parseColor("rgb(15 118 110 / 50%)");
    expect(alpha.ok).toBe(true);
    if (alpha.ok) {
      expect(alpha.color.alpha).toBe(0.5);
      expect(alpha.color.hex).toBe("#0f766e80");
      expect(formatOklchCss(rgbToOklch(alpha.color), alpha.color.alpha)).toContain(" / 0.5)");
    }
  });

  it("parses hsl()/hsla() with angle units and matches the equivalent hex color", () => {
    const red = parseColor("hsl(0 100% 50%)");
    expect(red.ok).toBe(true);
    if (red.ok) expect(red.color.hex).toBe("#ff0000");

    for (const value of ["hsl(0deg 100% 50%)", "hsl(1turn 100% 50%)", "hsla(0, 100%, 50%, 1)"]) {
      const parsed = parseColor(value);
      expect(parsed.ok, value).toBe(true);
      if (parsed.ok) expect(parsed.color.hex).toBe("#ff0000");
    }

    const negative = parseColor("hsl(-120 100% 50%)");
    expect(negative.ok).toBe(true);
    if (negative.ok) expect(negative.color.hex).toBe("#0000ff");

    const rad = parseColor("hsl(3.14159265rad 100% 50%)");
    expect(rad.ok).toBe(true);
    if (rad.ok) expect(rad.color.hex).toBe("#00ffff");
  });

  it("rejects empty, oversized, and malformed colors with clear messages", () => {
    expect(parseColor("   ").ok).toBe(false);
    expect(parseColor("x".repeat(65)).ok).toBe(false);

    for (const value of [
      "notacolor",
      "#12",
      "#12345",
      "rgb(1 2)",
      "rgb(300 0 0)",
      "rgb(0 0 0 0 0)",
      "rgb(0 0 0 / 2)",
      "hsl(10 20% 30% 50% 60%)",
      "hsl(10 200% 30%)",
    ]) {
      const parsed = parseColor(value);
      expect(parsed.ok, value).toBe(false);
      if (!parsed.ok) expect(parsed.error.length).toBeGreaterThan(10);
    }
  });
});

describe("hex-to-oklch palette conversion and output", () => {
  it("converts the sample palette into CSS custom properties", () => {
    const result = convertPalette(SAMPLE_INPUT);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.stats.colors).toBe(6);
    expect(result.stats.issues).toBe(0);
    expect(result.output).toContain(":root {");
    expect(result.output).toContain("  --brand: oklch(");
    expect(result.output).toContain("  --legacy-teal: oklch(");
    expect(result.output).toContain("  --translucent: oklch(");
    expect(result.output).toContain(" / 0.502);");
    expect(result.items[0]?.name).toBe("brand");
    expect(result.items[0]?.hex).toBe("#0f766e");
    expect(result.items[4]?.hex).toBe("#0f766e");
  });

  it("emits @supports HEX fallbacks and shade ramps in CSS output", () => {
    const fallback = convertPalette("teal | #0f766e", { hexFallback: true });
    expect(fallback.ok).toBe(true);
    if (fallback.ok) {
      expect(fallback.output).toContain(":root {\n  --teal: #0f766e;");
      expect(fallback.output).toContain(HEX_FALLBACK_SUPPORTS);
      expect(fallback.output).toContain("  --teal: oklch(");
      expect(fallback.output.indexOf("#0f766e")).toBeLessThan(fallback.output.indexOf("@supports"));
    }

    const shaded = convertPalette("teal | #0f766e", { shades: true, hexFallback: true });
    expect(shaded.ok).toBe(true);
    if (shaded.ok) {
      for (const step of SHADE_STEPS) {
        expect(shaded.output).toContain(`--teal-${step.step}: #`);
        expect(shaded.output).toContain(`--teal-${step.step}: oklch(`);
      }
      expect(shaded.stats.shadesPerColor).toBe(11);
      expect(shaded.items[0]?.shades).toHaveLength(11);
      expect(shaded.output).not.toContain("--teal: ");
    }
  });

  it("supports OKLCH list and JSON output formats with shade data", () => {
    const list = convertPalette("brand | #0f766e\naccent | #14b8a6", { format: "oklch" });
    expect(list.ok).toBe(true);
    if (list.ok) {
      expect(list.output.split("\n")).toHaveLength(2);
      expect(list.output).toMatch(/^brand: oklch\(/);
      expect(list.output).toContain("\naccent: oklch(");
    }

    const json = convertPalette("brand | #0f766e", { format: "json", shades: true });
    expect(json.ok).toBe(true);
    if (json.ok) {
      const parsed = JSON.parse(json.output) as {
        colors: {
          name: string;
          hex: string;
          oklch: string;
          l: number;
          c: number;
          h: number;
          alpha: number;
          shades: { step: number; hex: string; oklch: string }[];
        }[];
      };
      expect(parsed.colors).toHaveLength(1);
      const color = parsed.colors[0];
      expect(color?.name).toBe("brand");
      expect(color?.hex).toBe("#0f766e");
      expect(color?.oklch).toBe(color?.oklch?.trim());
      expect(color?.l).toBeGreaterThan(0);
      expect(color?.alpha).toBe(1);
      expect(color?.shades).toHaveLength(11);
      expect(color?.shades[0]?.step).toBe(50);
      expect(color?.shades[10]?.step).toBe(950);
      expect(color?.shades[0]?.hex).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it("handles labels, comments, duplicate names, and line-numbered issues", () => {
    const input = [
      "// brand palette",
      "brand | #ff0000",
      "brand | #ffffff",
      "; another comment",
      "#0000ff",
      "bad | #12",
      "café | #00ff00",
      "hsl teal | hsl(180 100% 25%)",
    ].join("\n");
    const result = convertPalette(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.items.map((item) => item.name)).toEqual([
      "brand",
      "brand-2",
      "color-3",
      "caf",
      "hsl-teal",
    ]);
    expect(result.issues).toHaveLength(1);
    expect(result.issues[0]?.line).toBe(6);
    expect(result.issues[0]?.message).toContain("#12");
    expect(result.stats.colors).toBe(5);
    expect(result.stats.issues).toBe(1);
    expect(result.output).toContain("--brand-2: oklch(");
  });

  it("handles Unicode labels, emoji lines, and CRLF input", () => {
    const result = convertPalette("🎨 | #ff0000\r\n日付 | rgb(0 0 0)\r\n");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.items).toHaveLength(2);
      expect(result.items[0]?.name).toBe("color-1");
      expect(result.items[0]?.label).toBe("🎨");
      expect(result.items[1]?.label).toBe("日付");
      expect(result.items[1]?.name).toBe("color-2");
    }
  });

  it("rejects empty input, comment-only input, oversized input, and all-invalid input", () => {
    const empty = convertPalette("   \n");
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.error).toContain("Input is empty");

    const comments = convertPalette("// just a comment\n; another");
    expect(comments.ok).toBe(false);
    if (!comments.ok) expect(comments.error).toContain("No colors found");

    const invalid = convertPalette("bad | #12");
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) {
      expect(invalid.line).toBe(1);
      expect(invalid.error).toContain("#12");
    }

    const tooBig = convertPalette("x".repeat(MAX_INPUT_BYTES + 1));
    expect(tooBig.ok).toBe(false);
    if (!tooBig.ok) expect(tooBig.error).toContain("limit");
  });

  it("reports long lines and stops at the color cap", () => {
    const longLine = convertPalette("a".repeat(MAX_LINE_LENGTH + 1));
    expect(longLine.ok).toBe(false);
    if (!longLine.ok) expect(longLine.error).toContain(String(MAX_LINE_LENGTH));

    const lines = Array.from(
      { length: MAX_COLORS + 5 },
      (_, index) => `#${index.toString(16).padStart(6, "0")}`,
    );
    const capped = convertPalette(lines.join("\n"));
    expect(capped.ok).toBe(true);
    if (capped.ok) {
      expect(capped.items).toHaveLength(MAX_COLORS);
      expect(capped.issues.some((issue) => issue.message.includes("Stopped at"))).toBe(true);
    }
  });

  it("produces deterministic output and sanitizes CSS names", () => {
    const first = convertPalette(SAMPLE_INPUT, {
      shade: true,
      shades: true,
      format: "css",
    } as never);
    const second = convertPalette(SAMPLE_INPUT, { format: "css", shades: true });
    expect(first.ok && second.ok).toBe(true);
    if (first.ok && second.ok) expect(first.output).toBe(second.output);

    expect(sanitizeCssName("--Brand Primary!")).toBe("brand-primary");
    expect(sanitizeCssName("  CTA_Button ")).toBe("cta_button");
    expect(sanitizeCssName("🔥")).toBe("");
    expect(rgbToHex({ r: 255, g: 0, b: 0 })).toBe("#ff0000");
    expect(rgbToHex({ r: 255, g: 0, b: 0 }, 0.5)).toBe("#ff000080");
  });
});
