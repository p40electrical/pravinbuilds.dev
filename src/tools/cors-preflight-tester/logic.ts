/**
 * Pure CORS preflight and actual-response simulation.
 *
 * The rules follow the WHATWG Fetch Standard (CORS check, CORS-preflight fetch,
 * CORS-safelisted request headers). No DOM, React, or network access.
 */

export interface CorsInput {
  origin: string;
  method: string;
  url: string;
  requestHeaders: string;
  responseHeaders: string;
  credentials: boolean;
  preflightStatus: string;
}

export type CheckPhase = "request" | "preflight" | "actual";
export type CheckStatus = "pass" | "fail" | "warn" | "info";
export type CorsVerdict = "allowed" | "blocked" | "same-origin";
export type FixStack = "express" | "spring" | "nginx";

export interface CorsCheck {
  id: string;
  phase: CheckPhase;
  label: string;
  status: CheckStatus;
  detail: string;
  fix?: string;
  /** Chrome-style console text for the first blocking check. */
  browserReason?: string;
}

export interface CorsSimulation {
  verdict: CorsVerdict;
  preflightRequired: boolean;
  headline: string;
  browserError: string | null;
  checks: CorsCheck[];
  report: string;
  unsafeHeaders: string[];
  preflightHeaders: { name: string; value: string }[];
  passingHeaders: string;
  summary: {
    origin: string;
    method: string;
    url: string;
    credentials: boolean;
  };
  status: number;
}

export type CorsSimulationResult =
  | { ok: true; data: CorsSimulation }
  | { ok: false; error: string; line?: number };

export interface ParsedHeader {
  name: string;
  value: string;
  line: number;
}

interface HeaderBlock {
  headers: ParsedHeader[];
  warnings: string[];
  detectedStatus: number | null;
}

interface RequestAnalysis {
  origin: string;
  method: string;
  target: URL | null;
  credentials: boolean;
  sameOrigin: boolean;
  preflightRequired: boolean;
  unsafeHeaders: string[];
  strippedHeaders: string[];
  warnings: string[];
}

interface HeaderCheck {
  status: CheckStatus;
  detail: string;
  fix?: string;
  browserReason?: string;
}

const TOKEN_RE = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const METHOD_RE = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const MAX_HEADER_CHARS = 32 * 1024;
const MAX_HEADER_COUNT = 200;
const MAX_HEADER_VALUE_CHARS = 8192;
const MAX_LINES = 500;
const SAFELISTED_METHODS = new Set(["GET", "HEAD", "POST"]);
const NORMALIZED_METHODS = new Set(["DELETE", "GET", "HEAD", "OPTIONS", "POST", "PUT"]);
const FORBIDDEN_METHODS = new Set(["CONNECT", "TRACE", "TRACK"]);
const SAFELISTED_HEADER_NAMES = new Set([
  "accept",
  "accept-language",
  "content-language",
  "content-type",
  "range",
]);
const FORBIDDEN_HEADER_NAMES = new Set([
  "accept-charset",
  "accept-encoding",
  "access-control-request-headers",
  "access-control-request-method",
  "connection",
  "content-length",
  "cookie",
  "cookie2",
  "date",
  "dnt",
  "expect",
  "host",
  "keep-alive",
  "origin",
  "referer",
  "set-cookie",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "via",
]);
const METHOD_OVERRIDE_HEADERS = new Set([
  "x-http-method",
  "x-http-method-override",
  "x-method-override",
]);
const CORS_UNSAFE_BYTES = new Set([
  0x22, 0x28, 0x29, 0x3a, 0x3c, 0x3e, 0x3f, 0x40, 0x5b, 0x5c, 0x5d, 0x7b, 0x7d, 0x7f,
]);

const PHASE_LABELS: Record<CheckPhase, string> = {
  request: "Request",
  preflight: "Preflight response (OPTIONS)",
  actual: "Actual response",
};

const encoder = new TextEncoder();

function byteLength(value: string): number {
  return encoder.encode(value).length;
}

function hasCorsUnsafeByte(value: string): boolean {
  for (const byte of encoder.encode(value)) {
    if ((byte < 0x20 || byte === 0x7f) && byte !== 0x09) return true;
    if (CORS_UNSAFE_BYTES.has(byte)) return true;
  }
  return false;
}

function normalizeWhitespace(value: string): string {
  return value.replace(/^[\t ]+|[\t ]+$/g, "");
}

function splitList(values: string[]): string[] {
  return values
    .flatMap((value) => value.split(","))
    .map((value) => value.trim())
    .filter(Boolean);
}

function toHeaderMap(headers: ParsedHeader[]): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const header of headers) {
    const key = header.name.toLowerCase();
    const list = map.get(key);
    if (list) list.push(header.value);
    else map.set(key, [header.value]);
  }
  return map;
}

function valuesOf(map: Map<string, string[]>, name: string): string[] {
  return map.get(name) ?? [];
}

