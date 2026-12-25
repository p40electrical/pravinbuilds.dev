import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import {
  checkCombinedInputBytes,
  fail,
  ok,
  readArguments,
  readString,
} from "../../lib/mcp-contract.ts";
import { auditFastS3Migration, MAX_BUNDLE_CHARS } from "./logic.ts";

const MAX_INPUT_BYTES = 131_072;

export const toolDefinition: McpToolDefinition<string> = {
  name: "fast_s3_aws_sdk_migration_checker",
  slug: "fast-s3-aws-sdk-migration-checker",
  description:
    "Audit a repository bundle (package.json, tsconfig.json, .nvmrc, Dockerfile, CI workflow, and S3 source files) for @platformatic/fast-s3 migration readiness. Checks Node >=22.19 declarations, ESM readiness, middlewareStack usage, unsupported @aws-sdk packages, aws-chunked checksum traps on S3-compatible endpoints (requestChecksumCalculation: WHEN_REQUIRED), and stream-bodied PutObject/UploadPart calls with file and line numbers. Returns findings, an S3Client rewrite diff preview, a migration checklist, and stats.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      repoBundle: {
        type: "string",
        description:
          "Concatenated repository files separated by header lines such as === package.json ===, --- file: src/s3.ts ---, or // file: src/s3.ts. Maximum 120,000 characters.",
      },
      nodeVersion: {
        type: "string",
        description:
          "Optional runtime Node.js version or range (for example 22.19.0 or >=22.19) to check in addition to declarations found in the bundle.",
      },
    },
    required: ["repoBundle"],
    additionalProperties: false,
  },
  annotations: {
    title: "fast-s3 AWS SDK Migration Checker",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const args = readArguments(input);
    if (!args.ok) return args;

    const repoBundle = readString(args.args, "repoBundle", {
      required: true,
      maxLength: MAX_BUNDLE_CHARS,
    });
    if (!repoBundle.ok) return repoBundle;
    const nodeVersion = readString(args.args, "nodeVersion", { maxLength: 64 });
    if (!nodeVersion.ok) return nodeVersion;

    const tooLarge = checkCombinedInputBytes(
      [
        { field: "repoBundle", value: repoBundle.value },
        { field: "nodeVersion", value: nodeVersion.value },
      ],
      MAX_INPUT_BYTES,
    );
    if (tooLarge) return tooLarge;

    const result = auditFastS3Migration({
      repoBundle: repoBundle.value,
      nodeVersion: nodeVersion.value,
    });
    if (!result.ok) {
      return fail(result.error, { field: "repoBundle", line: result.line, column: result.column });
    }

    const payload = {
      findings: result.findings,
      files: result.files,
      stats: result.stats,
      reportText: result.reportText,
      diffText: result.diffText,
      checklistText: result.checklistText,
    };
    return ok(JSON.stringify(payload, null, 2), {
      verdict: result.stats.verdict,
      blocked: result.stats.blocked,
      errors: result.stats.errors,
      warnings: result.stats.warnings,
      infos: result.stats.infos,
      passed: result.stats.passed,
      files: result.stats.files,
      s3Clients: result.stats.s3Clients,
      commandCalls: result.stats.commandCalls,
      diffFiles: result.stats.diffFiles,
    });
  },
};
