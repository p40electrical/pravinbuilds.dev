import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import { checkInputBytes, fail, ok, readArguments, readString } from "../../lib/mcp-contract.ts";
import { auditCiInput } from "./logic.ts";

const MAX_INPUT_BYTES = 131_072;

export const toolDefinition: McpToolDefinition<string> = {
  name: "ci_log_exfil_auditor",
  slug: "ci-log-exfil-auditor",
  description:
    "Audit GitHub Actions workflows, shell/Python scripts, and CI logs for base64+gzip secret exfiltration, custom log-redactor bypasses, risky workflow patterns, unmasked secrets, and known bex-co/bex indicators. Returns JSON findings with line and column positions.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      content: {
        type: "string",
        description:
          "Workflow YAML, shell or Python script, CI log text, or a mix of them to audit.",
      },
    },
    required: ["content"],
    additionalProperties: false,
  },
  annotations: {
    title: "CI Log Exfiltration Auditor",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const args = readArguments(input);
    if (!args.ok) return args;

    const content = readString(args.args, "content", { required: true });
    if (!content.ok) return content;

    const tooLarge = checkInputBytes(content.value, MAX_INPUT_BYTES, "content");
    if (tooLarge) return tooLarge;

    const result = auditCiInput(content.value);
    if (!result.ok) {
      return fail(result.error, { line: result.line, column: result.column, field: "content" });
    }

    const payload = {
      summary: result.stats,
      findings: result.findings,
    };

    return ok(JSON.stringify(payload, null, 2), {
      findings: result.stats.findings,
      critical: result.stats.critical,
      high: result.stats.high,
      medium: result.stats.medium,
      lines: result.stats.lines,
    });
  },
};
