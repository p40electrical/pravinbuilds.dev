import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import {
  checkCombinedInputBytes,
  fail,
  ok,
  readArguments,
  readBoolean,
  readEnum,
  readInteger,
  readString,
  readStringArray,
} from "../../lib/mcp-contract.ts";
import { DEFAULT_DIFF_OPTIONS, type DiffResult, diffJson, parseJsonDocument } from "./logic.ts";

const MAX_INPUT_BYTES = 131_072;

export const toolDefinition: McpToolDefinition<DiffResult> = {
  name: "json_api_diff_ignore_keys",
  slug: "json-api-diff-ignore-keys",
  description:
    "Diff two JSON documents while ignoring selected keys or globs. Returns added, removed, changed, and type-changed paths plus array alignment warnings.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      before: {
        type: "string",
        description: "Baseline JSON document as JSON text.",
      },
      after: {
        type: "string",
        description: "Comparison JSON document as JSON text.",
      },
      ignoreKeys: {
        type: "array",
        items: { type: "string" },
        default: DEFAULT_DIFF_OPTIONS.ignoreKeys,
        maxItems: 200,
        description:
          "Property names or * globs to skip at any depth. Pass an empty array to compare every key.",
      },
      arrayMode: {
        type: "string",
        enum: ["key", "index", "unordered"],
        default: DEFAULT_DIFF_OPTIONS.arrayMode,
        description: "Align arrays by key, by index, or without ordering.",
      },
      arrayKey: {
        type: "string",
        default: DEFAULT_DIFF_OPTIONS.arrayKey,
        maxLength: 200,
        description: "Dot path to the scalar key used when arrayMode is key.",
      },
      caseInsensitiveKeys: {
        type: "boolean",
        default: DEFAULT_DIFF_OPTIONS.caseInsensitiveKeys,
        description: "Match ignored keys without regard to case.",
      },
      maxChanges: {
        type: "integer",
        default: DEFAULT_DIFF_OPTIONS.maxChanges,
        minimum: 1,
        maximum: 50_000,
        description: "Safety cap on the number of reported changes.",
      },
    },
    required: ["before", "after"],
    additionalProperties: false,
  },
  annotations: {
    title: "Diff JSON API Responses",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const args = readArguments(input);
    if (!args.ok) return args;

    const before = readString(args.args, "before", { required: true });
    if (!before.ok) return before;

    const after = readString(args.args, "after", { required: true });
    if (!after.ok) return after;

    const tooLarge = checkCombinedInputBytes(
      [
        { field: "before", value: before.value },
        { field: "after", value: after.value },
      ],
      MAX_INPUT_BYTES,
    );
    if (tooLarge) return tooLarge;

    const ignoreKeys = readStringArray(args.args, "ignoreKeys", {
      defaultValue: DEFAULT_DIFF_OPTIONS.ignoreKeys,
      maxItems: 200,
      maxLength: 200,
    });
    if (!ignoreKeys.ok) return ignoreKeys;

    const arrayMode = readEnum(
      args.args,
      "arrayMode",
      ["key", "index", "unordered"] as const,
      DEFAULT_DIFF_OPTIONS.arrayMode,
    );
    if (!arrayMode.ok) return arrayMode;

    const arrayKey = readString(args.args, "arrayKey", {
      defaultValue: DEFAULT_DIFF_OPTIONS.arrayKey,
      maxLength: 200,
    });
    if (!arrayKey.ok) return arrayKey;

    const caseInsensitiveKeys = readBoolean(
      args.args,
      "caseInsensitiveKeys",
      DEFAULT_DIFF_OPTIONS.caseInsensitiveKeys,
    );
    if (!caseInsensitiveKeys.ok) return caseInsensitiveKeys;

    const maxChanges = readInteger(args.args, "maxChanges", {
      defaultValue: DEFAULT_DIFF_OPTIONS.maxChanges,
      min: 1,
      max: 50_000,
    });
    if (!maxChanges.ok) return maxChanges;

    const beforeParsed = parseJsonDocument(before.value, "before");
    if (!beforeParsed.ok) {
      return fail(`${beforeParsed.label}: ${beforeParsed.message}`, {
        line: beforeParsed.line ?? undefined,
        column: beforeParsed.column ?? undefined,
        field: "before",
      });
    }

    const afterParsed = parseJsonDocument(after.value, "after");
    if (!afterParsed.ok) {
      return fail(`${afterParsed.label}: ${afterParsed.message}`, {
        line: afterParsed.line ?? undefined,
        column: afterParsed.column ?? undefined,
        field: "after",
      });
    }

    const result = diffJson(beforeParsed.value, afterParsed.value, {
      ignoreKeys: ignoreKeys.value,
      arrayMode: arrayMode.value,
      arrayKey: arrayKey.value,
      caseInsensitiveKeys: caseInsensitiveKeys.value,
      maxChanges: maxChanges.value,
    });
    return ok(result, { ...result.stats });
  },
};
