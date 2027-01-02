import { describe, expect, it } from "vitest";
import {
  analyzeManifest,
  analyzeResources,
  convertQuantities,
  formatBinaryBytes,
  formatCpuMillis,
  MAX_MANIFEST_CHARS,
  MAX_QUANTITY_LINES,
  parseQuantity,
  SAMPLE_MANIFEST,
  SAMPLE_OPTIONS,
  SAMPLE_QUANTITIES,
} from "./logic";

function expectCpu(raw: string, milli: number, canonical: string) {
  const result = parseQuantity(raw, "cpu");
  expect(result.ok, raw).toBe(true);
  if (result.ok && result.value.kind === "cpu") {
    expect(result.value.effectiveMillicores).toBe(milli);
    expect(result.value.canonical).toBe(canonical);
    expect(result.warnings).toEqual([]);
  }
}

function expectMemory(raw: string, bytes: number, canonical: string) {
  const result = parseQuantity(raw, "memory");
  expect(result.ok, raw).toBe(true);
  if (result.ok && result.value.kind === "memory") {
    expect(result.value.effectiveBytes).toBe(bytes);
    expect(result.value.canonical).toBe(canonical);
  }
}

describe("CPU quantity conversion", () => {
  it("converts millicores and decimal cores", () => {
    expectCpu("250m", 250, "250m");
    expectCpu("0.25", 250, "250m");
    expectCpu("1", 1000, "1");
    expectCpu("1.0", 1000, "1");
    expectCpu("1000m", 1000, "1");
    expectCpu("1500m", 1500, "1500m");
    expectCpu("1.5", 1500, "1500m");
    expectCpu("2", 2000, "2");
    expectCpu(".5", 500, "500m");
    expectCpu("0", 0, "0m");
  });

  it("rounds CPU precision finer than 1m and warns", () => {
    const result = parseQuantity("0.1m", "cpu");
    expect(result.ok).toBe(true);
    if (result.ok && result.value.kind === "cpu") {
      expect(result.value.millicores).toBeCloseTo(0.1, 6);
      expect(result.value.effectiveMillicores).toBe(1);
      expect(result.value.canonical).toBe("1m");
      expect(result.warnings.map((warning) => warning.code)).toContain("cpu-sub-millicore");
    }
    const micro = parseQuantity("500u", "cpu");
    expect(micro.ok).toBe(true);
    if (micro.ok && micro.value.kind === "cpu") {
      expect(micro.value.effectiveMillicores).toBe(1);
      expect(micro.warnings[0]?.message).toContain("0.5 millicores");
    }
  });

  it("warns when a CPU value uses a byte-style suffix", () => {
    const result = parseQuantity("2Gi", "cpu");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.warnings.map((warning) => warning.code)).toContain("cpu-byte-suffix");
    }
  });

  it("rejects empty, negative, malformed, and non-numeric CPU values", () => {
    for (const bad of ["", "   ", "-250m", "-0.5", "0.5.1", "250 m", "cpu", "1,5"]) {
      expect(parseQuantity(bad, "cpu").ok, bad).toBe(false);
    }
    const empty = parseQuantity("  ", "cpu");
    if (!empty.ok) expect(empty.error).toContain("empty");
    const negative = parseQuantity("-1", "cpu");
    if (!negative.ok) expect(negative.error).toContain("negative");
  });
});

