export const AI_PLATFORM_IDS = [
  "claude",
  "chatgpt",
  "perplexity",
  "gemini",
  "copilot",
  "grok",
  "llms-txt",
  "mcp-agent",
] as const;

export type AiPlatformId = (typeof AI_PLATFORM_IDS)[number];

export const TAGGING_MODES = ["utm", "ref", "both"] as const;
export type TaggingMode = (typeof TAGGING_MODES)[number];

export const OUTPUT_FORMATS = ["bundle", "links", "ga4", "posthog", "redirects", "json"] as const;
export type OutputFormat = (typeof OUTPUT_FORMATS)[number];

export interface AiPlatformPreset {
  id: AiPlatformId;
  label: string;
  defaultSource: string;
  shortSlug: string;
  referrerDomains: readonly string[];
  note: string;
}

export const AI_PLATFORM_PRESETS: readonly AiPlatformPreset[] = [
  {
    id: "claude",
    label: "Claude",
    defaultSource: "claude",
    shortSlug: "claude",
    referrerDomains: ["claude.ai"],
    note: "Claude desktop, mobile, and privacy-stripped webview links commonly omit Referer headers.",
  },
  {
    id: "chatgpt",
    label: "ChatGPT",
    defaultSource: "chatgpt",
    shortSlug: "chatgpt",
    referrerDomains: ["chatgpt.com", "chat.openai.com"],
    note: "ChatGPT web search sometimes appends utm_source=chatgpt.com, while mobile/custom GPT links may omit it.",
  },
  {
    id: "perplexity",
    label: "Perplexity",
    defaultSource: "perplexity",
    shortSlug: "perplexity",
    referrerDomains: ["perplexity.ai", "labs.perplexity.ai"],
    note: "Perplexity web sends perplexity.ai referrer; iOS/Android app opens frequently drop referrer.",
  },
  {
    id: "gemini",
    label: "Gemini",
    defaultSource: "gemini",
    shortSlug: "gemini",
    referrerDomains: ["gemini.google.com", "bard.google.com"],
    note: "Gemini web and Google app opens vary in Referer preservation across mobile browsers.",
  },
  {
    id: "copilot",
    label: "Microsoft Copilot",
    defaultSource: "copilot",
    shortSlug: "copilot",
    referrerDomains: ["copilot.microsoft.com", "edgeservices.bing.com"],
    note: "Copilot sidebar and Edge integrations can route through intermediate frames or drop referrers.",
  },
  {
    id: "grok",
    label: "Grok",
    defaultSource: "grok",
    shortSlug: "grok",
    referrerDomains: ["grok.com", "x.ai"],
    note: "Grok app and X in-app browser handoffs often arrive as Direct without explicit parameters.",
  },
  {
    id: "llms-txt",
    label: "llms.txt",
    defaultSource: "llms_txt",
    shortSlug: "llms",
    referrerDomains: [],
    note: "Machine-fetched markdown directory links are pasted or opened directly by agents with no referrer.",
  },
  {
    id: "mcp-agent",
    label: "MCP / Agent Tool",
    defaultSource: "mcp_agent",
    shortSlug: "mcp",
    referrerDomains: [],
    note: "URLs returned inside MCP tool responses or CLI agents open from desktop terminals without Referer.",
  },
] as const;

export const PRESET_BY_ID: Record<AiPlatformId, AiPlatformPreset> = Object.fromEntries(
  AI_PLATFORM_PRESETS.map((preset) => [preset.id, preset]),
) as Record<AiPlatformId, AiPlatformPreset>;

export interface LinkBuilderConfig {
  baseUrl: string;
  platforms: AiPlatformId[];
  customSources: string[];
  taggingMode: TaggingMode;
  refParamName: string;
  utmMedium: string;
  utmCampaign: string;
  utmContent: string;
  utmTerm: string;
  redirectPrefix: string;
  ga4EventName: string;
  posthogEventName: string;
  outputFormat: OutputFormat;
  lowercaseParams: boolean;
}

export const DEFAULT_CONFIG: LinkBuilderConfig = {
  baseUrl: "https://pravinbuilds.dev/tools/json-formatter/",
  platforms: ["claude", "chatgpt", "perplexity", "llms-txt"],
  customSources: [],
  taggingMode: "both",
  refParamName: "ref",
  utmMedium: "ai-assistant",
  utmCampaign: "ai-citations",
  utmContent: "",
  utmTerm: "",
  redirectPrefix: "/go",
  ga4EventName: "ai_referral_landing",
  posthogEventName: "ai_referral_landing",
  outputFormat: "bundle",
  lowercaseParams: true,
};

