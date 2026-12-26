export interface SpaConfigOptions {
  serverName: string;
  appRoot: string;
  listenPort: number;
  tls: boolean;
  tlsChainFile: string;
  tlsPrivateFile: string;
  apiPrefix: string;
  apiUpstream: string;
  wsPath: string;
  wsUpstream: string;
  uploadSizeMb: number;
  securityHeaders: boolean;
  csp: boolean;
  gzip: boolean;
  staticCaching: boolean;
}

export const DEFAULT_OPTIONS: SpaConfigOptions = {
  serverName: "app.example.com",
  appRoot: "/var/www/app/dist",
  listenPort: 80,
  tls: false,
  tlsChainFile: "/etc/letsencrypt/live/app.example.com/fullchain.pem",
  tlsPrivateFile: "/etc/letsencrypt/live/app.example.com/privkey.pem",
  apiPrefix: "",
  apiUpstream: "",
  wsPath: "",
  wsUpstream: "",
  uploadSizeMb: 10,
  securityHeaders: true,
  csp: false,
  gzip: true,
  staticCaching: true,
};

export const EXAMPLE_OPTIONS: SpaConfigOptions = {
  serverName: "app.example.com",
  appRoot: "/var/www/app/dist",
  listenPort: 443,
  tls: true,
  tlsChainFile: "/etc/letsencrypt/live/app.example.com/fullchain.pem",
  tlsPrivateFile: "/etc/letsencrypt/live/app.example.com/privkey.pem",
  apiPrefix: "/api/",
  apiUpstream: "http://127.0.0.1:3000",
  wsPath: "/ws/",
  wsUpstream: "http://127.0.0.1:8080",
  uploadSizeMb: 25,
  securityHeaders: true,
  csp: false,
  gzip: true,
  staticCaching: true,
};

export const MAX_SERVER_NAMES = 8;
export const GZIP_TYPES =
  "text/plain text/css application/javascript application/json application/xml application/manifest+json image/svg+xml";

export const CSP_VALUE =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'";

export interface ConfigIssue {
  severity: "warning" | "note";
  code: string;
  message: string;
}

export interface ConfigFile {
  path: string;
  content: string;
}

export interface ConfigSuccess {
  ok: true;
  options: SpaConfigOptions;
  serverNames: string[];
  tls: boolean;
  files: ConfigFile[];
  report: string;
  checks: string[];
  issues: ConfigIssue[];
  warnings: ConfigIssue[];
  notes: ConfigIssue[];
  locations: string[];
  stats: {
    files: number;
    lines: number;
    chars: number;
    locations: number;
    warnings: number;
    notes: number;
  };
}

export interface ConfigFailure {
  ok: false;
  error: string;
  field?: string;
  code?: string;
}

export type ConfigResult = ConfigSuccess | ConfigFailure;

function fail(field: string, error: string, code: string): ConfigFailure {
  return { ok: false, field, error, code };
}

const PATH_LABELS: Record<"appRoot" | "tlsChainFile" | "tlsPrivateFile", string> = {
  appRoot: "App root",
  tlsChainFile: "TLS chain file path",
  tlsPrivateFile: "TLS private file path",
};

const PREFIX_LABELS: Record<"apiPrefix" | "wsPath", string> = {
  apiPrefix: "API prefix",
  wsPath: "WebSocket path",
};

const UPSTREAM_LABELS: Record<"apiUpstream" | "wsUpstream", string> = {
  apiUpstream: "API upstream",
  wsUpstream: "WebSocket upstream",
};

const PATH_RE = /^[A-Za-z0-9._/-]+$/;
const UPSTREAM_RE = /^(\[[0-9A-Fa-f:.]+\]|[A-Za-z0-9.-]+)(?::(\d{1,5}))?$/;

