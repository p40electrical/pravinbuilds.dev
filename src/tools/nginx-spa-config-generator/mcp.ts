import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import {
  checkCombinedInputBytes,
  fail,
  ok,
  readArguments,
  readBoolean,
  readInteger,
  readString,
} from "../../lib/mcp-contract.ts";
import {
  type ConfigFile,
  type ConfigIssue,
  DEFAULT_OPTIONS,
  generateNginxConfig,
  type SpaConfigOptions,
} from "./logic.ts";

const MAX_INPUT_BYTES = 65_536;

type NginxConfigOutput = {
  files: ConfigFile[];
  report: string;
  checks: string[];
  issues: ConfigIssue[];
  serverNames: string[];
  locations: string[];
  options: SpaConfigOptions;
};

export const toolDefinition: McpToolDefinition<NginxConfigOutput> = {
  name: "nginx_spa_config_generator",
  slug: "nginx-spa-config-generator",
  description:
    "Generate a production Nginx server block and snippets for a React or Vite single-page app: try_files history fallback, TLS redirect, API and WebSocket proxy headers, security headers, CSP, gzip, and static asset caching. Values are allowlist-validated to block config injection. Input is capped at 64 KB.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      serverName: {
        type: "string",
        description:
          "One or more comma-separated domain names, for example app.example.com or www.example.com, example.com. A leading *. wildcard is allowed.",
        default: DEFAULT_OPTIONS.serverName,
      },
      appRoot: {
        type: "string",
        description:
          "Absolute path to the built SPA files on the server, for example /var/www/app/dist.",
        default: DEFAULT_OPTIONS.appRoot,
      },
      listenPort: {
        type: "integer",
        description: "HTTP listen port for the non-TLS server block. Defaults to 80.",
        minimum: 1,
        maximum: 65535,
        default: DEFAULT_OPTIONS.listenPort,
      },
      tls: {
        type: "boolean",
        description:
          "When true, emit an HTTPS server on 443 with http2, an HTTP-to-HTTPS redirect, an ACME challenge location, and HSTS. Defaults to false.",
        default: DEFAULT_OPTIONS.tls,
      },
      tlsChainFile: {
        type: "string",
        description: "Absolute path to the TLS chain file when tls is true.",
        default: DEFAULT_OPTIONS.tlsChainFile,
      },
      tlsPrivateFile: {
        type: "string",
        description: "Absolute path to the TLS private file when tls is true.",
        default: DEFAULT_OPTIONS.tlsPrivateFile,
      },
      apiPrefix: {
        type: "string",
        description:
          "URL prefix for the API reverse proxy, for example /api/. Leave empty to disable the API location.",
        default: DEFAULT_OPTIONS.apiPrefix,
      },
      apiUpstream: {
        type: "string",
        description:
          "API upstream as http://host[:port] with no path, for example http://127.0.0.1:3000. Required when apiPrefix is set.",
        default: DEFAULT_OPTIONS.apiUpstream,
      },
      wsPath: {
        type: "string",
        description:
          "URL prefix for the WebSocket reverse proxy, for example /ws/. Leave empty to disable the WebSocket location.",
        default: DEFAULT_OPTIONS.wsPath,
      },
      wsUpstream: {
        type: "string",
        description:
          "WebSocket upstream as http://host[:port] with no path, for example http://127.0.0.1:8080. Required when wsPath is set.",
        default: DEFAULT_OPTIONS.wsUpstream,
      },
      uploadSizeMb: {
        type: "integer",
        description: "Value for client_max_body_size in megabytes. Defaults to 10.",
        minimum: 1,
        maximum: 2048,
        default: DEFAULT_OPTIONS.uploadSizeMb,
      },
      securityHeaders: {
        type: "boolean",
        description:
          "Emit the security-headers snippet (nosniff, X-Frame-Options, Referrer-Policy, Permissions-Policy, HSTS with TLS) and include it in each location. Defaults to true.",
        default: DEFAULT_OPTIONS.securityHeaders,
      },
      csp: {
        type: "boolean",
        description:
          "Add a baseline Content-Security-Policy header. Review it before use when the app uses inline scripts or third-party origins. Defaults to false.",
        default: DEFAULT_OPTIONS.csp,
      },
      gzip: {
        type: "boolean",
        description:
          "Emit gzip settings and gzip_types for text, CSS, JavaScript, JSON, XML, and SVG. Defaults to true.",
        default: DEFAULT_OPTIONS.gzip,
      },
      staticCaching: {
        type: "boolean",
        description:
          "Add the immutable /assets/ cache location and a no-cache /index.html location. Defaults to true.",
        default: DEFAULT_OPTIONS.staticCaching,
      },
    },
    required: ["serverName"],
    additionalProperties: false,
  },
  annotations: {
    title: "Generate Nginx SPA reverse proxy config",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const args = readArguments(input);
    if (!args.ok) return args;

    const serverName = readString(args.args, "serverName", {
      required: true,
      maxLength: 32_768,
    });
    if (!serverName.ok) return serverName;

    const appRoot = readString(args.args, "appRoot", {
      defaultValue: DEFAULT_OPTIONS.appRoot,
      maxLength: 32_768,
    });
    if (!appRoot.ok) return appRoot;

    const tlsChainFile = readString(args.args, "tlsChainFile", {
      defaultValue: DEFAULT_OPTIONS.tlsChainFile,
      maxLength: 32_768,
    });
    if (!tlsChainFile.ok) return tlsChainFile;

    const tlsPrivateFile = readString(args.args, "tlsPrivateFile", {
      defaultValue: DEFAULT_OPTIONS.tlsPrivateFile,
      maxLength: 32_768,
    });
    if (!tlsPrivateFile.ok) return tlsPrivateFile;

    const apiPrefix = readString(args.args, "apiPrefix", {
      defaultValue: DEFAULT_OPTIONS.apiPrefix,
      maxLength: 32_768,
    });
    if (!apiPrefix.ok) return apiPrefix;

    const apiUpstream = readString(args.args, "apiUpstream", {
      defaultValue: DEFAULT_OPTIONS.apiUpstream,
      maxLength: 32_768,
    });
    if (!apiUpstream.ok) return apiUpstream;

    const wsPath = readString(args.args, "wsPath", {
      defaultValue: DEFAULT_OPTIONS.wsPath,
      maxLength: 32_768,
    });
    if (!wsPath.ok) return wsPath;

    const wsUpstream = readString(args.args, "wsUpstream", {
      defaultValue: DEFAULT_OPTIONS.wsUpstream,
      maxLength: 32_768,
    });
    if (!wsUpstream.ok) return wsUpstream;

    const listenPort = readInteger(args.args, "listenPort", {
      defaultValue: DEFAULT_OPTIONS.listenPort,
      min: 1,
      max: 65_535,
    });
    if (!listenPort.ok) return listenPort;

    const uploadSizeMb = readInteger(args.args, "uploadSizeMb", {
      defaultValue: DEFAULT_OPTIONS.uploadSizeMb,
      min: 1,
      max: 2048,
    });
    if (!uploadSizeMb.ok) return uploadSizeMb;

    const tls = readBoolean(args.args, "tls", DEFAULT_OPTIONS.tls);
    if (!tls.ok) return tls;

    const securityHeaders = readBoolean(
      args.args,
      "securityHeaders",
      DEFAULT_OPTIONS.securityHeaders,
    );
    if (!securityHeaders.ok) return securityHeaders;

    const csp = readBoolean(args.args, "csp", DEFAULT_OPTIONS.csp);
    if (!csp.ok) return csp;

    const gzip = readBoolean(args.args, "gzip", DEFAULT_OPTIONS.gzip);
    if (!gzip.ok) return gzip;

    const staticCaching = readBoolean(args.args, "staticCaching", DEFAULT_OPTIONS.staticCaching);
    if (!staticCaching.ok) return staticCaching;

    const tooLarge = checkCombinedInputBytes(
      [
        { field: "serverName", value: serverName.value },
        { field: "appRoot", value: appRoot.value },
        { field: "tlsChainFile", value: tlsChainFile.value },
        { field: "tlsPrivateFile", value: tlsPrivateFile.value },
        { field: "apiPrefix", value: apiPrefix.value },
        { field: "apiUpstream", value: apiUpstream.value },
        { field: "wsPath", value: wsPath.value },
        { field: "wsUpstream", value: wsUpstream.value },
      ],
      MAX_INPUT_BYTES,
    );
    if (tooLarge) return tooLarge;

    const result = generateNginxConfig({
      serverName: serverName.value,
      appRoot: appRoot.value,
      listenPort: listenPort.value,
      tls: tls.value,
      tlsChainFile: tlsChainFile.value,
      tlsPrivateFile: tlsPrivateFile.value,
      apiPrefix: apiPrefix.value,
      apiUpstream: apiUpstream.value,
      wsPath: wsPath.value,
      wsUpstream: wsUpstream.value,
      uploadSizeMb: uploadSizeMb.value,
      securityHeaders: securityHeaders.value,
      csp: csp.value,
      gzip: gzip.value,
      staticCaching: staticCaching.value,
    });

    if (!result.ok) {
      return fail(result.error, {
        code: result.code ?? "validation_error",
        field: result.field,
      });
    }

    return ok(
      {
        files: result.files,
        report: result.report,
        checks: result.checks,
        issues: result.issues,
        serverNames: result.serverNames,
        locations: result.locations,
        options: result.options,
      },
      {
        files: result.stats.files,
        lines: result.stats.lines,
        locations: result.stats.locations,
        warnings: result.stats.warnings,
        notes: result.stats.notes,
      },
    );
  },
};
