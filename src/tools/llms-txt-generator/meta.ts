import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "llms-txt-generator",
  name: "llms.txt Generator for Website AI Indexing",
  category: "seo",
  tagline:
    "Turn a page list, sitemap export, or Markdown links into a valid llms.txt or llms-full.txt file with URL checks, section grouping, and duplicate removal.",
  description:
    "Generate a valid llms.txt file for your website from a page list or sitemap export. Checks URLs, groups sections, removes duplicates, and exports llms-full.txt.",
  keywords: [
    "llms txt file generator for websites",
    "llms.txt generator",
    "create llms.txt",
    "llms-full.txt template",
    "llms.txt for portfolio",
    "llms.txt vs robots.txt",
    "ai search indexing file",
    "GEO llms.txt",
  ],
  relatedSlugs: ["xml-sitemap-to-csv", "prompt-bloat-checker", "markdown-to-confluence"],
  chainTargets: [{ slug: "xml-sitemap-to-csv", label: "XML Sitemap to CSV" }],
  execution: "local",
  privacyNote:
    "Your page list and site details are processed in this browser tab; nothing is uploaded, and a share link keeps state in the URL hash that browsers do not send to a server.",
  howItWorks: [
    "Enter the site name, canonical base URL, and a one-sentence summary, then paste pages as URL | Title | Description | Section, a Markdown link list, or plain URLs. Relative paths resolve against the base URL.",
    "The generator validates every URL, applies trailing-slash normalization, removes duplicate pages, groups entries under their section headings, and keeps an Optional section last as the llms.txt specification suggests.",
    "Review the page, section, duplicate, and issue counts, switch between llms.txt and llms-full.txt output, then copy or download the file and commit it at the site root.",
  ],
  faqs: [
    {
      question: "Where do I publish the generated file, and which URL do crawlers check?",
      answer:
        "Publish the output as llms.txt at the site root, so it is served from https://yourdomain.com/llms.txt with a text/plain or text/markdown content type. Place llms-full.txt beside it if you use the expanded format. The specification does not require a file extension redirect or a special header, and the file does not replace robots.txt or sitemap.xml.",
    },
    {
      question: "What is the difference between llms.txt and llms-full.txt?",
      answer:
        "llms.txt is a short Markdown index with an H1 project name, a blockquote summary, and H2 sections of link lists with one-line notes. llms-full.txt expands those entries into full page text for crawlers that want more context in one request. This tool builds the metadata skeleton for llms-full.txt; paste each page body under its heading before publishing that file.",
    },
    {
      question: "Should llms.txt links keep or drop the trailing slash?",
      answer:
        "Match the canonical URL of each page. If your static host redirects /about to /about/, keep the trailing slash so the link goes straight to the canonical response without a redirect. The trailing-slash option adds a slash only when the last path segment has no file extension, so /llms.txt and /feed.xml stay unchanged.",
    },
    {
      question: "Does an llms.txt file guarantee that AI search engines will cite the page?",
      answer:
        "No. llms.txt is a community proposal, not a ratified standard, and major AI search crawlers do not document it as a ranking or citation signal. The file helps when a crawler or agent chooses to read it: it gives a clean, current list of canonical pages and what each page covers. Discoverability still depends on your sitemap, internal links, robots.txt access, and page content quality.",
    },
  ],
  datePublished: "2026-12-30",
  supportsEmbed: true,
};
