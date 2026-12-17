import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "date-to-temporal-converter",
  name: "Date to Temporal Converter",
  category: "frontend",
  tagline:
    "Convert legacy JavaScript Date and moment.js code to the Temporal API with line rewrites, timezone mapping, and pitfall warnings.",
  description:
    "Convert legacy JavaScript Date and moment.js code to the Temporal API with side-by-side line rewrites, timezone mapping, and pitfall warnings.",
  keywords: [
    "convert javascript date to temporal api online",
    "moment.js to temporal migration",
    "javascript date to temporal converter",
    "safari 27.3 temporal api",
    "temporal api code converter",
    "migrate moment to temporal",
  ],
  relatedSlugs: ["web-install-snippet-gen", "json-to-zod", "prompt-bloat-checker"],
  execution: "local",
  privacyNote:
    "The code you paste is converted inside this tab and never uploaded; share links keep state in the URL hash, which browsers do not send to a server.",
  howItWorks: [
    "Paste JavaScript or TypeScript that uses Date or moment.js. The scanner skips strings, template literals, and comments, validates brackets and quotes with line and column errors, and rewrites recognizable calls while keeping every line in place.",
    "Choose the IANA time zone that should replace the runtime's implicit local zone (UTC by default). Constructors become Temporal.Now, Instant, PlainDate, PlainDateTime, PlainTime, or ZonedDateTime values; getters become properties; moment add/subtract/startOf/endOf/diff/format/tz calls become immutable Temporal equivalents.",
    "Review the warnings list before copying: zero-based months and weekday numbering, date-only strings parsed as UTC, offset-less strings, locale formatting, mutation-based setters, and unsupported moment units stay visible with their line and column instead of being rewritten silently.",
  ],
  faqs: [
    {
      question: "Which browsers support Temporal after Safari 27.3?",
      answer:
        "Safari 27.3 shipped Temporal in December 2026 on iOS, iPadOS, macOS, visionOS, and HomeView, while Chrome and Firefox still require a polyfill or a flag on many versions. Check globalThis.Temporal at runtime, bundle a Temporal polyfill for older engines, and keep the classic Date conversion at I/O boundaries.",
    },
    {
      question: "Why does the converter change getMonth() and getDay() semantics?",
      answer:
        "Temporal numbers months from 1 to 12 and days of the week from 1 (Monday) to 7 (Sunday), while Date.getMonth() returns 0 to 11 and Date.getDay() returns 0 (Sunday) to 6. The tool rewrites the property access and flags every site so you can adjust comparisons and indexes before shipping.",
    },
    {
      question: 'Why does new Date("2026-12-17") become Temporal.PlainDate?',
      answer:
        "The Date constructor parses a date-only ISO string as UTC midnight, while new Date(y, m, d) uses local midnight, which causes off-by-one-day bugs. Temporal.PlainDate.from keeps a calendar date with no time zone; switch to PlainDateTime or ZonedDateTime if the value needs a time of day or instant.",
    },
    {
      question: "How do moment.js .format() and daylight saving time get handled?",
      answer:
        'Common YYYY-MM-DD formatting becomes .toPlainDate().toString(), while custom format tokens are left unchanged with a warning to use Intl.DateTimeFormat or .toLocaleString(). Moment .add(n, "days") is rewritten to Temporal ZonedDateTime.add({ days: n }), which is DST-aware; if you meant exact elapsed time across a clock change, use { hours: n } or an Instant instead.',
    },
  ],
  datePublished: "2026-12-17",
  supportsEmbed: true,
};
