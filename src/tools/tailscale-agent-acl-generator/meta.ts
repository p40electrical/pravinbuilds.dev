import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "tailscale-agent-acl-generator",
  name: "Tailscale Agent ACL & Tag Policy Generator",
  category: "developer",
  tagline:
    "Generate least-privilege Tailscale grants or ACLs and a tagOwners policy so an AI agent authenticates as its own tag identity instead of your user account.",
  description:
    "Generate least-privilege Tailscale ACL or grants and tag policies for AI agents: tagOwners, port rules, live risk warnings, and policy tests.",
  keywords: [
    "tailscale acl policy generator for ai agents tag",
    "tailscale agent acl generator",
    "tailscale tagowners ai agent",
    "tailscale grants generator",
    "tailscale auth key tags least privilege",
    "tailscale huJSON policy tests",
  ],
  relatedSlugs: ["prompt-bloat-checker", "webhook-hmac-verifier", "json-formatter"],
  chainTargets: [{ slug: "json-formatter", label: "JSON Formatter" }],
  execution: "local",
  privacyNote:
    "The agent tag, owners, and rule lines stay in this tab and are turned into a policy snippet locally; nothing is uploaded, and share links keep state in the URL hash only.",
  howItWorks: [
    "Set the agent tag, such as tag:ai-agent, and the tagOwners list that is allowed to assign it. Tailscale tags must be declared in tagOwners before a device or auth key can use them, and an untagged auth key authenticates as the user who created it.",
    "List one destination and port selector per line, such as tag:postgres tcp:5432 or tag:staging-api 443,udp:53. The parser groups protocols, validates ports and ranges, and reports malformed lines with exact line and column numbers.",
    "Choose grants (recommended for new policies) or classic ACLs, then merge the generated tagOwners, grants or acls, and tests sections into your tailnet policy file rather than replacing it. High-risk rules such as *, autogroup:internet, 0.0.0.0/0, plain ports, and self-access are flagged before you save.",
  ],
  faqs: [
    {
      question:
        "Why should an AI agent authenticate with a tag instead of my Tailscale user account?",
      answer:
        "An auth key created without tags inherits your user identity, so the agent's devices receive every permission your account has and any action is logged under your name. A tagged device authenticates as a tag identity, similar to a service account. Declare the tag in tagOwners, limit who can assign it, and issue the agent an auth key or OAuth client that carries the tag; then grants and ACL rules for that tag only allow the destinations and ports you list.",
    },
    {
      question: "Should I use grants or classic acls in the Tailscale policy file?",
      answer:
        "Tailscale recommends grants for new tailnet policy files because they cover network access and application capabilities, while ACLs continue to work indefinitely without new features. This generator can emit either format: grants entries use src, dst, and an ip list such as tcp:5432, while classic acls entries use action, src, optional proto, and dst values such as tag:postgres:5432. A plain port without a protocol prefix applies to multiple protocols, so the tool flags it and the example uses explicit tcp: or udp: selectors.",
    },
    {
      question: "Can I replace my existing tailnet policy file with the generated snippet?",
      answer:
        "No. Tailscale expects one complete policy file, so merge the generated tagOwners, grants or acls, and tests sections into your existing file and keep rules that other users and devices rely on. Destination tags, groups, services, host aliases, and IP sets referenced by your rules must also be defined in that file or synced from your identity provider. The annotated output is HuJSON with comments and trailing commas, which the Tailscale policy editor accepts; turn off annotated HuJSON when you need strict JSON for a diff or API upload.",
    },
    {
      question: "How do the generated tests and risk warnings make the policy least-privilege?",
      answer:
        "Every Tailscale policy is deny-by-default, so a tag with no rules and an empty grants or acls list can reach nothing. The generator warns on wildcard destinations or ports, autogroup:internet, 0.0.0.0/0 or ::/0, wide port ranges, destination rules pointing back at the agent's own tag, and tagOwners set to autogroup:member. It also writes tests entries that assert each explicit port is reachable and adds a deny assertion for 192.0.2.3:443 when no rule could match that public test IP, since Tailscale rejects a policy change when an assertion fails.",
    },
  ],
  datePublished: "2026-12-18",
  supportsEmbed: true,
};
