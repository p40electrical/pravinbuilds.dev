import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "xml-sitemap-to-csv",
  name: "XML Sitemap to CSV URL Extractor",
  category: "seo",
  tagline:
    "Extract every page URL from sitemap.xml or a nested sitemap index into an audit-ready CSV with lastmod status, duplicate counts, and section totals.",
  description:
    "Extract all URLs from sitemap.xml into CSV with lastmod, changefreq, priority, section, and duplicate counts. Parses nested sitemap indexes locally.",
  keywords: [
    "extract urls from xml sitemap to csv",
    "xml sitemap to csv",
    "sitemap url extractor",
    "convert sitemap xml to csv",
    "sitemap index parser",
    "sitemap lastmod audit",
    "export sitemap urls to excel",
  ],
  relatedSlugs: ["csv-to-sql-insert", "nested-json-to-csv", "ndjson-to-json"],
  chainTargets: [{ slug: "csv-to-sql-insert", label: "CSV to SQL" }],
  execution: "local",
  privacyNote:
    "Your sitemap XML is parsed in this browser tab or its Web Worker; the file, its URLs, and the CSV are never uploaded, and shared links keep state in the # fragment that browsers do not send to a server.",
  howItWorks: [
    "Paste sitemap.xml or open one or more .xml files, including a sitemap index and its child sitemaps, or click Load Example to inspect a nested index.",
    "Choose the CSV columns and cleanup rules: lastmod status, section and depth, source file, duplicate removal, fragment stripping, and tracking-parameter cleanup.",
    "Review the row count, missing and invalid lastmod totals, section breakdown, and child sitemap load map, then copy or download the CSV and send it to the SQL INSERT generator if you need a database copy.",
  ],
  faqs: [
    {
      question: "Does it follow nested sitemap index files automatically?",
      answer:
        "It parses the index and lists every child sitemap with a loaded or missing marker, but it does not fetch those files over the network. Browsers block most cross-origin XML requests, so fetching them would require a server proxy and the sitemap would leave your device. Instead, select the index and every child .xml file together with Open .xml files; the tool merges them, matches child file names, and keeps the source file in the CSV.",
    },
    {
      question: "How are duplicate URLs, fragments, and tracking parameters handled?",
      answer:
        "Dedupe compares normalized URLs: host casing, default ports, fragments when Drop fragments is on, utm_* and common click IDs when Drop tracking parameters is on, and query parameter order. The first occurrence wins and later copies are counted in the duplicate total. Turn both cleanup options off when you need to see the raw duplicates and the exact URL from the sitemap.",
    },
    {
      question: "Which lastmod values are valid, and what do the statuses mean?",
      answer:
        "A valid value is a W3C date such as 2026-12-13 or a datetime with a timezone such as 2026-12-13T09:30:00+05:30. The CSV labels date-only, no-timezone, future, invalid, and missing values separately. A missing lastmod is not an XML error, but Google may ignore lastmod for a sitemap that is consistently inaccurate or incomplete, so the status column is there to make that audit visible.",
    },
    {
      question: "Are image, video, and hreflang entries included in the URL list?",
      answer:
        "Only page loc values from url entries become CSV rows, so image:loc and video:loc values cannot create false page URLs. hreflang alternates are not expanded into separate rows either; audit those against the page that declares them. Sitemap index children are shown in a separate load map instead of being mixed into the page URL list.",
    },
  ],
  datePublished: "2026-12-13",
  supportsEmbed: true,
};
