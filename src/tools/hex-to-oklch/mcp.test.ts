import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { SAMPLE_INPUT } from "./logic";
import { toolDefinition } from "./mcp";

describe("hex-to-oklch MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "hex-to-oklch")).toEqual([]);
  });

  it("converts the sample palette to CSS variables", async () => {
    const result = await toolDefinition.execute({ input: SAMPLE_INPUT });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data).toContain(":root {");
      expect(result.data).toContain("--brand: oklch(");
      expect(result.stats?.colors).toBe(6);
      expect(result.stats?.issues).toBe(0);
      expect(result.stats?.format).toBe("css");
    }
  });

  it("honours format, hexFallback, and shades options", async () => {
    const json = await toolDefinition.execute({
      input: "brand | #ff0000",
      format: "json",
      shades: true,
    });
    expect(json.ok).toBe(true);
    if (json.ok) {
      const parsed = JSON.parse(json.data) as {
        colors: { name: string; oklch: string; shades: unknown[] }[];
      };
      expect(parsed.colors[0]?.name).toBe("brand");
      expect(parsed.colors[0]?.oklch).toBe("oklch(62.80% 0.2577 29.23)");
      expect(parsed.colors[0]?.shades).toHaveLength(11);
      expect(json.stats?.shadesPerColor).toBe(11);
    }

    const css = await toolDefinition.execute({
      input: "brand | #ff0000",
      hexFallback: true,
    });
    expect(css.ok).toBe(true);
    if (css.ok) {
      expect(css.data).toContain("--brand: #ff0000;");
      expect(css.data).toContain("@supports (color: oklch(0.5 0.1 180))");
      expect(css.stats?.hexFallback).toBe(true);
    }
  });

  it("returns line-numbered failures for invalid input and option errors", async () => {
    const missing = await toolDefinition.execute({});
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.field).toBe("input");

    const blank = await toolDefinition.execute({ input: "  \n" });
    expect(blank.ok).toBe(false);
    if (!blank.ok) expect(blank.field).toBe("input");

    const nonString = await toolDefinition.execute({ input: 42 });
    expect(nonString.ok).toBe(false);
    if (!nonString.ok) expect(nonString.field).toBe("input");

    const badFormat = await toolDefinition.execute({ input: "#ff0000", format: "yaml" });
    expect(badFormat.ok).toBe(false);
    if (!badFormat.ok) expect(badFormat.field).toBe("format");

    const badShades = await toolDefinition.execute({ input: "#ff0000", shades: "yes" });
    expect(badShades.ok).toBe(false);
    if (!badShades.ok) expect(badShades.field).toBe("shades");

    const invalidLine = await toolDefinition.execute({ input: "// comment\n#12" });
    expect(invalidLine.ok).toBe(false);
    if (!invalidLine.ok) expect(invalidLine.line).toBe(2);
  });

  it("rejects input over the byte cap", async () => {
    const result = await toolDefinition.execute({
      input: "x".repeat(toolDefinition.maxInputBytes + 1),
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("limit");
  });
});
