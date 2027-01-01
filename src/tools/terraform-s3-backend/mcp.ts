import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import {
  checkCombinedInputBytes,
  fail,
  ok,
  readArguments,
  readBoolean,
  readEnum,
  readString,
} from "../../lib/mcp-contract.ts";
import { generateBackend, type LockMode, SWITCHABLE_LOCK_MODES } from "./logic.ts";

const MAX_INPUT_BYTES = 65_536;

export const toolDefinition: McpToolDefinition<string> = {
  name: "terraform_s3_backend",
  slug: "terraform-s3-backend",
  description:
    'Generate a Terraform S3 remote state backend block (backend "s3") with S3 native locking (use_lockfile), deprecated DynamoDB locking, or both for migration. Returns the HCL backend block with required_version, a hardened S3/DynamoDB bootstrap Bash script, and a least-privilege IAM policy JSON scoped to the state key, .tflock object, workspace prefix, lock table, and optional KMS key.',
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      bucket: {
        type: "string",
        description:
          "S3 bucket name for remote state. Must be lowercase, 3-63 characters, and follow S3 bucket naming rules (no IPv4-like names, no adjacent dots, no reserved prefixes or suffixes).",
      },
      key: {
        type: "string",
        description:
          "State object key relative to the bucket root, such as network/prod/terraform.tfstate. Must not start or end with /, contain //, ., or .. segments, whitespace, backslashes, control characters, or end with .tflock. Maximum 1024 characters.",
      },
      region: {
        type: "string",
        description: "AWS Region code of the state bucket, such as us-east-1 or eu-central-1.",
      },
      profile: {
        type: "string",
        description: "Optional named AWS profile for the backend. Maximum 128 characters.",
      },
      roleArn: {
        type: "string",
        description:
          "Optional IAM role ARN the backend assumes (adds an assume_role block), such as arn:aws:iam::111122223333:role/tfstate-admin.",
      },
      lockMode: {
        type: "string",
        enum: ["native", "dynamodb", "both"],
        default: "native",
        description:
          "State locking mode. native sets use_lockfile = true (Terraform >= 1.11); dynamodb uses the deprecated dynamodb_table; both sets both lock mechanisms for migration.",
      },
      dynamodbTable: {
        type: "string",
        description:
          "DynamoDB lock table name with a String partition key named LockID. Required when lockMode is dynamodb or both.",
      },
      kmsKeyId: {
        type: "string",
        description:
          "Optional KMS key ARN, alias (alias/...), key ID UUID, or multi-Region key ID (mrk-...). Used only when encrypt is true.",
      },
      workspaceKeyPrefix: {
        type: "string",
        description:
          "Optional workspace_key_prefix for non-default workspaces. Must not start or end with / or contain //.",
      },
      encrypt: {
        type: "boolean",
        default: true,
        description:
          "Enable server-side encryption of the state and lock files. When false, kms_key_id is omitted and a high-severity warning is returned.",
      },
    },
    required: ["bucket", "key", "region"],
    additionalProperties: false,
  },
  annotations: {
    title: "Terraform S3 Backend Config Generator",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const args = readArguments(input);
    if (!args.ok) return args;

    const bucket = readString(args.args, "bucket", { required: true, maxLength: 256 });
    if (!bucket.ok) return bucket;
    const key = readString(args.args, "key", { required: true, maxLength: 2048 });
    if (!key.ok) return key;
    const region = readString(args.args, "region", { required: true, maxLength: 64 });
    if (!region.ok) return region;
    const profile = readString(args.args, "profile", { maxLength: 256 });
    if (!profile.ok) return profile;
    const roleArn = readString(args.args, "roleArn", { maxLength: 2048 });
    if (!roleArn.ok) return roleArn;
    const lockMode = readEnum<LockMode>(args.args, "lockMode", SWITCHABLE_LOCK_MODES, "native");
    if (!lockMode.ok) return lockMode;
    const dynamodbTable = readString(args.args, "dynamodbTable", { maxLength: 512 });
    if (!dynamodbTable.ok) return dynamodbTable;
    const kmsKeyId = readString(args.args, "kmsKeyId", { maxLength: 2048 });
    if (!kmsKeyId.ok) return kmsKeyId;
    const workspaceKeyPrefix = readString(args.args, "workspaceKeyPrefix", { maxLength: 512 });
    if (!workspaceKeyPrefix.ok) return workspaceKeyPrefix;
    const encrypt = readBoolean(args.args, "encrypt", true);
    if (!encrypt.ok) return encrypt;

    const tooLarge = checkCombinedInputBytes(
      [
        { field: "bucket", value: bucket.value },
        { field: "key", value: key.value },
        { field: "region", value: region.value },
        { field: "profile", value: profile.value },
        { field: "roleArn", value: roleArn.value },
        { field: "dynamodbTable", value: dynamodbTable.value },
        { field: "kmsKeyId", value: kmsKeyId.value },
        { field: "workspaceKeyPrefix", value: workspaceKeyPrefix.value },
      ],
      MAX_INPUT_BYTES,
    );
    if (tooLarge) return tooLarge;

    const result = generateBackend({
      bucket: bucket.value,
      key: key.value,
      region: region.value,
      profile: profile.value,
      roleArn: roleArn.value,
      lockMode: lockMode.value,
      dynamodbTable: dynamodbTable.value,
      kmsKeyId: kmsKeyId.value,
      workspaceKeyPrefix: workspaceKeyPrefix.value,
      encrypt: encrypt.value,
    });
    if (!result.ok) {
      return fail(result.error, {
        field: result.field,
        line: result.line,
        column: result.column,
      });
    }

    const payload = {
      backendText: result.backendText,
      bootstrapText: result.bootstrapText,
      iamPolicyText: result.iamPolicyText,
      iamPolicy: result.iamPolicy,
      bucket: result.bucket,
      key: result.key,
      region: result.region,
      partition: result.partition,
      lockMode: result.lockMode,
      requiredVersion: result.requiredVersion,
      useLockfile: result.useLockfile,
      useDynamodb: result.useDynamodb,
      lockObjectKey: result.lockObjectKey,
      warnings: result.warnings,
      verdict: result.verdict,
      summary: result.summary,
    };

    return ok(JSON.stringify(payload, null, 2), {
      lockMode: result.lockMode,
      requiredVersion: result.requiredVersion,
      verdict: result.verdict,
      warnings: result.warnings.length,
      iamStatements: result.summary.iamStatementCount,
    });
  },
};
