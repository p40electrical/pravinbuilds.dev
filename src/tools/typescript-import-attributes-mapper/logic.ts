export type AttributeId = "css" | "text" | "bytes";
export const ATTRIBUTE_IDS: readonly AttributeId[] = ["css", "text", "bytes"];

export type PresetId = "browser" | "vue" | "wasm";
export const PRESET_IDS: readonly PresetId[] = ["browser", "vue", "wasm"];

export type ModuleSetting = "esnext" | "preserve" | "nodenext";
export const MODULE_SETTINGS: readonly ModuleSetting[] = ["esnext", "preserve", "nodenext"];

export type TargetSetting = "es2022" | "es2026" | "esnext";
export const TARGET_SETTINGS: readonly TargetSetting[] = ["es2022", "es2026", "esnext"];

export const MAX_MAPPERS_CHARS = 4_000;
export const MAX_MAPPER_LINES = 20;
export const MAX_OPTIONS_DEPTH = 8;
export const DTS_PATH = "src/import-attributes.d.ts";

export interface GeneratorConfig {
  preset: PresetId;
  attributes: Record<AttributeId, boolean>;
  sourceImports: boolean;
  domLib: boolean;
  module: ModuleSetting;
  target: TargetSetting;
  mappersText: string;
}

export interface PresetDefinition {
  id: PresetId;
  label: string;
  summary: string;
  config: GeneratorConfig;
}

export const PRESETS: readonly PresetDefinition[] = [
  {
    id: "browser",
    label: "Browser",
    summary: "type: css, text, and bytes import attributes for DOM apps.",
    config: {
      preset: "browser",
      attributes: { css: true, text: true, bytes: true },
      sourceImports: false,
      domLib: true,
      module: "esnext",
      target: "es2022",
      mappersText: "",
    },
  },
  {
    id: "vue",
    label: "Vue",
    summary: "@vue/content-mapper for .vue files with tsc --runExternalCode.",
    config: {
      preset: "vue",
      attributes: { css: false, text: false, bytes: false },
      sourceImports: false,
      domLib: true,
      module: "esnext",
      target: "es2022",
      mappersText: '@vue/content-mapper .vue {"target":3.5}',
    },
  },
  {
    id: "wasm",
    label: "Wasm",
    summary: "esnext module/lib for source-phase .wasm imports plus bytes.",
    config: {
      preset: "wasm",
      attributes: { css: false, text: false, bytes: true },
      sourceImports: true,
      domLib: false,
      module: "esnext",
      target: "esnext",
      mappersText: "",
    },
  },
];

export const SAMPLE_CONFIG: GeneratorConfig = {
  preset: "vue",
  attributes: { css: true, text: true, bytes: true },
  sourceImports: false,
  domLib: true,
  module: "esnext",
  target: "es2022",
  mappersText: [
    "# One mapper per line: package [extensions...] [options JSON]",
    '@vue/content-mapper .vue {"target":3.5}',
    "css-modules-content-mapper .module.css",
  ].join("\n"),
};

export interface KnownMapper {
  label: string;
  package: string;
  extensions: string[];
  options?: Record<string, unknown>;
}

export const KNOWN_MAPPERS: readonly KnownMapper[] = [
  {
    label: "Vue",
    package: "@vue/content-mapper",
    extensions: [".vue"],
    options: { target: 3.5 },
  },
  { label: "Astro", package: "@astrojs/ts-content-mapper", extensions: [".astro"] },
  { label: "Svelte", package: "@sveltejs/ts-content-mapper", extensions: [".svelte"] },
  { label: "MDX", package: "@mdx-js/content-mapper", extensions: [".mdx"] },
  { label: "CSS Modules", package: "css-modules-content-mapper", extensions: [".module.css"] },
  { label: "Ember", package: "ember-content-mapper", extensions: [".gts"] },
];

export type IssueSeverity = "error" | "warning" | "info";