describe("memory quantity conversion", () => {
  it("converts binary and decimal suffixes to exact bytes", () => {
    expectMemory("512Mi", 536_870_912, "512Mi");
    expectMemory("512M", 512_000_000, "512M");
    expectMemory("1Gi", 1_073_741_824, "1Gi");
    expectMemory("1G", 1_000_000_000, "1G");
    expectMemory("1.5Gi", 1_610_612_736, "1536Mi");
    expectMemory("0.5Gi", 536_870_912, "512Mi");
    expectMemory("128Mi", 134_217_728, "128Mi");
    expectMemory("1Ki", 1024, "1Ki");
    expectMemory("129e6", 129_000_000, "129M");
    expectMemory("128974848", 128_974_848, "128974848");
    expectMemory("128974848000m", 128_974_848, "128974848");
    expectMemory("0", 0, "0");
  });

  it("explains the binary versus decimal gap", () => {
    const result = parseQuantity("512Mi", "memory");
    expect(result.ok).toBe(true);
    if (result.ok && result.value.kind === "memory") {
      expect(result.value.gapNote).toBe("M holds 4.63% fewer bytes than Mi");
    }
    const decimal = parseQuantity("1G", "memory");
    if (decimal.ok && decimal.value.kind === "memory") {
      expect(decimal.value.gapNote).toBe("G holds 6.87% fewer bytes than Gi");
    }
  });

  it("rejects the memory: 512m millibyte trap with an OOMKilled explanation", () => {
    const trap = parseQuantity("512m", "memory");
    expect(trap.ok).toBe(false);
    if (!trap.ok) {
      expect(trap.error).toContain("512 millibytes");
      expect(trap.error).toContain("OOMKilled");
      expect(trap.error).toContain("512Mi");
      expect(trap.column).toBe(4);
    }
    const fractional = parseQuantity("2.5", "memory");
    expect(fractional.ok).toBe(false);
    if (!fractional.ok) expect(fractional.error).toContain("fractional byte value");
  });

  it("rejects invalid suffixes such as MB, K, mi, and B", () => {
    const mb = parseQuantity("512MB", "memory");
    if (!mb.ok) expect(mb.error).toContain("not a Kubernetes suffix");
    const upperK = parseQuantity("1K", "memory");
    if (!upperK.ok) expect(upperK.error).toContain("lowercase k");
    const lowerMi = parseQuantity("512mi", "memory");
    if (!lowerMi.ok) expect(lowerMi.error).toContain("case-sensitive");
    const bytesSuffix = parseQuantity("1b", "memory");
    if (!bytesSuffix.ok) expect(bytesSuffix.error).toContain("Byte suffix");
  });

  it("warns on fractional bytes above 1 MiB and sub-MiB values", () => {
    const fractional = parseQuantity("0.1Gi", "memory");
    expect(fractional.ok).toBe(true);
    if (fractional.ok && fractional.value.kind === "memory") {
      expect(fractional.value.effectiveBytes).toBe(107_374_183);
      expect(fractional.warnings.map((warning) => warning.code)).toContain(
        "memory-fractional-bytes",
      );
    }
    const plain = parseQuantity("512", "memory");
    expect(plain.ok).toBe(true);
    if (plain.ok) {
      expect(plain.warnings.map((warning) => warning.code)).toContain("memory-sub-mib");
      expect(plain.warnings.some((warning) => warning.message.includes("512Mi or 512M"))).toBe(
        true,
      );
    }
  });

  it("rejects overflow, negative, and Unicode digits", () => {
    for (const bad of ["-1Gi", "1e30", "9.3e18", "५१२Mi", "naïve"]) {
      expect(parseQuantity(bad, "memory").ok, bad).toBe(false);
    }
  });
});

