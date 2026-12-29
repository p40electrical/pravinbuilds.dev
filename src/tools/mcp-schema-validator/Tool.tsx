import {
  AlertCircle,
  AlertTriangle,
  Braces,
  Check,
  CheckCircle2,
  Copy,
  FileJson,
  Gauge,
  Info,
  Lightbulb,
  XCircle,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import { buildReportText, type Finding, type Severity, validateMcpSchemaDefinition } from "./logic";
import { meta } from "./meta";
import { SAMPLE_TOOL_DEFINITION } from "./sample";

type SampleArguments = Record<string, unknown>;

function severityBorder(severity: Severity): string {
  if (severity === "error") return "border-danger/30 bg-danger/10";
  if (severity === "warning") return "border-accent/30 bg-accent/5";
  return "border-border-default bg-subtle";
}

function severityText(severity: Severity): string {
  if (severity === "error") return "text-danger";
  if (severity === "warning") return "text-accent";
  return "text-ink-muted";
}

function severityLabel(severity: Severity): string {
  if (severity === "error") return "Error";
  if (severity === "warning") return "Warning";
  return "Suggestion";
}

function SeverityIcon({ severity }: { severity: Severity }) {
  if (severity === "error") {
    return <XCircle size={14} strokeWidth={1.75} className="mt-0.5 shrink-0 text-danger" />;
  }
  if (severity === "warning") {
    return <AlertTriangle size={14} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />;
  }
  return <Info size={14} strokeWidth={1.75} className="mt-0.5 shrink-0 text-ink-muted" />;
}

function scoreTone(score: number): string {
  if (score >= 90) return "text-success";
  if (score >= 65) return "text-accent";
  return "text-danger";
}

function formatReport(report: ReturnType<typeof validateMcpSchemaDefinition>): string {
  return buildReportText(report);
}

function SampleBlock({
  arguments: sample,
  compact = false,
}: {
  arguments: SampleArguments;
  compact?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const text = JSON.stringify(sample, null, 2);

  useEffect(() => {
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard access can be denied; leave the sample visible for manual copy.
    }
  };

  return (
    <div className="relative min-w-0 rounded-md border border-border-default bg-canvas">
      <button
        type="button"
        onClick={handleCopy}
        className="absolute top-2 right-2 inline-flex h-7 items-center gap-1 rounded-md border border-border-default bg-surface px-2 text-[11px] font-medium text-ink transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        aria-label="Copy sample arguments JSON"
      >
        {copied ? (
          <Check size={12} strokeWidth={1.75} className="text-success" />
        ) : (
          <Copy size={12} strokeWidth={1.75} />
        )}
        {copied ? "Copied" : "Copy"}
      </button>
      <pre
        className={`overflow-x-auto font-mono text-[11px] leading-5 text-ink ${
          compact ? "max-h-40 p-2.5 pr-20" : "max-h-72 p-3 pr-20"
        }`}
      >
        {text}
      </pre>
    </div>
  );
}

function FindingCard({ finding }: { finding: Finding }) {
  return (
    <li
      className={`flex items-start gap-2 rounded-md border px-2.5 py-2 text-[11px] leading-relaxed ${severityBorder(
        finding.severity,
      )}`}
    >
      <SeverityIcon severity={finding.severity} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={`font-mono text-[10px] font-medium ${severityText(finding.severity)}`}>
            {severityLabel(finding.severity)}
          </span>
          <code className="max-w-full break-all rounded bg-surface/70 px-1 py-0.5 font-mono text-[10px] text-ink-muted">
            {finding.path}
          </code>
          {finding.line !== undefined && (
            <span className="font-mono text-[10px] text-ink-muted">
              L{finding.line}
              {finding.column !== undefined ? `:${finding.column}` : ""}
            </span>
          )}
        </div>
        <p className="mt-0.5 break-words text-ink">{finding.message}</p>
        {finding.fix && (
          <p className="mt-1 flex items-start gap-1 break-words text-ink-muted">
            <Lightbulb size={12} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />
            <span>{finding.fix}</span>
          </p>
        )}
      </div>
    </li>
  );
}

export default function Tool() {
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      setInput(chained);
      return;
    }
    decodeStateFromHash<{ input?: string }>().then((restored) => {
      if (restored?.input) setInput(restored.input);
    });
  }, []);

  const report = useMemo(() => validateMcpSchemaDefinition(input), [input]);
  const hasInput = input.trim().length > 0;
  const outputText = useMemo(() => (hasInput ? formatReport(report) : ""), [hasInput, report]);
  const findingKeys = useMemo(() => {
    const seen = new Map<string, number>();
    return report.findings.map((finding) => {
      const base = `${finding.code}|${finding.path}|${finding.message}`;
      const occurrence = (seen.get(base) ?? 0) + 1;
      seen.set(base, occurrence);
      return `${base}#${occurrence}`;
    });
  }, [report]);
  const toolKeys = useMemo(() => {
    const seen = new Map<string, number>();
    return report.tools.map((tool) => {
      const base = `${tool.name ?? "unnamed"}|${tool.score}|${tool.propertyCount}|${tool.requiredCount}`;
      const occurrence = (seen.get(base) ?? 0) + 1;
      seen.set(base, occurrence);
      return `${base}#${occurrence}`;
    });
  }, [report]);
  const isParseError = report.mode === "parse-error";
  const singleSample =
    report.mode === "schema" || report.mode === "tool" ? report.sampleArguments : undefined;

  const handleClear = () => {
    setInput("");
    setError(null);
  };

  const handleRun = () => {
    if (!hasInput) {
      setError("Paste an MCP tool definition, tools/list array, or inputSchema first.");
      return;
    }
    const next = validateMcpSchemaDefinition(input);
    if (next.mode === "parse-error") {
      const finding = next.findings[0];
      setError(
        finding?.line
          ? `Invalid JSON at line ${finding.line}, column ${finding.column ?? 1}. Fix the syntax and validate again.`
          : "Invalid JSON. Fix the syntax and validate again.",
      );
      return;
    }
    if (next.mode === "rejected") {
      setError(next.headline);
      return;
    }
    setError(null);
  };

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Validate schema"
      outputText={outputText}
      error={error}
      chainTargets={meta.chainTargets}
      onRun={handleRun}
      onLoadExample={() => {
        setInput(SAMPLE_TOOL_DEFINITION);
        setError(null);
      }}
      onClear={handleClear}
      onShareState={async () => encodeStateToHash({ input })}
    >
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="mcp-schema-input" className="font-medium text-ink">
            MCP tool definition or inputSchema
          </label>
          <span className="font-mono text-[11px] tabular-nums">
            {input.length.toLocaleString("en-US")} chars
          </span>
        </div>
        <textarea
          id="mcp-schema-input"
          value={input}
          onChange={(event) => {
            setInput(event.target.value);
            if (error) setError(null);
          }}
          spellCheck={false}
          placeholder={
            '{\n  "name": "search_issues",\n  "description": "...",\n  "inputSchema": { "type": "object", "properties": {} }\n}'
          }
          className="ph-no-capture min-h-[440px] w-full resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          data-ph-no-capture
        />
        <p className="text-[11px] leading-relaxed text-ink-muted">
          Accepts a single MCP tool object, a tools/list array, a {'{ "tools": [...] }'} or JSON-RPC
          result wrapper, or a bare inputSchema. Validation runs locally as you type; nothing is
          uploaded.
        </p>
      </div>

      <div className="flex min-w-0 flex-col gap-3">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div className="rounded-md border border-border-default bg-surface p-2.5">
            <p className="flex items-center gap-1 text-[11px] text-ink-muted">
              <Gauge size={12} strokeWidth={1.75} />
              Score
            </p>
            <p
              className={`mt-0.5 font-mono text-sm tabular-nums ${hasInput ? scoreTone(report.summary.score) : "text-ink-muted"}`}
            >
              {hasInput ? report.summary.score : "—"}
              <span className="text-[11px] text-ink-muted"> / 100</span>
            </p>
            <p className="font-mono text-[10px] text-ink-muted">
              Grade {hasInput ? report.summary.grade : "—"}
            </p>
          </div>
          <div className="rounded-md border border-border-default bg-surface p-2.5">
            <p className="flex items-center gap-1 text-[11px] text-ink-muted">
              <XCircle size={12} strokeWidth={1.75} />
              Errors
            </p>
            <p className="mt-0.5 font-mono text-sm tabular-nums text-ink">
              {hasInput ? report.summary.errors : "—"}
            </p>
            <p className="text-[10px] text-ink-muted">block clients</p>
          </div>
          <div className="rounded-md border border-border-default bg-surface p-2.5">
            <p className="flex items-center gap-1 text-[11px] text-ink-muted">
              <AlertTriangle size={12} strokeWidth={1.75} />
              Warnings
            </p>
            <p className="mt-0.5 font-mono text-sm tabular-nums text-ink">
              {hasInput ? report.summary.warnings : "—"}
            </p>
            <p className="text-[10px] text-ink-muted">hurt reliability</p>
          </div>
          <div className="rounded-md border border-border-default bg-surface p-2.5">
            <p className="flex items-center gap-1 text-[11px] text-ink-muted">
              <FileJson size={12} strokeWidth={1.75} />
              Tools
            </p>
            <p className="mt-0.5 font-mono text-sm tabular-nums text-ink">
              {hasInput
                ? report.summary.toolCount > 0
                  ? report.summary.toolCount
                  : report.mode === "schema"
                    ? "schema"
                    : "—"
                : "—"}
            </p>
            <p className="text-[10px] text-ink-muted">
              {hasInput
                ? `${report.summary.suggestions} suggestion${report.summary.suggestions === 1 ? "" : "s"}`
                : "waiting for input"}
            </p>
          </div>
        </div>

        <output
          className="ph-no-capture flex items-start gap-2 rounded-md border border-border-default bg-subtle px-3 py-2.5 text-xs text-ink"
          data-ph-no-capture
        >
          <span className="mt-0.5 shrink-0 rounded bg-accent/10 p-1 text-accent">
            {!hasInput ? (
              <Braces size={12} strokeWidth={1.75} />
            ) : report.valid ? (
              <CheckCircle2 size={12} strokeWidth={1.75} />
            ) : (
              <AlertCircle size={12} strokeWidth={1.75} />
            )}
          </span>
          <span className="min-w-0 break-words">
            <span className="block font-medium">
              {!hasInput
                ? "Waiting for an MCP tool definition"
                : report.valid
                  ? "Schema check passed"
                  : isParseError
                    ? "JSON syntax problem"
                    : "Schema needs attention"}
            </span>
            <span className="mt-0.5 block leading-relaxed text-ink-muted">
              {hasInput
                ? report.headline
                : "Paste JSON on the left or click Load Example to inspect a ready-to-use tool definition."}
            </span>
          </span>
        </output>

        {hasInput && report.findings.length > 0 && (
          <div className="min-w-0">
            <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-ink">Findings</span>
              <span className="font-mono text-[10px] tabular-nums text-ink-muted">
                {report.findings.length} shown
              </span>
            </div>
            <ul className="flex max-h-80 flex-col gap-1.5 overflow-y-auto pr-1">
              {report.findings.map((finding, index) => (
                <FindingCard key={findingKeys[index] ?? finding.code} finding={finding} />
              ))}
            </ul>
          </div>
        )}

        {hasInput && report.tools.length > 0 && (
          <div className="min-w-0 rounded-md border border-border-default bg-surface p-2.5">
            <p className="text-xs font-medium text-ink">Per-tool summary</p>
            <div className="mt-2 flex flex-col gap-2">
              {report.tools.map((tool, index) => (
                <div
                  key={toolKeys[index] ?? tool.name ?? "unnamed"}
                  className="min-w-0 rounded-md border border-border-default bg-subtle p-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="min-w-0 break-all font-mono text-[11px] font-medium text-ink">
                      {tool.name ?? "(unnamed tool)"}
                    </span>
                    <span className={`font-mono text-[11px] tabular-nums ${scoreTone(tool.score)}`}>
                      {tool.score}/100 · {tool.grade}
                    </span>
                  </div>
                  <p className="mt-0.5 font-mono text-[10px] tabular-nums text-ink-muted">
                    {tool.propertyCount} properties · {tool.requiredCount} required · {tool.errors}{" "}
                    errors · {tool.warnings} warnings
                  </p>
                  {tool.name && Object.keys(tool.sampleArguments).length > 0 && (
                    <details className="mt-1.5">
                      <summary className="cursor-pointer text-[11px] font-medium text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
                        Sample arguments
                      </summary>
                      <div className="mt-1.5">
                        <SampleBlock arguments={tool.sampleArguments} compact />
                      </div>
                    </details>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {hasInput && singleSample && (
          <div className="min-w-0">
            <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-ink">Sample arguments</span>
              <span className="font-mono text-[10px] text-ink-muted">
                generated from required + default fields
              </span>
            </div>
            <SampleBlock arguments={singleSample} />
          </div>
        )}

        <div className="flex min-h-6 items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tool-output" className="font-medium text-ink">
            Validation report (JSON)
          </label>
          <span className="font-mono text-[10px]">findings, scores, samples</span>
        </div>
        <textarea
          id="tool-output"
          readOnly
          value={outputText}
          spellCheck={false}
          placeholder="Validation score, findings with JSON paths, and sample arguments appear here..."
          className="ph-no-capture min-h-[220px] w-full resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          data-ph-no-capture
        />
      </div>
    </ToolWorkspace>
  );
}