function hostnameError(raw: string, allowWildcard: boolean): string | null {
  if (raw.length === 0) return "is empty";
  if (raw.length > 253) return "is longer than 253 characters";

  let host = raw;
  if (host.startsWith("*.")) {
    if (!allowWildcard) return "cannot contain a wildcard";
    host = host.slice(2);
  }
  if (host.length === 0) return "needs a domain after *.";
  if (host.startsWith(".") || host.endsWith(".")) return "must not start or end with a dot";

  for (const label of host.split(".")) {
    if (label.length === 0) return "has an empty label (double dot)";
    if (label.length > 63) return "has a label longer than 63 characters";
    for (let i = 0; i < label.length; i += 1) {
      const code = label.charCodeAt(i);
      const alphanumeric =
        (code >= 48 && code <= 57) || (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
      if (!alphanumeric && code !== 45) {
        return `has an unsupported character "${label.charAt(i)}" (letters, digits, and hyphens only)`;
      }
    }
    if (label.startsWith("-") || label.endsWith("-")) {
      return "has a label that starts or ends with a hyphen";
    }
  }
  return null;
}

function validateServerName(raw: string): { ok: true; names: string[] } | ConfigFailure {
  const trimmed = raw.trim();
  if (!trimmed) {
    return fail(
      "serverName",
      "Enter at least one domain name, for example app.example.com or www.example.com, example.com.",
      "empty_server_name",
    );
  }
  const parts = trimmed.split(/[\s,]+/).filter(Boolean);
  if (parts.length > MAX_SERVER_NAMES) {
    return fail(
      "serverName",
      `Use at most ${MAX_SERVER_NAMES} server names; this field has ${parts.length}.`,
      "too_many_server_names",
    );
  }
  for (const part of parts) {
    const error = hostnameError(part, true);
    if (error) {
      return fail("serverName", `Server name "${part}" ${error}.`, "invalid_server_name");
    }
  }
  return { ok: true, names: parts };
}

function validatePath(
  field: "appRoot" | "tlsChainFile" | "tlsPrivateFile",
  raw: string,
): { ok: true; value: string } | ConfigFailure {
  const label = PATH_LABELS[field];
  const value = raw.trim();
  if (!value) {
    return fail(
      field,
      field === "appRoot"
        ? "Enter the absolute path to the built SPA files, for example /var/www/app/dist."
        : `Enter the absolute path for the ${label.toLowerCase()}.`,
      `empty_${field}`,
    );
  }
  if (value.length > 200) {
    return fail(field, `${label} is longer than 200 characters.`, `invalid_${field}`);
  }
  if (!value.startsWith("/")) {
    return fail(field, `${label} must be an absolute path that starts with /.`, `invalid_${field}`);
  }
  if (!PATH_RE.test(value)) {
    return fail(
      field,
      `${label} can contain only letters, digits, dots, dashes, underscores, and slashes. Spaces, quotes, $, ;, and braces are rejected because they can inject Nginx directives.`,
      `invalid_${field}`,
    );
  }
  if (value.includes("..")) {
    return fail(field, `${label} must not contain .. segments.`, `invalid_${field}`);
  }
  if (value.includes("//")) {
    return fail(field, `${label} must not contain //.`, `invalid_${field}`);
  }
  if (field === "appRoot") {
    const normalized = value.replace(/\/+$/, "");
    if (!normalized) {
      return fail(
        field,
        "App root cannot be /; point it at the build folder such as /var/www/app/dist.",
        `invalid_${field}`,
      );
    }
    return { ok: true, value: normalized };
  }
  if (value.endsWith("/")) {
    return fail(field, `${label} must point to a file, not a directory.`, `invalid_${field}`);
  }
  return { ok: true, value };
}

function validatePrefix(
  field: "apiPrefix" | "wsPath",
  raw: string,
): { ok: true; value: string } | ConfigFailure {
  const label = PREFIX_LABELS[field];
  const value = raw.trim();
  if (!value) return { ok: true, value: "" };
  if (value.length > 120) {
    return fail(field, `${label} is longer than 120 characters.`, `invalid_${field}`);
  }
  if (!value.startsWith("/")) {
    return fail(
      field,
      `${label} must start with /, for example /${field === "apiPrefix" ? "api/" : "ws/"}.`,
      `invalid_${field}`,
    );
  }
  if (!PATH_RE.test(value)) {
    return fail(
      field,
      `${label} can contain only letters, digits, dots, dashes, underscores, and slashes. Spaces, quotes, $, ;, and braces are rejected because they can inject Nginx directives.`,
      `invalid_${field}`,
    );
  }
  if (value.includes("..")) {
    return fail(field, `${label} must not contain .. segments.`, `invalid_${field}`);
  }
  if (value.includes("//")) {
    return fail(field, `${label} must not contain //.`, `invalid_${field}`);
  }
  const normalized = value.endsWith("/") ? value : `${value}/`;
  if (normalized === "/") {
    return fail(
      field,
      `${label} cannot be / because it would capture every request; use a prefix such as /${field === "apiPrefix" ? "api/" : "ws/"}.`,
      `invalid_${field}`,
    );
  }
  return { ok: true, value: normalized };
}

function validateUpstream(
  field: "apiUpstream" | "wsUpstream",
  raw: string,
): { ok: true; value: string; secure: boolean } | ConfigFailure {
  const label = UPSTREAM_LABELS[field];
  const value = raw.trim();
  if (!value) {
    return fail(
      field,
      `${label} is required when its path is set, for example http://127.0.0.1:3000.`,
      `empty_${field}`,
    );
  }
  if (value.length > 200) {
    return fail(field, `${label} is longer than 200 characters.`, `invalid_${field}`);
  }

  let scheme: "http" | "https";
  let authority: string;
  if (value.startsWith("http://")) {
    scheme = "http";
    authority = value.slice("http://".length);
  } else if (value.startsWith("https://")) {
    scheme = "https";
    authority = value.slice("https://".length);
  } else {
    return fail(field, `${label} must start with http:// or https://.`, `invalid_${field}`);
  }

  const match = UPSTREAM_RE.exec(authority);
  if (!match) {
    return fail(
      field,
      `${label} must be scheme://host[:port] with no path. Remove slashes, query strings, credentials, spaces, quotes, and semicolons. A trailing / also changes how Nginx rewrites the path.`,
      `invalid_${field}`,
    );
  }

  const host = match[1] ?? "";
  const portText = match[2];
  if (portText !== undefined) {
    const port = Number(portText);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      return fail(
        field,
        `${label} port must be a whole number between 1 and 65535.`,
        `invalid_${field}`,
      );
    }
  }

  if (host.startsWith("[")) {
    if (!host.includes(":")) {
      return fail(
        field,
        `${label} has an invalid IPv6 host; write it like http://[::1]:3000.`,
        `invalid_${field}`,
      );
    }
  } else {
    const error = hostnameError(host, false);
    if (error) {
      return fail(field, `${label} host "${host}" ${error}.`, `invalid_${field}`);
    }
  }

  return { ok: true, value: `${scheme}://${authority}`, secure: scheme === "https" };
}

