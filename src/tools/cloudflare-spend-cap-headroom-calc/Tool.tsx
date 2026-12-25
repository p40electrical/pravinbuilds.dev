import {
  AlertTriangle,
  Calculator,
  Check,
  CheckCircle2,
  Clock,
  Code2,
  Copy,
  DollarSign,
  Info,
  ListChecks,
  Mail,
  Percent,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  XCircle,
} from "lucide-react";
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  calculateSpendCap,
  DEFAULT_INPUT,
  formatPercent,
  formatUsd,
  LAG_BENCHMARK_NOTE,
  type PolicyAction,
  PRESETS,
  PRODUCTS,
  type Product,
  SAMPLE_INPUT,
  type SpendCapInput,
  type SpendCapResult,
  type SpendCapWarning,
} from "./logic";
import { meta } from "./meta";

interface FormState {
  product: Product;
  budgetUsd: string;
  currentSpendUsd: string;
  burnRateUsdPerHour: string;
  lagMinutes: string;
  safetyMarginPct: string;
  policyAction: PolicyAction;
  policyName: string;
  notificationEmail: string;
  accountId: string;
}

const EMPTY_FORM: FormState = {
  product: "workers",
  budgetUsd: "",
  currentSpendUsd: "",
  burnRateUsdPerHour: "",
  lagMinutes: "",
  safetyMarginPct: "",
  policyAction: "usage_block",
  policyName: "",
  notificationEmail: "",
  accountId: "",
};

const fieldClass =
  "ph-no-capture w-full min-w-0 rounded-md border border-border-default bg-canvas px-2.5 py-2 text-xs text-ink placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const copyButtonClass =
  "inline-flex h-7 shrink-0 items-center gap-1 rounded border border-border-default bg-canvas px-2 text-[11px] font-medium text-ink transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

function formFromInput(input: SpendCapInput): FormState {
  return {
    product: input.product,
    budgetUsd: String(input.budgetUsd),
    currentSpendUsd: String(input.currentSpendUsd),
    burnRateUsdPerHour: String(input.burnRateUsdPerHour),
    lagMinutes: String(input.lagMinutes),
    safetyMarginPct: String(input.safetyMarginPct),
    policyAction: input.policyAction,
    policyName: input.policyName ?? "",
    notificationEmail: input.notificationEmail ?? "",
    accountId: input.accountId ?? "",
  };
}

const DECIMAL_INPUT_RE = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;

const FIELD_IDS: Record<string, string> = {
  budgetUsd: "budget-usd",
  currentSpendUsd: "current-spend-usd",
  burnRateUsdPerHour: "burn-rate-usd",
  lagMinutes: "lag-minutes",
  safetyMarginPct: "safety-margin-pct",
  policyAction: "policy-action",
  policyName: "policy-name",
  notificationEmail: "notification-email",
  accountId: "account-id",
};

function parseNumberValue(raw: string): number {
  const trimmed = raw.trim();
  if (trimmed === "" || !DECIMAL_INPUT_RE.test(trimmed)) return Number.NaN;
  return Number(trimmed);
}

function inputFromForm(form: FormState): SpendCapInput {
  return {
    product: form.product,
    budgetUsd: parseNumberValue(form.budgetUsd),
    currentSpendUsd: parseNumberValue(form.currentSpendUsd),
    burnRateUsdPerHour: parseNumberValue(form.burnRateUsdPerHour),
    lagMinutes: parseNumberValue(form.lagMinutes),
    safetyMarginPct: parseNumberValue(form.safetyMarginPct),
    policyAction: form.policyAction,
    policyName: form.policyName,
    notificationEmail: form.notificationEmail,
    accountId: form.accountId,
  };
}

function normalizeForm(raw: unknown): FormState {
  if (!raw || typeof raw !== "object") return { ...EMPTY_FORM };
  const value = raw as Partial<Record<keyof FormState, unknown>>;
  const text = (key: keyof FormState, max: number): string =>
    typeof value[key] === "string" ? (value[key] as string).slice(0, max) : "";
  const product = PRODUCTS.includes(value.product as Product)
    ? (value.product as Product)
    : EMPTY_FORM.product;
  const policyAction: PolicyAction =
    value.policyAction === "notification" ? "notification" : "usage_block";
  return {
    product,
    budgetUsd: text("budgetUsd", 24),
    currentSpendUsd: text("currentSpendUsd", 24),
    burnRateUsdPerHour: text("burnRateUsdPerHour", 24),
    lagMinutes: text("lagMinutes", 24),
    safetyMarginPct: text("safetyMarginPct", 24),
    policyAction,
    policyName: text("policyName", 200),
    notificationEmail: text("notificationEmail", 254),
    accountId: text("accountId", 64),
  };
}