function isForbiddenHeader(name: string, value: string): boolean {
  const lower = name.toLowerCase();
  if (FORBIDDEN_HEADER_NAMES.has(lower)) return true;
  if (lower.startsWith("proxy-") || lower.startsWith("sec-")) return true;
  if (METHOD_OVERRIDE_HEADERS.has(lower)) {
    return splitList([value]).some((method) => FORBIDDEN_METHODS.has(method.toUpperCase()));
  }
  return false;
}

function isSafelistedContentType(value: string): boolean {
  if (hasCorsUnsafeByte(value)) return false;
  const essence = value.split(";")[0]?.trim().toLowerCase() ?? "";
  return (
    essence === "application/x-www-form-urlencoded" ||
    essence === "multipart/form-data" ||
    essence === "text/plain"
  );
}

function isSafelistedRange(value: string): boolean {
  const match = /^bytes=(\d+)-(\d*)$/.exec(value);
  if (!match) return false;
  if (match[2] === "") return true;
  try {
    return BigInt(match[1]) <= BigInt(match[2]);
  } catch {
    return false;
  }
}

function isSafelistedHeader(name: string, value: string): boolean {
  if (byteLength(value) > 128) return false;
  const lower = name.toLowerCase();
  if (!SAFELISTED_HEADER_NAMES.has(lower)) return false;

  switch (lower) {
    case "accept":
      return !hasCorsUnsafeByte(value);
    case "accept-language":
    case "content-language":
      return /^[0-9A-Za-z *,\-.;=]*$/.test(value);
    case "content-type":
      return isSafelistedContentType(value);
    case "range":
      return isSafelistedRange(value);
    default:
      return false;
  }
}

function normalizeMethod(raw: string): string {
  const method = raw.trim();
  const upper = method.toUpperCase();
  return NORMALIZED_METHODS.has(upper) ? upper : method;
}

function normalizeOrigin(
  raw: string,
): { ok: true; origin: string; warning: string | null } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: "Enter the page origin, for example https://app.example.com." };
  }
  if (trimmed.toLowerCase() === "null") {
    return { ok: true, origin: "null", warning: null };
  }

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return {
      ok: false,
      error:
        "The origin is not a valid URL. Use a serialized origin such as https://app.example.com.",
    };
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return { ok: false, error: "The origin must use http or https." };
  }

  const origin = url.origin;
  const warning =
    trimmed === origin
      ? null
      : `Origin normalized to ${origin}. An Origin header never includes a path, query, or trailing slash.`;
  return { ok: true, origin, warning };
}

function parseTarget(raw: string): { ok: true; target: URL | null } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, target: null };

  let target: URL;
  try {
    target = new URL(trimmed);
  } catch {
    return {
      ok: false,
      error:
        "The request URL is not valid. Include the full URL, for example https://api.example.com/v1/orders.",
    };
  }

  if (target.protocol !== "http:" && target.protocol !== "https:") {
    return { ok: false, error: "The request URL must use http or https." };
  }

  target.hash = "";
  return { ok: true, target };
}

export function parseHeaderBlock(
  raw: string,
  label: string,
): { ok: true; data: HeaderBlock } | { ok: false; error: string; line?: number } {
  if (raw.length > MAX_HEADER_CHARS) {
    return {
      ok: false,
      error: `The ${label} block is too large (limit ${MAX_HEADER_CHARS / 1024} KB). Paste only the header block.`,
    };
  }

  const headers: ParsedHeader[] = [];
  const warnings: string[] = [];
  let detectedStatus: number | null = null;
  const lines = raw.replace(/\r\n?/g, "\n").split("\n");

  if (lines.length > MAX_LINES) {
    return { ok: false, error: `The ${label} block has too many lines (limit ${MAX_LINES}).` };
  }

  for (let index = 0; index < lines.length; index += 1) {
    const lineNumber = index + 1;
    const line = lines[index];
    if (!line.trim()) continue;

    const trimmed = line.trim();
    if (trimmed.startsWith("#")) continue;

    if (/^HTTP\/\d(?:\.\d)?\s+\d{3}(?:\s|$)/i.test(trimmed)) {
      const statusMatch = /^HTTP\/\d(?:\.\d)?\s+(\d{3})(?:\s|$)/i.exec(trimmed);
      if (statusMatch) {
        const status = Number(statusMatch[1]);
        if (detectedStatus !== null && detectedStatus !== status) {
          warnings.push(
            `${label} line ${lineNumber}: a second status line (${status}) was ignored; set the OPTIONS status explicitly.`,
          );
        } else {
          detectedStatus = status;
        }
      }
      continue;
    }

    if (trimmed.startsWith(":")) {
      warnings.push(
        `${label} line ${lineNumber}: HTTP/2 pseudo-header "${trimmed.split(":")[0]}" was ignored.`,
      );
      continue;
    }

    if (/^[\t ]/.test(line)) {
      if (headers.length === 0) {
        return {
          ok: false,
          error: `${label} line ${lineNumber}: a folded header has no header to attach to.`,
          line: lineNumber,
        };
      }
      const previous = headers[headers.length - 1];
      previous.value = `${previous.value} ${trimmed}`.trim();
      warnings.push(
        `${label} line ${lineNumber}: folded header joined to "${previous.name}"; obsolete line folding is rejected by browsers.`,
      );
      continue;
    }

    const colon = line.indexOf(":");
    if (colon === -1) {
      return {
        ok: false,
        error: `${label} line ${lineNumber}: expected "Name: value".`,
        line: lineNumber,
      };
    }

    const name = normalizeWhitespace(line.slice(0, colon));
    const value = normalizeWhitespace(line.slice(colon + 1));

    if (!name) {
      return {
        ok: false,
        error: `${label} line ${lineNumber}: the header name is empty.`,
        line: lineNumber,
      };
    }
    if (!TOKEN_RE.test(name)) {
      return {
        ok: false,
        error: `${label} line ${lineNumber}: "${name}" is not a valid header name.`,
        line: lineNumber,
      };
    }
    if (value.includes("\0")) {
      return {
        ok: false,
        error: `${label} line ${lineNumber}: the header value contains a NUL byte.`,
        line: lineNumber,
      };
    }
    if (value.length > MAX_HEADER_VALUE_CHARS) {
      return {
        ok: false,
        error: `${label} line ${lineNumber}: the header value is longer than ${MAX_HEADER_VALUE_CHARS} characters.`,
        line: lineNumber,
      };
    }

    headers.push({ name, value, line: lineNumber });
    if (headers.length > MAX_HEADER_COUNT) {
      return {
        ok: false,
        error: `${label} has more than ${MAX_HEADER_COUNT} headers. Paste only the headers for this response.`,
      };
    }
  }

  return { ok: true, data: { headers, warnings, detectedStatus } };
}