function validateInteger(
  raw: number,
  field: string,
  label: string,
  min: number,
  max: number,
): { ok: true; value: number } | ConfigFailure {
  if (typeof raw !== "number" || !Number.isFinite(raw) || !Number.isInteger(raw)) {
    return fail(
      field,
      `${label} must be a whole number between ${min} and ${max}.`,
      `invalid_${field}`,
    );
  }
  if (raw < min || raw > max) {
    return fail(field, `${label} must be between ${min} and ${max}.`, `invalid_${field}`);
  }
  return { ok: true, value: raw };
}

function buildSecuritySnippet(options: SpaConfigOptions): string {
  const lines = [
    "# Security headers. Include this file in every location that sets its own add_header:",
    "# Nginx drops inherited add_header directives as soon as a location defines any add_header.",
    'add_header X-Content-Type-Options "nosniff" always;',
    'add_header X-Frame-Options "SAMEORIGIN" always;',
    'add_header Referrer-Policy "strict-origin-when-cross-origin" always;',
    'add_header Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=()" always;',
  ];
  if (options.tls) {
    lines.push(
      'add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;',
    );
  }
  if (options.csp) {
    lines.push(
      "# CSP: 'unsafe-inline' in style-src keeps CSS-in-JS and inline style props working.",
      "# Replace it with hashes or nonces and add any third-party origins your app calls.",
      `add_header Content-Security-Policy "${CSP_VALUE}" always;`,
    );
  }
  return lines.join("\n");
}

