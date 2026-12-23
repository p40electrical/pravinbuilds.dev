export const TEE_PROVIDERS = ["NEAR AI", "Chutes", "Cohere", "Tinfoil"] as const;
export type TeeProvider = (typeof TEE_PROVIDERS)[number];

export interface TeeModel {
  slug: string;
  name: string;
  family: string;
  providers: TeeProvider[];
  alias: boolean;
  context: string;
  note: string;
}

const MODEL_LIST: TeeModel[] = [
  {
    slug: "deepseek/deepseek-v4.1-flash-1017:tee",
    name: "DeepSeek V4.1 Flash 1017",
    family: "DeepSeek V4.1 Flash",
    providers: ["NEAR AI"],
    alias: false,
    context: "1,048,576 tokens",
    note: "Dated 1017 checkpoint; TEE endpoint is served by NEAR AI.",
  },
  {
    slug: "deepseek/deepseek-v4.1-flash-1214:tee",
    name: "DeepSeek V4.1 Flash 1214",
    family: "DeepSeek V4.1 Flash",
    providers: ["Chutes", "Tinfoil"],
    alias: false,
    context: "1,048,576 tokens",
    note: "Dated 1214 checkpoint; routes to Chutes or Tinfoil TEE endpoints.",
  },
  {
    slug: "z-ai/glm-5.3-flash:tee",
    name: "GLM 5.3 Flash",
    family: "GLM 5.3",
    providers: ["NEAR AI"],
    alias: false,
    context: "1,048,576 tokens",
    note: "OpenRouter uses z-ai as the provider prefix for GLM models.",
  },
  {
    slug: "z-ai/glm-5.3:tee",
    name: "GLM 5.3",
    family: "GLM 5.3",
    providers: ["Tinfoil"],
    alias: false,
    context: "1,048,576 tokens",
    note: "TEE endpoint is served by Tinfoil.",
  },
  {
    slug: "z-ai/glm-5.1:tee",
    name: "GLM 5.1",
    family: "GLM 5.1",
    providers: ["Chutes"],
    alias: false,
    context: "202,752 tokens",
    note: "TEE endpoint is served by Chutes.",
  },
  {
    slug: "moonshotai/kimi-k3.1-pro:tee",
    name: "Kimi K3.1 Pro",
    family: "Kimi K3",
    providers: ["Tinfoil"],
    alias: false,
    context: "1,048,576 tokens",
    note: "TEE endpoint is served by Tinfoil.",
  },
  {
    slug: "moonshotai/kimi-k3:tee",
    name: "Kimi K3",
    family: "Kimi K3",
    providers: ["Chutes"],
    alias: false,
    context: "1,048,576 tokens",
    note: "TEE endpoint is served by Chutes.",
  },
  {
    slug: "qwen/qwen4-35b-a3b:tee",
    name: "Qwen4 35B A3B",
    family: "Qwen4",
    providers: ["Chutes", "Cohere"],
    alias: false,
    context: "1,048,576 tokens",
    note: "Routes to Chutes or Cohere TEE endpoints.",
  },
  {
    slug: "qwen/qwen3.8-27b:tee",
    name: "Qwen3.8 27B",
    family: "Qwen3.8",
    providers: ["Chutes", "Cohere"],
    alias: false,
    context: "262,144 tokens",
    note: "Routes to Chutes or Cohere TEE endpoints.",
  },
  {
    slug: "qwen/qwen3.6-27b:tee",
    name: "Qwen3.6 27B",
    family: "Qwen3.6",
    providers: ["Chutes"],
    alias: false,
    context: "262,144 tokens",
    note: "TEE endpoint is served by Chutes.",
  },
  {
    slug: "qwen/qwen3.5-27b:tee",
    name: "Qwen3.5 27B",
    family: "Qwen3.5",
    providers: ["Chutes"],
    alias: false,
    context: "262,144 tokens",
    note: "TEE endpoint is served by Chutes.",
  },
  {
    slug: "google/gemma-4-31b-it:tee",
    name: "Gemma 4 31B",
    family: "Gemma 4",
    providers: ["Chutes", "Cohere", "Tinfoil"],
    alias: false,
    context: "262,144 tokens",
    note: "Three TEE providers: Chutes, Cohere, and Tinfoil.",
  },
  {
    slug: "google/gemma-4-26b-a4b-it:tee",
    name: "Gemma 4 26B A4B",
    family: "Gemma 4",
    providers: ["Chutes", "Cohere"],
    alias: false,
    context: "262,144 tokens",
    note: "Routes to Chutes or Cohere TEE endpoints.",
  },
  {
    slug: "amazon/ergo-1.0:tee",
    name: "Amazon Ergo 1.0",
    family: "Amazon Ergo",
    providers: ["Chutes"],
    alias: false,
    context: "1,048,576 tokens",
    note: "TEE endpoint is served by Chutes.",
  },
  {
    slug: "thinkingmachines/inkling-2-mini:tee",
    name: "Inkling 2 Mini",
    family: "Inkling 2",
    providers: ["Chutes"],
    alias: false,
    context: "262,144 tokens",
    note: "OpenRouter uses thinkingmachines as the provider prefix.",
  },
  {
    slug: "thinkingmachines/inkling-2-small:tee",
    name: "Inkling 2 Small",
    family: "Inkling 2",
    providers: ["Tinfoil"],
    alias: false,
    context: "524,288 tokens",
    note: "TEE endpoint is served by Tinfoil.",
  },
];

