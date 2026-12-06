/**
 * Pure cURL → JavaScript fetch conversion. No DOM, React, or network access.
 */

export type WrapMode = "await" | "async";
export type JsonBodyMode = "string" | "object";

export interface ConvertOptions {
  wrap: WrapMode;
  jsonBody: JsonBodyMode;
  credentials: boolean;
}

export const DEFAULT_OPTIONS: ConvertOptions = {
  wrap: "await",
  jsonBody: "object",
  credentials: false,
};

export interface RequestSummary {
  method: string;
  url: string;
  headerCount: number;
  hasBody: boolean;
  lineCount: number;
}

export type ConvertResult =
  | {
      ok: true;
      data: string;
      summary: RequestSummary;
      notes: string[];
      commandCount: number;
    }
  | { ok: false; error: string; line?: number; column?: number };

export const SAMPLE_CURL = `curl -X POST "https://api.example.com/v1/users" \\
  -H "Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.demo-token" \\
  -H "Content-Type: application/json" \\
  -H "Accept: application/json" \\
  -d '{"name":"Ada Lovelace","role":"engineer","tags":["api","debug"]}'`;

interface Token {
  value: string;
  line: number;
  col: number;
}

interface Header {
  name: string;
  value: string;
}

interface FormField {
  name: string;
  value: string;
  isFile: boolean;
}

interface ParsedCurl {
  url: string;
  method: string;
  headers: Header[];
  body: string | null;
  forms: FormField[];
  notes: string[];
}

class CurlParseError extends Error {
  line: number;
  column: number;

  constructor(message: string, line: number, column: number) {
    super(message);
    this.name = "CurlParseError";
    this.line = line;
    this.column = column;
  }
}

const BASE64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** Local base64 encoder so Basic auth works in browsers and in Node tests. */
export function base64Encode(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = bytes[i + 1];
    const b2 = bytes[i + 2];
    out += BASE64_ALPHABET[b0 >> 2];
    out += BASE64_ALPHABET[((b0 & 3) << 4) | ((b1 === undefined ? 0 : b1) >> 4)];
    out +=
      b1 === undefined ? "=" : BASE64_ALPHABET[((b1 & 15) << 2) | (b2 === undefined ? 0 : b2 >> 6)];
    out += b2 === undefined ? "=" : BASE64_ALPHABET[b2 & 63];
  }
  return out;
}

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  const length = source.length;
  let index = 0;
  let line = 1;
  let col = 1;

  const step = (count = 1) => {
    for (let k = 0; k < count && index < length; k++) {
      if (source[index] === "\n") {
        line += 1;
        col = 1;
      } else {
        col += 1;
      }
      index += 1;
    }
  };

  while (index < length) {
    const ch = source[index];

    if (ch === " " || ch === "\t" || ch === "\r" || ch === "\n") {
      step();
      continue;
    }

    if (ch === "#") {
      while (index < length && source[index] !== "\n") step();
      continue;
    }

    if (
      ch === "\\" &&
      (source[index + 1] === "\n" || (source[index + 1] === "\r" && source[index + 2] === "\n"))
    ) {
      step();
      if (source[index] === "\r") step();
      step();
      continue;
    }

    const startLine = line;
    const startCol = col;

    if (ch === "$" && source[index + 1] === "'") {
      step(2);
      let value = "";
      let closed = false;
      while (index < length) {
        const current = source[index];
        if (current === "'") {
          step();
          closed = true;
          break;
        }
        if (current === "\\") {
          step();
          if (index >= length) break;
          const esc = source[index];
          if (esc === "n") value += "\n";
          else if (esc === "t") value += "\t";
          else if (esc === "r") value += "\r";
          else if (esc === "\\") value += "\\";
          else value += esc;
          step();
          continue;
        }
        value += current;
        step();
      }
      if (!closed) {
        throw new CurlParseError("Unterminated $'...' string.", startLine, startCol);
      }
      tokens.push({ value, line: startLine, col: startCol });
      continue;
    }

    if (ch === "'" || ch === '"' || ch === "`") {
      const quote = ch;
      step();
      let value = "";
      let closed = false;
      while (index < length) {
        const current = source[index];
        if (current === quote) {
          step();
          closed = true;
          break;
        }
        if (quote === '"' && current === "\\") {
          const next = source[index + 1];
          if (next === "\n") {
            step(2);
            continue;
          }
          if (next === '"' || next === "\\" || next === "$" || next === "`") {
            value += next;
            step(2);
            continue;
          }
          value += current;
          step();
          continue;
        }
        value += current;
        step();
      }
      if (!closed) {
        const label = quote === "'" ? "single" : quote === '"' ? "double" : "backtick";
        throw new CurlParseError(`Unterminated ${label} quote.`, startLine, startCol);
      }
      tokens.push({ value, line: startLine, col: startCol });
      continue;
    }

    let value = "";
    while (index < length) {
      const current = source[index];
      if (current === " " || current === "\t" || current === "\r" || current === "\n") break;
      if (current === "'" || current === '"' || current === "`") {
        const quote = current;
        step();
        while (index < length) {
          const inner = source[index];
          if (inner === quote) {
            step();
            break;
          }
          if (quote === '"' && inner === "\\") {
            const next = source[index + 1];
            if (next === "\n") {
              step(2);
              continue;
            }
            if (next === '"' || next === "\\" || next === "$" || next === "`") {
              value += next;
              step(2);
              continue;
            }
            value += inner;
            step();
            continue;
          }
          value += inner;
          step();
        }
        continue;
      }
      if (current === "\\" && index + 1 < length) {
        if (source[index + 1] === "\n") {
          step(2);
          break;
        }
        value += source[index + 1];
        step(2);
        continue;
      }
      value += current;
      step();
    }
    if (value === "") {
      step();
      continue;
    }
    tokens.push({ value, line: startLine, col: startCol });
  }

  return tokens;
}

