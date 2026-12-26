import { Buffer } from "node:buffer";
import { describe, expect, it } from "vitest";
import {
  calculateSpendCap,
  DEFAULT_INPUT,
  formatPercent,
  formatUsd,
  PRESETS,
  type Product,
  SAMPLE_INPUT,
  shellSingleQuote,
  utf8ByteLength,
} from "./logic";

const ACCOUNT_ID = "023e105f4ecef8ad9ca31a8372d0c353";

function expectOk(result: ReturnType<typeof calculateSpendCap>) {
  if (!result.ok) {
    throw new Error(`Expected ok result, got: ${result.error}`);
  }
  return result;
}

function expectFailure(result: ReturnType<typeof calculateSpendCap>) {
  if (result.ok) {
    throw new Error("Expected failure, got ok result");
  }
  return result;
}

describe("calculateSpendCap", () => {
  it("models the Durable Objects WebSocket sample with lag headroom and policy commands", () => {
    const result = expectOk(calculateSpendCap(SAMPLE_INPUT));

    expect(result.product).toBe("durable_objects");
    expect(result.productLabel).toBe("Durable Objects");
    expect(result.policyAction).toBe("usage_block");
    expect(result.policyName).toBe("Durable Objects $86 spending limit");
    expect(result.policyNameBytes).toBe(34);
    expect(result.lagReserveUsd).toBe(4);
    expect(result.safetyMarginUsd).toBe(10);
    expect(result.rawThresholdUsd).toBe(86);
    expect(result.thresholdCents).toBe(8600);
    expect(result.recommendedCapUsd).toBe(86);
    expect(result.worstCaseBillUsd).toBe(90);
    expect(result.budgetHeadroomUsd).toBe(10);
    expect(result.alert80Usd).toBe(68.8);
    expect(result.alert100Usd).toBe(86);
    expect(result.capAboveCurrentSpendUsd).toBe(71.8);
    expect(result.currentSpendSharePct).toBeCloseTo(16.5116, 3);
    expect(result.requestBody).toEqual({
      action: "usage_block",
      enabled: true,
      name: "Durable Objects $86 spending limit",
      notification_email: "billing@example.com",
      product_id: "durable_objects",
      threshold_cents: 8600,
    });
    expect(JSON.parse(result.requestJson)).toEqual(result.requestBody);
    expect(result.requestJson.indexOf('"notification_email"')).toBeLessThan(
      result.requestJson.indexOf('"product_id"'),
    );

    expect(result.cfCreate).toContain("cf billing spend-policies create \\");
    expect(result.cfCreate).toContain("--product-id durable_objects");
    expect(result.cfCreate).toContain("--enabled true");
    expect(result.cfCreate).toContain("--threshold-cents 8600");
    expect(result.cfCreate).toContain("--action usage_block");
    expect(result.cfCreate).toContain("--notification-email 'billing@example.com'");
    expect(result.cfCreate).not.toContain("--dry-run");
    expect(result.cfDryRun.endsWith("  --dry-run")).toBe(true);

    expect(result.cfUpdateTemplate).toContain("cf billing spend-policies get <POLICY_ID>");
    expect(result.cfUpdateTemplate).toContain("--if-match <VERSION>");
    expect(result.cfUpdateTemplate.endsWith("--notification-email 'billing@example.com'")).toBe(
      true,
    );
    expect(result.cfUpdateTemplate.split("\n").at(-1)?.endsWith("\\")).toBe(false);

    expect(result.restCreate).toContain(
      'curl -X POST "https://api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID/billing/spend-policies"',
    );
    expect(result.restCreate).toContain(
      `-d '{"action":"usage_block","enabled":true,"name":"Durable Objects $86 spending limit","notification_email":"billing@example.com","product_id":"durable_objects","threshold_cents":8600}'`,
    );
    expect(result.restList).toContain("curl -s ");
    expect(result.restList).toContain("/billing/spend-policies");
    expect(result.restList).not.toContain("-X POST");
    expect(result.cfLifecycle).toContain("cf billing spend-policies audit <POLICY_ID> --limit 50");
    expect(result.cfLifecycle).toContain(
      "cf billing spend-policies delete <POLICY_ID> --if-match <VERSION>",
    );

    expect(result.warnings.map((warning) => warning.code)).toEqual(["account_id_env_placeholder"]);
    expect(result.blastRadius.sections.map((section) => section.title)).toEqual([
      "What stops at the limit",
      "What keeps billing or runs anyway",
      "Alarm recovery (7-day rule)",
      "Restoring service",
    ]);
    const blastText = result.blastRadius.sections.flatMap((s) => s.items).join(" ");
    expect(blastText).toContain("Exceeded the account's spending cap for Durable Objects.");
    expect(blastText).toContain("WebSocket");
    expect(blastText).toContain("stored data");
    expect(blastText).toContain("more than 7 days ago is deleted");
    expect(blastText).toContain("setAlarm()");

    expect(result.report).toContain("Cloudflare Spend Cap Headroom & cf Policy Generator");
    expect(result.report).toContain("8600 cents = $86.00");
    expect(result.report).toContain("Worst-case blocked bill    : $90.00");
    expect(result.report).toContain("Alarm recovery (7-day rule):");
    expect(result.report).toContain("cf billing spend-policies create \\");
    expect(result.report).toContain("REST API - create");
    expect(result.report).toContain("Account > Billing > Edit token");
    expect(result.report).toContain("key-value storage reads, writes, and deletes");
    expect(result.report).toContain("Updates replace the whole policy (no partial updates)");
    expect(result.report).toContain("keep --notification-email if you want alerts to continue");
  });

  it("normalizes account IDs, trims custom policy names, and produces a clean Workers result", () => {
    const result = expectOk(
      calculateSpendCap({
        ...PRESETS[0].input,
        accountId: "  023E105F4ECEF8AD9CA31A8372D0C353  ",
        policyName: "  Workers cap  ",
      }),
    );

    expect(result.accountId).toBe(ACCOUNT_ID);
    expect(result.accountIdForRest).toBe(ACCOUNT_ID);
    expect(result.policyName).toBe("Workers cap");
    expect(result.policyNameBytes).toBe(11);
    expect(result.lagReserveUsd).toBe(2);
    expect(result.safetyMarginUsd).toBe(5);
    expect(result.thresholdCents).toBe(4300);
    expect(result.recommendedCapUsd).toBe(43);
    expect(result.worstCaseBillUsd).toBe(45);
    expect(result.budgetHeadroomUsd).toBe(5);
    expect(result.alert80Usd).toBe(34.4);
    expect(result.alert100Usd).toBe(43);
    expect(result.warnings).toEqual([]);
    expect(result.restCreate).toContain(`/accounts/${ACCOUNT_ID}/billing/spend-policies`);
    expect(result.restList).toContain(`/accounts/${ACCOUNT_ID}/billing/spend-policies`);
    expect(result.cfCreate).toContain("--name 'Workers cap'");
    expect(result.report).toContain("No threshold, email, or lag-input warnings.");
    expect(result.report).toContain("HTTP visitors receive error 1103");
    const blastText = result.blastRadius.sections.flatMap((s) => s.items).join(" ");
    expect(blastText).toContain("1103");
    expect(blastText).toContain("run_worker_first");
    expect(blastText).toContain("static assets");
    expect(blastText).toContain("renewal date");
  });

  it("handles notification policies, fractional lag reserves, and requires a bare email address", () => {
    const result = expectOk(calculateSpendCap(PRESETS[3].input));

    expect(result.policyAction).toBe("notification");
    expect(result.actionLabel).toBe("notification (email alert only)");
    expect(result.lagReserveUsd).toBeCloseTo(3.3333333333, 9);
    expect(result.rawThresholdUsd).toBeCloseTo(176.6666666667, 9);
    expect(result.thresholdCents).toBe(17666);
    expect(result.recommendedCapUsd).toBe(176.66);
    expect(result.worstCaseBillUsd).toBeCloseTo(179.9933333333, 9);
    expect(result.budgetHeadroomUsd).toBeCloseTo(20.0066666667, 9);
    expect(result.alert80Usd).toBeCloseTo(141.328, 9);
    expect(result.alert100Usd).toBe(176.66);
    expect(result.policyName).toBe("Durable Objects $176.66 email alert");
    expect(result.roundingLossUsd).toBeCloseTo(0.0066666667, 9);
    expect(result.cfCreate).toContain("--action notification");
    expect(result.report).toContain("$141.33 / $176.66");

    const missingEmail = expectFailure(
      calculateSpendCap({ ...PRESETS[3].input, notificationEmail: "   " }),
    );
    expect(missingEmail.field).toBe("notificationEmail");
    expect(missingEmail.code).toBe("email_required");

    const displayName = expectFailure(
      calculateSpendCap({
        ...PRESETS[3].input,
        notificationEmail: "Billing <billing@example.com>",
      }),
    );
    expect(displayName.field).toBe("notificationEmail");
    expect(displayName.code).toBe("invalid_email");
  });

  it("rejects infeasible budgets and enforces numeric boundaries", () => {
    const infeasible = expectFailure(
      calculateSpendCap({
        product: "workers",
        budgetUsd: 5,
        currentSpendUsd: 0,
        burnRateUsdPerHour: 60,
        lagMinutes: 10,
        safetyMarginPct: 10,
        policyAction: "usage_block",
      }),
    );
    expect(infeasible.field).toBe("budgetUsd");
    expect(infeasible.code).toBe("threshold_not_positive");
    expect(infeasible.error).toContain("$5.00");
    expect(infeasible.error).toContain("$10.00");
    expect(infeasible.error).toContain("$0.50");

    const zeroBoundary = expectOk(
      calculateSpendCap({
        product: "workers",
        budgetUsd: 50,
        currentSpendUsd: 0,
        burnRateUsdPerHour: 0,
        lagMinutes: 0,
        safetyMarginPct: 0,
        policyAction: "usage_block",
        notificationEmail: "",
      }),
    );
    expect(zeroBoundary.lagReserveUsd).toBe(0);
    expect(zeroBoundary.thresholdCents).toBe(5000);
    expect(zeroBoundary.worstCaseBillUsd).toBe(50);
    expect(zeroBoundary.budgetHeadroomUsd).toBe(0);
    expect(zeroBoundary.alert80Usd).toBeNull();
    expect(zeroBoundary.alert100Usd).toBeNull();
    expect(zeroBoundary.warnings.map((warning) => warning.code)).toEqual([
      "no_email_recipient",
      "zero_burn_rate",
      "account_id_env_placeholder",
    ]);
    expect(zeroBoundary.requestBody.notification_email).toBeUndefined();
    expect(zeroBoundary.cfCreate).not.toContain("--notification-email");
    expect(zeroBoundary.cfUpdateTemplate.split("\n").at(-1)).toBe("  --action usage_block");
    expect(zeroBoundary.report).toContain("email off");

    const floored = expectOk(
      calculateSpendCap({
        product: "workers",
        budgetUsd: 10,
        currentSpendUsd: 0,
        burnRateUsdPerHour: 1,
        lagMinutes: 10,
        safetyMarginPct: 0,
        policyAction: "usage_block",
      }),
    );
    expect(floored.rawThresholdUsd).toBeCloseTo(9.8333333333, 9);
    expect(floored.thresholdCents).toBe(983);
    expect(floored.recommendedCapUsd).toBe(9.83);
    expect(floored.roundingLossUsd).toBeCloseTo(0.0033333333, 9);
    expect(floored.worstCaseBillUsd).toBeCloseTo(9.9966666667, 9);
    expect(floored.budgetHeadroomUsd).toBeCloseTo(0.0033333333, 9);

    const cases: Array<[Partial<typeof DEFAULT_INPUT>, string, string]> = [
      [{ budgetUsd: 0 }, "budgetUsd", "out_of_range"],
      [{ budgetUsd: -10 }, "budgetUsd", "out_of_range"],
      [{ budgetUsd: 1_000_001 }, "budgetUsd", "out_of_range"],
      [{ budgetUsd: Number.NaN }, "budgetUsd", "invalid_number"],
      [{ budgetUsd: Number.POSITIVE_INFINITY }, "budgetUsd", "invalid_number"],
      [{ currentSpendUsd: -0.01 }, "currentSpendUsd", "out_of_range"],
      [{ currentSpendUsd: 1_000_000.01 }, "currentSpendUsd", "out_of_range"],
      [{ burnRateUsdPerHour: -1 }, "burnRateUsdPerHour", "out_of_range"],
      [{ burnRateUsdPerHour: 1_000_000.01 }, "burnRateUsdPerHour", "out_of_range"],
      [{ lagMinutes: -1 }, "lagMinutes", "out_of_range"],
      [{ lagMinutes: 1441 }, "lagMinutes", "out_of_range"],
      [{ lagMinutes: Number.NaN }, "lagMinutes", "invalid_number"],
      [{ safetyMarginPct: -1 }, "safetyMarginPct", "out_of_range"],
      [{ safetyMarginPct: 91 }, "safetyMarginPct", "out_of_range"],
    ];
    for (const [patch, field, code] of cases) {
      const failure = expectFailure(calculateSpendCap({ ...DEFAULT_INPUT, ...patch }));
      expect(failure.field, JSON.stringify(patch)).toBe(field);
      expect(failure.code, JSON.stringify(patch)).toBe(code);
    }
  });

  it("flags immediate-block risk, past-80% alerts, and silent hard caps", () => {
    const blocked = expectOk(calculateSpendCap({ ...SAMPLE_INPUT, currentSpendUsd: 86 }));
    expect(blocked.warnings).toContainEqual(
      expect.objectContaining({ code: "immediate_block_risk", severity: "critical" }),
    );
    expect(blocked.warnings.some((warning) => warning.code === "already_past_80_alert")).toBe(
      false,
    );
    expect(blocked.report).toContain("[CRITICAL]");

    const alertOnlyBlocked = expectOk(
      calculateSpendCap({ ...PRESETS[3].input, currentSpendUsd: 200 }),
    );
    expect(alertOnlyBlocked.warnings).toContainEqual(
      expect.objectContaining({ code: "immediate_block_risk", severity: "warning" }),
    );

    const past80 = expectOk(calculateSpendCap({ ...SAMPLE_INPUT, currentSpendUsd: 70 }));
    expect(past80.warnings).toContainEqual(
      expect.objectContaining({ code: "already_past_80_alert", severity: "warning" }),
    );
    expect(past80.warnings.some((warning) => warning.code === "immediate_block_risk")).toBe(false);

    const belowThresholds = expectOk(
      calculateSpendCap({ ...SAMPLE_INPUT, currentSpendUsd: 68.79 }),
    );
    expect(belowThresholds.warnings.map((warning) => warning.code)).toEqual([
      "account_id_env_placeholder",
    ]);

    const silent = expectOk(calculateSpendCap({ ...SAMPLE_INPUT, notificationEmail: "" }));
    expect(silent.warnings).toContainEqual(
      expect.objectContaining({ code: "no_email_recipient", severity: "warning" }),
    );
    expect(silent.alert80Usd).toBeNull();
    expect(silent.requestBody.notification_email).toBeUndefined();
  });

  it("validates malformed, empty, and non-string inputs", () => {
    const nullInput = expectFailure(calculateSpendCap(null as unknown as typeof DEFAULT_INPUT));
    expect(nullInput.field).toBe("input");

    const empty = expectFailure(calculateSpendCap({} as typeof DEFAULT_INPUT));
    expect(empty.field).toBe("product");

    const badProduct = expectFailure(
      calculateSpendCap({ ...DEFAULT_INPUT, product: "pages" as Product }),
    );
    expect(badProduct.field).toBe("product");

    const badAction = expectFailure(
      calculateSpendCap({
        ...DEFAULT_INPUT,
        policyAction: "block" as typeof DEFAULT_INPUT.policyAction,
      }),
    );
    expect(badAction.field).toBe("policyAction");

    const badAccountCases = [
      "zone-1234567890abcdef1234567890ab",
      "023e105f4ecef8ad9ca31a8372d0c35",
      "023e105f4ecef8ad9ca31a8372d0c3530",
      "023e105f4ecef8ad9ca31a8372d0c35z",
      "023e105f-4ece-f8ad-9ca3-1a8372d0c353",
    ];
    for (const accountId of badAccountCases) {
      const failure = expectFailure(calculateSpendCap({ ...DEFAULT_INPUT, accountId }));
      expect(failure.field, accountId).toBe("accountId");
      expect(failure.code, accountId).toBe("invalid_account_id");
    }

    const badEmails = [
      "billing@example",
      "billing@example.c",
      "billing@-example.com",
      "billing@example-.com",
      "billing@exa mple.com",
      ".billing@example.com",
      "billing.@example.com",
      "bill..ing@example.com",
      "billing@@example.com",
      "@example.com",
      "billing@",
      "Billing Name <billing@example.com>",
      `${"a".repeat(65)}@example.com`,
      `${"a".repeat(60)}@${"b".repeat(60)}.${"c".repeat(60)}.${"d".repeat(65)}.com`,
    ];
    for (const notificationEmail of badEmails) {
      const failure = expectFailure(calculateSpendCap({ ...DEFAULT_INPUT, notificationEmail }));
      expect(failure.field, notificationEmail).toBe("notificationEmail");
      expect(failure.code, notificationEmail).toBe("invalid_email");
    }

    const trimmedEmail = expectOk(
      calculateSpendCap({ ...DEFAULT_INPUT, notificationEmail: "  billing@example.com " }),
    );
    expect(trimmedEmail.notificationEmail).toBe("billing@example.com");

    const numericName = expectFailure(
      calculateSpendCap({ ...DEFAULT_INPUT, policyName: 42 as unknown as string }),
    );
    expect(numericName.field).toBe("policyName");
    expect(numericName.code).toBe("invalid_string");

    const numericEmail = expectFailure(
      calculateSpendCap({ ...DEFAULT_INPUT, notificationEmail: 42 as unknown as string }),
    );
    expect(numericEmail.field).toBe("notificationEmail");
    expect(numericEmail.code).toBe("invalid_string");

    const numericAccount = expectFailure(
      calculateSpendCap({ ...DEFAULT_INPUT, accountId: 42 as unknown as string }),
    );
    expect(numericAccount.field).toBe("accountId");
    expect(numericAccount.code).toBe("invalid_string");

    const controlName = expectFailure(
      calculateSpendCap({ ...DEFAULT_INPUT, policyName: "Workers\ncap" }),
    );
    expect(controlName.code).toBe("invalid_policy_name");

    const longName = expectFailure(
      calculateSpendCap({ ...DEFAULT_INPUT, policyName: "x".repeat(201) }),
    );
    expect(longName.code).toBe("policy_name_too_long");
    expect(longName.error).toContain("201 bytes");

    const maxName = expectOk(calculateSpendCap({ ...DEFAULT_INPUT, policyName: "x".repeat(200) }));
    expect(maxName.policyNameBytes).toBe(200);
  });

  it("counts UTF-8 bytes, trims names, and shell-quotes single quotes in Unicode names", () => {
    const name = "Café '上限' cap";
    expect(utf8ByteLength(name)).toBe(Buffer.byteLength(name, "utf8"));
    expect(shellSingleQuote("O'Brien")).toBe("'O'\\''Brien'");

    const result = expectOk(calculateSpendCap({ ...DEFAULT_INPUT, policyName: `  ${name}  ` }));
    expect(result.policyName).toBe(name);
    expect(result.policyNameBytes).toBe(Buffer.byteLength(name, "utf8"));
    expect(result.cfCreate).toContain("--name 'Café '\\''上限'\\'' cap'");
    expect(result.restCreate).toContain("'\\''上限'\\''");
    expect(result.requestBody.name).toBe(name);
    expect(result.requestJson).toContain('"name": "Café \'上限\' cap"');

    const emojiOk = expectOk(calculateSpendCap({ ...DEFAULT_INPUT, policyName: "🚀".repeat(50) }));
    expect(emojiOk.policyNameBytes).toBe(200);

    const emojiTooLong = expectFailure(
      calculateSpendCap({ ...DEFAULT_INPUT, policyName: "🚀".repeat(51) }),
    );
    expect(emojiTooLong.code).toBe("policy_name_too_long");
    expect(emojiTooLong.error).toContain("204 bytes");
  });

  it("supports every preset, large budgets, and formatted output helpers", () => {
    const expected: Record<string, number> = {
      "workers-starter": 4300,
      "do-websocket": 8600,
      "runaway-guard": 1875,
      "alert-only-do": 17666,
    };
    for (const preset of PRESETS) {
      const result = expectOk(calculateSpendCap(preset.input));
      expect(result.thresholdCents, preset.id).toBe(expected[preset.id]);
    }

    const runaway = expectOk(calculateSpendCap(PRESETS[2].input));
    expect(runaway.worstCaseBillUsd).toBe(23.75);
    expect(runaway.budgetHeadroomUsd).toBe(1.25);
    expect(runaway.warnings.map((warning) => warning.code)).toEqual([
      "no_email_recipient",
      "account_id_env_placeholder",
    ]);

    const large = expectOk(
      calculateSpendCap({
        ...DEFAULT_INPUT,
        budgetUsd: 1_000_000,
        notificationEmail: "billing@example.com",
        accountId: ACCOUNT_ID,
      }),
    );
    expect(large.thresholdCents).toBe(89_999_800);
    expect(large.recommendedCapUsd).toBe(899_998);
    expect(large.worstCaseBillUsd).toBe(900_000);
    expect(large.budgetHeadroomUsd).toBe(100_000);
    expect(large.policyName).toBe("Workers $899,998 spending limit");
    expect(large.report).toContain("$899,998.00");
    expect(large.requestBody.threshold_cents).toBe(89_999_800);

    expect(formatUsd(899_998)).toBe("$899,998.00");
    expect(formatUsd(-5)).toBe("-$5.00");
    expect(formatUsd(Number.NaN)).toBe("$0.00");
    expect(formatPercent(16.5)).toBe("16.5%");
    expect(formatPercent(10)).toBe("10%");
    expect(formatPercent(0)).toBe("0%");
  });
});
