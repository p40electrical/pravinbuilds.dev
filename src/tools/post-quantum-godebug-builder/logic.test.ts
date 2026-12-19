import { describe, expect, it } from "vitest";
import {
  applyPreset,
  type BuilderConfig,
  estimateCpuDelta,
  formatCpuStat,
  formatEstimatorRowDelta,
  formatEstimatorRowExtra,
  formatExtraCpuStat,
  generateBundle,
  MAX_HANDSHAKES_PER_DAY,
  PRESETS,
  SAMPLE_CONFIG,
} from "./logic";

describe("post-quantum-godebug-builder logic", () => {
  it("generates the Go defaults, build command, SSH snippet, and weighted CPU estimate", () => {
    const result = generateBundle(applyPreset("default"));

    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(result.godedebugSettings).toEqual([]);
    expect(result.envLine).toContain("No GODEBUG override needed");
    expect(result.godedebugText).toContain("No GODEBUG override needed");
    expect(result.godedebugText).toContain("no godebug block needed");
    expect(result.fipsText).toContain("GOFIPS140=off");
    expect(result.fipsText).toContain("go build ./...");
    expect(result.sshText).toContain("ssh.ClientConfig{");
    expect(result.sshText).not.toContain("Config: ssh.Config{");
    expect(result.sshText).toContain("HostKeyAlgorithms: left unset");

    expect(result.policy).toBe("default");
    const estimator = result.estimator;
    expect(estimator).not.toBeNull();
    expect(estimator?.baselineCpuSecondsPerDay).toBe(500);
    expect(estimator?.weightedDeltaLowPct).toBeCloseTo(80.2, 6);
    expect(estimator?.weightedDeltaHighPct).toBeCloseTo(107, 6);
    expect(estimator?.extraCpuSecondsPerDayLow).toBeCloseTo(401, 6);
    expect(estimator?.extraCpuSecondsPerDayHigh).toBeCloseTo(535, 6);
    expect(estimator?.extraCpuCoresLow).toBeCloseTo(401 / 86_400, 8);
    expect(estimator?.failingSharePct).toBe(0);
    expect(estimator?.published).toBe(true);
    expect(estimator?.rows.map((row) => row.status)).toEqual([
      "estimated",
      "estimated",
      "estimated",
    ]);
    expect(estimator?.rows[0]?.extraCpuSecondsPerDayLow).toBeCloseTo(52, 6);
    expect(estimator?.rows[1]?.extraCpuSecondsPerDayHigh).toBeCloseTo(294, 6);
    expect(estimator?.rows[2]?.extraCpuSecondsPerDayLow).toBeCloseTo(129, 6);
    expect(formatCpuStat(estimator)).toBe("+80.2% to +107%");
    expect(formatExtraCpuStat(estimator)).toBe("401–535 s");
    expect(formatEstimatorRowDelta(estimator?.rows[0] ?? ({} as never))).toBe("+26%–33%");
    expect(formatEstimatorRowExtra(estimator?.rows[0] ?? ({} as never))).toBe("52–66 s");

    expect(result.report).toContain("=== 1. GODEBUG overrides ===");
    expect(result.report).toContain("=== 2. GOFIPS140 build command ===");
    expect(result.report).toContain("=== 3. ssh.Config policy");
    expect(result.report).toContain("=== 4. Handshake CPU-delta estimate ===");
    expect(result.report).toContain("=== 5. Checks and notes");
    expect(result.report).toContain("=== 6. Verification commands ===");
    expect(result.report).toContain("go list -f '{{.DefaultGODEBUG}}' .");
    expect(result.stats.lines).toBe(result.report.split("\n").length);
    expect(result.stats.chars).toBe(result.report.length);
  });

  it("emits GODEBUG environment, go.mod, and //go:debug output for compatible settings", () => {
    const compat = generateBundle(applyPreset("compat"));

    expect(compat.ok).toBe(true);
    expect(compat.warnings).toEqual([]);
    expect(compat.godedebugSettings).toEqual([
      { key: "tlskex", value: "no256ecc" },
      { key: "tlsdemote256ecc", value: "0" },
    ]);
    expect(compat.envLine).toBe("GODEBUG=tlskex=no256ecc,tlsdemote256ecc=0 ./your-binary");
    expect(compat.goModBlock).toBe("godebug (\n\ttlskex=no256ecc\n\ttlsdemote256ecc=0\n)");
    expect(compat.goDebugDirectives).toBe(
      "//go:debug tlskex=no256ecc\n//go:debug tlsdemote256ecc=0",
    );
    expect(compat.godedebugText).toContain("# 1. Environment override");
    expect(compat.godedebugText).toContain(compat.goModBlock);
    expect(compat.godedebugText).toContain(compat.goDebugDirectives);

    expect(compat.policy).toBe("compat");
    expect(compat.estimator?.published).toBe(false);
    expect(compat.estimator?.weightedDeltaLowPct).toBeNull();
    expect(compat.estimator?.extraCpuSecondsPerDayLow).toBeNull();
    expect(compat.estimator?.rows.map((row) => row.status)).toEqual([
      "unquantified",
      "unquantified",
      "unquantified",
    ]);
    expect(compat.estimator?.defaultWeightedLowPct).toBeCloseTo(80.2, 6);
    expect(compat.estimator?.defaultWeightedHighPct).toBeCloseTo(107, 6);
    expect(formatCpuStat(compat.estimator)).toBe("Not published");
    expect(formatExtraCpuStat(compat.estimator)).toBe("—");
    expect(formatEstimatorRowDelta(compat.estimator?.rows[0] ?? ({} as never))).toContain(
      "not measured",
    );
    expect(formatEstimatorRowExtra(compat.estimator?.rows[0] ?? ({} as never))).toBe("—");
    expect(compat.estimatorText).toContain("not published by the Go team");
    expect(compat.estimatorText).toContain("Default-policy comparison");
    expect(compat.report).toContain("not published by the Go team");

    const demoteOnly = generateBundle({ ...applyPreset("default"), tlsDemote256: "0" });
    expect(demoteOnly.ok).toBe(true);
    expect(demoteOnly.warnings.map((issue) => issue.code)).toContain("demote_without_no256ecc");
    expect(demoteOnly.envLine).toBe("GODEBUG=tlsdemote256ecc=0 ./your-binary");

    const pqWithDemote = generateBundle({ ...applyPreset("strict_pq"), tlsDemote256: "0" });
    expect(pqWithDemote.ok).toBe(true);
    expect(pqWithDemote.warnings.map((issue) => issue.code)).toContain("pq_with_demote");
    expect(pqWithDemote.godedebugSettings).toEqual([
      { key: "tlskex", value: "pq" },
      { key: "tlsauth", value: "no256ecc" },
      { key: "tlsdemote256ecc", value: "0" },
    ]);
  });

  it("enforces tlsauth=pq availability across Go 1.26.12 and FIPS modules", () => {
    const valid = generateBundle({
      ...applyPreset("default"),
      goVersion: "go1.27.5",
      tlsAuth: "pq",
      fips: "v1.26.0",
    });
    expect(valid.ok).toBe(true);
    expect(valid.errors).toEqual([]);
    expect(valid.envLine).toBe("GODEBUG=tlsauth=pq ./your-binary");
    expect(valid.fipsText).toContain("GOFIPS140=v1.26.0 go build ./...");
    expect(valid.warnings.map((issue) => issue.code)).toContain("tlsauth_pq_chain");
    expect(valid.estimator?.policy).toBe("default");

    const go126 = generateBundle({
      ...applyPreset("default"),
      goVersion: "go1.26.12",
      tlsAuth: "pq",
    });
    expect(go126.ok).toBe(false);
    expect(go126.errors).toEqual([
      expect.objectContaining({
        code: "tlsauth_pq_go126",
        field: "tlsAuth",
        severity: "error",
      }),
    ]);
    expect(go126.report).toContain("Errors (1)");

    for (const fips of ["v1.0.0", "certified"] as const) {
      const blocked = generateBundle({
        ...applyPreset("default"),
        goVersion: "go1.27.5",
        tlsAuth: "pq",
        fips,
      });
      expect(blocked.ok).toBe(false);
      expect(blocked.errors.map((issue) => issue.code)).toContain("tlsauth_pq_fips_v1_0_0");
      expect(blocked.errors[0]?.field).toBe("tlsAuth");
    }

    const bothBlocked = generateBundle({
      ...applyPreset("default"),
      goVersion: "go1.26.12",
      tlsAuth: "pq",
      fips: "certified",
    });
    expect(bothBlocked.errors.map((issue) => issue.code)).toEqual([
      "tlsauth_pq_go126",
      "tlsauth_pq_fips_v1_0_0",
    ]);

    const latest = generateBundle({
      ...applyPreset("default"),
      goVersion: "go1.27.5",
      tlsAuth: "pq",
      fips: "latest",
    });
    expect(latest.ok).toBe(true);
    expect(latest.fipsText).toContain("GOFIPS140=latest go build ./...");
    expect(latest.warnings.map((issue) => issue.code)).toContain("fips_latest");

    const no256 = generateBundle({ ...applyPreset("strict_pq") });
    expect(no256.ok).toBe(true);
    expect(no256.warnings.map((issue) => issue.code)).toContain("ssh_mldsa_hostkey");
    expect(no256.estimator?.policy).toBe("pq_only");
    expect(no256.estimator?.weightedDeltaLowPct).toBeCloseTo(10.4, 6);
    expect(no256.estimator?.weightedDeltaHighPct).toBeCloseTo(13.2, 6);
    expect(no256.estimator?.completedDeltaLowPct).toBe(26);
    expect(no256.estimator?.completedDeltaHighPct).toBe(33);
    expect(no256.estimator?.extraCpuSecondsPerDayLow).toBeCloseTo(52, 6);
    expect(no256.estimator?.failingSharePct).toBeCloseTo(60, 6);
    expect(formatCpuStat(no256.estimator)).toBe("+26% to +33%");
    expect(no256.estimatorText).toContain("Connections that fail: 60%");
    expect(formatEstimatorRowDelta(no256.estimator?.rows[1] ?? ({} as never))).toBe(
      "Fails (no fallback)",
    );
  });

  it("generates FIPS build commands and reports module trade-offs", () => {
    const fips = generateBundle(applyPreset("fips"));
    expect(fips.ok).toBe(true);
    expect(fips.envLine).toBe("GODEBUG=tlskex=no256ecc,tlsauth=no256ecc ./your-binary");
    expect(fips.fipsText).toContain("GOFIPS140=v1.26.0 go build ./...");
    expect(fips.infos.map((issue) => issue.code)).toContain("fips_v1260");
    expect(fips.infos.map((issue) => issue.code)).toContain("fips_runtime_limits");
    expect(fips.report).toContain("CMVP certificate #5581");

    const certified = generateBundle({ ...applyPreset("default"), fips: "certified" });
    expect(certified.ok).toBe(true);
    expect(certified.fipsText).toContain("GOFIPS140=certified go build ./...");
    expect(certified.warnings.map((issue) => issue.code)).toContain("fips_certified_v100");

    const v100 = generateBundle({ ...applyPreset("default"), fips: "v1.0.0" });
    expect(v100.ok).toBe(true);
    expect(v100.fipsText).toContain("GOFIPS140=v1.0.0 go build ./...");
    expect(v100.warnings.map((issue) => issue.code)).toContain("fips_v100_no_mldsa");
    expect(v100.estimator?.policy).toBe("default");
  });

  it("builds SSH snippets for every key exchange and host key mode", () => {
    const requirePq = generateBundle({ ...applyPreset("strict_pq"), sshHostKey: "default" });
    expect(requirePq.ok).toBe(true);
    expect(requirePq.sshText).toContain("Config: ssh.Config{");
    expect(requirePq.sshText).toContain("KeyExchanges: []string{ssh.KeyExchangeMLKEM768X25519},");
    expect(requirePq.sshText).not.toContain("HostKeyAlgorithms: []string{");

    const fallback = generateBundle({
      ...applyPreset("default"),
      sshKex: "explicit_fallback",
      sshHostKey: "prefer_mldsa",
    });
    expect(fallback.ok).toBe(true);
    expect(fallback.warnings.map((issue) => issue.code)).toContain("ssh_explicit_keyexchanges");
    expect(fallback.warnings.map((issue) => issue.code)).toContain("ssh_mldsa_hostkey");
    expect(fallback.sshText).toContain("HostKeyAlgorithms: []string{");
    expect(fallback.sshText).toContain('"ssh-mldsa44-ed25519",');
    expect(fallback.sshText).toContain("ssh.KeyAlgoED25519,");
    expect(fallback.sshText).toContain("ssh.KeyAlgoRSASHA512,");
    expect(fallback.sshText.indexOf("ssh.KeyExchangeMLKEM768X25519")).toBeLessThan(
      fallback.sshText.indexOf("ssh.KeyExchangeECDHP384"),
    );
    expect(fallback.sshText).toContain("ssh.KeyExchangeCurve25519,");

    const defaultSsh = generateBundle(applyPreset("default"));
    expect(defaultSsh.sshText).not.toContain("KeyExchanges:");
    expect(defaultSsh.infos.map((issue) => issue.code)).toContain("ssh_default_order");
    expect(defaultSsh.infos.map((issue) => issue.code)).toContain("ssh_hostkey_default");

    const oldGo = generateBundle({
      ...applyPreset("strict_pq"),
      goVersion: "go1.26.12",
    });
    expect(oldGo.ok).toBe(false);
    expect(oldGo.errors).toEqual([
      expect.objectContaining({
        code: "ssh_mldsa_needs_go127",
        field: "sshHostKey",
      }),
    ]);
  });

  it("validates go.mod versions and warns below go 1.24", () => {
    const check = (goModVersion: string, extra: Partial<BuilderConfig> = {}) =>
      generateBundle({ ...applyPreset("default"), goModVersion, ...extra });

    expect(check("1.27").errors).toEqual([]);
    expect(check("1.24").warnings.map((issue) => issue.code)).not.toContain(
      "go_mod_older_than_1_24",
    );
    expect(check("1.24.0").errors).toEqual([]);
    expect(check(" 1.27 ").errors).toEqual([]);
    expect(check("1.27\u00a0").errors).toEqual([]);

    const old = check("1.23");
    expect(old.ok).toBe(true);
    expect(old.warnings).toEqual([
      expect.objectContaining({
        code: "go_mod_older_than_1_24",
        severity: "warning",
      }),
    ]);
    expect(old.report).toContain("tlsmlkem=0");

    expect(check("1.23.9").warnings.map((issue) => issue.code)).toContain("go_mod_older_than_1_24");
    expect(check("1.26", { fips: "v1.26.0" }).warnings).toEqual([]);

    for (const bad of ["", "   ", "go1.27", "2.0", "1", "1.27.5.1", "abc", "１.27", "1.٢٧"]) {
      const result = check(bad);
      expect(result.ok).toBe(false);
      expect(result.errors[0]).toMatchObject({ field: "goModVersion", severity: "error" });
      expect(result.estimator).not.toBeNull();
    }
    expect(check("").errors[0]?.code).toBe("missing_go_mod_version");
    expect(check("go1.27").errors[0]?.code).toBe("invalid_go_mod_version");
    expect(check("x".repeat(21)).errors[0]?.code).toBe("invalid_go_mod_version");
    expect(check('1.27"; rm -rf /').errors[0]?.message).toContain("found");
    expect(check("1.27-🚀").errors[0]?.field).toBe("goModVersion");
  });

  it("estimates CPU deltas for pq-only and boundary traffic mixes", () => {
    const allTls12 = generateBundle({
      ...applyPreset("default"),
      pqPct: "0",
      tls13Pct: "0",
      tls12Pct: "100",
    });
    expect(allTls12.ok).toBe(true);
    expect(allTls12.estimator?.weightedDeltaLowPct).toBeCloseTo(129, 6);
    expect(allTls12.estimator?.weightedDeltaHighPct).toBeCloseTo(175, 6);
    expect(allTls12.estimator?.extraCpuSecondsPerDayLow).toBeCloseTo(645, 6);
    expect(allTls12.estimator?.extraCpuSecondsPerDayHigh).toBeCloseTo(875, 6);
    expect(allTls12.warnings).toEqual([]);

    const pqOnlyAll = generateBundle({
      ...applyPreset("strict_pq"),
      tlsKex: "pq",
      pqPct: "100",
      tls13Pct: "0",
      tls12Pct: "0",
    });
    expect(pqOnlyAll.ok).toBe(true);
    expect(pqOnlyAll.estimator?.failingSharePct).toBe(0);
    expect(pqOnlyAll.estimator?.weightedDeltaLowPct).toBeCloseTo(26, 6);
    expect(pqOnlyAll.estimator?.weightedDeltaHighPct).toBeCloseTo(33, 6);
    expect(pqOnlyAll.estimator?.extraCpuSecondsPerDayLow).toBeCloseTo(130, 6);
    expect(pqOnlyAll.estimator?.extraCpuSecondsPerDayHigh).toBeCloseTo(165, 6);

    const pqOnlyNone = generateBundle({
      ...applyPreset("strict_pq"),
      pqPct: "0",
      tls13Pct: "50",
      tls12Pct: "50",
    });
    expect(pqOnlyNone.ok).toBe(true);
    expect(pqOnlyNone.estimator?.failingSharePct).toBeCloseTo(100, 6);
    expect(pqOnlyNone.estimator?.extraCpuSecondsPerDayLow).toBe(0);
    expect(pqOnlyNone.estimatorText).toContain("Connections that fail: 100%");

    const direct = estimateCpuDelta({
      policy: "default",
      baselineMs: 1,
      handshakesPerDay: 1000,
      shares: { pq: 50, tls13: 25, tls12: 25 },
    });
    const expectedLow = 0.5 * 26 + 0.25 * 110 + 0.25 * 129;
    const expectedHigh = 0.5 * 33 + 0.25 * 147 + 0.25 * 175;
    expect(direct.weightedDeltaLowPct).toBeCloseTo(expectedLow, 6);
    expect(direct.weightedDeltaHighPct).toBeCloseTo(expectedHigh, 6);
  });

  it("normalizes uneven server mixes and rejects malformed estimator inputs", () => {
    const uneven = generateBundle({
      ...applyPreset("default"),
      pqPct: "30",
      tls13Pct: "30",
      tls12Pct: "10",
    });
    expect(uneven.ok).toBe(true);
    expect(uneven.warnings).toEqual([
      expect.objectContaining({ code: "mix_normalized", severity: "warning" }),
    ]);
    expect(uneven.warnings[0]?.message).toContain("70%");
    expect(uneven.estimator?.normalized).toBe(true);
    expect(uneven.estimator?.mixTotalPct).toBe(70);
    expect(uneven.estimator?.rows[0]?.sharePct).toBeCloseTo((30 / 70) * 100, 6);
    expect(uneven.estimator?.weightedDeltaLowPct).toBeCloseTo(5370 / 70, 6);
    expect(uneven.estimator?.weightedDeltaHighPct).toBeCloseTo(
      ((30 * 33 + 30 * 147 + 10 * 175) / 70) * 1,
      6,
    );

    const zeroMix = generateBundle({
      ...applyPreset("default"),
      pqPct: "0",
      tls13Pct: "0",
      tls12Pct: "0",
    });
    expect(zeroMix.ok).toBe(false);
    expect(zeroMix.estimator).toBeNull();
    expect(zeroMix.errors).toEqual([
      expect.objectContaining({ code: "empty_server_mix", field: "mix" }),
    ]);
    expect(zeroMix.estimatorText).toContain("unavailable");
    expect(formatCpuStat(null)).toBe("—");
    expect(formatExtraCpuStat(null)).toBe("—");

    const badBaseline = generateBundle({ ...applyPreset("default"), baselineMs: "0,5" });
    expect(badBaseline.ok).toBe(false);
    expect(badBaseline.errors).toEqual([
      expect.objectContaining({ code: "invalid_baseline_ms", field: "baselineMs" }),
    ]);
    expect(badBaseline.errors[0]?.message).toContain('"0,5"');

    const badNumeric = generateBundle({
      ...applyPreset("default"),
      baselineMs: "0",
      handshakesPerDay: "10.5",
      pqPct: "-1",
      tls13Pct: "101",
      tls12Pct: "fast",
    });
    expect(badNumeric.ok).toBe(false);
    expect(badNumeric.errors.map((issue) => issue.code)).toEqual([
      "invalid_baseline_ms",
      "invalid_handshakes_per_day",
      "invalid_pq_share",
      "invalid_tls13_share",
      "invalid_tls12_share",
    ]);
    expect(badNumeric.estimator).toBeNull();

    for (const baseline of ["", "abc", "NaN", "Infinity", "0.0001", "-1", "60001", "1e400"]) {
      const result = generateBundle({ ...applyPreset("default"), baselineMs: baseline });
      expect(result.ok).toBe(false);
      expect(result.errors[0]?.code).toBe("invalid_baseline_ms");
    }
    const minBaseline = generateBundle({ ...applyPreset("default"), baselineMs: "0.001" });
    expect(minBaseline.ok).toBe(true);
    expect(minBaseline.estimator?.baselineCpuSecondsPerDay).toBe(1);
    for (const handshakes of ["", "0", "-5", "1.5", "1e13", "1e400"]) {
      const result = generateBundle({ ...applyPreset("default"), handshakesPerDay: handshakes });
      expect(result.ok).toBe(false);
      expect(result.errors[0]?.code).toBe("invalid_handshakes_per_day");
    }
  });

  it("handles maximum inputs without NaN or Infinity and keeps SAMPLE_CONFIG valid", () => {
    const extreme = generateBundle({
      ...applyPreset("default"),
      baselineMs: "60000",
      handshakesPerDay: String(MAX_HANDSHAKES_PER_DAY),
      pqPct: "100",
      tls13Pct: "0",
      tls12Pct: "0",
    });
    expect(extreme.ok).toBe(true);
    expect(extreme.estimator?.baselineCpuSecondsPerDay).toBe(6e13);
    expect(extreme.estimator?.extraCpuSecondsPerDayLow).toBeCloseTo(6e13 * 0.26, 2);
    expect(extreme.estimator?.extraCpuSecondsPerDayHigh).toBeCloseTo(6e13 * 0.33, 2);
    expect(Number.isFinite(extreme.estimator?.extraCpuCoresLow ?? Number.NaN)).toBe(true);
    expect(extreme.report).not.toContain("Infinity");
    expect(extreme.report).not.toContain("NaN");

    const sample = generateBundle(SAMPLE_CONFIG);
    expect(sample.ok).toBe(true);
    expect(sample.errors).toEqual([]);
    expect(sample.godedebugSettings).toEqual([
      { key: "tlskex", value: "no256ecc" },
      { key: "tlsauth", value: "no256ecc" },
      { key: "tlsdemote256ecc", value: "0" },
    ]);
    expect(sample.fipsText).toContain("GOFIPS140=v1.26.0");
    expect(sample.sshText).toContain("ssh-mldsa44-ed25519");
    expect(sample.sshText).toContain("KeyExchanges: []string{ssh.KeyExchangeMLKEM768X25519}");
    expect(sample.estimator?.policy).toBe("compat");
    expect(sample.warnings.map((issue) => issue.code)).toContain("ssh_mldsa_hostkey");
    expect(sample.report).toContain("=== 6. Verification commands ===");

    expect(PRESETS).toHaveLength(4);
    expect(PRESETS.map((preset) => preset.id)).toEqual(["default", "compat", "strict_pq", "fips"]);
    for (const preset of PRESETS) {
      const result = generateBundle(applyPreset(preset.id));
      expect(result.ok).toBe(true);
      expect(result.presetLabel).toBe(preset.label);
    }
    const custom = generateBundle({ ...applyPreset("default"), baselineMs: "1" });
    expect(custom.presetLabel).toBe("Custom");
  });

  it("reports malformed enum values without throwing", () => {
    const malformed = {
      ...applyPreset("default"),
      preset: "bogus",
      goVersion: "go1.25",
      tlsKex: "bogus",
      tlsAuth: "bogus",
      tlsDemote256: "2",
      fips: "nope",
      sshKex: "nope",
      sshHostKey: "nope",
      baselineMs: "0,5",
      handshakesPerDay: "0",
      pqPct: "101",
      tls13Pct: "-1",
      tls12Pct: "0",
    } as unknown as BuilderConfig;
    const result = generateBundle(malformed);

    expect(result.ok).toBe(false);
    expect(result.errors.map((issue) => issue.code)).toEqual([
      "invalid_preset",
      "invalid_go_version",
      "invalid_tlskex",
      "invalid_tlsauth",
      "invalid_tlsdemote256ecc",
      "invalid_gofips140",
      "invalid_ssh_kex",
      "invalid_ssh_host_key",
      "invalid_baseline_ms",
      "invalid_handshakes_per_day",
      "invalid_pq_share",
      "invalid_tls13_share",
    ]);
    expect(result.estimator).toBeNull();
    expect(result.report).toContain("Needs fixes");
    expect(typeof result.sshText).toBe("string");
    expect(result.sshText).toContain("ssh.ClientConfig{");
  });
});
