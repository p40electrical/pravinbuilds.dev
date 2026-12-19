import { describe, expect, it } from "vitest";
import {
  type AuditReport,
  auditLockfile,
  parseReleaseDates,
  SAMPLE_LOCKFILE,
  SAMPLE_RELEASE_DATES,
} from "./logic";

const h1 = (char: string) => `h1:${char.repeat(43)}=`;
const zh = (char: string) => `zh:${char.repeat(64)}`;

const pinnedLockfile = `provider "registry.terraform.io/hashicorp/aws" {
  version     = "5.84.0"
  constraints = "~> 5.0"
  hashes = [
    "${h1("A")}",
    "${zh("a")}",
  ]
}
`;

describe("auditLockfile", () => {
  it("accepts a pinned provider with valid h1 and zh hashes", () => {
    const result = auditLockfile(pinnedLockfile, { cutoffDate: "2026-12-07" }) as AuditReport;
    expect(result.ok).toBe(true);
    expect(result.verdict).toBe("review"); // unknown release date is reported as info
    const provider = result.providers[0];
    expect(provider.source).toBe("registry.terraform.io/hashicorp/aws");
    expect(provider.version).toBe("5.84.0");
    expect(provider.pinned).toBe(true);
    expect(provider.hashes.h1).toBe(1);
    expect(provider.hashes.zh).toBe(1);
    expect(provider.releaseStatus).toBe("unknown");
    expect(provider.findings.map((f) => f.code)).toEqual(["RELEASE_DATE_UNKNOWN"]);
  });

  it("passes with no findings when release date is on or before the cutoff", () => {
    const result = auditLockfile(pinnedLockfile, {
      cutoffDate: "2026-12-07",
      releaseDatesText: "hashicorp/aws 5.84.0 2026-11-18",
    }) as AuditReport;
    expect(result.ok).toBe(true);
    expect(result.verdict).toBe("pass");
    expect(result.summary).toMatchObject({
      providers: 1,
      pinned: 1,
      unpinned: 0,
      postCutoff: 0,
      high: 0,
    });
    expect(result.providers[0].releaseStatus).toBe("on-or-before-cutoff");
  });

  it("normalizes short provider addresses and comments with unicode", () => {
    const input = `# 锁文件 — audit note ✓\n/* block comment */\nprovider "hashicorp/aws" {\n  version = "5.84.0" // pinned\n  constraints = "= 5.84.0"\n  hashes = ["${h1("Z")}"]\n}\n`;
    const result = auditLockfile(input) as AuditReport;
    expect(result.ok).toBe(true);
    expect(result.providers[0].source).toBe("registry.terraform.io/hashicorp/aws");
    expect(result.providers[0].pinned).toBe(true);
    expect(result.cutoffDate).toBeNull();
    expect(result.verdict).toBe("pass");
  });

  it("flags unpinned providers, unbounded constraints, and missing h1 hashes", () => {
    const input = `provider "registry.terraform.io/hashicorp/null" {
  version = "3.2.4"
  hashes = ["${zh("b")}"]
}

provider "registry.terraform.io/hashicorp/random" {
  version     = "3.7.2"
  constraints = ">= 3.0"
  hashes = ["${h1("B")}"]
}
`;
    const result = auditLockfile(input) as AuditReport;
    expect(result.ok).toBe(true);
    expect(result.verdict).toBe("fail");
    const nullProvider = result.providers.find((p) => p.source.endsWith("/null"));
    const randomProvider = result.providers.find((p) => p.source.endsWith("/random"));
    expect(nullProvider?.pinned).toBe(false);
    expect(nullProvider?.findings.map((f) => f.code)).toEqual(
      expect.arrayContaining(["UNPINNED", "MISSING_H1_HASH"]),
    );
    expect(randomProvider?.pinned).toBe(false);
    expect(randomProvider?.findings.map((f) => f.code)).toContain("UNBOUNDED_CONSTRAINT");
    expect(result.summary.unpinned).toBe(2);
  });

  it("flags releases after the cutoff date and leaves unknown dates as info", () => {
    const input = `${pinnedLockfile}
provider "registry.terraform.io/hashicorp/null" {
  version     = "3.2.4"
  constraints = "= 3.2.4"
  hashes = ["${h1("C")}"]
}
`;
    const result = auditLockfile(input, {
      cutoffDate: "2026-12-07",
      releaseDatesText: "registry.terraform.io/hashicorp/aws@5.84.0 2026-12-10",
    }) as AuditReport;
    expect(result.ok).toBe(true);
    expect(result.verdict).toBe("fail");
    expect(result.summary.postCutoff).toBe(1);
    expect(result.providers[0].releaseStatus).toBe("post-cutoff");
    expect(
      result.findings.some((f) => f.code === "POST_CUTOFF_RELEASE" && f.severity === "high"),
    ).toBe(true);
    expect(
      result.findings.some((f) => f.code === "RELEASE_DATE_UNKNOWN" && f.severity === "info"),
    ).toBe(true);
  });

  it("flags malformed hashes, duplicates, and duplicate provider blocks", () => {
    const input = `provider "registry.terraform.io/hashicorp/aws" {
  version     = "5.84.0"
  constraints = "~> 5.0"
  hashes = [
    "h1:too-short",
    "${zh("a")}",
    "${zh("a")}",
    "md5:deadbeef",
  ]
}

provider "registry.terraform.io/hashicorp/aws" {
  version     = "5.84.0"
  constraints = "~> 5.0"
  hashes = ["${h1("A")}"]
}
`;
    const result = auditLockfile(input) as AuditReport;
    expect(result.ok).toBe(true);
    expect(result.verdict).toBe("fail");
    const first = result.providers[0];
    expect(first.hashes.invalid).toBe(1);
    expect(first.hashes.duplicates).toBe(1);
    expect(first.hashes.other).toBe(1);
    expect(first.findings.map((f) => f.code)).toEqual(
      expect.arrayContaining(["INVALID_HASH", "DUPLICATE_HASH", "UNSUPPORTED_HASH"]),
    );
    expect(result.providers[1].findings.map((f) => f.code)).toContain("DUPLICATE_PROVIDER");
  });

  it("returns line and column for malformed lockfiles", () => {
    const unclosed = `provider "registry.terraform.io/hashicorp/aws" {\n  version = "5.84.0"\n  hashes = ["${h1("A")}"]\n`;
    const unclosedResult = auditLockfile(unclosed);
    expect(unclosedResult.ok).toBe(false);
    if (!unclosedResult.ok) {
      expect(unclosedResult.error).toMatch(/Unterminated provider block/);
      expect(unclosedResult.line).toBe(1);
      expect(unclosedResult.column).toBe(10);
    }

    const badString = `provider "registry.terraform.io/hashicorp/aws" {\n  version = "5.84.0\n}\n`;
    const badStringResult = auditLockfile(badString);
    expect(badStringResult.ok).toBe(false);
    if (!badStringResult.ok) {
      expect(badStringResult.error).toMatch(/Unterminated string/);
      expect(badStringResult.line).toBe(2);
      expect(badStringResult.column).toBe(13);
    }

    const unexpected = `provider "registry.terraform.io/hashicorp/aws" {\n  version = "5.84.0"\n}\nmodule "x" {}\n`;
    const unexpectedResult = auditLockfile(unexpected);
    expect(unexpectedResult.ok).toBe(false);
    if (!unexpectedResult.ok) {
      expect(unexpectedResult.line).toBe(4);
      expect(unexpectedResult.column).toBe(1);
    }
  });

  it("rejects empty input, input without provider blocks, invalid cutoff, and oversized payloads", () => {
    expect(auditLockfile("   \n").ok).toBe(false);
    const noBlocks = auditLockfile("# empty lockfile\n");
    expect(noBlocks.ok).toBe(false);

    const badCutoff = auditLockfile(pinnedLockfile, { cutoffDate: "2026-02-30" });
    expect(badCutoff.ok).toBe(false);
    if (!badCutoff.ok) expect(badCutoff.error).toMatch(/Cutoff date/);

    const tooLarge = auditLockfile(`provider "hashicorp/aws" {\n${"#".repeat(600 * 1024)}\n}`);
    expect(tooLarge.ok).toBe(false);
    if (!tooLarge.ok) expect(tooLarge.error).toMatch(/too large/);
  });

  it("handles a large lockfile with many providers without dropping any", () => {
    const blocks: string[] = [];
    for (let i = 0; i < 300; i++) {
      blocks.push(`provider "registry.terraform.io/acme/service${i}" {
  version     = "1.2.${i}"
  constraints = "~> 1.2"
  hashes = [
    "${h1("A")}",
    "${zh("b")}",
  ]
}`);
    }
    const result = auditLockfile(blocks.join("\n\n")) as AuditReport;
    expect(result.ok).toBe(true);
    expect(result.summary.providers).toBe(300);
    expect(result.summary.pinned).toBe(300);
    expect(result.verdict).toBe("pass");
  });

  it("audits the built-in sample with the expected failures", () => {
    const result = auditLockfile(SAMPLE_LOCKFILE, {
      cutoffDate: "2026-12-07",
      releaseDatesText: SAMPLE_RELEASE_DATES,
    }) as AuditReport;
    expect(result.ok).toBe(true);
    expect(result.verdict).toBe("fail");
    expect(result.summary.providers).toBe(3);
    expect(result.summary.pinned).toBe(1);
    expect(result.summary.unpinned).toBe(2);
    expect(result.summary.postCutoff).toBe(2);
    expect(result.findings.map((f) => f.code)).toEqual(
      expect.arrayContaining([
        "UNPINNED",
        "UNBOUNDED_CONSTRAINT",
        "MISSING_H1_HASH",
        "POST_CUTOFF_RELEASE",
      ]),
    );
  });
});