const ALIAS_LIST: TeeModel[] = [
  {
    slug: "~deepseek/deepseek-flash-latest:tee",
    name: "DeepSeek Flash Latest",
    family: "DeepSeek Flash",
    providers: [],
    alias: true,
    context: "Varies by resolved checkpoint",
    note: "Latest alias: resolves to the newest DeepSeek Flash TEE endpoint and provider availability follows that model.",
  },
  {
    slug: "~z-ai/glm-latest:tee",
    name: "GLM Latest",
    family: "GLM",
    providers: [],
    alias: true,
    context: "Varies by resolved checkpoint",
    note: "Latest alias: resolves to the newest GLM TEE endpoint and provider availability follows that model.",
  },
  {
    slug: "~z-ai/glm-flash-latest:tee",
    name: "GLM Flash Latest",
    family: "GLM Flash",
    providers: [],
    alias: true,
    context: "Varies by resolved checkpoint",
    note: "Latest alias: resolves to the newest GLM Flash TEE endpoint and provider availability follows that model.",
  },
  {
    slug: "~moonshotai/kimi-pro-latest:tee",
    name: "Kimi Pro Latest",
    family: "Kimi Pro",
    providers: [],
    alias: true,
    context: "Varies by resolved checkpoint",
    note: "Latest alias: resolves to the newest Kimi Pro TEE endpoint and provider availability follows that model.",
  },
  {
    slug: "~moonshotai/kimi-latest:tee",
    name: "Kimi Latest",
    family: "Kimi",
    providers: [],
    alias: true,
    context: "Varies by resolved checkpoint",
    note: "Latest alias: resolves to the newest Kimi TEE endpoint and provider availability follows that model.",
  },
];

export const TEE_MODELS: TeeModel[] = MODEL_LIST;
export const TEE_ALIASES: TeeModel[] = ALIAS_LIST;
export const ALL_TEE_MODELS: TeeModel[] = [...MODEL_LIST, ...ALIAS_LIST];

const BY_BASE_SLUG = new Map<string, TeeModel>(
  ALL_TEE_MODELS.map((model) => [model.slug.slice(0, -":tee".length), model]),
);

export const MAX_INPUT_CHARS = 16_384;
export const MAX_CODE_MATCHES = 64;

export const REQUEST_STYLES = ["suffix", "provider"] as const;
export type RequestStyle = (typeof REQUEST_STYLES)[number];

export interface GeneratorOptions {
  style: RequestStyle;
  zdr: boolean;
}

export const DEFAULT_OPTIONS: GeneratorOptions = { style: "suffix", zdr: true };

export const SAMPLE_INPUT = `const client = new OpenAI({
  baseURL: "https://openrouter.ai/api/v1",
});

const completion = await client.chat.completions.create({
  model: "deepseek/deepseek-v4.1-flash-1214",
  messages: [{ role: "user", content: "Summarize this supplier contract clause." }],
});`;