export interface ParseIssue {
  severity: IssueSeverity;
  code: string;
  message: string;
  field?: "mappers" | "declarations" | "tsconfig" | "config";
  line?: number;
  column?: number;
}

export interface ContentMapperEntry {
  package: string;
  extensions: string[];
  options?: Record<string, unknown>;
  line: number;
}

export interface MapperParseResult {
  entries: ContentMapperEntry[];
  errors: ParseIssue[];
}

export interface GenerationStats {
  declarations: number;
  mappers: number;
  errors: number;
  notes: number;
  lines: number;
  chars: number;
}

export interface GenerationResult {
  ok: boolean;
  declarationsText: string;
  tsconfigText: string;
  commandsText: string;
  sourceExampleText: string;
  report: string;
  errors: ParseIssue[];
  warnings: ParseIssue[];
  mappers: ContentMapperEntry[];
  stats: GenerationStats;
}

interface JsonOk {
  ok: true;
  value: unknown;
  end: number;
}

interface JsonErr {
  ok: false;
  message: string;
  index: number;
}

type JsonResult = JsonOk | JsonErr;

function jsonFail(message: string, index: number): JsonErr {
  return { ok: false, message, index };
}

function isDigit(ch: string | undefined): boolean {
  return ch !== undefined && ch >= "0" && ch <= "9";
}

function skipSpaces(source: string, index: number): number {
  let i = index;
  while (i < source.length && (source[i] === " " || source[i] === "\t")) i++;
  return i;
}

function parseJsonString(source: string, start: number): JsonResult {
  let i = start + 1;
  let out = "";
  while (i < source.length) {
    const ch = source[i];
    if (ch === '"') return { ok: true, value: out, end: i + 1 };
    if (ch.charCodeAt(0) < 0x20) {
      return jsonFail("Control characters are not allowed in JSON strings.", i);
    }
    if (ch === "\\") {
      i++;
      if (i >= source.length) return jsonFail("Unterminated escape sequence in JSON string.", i);
      const esc = source[i];
      if (esc === '"' || esc === "\\" || esc === "/") {
        out += esc;
        i++;
        continue;
      }
      if (esc === "b") {
        out += "\b";
        i++;
        continue;
      }
      if (esc === "f") {
        out += "\f";
        i++;
        continue;
      }
      if (esc === "n") {
        out += "\n";
        i++;
        continue;
      }
      if (esc === "r") {
        out += "\r";
        i++;
        continue;
      }
      if (esc === "t") {
        out += "\t";
        i++;
        continue;
      }
      if (esc === "u") {
        const hex = source.slice(i + 1, i + 5);
        if (!/^[0-9a-fA-F]{4}$/.test(hex)) {
          return jsonFail("Invalid \\u escape in JSON string.", i + 1);
        }
        out += String.fromCharCode(Number.parseInt(hex, 16));
        i += 5;
        continue;
      }
      return jsonFail(`Invalid escape sequence \\${esc} in JSON string.`, i);
    }
    out += ch;
    i++;
  }
  return jsonFail("Unterminated JSON string.", i);
}

function parseJsonNumber(source: string, start: number): JsonResult {
  let i = start;
  if (source[i] === "-") i++;
  if (source[i] === "0") {
    i++;
  } else if (isDigit(source[i])) {
    while (isDigit(source[i])) i++;
  } else {
    return jsonFail("Invalid number in JSON options.", i);
  }
  if (source[i] === ".") {
    i++;
    if (!isDigit(source[i])) return jsonFail("Invalid number in JSON options.", i);
    while (isDigit(source[i])) i++;
  }
  if (source[i] === "e" || source[i] === "E") {
    i++;
    if (source[i] === "+" || source[i] === "-") i++;
    if (!isDigit(source[i])) return jsonFail("Invalid exponent in JSON options.", i);
    while (isDigit(source[i])) i++;
  }
  const raw = source.slice(start, i);
  const value = Number(raw);
  if (!Number.isFinite(value)) return jsonFail("JSON number is out of range.", start);
  return { ok: true, value, end: i };
}

