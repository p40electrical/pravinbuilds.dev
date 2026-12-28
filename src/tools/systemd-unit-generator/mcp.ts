import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import {
  checkCombinedInputBytes,
  ok,
  readArguments,
  readBoolean,
  readEnum,
  readString,
} from "../../lib/mcp-contract.ts";
import {
  DEFAULT_OPTIONS,
  generateSystemdUnit,
  RESTART_POLICIES,
  SERVICE_TYPES,
  type UnitWarning,
} from "./logic.ts";

const MAX_INPUT_BYTES = 65_536;

interface UnitOutput {
  unitFile: string;
  unitPath: string;
  installCommands: string[];
  warnings: UnitWarning[];
}

export const toolDefinition: McpToolDefinition<UnitOutput> = {
  name: "systemd_unit_generator",
  slug: "systemd-unit-generator",
  description:
    "Convert a shell command into a hardened systemd .service unit file ([Unit], [Service], [Install]) with a validated ExecStart, optional User, WorkingDirectory, EnvironmentFile, Restart policy, and review warnings. Does not run or install the unit.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      command: {
        type: "string",
        description:
          "Command to run as a service, for example: NODE_ENV=production node /opt/app/server.js --port 3000. Shell operators like &&, |, and > are rejected.",
      },
      serviceName: {
        type: "string",
        default: DEFAULT_OPTIONS.serviceName,
        description: "Unit name without .service, for example inventory-api.",
      },
      description: {
        type: "string",
        default: "",
        description: "Human-readable Description= for the [Unit] section.",
      },
      user: {
        type: "string",
        default: "",
        description: "Linux user for User=. Empty runs the service as root and adds a warning.",
      },
      group: {
        type: "string",
        default: "",
        description: "Linux group for Group=.",
      },
      workingDirectory: {
        type: "string",
        default: "",
        description: "Absolute path for WorkingDirectory=, for example /opt/inventory-api.",
      },
      restart: {
        type: "string",
        enum: [...RESTART_POLICIES],
        default: DEFAULT_OPTIONS.restart,
        description: "Restart= policy. always and on-success are rejected with Type=oneshot.",
      },
      restartSec: {
        type: "string",
        default: DEFAULT_OPTIONS.restartSec,
        description: "RestartSec= duration such as 5 or 5s. Empty omits the directive.",
      },
      serviceType: {
        type: "string",
        enum: [...SERVICE_TYPES],
        default: DEFAULT_OPTIONS.serviceType,
        description: "Type= value for [Service].",
      },
      environmentFile: {
        type: "string",
        default: "",
        description: "Absolute path for EnvironmentFile=, for example /etc/app/env.",
      },
      environment: {
        type: "string",
        default: "",
        description: "Extra KEY=value lines, one per line. Values from the command prefix win.",
      },
      afterNetwork: {
        type: "boolean",
        default: DEFAULT_OPTIONS.afterNetwork,
        description: "Add After=network-online.target and Wants=network-online.target.",
      },
      hardening: {
        type: "boolean",
        default: DEFAULT_OPTIONS.hardening,
        description: "Add the hardening directive set such as NoNewPrivileges and ProtectSystem.",
      },
      memoryMax: {
        type: "string",
        default: "",
        description: "MemoryMax= value such as 512M, 2G, or 60%.",
      },
    },
    required: ["command"],
    additionalProperties: false,
  },
  annotations: {
    title: "Generate systemd unit file",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const args = readArguments(input);
    if (!args.ok) return args;

    const command = readString(args.args, "command", { required: true });
    if (!command.ok) return command;

    const serviceName = readString(args.args, "serviceName", {
      defaultValue: DEFAULT_OPTIONS.serviceName,
    });
    if (!serviceName.ok) return serviceName;

    const description = readString(args.args, "description", { defaultValue: "" });
    if (!description.ok) return description;

    const user = readString(args.args, "user", { defaultValue: "" });
    if (!user.ok) return user;

    const group = readString(args.args, "group", { defaultValue: "" });
    if (!group.ok) return group;

    const workingDirectory = readString(args.args, "workingDirectory", { defaultValue: "" });
    if (!workingDirectory.ok) return workingDirectory;

    const restart = readEnum(args.args, "restart", RESTART_POLICIES, DEFAULT_OPTIONS.restart);
    if (!restart.ok) return restart;

    const restartSec = readString(args.args, "restartSec", {
      defaultValue: DEFAULT_OPTIONS.restartSec,
    });
    if (!restartSec.ok) return restartSec;

    const serviceType = readEnum(
      args.args,
      "serviceType",
      SERVICE_TYPES,
      DEFAULT_OPTIONS.serviceType,
    );
    if (!serviceType.ok) return serviceType;

    const environmentFile = readString(args.args, "environmentFile", { defaultValue: "" });
    if (!environmentFile.ok) return environmentFile;

    const environment = readString(args.args, "environment", { defaultValue: "" });
    if (!environment.ok) return environment;

    const afterNetwork = readBoolean(args.args, "afterNetwork", DEFAULT_OPTIONS.afterNetwork);
    if (!afterNetwork.ok) return afterNetwork;

    const hardening = readBoolean(args.args, "hardening", DEFAULT_OPTIONS.hardening);
    if (!hardening.ok) return hardening;

    const memoryMax = readString(args.args, "memoryMax", { defaultValue: "" });
    if (!memoryMax.ok) return memoryMax;

    const tooLarge = checkCombinedInputBytes(
      [
        { field: "command", value: command.value },
        { field: "description", value: description.value },
        { field: "workingDirectory", value: workingDirectory.value },
        { field: "environmentFile", value: environmentFile.value },
        { field: "environment", value: environment.value },
      ],
      MAX_INPUT_BYTES,
    );
    if (tooLarge) return tooLarge;

    const result = generateSystemdUnit(command.value, {
      serviceName: serviceName.value,
      description: description.value,
      user: user.value,
      group: group.value,
      workingDirectory: workingDirectory.value,
      restart: restart.value,
      restartSec: restartSec.value,
      serviceType: serviceType.value,
      environmentFile: environmentFile.value,
      environment: environment.value,
      afterNetwork: afterNetwork.value,
      hardening: hardening.value,
      memoryMax: memoryMax.value,
    });

    if (!result.ok) {
      return {
        ok: false,
        error: result.error,
        code: "invalid_input",
        ...(result.line !== undefined ? { line: result.line } : {}),
        ...(result.column !== undefined ? { column: result.column } : {}),
        ...(result.field !== undefined ? { field: result.field } : {}),
      };
    }

    return ok(
      {
        unitFile: result.data,
        unitPath: result.unitPath,
        installCommands: result.installCommands,
        warnings: result.warnings,
      },
      {
        lines: result.stats.lines,
        warnings: result.stats.warnings,
        environmentVariables: result.stats.environmentVariables,
        hardeningDirectives: result.stats.hardeningDirectives,
      },
    );
  },
};