describe("manifest analysis", () => {
  it("analyzes the sample Deployment totals, QoS, init peak, and node fit", () => {
    const result = analyzeManifest(SAMPLE_MANIFEST, SAMPLE_OPTIONS);
    expect(result.ok).toBe(true);
    if (!result.ok || result.mode !== "manifest") return;
    const { manifest } = result;
    expect(manifest.kind).toBe("Deployment");
    expect(manifest.name).toBe("checkout-api");
    expect(manifest.namespace).toBe("shop");
    expect(manifest.replicas).toBe(3);
    expect(manifest.replicasSource).toBe("manifest");
    expect(manifest.qos).toBe("Burstable");
    expect(manifest.containers.map((row) => row.name)).toEqual([
      "api",
      "worker",
      "migrate",
      "metrics-proxy",
    ]);
    expect(manifest.steady.cpuRequestMillis).toBe(850);
    expect(manifest.steady.memRequestBytes).toBe(1600 * 1024 ** 2);
    expect(manifest.steady.cpuLimitMillis).toBeNull();
    expect(manifest.steady.memLimitBytes).toBe(3200 * 1024 ** 2);
    expect(manifest.initPeak?.cpuRequestMillis).toBe(250);
    expect(manifest.initPeak?.memRequestBytes).toBe(256 * 1024 ** 2);
    expect(manifest.effective.cpuRequestMillis).toBe(850);
    expect(manifest.effective.memRequestBytes).toBe(1600 * 1024 ** 2);
    expect(manifest.effective.cpuLimitMillis).toBeNull();
    expect(manifest.footprint.cpuRequestMillis).toBe(2550);
    expect(manifest.footprint.memRequestBytes).toBe(4800 * 1024 ** 2);
    expect(manifest.nodeFit?.podsByCpu).toBe(9);
    expect(manifest.nodeFit?.podsByMemory).toBe(10);
    expect(manifest.nodeFit?.maxPods).toBe(9);
    expect(manifest.nodeFit?.bottleneck).toBe("cpu");
    expect(result.reportText).toContain("QoS class: Burstable");
    expect(result.reportText).toContain("Pods per node: 9");
    expect(result.reportText).toContain("CPU limit:      unbounded");
    expect(result.findings.some((finding) => finding.code === "cpu-limits-set")).toBe(true);
    expect(result.stats.qos).toBe("Burstable");
  });

  it("uses the init peak when sidecars run before an init container", () => {
    const manifest = `apiVersion: v1
kind: Pod
metadata:
  name: init-peak
spec:
  initContainers:
    - name: proxy
      restartPolicy: Always
      resources:
        requests:
          cpu: 300m
          memory: 128Mi
        limits:
          cpu: 300m
          memory: 128Mi
    - name: setup
      resources:
        requests:
          cpu: 800m
          memory: 256Mi
        limits:
          cpu: 800m
          memory: 256Mi
  containers:
    - name: app
      resources:
        requests:
          cpu: 500m
          memory: 512Mi
        limits:
          cpu: 500m
          memory: 512Mi
`;
    const result = analyzeManifest(manifest);
    expect(result.ok).toBe(true);
    if (!result.ok || result.mode !== "manifest") return;
    expect(result.manifest.steady.cpuRequestMillis).toBe(800);
    expect(result.manifest.initPeak?.cpuRequestMillis).toBe(1100);
    expect(result.manifest.effective.cpuRequestMillis).toBe(1100);
    expect(result.manifest.effective.memRequestBytes).toBe(640 * 1024 ** 2);
    expect(result.manifest.qos).toBe("Guaranteed");
  });

  it("defaults a missing request from the limit and classifies QoS", () => {
    const guaranteed = analyzeManifest(`apiVersion: v1
kind: Pod
metadata:
  name: guaranteed
spec:
  containers:
    - name: only-limits
      resources:
        limits:
          cpu: 500m
          memory: 256Mi
`);
    expect(guaranteed.ok).toBe(true);
    if (guaranteed.ok && guaranteed.mode === "manifest") {
      expect(guaranteed.manifest.qos).toBe("Guaranteed");
      expect(guaranteed.manifest.containers[0].cpuRequestDefaulted).toBe(true);
      expect(guaranteed.manifest.effective.cpuRequestMillis).toBe(500);
      expect(guaranteed.manifest.effective.memRequestBytes).toBe(256 * 1024 ** 2);
      expect(guaranteed.reportText).toContain("* request defaulted from the limit");
    }

    const bestEffort = analyzeManifest(`apiVersion: v1
kind: Pod
metadata:
  name: best-effort
spec:
  containers:
    - name: busybox
      image: busybox
`);
    expect(bestEffort.ok).toBe(true);
    if (bestEffort.ok && bestEffort.mode === "manifest") {
      expect(bestEffort.manifest.qos).toBe("BestEffort");
      expect(bestEffort.findings.some((finding) => finding.code === "no-requests")).toBe(true);
      expect(bestEffort.findings.some((finding) => finding.code === "memory-limit-unset")).toBe(
        true,
      );
    }
  });

  it("parses flow-style resources, quotes, comments, and CronJob templates", () => {
    const manifest = `apiVersion: batch/v1
kind: CronJob
metadata:
  name: nightly-report
spec:
  schedule: "0 2 * * *"
  jobTemplate:
    spec:
      template:
        spec:
          containers:
            - name: report
              image: report:1
              resources:
                requests: { cpu: 250m, memory: "512Mi" } # inline
                limits:
                  cpu: '500m'
                  memory: 1G
                  ephemeral-storage: 1Gi
`;
    const result = analyzeManifest(manifest);
    expect(result.ok).toBe(true);
    if (!result.ok || result.mode !== "manifest") return;
    expect(result.manifest.kind).toBe("CronJob");
    expect(result.manifest.effective.cpuRequestMillis).toBe(250);
    expect(result.manifest.effective.memRequestBytes).toBe(512 * 1024 ** 2);
    expect(result.manifest.effective.memLimitBytes).toBe(1_000_000_000);
    expect(result.manifest.ignoredResources).toEqual(["ephemeral-storage"]);
  });

  it("applies pod-level spec.resources to effective totals and QoS", () => {
    const manifest = `apiVersion: v1
kind: Pod
metadata:
  name: pod-level
spec:
  containers:
    - name: app
      resources:
        requests:
          cpu: 250m
          memory: 256Mi
        limits:
          cpu: 500m
          memory: 512Mi
  resources:
    requests:
      cpu: "1"
      memory: 1Gi
    limits:
      cpu: "1"
      memory: 1Gi
`;
    const result = analyzeManifest(manifest);
    expect(result.ok).toBe(true);
    if (!result.ok || result.mode !== "manifest") return;
    expect(result.manifest.podLevel?.cpuRequestMillis).toBe(1000);
    expect(result.manifest.effective.cpuRequestMillis).toBe(1000);
    expect(result.manifest.effective.memRequestBytes).toBe(1024 ** 3);
    expect(result.manifest.qos).toBe("Guaranteed");
    expect(result.findings.some((finding) => finding.code === "pod-level-resources")).toBe(true);
    expect(result.reportText).toContain("Pod-level spec.resources values override");
  });

  it("reports request higher than limit as an error finding with a line", () => {
    const manifest = `apiVersion: v1
kind: Pod
metadata:
  name: inverted
spec:
  containers:
    - name: app
      resources:
        requests:
          cpu: "1"
          memory: 2Gi
        limits:
          cpu: 500m
          memory: 1Gi
`;
    const result = analyzeManifest(manifest);
    expect(result.ok).toBe(true);
    if (!result.ok || result.mode !== "manifest") return;
    const errors = result.findings.filter((finding) => finding.code === "request-exceeds-limit");
    expect(errors).toHaveLength(2);
    expect(errors[0].severity).toBe("error");
    expect(errors[0].line).toBe(10);
    expect(result.stats.blocked).toBe(true);
  });

  it("overrides replicas and estimates node fit with a memory bottleneck", () => {
    const manifest = `apiVersion: apps/v1
kind: Deployment
metadata:
  name: memory-hungry
spec:
  replicas: 2
  template:
    spec:
      containers:
        - name: app
          resources:
            requests:
              cpu: 100m
              memory: 2Gi
            limits:
              cpu: 200m
              memory: 2Gi
`;
    const result = analyzeManifest(manifest, { replicas: "5", nodeCpu: "8", nodeMemory: "8Gi" });
    expect(result.ok).toBe(true);
    if (!result.ok || result.mode !== "manifest") return;
    expect(result.manifest.replicas).toBe(5);
    expect(result.manifest.replicasSource).toBe("override");
    expect(result.manifest.footprint.memRequestBytes).toBe(10 * 1024 ** 3);
    expect(result.manifest.nodeFit?.podsByCpu).toBe(80);
    expect(result.manifest.nodeFit?.podsByMemory).toBe(4);
    expect(result.manifest.nodeFit?.maxPods).toBe(4);
    expect(result.manifest.nodeFit?.bottleneck).toBe("memory");
  });

  it("reports exact line and column for invalid quantity suffixes and millibyte memory", () => {
    const badSuffix = analyzeManifest(`apiVersion: v1
kind: Pod
metadata:
  name: bad
spec:
  containers:
    - name: app
      resources:
        limits:
          cpu: 500m
          memory: 512MB
`);
    expect(badSuffix.ok).toBe(false);
    if (!badSuffix.ok) {
      expect(badSuffix.line).toBe(11);
      expect(badSuffix.error).toContain("Line 11");
      expect(badSuffix.error).toContain("not a Kubernetes suffix");
    }

    const millibytes = analyzeManifest(`apiVersion: v1
kind: Pod
metadata:
  name: trap
spec:
  containers:
    - name: app
      resources:
        limits:
          memory: 512m
`);
    expect(millibytes.ok).toBe(false);
    if (!millibytes.ok) {
      expect(millibytes.line).toBe(10);
      expect(millibytes.error).toContain("millibytes");
      expect(millibytes.error).toContain("OOMKilled");
    }
  });

  it("rejects malformed YAML, tabs, duplicate keys, multi-doc, unsupported kinds, and bad options", () => {
    const cases: [string, RegExp][] = [
      ["", /empty/i],
      ["apiVersion: v1\n\tkind: Pod", /Tabs cannot indent/],
      ["apiVersion: v1\nkind: Pod\nkind: Service", /Duplicate key "kind"/],
      [
        "apiVersion: v1\nkind: Pod\nmetadata:\n  name: a\nspec:\n  containers: []\n---\nkind: Pod",
        /Multi-document/,
      ],
      ["apiVersion: v1\nkind: Secret\nmetadata:\n  name: a", /Unsupported kind/],
      [
        "apiVersion: v1\nkind: Pod\nmetadata:\n  name: a\nspec: {}",
        /needs a spec mapping|at least one container/,
      ],
      [
        "apiVersion: v1\nkind: Pod\nmetadata:\n  name: a\nspec:\n  containers:\n    - name: x\n      resources:\n        requests:\n          memory: 512MB",
        /not a Kubernetes suffix/,
      ],
    ];
    for (const [manifest, pattern] of cases) {
      const result = analyzeManifest(manifest);
      expect(result.ok, manifest).toBe(false);
      if (!result.ok) expect(result.error).toMatch(pattern);
    }

    const badReplicas = analyzeManifest(SAMPLE_MANIFEST, { replicas: "0" });
    expect(badReplicas.ok).toBe(false);
    if (!badReplicas.ok) expect(badReplicas.field).toBe("replicas");

    const badNode = analyzeManifest(SAMPLE_MANIFEST, { nodeCpu: "8", nodeMemory: "16GB" });
    expect(badNode.ok).toBe(false);
    if (!badNode.ok) {
      expect(badNode.field).toBe("nodeMemory");
      expect(badNode.error).toContain("Node allocatable memory");
    }
  });

  it("warns when one pod cannot fit on the node", () => {
    const result = analyzeManifest(SAMPLE_MANIFEST, {
      nodeCpu: "500m",
      nodeMemory: "1Gi",
    });
    expect(result.ok).toBe(true);
    if (!result.ok || result.mode !== "manifest") return;
    expect(result.manifest.nodeFit?.maxPods).toBe(0);
    expect(result.findings.some((finding) => finding.code === "node-fit-zero-cpu")).toBe(true);
    expect(result.findings.some((finding) => finding.code === "node-fit-zero-memory")).toBe(true);
  });

  it("stays fast on a large manifest and rejects oversized inputs", () => {
    const containers = Array.from(
      { length: 150 },
      (_, index) => `    - name: c${index}
      resources:
        requests:
          cpu: 10m
          memory: 16Mi
        limits:
          cpu: 20m
          memory: 32Mi`,
    ).join("\n");
    const big = `apiVersion: v1
kind: Pod
metadata:
  name: big
spec:
  containers:
${containers}
`;
    const result = analyzeManifest(big);
    expect(result.ok).toBe(true);
    if (result.ok && result.mode === "manifest") {
      expect(result.manifest.containers).toHaveLength(150);
      expect(result.manifest.effective.cpuRequestMillis).toBe(1500);
      expect(result.manifest.effective.memRequestBytes).toBe(150 * 16 * 1024 ** 2);
    }

    const tooLong = analyzeManifest(`# ${"x".repeat(MAX_MANIFEST_CHARS)}\nkind: Pod`);
    expect(tooLong.ok).toBe(false);
    if (!tooLong.ok) expect(tooLong.error).toContain("characters");

    const tooMany = analyzeManifest(
      `apiVersion: v1
kind: Pod
metadata:
  name: many
spec:
  containers:
${Array.from({ length: 201 }, (_, index) => `    - name: c${index}`).join("\n")}
`,
    );
    expect(tooMany.ok).toBe(false);
    if (!tooMany.ok) expect(tooMany.error).toContain("201 containers");
  });
});

