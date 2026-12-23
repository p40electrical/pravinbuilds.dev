/**
 * Pure voice-agent cost, latency, and Meta Muse session.delegation template logic.
 * Zero React, DOM, or browser API imports so it runs identically in browsers, Node, and Workers.
 */

export type DelegationType = "RESPONSES" | "CLIENT" | "NONE";
export type OutputFormat = "report" | "delegation" | "csv" | "json";

export const PUBLISHED_DEFAULTS = {
  museRatePerMinUSD: 0.02,
  museTtfaMs: 880,
  inworldSttRatePerHrUSD: 0.1,
  inworldTtfsMs: 58,
  defaultDelegationModel: "muse-ember-1.0-max",
  defaultVoice: "rain",
} as const;

export const MAX_CUSTOM_TOOLS_BYTES = 32_768;
export const MAX_CALLS_PER_MONTH = 100_000_000;
export const MAX_CALL_MINUTES = 1_440;
export const MAX_TURNS_PER_CALL = 1_000;

export interface VoiceComparisonInput {
  // Traffic & call shape
  callsPerMonth: number;
  avgCallMinutes: number;
  turnsPerCall: number;
  silenceRatioPct: number;
  agentSpeechRatioPct: number;
  vadGatedStt: boolean;

  // Meta Muse Realtime Voice
  museRatePerMinUSD: number;
  museTtfaMs: number;
  delegationMode: DelegationType;
  delegationTurnsPct: number;
  delegationInputTokensPerCall: number;
  delegationOutputTokensPerCall: number;
  delegationInputPer1MUSD: number;
  delegationOutputPer1MUSD: number;
  delegationBlockingWaitMs: number;
  delegationModel: string;
  delegationInstructions: string;
  museVoice: string;
  museSessionInstructions: string;
  includeInputAudio: boolean;
  includeWebSearch: boolean;
  parallelToolCalls: boolean;
  maxToolCallsPerAnswer: number;
  customToolsJson: string;

  // Cascaded Inworld Realtime STT-1.5 pipeline
  inworldSttRatePerHrUSD: number;
  inworldTtfsMs: number;
  enableDiarization: boolean;
  diarizationRatePerHrUSD: number;
  enableVoiceProfile: boolean;
  voiceProfileRatePerHrUSD: number;
  savaEndpointingMs: number;
  cascadeLlmInputTokensPerTurn: number;
  cascadeLlmOutputTokensPerTurn: number;
  cascadeLlmInputPer1MUSD: number;
  cascadeLlmOutputPer1MUSD: number;
  cascadeLlmTtftMs: number;
  cascadeTtsRatePerMinUSD: number;
  cascadeTtsTtfaMs: number;
  cascadeNetworkOverheadMs: number;
}

export const SAMPLE_CUSTOM_TOOLS = [
  {
    type: "function",
    name: "lookup_order_status",
    description: "Fetch live shipment tracking status and ETA for a customer order ID.",
    parameters: {
      type: "object",
      properties: {
        order_id: {
          type: "string",
          description: "Order identifier such as ORD-10482.",
        },
        include_events: {
          type: "boolean",
          description: "Whether to include carrier scan events.",
        },
      },
      required: ["order_id"],
      additionalProperties: false,
    },
  },
  {
    type: "function",
    name: "create_callback_ticket",
    description: "Create a human follow-up ticket when a caller asks for an escalation.",
    parameters: {
      type: "object",
      properties: {
        summary: {
          type: "string",
          description: "Short summary of the customer issue.",
        },
        priority: {
          type: "string",
          enum: ["low", "normal", "high"],
        },
      },
      required: ["summary"],
      additionalProperties: false,
    },
  },
];

export const SAMPLE_CUSTOM_TOOLS_JSON = JSON.stringify(SAMPLE_CUSTOM_TOOLS, null, 2);

export const DEFAULT_INPUT: VoiceComparisonInput = {
  callsPerMonth: 10_000,
  avgCallMinutes: 4.5,
  turnsPerCall: 12,
  silenceRatioPct: 30,
  agentSpeechRatioPct: 40,
  vadGatedStt: false,

  museRatePerMinUSD: PUBLISHED_DEFAULTS.museRatePerMinUSD,
  museTtfaMs: PUBLISHED_DEFAULTS.museTtfaMs,
  delegationMode: "RESPONSES",
  delegationTurnsPct: 40,
  delegationInputTokensPerCall: 1_200,
  delegationOutputTokensPerCall: 180,
  delegationInputPer1MUSD: 0.5,
  delegationOutputPer1MUSD: 1.5,
  delegationBlockingWaitMs: 0,
  delegationModel: PUBLISHED_DEFAULTS.defaultDelegationModel,
  delegationInstructions:
    "Handle tool calls accurately and return concise factual summaries suitable for spoken replies.",
  museVoice: PUBLISHED_DEFAULTS.defaultVoice,
  museSessionInstructions:
    "You are a concise, natural voice support assistant. Acknowledge briefly before delegating live lookups.",
  includeInputAudio: false,
  includeWebSearch: false,
  parallelToolCalls: true,
  maxToolCallsPerAnswer: 3,
  customToolsJson: SAMPLE_CUSTOM_TOOLS_JSON,

  inworldSttRatePerHrUSD: PUBLISHED_DEFAULTS.inworldSttRatePerHrUSD,
  inworldTtfsMs: PUBLISHED_DEFAULTS.inworldTtfsMs,
  enableDiarization: false,
  diarizationRatePerHrUSD: 0.04,
  enableVoiceProfile: false,
  voiceProfileRatePerHrUSD: 0.06,
  savaEndpointingMs: 180,
  cascadeLlmInputTokensPerTurn: 1_500,
  cascadeLlmOutputTokensPerTurn: 120,
  cascadeLlmInputPer1MUSD: 0.5,
  cascadeLlmOutputPer1MUSD: 1.5,
  cascadeLlmTtftMs: 320,
  cascadeTtsRatePerMinUSD: 0.015,
  cascadeTtsTtfaMs: 180,
  cascadeNetworkOverheadMs: 90,
};

export interface ScenarioPreset {
  id: string;
  label: string;
  description: string;
  patch: Partial<VoiceComparisonInput>;
}

