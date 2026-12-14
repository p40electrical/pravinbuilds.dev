import { describe, expect, it } from "vitest";
import { MAX_REMOTE_INPUT_BYTES, type McpToolDefinition } from "../../../src/lib/mcp-contract.ts";
import { isRemoteExposure, REMOTE_TOOLS, TOOLS_BY_NAME, TOOLS_BY_SLUG } from "./registry.ts";

const discovered = import.meta.glob("../../../src/tools/*/mcp.ts", {
  eager: true,
}) as Record<string, { toolDefinition: McpToolDefinition }>;

const remoteAdapters = Object.values(discovered)
  .map((module) => module.toolDefinition)
  .filter((definition) => isRemoteExposure(definition.exposure))
  .sort((a, b) => a.slug.localeCompare(b.slug));

describe("remote tool registry", () => {
  it("contains only remote-capable exposures", () => {
    for (const tool of REMOTE_TOOLS) {
      expect(isRemoteExposure(tool.exposure), tool.slug).toBe(true);
    }
  });

  it("keeps names and slugs unique and indexable", () => {
    expect(new Set(REMOTE_TOOLS.map((tool) => tool.slug)).size).toBe(REMOTE_TOOLS.length);
    expect(new Set(REMOTE_TOOLS.map((tool) => tool.name)).size).toBe(REMOTE_TOOLS.length);

    for (const tool of REMOTE_TOOLS) {
      expect(TOOLS_BY_SLUG.get(tool.slug)).toBe(tool);
      expect(TOOLS_BY_NAME.get(tool.name)).toBe(tool);
    }
  });

  it("keeps every remote cap within the transport budget", () => {
    for (const tool of REMOTE_TOOLS) {
      expect(tool.maxInputBytes, tool.slug).toBeGreaterThan(0);
      expect(tool.maxInputBytes, tool.slug).toBeLessThanOrEqual(MAX_REMOTE_INPUT_BYTES);
    }
  });

  it("matches every discovered remote adapter", () => {
    expect(REMOTE_TOOLS.map((tool) => tool.slug)).toEqual(remoteAdapters.map((tool) => tool.slug));
  });
});
