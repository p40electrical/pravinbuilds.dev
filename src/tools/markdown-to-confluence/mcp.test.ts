import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { MAX_INPUT_CHARS } from "./logic";
import { toolDefinition } from "./mcp";

describe("markdown-to-confluence MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "markdown-to-confluence")).toEqual([]);
    expect(toolDefinition.exposure).toBe("remote-and-stdio");
    expect(toolDefinition.maxInputBytes).toBeLessThanOrEqual(262_144);
  });

  it("converts a table and returns stats", async () => {
    const result = await toolDefinition.execute({
      markdown: "| A | B |\n| --- | --- |\n| **x** | y |",
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      const data = result.data as { output: string; warnings: unknown[] };
      expect(data.output).toBe("||A||B||\n|*x*|y|");
      expect(data.warnings).toEqual([]);
      expect(result.stats?.tables).toBe(1);
      expect(result.stats?.rows).toBe(2);
      expect(result.stats?.cells).toBe(4);
    }
  });

  it("supports tables-only and option overrides", async () => {
    const result = await toolDefinition.execute({
      markdown: "# Heading\n\n| A | B |\n| --- | --- |\n| {x} | a<br>b |",
      tablesOnly: true,
      escapeLiterals: false,
      lineBreaks: false,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      const data = result.data as { output: string };
      expect(data.output).toBe("||A||B||\n|{x}|a b|");
    }
  });

  it("rejects missing, non-string, and oversized inputs", async () => {
    const missing = await toolDefinition.execute({});
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.field).toBe("markdown");

    const nonString = await toolDefinition.execute({ markdown: 42 });
    expect(nonString.ok).toBe(false);
    if (!nonString.ok) expect(nonString.field).toBe("markdown");

    const badFlag = await toolDefinition.execute({ markdown: "| a |", tablesOnly: "yes" });
    expect(badFlag.ok).toBe(false);
    if (!badFlag.ok) expect(badFlag.field).toBe("tablesOnly");

    const tooLarge = await toolDefinition.execute({
      markdown: "x".repeat(toolDefinition.maxInputBytes + 1),
    });
    expect(tooLarge.ok).toBe(false);
    if (!tooLarge.ok) expect(tooLarge.error).toContain("limit");

    const tooLong = await toolDefinition.execute({
      markdown: "x".repeat(MAX_INPUT_CHARS + 1),
    });
    expect(tooLong.ok).toBe(false);
    if (!tooLong.ok) expect(tooLong.field).toBe("markdown");

    const empty = await toolDefinition.execute({ markdown: "  " });
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.code).toBe("validation_error");

    const nullArgs = await toolDefinition.execute(null);
    expect(nullArgs.ok).toBe(false);
  });
});
