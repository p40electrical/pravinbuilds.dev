import { Download, FileCode, Info, ShieldAlert, Upload } from "lucide-react";
import {
  type ChangeEvent,
  type DragEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { trackToolAction, trackToolExported } from "@/lib/analytics";
import { decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  type ConvertedFile,
  type ConvertOptions,
  convertCollection,
  DEFAULT_OPTIONS,
  SAMPLE_COLLECTION,
  SAMPLE_ENVIRONMENT,
} from "./logic";
import { meta } from "./meta";

const SHARE_HASH_LIMIT = 16_000;

function formatCount(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

export default function Tool() {
  const [collection, setCollection] = useState("");
  const [environment, setEnvironment] = useState("");
  const [options, setOptions] = useState<ConvertOptions>(DEFAULT_OPTIONS);
  const [activeFile, setActiveFile] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const envInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    decodeStateFromHash<{
      collection?: string;
      environment?: string;
      options?: Partial<ConvertOptions>;
    }>().then((restored) => {
      if (!restored) return;
      if (restored.options) setOptions((prev) => ({ ...prev, ...restored.options }));
      if (restored.collection) setCollection(restored.collection);
      if (restored.environment) setEnvironment(restored.environment);
    });
  }, []);

  const conversion = useMemo(
    () => convertCollection(collection, environment, options),
    [collection, environment, options],
  );

  const files: ConvertedFile[] = conversion.ok ? conversion.files : [];
  const active = files[Math.min(activeFile, Math.max(files.length - 1, 0))];
  const outputText = active?.content ?? "";

  const handleCollectionFile = async (file: File | undefined) => {
    if (!file) return;
    setCollection(await file.text());
    setActiveFile(0);
    trackToolAction(meta.slug, "upload");
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    await handleCollectionFile(e.target.files?.[0]);
    e.target.value = "";
  };

  const handleEnvFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) setEnvironment(await file.text());
    e.target.value = "";
  };

  const handleDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    await handleCollectionFile(e.dataTransfer.files?.[0]);
  };

  const handleClear = () => {
    setCollection("");
    setEnvironment("");
    setOptions(DEFAULT_OPTIONS);
    setActiveFile(0);
  };

  const handleDownload = useCallback(() => {
    if (!active) return;
    const blob = new Blob([active.content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = active.fileName;
    link.click();
    URL.revokeObjectURL(url);
    trackToolExported(meta.slug, "download", active.fileName.split(".").pop() || "http");
  }, [active]);

  const handleShare = async () => {
    if (collection.length + environment.length > SHARE_HASH_LIMIT) {
      return encodeStateToHash({ options });
    }
    return encodeStateToHash({ collection, environment, options });
  };

  const toggle = (key: "prettyJson" | "unifyBaseUrl" | "extractScriptVars" | "secretsViaDotenv") =>
    setOptions((prev) => ({ ...prev, [key]: !prev[key] }));

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Convert"
      outputText={outputText}
      error={conversion.ok ? null : conversion.error}
      onRun={() => {
        // Conversion is reactive; re-running means a fresh options identity plus the first file.
        setOptions((prev) => ({ ...prev }));
        setActiveFile(0);
      }}
      onLoadExample={() => {
        setCollection(SAMPLE_COLLECTION);
        setEnvironment(SAMPLE_ENVIRONMENT);
        setActiveFile(0);
      }}
      onClear={handleClear}
      onShareState={handleShare}
      extraToolbar={
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border-default bg-surface px-2.5 text-xs text-ink">
            <span className="text-ink-muted">Env</span>
            <input
              type="text"
              aria-label="Environment name"
              value={options.envName}
              onChange={(e) => setOptions((prev) => ({ ...prev, envName: e.target.value }))}
              className="ph-no-capture w-14 bg-transparent font-mono text-xs text-ink focus-visible:outline-none"
              data-ph-no-capture
              spellCheck={false}
            />
          </label>

          {(
            [
              ["prettyJson", "Pretty JSON"],
              ["unifyBaseUrl", "{{baseUrl}}"],
              ["extractScriptVars", "Script vars"],
              ["secretsViaDotenv", "$dotenv secrets"],
            ] as const
          ).map(([key, label]) => (
            <label
              key={key}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-border-default bg-surface px-2.5 text-xs text-ink"
            >
              <input
                type="checkbox"
                checked={options[key]}
                onChange={() => toggle(key)}
                className="accent-accent"
              />
              {label}
            </label>
          ))}
        </div>
      }
    >
      <div className="flex min-w-0 flex-col gap-4">
        <section
          aria-label="Postman collection drop zone"
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`ph-no-capture flex min-w-0 flex-col gap-2 rounded-md transition-colors ${
            isDragging ? "ring-2 ring-accent" : ""
          }`}
          data-ph-no-capture
        >
          <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
            <label htmlFor="postman-input" className="font-medium text-ink">
              Postman collection (v2.0 / v2.1)
            </label>
            <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json,text/plain"
                onChange={handleFileChange}
                className="ph-no-capture hidden"
                data-ph-no-capture
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1 rounded border border-border-default bg-surface px-2 py-0.5 font-sans text-[11px] font-medium text-ink transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <Upload size={12} strokeWidth={1.75} />
                Open .json
              </button>
            </div>
          </div>

          <textarea
            id="postman-input"
            value={collection}
            onChange={(e) => {
              setCollection(e.target.value);
              setActiveFile(0);
            }}
            spellCheck={false}
            placeholder={
              'Paste a Postman collection export here, drop the .json file, or click Load Example...\n\n{\n  "info": { "name": "My API", "schema": ".../v2.1.0/collection.json" },\n  "item": [ ... ]\n}'
            }
            className="ph-no-capture min-h-[260px] w-full resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[13px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[300px]"
            data-ph-no-capture
          />

          <p className="text-[11px] leading-relaxed text-ink-muted">
            Postman: Collection → ⋯ → Export → <span className="text-ink">Collection v2.1</span>.
            Disabled query parameters and headers are dropped, and every drop is listed in the
            report.
          </p>
        </section>

        <div className="ph-no-capture flex min-w-0 flex-col gap-2" data-ph-no-capture>
          <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
            <label htmlFor="environment-input" className="font-medium text-ink">
              Environment export (optional)
            </label>
            <div className="flex items-center gap-2">
              <input
                ref={envInputRef}
                type="file"
                accept=".json,application/json,text/plain"
                onChange={handleEnvFileChange}
                className="ph-no-capture hidden"
                data-ph-no-capture
              />
              <button
                type="button"
                onClick={() => envInputRef.current?.click()}
                className="inline-flex items-center gap-1 rounded border border-border-default bg-surface px-2 py-0.5 font-sans text-[11px] font-medium text-ink transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <Upload size={12} strokeWidth={1.75} />
                Open env
              </button>
            </div>
          </div>

          <textarea
            id="environment-input"
            value={environment}
            onChange={(e) => setEnvironment(e.target.value)}
            spellCheck={false}
            placeholder='Paste a Postman environment export to fill {{variables}} with real values:\n\n{ "name": "Staging", "values": [ { "key": "baseUrl", "value": "https://api.staging.example.com" } ] }'
            className="ph-no-capture min-h-[110px] w-full resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[13px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            data-ph-no-capture
          />
        </div>
      </div>

      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tool-output" className="font-medium text-ink">
            Generated files
          </label>
          <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
            {conversion.ok && (
              <span>
                {formatCount(conversion.summary.requests, "request")} ·{" "}
                {conversion.summary.privateVars} secret
                {conversion.summary.privateVars === 1 ? "" : "s"}
              </span>
            )}
            <button
              type="button"
              disabled={!outputText}
              onClick={handleDownload}
              className="inline-flex items-center gap-1 rounded border border-border-default bg-surface px-2 py-0.5 font-sans text-[11px] font-medium text-ink transition-colors hover:border-accent disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Download size={12} strokeWidth={1.75} />
              Save file
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-1">
          {files.map((file, index) => (
            <button
              key={file.fileName}
              type="button"
              aria-pressed={index === activeFile}
              onClick={() => setActiveFile(index)}
              className={`inline-flex items-center gap-1 rounded border px-2 py-1 font-mono text-[11px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                index === activeFile
                  ? "border-accent/40 bg-accent/10 text-ink"
                  : "border-border-default bg-surface text-ink-muted hover:text-ink"
              }`}
            >
              <FileCode size={11} strokeWidth={1.75} />
              {file.fileName}
            </button>
          ))}
          {files.length === 0 && (
            <span className="rounded border border-dashed border-border-default px-2 py-1 font-mono text-[11px] text-ink-muted">
              No files yet
            </span>
          )}
        </div>

        <textarea
          id="tool-output"
          readOnly
          value={outputText}
          spellCheck={false}
          placeholder="Your .http file, environment files, and conversion report appear here..."
          className="ph-no-capture min-h-[300px] w-full resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[13px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[340px]"
          data-ph-no-capture
        />

        {conversion.ok && (
          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums text-ink-muted">
            <span>{formatCount(conversion.summary.folders, "folder")}</span>
            <span aria-hidden="true">·</span>
            <span>{formatCount(conversion.summary.publicVars, "public var")}</span>
            {conversion.summary.manualPorts > 0 && (
              <span className="inline-flex items-center gap-1 rounded border border-border-default bg-surface px-1.5 py-0.5 font-sans text-[11px] text-ink">
                <Info size={11} strokeWidth={1.75} className="text-accent" />
                {conversion.summary.manualPorts} manual port
                {conversion.summary.manualPorts === 1 ? "" : "s"}
              </span>
            )}
            {conversion.summary.droppedParams > 0 && (
              <span className="inline-flex items-center gap-1 rounded border border-border-default bg-surface px-1.5 py-0.5 font-sans text-[11px] text-ink">
                <ShieldAlert size={11} strokeWidth={1.75} className="text-accent" />
                {conversion.summary.droppedParams} disabled param
                {conversion.summary.droppedParams === 1 ? "" : "s"} dropped
              </span>
            )}
          </div>
        )}

        <p className="text-[11px] leading-relaxed text-ink-muted">
          VS Code REST Client reads environments from{" "}
          <span className="font-mono">settings.json</span>; JetBrains and Visual Studio read{" "}
          <span className="font-mono">http-client.env.json</span>. Both are generated, and secrets
          stay in a private file.
        </p>
      </div>
    </ToolWorkspace>
  );
}
