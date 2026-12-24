import { describe, expect, it } from "vitest";
import {
  buildAuditBundle,
  classifyKernel,
  DEFAULT_MODPROBE_DIRS,
  DEFAULT_OPTIONS,
  generateAuditScript,
  SAMPLE_EVIDENCE,
  triageEvidence,
  validateOptions,
} from "./logic";

const baseOptions = {
  ...DEFAULT_OPTIONS,
  modprobeDirs: [...DEFAULT_MODPROBE_DIRS],
};

describe("Dirty Wrap kernel classification", () => {
  it("handles upstream boundaries and fixed branch releases", () => {
    const cases: Array<[string, string]> = [
      ["4.19.0", "not-affected"],
      ["4.20.0", "vulnerable"],
      ["5.15.0-1075-gcp", "vulnerable"],
      ["6.1.194", "vulnerable"],
      ["6.1.195", "fixed"],
      ["6.6.164", "vulnerable"],
      ["6.6.165", "fixed"],
      ["6.12.121", "vulnerable"],
      ["6.12.122", "fixed"],
      ["6.18.67", "vulnerable"],
      ["6.18.68", "fixed"],
      ["7.3.8", "vulnerable"],
      ["7.3.9", "fixed"],
      ["7.3.10", "fixed"],
      ["7.4.0-rc5", "vulnerable"],
      ["7.4.0-rc6", "fixed"],
      ["7.4.0", "fixed"],
      ["6.8.0-45-generic", "vulnerable"],
      ["7.0.0-1009-aws", "vulnerable"],
      ["6.1.195-1-amd64", "fixed"],
    ];
    for (const [release, verdict] of cases) {
      expect(classifyKernel(release).verdict, release).toBe(verdict);
    }
  });

  it("handles vendor backports, ABI strings, and malformed input", () => {
    expect(classifyKernel("4.18.0-553.el8_10.x86_64").verdict).toBe("rhel8-backport");
    expect(classifyKernel("4.18.0-553").verdict).toBe("rhel8-backport");
    expect(classifyKernel("4.18.0-425.el8_7.x86_64").verdict).toBe("not-affected");
    expect(classifyKernel("3.10.0-1160.el7.x86_64").verdict).toBe("not-affected");
    expect(classifyKernel("4.12.14-122.7-default").verdict).toBe("not-affected");
    expect(classifyKernel("6.1.0-40-amd64").verdict).toBe("vendor-check");
    expect(classifyKernel("Linux version 6.8.0-45-generic (buildd@host)").verdict).toBe(
      "vulnerable",
    );
    expect(classifyKernel("uname -r: 6.12.122-1").verdict).toBe("fixed");
    expect(classifyKernel("").verdict).toBe("unknown");
    expect(classifyKernel("not-a-kernel \u2603").verdict).toBe("unknown");
  });
});

describe("Dirty Wrap audit script generation", () => {
  it("builds a deterministic read-only Bash script with the expected checks", () => {
    const script = generateAuditScript(baseOptions);
    expect(script.startsWith("#!/usr/bin/env bash\n")).toBe(true);
    expect(script).toBe(generateAuditScript(baseOptions));
    expect(script).not.toContain("__PROFILE__");
    for (const needle of [
      "uname -r",
      "lsmod",
      "/proc/modules",
      "/proc/net/tls_stat",
      "blacklist",
      "install tls /bin/false",
      "DOCKER_ESCAPE_EXPOSURE",
      "BONDING_BYPASSES_BLACKLIST",
      "rhel8-backport",
      "exit 0",
    ]) {
      expect(script, needle).toContain(needle);
    }
    for (const forbidden of [
      "sed -i",
      "tee ",
      "modprobe -r",
      "rm -rf",
      "systemctl restart",
      "> /etc",
      "sysctl -w",
    ]) {
      expect(script, forbidden).not.toContain(forbidden);
    }
  });

  it("validates interpolated options and rejects shell metacharacters", () => {
    expect(validateOptions(baseOptions)).toEqual([]);
    const issues = validateOptions({
      ...baseOptions,
      modprobeDirs: ["/etc/modprobe.d; rm -rf /"],
      dockerSocket: "/var/run/$(id).sock",
    });
    expect(issues.some((issue) => issue.field === "modprobeDirs")).toBe(true);
    expect(issues.some((issue) => issue.field === "dockerSocket")).toBe(true);
    expect(validateOptions({ ...baseOptions, modprobeDirs: ["relative/path"] })[0]?.field).toBe(
      "modprobeDirs",
    );
    expect(
      validateOptions({
        ...baseOptions,
        checkKernel: false,
        checkModules: false,
        checkModprobe: false,
        checkDocker: false,
      })[0]?.field,
    ).toBe("checks");
    expect(
      validateOptions({ ...baseOptions, profile: "bogus" as typeof baseOptions.profile })[0]?.field,
    ).toBe("profile");
  });

  it("normalizes trailing slashes and reflects profile options in the script", () => {
    const script = generateAuditScript({
      ...baseOptions,
      profile: "ci-runner",
      modprobeDirs: ["/etc/modprobe.d/", "/run/modprobe.d"],
      checkDocker: false,
    });
    expect(script).toContain("PROFILE='ci-runner'");
    expect(script).toContain("MODPROBE_DIRS='/etc/modprobe.d /run/modprobe.d'");
    expect(script).toContain("CHECK_DOCKER='0'");
  });
});

