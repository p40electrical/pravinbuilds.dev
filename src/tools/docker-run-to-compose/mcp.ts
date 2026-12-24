import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import {
  checkInputBytes,
  fail,
  ok,
  readArguments,
  readBoolean,
  readString,
} from "../../lib/mcp-contract.ts";
import { convertDockerRunToCompose } from "./logic.ts";

const MAX_INPUT_BYTES = 65_536;

export interface ComposeMcpOutput {
  yaml: string;
  notes: string[];
}

export const toolDefinition: McpToolDefinition<ComposeMcpOutput> = {
  name: "docker_run_to_compose",
  slug: "docker-run-to-compose",
  description:
    "Convert one or more docker run commands into a Compose Spec docker-compose.yml file. Maps ports, volumes, mounts, environment variables, restart policies, networks, health checks, logging, and resource limits, and returns YAML plus conversion notes. Limit 64 KB input.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      command: {
        type: "string",
        description:
          "One or more docker run commands, separated by newlines. Backslash line continuations are supported. Each command becomes one service.",
      },
      includeVersion: {
        type: "boolean",
        default: false,
        description:
          'Add the obsolete top-level version: "3.8" key for legacy Compose v1 files. Omit for Compose v2.',
      },
      longVolumes: {
        type: "boolean",
        default: false,
        description:
          "Emit long-syntax volume entries (type, source, target, read_only) instead of short source:target strings.",
      },
    },
    required: ["command"],
    additionalProperties: false,
  },
  annotations: {
    title: "Docker Run to Compose Converter",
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

    const tooLarge = checkInputBytes(command.value, MAX_INPUT_BYTES, "command");
    if (tooLarge) return tooLarge;

    const includeVersion = readBoolean(args.args, "includeVersion", false);
    if (!includeVersion.ok) return includeVersion;

    const longVolumes = readBoolean(args.args, "longVolumes", false);
    if (!longVolumes.ok) return longVolumes;

    const result = convertDockerRunToCompose(command.value, {
      includeVersion: includeVersion.value,
      longVolumes: longVolumes.value,
    });
    if (!result.ok) {
      return fail(result.error, {
        line: result.line,
        column: result.column,
        field: "command",
      });
    }

    return ok(
      { yaml: result.data, notes: result.notes },
      {
        services: result.stats.services,
        namedVolumes: result.stats.namedVolumes,
        externalNetworks: result.stats.externalNetworks,
        notes: result.stats.notes,
        lines: result.stats.lines,
      },
    );
  },
};
