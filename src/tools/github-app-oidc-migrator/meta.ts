import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "github-app-oidc-migrator",
  name: "GitHub App OIDC Migrator & Policy Budgeter",
  category: "developer",
  tagline:
    "Upgrade actions/create-github-app-token to v3.5.0 OIDC, remove private-key, add id-token: write, and check the 10-policy workload federation cap.",
  description:
    "Migrate actions/create-github-app-token to OIDC in your browser: drop private keys, add id-token: write, budget 10 policies, debug 401 errors.",
  keywords: [
    "github app oidc actions create-github-app-token",
    "actions create-github-app-token oidc migration",
    "github app workload federation policy",
    "create-github-app-token v3.5.0 client-id",
    "id-token write github app token",
    "401 federated credential authentication failed",
    "github actions oidc migrator",
    "10 policy cap github app workload federation",
  ],
  relatedSlugs: [
    "github-pr-artifacts-report-builder",
    "ci-log-exfil-auditor",
    "yaml-frontmatter-to-json",
  ],
  chainTargets: [],
  execution: "local",
  privacyNote:
    "Your workflow YAML, policy list, and error log are parsed and migrated inside this tab; nothing is uploaded, and share links keep the inputs in the URL hash only.",
  howItWorks: [
    "Paste a GitHub Actions workflow YAML that uses actions/create-github-app-token, set the repository, workflow file path, and trusted branches, and paste existing workload federation policies if you have them.",
    "The migrator rewrites the action to v3.5.0, swaps app-id for client-id, removes private-key, upgrades the action version, and adds id-token: write to job permissions, including a copy of inherited workflow-level permissions so unlisted scopes do not silently become none.",
    "Read the migrated workflow, the 10-policy budget, and the 401 debug report. Load Example fills a release workflow, one existing policy, and a failing federated credential log.",
  ],
  faqs: [
    {
      question: "How do I migrate actions/create-github-app-token to OIDC?",
      answer:
        "Reference actions/create-github-app-token at v3.5.0 or later, pass client-id instead of app-id, delete the private-key input, and grant id-token: write in the job permissions. Create a workload federation policy for the repository, workflow file, branch, and trigger events. If you set permissions explicitly, add back other scopes the job needs such as contents: read, because unlisted scopes become none. A numeric app-id cannot be used as a client-id; store the app's client ID in a configuration variable such as APP_CLIENT_ID.",
    },
    {
      question: "Why does the action fail with 401 Federated credential authentication failed?",
      answer:
        "The workflow's OIDC token does not match any workload federation policy on the app. Version 3.5.0 and later print the token claims on this error, so compare repository, workflow_ref (always the top-level caller workflow), ref (the branch), event_name, and environment with every condition in the policy. A missing branch policy, an event the policy does not allow, a wrong workflow path, or a reusable workflow that relies on the called workflow's file instead of the caller are the usual mismatches.",
    },
    {
      question: "How many workload federation policies can one GitHub App have?",
      answer:
        "Ten policies per app in the public preview, and each policy trusts one workflow file in one repository on one branch. Extra events for that workflow can sit in the same policy's selected events list. A reusable workflow needs one policy for each caller workflow, because workflow_ref is always the top-level workflow that started the run. An app with policies cannot be made public or transferred until its policies are deleted.",
    },
    {
      question:
        "Does the action still use the private key if I leave private-key in the with block?",
      answer:
        "Yes. Workflows that supply private-key keep using it, so remove the input as well as the secret after every workflow moves. OIDC is only selected when no private key is provided. The enterprise input still requires a private key, and the preview only supports private apps owned by an organization with workflows in the same organization, so this migrator keeps private-key on steps that set enterprise.",
    },
    {
      question: "Does this migrator upload my workflow or error log?",
      answer:
        "No. The workflow YAML, policy list, and pasted log are parsed and rewritten in this browser tab. The Share button writes the fields you entered into a compressed URL hash that is decoded locally, so do not post a share link publicly if your workflow or policy list contains internal repository names.",
    },
  ],
  datePublished: "2026-12-22",
  supportsEmbed: true,
};
