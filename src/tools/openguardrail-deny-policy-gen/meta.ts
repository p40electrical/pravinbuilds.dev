import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "openguardrail-deny-policy-gen",
  name: "OpenGuardrail Deny-by-Default Policy Generator",
  category: "api",
  tagline:
    "Turn an agent tool inventory into an OpenGuardrail MCP policy with defaultAction: deny, GuardrailSpec evidence gates, and a coverage audit.",
  description:
    "Generate an Alibaba OpenGuardrail MCP policy with defaultAction: deny, GuardrailSpec evidence gates, and a coverage audit for unmatched agent tools.",
  keywords: [
    "alibaba openguardrail policy config generator",
    "openguardrail defaultaction deny",
    "openguardrail mcp proxy policy yaml",
    "guardrail.open/v1alpha1 guardrailspec",
    "openguardrail evidence gate policy",
    "agent tool deny by default policy",
    "mcp tool guardrail policy template",
    "openguardrail policy example",
  ],
  relatedSlugs: ["json-formatter", "cache-control-parser", "json-to-openapi"],
  chainTargets: [{ slug: "json-formatter", label: "JSON Formatter" }],
  execution: "local",
  privacyNote:
    "Your policy spec and tool list are parsed and converted inside this tab; nothing is uploaded, logged, or sent to any server.",
  howItWorks: [
    "Paste a JSON spec with your rules, optional scenes config, optional destructiveHintPolicy, and observed tools from an MCP tools/list call, or click Load Example.",
    "The generator validates rule names, Go path.Match tool patterns, when predicates, scene IDs, check counts, and GuardrailSpec limits, and always emits defaultAction: deny.",
    "Copy the MCP proxy policy YAML, one guardrail.open/v1alpha1 GuardrailSpec per scene, or the coverage audit that shows which observed tools are gated and which are denied.",
  ],
  faqs: [
    {
      question: "Why is defaultAction: deny required in an OpenGuardrail MCP proxy policy?",
      answer:
        "The MCP proxy passes unmatched ordinary tools through by default (pass_through), so any tool you forgot to list still runs without contacting OpenGuardrail. Setting defaultAction: deny makes unmatched tools fail closed. The generator always writes defaultAction: deny and rejects pass_through so the unsafe default cannot slip back in.",
    },
    {
      question: "What is the difference between the MCP proxy policy YAML and a GuardrailSpec?",
      answer:
        "The proxy policy (version: 1) maps tool name patterns to a scene, optional reuseValidRun flag, and optional when predicate. Each scene points at a guardrail.open/v1alpha1 GuardrailSpec that defines the checks, pass/block/unknown criteria, and evidence requirements the agent must submit before the guarded call runs.",
    },
    {
      question: "How do when predicates treat missing arguments?",
      answer:
        "Missing or non-string arguments match negative predicates (notEquals, notMatchesRegex, and notReadOnlySql), so an incomplete SQL call cannot bypass the gate. Positive predicates such as equals and matchesRegex only match when the argument exists and matches. The coverage audit matches tool names only; when predicates are evaluated per call by the proxy.",
    },
    {
      question: "Does OpenGuardrail verify that submitted evidence is true?",
      answer:
        "No. OpenGuardrail validates that every check has a verdict and the required evidence structure, then records ALLOW only when all checks are PASS (BLOCKED or UNKNOWN yields DENY). The service does not attest that observations are true, and actions that bypass the guarded tool are outside the gate, so keep evidence sources and credentials trustworthy.",
    },
  ],
  datePublished: "2026-12-18",
  supportsEmbed: true,
};
