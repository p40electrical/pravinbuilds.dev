import { AlertTriangle, Braces, CheckCircle2, FileText, Info, Layers, Network } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  analyzeAwsCidr,
  DEFAULT_AZS,
  DEFAULT_SUBNET_PREFIX,
  DEFAULT_SUBNETS_PER_AZ,
  MAX_AZS,
  MAX_SUBNETS_PER_AZ,
  SAMPLE_AZS,
  SAMPLE_INPUT,
  SAMPLE_SUBNET_PREFIX,
  SAMPLE_SUBNETS_PER_AZ,
} from "./logic";
import { meta } from "./meta";

type OutputFormat = "plan" | "json";

const SUBNET_PREFIXES = Array.from({ length: 13 }, (_, index) => 16 + index);
const AZ_COUNTS = Array.from({ length: MAX_AZS }, (_, index) => index + 1);
const SUBNETS_PER_AZ_OPTIONS = Array.from({ length: MAX_SUBNETS_PER_AZ }, (_, index) => index + 1);

const FORMATS: { value: OutputFormat; label: string; icon: typeof FileText }[] = [
  { value: "plan", label: "Plan", icon: FileText },
  { value: "json", label: "JSON", icon: Braces },
];

const RESERVED_REFERENCE = [
  { offset: ".0", role: "Network address" },
  { offset: ".1", role: "VPC router" },
  { offset: ".2", role: "Reserved; DNS is VPC base + 2" },
  { offset: ".3", role: "Future use" },
  { offset: ".last", role: "Broadcast (not supported)" },
];

function formatNumber(value: number): string {
  return value.toLocaleString("en-US");
}

