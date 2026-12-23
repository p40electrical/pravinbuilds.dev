import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import {
  checkCombinedInputBytes,
  fail,
  ok,
  readArguments,
  readBoolean,
  readEnum,
  readInteger,
  readString,
} from "../../lib/mcp-contract.ts";
import {
  type CpuManagerPolicy,
  lintPodResize,
  MAX_MANIFEST_CHARS,
  type SwapBehavior,
} from "./logic.ts";

const MAX_INPUT_BYTES = 131_072;

export const toolDefinition: McpToolDefinition<string> = {
  name: "kubernetes_pod_resize_linter",
  slug: "kubernetes-pod-resize-linter",
  description:
    "Lint a Kubernetes v1.38 Pod or workload manifest against pod-level spec.resources bounds (requests vs the effective aggregate container request including sidecars and the init peak, per-container limits vs the pod-level limit, hugepages), flag LimitedSwap and exclusive-CPU Infeasible resize traps, compare an updated target manifest for resource removal and QoS changes, and generate kubectl patch pod --subresource resize commands with Patch JSON.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      manifest: {
        type: "string",
        description:
          "Current Kubernetes manifest (Pod, Deployment, StatefulSet, DaemonSet, ReplicaSet, Job, or CronJob) as YAML. Maximum 100,000 characters.",
      },
      targetManifest: {
        type: "string",
        description:
          "Optional updated manifest with the same kind, metadata.name, and namespace. Used for resize checks and Patch JSON generation. Maximum 100,000 characters.",
      },
      swapBehavior: {
        type: "string",
        enum: ["NoSwap", "LimitedSwap"],
        description: "Node kubelet memorySwap.swapBehavior. Defaults to NoSwap.",
      },
      cpuManagerPolicy: {
        type: "string",
        enum: ["none", "static"],
        description: "Node CPU manager policy. Defaults to none.",
      },
      exclusiveCpusGate: {
        type: "boolean",
        description:
          "Whether the InPlacePodVerticalScalingExclusiveCPUs feature gate is enabled on the node. Defaults to false.",
      },
      podLevelResourceManagersGate: {
        type: "boolean",
        description:
          "Whether the PodLevelResourceManagers feature gate is enabled on the node. Defaults to false.",
      },
      fullPcpusOnly: {
        type: "boolean",
        description: "Whether the static CPU manager runs with full-pcpus-only. Defaults to false.",
      },
      cpusPerPhysicalCore: {
        type: "integer",
        description:
          "CPUs per physical core for the full-pcpus-only SMT alignment check (1-256). Defaults to 2.",
      },
    },
    required: ["manifest"],
    additionalProperties: false,
  },
  annotations: {
    title: "Kubernetes v1.38 Pod Resize Linter",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const args = readArguments(input);
    if (!args.ok) return args;

    const manifest = readString(args.args, "manifest", {
      required: true,
      maxLength: MAX_MANIFEST_CHARS,
    });
    if (!manifest.ok) return manifest;
    const targetManifest = readString(args.args, "targetManifest", {
      maxLength: MAX_MANIFEST_CHARS,
    });
    if (!targetManifest.ok) return targetManifest;
    const swapBehavior = readEnum<SwapBehavior>(
      args.args,
      "swapBehavior",
      ["NoSwap", "LimitedSwap"],
      "NoSwap",
    );
    if (!swapBehavior.ok) return swapBehavior;
    const cpuManagerPolicy = readEnum<CpuManagerPolicy>(
      args.args,
      "cpuManagerPolicy",
      ["none", "static"],
      "none",
    );
    if (!cpuManagerPolicy.ok) return cpuManagerPolicy;
    const exclusiveCpusGate = readBoolean(args.args, "exclusiveCpusGate", false);
    if (!exclusiveCpusGate.ok) return exclusiveCpusGate;
    const podLevelResourceManagersGate = readBoolean(
      args.args,
      "podLevelResourceManagersGate",
      false,
    );
    if (!podLevelResourceManagersGate.ok) return podLevelResourceManagersGate;
    const fullPcpusOnly = readBoolean(args.args, "fullPcpusOnly", false);
    if (!fullPcpusOnly.ok) return fullPcpusOnly;
    const cpusPerPhysicalCore = readInteger(args.args, "cpusPerPhysicalCore", {
      defaultValue: 2,
      min: 1,
      max: 256,
    });
    if (!cpusPerPhysicalCore.ok) return cpusPerPhysicalCore;

    const tooLarge = checkCombinedInputBytes(
      [
        { field: "manifest", value: manifest.value },
        { field: "targetManifest", value: targetManifest.value },
      ],
      MAX_INPUT_BYTES,
    );
    if (tooLarge) return tooLarge;

    const result = lintPodResize({
      manifest: manifest.value,
      targetManifest: targetManifest.value,
      options: {
        swapBehavior: swapBehavior.value,
        cpuManagerPolicy: cpuManagerPolicy.value,
        exclusiveCpusGate: exclusiveCpusGate.value,
        podLevelResourceManagersGate: podLevelResourceManagersGate.value,
        fullPcpusOnly: fullPcpusOnly.value,
        cpusPerPhysicalCore: cpusPerPhysicalCore.value,
      },
    });
    if (!result.ok) {
      return fail(result.error, {
        field: result.field,
        line: result.line,
        column: result.column,
      });
    }

    const payload = {
      manifest: result.manifest,
      target: result.target,
      findings: result.findings,
      reportText: result.reportText,
      scriptText: result.scriptText,
      patchJsonText: result.patchJsonText,
      patch: result.patch,
      stats: result.stats,
    };
    return ok(JSON.stringify(payload, null, 2), {
      blocked: result.stats.blocked,
      errors: result.stats.errors,
      warnings: result.stats.warnings,
      infos: result.stats.infos,
      targetProvided: result.stats.targetProvided,
      changesDetected: result.stats.changesDetected,
      qos: result.stats.qos,
      targetQos: result.stats.targetQos,
      containers: result.stats.containers,
    });
  },
};
