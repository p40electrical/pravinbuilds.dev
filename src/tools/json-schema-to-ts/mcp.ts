import {
  checkInputBytes,
  fail,
  ok,
  readArguments,
  readBoolean,
  readEnum,
  readString,
} from "../../lib/mcp-contract.ts";
import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import { DEFAULT_OPTIONS, convertJsonSchemaToTs } from "./logic.ts";

const MAX_INPUT_BYTES = 131_072;

export const toolDefinition: McpToolDefinition<string> = {
  name: "json_schema_to_ts",
  slug: "json-schema-to-ts",
  description:
    "Convert a JSON Schema document into TypeScript interfaces or type aliases. Handles $ref, allOf, unions, tuples, and additionalProperties with configurable output style.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      jsonSchema: {
        type: "string",
        description: "JSON Schema document as JSON text.",
      },
      rootName: {
        type: "string",
        default: DEFAULT_OPTIONS.rootName,
        maxLength: 100,
        description: "Root declaration name. Falls back to the schema title, then RootSchema.",
      },
      declarationStyle: {
        type: "string",
        enum: ["interface", "type"],
        default: DEFAULT_OPTIONS.declarationStyle,
        description: "Emit interfaces or type aliases for named objects.",
      },
      allOfMode: {
        type: "string",
        enum: ["merge", "intersection"],
        default: DEFAULT_OPTIONS.allOfMode,
        description: "Merge allOf members or join them with intersections.",
      },
      unknownType: {
        type: "string",
        enum: ["unknown", "any"],
        default: DEFAULT_OPTIONS.unknownType,
        description: "Type used where the schema does not constrain a value.",
      },
      additionalPropertiesMode: {
        type: "string",
        enum: ["schema-only", "always-unknown", "ignore"],
        default: DEFAULT_OPTIONS.additionalPropertiesMode,
        description: "How additionalProperties maps to an index signature.",
      },
      readonlyMode: {
        type: "string",
        enum: ["schema", "all", "none"],
        default: DEFAULT_OPTIONS.readonlyMode,
        description: "Apply readonly only where the schema says so, everywhere, or nowhere.",
      },
      includeJsDoc: {
        type: "boolean",
        default: DEFAULT_OPTIONS.includeJsDoc,
        description: "Include description, title, and default values as JSDoc.",
      },
      exportDeclarations: {
        type: "boolean",
        default: DEFAULT_OPTIONS.exportDeclarations,
        description: "Prefix declarations with export.",
      },
      sortKeys: {
        type: "boolean",
        default: DEFAULT_OPTIONS.sortKeys,
        description: "Sort property names alphabetically.",
      },
      useArrayGeneric: {
        type: "boolean",
        default: DEFAULT_OPTIONS.useArrayGeneric,
        description: "Emit Array<T> instead of T[].",
      },
    },
    required: ["jsonSchema"],
    additionalProperties: false,
  },
  annotations: {
    title: "Convert JSON Schema to TypeScript",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const args = readArguments(input);
    if (!args.ok) return args;

    const jsonSchema = readString(args.args, "jsonSchema", { required: true });
    if (!jsonSchema.ok) return jsonSchema;

    const tooLarge = checkInputBytes(jsonSchema.value, MAX_INPUT_BYTES, "jsonSchema");
    if (tooLarge) return tooLarge;

    const rootName = readString(args.args, "rootName", {
      defaultValue: DEFAULT_OPTIONS.rootName,
      maxLength: 100,
    });
    if (!rootName.ok) return rootName;

    const declarationStyle = readEnum(
      args.args,
      "declarationStyle",
      ["interface", "type"] as const,
      DEFAULT_OPTIONS.declarationStyle,
    );
    if (!declarationStyle.ok) return declarationStyle;

    const allOfMode = readEnum(
      args.args,
      "allOfMode",
      ["merge", "intersection"] as const,
      DEFAULT_OPTIONS.allOfMode,
    );
    if (!allOfMode.ok) return allOfMode;

    const unknownType = readEnum(
      args.args,
      "unknownType",
      ["unknown", "any"] as const,
      DEFAULT_OPTIONS.unknownType,
    );
    if (!unknownType.ok) return unknownType;

    const additionalPropertiesMode = readEnum(
      args.args,
      "additionalPropertiesMode",
      ["schema-only", "always-unknown", "ignore"] as const,
      DEFAULT_OPTIONS.additionalPropertiesMode,
    );
    if (!additionalPropertiesMode.ok) return additionalPropertiesMode;

    const readonlyMode = readEnum(
      args.args,
      "readonlyMode",
      ["schema", "all", "none"] as const,
      DEFAULT_OPTIONS.readonlyMode,
    );
    if (!readonlyMode.ok) return readonlyMode;

    const includeJsDoc = readBoolean(args.args, "includeJsDoc", DEFAULT_OPTIONS.includeJsDoc);
    if (!includeJsDoc.ok) return includeJsDoc;

    const exportDeclarations = readBoolean(
      args.args,
      "exportDeclarations",
      DEFAULT_OPTIONS.exportDeclarations,
    );
    if (!exportDeclarations.ok) return exportDeclarations;

    const sortKeys = readBoolean(args.args, "sortKeys", DEFAULT_OPTIONS.sortKeys);
    if (!sortKeys.ok) return sortKeys;

    const useArrayGeneric = readBoolean(
      args.args,
      "useArrayGeneric",
      DEFAULT_OPTIONS.useArrayGeneric,
    );
    if (!useArrayGeneric.ok) return useArrayGeneric;

    const result = convertJsonSchemaToTs(jsonSchema.value, {
      rootName: rootName.value,
      declarationStyle: declarationStyle.value,
      allOfMode: allOfMode.value,
      unknownType: unknownType.value,
      additionalPropertiesMode: additionalPropertiesMode.value,
      readonlyMode: readonlyMode.value,
      includeJsDoc: includeJsDoc.value,
      exportDeclarations: exportDeclarations.value,
      sortKeys: sortKeys.value,
      useArrayGeneric: useArrayGeneric.value,
    });
    if (!result.ok) {
      return fail(result.error, {
        line: result.line,
        column: result.column,
        field: "jsonSchema",
      });
    }
    return ok(result.code, { ...result.stats });
  },
};
