import { describe, expect, it } from "vitest";
import {
  type BackendFailure,
  type BackendSuccess,
  formatBackendFailure,
  generateBackend,
  SAMPLE_BUCKET,
  SAMPLE_DYNAMODB_TABLE,
  SAMPLE_KEY,
  SAMPLE_KMS_KEY_ID,
  SAMPLE_PROFILE,
  SAMPLE_REGION,
  SAMPLE_ROLE_ARN,
  SAMPLE_WORKSPACE_PREFIX,
} from "./logic";

function expectSuccess(input: Parameters<typeof generateBackend>[0]): BackendSuccess {
  const result = generateBackend(input);
  if (!result.ok) throw new Error(`Expected success, got: ${result.error}`);
  return result;
}

function expectFailure(input: Parameters<typeof generateBackend>[0]): BackendFailure {
  const result = generateBackend(input);
  if (result.ok) throw new Error("Expected failure, got a generated backend");
  return result;
}

describe("generateBackend", () => {
  it("generates a native lockfile backend, bootstrap script, and IAM policy from the sample", () => {
    const result = expectSuccess({
      bucket: SAMPLE_BUCKET,
      key: SAMPLE_KEY,
      region: SAMPLE_REGION,
      profile: SAMPLE_PROFILE,
      roleArn: SAMPLE_ROLE_ARN,
      lockMode: "native",
      kmsKeyId: SAMPLE_KMS_KEY_ID,
      encrypt: true,
    });

    expect(result.lockMode).toBe("native");
    expect(result.requiredVersion).toBe(">= 1.11");
    expect(result.useLockfile).toBe(true);
    expect(result.useDynamodb).toBe(false);
    expect(result.lockObjectKey).toBe(`${SAMPLE_KEY}.tflock`);
    expect(result.verdict).toBe("pass");
    expect(result.warnings).toEqual([]);

    expect(result.backendText).toContain('required_version = ">= 1.11"');
    expect(result.backendText).toContain('backend "s3"');
    expect(result.backendText).toContain(`bucket`);
    expect(result.backendText).toContain(SAMPLE_BUCKET);
    expect(result.backendText).toContain("use_lockfile = true");
    expect(result.backendText).not.toContain("dynamodb_table");
    expect(result.backendText).toContain(SAMPLE_KMS_KEY_ID);
    expect(result.backendText).toContain(SAMPLE_PROFILE);
    expect(result.backendText).toContain("assume_role {");
    expect(result.backendText).toContain(SAMPLE_ROLE_ARN);

    expect(result.bootstrapText).toContain("set -euo pipefail");
    expect(result.bootstrapText).toContain("create-bucket");
    expect(result.bootstrapText).toContain("put-bucket-versioning");
    expect(result.bootstrapText).toContain("put-public-access-block");
    expect(result.bootstrapText).toContain("put-bucket-ownership-controls");
    expect(result.bootstrapText).toContain("aws:kms");
    expect(result.bootstrapText).toContain(SAMPLE_KMS_KEY_ID);
    expect(result.bootstrapText).toContain("DenyInsecureTransport");
    expect(result.bootstrapText).not.toContain("create-table");

    const parsed = JSON.parse(result.iamPolicyText) as {
      Version: string;
      Statement: Array<{
        Sid: string;
        Action: string | string[];
        Resource: string;
        Condition?: { StringLike: { "s3:prefix": string[] } };
      }>;
    };
    expect(parsed).toEqual(result.iamPolicy);
    expect(parsed.Version).toBe("2012-10-17");
    expect(parsed.Statement.map((statement) => statement.Sid)).toEqual([
      "ListStateBucket",
      "ReadWriteState",
      "ManageLockfile",
      "UseStateEncryptionKey",
    ]);
    expect(parsed.Statement[0].Resource).toBe(`arn:aws:s3:::${SAMPLE_BUCKET}`);
    expect(parsed.Statement[0].Condition?.StringLike["s3:prefix"]).toEqual([
      SAMPLE_KEY,
      `${SAMPLE_KEY}.tflock`,
    ]);
    expect(parsed.Statement[1].Action).toEqual(["s3:GetObject", "s3:PutObject"]);
    expect(parsed.Statement[2].Resource).toBe(`arn:aws:s3:::${SAMPLE_BUCKET}/${SAMPLE_KEY}.tflock`);
    expect(parsed.Statement[2].Action).toEqual(["s3:GetObject", "s3:PutObject", "s3:DeleteObject"]);
    expect(parsed.Statement[3].Action).toEqual([
      "kms:Encrypt",
      "kms:Decrypt",
      "kms:GenerateDataKey",
    ]);
    expect(result.summary.iamStatementCount).toBe(4);
    expect(result.summary.warningsHigh).toBe(0);
  });

  it("supports deprecated DynamoDB locking with its own table and IAM statement", () => {
    const result = expectSuccess({
      bucket: SAMPLE_BUCKET,
      key: SAMPLE_KEY,
      region: SAMPLE_REGION,
      lockMode: "dynamodb",
      dynamodbTable: SAMPLE_DYNAMODB_TABLE,
    });

    expect(result.requiredVersion).toBe(">= 1.0");
    expect(result.useLockfile).toBe(false);
    expect(result.useDynamodb).toBe(true);
    expect(result.backendText).toContain(`dynamodb_table`);
    expect(result.backendText).toContain(SAMPLE_DYNAMODB_TABLE);
    expect(result.backendText).not.toContain("use_lockfile");
    expect(result.bootstrapText).toContain("aws dynamodb create-table");
    expect(result.bootstrapText).toContain(SAMPLE_DYNAMODB_TABLE);
    expect(result.bootstrapText).toContain("LockID");

    const parsed = JSON.parse(result.iamPolicyText) as {
      Statement: Array<{ Sid: string; Action: string | string[]; Resource: string }>;
    };
    expect(parsed.Statement.map((statement) => statement.Sid)).toEqual([
      "ListStateBucket",
      "ReadWriteState",
      "ManageDynamoDbLock",
    ]);
    expect(parsed.Statement[2].Resource).toBe(
      `arn:aws:dynamodb:${SAMPLE_REGION}:*:table/${SAMPLE_DYNAMODB_TABLE}`,
    );
    expect(parsed.Statement[2].Action).toContain("dynamodb:DeleteItem");

    const codes = result.warnings.map((warning) => warning.code);
    expect(codes).toContain("DYNAMODB_DEPRECATED");
    expect(codes).toContain("NO_KMS_KEY");
    expect(result.verdict).toBe("review");
  });

  it("supports dual locking for migration and includes both lock mechanisms", () => {
    const result = expectSuccess({
      bucket: SAMPLE_BUCKET,
      key: "envs/prod/terraform.tfstate",
      region: "eu-central-1",
      lockMode: "both",
      dynamodbTable: SAMPLE_DYNAMODB_TABLE,
      workspaceKeyPrefix: SAMPLE_WORKSPACE_PREFIX,
    });

    expect(result.requiredVersion).toBe(">= 1.11");
    expect(result.useLockfile).toBe(true);
    expect(result.useDynamodb).toBe(true);
    expect(result.backendText).toMatch(/use_lockfile\s+= true/);
    expect(result.backendText).toContain("dynamodb_table");
    expect(result.backendText).toMatch(/workspace_key_prefix\s+= "env"/);
    expect(result.bootstrapText).toContain("create-table");
    expect(result.warnings.some((warning) => warning.code === "DUAL_LOCKING")).toBe(true);

    const parsed = JSON.parse(result.iamPolicyText) as {
      Statement: Array<{
        Sid: string;
        Resource: string;
        Condition?: { StringLike: { "s3:prefix": string[] } };
      }>;
    };
    expect(parsed.Statement.map((statement) => statement.Sid)).toEqual([
      "ListStateBucket",
      "ReadWriteState",
      "ManageLockfile",
      "ManageWorkspaceStates",
      "ManageDynamoDbLock",
    ]);
    expect(parsed.Statement[0].Condition?.StringLike["s3:prefix"]).toEqual([
      "envs/prod/terraform.tfstate",
      "envs/prod/terraform.tfstate.tflock",
      `${SAMPLE_WORKSPACE_PREFIX}/*`,
    ]);
    expect(parsed.Statement[3].Resource).toBe(
      `arn:aws:s3:::${SAMPLE_BUCKET}/${SAMPLE_WORKSPACE_PREFIX}/*`,
    );
    expect(result.verdict).toBe("pass");
  });

  it("flags disabled encryption, ignores kms_key_id, and drops it from output", () => {
    const result = expectSuccess({
      bucket: SAMPLE_BUCKET,
      key: SAMPLE_KEY,
      region: SAMPLE_REGION,
      kmsKeyId: SAMPLE_KMS_KEY_ID,
      encrypt: false,
    });

    expect(result.verdict).toBe("risk");
    expect(result.kmsKeyId).toBeNull();
    expect(result.backendText).toContain("= false");
    expect(result.backendText).not.toContain("kms_key_id");
    expect(result.iamPolicyText).not.toContain("UseStateEncryptionKey");
    expect(result.bootstrapText).toContain("AES256");
    expect(result.bootstrapText).not.toContain("aws:kms");
    const codes = result.warnings.map((warning) => warning.code);
    expect(codes).toContain("ENCRYPTION_DISABLED");
    expect(codes).toContain("KMS_IGNORED");
    expect(
      result.warnings.find((warning) => warning.code === "ENCRYPTION_DISABLED")?.severity,
    ).toBe("high");
  });

  it("defaults to native locking, trims a normalized Region, and omits an unused table with a note", () => {
    const result = expectSuccess({
      bucket: `  ${SAMPLE_BUCKET}  `,
      key: SAMPLE_KEY,
      region: " US-EAST-1 ",
      dynamodbTable: SAMPLE_DYNAMODB_TABLE,
    });

    expect(result.bucket).toBe(SAMPLE_BUCKET);
    expect(result.region).toBe("us-east-1");
    expect(result.lockMode).toBe("native");
    expect(result.useLockfile).toBe(true);
    expect(result.backendText).not.toContain("dynamodb_table");
    const codes = result.warnings.map((warning) => warning.code);
    expect(codes).toContain("REGION_NORMALIZED");
    expect(codes).toContain("DYNAMODB_IGNORED");
    expect(codes).toContain("NO_KMS_KEY");
    expect(result.verdict).toBe("pass");
  });

  it("derives KMS ARNs from aliases and key IDs and warns about partition mismatch", () => {
    const alias = expectSuccess({
      bucket: SAMPLE_BUCKET,
      key: SAMPLE_KEY,
      region: SAMPLE_REGION,
      kmsKeyId: "alias/terraform-state",
    });
    expect(alias.iamPolicyText).toContain(`arn:aws:kms:${SAMPLE_REGION}:*:alias/terraform-state`);
    expect(alias.warnings.some((warning) => warning.code === "KMS_ACCOUNT_WILDCARD")).toBe(true);

    const keyId = expectSuccess({
      bucket: SAMPLE_BUCKET,
      key: SAMPLE_KEY,
      region: SAMPLE_REGION,
      kmsKeyId: "1234abcd-12ab-34cd-56ef-1234567890ab",
    });
    expect(keyId.iamPolicyText).toContain(
      `arn:aws:kms:${SAMPLE_REGION}:*:key/1234abcd-12ab-34cd-56ef-1234567890ab`,
    );

    const gov = expectSuccess({
      bucket: SAMPLE_BUCKET,
      key: SAMPLE_KEY,
      region: "us-gov-west-1",
      roleArn: SAMPLE_ROLE_ARN,
      kmsKeyId: SAMPLE_KMS_KEY_ID,
    });
    expect(gov.partition).toBe("aws-us-gov");
    expect(gov.iamPolicyText).toContain(`arn:aws-us-gov:s3:::${SAMPLE_BUCKET}`);
    const codes = gov.warnings.map((warning) => warning.code);
    expect(codes).toContain("ROLE_PARTITION_MISMATCH");
    expect(codes).toContain("KMS_PARTITION_MISMATCH");
    expect(codes).toContain("KMS_REGION_MISMATCH");
    expect(gov.verdict).toBe("review");
  });

  it("rejects malformed bucket names with specific errors", () => {
    const base = { key: SAMPLE_KEY, region: SAMPLE_REGION };
    const cases: Array<{ bucket: string; contains: string }> = [
      { bucket: "", contains: "Bucket name is required" },
      { bucket: "ab", contains: "at least 3" },
      { bucket: "MyBucket", contains: "lowercase" },
      { bucket: "A".repeat(64), contains: "at most 63" },
      { bucket: "ab", contains: "at least 3" },
      { bucket: "bad_bucket", contains: "Invalid bucket name" },
      { bucket: "-leading", contains: "Invalid bucket name" },
      { bucket: "two..dots", contains: "adjacent periods" },
      { bucket: "192.168.1.1", contains: "IPv4" },
      { bucket: "xn--bucket", contains: "reserved" },
      { bucket: "bucket-s3alias", contains: "reserved" },
    ];
    for (const item of cases) {
      const failure = expectFailure({ ...base, bucket: item.bucket });
      expect(failure.field).toBe("bucket");
      expect(failure.error).toContain(item.contains);
    }
  });

  it("rejects malformed keys, Regions, ARNs, tables, KMS keys, prefixes, and types", () => {
    const base = { bucket: SAMPLE_BUCKET, key: SAMPLE_KEY, region: SAMPLE_REGION };
    const keyCases: Array<{ key: string; contains: string }> = [
      { key: "", contains: "State key is required" },
      { key: "/leading.tfstate", contains: "must not start" },
      { key: "folder/", contains: "not a folder" },
      { key: "a//b.tfstate", contains: "empty path segments" },
      { key: "a/../b.tfstate", contains: "path segments" },
      { key: "has space.tfstate", contains: "spaces" },
      { key: "state.tfstate.tflock", contains: ".tflock" },
    ];
    for (const item of keyCases) {
      const failure = expectFailure({ ...base, key: item.key });
      expect(failure.field).toBe("key");
      expect(failure.error).toContain(item.contains);
    }
    expect(expectFailure({ ...base, key: "a".repeat(1025) }).field).toBe("key");
    expect(expectSuccess({ ...base, key: `${"a".repeat(1016)}.tfstate` }).key).toHaveLength(1024);

    expect(expectFailure({ ...base, region: "" }).field).toBe("region");
    expect(expectFailure({ ...base, region: "not-a-region" }).field).toBe("region");
    expect(expectFailure({ ...base, profile: "bad profile" }).field).toBe("profile");
    expect(expectFailure({ ...base, roleArn: "not-an-arn" }).field).toBe("roleArn");
    expect(expectFailure({ ...base, roleArn: "arn:aws:iam::123:role/x" }).field).toBe("roleArn");
    expect(expectFailure({ ...base, kmsKeyId: "not a key" }).field).toBe("kmsKeyId");
    expect(expectFailure({ ...base, workspaceKeyPrefix: "/env" }).field).toBe("workspaceKeyPrefix");
    expect(expectFailure({ ...base, lockMode: "dynamodb", dynamodbTable: "" }).field).toBe(
      "dynamodbTable",
    );
    expect(expectFailure({ ...base, lockMode: "dynamodb", dynamodbTable: "x" }).field).toBe(
      "dynamodbTable",
    );
    expect(
      (expectFailure({ ...base, lockMode: "none" as unknown as "native" }) as BackendFailure).field,
    ).toBe("lockMode");
    expect(
      (expectFailure({ ...base, encrypt: "yes" as unknown as boolean }) as BackendFailure).field,
    ).toBe("encrypt");
    expect(
      (expectFailure({ ...base, bucket: 42 as unknown as string }) as BackendFailure).field,
    ).toBe("bucket");
  });

  it("handles Unicode and shell-sensitive keys without breaking HCL, JSON, or the script", () => {
    const unicodeKey = "团队/生产/terraform.tfstate";
    const unicode = expectSuccess({
      bucket: SAMPLE_BUCKET,
      key: unicodeKey,
      region: SAMPLE_REGION,
    });
    expect(unicode.key).toBe(unicodeKey);
    expect(unicode.backendText).toContain(JSON.stringify(unicodeKey));
    const parsed = JSON.parse(unicode.iamPolicyText) as {
      Statement: Array<{ Resource: string }>;
    };
    expect(parsed.Statement[1].Resource).toBe(`arn:aws:s3:::${SAMPLE_BUCKET}/${unicodeKey}`);
    expect(parsed.Statement[2].Resource).toBe(`arn:aws:s3:::${SAMPLE_BUCKET}/${unicodeKey}.tflock`);
    expect(unicode.verdict).toBe("pass");

    const shellSensitiveKey = "it's/$(id)/terraform.tfstate";
    const sensitive = expectSuccess({
      bucket: SAMPLE_BUCKET,
      key: shellSensitiveKey,
      region: SAMPLE_REGION,
    });
    expect(sensitive.backendText).toContain(JSON.stringify(shellSensitiveKey));
    expect(sensitive.bootstrapText).toContain(`# Remote state key: ${shellSensitiveKey}`);
    expect(sensitive.bootstrapText).toContain("set -euo pipefail");
    expect(() => JSON.parse(sensitive.iamPolicyText)).not.toThrow();
  });

  it("formats failures with their field and handles a missing input object", () => {
    expect(formatBackendFailure({ ok: false, error: "Bad bucket", field: "bucket" })).toBe(
      "Bad bucket (bucket)",
    );
    expect(formatBackendFailure({ ok: false, error: "Bad line", line: 2, column: 4 })).toBe(
      "Bad line (line 2, column 4)",
    );
    const empty = expectFailure({});
    expect(empty.field).toBe("bucket");
  });
});
