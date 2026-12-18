import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { SAMPLE_INPUT } from "./logic";
import { toolDefinition } from "./mcp";

describe("date-to-temporal-converter MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "date-to-temporal-converter")).toEqual([]);
  });

  it("converts the sample snippet and returns structured stats", async () => {
    const result = await toolDefinition.execute({ input: SAMPLE_INPUT });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.code).toContain("Temporal.Now.zonedDateTimeISO");
      expect(result.data.stats.momentRewrites).toBeGreaterThan(0);
      expect(result.data.stats.dateRewrites).toBeGreaterThan(0);
      expect(result.stats?.changedLines).toBe(result.data.stats.changedLines);
      expect(result.stats?.warningCount).toBe(result.data.stats.warningCount);
      expect(result.stats?.timeZone).toBe("UTC");
    }
  });

  it("honours the timeZone and annotate options", async () => {
    const result = await toolDefinition.execute({
      input: "const d = new Date(2026, 11, 17);",
      timeZone: "Europe/Berlin",
      annotate: false,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.timeZone).toBe("Europe/Berlin");
      expect(result.data.code).toBe(
        'const d = Temporal.ZonedDateTime.from({ year: 2026, month: 12, day: 17, timeZone: "Europe/Berlin" });',
      );
      expect(result.stats?.timeZone).toBe("Europe/Berlin");
    }
  });

  it("rejects missing, non-string, and whitespace-only input", async () => {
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

  it("returns line and column for malformed code and rejects bad options", async () => {
    const malformed = await toolDefinition.execute({ input: 'const d = new Date(\n"2026-12-17"' });
    expect(malformed.ok).toBe(false);
    if (!malformed.ok) {
      expect(malformed.line).toBe(1);
      expect(malformed.column).toBe(19);
      expect(malformed.error).toContain('Unclosed "("');
    }

    const badZone = await toolDefinition.execute({
      input: "const d = new Date();",
      timeZone: "Mars/Olympus",
    });
    expect(badZone.ok).toBe(false);
    if (!badZone.ok) expect(badZone.error).toContain("Unknown time zone");

    const badAnnotate = await toolDefinition.execute({ input: "new Date()", annotate: "yes" });
    expect(badAnnotate.ok).toBe(false);
    if (!badAnnotate.ok) expect(badAnnotate.field).toBe("annotate");
  });

  it("rejects input over the byte cap", async () => {
    const result = await toolDefinition.execute({
      input: "x".repeat(toolDefinition.maxInputBytes + 1),
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("limit");
  });
});
