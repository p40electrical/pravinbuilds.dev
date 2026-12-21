import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import {
  checkCombinedInputBytes,
  fail,
  ok,
  readArguments,
  readBoolean,
  readEnum,
  readString,
  readStringArray,
} from "../../lib/mcp-contract.ts";
import {
  AI_PLATFORM_IDS,
  type AiPlatformId,
  buildDarkTrafficKit,
  DEFAULT_CONFIG,
  type LinkBuilderConfig,
  type LinkBuilderResult,
  OUTPUT_FORMATS,
  TAGGING_MODES,
} from "./logic.ts";

const MAX_INPUT_BYTES = 32_768;

type LinkBuilderSuccess = Extract<LinkBuilderResult, { ok: true }>;

export const toolDefinition: McpToolDefinition<LinkBuilderSuccess> = {
  name: "dark_traffic_link_builder",
  slug: "dark-traffic-link-builder",
  description:
    "Generate batch AI referral tracking links for Claude, ChatGPT, Perplexity, Gemini, llms.txt, and MCP agents alongside GA4 regexes, gtag/PostHog attribution snippets, and edge redirect rules. Input options are capped at 32 KB.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      baseUrl: {
        type: "string",
        description: "Destination https:// or http:// URL to tag for AI assistant referrals.",
      },
      platforms: {
        type: "array",
        items: {
          type: "string",
          enum: [...AI_PLATFORM_IDS],
        },
        default: [...DEFAULT_CONFIG.platforms],
        description: "AI assistant or agent surfaces to generate tagged links for.",
      },
      customSources: {
        type: "array",
        items: { type: "string" },
        default: [],
        description: "Optional custom AI/agent source slugs (e.g. cursor-docs, raycast).",
      },
      taggingMode: {
        type: "string",
        enum: [...TAGGING_MODES],
        default: "both",
        description: "utm emits standard UTM params; ref emits short ?ref=; both includes both.",
      },
      refParamName: {
        type: "string",
        default: "ref",
        description: "Query parameter name for short referral tagging (e.g. ref or via).",
      },
      utmMedium: {
        type: "string",
        default: "ai-assistant",
        description: "utm_medium value used when UTM tagging is enabled.",
      },
      utmCampaign: {
        type: "string",
        default: "ai-citations",
        description: "Optional utm_campaign value.",
      },
      utmContent: {
        type: "string",
        default: "",
        description: "Optional utm_content value.",
      },
      utmTerm: {
        type: "string",
        default: "",
        description: "Optional utm_term value.",
      },
      redirectPrefix: {
        type: "string",
        default: "/go",
        description: "Path prefix used for edge redirect rules (e.g. /go/claude).",
      },
      ga4EventName: {
        type: "string",
        default: "ai_referral_landing",
        description: "GA4 custom event name emitted by the gtag.js snippet.",
      },
      posthogEventName: {
        type: "string",
        default: "ai_referral_landing",
        description: "PostHog event name emitted by the attribution snippet.",
      },
      outputFormat: {
        type: "string",
        enum: [...OUTPUT_FORMATS],
        default: "bundle",
        description: "Formatted text view returned in outputText.",
      },
      lowercaseParams: {
        type: "boolean",
        default: true,
        description: "Normalize UTM and ref slugs to lowercase.",
      },
    },
    required: ["baseUrl"],
    additionalProperties: false,
  },
  annotations: {
    title: "Build AI dark-traffic tracking links and analytics snippets",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const args = readArguments(input);
    if (!args.ok) return args;

    const baseUrl = readString(args.args, "baseUrl", { required: true, maxLength: 2048 });
    if (!baseUrl.ok) return baseUrl;

    const platformsRaw = readStringArray(args.args, "platforms", {
      defaultValue: [...DEFAULT_CONFIG.platforms],
      maxItems: 16,
      maxLength: 32,
    });
    if (!platformsRaw.ok) return platformsRaw;

    const invalidPlatform = platformsRaw.value.find(
      (item) => !(AI_PLATFORM_IDS as readonly string[]).includes(item),
    );
    if (invalidPlatform) {
      return fail(`"platforms" contains unsupported id "${invalidPlatform}".`, {
        field: "platforms",
      });
    }

    const customSources = readStringArray(args.args, "customSources", {
      defaultValue: [],
      maxItems: 20,
      maxLength: 64,
    });
    if (!customSources.ok) return customSources;

    const taggingMode = readEnum(args.args, "taggingMode", TAGGING_MODES, "both");
    if (!taggingMode.ok) return taggingMode;

    const refParamName = readString(args.args, "refParamName", {
      defaultValue: "ref",
      maxLength: 48,
    });
    if (!refParamName.ok) return refParamName;

    const utmMedium = readString(args.args, "utmMedium", {
      defaultValue: "ai-assistant",
      maxLength: 128,
    });
    if (!utmMedium.ok) return utmMedium;

    const utmCampaign = readString(args.args, "utmCampaign", {
      defaultValue: "ai-citations",
      maxLength: 128,
    });
    if (!utmCampaign.ok) return utmCampaign;

    const utmContent = readString(args.args, "utmContent", { defaultValue: "", maxLength: 128 });
    if (!utmContent.ok) return utmContent;

    const utmTerm = readString(args.args, "utmTerm", { defaultValue: "", maxLength: 128 });
    if (!utmTerm.ok) return utmTerm;

    const redirectPrefix = readString(args.args, "redirectPrefix", {
      defaultValue: "/go",
      maxLength: 64,
    });
    if (!redirectPrefix.ok) return redirectPrefix;

    const ga4EventName = readString(args.args, "ga4EventName", {
      defaultValue: "ai_referral_landing",
      maxLength: 48,
    });
    if (!ga4EventName.ok) return ga4EventName;

    const posthogEventName = readString(args.args, "posthogEventName", {
      defaultValue: "ai_referral_landing",
      maxLength: 48,
    });
    if (!posthogEventName.ok) return posthogEventName;

    const outputFormat = readEnum(args.args, "outputFormat", OUTPUT_FORMATS, "bundle");
    if (!outputFormat.ok) return outputFormat;

    const lowercaseParams = readBoolean(args.args, "lowercaseParams", true);
    if (!lowercaseParams.ok) return lowercaseParams;

    const tooLarge = checkCombinedInputBytes(
      [
        { field: "baseUrl", value: baseUrl.value },
        { field: "customSources", value: customSources.value.join(",") },
        { field: "utmMedium", value: utmMedium.value },
        { field: "utmCampaign", value: utmCampaign.value },
        { field: "utmContent", value: utmContent.value },
        { field: "utmTerm", value: utmTerm.value },
      ],
      MAX_INPUT_BYTES,
    );
    if (tooLarge) return tooLarge;

    const config: LinkBuilderConfig = {
      baseUrl: baseUrl.value,
      platforms: platformsRaw.value as AiPlatformId[],
      customSources: customSources.value,
      taggingMode: taggingMode.value,
      refParamName: refParamName.value,
      utmMedium: utmMedium.value,
      utmCampaign: utmCampaign.value,
      utmContent: utmContent.value,
      utmTerm: utmTerm.value,
      redirectPrefix: redirectPrefix.value,
      ga4EventName: ga4EventName.value,
      posthogEventName: posthogEventName.value,
      outputFormat: outputFormat.value,
      lowercaseParams: lowercaseParams.value,
    };

    const result = buildDarkTrafficKit(config);
    if (!result.ok) {
      const first = result.issues[0];
      return fail(result.issues.map((issue) => issue.message).join(" "), {
        field: first?.field,
      });
    }

    return ok(result, {
      linkCount: result.summary.linkCount,
      maxUrlLength: result.summary.maxUrlLength,
      warnings: result.warnings.length,
    });
  },
};
