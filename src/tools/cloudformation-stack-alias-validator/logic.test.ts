import { describe, expect, it } from "vitest";
import {
  ALIAS_MAX_LENGTH,
  type AliasValidationRequest,
  type AliasValidationSuccess,
  MAX_IAM_CHARS,
  MAX_IAM_STATEMENTS,
  MAX_STACK_ENTRIES,
  SAMPLE_ACCOUNT_ID,
  SAMPLE_ACTIVE_ALIASES,
  SAMPLE_ALIAS_NAME,
  SAMPLE_EXISTING_ALIAS,
  SAMPLE_EXISTING_STACKS,
  SAMPLE_IAM_POLICY,
  SAMPLE_REGION,
  SAMPLE_STACK_ARN,
  SAMPLE_STACK_NAME,
  validateStackAlias,
} from "./logic";

function runSample(overrides: Partial<AliasValidationRequest> = {}) {
  return validateStackAlias({
    stackName: SAMPLE_STACK_NAME,
    aliasName: SAMPLE_ALIAS_NAME,
    stackArn: SAMPLE_STACK_ARN,
    existingAlias: SAMPLE_EXISTING_ALIAS,
    existingStacks: SAMPLE_EXISTING_STACKS,
    activeAliases: SAMPLE_ACTIVE_ALIASES,
    region: SAMPLE_REGION,
    accountId: SAMPLE_ACCOUNT_ID,
    iamPolicy: SAMPLE_IAM_POLICY,
    ...overrides,
  });
}

function expectSuccess(result: ReturnType<typeof validateStackAlias>): AliasValidationSuccess {
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(`Expected success, got: ${result.error}`);
  return result;
}

function codes(findings: { code: string }[]): string[] {
  return findings.map((finding) => finding.code);
}

function minimal(overrides: Partial<AliasValidationRequest> = {}): AliasValidationRequest {
  return {
    stackName: "legacy-app",
    aliasName: "prod-app",
    region: "us-east-1",
    accountId: "123456789012",
    ...overrides,
  };
}

function runMinimal(overrides: Partial<AliasValidationRequest> = {}) {
  return validateStackAlias(minimal(overrides));
}

