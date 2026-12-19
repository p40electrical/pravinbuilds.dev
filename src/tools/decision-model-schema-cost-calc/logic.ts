/**
 * Pure logic for building Decisions API requests, typed answer JSON Schemas,
 * and per-call cost estimates for decision models vs standard LLMs.
 * No React, DOM, or network imports so the same code runs in tests, the page,
 * and MCP/API adapters.
 */

export type EndpointKind = "gemini" | "openrouter";

export interface ModelPreset {
  id: string;
  label: string;
  vendor: string;
  kind: "decision" | "llm";
  /** Native API that serves this model. Standard LLMs are comparison-only. */
  api: EndpointKind;
  inputPer1M: number;
  outputPer1M: number;
  contextLimit: number;
  maxQuestions: number | null;
  note: string;
}

export const PRICES_CHECKED_ON = "2026-12-18";
export const DAYS_PER_MONTH = 30;
export const MAX_SPEC_CHARS = 131_072;
export const MAX_QUESTIONS = 1_000;
export const MAX_OPTIONS = 255;
export const MAX_INSTRUCTIONS_CHARS = 20_000;
export const QUESTION_OVERHEAD_TOKENS = 8;
export const REQUEST_ENVELOPE_TOKENS = 16;
export const DEFAULT_MODEL_ID = "gemini-decision-2";
export const DEFAULT_ENDPOINT: EndpointKind = "gemini";
export const DEFAULT_CALLS_PER_DAY = 10_000;
export const DEFAULT_OUTPUT_TOKENS = 80;
export const BASELINE_MODEL_ID = "google/gemini-3.1-flash-lite";

export const MODEL_PRESETS: ModelPreset[] = [
  {
    id: "gemini-decision-2",
    label: "Gemini Decision 2",
    vendor: "Google",
    kind: "decision",
    api: "gemini",
    inputPer1M: 0.1,
    outputPer1M: 0,
    contextLimit: 262_144,
    maxQuestions: 1_000,
    note: "Released Dec 15, 2026. Text, image, audio, video, and PDF input. Shared input is billed once; 0 output tokens.",
  },
  {
    id: "gemini-decision-1",
    label: "Gemini Decision 1",
    vendor: "Google",
    kind: "decision",
    api: "gemini",
    inputPer1M: 0.1,
    outputPer1M: 0,
    contextLimit: 262_144,
    maxQuestions: 1_000,
    note: "Released Nov 11, 2026. Same price and limits as Decision 2, lower accuracy and slower.",
  },
  {
    id: "nvidia/nemotron-3.5-decision-8b",
    label: "Nemotron 3.5 Decision 8B",
    vendor: "NVIDIA (OpenRouter / DeepInfra)",
    kind: "decision",
    api: "openrouter",
    inputPer1M: 0.042,
    outputPer1M: 0,
    contextLimit: 131_072,
    maxQuestions: null,
    note: "Open-weight 8B decision model. Text and JSON state only. NVIDIA states confidence is not a calibrated probability of correctness.",
  },
  {
    id: "typesafe/jev-1.14",
    label: "Jev 1.14",
    vendor: "TypeSafe (OpenRouter)",
    kind: "decision",
    api: "openrouter",
    inputPer1M: 0.042,
    outputPer1M: 0,
    contextLimit: 262_144,
    maxQuestions: null,
    note: "System One decision model with text and image state. Output tokens are free.",
  },
  {
    id: "microsoft/microsoft-decision-1.1",
    label: "Microsoft-Decision-1.1",
    vendor: "Microsoft (OpenRouter)",
    kind: "decision",
    api: "openrouter",
    inputPer1M: 0.042,
    outputPer1M: 0,
    contextLimit: 32_768,
    maxQuestions: null,
    note: "Text and image state. The 32K context window is the tightest of this set.",
  },
  {
    id: "google/gemini-3.1-flash-lite",
    label: "Gemini 3.1 Flash Lite (standard LLM)",
    vendor: "Google (OpenRouter)",
    kind: "llm",
    api: "openrouter",
    inputPer1M: 0.25,
    outputPer1M: 1.5,
    contextLimit: 1_048_576,
    maxQuestions: null,
    note: "Generative LLM baseline: prompt-and-parse routing, priced per input and output token.",
  },
  {
    id: "google/gemini-3.5-flash",
    label: "Gemini 3.5 Flash (standard LLM)",
    vendor: "Google (OpenRouter)",
    kind: "llm",
    api: "openrouter",
    inputPer1M: 1.5,
    outputPer1M: 9,
    contextLimit: 1_048_576,
    maxQuestions: null,
    note: "Generative LLM baseline: prompt-and-parse routing at flash-tier reasoning prices.",
  },
];

