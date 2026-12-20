import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  FileCode2,
  Info,
  Keyboard,
  KeyRound,
  Layers,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  analyzeKeyboardEvent,
  auditShortcuts,
  type Finding,
  type FindingSeverity,
  formatLiveEventReport,
  type KeyEventSnapshot,
  LAYOUTS,
  MAX_SHORTCUTS_CHARS,
  type PlatformOption,
  SAMPLE_EVENT_LABEL,
  SAMPLE_KEY_EVENT,
  SAMPLE_SHORTCUTS,
} from "./logic";
import { meta } from "./meta";

const SHARE_HASH_LIMIT = 12_000;

interface SharedState {
  shortcuts?: string;
  platform?: PlatformOption;
}

interface CapturedEvent {
  snapshot: KeyEventSnapshot;
  label: string;
}

function severityCardClasses(severity: FindingSeverity): string {
  if (severity === "error") return "border-danger/30 bg-danger/10";
  if (severity === "warning") return "border-border-default bg-subtle";
  return "border-border-default bg-subtle";
}

function SeverityIcon({ severity }: { severity: FindingSeverity }) {
  if (severity === "error") {
    return <XCircle size={15} strokeWidth={1.75} className="mt-0.5 shrink-0 text-danger" />;
  }
  if (severity === "warning") {
    return <AlertTriangle size={15} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />;
  }
  return <Info size={15} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />;
}

function findingLabel(finding: Finding): string {
  return finding.column ? `L${finding.line}:${finding.column}` : `L${finding.line}`;
}

function platformLabel(platform: PlatformOption): string {
  if (platform === "mac") return "macOS";
  if (platform === "windows-linux") return "Windows/Linux";
  return "macOS + Windows/Linux";
}

function snapshotFromEvent(
  event: ReactKeyboardEvent<HTMLButtonElement>,
  composingFromRef: boolean,
): KeyEventSnapshot {
  const native = event.nativeEvent;
  return {
    key: event.key,
    code: event.code,
    keyCode: native.keyCode,
    which: event.which,
    ctrlKey: event.ctrlKey,
    altKey: event.altKey,
    shiftKey: event.shiftKey,
    metaKey: event.metaKey,
    isComposing: native.isComposing || composingFromRef,
    repeat: event.repeat,
    location: event.location,
  };
}

