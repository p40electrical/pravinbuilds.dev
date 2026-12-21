import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import {
  checkInputBytes,
  fail,
  ok,
  readArguments,
  readBoolean,
  readEnum,
  readInteger,
  readString,
} from "../../lib/mcp-contract.ts";
import {
  calculateVoiceComparison,
  DEFAULT_INPUT,
  type DelegationType,
  MAX_CALL_MINUTES,
  MAX_CALLS_PER_MONTH,
  MAX_CUSTOM_TOOLS_BYTES,
  MAX_TURNS_PER_CALL,
} from "./logic.ts";

const MAX_INPUT_BYTES = 65_536;

function readFiniteNumber(
  args: Record<string, unknown>,
  key: string,
  defaultValue: number,
  min: number,
  max: number,
): { ok: true; value: number } | { ok: false; error: string; field: string } {
  const raw = args[key];
  if (raw === undefined || raw === null) return { ok: true, value: defaultValue };
  if (typeof raw !== "number" || !Number.isFinite(raw)) {
    return { ok: false, error: `"${key}" must be a finite number.`, field: key };
  }
  if (raw < min || raw > max) {
    return { ok: false, error: `"${key}" must be between ${min} and ${max}.`, field: key };
  }
  return { ok: true, value: raw };
}

export const toolDefinition: McpToolDefinition<string> = {
  name: "voice_agent_cost_latency_calculator",
  slug: "voice-agent-cost-latency-calculator",
  description:
    "Compare Meta Muse Realtime Voice ($0.02/min, 880 ms TTFA, delegation tokens) against a cascaded Inworld Realtime STT-1.5 pipeline ($0.10/hr, 58 ms TTFS, SAVA, optional diarization/Voice Profile, LLM, and TTS) on monthly cost, break-even, latency, and a validated session.delegation JSON template.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      callsPerMonth: {
        type: "integer",
        minimum: 0,
        maximum: MAX_CALLS_PER_MONTH,
        default: DEFAULT_INPUT.callsPerMonth,
        description: "Monthly voice sessions.",
      },
      avgCallMinutes: {
        type: "number",
        minimum: 0,
        maximum: MAX_CALL_MINUTES,
        default: DEFAULT_INPUT.avgCallMinutes,
        description: "Average connected duration per call in minutes.",
      },
      turnsPerCall: {
        type: "integer",
        minimum: 0,
        maximum: MAX_TURNS_PER_CALL,
        default: DEFAULT_INPUT.turnsPerCall,
        description: "Average user turns per call.",
      },
      silenceRatioPct: {
        type: "number",
        minimum: 0,
        maximum: 95,
        default: DEFAULT_INPUT.silenceRatioPct,
        description: "Share of call time spent in silence (0-95%).",
      },
      agentSpeechRatioPct: {
        type: "number",
        minimum: 0,
        maximum: 100,
        default: DEFAULT_INPUT.agentSpeechRatioPct,
        description: "Share of call time spent playing agent TTS speech (0-100%).",
      },
      vadGatedStt: {
        type: "boolean",
        default: DEFAULT_INPUT.vadGatedStt,
        description:
          "Exclude silence from billed Inworld STT-1.5 hours when client VAD gates audio.",
      },
      delegationMode: {
        type: "string",
        enum: ["RESPONSES", "CLIENT", "NONE"],
        default: DEFAULT_INPUT.delegationMode,
        description: "Meta Muse session.delegation mode.",
      },
      delegationTurnsPct: {
        type: "number",
        minimum: 0,
        maximum: 100,
        default: DEFAULT_INPUT.delegationTurnsPct,
        description: "Percentage of turns invoking delegation.",
      },
      delegationInputTokensPerCall: {
        type: "number",
        minimum: 0,
        maximum: 500_000,
        default: DEFAULT_INPUT.delegationInputTokensPerCall,
      },
      delegationOutputTokensPerCall: {
        type: "number",
        minimum: 0,
        maximum: 200_000,
        default: DEFAULT_INPUT.delegationOutputTokensPerCall,
      },
      delegationInputPer1MUSD: {
        type: "number",
        minimum: 0,
        maximum: 1_000,
        default: DEFAULT_INPUT.delegationInputPer1MUSD,
      },
      delegationOutputPer1MUSD: {
        type: "number",
        minimum: 0,
        maximum: 1_000,
        default: DEFAULT_INPUT.delegationOutputPer1MUSD,
      },
      delegationModel: {
        type: "string",
        default: DEFAULT_INPUT.delegationModel,
        description: "Backend Muse text model ID for RESPONSES mode.",
      },
      includeInputAudio: {
        type: "boolean",
        default: DEFAULT_INPUT.includeInputAudio,
      },
      includeWebSearch: {
        type: "boolean",
        default: DEFAULT_INPUT.includeWebSearch,
      },
      enableDiarization: {
        type: "boolean",
        default: DEFAULT_INPUT.enableDiarization,
      },
      diarizationRatePerHrUSD: {
        type: "number",
        minimum: 0,
        maximum: 100,
        default: DEFAULT_INPUT.diarizationRatePerHrUSD,
      },
      enableVoiceProfile: {
        type: "boolean",
        default: DEFAULT_INPUT.enableVoiceProfile,
      },
      voiceProfileRatePerHrUSD: {
        type: "number",
        minimum: 0,
        maximum: 100,
        default: DEFAULT_INPUT.voiceProfileRatePerHrUSD,
      },
      savaEndpointingMs: {
        type: "number",
        minimum: 0,
        maximum: 10_000,
        default: DEFAULT_INPUT.savaEndpointingMs,
      },
      cascadeLlmInputTokensPerTurn: {
        type: "number",
        minimum: 0,
        maximum: 500_000,
        default: DEFAULT_INPUT.cascadeLlmInputTokensPerTurn,
      },
      cascadeLlmOutputTokensPerTurn: {
        type: "number",
        minimum: 0,
        maximum: 200_000,
        default: DEFAULT_INPUT.cascadeLlmOutputTokensPerTurn,
      },
      cascadeLlmInputPer1MUSD: {
        type: "number",
        minimum: 0,
        maximum: 1_000,
        default: DEFAULT_INPUT.cascadeLlmInputPer1MUSD,
      },
      cascadeLlmOutputPer1MUSD: {
        type: "number",
        minimum: 0,
        maximum: 1_000,
        default: DEFAULT_INPUT.cascadeLlmOutputPer1MUSD,
      },
      cascadeLlmTtftMs: {
        type: "number",
        minimum: 0,
        maximum: 30_000,
        default: DEFAULT_INPUT.cascadeLlmTtftMs,
      },
      cascadeTtsRatePerMinUSD: {
        type: "number",
        minimum: 0,
        maximum: 10,
        default: DEFAULT_INPUT.cascadeTtsRatePerMinUSD,
      },
      cascadeTtsTtfaMs: {
        type: "number",
        minimum: 0,
        maximum: 15_000,
        default: DEFAULT_INPUT.cascadeTtsTtfaMs,
      },
      cascadeNetworkOverheadMs: {
        type: "number",
        minimum: 0,
        maximum: 10_000,
        default: DEFAULT_INPUT.cascadeNetworkOverheadMs,
      },
      customToolsJson: {
        type: "string",
        default: DEFAULT_INPUT.customToolsJson,
        description: "Optional JSON array of session.delegation tool definitions.",
      },
    },
    required: [],
    additionalProperties: false,
  },
  annotations: {
    title: "Voice Agent Cost & Latency Calculator",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const args = readArguments(input);
    if (!args.ok) return args;

    const customToolsJson = readString(args.args, "customToolsJson", {
      defaultValue: DEFAULT_INPUT.customToolsJson,
    });
    if (!customToolsJson.ok) return customToolsJson;

    const tooLarge = checkInputBytes(
      customToolsJson.value,
      Math.min(MAX_CUSTOM_TOOLS_BYTES, MAX_INPUT_BYTES),
      "customToolsJson",
    );
    if (tooLarge) return tooLarge;

    const callsPerMonth = readInteger(args.args, "callsPerMonth", {
      defaultValue: DEFAULT_INPUT.callsPerMonth,
      min: 0,
      max: MAX_CALLS_PER_MONTH,
    });
    if (!callsPerMonth.ok) return callsPerMonth;

    const avgCallMinutes = readFiniteNumber(
      args.args,
      "avgCallMinutes",
      DEFAULT_INPUT.avgCallMinutes,
      0,
      MAX_CALL_MINUTES,
    );
    if (!avgCallMinutes.ok) return fail(avgCallMinutes.error, { field: avgCallMinutes.field });

    const turnsPerCall = readInteger(args.args, "turnsPerCall", {
      defaultValue: DEFAULT_INPUT.turnsPerCall,
      min: 0,
      max: MAX_TURNS_PER_CALL,
    });
    if (!turnsPerCall.ok) return turnsPerCall;

    const silenceRatioPct = readFiniteNumber(
      args.args,
      "silenceRatioPct",
      DEFAULT_INPUT.silenceRatioPct,
      0,
      95,
    );
    if (!silenceRatioPct.ok) return fail(silenceRatioPct.error, { field: silenceRatioPct.field });

    const agentSpeechRatioPct = readFiniteNumber(
      args.args,
      "agentSpeechRatioPct",
      DEFAULT_INPUT.agentSpeechRatioPct,
      0,
      100,
    );
    if (!agentSpeechRatioPct.ok) {
      return fail(agentSpeechRatioPct.error, { field: agentSpeechRatioPct.field });
    }

    const vadGatedStt = readBoolean(args.args, "vadGatedStt", DEFAULT_INPUT.vadGatedStt);
    if (!vadGatedStt.ok) return vadGatedStt;

    const delegationMode = readEnum<DelegationType>(
      args.args,
      "delegationMode",
      ["RESPONSES", "CLIENT", "NONE"],
      DEFAULT_INPUT.delegationMode,
    );
    if (!delegationMode.ok) return delegationMode;

    const delegationTurnsPct = readFiniteNumber(
      args.args,
      "delegationTurnsPct",
      DEFAULT_INPUT.delegationTurnsPct,
      0,
      100,
    );
    if (!delegationTurnsPct.ok) {
      return fail(delegationTurnsPct.error, { field: delegationTurnsPct.field });
    }

    const delegationInputTokensPerCall = readFiniteNumber(
      args.args,
      "delegationInputTokensPerCall",
      DEFAULT_INPUT.delegationInputTokensPerCall,
      0,
      500_000,
    );
    if (!delegationInputTokensPerCall.ok) {
      return fail(delegationInputTokensPerCall.error, {
        field: delegationInputTokensPerCall.field,
      });
    }

    const delegationOutputTokensPerCall = readFiniteNumber(
      args.args,
      "delegationOutputTokensPerCall",
      DEFAULT_INPUT.delegationOutputTokensPerCall,
      0,
      200_000,
    );
    if (!delegationOutputTokensPerCall.ok) {
      return fail(delegationOutputTokensPerCall.error, {
        field: delegationOutputTokensPerCall.field,
      });
    }

    const delegationInputPer1MUSD = readFiniteNumber(
      args.args,
      "delegationInputPer1MUSD",
      DEFAULT_INPUT.delegationInputPer1MUSD,
      0,
      1_000,
    );
    if (!delegationInputPer1MUSD.ok) {
      return fail(delegationInputPer1MUSD.error, { field: delegationInputPer1MUSD.field });
    }

    const delegationOutputPer1MUSD = readFiniteNumber(
      args.args,
      "delegationOutputPer1MUSD",
      DEFAULT_INPUT.delegationOutputPer1MUSD,
      0,
      1_000,
    );
    if (!delegationOutputPer1MUSD.ok) {
      return fail(delegationOutputPer1MUSD.error, { field: delegationOutputPer1MUSD.field });
    }

    const delegationModel = readString(args.args, "delegationModel", {
      defaultValue: DEFAULT_INPUT.delegationModel,
      maxLength: 120,
    });
    if (!delegationModel.ok) return delegationModel;

    const includeInputAudio = readBoolean(
      args.args,
      "includeInputAudio",
      DEFAULT_INPUT.includeInputAudio,
    );
    if (!includeInputAudio.ok) return includeInputAudio;

    const includeWebSearch = readBoolean(
      args.args,
      "includeWebSearch",
      DEFAULT_INPUT.includeWebSearch,
    );
    if (!includeWebSearch.ok) return includeWebSearch;

    const enableDiarization = readBoolean(
      args.args,
      "enableDiarization",
      DEFAULT_INPUT.enableDiarization,
    );
    if (!enableDiarization.ok) return enableDiarization;

    const diarizationRatePerHrUSD = readFiniteNumber(
      args.args,
      "diarizationRatePerHrUSD",
      DEFAULT_INPUT.diarizationRatePerHrUSD,
      0,
      100,
    );
    if (!diarizationRatePerHrUSD.ok) {
      return fail(diarizationRatePerHrUSD.error, { field: diarizationRatePerHrUSD.field });
    }

    const enableVoiceProfile = readBoolean(
      args.args,
      "enableVoiceProfile",
      DEFAULT_INPUT.enableVoiceProfile,
    );
    if (!enableVoiceProfile.ok) return enableVoiceProfile;

    const voiceProfileRatePerHrUSD = readFiniteNumber(
      args.args,
      "voiceProfileRatePerHrUSD",
      DEFAULT_INPUT.voiceProfileRatePerHrUSD,
      0,
      100,
    );
    if (!voiceProfileRatePerHrUSD.ok) {
      return fail(voiceProfileRatePerHrUSD.error, { field: voiceProfileRatePerHrUSD.field });
    }

    const savaEndpointingMs = readFiniteNumber(
      args.args,
      "savaEndpointingMs",
      DEFAULT_INPUT.savaEndpointingMs,
      0,
      10_000,
    );
    if (!savaEndpointingMs.ok) {
      return fail(savaEndpointingMs.error, { field: savaEndpointingMs.field });
    }

    const cascadeLlmInputTokensPerTurn = readFiniteNumber(
      args.args,
      "cascadeLlmInputTokensPerTurn",
      DEFAULT_INPUT.cascadeLlmInputTokensPerTurn,
      0,
      500_000,
    );
    if (!cascadeLlmInputTokensPerTurn.ok) {
      return fail(cascadeLlmInputTokensPerTurn.error, {
        field: cascadeLlmInputTokensPerTurn.field,
      });
    }

    const cascadeLlmOutputTokensPerTurn = readFiniteNumber(
      args.args,
      "cascadeLlmOutputTokensPerTurn",
      DEFAULT_INPUT.cascadeLlmOutputTokensPerTurn,
      0,
      200_000,
    );
    if (!cascadeLlmOutputTokensPerTurn.ok) {
      return fail(cascadeLlmOutputTokensPerTurn.error, {
        field: cascadeLlmOutputTokensPerTurn.field,
      });
    }

    const cascadeLlmInputPer1MUSD = readFiniteNumber(
      args.args,
      "cascadeLlmInputPer1MUSD",
      DEFAULT_INPUT.cascadeLlmInputPer1MUSD,
      0,
      1_000,
    );
    if (!cascadeLlmInputPer1MUSD.ok) {
      return fail(cascadeLlmInputPer1MUSD.error, { field: cascadeLlmInputPer1MUSD.field });
    }

    const cascadeLlmOutputPer1MUSD = readFiniteNumber(
      args.args,
      "cascadeLlmOutputPer1MUSD",
      DEFAULT_INPUT.cascadeLlmOutputPer1MUSD,
      0,
      1_000,
    );
    if (!cascadeLlmOutputPer1MUSD.ok) {
      return fail(cascadeLlmOutputPer1MUSD.error, { field: cascadeLlmOutputPer1MUSD.field });
    }

    const cascadeLlmTtftMs = readFiniteNumber(
      args.args,
      "cascadeLlmTtftMs",
      DEFAULT_INPUT.cascadeLlmTtftMs,
      0,
      30_000,
    );
    if (!cascadeLlmTtftMs.ok) {
      return fail(cascadeLlmTtftMs.error, { field: cascadeLlmTtftMs.field });
    }

    const cascadeTtsRatePerMinUSD = readFiniteNumber(
      args.args,
      "cascadeTtsRatePerMinUSD",
      DEFAULT_INPUT.cascadeTtsRatePerMinUSD,
      0,
      10,
    );
    if (!cascadeTtsRatePerMinUSD.ok) {
      return fail(cascadeTtsRatePerMinUSD.error, { field: cascadeTtsRatePerMinUSD.field });
    }

    const cascadeTtsTtfaMs = readFiniteNumber(
      args.args,
      "cascadeTtsTtfaMs",
      DEFAULT_INPUT.cascadeTtsTtfaMs,
      0,
      15_000,
    );
    if (!cascadeTtsTtfaMs.ok) {
      return fail(cascadeTtsTtfaMs.error, { field: cascadeTtsTtfaMs.field });
    }

    const cascadeNetworkOverheadMs = readFiniteNumber(
      args.args,
      "cascadeNetworkOverheadMs",
      DEFAULT_INPUT.cascadeNetworkOverheadMs,
      0,
      10_000,
    );
    if (!cascadeNetworkOverheadMs.ok) {
      return fail(cascadeNetworkOverheadMs.error, { field: cascadeNetworkOverheadMs.field });
    }

    const result = calculateVoiceComparison({
      ...DEFAULT_INPUT,
      callsPerMonth: callsPerMonth.value,
      avgCallMinutes: avgCallMinutes.value,
      turnsPerCall: turnsPerCall.value,
      silenceRatioPct: silenceRatioPct.value,
      agentSpeechRatioPct: agentSpeechRatioPct.value,
      vadGatedStt: vadGatedStt.value,
      delegationMode: delegationMode.value,
      delegationTurnsPct: delegationTurnsPct.value,
      delegationInputTokensPerCall: delegationInputTokensPerCall.value,
      delegationOutputTokensPerCall: delegationOutputTokensPerCall.value,
      delegationInputPer1MUSD: delegationInputPer1MUSD.value,
      delegationOutputPer1MUSD: delegationOutputPer1MUSD.value,
      delegationModel: delegationModel.value,
      includeInputAudio: includeInputAudio.value,
      includeWebSearch: includeWebSearch.value,
      enableDiarization: enableDiarization.value,
      diarizationRatePerHrUSD: diarizationRatePerHrUSD.value,
      enableVoiceProfile: enableVoiceProfile.value,
      voiceProfileRatePerHrUSD: voiceProfileRatePerHrUSD.value,
      savaEndpointingMs: savaEndpointingMs.value,
      cascadeLlmInputTokensPerTurn: cascadeLlmInputTokensPerTurn.value,
      cascadeLlmOutputTokensPerTurn: cascadeLlmOutputTokensPerTurn.value,
      cascadeLlmInputPer1MUSD: cascadeLlmInputPer1MUSD.value,
      cascadeLlmOutputPer1MUSD: cascadeLlmOutputPer1MUSD.value,
      cascadeLlmTtftMs: cascadeLlmTtftMs.value,
      cascadeTtsRatePerMinUSD: cascadeTtsRatePerMinUSD.value,
      cascadeTtsTtfaMs: cascadeTtsTtfaMs.value,
      cascadeNetworkOverheadMs: cascadeNetworkOverheadMs.value,
      customToolsJson: customToolsJson.value,
    });

    if (!result.ok) {
      return fail(result.error, {
        field: result.field,
        line: result.line,
        column: result.column,
      });
    }

    return ok(result.data.jsonText, {
      costWinner: result.data.costWinner,
      museMonthUSD: result.data.muse.total.perMonthUSD,
      cascadeMonthUSD: result.data.cascade.total.perMonthUSD,
      museTotalMs: result.data.latency.museTotalMs,
      cascadeTotalMs: result.data.latency.cascadeTotalMs,
    });
  },
};
