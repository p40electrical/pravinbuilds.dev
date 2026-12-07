export interface SchemaInferenceOptions {
  /** Add JSON Schema `format` when every observed string matches a known pattern. */
  detectFormats: boolean;
  /** Add `enum` when a string field repeats a small set of values across samples. */
  inferEnums: boolean;
  /** Copy the first observed primitive value into `examples`. */
  includeExamples: boolean;
}

export const DEFAULT_INFERENCE: SchemaInferenceOptions = {
  detectFormats: true,
  inferEnums: true,
  includeExamples: false,
};

/** Deeper structures are described by their type only, so huge payloads cannot overflow the stack. */
export const MAX_SCHEMA_DEPTH = 32;

export type JsonSchemaNode = {
  type?: string | string[];
  format?: string;
  enum?: Array<string | number | boolean | null>;
  properties?: Record<string, JsonSchemaNode>;
  required?: string[];
  items?: JsonSchemaNode;
  anyOf?: JsonSchemaNode[];
  examples?: Array<string | number | boolean>;
};

type Category = "object" | "array" | "string" | "number" | "boolean" | "null";

const CATEGORY_ORDER: Category[] = ["object", "array", "string", "number", "boolean", "null"];

const DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const URI_RE = /^https?:\/\/[^\s]+$/;
const ENUM_VALUE_RE = /^[A-Za-z0-9][A-Za-z0-9 _.:-]{0,39}$/;

const FORMAT_CHECKS: Array<[string, RegExp]> = [
  ["date-time", DATETIME_RE],
  ["date", DATE_RE],
  ["email", EMAIL_RE],
  ["uuid", UUID_RE],
  ["uri", URI_RE],
];

function hasOwn(target: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(target, key);
}

function categoryOf(value: unknown): Category {
  if (value === null || value === undefined) return "null";
  if (Array.isArray(value)) return "array";
  switch (typeof value) {
    case "boolean":
      return "boolean";
    case "number":
      return "number";
    case "string":
      return "string";
    case "object":
      return "object";
    default:
      return "null";
  }
}

function detectFormat(values: string[]): string | undefined {
  if (values.length === 0) return undefined;
  for (const [name, pattern] of FORMAT_CHECKS) {
    if (values.every((value) => value.length > 0 && pattern.test(value))) return name;
  }
  return undefined;
}

/**
 * Enum inference only fires when a value repeats across samples. Three distinct names in three
 * samples are not an enum; three status codes drawn from four responses are.
 */
function inferEnum(values: string[]): string[] | undefined {
  const distinct = [...new Set(values)];
  if (values.length < 3) return undefined;
  if (distinct.length < 2 || distinct.length > 8) return undefined;
  if (distinct.length >= values.length) return undefined;
  if (!distinct.every((value) => ENUM_VALUE_RE.test(value))) return undefined;
  return distinct;
}

function withExample(
  node: JsonSchemaNode,
  values: unknown[],
  options: SchemaInferenceOptions,
): JsonSchemaNode {
  if (!options.includeExamples || values.length === 0) return node;
  const first = values[0];
  if (typeof first === "string" && first.length > 120) return node;
  if (typeof first === "string" || typeof first === "number" || typeof first === "boolean") {
    return { ...node, examples: [first] };
  }
  return node;
}

function shallowTypes(categories: Category[]): JsonSchemaNode {
  const types = categories.map((category) => {
    if (category === "number") return "number";
    return category;
  });
  return types.length === 1 ? { type: types[0] } : { type: types };
}

export function inferSchema(
  samples: unknown[],
  options: SchemaInferenceOptions = DEFAULT_INFERENCE,
  depth = 0,
): JsonSchemaNode {
  if (samples.length === 0) return {};

  const groups = new Map<Category, unknown[]>();
  for (const sample of samples) {
    const category = categoryOf(sample);
    const bucket = groups.get(category);
    if (bucket) bucket.push(sample);
    else groups.set(category, [sample]);
  }

  const present = CATEGORY_ORDER.filter((category) => groups.has(category));
  if (present.length === 0) return {};
  if (depth >= MAX_SCHEMA_DEPTH) return shallowTypes(present);
  if (present.length === 1) {
    return buildCategorySchema(present[0], groups.get(present[0]) ?? [], options, depth);
  }

  // OpenAPI 3.1 uses JSON Schema 2020-12: a nullable value is a type array, not `nullable: true`.
  if (present.length === 2 && groups.has("null")) {
    const other = present.find((category) => category !== "null") as Category;
    const node = buildCategorySchema(other, groups.get(other) ?? [], options, depth);
    if (typeof node.type === "string") {
      return { ...node, type: [node.type, "null"] };
    }
    return { anyOf: [node, { type: "null" }] };
  }

  return {
    anyOf: present.map((category) =>
      buildCategorySchema(category, groups.get(category) ?? [], options, depth),
    ),
  };
}

