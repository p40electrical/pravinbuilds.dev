/**
 * Shared contract for MCP and HTTP adapters.
 *
 * This module is server/MCP-only: tool UIs, layouts, and browser islands must never import it.
 * `src/lib/mcp-boundary.test.ts` enforces that boundary.
 */

export type McpExposure = "remote-and-stdio" | "stdio-only" | "server-assisted";
export type ToolExposure = McpExposure | "ui-only";

/** Remote endpoints on the Free tier accept at most 256 KB before parsing. */
export const MAX_REMOTE_INPUT_BYTES = 262_144;

export type McpJsonType = "object" | "array" | "string" | "number" | "integer" | "boolean" | "null";

/** JSON Schema draft 2020-12 subset used by `tools/list` and OpenAPI generation. */
export interface McpJsonSchema {
  type?: McpJsonType | McpJsonType[];
  description?: string;
  properties?: Record<string, McpJsonSchema>;
  required?: string[];
  additionalProperties?: boolean | McpJsonSchema;
  items?: McpJsonSchema;
  enum?: Array<string | number | boolean | null>;
  const?: string | number | boolean | null;
  default?: unknown;
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  minItems?: number;
  maxItems?: number;
  pattern?: string;
  anyOf?: McpJsonSchema[];
  oneOf?: McpJsonSchema[];
  $ref?: string;
}

export interface McpToolAnnotations {
  title?: string;
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
}

export type McpStatValue = string | number | boolean | null | string[];
export type McpStats = Record<string, McpStatValue>;

export interface McpFailure {
  ok: false;
  error: string;
  code?: string;
  line?: number;
  column?: number;
  field?: string;
}

export interface McpFailureDetails {
  code?: string;
  line?: number;
  column?: number;
  field?: string;
}

export type McpToolResult<T = unknown> = { ok: true; data: T; stats?: McpStats } | McpFailure;

export interface McpToolDefinition<Output = unknown> {
  /** snake_case MCP tool name derived from the slug. */
  name: string;
  slug: string;
  description: string;
  exposure: McpExposure;
  maxInputBytes: number;
  inputSchema: McpJsonSchema;
  annotations: McpToolAnnotations;
  execute: (input: unknown) => McpToolResult<Output> | Promise<McpToolResult<Output>>;
}

export function fail(error: string, details: McpFailureDetails = {}): McpFailure {
  const failure: McpFailure = { ok: false, error };
  if (details.code !== undefined) failure.code = details.code;
  if (details.field !== undefined) failure.field = details.field;
  if (details.line !== undefined) failure.line = details.line;
  if (details.column !== undefined) failure.column = details.column;
  return failure;
}

export function ok<T>(data: T, stats?: McpStats): McpToolResult<T> {
  return stats ? { ok: true, data, stats } : { ok: true, data };
}

export type McpArgResult<T> = { ok: true; value: T } | McpFailure;

function argOk<T>(value: T): McpArgResult<T> {
  return { ok: true, value };
}

export function readArguments(
  input: unknown,
): { ok: true; args: Record<string, unknown> } | McpFailure {
  if (input === null || typeof input !== "object" || Array.isArray(input)) {
    return fail("Tool arguments must be a JSON object.");
  }
  return { ok: true, args: input as Record<string, unknown> };
}

export interface StringArgOptions {
  required?: boolean;
  defaultValue?: string;
  maxLength?: number;
}

export function readString(
  args: Record<string, unknown>,
  key: string,
  options: StringArgOptions = {},
): McpArgResult<string> {
  const raw = args[key];
  if (raw === undefined) {
    if (options.required) return fail(`"${key}" is required.`, { field: key });
    return argOk(options.defaultValue ?? "");
  }
  if (raw === null) {
    if (options.required) return fail(`"${key}" must be a string, not null.`, { field: key });
    return argOk(options.defaultValue ?? "");
  }
  if (typeof raw !== "string") {
    return fail(`"${key}" must be a string.`, { field: key });
  }
  if (options.maxLength !== undefined && raw.length > options.maxLength) {
    return fail(`"${key}" must be at most ${options.maxLength} characters.`, { field: key });
  }
  return argOk(raw);
}

export function readBoolean(
  args: Record<string, unknown>,
  key: string,
  defaultValue: boolean,
): McpArgResult<boolean> {
  const raw = args[key];
  if (raw === undefined || raw === null) return argOk(defaultValue);
  if (typeof raw !== "boolean") return fail(`"${key}" must be a boolean.`, { field: key });
  return argOk(raw);
}

