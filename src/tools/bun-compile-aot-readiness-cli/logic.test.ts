import { describe, expect, it } from "vitest";
import {
  analyzeCompileReadiness,
  MAX_INPUT_CHARS,
  parseRepoInput,
  type ReadinessResult,
  SAMPLE_INPUT,
} from "./logic";

function expectSuccess(input: string, options?: Parameters<typeof analyzeCompileReadiness>[1]) {
  const result: ReadinessResult = analyzeCompileReadiness(input, options);
  if (!result.ok) throw new Error(`Expected success, got: ${result.error}`);
  return result;
}

function expectFailure(input: string) {
  const result = analyzeCompileReadiness(input);
  if (result.ok) throw new Error("Expected failure, got a readiness report");
  return result;
}

describe("parseRepoInput", () => {
  it("splits multiple files on header lines and keeps line content", () => {
    const parsed = parseRepoInput(
      "--- file: src/index.ts ---\nconsole.log(1);\n=== file: package.json ===\n{}\n",
    );
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.files.map((file) => file.path)).toEqual(["src/index.ts", "package.json"]);
      expect(parsed.files[0]?.content).toContain("console.log(1);");
    }
  });

  it("returns errors with line numbers for bad headers and leading content", () => {
    const missingPath = parseRepoInput("--- file: ---\nconsole.log(1);\n");
    expect(missingPath.ok).toBe(false);
    if (!missingPath.ok) {
      expect(missingPath.line).toBe(1);
      expect(missingPath.error).toContain("missing a path");
    }

    const leading = parseRepoInput("const x = 1;\n--- file: src/index.ts ---\n");
    expect(leading.ok).toBe(false);
    if (!leading.ok) {
      expect(leading.line).toBe(1);
      expect(leading.error).toContain("before the first");
    }
  });
});

