import { describe, expect, it } from "vitest";
import {
  type AuditOptions,
  buildAuditBundle,
  DEFAULT_MODULE_DIRS,
  DEFAULT_OPTIONS,
  generateAuditScript,
  MAX_MODULE_DIRS,
  normalizeOptions,
  parseModuleDirsInput,
  SAMPLE_EVIDENCE,
  triageEvidence,
  validateOptions,
} from "./logic";

function options(overrides: Partial<AuditOptions> = {}): AuditOptions {
  return {
    ...DEFAULT_OPTIONS,
    moduleDirs: [...DEFAULT_MODULE_DIRS],
    ...overrides,
  };
}

describe("pam-ld-preload-audit option validation", () => {
  it("accepts the default paths and normalizes trailing slashes", () => {
    expect(validateOptions(options())).toEqual([]);
    expect(
      normalizeOptions(
        options({
          pamDir: "/etc/pam.d/",
          preloadFile: "/etc/ld.so.preload/",
          moduleDirs: ["/lib/security/", "/usr/lib64/security//"],
        }),
      ),
    ).toMatchObject({
      pamDir: "/etc/pam.d",
      preloadFile: "/etc/ld.so.preload",
      moduleDirs: ["/lib/security", "/usr/lib64/security"],
    });
  });

  it("rejects empty, relative, root, traversal, duplicate, and shell-bearing paths", () => {
    expect(validateOptions(options({ pamDir: "" }))[0].field).toBe("pamDir");
    expect(validateOptions(options({ pamDir: "etc/pam.d" }))[0].message).toContain("absolute path");
    expect(validateOptions(options({ pamDir: "/" }))[0].message).toContain("filesystem root");
    expect(
      validateOptions(options({ preloadFile: "/etc/../tmp/ld.so.preload" }))[0].message,
    ).toContain("cannot contain . or ..");
    expect(validateOptions(options({ pamDir: "/etc/pam.d; rm -rf /" }))[0].message).toContain(
      "letters, numbers",
    );
    expect(validateOptions(options({ preloadFile: "/etc/ld.so.preload/✓" }))[0].field).toBe(
      "preloadFile",
    );
    expect(
      validateOptions(options({ moduleDirs: ["/lib/security", "/lib/security/"] }))[0].message,
    ).toContain("Duplicate");
    expect(validateOptions(options({ moduleDirs: [] }))[0].message).toContain("at least one");
    expect(
      validateOptions(
        options({
          moduleDirs: Array.from({ length: MAX_MODULE_DIRS + 1 }, (_, index) => `/mod/${index}`),
        }),
      )[0].message,
    ).toContain(`at most ${MAX_MODULE_DIRS}`);
  });

  it("parses the module-directory textarea one path per line", () => {
    expect(parseModuleDirsInput(" /lib/security \n\n/usr/lib64/security\r\n")).toEqual([
      "/lib/security",
      "/usr/lib64/security",
    ]);
  });
});

describe("pam-ld-preload-audit script generation", () => {
  it("renders a deterministic, read-only POSIX script with all default checks", () => {
    const first = generateAuditScript(options());
    const second = generateAuditScript(options());

    expect(first).toBe(second);
    expect(first.startsWith("#!/bin/sh")).toBe(true);
    expect(first).toContain("set -u");
    expect(first).toContain("never writes files");
    expect(first).toContain("PAM_DIR='/etc/pam.d'");
    expect(first).toContain("PRELOAD_FILE='/etc/ld.so.preload'");
    expect(first).toContain("ALLOW_F5_STOCK=0");
    expect(first).toContain("rpm -V pam");
    expect(first).toContain("dpkg --verify");
    expect(first).toContain("expose_authtok");
    expect(first).toContain("pam_permit.so");
    expect(first).toContain("libselinux.so.8");
    expect(first).toContain("pam_linux.so");
    expect(first).toContain("mcp_notify_passwdc");
    expect(first).toContain("ld.so.preload");
    for (const dir of DEFAULT_MODULE_DIRS) {
      expect(first).toContain(dir);
    }
    expect(first).not.toContain("sed -i");
    expect(first).not.toContain("rm -rf");
    expect(first).not.toContain("apt-get");
    expect(first).not.toContain("yum ");
    expect(first).not.toContain("dnf ");
    expect(first).not.toContain("eval ");
  });

  it("applies profile, package manager, toggles, and custom paths", () => {
    const script = generateAuditScript(
      options({
        profile: "f5-bigip",
        packageManager: "rpm",
        pamDir: "/opt/pam.d",
        preloadFile: "/opt/ld.so.preload",
        moduleDirs: ["/opt/security", "/lib/security"],
        allowF5Stock: true,
        checkPreload: false,
        checkPackages: false,
        checkUnowned: false,
      }),
    );

    expect(script).toContain("Profile: F5 BIG-IP stock allowlist enabled");
    expect(script).toContain("PAM_DIR='/opt/pam.d'");
    expect(script).toContain("PRELOAD_FILE='/opt/ld.so.preload'");
    expect(script).toContain("PACKAGE_MANAGER='rpm'");
    expect(script).toContain("ALLOW_F5_STOCK=1");
    expect(script).toContain("CHECK_PRELOAD=0");
    expect(script).toContain("CHECK_PACKAGES=0");
    expect(script).toContain("CHECK_UNOWNED=0");
    expect(script).toContain("MODULE_DIRS='/opt/security /lib/security'");
  });

  it("returns validation issues instead of a script when options are unsafe", () => {
    const bundle = buildAuditBundle(options({ pamDir: "/etc/pam.d;id" }), "");

    expect(bundle.ok).toBe(false);
    expect(bundle.script).toBe("");
    expect(bundle.issues[0].field).toBe("pamDir");
    expect(bundle.report).toBe("");
  });
});