function buildProxySnippet(hasSecureUpstream: boolean): string {
  const lines = [
    "# Shared reverse-proxy headers for API locations.",
    "# $host sends the hostname without the port; use $http_host if the upstream echoes the port.",
    "proxy_http_version 1.1;",
    'proxy_set_header Connection "";',
    "proxy_set_header Host $host;",
    "proxy_set_header X-Real-IP $remote_addr;",
    "proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;",
    "proxy_set_header X-Forwarded-Proto $scheme;",
    "proxy_set_header X-Forwarded-Host $host;",
    "proxy_set_header X-Forwarded-Port $server_port;",
    "proxy_redirect off;",
  ];
  if (hasSecureUpstream) {
    lines.push(
      "# https:// upstream: send SNI so certificate validation and virtual hosts match.",
      "proxy_ssl_server_name on;",
    );
  }
  return lines.join("\n");
}

function buildMapBlock(): string {
  return [
    "# http {} context. Load this file from /etc/nginx/conf.d/ before the server block.",
    '# A static "Connection: upgrade" header breaks keepalive for every normal request.',
    "map $http_upgrade $connection_upgrade {",
    "    default upgrade;",
    "    ''      close;",
    "}",
  ].join("\n");
}

function buildInstallHeader(serverNames: string[], tls: boolean): string {
  const host = serverNames[0] ?? "app.example.com";
  const scheme = tls ? "https" : "http";
  return [
    `# Nginx SPA config for ${serverNames.join(" ")}`,
    "# Generated in your browser by nginx-spa-config-generator (pravinbuilds.dev).",
    "#",
    "# Install:",
    "#   1. Save each file below at the path in its header.",
    "#   2. Make sure the server file is loaded from the http {} context",
    "#      (Debian/Ubuntu: /etc/nginx/sites-enabled/, RHEL: /etc/nginx/conf.d/).",
    "#   3. Test and reload: sudo nginx -t && sudo systemctl reload nginx",
    `#   4. Check ${scheme}://${host.replace(/^\*\./, "www.")}/ and refresh a nested route.`,
  ].join("\n");
}

