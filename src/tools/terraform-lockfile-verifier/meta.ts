import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "terraform-lockfile-verifier",
  name: "Terraform Lockfile Hash & Pin Verifier",
  category: "developer",
  tagline:
    "Audit a .terraform.lock.hcl file for missing h1 hashes, unpinned provider constraints, and releases published after a cutoff date.",
  description:
    "Audit a .terraform.lock.hcl file in your browser: verify h1 and zh provider hashes, flag unpinned constraints, and catch releases after a cutoff date.",
  keywords: [
    "verify terraform.lock.hcl provider hashes script",
    ".terraform.lock.hcl checker",
    "terraform lockfile unpinned providers",
    "terraform provider hash verification",
    "terraform lock hcl h1 zh hashes",
    "terraform provider release cutoff audit",
  ],
  relatedSlugs: ["yaml-frontmatter-to-json", "json-formatter", "webhook-hmac-verifier"],
  execution: "local",
  privacyNote:
    "The lockfile text, cutoff date, and any release-date metadata are parsed in this tab; nothing is uploaded, and share links store state only in the URL hash.",
  howItWorks: [
    "Paste the full .terraform.lock.hcl content. The parser reads every provider block, normalizes short provider addresses to registry.terraform.io, and reports syntax errors with line and column numbers.",
    "Set a cutoff date, such as the day before a registry or CI incident. Optionally paste provider release dates as lines like registry.terraform.io/hashicorp/aws@5.84.0 2026-11-18 or as a JSON object, because the tool does not call the Terraform Registry.",
    "Read the verdict and JSON report. Each provider is checked for a valid version, an upper-bounded constraints value, well-formed h1: and zh: hashes, and a release date on or before the cutoff.",
  ],
  faqs: [
    {
      question: "What counts as an unpinned provider in .terraform.lock.hcl?",
      answer:
        'The lockfile records the version constraints from your configuration in the constraints attribute. A provider with no constraints attribute, an empty constraints value, or only a lower-bound constraint such as ">= 3.0" has no upper bound, so the next terraform init can select a newer release. Constraints such as "= 5.84.0" or "~> 5.0" are pinned because they cap the range.',
    },
    {
      question: "Can this tool look up Terraform provider release dates by itself?",
      answer:
        "No. The audit runs entirely in the browser and makes no network requests to the Terraform Registry, so it cannot know when a version was published. Paste release dates in the optional metadata box from your registry export, Renovate log, or registry API response, and the tool compares each date with your cutoff date. Providers without a supplied date are marked RELEASE_DATE_UNKNOWN, never assumed safe.",
    },
    {
      question: "Why do h1 and zh hashes matter differently in Terraform?",
      answer:
        "h1: is the platform-independent hash of the unpacked provider package contents, while zh: is the legacy hash of the zip archive from a specific registry protocol. A lockfile with only zh: hashes verifies only on the platform that produced them; running terraform init on another OS fails or rewrites the file. Adding h1: hashes with terraform providers lock -platform=... keeps every platform verifiable.",
    },
    {
      question: "Is it safe to paste a private provider lockfile into this page?",
      answer:
        "The audit parses the text locally in this tab and never sends the lockfile to a server. Provider source addresses and version numbers are not secrets, but a lockfile can reveal internal registry hostnames. Share links keep the lockfile and metadata in the URL fragment, which browsers do not send to servers, though anyone with the link can read them.",
    },
  ],
  datePublished: "2026-12-17",
  supportsEmbed: true,
};
