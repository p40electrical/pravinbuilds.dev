import { describe, expect, it } from "vitest";
import {
  type CorsInput,
  type CorsSimulation,
  SAMPLE_CORS_INPUT,
  buildFixSnippet,
  simulateCors,
} from "./logic";

function input(overrides: Partial<CorsInput> = {}): CorsInput {
  return { ...SAMPLE_CORS_INPUT, ...overrides };
}

function simulate(overrides: Partial<CorsInput> = {}): CorsSimulation {
  const result = simulateCors(input(overrides));
  if (!result.ok) throw new Error(result.error);
  return result.data;
}

function check(simulation: CorsSimulation, id: string) {
  return simulation.checks.find((item) => item.id === id);
}

describe("cors-preflight-tester logic", () => {
  it("blocks the sample wildcard-plus-credentials setup with exact failing checks", () => {
    const simulation = simulate();
    expect(simulation.verdict).toBe("blocked");
    expect(simulation.preflightRequired).toBe(true);
    expect(check(simulation, "preflight.origin")?.status).toBe("fail");
    expect(check(simulation, "preflight.headers")?.status).toBe("fail");
    expect(check(simulation, "actual.origin")?.status).toBe("fail");
    expect(simulation.browserError).toContain("wildcard");
    expect(simulation.report).toContain("Verdict: BLOCKED");
  });

  it("passes after applying the generated header set", () => {
    const simulation = simulate();
    const fixed = simulate({
      responseHeaders: simulation.passingHeaders,
      preflightStatus: "204",
    });
    expect(fixed.verdict).toBe("allowed");
    expect(fixed.checks.filter((item) => item.status === "fail")).toEqual([]);
    expect(simulation.passingHeaders).toContain(
      "Access-Control-Allow-Origin: https://app.example.com",
    );
    expect(simulation.passingHeaders).toContain("Access-Control-Allow-Credentials: true");
    expect(simulation.passingHeaders).toContain("Access-Control-Allow-Headers:");
    expect(simulation.passingHeaders).toContain("Vary: Origin");
  });

  it("treats a GET with only Accept as a simple request", () => {
    const simulation = simulate({
      method: "GET",
      credentials: false,
      requestHeaders: "Accept: application/json",
      responseHeaders: "Access-Control-Allow-Origin: *",
    });
    expect(simulation.preflightRequired).toBe(false);
    expect(simulation.verdict).toBe("allowed");
    expect(check(simulation, "request.simple")?.status).toBe("info");
  });

  it("preflights a POST that sends application/json", () => {
    const simulation = simulate({
      method: "POST",
      credentials: false,
      requestHeaders: "Content-Type: application/json",
      responseHeaders: "Access-Control-Allow-Origin: *\nAccess-Control-Allow-Headers: content-type",
    });
    expect(simulation.preflightRequired).toBe(true);
    expect(simulation.verdict).toBe("allowed");
    expect(simulation.unsafeHeaders).toEqual(["content-type"]);
    expect(check(simulation, "preflight.methods-optional")?.status).toBe("info");
  });

  it("does not let the Allow-Headers wildcard cover Authorization", () => {
    const simulation = simulate({
      method: "GET",
      credentials: false,
      requestHeaders: "Authorization: Bearer abc",
      responseHeaders:
        "Access-Control-Allow-Origin: *\nAccess-Control-Allow-Headers: *\nAccess-Control-Max-Age: 600",
    });
    expect(simulation.verdict).toBe("blocked");
    expect(check(simulation, "preflight.headers")?.detail).toContain(
      "wildcard never covers Authorization",
    );
  });

  it("passes when Authorization is listed explicitly", () => {
    const simulation = simulate({
      method: "GET",
      credentials: false,
      requestHeaders: "Authorization: Bearer abc",
      responseHeaders:
        "Access-Control-Allow-Origin: *\nAccess-Control-Allow-Headers: authorization",
    });
    expect(simulation.verdict).toBe("allowed");
  });

  it("rejects the Allow-Methods wildcard only when credentials are included", () => {
    const credentialed = simulate({
      method: "PUT",
      credentials: true,
      requestHeaders: "",
      responseHeaders:
        "Access-Control-Allow-Origin: https://app.example.com\nAccess-Control-Allow-Credentials: true\nAccess-Control-Allow-Methods: *",
    });
    expect(credentialed.verdict).toBe("blocked");
    expect(check(credentialed, "preflight.methods")?.status).toBe("fail");

    const anonymous = simulate({
      method: "PUT",
      credentials: false,
      requestHeaders: "",
      responseHeaders: "Access-Control-Allow-Origin: *\nAccess-Control-Allow-Methods: *",
    });
    expect(anonymous.verdict).toBe("allowed");
  });

  it("rejects a wildcard origin with credentials on a simple request", () => {
    const simulation = simulate({
      method: "GET",
      credentials: true,
      requestHeaders: "",
      responseHeaders: "Access-Control-Allow-Origin: *\nAccess-Control-Allow-Credentials: true",
    });
    expect(simulation.preflightRequired).toBe(false);
    expect(simulation.verdict).toBe("blocked");
    expect(check(simulation, "actual.origin")?.detail).toContain("wildcard");
  });

  it("rejects multiple Access-Control-Allow-Origin headers", () => {
    const simulation = simulate({
      method: "GET",
      credentials: false,
      requestHeaders: "",
      responseHeaders:
        "Access-Control-Allow-Origin: https://app.example.com\nAccess-Control-Allow-Origin: https://other.example.com",
    });
    expect(simulation.verdict).toBe("blocked");
    expect(check(simulation, "actual.origin")?.detail).toContain(
      "2 Access-Control-Allow-Origin headers",
    );
  });

  it("handles the opaque null origin", () => {
    const allowed = simulate({
      origin: "null",
      method: "GET",
      credentials: true,
      requestHeaders: "",
      responseHeaders: "Access-Control-Allow-Origin: null\nAccess-Control-Allow-Credentials: true",
    });
    expect(allowed.verdict).toBe("allowed");

    const blocked = simulate({
      origin: "null",
      method: "GET",
      credentials: true,
      requestHeaders: "",
      responseHeaders: "Access-Control-Allow-Origin: *\nAccess-Control-Allow-Credentials: true",
    });
    expect(blocked.verdict).toBe("blocked");
  });

  it("normalizes an origin before comparing it", () => {
    const simulation = simulate({
      origin: "https://APP.example.com/",
      method: "GET",
      credentials: false,
      requestHeaders: "",
      responseHeaders: "Access-Control-Allow-Origin: https://app.example.com",
    });
    expect(simulation.verdict).toBe("allowed");
    expect(simulation.summary.origin).toBe("https://app.example.com");
    expect(simulation.checks.some((item) => item.detail.includes("Origin normalized"))).toBe(true);
  });

  it("fails a non-2xx OPTIONS response", () => {
    const simulation = simulate({
      method: "PUT",
      preflightStatus: "302",
      responseHeaders:
        "Access-Control-Allow-Origin: https://app.example.com\nAccess-Control-Allow-Methods: PUT\nAccess-Control-Allow-Credentials: true",
    });
    expect(simulation.verdict).toBe("blocked");
    expect(check(simulation, "preflight.status")?.status).toBe("fail");
    expect(check(simulation, "preflight.status")?.detail).toContain("redirects");
  });

  it("reports parser errors with the input line", () => {
    const result = simulateCors(input({ requestHeaders: "Content-Type application/json" }));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain("line 1");
      expect(result.error).toContain("Name: value");
    }
  });

  it("rejects a pasted status line that contradicts the status field", () => {
    const result = simulateCors(
      input({
        method: "GET",
        responseHeaders: "HTTP/1.1 500 Internal Server Error\nAccess-Control-Allow-Origin: *",
      }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("HTTP 500");
  });

  it("accepts a pasted status line that matches the status field", () => {
    const simulation = simulate({
      method: "GET",
      credentials: false,
      requestHeaders: "",
      preflightStatus: "204",
      responseHeaders: "HTTP/1.1 204 No Content\nAccess-Control-Allow-Origin: *",
    });
    expect(simulation.verdict).toBe("allowed");
  });

  it("warns about invalid and excessive Max-Age values", () => {
    const invalid = simulate({
      method: "GET",
      credentials: false,
      requestHeaders: "",
      responseHeaders: "Access-Control-Allow-Origin: *\nAccess-Control-Max-Age: soon",
    });
    expect(check(invalid, "preflight.max-age")).toBeUndefined();
    expect(invalid.verdict).toBe("allowed");

    const preflight = simulate({
      method: "PUT",
      credentials: false,
      requestHeaders: "",
      responseHeaders:
        "Access-Control-Allow-Origin: *\nAccess-Control-Allow-Methods: PUT\nAccess-Control-Max-Age: 999999",
    });
    expect(check(preflight, "preflight.max-age")?.status).toBe("warn");
  });

  it("strips forbidden request headers and warns instead of preflighting for them", () => {
    const simulation = simulate({
      method: "GET",
      credentials: false,
      requestHeaders: "Cookie: session=abc",
      responseHeaders: "Access-Control-Allow-Origin: *",
    });
    expect(simulation.preflightRequired).toBe(false);
    expect(simulation.verdict).toBe("allowed");
    expect(check(simulation, "request.stripped")?.status).toBe("warn");
    expect(check(simulation, "request.stripped")?.detail).toContain("cookie");
  });

  it("detects same-origin requests and skips CORS checks", () => {
    const simulation = simulate({
      origin: "https://app.example.com",
      url: "https://app.example.com/api/orders",
      method: "PUT",
      credentials: true,
      requestHeaders: "Content-Type: application/json",
      responseHeaders: "",
    });
    expect(simulation.verdict).toBe("same-origin");
    expect(simulation.preflightRequired).toBe(false);
    expect(check(simulation, "request.same-origin")?.status).toBe("info");
  });

  it("handles Unicode origins and header values", () => {
    const simulation = simulate({
      origin: "https://münich.example",
      method: "GET",
      credentials: false,
      requestHeaders: "X-Note: café ☕",
      responseHeaders: "Access-Control-Allow-Origin: https://xn--mnich-kva.example",
    });
    expect(simulation.summary.origin).toBe("https://xn--mnich-kva.example");
    expect(simulation.preflightRequired).toBe(true);
    expect(simulation.unsafeHeaders).toContain("x-note");
    expect(simulation.report).toContain("x-note");
  });

  it("preflights when safelisted header values exceed the 1024-byte aggregate", () => {
    const longValue = "a".repeat(120);
    const headers = Array.from({ length: 9 }, () => `Accept: ${longValue}`).join("\n");
    const simulation = simulate({
      method: "GET",
      credentials: false,
      requestHeaders: headers,
      responseHeaders: "Access-Control-Allow-Origin: *",
    });
    expect(simulation.preflightRequired).toBe(true);
    expect(simulation.unsafeHeaders).toEqual(["accept"]);
    expect(simulation.verdict).toBe("blocked");
  });

  it("rejects oversized header blocks without freezing", () => {
    const headers = Array.from({ length: 201 }, (_, index) => `X-Debug-${index}: value`).join("\n");
    const result = simulateCors(input({ requestHeaders: headers }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("more than 200");
  });

  it("requires an origin and method", () => {
    expect(simulateCors(input({ origin: "" })).ok).toBe(false);
    expect(simulateCors(input({ method: "" })).ok).toBe(false);
    expect(simulateCors(input({ origin: "not a url" })).ok).toBe(false);
  });

  it("generates stack-specific fix snippets from the simulation", () => {
    const simulation = simulate();
    expect(buildFixSnippet(simulation, "express")).toContain('origin: "https://app.example.com"');
    expect(buildFixSnippet(simulation, "express")).toContain("credentials: true");
    expect(buildFixSnippet(simulation, "spring")).toContain(
      '.allowedOrigins("https://app.example.com")',
    );
    expect(buildFixSnippet(simulation, "nginx")).toContain(
      'add_header Access-Control-Allow-Origin "https://app.example.com" always;',
    );
  });

  it("warns when a reflected origin lacks Vary", () => {
    const simulation = simulate({
      method: "GET",
      credentials: false,
      requestHeaders: "",
      responseHeaders: "Access-Control-Allow-Origin: https://app.example.com",
    });
    expect(simulation.verdict).toBe("allowed");
    expect(check(simulation, "actual.vary")?.status).toBe("warn");
  });

  it("warns when Expose-Headers uses a wildcard with credentials", () => {
    const simulation = simulate({
      method: "GET",
      credentials: true,
      requestHeaders: "",
      responseHeaders:
        "Access-Control-Allow-Origin: https://app.example.com\nAccess-Control-Allow-Credentials: true\nAccess-Control-Expose-Headers: *",
    });
    expect(check(simulation, "actual.expose-headers")?.status).toBe("warn");
  });
});
