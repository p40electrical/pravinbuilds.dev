import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Code2,
  FileCog,
  Info,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  DEFAULT_OPTIONS,
  generateSystemdUnit,
  RESTART_POLICIES,
  SAMPLE_COMMAND,
  SAMPLE_OPTIONS,
  SERVICE_TYPES,
  type UnitOptions,
  type UnitResult,
  type WarningSeverity,
} from "./logic";
import { meta } from "./meta";

const SHARE_HASH_LIMIT = 12_000;

interface SharedState {
  command?: string;
  options?: Partial<UnitOptions>;
}

function severityClasses(severity: WarningSeverity): string {
  if (severity === "high") return "border-danger/30 bg-danger/10 text-danger";
  if (severity === "medium") return "border-accent/30 bg-accent/10 text-accent";
  return "border-border-default bg-subtle text-ink-muted";
}

export default function Tool() {
  const [command, setCommand] = useState("");
  const [options, setOptions] = useState<UnitOptions>(DEFAULT_OPTIONS);

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      setCommand(chained);
      return;
    }
    decodeStateFromHash<SharedState>().then((restored) => {
      if (!restored) return;
      if (typeof restored.command === "string") setCommand(restored.command);
      if (restored.options) {
        setOptions((previous) => ({ ...previous, ...restored.options }));
      }
    });
  }, []);

  const idle = !command.trim();

  const result: UnitResult | null = useMemo(() => {
    if (idle) return null;
    return generateSystemdUnit(command, options);
  }, [idle, command, options]);

  const report = result?.ok ? result : null;
  const failure = result && !result.ok ? result : null;

  const error = failure
    ? `${failure.line !== undefined ? `Line ${failure.line}${failure.column !== undefined ? `, Col ${failure.column}` : ""}: ` : ""}${failure.error}`
    : null;
  const outputText = report ? report.data : "";

  const updateOptions = useCallback((patch: Partial<UnitOptions>) => {
    setOptions((previous) => ({ ...previous, ...patch }));
  }, []);

  const warningRows = useMemo(() => {
    const counts = new Map<string, number>();
    return (report?.warnings ?? []).map((warning) => {
      const base = `${warning.code}-${warning.severity}-${warning.message}`;
      const occurrence = counts.get(base) ?? 0;
      counts.set(base, occurrence + 1);
      return { key: `${base}-${occurrence}`, warning };
    });
  }, [report]);

  const inputClass =
    "ph-no-capture h-9 w-full rounded-md border border-border-default bg-canvas px-2.5 font-mono text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
  const labelClass = "text-xs font-medium text-ink";

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Generate unit file"
      outputText={outputText}
      error={error}
      chainTargets={meta.chainTargets}
      onRun={() => {
        // The unit regenerates on every keystroke; the primary button and Ctrl+Enter only refocus.
        document.getElementById("tool-output")?.focus();
      }}
      onLoadExample={() => {
        setCommand(SAMPLE_COMMAND);
        setOptions({ ...DEFAULT_OPTIONS, ...SAMPLE_OPTIONS });
      }}
      onClear={() => {
        setCommand("");
        setOptions(DEFAULT_OPTIONS);
      }}
      onShareState={
        command.length <= SHARE_HASH_LIMIT
          ? async () => encodeStateToHash({ command, options })
          : undefined
      }
    >
      <div className="ph-no-capture flex min-w-0 flex-col gap-3" data-ph-no-capture>
        <div className="flex min-w-0 flex-col gap-1.5">
          <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
            <label htmlFor="command-input" className="font-medium text-ink">
              Command to run as a service
            </label>
            <span className="font-mono text-[11px] tabular-nums">
              {command ? `${command.split("\n").length} lines` : ""}
            </span>
          </div>
          <textarea
            id="command-input"
            value={command}
            onChange={(event) => setCommand(event.target.value)}
            spellCheck={false}
            placeholder={`NODE_ENV=production PORT=3000 \\\n  node /opt/inventory-api/server.js`}
            className="ph-no-capture min-h-[130px] w-full resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[13px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            data-ph-no-capture
          />
          <span className="text-[11px] leading-relaxed text-ink-muted">
            Leading <code className="font-mono">KEY=value</code>,{" "}
            <code className="font-mono">sudo</code>, and{" "}
            <code className="font-mono">cd /path &amp;&amp;</code> are moved into unit settings.
            Shell operators (<code className="font-mono">&amp;&amp;</code>,{" "}
            <code className="font-mono">|</code>, <code className="font-mono">&gt;</code>) are
            rejected because systemd does not run ExecStart through a shell.
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-1.5">
            <label htmlFor="service-name" className={labelClass}>
              Service name
            </label>
            <input
              id="service-name"
              type="text"
              value={options.serviceName}
              onChange={(event) => updateOptions({ serviceName: event.target.value })}
              spellCheck={false}
              autoComplete="off"
              placeholder="inventory-api"
              className={inputClass}
              data-ph-no-capture
            />
            <span className="text-[11px] text-ink-muted">
              Written to /etc/systemd/system/&lt;name&gt;.service
            </span>
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <label htmlFor="service-description" className={labelClass}>
              Description
            </label>
            <input
              id="service-description"
              type="text"
              value={options.description}
              onChange={(event) => updateOptions({ description: event.target.value })}
              spellCheck={false}
              autoComplete="off"
              placeholder="Inventory API backend"
              className={inputClass}
              data-ph-no-capture
            />
            <span className="text-[11px] text-ink-muted">Falls back to the service name</span>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-1.5">
            <label htmlFor="service-user" className={labelClass}>
              User
            </label>
            <input
              id="service-user"
              type="text"
              value={options.user}
              onChange={(event) => updateOptions({ user: event.target.value })}
              spellCheck={false}
              autoComplete="off"
              placeholder="inventory"
              className={inputClass}
              data-ph-no-capture
            />
            <span className="text-[11px] text-ink-muted">Empty means root, which is flagged</span>
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <label htmlFor="service-group" className={labelClass}>
              Group
            </label>
            <input
              id="service-group"
              type="text"
              value={options.group}
              onChange={(event) => updateOptions({ group: event.target.value })}
              spellCheck={false}
              autoComplete="off"
              placeholder="inventory"
              className={inputClass}
              data-ph-no-capture
            />
            <span className="text-[11px] text-ink-muted">
              Optional; omit to use the user's group
            </span>
          </div>
        </div>

        <div className="flex min-w-0 flex-col gap-1.5">
          <label htmlFor="working-directory" className={labelClass}>
            Working directory
          </label>
          <input
            id="working-directory"
            type="text"
            value={options.workingDirectory}
            onChange={(event) => updateOptions({ workingDirectory: event.target.value })}
            spellCheck={false}
            autoComplete="off"
            placeholder="/opt/inventory-api"
            className={inputClass}
            data-ph-no-capture
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="flex min-w-0 flex-col gap-1.5">
            <label htmlFor="service-type" className={labelClass}>
              Type
            </label>
            <select
              id="service-type"
              value={options.serviceType}
              onChange={(event) =>
                updateOptions({ serviceType: event.target.value as UnitOptions["serviceType"] })
              }
              className={inputClass}
              data-ph-no-capture
            >
              {SERVICE_TYPES.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <label htmlFor="restart-policy" className={labelClass}>
              Restart
            </label>
            <select
              id="restart-policy"
              value={options.restart}
              onChange={(event) =>
                updateOptions({ restart: event.target.value as UnitOptions["restart"] })
              }
              className={inputClass}
              data-ph-no-capture
            >
              {RESTART_POLICIES.map((policy) => (
                <option key={policy} value={policy}>
                  {policy}
                </option>
              ))}
            </select>
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <label htmlFor="restart-sec" className={labelClass}>
              RestartSec
            </label>
            <input
              id="restart-sec"
              type="text"
              value={options.restartSec}
              onChange={(event) => updateOptions({ restartSec: event.target.value })}
              spellCheck={false}
              autoComplete="off"
              placeholder="5"
              className={inputClass}
              data-ph-no-capture
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-1.5">
            <label htmlFor="environment-file" className={labelClass}>
              EnvironmentFile
            </label>
            <input
              id="environment-file"
              type="text"
              value={options.environmentFile}
              onChange={(event) => updateOptions({ environmentFile: event.target.value })}
              spellCheck={false}
              autoComplete="off"
              placeholder="/etc/inventory-api/env"
              className={inputClass}
              data-ph-no-capture
            />
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <label htmlFor="memory-max" className={labelClass}>
              MemoryMax
            </label>
            <input
              id="memory-max"
              type="text"
              value={options.memoryMax}
              onChange={(event) => updateOptions({ memoryMax: event.target.value })}
              spellCheck={false}
              autoComplete="off"
              placeholder="512M"
              className={inputClass}
              data-ph-no-capture
            />
          </div>
        </div>

        <div className="flex min-w-0 flex-col gap-1.5">
          <label htmlFor="environment-input" className={labelClass}>
            Extra Environment lines
          </label>
          <textarea
            id="environment-input"
            value={options.environment}
            onChange={(event) => updateOptions({ environment: event.target.value })}
            spellCheck={false}
            rows={3}
            placeholder={"LOG_FORMAT=json\n# comments and blank lines are ignored"}
            className="ph-no-capture min-h-[76px] w-full resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[13px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            data-ph-no-capture
          />
          <span className="text-[11px] leading-relaxed text-ink-muted">
            One <code className="font-mono">KEY=value</code> per line. Do not paste secrets here:
            use EnvironmentFile with <code className="font-mono">chmod 600</code>.
          </span>
        </div>

        <div className="flex min-w-0 flex-col gap-2 rounded-md border border-border-default bg-subtle p-2.5">
          <label className="flex cursor-pointer items-start gap-2 text-[11px] leading-relaxed text-ink">
            <input
              type="checkbox"
              checked={options.afterNetwork}
              onChange={(event) => updateOptions({ afterNetwork: event.target.checked })}
              className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            />
            <span>
              <span className="font-medium">After=network-online.target</span>
              <span className="block text-ink-muted">
                Adds After= and Wants=network-online.target for daemons that bind to the network.
              </span>
            </span>
          </label>
          <label className="flex cursor-pointer items-start gap-2 text-[11px] leading-relaxed text-ink">
            <input
              type="checkbox"
              checked={options.hardening}
              onChange={(event) => updateOptions({ hardening: event.target.checked })}
              className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            />
            <span>
              <span className="inline-flex items-center gap-1 font-medium">
                <ShieldCheck size={12} strokeWidth={1.75} className="text-accent" />
                Hardening profile
              </span>
              <span className="block text-ink-muted">
                NoNewPrivileges, PrivateTmp, ProtectSystem=strict, ProtectHome, kernel and control
                group protections, RestrictSUIDSGID, and more.
              </span>
            </span>
          </label>
        </div>
      </div>

      <div className="ph-no-capture flex min-w-0 flex-col gap-3" data-ph-no-capture>
        {report ? (
          <>
            <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[
                { label: "Lines", value: report.stats.lines },
                { label: "Directives", value: report.stats.directives },
                { label: "Env vars", value: report.stats.environmentVariables },
                { label: "Warnings", value: report.stats.warnings },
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
                  Review notes
                </span>
                <span className="font-mono tabular-nums">
                  {report.warnings.filter((warning) => warning.severity === "high").length} high ·{" "}
                  {report.warnings.filter((warning) => warning.severity === "medium").length} medium
                  · {report.warnings.filter((warning) => warning.severity === "info").length} info
                </span>
              </div>
              {warningRows.length === 0 ? (
                <p className="flex items-center gap-1.5 rounded-md border border-success/30 bg-success/10 px-3 py-2 text-[11px] text-success">
                  <CheckCircle2 size={13} strokeWidth={1.75} className="shrink-0" />
                  No review findings for this command and option set.
                </p>
              ) : (
                <ul className="flex max-h-[220px] flex-col gap-1.5 overflow-auto rounded-md border border-border-default bg-surface p-2">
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
                          {warning.code}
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

            <div className="flex min-w-0 flex-col gap-1.5">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-ink">
                <Terminal size={12} strokeWidth={1.75} className="text-accent" />
                Install and start
              </span>
              <pre className="min-w-0 overflow-x-auto rounded-md border border-border-default bg-subtle p-2.5 font-mono text-[11px] leading-5 text-ink">
                {report.installCommands.join("\n")}
              </pre>
            </div>

            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <label
                htmlFor="tool-output"
                className="inline-flex items-center gap-1.5 text-[11px] font-medium text-ink"
              >
                <Code2 size={12} strokeWidth={1.75} className="text-accent" />
                Generated unit file
              </label>
              <textarea
                id="tool-output"
                readOnly
                value={outputText}
                spellCheck={false}
                placeholder="The generated .service unit file appears here..."
                className="ph-no-capture min-h-[300px] w-full flex-1 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[12px] leading-5 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                data-ph-no-capture
              />
              <span className="text-[11px] leading-relaxed text-ink-muted">
                Validate with{" "}
                <code className="font-mono">systemd-analyze verify {report.unitPath}</code> after
                you copy the file, then run{" "}
                <code className="font-mono">systemctl daemon-reload</code>.
              </span>
            </div>
          </>
        ) : (
          <div className="flex flex-col gap-1.5 rounded-md border border-border-default bg-subtle p-3 text-xs text-ink-muted">
            <p className="flex items-center gap-1.5 font-medium text-ink">
              <FileCog size={14} strokeWidth={1.75} className="text-accent" />
              Waiting for a command
            </p>
            <p className="leading-relaxed">
              Paste the command you use to start the daemon, or click Load Example. The unit file,
              install commands, and review notes appear here as you type.
            </p>
            <p className="mt-1 flex items-start gap-1.5 leading-relaxed">
              <AlertTriangle size={13} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />
              <span>
                The generator writes a file for you to review. It does not run systemctl, edit
                /etc/systemd, or connect to your server.
              </span>
            </p>
          </div>
        )}

        {report && (
          <p className="flex items-start gap-1.5 rounded-md border border-border-default bg-surface px-3 py-2 text-[11px] leading-relaxed text-ink-muted">
            <AlertCircle size={13} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />
            <span className="min-w-0 break-words">
              Hardening sets <span className="font-mono text-ink">ProtectSystem=strict</span>, which
              makes the filesystem read-only except /dev, /proc, and /sys. Add{" "}
              <span className="font-mono text-ink">ReadWritePaths=</span> for folders the app writes
              to.
            </span>
          </p>
        )}
      </div>
    </ToolWorkspace>
  );
}