function WarningIcon({ severity }: { severity: SpendCapWarning["severity"] }) {
  if (severity === "critical") {
    return <XCircle size={14} strokeWidth={1.75} className="mt-0.5 shrink-0 text-danger" />;
  }
  if (severity === "warning") {
    return <AlertTriangle size={14} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />;
  }
  return <Info size={14} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />;
}

function CopySection({
  label,
  icon,
  text,
  copyKey,
  copiedKey,
  failedKey,
  onCopy,
}: {
  label: string;
  icon: ReactNode;
  text: string;
  copyKey: string;
  copiedKey: string | null;
  failedKey: string | null;
  onCopy: (text: string, key: string) => void;
}) {
  if (!text) return null;
  const copied = copiedKey === copyKey;
  const failed = failedKey === copyKey;
  return (
    <div
      className="ph-no-capture flex min-w-0 flex-col gap-2 rounded-md border border-border-default bg-surface p-3"
      data-ph-no-capture
    >
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1.5 break-words text-xs font-medium text-ink">
          {icon}
          {label}
        </span>
        <button type="button" onClick={() => onCopy(text, copyKey)} className={copyButtonClass}>
          {failed ? (
            <XCircle size={14} strokeWidth={1.75} className="text-danger" />
          ) : copied ? (
            <Check size={14} strokeWidth={1.75} className="text-success" />
          ) : (
            <Copy size={14} strokeWidth={1.75} />
          )}
          {failed ? "Copy failed" : copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="max-h-56 min-w-0 overflow-auto rounded border border-border-default bg-subtle p-2.5 font-mono text-[11px] leading-5 text-ink">
        {text}
      </pre>
    </div>
  );
}

export default function Tool() {
  const [form, setForm] = useState<FormState>(() => formFromInput({ ...DEFAULT_INPUT }));
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [copyFailedKey, setCopyFailedKey] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    decodeStateFromHash<{ form?: Partial<FormState> }>().then((restored) => {
      if (active && restored?.form) setForm(normalizeForm(restored.form));
    });
    return () => {
      active = false;
    };
  }, []);

  const parsed = useMemo(() => {
    const requiredNumbers = [
      form.budgetUsd,
      form.currentSpendUsd,
      form.burnRateUsdPerHour,
      form.lagMinutes,
      form.safetyMarginPct,
    ];
    if (requiredNumbers.some((value) => value.trim() === "")) return null;
    return calculateSpendCap(inputFromForm(form));
  }, [form]);

  const result: SpendCapResult | null = parsed?.ok ? parsed : null;
  const error = parsed && !parsed.ok ? parsed.error : null;
  const errorField = parsed && !parsed.ok ? parsed.field : undefined;
  const outputText = result?.report ?? "";

  const activePresetId = useMemo(() => {
    const current = JSON.stringify(form);
    return (
      PRESETS.find((preset) => JSON.stringify(formFromInput(preset.input)) === current)?.id ?? null
    );
  }, [form]);

  const updateField = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    setCopiedKey(null);
    setCopyFailedKey(null);
  };

  const applyInput = (input: SpendCapInput) => {
    setForm(formFromInput(input));
    setCopiedKey(null);
    setCopyFailedKey(null);
  };

  const handleCopy = useCallback(async (text: string, key: string) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setCopyFailedKey(null);
      setTimeout(() => {
        setCopiedKey((current) => (current === key ? null : current));
      }, 1500);
    } catch {
      setCopiedKey(null);
      setCopyFailedKey(key);
      setTimeout(() => {
        setCopyFailedKey((current) => (current === key ? null : current));
      }, 2000);
    }
  }, []);

  const canShare = JSON.stringify(form).length <= 4000;
  const capAtOrBelowSpend = result ? result.currentSpendUsd >= result.recommendedCapUsd : false;

  const breakdownRows: Array<[string, string]> = result
    ? [
        ["Target monthly budget", formatUsd(result.budgetUsd)],
        [
          "Recorded spend this period",
          `${formatUsd(result.currentSpendUsd)} (${formatPercent(result.currentSpendSharePct)} of cap)`,
        ],
        [
          "Peak burn rate",
          `${formatUsd(result.burnRateUsdPerHour)}/hr (${formatUsd(result.burnRateUsdPerMinute)}/min)`,
        ],
        [
          "Metering + enforcement lag",
          `${result.lagMinutes} min (${Number(result.lagHours.toFixed(3))} hr)`,
        ],
        ["Lag overspend reserve", `-${formatUsd(result.lagReserveUsd)}`],
        [
          `Safety margin (${formatPercent(result.safetyMarginPct)})`,
          `-${formatUsd(result.safetyMarginUsd)}`,
        ],
        ["Raw threshold", formatUsd(result.rawThresholdUsd)],
        [
          "Floored threshold",
          `${result.thresholdCents} cents (${formatUsd(result.recommendedCapUsd)})`,
        ],
        ["Worst-case blocked bill", formatUsd(result.worstCaseBillUsd)],
        ["Budget headroom left", formatUsd(result.budgetHeadroomUsd)],
      ]
    : [];

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Generate policy"
      outputText={outputText}
      chainTargets={meta.chainTargets}
      error={error}
      onRun={() => {
        const targetId = (errorField && FIELD_IDS[errorField]) ?? "tool-output";
        const target = document.getElementById(targetId);
        if (!target) return;
        target.focus();
        if (target instanceof HTMLTextAreaElement) target.select();
      }}
      onLoadExample={() => applyInput(SAMPLE_INPUT)}
      onClear={() => {
        setForm({ ...EMPTY_FORM });
        setCopiedKey(null);
        setCopyFailedKey(null);
      }}
      onShareState={canShare ? async () => encodeStateToHash({ form }) : undefined}
    >
      <div className="ph-no-capture flex min-w-0 flex-col gap-4" data-ph-no-capture>
        <div className="flex min-w-0 flex-col gap-2">
          <span className="flex items-center gap-1.5 text-xs font-medium text-ink">
            <Calculator size={14} strokeWidth={1.75} className="text-accent" />
            Presets
          </span>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {PRESETS.map((preset) => {
              const active = activePresetId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => applyInput(preset.input)}
                  className={`min-w-0 rounded-md border px-2.5 py-2 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                    active
                      ? "border-accent bg-accent/5 text-ink"
                      : "border-border-default bg-surface text-ink hover:border-accent"
                  }`}
                >
                  <span className="block text-[11px] font-semibold">{preset.label}</span>
                  <span className="mt-0.5 block break-words text-[10px] leading-relaxed text-ink-muted">
                    {preset.hint}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
          <legend className="mb-1 flex items-center gap-1.5 text-xs font-medium text-ink">
            <ShieldCheck size={14} strokeWidth={1.75} className="text-accent" />
            Product
          </legend>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {PRODUCTS.map((product) => {
              const active = form.product === product;
              return (
                <button
                  key={product}
                  type="button"
                  aria-pressed={active}
                  onClick={() => updateField("product", product)}
                  className={`min-w-0 rounded-md border px-2.5 py-2 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                    active
                      ? "border-accent bg-accent/5 text-ink"
                      : "border-border-default bg-surface text-ink hover:border-accent"
                  }`}
                >
                  <span className="block font-mono text-[11px] font-semibold">
                    {product === "workers" ? "Workers" : "Durable Objects"}
                  </span>
                  <span className="mt-0.5 block break-words text-[10px] leading-relaxed text-ink-muted">
                    {product === "workers"
                      ? "Requests + CPU time; excludes the $5 plan fee"
                      : "Requests, duration, SQLite rows, KV reads/writes/deletes; excludes stored data"}
                  </span>
                </button>
              );
            })}
          </div>
        </fieldset>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-1.5">
            <label
              htmlFor="budget-usd"
              className="flex items-center gap-1.5 text-xs font-medium text-ink"
            >
              <DollarSign size={14} strokeWidth={1.75} className="text-accent" />
              Monthly budget (USD)
            </label>
            <input
              id="budget-usd"
              type="text"
              inputMode="decimal"
              value={form.budgetUsd}
              onChange={(event) => updateField("budgetUsd", event.target.value.slice(0, 24))}
              placeholder="50"
              spellCheck={false}
              autoComplete="off"
              className={`${fieldClass} font-mono tabular-nums`}
              data-ph-no-capture
            />
            <p className="text-[10px] leading-relaxed text-ink-muted">
              Metered usage for this product in one subscription billing period.
            </p>
          </div>

          <div className="flex min-w-0 flex-col gap-1.5">
            <label
              htmlFor="current-spend-usd"
              className="flex items-center gap-1.5 text-xs font-medium text-ink"
            >
              <DollarSign size={14} strokeWidth={1.75} className="text-accent" />
              Recorded spend this period (USD)
            </label>
            <input
              id="current-spend-usd"
              type="text"
              inputMode="decimal"
              value={form.currentSpendUsd}
              onChange={(event) => updateField("currentSpendUsd", event.target.value.slice(0, 24))}
              placeholder="0"
              spellCheck={false}
              autoComplete="off"
              className={`${fieldClass} font-mono tabular-nums`}
              data-ph-no-capture
            />
            <p className="text-[10px] leading-relaxed text-ink-muted">
              Already-recorded spend; a threshold at or below this can block quickly.
            </p>
          </div>

          <div className="flex min-w-0 flex-col gap-1.5">
            <label
              htmlFor="burn-rate-usd"
              className="flex items-center gap-1.5 text-xs font-medium text-ink"
            >
              <DollarSign size={14} strokeWidth={1.75} className="text-accent" />
              Peak burn rate (USD/hr)
            </label>
            <input
              id="burn-rate-usd"
              type="text"
              inputMode="decimal"
              value={form.burnRateUsdPerHour}
              onChange={(event) =>
                updateField("burnRateUsdPerHour", event.target.value.slice(0, 24))
              }
              placeholder="12"
              spellCheck={false}
              autoComplete="off"
              className={`${fieldClass} font-mono tabular-nums`}
              data-ph-no-capture
            />
            <p className="text-[10px] leading-relaxed text-ink-muted">
              Worst-case hourly burn during a spike or runaway loop.
            </p>
          </div>

          <div className="flex min-w-0 flex-col gap-1.5">
            <label
              htmlFor="lag-minutes"
              className="flex items-center gap-1.5 text-xs font-medium text-ink"
            >
              <Clock size={14} strokeWidth={1.75} className="text-accent" />
              Metering + enforcement lag (min)
            </label>
            <input
              id="lag-minutes"
              type="text"
              inputMode="decimal"
              value={form.lagMinutes}
              onChange={(event) => updateField("lagMinutes", event.target.value.slice(0, 24))}
              placeholder="10"
              spellCheck={false}
              autoComplete="off"
              className={`${fieldClass} font-mono tabular-nums`}
              data-ph-no-capture
            />
            <p className="text-[10px] leading-relaxed text-ink-muted">
              Default 10; planning assumption, editable from 0 to 1,440.
            </p>
          </div>

          <div className="flex min-w-0 flex-col gap-1.5">
            <label
              htmlFor="safety-margin-pct"
              className="flex items-center gap-1.5 text-xs font-medium text-ink"
            >
              <Percent size={14} strokeWidth={1.75} className="text-accent" />
              Safety margin (%)
            </label>
            <input
              id="safety-margin-pct"
              type="text"
              inputMode="decimal"
              value={form.safetyMarginPct}
              onChange={(event) => updateField("safetyMarginPct", event.target.value.slice(0, 24))}
              placeholder="10"
              spellCheck={false}
              autoComplete="off"
              className={`${fieldClass} font-mono tabular-nums`}
              data-ph-no-capture
            />
            <p className="text-[10px] leading-relaxed text-ink-muted">
              Extra headroom kept below budget for estimate error (0-90%).
            </p>
          </div>

          <div className="flex min-w-0 flex-col gap-1.5">
            <label
              htmlFor="policy-action"
              className="flex items-center gap-1.5 text-xs font-medium text-ink"
            >
              <Mail size={14} strokeWidth={1.75} className="text-accent" />
              Policy action
            </label>
            <select
              id="policy-action"
              value={form.policyAction}
              onChange={(event) =>
                updateField(
                  "policyAction",
                  event.target.value === "notification" ? "notification" : "usage_block",
                )
              }
              className={`${fieldClass} pr-8`}
              data-ph-no-capture
            >
              <option value="usage_block">Hard cap (usage_block)</option>
              <option value="notification">Email alert only (notification)</option>
            </select>
            <p className="text-[10px] leading-relaxed text-ink-muted">
              Alerts require an email; limits work without one but then send no email.
            </p>
          </div>

          <div className="flex min-w-0 flex-col gap-1.5 sm:col-span-2">
            <label htmlFor="policy-name" className="text-xs font-medium text-ink">
              Policy name (optional)
            </label>
            <input
              id="policy-name"
              type="text"
              value={form.policyName}
              onChange={(event) => updateField("policyName", event.target.value.slice(0, 200))}
              placeholder="Leave blank to auto-name, e.g. Durable Objects $86 spending limit"
              spellCheck={false}
              autoComplete="off"
              className={fieldClass}
              data-ph-no-capture
            />
            <p className="text-[10px] leading-relaxed text-ink-muted">
              Up to 200 UTF-8 bytes after trimming; control characters and line breaks are rejected.
            </p>
          </div>

          <div className="flex min-w-0 flex-col gap-1.5">
            <label
              htmlFor="notification-email"
              className="flex items-center gap-1.5 text-xs font-medium text-ink"
            >
              <Mail size={14} strokeWidth={1.75} className="text-accent" />
              Notification email
            </label>
            <input
              id="notification-email"
              type="email"
              value={form.notificationEmail}
              onChange={(event) =>
                updateField("notificationEmail", event.target.value.slice(0, 254))
              }
              placeholder="billing@example.com"
              spellCheck={false}
              autoComplete="off"
              className={fieldClass}
              data-ph-no-capture
            />
            <p className="text-[10px] leading-relaxed text-ink-muted">
              {form.policyAction === "notification"
                ? "Required for email alert policies; bare address only."
                : "Optional for limits; without an address no 80% or 100% email is sent."}
            </p>
          </div>

          <div className="flex min-w-0 flex-col gap-1.5">
            <label htmlFor="account-id" className="text-xs font-medium text-ink">
              Account ID (optional)
            </label>
            <input
              id="account-id"
              type="text"
              value={form.accountId}
              onChange={(event) => updateField("accountId", event.target.value.slice(0, 64))}
              placeholder="32-character account tag (not a zone ID)"
              spellCheck={false}
              autoComplete="off"
              className={`${fieldClass} font-mono`}
              data-ph-no-capture
            />
            <p className="text-[10px] leading-relaxed text-ink-muted">
              Used in REST URLs; blank keeps{" "}
              <code className="font-mono">$CLOUDFLARE_ACCOUNT_ID</code>.
            </p>
          </div>
        </div>

        <div className="flex min-w-0 flex-col gap-2 rounded-md border border-border-default bg-subtle p-3">
          <span className="flex items-center gap-1.5 text-xs font-medium text-ink">
            <Clock size={14} strokeWidth={1.75} className="text-accent" />
            How the lag reserve is modeled
          </span>
          <p className="break-words font-mono text-[11px] leading-relaxed text-ink">
            threshold = budget - burnRate x (lag / 60) - budget x (margin / 100)
          </p>
          <p className="text-[11px] leading-relaxed text-ink-muted">
            The raw result is floored to whole cents for{" "}
            <code className="font-mono">threshold_cents</code>. Worst-case blocked bill = threshold
            + burn rate x lag hours; ongoing charges after a block (open WebSockets, stored data,
            in-flight requests) are extra.
          </p>
          <p className="text-[10px] leading-relaxed text-ink-muted">{LAG_BENCHMARK_NOTE}</p>
        </div>
      </div>

      <div className="ph-no-capture flex min-w-0 flex-col gap-4" data-ph-no-capture>
        {result ? (
          <>
            <div
              className={`rounded-md border p-3.5 ${
                capAtOrBelowSpend
                  ? "border-danger/30 bg-danger/10"
                  : "border-border-default bg-subtle"
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[11px] text-ink-muted">
                    Recommended threshold ({result.productLabel})
                  </p>
                  <p className="mt-0.5 font-mono text-2xl font-semibold tabular-nums tracking-tight text-ink">
                    {formatUsd(result.recommendedCapUsd)}
                  </p>
                  <p className="font-mono text-[11px] tabular-nums text-ink-muted">
                    {result.thresholdCents} cents · threshold_cents
                  </p>
                </div>
                <span className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-border-default bg-surface px-2.5 py-1 text-[11px] font-medium text-ink">
                  {result.policyAction === "usage_block" ? (
                    <ShieldCheck size={14} strokeWidth={1.75} className="text-accent" />
                  ) : (
                    <Mail size={14} strokeWidth={1.75} className="text-accent" />
                  )}
                  {result.policyAction === "usage_block"
                    ? "Hard cap · usage_block"
                    : "Alert only · notification"}
                </span>
              </div>

              <dl className="mt-3 grid grid-cols-3 gap-2">
                <div className="min-w-0 rounded border border-border-default bg-surface px-2 py-1.5">
                  <dt className="text-[10px] text-ink-muted">Worst-case bill</dt>
                  <dd className="font-mono text-[11px] font-semibold tabular-nums text-ink">
                    {formatUsd(result.worstCaseBillUsd)}
                  </dd>
                </div>
                <div className="min-w-0 rounded border border-border-default bg-surface px-2 py-1.5">
                  <dt className="text-[10px] text-ink-muted">Budget headroom</dt>
                  <dd className="font-mono text-[11px] font-semibold tabular-nums text-ink">
                    {formatUsd(result.budgetHeadroomUsd)}
                  </dd>
                </div>
                <div className="min-w-0 rounded border border-border-default bg-surface px-2 py-1.5">
                  <dt className="text-[10px] text-ink-muted">Lag overspend</dt>
                  <dd className="font-mono text-[11px] font-semibold tabular-nums text-ink">
                    {formatUsd(result.lagReserveUsd)}
                  </dd>
                </div>
              </dl>

              <p className="mt-2.5 flex items-start gap-1.5 text-[11px] leading-relaxed text-ink-muted">
                <Mail size={14} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />
                <span>
                  {result.hasEmail && result.alert80Usd !== null && result.alert100Usd !== null
                    ? `Emails at 80% (${formatUsd(result.alert80Usd)}) and 100% (${formatUsd(result.alert100Usd)}); a jump past both may only send the 100% notice.`
                    : "No notification email: this hard cap sends no 80% or 100% email."}
                </span>
              </p>
            </div>

            <div className="flex min-w-0 flex-col gap-2 rounded-md border border-border-default bg-surface p-3">
              <span className="flex items-center gap-1.5 text-xs font-medium text-ink">
                <Calculator size={14} strokeWidth={1.75} className="text-accent" />
                Headroom math
              </span>
              <dl className="flex flex-col divide-y divide-border-default text-[11px]">
                {breakdownRows.map(([label, value]) => (
                  <div key={label} className="flex items-baseline justify-between gap-3 py-1.5">
                    <dt className="min-w-0 break-words text-ink-muted">{label}</dt>
                    <dd className="shrink-0 font-mono tabular-nums text-ink">{value}</dd>
                  </div>
                ))}
              </dl>
              <p className="text-[10px] leading-relaxed text-ink-muted">
                Formula: budget - (burn rate x lag hours) - (budget x safety margin), floored to
                whole cents.
              </p>
            </div>

            <div className="flex min-w-0 flex-col gap-2">
              <span className="flex items-center gap-1.5 text-xs font-medium text-ink">
                <ListChecks size={14} strokeWidth={1.75} className="text-accent" />
                Policy checks ({result.warnings.length})
              </span>
              {result.warnings.length === 0 ? (
                <p className="flex items-start gap-2 rounded-md border border-success/30 bg-success/10 px-3 py-2 text-[11px] leading-relaxed text-ink">
                  <CheckCircle2
                    size={14}
                    strokeWidth={1.75}
                    className="mt-0.5 shrink-0 text-success"
                  />
                  No threshold, email, or lag-input warnings for this configuration.
                </p>
              ) : (
                <ul className="flex flex-col gap-1.5">
                  {result.warnings.map((warning) => (
                    <li
                      key={warning.code}
                      className={`flex min-w-0 items-start gap-2 rounded-md border px-2.5 py-2 text-[11px] leading-relaxed text-ink ${
                        warning.severity === "critical"
                          ? "border-danger/30 bg-danger/10"
                          : "border-border-default bg-canvas"
                      }`}
                    >
                      <WarningIcon severity={warning.severity} />
                      <span className="min-w-0 break-words">{warning.message}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="flex min-w-0 flex-col gap-2.5 rounded-md border border-border-default bg-surface p-3">
              <span className="flex items-center gap-1.5 text-xs font-medium text-ink">
                <ShieldAlert size={14} strokeWidth={1.75} className="text-accent" />
                Blast radius · {result.productLabel} (account-wide)
              </span>
              {result.blastRadius.sections.map((section) => (
                <div key={section.title} className="min-w-0">
                  <p className="text-[11px] font-semibold text-ink">{section.title}</p>
                  <ul className="mt-1 flex list-disc flex-col gap-1 pl-4 text-[11px] leading-relaxed text-ink-muted">
                    {section.items.map((item) => (
                      <li key={item} className="break-words">
                        {item}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-3">
              <CopySection
                label="cf CLI · create policy"
                icon={<Terminal size={14} strokeWidth={1.75} className="text-accent" />}
                text={result.cfCreate}
                copyKey="cf-create"
                copiedKey={copiedKey}
                failedKey={copyFailedKey}
                onCopy={handleCopy}
              />
              <CopySection
                label="cf CLI · preview first (--dry-run)"
                icon={<Terminal size={14} strokeWidth={1.75} className="text-accent" />}
                text={result.cfDryRun}
                copyKey="cf-dry-run"
                copiedKey={copiedKey}
                failedKey={copyFailedKey}
                onCopy={handleCopy}
              />
              <CopySection
                label="REST API · curl create"
                icon={<Code2 size={14} strokeWidth={1.75} className="text-accent" />}
                text={result.restCreate}
                copyKey="rest-create"
                copiedKey={copiedKey}
                failedKey={copyFailedKey}
                onCopy={handleCopy}
              />
              <CopySection
                label="Request JSON"
                icon={<Code2 size={14} strokeWidth={1.75} className="text-accent" />}
                text={result.requestJson}
                copyKey="request-json"
                copiedKey={copiedKey}
                failedKey={copyFailedKey}
                onCopy={handleCopy}
              />
              <CopySection
                label="cf CLI · update template (fetch version first)"
                icon={<Terminal size={14} strokeWidth={1.75} className="text-accent" />}
                text={result.cfUpdateTemplate}
                copyKey="cf-update"
                copiedKey={copiedKey}
                failedKey={copyFailedKey}
                onCopy={handleCopy}
              />
              <CopySection
                label="cf CLI · list, history, audit, delete"
                icon={<Terminal size={14} strokeWidth={1.75} className="text-accent" />}
                text={result.cfLifecycle}
                copyKey="cf-lifecycle"
                copiedKey={copiedKey}
                failedKey={copyFailedKey}
                onCopy={handleCopy}
              />
            </div>
          </>
        ) : (
          <div className="flex min-h-[220px] min-w-0 flex-col items-center justify-center gap-2 rounded-md border border-dashed border-border-default bg-subtle p-6 text-center">
            <ShieldCheck size={16} strokeWidth={1.75} className="text-accent" />
            <p className="text-xs font-medium text-ink">Enter a monthly budget to size the cap</p>
            <p className="max-w-sm text-[11px] leading-relaxed text-ink-muted">
              Pick a preset or fill in the budget, recorded spend, peak burn rate, and lag. The
              recommended threshold, checks, commands, and blast radius update as you type.
            </p>
          </div>
        )}
      </div>

      <div className="flex min-w-0 flex-col gap-2 lg:col-span-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label
            htmlFor="tool-output"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-ink"
          >
            <Code2 size={14} strokeWidth={1.75} className="text-accent" />
            Full report (math, checks, blast radius, CLI + REST commands)
          </label>
          {result && (
            <span className="font-mono text-[10px] tabular-nums text-ink-muted">
              {result.thresholdCents} cents · {formatUsd(result.recommendedCapUsd)} ·{" "}
              {result.warnings.length} warning{result.warnings.length === 1 ? "" : "s"}
            </span>
          )}
        </div>
        <textarea
          id="tool-output"
          readOnly
          value={outputText}
          spellCheck={false}
          placeholder="Pick a preset or enter a monthly budget (or click Load Example) to generate the spend-policy headroom report and commands."
          className="ph-no-capture min-h-[300px] w-full min-w-0 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          data-ph-no-capture
        />
        <p className="text-[10px] leading-relaxed text-ink-muted">
          Built from Cloudflare Billing spend-management, Workers, and Durable Objects docs,
          Cloudflare's Spend Management announcement, and InfoQ's December 19, 2026 report; nothing
          is sent to Cloudflare. Policy rules and limits can change, so check the current docs
          before production use.
        </p>
      </div>
    </ToolWorkspace>
  );
}
