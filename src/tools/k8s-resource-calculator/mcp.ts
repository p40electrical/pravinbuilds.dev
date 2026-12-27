import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import {
  checkCombinedInputBytes,
  fail,
  ok,
  readArguments,
  readEnum,
  readString,
} from "../../lib/mcp-contract.ts";
import { analyzeResources, MAX_MANIFEST_CHARS, MAX_QUANTITY_LINES, type Mode } from "./logic.ts";

const MAX_INPUT_BYTES = 131_072;

export const toolDefinition: McpToolDefinition<string> = {
  name: "k8s_resource_calculator",
  slug: "k8s-resource-calculator",
  description:
    "Parse Kubernetes resource quantities and YAML manifests. Converts CPU to millicores and cores and memory to bytes, MiB, and MB (flagging millibyte values such as memory: 512m, invalid MB/K suffixes, and sub-millicore CPU), sums pod requests and limits including sidecars and the init peak, reports the QoS class, checks requests against limits, and optionally estimates replicas against node allocatable CPU and memory. Maximum 131,072 input bytes.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      mode: {
        type: "string",
        enum: ["manifest", "quantity"],
        description:
          "Input mode. manifest parses a Pod or workload YAML (Pod, Deployment, StatefulSet, DaemonSet, ReplicaSet, Job, CronJob); quantity converts one quantity per line such as 250m or 512Mi. Defaults to manifest when manifest is set.",
      },
      manifest: {
        type: "string",
        description:
          "Kubernetes Pod or workload YAML manifest. Maximum 100,000 characters; one YAML document only.",
      },
      quantities: {
        type: "string",
        description: `Lines of resource quantities, optionally labeled cpu: or memory: (for example "cpu: 250m" or "memory: 512Mi"). Maximum ${MAX_QUANTITY_LINES} lines.`,
      },
      replicas: {
        type: "string",
        description:
          "Optional replica count override for manifest mode (whole number 1-100000). Defaults to spec.replicas when present, otherwise 1.",
      },
      nodeCpu: {
        type: "string",
        description:
          "Optional node allocatable CPU for the pod fit estimate, such as 8 or 8000m. Requests are used for bin-packing.",
      },
      nodeMemory: {
        type: "string",
        description:
          "Optional node allocatable memory for the pod fit estimate, such as 16Gi or 32000M.",
      },
    },
    additionalProperties: false,
  },
  annotations: {
    title: "Kubernetes CPU and Memory Calculator",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const args = readArguments(input);
    if (!args.ok) return args;

    const mode = readEnum<Mode>(args.args, "mode", ["manifest", "quantity"], "manifest");
    if (!mode.ok) return mode;
    const manifest = readString(args.args, "manifest", { maxLength: MAX_MANIFEST_CHARS });
    if (!manifest.ok) return manifest;
    const quantities = readString(args.args, "quantities", { maxLength: MAX_MANIFEST_CHARS });
    if (!quantities.ok) return quantities;
    const replicas = readString(args.args, "replicas", { maxLength: 16 });
    if (!replicas.ok) return replicas;
    const nodeCpu = readString(args.args, "nodeCpu", { maxLength: 64 });
    if (!nodeCpu.ok) return nodeCpu;
    const nodeMemory = readString(args.args, "nodeMemory", { maxLength: 64 });
    if (!nodeMemory.ok) return nodeMemory;

    const tooLarge = checkCombinedInputBytes(
      [
        { field: "manifest", value: manifest.value },
        { field: "quantities", value: quantities.value },
      ],
      MAX_INPUT_BYTES,
    );
    if (tooLarge) return tooLarge;

    if (mode.value === "manifest" && manifest.value.trim() === "") {
      return fail('"manifest" is required when mode is "manifest".', { field: "manifest" });
    }
    if (mode.value === "quantity" && quantities.value.trim() === "") {
      return fail('"quantities" is required when mode is "quantity".', { field: "quantities" });
    }

    const result = analyzeResources({
      mode: mode.value,
      manifest: manifest.value,
      quantities: quantities.value,
      options: {
        replicas: replicas.value,
        nodeCpu: nodeCpu.value,
        nodeMemory: nodeMemory.value,
      },
    });
    if (!result.ok) {
      return fail(result.error, {
        field: result.field,
        line: result.line,
        column: result.column,
      });
    }
    const stats = result.stats;
    return ok(result.jsonText, {
      mode: stats.mode,
      errors: stats.errors,
      warnings: stats.warnings,
      infos: stats.infos,
      blocked: stats.blocked,
      ...(stats.containers !== undefined ? { containers: stats.containers } : {}),
      ...(stats.qos !== undefined ? { qos: stats.qos } : {}),
      ...(stats.replicas !== undefined ? { replicas: stats.replicas } : {}),
      ...(stats.rows !== undefined ? { rows: stats.rows } : {}),
      ...(stats.cpuRequestMillis !== undefined ? { cpuRequestMillis: stats.cpuRequestMillis } : {}),
      ...(stats.memRequestBytes !== undefined ? { memRequestBytes: stats.memRequestBytes } : {}),
    });
  },
};
