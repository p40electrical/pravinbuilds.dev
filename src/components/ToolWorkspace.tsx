import {
  AlertCircle,
  ArrowRight,
  Check,
  Copy,
  Link2,
  Play,
  Server,
  ShieldCheck,
  Sparkles,
  Star,
  Trash2,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import {
  trackToolAction,
  trackToolChainStarted,
  trackToolError,
  trackToolExported,
  trackToolFavoriteToggled,
  trackToolOpened,
} from "@/lib/analytics";
import { getFavorites, recordRecentTool, toggleFavorite } from "@/lib/local-prefs";
import { hasChainedInput, sendToTool } from "@/lib/share-state";
import type { ToolExecution } from "@/lib/tools-loader";

interface ToolWorkspaceProps {
  slug: string;
  name: string;
  tagline: string;
  execution: ToolExecution;
  privacyNote: string;
  outputText: string;
  error?: string | null;
  primaryLabel?: string;
  chainTargets?: { slug: string; label: string }[];
  extraToolbar?: ReactNode;
  onRun: () => void;
  onLoadExample: () => void;
  onClear: () => void;
  onShareState?: () => Promise<string>;
  children: ReactNode;
}

export function ToolWorkspace({
  slug,
  name,
  tagline,
  execution,
  privacyNote,
  outputText,
  error,
  primaryLabel = "Run",
  chainTargets = [],
  extraToolbar,
  onRun,
  onLoadExample,
  onClear,
  onShareState,
  children,
}: ToolWorkspaceProps) {
  const [copied, setCopied] = useState(false);
  const [shared, setShared] = useState(false);
  const [isFavorite, setIsFavorite] = useState(false);
  const [runHint, setRunHint] = useState("Ctrl+↵");
  const prevErrorRef = useRef<string | null | undefined>(null);

  useEffect(() => {
    recordRecentTool(slug);
    setIsFavorite(getFavorites().includes(slug));
    if (/Mac|iPhone|iPad|iPod/i.test(navigator.userAgent)) {
      setRunHint("⌘↵");
    }
    const entrySource = window.location.pathname.startsWith("/embed/")
      ? "embed"
      : hasChainedInput(slug)
        ? "chain"
        : window.location.hash.startsWith("#s=")
          ? "shared_hash"
          : "direct";
    trackToolOpened(slug, { execution, entrySource });
  }, [execution, slug]);

  useEffect(() => {
    if (error && error !== prevErrorRef.current) {
      trackToolError(slug, "validation");
    }
    prevErrorRef.current = error;
  }, [error, slug]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
        e.preventDefault();
        onRun();
        trackToolAction(slug, "run", { trigger: "shortcut" });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onRun, slug]);

  const handleCopy = async () => {
    if (!outputText) return;
    await navigator.clipboard.writeText(outputText);
    setCopied(true);
    trackToolAction(slug, "copy");
    trackToolExported(slug, "copy");
    setTimeout(() => setCopied(false), 1500);
  };

  const handleShare = async () => {
    if (!onShareState) return;
    const url = await onShareState();
    await navigator.clipboard.writeText(url);
    setShared(true);
    trackToolAction(slug, "share");
    trackToolExported(slug, "share_hash");
    setTimeout(() => setShared(false), 1500);
  };

  return (
    <section className="overflow-hidden rounded-lg border border-border-default bg-surface">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border-default px-4 py-4 sm:px-6">
        <div className="w-full min-w-0 sm:w-auto sm:flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-[28px]">
              {name}
            </h1>
            <button
              type="button"
              aria-pressed={isFavorite}
              aria-label={isFavorite ? "Remove from favorites" : "Pin to favorites"}
              title={isFavorite ? "Pinned to favorites" : "Pin to favorites"}
              onClick={() => {
                const favorited = toggleFavorite(slug);
                setIsFavorite(favorited);
                trackToolFavoriteToggled(slug, favorited);
              }}
              className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-transparent text-ink-muted transition-colors hover:border-border-default hover:bg-subtle hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Star
                size={16}
                strokeWidth={1.75}
                className={isFavorite ? "fill-accent text-accent" : ""}
              />
            </button>
          </div>
          <p className="mt-1 text-sm text-ink-muted">{tagline}</p>
          <p className="mt-2 border-l-2 border-border-default pl-2 text-xs leading-relaxed text-ink-muted">
            <span className="font-medium text-ink">Privacy:</span> {privacyNote}
          </p>
        </div>

        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-border-default bg-subtle px-2.5 py-1 text-xs font-medium text-ink-muted">
          {execution === "local" ? (
            <ShieldCheck size={14} strokeWidth={1.75} className="text-accent" />
          ) : (
            <Server size={14} strokeWidth={1.75} className="text-accent" />
          )}
          {execution === "local" ? "Runs in your browser" : "Server-assisted"}
        </span>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-default bg-subtle px-4 py-3 sm:px-6">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              onRun();
              trackToolAction(slug, "run", { trigger: "button" });
            }}
            className="inline-flex h-8 items-center gap-1.5 rounded-md bg-accent px-3 text-xs font-medium text-white transition-colors hover:bg-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:text-sm"
          >
            <Play size={14} strokeWidth={1.75} />
            <span>{primaryLabel}</span>
            <kbd className="hidden rounded bg-black/15 px-1.5 py-0.5 font-mono text-[10px] text-white/90 sm:inline">
              {runHint}
            </kbd>
          </button>

          <button
            type="button"
            onClick={() => {
              onLoadExample();
              trackToolAction(slug, "example");
            }}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border-default bg-surface px-2.5 text-xs font-medium text-ink transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <Sparkles size={14} strokeWidth={1.75} />
            Load Example
          </button>

          <button
            type="button"
            disabled={!outputText}
            onClick={handleCopy}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border-default bg-surface px-2.5 text-xs font-medium text-ink transition-colors hover:border-accent disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {copied ? (
              <Check size={14} strokeWidth={1.75} className="text-success" />
            ) : (
              <Copy size={14} strokeWidth={1.75} />
            )}
            {copied ? "Copied" : "Copy"}
          </button>

          {onShareState && (
            <button
              type="button"
              onClick={handleShare}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border-default bg-surface px-2.5 text-xs font-medium text-ink transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              {shared ? (
                <Check size={14} strokeWidth={1.75} className="text-success" />
              ) : (
                <Link2 size={14} strokeWidth={1.75} />
              )}
              {shared ? "Link Copied" : "Share"}
            </button>
          )}

          {chainTargets.length > 0 && outputText && (
            <div className="inline-flex items-center gap-1.5">
              {chainTargets.map((target) => (
                <button
                  key={target.slug}
                  type="button"
                  onClick={() => {
                    trackToolChainStarted(slug, target.slug);
                    sendToTool(target.slug, outputText);
                  }}
                  className="inline-flex h-8 items-center gap-1 rounded-md border border-border-default bg-surface px-2.5 text-xs font-medium text-ink transition-colors hover:border-accent"
                >
                  Send to {target.label}
                  <ArrowRight size={14} strokeWidth={1.75} />
                </button>
              ))}
            </div>
          )}

          {extraToolbar}
        </div>

        <button
          type="button"
          onClick={() => {
            onClear();
            trackToolAction(slug, "clear", { hasOutput: Boolean(outputText) });
          }}
          className="inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-ink-muted transition-colors hover:bg-surface hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <Trash2 size={14} strokeWidth={1.75} />
          Clear
        </button>
      </div>

      <div className="p-4 sm:p-6">
        {error && (
          <div
            role="alert"
            data-ph-no-capture
            className="ph-no-capture mb-4 flex items-start gap-2 rounded-md border border-danger/30 bg-danger/10 px-3 py-2.5 font-mono text-xs text-danger"
          >
            <AlertCircle size={15} strokeWidth={1.75} className="mt-0.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">{children}</div>
      </div>
    </section>
  );
}