export default function Tool() {
  const [shortcutsText, setShortcutsText] = useState("");
  const [platform, setPlatform] = useState<PlatformOption>("both");
  const [captured, setCaptured] = useState<CapturedEvent | null>(null);
  const [recorderFocused, setRecorderFocused] = useState(false);
  const [copiedAria, setCopiedAria] = useState(false);
  const [copiedTanstack, setCopiedTanstack] = useState(false);
  const composingRef = useRef(false);

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      setShortcutsText(chained.slice(0, MAX_SHORTCUTS_CHARS));
      return;
    }
    decodeStateFromHash<SharedState>().then((restored) => {
      if (!restored) return;
      if (typeof restored.shortcuts === "string") {
        setShortcutsText(restored.shortcuts.slice(0, MAX_SHORTCUTS_CHARS));
      }
      if (
        restored.platform === "mac" ||
        restored.platform === "windows-linux" ||
        restored.platform === "both"
      ) {
        setPlatform(restored.platform);
      }
    });
  }, []);

  const audit = useMemo(() => auditShortcuts(shortcutsText, platform), [shortcutsText, platform]);
  const liveAnalysis = useMemo(
    () => (captured ? analyzeKeyboardEvent(captured.snapshot) : null),
    [captured],
  );
  const hasInput = shortcutsText.trim().length > 0 || captured !== null;

  const outputText = useMemo(() => {
    if (!hasInput) return "";
    const parts = [audit.report];
    if (captured && liveAnalysis) {
      parts.push(formatLiveEventReport(captured.snapshot, liveAnalysis, captured.label));
    }
    return parts.join("\n\n");
  }, [audit.report, captured, hasInput, liveAnalysis]);

  const firstError = audit.errors[0] ?? null;
  const firstErrorFinding = audit.findings.find((finding) => finding.severity === "error") ?? null;
  const inlineError = firstError
    ? `Line ${firstError.line}, column ${firstError.column}: ${firstError.message}`
    : firstErrorFinding
      ? `Line ${firstErrorFinding.line}: ${firstErrorFinding.title}`
      : null;

  const handleRecorderKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "Tab") return;
    event.preventDefault();
    setCaptured({
      snapshot: snapshotFromEvent(event, composingRef.current),
      label: "Live keydown from this browser",
    });
  };

  const appendShortcut = (shortcut: string) => {
    if (!shortcut || shortcut === "—") return;
    const line = `${shortcut}: Captured shortcut`;
    setShortcutsText((previous) => {
      const base = previous.trimEnd();
      return base ? `${base}\n${line}` : line;
    });
  };

  const handleCopy = useCallback(async (text: string, setter: (value: boolean) => void) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setter(true);
      setTimeout(() => setter(false), 1500);
    } catch {
      setter(false);
    }
  }, []);

  const sharePayload: SharedState = { shortcuts: shortcutsText, platform };
  const canShare = JSON.stringify(sharePayload).length <= SHARE_HASH_LIMIT;

  const verdictTone = !hasInput
    ? "border-border-default bg-subtle text-ink-muted"
    : audit.counts.errors > 0
      ? "border-danger/30 bg-danger/10 text-danger"
      : audit.counts.warnings > 0
        ? "border-border-default bg-subtle text-ink"
        : "border-success/30 bg-success/10 text-success";

  const verdictTitle = !hasInput
    ? "Waiting for shortcuts"
    : audit.counts.errors > 0
      ? "Needs fixes"
      : audit.counts.warnings > 0
        ? "Review warnings"
        : "Pass";

  const verdictMessage = !hasInput
    ? "Press a shortcut in the key recorder or paste a shortcut list, then click Load Example to see a full audit."
    : `${audit.counts.entries} shortcut${audit.counts.entries === 1 ? "" : "s"} parsed across ${LAYOUTS.length} layouts: ${audit.counts.errors} errors, ${audit.counts.warnings} warnings, ${audit.counts.info} info.`;

  const handleClear = () => {
    setShortcutsText("");
    setPlatform("both");
    setCaptured(null);
    setCopiedAria(false);
    setCopiedTanstack(false);
  };

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Focus audit report"
      outputText={outputText}
      error={inlineError}
      onRun={() => {
        document.getElementById("tool-output")?.focus();
      }}
      onLoadExample={() => {
        setShortcutsText(SAMPLE_SHORTCUTS);
        setPlatform("both");
        setCaptured({ snapshot: SAMPLE_KEY_EVENT, label: SAMPLE_EVENT_LABEL });
      }}
      onClear={handleClear}
      onShareState={canShare ? async () => encodeStateToHash(sharePayload) : undefined}
      extraToolbar={
        <label className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border-default bg-surface px-2.5 text-xs text-ink">
          <span className="text-ink-muted">Platforms</span>
          <select
            aria-label="Target platforms for aria-keyshortcuts and reserved shortcut checks"
            value={platform}
            onChange={(event) => setPlatform(event.target.value as PlatformOption)}
            className="rounded bg-transparent text-xs text-ink focus-visible:outline-none"
          >
            <option value="both">macOS + Windows/Linux</option>
            <option value="mac">macOS</option>
            <option value="windows-linux">Windows/Linux</option>
          </select>
        </label>
      }
    >
      <div className="flex min-w-0 flex-col gap-4">
        <div
          className="ph-no-capture flex min-w-0 flex-col gap-2 rounded-md border border-border-default bg-surface p-3"
          data-ph-no-capture
        >
          <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs">
            <span className="flex items-center gap-1.5 font-medium text-ink">
              <Keyboard size={14} strokeWidth={1.75} className="text-accent" />
              Live keydown inspector
            </span>
            <span className="font-mono text-[11px] text-ink-muted">event.key + event.code</span>
          </div>

          <button
            type="button"
            aria-label="Keyboard event recorder. Focus here and press a shortcut to inspect it."
            onKeyDown={handleRecorderKeyDown}
            onFocus={() => setRecorderFocused(true)}
            onBlur={() => setRecorderFocused(false)}
            onCompositionStart={() => {
              composingRef.current = true;
            }}
            onCompositionEnd={() => {
              composingRef.current = false;
            }}
            className={`flex min-h-[64px] w-full min-w-0 cursor-text flex-col justify-center gap-1 rounded-md border bg-canvas px-3 py-2 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent ${
              recorderFocused ? "border-accent" : "border-border-default"
            }`}
          >
            <span className="flex items-center gap-2 text-xs font-medium text-ink">
              <KeyRound size={14} strokeWidth={1.75} className="shrink-0 text-accent" />
              {recorderFocused
                ? "Listening: press any key or shortcut"
                : "Click or tab here, then press a shortcut"}
            </span>
            <span className="break-words text-[11px] leading-relaxed text-ink-muted">
              Tab moves focus out. Other keys are captured without leaving the page. Test a Korean
              or Japanese IME composition to see keyCode 229 and isComposing.
            </span>
          </button>

          {captured && liveAnalysis && (
            <div className="flex min-w-0 flex-col gap-2 rounded-md border border-border-default bg-subtle p-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-ink">{captured.label}</span>
                <button
                  type="button"
                  onClick={() => setCaptured(null)}
                  className="inline-flex h-7 items-center rounded border border-border-default bg-surface px-2 text-[11px] font-medium text-ink transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  Clear capture
                </button>
              </div>

              <dl className="grid grid-cols-2 gap-x-3 gap-y-1 font-mono text-[11px] tabular-nums">
                <div className="min-w-0">
                  <dt className="text-ink-muted">key</dt>
                  <dd className="break-all text-ink">{JSON.stringify(captured.snapshot.key)}</dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-ink-muted">code</dt>
                  <dd className="break-all text-ink">{captured.snapshot.code}</dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-ink-muted">keyCode</dt>
                  <dd className="text-ink">
                    {captured.snapshot.keyCode}
                    {liveAnalysis.isImeComposing ? " · IME" : ""}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-ink-muted">modifiers</dt>
                  <dd className="break-words text-ink">
                    {liveAnalysis.modifiers.length > 0 ? liveAnalysis.modifiers.join("+") : "none"}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-ink-muted">isComposing</dt>
                  <dd className="text-ink">{String(captured.snapshot.isComposing)}</dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-ink-muted">repeat</dt>
                  <dd className="text-ink">{captured.snapshot.repeat ? "true" : "false"}</dd>
                </div>
              </dl>

              <div className="flex min-w-0 flex-col gap-1">
                <span className="text-[10px] uppercase tracking-wide text-ink-muted">
                  Layout readings for {captured.snapshot.code}
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {liveAnalysis.layouts.map((reading) => (
                    <span
                      key={reading.layoutId}
                      title={reading.label}
                      className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px] ${
                        reading.matchesKey
                          ? "border-success/30 bg-success/10 text-success"
                          : "border-border-default bg-surface text-ink-muted"
                      }`}
                    >
                      {reading.short} {reading.output}
                    </span>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-x-2 gap-y-1 font-mono text-[11px] sm:grid-cols-2">
                <span className="break-all text-ink">
                  logical: {liveAnalysis.suggestedShortcut}
                </span>
                <span className="break-all text-ink">
                  physical: {liveAnalysis.suggestedPhysicalShortcut}
                </span>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={liveAnalysis.suggestedShortcut === "—"}
                  onClick={() => appendShortcut(liveAnalysis.suggestedShortcut)}
                  className="inline-flex h-7 items-center rounded border border-border-default bg-surface px-2 text-[11px] font-medium text-ink transition-colors hover:border-accent disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  Add logical shortcut
                </button>
                <button
                  type="button"
                  disabled={liveAnalysis.suggestedPhysicalShortcut === "—"}
                  onClick={() => appendShortcut(liveAnalysis.suggestedPhysicalShortcut)}
                  className="inline-flex h-7 items-center rounded border border-border-default bg-surface px-2 text-[11px] font-medium text-ink transition-colors hover:border-accent disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  Add physical shortcut
                </button>
              </div>

              {liveAnalysis.warnings.length > 0 && (
                <ul className="flex flex-col gap-1.5">
                  {liveAnalysis.warnings.map((warning) => (
                    <li
                      key={`${warning.kind}-${warning.message}`}
                      className="flex items-start gap-1.5 text-[11px] leading-relaxed text-ink"
                    >
                      {warning.severity === "warning" ? (
                        <AlertTriangle
                          size={12}
                          strokeWidth={1.75}
                          className="mt-0.5 shrink-0 text-accent"
                        />
                      ) : (
                        <Info
                          size={12}
                          strokeWidth={1.75}
                          className="mt-0.5 shrink-0 text-accent"
                        />
                      )}
                      <span className="break-words">{warning.message}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
            <label htmlFor="shortcut-ime-input" className="font-medium text-ink">
              Shortcuts to audit (one per line)
            </label>
            <span className="font-mono text-[11px] tabular-nums">
              {audit.counts.entries} parsed · {audit.counts.parseErrors} errors
            </span>
          </div>
          <textarea
            id="shortcut-ime-input"
            value={shortcutsText}
            onChange={(event) => setShortcutsText(event.target.value)}
            spellCheck={false}
            autoComplete="off"
            placeholder={
              "Mod+K: Open command palette\n?: Show keyboard help\n[KeyZ]: Toggle focus mode"
            }
            className="ph-no-capture min-h-[200px] w-full min-w-0 resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[240px]"
            data-ph-no-capture
          />
          <p className="text-[11px] leading-relaxed text-ink-muted">
            Format: <span className="font-mono">Shortcut: Action</span>. Use logical keys (K, ?,
            Enter), physical tokens ([KeyZ], [Digit1]), and modifiers Mod, Ctrl, Alt, Shift, Meta,
            or AltGr. Lines starting with # are comments. Parser errors report line and column.
          </p>
        </div>

        <div className="flex min-w-0 flex-col gap-2 rounded-md border border-border-default bg-surface p-3">
          <span className="flex items-center gap-1.5 text-xs font-medium text-ink">
            <Layers size={14} strokeWidth={1.75} className="text-accent" />
            Audited layouts ({platformLabel(platform)})
          </span>
          <div className="flex flex-wrap gap-1.5">
            {LAYOUTS.map((layout) => (
              <span
                key={layout.id}
                title={layout.note}
                className="inline-flex items-center rounded border border-border-default bg-subtle px-1.5 py-0.5 font-mono text-[10px] text-ink-muted"
              >
                {layout.short}
              </span>
            ))}
          </div>
          <p className="text-[11px] leading-relaxed text-ink-muted">
            Logical bindings follow the typed character (event.key). Physical bindings follow
            event.code and stay on the same key position while the typed character changes. The
            generator follows TanStack Hotkeys v1 rules: Mod+Meta is rejected, Shift+symbol is
            rewritten to the typed character, and physical codes use [KeyW] brackets.
          </p>
        </div>
      </div>

      <div className="flex min-w-0 flex-col gap-3">
        <div
          className={`flex min-w-0 items-start gap-2 rounded-md border px-3 py-2.5 ${verdictTone}`}
        >
          {!hasInput ? (
            <Info size={16} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />
          ) : audit.counts.errors > 0 ? (
            <ShieldAlert size={16} strokeWidth={1.75} className="mt-0.5 shrink-0" />
          ) : audit.counts.warnings > 0 ? (
            <AlertTriangle size={16} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />
          ) : (
            <CheckCircle2 size={16} strokeWidth={1.75} className="mt-0.5 shrink-0" />
          )}
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold">{verdictTitle}</p>
            <p className="mt-0.5 break-words text-[11px] leading-relaxed">{verdictMessage}</p>
          </div>
        </div>

        {hasInput && (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              { label: "Parsed", value: audit.counts.entries },
              { label: "Errors", value: audit.counts.errors },
              { label: "Warnings", value: audit.counts.warnings },
              { label: "Info", value: audit.counts.info },
            ].map((stat) => (
              <div
                key={stat.label}
                className="min-w-0 rounded border border-border-default bg-subtle px-2.5 py-1.5"
              >
                <p className="text-[10px] uppercase tracking-wide text-ink-muted">{stat.label}</p>
                <p className="font-mono text-base tabular-nums text-ink">{stat.value}</p>
              </div>
            ))}
          </div>
        )}

        {audit.findings.length > 0 && (
          <div className="flex min-w-0 flex-col gap-2">
            <div className="flex min-h-6 items-center justify-between gap-2 text-xs text-ink-muted">
              <span className="font-medium text-ink">Findings</span>
              <span className="font-mono text-[11px] tabular-nums">{audit.findings.length}</span>
            </div>
            <ul
              className="ph-no-capture flex max-h-[420px] min-w-0 flex-col gap-2 overflow-y-auto pr-1"
              data-ph-no-capture
            >
              {audit.findings.map((finding) => (
                <li
                  key={`${finding.line}-${finding.kind}-${finding.column ?? 0}-${finding.title}`}
                  className={`flex min-w-0 items-start gap-2 rounded-md border px-2.5 py-2 ${severityCardClasses(finding.severity)}`}
                >
                  <SeverityIcon severity={finding.severity} />
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-medium text-ink">
                      <span className="rounded border border-border-default bg-surface px-1 font-mono text-[10px] font-normal text-ink-muted">
                        {findingLabel(finding)}
                      </span>
                      <span className="break-words">{finding.title}</span>
                    </p>
                    <p className="mt-1 break-words text-[11px] leading-relaxed text-ink-muted">
                      {finding.detail}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}

        {audit.layoutRows.length > 0 && (
          <div className="flex min-w-0 flex-col gap-2">
            <div className="flex min-h-6 items-center justify-between gap-2 text-xs text-ink-muted">
              <span className="font-medium text-ink">Layout matrix</span>
              <span className="font-mono text-[11px]">physical key → typed char</span>
            </div>
            <div className="min-w-0 overflow-x-auto rounded-md border border-border-default">
              <table className="w-full min-w-[720px] border-collapse text-left text-[11px]">
                <thead className="bg-subtle text-ink-muted">
                  <tr>
                    <th
                      scope="col"
                      className="sticky left-0 z-10 bg-subtle px-2.5 py-1.5 font-medium"
                    >
                      Shortcut
                    </th>
                    {LAYOUTS.map((layout) => (
                      <th key={layout.id} scope="col" className="px-2.5 py-1.5 font-medium">
                        {layout.short}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {audit.layoutRows.map((row) => (
                    <tr
                      key={`${row.line}-${row.shortcut}`}
                      className="border-t border-border-default align-top"
                    >
                      <th
                        scope="row"
                        className="sticky left-0 z-10 bg-surface px-2.5 py-1.5 font-mono font-normal text-ink"
                      >
                        <span className="block break-all">{row.shortcut}</span>
                        {row.action && (
                          <span className="mt-0.5 block break-words font-sans text-[10px] text-ink-muted">
                            {row.action}
                          </span>
                        )}
                      </th>
                      {row.cells.map((cell) => (
                        <td
                          key={cell.layoutId}
                          title={cell.label}
                          className={`whitespace-nowrap px-2.5 py-1.5 font-mono ${
                            !cell.reachable
                              ? "text-ink-muted"
                              : cell.differsFromBaseline
                                ? "text-accent"
                                : "text-ink"
                          }`}
                        >
                          {cell.text}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-[11px] leading-relaxed text-ink-muted">
              Accent cells differ from US QWERTY. A dash means a logical character cannot be typed
              on that layout with event.key; use a physical token or a layout-specific fallback.
            </p>
          </div>
        )}

        {hasInput && (
          <div
            className="ph-no-capture flex min-w-0 flex-col gap-2 rounded-md border border-border-default bg-surface p-3"
            data-ph-no-capture
          >
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-xs font-medium text-ink">
                <FileCode2 size={14} strokeWidth={1.75} className="text-accent" />
                aria-keyshortcuts markup
              </span>
              <button
                type="button"
                disabled={!audit.ariaCombined}
                onClick={() => handleCopy(audit.ariaCombined, setCopiedAria)}
                className="inline-flex h-7 shrink-0 items-center gap-1 rounded border border-border-default bg-canvas px-2 text-[11px] font-medium text-ink transition-colors hover:border-accent disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                {copiedAria ? (
                  <Check size={12} strokeWidth={1.75} className="text-success" />
                ) : (
                  <Copy size={12} strokeWidth={1.75} />
                )}
                {copiedAria ? "Copied" : "Copy aria"}
              </button>
            </div>
            <pre className="max-h-64 min-w-0 overflow-auto whitespace-pre-wrap break-all rounded border border-border-default bg-subtle p-2.5 font-mono text-[11px] leading-5 text-ink">
              {audit.ariaCombined}
            </pre>
          </div>
        )}

        {hasInput && (
          <div
            className="ph-no-capture flex min-w-0 flex-col gap-2 rounded-md border border-border-default bg-surface p-3"
            data-ph-no-capture
          >
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-xs font-medium text-ink">
                <Clock size={14} strokeWidth={1.75} className="text-accent" />
                TanStack Hotkeys v1 snippet (React)
              </span>
              <button
                type="button"
                disabled={!audit.tanstackSnippet}
                onClick={() => handleCopy(audit.tanstackSnippet, setCopiedTanstack)}
                className="inline-flex h-7 shrink-0 items-center gap-1 rounded border border-border-default bg-canvas px-2 text-[11px] font-medium text-ink transition-colors hover:border-accent disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                {copiedTanstack ? (
                  <Check size={12} strokeWidth={1.75} className="text-success" />
                ) : (
                  <Copy size={12} strokeWidth={1.75} />
                )}
                {copiedTanstack ? "Copied" : "Copy snippet"}
              </button>
            </div>
            <pre className="max-h-72 min-w-0 overflow-auto whitespace-pre-wrap break-all rounded border border-border-default bg-subtle p-2.5 font-mono text-[11px] leading-5 text-ink">
              {audit.tanstackSnippet}
            </pre>
          </div>
        )}

        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tool-output" className="font-medium text-ink">
            Audit report
          </label>
          <span className="font-mono text-[10px]">aria + TanStack + live event</span>
        </div>
        <textarea
          id="tool-output"
          readOnly
          value={outputText}
          spellCheck={false}
          placeholder="Press a key in the recorder or load the example to see the verdict, findings, layout matrix, aria-keyshortcuts markup, and TanStack Hotkeys v1 snippet."
          className="ph-no-capture min-h-[320px] w-full min-w-0 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          data-ph-no-capture
        />
      </div>
    </ToolWorkspace>
  );
}
