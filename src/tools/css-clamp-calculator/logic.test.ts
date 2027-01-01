import { describe, expect, it } from "vitest";
import {
  buildClampCss,
  buildScale,
  buildScaleCss,
  calculateClamp,
  evaluateClamp,
  SAMPLE_CLAMP_INPUT,
  SAMPLE_SCALE_INPUT,
  SCALE_PRESETS,
  SINGLE_PRESETS,
} from "./logic";

describe("css-clamp-calculator logic", () => {
  it("computes the linear interpolation for 16px to 24px across 375px to 1440px", () => {
    const result = calculateClamp(SAMPLE_CLAMP_INPUT);

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.slopeVw).toBeCloseTo(0.7511737, 5);
    expect(result.interceptRem).toBeCloseTo(0.8239437, 5);
    expect(result.clamp).toBe("clamp(1rem, calc(0.8239rem + 0.7512vw), 1.5rem)");
    expect(result.zoomSafe).toBe(true);
    expect(result.warnings).toEqual([]);
    expect(evaluateClamp(result, 375)).toBeCloseTo(16, 5);
    expect(evaluateClamp(result, 1440)).toBeCloseTo(24, 5);
    expect(evaluateClamp(result, 768)).toBeCloseTo(18.952, 2);
    expect(evaluateClamp(result, 320)).toBeCloseTo(16, 5);
    expect(evaluateClamp(result, 1920)).toBeCloseTo(24, 5);
    expect(result.ramp.length).toBeGreaterThan(4);
    expect(buildClampCss(result)).toContain("font-size: clamp(");
    expect(buildClampCss(result)).toContain("768px = 18.95px");
  });

  it("supports px-vw mode and a non-16px root font size", () => {
    const result = calculateClamp({
      minViewport: 375,
      maxViewport: 1440,
      minSize: 16,
      maxSize: 24,
      rootFontSize: 10,
      unitMode: "px-vw",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.clamp).toBe("clamp(16px, calc(13.1831px + 0.7512vw), 24px)");

    const rem = calculateClamp({
      minViewport: 375,
      maxViewport: 1440,
      minSize: 16,
      maxSize: 24,
      rootFontSize: 10,
    });
    expect(rem.ok).toBe(true);
    if (!rem.ok) return;
    expect(rem.clamp).toBe("clamp(1.6rem, calc(1.3183rem + 0.7512vw), 2.4rem)");
  });

  it("rejects malformed and empty input without throwing", () => {
    const empty = calculateClamp({} as never);
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.field).toBe("minViewport");

    const nullInput = calculateClamp(null as never);
    expect(nullInput.ok).toBe(false);

    const invertedViewport = calculateClamp({
      ...SAMPLE_CLAMP_INPUT,
      minViewport: 1440,
      maxViewport: 375,
    });
    expect(invertedViewport.ok).toBe(false);
    if (!invertedViewport.ok) expect(invertedViewport.field).toBe("maxViewport");

    const invertedSize = calculateClamp({ ...SAMPLE_CLAMP_INPUT, minSize: 24, maxSize: 16 });
    expect(invertedSize.ok).toBe(false);
    if (!invertedSize.ok) expect(invertedSize.field).toBe("maxSize");

    const nan = calculateClamp({ ...SAMPLE_CLAMP_INPUT, maxSize: Number.NaN });
    expect(nan.ok).toBe(false);

    const unicode = calculateClamp({ ...SAMPLE_CLAMP_INPUT, minSize: "16px" as never });
    expect(unicode.ok).toBe(false);
    if (!unicode.ok) expect(unicode.error).toContain("number");
  });

  it("flags equal sizes as static and a 0rem intercept as a zoom risk", () => {
    const fixed = calculateClamp({ ...SAMPLE_CLAMP_INPUT, minSize: 18, maxSize: 18 });
    expect(fixed.ok).toBe(true);
    if (!fixed.ok) return;
    expect(fixed.slopeVw).toBe(0);
    expect(fixed.clamp).toBe("clamp(1.125rem, 1.125rem, 1.125rem)");
    expect(fixed.warnings.some((warning) => warning.includes("never scales"))).toBe(true);

    // 15px at 375px and 45px at 1125px gives a slope of 0.04 => 4vw and an intercept of 0px.
    const zoomRisk = calculateClamp({
      minViewport: 375,
      maxViewport: 1125,
      minSize: 15,
      maxSize: 45,
    });
    expect(zoomRisk.ok).toBe(true);
    if (!zoomRisk.ok) return;
    expect(zoomRisk.interceptRem).toBeCloseTo(0, 9);
    expect(zoomRisk.zoomSafe).toBe(false);
    expect(zoomRisk.clamp).toBe("clamp(0.9375rem, 4vw, 2.8125rem)");
    expect(zoomRisk.warnings.some((warning) => warning.includes("WCAG 1.4.4"))).toBe(true);
  });

  it("enforces bounds on viewport, size, and root font size", () => {
    const tinyViewport = calculateClamp({ ...SAMPLE_CLAMP_INPUT, minViewport: 100 });
    expect(tinyViewport.ok).toBe(false);

    const hugeViewport = calculateClamp({ ...SAMPLE_CLAMP_INPUT, maxViewport: 20_000 });
    expect(hugeViewport.ok).toBe(false);

    const hugeSize = calculateClamp({ ...SAMPLE_CLAMP_INPUT, maxSize: 5_000 });
    expect(hugeSize.ok).toBe(false);

    const tinyRoot = calculateClamp({ ...SAMPLE_CLAMP_INPUT, rootFontSize: 4 });
    expect(tinyRoot.ok).toBe(false);
    if (!tinyRoot.ok) expect(tinyRoot.field).toBe("rootFontSize");

    const zeroSize = calculateClamp({ ...SAMPLE_CLAMP_INPUT, minSize: 0 });
    expect(zeroSize.ok).toBe(false);
    expect(zeroSize.ok === false ? zeroSize.field : null).toBe("minSize");

    const sameViewport = calculateClamp({
      ...SAMPLE_CLAMP_INPUT,
      minViewport: 768,
      maxViewport: 768,
    });
    expect(sameViewport.ok).toBe(false);
  });

  it("builds a fluid type scale with custom properties for every step", () => {
    const scale = buildScale(SAMPLE_SCALE_INPUT);
    expect(scale.ok).toBe(true);
    if (!scale.ok) return;

    expect(scale.steps.map((step) => step.name)).toEqual([
      "xs",
      "sm",
      "base",
      "lg",
      "xl",
      "2xl",
      "3xl",
    ]);
    const base = scale.steps.find((step) => step.name === "base");
    expect(base?.clamp).toBe("clamp(1rem, calc(0.956rem + 0.1878vw), 1.125rem)");
    const xl = scale.steps.find((step) => step.name === "xl");
    expect(xl?.minSize).toBeGreaterThan(base?.minSize ?? 0);
    expect(xl?.maxSize).toBeGreaterThan(base?.maxSize ?? 0);
    expect(scale.warnings).toEqual([]);

    const css = buildScaleCss(scale);
    expect(css).toContain("--text-base: clamp(");
    expect(css).toContain("--text-3xl: clamp(");

    const malformed = buildScale({ ...SAMPLE_SCALE_INPUT, ratioMin: 0.5, ratioMax: 1.2 });
    expect(malformed.ok).toBe(false);
    if (!malformed.ok) expect(malformed.field).toBe("ratioMin");

    const inverted = buildScale({ ...SAMPLE_SCALE_INPUT, ratioMin: 1.4, ratioMax: 1.2 });
    expect(inverted.ok).toBe(false);
    if (!inverted.ok) expect(inverted.field).toBe("ratioMax");
  });

  it("holds an inverting step flat instead of emitting an invalid clamp with min above max", () => {
    const scale = buildScale({
      minViewport: 375,
      maxViewport: 1440,
      baseMin: 16,
      baseMax: 17,
      ratioMin: 1.2,
      ratioMax: 1.4,
    });
    expect(scale.ok).toBe(true);
    if (!scale.ok) return;

    const xs = scale.steps.find((step) => step.name === "xs");
    expect(xs?.minSize).toBeCloseTo(11.11, 2);
    expect(xs?.maxSize).toBeCloseTo(11.11, 2);
    expect(xs?.slopeVw).toBe(0);
    expect(xs?.clamp).toBe("clamp(0.6944rem, 0.6944rem, 0.6944rem)");
    expect(scale.warnings.some((warning) => warning.includes("Step xs"))).toBe(true);
  });

  it("keeps every shipped preset valid and deterministic", () => {
    for (const preset of SINGLE_PRESETS) {
      const result = calculateClamp({
        ...SAMPLE_CLAMP_INPUT,
        minSize: preset.minSize,
        maxSize: preset.maxSize,
      });
      expect(result.ok, preset.id).toBe(true);
    }

    for (const preset of SCALE_PRESETS) {
      const scale = buildScale({
        ...SAMPLE_SCALE_INPUT,
        baseMin: preset.baseMin,
        baseMax: preset.baseMax,
        ratioMin: preset.ratioMin,
        ratioMax: preset.ratioMax,
      });
      expect(scale.ok, preset.id).toBe(true);
      if (scale.ok) {
        expect(scale.warnings, preset.id).toEqual([]);
        for (const step of scale.steps) {
          expect(step.zoomSafe, `${preset.id}-${step.name}`).toBe(true);
          expect(step.slopeVw, `${preset.id}-${step.name}`).toBeGreaterThanOrEqual(0);
        }
      }
    }
  });
});
