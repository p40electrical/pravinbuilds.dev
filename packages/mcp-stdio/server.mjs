#!/usr/bin/env node
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { startServer } from "./protocol.mjs";

const REPO_ROOT = fileURLToPath(new URL("../..", import.meta.url));

/**
 * Loads every src/tools/<slug>/mcp.ts adapter. Node 22.18+ strips the TypeScript types at
 * import time, so the package runs from the repository without a build step or extra deps.
 */
export async function loadToolDefinitions(root = REPO_ROOT) {
  const toolsDir = join(root, "src", "tools");
  const definitions = [];

  for (const entry of readdirSync(toolsDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const file = join(toolsDir, entry.name, "mcp.ts");
    if (!existsSync(file)) continue;

    const module = await import(pathToFileURL(file).href);
    if (!module.toolDefinition) {
      throw new Error(`${entry.name}/mcp.ts does not export toolDefinition.`);
    }
    definitions.push(module.toolDefinition);
  }

  return definitions.sort((a, b) => a.slug.localeCompare(b.slug));
}

const isMain =
  process.argv[1] !== undefined && pathToFileURL(process.argv[1]).href === import.meta.url;

if (isMain) {
  const definitions = await loadToolDefinitions();
  const exposed = definitions.filter(
    (definition) =>
      definition.exposure === "remote-and-stdio" || definition.exposure === "stdio-only",
  );
  process.stderr.write(`[mcp-stdio] Loaded ${exposed.length} local tools from ${REPO_ROOT}\n`);
  await startServer(definitions);
}