export const SCENARIO_PRESETS: ScenarioPreset[] = [
  {
    id: "support-async",
    label: "Support Agent (Async)",
    description: "10k calls/mo, 4.5 min, RESPONSES delegation on 40% of turns, async fillers.",
    patch: {
      callsPerMonth: 10_000,
      avgCallMinutes: 4.5,
      turnsPerCall: 12,
      silenceRatioPct: 30,
      agentSpeechRatioPct: 40,
      vadGatedStt: false,
      delegationMode: "RESPONSES",
      delegationTurnsPct: 40,
      delegationInputTokensPerCall: 1_200,
      delegationOutputTokensPerCall: 180,
      delegationBlockingWaitMs: 0,
      enableDiarization: false,
      enableVoiceProfile: false,
      includeInputAudio: false,
      includeWebSearch: false,
    },
  },
  {
    id: "multi-speaker-sales",
    label: "Multi-Speaker Sales",
    description: "Diarization + Voice Profile enabled on longer discovery calls.",
    patch: {
      callsPerMonth: 5_000,
      avgCallMinutes: 12,
      turnsPerCall: 28,
      silenceRatioPct: 25,
      agentSpeechRatioPct: 35,
      vadGatedStt: false,
      delegationMode: "RESPONSES",
      delegationTurnsPct: 50,
      delegationInputTokensPerCall: 2_200,
      delegationOutputTokensPerCall: 240,
      delegationBlockingWaitMs: 250,
      enableDiarization: true,
      enableVoiceProfile: true,
      includeInputAudio: true,
      includeWebSearch: false,
    },
  },
  {
    id: "reasoning-copilot",
    label: "Reasoning Copilot",
    description: "Heavy tool calls with larger prompts and synchronous wait overhead.",
    patch: {
      callsPerMonth: 2_500,
      avgCallMinutes: 8,
      turnsPerCall: 20,
      silenceRatioPct: 40,
      agentSpeechRatioPct: 35,
      vadGatedStt: true,
      delegationMode: "RESPONSES",
      delegationTurnsPct: 80,
      delegationInputTokensPerCall: 4_500,
      delegationOutputTokensPerCall: 450,
      delegationBlockingWaitMs: 700,
      enableDiarization: false,
      enableVoiceProfile: false,
      includeInputAudio: false,
      includeWebSearch: true,
    },
  },
  {
    id: "client-owned-agent",
    label: "CLIENT Agent Handoff",
    description: "Own your backend tool loop with zero Meta delegation token billing.",
    patch: {
      callsPerMonth: 20_000,
      avgCallMinutes: 3.5,
      turnsPerCall: 10,
      silenceRatioPct: 35,
      agentSpeechRatioPct: 40,
      vadGatedStt: true,
      delegationMode: "CLIENT",
      delegationTurnsPct: 45,
      delegationBlockingWaitMs: 350,
      enableDiarization: false,
      enableVoiceProfile: false,
      includeInputAudio: false,
      includeWebSearch: false,
    },
  },
];

export interface CostBreakdown {
  perCallUSD: number;
  perMinuteUSD: number;
  perHourUSD: number;
  perMonthUSD: number;
}

export interface MuseCostDetail {
  audioSessionUSD: number;
  delegationTokensUSD: number;
  delegationCallsPerMonth: number;
  delegationInputTokensMonth: number;
  delegationOutputTokensMonth: number;
  total: CostBreakdown;
}

export interface CascadeCostDetail {
  sttBaseUSD: number;
  diarizationUSD: number;
  voiceProfileUSD: number;
  sttSubtotalUSD: number;
  llmInputTokensMonth: number;
  llmOutputTokensMonth: number;
  llmUSD: number;
  ttsBilledMinutesMonth: number;
  ttsUSD: number;
  total: CostBreakdown;
  sttOnlyPerHourUSD: number;
  sttBilledHoursMonth: number;
}

export interface LatencySegment {
  label: string;
  ms: number;
  note: string;
}

export interface LatencyBreakdown {
  museTotalMs: number;
  museSegments: LatencySegment[];
  cascadeTotalMs: number;
  cascadeSegments: LatencySegment[];
  fasterStack: "muse" | "cascade" | "tie";
  deltaMs: number;
}

export interface SessionDelegationPayload {
  model: string;
  session: {
    instructions: string;
    voice: string;
    delegation?: {
      type: "RESPONSES" | "CLIENT";
      model?: string;
      instructions?: string;
      tools?: Array<Record<string, unknown>>;
      parallel_tool_calls?: boolean;
      max_tool_calls_per_answer?: number;
      responses?: {
        include_input_audio: boolean;
      };
    };
  };
}

export interface BreakEvenMetrics {
  /** Monthly USD budget available for cascaded LLM + TTS before cascaded exceeds Muse total. */
  cascadeLlmTtsBudgetPerMinUSD: number;
  /** Delegation turn % where Muse RESPONSES equals cascaded total cost (null if unreachable). */
  museDelegationBreakEvenTurnsPct: number | null;
  /** True when silence ratio + no VAD pushes STT billed hours above speech-only hours. */
  sttSilencePenaltyHoursMonth: number;
  /** Silence minutes inside Muse billed WebSocket time per month. */
  museSilenceMinutesMonth: number;
  /** Dollars per month Muse spends on connected silence. */
  museSilenceCostMonthUSD: number;
}

export interface VoiceComparisonData {
  totalCallMinutesMonth: number;
  totalCallHoursMonth: number;
  totalTurnsMonth: number;
  muse: MuseCostDetail;
  cascade: CascadeCostDetail;
  costWinner: "muse" | "cascade" | "tie";
  monthlyDeltaUSD: number;
  percentDelta: number;
  breakEven: BreakEvenMetrics;
  latency: LatencyBreakdown;
  delegationPayload: SessionDelegationPayload;
  delegationJson: string;
  reportText: string;
  csvText: string;
  jsonText: string;
  warnings: string[];
}

export type VoiceComparisonResult =
  | { ok: true; data: VoiceComparisonData }
  | { ok: false; error: string; field?: string; line?: number; column?: number };

