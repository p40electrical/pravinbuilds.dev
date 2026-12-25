import { describe, expect, it } from "vitest";
import {
  auditSsh,
  detectFileRole,
  formatSummaryLine,
  generateFixScript,
  isExperimentalKeyType,
  isPqKeyType,
  MAX_FILES,
  MAX_FINDINGS,
  parseFilesText,
  parseSshQKey,
  parseVersion,
  SAMPLE_FILES_TEXT,
  SAMPLE_QKEY,
  SAMPLE_VERSION,
  sampleFiles,
  versionAtLeast,
} from "./logic";

const ED_KEY = "AAAAC3NzaC1lZDI1NTE5AAAAIGNYgm/8BnQtYUvEuKYVv0k7zbhdJO7P+EdZMOlMqVVb"; // gitleaks:allow (synthetic Ed25519 public key fixture)
const PQ_KEY =
  "AAAAE3NzaC1tbGRzYTQ0LWVkMjU1MTkAAAVA2xOEEJMkk3wAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

describe("version and algorithm parsing", () => {
  it("parses OpenSSH version strings and compares them with 10.6", () => {
    const v106 = parseVersion("OpenSSH_10.6p1, OpenSSL 3.5.1");
    expect(v106).toEqual({
      major: 10,
      minor: 6,
      patch: 1,
      raw: "OpenSSH_10.6p1, OpenSSL 3.5.1",
    });
    expect(versionAtLeast(v106, 10, 6)).toBe(true);

    const v105 = parseVersion("OpenSSH_10.5p1 Ubuntu-6ubuntu0.1, OpenSSL 3.5.1 1 Jul 2025");
    expect(v105?.major).toBe(10);
    expect(v105?.minor).toBe(5);
    expect(v105?.patch).toBe(1);
    expect(versionAtLeast(v105, 10, 6)).toBe(false);

    expect(parseVersion("OpenSSH_9.6p1 Ubuntu-3ubuntu13.14")?.minor).toBe(6);
    expect(parseVersion("10.6")?.minor).toBe(6);
    expect(parseVersion("not a version")).toBeNull();
    expect(parseVersion("")).toBeNull();
    expect(parseVersion(undefined)).toBeNull();
    expect(versionAtLeast(null, 10, 6)).toBe(false);
  });

  it("parses ssh -Q key output and removes duplicates", () => {
    const tokens = parseSshQKey(
      "ssh-ed25519\nssh-mldsa44-ed25519\nssh-mldsa44-ed25519\nnot valid!\r\n",
    );
    expect(tokens).toEqual(["ssh-ed25519", "ssh-mldsa44-ed25519"]);
    expect(parseSshQKey("")).toEqual([]);
    expect(parseSshQKey(undefined)).toEqual([]);
    expect(isPqKeyType("ssh-mldsa44-ed25519")).toBe(true);
    expect(isPqKeyType("ssh-ed25519")).toBe(false);
    expect(isExperimentalKeyType("ssh-mldsa44-ed25519@openssh.com")).toBe(true);
  });
});

