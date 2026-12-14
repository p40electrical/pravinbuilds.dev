import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import {
  checkCombinedInputBytes,
  ok,
  readArguments,
  readInteger,
  readString,
} from "../../lib/mcp-contract.ts";
import { analyzeCacheControl, type CacheAnalysis } from "./logic.ts";

const MAX_INPUT_BYTES = 32_768;

export const toolDefinition: McpToolDefinition<CacheAnalysis> = {
  name: "cache_control_parser",
  slug: "cache-control-parser",
  description:
    "Parse Cache-Control, CDN-Cache-Control, and Age into RFC 9111 freshness facts, directive issues, and a normalized header. Explains browser and shared-cache lifetimes.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      header: {
        type: "string",
        description: "Cache-Control header value, for example public, max-age=300, s-maxage=3600.",
      },
      cdnHeader: {
        type: "string",
        default: "",
        description:
          "Optional CDN-Cache-Control header value that overrides shared-cache lifetime.",
      },
      ageSeconds: {
        type: "integer",
        default: 0,
        minimum: 0,
        maximum: 315_360_000,
        description: "Current Age header value in seconds.",
      },
    },
    required: ["header"],
    additionalProperties: false,
  },
  annotations: {
    title: "Analyze Cache-Control",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const args = readArguments(input);
    if (!args.ok) return args;

    const header = readString(args.args, "header", { required: true });
    if (!header.ok) return header;

    const cdnHeader = readString(args.args, "cdnHeader", { defaultValue: "" });
    if (!cdnHeader.ok) return cdnHeader;

    const tooLarge = checkCombinedInputBytes(
      [
        { field: "header", value: header.value },
        { field: "cdnHeader", value: cdnHeader.value },
      ],
      MAX_INPUT_BYTES,
    );
    if (tooLarge) return tooLarge;

    const ageSeconds = readInteger(args.args, "ageSeconds", {
      defaultValue: 0,
      min: 0,
      max: 315_360_000,
    });
    if (!ageSeconds.ok) return ageSeconds;

    const analysis = analyzeCacheControl({
      header: header.value,
      cdnHeader: cdnHeader.value,
      ageSeconds: ageSeconds.value,
    });

    return ok(analysis, {
      directives: analysis.directives.length,
      issues: analysis.issues.length,
      errors: analysis.issues.filter((issue) => issue.level === "error").length,
    });
  },
};
