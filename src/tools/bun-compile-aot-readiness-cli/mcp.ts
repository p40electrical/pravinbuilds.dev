import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import {
  checkInputBytes,
  fail,
  ok,
  readArguments,
  readBoolean,
  readEnum,
  readString,
} from "../../lib/mcp-contract.ts";
import {
  analyzeCompileReadiness,
  BUILD_PLATFORMS,
  CODE_FROM_DISK_MODES,
  DEFAULT_OPTIONS,
  EXPLAIN_MODES,
  HARDEN_MODES,
  MAX_INPUT_CHARS,
} from "./logic.ts";

const MAX_INPUT_BYTES = 131_072;

export const toolDefinition: McpToolDefinition = {
  name: "bun_compile_aot_readiness_cli",
  slug: "bun-compile-aot-readiness-cli",
  description:
    "Scan pasted JS/TS repo files for Bun 1.5 bun compile AOT blockers (OpenTelemetry loader hooks, .env/bunfig reliance, dynamic import, unembedded Bun.file/node:fs reads, untyped JSON.parse, built-in patching) and assemble the exact bun compile command with --asset, --trim, --aot-allow-code-from-disk, and --explain. Input is capped at 128 KB.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      files: {
        type: "string",
        description:
          'Pasted repo files split by header lines like "--- file: src/index.ts ---". A single file with no headers is treated as src/index.ts. Include package.json, tsconfig.json, bunfig.toml, and .env when present.',
      },
      entry: {
        type: "string",
        description: "Entry point path passed to bun compile.",
        default: DEFAULT_OPTIONS.entry,
      },
      outfile: {
        type: "string",
        description: "Executable output path for --outfile.",
        default: DEFAULT_OPTIONS.outfile,
      },
      platform: {
        type: "string",
        enum: [...BUILD_PLATFORMS],
        description:
          "Target platform for the --no-aot comparison build. AOT builds only for the host platform.",
        default: DEFAULT_OPTIONS.platform,
      },
      trim: {
        type: "boolean",
        description: "Pass --trim to remove unused Bun and Node.js APIs.",
        default: DEFAULT_OPTIONS.trim,
      },
      allowCodeFromDisk: {
        type: "string",
        enum: [...CODE_FROM_DISK_MODES],
        description:
          "auto adds --aot-allow-code-from-disk when a computed import/require/Worker has no folder prefix; on always adds it; off never adds it.",
        default: DEFAULT_OPTIONS.allowCodeFromDisk,
      },
      autoloadDotenv: {
        type: "boolean",
        description: "Pass --compile-autoload-dotenv when a .env file is present.",
        default: DEFAULT_OPTIONS.autoloadDotenv,
      },
      autoloadBunfig: {
        type: "boolean",
        description: "Pass --compile-autoload-bunfig when bunfig.toml is present.",
        default: DEFAULT_OPTIONS.autoloadBunfig,
      },
      harden: {
        type: "string",
        enum: [...HARDEN_MODES],
        description: "AOT runtime hardening flags for untrusted input.",
        default: DEFAULT_OPTIONS.harden,
      },
      explain: {
        type: "string",
        enum: [...EXPLAIN_MODES],
        description: "Slow-line report mode for --explain.",
        default: DEFAULT_OPTIONS.explain,
      },
      forceNoAot: {
        type: "boolean",
        description: "Build the JIT bundle with --no-aot instead of AOT.",
        default: DEFAULT_OPTIONS.forceNoAot,
      },
    },
    required: ["files"],
    additionalProperties: false,
  },
  annotations: {
    title: "Check Bun 1.5 bun compile AOT readiness",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const args = readArguments(input);
    if (!args.ok) return args;

    const files = readString(args.args, "files", { required: true, maxLength: MAX_INPUT_CHARS });
    if (!files.ok) return files;

    const entry = readString(args.args, "entry", {
      defaultValue: DEFAULT_OPTIONS.entry,
      maxLength: 256,
    });
    if (!entry.ok) return entry;

    const outfile = readString(args.args, "outfile", {
      defaultValue: DEFAULT_OPTIONS.outfile,
      maxLength: 256,
    });
    if (!outfile.ok) return outfile;

    const platform = readEnum(args.args, "platform", BUILD_PLATFORMS, DEFAULT_OPTIONS.platform);
    if (!platform.ok) return platform;

    const trim = readBoolean(args.args, "trim", DEFAULT_OPTIONS.trim);
    if (!trim.ok) return trim;

    const allowCodeFromDisk = readEnum(
      args.args,
      "allowCodeFromDisk",
      CODE_FROM_DISK_MODES,
      DEFAULT_OPTIONS.allowCodeFromDisk,
    );
    if (!allowCodeFromDisk.ok) return allowCodeFromDisk;

    const autoloadDotenv = readBoolean(args.args, "autoloadDotenv", DEFAULT_OPTIONS.autoloadDotenv);
    if (!autoloadDotenv.ok) return autoloadDotenv;

    const autoloadBunfig = readBoolean(args.args, "autoloadBunfig", DEFAULT_OPTIONS.autoloadBunfig);
    if (!autoloadBunfig.ok) return autoloadBunfig;

    const harden = readEnum(args.args, "harden", HARDEN_MODES, DEFAULT_OPTIONS.harden);
    if (!harden.ok) return harden;

    const explain = readEnum(args.args, "explain", EXPLAIN_MODES, DEFAULT_OPTIONS.explain);
    if (!explain.ok) return explain;

    const forceNoAot = readBoolean(args.args, "forceNoAot", DEFAULT_OPTIONS.forceNoAot);
    if (!forceNoAot.ok) return forceNoAot;

    const sizeErr = checkInputBytes(
      JSON.stringify({ ...args.args, files: files.value }),
      MAX_INPUT_BYTES,
      "arguments",
    );
    if (sizeErr) return sizeErr;

    const result = analyzeCompileReadiness(files.value, {
      entry: entry.value,
      outfile: outfile.value,
      platform: platform.value,
      trim: trim.value,
      allowCodeFromDisk: allowCodeFromDisk.value,
      autoloadDotenv: autoloadDotenv.value,
      autoloadBunfig: autoloadBunfig.value,
      harden: harden.value,
      explain: explain.value,
      forceNoAot: forceNoAot.value,
    });

    if (!result.ok) {
      return fail(result.error, {
        code: "validation_error",
        line: result.line,
        column: result.column,
      });
    }

    return ok(
      {
        verdict: result.verdict,
        verdictLabel: result.verdictLabel,
        command: result.command,
        aotCommand: result.aotCommand,
        jitCommand: result.jitCommand,
        preflightCommand: result.preflightCommand,
        scannerScript: result.scannerScript,
        report: result.report,
        findings: result.findings,
        assets: result.assets,
        flags: result.flags,
        notes: result.notes,
      },
      {
        verdict: result.verdict,
        files: result.stats.files,
        errors: result.stats.errors,
        warnings: result.stats.warnings,
        notes: result.stats.notes,
        assets: result.stats.assets,
        flags: result.stats.flags,
      },
    );
  },
};
