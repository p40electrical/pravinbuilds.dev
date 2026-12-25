import { AlertTriangle, CheckCircle2, FileCode, Info, ListChecks, ShieldCheck } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  auditFastS3Migration,
  MAX_BUNDLE_CHARS,
  SAMPLE_BUNDLE,
  SAMPLE_NODE_VERSION,
} from "./logic";
import { meta } from "./meta";

const SHARE_HASH_LIMIT = 16_000;

type OutputTab = "report" | "diff" | "checklist";

const TABS: { value: OutputTab; label: string; icon: typeof FileCode }[] = [
  { value: "report", label: "Audit report", icon: ShieldCheck },
  { value: "diff", label: "S3Client diff", icon: FileCode },
  { value: "checklist", label: "Checklist", icon: ListChecks },
];

const OUTPUT_LABELS: Record<OutputTab, string> = {
  report: "Migration audit report",
  diff: "S3Client rewrite diff preview",
  checklist: "Migration checklist",
};

interface SharedState {
  repoBundle?: string;
  nodeVersion?: string;
  tab?: OutputTab;
}

const fieldClass =
  "ph-no-capture h-9 w-full min-w-0 rounded-md border border-border-default bg-canvas px-2.5 font-mono text-[12px] text-ink placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const areaClass =
  "ph-no-capture min-h-[360px] w-full min-w-0 resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[12px] leading-5 text-ink placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[460px]";
const labelClass = "text-[11px] font-medium text-ink";

function isOutputTab(value: unknown): value is OutputTab {
  return value === "report" || value === "diff" || value === "checklist";
}

