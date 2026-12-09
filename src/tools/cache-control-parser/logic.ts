/**
 * Pure Cache-Control parsing and freshness analysis.
 * No React, DOM, or network imports so the same code runs in tests and the tab.
 */

export type DirectiveScope = "request" | "response" | "both";
export type ValueRule = "required" | "optional" | "none";

export interface DirectiveDefinition {
  name: string;
  scope: DirectiveScope;
  value: ValueRule;
  summary: string;
}

export const DIRECTIVE_DEFINITIONS: DirectiveDefinition[] = [
  {
    name: "max-age",
    scope: "both",
    value: "required",
    summary:
      "Freshness lifetime in seconds for browsers and shared caches. The main TTL directive for a response.",
  },
  {
    name: "s-maxage",
    scope: "response",
    value: "required",
    summary:
      "Shared-cache lifetime in seconds. Overrides max-age for CDNs and proxies, and browsers ignore it.",
  },
  {
    name: "no-store",
    scope: "both",
    value: "none",
    summary: "Do not store the request or response in any cache, including the browser disk cache.",
  },
  {
    name: "no-cache",
    scope: "both",
    value: "optional",
    summary:
      "A cache may store the response but must revalidate it before every reuse. An optional field list narrows this to those headers.",
  },
  {
    name: "must-revalidate",
    scope: "response",
    value: "none",
    summary:
      "Once stale, the cache must revalidate successfully. It may not serve a stale copy to save a round trip.",
  },
  {
    name: "proxy-revalidate",
    scope: "response",
    value: "none",
    summary:
      "The shared-cache version of must-revalidate. Browsers may still serve stale copies under their own rules.",
  },
  {
    name: "must-understand",
    scope: "response",
    value: "none",
    summary:
      "A cache must understand the status code before it stores the response; else it behaves like no-store.",
  },
  {
    name: "public",
    scope: "response",
    value: "none",
    summary:
      "Marks the response as safe for shared caches even when a request carries Authorization.",
  },
  {
    name: "private",
    scope: "response",
    value: "optional",
    summary:
      "Only the browser may store the response; shared caches must not. An optional field list is informational.",
  },
  {
    name: "immutable",
    scope: "response",
    value: "none",
    summary:
      "The body will not change during its lifetime, so a reload should not revalidate it. Pair it with a long max-age.",
  },
  {
    name: "no-transform",
    scope: "both",
    value: "none",
    summary: "Proxies may not resize images, recompress bodies, or otherwise change the payload.",
  },
  {
    name: "stale-while-revalidate",
    scope: "response",
    value: "required",
    summary:
      "After the response goes stale, a cache may serve it for this many seconds while it refreshes in the background.",
  },
  {
    name: "stale-if-error",
    scope: "response",
    value: "required",
    summary:
      "Serve the stale copy for this many seconds when revalidation fails with a 5xx or a network error.",
  },
  {
    name: "max-stale",
    scope: "request",
    value: "optional",
    summary:
      "A request directive that accepts a response this many seconds past its lifetime. No value accepts any staleness.",
  },
  {
    name: "min-fresh",
    scope: "request",
    value: "required",
    summary: "A request directive that asks for a copy that stays fresh for at least this long.",
  },
  {
    name: "only-if-cached",
    scope: "request",
    value: "none",
    summary: "A request directive that forbids a network fetch when the cache has no usable copy.",
  },
];

const DEFINITION_MAP = new Map(DIRECTIVE_DEFINITIONS.map((item) => [item.name, item]));

const SECONDS_DIRECTIVES = new Set([
  "max-age",
  "s-maxage",
  "stale-while-revalidate",
  "stale-if-error",
  "min-fresh",
  "max-stale",
]);

const TOKEN_RE = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const DIGITS_RE = /^\d{1,10}$/;
const MAX_DELTA_SECONDS = 2_147_483_648;

export function describeDirective(name: string): string {
  return (
    DEFINITION_MAP.get(name.toLowerCase())?.summary ??
    "Extension directive. A cache that does not recognise it must ignore it."
  );
}

