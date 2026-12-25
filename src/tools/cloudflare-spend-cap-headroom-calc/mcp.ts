import type { McpArgResult, McpToolDefinition } from "../../lib/mcp-contract.ts";
import {
  checkCombinedInputBytes,
  fail,
  ok,
  readArguments,
  readEnum,
  readString,
} from "../../lib/mcp-contract.ts";
import {
  calculateSpendCap,
  DEFAULT_INPUT,
  MAX_LAG_MINUTES,
  MAX_SAFETY_MARGIN_PCT,
  MAX_USD,
  POLICY_ACTIONS,
  type PolicyAction,
  PRODUCTS,
  type Product,
} from "./logic.ts";

const MAX_INPUT_BYTES = 4096;

function readNumber(
  args: Record<string, unknown>,
  key: string,
  defaultValue: number,
): McpArgResult<number> {
  const raw = args[key];
  if (raw === undefined || raw === null) return { ok: true, value: defaultValue };
  if (typeof raw !== "number" || !Number.isFinite(raw)) {
    return fail(`"${key}" must be a finite number.`, { field: key });
  }
  return { ok: true, value: raw };
}

export const toolDefinition: McpToolDefinition<string> = {
  name: "cloudflare_spend_cap_headroom_calc",
  slug: "cloudflare-spend-cap-headroom-calc",
  description:
    "Calculate a safe Cloudflare Workers or Durable Objects spend-policy threshold in cents against metering and enforcement lag. Subtracts a lag overspend reserve (peak burn rate times lag minutes) and a safety margin from the monthly budget, flags thresholds at or below current recorded spend or past the 80% alert line, returns account-wide blast-radius notes (including 7-day alarm deletion, open WebSockets, and stored data that keeps billing), and generates cf billing spend-policies create/--dry-run/update/lifecycle commands plus the REST curl request and JSON body.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      product: {
        type: "string",
        enum: [...PRODUCTS],
        default: DEFAULT_INPUT.product,
        description: 'Product whose spend policy is modeled: "workers" or "durable_objects".',
      },
      budgetUsd: {
        type: "number",
        minimum: 0.01,
        maximum: MAX_USD,
        default: DEFAULT_INPUT.budgetUsd,
        description:
          "Monthly target budget in USD for the product's metered usage charges (included usage already deducted).",
      },
      currentSpendUsd: {
        type: "number",
        minimum: 0,
        maximum: MAX_USD,
        default: DEFAULT_INPUT.currentSpendUsd,
        description:
          "Usage charges already recorded in the current subscription billing period, in USD.",
      },
      burnRateUsdPerHour: {
        type: "number",
        minimum: 0,
        maximum: MAX_USD,
        default: DEFAULT_INPUT.burnRateUsdPerHour,
        description:
          "Worst-case peak burn rate in USD per hour during a spike or runaway loop; multiplied by the lag window for the overspend reserve.",
      },
      lagMinutes: {
        type: "number",
        minimum: 0,
        maximum: MAX_LAG_MINUTES,
        default: DEFAULT_INPUT.lagMinutes,
        description:
          "Metering plus enforcement lag to reserve for, in minutes. Defaults to 10, a planning assumption based on Cloudflare's near-real-time-under-10-minutes benchmark; editable up to 1440.",
      },
      safetyMarginPct: {
        type: "number",
        minimum: 0,
        maximum: MAX_SAFETY_MARGIN_PCT,
        default: DEFAULT_INPUT.safetyMarginPct,
        description:
          "Percentage of the monthly budget kept as headroom for estimation error. Defaults to 10.",
      },
      policyAction: {
        type: "string",
        enum: [...POLICY_ACTIONS],
        default: DEFAULT_INPUT.policyAction,
        description:
          '"usage_block" for a hard cap, or "notification" for an email-only alert policy (requires notificationEmail).',
      },
      notificationEmail: {
        type: "string",
        description:
          "Bare email address for 80% and 100% threshold notices. Optional for usage_block (no address sends no email); required for notification.",
      },
      accountId: {
        type: "string",
        description:
          "Optional 32-character Cloudflare account tag (not a zone ID). When omitted, REST commands use $CLOUDFLARE_ACCOUNT_ID.",
      },
      policyName: {
        type: "string",
        description:
          "Optional policy name up to 200 UTF-8 bytes after trimming. When omitted, a name such as 'Durable Objects $86 spending limit' is generated.",
      },
    },
    additionalProperties: false,
  },
  annotations: {
    title: "Cloudflare Spend Cap Headroom Calculator",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const argsResult = readArguments(input);
    if (!argsResult.ok) return argsResult;
    const args = argsResult.args;

    const product = readEnum<Product>(args, "product", PRODUCTS, DEFAULT_INPUT.product);
    if (!product.ok) return product;
    const policyAction = readEnum<PolicyAction>(
      args,
      "policyAction",
      POLICY_ACTIONS,
      DEFAULT_INPUT.policyAction,
    );
    if (!policyAction.ok) return policyAction;

    const budgetUsd = readNumber(args, "budgetUsd", DEFAULT_INPUT.budgetUsd);
    if (!budgetUsd.ok) return budgetUsd;
    const currentSpendUsd = readNumber(args, "currentSpendUsd", DEFAULT_INPUT.currentSpendUsd);
    if (!currentSpendUsd.ok) return currentSpendUsd;
    const burnRateUsdPerHour = readNumber(
      args,
      "burnRateUsdPerHour",
      DEFAULT_INPUT.burnRateUsdPerHour,
    );
    if (!burnRateUsdPerHour.ok) return burnRateUsdPerHour;
    const lagMinutes = readNumber(args, "lagMinutes", DEFAULT_INPUT.lagMinutes);
    if (!lagMinutes.ok) return lagMinutes;
    const safetyMarginPct = readNumber(args, "safetyMarginPct", DEFAULT_INPUT.safetyMarginPct);
    if (!safetyMarginPct.ok) return safetyMarginPct;

    const notificationEmail = readString(args, "notificationEmail");
    if (!notificationEmail.ok) return notificationEmail;
    const accountId = readString(args, "accountId");
    if (!accountId.ok) return accountId;
    const policyName = readString(args, "policyName");
    if (!policyName.ok) return policyName;

    const tooLarge = checkCombinedInputBytes(
      [
        { field: "notificationEmail", value: notificationEmail.value },
        { field: "accountId", value: accountId.value },
        { field: "policyName", value: policyName.value },
      ],
      MAX_INPUT_BYTES,
    );
    if (tooLarge) return tooLarge;

    const result = calculateSpendCap({
      product: product.value,
      budgetUsd: budgetUsd.value,
      currentSpendUsd: currentSpendUsd.value,
      burnRateUsdPerHour: burnRateUsdPerHour.value,
      lagMinutes: lagMinutes.value,
      safetyMarginPct: safetyMarginPct.value,
      policyAction: policyAction.value,
      notificationEmail: notificationEmail.value,
      accountId: accountId.value,
      policyName: policyName.value,
    });

    if (!result.ok) {
      return fail(result.error, {
        field: result.field,
        code: result.code ?? "invalid_input",
      });
    }

    return ok(JSON.stringify(result, null, 2), {
      product: result.product,
      policyAction: result.policyAction,
      thresholdCents: result.thresholdCents,
      recommendedCapUsd: result.recommendedCapUsd,
      worstCaseBillUsd: result.worstCaseBillUsd,
      warnings: result.warnings.length,
    });
  },
};