function parseJsonObject(source: string, start: number, depth: number): JsonResult {
  if (depth > MAX_OPTIONS_DEPTH) {
    return jsonFail("JSON options are nested too deeply.", start);
  }
  const obj: Record<string, unknown> = {};
  let i = skipSpaces(source, start + 1);
  if (source[i] === "}") return { ok: true, value: obj, end: i + 1 };
  while (i < source.length) {
    i = skipSpaces(source, i);
    if (source[i] !== '"') {
      if (source[i] === "}") {
        return jsonFail("Trailing comma is not allowed in JSON options.", i);
      }
      return jsonFail("Expected a quoted property name in JSON options.", i);
    }
    const key = parseJsonString(source, i);
    if (!key.ok) return key;
    if (typeof key.value !== "string") return jsonFail("Invalid property name.", i);
    i = skipSpaces(source, key.end);
    if (source[i] !== ":") {
      return jsonFail("Expected ':' after a JSON property name.", i);
    }
    const value = parseJsonValue(source, i + 1, depth + 1);
    if (!value.ok) return value;
    obj[key.value] = value.value;
    i = skipSpaces(source, value.end);
    if (source[i] === ",") {
      i++;
      continue;
    }
    if (source[i] === "}") return { ok: true, value: obj, end: i + 1 };
    return jsonFail("Expected ',' or '}' in JSON options.", i);
  }
  return jsonFail("Unterminated JSON options object.", source.length);
}

function parseJsonArray(source: string, start: number, depth: number): JsonResult {
  if (depth > MAX_OPTIONS_DEPTH) {
    return jsonFail("JSON options are nested too deeply.", start);
  }
  const arr: unknown[] = [];
  const first = skipSpaces(source, start + 1);
  if (source[first] === "]") return { ok: true, value: arr, end: first + 1 };
  let i = first;
  while (i < source.length) {
    const value = parseJsonValue(source, i, depth + 1);
    if (!value.ok) return value;
    arr.push(value.value);
    i = skipSpaces(source, value.end);
    if (source[i] === ",") {
      i++;
      continue;
    }
    if (source[i] === "]") return { ok: true, value: arr, end: i + 1 };
    return jsonFail("Expected ',' or ']' in JSON options.", i);
  }
  return jsonFail("Unterminated JSON array in options.", source.length);
}

function parseJsonValue(source: string, start: number, depth: number): JsonResult {
  if (depth > MAX_OPTIONS_DEPTH) {
    return jsonFail("JSON options are nested too deeply.", start);
  }
  const i = skipSpaces(source, start);
  if (i >= source.length) {
    return jsonFail("Unexpected end of line while reading JSON options.", i);
  }
  const ch = source[i];
  if (ch === "{") return parseJsonObject(source, i, depth);
  if (ch === "[") return parseJsonArray(source, i, depth);
  if (ch === '"') return parseJsonString(source, i);
  if (ch === "-" || isDigit(ch)) return parseJsonNumber(source, i);
  if (source.startsWith("true", i)) return { ok: true, value: true, end: i + 4 };
  if (source.startsWith("false", i)) return { ok: true, value: false, end: i + 5 };
  if (source.startsWith("null", i)) return { ok: true, value: null, end: i + 4 };
  return jsonFail(`Expected a JSON value but found ${JSON.stringify(ch)}.`, i);
}

const PACKAGE_NAME_RE = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;
const EXTENSION_RE = /^\.[A-Za-z0-9][A-Za-z0-9._-]*$/;

function mapperError(code: string, message: string, line: number, column: number): ParseIssue {
  return { severity: "error", code, message, field: "mappers", line, column };
}