export function getDirectiveDefinition(name: string): DirectiveDefinition | null {
  return DEFINITION_MAP.get(name.toLowerCase()) ?? null;
}

export type IssueLevel = "error" | "warning" | "info";

export interface CacheIssue {
  level: IssueLevel;
  code: string;
  message: string;
}

export interface ParsedDirective {
  index: number;
  name: string;
  value: string | null;
  quoted: boolean;
  seconds: number | null;
  known: boolean;
  duplicate: boolean;
}

export interface CacheControlParse {
  header: string;
  ok: boolean;
  directives: ParsedDirective[];
  issues: CacheIssue[];
}

/** Splits on commas that are not inside double quotes. */
function splitTopLevel(input: string): string[] {
  const parts: string[] = [];
  let current = "";
  let quoted = false;

  for (const char of input) {
    if (char === '"') {
      quoted = !quoted;
      current += char;
      continue;
    }
    if (char === "," && !quoted) {
      parts.push(current);
      current = "";
      continue;
    }
    current += char;
  }

  if (quoted) {
    // A dangling quote makes every later comma ambiguous; keep the text and report it.
    parts.push(current);
    return parts.map((part) => part.trim()).filter(Boolean);
  }

  parts.push(current);
  return parts.map((part) => part.trim()).filter(Boolean);
}

function findTopLevelEquals(segment: string): number {
  let quoted = false;
  for (let i = 0; i < segment.length; i += 1) {
    const char = segment[i];
    if (char === '"') {
      quoted = !quoted;
      continue;
    }
    if (char === "=" && !quoted) return i;
  }
  return -1;
}