function roundTo(value: number, decimals: number): number {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function formatUSD(value: number): string {
  if (!Number.isFinite(value) || value === 0) return "$0.00";
  const abs = Math.abs(value);
  if (abs < 0.01) return `$${value.toFixed(6).replace(/0+$/, "").replace(/\.$/, "")}`;
  if (abs < 1) return `$${value.toFixed(4)}`;
  return `$${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatInt(value: number): string {
  return Math.round(value).toLocaleString("en-US");
}

function offsetToLineCol(source: string, offset: number): { line: number; column: number } {
  const clamped = Math.max(0, Math.min(offset, source.length));
  let line = 1;
  let lastNewline = -1;
  for (let i = 0; i < clamped; i++) {
    if (source.charCodeAt(i) === 10) {
      line += 1;
      lastNewline = i;
    }
  }
  return { line, column: clamped - lastNewline };
}

function locateJsonError(
  source: string,
  err: unknown,
): { message: string; line?: number; column?: number } {
  const message = err instanceof Error ? err.message : "Invalid JSON.";
  const posMatch = /position\s+(\d+)/i.exec(message);
  if (posMatch) {
    const pos = Number.parseInt(posMatch[1], 10);
    const { line, column } = offsetToLineCol(source, pos);
    return { message, line, column };
  }
  const lineColMatch = /line\s+(\d+)\s+column\s+(\d+)/i.exec(message);
  if (lineColMatch) {
    return {
      message,
      line: Number.parseInt(lineColMatch[1], 10),
      column: Number.parseInt(lineColMatch[2], 10),
    };
  }
  return { message };
}

function findFieldLineCol(source: string, needle: string): { line: number; column: number } {
  const idx = source.indexOf(needle);
  if (idx === -1) return { line: 1, column: 1 };
  return offsetToLineCol(source, idx);
}

function utf8Bytes(str: string): number {
  let bytes = 0;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      i += 1;
    } else bytes += 3;
  }
  return bytes;
}

const TOOL_NAME_RE = /^[A-Za-z0-9_-]{1,64}$/;

function validateCustomToolsJson(
  raw: string,
):
  | { ok: true; tools: Array<Record<string, unknown>> }
  | { ok: false; error: string; field: string; line?: number; column?: number } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, tools: [] };

  const bytes = utf8Bytes(trimmed);
  if (bytes > MAX_CUSTOM_TOOLS_BYTES) {
    return {
      ok: false,
      error: `Custom tools JSON is ${bytes} bytes, over the ${MAX_CUSTOM_TOOLS_BYTES}-byte limit.`,
      field: "customToolsJson",
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (err) {
    const loc = locateJsonError(trimmed, err);
    return {
      ok: false,
      error: `Invalid tools JSON: ${loc.message}`,
      field: "customToolsJson",
      line: loc.line,
      column: loc.column,
    };
  }

  if (!Array.isArray(parsed)) {
    return {
      ok: false,
      error: "Custom tools JSON must be an array of tool objects.",
      field: "customToolsJson",
      line: 1,
      column: 1,
    };
  }

  if (parsed.length > 64) {
    return {
      ok: false,
      error: `Too many tools (${parsed.length}). Keep custom tools at 64 or fewer.`,
      field: "customToolsJson",
      line: 1,
      column: 1,
    };
  }

  const seenNames = new Set<string>();
  const validated: Array<Record<string, unknown>> = [];

  for (let i = 0; i < parsed.length; i++) {
    const item = parsed[i];
    if (item === null || typeof item !== "object" || Array.isArray(item)) {
      return {
        ok: false,
        error: `Tool entry at index ${i} must be a JSON object.`,
        field: "customToolsJson",
        line: 1,
        column: 1,
      };
    }
    const obj = item as Record<string, unknown>;
    const typeVal = obj.type;

    if (typeVal === "web_search") {
      validated.push({ type: "web_search" });
      continue;
    }

    if (typeVal !== "function") {
      const loc = findFieldLineCol(trimmed, JSON.stringify(typeVal ?? "type"));
      return {
        ok: false,
        error: `Tool #${i + 1} has unsupported type "${String(typeVal)}". Use "function" or "web_search".`,
        field: "customToolsJson",
        line: loc.line,
        column: loc.column,
      };
    }

    if (typeof obj.name !== "string" || !TOOL_NAME_RE.test(obj.name)) {
      const loc =
        typeof obj.name === "string"
          ? findFieldLineCol(trimmed, JSON.stringify(obj.name))
          : { line: 1, column: 1 };
      return {
        ok: false,
        error: `Function tool #${i + 1} needs a "name" matching ^[A-Za-z0-9_-]{1,64}$.`,
        field: "customToolsJson",
        line: loc.line,
        column: loc.column,
      };
    }

    if (seenNames.has(obj.name)) {
      const loc = findFieldLineCol(trimmed, JSON.stringify(obj.name));
      return {
        ok: false,
        error: `Duplicate function tool name "${obj.name}".`,
        field: "customToolsJson",
        line: loc.line,
        column: loc.column,
      };
    }
    seenNames.add(obj.name);

    if (obj.description !== undefined && typeof obj.description !== "string") {
      return {
        ok: false,
        error: `Function tool "${obj.name}" description must be a string.`,
        field: "customToolsJson",
      };
    }

    if (obj.parameters !== undefined) {
      if (
        obj.parameters === null ||
        typeof obj.parameters !== "object" ||
        Array.isArray(obj.parameters)
      ) {
        return {
          ok: false,
          error: `Function tool "${obj.name}" parameters must be a JSON Schema object.`,
          field: "customToolsJson",
        };
      }
      const paramsObj = obj.parameters as Record<string, unknown>;
      if (paramsObj.type !== undefined && paramsObj.type !== "object") {
        return {
          ok: false,
          error: `Function tool "${obj.name}" parameters.type must be "object".`,
          field: "customToolsJson",
        };
      }
    }

    validated.push(obj);
  }

  return { ok: true, tools: validated };
}

function validateFiniteRange(
  value: number,
  field: string,
  label: string,
  min: number,
  max: number,
): { ok: true } | { ok: false; error: string; field: string } {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return { ok: false, error: `${label} must be a valid finite number.`, field };
  }
  if (value < min || value > max) {
    return {
      ok: false,
      error: `${label} must be between ${min} and ${max}.`,
      field,
    };
  }
  return { ok: true };
}

