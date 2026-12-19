import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { SAMPLE_BENCHMARK, SAMPLE_DIFF } from "./logic";
import { toolDefinition } from "./mcp";

describe("github-pr-artifacts-report-builder MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "github-pr-artifacts-report-builder")).toEqual(
      [],
    );
  });

  it("builds an escaped self-contained report with publish snippets", async () => {
    const result = await toolDefinition.execute({
      title: "Checkout <benchmark> & diff",
      artifactName: "checkout-report",
      repo: "acme/checkout-api",
      prNumber: "482",
      commitSha: "3f9c2a7e1b6d4c8f0a2e5d7b9c1f3e5a7b9d1c3f",
      benchmark: SAMPLE_BENCHMARK,
      diff: SAMPLE_DIFF,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const data = result.data as {
      html: string;
      fileName: string;
      cliSnippet: string;
      restSnippet: string;
      stats: { regressions: number; diffFiles: number; htmlBytes: number };
    };
    expect(data.fileName).toBe("checkout-report.html");
    expect(data.stats.regressions).toBe(1);
    expect(data.stats.diffFiles).toBe(3);
    expect(data.stats.htmlBytes).toBeGreaterThan(10_000);
    expect(data.html).toContain("&lt;benchmark&gt; &amp; diff");
    expect(data.html).not.toContain("<benchmark>");
    expect(data.cliSnippet).toContain("gh pr-artifact publish 482");
    expect(data.restSnippet).toContain(
      "https://api.github.com/repos/acme/checkout-api/pulls/482/artifacts/checkout-report.html",
    );
    expect(result.stats).toMatchObject({
      benchmarkRuns: 5,
      regressions: 1,
      diffFiles: 3,
      fileName: "checkout-report.html",
    });
  });

  it("accepts CSV benchmarks with default theme and threshold", async () => {
    const result = await toolDefinition.execute({
      repo: "acme/api",
      prNumber: "7",
      benchmark: "name,baseline,head,unit\np95,100,120,ms\ncache,50,40,ms\n",
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      const data = result.data as {
        stats: { benchmarkRuns: number; regressions: number; improvements: number };
      };
      expect(data.stats.benchmarkRuns).toBe(2);
      expect(data.stats.regressions).toBe(1);
      expect(data.stats.improvements).toBe(1);
    }
  });

  it("rejects invalid config fields with a field name", async () => {
    const badSha = await toolDefinition.execute({
      repo: "acme/api",
      prNumber: "7",
      commitSha: "not-a-sha",
      diff: SAMPLE_DIFF,
    });
    expect(badSha.ok).toBe(false);
    if (!badSha.ok) expect(badSha.field).toBe("commitSha");

    const badThreshold = await toolDefinition.execute({
      repo: "acme/api",
      prNumber: "7",
      thresholdPct: -1,
      diff: SAMPLE_DIFF,
    });
    expect(badThreshold.ok).toBe(false);
    if (!badThreshold.ok) expect(badThreshold.field).toBe("thresholdPct");

    const missingRepo = await toolDefinition.execute({ prNumber: "7", diff: SAMPLE_DIFF });
    expect(missingRepo.ok).toBe(false);
    if (!missingRepo.ok) expect(missingRepo.field).toBe("repo");
  });

  it("rejects a benchmark line error with a line number and blocks input over the byte cap", async () => {
    const badLine = await toolDefinition.execute({
      repo: "acme/api",
      prNumber: "7",
      benchmark: "name,baseline,head\np95,100,oops\n",
    });
    expect(badLine.ok).toBe(false);
    if (!badLine.ok) {
      expect(badLine.field).toBe("benchmark");
      expect(badLine.line).toBe(2);
    }

    const tooLarge = await toolDefinition.execute({
      repo: "acme/api",
      prNumber: "7",
      diff: "x".repeat(toolDefinition.maxInputBytes + 1),
    });
    expect(tooLarge.ok).toBe(false);
    if (!tooLarge.ok) expect(tooLarge.error).toContain("limit");
  });
});
