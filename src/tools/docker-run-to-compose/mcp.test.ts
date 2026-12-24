import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { SAMPLE_INPUT } from "./logic";
import { toolDefinition } from "./mcp";

describe("docker-run-to-compose MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "docker-run-to-compose")).toEqual([]);
  });

  it("returns YAML and notes from the sample commands", async () => {
    const result = await toolDefinition.execute({ command: SAMPLE_INPUT });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const data = result.data as { yaml: string; notes: string[] };
    expect(data.yaml).toContain("services:");
    expect(data.yaml).toContain("  inventory-api:");
    expect(data.yaml).not.toContain("version:");
    expect(data.notes.length).toBeGreaterThan(0);
    expect(result.stats?.services).toBe(2);
  });

  it("honors includeVersion and longVolumes options", async () => {
    const result = await toolDefinition.execute({
      command: "docker run -v ./data:/data nginx:1.27",
      includeVersion: true,
      longVolumes: true,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const data = result.data as { yaml: string };
    expect(data.yaml).toContain('version: "3.8"');
    expect(data.yaml).toContain('type: "bind"');
  });

  it("reports parse errors and rejects oversized or malformed input", async () => {
    const parseError = await toolDefinition.execute({ command: "docker run -p nope nginx" });
    expect(parseError.ok).toBe(false);
    if (!parseError.ok) {
      expect(parseError.field).toBe("command");
      expect(parseError.line).toBe(1);
      expect(parseError.error).toContain("Invalid -p value");
    }

    const oversized = await toolDefinition.execute({
      command: "x".repeat(toolDefinition.maxInputBytes + 1),
    });
    expect(oversized.ok).toBe(false);
    if (!oversized.ok) expect(oversized.error).toContain("limit");

    const wrongType = await toolDefinition.execute({ command: 42 });
    expect(wrongType.ok).toBe(false);
    if (!wrongType.ok) expect(wrongType.field).toBe("command");
  });
});