export function parseCacheControl(header: string): CacheControlParse {
  const issues: CacheIssue[] = [];
  const directives: ParsedDirective[] = [];
  const trimmed = header.trim();

  if (!trimmed) {
    issues.push({
      level: "info",
      code: "empty",
      message: "Paste a Cache-Control value to parse its directives.",
    });
    return { header, ok: true, directives, issues };
  }

  if ((trimmed.match(/"/g) ?? []).length % 2 !== 0) {
    issues.push({
      level: "error",
      code: "unbalanced-quote",
      message:
        "The header contains an odd number of double quotes. A quoted field list is opened but never closed.",
    });
  }

  const seen = new Set<string>();
  const segments = splitTopLevel(trimmed);

  for (let index = 0; index < segments.length; index += 1) {
    const segment = segments[index];
    const equals = findTopLevelEquals(segment);
    const rawName = (equals === -1 ? segment : segment.slice(0, equals)).trim().toLowerCase();

    if (!rawName) {
      issues.push({
        level: "error",
        code: "empty-directive",
        message: `Directive ${index + 1} has no name before its "=" sign.`,
      });
      continue;
    }

    if (!TOKEN_RE.test(rawName)) {
      issues.push({
        level: "error",
        code: "invalid-name",
        message: `"${rawName}" is not a valid directive token. Directives are ASCII tokens with no spaces.`,
      });
      continue;
    }

    let value: string | null = equals === -1 ? null : segment.slice(equals + 1).trim();
    let quoted = false;

    if (value !== null) {
      if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
        quoted = true;
        value = value.slice(1, -1);
      }
      if (value === "") {
        issues.push({
          level: "error",
          code: "empty-value",
          message: `Directive "${rawName}" is written as ${rawName}= but has no value.`,
        });
        value = null;
      } else if (!quoted && /[\s]/.test(value)) {
        issues.push({
          level: "warning",
          code: "unquoted-whitespace",
          message: `Directive "${rawName}" has a value with whitespace. Quote it, or a cache may split it into extra directives.`,
        });
      }
    }

    const definition = DEFINITION_MAP.get(rawName) ?? null;
    const duplicate = seen.has(rawName);
    seen.add(rawName);

    if (!definition) {
      issues.push({
        level: "warning",
        code: "unknown-directive",
        message: `"${rawName}" is not a standard Cache-Control directive. Caches ignore what they do not recognise, so it cannot enforce anything.`,
      });
    } else if (definition.value === "none" && value !== null) {
      issues.push({
        level: "warning",
        code: "unexpected-value",
        message: `"${rawName}" takes no value in RFC 9111. Some caches ignore the whole directive when a value is attached.`,
      });
    } else if (definition.value === "required" && value === null) {
      issues.push({
        level: "error",
        code: "missing-value",
        message: `"${rawName}" requires a value, for example ${rawName}=60.`,
      });
    }

    if (duplicate) {
      issues.push({
        level: "warning",
        code: "duplicate-directive",
        message: `"${rawName}" appears more than once. RFC 9111 receivers use the first value and ignore the rest, so later edits look active when they are not.`,
      });
    }

    let seconds: number | null = null;
    if (value !== null && SECONDS_DIRECTIVES.has(rawName)) {
      if (DIGITS_RE.test(value)) {
        seconds = Number(value);
        if (seconds > MAX_DELTA_SECONDS) {
          issues.push({
            level: "warning",
            code: "delta-seconds-overflow",
            message: `"${rawName}" is ${seconds}s, past the 2,147,483,648 second limit. Many caches clamp or reject it.`,
          });
        }
      } else {
        issues.push({
          level: "error",
          code: "invalid-delta-seconds",
          message: `"${rawName}" must be a non-negative whole number of seconds, not "${value}".`,
        });
      }
    }

    directives.push({
      index,
      name: rawName,
      value,
      quoted,
      seconds,
      known: definition !== null,
      duplicate,
    });
  }

  if (directives.length === 0) {
    issues.push({
      level: "error",
      code: "no-directives",
      message: "No valid directives were found in this header value.",
    });
  }

  return {
    header,
    ok: issues.every((issue) => issue.level !== "error"),
    directives,
    issues,
  };
}

export interface AnalyzeInput {
  header: string;
  cdnHeader?: string | null;
  ageSeconds?: number | null;
}

export type SharedLifetimeSource = "cache-control" | "cdn-cache-control";

export interface FreshnessFacts {
  ageSeconds: number;
  maxAgeSeconds: number | null;
  sMaxAgeSeconds: number | null;
  browserLifetimeSeconds: number | null;
  sharedLifetimeSeconds: number | null;
  sharedLifetimeSource: SharedLifetimeSource;
  browserRemainingSeconds: number | null;
  sharedRemainingSeconds: number | null;
  storedInBrowser: boolean;
  storedInSharedCache: boolean;
  alwaysRevalidateInBrowser: boolean;
  alwaysRevalidateInSharedCache: boolean;
  mustRevalidate: boolean;
  privatePersonalized: boolean;
  publicCacheable: boolean;
  immutable: boolean;
  staleWhileRevalidateSeconds: number | null;
  staleIfErrorSeconds: number | null;
  heuristicFreshness: boolean;
}

export interface CacheAnalysis extends CacheControlParse {
  cdn: CacheControlParse | null;
  freshness: FreshnessFacts;
  notes: string[];
  summary: string;
  normalizedHeader: string;
}

function firstDirective(directives: ParsedDirective[], name: string): ParsedDirective | undefined {
  return directives.find((directive) => directive.name === name);
}

function hasDirective(directives: ParsedDirective[], name: string): boolean {
  return directives.some((directive) => directive.name === name);
}

function secondsOf(directives: ParsedDirective[], name: string): number | null {
  const directive = firstDirective(directives, name);
  return directive ? directive.seconds : null;
}

function normalizeDirective(directive: ParsedDirective): string {
  if (directive.value === null) return directive.name;
  const needsQuotes = /[,\s]/.test(directive.value);
  return `${directive.name}=${needsQuotes ? `"${directive.value}"` : directive.value}`;
}

export function humanizeSeconds(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return "unknown";
  if (seconds === 0) return "0s";
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) {
    const minutes = Math.floor(seconds / 60);
    const rest = seconds % 60;
    return rest === 0 ? `${minutes} min` : `${minutes} min ${rest}s`;
  }
  if (seconds < 86_400) {
    const hours = Math.floor(seconds / 3600);
    const rest = Math.floor((seconds % 3600) / 60);
    return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
  }
  if (seconds < 31_536_000) {
    const days = Math.round((seconds / 86_400) * 10) / 10;
    return `${days} days`;
  }
  const years = Math.round((seconds / 31_536_000) * 10) / 10;
  return years === 1 ? "1 year" : `${years} years`;
}

