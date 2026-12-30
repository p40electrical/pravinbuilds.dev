/**
 * Pure llms.txt / llms-full.txt generator.
 * No React, DOM, or network imports so the same code runs in the browser tab, tests, and MCP.
 */

export const MAX_INPUT_BYTES = 512 * 1024;
export const MAX_PAGES = 2000;
export const MAX_ISSUES = 60;

export type OutputMode = "llms" | "full";

export interface LlmsTxtOptions {
  siteName: string;
  baseUrl: string;
  summary: string;
  details: string;
  groupBySection: boolean;
  normalizeTrailingSlash: boolean;
  dedupe: boolean;
  sortWithinSections: boolean;
  mode: OutputMode;
}

export const DEFAULT_OPTIONS: LlmsTxtOptions = {
  siteName: "",
  baseUrl: "",
  summary: "",
  details: "",
  groupBySection: true,
  normalizeTrailingSlash: true,
  dedupe: true,
  sortWithinSections: false,
  mode: "llms",
};

export interface LlmsIssue {
  severity: "error" | "warning" | "info";
  message: string;
  line?: number;
}

export interface PageEntry {
  url: string;
  title: string;
  description: string;
  section: string;
  line: number;
  derivedTitle: boolean;
}

export interface LlmsSection {
  name: string;
  entries: PageEntry[];
}

export interface LlmsTxtStats {
  inputBytes: number;
  outputBytes: number;
  lineCount: number;
  pageCount: number;
  sectionCount: number;
  duplicateCount: number;
  invalidEntryCount: number;
  derivedTitleCount: number;
  missingDescriptionCount: number;
  optionalCount: number;
  issueCount: number;
  estimatedTokens: number;
}

interface ResultBase {
  issues: LlmsIssue[];
  stats: LlmsTxtStats;
  entries: PageEntry[];
  sections: LlmsSection[];
}

export type LlmsTxtResult =
  | ({ ok: true; output: string } & ResultBase)
  | ({ ok: false; error: string; line?: number; column?: number } & ResultBase);

export const SAMPLE_OPTIONS: LlmsTxtOptions = {
  siteName: "Acme Analytics",
  baseUrl: "https://acme-analytics.example",
  summary:
    "Privacy-first product analytics for indie SaaS teams: one script tag, cookieless event tracking, and a SQL query API.",
  details:
    "Acme Analytics is a hosted analytics product. Start at the install guide, then read the query API reference for automation.",
  groupBySection: true,
  normalizeTrailingSlash: true,
  dedupe: true,
  sortWithinSections: false,
  mode: "llms",
};

export const SAMPLE_PAGES = `# URL | Title | Description | Section
/ | Acme Analytics | Privacy-first product analytics for indie SaaS teams. | Overview
/pricing/ | Pricing | Free up to 10k events per month, then $19 per month with no per-seat fees. | Overview
/pricing | Pricing | Duplicate copy without the trailing slash; the generator keeps one entry. | Overview
/docs/ | Documentation | Install the script, track events, and query the API. | Docs
/docs/install/ | Install the tracking script | Add one 2 KB script tag served from your own domain. | Docs
/docs/api/ | Query API reference | REST and SQL endpoints with request and response samples. | Docs
/blog/ | Blog | Release notes and analytics guides. | Guides
/blog/event-naming/ | Event naming conventions | A snake_case naming pattern that keeps funnels readable. | Guides

## Compare
- [Acme vs Plausible](https://acme-analytics.example/compare/plausible/): Feature and pricing comparison for self-hosted vs hosted analytics.
- [Acme vs Fathom](https://acme-analytics.example/compare/fathom/): Side-by-side limits, retention, and export options.

## Optional
- [Changelog](/changelog/): Every release with dates and migration notes.
- [Status page](https://status.acme-analytics.example/): Uptime history and incident reports.
ftp://files.acme-analytics.example/export.csv | Legacy export | Invalid scheme, flagged and skipped. | Optional`;

