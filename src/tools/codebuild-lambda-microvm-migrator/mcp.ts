import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import {
  checkCombinedInputBytes,
  fail,
  ok,
  readArguments,
  readString,
} from "../../lib/mcp-contract.ts";
import { analyzeCodeBuildConfig, COMPUTE_TYPES, SUPPORTED_RUNTIME_TAGS } from "./logic.ts";

const MAX_INPUT_BYTES = 131_072;

export const toolDefinition: McpToolDefinition<string> = {
  name: "codebuild_lambda_microvm_migrator",
  slug: "codebuild-lambda-microvm-migrator",
  description:
    "Validate an AWS CodeBuild project JSON, CloudFormation template (JSON or YAML), or Terraform aws_codebuild_project config against all 10 ARM_LAMBDA_MICROVM rejection rules, then return a readiness report, migrated create-project JSON, and BUILD_MICROVM_* create-project CLI command. Maximum 131,072 input bytes.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      config: {
        type: "string",
        description:
          "CodeBuild project JSON, BatchGetProjects JSON, CloudFormation template (JSON or YAML) with AWS::CodeBuild::Project, or Terraform HCL aws_codebuild_project resource. Maximum 131,072 bytes in total input.",
      },
      projectName: {
        type: "string",
        description:
          "Optional project name override. Applied only when the config contains a single project.",
      },
      computeType: {
        type: "string",
        enum: ["auto", ...COMPUTE_TYPES],
        description:
          "Target BUILD_MICROVM_* compute type. auto keeps an existing MicroVM tier or selects BUILD_MICROVM_BASE_2GB.",
        default: "auto",
      },
      runtimeTag: {
        type: "string",
        enum: ["auto", ...SUPPORTED_RUNTIME_TAGS],
        description:
          "Target Lambda MicroVM runtime image tag. auto keeps a valid existing tag or selects python3.14.",
        default: "auto",
      },
      region: {
        type: "string",
        description:
          "Optional AWS Region for the CLI command. Unsupported Regions are reported as a warning.",
      },
    },
    required: ["config"],
    additionalProperties: false,
  },
  annotations: {
    title: "AWS CodeBuild Lambda MicroVM Migrator",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const args = readArguments(input);
    if (!args.ok) return args;

    const config = readString(args.args, "config", { required: true });
    if (!config.ok) return config;
    const projectName = readString(args.args, "projectName", { maxLength: 200 });
    if (!projectName.ok) return projectName;
    const computeType = readString(args.args, "computeType");
    if (!computeType.ok) return computeType;
    const runtimeTag = readString(args.args, "runtimeTag");
    if (!runtimeTag.ok) return runtimeTag;
    const region = readString(args.args, "region", { maxLength: 64 });
    if (!region.ok) return region;

    const tooLarge = checkCombinedInputBytes(
      [
        { field: "config", value: config.value },
        { field: "projectName", value: projectName.value },
        { field: "computeType", value: computeType.value },
        { field: "runtimeTag", value: runtimeTag.value },
        { field: "region", value: region.value },
      ],
      MAX_INPUT_BYTES,
    );
    if (tooLarge) return tooLarge;

    const result = analyzeCodeBuildConfig({
      config: config.value,
      projectName: projectName.value,
      computeType: computeType.value,
      runtimeTag: runtimeTag.value,
      region: region.value,
    });
    if (!result.ok) return fail(result.error, { line: result.line, column: result.column });

    const payload = {
      formatSummary: result.formatSummary,
      stats: result.stats,
      reportText: result.reportText,
      migratedJsonText: result.migratedJsonText,
      cliText: result.cliText,
      projects: result.projects.map((project) => ({
        name: project.name,
        label: project.label,
        format: project.format,
        verdict: project.verdict,
        failedRules: project.failedRules,
        passedRules: project.passedRules,
        computeType: project.computeType,
        runtimeTag: project.runtimeTag,
        fileName: project.fileName,
        checks: project.checks,
        warnings: project.warnings,
        changes: project.changes,
        placeholders: project.placeholders,
        cliCommand: project.cliCommand,
      })),
    };

    return ok(JSON.stringify(payload, null, 2), {
      projects: result.stats.projects,
      blocked: result.stats.blocked,
      ready: result.stats.ready,
      rulesFailed: result.stats.rulesFailed,
      rulesPassed: result.stats.rulesPassed,
      warnings: result.stats.warnings,
    });
  },
};
