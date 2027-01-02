/**
 * Pure Terraform S3 remote state backend generator.
 * Zero React, DOM, or network imports so the same logic runs in tests,
 * the browser tab, and the MCP adapter.
 */

export type LockMode = "native" | "dynamodb" | "both";
export type WarningSeverity = "high" | "medium" | "info";
export type BackendVerdict = "pass" | "review" | "risk";

export interface BackendInput {
  bucket?: string | null;
  key?: string | null;
  region?: string | null;
  profile?: string | null;
  roleArn?: string | null;
  lockMode?: LockMode | null;
  dynamodbTable?: string | null;
  kmsKeyId?: string | null;
  workspaceKeyPrefix?: string | null;
  encrypt?: boolean | null;
}

export interface BackendWarning {
  severity: WarningSeverity;
  code: string;
  message: string;
}

export interface BackendSummary {
  requiredVersion: string;
  lockMode: LockMode;
  lockObjectKey: string;
  iamStatementCount: number;
  warningsHigh: number;
  warningsMedium: number;
  warningsInfo: number;
}

export interface BackendSuccess {
  ok: true;
  backendText: string;
  bootstrapText: string;
  iamPolicyText: string;
  iamPolicy: Record<string, unknown>;
  bucket: string;
  key: string;
  region: string;
  partition: string;
  lockMode: LockMode;
  requiredVersion: string;
  useLockfile: boolean;
  useDynamodb: boolean;
  kmsKeyId: string | null;
  lockObjectKey: string;
  warnings: BackendWarning[];
  verdict: BackendVerdict;
  summary: BackendSummary;
}

export interface BackendFailure {
  ok: false;
  error: string;
  field?: string;
  line?: number;
  column?: number;
}

export type BackendResult = BackendSuccess | BackendFailure;

export const DEFAULT_REGION = "us-east-1";
export const MAX_BUCKET_LENGTH = 63;
export const MAX_KEY_LENGTH = 1024;
export const MAX_ROLE_ARN_LENGTH = 2048;
export const MAX_KMS_KEY_LENGTH = 2048;
export const MAX_PREFIX_LENGTH = 256;
export const SWITCHABLE_LOCK_MODES: readonly LockMode[] = ["native", "dynamodb", "both"];

export const SAMPLE_BUCKET = "acme-terraform-state-prod";
export const SAMPLE_KEY = "network/prod/terraform.tfstate";
export const SAMPLE_REGION = DEFAULT_REGION;
export const SAMPLE_PROFILE = "platform-admin";
export const SAMPLE_ROLE_ARN = "arn:aws:iam::111122223333:role/tfstate-admin";
export const SAMPLE_DYNAMODB_TABLE = "terraform-state-locks";
export const SAMPLE_KMS_KEY_ID =
  "arn:aws:kms:us-east-1:111122223333:key/1234abcd-12ab-34cd-56ef-1234567890ab";
export const SAMPLE_WORKSPACE_PREFIX = "env";

const BUCKET_RE = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/;
const IPV4_LIKE_RE = /^\d{1,3}(?:\.\d{1,3}){3}$/;
const REGION_RE = /^[a-z]{2}(?:-[a-z0-9]+)+-\d$/;
const PROFILE_RE = /^[A-Za-z0-9_+=,.@-]{1,128}$/;
const ROLE_ARN_RE =
  /^arn:(aws|aws-cn|aws-us-gov|aws-iso|aws-iso-b):iam::\d{12}:role\/[A-Za-z0-9+=,.@_/-]{1,512}$/;
const TABLE_RE = /^[A-Za-z0-9_.-]{3,255}$/;
const KMS_ARN_RE =
  /^arn:(aws|aws-cn|aws-us-gov|aws-iso|aws-iso-b):kms:([a-z0-9-]+):\d{12}:(?:key|alias)\/[A-Za-z0-9/_-]+$/;
const KMS_ALIAS_RE = /^alias\/[A-Za-z0-9/_-]{1,256}$/;
const KMS_KEY_ID_RE =
  /^(?:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}|mrk-[0-9a-fA-F]{32})$/;
const PREFIX_RE = /^[A-Za-z0-9._:/-]{1,256}$/;

