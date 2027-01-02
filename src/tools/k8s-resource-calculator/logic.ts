import {
  formatBinaryBytes,
  formatCpuMillis,
  formatInt,
  type ParsedCpuQuantity,
  type ParsedMemoryQuantity,
  parseQuantity,
  type ResourceKind,
} from "./quantities";
import { buildManifestReport, buildQuantityReport } from "./report";
import { SUPPORTED_KINDS } from "./samples";
import type {
  AnalysisFailure,
  AnalysisResult,
  AnalyzeOptions,
  AnalyzeRequest,
  AnalyzeStats,
  ContainerRow,
  Finding,
  ManifestAnalysis,
  NodeFit,
  ParsedResources,
  QosClass,
  QuantityRow,
  ResourceTotals,
} from "./types";
import { type EntryPos, isRecord, ManifestError, parseYamlDocument } from "./yaml";

export * from "./quantities";
export * from "./samples";
export * from "./types";

export const MAX_MANIFEST_CHARS = 100_000;
export const MAX_YAML_LINES = 4_000;
export const MAX_CONTAINERS = 200;
export const MAX_QUANTITY_LINES = 200;

const EQ_EPS = 1e-6;

function formatError(message: string, line?: number, column?: number): string {
  if (line === undefined) return message;
  if (column === undefined) return `Line ${line}: ${message}`;
  return `Line ${line}, column ${column}: ${message}`;
}

function failResult(
  message: string,
  details: { line?: number; column?: number; field?: string } = {},
): AnalysisFailure {
  const failure: AnalysisFailure = { ok: false, error: message };
  if (details.line !== undefined) failure.line = details.line;
  if (details.column !== undefined) failure.column = details.column;
  if (details.field !== undefined) failure.field = details.field;
  return failure;
}

function equalValue(a: number, b: number): boolean {
  return Math.abs(a - b) <= EQ_EPS * Math.max(1, Math.abs(a), Math.abs(b));
}

function normalizeReplicas(
  raw: string | number | null | undefined,
): { ok: true; value: number | null } | { ok: false; error: string } {
  if (raw === undefined || raw === null) return { ok: true, value: null };
  if (typeof raw === "number") {
    if (!Number.isInteger(raw) || raw < 1 || raw > 100_000) {
      return { ok: false, error: "Replicas must be a whole number between 1 and 100000." };
    }
    return { ok: true, value: raw };
  }
  const text = raw.trim();
  if (text === "") return { ok: true, value: null };
  if (!/^\d{1,6}$/.test(text)) {
    return { ok: false, error: `Replicas "${text}" must be a whole number between 1 and 100000.` };
  }
  const value = Number(text);
  if (value < 1 || value > 100_000) {
    return { ok: false, error: `Replicas "${text}" must be a whole number between 1 and 100000.` };
  }
  return { ok: true, value };
}

function computeQos(rows: ContainerRow[], podLevel: ResourceTotals | null): QosClass {
  if (podLevel) {
    const cpuOk =
      podLevel.cpuRequestMillis > 0 &&
      podLevel.cpuLimitMillis !== null &&
      podLevel.cpuLimitMillis > 0 &&
      equalValue(podLevel.cpuRequestMillis, podLevel.cpuLimitMillis);
    const memOk =
      podLevel.memRequestBytes > 0 &&
      podLevel.memLimitBytes !== null &&
      podLevel.memLimitBytes > 0 &&
      equalValue(podLevel.memRequestBytes, podLevel.memLimitBytes);
    return cpuOk && memOk ? "Guaranteed" : "Burstable";
  }
  let any = false;
  let guaranteed = rows.length > 0;
  for (const row of rows) {
    const cpuReq = row.cpuRequestEffectiveMillis;
    const cpuLim = row.cpuLimitMillis;
    const memReq = row.memRequestEffectiveBytes;
    const memLim = row.memLimitBytes;
    if (
      cpuReq > 0 ||
      (cpuLim !== null && cpuLim > 0) ||
      memReq > 0 ||
      (memLim !== null && memLim > 0)
    ) {
      any = true;
    }
    if (!(cpuReq > 0 && cpuLim !== null && cpuLim > 0 && equalValue(cpuReq, cpuLim))) {
      guaranteed = false;
    }
    if (!(memReq > 0 && memLim !== null && memLim > 0 && equalValue(memReq, memLim))) {
      guaranteed = false;
    }
  }
  if (guaranteed) return "Guaranteed";
  return any ? "Burstable" : "BestEffort";
}

function sortFindings(findings: Finding[]): Finding[] {
  const rank: Record<Finding["severity"], number> = { error: 0, warn: 1, info: 2 };
  return findings
    .map((finding, index) => ({ finding, index }))
    .sort((a, b) => rank[a.finding.severity] - rank[b.finding.severity] || a.index - b.index)
    .map((entry) => entry.finding);
}

