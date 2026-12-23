import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { toolDefinition } from "./mcp";

describe("voice-agent-cost-latency-calculator MCP adapter", () => {
  it("declares a valid remote-and-stdio definition", () => {
    expect(
      validateMcpToolDefinition(toolDefinition, "voice-agent-cost-latency-calculator"),
    ).toEqual([]);
    expect(toolDefinition.exposure).toBe("remote-and-stdio");
  });

  it("computes cost, latency, and session.delegation JSON with default arguments", async () => {
    const result = await toolDefinition.execute({});
    expect(result.ok).toBe(true);
    if (result.ok) {
      const parsed = JSON.parse(result.data) as {
        metaMuseRealtimeVoice: { total: { perMonthUSD: number } };
        cascadedInworldStt15: { total: { perMonthUSD: number } };
        summary: { latency: { museTotalMs: number; cascadeTotalMs: number } };
        sessionDelegation: { model: string; session: { delegation: { type: string } } };
      };
      expect(parsed.metaMuseRealtimeVoice.total.perMonthUSD).toBe(941.76);
      expect(parsed.cascadedInworldStt15.total.perMonthUSD).toBe(456.6);
      expect(parsed.summary.latency.museTotalMs).toBe(880);
      expect(parsed.summary.latency.cascadeTotalMs).toBe(828);
      expect(parsed.sessionDelegation.model).toBe("meta/muse-realtime-voice-1.0");
      expect(parsed.sessionDelegation.session.delegation.type).toBe("RESPONSES");
    }
  });

  it("supports CLIENT mode and reports malformed customToolsJson", async () => {
    const client = await toolDefinition.execute({
      delegationMode: "CLIENT",
      enableDiarization: true,
      enableVoiceProfile: true,
    });
    expect(client.ok).toBe(true);
    if (client.ok) {
      const parsed = JSON.parse(client.data) as {
        metaMuseRealtimeVoice: { delegationTokensUSD: number };
        cascadedInworldStt15: { diarizationUSD: number; voiceProfileUSD: number };
      };
      expect(parsed.metaMuseRealtimeVoice.delegationTokensUSD).toBe(0);
      expect(parsed.cascadedInworldStt15.diarizationUSD).toBeGreaterThan(0);
      expect(parsed.cascadedInworldStt15.voiceProfileUSD).toBeGreaterThan(0);
    }

    const bad = await toolDefinition.execute({
      customToolsJson: '[{"type": "invalid", "name": "x"}]',
    });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.field).toBe("customToolsJson");
  });

  it("rejects out-of-range numbers and oversized customToolsJson", async () => {
    const neg = await toolDefinition.execute({ callsPerMonth: -1 });
    expect(neg.ok).toBe(false);
    if (!neg.ok) expect(neg.field).toBe("callsPerMonth");

    const huge = await toolDefinition.execute({
      customToolsJson: "x".repeat(toolDefinition.maxInputBytes + 1),
    });
    expect(huge.ok).toBe(false);
    if (!huge.ok) expect(huge.error).toContain("limit");
  });
});
