import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { SAMPLE_MANIFEST, SAMPLE_OPTIONS, SAMPLE_TARGET_MANIFEST } from "./logic";
import { toolDefinition } from "./mcp";

describe("kubernetes-pod-resize-linter MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "kubernetes-pod-resize-linter")).toEqual([]);
  });

  it("returns findings, report, scripts, patch JSON, and stats for the sample", async () => {
    const result = await toolDefinition.execute({
      manifest: SAMPLE_MANIFEST,
      targetManifest: SAMPLE_TARGET_MANIFEST,
      swapBehavior: SAMPLE_OPTIONS.swapBehavior,
      cpuManagerPolicy: SAMPLE_OPTIONS.cpuManagerPolicy,
      exclusiveCpusGate: SAMPLE_OPTIONS.exclusiveCpusGate,
      podLevelResourceManagersGate: SAMPLE_OPTIONS.podLevelResourceManagersGate,
      fullPcpusOnly: SAMPLE_OPTIONS.fullPcpusOnly,
      cpusPerPhysicalCore: SAMPLE_OPTIONS.cpusPerPhysicalCore,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      const parsed = JSON.parse(result.data) as {
        manifest: { kind: string; qos: string; podLevelResources: boolean };
        target: { qos: string; swapEligible: boolean };
        findings: { code: string; severity: string }[];
        patch: { spec: { resources: { limits: { cpu: string } } } };
        patchJsonText: string;
        scriptText: string;
        reportText: string;
        stats: { blocked: boolean; errors: number; changesDetected: boolean };
      };
      expect(parsed.manifest.kind).toBe("Deployment");
      expect(parsed.manifest.qos).toBe("Guaranteed");
      expect(parsed.manifest.podLevelResources).toBe(true);
      expect(parsed.target.qos).toBe("Burstable");
      expect(parsed.target.swapEligible).toBe(true);
      expect(parsed.findings.some((f) => f.code === "qos-class-change")).toBe(true);
      expect(parsed.findings.some((f) => f.code === "exclusive-cpu-pod-level-integer")).toBe(true);
      expect(parsed.patch.spec.resources.limits.cpu).toBe("3");
      expect(parsed.scriptText).toContain("exit 1");
      expect(parsed.reportText).toContain("Verdict: BLOCKED");
      expect(parsed.stats.blocked).toBe(true);
      expect(parsed.stats.changesDetected).toBe(true);
      expect(result.stats?.blocked).toBe(true);
      expect(result.stats?.qos).toBe("Guaranteed");
    }
  });

  it("supports lint-only input and rejects missing or malformed arguments", async () => {
    const lintOnly = await toolDefinition.execute({ manifest: SAMPLE_MANIFEST });
    expect(lintOnly.ok).toBe(true);
    if (lintOnly.ok) {
      const parsed = JSON.parse(lintOnly.data) as {
        target: null;
        stats: { targetProvided: boolean; blocked: boolean };
      };
      expect(parsed.target).toBeNull();
      expect(parsed.stats.targetProvided).toBe(false);
      expect(parsed.stats.blocked).toBe(false);
      expect(lintOnly.stats?.targetProvided).toBe(false);
    }

    const missing = await toolDefinition.execute({});
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      expect(missing.field).toBe("manifest");
      expect(missing.error).toContain("required");
    }

    const badEnum = await toolDefinition.execute({
      manifest: SAMPLE_MANIFEST,
      swapBehavior: "UnlimitedSwap",
    });
    expect(badEnum.ok).toBe(false);
    if (!badEnum.ok) expect(badEnum.field).toBe("swapBehavior");

    const nonObject = await toolDefinition.execute(null);
    expect(nonObject.ok).toBe(false);
    if (!nonObject.ok) expect(nonObject.error).toContain("JSON object");
  });

  it("rejects malformed YAML with line and field, and oversized combined input", async () => {
    const malformed = await toolDefinition.execute({
      manifest:
        "apiVersion: v1\nkind: Pod\nmetadata:\n  name: demo\nspec:\n  containers:\n\t- name: app\n",
    });
    expect(malformed.ok).toBe(false);
    if (!malformed.ok) {
      expect(malformed.field).toBe("manifest");
      expect(malformed.error).toContain("Tabs cannot indent");
      expect(malformed.line).toBe(7);
    }

    const tooLarge = await toolDefinition.execute({
      manifest: "x".repeat(70_000),
      targetManifest: "y".repeat(70_000),
    });
    expect(tooLarge.ok).toBe(false);
    if (!tooLarge.ok) expect(tooLarge.error).toContain("limit");
  });
});