interface FlagSpec {
  takesValue: boolean;
  apply: (value: string | undefined, token: Token) => void;
}

function truncate(value: string, max = 60): string {
  const single = value.replace(/\s+/g, " ");
  return single.length > max ? `${single.slice(0, max - 1)}…` : single;
}

function parseCommand(source: string, baseLine: number): ParsedCurl {
  const tokens = tokenize(source);

  const headers: Header[] = [];
  const dataParts: string[] = [];
  const forms: FormField[] = [];
  const notes: string[] = [];
  let url: string | undefined;
  let method: string | undefined;
  let head = false;
  let getMode = false;
  let basicAuth: string | undefined;
  let cookie: string | undefined;
  let userAgent: string | undefined;
  let referer: string | undefined;

  const fail = (message: string, token?: Token): never => {
    throw new CurlParseError(
      message,
      token ? baseLine + token.line - 1 : baseLine,
      token ? token.col : 1,
    );
  };

  const setHeader = (name: string, value: string) => {
    const existing = headers.findIndex((h) => h.name.toLowerCase() === name.toLowerCase());
    if (existing >= 0) headers[existing] = { name, value };
    else headers.push({ name, value });
  };

  const removeHeader = (name: string) => {
    const target = name.toLowerCase();
    const index = headers.findIndex((h) => h.name.toLowerCase() === target);
    if (index >= 0) headers.splice(index, 1);
  };

  const parseHeader = (raw: string, token: Token) => {
    const colon = raw.indexOf(":");
    if (colon <= 0) {
      const trimmed = raw.trim();
      if (trimmed.endsWith(";")) {
        removeHeader(trimmed.slice(0, -1).trim());
        notes.push(`\`-H ${trimmed}\` disables a header; it produces no fetch option.`);
        return;
      }
      fail(`Invalid header \`${truncate(raw)}\`. Expected the form "Name: value".`, token);
    }
    const name = raw.slice(0, colon).trim();
    const value = raw.slice(colon + 1).trim();
    if (!name) fail("Invalid header: the header name is empty.", token);
    if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name)) {
      fail(`Invalid header name \`${truncate(name, 40)}\`.`, token);
    }
    setHeader(name, value);
  };

  const parseForm = (raw: string, token: Token) => {
    const eq = raw.indexOf("=");
    if (eq <= 0) fail(`Invalid form field \`${truncate(raw)}\`. Expected "name=value".`, token);
    const name = raw.slice(0, eq).trim();
    const rest = raw.slice(eq + 1);
    const isFile = rest.startsWith("@") || rest.startsWith("<");
    const value = isFile ? rest.slice(1).split(";")[0] : rest;
    forms.push({ name, value, isFile });
    if (isFile) {
      notes.push(
        "Multipart file uploads reference a local File; the generated code uses a placeholder.",
      );
    }
  };

  const specs: Record<string, FlagSpec> = {};
  const define = (names: string[], spec: FlagSpec) => {
    for (const name of names) specs[name] = spec;
  };

  define(["-X", "--request"], {
    takesValue: true,
    apply: (value) => {
      method = (value ?? "").trim().toUpperCase() || undefined;
    },
  });

  define(["-H", "--header"], {
    takesValue: true,
    apply: (value, token) => parseHeader(value ?? "", token),
  });

  define(["-d", "--data", "--data-raw", "--data-ascii", "--data-binary"], {
    takesValue: true,
    apply: (value) => {
      dataParts.push(value ?? "");
    },
  });

  define(["--data-urlencode"], {
    takesValue: true,
    apply: (value) => {
      const raw = value ?? "";
      const eq = raw.indexOf("=");
      if (eq > -1) dataParts.push(`${raw.slice(0, eq)}=${encodeURIComponent(raw.slice(eq + 1))}`);
      else dataParts.push(encodeURIComponent(raw));
    },
  });

  define(["--json"], {
    takesValue: true,
    apply: (value) => {
      dataParts.push(value ?? "");
      setHeader("Content-Type", "application/json");
      setHeader("Accept", "application/json");
    },
  });

  define(["-F", "--form", "--form-string"], {
    takesValue: true,
    apply: (value, token) => parseForm(value ?? "", token),
  });

  define(["-u", "--user"], {
    takesValue: true,
    apply: (value) => {
      basicAuth = value ?? "";
    },
  });

  define(["-b", "--cookie"], {
    takesValue: true,
    apply: (value) => {
      cookie = value ?? "";
    },
  });

  define(["-A", "--user-agent"], {
    takesValue: true,
    apply: (value) => {
      userAgent = value ?? "";
    },
  });

  define(["-e", "--referer"], {
    takesValue: true,
    apply: (value) => {
      referer = value ?? "";
    },
  });

  define(["--url"], {
    takesValue: true,
    apply: (value) => {
      url = value;
    },
  });

  define(["-I", "--head"], {
    takesValue: false,
    apply: () => {
      head = true;
    },
  });

  define(["-G", "--get"], {
    takesValue: false,
    apply: () => {
      getMode = true;
    },
  });

  define([
    "-o",
    "--output",
    "-w",
    "--write-out",
    "-m",
    "--max-time",
    "--connect-timeout",
    "-x",
    "--proxy",
    "--resolve",
    "--cert",
    "--cacert",
    "-E",
    "--cert-type",
    "--key",
    "--interface",
    "-r",
    "--range",
    "--retry",
    "-T",
    "--upload-file",
    "--max-redirs",
    "--limit-rate",
    "-c",
    "--cookie-jar",
    "-K",
    "--config",
  ], {
    takesValue: true,
    apply: (_value, token) => {
      notes.push(`\`${token.value.split("=")[0]}\` is not translated to fetch options.`);
    },
  });

  const ignoreBoolean = new Set([
    "-s",
    "--silent",
    "-S",
    "--show-error",
    "-v",
    "--verbose",
    "-i",
    "--include",
    "-L",
    "--location",
    "--compressed",
    "-f",
    "--fail",
    "-g",
    "--globoff",
    "-N",
    "--no-buffer",
    "-4",
    "-6",
    "--http1.0",
    "--http1.1",
    "--http2",
    "--http2-prior-knowledge",
    "--http3",
    "--no-progress-meter",
    "--raw",
    "-q",
    "--tlsv1.2",
    "--tlsv1.3",
    "-Z",
    "--parallel",
    "--fail-with-body",
  ]);

  define(["-k", "--insecure"], {
    takesValue: false,
    apply: () => {
      notes.push("`-k` disables TLS verification; fetch always verifies certificates.");
    },
  });

  let index = 0;
  if (tokens[0]?.value === "$") index = 1;
  const first = tokens[index];
  if (first && /(^|\/)(curl|curl\.exe)$/i.test(first.value)) index += 1;

  while (index < tokens.length) {
    const token = tokens[index];

    if (token.value === "--") {
      notes.push("Arguments after `--` were ignored.");
      break;
    }

    if (token.value === ">" || token.value === ">>" || token.value === "|" || token.value === "<") {
      notes.push(
        `Shell redirection \`${token.value}\` was ignored; only the request is converted.`,
      );
      break;
    }

    if (token.value.startsWith("--")) {
      let name = token.value;
      let inlineValue: string | undefined;
      const eq = name.indexOf("=");
      if (eq > 0) {
        inlineValue = name.slice(eq + 1);
        name = name.slice(0, eq);
      }
      const spec = specs[name];
      if (spec) {
        if (spec.takesValue) {
          let value = inlineValue;
          if (value === undefined) {
            index += 1;
            const next = tokens[index];
            if (!next) fail(`Missing value for \`${name}\`.`, token);
            value = next.value;
          }
          spec.apply(value, token);
        } else {
          spec.apply(undefined, token);
        }
      } else if (ignoreBoolean.has(name)) {
        // Silently dropped: these flags have no fetch equivalent.
      } else {
        notes.push(`Ignored unsupported flag \`${truncate(name, 40)}\`.`);
      }
      index += 1;
      continue;
    }

    if (token.value.startsWith("-") && token.value.length > 1) {
      const chars = token.value.slice(1);
      for (let ci = 0; ci < chars.length; ci++) {
        const flag = `-${chars[ci]}`;
        const spec = specs[flag];
        if (!spec) {
          if (!ignoreBoolean.has(flag)) {
            notes.push(`Ignored unsupported flag \`${flag}\`.`);
          }
          continue;
        }
        if (spec.takesValue) {
          let value = chars.slice(ci + 1);
          if (value.startsWith("=")) value = value.slice(1);
          if (!value) {
            index += 1;
            const next = tokens[index];
            if (!next) fail(`Missing value for \`${flag}\`.`, token);
            value = next.value;
          }
          spec.apply(value, token);
          break;
        }
        spec.apply(undefined, token);
      }
      index += 1;
      continue;
    }

    if (!url) {
      url = token.value;
    } else {
      notes.push(`Ignored extra argument \`${truncate(token.value, 40)}\`.`);
    }
    index += 1;
  }

  const resolvedUrl = (url ?? "").trim();
  if (!resolvedUrl) {
    fail("No URL found. Add a URL argument, for example: curl https://api.example.com/health");
  }
  if (!/^https?:\/\/[^\s]+$/i.test(resolvedUrl)) {
    fail(
      `Invalid URL \`${truncate(resolvedUrl, 80)}\`. Only http:// and https:// URLs are supported.`,
    );
  }

  let finalUrl = resolvedUrl;
  let body: string | null = dataParts.length > 0 ? dataParts.join("&") : null;

  if (getMode && body !== null) {
    finalUrl += `${finalUrl.includes("?") ? "&" : "?"}${body}`;
    body = null;
    notes.push("`-G` moved the data payload into the query string.");
  }

  if (basicAuth !== undefined && !headers.some((h) => h.name.toLowerCase() === "authorization")) {
    const credentials = basicAuth.includes(":") ? basicAuth : `${basicAuth}:`;
    setHeader("Authorization", `Basic ${base64Encode(credentials)}`);
    notes.push("`-u` was converted into an Authorization: Basic header.");
  }

  if (cookie !== undefined && !headers.some((h) => h.name.toLowerCase() === "cookie")) {
    if (cookie.startsWith("@")) {
      notes.push(
        "Cookie jar files cannot be read in the browser; paste the cookie string instead.",
      );
    } else {
      setHeader("Cookie", cookie);
    }
  }

  if (userAgent !== undefined) setHeader("User-Agent", userAgent);
  if (referer !== undefined) setHeader("Referer", referer);

  const hasBody = body !== null || forms.length > 0;
  const resolvedMethod = method ?? (getMode ? "GET" : head ? "HEAD" : hasBody ? "POST" : "GET");

  return { url: finalUrl, method: resolvedMethod, headers, body, forms, notes };
}

