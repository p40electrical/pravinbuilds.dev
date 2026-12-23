import { AlertTriangle, Braces, CheckCircle2, FileCode, Info, ShieldCheck } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  type CpuManagerPolicy,
  DEFAULT_OPTIONS,
  lintPodResize,
  SAMPLE_MANIFEST,
  SAMPLE_OPTIONS,
  SAMPLE_TARGET_MANIFEST,
  type SwapBehavior,
} from "./logic";
import { meta } from "./meta";

const SHARE_HASH_LIMIT = 16_000;

type OutputTab = "report" | "script" | "patch";

const TABS: { value: OutputTab; label: string; icon: typeof FileCode }[] = [
  { value: "report", label: "Lint report", icon: ShieldCheck },
  { value: "script", label: "kubectl resize", icon: FileCode },
  { value: "patch", label: "Patch JSON", icon: Braces },
];

const OUTPUT_LABELS: Record<OutputTab, string> = {
  report: "Lint report",
  script: "kubectl patch pod --subresource resize script",
  patch: "Patch JSON payload",
};

interface SharedState {
  manifest?: string;
  targetManifest?: string;
  swapBehavior?: SwapBehavior;
  cpuManagerPolicy?: CpuManagerPolicy;
  exclusiveCpusGate?: boolean;
  podLevelResourceManagersGate?: boolean;
  fullPcpusOnly?: boolean;
  cpusPerPhysicalCore?: number;
  tab?: OutputTab;
}

const areaClass =
  "ph-no-capture min-h-[180px] w-full min-w-0 resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[12px] leading-5 text-ink placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const fieldClass =
  "ph-no-capture h-9 w-full min-w-0 rounded-md border border-border-default bg-canvas px-2.5 text-[12px] text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const labelClass = "text-[11px] font-medium text-ink";

function isOutputTab(value: unknown): value is OutputTab {
  return value === "report" || value === "script" || value === "patch";
}

