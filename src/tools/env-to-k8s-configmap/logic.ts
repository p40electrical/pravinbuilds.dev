/**
 * Pure .env to Kubernetes ConfigMap / Secret YAML generator.
 * No React, DOM, or network imports so the same code runs in tests, the page, and the Web Worker.
 */

export const OUTPUT_TARGETS = ["configmap", "secret", "split"] as const;
export type OutputTarget = (typeof OUTPUT_TARGETS)[number];

export const ENCODING_FORMATS = ["stringData", "data"] as const;
export type EncodingFormat = (typeof ENCODING_FORMATS)[number];

export const SNIPPET_KINDS = ["none", "envFrom", "valueFrom"] as const;
export type SnippetKind = (typeof SNIPPET_KINDS)[number];

export interface ConvertOptions {
  name: string;
  namespace: string;
  target: OutputTarget;
  secretFormat: EncodingFormat;
  snippet: SnippetKind;
  envPrefix: string;
}

export const DEFAULT_OPTIONS: ConvertOptions = {
  name: "app-config",
  namespace: "",
  target: "configmap",
  secretFormat: "stringData",
  snippet: "envFrom",
  envPrefix: "",
};

/** 1 MiB is the practical ceiling for a Kubernetes ConfigMap or Secret object. */
export const MAX_INPUT_BYTES = 1_048_576;

/** Warnings returned to callers are capped; stats.warnings still holds the full count. */
export const MAX_WARNINGS = 100;

export const SAMPLE_ENV = `# checkout-api local environment (never commit a real .env)
export APP_ENV=production
APP_NAME="Checkout API"
LOG_LEVEL=info
HTTP_PORT=8080
FEATURE_NEW_CHECKOUT=true
PUBLIC_BASE_URL=https://checkout.example.com # inline comment
GREETING="Hello, 世界"
BANNER_TEXT='Line one\\nis literal inside single quotes'
DATABASE_HOST=postgres.internal
DATABASE_PORT=5432
DATABASE_NAME=checkout
DATABASE_URL=postgres://checkout:correct-horse-battery-staple@postgres.internal:5432/checkout
REDIS_URL=redis://:s3cr3t-redis@redis.internal:6379/0
DB_PASSWORD="correct-horse-battery-staple"
STRIPE_API_KEY="not-a-real-key"
JWT_SECRET="not-a-real-secret"
SESSION_COOKIE_NAME=checkout_session
MAIL_FROM="Checkout <no-reply@example.com>"`;

export const EXAMPLE_OPTIONS: ConvertOptions = {
  ...DEFAULT_OPTIONS,
  name: "checkout-api",
  namespace: "production",
  target: "split",
  secretFormat: "stringData",
  snippet: "envFrom",
};

export interface EnvEntry {
  key: string;
  value: string;
  /** 1-based line where the key starts. */
  line: number;
  /** 1-based column where the key starts. */
  column: number;
  quoted: boolean;
}

export interface LogicFailure {
  ok: false;
  error: string;
  code: string;
  line?: number;
  column?: number;
  field?: string;
}

export interface ParseSuccess {
  ok: true;
  entries: EnvEntry[];
  warnings: string[];
  totalWarnings: number;
}

export type ParseResult = ParseSuccess | LogicFailure;

export interface ResourcePart {
  kind: "ConfigMap" | "Secret" | "Deployment";
  name: string;
  yaml: string;
}

export interface SecretCheck {
  key: string;
  line: number;
  chars: number;
  utf8Bytes: number;
  base64: string;
  endsWithNewline: boolean;
  containsNewline: boolean;
}

export interface VariableSummary {
  key: string;
  line: number;
  destination: "ConfigMap" | "Secret";
  quoted: boolean;
  utf8Bytes: number;
  base64: string | null;
  empty: boolean;
  endsWithNewline: boolean;
}

export interface ResolvedOptions {
  name: string;
  namespace: string;
  target: OutputTarget;
  secretFormat: EncodingFormat;
  snippet: SnippetKind;
  envPrefix: string;
  configMapName: string | null;
  secretName: string | null;
  deploymentName: string | null;
}

