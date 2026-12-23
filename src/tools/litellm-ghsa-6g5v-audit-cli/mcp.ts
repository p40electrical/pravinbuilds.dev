import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import {
  checkCombinedInputBytes,
  fail,
  ok,
  readArguments,
  readString,
} from "../../lib/mcp-contract.ts";
import {
  ADVISORIES,
  type AuditStats,
  type AuditStatus,
  auditLitellmDeployment,
  type Finding,
  MAX_INPUT_BYTES,
  type VersionSummary,
} from "./logic.ts";

export interface LitellmGhsaAuditMcpOutput {
  status: AuditStatus;
  findings: Finding[];
  summary: AuditStats;
  versions: VersionSummary[];
  report: string;
  wafRules: string;
  rotationChecklist: string;
  cliScript: string;
}

export const toolDefinition: McpToolDefinition<LitellmGhsaAuditMcpOutput> = {
  name: "litellm_ghsa_6g5v_audit_cli",
  slug: "litellm-ghsa-6g5v-audit-cli",
  description:
    "Audit LiteLLM deployment files (requirements.txt, pyproject.toml, Dockerfile, compose, config.yaml) for the five 18 December 2026 LiteLLM proxy GHSAs, including the parse_request_body_like_route: false regression trap, and return findings with file and line numbers, Nginx/ALB lowercase Content-Type WAF rules, a key-rotation checklist, and a standalone Python CLI.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      files: {
        type: "string",
        default: "",
        description:
          "Deployment files as text, separated by lines like '### file: requirements.txt' before each file. Supports requirements and constraints files, pyproject.toml, Dockerfiles, compose files, and LiteLLM config YAML.",
      },
    },
    additionalProperties: false,
  },
  annotations: {
    title: "LiteLLM GHSA-6g5v Audit & Mitigation CLI",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const args = readArguments(input);
    if (!args.ok) return args;

    const files = readString(args.args, "files", { defaultValue: "" });
    if (!files.ok) return files;

    const tooLarge = checkCombinedInputBytes(
      [{ field: "files", value: files.value }],
      MAX_INPUT_BYTES,
    );
    if (tooLarge) return tooLarge;

    if (!files.value.trim()) {
      return fail(
        "Provide at least one deployment file with a '### file: <name>' header or set files to requirements.txt, pyproject.toml, Dockerfile, or config.yaml content.",
        { field: "files" },
      );
    }

    const bundle = auditLitellmDeployment(files.value);
    if (!bundle.ok) {
      return fail(bundle.error ?? "Invalid deployment files.", { field: "files" });
    }

    return ok(
      {
        status: bundle.status,
        findings: bundle.findings,
        summary: bundle.stats,
        versions: bundle.versions,
        report: bundle.reportText,
        wafRules: bundle.wafRules,
        rotationChecklist: bundle.rotationChecklist,
        cliScript: bundle.cliScript,
      },
      {
        status: bundle.status.status,
        critical: bundle.stats.critical,
        high: bundle.stats.high,
        medium: bundle.stats.medium,
        findings: bundle.stats.findings,
        advisories: ADVISORIES.length,
      },
    );
  },
};
