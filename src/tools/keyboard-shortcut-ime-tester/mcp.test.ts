import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { SAMPLE_SHORTCUTS } from "./logic";
import { toolDefinition } from "./mcp";

interface ParsedPayload {
  ok: boolean;
  counts: { entries: number; parseErrors: number; errors: number; warnings: number };
  findings: { kind: string }[];
  layoutMatrix: { shortcut: string; cells: { layoutId: string; text: string }[] }[];
  aria: { platform: string; html: string }[];
  tanstackSnippet: string;
  report: string;
}

describe("keyboard-shortcut-ime-tester MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "keyboard-shortcut-ime-tester")).toEqual([]);
  });

  it("audits the sample shortcuts across layouts and returns snippets", async () => {
    const result = await toolDefinition.execute({
      shortcuts: SAMPLE_SHORTCUTS,
      platform: "both",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const parsed = JSON.parse(result.data) as ParsedPayload;
    expect(parsed.counts.entries).toBe(6);
    expect(parsed.counts.errors).toBe(0);
    expect(parsed.findings.some((finding) => finding.kind === "wcag-2-1-4")).toBe(true);
    expect(parsed.findings.some((finding) => finding.kind === "altgr-conflict")).toBe(true);
    const undo = parsed.layoutMatrix.find((row) => row.shortcut === "Mod+Z");
    expect(undo?.cells.find((cell) => cell.layoutId === "azerty-fr")?.text).toBe("KeyW → z");
    expect(parsed.aria.map((block) => block.platform)).toEqual(["mac", "windows-linux"]);
    expect(parsed.tanstackSnippet).toContain('hotkey: "Mod+K"');
    expect(parsed.report).toContain("LAYOUT MATRIX");
    expect(result.stats?.parsedShortcuts).toBe(6);
    expect(result.stats?.verdict).toBe("review");
  });

  it("uses a single aria block for a concrete platform and reports errors as data", async () => {
    const mac = await toolDefinition.execute({
      shortcuts: "Mod+K: Open\n? : Help",
      platform: "mac",
    });
    expect(mac.ok).toBe(true);
    if (mac.ok) {
      const parsed = JSON.parse(mac.data) as ParsedPayload;
      expect(parsed.aria).toHaveLength(1);
      expect(parsed.aria[0].platform).toBe("mac");
      expect(parsed.aria[0].html).toContain("Meta+K");
      expect(parsed.findings.some((finding) => finding.kind === "wcag-2-1-4")).toBe(true);
    }
  });

  it("rejects empty, oversized, malformed-only, and out-of-range input", async () => {
    const empty = await toolDefinition.execute({ shortcuts: "   " });
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.field).toBe("shortcuts");

    const oversized = await toolDefinition.execute({
      shortcuts: "a".repeat(toolDefinition.maxInputBytes + 1),
    });
    expect(oversized.ok).toBe(false);
    if (!oversized.ok) expect(oversized.error).toMatch(/limit|at most/);

    const malformed = await toolDefinition.execute({
      shortcuts: "Mod+Shift: Missing key\nCtrl+[Nope]: Bad code",
    });
    expect(malformed.ok).toBe(false);
    if (!malformed.ok) {
      expect(malformed.field).toBe("shortcuts");
      expect(malformed.line).toBe(1);
      expect(malformed.column).toBe(10);
    }

    const badPlatform = await toolDefinition.execute({
      shortcuts: "Mod+K: Open",
      platform: "solaris",
    });
    expect(badPlatform.ok).toBe(false);
    if (!badPlatform.ok) expect(badPlatform.field).toBe("platform");

    const missing = await toolDefinition.execute({});
    expect(missing.ok).toBe(false);

    const nonObject = await toolDefinition.execute(null);
    expect(nonObject.ok).toBe(false);
  });
});
