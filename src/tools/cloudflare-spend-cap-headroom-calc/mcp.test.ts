import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { toolDefinition } from "./mcp";

describe("cloudflare-spend-cap-headroom-calc MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "cloudflare-spend-cap-headroom-calc")).toEqual(
      [],
    );
  });

  it("returns headroom math, blast radius, and commands for the Durable Objects example", async () => {
    const result = await toolDefinition.execute({
      product: "durable_objects",
      budgetUsd: 100,
      currentSpendUsd: 14.2,
      burnRateUsdPerHour: 24,
      lagMinutes: 10,
      safetyMarginPct: 10,
      policyAction: "usage_block",
      notificationEmail: "billing@example.com",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const payload = JSON.parse(result.data);
    expect(payload.thresholdCents).toBe(8600);
    expect(payload.recommendedCapUsd).toBe(86);
    expect(payload.worstCaseBillUsd).toBe(90);
    expect(payload.alert80Usd).toBe(68.8);
    expect(payload.policyName).toBe("Durable Objects $86 spending limit");
    expect(payload.requestBody).toMatchObject({
      action: "usage_block",
      enabled: true,
      product_id: "durable_objects",
      threshold_cents: 8600,
      notification_email: "billing@example.com",
    });
    expect(payload.cfCreate).toContain("cf billing spend-policies create");
    expect(payload.cfCreate).toContain("--threshold-cents 8600");
    expect(payload.restCreate).toContain("POST");
    expect(payload.report).toContain("Alarm recovery (7-day rule)");
    expect(result.stats).toMatchObject({
      product: "durable_objects",
      policyAction: "usage_block",
      thresholdCents: 8600,
      worstCaseBillUsd: 90,
    });
  });

  it("uses defaults and supports notification policies with an account ID", async () => {
    const defaults = await toolDefinition.execute({});
    expect(defaults.ok).toBe(true);
    if (defaults.ok) {
      const payload = JSON.parse(defaults.data);
      expect(payload.thresholdCents).toBe(4300);
      expect(payload.warnings.map((warning: { code: string }) => warning.code)).toEqual([
        "no_email_recipient",
        "account_id_env_placeholder",
      ]);
    }

    const alert = await toolDefinition.execute({
      product: "durable_objects",
      budgetUsd: 200,
      currentSpendUsd: 40,
      burnRateUsdPerHour: 20,
      lagMinutes: 10,
      safetyMarginPct: 10,
      policyAction: "notification",
      notificationEmail: "alerts@example.com",
      accountId: "023E105F4ECEF8AD9CA31A8372D0C353",
      policyName: "DO watch",
    });
    expect(alert.ok).toBe(true);
    if (alert.ok) {
      const payload = JSON.parse(alert.data);
      expect(payload.thresholdCents).toBe(17666);
      expect(payload.accountId).toBe("023e105f4ecef8ad9ca31a8372d0c353");
      expect(payload.cfCreate).toContain("--action notification");
      expect(payload.restCreate).toContain(
        "/accounts/023e105f4ecef8ad9ca31a8372d0c353/billing/spend-policies",
      );
      expect(payload.requestBody.name).toBe("DO watch");
    }
  });

  it("rejects malformed, missing-email, oversized, and out-of-range inputs", async () => {
    const nonObject = await toolDefinition.execute(null);
    expect(nonObject.ok).toBe(false);
    if (!nonObject.ok) expect(nonObject.field).toBeUndefined();

    const badProduct = await toolDefinition.execute({ product: "pages" });
    expect(badProduct.ok).toBe(false);
    if (!badProduct.ok) expect(badProduct.field).toBe("product");

    const badNumber = await toolDefinition.execute({ budgetUsd: "50" });
    expect(badNumber.ok).toBe(false);
    if (!badNumber.ok) expect(badNumber.field).toBe("budgetUsd");

    const negativeBudget = await toolDefinition.execute({ budgetUsd: -5 });
    expect(negativeBudget.ok).toBe(false);
    if (!negativeBudget.ok) {
      expect(negativeBudget.field).toBe("budgetUsd");
      expect(negativeBudget.code).toBe("out_of_range");
    }

    const missingEmail = await toolDefinition.execute({ policyAction: "notification" });
    expect(missingEmail.ok).toBe(false);
    if (!missingEmail.ok) {
      expect(missingEmail.field).toBe("notificationEmail");
      expect(missingEmail.code).toBe("email_required");
    }

    const badAccount = await toolDefinition.execute({ accountId: "zone-id" });
    expect(badAccount.ok).toBe(false);
    if (!badAccount.ok) expect(badAccount.code).toBe("invalid_account_id");

    const oversizedName = await toolDefinition.execute({
      policyName: "é".repeat(101),
    });
    expect(oversizedName.ok).toBe(false);
    if (!oversizedName.ok) expect(oversizedName.code).toBe("policy_name_too_long");

    const oversizedPayload = await toolDefinition.execute({
      policyName: "x".repeat(toolDefinition.maxInputBytes + 1),
    });
    expect(oversizedPayload.ok).toBe(false);
    if (!oversizedPayload.ok) expect(oversizedPayload.code).toBe("input_too_large");
  });
});
