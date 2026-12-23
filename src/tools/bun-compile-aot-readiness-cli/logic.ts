/**
 * Pure readiness scanner and command builder for Bun 1.5 `bun compile` (AOT).
 * Zero React, DOM, or network dependencies.
 */

export const MAX_INPUT_CHARS = 120_000;
export const MAX_FINDINGS = 200;

export const BUILD_PLATFORMS = [
  "bun-linux-x64",
  "bun-linux-arm64",
  "bun-darwin-arm64",
  "bun-darwin-x64",
  "bun-windows-x64",
  "bun-windows-arm64",
] as const;
export type BuildPlatform = (typeof BUILD_PLATFORMS)[number];

export const CODE_FROM_DISK_MODES = ["auto", "on", "off"] as const;
export type CodeFromDiskMode = (typeof CODE_FROM_DISK_MODES)[number];

export const HARDEN_MODES = ["off", "proof-checks", "bounds-checks", "both"] as const;
export type HardenMode = (typeof HARDEN_MODES)[number];

export const EXPLAIN_MODES = ["text", "json", "off"] as const;
export type ExplainMode = (typeof EXPLAIN_MODES)[number];

export interface ReadinessOptions {
  entry: string;
  outfile: string;
  platform: BuildPlatform;
  trim: boolean;
  allowCodeFromDisk: CodeFromDiskMode;
  autoloadDotenv: boolean;
  autoloadBunfig: boolean;
  harden: HardenMode;
  explain: ExplainMode;
  forceNoAot: boolean;
}

export const DEFAULT_OPTIONS: ReadinessOptions = {
  entry: "./src/index.ts",
  outfile: "./dist/app",
  platform: "bun-linux-x64",
  trim: true,
  allowCodeFromDisk: "auto",
  autoloadDotenv: true,
  autoloadBunfig: true,
  harden: "off",
  explain: "text",
  forceNoAot: false,
};

export type FindingSeverity = "error" | "warning" | "note";

export interface Finding {
  code: string;
  severity: FindingSeverity;
  file: string;
  line: number;
  column: number;
  message: string;
  fix: string;
  docs?: string;
  tsCode?: string;
  requiresNoAot?: boolean;
  limitsTrim?: boolean;
}

export type ReadinessVerdict = "ready" | "ready-with-flags" | "blocked";

export interface RepoFile {
  path: string;
  content: string;
}

export interface ReadinessStats {
  files: number;
  lines: number;
  errors: number;
  warnings: number;
  notes: number;
  assets: number;
  flags: number;
}

export interface ReadinessReport {
  verdict: ReadinessVerdict;
  verdictLabel: string;
  options: ReadinessOptions;
  command: string;
  aotCommand: string;
  jitCommand: string;
  preflightCommand: string;
  scannerScript: string;
  report: string;
  findings: Finding[];
  assets: string[];
  flags: string[];
  files: string[];
  notes: string[];
  stats: ReadinessStats;
}

export type ReadinessResult =
  | ({ ok: true } & ReadinessReport)
  | { ok: false; error: string; line?: number; column?: number };

const FILE_HEADER = /^\s*(?:---|===|\/\/)\s*file:\s*(.*?)\s*(?:---|===)?\s*$/i;

const COMPAT_DOCS = "https://bun.com/docs/compiler/compatibility";
const AOT_DOCS = "https://bun.com/docs/compiler/aot";
const EXPLAIN_DOCS = "https://bun.com/docs/compiler/explain";
const SIZE_DOCS = "https://bun.com/docs/compiler/size";

const BUILTIN_MEMBERS = new Set([
  "push",
  "pop",
  "shift",
  "unshift",
  "splice",
  "slice",
  "concat",
  "join",
  "reverse",
  "sort",
  "indexOf",
  "lastIndexOf",
  "includes",
  "find",
  "findIndex",
  "findLast",
  "findLastIndex",
  "filter",
  "map",
  "flat",
  "flatMap",
  "forEach",
  "reduce",
  "reduceRight",
  "some",
  "every",
  "fill",
  "copyWithin",
  "entries",
  "keys",
  "values",
  "at",
  "toString",
  "toLocaleString",
  "then",
  "catch",
  "finally",
  "hasOwnProperty",
  "valueOf",
  "trim",
  "trimStart",
  "trimEnd",
  "split",
  "replace",
  "replaceAll",
  "match",
  "matchAll",
  "search",
  "toLowerCase",
  "toUpperCase",
  "startsWith",
  "endsWith",
  "padStart",
  "padEnd",
  "repeat",
  "charAt",
  "charCodeAt",
  "codePointAt",
  "subarray",
  "set",
  "get",
  "has",
  "delete",
  "add",
  "clear",
  "append",
  "getTime",
  "toISOString",
  "toJSON",
]);

const STATIC_REPLACE_MEMBERS =
  /(?:Array|Object|JSON|Math|Reflect|Promise)\.(?:keys|values|entries|parse|stringify|assign|freeze|now|random|from|of|all|race|resolve|reject)\s*=(?!=)/;

const PROTOTYPE_ASSIGN =
  /\b(Array|Object|String|Number|Boolean|Promise|RegExp|Map|Set|WeakMap|WeakSet|JSON|Math|Reflect|Buffer|URL|URLSearchParams|Headers|Request|Response|Blob|Date)\.prototype\.([A-Za-z_$][\w$]*)\s*=(?!=)/g;

const PROTOTYPE_DELETE =
  /\bdelete\s+(?:Array|Object|String|Promise|RegExp|Map|Set|JSON|Math)\.prototype\.[A-Za-z_$][\w$]*/;

const FILE_SPECIAL_ENV = /^\.env(?:\..+)?$/;
const ENV_TEMPLATE_SUFFIX = /\.(?:example|sample|template|dist)$/;
const SOURCE_EXT = /\.(?:[cm]?[jt]sx?)$/;
const JS_EXT = /\.(?:jsx?|[cm]js)$/;

function isSourcePath(path: string): boolean {
  return SOURCE_EXT.test(path) && !path.startsWith("node_modules/");
}

function isEnvFile(path: string): boolean {
  const base = baseName(path);
  return FILE_SPECIAL_ENV.test(base) && !ENV_TEMPLATE_SUFFIX.test(base);
}

function baseName(path: string): string {
  const index = path.lastIndexOf("/");
  return index === -1 ? path : path.slice(index + 1);
}

function dirName(path: string): string {
  const index = path.lastIndexOf("/");
  return index === -1 ? "" : path.slice(0, index);
}

function normalizePath(raw: string): string {
  return raw.trim().replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+$/, "");
}

function resolveRelative(dir: string, relative: string): string | null {
  if (
    !relative ||
    relative.startsWith("/") ||
    relative.startsWith("~") ||
    /^[A-Za-z]:[\\/]/.test(relative) ||
    relative.startsWith("http:") ||
    relative.startsWith("https:") ||
    relative.startsWith("$bunfs")
  ) {
    return null;
  }
  const parts = dir ? dir.split("/") : [];
  const segments = relative.replace(/\\/g, "/").split("/");
  const out: string[] = [...parts];
  for (const segment of segments) {
    if (!segment || segment === ".") continue;
    if (segment === "..") {
      if (out.length === 0) return null;
      out.pop();
    } else {
      out.push(segment);
    }
  }
  if (out.length === 0) return null;
  return out.join("/");
}

