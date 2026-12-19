import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract.ts";
import { SAMPLE_INPUT } from "./logic.ts";
import { toolDefinition } from "./mcp.ts";

describe("postmortem-to-eval-jsonl mcp", () => {
  it("conforms to the shared MCP tool contract", () => {
    expect(validateMcpToolDefinition(toolDefinition, "postmortem-to-eval-jsonl")).toEqual([]);
  });

  it("converts sample Markdown postmortems to JSONL", async () => {
    const result = await toolDefinition.execute({
      markdown: SAMPLE_INPUT,
      format: "promptfoo",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.stats?.cases).toBe(2);
    expect(result.data.jsonl.split("\n")).toHaveLength(2);
  });

  it("rejects missing markdown and oversized inputs", async () => {
    const missing = await toolDefinition.execute({});
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.field).toBe("markdown");

    const oversized = await toolDefinition.execute({
      markdown: "x".repeat(132_000),
    });
    expect(oversized.ok).toBe(false);
    if (!oversized.ok) expect(oversized.code).toBe("input_too_large");
  });
});