export interface ConvertStats {
  total: number;
  configKeys: number;
  secretKeys: number;
  documents: number;
  base64Values: number;
  inputBytes: number;
  outputBytes: number;
  warnings: number;
}

export interface ConvertSuccess {
  ok: true;
  yaml: string;
  options: ResolvedOptions;
  resources: ResourcePart[];
  entries: VariableSummary[];
  secretChecks: SecretCheck[];
  warnings: string[];
  stats: ConvertStats;
}

export type ConvertResult = ConvertSuccess | LogicFailure;

const BOM = 0xfeff;
const ENV_KEY_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const DNS_LABEL_RE = /^[a-z0-9](?:[-a-z0-9]*[a-z0-9])?$/;
const YAML_PLAIN_SAFE_RE = /^[A-Za-z_][A-Za-z0-9_./@+=-]*$/;
const YAML_RESERVED_WORDS = new Set([
  "true",
  "false",
  "yes",
  "no",
  "on",
  "off",
  "null",
  "none",
  "y",
  "n",
  ".inf",
  "-.inf",
  "+.inf",
  ".nan",
]);
const BASE64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

const SECRET_KEY_TOKENS = new Set([
  "SECRET",
  "SECRETS",
  "TOKEN",
  "TOKENS",
  "PASSWORD",
  "PASSWORDS",
  "PASSWD",
  "PWD",
  "PASSPHRASE",
  "APIKEY",
  "PRIVATEKEY",
  "ACCESSKEY",
  "SIGNINGKEY",
  "ENCRYPTIONKEY",
  "CREDENTIAL",
  "CREDENTIALS",
  "DSN",
  "CERT",
  "CERTIFICATE",
  "KEY",
]);
const SECRET_SUFFIX_RE = /(?:PASSWORD|PASSWD|SECRET|TOKEN|APIKEY|ACCESSKEY|PRIVATEKEY|PASSPHRASE)$/;
const SECRET_URL_RE = /^[a-z][a-z0-9+.-]*:\/\/[^/\s@]*:[^/\s@]+@/i;
const PRIVATE_KEY_RE = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/;

function excerpt(value: string, max = 48): string {
  if (value.length <= max) return value;
  return `${value.slice(0, max)}…`;
}

function fail(
  error: string,
  code: string,
  line?: number,
  column?: number,
  field?: string,
): LogicFailure {
  const failure: LogicFailure = { ok: false, error, code };
  if (line !== undefined) failure.line = line;
  if (column !== undefined) failure.column = column;
  if (field !== undefined) failure.field = field;
  return failure;
}

export function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

/** Pure base64 encoder over UTF-8 bytes. Never appends a newline. */
export function encodeBase64(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let output = "";
  let index = 0;
  for (; index + 2 < bytes.length; index += 3) {
    const chunk = (bytes[index] << 16) | (bytes[index + 1] << 8) | bytes[index + 2];
    output +=
      BASE64_ALPHABET[(chunk >> 18) & 63] +
      BASE64_ALPHABET[(chunk >> 12) & 63] +
      BASE64_ALPHABET[(chunk >> 6) & 63] +
      BASE64_ALPHABET[chunk & 63];
  }
  const remaining = bytes.length - index;
  if (remaining === 1) {
    const chunk = bytes[index] << 16;
    output += `${BASE64_ALPHABET[(chunk >> 18) & 63]}${BASE64_ALPHABET[(chunk >> 12) & 63]}==`;
  } else if (remaining === 2) {
    const chunk = (bytes[index] << 16) | (bytes[index + 1] << 8);
    output +=
      BASE64_ALPHABET[(chunk >> 18) & 63] +
      BASE64_ALPHABET[(chunk >> 12) & 63] +
      BASE64_ALPHABET[(chunk >> 6) & 63] +
      "=";
  }
  return output;
}

/**
 * Emit a single-line YAML scalar that Kubernetes parses back as the exact string.
 * Plain scalars are limited to ASCII identifiers and paths; everything else is
 * double-quoted with JSON escapes (valid YAML double-quoted syntax).
 */
