import type { McpArgResult, McpToolDefinition } from "../../lib/mcp-contract.ts";
import {
  checkInputBytes,
  fail,
  ok,
  readArguments,
  readBoolean,
  readString,
} from "../../lib/mcp-contract.ts";
import {
  buildProblem,
  type ExtensionInput,
  type ExtensionKind,
  type ProblemBuild,
  type ValidationErrorInput,
} from "./logic.ts";

const MAX_INPUT_BYTES = 65_536;
const EXTENSION_KINDS: readonly ExtensionKind[] = [
  "string",
  "number",
  "boolean",
  "object",
  "array",
];

function readStatus(args: Record<string, unknown>): McpArgResult<string> {
  const raw = args.status;
  if (raw === undefined || raw === null || raw === "") return { ok: true, value: "" };
  if (typeof raw === "number" && Number.isInteger(raw)) {
    return { ok: true, value: String(raw) };
  }
  if (typeof raw === "string") return { ok: true, value: raw };
  return fail('"status" must be an HTTP status code as a number or a string.', {
    field: "status",
  });
}

function readExtensions(value: unknown): McpArgResult<ExtensionInput[]> {
  if (value === undefined || value === null) return { ok: true, value: [] };
  if (!Array.isArray(value)) {
    return fail('"extensions" must be an array of objects.', { field: "extensions" });
  }
  if (value.length > 50) {
    return fail('"extensions" must contain at most 50 entries.', { field: "extensions" });
  }

  const extensions: ExtensionInput[] = [];
  for (const [index, item] of value.entries()) {
    if (item === null || typeof item !== "object" || Array.isArray(item)) {
      return fail(`"extensions[${index}]" must be an object.`, { field: "extensions" });
    }
    const record = item as Record<string, unknown>;
    if (typeof record.name !== "string" || !record.name.trim()) {
      return fail(`"extensions[${index}].name" must be a non-empty string.`, {
        field: "extensions",
      });
    }
    if (
      typeof record.kind !== "string" ||
      !EXTENSION_KINDS.includes(record.kind as ExtensionKind)
    ) {
      return fail(`"extensions[${index}].kind" must be one of: ${EXTENSION_KINDS.join(", ")}.`, {
        field: "extensions",
      });
    }
    if (typeof record.value !== "string") {
      return fail(`"extensions[${index}].value" must be a string.`, { field: "extensions" });
    }
    extensions.push({
      name: record.name,
      kind: record.kind as ExtensionKind,
      value: record.value,
    });
  }
  return { ok: true, value: extensions };
}

function readValidationErrors(value: unknown): McpArgResult<ValidationErrorInput[]> {
  if (value === undefined || value === null) return { ok: true, value: [] };
  if (!Array.isArray(value)) {
    return fail('"errors" must be an array of objects.', { field: "errors" });
  }
  if (value.length > 100) {
    return fail('"errors" must contain at most 100 entries.', { field: "errors" });
  }

  const errors: ValidationErrorInput[] = [];
  for (const [index, item] of value.entries()) {
    if (item === null || typeof item !== "object" || Array.isArray(item)) {
      return fail(`"errors[${index}]" must be an object.`, { field: "errors" });
    }
    const record = item as Record<string, unknown>;
    if (typeof record.detail !== "string" || !record.detail.trim()) {
      return fail(`"errors[${index}].detail" must be a non-empty string.`, { field: "errors" });
    }
    if (record.pointer !== undefined && typeof record.pointer !== "string") {
      return fail(`"errors[${index}].pointer" must be a string.`, { field: "errors" });
    }
    if (record.parameter !== undefined && typeof record.parameter !== "string") {
      return fail(`"errors[${index}].parameter" must be a string.`, { field: "errors" });
    }
    errors.push({
      detail: record.detail,
      pointer: typeof record.pointer === "string" ? record.pointer : "",
      parameter: typeof record.parameter === "string" ? record.parameter : "",
    });
  }
  return { ok: true, value: errors };
}

export const toolDefinition: McpToolDefinition<ProblemBuild> = {
  name: "rfc9457_error_builder",
  slug: "rfc9457-error-builder",
  description:
    "Build an RFC 9457 application/problem+json body from type, title, status, detail, instance, extensions, and validation errors. Returns the body, headers, issues, and a summary.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      type: {
        type: "string",
        default: "",
        description: "Problem type URI. about:blank is allowed but carries no extra meaning.",
      },
      title: {
        type: "string",
        default: "",
        description: "Short human-readable summary of the problem type.",
      },
      status: {
        type: ["integer", "string"],
        description: "HTTP status code as a number or a numeric string.",
      },
      detail: {
        type: "string",
        default: "",
        description: "Explanation specific to this occurrence.",
      },
      instance: {
        type: "string",
        default: "",
        description: "URI reference identifying this occurrence.",
      },
      extensions: {
        type: "array",
        maxItems: 50,
        description: "Custom problem members. Reserved member names are rejected.",
        items: {
          type: "object",
          properties: {
            name: { type: "string", description: "Member name." },
            kind: {
              type: "string",
              enum: ["string", "number", "boolean", "object", "array"],
              description: "How the value string is parsed before serialization.",
            },
            value: {
              type: "string",
              description: "Member value as text; objects and arrays are parsed as JSON.",
            },
          },
          required: ["name", "kind", "value"],
          additionalProperties: false,
        },
      },
      errorsEnabled: {
        type: "boolean",
        default: false,
        description: "Include an errors member with per-field validation failures.",
      },
      errors: {
        type: "array",
        maxItems: 100,
        description: "Validation failures for the errors extension member.",
        items: {
          type: "object",
          properties: {
            detail: { type: "string", description: "What failed." },
            pointer: {
              type: "string",
              description: "JSON Pointer to the field, for example /email.",
            },
            parameter: {
              type: "string",
              description: "Query or path parameter name instead of a pointer.",
            },
          },
          required: ["detail"],
          additionalProperties: false,
        },
      },
    },
    additionalProperties: false,
  },
  annotations: {
    title: "Build RFC 9457 Problem Details",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const args = readArguments(input);
    if (!args.ok) return args;

    const tooLarge = checkInputBytes(JSON.stringify(args.args), MAX_INPUT_BYTES, "arguments");
    if (tooLarge) return tooLarge;

    const type = readString(args.args, "type", { defaultValue: "" });
    if (!type.ok) return type;

    const title = readString(args.args, "title", { defaultValue: "" });
    if (!title.ok) return title;

    const status = readStatus(args.args);
    if (!status.ok) return status;

    const detail = readString(args.args, "detail", { defaultValue: "" });
    if (!detail.ok) return detail;

    const instance = readString(args.args, "instance", { defaultValue: "" });
    if (!instance.ok) return instance;

    const extensions = readExtensions(args.args.extensions);
    if (!extensions.ok) return extensions;

    const errorsEnabled = readBoolean(args.args, "errorsEnabled", false);
    if (!errorsEnabled.ok) return errorsEnabled;

    const errors = readValidationErrors(args.args.errors);
    if (!errors.ok) return errors;

    const build = buildProblem({
      type: type.value,
      title: title.value,
      status: status.value,
      detail: detail.value,
      instance: instance.value,
      extensions: extensions.value,
      errorsEnabled: errorsEnabled.value,
      errors: errors.value,
    });

    return ok(build, {
      valid: build.ok,
      issues: build.issues.length,
      errors: build.issues.filter((issue) => issue.level === "error").length,
      warnings: build.issues.filter((issue) => issue.level === "warning").length,
      notes: build.notes.length,
    });
  },
};
