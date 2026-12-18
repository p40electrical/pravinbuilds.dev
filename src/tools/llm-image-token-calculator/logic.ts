export const MAX_DIMENSION = 65_535;
export const MAX_TEXT_CHARS = 100_000;
export const DEFAULT_TARGET_LONG_EDGE = 1568;
export const MIN_TARGET_LONG_EDGE = 64;
export const MAX_TARGET_LONG_EDGE = 8000;

export const CLAUDE_PATCH_SIZE = 28;
export const CLAUDE_STANDARD = { maxEdge: 1568, maxTokens: 1568 } as const;
export const CLAUDE_HIGH_RES = { maxEdge: 2576, maxTokens: 4784 } as const;

export const OPENAI_PATCH_SIZE = 32;
export const OPENAI_MAX_PATCHES = 30_000;
export const OPENAI_PATCH_MULTIPLIER = 1.2;

export type ModelId =
  | "claude-high-res"
  | "claude-standard"
  | "gpt-6-astra"
  | "gpt-5-4"
  | "gpt-5-1"
  | "gpt-4o"
  | "gemini-3";

export type OpenAiDetail = "auto" | "low" | "high" | "original";
export type GeminiResolution = "low" | "medium" | "high" | "ultra_high";

export const MODEL_IDS: readonly ModelId[] = [
  "claude-high-res",
  "claude-standard",
  "gpt-6-astra",
  "gpt-5-4",
  "gpt-5-1",
  "gpt-4o",
  "gemini-3",
];

export const MODEL_LABELS: Record<ModelId, string> = {
  "claude-high-res": "Claude 4.7+ (auto high-res)",
  "claude-standard": "Claude standard (4.6 and older)",
  "gpt-6-astra": "GPT-6 Astra",
  "gpt-5-4": "GPT-5.4",
  "gpt-5-1": "GPT-5.1 (tile)",
  "gpt-4o": "GPT-4o (tile)",
  "gemini-3": "Gemini 3 / 4",
};

export const OPENAI_MODELS: readonly ModelId[] = ["gpt-6-astra", "gpt-5-4", "gpt-5-1", "gpt-4o"];

export const GEMINI_RESOLUTIONS: readonly GeminiResolution[] = [
  "low",
  "medium",
  "high",
  "ultra_high",
];

export const GEMINI_RESOLUTION_TOKENS: Record<GeminiResolution, number> = {
  low: 280,
  medium: 560,
  high: 1120,
  ultra_high: 2240,
};

export const GEMINI_RESOLUTION_LABELS: Record<GeminiResolution, string> = {
  low: "low — 280 tokens",
  medium: "medium — 560 tokens",
  high: "high (default) — 1,120 tokens",
  ultra_high: "ultra_high — 2,240 tokens",
};

export interface ModelBudget {
  model: ModelId;
  label: string;
  provider: "anthropic" | "openai" | "google";
  tokens: number | null;
  rejected: boolean;
  detail: string;
  resizedWidth: number | null;
  resizedHeight: number | null;
  paddedWidth: number | null;
  paddedHeight: number | null;
  patches: number | null;
  tiles: number | null;
  rule: string;
  note: string;
}

export interface TextComparison {
  characters: number;
  estimatedTokens: number;
  hasText: boolean;
  cheaper: "image" | "text" | "tie" | null;
  differenceTokens: number;
  ratio: number | null;
  breakEvenCharacters: number;
}

export interface DownsampleComparison {
  targetLongEdge: number;
  width: number;
  height: number;
  models: ModelBudget[];
  selected: ModelBudget;
  deltaTokens: number | null;
}

export interface BudgetComparison {
  width: number;
  height: number;
  megapixels: number;
  selectedModel: ModelId;
  selectedDetail: OpenAiDetail | null;
  geminiResolution: GeminiResolution;
  models: ModelBudget[];
  selected: ModelBudget;
  text: TextComparison;
  downsample: DownsampleComparison;
  reportText: string;
}