export const DECISION_MODELS: ModelPreset[] = MODEL_PRESETS.filter(
  (model) => model.kind === "decision",
);

export const SAMPLE_SPEC = `{
  "state": "The blue mug I ordered on Monday arrived cracked on Wednesday. I want a replacement sent this week.",
  "questions": {
    "is_damaged": {
      "type": "noul",
      "instructions": "Did the item arrive damaged?",
      "criteria": {
        "true_description": "The customer says the item arrived cracked, broken, or defective.",
        "false_description": "The customer reports a non-damage issue such as a late delivery or wrong color."
      }
    },
    "queue": {
      "type": "choice",
      "instructions": "Which support queue should handle this message?",
      "criteria": {
        "billing": "Payment, invoice, or refund questions.",
        "replacements": "Damaged, missing, or wrong items.",
        "general": "Product questions and account updates."
      }
    },
    "urgency": {
      "type": "score",
      "instructions": "How urgent is this customer issue?",
      "criteria": [
        "Low: general question or cosmetic issue.",
        "Medium: normal workflow blocked but a workaround exists.",
        "High: revenue or account access is blocked right now."
      ]
    }
  }
}`;

export interface CostOptions {
  modelId: string;
  endpoint: EndpointKind;
  callsPerDay: number;
  outputTokensPerCall: number;
  /** Measured total input tokens per call; replaces the heuristic when set. */
  measuredInputTokens: number | null;
}

export type QuestionType = "noul" | "choice" | "score";

interface NoulQuestion {
  key: string;
  type: "noul";
  instructions: string;
  criteria?: { true_description?: string; false_description?: string };
}

interface ChoiceQuestion {
  key: string;
  type: "choice";
  instructions: string;
  criteria: Record<string, string>;
  optionOrder: string[];
}

interface ScoreQuestion {
  key: string;
  type: "score";
  instructions: string;
  criteria: string[];
}

export type ParsedQuestion = NoulQuestion | ChoiceQuestion | ScoreQuestion;

export interface CostRow {
  modelId: string;
  label: string;
  vendor: string;
  kind: "decision" | "llm";
  inputPer1M: number;
  outputPer1M: number;
  perCallUSD: number;
  per1kUSD: number;
  perDayUSD: number;
  perMonthUSD: number;
  /** Positive = cheaper than the standard LLM baseline. */
  savingsVsBaselinePct: number;
}

export interface CostSummary {
  model: ModelPreset;
  baseline: ModelPreset;
  endpoint: EndpointKind;
  callsPerDay: number;
  callsPerMonth: number;
  outputTokensPerCall: number;
  estimatedInputTokens: number;
  inputTokensPerCall: number;
  measuredInputTokens: number | null;
  stateTokens: number;
  questionTokens: number;
  costPerCallUSD: number;
  costPer1kUSD: number;
  costPerDayUSD: number;
  costPerMonthUSD: number;
  baselinePerCallUSD: number;
  baselinePerMonthUSD: number;
  savingsPerMonthUSD: number;
  savingsPct: number;
  rows: CostRow[];
}

export interface AnalysisStats {
  questionCount: number;
  choiceOptions: number;
  scoreLevels: number;
  estimatedInputTokens: number;
  inputTokensPerCall: number;
  contextLimit: number;
  contextUsePct: number;
}

export interface AnalysisSuccess {
  ok: true;
  requestJson: string;
  schemaJson: string;
  costReport: string;
  request: Record<string, unknown>;
  answerSchema: Record<string, unknown>;
  costs: CostSummary;
  warnings: string[];
  stats: AnalysisStats;
}

export interface AnalysisFailure {
  ok: false;
  error: string;
  line?: number;
  column?: number;
}

export type AnalysisResult = AnalysisSuccess | AnalysisFailure;

class SpecError extends Error {
  needle?: string;

  constructor(message: string, needle?: string) {
    super(message);
    this.name = "SpecError";
    this.needle = needle;
  }
}

export function getModel(id: string): ModelPreset | undefined {
  return MODEL_PRESETS.find((model) => model.id === id);
}

export function defaultCostOptions(): CostOptions {
  return {
    modelId: DEFAULT_MODEL_ID,
    endpoint: DEFAULT_ENDPOINT,
    callsPerDay: DEFAULT_CALLS_PER_DAY,
    outputTokensPerCall: DEFAULT_OUTPUT_TOKENS,
    measuredInputTokens: null,
  };
}