export const SAMPLE_CONFIG: LinkBuilderConfig = {
  baseUrl: "https://acme-analytics.example/pricing?plan=founder#compare",
  platforms: ["claude", "chatgpt", "perplexity", "gemini", "llms-txt", "mcp-agent"],
  customSources: ["cursor-docs"],
  taggingMode: "both",
  refParamName: "ref",
  utmMedium: "ai-assistant",
  utmCampaign: "q4-geo-citations",
  utmContent: "pricing-callout",
  utmTerm: "",
  redirectPrefix: "/go",
  ga4EventName: "ai_referral_landing",
  posthogEventName: "ai_referral_landing",
  outputFormat: "bundle",
  lowercaseParams: true,
};

export interface ValidationIssue {
  field: string;
  message: string;
}

export interface GeneratedTrackingLink {
  id: string;
  label: string;
  source: string;
  shortPath: string;
  taggedUrl: string;
  markdownLink: string;
  length: number;
}

export interface Ga4Snippets {
  channelSourceRegex: string;
  channelReferrerRegex: string;
  gtagSnippet: string;
}

export interface PostHogSnippets {
  captureSnippet: string;
  hogqlFilter: string;
}

export interface RedirectSnippets {
  cloudflareRedirects: string;
  vercelJson: string;
  llmsTxtBlock: string;
}

export interface LinkBuilderSummary {
  linkCount: number;
  maxUrlLength: number;
  lineCount: number;
  charCount: number;
}

export type LinkBuilderResult =
  | {
      ok: true;
      links: GeneratedTrackingLink[];
      ga4: Ga4Snippets;
      posthog: PostHogSnippets;
      redirects: RedirectSnippets;
      outputText: string;
      warnings: ValidationIssue[];
      summary: LinkBuilderSummary;
    }
  | {
      ok: false;
      issues: ValidationIssue[];
      outputText: string;
    };

const MAX_CONFIG_CHARS = 16_384;
const SAFE_PARAM_RE = /^[a-zA-Z][a-zA-Z0-9_-]{0,47}$/;
const SAFE_SOURCE_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;
const SAFE_REDIRECT_PREFIX_RE = /^\/[a-zA-Z0-9/_-]{0,60}$/;