export interface CompareOptions {
  width: number;
  height: number;
  model?: ModelId;
  detail?: OpenAiDetail;
  geminiResolution?: GeminiResolution;
  text?: string;
  targetLongEdge?: number;
}

export type CompareResponse =
  | { ok: true; data: BudgetComparison }
  | { ok: false; error: string; field?: string };

export const SAMPLE_DIMENSIONS = { width: 1920, height: 1080 } as const;

export const SAMPLE_TEXT = [
  "Bug report: the settings drawer overlaps the save button at 375 px.",
  "",
  "Steps to reproduce:",
  "1. Open Settings on a 375 x 812 viewport.",
  "2. Tap the Profile tab.",
  "3. The drawer header covers the Save button and the page scrolls sideways.",
  "",
  "Expected: the drawer stays inside the viewport and the Save button is reachable.",
  "Observed: the Save button is hidden under the drawer header, and scrollWidth is 412 px.",
].join("\n");

function roundTiesToEven(value: number): number {
  const floor = Math.floor(value);
  if (value - floor !== 0.5) return Math.round(value);
  return floor % 2 === 0 ? floor : floor + 1;
}

export function countClaudeTokens(width: number, height: number): number {
  return Math.ceil(width / CLAUDE_PATCH_SIZE) * Math.ceil(height / CLAUDE_PATCH_SIZE);
}

function fitsClaude(width: number, height: number, maxEdge: number, maxTokens: number): boolean {
  return (
    Math.ceil(width / CLAUDE_PATCH_SIZE) * CLAUDE_PATCH_SIZE <= maxEdge &&
    Math.ceil(height / CLAUDE_PATCH_SIZE) * CLAUDE_PATCH_SIZE <= maxEdge &&
    countClaudeTokens(width, height) <= maxTokens
  );
}

/**
 * Reference implementation from Anthropic's vision-coordinates docs: the largest
 * aspect-preserving size that fits the edge and visual-token limits.
 */
