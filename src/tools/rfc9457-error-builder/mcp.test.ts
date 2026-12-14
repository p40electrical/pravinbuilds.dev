import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { toolDefinition } from "./mcp";

describe("rfc9457-error-builder MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "rfc9457-error-builder")).toEqual([]);
  });

  it("builds a problem body from named members", async () => {
    const result = await toolDefinition.execute({
      type: "https://example.com/problems/out-of-credit",
      title: "Out of credit",
      status: 403,
      detail: "The account balance is 0.",
      instance: "/account/12345",
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.ok).toBe(true);
      expect(result.data.contentType).toBe("application/problem+json");
      expect(result.data.body).toContain('"status": 403');
      expect(result.data.body).toContain('"title": "Out of credit"');
    }
  });

  it("returns diagnostics for an invalid status instead of throwing", async () => {
    const result = await toolDefinition.execute({ title: "Broken", status: "abc" });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.ok).toBe(false);
      expect(result.data.issues.some((issue) => issue.level === "error")).toBe(true);
    }
  });

  it("accepts extension members and validation errors", async () => {
    const result = await toolDefinition.execute({
      title: "Validation failed",
      status: 422,
      errorsEnabled: true,
      errors: [{ detail: "must be an email", pointer: "/email" }],
      extensions: [{ name: "balance", kind: "number", value: "30" }],
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.body).toContain('"balance": 30');
      expect(result.data.body).toContain('"errors"');
    }
  });

  it("rejects an unknown extension kind", async () => {
    const result = await toolDefinition.execute({
      extensions: [{ name: "balance", kind: "date", value: "2026-12-14" }],
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.field).toBe("extensions");
  });

  it("rejects arguments over the byte cap", async () => {
    const result = await toolDefinition.execute({
      title: "x".repeat(toolDefinition.maxInputBytes + 1),
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("limit");
  });
});
