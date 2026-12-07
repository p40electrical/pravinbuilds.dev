/**
 * Pure HAR 1.2 parser, privacy sanitizer, and cURL generator.
 * Zero DOM, React, or network imports so it runs identically in Node tests and Web Workers.
 */

export type ShellFlavor = "bash" | "single" | "powershell";
export type FilterPreset = "all" | "api" | "errors";
export type MethodFilter = "ALL" | "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "OTHER";

export interface HarToCurlOptions {
  shell: ShellFlavor;
  redactSecrets: boolean;
  skipBrowserNoise: boolean;
  compressed: boolean;
  includeHeaders: boolean;
  insecure: boolean;
}

export interface HarFilterOptions {
  query: string;
  preset: FilterPreset;
  method: MethodFilter;
}

export const DEFAULT_OPTIONS: HarToCurlOptions = {
  shell: "bash",
  redactSecrets: false,
  skipBrowserNoise: true,
  compressed: true,
  includeHeaders: false,
  insecure: false,
};

export const DEFAULT_FILTER: HarFilterOptions = {
  query: "",
  preset: "all",
  method: "ALL",
};

export interface HarHeader {
  name: string;
  value: string;
}

export interface HarParam {
  name: string;
  value?: string;
  fileName?: string;
  contentType?: string;
}

export interface HarCookie {
  name: string;
  value: string;
}

export interface HarPostData {
  mimeType: string;
  text?: string;
  encoding?: string;
  params: HarParam[];
}

export interface HarEntryRecord {
  index: number;
  method: string;
  url: string;
  host: string;
  pathname: string;
  status: number;
  statusText: string;
  mimeType: string;
  resourceType: string;
  isApiLike: boolean;
  timeMs: number | null;
  startedDateTime: string;
  headers: HarHeader[];
  cookies: HarCookie[];
  queryString: HarParam[];
  postData: HarPostData | null;
}

export type HarParseResult =
  | {
      ok: true;
      entries: HarEntryRecord[];
      creatorName: string;
      harVersion: string;
      totalRawEntries: number;
      inputBytes: number;
    }
  | { ok: false; error: string; line?: number; column?: number };

export interface CurlBuildResult {
  command: string;
  redactedCount: number;
  notes: string[];
}

const SENSITIVE_HEADERS = new Set([
  "authorization",
  "proxy-authorization",
  "cookie",
  "set-cookie",
  "x-api-key",
  "x-auth-token",
  "x-csrf-token",
  "x-xsrf-token",
  "api-key",
  "x-access-token",
  "x-amz-security-token",
]);

const SENSITIVE_QUERY_KEYS = new Set([
  "token",
  "access_token",
  "refresh_token",
  "id_token",
  "api_key",
  "apikey",
  "key",
  "secret",
  "auth",
  "password",
  "passwd",
  "sig",
  "signature",
  "x-amz-signature",
  "x-amz-security-token",
  "x-amz-credential",
]);

const SENSITIVE_JSON_KEYS = new Set([
  "password",
  "passwd",
  "secret",
  "token",
  "access_token",
  "refresh_token",
  "id_token",
  "apikey",
  "api_key",
  "client_secret",
  "authorization",
  "credit_card",
  "cardnumber",
  "cvv",
  "ssn",
  "otp",
]);

const ALWAYS_SKIP_HEADERS = new Set(["content-length", "host", "connection", "keep-alive"]);

const BROWSER_NOISE_HEADERS = new Set([
  "sec-ch-ua",
  "sec-ch-ua-mobile",
  "sec-ch-ua-platform",
  "sec-ch-ua-full-version-list",
  "sec-ch-ua-arch",
  "sec-ch-ua-bitness",
  "sec-ch-ua-model",
  "sec-fetch-dest",
  "sec-fetch-mode",
  "sec-fetch-site",
  "sec-fetch-user",
  "upgrade-insecure-requests",
  "priority",
  "dnt",
  "te",
]);

