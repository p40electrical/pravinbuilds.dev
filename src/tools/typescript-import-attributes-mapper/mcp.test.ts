import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { MAX_MAPPERS_CHARS } from "./logic";
import { toolDefinition } from "./mcp";

describe("typescript-import-attributes-mapper MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(
      validateMcpToolDefinition(toolDefinition, "typescript-import-attributes-mapper"),
    ).toEqual([]);
  });

  it("generates the browser preset by default", async () => {
    const result = await toolDefinition.execute({});

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const payload = JSON.parse(result.data);
    expect(payload.ok).toBe(true);
    expect(payload.declarations.content).toContain('declare module "*" with { type: "css" }');
    expect(payload.declarations.content).toContain('declare module "*" with { type: "bytes" }');
    expect(payload.tsconfig.contentMappers).toBeUndefined();
    expect(payload.tsconfig.compilerOptions.lib).toEqual(["es2022", "dom", "dom.iterable"]);
    expect(payload.commands).toContain("npx tsc --noEmit");
    expect(payload.commands).not.toContain("--runExternalCode");
    expect(payload.warnings.length).toBeGreaterThan(0);
    expect(result.stats).toMatchObject({
      declarations: 3,
      mappers: 0,
      preset: "browser",
      usesRunExternalCode: false,
    });
  });

  it("overrides the Vue preset with custom mappers and returns structured data", async () => {
    const result = await toolDefinition.execute({
      preset: "vue",
      attributes: ["text"],
      sourceImports: true,
      contentMappers: ['@vue/content-mapper .vue {"target":3.5}', "ember-content-mapper .gts"].join(
        "\n",
      ),
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const payload = JSON.parse(result.data);
    expect(payload.declarations.content).toContain('with { type: "text" }');
    expect(payload.declarations.content).not.toContain("CSSStyleSheet");
    expect(payload.tsconfig.contentMappers).toEqual([
      { package: "@vue/content-mapper", extensions: [".vue"], options: { target: 3.5 } },
      { package: "ember-content-mapper", extensions: [".gts"] },
    ]);
    expect(payload.tsconfig.compilerOptions.rewriteRelativeImportExtensions).toBe(true);
    expect(payload.tsconfig.compilerOptions.lib).toContain("esnext.modulesource");
    expect(payload.commands).toContain("npx tsc --noEmit --runExternalCode");
    expect(payload.sourceExample).toContain("import.source");
    expect(result.stats).toMatchObject({
      declarations: 1,
      mappers: 2,
      usesRunExternalCode: true,
    });
  });

  it("returns line and column for malformed mapper lines", async () => {
    const result = await toolDefinition.execute({
      preset: "vue",
      contentMappers: '@vue/content-mapper .vue\ncss-modules-content-mapper .module.css {"x":}',
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.field).toBe("mappers");
    expect(result.line).toBe(2);
    expect(result.column).toBe(45);
    expect(result.error).toContain("Line 2, column 45:");
    expect(result.error).toContain("Invalid options JSON");
  });

  it("rejects invalid attributes, bad enums, and empty configuration", async () => {
    const badAttribute = await toolDefinition.execute({ attributes: ["html"] });
    expect(badAttribute.ok).toBe(false);
    if (!badAttribute.ok) expect(badAttribute.field).toBe("attributes");

    const badPreset = await toolDefinition.execute({ preset: "svelte" });
    expect(badPreset.ok).toBe(false);
    if (!badPreset.ok) expect(badPreset.field).toBe("preset");

    const cssNoDom = await toolDefinition.execute({
      preset: "browser",
      attributes: ["css"],
      domLib: false,
      contentMappers: "",
    });
    expect(cssNoDom.ok).toBe(false);
    if (!cssNoDom.ok) {
      expect(cssNoDom.field).toBe("domLib");
      expect(cssNoDom.error).toContain("CSSStyleSheet");
    }

    const empty = await toolDefinition.execute({
      preset: "browser",
      attributes: [],
      sourceImports: false,
      contentMappers: "",
    });
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.code).toBe("nothing_selected");
  });

  it("blocks mapper input over the character and byte limits", async () => {
    const tooLong = await toolDefinition.execute({
      contentMappers: "x".repeat(MAX_MAPPERS_CHARS + 1),
    });
    expect(tooLong.ok).toBe(false);
    if (!tooLong.ok) expect(tooLong.field).toBe("contentMappers");

    const tooLargeBytes = await toolDefinition.execute({
      preset: "vue",
      contentMappers: `${'@vue/content-mapper .vue {"label":"'}${"中".repeat(2800)}"}`,
      attributes: [],
    });
    expect(tooLargeBytes.ok).toBe(false);
    if (!tooLargeBytes.ok) {
      expect(tooLargeBytes.code).toBe("input_too_large");
      expect(tooLargeBytes.field).toBe("contentMappers");
    }
  });
});