function buildCategorySchema(
  category: Category,
  values: unknown[],
  options: SchemaInferenceOptions,
  depth: number,
): JsonSchemaNode {
  switch (category) {
    case "null":
      return { type: "null" };
    case "boolean":
      return withExample({ type: "boolean" }, values, options);
    case "number": {
      const allIntegers = values.every((value) => Number.isInteger(value));
      return withExample({ type: allIntegers ? "integer" : "number" }, values, options);
    }
    case "string": {
      const strings = values.filter((value): value is string => typeof value === "string");
      const enumValues = options.inferEnums ? inferEnum(strings) : undefined;
      const node: JsonSchemaNode = { type: "string" };
      if (enumValues) {
        node.enum = enumValues;
      } else if (options.detectFormats) {
        const format = detectFormat(strings);
        if (format) node.format = format;
      }
      return withExample(node, strings, options);
    }
    case "array": {
      const items = values.flatMap((value) => (Array.isArray(value) ? value : []));
      return {
        type: "array",
        items: items.length > 0 ? inferSchema(items, options, depth + 1) : {},
      };
    }
    case "object": {
      const objects = values.filter(
        (value): value is Record<string, unknown> =>
          value !== null && typeof value === "object" && !Array.isArray(value),
      );
      const keySet = new Set<string>();
      for (const object of objects) {
        for (const key of Object.keys(object)) keySet.add(key);
      }
      // Sorted keys keep regenerated specs diffable in git.
      const keys = [...keySet].sort((a, b) => a.localeCompare(b));

      const properties: Record<string, JsonSchemaNode> = {};
      for (const key of keys) {
        const column = objects.filter((object) => hasOwn(object, key)).map((object) => object[key]);
        properties[key] = inferSchema(column, options, depth + 1);
      }

      // A field is required only when every sample carried it; one sample without it makes it optional.
      const required = keys.filter((key) => objects.every((object) => hasOwn(object, key)));
      const node: JsonSchemaNode = { type: "object", properties };
      if (required.length > 0) node.required = required;
      return node;
    }
  }
}

export const HTTP_METHODS = ["get", "post", "put", "patch", "delete", "head", "options"] as const;
export type HttpMethod = (typeof HTTP_METHODS)[number];
export type OutputFormat = "yaml" | "json";

export interface OpenApiBuildOptions {
  method: HttpMethod;
  path: string;
  statusCode: number;
  title: string;
  apiVersion: string;
  serverUrl: string;
  inference: SchemaInferenceOptions;
}

export interface SpecStats {
  sampleCount: number;
  propertyCount: number;
  requiredCount: number;
  maxDepth: number;
}

export type GenerateSpecResult =
  | { ok: true; document: Record<string, unknown>; schema: JsonSchemaNode; stats: SpecStats }
  | { ok: false; error: string };

const STATUS_DESCRIPTIONS: Record<number, string> = {
  200: "Successful response",
  201: "Resource created",
  202: "Accepted for processing",
  204: "No content",
  301: "Moved permanently",
  400: "Bad request",
  401: "Unauthorized",
  403: "Forbidden",
  404: "Resource not found",
  409: "Conflict",
  422: "Validation failed",
  429: "Too many requests",
  500: "Internal server error",
  502: "Bad gateway",
  503: "Service unavailable",
};

function measure(schema: JsonSchemaNode): { properties: number; required: number; depth: number } {
  let properties = schema.properties ? Object.keys(schema.properties).length : 0;
  let required = schema.required?.length ?? 0;
  let depth = 1;

  const children: JsonSchemaNode[] = [];
  if (schema.items) children.push(schema.items);
  if (schema.properties) children.push(...Object.values(schema.properties));
  if (schema.anyOf) children.push(...schema.anyOf);

  for (const child of children) {
    const childMeasure = measure(child);
    properties += childMeasure.properties;
    required += childMeasure.required;
    depth = Math.max(depth, childMeasure.depth + 1);
  }

  return { properties, required, depth };
}

