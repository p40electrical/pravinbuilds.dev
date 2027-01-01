import {
  AlertCircle,
  AlertTriangle,
  Braces,
  CheckCircle2,
  Cpu,
  FileCode,
  Info,
  MemoryStick,
  Server,
  ShieldCheck,
} from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  type AnalysisResult,
  type AnalysisSuccess,
  analyzeManifest,
  CPU_REFERENCE,
  convertQuantities,
  formatBinaryBytes,
  formatCores,
  formatCpuMillis,
  formatDecimalBytes,
  formatInt,
  formatMiB,
  formatPercentOfCore,
  MEMORY_REFERENCE,
  type Mode,
  SAMPLE_MANIFEST,
  SAMPLE_OPTIONS,
  SAMPLE_QUANTITIES,
} from "./logic";
import { meta } from "./meta";

type OutputTab = "report" | "json";

interface SharedState {
  mode?: Mode;
  manifest?: string;
  quantities?: string;
  replicas?: string;
  nodeCpu?: string;
  nodeMemory?: string;
  tab?: OutputTab;
}

const areaClass =
  "ph-no-capture min-h-[240px] w-full min-w-0 resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[12px] leading-5 text-ink placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const fieldClass =
  "ph-no-capture h-9 w-full min-w-0 rounded-md border border-border-default bg-canvas px-2.5 font-mono text-[12px] text-ink placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const labelClass = "text-[11px] font-medium text-ink";

function successOf(result: AnalysisResult | null): AnalysisSuccess | null {
  if (!result) return null;
  return result.ok ? result : null;
}

function findingStyles(severity: "error" | "warn" | "info"): string {
  if (severity === "error") return "border-danger/30 bg-danger/10 text-danger";
  if (severity === "warn") return "border-accent/30 bg-accent/5 text-ink";
  return "border-border-default bg-subtle text-ink-muted";
}

function FindingIcon({ severity }: { severity: "error" | "warn" | "info" }) {
  if (severity === "error") {
    return <AlertCircle size={13} strokeWidth={1.75} className="mt-0.5 shrink-0" />;
  }
  if (severity === "warn") {
    return <AlertTriangle size={13} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />;
  }
  return <Info size={13} strokeWidth={1.75} className="mt-0.5 shrink-0" />;
}

function StatCard({
  icon,
  label,
  value,
  hint,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <div className="min-w-0 rounded-md border border-border-default bg-surface p-2.5">
      <p className="flex items-center gap-1 text-[11px] text-ink-muted">
        {icon}
        {label}
      </p>
      <p className="mt-0.5 break-words font-mono text-sm tabular-nums text-ink">{value}</p>
      {hint && (
        <p className="mt-0.5 break-words text-[11px] leading-relaxed text-ink-muted">{hint}</p>
      )}
    </div>
  );
}

