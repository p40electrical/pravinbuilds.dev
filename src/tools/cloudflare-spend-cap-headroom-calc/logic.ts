export const PRODUCTS = ["workers", "durable_objects"] as const;
export type Product = (typeof PRODUCTS)[number];

export const POLICY_ACTIONS = ["usage_block", "notification"] as const;
export type PolicyAction = (typeof POLICY_ACTIONS)[number];

export const DEFAULT_LAG_MINUTES = 10;
export const MAX_LAG_MINUTES = 1440;
export const MAX_SAFETY_MARGIN_PCT = 90;
export const MAX_USD = 1_000_000;
export const MAX_EMAIL_LENGTH = 254;
export const MAX_POLICY_NAME_BYTES = 200;

export const LAG_BENCHMARK_NOTE =
  'The default 10-minute lag is a planning assumption based on the "near real time (under 10 minutes)" benchmark in Cloudflare\'s Spend Management announcement (December 2026); Cloudflare says reporting and blocking take time, plans to shorten the gap, and does not guarantee a fixed lag.';

export interface SpendCapInput {
  product: Product;
  budgetUsd: number;
  currentSpendUsd: number;
  burnRateUsdPerHour: number;
  lagMinutes: number;
  safetyMarginPct: number;
  policyAction: PolicyAction;
  accountId?: string;
  notificationEmail?: string;
  policyName?: string;
}

export type WarningCode =
  | "immediate_block_risk"
  | "already_past_80_alert"
  | "no_email_recipient"
  | "zero_burn_rate"
  | "account_id_env_placeholder";

export interface SpendCapWarning {
  code: WarningCode;
  severity: "critical" | "warning" | "info";
  message: string;
}

export interface BlastRadiusSection {
  title: string;
  items: string[];
}

export interface BlastRadius {
  product: Product;
  productLabel: string;
  sections: BlastRadiusSection[];
}

export interface SpendPolicyBody {
  action: PolicyAction;
  enabled: boolean;
  name: string;
  notification_email?: string;
  product_id: Product;
  threshold_cents: number;
}

export interface SpendCapResult {
  ok: true;
  product: Product;
  productLabel: string;
  policyAction: PolicyAction;
  actionLabel: string;
  policyName: string;
  policyNameBytes: number;
  accountId: string;
  accountIdForRest: string;
  notificationEmail: string;
  hasEmail: boolean;
  budgetUsd: number;
  currentSpendUsd: number;
  burnRateUsdPerHour: number;
  burnRateUsdPerMinute: number;
  lagMinutes: number;
  lagHours: number;
  safetyMarginPct: number;
  lagReserveUsd: number;
  safetyMarginUsd: number;
  rawThresholdUsd: number;
  thresholdCents: number;
  recommendedCapUsd: number;
  worstCaseBillUsd: number;
  budgetHeadroomUsd: number;
  alert80Usd: number | null;
  alert100Usd: number | null;
  currentSpendSharePct: number;
  capAboveCurrentSpendUsd: number;
  roundingLossUsd: number;
  warnings: SpendCapWarning[];
  blastRadius: BlastRadius;
  requestBody: SpendPolicyBody;
  requestJson: string;
  cfDryRun: string;
  cfCreate: string;
  cfUpdateTemplate: string;
  cfLifecycle: string;
  restCreate: string;
  restList: string;
  report: string;
}

export interface SpendCapFailure {
  ok: false;
  error: string;
  field?: string;
  code?: string;
}

export type SpendCapOutcome = SpendCapResult | SpendCapFailure;

export interface SpendCapPreset {
  id: string;
  label: string;
  hint: string;
  input: SpendCapInput;
}

export const PRODUCT_LABELS: Record<Product, string> = {
  workers: "Workers",
  durable_objects: "Durable Objects",
};

export const ACTION_LABELS: Record<PolicyAction, string> = {
  usage_block: "usage_block (hard cap)",
  notification: "notification (email alert only)",
};

export const DEFAULT_INPUT: SpendCapInput = {
  product: "workers",
  budgetUsd: 50,
  currentSpendUsd: 0,
  burnRateUsdPerHour: 12,
  lagMinutes: DEFAULT_LAG_MINUTES,
  safetyMarginPct: 10,
  policyAction: "usage_block",
  accountId: "",
  notificationEmail: "",
  policyName: "",
};