describe("quick quantity conversion", () => {
  it("converts labeled and inferred lines from the sample", () => {
    const result = convertQuantities(SAMPLE_QUANTITIES);
    expect(result.ok).toBe(true);
    if (!result.ok || result.mode !== "quantity") return;
    expect(result.rows).toHaveLength(7);
    expect(result.rows[0].cpu?.effectiveMillicores).toBe(250);
    expect(result.rows[0].inferred).toBe(false);
    expect(result.rows[1].cpu?.canonical).toBe("250m");
    expect(result.rows[2].cpu?.cores).toBe(1.5);
    expect(result.rows[3].memory?.effectiveBytes).toBe(536_870_912);
    expect(result.rows[4].memory?.effectiveBytes).toBe(512_000_000);
    expect(result.rows[4].memory?.gapNote).toBe("M holds 4.63% fewer bytes than Mi");
    expect(result.rows[5].memory?.canonical).toBe("2Gi");
    expect(result.rows[6].memory?.canonical).toBe("2G");
    expect(result.reportText).toContain("536,870,912 bytes");
  });

  it("infers kinds, skips comments, and supports memo labels", () => {
    const result = convertQuantities(`# pod right-sizing worksheet
131072
memory: 129e6
cpu=0.5
128Mi # worker cache
`);
    expect(result.ok).toBe(true);
    if (!result.ok || result.mode !== "quantity") return;
    expect(result.rows).toHaveLength(4);
    expect(result.rows[0].kind).toBe("cpu");
    expect(result.rows[0].inferred).toBe(true);
    expect(result.rows[0].cpu?.effectiveMillicores).toBe(131_072_000);
    expect(result.rows[1].kind).toBe("memory");
    expect(result.rows[1].memory?.effectiveBytes).toBe(129_000_000);
    expect(result.rows[2].kind).toBe("cpu");
    expect(result.rows[2].label).toBe("cpu");
    expect(result.rows[3].kind).toBe("memory");
    expect(result.rows[3].memory?.effectiveBytes).toBe(134_217_728);
  });

  it("reports line and column for invalid lines and traps", () => {
    const suffix = convertQuantities("cpu: 250m\nmemory: 512MB\n");
    expect(suffix.ok).toBe(false);
    if (!suffix.ok) {
      expect(suffix.line).toBe(2);
      expect(suffix.column).toBe(12);
      expect(suffix.error).toContain("Line 2, column 12");
    }

    const trap = convertQuantities("memory: 512m");
    expect(trap.ok).toBe(false);
    if (!trap.ok) expect(trap.error).toContain("millibytes");

    const unlabeledTrap = convertQuantities("512m");
    expect(unlabeledTrap.ok).toBe(true);
    if (unlabeledTrap.ok && unlabeledTrap.mode === "quantity") {
      expect(unlabeledTrap.rows[0].kind).toBe("cpu");
      expect(unlabeledTrap.rows[0].cpu?.effectiveMillicores).toBe(512);
    }

    const badLabel = convertQuantities("disk: 10Gi");
    expect(badLabel.ok).toBe(false);
    if (!badLabel.ok) expect(badLabel.error).toContain("not recognized");

    const empty = convertQuantities("   \n# only a comment\n");
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.error).toContain("empty");
  });

  it("handles Unicode comments and rejects Unicode digits with a line number", () => {
    const ok = convertQuantities("cpu: 250m # नमस्ते 250m\nmemory: 512Mi # café");
    expect(ok.ok).toBe(true);
    if (ok.ok && ok.mode === "quantity") {
      expect(ok.rows).toHaveLength(2);
      expect(ok.rows[0].cpu?.effectiveMillicores).toBe(250);
    }
    const bad = convertQuantities("cpu: 250m\ncpu: २५०m");
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      expect(bad.line).toBe(2);
      expect(bad.error).toContain("Line 2");
    }
  });

  it("rejects inputs over the line and character limits", () => {
    const manyLines = Array.from({ length: MAX_QUANTITY_LINES + 1 }, () => "250m").join("\n");
    const tooMany = convertQuantities(manyLines);
    expect(tooMany.ok).toBe(false);
    if (!tooMany.ok) expect(tooMany.error).toContain("lines");

    const tooLong = convertQuantities(`cpu: 250m # ${"y".repeat(MAX_MANIFEST_CHARS)}`);
    expect(tooLong.ok).toBe(false);
    if (!tooLong.ok) expect(tooLong.error).toContain("characters");
  });
});