export function resizeClaude(
  width: number,
  height: number,
  maxEdge: number = CLAUDE_STANDARD.maxEdge,
  maxTokens: number = CLAUDE_STANDARD.maxTokens,
): { width: number; height: number } {
  if (fitsClaude(width, height, maxEdge, maxTokens)) {
    return { width, height };
  }
  if (height > width) {
    const swapped = resizeClaude(height, width, maxEdge, maxTokens);
    return { width: swapped.height, height: swapped.width };
  }

  const aspectRatio = width / height;
  let lo = 1;
  let hi = width;
  while (lo + 1 < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (fitsClaude(mid, Math.max(roundTiesToEven(mid / aspectRatio), 1), maxEdge, maxTokens)) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return {
    width: lo,
    height: Math.max(roundTiesToEven(lo / aspectRatio), 1),
  };
}

function padToClaudePatch(width: number, height: number): { width: number; height: number } {
  return {
    width: Math.ceil(width / CLAUDE_PATCH_SIZE) * CLAUDE_PATCH_SIZE,
    height: Math.ceil(height / CLAUDE_PATCH_SIZE) * CLAUDE_PATCH_SIZE,
  };
}

function fitMaxDimension(
  width: number,
  height: number,
  maxDimension: number,
): { width: number; height: number } {
  if (width <= maxDimension && height <= maxDimension) return { width, height };
  if (width >= height) {
    return {
      width: maxDimension,
      height: Math.max(1, Math.floor((height * maxDimension) / width)),
    };
  }
  return {
    width: Math.max(1, Math.floor((width * maxDimension) / height)),
    height: maxDimension,
  };
}

interface PatchConfig {
  maxDimension: number;
  patchBudget: number | null;
  resolvedDetail: OpenAiDetail;
}

function resolvePatchConfig(model: ModelId, detail: OpenAiDetail): PatchConfig {
  if (model === "gpt-6-astra") {
    if (detail === "low") return { maxDimension: 512, patchBudget: null, resolvedDetail: "low" };
    if (detail === "high") {
      return { maxDimension: 65_535, patchBudget: 2500, resolvedDetail: "high" };
    }
    return { maxDimension: 65_535, patchBudget: null, resolvedDetail: "original" };
  }
  if (model === "gpt-5-4") {
    if (detail === "low") return { maxDimension: 2048, patchBudget: 6144, resolvedDetail: "low" };
    if (detail === "original") {
      return { maxDimension: 6000, patchBudget: 10_000, resolvedDetail: "original" };
    }
    return { maxDimension: 2048, patchBudget: 2500, resolvedDetail: "high" };
  }
  return { maxDimension: 2048, patchBudget: null, resolvedDetail: "high" };
}

interface TileConfig {
  base: number;
  tile: number;
}

const TILE_CONFIGS: Partial<Record<ModelId, TileConfig>> = {
  "gpt-5-1": { base: 70, tile: 140 },
  "gpt-4o": { base: 85, tile: 170 },
};

function computeClaudeBudget(
  model: "claude-high-res" | "claude-standard",
  width: number,
  height: number,
): ModelBudget {
  const highRes = model === "claude-high-res";
  const limits = highRes ? CLAUDE_HIGH_RES : CLAUDE_STANDARD;
  const label = MODEL_LABELS[model];
  const rule = `ceil(w/28) × ceil(h/28), ${highRes ? "2,576 px / 4,784 token" : "1,568 px / 1,568 token"} limits`;

  if (width > 8000 || height > 8000) {
    return {
      model,
      label,
      provider: "anthropic",
      tokens: null,
      rejected: true,
      detail: highRes ? "high-resolution tier" : "standard tier",
      resizedWidth: null,
      resizedHeight: null,
      paddedWidth: null,
      paddedHeight: null,
      patches: null,
      tiles: null,
      rule,
      note: "Claude rejects images larger than 8,000 px on either side.",
    };
  }

  const resized = resizeClaude(width, height, limits.maxEdge, limits.maxTokens);
  const padded = padToClaudePatch(resized.width, resized.height);
  const patches = countClaudeTokens(resized.width, resized.height);
  const wasResized = resized.width !== width || resized.height !== height;

  return {
    model,
    label,
    provider: "anthropic",
    tokens: patches,
    rejected: false,
    detail: highRes ? "high-resolution tier (automatic)" : "standard tier",
    resizedWidth: resized.width,
    resizedHeight: resized.height,
    paddedWidth: padded.width,
    paddedHeight: padded.height,
    patches,
    tiles: null,
    rule,
    note: wasResized
      ? `Downscaled to ${resized.width} × ${resized.height} before padding to ${padded.width} × ${padded.height}.`
      : `Not resized; padded to ${padded.width} × ${padded.height}.`,
  };
}

function computePatchBudget(
  model: ModelId,
  width: number,
  height: number,
  detail: OpenAiDetail,
): ModelBudget {
  const config = resolvePatchConfig(model, detail);
  const label = MODEL_LABELS[model];
  const rule = `ceil(w/32) × ceil(h/32)${model === "gpt-6-astra" || model === "gpt-5-4" ? " × 1.2" : ""}`;
  const fitted = fitMaxDimension(width, height, config.maxDimension);
  let w = fitted.width;
  let h = fitted.height;
  let patches = Math.ceil(w / OPENAI_PATCH_SIZE) * Math.ceil(h / OPENAI_PATCH_SIZE);

  if (config.patchBudget !== null && patches > config.patchBudget) {
    const shrinkFactor = Math.sqrt(
      (OPENAI_PATCH_SIZE * OPENAI_PATCH_SIZE * config.patchBudget) / (w * h),
    );
    const scaledW = (w * shrinkFactor) / OPENAI_PATCH_SIZE;
    const scaledH = (h * shrinkFactor) / OPENAI_PATCH_SIZE;
    const adjusted =
      shrinkFactor * Math.min(Math.floor(scaledW) / scaledW, Math.floor(scaledH) / scaledH);
    w = Math.max(1, Math.floor(w * adjusted));
    h = Math.max(1, Math.floor(h * adjusted));
    patches = Math.ceil(w / OPENAI_PATCH_SIZE) * Math.ceil(h / OPENAI_PATCH_SIZE);
    while (patches > config.patchBudget && (w > 1 || h > 1)) {
      if (w >= h) w -= 1;
      else h -= 1;
      patches = Math.ceil(w / OPENAI_PATCH_SIZE) * Math.ceil(h / OPENAI_PATCH_SIZE);
    }
  }

  if (patches > OPENAI_MAX_PATCHES) {
    return {
      model,
      label,
      provider: "openai",
      tokens: null,
      rejected: true,
      detail: config.resolvedDetail,
      resizedWidth: w,
      resizedHeight: h,
      paddedWidth: null,
      paddedHeight: null,
      patches,
      tiles: null,
      rule,
      note: `Rejected: ${patches.toLocaleString("en-US")} patches exceeds the 30,000-patch limit. Use high or low detail, or shrink the image.`,
    };
  }

  const multiplier = OPENAI_PATCH_MULTIPLIER;
  const tokens = Math.ceil(patches * multiplier);
  return {
    model,
    label,
    provider: "openai",
    tokens,
    rejected: false,
    detail: config.resolvedDetail,
    resizedWidth: w,
    resizedHeight: h,
    paddedWidth: null,
    paddedHeight: null,
    patches,
    tiles: null,
    rule,
    note: `${patches.toLocaleString("en-US")} patches × ${multiplier} = ${tokens.toLocaleString("en-US")} tokens.`,
  };
}

function computeTileBudget(
  model: ModelId,
  width: number,
  height: number,
  detail: OpenAiDetail,
): ModelBudget {
  const config = TILE_CONFIGS[model] ?? { base: 85, tile: 170 };
  const label = MODEL_LABELS[model];
  const rule = `${config.base} base + ${config.tile} × 512 px tiles`;
  if (detail === "low") {
    return {
      model,
      label,
      provider: "openai",
      tokens: config.base,
      rejected: false,
      detail: "low",
      resizedWidth: null,
      resizedHeight: null,
      paddedWidth: null,
      paddedHeight: null,
      patches: null,
      tiles: null,
      rule,
      note: `Low detail: flat ${config.base} tokens regardless of dimensions.`,
    };
  }

  const fitted = fitMaxDimension(width, height, 2048);
  let w = fitted.width;
  let h = fitted.height;
  if (Math.min(w, h) > 768) {
    if (w >= h) {
      const nextW = Math.max(1, Math.floor((w * 768) / h));
      h = 768;
      w = nextW;
    } else {
      const nextH = Math.max(1, Math.floor((h * 768) / w));
      w = 768;
      h = nextH;
    }
  }
  const tiles = Math.ceil(w / 512) * Math.ceil(h / 512);
  const tokens = config.base + tiles * config.tile;
  return {
    model,
    label,
    provider: "openai",
    tokens,
    rejected: false,
    detail: detail === "auto" ? "auto (high)" : detail,
    resizedWidth: w,
    resizedHeight: h,
    paddedWidth: null,
    paddedHeight: null,
    patches: null,
    tiles,
    rule,
    note: `${tiles} tile${tiles === 1 ? "" : "s"} at ${w} × ${h}: ${config.base} + ${tiles} × ${config.tile} = ${tokens.toLocaleString("en-US")} tokens.`,
  };
}

function computeGeminiBudget(resolution: GeminiResolution): ModelBudget {
  const tokens = GEMINI_RESOLUTION_TOKENS[resolution];
  return {
    model: "gemini-3",
    label: MODEL_LABELS["gemini-3"],
    provider: "google",
    tokens,
    rejected: false,
    detail: resolution === "high" ? "high (default)" : resolution,
    resizedWidth: null,
    resizedHeight: null,
    paddedWidth: null,
    paddedHeight: null,
    patches: null,
    tiles: null,
    rule: "fixed media_resolution budget",
    note: `${tokens.toLocaleString("en-US")} tokens per image at ${resolution}; dimensions do not change the count.`,
  };
}

export function supportsDetail(model: ModelId): boolean {
  return OPENAI_MODELS.includes(model);
}

export function allowsOriginalDetail(model: ModelId): boolean {
  return model === "gpt-6-astra" || model === "gpt-5-4";
}

export function allowedDetails(model: ModelId): OpenAiDetail[] {
  if (!supportsDetail(model)) return [];
  return allowsOriginalDetail(model)
    ? ["auto", "low", "high", "original"]
    : ["auto", "low", "high"];
}

export function computeModelBudget(
  model: ModelId,
  width: number,
  height: number,
  options: { detail?: OpenAiDetail; geminiResolution?: GeminiResolution } = {},
): ModelBudget {
  if (model === "claude-high-res" || model === "claude-standard") {
    return computeClaudeBudget(model, width, height);
  }
  if (model === "gemini-3") {
    return computeGeminiBudget(options.geminiResolution ?? "high");
  }
  const detail = options.detail ?? "auto";
  if (TILE_CONFIGS[model]) {
    return computeTileBudget(model, width, height, detail);
  }
  return computePatchBudget(model, width, height, detail);
}

export function downsampleDimensions(
  width: number,
  height: number,
  targetLongEdge: number = DEFAULT_TARGET_LONG_EDGE,
): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (longest <= targetLongEdge) return { width, height };
  if (width >= height) {
    return {
      width: targetLongEdge,
      height: Math.max(1, Math.round((height * targetLongEdge) / width)),
    };
  }
  return {
    width: Math.max(1, Math.round((width * targetLongEdge) / height)),
    height: targetLongEdge,
  };
}