export default function Tool() {
  const [mode, setMode] = useState<Mode>("manifest");
  const [manifest, setManifest] = useState("");
  const [quantities, setQuantities] = useState("");
  const [replicas, setReplicas] = useState("");
  const [nodeCpu, setNodeCpu] = useState("");
  const [nodeMemory, setNodeMemory] = useState("");
  const [tab, setTab] = useState<OutputTab>("report");
  const [manualError, setManualError] = useState<string | null>(null);

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      if (/^\s*(?:apiVersion|kind):/m.test(chained)) {
        setManifest(chained);
        setMode("manifest");
      } else {
        setQuantities(chained);
        setMode("quantity");
      }
      return;
    }
    decodeStateFromHash<SharedState>().then((restored) => {
      if (!restored) return;
      if (restored.mode === "manifest" || restored.mode === "quantity") setMode(restored.mode);
      if (typeof restored.manifest === "string") setManifest(restored.manifest);
      if (typeof restored.quantities === "string") setQuantities(restored.quantities);
      if (typeof restored.replicas === "string") setReplicas(restored.replicas);
      if (typeof restored.nodeCpu === "string") setNodeCpu(restored.nodeCpu);
      if (typeof restored.nodeMemory === "string") setNodeMemory(restored.nodeMemory);
      if (restored.tab === "json" || restored.tab === "report") setTab(restored.tab);
    });
  }, []);

  const result = useMemo(() => {
    if (mode === "manifest") {
      if (!manifest.trim()) return null;
      if (replicas.trim() === "" && nodeCpu.trim() === "" && nodeMemory.trim() === "") {
        return analyzeManifest(manifest, {});
      }
      return analyzeManifest(manifest, { replicas, nodeCpu, nodeMemory });
    }
    if (!quantities.trim()) return null;
    return convertQuantities(quantities);
  }, [mode, manifest, quantities, replicas, nodeCpu, nodeMemory]);

  const error = manualError ?? (result && !result.ok ? result.error : null);
  const success = successOf(result);
  const manifestData = success?.mode === "manifest" ? success.manifest : null;
  const quantityRows = success?.mode === "quantity" ? success.rows : null;
  const outputText = success ? (tab === "json" ? success.jsonText : success.reportText) : "";

  const handleRun = () => {
    if (mode === "manifest" && !manifest.trim()) {
      setManualError("Paste a Kubernetes manifest first, or click Load Example.");
      return;
    }
    if (mode === "quantity" && !quantities.trim()) {
      setManualError("Enter at least one quantity such as 250m or 512Mi, or click Load Example.");
      return;
    }
    setManualError(null);
  };

  const clearError = () => {
    if (manualError) setManualError(null);
  };

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel={mode === "manifest" ? "Analyze manifest" : "Convert quantities"}
      outputText={outputText}
      error={error}
      chainTargets={tab === "json" && success ? meta.chainTargets : []}
      onRun={handleRun}
      onLoadExample={() => {
        setManualError(null);
        if (mode === "manifest") {
          setManifest(SAMPLE_MANIFEST);
          setReplicas(SAMPLE_OPTIONS.replicas);
          setNodeCpu(SAMPLE_OPTIONS.nodeCpu);
          setNodeMemory(SAMPLE_OPTIONS.nodeMemory);
        } else {
          setQuantities(SAMPLE_QUANTITIES);
        }
      }}
      onClear={() => {
        setManifest("");
        setQuantities("");
        setReplicas("");
        setNodeCpu("");
        setNodeMemory("");
        setManualError(null);
      }}
      onShareState={async () =>
        encodeStateToHash({ mode, manifest, quantities, replicas, nodeCpu, nodeMemory, tab })
      }
    >
      <div className="flex min-w-0 flex-col gap-3">
        <fieldset
          className="m-0 flex min-w-0 flex-wrap items-center gap-1.5 border-0 p-0"
          aria-label="Input mode"
        >
          {(
            [
              { value: "manifest", label: "Manifest YAML", icon: FileCode },
              { value: "quantity", label: "Quick convert", icon: Braces },
            ] as const
          ).map((option) => {
            const Icon = option.icon;
            const active = mode === option.value;
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setMode(option.value);
                  setManualError(null);
                }}
                className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                  active
                    ? "border-accent bg-accent/10 text-ink"
                    : "border-border-default bg-surface text-ink-muted hover:border-accent hover:text-ink"
                }`}
              >
                <Icon size={14} strokeWidth={1.75} />
                {option.label}
              </button>
            );
          })}
        </fieldset>

        {mode === "manifest" ? (
          <>
            <div className="flex flex-col gap-2">
              <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
                <label htmlFor="resource-manifest" className="font-medium text-ink">
                  Pod or workload manifest
                </label>
                <span className="font-mono text-[11px] tabular-nums">{manifest.length} chars</span>
              </div>
              <textarea
                id="resource-manifest"
                value={manifest}
                onChange={(event) => {
                  setManifest(event.target.value);
                  clearError();
                }}
                spellCheck={false}
                rows={12}
                placeholder={`apiVersion: v1
kind: Pod
metadata:
  name: api
