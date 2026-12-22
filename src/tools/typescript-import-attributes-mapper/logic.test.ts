import { describe, expect, it } from "vitest";
import {
  appendMapper,
  applyPreset,
  buildLib,
  type GeneratorConfig,
  generateBundle,
  KNOWN_MAPPERS,
  knownMapperLine,
  MAX_MAPPER_LINES,
  MAX_MAPPERS_CHARS,
  parseContentMappers,
  SAMPLE_CONFIG,
} from "./logic";

describe("typescript-import-attributes-mapper logic", () => {
  it("generates browser import-attribute declarations, tsconfig, and commands", () => {
    const result = generateBundle(applyPreset("browser"));

    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.declarationsText).toContain('declare module "*" with { type: "css" }');
    expect(result.declarationsText).toContain("const content: CSSStyleSheet;");
    expect(result.declarationsText).toContain('declare module "*" with { type: "text" }');
    expect(result.declarationsText).toContain("const content: string;");
    expect(result.declarationsText).toContain('declare module "*" with { type: "bytes" }');
    expect(result.declarationsText).toContain("const content: Uint8Array;");
    expect(result.declarationsText).not.toMatch(/^(?:import|export)\s/m);

    const tsconfig = JSON.parse(result.tsconfigText);
    expect(tsconfig.compilerOptions).toMatchObject({
      target: "es2022",
      module: "esnext",
      moduleResolution: "bundler",
      lib: ["es2022", "dom", "dom.iterable"],
      strict: true,
      noEmit: true,
    });
    expect(tsconfig.include).toEqual(["src"]);
    expect(tsconfig.contentMappers).toBeUndefined();
    expect(tsconfig.compilerOptions.contentMappers).toBeUndefined();

    expect(result.commandsText).toContain("npx tsc --noEmit");
    expect(result.commandsText).not.toContain("--runExternalCode");
    expect(result.sourceExampleText).toBe("");
    expect(result.warnings.some((issue) => issue.code === "library_package")).toBe(true);
    expect(result.warnings.some((issue) => issue.code === "css_modules_behavior")).toBe(true);
    expect(result.stats).toMatchObject({ declarations: 3, mappers: 0, errors: 0 });
    expect(result.report).toContain("// 1. src/import-attributes.d.ts");
    expect(result.report).toContain("// 2. tsconfig.json");
    expect(result.report).toContain("// 3. tsc commands");
  });

  it("generates a Vue content mapper with top-level contentMappers and --runExternalCode", () => {
    const result = generateBundle(applyPreset("vue"));

    expect(result.ok).toBe(true);
    expect(result.declarationsText).toBe("");
    const tsconfig = JSON.parse(result.tsconfigText);
    expect(tsconfig.contentMappers).toEqual([
      { package: "@vue/content-mapper", extensions: [".vue"], options: { target: 3.5 } },
    ]);
    expect(tsconfig.compilerOptions.contentMappers).toBeUndefined();
    expect(tsconfig.compilerOptions.rewriteRelativeImportExtensions).toBeUndefined();
    expect(tsconfig.compilerOptions.lib).toEqual(["es2022", "dom", "dom.iterable"]);
    expect(result.commandsText).toContain("npx tsc --noEmit --runExternalCode");
    expect(result.commandsText).toContain("--watch --runExternalCode");
    expect(result.commandsText).toContain("TS_CONTENT_MAPPER_DEBUG=1");
    expect(result.warnings.some((issue) => issue.code === "run_external_code")).toBe(true);
    expect(result.warnings.some((issue) => issue.code === "mapper_process_security")).toBe(true);
    expect(result.mappers).toHaveLength(1);
    expect(result.mappers[0]?.line).toBe(1);
  });

  it("generates a Wasm preset with esnext lib, bytes declaration, and source-phase notes", () => {
    const result = generateBundle(applyPreset("wasm"));

    expect(result.ok).toBe(true);
    expect(result.declarationsText).toContain('declare module "*" with { type: "bytes" }');
    expect(result.declarationsText).not.toContain("CSSStyleSheet");
    const tsconfig = JSON.parse(result.tsconfigText);
    expect(tsconfig.compilerOptions).toMatchObject({
      target: "esnext",
      module: "esnext",
      moduleResolution: "bundler",
      lib: ["esnext"],
    });
    expect(result.sourceExampleText).toContain("AbstractModuleSource");
    expect(result.sourceExampleText).toContain("import.source");
    expect(result.commandsText).not.toContain("--runExternalCode");
    expect(result.warnings.some((issue) => issue.code === "source_phase_imports")).toBe(true);
    expect(result.warnings.some((issue) => issue.code === "wasm_tsc_runtime")).toBe(true);
    expect(result.report).toContain("Source-phase import example");
  });

  it("adds esnext.modulesource and chooses moduleResolution from module", () => {
    const config: GeneratorConfig = {
      ...applyPreset("browser"),
      sourceImports: true,
      module: "preserve",
    };
    expect(buildLib(config)).toEqual(["es2022", "dom", "dom.iterable", "esnext.modulesource"]);
    expect(buildLib({ ...config, target: "esnext" })).toEqual(["esnext", "dom", "dom.iterable"]);
    expect(buildLib({ ...config, target: "es2022", domLib: false })).toEqual([
      "es2022",
      "esnext.modulesource",
    ]);

    const preserve = JSON.parse(generateBundle(config).tsconfigText);
    expect(preserve.compilerOptions.moduleResolution).toBe("bundler");

    const nodenext = JSON.parse(generateBundle({ ...config, module: "nodenext" }).tsconfigText);
    expect(nodenext.compilerOptions.moduleResolution).toBe("nodenext");
  });

  it("auto-enables rewriteRelativeImportExtensions for Ember and omits empty options", () => {
    const config: GeneratorConfig = {
      preset: "vue",
      attributes: { css: false, text: false, bytes: false },
      sourceImports: false,
      domLib: true,
      module: "esnext",
      target: "es2022",
      mappersText: ["ember-content-mapper .gts {}", "css-modules-content-mapper"].join("\n"),
    };
    const result = generateBundle(config);

    expect(result.ok).toBe(true);
    const tsconfig = JSON.parse(result.tsconfigText);
    expect(tsconfig.compilerOptions.rewriteRelativeImportExtensions).toBe(true);
    expect(tsconfig.contentMappers).toEqual([
      { package: "ember-content-mapper", extensions: [".gts"] },
      { package: "css-modules-content-mapper" },
    ]);
    const rewriteNote = result.warnings.find(
      (issue) => issue.code === "rewrite_relative_import_extensions",
    );
    expect(rewriteNote?.line).toBe(1);
  });

  it("supports sample config and known mapper helpers", () => {
    const result = generateBundle(SAMPLE_CONFIG);
    expect(result.ok).toBe(true);
    expect(result.declarationsText).toContain("CSSStyleSheet");
    const tsconfig = JSON.parse(result.tsconfigText);
    expect(tsconfig.contentMappers).toEqual([
      { package: "@vue/content-mapper", extensions: [".vue"], options: { target: 3.5 } },
      { package: "css-modules-content-mapper", extensions: [".module.css"] },
    ]);
    expect(result.mappers).toHaveLength(2);
    expect(result.commandsText).toContain("--runExternalCode");

    expect(KNOWN_MAPPERS.length).toBeGreaterThanOrEqual(6);
    expect(knownMapperLine(KNOWN_MAPPERS[0])).toBe('@vue/content-mapper .vue {"target":3.5}');
    const appended = appendMapper("@vue/content-mapper .vue", "@mdx-js/content-mapper");
    expect(appended).toContain("@mdx-js/content-mapper .mdx");
    expect(appendMapper(appended, "@mdx-js/content-mapper")).toBe(appended);
    expect(appendMapper("", "ember-content-mapper")).toBe("ember-content-mapper .gts");
    expect(appendMapper("x", "not-a-known-mapper")).toBe("x");
  });

  it("reports exact line and column errors for malformed mapper lines", () => {
    expect(parseContentMappers('@vue/content-mapper .vue {"target":}')).toEqual({
      entries: [],
      errors: [
        {
          severity: "error",
          code: "invalid_options_json",
          field: "mappers",
          line: 1,
          column: 36,
          message: 'Invalid options JSON: Expected a JSON value but found "}".',
        },
      ],
    });

    const multi = parseContentMappers(
      [
        "# comment line",
        "@Vue/content-mapper .vue",
        "vue-mapper *.vue",
        "extra-mapper .vue extra",
        'options-mapper .vue {"target": 3.5} trailing',
      ].join("\n"),
    );
    expect(multi.entries).toEqual([]);
    expect(multi.errors).toHaveLength(4);
    expect(multi.errors[0]).toMatchObject({
      code: "invalid_package",
      line: 2,
      column: 1,
    });
    expect(multi.errors[1]).toMatchObject({
      code: "invalid_extension",
      line: 3,
      column: 12,
    });
    expect(multi.errors[2]).toMatchObject({
      code: "unexpected_token",
      line: 4,
      column: 19,
    });
    expect(multi.errors[3]).toMatchObject({
      code: "invalid_options_json",
      line: 5,
      column: 37,
    });
  });

  it("rejects duplicate extensions, duplicate packages, and malformed JSON details", () => {
    const duplicates = parseContentMappers(
      [
        "@vue/content-mapper .vue",
        "css-modules-content-mapper .VUE .module.css",
        "@vue/content-mapper .mdx",
        "astro-mapper .astro",
      ].join("\n"),
    );
    expect(duplicates.errors).toEqual([
      expect.objectContaining({
        code: "duplicate_extension",
        line: 2,
        column: 28,
        message: "Extension .VUE is already mapped by @vue/content-mapper on line 1.",
      }),
      expect.objectContaining({
        code: "duplicate_package",
        line: 3,
        column: 1,
      }),
    ]);

    const indented = parseContentMappers('  @vue/content-mapper .vue {"target":');
    expect(indented.errors[0]).toMatchObject({ line: 1, code: "invalid_options_json" });
    expect(indented.errors[0]?.column).toBeGreaterThan(30);

    const trailingComma = parseContentMappers('@vue/content-mapper .vue {"a":1,}');
    expect(trailingComma.errors[0]).toMatchObject({
      code: "invalid_options_json",
      message: "Invalid options JSON: Trailing comma is not allowed in JSON options.",
    });

    const escaped = parseContentMappers(
      '@vue/content-mapper .vue {"label":"a\\"b\\\\c\\u00e9","flag":true,"n":null,"list":[1,-2.5e2,false]}',
    );
    expect(escaped.errors).toEqual([]);
    expect(escaped.entries[0]?.options).toEqual({
      label: 'a"b\\cé',
      flag: true,
      n: null,
      list: [1, -250, false],
    });
  });

  it("handles empty input and invalid configuration without throwing", () => {
    const empty = generateBundle({
      preset: "browser",
      attributes: { css: false, text: false, bytes: false },
      sourceImports: false,
      domLib: true,
      module: "esnext",
      target: "es2022",
      mappersText: "",
    });
    expect(empty.ok).toBe(false);
    expect(empty.errors).toEqual([
      expect.objectContaining({ code: "nothing_selected", field: "config" }),
    ]);
    expect(empty.tsconfigText).toBe("");
    expect(empty.commandsText).toBe("");
    expect(empty.report).toContain("Errors (1)");

    const cssNoDom = generateBundle({
      ...applyPreset("wasm"),
      attributes: { css: true, text: false, bytes: false },
    });
    expect(cssNoDom.ok).toBe(false);
    expect(cssNoDom.errors).toEqual([
      expect.objectContaining({ code: "css_needs_dom", field: "declarations" }),
    ]);
    expect(cssNoDom.report).toContain("CSSStyleSheet");

    const badSetting = generateBundle({
      ...applyPreset("browser"),
      module: "commonjs" as GeneratorConfig["module"],
      target: "es2015" as GeneratorConfig["target"],
    });
    expect(badSetting.ok).toBe(false);
    expect(badSetting.errors.map((issue) => issue.code)).toEqual([
      "invalid_module",
      "invalid_target",
    ]);
    expect(badSetting.tsconfigText).toBe("");

    const blankWhitespace = parseContentMappers("  \n\t\n# only comments\n");
    expect(blankWhitespace).toEqual({ entries: [], errors: [] });
  });

  it("guards mapper count, character limit, and JSON nesting depth", () => {
    const lines = Array.from({ length: MAX_MAPPER_LINES + 1 }, (_, index) =>
      index === 0 ? `vue-mapper-${index} .vue` : `mapper-${index} .ext${index}`,
    );
    const tooMany = parseContentMappers(lines.join("\n"));
    expect(tooMany.errors).toEqual([
      expect.objectContaining({
        code: "too_many_mappers",
        line: MAX_MAPPER_LINES + 1,
      }),
    ]);

    const tooLong = parseContentMappers("a".repeat(MAX_MAPPERS_CHARS + 1));
    expect(tooLong.errors[0]).toMatchObject({
      code: "input_too_large",
      field: "mappers",
    });
    expect(tooLong.errors[0]?.line).toBeUndefined();

    let nested = "1";
    for (let depth = 0; depth < 12; depth++) nested = `{"a":${nested}}`;
    const deep = parseContentMappers(`@vue/content-mapper .vue ${nested}`);
    expect(deep.errors[0]).toMatchObject({ code: "invalid_options_json" });
    expect(deep.errors[0]?.message).toContain("nested too deeply");

    const maxLines = Array.from(
      { length: MAX_MAPPER_LINES },
      (_, index) => `mapper-${index} .ext${index}`,
    ).join("\n");
    const boundary = parseContentMappers(maxLines);
    expect(boundary.errors).toEqual([]);
    expect(boundary.entries).toHaveLength(MAX_MAPPER_LINES);
  });

  it("preserves Unicode and special characters in mapper options", () => {
    const result = generateBundle({
      preset: "vue",
      attributes: { css: false, text: false, bytes: false },
      sourceImports: false,
      domLib: true,
      module: "esnext",
      target: "es2022",
      mappersText: [
        "# café 日本語 🚀",
        '@vue/content-mapper .vue {"target":"auto","label":"café — 日本語 🚀","quote":"a\\"b"}',
      ].join("\n"),
    });
    expect(result.ok).toBe(true);
    const tsconfig = JSON.parse(result.tsconfigText);
    expect(tsconfig.contentMappers[0].options).toEqual({
      target: "auto",
      label: "café — 日本語 🚀",
      quote: 'a"b',
    });
    expect(result.tsconfigText).toContain("café — 日本語 🚀");
    expect(result.stats.chars).toBe(result.report.length);
    expect(result.report).toContain("café");
  });
});
