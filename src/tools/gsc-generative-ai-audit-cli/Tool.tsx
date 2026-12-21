import {
  AlertTriangle,
  Check,
  Code2,
  Download,
  FileJson,
  Info,
  Table2,
  Terminal,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { trackToolExported } from "@/lib/analytics";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  type AggregationType,
  ALLOWED_AGGREGATION_TYPES,
  ALLOWED_DATA_STATES,
  ALLOWED_DIMENSIONS,
  ALLOWED_FILTER_MODES,
  ALLOWED_OUTPUT_FORMATS,
  ALLOWED_SEARCH_TYPES,
  ALLOWED_SORT_BY,
  analyzeGscRowsJson,
  type DataState,
  DEFAULT_CONFIG,
  DEMO_RESPONSE_JSON,
  EXAMPLE_CONFIG,
  type FilterMode,
  type GscAuditConfig,
  type GscDimension,
  generateGscAuditBundle,
  HISTORY_FLOOR,
  type OutputFormat,
  type SearchType,
  type SortBy,
} from "./logic";
import { meta } from "./meta";

type OutputTab = "python" | "payload" | "analyzer" | "commands";

interface SharedState {
  config: GscAuditConfig;
  tab: OutputTab;
}

const INPUT_CLASS =
  "ph-no-capture w-full rounded-md border border-border-default bg-canvas px-2.5 py-1.5 text-sm text-ink focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent";

const MONO_INPUT_CLASS =
  "ph-no-capture w-full rounded-md border border-border-default bg-canvas px-2.5 py-1.5 font-mono text-xs text-ink focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent";

const LABEL_CLASS = "mb-1 block text-xs font-medium text-ink-muted";