export function generateOpenApiSpec(
  samples: unknown[],
  options: OpenApiBuildOptions,
): GenerateSpecResult {
  if (samples.length === 0) {
    return { ok: false, error: "Add at least one JSON response body before generating a spec." };
  }

  const path = options.path.trim();
  if (!path.startsWith("/")) {
    return { ok: false, error: 'Path must start with "/", for example /api/v1/orders/{orderId}.' };
  }
  if (/\s/.test(path)) {
    return { ok: false, error: "Path cannot contain spaces. Use {param} for path parameters." };
  }
  if (
    !Number.isInteger(options.statusCode) ||
    options.statusCode < 100 ||
    options.statusCode > 599
  ) {
    return { ok: false, error: "Status code must be an integer between 100 and 599." };
  }

  const schema = inferSchema(samples, options.inference);
  const statusKey = String(options.statusCode);
  const response: Record<string, unknown> = {
    description: STATUS_DESCRIPTIONS[options.statusCode] ?? "Response",
  };
  if (options.statusCode !== 204) {
    response.content = { "application/json": { schema } };
  }

  const document: Record<string, unknown> = {
    openapi: "3.1.0",
    info: {
      title: options.title.trim() || "Legacy API",
      version: options.apiVersion.trim() || "1.0.0",
    },
  };
  if (options.serverUrl.trim()) {
    document.servers = [{ url: options.serverUrl.trim() }];
  }
  document.paths = {
    [path]: {
      [options.method]: {
        summary: `${options.method.toUpperCase()} ${path}`,
        responses: { [statusKey]: response },
      },
    },
  };

  const measured = measure(schema);
  return {
    ok: true,
    document,
    schema,
    stats: {
      sampleCount: samples.length,
      propertyCount: measured.properties,
      requiredCount: measured.required,
      maxDepth: measured.depth,
    },
  };
}

const RESERVED_PLAIN_SCALARS = /^(true|false|null|yes|no|on|off|y|n|~)$/i;
const NUMERIC_SCALAR_RE = /^-?\d+(\.\d+)?([eE][+-]?\d+)?$/;
const DATE_LIKE_RE = /^\d{4}-\d{2}-\d{2}/;
const PLAIN_SCALAR_RE = /^[A-Za-z0-9_][A-Za-z0-9_ ./@-]*$/;

function isPlainScalar(value: string): boolean {
  if (value.endsWith(" ") || value.length === 0) return false;
  if (RESERVED_PLAIN_SCALARS.test(value)) return false;
  if (NUMERIC_SCALAR_RE.test(value)) return false;
  if (DATE_LIKE_RE.test(value)) return false;
  return PLAIN_SCALAR_RE.test(value);
}

function keyText(key: string): string {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(key) ? key : JSON.stringify(key);
}

function scalarText(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "null";
  if (typeof value === "string") return isPlainScalar(value) ? value : JSON.stringify(value);
  return JSON.stringify(value);
}

function isScalarArray(value: unknown[]): boolean {
  return value.every((item) => item === null || typeof item !== "object");
}

function renderInto(value: unknown, indent: number, lines: string[]): void {
  const pad = "  ".repeat(indent);

  if (Array.isArray(value)) {
    if (value.length === 0) {
      lines.push(`${pad}[]`);
      return;
    }
    for (const item of value) {
      if (item !== null && typeof item === "object") {
        const childLines: string[] = [];
        renderInto(item, indent + 1, childLines);
        const first = childLines[0] ?? "";
        childLines[0] = `${pad}- ${first.slice((indent + 1) * 2)}`;
        lines.push(...childLines);
      } else {
        lines.push(`${pad}- ${scalarText(item)}`);
      }
    }
    return;
  }

  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) {
      lines.push(`${pad}{}`);
      return;
    }
    for (const [key, entry] of entries) {
      const label = `${pad}${keyText(key)}:`;
      if (Array.isArray(entry)) {
        if (entry.length === 0) lines.push(`${label} []`);
        else if (isScalarArray(entry) && entry.length <= 6) {
          lines.push(`${label} [${entry.map(scalarText).join(", ")}]`);
        } else {
          lines.push(label);
          renderInto(entry, indent + 1, lines);
        }
      } else if (entry !== null && typeof entry === "object") {
        if (Object.keys(entry as Record<string, unknown>).length === 0) {
          lines.push(`${label} {}`);
        } else {
          lines.push(label);
          renderInto(entry, indent + 1, lines);
        }
      } else {
        lines.push(`${label} ${scalarText(entry)}`);
      }
    }
    return;
  }

  lines.push(`${pad}${scalarText(value)}`);
}