const TRACKING_LINE_RE = /^\s*(?:\/\/|#\s(?:URL|Paste|Format|Example)\b)/;

function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

function emptyStats(inputBytes: number, lineCount: number): LlmsTxtStats {
  return {
    inputBytes,
    outputBytes: 0,
    lineCount,
    pageCount: 0,
    sectionCount: 0,
    duplicateCount: 0,
    invalidEntryCount: 0,
    derivedTitleCount: 0,
    missingDescriptionCount: 0,
    optionalCount: 0,
    issueCount: 0,
    estimatedTokens: 0,
  };
}

function collapse(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function escapeTitle(title: string): string {
  return collapse(title).replace(/([\\[\]])/g, "\\$1");
}

function formatLinkTarget(url: string): string {
  return /[()\s<>]/.test(url) ? `<${url}>` : url;
}

function isFileLike(pathname: string): boolean {
  const segment = pathname.slice(pathname.lastIndexOf("/") + 1);
  return /\.[a-z0-9]{1,8}$/i.test(segment);
}

function titleFromUrl(url: URL): string {
  const segments = url.pathname.split("/").filter(Boolean);
  const last = segments[segments.length - 1];
  if (!last) {
    return url.hostname.replace(/^www\./i, "") || "Home";
  }
  let decoded = last;
  try {
    decoded = decodeURIComponent(last);
  } catch {
    // Keep the raw segment when percent-encoding is malformed.
  }
  const withoutExtension = decoded.replace(/\.[a-z0-9]{1,8}$/i, "");
  const words = withoutExtension.replace(/[-_]+/g, " ").trim();
  if (!words) return url.hostname.replace(/^www\./i, "") || "Page";
  return words
    .split(" ")
    .map((word) => (word ? word[0].toUpperCase() + word.slice(1) : word))
    .join(" ");
}

interface PreparedUrl {
  ok: true;
  url: string;
}

interface PreparedError {
  ok: false;
  error: string;
}

function prepareUrl(
  raw: string,
  baseUrl: string,
  normalizeTrailingSlash: boolean,
): PreparedUrl | PreparedError {
  const value = raw.trim();
  if (!value) return { ok: false, error: "The URL is empty." };

  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(value);
  if (!hasScheme && !baseUrl) {
    return {
      ok: false,
      error: `"${value}" is a relative URL and no base URL is set. Add a base URL or use a full https:// link.`,
    };
  }

  let parsed: URL;
  try {
    parsed =
      hasScheme || value.startsWith("/")
        ? new URL(value, baseUrl || undefined)
        : new URL(value, `${baseUrl}/`);
  } catch {
    return { ok: false, error: `"${value}" is not a valid URL.` };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return {
      ok: false,
      error: `"${value}" uses ${parsed.protocol} — only http:// and https:// links belong in llms.txt.`,
    };
  }
  if (!parsed.hostname) {
    return { ok: false, error: `"${value}" has no host name.` };
  }

  parsed.hash = "";
  if (normalizeTrailingSlash && !parsed.pathname.endsWith("/") && !isFileLike(parsed.pathname)) {
    parsed.pathname = `${parsed.pathname}/`;
  }
  return { ok: true, url: parsed.href };
}

interface ParseAccumulator {
  entries: PageEntry[];
  issues: LlmsIssue[];
  duplicateCount: number;
  invalidEntryCount: number;
  issueCount: number;
}

interface CandidateLine {
  url: string;
  title: string;
  description: string;
  section: string;
  line: number;
}

function parseCandidateLine(rawLine: string, section: string, line: number): CandidateLine | null {
  // Markdown link list item: "- [Title](https://example.com/page/): Optional note"
  const linkMatch = rawLine.match(
    /^(?:[-*+]|\d+[.)])?\s*\[([^\]]+)\]\(\s*<?([^)\s>]+)>?\s*\)\s*(?::\s*(.*))?$/,
  );
  if (linkMatch) {
    return {
      url: linkMatch[2],
      title: collapse(linkMatch[1]),
      description: collapse(linkMatch[3] ?? ""),
      section,
      line,
    };
  }

  if (rawLine.split("|").length >= 2) {
    const parts = rawLine.split("|").map((part) => collapse(part));
    return {
      url: parts[0] ?? "",
      title: parts[1] ?? "",
      description: parts[2] ?? "",
      section: parts[3] || section,
      line,
    };
  }

  if (!/\s/.test(rawLine) && (rawLine.startsWith("/") || /^https?:\/\//i.test(rawLine))) {
    return { url: rawLine, title: "", description: "", section, line };
  }

  return null;
}

