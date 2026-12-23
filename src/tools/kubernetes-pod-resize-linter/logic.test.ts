import { describe, expect, it } from "vitest";
import {
  lintPodResize,
  MAX_MANIFEST_CHARS,
  SAMPLE_MANIFEST,
  SAMPLE_OPTIONS,
  SAMPLE_TARGET_MANIFEST,
} from "./logic";

function expectOk(result: ReturnType<typeof lintPodResize>) {
  if (!result.ok) throw new Error(result.error);
  return result;
}

function codes(result: ReturnType<typeof lintPodResize>): string[] {
  return expectOk(result).findings.map((finding) => finding.code);
}

const POD_CONTAINER_ONLY = `apiVersion: v1
kind: Pod
metadata:
  name: worker
spec:
  containers:
    - name: app
      image: example/app:1
      resources:
        requests:
          cpu: "2"
          memory: 1Gi
        limits:
          cpu: "2"
          memory: 1Gi
`;

describe("kubernetes-pod-resize-linter logic", () => {
  it("flags the sample migration: QoS change, LimitedSwap eligibility, and integer exclusive CPUs", () => {
    const result = expectOk(
      lintPodResize({
        manifest: SAMPLE_MANIFEST,
        targetManifest: SAMPLE_TARGET_MANIFEST,
        options: SAMPLE_OPTIONS,
      }),
    );
    const found = new Set(result.findings.map((finding) => finding.code));
    expect(found.has("qos-class-change")).toBe(true);
    expect(found.has("swap-eligibility-change")).toBe(true);
    expect(found.has("exclusive-cpu-pod-level-integer")).toBe(true);
    expect(found.has("limitedswap-pod-level-no-swap")).toBe(true);
    expect(result.manifest.kind).toBe("Deployment");
    expect(result.manifest.namespace).toBe("shop");
    expect(result.manifest.qos).toBe("Guaranteed");
    expect(result.manifest.podLevelResources).toBe(true);
    expect(result.target?.qos).toBe("Burstable");
    expect(result.target?.swapEligible).toBe(true);
    expect(result.stats.blocked).toBe(true);
    expect(result.stats.errors).toBeGreaterThanOrEqual(3);
    expect(result.stats.changesDetected).toBe(true);
    expect(result.scriptText).toContain("exit 1");
    expect(result.scriptText).toContain("BLOCKED");
    expect(result.reportText).toContain("Verdict: BLOCKED");
    expect(result.reportText).toContain("checkout-api");
    const patch = JSON.parse(result.patchJsonText) as {
      spec: {
        resources: { requests: { cpu: string }; limits: { cpu: string; memory: string } };
        containers: { name: string; resources: { limits: { memory: string } } }[];
      };
    };
    expect(patch.spec.resources.requests.cpu).toBe("3");
    expect(patch.spec.resources.limits.memory).toBe("6Gi");
    expect(patch.spec.containers[0].name).toBe("api");
    expect(patch.spec.containers[0].resources.limits.memory).toBe("6Gi");
    for (const finding of result.findings) {
      if (finding.code !== "container-inherited-limit-restart") {
        expect(finding.line === undefined || finding.line > 0).toBe(true);
      }
    }
  });

  it("allows a valid container-only Guaranteed CPU scale-up and emits the kubectl patch script", () => {
    const target = POD_CONTAINER_ONLY.replaceAll('cpu: "2"', 'cpu: "3"');
    const result = expectOk(
      lintPodResize({
        manifest: POD_CONTAINER_ONLY,
        targetManifest: target,
        options: {
          swapBehavior: "NoSwap",
          cpuManagerPolicy: "static",
          exclusiveCpusGate: true,
          podLevelResourceManagersGate: true,
          fullPcpusOnly: false,
          cpusPerPhysicalCore: 2,
        },
      }),
    );
    expect(result.stats.blocked).toBe(false);
    expect(result.stats.changesDetected).toBe(true);
    expect(result.manifest.qos).toBe("Guaranteed");
    expect(result.findings.some((finding) => finding.severity === "error")).toBe(false);
    expect(result.scriptText).toContain("kubectl patch pod");
    expect(result.scriptText).toContain("--subresource resize");
    expect(result.scriptText).toContain('POD_NAME="${POD_NAME:-worker}"');
    expect(result.patchJsonText).toContain('"cpu": "3"');
    expect(result.reportText).toContain("Verdict: READY");
  });

  it("checks pod-level bounds, aggregate requests with init and sidecars, hugepages, and unsupported resources", () => {
    const bounds = `apiVersion: v1
kind: Pod
metadata:
  name: bounds
spec:
  containers:
    - name: app
      resources:
        requests:
          cpu: 1500m
          memory: 1Gi
        limits:
          cpu: "3"
          memory: 1Gi
  resources:
    requests:
      cpu: 500m
      memory: 1Gi
    limits:
      cpu: "2"
      memory: 2Gi
      ephemeral-storage: 1Gi
`;
    const found = codes(lintPodResize({ manifest: bounds }));
    expect(found).toContain("pod-request-below-aggregate");
    expect(found).toContain("container-limit-above-pod");
    expect(found).toContain("unsupported-pod-resource");

    const huge = `apiVersion: v1
kind: Pod
metadata:
  name: huge
spec:
  containers:
    - name: app
      resources:
        requests:
          cpu: 500m
          memory: 512Mi
          hugepages-2Mi: 64Mi
        limits:
          cpu: 500m
          memory: 512Mi
          hugepages-2Mi: 64Mi
    - name: sidecar
      resources:
        requests:
          cpu: 100m
          memory: 128Mi
          hugepages-2Mi: 64Mi
        limits:
          cpu: 100m
          memory: 128Mi
          hugepages-2Mi: 64Mi
  resources:
    requests:
      cpu: "1"
      memory: 1Gi
      hugepages-2Mi: 64Mi
    limits:
      cpu: 500m
      memory: 2Gi
      hugepages-2Mi: 64Mi
`;
    const hugeCodes = codes(lintPodResize({ manifest: huge }));
    expect(hugeCodes).toContain("hugepages-limit-below-aggregate");
    expect(hugeCodes).toContain("pod-request-limit");

    const sidecarFirst = `apiVersion: v1
kind: Pod
metadata:
  name: sidecar-order
spec:
  initContainers:
    - name: proxy
      restartPolicy: Always
      resources:
        requests:
          cpu: 300m
        limits:
          cpu: 300m
    - name: setup
      resources:
        requests:
          cpu: 800m
        limits:
          cpu: 800m
  containers:
    - name: app
      resources:
        requests:
          cpu: 500m
        limits:
          cpu: 500m
  resources:
    requests:
      cpu: "1"
    limits:
      cpu: "2"
`;
    const sidecarResult = expectOk(lintPodResize({ manifest: sidecarFirst }));
    const sidecarFinding = sidecarResult.findings.find(
      (finding) => finding.code === "pod-request-below-aggregate",
    );
    expect(sidecarFinding).toBeDefined();
    expect(sidecarFinding?.message).toContain("init peak 1100m");
    expect(sidecarFinding?.line).toBeGreaterThan(0);
  });

  it("enforces LimitedSwap resize rules and warns when pod-level memory request equals its limit", () => {
    const base = `apiVersion: v1
kind: Pod
metadata:
  name: swap-pod
spec:
  containers:
    - name: app
      resources:
        requests:
          cpu: 500m
          memory: 1Gi
        limits:
          cpu: "1"
          memory: 2Gi
`;
    const memoryRequest = base.replace("memory: 1Gi", "memory: 1500Mi");
    const requestResult = expectOk(
      lintPodResize({
        manifest: base,
        targetManifest: memoryRequest,
        options: { swapBehavior: "LimitedSwap" },
      }),
    );
    expect(requestResult.findings.some((f) => f.code === "swap-memory-request-change")).toBe(true);
    expect(requestResult.stats.blocked).toBe(true);

    const memoryLimit = base.replace("memory: 2Gi", "memory: 3Gi");
    const limitResult = expectOk(
      lintPodResize({
        manifest: base,
        targetManifest: memoryLimit,
        options: { swapBehavior: "LimitedSwap" },
      }),
    );
    expect(limitResult.stats.blocked).toBe(false);
    expect(limitResult.findings.some((f) => f.severity === "error")).toBe(false);

    const cpuOnly = base.replace("cpu: 500m", "cpu: 600m").replace('cpu: "1"', "cpu: 1");
    const cpuResult = expectOk(
      lintPodResize({
        manifest: base,
        targetManifest: cpuOnly,
        options: { swapBehavior: "LimitedSwap" },
      }),
    );
    expect(cpuResult.stats.blocked).toBe(false);

    const podLevelAdded = `apiVersion: v1
kind: Pod
metadata:
  name: swap-pod
spec:
  containers:
    - name: app
      resources:
        requests:
          cpu: 500m
          memory: 1Gi
        limits:
          cpu: "1"
          memory: 2Gi
  resources:
    requests:
      cpu: 500m
      memory: 1Gi
    limits:
      cpu: "1"
      memory: 2Gi
`;
    const addResult = expectOk(
      lintPodResize({
        manifest: base,
        targetManifest: podLevelAdded,
        options: { swapBehavior: "LimitedSwap" },
      }),
    );
    expect(addResult.findings.some((f) => f.code === "swap-add-pod-level-resources")).toBe(true);

    const podLevelEqual = `apiVersion: v1
kind: Pod
metadata:
  name: swap-pod
spec:
  containers:
    - name: app
      resources:
        requests:
          cpu: 500m
          memory: 2Gi
        limits:
          cpu: "1"
          memory: 2Gi
  resources:
    requests:
      cpu: 500m
      memory: 2Gi
    limits:
      cpu: "1"
      memory: 2Gi
`;
    const warnResult = expectOk(
      lintPodResize({ manifest: podLevelEqual, options: { swapBehavior: "LimitedSwap" } }),
    );
    expect(warnResult.findings.some((f) => f.code === "limitedswap-pod-level-no-swap")).toBe(true);
    expect(warnResult.stats.qos).toBe("Burstable");
    expect(warnResult.stats.swapEligible).toBe(false);
  });

  it("flags exclusive-CPU Infeasible traps: integer transitions, baseline, init containers, gates, and SMT", () => {
    const staticOpts = {
      swapBehavior: "NoSwap" as const,
      cpuManagerPolicy: "static" as const,
      exclusiveCpusGate: true,
      podLevelResourceManagersGate: true,
      fullPcpusOnly: false,
      cpusPerPhysicalCore: 2,
    };
    const fractionalPod = POD_CONTAINER_ONLY.replaceAll('cpu: "2"', "cpu: 800m");
    const fractionalTarget = POD_CONTAINER_ONLY.replaceAll('cpu: "2"', "cpu: 1500m");
    const fractionalResult = expectOk(
      lintPodResize({
        manifest: fractionalPod,
        targetManifest: fractionalTarget,
        options: staticOpts,
      }),
    );
    expect(fractionalResult.stats.blocked).toBe(false);

    const poolMove = POD_CONTAINER_ONLY.replaceAll('cpu: "2"', "cpu: 2500m");
    expect(
      codes(
        lintPodResize({
          manifest: POD_CONTAINER_ONLY,
          targetManifest: poolMove,
          options: staticOpts,
        }),
      ),
    ).toContain("exclusive-cpu-pool-move");

    const scaleUp = POD_CONTAINER_ONLY.replaceAll('cpu: "2"', 'cpu: "3"');
    const scaleDown = POD_CONTAINER_ONLY.replaceAll('cpu: "2"', 'cpu: "1"');
    expect(
      codes(lintPodResize({ manifest: scaleUp, targetManifest: scaleDown, options: staticOpts })),
    ).toContain("exclusive-cpu-below-baseline");

    const smtResult = expectOk(
      lintPodResize({
        manifest: POD_CONTAINER_ONLY,
        targetManifest: scaleUp,
        options: { ...staticOpts, fullPcpusOnly: true, cpusPerPhysicalCore: 4 },
      }),
    );
    expect(smtResult.findings.some((f) => f.code === "exclusive-cpu-smt-alignment")).toBe(true);

    const gateOff = expectOk(
      lintPodResize({
        manifest: POD_CONTAINER_ONLY,
        targetManifest: scaleUp,
        options: { ...staticOpts, exclusiveCpusGate: false },
      }),
    );
    expect(gateOff.findings.some((f) => f.code === "exclusive-cpus-gate-disabled")).toBe(true);

    const initPod = `apiVersion: v1
kind: Pod
metadata:
  name: exclusive-init
spec:
  initContainers:
    - name: setup
      resources:
        requests:
          cpu: "1"
          memory: 1Gi
        limits:
          cpu: "1"
          memory: 1Gi
  containers:
    - name: app
      resources:
        requests:
          cpu: "1"
          memory: 1Gi
        limits:
          cpu: "1"
          memory: 1Gi
`;
    const initTarget = initPod.replaceAll('cpu: "1"', 'cpu: "2"');
    const initResult = expectOk(
      lintPodResize({ manifest: initPod, targetManifest: initTarget, options: staticOpts }),
    );
    expect(initResult.findings.some((f) => f.code === "exclusive-cpu-init")).toBe(true);

    const podLevelPod = `apiVersion: v1
kind: Pod
metadata:
  name: pod-level-exclusive
spec:
  containers:
    - name: app
      resources:
        requests:
          cpu: 800m
          memory: 1Gi
        limits:
          cpu: 800m
          memory: 1Gi
  resources:
    requests:
      cpu: 800m
      memory: 1Gi
    limits:
      cpu: 800m
      memory: 1Gi
`;
    const podLevelIntTarget = podLevelPod
      .replaceAll("cpu: 800m", 'cpu: "2"')
      .replaceAll("memory: 1Gi", "memory: 1Gi");
    const podInteger = codes(
      lintPodResize({
        manifest: podLevelPod,
        targetManifest: podLevelIntTarget,
        options: staticOpts,
      }),
    );
    expect(podInteger).toContain("exclusive-cpu-pod-level-integer");

    const fractionalPodLevelTarget = podLevelPod.replaceAll("cpu: 800m", "cpu: 300m");
    const podFractional = expectOk(
      lintPodResize({
        manifest: podLevelPod,
        targetManifest: fractionalPodLevelTarget,
        options: staticOpts,
      }),
    );
    expect(podFractional.findings.some((f) => f.code.startsWith("exclusive-cpu"))).toBe(false);
    expect(podFractional.stats.blocked).toBe(false);

    const podGateOff = expectOk(
      lintPodResize({
        manifest: podLevelPod,
        targetManifest: podLevelIntTarget,
        options: { ...staticOpts, podLevelResourceManagersGate: false },
      }),
    );
    expect(podGateOff.findings.some((f) => f.code === "exclusive-cpus-pod-level-gate")).toBe(true);
  });

  it("flags resource removal, container set changes, hugepages edits, resize policy errors, and warnings", () => {
    const limitRemoved = `apiVersion: v1
kind: Pod
metadata:
  name: worker
spec:
  containers:
    - name: app
      resources:
        requests:
          cpu: "2"
          memory: 1Gi
`;
    const removal = codes(
      lintPodResize({ manifest: POD_CONTAINER_ONLY, targetManifest: limitRemoved }),
    );
    expect(removal).toContain("container-resource-removed");
    expect(removal).toContain("qos-class-change");

    const podLevelBase = `apiVersion: v1
kind: Pod
metadata:
  name: worker
spec:
  containers:
    - name: app
      resources:
        requests:
          cpu: 500m
          memory: 512Mi
        limits:
          cpu: "1"
          memory: 1Gi
  resources:
    requests:
      cpu: "1"
      memory: 1Gi
    limits:
      cpu: "1"
      memory: 1Gi
`;
    const podRemoved = podLevelBase.replace(
      '    requests:\n      cpu: "1"\n      memory: 1Gi\n',
      "",
    );
    const podRemovedResult = expectOk(
      lintPodResize({ manifest: podLevelBase, targetManifest: podRemoved }),
    );
    expect(podRemovedResult.findings.some((f) => f.code === "pod-resource-removed")).toBe(true);

    const addedContainer = POD_CONTAINER_ONLY.replace(
      "    - name: app",
      "    - name: extra\n      resources:\n        requests:\n          cpu: 100m\n        limits:\n          cpu: 100m\n    - name: app",
    );
    expect(
      codes(lintPodResize({ manifest: POD_CONTAINER_ONLY, targetManifest: addedContainer })),
    ).toContain("container-set-changed");

    const hugePod = `apiVersion: v1
kind: Pod
metadata:
  name: huge-change
spec:
  containers:
    - name: app
      resources:
        requests:
          cpu: "1"
          memory: 1Gi
          hugepages-2Mi: 2Mi
        limits:
          cpu: "1"
          memory: 1Gi
          hugepages-2Mi: 2Mi
`;
    const hugeTarget = hugePod.replaceAll("hugepages-2Mi: 2Mi", "hugepages-2Mi: 4Mi");
    expect(codes(lintPodResize({ manifest: hugePod, targetManifest: hugeTarget }))).toContain(
      "resize-unsupported-resource",
    );

    const policyPod = `apiVersion: v1
kind: Pod
metadata:
  name: policy
spec:
  restartPolicy: Never
  containers:
    - name: app
      resizePolicy:
        - resourceName: memory
          restartPolicy: RestartContainer
      resources:
        requests:
          cpu: 500m
          memory: 256Mi
        limits:
          cpu: "1"
          memory: 512Mi
`;
    const policyResult = expectOk(lintPodResize({ manifest: policyPod }));
    expect(policyResult.findings.some((f) => f.code === "resize-policy-restart-never")).toBe(true);

    const initPolicy = `apiVersion: v1
kind: Pod
metadata:
  name: init-policy
spec:
  initContainers:
    - name: setup
      resizePolicy:
        - resourceName: cpu
          restartPolicy: RestartContainer
      resources:
        requests:
          cpu: 100m
        limits:
          cpu: 100m
  containers:
    - name: app
      resources:
        requests:
          cpu: 100m
        limits:
          cpu: 100m
`;
    const initPolicyResult = expectOk(lintPodResize({ manifest: initPolicy }));
    expect(initPolicyResult.findings.some((f) => f.code === "init-resize-policy")).toBe(true);

    const badPolicy = policyPod
      .replace("restartPolicy: Never", "restartPolicy: OnFailure")
      .replace("restartPolicy: RestartContainer", "restartPolicy: Restart");
    const badPolicyResult = expectOk(lintPodResize({ manifest: badPolicy }));
    expect(badPolicyResult.findings.some((f) => f.code === "invalid-resize-policy")).toBe(true);

    const memoryDecrease = `apiVersion: v1
kind: Pod
metadata:
  name: mem-down
spec:
  containers:
    - name: app
      resources:
        requests:
          cpu: 500m
          memory: 1Gi
        limits:
          cpu: "1"
          memory: 2Gi
`;
    const memDownTarget = memoryDecrease.replace("memory: 2Gi", "memory: 1500Mi");
    const memDownResult = expectOk(
      lintPodResize({ manifest: memoryDecrease, targetManifest: memDownTarget }),
    );
    expect(memDownResult.findings.some((f) => f.code === "memory-decrease-best-effort")).toBe(true);
    expect(memDownResult.stats.blocked).toBe(false);

    const inheritedRestart = `apiVersion: v1
kind: Pod
metadata:
  name: inherited
spec:
  containers:
    - name: app
      resizePolicy:
        - resourceName: memory
          restartPolicy: RestartContainer
      resources:
        requests:
          cpu: 500m
          memory: 512Mi
  resources:
    requests:
      cpu: "1"
      memory: 1Gi
    limits:
      cpu: "2"
      memory: 2Gi
`;
    const inheritedTarget = inheritedRestart.replace("memory: 2Gi", "memory: 3Gi");
    const inheritedResult = expectOk(
      lintPodResize({ manifest: inheritedRestart, targetManifest: inheritedTarget }),
    );
    expect(
      inheritedResult.findings.some((f) => f.code === "container-inherited-limit-restart"),
    ).toBe(true);
  });

  it("reports malformed YAML with line and column, and rejects unsupported structural input", () => {
    const empty = lintPodResize({ manifest: "  \n" });
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.error).toContain("Paste a Kubernetes");

    const tab = lintPodResize({
      manifest:
        "apiVersion: v1\nkind: Pod\nmetadata:\n  name: demo\nspec:\n  containers:\n\t- name: app\n",
    });
    expect(tab.ok).toBe(false);
    if (!tab.ok) {
      expect(tab.error).toContain("Tabs cannot indent");
      expect(tab.line).toBe(7);
      expect(tab.field).toBe("manifest");
    }

    const indent = lintPodResize({
      manifest:
        "apiVersion: v1\nkind: Pod\nmetadata:\n  name: demo\nspec:\n  containers:\n    - name: app\n       image: x\n",
    });
    expect(indent.ok).toBe(false);
    if (!indent.ok) {
      expect(indent.error).toContain("Unexpected indentation");
      expect(indent.line).toBe(8);
    }

    const multi = lintPodResize({
      manifest: "apiVersion: v1\nkind: Pod\nmetadata:\n  name: demo\n---\napiVersion: v1\n",
    });
    expect(multi.ok).toBe(false);
    if (!multi.ok) expect(multi.error).toContain("Multi-document");

    const service = lintPodResize({
      manifest: "apiVersion: v1\nkind: Service\nmetadata:\n  name: demo\n",
    });
    expect(service.ok).toBe(false);
    if (!service.ok) expect(service.error).toContain("Unsupported kind");

    const noContainers = lintPodResize({
      manifest: "apiVersion: v1\nkind: Pod\nmetadata:\n  name: demo\nspec: {}\n",
    });
    expect(noContainers.ok).toBe(false);
    if (!noContainers.ok) expect(noContainers.error).toContain("at least one container");

    const mismatch = lintPodResize({
      manifest: POD_CONTAINER_ONLY,
      targetManifest: POD_CONTAINER_ONLY.replace("name: worker", "name: other"),
    });
    expect(mismatch.ok).toBe(false);
    if (!mismatch.ok) {
      expect(mismatch.field).toBe("targetManifest");
      expect(mismatch.error).toContain("does not match");
    }

    const tooBig = lintPodResize({ manifest: "a".repeat(MAX_MANIFEST_CHARS + 1) });
    expect(tooBig.ok).toBe(false);
    if (!tooBig.ok) expect(tooBig.error).toContain("under 100,000 characters");
  });

  it("handles CRLF, quoted quantities, decimal units, and Unicode comments", () => {
    const manifest = `# résumé du manifeste — ワーカー
apiVersion: v1
kind: Pod
metadata:
  name: unicode-pod
  annotations:
    note: "héllo — 世界"
spec:
  containers:
    - name: app
      resources:
        requests:
          cpu: "500m"
          memory: "1536Mi"
        limits:
          cpu: "2"
          memory: 1.5Gi
  resources:
    requests:
      cpu: "0.5"
      memory: "1.5Gi"
    limits:
      cpu: "2"
      memory: "3G"
`;
    const crlf = manifest.replace(/\n/g, "\r\n");
    const result = expectOk(lintPodResize({ manifest: crlf }));
    expect(result.findings.some((f) => f.severity === "error")).toBe(false);
    expect(result.manifest.qos).toBe("Burstable");
    expect(result.manifest.podLevelResources).toBe(true);
    expect(result.reportText).toContain("1536Mi");
    expect(result.stats.containers).toBe(1);

    // 3G (decimal) is below 1.5Gi + ... container limit 1.5Gi (1610612736) vs pod limit 3G (3000000000):
    // container limit must be <= pod limit, which holds. Requests 1.5Gi cover the 1536Mi container request.
    const tooSmallPodLimit = manifest.replace('memory: "3G"', 'memory: "1Gi"');
    const codesSmall = codes(lintPodResize({ manifest: tooSmallPodLimit }));
    expect(codesSmall).toContain("container-limit-above-pod");
  });

  it("lints without a target manifest and reports static exclusive-CPU gate info", () => {
    const result = expectOk(
      lintPodResize({
        manifest: POD_CONTAINER_ONLY,
        options: {
          cpuManagerPolicy: "static",
          exclusiveCpusGate: false,
        },
      }),
    );
    expect(result.targetProvided).toBe(false);
    expect(result.target).toBeNull();
    expect(result.stats.blocked).toBe(false);
    expect(result.scriptText).toContain("No target manifest");
    expect(result.patchJsonText).toBe("{}");
    expect(result.findings.some((f) => f.code === "exclusive-cpus-gate-info")).toBe(true);
    expect(result.reportText).toContain("Target manifest: not provided");
  });
});