/**
 * Parses the content mapper list, one mapper per line:
 *   package [extensions...] [options JSON]
 * Blank lines and lines starting with # are ignored. Errors report 1-based line and column.
 */
export function parseContentMappers(text: string): MapperParseResult {
  const entries: ContentMapperEntry[] = [];
  const errors: ParseIssue[] = [];

  if (text.length > MAX_MAPPERS_CHARS) {
    errors.push({
      severity: "error",
      code: "input_too_large",
      field: "mappers",
      message: `Content mapper list is ${text.length} characters; the limit is ${MAX_MAPPERS_CHARS}.`,
    });
    return { entries, errors };
  }

  const lines = text.split(/\r?\n/);
  const packageLines = new Map<string, number>();
  const extensionOwners = new Map<string, { package: string; line: number }>();
  let mapperLineCount = 0;

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const line = lines[lineIndex];
    const lineNumber = lineIndex + 1;
    let i = 0;
    while (i < line.length && (line[i] === " " || line[i] === "\t")) i++;
    if (i >= line.length) continue;
    if (line[i] === "#") continue;

    mapperLineCount++;
    if (mapperLineCount > MAX_MAPPER_LINES) {
      errors.push(
        mapperError(
          "too_many_mappers",
          `Only ${MAX_MAPPER_LINES} content mapper lines are supported.`,
          lineNumber,
          i + 1,
        ),
      );
      break;
    }

    const packageStart = i;
    while (i < line.length && line[i] !== " " && line[i] !== "\t") i++;
    const packageName = line.slice(packageStart, i);
    const packageColumn = packageStart + 1;

    if (packageName.length > 214) {
      errors.push(
        mapperError(
          "package_too_long",
          "Package names can have at most 214 characters.",
          lineNumber,
          packageColumn,
        ),
      );
      continue;
    }
    if (!PACKAGE_NAME_RE.test(packageName)) {
      errors.push(
        mapperError(
          "invalid_package",
          `"${packageName.slice(0, 40)}" is not a valid npm package name. Use lowercase letters, digits, ".", "_", "-", and an optional @scope/.`,
          lineNumber,
          packageColumn,
        ),
      );
      continue;
    }

    const previousLine = packageLines.get(packageName);
    if (previousLine !== undefined) {
      errors.push(
        mapperError(
          "duplicate_package",
          `Content mapper ${packageName} is already listed on line ${previousLine}.`,
          lineNumber,
          packageColumn,
        ),
      );
      continue;
    }
    packageLines.set(packageName, lineNumber);

    const entry: ContentMapperEntry = { package: packageName, extensions: [], line: lineNumber };
    const pendingExtensions: Array<{ key: string; token: string }> = [];
    let optionsSeen = false;
    let lineFailed = false;

    while (i < line.length) {
      while (i < line.length && (line[i] === " " || line[i] === "\t")) i++;
      if (i >= line.length) break;

      if (line[i] === "{") {
        if (optionsSeen || entry.options !== undefined) {
          errors.push(
            mapperError(
              "duplicate_options",
              "Only one JSON options object is allowed per mapper line.",
              lineNumber,
              i + 1,
            ),
          );
          lineFailed = true;
          break;
        }
        optionsSeen = true;
        const parsed = parseJsonValue(line, i, 0);
        if (!parsed.ok) {
          errors.push(
            mapperError(
              "invalid_options_json",
              `Invalid options JSON: ${parsed.message}`,
              lineNumber,
              parsed.index + 1,
            ),
          );
          lineFailed = true;
          break;
        }
        if (
          parsed.value === null ||
          typeof parsed.value !== "object" ||
          Array.isArray(parsed.value)
        ) {
          errors.push(
            mapperError(
              "options_not_object",
              "Content mapper options must be a JSON object.",
              lineNumber,
              i + 1,
            ),
          );
          lineFailed = true;
          break;
        }
        const trailing = skipSpaces(line, parsed.end);
        if (trailing < line.length) {
          errors.push(
            mapperError(
              "invalid_options_json",
              "Unexpected characters after the JSON options object.",
              lineNumber,
              trailing + 1,
            ),
          );
          lineFailed = true;
          break;
        }
        entry.options = parsed.value as Record<string, unknown>;
        i = line.length;
        break;
      }

      const tokenStart = i;
      while (i < line.length && line[i] !== " " && line[i] !== "\t") i++;
      const token = line.slice(tokenStart, i);
      const column = tokenStart + 1;

      if (token.startsWith("*")) {
        errors.push(
          mapperError(
            "invalid_extension",
            `Write the extension as ${token.replace(/^\*+/, "") || ".ext"}, not ${token.slice(0, 24)}.`,
            lineNumber,
            column,
          ),
        );
        lineFailed = true;
        continue;
      }
      if (!token.startsWith(".")) {
        errors.push(
          mapperError(
            "unexpected_token",
            `Unexpected token "${token.slice(0, 24)}". Expected an extension such as .vue, or a JSON options object.`,
            lineNumber,
            column,
          ),
        );
        lineFailed = true;
        continue;
      }
      if (!EXTENSION_RE.test(token)) {
        errors.push(
          mapperError(
            "invalid_extension",
            `"${token.slice(0, 24)}" is not a valid file extension. Start with a dot and use letters, digits, ".", "_", or "-".`,
            lineNumber,
            column,
          ),
        );
        lineFailed = true;
        continue;
      }
      const key = token.toLowerCase();
      const owner = extensionOwners.get(key);
      const pendingOwner = pendingExtensions.find((item) => item.key === key);
      if (owner) {
        errors.push(
          mapperError(
            "duplicate_extension",
            `Extension ${token} is already mapped by ${owner.package} on line ${owner.line}.`,
            lineNumber,
            column,
          ),
        );
        lineFailed = true;
        continue;
      }
      if (pendingOwner) {
        errors.push(
          mapperError(
            "duplicate_extension",
            `Extension ${token} is listed twice on line ${lineNumber}.`,
            lineNumber,
            column,
          ),
        );
        lineFailed = true;
        continue;
      }
      pendingExtensions.push({ key, token });
      entry.extensions.push(token);
    }

    if (!lineFailed) {
      for (const pending of pendingExtensions) {
        extensionOwners.set(pending.key, { package: packageName, line: lineNumber });
      }
      entries.push(entry);
    }
  }

  return { entries, errors };
}

