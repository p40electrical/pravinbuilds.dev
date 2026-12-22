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
  type AuditProfile,
  type AuditStats,
  buildAuditBundle,
  DEFAULT_MODULE_DIRS,
  MAX_MODULE_DIRS,
  type PackageManager,
} from "./logic.ts";

const MAX_INPUT_BYTES = 131_072;
const PROFILES: readonly AuditProfile[] = ["generic", "f5-bigip"];
const PACKAGE_MANAGERS: readonly PackageManager[] = ["auto", "rpm", "dpkg"];

export interface PamAuditMcpOutput {
  script: string;
  scriptBytes: number;
  findings: AuditFinding[];
  summary: AuditStats;
  report: string;
}

export const toolDefinition: McpToolDefinition<PamAuditMcpOutput> = {
  name: "pam_ld_preload_audit",
  slug: "pam-ld-preload-audit",
  description:
    "Generate a read-only POSIX shell script that audits Linux PAM configs, /etc/ld.so.preload, package integrity with rpm -V or dpkg --verify, and unowned .so files. Also triages pasted PAM, preload, package, and unowned-library evidence into findings with line numbers.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      profile: {
        type: "string",
        enum: ["generic", "f5-bigip"],
        default: "generic",
        description: "Host profile. f5-bigip enables the stock F5 BIG-IP allowlist by default.",
      },
      packageManager: {
        type: "string",
        enum: ["auto", "rpm", "dpkg"],
        default: "auto",
        description: "Package manager used for integrity and ownership checks.",
      },
      pamDir: {
        type: "string",
        default: "/etc/pam.d",
        description: "Absolute PAM configuration directory on the host.",
      },
      moduleDirs: {
        type: "array",
        maxItems: MAX_MODULE_DIRS,
        items: { type: "string", description: "Absolute PAM module directory." },
        description: "PAM module directories to scan for unowned .so files.",
      },
      preloadFile: {
        type: "string",
        default: "/etc/ld.so.preload",
        description: "Absolute path to the dynamic loader preload file.",
      },
      allowF5Stock: {
        type: "boolean",
        description:
          "Allow the exact stock F5 BIG-IP mcp_notify_passwdc line. Defaults to true for the f5-bigip profile, false otherwise.",
      },
      checkPreload: {
        type: "boolean",
        default: true,
        description: "Include the ld.so.preload check in the script.",
      },
      checkPackages: {
        type: "boolean",
        default: true,
        description: "Include rpm -V pam or dpkg --verify package checks in the script.",
      },
      checkUnowned: {
        type: "boolean",
        default: true,
        description: "Include unowned .so and lure-filename checks in the script.",
      },
      evidence: {
        type: "string",
        default: "",
        description:
          "Optional pasted evidence to triage: PAM lines with optional ### /etc/pam.d/<service> headers, ld.so.preload entries under ### /etc/ld.so.preload, rpm -V output, dpkg --verify output, unowned .so paths, or [HIGH]/[WARN]/[INFO] report lines from the script.",
      },
    },
    additionalProperties: false,
  },
  annotations: {
    title: "Linux PAM & ld.so.preload Audit Script",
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

    const packageManager = readEnum(args.args, "packageManager", PACKAGE_MANAGERS, "auto");
    if (!packageManager.ok) return packageManager;

    const pamDir = readString(args.args, "pamDir", {
      defaultValue: "/etc/pam.d",
      maxLength: 200,
    });
    if (!pamDir.ok) return pamDir;

    const preloadFile = readString(args.args, "preloadFile", {
      defaultValue: "/etc/ld.so.preload",
      maxLength: 200,
    });
    if (!preloadFile.ok) return preloadFile;

    const moduleDirs = readStringArray(args.args, "moduleDirs", {
      defaultValue: [...DEFAULT_MODULE_DIRS],
      maxItems: MAX_MODULE_DIRS,
      maxLength: 200,
    });
    if (!moduleDirs.ok) return moduleDirs;

    const allowF5Stock = readBoolean(args.args, "allowF5Stock", profile.value === "f5-bigip");
    if (!allowF5Stock.ok) return allowF5Stock;

    const checkPreload = readBoolean(args.args, "checkPreload", true);
    if (!checkPreload.ok) return checkPreload;

    const checkPackages = readBoolean(args.args, "checkPackages", true);
    if (!checkPackages.ok) return checkPackages;

    const checkUnowned = readBoolean(args.args, "checkUnowned", true);
    if (!checkUnowned.ok) return checkUnowned;

    const evidence = readString(args.args, "evidence", { defaultValue: "" });
    if (!evidence.ok) return evidence;

    const tooLarge = checkCombinedInputBytes(
      [
        { field: "evidence", value: evidence.value },
        { field: "pamDir", value: pamDir.value },
        { field: "preloadFile", value: preloadFile.value },
        { field: "moduleDirs", value: moduleDirs.value.join("\n") },
      ],
      MAX_INPUT_BYTES,
    );
    if (tooLarge) return tooLarge;

    const options: AuditOptions = {
      profile: profile.value,
      packageManager: packageManager.value,
      pamDir: pamDir.value,
      moduleDirs: moduleDirs.value,
      preloadFile: preloadFile.value,
      allowF5Stock: allowF5Stock.value,
      checkPreload: checkPreload.value,
      checkPackages: checkPackages.value,
      checkUnowned: checkUnowned.value,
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
      },
      {
        high: bundle.triage.stats.high,
        warn: bundle.triage.stats.warn,
        info: bundle.triage.stats.info,
        findings: bundle.triage.stats.findings,
        scriptBytes: bundle.scriptBytes,
        truncated: bundle.triage.stats.truncated,
      },
    );
  },
};
