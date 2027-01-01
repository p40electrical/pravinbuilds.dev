import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { toolDefinition } from "./mcp";

describe("tailwind-to-css MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "tailwind-to-css")).toEqual([]);
  });

  it("converts a class list through the MCP envelope", async () => {
    const result = await toolDefinition.execute({
      input: "flex items-center gap-4 p-6 hover:bg-slate-100 md:grid-cols-2",
      selector: ".card",
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.css).toContain(".card {");
      expect(result.data.css).toContain("display: flex;");
      expect(result.data.css).toContain("@media (min-width: 768px) {");
      expect(result.stats?.rules).toBeGreaterThan(0);
      expect(result.stats?.unsupported).toBe(0);
    }
  });

  it("converts HTML markup in html mode", async () => {
    const result = await toolDefinition.execute({
      input: '<section class="p-4 text-lg" data-component="hero"><p class="mt-2">Hi</p></section>',
      mode: "html",
      unit: "px",
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.css).toContain(".hero {");
      expect(result.data.css).toContain("padding: 16px;");
      expect(result.data.mappings).toHaveLength(2);
    }
  });

  it("rejects invalid enum values and empty input", async () => {
    const badMode = await toolDefinition.execute({ input: "p-4", mode: "jsx" });
    expect(badMode.ok).toBe(false);
    if (!badMode.ok) expect(badMode.field).toBe("mode");

    const empty = await toolDefinition.execute({ input: "   " });
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.error).toContain("Input is empty");
  });

  it("rejects input over the byte cap", async () => {
    const result = await toolDefinition.execute({
      input: "p-4 ".repeat(toolDefinition.maxInputBytes),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("limit");
  });
});