export const THREAT_BOUNDARY = [
  "Protected: the model runs inside a hardware-isolated TEE, so the provider's operators, host machines, and network handle only ciphertext. Prompts and completions are decrypted only inside the attested enclave.",
  "Not protected: OpenRouter still sees your request in plaintext before it seals it to the enclave key. This is encryption from OpenRouter to the provider's enclave, not end-to-end encryption from your device.",
  "Not protected: an attestation proves which known software stack is running in confidential-computing mode, not that the model's answers are correct. OpenRouter re-checks every enclave every few minutes and stops using keys not re-verified within the hour.",
  "No fallback: if no attested TEE endpoint is available for the model, including an unsupported slug, the request fails with HTTP 404 instead of routing to a regular endpoint.",
  "Storage: OpenRouter does not store prompt or completion content for :tee requests. TEE sits on top of ZDR rather than replacing it.",
] as const;

export const ZDR_TIERS = [
  {
    name: "Provisional",
    rule: "New or unverified provider. Retention and training show Unknown. Never ZDR, excluded from the default router, and off unless you opt in.",
  },
  {
    name: "Safety Retention",
    rule: "May keep prompts and responses only to detect, investigate, and prevent abuse. Never used for training. You choose whether ZDR requests can use it.",
  },
  {
    name: "Standard ZDR",
    rule: "Self-attested no retention or training, tested continuously with canaries and fingerprinting.",
  },
  {
    name: "Verified ZDR",
    rule: "Standard ZDR plus a quarterly independent audit. Routing only to Verified ZDR endpoints is an opt-in toggle that reduces the endpoints available.",
  },
] as const;

export const ZDR_NOTES = [
  "The four provider tiers take effect on December 24, 2026. Verified ZDR is free on every plan.",
  "Per-request ZDR uses provider.zdr: true. Account-wide ZDR lives in privacy settings, and API-key guardrails can enforce it for a set of keys.",
  "Verified-ZDR-only routing is an account or guardrail toggle. OpenRouter documents no provider.verified_zdr request field.",
  "OpenRouter adds no surcharge for :tee, but each provider prices its own endpoint and time to first token can be higher because confidential computing adds overhead and TEE capacity is still small.",
  "Most frontier closed models do not run in TEEs yet, so ZDR remains the control for those models.",
] as const;

export type Verdict = "tee-supported" | "tee-alias" | "unlisted-tee" | "not-tee-capable";
export type IssueSeverity = "error" | "warning" | "info";

export interface RewriteIssue {
  severity: IssueSeverity;
  code: string;
  message: string;
  line?: number;
  column?: number;
}

export interface ModelAnalysis {
  requested: string;
  base: string;
  variant: string | null;
  catalog: TeeModel | null;
  verdict: Verdict;
  providers: TeeProvider[];
  teeSlug: string | null;
  regularSlug: string;
  issues: RewriteIssue[];
}

export interface GenerationSuccess {
  ok: true;
  inputKind: "slug" | "json" | "snippet";
  requestedModel: string;
  model: string;
  base: string;
  variant: string | null;
  catalogSlug: string | null;
  modelName: string | null;
  family: string | null;
  context: string | null;
  alias: boolean;
  teeApplied: boolean;
  verdict: Verdict;
  verdictLabel: string;
  providers: TeeProvider[];
  options: GeneratorOptions;
  request: Record<string, unknown>;
  requestJson: string;
  curl: string;
  typescript: string;
  python: string;
  codeDiff: string | null;
  codeIssues: RewriteIssue[];
  issues: RewriteIssue[];
  errors: RewriteIssue[];
  warnings: RewriteIssue[];
  infos: RewriteIssue[];
  report: string;
  stats: {
    providers: number;
    errors: number;
    warnings: number;
    notes: number;
    teeModels: number;
    teeAliases: number;
    lines: number;
    chars: number;
  };
}

export interface GenerationFailure {
  ok: false;
  error: string;
  line?: number;
  column?: number;
}

export type GenerationResult = GenerationSuccess | GenerationFailure;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function positionAt(text: string, index: number): { line: number; column: number } {
  const limit = Math.max(0, Math.min(index, text.length));
  let line = 1;
  let lastNewline = -1;
  for (let i = 0; i < limit; i += 1) {
    if (text.charCodeAt(i) === 10) {
      line += 1;
      lastNewline = i;
    }
  }
  return { line, column: limit - lastNewline };
}