function triggerDownload(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export default function GscGenerativeAiAuditCliTool() {
  const [config, setConfig] = useState<GscAuditConfig>(DEFAULT_CONFIG);
  const [tab, setTab] = useState<OutputTab>("python");
  const [rawJson, setRawJson] = useState<string>(DEMO_RESPONSE_JSON);
  const [downloaded, setDownloaded] = useState<string | null>(null);

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      setRawJson(chained);
      setTab("analyzer");
      return;
    }
    void decodeStateFromHash<SharedState>().then((decoded) => {
      if (decoded?.config && typeof decoded.config === "object") {
        setConfig((prev) => ({ ...prev, ...decoded.config }));
      }
      if (decoded?.tab && ["python", "payload", "analyzer", "commands"].includes(decoded.tab)) {
        setTab(decoded.tab);
      }
    });
  }, []);

  const bundleResult = useMemo(() => generateGscAuditBundle(config), [config]);

  const analysisResult = useMemo(
    () =>
      analyzeGscRowsJson(rawJson, {
        dimensions: config.dimensions,
        minImpressions: config.minImpressions,
        maxCtrPct: config.maxCtrPct,
        pageFilter: config.pageFilter,
        pageFilterMode: config.pageFilterMode,
        sortBy: config.sortBy,
        utf8Bom: config.utf8Bom,
      }),
    [
      rawJson,
      config.dimensions,
      config.minImpressions,
      config.maxCtrPct,
      config.pageFilter,
      config.pageFilterMode,
      config.sortBy,
      config.utf8Bom,
    ],
  );

  const activeOutputText = useMemo(() => {
    if (tab === "analyzer") {
      return analysisResult.ok ? analysisResult.data.csv : "";
    }
    if (!bundleResult.ok) return "";
    if (tab === "python") return bundleResult.data.pythonScript;
    if (tab === "payload") {
      return JSON.stringify(
        {
          method: "POST",
          endpoint: bundleResult.data.endpointUrl,
          oauthScope: "https://www.googleapis.com/auth/webmasters.readonly",
          generativeAiRequest: bundleResult.data.requestPayload,
          ...(bundleResult.data.overallRequestPayload
            ? { overallComparisonRequest: bundleResult.data.overallRequestPayload }
            : {}),
        },
        null,
        2,
      );
    }
    return `${bundleResult.data.setupCommands}\n\n# Equivalent cURL request\n${bundleResult.data.curlCommand}`;
  }, [tab, bundleResult, analysisResult]);

  const activeError = useMemo(() => {
    if (tab === "analyzer") return analysisResult.ok ? null : analysisResult.error;
    return bundleResult.ok ? null : bundleResult.error;
  }, [tab, bundleResult, analysisResult]);

  const updateField = useCallback(
    <K extends keyof GscAuditConfig>(key: K, value: GscAuditConfig[K]) => {
      setConfig((prev) => ({ ...prev, [key]: value }));
    },
    [],
  );

  const toggleDimension = useCallback((dim: GscDimension) => {
    setConfig((prev) => {
      const exists = prev.dimensions.includes(dim);
      const next = exists ? prev.dimensions.filter((d) => d !== dim) : [...prev.dimensions, dim];
      return { ...prev, dimensions: next };
    });
  }, []);

  const handleRun = useCallback(() => {
    // Re-evaluating config / JSON happens reactively; switch focus to the right tab if analyzer has error.
    if (tab === "analyzer" && !analysisResult.ok) return;
    if (!bundleResult.ok && tab === "analyzer") setTab("python");
  }, [tab, analysisResult.ok, bundleResult.ok]);

  const handleLoadExample = useCallback(() => {
    setConfig({ ...EXAMPLE_CONFIG });
    setRawJson(DEMO_RESPONSE_JSON);
  }, []);

  const handleClear = useCallback(() => {
    setConfig({
      ...DEFAULT_CONFIG,
      siteUrl: "",
      pageFilter: "",
      dimensions: ["page"],
    });
    setRawJson("");
  }, []);

  const handleShareState = useCallback(async () => {
    return encodeStateToHash<SharedState>({ config, tab });
  }, [config, tab]);

  const handleDownloadScript = useCallback(() => {
    if (!bundleResult.ok) return;
    triggerDownload(
      bundleResult.data.pythonScript,
      "gsc_genai_audit.py",
      "text/x-python;charset=utf-8",
    );
    trackToolExported(meta.slug, "download");
    setDownloaded("script");
    setTimeout(() => setDownloaded(null), 1500);
  }, [bundleResult]);

  const handleDownloadCsv = useCallback(() => {
    if (!analysisResult.ok) return;
    triggerDownload(analysisResult.data.csv, "gsc_genai_low_ctr.csv", "text/csv;charset=utf-8");
    trackToolExported(meta.slug, "download");
    setDownloaded("csv");
    setTimeout(() => setDownloaded(null), 1500);
  }, [analysisResult]);

  const extraToolbar = (
    <button
      type="button"
      disabled={!bundleResult.ok}
      onClick={handleDownloadScript}
      className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border-default bg-surface px-2.5 text-xs font-medium text-ink transition-colors hover:border-accent disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
    >
      {downloaded === "script" ? (
        <Check size={14} strokeWidth={1.75} className="text-success" />
      ) : (
        <Download size={14} strokeWidth={1.75} />
      )}
      {downloaded === "script" ? "Saved .py" : "Download .py"}
    </button>
  );

  const tabs: Array<{ id: OutputTab; label: string; icon: typeof Terminal }> = [
    { id: "python", label: "Python CLI", icon: Code2 },
    { id: "payload", label: "API Request", icon: FileJson },
    { id: "analyzer", label: "Preview Analyzer", icon: Table2 },
    { id: "commands", label: "Setup & cURL", icon: Terminal },
  ];

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      outputText={activeOutputText}
      error={activeError}
      primaryLabel="Validate & Build"
      chainTargets={meta.chainTargets}
      extraToolbar={extraToolbar}
      onRun={handleRun}
      onLoadExample={handleLoadExample}
      onClear={handleClear}
      onShareState={handleShareState}
    >
      {/* Left column: configuration */}
      <div className="space-y-4">
        <div>
          <label htmlFor="gsc-site-url" className={LABEL_CLASS}>
            Search Console Property URL
          </label>
          <input
            id="gsc-site-url"
            type="text"
            value={config.siteUrl}
            onChange={(e) => updateField("siteUrl", e.target.value)}
            placeholder="sc-domain:example.com or https://example.com/"
            data-ph-no-capture
            className={MONO_INPUT_CLASS}
          />
          <p className="mt-1 text-[11px] text-ink-muted">
            Supports <code>sc-domain:</code>, URL-prefix (<code>https://…/</code>), and{" "}
            <code>sc-creator-profile:</code> properties.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="gsc-start-date" className={LABEL_CLASS}>
              Start Date (floor {HISTORY_FLOOR})
            </label>
            <input
              id="gsc-start-date"
              type="date"
              value={config.startDate}
              onChange={(e) => updateField("startDate", e.target.value)}
              data-ph-no-capture
              className={MONO_INPUT_CLASS}
            />
          </div>
          <div>
            <label htmlFor="gsc-end-date" className={LABEL_CLASS}>
              End Date
            </label>
            <input
              id="gsc-end-date"
              type="date"
              value={config.endDate}
              onChange={(e) => updateField("endDate", e.target.value)}
              data-ph-no-capture
              className={MONO_INPUT_CLASS}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor="gsc-search-type" className={LABEL_CLASS}>
              Search Type
            </label>
            <select
              id="gsc-search-type"
              value={config.searchType}
              onChange={(e) => updateField("searchType", e.target.value as SearchType)}
              data-ph-no-capture
              className={INPUT_CLASS}
            >
              {ALLOWED_SEARCH_TYPES.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="gsc-data-state" className={LABEL_CLASS}>
              Data State
            </label>
            <select
              id="gsc-data-state"
              value={config.dataState}
              onChange={(e) => updateField("dataState", e.target.value as DataState)}
              data-ph-no-capture
              className={INPUT_CLASS}
            >
              {ALLOWED_DATA_STATES.map((state) => (
                <option key={state} value={state}>
                  {state}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="gsc-agg-type" className={LABEL_CLASS}>
              Aggregation
            </label>
            <select
              id="gsc-agg-type"
              value={config.aggregationType}
              onChange={(e) => updateField("aggregationType", e.target.value as AggregationType)}
              data-ph-no-capture
              className={INPUT_CLASS}
            >
              {ALLOWED_AGGREGATION_TYPES.map((agg) => (
                <option key={agg} value={agg}>
                  {agg}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <span className={LABEL_CLASS}>Dimensions (query is excluded by API)</span>
          <div className="flex flex-wrap gap-2">
            {ALLOWED_DIMENSIONS.map((dim) => {
              const active = config.dimensions.includes(dim);
              return (
                <button
                  key={dim}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleDimension(dim)}
                  className={`rounded-md border px-2.5 py-1 font-mono text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                    active
                      ? "border-accent bg-accent/10 text-accent"
                      : "border-border-default bg-canvas text-ink-muted hover:border-accent hover:text-ink"
                  }`}
                >
                  {dim}
                </button>
              );
            })}
            <span className="inline-flex items-center rounded-md border border-dashed border-border-default px-2 py-1 font-mono text-[11px] text-ink-muted line-through">
              query
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor="gsc-min-impr" className={LABEL_CLASS}>
              Min Impressions
            </label>
            <input
              id="gsc-min-impr"
              type="number"
              min={0}
              step={50}
              value={config.minImpressions}
              onChange={(e) => updateField("minImpressions", Number(e.target.value))}
              data-ph-no-capture
              className={MONO_INPUT_CLASS}
            />
          </div>
          <div>
            <label htmlFor="gsc-max-ctr" className={LABEL_CLASS}>
              Max CTR (%)
            </label>
            <input
              id="gsc-max-ctr"
              type="number"
              min={0}
              max={100}
              step={0.1}
              value={config.maxCtrPct}
              onChange={(e) => updateField("maxCtrPct", Number(e.target.value))}
              data-ph-no-capture
              className={MONO_INPUT_CLASS}
            />
          </div>
          <div>
            <label htmlFor="gsc-row-limit" className={LABEL_CLASS}>
              Row Limit / Page
            </label>
            <input
              id="gsc-row-limit"
              type="number"
              min={1}
              max={25000}
              step={500}
              value={config.rowLimit}
              onChange={(e) => updateField("rowLimit", Number(e.target.value))}
              data-ph-no-capture
              className={MONO_INPUT_CLASS}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <label htmlFor="gsc-page-filter" className={LABEL_CLASS}>
              Page Filter (optional)
            </label>
            <input
              id="gsc-page-filter"
              type="text"
              value={config.pageFilter}
              onChange={(e) => updateField("pageFilter", e.target.value)}
              placeholder="/blog/ or ^/docs/"
              data-ph-no-capture
              className={MONO_INPUT_CLASS}
            />
          </div>
          <div>
            <label htmlFor="gsc-filter-mode" className={LABEL_CLASS}>
              Filter Mode
            </label>
            <select
              id="gsc-filter-mode"
              value={config.pageFilterMode}
              onChange={(e) => updateField("pageFilterMode", e.target.value as FilterMode)}
              data-ph-no-capture
              className={INPUT_CLASS}
            >
              {ALLOWED_FILTER_MODES.map((mode) => (
                <option key={mode} value={mode}>
                  {mode}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor="gsc-sort-by" className={LABEL_CLASS}>
              Sort By
            </label>
            <select
              id="gsc-sort-by"
              value={config.sortBy}
              onChange={(e) => updateField("sortBy", e.target.value as SortBy)}
              data-ph-no-capture
              className={INPUT_CLASS}
            >
              {ALLOWED_SORT_BY.map((sort) => (
                <option key={sort} value={sort}>
                  {sort}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="gsc-format" className={LABEL_CLASS}>
              Export Format
            </label>
            <select
              id="gsc-format"
              value={config.outputFormat}
              onChange={(e) => updateField("outputFormat", e.target.value as OutputFormat)}
              data-ph-no-capture
              className={INPUT_CLASS}
            >
              {ALLOWED_OUTPUT_FORMATS.map((fmt) => (
                <option key={fmt} value={fmt}>
                  {fmt}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="gsc-output-path" className={LABEL_CLASS}>
              Output Path Stem
            </label>
            <input
              id="gsc-output-path"
              type="text"
              value={config.outputPath}
              onChange={(e) => updateField("outputPath", e.target.value)}
              data-ph-no-capture
              className={MONO_INPUT_CLASS}
            />
          </div>
        </div>

        <div className="flex flex-col gap-2 rounded-md border border-border-default bg-subtle p-3 text-xs text-ink">
          <label className="flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={config.compareOverall}
              onChange={(e) => updateField("compareOverall", e.target.checked)}
              className="accent-accent"
            />
            <span>Compare with scope=&quot;overall&quot; (computes AI share; never sums)</span>
          </label>
          <label className="flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={config.clampHistoryFloor}
              onChange={(e) => updateField("clampHistoryFloor", e.target.checked)}
              className="accent-accent"
            />
            <span>Clamp startDate before {HISTORY_FLOOR} instead of failing</span>
          </label>
          <label className="flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={config.utf8Bom}
              onChange={(e) => updateField("utf8Bom", e.target.checked)}
              className="accent-accent"
            />
            <span>Include UTF-8 BOM in CSV exports (Excel compatibility)</span>
          </label>
        </div>

        {bundleResult.ok && bundleResult.data.diagnostics.length > 0 && (
          <ul className="space-y-1.5 rounded-md border border-border-default bg-canvas p-3 text-xs">
            {bundleResult.data.diagnostics.map((diag) => (
              <li
                key={`${diag.code}-${diag.message}`}
                className="flex items-start gap-2 text-ink-muted"
              >
                {diag.level === "warning" ? (
                  <AlertTriangle
                    size={14}
                    strokeWidth={1.75}
                    className="mt-0.5 shrink-0 text-danger"
                  />
                ) : (
                  <Info size={14} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />
                )}
                <span>{diag.message}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Right column: tabs & output */}
      <div className="flex min-w-0 flex-col gap-3">
        <div
          role="tablist"
          aria-label="Output views"
          className="flex flex-wrap items-center gap-1 rounded-md border border-border-default bg-subtle p-1"
        >
          {tabs.map(({ id, label, icon: Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => setTab(id)}
                className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                  active ? "bg-surface text-ink shadow-xs" : "text-ink-muted hover:text-ink"
                }`}
              >
                <Icon size={14} strokeWidth={1.75} />
                {label}
              </button>
            );
          })}
        </div>

        {tab === "analyzer" ? (
          <div className="flex flex-col gap-3">
            <div>
              <div className="mb-1 flex items-center justify-between">
                <label htmlFor="gsc-json-input" className="text-xs font-medium text-ink-muted">
                  Paste Search Console JSON Response (or offline demo payload)
                </label>
                <button
                  type="button"
                  disabled={!analysisResult.ok}
                  onClick={handleDownloadCsv}
                  className="inline-flex items-center gap-1 rounded border border-border-default bg-surface px-2 py-0.5 text-[11px] font-medium text-ink transition-colors hover:border-accent disabled:opacity-50"
                >
                  {downloaded === "csv" ? (
                    <Check size={12} strokeWidth={1.75} className="text-success" />
                  ) : (
                    <Download size={12} strokeWidth={1.75} />
                  )}
                  {downloaded === "csv" ? "Saved CSV" : "Download CSV"}
                </button>
              </div>
              <textarea
                id="gsc-json-input"
                rows={7}
                value={rawJson}
                onChange={(e) => setRawJson(e.target.value)}
                spellCheck={false}
                placeholder='{"rows": [{"keys": ["https://example.com/blog/post/"], "clicks": 12, "impressions": 4200, "ctr": 0.002857}]}'
                data-ph-no-capture
                className={`${MONO_INPUT_CLASS} resize-y`}
              />
            </div>

            {analysisResult.ok && (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div className="rounded-md border border-border-default bg-subtle p-2.5">
                  <div className="text-[11px] text-ink-muted">Matched</div>
                  <div className="font-mono text-sm font-semibold text-ink">
                    {analysisResult.data.summary.matchedRows}/
                    {analysisResult.data.summary.totalRows}
                  </div>
                </div>
                <div className="rounded-md border border-border-default bg-subtle p-2.5">
                  <div className="text-[11px] text-ink-muted">AI Impr.</div>
                  <div className="font-mono text-sm font-semibold text-ink">
                    {analysisResult.data.summary.matchedImpressions.toLocaleString("en-US")}
                  </div>
                </div>
                <div className="rounded-md border border-border-default bg-subtle p-2.5">
                  <div className="text-[11px] text-ink-muted">AI CTR</div>
                  <div className="font-mono text-sm font-semibold text-ink">
                    {analysisResult.data.summary.matchedCtrPct.toFixed(2)}%
                  </div>
                </div>
                <div className="rounded-md border border-border-default bg-subtle p-2.5">
                  <div className="text-[11px] text-ink-muted">Overall Join</div>
                  <div className="font-mono text-sm font-semibold text-ink">
                    {analysisResult.data.summary.overallComparisonUsed ? "Active" : "None"}
                  </div>
                </div>
              </div>
            )}

            <textarea
              id="tool-output"
              readOnly
              value={
                analysisResult.ok
                  ? analysisResult.data.csv
                  : "Fix the JSON input above to preview filtered low-CTR CSV output."
              }
              aria-label="Filtered low-CTR CSV output"
              spellCheck={false}
              data-ph-no-capture
              className="ph-no-capture h-[240px] w-full resize-y overflow-auto rounded-md border border-border-default bg-subtle p-3 font-mono text-xs leading-relaxed text-ink focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
            />
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {bundleResult.ok && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted">
                <span className="font-mono">
                  {tab === "python"
                    ? `gsc_genai_audit.py · ${(bundleResult.data.stats.scriptBytes / 1024).toFixed(1)} KB · stdlib --demo`
                    : tab === "payload"
                      ? `POST · ${bundleResult.data.config.dimensions.join(", ")} · scope=generativeAi`
                      : `OAuth: webmasters.readonly · Python 3.10+`}
                </span>
                <span className="font-mono">
                  {bundleResult.data.config.startDate} → {bundleResult.data.config.endDate}
                </span>
              </div>
            )}
            <textarea
              id="tool-output"
              readOnly
              value={activeOutputText || "Fix the validation error above to generate output."}
              aria-label="Generated tool output"
              spellCheck={false}
              data-ph-no-capture
              className="ph-no-capture h-[460px] w-full resize-y overflow-auto rounded-md border border-border-default bg-subtle p-3 font-mono text-xs leading-relaxed text-ink focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
            />
          </div>
        )}
      </div>
    </ToolWorkspace>
  );
}
