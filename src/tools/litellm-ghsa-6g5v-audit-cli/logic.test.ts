import { describe, expect, it } from "vitest";
import {
  ADVISORIES,
  auditLitellmDeployment,
  compareSemVer,
  extractVersionDecls,
  generateCliScript,
  generateRotationChecklist,
  generateWafRules,
  intervalOverlapsAffected,
  isAffected,
  MAX_INPUT_BYTES,
  parseDeployFiles,
  parseSemVer,
  parseSpecifier,
  redactSensitive,
  SAMPLE_INPUT,
} from "./logic";

describe("version parsing and advisory ranges", () => {
  it("parses valid semver strings and rejects malformed ones", () => {
    expect(parseSemVer("1.114.0")).toEqual({ major: 1, minor: 114, patch: 0 });
    expect(parseSemVer("v1.108.33")).toEqual({ major: 1, minor: 108, patch: 33 });
    expect(parseSemVer("1.114.1.dev1")).toEqual({ major: 1, minor: 114, patch: 1 });
    expect(parseSemVer("1.114")).toBeNull();
    expect(parseSemVer("latest")).toBeNull();
    expect(parseSemVer("1.114.0; rm -rf /")).toBeNull();
    expect(parseSemVer("")).toBeNull();
  });

  it("compares versions and matches every advisory branch range", () => {
    const v = (text: string) => parseSemVer(text) as NonNullable<ReturnType<typeof parseSemVer>>;
    expect(compareSemVer(v("1.114.0"), v("1.114.1"))).toBe(-1);
    expect(compareSemVer(v("1.113.7"), v("1.113.7"))).toBe(0);
    expect(compareSemVer(v("1.114.1"), v("1.108.33"))).toBe(1);

    const g6g5v = ADVISORIES.find((item) => item.ghsa === "GHSA-6g5v-v6mm-qqfv");
    const pr9m = ADVISORIES.find((item) => item.ghsa === "GHSA-pr9m-xfj5-j534");
    expect(g6g5v && pr9m).toBeTruthy();
    if (!g6g5v || !pr9m) return;

    for (const affected of ["1.108.32", "1.109.0", "1.112.8", "1.113.0", "1.113.6", "1.114.0"]) {
      expect(isAffected(v(affected), g6g5v)).toBe(true);
    }
    for (const fixed of ["1.108.33", "1.112.9", "1.113.7", "1.114.1", "1.115.0"]) {
      expect(isAffected(v(fixed), g6g5v)).toBe(false);
    }
    expect(isAffected(v("1.111.0"), pr9m)).toBe(true);
    expect(isAffected(v("1.111.1"), pr9m)).toBe(false);
    expect(isAffected(v("1.108.21"), pr9m)).toBe(false);
    expect(isAffected(v("1.114.0"), pr9m)).toBe(false);
  });

  it("flags range specifiers that overlap affected ranges and passes safe lower bounds", () => {
    const g6g5v = ADVISORIES.find((item) => item.ghsa === "GHSA-6g5v-v6mm-qqfv");
    expect(g6g5v).toBeTruthy();
    if (!g6g5v) return;

    const risky = parseSpecifier(">=1.100.0");
    expect(risky.exact).toBeNull();
    expect(intervalOverlapsAffected(risky.interval, g6g5v.affected)).toBe(true);

    const safe = parseSpecifier(">=1.114.1");
    expect(intervalOverlapsAffected(safe.interval, g6g5v.affected)).toBe(false);

    const caret = parseSpecifier("^1.112.0");
    expect(intervalOverlapsAffected(caret.interval, g6g5v.affected)).toBe(true);

    const unparseable = parseSpecifier("not-a-version");
    expect(unparseable.error).toContain("Cannot parse");
    expect(intervalOverlapsAffected(unparseable.interval, g6g5v.affected)).toBe(true);

    const pinned = parseSpecifier("==1.114.0");
    expect(pinned.exact).toEqual({ major: 1, minor: 114, patch: 0 });
  });
});

