import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { SAMPLE_BUCKET, SAMPLE_DYNAMODB_TABLE, SAMPLE_KEY, SAMPLE_REGION } from "./logic";
import { toolDefinition } from "./mcp";

describe("terraform-s3-backend MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "terraform-s3-backend")).toEqual([]);
  });

  it("returns the backend block, bootstrap script, IAM policy, and warnings", async () => {
    const result = await toolDefinition.execute({
      bucket: SAMPLE_BUCKET,
      key: SAMPLE_KEY,
      region: SAMPLE_REGION,
      lockMode: "native",
      profile: "platform-admin",
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      const parsed = JSON.parse(result.data) as {
        backendText: string;
        bootstrapText: string;
        iamPolicyText: string;
        lockMode: string;
        requiredVersion: string;
        verdict: string;
        lockObjectKey: string;
        warnings: Array<{ code: string }>;
        summary: { iamStatementCount: number };
      };
      expect(parsed.backendText).toContain("use_lockfile = true");
      expect(parsed.backendText).toContain('required_version = ">= 1.11"');
      expect(parsed.bootstrapText).toContain("put-bucket-versioning");
      expect(parsed.iamPolicyText).toContain("ManageLockfile");
      expect(parsed.lockMode).toBe("native");
      expect(parsed.requiredVersion).toBe(">= 1.11");
      expect(parsed.lockObjectKey).toBe(`${SAMPLE_KEY}.tflock`);
      expect(parsed.verdict).toBe("pass");
      expect(parsed.summary.iamStatementCount).toBe(3);
      expect(parsed.warnings.some((warning) => warning.code === "NO_KMS_KEY")).toBe(true);
      expect(result.stats?.verdict).toBe("pass");
    }
  });

  it("supports DynamoDB locking and rejects missing lock table names", async () => {
    const dual = await toolDefinition.execute({
      bucket: SAMPLE_BUCKET,
      key: SAMPLE_KEY,
      region: SAMPLE_REGION,
      lockMode: "both",
      dynamodbTable: SAMPLE_DYNAMODB_TABLE,
    });
    expect(dual.ok).toBe(true);
    if (dual.ok) {
      const parsed = JSON.parse(dual.data) as {
        backendText: string;
        warnings: Array<{ code: string }>;
      };
      expect(parsed.backendText).toContain("dynamodb_table");
      expect(parsed.backendText).toMatch(/use_lockfile\s+= true/);
      expect(parsed.warnings.some((warning) => warning.code === "DUAL_LOCKING")).toBe(true);
    }

    const missingTable = await toolDefinition.execute({
      bucket: SAMPLE_BUCKET,
      key: SAMPLE_KEY,
      region: SAMPLE_REGION,
      lockMode: "dynamodb",
    });
    expect(missingTable.ok).toBe(false);
    if (!missingTable.ok) {
      expect(missingTable.field).toBe("dynamodbTable");
      expect(missingTable.error).toContain("required");
    }
  });

  it("rejects malformed arguments and oversized input", async () => {
    const missing = await toolDefinition.execute({ bucket: SAMPLE_BUCKET, key: SAMPLE_KEY });
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      expect(missing.field).toBe("region");
      expect(missing.error).toContain("required");
    }

    const badBucket = await toolDefinition.execute({
      bucket: "UPPER_CASE",
      key: SAMPLE_KEY,
      region: SAMPLE_REGION,
    });
    expect(badBucket.ok).toBe(false);
    if (!badBucket.ok) {
      expect(badBucket.field).toBe("bucket");
      expect(badBucket.error).toContain("lowercase");
    }

    const badMode = await toolDefinition.execute({
      bucket: SAMPLE_BUCKET,
      key: SAMPLE_KEY,
      region: SAMPLE_REGION,
      lockMode: "none",
    });
    expect(badMode.ok).toBe(false);
    if (!badMode.ok) {
      expect(badMode.field).toBe("lockMode");
      expect(badMode.error).toContain("must be one of");
    }

    const nonObject = await toolDefinition.execute(null);
    expect(nonObject.ok).toBe(false);
    if (!nonObject.ok) expect(nonObject.error).toContain("JSON object");

    const tooLarge = await toolDefinition.execute({
      bucket: SAMPLE_BUCKET,
      key: "a".repeat(3000),
      region: SAMPLE_REGION,
    });
    expect(tooLarge.ok).toBe(false);
    if (!tooLarge.ok) {
      expect(tooLarge.error).toContain("at most");
    }
  });
});
