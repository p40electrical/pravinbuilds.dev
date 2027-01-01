import { describe, expect, it } from "vitest";
import {
  convertSvgToTsx,
  humanizeComponentName,
  MAX_INPUT_BYTES,
  SAMPLE_COMPONENT_NAME,
  SAMPLE_INPUT,
  toComponentName,
} from "./logic";

function expectOk(result: ReturnType<typeof convertSvgToTsx>) {
  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error(result.error);
  }
  return result;
}

describe("svg-to-react-tsx logic", () => {
  it("converts the sample Figma SVG into a typed TSX component", () => {
    const result = expectOk(
      convertSvgToTsx(SAMPLE_INPUT, { componentName: SAMPLE_COMPONENT_NAME }),
    );

    expect(result.components).toHaveLength(1);
    expect(result.code).toContain('import type { SVGProps } from "react";');
    expect(result.code).toContain("export type TriangleAlertIconProps = SVGProps<SVGSVGElement>;");
    expect(result.code).toContain(
      "export function TriangleAlertIcon(props: TriangleAlertIconProps) {",
    );
    expect(result.code).toContain(
      '    <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false" {...props}>',
    );
    expect(result.code).not.toContain("<title>");
    expect(result.code).toContain('strokeWidth="1.5"');
    expect(result.code).toContain('strokeLinecap="round"');
    expect(result.code).toContain('className="accent"');
    expect(result.code).toContain('clipPath="url(#TriangleAlertIcon-clip0_42_7)"');
    expect(result.code).toContain('<clipPath id="TriangleAlertIcon-clip0_42_7">');
    expect(result.code).not.toContain("<!--");
    expect(result.code).toContain("export default TriangleAlertIcon;");
    expect(result.stats.components).toBe(1);
    expect(result.stats.idsPrefixed).toBe(2);
    expect(result.stats.attributesConverted).toBeGreaterThanOrEqual(3);
    expect(
      result.notices.some((notice) => notice.includes("Removed the root width and height")),
    ).toBe(true);
    expect(result.notices.some((notice) => notice.includes("Prefixed 2 id references"))).toBe(true);
  });

  it("builds an accessible labeled component with a humanized default title", () => {
    const result = expectOk(
      convertSvgToTsx('<svg viewBox="0 0 24 24"><path d="M2 12h20" fill="none"/></svg>', {
        componentName: "Arrow Right 2",
        a11y: "label",
      }),
    );

    expect(result.components[0]?.name).toBe("ArrowRight2");
    expect(result.code).toContain(
      "export type ArrowRight2Props = SVGProps<SVGSVGElement> & { title?: string };",
    );
    expect(result.code).toContain(
      'export function ArrowRight2({ title = "Arrow right 2", ...props }: ArrowRight2Props) {',
    );
    expect(result.code).toContain('role="img" aria-label={title} {...props}>');
    expect(result.code).toContain("<title>{title}</title>");
    expect(result.code).not.toContain("aria-hidden");
  });

  it("uses the existing <title> text as the default label and replaces it with the prop", () => {
    const result = expectOk(
      convertSvgToTsx(
        '<svg viewBox="0 0 24 24"><title>Bell &amp; notification</title><path d="M0 0h24v24H0z"/></svg>',
        { componentName: "Bell", a11y: "label" },
      ),
    );

    expect(result.code).toContain('title = "Bell & notification"');
    expect(result.code).toContain("<title>{title}</title>");
    expect(result.code.match(/<title>/g)).toHaveLength(1);
  });

  it("replaces colors with currentColor while keeping none, url(), and var()", () => {
    const result = expectOk(
      convertSvgToTsx(SAMPLE_INPUT, {
        componentName: SAMPLE_COMPONENT_NAME,
        currentColor: true,
      }),
    );

    expect(result.code).toContain('fill="none"');
    expect(result.code).toContain('stroke="currentColor"');
    expect(result.code).toContain('<rect width="24" height="24" fill="currentColor" />');
    expect(result.stats.currentColorReplaced).toBe(3);
    expect(result.notices.some((notice) => notice.includes("Replaced 3 color values"))).toBe(true);

    const gradient = expectOk(
      convertSvgToTsx(
        '<svg viewBox="0 0 10 10"><defs><linearGradient id="g"><stop stop-color="#fff"/></linearGradient></defs><path d="M0 0h10v10H0z" fill="url(#g)" style="stroke: var(--line)"/></svg>',
        { currentColor: true },
      ),
    );
    expect(gradient.code).toContain('fill="url(#Icon-g)"');
    expect(gradient.code).toContain('style={{ stroke: "var(--line)" }}');
  });

  it("adds fill=currentColor on the root when the SVG sets no paint", () => {
    const result = expectOk(
      convertSvgToTsx('<svg viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></svg>', {
        currentColor: true,
      }),
    );

    expect(result.code).toContain(
      '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"',
    );
    expect(result.notices.some((notice) => notice.includes('Added fill="currentColor"'))).toBe(
      true,
    );
  });

  it("converts style strings, entities, quotes, and Unicode safely", () => {
    const result = expectOk(
      convertSvgToTsx(
        '<?xml version="1.0"?><!-- 日本語 --><svg viewBox="0 0 24 24"><path style="fill:#ff0000; stroke-width: 2; --brand: \'x;y\'; broken" d="M0 0" aria-label="A &quot;quoted&quot; &amp; 名前"/><text>Hi &lt;3</text></svg>',
      ),
    );

    expect(result.code).toContain(
      'style={{ fill: "#ff0000", strokeWidth: "2", "--brand": "\'x;y\'" }}',
    );
    expect(result.code).toContain('aria-label={"A \\"quoted\\" & 名前"}');
    expect(result.code).toContain('{"Hi <3"}');
    expect(result.code).not.toContain("日本語");
    expect(result.notices.some((notice) => notice.includes("Dropped 1 style declaration"))).toBe(
      true,
    );
  });

  it("removes scripts and event handler attributes with notices", () => {
    const result = expectOk(
      convertSvgToTsx(
        '<svg viewBox="0 0 24 24"><script>alert("x")</script><path onclick="steal()" onload="x()" d="M0 0h4v4H0z"/></svg>',
      ),
    );

    expect(result.code).not.toContain("alert");
    expect(result.code).not.toContain("onclick");
    expect(result.code).not.toContain("onload");
    expect(result.stats.removedScripts).toBe(1);
    expect(result.stats.removedHandlers).toBe(2);
    expect(result.notices.some((notice) => notice.includes("Removed 1 <script> element"))).toBe(
      true,
    );
    expect(result.notices.some((notice) => notice.includes("Removed 2 inline event handler"))).toBe(
      true,
    );
  });

  it("batches multiple SVGs into uniquely named components", () => {
    const result = expectOk(
      convertSvgToTsx(
        '<svg data-name="arrow-right" viewBox="0 0 24 24"><path d="M0 0h4v4H0z"/></svg><svg id="bell_icon" viewBox="0 0 24 24"><path d="M0 0h4v4H0z"/></svg><svg viewBox="0 0 24 24"><path d="M0 0h4v4H0z"/></svg>',
        { componentName: "Glyph" },
      ),
    );

    expect(result.components.map((component) => component.name)).toEqual([
      "ArrowRight",
      "BellIcon",
      "Glyph3",
    ]);
    expect(result.code).toContain("export function ArrowRight(props: ArrowRightProps) {");
    expect(result.code).toContain("export function BellIcon(props: BellIconProps) {");
    expect(result.code).toContain("export function Glyph3(props: Glyph3Props) {");
    expect(result.code).not.toContain("export default");
    expect(result.stats.components).toBe(3);

    const fallback = expectOk(
      convertSvgToTsx(
        '<svg viewBox="0 0 1 1"><path d="M0 0"/></svg><svg viewBox="0 0 1 1"><path d="M0 0"/></svg>',
        {
          componentName: "glyph",
        },
      ),
    );
    expect(fallback.components.map((component) => component.name)).toEqual(["Glyph", "Glyph2"]);
  });

  it("emits JSX with forwardRef and no TypeScript types", () => {
    const result = expectOk(
      convertSvgToTsx('<svg viewBox="0 0 24 24"><path d="M0 0h4v4H0z"/></svg>', {
        componentName: "Bell",
        language: "jsx",
        forwardRef: true,
        a11y: "label",
      }),
    );

    expect(result.code).toContain('import { forwardRef } from "react";');
    expect(result.code).toContain(
      'export const Bell = forwardRef(function Bell({ title = "Bell", ...props }, ref) {',
    );
    expect(result.code).toContain("ref={ref} {...props}>");
    expect(result.code).not.toContain("SVGProps");
    expect(result.code).not.toContain("BellProps");
    expect(result.code).toContain("});");
  });

  it("emits typed forwardRef TSX with the generic and ref parameter", () => {
    const result = expectOk(
      convertSvgToTsx('<svg viewBox="0 0 24 24"><path d="M0 0h4v4H0z"/></svg>', {
        componentName: "Bell",
        forwardRef: true,
      }),
    );

    expect(result.code).toContain('import { forwardRef, type SVGProps } from "react";');
    expect(result.code).toContain("export const Bell = forwardRef<SVGSVGElement, BellProps>(");
    expect(result.code).toContain("  function Bell({ ...props }, ref) {");
    expect(result.code).toContain("ref={ref} {...props}>");
  });

  it("derives a viewBox from numeric width and height, and keeps non-numeric sizes", () => {
    const derived = expectOk(
      convertSvgToTsx('<svg width="32px" height="18.5"><path d="M0 0h4v4H0z"/></svg>', {
        componentName: "Banner",
      }),
    );
    expect(derived.code).toContain('<svg viewBox="0 0 32 18.5" aria-hidden="true"');
    expect(derived.code).not.toContain('width="32px"');
    expect(derived.notices.some((notice) => notice.includes('Added viewBox="0 0 32 18.5"'))).toBe(
      true,
    );

    const percent = expectOk(
      convertSvgToTsx('<svg width="100%" height="100%"><path d="M0 0h4v4H0z"/></svg>'),
    );
    expect(percent.code).toContain('width="100%" height="100%"');
    expect(percent.notices.some((notice) => notice.includes("Kept width and height"))).toBe(true);

    const unstripped = expectOk(
      convertSvgToTsx(
        '<svg viewBox="0 0 24 24" width="24" height="24"><path d="M0 0h4v4H0z"/></svg>',
        {
          stripSize: false,
        },
      ),
    );
    expect(unstripped.code).toContain('viewBox="0 0 24 24" width="24" height="24"');
  });

  it("warns when the root SVG has no viewBox", () => {
    const result = expectOk(convertSvgToTsx('<svg><path d="M0 0h1v1H0z"/></svg>'));
    expect(result.notices.some((notice) => notice.includes("No viewBox"))).toBe(true);
  });

  it("reports malformed SVG with line and column positions", () => {
    const empty = convertSvgToTsx("   \n ");
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.error).toContain("Paste an SVG document");

    const notSvg = convertSvgToTsx("<div><span/></div>");
    expect(notSvg.ok).toBe(false);
    if (!notSvg.ok) {
      expect(notSvg.error).toContain("Root element must be <svg>");
      expect(notSvg.line).toBe(1);
      expect(notSvg.column).toBe(1);
    }

    const mismatched = convertSvgToTsx("<svg><path></g></svg>");
    expect(mismatched.ok).toBe(false);
    if (!mismatched.ok) {
      expect(mismatched.error).toContain("Mismatched closing tag </g>; expected </path>");
      expect(mismatched.line).toBe(1);
      expect(mismatched.column).toBe(12);
    }

    const unquoted = convertSvgToTsx("<svg width=24></svg>");
    expect(unquoted.ok).toBe(false);
    if (!unquoted.ok) {
      expect(unquoted.error).toContain(
        'Attribute "width" in <svg> must use double or single quotes.',
      );
      expect(unquoted.line).toBe(1);
      expect(unquoted.column).toBe(12);
    }

    const missingEquals = convertSvgToTsx("<svg width></svg>");
    expect(missingEquals.ok).toBe(false);
    if (!missingEquals.ok) {
      expect(missingEquals.error).toContain(
        'Attribute "width" in <svg> needs an "=" and a quoted value.',
      );
    }

    const duplicate = convertSvgToTsx('<svg viewBox="0 0 1 1" viewBox="0 0 2 2"></svg>');
    expect(duplicate.ok).toBe(false);
    if (!duplicate.ok) expect(duplicate.error).toContain('Duplicate attribute "viewBox"');

    const unclosed = convertSvgToTsx('<svg>\n  <path d="M0 0">\n</svg>');
    expect(unclosed.ok).toBe(false);
    if (!unclosed.ok)
      expect(unclosed.error).toContain("Mismatched closing tag </svg>; expected </path>");

    const unclosedTag = convertSvgToTsx('<svg viewBox="0 0 24 24"');
    expect(unclosedTag.ok).toBe(false);
    if (!unclosedTag.ok) expect(unclosedTag.error).toContain("Unclosed start tag <svg>");

    const comment = convertSvgToTsx("<svg><!-- never ends </svg>");
    expect(comment.ok).toBe(false);
    if (!comment.ok) expect(comment.error).toContain("Unclosed comment");

    const cdata = convertSvgToTsx("<svg><![CDATA[ x </svg>");
    expect(cdata.ok).toBe(false);
    if (!cdata.ok) expect(cdata.error).toContain("Unclosed CDATA");

    const script = convertSvgToTsx("<svg><script>alert(1)</svg>");
    expect(script.ok).toBe(false);
    if (!script.ok) expect(script.error).toContain("Unclosed <script>");

    const invalidName = convertSvgToTsx("<svg><bad-name/></svg>");
    expect(invalidName.ok).toBe(false);
    if (!invalidName.ok) expect(invalidName.error).toContain("Invalid element name <bad-name>");

    const noRoot = convertSvgToTsx("hello world");
    expect(noRoot.ok).toBe(false);
    if (!noRoot.ok) expect(noRoot.error).toContain("No <svg> element found");
  });

  it("sanitizes component names and humanizes labels", () => {
    expect(toComponentName("arrow right 2")).toBe("ArrowRight2");
    expect(toComponentName("123")).toBe("Icon123");
    expect(toComponentName("   ")).toBe("Icon");
    expect(toComponentName("my-icon_v2")).toBe("MyIconV2");
    expect(toComponentName("x".repeat(120))).toHaveLength(60);
    expect(humanizeComponentName("TriangleAlertIcon")).toBe("Triangle alert icon");
    expect(humanizeComponentName("Icon3")).toBe("Icon 3");
    expect(humanizeComponentName("bell")).toBe("Bell");
  });

  it("rejects oversized input and handles a large valid payload", () => {
    const tooLarge = convertSvgToTsx("x".repeat(MAX_INPUT_BYTES + 1));
    expect(tooLarge.ok).toBe(false);
    if (!tooLarge.ok) expect(tooLarge.error).toContain("limit");

    const paths = Array.from(
      { length: 1500 },
      (_, index) => `<path d="M${index} 0h4v4H0z" stroke-width="1"/>`,
    ).join("");
    const large = expectOk(convertSvgToTsx(`<svg viewBox="0 0 24 24">${paths}</svg>`));
    expect(large.stats.elements).toBe(1501);
    expect(large.stats.attributesConverted).toBe(1500);
    expect(large.stats.bytes).toBeLessThanOrEqual(MAX_INPUT_BYTES);
  });

  it("converts a root set of repeated namespaced attributes", () => {
    const result = expectOk(
      convertSvgToTsx(
        '<svg viewBox="0 0 24 24" xmlns:xlink="http://www.w3.org/1999/xlink"><use xlink:href="#dot"/><circle id="dot" cx="12" cy="12" r="4"/></svg>',
      ),
    );
    expect(result.code).toContain('xmlnsXlink="http://www.w3.org/1999/xlink"');
    expect(result.code).toContain('xlinkHref="#Icon-dot"');
    expect(result.code).toContain('<circle id="Icon-dot" cx="12" cy="12" r="4" />');
  });
});
