import { describe, expect, it } from "vitest";
import {
  convertTailwindToCss,
  DEFAULT_OPTIONS,
  MAX_INPUT_BYTES,
  SAMPLE_CLASS_LIST,
  SAMPLE_HTML,
} from "./logic";

describe("tailwind-to-css logic", () => {
  it("converts a class list into base, hover, and responsive rules", () => {
    const res = convertTailwindToCss(
      "flex items-center gap-4 rounded-lg bg-slate-900 px-6 py-4 text-white hover:bg-slate-800 md:grid md:grid-cols-2",
      { ...DEFAULT_OPTIONS, selector: "card" },
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data).toContain(".card {");
    expect(res.data).toContain("display: flex;");
    expect(res.data).toContain("align-items: center;");
    expect(res.data).toContain("gap: 1rem;");
    expect(res.data).toContain("border-radius: 0.5rem;");
    expect(res.data).toContain("background-color: #0f172a;");
    expect(res.data).toContain("padding-left: 1.5rem;");
    expect(res.data).toContain("color: #ffffff;");
    expect(res.data).toContain(".card:hover {");
    expect(res.data).toContain("background-color: #1e293b;");
    expect(res.data).toContain("@media (min-width: 768px) {");
    expect(res.data).toContain("grid-template-columns: repeat(2, minmax(0, 1fr));");
    expect(res.warnings).toEqual([]);
    expect(res.stats.rules).toBe(3);
    expect(res.stats.mediaQueries).toBe(1);
  });

  it("ships a valid example for both modes", () => {
    const classRes = convertTailwindToCss(SAMPLE_CLASS_LIST);
    expect(classRes.ok).toBe(true);
    if (classRes.ok) {
      expect(classRes.stats.declarations).toBeGreaterThan(10);
      expect(classRes.warnings).toEqual([]);
    }
    const htmlRes = convertTailwindToCss(SAMPLE_HTML, { ...DEFAULT_OPTIONS, mode: "html" });
    expect(htmlRes.ok).toBe(true);
    if (htmlRes.ok) {
      expect(htmlRes.warnings).toEqual([]);
      expect(htmlRes.data).toContain(".pricing-page {");
      expect(htmlRes.data).toContain(".plan-card {");
      expect(htmlRes.data).toContain(".plan-card-2 {");
      expect(htmlRes.data).toContain("@media (min-width: 768px) {");
    }
  });

  it("extracts elements from HTML and JSX with deduplicated selectors", () => {
    const html = `<div class="p-4"><span className={'text-sm'}>A</span><span class="p-4">B</span></div>`;
    const res = convertTailwindToCss(html, { ...DEFAULT_OPTIONS, mode: "html" });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.mappings.map((m) => m.selector)).toEqual([".div", ".span", ".span-2"]);
    expect(res.data).toContain(".div {");
    expect(res.data).toContain(".span {");
    expect(res.data).toContain("font-size: 0.875rem;");
    expect(res.data).toContain(".span-2 {");
    expect(res.data).toContain("padding: 1rem;");
  });

  it("ignores tags inside scripts, comments, and uses data-component names", () => {
    const html = `<!-- <div class="bg-red-500"></div> -->
<script>const sample = '<div class="p-8">';</script>
<section class="grid" data-component="PricingCard"><div class="@container p-4">x</div></section>`;
    const res = convertTailwindToCss(html, { ...DEFAULT_OPTIONS, mode: "html" });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data).toContain(".pricing-card {");
    expect(res.data).not.toContain("#ef4444");
    expect(res.data).not.toContain("padding: 2rem;");
    expect(res.stats.unsupported).toBe(1);
    expect(res.warnings[0]?.className).toBe("@container");
  });

  it("converts arbitrary values, arbitrary properties, and important modifiers", () => {
    const res = convertTailwindToCss(
      "w-[320px] grid-cols-[1fr_2fr] bg-[#123456] p-4! [mask-type:luminance] !-mt-2",
      { ...DEFAULT_OPTIONS, selector: ".box" },
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data).toContain(".box {");
    expect(res.data).toContain("width: 320px;");
    expect(res.data).toContain("grid-template-columns: 1fr 2fr;");
    expect(res.data).toContain("background-color: #123456;");
    expect(res.data).toContain("padding: 1rem !important;");
    expect(res.data).toContain("mask-type: luminance;");
    expect(res.data).toContain("margin-top: -0.5rem !important;");
  });

  it("switches theme lengths to px and keeps arbitrary values untouched", () => {
    const res = convertTailwindToCss("p-4 text-sm leading-6 max-w-md w-[13px]", {
      ...DEFAULT_OPTIONS,
      unit: "px",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data).toContain("padding: 16px;");
    expect(res.data).toContain("font-size: 14px;");
    expect(res.data).toContain("line-height: 24px;");
    expect(res.data).toContain("max-width: 448px;");
    expect(res.data).toContain("width: 13px;");
  });

  it("resolves palette colors with opacity modifiers", () => {
    const res = convertTailwindToCss("bg-teal-700/80 text-slate-900/50 border-red-500/25", {
      ...DEFAULT_OPTIONS,
      selector: "chip",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data).toContain("background-color: rgb(15 118 110 / 0.8);");
    expect(res.data).toContain("color: rgb(15 23 42 / 0.5);");
    expect(res.data).toContain("border-color: rgb(239 68 68 / 0.25);");
  });

  it("maps dark, group, pseudo, and stacked responsive variants", () => {
    const res = convertTailwindToCss(
      "dark:hover:bg-slate-800 group-hover:underline focus-visible:outline-2 sm:focus:text-teal-700 md:hover:underline",
      { ...DEFAULT_OPTIONS, selector: "btn" },
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data).toContain(".dark .btn:hover {");
    expect(res.data).toContain(".group:hover .btn {");
    expect(res.data).toContain(".btn:focus-visible {");
    expect(res.data).toContain("@media (min-width: 640px) {");
    expect(res.data).toContain(".btn:focus {");
    expect(res.data).toContain("@media (min-width: 768px) {");
    expect(res.data).toContain(".btn:hover {");
    expect(res.warnings).toEqual([]);
  });

  it("uses individual transform properties and negative spacing", () => {
    const res = convertTailwindToCss("-mt-2 translate-x-1/2 -rotate-45 scale-110", {
      ...DEFAULT_OPTIONS,
      selector: "hero",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data).toContain("margin-top: -0.5rem;");
    expect(res.data).toContain("--tw-translate-x: 50%;");
    expect(res.data).toContain("translate: var(--tw-translate-x, 0) var(--tw-translate-y, 0);");
    expect(res.data).toContain("rotate: -45deg;");
    expect(res.data).toContain("--tw-scale-x: 110;");
    expect(res.data).toContain("scale: var(--tw-scale-x, 1) var(--tw-scale-y, 1);");
  });

  it("maps static layout, border, radius, and typography utilities", () => {
    const res = convertTailwindToCss(
      "mx-auto max-w-md rounded-t-xl border-2 border-dashed shadow-md truncate uppercase",
      { ...DEFAULT_OPTIONS, selector: "panel" },
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data).toContain("margin-left: auto;");
    expect(res.data).toContain("max-width: 28rem;");
    expect(res.data).toContain("border-top-left-radius: 0.75rem;");
    expect(res.data).toContain("border-width: 2px;");
    expect(res.data).toContain("border-style: dashed;");
    expect(res.data).toContain("box-shadow: 0 4px 6px -1px rgb(0 0 0 / 0.1)");
    expect(res.data).toContain("text-overflow: ellipsis;");
    expect(res.data).toContain("text-transform: uppercase;");

    const srOnly = convertTailwindToCss("sr-only", {
      ...DEFAULT_OPTIONS,
      selector: "visually-hidden",
    });
    expect(srOnly.ok).toBe(true);
    if (srOnly.ok) {
      expect(srOnly.data).toContain("position: absolute;");
      expect(srOnly.data).toContain("clip: rect(0, 0, 0, 0);");
      expect(srOnly.data).toContain("border-width: 0;");
    }
  });

  it("reports unsupported classes with deterministic line and column", () => {
    const res = convertTailwindToCss(
      "flex ring-2\nspace-y-4 animate-spin peer-checked:block divide-y",
      { ...DEFAULT_OPTIONS },
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.stats.unsupported).toBe(5);
    expect(res.warnings[0]).toMatchObject({ className: "ring-2", line: 1, column: 6 });
    expect(res.warnings[1]).toMatchObject({ className: "space-y-4", line: 2, column: 1 });
    expect(res.warnings[2]).toMatchObject({ className: "animate-spin", line: 2, column: 11 });
    expect(res.warnings[3]).toMatchObject({ className: "peer-checked:block", line: 2, column: 24 });
    expect(res.warnings[3]?.reason).toContain("peer-*");
  });

  it("reports unsupported classes inside HTML at the class token position", () => {
    const res = convertTailwindToCss(
      `<div class="p-4">
  <div class="ring-2 p-4"></div>
</div>`,
      { ...DEFAULT_OPTIONS, mode: "html" },
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.warnings).toHaveLength(1);
    expect(res.warnings[0]).toMatchObject({ className: "ring-2", line: 2, column: 15 });
  });

  it("rejects empty input with a helpful message", () => {
    const res = convertTailwindToCss("   \n  ");
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toContain("Input is empty");
  });

  it("rejects invalid selectors in class-list mode", () => {
    const res = convertTailwindToCss("p-4", { ...DEFAULT_OPTIONS, selector: "card > h2" });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toContain("Invalid selector");
      expect(res.field).toBe("selector");
    }
  });

  it("rejects HTML without class attributes", () => {
    const res = convertTailwindToCss("<div><p>Hello</p></div>", {
      ...DEFAULT_OPTIONS,
      mode: "html",
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toContain("No class=");
  });

  it("reports unterminated HTML quotes with line and column", () => {
    const res = convertTailwindToCss(
      `<div class="p-4">
  <span class="text-sm>Broken</span>`,
      { ...DEFAULT_OPTIONS, mode: "html" },
    );
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toMatch(/^Line 2, Col \d+/);
      expect(res.error).toContain("Unterminated attribute quote");
      expect(res.line).toBe(2);
    }
  });

  it("rejects payloads over the byte cap before parsing", () => {
    const res = convertTailwindToCss("x".repeat(MAX_INPUT_BYTES + 1));
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toContain("limit");
  });

  it("handles large HTML batches without truncation", () => {
    const rows: string[] = [];
    for (let i = 0; i < 400; i++) {
      rows.push(`<div class="p-4 text-sm hover:bg-slate-100">Row ${i}</div>`);
    }
    const res = convertTailwindToCss(rows.join("\n"), { ...DEFAULT_OPTIONS, mode: "html" });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.stats.elements).toBe(400);
    expect(res.data).toContain(".div-400 {");
    expect(res.stats.declarations).toBeGreaterThanOrEqual(400 * 3);
  });

  it("preserves Unicode in arbitrary values and sanitizes component names", () => {
    const res = convertTailwindToCss(
      `<div class="content-['héllo_🚀'] p-4" data-component="Café Card">नमस्ते</div>`,
      { ...DEFAULT_OPTIONS, mode: "html" },
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data).toContain(".caf-card {");
    expect(res.data).toContain("--tw-content: 'héllo 🚀';");
    expect(res.data).toContain("padding: 1rem;");
  });

  it("returns a comment when nothing can be converted", () => {
    const res = convertTailwindToCss("ring-2 animate-spin");
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data).toContain("/* No supported utility classes were converted. */");
    expect(res.stats.rules).toBe(0);
  });
});
