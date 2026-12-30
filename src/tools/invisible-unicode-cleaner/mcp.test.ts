import { describe, expect, it } from "vitest";
import { MAX_REMOTE_INPUT_BYTES, validateMcpToolDefinition } from "../../lib/mcp-contract";
import { toolDefinition } from "./mcp";

describe("invisible-unicode-cleaner MCP adapter", () => {
  it("declares a valid, bounded remote-and-stdio definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "invisible-unicode-cleaner")).toEqual([]);
    expect(toolDefinition.name).toBe("invisible_unicode_cleaner");
    expect(toolDefinition.exposure).toBe("remote-and-stdio");
    expect(toolDefinition.maxInputBytes).toBeLessThanOrEqual(MAX_REMOTE_INPUT_BYTES);
  });

  it("cleans hidden characters and returns detection, report, and stats", async () => {
    const result = await toolDefinition.execute({
      text: "Hello\u200B\u00A0world\uFEFF",
      options: { normalizeTypography: true },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.cleaned).toBe("Hello world");
    expect(result.data.stats.removedCount).toBe(2);
    expect(result.data.stats.replacedCount).toBe(1);
    expect(
      result.data.detected.find((item: { codePoint: number }) => item.codePoint === 0x200b),
    ).toMatchObject({ code: "U+200B", action: "removed", firstLine: 1, firstColumn: 6 });
    expect(result.data.report).toContain("Invisible Unicode Cleaner report");
    expect(result.stats?.removedCount).toBe(2);
    expect(result.stats?.distinctCodePoints).toBe(3);
  });

  it("respects options and reports kept characters", async () => {
    const result = await toolDefinition.execute({
      text: "\u201Cquoted\u201D\u200B",
      options: { removeZeroWidth: false, normalizeTypography: false },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.cleaned).toBe("\u201Cquoted\u201D\u200B");
    expect(result.data.stats.keptCount).toBe(3);
    expect(result.data.detected.every((item: { action: string }) => item.action === "kept")).toBe(
      true,
    );
  });

  it("rejects missing, empty, non-object, malformed, and oversized inputs", async () => {
    const missing = await toolDefinition.execute({});
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.field).toBe("text");

    const empty = await toolDefinition.execute({ text: "" });
    expect(empty.ok).toBe(false);
    if (!empty.ok) {
      expect(empty.field).toBe("text");
      expect(empty.code).toBe("empty_input");
    }

    const notObject = await toolDefinition.execute("hello");
    expect(notObject.ok).toBe(false);

    const badOptions = await toolDefinition.execute({ text: "hi", options: "all" });
    expect(badOptions.ok).toBe(false);
    if (!badOptions.ok) expect(badOptions.field).toBe("options");

    const badOptionType = await toolDefinition.execute({
      text: "hi",
      options: { removeZeroWidth: "yes" },
    });
    expect(badOptionType.ok).toBe(false);
    if (!badOptionType.ok) expect(badOptionType.field).toBe("options.removeZeroWidth");

    const oversized = await toolDefinition.execute({
      text: "x".repeat(toolDefinition.maxInputBytes + 1),
    });
    expect(oversized.ok).toBe(false);
    if (!oversized.ok) expect(oversized.field).toBe("text");
  });
});