function buildSummary(facts: FreshnessFacts): string {
  if (!facts.storedInBrowser) {
    return "No cache may store this response, so every request goes to the origin.";
  }

  const parts: string[] = [];

  if (facts.browserLifetimeSeconds === null) {
    parts.push(
      "Browsers get no explicit lifetime from max-age, so they fall back to heuristic freshness",
    );
  } else if (facts.browserLifetimeSeconds === 0) {
    parts.push("Browsers must revalidate before every reuse");
  } else {
    parts.push(`Browsers keep this fresh for ${humanizeSeconds(facts.browserLifetimeSeconds)}`);
  }

  if (!facts.storedInSharedCache) {
    parts.push("shared caches must not store it");
  } else if (facts.sharedLifetimeSeconds === null) {
    parts.push("shared caches get no explicit lifetime either");
  } else {
    parts.push(
      `shared caches for ${humanizeSeconds(facts.sharedLifetimeSeconds)}${facts.sharedLifetimeSource === "cdn-cache-control" ? " (CDN header wins)" : ""}`,
    );
  }

  if (facts.staleWhileRevalidateSeconds !== null && facts.staleWhileRevalidateSeconds > 0) {
    parts.push(
      `then serve it stale for ${humanizeSeconds(facts.staleWhileRevalidateSeconds)} while refreshing`,
    );
  } else if (facts.mustRevalidate) {
    parts.push("then block on revalidation once it is stale");
  }

  const sentence = `${parts.join(", ")}.`;
  return sentence.charAt(0).toUpperCase() + sentence.slice(1);
}