export interface IntegerArgOptions {
  defaultValue: number;
  min?: number;
  max?: number;
}

export function readInteger(
  args: Record<string, unknown>,
  key: string,
  options: IntegerArgOptions,
): McpArgResult<number> {
  const raw = args[key];
  if (raw === undefined || raw === null) return argOk(options.defaultValue);
  if (typeof raw !== "number" || !Number.isInteger(raw)) {
    return fail(`"${key}" must be an integer.`, { field: key });
  }
  if (options.min !== undefined && raw < options.min) {
    return fail(`"${key}" must be at least ${options.min}.`, { field: key });
  }
  if (options.max !== undefined && raw > options.max) {
    return fail(`"${key}" must be at most ${options.max}.`, { field: key });
  }
  return argOk(raw);
}

export function readEnum<T extends string | number>(
  args: Record<string, unknown>,
  key: string,
  values: readonly T[],
  defaultValue: T,
): McpArgResult<T> {
  const raw = args[key];
  if (raw === undefined || raw === null) return argOk(defaultValue);
  if (!values.includes(raw as T)) {
    return fail(`"${key}" must be one of: ${values.join(", ")}.`, { field: key });
  }
  return argOk(raw as T);
}

export interface StringArrayArgOptions {
  defaultValue: string[];
  maxItems?: number;
  maxLength?: number;
}

export function readStringArray(
  args: Record<string, unknown>,
  key: string,
  options: StringArrayArgOptions,
): McpArgResult<string[]> {
  const raw = args[key];
  if (raw === undefined || raw === null) return argOk([...options.defaultValue]);
  if (!Array.isArray(raw)) return fail(`"${key}" must be an array of strings.`, { field: key });
  if (options.maxItems !== undefined && raw.length > options.maxItems) {
    return fail(`"${key}" must contain at most ${options.maxItems} entries.`, { field: key });
  }
  const values: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") {
      return fail(`"${key}" must contain only strings.`, { field: key });
    }
    if (options.maxLength !== undefined && item.length > options.maxLength) {
      return fail(`Each "${key}" entry must be at most ${options.maxLength} characters.`, {
        field: key,
      });
    }
    values.push(item);
  }
  return argOk(values);
}

export function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

export function checkInputBytes(
  value: string,
  maxInputBytes: number,
  field = "input",
): McpFailure | null {
  const bytes = utf8ByteLength(value);
  if (bytes <= maxInputBytes) return null;
  return fail(`"${field}" is ${bytes} bytes, over the ${maxInputBytes}-byte limit.`, {
    code: "input_too_large",
    field,
  });
}

export function checkCombinedInputBytes(
  entries: Array<{ field: string; value: string }>,
  maxInputBytes: number,
): McpFailure | null {
  const bytes = entries.reduce((total, entry) => total + utf8ByteLength(entry.value), 0);
  if (bytes <= maxInputBytes) return null;
  const fields = entries.map((entry) => `"${entry.field}"`).join(" + ");
  return fail(`${fields} total ${bytes} bytes, over the ${maxInputBytes}-byte limit.`, {
    code: "input_too_large",
    field: entries[0]?.field,
  });
}

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const TOOL_NAME_RE = /^[a-z0-9]+(?:_[a-z0-9]+)*$/;
const EXPOSURES: readonly McpExposure[] = ["remote-and-stdio", "stdio-only", "server-assisted"];
const JSON_TYPES: readonly McpJsonType[] = [
  "object",
  "array",
  "string",
  "number",
  "integer",
  "boolean",
  "null",
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validateSchemaNode(schema: unknown, path: string, depth: number, errors: string[]): void {
  if (depth > 12) {
    errors.push(`${path} exceeds the maximum schema depth.`);
    return;
  }
  if (!isRecord(schema)) {
    errors.push(`${path} must be an object.`);
    return;
  }

  if (schema.type !== undefined) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!types.every((type) => JSON_TYPES.includes(type as McpJsonType))) {
      errors.push(`${path}.type must use JSON Schema primitive types.`);
    }
  }

  if (schema.required !== undefined) {
    if (
      !Array.isArray(schema.required) ||
      !schema.required.every((item) => typeof item === "string")
    ) {
      errors.push(`${path}.required must be an array of strings.`);
    } else if (isRecord(schema.properties)) {
      for (const key of schema.required) {
        if (!(key in schema.properties)) {
          errors.push(`${path}.required references "${key}", which is not a property.`);
        }
      }
    }
  }

  if (schema.properties !== undefined) {
    if (!isRecord(schema.properties)) {
      errors.push(`${path}.properties must be an object.`);
    } else {
      for (const [key, child] of Object.entries(schema.properties)) {
        validateSchemaNode(child, `${path}.properties.${key}`, depth + 1, errors);
      }
    }
  }

  if (schema.items !== undefined) {
    validateSchemaNode(schema.items, `${path}.items`, depth + 1, errors);
  }

  for (const key of ["anyOf", "oneOf"] as const) {
    if (schema[key] === undefined) continue;
    if (!Array.isArray(schema[key])) {
      errors.push(`${path}.${key} must be an array.`);
      continue;
    }
    schema[key].forEach((child, index) => {
      validateSchemaNode(child, `${path}.${key}[${index}]`, depth + 1, errors);
    });
  }
}