export function generateLlmsTxt(
  pagesText: string,
  options: Partial<LlmsTxtOptions> = {},
): LlmsTxtResult {
  const opts: LlmsTxtOptions = { ...DEFAULT_OPTIONS, ...options };
  const normalized = pagesText.replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  const inputBytes = byteLength(pagesText);

  const fail = (error: string, extra: { line?: number } = {}): LlmsTxtResult => ({
    ok: false,
    error,
    ...(extra.line !== undefined ? { line: extra.line } : {}),
    issues: [
      {
        severity: "error",
        message: error,
        ...(extra.line !== undefined ? { line: extra.line } : {}),
      },
    ],
    stats: { ...emptyStats(inputBytes, lines.length), issueCount: 1 },
    entries: [],
    sections: [],
  });

  if (inputBytes > MAX_INPUT_BYTES) {
    return fail(
      `This page list is ${(inputBytes / 1024).toFixed(0)} KB; the limit is ${MAX_INPUT_BYTES / 1024} KB per run. Split the list and merge the parts.`,
    );
  }

  const siteName = collapse(opts.siteName);
  if (!siteName) {
    return fail(
      "Enter a site name. The llms.txt specification starts with an H1 heading: # Site Name.",
    );
  }

  const summary = collapse(opts.summary);
  if (!summary) {
    return fail(
      "Write a one-sentence summary. llms.txt needs a blockquote line under the H1: > One sentence about the site.",
    );
  }

  if (!normalized.trim()) {
    return fail(
      "Add at least one page as URL | Title | Description | Section, a Markdown link list, or one URL per line.",
    );
  }

  let baseUrl = "";
  if (opts.baseUrl.trim()) {
    const preparedBase = prepareUrl(opts.baseUrl.trim(), "", false);
    if (!preparedBase.ok) {
      return fail(`Base URL: ${preparedBase.error}`);
    }
    baseUrl = preparedBase.url;
  }

  const acc: ParseAccumulator = {
    entries: [],
    issues: [],
    duplicateCount: 0,
    invalidEntryCount: 0,
    issueCount: 0,
  };

  const pushIssue = (issue: LlmsIssue) => {
    acc.issueCount += 1;
    if (acc.issues.length < MAX_ISSUES) acc.issues.push(issue);
  };

  const seen = new Set<string>();
  let currentSection = "";
  let derivedTitleCount = 0;
  let missingDescriptionCount = 0;

  for (let index = 0; index < lines.length; index += 1) {
    const lineNumber = index + 1;
    const rawLine = lines[index].trim();
    if (!rawLine) continue;

    const heading = rawLine.match(/^#{2,6}\s+(.*?)\s*#*$/);
    if (heading) {
      currentSection = collapse(heading[1]);
      continue;
    }
    if (rawLine.startsWith("# ")) continue;
    if (TRACKING_LINE_RE.test(rawLine)) continue;
    if (rawLine.startsWith("<!--") && rawLine.endsWith("-->")) continue;

    const candidate = parseCandidateLine(rawLine, currentSection, lineNumber);
    if (!candidate) {
      acc.invalidEntryCount += 1;
      pushIssue({
        severity: "warning",
        line: lineNumber,
        message: `Line ${lineNumber}: "${rawLine.slice(0, 60)}" is not a URL, a Markdown link, or a URL | Title | Description | Section row.`,
      });
      continue;
    }

    const prepared = prepareUrl(candidate.url, baseUrl, opts.normalizeTrailingSlash);
    if (!prepared.ok) {
      acc.invalidEntryCount += 1;
      pushIssue({
        severity: "warning",
        line: lineNumber,
        message: `Line ${lineNumber}: ${prepared.error}`,
      });
      continue;
    }

    if (opts.dedupe && seen.has(prepared.url)) {
      acc.duplicateCount += 1;
      pushIssue({
        severity: "info",
        line: lineNumber,
        message: `Line ${lineNumber}: duplicate URL ${prepared.url} was removed; the first entry wins.`,
      });
      continue;
    }
    seen.add(prepared.url);

    if (acc.entries.length >= MAX_PAGES) {
      return fail(
        `This list has more than ${MAX_PAGES.toLocaleString("en-US")} valid pages. Keep llms.txt focused: list the key pages and move the rest into llms-full.txt or a section page.`,
        { line: lineNumber },
      );
    }

    let title = collapse(candidate.title);
    let derivedTitle = false;
    if (!title) {
      title = titleFromUrl(new URL(prepared.url));
      derivedTitle = true;
      derivedTitleCount += 1;
      pushIssue({
        severity: "info",
        line: lineNumber,
        message: `Line ${lineNumber}: no title given, derived "${title}" from the URL.`,
      });
    }

    const description = collapse(candidate.description);
    if (!description) {
      missingDescriptionCount += 1;
      pushIssue({
        severity: "info",
        line: lineNumber,
        message: `Line ${lineNumber}: "${title}" has no description. Add one sentence so a crawler knows what the page covers.`,
      });
    }

    const section = opts.groupBySection ? collapse(candidate.section) || "Pages" : "Pages";

    acc.entries.push({
      url: prepared.url,
      title,
      description,
      section,
      line: lineNumber,
      derivedTitle,
    });
  }

  if (acc.entries.length === 0) {
    return {
      ok: false,
      error:
        acc.issueCount > 0
          ? "No valid http:// or https:// page URLs were found. Fix the issues below and try again."
          : "No pages were found. Add one page as URL | Title | Description | Section or a Markdown link.",
      issues: acc.issues,
      stats: {
        ...emptyStats(inputBytes, lines.length),
        invalidEntryCount: acc.invalidEntryCount,
        duplicateCount: acc.duplicateCount,
        issueCount: acc.issueCount,
        missingDescriptionCount,
        derivedTitleCount,
      },
      entries: [],
      sections: [],
    };
  }

  const grouped = new Map<string, PageEntry[]>();
  for (const entry of acc.entries) {
    const list = grouped.get(entry.section);
    if (list) list.push(entry);
    else grouped.set(entry.section, [entry]);
  }

  // Keep the Optional section last, as the llms.txt specification suggests.
  const sectionNames = [...grouped.keys()].filter((name) => name.toLowerCase() !== "optional");
  const optionalName = [...grouped.keys()].find((name) => name.toLowerCase() === "optional");
  if (optionalName) sectionNames.push(optionalName);

  const sections: LlmsSection[] = sectionNames.map((name) => {
    const sectionEntries = grouped.get(name) ?? [];
    if (opts.sortWithinSections) {
      sectionEntries.sort((a, b) => a.title.localeCompare(b.title, "en", { sensitivity: "base" }));
    }
    return { name, entries: sectionEntries };
  });

  const out: string[] = [`# ${siteName}`, "", `> ${summary}`];
  const details = collapse(opts.details);
  if (details) {
    out.push("", details);
  }

  const optionalCount = grouped.get(optionalName ?? "")?.length ?? 0;

  for (const section of sections) {
    out.push("", `## ${section.name}`, "");
    for (const entry of section.entries) {
      const target = formatLinkTarget(entry.url);
      if (opts.mode === "full") {
        out.push(`### [${escapeTitle(entry.title)}](${target})`, "");
        out.push(
          entry.description ||
            "Add the full text of this page below this heading before publishing llms-full.txt.",
        );
        out.push("");
      } else {
        const suffix = entry.description ? `: ${entry.description}` : "";
        out.push(`- [${escapeTitle(entry.title)}](${target})${suffix}`);
      }
    }
    if (opts.mode === "full" && out[out.length - 1] === "") out.pop();
  }

  const output = `${out
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trimEnd()}\n`;
  const outputBytes = byteLength(output);

  return {
    ok: true,
    output,
    issues: acc.issues,
    entries: acc.entries,
    sections,
    stats: {
      inputBytes,
      outputBytes,
      lineCount: lines.length,
      pageCount: acc.entries.length,
      sectionCount: sections.length,
      duplicateCount: acc.duplicateCount,
      invalidEntryCount: acc.invalidEntryCount,
      derivedTitleCount,
      missingDescriptionCount,
      optionalCount,
      issueCount: acc.issueCount,
      estimatedTokens: Math.ceil(output.length / 4),
    },
  };
}