function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${formatNumber(count)} ${count === 1 ? singular : pluralForm}`;
}

export default function Tool() {
  const [cidr, setCidr] = useState("");
  const [subnetPrefix, setSubnetPrefix] = useState<number>(DEFAULT_SUBNET_PREFIX);
  const [azs, setAzs] = useState<number>(DEFAULT_AZS);
  const [perAz, setPerAz] = useState<number>(DEFAULT_SUBNETS_PER_AZ);
  const [format, setFormat] = useState<OutputFormat>("plan");
  const [runError, setRunError] = useState<string | null>(null);

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      const firstToken = chained.trim().split(/\s+/)[0] ?? "";
      if (firstToken) setCidr(firstToken);
      return;
    }
    decodeStateFromHash<{
      cidr?: string;
      prefix?: number;
      azs?: number;
      perAz?: number;
      format?: OutputFormat;
    }>().then((restored) => {
      if (!restored) return;
      if (typeof restored.cidr === "string") setCidr(restored.cidr);
      if (typeof restored.prefix === "number" && SUBNET_PREFIXES.includes(restored.prefix)) {
        setSubnetPrefix(restored.prefix);
      }
      if (typeof restored.azs === "number" && AZ_COUNTS.includes(restored.azs)) {
        setAzs(restored.azs);
      }
      if (typeof restored.perAz === "number" && SUBNETS_PER_AZ_OPTIONS.includes(restored.perAz)) {
        setPerAz(restored.perAz);
      }
      if (restored.format === "plan" || restored.format === "json") setFormat(restored.format);
    });
  }, []);

  const result = useMemo(
    () => analyzeAwsCidr({ cidr, subnetPrefix, azs, subnetsPerAz: perAz }),
    [cidr, subnetPrefix, azs, perAz],
  );
  const hasInput = cidr.trim().length > 0;
  const data = result.ok ? result.data : null;
  const outputText = data ? (format === "json" ? result.json : result.report) : "";
  const activeError = runError ?? (hasInput && !result.ok ? result.error : null);

  const summary = !hasInput
    ? {
        ok: false,
        title: "Waiting for a VPC CIDR block",
        detail:
          "Enter a VPC IPv4 CIDR such as 10.0.0.0/16, or click Load Example. All subnet math runs in this tab.",
      }
    : data
      ? {
          ok: true,
          title: `${plural(data.capacity.plannedSubnets, `/${data.subnet.prefix} subnet`)} across ${plural(data.capacity.azs, "AZ")}`,
          detail: data.summary,
        }
      : {
          ok: false,
          title: "Check the CIDR settings",
          detail: result.error ?? "The plan could not be calculated.",
        };

  const handleClear = () => {
    setCidr("");
    setSubnetPrefix(DEFAULT_SUBNET_PREFIX);
    setAzs(DEFAULT_AZS);
    setPerAz(DEFAULT_SUBNETS_PER_AZ);
    setFormat("plan");
    setRunError(null);
  };

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Calculate"
      chainTargets={meta.chainTargets}
      outputText={outputText}
      error={activeError}
      onRun={() => {
        if (!cidr.trim()) {
          setRunError("Enter a VPC CIDR block first, or click Load Example.");
          return;
        }
        setRunError(null);
      }}
      onLoadExample={() => {
        setCidr(SAMPLE_INPUT);
        setSubnetPrefix(SAMPLE_SUBNET_PREFIX);
        setAzs(SAMPLE_AZS);
        setPerAz(SAMPLE_SUBNETS_PER_AZ);
        setFormat("plan");
        setRunError(null);
      }}
      onClear={handleClear}
      onShareState={async () =>
        encodeStateToHash({
          cidr,
          prefix: subnetPrefix,
          azs,
          perAz,
          format,
        })
      }
    >
      <div className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-col gap-2">
          <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
            <label htmlFor="vpc-cidr" className="flex items-center gap-1.5 font-medium text-ink">
              <Network size={13} strokeWidth={1.75} className="text-accent" />
              VPC IPv4 CIDR block
            </label>
            <span className="font-mono text-[11px] tabular-nums">/16 to /28</span>
          </div>
          <input
            id="vpc-cidr"
            value={cidr}
            onChange={(event) => {
              setCidr(event.target.value);
              setRunError(null);
            }}
            spellCheck={false}
            autoComplete="off"
            placeholder="10.0.0.0/16"
            className="ph-no-capture h-10 w-full min-w-0 rounded-md border border-border-default bg-canvas px-3 font-mono text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            data-ph-no-capture
          />
          <p className="text-[11px] leading-relaxed text-ink-muted">
            Host bits are normalized to the network address with a warning. AWS VPC blocks must be
            between /16 and /28.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="flex min-w-0 flex-col gap-2">
            <label
              htmlFor="subnet-prefix"
              className="flex items-center gap-1.5 text-xs font-medium text-ink"
            >
              <Layers size={13} strokeWidth={1.75} className="text-accent" />
              Subnet prefix
            </label>
            <select
              id="subnet-prefix"
              value={subnetPrefix}
              onChange={(event) => {
                setSubnetPrefix(Number(event.target.value));
                setRunError(null);
              }}
              className="ph-no-capture h-9 w-full rounded-md border border-border-default bg-canvas px-2 font-mono text-[13px] tabular-nums text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              data-ph-no-capture
            >
              {SUBNET_PREFIXES.map((prefix) => (
                <option key={prefix} value={prefix}>
                  /{prefix}
                </option>
              ))}
            </select>
            <p className="text-[11px] leading-relaxed text-ink-muted">
              {formatNumber(2 ** (32 - subnetPrefix))} addresses
            </p>
          </div>

          <div className="flex min-w-0 flex-col gap-2">
            <label htmlFor="az-count" className="text-xs font-medium text-ink">
              Availability zones
            </label>
            <select
              id="az-count"
              value={azs}
              onChange={(event) => {
                setAzs(Number(event.target.value));
                setRunError(null);
              }}
              className="ph-no-capture h-9 w-full rounded-md border border-border-default bg-canvas px-2 font-mono text-[13px] tabular-nums text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              data-ph-no-capture
            >
              {AZ_COUNTS.map((count) => (
                <option key={count} value={count}>
                  {count === 1 ? "1 AZ" : `${count} AZs`}
                </option>
              ))}
            </select>
            <p className="text-[11px] leading-relaxed text-ink-muted">Equal count per AZ</p>
          </div>

          <div className="flex min-w-0 flex-col gap-2">
            <label htmlFor="subnets-per-az" className="text-xs font-medium text-ink">
              Subnets per AZ
            </label>
            <select
              id="subnets-per-az"
              value={perAz}
              onChange={(event) => {
                setPerAz(Number(event.target.value));
                setRunError(null);
              }}
              className="ph-no-capture h-9 w-full rounded-md border border-border-default bg-canvas px-2 font-mono text-[13px] tabular-nums text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              data-ph-no-capture
            >
              {SUBNETS_PER_AZ_OPTIONS.map((count) => (
                <option key={count} value={count}>
                  {count === 1 ? "1 subnet" : `${count} subnets`}
                </option>
              ))}
            </select>
            <p className="text-[11px] leading-relaxed text-ink-muted">AZ-A first, then AZ-B</p>
          </div>
        </div>

        <div
          className="ph-no-capture rounded-md border border-border-default bg-surface p-3"
          data-ph-no-capture
        >
          <p className="flex items-center gap-1.5 text-xs font-medium text-ink">
            <Info size={13} strokeWidth={1.75} className="text-accent" />5 addresses AWS reserves in
            every subnet
          </p>
          <dl className="mt-2 grid grid-cols-[3.5rem_1fr] gap-x-2 gap-y-1 text-[11px] leading-relaxed">
            {RESERVED_REFERENCE.map((item) => (
              <div key={item.offset} className="contents">
                <dt className="font-mono text-ink-muted">{item.offset}</dt>
                <dd className="min-w-0 text-ink-muted">{item.role}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-2 border-t border-border-default pt-2 font-mono text-[11px] tabular-nums text-ink-muted">
            usable = 2^(32 - prefix) - 5
          </p>
        </div>
      </div>

      <div className="flex min-w-0 flex-col gap-3">
        <output
          className="ph-no-capture flex items-start gap-2 rounded-md border border-border-default bg-subtle px-3 py-2.5 text-xs text-ink"
          data-ph-no-capture
        >
          <span className="mt-0.5 shrink-0 rounded bg-accent/10 p-1 text-accent">
            {summary.ok ? (
              <CheckCircle2 size={12} strokeWidth={1.75} />
            ) : (
              <AlertTriangle size={12} strokeWidth={1.75} />
            )}
          </span>
          <span className="min-w-0">
            <span className="block font-medium">{summary.title}</span>
            <span className="mt-0.5 block leading-relaxed text-ink-muted">{summary.detail}</span>
          </span>
        </output>

        {data && (
          <>
            <div className="grid grid-cols-2 gap-2">
              <StatCard
                label="Blocks in VPC"
                value={formatNumber(data.subnet.subnetsInVpc)}
                hint={`/${data.subnet.prefix} each`}
              />
              <StatCard
                label="Usable per subnet"
                value={formatNumber(data.subnet.usableAddresses)}
                hint={`${formatNumber(data.subnet.totalAddresses)} − 5 reserved`}
              />
              <StatCard
                label="Plan uses"
                value={formatNumber(data.capacity.plannedSubnets)}
                hint={`${data.capacity.azs} AZ × ${data.capacity.subnetsPerAz}`}
              />
              <StatCard
                label="Free blocks"
                value={formatNumber(data.capacity.freeSubnets)}
                hint={`of ${formatNumber(data.subnet.subnetsInVpc)} in the VPC`}
              />
            </div>

            <div className="min-w-0 rounded-md border border-border-default bg-surface p-3">
              <p className="text-[11px] font-medium text-ink">
                Reserved in {data.subnets[0]?.cidr}
              </p>
              <p className="mt-0.5 text-[10px] text-ink-muted">
                Same 5 offsets in every /{data.subnet.prefix} subnet
              </p>
              <ul className="mt-2 space-y-1.5">
                {data.reservedBreakdown.map((item) => (
                  <li key={item.role} className="flex gap-2 text-[11px] leading-relaxed">
                    <span className="w-28 shrink-0 font-mono tabular-nums text-ink">
                      {item.address}
                    </span>
                    <span className="min-w-0 text-ink-muted">{item.purpose}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="min-w-0 overflow-hidden rounded-md border border-border-default">
              <div className="flex items-center justify-between gap-2 border-b border-border-default bg-subtle px-2.5 py-1.5">
                <span className="text-[11px] font-medium text-ink">Allocated subnets</span>
                <span className="font-mono text-[10px] tabular-nums text-ink-muted">
                  {plural(data.capacity.plannedSubnets, "subnet")}
                </span>
              </div>
              <div className="max-h-64 overflow-auto">
                <table className="w-full min-w-[460px] border-collapse text-left text-[11px]">
                  <caption className="sr-only">
                    Allocated subnets with Availability Zone, CIDR, usable range, and usable address
                    count
                  </caption>
                  <thead className="sticky top-0 bg-subtle text-ink-muted">
                    <tr>
                      <th scope="col" className="px-2.5 py-1 font-medium">
                        #
                      </th>
                      <th scope="col" className="px-2 py-1 font-medium">
                        AZ
                      </th>
                      <th scope="col" className="px-2 py-1 font-medium">
                        CIDR
                      </th>
                      <th scope="col" className="px-2 py-1 font-medium">
                        Usable range
                      </th>
                      <th scope="col" className="px-2.5 py-1 text-right font-medium">
                        Usable
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.subnets.map((row) => (
                      <tr key={row.index} className="border-t border-border-default">
                        <td className="px-2.5 py-1 font-mono tabular-nums text-ink-muted">
                          {row.index}
                        </td>
                        <td className="whitespace-nowrap px-2 py-1 font-mono text-ink-muted">
                          {row.az}
                        </td>
                        <td className="whitespace-nowrap px-2 py-1 font-mono text-ink">
                          {row.cidr}
                        </td>
                        <td className="whitespace-nowrap px-2 py-1 font-mono text-ink-muted">
                          {row.firstUsable} – {row.lastUsable}
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-1 text-right font-mono tabular-nums text-ink">
                          {formatNumber(row.usableAddresses)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {data.capacity.freeSubnets > 0 && data.freeSubnetPreview.length > 0 && (
                <p className="border-t border-border-default bg-surface px-2.5 py-1.5 font-mono text-[10px] leading-relaxed text-ink-muted">
                  Next free: {data.freeSubnetPreview[0].cidr}
                  {data.capacity.freeSubnets > 1
                    ? ` (+${formatNumber(data.capacity.freeSubnets - 1)} more)`
                    : ""}
                </p>
              )}
            </div>

            {data.warnings.length > 0 && (
              <ul className="space-y-1 rounded-md border border-border-default bg-surface p-2.5 text-[11px] leading-relaxed text-ink-muted">
                {data.warnings.map((warning) => (
                  <li key={warning} className="flex gap-1.5">
                    <AlertTriangle
                      size={12}
                      strokeWidth={1.75}
                      className="mt-0.5 shrink-0 text-accent"
                    />
                    <span className="min-w-0">{warning}</span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}

        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tool-output" className="font-medium text-ink">
            {format === "json" ? "JSON output" : "CIDR plan"}
          </label>
          <div className="inline-flex rounded-md border border-border-default bg-subtle p-0.5 text-[11px]">
            {FORMATS.map((option) => {
              const Icon = option.icon;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={format === option.value}
                  onClick={() => setFormat(option.value)}
                  className={`inline-flex items-center gap-1 rounded px-2 py-1 font-medium transition-colors ${
                    format === option.value
                      ? "bg-surface text-ink shadow-sm"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  <Icon size={12} strokeWidth={1.75} />
                  {option.label}
                </button>
              );
            })}
          </div>
        </div>

        <textarea
          id="tool-output"
          readOnly
          value={outputText}
          spellCheck={false}
          placeholder="The subnet plan appears here..."
          className="ph-no-capture min-h-[260px] w-full min-w-0 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          data-ph-no-capture
        />
      </div>
    </ToolWorkspace>
  );
}

function StatCard({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="min-w-0 rounded-md border border-border-default bg-surface p-2.5">
      <p className="text-[11px] text-ink-muted">{label}</p>
      <p className="mt-0.5 truncate font-mono text-sm font-medium tabular-nums text-ink">{value}</p>
      <p className="mt-0.5 truncate font-mono text-[10px] tabular-nums text-ink-muted">{hint}</p>
    </div>
  );
}
