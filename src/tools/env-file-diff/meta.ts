import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "env-file-diff",
  name: "Compare .env Files for Missing Keys",
  category: "developer",
  tagline:
    "Diff two .env files to find keys missing from production, blank or placeholder values, duplicates, and value drift with exact line numbers.",
  description:
    "Diff two .env files in your browser to find missing production keys, blank values, placeholders, duplicates, and value drift with exact line numbers.",
  keywords: [
    "compare two env files find missing keys",
    "env file diff",
    "compare .env.example and .env",
    "missing environment variables before deploy",
    "check missing env variables production",
    "dotenv diff tool",
    "env parity check",
    "find duplicate keys in .env",
  ],
  relatedSlugs: ["docker-run-to-compose", "ci-log-exfil-auditor", "webhook-hmac-verifier"],
  chainTargets: [{ slug: "json-formatter", label: "Format JSON" }],
  execution: "local",
  privacyNote:
    "Both files are parsed and compared inside this tab. Their contents and the report are never uploaded, logged, or saved.",
  howItWorks: [
    "Paste the reference file, such as production secrets or .env.example, into Reference and the file you deploy with into Target, or click Load Example. Keys listed in the ignore box are skipped on both sides.",
    "The parser reads comments, blank lines, export prefixes, quoted and unquoted values, and inline comments, then reports the first malformed line with its column. Duplicate keys keep the last assignment and list every line.",
    "The diff lists keys missing from the target, blank target values, placeholder values, differing values, extra target keys, and duplicates. Copy the text report, the JSON report, or a template of the missing keys.",
  ],
  faqs: [
    {
      question: "Why does a key with an empty value still break production?",
      answer:
        "A blank assignment such as REDIS_URL= defines the variable as an empty string, so a check for undefined passes while the connection string is empty. Many SDKs throw only when the first request uses the value, which can be minutes after boot. The tool lists blank target values separately from missing keys so both fail the READY verdict.",
    },
    {
      question: "How are duplicate keys and export prefixes handled?",
      answer:
        "Dotenv loaders keep the last assignment for a repeated key, so the tool compares the last value and reports every line where the key appears. A duplicate is a warning, not a failure by itself, because an earlier line that looks correct can be silently overridden later in the file. The optional export prefix and surrounding quotes are stripped before comparing.",
    },
    {
      question: "Does the report show my secret values?",
      answer:
        "No. The report, the JSON output, and the missing-key template contain key names, statuses, and line numbers only. Values are compared in memory to report that a value differs, but they are never written to the output. The share button is the exception: a share link embeds a compressed copy of both files, so treat that URL like the files themselves.",
    },
    {
      question: "Which placeholder values are flagged?",
      answer:
        "The tool flags values such as changeme, replace-me, todo, tbd, fixme, placeholder, dummy, sample, example, your-api-key, values ending in _here or -here, insert- or put- instructions, angle-bracket placeholders like <key>, and runs of asterisks. The check is a fixed list of patterns, so a real secret that happens to match one of those words is reported as a placeholder for you to review.",
    },
  ],
  datePublished: "2026-12-28",
  supportsEmbed: true,
};
