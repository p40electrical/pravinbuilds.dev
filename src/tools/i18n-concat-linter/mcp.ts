import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import { checkInputBytes, fail, ok, readArguments, readString } from "../../lib/mcp-contract.ts";
import { lintI18nSource } from "./logic.ts";

const MAX_INPUT_BYTES = 131_072;

export const toolDefinition: McpToolDefinition<string> = {
  name: "i18n_concat_linter",
  slug: "i18n-concat-linter",
  description:
    "Lint React, JSX, or TSX source for concatenated i18n translation strings: t()/i18n.t() plus operators, mixed template literals, split JSX and <Trans> siblings, <Trans> concatenation, and dynamic translation keys. Returns JSON diagnostics with line and column positions.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      source: {
        type: "string",
        description: "React, JSX, TSX, JavaScript, or TypeScript source code to scan.",
      },
    },
    required: ["source"],
    additionalProperties: false,
  },
  annotations: {
    title: "React i18n Concatenation Linter",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const args = readArguments(input);
    if (!args.ok) return args;

    const source = readString(args.args, "source", { required: true });
    if (!source.ok) return source;

    const tooLarge = checkInputBytes(source.value, MAX_INPUT_BYTES, "source");
    if (tooLarge) return tooLarge;

    const result = lintI18nSource(source.value);
    if (!result.ok) {
      return fail(result.error, { line: result.line, column: result.column, field: "source" });
    }

    const payload = {
      summary: result.stats,
      diagnostics: result.findings,
    };

    return ok(JSON.stringify(payload, null, 2), {
      findings: result.stats.findings,
      translationCalls: result.stats.translationCalls,
      transComponents: result.stats.transComponents,
      lines: result.stats.lines,
    });
  },
};