function splitCommands(input: string): { text: string; line: number }[] {
  const lines = input.replace(/\r\n?/g, "\n").split("\n");
  const logical: { text: string; line: number }[] = [];
  let buffer: string[] = [];
  let startLine = 1;

  for (let i = 0; i < lines.length; i++) {
    const lineText = lines[i];
    if (buffer.length === 0) startLine = i + 1;
    const withoutTrailingSpace = lineText.replace(/[ \t]+$/, "");
    if (withoutTrailingSpace.endsWith("\\") && !withoutTrailingSpace.endsWith("\\\\")) {
      buffer.push(withoutTrailingSpace);
      continue;
    }
    buffer.push(lineText);
    logical.push({ text: buffer.join("\n"), line: startLine });
    buffer = [];
  }
  if (buffer.length > 0) logical.push({ text: buffer.join("\n"), line: startLine });

  const startsCurl = (text: string) =>
    /^\s*(?:\$\s+)?(?:[\w./-]*\/)?(?:curl|curl\.exe)\b/i.test(text);

  const groups: { text: string; line: number }[] = [];
  let current: string[] = [];
  let currentLine = 1;

  for (const item of logical) {
    if (startsCurl(item.text)) {
      if (current.length > 0) groups.push({ text: current.join("\n"), line: currentLine });
      current = [item.text];
      currentLine = item.line;
      continue;
    }
    if (current.length > 0) {
      current.push(item.text);
      continue;
    }
    if (item.text.trim()) {
      current = [item.text];
      currentLine = item.line;
    }
  }
  if (current.length > 0) groups.push({ text: current.join("\n"), line: currentLine });

  return groups.filter((group) => group.text.trim().length > 0);
}

