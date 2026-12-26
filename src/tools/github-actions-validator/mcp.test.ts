import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { MAX_INPUT_BYTES, SAMPLE_INPUT } from "./logic";
import { toolDefinition } from "./mcp";

describe("github-actions-validator MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "github-actions-validator")).toEqual([]);
    expect(toolDefinition.name).toBe("github_actions_validator");
    expect(toolDefinition.exposure).toBe("remote-and-stdio");
    expect(toolDefinition.maxInputBytes).toBe(MAX_INPUT_BYTES);
  });

  it("validates the sample workflow with one warning", async () => {
    const result = await toolDefinition.execute({ yaml: SAMPLE_INPUT });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const payload = JSON.parse(result.data);
    expect(payload.ok).toBe(true);
    expect(payload.valid).toBe(true);
    expect(payload.issues).toHaveLength(1);
    expect(payload.issues[0].code).toBe("permissions_write_all");
    expect(payload.issues[0].line).toBe(10);
    expect(payload.report).toContain("GitHub Actions workflow: VALID (with warnings)");
    expect(result.stats).toMatchObject({
      valid: true,
      errorCount: 0,
      warningCount: 1,
      jobCount: 3,
      stepCount: 8,
      eventCount: 3,
    });
  });

  it("returns syntax errors with line and column", async () => {
    const result = await toolDefinition.execute({
      yaml: "on: push\njobs:\n\tbuild:\n\t\truns-on: ubuntu-latest\n",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const payload = JSON.parse(result.data);
    expect(payload.valid).toBe(false);
    expect(payload.issues[0]).toMatchObject({
      code: "yaml_tab_indent",
      line: 3,
      column: 1,
    });
    expect(result.stats).toMatchObject({ valid: false, errorCount: 1, warningCount: 0 });
  });

  it("rejects missing, empty, non-string, and oversized inputs", async () => {
    const nonObject = await toolDefinition.execute(null);
    expect(nonObject.ok).toBe(false);
    if (!nonObject.ok) expect(nonObject.field).toBeUndefined();

    const missing = await toolDefinition.execute({});
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.field).toBe("yaml");

    const wrongType = await toolDefinition.execute({ yaml: 42 });
    expect(wrongType.ok).toBe(false);
    if (!wrongType.ok) expect(wrongType.field).toBe("yaml");

    const empty = await toolDefinition.execute({ yaml: "   \n" });
    expect(empty.ok).toBe(false);
    if (!empty.ok) {
      expect(empty.code).toBe("empty_input");
      expect(empty.field).toBe("yaml");
    }

    const oversized = await toolDefinition.execute({
      yaml: "x".repeat(MAX_INPUT_BYTES + 1),
    });
    expect(oversized.ok).toBe(false);
    if (!oversized.ok) {
      expect(oversized.code).toBe("input_too_large");
      expect(oversized.field).toBe("yaml");
    }
  });
});
