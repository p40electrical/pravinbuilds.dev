import { describe, expect, it } from "vitest";
import { MAX_REMOTE_INPUT_BYTES, validateMcpToolDefinition } from "../../lib/mcp-contract";
import { toolDefinition } from "./mcp";

describe("cron-timezone-explainer MCP adapter", () => {
  it("declares a valid, bounded remote-and-stdio definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "cron-timezone-explainer")).toEqual([]);
    expect(toolDefinition.name).toBe("cron_timezone_explainer");
    expect(toolDefinition.exposure).toBe("remote-and-stdio");
    expect(toolDefinition.maxInputBytes).toBeLessThanOrEqual(MAX_REMOTE_INPUT_BYTES);
  });

  it("explains a schedule with UTC and IST runs", async () => {
    const result = await toolDefinition.execute({
      expression: "0 2 * * *",
      scheduleTimeZone: "UTC",
      compareTimeZone: "Asia/Kolkata",
      from: "2026-12-25T00:00:00Z",
      runs: 2,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.analysis?.runs).toHaveLength(2);
    expect(result.data.analysis?.runs[0].isoUtc).toBe("2026-12-25T02:00:00Z");
    expect(result.data.analysis?.runs[0].compareLocal).toBe("2026-12-25 07:30");
    expect(result.data.analysis?.headline).toBe("At 02:00, every day.");
    expect(result.data.analysis?.suggestions.join(" ")).toContain("CRON_TZ");
    expect(result.data.generated).toBeNull();
    expect(result.data.report).toContain("Cron schedule report");
    expect(result.stats?.runs).toBe(2);
  });

  it("surfaces DST gaps, overlaps, and the POSIX OR rule", async () => {
    const gap = await toolDefinition.execute({
      expression: "30 2 * * *",
      scheduleTimeZone: "America/New_York",
      from: "2027-03-13T00:00:00Z",
      runs: 2,
    });
    expect(gap.ok).toBe(true);
    if (gap.ok) {
      expect(gap.data.analysis?.warnings.some((item) => item.code === "DST_GAP")).toBe(true);
      expect(gap.data.analysis?.runs.map((run) => run.isoUtc)).toEqual([
        "2027-03-13T07:30:00Z",
        "2027-03-15T06:30:00Z",
      ]);
    }

    const overlap = await toolDefinition.execute({
      expression: "30 1 * * *",
      scheduleTimeZone: "America/New_York",
      compareTimeZone: "UTC",
      from: "2027-11-06T12:00:00Z",
      runs: 3,
    });
    expect(overlap.ok).toBe(true);
    if (overlap.ok) {
      expect(overlap.data.analysis?.warnings.some((item) => item.code === "DST_OVERLAP")).toBe(
        true,
      );
      expect(overlap.data.analysis?.runs[0].kind).toBe("repeated-first");
      expect(overlap.data.analysis?.runs[1].kind).toBe("repeated-second");
    }

    const orRule = await toolDefinition.execute({
      expression: "0 0 1 * 1",
      scheduleTimeZone: "UTC",
      compareTimeZone: "UTC",
      from: "2026-12-25T00:00:00Z",
      runs: 2,
    });
    expect(orRule.ok).toBe(true);
    if (orRule.ok) {
      expect(orRule.data.analysis?.warnings.some((item) => item.code === "DOM_DOW_OR")).toBe(true);
      expect(orRule.data.analysis?.runs[0].isoUtc).toBe("2026-12-28T00:00:00Z");
    }
  });

  it("generates a UTC cron from local time without an expression", async () => {
    const result = await toolDefinition.execute({
      generator: {
        localTime: "02:00",
        timeZone: "Asia/Kolkata",
        repeat: "weekdays",
      },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.analysis).toBeNull();
    expect(result.data.generated?.expression).toBe("30 20 * * 0-4");
    expect(result.data.generated?.localExpression).toBe("0 2 * * 1-5");
    expect(result.data.report).toContain("Generated cron from local time");
    expect(result.stats?.generated).toBe(1);
  });

  it("combines analysis and generation, including DST alternatives", async () => {
    const result = await toolDefinition.execute({
      expression: "0 9 * * 1-5",
      scheduleTimeZone: "UTC",
      compareTimeZone: "Asia/Kolkata",
      from: "2026-12-25T00:00:00Z",
      generator: {
        localTime: "02:30",
        timeZone: "America/New_York",
        targetTimeZone: "UTC",
      },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.analysis?.normalizedExpression).toBe("0 9 * * 1-5");
    expect(result.data.generated?.alternatives).toHaveLength(2);
    expect(result.data.report).toContain("Cron schedule report");
    expect(result.data.report).toContain("DST seasonal alternatives");
  });

  it("rejects missing, malformed, out-of-range, and oversized inputs", async () => {
    const missing = await toolDefinition.execute({});
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.field).toBe("expression");

    const malformed = await toolDefinition.execute({ expression: "@reboot" });
    expect(malformed.ok).toBe(false);
    if (!malformed.ok) {
      expect(malformed.error).toContain("@reboot");
      expect(malformed.field).toBe("expression");
    }

    const badZone = await toolDefinition.execute({
      expression: "0 0 * * *",
      scheduleTimeZone: "Mars/Olympus",
    });
    expect(badZone.ok).toBe(false);
    if (!badZone.ok) expect(badZone.field).toBe("scheduleTimeZone");

    const badRuns = await toolDefinition.execute({ expression: "0 0 * * *", runs: 51 });
    expect(badRuns.ok).toBe(false);
    if (!badRuns.ok) expect(badRuns.field).toBe("runs");

    const badTime = await toolDefinition.execute({
      generator: { localTime: "25:00", timeZone: "Asia/Kolkata" },
    });
    expect(badTime.ok).toBe(false);
    if (!badTime.ok) expect(badTime.field).toBe("generator.localTime");

    const badRepeat = await toolDefinition.execute({
      generator: { localTime: "02:00", timeZone: "Asia/Kolkata", repeat: "hourly" },
    });
    expect(badRepeat.ok).toBe(false);
    if (!badRepeat.ok) expect(badRepeat.field).toBe("generator.repeat");

    const badGeneratorType = await toolDefinition.execute({
      expression: "0 0 * * *",
      generator: "02:00",
    });
    expect(badGeneratorType.ok).toBe(false);
    if (!badGeneratorType.ok) expect(badGeneratorType.field).toBe("generator");

    const oversized = await toolDefinition.execute({
      expression: "x".repeat(toolDefinition.maxInputBytes + 1),
    });
    expect(oversized.ok).toBe(false);
    if (!oversized.ok) expect(oversized.field).toBe("expression");

    const notObject = await toolDefinition.execute("0 0 * * *");
    expect(notObject.ok).toBe(false);
  });
});
