import {
  formatBinaryBytes,
  formatCores,
  formatCpuMillis,
  formatDecimalBytes,
  formatInt,
  formatMiB,
  formatPercentOfCore,
} from "./quantities";
import type { Finding, ManifestAnalysis, QuantityRow, ResourceTotals } from "./types";

function pad(value: string, width: number): string {
  return value.length >= width ? value : `${value}${" ".repeat(width - value.length)}`;
}

function formatTable(headers: string[], rows: string[][]): string[] {
  const widths = headers.map((header, index) =>
    Math.max(header.length, ...rows.map((row) => row[index]?.length ?? 0)),
  );
  const render = (cells: string[]) =>
    cells
      .map((cell, index) => pad(cell, widths[index]))
      .join("  ")
      .trimEnd();
  return [render(headers), ...rows.map(render)];
}

function requestCell(milli: number | null, limit: number | null): string {
  if (milli !== null) return formatCpuMillis(milli);
  if (limit !== null) return `${formatCpuMillis(limit)}*`;
  return "—";
}

function memoryRequestCell(bytes: number | null, limit: number | null): string {
  if (bytes !== null) return formatBinaryBytes(bytes);
  if (limit !== null) return `${formatBinaryBytes(limit)}*`;
  return "—";
}

/** Memory as MiB for capacities below 1 GiB, GiB otherwise, with the MiB value in parentheses. */
function memoryCapacity(bytes: number): string {
  const binary = formatBinaryBytes(bytes);
  const mibText = formatMiB(bytes);
  if (binary === mibText) return `${binary} (${formatInt(Math.ceil(bytes - 1e-9))} bytes)`;
  return `${binary} (${mibText}, ${formatInt(Math.ceil(bytes - 1e-9))} bytes)`;
}

function totalsLines(label: string, totals: ResourceTotals): string[] {
  const cpuLimit =
    totals.cpuLimitMillis === null
      ? "unbounded (at least one container sets no CPU limit)"
      : `${formatCpuMillis(totals.cpuLimitMillis)} (${formatCores(totals.cpuLimitMillis)} cores)`;
  const memLimit =
    totals.memLimitBytes === null
      ? "unbounded (at least one container sets no memory limit)"
      : memoryCapacity(totals.memLimitBytes);
  return [
    `${label}`,
    `  CPU request:    ${formatCpuMillis(totals.cpuRequestMillis)} (${formatCores(totals.cpuRequestMillis)} cores)`,
    `  CPU limit:      ${cpuLimit}`,
    `  Memory request: ${memoryCapacity(totals.memRequestBytes)}`,
    `  Memory limit:   ${memLimit}`,
  ];
}