export default function Tool() {
  const [repoBundle, setRepoBundle] = useState("");
  const [nodeVersion, setNodeVersion] = useState("");
  const [tab, setTab] = useState<OutputTab>("report");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    decodeStateFromHash<SharedState>().then((restored) => {
      if (!restored) return;
      if (typeof restored.repoBundle === "string") setRepoBundle(restored.repoBundle);
      if (typeof restored.nodeVersion === "string") setNodeVersion(restored.nodeVersion);
      if (isOutputTab(restored.tab)) setTab(restored.tab);
    });
  }, []);

  const hasInput = repoBundle.trim().length > 0;

  const result = useMemo(() => {
    if (!hasInput) return null;
    return auditFastS3Migration({ repoBundle, nodeVersion });
  }, [hasInput, repoBundle, nodeVersion]);

  const resultError =
    result && !result.ok
      ? result.line
        ? `Line ${result.line}${result.column ? `, column ${result.column}` : ""}: ${result.error}`
        : result.error
      : null;

  const outputText = result?.ok
    ? tab === "report"
      ? result.reportText
      : tab === "diff"
        ? result.diffText
        : result.checklistText
    : "";

  const summary = useMemo(() => {
    if (!result) {
      return {
        ok: false,
        title: "Waiting for repository files",
        detail:
          "Paste package.json and your S3 source files with === path === headers, or click Load Example. All checks and diffs run in this tab.",
      };
    }
    if (!result.ok) {
      return { ok: false, title: "Blocked: fix the input", detail: resultError ?? result.error };
    }
    const { stats } = result;
    if (stats.verdict === "no-s3-usage") {
      return {
        ok: false,
        title: "No S3 usage found in this bundle",
        detail:
          "Add package.json and the module that creates your S3Client so Node, ESM, and checksum checks can run.",
      };
    }
    if (stats.blocked) {
      return {
        ok: false,
        title: `Blocked: ${stats.errors} error${stats.errors === 1 ? "" : "s"} before migrating`,
        detail: `${stats.warnings} warning${stats.warnings === 1 ? "" : "s"} · ${stats.infos} info · ${stats.passed} passed · ${stats.s3Clients} S3Client config${stats.s3Clients === 1 ? "" : "s"} · ${stats.commandCalls} command-style call${stats.commandCalls === 1 ? "" : "s"} · diff preview touches ${stats.diffFiles} file${stats.diffFiles === 1 ? "" : "s"}`,
      };
    }
    return {
      ok: true,
      title: `Ready for @platformatic/fast-s3 (${stats.passed} passed)`,
      detail: `${stats.warnings} warning${stats.warnings === 1 ? "" : "s"} · ${stats.infos} info · ${stats.s3Clients} S3Client config${stats.s3Clients === 1 ? "" : "s"} · ${stats.commandCalls} command-style call${stats.commandCalls === 1 ? "" : "s"} · diff preview touches ${stats.diffFiles} file${stats.diffFiles === 1 ? "" : "s"}`,
    };
  }, [result, resultError]);

  const issues = useMemo(() => {
    if (!result?.ok) return [];
    const order = { error: 0, warn: 1, info: 2, ok: 3 } as const;
    return result.findings
      .filter((finding) => finding.severity === "error" || finding.severity === "warn")
      .sort((a, b) => order[a.severity] - order[b.severity]);
  }, [result]);

  const totalShareLength = repoBundle.length + nodeVersion.length;

  const handleClear = () => {
    setRepoBundle("");
    setNodeVersion("");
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
      primaryLabel="Audit migration"
      outputText={outputText}
      error={error ?? resultError}
      onRun={() => {
        if (!repoBundle.trim()) {
          setError("Paste your repository bundle first, or click Load Example.");
          return;
        }
        setError(null);
      }}
      onLoadExample={() => {
        setRepoBundle(SAMPLE_BUNDLE);
        setNodeVersion(SAMPLE_NODE_VERSION);
        setTab("report");
        setError(null);
      }}
      onClear={handleClear}
      onShareState={
        totalShareLength <= SHARE_HASH_LIMIT
          ? async () => encodeStateToHash({ repoBundle, nodeVersion, tab })
          : undefined
      }
    >
      <div className="ph-no-capture flex min-w-0 flex-col gap-3" data-ph-no-capture>
        <div className="flex min-h-6 items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="f3-repo-bundle" className="font-medium text-ink">
            repository bundle
          </label>
          <span className="font-mono text-[10px] tabular-nums">
            {repoBundle.length.toLocaleString("en-US")} / {MAX_BUNDLE_CHARS.toLocaleString("en-US")}{" "}
            chars
          </span>
        </div>

        <textarea
          id="f3-repo-bundle"
          value={repoBundle}
          maxLength={MAX_BUNDLE_CHARS}
          onChange={(event) => {
            setRepoBundle(event.target.value);
            setError(null);
          }}
          spellCheck={false}
          rows={22}
          placeholder={
            '=== package.json ===\n{ ... }\n=== tsconfig.json ===\n{ ... }\n=== .nvmrc ===\n22.19.0\n=== .github/workflows/ci.yml ===\n...\n=== src/s3.ts ===\nimport { S3Client } from "@aws-sdk/client-s3";\n...'
          }
          className={areaClass}
          data-ph-no-capture
        />

        <label className="flex min-w-0 flex-col gap-1">
          <span className={labelClass}>runtime Node version override (optional)</span>
          <input
            id="f3-node-version"
            value={nodeVersion}
            maxLength={64}
            onChange={(event) => {
              setNodeVersion(event.target.value);
              setError(null);
            }}
            spellCheck={false}
            autoComplete="off"
            placeholder="22.19.0 or >=22.19.0"
            className={fieldClass}
            data-ph-no-capture
          />
        </label>

        <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-ink-muted">
          <Info size={12} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />
          <span className="min-w-0">
            File headers: <code className="font-mono text-[10px]">=== package.json ===</code>,{" "}
            <code className="font-mono text-[10px]">--- file: src/s3.ts ---</code>, or{" "}
            <code className="font-mono text-[10px]">{"// file: src/s3.ts"}</code>. Include
            package.json, tsconfig.json, .nvmrc or Dockerfile, workflow files, .env.example, and the
            module that creates the S3Client. Up to {MAX_BUNDLE_CHARS.toLocaleString("en-US")}{" "}
            characters and 200 files. Everything runs in this tab; no network calls.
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
              <li
                key={`${finding.code}-${finding.file ?? ""}-${finding.line ?? 0}-${finding.message}`}
                className="flex gap-1.5"
              >
                <AlertTriangle
                  size={12}
                  strokeWidth={1.75}
                  className={`mt-0.5 shrink-0 ${finding.severity === "error" ? "text-danger" : "text-accent"}`}
                />
                <span
                  className={`min-w-0 break-words ${finding.severity === "error" ? "text-danger" : ""}`}
                >
                  {finding.file ? (
                    <span className="font-mono text-[10px]">
                      {finding.file}
                      {finding.line ? `:${finding.line}` : ""}{" "}
                    </span>
                  ) : null}
                  {finding.message}
                </span>
              </li>
            ))}
            {issues.length > 8 && (
              <li className="pl-4 text-[10px] text-ink-muted">
                +{issues.length - 8} more in the Audit report tab.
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
          placeholder="The audit report, S3Client rewrite diff, and migration checklist appear here."
          className="ph-no-capture min-h-[360px] w-full min-w-0 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[460px]"
          data-ph-no-capture
        />

        <p className="text-[11px] leading-relaxed text-ink-muted">
          The diff tab previews only mechanical rewrites: @aws-sdk/client-s3 imports,{" "}
          <code className="font-mono text-[10px]">client.send(new XxxCommand(...))</code> to direct
          methods, and WHEN_REQUIRED checksum guards on S3-compatible clients. middlewareStack,
          requestHandler, lib-storage Upload, getSignedUrl, and stream bodies need the manual steps
          in the checklist. Nothing is written to disk.
        </p>
      </div>
    </ToolWorkspace>
  );
}