spec:
  containers:
    - name: api
      resources:
        requests:
          cpu: 250m
          memory: 512Mi
        limits:
          cpu: "1"
          memory: 1Gi`}
                className={areaClass}
                data-ph-no-capture
              />
              <p className="text-[11px] leading-relaxed text-ink-muted">
                Pod, Deployment, StatefulSet, DaemonSet, ReplicaSet, Job, or CronJob. Parses block
                and inline <code>{"{ cpu: 250m, memory: 512Mi }"}</code> resources and reports the
                exact line for invalid quantities.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="flex min-w-0 flex-col gap-1.5">
                <label htmlFor="resource-replicas" className={labelClass}>
                  Replicas (optional)
                </label>
                <input
                  id="resource-replicas"
                  inputMode="numeric"
                  value={replicas}
                  onChange={(event) => {
                    setReplicas(event.target.value);
                    clearError();
                  }}
                  placeholder="from manifest"
                  className={fieldClass}
                  data-ph-no-capture
                />
              </div>
              <div className="flex min-w-0 flex-col gap-1.5">
                <label htmlFor="resource-node-cpu" className={labelClass}>
                  Node allocatable CPU
                </label>
                <input
                  id="resource-node-cpu"
                  value={nodeCpu}
                  onChange={(event) => {
                    setNodeCpu(event.target.value);
                    clearError();
                  }}
                  spellCheck={false}
                  placeholder="8"
                  className={fieldClass}
                  data-ph-no-capture
                />
              </div>
              <div className="flex min-w-0 flex-col gap-1.5">
                <label htmlFor="resource-node-memory" className={labelClass}>
                  Node allocatable memory
                </label>
                <input
                  id="resource-node-memory"
                  value={nodeMemory}
                  onChange={(event) => {
                    setNodeMemory(event.target.value);
                    clearError();
                  }}
                  spellCheck={false}
                  placeholder="16Gi"
                  className={fieldClass}
                  data-ph-no-capture
                />
              </div>
            </div>
            <p className="text-[11px] leading-relaxed text-ink-muted">
              Node values are optional. The fit estimate divides allocatable CPU and memory by the
              pod&apos;s effective requests, so it ignores DaemonSets and system pods.
            </p>
          </>
        ) : (
          <div className="flex flex-col gap-2">
            <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
              <label htmlFor="resource-quantities" className="font-medium text-ink">
                Quantities, one per line
              </label>
              <span className="font-mono text-[11px] tabular-nums">{quantities.length} chars</span>
            </div>
            <textarea
              id="resource-quantities"
              value={quantities}
              onChange={(event) => {
                setQuantities(event.target.value);
                clearError();
              }}
              spellCheck={false}
              rows={12}
              placeholder={`cpu: 250m
