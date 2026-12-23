export const MAX_INPUT_BYTES = 25 * 1024 * 1024;
export const MAX_URLS = 250_000;
export const MAX_ISSUES = 50;

export type SitemapSort = "document" | "url";

export interface SitemapOptions {
  /** Add the <lastmod> value and a status column. */
  includeLastmod: boolean;
  /** Add the <changefreq> value. */
  includeChangefreq: boolean;
  /** Add the <priority> value. */
  includePriority: boolean;
  /** Add the source sitemap file name. */
  includeSource: boolean;
  /** Add section and depth columns that make spreadsheet pivots easier. */
  includeAuditColumns: boolean;
  /** Collapse URLs that normalize to the same key. */
  dedupe: boolean;
  /** Remove #fragments; they never identify a separate server response. */
  stripFragments: boolean;
  /** Remove utm_*, gclid, fbclid, and similar campaign parameters. */
  dropTrackingParams: boolean;
  sort: SitemapSort;
  /** Prefix the CSV with a UTF-8 BOM so Excel reads it as UTF-8. */
  includeBom: boolean;
}

export const DEFAULT_OPTIONS: SitemapOptions = {
  includeLastmod: true,
  includeChangefreq: true,
  includePriority: true,
  includeSource: true,
  includeAuditColumns: true,
  dedupe: true,
  stripFragments: true,
  dropTrackingParams: true,
  sort: "document",
  includeBom: true,
};

export type LastmodStatus = "ok" | "date-only" | "no-timezone" | "missing" | "invalid" | "future";

export interface SitemapIssue {
  severity: "warning" | "error";
  message: string;
  line?: number;
  column?: number;
  url?: string;
  source?: string;
}

export interface SitemapUrlRow {
  url: string;
  lastmod: string;
  lastmodStatus: LastmodStatus;
  changefreq: string;
  priority: string;
  source: string;
  section: string;
  depth: number;
}

export interface ChildSitemap {
  loc: string;
  lastmod: string;
  /** The file or concatenated document that declared this child sitemap. */
  source: string;
  /** True when a loaded sitemap file name matches this child's file name. */
  loaded: boolean;
  loadedUrls: number;
}

export interface SitemapStats {
  inputBytes: number;
  outputBytes: number;
  urlsetCount: number;
  sitemapIndexCount: number;
  childSitemapCount: number;
  loadedChildSitemapCount: number;
  rawUrlCount: number;
  rowCount: number;
  duplicateCount: number;
  invalidUrlCount: number;
  invalidChildSitemapCount: number;
  missingLocCount: number;
  missingLastmodCount: number;
  invalidLastmodCount: number;
  futureLastmodCount: number;
  dateOnlyLastmodCount: number;
  noTimezoneLastmodCount: number;
  issueCount: number;
  sectionCount: number;
  sourceCount: number;
}

export interface SectionCount {
  section: string;
  count: number;
}

export interface SourceCount {
  name: string;
  urlCount: number;
}

interface ResultBase {
  issues: SitemapIssue[];
  stats: SitemapStats;
  childSitemaps: ChildSitemap[];
  sections: SectionCount[];
  sources: SourceCount[];
}

export type SitemapResult =
  | ({ ok: true; csv: string; rows: SitemapUrlRow[] } & ResultBase)
  | ({ ok: false; error: string; line?: number; column?: number } & ResultBase);