function hasInvalidKeyChars(value: string): boolean {
  if (/[\s\\]/.test(value)) return true;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

class BackendInputError extends Error {
  field?: string;

  constructor(message: string, details: { field?: string } = {}) {
    super(message);
    this.name = "BackendInputError";
    this.field = details.field;
  }
}

function clip(value: string, max = 48): string {
  if (value.length <= max) return value;
  return `${value.slice(0, max)}...`;
}

function fieldString(input: Record<string, unknown>, field: keyof BackendInput): string {
  const value = input[field];
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") {
    throw new BackendInputError(`"${field}" must be a string.`, { field });
  }
  return value;
}

function hclQuote(value: string): string {
  return JSON.stringify(value);
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`;
}

function partitionForRegion(region: string): string {
  if (region.startsWith("us-isob-")) return "aws-iso-b";
  if (region.startsWith("us-iso-")) return "aws-iso";
  if (region.startsWith("us-gov-")) return "aws-us-gov";
  if (region.startsWith("cn-")) return "aws-cn";
  return "aws";
}

function validateBucket(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new BackendInputError("Bucket name is required, for example acme-terraform-state-prod.", {
      field: "bucket",
    });
  }
  if (trimmed.length > MAX_BUCKET_LENGTH) {
    throw new BackendInputError(
      `Bucket names must be at most ${MAX_BUCKET_LENGTH} characters (got ${trimmed.length}).`,
      { field: "bucket" },
    );
  }
  if (trimmed !== trimmed.toLowerCase()) {
    throw new BackendInputError(`Bucket names must be lowercase; use "${trimmed.toLowerCase()}".`, {
      field: "bucket",
    });
  }
  if (trimmed.length < 3) {
    throw new BackendInputError("Bucket names must be at least 3 characters long.", {
      field: "bucket",
    });
  }
  if (!BUCKET_RE.test(trimmed)) {
    throw new BackendInputError(
      `Invalid bucket name "${clip(trimmed)}". Use lowercase letters, numbers, dots, and hyphens, and start and end with a letter or number.`,
      { field: "bucket" },
    );
  }
  if (trimmed.includes("..")) {
    throw new BackendInputError("Bucket names must not contain two adjacent periods.", {
      field: "bucket",
    });
  }
  if (IPV4_LIKE_RE.test(trimmed)) {
    throw new BackendInputError(
      "Bucket names must not look like an IPv4 address (for example 192.168.1.1).",
      { field: "bucket" },
    );
  }
  if (trimmed.startsWith("xn--") || trimmed.startsWith("sthree-")) {
    throw new BackendInputError(
      `Bucket names must not start with "xn--" or "sthree-"; "${clip(trimmed)}" is reserved.`,
      { field: "bucket" },
    );
  }
  if (
    trimmed.endsWith("-s3alias") ||
    trimmed.endsWith("--ol-s3") ||
    trimmed.endsWith(".mrap") ||
    trimmed.endsWith("--x-s3") ||
    trimmed.endsWith("--table-s3")
  ) {
    throw new BackendInputError(
      `Bucket names must not end with "-s3alias", "--ol-s3", ".mrap", "--x-s3", or "--table-s3"; "${clip(trimmed)}" is reserved.`,
      { field: "bucket" },
    );
  }
  return trimmed;
}

function validateKey(raw: string): string {
  if (!raw) {
    throw new BackendInputError(
      "State key is required, for example network/prod/terraform.tfstate.",
      { field: "key" },
    );
  }
  if (raw.length > MAX_KEY_LENGTH) {
    throw new BackendInputError(
      `State key must be at most ${MAX_KEY_LENGTH} characters (got ${raw.length}).`,
      { field: "key" },
    );
  }
  if (hasInvalidKeyChars(raw)) {
    throw new BackendInputError(
      "State key must not contain spaces, backslashes, or control characters.",
      { field: "key" },
    );
  }
  if (raw.startsWith("/")) {
    throw new BackendInputError(
      'State key must not start with "/". S3 keys are relative to the bucket root; use "network/terraform.tfstate".',
      { field: "key" },
    );
  }
  if (raw.endsWith("/")) {
    throw new BackendInputError("State key must name an object, not a folder ending in /.", {
      field: "key",
    });
  }
  if (raw.includes("//")) {
    throw new BackendInputError("State key must not contain empty path segments (//).", {
      field: "key",
    });
  }
  const segments = raw.split("/");
  if (segments.some((segment) => segment === "." || segment === "..")) {
    throw new BackendInputError("State key must not contain . or .. path segments.", {
      field: "key",
    });
  }
  if (raw.toLowerCase().endsWith(".tflock")) {
    throw new BackendInputError(
      'State key must not end with ".tflock". Terraform writes the lock object at <key>.tflock next to the state file.',
      { field: "key" },
    );
  }
  return raw;
}

function validateRegion(raw: string): { region: string; normalized: boolean } {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new BackendInputError("Region is required, for example us-east-1.", {
      field: "region",
    });
  }
  const lower = trimmed.toLowerCase();
  if (lower.length > 32 || !REGION_RE.test(lower)) {
    throw new BackendInputError(
      `Invalid Region "${clip(trimmed)}". Use an AWS Region code such as us-east-1 or eu-central-1.`,
      { field: "region" },
    );
  }
  return { region: lower, normalized: lower !== trimmed };
}

function validateProfile(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!PROFILE_RE.test(trimmed)) {
    throw new BackendInputError(
      `Invalid profile name "${clip(trimmed)}". Use letters, numbers, and _ + = , . @ - (max 128 characters).`,
      { field: "profile" },
    );
  }
  return trimmed;
}

function validateRoleArn(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.length > MAX_ROLE_ARN_LENGTH || !ROLE_ARN_RE.test(trimmed)) {
    throw new BackendInputError(
      `Invalid role ARN "${clip(trimmed)}". Use arn:aws:iam::<12-digit-account>:role/<role-name>.`,
      { field: "roleArn" },
    );
  }
  return trimmed;
}

function validateTable(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!TABLE_RE.test(trimmed)) {
    throw new BackendInputError(
      `Invalid DynamoDB table name "${clip(trimmed)}". Use 3 to 255 letters, numbers, underscores, hyphens, or dots.`,
      { field: "dynamodbTable" },
    );
  }
  return trimmed;
}

interface KmsKeyInfo {
  value: string;
  kind: "arn" | "alias" | "id";
  arnRegion?: string;
  arnPartition?: string;
}

function validateKmsKey(raw: string): KmsKeyInfo | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.length > MAX_KMS_KEY_LENGTH) {
    throw new BackendInputError(`KMS key value must be at most ${MAX_KMS_KEY_LENGTH} characters.`, {
      field: "kmsKeyId",
    });
  }
  const arnMatch = KMS_ARN_RE.exec(trimmed);
  if (arnMatch) {
    return {
      value: trimmed,
      kind: "arn",
      arnRegion: arnMatch[2],
      arnPartition: arnMatch[1],
    };
  }
  if (KMS_ALIAS_RE.test(trimmed)) {
    return { value: trimmed, kind: "alias" };
  }
  if (KMS_KEY_ID_RE.test(trimmed)) {
    return { value: trimmed, kind: "id" };
  }
  throw new BackendInputError(
    `Invalid KMS key "${clip(trimmed)}". Use a key ARN (arn:aws:kms:region:account:key/...), an alias (alias/...), a key ID UUID, or a multi-Region key ID (mrk-...).`,
    { field: "kmsKeyId" },
  );
}

function validateWorkspacePrefix(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.length > MAX_PREFIX_LENGTH || !PREFIX_RE.test(trimmed)) {
    throw new BackendInputError(
      `Invalid workspace_key_prefix "${clip(trimmed)}". Use letters, numbers, and . _ : / - (max ${MAX_PREFIX_LENGTH} characters).`,
      { field: "workspaceKeyPrefix" },
    );
  }
  if (trimmed.startsWith("/") || trimmed.endsWith("/") || trimmed.includes("//")) {
    throw new BackendInputError(
      "workspace_key_prefix must not start or end with / or contain empty path segments (//).",
      { field: "workspaceKeyPrefix" },
    );
  }
  return trimmed;
}

interface RenderedBackendArgs {
  bucket: string;
  key: string;
  region: string;
  requiredVersion: string;
  encrypt: boolean;
  useLockfile: boolean;
  dynamodbTable: string | null;
  kmsKeyId: string | null;
  workspaceKeyPrefix: string | null;
  profile: string | null;
  roleArn: string | null;
}

function renderBackendHcl(args: RenderedBackendArgs): string {
  const rows: Array<[string, string]> = [
    ["bucket", hclQuote(args.bucket)],
    ["key", hclQuote(args.key)],
    ["region", hclQuote(args.region)],
    ["encrypt", String(args.encrypt)],
  ];
  if (args.useLockfile) rows.push(["use_lockfile", "true"]);
  if (args.dynamodbTable) rows.push(["dynamodb_table", hclQuote(args.dynamodbTable)]);
  if (args.kmsKeyId) rows.push(["kms_key_id", hclQuote(args.kmsKeyId)]);
  if (args.workspaceKeyPrefix) {
    rows.push(["workspace_key_prefix", hclQuote(args.workspaceKeyPrefix)]);
  }
  if (args.profile) rows.push(["profile", hclQuote(args.profile)]);

  const width = Math.max(...rows.map(([key]) => key.length));
  const lines: string[] = [
    "terraform {",
    `  required_version = ${hclQuote(args.requiredVersion)}`,
    "",
    '  backend "s3" {',
  ];
  for (const [key, value] of rows) {
    lines.push(`    ${key.padEnd(width)} = ${value}`);
  }
  if (args.roleArn) {
    lines.push("");
    lines.push("    assume_role {");
    lines.push(`      ${"role_arn".padEnd(12)} = ${hclQuote(args.roleArn)}`);
    lines.push(`      ${"session_name".padEnd(12)} = ${hclQuote("terraform-state")}`);
    lines.push("    }");
  }
  lines.push("  }", "}", "");
  return lines.join("\n");
}

interface RenderedBootstrapArgs {
  bucket: string;
  key: string;
  region: string;
  partition: string;
  lockMode: LockMode;
  dynamodbTable: string | null;
  kmsKeyId: string | null;
  encrypt: boolean;
}

function renderBootstrapScript(args: RenderedBootstrapArgs): string {
  const lines: string[] = [
    "#!/usr/bin/env bash",
    "set -euo pipefail",
    "",
    "# Creates and hardens the S3 bucket (and DynamoDB lock table) for the Terraform backend.",
    `# Remote state key: ${args.key}`,
    "# Requires AWS CLI v2 with credentials that can manage S3, DynamoDB, and bucket policies.",
    "",
    `BUCKET=${shellQuote(args.bucket)}`,
    `REGION=${shellQuote(args.region)}`,
  ];
  if (args.dynamodbTable) {
    lines.push(`TABLE=${shellQuote(args.dynamodbTable)}`);
  }
  if (args.kmsKeyId) {
    lines.push(`KMS_KEY=${shellQuote(args.kmsKeyId)}`);
  }
  lines.push("");

  if (args.region === "us-east-1") {
    lines.push("aws s3api create-bucket \\", '  --bucket "$BUCKET" \\', '  --region "$REGION"', "");
  } else {
    lines.push(
      "aws s3api create-bucket \\",
      '  --bucket "$BUCKET" \\',
      '  --region "$REGION" \\',
      '  --create-bucket-configuration "LocationConstraint=$REGION"',
      "",
    );
  }

  lines.push(
    "# Keep previous state versions so an overwritten or truncated state can be recovered.",
    "aws s3api put-bucket-versioning \\",
    '  --bucket "$BUCKET" \\',
    "  --versioning-configuration Status=Enabled",
    "",
    "# Disable ACLs so bucket policies and IAM are the only access controls.",
    "aws s3api put-bucket-ownership-controls \\",
    '  --bucket "$BUCKET" \\',
    "  --ownership-controls 'Rules=[{ObjectOwnership=BucketOwnerEnforced}]'",
    "",
    "aws s3api put-public-access-block \\",
    '  --bucket "$BUCKET" \\',
    "  --public-access-block-configuration 'BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true'",
    "",
  );

  if (args.kmsKeyId && args.encrypt) {
    const encryptionConfig = JSON.stringify({
      Rules: [
        {
          ApplyServerSideEncryptionByDefault: {
            SSEAlgorithm: "aws:kms",
            KMSMasterKeyID: args.kmsKeyId,
          },
          BucketKeyEnabled: true,
        },
      ],
    });
    lines.push(
      "# Default bucket encryption with your KMS key (state and lock files request the same key).",
      "aws s3api put-bucket-encryption \\",
      '  --bucket "$BUCKET" \\',
      `  --server-side-encryption-configuration ${shellQuote(encryptionConfig)}`,
      "",
    );
  } else {
    lines.push(
      "# Default bucket encryption with SSE-S3 (AES256).",
      "aws s3api put-bucket-encryption \\",
      '  --bucket "$BUCKET" \\',
      '  --server-side-encryption-configuration \'{"Rules":[{"ApplyServerSideEncryptionByDefault":{"SSEAlgorithm":"AES256"}}]}\'',
      "",
    );
  }

  const bucketPolicy = JSON.stringify({
    Version: "2012-10-17",
    Statement: [
      {
        Sid: "DenyInsecureTransport",
        Effect: "Deny",
        Principal: "*",
        Action: "s3:*",
        Resource: [
          `arn:${args.partition}:s3:::${args.bucket}`,
          `arn:${args.partition}:s3:::${args.bucket}/*`,
        ],
        Condition: { Bool: { "aws:SecureTransport": "false" } },
      },
    ],
  });
  lines.push(
    "# Reject every request that does not use TLS.",
    "aws s3api put-bucket-policy \\",
    '  --bucket "$BUCKET" \\',
    `  --policy ${shellQuote(bucketPolicy)}`,
    "",
  );

  if (args.dynamodbTable) {
    if (args.lockMode === "both") {
      lines.push(
        "# Transitional dual locking: remove this table after every runner uses Terraform >= 1.11 with use_lockfile.",
      );
    } else {
      lines.push("# DynamoDB state lock table (deprecated in Terraform 1.11).");
    }
    lines.push(
      "aws dynamodb create-table \\",
      '  --table-name "$TABLE" \\',
      "  --attribute-definitions AttributeName=LockID,AttributeType=S \\",
      "  --key-schema AttributeName=LockID,KeyType=HASH \\",
      "  --billing-mode PAY_PER_REQUEST \\",
      '  --region "$REGION"',
      "",
    );
  }

  lines.push(
    '# Next: run "terraform init" in the module that holds the backend block.',
    '# If the module already has local state, run "terraform init -migrate-state" instead.',
    "",
  );

  return lines.join("\n");
}

