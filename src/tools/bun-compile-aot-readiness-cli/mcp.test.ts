import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { SAMPLE_INPUT } from "./logic";
import { toolDefinition } from "./mcp";

describe("bun-compile-aot-readiness-cli MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "bun-compile-aot-readiness-cli")).toEqual([]);
    expect(toolDefinition.exposure).toBe("remote-and-stdio");
    expect(toolDefinition.maxInputBytes).toBeLessThanOrEqual(262_144);
  });

  it("scans the sample repo and returns the flag-builder output", async () => {
    const result = await toolDefinition.execute({ files: SAMPLE_INPUT });

    expect(result.ok).toBe(true);
    if (result.ok) {
      const data = result.data as {
        verdict: string;
        command: string;
        aotCommand: string;
        assets: string[];
        findings: { code: string }[];
      };
      expect(data.verdict).toBe("blocked");
      expect(data.command).toContain("--no-aot");
      expect(data.aotCommand).toContain("--asset ./src/template.html");
      expect(data.assets).toEqual(["src/template.html"]);
      expect(data.findings.map((finding) => finding.code)).toContain("OTEL_LOADER_HOOKS");
      expect(result.stats?.files).toBe(7);
      expect(result.stats?.assets).toBe(1);
    }
  });

  it("accepts explicit options and rejects invalid enum values", async () => {
    const forced = await toolDefinition.execute({
      files: "--- file: src/index.ts ---\nconst port = 3000;\nconsole.log(port);\n",
      entry: "./cli.ts",
      outfile: "./bin/cli",
      platform: "bun-darwin-arm64",
      harden: "proof-checks",
      explain: "json",
      allowCodeFromDisk: "off",
    });
    expect(forced.ok).toBe(true);
    if (forced.ok) {
      const data = forced.data as { verdict: string; command: string; aotCommand: string };
      expect(data.verdict).toBe("ready");
      expect(data.command).toBe(
        "bun compile ./cli.ts --outfile ./bin/cli --trim --aot-harden=proof-checks --explain=json",
      );
      expect(data.aotCommand).toContain("--aot-harden=proof-checks");
    }

    const badPlatform = await toolDefinition.execute({
      files: "--- file: src/index.ts ---\n",
      platform: "bun-solaris-x64",
    });
    expect(badPlatform.ok).toBe(false);
    if (!badPlatform.ok) expect(badPlatform.field).toBe("platform");

    const badHarden = await toolDefinition.execute({
      files: "--- file: src/index.ts ---\n",
      harden: "all",
    });
    expect(badHarden.ok).toBe(false);
    if (!badHarden.ok) expect(badHarden.field).toBe("harden");
  });

  it("rejects missing, empty, malformed, and oversized input", async () => {
    const missing = await toolDefinition.execute({});
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.field).toBe("files");

    const empty = await toolDefinition.execute({ files: "   " });
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.error).toContain("Paste at least one");

    const malformed = await toolDefinition.execute({
      files: "const x = 1;\n--- file: src/index.ts ---\n",
    });
    expect(malformed.ok).toBe(false);
    if (!malformed.ok) {
      expect(malformed.line).toBe(1);
      expect(malformed.column).toBe(1);
    }

    const oversized = await toolDefinition.execute({
      files: "x".repeat(toolDefinition.maxInputBytes + 1),
    });
    expect(oversized.ok).toBe(false);
    if (!oversized.ok) expect(oversized.error).toContain("at most");

    const nullArgs = await toolDefinition.execute(null);
    expect(nullArgs.ok).toBe(false);
  });
});
