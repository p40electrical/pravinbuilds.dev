import { describe, expect, it } from "vitest";
import {
  type AnalyzeSuccess,
  analyzeCodeBuildConfig,
  COMPUTE_TYPES,
  imageTagOf,
  isComputeTier,
  isRuntimeTag,
  MAX_CONFIG_CHARS,
  MICROVM_COMPUTE_TIERS,
  MICROVM_IMAGE_PREFIX,
  RULE_COUNT,
  SAMPLE_CONFIG,
  SUPPORTED_RUNTIME_TAGS,
} from "./logic";

const TERRAFORM_CONFIG = `resource "aws_codebuild_project" "checkout_api" {
  name         = "checkout-api"
  description  = "Builds and tests the checkout API"
  service_role = aws_iam_role.codebuild.arn
  build_timeout = 720

  environment {
    compute_type                = "BUILD_GENERAL1_MEDIUM"
    image                       = "aws/codebuild/amazonlinux-x86_64-standard:5.0"
    type                        = "LINUX_CONTAINER"
    privileged_mode             = true
    host_kernel                 = "LINUX_KERNEL_4"
    image_pull_credentials_type = "CODEBUILD"

    environment_variable {
      name  = "NODE_ENV"
      value = "test"
    }
  }

  cache {
    type  = "LOCAL"
    modes = ["LOCAL_SOURCE_CACHE"]
  }

  vpc_config {
    vpc_id             = "vpc-0123456789"
    subnets            = ["subnet-1", "subnet-2"]
    security_group_ids = ["sg-1"]
  }

  file_system_locations {
    identifier  = "efs-cache"
    location    = "fs-123.efs.us-east-1.amazonaws.com:/cache"
    mount_point = "/mnt/cache"
    type        = "EFS"
  }

  build_batch_config {
    service_role = aws_iam_role.batch.arn
    restrictions {
      maximum_builds_allowed = 10
    }
  }

  source {
    type      = "GITHUB"
    location  = "https://github.com/acme/checkout-api"
    buildspec = <<EOF
version: 0.2
phases:
  build:
    commands:
      - echo "building on $(uname -m)"
EOF
  }

  artifacts {
    type = "NO_ARTIFACTS"
  }
}
`;

const CLOUDFORMATION_YAML = `AWSTemplateFormatVersion: "2010-09-09"
Description: Checkout build project
Resources:
  CheckoutProject:
    Type: AWS::CodeBuild::Project
    Properties:
      Name: checkout-api
      ServiceRole: !GetAtt CodeBuildRole.Arn
      TimeoutInMinutes: 90
      Environment:
        Type: ARM_LAMBDA_MICROVM
        ComputeType: BUILD_MICROVM_BASE_2GB
        Image: aws/codebuild/amazonlinux-aarch64-lambda-microvm-standard:python3.14
        PrivilegedMode: true
        EnvironmentVariables:
          - Name: NODE_ENV
            Value: test
      Source:
        Type: GITHUB
        Location: https://github.com/acme/checkout-api
      Artifacts:
        Type: NO_ARTIFACTS
      Cache:
        Type: NO_CACHE
`;

const CLOUDFORMATION_JSON = JSON.stringify(
  {
    AWSTemplateFormatVersion: "2010-09-09",
    Resources: {
      CheckoutProject: {
        Type: "AWS::CodeBuild::Project",
        Properties: {
          Name: "checkout-api",
          ServiceRole: { "Fn::GetAtt": ["CodeBuildRole", "Arn"] },
          TimeoutInMinutes: 600,
          Environment: {
            Type: "ARM_LAMBDA_MICROVM",
            ComputeType: "BUILD_MICROVM_BASE_2GB",
            Image: `${MICROVM_IMAGE_PREFIX}python3.13`,
          },
          Source: { Type: "GITHUB", Location: "https://github.com/acme/checkout-api" },
          Artifacts: { Type: "NO_ARTIFACTS" },
          Cache: { Type: "LOCAL" },
          VpcConfig: { VpcId: "vpc-1", Subnets: ["subnet-1"], SecurityGroupIds: ["sg-1"] },
          BuildBatchConfig: { ServiceRole: "arn:aws:iam::111122223333:role/batch" },
        },
      },
    },
  },
  null,
  2,
);

