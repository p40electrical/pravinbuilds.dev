import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import {
  checkInputBytes,
  fail,
  ok,
  readArguments,
  readBoolean,
  readEnum,
  readString,
  readStringArray,
} from "../../lib/mcp-contract.ts";
import {
  convertOpenApiToTools,
  DEFAULT_OPTIONS,
  HTTP_METHODS,
  type HttpMethod,
  type Provider,
} from "./logic.ts";

const MAX_INPUT_BYTES = 131_072;

export const toolDefinition: McpToolDefinition<string> = {
  name: "openapi_to_llm_tools",
  slug: "openapi-to-llm-tools",
  description:
    "Convert an OpenAPI 3.0 or 3.1 document (YAML or JSON) into LLM function-calling tool definitions for OpenAI Chat Completions, OpenAI Responses, Anthropic, or Gemini. Inlines local $refs, flattens parameters and JSON bodies, and returns the tool array as JSON plus tool and parameter counts.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      spec: {
        type: "string",
        description:
          "The OpenAPI 3.x document as YAML or JSON. Local $ref pointers are inlined; external refs are not resolved.",
      },
      provider: {
        type: "string",
        enum: ["openai", "openai-responses", "anthropic", "gemini"],
        default: "openai",
        description:
          "Target wrapper format: OpenAI Chat Completions, OpenAI Responses, Anthropic, or Gemini (parametersJsonSchema).",
      },
      methods: {
        type: "array",
        items: {
          type: "string",
          enum: [...HTTP_METHODS],
        },
        default: [...DEFAULT_OPTIONS.methods],
        description:
          "HTTP methods to expose. Omit to use GET, POST, PUT, PATCH, and DELETE; pass an empty array to include every method.",
      },
      includeTags: {
        type: "array",
        items: { type: "string" },
        default: [],
        description: "When set, only operations carrying at least one of these tags are converted.",
      },
      strict: {
        type: "boolean",
        default: false,
        description:
          "OpenAI strict mode: additionalProperties false, every property required, optional properties made nullable, unsupported keywords removed.",
      },
      compact: {
        type: "boolean",
        default: false,
        description: "Cap descriptions at 100 characters and drop default values to cut tokens.",
      },
    },
    required: ["spec"],
    additionalProperties: false,
  },
  annotations: {
    title: "OpenAPI to LLM Tool Calling JSON",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const args = readArguments(input);
    if (!args.ok) return args;

    const spec = readString(args.args, "spec", { required: true });
    if (!spec.ok) return spec;

    const tooLarge = checkInputBytes(spec.value, MAX_INPUT_BYTES, "spec");
    if (tooLarge) return tooLarge;

    const provider = readEnum<Provider>(
      args.args,
      "provider",
      ["openai", "openai-responses", "anthropic", "gemini"] as const,
      "openai",
    );
    if (!provider.ok) return provider;

    const rawMethods = readStringArray(args.args, "methods", {
      defaultValue: [...DEFAULT_OPTIONS.methods],
      maxItems: 8,
      maxLength: 10,
    });
    if (!rawMethods.ok) return rawMethods;
    const methods: HttpMethod[] = [];
    for (const item of rawMethods.value) {
      const lowered = item.toLowerCase();
      if (!(HTTP_METHODS as readonly string[]).includes(lowered)) {
        return fail(`"methods" entries must be one of: ${HTTP_METHODS.join(", ")}.`, {
          field: "methods",
        });
      }
      if (!methods.includes(lowered as HttpMethod)) methods.push(lowered as HttpMethod);
    }

    const includeTags = readStringArray(args.args, "includeTags", {
      defaultValue: [],
      maxItems: 20,
      maxLength: 80,
    });
    if (!includeTags.ok) return includeTags;

    const strict = readBoolean(args.args, "strict", false);
    if (!strict.ok) return strict;

    const compact = readBoolean(args.args, "compact", false);
    if (!compact.ok) return compact;

    const result = convertOpenApiToTools(spec.value, {
      provider: provider.value,
      methods: methods.length > 0 ? methods : [...HTTP_METHODS],
      includeTags: includeTags.value,
      strict: strict.value,
      compact: compact.value,
    });
    if (!result.ok) {
      return fail(result.error, { line: result.line, column: result.column, field: "spec" });
    }
    return ok(result.text, {
      toolCount: result.stats.toolCount,
      parameterCount: result.stats.parameterCount,
      estimatedTokens: result.stats.estimatedTokens,
    });
  },
};