export function getPreset(id: PresetId): PresetDefinition {
  return PRESETS.find((preset) => preset.id === id) ?? PRESETS[0];
}

export function applyPreset(id: PresetId): GeneratorConfig {
  const preset = getPreset(id);
  return {
    ...preset.config,
    attributes: { ...preset.config.attributes },
  };
}

export function knownMapperLine(mapper: KnownMapper): string {
  const parts = [mapper.package];
  if (mapper.extensions.length > 0) parts.push(...mapper.extensions);
  if (mapper.options && Object.keys(mapper.options).length > 0) {
    parts.push(JSON.stringify(mapper.options));
  }
  return parts.join(" ");
}

export function appendMapper(text: string, packageName: string): string {
  const mapper = KNOWN_MAPPERS.find((item) => item.package === packageName);
  if (!mapper) return text;
  const present = text.split(/\r?\n/).some((line) => line.trim().startsWith(packageName));
  if (present) return text;
  const base = text.trimEnd();
  const line = knownMapperLine(mapper);
  return base ? `${base}\n${line}` : line;
}

const ATTRIBUTE_DECLARATIONS: Record<AttributeId, { importType: string; tsType: string }> = {
  css: { importType: "css", tsType: "CSSStyleSheet" },
  text: { importType: "text", tsType: "string" },
  bytes: { importType: "bytes", tsType: "Uint8Array" },
};