function csvCell(value: string | number | boolean): string {
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function buildCsv(
  input: VoiceComparisonInput,
  data: Omit<VoiceComparisonData, "csvText" | "reportText" | "jsonText">,
): string {
  const rows: Array<Array<string | number | boolean>> = [
    ["stack", "component", "monthly_usd", "per_call_usd", "per_hour_usd", "latency_ms", "notes"],
    [
      "Meta Muse Realtime Voice",
      "Connected WebSocket audio",
      roundTo(data.muse.audioSessionUSD, 4),
      roundTo(input.callsPerMonth > 0 ? data.muse.audioSessionUSD / input.callsPerMonth : 0, 6),
      roundTo(
        data.totalCallHoursMonth > 0 ? data.muse.audioSessionUSD / data.totalCallHoursMonth : 0,
        4,
      ),
      input.museTtfaMs,
      `Billed per second including ${input.silenceRatioPct}% silence`,
    ],
    [
      "Meta Muse Realtime Voice",
      `Delegation tokens (${input.delegationMode})`,
      roundTo(data.muse.delegationTokensUSD, 4),
      roundTo(input.callsPerMonth > 0 ? data.muse.delegationTokensUSD / input.callsPerMonth : 0, 6),
      roundTo(
        data.totalCallHoursMonth > 0 ? data.muse.delegationTokensUSD / data.totalCallHoursMonth : 0,
        4,
      ),
      input.delegationMode === "NONE" ? 0 : input.delegationBlockingWaitMs,
      input.delegationMode === "RESPONSES"
        ? `${Math.round(data.muse.delegationCallsPerMonth)} calls/mo`
        : "No Meta delegation token billing",
    ],
    [
      "Meta Muse Realtime Voice",
      "TOTAL",
      roundTo(data.muse.total.perMonthUSD, 4),
      roundTo(data.muse.total.perCallUSD, 6),
      roundTo(data.muse.total.perHourUSD, 4),
      data.latency.museTotalMs,
      "End-to-end speech-to-speech",
    ],
    [
      "Cascaded Inworld STT-1.5",
      "STT-1.5 base transcription",
      roundTo(data.cascade.sttBaseUSD, 4),
      roundTo(input.callsPerMonth > 0 ? data.cascade.sttBaseUSD / input.callsPerMonth : 0, 6),
      roundTo(input.inworldSttRatePerHrUSD, 4),
      input.inworldTtfsMs,
      input.vadGatedStt ? "VAD-gated (silence excluded)" : "Continuous stream (silence included)",
    ],
    [
      "Cascaded Inworld STT-1.5",
      "Speaker Diarization add-on",
      roundTo(data.cascade.diarizationUSD, 4),
      roundTo(input.callsPerMonth > 0 ? data.cascade.diarizationUSD / input.callsPerMonth : 0, 6),
      roundTo(input.enableDiarization ? input.diarizationRatePerHrUSD : 0, 4),
      0,
      input.enableDiarization ? "Enabled (editable plan-tier rate)" : "Disabled",
    ],
    [
      "Cascaded Inworld STT-1.5",
      "Voice Profile add-on",
      roundTo(data.cascade.voiceProfileUSD, 4),
      roundTo(input.callsPerMonth > 0 ? data.cascade.voiceProfileUSD / input.callsPerMonth : 0, 6),
      roundTo(input.enableVoiceProfile ? input.voiceProfileRatePerHrUSD : 0, 4),
      0,
      input.enableVoiceProfile ? "Enabled (editable plan-tier rate)" : "Disabled",
    ],
    [
      "Cascaded Inworld STT-1.5",
      "SAVA turn detection",
      0,
      0,
      0,
      input.savaEndpointingMs,
      "Built into STT-1.5 stream",
    ],
    [
      "Cascaded Inworld STT-1.5",
      "Downstream LLM",
      roundTo(data.cascade.llmUSD, 4),
      roundTo(input.callsPerMonth > 0 ? data.cascade.llmUSD / input.callsPerMonth : 0, 6),
      roundTo(data.totalCallHoursMonth > 0 ? data.cascade.llmUSD / data.totalCallHoursMonth : 0, 4),
      input.cascadeLlmTtftMs,
      `${formatInt(data.cascade.llmInputTokensMonth)} in / ${formatInt(data.cascade.llmOutputTokensMonth)} out tokens`,
    ],
    [
      "Cascaded Inworld STT-1.5",
      "Downstream TTS",
      roundTo(data.cascade.ttsUSD, 4),
      roundTo(input.callsPerMonth > 0 ? data.cascade.ttsUSD / input.callsPerMonth : 0, 6),
      roundTo(data.totalCallHoursMonth > 0 ? data.cascade.ttsUSD / data.totalCallHoursMonth : 0, 4),
      input.cascadeTtsTtfaMs,
      `${roundTo(data.cascade.ttsBilledMinutesMonth, 1)} billed agent min/mo`,
    ],
    [
      "Cascaded Inworld STT-1.5",
      "Orchestration hop",
      0,
      0,
      0,
      input.cascadeNetworkOverheadMs,
      "STT -> LLM -> TTS transport",
    ],
    [
      "Cascaded Inworld STT-1.5",
      "TOTAL",
      roundTo(data.cascade.total.perMonthUSD, 4),
      roundTo(data.cascade.total.perCallUSD, 6),
      roundTo(data.cascade.total.perHourUSD, 4),
      data.latency.cascadeTotalMs,
      "Full cascaded voice pipeline",
    ],
  ];

  return rows.map((row) => row.map(csvCell).join(",")).join("\n");
}

function buildReport(
  input: VoiceComparisonInput,
  data: Omit<VoiceComparisonData, "csvText" | "reportText" | "jsonText">,
): string {
  const winnerLine =
    data.costWinner === "tie"
      ? "Cost winner: Tie ($0.00/mo difference)"
      : data.costWinner === "muse"
        ? `Cost winner: Meta Muse Realtime Voice saves ${formatUSD(data.monthlyDeltaUSD)}/mo (${roundTo(data.percentDelta, 1)}% cheaper)`
        : `Cost winner: Cascaded Inworld STT-1.5 saves ${formatUSD(data.monthlyDeltaUSD)}/mo (${roundTo(data.percentDelta, 1)}% cheaper)`;

  const latencyLine =
    data.latency.fasterStack === "tie"
      ? `Latency winner: Tie (${data.latency.museTotalMs} ms)`
      : data.latency.fasterStack === "muse"
        ? `Latency winner: Meta Muse Realtime Voice is ${data.latency.deltaMs} ms faster (${data.latency.museTotalMs} ms vs ${data.latency.cascadeTotalMs} ms)`
        : `Latency winner: Cascaded Inworld STT-1.5 is ${data.latency.deltaMs} ms faster (${data.latency.cascadeTotalMs} ms vs ${data.latency.museTotalMs} ms)`;

  const lines = [
    "Voice Agent Cost & Latency Comparison",
    "=====================================",
    `Traffic: ${formatInt(input.callsPerMonth)} calls/mo × ${input.avgCallMinutes} min (${formatInt(data.totalCallMinutesMonth)} min / ${roundTo(data.totalCallHoursMonth, 1)} hr)`,
    `Turns/call: ${input.turnsPerCall} (${formatInt(data.totalTurnsMonth)} turns/mo) | Silence: ${input.silenceRatioPct}% | Agent speech: ${input.agentSpeechRatioPct}%`,
    "",
    winnerLine,
    latencyLine,
    "",
    "1. Meta Muse Realtime Voice (meta/muse-realtime-voice-1.0)",
    `   - WebSocket audio (${formatUSD(input.museRatePerMinUSD)}/min, incl. silence): ${formatUSD(data.muse.audioSessionUSD)}/mo`,
    `   - Delegation mode: ${input.delegationMode} (${formatInt(data.muse.delegationCallsPerMonth)} calls/mo)`,
    `   - Delegation tokens (editable rate): ${formatUSD(data.muse.delegationTokensUSD)}/mo`,
    `   - Total: ${formatUSD(data.muse.total.perMonthUSD)}/mo | ${formatUSD(data.muse.total.perCallUSD)}/call | ${formatUSD(data.muse.total.perHourUSD)}/hr`,
    `   - Connected silence portion: ${formatInt(data.breakEven.museSilenceMinutesMonth)} min/mo (${formatUSD(data.breakEven.museSilenceCostMonthUSD)}/mo)`,
    `   - Turn latency: ${data.latency.museTotalMs} ms (${data.latency.museSegments.map((s) => `${s.label} ${s.ms} ms`).join(" + ")})`,
    "",
    "2. Cascaded Inworld Realtime STT-1.5 Pipeline",
    `   - STT-1.5 base (${formatUSD(input.inworldSttRatePerHrUSD)}/hr, ${input.vadGatedStt ? "VAD-gated" : "continuous"}): ${formatUSD(data.cascade.sttBaseUSD)}/mo`,
    `   - Diarization add-on: ${input.enableDiarization ? `${formatUSD(data.cascade.diarizationUSD)}/mo (${formatUSD(input.diarizationRatePerHrUSD)}/hr)` : "Off"}`,
    `   - Voice Profile add-on: ${input.enableVoiceProfile ? `${formatUSD(data.cascade.voiceProfileUSD)}/mo (${formatUSD(input.voiceProfileRatePerHrUSD)}/hr)` : "Off"}`,
    `   - STT-only subtotal: ${formatUSD(data.cascade.sttSubtotalUSD)}/mo (${formatUSD(data.cascade.sttOnlyPerHourUSD)}/hr — NOT full agent cost)`,
    `   - Downstream LLM (${formatInt(data.cascade.llmInputTokensMonth)} in / ${formatInt(data.cascade.llmOutputTokensMonth)} out): ${formatUSD(data.cascade.llmUSD)}/mo`,
    `   - Downstream TTS (${roundTo(data.cascade.ttsBilledMinutesMonth, 1)} billed min): ${formatUSD(data.cascade.ttsUSD)}/mo`,
    `   - Total: ${formatUSD(data.cascade.total.perMonthUSD)}/mo | ${formatUSD(data.cascade.total.perCallUSD)}/call | ${formatUSD(data.cascade.total.perHourUSD)}/hr`,
    `   - Turn latency: ${data.latency.cascadeTotalMs} ms (${data.latency.cascadeSegments.map((s) => `${s.label} ${s.ms} ms`).join(" + ")})`,
    "",
    "3. Break-Even & Planning Signals",
    `   - Cascaded LLM + TTS budget to match Muse: ${formatUSD(data.breakEven.cascadeLlmTtsBudgetPerMinUSD)}/call-min`,
    data.breakEven.museDelegationBreakEvenTurnsPct !== null
      ? `   - Delegation turn % where Muse matches cascaded: ${roundTo(data.breakEven.museDelegationBreakEvenTurnsPct, 1)}%`
      : "   - Delegation turn % break-even: N/A for current mode or rate combination",
    `   - STT hours saved by enabling VAD gating: ${roundTo(data.breakEven.sttSilencePenaltyHoursMonth, 1)} hr/mo`,
  ];

  if (data.warnings.length > 0) {
    lines.push("", "Warnings:");
    for (const warning of data.warnings) lines.push(`   - ${warning}`);
  }

  return lines.join("\n");
}

export function calculateVoiceComparison(input: VoiceComparisonInput): VoiceComparisonResult {
  const checks: Array<{ ok: true } | { ok: false; error: string; field: string }> = [
    validateFiniteRange(
      input.callsPerMonth,
      "callsPerMonth",
      "Calls per month",
      0,
      MAX_CALLS_PER_MONTH,
    ),
    validateFiniteRange(
      input.avgCallMinutes,
      "avgCallMinutes",
      "Average call minutes",
      0,
      MAX_CALL_MINUTES,
    ),
    validateFiniteRange(
      input.turnsPerCall,
      "turnsPerCall",
      "Turns per call",
      0,
      MAX_TURNS_PER_CALL,
    ),
    validateFiniteRange(input.silenceRatioPct, "silenceRatioPct", "Silence ratio (%)", 0, 95),
    validateFiniteRange(
      input.agentSpeechRatioPct,
      "agentSpeechRatioPct",
      "Agent speech share (%)",
      0,
      100,
    ),
    validateFiniteRange(
      input.museRatePerMinUSD,
      "museRatePerMinUSD",
      "Muse audio rate ($/min)",
      0,
      10,
    ),
    validateFiniteRange(input.museTtfaMs, "museTtfaMs", "Muse TTFA (ms)", 0, 15_000),
    validateFiniteRange(
      input.delegationTurnsPct,
      "delegationTurnsPct",
      "Delegation turns (%)",
      0,
      100,
    ),
    validateFiniteRange(
      input.delegationInputTokensPerCall,
      "delegationInputTokensPerCall",
      "Delegation input tokens",
      0,
      500_000,
    ),
    validateFiniteRange(
      input.delegationOutputTokensPerCall,
      "delegationOutputTokensPerCall",
      "Delegation output tokens",
      0,
      200_000,
    ),
    validateFiniteRange(
      input.delegationInputPer1MUSD,
      "delegationInputPer1MUSD",
      "Delegation input $/1M",
      0,
      1_000,
    ),
    validateFiniteRange(
      input.delegationOutputPer1MUSD,
      "delegationOutputPer1MUSD",
      "Delegation output $/1M",
      0,
      1_000,
    ),
    validateFiniteRange(
      input.delegationBlockingWaitMs,
      "delegationBlockingWaitMs",
      "Delegation blocking wait (ms)",
      0,
      30_000,
    ),
    validateFiniteRange(
      input.maxToolCallsPerAnswer,
      "maxToolCallsPerAnswer",
      "Max tool calls per answer",
      1,
      20,
    ),
    validateFiniteRange(
      input.inworldSttRatePerHrUSD,
      "inworldSttRatePerHrUSD",
      "Inworld STT-1.5 rate ($/hr)",
      0,
      100,
    ),
    validateFiniteRange(input.inworldTtfsMs, "inworldTtfsMs", "Inworld TTFS (ms)", 0, 15_000),
    validateFiniteRange(
      input.diarizationRatePerHrUSD,
      "diarizationRatePerHrUSD",
      "Diarization rate ($/hr)",
      0,
      100,
    ),
    validateFiniteRange(
      input.voiceProfileRatePerHrUSD,
      "voiceProfileRatePerHrUSD",
      "Voice Profile rate ($/hr)",
      0,
      100,
    ),
    validateFiniteRange(
      input.savaEndpointingMs,
      "savaEndpointingMs",
      "SAVA endpointing (ms)",
      0,
      10_000,
    ),
    validateFiniteRange(
      input.cascadeLlmInputTokensPerTurn,
      "cascadeLlmInputTokensPerTurn",
      "Cascade LLM input tokens/turn",
      0,
      500_000,
    ),
    validateFiniteRange(
      input.cascadeLlmOutputTokensPerTurn,
      "cascadeLlmOutputTokensPerTurn",
      "Cascade LLM output tokens/turn",
      0,
      200_000,
    ),
    validateFiniteRange(
      input.cascadeLlmInputPer1MUSD,
      "cascadeLlmInputPer1MUSD",
      "Cascade LLM input $/1M",
      0,
      1_000,
    ),
    validateFiniteRange(
      input.cascadeLlmOutputPer1MUSD,
      "cascadeLlmOutputPer1MUSD",
      "Cascade LLM output $/1M",
      0,
      1_000,
    ),
    validateFiniteRange(
      input.cascadeLlmTtftMs,
      "cascadeLlmTtftMs",
      "Cascade LLM TTFT (ms)",
      0,
      30_000,
    ),
    validateFiniteRange(
      input.cascadeTtsRatePerMinUSD,
      "cascadeTtsRatePerMinUSD",
      "Cascade TTS rate ($/min)",
      0,
      10,
    ),
    validateFiniteRange(
      input.cascadeTtsTtfaMs,
      "cascadeTtsTtfaMs",
      "Cascade TTS TTFA (ms)",
      0,
      15_000,
    ),
    validateFiniteRange(
      input.cascadeNetworkOverheadMs,
      "cascadeNetworkOverheadMs",
      "Orchestration overhead (ms)",
      0,
      10_000,
    ),
  ];

  for (const check of checks) {
    if (!check.ok) return check;
  }

  if (
    input.delegationMode !== "RESPONSES" &&
    input.delegationMode !== "CLIENT" &&
    input.delegationMode !== "NONE"
  ) {
    return {
      ok: false,
      error: `Invalid delegationMode "${String(input.delegationMode)}". Use RESPONSES, CLIENT, or NONE.`,
      field: "delegationMode",
    };
  }

  const toolsCheck = validateCustomToolsJson(input.customToolsJson);
  if (!toolsCheck.ok) return toolsCheck;

  const warnings: string[] = [];

  if (input.silenceRatioPct + input.agentSpeechRatioPct > 100) {
    warnings.push(
      `Silence (${input.silenceRatioPct}%) + agent speech (${input.agentSpeechRatioPct}%) exceeds 100%; verify your call-time split.`,
    );
  }

  if (input.delegationMode === "NONE") {
    warnings.push(
      "session.delegation is omitted (NONE). Meta Muse Realtime Voice answers strictly from model weights without live tool calls or web lookup.",
    );
  }

  if (
    input.delegationMode === "RESPONSES" &&
    toolsCheck.tools.length === 0 &&
    !input.includeWebSearch
  ) {
    warnings.push(
      "RESPONSES delegation has no function tools and web_search is off; add a tool or enable web_search.",
    );
  }

  if (input.delegationMode === "CLIENT") {
    warnings.push(
      "CLIENT delegation bills $0 in Meta delegation tokens, but your own backend/agent compute cost is outside this total.",
    );
  }

  if (input.enableDiarization || input.enableVoiceProfile) {
    warnings.push(
      "Inworld diarization and Voice Profile are billed per second as plan-tier add-ons; confirm current account-tier $/hr rates.",
    );
  }

  if (input.includeInputAudio && input.delegationMode === "RESPONSES") {
    warnings.push(
      "responses.include_input_audio forwards the latest user audio turn alongside the transcript; add audio token cost for accurate backend billing.",
    );
  }

  const totalCallMinutesMonth = input.callsPerMonth * input.avgCallMinutes;
  const totalCallHoursMonth = totalCallMinutesMonth / 60;
  const totalTurnsMonth = input.callsPerMonth * input.turnsPerCall;

  // --- Meta Muse Realtime Voice ---
  const museAudioSessionUSD = totalCallMinutesMonth * input.museRatePerMinUSD;
  const delegationRatio = input.delegationTurnsPct / 100;
  const delegationCallsPerMonth =
    input.delegationMode === "NONE" ? 0 : totalTurnsMonth * delegationRatio;

  const delegationInputTokensMonth =
    input.delegationMode === "RESPONSES"
      ? delegationCallsPerMonth * input.delegationInputTokensPerCall
      : 0;
  const delegationOutputTokensMonth =
    input.delegationMode === "RESPONSES"
      ? delegationCallsPerMonth * input.delegationOutputTokensPerCall
      : 0;

  const delegationTokensUSD =
    (delegationInputTokensMonth / 1_000_000) * input.delegationInputPer1MUSD +
    (delegationOutputTokensMonth / 1_000_000) * input.delegationOutputPer1MUSD;

  const museMonthUSD = museAudioSessionUSD + delegationTokensUSD;

  // --- Cascaded Inworld Realtime STT-1.5 ---
  const activeRatio = input.vadGatedStt ? 1 - input.silenceRatioPct / 100 : 1;
  const sttBilledHoursMonth = totalCallHoursMonth * activeRatio;
  const sttSilencePenaltyHoursMonth = input.vadGatedStt
    ? 0
    : totalCallHoursMonth * (input.silenceRatioPct / 100);

  const sttBaseUSD = sttBilledHoursMonth * input.inworldSttRatePerHrUSD;
  const diarizationUSD = input.enableDiarization
    ? sttBilledHoursMonth * input.diarizationRatePerHrUSD
    : 0;
  const voiceProfileUSD = input.enableVoiceProfile
    ? sttBilledHoursMonth * input.voiceProfileRatePerHrUSD
    : 0;
  const sttSubtotalUSD = sttBaseUSD + diarizationUSD + voiceProfileUSD;
  const sttOnlyPerHourUSD =
    totalCallHoursMonth > 0
      ? sttSubtotalUSD / totalCallHoursMonth
      : input.inworldSttRatePerHrUSD +
        (input.enableDiarization ? input.diarizationRatePerHrUSD : 0) +
        (input.enableVoiceProfile ? input.voiceProfileRatePerHrUSD : 0);

  const llmInputTokensMonth = totalTurnsMonth * input.cascadeLlmInputTokensPerTurn;
  const llmOutputTokensMonth = totalTurnsMonth * input.cascadeLlmOutputTokensPerTurn;
  const llmUSD =
    (llmInputTokensMonth / 1_000_000) * input.cascadeLlmInputPer1MUSD +
    (llmOutputTokensMonth / 1_000_000) * input.cascadeLlmOutputPer1MUSD;

  const ttsBilledMinutesMonth = totalCallMinutesMonth * (input.agentSpeechRatioPct / 100);
  const ttsUSD = ttsBilledMinutesMonth * input.cascadeTtsRatePerMinUSD;

  const cascadeMonthUSD = sttSubtotalUSD + llmUSD + ttsUSD;

  // Per-unit helper
  const makeBreakdown = (monthUSD: number, fallbackPerMinUSD: number): CostBreakdown => ({
    perMonthUSD: roundTo(monthUSD, 4),
    perCallUSD: roundTo(
      input.callsPerMonth > 0
        ? monthUSD / input.callsPerMonth
        : fallbackPerMinUSD * input.avgCallMinutes,
      6,
    ),
    perMinuteUSD: roundTo(
      totalCallMinutesMonth > 0 ? monthUSD / totalCallMinutesMonth : fallbackPerMinUSD,
      6,
    ),
    perHourUSD: roundTo(
      totalCallHoursMonth > 0 ? monthUSD / totalCallHoursMonth : fallbackPerMinUSD * 60,
      4,
    ),
  });

  const musePerMinFallback = input.museRatePerMinUSD;
  const cascadePerMinFallback =
    (input.inworldSttRatePerHrUSD +
      (input.enableDiarization ? input.diarizationRatePerHrUSD : 0) +
      (input.enableVoiceProfile ? input.voiceProfileRatePerHrUSD : 0)) /
      60 +
    input.cascadeTtsRatePerMinUSD * (input.agentSpeechRatioPct / 100);

  const museTotal = makeBreakdown(museMonthUSD, musePerMinFallback);
  const cascadeTotal = makeBreakdown(cascadeMonthUSD, cascadePerMinFallback);

  const monthlyDeltaUSD = roundTo(Math.abs(museMonthUSD - cascadeMonthUSD), 4);
  const costWinner: "muse" | "cascade" | "tie" =
    Math.abs(museMonthUSD - cascadeMonthUSD) < 0.005
      ? "tie"
      : museMonthUSD < cascadeMonthUSD
        ? "muse"
        : "cascade";

  const higher = Math.max(museMonthUSD, cascadeMonthUSD);
  const percentDelta = higher > 0 ? roundTo((monthlyDeltaUSD / higher) * 100, 1) : 0;

  // Break-even metrics
  const cascadeLlmTtsBudgetPerMinUSD =
    totalCallMinutesMonth > 0
      ? roundTo((museMonthUSD - sttSubtotalUSD) / totalCallMinutesMonth, 6)
      : roundTo(input.museRatePerMinUSD - cascadePerMinFallback, 6);

  const costPerDelegationCall =
    (input.delegationInputTokensPerCall / 1_000_000) * input.delegationInputPer1MUSD +
    (input.delegationOutputTokensPerCall / 1_000_000) * input.delegationOutputPer1MUSD;

  let museDelegationBreakEvenTurnsPct: number | null = null;
  if (
    input.delegationMode === "RESPONSES" &&
    costPerDelegationCall > 0 &&
    totalTurnsMonth > 0 &&
    cascadeMonthUSD >= museAudioSessionUSD
  ) {
    const neededCalls = (cascadeMonthUSD - museAudioSessionUSD) / costPerDelegationCall;
    const pct = (neededCalls / totalTurnsMonth) * 100;
    if (pct >= 0 && pct <= 100) museDelegationBreakEvenTurnsPct = roundTo(pct, 1);
  }

  const museSilenceMinutesMonth = totalCallMinutesMonth * (input.silenceRatioPct / 100);
  const museSilenceCostMonthUSD = museSilenceMinutesMonth * input.museRatePerMinUSD;

  // Latency budget
  const museSegments: LatencySegment[] = [
    {
      label: "Muse TTFA",
      ms: roundTo(input.museTtfaMs, 0),
      note: "Native speech-to-speech time to first audio",
    },
  ];
  if (input.delegationMode !== "NONE" && input.delegationBlockingWaitMs > 0) {
    museSegments.push({
      label: "Delegation wait",
      ms: roundTo(input.delegationBlockingWaitMs, 0),
      note: "Extra wait when caller blocks on a delegated tool call",
    });
  }
  const museTotalMs = museSegments.reduce((sum, seg) => sum + seg.ms, 0);

  const cascadeSegments: LatencySegment[] = [
    {
      label: "SAVA endpoint",
      ms: roundTo(input.savaEndpointingMs, 0),
      note: "Turn-detection silence confirmation window",
    },
    {
      label: "STT-1.5 TTFS",
      ms: roundTo(input.inworldTtfsMs, 0),
      note: "Time to final transcript segment",
    },
    {
      label: "LLM TTFT",
      ms: roundTo(input.cascadeLlmTtftMs, 0),
      note: "Downstream reasoning model time to first token",
    },
    {
      label: "TTS TTFA",
      ms: roundTo(input.cascadeTtsTtfaMs, 0),
      note: "Voice synthesis time to first audio chunk",
    },
    {
      label: "Orchestration",
      ms: roundTo(input.cascadeNetworkOverheadMs, 0),
      note: "STT -> LLM -> TTS transport hops",
    },
  ];
  const cascadeTotalMs = cascadeSegments.reduce((sum, seg) => sum + seg.ms, 0);

  const fasterStack: "muse" | "cascade" | "tie" =
    museTotalMs === cascadeTotalMs ? "tie" : museTotalMs < cascadeTotalMs ? "muse" : "cascade";

  // session.delegation JSON payload
  const combinedTools = [...toolsCheck.tools];
  if (input.includeWebSearch && !combinedTools.some((tool) => tool.type === "web_search")) {
    combinedTools.push({ type: "web_search" });
  }

  const cleanVoice = input.museVoice.trim() || PUBLISHED_DEFAULTS.defaultVoice;
  const cleanSessionInstructions =
    input.museSessionInstructions.trim() || "You are a concise, helpful real-time voice assistant.";
  const cleanModel = input.delegationModel.trim() || PUBLISHED_DEFAULTS.defaultDelegationModel;
  const cleanDelegationInstructions = input.delegationInstructions.trim();

  const delegationPayload: SessionDelegationPayload = {
    model: "meta/muse-realtime-voice-1.0",
    session: {
      instructions: cleanSessionInstructions,
      voice: cleanVoice,
    },
  };

  if (input.delegationMode === "RESPONSES") {
    delegationPayload.session.delegation = {
      type: "RESPONSES",
      model: cleanModel,
      ...(cleanDelegationInstructions ? { instructions: cleanDelegationInstructions } : {}),
      tools: combinedTools,
      parallel_tool_calls: input.parallelToolCalls,
      max_tool_calls_per_answer: Math.round(input.maxToolCallsPerAnswer),
      responses: {
        include_input_audio: input.includeInputAudio,
      },
    };
  } else if (input.delegationMode === "CLIENT") {
    delegationPayload.session.delegation = {
      type: "CLIENT",
      ...(cleanDelegationInstructions ? { instructions: cleanDelegationInstructions } : {}),
      ...(combinedTools.length > 0 ? { tools: combinedTools } : {}),
    };
  }

  const delegationJson = JSON.stringify(delegationPayload, null, 2);

  const coreData = {
    totalCallMinutesMonth: roundTo(totalCallMinutesMonth, 2),
    totalCallHoursMonth: roundTo(totalCallHoursMonth, 2),
    totalTurnsMonth: Math.round(totalTurnsMonth),
    muse: {
      audioSessionUSD: roundTo(museAudioSessionUSD, 4),
      delegationTokensUSD: roundTo(delegationTokensUSD, 4),
      delegationCallsPerMonth: Math.round(delegationCallsPerMonth),
      delegationInputTokensMonth: Math.round(delegationInputTokensMonth),
      delegationOutputTokensMonth: Math.round(delegationOutputTokensMonth),
      total: museTotal,
    },
    cascade: {
      sttBaseUSD: roundTo(sttBaseUSD, 4),
      diarizationUSD: roundTo(diarizationUSD, 4),
      voiceProfileUSD: roundTo(voiceProfileUSD, 4),
      sttSubtotalUSD: roundTo(sttSubtotalUSD, 4),
      llmInputTokensMonth: Math.round(llmInputTokensMonth),
      llmOutputTokensMonth: Math.round(llmOutputTokensMonth),
      llmUSD: roundTo(llmUSD, 4),
      ttsBilledMinutesMonth: roundTo(ttsBilledMinutesMonth, 2),
      ttsUSD: roundTo(ttsUSD, 4),
      total: cascadeTotal,
      sttOnlyPerHourUSD: roundTo(sttOnlyPerHourUSD, 4),
      sttBilledHoursMonth: roundTo(sttBilledHoursMonth, 2),
    },
    costWinner,
    monthlyDeltaUSD,
    percentDelta,
    breakEven: {
      cascadeLlmTtsBudgetPerMinUSD,
      museDelegationBreakEvenTurnsPct,
      sttSilencePenaltyHoursMonth: roundTo(sttSilencePenaltyHoursMonth, 2),
      museSilenceMinutesMonth: roundTo(museSilenceMinutesMonth, 2),
      museSilenceCostMonthUSD: roundTo(museSilenceCostMonthUSD, 4),
    },
    latency: {
      museTotalMs,
      museSegments,
      cascadeTotalMs,
      cascadeSegments,
      fasterStack,
      deltaMs: Math.abs(museTotalMs - cascadeTotalMs),
    },
    delegationPayload,
    delegationJson,
    warnings,
  };

  const reportText = buildReport(input, coreData);
  const csvText = buildCsv(input, coreData);
  const jsonText = JSON.stringify(
    {
      traffic: {
        callsPerMonth: input.callsPerMonth,
        avgCallMinutes: input.avgCallMinutes,
        turnsPerCall: input.turnsPerCall,
        silenceRatioPct: input.silenceRatioPct,
        agentSpeechRatioPct: input.agentSpeechRatioPct,
        vadGatedStt: input.vadGatedStt,
        totalCallMinutesMonth: coreData.totalCallMinutesMonth,
        totalCallHoursMonth: coreData.totalCallHoursMonth,
      },
      metaMuseRealtimeVoice: coreData.muse,
      cascadedInworldStt15: coreData.cascade,
      summary: {
        costWinner: coreData.costWinner,
        monthlyDeltaUSD: coreData.monthlyDeltaUSD,
        percentDelta: coreData.percentDelta,
        latency: coreData.latency,
        breakEven: coreData.breakEven,
      },
      sessionDelegation: coreData.delegationPayload,
      warnings: coreData.warnings,
    },
    null,
    2,
  );

  return {
    ok: true,
    data: {
      ...coreData,
      reportText,
      csvText,
      jsonText,
    },
  };
}
