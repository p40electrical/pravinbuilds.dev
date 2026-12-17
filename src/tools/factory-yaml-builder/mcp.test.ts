import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { SAMPLE_YAML } from "./logic";
import { toolDefinition } from "./mcp";

describe("factory-yaml-builder MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "factory-yaml-builder")).toEqual([]);
  });

  it("validates the sample factory.yaml", async () => {
    const result = await toolDefinition.execute({ yaml: SAMPLE_YAML });
    expect(result.ok).toBe(true);
    if (result.ok) {
      const data = result.data as { valid: boolean; specVersion: string };
      expect(data.valid).toBe(true);
      expect(data.specVersion).toBe("0.2.0");
      expect(result.stats?.stages).toBe(3);
      expect(result.stats?.gates).toBe(1);
    }
  });

  it("returns findings for an invalid factory.yaml", async () => {
    const result = await toolDefinition.execute({
      yaml: 'schemaVersion: "0.2.0"\nrepositories: []\nworkerDefaults:\n  model: auto\n',
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      const data = result.data as { valid: boolean; findings: Array<{ path: string }> };
      expect(data.valid).toBe(false);
      expect(data.findings.some((finding) => finding.path === "name")).toBe(true);
      expect(result.stats?.warnings).toBeGreaterThan(0);
    }
  });

  it("rejects input over the byte cap before parsing", async () => {
    const result = await toolDefinition.execute({
      yaml: "x".repeat(toolDefinition.maxInputBytes + 1),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain("limit");
      expect(result.field).toBe("yaml");
    }
  });

  it("rejects missing or empty yaml", async () => {
    const missing = await toolDefinition.execute({});
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.field).toBe("yaml");

    const empty = await toolDefinition.execute({ yaml: "   " });
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.field).toBe("yaml");
  });
});
