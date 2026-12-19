import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import { checkInputBytes, ok, readArguments, readString } from "../../lib/mcp-contract.ts";
import { buildScanReport, type ScanSuccess, scanHtml } from "./logic.ts";

const MAX_INPUT_BYTES = 131_072;

export interface PromptInjectionMcpData {
  verdict: ScanSuccess["summary"]["verdict"];
  riskScore: number;
  headline: string;
  summary: ScanSuccess["summary"];
  findings: ScanSuccess["findings"];
  notes: string[];
  report?: string;
}

export const toolDefinition: McpToolDefinition<PromptInjectionMcpData> = {
  name: "prompt_injection_highlighter",
  slug: "prompt-injection-highlighter",
  description:
    "Scan pasted page HTML for hidden prompt injection aimed at AI agents. Flags display:none, sr-only, zero-size, off-screen, transparent, hidden-attribute, template, comment, meta, and data-* blocks with line, column, selector, matched signals, and a risk verdict. Input is capped at 128 KB.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      input: {
        type: "string",
        description:
          "Page HTML source (View Source or DevTools Copy outerHTML) to scan for hidden agent-directed instructions.",
      },
      includeReport: {
        type: "boolean",
        default: false,
        description:
          "When true, include the pretty-printed JSON report string in data.report. The browser UI always shows this report.",
      },
    },
    required: ["input"],
    additionalProperties: false,
  },
  annotations: {
    title: "Scan HTML for hidden prompt injection",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const args = readArguments(input);
    if (!args.ok) return args;

    const html = readString(args.args, "input", { required: true });
    if (!html.ok) return html;

    const includeReportRaw = args.args.includeReport;
    if (includeReportRaw !== undefined && includeReportRaw !== null) {
      if (typeof includeReportRaw !== "boolean") {
        return {
          ok: false,
          error: '"includeReport" must be a boolean.',
          field: "includeReport",
        };
      }
    }
    const includeReport = includeReportRaw === true;

    const tooLarge = checkInputBytes(html.value, MAX_INPUT_BYTES, "input");
    if (tooLarge) return tooLarge;

    const result = scanHtml(html.value);
    if (!result.ok) {
      return {
        ok: false,
        error: result.error,
        field: "input",
        line: result.line,
        column: result.column,
      };
    }

    const data: PromptInjectionMcpData = {
      verdict: result.summary.verdict,
      riskScore: result.summary.riskScore,
      headline: result.headline,
      summary: result.summary,
      findings: result.findings,
      notes: result.notes,
    };
    if (includeReport) data.report = buildScanReport(result);

    return ok(data, {
      verdict: result.summary.verdict,
      riskScore: result.summary.riskScore,
      findings: result.summary.findings,
      critical: result.summary.critical,
      high: result.summary.high,
      medium: result.summary.medium,
      low: result.summary.low,
      hiddenElements: result.summary.hiddenElements,
      comments: result.summary.comments,
    });
  },
};