cpu: 0.25
memory: 512Mi
memory: 512M
memory: 2Gi
memory: 2G`}
              className={areaClass}
              data-ph-no-capture
            />
            <p className="text-[11px] leading-relaxed text-ink-muted">
              Prefix a line with <code>cpu:</code> or <code>memory:</code> (or <code>=</code>), or
              leave it unlabeled: <code>m</code>, <code>u</code>, <code>n</code>, and plain numbers
              are read as CPU, while <code>Mi</code>, <code>M</code>, <code>Gi</code>,{" "}
              <code>G</code>, and exponents such as <code>129e6</code> are read as memory. Text
              after <code>#</code> is ignored.
            </p>
          </div>
        )}

        <details
          className="ph-no-capture rounded-md border border-border-default bg-surface p-3"
          data-ph-no-capture
        >
          <summary className="cursor-pointer text-xs font-medium text-ink">
            Millicore and MiB reference
          </summary>
          <div className="mt-2 flex min-w-0 flex-col gap-3">
            <div className="min-w-0 overflow-x-auto rounded-md border border-border-default">
              <table className="w-full min-w-[300px] border-collapse text-left text-[11px]">
                <caption className="sr-only">CPU millicores to cores conversion</caption>
                <thead className="bg-subtle text-ink-muted">
                  <tr>
                    <th scope="col" className="px-2.5 py-1.5 font-medium">
                      Millicores
                    </th>
                    <th scope="col" className="px-2.5 py-1.5 font-medium">
                      Cores
                    </th>
                    <th scope="col" className="px-2.5 py-1.5 font-medium">
                      Share of 1 core
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {CPU_REFERENCE.map((row) => (
                    <tr key={row.millicores} className="border-t border-border-default">
                      <td className="px-2.5 py-1.5 font-mono text-ink">{row.millicores}</td>
                      <td className="px-2.5 py-1.5 font-mono tabular-nums text-ink-muted">
                        {row.cores}
                      </td>
                      <td className="px-2.5 py-1.5 font-mono tabular-nums text-ink-muted">
                        {row.percent}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="min-w-0 overflow-x-auto rounded-md border border-border-default">
              <table className="w-full min-w-[460px] border-collapse text-left text-[11px]">
                <caption className="sr-only">Binary Mi and decimal M memory comparison</caption>
                <thead className="bg-subtle text-ink-muted">
                  <tr>
                    <th scope="col" className="px-2.5 py-1.5 font-medium">
                      Binary
                    </th>
                    <th scope="col" className="px-2.5 py-1.5 font-medium">
                      Bytes
                    </th>
                    <th scope="col" className="px-2.5 py-1.5 font-medium">
                      Decimal
                    </th>
                    <th scope="col" className="px-2.5 py-1.5 font-medium">
                      Bytes
                    </th>
                    <th scope="col" className="px-2.5 py-1.5 font-medium">
                      Gap
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {MEMORY_REFERENCE.map((row) => (
                    <tr key={row.binary} className="border-t border-border-default">
                      <td className="px-2.5 py-1.5 font-mono text-ink">{row.binary}</td>
                      <td className="px-2.5 py-1.5 font-mono tabular-nums text-ink-muted">
                        {row.bytes}
                      </td>
                      <td className="px-2.5 py-1.5 font-mono text-ink">{row.decimal}</td>
                      <td className="px-2.5 py-1.5 font-mono tabular-nums text-ink-muted">
                        {row.decimalBytes}
                      </td>
                      <td className="px-2.5 py-1.5 text-ink-muted">{row.gap}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </details>
      </div>

      <div className="ph-no-capture flex min-w-0 flex-col gap-3" data-ph-no-capture>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <fieldset
            className="m-0 flex min-w-0 items-center gap-1.5 border-0 p-0"
            aria-label="Output format"
          >
            {(
              [
                { value: "report", label: "Report" },
                { value: "json", label: "JSON" },
              ] as const
            ).map((option) => {
              const active = tab === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setTab(option.value)}
                  className={`inline-flex h-7 items-center rounded-md border px-2.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                    active
                      ? "border-accent bg-accent/10 text-ink"
                      : "border-border-default bg-surface text-ink-muted hover:border-accent hover:text-ink"
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </fieldset>
          {success && (
            <span className="font-mono text-[11px] tabular-nums text-ink-muted">
              {success.mode === "manifest"
                ? `${success.findings.filter((finding) => finding.severity === "error").length} errors · ${success.findings.filter((finding) => finding.severity === "warn").length} warnings`
                : `${success.rows.length} lines`}
            </span>
          )}
        </div>

        {!success && (
          <div className="flex min-h-[160px] flex-col items-center justify-center gap-2 rounded-md border border-dashed border-border-default bg-subtle px-4 py-6 text-center">
            <CalculatorGlyph />
            <p className="text-xs font-medium text-ink">
              {mode === "manifest" ? "Waiting for a manifest" : "Waiting for quantities"}
            </p>
            <p className="max-w-sm text-[11px] leading-relaxed text-ink-muted">
              {mode === "manifest"
                ? "Paste a Pod or workload YAML, or click Load Example to see totals, QoS, init peak, and node fit."
                : "Enter one quantity per line such as 250m or 512Mi, or click Load Example."}
            </p>
          </div>
        )}

        {manifestData && (
          <>
            <div className="grid grid-cols-2 gap-2">
              <StatCard
                icon={<Cpu size={12} strokeWidth={1.75} />}
                label="CPU requests"
                value={formatCpuMillis(manifestData.effective.cpuRequestMillis)}
                hint={`${formatCores(manifestData.effective.cpuRequestMillis)} cores per pod · ${formatCores(manifestData.footprint.cpuRequestMillis)} cores at ${manifestData.replicas}×`}
              />
              <StatCard
                icon={<Cpu size={12} strokeWidth={1.75} />}
                label="CPU limits"
                value={
                  manifestData.effective.cpuLimitMillis === null
                    ? "unbounded"
                    : formatCpuMillis(manifestData.effective.cpuLimitMillis)
                }
                hint={
                  manifestData.effective.cpuLimitMillis === null
                    ? `no limit: ${manifestData.limitsUnset.cpu.join(", ") || "pod-level"}`
                    : `${formatCores(manifestData.footprint.cpuLimitMillis ?? 0)} cores at ${manifestData.replicas}×`
                }
              />
              <StatCard
                icon={<MemoryStick size={12} strokeWidth={1.75} />}
                label="Memory requests"
                value={formatBinaryBytes(manifestData.effective.memRequestBytes)}
                hint={`${formatMiB(manifestData.effective.memRequestBytes)} per pod · ${formatBinaryBytes(manifestData.footprint.memRequestBytes)} at ${manifestData.replicas}×`}
              />
              <StatCard
                icon={<MemoryStick size={12} strokeWidth={1.75} />}
                label="Memory limits"
                value={
                  manifestData.effective.memLimitBytes === null
                    ? "unbounded"
                    : formatBinaryBytes(manifestData.effective.memLimitBytes)
                }
                hint={
                  manifestData.effective.memLimitBytes === null
                    ? `no limit: ${manifestData.limitsUnset.memory.join(", ") || "pod-level"}`
                    : `${formatBinaryBytes(manifestData.footprint.memLimitBytes ?? 0)} at ${manifestData.replicas}×`
                }
              />
              <StatCard
                icon={<ShieldCheck size={12} strokeWidth={1.75} />}
                label="QoS class"
                value={manifestData.qos}
                hint={`${manifestData.kind}/${manifestData.name} · ${manifestData.replicas} replica${manifestData.replicas === 1 ? "" : "s"} (${manifestData.replicasSource})`}
              />
              {manifestData.nodeFit && (
                <StatCard
                  icon={<Server size={12} strokeWidth={1.75} />}
                  label="Pods per node"
                  value={
                    manifestData.nodeFit.maxPods === null
                      ? "unbounded"
                      : String(manifestData.nodeFit.maxPods)
                  }
                  hint={nodeFitHint(manifestData.nodeFit)}
                />
              )}
            </div>

            {manifestData.initPeak && (
              <p className="rounded-md border border-border-default bg-subtle px-2.5 py-1.5 text-[11px] leading-relaxed text-ink-muted">
                <span className="font-medium text-ink">Init peak:</span> CPU{" "}
                {formatCpuMillis(manifestData.initPeak.cpuRequestMillis)}, memory{" "}
                {formatBinaryBytes(manifestData.initPeak.memRequestBytes)} ·{" "}
                <span className="font-medium text-ink">Steady state:</span> CPU{" "}
                {formatCpuMillis(manifestData.steady.cpuRequestMillis)}, memory{" "}
                {formatBinaryBytes(manifestData.steady.memRequestBytes)}. The higher value is
                scheduled.
              </p>
            )}

            {success?.findings && success.findings.length > 0 && (
              <div className="flex max-h-56 flex-col gap-1.5 overflow-y-auto">
                {success.findings.map((finding) => (
                  <div
                    key={`${finding.code}-${finding.line ?? "x"}-${finding.column ?? "x"}-${finding.message}`}
                    className={`flex items-start gap-1.5 rounded-md border px-2.5 py-1.5 text-[11px] leading-relaxed ${findingStyles(finding.severity)}`}
                    title={
                      finding.line !== undefined
                        ? `Line ${finding.line}${finding.column !== undefined ? `, column ${finding.column}` : ""}`
                        : undefined
                    }
                  >
                    <FindingIcon severity={finding.severity} />
                    <span className="min-w-0 break-words">
                      {finding.line !== undefined && (
                        <span className="mr-1 font-mono text-[10px] opacity-80">
                          L{finding.line}
                        </span>
                      )}
                      {finding.message}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="min-w-0 overflow-x-auto rounded-md border border-border-default">
              <table className="w-full min-w-[520px] border-collapse text-left text-[11px]">
                <caption className="sr-only">Container requests and limits</caption>
                <thead className="bg-subtle text-ink-muted">
                  <tr>
                    <th scope="col" className="px-2.5 py-1.5 font-medium">
                      Container
                    </th>
                    <th scope="col" className="px-2.5 py-1.5 font-medium">
                      Role
                    </th>
                    <th scope="col" className="px-2.5 py-1.5 font-medium">
                      CPU req
                    </th>
                    <th scope="col" className="px-2.5 py-1.5 font-medium">
                      CPU lim
                    </th>
                    <th scope="col" className="px-2.5 py-1.5 font-medium">
                      Mem req
                    </th>
                    <th scope="col" className="px-2.5 py-1.5 font-medium">
                      Mem lim
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {manifestData.containers.map((row) => (
                    <tr key={row.name} className="border-t border-border-default align-top">
                      <td className="break-all px-2.5 py-1.5 font-mono text-ink">{row.name}</td>
                      <td className="whitespace-nowrap px-2.5 py-1.5 text-ink-muted">{row.role}</td>
                      <td
                        className="whitespace-nowrap px-2.5 py-1.5 font-mono tabular-nums text-ink"
                        title={
                          row.cpuRequestDefaulted
                            ? "Defaulted from limits.cpu"
                            : row.cpuRequestMillis !== null
                              ? `${formatCores(row.cpuRequestMillis)} cores`
                              : undefined
                        }
                      >
                        {row.cpuRequestMillis !== null
                          ? formatCpuMillis(row.cpuRequestMillis)
                          : row.cpuLimitMillis !== null
                            ? `${formatCpuMillis(row.cpuLimitMillis)}*`
                            : "—"}
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-1.5 font-mono tabular-nums text-ink">
                        {row.cpuLimitMillis !== null ? formatCpuMillis(row.cpuLimitMillis) : "—"}
                      </td>
                      <td
                        className="whitespace-nowrap px-2.5 py-1.5 font-mono tabular-nums text-ink"
                        title={
                          row.memRequestDefaulted
                            ? "Defaulted from limits.memory"
                            : row.memRequestBytes !== null
                              ? `${formatInt(row.memRequestBytes)} bytes`
                              : undefined
                        }
                      >
                        {row.memRequestBytes !== null
                          ? formatBinaryBytes(row.memRequestBytes)
                          : row.memLimitBytes !== null
                            ? `${formatBinaryBytes(row.memLimitBytes)}*`
                            : "—"}
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-1.5 font-mono tabular-nums text-ink">
                        {row.memLimitBytes !== null ? formatBinaryBytes(row.memLimitBytes) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {(manifestData.containers.some(
              (row) => row.cpuRequestDefaulted || row.memRequestDefaulted,
            ) ||
              manifestData.ignoredResources.length > 0) && (
              <p className="text-[11px] leading-relaxed text-ink-muted">
                {manifestData.containers.some(
                  (row) => row.cpuRequestDefaulted || row.memRequestDefaulted,
                ) && (
                  <>
                    <span className="font-mono">*</span> request defaulted from the limit because{" "}
                    <code>requests</code> is not set.{" "}
                  </>
                )}
                {manifestData.ignoredResources.length > 0 && (
                  <>
                    Ignored keys:{" "}
                    <span className="break-all font-mono">
                      {manifestData.ignoredResources.join(", ")}
                    </span>
                    .
                  </>
                )}
              </p>
            )}
          </>
        )}

        {quantityRows && (
          <>
            <div className="flex flex-wrap gap-2 text-[11px] text-ink-muted">
              <span className="rounded-md border border-border-default bg-subtle px-2 py-1 font-mono tabular-nums">
                {quantityRows.length} converted
              </span>
              <span className="rounded-md border border-border-default bg-subtle px-2 py-1 font-mono tabular-nums">
                {quantityRows.filter((row) => row.kind === "cpu").length} CPU
              </span>
              <span className="rounded-md border border-border-default bg-subtle px-2 py-1 font-mono tabular-nums">
                {quantityRows.filter((row) => row.kind === "memory").length} memory
              </span>
            </div>
            <div className="min-w-0 overflow-x-auto rounded-md border border-border-default">
              <table className="w-full min-w-[560px] border-collapse text-left text-[11px]">
                <caption className="sr-only">Quantity conversions</caption>
                <thead className="bg-subtle text-ink-muted">
                  <tr>
                    <th scope="col" className="px-2.5 py-1.5 font-medium">
                      Input
                    </th>
                    <th scope="col" className="px-2.5 py-1.5 font-medium">
                      Kind
                    </th>
                    <th scope="col" className="px-2.5 py-1.5 font-medium">
                      Kubernetes
                    </th>
                    <th scope="col" className="px-2.5 py-1.5 font-medium">
                      Result
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {quantityRows.map((row) => (
                    <tr key={row.line} className="border-t border-border-default align-top">
                      <td className="whitespace-nowrap px-2.5 py-1.5 font-mono text-ink">
                        {row.label ? `${row.label}: ${row.input}` : row.input}
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-1.5 text-ink-muted">
                        {row.kind}
                        {row.inferred && <span className="ml-1 text-[10px]">(inferred)</span>}
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-1.5 font-mono text-ink">
                        {row.canonical}
                      </td>
                      <td className="px-2.5 py-1.5 leading-relaxed text-ink-muted">
                        {row.cpu && (
                          <span className="font-mono tabular-nums text-ink">
                            {formatCores(row.cpu.effectiveMillicores)} cores (
                            {formatPercentOfCore(row.cpu.effectiveMillicores)} of 1 core)
                          </span>
                        )}
                        {row.memory && (
                          <span className="font-mono tabular-nums text-ink">
                            {formatInt(row.memory.effectiveBytes)} bytes ·{" "}
                            {formatBinaryBytes(row.memory.effectiveBytes)} ·{" "}
                            {formatDecimalBytes(row.memory.effectiveBytes)}
                          </span>
                        )}
                        {row.memory?.gapNote && (
                          <span className="mt-0.5 block text-[10px]">{row.memory.gapNote}</span>
                        )}
                        {row.warning && (
                          <span className="mt-0.5 flex items-start gap-1 text-[10px] text-accent">
                            <AlertTriangle
                              size={11}
                              strokeWidth={1.75}
                              className="mt-0.5 shrink-0"
                            />
                            <span className="min-w-0 break-words">{row.warning}</span>
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tool-output" className="font-medium text-ink">
            {tab === "json" ? "JSON payload" : "Text report"}
          </label>
          {success && (
            <span className="inline-flex items-center gap-1 text-[11px]">
              <CheckCircle2 size={12} strokeWidth={1.75} className="text-success" />
              {tab === "json" ? "Send to JSON Formatter to pretty-print" : "Ready to copy"}
            </span>
          )}
        </div>
        <textarea
          id="tool-output"
          readOnly
          value={outputText}
          spellCheck={false}
          placeholder="Totals, QoS class, findings, and the conversion report appear here..."
          className="ph-no-capture min-h-[200px] w-full min-w-0 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[12px] leading-5 text-ink placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          data-ph-no-capture
        />
      </div>
    </ToolWorkspace>
  );
}

function nodeFitHint(fit: {
  podsByCpu: number | null;
  podsByMemory: number | null;
  bottleneck: "cpu" | "memory" | "none";
}): string {
  const parts: string[] = [];
  if (fit.podsByCpu !== null) parts.push(`${fit.podsByCpu} by CPU`);
  if (fit.podsByMemory !== null) parts.push(`${fit.podsByMemory} by memory`);
  const bound = fit.bottleneck === "none" ? "" : ` · ${fit.bottleneck}-bound`;
  return `${parts.join(", ") || "0 requests"}${bound}`;
}

function CalculatorGlyph() {
  return (
    <span className="rounded-md bg-accent/10 p-2 text-accent">
      <FileCode size={16} strokeWidth={1.75} />
    </span>
  );
}
