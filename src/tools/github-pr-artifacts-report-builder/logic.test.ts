import { describe, expect, it } from "vitest";
import {
  buildCliSnippet,
  buildReport,
  buildRestSnippet,
  classifyRun,
  DEFAULT_CONFIG,
  escapeHtml,
  MAX_BENCHMARK_CHARS,
  MAX_BENCHMARK_RUNS,
  normalizeArtifactBase,
  parseBenchmark,
  parseDiff,
  type ReportConfig,
  SAMPLE_BENCHMARK,
  SAMPLE_CONFIG,
  SAMPLE_DIFF,
  sanitizeReportConfig,
  validateArtifactBase,
} from "./logic";

function config(overrides: Partial<ReportConfig> = {}): ReportConfig {
  return { ...SAMPLE_CONFIG, ...overrides };
}

describe("github-pr-artifacts-report-builder logic", () => {
  it("builds the sample report with classification, diff stats, and a self-contained HTML file", () => {
    const result = buildReport({
      config: SAMPLE_CONFIG,
      benchmarkText: SAMPLE_BENCHMARK,
      diffText: SAMPLE_DIFF,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.fileName).toBe("checkout-benchmark-report.html");
    expect(result.stats.benchmarkRuns).toBe(5);
    expect(result.stats.regressions).toBe(1);
    expect(result.stats.improvements).toBe(3);
    expect(result.stats.unchanged).toBe(1);
    expect(result.stats.diffFiles).toBe(3);
    expect(result.stats.additions).toBe(11);
    expect(result.stats.deletions).toBe(3);
    expect(result.stats.htmlBytes).toBeGreaterThan(10_000);
    expect(result.html.startsWith("<!doctype html>")).toBe(true);
    expect(result.html).toContain('<html lang="en" data-theme="auto">');
    expect(result.html).toContain("<style>");
    expect(result.html).toContain("<title>Checkout API latency and retry diff</title>");
    expect(result.html).toContain("checkout_api p95");
    expect(result.html).toContain("Regression");
    expect(result.html).toContain("src/checkout/retry.ts");
    expect(result.html).toContain("README.md");
    expect(result.html).toContain("deleted");
    expect(result.html).not.toMatch(/<script[^>]+src=/);
    expect(result.html).not.toMatch(/<link[^>]+rel="stylesheet"/);
    expect(result.html).not.toContain("http://");
    expect(result.html).not.toContain("https://");
    expect(result.warnings).toEqual([]);
  });

  it("parses benchmark CSV with aliases, quoted values, CRLF, and higher-is-better flags", () => {
    const csv = [
      "metric,unit,before,after,higher_is_better",
      '"p95, checkout",ms,118.4,131.2,false',
      "throughput,ops/s,1820,2140,true",
      "empty,ms,,,",
    ].join("\r\n");
    const parsed = parseBenchmark(csv);

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.runs).toHaveLength(3);
    expect(parsed.runs[0]).toEqual({
      name: "p95, checkout",
      unit: "ms",
      baseline: 118.4,
      head: 131.2,
      higherIsBetter: false,
    });
    expect(parsed.runs[1].higherIsBetter).toBe(true);
    expect(parsed.runs[2]).toEqual({
      name: "empty",
      unit: "ms",
      baseline: null,
      head: null,
      higherIsBetter: false,
    });

    const tabbed = parseBenchmark("name\tbaseline\thead\napi\t10\t9\n");
    expect(tabbed.ok).toBe(true);
    if (tabbed.ok) expect(tabbed.runs[0].baseline).toBe(10);
  });

  it("classifies runs at and beyond the threshold and in both directions", () => {
    expect(classifyRun(100, 105, false, 5)).toEqual({ deltaPct: 5, status: "unchanged" });
    expect(classifyRun(100, 105.1, false, 5).status).toBe("regression");
    expect(classifyRun(100, 94.9, false, 5).status).toBe("improvement");
    expect(classifyRun(100, 105.1, true, 5).status).toBe("improvement");
    expect(classifyRun(100, 94, true, 5).status).toBe("regression");
    expect(classifyRun(100, 100, true, 0).status).toBe("unchanged");
    expect(classifyRun(null, 12, true, 5).status).toBe("new");
    expect(classifyRun(12, null, true, 5).status).toBe("removed");
    expect(classifyRun(null, null, false, 5).status).toBe("no-data");
    expect(classifyRun(0, 4, false, 5).status).toBe("regression");
  });

  it("parses renames, binary files, added and deleted files, and plain unified diffs with line numbers", () => {
    const diff = [
      "diff --git a/old name.ts b/new name.ts",
      "similarity index 90%",
      "rename from old name.ts",
      "rename to new name.ts",
      "--- a/old name.ts",
      "+++ b/new name.ts",
      "@@ -1,2 +1,2 @@",
      " keep",
      "-old",
      "+new",
      "diff --git a/logo.png b/logo.png",
      "Binary files a/logo.png and b/logo.png differ",
      "--- a/plain.txt",
      "+++ b/plain.txt",
      "@@ -10 +10 @@",
      "-before",
      "+after",
    ].join("\n");
    const parsed = parseDiff(diff);

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.files).toHaveLength(3);
    const renamed = parsed.files[0];
    expect(renamed.path).toBe("new name.ts");
    expect(renamed.status).toBe("renamed");
    expect(renamed.hunks[0].lines[1]).toEqual({ kind: "del", oldNo: 2, newNo: null, text: "old" });
    expect(renamed.hunks[0].lines[2]).toEqual({ kind: "add", oldNo: null, newNo: 2, text: "new" });
    expect(parsed.files[1].status).toBe("binary");
    expect(parsed.files[1].hunks).toHaveLength(0);
    expect(parsed.files[2].hunks[0].lines[0].oldNo).toBe(10);

    const addedOnly = parseDiff("--- /dev/null\n+++ b/new.ts\n@@ -0,0 +1 @@\n+hello\n");
    expect(addedOnly.ok).toBe(true);
    if (addedOnly.ok) expect(addedOnly.files[0].status).toBe("added");
  });

  it("escapes untrusted titles, metric names, and diff lines so they cannot inject markup or script", () => {
    const evilTitle = "</title><img src=x onerror=alert(1)>";
    const evilBenchmark = JSON.stringify([
      {
        name: '"><script>alert("metric")</script>',
        baseline: 10,
        head: 20,
        unit: "<b>ms</b>",
      },
    ]);
    const evilDiff = [
      "diff --git a/x.js b/x.js",
      "--- a/x.js",
      "+++ b/x.js",
      "@@ -1,1 +1,1 @@",
      "-const a = 1;",
      '+</script><script>alert("diff")</script>',
    ].join("\n");

    const result = buildReport({
      config: config({ title: evilTitle }),
      benchmarkText: evilBenchmark,
      diffText: evilDiff,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.html).not.toContain("<img src=x");
    expect(result.html).not.toContain("<script>alert(");
    expect(result.html).not.toContain("</script><script>alert");
    expect(result.html).toContain("&lt;/title&gt;&lt;img src=x onerror=alert(1)&gt;");
    expect(result.html).toContain("&lt;b&gt;ms&lt;/b&gt;");
    expect(result.html.match(/<script\b/gi)).toHaveLength(1);
    expect(result.html.match(/<\/script>/gi)).toHaveLength(1);
    expect(escapeHtml(`<&>"'`)).toBe("&lt;&amp;&gt;&quot;&#39;");
  });

  it("builds CLI and REST publish snippets with and without a commit SHA", () => {
    const withSha = buildCliSnippet(config(), "checkout report.html");
    expect(withSha).toContain("gh extension install github/gh-pr-artifact");
    expect(withSha).toContain(
      "gh pr-artifact publish 482 --repo 'acme/checkout-api' 'checkout report.html' --commit '3f9c2a7e1b6d4c8f0a2e5d7b9c1f3e5a7b9d1c3f'",
    );

    const rest = buildRestSnippet(config(), "checkout-report.html");
    expect(rest).toContain(
      "jq -n --rawfile body 'checkout-report.html' --arg commit '3f9c2a7e1b6d4c8f0a2e5d7b9c1f3e5a7b9d1c3f' '{type:\"embedded_html\", body:$body, commit_oid:$commit}' > artifact.json",
    );
    expect(rest).toContain(
      "'https://api.github.com/repos/acme/checkout-api/pulls/482/artifacts/checkout-report.html'",
    );
    expect(rest).toContain("X-GitHub-Api-Version: 2026-03-10");
    expect(rest).toContain("Authorization: Bearer $GITHUB_TOKEN");
    expect(rest).toContain("rm -f artifact.json");

    const noShaConfig = config({ commitSha: "" });
    const noShaCli = buildCliSnippet(noShaConfig, "report.html");
    expect(noShaCli).not.toContain("--commit");
    const noShaRest = buildRestSnippet(noShaConfig, "report one.html");
    expect(noShaRest).not.toContain("commit_oid");
    expect(noShaRest).not.toContain("--arg commit");
    expect(noShaRest).toContain("artifacts/report%20one.html");
  });

  it("validates artifact names against GitHub identifier rules", () => {
    expect(validateArtifactBase("benchmark-report_2026.12 final")).toBeNull();
    expect(validateArtifactBase("r\u00e9sum\u00e9-report")).toBeNull();
    expect(validateArtifactBase("20261217")).toContain("digits only");
    expect(validateArtifactBase("-report")).toContain("start and end");
    expect(validateArtifactBase("report.")).toContain("start and end");
    expect(validateArtifactBase("report/one")).toContain("may only contain");
    expect(validateArtifactBase("a".repeat(227))).toContain("226");
    expect(validateArtifactBase("   ")).toContain("required");
    expect(normalizeArtifactBase(" coverage.HTML ")).toBe("coverage");
  });

  it("rejects bad config, bad benchmark JSON, and malformed hunks with field and line details", () => {
    const base = { benchmarkText: SAMPLE_BENCHMARK, diffText: SAMPLE_DIFF };

    const noTitle = buildReport({ ...base, config: config({ title: "  " }) });
    expect(noTitle).toMatchObject({ ok: false, field: "title" });

    const badRepo = buildReport({ ...base, config: config({ repo: "acme" }) });
    expect(badRepo).toMatchObject({ ok: false, field: "repo" });

    const badPr = buildReport({ ...base, config: config({ prNumber: "0" }) });
    expect(badPr).toMatchObject({ ok: false, field: "prNumber" });

    const upperSha = buildReport({ ...base, config: config({ commitSha: "A".repeat(40) }) });
    expect(upperSha).toMatchObject({ ok: false, field: "commitSha" });

    const shortSha = buildReport({ ...base, config: config({ commitSha: "3f9c2a7e" }) });
    expect(shortSha).toMatchObject({ ok: false, field: "commitSha" });

    const badThreshold = buildReport({ ...base, config: config({ thresholdPct: 1001 }) });
    expect(badThreshold).toMatchObject({ ok: false, field: "thresholdPct" });

    const badJson = buildReport({
      config: SAMPLE_CONFIG,
      benchmarkText: "{ nope",
      diffText: "",
    });
    expect(badJson.ok).toBe(false);
    if (!badJson.ok) expect(badJson.error).toContain("Benchmark JSON could not be parsed");

    const badCsvLine = buildReport({
      config: SAMPLE_CONFIG,
      benchmarkText: "name,baseline,head\napi,10,11\nsecond,10,abc\n",
      diffText: "",
    });
    expect(badCsvLine.ok).toBe(false);
    if (!badCsvLine.ok) {
      expect(badCsvLine.field).toBe("benchmark");
      expect(badCsvLine.line).toBe(3);
      expect(badCsvLine.error).toContain("Benchmark line 3");
    }

    const badHunk = buildReport({
      config: SAMPLE_CONFIG,
      benchmarkText: "",
      diffText: "--- a/x\n+++ b/x\n@@ bad header @@\n+x\n",
    });
    expect(badHunk.ok).toBe(false);
    if (!badHunk.ok) {
      expect(badHunk.field).toBe("diff");
      expect(badHunk.line).toBe(3);
    }

    const noInput = buildReport({ config: SAMPLE_CONFIG, benchmarkText: "", diffText: "" });
    expect(noInput.ok).toBe(false);
  });

  it("enforces run, character, and file caps", () => {
    const runs = Array.from({ length: MAX_BENCHMARK_RUNS + 1 }, (_, index) => ({
      name: `metric ${index}`,
      baseline: 1,
      head: 2,
    }));
    const tooManyRuns = parseBenchmark(JSON.stringify(runs));
    expect(tooManyRuns.ok).toBe(false);
    if (!tooManyRuns.ok) expect(tooManyRuns.error).toContain("301 runs");

    const huge = parseBenchmark(`{"runs":[]}${" ".repeat(MAX_BENCHMARK_CHARS)}`);
    expect(huge.ok).toBe(false);
    if (!huge.ok) expect(huge.error).toContain("character limit");

    const files = Array.from({ length: 151 }, (_, index) => {
      return `--- a/f${index}.txt\n+++ b/f${index}.txt\n@@ -1 +1 @@\n-a\n+b\n`;
    }).join("");
    const tooManyFiles = parseDiff(files);
    expect(tooManyFiles.ok).toBe(false);
    if (!tooManyFiles.ok) expect(tooManyFiles.error).toContain("151 files");

    const tooManyLines = parseDiff(
      `--- a/big.txt\n+++ b/big.txt\n@@ -1,6000 +1,6001 @@\n${" ctx\n".repeat(6000)}${"+add\n".repeat(10)}`,
    );
    expect(tooManyLines.ok).toBe(false);
    if (!tooManyLines.ok) expect(tooManyLines.error).toContain("hunk lines");
  });

  it("sanitizes shared config, dropping unknown keys and clamping values", () => {
    const sanitized = sanitizeReportConfig({
      title: `  ${"t".repeat(200)}`,
      artifactName: "a".repeat(300),
      repo: "acme/web",
      prNumber: 12,
      commitSha: "abc",
      thresholdPct: 5000,
      theme: "neon",
      benchmark: "secret metric values",
      diff: "secret diff",
      customTerms: ["drop"],
    });

    expect(sanitized.title).toHaveLength(120);
    expect(sanitized.artifactName).toHaveLength(226);
    expect(sanitized.repo).toBe("acme/web");
    expect(sanitized.prNumber).toBe("");
    expect(sanitized.commitSha).toBe("");
    expect(sanitized.thresholdPct).toBe(1000);
    expect(sanitized.theme).toBe("auto");
    expect(Object.keys(sanitized).sort()).toEqual(Object.keys(DEFAULT_CONFIG).sort());
    expect(JSON.stringify(sanitized)).not.toContain("secret");
    expect(sanitizeReportConfig(null)).toEqual(DEFAULT_CONFIG);
  });

  it("is deterministic for identical input", () => {
    const input = { config: SAMPLE_CONFIG, benchmarkText: SAMPLE_BENCHMARK, diffText: SAMPLE_DIFF };
    const first = buildReport(input);
    const second = buildReport(input);
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    if (first.ok && second.ok) {
      expect(first.html).toBe(second.html);
      expect(first.stats).toEqual(second.stats);
    }
  });
});
