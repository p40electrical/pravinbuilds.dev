import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { SAMPLE_COMPONENT_NAME, SAMPLE_INPUT } from "./logic";
import { toolDefinition } from "./mcp";

describe("svg-to-react-tsx MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "svg-to-react-tsx")).toEqual([]);
  });

  it("converts the sample SVG and returns structured stats", async () => {
    const result = await toolDefinition.execute({
      input: SAMPLE_INPUT,
      componentName: SAMPLE_COMPONENT_NAME,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.code).toContain("export function TriangleAlertIcon(");
      expect(result.data.code).toContain('className="accent"');
      expect(result.data.code).toContain('strokeWidth="1.5"');
      expect(result.stats?.components).toBe(1);
      expect(result.stats?.idsPrefixed).toBe(2);
    }
  });

  it("honours language, accessibility, currentColor, and forwardRef options", async () => {
    const result = await toolDefinition.execute({
      input: '<svg viewBox="0 0 24 24"><path d="M0 0h4v4H0z" fill="#000"/></svg>',
      componentName: "dot",
      language: "jsx",
      accessibility: "label",
      currentColor: true,
      forwardRef: true,
      stripSize: false,
      prefixIds: false,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.code).toContain("export const Dot = forwardRef(function Dot(");
      expect(result.data.code).toContain('title = "Dot"');
      expect(result.data.code).toContain('fill="currentColor"');
      expect(result.data.code).not.toContain("SVGProps");
      expect(result.stats?.currentColorReplaced).toBe(1);
    }
  });

  it("rejects missing, non-string, and blank input", async () => {
    const missing = await toolDefinition.execute({});
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.field).toBe("input");

    const nonString = await toolDefinition.execute({ input: 42 });
    expect(nonString.ok).toBe(false);
    if (!nonString.ok) expect(nonString.field).toBe("input");

    const blank = await toolDefinition.execute({ input: "   \n" });
    expect(blank.ok).toBe(false);
    if (!blank.ok) expect(blank.field).toBe("input");
  });

  it("returns line and column for malformed SVG and rejects bad options", async () => {
    const malformed = await toolDefinition.execute({ input: "<svg><path></g></svg>" });
    expect(malformed.ok).toBe(false);
    if (!malformed.ok) {
      expect(malformed.line).toBe(1);
      expect(malformed.column).toBe(12);
      expect(malformed.error).toContain("Mismatched closing tag");
    }

    const badLanguage = await toolDefinition.execute({ input: SAMPLE_INPUT, language: "ts" });
    expect(badLanguage.ok).toBe(false);
    if (!badLanguage.ok) expect(badLanguage.field).toBe("language");

    const badA11y = await toolDefinition.execute({ input: SAMPLE_INPUT, accessibility: "maybe" });
    expect(badA11y.ok).toBe(false);
    if (!badA11y.ok) expect(badA11y.field).toBe("accessibility");

    const badBool = await toolDefinition.execute({ input: SAMPLE_INPUT, currentColor: "yes" });
    expect(badBool.ok).toBe(false);
    if (!badBool.ok) expect(badBool.field).toBe("currentColor");

    const longName = await toolDefinition.execute({
      input: SAMPLE_INPUT,
      componentName: "x".repeat(65),
    });
    expect(longName.ok).toBe(false);
    if (!longName.ok) expect(longName.field).toBe("componentName");
  });

  it("rejects input over the byte cap", async () => {
    const result = await toolDefinition.execute({
      input: "x".repeat(toolDefinition.maxInputBytes + 1),
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("limit");
  });
});