function analyzeRequest(
  input: CorsInput,
  parsedRequestHeaders: HeaderBlock,
): { ok: true; data: RequestAnalysis } | { ok: false; error: string } {
  const originResult = normalizeOrigin(input.origin);
  if (!originResult.ok) return originResult;

  const method = normalizeMethod(input.method);
  if (!method) {
    return { ok: false, error: "Enter the request method, for example PUT or POST." };
  }
  if (!METHOD_RE.test(method)) {
    return { ok: false, error: `"${method}" is not a valid HTTP method token.` };
  }
  if (FORBIDDEN_METHODS.has(method.toUpperCase())) {
    return {
      ok: false,
      error: "Fetch rejects CONNECT, TRACE, and TRACK methods before a CORS check can run.",
    };
  }

  const targetResult = parseTarget(input.url);
  if (!targetResult.ok) return targetResult;

  const warnings = [...parsedRequestHeaders.warnings];
  if (originResult.warning) warnings.push(originResult.warning);

  const unsafe = new Set<string>();
  const safelistedNames = new Set<string>();
  const stripped = new Set<string>();
  let safelistBytes = 0;

  for (const header of parsedRequestHeaders.headers) {
    if (isForbiddenHeader(header.name, header.value)) {
      stripped.add(header.name.toLowerCase());
      continue;
    }
    if (isSafelistedHeader(header.name, header.value)) {
      safelistedNames.add(header.name.toLowerCase());
      safelistBytes += byteLength(header.value);
    } else {
      unsafe.add(header.name.toLowerCase());
    }
  }

  if (safelistBytes > 1024) {
    for (const name of safelistedNames) unsafe.add(name);
    warnings.push(
      "The CORS-safelisted request headers total more than 1024 bytes, so the browser adds all of them to the preflight.",
    );
  }

  if (stripped.size > 0) {
    warnings.push(
      `Fetch removes forbidden request headers before sending: ${[...stripped].sort().join(", ")}. Use credentials mode for cookies and let the browser set Origin.`,
    );
  }

  const unsafeHeaders = [...unsafe].sort();
  const preflightRequired = unsafeHeaders.length > 0 || !SAFELISTED_METHODS.has(method);
  const target = targetResult.target;
  const sameOrigin =
    target !== null && originResult.origin !== "null" && target.origin === originResult.origin;

  return {
    ok: true,
    data: {
      origin: originResult.origin,
      method,
      target,
      credentials: input.credentials,
      sameOrigin,
      preflightRequired,
      unsafeHeaders,
      strippedHeaders: [...stripped].sort(),
      warnings,
    },
  };
}