/**
 * Runtime conformance check for tests and future generators.
 * Returns a list of problems; an empty array means the definition is valid.
 */
export function validateMcpToolDefinition(value: unknown, expectedSlug?: string): string[] {
  const errors: string[] = [];
  if (!isRecord(value)) return ["definition must be an object"];

  if (typeof value.slug !== "string" || !SLUG_RE.test(value.slug)) {
    errors.push("slug must be kebab-case.");
  } else if (expectedSlug !== undefined && value.slug !== expectedSlug) {
    errors.push(`slug must be "${expectedSlug}".`);
  }

  if (typeof value.name !== "string" || !TOOL_NAME_RE.test(value.name)) {
    errors.push("name must be snake_case.");
  } else if (typeof value.slug === "string" && value.name !== value.slug.replace(/-/g, "_")) {
    errors.push("name must match the slug with hyphens replaced by underscores.");
  }

  if (
    typeof value.description !== "string" ||
    value.description.trim().length < 20 ||
    value.description.length > 800
  ) {
    errors.push("description must be 20-800 characters.");
  }

  if (!EXPOSURES.includes(value.exposure as McpExposure)) {
    errors.push("exposure must be remote-and-stdio, stdio-only, or server-assisted.");
  }

  if (
    typeof value.maxInputBytes !== "number" ||
    !Number.isInteger(value.maxInputBytes) ||
    value.maxInputBytes <= 0
  ) {
    errors.push("maxInputBytes must be a positive integer.");
  } else if (value.exposure !== "stdio-only" && value.maxInputBytes > MAX_REMOTE_INPUT_BYTES) {
    errors.push(`maxInputBytes must not exceed ${MAX_REMOTE_INPUT_BYTES} for remote exposures.`);
  }

  validateSchemaNode(value.inputSchema, "inputSchema", 0, errors);
  if (isRecord(value.inputSchema) && value.inputSchema.type !== "object") {
    errors.push('inputSchema.type must be "object" for MCP tool arguments.');
  }

  if (!isRecord(value.annotations)) {
    errors.push("annotations must be an object.");
  } else {
    for (const key of ["readOnlyHint", "destructiveHint", "idempotentHint", "openWorldHint"]) {
      if (typeof value.annotations[key] !== "boolean") {
        errors.push(`annotations.${key} must be a boolean.`);
      }
    }
  }

  if (typeof value.execute !== "function") {
    errors.push("execute must be a function.");
  }

  return errors;
}

export interface RestErrorBody {
  ok: false;
  error: {
    code: string;
    message: string;
    field?: string;
    line?: number;
    column?: number;
  };
}

/** REST envelope returned by `POST /v1/<slug>` for rejected input. */
export function restErrorEnvelope(failure: McpFailure, code = "invalid_input"): RestErrorBody {
  const error: RestErrorBody["error"] = { code, message: failure.error };
  if (failure.field !== undefined) error.field = failure.field;
  if (failure.line !== undefined) error.line = failure.line;
  if (failure.column !== undefined) error.column = failure.column;
  return { ok: false, error };
}

export const JSON_RPC_ERROR_CODES = {
  parseError: -32700,
  invalidRequest: -32600,
  methodNotFound: -32601,
  invalidParams: -32602,
  internalError: -32603,
} as const;

export interface JsonRpcErrorResponse {
  jsonrpc: "2.0";
  id: string | number | null;
  error: {
    code: number;
    message: string;
    data?: unknown;
  };
}

export function jsonRpcError(
  id: string | number | null,
  code: number,
  message: string,
  data?: unknown,
): JsonRpcErrorResponse {
  const response: JsonRpcErrorResponse = { jsonrpc: "2.0", id, error: { code, message } };
  if (data !== undefined) response.error.data = data;
  return response;
}