describe("file splitting and role detection", () => {
  it("splits files on ### file headers and sniffs raw pasted content", () => {
    const parsed = parseFilesText(SAMPLE_FILES_TEXT);
    expect(parsed.ok).toBe(true);
    expect(parsed.files.map((file) => file.path)).toEqual([
      "~/.ssh/known_hosts",
      "~/.ssh/authorized_keys",
      "~/.ssh/config",
      "~/.ssh/id_ed25519",
    ]);

    const rawKnownHosts = `example.com ssh-ed25519 ${ED_KEY}\n`;
    const sniffedKnown = parseFilesText(rawKnownHosts);
    expect(sniffedKnown.ok).toBe(true);
    expect(sniffedKnown.files[0]?.path).toBe("~/.ssh/known_hosts");

    const rawAuthorized = parseFilesText(`ssh-ed25519 ${ED_KEY} me@host\n`);
    expect(rawAuthorized.files[0]?.path).toBe("~/.ssh/authorized_keys");

    const rawConfig = parseFilesText("Host *\n  HostKeyAlgorithms ssh-ed25519\n");
    expect(rawConfig.files[0]?.path).toBe("~/.ssh/config");
  });

  it("handles CRLF, BOM, unicode names, empty input, and too many files", () => {
    const crlf = parseFilesText(
      `\uFEFF### file: ~/.ssh/known_hosts\r\nexample.com ssh-ed25519 ${ED_KEY}\r\n`,
    );
    expect(crlf.ok).toBe(true);
    expect(crlf.files[0]?.content).not.toContain("\r");

    const unicode = parseFilesText(
      `### file: ~/.ssh/known_hosts-résumé\nexample.com ssh-ed25519 ${ED_KEY}`,
    );
    expect(unicode.files[0]?.path).toBe("~/.ssh/known_hosts-résumé");

    expect(parseFilesText("   \n\n").ok).toBe(false);
    expect(parseFilesText("### file: known_hosts\n\n").ok).toBe(false);

    const many = Array.from({ length: MAX_FILES + 1 }, (_, index) => `### file: f${index}\nx`).join(
      "\n",
    );
    const tooMany = parseFilesText(many);
    expect(tooMany.ok).toBe(false);
    expect(tooMany.error).toContain("limit");

    expect(detectFileRole("~/.ssh/authorized_keys")).toBe("authorized-keys");
    expect(detectFileRole("/etc/ssh/sshd_config")).toBe("sshd-config");
    expect(detectFileRole("/etc/ssh/ssh_config")).toBe("ssh-config");
    expect(detectFileRole("C:\\Users\\me\\.ssh\\known_hosts")).toBe("known-hosts");
    expect(detectFileRole("~/.ssh/id_ed25519")).toBe("keyfile");
    expect(detectFileRole("~/.ssh/id_ed25519.pub")).toBe("other");
  });
});

