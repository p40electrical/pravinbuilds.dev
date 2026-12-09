import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "json-api-diff-ignore-keys",
  name: "Compare JSON API Responses, Ignore Keys",
  category: "api",
  tagline:
    "Compare two payloads, ignore volatile keys with glob patterns, align arrays by id, and copy a change report that is safe to paste into a review.",
  description:
    "Diff two JSON API responses in your browser, mask timestamps and IDs with safe key patterns, align arrays by id, and export a review-ready change report.",
  keywords: [
    "diff two json responses ignore dynamic keys",
    "compare json api responses",
    "json diff ignore timestamps",
    "ignore fields json comparison",
    "api regression testing json",
    "staging vs production json diff",
  ],
  relatedSlugs: ["json-formatter", "graphql-query-inspector", "webhook-hmac-verifier"],
  chainTargets: [{ slug: "json-formatter", label: "JSON Formatter" }],
  execution: "local",
  privacyNote:
    "Both responses are parsed and diffed in a Web Worker inside this tab. Nothing is uploaded, and the inputs disappear when you close the page.",
  howItWorks: [
    "Paste the JSON body from each API version into Response A and Response B. Add key names or * globs to the ignore list, pick an array strategy, and name the property that identifies array items.",
    "The diff walks objects by key and arrays by id, index, or exact value. Ignored keys are skipped on both sides, reordered arrays are reported as notes, and missing keys are kept distinct from null values.",
    "Review the change list, then copy the readable report, the JSON result, or a CSV for a bug ticket. The report path for every change uses JSONPath notation so another tester can find it immediately.",
  ],
  faqs: [
    {
      question: "Does ignoring a key hide a breaking API change?",
      answer:
        "Only changes inside a property whose name matches an ignore pattern are skipped. A key that is removed, renamed, or moved under a different name still appears unless the new name also matches. The report counts ignored key occurrences, so you can see how much was masked, and array items are matched by id before any id property is ignored.",
    },
    {
      question: "Why does a changed array item show up as a removal and an addition?",
      answer:
        "The key strategy cannot align the two rows, usually because the id changed, the field is missing, or the value is an object rather than a scalar. Point the array key at a stable field, or switch to index mode when the API returns unkeyed positional data. Unkeyed object rows are compared by position and the report adds a note when that fallback happens.",
    },
    {
      question: "How are null, missing keys, and numeric formats treated?",
      answer:
        'A missing property and a property set to null are different changes: one is added or removed, the other is a value change. The number 1 and 1.0 parse to the same value, but the string "1" and the number 1 are a type change. Object key order is ignored, so reformatting a payload does not create noise.',
    },
    {
      question: "What if a timestamp lives under a key that does not look like a timestamp?",
      answer:
        "Patterns match property names, not values. A volatile value under meta.generated is still compared unless you add generated to the ignore list or use a glob such as meta* in the same input. That is deliberate: guessing timestamps by value would also hide real changes to date fields, so masking stays explicit and reviewable.",
    },
  ],
  datePublished: "2026-12-09",
  supportsEmbed: true,
};
