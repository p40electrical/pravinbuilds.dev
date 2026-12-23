import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  FileImage,
  Image as ImageIcon,
  Info,
  type LucideIcon,
  MapPin,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Trash2,
  Upload,
  XCircle,
} from "lucide-react";
import { type ChangeEvent, type DragEvent, useEffect, useMemo, useRef, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  AI_SOURCE_LABELS,
  AI_SOURCE_TYPES,
  type AiSourceType,
  type AuditCheck,
  auditImage,
  type CheckStatus,
  createSampleFiles,
  detectAiGenerated,
  ENFORCEMENT_DATE,
  formatAuditReport,
  formatByteSize,
  MAX_FILES,
  MAX_INPUT_FILE_BYTES,
  type ParsedImage,
  parseImageMetadata,
  summarizeAudits,
} from "./logic";
import { meta } from "./meta";

interface LoadedFile {
  id: string;
  name: string;
  parsed: ParsedImage;
  aiGenerated: boolean;
}

interface SharedState {
  aiSourceType?: AiSourceType;
  flags?: Record<string, boolean>;
}

const CHECK_STYLE: Record<CheckStatus, string> = {
  pass: "border-success/30 bg-success/10 text-success",
  warn: "border-border-default bg-subtle text-ink",
  fail: "border-danger/30 bg-danger/10 text-danger",
  na: "border-border-default bg-subtle text-ink-muted",
};

const SUPPORTED_EXTENSION_RE = /\.(jpe?g|png|webp|gif|bmp|tiff?)$/i;

function CheckIcon({ status }: { status: CheckStatus }) {
  if (status === "pass") {
    return <CheckCircle2 size={11} strokeWidth={1.75} className="shrink-0" />;
  }
  if (status === "fail") return <XCircle size={11} strokeWidth={1.75} className="shrink-0" />;
  if (status === "warn") return <AlertTriangle size={11} strokeWidth={1.75} className="shrink-0" />;
  return <Info size={11} strokeWidth={1.75} className="shrink-0" />;
}