describe("analyzeResources router and formatting helpers", () => {
  it("routes by mode and infers the mode when omitted", () => {
    const manifestRoute = analyzeResources({ mode: "manifest", manifest: SAMPLE_MANIFEST });
    expect(manifestRoute.ok).toBe(true);
    if (manifestRoute.ok) expect(manifestRoute.mode).toBe("manifest");

    const quantityRoute = analyzeResources({ mode: "quantity", quantities: "512Mi" });
    expect(quantityRoute.ok).toBe(true);
    if (quantityRoute.ok) expect(quantityRoute.mode).toBe("quantity");

    const inferred = analyzeResources({ quantities: "512Mi" });
    expect(inferred.ok).toBe(true);
    if (inferred.ok) expect(inferred.mode).toBe("quantity");
  });

  it("formats CPU and memory consistently", () => {
    expect(formatCpuMillis(250)).toBe("250m");
    expect(formatCpuMillis(1000)).toBe("1");
    expect(formatCpuMillis(1500)).toBe("1500m");
    expect(formatBinaryBytes(536_870_912)).toBe("512 MiB");
    expect(formatBinaryBytes(1_073_741_824)).toBe("1 GiB");
    expect(formatBinaryBytes(1_610_612_736)).toBe("1.5 GiB");
    expect(formatBinaryBytes(512)).toBe("512 B");
  });

  it("returns a JSON-serializable payload", () => {
    const result = analyzeManifest(SAMPLE_MANIFEST, SAMPLE_OPTIONS);
    expect(result.ok).toBe(true);
    if (result.ok) {
      const parsed = JSON.parse(result.jsonText) as { manifest: { qos: string } };
      expect(parsed.manifest.qos).toBe("Burstable");
    }
  });
});