const STATIC_ASSET_EXTENSIONS = [
  ".js",
  ".mjs",
  ".css",
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".svg",
  ".ico",
  ".woff",
  ".woff2",
  ".ttf",
  ".eot",
  ".map",
];

function positionToLineCol(input: string, pos: number): { line: number; column: number } {
  const clamped = Math.max(0, Math.min(pos, input.length));
  const before = input.slice(0, clamped);
  const lines = before.split("\n");
  return {
    line: lines.length,
    column: lines[lines.length - 1].length + 1,
  };
}

function extractJsonErrorLocation(
  input: string,
  message: string,
): { line: number; column: number } | null {
  const lineColMatch = /\bline\s+(\d+)\s+column\s+(\d+)\b/i.exec(message);
  if (lineColMatch) {
    return {
      line: Number(lineColMatch[1]),
      column: Number(lineColMatch[2]),
    };
  }
  const posMatch = /\bposition\s+(\d+)\b/i.exec(message);
  if (posMatch) {
    return positionToLineCol(input, Number(posMatch[1]));
  }
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function parseUrlParts(rawUrl: string): { host: string; pathname: string } {
  try {
    const parsed = new URL(rawUrl);
    return {
      host: parsed.host,
      pathname: `${parsed.pathname}${parsed.search}`,
    };
  } catch {
    return {
      host: "",
      pathname: rawUrl,
    };
  }
}

function inferResourceType(
  rawResourceType: unknown,
  pathname: string,
  mimeType: string,
): { resourceType: string; isApiLike: boolean } {
  const explicit = asString(rawResourceType).toLowerCase();
  if (explicit === "xhr" || explicit === "fetch") {
    return { resourceType: explicit, isApiLike: true };
  }
  if (explicit) {
    const isApiMime =
      mimeType.includes("json") || mimeType.includes("xml") || mimeType.includes("graphql");
    return { resourceType: explicit, isApiLike: isApiMime };
  }

  const lowerPath = pathname.split("?")[0].toLowerCase();
  const isStaticExt = STATIC_ASSET_EXTENSIONS.some((ext) => lowerPath.endsWith(ext));
  if (isStaticExt) {
    return { resourceType: "asset", isApiLike: false };
  }

  const lowerMime = mimeType.toLowerCase();
  if (
    lowerMime.includes("json") ||
    lowerMime.includes("xml") ||
    lowerMime.includes("graphql") ||
    lowerMime.includes("problem+json")
  ) {
    return { resourceType: "fetch", isApiLike: true };
  }

  if (
    lowerMime.includes("javascript") ||
    lowerMime.includes("css") ||
    lowerMime.includes("image/")
  ) {
    return { resourceType: "asset", isApiLike: false };
  }

  return { resourceType: "other", isApiLike: !lowerMime.includes("text/html") };
}

function normalizeHeaders(raw: unknown): HarHeader[] {
  if (!Array.isArray(raw)) return [];
  const out: HarHeader[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    const name = asString(item.name).trim();
    if (!name) continue;
    out.push({ name, value: asString(item.value) });
  }
  return out;
}

function normalizeCookies(raw: unknown): HarCookie[] {
  if (!Array.isArray(raw)) return [];
  const out: HarCookie[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    const name = asString(item.name).trim();
    if (!name) continue;
    out.push({ name, value: asString(item.value) });
  }
  return out;
}

function normalizeParams(raw: unknown): HarParam[] {
  if (!Array.isArray(raw)) return [];
  const out: HarParam[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    const name = asString(item.name);
    if (!name) continue;
    out.push({
      name,
      value: typeof item.value === "string" ? item.value : undefined,
      fileName: typeof item.fileName === "string" ? item.fileName : undefined,
      contentType: typeof item.contentType === "string" ? item.contentType : undefined,
    });
  }
  return out;
}

export function parseHar(rawInput: string): HarParseResult {
  const input = rawInput.charCodeAt(0) === 0xfeff ? rawInput.slice(1) : rawInput;
  if (!input.trim()) {
    return {
      ok: false,
      error: "Paste a HAR JSON payload, open a .har file, or click Load Example.",
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(input);
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : "Invalid JSON syntax.";
    const loc = extractJsonErrorLocation(input, rawMsg);
    if (loc) {
      return {
        ok: false,
        error: `Line ${loc.line}, Col ${loc.column}: ${rawMsg}`,
        ...loc,
      };
    }
    return { ok: false, error: `Invalid HAR JSON: ${rawMsg}` };
  }

  if (!isRecord(parsed) || !isRecord(parsed.log)) {
    return {
      ok: false,
      error: "Invalid HAR structure: missing top-level 'log' object (expected HAR 1.2 JSON).",
    };
  }

  const log = parsed.log;
  if (!Array.isArray(log.entries)) {
    return {
      ok: false,
      error: "Invalid HAR structure: 'log.entries' must be an array of HTTP requests.",
    };
  }

  const creator = isRecord(log.creator) ? asString(log.creator.name, "Unknown") : "Unknown";
  const harVersion = asString(log.version, "1.2");
  const entries: HarEntryRecord[] = [];

  for (let i = 0; i < log.entries.length; i++) {
    const rawEntry = log.entries[i];
    if (!isRecord(rawEntry) || !isRecord(rawEntry.request)) continue;

    const req = rawEntry.request;
    const url = asString(req.url).trim();
    if (!url) continue;

    const method = asString(req.method, "GET").trim().toUpperCase() || "GET";
    const resp = isRecord(rawEntry.response) ? rawEntry.response : {};
    const status = typeof resp.status === "number" ? resp.status : 0;
    const statusText = asString(resp.statusText);
    const content = isRecord(resp.content) ? resp.content : {};
    const mimeType = asString(content.mimeType);
    const { host, pathname } = parseUrlParts(url);
    const { resourceType, isApiLike } = inferResourceType(
      rawEntry._resourceType,
      pathname,
      mimeType,
    );

    let postData: HarPostData | null = null;
    if (isRecord(req.postData)) {
      postData = {
        mimeType: asString(req.postData.mimeType),
        text: typeof req.postData.text === "string" ? req.postData.text : undefined,
        encoding: typeof req.postData.encoding === "string" ? req.postData.encoding : undefined,
        params: normalizeParams(req.postData.params),
      };
    }

    entries.push({
      index: i,
      method,
      url,
      host,
      pathname,
      status,
      statusText,
      mimeType,
      resourceType,
      isApiLike,
      timeMs:
        typeof rawEntry.time === "number" && Number.isFinite(rawEntry.time)
          ? Math.round(rawEntry.time)
          : null,
      startedDateTime: asString(rawEntry.startedDateTime),
      headers: normalizeHeaders(req.headers),
      cookies: normalizeCookies(req.cookies),
      queryString: normalizeParams(req.queryString),
      postData,
    });
  }

  if (entries.length === 0) {
    return {
      ok: false,
      error:
        "This HAR log contains 0 HTTP request entries. Re-export from DevTools with 'Preserve log' enabled.",
    };
  }

  return {
    ok: true,
    entries,
    creatorName: creator,
    harVersion,
    totalRawEntries: log.entries.length,
    inputBytes: new TextEncoder().encode(rawInput).length,
  };
}

export function filterEntries(
  entries: HarEntryRecord[],
  filter: HarFilterOptions,
): HarEntryRecord[] {
  const q = filter.query.trim().toLowerCase();
  const knownMethods = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"]);

  return entries.filter((entry) => {
    if (filter.preset === "api" && !entry.isApiLike) return false;
    if (filter.preset === "errors" && entry.status > 0 && entry.status < 400) return false;

    if (filter.method !== "ALL") {
      if (filter.method === "OTHER") {
        if (knownMethods.has(entry.method)) return false;
      } else if (entry.method !== filter.method) {
        return false;
      }
    }

    if (q) {
      const matchesUrl = entry.url.toLowerCase().includes(q);
      const matchesMethod = entry.method.toLowerCase().includes(q);
      const matchesStatus = String(entry.status).includes(q);
      if (!matchesUrl && !matchesMethod && !matchesStatus) return false;
    }

    return true;
  });
}

function redactCookieHeaderValue(raw: string): { value: string; count: number } {
  const parts = raw.split(";");
  let count = 0;
  const masked = parts.map((part) => {
    const eqIdx = part.indexOf("=");
    if (eqIdx === -1) return part;
    const name = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (!val) return part;
    count += 1;
    return `${name}=<REDACTED>`;
  });
  return { value: masked.join("; "), count: count || 1 };
}

function redactHeaderValue(name: string, value: string): { value: string; redacted: boolean } {
  const lower = name.toLowerCase();
  if (!SENSITIVE_HEADERS.has(lower)) {
    return { value, redacted: false };
  }

  if (lower === "cookie") {
    const res = redactCookieHeaderValue(value);
    return { value: res.value, redacted: true };
  }

  if (lower === "authorization" || lower === "proxy-authorization") {
    const spaceIdx = value.indexOf(" ");
    if (spaceIdx > 0) {
      const scheme = value.slice(0, spaceIdx);
      return { value: `${scheme} <REDACTED>`, redacted: true };
    }
  }

  return { value: "<REDACTED>", redacted: true };
}

function redactUrlQuery(rawUrl: string): { url: string; count: number } {
  let count = 0;
  try {
    const parsed = new URL(rawUrl);
    for (const [k] of parsed.searchParams.entries()) {
      if (SENSITIVE_QUERY_KEYS.has(k.toLowerCase())) {
        parsed.searchParams.set(k, "REDACTED");
        count += 1;
      }
    }
    return { url: parsed.toString(), count };
  } catch {
    return { url: rawUrl, count: 0 };
  }
}

function redactJsonValue(node: unknown): { value: unknown; count: number } {
  if (Array.isArray(node)) {
    let count = 0;
    const mapped = node.map((item) => {
      const res = redactJsonValue(item);
      count += res.count;
      return res.value;
    });
    return { value: mapped, count };
  }
  if (isRecord(node)) {
    let count = 0;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node)) {
      if (SENSITIVE_JSON_KEYS.has(k.toLowerCase()) && v !== null && typeof v !== "object") {
        out[k] = "<REDACTED>";
        count += 1;
      } else {
        const res = redactJsonValue(v);
        out[k] = res.value;
        count += res.count;
      }
    }
    return { value: out, count };
  }
  return { value: node, count: 0 };
}

