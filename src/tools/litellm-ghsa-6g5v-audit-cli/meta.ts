import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "litellm-ghsa-6g5v-audit-cli",
  name: "LiteLLM GHSA-6g5v Audit & Mitigation CLI",
  category: "security",
  tagline:
    "Scan LiteLLM requirements, Dockerfile, and config.yaml for the 5 Dec 18 advisories, then export a Python CLI, WAF rules, and a rotation checklist.",
  description:
    "Scan LiteLLM requirements, Dockerfile, and config.yaml for the 5 Dec 18 GHSA advisories and emit Nginx/ALB WAF rules plus a rotation checklist.",
  keywords: [
    "litellm GHSA-6g5v-v6mm-qqfv checker",
    "litellm proxy advisory audit script",
    "parse_request_body_like_route false",
    "litellm master key rotation checklist",
    "litellm GHSA-w3rf-r5cc-8jcg spend log",
    "litellm content-type bypass nginx alb rule",
    "litellm 1.114.1 1.113.7 1.112.9 1.108.33 fixed",
    "litellm proxy takeover mitigation",
  ],
  relatedSlugs: ["pam-ld-preload-audit", "ci-log-exfil-auditor", "json-formatter"],
  chainTargets: [{ slug: "json-formatter", label: "JSON Formatter" }],
  execution: "local",
  privacyNote:
    "The deployment files you paste or open, the audit findings, and the generated CLI, WAF rules, and checklist stay in this browser tab; secret values in master_key lines are redacted before they reach any output.",
  howItWorks: [
    "Paste or open your LiteLLM deployment files: requirements.txt, pyproject.toml, Dockerfile or compose file, and config.yaml. Separate several files with a '### file: <name>' line before each one, or use Open files to add them in one batch.",
    "The auditor reads pinned and ranged litellm versions from requirements, pyproject, pip install lines, and container image tags. It checks them against the five 18 December 2026 GHSAs and checks config.yaml for parse_request_body_like_route: false, plaintext master_key, database_url, custom_code guardrails, and mcp_servers.",
    "Review findings with file and line numbers, then switch tabs for a standard-library Python CLI you can run in CI, Nginx and ALB rules that reject mixed-case Content-Type headers, a key-rotation checklist, and a JSON report.",
  ],
  faqs: [
    {
      question: "How do I check my LiteLLM Proxy config for GHSA-6g5v-v6mm-qqfv?",
      answer:
        "Paste your requirements.txt, Dockerfile or compose image tag, and config.yaml into this auditor. It compares the litellm version against the affected ranges (below 1.108.33, 1.109.0 to 1.112.8, 1.113.0 to 1.113.6, and 1.114.0) and checks config.yaml for general_settings.parse_request_body_like_route: false, which reintroduces the mixed-case Content-Type bypass even on fixed releases. Fixed versions are 1.108.33, 1.112.9, 1.113.7, and 1.114.1.",
    },
    {
      question: "Why does parse_request_body_like_route: false matter after upgrading?",
      answer:
        "The fix makes authentication read the request body the same way the route handler does. Setting general_settings.parse_request_body_like_route to false restores the old authentication parsing, so authentication sees an empty body while the handler sees the full JSON again. That reopens the body-check bypass described in GHSA-6g5v-v6mm-qqfv. Remove the setting or set it to true.",
    },
    {
      question: "Do these advisories have CVE IDs or appear in CVE-keyed scanners?",
      answer:
        "The five advisories were published by BerriAI on 18 December 2026 as GitHub Security Advisories with no CVE assigned, so scanners that match only CVE identifiers stay green. Track the GHSA IDs directly: GHSA-6g5v-v6mm-qqfv, GHSA-pr9m-xfj5-j534, GHSA-w3rf-r5cc-8jcg, GHSA-9wxp-g93x-vmcv, and GHSA-p8hg-wgxh-3m7x.",
    },
    {
      question: "Does the generator or CLI upload my files or contact my proxy?",
      answer:
        "No. Paste parsing, version checks, config checks, and generation run in this browser tab. The generated litellm_ghsa_audit.py script is a local static file scanner that uses only the Python standard library; it reads files under the path you give it and never sends network requests to your proxy or any other host.",
    },
  ],
  datePublished: "2026-12-22",
  supportsEmbed: true,
};
