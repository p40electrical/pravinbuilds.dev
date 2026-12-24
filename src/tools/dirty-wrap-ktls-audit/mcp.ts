import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import {
  checkCombinedInputBytes,
  fail,
  ok,
  readArguments,
  readBoolean,
  readEnum,
  readString,
  readStringArray,
} from "../../lib/mcp-contract.ts";
import {
  type AuditFinding,
  type AuditOptions,
  type AuditStats,
  buildAuditBundle,
  DEFAULT_MODPROBE_DIRS,
  DEFAULT_OPTIONS,
  type HostProfile,
  MAX_MODPROBE_DIRS,
} from "./logic.ts";

const MAX_INPUT_BYTES = 131_072;
const PROFILES: readonly HostProfile[] = ["generic", "ci-runner", "container-host"];

export interface DirtyWrapAuditMcpOutput {
  script: string;
  scriptBytes: number;
  findings: AuditFinding[];
  summary: AuditStats;
  report: string;
  json: string;
}

export const toolDefinition: McpToolDefinition<DirtyWrapAuditMcpOutput> = {
  name: "dirty_wrap_ktls_audit",
  slug: "dirty-wrap-ktls-audit",
  description:
    "Generate a read-only Bash host scanner for Dirty Wrap (CVE-2026-145930) that checks Linux kTLS kernel ranges, loaded tls and bonding modules, weak blacklist tls rules versus install tls /bin/false, and Docker escape exposure. Also triages pasted script output or raw uname, lsmod, modprobe.d, and Docker evidence into prioritized findings.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      profile: {
        type: "string",
        enum: ["generic", "ci-runner", "container-host"],
        default: "generic",
        description:
          "Host profile. ci-runner and container-host escalate loaded kTLS on a vulnerable kernel to critical.",
      },
      modprobeDirs: {
        type: "array",
        maxItems: MAX_MODPROBE_DIRS,
        items: { type: "string", description: "Absolute modprobe.d directory." },
        description: "modprobe.d directories scanned for blacklist tls and install tls rules.",
      },
      dockerSocket: {
        type: "string",
        default: "/var/run/docker.sock",
        description: "Absolute path to the Docker socket checked by the script.",
      },
      checkKernel: {
        type: "boolean",
        default: true,
        description: "Include the uname -r kernel range check in the script.",
      },
      checkModules: {
        type: "boolean",
        default: true,
        description:
          "Include the lsmod, /proc/modules, and /proc/net/tls_stat checks in the script.",
      },
      checkModprobe: {
        type: "boolean",
        default: true,
        description: "Include the modprobe.d blacklist versus install tls /bin/false check.",
      },
      checkDocker: {
        type: "boolean",
        default: true,
        description: "Include Docker socket, daemon, container, and privileged-container checks.",
      },
      evidence: {
        type: "string",
        default: "",
        description:
          "Optional pasted evidence to triage: report lines like [HIGH] KERNEL_VULNERABLE 6.8.0-45-generic :: message, or raw sections headed ### uname -r, ### lsmod, ### /etc/modprobe.d/dirtywrap.conf, ### docker ps, ### docker inspect, ### /var/run/docker.sock.",
      },
    },
    additionalProperties: false,
  },
  annotations: {
    title: "Dirty Wrap kTLS Audit Script",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const args = readArguments(input);
    if (!args.ok) return args;

    const profile = readEnum(args.args, "profile", PROFILES, "generic");
    if (!profile.ok) return profile;

    const modprobeDirs = readStringArray(args.args, "modprobeDirs", {
      defaultValue: [...DEFAULT_MODPROBE_DIRS],
      maxItems: MAX_MODPROBE_DIRS,
      maxLength: 200,
    });
    if (!modprobeDirs.ok) return modprobeDirs;

    const dockerSocket = readString(args.args, "dockerSocket", {
      defaultValue: DEFAULT_OPTIONS.dockerSocket,
      maxLength: 200,
    });
    if (!dockerSocket.ok) return dockerSocket;

    const checkKernel = readBoolean(args.args, "checkKernel", true);
    if (!checkKernel.ok) return checkKernel;

    const checkModules = readBoolean(args.args, "checkModules", true);
    if (!checkModules.ok) return checkModules;

    const checkModprobe = readBoolean(args.args, "checkModprobe", true);
    if (!checkModprobe.ok) return checkModprobe;

    const checkDocker = readBoolean(args.args, "checkDocker", true);
    if (!checkDocker.ok) return checkDocker;

    const evidence = readString(args.args, "evidence", { defaultValue: "" });
    if (!evidence.ok) return evidence;

    const tooLarge = checkCombinedInputBytes(
      [
        { field: "evidence", value: evidence.value },
        { field: "dockerSocket", value: dockerSocket.value },
        { field: "modprobeDirs", value: modprobeDirs.value.join("\n") },
      ],
      MAX_INPUT_BYTES,
    );
    if (tooLarge) return tooLarge;

    const options: AuditOptions = {
      profile: profile.value,
      modprobeDirs: modprobeDirs.value,
      dockerSocket: dockerSocket.value,
      checkKernel: checkKernel.value,
      checkModules: checkModules.value,
      checkModprobe: checkModprobe.value,
      checkDocker: checkDocker.value,
    };

    const bundle = buildAuditBundle(options, evidence.value);
    if (!bundle.ok) {
      return fail(bundle.error ?? "Invalid audit options.", {
        field: bundle.issues[0]?.field,
      });
    }

    return ok(
      {
        script: bundle.script,
        scriptBytes: bundle.scriptBytes,
        findings: bundle.triage.findings,
        summary: bundle.triage.stats,
        report: bundle.triage.report,
        json: bundle.triage.json,
      },
      {
        critical: bundle.triage.stats.critical,
        high: bundle.triage.stats.high,
        warn: bundle.triage.stats.warn,
        info: bundle.triage.stats.info,
        findings: bundle.triage.stats.findings,
        okChecks: bundle.triage.stats.okChecks,
        scriptBytes: bundle.scriptBytes,
        truncated: bundle.triage.stats.truncated,
      },
    );
  },
};
