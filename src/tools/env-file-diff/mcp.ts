import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import {
  checkCombinedInputBytes,
  fail,
  ok,
  readArguments,
  readString,
  readStringArray,
} from "../../lib/mcp-contract.ts";
import { buildTextReport, diffEnvFiles } from "./logic.ts";

const MAX_INPUT_BYTES = 131_072;

export const toolDefinition: McpToolDefinition<string> = {
  name: "env_file_diff",
  slug: "env-file-diff",
  description:
    "Compare two .env files for deployment parity. Reports keys missing from the target, blank target values, placeholder values, duplicate keys, and differing values with line numbers. Values are never included in the report.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      reference: {
        type: "string",
        description:
          "Reference .env content, such as production secrets or .env.example, whose keys must exist in the target.",
      },
      target: {
        type: "string",
        description: "Target .env content, such as the file used for the next deploy.",
      },
      ignoreKeys: {
        type: "array",
        items: { type: "string" },
        description: "Optional key names or * globs to skip on both sides.",
      },
    },
    required: ["reference", "target"],
    additionalProperties: false,
  },
  annotations: {
    title: "Compare .env Files for Missing Keys",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const args = readArguments(input);
    if (!args.ok) return args;

    const reference = readString(args.args, "reference", { required: true });
    if (!reference.ok) return reference;
    const target = readString(args.args, "target", { required: true });
    if (!target.ok) return target;
    const ignoreKeys = readStringArray(args.args, "ignoreKeys", {
      defaultValue: [],
      maxItems: 100,
      maxLength: 200,
    });
    if (!ignoreKeys.ok) return ignoreKeys;

    const tooLarge = checkCombinedInputBytes(
      [
        { field: "reference", value: reference.value },
        { field: "target", value: target.value },
      ],
      MAX_INPUT_BYTES,
    );
    if (tooLarge) return tooLarge;

    const result = diffEnvFiles(reference.value, target.value, {
      ignoreKeys: ignoreKeys.value,
    });
    if (!result.ok) {
      return fail(result.error, {
        line: result.line,
        column: result.column,
      });
    }

    return ok(
      JSON.stringify(
        {
          summary: result.summary,
          missing: result.missing,
          extra: result.extra,
          blank: result.blank,
          placeholders: result.placeholders,
          valueChanges: result.valueChanges,
          duplicates: result.duplicates,
          report: buildTextReport(result),
        },
        null,
        2,
      ),
      {
        ready: result.summary.ready,
        missing: result.summary.missing,
        blank: result.summary.blank,
        placeholder: result.summary.placeholder,
        extra: result.summary.extra,
        duplicates: result.summary.duplicates,
      },
    );
  },
};
