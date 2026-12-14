import { describe, expect, it } from "vitest";
import {
  type McpToolDefinition,
  checkCombinedInputBytes,
  checkInputBytes,
  fail,
  jsonRpcError,
  ok,
  readArguments,
  readBoolean,
  readEnum,
  readInteger,
  readString,
  readStringArray,
  restErrorEnvelope,
  utf8ByteLength,
  validateMcpToolDefinition,
} from "./mcp-contract";

const validDefinition: McpToolDefinition = {
  name: "demo_tool",
  slug: "demo-tool",
  description: "A minimal definition used to verify the shared contract.",
  exposure: "remote-and-stdio",
  maxInputBytes: 1024,
  inputSchema: {
    type: "object",
    properties: {
      text: { type: "string" },
    },
    required: ["text"],
    additionalProperties: false,
  },
  annotations: {
    title: "Demo",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute: (input) => {
    const args = readArguments(input);
    if (!args.ok) return args;
    const text = readString(args.args, "text", { required: true });
    if (!text.ok) return text;
    return ok(text.value);
  },
};

describe("mcp-contract", () => {
  it("measures UTF-8 bytes, not JavaScript code units", () => {
    expect(utf8ByteLength("abc")).toBe(3);
    expect(utf8ByteLength("é")).toBe(2);
    expect(utf8ByteLength("🚀")).toBe(4);
  });

  it("accepts input at the byte limit and rejects one byte over", () => {
    expect(checkInputBytes("abcd", 4, "json")).toBeNull();
    const failure = checkInputBytes("abcde", 4, "json");
    expect(failure?.ok).toBe(false);
    expect(failure?.code).toBe("input_too_large");
    expect(failure?.field).toBe("json");
    expect(failure?.error).toContain("5 bytes");
    expect(failure?.error).toContain("4-byte limit");
  });

  it("combines multi-field byte budgets", () => {
    const within = checkCombinedInputBytes(
      [
        { field: "before", value: "abc" },
        { field: "after", value: "def" },
      ],
      6,
    );
    expect(within).toBeNull();

    const over = checkCombinedInputBytes(
      [
        { field: "before", value: "abc" },
        { field: "after", value: "defg" },
      ],
      6,
    );
    expect(over?.field).toBe("before");
    expect(over?.code).toBe("input_too_large");
    expect(over?.error).toContain('"before" + "after"');
  });

  it("reads typed arguments with field-specific errors", () => {
    const args = { text: "hello", count: 3, enabled: true, mode: "fast", tags: ["a", "b"] };
    expect(readString(args, "text", { required: true })).toEqual({ ok: true, value: "hello" });
    expect(readInteger(args, "count", { defaultValue: 1, min: 0, max: 5 })).toEqual({
      ok: true,
      value: 3,
    });
    expect(readBoolean(args, "enabled", false)).toEqual({ ok: true, value: true });
    expect(readEnum(args, "mode", ["fast", "slow"] as const, "slow")).toEqual({
      ok: true,
      value: "fast",
    });
    expect(readStringArray(args, "tags", { defaultValue: [] })).toEqual({
      ok: true,
      value: ["a", "b"],
    });

    expect(readString(args, "missing", { required: true }).ok).toBe(false);
    expect(readInteger(args, "count", { defaultValue: 1, max: 2 }).ok).toBe(false);
    expect(readBoolean({ enabled: "yes" }, "enabled", false).ok).toBe(false);
    expect(readEnum({ mode: "turbo" }, "mode", ["fast", "slow"] as const, "slow").ok).toBe(false);
  });

  it("accepts a valid tool definition", () => {
    expect(validateMcpToolDefinition(validDefinition, "demo-tool")).toEqual([]);
  });

  it("rejects mismatched names, oversized remote caps, and bad schemas", () => {
    const errors = validateMcpToolDefinition(
      {
        ...validDefinition,
        name: "demo-tool",
        maxInputBytes: 300_000,
        inputSchema: {
          type: "array",
          required: ["missing"],
          properties: { text: { type: "string" } },
        },
      },
      "demo-tool",
    );

    expect(errors.some((error) => error.includes("name must be snake_case"))).toBe(true);
    expect(errors.some((error) => error.includes("maxInputBytes must not exceed"))).toBe(true);
    expect(errors.some((error) => error.includes("inputSchema.type"))).toBe(true);
    expect(errors.some((error) => error.includes("required references"))).toBe(true);
  });

  it("builds REST and JSON-RPC error envelopes", () => {
    const failure = fail("Bad input.", { field: "json", line: 2, column: 9 });
    expect(restErrorEnvelope(failure)).toEqual({
      ok: false,
      error: { code: "invalid_input", message: "Bad input.", field: "json", line: 2, column: 9 },
    });

    expect(jsonRpcError(7, -32602, "Invalid params.")).toEqual({
      jsonrpc: "2.0",
      id: 7,
      error: { code: -32602, message: "Invalid params." },
    });
  });
});