const CJK_RE =
  /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uac00-\ud7af\u3000-\u303f\uff00-\uffef]/;

/**
 * Heuristic text token estimate for comparison only. Splits into CJK characters,
 * word runs (camelCase and underscores split, about four characters per token),
 * and punctuation/newline symbols. It is not a model tokenizer.
 */
export function estimateTextTokens(text: string): number {
  if (!text) return 0;
  let tokens = 0;
  let run = "";
  const flush = () => {
    if (!run) return;
    const parts = run
      .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
      .replace(/_/g, " ")
      .split(/\s+/)
      .filter(Boolean);
    for (const part of parts) {
      tokens += Math.max(1, Math.ceil(part.length / 4));
    }
    run = "";
  };
  for (const char of text) {
    if (CJK_RE.test(char)) {
      flush();
      tokens += 1;
      continue;
    }
    if (/[A-Za-z0-9]/.test(char)) {
      run += char;
      continue;
    }
    flush();
    if (char === "\r") continue;
    if (/\s/.test(char)) {
      if (char === "\n") tokens += 1;
      continue;
    }
    tokens += 1;
  }
  flush();
  return tokens;
}

function formatNumber(value: number): string {
  return value.toLocaleString("en-US");
}

function formatDimensions(model: ModelBudget): string {
  if (model.resizedWidth === null || model.resizedHeight === null) return "not resized";
  return `${model.resizedWidth} × ${model.resizedHeight}`;
}

