import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "terraform-s3-backend",
  name: "Terraform S3 Backend Config Generator",
  category: "developer",
  tagline:
    "Generate a Terraform S3 backend block with native lockfile or DynamoDB locking, plus a hardened bucket bootstrap script and least-privilege IAM policy.",
  description:
    "Generate a Terraform S3 backend block with native use_lockfile or DynamoDB locking, a hardened bucket bootstrap script, and least-privilege IAM JSON.",
  keywords: [
    "terraform s3 remote state backend generator",
    "terraform s3 backend config",
    "terraform use_lockfile native state locking",
    "terraform s3 backend dynamodb lock",
    "terraform s3 backend iam policy",
    "terraform init migrate-state",
  ],
  relatedSlugs: ["terraform-lockfile-verifier", "json-formatter", "github-app-oidc-migrator"],
  chainTargets: [{ slug: "json-formatter", label: "JSON Formatter" }],
  execution: "local",
  privacyNote:
    "Bucket name, state key, region, and role ARN stay in this tab and become HCL, a Bash script, and IAM JSON locally; nothing is uploaded, and share links keep state in the URL hash only.",
  howItWorks: [
    "Enter the S3 bucket, state key, and Region. The generator validates S3 bucket naming rules, rejects keys with leading slashes, empty path segments, or a .tflock suffix, and reports the exact field when an input is invalid.",
    "Pick S3 native locking (use_lockfile = true, generally available in Terraform 1.11 and the current recommendation), DynamoDB locking (deprecated in 1.11), or both for a staged migration. Optional profile, assume_role, KMS key, and workspace_key_prefix values are added only when you supply them.",
    "Copy three ready files: the terraform backend block with the matching required_version, a Bash script that creates the bucket with versioning, ownership controls, public access block, encryption, and a TLS-only policy (plus the DynamoDB table when needed), and an IAM policy that scopes state, .tflock, workspace, DynamoDB, and KMS access.",
  ],
  faqs: [
    {
      question: "Should I use use_lockfile or dynamodb_table in 2026?",
      answer:
        'Use use_lockfile = true with required_version = ">= 1.11". S3 native locking became generally available in Terraform 1.11 (February 2025), and the same release deprecated the DynamoDB arguments. Native locking stores a lock object at <key>.tflock next to the state file using S3 conditional writes, so you do not create or pay for a DynamoDB table. DynamoDB still works today, and you can set both lock methods together for one migration window before removing dynamodb_table.',
    },
    {
      question: "What IAM permissions does the Terraform S3 backend need?",
      answer:
        "Terraform needs s3:ListBucket on the bucket, s3:GetObject and s3:PutObject on the state key, and with use_lockfile also s3:GetObject, s3:PutObject, and s3:DeleteObject on the <key>.tflock object. It does not need s3:DeleteObject on the state file itself. When you set kms_key_id, add kms:Encrypt, kms:Decrypt, and kms:GenerateDataKey on the key. DynamoDB locking adds GetItem, PutItem, DeleteItem, and DescribeTable on the lock table.",
    },
    {
      question: "Why does the backend ignore my kms_key_id?",
      answer:
        "The S3 backend only applies kms_key_id when encrypt is true; without encrypt, kms_key_id is ignored and uploads use the bucket default encryption instead. Keep encrypt = true and confirm the runner role has the KMS permissions on the key. The generator flags this combination as a high-severity warning and omits kms_key_id when encryption is turned off.",
    },
    {
      question: "How do I move existing local state to this backend without losing resources?",
      answer:
        "Back up terraform.tfstate, add the generated backend block to your root module, then run terraform init -migrate-state and answer yes to copy state to S3. Terraform uploads the state and writes a backup locally. Run terraform plan afterward: if it reports no changes, the migration preserved every resource. If you change backend settings later, use terraform init -reconfigure when you only need to update the configured values.",
    },
  ],
  datePublished: "2026-12-27",
  supportsEmbed: true,
};