function buildServerBlock(
  options: SpaConfigOptions,
  serverNames: string[],
  hasApi: boolean,
  hasWs: boolean,
  includeAssetsLocation: boolean,
): string {
  const lines: string[] = [];
  const name = serverNames.join(" ");

  if (options.tls) {
    lines.push(
      "server {",
      "    listen 80;",
      "    listen [::]:80;",
      `    server_name ${name};`,
      "",
      "    # Keep HTTP-01 challenges reachable so certbot renewals work.",
      "    location ^~ /.well-known/acme-challenge/ {",
      "        root /var/www/html;",
      '        default_type "text/plain";',
      "        try_files $uri =404;",
      "    }",
      "",
      "    location / {",
      "        return 301 https://$host$request_uri;",
      "    }",
      "}",
      "",
      "# http2 on; needs nginx 1.25.1 or newer. On older builds use: listen 443 ssl http2;",
    );
  }

  lines.push("server {", options.tls ? "    listen 443 ssl;" : `    listen ${options.listenPort};`);
  if (options.tls) lines.push("    listen [::]:443 ssl;");
  else lines.push(`    listen [::]:${options.listenPort};`);
  if (options.tls) lines.push("    http2 on;");
  lines.push(`    server_name ${name};`, "");

  if (options.tls) {
    lines.push(
      `    ssl_certificate     ${options.tlsChainFile};`,
      `    ssl_certificate_key ${options.tlsPrivateFile};`,
      "",
    );
  }

  lines.push(
    `    root ${options.appRoot};`,
    "    index index.html;",
    "",
    "    server_tokens off;",
    `    client_max_body_size ${options.uploadSizeMb}m;`,
    "",
  );

  if (options.securityHeaders) {
    lines.push(
      "    # Server-level default; locations that add their own add_header include it again.",
      "    include /etc/nginx/snippets/security-headers.conf;",
      "",
    );
  }

  if (options.gzip) {
    lines.push(
      "    gzip on;",
      "    gzip_vary on;",
      "    gzip_comp_level 6;",
      "    gzip_min_length 1024;",
      "    gzip_proxied any;",
      `    gzip_types ${GZIP_TYPES};`,
      "    # text/html is always compressed and must not be added to gzip_types.",
      "    # Brotli needs the ngx_brotli module and is not part of stock nginx.",
      "",
    );
  }

  if (includeAssetsLocation) {
    lines.push(
      "    # 1. Vite hashed build assets: cache for a year, never revalidate.",
      "    location ^~ /assets/ {",
    );
    if (options.securityHeaders) {
      lines.push("        include /etc/nginx/snippets/security-headers.conf;");
    }
    lines.push(
      '        add_header Cache-Control "public, max-age=31536000, immutable" always;',
      "        access_log off;",
      "        try_files $uri =404;",
      "    }",
      "",
      "    # The HTML shell names the hashed bundles, so it must revalidate on every visit.",
      "    location = /index.html {",
    );
    if (options.securityHeaders) {
      lines.push("        include /etc/nginx/snippets/security-headers.conf;");
    }
    lines.push('        add_header Cache-Control "no-cache" always;', "    }", "");
  }

  lines.push(
    "    # Block hidden files such as .git and .env; .well-known stays reachable.",
    "    location ~ /\\.(?!well-known) {",
    "        deny all;",
    "    }",
    "",
  );

  if (hasApi) {
    lines.push("    # 2. API reverse proxy.", `    location ^~ ${options.apiPrefix} {`);
    lines.push("        include /etc/nginx/snippets/proxy-params.conf;");
    if (options.securityHeaders) {
      lines.push("        include /etc/nginx/snippets/security-headers.conf;");
    }
    lines.push(
      `        proxy_pass ${options.apiUpstream};`,
      "        proxy_read_timeout 60s;",
      "    }",
      "",
    );
  }

  if (hasWs) {
    lines.push(
      "    # 3. WebSocket reverse proxy. $connection_upgrade comes from the map block.",
      `    location ^~ ${options.wsPath} {`,
      `        proxy_pass ${options.wsUpstream};`,
      "        proxy_http_version 1.1;",
      "        proxy_set_header Host $host;",
      "        proxy_set_header X-Real-IP $remote_addr;",
      "        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;",
      "        proxy_set_header X-Forwarded-Proto $scheme;",
      "        proxy_set_header Upgrade $http_upgrade;",
      "        proxy_set_header Connection $connection_upgrade;",
      "        proxy_read_timeout 3600s;",
      "        proxy_send_timeout 3600s;",
      "        proxy_buffering off;",
      "    }",
      "",
    );
  }

  lines.push("    # 4. SPA history fallback: unknown paths return index.html.");
  if (hasWs) {
    lines.push(
      "    # Keep this rule last. Nginx picks the longest prefix, so /api/ and /ws/ still win.",
    );
  }
  lines.push("    location / {");
  if (options.securityHeaders) {
    lines.push("        include /etc/nginx/snippets/security-headers.conf;");
  }
  lines.push("        try_files $uri $uri/ /index.html;", "    }", "}");

  return lines.join("\n");
}

function buildChecks(
  options: SpaConfigOptions,
  serverNames: string[],
  hasApi: boolean,
  hasWs: boolean,
): string[] {
  const scheme = options.tls ? "https" : "http";
  const host = (serverNames[0] ?? "app.example.com").replace(/^\*\./, "www.");
  const base = `${scheme}://${host}`;
  const checks: string[] = ["sudo nginx -t"];
  if (options.tls) {
    checks.push(`curl -sI http://${host}/ | head -n 1    # expect 301 to https://`);
  }
  checks.push(`curl -sI ${base}/ | head -n 12    # expect 200 plus your security headers`);
  checks.push(
    `curl -s ${base}/dashboard/settings | grep -q 'id="root"'    # SPA fallback; change the mount id if needed`,
  );
  if (options.staticCaching) {
    checks.push(
      `curl -sI ${base}/assets/<hashed-file>.js | grep -i cache-control    # expect immutable`,
    );
  }
  if (hasApi) {
    checks.push(
      `curl -sI ${base}${options.apiPrefix}health | head -n 1    # expect the upstream status, not a 404 from Nginx`,
    );
  }
  if (hasWs) {
    checks.push(
      `curl -sI -H 'Upgrade: websocket' -H 'Connection: Upgrade' ${base}${options.wsPath} | head -n 1    # expect 101 when the upstream upgrades`,
    );
  }
  return checks;
}

