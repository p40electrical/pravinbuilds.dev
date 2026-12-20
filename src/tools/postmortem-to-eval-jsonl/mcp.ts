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
import {
  convertPostmortemsToEvalJsonl,
  DEFAULT_OPTIONS,
  EVAL_FORMATS,
  type EvalConverterOptions,
  type EvalConvertResult,
  TASK_MODES,
} from "./logic.ts";

const MAX_INPUT_BYTES = 131_072;

type EvalConvertSuccess = Extract<EvalConvertResult, { ok: true }>;

export const toolDefinition: McpToolDefinition<EvalConvertSuccess> = {
  name: "postmortem_to_eval_jsonl",
  slug: "postmortem-to-eval-jsonl",
  description:
    "Convert single or multi-document incident postmortem Markdown files into structured AI agent eval JSONL cases (canonical, OpenAI Evals, or Promptfoo) with secret/PII redaction and completeness warnings. Input Markdown is capped at 128 KB.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      markdown: {
        type: "string",
        description:
          "Raw incident postmortem Markdown (single document or multiple documents separated by YAML frontmatter or H1 headings).",
      },
      format: {
        type: "string",
        enum: [...EVAL_FORMATS],
        default: DEFAULT_OPTIONS.format,
        description: "Output JSONL schema: canonical, openai, or promptfoo.",
      },
      taskMode: {
        type: "string",
        enum: [...TASK_MODES],
        default: DEFAULT_OPTIONS.taskMode,
        description: "Eval prompt focus: triage, root-cause, or remediation.",
      },
      redactSensitive: {
        type: "boolean",
        default: DEFAULT_OPTIONS.redactSensitive,
        description: "Mask Bearer tokens, common API keys, emails, and IPv4 addresses.",
      },
      includeTimeline: {
        type: "boolean",
        default: DEFAULT_OPTIONS.includeTimeline,
        description: "Include extracted timeline bullets inside the eval prompt input.",
      },
      requireRootCause: {
        type: "boolean",
        default: DEFAULT_OPTIONS.requireRootCause,
        description: "Skip postmortems missing a Root Cause / Diagnosis section.",
      },
    },
    required: ["markdown"],
    additionalProperties: false,
  },
  annotations: {
    title: "Convert incident postmortem Markdown to AI eval JSONL",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const args = readArguments(input);
    if (!args.ok) return args;

    const markdown = readString(args.args, "markdown", { required: true });
    if (!markdown.ok) return markdown;

    const tooLarge = checkInputBytes(markdown.value, MAX_INPUT_BYTES, "markdown");
    if (tooLarge) return tooLarge;

    const format = readEnum(args.args, "format", EVAL_FORMATS, DEFAULT_OPTIONS.format);
    if (!format.ok) return format;

    const taskMode = readEnum(args.args, "taskMode", TASK_MODES, DEFAULT_OPTIONS.taskMode);
    if (!taskMode.ok) return taskMode;

    const redactSensitive = readBoolean(
      args.args,
      "redactSensitive",
      DEFAULT_OPTIONS.redactSensitive,
    );
    if (!redactSensitive.ok) return redactSensitive;

    const includeTimeline = readBoolean(
      args.args,
      "includeTimeline",
      DEFAULT_OPTIONS.includeTimeline,
    );
    if (!includeTimeline.ok) return includeTimeline;

    const requireRootCause = readBoolean(
      args.args,
      "requireRootCause",
      DEFAULT_OPTIONS.requireRootCause,
    );
    if (!requireRootCause.ok) return requireRootCause;

    const options: EvalConverterOptions = {
      format: format.value,
      taskMode: taskMode.value,
      redactSensitive: redactSensitive.value,
      includeTimeline: includeTimeline.value,
      requireRootCause: requireRootCause.value,
    };

    const result = convertPostmortemsToEvalJsonl(markdown.value, options);
    if (!result.ok) {
      return fail(result.error, {
        field: "markdown",
        line: result.line,
        column: result.column,
      });
    }

    return ok(result, {
      cases: result.stats.caseCount,
      skipped: result.stats.skippedCount,
      warnings: result.stats.warningCount,
      redactions: result.stats.redactionCount,
    });
  },
};
