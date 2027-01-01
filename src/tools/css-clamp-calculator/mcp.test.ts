import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { toolDefinition } from "./mcp";

describe("css-clamp-calculator MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "css-clamp-calculator")).toEqual([]);
  });

  it("returns a zoom-safe rem + vw clamp from px sizes", async () => {
    const result = await toolDefinition.execute({
      minViewport: 375,
      maxViewport: 1440,
      minSize: 16,
      maxSize: 24,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const data = result.data as {
      clamp: string;
      zoomSafe: boolean;
      css: string;
      warnings: string[];
    };
    expect(data.clamp).toBe("clamp(1rem, calc(0.8239rem + 0.7512vw), 1.5rem)");
    expect(data.zoomSafe).toBe(true);
    expect(data.warnings).toEqual([]);
    expect(data.css).toContain("font-size: clamp(");
  });

  it("returns a type scale with custom properties in scale mode", async () => {
    const result = await toolDefinition.execute({
      mode: "scale",
      baseMin: 16,
      baseMax: 18,
      ratioMin: 1.2,
      ratioMax: 1.25,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const data = result.data as { steps: { name: string }[]; css: string; warnings: string[] };
    expect(data.warnings).toEqual([]);
    expect(data.steps.map((step) => step.name)).toContain("base");
    expect(data.css).toContain("--text-3xl: clamp(");
  });

  it("rejects invalid sizes and non-numeric arguments with the field name", async () => {
    const inverted = await toolDefinition.execute({ minSize: 24, maxSize: 16 });
    expect(inverted.ok).toBe(false);
    if (!inverted.ok) expect(inverted.field).toBe("maxSize");

    const stringy = await toolDefinition.execute({ minSize: "16px", maxSize: 24 });
    expect(stringy.ok).toBe(false);
    if (!stringy.ok) expect(stringy.field).toBe("minSize");

    const missing = await toolDefinition.execute({});
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.field).toBe("minSize");
  });

  it("rejects arguments over the byte cap", async () => {
    const result = await toolDefinition.execute({
      minSize: 16,
      maxSize: 24,
      note: "x".repeat(toolDefinition.maxInputBytes + 1),
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("limit");
  });
});