/** Minimal, deterministic YAML writer so the tool adds no dependency. */
export function toYaml(value: unknown): string {
  const lines: string[] = [];
  renderInto(value, 0, lines);
  return `${lines.join("\n")}\n`;
}

export type ParsedSamples =
  | { ok: true; samples: unknown[] }
  | { ok: false; error: string; line?: number; column?: number };

function tryParse(text: string): { ok: true; value: unknown } | { ok: false; error: string } {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Invalid JSON." };
  }
}

function positionToLineColumn(input: string, position: number): { line: number; column: number } {
  const clamped = Math.max(0, Math.min(position, input.length));
  const before = input.slice(0, clamped);
  const lines = before.split("\n");
  return { line: lines.length, column: lines[lines.length - 1].length + 1 };
}

function locateError(input: string, message: string): { line: number; column: number } | undefined {
  const lineColumn = /\bline (\d+) column (\d+)\b/i.exec(message);
  if (lineColumn) {
    return { line: Number(lineColumn[1]), column: Number(lineColumn[2]) };
  }
  const position = /\bposition (\d+)\b/i.exec(message);
  if (position) {
    return positionToLineColumn(input, Number(position[1]));
  }
  return undefined;
}

/**
 * Accepts one JSON document, or newline-delimited JSON documents used as merge samples
 * (one captured response per line).
 */
export function parseJsonSamples(raw: string): ParsedSamples {
  if (!raw.trim()) {
    return { ok: false, error: "Paste a JSON response body or click Load Example." };
  }

  const whole = tryParse(raw.trim());
  if (whole.ok) return { ok: true, samples: [whole.value] };

  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (lines.length > 1) {
    const samples: unknown[] = [];
    for (const line of lines) {
      const parsed = tryParse(line);
      if (!parsed.ok) break;
      samples.push(parsed.value);
    }
    if (samples.length === lines.length) return { ok: true, samples };
  }

  const location = locateError(raw, whole.error);
  if (location) {
    return {
      ok: false,
      error: `Line ${location.line}, Col ${location.column}: ${whole.error}`,
      ...location,
    };
  }
  return { ok: false, error: whole.error };
}

export interface TextBuildOptions extends OpenApiBuildOptions {
  outputFormat: OutputFormat;
}

export type BuildOutput =
  | {
      ok: true;
      text: string;
      stats: SpecStats;
      schema: JsonSchemaNode;
      sampleCount: number;
    }
  | { ok: false; error: string; line?: number; column?: number };

export function buildSpecText(raw: string, options: TextBuildOptions): BuildOutput {
  const parsed = parseJsonSamples(raw);
  if (!parsed.ok) return parsed;

  const built = generateOpenApiSpec(parsed.samples, options);
  if (!built.ok) return built;

  const text =
    options.outputFormat === "json"
      ? `${JSON.stringify(built.document, null, 2)}\n`
      : toYaml(built.document);

  return {
    ok: true,
    text,
    stats: built.stats,
    schema: built.schema,
    sampleCount: parsed.samples.length,
  };
}

/** Three captured responses for the same endpoint, one document per line. */
export const SAMPLE_INPUT = [
  '{"data":{"id":"ord_8f3ca1","status":"paid","total":49,"createdAt":"2026-11-02T09:14:07Z","customer":{"id":412,"email":"ada@example.com"},"lineItems":[{"sku":"SKU-1182","quantity":2,"unitPrice":24.5}],"notes":null},"meta":{"requestId":"3f7c1e04-9d2b-4a6e-8c1f-0b7a2d9e4c11"}}',
  '{"data":{"id":"ord_9b21de","status":"paid","total":12,"createdAt":"2026-11-02T11:02:44Z","customer":{"id":517,"email":"grace@example.com"},"lineItems":[{"sku":"SKU-0041","quantity":1,"unitPrice":12}],"notes":"Leave at reception"},"meta":{"requestId":"a1c4e6b8-2d3f-4a5b-8c7d-9e0f1a2b3c4d"}}',
  '{"data":{"id":"ord_44a0c7","status":"refunded","total":30,"createdAt":"2026-11-03T08:30:12Z","customer":{"id":412,"email":"ada@example.com"},"lineItems":[],"notes":null,"refundedAt":"2026-11-04T10:00:00Z"},"meta":{"requestId":"b2d5f7c9-3e4a-4b6c-9d8e-0f1a2b3c4d5e"}}',
].join("\n");
