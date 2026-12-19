import type { McpToolDefinition } from "../../../src/lib/mcp-contract.ts";
import { toolDefinition as cacheControlParser } from "../../../src/tools/cache-control-parser/mcp.ts";
import { toolDefinition as darkTrafficLinkBuilder } from "../../../src/tools/dark-traffic-link-builder/mcp.ts";
import { toolDefinition as dateToTemporalConverter } from "../../../src/tools/date-to-temporal-converter/mcp.ts";
import { toolDefinition as factoryYamlBuilder } from "../../../src/tools/factory-yaml-builder/mcp.ts";
import { toolDefinition as githubPrArtifactsReportBuilder } from "../../../src/tools/github-pr-artifacts-report-builder/mcp.ts";
import { toolDefinition as jsonApiDiff } from "../../../src/tools/json-api-diff-ignore-keys/mcp.ts";
import { toolDefinition as jsonFormatter } from "../../../src/tools/json-formatter/mcp.ts";
import { toolDefinition as jsonSchemaToTs } from "../../../src/tools/json-schema-to-ts/mcp.ts";
import { toolDefinition as jsonToOpenapi } from "../../../src/tools/json-to-openapi/mcp.ts";
import { toolDefinition as jsonToZod } from "../../../src/tools/json-to-zod/mcp.ts";
import { toolDefinition as postmortemToEvalJsonl } from "../../../src/tools/postmortem-to-eval-jsonl/mcp.ts";
import { toolDefinition as promptBloatChecker } from "../../../src/tools/prompt-bloat-checker/mcp.ts";
import { toolDefinition as promptInjectionHighlighter } from "../../../src/tools/prompt-injection-highlighter/mcp.ts";
import { toolDefinition as rfc9457 } from "../../../src/tools/rfc9457-error-builder/mcp.ts";
import { toolDefinition as skillMdAuditor } from "../../../src/tools/skill-md-auditor/mcp.ts";
import { toolDefinition as tailscaleAgentAclGenerator } from "../../../src/tools/tailscale-agent-acl-generator/mcp.ts";
import { toolDefinition as webInstallSnippetGen } from "../../../src/tools/web-install-snippet-gen/mcp.ts";

/** Exposures that may run on the remote Worker. stdio-only tools never belong here. */
const REMOTE_EXPOSURES = new Set(["remote-and-stdio", "server-assisted"]);

export function isRemoteExposure(exposure: string): boolean {
  return REMOTE_EXPOSURES.has(exposure);
}

/**
 * Static registry for the Worker bundle. Dynamic filesystem discovery is not available in
 * Cloudflare Workers, so every remote adapter is imported explicitly and sorted by slug.
 * `registry.test.ts` compares this list with every discovered adapter.
 */
export const REMOTE_TOOLS: readonly McpToolDefinition[] = [
  jsonFormatter,
  jsonToZod,
  jsonSchemaToTs,
  jsonToOpenapi,
  jsonApiDiff,
  cacheControlParser,
  darkTrafficLinkBuilder,
  promptBloatChecker,
  postmortemToEvalJsonl,
  factoryYamlBuilder,
  githubPrArtifactsReportBuilder,
  rfc9457,
  webInstallSnippetGen,
  skillMdAuditor,
  tailscaleAgentAclGenerator,
  dateToTemporalConverter,
  promptInjectionHighlighter,
]
  .filter((definition) => isRemoteExposure(definition.exposure))
  .sort((a, b) => a.slug.localeCompare(b.slug));

export const TOOLS_BY_SLUG = new Map(REMOTE_TOOLS.map((tool) => [tool.slug, tool]));
export const TOOLS_BY_NAME = new Map(REMOTE_TOOLS.map((tool) => [tool.name, tool]));
