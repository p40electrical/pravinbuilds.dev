import { describe, expect, it } from "vitest";
import { DEFAULT_OPTIONS, SAMPLE_CURL, base64Encode, convertCurl } from "./logic";

describe("curl-to-javascript-fetch logic", () => {
  it("converts a multi-line sample command with auth and JSON headers", () => {
    const res = convertCurl(SAMPLE_CURL);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.summary.method).toBe("POST");
      expect(res.summary.headerCount).toBe(3);
      expect(res.data).toContain('"Authorization": "Bearer eyJhbGciOiJIUzI1NiJ9.demo-token"');
      expect(res.data).toContain("body: JSON.stringify({");
      expect(res.data).toContain('"name": "Ada Lovelace"');
      expect(res.data).toContain("const data = await response.json();");
    }
  });

  it("maps -H flags onto a headers object", () => {
    const res = convertCurl(
      `curl https://api.example.com/v1/me -H "Accept: application/json" -H "X-Request-Id: abc"`,
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.summary.method).toBe("GET");
      expect(res.summary.hasBody).toBe(false);
      expect(res.data).toContain("headers: {");
      expect(res.data).toContain('"Accept": "application/json",');
      expect(res.data).toContain('"X-Request-Id": "abc",');
    }
  });

  it("keeps -d payloads as strings when no JSON content type is present", () => {
    const res = convertCurl(`curl https://api.example.com/login -d "user=ada&pass=secret"`);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.summary.method).toBe("POST");
      expect(res.data).toContain('body: "user=ada&pass=secret",');
    }
  });

  it("converts -u credentials into an Authorization Basic header", () => {
    const res = convertCurl("curl -u user:pass https://api.example.com/secure");
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data).toContain('"Authorization": "Basic dXNlcjpwYXNz"');
      expect(res.notes.join(" ")).toContain("Authorization: Basic");
    }
  });

  it("encodes credentials as base64, including multi-byte characters", () => {
    expect(base64Encode("user:pass")).toBe("dXNlcjpwYXNz");
    expect(base64Encode("a")).toBe("YQ==");
    expect(base64Encode("ab")).toBe("YWI=");
    expect(base64Encode("abc")).toBe("YWJj");
    expect(base64Encode("ä")).toBe("w6Q=");
  });

  it("builds FormData from -F flags including file placeholders", () => {
    const res = convertCurl(
      `curl -F "name=Ada" -F "avatar=@./avatar.png" https://api.example.com/upload`,
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data).toContain("const formData = new FormData();");
      expect(res.data).toContain('formData.append("name", "Ada");');
      expect(res.data).toContain('formData.append("avatar", fileFromInput);');
      expect(res.data).toContain("body: formData,");
    }
  });

  it("moves -d data into the query string when -G is used", () => {
    const res = convertCurl(
      `curl -G -d "q=hello world" -d "page=2" https://api.example.com/search`,
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.summary.method).toBe("GET");
      expect(res.data).toContain("https://api.example.com/search?q=hello world&page=2");
      expect(res.data).not.toContain("body:");
    }
  });

  it("supports the --json shortcut and short flag clusters", () => {
    const res = convertCurl(`curl -sSL --json '{"active":true}' https://api.example.com/v1/flags`);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.summary.method).toBe("POST");
      expect(res.data).toContain('"Content-Type": "application/json"');
      expect(res.data).toContain('"Accept": "application/json"');
      expect(res.notes.join(" ")).not.toContain("-s");
    }
  });

  it("honours --flag=value syntax", () => {
    const res = convertCurl(`curl --url=https://api.example.com/ping --header='X-Api-Key: k-123'`);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data).toContain('"X-Api-Key": "k-123"');
      expect(res.data).toContain("https://api.example.com/ping");
    }
  });

  it("converts cookie strings into a Cookie header", () => {
    const res = convertCurl(`curl -b "session=abc123" https://api.example.com/dashboard`);
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.data).toContain('"Cookie": "session=abc123"');
  });

  it("rejects empty input with a helpful message", () => {
    const res = convertCurl("   \n  ");
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toContain("Input is empty");
  });

  it("reports unterminated quotes with line and column", () => {
    const res = convertCurl('curl https://api.example.com -H "X-Test: 1');
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toContain("Unterminated double quote");
      expect(res.error).toMatch(/^Line 1, Col \d+/);
      expect(res.line).toBe(1);
    }
  });

  it("reports malformed headers deterministically", () => {
    const res = convertCurl(`curl https://api.example.com -H "BrokenHeader"`);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toContain("Invalid header");
  });

  it("rejects unsupported URL schemes", () => {
    const res = convertCurl("curl ftp://example.com/file.json");
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toContain("Invalid URL");
  });

  it("reports missing URLs instead of generating broken code", () => {
    const res = convertCurl("curl -X POST");
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toContain("No URL found");
  });

  it("converts multiple curl commands into separate request blocks", () => {
    const res = convertCurl(
      "curl https://api.example.com/a\ncurl -X DELETE https://api.example.com/b",
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.commandCount).toBe(2);
      expect(res.data).toContain("// Request 1: GET https://api.example.com/a");
      expect(res.data).toContain("// Request 2: DELETE https://api.example.com/b");
      expect(res.data).toContain("const response1 = await fetch(");
      expect(res.data).toContain("const response2 = await fetch(");
    }
  });

  it("wraps output in a named async function when requested", () => {
    const res = convertCurl("curl https://api.example.com/v1/users", {
      ...DEFAULT_OPTIONS,
      wrap: "async",
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.startsWith("async function fetchUsers() {")).toBe(true);
      expect(res.data).toContain("return response.json();");
    }
  });

  it("reads text responses as text and HEAD responses without a body", () => {
    const textRes = convertCurl(
      `curl https://api.example.com/health -H "Content-Type: text/plain"`,
    );
    expect(textRes.ok).toBe(true);
    if (textRes.ok) expect(textRes.data).toContain("const text = await response.text();");

    const headRes = convertCurl("curl -I https://api.example.com/health");
    expect(headRes.ok).toBe(true);
    if (headRes.ok) {
      expect(headRes.summary.method).toBe("HEAD");
      expect(headRes.data).toContain("HEAD responses have no body to read.");
    }
  });

  it("handles large payloads without truncation", () => {
    const payload = "x".repeat(200_000);
    const res = convertCurl(
      `curl https://api.example.com/upload -H "Content-Type: text/plain" -d "${payload}"`,
    );
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.data.length).toBeGreaterThan(200_000);
  });

  it("preserves unicode header values and JSON bodies", () => {
    const res = convertCurl(
      `curl https://api.example.com/notes -H "X-Greeting: नमस्ते" -H "Content-Type: application/json" -d '{"note":"café 🚀"}'`,
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data).toContain("नमस्ते");
      expect(res.data).toContain("café 🚀");
    }
  });

  it("notes flags that cannot be mapped to fetch", () => {
    const res = convertCurl("curl -x http://proxy.local:8080 -k https://api.example.com/secure");
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.notes.join(" ")).toContain("-k");
      expect(res.notes.join(" ")).toContain("-x");
    }
  });
});