export const PRESETS: SpendCapPreset[] = [
  {
    id: "workers-starter",
    label: "Workers starter",
    hint: "Workers · $50 budget · $12/hr peak · email alerts on",
    input: {
      product: "workers",
      budgetUsd: 50,
      currentSpendUsd: 0,
      burnRateUsdPerHour: 12,
      lagMinutes: 10,
      safetyMarginPct: 10,
      policyAction: "usage_block",
      accountId: "",
      notificationEmail: "billing@example.com",
      policyName: "",
    },
  },
  {
    id: "do-websocket",
    label: "DO WebSocket app",
    hint: "Durable Objects · $100 budget · $14.20 already spent · $24/hr peak",
    input: {
      product: "durable_objects",
      budgetUsd: 100,
      currentSpendUsd: 14.2,
      burnRateUsdPerHour: 24,
      lagMinutes: 10,
      safetyMarginPct: 10,
      policyAction: "usage_block",
      accountId: "",
      notificationEmail: "billing@example.com",
      policyName: "",
    },
  },
  {
    id: "runaway-guard",
    label: "Runaway spike guard",
    hint: "Workers · $25 budget · $30/hr spike · no email recipient",
    input: {
      product: "workers",
      budgetUsd: 25,
      currentSpendUsd: 3.5,
      burnRateUsdPerHour: 30,
      lagMinutes: 10,
      safetyMarginPct: 5,
      policyAction: "usage_block",
      accountId: "",
      notificationEmail: "",
      policyName: "",
    },
  },
  {
    id: "alert-only-do",
    label: "Alert-only watch",
    hint: "Durable Objects · $200 budget · email alert at 80% and 100%",
    input: {
      product: "durable_objects",
      budgetUsd: 200,
      currentSpendUsd: 40,
      burnRateUsdPerHour: 20,
      lagMinutes: 10,
      safetyMarginPct: 10,
      policyAction: "notification",
      accountId: "",
      notificationEmail: "alerts@example.com",
      policyName: "",
    },
  },
];

export const SAMPLE_PRESET_ID = "do-websocket";
export const SAMPLE_INPUT: SpendCapInput = {
  ...(PRESETS.find((preset) => preset.id === SAMPLE_PRESET_ID)?.input ?? DEFAULT_INPUT),
};

const WORKERS_BLAST_RADIUS: BlastRadiusSection[] = [
  {
    title: "What stops at the limit",
    items: [
      "New Worker invocations across the whole account: incoming HTTP requests, Cron Triggers, Queue consumer invocations, Email Workers, and calls from other Workers or Durable Objects.",
      "HTTP visitors receive error 1103. Rejected invocations are not billed as Worker invocations.",
      "Requests that need Worker code, including routes using run_worker_first, can fail; static assets served without running your Worker stay available.",
    ],
  },
  {
    title: "What keeps working or billing",
    items: [
      "The limit does not delete Workers or assets, and the Workers Paid subscription fee remains payable (it is excluded from the limit).",
      "Durable Objects, Workers KV, R2, Workers AI, and other products keep their own charges; a Workers limit does not apply to them.",
      "A Durable Object can fail when it calls a Worker whose limit has been reached.",
    ],
  },
  {
    title: "Restoring service",
    items: [
      "Raise the limit above current spend, turn the policy off, or remove it; changes can take a few minutes to apply.",
      "The block expires at the start of the next subscription billing period (your renewal date, not the 1st of the month); an enabled limit stays in place for the new period.",
      "Turning the limit off and on again does not reset this period's recorded spend.",
    ],
  },
];

const DURABLE_OBJECTS_BLAST_RADIUS: BlastRadiusSection[] = [
  {
    title: "What stops at the limit",
    items: [
      "New requests through a Durable Object stub, SQL reads and writes, SQLite storage growth, and new setAlarm() calls.",
      "Affected operations can return: Exceeded the account's spending cap for Durable Objects.",
    ],
  },
  {
    title: "What keeps billing or runs anyway",
    items: [
      "Requests already running can keep accruing duration charges.",
      "Messages on WebSocket connections that are already open are not blocked.",
      "Key-value storage operations in legacy key-value-backed objects are not blocked, even though their charges count toward the limit.",
      "Existing stored data keeps incurring storage charges during a pause; stored data is excluded from the limit.",
    ],
  },
  {
    title: "Alarm recovery (7-day rule)",
    items: [
      "Pending alarms are held while the block lasts without using the normal retry budget.",
      "An alarm scheduled more than 7 days ago is deleted while held; reschedule it after service is restored if the work is still needed.",
    ],
  },
  {
    title: "Restoring service",
    items: [
      "Raise the limit above current spend, turn the policy off, or remove it; changes can take a few minutes to apply.",
      "If the Worker that calls your object is also blocked, restore the separate Workers limit too.",
      "The block expires at the next subscription billing period; an enabled limit stays in place for the new period.",
    ],
  },
];