function pushIssue(
  issues: ConfigIssue[],
  severity: ConfigIssue["severity"],
  code: string,
  message: string,
): void {
  issues.push({ severity, code, message });
}

export function normalizeOptions(raw: unknown): SpaConfigOptions {
  const source =
    raw !== null && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const text = (key: keyof SpaConfigOptions, fallback: string): string =>
    typeof source[key] === "string" ? (source[key] as string) : fallback;
  const flag = (key: keyof SpaConfigOptions, fallback: boolean): boolean =>
    typeof source[key] === "boolean" ? (source[key] as boolean) : fallback;
  const whole = (key: keyof SpaConfigOptions, fallback: number): number => {
    const value = source[key];
    return typeof value === "number" && Number.isFinite(value) ? Math.trunc(value) : fallback;
  };
  return {
    serverName: text("serverName", DEFAULT_OPTIONS.serverName),
    appRoot: text("appRoot", DEFAULT_OPTIONS.appRoot),
    listenPort: whole("listenPort", DEFAULT_OPTIONS.listenPort),
    tls: flag("tls", DEFAULT_OPTIONS.tls),
    tlsChainFile: text("tlsChainFile", DEFAULT_OPTIONS.tlsChainFile),
    tlsPrivateFile: text("tlsPrivateFile", DEFAULT_OPTIONS.tlsPrivateFile),
    apiPrefix: text("apiPrefix", DEFAULT_OPTIONS.apiPrefix),
    apiUpstream: text("apiUpstream", DEFAULT_OPTIONS.apiUpstream),
    wsPath: text("wsPath", DEFAULT_OPTIONS.wsPath),
    wsUpstream: text("wsUpstream", DEFAULT_OPTIONS.wsUpstream),
    uploadSizeMb: whole("uploadSizeMb", DEFAULT_OPTIONS.uploadSizeMb),
    securityHeaders: flag("securityHeaders", DEFAULT_OPTIONS.securityHeaders),
    csp: flag("csp", DEFAULT_OPTIONS.csp),
    gzip: flag("gzip", DEFAULT_OPTIONS.gzip),
    staticCaching: flag("staticCaching", DEFAULT_OPTIONS.staticCaching),
  };
}

