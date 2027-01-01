import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { toolDefinition } from "./mcp";

describe("apca-contrast-checker MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "apca-contrast-checker")).toEqual([]);
    expect(toolDefinition.exposure).toBe("remote-and-stdio");
  });

  it("checks a dark mode pair through the MCP envelope", async () => {
    const result = await toolDefinition.execute({
      text: "#fafafa",
      background: "#09090b",
      fontSizePx: 16,
      fontWeight: 400,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.analysis).toMatchObject({
        lc: -104.5,
        wcagRatio: 19.06,
        polarity: "light-on-dark",
        textRole: "body",
        passesApcaMin: true,
      });
      expect(result.stats).toMatchObject({ lc: -104.5, wcagRatio: 19.06, batchRows: 0 });
    }
  });

  it("uses font size and weight for the APCA target and audits a batch", async () => {
    const result = await toolDefinition.execute({
      text: "#fafafa",
      background: "#09090b",
      fontSizePx: 32,
      fontWeight: 700,
      batch: "Body | #fafafa | #09090b\nMuted | #a1a1aa | #111113",
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.analysis.textRole).toBe("headline");
      expect(result.data.analysis.apcaMin).toBe(45);
      expect(result.data.batch.rows).toHaveLength(2);
      expect(result.data.batch.rows[1]?.passesLc75).toBe(false);
      expect(result.stats?.batchRows).toBe(2);
    }
  });

  it("rejects missing, malformed, and out-of-range arguments", async () => {
    const missing = await toolDefinition.execute({ text: "#fff" });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.field).toBe("background");

    const badColor = await toolDefinition.execute({ text: "nope", background: "#000" });
    expect(badColor.ok).toBe(false);
    if (!badColor.ok) expect(badColor.field).toBe("text");

    const translucent = await toolDefinition.execute({
      text: "#fff",
      background: "rgba(0,0,0,0.5)",
    });
    expect(translucent.ok).toBe(false);
    if (!translucent.ok) expect(translucent.field).toBe("background");

    const badSize = await toolDefinition.execute({
      text: "#fff",
      background: "#000",
      fontSizePx: 4,
    });
    expect(badSize.ok).toBe(false);
    if (!badSize.ok) expect(badSize.field).toBe("fontSizePx");

    const nonObject = await toolDefinition.execute(null);
    expect(nonObject.ok).toBe(false);
  });

  it("rejects input over the byte cap", async () => {
    const result = await toolDefinition.execute({
      text: "#fff",
      background: "#000",
      batch: "#fff on #000\n".repeat(toolDefinition.maxInputBytes),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("limit");
  });
});
