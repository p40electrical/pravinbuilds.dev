import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import {
  checkCombinedInputBytes,
  fail,
  ok,
  readArguments,
  readString,
} from "../../lib/mcp-contract.ts";
import {
  type AuditFinding,
  type AuditSummary,
  auditSsh,
  MAX_INPUT_CHARS,
  parseFilesText,
  type Verdict,
} from "./logic.ts";

const MAX_INPUT_BYTES = 131_072;

export interface OpensshPqAuditMcpOutput {
  verdict: Verdict;
  verdictText: string;
  summary: AuditSummary;
  findings: AuditFinding[];
  report: string;
  script: string;
}

export const toolDefinition: McpToolDefinition<OpensshPqAuditMcpOutput> = {
  name: "openssh_post_quantum_migration_auditor",
  slug: "openssh-post-quantum-migration-auditor",
  description:
    "Audit OpenSSH 10.6 post-quantum migration inputs: ssh -V output, ssh -Q key output, and SSH files (known_hosts, authorized_keys, ssh_config, sshd_config) separated by '### file: <name>' headers. Flags ssh-mldsa44-ed25519 lines in known_hosts that break ssh-keygen -R on pre-10.6 clients, experimental 10.4/10.5 @openssh.com keys, classical Ed25519 fallback in authorized_keys, and HostKeyAlgorithms ordering. Returns findings with line numbers and a dry-run-first bash fix script. Do not send private keys.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      files: {
        type: "string",
        default: "",
        description:
          "SSH file content, separated by lines like '### file: ~/.ssh/known_hosts' before each file. Supports known_hosts, authorized_keys, ssh_config, and sshd_config. Private key content is flagged and never echoed, but omit private keys anyway.",
      },
      clientVersion: {
        type: "string",
        default: "",
        description: "Output of ssh -V, for example 'OpenSSH_10.5p1 Ubuntu-6ubuntu0.1'.",
      },
      sshQKey: {
        type: "string",
        default: "",
        description: "Output of ssh -Q key, one algorithm per line.",
      },
    },
    required: ["files"],
    additionalProperties: false,
  },
  annotations: {
    title: "OpenSSH 10.6 ssh-mldsa44-ed25519 Migration Auditor",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const args = readArguments(input);
    if (!args.ok) return args;

    const files = readString(args.args, "files", { defaultValue: "" });
    if (!files.ok) return files;

    const clientVersion = readString(args.args, "clientVersion", {
      defaultValue: "",
      maxLength: 200,
    });
    if (!clientVersion.ok) return clientVersion;

    const sshQKey = readString(args.args, "sshQKey", {
      defaultValue: "",
      maxLength: 16_384,
    });
    if (!sshQKey.ok) return sshQKey;

    const tooLarge = checkCombinedInputBytes(
      [
        { field: "files", value: files.value },
        { field: "clientVersion", value: clientVersion.value },
        { field: "sshQKey", value: sshQKey.value },
      ],
      MAX_INPUT_BYTES,
    );
    if (tooLarge) return tooLarge;

    if (!files.value.trim()) {
      return fail(
        "Provide at least one SSH file in files, separated by '### file: <name>' headers, or as a single known_hosts, authorized_keys, or ssh_config body.",
        { field: "files" },
      );
    }

    const parsed = parseFilesText(files.value);
    if (!parsed.ok) return fail(parsed.error ?? "Invalid SSH files.", { field: "files" });

    if (files.value.length > MAX_INPUT_CHARS) {
      return fail(`files is over the ${MAX_INPUT_CHARS}-character limit.`, { field: "files" });
    }

    const result = auditSsh(parsed.files, {
      clientVersion: clientVersion.value,
      sshQKey: sshQKey.value,
    });
    if (!result.ok) return fail(result.error, { field: "files" });

    return ok(
      {
        verdict: result.verdict,
        verdictText: result.verdictText,
        summary: result.summary,
        findings: result.findings,
        report: result.report,
        script: result.script,
      },
      {
        verdict: result.verdict,
        critical: result.summary.critical,
        high: result.summary.high,
        medium: result.summary.medium,
        low: result.summary.low,
        findings: result.summary.findings,
        files: result.summary.files,
      },
    );
  },
};