function checkAllowOrigin(
  map: Map<string, string[]>,
  origin: string,
  credentials: boolean,
): HeaderCheck {
  const values = valuesOf(map, "access-control-allow-origin");
  const fix = `Access-Control-Allow-Origin: ${origin}`;

  if (values.length === 0) {
    return {
      status: "fail",
      detail:
        "No Access-Control-Allow-Origin header was returned, so the browser blocks the response.",
      fix,
      browserReason:
        "No 'Access-Control-Allow-Origin' header is present on the requested resource.",
    };
  }

  if (values.length > 1) {
    return {
      status: "fail",
      detail: `The response returned ${values.length} Access-Control-Allow-Origin headers. Browsers combine them into one comma-separated value that cannot match an origin. Send exactly one.`,
      fix,
      browserReason:
        "The 'Access-Control-Allow-Origin' header contains multiple values, but only one is allowed.",
    };
  }

  const value = values[0].trim();
  if (value.includes(",")) {
    return {
      status: "fail",
      detail: `The header value "${value}" contains more than one origin. Access-Control-Allow-Origin accepts a single origin or the wildcard.`,
      fix,
      browserReason:
        "The 'Access-Control-Allow-Origin' header contains multiple values, but only one is allowed.",
    };
  }

  if (!value) {
    return {
      status: "fail",
      detail: "The Access-Control-Allow-Origin header is present but empty.",
      fix,
      browserReason:
        "No 'Access-Control-Allow-Origin' header is present on the requested resource.",
    };
  }

  if (credentials) {
    if (value === "*") {
      return {
        status: "fail",
        detail:
          'The wildcard "*" is not allowed when credentials mode is include. Echo the exact request origin instead.',
        fix,
        browserReason:
          "The value of the 'Access-Control-Allow-Origin' header in the response must not be the wildcard '*' when the request's credentials mode is 'include'.",
      };
    }
    if (value !== origin) {
      return {
        status: "fail",
        detail: `Received "${value}" but the request origin is "${origin}". The comparison is exact: no trailing slash, no case folding.`,
        fix,
        browserReason: `The 'Access-Control-Allow-Origin' header has a value '${value}' that is not equal to the supplied origin.`,
      };
    }
    return {
      status: "pass",
      detail: `"${value}" exactly matches the request origin, which the credential rules require.`,
    };
  }

  if (value === "*") {
    return {
      status: "pass",
      detail: '"*" allows the request because credentials mode is omit.',
    };
  }
  if (value === origin) {
    return {
      status: "pass",
      detail: `"${value}" matches the request origin.`,
    };
  }

  return {
    status: "fail",
    detail: `Received "${value}" but the request origin is "${origin}". The comparison is exact: no trailing slash, no case folding.`,
    fix,
    browserReason: `The 'Access-Control-Allow-Origin' header has a value '${value}' that is not equal to the supplied origin.`,
  };
}

function checkAllowCredentials(map: Map<string, string[]>): HeaderCheck {
  const values = valuesOf(map, "access-control-allow-credentials");
  const fix = "Access-Control-Allow-Credentials: true";

  if (values.length === 0) {
    return {
      status: "fail",
      detail:
        "Credentials mode include requires Access-Control-Allow-Credentials: true on the preflight and the actual response.",
      fix,
      browserReason:
        "The value of the 'Access-Control-Allow-Credentials' header in the response is '' which must be 'true' when the request's credentials mode is 'include'.",
    };
  }

  if (values.length > 1) {
    return {
      status: "fail",
      detail:
        "More than one Access-Control-Allow-Credentials header was returned. Send exactly one.",
      fix,
      browserReason:
        "The 'Access-Control-Allow-Credentials' header contains multiple values, but only one is allowed.",
    };
  }

  const value = values[0].trim();
  if (value !== "true") {
    return {
      status: "fail",
      detail: `Received "${value}". The only accepted value is the lowercase string true.`,
      fix,
      browserReason: `The value of the 'Access-Control-Allow-Credentials' header in the response is '${value}' which must be 'true' when the request's credentials mode is 'include'.`,
    };
  }

  return {
    status: "pass",
    detail: "Access-Control-Allow-Credentials is exactly true.",
  };
}

function checkAllowMethods(
  map: Map<string, string[]>,
  method: string,
  credentials: boolean,
): HeaderCheck {
  const values = valuesOf(map, "access-control-allow-methods");
  const fix = `Access-Control-Allow-Methods: ${method}`;

  if (values.length === 0) {
    return {
      status: "fail",
      detail: `${method} is not CORS-safelisted, so the preflight must list it in Access-Control-Allow-Methods.`,
      fix,
      browserReason: `Method ${method} is not allowed by Access-Control-Allow-Methods in preflight response.`,
    };
  }

  const methods = splitList(values);
  if (methods.includes(method)) {
    return {
      status: "pass",
      detail: `Access-Control-Allow-Methods lists ${method}.`,
    };
  }

  if (methods.includes("*") && !credentials) {
    return {
      status: "pass",
      detail: `The "*" wildcard allows ${method} because credentials mode is omit.`,
    };
  }

  if (methods.includes("*") && credentials) {
    return {
      status: "fail",
      detail: `The "*" wildcard is ignored when credentials mode is include. List ${method} explicitly.`,
      fix,
      browserReason: `Method ${method} is not allowed by Access-Control-Allow-Methods in preflight response.`,
    };
  }

  return {
    status: "fail",
    detail: `Access-Control-Allow-Methods is "${values.join(", ")}", which does not include ${method}. Method names are case-sensitive.`,
    fix,
    browserReason: `Method ${method} is not allowed by Access-Control-Allow-Methods in preflight response.`,
  };
}

