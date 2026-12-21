import { describe, expect, it } from "vitest";
import {
  buildProblem,
  emptyProblemInput,
  PROBLEM_PRESETS,
  type ProblemInput,
  reasonPhrase,
} from "./logic";

function input(overrides: Partial<ProblemInput> = {}): ProblemInput {
  return { ...emptyProblemInput(), ...overrides };
}

const validationInput = input({
  type: "https://example.net/validation-error",
  title: "Your request is not valid.",
  status: "422",
  detail: "Two fields failed validation.",
  instance: "/requests/8f21c7a4",
  errorsEnabled: true,
  errors: [
    { detail: "must be a positive integer", pointer: "#/age", parameter: "age" },
    { detail: "must be 'green', 'red' or 'blue'", pointer: "#/profile/color", parameter: "" },
  ],
});

describe("rfc9457-error-builder logic", () => {
  it("builds the RFC 9457 validation example with a real status number", () => {
    const build = buildProblem(validationInput);

    expect(build.ok).toBe(true);
    expect(build.contentType).toBe("application/problem+json");
    expect(build.problem).toMatchObject({
      type: "https://example.net/validation-error",
      title: "Your request is not valid.",
      status: 422,
      detail: "Two fields failed validation.",
      instance: "/requests/8f21c7a4",
    });
    expect(build.problem?.errors).toEqual([
      { detail: "must be a positive integer", pointer: "#/age", parameter: "age" },
      { detail: "must be 'green', 'red' or 'blue'", pointer: "#/profile/color" },
    ]);
    expect(build.summary).toContain("422 Unprocessable Content");
    expect(build.summary).toContain("2 field errors");
    expect(build.httpResponse.startsWith("HTTP/1.1 422 Unprocessable Content")).toBe(true);
    expect(JSON.parse(build.compactBody).status).toBe(422);
  });

  it("defaults an omitted type to about:blank and fills the status phrase", () => {
    const build = buildProblem(input({ status: "404", detail: "No order with that id." }));

    expect(build.ok).toBe(true);
    expect(build.problem).not.toHaveProperty("type");
    expect(build.problem?.title).toBe("Not Found");
    expect(build.notes.join(" ")).toContain("about:blank");
    expect(build.notes.join(" ")).toContain("status 404");

    const mismatched = buildProblem(input({ status: "404", title: "Order missing" }));
    expect(mismatched.issues.some((issue) => issue.code === "title-not-phrase")).toBe(true);

    const blank = buildProblem(input({ type: "about:blank", status: "500" }));
    expect(blank.problem?.title).toBe("Internal Server Error");
  });

  it("rejects malformed status, reserved extension names, bad values, and duplicate keys", () => {
    const build = buildProblem(
      input({
        status: "42x",
        type: "https://example.com/problem with space",
        extensions: [
          { name: "title", kind: "string", value: "override" },
          { name: "balance", kind: "number", value: "thirty" },
          { name: "payload", kind: "object", value: "{not json" },
          { name: "balance", kind: "number", value: "30" },
        ],
        errorsEnabled: true,
        errors: [{ detail: "", pointer: "age", parameter: "" }],
      }),
    );

    expect(build.ok).toBe(false);
    expect(build.problem).toBeNull();
    expect(build.body).toBe("");
    expect(build.httpResponse).toBe("");

    const codes = build.issues.map((issue) => issue.code);
    expect(codes).toContain("status-invalid");
    expect(codes).toContain("type-whitespace");
    expect(codes).toContain("extension-reserved");
    expect(codes).toContain("extension-value");
    expect(codes).toContain("extension-duplicate");
    expect(codes).toContain("error-detail-missing");

    const outOfRange = buildProblem(input({ status: "700" }));
    expect(outOfRange.issues.some((issue) => issue.code === "status-range")).toBe(true);

    const wrongShape = buildProblem(
      input({
        extensions: [{ name: "items", kind: "array", value: '{"a":1}' }],
      }),
    );
    expect(wrongShape.issues.some((issue) => issue.code === "extension-value")).toBe(true);
  });

  it("handles empty input, success codes, and relative URIs without throwing", () => {
    const empty = buildProblem(emptyProblemInput());
    expect(empty.ok).toBe(true);
    expect(empty.body).toBe("{}");
    expect(empty.summary).toContain("No HTTP status");
    expect(empty.httpResponse).toBe("");
    expect(empty.issues.some((issue) => issue.code === "status-missing")).toBe(true);

    const success = buildProblem(input({ status: "200" }));
    expect(success.issues.some((issue) => issue.code === "status-success")).toBe(true);

    const relative = buildProblem(input({ status: "400", type: "validation-error" }));
    expect(relative.ok).toBe(true);
    expect(relative.issues.some((issue) => issue.code === "type-relative")).toBe(true);

    const bareInstance = buildProblem(input({ status: "400", instance: "abc123" }));
    expect(bareInstance.issues.some((issue) => issue.code === "instance-relative")).toBe(true);
  });

  it("keeps quoted JSON, numbers, booleans, arrays, and objects typed correctly", () => {
    const build = buildProblem(
      input({
        status: "403",
        type: "https://example.com/probs/out-of-credit",
        title: "You do not have enough credit.",
        detail: "Your current balance is 30, but that costs 50.",
        instance: "/account/12345/msgs/abc",
        extensions: [
          { name: "balance", kind: "number", value: "30" },
          { name: "accounts", kind: "array", value: '["/account/12345", "/account/67890"]' },
          { name: "blocked", kind: "boolean", value: "TRUE" },
          { name: "meta", kind: "object", value: '{"limit": 50}' },
          { name: "label", kind: "string", value: "42" },
        ],
      }),
    );

    expect(build.ok).toBe(true);
    expect(build.problem?.balance).toBe(30);
    expect(build.problem?.accounts).toEqual(["/account/12345", "/account/67890"]);
    expect(build.problem?.blocked).toBe(true);
    expect(build.problem?.meta).toEqual({ limit: 50 });
    expect(build.problem?.label).toBe("42");
    expect(build.summary).toContain("5 extension members");
  });

  it("warns about duplicate detail, exposed secrets, and repeated pointers", () => {
    const build = buildProblem(
      input({
        status: "401",
        title: "Unauthorized",
        detail: "Unauthorized",
        errorsEnabled: true,
        errors: [
          { detail: "is required", pointer: "#/email", parameter: "" },
          { detail: "is required", pointer: "#/email", parameter: "" },
        ],
        extensions: [{ name: "api_key", kind: "string", value: "sk_live_abc" }],
      }),
    );

    const codes = build.issues.map((issue) => issue.code);
    expect(codes).toContain("detail-duplicates-title");
    expect(codes).toContain("error-pointer-duplicate");

    const secret = buildProblem(
      input({ status: "400", detail: "Bearer abc123 was rejected for api_key" }),
    );
    expect(secret.issues.some((issue) => issue.code === "detail-secret")).toBe(true);

    const emptyErrors = buildProblem(input({ status: "422", errorsEnabled: true, errors: [] }));
    expect(emptyErrors.issues.some((issue) => issue.code === "errors-empty")).toBe(true);
    expect(emptyErrors).not.toHaveProperty("problem.errors");
  });

  it("keeps Unicode text byte-for-byte and survives a JSON round trip", () => {
    const build = buildProblem(
      input({
        type: "https://api.example.com/problems/ungültig",
        title: "Ungültige Anfrage – リクエストが無効です",
        status: "422",
        detail: "Le champ « âge » doit être un entier positif. 🚫",
        instance: "/requests/naïve/42",
        extensions: [{ name: "field_label", kind: "string", value: "Âge (ans) — 年齢" }],
      }),
    );

    expect(build.ok).toBe(true);
    const parsed = JSON.parse(build.body);
    expect(parsed.title).toBe("Ungültige Anfrage – リクエストが無効です");
    expect(parsed.detail).toContain("« âge »");
    expect(parsed.field_label).toBe("Âge (ans) — 年齢");
    expect(build.body).toBe(JSON.stringify(parsed, null, 2));
  });

  it("handles a large payload with hundreds of errors and extensions deterministically", () => {
    const build = buildProblem(
      input({
        status: "422",
        type: "https://api.example.com/problems/validation-error",
        errorsEnabled: true,
        errors: Array.from({ length: 250 }, (_, index) => ({
          detail: `field ${index} is invalid`,
          pointer: `#/items/${index}/value`,
          parameter: `items[${index}].value`,
        })),
        extensions: Array.from({ length: 150 }, (_, index) => ({
          name: `field_${index}`,
          kind: "number" as const,
          value: String(index),
        })),
      }),
    );

    expect(build.ok).toBe(true);
    const problem = build.problem ?? {};
    expect((problem.errors as unknown[]).length).toBe(250);
    expect(Object.keys(problem)).toHaveLength(3 + 150);
    expect(build.summary).toContain("250 field errors");
    const reparsed = JSON.parse(build.body);
    expect(reparsed.errors).toHaveLength(250);
    expect(reparsed.field_149).toBe(149);
  });

  it("builds every preset and exposes known reason phrases", () => {
    for (const preset of PROBLEM_PRESETS) {
      const build = buildProblem(preset.input);
      expect(build.ok).toBe(true);
      expect(build.body.length).toBeGreaterThan(2);
      expect(build.httpResponse).toMatch(/^HTTP\/1\.1 \d{3} /);
    }

    expect(reasonPhrase(422)).toBe("Unprocessable Content");
    expect(reasonPhrase(429)).toBe("Too Many Requests");
    expect(reasonPhrase(418)).toBe("I'm a Teapot");
    expect(reasonPhrase(599)).toBe("Error");
    expect(reasonPhrase(null)).toBe("Error");
  });
});
