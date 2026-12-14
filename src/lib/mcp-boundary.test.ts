import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { type McpToolDefinition, validateMcpToolDefinition } from "./mcp-contract";

const PHASE_ONE_SLUGS = [
  "json-formatter",
  "json-to-zod",
  "json-schema-to-ts",
  "json-to-openapi",
  "json-api-diff-ignore-keys",
  "cache-control-parser",
  "rfc9457-error-builder",
] as const;

const mcpModules = import.meta.glob("../tools/*/mcp.ts", { eager: true }) as Record<
  string,
  { toolDefinition: unknown }
>;

const definitions = Object.entries(mcpModules).map(([path, module]) => ({
  path,
  definition: module.toolDefinition as McpToolDefinition,
}));

function listSourceFiles(root: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(root)) {
    const fullPath = join(root, entry);
    if (statSync(fullPath).isDirectory()) {
      files.push(...listSourceFiles(fullPath));
    } else if (/\.(?:ts|tsx|astro)$/.test(entry)) {
      files.push(fullPath);
    }
  }
  return files;
}

function clientFiles(): string[] {
  const roots = ["src/components", "src/layouts", "src/pages"];
  const files = roots.flatMap(listSourceFiles);
  for (const slug of readdirSync("src/tools")) {
    const toolUi = join("src/tools", slug, "Tool.tsx");
    try {
      if (statSync(toolUi).isFile()) files.push(toolUi);
    } catch {
      // No Tool.tsx in this directory.
    }
  }
  return files;
}

describe("MCP adapter boundary", () => {
  it("ships a definition for every Phase 1 tool", () => {
    const slugs = definitions.map(({ definition }) => definition.slug);
    for (const slug of PHASE_ONE_SLUGS) {
      expect(slugs).toContain(slug);
    }
  });

  it("validates every definition and keeps tool names unique", () => {
    const names = new Set<string>();
    for (const { path, definition } of definitions) {
      expect(validateMcpToolDefinition(definition, definition.slug), path).toEqual([]);
      expect(names.has(definition.name), `Duplicate MCP tool name: ${definition.name}`).toBe(false);
      names.add(definition.name);
    }
  });

  it("rejects non-object arguments for every definition", async () => {
    for (const { definition } of definitions) {
      const result = await definition.execute(null);
      expect(result.ok, definition.slug).toBe(false);
      if (!result.ok) expect(result.field).toBeUndefined();
    }
  });

  it("never imports MCP adapters or the contract into client code", () => {
    const importPattern =
      /(?:from\s+|import\s*\(\s*)["'][^"']*(?:mcp|@modelcontextprotocol)[^"']*["']/;
    const violations: string[] = [];

    for (const file of clientFiles()) {
      const source = readFileSync(file, "utf8");
      if (importPattern.test(source)) violations.push(file.replaceAll("\\", "/"));
    }

    expect(violations).toEqual([]);
  });
});
