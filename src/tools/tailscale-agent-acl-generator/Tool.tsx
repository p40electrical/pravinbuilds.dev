import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Code2,
  Info,
  ListChecks,
  ShieldCheck,
  Tags,
  XCircle,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  DEFAULT_AGENT_TAG,
  DEFAULT_TAG_OWNER,
  formatPolicyFailure,
  generateAgentPolicy,
  type PolicyResult,
  type PolicySyntax,
  type PolicyVerdict,
  type PolicyWarning,
  SAMPLE_AGENT_TAG,
  SAMPLE_RULES,
  SAMPLE_TAG_OWNERS,
  type WarningSeverity,
} from "./logic";
import { meta } from "./meta";

interface SharedState {
  agentTag?: string;
  tagOwners?: string;
  rules?: string;
  syntax?: PolicySyntax;
  includeTests?: boolean;
  includeComments?: boolean;
}

function verdictLabel(verdict: PolicyVerdict): string {
  if (verdict === "pass") return "Pass — no medium or high findings";
  if (verdict === "review") return "Review — warnings to check";
  return "Risk — broad access or ownership";
}

function verdictClasses(verdict: PolicyVerdict): string {
  if (verdict === "pass") return "border-success/30 bg-success/10 text-success";
  if (verdict === "review") return "border-accent/30 bg-accent/10 text-accent";
  return "border-danger/30 bg-danger/10 text-danger";
}

function verdictIcon(verdict: PolicyVerdict) {
  if (verdict === "pass") return <CheckCircle2 size={16} strokeWidth={1.75} />;
  if (verdict === "review") return <AlertTriangle size={16} strokeWidth={1.75} />;
  return <XCircle size={16} strokeWidth={1.75} />;
}

function severityClasses(severity: WarningSeverity): string {
  if (severity === "high") return "border-danger/30 bg-danger/10 text-danger";
  if (severity === "medium") return "border-accent/30 bg-accent/10 text-accent";
  return "border-border-default bg-subtle text-ink-muted";
}

function warningLabel(warning: PolicyWarning): string {
  if (warning.line === undefined) return warning.code;
  return `${warning.code} · line ${warning.line}`;
}