function shellQuote(value: string): string {
  if (/^[A-Za-z0-9_./:@%+=,-]+$/.test(value)) return value;
  return `'${value.replace(/'/g, "'\\''")}'`;
}

export function parseRepoInput(
  input: string,
):
  | { ok: true; files: RepoFile[]; lines: number }
  | { ok: false; error: string; line?: number; column?: number } {
  const normalized = input.replace(/\r\n|\r/g, "\n");
  const rawLines = normalized.split("\n");
  const hasHeader = rawLines.some((line) => FILE_HEADER.test(line));

  if (!hasHeader) {
    return {
      ok: true,
      files: [{ path: "src/index.ts", content: normalized }],
      lines: rawLines.length,
    };
  }

  const files: RepoFile[] = [];
  let current: { path: string; lines: string[] } | null = null;

  for (let index = 0; index < rawLines.length; index += 1) {
    const line = rawLines[index] ?? "";
    const match = FILE_HEADER.exec(line);
    if (match) {
      const rawPath = match[1] ?? "";
      if (rawPath.trim().length === 0) {
        return {
          ok: false,
          error: "File header is missing a path.",
          line: index + 1,
          column: line.indexOf("file:") + 1,
        };
      }
      const path = normalizePath(rawPath);
      if (path.length === 0 || path.includes("\0")) {
        return {
          ok: false,
          error: "File header path is not valid.",
          line: index + 1,
          column: 1,
        };
      }
      if (current) files.push({ path: current.path, content: current.lines.join("\n") });
      current = { path, lines: [] };
      continue;
    }
    if (!current) {
      if (line.trim().length > 0) {
        return {
          ok: false,
          error:
            'Content appears before the first "--- file: path ---" header. Add a file header or paste one file with no headers.',
          line: index + 1,
          column: 1,
        };
      }
      continue;
    }
    current.lines.push(line);
  }

  if (current) files.push({ path: current.path, content: current.lines.join("\n") });

  if (files.length === 0) {
    return { ok: false, error: "No files found in the input. Add at least one file header." };
  }

  return { ok: true, files, lines: rawLines.length };
}

type ReadArg = { kind: "literal"; value: string } | { kind: "dynamic" } | { kind: "skip" };

