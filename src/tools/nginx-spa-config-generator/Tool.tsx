import {
  AlertTriangle,
  Check,
  Code2,
  Copy,
  FileText,
  Globe,
  Info,
  ListChecks,
  Lock,
  ShieldCheck,
  Terminal,
  XCircle,
} from "lucide-react";
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  DEFAULT_OPTIONS,
  EXAMPLE_OPTIONS,
  generateNginxConfig,
  normalizeOptions,
  type SpaConfigOptions,
} from "./logic";
import { meta } from "./meta";

const SHARE_HASH_LIMIT = 8_000;

const fieldClass =
  "ph-no-capture w-full min-w-0 rounded-md border border-border-default bg-canvas px-2.5 py-2 text-xs text-ink placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const copyButtonClass =
  "inline-flex h-7 shrink-0 items-center gap-1 rounded border border-border-default bg-canvas px-2 text-[11px] font-medium text-ink transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

function CheckboxRow({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex items-start gap-2 text-xs text-ink">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-accent"
      />
      <span className="min-w-0">
        <span className="font-medium">{label}</span>
        <span className="mt-0.5 block break-words text-[10px] leading-relaxed text-ink-muted">
          {hint}
        </span>
      </span>
    </label>
  );
}

function CopySection({
  label,
  icon,
  text,
  copyKey,
  copiedKey,
  onCopy,
}: {
  label: string;
  icon: ReactNode;
  text: string;
  copyKey: string;
  copiedKey: string | null;
  onCopy: (text: string, key: string) => void;
}) {
  const copied = copiedKey === copyKey;
  return (
    <div
      className="ph-no-capture flex min-w-0 flex-col gap-2 rounded-md border border-border-default bg-surface p-3"
      data-ph-no-capture
    >
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1.5 break-all font-mono text-[11px] font-medium text-ink">
          {icon}
          {label}
        </span>
        <button type="button" onClick={() => onCopy(text, copyKey)} className={copyButtonClass}>
          {copied ? (
            <Check size={12} strokeWidth={1.75} className="text-success" />
          ) : (
            <Copy size={12} strokeWidth={1.75} />
          )}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="max-h-64 min-w-0 overflow-auto rounded border border-border-default bg-subtle p-2.5 font-mono text-[11px] leading-5 text-ink">
        {text}
      </pre>
    </div>
  );
}