function withPosition(
  issue: RewriteIssue,
  position: { line: number; column: number } | undefined,
): RewriteIssue {
  if (!position) return issue;
  return { ...issue, line: position.line, column: position.column };
}

function cleanSlug(raw: string): string {
  return raw
    .trim()
    .replace(/^[`"'([]+/, "")
    .replace(/[`"'),.;\]]+$/, "")
    .toLowerCase();
}

const SLUG_PATTERN = /^~?[a-z0-9][a-z0-9-]*\/[a-z0-9][a-z0-9._-]*(?::[a-z0-9-]+)?$/i;
const QUOTED_SLUG_PATTERN =
  /(["'`])(~?[a-zA-Z0-9][a-zA-Z0-9-]*\/[a-zA-Z0-9][a-zA-Z0-9._-]*(?::[a-zA-Z0-9-]+)?)\1/g;

export function getTeeModel(slug: string): TeeModel | undefined {
  const cleaned = cleanSlug(slug);
  const base = cleaned.includes(":") ? cleaned.slice(0, cleaned.indexOf(":")) : cleaned;
  return BY_BASE_SLUG.get(base);
}

export function analyzeSlug(
  raw: string,
  position?: { line: number; column: number },
): ModelAnalysis {
  const requested = cleanSlug(raw);
  const colon = requested.indexOf(":");
  const base = colon === -1 ? requested : requested.slice(0, colon);
  const variant = colon === -1 ? null : requested.slice(colon + 1);
  const catalog = BY_BASE_SLUG.get(base) ?? null;
  const issues: RewriteIssue[] = [];

  if (variant && variant !== "tee") {
    issues.push(
      withPosition(
        {
          severity: "warning",
          code: "variant_conflict",
          message: `":${variant}" is a different OpenRouter request variant and cannot be combined with :tee. The rewritten request uses :tee only.`,
        },
        position,
      ),
    );
  }

  if (catalog) {
    const verdict: Verdict = catalog.alias ? "tee-alias" : "tee-supported";
    if (catalog.alias) {
      issues.push(
        withPosition(
          {
            severity: "info",
            code: "alias_resolution",
            message: `${catalog.slug} is a latest alias: ${catalog.note}`,
          },
          position,
        ),
      );
    } else if (catalog.providers.length > 1) {
      issues.push(
        withPosition(
          {
            severity: "info",
            code: "multi_provider_tee",
            message: `${catalog.name} has ${catalog.providers.length} TEE providers (${catalog.providers.join(", ")}). Routing chooses among attested TEE endpoints only.`,
          },
          position,
        ),
      );
    }
    return {
      requested,
      base,
      variant,
      catalog,
      verdict,
      providers: catalog.providers,
      teeSlug: catalog.slug,
      regularSlug: catalog.slug.slice(0, -":tee".length),
      issues,
    };
  }

  if (variant === "tee") {
    issues.push(
      withPosition(
        {
          severity: "error",
          code: "unlisted_tee_404",
          message: `"${requested}" is not one of the 16 supported :tee models or 5 latest aliases. :tee never falls back to a regular endpoint, so OpenRouter returns HTTP 404. The rewritten request removes :tee and uses ZDR on the regular model instead.`,
        },
        position,
      ),
    );
    return {
      requested,
      base,
      variant,
      catalog: null,
      verdict: "unlisted-tee",
      providers: [],
      teeSlug: null,
      regularSlug: base,
      issues,
    };
  }

  issues.push(
    withPosition(
      {
        severity: "error",
        code: "no_tee_endpoint",
        message: `"${requested}" has no documented :tee endpoint. Adding :tee fails closed with HTTP 404. The generated request keeps the regular model and uses provider.zdr: true instead.`,
      },
      position,
    ),
  );
  return {
    requested,
    base,
    variant,
    catalog: null,
    verdict: "not-tee-capable",
    providers: [],
    teeSlug: null,
    regularSlug: requested,
    issues,
  };
}

interface SnippetMatch {
  raw: string;
  index: number;
  length: number;
  line: number;
  column: number;
}

function findSnippetMatches(text: string): SnippetMatch[] {
  const matches: SnippetMatch[] = [];
  QUOTED_SLUG_PATTERN.lastIndex = 0;
  let match = QUOTED_SLUG_PATTERN.exec(text);
  while (match !== null && matches.length < MAX_CODE_MATCHES) {
    const raw = match[2];
    if (raw) {
      const index = match.index + 1;
      const lineStart = text.lastIndexOf("\n", index - 1) + 1;
      const lineEnd = text.indexOf("\n", index);
      const lineText = text.slice(lineStart, lineEnd === -1 ? text.length : lineEnd);
      const known = BY_BASE_SLUG.has(raw.includes(":") ? raw.slice(0, raw.indexOf(":")) : raw);
      if (known || /model/i.test(lineText)) {
        const position = positionAt(text, index);
        matches.push({
          raw,
          index,
          length: raw.length,
          line: position.line,
          column: position.column,
        });
      }
    }
    match = QUOTED_SLUG_PATTERN.exec(text);
  }
  return matches;
}

function parseJsonPosition(message: string, text: string): { line?: number; column?: number } {
  const lineColumn = /line (\d+) column (\d+)/i.exec(message);
  if (lineColumn) {
    return { line: Number(lineColumn[1]), column: Number(lineColumn[2]) };
  }
  const position = /position (\d+)/i.exec(message);
  if (position) {
    const pos = positionAt(text, Number(position[1]));
    return { line: pos.line, column: pos.column };
  }
  return {};
}

function scanJsonErrorPosition(text: string): { line: number; column: number } {
  const stack: string[] = [];
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === "{" || ch === "[") {
      stack.push(ch);
      continue;
    }
    if (ch === "}" || ch === "]") {
      const open = stack.pop();
      if ((ch === "}" && open !== "{") || (ch === "]" && open !== "[")) {
        return positionAt(text, i);
      }
    }
  }
  return positionAt(text, inString || stack.length > 0 ? text.length : 0);
}

function findModelKeyPosition(text: string): { line: number; column: number } {
  const match = /"model"\s*:\s*"/.exec(text);
  if (!match) return { line: 1, column: 1 };
  return positionAt(text, match.index + match[0].length);
}

function verdictLabelFor(analysis: ModelAnalysis): string {
  switch (analysis.verdict) {
    case "tee-supported":
      return "TEE supported";
    case "tee-alias":
      return "TEE latest alias";
    case "unlisted-tee":
      return "Unsupported :tee model (HTTP 404, fail closed)";
    case "not-tee-capable":
      return "No TEE endpoint; ZDR fallback";
  }
}

function buildRequest(
  analysis: ModelAnalysis,
  options: GeneratorOptions,
  original: Record<string, unknown> | null,
  issues: RewriteIssue[],
): Record<string, unknown> {
  const teeApplied = analysis.catalog !== null;
  const model = teeApplied
    ? options.style === "suffix"
      ? analysis.catalog?.slug
      : analysis.regularSlug
    : analysis.regularSlug;
  if (!model) throw new Error("Model could not be resolved.");

  let sourceProvider: Record<string, unknown> = {};
  if (original && original.provider !== undefined) {
    if (isPlainObject(original.provider)) {
      sourceProvider = { ...original.provider };
    } else {
      issues.push({
        severity: "warning",
        code: "provider_not_object",
        message:
          "The existing provider field is not an object. The rewritten request replaces it with a provider object.",
      });
    }
  }
  const provider: Record<string, unknown> = { ...sourceProvider };

  if (teeApplied) {
    if (options.style === "provider") {
      provider.tee = true;
    } else if ("tee" in provider) {
      delete provider.tee;
      issues.push({
        severity: "info",
        code: "provider_tee_removed",
        message:
          "The existing provider.tee field was removed because the :tee model suffix already restricts routing to TEE endpoints.",
      });
    }
  } else {
    if ("tee" in provider) {
      delete provider.tee;
      issues.push({
        severity: "warning",
        code: "provider_tee_removed_404",
        message:
          "provider.tee was removed because this model has no TEE endpoint; keeping it would fail closed with HTTP 404.",
      });
    }
    if (analysis.variant === "tee") {
      issues.push({
        severity: "warning",
        code: "tee_suffix_removed_404",
        message:
          "The :tee suffix was removed because this model has no TEE endpoint; keeping it would fail closed with HTTP 404.",
      });
    }
  }

  if (options.zdr) {
    provider.zdr = true;
  } else if (provider.zdr === true) {
    issues.push({
      severity: "info",
      code: "existing_zdr_kept",
      message:
        "The existing provider.zdr: true setting was kept even though the ZDR toggle is off.",
    });
  }

  const request: Record<string, unknown> = { model };
  if (original) {
    for (const [key, value] of Object.entries(original)) {
      if (key === "model" || key === "provider") continue;
      request[key] = value;
    }
  } else {
    request.messages = [{ role: "user", content: "Hello" }];
  }
  if (Object.keys(provider).length > 0) request.provider = provider;
  return request;
}

function toPythonLiteral(value: unknown, depth = 0): string {
  const pad = "    ".repeat(depth);
  const childPad = "    ".repeat(depth + 1);
  if (value === null || value === undefined) return "None";
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "0";
  if (typeof value === "boolean") return value ? "True" : "False";
  if (Array.isArray(value)) {
    if (value.length === 0) return "[]";
    if (value.every((item) => typeof item !== "object" || item === null)) {
      return `[${value.map((item) => toPythonLiteral(item, depth)).join(", ")}]`;
    }
    return `[\n${value.map((item) => `${childPad}${toPythonLiteral(item, depth + 1)},`).join("\n")}\n${pad}]`;
  }
  if (isPlainObject(value)) {
    const entries = Object.entries(value);
    if (entries.length === 0) return "{}";
    return `{\n${entries
      .map(
        ([key, item]) => `${childPad}${JSON.stringify(key)}: ${toPythonLiteral(item, depth + 1)},`,
      )
      .join("\n")}\n${pad}}`;
  }
  return "None";
}

function buildCurl(requestJson: string): string {
  const escaped = requestJson.replace(/'/g, "'\\''");
  return [
    "curl https://openrouter.ai/api/v1/chat/completions \\",
    '  -H "Authorization: Bearer $OPENROUTER_API_KEY" \\',
    '  -H "Content-Type: application/json" \\',
    `  -d '${escaped}'`,
  ].join("\n");
}

function buildTypeScript(request: Record<string, unknown>): string {
  const body = JSON.stringify(request, null, 2)
    .split("\n")
    .map((line, index) => (index === 0 ? line : `  ${line}`))
    .join("\n");
  return [
    'const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {',
    '  method: "POST",',
    "  headers: {",
    "    Authorization: `Bearer $" + "{process.env.OPENROUTER_API_KEY}`,",
    '    "Content-Type": "application/json",',
    "  },",
    `  body: JSON.stringify(${body}),`,
    "});",
    "",
    "const data = await response.json();",
  ].join("\n");
}

function toPythonInline(value: unknown): string {
  if (value === null || value === undefined) return "None";
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "0";
  if (typeof value === "boolean") return value ? "True" : "False";
  if (Array.isArray(value)) return `[${value.map((item) => toPythonInline(item)).join(", ")}]`;
  if (isPlainObject(value)) {
    return `{${Object.entries(value)
      .map(([key, item]) => `${JSON.stringify(key)}: ${toPythonInline(item)}`)
      .join(", ")}}`;
  }
  return "None";
}

function buildPython(request: Record<string, unknown>): string {
  const lines = [
    "import os",
    "from openai import OpenAI",
    "",
    "client = OpenAI(",
    '    base_url="https://openrouter.ai/api/v1",',
    '    api_key=os.environ["OPENROUTER_API_KEY"],',
    ")",
    "",
    "response = client.chat.completions.create(",
    `    model=${JSON.stringify(String(request.model ?? ""))},`,
  ];
  const messages = request.messages;
  if (messages !== undefined) {
    lines.push(`    messages=${toPythonLiteral(messages, 1)},`);
  }
  const provider = request.provider;
  if (isPlainObject(provider) && Object.keys(provider).length > 0) {
    lines.push(`    extra_body={"provider": ${toPythonInline(provider)}},`);
  }
  lines.push(")");
  return lines.join("\n");
}

function buildReport(
  result: Omit<GenerationSuccess, "report" | "stats" | "errors" | "warnings" | "infos" | "issues">,
  issues: RewriteIssue[],
): string {
  const lines: string[] = [
    "OpenRouter :tee / ZDR configuration",
    `Model: ${result.requestedModel} -> ${result.model}`,
    `Status: ${result.verdictLabel}`,
    `TEE applied: ${result.teeApplied ? "yes" : "no (ZDR fallback request generated)"}`,
    `Routing style: ${result.options.style === "suffix" ? ":tee model suffix" : "provider.tee: true"}`,
    `Per-request ZDR: ${result.options.zdr ? "provider.zdr: true" : "off"}`,
    "",
    "=== 1. Model check ===",
  ];

  if (result.catalogSlug) {
    lines.push(`Catalog slug: ${result.catalogSlug}`);
    lines.push(`Display name: ${result.modelName ?? "Unknown"}`);
    lines.push(`Context window: ${result.context ?? "Unknown"}`);
    lines.push(
      `TEE providers: ${result.providers.length > 0 ? result.providers.join(", ") : "Varies for this latest alias"}`,
    );
    lines.push(`Regular slug: ${result.base}`);
  } else {
    lines.push(`No documented :tee endpoint for "${result.requestedModel}".`);
    lines.push(
      "OpenRouter returns HTTP 404 for :tee when no attested TEE endpoint exists; it never falls back.",
    );
    lines.push(
      "Generated request keeps the regular model with provider.zdr: true as the ZDR fallback.",
    );
  }
  lines.push("");

  lines.push("=== 2. Rewritten request JSON ===", result.requestJson, "");
  lines.push("=== 3. cURL ===", result.curl, "");
  lines.push("=== 4. TypeScript (fetch) ===", result.typescript, "");
  lines.push("=== 5. Python (OpenAI SDK) ===", result.python, "");

  if (result.codeDiff !== null) {
    lines.push("=== 6. Rewritten SDK snippet ===", result.codeDiff, "");
    if (result.options.style === "provider") {
      lines.push(
        "Note: SDK snippets are rewritten with the :tee suffix because it is the only safe in-place edit. The JSON request above shows your selected provider.tee style.",
        "",
      );
    }
  }

  lines.push("=== 7. What :tee protects and what it does not ===");
  for (const note of THREAT_BOUNDARY) lines.push(`- ${note}`);
  lines.push("");

  lines.push("=== 8. ZDR provider tiers (effective December 24, 2026) ===");
  for (const tier of ZDR_TIERS) lines.push(`- ${tier.name}: ${tier.rule}`);
  for (const note of ZDR_NOTES) lines.push(`- ${note}`);
  lines.push("");

  if (issues.length > 0) {
    lines.push(`=== 9. Checks and notes (${issues.length}) ===`);
    for (const issue of issues) {
      const location =
        issue.line !== undefined && issue.column !== undefined
          ? ` (line ${issue.line}, col ${issue.column})`
          : "";
      lines.push(`${issue.severity.toUpperCase()} [${issue.code}]${location}: ${issue.message}`);
    }
    lines.push("");
  }

  return lines
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trimEnd();
}

export function generateConfig(input: string, rawOptions: GeneratorOptions): GenerationResult {
  const text = input.replace(/\r\n/g, "\n");
  if (!text.trim()) {
    return {
      ok: false,
      error:
        "Paste a model slug, an OpenRouter request JSON body, or an SDK snippet, or click Load Example.",
    };
  }
  if (text.length > MAX_INPUT_CHARS) {
    return {
      ok: false,
      error: `Input is ${text.length} characters; the limit is ${MAX_INPUT_CHARS.toLocaleString("en-US")} characters.`,
    };
  }

  const options: GeneratorOptions = {
    style: REQUEST_STYLES.includes(rawOptions.style) ? rawOptions.style : "suffix",
    zdr: Boolean(rawOptions.zdr),
  };

  const trimmed = text.trim();
  let inputKind: GenerationSuccess["inputKind"] = "snippet";
  let analyses: ModelAnalysis[] = [];
  let originalRequest: Record<string, unknown> | null = null;
  let codeDiff: string | null = null;

  if (trimmed.startsWith("{")) {
    inputKind = "json";
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Invalid JSON.";
      const parsed = parseJsonPosition(message, text);
      const position =
        parsed.line !== undefined && parsed.column !== undefined
          ? parsed
          : scanJsonErrorPosition(text);
      return {
        ok: false,
        error: "Invalid request JSON. Check brackets, commas, and quotes.",
        ...position,
      };
    }
    if (!isPlainObject(parsed)) {
      return { ok: false, error: "The JSON input must be a request object with a model string." };
    }
    if (typeof parsed.model !== "string" || !parsed.model.trim()) {
      return {
        ok: false,
        error: 'The request JSON must contain a "model" string, for example "z-ai/glm-5.3-flash".',
        ...findModelKeyPosition(text),
      };
    }
    originalRequest = parsed;
    analyses = [analyzeSlug(parsed.model, findModelKeyPosition(text))];
  } else if (!trimmed.includes("\n") && SLUG_PATTERN.test(trimmed.replace(/[`"']/g, ""))) {
    inputKind = "slug";
    analyses = [analyzeSlug(trimmed, { line: 1, column: 1 })];
  } else {
    const matches = findSnippetMatches(text);
    if (matches.length === 0) {
      return {
        ok: false,
        error:
          "No OpenRouter model slug found. Paste a slug such as deepseek/deepseek-v4.1-flash-1214, a request JSON body, or code with a quoted model value.",
      };
    }
    inputKind = "snippet";
    analyses = matches.map((match) =>
      analyzeSlug(match.raw, { line: match.line, column: match.column }),
    );
    const replacements: Array<{ start: number; end: number; value: string }> = [];
    for (let i = 0; i < matches.length; i += 1) {
      const match = matches[i];
      const analysis = analyses[i];
      if (!match || !analysis) continue;
      const replacement = analysis.catalog ? analysis.catalog.slug : analysis.regularSlug;
      if (replacement !== match.raw) {
        replacements.push({
          start: match.index,
          end: match.index + match.length,
          value: replacement,
        });
      }
    }
    let rewritten = text;
    for (let i = replacements.length - 1; i >= 0; i -= 1) {
      const replacement = replacements[i];
      if (!replacement) continue;
      rewritten =
        rewritten.slice(0, replacement.start) +
        replacement.value +
        rewritten.slice(replacement.end);
    }
    codeDiff = rewritten.trimEnd();
  }

  const primary = analyses[0];
  if (!primary) {
    return { ok: false, error: "No OpenRouter model slug found in the input." };
  }

  const issues: RewriteIssue[] = [];
  for (const analysis of analyses) issues.push(...analysis.issues);
  const request = buildRequest(primary, options, originalRequest, issues);

  if (inputKind === "snippet" && options.style === "provider" && primary.catalog) {
    issues.push({
      severity: "info",
      code: "snippet_uses_suffix",
      message:
        "The SDK snippet is rewritten with the :tee suffix. Use the generated JSON request if you prefer provider.tee: true.",
    });
  }

  const requestJson = JSON.stringify(request, null, 2);
  const curl = buildCurl(requestJson);
  const typescript = buildTypeScript(request);
  const python = buildPython(request);
  const errors = issues.filter((issue) => issue.severity === "error");
  const warnings = issues.filter((issue) => issue.severity === "warning");
  const infos = issues.filter((issue) => issue.severity === "info");

  const base: Omit<
    GenerationSuccess,
    "report" | "stats" | "errors" | "warnings" | "infos" | "issues"
  > = {
    ok: true,
    inputKind,
    requestedModel: primary.requested,
    model: String(request.model ?? primary.regularSlug),
    base: primary.regularSlug,
    variant: primary.variant,
    catalogSlug: primary.catalog?.slug ?? null,
    modelName: primary.catalog?.name ?? null,
    family: primary.catalog?.family ?? null,
    context: primary.catalog?.context ?? null,
    alias: primary.catalog?.alias ?? false,
    teeApplied: primary.catalog !== null,
    verdict: primary.verdict,
    verdictLabel: verdictLabelFor(primary),
    providers: primary.providers,
    options,
    request,
    requestJson,
    curl,
    typescript,
    python,
    codeDiff,
    codeIssues: analyses
      .slice(1)
      .flatMap((analysis) => analysis.issues)
      .map((issue) => issue),
  };

  const report = buildReport(base, issues);
  return {
    ...base,
    issues,
    errors,
    warnings,
    infos,
    report,
    stats: {
      providers: primary.providers.length,
      errors: errors.length,
      warnings: warnings.length,
      notes: issues.length,
      teeModels: TEE_MODELS.length,
      teeAliases: TEE_ALIASES.length,
      lines: report.split("\n").length,
      chars: report.length,
    },
  };
}