describe("cloudformation-stack-alias-validator logic", () => {
  it("validates the sample migration and audits the pasted policy", () => {
    const result = expectSuccess(runSample());

    expect(result.alias.valid).toBe(true);
    expect(result.stack.name).toBe(SAMPLE_STACK_NAME);
    expect(result.stack.region).toBe("us-east-1");
    expect(result.stack.accountId).toBe("123456789012");
    expect(result.stack.partition).toBe("aws");
    expect(result.stack.stackArnPattern).toBe(
      "arn:aws:cloudformation:us-east-1:123456789012:stack/poc-orders-db/*",
    );
    expect(result.stack.existingAlias).toBe("legacy-orders-db");
    expect(result.stats.blocked).toBe(false);
    expect(result.stats.aliasErrors).toBe(0);
    expect(result.stats.iamErrors).toBe(1);
    expect(result.stats.iamStatements).toBe(2);

    expect(codes(result.aliasFindings)).toContain("alias-format");
    expect(codes(result.aliasFindings)).toContain("validation-error-existing-stack");
    expect(codes(result.aliasFindings)).toContain("already-exists-active-alias");
    expect(codes(result.aliasFindings)).toContain("limit-exceeded-two-step");
    expect(codes(result.aliasFindings)).toContain("createstack-reserved");

    const aliasTrap = result.iamFindings.find(
      (finding) => finding.code === "iam-alias-in-resource",
    );
    expect(aliasTrap?.severity).toBe("error");
    expect(aliasTrap?.message).toContain("AliasScopedWrong");
    expect(aliasTrap?.message).toContain("grants zero access");
    expect(aliasTrap?.fix).toContain("stack/poc-orders-db/*");
    expect(codes(result.iamFindings)).toContain("iam-stack-arn-scoped");

    expect(result.validationText).toContain("Status: ALIAS READY");
    expect(result.validationText).toContain("Target alias: prod-orders-db (14 characters)");
    expect(result.validationText).toContain("[ERROR] iam-alias-in-resource");

    expect(result.scriptSetAlias.startsWith("#!/usr/bin/env bash")).toBe(true);
    expect(result.scriptSetAlias).toContain(
      'set-alias --stack-name "$STACK_REF" --alias-name "$ALIAS_NAME"',
    );
    expect(result.scriptSetAlias).toContain('remove-alias --alias-name "$CURRENT_ALIAS"');
    expect(result.scriptSetAlias).toContain(`STACK_REF='${SAMPLE_STACK_ARN}'`);
    expect(result.scriptSetAlias).not.toContain("exit 1");

    expect(result.scriptDrift.startsWith("#!/usr/bin/env bash")).toBe(true);
    expect(result.scriptDrift).toContain("detect-stack-drift");
    expect(result.scriptDrift).toContain('TARGET="$ALIAS_NAME"');
    expect(result.scriptDrift).toContain("describe-stack-drift-detection-status");
    expect(result.scriptDrift).toContain("describe-stack-resource-drifts");

    const policy = JSON.parse(result.iamPolicyText) as {
      Version: string;
      Statement: { Sid: string; Action: string[]; Resource: string }[];
    };
    expect(policy.Version).toBe("2012-10-17");
    const manage = policy.Statement.find((statement) => statement.Sid === "ManageStackAlias");
    expect(manage?.Action).toEqual(["cloudformation:SetAlias", "cloudformation:RemoveAlias"]);
    expect(manage?.Resource).toBe(result.stack.stackArnPattern);
    const driftStatus = policy.Statement.find(
      (statement) => statement.Sid === "DriftStatusGlobalActions",
    );
    expect(driftStatus?.Resource).toBe("*");
    expect(driftStatus?.Action).toContain("cloudformation:DescribeStackDriftDetectionStatus");
    expect(driftStatus?.Action).toContain("cloudformation:BatchDescribeTypeConfigurations");
  });

  it("ships a generated IAM policy that passes its own audit with no errors or warnings", () => {
    const first = expectSuccess(runSample({ iamPolicy: "" }));
    const second = expectSuccess(
      runSample({ iamPolicy: first.iamPolicyText, activeAliases: "", existingAlias: "" }),
    );
    expect(second.stats.iamErrors).toBe(0);
    expect(second.stats.iamWarnings).toBe(0);
    expect(second.stats.statementsAudited).toBe(3);
    expect(codes(second.iamFindings)).toContain("iam-global-actions-resource");
    expect(codes(second.iamFindings)).toContain("iam-policy-clean");
  });

  it("reports a skipped IAM audit when no policy is pasted", () => {
    const result = expectSuccess(runSample({ iamPolicy: "   \n" }));
    expect(result.stats.iamErrors).toBe(0);
    expect(result.stats.iamWarnings).toBe(0);
    expect(codes(result.iamFindings)).toEqual(["iam-audit-skipped"]);
    expect(result.iamPolicyText).toContain("cloudformation:SetAlias");
  });

  it("rejects empty and missing names", () => {
    const noStack = validateStackAlias({ aliasName: "prod-app" });
    expect(noStack.ok).toBe(false);
    if (!noStack.ok) {
      expect(noStack.field).toBe("stackName");
      expect(noStack.error).toContain("stack name");
    }
    const noAlias = validateStackAlias({ stackName: "legacy-app", aliasName: "   " });
    expect(noAlias.ok).toBe(false);
    if (!noAlias.ok) {
      expect(noAlias.field).toBe("aliasName");
      expect(noAlias.error).toContain("alias name");
    }
    const bothWhite = validateStackAlias({ stackName: " ", aliasName: " " });
    expect(bothWhite.ok).toBe(false);
  });

  it("enforces the alias pattern including length, leading characters, and Unicode", () => {
    const oneChar = expectSuccess(runMinimal({ aliasName: "a" }));
    expect(oneChar.alias.valid).toBe(true);

    const maxChars = "a" + "b".repeat(ALIAS_MAX_LENGTH - 1);
    const boundary = expectSuccess(runMinimal({ aliasName: maxChars }));
    expect(boundary.alias.length).toBe(128);
    expect(boundary.alias.valid).toBe(true);
    expect(boundary.stats.blocked).toBe(false);

    const tooLong = expectSuccess(runMinimal({ aliasName: "a" + "b".repeat(ALIAS_MAX_LENGTH) }));
    expect(tooLong.alias.valid).toBe(false);
    expect(tooLong.stats.blocked).toBe(true);
    expect(tooLong.scriptSetAlias).toContain("BLOCKED");
    expect(tooLong.scriptSetAlias).toContain("exit 1");
    expect(tooLong.scriptDrift).toContain('TARGET="$STACK_REF"');

    for (const bad of [
      "1prod",
      "-prod",
      "prod_orders",
      "prod.orders",
      "prod orders",
      "café-prod",
      "prod-🚀",
    ]) {
      const result = expectSuccess(runMinimal({ aliasName: bad }));
      expect(result.alias.valid).toBe(false);
      const finding = result.aliasFindings.find((item) => item.code === "alias-format");
      expect(finding?.severity).toBe("error");
      expect(result.stats.blocked).toBe(true);
    }

    const unicode = expectSuccess(runMinimal({ aliasName: "café-prod" }));
    const unicodeFinding = unicode.aliasFindings.find((item) => item.code === "alias-format");
    expect(unicodeFinding?.message).toContain("invalid");
    expect(unicode.validationText).toContain("ASCII letters");
  });

  it("maps alias collisions with existing stacks to ValidationError and stays case-sensitive", () => {
    const ownName = expectSuccess(runMinimal({ aliasName: "legacy-app" }));
    const ownFinding = ownName.aliasFindings.find(
      (finding) => finding.code === "validation-error-existing-stack",
    );
    expect(ownFinding?.severity).toBe("error");
    expect(ownFinding?.message).toContain("ValidationError");
    expect(ownName.stats.blocked).toBe(true);

    const listed = expectSuccess(
      runMinimal({
        existingStacks: "# inventory\nother-stack, prod-app\nfinal-stack",
      }),
    );
    const listedFinding = listed.aliasFindings.find(
      (finding) => finding.code === "validation-error-existing-stack",
    );
    expect(listedFinding?.message).toContain('matches existing stack name "prod-app"');
    expect(listedFinding?.message).toContain("ValidationError");

    const caseDifferent = expectSuccess(
      runMinimal({ aliasName: "Prod-App", existingStacks: "prod-app\nother-stack" }),
    );
    const caseFinding = caseDifferent.aliasFindings.find(
      (finding) => finding.code === "validation-error-existing-stack",
    );
    expect(caseFinding?.severity).toBe("ok");
    expect(caseDifferent.stats.blocked).toBe(false);
  });

  it("maps an alias owned by another stack to AlreadyExistsException and handles reserve notes", () => {
    const foreign = expectSuccess(
      runMinimal({ activeAliases: "legacy-alias | legacy-app\nprod-app | orders-api" }),
    );
    const finding = foreign.aliasFindings.find(
      (item) => item.code === "already-exists-active-alias",
    );
    expect(finding?.severity).toBe("error");
    expect(finding?.message).toContain('stack "orders-api"');
    expect(finding?.message).toContain("AlreadyExistsException");

    const plain = expectSuccess(runMinimal({ activeAliases: "prod-app" }));
    const plainFinding = plain.aliasFindings.find(
      (item) => item.code === "already-exists-active-alias",
    );
    expect(plainFinding?.severity).toBe("error");
    expect(plainFinding?.message).toContain("unknown stack");

    const reserved = expectSuccess(runMinimal());
    const reserveNote = reserved.aliasFindings.find((item) => item.code === "createstack-reserved");
    expect(reserveNote?.message).toContain("CreateStack");
    expect(reserveNote?.message).toContain("AlreadyExistsException");
  });

  it("derives the current alias from inventory and skips SetAlias when the alias already matches", () => {
    const derived = expectSuccess(
      runMinimal({ existingAlias: "", activeAliases: "prod-app | legacy-app" }),
    );
    expect(derived.stack.existingAlias).toBe("prod-app");
    expect(codes(derived.aliasFindings)).toContain("existing-alias-derived");
    const limitFinding = derived.aliasFindings.find((item) => item.code === "alias-already-set");
    expect(limitFinding?.severity).toBe("ok");
    expect(limitFinding?.message).toContain("LimitExceededException");
    expect(derived.stats.blocked).toBe(false);
    expect(derived.scriptSetAlias).toContain('if [ "$CURRENT_ALIAS" = "$ALIAS_NAME" ]');

    const twoStep = expectSuccess(
      runMinimal({
        aliasName: "new-alias",
        existingAlias: "old-alias",
        activeAliases: "old-alias | legacy-app",
      }),
    );
    const twoStepFinding = twoStep.aliasFindings.find(
      (item) => item.code === "limit-exceeded-two-step",
    );
    expect(twoStepFinding?.severity).toBe("warn");
    expect(twoStepFinding?.message).toContain("LimitExceededException");
    expect(twoStep.scriptSetAlias).toContain('remove-alias --alias-name "$CURRENT_ALIAS"');
    expect(twoStep.scriptSetAlias.indexOf("remove-alias")).toBeLessThan(
      twoStep.scriptSetAlias.indexOf("set-alias --stack-name"),
    );
    expect(twoStep.stats.blocked).toBe(false);
  });

  it("parses stack ARNs, warns on mismatches, and validates region and account fallbacks", () => {
    const valid = expectSuccess(
      runMinimal({
        stackName: SAMPLE_STACK_NAME,
        aliasName: SAMPLE_ALIAS_NAME,
        stackArn: SAMPLE_STACK_ARN,
      }),
    );
    expect(valid.stats.aliasErrors).toBe(0);
    expect(valid.stack.arnProvided).toBe(true);
    expect(valid.scriptSetAlias).toContain(`STACK_REF='${SAMPLE_STACK_ARN}'`);
    expect(valid.scriptSetAlias).toContain("STACK_NAME='poc-orders-db'");

    const invalidArn = expectSuccess(
      runMinimal({ stackArn: "arn:aws:cloudformation:us-east-1:123456789012:stack/legacy-app" }),
    );
    const invalidFinding = invalidArn.aliasFindings.find(
      (item) => item.code === "stack-arn-invalid",
    );
    expect(invalidFinding?.severity).toBe("error");
    expect(invalidArn.stats.blocked).toBe(true);
    expect(invalidArn.scriptSetAlias).toContain("exit 1");

    const mismatch = expectSuccess(
      runMinimal({ stackArn: SAMPLE_STACK_ARN, stackName: "other-stack", aliasName: "prod-other" }),
    );
    const mismatchFinding = mismatch.aliasFindings.find(
      (item) => item.code === "stack-arn-mismatch",
    );
    expect(mismatchFinding?.severity).toBe("error");
    expect(mismatchFinding?.message).toContain('belongs to stack "poc-orders-db"');
    expect(mismatch.stats.blocked).toBe(true);

    const arnWins = expectSuccess(
      runMinimal({
        stackArn: SAMPLE_STACK_ARN,
        stackName: "poc-orders-db",
        aliasName: "prod-orders-db",
        region: "eu-west-1",
        accountId: "999999999999",
      }),
    );
    expect(arnWins.stack.region).toBe("us-east-1");
    expect(arnWins.stack.accountId).toBe("123456789012");
    expect(
      arnWins.aliasFindings.find((item) => item.code === "arn-region-mismatch")?.severity,
    ).toBe("warn");
    expect(
      arnWins.aliasFindings.find((item) => item.code === "arn-account-mismatch")?.severity,
    ).toBe("warn");
    expect(
      arnWins.aliasFindings.find((item) => item.code === "arn-region-mismatch")?.message,
    ).toContain("ARN region is used");

    const assumed = expectSuccess(runMinimal({ region: "", accountId: "" }));
    expect(assumed.stack.region).toBe("us-east-1");
    expect(assumed.stack.accountId).toBe("123456789012");
    expect(codes(assumed.aliasFindings)).toContain("region-assumed");
    expect(codes(assumed.aliasFindings)).toContain("account-assumed");

    const gov = expectSuccess(runMinimal({ region: "us-gov-west-1" }));
    expect(gov.stack.partition).toBe("aws-us-gov");
    expect(gov.stack.stackArnPattern).toContain("arn:aws-us-gov:cloudformation:us-gov-west-1:");
    expect(gov.iamPolicyText).toContain(
      "arn:aws-us-gov:cloudformation:us-gov-west-1:123456789012:stack/legacy-app/*",
    );

    const china = expectSuccess(runMinimal({ region: "cn-north-1" }));
    expect(china.stack.partition).toBe("aws-cn");

    const badRegion = expectSuccess(runMinimal({ region: "mars-1" }));
    expect(badRegion.aliasFindings.find((item) => item.code === "region-invalid")?.severity).toBe(
      "error",
    );
    expect(badRegion.stats.blocked).toBe(true);

    const badAccount = expectSuccess(runMinimal({ accountId: "123" }));
    expect(badAccount.aliasFindings.find((item) => item.code === "account-invalid")?.severity).toBe(
      "error",
    );
    expect(badAccount.stats.blocked).toBe(true);
  });

  it("rejects invalid stack names and invalid existing alias values", () => {
    const badStack = expectSuccess(runMinimal({ stackName: "1bad_name", aliasName: "prod-app" }));
    const finding = badStack.aliasFindings.find((item) => item.code === "stack-name-invalid");
    expect(finding?.severity).toBe("error");
    expect(badStack.stats.blocked).toBe(true);
    expect(badStack.scriptSetAlias).toContain("BLOCKED");

    const badExisting = expectSuccess(
      runMinimal({ existingAlias: "old_alias", aliasName: "new-alias" }),
    );
    expect(
      badExisting.aliasFindings.find((item) => item.code === "existing-alias-format")?.severity,
    ).toBe("warn");
  });

  it("rejects malformed IAM JSON with a line and column, and rejects bad policy shapes", () => {
    const malformed = validateStackAlias(
      minimal({
        iamPolicy: '{\n  "Version": "2012-10-17",\n  "Statement": [\n    {"Effect": }\n  ]\n}',
      }),
    );
    expect(malformed.ok).toBe(false);
    if (!malformed.ok) {
      expect(malformed.field).toBe("iamPolicy");
      expect(malformed.error).toContain("not valid JSON");
      expect(malformed.line).toBe(4);
      expect(malformed.column).toBeGreaterThan(0);
    }

    const arrayPolicy = validateStackAlias(minimal({ iamPolicy: "[]" }));
    expect(arrayPolicy.ok).toBe(false);

    const missingStatement = validateStackAlias(minimal({ iamPolicy: '{"Version":"2012-10-17"}' }));
    expect(missingStatement.ok).toBe(false);
    if (!missingStatement.ok) expect(missingStatement.error).toContain("Statement");

    const emptyStatement = validateStackAlias(minimal({ iamPolicy: '{"Statement":[]}' }));
    expect(emptyStatement.ok).toBe(false);

    const badItem = validateStackAlias(minimal({ iamPolicy: '{"Statement":["nope"]}' }));
    expect(badItem.ok).toBe(false);

    const singleObject = expectSuccess(
      runMinimal({
        iamPolicy:
          '{"Version":"2012-10-17","Statement":{"Effect":"Allow","Action":"cloudformation:DescribeStacks","Resource":"arn:aws:cloudformation:us-east-1:123456789012:stack/legacy-app/*"}}',
      }),
    );
    expect(singleObject.stats.iamStatements).toBe(1);
    expect(singleObject.stats.iamErrors).toBe(0);
  });

  it("flags alias names in Resource for Allow and Deny, plus missing IDs, other stacks, and wildcards", () => {
    const denyPolicy = JSON.stringify({
      Version: "2012-10-17",
      Statement: [
        {
          Sid: "DenyOnAlias",
          Effect: "Deny",
          Action: ["cloudformation:DeleteStack"],
          Resource: "prod-app",
        },
        {
          Sid: "AllowAliasArn",
          Effect: "Allow",
          Action: ["cloudformation:DescribeStacks"],
          Resource: "arn:aws:cloudformation:us-east-1:123456789012:stack/prod-app/*",
        },
        {
          Sid: "MissingId",
          Effect: "Allow",
          Action: ["cloudformation:UpdateStack"],
          Resource: "arn:aws:cloudformation:us-east-1:123456789012:stack/legacy-app",
        },
        {
          Sid: "OtherStack",
          Effect: "Allow",
          Action: ["cloudformation:UpdateStack"],
          Resource: "arn:aws:cloudformation:us-east-1:123456789012:stack/other-app/*",
        },
        {
          Sid: "WildScoped",
          Effect: "Allow",
          Action: ["cloudformation:SetAlias"],
          Resource: "*",
        },
        {
          Sid: "WildAction",
          Effect: "Allow",
          Action: "cloudformation:*",
          Resource: "arn:aws:cloudformation:us-east-1:123456789012:stack/legacy-app/*",
        },
        {
          Sid: "GlobalAllowed",
          Effect: "Allow",
          Action: ["cloudformation:DescribeStackDriftDetectionStatus"],
          Resource: "*",
        },
        {
          Sid: "Unrelated",
          Effect: "Allow",
          Action: ["s3:GetObject"],
          Resource: "arn:aws:s3:::prod-app/*",
        },
      ],
    });
    const result = expectSuccess(runMinimal({ iamPolicy: denyPolicy }));

    const aliasErrors = result.iamFindings.filter((item) => item.code === "iam-alias-in-resource");
    expect(aliasErrors).toHaveLength(2);
    expect(aliasErrors[0].message).toContain("DenyOnAlias");
    expect(aliasErrors[0].message).toContain("never restricts access");
    expect(aliasErrors[1].message).toContain("AllowAliasArn");

    expect(
      result.iamFindings.find((item) => item.code === "iam-stack-arn-missing-id")?.message,
    ).toContain("MissingId");
    expect(
      result.iamFindings.find((item) => item.code === "iam-other-stack-resource")?.message,
    ).toContain('"other-app"');
    expect(
      result.iamFindings.find((item) => item.code === "iam-wildcard-resource")?.message,
    ).toContain("WildScoped");
    expect(
      result.iamFindings.find((item) => item.code === "iam-wildcard-action")?.message,
    ).toContain("WildAction");
    expect(
      result.iamFindings.find((item) => item.code === "iam-global-actions-resource")?.message,
    ).toContain("GlobalAllowed");
    expect(result.stats.iamStatements).toBe(8);
    expect(result.stats.statementsAudited).toBe(7);
    expect(result.stats.iamErrors).toBe(2);
  });

  it("warns about invalid effects, missing actions/resources, non-string entries, and old policy versions", () => {
    const policy = JSON.stringify({
      Version: "2008-10-17",
      Statement: [
        { Sid: "BadEffect", Effect: "Maybe", Action: "cloudformation:SetAlias", Resource: "*" },
        { Sid: "NoAction", Effect: "Allow", Resource: "*" },
        { Sid: "NoResource", Effect: "Allow", Action: "cloudformation:DescribeStacks" },
        {
          Sid: "MixedTypes",
          Effect: "Allow",
          Action: ["cloudformation:DescribeStacks", 5],
          Resource: ["arn:aws:cloudformation:us-east-1:123456789012:stack/legacy-app/*", 7],
        },
        {
          Sid: "NonCfn",
          Effect: "Allow",
          Action: "s3:*",
          Resource: "*",
        },
      ],
    });
    const result = expectSuccess(runMinimal({ iamPolicy: policy }));
    expect(codes(result.iamFindings)).toContain("iam-policy-version");
    expect(codes(result.iamFindings)).toContain("iam-effect-invalid");
    expect(codes(result.iamFindings)).toContain("iam-action-missing");
    expect(codes(result.iamFindings)).toContain("iam-resource-missing");
    expect(codes(result.iamFindings)).toContain("iam-action-format");
    expect(codes(result.iamFindings)).toContain("iam-resource-format");
    expect(codes(result.iamFindings)).toContain("iam-stack-arn-scoped");

    const noCfn = expectSuccess(
      runMinimal({
        iamPolicy: JSON.stringify({
          Version: "2012-10-17",
          Statement: [{ Effect: "Allow", Action: "s3:*", Resource: "*" }],
        }),
      }),
    );
    expect(codes(noCfn.iamFindings)).toContain("iam-no-cloudformation-statements");
    expect(noCfn.stats.iamErrors).toBe(0);
  });

  it("handles messy inventory lists, caps, and comments", () => {
    const names = Array.from({ length: MAX_STACK_ENTRIES + 20 }, (_, index) => `stack-${index}`);
    const result = expectSuccess(
      runMinimal({
        existingStacks: `# header\n\n${names.join("\n")}`,
        activeAliases: "# aliases\n old-alias = legacy-app \n\nweird",
      }),
    );
    expect(codes(result.aliasFindings)).toContain("inventory-warning");
    const capWarning = result.aliasFindings.find(
      (item) => item.code === "inventory-warning" && item.message.includes("capped"),
    );
    expect(capWarning).toBeDefined();
    expect(result.stack.existingAlias).toBe("old-alias");

    const inline = expectSuccess(runMinimal({ existingStacks: "one-stack, prod-app , two-stack" }));
    expect(
      inline.aliasFindings.find((item) => item.code === "validation-error-existing-stack")
        ?.severity,
    ).toBe("error");
  });

  it("enforces IAM size and statement limits", () => {
    const tooLong = validateStackAlias(
      minimal({ iamPolicy: `{"Statement":"${"x".repeat(MAX_IAM_CHARS)}"}` }),
    );
    expect(tooLong.ok).toBe(false);
    if (!tooLong.ok) {
      expect(tooLong.field).toBe("iamPolicy");
      expect(tooLong.error).toContain("limit");
    }

    const tooManyStatements = JSON.stringify({
      Statement: Array.from({ length: MAX_IAM_STATEMENTS + 1 }, () => ({
        Effect: "Allow",
        Action: "cloudformation:DescribeStacks",
        Resource: "*",
      })),
    });
    const tooMany = validateStackAlias(minimal({ iamPolicy: tooManyStatements }));
    expect(tooMany.ok).toBe(false);
    if (!tooMany.ok) expect(tooMany.error).toContain("statement limit");

    const oversizedList = validateStackAlias(minimal({ existingStacks: "a".repeat(50_001) }));
    expect(oversizedList.ok).toBe(false);
    if (!oversizedList.ok) expect(oversizedList.error).toContain("character limit");
  });

  it("keeps quotes and Unicode inside inputs from breaking the generated shell scripts", () => {
    const result = expectSuccess(
      runMinimal({
        aliasName: "prod-app",
        existingStacks: "stack-café\nconstruct-🚀",
        iamPolicy: JSON.stringify({
          Version: "2012-10-17",
          Statement: [
            {
              Sid: "Sid-é",
              Effect: "Allow",
              Action: "cloudformation:DescribeStacks",
              Resource: "arn:aws:cloudformation:us-east-1:123456789012:stack/prod-app/*",
            },
          ],
        }),
      }),
    );
    expect(result.stats.iamErrors).toBe(1);
    expect(result.iamFindings[0].message).toContain("Sid-é");

    const quoted = expectSuccess(runMinimal({ aliasName: "prod'quote" }));
    expect(quoted.stats.blocked).toBe(true);
    expect(quoted.scriptSetAlias).toContain("BLOCKED");

    const noShellInjection = expectSuccess(
      runMinimal({ stackName: "legacy-app", aliasName: "prod-app", existingAlias: "old-alias" }),
    );
    expect(noShellInjection.scriptDrift).not.toContain("$({");
    expect(noShellInjection.scriptSetAlias).toContain("REGION='us-east-1'");
  });
});
