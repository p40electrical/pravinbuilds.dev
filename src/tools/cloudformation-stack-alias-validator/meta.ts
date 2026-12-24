import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "cloudformation-stack-alias-validator",
  name: "CloudFormation Stack Alias & IAM Validator",
  category: "developer",
  tagline:
    "Validate a CloudFormation stack alias, catch ValidationError, AlreadyExistsException, and LimitExceededException, audit IAM for the alias-in-Resource trap, and export set-alias and drift scripts.",
  description:
    "Validate CloudFormation stack aliases and IAM policies in your browser: catch collision errors, the alias-in-Resource trap, and export CLI scripts.",
  keywords: [
    "aws cloudformation stack alias rename iam",
    "cloudformation set-alias alias-name",
    "cloudformation stack alias naming rules",
    "cloudformation stack alias validationerror",
    "alreadyexistsexception cloudformation alias",
    "limitexceededexception stack alias",
    "iam resource stack alias zero access",
    "detect-stack-drift stack alias",
    "cloudformation rename stack without recreating",
  ],
  relatedSlugs: ["terraform-lockfile-verifier", "tailscale-agent-acl-generator", "json-formatter"],
  chainTargets: [{ slug: "json-formatter", label: "JSON Formatter" }],
  execution: "local",
  privacyNote:
    "Your stack names, account inventory, and IAM policy are parsed and validated inside this tab; nothing is uploaded, and share links keep the inputs in the URL hash only.",
  howItWorks: [
    "Enter the current stack name, the desired alias, the stack ARN if you have it, the existing alias on the stack, and any stack names or active aliases in the same account and Region.",
    "The validator checks the alias pattern ^[A-Za-z][A-Za-z0-9-]{0,127}$, maps collisions to ValidationError, AlreadyExistsException, and LimitExceededException, audits a pasted IAM policy for aliases in Resource, and generates a least-privilege IAM policy scoped to the stack ARN.",
    "Copy the validation report, the set-alias script (which removes an existing alias first), the drift detection script, or the IAM policy JSON. Load Example fills a migration with an existing alias and a policy that names the alias in Resource.",
  ],
  faqs: [
    {
      question: "What are the CloudFormation stack alias naming rules?",
      answer:
        "An alias name can contain only alphanumeric characters (case-sensitive) and hyphens, must start with a letter, and can be up to 128 characters long, which is the pattern ^[A-Za-z][A-Za-z0-9-]{0,127}$. An alias must be unique in its AWS account and Region against existing stack names and other active aliases. Each stack can have one alias, and the alias has no ARN of its own.",
    },
    {
      question: "Why does an alias in an IAM Resource element grant zero access?",
      answer:
        "CloudFormation resolves a stack alias to the stack ARN before it evaluates IAM permissions, so authorization always applies to the resolved stack ARN and never to the alias name. A statement that names the alias in Resource never matches and grants no access. Scope the policy to the stack ARN pattern from describe-stacks output, with /* at the end. The same resolution means a Deny statement that names the alias also never restricts access, and a Deny on the stack ARN still applies when the caller uses the alias.",
    },
    {
      question: "Which errors do stack aliases return for name collisions?",
      answer:
        "SetAlias returns ValidationError when the alias matches the name of an existing stack in the same account and Region. It returns AlreadyExistsException when the alias matches another active alias, and CreateStack returns AlreadyExistsException while the alias name is reserved by an active alias. It returns LimitExceededException when the stack already has an alias; remove the existing alias first, then set the new one.",
    },
    {
      question: "Does an IAM policy need extra permissions to call set-alias or use an alias?",
      answer:
        "Managing aliases requires cloudformation:SetAlias and cloudformation:RemoveAlias on the stack ARN. Those actions are independent of other stack actions, so SetAlias does not grant permission to describe, update, or delete the stack. No alias-specific permission is needed to use an alias with supported operations such as describe-stacks, update-stack, or detect-stack-drift; grant the same action on the stack ARN as usual.",
    },
    {
      question: "What does a stack alias not change, and where does drift detection stop?",
      answer:
        "The alias does not change the stack name, stack ARN, stack ID, physical resource IDs, deployed resources, or deployment history; the ARN still contains the old name. CreateStack always needs a real new name, StackSets operations use stack set names, and aliases resolve only inside the same account. Drift detection works through an alias, but parent stack drift detection does not inspect nested stacks, so run detect-stack-drift on each nested stack separately.",
    },
  ],
  datePublished: "2026-12-22",
  supportsEmbed: true,
};