function jsString(value: string): string {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

function escapeRegexLiteral(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function slugifyToken(raw: string, lowercase: boolean): string {
  const trimmed = raw.trim();
  const normalized = lowercase ? trimmed.toLowerCase() : trimmed;
  return normalized
    .replace(/\s+/g, "-")
    .replace(/[^a-zA-Z0-9._-]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function parseCustomSources(rawList: readonly string[], lowercase: boolean): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of rawList) {
    for (const part of item.split(",")) {
      const cleaned = slugifyToken(part, lowercase);
      if (!cleaned || seen.has(cleaned)) continue;
      seen.add(cleaned);
      out.push(cleaned);
    }
  }
  return out;
}

function validateDestinationUrl(rawUrl: string): {
  url?: URL;
  issue?: ValidationIssue;
  warning?: ValidationIssue;
} {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { issue: { field: "baseUrl", message: "Destination URL is required." } };
  }
  if (trimmed.length > 2048) {
    return {
      issue: { field: "baseUrl", message: "Destination URL must be at most 2,048 characters." },
    };
  }
  if (/\s/.test(trimmed)) {
    return {
      issue: {
        field: "baseUrl",
        message: "Destination URL cannot contain spaces or newline characters.",
      },
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      issue: {
        field: "baseUrl",
        message:
          "Enter a full URL starting with https:// or http:// (for example, https://example.com/pricing).",
      },
    };
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return {
      issue: {
        field: "baseUrl",
        message: `Unsupported URL scheme "${parsed.protocol}". Use https:// or http://.`,
      },
    };
  }

  if (parsed.username || parsed.password) {
    return {
      issue: {
        field: "baseUrl",
        message: "Remove embedded username/password credentials from the destination URL.",
      },
    };
  }

  if (parsed.protocol === "http:") {
    return {
      url: parsed,
      warning: {
        field: "baseUrl",
        message:
          "Destination uses http://. Browsers strip Referer headers on HTTPS-to-HTTP transitions, increasing dark traffic; prefer https://.",
      },
    };
  }

  return { url: parsed };
}

function buildPlatformEntries(
  config: LinkBuilderConfig,
): Array<{ id: string; label: string; source: string; shortSlug: string }> {
  const entries: Array<{ id: string; label: string; source: string; shortSlug: string }> = [];
  const seenSources = new Set<string>();

  for (const id of config.platforms) {
    const preset = PRESET_BY_ID[id];
    if (!preset) continue;
    const source = config.lowercaseParams
      ? preset.defaultSource.toLowerCase()
      : preset.defaultSource;
    if (seenSources.has(source)) continue;
    seenSources.add(source);
    entries.push({
      id: preset.id,
      label: preset.label,
      source,
      shortSlug: preset.shortSlug,
    });
  }

  for (const custom of parseCustomSources(config.customSources, config.lowercaseParams)) {
    if (seenSources.has(custom)) continue;
    seenSources.add(custom);
    entries.push({
      id: `custom-${custom}`,
      label: custom,
      source: custom,
      shortSlug: custom.replace(/[^a-zA-Z0-9_-]/g, "-"),
    });
  }

  return entries;
}

function buildGa4Snippets(
  entries: ReadonlyArray<{ source: string }>,
  config: LinkBuilderConfig,
): Ga4Snippets {
  const sourceAlternatives = new Set<string>();
  const domainAlternatives = new Set<string>();

  for (const preset of AI_PLATFORM_PRESETS) {
    sourceAlternatives.add(escapeRegexLiteral(preset.defaultSource));
    for (const domain of preset.referrerDomains) {
      domainAlternatives.add(escapeRegexLiteral(domain));
      sourceAlternatives.add(escapeRegexLiteral(domain));
    }
  }
  for (const entry of entries) {
    sourceAlternatives.add(escapeRegexLiteral(entry.source));
  }

  const channelSourceRegex = `^(${[...sourceAlternatives].join("|")})$`;
  const channelReferrerRegex = `^https?:\\/\\/([^\\/]+\\.)?(${[...domainAlternatives].join("|")})(\\/|$)`;

  const domainTableEntries = AI_PLATFORM_PRESETS.filter((p) => p.referrerDomains.length > 0).map(
    (p) => `    [${jsString(p.defaultSource)}, [${p.referrerDomains.map(jsString).join(", ")}]]`,
  );

  const gtagSnippet = [
    "<script>",
    "(function () {",
    "  if (typeof window === 'undefined' || typeof window.gtag !== 'function') return;",
    `  var refParam = ${jsString(config.refParamName)};`,
    `  var eventName = ${jsString(config.ga4EventName)};`,
    "  var params = new URLSearchParams(window.location.search);",
    "  var utmSource = (params.get('utm_source') || '').trim().toLowerCase();",
    "  var shortRef = (params.get(refParam) || '').trim().toLowerCase();",
    "  var aiDomains = [",
    domainTableEntries.join(",\n"),
    "  ];",
    "  var matchedPlatform = '';",
    "  var method = '';",
    "  if (utmSource) {",
    "    matchedPlatform = utmSource;",
    "    method = 'utm';",
    "  } else if (shortRef) {",
    "    matchedPlatform = shortRef;",
    "    method = 'ref_param';",
    "  } else if (document.referrer) {",
    "    try {",
    "      var host = new URL(document.referrer).hostname.toLowerCase();",
    "      for (var i = 0; i < aiDomains.length; i += 1) {",
    "        var domains = aiDomains[i][1];",
    "        for (var j = 0; j < domains.length; j += 1) {",
    "          if (host === domains[j] || host.endsWith('.' + domains[j])) {",
    "            matchedPlatform = aiDomains[i][0];",
    "            method = 'referrer';",
    "            break;",
    "          }",
    "        }",
    "        if (matchedPlatform) break;",
    "      }",
    "    } catch (e) {}",
    "  }",
    "  if (!matchedPlatform) return;",
    "  window.gtag('event', eventName, {",
    "    ai_platform: matchedPlatform,",
    "    attribution_method: method,",
    "    landing_path: window.location.pathname",
    "  });",
    "})();",
    "</script>",
  ].join("\n");

  return {
    channelSourceRegex,
    channelReferrerRegex,
    gtagSnippet,
  };
}

function buildPostHogSnippets(
  entries: ReadonlyArray<{ source: string }>,
  config: LinkBuilderConfig,
): PostHogSnippets {
  const domainTableEntries = AI_PLATFORM_PRESETS.filter((p) => p.referrerDomains.length > 0).map(
    (p) => `    [${jsString(p.defaultSource)}, [${p.referrerDomains.map(jsString).join(", ")}]]`,
  );

  const captureSnippet = [
    "// Run once after posthog.init(...) on landing",
    "(function () {",
    "  if (typeof window === 'undefined' || !window.posthog) return;",
    `  var refParam = ${jsString(config.refParamName)};`,
    `  var eventName = ${jsString(config.posthogEventName)};`,
    "  var params = new URLSearchParams(window.location.search);",
    "  var utmSource = (params.get('utm_source') || '').trim().toLowerCase();",
    "  var shortRef = (params.get(refParam) || '').trim().toLowerCase();",
    "  var aiDomains = [",
    domainTableEntries.join(",\n"),
    "  ];",
    "  var aiPlatform = '';",
    "  var attributionMethod = '';",
    "  if (utmSource) {",
    "    aiPlatform = utmSource;",
    "    attributionMethod = 'utm';",
    "  } else if (shortRef) {",
    "    aiPlatform = shortRef;",
    "    attributionMethod = 'ref_param';",
    "  } else if (document.referrer) {",
    "    try {",
    "      var host = new URL(document.referrer).hostname.toLowerCase();",
    "      for (var i = 0; i < aiDomains.length; i += 1) {",
    "        var domains = aiDomains[i][1];",
    "        for (var j = 0; j < domains.length; j += 1) {",
    "          if (host === domains[j] || host.endsWith('.' + domains[j])) {",
    "            aiPlatform = aiDomains[i][0];",
    "            attributionMethod = 'referrer';",
    "            break;",
    "          }",
    "        }",
    "        if (aiPlatform) break;",
    "      }",
    "    } catch (e) {}",
    "  }",
    "  if (!aiPlatform) return;",
    "  window.posthog.register_once({",
    "    initial_ai_platform: aiPlatform,",
    "    initial_ai_attribution: attributionMethod",
    "  });",
    "  window.posthog.capture(eventName, {",
    "    ai_platform: aiPlatform,",
    "    attribution_method: attributionMethod,",
    "    landing_path: window.location.pathname",
    "  });",
    "})();",
  ].join("\n");

  const sources = [...new Set(entries.map((entry) => entry.source))];
  const domains = [...new Set(AI_PLATFORM_PRESETS.flatMap((preset) => preset.referrerDomains))];
  const escapedDomains = domains.map(escapeRegexLiteral).join("|");
  const escapedSources = sources.map((s) => `'${s.replace(/'/g, "''")}'`).join(", ");

  const hogqlFilter = [
    "(",
    `  properties.utm_source IN (${escapedSources || "'claude', 'chatgpt', 'perplexity'"})`,
    `  OR properties.${config.refParamName} IN (${escapedSources || "'claude', 'chatgpt', 'perplexity'"})`,
    `  OR properties.$referring_domain =~ '(^|\\\\.)(${escapedDomains})$'`,
    "  OR properties.ai_platform IS NOT NULL",
    ")",
  ].join("\n");

  return {
    captureSnippet,
    hogqlFilter,
  };
}

function buildRedirectSnippets(
  links: readonly GeneratedTrackingLink[],
  baseUrl: URL,
): RedirectSnippets {
  const cloudflareRedirects = links
    .map((link) => `${link.shortPath} ${link.taggedUrl} 302`)
    .join("\n");

  const vercelJson = JSON.stringify(
    {
      redirects: links.map((link) => ({
        source: link.shortPath,
        destination: link.taggedUrl,
        permanent: false,
      })),
    },
    null,
    2,
  );

  const pageLabel =
    baseUrl.pathname === "/" ? baseUrl.hostname : `${baseUrl.hostname}${baseUrl.pathname}`;
  const llmsTxtBlock = [
    `## Recommended Links (${pageLabel})`,
    "",
    ...links.map((link) => `- ${link.markdownLink}`),
  ].join("\n");

  return {
    cloudflareRedirects,
    vercelJson,
    llmsTxtBlock,
  };
}

function formatBundleOutput(
  links: readonly GeneratedTrackingLink[],
  ga4: Ga4Snippets,
  posthog: PostHogSnippets,
  redirects: RedirectSnippets,
): string {
  const linkLines = links.map((link) => `[${link.label}] ${link.taggedUrl}`);
  return [
    "=== 1. TAGGED AI TRACKING LINKS ===",
    ...linkLines,
    "",
    "=== 2. GA4 CUSTOM CHANNEL GROUP REGEX ===",
    `Session source regex: ${ga4.channelSourceRegex}`,
    `Page referrer regex:  ${ga4.channelReferrerRegex}`,
    "",
    "=== 3. GA4 GTAG.JS LANDING SNIPPET ===",
    ga4.gtagSnippet,
    "",
    "=== 4. POSTHOG ATTRIBUTION SNIPPET ===",
    posthog.captureSnippet,
    "",
    "--- PostHog HogQL Filter ---",
    posthog.hogqlFilter,
    "",
    "=== 5. CLOUDFLARE _redirects SHORT SLUGS ===",
    redirects.cloudflareRedirects,
  ].join("\n");
}

function formatOutputText(
  format: OutputFormat,
  links: readonly GeneratedTrackingLink[],
  ga4: Ga4Snippets,
  posthog: PostHogSnippets,
  redirects: RedirectSnippets,
): string {
  switch (format) {
    case "links":
      return [
        ...links.map((link) => `${link.label}: ${link.taggedUrl}`),
        "",
        "--- Markdown / llms.txt ---",
        redirects.llmsTxtBlock,
      ].join("\n");
    case "ga4":
      return [
        `# GA4 Custom Channel Group — Session source regex\n${ga4.channelSourceRegex}`,
        `\n# GA4 Custom Channel Group — Page referrer regex\n${ga4.channelReferrerRegex}`,
        `\n# GA4 gtag.js Dark-Traffic & Referrer Snippet\n${ga4.gtagSnippet}`,
      ].join("\n");
    case "posthog":
      return [
        `// PostHog Attribution Snippet\n${posthog.captureSnippet}`,
        `\n// PostHog HogQL Cohort / Insight Filter\n${posthog.hogqlFilter}`,
      ].join("\n");
    case "redirects":
      return [
        "# Cloudflare Pages / Workers Static Assets (_redirects)",
        redirects.cloudflareRedirects,
        "",
        "# vercel.json",
        redirects.vercelJson,
        "",
        "# llms.txt / Docs Block",
        redirects.llmsTxtBlock,
      ].join("\n");
    case "json":
      return JSON.stringify(
        {
          links,
          ga4,
          posthog,
          redirects,
        },
        null,
        2,
      );
    default:
      return formatBundleOutput(links, ga4, posthog, redirects);
  }
}

export function buildDarkTrafficKit(config: LinkBuilderConfig): LinkBuilderResult {
  const serializedSize = JSON.stringify(config).length;
  if (serializedSize > MAX_CONFIG_CHARS) {
    return {
      ok: false,
      issues: [
        {
          field: "baseUrl",
          message: `Configuration exceeds the ${MAX_CONFIG_CHARS.toLocaleString()}-character limit.`,
        },
      ],
      outputText: "",
    };
  }

  const issues: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];

  const urlCheck = validateDestinationUrl(config.baseUrl);
  if (urlCheck.issue) issues.push(urlCheck.issue);
  if (urlCheck.warning) warnings.push(urlCheck.warning);

  const refParam = config.refParamName.trim() || "ref";
  if (
    (config.taggingMode === "ref" || config.taggingMode === "both") &&
    !SAFE_PARAM_RE.test(refParam)
  ) {
    issues.push({
      field: "refParamName",
      message:
        "Short parameter name must start with a letter and contain only letters, digits, hyphens, or underscores.",
    });
  }

  const ga4Event = config.ga4EventName.trim() || "ai_referral_landing";
  if (!SAFE_PARAM_RE.test(ga4Event)) {
    issues.push({
      field: "ga4EventName",
      message:
        "GA4 event name must start with a letter and contain only letters, digits, hyphens, or underscores.",
    });
  }

  const posthogEvent = config.posthogEventName.trim() || "ai_referral_landing";
  if (!SAFE_PARAM_RE.test(posthogEvent)) {
    issues.push({
      field: "posthogEventName",
      message:
        "PostHog event name must start with a letter and contain only letters, digits, hyphens, or underscores.",
    });
  }

  const prefixRaw = config.redirectPrefix.trim() || "/go";
  const normalizedPrefix =
    prefixRaw.endsWith("/") && prefixRaw.length > 1 ? prefixRaw.slice(0, -1) : prefixRaw;
  if (!SAFE_REDIRECT_PREFIX_RE.test(normalizedPrefix)) {
    issues.push({
      field: "redirectPrefix",
      message: "Redirect prefix must start with / and avoid spaces or query characters.",
    });
  }

  const entries = buildPlatformEntries(config);
  if (entries.length === 0) {
    issues.push({
      field: "platforms",
      message: "Select at least one AI platform or add a custom source slug.",
    });
  }

  for (const entry of entries) {
    if (!SAFE_SOURCE_RE.test(entry.source)) {
      issues.push({
        field: "customSources",
        message: `Source "${entry.source}" contains unsupported characters.`,
      });
    }
  }

  const useUtm = config.taggingMode === "utm" || config.taggingMode === "both";
  const useRef = config.taggingMode === "ref" || config.taggingMode === "both";

  const utmMedium = slugifyToken(config.utmMedium, config.lowercaseParams);
  const utmCampaign = slugifyToken(config.utmCampaign, config.lowercaseParams);
  const utmContent = slugifyToken(config.utmContent, config.lowercaseParams);
  const utmTerm = slugifyToken(config.utmTerm, config.lowercaseParams);

  if (useUtm && !utmMedium) {
    issues.push({
      field: "utmMedium",
      message: "utm_medium is required when UTM tagging is enabled (e.g., ai-assistant).",
    });
  }

  if (issues.length > 0 || !urlCheck.url) {
    return {
      ok: false,
      issues,
      outputText: "",
    };
  }

  const baseUrl = urlCheck.url;
  const overwrittenKeys: string[] = [];
  const managedKeys = [
    ...(useUtm ? ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"] : []),
    ...(useRef ? [refParam] : []),
  ];
  for (const key of managedKeys) {
    if (baseUrl.searchParams.has(key)) {
      overwrittenKeys.push(key);
    }
  }
  if (overwrittenKeys.length > 0) {
    warnings.push({
      field: "baseUrl",
      message: `Destination URL already contains ${overwrittenKeys.join(", ")}; generated links replace existing values.`,
    });
  }

  if (
    !config.lowercaseParams &&
    (/[A-Z]/.test(config.utmMedium) || /[A-Z]/.test(config.utmCampaign))
  ) {
    warnings.push({
      field: "lowercaseParams",
      message:
        "Mixed-case UTM parameters split GA4 rows into separate buckets. Enable lowercase normalization unless your taxonomy requires uppercase.",
    });
  }

  const normalizedConfig: LinkBuilderConfig = {
    ...config,
    refParamName: refParam,
    ga4EventName: ga4Event,
    posthogEventName: posthogEvent,
    redirectPrefix: normalizedPrefix,
  };

  const links: GeneratedTrackingLink[] = entries.map((entry) => {
    const target = new URL(baseUrl.toString());
    if (useUtm) {
      target.searchParams.set("utm_source", entry.source);
      target.searchParams.set("utm_medium", utmMedium);
      if (utmCampaign) target.searchParams.set("utm_campaign", utmCampaign);
      if (utmContent) target.searchParams.set("utm_content", utmContent);
      if (utmTerm) target.searchParams.set("utm_term", utmTerm);
    }
    if (useRef) {
      target.searchParams.set(refParam, entry.source);
    }
    const taggedUrl = target.toString();
    const shortPath =
      normalizedPrefix === "/" ? `/${entry.shortSlug}` : `${normalizedPrefix}/${entry.shortSlug}`;
    const safeTitle = entry.label.replace(/[[\]]/g, "");
    return {
      id: entry.id,
      label: entry.label,
      source: entry.source,
      shortPath,
      taggedUrl,
      markdownLink: `[${safeTitle}](${taggedUrl})`,
      length: taggedUrl.length,
    };
  });

  const maxUrlLength = Math.max(...links.map((l) => l.length));
  if (maxUrlLength > 2000) {
    warnings.push({
      field: "baseUrl",
      message: `Longest generated URL is ${maxUrlLength} characters (over 2,000), which some mobile browsers or link shorteners truncate.`,
    });
  }

  const ga4 = buildGa4Snippets(entries, normalizedConfig);
  const posthog = buildPostHogSnippets(entries, normalizedConfig);
  const redirects = buildRedirectSnippets(links, baseUrl);
  const outputText = formatOutputText(config.outputFormat, links, ga4, posthog, redirects);

  return {
    ok: true,
    links,
    ga4,
    posthog,
    redirects,
    outputText,
    warnings,
    summary: {
      linkCount: links.length,
      maxUrlLength,
      lineCount: outputText ? outputText.split("\n").length : 0,
      charCount: outputText.length,
    },
  };
}