function checkAllowHeaders(
  map: Map<string, string[]>,
  unsafeHeaders: string[],
  credentials: boolean,
): HeaderCheck {
  const values = valuesOf(map, "access-control-allow-headers");
  const allowed = splitList(values).map((name) => name.toLowerCase());
  const missing = unsafeHeaders.filter((name) => !allowed.includes(name));
  const fix = `Access-Control-Allow-Headers: ${unsafeHeaders.join(", ")}`;

  if (missing.length === 0) {
    return {
      status: "pass",
      detail:
        unsafeHeaders.length === 0
          ? "No non-safelisted request headers need to be listed."
          : `All ${unsafeHeaders.length} non-safelisted request headers are listed.`,
    };
  }

  const parts = [`Missing from Access-Control-Allow-Headers: ${missing.join(", ")}.`];
  if (values.length === 0) {
    parts.push("No Access-Control-Allow-Headers header was returned.");
  } else if (allowed.includes("*") && credentials) {
    parts.push('The "*" wildcard is ignored when credentials mode is include.');
  } else if (allowed.includes("*") && missing.includes("authorization")) {
    parts.push("The * wildcard never covers Authorization; list it explicitly.");
  } else if (allowed.includes("*")) {
    parts.push("The * wildcard covers ordinary header names.");
  }

  return {
    status: "fail",
    detail: parts.join(" "),
    fix,
    browserReason: `Request header field ${missing[0]} is not allowed by Access-Control-Allow-Headers in preflight response.`,
  };
}

function maxAgeCheck(map: Map<string, string[]>): CorsCheck {
  const values = valuesOf(map, "access-control-max-age");
  const id = "preflight.max-age";
  const label = "Access-Control-Max-Age";
  const fix = "Access-Control-Max-Age: 600";

  if (values.length === 0) {
    return {
      id,
      phase: "preflight",
      label,
      status: "info",
      detail: "No Max-Age header; the browser uses its 5-second default and re-preflights soon.",
      fix,
    };
  }

  if (values.length > 1) {
    return {
      id,
      phase: "preflight",
      label,
      status: "warn",
      detail:
        "Multiple Access-Control-Max-Age headers were returned; browsers fall back to 5 seconds.",
      fix,
    };
  }

  const raw = values[0].trim();
  if (!/^\d+$/.test(raw)) {
    return {
      id,
      phase: "preflight",
      label,
      status: "warn",
      detail: `"${raw}" is not a non-negative integer, so browsers use the 5-second default.`,
      fix,
    };
  }

  const seconds = Number(raw);
  if (seconds === 0) {
    return {
      id,
      phase: "preflight",
      label,
      status: "info",
      detail: "Max-Age is 0, so every request repeats the preflight.",
      fix,
    };
  }
  if (seconds > 86400) {
    return {
      id,
      phase: "preflight",
      label,
      status: "warn",
      detail: `Max-Age is ${seconds} seconds. Chrome caps preflight caching at 7200 seconds and Firefox at 86400, so the value is clamped.`,
      fix,
    };
  }
  if (seconds > 7200) {
    return {
      id,
      phase: "preflight",
      label,
      status: "info",
      detail: `Max-Age is ${seconds} seconds; Chrome caps preflight caching at 7200 seconds, Firefox at 86400.`,
      fix,
    };
  }
  return {
    id,
    phase: "preflight",
    label,
    status: "info",
    detail: `The browser may cache this preflight for up to ${seconds} seconds.`,
    fix,
  };
}

function varyCheck(map: Map<string, string[]>, allowOrigin: string): CorsCheck | null {
  if (allowOrigin === "*") return null;
  const values = valuesOf(map, "vary");
  const vary = splitList(values).map((value) => value.toLowerCase());
  if (vary.includes("origin") || vary.includes("*")) return null;

  return {
    id: "actual.vary",
    phase: "actual",
    label: "Vary",
    status: "warn",
    detail:
      "Access-Control-Allow-Origin reflects one origin, but Vary does not list Origin. A shared cache can serve the wrong ACAO value to another origin.",
    fix: "Vary: Origin",
  };
}

function exposeHeadersCheck(map: Map<string, string[]>, credentials: boolean): CorsCheck {
  const values = valuesOf(map, "access-control-expose-headers");
  const id = "actual.expose-headers";
  const label = "Access-Control-Expose-Headers";

  if (values.length === 0) {
    return {
      id,
      phase: "actual",
      label,
      status: "info",
      detail:
        "Only CORS-safelisted response headers are readable: Cache-Control, Content-Language, Content-Length, Content-Type, Expires, Last-Modified, and Pragma.",
    };
  }

  const exposed = splitList(values);
  if (exposed.includes("*") && credentials) {
    return {
      id,
      phase: "actual",
      label,
      status: "warn",
      detail:
        'With credentials mode include, "*" is treated literally, so no extra response headers are exposed. List header names explicitly.',
      fix: "Access-Control-Expose-Headers: X-Request-Id, X-RateLimit-Remaining",
    };
  }
  if (exposed.includes("*")) {
    return {
      id,
      phase: "actual",
      label,
      status: "info",
      detail: "All response headers are exposed because credentials mode is omit.",
    };
  }
  return {
    id,
    phase: "actual",
    label,
    status: "info",
    detail: `Extra response headers exposed to JavaScript: ${exposed.join(", ")}.`,
  };
}