function extractFirstArg(line: string, openParenIndex: number): ReadArg {
  const rest = line.slice(openParenIndex + 1).trimStart();
  if (!rest) return { kind: "skip" };
  if (/^\d/.test(rest)) return { kind: "skip" };
  if (/^new\s+URL\s*\(/.test(rest)) {
    const urlMatch = /^new\s+URL\s*\(\s*(["'`])([^"'`]*)\1/.exec(rest);
    if (!urlMatch) return { kind: "dynamic" };
    const value = urlMatch[2] ?? "";
    if (value.includes("${")) return { kind: "dynamic" };
    return { kind: "literal", value };
  }
  const quote = rest[0];
  if (quote === '"' || quote === "'") {
    const end = rest.indexOf(quote, 1);
    if (end === -1) return { kind: "dynamic" };
    return { kind: "literal", value: rest.slice(1, end) };
  }
  if (quote === "`") {
    const end = rest.indexOf("`", 1);
    if (end === -1) return { kind: "dynamic" };
    const inner = rest.slice(1, end);
    if (inner.includes("${")) return { kind: "dynamic" };
    return { kind: "literal", value: inner };
  }
  if (/^(?:import\.meta|__dirname|__filename|process\.execPath)/.test(rest)) {
    return { kind: "skip" };
  }
  return { kind: "dynamic" };
}

function isLiteralImportArg(arg: string): boolean {
  const trimmed = arg.trim();
  const quote = trimmed[0];
  if (quote !== '"' && quote !== "'" && quote !== "`") return false;
  const end = trimmed.indexOf(quote, 1);
  if (end === -1) return false;
  const inner = trimmed.slice(1, end);
  if (quote === "`" && inner.includes("${")) return false;
  const rest = trimmed.slice(end + 1).trim();
  return rest.length === 0 || rest.startsWith(",") || rest.startsWith(")");
}

function hasFolderPrefix(arg: string): boolean {
  const trimmed = arg.trim();
  const quote = trimmed[0];
  if (quote !== '"' && quote !== "'" && quote !== "`") return false;
  const end = trimmed.indexOf(quote, 1);
  if (end === -1) return false;
  const literal = trimmed.slice(1, end);
  return literal.includes("/");
}

interface ScanState {
  findings: Finding[];
  assets: string[];
  hasEnvFile: boolean;
  hasBunfig: boolean;
  hasPreload: boolean;
  hasOtelSource: boolean;
  needsCodeFromDisk: boolean;
  hasTsConfig: boolean;
  packageEntryHint: string | null;
  jitLibraries: Set<string>;
  totalFindings: number;
}

function push(state: ScanState, finding: Finding): void {
  state.totalFindings += 1;
  if (state.findings.length < MAX_FINDINGS) state.findings.push(finding);
}

function addAsset(state: ScanState, path: string | null): string | null {
  if (!path) return null;
  if (path.startsWith("node_modules/")) return null;
  if (!state.assets.includes(path)) state.assets.push(path);
  return path;
}

function scanPackageJson(file: RepoFile, state: ScanState): void {
  let parsed: unknown;
  try {
    parsed = JSON.parse(file.content);
  } catch (error) {
    push(state, {
      code: "PACKAGE_JSON_INVALID",
      severity: "warning",
      file: file.path,
      line: 1,
      column: 1,
      message: `package.json could not be parsed (${error instanceof Error ? error.message : "invalid JSON"}); dependency notes are skipped.`,
      fix: "Fix the JSON syntax so the readiness report can read dependencies, sideEffects, and entry fields.",
    });
    return;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return;
  const record = parsed as Record<string, unknown>;

  if (record.sideEffects === false) {
    push(state, {
      code: "SIDE_EFFECTS_FALSE",
      severity: "note",
      file: file.path,
      line: 1,
      column: 1,
      message:
        '"sideEffects": false lets bun compile drop side-effect-only imports of your own files, while bun run keeps them.',
      fix: 'Remove "sideEffects": false or keep files with side effects listed (for example "sideEffects": ["./src/polyfills.ts"]).',
      docs: `${COMPAT_DOCS}#sideeffects-false`,
    });
  }

  const depNames = new Set<string>();
  for (const field of ["dependencies", "devDependencies", "optionalDependencies"]) {
    const value = record[field];
    if (value && typeof value === "object" && !Array.isArray(value)) {
      for (const name of Object.keys(value as Record<string, unknown>)) depNames.add(name);
    }
  }

  const otelDeps = [...depNames].filter((name) =>
    /^@opentelemetry\/(?:sdk-node|auto-instrumentations-node|instrumentation-)/.test(name),
  );
  if (otelDeps.length > 0 && !state.hasOtelSource) {
    push(state, {
      code: "OTEL_DEPENDENCY",
      severity: "warning",
      file: file.path,
      line: 1,
      column: 1,
      message: `OpenTelemetry auto-instrumentation packages are installed (${otelDeps.join(", ")}); tracers that patch modules as they load instrument nothing in an AOT executable.`,
      fix: "Remove the auto-instrumentation startup or build with --no-aot if you rely on it.",
      docs: `${COMPAT_DOCS}#loader-hooks-and-the-module-cache`,
    });
  }

  for (const name of depNames) {
    if (name === "zod" || name === "ajv" || name === "fast-json-stringify" || name === "elysia") {
      state.jitLibraries.add(name);
    }
  }

  const bin = record.bin;
  const hint =
    (typeof bin === "string" && bin) ||
    (typeof record.module === "string" && record.module) ||
    (typeof record.main === "string" && record.main) ||
    (typeof bin === "object" &&
    bin &&
    !Array.isArray(bin) &&
    typeof Object.values(bin)[0] === "string"
      ? (Object.values(bin)[0] as string)
      : null);
  if (hint) state.packageEntryHint = hint;
}

function scanBunfig(file: RepoFile, state: ScanState): void {
  state.hasBunfig = true;
  const lines = file.content.split(/\r\n|\n|\r/);
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    const match = /^(\s*)preload\s*=/.exec(line);
    if (!match) continue;
    state.hasPreload = true;
    push(state, {
      code: "BUNFIG_PRELOAD",
      severity: "error",
      file: file.path,
      line: index + 1,
      column: line.indexOf("preload") + 1,
      message:
        "preload in bunfig.toml is not run by a compiled executable, even when bunfig loading is enabled.",
      fix: "Import the preloaded file from your entry point, or build with --compile-autoload-bunfig and --compile-inspector. Use --no-aot only if you need the old JIT behavior.",
      docs: `${COMPAT_DOCS}#not-supported`,
    });
  }
}

function scanSourceFile(file: RepoFile, state: ScanState): void {
  const lines = file.content.split(/\r\n|\n|\r/);
  const dir = dirName(file.path);
  let sawOtel = false;
  let sawBuildPaths = false;
  let sawNodeEnv = false;
  let sawJsNote = false;
  let sawErrorMatch = false;

  if (JS_EXT.test(file.path) && !sawJsNote) {
    sawJsNote = true;
    push(state, {
      code: "JS_NOT_TYPE_CHECKED",
      severity: "note",
      file: file.path,
      line: 1,
      column: 1,
      message:
        "JavaScript files are not type checked by bun compile, even with checkJs; types are what let AOT replace property lookups with fixed offsets.",
      fix: "Rename hot modules to .ts and add types where `bun compile --explain` reports slow lookups.",
      docs: AOT_DOCS,
    });
  }

  for (let index = 0; index < lines.length; index += 1) {
    const raw = lines[index] ?? "";
    const line = raw;
    const lineNo = index + 1;
    const trimmed = line.trim();
    if (
      trimmed.length === 0 ||
      trimmed.startsWith("//") ||
      trimmed.startsWith("/*") ||
      trimmed.startsWith("*")
    ) {
      continue;
    }

    if (
      !sawOtel &&
      /@opentelemetry\/(?:auto-instrumentations-node|sdk-node|instrumentation[^"'\s]*)|getNodeAutoInstrumentations|\bNodeSDK\b/.test(
        line,
      )
    ) {
      sawOtel = true;
      state.hasOtelSource = true;
      push(state, {
        code: "OTEL_LOADER_HOOKS",
        severity: "error",
        file: file.path,
        line: lineNo,
        column: line.search(/@opentelemetry|getNodeAutoInstrumentations|NodeSDK/) + 1,
        message:
          "OpenTelemetry auto-instrumentation patches modules as they load, so it instruments nothing in a bun compile executable.",
        fix: "Remove the auto-instrumentation and NodeSDK startup, or build with --no-aot (--aot-allow-code-from-disk does not help; the hook still does not see your compiled modules).",
        docs: `${COMPAT_DOCS}#loader-hooks-and-the-module-cache`,
        requiresNoAot: true,
      });
    }

    const hookMatch =
      /\bBun\.plugin\s*\(|\bModule\._resolveFilename\b|\bModule\._extensions\b|\bModule\._load\b|\brequire\.extensions\b/.exec(
        line,
      );
    if (hookMatch) {
      push(state, {
        code: "MODULE_LOADER_HOOK",
        severity: "error",
        file: file.path,
        line: lineNo,
        column: (hookMatch.index ?? 0) + 1,
        message:
          "Runtime hooks into the module loader do not see statically resolved imports in an AOT executable.",
        fix: "Remove the runtime hook; use tsconfig paths or package.json imports for aliases, pass plugins to Bun.build, or build with --no-aot.",
        tsCode: "TS100080",
        docs: `${COMPAT_DOCS}#loader-hooks-and-the-module-cache`,
        requiresNoAot: true,
        limitsTrim: true,
      });
    }

    PROTOTYPE_ASSIGN.lastIndex = 0;
    let protoMatch = PROTOTYPE_ASSIGN.exec(line);
    let builtinFlagged = false;
    while (protoMatch) {
      const member = protoMatch[2] ?? "";
      if (BUILTIN_MEMBERS.has(member)) {
        push(state, {
          code: "BUILTIN_PATCH",
          severity: "error",
          file: file.path,
          line: lineNo,
          column: (protoMatch.index ?? 0) + 1,
          message: `Compiled code calls built-in methods directly; replacing an existing built-in member (${protoMatch[1]}.prototype.${member}) stops the build or throws TypeError.`,
          fix: "Add a new method or polyfill with ??= instead of replacing an existing member, or build with --no-aot.",
          tsCode: "TS100014",
          docs: `${COMPAT_DOCS}#built-in-objects-are-read-only`,
          requiresNoAot: true,
        });
        builtinFlagged = true;
        break;
      }
      protoMatch = PROTOTYPE_ASSIGN.exec(line);
    }
    if (!builtinFlagged && (PROTOTYPE_DELETE.test(line) || STATIC_REPLACE_MEMBERS.test(line))) {
      push(state, {
        code: "BUILTIN_PATCH",
        severity: "error",
        file: file.path,
        line: lineNo,
        column: 1,
        message:
          "Compiled code calls built-in methods directly; deleting or replacing an existing built-in member stops the build or throws TypeError.",
        fix: "Add a new member instead of replacing one, or build with --no-aot.",
        tsCode: "TS100014",
        docs: `${COMPAT_DOCS}#built-in-objects-are-read-only`,
        requiresNoAot: true,
      });
    }

    if (/(?<![.\w$])eval\s*\(|\bnew\s+Function\s*\(|(?<![.\w$])Function\s*\(/.test(line)) {
      push(state, {
        code: "EVAL_OR_FUNCTION",
        severity: "warning",
        file: file.path,
        line: lineNo,
        column: line.search(/eval\s*\(|Function\s*\(/) + 1,
        message:
          "Code generated from a string is interpreted in an AOT executable (there is no JIT), and it prevents --trim from removing dynamic APIs.",
        fix: "Keep string-generated code out of hot paths; pass --no-aot if a hot dependency needs new Function.",
        docs: `${COMPAT_DOCS}#code-from-strings`,
        limitsTrim: true,
      });
    }

    const importCall = /(?<![.\w$])import\s*\(\s*([^)]{0,200})/.exec(line);
    if (importCall) {
      const arg = importCall[1] ?? "";
      if (!isLiteralImportArg(arg)) {
        const folder = hasFolderPrefix(arg);
        if (!folder) state.needsCodeFromDisk = true;
        push(state, {
          code: "DYNAMIC_IMPORT",
          severity: "warning",
          file: file.path,
          line: lineNo,
          column: (importCall.index ?? 0) + 1,
          message: folder
            ? "Dynamic import path is computed; the build includes matching files under the literal folder prefix (TS100064). Verify the folder and extension."
            : "Dynamic import path is computed with no folder prefix, so the build includes no files and the import fails with ERR_MODULE_NOT_FOUND.",
          fix: folder
            ? "Keep a folder prefix and a literal extension, pass each plugin file as another entry point, or build with --aot-allow-code-from-disk."
            : "Start the path with a folder and extension so the build includes matching files, or build with --aot-allow-code-from-disk.",
          tsCode: "TS100064",
          docs: `${COMPAT_DOCS}#dynamic-imports`,
          limitsTrim: true,
        });
      }
    }

    const requireCall = /(?<![.\w$])require\s*\(\s*([^)]{0,200})/.exec(line);
    if (requireCall) {
      const arg = requireCall[1] ?? "";
      if (!isLiteralImportArg(arg)) {
        const folder = hasFolderPrefix(arg);
        if (!folder) state.needsCodeFromDisk = true;
        push(state, {
          code: "DYNAMIC_REQUIRE",
          severity: "warning",
          file: file.path,
          line: lineNo,
          column: (requireCall.index ?? 0) + 1,
          message: folder
            ? "Dynamic require path is computed; the build includes matching files under the literal folder prefix (TS100064)."
            : "Dynamic require path is computed; optional dependencies inside try/catch still work, but a module that is not included throws MODULE_NOT_FOUND.",
          fix: "Import the module by name, start the path with a folder and extension, or build with --aot-allow-code-from-disk.",
          tsCode: "TS100064",
          docs: `${COMPAT_DOCS}#dynamic-imports`,
          limitsTrim: true,
        });
      }
    }

    const workerCall = /\bnew\s+Worker\s*\(\s*([^)]{0,200})/.exec(line);
    if (workerCall) {
      const arg = workerCall[1] ?? "";
      if (!isLiteralImportArg(arg)) {
        state.needsCodeFromDisk = true;
        push(state, {
          code: "DYNAMIC_WORKER",
          severity: "warning",
          file: file.path,
          line: lineNo,
          column: (workerCall.index ?? 0) + 1,
          message: "The build can't tell which file a Worker starts from (TS100082).",
          fix: "Pass the Worker file as another entry point, use a literal path, or build with --aot-allow-code-from-disk.",
          tsCode: "TS100082",
          docs: `${COMPAT_DOCS}#dynamic-imports`,
          limitsTrim: true,
        });
      }
    }

    const readMatch =
      /\b(?:Bun\.file|(?:fs\.)?readFileSync|(?:fs\.)?readFile|(?:fs\.)?createReadStream)\s*\(/.exec(
        line,
      );
    if (readMatch) {
      const openIndex = line.indexOf("(", readMatch.index ?? 0);
      const arg = extractFirstArg(line, openIndex);
      if (arg.kind === "literal") {
        const asset = addAsset(state, resolveRelative(dir, arg.value));
        push(state, {
          code: "UNEMBEDDED_READ",
          severity: "warning",
          file: file.path,
          line: lineNo,
          column: (readMatch.index ?? 0) + 1,
          message: asset
            ? `Files read with node:fs or Bun.file() are not included in a bun compile executable; ${asset} fails with ENOENT at runtime.`
            : "Files read with node:fs or Bun.file() are not included in a bun compile executable unless they are embedded.",
          fix: asset
            ? `Embed the file with --asset ./${asset} (or import it), or ship it next to the executable and read it from process.execPath.`
            : "Embed the file with --asset, import it, or read it from next to process.execPath. Absolute paths are never embedded.",
          tsCode: "TS100098",
          docs: `${COMPAT_DOCS}#files-beside-your-code`,
        });
      } else if (arg.kind === "dynamic") {
        if (!/process\.execPath|import\.meta\.path|__filename/.test(line)) {
          push(state, {
            code: "UNEMBEDDED_READ_DYNAMIC",
            severity: "warning",
            file: file.path,
            line: lineNo,
            column: (readMatch.index ?? 0) + 1,
            message:
              "Computed file read path; the build cannot see and embed which file you read, so the read fails with ENOENT.",
            fix: "Pass the file or folder with --asset, and resolve it from import.meta.dirname/url or next to process.execPath.",
            tsCode: "TS100098",
            docs: `${COMPAT_DOCS}#files-beside-your-code`,
          });
        }
      }
    }

    const jsonParse = /\bJSON\.parse\s*\(/.exec(line);
    if (jsonParse) {
      const anyCast = /:\s*any\b|\bas\s+any\b/.test(line);
      push(state, {
        code: "UNTYPED_JSON_PARSE",
        severity: anyCast ? "warning" : "note",
        file: file.path,
        line: lineNo,
        column: (jsonParse.index ?? 0) + 1,
        message: anyCast
          ? "The compiler can't tell what JSON.parse() returns; declarations typed any make every property read a lookup."
          : "JSON.parse() returns an object the compiler knows nothing about; loops that read its fields do a lookup on every access.",
        fix: "Take the parsed value as unknown, validate it, and copy the fields you need into a typed object or class; then run `bun compile --explain` to confirm no warning remains.",
        docs: `${EXPLAIN_DOCS}#builtin-result`,
      });
    }

    if (
      /\bfrom\s+["']bun:ffi["']|\brequire\s*\(\s*["']bun:ffi["']|["'][^"'\n]*\.node["']/.test(line)
    ) {
      push(state, {
        code: "NATIVE_CODE",
        severity: "warning",
        file: file.path,
        line: lineNo,
        column: 1,
        message: "bun:ffi and native addons block --trim from removing unused APIs.",
        fix: "Expect a larger binary; --trim still drops unused Bun and Node APIs. Pass shared libraries with --asset or ship them next to the executable.",
        docs: SIZE_DOCS,
        limitsTrim: true,
      });
    }

    if (
      /\bfrom\s+["']node:vm["']|\brequire\s*\(\s*["']node:vm["']|\brequire\s*\(\s*["']vm["']|\bnew\s+vm\./.test(
        line,
      )
    ) {
      push(state, {
        code: "RUNTIME_CODE",
        severity: "warning",
        file: file.path,
        line: lineNo,
        column: 1,
        message:
          "node:vm runs code the compiler can't see, and it blocks --trim from removing unused APIs.",
        fix: "Remove node:vm if you do not need it; otherwise accept a larger trimmed binary and test that path in a compiled build.",
        docs: SIZE_DOCS,
        limitsTrim: true,
      });
    }

    if (/\bwith\s*:?\s*\{\s*type\s*:\s*["']macro["']\s*\}/.test(line)) {
      push(state, {
        code: "MACRO_IMPORT",
        severity: "error",
        file: file.path,
        line: lineNo,
        column: 1,
        message: "Macros are not supported by bun compile AOT.",
        fix: "Build with --no-aot or replace the macro with a build plugin.",
        docs: `${COMPAT_DOCS}#not-supported`,
        requiresNoAot: true,
      });
    }

    if (!sawBuildPaths && /\b__dirname\b|\b__filename\b/.test(line)) {
      sawBuildPaths = true;
      push(state, {
        code: "BUILD_PATH_GLOBALS",
        severity: "note",
        file: file.path,
        line: lineNo,
        column: line.search(/__dirname|__filename/) + 1,
        message:
          "__dirname and __filename point to the build machine path; import.meta.dirname/import.meta.url point inside the executable at /$bunfs/root/... and process.execPath is the binary.",
        fix: "Use import.meta.dirname/import.meta.url for embedded files, or process.execPath for files shipped next to the executable.",
        docs: `${COMPAT_DOCS}#paths`,
      });
    }

    if (!sawNodeEnv && /\bprocess\.env\.NODE_ENV\b/.test(line)) {
      sawNodeEnv = true;
      push(state, {
        code: "NODE_ENV_BAKED",
        severity: "note",
        file: file.path,
        line: lineNo,
        column: line.search(/process\.env\.NODE_ENV/) + 1,
        message:
          'The build replaces process.env.NODE_ENV with "production" even if you set it when you build; destructured reads such as const { NODE_ENV } = process.env still read the runtime value.',
        fix: "Use --development only for local builds; read NODE_ENV from a destructured variable or Bun.env if the runtime value matters.",
        docs: `${COMPAT_DOCS}#build-time-constants`,
      });
    }

    if (!sawErrorMatch && /\.message\s*===|\.message\.includes\(|\.message\.match\(/.test(line)) {
      sawErrorMatch = true;
      push(state, {
        code: "ERROR_MESSAGE_MATCH",
        severity: "note",
        file: file.path,
        line: lineNo,
        column: 1,
        message:
          "Error messages that quote your code can be worded differently in a compiled executable.",
        fix: "Check error.name or use instanceof instead of matching error.message.",
        docs: `${COMPAT_DOCS}#error-messages`,
      });
    }

    if (/\bWebAssembly\.(?:instantiate|compile|instantiateStreaming)\s*\(/.test(line)) {
      push(state, {
        code: "RUNTIME_WASM",
        severity: "note",
        file: file.path,
        line: lineNo,
        column: line.indexOf("WebAssembly") + 1,
        message:
          "WebAssembly downloaded or generated at runtime is interpreted and runs much slower than under bun run; static .wasm imports are compiled.",
        fix: "Import the .wasm file or read it by a constant path so the build compiles it.",
        docs: `${COMPAT_DOCS}#webassembly`,
      });
    }
  }
}

function normalizeOptions(raw?: Partial<ReadinessOptions>): ReadinessOptions {
  const merged = { ...DEFAULT_OPTIONS, ...raw };
  const platform = BUILD_PLATFORMS.includes(merged.platform as BuildPlatform)
    ? (merged.platform as BuildPlatform)
    : DEFAULT_OPTIONS.platform;
  const allowCodeFromDisk = CODE_FROM_DISK_MODES.includes(
    merged.allowCodeFromDisk as CodeFromDiskMode,
  )
    ? (merged.allowCodeFromDisk as CodeFromDiskMode)
    : DEFAULT_OPTIONS.allowCodeFromDisk;
  const harden = HARDEN_MODES.includes(merged.harden as HardenMode)
    ? (merged.harden as HardenMode)
    : DEFAULT_OPTIONS.harden;
  const explain = EXPLAIN_MODES.includes(merged.explain as ExplainMode)
    ? (merged.explain as ExplainMode)
    : DEFAULT_OPTIONS.explain;
  return {
    entry:
      typeof merged.entry === "string" && merged.entry.trim()
        ? merged.entry.trim()
        : DEFAULT_OPTIONS.entry,
    outfile:
      typeof merged.outfile === "string" && merged.outfile.trim()
        ? merged.outfile.trim()
        : DEFAULT_OPTIONS.outfile,
    platform,
    trim: Boolean(merged.trim),
    allowCodeFromDisk,
    autoloadDotenv: Boolean(merged.autoloadDotenv),
    autoloadBunfig: Boolean(merged.autoloadBunfig),
    harden,
    explain,
    forceNoAot: Boolean(merged.forceNoAot),
  };
}

interface CommandParts {
  aotCommand: string;
  jitCommand: string;
  preflightCommand: string;
  flags: string[];
}

function hardenFlag(harden: HardenMode): string | null {
  if (harden === "both") return "--aot-harden=proof-checks,bounds-checks";
  if (harden === "proof-checks" || harden === "bounds-checks") return `--aot-harden=${harden}`;
  return null;
}

function explainFlag(explain: ExplainMode): string | null {
  if (explain === "text") return "--explain";
  if (explain === "json") return "--explain=json";
  return null;
}

function buildCommands(options: ReadinessOptions, assets: string[], scan: ScanState): CommandParts {
  const flags: string[] = [];
  if (options.trim) flags.push("--trim");
  for (const asset of assets) flags.push(`--asset ./${asset}`);
  const needsFromDisk = scan.needsCodeFromDisk;
  const includeFromDisk =
    options.allowCodeFromDisk === "on" || (options.allowCodeFromDisk === "auto" && needsFromDisk);
  if (includeFromDisk) flags.push("--aot-allow-code-from-disk");
  if (options.autoloadDotenv && scan.hasEnvFile) flags.push("--compile-autoload-dotenv");
  if (options.autoloadBunfig && scan.hasBunfig) flags.push("--compile-autoload-bunfig");
  const harden = hardenFlag(options.harden);
  if (harden) flags.push(harden);
  const explain = explainFlag(options.explain);
  if (explain) flags.push(explain);

  const entry = shellQuote(options.entry);
  const outfile = shellQuote(options.outfile);
  const aotFlags = flags.map((flag) => shellQuoteFlag(flag)).join(" ");
  const aotCommand = `bun compile ${entry} --outfile ${outfile}${aotFlags ? ` ${aotFlags}` : ""}`;

  const jitFlags: string[] = [];
  if (options.trim) jitFlags.push("--trim");
  for (const asset of assets) jitFlags.push(`--asset ./${asset}`);
  if (options.autoloadDotenv && scan.hasEnvFile) jitFlags.push("--compile-autoload-dotenv");
  if (options.autoloadBunfig && scan.hasBunfig) jitFlags.push("--compile-autoload-bunfig");
  const jitTail = jitFlags.map((flag) => shellQuoteFlag(flag)).join(" ");
  const jitCommand = `bun compile --no-aot ${entry} --outfile ${shellQuote(`${options.outfile}-jit`)} --target ${options.platform}${jitTail ? ` ${jitTail}` : ""}`;

  const preflightFlags =
    options.explain === "json" ? "--explain=json" : options.explain === "off" ? "" : "--explain";
  const preflightCommand = `bun check --aot${preflightFlags ? ` ${preflightFlags}` : ""}`;

  return { aotCommand, jitCommand, preflightCommand, flags };
}

function shellQuoteFlag(flag: string): string {
  if (flag.startsWith("--asset ")) {
    const value = flag.slice("--asset ".length);
    return `--asset ${shellQuote(value)}`;
  }
  return flag;
}

function buildScannerScript(options: ReadinessOptions): string {
  const staticFlags: string[] = [];
  if (options.trim) staticFlags.push("--trim");
  const harden = hardenFlag(options.harden);
  if (harden) staticFlags.push(harden);
  const explain = explainFlag(options.explain);
  if (explain) staticFlags.push(explain);
  const flagLine = staticFlags.join(" ");

  const dollar = "$";
  const lines = [
    "#!/usr/bin/env bash",
    "# bun-compile-readiness.sh: scan a JS/TS repo for Bun 1.5 bun compile AOT blockers.",
    "# Generated by the Bun 1.5 bun compile AOT Readiness & Flag Builder. Zero dependencies.",
    "# Usage: bash bun-compile-readiness.sh [repo-root]   (default: current directory)",
    "set -u",
    "",
    `ROOT="${dollar}{1:-.}"`,
    `ENTRY=${shellQuote(options.entry)}`,
    `OUTFILE=${shellQuote(options.outfile)}`,
    `TARGET=${options.platform}`,
    `STATIC_FLAGS=${shellQuote(flagLine)}`,
    "EXCLUDES=(--exclude-dir=node_modules --exclude-dir=.git --exclude-dir=dist --exclude-dir=.next --exclude-dir=build)",
    `BASE_FILES=$(grep -rlE "" "$ROOT" --include="*.ts" --include="*.tsx" --include="*.js" --include="*.jsx" --include="*.mjs" --include="*.cjs" "${dollar}{EXCLUDES[@]}" 2>/dev/null || true)`,
    "BLOCKERS=0",
    "WARNINGS=0",
    "",
    "report() {",
    '  printf \'%s  %-24s %s\\n\' "$1" "$2" "$3"',
    "}",
    "",
    "scan() {",
    '  local severity="$1" code="$2" pattern="$3" note="$4" hits=""',
    '  if [ -n "$BASE_FILES" ]; then',
    '    hits=$(printf \'%s\\n\' "$BASE_FILES" | xargs -r grep -nE "$pattern" 2>/dev/null || true)',
    "  fi",
    '  if [ -n "$hits" ]; then',
    '    report "$severity" "$code" "$note"',
    "    printf '%s\\n' \"$hits\" | sed 's/^/    /'",
    '    if [ "$severity" = "error" ]; then BLOCKERS=$((BLOCKERS + 1)); else WARNINGS=$((WARNINGS + 1)); fi',
    "  fi",
    "}",
    "",
    "scan error OTEL_LOADER_HOOKS '@opentelemetry/(sdk-node|auto-instrumentations-node|instrumentation)|getNodeAutoInstrumentations|NodeSDK' 'Auto-instrumentation instruments nothing in an AOT executable; remove it or build with --no-aot.'",
    "scan error MODULE_LOADER_HOOK 'Bun\\.plugin\\(|Module\\._resolveFilename|Module\\._extensions|require\\.extensions' 'Module loader hooks do not see compiled imports; remove the hook or build with --no-aot.'",
    "scan error BUILTIN_PATCH '(Array|Object|Promise|JSON|Math|Reflect|Buffer|URL)\\.prototype\\.[A-Za-z_$][A-Za-z0-9_$]*[[:space:]]*=[^=]' 'Replacing an existing built-in member throws or stops the build (adding a new method is fine).'",
    "scan error MACRO_IMPORT 'type:[[:space:]]*\"macro\"' 'Macros are not supported by AOT; build with --no-aot or use a build plugin.'",
    "scan warning DYNAMIC_IMPORT 'import\\([[:space:]]*[A-Za-z_$]' 'Computed import() paths need a folder prefix plus extension or --aot-allow-code-from-disk.'",
    "scan warning DYNAMIC_REQUIRE 'require\\([[:space:]]*[A-Za-z_$]' 'Computed require() paths need a folder prefix plus extension or --aot-allow-code-from-disk.'",
    "scan warning DYNAMIC_WORKER 'new[[:space:]]+Worker\\([[:space:]]*[A-Za-z_$]' 'Computed Worker paths need the Worker file as another entry point or --aot-allow-code-from-disk.'",
    "scan warning UNEMBEDDED_READ 'Bun\\.file\\(|readFileSync\\(|readFile\\(|createReadStream\\(' 'Files read with node:fs or Bun.file() are not embedded; add --asset for each file path.'",
    "scan warning UNTYPED_JSON_PARSE 'JSON\\.parse\\(' 'Copy parsed fields into typed objects so the compiler can use fixed offsets (see bun compile --explain).'",
    "scan warning EVAL_OR_FUNCTION 'eval\\(|new Function\\(|(^|[^.[:alnum:]_])Function\\(' 'Code from strings is interpreted and blocks --trim; keep it out of hot paths or build with --no-aot.'",
    "scan warning NATIVE_CODE 'bun:ffi|\\.node\"' 'Native addons block --trim from removing unused APIs; ship shared libraries next to the executable.'",
    "scan warning NODE_VM 'node:vm|from[[:space:]]*\"vm\"' 'node:vm runs unseen code and blocks --trim from removing unused APIs.'",
    "scan note BUILD_PATH_GLOBALS '__dirname|__filename' '__dirname/__filename point to the build path; use import.meta.dirname/url or process.execPath.'",
    "scan note NODE_ENV_BAKED 'process\\.env\\.NODE_ENV' 'process.env.NODE_ENV is baked to production unless read via destructuring or Bun.env.'",
    "",
    'if [ -f "$ROOT/.env" ] || ls "$ROOT"/.env.* >/dev/null 2>&1; then',
    '  report warning ENV_FILE_PRESENT ".env found; executables ignore it unless built with --compile-autoload-dotenv (set NODE_ENV=production at runtime for .env.production)."',
    "  WARNINGS=$((WARNINGS + 1))",
    "fi",
    'if [ -f "$ROOT/bunfig.toml" ]; then',
    '  report warning BUNFIG_PRESENT "bunfig.toml found; add --compile-autoload-bunfig, and import preloaded files from your entry point."',
    "  WARNINGS=$((WARNINGS + 1))",
    '  grep -nE "^[[:space:]]*preload[[:space:]]*=" "$ROOT/bunfig.toml" 2>/dev/null | sed \'s/^/    /\' || true',
    "fi",
    "",
    'if [ -n "$BASE_FILES" ]; then',
    '  READS=$(printf \'%s\\n\' "$BASE_FILES" | xargs -r grep -hoE "(Bun\\.file|readFileSync|readFile)\\([[:space:]]*[\\"\'][^\\"\']+" 2>/dev/null | sed -E "s/^[^(]*\\([[:space:]]*[\\"\']//" | sort -u || true)',
    '  if [ -n "$READS" ]; then',
    '    echo "Candidate asset paths (verify and resolve them, then pass --asset ./<path>):"',
    "    printf '%s\\n' \"$READS\" | sed 's/^/    /'",
    "  fi",
    "fi",
    "",
    'printf "\\nSummary: %d blocker(s), %d warning(s)\\n" "$BLOCKERS" "$WARNINGS"',
    'if [ "$BLOCKERS" -eq 0 ]; then',
    '  printf "Recommended AOT command (verify the flags):\\n  bun compile %s --outfile %s %s\\n" "$ENTRY" "$OUTFILE" "$STATIC_FLAGS"',
    "else",
    '  printf "AOT blockers found. Fix them first, or build with the JIT bundle:\\n  bun compile --no-aot %s --outfile %s-jit --target %s\\n" "$ENTRY" "$OUTFILE" "$TARGET"',
    "fi",
    'printf "JIT comparison:\\n  bun compile --no-aot %s --outfile %s-jit --target %s\\n" "$ENTRY" "$OUTFILE" "$TARGET"',
    'printf "Preflight (no build):\\n  bun check --aot --explain\\n"',
    "",
  ];
  return lines.join("\n");
}

function formatReport(args: {
  options: ReadinessOptions;
  verdict: ReadinessVerdict;
  verdictLabel: string;
  command: string;
  aotCommand: string;
  jitCommand: string;
  preflightCommand: string;
  findings: Finding[];
  assets: string[];
  flags: string[];
  notes: string[];
  stats: ReadinessStats;
}): string {
  const lines: string[] = [];
  lines.push("Bun 1.5 bun compile AOT readiness report");
  lines.push(`Verdict: ${args.verdictLabel}`);
  lines.push(`Entry: ${args.options.entry}`);
  lines.push(`Outfile: ${args.options.outfile}`);
  lines.push(`Target platform: ${args.options.platform}`);
  lines.push(
    `Files scanned: ${args.stats.files} (${args.stats.lines} lines) · errors: ${args.stats.errors} · warnings: ${args.stats.warnings} · notes: ${args.stats.notes}`,
  );
  lines.push("");
  lines.push(
    args.verdict === "blocked"
      ? "Recommended command (JIT fallback -- fix blockers first for AOT):"
      : "Recommended command:",
  );
  lines.push(`  ${args.command}`);
  lines.push("");
  lines.push("AOT command:");
  lines.push(`  ${args.aotCommand}`);
  lines.push("");
  if (args.command !== args.jitCommand) {
    lines.push("JIT comparison command:");
    lines.push(`  ${args.jitCommand}`);
    lines.push("");
  }
  lines.push("Preflight (type checks and slow-line report, no build):");
  lines.push(`  ${args.preflightCommand}`);
  lines.push("");
  lines.push(`Assets to embed (${args.assets.length}):`);
  if (args.assets.length === 0) {
    lines.push("  (none detected)");
  } else {
    for (const asset of args.assets) lines.push(`  --asset ./${asset}`);
  }
  lines.push("");
  lines.push(`Flags (${args.flags.length}):`);
  lines.push(args.flags.length === 0 ? "  (none)" : `  ${args.flags.join(" ")}`);
  lines.push("");
  lines.push(`Findings (${args.stats.errors + args.stats.warnings + args.stats.notes})`);
  if (args.findings.length === 0) {
    lines.push("  No blockers or warnings detected in the pasted files.");
  } else {
    for (const finding of args.findings) {
      const ts = finding.tsCode ? ` (${finding.tsCode})` : "";
      lines.push(
        `  [${finding.severity}] ${finding.code}${ts} ${finding.file}:${finding.line}:${finding.column}`,
      );
      lines.push(`    ${finding.message}`);
      lines.push(`    fix: ${finding.fix}`);
      if (finding.docs) lines.push(`    docs: ${finding.docs}`);
    }
  }
  lines.push("");
  lines.push("Notes and trade-offs:");
  for (const note of args.notes) lines.push(`  - ${note}`);
  lines.push("");
  lines.push("Warmed-JIT trade-off (Bun 1.5 release benchmarks, Linux x64):");
  lines.push(
    "  Express: 22 ms vs 78 ms startup, 53 MiB vs 88 MiB peak memory, 11% slower after warm-up.",
  );
  lines.push(
    "  Fastify: 22 ms vs 103 ms startup, 51 MiB vs 88 MiB peak memory, 20% slower after warm-up.",
  );
  lines.push(
    "  Hello world size: bun compile 69.5 MB (19.4 MB with --trim) vs bun build --compile 160.5 MB.",
  );
  lines.push("  Harden flags slow tight loops: proof-checks about 5x, bounds-checks about 1.7x.");
  lines.push("  --aot-order profile: one large CLI cold start dropped from 1.67 s to 0.69 s.");
  return lines.join("\n");
}

export function analyzeCompileReadiness(
  input: string,
  rawOptions?: Partial<ReadinessOptions>,
): ReadinessResult {
  if (typeof input !== "string" || input.trim().length === 0) {
    return {
      ok: false,
      error:
        "Paste at least one JS/TS file (or click Load Example) to check bun compile readiness.",
    };
  }
  if (input.length > MAX_INPUT_CHARS) {
    return {
      ok: false,
      error: `Input is too large (${input.length.toLocaleString("en-US")} characters). The limit is ${MAX_INPUT_CHARS.toLocaleString("en-US")} characters.`,
    };
  }
  const parsed = parseRepoInput(input);
  if (!parsed.ok) return parsed;

  const options = normalizeOptions(rawOptions);
  if (/[\r\n\0]/.test(options.entry) || /[\r\n\0]/.test(options.outfile)) {
    return { ok: false, error: "Entry point and outfile must be single-line paths." };
  }

  const scan: ScanState = {
    findings: [],
    assets: [],
    hasEnvFile: false,
    hasBunfig: false,
    hasPreload: false,
    hasOtelSource: false,
    needsCodeFromDisk: false,
    hasTsConfig: false,
    packageEntryHint: null,
    jitLibraries: new Set(),
    totalFindings: 0,
  };

  for (const file of parsed.files) {
    const base = baseName(file.path).toLowerCase();
    if (base === "tsconfig.json") {
      scan.hasTsConfig = true;
      continue;
    }
    if (isEnvFile(file.path)) {
      scan.hasEnvFile = true;
      push(scan, {
        code: "ENV_FILE_PRESENT",
        severity: "warning",
        file: file.path,
        line: 1,
        column: 1,
        message: "A compiled executable does not read .env from the working directory by default.",
        fix: options.autoloadDotenv
          ? "Keep --compile-autoload-dotenv in the build command (and set NODE_ENV=production at runtime to read .env.production), or inject real environment variables from the host."
          : "Enable --compile-autoload-dotenv in the options, or inject real environment variables from the host. For .env.production, also set NODE_ENV=production at runtime.",
        docs: `${COMPAT_DOCS}#config-files`,
      });
      continue;
    }
    if (base === "bunfig.toml") {
      scanBunfig(file, scan);
      continue;
    }
    if (base === "package.json" && file.path === "package.json") {
      scanPackageJson(file, scan);
      continue;
    }
    if (isSourcePath(file.path)) {
      scanSourceFile(file, scan);
    }
  }

  if (!scan.hasTsConfig) {
    push(scan, {
      code: "NO_TSCONFIG",
      severity: "note",
      file: "tsconfig.json",
      line: 1,
      column: 1,
      message:
        "No tsconfig.json in the input; bun compile type checks with bun check's default options, and folders with different strictNullChecks or lib settings skip type checking.",
      fix: "Add your tsconfig.json to the input so the readiness report matches what tsc sees; type errors stop a bun compile build.",
      docs: AOT_DOCS,
    });
  }

  if (scan.jitLibraries.size > 0) {
    const names = [...scan.jitLibraries].sort();
    const fixes: string[] = [];
    if (names.includes("zod"))
      fixes.push("for zod 4 call z.config({ jitless: true }) before creating schemas");
    if (names.includes("fast-json-stringify") || names.includes("ajv")) {
      fixes.push(
        "for Fastify use app.setSerializerCompiler(() => JSON.stringify) and standalone Ajv validators",
      );
    }
    push(scan, {
      code: "JIT_GENERATED_CODE_LIBRARY",
      severity: "note",
      file: "package.json",
      line: 1,
      column: 1,
      message: `${names.join(", ")} generate hot code with new Function, which is interpreted in an AOT executable.`,
      fix: `${fixes.length > 0 ? `${fixes.join("; ")}; ` : ""}benchmark warmed throughput with \`bun compile --no-aot\` before shipping.`,
      docs: `${COMPAT_DOCS}#code-from-strings`,
    });
  }

  const severityRank: Record<FindingSeverity, number> = { error: 0, warning: 1, note: 2 };
  const findings = [...scan.findings].sort((a, b) => {
    const bySeverity = severityRank[a.severity] - severityRank[b.severity];
    if (bySeverity !== 0) return bySeverity;
    if (a.file !== b.file) return a.file.localeCompare(b.file);
    if (a.line !== b.line) return a.line - b.line;
    if (a.column !== b.column) return a.column - b.column;
    return a.code.localeCompare(b.code);
  });

  const errors = findings.filter((f) => f.severity === "error").length;
  const warnings = findings.filter((f) => f.severity === "warning").length;
  const notesCount = findings.filter((f) => f.severity === "note").length;

  const verdict: ReadinessVerdict =
    errors > 0 ? "blocked" : warnings > 0 ? "ready-with-flags" : "ready";
  const verdictLabel =
    verdict === "blocked"
      ? `Blocked for AOT — ${errors} error(s). Fix them or build with --no-aot.`
      : verdict === "ready-with-flags"
        ? `Ready with flags — ${warnings} warning(s), ${notesCount} note(s).`
        : `Ready for bun compile — no blockers or warnings (${notesCount} note(s)).`;

  const { aotCommand, jitCommand, preflightCommand, flags } = buildCommands(
    options,
    scan.assets,
    scan,
  );
  const command = verdict === "blocked" || options.forceNoAot ? jitCommand : aotCommand;

  const notes: string[] = [];
  if (verdict === "blocked" && !options.forceNoAot) {
    const hard = findings
      .filter((f) => f.requiresNoAot)
      .map((f) => f.code)
      .filter((code, index, list) => list.indexOf(code) === index);
    notes.push(
      `AOT command is withheld until these blockers are fixed: ${hard.join(", ") || "see errors"}. The recommended command is the --no-aot JIT fallback.`,
    );
  }
  notes.push(
    "AOT executables only build for the platform that runs bun compile. Cross-compiling with --target requires --no-aot; run bun compile in CI or a container per target.",
  );
  if (options.trim && findings.some((f) => f.limitsTrim)) {
    notes.push(
      "--trim removes fewer APIs because the build cannot see all code paths (eval, vm, ffi, dynamic imports). It still removes unused Bun and Node APIs.",
    );
  }
  if (scan.assets.length > 0) {
    notes.push(
      "Check each --asset path: workspace packages, linked packages, dotfiles, lockfiles, and symlinks always need --asset, and child processes or Bun.$ need files on disk next to the executable.",
    );
  }
  if (options.allowCodeFromDisk === "off" && scan.needsCodeFromDisk) {
    notes.push(
      "--aot-allow-code-from-disk is off, but a computed import/require/Worker needs it or a literal path. Add the missing files as entry points instead if you keep it off.",
    );
  }
  if (scan.totalFindings > findings.length) {
    notes.push(
      `Only the first ${MAX_FINDINGS} findings are shown; the input contains ${scan.totalFindings} matches in total.`,
    );
  }
  if (scan.packageEntryHint) {
    notes.push(
      `package.json entry hint: ${scan.packageEntryHint}. If you omit the entry point, bun compile uses bin, then module, then main (or index.ts).`,
    );
  }
  notes.push(
    "Type errors stop the build and JavaScript files are not type checked; run the preflight command before committing.",
  );
  notes.push(
    "On macOS, sign the executable after building (bun compile does not codesign it). Breakpoints, macros, and BUN_BE_BUN=1 need --no-aot.",
  );

  const stats: ReadinessStats = {
    files: parsed.files.length,
    lines: parsed.lines,
    errors,
    warnings,
    notes: notesCount,
    assets: scan.assets.length,
    flags: flags.length,
  };

  const scannerScript = buildScannerScript(options);
  const report = formatReport({
    options,
    verdict,
    verdictLabel,
    command,
    aotCommand,
    jitCommand,
    preflightCommand,
    findings,
    assets: scan.assets,
    flags,
    notes,
    stats,
  });

  return {
    ok: true,
    verdict,
    verdictLabel,
    options,
    command,
    aotCommand,
    jitCommand,
    preflightCommand,
    scannerScript,
    report,
    findings,
    assets: scan.assets,
    flags,
    files: parsed.files.map((file) => file.path),
    notes,
    stats,
  };
}

export const SAMPLE_INPUT = `--- file: .env ---
DATABASE_URL=postgres://localhost/app
--- file: bunfig.toml ---
[serve]
port = 3000
--- file: package.json ---
{
  "name": "bun-aot-demo",
  "type": "module",
  "dependencies": {
    "@opentelemetry/sdk-node": "^0.200.0",
    "zod": "^4.0.0"
  }
}
--- file: src/index.ts ---
import fs from "node:fs";
import { NodeSDK } from "@opentelemetry/sdk-node";

const sdk = new NodeSDK({});
sdk.start();

const template = fs.readFileSync(new URL("./template.html", import.meta.url), "utf8");
const saved: any = JSON.parse('{"sku":"B-2","price":10}');
console.log(template, saved.price);

const name = process.argv[2] ?? "hello";
const plugin = await import("./plugins/" + name + ".ts");
console.log(plugin.default);
--- file: src/template.html ---
<p>hello</p>
--- file: src/plugins/hello.ts ---
export default "hello from a plugin";
--- file: tsconfig.json ---
{
  "compilerOptions": {
    "strict": true
  }
}
`;
