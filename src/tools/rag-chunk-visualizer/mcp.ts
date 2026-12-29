import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import {
  checkInputBytes,
  fail,
  ok,
  readArguments,
  readBoolean,
  readEnum,
  readInteger,
  readString,
} from "../../lib/mcp-contract.ts";
import {
  type ChunkingSuccess,
  type ChunkStrategy,
  chunkDocument,
  DEFAULT_CHUNK_SIZE,
  DEFAULT_OVERLAP_TOKENS,
  MAX_CHUNK_SIZE,
  MAX_OVERLAP_TOKENS,
  MIN_CHUNK_SIZE,
  STRATEGIES,
} from "./logic.ts";

const MAX_INPUT_BYTES = 131_072;

export const toolDefinition: McpToolDefinition<ChunkingSuccess> = {
  name: "rag_chunk_visualizer",
  slug: "rag-chunk-visualizer",
  description:
    "Split Markdown or plain text into token-sized chunks with configurable overlap and boundary diagnostics. Supports fixed windows, sentence-aware packing, and Markdown-heading sections, returning chunk text, indexText, token/char ranges, overlap counts, warnings, and stats. Input is capped at 128 KB and token counts use a local heuristic tokenizer.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      text: {
        type: "string",
        description:
          "Markdown or plain-text document to split. Max 128 KB (and 100,000 characters).",
      },
      chunkSize: {
        type: "integer",
        description: "Target chunk size in estimated tokens.",
        minimum: MIN_CHUNK_SIZE,
        maximum: MAX_CHUNK_SIZE,
        default: DEFAULT_CHUNK_SIZE,
      },
      overlapTokens: {
        type: "integer",
        description: "Tokens shared with the previous chunk; must be smaller than chunkSize.",
        minimum: 0,
        maximum: MAX_OVERLAP_TOKENS,
        default: DEFAULT_OVERLAP_TOKENS,
      },
      strategy: {
        type: "string",
        enum: [...STRATEGIES],
        description:
          "Chunking strategy: fixed token windows, sentence-aware packing, or markdown heading sections.",
        default: "fixed",
      },
      prefixHeadings: {
        type: "boolean",
        description:
          "For markdown strategy, prepend the heading path to indexText before embedding.",
        default: true,
      },
    },
    required: ["text"],
    additionalProperties: false,
  },
  annotations: {
    title: "Split text into RAG chunks with overlap preview",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const args = readArguments(input);
    if (!args.ok) return args;

    const text = readString(args.args, "text", { required: true });
    if (!text.ok) return text;
    if (!text.value.trim()) {
      return fail('"text" must contain a document to chunk.', { field: "text" });
    }
    const tooLarge = checkInputBytes(text.value, MAX_INPUT_BYTES, "text");
    if (tooLarge) return tooLarge;

    const chunkSize = readInteger(args.args, "chunkSize", {
      defaultValue: DEFAULT_CHUNK_SIZE,
      min: MIN_CHUNK_SIZE,
      max: MAX_CHUNK_SIZE,
    });
    if (!chunkSize.ok) return chunkSize;

    const overlapTokens = readInteger(args.args, "overlapTokens", {
      defaultValue: DEFAULT_OVERLAP_TOKENS,
      min: 0,
      max: MAX_OVERLAP_TOKENS,
    });
    if (!overlapTokens.ok) return overlapTokens;

    const strategy = readEnum<ChunkStrategy>(args.args, "strategy", STRATEGIES, "fixed");
    if (!strategy.ok) return strategy;

    const prefixHeadings = readBoolean(args.args, "prefixHeadings", true);
    if (!prefixHeadings.ok) return prefixHeadings;

    const result = chunkDocument({
      text: text.value,
      chunkSize: chunkSize.value,
      overlapTokens: overlapTokens.value,
      strategy: strategy.value,
      prefixHeadings: prefixHeadings.value,
    });
    if (!result.ok) {
      return fail(result.error, {
        field: result.field,
        code: "invalid_input",
      });
    }

    return ok(result, {
      tokenizer: result.tokenizer,
      chunkCount: result.stats.chunkCount,
      totalTokens: result.stats.totalTokens,
      duplicatePercent: result.stats.duplicatePercent,
      cleanBoundaryPercent: result.stats.cleanBoundaryPercent,
      warningCount: result.warnings.length,
    });
  },
};
