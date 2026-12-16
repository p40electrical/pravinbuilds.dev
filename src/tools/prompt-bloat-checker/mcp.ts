import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import { checkInputBytes, ok, readArguments, readString } from "../../lib/mcp-contract.ts";
import { analyzePromptBloat, type PromptBloatAnalysis } from "./logic.ts";

const MAX_INPUT_BYTES = 131_072;

export const toolDefinition: McpToolDefinition<PromptBloatAnalysis> = {
  name: "prompt_bloat_checker",
  slug: "prompt-bloat-checker",
  description:
    "Audit a .cursorrules, AGENTS.md, CLAUDE.md, or system prompt for token bloat. Estimates token cost, finds duplicate and conflicting rules, flags filler phrases, and suggests trimmable rules. Input is capped at 128 KB.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      input: {
        type: "string",
        description:
          "Full text of a rules file (.cursorrules, AGENTS.md, CLAUDE.md, .mdc rule) or agent system prompt.",
      },
    },
    required: ["input"],
    additionalProperties: false,
  },
  annotations: {
    title: "Audit prompt for token bloat",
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
      return {
        ok: false,
        error: '"input" must contain a rules file or system prompt.',
        field: "input",
      };
    }

    const tooLarge = checkInputBytes(text.value, MAX_INPUT_BYTES, "input");
    if (tooLarge) return tooLarge;

    const analysis = analyzePromptBloat(text.value);

    return ok(analysis, {
      estimatedTokens: analysis.summary.estimatedTokens,
      rules: analysis.summary.ruleCount,
      findings: analysis.findings.length,
      potentialSavingsTokens: analysis.summary.potentialSavingsTokens,
      bloatIndex: analysis.summary.bloatIndex,
    });
  },
};