interface IamArgs {
  bucket: string;
  key: string;
  region: string;
  partition: string;
  useLockfile: boolean;
  dynamodbTable: string | null;
  workspaceKeyPrefix: string | null;
  kmsResourceArn: string | null;
}

function buildIamPolicy(args: IamArgs): Record<string, unknown> {
  const bucketArn = `arn:${args.partition}:s3:::${args.bucket}`;
  const prefixCondition = [args.key, `${args.key}.tflock`];
  if (args.workspaceKeyPrefix) prefixCondition.push(`${args.workspaceKeyPrefix}/*`);

  const statements: Record<string, unknown>[] = [
    {
      Sid: "ListStateBucket",
      Effect: "Allow",
      Action: "s3:ListBucket",
      Resource: bucketArn,
      Condition: { StringLike: { "s3:prefix": prefixCondition } },
    },
    {
      Sid: "ReadWriteState",
      Effect: "Allow",
      Action: ["s3:GetObject", "s3:PutObject"],
      Resource: `${bucketArn}/${args.key}`,
    },
  ];

  if (args.useLockfile) {
    statements.push({
      Sid: "ManageLockfile",
      Effect: "Allow",
      Action: ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"],
      Resource: `${bucketArn}/${args.key}.tflock`,
    });
  }

  if (args.workspaceKeyPrefix) {
    statements.push({
      Sid: "ManageWorkspaceStates",
      Effect: "Allow",
      Action: ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"],
      Resource: `${bucketArn}/${args.workspaceKeyPrefix}/*`,
    });
  }

  if (args.dynamodbTable) {
    statements.push({
      Sid: "ManageDynamoDbLock",
      Effect: "Allow",
      Action: [
        "dynamodb:GetItem",
        "dynamodb:PutItem",
        "dynamodb:DeleteItem",
        "dynamodb:DescribeTable",
      ],
      Resource: `arn:${args.partition}:dynamodb:${args.region}:*:table/${args.dynamodbTable}`,
    });
  }

  if (args.kmsResourceArn) {
    statements.push({
      Sid: "UseStateEncryptionKey",
      Effect: "Allow",
      Action: ["kms:Encrypt", "kms:Decrypt", "kms:GenerateDataKey"],
      Resource: args.kmsResourceArn,
    });
  }

  return { Version: "2012-10-17", Statement: statements };
}