export function buildBlastRadius(product: Product): BlastRadius {
  return {
    product,
    productLabel: PRODUCT_LABELS[product],
    sections: product === "workers" ? WORKERS_BLAST_RADIUS : DURABLE_OBJECTS_BLAST_RADIUS,
  };
}

function fail(error: string, field?: string, code?: string): SpendCapFailure {
  const failure: SpendCapFailure = { ok: false, error };
  if (field !== undefined) failure.field = field;
  if (code !== undefined) failure.code = code;
  return failure;
}

function finiteNumber(
  value: unknown,
  label: string,
  field: string,
): { ok: true; value: number } | SpendCapFailure {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fail(`${label} must be a finite number.`, field, "invalid_number");
  }
  return { ok: true, value };
}

function optionalString(
  value: unknown,
  label: string,
  field: string,
): { ok: true; value: string } | SpendCapFailure {
  if (value === undefined || value === null) return { ok: true, value: "" };
  if (typeof value !== "string") return fail(`${label} must be a string.`, field, "invalid_string");
  return { ok: true, value: value.trim() };
}

export function utf8ByteLength(value: string): number {
  let bytes = 0;
  for (const char of value) {
    const codePoint = char.codePointAt(0) ?? 0;
    if (codePoint <= 0x7f) bytes += 1;
    else if (codePoint <= 0x7ff) bytes += 2;
    else if (codePoint <= 0xffff) bytes += 3;
    else bytes += 4;
  }
  return bytes;
}

export function formatUsd(value: number): string {
  const safe = Number.isFinite(value) ? (Object.is(value, -0) ? 0 : value) : 0;
  const fixed = Math.abs(safe).toFixed(2);
  const [whole, fraction] = fixed.split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${safe < 0 ? "-" : ""}$${grouped}.${fraction}`;
}

export function formatPercent(value: number, digits = 1): string {
  if (!Number.isFinite(value)) return "0%";
  const fixed = value
    .toFixed(digits)
    .replace(/(\.\d*?)0+$/, "$1")
    .replace(/\.$/, "");
  return `${fixed}%`;
}

function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return "0";
  return String(Number(value.toFixed(4)));
}

function formatDollarLabel(cents: number): string {
  const formatted = cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2);
  const [whole, fraction] = formatted.split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return fraction ? `$${grouped}.${fraction}` : `$${grouped}`;
}

export function shellSingleQuote(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`;
}

