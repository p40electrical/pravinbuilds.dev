import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import {
  checkInputBytes,
  fail,
  ok,
  readArguments,
  readBoolean,
  readEnum,
  readString,
  readStringArray,
} from "../../lib/mcp-contract.ts";
import {
  ATTRIBUTE_IDS,
  type AttributeId,
  applyPreset,
  type GeneratorConfig,
  generateBundle,
  MAX_MAPPERS_CHARS,
  MODULE_SETTINGS,
  type ModuleSetting,
  PRESET_IDS,
  type PresetId,
  TARGET_SETTINGS,
  type TargetSetting,
} from "./logic.ts";

const MAX_INPUT_BYTES = 8_192;

export const toolDefinition: McpToolDefinition<string> = {
  name: "typescript_import_attributes_mapper",
  slug: "typescript-import-attributes-mapper",
  description:
    "Generate TypeScript 7.1 ambient import-attribute .d.ts declarations (css, text, bytes), a tsconfig.json with top-level contentMappers, and tsc --runExternalCode commands with Browser, Vue, and Wasm presets. Validates content mapper lines with line and column errors and reports library-package, CSS Modules, and Wasm requirements.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      preset: {
        type: "string",
        enum: [...PRESET_IDS],
        default: "browser",
        description:
          "Preset that provides defaults for declarations, compiler options, and content mappers: browser, vue, or wasm.",
      },
      attributes: {
        type: "array",
        items: { type: "string", enum: [...ATTRIBUTE_IDS] },
        maxItems: 3,
        description:
          "Import attribute ambient declarations to emit: css (CSSStyleSheet), text (string), bytes (Uint8Array). Omit to use the preset defaults.",
      },
      sourceImports: {
        type: "boolean",
        description:
          "Enable type settings and notes for source-phase imports (import source ... from './x.wasm'). Omit to use the preset default.",
      },
      domLib: {
        type: "boolean",
        description:
          "Include dom and dom.iterable in lib so CSSStyleSheet resolves. Required when css is selected. Omit to use the preset default.",
      },
      module: {
        type: "string",
        enum: [...MODULE_SETTINGS],
        description:
          "tsconfig module setting: esnext, preserve, or nodenext. Import attributes and source-phase imports require an ESM value.",
      },
      target: {
        type: "string",
        enum: [...TARGET_SETTINGS],
        description:
          "tsconfig target and base lib setting: es2022, es2026, or esnext. Source-phase imports need esnext in lib or target.",
      },
      contentMappers: {
        type: "string",
        maxLength: MAX_MAPPERS_CHARS,
        description:
          "One content mapper per line: package [extensions...] [options JSON], for example '@vue/content-mapper .vue {\"target\":3.5}'. Lines starting with # are comments. Omit to use the preset default.",
      },
    },
    additionalProperties: false,
  },
  annotations: {
    title: "TypeScript Import Attributes Generator",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const args = readArguments(input);
    if (!args.ok) return args;

    const preset = readEnum<PresetId>(args.args, "preset", PRESET_IDS, "browser");
    if (!preset.ok) return preset;
    const base = applyPreset(preset.value);

    const defaultAttributes = ATTRIBUTE_IDS.filter((id) => base.attributes[id]);
    const attributes = readStringArray(args.args, "attributes", {
      defaultValue: defaultAttributes,
      maxItems: 3,
      maxLength: 10,
    });
    if (!attributes.ok) return attributes;
    for (const value of attributes.value) {
      if (!ATTRIBUTE_IDS.includes(value as AttributeId)) {
        return fail(`"attributes" must use only: ${ATTRIBUTE_IDS.join(", ")}.`, {
          field: "attributes",
        });
      }
    }

    const sourceImports = readBoolean(args.args, "sourceImports", base.sourceImports);
    if (!sourceImports.ok) return sourceImports;

    const domLib = readBoolean(args.args, "domLib", base.domLib);
    if (!domLib.ok) return domLib;

    const moduleSetting = readEnum<ModuleSetting>(
      args.args,
      "module",
      MODULE_SETTINGS,
      base.module,
    );
    if (!moduleSetting.ok) return moduleSetting;

    const target = readEnum<TargetSetting>(args.args, "target", TARGET_SETTINGS, base.target);
    if (!target.ok) return target;

    const mappersText = readString(args.args, "contentMappers", {
      defaultValue: base.mappersText,
      maxLength: MAX_MAPPERS_CHARS,
    });
    if (!mappersText.ok) return mappersText;

    const tooLarge = checkInputBytes(mappersText.value, MAX_INPUT_BYTES, "contentMappers");
    if (tooLarge) return tooLarge;

    const attributesRecord: Record<AttributeId, boolean> = {
      css: attributes.value.includes("css"),
      text: attributes.value.includes("text"),
      bytes: attributes.value.includes("bytes"),
    };

    const config: GeneratorConfig = {
      preset: preset.value,
      attributes: attributesRecord,
      sourceImports: sourceImports.value,
      domLib: domLib.value,
      module: moduleSetting.value,
      target: target.value,
      mappersText: mappersText.value,
    };

    const result = generateBundle(config);
    if (!result.ok) {
      const first = result.errors[0];
      const location =
        first?.line !== undefined
          ? `Line ${first.line}${first.column !== undefined ? `, column ${first.column}` : ""}: `
          : "";
      const field =
        first?.field === "mappers"
          ? "mappers"
          : first?.field === "declarations"
            ? "domLib"
            : undefined;
      return fail(`${location}${first?.message ?? "Invalid generator configuration."}`, {
        code: first?.code,
        field,
        line: first?.line,
        column: first?.column,
      });
    }

    const payload = {
      ok: result.ok,
      declarations: {
        path: "src/import-attributes.d.ts",
        content: result.declarationsText,
      },
      tsconfig: result.tsconfigText ? JSON.parse(result.tsconfigText) : null,
      tsconfigText: result.tsconfigText,
      commands: result.commandsText,
      sourceExample: result.sourceExampleText,
      mappers: result.mappers,
      errors: result.errors,
      warnings: result.warnings,
      report: result.report,
    };

    return ok(JSON.stringify(payload, null, 2), {
      declarations: result.stats.declarations,
      mappers: result.stats.mappers,
      notes: result.stats.notes,
      preset: preset.value,
      usesRunExternalCode: result.mappers.length > 0,
    });
  },
};
