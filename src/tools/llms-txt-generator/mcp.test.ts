import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { SAMPLE_OPTIONS, SAMPLE_PAGES } from "./logic";
import { toolDefinition } from "./mcp";

describe("llms-txt-generator MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "llms-txt-generator")).toEqual([]);
  });

  it("generates llms.txt from structured arguments and returns stats", async () => {
    const result = await toolDefinition.execute({
      pages: SAMPLE_PAGES,
      siteName: SAMPLE_OPTIONS.siteName,
      summary: SAMPLE_OPTIONS.summary,
      details: SAMPLE_OPTIONS.details,
      baseUrl: SAMPLE_OPTIONS.baseUrl,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.ok).toBe(true);
      if (result.data.ok) {
        expect(result.data.output.startsWith("# Acme Analytics")).toBe(true);
        expect(result.data.output).toContain("## Optional");
        expect(result.stats?.duplicateCount).toBe(1);
        expect(result.stats?.invalidEntryCount).toBe(1);
      }
    }
  });

  it("supports full mode and rejects invalid arguments", async () => {
    const full = await toolDefinition.execute({
      pages: "/guide | Guide | Steps.",
      siteName: "Acme",
      summary: "Summary line.",
      baseUrl: "https://acme.example",
      mode: "full",
    });
    expect(full.ok).toBe(true);
    if (full.ok && full.data.ok) {
      expect(full.data.output).toContain("### [Guide](https://acme.example/guide/)");
    }

    const missing = await toolDefinition.execute({ pages: "/a | A" });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.field).toBe("siteName");

    const badMode = await toolDefinition.execute({
      pages: "/a | A",
      siteName: "Acme",
      summary: "Summary.",
      mode: "html",
    });
    expect(badMode.ok).toBe(false);

    const blank = await toolDefinition.execute({
      pages: "  \n",
      siteName: "Acme",
      summary: "Summary.",
    });
    expect(blank.ok).toBe(false);
    if (!blank.ok) expect(blank.field).toBe("pages");
  });

  it("rejects pages input over the byte cap and reports generation errors", async () => {
    const tooLarge = await toolDefinition.execute({
      pages: "x".repeat(toolDefinition.maxInputBytes + 1),
      siteName: "Acme",
      summary: "Summary.",
    });
    expect(tooLarge.ok).toBe(false);
    if (!tooLarge.ok) expect(tooLarge.error).toContain("limit");

    const relative = await toolDefinition.execute({
      pages: "/about | About",
      siteName: "Acme",
      summary: "Summary.",
    });
    expect(relative.ok).toBe(false);
    if (!relative.ok) expect(relative.error).toContain("No valid");
  });
});
