import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "codebuild-lambda-microvm-migrator",
  name: "AWS CodeBuild Lambda MicroVM Migrator",
  category: "developer",
  tagline:
    "Check CodeBuild JSON, CloudFormation, or Terraform projects against all 10 Lambda MicroVM rejection rules and generate a ready-to-run create-project command.",
  description:
    "Audit AWS CodeBuild configs against all 10 ARM_LAMBDA_MICROVM rejection rules and generate BUILD_MICROVM_* create-project commands in your browser.",
  keywords: [
    "aws codebuild arm_lambda_microvm migration checker",
    "codebuild lambda microvm rejection rules",
    "ARM_LAMBDA_MICROVM create-project",
    "BUILD_MICROVM_BASE_2GB compute type",
    "codebuild local cache not supported microvm",
    "codebuild vpc efs microvm limitation",
    "codebuild lambda microvm validator",
    "aws codebuild create-project command generator",
  ],
  relatedSlugs: [
    "terraform-lockfile-verifier",
    "cloudformation-stack-alias-validator",
    "json-formatter",
  ],
  chainTargets: [{ slug: "json-formatter", label: "JSON Formatter" }],
  execution: "local",
  privacyNote:
    "Your CodeBuild project JSON, CloudFormation template, or Terraform config is parsed and validated inside this tab; nothing is uploaded, and share links keep the inputs in the URL hash only.",
  howItWorks: [
    "Paste a CodeBuild project JSON (or BatchGetProjects output), a CloudFormation template in JSON or YAML with an AWS::CodeBuild::Project resource, or a Terraform aws_codebuild_project resource. Optionally set the target project name, BUILD_MICROVM_* tier, runtime image tag, and Region.",
    "The analyzer checks all 10 Lambda MicroVM rejection rules: ARM_LAMBDA_MICROVM only, 5 to 480 minute timeout, CodeBuild-managed image with CODEBUILD pull credentials, no VPC or EFS, no fleet or computeConfiguration, no batch builds, no local cache, no Docker image server, no hostKernel, and no debugSessionEnabled.",
    "Read the readiness report with PASS or FAIL on every rule and a fix for each failure, copy the migrated create-project JSON with unsupported fields removed, and copy the aws codebuild create-project command for the selected tier. Load Example fills a classic x86 project that breaks all 10 rules.",
  ],
  faqs: [
    {
      question: "What are the 10 AWS CodeBuild Lambda MicroVM rejection rules?",
      answer:
        "AWS CodeBuild rejects a project or build on ARM_LAMBDA_MICROVM when it uses a non-ARM environment type, a timeout over 480 minutes, a custom or non-managed image, private registry credentials, SERVICE_ROLE image pull credentials, VPC connectivity, Amazon EFS file systems, reserved capacity fleets, computeConfiguration, batch builds or BUILD_BATCH webhooks, local cache, a Docker image server, hostKernel, or debugSessionEnabled. The validator checks each item separately and prints the found value with a fix.",
    },
    {
      question: "Which compute types and images work with ARM_LAMBDA_MICROVM?",
      answer:
        "Use one of five compute types: BUILD_MICROVM_BASE_512MB, BUILD_MICROVM_BASE_1GB, BUILD_MICROVM_BASE_2GB, BUILD_MICROVM_BASE_4GB, or BUILD_MICROVM_BASE_8GB. The name is the base memory, and the build can scale to four times that base while it runs. Images must come from aws/codebuild/amazonlinux-aarch64-lambda-microvm-standard with a supported runtime tag such as python3.14, nodejs24, go1.27, corretto25, dotnet10, ruby4.0, or rust1.99.",
    },
    {
      question: "Can I keep VPC, EFS, batch builds, or ECR images after migrating?",
      answer:
        "No. Lambda MicroVM builds run outside your VPC and reject vpcConfig, fileSystemLocations, buildBatchConfig, registryCredential, and SERVICE_ROLE image pulls. If a build must reach private subnets, mount EFS, or orchestrate a batch build, keep that project on EC2 compute and move only the builds that fit the MicroVM limits.",
    },
    {
      question:
        "Does the generator change my buildspec or rewrite my Terraform and CloudFormation files?",
      answer:
        "Buildspec files work unchanged on Lambda MicroVM, so the tool does not rewrite them. It validates the project settings, removes unsupported fields in the migrated create-project JSON, and generates a CLI command; it does not edit your Terraform or CloudFormation source. It does warn when an inline buildspec runs Docker commands without privilegedMode, because Docker needs privileged mode on Lambda MicroVM.",
    },
    {
      question: "Does the tool send my CodeBuild config to a server?",
      answer:
        "No. Parsing, rule checks, and command generation run in this browser tab. CloudFormation !Ref and !GetAtt values and Terraform references are kept as explicit REPLACE placeholders instead of being guessed, so review those before you run the generated command. The Share button stores inputs in a compressed URL hash that is never sent to a server.",
    },
  ],
  datePublished: "2026-12-25",
  supportsEmbed: true,
};
