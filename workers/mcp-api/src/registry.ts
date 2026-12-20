import type { McpToolDefinition } from "../../../src/lib/mcp-contract.ts";
import { GENERATED_REMOTE_TOOLS } from "./registry.generated.ts";

/** Exposures that may run on the remote Worker. stdio-only tools never belong here. */
const REMOTE_EXPOSURES = new Set(["remote-and-stdio", "server-assisted"]);

export function isRemoteExposure(exposure: string): boolean {
  return REMOTE_EXPOSURES.has(exposure);
}

/**
 * Registry for the Worker bundle, populated from the gitignored `registry.generated.ts`
 * module written by `scripts/generate-mcp-registry.mjs`.
 * `registry.test.ts` compares this list with every discovered adapter.
 */
export const REMOTE_TOOLS: readonly McpToolDefinition[] = GENERATED_REMOTE_TOOLS.filter(
  (definition) => isRemoteExposure(definition.exposure),
).sort((a, b) => a.slug.localeCompare(b.slug));

export const TOOLS_BY_SLUG = new Map(REMOTE_TOOLS.map((tool) => [tool.slug, tool]));
export const TOOLS_BY_NAME = new Map(REMOTE_TOOLS.map((tool) => [tool.name, tool]));