function headerValue(cmd: ParsedCurl, name: string): string | undefined {
  return cmd.headers.find((h) => h.name.toLowerCase() === name)?.value;
}

function quote(value: string): string {
  return JSON.stringify(value);
}

function tryPrettyJson(body: string): string | null {
  try {
    const parsed = JSON.parse(body);
    if (parsed === null || typeof parsed !== "object") return null;
    return JSON.stringify(parsed, null, 2);
  } catch {
    return null;
  }
}

function readerExpression(cmd: ParsedCurl): string | null {
  if (cmd.method === "HEAD") return null;
  const contentType = (headerValue(cmd, "content-type") ?? "").toLowerCase();
  if (
    contentType.startsWith("image/") ||
    contentType.startsWith("application/pdf") ||
    contentType.includes("octet-stream")
  ) {
    return "response.blob()";
  }
  if (contentType.startsWith("text/") && !contentType.includes("json")) {
    return "response.text()";
  }
  return "response.json()";
}

function variableFor(reader: string): string {
  if (reader === "response.text()") return "text";
  if (reader === "response.blob()") return "blob";
  return "data";
}

function buildCall(
  cmd: ParsedCurl,
  options: ConvertOptions,
  indent: string,
  suffix: string,
): string[] {
  const lines: string[] = [];
  lines.push(`${indent}const response${suffix} = await fetch(${quote(cmd.url)}, {`);
  lines.push(`${indent}  method: ${quote(cmd.method)},`);

  if (cmd.headers.length > 0) {
    lines.push(`${indent}  headers: {`);
    for (const header of cmd.headers) {
      lines.push(`${indent}    ${quote(header.name)}: ${quote(header.value)},`);
    }
    lines.push(`${indent}  },`);
  }

  if (cmd.forms.length > 0) {
    lines.push(`${indent}  body: formData,`);
  } else if (cmd.body !== null) {
    const contentType = (headerValue(cmd, "content-type") ?? "").toLowerCase();
    const pretty = options.jsonBody === "object" ? tryPrettyJson(cmd.body) : null;
    if (pretty !== null && contentType.includes("json")) {
      const reindented = pretty
        .split("\n")
        .map((line, i) => (i === 0 ? line : `${indent}  ${line}`))
        .join("\n");
      lines.push(`${indent}  body: JSON.stringify(${reindented}, null, 2),`);
    } else {
      lines.push(`${indent}  body: ${quote(cmd.body)},`);
    }
  }

  if (options.credentials) lines.push(`${indent}  credentials: "include",`);

  lines.push(`${indent}});`);
  return lines;
}

