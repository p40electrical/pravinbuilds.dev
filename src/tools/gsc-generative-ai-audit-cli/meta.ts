import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "gsc-generative-ai-audit-cli",
  name: "GSC generativeAi Audit CLI",
  category: "seo",
  tagline:
    "Generate a single-file Python CLI for Search Console scope=generativeAi audits, validate API rules, and export low-CTR AI pages.",
  description:
    "Generate a single-file Python CLI for Search Console scope=generativeAi audits, enforce the May 18, 2026 floor, and export low-CTR AI pages.",
  keywords: [
    "google search console api scope generativeAi python export script",
    "search console generativeAi scope cli",
    "export ai overview low ctr pages gsc api",
    "gsc_genai_audit.py",
    "search analytics api generativeAi python",
    "may 18 2026 search console generativeAi history floor",
    "ai mode impressions ctr export csv",
  ],
  relatedSlugs: ["dark-traffic-link-builder", "json-formatter", "csv-to-sql-insert"],
  chainTargets: [{ slug: "json-formatter", label: "JSON Formatter" }],
  execution: "local",
  privacyNote:
    "Your property URL, date range, filter thresholds, and pasted Search Console JSON rows stay in this browser tab; the Python script and CSV are built locally.",
  howItWorks: [
    "Enter your Search Console property URL (sc-domain:, URL-prefix, or sc-creator-profile:), date range, search type, dimensions, and low-CTR thresholds. The validator enforces the May 18, 2026 history floor, blocks query dimensions, and catches byProperty + page conflicts.",
    "Copy or download the generated single-file gsc_genai_audit.py script, or inspect the exact Search Analytics API POST payload and setup commands. Run --demo offline with zero third-party packages to verify CSV and JSON exports before wiring credentials.",
    "Paste a Search Console searchanalytics.query JSON response into the Preview Analyzer tab to filter high-impression, low-CTR rows, compute optional AI impression share without double-counting, and download a formula-safe CSV directly in your browser.",
  ],
  faqs: [
    {
      question: "Why does scope=generativeAi reject query dimensions and omit average position?",
      answer:
        "Google Search Console mirrors the UI report limitations in the API: when scope is set to generativeAi, individual query breakdowns are excluded and the position metric is not returned. Group by page, country, device, or date instead, and pair clicks, impressions, and CTR with your own content clusters.",
    },
    {
      question: "What happens if my startDate is earlier than May 18, 2026?",
      answer:
        "Historical data for the generativeAi scope starts on May 18, 2026. This generator enforces that floor: with strict validation enabled it blocks earlier dates, and with clamping enabled it moves startDate forward to 2026-05-18 and emits a warning so your script never misreports empty pre-floor days as zero demand.",
    },
    {
      question: "Should I add scope=overall and scope=generativeAi totals together?",
      answer:
        "No. The default overall scope already includes generative AI features such as AI Overviews, AI Mode, and generative AI in Discover. Adding the two scopes double-counts impressions and clicks. When Compare with overall is enabled, this CLI joins both responses side by side to compute AI share (ai / overall) instead of summing them.",
    },
    {
      question: "Does this tool connect to Google Search Console or upload my analytics export?",
      answer:
        "No. Script generation, request validation, JSON parsing, low-CTR filtering, and CSV export run locally in this browser tab. The generated Python CLI only talks to Google APIs when you run it yourself without --demo using your own read-only webmasters.readonly credentials.",
    },
  ],
  datePublished: "2026-12-21",
  supportsEmbed: true,
};
