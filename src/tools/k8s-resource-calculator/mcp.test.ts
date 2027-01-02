import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { toolDefinition } from "./mcp";

describe("k8s-resource-calculator MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "k8s-resource-calculator")).toEqual([]);
  });

  it("analyzes a manifest through the adapter", async () => {
    const manifest = `apiVersion: v1
kind: Pod
metadata:
  name: web
spec:
  containers:
    - name: app
      resources:
        requests:
          cpu: 250m
          memory: 512Mi
        limits:
          cpu: 500m
          memory: 1Gi
`;
    const result = await toolDefinition.execute({ mode: "manifest", manifest });
    expect(result.ok).toBe(true);
    if (result.ok) {
      const payload = JSON.parse(result.data) as {
        manifest: { qos: string; effective: { cpuRequestMillis: number; memRequestBytes: number } };
      };
      expect(payload.manifest.qos).toBe("Burstable");
      expect(payload.manifest.effective.cpuRequestMillis).toBe(250);
      expect(payload.manifest.effective.memRequestBytes).toBe(536_870_912);
    }
  });

  it("converts quantities through the adapter", async () => {
    const result = await toolDefinition.execute({
      mode: "quantity",
      quantities: "cpu: 0.25\nmemory: 2Gi",
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      const payload = JSON.parse(result.data) as { rows: { canonical: string }[] };
      expect(payload.rows.map((row) => row.canonical)).toEqual(["250m", "2Gi"]);
    }
  });

  it("returns line details for memory: 512m", async () => {
    const result = await toolDefinition.execute({
      mode: "quantity",
      quantities: "cpu: 250m\nmemory: 512m",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.line).toBe(2);
      expect(result.error).toContain("millibytes");
    }
  });

  it("rejects input over the byte cap before parsing", async () => {
    const result = await toolDefinition.execute({
      mode: "manifest",
      manifest: `# ${"x".repeat(99_000)}`,
      quantities: `cpu: 250m # ${"y".repeat(40_000)}`,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("limit");
  });
});