export function analyzeCacheControl(input: AnalyzeInput): CacheAnalysis {
  const parsed = parseCacheControl(input.header);
  const cdnValue = input.cdnHeader?.trim() ?? "";
  const cdn = cdnValue ? parseCacheControl(cdnValue) : null;
  const ageSeconds = Math.max(0, Math.floor(input.ageSeconds ?? 0));

  const browserDirectives = parsed.directives;
  const sharedDirectives = cdn ? cdn.directives : parsed.directives;

  const maxAgeSeconds = secondsOf(browserDirectives, "max-age");
  const sMaxAgeSeconds = secondsOf(browserDirectives, "s-maxage");
  const sharedMaxAge = secondsOf(sharedDirectives, "s-maxage");
  const sharedPlainMaxAge = secondsOf(sharedDirectives, "max-age");
  const sharedLifetimeSeconds = sharedMaxAge ?? sharedPlainMaxAge;

  const noStore =
    hasDirective(parsed.directives, "no-store") ||
    (cdn ? hasDirective(cdn.directives, "no-store") : false);
  const noCache =
    hasDirective(parsed.directives, "no-cache") ||
    (cdn ? hasDirective(cdn.directives, "no-cache") : false);
  const isPrivate =
    hasDirective(parsed.directives, "private") ||
    (cdn ? hasDirective(cdn.directives, "private") : false);
  const isPublic = hasDirective(parsed.directives, "public");
  const immutable = hasDirective(parsed.directives, "immutable");
  const mustRevalidate = hasDirective(parsed.directives, "must-revalidate");
  const staleWhileRevalidateSeconds = secondsOf(browserDirectives, "stale-while-revalidate");
  const staleIfErrorSeconds = secondsOf(browserDirectives, "stale-if-error");

  const storedInBrowser = !noStore;
  const storedInSharedCache = !noStore && !isPrivate;

  const freshness: FreshnessFacts = {
    ageSeconds,
    maxAgeSeconds,
    sMaxAgeSeconds,
    browserLifetimeSeconds: maxAgeSeconds,
    sharedLifetimeSeconds: storedInSharedCache ? sharedLifetimeSeconds : null,
    sharedLifetimeSource: cdn ? "cdn-cache-control" : "cache-control",
    browserRemainingSeconds:
      maxAgeSeconds === null ? null : Math.max(0, maxAgeSeconds - ageSeconds),
    sharedRemainingSeconds:
      sharedLifetimeSeconds === null ? null : Math.max(0, sharedLifetimeSeconds - ageSeconds),
    storedInBrowser,
    storedInSharedCache,
    alwaysRevalidateInBrowser: noCache,
    alwaysRevalidateInSharedCache: noCache,
    mustRevalidate,
    privatePersonalized: isPrivate,
    publicCacheable: isPublic || !isPrivate,
    immutable,
    staleWhileRevalidateSeconds,
    staleIfErrorSeconds,
    heuristicFreshness: maxAgeSeconds === null,
  };

  const issues: CacheIssue[] = [...parsed.issues];
  if (cdn) {
    for (const issue of cdn.issues) {
      if (issue.code === "empty") continue;
      issues.push({ ...issue, message: `CDN header: ${issue.message}` });
    }
  }

  const notes: string[] = [];

  if (noStore) {
    notes.push("no-store wins over every lifetime directive, so max-age and s-maxage do nothing.");
  }
  if (noCache && !noStore) {
    notes.push(
      "no-cache still allows storage. The response is saved, then revalidated with If-None-Match or If-Modified-Since before each reuse.",
    );
  }
  if (isPrivate && sMaxAgeSeconds !== null) {
    issues.push({
      level: "warning",
      code: "private-with-s-maxage",
      message:
        "private already blocks shared caches, so s-maxage on the same response is dead weight and usually means the header was copied from another asset type.",
    });
  }
  if (sMaxAgeSeconds !== null && maxAgeSeconds === null) {
    issues.push({
      level: "warning",
      code: "s-maxage-without-max-age",
      message:
        "s-maxage sets the CDN lifetime but leaves browsers without max-age. Browsers then apply heuristic freshness, often about 10% of the time since Last-Modified.",
    });
  }
  if (immutable && maxAgeSeconds === null) {
    issues.push({
      level: "warning",
      code: "immutable-without-max-age",
      message:
        "immutable only describes the body during its freshness lifetime. Without max-age the browser has no lifetime to protect, so a reload still revalidates.",
    });
  }
  if (immutable && noCache) {
    issues.push({
      level: "error",
      code: "immutable-with-no-cache",
      message:
        "no-cache and immutable contradict each other. Every reuse requires revalidation, so immutable can never apply.",
    });
  }
  if (isPublic && isPrivate) {
    issues.push({
      level: "error",
      code: "public-and-private",
      message:
        "public and private cannot both be true. Remove the one that does not describe this route.",
    });
  }
  if (staleWhileRevalidateSeconds !== null && maxAgeSeconds === null && sMaxAgeSeconds === null) {
    issues.push({
      level: "warning",
      code: "swr-without-lifetime",
      message:
        "stale-while-revalidate only extends an existing freshness lifetime. With no max-age or s-maxage there is no window for it to extend.",
    });
  }
  if (mustRevalidate && staleWhileRevalidateSeconds !== null) {
    notes.push(
      "stale-while-revalidate runs first: the stale copy is served while the refresh happens. must-revalidate then blocks further stale serving after that window ends.",
    );
  }
  if (staleIfErrorSeconds !== null && staleIfErrorSeconds > 0) {
    notes.push(
      `stale-if-error covers origin failures, not normal staleness: the cache may reuse the copy for ${humanizeSeconds(staleIfErrorSeconds)} after it goes stale when revalidation returns a 5xx.`,
    );
  }
  if (ageSeconds > 0 && sharedLifetimeSeconds !== null && storedInSharedCache) {
    if (ageSeconds >= sharedLifetimeSeconds) {
      issues.push({
        level: "warning",
        code: "stale-on-arrival",
        message: `The Age header is ${ageSeconds}s and the shared lifetime is ${sharedLifetimeSeconds}s, so this copy arrives already stale. A CDN cache HIT from an upstream layer often looks like this.`,
      });
    } else {
      notes.push(
        `Age ${ageSeconds}s is subtracted from the lifetime, so a shared cache has ${humanizeSeconds(
          sharedLifetimeSeconds - ageSeconds,
        )} of freshness left.`,
      );
    }
  }
  if (maxAgeSeconds !== null && maxAgeSeconds > 31_536_000 && !immutable) {
    notes.push(
      "A lifetime over one year is only safe for URLs whose content changes when the URL changes. Add immutable, or shorten it.",
    );
  }
  if (maxAgeSeconds === null && sMaxAgeSeconds === null && !noStore && !noCache) {
    notes.push(
      "No explicit lifetime is present, so the response is cacheable but heuristically fresh. Set max-age to make browser behavior predictable.",
    );
  }
  if (cdn) {
    notes.push(
      "The CDN header is applied to shared caches and wins over Cache-Control for them. Surrogate-Control, where a vendor supports it, outranks CDN-Cache-Control.",
    );
  }

  const normalizedHeader = parsed.directives.map(normalizeDirective).join(", ");

  const analysisFreshness = freshness;
  const summary = buildSummary(analysisFreshness);

  return {
    header: parsed.header,
    ok: parsed.ok && !issues.some((issue) => issue.level === "error"),
    directives: parsed.directives,
    issues,
    cdn,
    freshness,
    notes,
    summary,
    normalizedHeader,
  };
}