describe("analyzeCompileReadiness", () => {
  it("flags the sample repo as blocked and assembles the flags and assets", () => {
    const result = expectSuccess(SAMPLE_INPUT);
    expect(result.verdict).toBe("blocked");
    expect(result.findings.map((f) => f.code)).toContain("OTEL_LOADER_HOOKS");
    expect(result.findings.map((f) => f.code)).toContain("DYNAMIC_IMPORT");
    expect(result.findings.map((f) => f.code)).toContain("UNTYPED_JSON_PARSE");
    expect(result.findings.map((f) => f.code)).toContain("ENV_FILE_PRESENT");
    expect(result.findings.map((f) => f.code)).not.toContain("NO_TSCONFIG");
    expect(result.assets).toEqual(["src/template.html"]);
    expect(result.aotCommand).toContain("bun compile ./src/index.ts --outfile ./dist/app");
    expect(result.aotCommand).toContain("--trim");
    expect(result.aotCommand).toContain("--asset ./src/template.html");
    expect(result.aotCommand).toContain("--compile-autoload-dotenv");
    expect(result.aotCommand).toContain("--compile-autoload-bunfig");
    expect(result.aotCommand).toContain("--explain");
    expect(result.aotCommand).not.toContain("--no-aot");
    expect(result.command).toBe(result.jitCommand);
    expect(result.command).toContain("--no-aot");
    expect(result.command).toContain("--target bun-linux-x64");
    expect(result.preflightCommand).toBe("bun check --aot --explain");
    expect(result.scannerScript).toContain("#!/usr/bin/env bash");
    expect(result.report).toContain("OTEL_LOADER_HOOKS");
    expect(result.report).toContain("Warmed-JIT trade-off");
    expect(result.stats.files).toBe(7);
    expect(result.stats.errors).toBeGreaterThan(0);
  });

  it("reports a clean typed project as ready with the AOT command", () => {
    const input = `--- file: tsconfig.json ---
{ "compilerOptions": { "strict": true } }
--- file: src/index.ts ---
interface Item { sku: string; price: number }
const items: Item[] = [{ sku: "A-1", price: 2.5 }];
console.log(items[0]?.price ?? 0);
`;
    const result = expectSuccess(input);
    expect(result.verdict).toBe("ready");
    expect(result.findings).toEqual([]);
    expect(result.command).toBe(result.aotCommand);
    expect(result.aotCommand).toBe(
      "bun compile ./src/index.ts --outfile ./dist/app --trim --explain",
    );
    expect(result.assets).toEqual([]);
    expect(result.stats.errors).toBe(0);
    expect(result.stats.warnings).toBe(0);
  });

  it("rejects empty and oversized input", () => {
    expect(expectFailure("   ").error).toContain("Paste at least one");
    const oversized = expectFailure(`${"// x\n".repeat(MAX_INPUT_CHARS)}`);
    expect(oversized.error).toContain("too large");
  });

  it("handles a single file with no headers and flags built-in patching and macros", () => {
    const result = expectSuccess(
      `Array.prototype.push = function () {};
const mod = import("./feature.ts", { with: { type: "macro" } });
`,
      { autoloadDotenv: false, autoloadBunfig: false },
    );
    expect(result.verdict).toBe("blocked");
    expect(result.files).toEqual(["src/index.ts"]);
    const codes = result.findings.map((f) => f.code);
    expect(codes).toContain("BUILTIN_PATCH");
    const patch = result.findings.find((f) => f.code === "BUILTIN_PATCH");
    expect(patch?.tsCode).toBe("TS100014");
    expect(patch?.line).toBe(1);
    expect(patch?.requiresNoAot).toBe(true);
    expect(codes).toContain("MACRO_IMPORT");
  });

  it("distinguishes literal reads from computed reads and adds assets", () => {
    const input = `--- file: src/view.ts ---
import fs from "node:fs";
import path from "node:path";
const a = fs.readFileSync(path.join(process.cwd(), "templates", "home.html"), "utf8");
const b = Bun.file("./data/rows.json");
const c = fs.readFileSync(process.env.CONFIG_PATH ?? "/etc/app.conf", "utf8");
`;
    const result = expectSuccess(input, { autoloadDotenv: false });
    expect(result.verdict).toBe("ready-with-flags");
    expect(result.assets).toEqual(["src/data/rows.json"]);
    const codes = result.findings.map((f) => f.code);
    expect(codes).toContain("UNEMBEDDED_READ");
    expect(codes).toContain("UNEMBEDDED_READ_DYNAMIC");
    const literal = result.findings.find((f) => f.code === "UNEMBEDDED_READ");
    expect(literal?.message).toContain("src/data/rows.json");
    expect(result.aotCommand).toContain("--asset ./src/data/rows.json");
  });

  it("quotes paths with spaces and applies explicit flags", () => {
    const input = `--- file: src/index.ts ---
const name = process.argv[2] ?? "a";
const mod = await import(name);
`;
    const result = expectSuccess(input, {
      entry: "./my app/main.ts",
      outfile: "./out dir/my app",
      allowCodeFromDisk: "on",
      harden: "both",
      explain: "json",
      forceNoAot: true,
    });
    expect(result.command).toBe(result.jitCommand);
    expect(result.command).toContain("--no-aot './my app/main.ts'");
    expect(result.command).not.toContain("--aot-harden");
    expect(result.aotCommand).toContain("--aot-allow-code-from-disk");
    expect(result.aotCommand).toContain("--aot-harden=proof-checks,bounds-checks");
    expect(result.aotCommand).toContain("--explain=json");
    expect(result.preflightCommand).toBe("bun check --aot --explain=json");
    expect(result.findings.some((f) => f.code === "DYNAMIC_IMPORT")).toBe(true);
  });

  it("flags bunfig preload as an error and skips .env.example and node_modules", () => {
    const input = `--- file: .env.example ---
DATABASE_URL=
--- file: bunfig.toml ---
preload = ["./src/setup.ts"]
--- file: node_modules/dep/index.js ---
eval("1");
--- file: src/index.ts ---
const port: number = 3000;
console.log(port);
`;
    const result = expectSuccess(input);
    const codes = result.findings.map((f) => f.code);
    expect(codes).toContain("BUNFIG_PRELOAD");
    expect(codes).not.toContain("ENV_FILE_PRESENT");
    expect(codes).not.toContain("EVAL_OR_FUNCTION");
    const preload = result.findings.find((f) => f.code === "BUNFIG_PRELOAD");
    expect(preload?.severity).toBe("error");
    expect(preload?.line).toBe(1);
    expect(result.verdict).toBe("blocked");
    expect(result.aotCommand).not.toContain("--compile-autoload-dotenv");
  });

  it("keeps line numbers intact with CRLF and Unicode content", () => {
    const input =
      '--- file: src/index.ts ---\r\nconst greeting = "こんにちは 🚀";\r\nconst saved: any = JSON.parse(\'{"n":1}\');\r\nconsole.log(greeting, saved.n);\r\n';
    const result = expectSuccess(input);
    const parse = result.findings.find((f) => f.code === "UNTYPED_JSON_PARSE");
    expect(parse?.line).toBe(2);
    expect(result.files).toEqual(["src/index.ts"]);
    expect(result.report).toContain("Bun 1.5 bun compile AOT readiness report");
  });

  it("notes JIT-generated code libraries and sideEffects false from package.json", () => {
    const input = `--- file: tsconfig.json ---
{}
--- file: package.json ---
{
  "name": "lib",
  "sideEffects": false,
  "dependencies": { "zod": "^4.0.0", "elysia": "^1.2.0" }
}
--- file: src/index.ts ---
export const ok = true;
`;
    const result = expectSuccess(input);
    const codes = result.findings.map((f) => f.code);
    expect(codes).toContain("JIT_GENERATED_CODE_LIBRARY");
    expect(codes).toContain("SIDE_EFFECTS_FALSE");
    expect(result.report).toContain("zod");
    expect(result.verdict).toBe("ready");
  });
});
