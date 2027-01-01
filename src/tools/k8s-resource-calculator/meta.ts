import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "k8s-resource-calculator",
  name: "Kubernetes CPU and Memory Calculator",
  category: "developer",
  tagline:
    "Convert Kubernetes CPU millicores and Mi versus MB memory, then right-size pod requests and limits from a manifest.",
  description:
    "Convert Kubernetes CPU millicores and Mi versus MB memory, sum pod requests and limits, check QoS, and estimate pods per node from your YAML.",
  keywords: [
    "kubernetes cpu millicores calculator",
    "mib vs mb kubernetes",
    "kubernetes memory limits calculator",
    "convert kubernetes cpu millicores and mib calculator",
    "how many millicores is 0.25 cpu",
    "kubernetes requests vs limits",
    "kubernetes oomkilled memory 512m",
    "kubernetes pod resource calculator",
  ],
  relatedSlugs: [
    "kubernetes-pod-resize-linter",
    "docker-run-to-compose",
    "terraform-lockfile-verifier",
    "json-formatter",
  ],
  chainTargets: [{ slug: "json-formatter", label: "JSON Formatter" }],
  execution: "local",
  privacyNote:
    "Your manifests and quantities are parsed inside this tab; nothing is uploaded, and share links keep the inputs in the URL hash only.",
  howItWorks: [
    "Paste a Kubernetes Pod or workload manifest (Pod, Deployment, StatefulSet, DaemonSet, ReplicaSet, Job, or CronJob) or switch to Quick convert and enter quantities such as 250m or 512Mi one per line.",
    "The parser converts CPU to millicores and cores, converts memory to bytes, MiB, and MB, and flags traps such as memory: 512m (millibytes), invalid MB or K suffixes, sub-millicore CPU, and requests above limits with the exact line.",
    "Read the pod totals, QoS class, init-container peak, replica footprint, and optional node fit estimate, then copy the text report or JSON.",
  ],
  faqs: [
    {
      question: "How many millicores is 0.25 CPU in Kubernetes?",
      answer:
        "0.25 CPU is 250m, or 250 millicores. One CPU core equals 1000m, so 0.1 is 100m, 0.5 is 500m, and 1500m is 1.5 cores. Kubernetes normalizes fractional CPU to millicores when you read the object back, and precision finer than 1m (such as 0.1m) is not allowed: it rounds up to 1m.",
    },
    {
      question: "Why does memory: 512m in a manifest cause OOMKilled?",
      answer:
        "In a Kubernetes quantity, m always means milli, including memory. 512m is 512 millibytes, or 0.512 bytes, which Kubernetes rounds up to 1 byte; the Pod is admitted and the container is killed almost immediately for using more than its limit. The API server prints a warning about a fractional byte value. Use 512Mi (536,870,912 bytes) or 512M (512,000,000 bytes) instead. Suffixes such as MB, GB, and uppercase K are rejected as invalid quantities.",
    },
    {
      question: "What is the difference between Mi and M for Kubernetes memory?",
      answer:
        "Mi is a binary mebibyte (2^20 = 1,048,576 bytes) and M is a decimal megabyte (10^6 = 1,000,000 bytes), so 512Mi is 536,870,912 bytes and 512M is 512,000,000 bytes, about 4.6% smaller. The gap grows with the unit: 1Gi is 1,073,741,824 bytes and 1G is 1,000,000,000 bytes, about 6.9% smaller. A container sized against a 1Gi limit in Mi fits a 1G limit only if its peak stays below 1,000,000,000 bytes.",
    },
    {
      question: "How are pod requests and limits totaled when init containers and sidecars exist?",
      answer:
        "Kubernetes sizes a Pod as the higher of two numbers: the sum of regular containers plus sidecars (init containers with restartPolicy Always), and the init peak, where each init container is added to the sidecars listed before it. A container that sets a limit but no request gets a request equal to its limit. This calculator reports the steady-state sum, the init peak, and the higher value that the scheduler uses.",
    },
    {
      question: "Does this calculator upload my manifests or connect to my cluster?",
      answer:
        "No. Parsing and conversion run in this browser tab. The tool does not call a Kubernetes API, read a kubeconfig, or contact a server, and share links store the input in the URL hash only.",
    },
  ],
  datePublished: "2026-12-27",
  supportsEmbed: true,
};