const SAMPLE_PARTS = [
  `<!-- sitemap-file: sitemap-index.xml -->
<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <sitemap>
    <loc>https://acme-store.example/pages-sitemap.xml</loc>
    <lastmod>2026-12-10</lastmod>
  </sitemap>
  <sitemap>
    <loc>https://acme-store.example/blog-sitemap.xml</loc>
    <lastmod>2026-12-12T08:30:00+05:30</lastmod>
  </sitemap>
</sitemapindex>`,
  `<!-- sitemap-file: pages-sitemap.xml -->
<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>https://acme-store.example/</loc>
    <lastmod>2026-12-01</lastmod>
    <changefreq>weekly</changefreq>
    <priority>1.0</priority>
  </url>
  <url>
    <loc>https://acme-store.example/pricing/</loc>
    <lastmod>2026-11-20T10:15:00Z</lastmod>
    <priority>0.8</priority>
  </url>
  <url>
    <loc>https://acme-store.example/pricing/?utm_source=newsletter</loc>
  </url>
  <url>
    <loc>https://acme-store.example/café/</loc>
    <lastmod>2026-02-30</lastmod>
  </url>
  <url>
    <loc>https://acme-store.example/contact/</loc>
  </url>
  <url>
    <loc>https://acme-store.example/search/?q=csv&amp;sort=new</loc>
  </url>
</urlset>`,
  `<!-- sitemap-file: blog-sitemap.xml -->
<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>https://acme-store.example/blog/sitemap-audit/</loc>
    <lastmod>2026-12-12</lastmod>
  </url>
  <url>
    <loc>https://acme-store.example/blog/csv-import/?utm_campaign=launch#section</loc>
    <lastmod>2026-12-11T09:00:00Z</lastmod>
  </url>
  <url>
    <loc>https://acme-store.example/blog/</loc>
  </url>
  <url>
    <loc>https://acme-store.example/blog/tools,reviews/</loc>
    <lastmod>2026-12-09T12:00:00+05:30</lastmod>
  </url>
</urlset>`,
];

export const SAMPLE_INPUT = SAMPLE_PARTS.join("\n\n");

const TRACKING_PARAMS = new Set([
  "gclid",
  "dclid",
  "fbclid",
  "msclkid",
  "mc_cid",
  "mc_eid",
  "_ga",
  "_gl",
  "igshid",
  "yclid",
]);

function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

function escapeCsvCell(value: string | number): string {
  const raw = String(value);
  const guarded = /^[=+\-@\t\r]/.test(raw) && !/^https?:\/\//i.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(guarded) ? `"${guarded.replace(/"/g, '""')}"` : guarded;
}

function removeTrackingParams(url: URL): boolean {
  const keys = [...url.searchParams.keys()];
  let changed = false;
  for (const key of keys) {
    const lower = key.toLowerCase();
    if (lower.startsWith("utm_") || TRACKING_PARAMS.has(lower)) {
      url.searchParams.delete(key);
      changed = true;
    }
  }
  return changed;
}

function parseHttpUrl(raw: string): URL | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (!url.hostname) return null;
    return url;
  } catch {
    return null;
  }
}

function sectionOf(pathname: string): string {
  const segments = pathname.split("/").filter(Boolean);
  return segments.length === 0 ? "/" : `/${segments[0]}/`;
}

function depthOf(pathname: string): number {
  return pathname.split("/").filter(Boolean).length;
}