function hasControlCharacters(value: string): boolean {
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

export function isValidNotificationEmail(value: string): boolean {
  if (value.length === 0 || value.length > MAX_EMAIL_LENGTH) return false;
  const at = value.indexOf("@");
  if (at <= 0 || at !== value.lastIndexOf("@") || at === value.length - 1) return false;
  const local = value.slice(0, at);
  const domain = value.slice(at + 1);
  if (
    local.length > 64 ||
    !/^[A-Za-z0-9._%+-]+$/.test(local) ||
    local.startsWith(".") ||
    local.endsWith(".") ||
    local.includes("..")
  ) {
    return false;
  }
  const labels = domain.split(".");
  if (labels.length < 2) return false;
  const labelsValid = labels.every(
    (label) =>
      label.length > 0 &&
      label.length <= 63 &&
      /^[A-Za-z0-9-]+$/.test(label) &&
      !label.startsWith("-") &&
      !label.endsWith("-"),
  );
  if (!labelsValid) return false;
  return labels[labels.length - 1].length >= 2;
}

function buildRequestJson(requestBody: SpendPolicyBody): string {
  return JSON.stringify(requestBody, null, 2);
}

export function calculateSpendCap(input: SpendCapInput): SpendCapOutcome {
  if (input === null || typeof input !== "object") {
    return fail("Input must be an object.", "input", "invalid_input");
  }
  const raw = input as Partial<SpendCapInput>;

  if (!PRODUCTS.includes(raw.product as Product)) {
    return fail('Product must be "workers" or "durable_objects".', "product", "invalid_product");
  }
  const product = raw.product as Product;

  if (!POLICY_ACTIONS.includes(raw.policyAction as PolicyAction)) {
    return fail(
      'Policy action must be "usage_block" or "notification".',
      "policyAction",
      "invalid_action",
    );
  }
  const policyAction = raw.policyAction as PolicyAction;

  const budget = finiteNumber(raw.budgetUsd, "Monthly budget", "budgetUsd");
  if (!budget.ok) return budget;
  if (budget.value <= 0 || budget.value > MAX_USD) {
    return fail(
      "Monthly budget must be greater than $0.00 and at most $1,000,000.00.",
      "budgetUsd",
      "out_of_range",
    );
  }

  const currentSpend = finiteNumber(raw.currentSpendUsd, "Recorded spend", "currentSpendUsd");
  if (!currentSpend.ok) return currentSpend;
  if (currentSpend.value < 0 || currentSpend.value > MAX_USD) {
    return fail(
      "Recorded spend must be between $0.00 and $1,000,000.00.",
      "currentSpendUsd",
      "out_of_range",
    );
  }

  const burnRate = finiteNumber(raw.burnRateUsdPerHour, "Peak burn rate", "burnRateUsdPerHour");
  if (!burnRate.ok) return burnRate;
  if (burnRate.value < 0 || burnRate.value > MAX_USD) {
    return fail(
      "Peak burn rate must be between $0.00 and $1,000,000.00 per hour.",
      "burnRateUsdPerHour",
      "out_of_range",
    );
  }

  const lag = finiteNumber(raw.lagMinutes, "Metering lag", "lagMinutes");
  if (!lag.ok) return lag;
  if (lag.value < 0 || lag.value > MAX_LAG_MINUTES) {
    return fail("Metering lag must be between 0 and 1,440 minutes.", "lagMinutes", "out_of_range");
  }

  const margin = finiteNumber(raw.safetyMarginPct, "Safety margin", "safetyMarginPct");
  if (!margin.ok) return margin;
  if (margin.value < 0 || margin.value > MAX_SAFETY_MARGIN_PCT) {
    return fail("Safety margin must be between 0% and 90%.", "safetyMarginPct", "out_of_range");
  }

  const accountValue = optionalString(raw.accountId, "Account ID", "accountId");
  if (!accountValue.ok) return accountValue;
  const accountId = accountValue.value.toLowerCase();
  if (accountId.length > 0 && !/^[0-9a-f]{32}$/.test(accountId)) {
    return fail(
      "Account ID must be the 32-character hexadecimal account tag, not a zone ID. Leave it blank to use $CLOUDFLARE_ACCOUNT_ID.",
      "accountId",
      "invalid_account_id",
    );
  }

  const emailValue = optionalString(
    raw.notificationEmail,
    "Notification email",
    "notificationEmail",
  );
  if (!emailValue.ok) return emailValue;
  const notificationEmail = emailValue.value;
  if (notificationEmail.length > 0 && !isValidNotificationEmail(notificationEmail)) {
    return fail(
      "Notification email must be a bare address such as billing@example.com (no display name, spaces, or angle brackets).",
      "notificationEmail",
      "invalid_email",
    );
  }
  if (policyAction === "notification" && notificationEmail.length === 0) {
    return fail(
      "Email alert policies require a notification email address. Add one, or choose usage_block to create a hard cap.",
      "notificationEmail",
      "email_required",
    );
  }

  const nameValue = optionalString(raw.policyName, "Policy name", "policyName");
  if (!nameValue.ok) return nameValue;
  const customName = nameValue.value;
  if (customName.length > 0) {
    if (hasControlCharacters(customName)) {
      return fail(
        "Policy name cannot contain control characters or line breaks.",
        "policyName",
        "invalid_policy_name",
      );
    }
    const customBytes = utf8ByteLength(customName);
    if (customBytes > MAX_POLICY_NAME_BYTES) {
      return fail(
        `Policy name is ${customBytes} bytes after trimming; Cloudflare accepts 1 to ${MAX_POLICY_NAME_BYTES} bytes.`,
        "policyName",
        "policy_name_too_long",
      );
    }
  }

  const budgetUsd = budget.value;
  const currentSpendUsd = currentSpend.value;
  const burnRateUsdPerHour = burnRate.value;
  const lagMinutes = lag.value;
  const safetyMarginPct = margin.value;

  const lagHours = lagMinutes / 60;
  const lagReserveUsd = burnRateUsdPerHour * lagHours;
  const safetyMarginUsd = budgetUsd * (safetyMarginPct / 100);
  const rawThresholdUsd = budgetUsd - lagReserveUsd - safetyMarginUsd;
  const thresholdCents = Math.floor(Number((rawThresholdUsd * 100).toPrecision(12)));

  if (!Number.isFinite(thresholdCents) || thresholdCents < 1) {
    return fail(
      `Budget ${formatUsd(budgetUsd)} leaves no positive threshold after ${formatUsd(lagReserveUsd)} for ${formatNumber(lagMinutes)} min of lag burn and ${formatUsd(safetyMarginUsd)} safety margin. Raise the budget, lower the lag or burn rate, or reduce the safety margin.`,
      "budgetUsd",
      "threshold_not_positive",
    );
  }

  const productLabel = PRODUCT_LABELS[product];
  const recommendedCapUsd = thresholdCents / 100;
  const worstCaseBillUsd = recommendedCapUsd + lagReserveUsd;
  const budgetHeadroomUsd = budgetUsd - worstCaseBillUsd;
  const alert80Usd = (thresholdCents * 80) / 10_000;
  const alert100Usd = recommendedCapUsd;
  const hasEmail = notificationEmail.length > 0;
  const currentSpendSharePct = (currentSpendUsd / recommendedCapUsd) * 100;
  const capAboveCurrentSpendUsd = recommendedCapUsd - currentSpendUsd;
  const roundingLossUsd = Math.max(0, rawThresholdUsd - recommendedCapUsd);

  const autoName = `${productLabel} ${formatDollarLabel(thresholdCents)} ${
    policyAction === "usage_block" ? "spending limit" : "email alert"
  }`;
  const policyName = customName.length > 0 ? customName : autoName;
  const policyNameBytes = utf8ByteLength(policyName);

  const warnings: SpendCapWarning[] = [];

  if (currentSpendUsd >= recommendedCapUsd) {
    if (policyAction === "usage_block") {
      warnings.push({
        code: "immediate_block_risk",
        severity: "critical",
        message: `Recorded spend ${formatUsd(currentSpendUsd)} is at or above the ${formatUsd(recommendedCapUsd)} threshold. Saving this enabled limit can block ${productLabel} as soon as Cloudflare evaluates it; raise the budget, reduce the safety margin, or wait for the next billing period.`,
      });
    } else {
      warnings.push({
        code: "immediate_block_risk",
        severity: "warning",
        message: `Recorded spend ${formatUsd(currentSpendUsd)} is already at or above the ${formatUsd(recommendedCapUsd)} alert threshold, so the 100% notification can fire as soon as the policy is evaluated. No block is applied.`,
      });
    }
  } else if (currentSpendUsd > 0 && currentSpendUsd >= alert80Usd) {
    warnings.push({
      code: "already_past_80_alert",
      severity: "warning",
      message: `Recorded spend ${formatUsd(currentSpendUsd)} is already ${formatPercent(currentSpendSharePct)} of the ${formatUsd(recommendedCapUsd)} threshold, past the 80% alert level (${formatUsd(alert80Usd)}). The next threshold event would be the 100% notice.`,
    });
  }

  if (policyAction === "usage_block" && !hasEmail) {
    warnings.push({
      code: "no_email_recipient",
      severity: "warning",
      message:
        "No notification email is set. A limit without an address sends no email at 80% or 100%; add one to get warning before the block lands.",
    });
  }

  if (burnRateUsdPerHour === 0) {
    warnings.push({
      code: "zero_burn_rate",
      severity: "info",
      message:
        "Peak burn rate is $0.00/hr, so no lag reserve is added. Any real spike during the metering and enforcement window would push spend past the cap.",
    });
  }

  if (accountId.length === 0) {
    warnings.push({
      code: "account_id_env_placeholder",
      severity: "info",
      message:
        "No account ID provided. REST commands use $CLOUDFLARE_ACCOUNT_ID; the cf CLI uses whichever account you selected. Use the account tag, not a zone ID.",
    });
  }

  const accountIdForRest = accountId.length > 0 ? accountId : "$CLOUDFLARE_ACCOUNT_ID";

  const requestBody: SpendPolicyBody = {
    action: policyAction,
    enabled: true,
    name: policyName,
    ...(hasEmail ? { notification_email: notificationEmail } : {}),
    product_id: product,
    threshold_cents: thresholdCents,
  };
  const requestJson = buildRequestJson(requestBody);

  const flagLines = [
    `  --name ${shellSingleQuote(policyName)}`,
    `  --product-id ${product}`,
    "  --enabled true",
    `  --threshold-cents ${thresholdCents}`,
    `  --action ${policyAction}`,
    ...(hasEmail ? [`  --notification-email ${shellSingleQuote(notificationEmail)}`] : []),
  ];

  const cfCreate = ["cf billing spend-policies create", ...flagLines].join(" \\\n");
  const cfDryRun = ["cf billing spend-policies create", ...flagLines, "  --dry-run"].join(" \\\n");
  const cfUpdateTemplate = [
    "cf billing spend-policies get <POLICY_ID>",
    "",
    "cf billing spend-policies update <POLICY_ID> \\",
    "  --if-match <VERSION> \\",
    ...flagLines.slice(0, -1).map((line) => `${line} \\`),
    flagLines[flagLines.length - 1],
  ].join("\n");
  const cfLifecycle = [
    "cf billing spend-policies list",
    "",
    "cf billing spend-policies activity --limit 50",
    "",
    "cf billing spend-policies audit <POLICY_ID> --limit 50",
    "",
    "cf billing spend-policies delete <POLICY_ID> --if-match <VERSION>",
  ].join("\n");

  const restCreate = [
    `curl -X POST "https://api.cloudflare.com/client/v4/accounts/${accountIdForRest}/billing/spend-policies" \\`,
    '  -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" \\',
    '  -H "Content-Type: application/json" \\',
    `  -d ${shellSingleQuote(JSON.stringify(requestBody))}`,
  ].join("\n");
  const restList = [
    `curl -s "https://api.cloudflare.com/client/v4/accounts/${accountIdForRest}/billing/spend-policies" \\`,
    '  -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN"',
  ].join("\n");

  const blastRadius: BlastRadius = buildBlastRadius(product);

  const checksLines =
    warnings.length === 0
      ? ["- No threshold, email, or lag-input warnings."]
      : warnings.map((warning) => `[${warning.severity.toUpperCase()}] ${warning.message}`);

  const blastLines = blastRadius.sections.flatMap((section) => [
    `${section.title}:`,
    ...section.items.map((item) => `- ${item}`),
    "",
  ]);

  const chargeScopeNote =
    product === "workers"
      ? "Workers limits count requests and CPU time for every Worker in the account after included usage; the Workers Paid subscription fee and other products are excluded."
      : "Durable Objects limits count requests, duration, SQLite rows read and written, and key-value storage reads, writes, and deletes after included usage; stored data and the shared Workers Paid subscription fee are excluded.";

  const reportLines = [
    "Cloudflare Spend Cap Headroom & cf Policy Generator",
    "===================================================",
    `Product                : ${productLabel} (product_id: ${product})`,
    `Policy action          : ${ACTION_LABELS[policyAction]}`,
    `Policy name            : ${policyName} (${policyNameBytes} bytes)`,
    `Account ID             : ${accountId.length > 0 ? accountId : "(not set; REST uses $CLOUDFLARE_ACCOUNT_ID)"}`,
    `Email notifications    : ${hasEmail ? notificationEmail : "none"}`,
    "",
    "Headroom math",
    "-------------",
    `Target monthly budget      : ${formatUsd(budgetUsd)}`,
    `Recorded spend this period : ${formatUsd(currentSpendUsd)} (${formatPercent(currentSpendSharePct)} of the recommended cap)`,
    `Peak burn rate             : ${formatUsd(burnRateUsdPerHour)}/hr (${formatUsd(burnRateUsdPerHour / 60)}/min)`,
    `Metering + enforcement lag : ${formatNumber(lagMinutes)} min (${formatNumber(lagHours)} hr)`,
    `Lag overspend reserve      : ${formatUsd(lagReserveUsd)}`,
    `Safety margin              : ${formatPercent(safetyMarginPct)} (${formatUsd(safetyMarginUsd)})`,
    `Raw threshold              : ${formatUsd(rawThresholdUsd)}`,
    `Recommended threshold      : ${thresholdCents} cents = ${formatUsd(recommendedCapUsd)} (floored to whole cents; rounding loss ${formatUsd(roundingLossUsd)})`,
    `Worst-case blocked bill    : ${formatUsd(worstCaseBillUsd)} (threshold + lag reserve)`,
    `Budget headroom left       : ${formatUsd(budgetHeadroomUsd)} (${formatPercent((budgetHeadroomUsd / budgetUsd) * 100)} of budget)`,
    `80% / 100% alert levels    : ${hasEmail ? `${formatUsd(alert80Usd)} / ${formatUsd(alert100Usd)}` : "email off"}`,
    `Cap above recorded spend   : ${formatUsd(capAboveCurrentSpendUsd)}`,
    "",
    "Policy checks",
    "-------------",
    ...checksLines,
    "",
    `Blast radius: ${productLabel} (account-wide)`,
    "--------------------------------",
    ...blastLines,
    "cf CLI - preview first (--dry-run)",
    "----------------------------------",
    cfDryRun,
    "",
    "cf CLI - create the policy",
    "--------------------------",
    cfCreate,
    "",
    "cf CLI - inspect and update template",
    "------------------------------------",
    cfUpdateTemplate,
    "",
    "cf CLI - history and delete template",
    "------------------------------------",
    cfLifecycle,
    "",
    "REST API - create (Account > Billing > Edit token)",
    "--------------------------------------------------",
    restCreate,
    "",
    "Request JSON",
    "------------",
    requestJson,
    "",
    "REST API - list policies (Account > Billing > Read token)",
    "---------------------------------------------------------",
    restList,
    "",
    "Policy behavior notes",
    "---------------------",
    `- ${chargeScopeNote}`,
    "- Each product has one account-wide usage_block limit; a second create returns HTTP 409. Notification policies have no such limit.",
    "- One enabled usage_block limit per product means a cap is account-wide: it cannot target a single Worker, Durable Object namespace, or metric.",
    "- Updates replace the whole policy (no partial updates): fetch the current version for --if-match, pass every required option, and keep --notification-email if you want alerts to continue.",
    "- Included usage is deducted before the threshold is compared, and the threshold applies to spend already recorded in the current subscription billing period.",
    "- Saving a threshold below current recorded spend can trigger a block as soon as the policy is evaluated.",
    "- A limit is not an exact maximum bill: metric delays, operations already in progress, and enforcement failures can push spend past the threshold.",
    "- Policies with an email address send threshold notices at 80% and 100%; a jump past both between evaluations may send only the 100% notice.",
    "- The cf CLI uses the selected account; API tokens need Account > Billing > Read to inspect policies or Edit to create, update, or delete them.",
    "",
    "Modeling notes",
    "--------------",
    `- ${LAG_BENCHMARK_NOTE}`,
    `- Threshold formula: budget - (peak burn rate x lag hours) - (budget x safety margin). Raw ${formatUsd(rawThresholdUsd)} floors to ${thresholdCents} cents (${formatUsd(recommendedCapUsd)}).`,
    "- The worst-case blocked bill covers the threshold plus spend recorded during the lag window; it excludes charges that continue after a block (for Durable Objects: in-flight requests, open WebSockets, legacy KV ops, stored data; plus the Workers Paid subscription fee).",
    "- For Durable Objects, also check whether a separate Workers limit is needed: Workers and Durable Objects have separate limits, and restoring an app may require restoring both.",
    "- For Workers, a per-invocation CPU time limit is configured separately in Worker settings; the account spend limit does not replace it.",
  ];

  const report = `${reportLines.join("\n")}\n`;

  return {
    ok: true,
    product,
    productLabel,
    policyAction,
    actionLabel: ACTION_LABELS[policyAction],
    policyName,
    policyNameBytes,
    accountId,
    accountIdForRest,
    notificationEmail,
    hasEmail,
    budgetUsd,
    currentSpendUsd,
    burnRateUsdPerHour,
    burnRateUsdPerMinute: burnRateUsdPerHour / 60,
    lagMinutes,
    lagHours,
    safetyMarginPct,
    lagReserveUsd,
    safetyMarginUsd,
    rawThresholdUsd,
    thresholdCents,
    recommendedCapUsd,
    worstCaseBillUsd,
    budgetHeadroomUsd,
    alert80Usd: hasEmail ? alert80Usd : null,
    alert100Usd: hasEmail ? alert100Usd : null,
    currentSpendSharePct,
    capAboveCurrentSpendUsd,
    roundingLossUsd,
    warnings,
    blastRadius,
    requestBody,
    requestJson,
    cfDryRun,
    cfCreate,
    cfUpdateTemplate,
    cfLifecycle,
    restCreate,
    restList,
    report,
  };
}