function sumRequest(rows: ContainerRow[], pick: (row: ContainerRow) => number): number {
  return rows.reduce((total, row) => total + pick(row), 0);
}

function sumLimit(rows: ContainerRow[], pick: (row: ContainerRow) => number | null): number | null {
  if (rows.length === 0) return 0;
  let total = 0;
  for (const row of rows) {
    const value = pick(row);
    if (value === null) return null;
    total += value;
  }
  return total;
}

export function analyzeManifest(manifest: string, options: AnalyzeOptions = {}): AnalysisResult {
  let doc: ReturnType<typeof parseYamlDocument>;
  try {
    doc = parseYamlDocument(manifest ?? "", "manifest", {
      maxChars: MAX_MANIFEST_CHARS,
      maxLines: MAX_YAML_LINES,
    });
  } catch (error) {
    if (error instanceof ManifestError) {
      return failResult(formatError(error.message, error.line, error.column), {
        line: error.line,
        column: error.column,
        field: error.field,
      });
    }
    throw error;
  }

  const meta = doc.meta;
  const findings: Finding[] = [];
  const entryPos = (obj: unknown, key: string): EntryPos | undefined =>
    obj !== null && typeof obj === "object" ? meta.get(obj as object)?.entries[key] : undefined;
  const nodePos = (obj: unknown): EntryPos | undefined => {
    if (obj === null || typeof obj !== "object") return undefined;
    const node = meta.get(obj as object);
    return node ? { line: node.line, column: node.column } : undefined;
  };

  try {
    const value = doc.value;
    if (!isRecord(value)) {
      throw new ManifestError(
        "Manifest root must be a mapping with kind and metadata.",
        "manifest",
        1,
        1,
      );
    }
    const root = value;
    const rootPos = nodePos(root);
    const kindRaw = root.kind;
    if (typeof kindRaw !== "string" || kindRaw.trim() === "") {
      throw new ManifestError(
        "Manifest is missing kind.",
        "manifest",
        rootPos?.line,
        rootPos?.column,
      );
    }
    const kind = kindRaw.trim();
    if (!(SUPPORTED_KINDS as readonly string[]).includes(kind)) {
      const kindPos = entryPos(root, "kind") ?? rootPos;
      throw new ManifestError(
        `Unsupported kind "${kind}". Supported kinds: ${SUPPORTED_KINDS.join(", ")}.`,
        "manifest",
        kindPos?.line,
        kindPos?.column,
      );
    }
    const metadata = isRecord(root.metadata) ? root.metadata : null;
    const name =
      typeof metadata?.name === "string" && metadata.name.trim() !== ""
        ? metadata.name.trim()
        : "(unnamed)";
    const namespace =
      typeof metadata?.namespace === "string" && metadata.namespace.trim() !== ""
        ? metadata.namespace.trim()
        : "";

    const spec = isRecord(root.spec) ? root.spec : null;
    let replicasFromManifest: number | null = null;
    if (spec && kind !== "Pod") {
      const replicasValue = spec.replicas;
      if (replicasValue !== undefined && replicasValue !== null) {
        if (
          typeof replicasValue !== "number" ||
          !Number.isInteger(replicasValue) ||
          replicasValue < 0 ||
          replicasValue > 100_000
        ) {
          const pos = entryPos(spec, "replicas") ?? rootPos;
          throw new ManifestError(
            "spec.replicas must be a whole number between 0 and 100000.",
            "manifest",
            pos?.line,
            pos?.column,
          );
        }
        replicasFromManifest = replicasValue;
      }
    }

    let podSpec: Record<string, unknown> | null = null;
    let podSpecPos: EntryPos | undefined = rootPos;
    if (kind === "Pod") {
      if (!spec) {
        const pos = entryPos(root, "spec") ?? rootPos;
        throw new ManifestError(
          "Pod manifest needs a spec mapping.",
          "manifest",
          pos?.line,
          pos?.column,
        );
      }
      podSpec = spec;
      podSpecPos = entryPos(root, "spec") ?? rootPos;
    } else if (spec) {
      let templateOwner: Record<string, unknown> | null = spec;
      if (kind === "CronJob") {
        const jobTemplate = isRecord(spec.jobTemplate) ? spec.jobTemplate : null;
        templateOwner = jobTemplate && isRecord(jobTemplate.spec) ? jobTemplate.spec : null;
      }
      const template =
        templateOwner && isRecord(templateOwner.template) ? templateOwner.template : null;
      if (template && isRecord(template.spec)) {
        podSpec = template.spec;
        podSpecPos = entryPos(template, "spec") ?? entryPos(templateOwner, "template") ?? rootPos;
      }
    }
    if (!podSpec) {
      const templatePath =
        kind === "CronJob" ? "spec.jobTemplate.spec.template.spec" : "spec.template.spec";
      throw new ManifestError(
        `${kind} manifest needs ${templatePath} with containers.`,
        "manifest",
        rootPos?.line,
        rootPos?.column,
      );
    }

    const ignoredResources = new Set<string>();

    const scalarToQuantityString = (raw: unknown, path: string, pos?: EntryPos): string => {
      if (typeof raw === "string") return raw.trim();
      if (typeof raw === "number" && Number.isFinite(raw)) return String(raw);
      const kindText =
        raw === null
          ? "null"
          : typeof raw === "object"
            ? Array.isArray(raw)
              ? "a list"
              : "a mapping"
            : typeof raw;
      throw new ManifestError(
        `${path} must be a quantity string or number, not ${kindText}.`,
        "manifest",
        pos?.line,
        pos?.column,
      );
    };

    const readResourceBlock = (
      block: unknown,
      label: string,
      path: string,
      fallbackPos: EntryPos | undefined,
    ): ParsedResources => {
      const out: ParsedResources = {
        cpuReq: null,
        cpuLim: null,
        memReq: null,
        memLim: null,
        pos: { cpuReq: null, cpuLim: null, memReq: null, memLim: null },
      };
      if (block === undefined || block === null) return out;
      if (!isRecord(block)) {
        throw new ManifestError(
          `${path} must be a mapping with requests and limits.`,
          "manifest",
          fallbackPos?.line,
          fallbackPos?.column,
        );
      }
      for (const sectionName of ["requests", "limits"] as const) {
        const rawSection = block[sectionName];
        if (rawSection === undefined || rawSection === null) continue;
        const sectionPos = entryPos(block, sectionName) ?? fallbackPos;
        if (!isRecord(rawSection)) {
          throw new ManifestError(
            `${path}.${sectionName} must be a mapping of resource names to quantities.`,
            "manifest",
            sectionPos?.line,
            sectionPos?.column,
          );
        }
        for (const [key, rawValue] of Object.entries(rawSection)) {
          if (rawValue === undefined || rawValue === null) continue;
          if (key !== "cpu" && key !== "memory") {
            if (typeof rawValue !== "object") ignoredResources.add(key);
            continue;
          }
          const pos = entryPos(rawSection, key) ?? sectionPos;
          const scalar = scalarToQuantityString(rawValue, `${path}.${sectionName}.${key}`, pos);
          const isCpu = key === "cpu";
          const parsed = parseQuantity(scalar, isCpu ? "cpu" : "memory");
          if (!parsed.ok) {
            throw new ManifestError(
              `${label} ${sectionName}.${key} "${scalar}": ${parsed.error}`,
              "manifest",
              pos?.line,
              pos?.column,
            );
          }
          for (const warning of parsed.warnings) {
            findings.push({
              severity: "warn",
              code: warning.code,
              message: `${label} ${sectionName}.${key} "${scalar}": ${warning.message}`,
              line: pos?.line ?? fallbackPos?.line,
              column: pos?.column ?? fallbackPos?.column,
            });
          }
          if (isCpu) {
            const cpu = parsed.value as ParsedCpuQuantity;
            if (sectionName === "requests") {
              out.cpuReq = cpu;
              out.pos.cpuReq = pos ?? null;
            } else {
              out.cpuLim = cpu;
              out.pos.cpuLim = pos ?? null;
            }
          } else {
            const memory = parsed.value as ParsedMemoryQuantity;
            if (sectionName === "requests") {
              out.memReq = memory;
              out.pos.memReq = pos ?? null;
            } else {
              out.memLim = memory;
              out.pos.memLim = pos ?? null;
            }
          }
        }
      }
      return out;
    };

    const rawContainers = podSpec.containers;
    if (!Array.isArray(rawContainers) || rawContainers.length === 0) {
      const pos = entryPos(podSpec, "containers") ?? podSpecPos;
      throw new ManifestError(
        "Pod spec must list at least one container in containers.",
        "manifest",
        pos?.line,
        pos?.column,
      );
    }
    let rawInit: unknown[] = [];
    if (podSpec.initContainers !== undefined && podSpec.initContainers !== null) {
      if (!Array.isArray(podSpec.initContainers)) {
        const pos = entryPos(podSpec, "initContainers") ?? podSpecPos;
        throw new ManifestError(
          "spec.initContainers must be a list.",
          "manifest",
          pos?.line,
          pos?.column,
        );
      }
      rawInit = podSpec.initContainers;
    }
    if (rawContainers.length + rawInit.length > MAX_CONTAINERS) {
      throw new ManifestError(
        `Manifest defines ${rawContainers.length + rawInit.length} containers; keep it at or under ${MAX_CONTAINERS}.`,
        "manifest",
        podSpecPos?.line,
        podSpecPos?.column,
      );
    }

    let podLevelParsed: ParsedResources | null = null;
    if (podSpec.resources !== undefined && podSpec.resources !== null) {
      podLevelParsed = readResourceBlock(
        podSpec.resources,
        "pod spec.resources",
        "spec.resources",
        entryPos(podSpec, "resources") ?? podSpecPos,
      );
    }

    const rows: ContainerRow[] = [];
    const seenNames = new Set<string>();
    const limitsUnset: { cpu: string[]; memory: string[] } = { cpu: [], memory: [] };

    const buildRow = (
      raw: unknown,
      role: ContainerRow["role"],
      index: number,
      listName: string,
    ): void => {
      const path = `${listName}[${index}]`;
      if (!isRecord(raw)) {
        throw new ManifestError(
          `${path} must be a mapping.`,
          "manifest",
          podSpecPos?.line,
          podSpecPos?.column,
        );
      }
      const containerPos = nodePos(raw) ?? podSpecPos;
      const nameRaw = raw.name;
      if (typeof nameRaw !== "string" || nameRaw.trim() === "") {
        const pos = entryPos(raw, "name") ?? containerPos;
        throw new ManifestError(`${path}.name is required.`, "manifest", pos?.line, pos?.column);
      }
      const name = nameRaw.trim();
      if (seenNames.has(name)) {
        throw new ManifestError(
          `Duplicate container name "${name}". Container names must be unique inside a Pod.`,
          "manifest",
          containerPos?.line,
          containerPos?.column,
        );
      }
      seenNames.add(name);

      const resources = readResourceBlock(
        raw.resources,
        `container "${name}"`,
        `${path}.resources`,
        entryPos(raw, "resources") ?? containerPos,
      );
      const cpuReq = resources.cpuReq?.effectiveMillicores ?? null;
      const cpuLim = resources.cpuLim?.effectiveMillicores ?? null;
      const memReq = resources.memReq?.effectiveBytes ?? null;
      const memLim = resources.memLim?.effectiveBytes ?? null;
      const row: ContainerRow = {
        name,
        role,
        line: containerPos?.line ?? 1,
        cpuRequestMillis: cpuReq,
        cpuRequestDefaulted: cpuReq === null && cpuLim !== null,
        cpuLimitMillis: cpuLim,
        cpuRequestEffectiveMillis: cpuReq ?? cpuLim ?? 0,
        memRequestBytes: memReq,
        memRequestDefaulted: memReq === null && memLim !== null,
        memLimitBytes: memLim,
        memRequestEffectiveBytes: memReq ?? memLim ?? 0,
      };

      if (cpuReq !== null && cpuLim !== null && cpuReq > cpuLim) {
        const pos = resources.pos.cpuReq ?? resources.pos.cpuLim;
        findings.push({
          severity: "error",
          code: "request-exceeds-limit",
          message: `container "${name}" requests.cpu ${formatCpuMillis(cpuReq)} exceeds limits.cpu ${formatCpuMillis(cpuLim)}; Kubernetes rejects a request larger than its limit.`,
          line: pos?.line ?? row.line,
          column: pos?.column,
        });
      }
      if (memReq !== null && memLim !== null && memReq > memLim) {
        const pos = resources.pos.memReq ?? resources.pos.memLim;
        findings.push({
          severity: "error",
          code: "request-exceeds-limit",
          message: `container "${name}" requests.memory ${formatBinaryBytes(memReq)} exceeds limits.memory ${formatBinaryBytes(memLim)}; Kubernetes rejects a request larger than its limit.`,
          line: pos?.line ?? row.line,
          column: pos?.column,
        });
      }
      if (row.cpuRequestEffectiveMillis === 0 && row.memRequestEffectiveBytes === 0) {
        findings.push({
          severity: "warn",
          code: "no-requests",
          message: `container "${name}" sets no CPU or memory request. The scheduler treats it as needing zero and it is evicted first under node pressure.`,
          line: row.line,
          column: containerPos?.column,
        });
      }
      if (memLim === null) {
        limitsUnset.memory.push(name);
        findings.push({
          severity: "warn",
          code: "memory-limit-unset",
          message: `container "${name}" has no memory limit. Without one it can consume node memory until the kernel OOM killer or kubelet eviction intervenes; set requests.memory from p99 usage and add a limit for headroom.`,
          line: row.line,
          column: containerPos?.column,
        });
      } else if (memLim === 0) {
        const pos = resources.pos.memLim;
        findings.push({
          severity: "error",
          code: "memory-limit-zero",
          message: `container "${name}" sets limits.memory to 0. Every allocation exceeds a zero limit and the container is OOMKilled immediately.`,
          line: pos?.line ?? row.line,
          column: pos?.column,
        });
      }
      if (cpuLim === null) {
        limitsUnset.cpu.push(name);
      } else if (cpuLim === 0) {
        const pos = resources.pos.cpuLim;
        findings.push({
          severity: "warn",
          code: "cpu-limit-zero",
          message: `container "${name}" sets limits.cpu to 0, which throttles the container to no CPU time. Remove the limit or raise it above 0.`,
          line: pos?.line ?? row.line,
          column: pos?.column,
        });
      }
      rows.push(row);
    };

    rawContainers.forEach((raw, index) => {
      buildRow(raw, "regular", index, "containers");
    });
    rawInit.forEach((raw, index) => {
      const isSidecar =
        isRecord(raw) &&
        typeof raw.restartPolicy === "string" &&
        raw.restartPolicy.trim() === "Always";
      buildRow(raw, isSidecar ? "sidecar" : "init", index, "initContainers");
    });

    let replicas = 1;
    let replicasSource: "manifest" | "override" | "default" = "default";
    if (replicasFromManifest !== null) {
      replicas = replicasFromManifest;
      replicasSource = "manifest";
    }
    const replicasOverride = normalizeReplicas(options.replicas);
    if (!replicasOverride.ok) return failResult(replicasOverride.error, { field: "replicas" });
    if (replicasOverride.value !== null) {
      replicas = replicasOverride.value;
      replicasSource = "override";
    }

    const running = rows.filter((row) => row.role === "regular" || row.role === "sidecar");
    const initRows = rows.filter((row) => row.role === "init" || row.role === "sidecar");
    const steady: ResourceTotals = {
      cpuRequestMillis: sumRequest(running, (row) => row.cpuRequestEffectiveMillis),
      cpuLimitMillis: sumLimit(running, (row) => row.cpuLimitMillis),
      memRequestBytes: sumRequest(running, (row) => row.memRequestEffectiveBytes),
      memLimitBytes: sumLimit(running, (row) => row.memLimitBytes),
    };

    let initPeak: ResourceTotals | null = null;
    if (initRows.length > 0) {
      let runCpu = 0;
      let runMem = 0;
      let runCpuLim: number | null = 0;
      let runMemLim: number | null = 0;
      let peakCpu = 0;
      let peakMem = 0;
      let peakCpuLim: number | null = 0;
      let peakMemLim: number | null = 0;
      for (const row of initRows) {
        peakCpu = Math.max(peakCpu, row.cpuRequestEffectiveMillis + runCpu);
        peakMem = Math.max(peakMem, row.memRequestEffectiveBytes + runMem);
        if (runCpuLim === null || row.cpuLimitMillis === null) peakCpuLim = null;
        else if (peakCpuLim !== null) {
          peakCpuLim = Math.max(peakCpuLim, row.cpuLimitMillis + runCpuLim);
        }
        if (runMemLim === null || row.memLimitBytes === null) peakMemLim = null;
        else if (peakMemLim !== null) {
          peakMemLim = Math.max(peakMemLim, row.memLimitBytes + runMemLim);
        }
        if (row.role === "sidecar") {
          runCpu += row.cpuRequestEffectiveMillis;
          runMem += row.memRequestEffectiveBytes;
          runCpuLim =
            runCpuLim === null || row.cpuLimitMillis === null
              ? null
              : runCpuLim + row.cpuLimitMillis;
          runMemLim =
            runMemLim === null || row.memLimitBytes === null ? null : runMemLim + row.memLimitBytes;
        }
      }
      initPeak = {
        cpuRequestMillis: peakCpu,
        cpuLimitMillis: peakCpuLim,
        memRequestBytes: peakMem,
        memLimitBytes: peakMemLim,
      };
    }

    const combineLimit = (
      steadyLimit: number | null,
      peakLimit: number | null | undefined,
    ): number | null => {
      if (steadyLimit === null) return null;
      if (peakLimit === undefined) return steadyLimit;
      if (peakLimit === null) return null;
      return Math.max(steadyLimit, peakLimit);
    };
    const containerEffective: ResourceTotals = {
      cpuRequestMillis: Math.max(steady.cpuRequestMillis, initPeak?.cpuRequestMillis ?? 0),
      cpuLimitMillis: combineLimit(
        steady.cpuLimitMillis,
        initPeak ? initPeak.cpuLimitMillis : undefined,
      ),
      memRequestBytes: Math.max(steady.memRequestBytes, initPeak?.memRequestBytes ?? 0),
      memLimitBytes: combineLimit(
        steady.memLimitBytes,
        initPeak ? initPeak.memLimitBytes : undefined,
      ),
    };

    let podLevel: ResourceTotals | null = null;
    let effective: ResourceTotals = containerEffective;
    if (podLevelParsed) {
      const pcReq = podLevelParsed.cpuReq?.effectiveMillicores ?? null;
      const pcLim = podLevelParsed.cpuLim?.effectiveMillicores ?? null;
      const pmReq = podLevelParsed.memReq?.effectiveBytes ?? null;
      const pmLim = podLevelParsed.memLim?.effectiveBytes ?? null;
      const hasCpu = pcReq !== null || pcLim !== null;
      const hasMem = pmReq !== null || pmLim !== null;
      podLevel = {
        cpuRequestMillis: pcReq ?? pcLim ?? containerEffective.cpuRequestMillis,
        cpuLimitMillis: pcLim ?? containerEffective.cpuLimitMillis,
        memRequestBytes: pmReq ?? pmLim ?? containerEffective.memRequestBytes,
        memLimitBytes: pmLim ?? containerEffective.memLimitBytes,
      };
      effective = {
        cpuRequestMillis: hasCpu ? podLevel.cpuRequestMillis : containerEffective.cpuRequestMillis,
        cpuLimitMillis: hasCpu ? podLevel.cpuLimitMillis : containerEffective.cpuLimitMillis,
        memRequestBytes: hasMem ? podLevel.memRequestBytes : containerEffective.memRequestBytes,
        memLimitBytes: hasMem ? podLevel.memLimitBytes : containerEffective.memLimitBytes,
      };
      const pos = entryPos(podSpec, "resources") ?? podSpecPos;
      findings.push({
        severity: "info",
        code: "pod-level-resources",
        message: `Pod-level spec.resources is set (requests cpu ${pcReq !== null ? formatCpuMillis(pcReq) : "—"}, memory ${pmReq !== null ? formatBinaryBytes(pmReq) : "—"}; limits cpu ${pcLim !== null ? formatCpuMillis(pcLim) : "—"}, memory ${pmLim !== null ? formatBinaryBytes(pmLim) : "—"}). Kubernetes uses pod-level values for scheduling and QoS; the container totals are still checked against them by admission.`,
        line: pos?.line,
        column: pos?.column,
      });
    }

    const qos = computeQos(rows, podLevel);

    const cpuLimited = rows.filter((row) => row.cpuLimitMillis !== null && row.cpuLimitMillis > 0);
    if (cpuLimited.length > 0) {
      findings.push({
        severity: "info",
        code: "cpu-limits-set",
        message: `${cpuLimited.length} container${cpuLimited.length === 1 ? "" : "s"} set${cpuLimited.length === 1 ? "s" : ""} limits.cpu (${cpuLimited.map((row) => row.name).join(", ")}). A CFS quota throttles a container at its CPU limit even when the node has idle CPU; compare container_cpu_cfs_throttled_seconds_total before tuning.`,
      });
    }

    let nodeFit: NodeFit | null = null;
    let nodeCpuAlloc: number | null = null;
    let nodeMemAlloc: number | null = null;
    const nodeCpuRaw = (options.nodeCpu ?? "").trim();
    const nodeMemoryRaw = (options.nodeMemory ?? "").trim();
    if (nodeCpuRaw !== "") {
      const parsed = parseQuantity(nodeCpuRaw, "cpu");
      if (!parsed.ok) {
        return failResult(`Node allocatable CPU "${nodeCpuRaw}": ${parsed.error}`, {
          field: "nodeCpu",
        });
      }
      const cpu = parsed.value as ParsedCpuQuantity;
      if (cpu.effectiveMillicores <= 0) {
        return failResult(`Node allocatable CPU "${nodeCpuRaw}" must be greater than zero.`, {
          field: "nodeCpu",
        });
      }
      nodeCpuAlloc = cpu.effectiveMillicores;
    }
    if (nodeMemoryRaw !== "") {
      const parsed = parseQuantity(nodeMemoryRaw, "memory");
      if (!parsed.ok) {
        return failResult(`Node allocatable memory "${nodeMemoryRaw}": ${parsed.error}`, {
          field: "nodeMemory",
        });
      }
      const memory = parsed.value as ParsedMemoryQuantity;
      if (memory.effectiveBytes <= 0) {
        return failResult(`Node allocatable memory "${nodeMemoryRaw}" must be greater than zero.`, {
          field: "nodeMemory",
        });
      }
      nodeMemAlloc = memory.effectiveBytes;
    }
    if (nodeCpuAlloc !== null || nodeMemAlloc !== null) {
      const podsByCpu =
        nodeCpuAlloc === null
          ? null
          : effective.cpuRequestMillis > 0
            ? Math.floor(nodeCpuAlloc / effective.cpuRequestMillis)
            : null;
      const podsByMemory =
        nodeMemAlloc === null
          ? null
          : effective.memRequestBytes > 0
            ? Math.floor(nodeMemAlloc / effective.memRequestBytes)
            : null;
      const counts: number[] = [];
      if (nodeCpuAlloc !== null && podsByCpu !== null) counts.push(podsByCpu);
      if (nodeMemAlloc !== null && podsByMemory !== null) counts.push(podsByMemory);
      const maxPods = counts.length === 0 ? null : Math.min(...counts);
      let bottleneck: NodeFit["bottleneck"] = "none";
      if (podsByCpu !== null && podsByMemory !== null) {
        if (podsByCpu < podsByMemory) bottleneck = "cpu";
        else if (podsByMemory < podsByCpu) bottleneck = "memory";
      } else if (podsByCpu !== null) {
        bottleneck = "cpu";
      } else if (podsByMemory !== null) {
        bottleneck = "memory";
      }
      nodeFit = {
        cpuAllocMillis: nodeCpuAlloc,
        memAllocBytes: nodeMemAlloc,
        podsByCpu,
        podsByMemory,
        maxPods,
        bottleneck,
      };
      if (nodeCpuAlloc !== null && podsByCpu === 0) {
        findings.push({
          severity: "warn",
          code: "node-fit-zero-cpu",
          message: `One pod requests ${formatCpuMillis(effective.cpuRequestMillis)} CPU, more than the node allocatable ${formatCpuMillis(nodeCpuAlloc)}: 0 pods fit by CPU.`,
        });
      }
      if (nodeMemAlloc !== null && podsByMemory === 0) {
        findings.push({
          severity: "warn",
          code: "node-fit-zero-memory",
          message: `One pod requests ${formatBinaryBytes(effective.memRequestBytes)} memory, more than the node allocatable ${formatBinaryBytes(nodeMemAlloc)}: 0 pods fit by memory.`,
        });
      }
    }

    const footprint: ResourceTotals = {
      cpuRequestMillis: effective.cpuRequestMillis * replicas,
      cpuLimitMillis:
        effective.cpuLimitMillis === null ? null : effective.cpuLimitMillis * replicas,
      memRequestBytes: effective.memRequestBytes * replicas,
      memLimitBytes: effective.memLimitBytes === null ? null : effective.memLimitBytes * replicas,
    };

    const sortedFindings = sortFindings(findings);
    const analysis: ManifestAnalysis = {
      kind,
      name,
      namespace,
      replicas,
      replicasSource,
      qos,
      containers: rows,
      steady,
      initPeak,
      effective,
      podLevel,
      footprint,
      nodeFit,
      ignoredResources: [...ignoredResources],
      limitsUnset,
    };
    const errors = sortedFindings.filter((finding) => finding.severity === "error").length;
    const warnings = sortedFindings.filter((finding) => finding.severity === "warn").length;
    const infos = sortedFindings.filter((finding) => finding.severity === "info").length;
    const stats: AnalyzeStats = {
      mode: "manifest",
      errors,
      warnings,
      infos,
      blocked: errors > 0,
      containers: rows.length,
      qos,
      replicas,
      cpuRequestMillis: effective.cpuRequestMillis,
      memRequestBytes: effective.memRequestBytes,
    };
    const reportText = buildManifestReport(analysis, sortedFindings);
    const jsonText = JSON.stringify(
      {
        tool: "k8s-resource-calculator",
        mode: "manifest",
        manifest: analysis,
        findings: sortedFindings,
      },
      null,
      2,
    );
    return {
      ok: true,
      mode: "manifest",
      manifest: analysis,
      findings: sortedFindings,
      reportText,
      jsonText,
      stats,
    };
  } catch (error) {
    if (error instanceof ManifestError) {
      return failResult(formatError(error.message, error.line, error.column), {
        line: error.line,
        column: error.column,
        field: error.field,
      });
    }
    throw error;
  }
}

