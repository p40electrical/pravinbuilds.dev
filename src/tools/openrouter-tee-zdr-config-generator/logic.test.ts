import { describe, expect, it } from "vitest";
import {
  ALL_TEE_MODELS,
  analyzeSlug,
  DEFAULT_OPTIONS,
  generateConfig,
  getTeeModel,
  MAX_INPUT_CHARS,
  SAMPLE_INPUT,
  TEE_ALIASES,
  TEE_MODELS,
} from "./logic";

describe("openrouter-tee-zdr-config-generator logic", () => {
  it("lists exactly 16 TEE models and 5 latest aliases with unique slugs", () => {
    expect(TEE_MODELS).toHaveLength(16);
    expect(TEE_ALIASES).toHaveLength(5);
    expect(ALL_TEE_MODELS).toHaveLength(21);
    const slugs = new Set(ALL_TEE_MODELS.map((model) => model.slug));
    expect(slugs.size).toBe(21);
    for (const model of ALL_TEE_MODELS) expect(model.slug.endsWith(":tee")).toBe(true);

    expect(getTeeModel("deepseek/deepseek-v4.1-flash-1017")?.providers).toEqual(["NEAR AI"]);
    expect(getTeeModel("deepseek/deepseek-v4.1-flash-1214:tee")?.providers).toEqual([
      "Chutes",
      "Tinfoil",
    ]);
    expect(getTeeModel("google/gemma-4-31b-it:tee")?.providers).toEqual([
      "Chutes",
      "Cohere",
      "Tinfoil",
    ]);
    expect(getTeeModel("~moonshotai/kimi-pro-latest:tee")?.alias).toBe(true);
  });

  it("rewrites a supported model slug with the :tee suffix and ZDR", () => {
    const result = generateConfig("deepseek/deepseek-v4.1-flash-1214", DEFAULT_OPTIONS);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.verdict).toBe("tee-supported");
    expect(result.teeApplied).toBe(true);
    expect(result.model).toBe("deepseek/deepseek-v4.1-flash-1214:tee");
    expect(result.providers).toEqual(["Chutes", "Tinfoil"]);
    expect(result.request).toMatchObject({
      model: "deepseek/deepseek-v4.1-flash-1214:tee",
      provider: { zdr: true },
    });
    expect(result.requestJson).toContain('"model": "deepseek/deepseek-v4.1-flash-1214:tee"');
    expect(result.requestJson).toContain('"zdr": true');
    expect(result.curl).toContain("https://openrouter.ai/api/v1/chat/completions");
    expect(result.curl).toContain("$OPENROUTER_API_KEY");
    expect(result.typescript).toContain("fetch(");
    expect(result.python).toContain('extra_body={"provider": {"zdr": True}}');
    expect(result.errors).toEqual([]);
    expect(result.report).toContain("=== 1. Model check ===");
    expect(result.report).toContain("=== 2. Rewritten request JSON ===");
    expect(result.report).toContain("=== 8. ZDR provider tiers (effective December 24, 2026) ===");
    expect(result.report).toContain("not end-to-end encryption from your device");
    expect(result.stats).toMatchObject({ providers: 2, errors: 0, teeModels: 16, teeAliases: 5 });
  });

  it("supports provider.tee: true style, aliases, and keeps existing request fields", () => {
    const json = JSON.stringify(
      {
        model: "Z-AI/GLM-5.3-FLASH:tee",
        messages: [{ role: "user", content: "नमस्ते café" }],
        temperature: 0.2,
        provider: { order: ["Chutes"], tee: false },
      },
      null,
      2,
    );
    const result = generateConfig(json, { style: "provider", zdr: false });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.model).toBe("z-ai/glm-5.3-flash");
    expect(result.request).toEqual({
      model: "z-ai/glm-5.3-flash",
      messages: [{ role: "user", content: "नमस्ते café" }],
      temperature: 0.2,
      provider: { order: ["Chutes"], tee: true },
    });
    expect(result.errors).toEqual([]);
    expect(result.issues.some((issue) => issue.code === "provider_tee_removed")).toBe(false);

    const alias = generateConfig("~deepseek/deepseek-flash-latest:tee", {
      style: "provider",
      zdr: true,
    });
    expect(alias.ok).toBe(true);
    if (!alias.ok) return;
    expect(alias.verdict).toBe("tee-alias");
    expect(alias.request).toMatchObject({
      model: "~deepseek/deepseek-flash-latest",
      provider: { tee: true, zdr: true },
    });
    expect(alias.infos.some((issue) => issue.code === "alias_resolution")).toBe(true);
  });

  it("flags unsupported :tee slugs with HTTP 404 and removes the failing flags", () => {
    const result = generateConfig("acme/not-a-tee-model:tee", DEFAULT_OPTIONS);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.verdict).toBe("unlisted-tee");
    expect(result.teeApplied).toBe(false);
    expect(result.model).toBe("acme/not-a-tee-model");
    expect(result.request).toMatchObject({
      model: "acme/not-a-tee-model",
      provider: { zdr: true },
    });
    expect(JSON.stringify(result.request)).not.toContain(":tee");
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toMatchObject({ code: "unlisted_tee_404" });
    expect(result.errors[0]?.message).toContain("HTTP 404");
    expect(result.report).toContain("Unsupported :tee model (HTTP 404, fail closed)");
    expect(result.warnings.some((issue) => issue.code === "tee_suffix_removed_404")).toBe(true);
  });

  it("emits a ZDR fallback for models with no TEE endpoint and drops provider.tee", () => {
    const result = generateConfig(
      JSON.stringify({
        model: "openai/gpt-5",
        messages: [{ role: "user", content: "hi" }],
        provider: { tee: true },
      }),
      { style: "provider", zdr: true },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.verdict).toBe("not-tee-capable");
    expect(result.request).toEqual({
      model: "openai/gpt-5",
      messages: [{ role: "user", content: "hi" }],
      provider: { zdr: true },
    });
    expect(result.errors[0]).toMatchObject({ code: "no_tee_endpoint" });
    expect(result.warnings.some((issue) => issue.code === "provider_tee_removed_404")).toBe(true);
    expect(result.issues.every((issue) => issue.code !== "alias_resolution")).toBe(true);
  });

  it("warns on variant conflicts and keeps existing ZDR when the toggle is off", () => {
    const analysis = analyzeSlug("z-ai/glm-5.3:nitro");
    expect(analysis.verdict).toBe("tee-supported");
    expect(analysis.issues.some((issue) => issue.code === "variant_conflict")).toBe(true);

    const result = generateConfig(
      JSON.stringify({ model: "z-ai/glm-5.3", provider: { zdr: true, tee: true } }),
      { style: "suffix", zdr: false },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.request).toEqual({
      model: "z-ai/glm-5.3:tee",
      provider: { zdr: true },
    });
    expect(result.infos.some((issue) => issue.code === "existing_zdr_kept")).toBe(true);
    expect(result.infos.some((issue) => issue.code === "provider_tee_removed")).toBe(true);
  });

  it("rewrites SDK snippets in place with line and column issues for every model literal", () => {
    const result = generateConfig(SAMPLE_INPUT, { style: "suffix", zdr: true });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.inputKind).toBe("snippet");
    expect(result.codeDiff).toContain('model: "deepseek/deepseek-v4.1-flash-1214:tee"');
    expect(result.codeDiff).toContain('baseURL: "https://openrouter.ai/api/v1"');
    expect(result.codeDiff).not.toContain("1214:tee:tee");

    const multi = [
      'const url = "react-dom/server";',
      'const a = { model: "z-ai/glm-5.1" };',
      'const b = { model: "acme/missing:tee" };',
    ].join("\n");
    const rewritten = generateConfig(multi, DEFAULT_OPTIONS);
    expect(rewritten.ok).toBe(true);
    if (!rewritten.ok) return;
    expect(rewritten.codeDiff).toContain('"react-dom/server"');
    expect(rewritten.codeDiff).toContain('model: "z-ai/glm-5.1:tee"');
    expect(rewritten.codeDiff).toContain('model: "acme/missing"');
    const error = rewritten.errors.find((issue) => issue.code === "unlisted_tee_404");
    expect(error).toMatchObject({ line: 3, column: 21 });

    const providerStyle = generateConfig(SAMPLE_INPUT, { style: "provider", zdr: false });
    expect(providerStyle.ok).toBe(true);
    if (!providerStyle.ok) return;
    expect(providerStyle.codeDiff).toContain(":tee");
    expect(providerStyle.model).toBe("deepseek/deepseek-v4.1-flash-1214");
    expect(providerStyle.infos.some((issue) => issue.code === "snippet_uses_suffix")).toBe(true);
  });

  it("rejects empty, malformed, oversized, and modelless input with positions", () => {
    const empty = generateConfig("   \n ", DEFAULT_OPTIONS);
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.error).toContain("Paste a model slug");

    const malformed = generateConfig(
      '{\n  "model": "z-ai/glm-5.3",\n  "messages": [\n}',
      DEFAULT_OPTIONS,
    );
    expect(malformed.ok).toBe(false);
    if (!malformed.ok) {
      expect(malformed.error).toContain("Invalid request JSON");
      expect(malformed.line).toBeGreaterThan(0);
      expect(malformed.column).toBeGreaterThan(0);
    }

    const missingModel = generateConfig('{\n  "messages": []\n}', DEFAULT_OPTIONS);
    expect(missingModel.ok).toBe(false);
    if (!missingModel.ok) {
      expect(missingModel.error).toContain('"model" string');
      expect(missingModel.line).toBeGreaterThan(0);
    }

    const oversized = generateConfig("x".repeat(MAX_INPUT_CHARS + 1), DEFAULT_OPTIONS);
    expect(oversized.ok).toBe(false);
    if (!oversized.ok) expect(oversized.error).toContain("limit");

    const noSlug = generateConfig("just some text without a model", DEFAULT_OPTIONS);
    expect(noSlug.ok).toBe(false);
    if (!noSlug.ok) expect(noSlug.error).toContain("No OpenRouter model slug");

    const jsonArray = generateConfig("[1, 2, 3]", DEFAULT_OPTIONS);
    expect(jsonArray.ok).toBe(false);
  });

  it("preserves Unicode payloads and handles provider fields that are not objects", () => {
    const result = generateConfig(
      JSON.stringify({
        model: "qwen/qwen4-35b-a3b",
        messages: [{ role: "user", content: "こんにちは 🌍 — résumé" }],
        provider: "invalid",
      }),
      { style: "suffix", zdr: true },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.model).toBe("qwen/qwen4-35b-a3b:tee");
    expect(JSON.stringify(result.request.messages)).toContain("こんにちは 🌍 — résumé");
    expect(result.request.provider).toEqual({ zdr: true });
    expect(result.warnings.some((issue) => issue.code === "provider_not_object")).toBe(true);
    expect(result.typescript).toContain("こんにちは");
    expect(result.python).toContain("こんにちは");
  });
});