export function formatReport(data: BudgetComparison): string {
  const lines: string[] = [];
  lines.push("LLM IMAGE TOKEN BUDGET");
  lines.push(`Image: ${data.width} × ${data.height} px (${data.megapixels.toFixed(2)} MP)`);
  lines.push(
    `Downsample target: ${data.downsample.targetLongEdge} px -> ${data.downsample.width} × ${data.downsample.height} px`,
  );
  lines.push("");
  lines.push(`Selected model: ${data.selected.label}`);
  if (data.selected.tokens === null) {
    lines.push(`  Tokens: rejected — ${data.selected.note}`);
  } else {
    lines.push(`  Tokens: ${formatNumber(data.selected.tokens)}`);
    lines.push(`  Resized: ${formatDimensions(data.selected)}`);
    if (
      data.selected.paddedWidth !== null &&
      data.selected.paddedHeight !== null &&
      data.selected.provider === "anthropic"
    ) {
      lines.push(`  Padded: ${data.selected.paddedWidth} × ${data.selected.paddedHeight}`);
    }
    lines.push(`  Rule: ${data.selected.rule}`);
    lines.push(`  Note: ${data.selected.note}`);
  }
  lines.push("");
  lines.push("ALL MODELS (image input tokens)");
  for (const model of data.models) {
    const tokens = model.tokens === null ? "rejected" : formatNumber(model.tokens);
    lines.push(
      `  ${model.label.padEnd(34, " ")} ${tokens.padStart(9, " ")}  [${formatDimensions(model)}]  ${model.detail}`,
    );
  }
  lines.push("");
  lines.push("TEXT COMPARISON");
  if (!data.text.hasText) {
    lines.push("  Paste text to compare screenshot tokens with text tokens.");
  } else {
    lines.push(
      `  Text: ${formatNumber(data.text.characters)} chars -> ~${formatNumber(data.text.estimatedTokens)} estimated tokens`,
    );
    if (data.selected.tokens === null) {
      lines.push("  Text comparison skipped: the selected model rejects this image.");
    } else if (data.text.cheaper === "image") {
      lines.push(
        `  Screenshot is ~${formatNumber(data.text.differenceTokens)} tokens cheaper than the text (${data.text.ratio?.toFixed(1)}x fewer tokens).`,
      );
    } else if (data.text.cheaper === "text") {
      lines.push(
        `  Text is ~${formatNumber(data.text.differenceTokens)} estimated tokens cheaper than the screenshot (${data.text.ratio?.toFixed(1)}x fewer tokens).`,
      );
    } else {
      lines.push("  Text and screenshot cost the same number of tokens.");
    }
    if (data.selected.tokens !== null) {
      lines.push(
        `  Break-even: the screenshot costs as much as ~${formatNumber(data.selected.tokens)} text tokens (about ${formatNumber(data.text.breakEvenCharacters)} English characters at 4 chars/token).`,
      );
    }
  }
  lines.push("");
  lines.push(
    `AFTER DOWNSAMPLE TO ${data.downsample.targetLongEdge} px (${data.downsample.width} × ${data.downsample.height})`,
  );
  for (const model of data.downsample.models) {
    const beforeModel = data.models.find((item) => item.model === model.model);
    const before = beforeModel?.tokens ?? null;
    const after = model.tokens;
    let delta = "";
    if (before !== null && after !== null) {
      const saved = before - after;
      delta =
        saved === 0
          ? "  (no change)"
          : saved > 0
            ? `  (-${formatNumber(saved)})`
            : `  (+${formatNumber(-saved)})`;
    }
    const afterText = after === null ? "rejected" : formatNumber(after);
    lines.push(`  ${model.label.padEnd(34, " ")} ${afterText.padStart(9, " ")}${delta}`);
  }
  if (data.downsample.deltaTokens !== null && data.selected.tokens !== null) {
    lines.push("");
    lines.push(
      `Selected model after downsample: ${formatNumber(data.selected.tokens)} -> ${formatNumber(data.downsample.selected.tokens ?? 0)} (${formatNumber(data.downsample.deltaTokens)} tokens saved).`,
    );
  }
  return lines.join("\n");
}