const LABEL_SEPARATOR_RE = /[:=]/;
const LABEL_RE = /^[A-Za-z][A-Za-z0-9._-]*$/;
const INFER_SUFFIX_RE = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:([eE][+-]?\d+)|([A-Za-z]+))?$/;
const MEMORY_INFER_SUFFIXES = new Set([
  "k",
  "M",
  "G",
  "T",
  "P",
  "E",
  "Ki",
  "Mi",
  "Gi",
  "Ti",
  "Pi",
  "Ei",
]);

function inferKind(token: string): ResourceKind {
  const match = INFER_SUFFIX_RE.exec(token.trim());
  if (!match) return "cpu";
  if (match[1]) return "memory";
  const suffix = match[2] ?? "";
  if (suffix === "" || suffix === "m" || suffix === "u" || suffix === "n") return "cpu";
  if (MEMORY_INFER_SUFFIXES.has(suffix)) return "memory";
  return "cpu";
}

export function convertQuantities(input: string): AnalysisResult {
  const source = input ?? "";
  if (source.length > MAX_MANIFEST_CHARS) {
    return failResult(
      `Input is ${formatInt(source.length)} characters; keep it under ${MAX_MANIFEST_CHARS.toLocaleString("en-US")} characters.`,
      { line: 1, column: 1, field: "quantities" },
    );
  }
  const normalized = source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const rawLines = normalized.split("\n");
  if (rawLines.length > MAX_QUANTITY_LINES) {
    return failResult(
      `Input has ${rawLines.length} lines; keep it at or under ${MAX_QUANTITY_LINES} lines.`,
      { line: 1, column: 1, field: "quantities" },
    );
  }

  const rows: QuantityRow[] = [];
  const findings: Finding[] = [];

  for (let i = 0; i < rawLines.length; i++) {
    const rawLine = rawLines[i];
    const lineNo = i + 1;
    const leading = rawLine.length - rawLine.trimStart().length;
    const trimmed = rawLine
      .trim()
      .replace(/\s+#.*$/, "")
      .trim();
    if (trimmed === "" || trimmed.startsWith("#")) continue;

    let label: string | null = null;
    let valueToken = trimmed;
    let valueOffset = 0;
    const separatorIndex = trimmed.search(LABEL_SEPARATOR_RE);
    if (separatorIndex > 0) {
      const labelPart = trimmed.slice(0, separatorIndex).trim();
      if (!LABEL_RE.test(labelPart)) {
        const col = leading + 1;
        return failResult(
          formatError(
            `Label "${labelPart.slice(0, 24)}" is not valid. Use cpu: or memory:.`,
            lineNo,
            col,
          ),
          { line: lineNo, column: col, field: "quantities" },
        );
      }
      label = labelPart;
      const after = trimmed.slice(separatorIndex + 1);
      const afterLeading = after.length - after.trimStart().length;
      valueToken = after.trim();
      valueOffset = separatorIndex + 1 + afterLeading;
      if (valueToken === "") {
        const col = leading + separatorIndex + 2;
        return failResult(formatError("Value is empty after the label.", lineNo, col), {
          line: lineNo,
          column: col,
          field: "quantities",
        });
      }
    }

    let kind: ResourceKind;
    if (label) {
      const lower = label.toLowerCase();
      if (lower.includes("mem")) kind = "memory";
      else if (lower.includes("cpu")) kind = "cpu";
      else {
        const col = leading + 1;
        return failResult(
          formatError(`Label "${label}" is not recognized. Use cpu: or memory:.`, lineNo, col),
          { line: lineNo, column: col, field: "quantities" },
        );
      }
    } else {
      kind = inferKind(valueToken);
    }
    const inferred = label === null;

    const parsed = parseQuantity(valueToken, kind);
    if (!parsed.ok) {
      const col = leading + valueOffset + parsed.column;
      return failResult(formatError(parsed.error, lineNo, col), {
        line: lineNo,
        column: col,
        field: kind === "cpu" ? "cpu" : "memory",
      });
    }
    const warning =
      parsed.warnings.length > 0 ? parsed.warnings.map((entry) => entry.message).join(" ") : null;
    for (const entry of parsed.warnings) {
      findings.push({
        severity: "warn",
        code: entry.code,
        message: `Line ${lineNo}: ${entry.message}`,
        line: lineNo,
      });
    }

    if (parsed.value.kind === "cpu") {
      const cpu = parsed.value;
      rows.push({
        line: lineNo,
        input: valueToken,
        label,
        kind: "cpu",
        inferred,
        canonical: cpu.canonical,
        warning,
        cpu: {
          millicores: cpu.millicores,
          effectiveMillicores: cpu.effectiveMillicores,
          cores: cpu.cores,
          percentOfCore: cpu.effectiveMillicores / 10,
          canonical: cpu.canonical,
        },
        memory: null,
      });
    } else {
      const memory = parsed.value;
      const bytes = memory.effectiveBytes;
      rows.push({
        line: lineNo,
        input: valueToken,
        label,
        kind: "memory",
        inferred,
        canonical: memory.canonical,
        warning,
        cpu: null,
        memory: {
          bytes: memory.bytes,
          effectiveBytes: bytes,
          canonical: memory.canonical,
          gapNote: memory.gapNote,
          mib: bytes / 1024 ** 2,
          gib: bytes / 1024 ** 3,
          mb: bytes / 1e6,
          gb: bytes / 1e9,
        },
      });
    }
  }

  if (rows.length === 0) {
    return failResult(
      "Input is empty. Enter one quantity per line, such as 250m or 512Mi, or click Load Example.",
      { line: 1, column: 1, field: "quantities" },
    );
  }

  const sortedFindings = sortFindings(findings);
  const warnings = sortedFindings.filter((finding) => finding.severity === "warn").length;
  const stats: AnalyzeStats = {
    mode: "quantity",
    errors: 0,
    warnings,
    infos: 0,
    blocked: false,
    rows: rows.length,
  };
  const reportText = buildQuantityReport(rows, sortedFindings);
  const jsonText = JSON.stringify(
    { tool: "k8s-resource-calculator", mode: "quantity", rows, findings: sortedFindings },
    null,
    2,
  );
  return {
    ok: true,
    mode: "quantity",
    rows,
    findings: sortedFindings,
    reportText,
    jsonText,
    stats,
  };
}

export function analyzeResources(request: AnalyzeRequest): AnalysisResult {
  const mode = request.mode ?? (request.manifest?.trim() ? "manifest" : "quantity");
  if (mode === "manifest") return analyzeManifest(request.manifest ?? "", request.options ?? {});
  return convertQuantities(request.quantities ?? "");
}