describe("Dirty Wrap evidence triage", () => {
  it("triages the sample evidence into prioritized findings", () => {
    const result = triageEvidence(SAMPLE_EVIDENCE, baseOptions);
    const codes = result.findings.map((finding) => finding.code);
    expect(codes).toContain("KERNEL_VULNERABLE");
    expect(codes).toContain("KTLS_LOADED");
    expect(codes).toContain("BONDING_BYPASSES_BLACKLIST");
    expect(codes).toContain("MODPROBE_MISSING_INSTALL_TLS_BLOCK");
    expect(codes).toContain("DOCKER_ESCAPE_EXPOSURE");
    expect(codes).toContain("DOCKER_PRIVILEGED_CONTAINER");
    expect(codes).toContain("DOCKER_SOCKET_PRESENT");
    expect(codes).toContain("DOCKER_CONTAINERS_RUNNING");
    expect(result.stats.critical).toBeGreaterThanOrEqual(1);
    expect(result.stats.high).toBeGreaterThanOrEqual(3);
    expect(result.stats.warn).toBeGreaterThanOrEqual(1);
    expect(result.findings[0]?.severity).toBe("critical");
    const weakRule = result.findings.find(
      (finding) => finding.code === "BONDING_BYPASSES_BLACKLIST",
    );
    expect(weakRule?.location).toBe("/etc/modprobe.d/00-dirtywrap.conf");
    expect(weakRule?.line).toBe(2);
    const report = result.report;
    expect(report).toContain("Dirty Wrap (CVE-2026-145930) kTLS audit triage");
    expect(report).toContain("[DOCKER_ESCAPE_EXPOSURE]");
    expect(JSON.parse(result.json).summary.findings).toBe(result.stats.findings);
  });

  it("escalates loaded kTLS on CI runner and container-host profiles", () => {
    const raw = `### uname -r
6.8.0-45-generic

### lsmod
tls 98304 1
bonding 167936 0

### /etc/modprobe.d/weak.conf
blacklist tls`;
    const generic = triageEvidence(raw, baseOptions);
    expect(generic.findings.find((finding) => finding.code === "KTLS_LOADED")?.severity).toBe(
      "high",
    );
    expect(generic.findings.some((finding) => finding.code === "DOCKER_ESCAPE_EXPOSURE")).toBe(
      false,
    );
    const ci = triageEvidence(raw, { ...baseOptions, profile: "ci-runner" });
    expect(ci.findings.find((finding) => finding.code === "KTLS_LOADED")?.severity).toBe(
      "critical",
    );
    expect(
      ci.findings.find((finding) => finding.code === "BONDING_BYPASSES_BLACKLIST")?.severity,
    ).toBe("high");
  });

  it("prefers install tls /bin/false over a weak blacklist check", () => {
    const blocked = `### uname -r
6.1.195

### lsmod
Module                  Size  Used by
bonding               167936  0

### /etc/modprobe.d/dirtywrap.conf
blacklist tls
install tls /bin/false`;
    const result = triageEvidence(blocked, baseOptions);
    const codes = result.findings.map((finding) => finding.code);
    expect(codes).not.toContain("BONDING_BYPASSES_BLACKLIST");
    expect(codes).not.toContain("MODPROBE_WEAK_BLACKLIST");
    expect(codes).not.toContain("MODPROBE_MISSING_INSTALL_TLS_BLOCK");
    expect(codes).not.toContain("KERNEL_VULNERABLE");
    expect(codes).not.toContain("DOCKER_ESCAPE_EXPOSURE");
    expect(codes).toContain("BONDING_LOADED");
    expect(result.stats.critical).toBe(0);
    expect(result.stats.high).toBe(0);
  });

  it("triages generated script report lines and counts OK checks", () => {
    const clean = `[OK] KERNEL_FIXED 6.1.195 :: Running kernel includes the fix.
[OK] KTLS_NOT_LOADED tls :: The tls module is not loaded.
[OK] MODPROBE_INSTALL_TLS_BLOCK /etc/modprobe.d/dirtywrap.conf:1 :: install tls /bin/false is configured.`;
    const cleanResult = triageEvidence(clean, baseOptions);
    expect(cleanResult.findings).toEqual([]);
    expect(cleanResult.stats.checks).toBe(3);
    expect(cleanResult.stats.okChecks).toBe(3);

    const exposed = `[HIGH] KERNEL_VULNERABLE 6.8.0-45-generic :: vulnerable
[HIGH] KTLS_LOADED tls :: loaded
[INFO] BONDING_LOADED bonding :: loaded
[HIGH] BONDING_BYPASSES_BLACKLIST /etc/modprobe.d/weak.conf:3 :: weak
[WARN] MODPROBE_MISSING_INSTALL_TLS_BLOCK /etc/modprobe.d :: missing
[INFO] DOCKER_SOCKET_PRESENT /var/run/docker.sock :: present
[INFO] DOCKER_DAEMON_REACHABLE docker :: reachable
[INFO] DOCKER_CONTAINERS_RUNNING docker :: 2 running container(s) detected
[HIGH] DOCKER_PRIVILEGED_CONTAINER /ci-runner-1 :: privileged
[CRITICAL] DOCKER_ESCAPE_EXPOSURE docker :: escape`;
    const exposedResult = triageEvidence(exposed, baseOptions);
    const codes = exposedResult.findings.map((finding) => finding.code);
    expect(codes).toContain("DOCKER_ESCAPE_EXPOSURE");
    expect(codes).toContain("BONDING_BYPASSES_BLACKLIST");
    expect(codes).toContain("DOCKER_PRIVILEGED_CONTAINER");
    expect(exposedResult.stats.critical).toBe(1);
    expect(
      exposedResult.findings.filter((finding) => finding.code === "DOCKER_PRIVILEGED_CONTAINER"),
    ).toHaveLength(1);
  });

  it("handles RHEL 8.10 backports, vendor ABIs, Docker-only, and weak install rules", () => {
    const rhel = triageEvidence("### uname -r\n4.18.0-553.el8_10.x86_64", baseOptions);
    expect(rhel.findings.some((finding) => finding.code === "KERNEL_RHEL8_BACKPORT")).toBe(true);

    const debian = triageEvidence(
      "### uname -r\n6.1.0-40-amd64\n\n### lsmod\ntls 98304 1",
      baseOptions,
    );
    expect(debian.findings.some((finding) => finding.code === "KERNEL_VENDOR_ABI")).toBe(true);
    expect(debian.findings.some((finding) => finding.code === "DOCKER_ESCAPE_EXPOSURE")).toBe(
      false,
    );

    const dockerOnly = triageEvidence(
      "### /var/run/docker.sock\nsrw-rw---- 1 root docker 0 Dec 24 08:10 /var/run/docker.sock",
      baseOptions,
    );
    expect(dockerOnly.findings.map((finding) => finding.code)).toEqual(["DOCKER_SOCKET_PRESENT"]);

    const fixedWithTls = triageEvidence(
      `### uname -r
6.12.122
### lsmod
tls 98304 2
### /var/run/docker.sock
present
### /etc/modprobe.d/custom.conf
install tls /sbin/modprobe tls`,
      baseOptions,
    );
    const codes = fixedWithTls.findings.map((finding) => finding.code);
    expect(codes).toContain("MODPROBE_INSTALL_NOT_FALSE");
    expect(codes).toContain("MODPROBE_MISSING_INSTALL_TLS_BLOCK");
    expect(codes).not.toContain("DOCKER_ESCAPE_EXPOSURE");
    expect(fixedWithTls.findings.find((finding) => finding.code === "KTLS_LOADED")?.severity).toBe(
      "info",
    );
  });

  it("handles empty, malformed, Unicode, and oversized evidence safely", () => {
    const empty = triageEvidence("", baseOptions);
    expect(empty.findings).toEqual([]);
    expect(empty.stats.evidenceLines).toBe(1);

    const whitespace = triageEvidence("   \n\t\n", baseOptions);
    expect(whitespace.findings).toEqual([]);

    const malformed = triageEvidence(
      "### uname -r\nnot a kernel \u2603\n[BAD] CODE x :: y\n[HIGH] broken\n### lsmod\n\u0000tls junk",
      baseOptions,
    );
    expect(malformed.findings.some((finding) => finding.code === "KERNEL_UNKNOWN")).toBe(true);

    const longLine = triageEvidence(
      `### uname -r\n6.8.0-45-generic\n### lsmod\n${"a".repeat(5000)}`,
      baseOptions,
    );
    expect(longLine.stats.truncated).toBe(true);

    const manyLines = triageEvidence(
      `### os\n${Array.from({ length: 6005 }, (_, index) => `ignored-${index}`).join("\n")}`,
      baseOptions,
    );
    expect(manyLines.stats.truncated).toBe(true);
    expect(manyLines.stats.evidenceLines).toBe(6000);

    const unicode = triageEvidence(
      "### /etc/modprobe.d/\u00e9t\u00e9.conf\n# comment \u2603\nblacklist tls",
      baseOptions,
    );
    expect(unicode.findings.some((finding) => finding.code === "MODPROBE_WEAK_BLACKLIST")).toBe(
      true,
    );
  });

  it("returns a validation error bundle for unsafe options", () => {
    const bundle = buildAuditBundle(
      { ...baseOptions, modprobeDirs: ["/etc/modprobe.d; echo pwned"] },
      "",
    );
    expect(bundle.ok).toBe(false);
    expect(bundle.error).toContain("letters, numbers");
    expect(bundle.issues[0]?.field).toBe("modprobeDirs");
    expect(bundle.script).toBe("");
    expect(bundle.json).toBe("{}");
  });
});