export function buildLib(config: GeneratorConfig): string[] {
  const lib: string[] = [config.target === "esnext" ? "esnext" : config.target];
  if (config.domLib) lib.push("dom", "dom.iterable");
  if (config.sourceImports && config.target !== "esnext") lib.push("esnext.modulesource");
  return lib;
}

function buildDeclarations(selected: readonly AttributeId[]): string {
  if (selected.length === 0) return "";
  const lines: string[] = [
    `// ${DTS_PATH}`,
    "// Ambient declarations for TypeScript 7.1 import attributes.",
    "// Keep this file free of top-level import/export statements so it stays global.",
    "// Do not publish these declarations in a library package; declare them in the end-user project.",
    "",
  ];
  selected.forEach((id, index) => {
    const declaration = ATTRIBUTE_DECLARATIONS[id];
    lines.push(`declare module "*" with { type: "${declaration.importType}" } {`);
    lines.push(`  const content: ${declaration.tsType};`);
    lines.push("  export default content;");
    lines.push("}");
    if (index < selected.length - 1) lines.push("");
  });
  return `${lines.join("\n")}\n`;
}

function buildTsconfig(
  config: GeneratorConfig,
  entries: readonly ContentMapperEntry[],
  rewriteRelativeImportExtensions: boolean,
): string {
  const compilerOptions: Record<string, unknown> = {
    target: config.target,
    module: config.module,
    moduleResolution: config.module === "nodenext" ? "nodenext" : "bundler",
    lib: buildLib(config),
    strict: true,
    noEmit: true,
  };
  if (rewriteRelativeImportExtensions) {
    compilerOptions.rewriteRelativeImportExtensions = true;
  }

  const tsconfig: Record<string, unknown> = {
    compilerOptions,
    include: ["src"],
  };

  if (entries.length > 0) {
    tsconfig.contentMappers = entries.map((entry) => {
      const item: Record<string, unknown> = { package: entry.package };
      if (entry.extensions.length > 0) item.extensions = [...entry.extensions];
      if (entry.options && Object.keys(entry.options).length > 0) {
        item.options = entry.options;
      }
      return item;
    });
  }

  return `${JSON.stringify(tsconfig, null, 2)}\n`;
}

function buildCommands(hasMappers: boolean): string {
  if (!hasMappers) {
    return ["# No content mappers configured: plain tsc is enough", "npx tsc --noEmit", ""].join(
      "\n",
    );
  }
  return [
    "# Type-check with content mappers enabled",
    "npx tsc --noEmit --runExternalCode",
    "",
    "# Watch mode",
    "npx tsc --noEmit --watch --runExternalCode",
    "",
    "# Debug mapper JSON-RPC traffic",
    "TS_CONTENT_MAPPER_DEBUG=1 npx tsc --noEmit --runExternalCode",
    "",
  ].join("\n");
}

function buildSourceExample(): string {
  return [
    "// TypeScript 7.1 source-phase imports need no ambient declaration.",
    "// TypeScript types the binding as AbstractModuleSource (WebAssembly.Module for .wasm).",
    '// import source addModule from "./add.wasm";',
    "// const instance = await WebAssembly.instantiate(addModule);",
    '// const lazy = await import.source("./add.wasm");',
    "",
  ].join("\n");
}

function sectionHeader(number: number, title: string): string {
  return [
    "// ============================================================",
    `// ${number}. ${title}`,
    "// ============================================================",
  ].join("\n");
}

export function formatIssueLocation(issue: ParseIssue): string {
  if (issue.line === undefined) return "";
  if (issue.column === undefined) return `Line ${issue.line}: `;
  return `Line ${issue.line}, column ${issue.column}: `;
}