function buildPassingHeaders(analysis: RequestAnalysis): string {
  const lines = [`Access-Control-Allow-Origin: ${analysis.origin}`];
  if (analysis.sameOrigin) return lines.join("\n");
  if (analysis.credentials) lines.push("Access-Control-Allow-Credentials: true");
  if (analysis.method && !SAFELISTED_METHODS.has(analysis.method)) {
    lines.push(`Access-Control-Allow-Methods: ${analysis.method}`);
  }
  if (analysis.unsafeHeaders.length > 0) {
    lines.push(`Access-Control-Allow-Headers: ${analysis.unsafeHeaders.join(", ")}`);
  }
  return lines.concat("Access-Control-Max-Age: 600", "Vary: Origin").join("\n");
}

export function buildFixSnippet(simulation: CorsSimulation, stack: FixStack): string {
  const { origin, method, credentials } = simulation.summary;
  const headers = simulation.unsafeHeaders;
  const preflight = simulation.preflightRequired;
  const quote = (value: string) => JSON.stringify(value);
  const headerList = headers.length > 0 ? headers.map((name) => quote(name)).join(", ") : null;
  const methodList = quote(method);

  if (stack === "express") {
    const options = [
      `origin: ${quote(origin)}`,
      `methods: [${methodList}]`,
      headerList ? `allowedHeaders: [${headerList}]` : null,
      credentials ? "credentials: true" : null,
      "maxAge: 600",
      "optionsSuccessStatus: 204",
    ].filter((line): line is string => Boolean(line));
    return `import cors from "cors";\n\napp.use(\n  cors({\n${options
      .map((line) => `    ${line},`)
      .join("\n")}\n  }),\n);`;
  }

  if (stack === "spring") {
    const chain = [
      `registry.addMapping("/api/**")`,
      `.allowedOrigins(${quote(origin)})`,
      `.allowedMethods(${methodList})`,
      headerList ? `.allowedHeaders(${headerList})` : null,
      credentials ? ".allowCredentials(true)" : null,
    ].filter((line): line is string => Boolean(line));

    if (preflight) {
      chain.push(".maxAge(600);");
    } else {
      chain[chain.length - 1] += ";";
    }

    return `@Configuration\npublic class CorsConfig implements WebMvcConfigurer {\n  @Override\n  public void addCorsMappings(CorsRegistry registry) {\n    ${chain.join("\n      ")}\n  }\n}`;
  }

  const nginx = [
    "location /api/ {",
    `  add_header Access-Control-Allow-Origin "${origin}" always;`,
    credentials ? '  add_header Access-Control-Allow-Credentials "true" always;' : null,
    preflight ? `  add_header Access-Control-Allow-Methods "${method}" always;` : null,
    headers.length > 0
      ? `  add_header Access-Control-Allow-Headers "${headers.join(", ")}" always;`
      : null,
    preflight ? '  add_header Access-Control-Max-Age "600" always;' : null,
    '  add_header Vary "Origin" always;',
    "",
    "  if ($request_method = OPTIONS) {",
    "    return 204;",
    "  }",
    "}",
  ]
    .filter((line): line is string => line !== null)
    .join("\n");
  return nginx;
}

function buildBrowserError(
  firstFailure: CorsCheck | undefined,
  analysis: RequestAnalysis,
): string | null {
  if (!firstFailure?.browserReason) return null;
  const target = analysis.target?.href ?? "the API";
  return `Access to fetch at '${target}' from origin '${analysis.origin}' has been blocked by CORS policy: ${firstFailure.browserReason}`;
}

function formatReport(
  analysis: RequestAnalysis,
  checks: CorsCheck[],
  status: number,
  verdict: CorsVerdict,
  browserError: string | null,
): string {
  const lines: string[] = ["CORS preflight simulation (local rules engine)"];
  lines.push(`Request: ${analysis.method} ${analysis.target?.href ?? "(URL not set)"}`);
  lines.push(`Origin: ${analysis.origin}`);
  lines.push(`Credentials: ${analysis.credentials ? "include" : "omit"}`);
  lines.push(`Preflight required: ${analysis.preflightRequired ? "yes" : "no"}`);
  if (analysis.preflightRequired) lines.push(`OPTIONS status: ${status}`);
  if (analysis.preflightRequired) {
    lines.push("Preflight request headers:");
    lines.push(`  Access-Control-Request-Method: ${analysis.method}`);
    if (analysis.unsafeHeaders.length > 0) {
      lines.push(`  Access-Control-Request-Headers: ${analysis.unsafeHeaders.join(",")}`);
    }
  }
  lines.push("");

  for (const phase of ["request", "preflight", "actual"] as const) {
    const group = checks.filter((check) => check.phase === phase);
    if (group.length === 0) continue;
    lines.push(PHASE_LABELS[phase]);
    for (const check of group) {
      lines.push(`  ${check.status.toUpperCase().padEnd(4)} ${check.label}`);
      lines.push(`        ${check.detail}`);
      if (check.fix) lines.push(`        Fix: ${check.fix}`);
    }
    lines.push("");
  }

  lines.push(`Verdict: ${verdict.toUpperCase()}`);
  if (browserError) lines.push(`Browser-style error: ${browserError}`);
  lines.push("No network request was made by this tool.");
  return lines.join("\n");
}

