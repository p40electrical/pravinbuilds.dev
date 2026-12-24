import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "kubernetes-pod-resize-linter",
  name: "Kubernetes v1.38 Pod Resize Linter",
  category: "developer",
  tagline:
    "Lint Kubernetes v1.38 pod-level resource bounds, LimitedSwap and exclusive-CPU resize traps, and generate kubectl patch --subresource resize commands.",
  description:
    "Lint Kubernetes v1.38 pod-level resource bounds, LimitedSwap and exclusive-CPU resize traps, and generate kubectl patch --subresource resize commands.",
  keywords: [
    "kubernetes 1.38 pod-level resources resize validator",
    "podresizepending infeasible",
    "kubernetes pod level resources validation",
    "kubernetes limitedswap pod resize",
    "exclusive cpus inplace resize kubernetes",
    "kubectl patch pod subresource resize",
    "kubernetes in-place pod resize validation",
    "pod level resources requests limits aggregate",
  ],
  relatedSlugs: ["terraform-lockfile-verifier", "ci-log-exfil-auditor", "json-formatter"],
  chainTargets: [{ slug: "json-formatter", label: "Format Patch JSON" }],
  execution: "local",
  privacyNote:
    "Your manifests are parsed and linted inside this tab; nothing is uploaded, and share links keep the inputs in the URL hash only.",
  howItWorks: [
    "Paste the current Pod, Deployment, StatefulSet, DaemonSet, ReplicaSet, Job, or CronJob manifest, then paste the updated target manifest if you want resize checks, a patch payload, and kubectl commands.",
    "Set node assumptions: memorySwap.swapBehavior (NoSwap or LimitedSwap), cpuManagerPolicy (none or static), InPlacePodVerticalScalingExclusiveCPUs, PodLevelResourceManagers, and full-pcpus-only with CPUs per physical core.",
    "The linter checks pod-level requests against the effective aggregate container requests (including sidecars and the init peak), per-container limits against the pod-level limit, hugepages, QoS stability, resource removal, LimitedSwap eligibility, and exclusive-CPU Infeasible traps with manifest line numbers.",
  ],
  faqs: [
    {
      question: "Why is my Kubernetes v1.38 in-place pod resize stuck in PodResizePending?",
      answer:
        "PodResizePending with reason Infeasible means the kubelet cannot apply the request and will not retry it. Common causes are a LimitedSwap Pod whose swap eligibility or effective memory request changes, an exclusive-CPU change where the previous or new CPU request is an integer count, scaling below baseline CPUs, or resizing a non-restartable init container that uses exclusive CPUs. PodResizePending with reason Deferred means the node lacks free capacity now and the kubelet will retry later. A pod-level request below the aggregate container requests, a container limit above the pod-level limit, a QoS class change, or a removed request or limit is rejected earlier by admission and does not create PodResizePending.",
    },
    {
      question: "What bounds must pod-level spec.resources satisfy in Kubernetes v1.38?",
      answer:
        "For cpu and memory, a pod-level request must be greater than or equal to the effective aggregate container request: the higher of the sum of regular containers plus sidecars, and the init-container peak where each init container is added to sidecars listed before it. No single container limit may exceed the pod-level limit, but the sum of container limits may exceed it so containers share headroom. For hugepages-*, the pod-level limit must cover the aggregate container limit because huge pages cannot be overcommitted. A pod-level request must not exceed its limit, and once a pod-level request or limit is set it cannot be removed.",
    },
    {
      question: "What changed for LimitedSwap nodes with pod-level resources in v1.38?",
      answer:
        "On Linux cgroup v2 nodes with swapBehavior LimitedSwap, kubelet now derives swap limits for Pods that use pod-level resources from the pod-level memory settings. A Pod whose pod-level memory request equals its memory limit gets no swap at all for the Pod or any container, even if a container requests less than its limit. In-place resizes that change Pod swap eligibility, change the effective pod memory request of a swap-eligible Pod, or add pod-level resources to a running swap-eligible container-only Pod are rejected as Infeasible, even when a container sets RestartContainer for memory. CPU-only resizes and memory limit changes that preserve eligibility remain allowed.",
    },
    {
      question: "Which exclusive-CPU resizes are Infeasible?",
      answer:
        "With the static CPU manager policy, a Guaranteed Pod that uses exclusive CPUs cannot move a container between the shared pool and exclusive CPUs: an integer CPU request can resize to another integer only when no pod-level resources are involved. With pod-level resources and both InPlacePodVerticalScalingExclusiveCPUs and PodLevelResourceManagers enabled, any pod-level or container CPU request change where the previous or new value is an integer CPU count is Infeasible, so 2 to 3, 800m to 2, and 2 to 1500m fail, while 200m to 300m is allowed. Scaling below baseline CPUs, adding or removing an exclusive-CPU container, resizing a non-restartable init container that uses exclusive CPUs, and full-pcpus-only SMT misalignment are also Infeasible. A CPU resize of a Guaranteed Pod under the static policy is Infeasible when the exclusive CPU feature gate is disabled.",
    },
    {
      question: "Does this linter upload my manifests or connect to my cluster?",
      answer:
        "No. Parsing, linting, and patch generation run in this browser tab. The tool does not call a Kubernetes API, read a kubeconfig, or contact a server, and share links store the manifests in the URL hash only. The generated kubectl commands are text you review and run yourself, so the output depends on the node assumptions you select.",
    },
  ],
  datePublished: "2026-12-23",
  supportsEmbed: true,
};