describe("auditing migration traps", () => {
  it("flags ssh-mldsa44-ed25519 known_hosts lines that break ssh-keygen -R on pre-10.6 clients", () => {
    const files = [
      { path: "~/.ssh/known_hosts", content: `hf.co ssh-mldsa44-ed25519 ${PQ_KEY}\n` },
    ];
    const old = auditSsh(files, { clientVersion: "OpenSSH_10.5p1 Ubuntu-6ubuntu0.1" });
    expect(old.ok).toBe(true);
    if (!old.ok) return;
    expect(old.pqSupported).toBe(false);
    expect(old.verdict).toBe("high");
    const finding = old.findings.find((item) => item.code === "PQ_KNOWN_HOSTS_BREAKS_SSH_KEYGEN");
    expect(finding?.severity).toBe("high");
    expect(finding?.line).toBe(1);
    expect(finding?.detail).toContain("ssh-keygen -R exits 0");
    expect(old.findings.some((item) => item.code === "CLIENT_PRE_10_6")).toBe(true);

    const modern = auditSsh(files, { clientVersion: "OpenSSH_10.6p1" });
    expect(modern.ok).toBe(true);
    if (!modern.ok) return;
    expect(modern.pqSupported).toBe(true);
    expect(modern.findings.some((item) => item.code === "PQ_KNOWN_HOSTS_BREAKS_SSH_KEYGEN")).toBe(
      false,
    );
    expect(modern.findings.some((item) => item.code === "PQ_HOST_KEY_PRESENT")).toBe(true);
    expect(modern.verdict).toBe("low");

    const unknown = auditSsh(files, {});
    expect(unknown.ok).toBe(true);
    if (!unknown.ok) return;
    expect(unknown.findings.some((item) => item.code === "PQ_KNOWN_HOSTS_UNVERIFIED_CLIENT")).toBe(
      true,
    );
    expect(unknown.findings.some((item) => item.code === "NO_CLIENT_INFO")).toBe(true);
  });

  it("flags experimental @openssh.com ML-DSA names in known_hosts, authorized_keys, and config", () => {
    const result = auditSsh(
      [
        {
          path: "~/.ssh/known_hosts",
          content: `example.com ssh-mldsa44-ed25519@openssh.com ${PQ_KEY}\n`,
        },
        {
          path: "~/.ssh/authorized_keys",
          content: `ssh-mldsa44-ed25519-cert-v01@openssh.com ${PQ_KEY} old@experimental\n`,
        },
        {
          path: "~/.ssh/config",
          content: "Host *\n  HostKeyAlgorithms ssh-mldsa44-ed25519@openssh.com,ssh-ed25519\n",
        },
      ],
      { clientVersion: "OpenSSH_10.6p1" },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const experimental = result.findings.filter((item) => item.code === "EXPERIMENTAL_MLDSA_KEY");
    expect(experimental.length).toBe(3);
    expect(experimental.every((item) => item.severity === "high")).toBe(true);
    expect(result.summary.experimentalKeyLines).toBe(2);
    expect(result.verdict).toBe("high");
  });

  it("explains ssh -Q key experimental-only and missing-PQ cases", () => {
    const experimentalOnly = auditSsh(
      [{ path: "~/.ssh/known_hosts", content: `x.example ssh-ed25519 ${ED_KEY}\n` }],
      { sshQKey: SAMPLE_QKEY },
    );
    expect(experimentalOnly.ok).toBe(true);
    if (!experimentalOnly.ok) return;
    expect(experimentalOnly.findings.some((item) => item.code === "QKEY_EXPERIMENTAL_ONLY")).toBe(
      true,
    );
    expect(experimentalOnly.findings.some((item) => item.code === "QKEY_DSS")).toBe(true);
    expect(experimentalOnly.pqSupported).toBe(false);

    const mismatch = auditSsh(
      [{ path: "known_hosts", content: `x.example ssh-ed25519 ${ED_KEY}\n` }],
      { clientVersion: "OpenSSH_10.6p1", sshQKey: "ssh-ed25519\nssh-rsa" },
    );
    expect(mismatch.ok).toBe(true);
    if (!mismatch.ok) return;
    expect(mismatch.findings.some((item) => item.code === "QKEY_MISSING_PQ")).toBe(true);
    expect(mismatch.pqSupported).toBe(false);
  });

  it("warns on classical Ed25519 fallback in authorized_keys and accepts a PQ key alongside it", () => {
    const classicalOnly = auditSsh(
      [{ path: "~/.ssh/authorized_keys", content: `ssh-ed25519 ${ED_KEY} me@laptop\n` }],
      { clientVersion: "OpenSSH_10.6p1" },
    );
    expect(classicalOnly.ok).toBe(true);
    if (!classicalOnly.ok) return;
    const fallback = classicalOnly.findings.find(
      (item) => item.code === "CLASSICAL_AUTHORIZED_KEY_FALLBACK",
    );
    expect(fallback?.severity).toBe("medium");
    expect(fallback?.line).toBe(1);
    expect(classicalOnly.verdict).toBe("review");

    const withPq = auditSsh(
      [
        {
          path: "~/.ssh/authorized_keys",
          content: `ssh-ed25519 ${ED_KEY} me@laptop\nssh-mldsa44-ed25519 ${PQ_KEY} me@laptop\n`,
        },
      ],
      { clientVersion: "OpenSSH_10.6p1" },
    );
    expect(withPq.ok).toBe(true);
    if (!withPq.ok) return;
    expect(withPq.findings.some((item) => item.code === "CLASSICAL_AUTHORIZED_KEY_FALLBACK")).toBe(
      false,
    );
    expect(withPq.findings.some((item) => item.code === "PQ_USER_KEY_PRESENT")).toBe(true);
    expect(withPq.summary.pqKeyLines).toBe(1);
  });

  it("flags DSA, no-touch-required, RSA info, and malformed lines in authorized_keys", () => {
    const result = auditSsh(
      [
        {
          path: "authorized_keys",
          content: [
            `ssh-dss AAAAB3NzaC1kc3MAAACBAPlaceholderDsaKey deploy`,
            `ssh-rsa AAAAB3NzaC1yc2EAAAADAQABAAABgQExampleRsaKey legacy`,
            `no-touch-required,command="/bin/deploy" ssh-ed25519 ${ED_KEY} ci`,
            `not-a-key line`,
            `ssh-mldsa44-ed25519 ${PQ_KEY} pq@host`,
          ].join("\n"),
        },
      ],
      { clientVersion: "OpenSSH_10.6p1" },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const codes = result.findings.map((item) => item.code);
    expect(codes).toContain("LEGACY_DSS_KEY");
    expect(codes).toContain("RSA_SHA2_NOTE");
    expect(codes).toContain("NO_TOUCH_REQUIRED");
    expect(codes).toContain("INVALID_KEY_LINE");
    expect(result.findings.find((item) => item.code === "INVALID_KEY_LINE")?.line).toBe(4);
    expect(result.findings.find((item) => item.code === "NO_TOUCH_REQUIRED")?.severity).toBe(
      "medium",
    );
  });

  it("checks ssh_config algorithm order, unknown tokens, removals, and sshd HostKey lines", () => {
    const result = auditSsh(
      [
        {
          path: "~/.ssh/config",
          content: [
            "# HostKeyAlgorithms ssh-ed25519",
            "Host gitlab.com",
            "  HostKeyAlgorithms ssh-ed25519,ssh-mldsa44-ed25519",
            "  PubkeyAcceptedAlgorithms ssh-mldsa44-ed25519,ssh-typo-ed25519",
            "Host legacy",
            "  HostKeyAlgorithms -ssh-mldsa44-ed25519,ssh-rsa",
            "Host missing-pq",
            "  PubkeyAcceptedAlgorithms ssh-ed25519",
          ].join("\n"),
        },
        {
          path: "/etc/ssh/sshd_config",
          content: [
            "Port 22",
            "HostKey /etc/ssh/ssh_host_ed25519_key",
            "HostKey /etc/ssh/ssh_host_rsa_key",
          ].join("\n"),
        },
      ],
      { clientVersion: "OpenSSH_10.6p1" },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const codes = result.findings.map((item) => item.code);
    expect(codes).toContain("PQ_LISTED_AFTER_CLASSICAL");
    expect(codes).toContain("UNKNOWN_KEY_TYPE");
    expect(codes).toContain("PQ_ALGORITHM_REMOVED");
    expect(codes).toContain("SSH_RSA_SHA1_LISTED");
    expect(codes).toContain("CLASSICAL_ONLY_ALGORITHMS");
    expect(codes).toContain("SSHD_HOSTKEY_MISSING_PQ");
    const order = result.findings.find((item) => item.code === "PQ_LISTED_AFTER_CLASSICAL");
    expect(order?.line).toBe(3);
    expect(order?.file).toBe("~/.ssh/config");
  });

  it("passes a clean 10.6 migration and handles hashed known_hosts entries", () => {
    const result = auditSsh(
      [
        {
          path: "~/.ssh/known_hosts",
          content: [
            `|1|abc123=|def456= ssh-ed25519 ${ED_KEY}`,
            `|1|abc123=|def456= ssh-mldsa44-ed25519 ${PQ_KEY}`,
          ].join("\n"),
        },
        {
          path: "~/.ssh/authorized_keys",
          content: [
            `ssh-ed25519 ${ED_KEY} fallback@laptop`,
            `ssh-mldsa44-ed25519 ${PQ_KEY} pq@laptop`,
          ].join("\n"),
        },
        {
          path: "~/.ssh/config",
          content: "Host *\n  HostKeyAlgorithms ^ssh-mldsa44-ed25519,ssh-ed25519\n",
        },
      ],
      {
        clientVersion: "OpenSSH_10.6p1",
        sshQKey: `ssh-ed25519\nssh-mldsa44-ed25519`,
      },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(
      result.summary.critical + result.summary.high + result.summary.medium + result.summary.low,
    ).toBe(0);
    expect(result.findings.every((item) => item.severity === "info")).toBe(true);
    expect(result.verdict).toBe("clean");
    expect(result.findings.some((item) => item.code === "KNOWN_HOSTS_UNHASHED")).toBe(false);
    expect(result.summary.pqKeyLines).toBe(2);
    expect(formatSummaryLine(result.summary)).toContain("3 file(s)");
  });

  it("flags unhashed entries, duplicates, invalid lines, and unknown key types", () => {
    const result = auditSsh(
      [
        {
          path: "known_hosts",
          content: [
            `example.com ssh-ed25519 ${ED_KEY}`,
            `example.com ssh-ed25519 ${ED_KEY}`,
            "bad line here",
            `example.com ssh-ed2559 ${ED_KEY}`,
          ].join("\n"),
        },
      ],
      { clientVersion: "OpenSSH_10.6p1" },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const codes = result.findings.map((item) => item.code);
    expect(codes).toContain("KNOWN_HOSTS_UNHASHED");
    expect(codes).toContain("DUPLICATE_KEY_LINE");
    expect(codes).toContain("INVALID_KEY_LINE");
    expect(codes).toContain("UNKNOWN_KEY_TYPE");
    expect(result.findings.find((item) => item.code === "INVALID_KEY_LINE")?.line).toBe(3);
    expect(result.findings.find((item) => item.code === "DUPLICATE_KEY_LINE")?.line).toBe(2);
  });

  it("handles @cert-authority markers and unicode comments without throwing", () => {
    const result = auditSsh(
      [
        {
          path: "known_hosts",
          content: [
            `@cert-authority *.example.com ssh-ed25519 ${ED_KEY} CA コメント`,
            `@revoked evil.example ssh-ed25519 ${ED_KEY}`,
          ].join("\n"),
        },
      ],
      { clientVersion: "OpenSSH_10.6p1" },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.summary.keyLines).toBe(2);
    expect(result.findings.some((item) => item.code === "INVALID_KEY_LINE")).toBe(false);
  });
});

describe("bounds, privacy, and generated artifacts", () => {
  it("rejects empty, oversized, duplicate-path, and too-many-file inputs", () => {
    expect(auditSsh([]).ok).toBe(false);

    const huge = auditSsh([{ path: "known_hosts", content: "x".repeat(600_000) }]);
    expect(huge.ok).toBe(false);
    if (!huge.ok) expect(huge.error).toContain("limit");

    const duplicate = auditSsh([
      { path: "known_hosts", content: `a ssh-ed25519 ${ED_KEY}\n` },
      { path: "known_hosts", content: `b ssh-ed25519 ${ED_KEY}\n` },
    ]);
    expect(duplicate.ok).toBe(false);
    if (!duplicate.ok) expect(duplicate.error).toContain("Duplicate");

    const many = auditSsh(
      Array.from({ length: MAX_FILES + 1 }, (_, index) => ({
        path: `known_hosts.${index}`,
        content: `host${index} ssh-ed25519 ${ED_KEY}\n`,
      })),
    );
    expect(many.ok).toBe(false);
  });

  it("never echoes private key content in the report or JSON", () => {
    const secretBody = "SUPERSECRETPRIVATEKEYBODY1234567890";
    const result = auditSsh(
      [
        {
          path: "~/.ssh/id_ed25519",
          content: `-----BEGIN OPENSSH PRIVATE KEY-----\n${secretBody}\n-----END OPENSSH PRIVATE KEY-----\n`,
        },
        {
          path: "~/.ssh/config",
          content: `Host *\nHostKey ${secretBody}\n`,
        },
      ],
      { clientVersion: "OpenSSH_10.6p1" },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.findings.some((item) => item.code === "PRIVATE_KEY_MATERIAL")).toBe(true);
    expect(result.report).not.toContain(secretBody);
    expect(result.json).not.toContain(secretBody);
    expect(result.script).not.toContain(secretBody);
  });

  it("loads the bundled sample and reports high findings with expected counts", () => {
    const files = sampleFiles();
    expect(files).toHaveLength(4);
    const result = auditSsh(files, { clientVersion: SAMPLE_VERSION, sshQKey: SAMPLE_QKEY });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.summary.files).toBe(4);
    expect(result.summary.high).toBeGreaterThanOrEqual(4);
    expect(result.summary.experimentalKeyLines).toBe(1);
    expect(result.summary.pqKeyLines).toBe(1);
    const codes = result.findings.map((item) => item.code);
    expect(codes).toContain("PQ_KNOWN_HOSTS_BREAKS_SSH_KEYGEN");
    expect(codes).toContain("EXPERIMENTAL_MLDSA_KEY");
    expect(codes).toContain("CLASSICAL_AUTHORIZED_KEY_FALLBACK");
    expect(codes).toContain("PRIVATE_KEY_MATERIAL");
    expect(codes).toContain("QKEY_EXPERIMENTAL_ONLY");
    expect(result.verdict).toBe("high");
    expect(JSON.parse(result.json).verdict).toBe("high");
  });

  it("caps findings and truncates very large files deterministically", () => {
    const lines: string[] = [];
    for (let index = 0; index < 500; index += 1) {
      lines.push(`bad-line-${index}`);
    }
    const payload = [{ path: "known_hosts", content: lines.join("\n") }];
    const first = auditSsh(payload, { clientVersion: "OpenSSH_10.6p1" });
    const second = auditSsh(payload, { clientVersion: "OpenSSH_10.6p1" });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(first.findings.length).toBe(MAX_FINDINGS);
    expect(first.summary.truncatedFindings).toBeGreaterThan(0);
    expect(first.report).toBe(second.report);
    expect(first.json).toBe(second.json);

    const bigLines = Array.from(
      { length: 2_100 },
      (_, index) => `host${index}.example ssh-ed25519 ${ED_KEY}`,
    );
    const truncated = auditSsh([{ path: "known_hosts", content: bigLines.join("\n") }], {
      clientVersion: "OpenSSH_10.6p1",
    });
    expect(truncated.ok).toBe(true);
    if (!truncated.ok) return;
    expect(truncated.findings.some((item) => item.code === "FILE_TRUNCATED")).toBe(true);
  });

  it("generates a dry-run-first bash fix script with no injected content", () => {
    const files = sampleFiles();
    const result = auditSsh(files, { clientVersion: SAMPLE_VERSION, sshQKey: SAMPLE_QKEY });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const script = result.script;
    expect(script.startsWith("#!/usr/bin/env bash")).toBe(true);
    expect(script).toContain("--apply");
    expect(script).toContain("ssh -Q key");
    expect(script).toContain("ssh-keygen -R");
    expect(script).toContain("ssh-mldsa44-ed25519@openssh.com");
    expect(script).toContain("ssh_host_mldsa44_ed25519_key");
    // 10.6+ keeps the standard name and strips only the experimental name.
    expect(script).toContain(
      'types="ssh-mldsa44-ed25519@openssh.com ssh-mldsa44-ed25519-cert-v01@openssh.com"',
    );
    // Pre-10.6 strips both names so ssh-keygen -R can edit the file again.
    expect(script).toContain('types="$PQ_TYPES"');
    expect(script).not.toContain("b3BlbnNzaC1rZXktdjE");
    expect(script).not.toContain("hf.co");
    expect(script).toBe(
      generateFixScript({ clientVersion: SAMPLE_VERSION, sshQKey: SAMPLE_QKEY }, result.findings),
    );

    const plain = generateFixScript({}, []);
    expect(plain).toContain("Client version: unknown");
    expect(plain).not.toContain("hf.co");
  });
});