export default function Tool() {
  const [options, setOptions] = useState<SpaConfigOptions>(() => ({ ...DEFAULT_OPTIONS }));
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    decodeStateFromHash<{ options?: unknown }>().then((restored) => {
      if (restored?.options) setOptions(normalizeOptions(restored.options));
    });
  }, []);

  const result = useMemo(() => generateNginxConfig(options), [options]);
  const outputText = result.ok ? result.report : "";
  const inlineError = result.ok ? null : result.error;

  const update = (patch: Partial<SpaConfigOptions>) => {
    setOptions((current) => ({ ...current, ...patch }));
    setCopiedKey(null);
  };

  const handleCopy = useCallback(async (text: string, key: string) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => {
        setCopiedKey((current) => (current === key ? null : current));
      }, 1500);
    } catch {
      setCopiedKey(null);
    }
  }, []);

  const canShare = JSON.stringify({ options }).length <= SHARE_HASH_LIMIT;
  const verdictTone = result.ok
    ? result.warnings.length > 0
      ? "border-border-default bg-subtle text-ink"
      : "border-success/30 bg-success/10 text-success"
    : "border-danger/30 bg-danger/10 text-danger";

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Regenerate config"
      outputText={outputText}
      chainTargets={meta.chainTargets}
      error={inlineError}
      onRun={() => {
        document.getElementById("tool-output")?.focus();
      }}
      onLoadExample={() => {
        setOptions({ ...EXAMPLE_OPTIONS });
        setCopiedKey(null);
      }}
      onClear={() => {
        setOptions({ ...DEFAULT_OPTIONS });
        setCopiedKey(null);
      }}
      onShareState={canShare ? async () => encodeStateToHash({ options }) : undefined}
    >
      <div className="flex min-w-0 flex-col gap-4">
        <fieldset className="m-0 flex min-w-0 flex-col gap-3 border-0 p-0">
          <legend className="mb-1 flex items-center gap-1.5 text-xs font-medium text-ink">
            <Globe size={14} strokeWidth={1.75} className="text-accent" />
            Domain and build output
          </legend>

          <div className="flex min-w-0 flex-col gap-1.5">
            <label htmlFor="server-name" className="text-[11px] text-ink-muted">
              Server names (comma or space separated, *. wildcard allowed)
            </label>
            <input
              id="server-name"
              type="text"
              spellCheck={false}
              value={options.serverName}
              onChange={(event) => update({ serverName: event.target.value })}
              placeholder="app.example.com, www.example.com"
              className={`${fieldClass} font-mono`}
              data-ph-no-capture
            />
          </div>

          <div className="flex min-w-0 flex-col gap-1.5">
            <label htmlFor="app-root" className="text-[11px] text-ink-muted">
              App root on the server (the Vite dist folder)
            </label>
            <input
              id="app-root"
              type="text"
              spellCheck={false}
              value={options.appRoot}
              onChange={(event) => update({ appRoot: event.target.value })}
              placeholder="/var/www/app/dist"
              className={`${fieldClass} font-mono`}
              data-ph-no-capture
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-1.5">
              <label htmlFor="listen-port" className="text-[11px] text-ink-muted">
                Listen port
              </label>
              <input
                id="listen-port"
                type="number"
                min={1}
                max={65535}
                value={options.listenPort}
                onChange={(event) => update({ listenPort: Number(event.target.value) })}
                className={`${fieldClass} font-mono tabular-nums`}
                data-ph-no-capture
              />
            </div>
            <div className="flex min-w-0 flex-col gap-1.5">
              <label htmlFor="upload-size" className="text-[11px] text-ink-muted">
                Max upload size (MB)
              </label>
              <input
                id="upload-size"
                type="number"
                min={1}
                max={2048}
                value={options.uploadSizeMb}
                onChange={(event) => update({ uploadSizeMb: Number(event.target.value) })}
                className={`${fieldClass} font-mono tabular-nums`}
                data-ph-no-capture
              />
            </div>
          </div>
        </fieldset>

        <fieldset className="m-0 flex min-w-0 flex-col gap-3 border-0 border-t border-border-default p-0 pt-4">
          <legend className="sr-only">TLS</legend>
          <CheckboxRow
            label="Enable HTTPS (TLS on 443)"
            hint="Adds the ssl server block, an HTTP-to-HTTPS redirect with a certbot challenge location, and HSTS."
            checked={options.tls}
            onChange={(tls) => update({ tls })}
          />
          {options.tls && (
            <div className="grid grid-cols-1 gap-3">
              <div className="flex min-w-0 flex-col gap-1.5">
                <label htmlFor="cert-path" className="text-[11px] text-ink-muted">
                  Certificate chain path
                </label>
                <input
                  id="cert-path"
                  type="text"
                  spellCheck={false}
                  value={options.tlsChainFile}
                  onChange={(event) => update({ tlsChainFile: event.target.value })}
                  className={`${fieldClass} font-mono`}
                  data-ph-no-capture
                />
              </div>
              <div className="flex min-w-0 flex-col gap-1.5">
                <label htmlFor="key-path" className="text-[11px] text-ink-muted">
                  Private key path
                </label>
                <input
                  id="key-path"
                  type="text"
                  spellCheck={false}
                  value={options.tlsPrivateFile}
                  onChange={(event) => update({ tlsPrivateFile: event.target.value })}
                  className={`${fieldClass} font-mono`}
                  data-ph-no-capture
                />
              </div>
            </div>
          )}
        </fieldset>

        <fieldset className="m-0 flex min-w-0 flex-col gap-3 border-0 border-t border-border-default p-0 pt-4">
          <legend className="mb-1 flex items-center gap-1.5 text-xs font-medium text-ink">
            <Terminal size={14} strokeWidth={1.75} className="text-accent" />
            API and WebSocket reverse proxy (optional)
          </legend>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-1.5">
              <label htmlFor="api-prefix" className="text-[11px] text-ink-muted">
                API prefix
              </label>
              <input
                id="api-prefix"
                type="text"
                spellCheck={false}
                value={options.apiPrefix}
                onChange={(event) => update({ apiPrefix: event.target.value })}
                placeholder="/api/"
                className={`${fieldClass} font-mono`}
                data-ph-no-capture
              />
            </div>
            <div className="flex min-w-0 flex-col gap-1.5">
              <label htmlFor="api-upstream" className="text-[11px] text-ink-muted">
                API upstream
              </label>
              <input
                id="api-upstream"
                type="text"
                spellCheck={false}
                value={options.apiUpstream}
                onChange={(event) => update({ apiUpstream: event.target.value })}
                placeholder="http://127.0.0.1:3000"
                className={`${fieldClass} font-mono`}
                data-ph-no-capture
              />
            </div>
            <div className="flex min-w-0 flex-col gap-1.5">
              <label htmlFor="ws-path" className="text-[11px] text-ink-muted">
                WebSocket path
              </label>
              <input
                id="ws-path"
                type="text"
                spellCheck={false}
                value={options.wsPath}
                onChange={(event) => update({ wsPath: event.target.value })}
                placeholder="/ws/"
                className={`${fieldClass} font-mono`}
                data-ph-no-capture
              />
            </div>
            <div className="flex min-w-0 flex-col gap-1.5">
              <label htmlFor="ws-upstream" className="text-[11px] text-ink-muted">
                WebSocket upstream
              </label>
              <input
                id="ws-upstream"
                type="text"
                spellCheck={false}
                value={options.wsUpstream}
                onChange={(event) => update({ wsUpstream: event.target.value })}
                placeholder="http://127.0.0.1:8080"
                className={`${fieldClass} font-mono`}
                data-ph-no-capture
              />
            </div>
          </div>
          <p className="text-[10px] leading-relaxed text-ink-muted">
            Leave a prefix empty to skip that location. Upstreams take scheme://host[:port] with no
            path.
          </p>
        </fieldset>

        <fieldset className="m-0 flex min-w-0 flex-col gap-3 border-0 border-t border-border-default p-0 pt-4">
          <legend className="mb-1 flex items-center gap-1.5 text-xs font-medium text-ink">
            <ShieldCheck size={14} strokeWidth={1.75} className="text-accent" />
            Headers, compression, and caching
          </legend>
          <CheckboxRow
            label="Security headers"
            hint="nosniff, X-Frame-Options SAMEORIGIN, Referrer-Policy, Permissions-Policy, plus HSTS when TLS is on. Included in every location that adds a header."
            checked={options.securityHeaders}
            onChange={(securityHeaders) => update({ securityHeaders })}
          />
          <CheckboxRow
            label="Content-Security-Policy"
            hint="Baseline self-only policy with frame-ancestors 'self' and 'unsafe-inline' styles for CSS-in-JS. Review before production."
            checked={options.csp}
            onChange={(csp) => update({ csp })}
          />
          <CheckboxRow
            label="Gzip compression"
            hint="Compresses text, CSS, JavaScript, JSON, XML, manifests, and SVG. Brotli needs the ngx_brotli module."
            checked={options.gzip}
            onChange={(gzip) => update({ gzip })}
          />
          <CheckboxRow
            label="Hashed asset caching"
            hint="One-year immutable cache for /assets/ and no-cache for /index.html so deploys show up immediately."
            checked={options.staticCaching}
            onChange={(staticCaching) => update({ staticCaching })}
          />
        </fieldset>

        <div className="flex min-w-0 flex-col gap-2 rounded-md border border-border-default bg-subtle p-3">
          <span className="flex items-center gap-1.5 text-xs font-medium text-ink">
            <Lock size={14} strokeWidth={1.75} className="text-accent" />
            Input safety
          </span>
          <p className="text-[11px] leading-relaxed text-ink-muted">
            Hostnames, paths, prefixes, ports, and upstreams pass strict allowlist checks before
            they reach the config. Spaces, quotes, $, ;, braces, and .. segments are rejected so a
            value cannot inject extra Nginx directives.
          </p>
        </div>
      </div>

      <div className="flex min-w-0 flex-col gap-4">
        <div className={`rounded-md border px-3 py-2.5 ${verdictTone}`}>
          {result.ok ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold">
                  {result.tls
                    ? "HTTPS server on 443"
                    : `HTTP server on ${result.options.listenPort}`}
                </span>
                <span className="font-mono text-[10px] tabular-nums">
                  {result.files.length} files · {result.locations.length} locations
                </span>
              </div>
              <p className="mt-1 break-all font-mono text-[11px]">
                {result.serverNames.join(" ")} → {result.options.appRoot}
              </p>
            </>
          ) : (
            <span className="text-xs font-semibold">
              Fix the highlighted field to generate a config
            </span>
          )}
        </div>

        {result.ok && result.issues.length > 0 && (
          <div className="flex min-w-0 flex-col gap-2">
            <span className="flex items-center gap-1.5 text-xs font-medium text-ink">
              <ListChecks size={14} strokeWidth={1.75} className="text-accent" />
              Checks and notes ({result.issues.length})
            </span>
            <ul className="flex flex-col gap-1.5">
              {result.issues.map((issue) => (
                <li
                  key={issue.code}
                  className="flex min-w-0 items-start gap-2 rounded-md border border-border-default bg-canvas px-2.5 py-2 text-[11px] leading-relaxed text-ink"
                >
                  {issue.severity === "warning" ? (
                    <AlertTriangle
                      size={14}
                      strokeWidth={1.75}
                      className="mt-0.5 shrink-0 text-accent"
                    />
                  ) : (
                    <Info size={14} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />
                  )}
                  <span className="min-w-0 break-words">{issue.message}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {result.ok && (
          <div className="grid grid-cols-1 gap-3">
            {result.files.map((file) => (
              <CopySection
                key={file.path}
                label={file.path}
                icon={<FileText size={13} strokeWidth={1.75} className="shrink-0 text-accent" />}
                text={file.content}
                copyKey={file.path}
                copiedKey={copiedKey}
                onCopy={handleCopy}
              />
            ))}
          </div>
        )}

        {result.ok && (
          <details className="rounded-md border border-border-default bg-surface p-3">
            <summary className="cursor-pointer text-xs font-medium text-ink">
              Verification commands ({result.checks.length})
            </summary>
            <ul className="mt-2 flex flex-col gap-1.5">
              {result.checks.map((check) => (
                <li
                  key={check}
                  className="break-all rounded border border-border-default bg-subtle px-2 py-1.5 font-mono text-[10px] leading-relaxed text-ink"
                >
                  {check}
                </li>
              ))}
            </ul>
          </details>
        )}

        {!result.ok && (
          <div className="flex items-start gap-2 rounded-md border border-danger/30 bg-danger/10 px-3 py-2.5 text-[11px] text-danger">
            <XCircle size={14} strokeWidth={1.75} className="mt-0.5 shrink-0" />
            <span className="min-w-0 break-words">
              {result.field && (
                <span className="mr-1.5 font-mono text-[10px] text-danger">{result.field}</span>
              )}
              {result.error}
            </span>
          </div>
        )}

        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <label
            htmlFor="tool-output"
            className="inline-flex items-center gap-1.5 font-medium text-ink"
          >
            <Code2 size={14} strokeWidth={1.75} className="text-accent" />
            Full config bundle (files, verification, notes)
          </label>
          {result.ok && (
            <span className="font-mono text-[10px] tabular-nums">
              {result.stats.lines} lines · {result.stats.chars} chars
            </span>
          )}
        </div>
        <textarea
          id="tool-output"
          readOnly
          value={outputText}
          spellCheck={false}
          placeholder="The generated Nginx config appears here. Edit the form on the left or click Load Example."
          className="ph-no-capture min-h-[300px] w-full min-w-0 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          data-ph-no-capture
        />
        <p className="text-[10px] leading-relaxed text-ink-muted">
          The config uses Nginx 1.25.1+ syntax (`http2 on;`), stock modules only, and no settings
          that need a third-party build. It is generated locally; nothing is sent to a server.
        </p>
      </div>
    </ToolWorkspace>
  );
}
