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
  generateConfig,
  REQUEST_STYLES,
  type RequestStyle,
  TEE_ALIASES,
  TEE_MODELS,
} from "./logic.ts";

const MAX_INPUT_BYTES = 16_384;

export const toolDefinition: McpToolDefinition<string> = {
  name: "openrouter_tee_zdr_config_generator",
  slug: "openrouter-tee-zdr-config-generator",
  description:
    "Rewrite an OpenRouter model slug, request JSON body, or SDK snippet for :tee encrypted inference and ZDR. Covers the 16 supported :tee models and 5 latest aliases across NEAR AI, Chutes, Cohere, and Tinfoil, flags unsupported slugs that fail closed with HTTP 404, chooses the :tee suffix or provider.tee: true style, optionally adds provider.zdr: true, and returns the rewritten JSON, cURL, TypeScript, Python, and threat-boundary notes.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      input: {
        type: "string",
        description:
          'A model slug (for example "z-ai/glm-5.3-flash"), an OpenRouter request JSON object with a "model" field, or a code snippet containing a quoted OpenRouter model value.',
      },
      style: {
        type: "string",
        enum: [...REQUEST_STYLES],
        default: "suffix",
        description:
          "Routing style: suffix appends :tee to the model slug; provider keeps the regular slug and sets provider.tee to true.",
      },
      zdr: {
        type: "boolean",
        default: true,
        description: "Add provider.zdr: true to request per-request Zero Data Retention.",
      },
    },
    required: ["input"],
    additionalProperties: false,
  },
  annotations: {
    title: "OpenRouter :tee & ZDR Config Generator",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const argsResult = readArguments(input);
    if (!argsResult.ok) return argsResult;
    const args = argsResult.args;

    const text = readString(args, "input", { required: true });
    if (!text.ok) return text;
    const tooLarge = checkInputBytes(text.value, MAX_INPUT_BYTES, "input");
    if (tooLarge) return tooLarge;

    const style = readEnum<RequestStyle>(args, "style", REQUEST_STYLES, "suffix");
    if (!style.ok) return style;
    const zdr = readBoolean(args, "zdr", true);
    if (!zdr.ok) return zdr;

    const result = generateConfig(text.value, { style: style.value, zdr: zdr.value });
    if (!result.ok) {
      return fail(result.error, {
        line: result.line,
        column: result.column,
        code: "invalid_input",
      });
    }

    const payload = {
      ok: result.ok,
      verdict: result.verdict,
      verdictLabel: result.verdictLabel,
      teeApplied: result.teeApplied,
      model: result.model,
      requestedModel: result.requestedModel,
      base: result.base,
      catalogSlug: result.catalogSlug,
      modelName: result.modelName,
      providers: result.providers,
      alias: result.alias,
      options: result.options,
      request: result.request,
      requestJson: result.requestJson,
      curl: result.curl,
      typescript: result.typescript,
      python: result.python,
      codeDiff: result.codeDiff,
      issues: result.issues,
      errors: result.errors,
      warnings: result.warnings,
      infos: result.infos,
      catalog: {
        teeModels: TEE_MODELS.length,
        teeAliases: TEE_ALIASES.length,
      },
      report: result.report,
    };

    return ok(JSON.stringify(payload, null, 2), {
      verdict: result.verdict,
      teeApplied: result.teeApplied,
      providers: result.providers.length,
      errors: result.errors.length,
      warnings: result.warnings.length,
      teeModels: TEE_MODELS.length,
      teeAliases: TEE_ALIASES.length,
    });
  },
};