export function generateNginxConfig(raw: SpaConfigOptions): ConfigResult {
  const serverName = validateServerName(typeof raw.serverName === "string" ? raw.serverName : "");
  if (!serverName.ok) return serverName;

  const appRoot = validatePath("appRoot", typeof raw.appRoot === "string" ? raw.appRoot : "");
  if (!appRoot.ok) return appRoot;

  const listenPort = validateInteger(raw.listenPort, "listenPort", "Listen port", 1, 65535);
  if (!listenPort.ok) return listenPort;

  const uploadSizeMb = validateInteger(
    raw.uploadSizeMb,
    "uploadSizeMb",
    "Max upload size",
    1,
    2048,
  );
  if (!uploadSizeMb.ok) return uploadSizeMb;

  const tls = Boolean(raw.tls);
  let tlsChainFile = "";
  let tlsPrivateFile = "";
  if (tls) {
    const chainCheck = validatePath(
      "tlsChainFile",
      typeof raw.tlsChainFile === "string" ? raw.tlsChainFile : "",
    );
    if (!chainCheck.ok) return chainCheck;
    const privateCheck = validatePath(
      "tlsPrivateFile",
      typeof raw.tlsPrivateFile === "string" ? raw.tlsPrivateFile : "",
    );
    if (!privateCheck.ok) return privateCheck;
    tlsChainFile = chainCheck.value;
    tlsPrivateFile = privateCheck.value;
  }

  const apiPrefix = validatePrefix(
    "apiPrefix",
    typeof raw.apiPrefix === "string" ? raw.apiPrefix : "",
  );
  if (!apiPrefix.ok) return apiPrefix;

  const wsPath = validatePrefix("wsPath", typeof raw.wsPath === "string" ? raw.wsPath : "");
  if (!wsPath.ok) return wsPath;

  if (apiPrefix.value && wsPath.value && apiPrefix.value === wsPath.value) {
    return fail(
      "wsPath",
      `The WebSocket path cannot equal the API prefix (${apiPrefix.value}); use a separate path such as /ws/.`,
      "prefix_conflict",
    );
  }

  let apiUpstream = "";
  let apiSecure = false;
  if (apiPrefix.value) {
    const result = validateUpstream(
      "apiUpstream",
      typeof raw.apiUpstream === "string" ? raw.apiUpstream : "",
    );
    if (!result.ok) return result;
    apiUpstream = result.value;
    apiSecure = result.secure;
  }

  let wsUpstream = "";
  let wsSecure = false;
  if (wsPath.value) {
    const result = validateUpstream(
      "wsUpstream",
      typeof raw.wsUpstream === "string" ? raw.wsUpstream : "",
    );
    if (!result.ok) return result;
    wsUpstream = result.value;
    wsSecure = result.secure;
  }

  const options: SpaConfigOptions = {
    serverName: serverName.names.join(" "),
    appRoot: appRoot.value,
    listenPort: listenPort.value,
    tls,
    tlsChainFile,
    tlsPrivateFile,
    apiPrefix: apiPrefix.value,
    apiUpstream,
    wsPath: wsPath.value,
    wsUpstream,
    uploadSizeMb: uploadSizeMb.value,
    securityHeaders: Boolean(raw.securityHeaders),
    csp: Boolean(raw.csp),
    gzip: Boolean(raw.gzip),
    staticCaching: Boolean(raw.staticCaching),
  };

  const hasApi = options.apiPrefix.length > 0;
  const hasWs = options.wsPath.length > 0;
  const issues: ConfigIssue[] = [];

  const assetsConflict = options.apiPrefix === "/assets/" || options.wsPath === "/assets/";
  const includeAssetsLocation = options.staticCaching && !assetsConflict;
  if (assetsConflict) {
    pushIssue(
      issues,
      "warning",
      "assets_conflict",
      "The /assets/ location would collide with the hashed asset cache block, so Nginx would fail nginx -t. The asset block was skipped and /assets/ is proxied instead. Use a different API or WebSocket prefix to keep immutable caching.",
    );
  }
  if (!options.staticCaching) {
    pushIssue(
      issues,
      "note",
      "no_static_caching",
      "Static caching is off, so /assets/ is served through the SPA fallback with no long-lived Cache-Control header.",
    );
  }
  if (options.tls && options.listenPort !== 443) {
    pushIssue(
      issues,
      "warning",
      "tls_port",
      `TLS is enabled, but listenPort is ${options.listenPort}. The generated HTTPS server listens on 443; set the port to 443 unless this is a local test.`,
    );
  }
  if (!options.tls && options.listenPort === 443) {
    pushIssue(
      issues,
      "warning",
      "plain_on_443",
      "Port 443 is used without TLS. Browsers expect HTTPS on 443; turn TLS on or change the port to 80.",
    );
  }
  if (!options.tls) {
    pushIssue(
      issues,
      "note",
      "no_hsts",
      "HSTS is omitted while TLS is off. Browsers ignore it over plain HTTP, so add it only after HTTPS works.",
    );
  } else {
    pushIssue(
      issues,
      "note",
      "hsts_scope",
      "HSTS includes includeSubDomains for one year. Remove includeSubDomains if other subdomains still serve HTTP during the rollout.",
    );
  }
  if (!options.securityHeaders) {
    pushIssue(
      issues,
      "warning",
      "no_security_headers",
      "Security headers are off. The config omits X-Content-Type-Options, X-Frame-Options, Referrer-Policy, Permissions-Policy, HSTS, and CSP.",
    );
  } else {
    pushIssue(
      issues,
      "note",
      "add_header_inheritance",
      "Nginx drops inherited add_header directives when a location defines any add_header. The security snippet is included in each such location; include it again in any location you add later.",
    );
  }
  if (options.csp) {
    pushIssue(
      issues,
      "warning",
      "csp_review",
      "The CSP allows 'unsafe-inline' styles for CSS-in-JS and inline style props, and only 'self' scripts. Add hashes, nonces, or third-party origins your app needs, then re-test in the browser console.",
    );
  }
  if (!options.gzip) {
    pushIssue(
      issues,
      "note",
      "no_gzip",
      "Gzip is off. Text, CSS, JavaScript, and JSON responses are sent uncompressed.",
    );
  } else {
    pushIssue(
      issues,
      "note",
      "gzip_limits",
      "gzip_types covers text, CSS, JavaScript, JSON, XML, manifests, and SVG. text/html is compressed implicitly, and Brotli needs the ngx_brotli module.",
    );
  }
  if (options.uploadSizeMb > 100) {
    pushIssue(
      issues,
      "note",
      "upload_upstream_limit",
      `client_max_body_size is ${options.uploadSizeMb}m. If uploads still fail with 413, raise the limit in the upstream app or its body parser too.`,
    );
  }
  if (hasApi || hasWs) {
    pushIssue(
      issues,
      "note",
      "host_header",
      "Proxy headers send Host $host, which drops the port. Switch to $http_host if the app builds absolute URLs that must keep the port.",
    );
  }
  if (apiSecure || wsSecure) {
    pushIssue(
      issues,
      "note",
      "https_upstream",
      "An https:// upstream needs proxy_ssl_server_name on to send SNI; the proxy snippet adds it for API requests.",
    );
  }
  if (hasWs) {
    pushIssue(
      issues,
      "note",
      "ws_scheme",
      options.tls
        ? "From an HTTPS page, connect with wss:// to the same WebSocket path."
        : "The WebSocket endpoint is plain ws:// now. Turning TLS on later keeps the same location and switches clients to wss://.",
    );
  }

  const serverFile = `/etc/nginx/sites-available/${(serverName.names[0] ?? "app.example.com").replace(/^\*\./, "")}.conf`;
  const files: ConfigFile[] = [];

  if (options.securityHeaders) {
    files.push({
      path: "/etc/nginx/snippets/security-headers.conf",
      content: buildSecuritySnippet(options),
    });
  }
  if (hasApi) {
    files.push({
      path: "/etc/nginx/snippets/proxy-params.conf",
      content: buildProxySnippet(apiSecure || wsSecure),
    });
  }
  if (hasWs) {
    files.push({ path: "/etc/nginx/conf.d/spa-upgrade-map.conf", content: buildMapBlock() });
  }
  files.push({
    path: serverFile,
    content: buildServerBlock(options, serverName.names, hasApi, hasWs, includeAssetsLocation),
  });

  const checks = buildChecks(options, serverName.names, hasApi, hasWs);
  const warnings = issues.filter((issue) => issue.severity === "warning");
  const notes = issues.filter((issue) => issue.severity === "note");

  const locations = ["location ~ /\\.(?!well-known)"];
  if (includeAssetsLocation) locations.push("location ^~ /assets/", "location = /index.html");
  if (hasApi) locations.push(`location ^~ ${options.apiPrefix}`);
  if (hasWs) locations.push(`location ^~ ${options.wsPath}`);
  locations.push("location /");
  if (options.tls) locations.push("server :80 redirect");

  const reportParts: string[] = [buildInstallHeader(serverName.names, options.tls)];
  reportParts.push(
    `# Files: ${files.length} | Locations: ${locations.length} | Warnings: ${warnings.length} | Notes: ${notes.length}`,
  );
  for (const file of files) {
    reportParts.push(
      [
        "",
        "# ============================================================",
        `# FILE: ${file.path}`,
        "# ============================================================",
        file.content,
      ].join("\n"),
    );
  }
  reportParts.push(
    [
      "",
      "# ============================================================",
      "# VERIFY",
      "# ============================================================",
      ...checks.map((check) => `# ${check}`),
    ].join("\n"),
  );
  if (issues.length > 0) {
    reportParts.push(
      [
        "",
        "# ============================================================",
        "# CHECKS AND NOTES",
        "# ============================================================",
        ...issues.map(
          (issue) => `# ${issue.severity.toUpperCase()} [${issue.code}] ${issue.message}`,
        ),
      ].join("\n"),
    );
  }

  const report = reportParts.join("\n");

  return {
    ok: true,
    options,
    serverNames: serverName.names,
    tls: options.tls,
    files,
    report,
    checks,
    issues,
    warnings,
    notes,
    locations,
    stats: {
      files: files.length,
      lines: report.split("\n").length,
      chars: report.length,
      locations: locations.length,
      warnings: warnings.length,
      notes: notes.length,
    },
  };
}