export function buildManifestReport(analysis: ManifestAnalysis, findings: Finding[]): string {
  const lines: string[] = [];
  const target = `${analysis.kind}/${analysis.name}${analysis.namespace ? ` (namespace ${analysis.namespace})` : ""}`;
  lines.push(`Kubernetes resource report — ${target}`);
  lines.push(`Replicas: ${analysis.replicas} (${analysis.replicasSource})`);
  lines.push(`QoS class: ${analysis.qos}`);
  lines.push("");

  lines.push("Containers");
  const headers = ["NAME", "ROLE", "CPU REQ", "CPU LIM", "MEM REQ", "MEM LIM"];
  const rows = analysis.containers.map((row) => [
    row.name,
    row.role,
    requestCell(row.cpuRequestMillis, row.cpuLimitMillis),
    row.cpuLimitMillis === null ? "—" : formatCpuMillis(row.cpuLimitMillis),
    memoryRequestCell(row.memRequestBytes, row.memLimitBytes),
    row.memLimitBytes === null ? "—" : formatBinaryBytes(row.memLimitBytes),
  ]);
  lines.push(...formatTable(headers, rows));
  const defaulted = analysis.containers.filter(
    (row) => row.cpuRequestDefaulted || row.memRequestDefaulted,
  );
  if (defaulted.length > 0) {
    lines.push(
      `* request defaulted from the limit because requests.* is not set (${defaulted.map((row) => row.name).join(", ")}).`,
    );
  }
  lines.push("");

  lines.push(...totalsLines("Totals (per pod)", analysis.effective));
  lines.push(
    `  Steady state:   CPU ${formatCpuMillis(analysis.steady.cpuRequestMillis)}, memory ${formatBinaryBytes(analysis.steady.memRequestBytes)}`,
  );
  if (analysis.initPeak) {
    lines.push(
      `  Init peak:      CPU ${formatCpuMillis(analysis.initPeak.cpuRequestMillis)}, memory ${formatBinaryBytes(analysis.initPeak.memRequestBytes)}`,
    );
  }
  if (analysis.podLevel) {
    lines.push("  Pod-level spec.resources values override the container totals above.");
  }
  lines.push("");

  lines.push(`At ${analysis.replicas} replica${analysis.replicas === 1 ? "" : "s"}`);
  lines.push(
    `  CPU requests:    ${formatCpuMillis(analysis.footprint.cpuRequestMillis)} (${formatCores(analysis.footprint.cpuRequestMillis)} cores)`,
  );
  lines.push(
    `  CPU limits:      ${analysis.footprint.cpuLimitMillis === null ? "unbounded" : `${formatCpuMillis(analysis.footprint.cpuLimitMillis)} (${formatCores(analysis.footprint.cpuLimitMillis)} cores)`}`,
  );
  lines.push(`  Memory requests: ${memoryCapacity(analysis.footprint.memRequestBytes)}`);
  lines.push(
    `  Memory limits:   ${analysis.footprint.memLimitBytes === null ? "unbounded" : memoryCapacity(analysis.footprint.memLimitBytes)}`,
  );
  lines.push("");

  if (analysis.nodeFit) {
    const fit = analysis.nodeFit;
    const allocParts: string[] = [];
    if (fit.cpuAllocMillis !== null) allocParts.push(`${formatCpuMillis(fit.cpuAllocMillis)} CPU`);
    if (fit.memAllocBytes !== null) allocParts.push(formatBinaryBytes(fit.memAllocBytes));
    lines.push(`Node fit (allocatable ${allocParts.join(", ")})`);
    const parts: string[] = [];
    if (fit.cpuAllocMillis !== null) {
      parts.push(
        fit.podsByCpu === null ? "unbounded by CPU (0 request)" : `${fit.podsByCpu} by CPU`,
      );
    }
    if (fit.memAllocBytes !== null) {
      parts.push(
        fit.podsByMemory === null
          ? "unbounded by memory (0 request)"
          : `${fit.podsByMemory} by memory`,
      );
    }
    const bound =
      fit.maxPods !== null && fit.bottleneck !== "none" ? `, ${fit.bottleneck}-bound` : "";
    lines.push(
      `  Pods per node: ${fit.maxPods === null ? "unbounded" : fit.maxPods}${bound} (${parts.join(", ")})`,
    );
    lines.push("  Estimate uses pod requests only; it ignores DaemonSets and kube-system pods.");
    lines.push("");
  }

  if (analysis.ignoredResources.length > 0) {
    lines.push(`Ignored non-CPU/memory resource keys: ${analysis.ignoredResources.join(", ")}`);
    lines.push("");
  }

  lines.push("Findings");
  if (findings.length === 0) {
    lines.push("  None.");
  } else {
    for (const finding of findings) {
      const location = finding.line !== undefined ? ` line ${finding.line}` : "";
      lines.push(`  ${finding.severity.toUpperCase()}${location}: ${finding.message}`);
    }
  }
  return `${lines.join("\n")}\n`;
}

export function buildQuantityReport(rows: QuantityRow[], findings: Finding[]): string {
  const lines: string[] = ["Kubernetes quantity conversions", ""];
  const headers = ["INPUT", "KIND", "KUBERNETES", "RESULT"];
  const tableRows = rows.map((row) => {
    const input = row.label ? `${row.label}: ${row.input}` : row.input;
    const kind = row.inferred ? `${row.kind} (inferred)` : row.kind;
    let result: string;
    if (row.cpu) {
      result = `${formatCpuMillis(row.cpu.effectiveMillicores)} = ${formatCores(row.cpu.effectiveMillicores)} cores (${formatPercentOfCore(row.cpu.effectiveMillicores)} of 1 core)`;
    } else if (row.memory) {
      const gap = row.memory.gapNote ? `; ${row.memory.gapNote}` : "";
      result = `${formatInt(row.memory.effectiveBytes)} bytes = ${formatBinaryBytes(row.memory.effectiveBytes)} = ${formatDecimalBytes(row.memory.effectiveBytes)}${gap}`;
    } else {
      result = row.canonical;
    }
    return [input, kind, row.canonical, result];
  });
  lines.push(...formatTable(headers, tableRows));

  const notes = rows.filter((row) => row.warning);
  lines.push("");
  lines.push("Notes");
  if (notes.length === 0) {
    lines.push("  None.");
  } else {
    for (const row of notes) {
      lines.push(`  line ${row.line}: ${row.warning}`);
    }
  }
  if (findings.length === 0 && notes.length === 0) {
    lines.push("");
    lines.push(
      "Mi = 2^20 bytes (binary); M = 10^6 bytes (decimal). 1 GiB = 1,073,741,824 bytes; 1G = 1,000,000,000 bytes.",
    );
  }
  return `${lines.join("\n")}\n`;
}
