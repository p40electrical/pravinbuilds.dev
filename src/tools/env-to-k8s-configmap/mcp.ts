import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import {
  checkInputBytes,
  fail,
  ok,
  readArguments,
  readEnum,
  readString,
} from "../../lib/mcp-contract.ts";
import {
  convertEnv,
  DEFAULT_OPTIONS,
  ENCODING_FORMATS,
  type EncodingFormat,
  MAX_INPUT_BYTES,
  OUTPUT_TARGETS,
  type OutputTarget,
  SNIPPET_KINDS,
  type SnippetKind,
} from "./logic.ts";

export const toolDefinition: McpToolDefinition<string> = {
  name: "env_to_k8s_configmap",
  slug: "env-to-k8s-configmap",
  description:
    "Convert .env text into Kubernetes ConfigMap and/or Secret YAML. Parses comments, export prefixes, quotes, escapes, and multiline values; reports invalid keys and syntax with line and column; validates DNS-1123 resource names and namespaces; optionally splits secret-like keys and credential values into a Secret; emits exact UTF-8 base64 data (never a trailing newline) or stringData; and appends an envFrom or individual valueFrom Deployment snippet. Secrets stay in the local stdio process and are never sent to a remote endpoint.",
  exposure: "stdio-only",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      envText: {
        type: "string",
        description:
          'Contents of a .env file. Supports # comments, export KEY=value, single/double quotes, \\n \\r \\t \\\\ \\" \\$ escapes, inline comments after whitespace, multiline quoted values, CRLF, and a BOM. Capped at 1 MiB (1,048,576 UTF-8 bytes).',
      },
      name: {
        type: "string",
        maxLength: 63,
        default: DEFAULT_OPTIONS.name,
        description:
          "Kubernetes DNS-1123 label for the ConfigMap or Secret (lowercase letters, digits, hyphens; at most 63 characters). In split mode the Secret is named <name>-secret, shortened if needed.",
      },
      namespace: {
        type: "string",
        maxLength: 63,
        default: "",
        description:
          "Optional Kubernetes namespace as a DNS-1123 label. Omit or pass an empty string to leave metadata.namespace out.",
      },
      target: {
        type: "string",
        enum: [...OUTPUT_TARGETS],
        default: DEFAULT_OPTIONS.target,
        description:
          '"configmap" emits a ConfigMap, "secret" emits a Secret, and "split" sends secret-like keys and credential values to a Secret while keeping the rest in a ConfigMap.',
      },
      secretFormat: {
        type: "string",
        enum: [...ENCODING_FORMATS],
        default: DEFAULT_OPTIONS.secretFormat,
        description:
          '"stringData" (plain text, Kubernetes encodes on write) or "data" (base64 of exact UTF-8 bytes, no trailing newline added). Ignored for target "configmap".',
      },
      snippet: {
        type: "string",
        enum: [...SNIPPET_KINDS],
        default: DEFAULT_OPTIONS.snippet,
        description:
          '"envFrom" appends a Deployment using configMapRef/secretRef, "valueFrom" appends one env entry per key using configMapKeyRef/secretKeyRef, and "none" emits manifests only.',
      },
      envPrefix: {
        type: "string",
        maxLength: 63,
        default: "",
        description:
          "Optional envFrom prefix applied to every injected key (for example APP_). Must start with a letter or underscore and contain only letters, digits, and underscores; ignored for other snippets.",
      },
    },
    required: ["envText"],
    additionalProperties: false,
  },
  annotations: {
    title: "Env to Kubernetes ConfigMap & Secret YAML",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const argsResult = readArguments(input);
    if (!argsResult.ok) return argsResult;
    const args = argsResult.args;

    const envText = readString(args, "envText", { required: true });
    if (!envText.ok) return envText;
    const name = readString(args, "name", { maxLength: 63, defaultValue: DEFAULT_OPTIONS.name });
    if (!name.ok) return name;
    const namespace = readString(args, "namespace", {
      maxLength: 63,
      defaultValue: DEFAULT_OPTIONS.namespace,
    });
    if (!namespace.ok) return namespace;
    const target = readEnum<OutputTarget>(args, "target", OUTPUT_TARGETS, DEFAULT_OPTIONS.target);
    if (!target.ok) return target;
    const secretFormat = readEnum<EncodingFormat>(
      args,
      "secretFormat",
      ENCODING_FORMATS,
      DEFAULT_OPTIONS.secretFormat,
    );
    if (!secretFormat.ok) return secretFormat;
    const snippet = readEnum<SnippetKind>(args, "snippet", SNIPPET_KINDS, DEFAULT_OPTIONS.snippet);
    if (!snippet.ok) return snippet;
    const envPrefix = readString(args, "envPrefix", {
      maxLength: 63,
      defaultValue: DEFAULT_OPTIONS.envPrefix,
    });
    if (!envPrefix.ok) return envPrefix;

    const tooLarge = checkInputBytes(envText.value, MAX_INPUT_BYTES, "envText");
    if (tooLarge) return tooLarge;

    const result = convertEnv(envText.value, {
      name: name.value,
      namespace: namespace.value,
      target: target.value,
      secretFormat: secretFormat.value,
      snippet: snippet.value,
      envPrefix: envPrefix.value,
    });
    if (!result.ok) {
      return fail(result.error, {
        code: result.code,
        field: result.field,
        line: result.line,
        column: result.column,
      });
    }

    return ok(JSON.stringify(result, null, 2), {
      target: result.options.target,
      secretFormat: result.options.secretFormat,
      configKeys: result.stats.configKeys,
      secretKeys: result.stats.secretKeys,
      documents: result.stats.documents,
      base64Values: result.stats.base64Values,
      warnings: result.stats.warnings,
    });
  },
};
