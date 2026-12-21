import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { toolDefinition } from "./mcp";

describe("mistral-5-gpu-cost-license-calculator MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(
      validateMcpToolDefinition(toolDefinition, "mistral-5-gpu-cost-license-calculator"),
    ).toEqual([]);
  });

  it("sizes Flash on 4x H200 by default and flags the $1B revenue trigger", async () => {
    const result = await toolDefinition.execute({});

    expect(result.ok).toBe(true);
    if (result.ok) {
      const data = result.data as {
        deployment: { gpu: { id: string }; serveCommand: string; kvHeadroomGiB: number };
        license: { status: string };
        reportText: string;
      };
      expect(data.deployment.gpu.id).toBe("flash-4xh200");
      expect(data.deployment.serveCommand).toContain("--tensor-parallel-size 4");
      expect(data.deployment.kvHeadroomGiB).toBeCloseTo(266.6, 4);
      expect(data.license.status).toBe("commercial-license-required");
      expect(result.stats?.gpuCount).toBe(4);
    }
  });

  it("allows Nano for a sub-$1B internal product and rejects a mismatched GPU", async () => {
    const allowed = await toolDefinition.execute({
      model: "nano",
      gpu: "nano-1xh200",
      revenueUsd: 100_000_000,
    });
    expect(allowed.ok).toBe(true);
    if (allowed.ok) {
      const data = allowed.data as { license: { status: string } };
      expect(data.license.status).toBe("open-license-ok");
    }

    const mismatch = await toolDefinition.execute({ model: "nano", gpu: "flash-2xb200" });
    expect(mismatch.ok).toBe(false);
    if (!mismatch.ok) expect(mismatch.field).toBe("gpu");
  });

  it("rejects bad arguments and non-object input", async () => {
    const nonObject = await toolDefinition.execute(null);
    expect(nonObject.ok).toBe(false);

    const badTokens = await toolDefinition.execute({ inputTokens: 900_000, outputTokens: 200_000 });
    expect(badTokens.ok).toBe(false);
    if (!badTokens.ok) expect(badTokens.error).toContain("1M-token window");

    const badRevenue = await toolDefinition.execute({ revenueUsd: "one billion" });
    expect(badRevenue.ok).toBe(false);
    if (!badRevenue.ok) expect(badRevenue.field).toBe("revenueUsd");
  });
});
