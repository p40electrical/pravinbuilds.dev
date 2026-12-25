import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "cron-timezone-explainer",
  name: "Cron Timezone Explainer",
  category: "developer",
  tagline:
    "Explain any cron expression in plain English, preview UTC and IST runs, and generate a UTC cron from a local time.",
  description:
    "Explain cron expressions in plain English, preview next runs in UTC and IST, catch DST skips and POSIX OR traps, and build a UTC cron from local time.",
  keywords: [
    "cron expression generator with utc ist timezone",
    "cron expression explainer",
    "cron next run calculator",
    "cron job utc vs ist",
    "cron daylight saving time checker",
    "generate utc cron from local time",
    "crontab schedule preview",
  ],
  relatedSlugs: ["date-to-temporal-converter", "cache-control-parser", "json-formatter"],
  execution: "local",
  privacyNote:
    "Cron parsing, IANA timezone math, DST checks, and the generated expression run inside this browser tab; shared links keep state in the URL hash, which browsers do not send to a server.",
  howItWorks: [
    "Type or paste a standard 5-field cron expression (minute hour day-of-month month day-of-week). The parser accepts lists, ranges, steps, month and weekday names, 7 for Sunday, and macros such as @daily or @weekly; it rejects 6-field seconds, Quartz-only tokens, and @reboot with a field-level error.",
    "Pick the schedule time zone used by your scheduler and a compare zone such as Asia/Kolkata. The engine resolves every wall-clock run through the browser's IANA timezone database, so the next-runs table shows the real instant, the schedule-zone clock time, and the IST (or chosen) local time side by side.",
    "Review warnings for the POSIX day-of-month OR day-of-week rule, spring-forward times that do not exist, fall-back times that happen twice, and schedules that never fire. The local-time generator turns a time such as 02:00 IST into a UTC cron expression and flags zones where DST makes one UTC expression drift.",
  ],
  faqs: [
    {
      question: "Why does 0 2 * * * run at 07:30 IST instead of 02:00?",
      answer:
        "A crontab keeps its schedule in the daemon's time zone, which is UTC on most servers and is always UTC in GitHub Actions schedules. 02:00 UTC plus the 5 hour 30 minute India offset is 07:30 IST. To run at 02:00 IST, use 30 20 * * * in UTC (the UTC date is the previous day) or schedule 0 2 * * * in UTC only after setting CRON_TZ=Asia/Kolkata or a scheduler time zone that supports IANA zones.",
    },
    {
      question: "Why did my cron job skip an hour or run twice on a DST change?",
      answer:
        "When clocks spring forward, wall-clock times inside the skipped hour such as 02:30 in America/New_York never occur, and Vixie/cronie skips those runs. When clocks fall back, times such as 01:30 occur twice and schedulers may run the job twice. This tool marks the skipped or repeated wall times and lists the transitions; scheduling in UTC avoids both because UTC has no DST.",
    },
    {
      question: "Why does 0 0 1 * 1 run on Mondays and not only when the 1st is a Monday?",
      answer:
        "In POSIX/Vixie cron, if both day-of-month and day-of-week are restricted (neither starts with *), the fields are combined with OR rather than AND. So 0 0 1 * 1 fires on the 1st of every month and on every Monday. Set one field to * to get an intersection, for example 0 0 * * 1 for Mondays only. Note that a step such as */2 starts with * and is combined with AND in Vixie/cronie.",
    },
    {
      question: "Does the explainer support 6-field seconds, Quartz L/W/#, or @reboot?",
      answer:
        "No. It handles standard 5-field Vixie/POSIX cron, including names such as JAN-DEC and SUN-SAT, 7 as Sunday, and the macros @yearly, @annually, @monthly, @weekly, @daily, @midnight, and @hourly. Six-field expressions with seconds, AWS EventBridge year fields, Quartz ?/L/W/# tokens, and @reboot (which has no calendar schedule) are rejected with an explanation instead of being guessed.",
    },
  ],
  datePublished: "2026-12-25",
  supportsEmbed: true,
};
