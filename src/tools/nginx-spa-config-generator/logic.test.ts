import { describe, expect, it } from "vitest";
import {
  CSP_VALUE,
  DEFAULT_OPTIONS,
  EXAMPLE_OPTIONS,
  generateNginxConfig,
  MAX_SERVER_NAMES,
  normalizeOptions,
  type SpaConfigOptions,
} from "./logic";

function build(overrides: Partial<SpaConfigOptions> = {}) {
  return generateNginxConfig({ ...DEFAULT_OPTIONS, ...overrides });
}

describe("nginx-spa-config-generator logic", () => {
  it("generates a valid HTTP server block with the SPA fallback and security snippet", () => {
    const result = build();
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.files.map((file) => file.path)).toEqual([
      "/etc/nginx/snippets/security-headers.conf",
      "/etc/nginx/sites-available/app.example.com.conf",
    ]);
    expect(result.report).toContain("try_files $uri $uri/ /index.html;");
    expect(result.report).toContain("root /var/www/app/dist;");
    expect(result.report).toContain("index index.html;");
    expect(result.report).toContain("listen 80;");
    expect(result.report).toContain("client_max_body_size 10m;");
    expect(result.report).toContain(
      'add_header Cache-Control "public, max-age=31536000, immutable" always;',
    );
    expect(result.report).toContain('add_header Cache-Control "no-cache" always;');
    expect(result.report).toContain("gzip_types text/plain text/css application/javascript");
    const gzipLine = result.report.split("\n").find((line) => line.includes("gzip_types"));
    expect(gzipLine).toBeDefined();
    expect(gzipLine).not.toContain("text/html");
    expect(result.report).not.toContain("ssl_certificate");
    expect(result.report).not.toContain("Strict-Transport-Security");
    expect(result.report).toContain('add_header X-Content-Type-Options "nosniff" always;');
    expect(result.issues.some((issue) => issue.code === "no_hsts")).toBe(true);
    expect(result.issues.some((issue) => issue.code === "add_header_inheritance")).toBe(true);
    expect(result.checks).toContain("sudo nginx -t");
    expect(result.stats).toMatchObject({ files: 2, warnings: 0 });
  });

  it("generates the full TLS, API, and WebSocket example with map and redirect", () => {
    const result = generateNginxConfig(EXAMPLE_OPTIONS);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.files.map((file) => file.path)).toEqual([
      "/etc/nginx/snippets/security-headers.conf",
      "/etc/nginx/snippets/proxy-params.conf",
      "/etc/nginx/conf.d/spa-upgrade-map.conf",
      "/etc/nginx/sites-available/app.example.com.conf",
    ]);
    expect(result.report).toContain("listen 443 ssl;");
    expect(result.report).toContain("http2 on;");
    expect(result.report).toContain("return 301 https://$host$request_uri;");
    expect(result.report).toContain("location ^~ /.well-known/acme-challenge/ {");
    expect(result.report).toContain(
      "ssl_certificate     /etc/letsencrypt/live/app.example.com/fullchain.pem;",
    );
    expect(result.report).toContain("map $http_upgrade $connection_upgrade {");
    expect(result.report).toContain("default upgrade;");
    expect(result.report).toContain("location ^~ /api/ {");
    expect(result.report).toContain("proxy_pass http://127.0.0.1:3000;");
    expect(result.report).toContain("proxy_pass http://127.0.0.1:8080;");
    expect(result.report).toContain("proxy_set_header Upgrade $http_upgrade;");
    expect(result.report).toContain("proxy_set_header Connection $connection_upgrade;");
    expect(result.report).not.toContain('proxy_set_header Connection "upgrade"');
    expect(result.report).toContain("proxy_read_timeout 3600s;");
    expect(result.report).toContain("proxy_set_header X-Forwarded-Proto $scheme;");
    expect(result.report).toContain("proxy_set_header X-Real-IP $remote_addr;");
    expect(result.report).toContain(
      'add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;',
    );
    expect(result.report).toContain("client_max_body_size 25m;");
    expect(result.checks.some((check) => check.includes("Upgrade: websocket"))).toBe(true);
    expect(result.checks.some((check) => check.includes("/api/health"))).toBe(true);
    expect(result.report.indexOf("location ~ /\\.(?!well-known)")).toBeLessThan(
      result.report.indexOf("try_files $uri $uri/ /index.html;"),
    );
  });

  it("includes the security snippet in every location that adds its own header", () => {
    const result = build({ staticCaching: true, securityHeaders: true });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const server =
      result.files.find((file) => file.path.includes("sites-available"))?.content ?? "";
    const assetsBlock = server.slice(
      server.indexOf("location ^~ /assets/"),
      server.indexOf("location = /index.html"),
    );
    expect(assetsBlock).toContain("include /etc/nginx/snippets/security-headers.conf;");
    expect(assetsBlock).toContain("Cache-Control");

    const indexBlock = server.slice(
      server.indexOf("location = /index.html"),
      server.indexOf("location ~ /\\."),
    );
    expect(indexBlock).toContain("include /etc/nginx/snippets/security-headers.conf;");

    const spaBlock = server.slice(
      server.indexOf("location / {", server.indexOf("location ~ /\\.")),
    );
    expect(spaBlock).toContain("include /etc/nginx/snippets/security-headers.conf;");

    const withoutHeaders = build({ securityHeaders: false });
    expect(withoutHeaders.ok).toBe(true);
    if (!withoutHeaders.ok) return;
    expect(withoutHeaders.report).not.toContain("snippets/security-headers.conf");
    expect(withoutHeaders.warnings.some((issue) => issue.code === "no_security_headers")).toBe(
      true,
    );
  });

  it("rejects config injection attempts and malformed fields with a field name", () => {
    const injectedRoot = build({ appRoot: "/var/www/app; include /etc/passwd" });
    expect(injectedRoot.ok).toBe(false);
    if (!injectedRoot.ok) {
      expect(injectedRoot.field).toBe("appRoot");
      expect(injectedRoot.error).toContain("can contain only");
    }

    const injectedName = build({ serverName: "app.example.com; return 200" });
    expect(injectedName.ok).toBe(false);
    if (!injectedName.ok) expect(injectedName.field).toBe("serverName");

    const injectedPrefix = build({ apiPrefix: "/api/ { }" });
    expect(injectedPrefix.ok).toBe(false);
    if (!injectedPrefix.ok) expect(injectedPrefix.field).toBe("apiPrefix");

    const dollarRoot = build({ appRoot: "/var/www/$host" });
    expect(dollarRoot.ok).toBe(false);
    if (!dollarRoot.ok) expect(dollarRoot.field).toBe("appRoot");

    const trailingSlash = build({
      apiPrefix: "/api/",
      apiUpstream: "http://127.0.0.1:3000/",
    });
    expect(trailingSlash.ok).toBe(false);
    if (!trailingSlash.ok) {
      expect(trailingSlash.field).toBe("apiUpstream");
      expect(trailingSlash.error).toContain("no path");
    }

    const credentials = build({ wsPath: "/ws/", wsUpstream: "http://user:pass@127.0.0.1:8080" });
    expect(credentials.ok).toBe(false);
    if (!credentials.ok) expect(credentials.field).toBe("wsUpstream");

    const badScheme = build({ wsPath: "/ws/", wsUpstream: "tcp://127.0.0.1:8080" });
    expect(badScheme.ok).toBe(false);
    if (!badScheme.ok) expect(badScheme.field).toBe("wsUpstream");
  });

  it("validates empty, boundary, and conflicting values", () => {
    const emptyName = build({ serverName: "   " });
    expect(emptyName.ok).toBe(false);
    if (!emptyName.ok) expect(emptyName.field).toBe("serverName");

    const tooManyNames = build({
      serverName: Array.from(
        { length: MAX_SERVER_NAMES + 1 },
        (_, i) => `app${i}.example.com`,
      ).join(","),
    });
    expect(tooManyNames.ok).toBe(false);
    if (!tooManyNames.ok) expect(tooManyNames.error).toContain("at most");

    const longName = build({
      serverName: `${["a", "b", "c", "d"].map((letter) => letter.repeat(60)).join(".")}.${"e".repeat(20)}`,
    });
    expect(longName.ok).toBe(false);
    if (!longName.ok) expect(longName.error).toContain("253");

    const doubleDot = build({ serverName: "app..example.com" });
    expect(doubleDot.ok).toBe(false);
    if (!doubleDot.ok) expect(doubleDot.error).toContain("empty label");

    const leadingHyphen = build({ serverName: "-app.example.com" });
    expect(leadingHyphen.ok).toBe(false);
    if (!leadingHyphen.ok) expect(leadingHyphen.error).toContain("hyphen");

    const badWildcard = build({ serverName: "app.*.example.com" });
    expect(badWildcard.ok).toBe(false);
    if (!badWildcard.ok) expect(badWildcard.error).toContain("unsupported character");

    const wildcard = build({ serverName: "*.example.com" });
    expect(wildcard.ok).toBe(true);
    if (wildcard.ok) {
      expect(wildcard.serverNames).toEqual(["*.example.com"]);
      expect(wildcard.files.at(-1)?.path).toBe("/etc/nginx/sites-available/example.com.conf");
    }

    const relativeRoot = build({ appRoot: "dist" });
    expect(relativeRoot.ok).toBe(false);
    if (!relativeRoot.ok) expect(relativeRoot.field).toBe("appRoot");

    const parentRoot = build({ appRoot: "/var/www/../etc" });
    expect(parentRoot.ok).toBe(false);
    if (!parentRoot.ok) expect(parentRoot.error).toContain("..");

    const rootSlash = build({ appRoot: "/" });
    expect(rootSlash.ok).toBe(false);
    if (!rootSlash.ok) expect(rootSlash.error).toContain("cannot be /");

    const trailingRoot = build({ appRoot: "/var/www/app/dist/" });
    expect(trailingRoot.ok).toBe(true);
    if (trailingRoot.ok) expect(trailingRoot.options.appRoot).toBe("/var/www/app/dist");

    const portZero = build({ listenPort: 0 });
    expect(portZero.ok).toBe(false);
    if (!portZero.ok) expect(portZero.field).toBe("listenPort");

    const portTooHigh = build({ listenPort: 70000 });
    expect(portTooHigh.ok).toBe(false);
    if (!portTooHigh.ok) expect(portTooHigh.field).toBe("listenPort");

    const portFloat = build({ listenPort: 80.5 });
    expect(portFloat.ok).toBe(false);
    if (!portFloat.ok) expect(portFloat.field).toBe("listenPort");

    const uploadTooBig = build({ uploadSizeMb: 2049 });
    expect(uploadTooBig.ok).toBe(false);
    if (!uploadTooBig.ok) expect(uploadTooBig.field).toBe("uploadSizeMb");

    const slashPrefix = build({ apiPrefix: "/" });
    expect(slashPrefix.ok).toBe(false);
    if (!slashPrefix.ok) expect(slashPrefix.error).toContain("cannot be /");

    const noUpstream = build({ apiPrefix: "/api/" });
    expect(noUpstream.ok).toBe(false);
    if (!noUpstream.ok) expect(noUpstream.field).toBe("apiUpstream");

    const prefixConflict = build({
      apiPrefix: "/realtime/",
      apiUpstream: "http://127.0.0.1:3000",
      wsPath: "/realtime/",
      wsUpstream: "http://127.0.0.1:8080",
    });
    expect(prefixConflict.ok).toBe(false);
    if (!prefixConflict.ok) {
      expect(prefixConflict.field).toBe("wsPath");
      expect(prefixConflict.error).toContain("cannot equal");
    }

    const badPort = build({ apiPrefix: "/api/", apiUpstream: "http://127.0.0.1:99999" });
    expect(badPort.ok).toBe(false);
    if (!badPort.ok) expect(badPort.field).toBe("apiUpstream");
  });

  it("requires valid certificate and key paths when TLS is on", () => {
    const missingCert = build({ tls: true, tlsChainFile: "", tlsPrivateFile: "/etc/ssl/key.pem" });
    expect(missingCert.ok).toBe(false);
    if (!missingCert.ok) expect(missingCert.field).toBe("tlsChainFile");

    const dirKey = build({
      tls: true,
      tlsChainFile: "/etc/ssl/cert.pem",
      tlsPrivateFile: "/etc/ssl/keys/",
    });
    expect(dirKey.ok).toBe(false);
    if (!dirKey.ok) expect(dirKey.field).toBe("tlsPrivateFile");

    const badCert = build({ tls: true, tlsChainFile: "/etc/ssl/cert.pem\nserver_name evil" });
    expect(badCert.ok).toBe(false);
    if (!badCert.ok) expect(badCert.field).toBe("tlsChainFile");

    const tlsOnPort = build({
      tls: true,
      listenPort: 8443,
      tlsChainFile: "/etc/ssl/cert.pem",
      tlsPrivateFile: "/etc/ssl/key.pem",
    });
    expect(tlsOnPort.ok).toBe(true);
    if (!tlsOnPort.ok) return;
    expect(tlsOnPort.warnings.some((issue) => issue.code === "tls_port")).toBe(true);
    expect(tlsOnPort.report).toContain("listen 443 ssl;");
    expect(tlsOnPort.report).not.toContain("listen 8443");

    const plain443 = build({ listenPort: 443 });
    expect(plain443.ok).toBe(true);
    if (!plain443.ok) return;
    expect(plain443.warnings.some((issue) => issue.code === "plain_on_443")).toBe(true);
  });

  it("emits CSP and https upstream notes when requested", () => {
    const result = build({
      csp: true,
      tls: true,
      listenPort: 443,
      tlsChainFile: "/etc/ssl/cert.pem",
      tlsPrivateFile: "/etc/ssl/key.pem",
      apiPrefix: "/api/v1",
      apiUpstream: "https://backend.internal:8443",
      uploadSizeMb: 150,
      securityHeaders: true,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.options.apiPrefix).toBe("/api/v1/");
    expect(result.report).toContain(`add_header Content-Security-Policy "${CSP_VALUE}" always;`);
    expect(result.report).toContain("frame-ancestors 'self'");
    expect(result.report).toContain("proxy_ssl_server_name on;");
    expect(result.report).toContain("location ^~ /api/v1/ {");
    expect(result.report).toContain("location ^~ /.well-known/acme-challenge/ {");
    expect(result.issues.some((issue) => issue.code === "csp_review")).toBe(true);
    expect(result.issues.some((issue) => issue.code === "https_upstream")).toBe(true);
    expect(result.issues.some((issue) => issue.code === "upload_upstream_limit")).toBe(true);
    expect(result.issues.some((issue) => issue.code === "hsts_scope")).toBe(true);
  });

  it("skips the asset cache block when /assets/ collides with a proxy prefix", () => {
    const result = build({
      apiPrefix: "/assets/",
      apiUpstream: "http://127.0.0.1:3000",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const occurrences = result.report.match(/location \^~ \/assets\//g) ?? [];
    expect(occurrences).toHaveLength(1);
    expect(result.warnings.some((issue) => issue.code === "assets_conflict")).toBe(true);
    expect(result.report).toContain("proxy_pass http://127.0.0.1:3000;");
    expect(result.report).not.toContain("max-age=31536000");
  });

  it("handles disabled features, IPv6 upstreams, and Unicode input safely", () => {
    const minimal = build({
      securityHeaders: false,
      gzip: false,
      staticCaching: false,
      serverName: "example.com, www.example.com",
      appRoot: "/srv/dist",
      listenPort: 8080,
      uploadSizeMb: 1,
    });
    expect(minimal.ok).toBe(true);
    if (!minimal.ok) return;

    expect(minimal.report).toContain("server_name example.com www.example.com;");
    expect(minimal.report).toContain("listen 8080;");
    expect(minimal.report).not.toContain("gzip on;");
    expect(minimal.report).not.toContain("location ^~ /assets/");
    expect(minimal.issues.some((issue) => issue.code === "no_static_caching")).toBe(true);
    expect(minimal.report).toContain("try_files $uri $uri/ /index.html;");

    const ipv6 = build({
      wsPath: "/socket/",
      wsUpstream: "http://[::1]:8080",
      apiPrefix: "/api/",
      apiUpstream: "http://localhost:3000",
    });
    expect(ipv6.ok).toBe(true);
    if (!ipv6.ok) return;
    expect(ipv6.report).toContain("proxy_pass http://[::1]:8080;");
    expect(ipv6.report).toContain("proxy_pass http://localhost:3000;");
    expect(ipv6.report).toContain("location ^~ /socket/ {");

    const unicodeName = build({ serverName: "exämple.com" });
    expect(unicodeName.ok).toBe(false);
    if (!unicodeName.ok) expect(unicodeName.field).toBe("serverName");

    const unicodePath = build({ appRoot: "/var/www/café/dist" });
    expect(unicodePath.ok).toBe(false);
    if (!unicodePath.ok) expect(unicodePath.field).toBe("appRoot");

    const emptyApi = build({ apiPrefix: "   ", apiUpstream: "not-a-url" });
    expect(emptyApi.ok).toBe(true);
    if (emptyApi.ok) expect(emptyApi.report).not.toContain("proxy_pass");
  });

  it("normalizes partial and malformed shared state", () => {
    const defaults = normalizeOptions(null);
    expect(defaults).toEqual(DEFAULT_OPTIONS);

    const junk = normalizeOptions({
      serverName: 42,
      listenPort: "443",
      uploadSizeMb: Number.NaN,
      tls: true,
      cs: true,
      apiPrefix: "/api/",
    });
    expect(junk.serverName).toBe(DEFAULT_OPTIONS.serverName);
    expect(junk.listenPort).toBe(DEFAULT_OPTIONS.listenPort);
    expect(junk.uploadSizeMb).toBe(DEFAULT_OPTIONS.uploadSizeMb);
    expect(junk.tls).toBe(true);
    expect(junk.csp).toBe(DEFAULT_OPTIONS.csp);
    expect(junk.apiPrefix).toBe("/api/");

    const restored = normalizeOptions({ ...EXAMPLE_OPTIONS, listenPort: 443.9 });
    expect(restored.listenPort).toBe(443);
    expect(restored.apiUpstream).toBe(EXAMPLE_OPTIONS.apiUpstream);

    const fromArray = normalizeOptions([1, 2, 3]);
    expect(fromArray).toEqual(DEFAULT_OPTIONS);
  });
});