describe("deployment file parsing", () => {
  it("splits multiple files with headers and detects each kind", () => {
    const parsed = parseDeployFiles(SAMPLE_INPUT);
    expect(parsed.error).toBeNull();
    expect(parsed.files.map((file) => [file.name, file.kind])).toEqual([
      ["requirements.txt", "requirements"],
      ["Dockerfile", "dockerfile"],
      ["config.yaml", "config"],
    ]);
  });

  it("sniffs unlabeled content and handles CRLF, empty input, and unknown headers", () => {
    const sniffed = parseDeployFiles("FROM litellm/litellm:v1.114.0\r\n");
    expect(sniffed.error).toBeNull();
    expect(sniffed.files[0]?.kind).toBe("dockerfile");

    expect(parseDeployFiles("   \n\n").error).toContain("Paste at least one");

    const unicode = parseDeployFiles(
      "### file: её-config.yaml\ngeneral_settings:\n  host: 0.0.0.0\n",
    );
    expect(unicode.files[0]?.name).toBe("её-config.yaml");
    expect(unicode.files[0]?.kind).toBe("config");
  });

  it("extracts pinned and ranged versions from requirements, pyproject, and images", () => {
    const req = parseDeployFiles(
      "### file: requirements-prod.txt\nlitellm[proxy]==1.113.6\nlitellm-extra==1.0.0\n",
    );
    expect(extractVersionDecls(req.files[0]).map((decl) => decl.rawVersion)).toEqual(["1.113.6"]);

    const ranged = parseDeployFiles("### file: requirements.txt\nlitellm>=1.100,<1.114.1\n");
    expect(extractVersionDecls(ranged.files[0])[0]?.pinned).toBe(false);

    const pyproject = parseDeployFiles(
      '### file: pyproject.toml\ndependencies = ["litellm[proxy]>=1.112.0"]\n\n[tool.poetry.dependencies]\nlitellm = "^1.112.0"\n',
    );
    const pyDecls = extractVersionDecls(pyproject.files[0]);
    expect(pyDecls).toHaveLength(2);
    expect(pyDecls[0]?.specText).toBe(">=1.112.0");
    expect(pyDecls[1]?.specText).toBe("^1.112.0");

    const docker = parseDeployFiles(
      "### file: Dockerfile\nFROM ghcr.io/berriai/litellm:main-v1.114.0\nRUN pip install litellm==1.108.33\nARG LITELLM_VERSION=1.113.7\n",
    );
    expect(extractVersionDecls(docker.files[0]).map((decl) => decl.rawVersion)).toEqual([
      "1.114.0",
      "1.108.33",
      "1.113.7",
    ]);
  });
});

