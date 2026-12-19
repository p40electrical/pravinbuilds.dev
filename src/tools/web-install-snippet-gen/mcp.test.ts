import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { SAMPLE_CONFIG } from "./logic";
import { toolDefinition } from "./mcp";

describe("web-install-snippet-gen MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "web-install-snippet-gen")).toEqual([]);
  });

  it("generates the sample target-app snippet", async () => {
    const result = await toolDefinition.execute(SAMPLE_CONFIG);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.ok).toBe(true);
      expect(result.data.snippet).toContain("await navigator.install({");
      expect(result.data.snippet).toContain("manifestId:");
      expect(result.data.summary.usesHelpLink).toBe(true);
      expect(result.stats?.fallback).toBe("Help link when unsupported");
    }
  });

  it("defaults the fallback by mode when it is omitted", async () => {
    const current = await toolDefinition.execute({});
    expect(current.ok).toBe(true);
    if (current.ok) {
      expect(current.data.fallbackLabel).toContain("beforeinstallprompt");
    }

    const target = await toolDefinition.execute({
      mode: "target",
      manifestUrl: "https://app.example/manifest.webmanifest",
      manifestId: "https://app.example/",
    });
    expect(target.ok).toBe(true);
    if (target.ok) {
      expect(target.data.fallbackLabel).toBe("Hidden when unsupported");
      expect(target.data.warnings.some((issue) => issue.field === "manifestId")).toBe(false);
    }
  });

  it("returns actionable failures for bad config", async () => {
    const badEnum = await toolDefinition.execute({ outputFormat: "markdown" });
    expect(badEnum.ok).toBe(false);
    if (!badEnum.ok) expect(badEnum.field).toBe("outputFormat");

    const badFallback = await toolDefinition.execute({ fallback: "prompt" });
    expect(badFallback.ok).toBe(false);
    if (!badFallback.ok) expect(badFallback.field).toBe("fallback");

    const missingManifest = await toolDefinition.execute({ mode: "target" });
    expect(missingManifest.ok).toBe(false);
    if (!missingManifest.ok) expect(missingManifest.field).toBe("manifestUrl");

    const badHelp = await toolDefinition.execute({
      mode: "target",
      manifestUrl: "https://app.example/manifest.webmanifest",
      fallback: "help-link",
    });
    expect(badHelp.ok).toBe(false);
    if (!badHelp.ok) expect(badHelp.field).toBe("helpUrl");
  });

  it("rejects input over the byte cap", async () => {
    const result = await toolDefinition.execute({
      manifestUrl: `https://app.example/${"x".repeat(toolDefinition.maxInputBytes)}`,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("limit");
  });
});