export function yamlString(value: string): string {
  if (
    value.length > 0 &&
    YAML_PLAIN_SAFE_RE.test(value) &&
    !YAML_RESERVED_WORDS.has(value.toLowerCase()) &&
    value === value.trim()
  ) {
    return value;
  }
  return JSON.stringify(value).replace(
    /[\u007f-\u009f\u2028\u2029\ufeff]/g,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
}

function suggestKey(key: string): string | null {
  let candidate = key.replace(/[^A-Za-z0-9_]/g, "_");
  if (/^[0-9]/.test(candidate)) candidate = `_${candidate}`;
  if (!candidate || !ENV_KEY_RE.test(candidate) || candidate === key) return null;
  return candidate;
}

export function parseEnv(text: string): ParseResult {
  const inputBytes = utf8ByteLength(text);
  if (inputBytes > MAX_INPUT_BYTES) {
    return fail(
      `Input is ${inputBytes.toLocaleString("en-US")} bytes, over the ${MAX_INPUT_BYTES.toLocaleString("en-US")}-byte (1 MiB) Kubernetes ConfigMap/Secret size limit.`,
      "input_too_large",
      undefined,
      undefined,
      "envText",
    );
  }

  const source = text.charCodeAt(0) === BOM ? text.slice(1) : text;
  const length = source.length;
  const entries: EnvEntry[] = [];
  const entryIndexByKey = new Map<string, number>();
  const warnings: string[] = [];
  let totalWarnings = 0;
  const warn = (message: string) => {
    totalWarnings += 1;
    if (warnings.length < MAX_WARNINGS) warnings.push(message);
  };

  let index = 0;
  let line = 1;
  let column = 1;

  const atEnd = () => index >= length;
  const peek = (offset = 0) => source[index + offset] ?? "";
  const advance = () => {
    const char = source[index];
    index += 1;
    if (char === "\n") {
      line += 1;
      column = 1;
    } else {
      column += 1;
    }
    return char;
  };
  const skipHorizontal = () => {
    while (!atEnd() && (peek() === " " || peek() === "\t")) advance();
  };
  const consumeNewline = () => {
    if (peek() === "\r") advance();
    if (peek() === "\n") advance();
  };
  const skipToLineEnd = () => {
    while (!atEnd() && peek() !== "\r" && peek() !== "\n") advance();
  };

  while (!atEnd()) {
    skipHorizontal();
    if (atEnd()) break;

    let char = peek();
    if (char === "\r" || char === "\n") {
      consumeNewline();
      continue;
    }
    if (char === "#") {
      skipToLineEnd();
      consumeNewline();
      continue;
    }

    if (source.startsWith("export", index) && (peek(6) === " " || peek(6) === "\t")) {
      for (let step = 0; step < 6; step += 1) advance();
      skipHorizontal();
    }

    const keyLine = line;
    const keyColumn = column;
    let key = "";
    while (!atEnd()) {
      char = peek();
      if (
        char === "=" ||
        char === " " ||
        char === "\t" ||
        char === "\r" ||
        char === "\n" ||
        char === "#"
      ) {
        break;
      }
      key += advance();
    }

    if (key === "") {
      return fail(
        "Missing variable name before '='. Use KEY=value, for example APP_ENV=production.",
        "missing_key",
        keyLine,
        keyColumn,
      );
    }

    skipHorizontal();
    if (peek() !== "=") {
      return fail(
        `Missing '=' after key "${excerpt(key)}". Use KEY=value, and put spaces before '=' only if you also include the '='.`,
        "missing_equals",
        keyLine,
        keyColumn,
      );
    }
    if (!ENV_KEY_RE.test(key)) {
      const suggestion = suggestKey(key);
      return fail(
        `Invalid environment variable name "${excerpt(key)}": use letters, digits, and underscores only, and do not start with a digit.${
          suggestion ? ` Did you mean "${suggestion}"?` : ""
        }`,
        "invalid_key",
        keyLine,
        keyColumn,
      );
    }
    advance();

    skipHorizontal();
    let value = "";
    let quoted = false;
    char = peek();

    if (char === '"' || char === "'") {
      quoted = true;
      const quote = char;
      const openLine = line;
      const openColumn = column;
      advance();
      let closed = false;
      while (!atEnd()) {
        char = peek();
        if (char === quote) {
          advance();
          closed = true;
          break;
        }
        if (quote === '"' && char === "\\") {
          advance();
          if (atEnd()) break;
          const escaped = advance();
          switch (escaped) {
            case "n":
              value += "\n";
              break;
            case "r":
              value += "\r";
              break;
            case "t":
              value += "\t";
              break;
            case "\\":
              value += "\\";
              break;
            case '"':
              value += '"';
              break;
            case "'":
              value += "'";
              break;
            case "$":
              value += "$";
              break;
            case "\n":
              value += "\n";
              break;
            default:
              value += `\\${escaped}`;
              break;
          }
          continue;
        }
        if (char === "\r") {
          advance();
          if (peek() === "\n") advance();
          value += "\n";
          continue;
        }
        if (char === "\n") {
          advance();
          value += "\n";
          continue;
        }
        value += advance();
      }
      if (!closed) {
        return fail(
          `Unterminated ${quote === '"' ? "double" : "single"}-quoted value for "${excerpt(key)}".`,
          "unterminated_quote",
          openLine,
          openColumn,
        );
      }
      skipHorizontal();
      char = peek();
      if (char === "#") {
        skipToLineEnd();
        consumeNewline();
      } else if (char === "\r" || char === "\n") {
        consumeNewline();
      } else if (char !== "") {
        return fail(
          `Unexpected character "${excerpt(char, 12)}" after closing quote for "${excerpt(key)}". Only a # comment may follow a quoted value.`,
          "trailing_characters",
          line,
          column,
        );
      }
    } else {
      let raw = "";
      while (!atEnd()) {
        char = peek();
        if (char === "\r" || char === "\n") break;
        if (char === "#" && index > 0) {
          const previous = source[index - 1];
          if (previous === " " || previous === "\t") break;
        }
        raw += advance();
      }
      value = raw.replace(/[ \t]+$/u, "");
      if (peek() === "#") skipToLineEnd();
      consumeNewline();
    }

    const existingIndex = entryIndexByKey.get(key);
    if (existingIndex !== undefined) {
      const previous = entries[existingIndex];
      warn(
        `Duplicate key "${excerpt(key)}" on line ${keyLine} overrides the value from line ${previous.line}; the last value wins.`,
      );
      entries[existingIndex] = {
        key,
        value,
        line: keyLine,
        column: keyColumn,
        quoted,
      };
    } else {
      entryIndexByKey.set(key, entries.length);
      entries.push({ key, value, line: keyLine, column: keyColumn, quoted });
    }
  }

  return { ok: true, entries, warnings, totalWarnings };
}

export function isSecretLikeKey(key: string): boolean {
  const tokens = key
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter(Boolean);
  if (tokens.some((token) => SECRET_KEY_TOKENS.has(token))) return true;
  const compact = tokens.join("_");
  if (compact.includes("DATABASE_URL") || compact.includes("CONNECTION_STRING")) return true;
  if (compact.includes("DB_URL") || compact.includes("CONN_URL")) return true;
  return SECRET_SUFFIX_RE.test(compact);
}

export function isSecretLikeEntry(key: string, value: string): boolean {
  if (isSecretLikeKey(key)) return true;
  const trimmed = value.trim();
  if (SECRET_URL_RE.test(trimmed)) return true;
  return PRIVATE_KEY_RE.test(value);
}

export function deriveMaskedName(name: string): string {
  const suffix = "-secret";
  if (name.length + suffix.length <= 63) return `${name}${suffix}`;
  const base = name
    .slice(0, 63 - suffix.length)
    .replace(/-+$/u, "")
    .replace(/^$/, "app");
  return `${base}${suffix}`;
}

function buildConfigMap(name: string, namespace: string, entries: EnvEntry[]): string {
  const lines = ["apiVersion: v1", "kind: ConfigMap", "metadata:", `  name: ${yamlString(name)}`];
  if (namespace) lines.push(`  namespace: ${yamlString(namespace)}`);
  lines.push("data:");
  for (const entry of entries) {
    lines.push(`  ${yamlString(entry.key)}: ${yamlString(entry.value)}`);
  }
  return lines.join("\n");
}

function buildMaskedDocument(
  name: string,
  namespace: string,
  entries: EnvEntry[],
  format: EncodingFormat,
  base64ByKey: Map<string, string>,
): string {
  const lines = ["apiVersion: v1", "kind: Secret", "metadata:", `  name: ${yamlString(name)}`];
  if (namespace) lines.push(`  namespace: ${yamlString(namespace)}`);
  lines.push("type: Opaque");
  if (format === "data") {
    lines.push("data:");
    for (const entry of entries) {
      const encoded = base64ByKey.get(entry.key) ?? encodeBase64(entry.value);
      lines.push(`  ${yamlString(entry.key)}: ${yamlString(encoded)}`);
    }
  } else {
    lines.push("stringData:");
    for (const entry of entries) {
      lines.push(`  ${yamlString(entry.key)}: ${yamlString(entry.value)}`);
    }
  }
  return lines.join("\n");
}

function buildDeployment(
  name: string,
  namespace: string,
  snippet: Exclude<SnippetKind, "none">,
  envPrefix: string,
  configMapName: string | null,
  maskedName: string | null,
  entries: Array<{ key: string; destination: "ConfigMap" | "Secret" }>,
): string {
  const lines = [
    "apiVersion: apps/v1",
    "kind: Deployment",
    "metadata:",
    `  name: ${yamlString(name)}`,
  ];
  if (namespace) lines.push(`  namespace: ${yamlString(namespace)}`);
  lines.push(
    "spec:",
    "  replicas: 1",
    "  selector:",
    "    matchLabels:",
    `      app: ${yamlString(name)}`,
    "  template:",
    "    metadata:",
    "      labels:",
    `        app: ${yamlString(name)}`,
    "    spec:",
    "      containers:",
    "        - name: app",
    "          image: your-registry/your-app:latest",
  );

  if (snippet === "envFrom") {
    lines.push("          envFrom:");
    if (configMapName) {
      lines.push(
        "            - configMapRef:",
        `                name: ${yamlString(configMapName)}`,
      );
      if (envPrefix) lines.push(`              prefix: ${yamlString(envPrefix)}`);
    }
    if (maskedName) {
      lines.push("            - secretRef:", `                name: ${yamlString(maskedName)}`);
      if (envPrefix) lines.push(`              prefix: ${yamlString(envPrefix)}`);
    }
  } else {
    lines.push("          env:");
    for (const entry of entries) {
      const isConfig = entry.destination === "ConfigMap";
      const sourceName = isConfig ? configMapName : maskedName;
      if (!sourceName) continue;
      lines.push(
        `            - name: ${yamlString(entry.key)}`,
        "              valueFrom:",
        `                ${isConfig ? "configMapKeyRef" : "secretKeyRef"}:`,
        `                  name: ${yamlString(sourceName)}`,
        `                  key: ${yamlString(entry.key)}`,
      );
    }
  }
  return lines.join("\n");
}

export function convertEnv(text: string, options: ConvertOptions = DEFAULT_OPTIONS): ConvertResult {
  const name = options.name.trim();
  const namespace = options.namespace.trim();
  const envPrefix = options.envPrefix.trim();

  if (!name) {
    return fail(
      "Resource name is required, for example app-config.",
      "missing_name",
      undefined,
      undefined,
      "name",
    );
  }
  if (name.length > 63) {
    return fail(
      `Resource name "${excerpt(name)}" is ${name.length} characters; Kubernetes DNS labels must be 63 characters or fewer.`,
      "invalid_name",
      undefined,
      undefined,
      "name",
    );
  }
  if (!DNS_LABEL_RE.test(name)) {
    return fail(
      `Resource name "${excerpt(name)}" is not a valid Kubernetes DNS-1123 label: use lowercase letters, digits, and hyphens, starting and ending with a letter or digit.`,
      "invalid_name",
      undefined,
      undefined,
      "name",
    );
  }
  if (namespace) {
    if (namespace.length > 63) {
      return fail(
        `Namespace "${excerpt(namespace)}" is ${namespace.length} characters; Kubernetes DNS labels must be 63 characters or fewer.`,
        "invalid_namespace",
        undefined,
        undefined,
        "namespace",
      );
    }
    if (!DNS_LABEL_RE.test(namespace)) {
      return fail(
        `Namespace "${excerpt(namespace)}" is not a valid Kubernetes DNS-1123 label: use lowercase letters, digits, and hyphens, starting and ending with a letter or digit.`,
        "invalid_namespace",
        undefined,
        undefined,
        "namespace",
      );
    }
  }
  if (!OUTPUT_TARGETS.includes(options.target)) {
    return fail(
      `Target must be one of: ${OUTPUT_TARGETS.join(", ")}.`,
      "invalid_target",
      undefined,
      undefined,
      "target",
    );
  }
  if (!ENCODING_FORMATS.includes(options.secretFormat)) {
    return fail(
      `Encoding must be one of: ${ENCODING_FORMATS.join(", ")}.`,
      "invalid_encoding",
      undefined,
      undefined,
      "encodingFormat",
    );
  }
  if (!SNIPPET_KINDS.includes(options.snippet)) {
    return fail(
      `Snippet must be one of: ${SNIPPET_KINDS.join(", ")}.`,
      "invalid_snippet",
      undefined,
      undefined,
      "snippet",
    );
  }
  if (envPrefix && options.snippet === "envFrom" && !ENV_KEY_RE.test(envPrefix)) {
    return fail(
      `Env prefix "${excerpt(envPrefix)}" must start with a letter or underscore and contain only letters, digits, and underscores.`,
      "invalid_env_prefix",
      undefined,
      undefined,
      "envPrefix",
    );
  }

  const parsed = parseEnv(text);
  if (!parsed.ok) return parsed;
  if (parsed.entries.length === 0) {
    return fail(
      "No KEY=value entries found. Add at least one line such as APP_ENV=production.",
      "empty_input",
      undefined,
      undefined,
      "envText",
    );
  }

  const warnings = [...parsed.warnings];
  let totalWarnings = parsed.totalWarnings;
  const warn = (message: string) => {
    totalWarnings += 1;
    if (warnings.length < MAX_WARNINGS) warnings.push(message);
  };

  if (envPrefix && options.snippet !== "envFrom") {
    warn(`Env prefix "${excerpt(envPrefix)}" only applies to the envFrom snippet; it was ignored.`);
  }

  const configEntries: EnvEntry[] = [];
  const maskedEntries: EnvEntry[] = [];
  if (options.target === "configmap") {
    configEntries.push(...parsed.entries);
  } else if (options.target === "secret") {
    maskedEntries.push(...parsed.entries);
  } else {
    for (const entry of parsed.entries) {
      if (isSecretLikeEntry(entry.key, entry.value)) maskedEntries.push(entry);
      else configEntries.push(entry);
    }
  }

  for (const entry of parsed.entries) {
    if (entry.value.length === 0) {
      warn(
        `Key "${excerpt(entry.key)}" on line ${entry.line} has an empty value; the manifest stores an empty string.`,
      );
    }
  }

  if (options.target === "split") {
    if (maskedEntries.length === 0) {
      warn(
        "No keys matched the built-in secret heuristic (SECRET, TOKEN, PASSWORD, KEY, DSN, credential URLs, or private keys), so only the ConfigMap was emitted. Review whether any value is sensitive.",
      );
    }
    if (configEntries.length === 0) {
      warn(
        `All ${parsed.entries.length} keys matched the secret heuristic, so no ConfigMap was emitted.`,
      );
    }
  }

  const maskedChecks: SecretCheck[] = maskedEntries.map((entry) => ({
    key: entry.key,
    line: entry.line,
    chars: entry.value.length,
    utf8Bytes: utf8ByteLength(entry.value),
    base64: encodeBase64(entry.value),
    endsWithNewline: entry.value.endsWith("\n"),
    containsNewline: entry.value.includes("\n"),
  }));
  const base64ByKey = new Map(maskedChecks.map((check) => [check.key, check.base64]));
  const maskedCheckByKey = new Map(maskedChecks.map((check) => [check.key, check]));

  for (const check of maskedChecks) {
    if (check.endsWithNewline) {
      warn(
        `Secret "${excerpt(check.key)}" on line ${check.line} ends with a newline; base64 will decode with a trailing LF (0a). Keep it only if the application expects the newline.`,
      );
    } else if (check.containsNewline) {
      warn(
        `Secret "${excerpt(check.key)}" on line ${check.line} spans multiple lines; confirm that the newlines are intentional.`,
      );
    }
  }

  const configMapName = configEntries.length > 0 ? name : null;
  const derivedMaskedName = deriveMaskedName(name);
  const maskedName =
    maskedEntries.length > 0 ? (options.target === "split" ? derivedMaskedName : name) : null;
  if (maskedName && maskedName !== `${name}-secret` && options.target === "split") {
    warn(
      `Secret name was shortened to "${maskedName}" because "${name}-secret" exceeds the 63-character Kubernetes DNS label limit.`,
    );
  }

  const effectivePrefix = options.snippet === "envFrom" ? envPrefix : "";
  const resources: ResourcePart[] = [];
  if (configMapName) {
    resources.push({
      kind: "ConfigMap",
      name: configMapName,
      yaml: buildConfigMap(configMapName, namespace, configEntries),
    });
  }
  if (maskedName) {
    resources.push({
      kind: "Secret",
      name: maskedName,
      yaml: buildMaskedDocument(
        maskedName,
        namespace,
        maskedEntries,
        options.secretFormat,
        base64ByKey,
      ),
    });
  }
  const deploymentName = options.snippet === "none" ? null : name;
  if (deploymentName && options.snippet !== "none") {
    const refEntries = parsed.entries.map((entry) => ({
      key: entry.key,
      destination: (maskedCheckByKey.has(entry.key) ? "Secret" : "ConfigMap") as
        | "ConfigMap"
        | "Secret",
    }));
    resources.push({
      kind: "Deployment",
      name: deploymentName,
      yaml: buildDeployment(
        deploymentName,
        namespace,
        options.snippet,
        effectivePrefix,
        configMapName,
        maskedName,
        refEntries,
      ),
    });
  }

  const yaml =
    resources.length > 0 ? `${resources.map((part) => part.yaml).join("\n---\n")}\n` : "";
  const entrySummaries: VariableSummary[] = parsed.entries.map((entry) => {
    const check = maskedCheckByKey.get(entry.key);
    return {
      key: entry.key,
      line: entry.line,
      destination: check ? "Secret" : "ConfigMap",
      quoted: entry.quoted,
      utf8Bytes: check ? check.utf8Bytes : utf8ByteLength(entry.value),
      base64: check ? check.base64 : null,
      empty: entry.value.length === 0,
      endsWithNewline: check ? check.endsWithNewline : entry.value.endsWith("\n"),
    };
  });

  const base64Values =
    options.target !== "configmap" && options.secretFormat === "data" ? maskedEntries.length : 0;

  return {
    ok: true,
    yaml,
    options: {
      name,
      namespace,
      target: options.target,
      secretFormat: options.secretFormat,
      snippet: options.snippet,
      envPrefix: effectivePrefix,
      configMapName,
      secretName: maskedName,
      deploymentName,
    },
    resources,
    entries: entrySummaries,
    secretChecks: maskedChecks,
    warnings,
    stats: {
      total: parsed.entries.length,
      configKeys: configEntries.length,
      secretKeys: maskedEntries.length,
      documents: resources.length,
      base64Values,
      inputBytes: utf8ByteLength(text),
      outputBytes: utf8ByteLength(yaml),
      warnings: totalWarnings,
    },
  };
}