describe("parseReleaseDates", () => {
  it("parses line format, JSON object, and JSON array metadata", () => {
    const lines = parseReleaseDates(
      "# comment\nhashicorp/aws 5.84.0 2026-11-18\nregistry.terraform.io/hashicorp/null@3.2.4 2026-12-10 # note\n",
    );
    expect(lines.ok).toBe(true);
    if (lines.ok) {
      expect(lines.dates.get("registry.terraform.io/hashicorp/aws@5.84.0")).toBe("2026-11-18");
      expect(lines.dates.get("registry.terraform.io/hashicorp/null@3.2.4")).toBe("2026-12-10");
    }

    const jsonObject = parseReleaseDates('{"hashicorp/aws@5.84.0":"2026-11-18"}');
    expect(jsonObject.ok).toBe(true);
    if (jsonObject.ok) {
      expect(jsonObject.dates.get("registry.terraform.io/hashicorp/aws@5.84.0")).toBe("2026-11-18");
    }

    const jsonArray = parseReleaseDates(
      '[{"source":"hashicorp/random","version":"v3.7.2","date":"2026-12-12"}]',
    );
    expect(jsonArray.ok).toBe(true);
    if (jsonArray.ok) {
      expect(jsonArray.dates.get("registry.terraform.io/hashicorp/random@3.7.2")).toBe(
        "2026-12-12",
      );
    }
  });

  it("reports line numbers for malformed release metadata", () => {
    const badLine = parseReleaseDates("hashicorp/aws@5.84.0 2026-11-18\nnonsense");
    expect(badLine.ok).toBe(false);
    if (!badLine.ok) expect(badLine.line).toBe(2);

    const badDate = parseReleaseDates("hashicorp/aws@5.84.0 2026-13-01");
    expect(badDate.ok).toBe(false);
    if (!badDate.ok) expect(badDate.error).toMatch(/Invalid date/);

    const badJson = parseReleaseDates("{not json");
    expect(badJson.ok).toBe(false);
  });
});