function buildFormPrelude(forms: FormField[], indent: string): string[] {
  const lines: string[] = [];
  if (forms.some((f) => f.isFile)) {
    lines.push(`${indent}// Replace fileFromInput with the File you want to upload.`);
  }
  lines.push(`${indent}const formData = new FormData();`);
  for (const field of forms) {
    if (field.isFile) {
      lines.push(
        `${indent}formData.append(${quote(field.name)}, fileFromInput); // from @${field.value}`,
      );
    } else {
      lines.push(`${indent}formData.append(${quote(field.name)}, ${quote(field.value)});`);
    }
  }
  return lines;
}

function functionNameFor(cmd: ParsedCurl): string {
  const segments = cmd.url.split("?")[0].split("/").filter(Boolean);
  const lastWord = [...segments]
    .reverse()
    .find((segment) => /^[a-zA-Z][a-zA-Z0-9_-]*$/.test(segment));
  if (!lastWord) return "fetchData";
  const pascal = lastWord
    .split(/[-_]/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("");
  return `fetch${pascal || "Data"}`;
}

function buildSingle(
  cmd: ParsedCurl,
  options: ConvertOptions,
  functionName: string,
  suffix: string,
  forceSuffix: string,
): string {
  const outer = options.wrap === "async" ? "  " : "";
  const lines: string[] = [];

  if (options.wrap === "async") lines.push(`async function ${functionName}${forceSuffix}() {`);

  if (cmd.forms.length > 0) {
    lines.push(...buildFormPrelude(cmd.forms, outer));
    lines.push("");
  }

  lines.push(...buildCall(cmd, options, outer, suffix));
  lines.push("");
  lines.push(`${outer}if (!response${suffix}.ok) {`);
  lines.push(
    `${outer}  throw new Error(\`Request failed: \${response${suffix}.status} \${response${suffix}.statusText}\`);`,
  );
  lines.push(`${outer}}`);
  lines.push("");

  const reader = readerExpression(cmd);
  if (options.wrap === "async") {
    lines.push(`${outer}${reader ? `return ${reader};` : "return response;"}`);
    lines.push("}");
  } else if (reader) {
    lines.push(`const ${variableFor(reader)}${suffix} = await ${reader};`);
  } else {
    lines.push("// HEAD responses have no body to read.");
  }

  return `${lines.join("\n")}\n`;
}

export function convertCurl(
  input: string,
  options: ConvertOptions = DEFAULT_OPTIONS,
): ConvertResult {
  if (!input.trim()) {
    return { ok: false, error: "Input is empty. Paste a curl command or click Load Example." };
  }

  const groups = splitCommands(input);
  if (groups.length === 0) {
    return { ok: false, error: "No curl command found. Start the input with `curl <url>`." };
  }

  const parsed: ParsedCurl[] = [];
  for (const group of groups) {
    try {
      parsed.push(parseCommand(group.text, group.line));
    } catch (error) {
      if (error instanceof CurlParseError) {
        return {
          ok: false,
          error: `Line ${error.line}, Col ${error.column}: ${error.message}`,
          line: error.line,
          column: error.column,
        };
      }
      return {
        ok: false,
        error: error instanceof Error ? error.message : "Could not parse the curl command.",
      };
    }
  }

  const multi = parsed.length > 1;
  const usedNames = new Set<string>();
  const blocks: string[] = [];

  for (let i = 0; i < parsed.length; i++) {
    const cmd = parsed[i];
    const suffix = multi ? String(i + 1) : "";
    const baseName = functionNameFor(cmd);
    let name = baseName;
    let counter = i + 1;
    while (usedNames.has(name)) {
      name = `${baseName}${counter}`;
      counter += 1;
    }
    usedNames.add(name);

    const code = buildSingle(cmd, options, name, suffix, multi ? String(i + 1) : "").trimEnd();
    blocks.push(multi ? `// Request ${i + 1}: ${cmd.method} ${cmd.url}\n\n${code}` : code);
  }

  const data = `${blocks.join("\n\n")}\n`;
  const notes = [...new Set(parsed.flatMap((cmd) => cmd.notes))];
  const first = parsed[0];

  return {
    ok: true,
    data,
    notes,
    commandCount: parsed.length,
    summary: {
      method: first.method,
      url: first.url,
      headerCount: first.headers.length,
      hasBody: first.body !== null || first.forms.length > 0,
      lineCount: data.split("\n").length,
    },
  };
}