export function generateBundle(config: GeneratorConfig): GenerationResult {
  const errors: ParseIssue[] = [];
  const warnings: ParseIssue[] = [];

  const parsed = parseContentMappers(config.mappersText);
  errors.push(...parsed.errors);
  const entries = parsed.entries;
  const mapperParseOk = parsed.errors.length === 0;

  const selected = ATTRIBUTE_IDS.filter((id) => config.attributes[id]);
  const moduleValid = MODULE_SETTINGS.includes(config.module);
  const targetValid = TARGET_SETTINGS.includes(config.target);

  if (!moduleValid) {
    errors.push({
      severity: "error",
      code: "invalid_module",
      field: "tsconfig",
      message: `module must be one of: ${MODULE_SETTINGS.join(", ")}.`,
    });
  }
  if (!targetValid) {
    errors.push({
      severity: "error",
      code: "invalid_target",
      field: "tsconfig",
      message: `target must be one of: ${TARGET_SETTINGS.join(", ")}.`,
    });
  }

  const nothingSelected =
    selected.length === 0 && entries.length === 0 && !config.sourceImports && mapperParseOk;
  if (nothingSelected) {
    errors.push({
      severity: "error",
      code: "nothing_selected",
      field: "config",
      message:
        "Nothing to generate: select at least one import attribute, enable source-phase imports, or add a content mapper line.",
    });
  }

  if (selected.includes("css") && !config.domLib) {
    errors.push({
      severity: "error",
      code: "css_needs_dom",
      field: "declarations",
      message:
        "CSS declarations use CSSStyleSheet from lib.dom.d.ts. Enable the DOM lib or turn off the css declaration.",
    });
  }

  const rewriteRelativeImportExtensions = entries.some(
    (entry) => entry.package === "ember-content-mapper",
  );

  const declarationsText = buildDeclarations(selected);
  const canBuildTsconfig = mapperParseOk && !nothingSelected && moduleValid && targetValid;
  const tsconfigText = canBuildTsconfig
    ? buildTsconfig(config, entries, rewriteRelativeImportExtensions)
    : "";
  const commandsText = canBuildTsconfig ? buildCommands(entries.length > 0) : "";
  const sourceExampleText =
    config.sourceImports && moduleValid && targetValid ? buildSourceExample() : "";

  if (selected.length > 0) {
    warnings.push({
      severity: "warning",
      code: "library_package",
      field: "declarations",
      message:
        "Do not include these ambient declarations in a published library package. Declare them in the end-user project so its global scope matches its runtime (lib.dom.d.ts versus @types/node) and future built-in declarations do not conflict.",
    });
    warnings.push({
      severity: "info",
      code: "not_validated_on_disk",
      field: "declarations",
      message:
        "Imports matched by these declarations are not checked against files on disk. A wrong path fails at runtime or during a bundler build, and an import without with { type: ... } fails with TS2307.",
    });
    if (selected.includes("css")) {
      warnings.push({
        severity: "info",
        code: "css_modules_behavior",
        field: "declarations",
        message:
          'declare module "*" with { type: "css" } applies only when the import has with { type: "css" }. Plain .css imports still follow your bundler CSS Modules typing; an old declare module "*.css" matches every .css import and hides a missing attribute.',
      });
    }
  }

  if (config.sourceImports) {
    warnings.push({
      severity: "info",
      code: "source_phase_imports",
      field: "tsconfig",
      message:
        'Source-phase imports (import source x from "./x.wasm") need module esnext, nodenext, or preserve and esnext in lib or target (TS2318). Only default imports are allowed, and TypeScript does not check the .wasm file on disk.',
    });
  }

  if (config.preset === "wasm") {
    warnings.push({
      severity: "info",
      code: "wasm_tsc_runtime",
      field: "tsconfig",
      message:
        "To run tsc itself in WASI runtimes or browsers, the experimental @typescript/typescript-wasip1-wasm package ships lib/tsc.wasm. Pass --runExternalCode to that tsc too when contentMappers is set.",
    });
  }

  if (entries.length > 0) {
    warnings.push({
      severity: "warning",
      code: "run_external_code",
      field: "tsconfig",
      message:
        "tsc ignores content mappers unless you pass --runExternalCode; imports of mapped files then fail with TS2307. In VS Code, mappers run only in a trusted workspace after permission is granted, and js/ts.contentMappers.enabled can turn them off.",
    });
    warnings.push({
      severity: "warning",
      code: "mapper_process_security",
      field: "tsconfig",
      message:
        "Content mappers are arbitrary executables that TypeScript spawns as child processes. Register only packages you trust, pin their versions, and do not pass --runExternalCode in CI for pull requests you do not control.",
    });
    warnings.push({
      severity: "info",
      code: "mapper_include_and_extensions",
      field: "tsconfig",
      message:
        'include ["src"] must cover the mapped files; a glob such as src/**/*.ts does not pick up .vue files. Relative imports of mapped files must keep their extension (for example "./UserList.vue"). A missing mapper package fails with TS18075.',
    });
    warnings.push({
      severity: "info",
      code: "mapper_pre_release",
      field: "tsconfig",
      message:
        "As of December 2026 the published mapper packages are pre-1.0 (@vue/content-mapper is alpha). Pin versions and pilot plain tsc on a branch before replacing framework type-checkers.",
    });
  }

  if (rewriteRelativeImportExtensions) {
    const emberEntry = entries.find((entry) => entry.package === "ember-content-mapper");
    warnings.push({
      severity: "info",
      code: "rewrite_relative_import_extensions",
      field: "tsconfig",
      line: emberEntry?.line,
      message:
        "ember-content-mapper declares outputExtensions (.gts to .js), so rewriteRelativeImportExtensions is required and has been added. Use --disableDynamicImportExtensionRewriting if a dynamic import helper conflicts with the mapper.",
    });
  }

  const sections: string[] = [];
  let sectionNumber = 1;

  if (errors.length > 0) {
    const errorLines = [
      "// ============================================================",
      `// Errors (${errors.length}): fix these before copying the bundle`,
      "// ============================================================",
    ];
    for (const error of errors) {
      errorLines.push(`// - ${formatIssueLocation(error)}${error.message}`);
    }
    sections.push(errorLines.join("\n"));
  }

  if (declarationsText) {
    sections.push(`${sectionHeader(sectionNumber, DTS_PATH)}\n${declarationsText.trimEnd()}`);
    sectionNumber++;
  }

  if (tsconfigText) {
    sections.push(`${sectionHeader(sectionNumber, "tsconfig.json")}\n${tsconfigText.trimEnd()}`);
    sectionNumber++;
  }

  if (commandsText) {
    sections.push(`${sectionHeader(sectionNumber, "tsc commands")}\n${commandsText.trimEnd()}`);
    sectionNumber++;
  }

  if (sourceExampleText) {
    sections.push(
      `${sectionHeader(sectionNumber, "Source-phase import example (no declaration needed)")}\n${sourceExampleText.trimEnd()}`,
    );
    sectionNumber++;
  }

  if (warnings.length > 0) {
    const noteLines = [
      "// ============================================================",
      `// Checks and notes (${warnings.length})`,
      "// ============================================================",
    ];
    for (const warning of warnings) {
      const location = warning.line === undefined ? "" : `L${warning.line} `;
      noteLines.push(`// - [${warning.severity}] ${location}${warning.message}`);
    }
    sections.push(noteLines.join("\n"));
  }

  const report = sections.length > 0 ? `${sections.join("\n\n")}\n` : "";
  const ok = errors.length === 0;

  return {
    ok,
    declarationsText,
    tsconfigText,
    commandsText,
    sourceExampleText,
    report,
    errors,
    warnings,
    mappers: entries,
    stats: {
      declarations: selected.length,
      mappers: entries.length,
      errors: errors.length,
      notes: warnings.length,
      lines: report ? report.split("\n").length : 0,
      chars: report.length,
    },
  };
}
