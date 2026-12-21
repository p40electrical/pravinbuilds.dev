import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { toolDefinition } from "./mcp";

describe("post-quantum-godebug-builder MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "post-quantum-godebug-builder")).toEqual([]);
  });

  it("generates the default policy and CPU estimate", async () => {
    const result = await toolDefinition.execute({});

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const payload = JSON.parse(result.data);
    expect(payload.ok).toBe(true);
    expect(payload.settings).toMatchObject({
      goVersion: "go1.27.5",
      tlsKex: "all",
      tlsAuth: "all",
      tlsDemote256ecc: "1",
      fips140: "off",
      sshKeyExchanges: "default",
      sshHostKeyAlgorithms: "default",
      goModVersion: "1.27",
    });
    expect(payload.godedebug.settings).toEqual([]);
    expect(payload.godedebug.envLine).toContain("No GODEBUG override needed");
    expect(payload.fipsCommand).toContain("GOFIPS140=off");
    expect(payload.sshConfig).toContain("ssh.ClientConfig{");
    expect(payload.sshConfig).not.toContain("KeyExchanges:");
    expect(payload.cpuEstimate.policy).toBe("default");
    expect(payload.cpuEstimate.weightedDeltaLowPct).toBeCloseTo(80.2, 6);
    expect(payload.cpuEstimate.weightedDeltaHighPct).toBeCloseTo(107, 6);
    expect(payload.cpuEstimate.extraCpuSecondsPerDayLow).toBeCloseTo(401, 6);
    expect(payload.cpuEstimate.extraCpuSecondsPerDayHigh).toBeCloseTo(535, 6);
    expect(payload.warnings).toEqual([]);
    expect(payload.infos.length).toBeGreaterThan(0);
    expect(payload.report).toContain("=== 1. GODEBUG overrides ===");
    expect(result.stats).toMatchObject({
      godebugSettings: 0,
      preset: "default",
      policy: "default",
      weightedDeltaLowPct: 80.2,
      extraCpuSecondsPerDayLow: 401,
    });
  });

  it("applies presets with explicit overrides and returns structured sections", async () => {
    const result = await toolDefinition.execute({
      preset: "compat",
      tlsAuth: "all",
      baselineMs: 1,
      handshakesPerDay: 500_000,
      pqSharePct: 0,
      tls13SharePct: 0,
      tls12SharePct: 100,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const payload = JSON.parse(result.data);
    expect(payload.godedebug.envLine).toBe(
      "GODEBUG=tlskex=no256ecc,tlsdemote256ecc=0 ./your-binary",
    );
    expect(payload.godedebug.goModBlock).toContain("\ttlskex=no256ecc");
    expect(payload.godedebug.goDebugDirectives).toContain("//go:debug tlsdemote256ecc=0");
    expect(payload.cpuEstimate.policy).toBe("compat");
    expect(payload.cpuEstimate.published).toBe(false);
    expect(payload.cpuEstimate.weightedDeltaLowPct).toBeNull();
    expect(payload.cpuEstimate.defaultExtraCpuSecondsPerDayLow).toBeCloseTo(645, 6);
    expect(payload.cpuEstimate.defaultExtraCpuSecondsPerDayHigh).toBeCloseTo(875, 6);
    expect(payload.report).toContain("not published by the Go team");
    expect(result.stats).toMatchObject({ policy: "compat", weightedDeltaLowPct: null });
  });

  it("returns FIPS builds, explicit SSH lists, and pq-only estimates", async () => {
    const result = await toolDefinition.execute({
      preset: "fips",
      tlsKex: "pq",
      tlsAuth: "no256ecc",
      sshKeyExchanges: "explicit_fallback",
      sshHostKeyAlgorithms: "prefer_mldsa",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const payload = JSON.parse(result.data);
    expect(payload.godedebug.envLine).toBe("GODEBUG=tlskex=pq,tlsauth=no256ecc ./your-binary");
    expect(payload.fipsCommand).toContain("GOFIPS140=v1.26.0 go build ./...");
    expect(payload.sshConfig).toContain('"ssh-mldsa44-ed25519",');
    expect(payload.sshConfig).toContain("ssh.KeyExchangeMLKEM768X25519,");
    expect(payload.sshConfig).toContain("ssh.KeyExchangeECDHP384,");
    expect(payload.cpuEstimate.policy).toBe("pq_only");
    expect(payload.cpuEstimate.completedDeltaLowPct).toBe(26);
    expect(payload.cpuEstimate.failingSharePct).toBeCloseTo(60, 6);
    expect(payload.cpuEstimate.extraCpuSecondsPerDayLow).toBeCloseTo(52, 6);
    expect(payload.warnings.map((issue: { code: string }) => issue.code)).toContain(
      "ssh_explicit_keyexchanges",
    );
    expect(result.stats).toMatchObject({ policy: "pq_only", godebugSettings: 2 });
  });

  it("rejects incompatible tlsauth=pq and ML-DSA host key combinations", async () => {
    const go126 = await toolDefinition.execute({ tlsAuth: "pq", goVersion: "go1.26.12" });
    expect(go126.ok).toBe(false);
    if (!go126.ok) {
      expect(go126.field).toBe("tlsAuth");
      expect(go126.code).toBe("tlsauth_pq_go126");
      expect(go126.error).toContain("panics at startup");
    }

    const certified = await toolDefinition.execute({
      tlsAuth: "pq",
      goVersion: "go1.27.5",
      fips140: "certified",
    });
    expect(certified.ok).toBe(false);
    if (!certified.ok) {
      expect(certified.field).toBe("tlsAuth");
      expect(certified.code).toBe("tlsauth_pq_fips_v1_0_0");
    }

    const sshHostKey = await toolDefinition.execute({
      goVersion: "go1.26.12",
      sshHostKeyAlgorithms: "prefer_mldsa",
    });
    expect(sshHostKey.ok).toBe(false);
    if (!sshHostKey.ok) {
      expect(sshHostKey.field).toBe("sshHostKeyAlgorithms");
      expect(sshHostKey.code).toBe("ssh_mldsa_needs_go127");
    }

    const goMod = await toolDefinition.execute({
      goVersion: "go1.27.5",
      sshHostKeyAlgorithms: "default",
      goModVersion: "go1.27",
    });
    expect(goMod.ok).toBe(false);
    if (!goMod.ok) expect(goMod.field).toBe("goModVersion");
  });

  it("rejects malformed arguments, bad enums, and empty server mixes", async () => {
    const baseline = await toolDefinition.execute({ baselineMs: "fast" });
    expect(baseline.ok).toBe(false);
    if (!baseline.ok) expect(baseline.field).toBe("baselineMs");

    const fractional = await toolDefinition.execute({ handshakesPerDay: 1.5 });
    expect(fractional.ok).toBe(false);
    if (!fractional.ok) expect(fractional.field).toBe("handshakesPerDay");

    const outOfRange = await toolDefinition.execute({ pqSharePct: 101 });
    expect(outOfRange.ok).toBe(false);
    if (!outOfRange.ok) expect(outOfRange.field).toBe("pqSharePct");

    const emptyMix = await toolDefinition.execute({
      pqSharePct: 0,
      tls13SharePct: 0,
      tls12SharePct: 0,
    });
    expect(emptyMix.ok).toBe(false);
    if (!emptyMix.ok) {
      expect(emptyMix.code).toBe("empty_server_mix");
      expect(emptyMix.error).toContain("more than 0%");
    }

    const badEnum = await toolDefinition.execute({ tlsDemote256ecc: "2" });
    expect(badEnum.ok).toBe(false);
    if (!badEnum.ok) expect(badEnum.field).toBe("tlsDemote256ecc");

    const badPreset = await toolDefinition.execute({ preset: "bogus" });
    expect(badPreset.ok).toBe(false);
    if (!badPreset.ok) expect(badPreset.field).toBe("preset");

    const longVersion = await toolDefinition.execute({ goModVersion: "x".repeat(21) });
    expect(longVersion.ok).toBe(false);
    if (!longVersion.ok) expect(longVersion.field).toBe("goModVersion");

    const notObject = await toolDefinition.execute("nope");
    expect(notObject.ok).toBe(false);
  });

  it("accepts boundary estimator inputs and uneven mixes", async () => {
    const result = await toolDefinition.execute({
      preset: "default",
      baselineMs: 0.001,
      handshakesPerDay: 1_000_000_000_000,
      pqSharePct: 100,
      tls13SharePct: 0,
      tls12SharePct: 0,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const payload = JSON.parse(result.data);
    expect(payload.cpuEstimate.baselineCpuSecondsPerDay).toBe(1_000_000);
    expect(payload.cpuEstimate.extraCpuSecondsPerDayLow).toBeCloseTo(260_000, 6);
    expect(payload.cpuEstimate.extraCpuSecondsPerDayHigh).toBeCloseTo(330_000, 6);
    expect(payload.report).not.toContain("Infinity");
    expect(payload.report).not.toContain("NaN");

    const uneven = await toolDefinition.execute({
      pqSharePct: 30,
      tls13SharePct: 30,
      tls12SharePct: 10,
    });
    expect(uneven.ok).toBe(true);
    if (!uneven.ok) return;
    const unevenPayload = JSON.parse(uneven.data);
    expect(unevenPayload.cpuEstimate.normalized).toBe(true);
    expect(unevenPayload.warnings.map((issue: { code: string }) => issue.code)).toContain(
      "mix_normalized",
    );

    const oldGoMod = await toolDefinition.execute({ goModVersion: "1.23" });
    expect(oldGoMod.ok).toBe(true);
    if (!oldGoMod.ok) return;
    const oldPayload = JSON.parse(oldGoMod.data);
    expect(oldPayload.warnings.map((issue: { code: string }) => issue.code)).toContain(
      "go_mod_older_than_1_24",
    );
    expect(oldPayload.settings.goModVersion).toBe("1.23");
  });
});