function ruleStatus(result: AnalyzeSuccess, index: number): string[] {
  return result.projects.map((project) => project.checks[index].status);
}

function failedRuleNumbers(result: AnalyzeSuccess): number[] {
  return result.projects[0].checks
    .filter((check) => check.status === "fail")
    .map((check) => check.number);
}

describe("CodeBuild Lambda MicroVM rules", () => {
  it("flags all 10 hard rejection rules in the sample JSON and migrates every field", () => {
    const result = analyzeCodeBuildConfig({ config: SAMPLE_CONFIG });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.formatSummary).toBe("CodeBuild project JSON");
    expect(result.projects).toHaveLength(1);
    expect(result.stats.rulesFailed).toBe(10);
    expect(result.stats.blocked).toBe(1);
    expect(failedRuleNumbers(result)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(result.projects[0].checks).toHaveLength(RULE_COUNT);
    expect(result.projects[0].checks.every((check) => check.status === "fail")).toBe(true);
    expect(result.reportText).toContain("Verdict: BLOCKED");
    expect(result.reportText).toContain("[FAIL] 1. ARM architecture only (ARM_LAMBDA_MICROVM)");

    const payload = result.projects[0].migratedPayload as {
      name: string;
      environment: Record<string, unknown>;
      timeoutInMinutes: number;
      serviceRole: string;
    };
    expect(payload.name).toBe("checkout-api");
    expect(payload.environment.type).toBe("ARM_LAMBDA_MICROVM");
    expect(payload.environment.computeType).toBe("BUILD_MICROVM_BASE_2GB");
    expect(payload.environment.image).toBe(`${MICROVM_IMAGE_PREFIX}python3.14`);
    expect(payload.environment.imagePullCredentialsType).toBe("CODEBUILD");
    expect(payload.environment.privilegedMode).toBe(true);
    expect(payload.environment.registryCredential).toBeUndefined();
    expect(payload.environment.dockerServer).toBeUndefined();
    expect(payload.environment.hostKernel).toBeUndefined();
    expect(payload.environment.environmentVariables).toEqual([
      { name: "NODE_ENV", value: "test", type: "PLAINTEXT" },
    ]);
    expect(payload.timeoutInMinutes).toBe(480);
    expect(payload as unknown as Record<string, unknown>).not.toHaveProperty("vpcConfig");
    expect(payload as unknown as Record<string, unknown>).not.toHaveProperty("fileSystemLocations");
    expect(payload as unknown as Record<string, unknown>).not.toHaveProperty("buildBatchConfig");
    expect(payload as unknown as Record<string, unknown>).not.toHaveProperty("cache");
    expect(payload as unknown as Record<string, unknown>).not.toHaveProperty("debugSessionEnabled");

    expect(result.cliText).toContain("aws codebuild create-project \\");
    expect(result.cliText).toContain(
      "--environment type=ARM_LAMBDA_MICROVM,computeType=BUILD_MICROVM_BASE_2GB,image=aws/codebuild/amazonlinux-aarch64-lambda-microvm-standard:python3.14,privilegedMode=true",
    );
    expect(result.cliText).toContain("--timeout-in-minutes 480");
    expect(result.cliText).toContain(
      "--service-role arn:aws:iam::111122223333:role/codebuild-checkout-api",
    );
    expect(result.cliText).toContain(
      "aws codebuild start-build --project-name checkout-api --compute-type-override BUILD_MICROVM_BASE_4GB",
    );
    expect(result.reportText).toContain(
      "The original image aws/codebuild/amazonlinux-x86_64-standard:5.0 targets x86_64",
    );
  });

  it("passes an already-migrated project and keeps boundary timeouts of 5 and 480 minutes", () => {
    const base = {
      name: "microvm-ready",
      source: { type: "GITHUB", location: "https://github.com/acme/microvm-ready" },
      artifacts: { type: "NO_ARTIFACTS" },
      environment: {
        type: "ARM_LAMBDA_MICROVM",
        computeType: "BUILD_MICROVM_BASE_4GB",
        image: `${MICROVM_IMAGE_PREFIX}nodejs24`,
        imagePullCredentialsType: "CODEBUILD",
      },
      serviceRole: "arn:aws:iam::111122223333:role/codebuild-ready",
      timeoutInMinutes: 480,
      cache: { type: "S3", location: "acme-codebuild-cache" },
    };
    const ready = analyzeCodeBuildConfig({ config: JSON.stringify(base) });
    expect(ready.ok).toBe(true);
    if (!ready.ok) return;
    expect(ready.projects[0].verdict).toBe("ready");
    expect(ready.stats.rulesPassed).toBe(10);
    expect(ready.projects[0].changes).toEqual([]);
    expect(ready.reportText).toContain("Verdict: READY");

    const minTimeout = analyzeCodeBuildConfig({
      config: JSON.stringify({ ...base, timeoutInMinutes: 5 }),
    });
    expect(minTimeout.ok).toBe(true);
    if (minTimeout.ok) expect(minTimeout.projects[0].checks[1].status).toBe("pass");

    for (const [timeout, status] of [
      [481, "fail"],
      [4, "fail"],
      [0, "fail"],
      [60, "pass"],
    ] as const) {
      const result = analyzeCodeBuildConfig({
        config: JSON.stringify({ ...base, timeoutInMinutes: timeout }),
      });
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.projects[0].checks[1].status, `timeout ${timeout}`).toBe(status);
    }

    const missingTimeout = analyzeCodeBuildConfig({
      config: JSON.stringify({ ...base, timeoutInMinutes: undefined }),
    });
    expect(missingTimeout.ok).toBe(true);
    if (missingTimeout.ok) {
      expect(missingTimeout.projects[0].checks[1].status).toBe("pass");
      expect(missingTimeout.projects[0].timeoutInMinutes).toBe(60);
    }
  });

  it("validates image tags and reports allowed tags in the fix", () => {
    const ready = {
      name: "image-check",
      source: { type: "NO_SOURCE" },
      artifacts: { type: "NO_ARTIFACTS" },
      serviceRole: "arn:aws:iam::111122223333:role/codebuild-ready",
      environment: {
        type: "ARM_LAMBDA_MICROVM",
        computeType: "BUILD_MICROVM_BASE_1GB",
        image: `${MICROVM_IMAGE_PREFIX}python3.13`,
        imagePullCredentialsType: "CODEBUILD",
      },
    };
    const badTag = analyzeCodeBuildConfig({
      config: JSON.stringify({
        ...ready,
        environment: { ...ready.environment, image: `${MICROVM_IMAGE_PREFIX}python3.99` },
      }),
    });
    expect(badTag.ok).toBe(true);
    if (badTag.ok) {
      expect(badTag.projects[0].checks[2].status).toBe("fail");
      expect(badTag.projects[0].checks[2].found).toContain("python3.99");
      expect(badTag.projects[0].checks[2].fix).toContain("supported tags");
    }

    const serviceRolePull = analyzeCodeBuildConfig({
      config: JSON.stringify({
        ...ready,
        environment: { ...ready.environment, imagePullCredentialsType: "SERVICE_ROLE" },
      }),
    });
    expect(serviceRolePull.ok).toBe(true);
    if (serviceRolePull.ok) {
      expect(serviceRolePull.projects[0].checks[2].status).toBe("fail");
      expect(serviceRolePull.projects[0].checks[2].found).toContain("SERVICE_ROLE");
    }

    expect(imageTagOf(`${MICROVM_IMAGE_PREFIX}go1.27`)).toBe("go1.27");
    expect(imageTagOf("137112412989.dkr.ecr.us-east-1.amazonaws.com/repo")).toBeUndefined();
    expect(imageTagOf("repo@sha256:abcdef")).toBeUndefined();
    expect(SUPPORTED_RUNTIME_TAGS).toContain("rust1.99");
    expect(isRuntimeTag("corretto25")).toBe(true);
    expect(isRuntimeTag("python3.99")).toBe(false);
    expect(COMPUTE_TYPES).toEqual([
      "BUILD_MICROVM_BASE_512MB",
      "BUILD_MICROVM_BASE_1GB",
      "BUILD_MICROVM_BASE_2GB",
      "BUILD_MICROVM_BASE_4GB",
      "BUILD_MICROVM_BASE_8GB",
    ]);
    expect(isComputeTier("BUILD_GENERAL1_MEDIUM")).toBe(false);
    expect(MICROVM_COMPUTE_TIERS).toHaveLength(5);
  });

  it("parses Terraform HCL resources, reports line numbers, and keeps unresolved references as placeholders", () => {
    const result = analyzeCodeBuildConfig({
      config: TERRAFORM_CONFIG,
      computeType: "BUILD_MICROVM_BASE_4GB",
      runtimeTag: "nodejs24",
      region: "ap-south-1",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.formatSummary).toBe("Terraform HCL (aws_codebuild_project)");
    expect(result.projects[0].name).toBe("checkout-api");
    expect(result.projects[0].line).toBe(1);
    expect(failedRuleNumbers(result)).toEqual([1, 2, 3, 4, 6, 7, 9]);
    expect(ruleStatus(result, 4)).toEqual(["pass"]);
    expect(ruleStatus(result, 7)).toEqual(["pass"]);
    expect(ruleStatus(result, 9)).toEqual(["pass"]);

    const checks = result.projects[0].checks;
    expect(checks[1].line).toBeGreaterThan(1);
    expect(checks[6].line).toBeGreaterThan(1);
    expect(checks[0].found).toContain("LINUX_CONTAINER");

    const payload = result.projects[0].migratedPayload as {
      environment: Record<string, unknown>;
      timeoutInMinutes: number;
      serviceRole: string;
      source: Record<string, unknown>;
    };
    expect(payload.environment.computeType).toBe("BUILD_MICROVM_BASE_4GB");
    expect(payload.environment.image).toBe(`${MICROVM_IMAGE_PREFIX}nodejs24`);
    expect(payload.timeoutInMinutes).toBe(480);
    expect(payload.serviceRole).toBe("<REPLACE:aws_iam_role.codebuild.arn>");
    expect(String(payload.source.buildspec)).toContain('echo "building on $(uname -m)"');
    expect(result.projects[0].placeholders).toContain("<REPLACE:aws_iam_role.codebuild.arn>");
    expect(result.reportText).toContain("Terraform HCL (aws_codebuild_project)");
    expect(result.reportText).toContain("Unresolved value");
    expect(result.cliText).toContain("--region ap-south-1");
    expect(result.cliText).toContain("--service-role '<REPLACE:aws_iam_role.codebuild.arn>'");
    expect(result.cliText).toContain("computeType=BUILD_MICROVM_BASE_4GB");
    expect(result.cliText).toContain(
      "image=aws/codebuild/amazonlinux-aarch64-lambda-microvm-standard:nodejs24",
    );
  });

  it("parses CloudFormation YAML with tags and allows overrides for name, tier, and runtime", () => {
    const result = analyzeCodeBuildConfig({
      config: CLOUDFORMATION_YAML,
      projectName: "checkout-api-microvm",
      runtimeTag: "python3.15",
      region: "us-east-1",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.formatSummary).toBe("CloudFormation YAML");
    expect(result.projects[0].verdict).toBe("ready");
    expect(result.projects[0].name).toBe("checkout-api-microvm");
    const payload = result.projects[0].migratedPayload as {
      name: string;
      environment: Record<string, unknown>;
      serviceRole: string;
      environmentVariables?: unknown;
      timeoutInMinutes: number;
    };
    expect(payload.name).toBe("checkout-api-microvm");
    expect(payload.environment.image).toBe(`${MICROVM_IMAGE_PREFIX}python3.15`);
    expect(payload.environment.computeType).toBe("BUILD_MICROVM_BASE_2GB");
    expect(payload.serviceRole).toBe("<REPLACE:GetAtt CodeBuildRole.Arn>");
    expect(payload.environment.environmentVariables).toEqual([{ name: "NODE_ENV", value: "test" }]);
    expect(payload.timeoutInMinutes).toBe(90);
    expect(result.cliText).toContain(
      "--environment type=ARM_LAMBDA_MICROVM,computeType=BUILD_MICROVM_BASE_2GB,image=aws/codebuild/amazonlinux-aarch64-lambda-microvm-standard:python3.15,privilegedMode=true",
    );
    expect(result.reportText).toContain(
      "Project 1: checkout-api-microvm (CheckoutProject) — CloudFormation YAML",
    );
  });

  it("parses CloudFormation JSON and flags timeout, VPC, local cache, and batch build", () => {
    const result = analyzeCodeBuildConfig({ config: CLOUDFORMATION_JSON });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.formatSummary).toBe("CloudFormation JSON");
    expect(failedRuleNumbers(result)).toEqual([2, 4, 6, 7]);
    const payload = result.projects[0].migratedPayload as {
      timeoutInMinutes: number;
      serviceRole: string;
      environment: Record<string, unknown>;
    };
    expect(payload.timeoutInMinutes).toBe(480);
    expect(payload.serviceRole).toBe("<REPLACE:GetAtt CodeBuildRole.Arn>");
    expect(payload.environment.image).toBe(`${MICROVM_IMAGE_PREFIX}python3.13`);
    expect(result.cliText).not.toContain("--cache");
  });

  it("processes multiple projects in BatchGetProjects JSON and deduplicates CLI file names", () => {
    const batch = {
      projects: [
        {
          name: "checkout-api",
          source: { type: "GITHUB", location: "https://github.com/acme/checkout-api" },
          artifacts: { type: "NO_ARTIFACTS" },
          serviceRole: "arn:aws:iam::111122223333:role/codebuild",
          environment: {
            type: "LINUX_CONTAINER",
            computeType: "BUILD_GENERAL1_SMALL",
            image: `${MICROVM_IMAGE_PREFIX}python3.14`,
          },
          timeoutInMinutes: 60,
        },
        {
          name: "checkout-api",
          source: { type: "GITHUB", location: "https://github.com/acme/checkout-api-2" },
          artifacts: { type: "NO_ARTIFACTS" },
          serviceRole: "arn:aws:iam::111122223333:role/codebuild",
          environment: {
            type: "ARM_LAMBDA_MICROVM",
            computeType: "BUILD_MICROVM_BASE_2GB",
            image: `${MICROVM_IMAGE_PREFIX}python3.14`,
            imagePullCredentialsType: "CODEBUILD",
          },
          timeoutInMinutes: 60,
        },
      ],
    };
    const result = analyzeCodeBuildConfig({
      config: JSON.stringify(batch),
      projectName: "ignored",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.formatSummary).toBe("BatchGetProjects JSON");
    expect(result.projects).toHaveLength(2);
    expect(result.projects[0].name).toBe("checkout-api");
    expect(result.projects[1].name).toBe("checkout-api");
    expect(result.projects[0].fileName).toBe("checkout-api.json");
    expect(result.projects[1].fileName).toBe("checkout-api-2.json");
    expect(result.projects[0].verdict).toBe("blocked");
    expect(result.projects[1].verdict).toBe("ready");
    expect(result.stats).toMatchObject({ projects: 2, blocked: 1, ready: 1 });
    expect(result.migratedJsonText.trim().startsWith("[")).toBe(true);
    expect(JSON.parse(result.migratedJsonText)).toHaveLength(2);
    expect(result.cliText).toContain("file://checkout-api.json");
    expect(result.cliText).toContain("file://checkout-api-2.json");
  });

  it("adds a Docker warning when an inline buildspec runs Docker without privileged mode", () => {
    const tf = TERRAFORM_CONFIG.replace(
      "privileged_mode             = true",
      "privileged_mode             = false",
    ).replace('echo "building on $(uname -m)"', "docker build -t checkout .");
    const result = analyzeCodeBuildConfig({ config: tf });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.projects[0].warnings.join(" ")).toContain("privilegedMode is not true");
    expect(result.reportText).toContain("Warnings");
  });

  it("warns about unsupported Regions and invalid project names", () => {
    const result = analyzeCodeBuildConfig({
      config: SAMPLE_CONFIG,
      region: "me-south-1",
      projectName: "bad name!",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.projects[0].warnings.join(" ")).toContain(
      'Region "me-south-1" is not one of the 21 Regions',
    );
    expect(result.projects[0].warnings.join(" ")).toContain("does not match the CodeBuild pattern");
    expect(result.cliText).toContain("--region me-south-1");
  });

  it("preserves Unicode text and shell-quotes names with apostrophes and commas", () => {
    const project = {
      name: "checkout-ü",
      description: "构建 — build ✓",
      source: {
        type: "GITHUB",
        location: "https://github.com/acme/weird's repo, main",
      },
      artifacts: { type: "NO_ARTIFACTS" },
      serviceRole: "arn:aws:iam::111122223333:role/codebuild",
      environment: {
        type: "ARM_LAMBDA_MICROVM",
        computeType: "BUILD_MICROVM_BASE_2GB",
        image: `${MICROVM_IMAGE_PREFIX}python3.14`,
        imagePullCredentialsType: "CODEBUILD",
      },
      timeoutInMinutes: 60,
    };
    const result = analyzeCodeBuildConfig({
      config: JSON.stringify(project),
      projectName: "ci's build, v2",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const payload = JSON.parse(result.migratedJsonText) as {
      name: string;
      description: string;
      source: { location: string };
    };
    expect(payload.description).toBe("构建 — build ✓");
    expect(payload.source.location).toBe("https://github.com/acme/weird's repo, main");
    expect(result.cliText).toContain("--name 'ci'\\''s build, v2'");
    expect(result.cliText).toContain(
      "--source 'type=GITHUB,location=https://github.com/acme/weird'\\''s repo, main'",
    );
    expect(result.projects[0].fileName).toBe("ci-s-build-v2.json");
  });

  it("reports malformed JSON, YAML, Terraform, and oversized input with deterministic errors", () => {
    const empty = analyzeCodeBuildConfig({ config: "   \n" });
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.error).toContain("Paste a CodeBuild project JSON");

    const badJson = analyzeCodeBuildConfig({ config: '{\n  "name": "x",\n  "environment": }\n' });
    expect(badJson.ok).toBe(false);
    if (!badJson.ok) {
      expect(badJson.error).toContain("Invalid JSON");
      expect(badJson.line).toBeGreaterThanOrEqual(1);
    }

    const notProject = analyzeCodeBuildConfig({ config: '{"hello": "world"}' });
    expect(notProject.ok).toBe(false);
    if (!notProject.ok)
      expect(notProject.error).toContain("does not look like a CodeBuild project");

    const noTerraform = analyzeCodeBuildConfig({
      config: 'variable "region" {\n  default = "us-east-1"\n}\n',
    });
    expect(noTerraform.ok).toBe(false);

    const unclosedTf = analyzeCodeBuildConfig({
      config: 'resource "aws_codebuild_project" "x" {\n  name = "x"\n',
    });
    expect(unclosedTf.ok).toBe(false);
    if (!unclosedTf.ok) {
      expect(unclosedTf.error).toContain("Unterminated");
      expect(unclosedTf.line).toBe(1);
    }

    const badYamlTab = analyzeCodeBuildConfig({
      config:
        "AWSTemplateFormatVersion: '2010-09-09'\nResources:\n\tCheckout:\n\t\tType: AWS::CodeBuild::Project\n",
    });
    expect(badYamlTab.ok).toBe(false);
    if (!badYamlTab.ok) {
      expect(badYamlTab.error).toContain("Tab");
      expect(badYamlTab.line).toBe(3);
    }

    const badYamlQuote = analyzeCodeBuildConfig({
      config: 'AWSTemplateFormatVersion: "2010-09-09\nResources: {}\n',
    });
    expect(badYamlQuote.ok).toBe(false);
    if (!badYamlQuote.ok) expect(badYamlQuote.error).toContain("Unterminated double-quoted string");

    const noCfnResource = analyzeCodeBuildConfig({
      config:
        "AWSTemplateFormatVersion: '2010-09-09'\nResources:\n  Bucket:\n    Type: AWS::S3::Bucket\n",
    });
    expect(noCfnResource.ok).toBe(false);
    if (!noCfnResource.ok)
      expect(noCfnResource.error).toContain("no AWS::CodeBuild::Project resource");

    const tooLarge = analyzeCodeBuildConfig({
      config: `{"name":"x"}${" ".repeat(MAX_CONFIG_CHARS)}`,
    });
    expect(tooLarge.ok).toBe(false);
    if (!tooLarge.ok) expect(tooLarge.error).toContain("over the");

    const badTier = analyzeCodeBuildConfig({
      config: SAMPLE_CONFIG,
      computeType: "BUILD_GENERAL1_LARGE",
    });
    expect(badTier.ok).toBe(false);
    if (!badTier.ok) expect(badTier.error).toContain("not a BUILD_MICROVM_* tier");

    const badRuntime = analyzeCodeBuildConfig({ config: SAMPLE_CONFIG, runtimeTag: "python2.7" });
    expect(badRuntime.ok).toBe(false);
    if (!badRuntime.ok)
      expect(badRuntime.error).toContain("not a supported Lambda MicroVM image tag");
  });

  it("auto-selects an existing MicroVM tier and runtime tag unless overridden", () => {
    const project = {
      name: "keep-tier",
      source: { type: "NO_SOURCE" },
      artifacts: { type: "NO_ARTIFACTS" },
      serviceRole: "arn:aws:iam::111122223333:role/codebuild",
      environment: {
        type: "ARM_LAMBDA_MICROVM",
        computeType: "BUILD_MICROVM_BASE_8GB",
        image: `${MICROVM_IMAGE_PREFIX}rust1.99`,
        imagePullCredentialsType: "CODEBUILD",
      },
      timeoutInMinutes: 120,
    };
    const auto = analyzeCodeBuildConfig({
      config: JSON.stringify(project),
      computeType: "auto",
      runtimeTag: "auto",
    });
    expect(auto.ok).toBe(true);
    if (auto.ok) {
      expect(auto.projects[0].computeType).toBe("BUILD_MICROVM_BASE_8GB");
      expect(auto.projects[0].runtimeTag).toBe("rust1.99");
      expect(auto.projects[0].changes).toEqual([]);
    }
    const explicit = analyzeCodeBuildConfig({
      config: JSON.stringify(project),
      computeType: "BUILD_MICROVM_BASE_512MB",
      runtimeTag: "nodejs22",
    });
    expect(explicit.ok).toBe(true);
    if (explicit.ok) {
      expect(explicit.projects[0].computeType).toBe("BUILD_MICROVM_BASE_512MB");
      expect(explicit.projects[0].runtimeTag).toBe("nodejs22");
      expect(explicit.cliText).toContain("computeType=BUILD_MICROVM_BASE_512MB");
      expect(explicit.cliText).toContain(
        "image=aws/codebuild/amazonlinux-aarch64-lambda-microvm-standard:nodejs22",
      );
    }
  });

  it("handles Flow YAML, block scalars, and a large CloudFormation template", () => {
    const resources = Array.from({ length: 40 }, (_, index) => {
      const envType = index % 2 === 0 ? "LINUX_CONTAINER" : "ARM_LAMBDA_MICROVM";
      return `  Project${index}:
    Type: AWS::CodeBuild::Project
    Properties:
      Name: project-${index}
      ServiceRole: arn:aws:iam::111122223333:role/codebuild
      TimeoutInMinutes: ${index % 2 === 0 ? 600 : 60}
      Environment:
        Type: ${envType}
        ComputeType: ${index % 2 === 0 ? "BUILD_GENERAL1_SMALL" : "BUILD_MICROVM_BASE_2GB"}
        Image: ${MICROVM_IMAGE_PREFIX}python3.14
        ImagePullCredentialsType: CODEBUILD
        EnvironmentVariables:
          - Name: FLAGS
            Value: 'a, b # not a comment'
      Source:
        Type: GITHUB
        Location: https://github.com/acme/repo-${index}
        BuildSpec: |
          version: 0.2
          phases:
            build:
              commands:
                - echo "ok"
      Artifacts:
        Type: NO_ARTIFACTS
      Cache:
        Type: S3
        Location: cache-bucket`;
    });
    const template = `AWSTemplateFormatVersion: "2010-09-09"\nResources:\n${resources.join("\n")}\n`;
    const result = analyzeCodeBuildConfig({ config: template });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.projects).toHaveLength(40);
    expect(result.stats.ready).toBe(20);
    expect(result.stats.blocked).toBe(20);
    expect(result.projects[0].checks[1].status).toBe("fail");
    expect(result.projects[1].checks[1].status).toBe("pass");
    expect(result.reportText).toContain("Project 40: project-39");
    const firstPayload = result.projects[0].migratedPayload as {
      environment: { environmentVariables: Array<{ value: string }> };
      source: { buildspec: string };
    };
    expect(firstPayload.environment.environmentVariables[0].value).toBe("a, b # not a comment");
    expect(firstPayload.source.buildspec).toContain("version: 0.2");
  });
});