/** Deterministic estimate: UTF-8 bytes divided by 4, rounded up. */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  const bytes = new TextEncoder().encode(text).length;
  return Math.max(1, Math.ceil(bytes / 4));
}

function lineColumnAt(text: string, index: number): { line: number; column: number } {
  const clamped = Math.max(0, Math.min(index, text.length));
  let line = 1;
  let lineStart = 0;
  for (let i = 0; i < clamped; i += 1) {
    if (text[i] === "\n") {
      line += 1;
      lineStart = i + 1;
    }
  }
  return { line, column: clamped - lineStart + 1 };
}

function locateNeedle(raw: string, needle: string | undefined) {
  if (!needle) return null;
  const index = raw.indexOf(needle);
  if (index < 0) return null;
  return lineColumnAt(raw, index);
}

function cleanJsonErrorMessage(message: string): string {
  return message
    .replace(/\s*in JSON at position \d+.*$/i, "")
    .replace(/\s*\(line \d+ column \d+\)\s*$/i, "")
    .trim();
}

function parseJson(raw: string): { ok: true; value: unknown } | AnalysisFailure {
  try {
    return { ok: true, value: JSON.parse(raw) as unknown };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invalid JSON.";
    const positionMatch = /position (\d+)/i.exec(message);
    if (positionMatch) {
      const { line, column } = lineColumnAt(raw, Number(positionMatch[1]));
      return { ok: false, error: `Invalid JSON: ${cleanJsonErrorMessage(message)}.`, line, column };
    }
    const lineMatch = /line (\d+) column (\d+)/i.exec(message);
    if (lineMatch) {
      return {
        ok: false,
        error: `Invalid JSON: ${cleanJsonErrorMessage(message)}.`,
        line: Number(lineMatch[1]),
        column: Number(lineMatch[2]),
      };
    }
    const trimmed = raw.trimEnd();
    const lines = trimmed.split("\n");
    return {
      ok: false,
      error: `Invalid JSON: ${cleanJsonErrorMessage(message)}.`,
      line: lines.length,
      column: lines[lines.length - 1].length + 1,
    };
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function requireNonEmptyString(value: unknown, label: string, needle: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new SpecError(`${label} must be a non-empty string.`, needle);
  }
  return value.trim();
}

function parseQuestion(key: string, rawQuestion: unknown): ParsedQuestion {
  const needle = `"${key}"`;
  if (!/^[A-Za-z_][A-Za-z0-9_-]{0,63}$/.test(key)) {
    throw new SpecError(
      `Question key "${key}" must start with a letter or underscore and use only letters, numbers, "_", or "-" (64 characters max).`,
    );
  }
  if (!isPlainObject(rawQuestion)) {
    throw new SpecError(
      `Question "${key}" must be an object with type, instructions, and criteria.`,
      needle,
    );
  }

  for (const field of Object.keys(rawQuestion)) {
    if (field !== "type" && field !== "instructions" && field !== "criteria") {
      throw new SpecError(
        `Question "${key}" has unknown field "${field}". Allowed fields: type, instructions, criteria.`,
        needle,
      );
    }
  }

  const type = rawQuestion.type;
  if (type !== "noul" && type !== "choice" && type !== "score") {
    throw new SpecError(
      `Question "${key}" has type "${String(type ?? "")}". Use "noul" (yes/no), "choice", or "score".`,
      needle,
    );
  }

  const instructions = requireNonEmptyString(
    rawQuestion.instructions,
    `Question "${key}" instructions`,
    needle,
  );
  if (instructions.length > MAX_INSTRUCTIONS_CHARS) {
    throw new SpecError(
      `Question "${key}" instructions are ${instructions.length.toLocaleString("en-US")} characters; keep each under ${MAX_INSTRUCTIONS_CHARS.toLocaleString("en-US")}.`,
      needle,
    );
  }

  if (type === "noul") {
    if (rawQuestion.criteria === undefined) {
      return { key, type: "noul", instructions };
    }
    if (!isPlainObject(rawQuestion.criteria)) {
      throw new SpecError(
        `Question "${key}" criteria for noul must be an object with true_description and/or false_description.`,
        needle,
      );
    }
    const criteria: { true_description?: string; false_description?: string } = {};
    const entries = Object.keys(rawQuestion.criteria);
    if (entries.length === 0) {
      throw new SpecError(
        `Question "${key}" criteria is empty. Remove criteria or add true_description and false_description.`,
        needle,
      );
    }
    for (const field of entries) {
      if (field !== "true_description" && field !== "false_description") {
        throw new SpecError(
          `Question "${key}" has unknown noul criteria field "${field}". Use true_description and false_description.`,
          needle,
        );
      }
      criteria[field] = requireNonEmptyString(
        rawQuestion.criteria[field],
        `Question "${key}" ${field}`,
        needle,
      );
    }
    return { key, type: "noul", instructions, criteria };
  }

  if (type === "choice") {
    if (!isPlainObject(rawQuestion.criteria)) {
      throw new SpecError(
        `Choice question "${key}" needs a criteria object mapping each option key to its description.`,
        needle,
      );
    }
    const optionOrder = Object.keys(rawQuestion.criteria);
    if (optionOrder.length < 2 || optionOrder.length > MAX_OPTIONS) {
      throw new SpecError(
        `Choice question "${key}" has ${optionOrder.length} option(s). Use between 2 and ${MAX_OPTIONS} options.`,
        needle,
      );
    }
    const criteria: Record<string, string> = {};
    for (const option of optionOrder) {
      const hasControlChar = [...option].some((char) => {
        const code = char.charCodeAt(0);
        return code < 32 || code === 127;
      });
      if (!option.trim() || option !== option.trim() || hasControlChar) {
        throw new SpecError(
          `Choice question "${key}" option key "${option}" must be non-empty with no control characters or leading/trailing whitespace.`,
          needle,
        );
      }
      if (option.length > 100) {
        throw new SpecError(
          `Choice question "${key}" option key "${option}" is longer than 100 characters.`,
          needle,
        );
      }
      criteria[option] = requireNonEmptyString(
        rawQuestion.criteria[option],
        `Question "${key}" option "${option}" description`,
        needle,
      );
    }
    return { key, type: "choice", instructions, criteria, optionOrder };
  }

  if (!Array.isArray(rawQuestion.criteria)) {
    throw new SpecError(
      `Score question "${key}" needs a criteria array of ordered rubric levels, lowest first.`,
      needle,
    );
  }
  if (rawQuestion.criteria.length < 2 || rawQuestion.criteria.length > MAX_OPTIONS) {
    throw new SpecError(
      `Score question "${key}" has ${rawQuestion.criteria.length} level(s). Use between 2 and ${MAX_OPTIONS} rubric levels.`,
      needle,
    );
  }
  const levels = rawQuestion.criteria.map((level, index) =>
    requireNonEmptyString(level, `Question "${key}" rubric level ${index}`, needle),
  );
  return { key, type: "score", instructions, criteria: levels };
}

function questionTokens(question: ParsedQuestion): number {
  let tokens = estimateTokens(question.instructions) + QUESTION_OVERHEAD_TOKENS;
  if (question.type === "noul" && question.criteria) {
    tokens += estimateTokens(JSON.stringify(question.criteria));
  } else if (question.type === "choice") {
    tokens += estimateTokens(JSON.stringify(question.criteria));
  } else if (question.type === "score") {
    tokens += estimateTokens(JSON.stringify(question.criteria));
  }
  return tokens;
}

function requestQuestion(
  question: ParsedQuestion,
  endpoint: EndpointKind,
): Record<string, unknown> {
  if (question.type === "noul") {
    if (!question.criteria) {
      return { type: "noul", instructions: question.instructions };
    }
    const criteria =
      endpoint === "gemini"
        ? question.criteria
        : {
            ...(question.criteria.true_description
              ? { true: question.criteria.true_description }
              : {}),
            ...(question.criteria.false_description
              ? { false: question.criteria.false_description }
              : {}),
          };
    return { type: "noul", instructions: question.instructions, criteria };
  }
  if (question.type === "choice") {
    return { type: "choice", instructions: question.instructions, criteria: question.criteria };
  }
  return { type: "score", instructions: question.instructions, criteria: question.criteria };
}

function answerProperty(question: ParsedQuestion): Record<string, unknown> {
  if (question.type === "noul") {
    return {
      type: "object",
      additionalProperties: false,
      required: ["type", "noul", "confidence"],
      properties: {
        type: { const: "noul" },
        noul: { type: "number", minimum: 0, maximum: 1 },
        confidence: { type: "number", minimum: 0, maximum: 1 },
      },
    };
  }
  if (question.type === "choice") {
    const properties: Record<string, unknown> = {};
    for (const option of question.optionOrder) {
      properties[option] = { type: "number", minimum: 0, maximum: 1 };
    }
    return {
      type: "object",
      additionalProperties: false,
      required: ["type", "choice", "probabilities", "confidence"],
      properties: {
        type: { const: "choice" },
        choice: { type: "string", enum: question.optionOrder },
        probabilities: {
          type: "object",
          additionalProperties: false,
          required: question.optionOrder,
          properties,
        },
        confidence: { type: "number", minimum: 0, maximum: 1 },
      },
    };
  }
  const levelCount = question.criteria.length;
  return {
    type: "object",
    additionalProperties: false,
    required: ["type", "score", "probabilities"],
    properties: {
      type: { const: "score" },
      score: { type: "number", minimum: 0, maximum: levelCount - 1 },
      confidence: { type: "number", minimum: 0, maximum: 1 },
      legend: { type: "array", items: { type: "string" } },
      probabilities: {
        anyOf: [
          {
            type: "array",
            items: { type: "number", minimum: 0, maximum: 1 },
            minItems: levelCount,
            maxItems: levelCount,
          },
          {
            type: "object",
            additionalProperties: { type: "number", minimum: 0, maximum: 1 },
          },
        ],
      },
    },
  };
}

function buildAnswerSchema(
  questions: ParsedQuestion[],
  model: ModelPreset,
): Record<string, unknown> {
  const answerProperties: Record<string, unknown> = {};
  for (const question of questions) {
    answerProperties[question.key] = answerProperty(question);
  }
  return {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    $id: "https://pravinbuilds.dev/tools/decision-model-schema-cost-calc/answer-schema.json",
    title: `${model.label} answer contract`,
    description:
      "Typed answer contract for the questions in this spec. Probabilities are calibrated for Gemini Decision 2; confidence semantics vary by model.",
    type: "object",
    required: ["answers", "usage"],
    properties: {
      answers: {
        type: "object",
        additionalProperties: false,
        required: questions.map((question) => question.key),
        properties: answerProperties,
      },
      usage: {
        type: "object",
        properties: {
          total_input_tokens: { type: "number", minimum: 0 },
          total_output_tokens: { const: 0 },
        },
        required: ["total_input_tokens"],
      },
    },
  };
}

function formatUSD(value: number): string {
  if (!Number.isFinite(value)) return "$0";
  if (value === 0) return "$0.00";
  const abs = Math.abs(value);
  if (abs < 0.01) {
    return `$${value.toFixed(8).replace(/0+$/, "").replace(/\.$/, "")}`;
  }
  if (abs < 1) return `$${value.toFixed(4)}`;
  return `$${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatSignedPct(value: number): string {
  if (Math.abs(value) < 0.05) return "0.0%";
  return `${value > 0 ? "-" : "+"}${Math.abs(value).toFixed(1)}%`;
}

function buildCostReport(
  model: ModelPreset,
  endpoint: EndpointKind,
  costs: CostSummary,
  stateTokens: number,
  questionTokens: number,
  questionCount: number,
): string {
  const lines: string[] = [];
  const endpointLabel =
    endpoint === "gemini"
      ? "Gemini Decisions API (POST https://generativelanguage.googleapis.com/v1beta/decisions)"
      : "OpenRouter Decisions API (POST https://openrouter.ai/api/alpha/decisions)";

  lines.push(`Decision model cost estimate - ${model.label} (${model.id})`);
  lines.push(`Endpoint: ${endpointLabel}`);
  lines.push(`Prices checked ${PRICES_CHECKED_ON}; USD per 1M tokens.`);
  lines.push("");
  lines.push(
    `Input tokens per call: ${costs.inputTokensPerCall.toLocaleString("en-US")} (${costs.measuredInputTokens !== null ? "measured override" : "estimated from UTF-8 bytes / 4"})`,
  );
  lines.push(
    `  Shared state: ${stateTokens.toLocaleString("en-US")} tokens | ${questionCount} question${questionCount === 1 ? "" : "s"}: ${questionTokens.toLocaleString("en-US")} tokens | envelope: ${REQUEST_ENVELOPE_TOKENS} tokens`,
  );
  lines.push(
    `Calls per day: ${costs.callsPerDay.toLocaleString("en-US")} | ${DAYS_PER_MONTH}-day month: ${costs.callsPerMonth.toLocaleString("en-US")} calls`,
  );
  lines.push("");
  lines.push(`Selected model: ${model.label}`);
  lines.push(
    `  Input ${formatUSD(model.inputPer1M)} / 1M | Output ${formatUSD(model.outputPer1M)} / 1M | Context ${model.contextLimit.toLocaleString("en-US")} tokens`,
  );
  lines.push(`  Per call:   ${formatUSD(costs.costPerCallUSD)}`);
  lines.push(`  Per 1,000:  ${formatUSD(costs.costPer1kUSD)}`);
  lines.push(`  Per day:    ${formatUSD(costs.costPerDayUSD)}`);
  lines.push(`  Per month:  ${formatUSD(costs.costPerMonthUSD)}`);
  lines.push("");
  lines.push(
    `Standard LLM baseline: ${costs.baseline.label}, ${costs.outputTokensPerCall} output tokens per call`,
  );
  lines.push(`  Per call:   ${formatUSD(costs.baselinePerCallUSD)}`);
  lines.push(`  Per month:  ${formatUSD(costs.baselinePerMonthUSD)}`);
  lines.push(
    `  Savings with ${model.label}: ${formatUSD(costs.savingsPerMonthUSD)} per month (${costs.savingsPct.toFixed(1)}%)`,
  );
  lines.push("");
  lines.push(
    `Comparison at ${costs.inputTokensPerCall.toLocaleString("en-US")} input tokens per call (generative models also pay for ${costs.outputTokensPerCall} output tokens)`,
  );
  const header = [
    "Model".padEnd(38),
    "Per call".padEnd(13),
    "Per 1k".padEnd(11),
    "Per month".padEnd(13),
    "vs baseline",
  ].join(" ");
  lines.push(`  ${header}`);
  lines.push(`  ${"-".repeat(header.length)}`);
  for (const row of costs.rows) {
    const name = `${row.label}${row.modelId === model.id ? " *" : ""}`;
    lines.push(
      `  ${[
        name.slice(0, 38).padEnd(38),
        formatUSD(row.perCallUSD).padEnd(13),
        formatUSD(row.per1kUSD).padEnd(11),
        formatUSD(row.perMonthUSD).padEnd(13),
        formatSignedPct(row.savingsVsBaselinePct),
      ].join(" ")}`,
    );
  }
  lines.push("");
  lines.push("  * selected model. A negative % means cheaper than the standard LLM baseline.");
  lines.push("");
  lines.push(
    "Token counts are heuristic estimates (bytes / 4 plus 8 tokens per question and 16 for the envelope).",
  );
  lines.push(
    "Shared input is billed once per request; each question adds its own instructions and criteria tokens.",
  );
  lines.push(
    "Prices change. Confirm the current rate on the provider's pricing page before committing a budget.",
  );
  return lines.join("\n");
}

export function analyzeDecisionSpec(
  raw: string,
  options: Partial<CostOptions> = {},
): AnalysisResult {
  if (!raw.trim()) {
    return {
      ok: false,
      error: 'Paste a decision spec with "state" and "questions", or click Load Example.',
    };
  }
  if (raw.length > MAX_SPEC_CHARS) {
    return {
      ok: false,
      error: `The spec is ${raw.length.toLocaleString("en-US")} characters; keep it under ${MAX_SPEC_CHARS.toLocaleString("en-US")}.`,
    };
  }

  const defaults = defaultCostOptions();
  const modelId = options.modelId ?? defaults.modelId;
  const model = getModel(modelId);
  if (model?.kind !== "decision") {
    return {
      ok: false,
      error: `Unknown decision model "${modelId}". Choose one of: ${DECISION_MODELS.map((m) => m.id).join(", ")}.`,
    };
  }

  const endpoint = options.endpoint ?? model.api;
  if (endpoint !== "gemini" && endpoint !== "openrouter") {
    return { ok: false, error: 'Endpoint must be "gemini" or "openrouter".' };
  }
  if (endpoint === "gemini" && model.api !== "gemini") {
    return {
      ok: false,
      error: `The Gemini Decisions API serves only gemini-decision-1 and gemini-decision-2. Select the OpenRouter endpoint for ${model.id}.`,
    };
  }

  const callsPerDay = options.callsPerDay ?? defaults.callsPerDay;
  if (typeof callsPerDay !== "number" || !Number.isFinite(callsPerDay) || callsPerDay < 0) {
    return { ok: false, error: "Calls per day must be a number of 0 or more." };
  }
  if (callsPerDay > 1_000_000_000) {
    return { ok: false, error: "Calls per day is capped at 1,000,000,000 for this estimate." };
  }

  const outputTokensPerCall = options.outputTokensPerCall ?? defaults.outputTokensPerCall;
  if (
    typeof outputTokensPerCall !== "number" ||
    !Number.isFinite(outputTokensPerCall) ||
    outputTokensPerCall < 0
  ) {
    return { ok: false, error: "Output tokens per call must be a number of 0 or more." };
  }
  if (outputTokensPerCall > 1_000_000) {
    return { ok: false, error: "Output tokens per call is capped at 1,000,000." };
  }

  const measuredInputTokens = options.measuredInputTokens ?? null;
  if (measuredInputTokens !== null) {
    if (
      typeof measuredInputTokens !== "number" ||
      !Number.isFinite(measuredInputTokens) ||
      measuredInputTokens < 1 ||
      !Number.isInteger(measuredInputTokens)
    ) {
      return {
        ok: false,
        error: "Measured input tokens must be a whole number of 1 or more, or left empty.",
      };
    }
  }

  const parsed = parseJson(raw);
  if (!parsed.ok) return parsed;
  const spec = parsed.value;
  if (!isPlainObject(spec)) {
    return { ok: false, error: "The decision spec must be a JSON object.", line: 1, column: 1 };
  }

  try {
    for (const field of Object.keys(spec)) {
      if (field !== "state" && field !== "input" && field !== "questions") {
        throw new SpecError(
          `Unknown top-level field "${field}". Use only "state" (or "input") and "questions"; choose the model in the toolbar.`,
        );
      }
    }

    const stateValue = spec.state !== undefined ? spec.state : spec.input;
    if (typeof stateValue !== "string" || !stateValue.trim()) {
      throw new SpecError(
        'Add a non-empty shared "state" string (or "input" for Gemini request bodies): the text, ticket, or document the questions evaluate.',
        spec.state !== undefined ? '"state"' : '"input"',
      );
    }
    const state = stateValue;

    const rawQuestions = spec.questions;
    if (!isPlainObject(rawQuestions)) {
      throw new SpecError(
        '"questions" must be an object mapping each question key to a question definition.',
        '"questions"',
      );
    }
    const keys = Object.keys(rawQuestions);
    if (keys.length === 0) {
      throw new SpecError('Add at least one question under "questions".', '"questions"');
    }
    if (keys.length > MAX_QUESTIONS) {
      throw new SpecError(
        `The spec has ${keys.length.toLocaleString("en-US")} questions. A request holds up to ${MAX_QUESTIONS.toLocaleString("en-US")}.`,
        '"questions"',
      );
    }
    if (model.maxQuestions !== null && keys.length > model.maxQuestions) {
      throw new SpecError(
        `${model.label} accepts up to ${model.maxQuestions.toLocaleString("en-US")} questions per request; this spec has ${keys.length.toLocaleString("en-US")}.`,
        '"questions"',
      );
    }

    const questions = keys.map((key) => parseQuestion(key, rawQuestions[key]));

    const stateTokens = estimateTokens(state);
    const questionTokenTotal = questions.reduce(
      (sum, question) => sum + questionTokens(question),
      0,
    );
    const estimatedInputTokens = stateTokens + questionTokenTotal + REQUEST_ENVELOPE_TOKENS;
    const inputTokensPerCall = measuredInputTokens ?? estimatedInputTokens;

    if (inputTokensPerCall > model.contextLimit) {
      throw new SpecError(
        `Input is ${inputTokensPerCall.toLocaleString("en-US")} tokens per call, above the ${model.contextLimit.toLocaleString("en-US")}-token context limit of ${model.label}. Shorten the state or choose a larger-context model.`,
        spec.state !== undefined ? '"state"' : '"input"',
      );
    }

    const requestQuestions: Record<string, unknown> = {};
    for (const question of questions) {
      requestQuestions[question.key] = requestQuestion(question, endpoint);
    }

    const request: Record<string, unknown> =
      endpoint === "gemini"
        ? { model: model.id, input: state, questions: requestQuestions }
        : { model: model.id, state, questions: requestQuestions };

    const answerSchema = buildAnswerSchema(questions, model);

    const callsPerMonth = callsPerDay * DAYS_PER_MONTH;
    const inputCostPerCall = (inputTokensPerCall / 1_000_000) * model.inputPer1M;
    const outputCostPerCall = (outputTokensPerCall / 1_000_000) * model.outputPer1M;
    const costPerCallUSD = inputCostPerCall + outputCostPerCall;
    const costPer1kUSD = costPerCallUSD * 1_000;
    const costPerDayUSD = costPerCallUSD * callsPerDay;
    const costPerMonthUSD = costPerCallUSD * callsPerMonth;

    const baseline = MODEL_PRESETS.find((preset) => preset.id === BASELINE_MODEL_ID) ?? model;
    const baselinePerCallUSD =
      (inputTokensPerCall / 1_000_000) * baseline.inputPer1M +
      (outputTokensPerCall / 1_000_000) * baseline.outputPer1M;
    const baselinePerMonthUSD = baselinePerCallUSD * callsPerMonth;

    const rows: CostRow[] = MODEL_PRESETS.map((preset) => {
      const inputCost = (inputTokensPerCall / 1_000_000) * preset.inputPer1M;
      const outputCost =
        preset.kind === "llm" ? (outputTokensPerCall / 1_000_000) * preset.outputPer1M : 0;
      const perCall = inputCost + outputCost;
      const perMonth = perCall * callsPerMonth;
      const baselineMonth = baselinePerCallUSD * callsPerMonth;
      const savingsVsBaselinePct =
        baselineMonth > 0 ? ((baselineMonth - perMonth) / baselineMonth) * 100 : 0;
      return {
        modelId: preset.id,
        label: preset.label,
        vendor: preset.vendor,
        kind: preset.kind,
        inputPer1M: preset.inputPer1M,
        outputPer1M: preset.outputPer1M,
        perCallUSD: perCall,
        per1kUSD: perCall * 1_000,
        perDayUSD: perCall * callsPerDay,
        perMonthUSD: perMonth,
        savingsVsBaselinePct,
      };
    });

    const costs: CostSummary = {
      model,
      baseline,
      endpoint,
      callsPerDay,
      callsPerMonth,
      outputTokensPerCall,
      estimatedInputTokens,
      inputTokensPerCall,
      measuredInputTokens,
      stateTokens,
      questionTokens: questionTokenTotal,
      costPerCallUSD,
      costPer1kUSD,
      costPerDayUSD,
      costPerMonthUSD,
      baselinePerCallUSD,
      baselinePerMonthUSD,
      savingsPerMonthUSD: baselinePerMonthUSD - costPerMonthUSD,
      savingsPct:
        baselinePerMonthUSD > 0
          ? ((baselinePerMonthUSD - costPerMonthUSD) / baselinePerMonthUSD) * 100
          : 0,
      rows,
    };

    const warnings: string[] = [];
    if (measuredInputTokens !== null) {
      warnings.push(
        `Using your measured input count (${measuredInputTokens.toLocaleString("en-US")} tokens) instead of the heuristic estimate (${estimatedInputTokens.toLocaleString("en-US")} tokens).`,
      );
    } else {
      warnings.push(
        "Input tokens use a bytes / 4 heuristic plus 8 tokens per question and 16 for the envelope. Confirm with the provider's token counter before locking a budget.",
      );
    }
    const contextUsePct = (inputTokensPerCall / model.contextLimit) * 100;
    if (contextUsePct >= 80) {
      warnings.push(
        `Input uses about ${contextUsePct.toFixed(1)}% of the ${model.contextLimit.toLocaleString("en-US")}-token context window. Requests near the limit can fail with other questions added.`,
      );
    }
    if (model.maxQuestions === null && endpoint === "openrouter") {
      warnings.push(
        `OpenRouter limits are enforced per provider model; this estimate assumes the ${model.label} pricing shown on OpenRouter.`,
      );
    }

    const choiceOptions = questions.reduce(
      (sum, question) => sum + (question.type === "choice" ? question.optionOrder.length : 0),
      0,
    );
    const scoreLevels = questions.reduce(
      (sum, question) => sum + (question.type === "score" ? question.criteria.length : 0),
      0,
    );

    const stats: AnalysisStats = {
      questionCount: questions.length,
      choiceOptions,
      scoreLevels,
      estimatedInputTokens,
      inputTokensPerCall,
      contextLimit: model.contextLimit,
      contextUsePct,
    };

    return {
      ok: true,
      requestJson: JSON.stringify(request, null, 2),
      schemaJson: JSON.stringify(answerSchema, null, 2),
      costReport: buildCostReport(
        model,
        endpoint,
        costs,
        stateTokens,
        questionTokenTotal,
        questions.length,
      ),
      request,
      answerSchema,
      costs,
      warnings,
      stats,
    };
  } catch (error) {
    if (error instanceof SpecError) {
      const location = locateNeedle(raw, error.needle);
      return {
        ok: false,
        error: error.message,
        ...(location ? { line: location.line, column: location.column } : {}),
      };
    }
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Could not analyze this decision spec.",
    };
  }
}
