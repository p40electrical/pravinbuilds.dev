import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { SAMPLE_CSV } from "./logic";
import { toolDefinition } from "./mcp";

describe("jsonl-finetune-formatter MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "jsonl-finetune-formatter")).toEqual([]);
  });

  it("formats the sample CSV as OpenAI chat JSONL with stats", async () => {
    const result = await toolDefinition.execute({ input: SAMPLE_CSV });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.jsonl.split("\n")).toHaveLength(4);
    expect(result.data.stats.outputExamples).toBe(4);
    expect(result.stats?.outputExamples).toBe(4);
    const first = JSON.parse(result.data.jsonl.split("\n")[0] ?? "{}") as {
      messages: Array<{ role: string }>;
    };
    expect(first.messages.map((message) => message.role)).toEqual(["system", "user", "assistant"]);
  });

  it("supports Vertex AI output options and rejects invalid enum values", async () => {
    const vertex = await toolDefinition.execute({
      input: JSON.stringify([{ user: "Ping", assistant: "Pong" }]),
      inputFormat: "json-array",
      outputFormat: "vertex-gemini",
    });
    expect(vertex.ok).toBe(true);
    if (vertex.ok) {
      const row = JSON.parse(vertex.data.jsonl) as {
        contents: Array<{ role: string }>;
      };
      expect(row.contents.map((turn) => turn.role)).toEqual(["user", "model"]);
    }

    const badFormat = await toolDefinition.execute({
      input: SAMPLE_CSV,
      outputFormat: "anthropic",
    });
    expect(badFormat.ok).toBe(false);
    if (!badFormat.ok) expect(badFormat.field).toBe("outputFormat");
  });

  it("returns line details for malformed datasets", async () => {
    const result = await toolDefinition.execute({
      input:
        '{"messages":[{"role":"user","content":"Hi"},{"role":"assistant","content":"Hello"}]}\n{"messages":[]}',
      inputFormat: "jsonl",
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.line).toBe(2);
    expect(result.error).toContain("no messages");
  });

  it("rejects missing, blank, and oversized input", async () => {
    const missing = await toolDefinition.execute({});
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.field).toBe("input");

    const blank = await toolDefinition.execute({ input: "  \n " });
    expect(blank.ok).toBe(false);
    if (!blank.ok) expect(blank.field).toBe("input");

    const nonString = await toolDefinition.execute({ input: 42 });
    expect(nonString.ok).toBe(false);

    const tooLarge = await toolDefinition.execute({
      input: "x".repeat(toolDefinition.maxInputBytes + 1),
    });
    expect(tooLarge.ok).toBe(false);
    if (!tooLarge.ok) expect(tooLarge.error).toContain("limit");
  });
});
