import { describe, expect, it } from "vitest";
import {
  DEFAULT_FILTER,
  DEFAULT_OPTIONS,
  SAMPLE_HAR,
  entriesToCurlScript,
  entryToCurl,
  filterEntries,
  parseHar,
} from "./logic";

describe("har-to-curl logic", () => {
  it("parses valid Chrome HAR entries, skips HTTP/2 pseudo-headers and browser noise", () => {
    const parsed = parseHar(SAMPLE_HAR);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.entries).toHaveLength(3);
    const postEntry = parsed.entries[0];
    const curl = entryToCurl(postEntry, DEFAULT_OPTIONS);

    expect(curl.command).toContain("curl \\\n  -X 'POST'");
    const singleLine = entryToCurl(postEntry, { ...DEFAULT_OPTIONS, shell: "single" });
    expect(singleLine.command).toContain("curl -X 'POST' 'https://api.example.com/v2/orders");
    expect(curl.command).toContain(
      "'https://api.example.com/v2/orders?include=items&api_key=demo_live_98765'",
    );
    expect(curl.command).toContain(
      "-H 'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.sample-qa-token'",
    );
    expect(curl.command).not.toContain(":authority");
    expect(curl.command).not.toContain(":method");
    expect(curl.command).not.toContain("sec-ch-ua");
    expect(curl.command).not.toContain("sec-fetch-mode");
    expect(curl.command).toContain("--compressed");
  });

  it("handles empty input and empty log.entries cleanly", () => {
    const empty = parseHar("   \n  ");
    expect(empty.ok).toBe(false);

    const noEntries = parseHar(JSON.stringify({ log: { version: "1.2", entries: [] } }));
    expect(noEntries.ok).toBe(false);
    if (!noEntries.ok) {
      expect(noEntries.error).toContain("0 HTTP request entries");
    }
  });

  it("reports deterministic line and column on malformed HAR JSON", () => {
    const badJson = '{\n  "log": {\n    "entries": [\n      { bad }\n    ]\n  }\n}';
    const res = parseHar(badJson);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toMatch(/Line \d+, Col \d+:/);
      expect(res.line).toBeGreaterThanOrEqual(4);
    }
  });

  it("redacts Authorization, Cookie values, query params, and JSON secret keys when enabled", () => {
    const parsed = parseHar(SAMPLE_HAR);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const sensitiveEntry = {
      ...parsed.entries[0],
      postData: {
        mimeType: "application/json",
        params: [],
        text: JSON.stringify({ user: "ada", password: "super-secret-value", token: "tok_999" }),
      },
    };

    const res = entryToCurl(sensitiveEntry, {
      ...DEFAULT_OPTIONS,
      redactSecrets: true,
    });

    expect(res.redactedCount).toBeGreaterThanOrEqual(5);
    expect(res.command).toContain("Bearer <REDACTED>");
    expect(res.command).toContain("session_id=<REDACTED>; locale=<REDACTED>");
    expect(res.command).toContain("api_key=REDACTED");
    expect(res.command).toContain('"password":"<REDACTED>"');
    expect(res.command).toContain('"token":"<REDACTED>"');
    expect(res.command).not.toContain("sample-qa-token");
    expect(res.command).not.toContain("sess_abc123");
    expect(res.command).not.toContain("super-secret-value");
  });

  it("handles UTF-8 BOM, Unicode payloads, single quotes, and PowerShell escaping", () => {
    const harWithBom = `\uFEFF${JSON.stringify({
      log: {
        version: "1.2",
        entries: [
          {
            request: {
              method: "POST",
              url: "https://api.example.com/v1/notes",
              headers: [{ name: "Content-Type", value: "application/json; charset=utf-8" }],
              cookies: [],
              queryString: [],
              postData: {
                mimeType: "application/json",
                text: `{"text":"O'Brien's café ☕","note":"line1\\nline2"}`,
              },
            },
            response: {
              status: 201,
              statusText: "Created",
              content: { mimeType: "application/json" },
            },
          },
        ],
      },
    })}`;

    const parsed = parseHar(harWithBom);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const bashOut = entryToCurl(parsed.entries[0], DEFAULT_OPTIONS);
    expect(bashOut.command).toContain("O'\\''Brien'\\''s café ☕");

    const psOut = entryToCurl(parsed.entries[0], { ...DEFAULT_OPTIONS, shell: "powershell" });
    expect(psOut.command).toContain("curl.exe");
    expect(psOut.command).toContain("O''Brien''s café ☕");
    expect(psOut.command).toContain("`\n  ");
  });

  it("filters API vs static assets and errors, and handles large 500-entry HAR captures", () => {
    const parsed = parseHar(SAMPLE_HAR);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const apiOnly = filterEntries(parsed.entries, { ...DEFAULT_FILTER, preset: "api" });
    expect(apiOnly).toHaveLength(2);

    const errorsOnly = filterEntries(parsed.entries, { ...DEFAULT_FILTER, preset: "errors" });
    expect(errorsOnly).toHaveLength(1);
    expect(errorsOnly[0].status).toBe(422);

    const largeEntries = Array.from({ length: 500 }, (_, i) => ({
      request: {
        method: i % 2 === 0 ? "GET" : "POST",
        url: `https://api.example.com/items/${i}`,
        headers: [{ name: "Accept", value: "application/json" }],
        cookies: [],
        queryString: [],
      },
      response: {
        status: i === 499 ? 500 : 200,
        statusText: i === 499 ? "Internal Server Error" : "OK",
        content: { mimeType: "application/json" },
      },
    }));

    const largeParsed = parseHar(
      JSON.stringify({ log: { version: "1.2", entries: largeEntries } }),
    );
    expect(largeParsed.ok).toBe(true);
    if (!largeParsed.ok) return;
    expect(largeParsed.entries).toHaveLength(500);

    const script = entriesToCurlScript(largeParsed.entries.slice(0, 3), DEFAULT_OPTIONS);
    expect(script.output).toContain("# 1. [200] GET /items/0");
    expect(script.output).toContain("# 3. [200] GET /items/2");
  });

  it("handles multipart/form-data and urlencoded params plus Cookie fallback", () => {
    const har = JSON.stringify({
      log: {
        version: "1.2",
        entries: [
          {
            request: {
              method: "POST",
              url: "https://api.example.com/upload",
              headers: [],
              cookies: [{ name: "sid", value: "xyz" }],
              queryString: [],
              postData: {
                mimeType: "multipart/form-data",
                params: [
                  { name: "title", value: "Bug screenshot" },
                  { name: "file", fileName: "error.png" },
                ],
              },
            },
            response: { status: 200, statusText: "OK", content: { mimeType: "application/json" } },
          },
        ],
      },
    });

    const parsed = parseHar(har);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const curl = entryToCurl(parsed.entries[0], DEFAULT_OPTIONS);
    expect(curl.command).toContain("-b 'sid=xyz'");
    expect(curl.command).toContain("-F 'title=Bug screenshot'");
    expect(curl.command).toContain("-F 'file=@error.png'");
    expect(curl.notes.length).toBeGreaterThan(0);
  });
});