function quoteBash(value: string): string {
  const cleaned = value.includes("\0") ? value.replace(/\0/g, "") : value;
  if (/[\r\n\t]/.test(cleaned)) {
    const escaped = cleaned
      .replace(/\\/g, "\\\\")
      .replace(/'/g, "\\'")
      .replace(/\r/g, "\\r")
      .replace(/\n/g, "\\n")
      .replace(/\t/g, "\\t");
    return `$'${escaped}'`;
  }
  return `'${cleaned.replace(/'/g, "'\\''")}'`;
}

function quotePowerShell(value: string): string {
  const cleaned = value.replace(/\0/g, "");
  return `'${cleaned.replace(/'/g, "''")}'`;
}

function quoteArg(value: string, shell: ShellFlavor): string {
  return shell === "powershell" ? quotePowerShell(value) : quoteBash(value);
}

export function entryToCurl(entry: HarEntryRecord, options: HarToCurlOptions): CurlBuildResult {
  const notes: string[] = [];
  let redactedCount = 0;

  let targetUrl = entry.url;
  if (options.redactSecrets) {
    const urlRes = redactUrlQuery(targetUrl);
    targetUrl = urlRes.url;
    redactedCount += urlRes.count;
  }

  const tokens: string[] = [];
  const binary = options.shell === "powershell" ? "curl.exe" : "curl";
  tokens.push(binary);

  if (options.includeHeaders) tokens.push("-i");
  if (options.insecure) tokens.push("-k");

  const hasPostBody = Boolean(
    entry.postData &&
      ((entry.postData.text && entry.postData.text.length > 0) || entry.postData.params.length > 0),
  );

  if (entry.method !== "GET" || hasPostBody) {
    tokens.push(`-X ${quoteArg(entry.method, options.shell)}`);
  }

  tokens.push(quoteArg(targetUrl, options.shell));

  let hasCookieHeader = false;
  let sawAcceptEncoding = false;

  for (const header of entry.headers) {
    const lower = header.name.toLowerCase();
    if (lower.startsWith(":")) continue;
    if (ALWAYS_SKIP_HEADERS.has(lower)) continue;
    if (lower === "accept-encoding") {
      sawAcceptEncoding = true;
      if (options.compressed) continue;
    }
    if (options.skipBrowserNoise && BROWSER_NOISE_HEADERS.has(lower)) continue;
    if (lower === "cookie") hasCookieHeader = true;

    let headerValue = header.value;
    if (options.redactSecrets) {
      const res = redactHeaderValue(header.name, headerValue);
      headerValue = res.value;
      if (res.redacted) redactedCount += 1;
    }

    tokens.push(`-H ${quoteArg(`${header.name}: ${headerValue}`, options.shell)}`);
  }

  if (!hasCookieHeader && entry.cookies.length > 0) {
    const cookieStr = entry.cookies
      .map((c) => {
        if (options.redactSecrets) {
          redactedCount += 1;
          return `${c.name}=<REDACTED>`;
        }
        return `${c.name}=${c.value}`;
      })
      .join("; ");
    tokens.push(`-b ${quoteArg(cookieStr, options.shell)}`);
  }

  if (entry.postData) {
    const mime = entry.postData.mimeType.toLowerCase();
    if (entry.postData.encoding === "base64") {
      notes.push(
        `Entry #${entry.index + 1} (${entry.pathname}): binary request body stored as base64 in HAR; review --data-binary payload before replaying.`,
      );
    }

    if (mime.includes("multipart/form-data") && entry.postData.params.length > 0) {
      for (const param of entry.postData.params) {
        if (param.fileName) {
          tokens.push(`-F ${quoteArg(`${param.name}=@${param.fileName}`, options.shell)}`);
        } else {
          tokens.push(`-F ${quoteArg(`${param.name}=${param.value ?? ""}`, options.shell)}`);
        }
      }
      notes.push(
        `Entry #${entry.index + 1} (${entry.pathname}): multipart/form-data converted to -F flags; remove any hardcoded Content-Type boundary header if re-uploading local files.`,
      );
    } else if (
      mime.includes("application/x-www-form-urlencoded") &&
      entry.postData.params.length > 0 &&
      !entry.postData.text
    ) {
      for (const param of entry.postData.params) {
        let val = param.value ?? "";
        if (options.redactSecrets && SENSITIVE_JSON_KEYS.has(param.name.toLowerCase())) {
          val = "<REDACTED>";
          redactedCount += 1;
        }
        tokens.push(`--data-urlencode ${quoteArg(`${param.name}=${val}`, options.shell)}`);
      }
    } else if (typeof entry.postData.text === "string" && entry.postData.text.length > 0) {
      let bodyText = entry.postData.text;
      if (
        options.redactSecrets &&
        (mime.includes("json") || bodyText.trimStart().startsWith("{"))
      ) {
        try {
          const parsedBody = JSON.parse(bodyText);
          const red = redactJsonValue(parsedBody);
          if (red.count > 0) {
            bodyText = JSON.stringify(red.value);
            redactedCount += red.count;
          }
        } catch {
          // Non-JSON text body stays untouched
        }
      }
      tokens.push(`--data-raw ${quoteArg(bodyText, options.shell)}`);
    }
  }

  if (options.compressed && sawAcceptEncoding) {
    tokens.push("--compressed");
  } else if (options.compressed && !sawAcceptEncoding) {
    tokens.push("--compressed");
  }

  let command: string;
  if (options.shell === "single") {
    command = tokens.join(" ");
  } else if (options.shell === "powershell") {
    command = tokens.join(" `\n  ");
  } else {
    command = tokens.join(" \\\n  ");
  }

  return { command, redactedCount, notes };
}

export function entriesToCurlScript(
  entries: HarEntryRecord[],
  options: HarToCurlOptions,
): { output: string; totalRedacted: number; notes: string[] } {
  if (entries.length === 0) {
    return { output: "", totalRedacted: 0, notes: [] };
  }

  if (entries.length === 1) {
    const res = entryToCurl(entries[0], options);
    return { output: res.command, totalRedacted: res.redactedCount, notes: res.notes };
  }

  let totalRedacted = 0;
  const allNotes: string[] = [];
  const blocks: string[] = [];

  for (const entry of entries) {
    const res = entryToCurl(entry, options);
    totalRedacted += res.redactedCount;
    allNotes.push(...res.notes);
    const statusBadge = entry.status > 0 ? `[${entry.status}]` : "[failed]";
    blocks.push(
      `# ${entry.index + 1}. ${statusBadge} ${entry.method} ${entry.pathname}\n${res.command}`,
    );
  }

  return {
    output: blocks.join("\n\n"),
    totalRedacted,
    notes: allNotes,
  };
}

export const SAMPLE_HAR = JSON.stringify(
  {
    log: {
      version: "1.2",
      creator: { name: "WebInspector", version: "537.36" },
      entries: [
        {
          startedDateTime: "2026-12-07T08:15:00.120Z",
          time: 142,
          _resourceType: "fetch",
          request: {
            method: "POST",
            url: "https://api.example.com/v2/orders?include=items&api_key=demo_live_98765",
            httpVersion: "h2",
            headers: [
              { name: ":authority", value: "api.example.com" },
              { name: ":method", value: "POST" },
              { name: ":path", value: "/v2/orders" },
              { name: "Authorization", value: "Bearer eyJhbGciOiJIUzI1NiJ9.sample-qa-token" },
              { name: "Cookie", value: "session_id=sess_abc123; locale=en-US" },
              { name: "Content-Type", value: "application/json" },
              { name: "Accept", value: "application/json" },
              { name: "Accept-Encoding", value: "gzip, deflate, br" },
              { name: "sec-ch-ua", value: '"Chromium";v="131"' },
              { name: "sec-fetch-mode", value: "cors" },
            ],
            queryString: [
              { name: "include", value: "items" },
              { name: "api_key", value: "demo_live_98765" },
            ],
            cookies: [
              { name: "session_id", value: "sess_abc123" },
              { name: "locale", value: "en-US" },
            ],
            postData: {
              mimeType: "application/json",
              text: JSON.stringify({
                customer: "Ada Lovelace",
                note: "Deliver to café ☕",
                coupon: "QA-REPRO",
              }),
            },
          },
          response: {
            status: 422,
            statusText: "Unprocessable Content",
            content: { mimeType: "application/json" },
          },
        },
        {
          startedDateTime: "2026-12-07T08:14:58.400Z",
          time: 38,
          _resourceType: "fetch",
          request: {
            method: "GET",
            url: "https://api.example.com/v2/session",
            httpVersion: "h2",
            headers: [
              { name: "Accept", value: "application/json" },
              { name: "Authorization", value: "Bearer eyJhbGciOiJIUzI1NiJ9.sample-qa-token" },
            ],
            queryString: [],
            cookies: [],
          },
          response: {
            status: 200,
            statusText: "OK",
            content: { mimeType: "application/json" },
          },
        },
        {
          startedDateTime: "2026-12-07T08:14:57.100Z",
          time: 19,
          _resourceType: "script",
          request: {
            method: "GET",
            url: "https://cdn.example.com/assets/checkout.js",
            httpVersion: "h2",
            headers: [{ name: "Accept", value: "*/*" }],
            queryString: [],
            cookies: [],
          },
          response: {
            status: 200,
            statusText: "OK",
            content: { mimeType: "application/javascript" },
          },
        },
      ],
    },
  },
  null,
  2,
);
