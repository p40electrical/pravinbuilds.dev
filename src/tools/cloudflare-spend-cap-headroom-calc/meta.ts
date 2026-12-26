import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "cloudflare-spend-cap-headroom-calc",
  name: "Cloudflare Spend Cap Headroom Calculator",
  category: "developer",
  tagline:
    "Turn a monthly budget into a safe Workers or Durable Objects threshold after metering lag, check what stops or keeps billing, and copy cf CLI and REST spend-policy commands.",
  description:
    "Size Cloudflare Workers and Durable Objects spend caps for a 10-minute metering lag, see what still bills after a block, and copy cf CLI or REST commands.",
  keywords: [
    "cloudflare workers durable objects spend limit 10 minute lag calculator",
    "cloudflare spend management spending limit calculator",
    "cf billing spend-policies create",
    "cloudflare durable objects spending limit 7 day alarm",
    "cloudflare workers error 1103 spending limit",
    "cloudflare spend policy threshold cents",
    "cloudflare billing spend-policies rest api",
    "durable objects open websocket spending cap",
  ],
  relatedSlugs: [
    "terraform-lockfile-verifier",
    "kubernetes-pod-resize-linter",
    "cloudformation-stack-alias-validator",
  ],
  chainTargets: [{ slug: "json-formatter", label: "JSON Formatter" }],
  execution: "local",
  privacyNote:
    "Budgets, burn rates, account IDs, and notification emails stay in this browser tab; the tool never calls Cloudflare, and Share writes the form into the URL hash after the #.",
  howItWorks: [
    "Pick Workers or Durable Objects, a preset, and the monthly budget you can afford plus the spend already recorded in the current subscription billing period.",
    "Enter your worst-case peak burn rate and the metering plus enforcement lag to reserve for; the default is 10 minutes and it is editable from 0 to 1,440 minutes.",
    "The calculator subtracts lag overspend and your safety margin from the budget, floors the result to whole cents for threshold_cents, and flags thresholds at or below current spend or past the 80% alert line.",
    "Review the account-wide blast radius, then copy the cf CLI create, --dry-run, update, and lifecycle commands, the REST curl request, the request JSON, or the full report; Share stores the form in the URL hash.",
  ],
  faqs: [
    {
      question:
        "How much headroom should I leave below my monthly Cloudflare budget for metering lag?",
      answer:
        'Reserve your peak burn rate multiplied by the lag window in hours, then keep a safety margin for estimation error. For a Durable Objects budget of $100, a $24/hr peak, a 10-minute lag, and a 10% margin: lag reserve is $4.00, margin is $10.00, so the threshold is $86.00 (8600 cents) and the worst-case blocked bill is $90.00. Cloudflare says reporting and blocking take time and does not publish a fixed lag guarantee; its engineers describe "near real time under 10 minutes" as a benchmark they plan to shorten, and a two-stage pipeline aggregates one-minute measurements into five-minute aggregates, so treat 10 minutes as an editable planning default and raise it for fast spikes.',
    },
    {
      question:
        "What stops and what keeps billing when a Durable Objects spending limit is reached?",
      answer:
        'Cloudflare blocks new stub requests, SQL reads and writes, SQLite storage growth, and new setAlarm() calls, and affected operations can return "Exceeded the account\'s spending cap for Durable Objects." Existing stored data keeps incurring storage charges (stored data is excluded from the limit), requests already running can keep accruing duration, messages on already-open WebSockets are not blocked, and legacy KV-backed object operations are not blocked even though they count toward the limit. Pending alarms are held, but an alarm scheduled more than 7 days ago is deleted while held and must be rescheduled after service is restored.',
    },
    {
      question:
        "Does a Workers spending limit cover Durable Objects, Workers KV, R2, or the $5 Workers Paid plan?",
      answer:
        "No. A Workers limit counts requests and CPU time across every Worker in the account after included usage, and excludes the Workers Paid subscription fee and other products. Durable Objects, Workers KV, R2, and Workers AI have separate charges; Durable Objects have their own product-wide limit, and a Workers limit does not stop DO billing. When a Workers limit takes effect, new HTTP, Cron Trigger, Queue consumer, Email Worker, and Worker-to-Worker invocations are rejected and HTTP visitors receive error 1103; rejected invocations are not billed and static assets served without Worker code stay available, though routes using run_worker_first can fail.",
    },
    {
      question:
        "How do I create the policy with the cf CLI or REST API, and why do I get 409, 412, or 428?",
      answer:
        "Create with cf billing spend-policies create --name 'Durable Objects $86 spending limit' --product-id durable_objects --enabled true --threshold-cents 8600 --action usage_block --notification-email billing@example.com, optionally adding --dry-run first. REST posts to the billing spend-policies endpoint under api.cloudflare.com/client/v4/accounts/ using the 32-character account tag (not a zone ID) and a token with Account > Billing > Edit (Read to inspect). An HTTP 409 means the account already has an enabled usage_block policy for that product (notification policies have no limit); 412 means the policy version changed; 428 means --if-match <VERSION> is missing on update or delete. Updates replace the entire policy, so include every flag and keep --notification-email to preserve alerts.",
    },
    {
      question: "Is my account ID, email, or budget uploaded anywhere?",
      answer:
        "No. All headroom math, checks, and command text are generated locally in this browser tab, and the tool never calls Cloudflare. Share encodes the form fields, including any account ID or email you entered, into the URL hash after the # so it stays in your browser; clear those fields before sharing a link externally if you prefer.",
    },
  ],
  datePublished: "2026-12-25",
  supportsEmbed: true,
};