describe("pam-ld-preload-audit evidence triage", () => {
  it("flags expose_authtok, pam_permit, suspicious paths, and malformed PAM lines", () => {
    const evidence = `### /etc/pam.d/sshd
#%PAM-1.0
auth optional pam_exec.so quiet expose_authtok /usr/local/bin/capture.sh
auth sufficient pam_permit.so
auth include system-auth
auth required /var/tmp/.font-unix/libpam_hook.so
auth required
not-a-pam-line
@include common-auth`;

    const triage = triageEvidence(evidence, options());

    expect(triage.findings.map((finding) => finding.code)).toEqual(
      expect.arrayContaining([
        "PAM_EXPOSE_AUTHTOK",
        "PAM_PERMIT",
        "PAM_SUSPICIOUS_PATH",
        "PAM_EXTERNAL_EXEC",
        "PAM_MALFORMED",
      ]),
    );
    const expose = triage.findings.find((finding) => finding.code === "PAM_EXPOSE_AUTHTOK");
    expect(expose).toMatchObject({ severity: "high", file: "/etc/pam.d/sshd", line: 2 });
    expect(expose?.message).toContain("expose_authtok");
    const permit = triage.findings.find((finding) => finding.code === "PAM_PERMIT");
    expect(permit).toMatchObject({ severity: "high", file: "/etc/pam.d/sshd", line: 3 });
    expect(permit?.message).toContain("any password");
    const suspicious = triage.findings.find((finding) => finding.code === "PAM_SUSPICIOUS_PATH");
    expect(suspicious).toMatchObject({ severity: "high", line: 5 });
    expect(triage.findings.filter((finding) => finding.code === "PAM_MALFORMED")).toHaveLength(2);
    expect(triage.stats.pamLines).toBe(7);
    expect(triage.stats.high).toBeGreaterThanOrEqual(3);
  });

  it("allowlists only the exact stock F5 BIG-IP line when enabled", () => {
    const evidence = `### /etc/pam.d/sshd
password optional pam_exec.so quiet /usr/sbin/mcp_notify_passwdc
password optional pam_exec.so quiet /usr/sbin/mcp_notify_passwdc /tmp/extra.sh
auth optional pam_exec.so quiet /usr/sbin/mcp_notify_passwdc
auth required pam_bigip_authz.so`;

    const generic = triageEvidence(evidence, options());
    expect(generic.findings.filter((finding) => finding.code === "PAM_EXTERNAL_EXEC")).toHaveLength(
      3,
    );

    const f5 = triageEvidence(evidence, options({ profile: "f5-bigip", allowF5Stock: true }));
    const allowlisted = f5.findings.filter((finding) => finding.code === "PAM_F5_ALLOWLIST");
    expect(allowlisted).toHaveLength(1);
    expect(allowlisted[0]).toMatchObject({ severity: "info", line: 1 });
    expect(f5.findings.filter((finding) => finding.code === "PAM_EXTERNAL_EXEC")).toHaveLength(2);
    expect(f5.findings.some((finding) => finding.code === "PAM_SUSPICIOUS_PATH")).toBe(true);
  });

  it("flags known lure filenames without treating them as a hash verdict", () => {
    const evidence = `### /etc/pam.d/login
auth required /usr/lib64/security/libselinux.so.8
auth optional pam_exec.so /opt/hooks/pam_linux.so
auth required /opt/custom/pam_extra.so

### /etc/ld.so.preload
/usr/lib64/security/libselinux.so.8`;

    const triage = triageEvidence(evidence, options());
    const lures = triage.findings.filter(
      (finding) => finding.code === "PAM_KNOWN_LURE" || finding.code === "LD_PRELOAD_LURE",
    );
    expect(lures).toHaveLength(3);
    expect(lures.every((finding) => finding.severity === "high")).toBe(true);
    expect(lures[0].nextStep).toContain("not a hash");
    const outside = triage.findings.find((finding) => finding.code === "PAM_MODULE_PATH");
    expect(outside).toMatchObject({ file: "/etc/pam.d/login", line: 3, severity: "warn" });
  });

  it("triages ld.so.preload entries, relative entries, and unowned .so files", () => {
    const evidence = `### /etc/ld.so.preload
# comment
/var/tmp/.font-unix/libpam_hook.so librelative.so

### unowned .so
not owned by a package: /usr/lib64/security/libselinux.so.8
/usr/lib64/security/normal.so
/some/dir/unowned-binary`;

    const triage = triageEvidence(evidence, options());

    const preload = triage.findings.filter((finding) => finding.code === "LD_PRELOAD_ENTRY");
    expect(preload).toHaveLength(1);
    expect(preload[0]).toMatchObject({
      severity: "high",
      file: "/etc/ld.so.preload",
      line: 2,
    });
    expect(preload[0].message).toContain("tmp, shm, hidden");
    expect(
      triage.findings.filter((finding) => finding.code === "LD_PRELOAD_RELATIVE"),
    ).toHaveLength(1);
    expect(triage.findings.filter((finding) => finding.code === "SO_UNOWNED")).toHaveLength(2);
    expect(triage.findings.filter((finding) => finding.code === "SO_KNOWN_LURE")).toHaveLength(1);
    expect(triage.findings.filter((finding) => finding.code === "SO_UNOWNED_OTHER")).toHaveLength(
      1,
    );
    expect(triage.stats.preloadEntries).toBe(2);
    expect(triage.stats.unownedLibraries).toBe(2);
  });

  it("distinguishes modified modules from modified conffiles in rpm and dpkg output", () => {
    const evidence = `### rpm -V pam
S.5....T.  /usr/lib64/security/pam_unix.so
S.5....T.  c /etc/pam.d/sshd
.M.......  /usr/lib64/security/pam_exec.so
missing     /usr/lib64/security/pam_deny.so
package pam is not installed

### dpkg --verify libpam-modules
??5??????   /usr/lib/x86_64-linux-gnu/security/pam_unix.so
??5?????? c /etc/pam.d/common-auth
??5?????? c /etc/pam.d/common-auth`;

    const triage = triageEvidence(evidence, options());
    const rpm = triage.findings.filter((finding) => finding.code === "PKG_RPM_MODIFIED");
    const dpkg = triage.findings.filter((finding) => finding.code === "PKG_DPKG_MODIFIED");

    expect(rpm).toHaveLength(3);
    expect(rpm[0]).toMatchObject({
      severity: "high",
      file: "/usr/lib64/security/pam_unix.so",
      line: null,
    });
    expect(rpm[1]).toMatchObject({ severity: "warn", file: "/etc/pam.d/sshd" });
    expect(rpm[2]).toMatchObject({ severity: "warn" });
    expect(triage.findings.filter((finding) => finding.code === "PKG_RPM_MISSING")).toHaveLength(1);
    expect(triage.findings.filter((finding) => finding.code === "PKG_VERIFY_NOTE")).toHaveLength(1);
    expect(dpkg).toHaveLength(2);
    expect(dpkg[0]).toMatchObject({
      severity: "high",
      file: "/usr/lib/x86_64-linux-gnu/security/pam_unix.so",
    });
    expect(dpkg[1]).toMatchObject({ severity: "warn", file: "/etc/pam.d/common-auth" });
    expect(triage.stats.packageChecks).toBe(8);
  });

  it("triages the generated sample and parses pasted script-report lines", () => {
    const bundle = buildAuditBundle(
      options({ profile: "f5-bigip", allowF5Stock: true }),
      SAMPLE_EVIDENCE,
    );

    expect(bundle.ok).toBe(true);
    expect(bundle.scriptBytes).toBeGreaterThan(1_000);
    expect(bundle.triage.findings.some((finding) => finding.code === "PAM_F5_ALLOWLIST")).toBe(
      true,
    );
    expect(bundle.triage.findings.some((finding) => finding.code === "PAM_EXPOSE_AUTHTOK")).toBe(
      true,
    );
    expect(bundle.triage.findings.some((finding) => finding.code === "PAM_SUSPICIOUS_PATH")).toBe(
      true,
    );
    expect(bundle.triage.findings.some((finding) => finding.code === "LD_PRELOAD_ENTRY")).toBe(
      true,
    );
    expect(bundle.triage.findings.some((finding) => finding.code === "PKG_RPM_MODIFIED")).toBe(
      true,
    );
    expect(bundle.triage.findings.some((finding) => finding.code === "SO_KNOWN_LURE")).toBe(true);
    expect(bundle.report).toContain("HIGH (");
    expect(bundle.report).toContain("[PAM_EXPOSE_AUTHTOK] /etc/pam.d/sshd:11");
    const json = JSON.parse(bundle.json) as {
      summary: { findings: number; high: number };
      findings: { id: string; code: string }[];
    };
    expect(json.summary.findings).toBe(bundle.triage.stats.findings);
    expect(json.summary.high).toBe(bundle.triage.stats.high);
    expect(json.findings[0].id).toBe("F1");

    const pastedReport = `== PAM configuration ==
[HIGH] PAM_EXPOSE_AUTHTOK /etc/pam.d/sshd:4 :: pam_exec.so receives the cleartext password through expose_authtok
[WARN] PAM_EXTERNAL_EXEC /etc/pam.d/sshd:4 :: pam_exec.so runs an external program
[OK] No PAM configuration findings.
== Summary ==
HIGH: 1`;
    const parsed = triageEvidence(pastedReport, options());
    expect(parsed.findings.map((finding) => finding.code)).toEqual([
      "PAM_EXPOSE_AUTHTOK",
      "PAM_EXTERNAL_EXEC",
    ]);
    expect(parsed.findings[0]).toMatchObject({
      severity: "high",
      file: "/etc/pam.d/sshd",
      line: 4,
    });
  });

  it("handles empty input, unheaded PAM lines, comments, CRLF, and Unicode without throwing", () => {
    const empty = triageEvidence("  \n\t\n", options());
    expect(empty.findings).toEqual([]);
    expect(empty.stats).toMatchObject({ findings: 0, high: 0, warn: 0, info: 0, truncated: false });
    expect(empty.report).toContain("No findings");
    expect(JSON.parse(empty.json).summary.findings).toBe(0);

    const crlf = triageEvidence(
      "auth required pam_unix.so\r\n# नमस्ते café 🚀\r\nauth optional pam_exec.so expose_authtok /opt/café/स्क्रिप्ट.sh\r\n",
      options(),
    );
    expect(crlf.findings.some((finding) => finding.code === "PAM_EXPOSE_AUTHTOK")).toBe(true);
    expect(
      crlf.findings.some(
        (finding) => finding.evidence.includes("café") && finding.evidence.includes("स्क्रिप्ट"),
      ),
    ).toBe(true);
    expect(crlf.stats.evidenceLines).toBe(4);

    const unknown = triageEvidence(
      "random text\n### note without a known keyword\nmore text",
      options(),
    );
    expect(unknown.findings).toEqual([]);
  });

  it("caps oversized evidence and reports truncation deterministically", () => {
    const manyLines = Array.from({ length: 6_100 }, () => "auth required pam_unix.so").join("\n");
    const triage = triageEvidence(manyLines, options());

    expect(triage.stats.truncated).toBe(true);
    expect(triage.stats.evidenceLines).toBe(6_000);
    expect(triage.findings.at(-1)?.code).toBe("EVIDENCE_TRUNCATED");
    expect(triage.stats.findings).toBe(1);
    expect(triage.report).toContain("EVIDENCE_TRUNCATED");

    const second = triageEvidence(manyLines, options());
    expect(second.json).toBe(triage.json);
  });
});
