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
import { formatFinetuneJsonl, type InputFormat, type OutputFormat } from "./logic.ts";

const MAX_INPUT_BYTES = 131_072;
const INPUT_FORMATS = ["auto", "csv", "json-array", "jsonl"] as const;
const OUTPUT_FORMATS = ["openai-chat", "vertex-gemini", "openai-prompt-completion"] as const;

interface FinetuneOutput {
  jsonl: string;
  stats: ReturnType<typeof formatFinetuneJsonl>["stats"];
  issues: Extract<ReturnType<typeof formatFinetuneJsonl>, { ok: true }>["issues"];
}

export const toolDefinition: McpToolDefinition<FinetuneOutput> = {
  name: "jsonl_finetune_formatter",
  slug: "jsonl-finetune-formatter",
  description:
    "Convert CSV, JSON, or JSONL conversations into valid OpenAI chat, Vertex AI Gemini, or prompt-completion fine-tuning JSONL. Validates roles, final assistant turns, and Vertex alternation with line-level errors. Input is capped at 128 KB.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      input: {
        type: "string",
        description:
          "Dataset text: CSV/TSV with conversation columns, a JSON array of examples, or existing JSONL.",
      },
      inputFormat: {
        type: "string",
        enum: [...INPUT_FORMATS],
        default: "auto",
        description: "Input format. auto detects CSV, JSON array, or JSONL.",
      },
      outputFormat: {
        type: "string",
        enum: [...OUTPUT_FORMATS],
        default: "openai-chat",
        description:
          "Target fine-tuning JSONL schema: OpenAI chat messages, Vertex AI Gemini contents, or prompt-completion.",
      },
      trimWhitespace: { type: "boolean", default: true },
      dropEmptyTurns: { type: "boolean", default: false },
      skipInvalid: { type: "boolean", default: false },
      dedupe: { type: "boolean", default: false },
    },
    required: ["input"],
    additionalProperties: false,
  },
  annotations: {
    title: "Format fine-tuning dataset as JSONL",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const args = readArguments(input);
    if (!args.ok) return args;

    const text = readString(args.args, "input", { required: true });
    if (!text.ok) return text;
    if (!text.value.trim()) {
      return fail('"input" must contain a CSV, JSON, or JSONL conversation dataset.', {
        field: "input",
      });
    }

    const tooLarge = checkInputBytes(text.value, MAX_INPUT_BYTES, "input");
    if (tooLarge) return tooLarge;

    const inputFormat = readEnum<InputFormat>(args.args, "inputFormat", INPUT_FORMATS, "auto");
    if (!inputFormat.ok) return inputFormat;
    const outputFormat = readEnum<OutputFormat>(
      args.args,
      "outputFormat",
      OUTPUT_FORMATS,
      "openai-chat",
    );
    if (!outputFormat.ok) return outputFormat;
    const trimWhitespace = readBoolean(args.args, "trimWhitespace", true);
    if (!trimWhitespace.ok) return trimWhitespace;
    const dropEmptyTurns = readBoolean(args.args, "dropEmptyTurns", false);
    if (!dropEmptyTurns.ok) return dropEmptyTurns;
    const skipInvalid = readBoolean(args.args, "skipInvalid", false);
    if (!skipInvalid.ok) return skipInvalid;
    const dedupe = readBoolean(args.args, "dedupe", false);
    if (!dedupe.ok) return dedupe;

    const result = formatFinetuneJsonl(text.value, {
      inputFormat: inputFormat.value,
      outputFormat: outputFormat.value,
      trimWhitespace: trimWhitespace.value,
      dropEmptyTurns: dropEmptyTurns.value,
      skipInvalid: skipInvalid.value,
      dedupe: dedupe.value,
    });

    if (!result.ok) {
      const firstError = result.issues.find((issue) => issue.severity === "error");
      return fail(result.error, {
        code: "invalid_dataset",
        ...(firstError?.line !== undefined ? { line: firstError.line } : {}),
        ...(firstError?.column !== undefined ? { column: firstError.column } : {}),
      });
    }

    return ok(
      { jsonl: result.jsonl, stats: result.stats, issues: result.issues },
      {
        outputExamples: result.stats.outputExamples,
        skippedExamples: result.stats.skippedExamples,
        messages: result.stats.messages,
        estimatedTokens: result.stats.estimatedTokens,
        outputBytes: result.stats.outputBytes,
      },
    );
  },
};