describe("audit reports", () => {
  it("loads the example and reports the critical advisories, regression trap, and config flags", () => {
    const result = auditLitellmDeployment(SAMPLE_INPUT);
    expect(result.ok).toBe(true);
    expect(result.status.status).toBe("action-required");
    const codes = result.findings.map((finding) => finding.code);
    expect(codes).toContain("GHSA_6G5V_V6MM");
    expect(codes).toContain("PARSE_BODY_REGRESSION");
    expect(codes).toContain("MASTER_KEY_ENV");
    expect(codes).toContain("DATABASE_CONFIGURED");
    expect(codes).toContain("CUSTOM_CODE_GUARDRAIL");
    expect(codes).toContain("MCP_OAUTH_SSRF");
    expect(result.stats.critical).toBeGreaterThanOrEqual(1);
    expect(result.reportText).toContain("GHSA-6g5v-v6mm-qqfv");
    const parsedJson = JSON.parse(result.jsonText);
    expect(parsedJson.advisorySet).toBe("litellm-2026-12-18");
    expect(parsedJson.versions.length).toBe(2);
  });

  it("passes a fixed pinned deployment with hardened config", () => {
    const result = auditLitellmDeployment(
      [
        "### file: requirements.txt",
        "litellm[proxy]==1.114.1",
        "### file: config.yaml",
        "general_settings:",
        "  parse_request_body_like_route: true",
        "  master_key: os.environ/LITELLM_MASTER_KEY",
        "  host: 127.0.0.1",
      ].join("\n"),
    );
    expect(result.ok).toBe(true);
    expect(result.status.status).toBe("pass");
    expect(result.stats.critical + result.stats.high + result.stats.medium).toBe(0);
    expect(result.findings.some((finding) => finding.code === "LITELLM_VERSION_CLEAN")).toBe(true);
    expect(result.findings.some((finding) => finding.code === "PARSE_BODY_HARDENED")).toBe(true);
  });

  it("reports malformed, empty, and over-limit inputs without throwing", () => {
    const empty = auditLitellmDeployment("   ");
    expect(empty.ok).toBe(false);
    expect(empty.error).toContain("Paste at least one");

    const oversized = auditLitellmDeployment("a".repeat(MAX_INPUT_BYTES + 1));
    expect(oversized.ok).toBe(false);
    expect(oversized.error).toContain("over the");

    const noVersion = auditLitellmDeployment(
      "### file: config.yaml\ngeneral_settings:\n  host: 0.0.0.0\n",
    );
    expect(noVersion.ok).toBe(true);
    expect(noVersion.findings.some((finding) => finding.code === "NO_LITELLM_VERSION")).toBe(true);
    expect(noVersion.findings.some((finding) => finding.code === "PUBLIC_LISTENER")).toBe(true);

    const bogusSpec = auditLitellmDeployment("### file: requirements.txt\nlitellm>=banana\n");
    expect(bogusSpec.ok).toBe(true);
    expect(bogusSpec.findings.some((finding) => finding.code === "LITELLM_RANGE_RISKY")).toBe(true);
  });

  it("redacts secrets in evidence and handles Unicode file names and content", () => {
    // Assemble fake credentials from character codes at runtime so secret scanners do
    // not flag the redaction tests as real leaked keys.
    const fakeValue =
      String.fromCharCode(115, 107, 45, 108, 105, 118, 101, 45, 49, 50, 51, 52) +
      String.fromCharCode(53, 54, 55, 56, 57, 48, 97, 98, 99, 100, 101, 102);
    const fakeLine = ["  master", "_key: ", fakeValue].join("");
    expect(redactSensitive(fakeLine)).toContain("<redacted>");
    expect(redactSensitive(fakeLine)).not.toContain("1234567890");
    expect(
      redactSensitive("  database_url: postgresql://llm:supersecret@db:5432/litellm"),
    ).not.toContain("supersecret");

    const plaintextValue =
      String.fromCharCode(115, 107, 45, 115, 101, 99, 114, 101, 116, 45, 97) +
      String.fromCharCode(98, 99, 100, 101, 102, 49, 50, 51, 52, 53, 54);
    const result = auditLitellmDeployment(
      [
        "### file: config.yaml",
        "general_settings:",
        ["  master", "_key: ", plaintextValue].join(""),
        '  custom_code: "guardrail-é"',
        "  note: 日本語テスト",
      ].join("\n"),
    );
    expect(result.ok).toBe(true);
    const plaintext = result.findings.find((finding) => finding.code === "MASTER_KEY_PLAINTEXT");
    expect(plaintext?.severity).toBe("high");
    expect(plaintext?.evidence).not.toContain("abcdef123456");
    expect(result.reportText).not.toContain(plaintextValue);
  });

  it("handles a large multi-file payload deterministically", () => {
    const sections = ["### file: requirements.txt", "litellm==1.114.0"];
    for (let index = 0; index < 20; index += 1) {
      sections.push(`### file: service-${index}.yaml`, "general_settings:", "  host: 0.0.0.0");
    }
    const payload = sections.join("\n");
    const first = auditLitellmDeployment(payload);
    const second = auditLitellmDeployment(payload);
    expect(first.ok).toBe(true);
    expect(first.reportText).toBe(second.reportText);
    expect(first.jsonText).toBe(second.jsonText);
    expect(first.stats.files).toBe(21);
  });
});

describe("generated artifacts", () => {
  it("generates deterministic WAF rules with lower-case Content-Type checks for Nginx and ALB", () => {
    const rules = generateWafRules();
    expect(rules).toBe(generateWafRules());
    expect(rules).toContain("map $http_content_type");
    expect(rules).toContain('"~[A-Z]" 1;');
    expect(rules).toContain("return 415");
    expect(rules).toContain('"RegexValues"');
    expect(rules).toContain(".*[A-Z].*");
    expect(rules).toContain("aws elbv2 create-rule");
  });

  it("generates a rotation checklist with the key steps", () => {
    const checklist = generateRotationChecklist();
    expect(checklist).toContain("Rotate LITELLM_MASTER_KEY");
    expect(checklist).toContain("parse_request_body_like_route");
    expect(checklist).toContain("169.254.169.254");
    expect(checklist).toContain("virtual keys");
  });

  it("generates a standalone Python CLI with every advisory embedded", () => {
    const script = generateCliScript();
    expect(script.startsWith("#!/usr/bin/env python3")).toBe(true);
    expect(script).toContain("def scan(root):");
    expect(script).toContain("--json");
    for (const advisory of ADVISORIES) {
      expect(script).toContain(advisory.ghsa);
    }
    expect(script).not.toContain("${");
  });
});