export default function Tool() {
  const [agentTag, setAgentTag] = useState(DEFAULT_AGENT_TAG);
  const [tagOwners, setTagOwners] = useState(DEFAULT_TAG_OWNER);
  const [rules, setRules] = useState("");
  const [syntax, setSyntax] = useState<PolicySyntax>("grants");
  const [includeTests, setIncludeTests] = useState(true);
  const [includeComments, setIncludeComments] = useState(true);
  const [manualError, setManualError] = useState<string | null>(null);

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      setRules(chained);
      return;
    }
    decodeStateFromHash<SharedState>().then((restored) => {
      if (!restored) return;
      if (typeof restored.agentTag === "string") setAgentTag(restored.agentTag);
      if (typeof restored.tagOwners === "string") setTagOwners(restored.tagOwners);
      if (typeof restored.rules === "string") setRules(restored.rules);
      if (restored.syntax === "grants" || restored.syntax === "acls") setSyntax(restored.syntax);
      if (typeof restored.includeTests === "boolean") setIncludeTests(restored.includeTests);
      if (typeof restored.includeComments === "boolean") {
        setIncludeComments(restored.includeComments);
      }
    });
  }, []);

  const idle = !agentTag.trim() && !tagOwners.trim() && !rules.trim();

  const result: PolicyResult | null = useMemo(() => {
    if (idle) return null;
    return generateAgentPolicy({
      agentTag,
      tagOwners,
      rules,
      syntax,
      includeTests,
      includeComments,
    });
  }, [idle, agentTag, tagOwners, rules, syntax, includeTests, includeComments]);

  const report = result?.ok ? result : null;
  const failure = result && !result.ok ? result : null;
  const error = manualError ?? (failure ? formatPolicyFailure(failure) : null);
  const outputText = report ? report.policyText : "";

  const updateRules = (value: string) => {
    setRules(value);
    if (manualError) setManualError(null);
  };

  const ruleLineCount = rules.split(/\r\n|\r|\n/).length;
  const ruleTokens = report?.summary;

  const warningRows = useMemo(() => {
    const counts = new Map<string, number>();
    return (report?.warnings ?? []).map((warning) => {
      const base = `${warning.code}-${warning.severity}-${warning.line ?? "global"}-${warning.message}`;
      const occurrence = counts.get(base) ?? 0;
      counts.set(base, occurrence + 1);
      return { key: `${base}-${occurrence}`, warning };
    });
  }, [report]);

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Generate policy"
      outputText={outputText}
      error={error}
      chainTargets={includeComments ? [] : meta.chainTargets}
      onRun={() => {
        if (!result) {
          setManualError("Enter an agent tag such as tag:ai-agent to generate a policy.");
          return;
        }
        setManualError(result.ok ? null : formatPolicyFailure(result));
      }}
      onLoadExample={() => {
        setAgentTag(SAMPLE_AGENT_TAG);
        setTagOwners(SAMPLE_TAG_OWNERS);
        setRules(SAMPLE_RULES);
        setSyntax("grants");
        setIncludeTests(true);
        setIncludeComments(true);
        setManualError(null);
      }}
      onClear={() => {
        setAgentTag("");
        setTagOwners("");
        setRules("");
        setSyntax("grants");
        setIncludeTests(true);
        setIncludeComments(true);
        setManualError(null);
      }}
      onShareState={async () =>
        encodeStateToHash({ agentTag, tagOwners, rules, syntax, includeTests, includeComments })
      }
    >
      <div className="ph-no-capture flex min-w-0 flex-col gap-3" data-ph-no-capture>
        <div className="flex min-w-0 flex-col gap-1.5">
          <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
            <label
              htmlFor="agent-tag"
              className="inline-flex items-center gap-1.5 font-medium text-ink"
            >
              <Tags size={13} strokeWidth={1.75} className="text-accent" />
              Agent tag
            </label>
            <span className="font-mono text-[10px]">tag:lowercase-name</span>
          </div>
          <input
            id="agent-tag"
            type="text"
            value={agentTag}
            onChange={(event) => {
              setAgentTag(event.target.value);
              if (manualError) setManualError(null);
            }}
            spellCheck={false}
            autoComplete="off"
            placeholder="tag:ai-agent"
            className="ph-no-capture h-9 w-full rounded-md border border-border-default bg-canvas px-2.5 font-mono text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            data-ph-no-capture
          />
          <span className="text-[11px] leading-relaxed text-ink-muted">
            The device's identity in Tailscale. Auth keys and OAuth clients carrying this tag
            authenticate as the tag, not as your user account.
          </span>
        </div>

        <div className="flex min-w-0 flex-col gap-1.5">
          <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
            <label
              htmlFor="tag-owners"
              className="inline-flex items-center gap-1.5 font-medium text-ink"
            >
              <ShieldCheck size={13} strokeWidth={1.75} className="text-accent" />
              Who can assign this tag
            </label>
            <span className="font-mono text-[10px]">comma or newline separated</span>
          </div>
          <input
            id="tag-owners"
            type="text"
            value={tagOwners}
            onChange={(event) => {
              setTagOwners(event.target.value);
              if (manualError) setManualError(null);
            }}
            spellCheck={false}
            autoComplete="off"
            placeholder="autogroup:admin"
            className="ph-no-capture h-9 w-full rounded-md border border-border-default bg-canvas px-2.5 font-mono text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            data-ph-no-capture
          />
          <span className="text-[11px] leading-relaxed text-ink-muted">
            Tag owners: emails, group:name, tag:name, or autogroups such as autogroup:admin. Leave
            empty to default to autogroup:admin.
          </span>
        </div>

        <div className="flex min-w-0 flex-col gap-1.5">
          <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
            <label
              htmlFor="rules-input"
              className="inline-flex items-center gap-1.5 font-medium text-ink"
            >
              <ListChecks size={13} strokeWidth={1.75} className="text-accent" />
              Permission rules
            </label>
            <span className="font-mono text-[11px] tabular-nums">
              {rules ? `${ruleLineCount} lines · ${rules.length} chars` : "<destination> <ports>"}
            </span>
          </div>
          <textarea
            id="rules-input"
            value={rules}
            onChange={(event) => updateRules(event.target.value)}
            spellCheck={false}
            placeholder={
              "One rule per line: <destination> <ports>\n\ntag:postgres tcp:5432\ntag:staging-api 443,udp:53\n# tag:metrics tcp:9090"
            }
            className="ph-no-capture min-h-[220px] w-full resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[13px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[250px]"
            data-ph-no-capture
          />
          <span className="text-[11px] leading-relaxed text-ink-muted">
            Destinations: tag:name, host alias, IPv4/IPv6, CIDR, group:name, svc:name,
            autogroup:name, email, or *. Ports: 5432, 8000-8010, tcp:443, udp:53, or *. Lines
            starting with # are ignored.
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-1.5">
            <span className="text-xs font-medium text-ink">Policy syntax</span>
            <fieldset className="m-0 min-w-0 border-0 p-0">
              <legend className="sr-only">Policy syntax</legend>
              <div className="grid grid-cols-2 gap-1 rounded-md border border-border-default bg-subtle p-1">
                <button
                  type="button"
                  aria-pressed={syntax === "grants"}
                  onClick={() => {
                    setSyntax("grants");
                    if (manualError) setManualError(null);
                  }}
                  className={`h-8 rounded px-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                    syntax === "grants" ? "bg-surface text-ink" : "text-ink-muted hover:text-ink"
                  }`}
                >
                  Grants (recommended)
                </button>
                <button
                  type="button"
                  aria-pressed={syntax === "acls"}
                  onClick={() => {
                    setSyntax("acls");
                    if (manualError) setManualError(null);
                  }}
                  className={`h-8 rounded px-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                    syntax === "acls" ? "bg-surface text-ink" : "text-ink-muted hover:text-ink"
                  }`}
                >
                  Classic ACLs
                </button>
              </div>
            </fieldset>
            <span className="text-[11px] leading-relaxed text-ink-muted">
              Grants are the current policy format; ACLs still work and use proto plus dst entries.
            </span>
          </div>

          <div className="flex min-w-0 flex-col gap-1.5">
            <span className="text-xs font-medium text-ink">Options</span>
            <div className="flex min-w-0 flex-col gap-1.5 rounded-md border border-border-default bg-subtle p-2">
              <label className="flex cursor-pointer items-start gap-2 text-[11px] leading-relaxed text-ink">
                <input
                  type="checkbox"
                  checked={includeTests}
                  onChange={(event) => {
                    setIncludeTests(event.target.checked);
                    if (manualError) setManualError(null);
                  }}
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                />
                <span>
                  <span className="font-medium">Generate tests</span>
                  <span className="block text-ink-muted">
                    Assert explicit ports and deny public test IP 192.0.2.3:443 when safe.
                  </span>
                </span>
              </label>
              <label className="flex cursor-pointer items-start gap-2 text-[11px] leading-relaxed text-ink">
                <input
                  type="checkbox"
                  checked={includeComments}
                  onChange={(event) => {
                    setIncludeComments(event.target.checked);
                    if (manualError) setManualError(null);
                  }}
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                />
                <span>
                  <span className="font-medium">Annotated HuJSON</span>
                  <span className="block text-ink-muted">
                    Comments, merge notes, and trailing commas. Turn off for strict JSON.
                  </span>
                </span>
              </label>
            </div>
          </div>
        </div>
      </div>

      <div className="ph-no-capture flex min-w-0 flex-col gap-3" data-ph-no-capture>
        {report ? (
          <>
            <div
              className={`flex items-center gap-2 rounded-md border px-3 py-2 text-xs font-medium ${verdictClasses(report.verdict)}`}
            >
              {verdictIcon(report.verdict)}
              <span className="min-w-0 break-words">{verdictLabel(report.verdict)}</span>
            </div>

            <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[
                { label: "Rules", value: ruleTokens?.ruleCount ?? 0 },
                { label: "Access entries", value: ruleTokens?.accessRuleCount ?? 0 },
                { label: "Tests", value: ruleTokens?.testCount ?? 0 },
                {
                  label: "Warnings",
                  value: (ruleTokens?.high ?? 0) + (ruleTokens?.medium ?? 0),
                },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="min-w-0 rounded-md border border-border-default bg-surface px-2.5 py-2"
                >
                  <dt className="truncate text-[10px] uppercase tracking-wide text-ink-muted">
                    {stat.label}
                  </dt>
                  <dd className="mt-0.5 font-mono text-lg tabular-nums text-ink">{stat.value}</dd>
                </div>
              ))}
            </dl>

            <div className="flex min-w-0 flex-col gap-1.5">
              <div className="flex min-h-5 flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted">
                <span className="inline-flex items-center gap-1.5 font-medium text-ink">
                  <Info size={12} strokeWidth={1.75} className="text-accent" />
                  Risk and merge notes
                </span>
                <span className="font-mono tabular-nums">
                  {report.summary.high} high · {report.summary.medium} medium ·{" "}
                  {report.summary.info} info
                </span>
              </div>
              {report.warnings.length === 0 ? (
                <p className="flex items-center gap-1.5 rounded-md border border-success/30 bg-success/10 px-3 py-2 text-[11px] text-success">
                  <CheckCircle2 size={13} strokeWidth={1.75} className="shrink-0" />
                  No risk findings for the supplied rules.
                </p>
              ) : (
                <ul className="flex max-h-[190px] flex-col gap-1.5 overflow-auto rounded-md border border-border-default bg-surface p-2">
                  {warningRows.map(({ key, warning }) => (
                    <li
                      key={key}
                      className="flex min-w-0 flex-col gap-1 rounded border border-border-default bg-subtle px-2.5 py-2"
                    >
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        <span
                          className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-[10px] uppercase ${severityClasses(warning.severity)}`}
                        >
                          {warning.severity}
                        </span>
                        <span className="min-w-0 break-all font-mono text-[10px] text-ink">
                          {warningLabel(warning)}
                        </span>
                      </div>
                      <p className="min-w-0 break-words text-[11px] leading-relaxed text-ink-muted">
                        {warning.message}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="flex items-start gap-1.5 rounded-md border border-border-default bg-surface px-3 py-2 text-[11px] leading-relaxed text-ink-muted">
              <AlertCircle size={13} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />
              <span className="min-w-0 break-words">
                Merge these sections into your existing tailnet policy file; do not overwrite rules
                other devices rely on. Apply{" "}
                <span className="font-mono text-ink">{report.agentTag}</span> through the auth key
                or OAuth client that joins the agent device.
              </span>
            </div>
          </>
        ) : (
          <div className="flex flex-col gap-1.5 rounded-md border border-border-default bg-subtle p-3 text-xs text-ink-muted">
            <p className="flex items-center gap-1.5 font-medium text-ink">
              <ShieldCheck size={14} strokeWidth={1.75} className="text-accent" />
              Waiting for an agent tag and rules
            </p>
            <p className="leading-relaxed">
              Enter the tag the agent should authenticate as, add one rule per line, or click Load
              Example. The generated policy, warnings, and tests appear here as you type.
            </p>
          </div>
        )}

        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <label
            htmlFor="tool-output"
            className="inline-flex items-center gap-1.5 text-[11px] font-medium text-ink"
          >
            <Code2 size={12} strokeWidth={1.75} className="text-accent" />
            Generated tailnet policy snippet
          </label>
          <textarea
            id="tool-output"
            readOnly
            value={outputText}
            spellCheck={false}
            placeholder="The generated tagOwners, grants or acls, and tests sections appear here..."
            className="ph-no-capture min-h-[260px] w-full flex-1 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[11px] leading-5 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            data-ph-no-capture
          />
        </div>
      </div>
    </ToolWorkspace>
  );
}