function CheckChip({ check }: { check: AuditCheck }) {
  const label = check.status === "na" ? "N/A" : check.status.toUpperCase();
  return (
    <span
      title={check.detail}
      className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium ${CHECK_STYLE[check.status]}`}
    >
      <CheckIcon status={check.status} />
      {check.label}
      <span className="font-mono tabular-nums">{label}</span>
    </span>
  );
}

function formatDimensions(parsed: ParsedImage): string {
  if (parsed.width === null || parsed.height === null) return "dimensions unknown";
  const megapixels = (parsed.width * parsed.height) / 1_000_000;
  return `${parsed.width} x ${parsed.height} px (${megapixels.toFixed(2)} MP)`;
}

function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  valueClass = "text-ink",
}: {
  label: string;
  value: string;
  hint: string;
  icon: LucideIcon;
  valueClass?: string;
}) {
  return (
    <div className="min-w-0 rounded-md border border-border-default bg-surface p-3">
      <p className="flex items-center gap-1 text-[10px] font-medium uppercase tracking-wide text-ink-muted">
        <Icon size={11} strokeWidth={1.75} />
        {label}
      </p>
      <p className={`mt-1 font-mono text-xl font-semibold tabular-nums ${valueClass}`}>{value}</p>
      <p className="mt-0.5 text-[11px] leading-snug text-ink-muted">{hint}</p>
    </div>
  );
}

export default function Tool() {
  const [files, setFiles] = useState<LoadedFile[]>([]);
  const [aiSourceType, setAiSourceType] = useState<AiSourceType>("trainedAlgorithmicMedia");
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const overridesRef = useRef<Record<string, boolean>>({});

  useEffect(() => {
    let cancelled = false;
    decodeStateFromHash<SharedState>().then((restored) => {
      if (!restored || cancelled) return;
      if (
        typeof restored.aiSourceType === "string" &&
        AI_SOURCE_TYPES.includes(restored.aiSourceType)
      ) {
        setAiSourceType(restored.aiSourceType);
      }
      if (restored.flags && typeof restored.flags === "object") {
        const flags: Record<string, boolean> = {};
        for (const [name, value] of Object.entries(restored.flags)) {
          if (typeof value === "boolean") flags[name] = value;
        }
        overridesRef.current = { ...overridesRef.current, ...flags };
        setFiles((current) =>
          current.map((file) => ({
            ...file,
            aiGenerated: flags[file.name] ?? file.aiGenerated,
          })),
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const auditRows = useMemo(
    () =>
      files.map((file) => ({
        id: file.id,
        audit: auditImage(file.name, file.parsed, {
          aiGenerated: file.aiGenerated,
          aiSourceType,
        }),
      })),
    [files, aiSourceType],
  );
  const audits = useMemo(() => auditRows.map((row) => row.audit), [auditRows]);
  const summary = useMemo(() => summarizeAudits(audits), [audits]);
  const reportText = useMemo(() => formatAuditReport(audits), [audits]);

  const loadFiles = async (incoming: File[]) => {
    if (incoming.length === 0) return;
    setError(null);
    const remaining = MAX_FILES - files.length;
    if (remaining <= 0) {
      setError(
        `You can audit up to ${MAX_FILES} files at once. Remove a file or clear the list first.`,
      );
      return;
    }
    setBusy(true);
    const messages: string[] = [];
    const accepted = incoming.slice(0, remaining);
    if (incoming.length > remaining) {
      messages.push(
        `Only the first ${remaining} file(s) were added; the limit is ${MAX_FILES} per audit.`,
      );
    }
    const next: LoadedFile[] = [];
    for (const file of accepted) {
      if (!SUPPORTED_EXTENSION_RE.test(file.name)) {
        messages.push(`${file.name}: use JPEG, PNG, WebP, GIF, BMP, or TIFF.`);
        continue;
      }
      if (file.size === 0) {
        messages.push(`${file.name}: the file is empty.`);
        continue;
      }
      if (file.size > MAX_INPUT_FILE_BYTES) {
        messages.push(`${file.name}: larger than 25 MB, so it was skipped.`);
        continue;
      }
      try {
        const buffer = await file.arrayBuffer();
        const parsed = parseImageMetadata(new Uint8Array(buffer));
        const override = overridesRef.current[file.name];
        next.push({
          id: `${file.name}-${file.size}-${Date.now()}-${next.length}`,
          name: file.name,
          parsed,
          aiGenerated: override ?? detectAiGenerated(parsed),
        });
      } catch {
        messages.push(`${file.name}: the file could not be read.`);
      }
    }
    if (next.length > 0) setFiles((current) => [...current, ...next]);
    if (messages.length > 0) setError(messages.slice(0, 4).join(" "));
    setBusy(false);
  };

  const handleFileInput = (event: ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(event.target.files ?? []);
    void loadFiles(selected);
    event.target.value = "";
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    const dropped = Array.from(event.dataTransfer.files ?? []);
    void loadFiles(dropped);
  };

  const toggleAi = (id: string, value: boolean) => {
    setFiles((current) =>
      current.map((file) => {
        if (file.id !== id) return file;
        overridesRef.current[file.name] = value;
        return { ...file, aiGenerated: value };
      }),
    );
    setError(null);
  };

  const removeFile = (id: string) => {
    setFiles((current) => current.filter((file) => file.id !== id));
    setError(null);
  };

  const loadExample = () => {
    const samples = createSampleFiles().map((sample, index) => {
      const parsed = parseImageMetadata(sample.bytes);
      const override = overridesRef.current[sample.name];
      return {
        id: `sample-${index}-${sample.name}`,
        name: sample.name,
        parsed,
        aiGenerated: override ?? detectAiGenerated(parsed),
      };
    });
    setFiles(samples);
    setAiSourceType("trainedAlgorithmicMedia");
    setError(null);
  };

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Audit images"
      outputText={reportText}
      error={error}
      onRun={() => {
        if (files.length === 0) {
          setError(
            "Drop at least one product image, or click Load Example to audit two sample files.",
          );
          return;
        }
        setError(null);
      }}
      onLoadExample={loadExample}
      onClear={() => {
        setFiles([]);
        setAiSourceType("trainedAlgorithmicMedia");
        overridesRef.current = {};
        setError(null);
      }}
      onShareState={async () =>
        encodeStateToHash({
          aiSourceType,
          flags: Object.fromEntries(files.map((file) => [file.name, file.aiGenerated])),
        } satisfies SharedState)
      }
    >
      <div className="ph-no-capture flex min-w-0 flex-col gap-4" data-ph-no-capture>
        <section
          aria-label="Product image drop zone"
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          className={`ph-no-capture flex min-w-0 flex-col gap-2.5 rounded-md border border-dashed p-3 transition-colors ${
            dragging ? "border-accent bg-accent/5" : "border-border-default bg-canvas"
          }`}
          data-ph-no-capture
        >
          <input
            ref={fileInputRef}
            id="shopping-image-files"
            type="file"
            multiple
            accept=".jpg,.jpeg,.png,.webp,.gif,.bmp,.tif,.tiff,image/jpeg,image/png,image/webp,image/gif,image/bmp,image/tiff"
            onChange={handleFileInput}
            className="ph-no-capture hidden"
            data-ph-no-capture
          />
          <p className="flex items-center gap-1.5 text-xs text-ink">
            <ImageIcon size={14} strokeWidth={1.75} className="shrink-0 text-accent" />
            <span className="font-medium">Drop product images here</span>
          </p>
          <p className="text-[11px] leading-relaxed text-ink-muted">
            JPEG, PNG, WebP, GIF, BMP, or TIFF, up to {MAX_FILES} files and 25 MB each. Files are
            read in this tab and never uploaded.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-md border border-border-default bg-surface px-2.5 py-1 text-xs font-medium text-ink transition-colors hover:border-accent disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Upload size={14} strokeWidth={1.75} />
              {busy ? "Reading files..." : "Choose images"}
            </button>
            <span className="font-mono text-[11px] tabular-nums text-ink-muted">
              {files.length}/{MAX_FILES} files
            </span>
          </div>
        </section>

        <section className="flex min-w-0 flex-col gap-1.5">
          <label htmlFor="ai-source-type" className="text-xs font-medium text-ink">
            IPTC DigitalSourceType for missing AI tags
          </label>
          <select
            id="ai-source-type"
            value={aiSourceType}
            onChange={(event) => {
              setAiSourceType(event.target.value as AiSourceType);
              setError(null);
            }}
            className="h-9 w-full min-w-0 rounded-md border border-border-default bg-surface px-2 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {AI_SOURCE_TYPES.map((value) => (
              <option key={value} value={value}>
                {AI_SOURCE_LABELS[value]}
              </option>
            ))}
          </select>
          <p className="text-[11px] leading-relaxed text-ink-muted">
            Used only when an image is flagged as AI-generated and has no provenance tag. Google
            Merchant Center requires metadata on all AI-generated product images.
          </p>
        </section>

        {files.length > 0 && (
          <section className="flex min-w-0 flex-col gap-2">
            <span className="text-xs font-medium text-ink">Files in this audit</span>
            <ul className="divide-y divide-border-default overflow-hidden rounded-md border border-border-default bg-surface">
              {files.map((file) => (
                <li key={file.id} className="flex min-w-0 items-center gap-2 px-2.5 py-2">
                  <FileImage size={14} strokeWidth={1.75} className="shrink-0 text-ink-muted" />
                  <div className="min-w-0 flex-1">
                    <p className="break-all text-xs text-ink">{file.name}</p>
                    <p className="font-mono text-[10px] tabular-nums text-ink-muted">
                      {file.parsed.formatLabel} · {formatByteSize(file.parsed.byteSize)}
                    </p>
                  </div>
                  <label className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 text-[11px] text-ink">
                    <input
                      type="checkbox"
                      checked={file.aiGenerated}
                      onChange={(event) => toggleAi(file.id, event.target.checked)}
                      className="accent-accent"
                    />
                    AI-generated
                  </label>
                  <button
                    type="button"
                    aria-label={`Remove ${file.name}`}
                    onClick={() => removeFile(file.id)}
                    className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-ink-muted transition-colors hover:bg-subtle hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    <Trash2 size={13} strokeWidth={1.75} />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="flex min-w-0 flex-col gap-1.5 rounded-md border border-border-default bg-subtle p-3">
          <p className="flex items-center gap-1.5 text-xs font-medium text-ink">
            <ShieldAlert size={14} strokeWidth={1.75} className="text-accent" />
            Merchant Center rules in this audit
          </p>
          <ul className="flex flex-col gap-1 text-[11px] leading-relaxed text-ink-muted">
            <li>
              Original image downloads may include EXIF, device, creator, and copyright metadata.
            </li>
            <li>AI-generated images must keep IPTC DigitalSourceType and C2PA provenance tags.</li>
            <li>
              All product images need at least 500 x 500 px from {ENFORCEMENT_DATE}; 1500 x 1500 px
              is recommended.
            </li>
            <li>Maximum 64 megapixels and 16 MB per image.</li>
          </ul>
        </section>
      </div>

      <div className="ph-no-capture flex min-w-0 flex-col gap-3" data-ph-no-capture>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <StatCard
            icon={FileImage}
            label="Files"
            value={String(summary.files)}
            hint={`${summary.dimensionFails} under 500 px`}
          />
          <StatCard
            icon={XCircle}
            label="Blocking items"
            value={String(summary.blocking)}
            hint="Fix before Merchant Center upload"
            valueClass={summary.blocking > 0 ? "text-danger" : "text-ink"}
          />
          <StatCard
            icon={MapPin}
            label="GPS leaks"
            value={String(summary.gpsLeaks)}
            hint="Files with location metadata"
            valueClass={summary.gpsLeaks > 0 ? "text-danger" : "text-ink"}
          />
          <StatCard
            icon={summary.aiIssues > 0 ? ShieldAlert : ShieldCheck}
            label="AI provenance"
            value={summary.aiIssues > 0 ? `${summary.aiIssues} missing` : "OK"}
            hint="Required on AI-generated images"
            valueClass={summary.aiIssues > 0 ? "text-danger" : "text-ink"}
          />
        </div>

        {audits.length === 0 ? (
          <div className="flex min-h-[220px] flex-col items-center justify-center gap-2 rounded-md border border-border-default bg-subtle p-6 text-center">
            <Camera size={20} strokeWidth={1.75} className="text-ink-muted" />
            <p className="text-sm font-medium text-ink">No images audited yet</p>
            <p className="max-w-xs text-xs leading-relaxed text-ink-muted">
              Drop product photos or click Load Example. Each file is parsed in your browser for
              EXIF, XMP, IPTC, PNG text chunks, and C2PA blocks.
            </p>
          </div>
        ) : (
          <ul className="flex min-w-0 flex-col gap-3">
            {auditRows.map(({ id, audit }) => {
              const parsed = audit.parsed;
              const visibleFacts = parsed.facts.slice(0, 12);
              return (
                <li
                  key={id}
                  className="flex min-w-0 flex-col gap-2.5 rounded-md border border-border-default bg-surface p-3"
                >
                  <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h2 className="break-all text-xs font-semibold text-ink">{audit.fileName}</h2>
                      <p className="mt-0.5 font-mono text-[11px] tabular-nums text-ink-muted">
                        {parsed.formatLabel} · {formatDimensions(parsed)} ·{" "}
                        {formatByteSize(parsed.byteSize)}
                      </p>
                    </div>
                    <span
                      className={`inline-flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium ${
                        audit.aiGenerated
                          ? "border-accent/30 bg-accent/10 text-accent"
                          : "border-border-default bg-subtle text-ink-muted"
                      }`}
                    >
                      {audit.aiGenerated ? "AI-generated flag on" : "Not flagged as AI"}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {audit.checks.map((check) => (
                      <CheckChip key={check.id} check={check} />
                    ))}
                  </div>

                  {audit.checks
                    .filter((check) => check.status === "fail" || check.status === "warn")
                    .map((check) => (
                      <p
                        key={`${check.id}-detail`}
                        className={`flex items-start gap-1.5 rounded-md border px-2.5 py-2 text-[11px] leading-relaxed ${
                          check.status === "fail"
                            ? "border-danger/30 bg-danger/10 text-danger"
                            : "border-border-default bg-subtle text-ink"
                        }`}
                      >
                        {check.status === "fail" ? (
                          <XCircle size={13} strokeWidth={1.75} className="mt-0.5 shrink-0" />
                        ) : (
                          <AlertTriangle
                            size={13}
                            strokeWidth={1.75}
                            className="mt-0.5 shrink-0 text-accent"
                          />
                        )}
                        <span className="min-w-0 break-words">
                          <span className="font-medium">{check.label}: </span>
                          {check.detail}
                        </span>
                      </p>
                    ))}

                  {parsed.parseNotes.length > 0 && (
                    <p className="text-[11px] leading-relaxed text-ink-muted">
                      {parsed.parseNotes.join(" ")}
                    </p>
                  )}

                  {visibleFacts.length > 0 ? (
                    <div className="min-w-0">
                      <p className="text-[11px] font-medium text-ink">
                        Metadata found ({parsed.facts.length})
                      </p>
                      <ul className="mt-1.5 flex min-w-0 flex-col gap-1.5">
                        {visibleFacts.map((fact) => (
                          <li
                            key={`${fact.group}-${fact.tag}`}
                            className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5 rounded border border-border-default bg-subtle px-2 py-1.5 text-[11px]"
                          >
                            <span
                              className={`rounded px-1 font-mono text-[10px] font-medium tabular-nums ${
                                fact.severity === "high"
                                  ? "bg-danger/10 text-danger"
                                  : fact.severity === "medium"
                                    ? "bg-surface text-ink"
                                    : "bg-surface text-ink-muted"
                              }`}
                            >
                              {fact.severity.toUpperCase()}
                            </span>
                            <span className="font-mono text-ink-muted">
                              {fact.group} {fact.tag}
                            </span>
                            <span className="min-w-0 break-all text-ink">{fact.value}</span>
                          </li>
                        ))}
                      </ul>
                      {parsed.facts.length > visibleFacts.length && (
                        <p className="mt-1 text-[10px] text-ink-muted">
                          {parsed.facts.length - visibleFacts.length} more tag(s) are listed in the
                          report below.
                        </p>
                      )}
                    </div>
                  ) : (
                    <p className="text-[11px] text-ink-muted">
                      No embedded metadata was found in this file.
                    </p>
                  )}

                  {audit.cleanup.commands.length > 0 && (
                    <div className="flex min-w-0 flex-col gap-2">
                      <p className="flex items-center gap-1.5 text-[11px] font-medium text-ink">
                        <Terminal size={13} strokeWidth={1.75} className="text-accent" />
                        {audit.cleanup.summary}
                      </p>
                      {audit.cleanup.commands.map((command) => (
                        <div
                          key={`${command.label}-${command.command}`}
                          className="flex min-w-0 flex-col gap-1 rounded-md border border-border-default bg-subtle p-2.5"
                        >
                          <p className="text-[10px] font-medium uppercase tracking-wide text-ink-muted">
                            {command.label}
                          </p>
                          <pre
                            className="ph-no-capture max-w-full overflow-x-auto font-mono text-[11px] leading-5 text-ink"
                            data-ph-no-capture
                          >
                            <code>{command.command}</code>
                          </pre>
                          <p className="text-[10px] leading-relaxed text-ink-muted">
                            {command.note}
                          </p>
                        </div>
                      ))}
                      {audit.cleanup.verificationCommand && (
                        <div className="flex min-w-0 flex-col gap-1 rounded-md border border-border-default bg-subtle p-2.5">
                          <p className="text-[10px] font-medium uppercase tracking-wide text-ink-muted">
                            Verify provenance after cleanup
                          </p>
                          <pre
                            className="ph-no-capture max-w-full overflow-x-auto font-mono text-[11px] leading-5 text-ink"
                            data-ph-no-capture
                          >
                            <code>{audit.cleanup.verificationCommand}</code>
                          </pre>
                        </div>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        <div className="flex min-h-6 items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tool-output" className="font-medium text-ink">
            Audit report and exiftool commands
          </label>
          <span className="font-mono text-[10px]">
            {audits.length > 0 ? `${audits.length} file(s)` : "waiting for images"}
          </span>
        </div>
        <textarea
          id="tool-output"
          readOnly
          value={reportText}
          spellCheck={false}
          placeholder="Drop product images or click Load Example. The report lists timing, GPS, device, creator, and AI provenance findings with selective exiftool commands."
          className="ph-no-capture min-h-[340px] w-full min-w-0 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          data-ph-no-capture
        />

        <p className="text-[11px] leading-relaxed text-ink-muted">
          Metadata parsing follows the JPEG, PNG, WebP, GIF, BMP, and TIFF containers. Rules follow
          Google Merchant Center Help pages read on December 21, 2026. Commands target ExifTool; run
          them on copies and re-audit the cleaned files.
        </p>
      </div>
    </ToolWorkspace>
  );
}