export function simulateCors(input: CorsInput): CorsSimulationResult {
  const requestBlock = parseHeaderBlock(input.requestHeaders, "Request header");
  if (!requestBlock.ok) return requestBlock;

  const responseBlock = parseHeaderBlock(input.responseHeaders, "Response header");
  if (!responseBlock.ok) return responseBlock;

  const analysisResult = analyzeRequest(input, requestBlock.data);
  if (!analysisResult.ok) return analysisResult;
  const analysis = analysisResult.data;

  const statusRaw = input.preflightStatus.trim();
  if (!/^[1-5]\d{2}$/.test(statusRaw)) {
    return { ok: false, error: "Enter the OPTIONS status as a three-digit code, usually 204." };
  }
  const status = Number(statusRaw);
  if (responseBlock.data.detectedStatus !== null && responseBlock.data.detectedStatus !== status) {
    return {
      ok: false,
      error: `The pasted header block starts with HTTP ${responseBlock.data.detectedStatus}, but the OPTIONS status is ${status}. Match the status field or remove the status line.`,
    };
  }

  const requestChecks: CorsCheck[] = [];
  for (const [index, warning] of analysis.warnings.entries()) {
    requestChecks.push({
      id: `request.warning.${index}`,
      phase: "request",
      label: "Input note",
      status: "warn",
      detail: warning,
    });
  }
  for (const [index, warning] of responseBlock.data.warnings.entries()) {
    requestChecks.push({
      id: `response.warning.${index}`,
      phase: "request",
      label: "Response input note",
      status: "warn",
      detail: warning,
    });
  }

  if (analysis.sameOrigin) {
    requestChecks.push({
      id: "request.same-origin",
      phase: "request",
      label: "Same-origin request",
      status: "info",
      detail:
        "The target URL has the same origin as the page, so the browser does not run the CORS protocol. Access-Control-* headers are ignored.",
    });
    const sameOriginAnalysis = { ...analysis, preflightRequired: false };
    const report = formatReport(sameOriginAnalysis, requestChecks, status, "same-origin", null);
    return {
      ok: true,
      data: {
        verdict: "same-origin",
        preflightRequired: false,
        headline: "Same-origin request: no CORS preflight or response check applies.",
        browserError: null,
        checks: requestChecks,
        report,
        unsafeHeaders: [],
        preflightHeaders: [],
        passingHeaders: buildPassingHeaders(analysis),
        summary: {
          origin: analysis.origin,
          method: analysis.method,
          url: analysis.target?.href ?? input.url.trim(),
          credentials: input.credentials,
        },
        status,
      },
    };
  }

  const preflight = analysis.preflightRequired;
  if (preflight) {
    requestChecks.push({
      id: "request.preflight",
      phase: "request",
      label: "Preflight required",
      status: "info",
      detail: [
        !SAFELISTED_METHODS.has(analysis.method)
          ? `${analysis.method} is not a CORS-safelisted method.`
          : null,
        analysis.unsafeHeaders.length > 0
          ? `Non-safelisted request headers: ${analysis.unsafeHeaders.join(", ")}.`
          : null,
      ]
        .filter(Boolean)
        .join(" "),
    });
  } else {
    requestChecks.push({
      id: "request.simple",
      phase: "request",
      label: "No preflight required",
      status: "info",
      detail: `${analysis.method} is CORS-safelisted and every request header is CORS-safelisted, so the browser sends the request directly.`,
    });
  }

  if (analysis.strippedHeaders.length > 0) {
    requestChecks.push({
      id: "request.stripped",
      phase: "request",
      label: "Forbidden headers removed",
      status: "warn",
      detail: `Fetch strips ${analysis.strippedHeaders.join(", ")} before sending. Cookies are controlled by credentials mode, not a manual Cookie header.`,
    });
  }

  const checks: CorsCheck[] = [...requestChecks];
  const responseMap = toHeaderMap(responseBlock.data.headers);

  if (preflight) {
    const statusOk = status >= 200 && status <= 299;
    checks.push({
      id: "preflight.status",
      phase: "preflight",
      label: "OPTIONS status",
      status: statusOk ? "pass" : "fail",
      detail: statusOk
        ? `HTTP ${status} is an ok status, so the browser reads the preflight headers.`
        : `HTTP ${status} is not an ok status. A preflight must return 2xx; redirects are not followed for preflight.`,
      fix: statusOk ? undefined : "OPTIONS 204 No Content",
      browserReason: statusOk
        ? undefined
        : "Response to preflight request doesn't pass access control check: It does not have HTTP ok status.",
    });

    const originCheck = checkAllowOrigin(responseMap, analysis.origin, input.credentials);
    checks.push({
      id: "preflight.origin",
      phase: "preflight",
      label: "Access-Control-Allow-Origin",
      ...originCheck,
    });

    if (input.credentials) {
      checks.push({
        id: "preflight.credentials",
        phase: "preflight",
        label: "Access-Control-Allow-Credentials",
        ...checkAllowCredentials(responseMap),
      });
    }

    if (!SAFELISTED_METHODS.has(analysis.method)) {
      checks.push({
        id: "preflight.methods",
        phase: "preflight",
        label: "Access-Control-Allow-Methods",
        ...checkAllowMethods(responseMap, analysis.method, input.credentials),
      });
    } else {
      checks.push({
        id: "preflight.methods-optional",
        phase: "preflight",
        label: "Access-Control-Allow-Methods",
        status: "info",
        detail: `${analysis.method} is CORS-safelisted, so the preflight does not need to list it.`,
      });
    }

    if (analysis.unsafeHeaders.length > 0) {
      checks.push({
        id: "preflight.headers",
        phase: "preflight",
        label: "Access-Control-Allow-Headers",
        ...checkAllowHeaders(responseMap, analysis.unsafeHeaders, input.credentials),
      });
    } else {
      checks.push({
        id: "preflight.headers-optional",
        phase: "preflight",
        label: "Access-Control-Allow-Headers",
        status: "info",
        detail:
          "No non-safelisted request headers, so Allow-Headers is not required for this request.",
      });
    }

    checks.push(maxAgeCheck(responseMap));
  }

  const actualOrigin = checkAllowOrigin(responseMap, analysis.origin, input.credentials);
  checks.push({
    id: "actual.origin",
    phase: "actual",
    label: "Access-Control-Allow-Origin",
    ...actualOrigin,
  });

  if (input.credentials) {
    checks.push({
      id: "actual.credentials",
      phase: "actual",
      label: "Access-Control-Allow-Credentials",
      ...checkAllowCredentials(responseMap),
    });
  }

  checks.push(exposeHeadersCheck(responseMap, input.credentials));

  const vary = varyCheck(
    responseMap,
    valuesOf(responseMap, "access-control-allow-origin")[0]?.trim() ?? "",
  );
  if (vary) checks.push(vary);

  const firstFailure = checks.find((check) => check.status === "fail");
  const verdict: CorsVerdict = firstFailure ? "blocked" : "allowed";
  const browserError = buildBrowserError(firstFailure, analysis);

  let headline: string;
  if (firstFailure) {
    const where = firstFailure.phase === "preflight" ? "preflight" : "actual response";
    headline = `Blocked at the ${where}: ${firstFailure.label}`;
  } else if (preflight) {
    headline = "Allowed: the preflight and actual response pass every CORS check.";
  } else {
    headline = "Allowed: this is a simple request, so no preflight is sent.";
  }

  const preflightHeaders = preflight
    ? [
        { name: "Access-Control-Request-Method", value: analysis.method },
        ...(analysis.unsafeHeaders.length > 0
          ? [
              {
                name: "Access-Control-Request-Headers",
                value: analysis.unsafeHeaders.join(","),
              },
            ]
          : []),
      ]
    : [];

  return {
    ok: true,
    data: {
      verdict,
      preflightRequired: preflight,
      headline,
      browserError,
      checks,
      report: formatReport(analysis, checks, status, verdict, browserError),
      unsafeHeaders: analysis.unsafeHeaders,
      preflightHeaders,
      passingHeaders: buildPassingHeaders(analysis),
      summary: {
        origin: analysis.origin,
        method: analysis.method,
        url: analysis.target?.href ?? input.url.trim(),
        credentials: input.credentials,
      },
      status,
    },
  };
}

export const SAMPLE_CORS_INPUT: CorsInput = {
  origin: "https://app.example.com",
  method: "PUT",
  url: "https://api.example.com/v1/orders/42",
  credentials: true,
  preflightStatus: "204",
  requestHeaders: [
    "Content-Type: application/json",
    "Authorization: Bearer demo-token",
    "X-Request-Id: 9f2c1a",
  ].join("\n"),
  responseHeaders: [
    "Access-Control-Allow-Origin: *",
    "Access-Control-Allow-Methods: GET, POST, PUT",
    "Access-Control-Allow-Headers: content-type",
    "Access-Control-Allow-Credentials: true",
    "Access-Control-Max-Age: 600",
  ].join("\n"),
};

export const EMPTY_CORS_INPUT: CorsInput = {
  origin: "",
  method: "",
  url: "",
  requestHeaders: "",
  responseHeaders: "",
  credentials: false,
  preflightStatus: "204",
};
