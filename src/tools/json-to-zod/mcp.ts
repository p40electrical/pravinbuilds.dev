import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import {
  checkInputBytes,
  fail,
  ok,
  readArguments,
  readBoolean,
  readEnum,
  readString,
} from "../../lib/mcp-contract.ts";
import { DEFAULT_OPTIONS, generateZodSchema } from "./logic.ts";

const MAX_INPUT_BYTES = 131_072;

export const toolDefinition: McpToolDefinition<string> = {
  name: "json_to_zod",
  slug: "json-to-zod",
  description:
    "Generate a Zod schema from one or more JSON samples. Accepts NDJSON, infers optional and nullable fields, detects formats and enums, and emits Zod v3 or v4 code with stats.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      json: {
        type: "string",
        description:
          "One JSON document, or multiple documents separated by newlines, used to infer the schema.",
      },
      schemaName: {
        type: "string",
        default: DEFAULT_OPTIONS.schemaName,
        maxLength: 100,
        description: "Root schema identifier, for example OrderResponseSchema.",
      },
      zodVersion: {
        type: "string",
        enum: ["v3", "v4"],
        default: DEFAULT_OPTIONS.zodVersion,
        description: "Zod API version used for the emitted helpers.",
      },
      strictness: {
        type: "string",
        enum: ["strip", "strict", "passthrough"],
        default: DEFAULT_OPTIONS.strictness,
        description: "Object policy: strip unknown keys, reject them, or pass them through.",
      },
      detectFormats: {
        type: "boolean",
        default: DEFAULT_OPTIONS.detectFormats,
        description: "Detect email, URL, UUID, date, and datetime string formats.",
      },
      detectIntegers: {
        type: "boolean",
        default: DEFAULT_OPTIONS.detectIntegers,
        description: "Emit z.number().int() when every sample is an integer.",
      },
      detectEnums: {
        type: "boolean",
        default: DEFAULT_OPTIONS.detectEnums,
        description: "Emit z.enum() when repeated string values form a small stable set.",
      },
      coercePrimitives: {
        type: "boolean",
        default: DEFAULT_OPTIONS.coercePrimitives,
        description: "Use z.coerce for primitive leaves.",
      },
      hoistSubSchemas: {
        type: "boolean",
        default: DEFAULT_OPTIONS.hoistSubSchemas,
        description: "Hoist repeated nested object shapes into named declarations.",
      },
      sortKeys: {
        type: "boolean",
        default: DEFAULT_OPTIONS.sortKeys,
        description: "Sort inferred object keys alphabetically.",
      },
      includeImports: {
        type: "boolean",
        default: DEFAULT_OPTIONS.includeImports,
        description: 'Include the `import { z } from "zod";` line.',
      },
      includeTypeExport: {
        type: "boolean",
        default: DEFAULT_OPTIONS.includeTypeExport,
        description: "Append a z.infer type export for the root schema.",
      },
    },
    required: ["json"],
    additionalProperties: false,
  },
  annotations: {
    title: "Generate Zod Schema",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const args = readArguments(input);
    if (!args.ok) return args;

    const json = readString(args.args, "json", { required: true });
    if (!json.ok) return json;

    const tooLarge = checkInputBytes(json.value, MAX_INPUT_BYTES, "json");
    if (tooLarge) return tooLarge;

    const schemaName = readString(args.args, "schemaName", {
      defaultValue: DEFAULT_OPTIONS.schemaName,
      maxLength: 100,
    });
    if (!schemaName.ok) return schemaName;

    const zodVersion = readEnum(args.args, "zodVersion", ["v3", "v4"] as const, "v3");
    if (!zodVersion.ok) return zodVersion;

    const strictness = readEnum(
      args.args,
      "strictness",
      ["strip", "strict", "passthrough"] as const,
      "strict",
    );
    if (!strictness.ok) return strictness;

    const flags = [
      "detectFormats",
      "detectIntegers",
      "detectEnums",
      "coercePrimitives",
      "hoistSubSchemas",
      "sortKeys",
      "includeImports",
      "includeTypeExport",
    ] as const;

    const values: Record<(typeof flags)[number], boolean> = {
      detectFormats: DEFAULT_OPTIONS.detectFormats,
      detectIntegers: DEFAULT_OPTIONS.detectIntegers,
      detectEnums: DEFAULT_OPTIONS.detectEnums,
      coercePrimitives: DEFAULT_OPTIONS.coercePrimitives,
      hoistSubSchemas: DEFAULT_OPTIONS.hoistSubSchemas,
      sortKeys: DEFAULT_OPTIONS.sortKeys,
      includeImports: DEFAULT_OPTIONS.includeImports,
      includeTypeExport: DEFAULT_OPTIONS.includeTypeExport,
    };

    for (const flag of flags) {
      const flagResult = readBoolean(args.args, flag, DEFAULT_OPTIONS[flag]);
      if (!flagResult.ok) return flagResult;
      values[flag] = flagResult.value;
    }

    const result = generateZodSchema(json.value, {
      schemaName: schemaName.value,
      zodVersion: zodVersion.value,
      strictness: strictness.value,
      ...values,
    });
    if (!result.ok) {
      return fail(result.error, { line: result.line, column: result.column, field: "json" });
    }
    return ok(result.code, { ...result.stats });
  },
};
