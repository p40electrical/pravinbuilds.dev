import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { SAMPLE_PROMPT } from "./logic";
import { toolDefinition } from "./mcp";

describe("xml-prompt-formatter MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "xml-prompt-formatter")).toEqual([]);
  });

  it("formats the sample prompt and returns structured stats", async () => {
    const result = await toolDefinition.execute({ input: SAMPLE_PROMPT });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.xml).toContain("<system_prompt>");
      expect(result.data.xml).toContain("<output_format>");
      expect(result.data.stats.sectionCount).toBe(7);
      expect(result.stats?.sectionCount).toBe(7);
      expect(result.stats?.outputTokens).toBe(result.data.stats.outputTokens);
    }
  });

  it("applies options from the arguments", async () => {
    const result = await toolDefinition.execute({
      input: "## Role\nYou are a tutor.",
      style: "compact",
      wrapRoot: false,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.xml).toBe("<role>You are a tutor.</role>");
    }
  });

  it("rejects missing, non-string, blank, and oversized input", async () => {
    const missing = await toolDefinition.execute({});
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.field).toBe("input");

    const nonString = await toolDefinition.execute({ input: 42 });
    expect(nonString.ok).toBe(false);

    const blank = await toolDefinition.execute({ input: "   \n" });
    expect(blank.ok).toBe(false);

    const invalidStyle = await toolDefinition.execute({ input: "Hello", style: "fancy" });
    expect(invalidStyle.ok).toBe(false);

    const tooLarge = await toolDefinition.execute({
      input: "x".repeat(toolDefinition.maxInputBytes + 1),
    });
    expect(tooLarge.ok).toBe(false);
    if (!tooLarge.ok) expect(tooLarge.error).toContain("limit");
  });
});
