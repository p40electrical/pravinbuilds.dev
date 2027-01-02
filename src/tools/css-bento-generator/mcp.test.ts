import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { toolDefinition } from "./mcp";

const SAMPLE_CELLS = [
  "hero: 1, 4, 1, 2",
  "signup: 5, 2, 1, 1",
  "metrics: 5, 2, 2, 1",
  "features: 1, 2, 3, 2",
  "integrations: 3, 2, 3, 2",
  "testimonial: 5, 2, 3, 2",
].join("\n");

describe("css-bento-generator MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "css-bento-generator")).toEqual([]);
  });

  it("generates grid-template-areas CSS through the adapter", async () => {
    const result = await toolDefinition.execute({ cells: SAMPLE_CELLS });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.format).toBe("css-areas");
    expect(result.data.code).toContain("grid-template-areas:");
    expect(result.data.areaMap[0]).toBe("hero hero hero hero signup signup");
    expect(result.data.stats.cellCount).toBe(6);
    expect(result.data.stats.fillPercent).toBe(100);
  });

  it("supports placement output and tablet plus mobile breakpoints", async () => {
    const result = await toolDefinition.execute({
      cells: "hero: 1, 3, 1, 1\nstats: 4, 1, 1, 1",
      columns: 4,
      rows: 1,
      format: "css-placement",
      tabletColumns: 2,
      mobileReflow: "two-column",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.code).toContain("grid-column: 1 / span 3;");
    expect(result.data.code).toContain("@media (max-width: 900px)");
    expect(result.data.code).toContain("@media (max-width: 640px)");
  });

  it("returns the exact line and column for invalid or overlapping cells", async () => {
    const malformed = await toolDefinition.execute({
      cells: "hero: 1, 4, 1, 2\nsignup: 5, nope, 1, 1",
    });
    expect(malformed.ok).toBe(false);
    if (!malformed.ok) {
      expect(malformed.field).toBe("cells");
      expect(malformed.line).toBe(2);
      expect(malformed.column).toBeGreaterThan(1);
    }

    const overlap = await toolDefinition.execute({
      cells: "hero: 1, 4, 1, 2\nsignup: 4, 2, 1, 1",
    });
    expect(overlap.ok).toBe(false);
    if (!overlap.ok) expect(overlap.line).toBe(2);
  });

  it("rejects input over the byte cap and unsupported enum values", async () => {
    const tooLarge = await toolDefinition.execute({
      cells: "a".repeat(toolDefinition.maxInputBytes + 1),
    });
    expect(tooLarge.ok).toBe(false);

    const badFormat = await toolDefinition.execute({ cells: SAMPLE_CELLS, format: "scss" });
    expect(badFormat.ok).toBe(false);
    if (!badFormat.ok) expect(badFormat.field).toBe("format");

    const badTablet = await toolDefinition.execute({ cells: SAMPLE_CELLS, tabletColumns: 4 });
    expect(badTablet.ok).toBe(false);
    if (!badTablet.ok) expect(badTablet.field).toBe("tabletColumns");

    const nonObject = await toolDefinition.execute(null);
    expect(nonObject.ok).toBe(false);
  });
});