export function formatBackendFailure(failure: BackendFailure): string {
  if (failure.line !== undefined) {
    const column = failure.column !== undefined ? `, column ${failure.column}` : "";
    return `${failure.error} (line ${failure.line}${column})`;
  }
  if (failure.field) return `${failure.error} (${failure.field})`;
  return failure.error;
}

export function generateBackend(input: BackendInput = {}): BackendResult {
  try {
    const raw = input as Record<string, unknown>;
    if (input.lockMode !== undefined && input.lockMode !== null) {
      if (
        typeof input.lockMode !== "string" ||
        !SWITCHABLE_LOCK_MODES.includes(input.lockMode as LockMode)
      ) {
        throw new BackendInputError('"lockMode" must be "native", "dynamodb", or "both".', {
          field: "lockMode",
        });
      }
    }
    if (
      input.encrypt !== undefined &&
      input.encrypt !== null &&
      typeof input.encrypt !== "boolean"
    ) {
      throw new BackendInputError('"encrypt" must be a boolean.', { field: "encrypt" });
    }

    const bucket = validateBucket(fieldString(raw, "bucket"));
    const key = validateKey(fieldString(raw, "key"));
    const regionInfo = validateRegion(fieldString(raw, "region"));
    const region = regionInfo.region;
    const partition = partitionForRegion(region);
    const profile = validateProfile(fieldString(raw, "profile"));
    const roleArn = validateRoleArn(fieldString(raw, "roleArn"));
    const lockMode: LockMode = (input.lockMode as LockMode | null | undefined) || "native";
    const rawTable = fieldString(raw, "dynamodbTable");
    const kms = validateKmsKey(fieldString(raw, "kmsKeyId"));
    const workspaceKeyPrefix = validateWorkspacePrefix(fieldString(raw, "workspaceKeyPrefix"));
    const encrypt = input.encrypt !== false;

    const warnings: BackendWarning[] = [];
    const addWarning = (warning: BackendWarning) => warnings.push(warning);

    if (regionInfo.normalized) {
      addWarning({
        severity: "info",
        code: "REGION_NORMALIZED",
        message: `AWS Region codes are lowercase; normalized the Region to "${region}".`,
      });
    }

    const useLockfile = lockMode === "native" || lockMode === "both";
    const useDynamodb = lockMode === "dynamodb" || lockMode === "both";
    let dynamodbTable: string | null = null;

    if (useDynamodb) {
      dynamodbTable = validateTable(rawTable);
      if (!dynamodbTable) {
        throw new BackendInputError("DynamoDB table name is required when locking uses DynamoDB.", {
          field: "dynamodbTable",
        });
      }
    } else if (rawTable.trim()) {
      addWarning({
        severity: "info",
        code: "DYNAMODB_IGNORED",
        message:
          "dynamodb_table was left out because the lock mode is S3 native. Switch to DynamoDB or Both to include it.",
      });
    }

    if (lockMode === "dynamodb") {
      addWarning({
        severity: "medium",
        code: "DYNAMODB_DEPRECATED",
        message:
          "DynamoDB state locking is deprecated in Terraform 1.11. Set lockMode to native (use_lockfile = true) to drop the table dependency.",
      });
    } else if (lockMode === "both") {
      addWarning({
        severity: "info",
        code: "DUAL_LOCKING",
        message:
          "Dual locking takes both the S3 lockfile and the DynamoDB item, so Terraform 1.11+ runners and older runners can share the state during migration. Remove dynamodb_table after every runner is upgraded.",
      });
    }

    if (!encrypt) {
      addWarning({
        severity: "high",
        code: "ENCRYPTION_DISABLED",
        message:
          "encrypt = false turns off explicit server-side encryption for state and lock uploads. Keep encrypt = true unless another control guarantees encryption.",
      });
    }

    let effectiveKms: string | null = kms ? kms.value : null;
    if (kms && !encrypt) {
      effectiveKms = null;
      addWarning({
        severity: "high",
        code: "KMS_IGNORED",
        message:
          "The S3 backend ignores kms_key_id when encrypt = false, so the generated block omits kms_key_id. Set encrypt = true to use your KMS key.",
      });
    } else if (!kms && encrypt) {
      addWarning({
        severity: "info",
        code: "NO_KMS_KEY",
        message:
          "No kms_key_id is set, so uploads use SSE-S3 (AES256). Add a customer-managed KMS key if you need key rotation policy, grants, or CloudTrail key usage events.",
      });
    }

    if (kms && encrypt) {
      if (kms.arnPartition && kms.arnPartition !== partition) {
        addWarning({
          severity: "medium",
          code: "KMS_PARTITION_MISMATCH",
          message: `The KMS key ARN uses partition "${kms.arnPartition}" but Region "${region}" is in "${partition}". Use a key from the same partition.`,
        });
      }
      if (kms.arnRegion && kms.arnRegion !== region) {
        addWarning({
          severity: "medium",
          code: "KMS_REGION_MISMATCH",
          message: `The KMS key ARN is in "${kms.arnRegion}" but the backend Region is "${region}". S3 bucket default encryption and the backend key should be in the bucket Region.`,
        });
      }
      if (kms.kind !== "arn") {
        addWarning({
          severity: "info",
          code: "KMS_ACCOUNT_WILDCARD",
          message:
            "The IAM policy derives the KMS key ARN with a wildcard account because no account ID was supplied. Replace the * account segment with the account that owns the key before production use.",
        });
      }
    }

    if (roleArn) {
      const roleMatch = ROLE_ARN_RE.exec(roleArn);
      const rolePartition = roleMatch?.[1];
      if (rolePartition && rolePartition !== partition) {
        addWarning({
          severity: "medium",
          code: "ROLE_PARTITION_MISMATCH",
          message: `The role ARN is in partition "${rolePartition}" but Region "${region}" is in "${partition}". The backend cannot assume a role from another partition.`,
        });
      }
    }

    if (!key.endsWith(".tfstate")) {
      addWarning({
        severity: "info",
        code: "KEY_SUFFIX",
        message:
          'State keys usually end with ".tfstate". The key works without it, but the convention makes state files easy to find during incident response.',
      });
    }

    const requiredVersion = useLockfile ? ">= 1.11" : ">= 1.0";
    const lockObjectKey = `${key}.tflock`;

    const kmsResourceArn = effectiveKms
      ? kms?.kind === "arn"
        ? effectiveKms
        : kms?.kind === "alias"
          ? `arn:${partition}:kms:${region}:*:${effectiveKms}`
          : `arn:${partition}:kms:${region}:*:key/${effectiveKms}`
      : null;

    const iamPolicy = buildIamPolicy({
      bucket,
      key,
      region,
      partition,
      useLockfile,
      dynamodbTable,
      workspaceKeyPrefix,
      kmsResourceArn,
    });
    const iamPolicyText = `${JSON.stringify(iamPolicy, null, 2)}\n`;

    const backendText = renderBackendHcl({
      bucket,
      key,
      region,
      requiredVersion,
      encrypt,
      useLockfile,
      dynamodbTable,
      kmsKeyId: effectiveKms,
      workspaceKeyPrefix,
      profile,
      roleArn,
    });

    const bootstrapText = renderBootstrapScript({
      bucket,
      key,
      region,
      partition,
      lockMode,
      dynamodbTable,
      kmsKeyId: effectiveKms,
      encrypt,
    });

    const high = warnings.filter((warning) => warning.severity === "high").length;
    const medium = warnings.filter((warning) => warning.severity === "medium").length;
    const info = warnings.filter((warning) => warning.severity === "info").length;
    const verdict: BackendVerdict = high > 0 ? "risk" : medium > 0 ? "review" : "pass";
    const statements = iamPolicy.Statement as unknown[];

    return {
      ok: true,
      backendText,
      bootstrapText,
      iamPolicyText,
      iamPolicy,
      bucket,
      key,
      region,
      partition,
      lockMode,
      requiredVersion,
      useLockfile,
      useDynamodb,
      kmsKeyId: effectiveKms,
      lockObjectKey,
      warnings,
      verdict,
      summary: {
        requiredVersion,
        lockMode,
        lockObjectKey,
        iamStatementCount: statements.length,
        warningsHigh: high,
        warningsMedium: medium,
        warningsInfo: info,
      },
    };
  } catch (error) {
    if (error instanceof BackendInputError) {
      const failure: BackendFailure = { ok: false, error: error.message };
      if (error.field !== undefined) failure.field = error.field;
      return failure;
    }
    return {
      ok: false,
      error: "Could not generate a backend configuration from the supplied input.",
    };
  }
}