function isLeapYear(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

function validDateParts(year: number, month: number, day: number): boolean {
  if (year < 1000 || year > 9999 || month < 1 || month > 12 || day < 1) return false;
  const days = [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day <= days[month - 1];
}

const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATE_TIME_RE =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|[+-]\d{2}:\d{2})?$/;

interface LastmodInfo {
  status: LastmodStatus;
  ms?: number;
}

function parseLastmod(rawValue: string, now: Date): LastmodInfo {
  const value = rawValue.trim();
  if (!value) return { status: "missing" };

  const dateOnly = value.match(DATE_ONLY_RE);
  if (dateOnly) {
    const year = Number(dateOnly[1]);
    const month = Number(dateOnly[2]);
    const day = Number(dateOnly[3]);
    if (!validDateParts(year, month, day)) return { status: "invalid" };
    const ms = Date.UTC(year, month - 1, day);
    if (ms > now.getTime()) return { status: "future", ms };
    return { status: "date-only", ms };
  }

  const full = value.match(DATE_TIME_RE);
  if (!full) return { status: "invalid" };

  const year = Number(full[1]);
  const month = Number(full[2]);
  const day = Number(full[3]);
  const hour = Number(full[4]);
  const minute = Number(full[5]);
  const second = full[6] ? Number(full[6]) : 0;
  if (!validDateParts(year, month, day)) return { status: "invalid" };
  if (hour > 23 || minute > 59 || second > 59) return { status: "invalid" };

  const zone = full[8];
  if (!zone) {
    const ms = Date.UTC(year, month - 1, day, hour, minute, second);
    if (ms > now.getTime()) return { status: "future", ms };
    return { status: "no-timezone", ms };
  }

  if (zone !== "Z") {
    const offset = zone.match(/^([+-])(\d{2}):(\d{2})$/);
    if (!offset) return { status: "invalid" };
    const offsetHours = Number(offset[2]);
    const offsetMinutes = Number(offset[3]);
    if (offsetHours > 14 || offsetMinutes > 59) return { status: "invalid" };
  }

  const ms = Date.parse(value);
  if (Number.isNaN(ms)) return { status: "invalid" };
  if (ms > now.getTime()) return { status: "future", ms };
  return { status: "ok", ms };
}

function basenameOf(value: string): string {
  try {
    const url = new URL(value);
    const path = url.pathname;
    return path.slice(path.lastIndexOf("/") + 1).toLowerCase() || url.hostname.toLowerCase();
  } catch {
    return value.split(/[\\/]/).pop()?.toLowerCase() ?? value.toLowerCase();
  }
}

function isNameChar(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return (
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    (code >= 48 && code <= 57) ||
    code === 95 ||
    code === 58 ||
    code === 45 ||
    code === 46 ||
    code >= 0x80
  );
}

function isNameStart(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return (
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    code === 95 ||
    code === 58 ||
    code >= 0x80
  );
}

function localName(raw: string): string {
  const colon = raw.lastIndexOf(":");
  return (colon === -1 ? raw : raw.slice(colon + 1)).toLowerCase();
}

interface StackItem {
  local: string;
  kind: "root" | "entry" | "field" | "other";
  index: number;
}

interface RootState {
  type: "urlset" | "sitemapindex";
  source: string;
}

interface EntryDraft {
  kind: "url" | "sitemap";
  source: string;
  index: number;
  loc: string;
  locIndex?: number;
  lastmod: string;
  lastmodIndex?: number;
  changefreq: string;
  priority: string;
}

interface FieldDraft {
  name: "loc" | "lastmod" | "changefreq" | "priority";
  value: string;
  index: number;
}

class SitemapSyntaxError extends Error {
  constructor(
    message: string,
    readonly line: number,
    readonly column: number,
  ) {
    super(message);
    this.name = "SitemapSyntaxError";
  }
}

export function parseSitemapToCsv(
  raw: string,
  options: Partial<SitemapOptions> = {},
  now: Date = new Date(),
): SitemapResult {
  const inputBytes = byteLength(raw);
  if (inputBytes > MAX_INPUT_BYTES) {
    const error = `This sitemap is ${(inputBytes / (1024 * 1024)).toFixed(1)} MB; the browser limit is ${MAX_INPUT_BYTES / (1024 * 1024)} MB per run. Split the sitemap bundle and convert the parts separately.`;
    return {
      ok: false,
      error,
      issues: [{ severity: "error", message: error }],
      stats: emptyStats(inputBytes, 1),
      childSitemaps: [],
      sections: [],
      sources: [],
    };
  }

  if (!raw.trim()) {
    const error = "Paste an XML sitemap, open a .xml file, or click Load Example to start.";
    return {
      ok: false,
      error,
      issues: [{ severity: "error", message: error }],
      stats: emptyStats(inputBytes, 1),
      childSitemaps: [],
      sections: [],
      sources: [],
    };
  }

  const opts: SitemapOptions = { ...DEFAULT_OPTIONS, ...options };
  const lineStarts = [0];
  for (let k = 0; k < raw.length; k += 1) {
    if (raw.charCodeAt(k) === 10) lineStarts.push(k + 1);
  }

  function locate(index: number): { line: number; column: number } {
    const clamped = Math.max(0, Math.min(index, raw.length));
    let low = 0;
    let high = lineStarts.length - 1;
    while (low <= high) {
      const mid = (low + high) >> 1;
      if (lineStarts[mid] <= clamped) low = mid + 1;
      else high = mid - 1;
    }
    const lineIndex = Math.max(0, high);
    return { line: lineIndex + 1, column: clamped - lineStarts[lineIndex] + 1 };
  }

  function fail(index: number, message: string): never {
    const { line, column } = locate(index);
    throw new SitemapSyntaxError(message, line, column);
  }

  const issues: SitemapIssue[] = [];
  const rows: SitemapUrlRow[] = [];
  const childSitemaps: ChildSitemap[] = [];
  const sourceSeen = new Set<string>();
  const seenUrls = new Set<string>();

  let issueCount = 0;
  let rootCount = 0;
  let urlsetCount = 0;
  let sitemapIndexCount = 0;
  let rawUrlCount = 0;
  let duplicateCount = 0;
  let invalidUrlCount = 0;
  let invalidChildSitemapCount = 0;
  let missingLocCount = 0;
  let missingLastmodCount = 0;
  let invalidLastmodCount = 0;
  let futureLastmodCount = 0;
  let dateOnlyLastmodCount = 0;
  let noTimezoneLastmodCount = 0;

  function addIssue(issue: SitemapIssue): void {
    issueCount += 1;
    if (issues.length < MAX_ISSUES) issues.push(issue);
  }

  function issueAt(index: number, message: string, extra: Partial<SitemapIssue> = {}): void {
    const { line, column } = locate(index);
    addIssue({ severity: "warning", message, line, column, ...extra });
  }

  function decodeEntities(text: string, baseIndex: number): string {
    if (!text.includes("&")) return text;
    let result = "";
    let cursor = 0;
    while (cursor < text.length) {
      const amp = text.indexOf("&", cursor);
      if (amp === -1) {
        result += text.slice(cursor);
        break;
      }
      result += text.slice(cursor, amp);
      const semicolon = text.indexOf(";", amp + 1);
      if (semicolon === -1 || semicolon - amp > 20) {
        fail(baseIndex + amp, "Unescaped '&' in XML text. Write &amp; for an ampersand.");
      }
      const entity = text.slice(amp + 1, semicolon);
      if (entity === "amp") result += "&";
      else if (entity === "lt") result += "<";
      else if (entity === "gt") result += ">";
      else if (entity === "quot") result += '"';
      else if (entity === "apos") result += "'";
      else if (entity.startsWith("#")) {
        const isHex = entity[1] === "x" || entity[1] === "X";
        const digits = isHex ? entity.slice(2) : entity.slice(1);
        if (!digits || !(isHex ? /^[0-9a-f]+$/i : /^\d+$/).test(digits)) {
          fail(baseIndex + amp, `Invalid XML character reference &${entity};`);
        }
        const codePoint = Number.parseInt(digits, isHex ? 16 : 10);
        const valid =
          codePoint === 0x9 ||
          codePoint === 0xa ||
          codePoint === 0xd ||
          (codePoint >= 0x20 && codePoint <= 0xd7ff) ||
          (codePoint >= 0xe000 && codePoint <= 0xfffd) ||
          (codePoint >= 0x10000 && codePoint <= 0x10ffff);
        if (!valid) fail(baseIndex + amp, `Invalid XML code point in &${entity};`);
        result += String.fromCodePoint(codePoint);
      } else {
        fail(
          baseIndex + amp,
          `Unknown XML entity &${entity};. Only the five XML entities and numeric references are supported.`,
        );
      }
      cursor = semicolon + 1;
    }
    return result;
  }

  const stack: StackItem[] = [];
  let root: RootState | null = null;
  let entry: EntryDraft | null = null;
  let field: FieldDraft | null = null;
  let pendingSource: string | null = null;

  function appendFieldText(text: string, baseIndex: number): void {
    if (field) field.value += decodeEntities(text, baseIndex);
  }

  function appendFieldCdata(text: string): void {
    if (field) field.value += text;
  }

  function finalizeField(): void {
    const current = field;
    field = null;
    if (!current || !entry) return;
    const value = current.value.trim();
    if (current.name === "loc") {
      entry.loc = value;
      entry.locIndex = current.index;
    } else if (current.name === "lastmod") {
      entry.lastmod = value;
      entry.lastmodIndex = current.index;
    } else if (current.name === "changefreq") {
      entry.changefreq = value;
    } else {
      entry.priority = value;
    }
  }

  function finalizeEntry(): void {
    const current = entry;
    entry = null;
    if (!current) return;

    const loc = current.loc.trim();
    if (!loc) {
      missingLocCount += 1;
      issueAt(
        current.locIndex ?? current.index,
        `A <${current.kind}> entry in ${current.source} has no <loc> value and was skipped.`,
        { source: current.source },
      );
      return;
    }

    if (!parseHttpUrl(loc)) {
      if (current.kind === "url") invalidUrlCount += 1;
      else invalidChildSitemapCount += 1;
      issueAt(
        current.locIndex ?? current.index,
        `"${loc}" is not an absolute http:// or https:// URL and was skipped.`,
        { source: current.source, url: loc },
      );
      return;
    }

    if (current.kind === "sitemap") {
      childSitemaps.push({
        loc,
        lastmod: current.lastmod.trim(),
        source: current.source,
        loaded: false,
        loadedUrls: 0,
      });
      return;
    }

    rawUrlCount += 1;
    if (rawUrlCount > MAX_URLS) {
      fail(
        current.index,
        `This input has more than ${MAX_URLS.toLocaleString("en-US")} page URLs. Split the sitemap bundle and convert the parts separately.`,
      );
    }

    const parsed = parseHttpUrl(loc) as URL;
    let output = loc;
    let changed = false;
    if (opts.stripFragments && parsed.hash) {
      parsed.hash = "";
      changed = true;
    }
    if (opts.dropTrackingParams && removeTrackingParams(parsed)) changed = true;
    if (changed) output = parsed.href;

    const keyUrlSearch = parsed.search;
    let key = "";
    if (opts.dedupe) {
      if (!keyUrlSearch && !parsed.hash) {
        key = parsed.href;
      } else {
        const keyUrl = new URL(parsed.href);
        if (opts.stripFragments) keyUrl.hash = "";
        if (opts.dropTrackingParams) removeTrackingParams(keyUrl);
        if (keyUrl.search) keyUrl.searchParams.sort();
        key = keyUrl.toString();
      }
      if (seenUrls.has(key)) {
        duplicateCount += 1;
        return;
      }
      seenUrls.add(key);
    }

    const lastmod = parseLastmod(current.lastmod, now);
    if (lastmod.status === "missing") {
      missingLastmodCount += 1;
    } else if (lastmod.status === "invalid") {
      invalidLastmodCount += 1;
      issueAt(
        current.lastmodIndex ?? current.index,
        `Invalid <lastmod> "${current.lastmod.trim()}" for ${output}. Use a W3C date (YYYY-MM-DD) or datetime with a timezone.`,
        { source: current.source, url: output },
      );
    } else if (lastmod.status === "future") {
      futureLastmodCount += 1;
    } else if (lastmod.status === "date-only") {
      dateOnlyLastmodCount += 1;
    } else if (lastmod.status === "no-timezone") {
      noTimezoneLastmodCount += 1;
    }

    rows.push({
      url: output,
      lastmod: current.lastmod.trim(),
      lastmodStatus: lastmod.status,
      changefreq: current.changefreq.trim(),
      priority: current.priority.trim(),
      source: current.source,
      section: sectionOf(parsed.pathname),
      depth: depthOf(parsed.pathname),
    });
  }

  function finalizeRoot(): void {
    if (!root) return;
    if (root.type === "urlset") urlsetCount += 1;
    else sitemapIndexCount += 1;
    root = null;
  }

  function handleStartTag(local: string, selfClosing: boolean, index: number): void {
    if (field) {
      fail(
        index,
        `Unexpected <${local}> inside <${field.name}>; sitemap fields contain text only.`,
      );
    }

    if (local === "urlset" || local === "sitemapindex") {
      if (root) {
        fail(
          index,
          `Nested <${local}> is not supported. A sitemap index cannot contain another sitemap index.`,
        );
      }
      rootCount += 1;
      const source =
        pendingSource ?? (rootCount === 1 ? "pasted-sitemap.xml" : `sitemap-${rootCount}.xml`);
      pendingSource = null;
      sourceSeen.add(source);
      root = { type: local, source };
      if (selfClosing) {
        finalizeRoot();
        return;
      }
      stack.push({ local, kind: "root", index });
      return;
    }

    if (!root) {
      if (
        local === "html" ||
        local === "rss" ||
        local === "feed" ||
        local === "url" ||
        local === "loc"
      ) {
        fail(
          index,
          `This looks like <${local}> content, not an XML sitemap. Expected a <urlset> or <sitemapindex> root element.`,
        );
      }
      fail(
        index,
        `Unexpected root element <${local}>. Expected a <urlset> or <sitemapindex> root element.`,
      );
    }

    const parent = stack[stack.length - 1];
    const rootType = root.type;

    if (parent?.kind === "root") {
      const expected = rootType === "urlset" ? "url" : "sitemap";
      if (local === expected) {
        entry = {
          kind: expected,
          source: root.source,
          index,
          loc: "",
          lastmod: "",
          changefreq: "",
          priority: "",
        };
        if (selfClosing) {
          finalizeEntry();
          return;
        }
        stack.push({ local, kind: "entry", index });
        return;
      }
      if (local === "url" || local === "sitemap") {
        fail(index, `Unexpected <${local}> inside <${rootType}>. Expected <${expected}>.`);
      }
      if (
        local === "loc" ||
        local === "lastmod" ||
        local === "changefreq" ||
        local === "priority"
      ) {
        fail(index, `Field <${local}> must be inside <${expected}>.`);
      }
      if (!selfClosing) stack.push({ local, kind: "other", index });
      return;
    }

    if (parent?.kind === "entry") {
      if (local === "url" || local === "sitemap") {
        fail(index, `Nested <${local}> entries are not valid.`);
      }
      if (
        local === "loc" ||
        local === "lastmod" ||
        local === "changefreq" ||
        local === "priority"
      ) {
        field = { name: local, value: "", index };
        if (selfClosing) {
          finalizeField();
          return;
        }
        stack.push({ local, kind: "field", index });
        return;
      }
      if (!selfClosing) stack.push({ local, kind: "other", index });
      return;
    }

    if (!selfClosing) stack.push({ local, kind: "other", index });
  }

  function handleEndTag(local: string, index: number): void {
    const top = stack[stack.length - 1];
    if (!top) fail(index, `Unexpected closing tag </${local}>.`);
    if (top.local !== local) {
      const opened = locate(top.index);
      fail(
        index,
        `Unexpected closing tag </${local}>; expected </${top.local}> opened on line ${opened.line}.`,
      );
    }
    stack.pop();
    if (top.kind === "field") finalizeField();
    else if (top.kind === "entry") finalizeEntry();
    else if (top.kind === "root") finalizeRoot();
  }

  function readStartTag(index: number): { local: string; selfClosing: boolean; end: number } {
    let cursor = index + 1;
    while (cursor < raw.length && isNameChar(raw[cursor])) cursor += 1;
    const rawName = raw.slice(index + 1, cursor);
    if (!rawName) fail(index, "Expected an element name after '<'.");

    let quote: string | null = null;
    while (cursor < raw.length) {
      const ch = raw[cursor];
      if (quote) {
        if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === "<") {
        fail(cursor, `Unexpected '<' inside the <${rawName}> start tag.`);
      } else if (ch === ">") {
        break;
      }
      cursor += 1;
    }
    if (cursor >= raw.length) fail(index, `Unclosed start tag <${rawName}>.`);
    const selfClosing = raw[cursor - 1] === "/";
    return { local: localName(rawName), selfClosing, end: cursor + 1 };
  }

  try {
    let cursor = raw.charCodeAt(0) === 0xfeff ? 1 : 0;
    while (cursor < raw.length) {
      const left = raw.indexOf("<", cursor);
      if (left === -1) {
        if (field) appendFieldText(raw.slice(cursor), cursor);
        break;
      }
      if (left > cursor && field) {
        appendFieldText(raw.slice(cursor, left), cursor);
      }

      if (raw.startsWith("<!--", left)) {
        const close = raw.indexOf("-->", left + 4);
        if (close === -1) fail(left, "Unclosed XML comment.");
        const content = raw.slice(left + 4, close);
        const marker = content.match(/^\s*sitemap-file:\s*(.+?)\s*$/i);
        if (marker) pendingSource = marker[1].slice(0, 160);
        cursor = close + 3;
        continue;
      }

      if (raw.startsWith("<![CDATA[", left)) {
        const close = raw.indexOf("]]>", left + 9);
        if (close === -1) fail(left, "Unclosed CDATA section.");
        if (field) appendFieldCdata(raw.slice(left + 9, close));
        cursor = close + 3;
        continue;
      }

      if (raw.startsWith("<!DOCTYPE", left) || raw.startsWith("<!doctype", left)) {
        fail(
          left,
          "DOCTYPE declarations are not used by sitemaps and are rejected to keep parsing safe.",
        );
      }

      if (raw.startsWith("<!", left)) {
        fail(
          left,
          "Unsupported XML declaration. Only comments, CDATA, and processing instructions are allowed.",
        );
      }

      if (raw.startsWith("<?", left)) {
        const close = raw.indexOf("?>", left + 2);
        if (close === -1) fail(left, "Unclosed processing instruction.");
        cursor = close + 2;
        continue;
      }

      if (raw.startsWith("</", left)) {
        let end = left + 2;
        while (end < raw.length && raw[end] !== ">") end += 1;
        if (end >= raw.length) fail(left, "Unclosed closing tag.");
        const rawName = raw.slice(left + 2, end).trim();
        if (!rawName || /[\s<]/.test(rawName)) fail(left, "Invalid closing tag.");
        handleEndTag(localName(rawName), left);
        cursor = end + 1;
        continue;
      }

      const next = raw[left + 1];
      if (!next || !isNameStart(next)) {
        fail(left, "Unexpected '<' in XML text. Escape a literal less-than sign as &lt;.");
      }

      const tag = readStartTag(left);
      handleStartTag(tag.local, tag.selfClosing, left);
      cursor = tag.end;
    }

    if (stack.length > 0) {
      const top = stack[stack.length - 1];
      const opened = locate(top.index);
      fail(top.index, `Unclosed <${top.local}> tag opened on line ${opened.line}.`);
    }

    if (rootCount === 0) {
      fail(0, "No <urlset> or <sitemapindex> root element was found in this input.");
    }
  } catch (error) {
    if (error instanceof SitemapSyntaxError) {
      const issue: SitemapIssue = {
        severity: "error",
        message: error.message,
        line: error.line,
        column: error.column,
      };
      const summaries = summarize(rows, childSitemaps, sourceSeen);
      const stats = buildStats({
        inputBytes,
        outputBytes: 0,
        rows,
        sections: summaries.sections,
        sources: summaries.sources,
        childSitemaps,
        issueCount,
        urlsetCount,
        sitemapIndexCount,
        rawUrlCount,
        duplicateCount,
        invalidUrlCount,
        invalidChildSitemapCount,
        missingLocCount,
        missingLastmodCount,
        invalidLastmodCount,
        futureLastmodCount,
        dateOnlyLastmodCount,
        noTimezoneLastmodCount,
      });
      return {
        ok: false,
        error: `Line ${error.line}, column ${error.column}: ${error.message}`,
        line: error.line,
        column: error.column,
        issues: [issue, ...issues].slice(0, MAX_ISSUES),
        stats,
        childSitemaps,
        sections: summaries.sections,
        sources: summaries.sources,
      };
    }
    throw error;
  }

  if (opts.sort === "url") {
    rows.sort((a, b) => (a.url < b.url ? -1 : a.url > b.url ? 1 : 0));
  }

  const summaries = summarize(rows, childSitemaps, sourceSeen);
  const csv = rows.length > 0 ? generateCsv(rows, opts) : "";
  const stats = buildStats({
    inputBytes,
    outputBytes: csv ? byteLength(csv) : 0,
    rows,
    sections: summaries.sections,
    sources: summaries.sources,
    childSitemaps,
    issueCount,
    urlsetCount,
    sitemapIndexCount,
    rawUrlCount,
    duplicateCount,
    invalidUrlCount,
    invalidChildSitemapCount,
    missingLocCount,
    missingLastmodCount,
    invalidLastmodCount,
    futureLastmodCount,
    dateOnlyLastmodCount,
    noTimezoneLastmodCount,
  });

  return {
    ok: true,
    csv,
    rows,
    issues,
    stats,
    childSitemaps,
    sections: summaries.sections,
    sources: summaries.sources,
  };
}

interface Summary {
  sections: SectionCount[];
  sources: SourceCount[];
}

function summarize(
  rows: SitemapUrlRow[],
  childSitemaps: ChildSitemap[],
  sourceSeen: Set<string>,
): Summary {
  const sourceMap = new Map<string, number>();
  for (const name of sourceSeen) sourceMap.set(name, 0);
  for (const row of rows) sourceMap.set(row.source, (sourceMap.get(row.source) ?? 0) + 1);
  const sources: SourceCount[] = [...sourceMap.entries()].map(([name, urlCount]) => ({
    name,
    urlCount,
  }));

  const loadedByName = new Map<string, number>();
  for (const source of sources) loadedByName.set(basenameOf(source.name), source.urlCount);
  for (const child of childSitemaps) {
    const key = basenameOf(child.loc);
    const count = loadedByName.get(key);
    child.loaded = count !== undefined;
    child.loadedUrls = count ?? 0;
  }

  const sectionMap = new Map<string, number>();
  for (const row of rows) sectionMap.set(row.section, (sectionMap.get(row.section) ?? 0) + 1);
  const sections: SectionCount[] = [...sectionMap.entries()]
    .map(([section, count]) => ({ section, count }))
    .sort((a, b) => b.count - a.count || a.section.localeCompare(b.section));

  return { sections, sources };
}

interface BuildStatsInput {
  inputBytes: number;
  outputBytes: number;
  rows: SitemapUrlRow[];
  sections: SectionCount[];
  sources: SourceCount[];
  childSitemaps: ChildSitemap[];
  issueCount: number;
  urlsetCount: number;
  sitemapIndexCount: number;
  rawUrlCount: number;
  duplicateCount: number;
  invalidUrlCount: number;
  invalidChildSitemapCount: number;
  missingLocCount: number;
  missingLastmodCount: number;
  invalidLastmodCount: number;
  futureLastmodCount: number;
  dateOnlyLastmodCount: number;
  noTimezoneLastmodCount: number;
}

function buildStats(input: BuildStatsInput): SitemapStats {
  return {
    inputBytes: input.inputBytes,
    outputBytes: input.outputBytes,
    urlsetCount: input.urlsetCount,
    sitemapIndexCount: input.sitemapIndexCount,
    childSitemapCount: input.childSitemaps.length,
    loadedChildSitemapCount: input.childSitemaps.filter((child) => child.loaded).length,
    rawUrlCount: input.rawUrlCount,
    rowCount: input.rows.length,
    duplicateCount: input.duplicateCount,
    invalidUrlCount: input.invalidUrlCount,
    invalidChildSitemapCount: input.invalidChildSitemapCount,
    missingLocCount: input.missingLocCount,
    missingLastmodCount: input.missingLastmodCount,
    invalidLastmodCount: input.invalidLastmodCount,
    futureLastmodCount: input.futureLastmodCount,
    dateOnlyLastmodCount: input.dateOnlyLastmodCount,
    noTimezoneLastmodCount: input.noTimezoneLastmodCount,
    issueCount: input.issueCount,
    sectionCount: input.sections.length,
    sourceCount: input.sources.length,
  };
}

function emptyStats(inputBytes: number, issueCount: number): SitemapStats {
  return {
    inputBytes,
    outputBytes: 0,
    urlsetCount: 0,
    sitemapIndexCount: 0,
    childSitemapCount: 0,
    loadedChildSitemapCount: 0,
    rawUrlCount: 0,
    rowCount: 0,
    duplicateCount: 0,
    invalidUrlCount: 0,
    invalidChildSitemapCount: 0,
    missingLocCount: 0,
    missingLastmodCount: 0,
    invalidLastmodCount: 0,
    futureLastmodCount: 0,
    dateOnlyLastmodCount: 0,
    noTimezoneLastmodCount: 0,
    issueCount,
    sectionCount: 0,
    sourceCount: 0,
  };
}

function generateCsv(rows: SitemapUrlRow[], opts: SitemapOptions): string {
  const headers = ["url"];
  if (opts.includeAuditColumns) headers.push("section", "depth");
  if (opts.includeLastmod) headers.push("lastmod", "lastmod_status");
  if (opts.includeChangefreq) headers.push("changefreq");
  if (opts.includePriority) headers.push("priority");
  if (opts.includeSource) headers.push("sitemap");

  const lines = [headers.map((header) => escapeCsvCell(header)).join(",")];
  for (const row of rows) {
    const cells: (string | number)[] = [row.url];
    if (opts.includeAuditColumns) cells.push(row.section, row.depth);
    if (opts.includeLastmod) cells.push(row.lastmod, row.lastmodStatus);
    if (opts.includeChangefreq) cells.push(row.changefreq);
    if (opts.includePriority) cells.push(row.priority);
    if (opts.includeSource) cells.push(row.source);
    lines.push(cells.map((cell) => escapeCsvCell(cell)).join(","));
  }

  const body = `${lines.join("\r\n")}\r\n`;
  return opts.includeBom ? `\uFEFF${body}` : body;
}