export interface CacheReport {
  summary: string;
  header: string;
  normalizedHeader: string;
  cdnHeader: string | null;
  directives: {
    name: string;
    value: string | null;
    seconds: number | null;
    known: boolean;
    duplicate: boolean;
    meaning: string;
  }[];
  freshness: FreshnessFacts;
  issues: CacheIssue[];
  notes: string[];
}

export function buildReport(analysis: CacheAnalysis): string {
  const report: CacheReport = {
    summary: analysis.summary,
    header: analysis.header,
    normalizedHeader: analysis.normalizedHeader,
    cdnHeader: analysis.cdn ? analysis.cdn.header : null,
    directives: analysis.directives.map((directive) => ({
      name: directive.name,
      value: directive.value,
      seconds: directive.seconds,
      known: directive.known,
      duplicate: directive.duplicate,
      meaning: describeDirective(directive.name),
    })),
    freshness: analysis.freshness,
    issues: analysis.issues,
    notes: analysis.notes,
  };
  return JSON.stringify(report, null, 2);
}

export interface HeaderPreset {
  id: string;
  label: string;
  description: string;
  header: string;
}

export const HEADER_PRESETS: HeaderPreset[] = [
  {
    id: "hashed-asset",
    label: "Hashed asset",
    description: "Fonts, images, and JS whose filename changes with the content",
    header: "public, max-age=31536000, immutable",
  },
  {
    id: "html-document",
    label: "HTML document",
    description: "Revalidate the shell so a deploy is visible at once",
    header: "public, max-age=0, must-revalidate",
  },
  {
    id: "json-api",
    label: "JSON API",
    description: "Short private cache with a background refresh window",
    header: "private, max-age=60, stale-while-revalidate=30",
  },
  {
    id: "cdn-edge",
    label: "CDN edge",
    description: "Browsers revalidate, edge keeps an hour, refresh in the background",
    header: "public, max-age=0, s-maxage=3600, stale-while-revalidate=600",
  },
];

export const SAMPLE_HEADER =
  "public, max-age=300, s-maxage=3600, stale-while-revalidate=600, stale-if-error=86400";

export const SAMPLE_AGE_SECONDS = 120;

export const SAMPLE_CDN_HEADER = "";
