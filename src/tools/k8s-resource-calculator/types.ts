import type { ParsedCpuQuantity, ParsedMemoryQuantity, ResourceKind } from "./quantities";
import type { EntryPos } from "./yaml";

export type Mode = "manifest" | "quantity";
export type QosClass = "Guaranteed" | "Burstable" | "BestEffort";
export type Severity = "error" | "warn" | "info";

export interface Finding {
  severity: Severity;
  code: string;
  message: string;
  line?: number;
  column?: number;
}

export interface ContainerRow {
  name: string;
  role: "regular" | "init" | "sidecar";
  line: number;
  cpuRequestMillis: number | null;
  cpuRequestDefaulted: boolean;
  cpuLimitMillis: number | null;
  cpuRequestEffectiveMillis: number;
  memRequestBytes: number | null;
  memRequestDefaulted: boolean;
  memLimitBytes: number | null;
  memRequestEffectiveBytes: number;
}

export interface ResourceTotals {
  cpuRequestMillis: number;
  cpuLimitMillis: number | null;
  memRequestBytes: number;
  memLimitBytes: number | null;
}

export interface NodeFit {
  cpuAllocMillis: number | null;
  memAllocBytes: number | null;
  podsByCpu: number | null;
  podsByMemory: number | null;
  maxPods: number | null;
  bottleneck: "cpu" | "memory" | "none";
}

export interface ManifestAnalysis {
  kind: string;
  name: string;
  namespace: string;
  replicas: number;
  replicasSource: "manifest" | "override" | "default";
  qos: QosClass;
  containers: ContainerRow[];
  steady: ResourceTotals;
  initPeak: ResourceTotals | null;
  effective: ResourceTotals;
  podLevel: ResourceTotals | null;
  footprint: ResourceTotals;
  nodeFit: NodeFit | null;
  ignoredResources: string[];
  limitsUnset: { cpu: string[]; memory: string[] };
}

export interface QuantityRow {
  line: number;
  input: string;
  label: string | null;
  kind: ResourceKind;
  inferred: boolean;
  canonical: string;
  warning: string | null;
  cpu: {
    millicores: number;
    effectiveMillicores: number;
    cores: number;
    percentOfCore: number;
    canonical: string;
  } | null;
  memory: {
    bytes: number;
    effectiveBytes: number;
    canonical: string;
    gapNote: string | null;
    mib: number;
    gib: number;
    mb: number;
    gb: number;
  } | null;
}

export interface AnalyzeOptions {
  replicas?: string | number | null;
  nodeCpu?: string;
  nodeMemory?: string;
}

export interface AnalyzeRequest {
  mode?: Mode;
  manifest?: string;
  quantities?: string;
  options?: AnalyzeOptions;
}

export interface AnalyzeStats {
  mode: Mode;
  errors: number;
  warnings: number;
  infos: number;
  blocked: boolean;
  containers?: number;
  qos?: QosClass;
  replicas?: number;
  rows?: number;
  cpuRequestMillis?: number;
  memRequestBytes?: number;
}

export interface AnalysisFailure {
  ok: false;
  error: string;
  line?: number;
  column?: number;
  field?: string;
}

interface AnalysisSuccessBase {
  ok: true;
  findings: Finding[];
  reportText: string;
  jsonText: string;
  stats: AnalyzeStats;
}

export type ManifestAnalysisResult = AnalysisSuccessBase & {
  mode: "manifest";
  manifest: ManifestAnalysis;
};

export type QuantityAnalysisResult = AnalysisSuccessBase & {
  mode: "quantity";
  rows: QuantityRow[];
};

export type AnalysisSuccess = ManifestAnalysisResult | QuantityAnalysisResult;
export type AnalysisResult = AnalysisSuccess | AnalysisFailure;

export interface ParsedResources {
  cpuReq: ParsedCpuQuantity | null;
  cpuLim: ParsedCpuQuantity | null;
  memReq: ParsedMemoryQuantity | null;
  memLim: ParsedMemoryQuantity | null;
  pos: {
    cpuReq: EntryPos | null;
    cpuLim: EntryPos | null;
    memReq: EntryPos | null;
    memLim: EntryPos | null;
  };
}
