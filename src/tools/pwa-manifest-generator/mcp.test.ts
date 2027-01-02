import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { SAMPLE_CONFIG } from "./logic";
import { toolDefinition } from "./mcp";

describe("pwa-manifest-generator MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "pwa-manifest-generator")).toEqual([]);
  });

  it("generates the sample bundle", async () => {
    const result = await toolDefinition.execute(SAMPLE_CONFIG);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.ok).toBe(true);
      expect(result.data.bundleText).toContain("/* manifest.webmanifest */");
      expect(result.data.bundleText).toContain("<!-- index.html <head> -->");
      expect(result.data.bundleText).toContain("apple-touch-icon");
      expect(result.stats?.icons).toBe(4);
    }
  });

  it("defaults missing options and returns the manifest output", async () => {
    const result = await toolDefinition.execute({});

    expect(result.ok).toBe(true);
    if (result.ok) {
      const manifest = JSON.parse(result.data.manifestJson);
      expect(manifest.name).toBe("Acme Notes");
      expect(manifest.display).toBe("standalone");
      expect(manifest.icons).toHaveLength(3);
      expect(result.data.output).toBe(result.data.manifestJson);
    }
  });

  it("returns field-level failures for bad options", async () => {
    const badStart = await toolDefinition.execute({ startUrl: "/app/", scope: "/other/" });
    expect(badStart.ok).toBe(false);
    if (!badStart.ok) expect(badStart.field).toBe("startUrl");

    const badColor = await toolDefinition.execute({ themeColor: "teal" });
    expect(badColor.ok).toBe(false);
    if (!badColor.ok) expect(badColor.field).toBe("themeColor");

    const badEnum = await toolDefinition.execute({ display: "kiosk" });
    expect(badEnum.ok).toBe(false);
    if (!badEnum.ok) expect(badEnum.field).toBe("display");
  });

  it("rejects input over the byte cap", async () => {
    const result = await toolDefinition.execute({
      description: `x`.repeat(toolDefinition.maxInputBytes + 1),
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("limit");
  });
});
