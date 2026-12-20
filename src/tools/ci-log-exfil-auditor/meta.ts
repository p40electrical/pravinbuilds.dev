import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "ci-log-exfil-auditor",
  name: "CI Log Exfiltration Auditor",
  category: "security",
  tagline:
    "Audit GitHub Actions workflows, shell and Python scripts, and CI logs for base64+gzip secret exfiltration, redactor bypasses, and risky workflow patterns.",
  description:
    "Audit GitHub Actions workflows, shell and Python scripts, and CI logs for base64+gzip secret exfiltration and custom log-redactor bypasses with line numbers.",
  keywords: [
    "detect github actions log secret exfiltration base64 bypass",
    "github actions log redactor bypass",
    "ci log secret exfiltration detection",
    "base64 gzip exfiltration detection",
    "exfilb64 detection",
    "github actions secret masking bypass",
    "workflow secret exposure audit",
    "bex ci compromise indicators",
  ],
  relatedSlugs: ["webhook-hmac-verifier", "prompt-injection-highlighter", "json-formatter"],
  chainTargets: [{ slug: "json-formatter", label: "Format JSON report" }],
  execution: "local",
  privacyNote:
    "Your workflows, scripts, and logs are scanned inside this tab; the content you paste and the findings it produces are never uploaded, logged, or saved.",
  howItWorks: [
    "Paste a GitHub Actions workflow, one or more shell or Python scripts, CI log lines, or a mix of all three, or click Load Example.",
    "The scanner detects workflow exposure patterns, redactor bypasses, encoded secret output, raw-IP network calls, long Base64 or hex log blobs, unmasked secret assignments, and known bex-co/bex indicators with line and column numbers.",
    "Copy the readable findings report, the JSON diagnostics for a ticket, or the remediation checklist with the indicator search command.",
  ],
  faqs: [
    {
      question: "Why does base64 or gzip bypass GitHub Actions secret masking?",
      answer:
        "GitHub Actions masks registered secret values with a literal string match. When a workflow prints a secret after gzip compression and Base64 encoding, the output is a different string, so no registered value appears in the log and masking does not trigger. The auditor flags encoding steps and H4sI-prefixed gzip blobs in logs.",
    },
    {
      question: "What does a custom log-redactor bypass look like?",
      answer:
        "A custom redactor normally pipes log lines through a mask function. A bypass adds a prefix check before that function that writes or returns matching lines unchanged, often followed by continue. The rest of the log stays masked, so the output looks normal. The auditor flags prefix checks that pass lines through ahead of a redact, mask, sanitize, or scrub call, except the legitimate ::add-mask:: passthrough.",
    },
    {
      question: "What should I do if the auditor finds EXFILB64:: or a redactor bypass?",
      answer:
        "Treat every secret reachable by the workflow as exposed. Remove hooks and the redactor change first, then rotate cloud tokens, kubeconfig, SSH keys, OpenBao tokens and unseal keys, and any Kubernetes secrets. The remediation tab has the ordered checklist and a grep command for known indicators.",
    },
    {
      question: "Does this replace GitHub secret scanning for Actions logs?",
      answer:
        "No. GitHub secret scanning checks completed run logs for supported provider patterns and alerts after the fact. This tool is a local pattern scanner for workflow files, scripts, and pasted logs before you push or while you triage. It does not decode blobs, prove a workflow is safe, or replace a SIEM, egress monitoring, or credential rotation.",
    },
  ],
  datePublished: "2026-12-18",
  supportsEmbed: true,
};
