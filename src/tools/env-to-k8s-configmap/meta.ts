import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "env-to-k8s-configmap",
  name: "Env to Kubernetes ConfigMap & Secret YAML",
  category: "developer",
  tagline:
    "Turn a .env file into a Kubernetes ConfigMap or Secret YAML manifest with exact base64, safe quoting, secret splitting, and envFrom or valueFrom snippets.",
  description:
    "Convert a .env file into Kubernetes ConfigMap and Secret YAML with exact base64, safe quoting, line errors, secret splitting, and envFrom snippets.",
  keywords: [
    "convert env file to kubernetes configmap yaml",
    "env to kubernetes secret yaml",
    ".env to configmap generator",
    "kubernetes secret base64 no trailing newline",
    "envfrom vs valuefrom generator",
    "dotenv to k8s manifest",
    "kubernetes configmap yaml generator",
    "kubectl create configmap from env file alternative",
  ],
  relatedSlugs: [
    "docker-run-to-compose",
    "yaml-frontmatter-to-json",
    "kubernetes-pod-resize-linter",
    "terraform-lockfile-verifier",
  ],
  execution: "local",
  privacyNote:
    "The .env text, including any passwords or tokens, is parsed and turned into YAML inside this tab and never uploaded; Share writes the input and options into the URL hash after #, so avoid sharing links that contain production secrets.",
  howItWorks: [
    "Paste a .env file or open one with the file picker. Comments, blank lines, export prefixes, CRLF line endings, BOMs, inline comments, single or double quotes, escape sequences, and multiline quoted values are parsed deterministically, with malformed lines reported by line and column.",
    "Choose ConfigMap, Secret, or Split ConfigMap + Secret. Split mode sends secret-like keys (SECRET, TOKEN, PASSWORD, KEY, DSN) and credential values (URLs with a password, PEM private keys) to a Secret named <name>-secret; Secret values can use stringData or exact base64 data.",
    "Set the resource name, optional namespace, and whether to append a Deployment snippet using envFrom (with an optional prefix) or individual valueFrom entries, then review the variable table and warnings before copying or downloading the YAML.",
  ],
  faqs: [
    {
      question: "Should I put .env values in a ConfigMap or a Secret?",
      answer:
        "Use a ConfigMap for non-sensitive settings such as APP_ENV, LOG_LEVEL, and HTTP_PORT, and a Secret for passwords, tokens, API keys, private keys, and connection strings that embed credentials. ConfigMap data holds plain UTF-8 strings that anyone with get access to the namespace can read, while Secret data holds base64-encoded bytes; base64 is encoding, not encryption, so also enable encryption at rest and RBAC. Kubernetes converts Secret stringData to data when it stores the object, and kubectl get secret -o yaml shows only the base64 data field.",
    },
    {
      question: "Why does echo piped to base64 break Kubernetes Secrets?",
      answer:
        "echo appends a newline, so echo 's3cret' | base64 produces czNjcmV0Cg==, which decodes to s3cret followed by a line feed (0a). The pod receives that extra newline, and passwords or API tokens compared byte-for-byte fail. Use echo -n or printf %s, or skip manual encoding with stringData. This generator computes base64 from the exact parsed UTF-8 value with no added newline, so s3cret becomes czNjcmV0 and multi-byte Unicode values round-trip byte-for-byte.",
    },
    {
      question: "When should a Deployment use envFrom instead of individual valueFrom entries?",
      answer:
        "Use envFrom when you want every key from a ConfigMap or Secret injected under the same name, optionally with a prefix to avoid collisions. envFrom skips keys that fail environment variable validation and records them in an InvalidEnvironmentVariableNames event, and it cannot rename one key, select an individual key, or mark just one key optional. Use env with valueFrom (configMapKeyRef or secretKeyRef) when you need to rename a variable, pull one key, mark a key optional, or mix values from several sources; it creates one env entry per key.",
    },
    {
      question: "Which .env syntax and key names does the converter accept?",
      answer:
        "Lines may be KEY=value or export KEY=value with optional spaces around '=', comments starting with #, inline comments after whitespace, single-quoted literal values, double-quoted values with \\n, \\r, \\t, \\\\, \\\", and \\$ escapes, and multiline quoted values. Keys must follow the portable environment variable form: letters, digits, and underscores, not starting with a digit. Newer Kubernetes releases relax env var name validation to printable ASCII except '=', but many clusters, shells, and envFrom checks still expect the classic form and skip keys such as 1FOO or APP-NAME, so the generator rejects them with a suggested name. Missing '=' and invalid keys are reported with line and column; duplicate keys keep the last value and add a warning.",
    },
    {
      question: "Is my .env file uploaded, and how large can it be?",
      answer:
        "No. Parsing, secret classification, base64 encoding, and YAML generation run inside this browser tab, including large files processed in a Web Worker, and nothing is sent to a server. Input is capped at 1 MiB, the practical size limit for a Kubernetes ConfigMap or Secret object. Share stores the options and .env text in the URL hash after # so it stays in your browser, but treat that link like the .env file itself and do not paste it anywhere you would not paste production secrets.",
    },
  ],
  datePublished: "2026-12-26",
  supportsEmbed: true,
};
