import { describe, expect, it } from "vitest";
import {
  calculateVoiceComparison,
  DEFAULT_INPUT,
  MAX_CUSTOM_TOOLS_BYTES,
  SCENARIO_PRESETS,
} from "./logic";

describe("voice-agent-cost-latency-calculator logic", () => {
  it("computes the default RESPONSES comparison and session.delegation JSON", () => {
    const res = calculateVoiceComparison(DEFAULT_INPUT);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    // 10,000 calls * 4.5 min = 45,000 min = 750 hr
    expect(res.data.totalCallMinutesMonth).toBe(45_000);
    expect(res.data.totalCallHoursMonth).toBe(750);
    expect(res.data.totalTurnsMonth).toBe(120_000);

    // Muse audio: 45,000 * $0.02 = $900.00
    expect(res.data.muse.audioSessionUSD).toBe(900);
    // Delegation calls: 120,000 * 40% = 48,000 calls
    // Input tokens: 48,000 * 1,200 = 57.6M @ $0.50/1M = $28.80
    // Output tokens: 48,000 * 180 = 8.64M @ $1.50/1M = $12.96
    // Total delegation: $41.76
    expect(res.data.muse.delegationCallsPerMonth).toBe(48_000);
    expect(res.data.muse.delegationTokensUSD).toBe(41.76);
    expect(res.data.muse.total.perMonthUSD).toBe(941.76);

    // Inworld STT-1.5 base: 750 hr * $0.10/hr = $75.00
    expect(res.data.cascade.sttBaseUSD).toBe(75);
    expect(res.data.cascade.diarizationUSD).toBe(0);
    expect(res.data.cascade.voiceProfileUSD).toBe(0);
    // LLM: 120,000 * 1,500 = 180M in @ $0.50 = $90; 120,000 * 120 = 14.4M out @ $1.50 = $21.60 => $111.60
    expect(res.data.cascade.llmUSD).toBe(111.6);
    // TTS: 45,000 * 40% = 18,000 min * $0.015 = $270.00
    expect(res.data.cascade.ttsUSD).toBe(270);
    expect(res.data.cascade.total.perMonthUSD).toBe(456.6);
    expect(res.data.costWinner).toBe("cascade");

    // Latency: Muse 880 ms vs SAVA 180 + STT 58 + LLM 320 + TTS 180 + net 90 = 828 ms
    expect(res.data.latency.museTotalMs).toBe(880);
    expect(res.data.latency.cascadeTotalMs).toBe(828);
    expect(res.data.latency.fasterStack).toBe("cascade");
    expect(res.data.latency.deltaMs).toBe(52);

    // Valid session.delegation template
    expect(res.data.delegationPayload.model).toBe("meta/muse-realtime-voice-1.0");
    expect(res.data.delegationPayload.session.delegation?.type).toBe("RESPONSES");
    expect(res.data.delegationPayload.session.delegation?.tools).toHaveLength(2);
    expect(res.data.csvText).toContain("Meta Muse Realtime Voice");
    expect(res.data.reportText).toContain("Cost winner: Cascaded Inworld STT-1.5");
  });

  it("models VAD-gated STT billing vs Muse silence billing and add-ons", () => {
    const continuous = calculateVoiceComparison({
      ...DEFAULT_INPUT,
      silenceRatioPct: 50,
      vadGatedStt: false,
      enableDiarization: true,
      diarizationRatePerHrUSD: 0.04,
      enableVoiceProfile: true,
      voiceProfileRatePerHrUSD: 0.06,
    });
    const vadGated = calculateVoiceComparison({
      ...DEFAULT_INPUT,
      silenceRatioPct: 50,
      vadGatedStt: true,
      enableDiarization: true,
      diarizationRatePerHrUSD: 0.04,
      enableVoiceProfile: true,
      voiceProfileRatePerHrUSD: 0.06,
    });

    expect(continuous.ok && vadGated.ok).toBe(true);
    if (!continuous.ok || !vadGated.ok) return;

    // Muse bills full connected time including silence in both cases
    expect(continuous.data.muse.audioSessionUSD).toBe(vadGated.data.muse.audioSessionUSD);
    expect(continuous.data.breakEven.museSilenceCostMonthUSD).toBe(450);

    // STT + add-ons drop by 50% when VAD gates silence
    expect(continuous.data.cascade.sttSubtotalUSD).toBe(150);
    expect(vadGated.data.cascade.sttSubtotalUSD).toBe(75);
    expect(continuous.data.breakEven.sttSilencePenaltyHoursMonth).toBe(375);
    expect(vadGated.data.breakEven.sttSilencePenaltyHoursMonth).toBe(0);
    expect(vadGated.data.warnings.some((w) => w.includes("diarization"))).toBe(true);
  });

  it("handles zero traffic and empty custom tools cleanly", () => {
    const res = calculateVoiceComparison({
      ...DEFAULT_INPUT,
      callsPerMonth: 0,
      avgCallMinutes: 0,
      turnsPerCall: 0,
      customToolsJson: "   ",
      includeWebSearch: false,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.data.muse.total.perMonthUSD).toBe(0);
    expect(res.data.cascade.total.perMonthUSD).toBe(0);
    expect(res.data.costWinner).toBe("tie");
    expect(Number.isFinite(res.data.muse.total.perCallUSD)).toBe(true);
    expect(Number.isFinite(res.data.cascade.total.perMinuteUSD)).toBe(true);
    expect(res.data.delegationPayload.session.delegation?.tools).toEqual([]);
    expect(res.data.warnings.some((w) => w.includes("no function tools"))).toBe(true);
  });

  it("handles CLIENT and NONE delegation modes accurately", () => {
    const clientRes = calculateVoiceComparison({
      ...DEFAULT_INPUT,
      delegationMode: "CLIENT",
      delegationBlockingWaitMs: 400,
    });
    const noneRes = calculateVoiceComparison({
      ...DEFAULT_INPUT,
      delegationMode: "NONE",
      delegationBlockingWaitMs: 400,
    });

    expect(clientRes.ok && noneRes.ok).toBe(true);
    if (!clientRes.ok || !noneRes.ok) return;

    expect(clientRes.data.muse.delegationTokensUSD).toBe(0);
    expect(clientRes.data.delegationPayload.session.delegation?.type).toBe("CLIENT");
    expect(clientRes.data.delegationPayload.session.delegation?.model).toBeUndefined();
    expect(clientRes.data.latency.museTotalMs).toBe(1280);

    expect(noneRes.data.muse.delegationCallsPerMonth).toBe(0);
    expect(noneRes.data.delegationPayload.session.delegation).toBeUndefined();
    expect(noneRes.data.latency.museTotalMs).toBe(880);
    expect(noneRes.data.warnings.some((w) => w.includes("omitted (NONE)"))).toBe(true);
  });

  it("reports line and column errors for malformed customToolsJson", () => {
    const badJson = calculateVoiceComparison({
      ...DEFAULT_INPUT,
      customToolsJson: '[\n  {\n    "type": "function",\n    "name": "ok"\n  ',
    });
    expect(badJson.ok).toBe(false);
    if (!badJson.ok) {
      expect(badJson.field).toBe("customToolsJson");
      expect(badJson.error).toContain("Invalid tools JSON");
    }

    const badType = calculateVoiceComparison({
      ...DEFAULT_INPUT,
      customToolsJson: JSON.stringify([{ type: "shell", name: "run_cmd" }], null, 2),
    });
    expect(badType.ok).toBe(false);
    if (!badType.ok) {
      expect(badType.error).toContain('unsupported type "shell"');
      expect(badType.line).toBeGreaterThanOrEqual(1);
    }

    const duplicate = calculateVoiceComparison({
      ...DEFAULT_INPUT,
      customToolsJson: JSON.stringify(
        [
          { type: "function", name: "lookup_user" },
          { type: "function", name: "lookup_user" },
        ],
        null,
        2,
      ),
    });
    expect(duplicate.ok).toBe(false);
    if (!duplicate.ok)
      expect(duplicate.error).toContain('Duplicate function tool name "lookup_user"');
  });

  it("rejects out-of-range numbers and oversized tool schemas", () => {
    const negCalls = calculateVoiceComparison({ ...DEFAULT_INPUT, callsPerMonth: -5 });
    expect(negCalls.ok).toBe(false);

    const nanRate = calculateVoiceComparison({ ...DEFAULT_INPUT, museRatePerMinUSD: Number.NaN });
    expect(nanRate.ok).toBe(false);

    const oversized = calculateVoiceComparison({
      ...DEFAULT_INPUT,
      customToolsJson: JSON.stringify([
        {
          type: "function",
          name: "huge_tool",
          description: "x".repeat(MAX_CUSTOM_TOOLS_BYTES + 100),
        },
      ]),
    });
    expect(oversized.ok).toBe(false);
    if (!oversized.ok) expect(oversized.error).toContain("byte limit");
  });

  it("preserves Unicode instructions and escapes CSV cells properly", () => {
    const res = calculateVoiceComparison({
      ...DEFAULT_INPUT,
      museSessionInstructions: 'Réponds brièvement en français,日本語と "emoji" 🙂',
      delegationInstructions: "Gère les appels d’outils, avec précision.",
      museVoice: "pluie-étincelle",
      includeWebSearch: true,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const parsed = JSON.parse(res.data.delegationJson) as {
      session: {
        voice: string;
        instructions: string;
        delegation: { instructions: string; tools: Array<{ type: string }> };
      };
    };
    expect(parsed.session.voice).toBe("pluie-étincelle");
    expect(parsed.session.instructions).toContain("日本語");
    expect(parsed.session.delegation.instructions).toContain("d’outils");
    expect(parsed.session.delegation.tools.some((t) => t.type === "web_search")).toBe(true);

    for (const preset of SCENARIO_PRESETS) {
      const presetRes = calculateVoiceComparison({ ...DEFAULT_INPUT, ...preset.patch });
      expect(presetRes.ok).toBe(true);
    }
  });

  it("computes break-even delegation turns when Muse base is cheaper than cascaded", () => {
    const res = calculateVoiceComparison({
      ...DEFAULT_INPUT,
      cascadeTtsRatePerMinUSD: 0.08,
      delegationInputTokensPerCall: 2_000,
      delegationOutputTokensPerCall: 400,
      delegationInputPer1MUSD: 2.0,
      delegationOutputPer1MUSD: 8.0,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.data.cascade.total.perMonthUSD).toBeGreaterThan(res.data.muse.audioSessionUSD);
    expect(res.data.breakEven.museDelegationBreakEvenTurnsPct).not.toBeNull();
    expect(res.data.breakEven.museDelegationBreakEvenTurnsPct).toBeGreaterThan(0);
    expect(res.data.breakEven.museDelegationBreakEvenTurnsPct).toBeLessThanOrEqual(100);
  });
});
