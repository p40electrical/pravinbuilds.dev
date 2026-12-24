import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { toolDefinition } from "./mcp";

describe("openrouter-tee-zdr-config-generator MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(
      validateMcpToolDefinition(toolDefinition, "openrouter-tee-zdr-config-generator"),
    ).toEqual([]);
  });

  it("rewrites a slug with the default :tee and ZDR options", async () => {
    const result = await toolDefinition.execute({
      input: "deepseek/deepseek-v4.1-flash-1017",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const payload = JSON.parse(result.data);
    expect(payload.verdict).toBe("tee-supported");
    expect(payload.teeApplied).toBe(true);
    expect(payload.model).toBe("deepseek/deepseek-v4.1-flash-1017:tee");
    expect(payload.providers).toEqual(["NEAR AI"]);
    expect(payload.request.provider).toEqual({ zdr: true });
    expect(payload.catalog).toEqual({ teeModels: 16, teeAliases: 5 });
    expect(payload.report).toContain("OpenRouter :tee / ZDR configuration");
    expect(result.stats).toMatchObject({
      verdict: "tee-supported",
      teeApplied: true,
      providers: 1,
      teeModels: 16,
      teeAliases: 5,
    });
  });

  it("supports provider style and flags unsupported :tee slugs", async () => {
    const providerStyle = await toolDefinition.execute({
      input: "google/gemma-4-31b-it:tee",
      style: "provider",
      zdr: false,
    });
    expect(providerStyle.ok).toBe(true);
    if (providerStyle.ok) {
      const payload = JSON.parse(providerStyle.data);
      expect(payload.model).toBe("google/gemma-4-31b-it");
      expect(payload.request.provider).toEqual({ tee: true });
      expect(payload.providers).toEqual(["Chutes", "Cohere", "Tinfoil"]);
    }

    const unsupported = await toolDefinition.execute({ input: "acme/model:tee", zdr: false });
    expect(unsupported.ok).toBe(true);
    if (unsupported.ok) {
      const payload = JSON.parse(unsupported.data);
      expect(payload.verdict).toBe("unlisted-tee");
      expect(payload.teeApplied).toBe(false);
      expect(payload.errors[0].code).toBe("unlisted_tee_404");
      expect(payload.request.model).toBe("acme/model");
      expect(payload.request.provider).toBeUndefined();
    }
  });

  it("rejects missing, malformed, and oversized input", async () => {
    const missing = await toolDefinition.execute({});
    expect(missing.ok).toBe(false);

    const malformed = await toolDefinition.execute({ input: '{"model": ' });
    expect(malformed.ok).toBe(false);
    if (!malformed.ok) expect(malformed.code).toBe("invalid_input");

    const tooLarge = await toolDefinition.execute({
      input: "x".repeat(toolDefinition.maxInputBytes + 1),
    });
    expect(tooLarge.ok).toBe(false);
    if (!tooLarge.ok) expect(tooLarge.error).toContain("limit");
  });
});