export default function Tool() {
  const [manifest, setManifest] = useState("");
  const [targetManifest, setTargetManifest] = useState("");
  const [swapBehavior, setSwapBehavior] = useState<SwapBehavior>(DEFAULT_OPTIONS.swapBehavior);
  const [cpuManagerPolicy, setCpuManagerPolicy] = useState<CpuManagerPolicy>(
    DEFAULT_OPTIONS.cpuManagerPolicy,
  );
  const [exclusiveCpusGate, setExclusiveCpusGate] = useState(DEFAULT_OPTIONS.exclusiveCpusGate);
  const [podLevelResourceManagersGate, setPodLevelResourceManagersGate] = useState(
    DEFAULT_OPTIONS.podLevelResourceManagersGate,
  );
  const [fullPcpusOnly, setFullPcpusOnly] = useState(DEFAULT_OPTIONS.fullPcpusOnly);
  const [cpusPerPhysicalCore, setCpusPerPhysicalCore] = useState(
    String(DEFAULT_OPTIONS.cpusPerPhysicalCore),
  );
  const [tab, setTab] = useState<OutputTab>("report");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    decodeStateFromHash<SharedState>().then((restored) => {
      if (!restored) return;
      if (typeof restored.manifest === "string") setManifest(restored.manifest);
      if (typeof restored.targetManifest === "string") setTargetManifest(restored.targetManifest);
      if (restored.swapBehavior === "LimitedSwap" || restored.swapBehavior === "NoSwap") {
        setSwapBehavior(restored.swapBehavior);
      }
      if (restored.cpuManagerPolicy === "static" || restored.cpuManagerPolicy === "none") {
        setCpuManagerPolicy(restored.cpuManagerPolicy);
      }
      if (typeof restored.exclusiveCpusGate === "boolean") {
        setExclusiveCpusGate(restored.exclusiveCpusGate);
      }
      if (typeof restored.podLevelResourceManagersGate === "boolean") {
        setPodLevelResourceManagersGate(restored.podLevelResourceManagersGate);
      }
      if (typeof restored.fullPcpusOnly === "boolean") setFullPcpusOnly(restored.fullPcpusOnly);
      if (typeof restored.cpusPerPhysicalCore === "number") {
        setCpusPerPhysicalCore(String(restored.cpusPerPhysicalCore));
      }
      if (isOutputTab(restored.tab)) setTab(restored.tab);
    });
  }, []);

  const cores = useMemo(() => {
    const parsed = Number(cpusPerPhysicalCore);
    if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed < 1) return 2;
    return Math.min(256, parsed);
  }, [cpusPerPhysicalCore]);

  const hasAnyInput = manifest.trim().length > 0 || targetManifest.trim().length > 0;

  const result = useMemo(() => {
    if (!hasAnyInput) return null;
    return lintPodResize({
      manifest,
      targetManifest,
      options: {
        swapBehavior,
        cpuManagerPolicy,
        exclusiveCpusGate,
        podLevelResourceManagersGate,
        fullPcpusOnly,
        cpusPerPhysicalCore: cores,
      },
    });
  }, [
    hasAnyInput,
    manifest,
    targetManifest,
    swapBehavior,
    cpuManagerPolicy,
    exclusiveCpusGate,
    podLevelResourceManagersGate,
    fullPcpusOnly,
    cores,
  ]);

  const resultError =
    result && !result.ok
      ? result.line
        ? `Line ${result.line}${result.column ? `, column ${result.column}` : ""}: ${result.error}`
        : result.error
      : null;

  const outputText = result?.ok
    ? tab === "report"
      ? result.reportText
      : tab === "script"
        ? result.scriptText
        : result.patchJsonText
    : "";

  const summary = useMemo(() => {
    if (!result) {
      return {
        ok: false,
        title: "Waiting for a manifest",
        detail:
          "Paste a Pod or workload manifest, optionally add the updated target manifest, or click Load Example. All checks run in this tab.",
      };
    }
    if (!result.ok) {
      return { ok: false, title: "Blocked: fix the input", detail: resultError ?? result.error };
    }
    const { stats, manifest: pod } = result;
    const warnText = `${stats.warnings} warning${stats.warnings === 1 ? "" : "s"}`;
    if (stats.blocked) {
      return {
        ok: false,
        title: `Blocked: ${stats.errors} error${stats.errors === 1 ? "" : "s"} in ${pod.kind} ${pod.name}`,
        detail: `QoS ${stats.qos}${stats.targetQos && stats.targetQos !== stats.qos ? ` -> ${stats.targetQos}` : ""} · ${warnText} · ${stats.targetProvided ? "kubectl script replaced with a blocked stub" : "lint only"}`,
      };
    }
    if (!stats.targetProvided) {
      return {
        ok: stats.warnings === 0,
        title: `Lint ok: ${pod.kind} ${pod.name} (${pod.qos})`,
        detail: `No blocking findings · ${warnText} · add a target manifest to generate Patch JSON and kubectl commands`,
      };
    }
    if (!stats.changesDetected) {
      return {
        ok: true,
        title: `No resource changes: ${pod.kind} ${pod.name}`,
        detail: `The target manifest has the same CPU and memory values · QoS ${stats.qos} · ${warnText}`,
      };
    }
    const qosChange =
      stats.targetQos && stats.targetQos !== stats.qos ? ` -> ${stats.targetQos}` : "";
    return {
      ok: stats.warnings === 0,
      title: `Resize ready: ${pod.kind} ${pod.name}`,
      detail: `QoS ${stats.qos}${qosChange} · ${warnText} · patch and kubectl --subresource resize command generated`,
    };
  }, [result, resultError]);

  const issues = useMemo(() => {
    if (!result?.ok) return [];
    const order = { error: 0, warn: 1, info: 2 } as const;
    return result.findings
      .filter((finding) => finding.severity === "error" || finding.severity === "warn")
      .sort((a, b) => order[a.severity] - order[b.severity]);
  }, [result]);

  const totalShareLength =
    manifest.length +
    targetManifest.length +
    swapBehavior.length +
    cpuManagerPolicy.length +
    String(cores).length;

  const clearError = () => setError(null);

  const handleClear = () => {
    setManifest("");
    setTargetManifest("");
    setSwapBehavior(DEFAULT_OPTIONS.swapBehavior);
    setCpuManagerPolicy(DEFAULT_OPTIONS.cpuManagerPolicy);
    setExclusiveCpusGate(DEFAULT_OPTIONS.exclusiveCpusGate);
    setPodLevelResourceManagersGate(DEFAULT_OPTIONS.podLevelResourceManagersGate);
    setFullPcpusOnly(DEFAULT_OPTIONS.fullPcpusOnly);
    setCpusPerPhysicalCore(String(DEFAULT_OPTIONS.cpusPerPhysicalCore));
    setTab("report");
    setError(null);
  };

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Lint manifest"
      chainTargets={meta.chainTargets}
      outputText={outputText}
      error={error ?? resultError}
      onRun={() => {
        if (!manifest.trim()) {
          setError("Paste a Kubernetes Pod or workload manifest first, or click Load Example.");
          return;
        }
        setError(null);
      }}
      onLoadExample={() => {
        setManifest(SAMPLE_MANIFEST);
        setTargetManifest(SAMPLE_TARGET_MANIFEST);
        setSwapBehavior(SAMPLE_OPTIONS.swapBehavior);
        setCpuManagerPolicy(SAMPLE_OPTIONS.cpuManagerPolicy);
        setExclusiveCpusGate(SAMPLE_OPTIONS.exclusiveCpusGate);
        setPodLevelResourceManagersGate(SAMPLE_OPTIONS.podLevelResourceManagersGate);
        setFullPcpusOnly(SAMPLE_OPTIONS.fullPcpusOnly);
        setCpusPerPhysicalCore(String(SAMPLE_OPTIONS.cpusPerPhysicalCore));
        setTab("report");
        setError(null);
      }}
      onClear={handleClear}
      onShareState={
        totalShareLength <= SHARE_HASH_LIMIT
          ? async () =>
              encodeStateToHash({
                manifest,
                targetManifest,
                swapBehavior,
                cpuManagerPolicy,
                exclusiveCpusGate,
                podLevelResourceManagersGate,
                fullPcpusOnly,
                cpusPerPhysicalCore: cores,
                tab,
              })
          : undefined
      }
    >
      <div className="ph-no-capture flex min-w-0 flex-col gap-3" data-ph-no-capture>
        <div className="flex min-h-6 items-center justify-between gap-2 text-xs text-ink-muted">
          <span className="font-medium text-ink">Manifests</span>
          <span className="font-mono text-[10px] tabular-nums">
            {totalShareLength.toLocaleString("en-US")} chars
          </span>
        </div>

        <div className="flex min-w-0 flex-col gap-1.5">
          <div className="flex min-h-5 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
            <label htmlFor="k8s-current-manifest" className="font-medium text-ink">
              current manifest (Pod or workload)
            </label>
            <span className="font-mono text-[10px] tabular-nums">
              {manifest.length.toLocaleString("en-US")} chars
            </span>
          </div>
          <textarea
            id="k8s-current-manifest"
            value={manifest}
            onChange={(event) => {
              setManifest(event.target.value);
              clearError();
            }}
            spellCheck={false}
            rows={12}
            placeholder={
              "apiVersion: v1\nkind: Pod\nmetadata:\n  name: orders-worker\nspec:\n  containers: ..."
            }
            className={areaClass}
            data-ph-no-capture
          />
        </div>

        <div className="flex min-w-0 flex-col gap-1.5">
          <div className="flex min-h-5 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
            <label htmlFor="k8s-target-manifest" className="font-medium text-ink">
              target manifest (optional, same Pod or workload)
            </label>
            <span className="font-mono text-[10px] tabular-nums">
              {targetManifest.length.toLocaleString("en-US")} chars
            </span>
          </div>
          <textarea
            id="k8s-target-manifest"
            value={targetManifest}
            onChange={(event) => {
              setTargetManifest(event.target.value);
              clearError();
            }}
            spellCheck={false}
            rows={12}
            placeholder={
              "Paste the full updated manifest with the same kind, name, and namespace.\nResource values you change are compared with the current manifest."
            }
            className={areaClass}
            data-ph-no-capture
          />
          <span className="text-[10px] leading-relaxed text-ink-muted">
            The target is the full manifest after your edits. The linter diffs CPU and memory for
            spec.resources and containers, then generates the resize patch. Leave it empty for a
            lint-only check.
          </span>
        </div>

        <fieldset className="min-w-0 rounded-md border border-border-default bg-subtle p-3">
          <legend className="px-1 text-[11px] font-medium text-ink">Node assumptions</legend>
          <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
            <label className="flex min-w-0 flex-col gap-1">
              <span className={labelClass}>memorySwap.swapBehavior</span>
              <select
                value={swapBehavior}
                onChange={(event) => {
                  setSwapBehavior(event.target.value === "LimitedSwap" ? "LimitedSwap" : "NoSwap");
                  clearError();
                }}
                className={fieldClass}
                data-ph-no-capture
              >
                <option value="NoSwap">NoSwap (default)</option>
                <option value="LimitedSwap">LimitedSwap</option>
              </select>
            </label>
            <label className="flex min-w-0 flex-col gap-1">
              <span className={labelClass}>cpuManagerPolicy</span>
              <select
                value={cpuManagerPolicy}
                onChange={(event) => {
                  setCpuManagerPolicy(event.target.value === "static" ? "static" : "none");
                  clearError();
                }}
                className={fieldClass}
                data-ph-no-capture
              >
                <option value="none">none (default)</option>
                <option value="static">static</option>
              </select>
            </label>
            <label className="flex min-w-0 items-start gap-2 text-[11px] leading-relaxed text-ink">
              <input
                type="checkbox"
                checked={exclusiveCpusGate}
                onChange={(event) => {
                  setExclusiveCpusGate(event.target.checked);
                  clearError();
                }}
                className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-accent"
              />
              <span className="min-w-0">InPlacePodVerticalScalingExclusiveCPUs enabled</span>
            </label>
            <label className="flex min-w-0 items-start gap-2 text-[11px] leading-relaxed text-ink">
              <input
                type="checkbox"
                checked={podLevelResourceManagersGate}
                onChange={(event) => {
                  setPodLevelResourceManagersGate(event.target.checked);
                  clearError();
                }}
                className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-accent"
              />
              <span className="min-w-0">PodLevelResourceManagers enabled</span>
            </label>
            <label className="flex min-w-0 items-start gap-2 text-[11px] leading-relaxed text-ink">
              <input
                type="checkbox"
                checked={fullPcpusOnly}
                onChange={(event) => {
                  setFullPcpusOnly(event.target.checked);
                  clearError();
                }}
                className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-accent"
              />
              <span className="min-w-0">static CPU manager full-pcpus-only</span>
            </label>
            <label className="flex min-w-0 flex-col gap-1">
              <span className={labelClass}>CPUs per physical core</span>
              <input
                type="number"
                min={1}
                max={256}
                step={1}
                value={cpusPerPhysicalCore}
                onChange={(event) => {
                  setCpusPerPhysicalCore(event.target.value);
                  clearError();
                }}
                className={fieldClass}
                data-ph-no-capture
              />
            </label>
          </div>
        </fieldset>

        <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-ink-muted">
          <Info size={12} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />
          <span className="min-w-0">
            The linter reads a YAML subset (block maps and lists, flow values, quoted strings,
            comments). It supports Pod, Deployment, StatefulSet, DaemonSet, ReplicaSet, Job, and
            CronJob. One manifest per box, up to 100,000 characters.
          </span>
        </p>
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
            <span className="mt-0.5 block break-words leading-relaxed text-ink-muted">
              {summary.detail}
            </span>
          </span>
        </output>

        {issues.length > 0 && (
          <ul
            className="ph-no-capture space-y-1 rounded-md border border-border-default bg-surface p-2.5 text-[11px] leading-relaxed text-ink-muted"
            data-ph-no-capture
          >
            {issues.slice(0, 8).map((finding) => (
              <li key={`${finding.code}-${finding.message}`} className="flex gap-1.5">
                <AlertTriangle
                  size={12}
                  strokeWidth={1.75}
                  className={`mt-0.5 shrink-0 ${finding.severity === "error" ? "text-danger" : "text-accent"}`}
                />
                <span
                  className={`min-w-0 break-words ${finding.severity === "error" ? "text-danger" : ""}`}
                >
                  {finding.line ? `Line ${finding.line}: ` : ""}
                  {finding.message}
                </span>
              </li>
            ))}
            {issues.length > 8 && (
              <li className="pl-4 text-[10px] text-ink-muted">
                +{issues.length - 8} more in the Lint report tab.
              </li>
            )}
          </ul>
        )}

        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tool-output" className="font-medium text-ink">
            {OUTPUT_LABELS[tab]}
          </label>
          <div className="inline-flex flex-wrap rounded-md border border-border-default bg-subtle p-0.5 text-[11px]">
            {TABS.map((option) => {
              const Icon = option.icon;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={tab === option.value}
                  onClick={() => setTab(option.value)}
                  className={`inline-flex items-center gap-1 rounded px-2 py-1 font-medium transition-colors ${
                    tab === option.value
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
          placeholder="The lint report, kubectl patch script, and Patch JSON appear here."
          className="ph-no-capture min-h-[360px] w-full min-w-0 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[460px]"
          data-ph-no-capture
        />

        <p className="text-[11px] leading-relaxed text-ink-muted">
          Checks target Kubernetes v1.38: pod-level requests cover the effective aggregate container
          request (regular containers plus sidecars, and the init peak where sidecars listed before
          an init container count toward it); container limits stay at or below the pod-level limit;
          CPU and memory cannot be removed or change QoS class; On LimitedSwap nodes, swap
          eligibility and effective memory requests are fixed at creation. Exclusive-CPU findings
          assume current requests match allocated baseline CPUs when no resize is pending. Verify
          node feature gates and run the generated kubectl command yourself.
        </p>
      </div>
    </ToolWorkspace>
  );
}