export function compareBudgets(options: CompareOptions): CompareResponse {
  const width = options.width;
  const height = options.height;
  const model: ModelId = options.model ?? "claude-high-res";
  const geminiResolution: GeminiResolution = options.geminiResolution ?? "high";
  const targetLongEdge = options.targetLongEdge ?? DEFAULT_TARGET_LONG_EDGE;
  const detailOption: OpenAiDetail = options.detail ?? "auto";
  const text = options.text ?? "";

  if (!Number.isInteger(width) || !Number.isInteger(height)) {
    return {
      ok: false,
      error: "Width and height must be whole pixel counts.",
      field: "dimensions",
    };
  }
  if (width < 1 || height < 1 || width > MAX_DIMENSION || height > MAX_DIMENSION) {
    return {
      ok: false,
      error: `Width and height must be between 1 and ${formatNumber(MAX_DIMENSION)} px.`,
      field: "dimensions",
    };
  }
  if (!MODEL_IDS.includes(model)) {
    return { ok: false, error: `Unknown model "${model}".`, field: "model" };
  }
  if (!GEMINI_RESOLUTIONS.includes(geminiResolution)) {
    return {
      ok: false,
      error: `Unknown Gemini media_resolution "${geminiResolution}".`,
      field: "geminiResolution",
    };
  }
  if (
    !Number.isInteger(targetLongEdge) ||
    targetLongEdge < MIN_TARGET_LONG_EDGE ||
    targetLongEdge > MAX_TARGET_LONG_EDGE
  ) {
    return {
      ok: false,
      error: `Downsample target must be between ${MIN_TARGET_LONG_EDGE} and ${formatNumber(MAX_TARGET_LONG_EDGE)} px.`,
      field: "targetLongEdge",
    };
  }
  if (text.length > MAX_TEXT_CHARS) {
    return {
      ok: false,
      error: `Text is ${formatNumber(text.length)} characters; keep it under ${formatNumber(MAX_TEXT_CHARS)} to compare.`,
      field: "text",
    };
  }
  if (supportsDetail(model) && !allowedDetails(model).includes(detailOption)) {
    return {
      ok: false,
      error: `${MODEL_LABELS[model]} does not support detail "${detailOption}". Use ${allowedDetails(model).join(", ")}.`,
      field: "detail",
    };
  }

  const selectedDetail = supportsDetail(model) ? detailOption : null;

  const computeAll = (w: number, h: number): ModelBudget[] =>
    MODEL_IDS.map((id) =>
      computeModelBudget(id, w, h, {
        detail: id === model ? detailOption : "auto",
        geminiResolution,
      }),
    );

  const models = computeAll(width, height);
  const selectedRow = models.find((row) => row.model === model);
  if (!selectedRow) {
    return { ok: false, error: "Selected model is missing from the comparison.", field: "model" };
  }
  const selected = selectedRow;

  const down = downsampleDimensions(width, height, targetLongEdge);
  const downModels = computeAll(down.width, down.height);
  const downSelected = downModels.find((row) => row.model === model) ?? selected;
  const deltaTokens =
    selected.tokens !== null && downSelected.tokens !== null
      ? selected.tokens - downSelected.tokens
      : null;

  const hasText = text.trim().length > 0;
  const estimatedTokens = hasText ? estimateTextTokens(text) : 0;
  let cheaper: TextComparison["cheaper"] = null;
  let differenceTokens = 0;
  let ratio: number | null = null;
  if (hasText && selected.tokens !== null) {
    if (selected.tokens < estimatedTokens) cheaper = "image";
    else if (selected.tokens > estimatedTokens) cheaper = "text";
    else cheaper = "tie";
    differenceTokens = Math.abs(estimatedTokens - selected.tokens);
    if (selected.tokens > 0) {
      ratio =
        Math.max(estimatedTokens, selected.tokens) / Math.min(estimatedTokens, selected.tokens);
    }
  }
  const textComparison: TextComparison = {
    characters: text.length,
    estimatedTokens,
    hasText,
    cheaper,
    differenceTokens,
    ratio,
    breakEvenCharacters: selected.tokens === null ? 0 : selected.tokens * 4,
  };

  const downsample: DownsampleComparison = {
    targetLongEdge,
    width: down.width,
    height: down.height,
    models: downModels,
    selected: downSelected,
    deltaTokens,
  };

  const comparison: BudgetComparison = {
    width,
    height,
    megapixels: (width * height) / 1_000_000,
    selectedModel: model,
    selectedDetail,
    geminiResolution,
    models,
    selected,
    text: textComparison,
    downsample,
    reportText: "",
  };
  comparison.reportText = formatReport(comparison);
  return { ok: true, data: comparison };
}
