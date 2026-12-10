#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const distDir = path.resolve("dist");
const toolsDir = path.join(distDir, "tools");

if (!fs.existsSync(distDir)) {
  console.error("dist/ not found. Run pnpm build first.");
  process.exit(1);
}

const errors = [];
const seenTitles = new Map();

// Privacy is declared per tool in meta.ts. These phrases must never reappear as a sitewide promise.
const sitewidePrivacyClaims = [
  { label: "100% local", re: /100%\s*(?:client-side|in your browser|browser-based|local)/i },
  { label: "fully client-side", re: /fully client-side/i },
  { label: "all processing stays on your device", re: /all processing stays on your device/i },
  { label: "nothing ever leaves your device", re: /nothing ever leaves your device/i },
];

function walkHtml(dir, results = []) {
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkHtml(full, results);
    else if (entry.name.endsWith(".html")) results.push(full);
  }
  return results;
}

const toolIndexHtml = path.join(toolsDir, "index.html");
const toolPages = walkHtml(toolsDir).filter(
  (p) => p !== toolIndexHtml && !p.includes(`${path.sep}category${path.sep}`),
);

if (toolPages.length === 0) {
  errors.push("No built tool pages found in dist/tools/");
}

for (const file of toolPages) {
  const rel = path.relative(distDir, file);
  const html = fs.readFileSync(file, "utf8");

  const titleMatch = html.match(/<title>([^<]+)<\/title>/i);
  if (!titleMatch) {
    errors.push(`${rel}: missing <title>`);
  } else {
    const title = titleMatch[1].trim();
    if (title.length > 65) errors.push(`${rel}: <title> too long (${title.length} chars)`);
    if (seenTitles.has(title))
      errors.push(`${rel}: duplicate <title> with ${seenTitles.get(title)}`);
    seenTitles.set(title, rel);
  }

  const descMatch = html.match(/<meta\s+name="description"\s+content="([^"]+)"/i);
  if (!descMatch) {
    errors.push(`${rel}: missing meta description`);
  } else if (descMatch[1].length > 160) {
    errors.push(`${rel}: meta description exceeds 160 chars (${descMatch[1].length})`);
  }

  const h1Count = (html.match(/<h1[\s>]/gi) || []).length;
  if (h1Count !== 1) errors.push(`${rel}: expected exactly 1 <h1>, found ${h1Count}`);

  if (!html.includes('rel="canonical"')) errors.push(`${rel}: missing canonical link`);

  if (!/Runs in your browser|Server-assisted/.test(html)) {
    errors.push(`${rel}: missing the per-tool privacy badge rendered by ToolWorkspace`);
  }

  const jsonLdBlocks = [
    ...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi),
  ];
  if (jsonLdBlocks.length === 0) {
    errors.push(`${rel}: missing JSON-LD structured data`);
  } else {
    let hasSoftwareApp = false;
    let hasFaq = false;
    for (const [, raw] of jsonLdBlocks) {
      try {
        const parsed = JSON.parse(raw);
        const items = Array.isArray(parsed["@graph"]) ? parsed["@graph"] : [parsed];
        for (const item of items) {
          if (item["@type"] === "SoftwareApplication") hasSoftwareApp = true;
          if (item["@type"] === "FAQPage") hasFaq = true;
        }
      } catch (err) {
        errors.push(`${rel}: invalid JSON-LD (${err.message})`);
      }
    }
    if (!hasSoftwareApp) errors.push(`${rel}: missing SoftwareApplication JSON-LD`);
    if (!hasFaq) errors.push(`${rel}: missing FAQPage JSON-LD`);
  }
}

const hubPages = [
  "index.html",
  path.join("tools", "index.html"),
  path.join("blog", "index.html"),
  path.join("journey", "index.html"),
  ...walkHtml(path.join(toolsDir, "category")).map((p) => path.relative(distDir, p)),
];

for (const rel of hubPages) {
  const file = path.join(distDir, rel);
  if (!fs.existsSync(file)) continue;
  const html = fs.readFileSync(file, "utf8");
  const label = rel.split(path.sep).join("/");
  for (const claim of sitewidePrivacyClaims) {
    const match = html.match(claim.re);
    if (match) {
      errors.push(
        `${label}: sitewide privacy claim (${claim.label}: "${match[0]}") — declare execution/privacyNote per tool instead`,
      );
    }
  }
}

if (!fs.existsSync(path.join(distDir, "sitemap-index.xml"))) {
  errors.push("Missing dist/sitemap-index.xml");
}

const sitemap0Path = path.join(distDir, "sitemap-0.xml");
const sitemapUrls = new Set();
if (!fs.existsSync(sitemap0Path)) {
  errors.push("Missing dist/sitemap-0.xml");
} else {
  const sitemapXml = fs.readFileSync(sitemap0Path, "utf8");
  const urlBlocks = [...sitemapXml.matchAll(/<url>([\s\S]*?)<\/url>/g)];
  if (urlBlocks.length === 0) {
    errors.push("dist/sitemap-0.xml contains zero <url> entries");
  }
  for (const [, block] of urlBlocks) {
    const loc = block.match(/<loc>([^<]+)<\/loc>/)?.[1]?.trim();
    const lastmod = block.match(/<lastmod>([^<]+)<\/lastmod>/)?.[1]?.trim();
    if (!loc) {
      errors.push("dist/sitemap-0.xml has a <url> entry without <loc>");
      continue;
    }
    try {
      const parsed = new URL(loc);
      if (!parsed.pathname.endsWith("/")) {
        errors.push(`dist/sitemap-0.xml <loc> is missing trailing slash: ${loc}`);
      }
      sitemapUrls.add(loc);
    } catch {
      errors.push(`dist/sitemap-0.xml has invalid <loc>: ${loc}`);
    }
    if (!lastmod || !/^\d{4}-\d{2}-\d{2}/.test(lastmod)) {
      errors.push(`dist/sitemap-0.xml <loc> ${loc} is missing a valid <lastmod>`);
    }
  }
}

const allHtmlFiles = walkHtml(distDir).filter((file) => {
  const rel = path.relative(distDir, file).split(path.sep).join("/");
  return !rel.startsWith("embed/") && rel !== "404.html";
});

const ASSET_OR_FILE_EXT_RE = /\.[a-z0-9]{1,8}$/i;
const SKIP_LINK_PREFIXES = ["/_astro/", "/fonts/", "/pagefind/", "/embed/"];

function checkInternalJsonLdUrls(value, rel) {
  if (typeof value === "string") return;
  if (Array.isArray(value)) {
    for (const item of value) checkInternalJsonLdUrls(item, rel);
    return;
  }
  if (!value || typeof value !== "object") return;
  for (const [k, v] of Object.entries(value)) {
    if ((k === "url" || k === "mainEntityOfPage" || k === "item") && typeof v === "string") {
      try {
        const parsed = new URL(v);
        if (parsed.hostname === "pravinbuilds.dev" && !parsed.pathname.endsWith("/")) {
          errors.push(`${rel}: JSON-LD "${k}" lacks trailing slash (${v})`);
        }
      } catch {
        // Ignore non-URL strings.
      }
    } else {
      checkInternalJsonLdUrls(v, rel);
    }
  }
}

for (const file of allHtmlFiles) {
  const rel = path.relative(distDir, file).split(path.sep).join("/");
  const html = fs.readFileSync(file, "utf8");
  const expectedPath = rel === "index.html" ? "/" : `/${rel.replace(/index\.html$/, "")}`;

  const canonicalMatch = html.match(/<link\s+rel="canonical"\s+href="([^"]+)"/i);
  if (!canonicalMatch) {
    errors.push(`${rel}: missing canonical link`);
  } else {
    const canonical = canonicalMatch[1];
    try {
      const parsed = new URL(canonical);
      if (!parsed.pathname.endsWith("/")) {
        errors.push(`${rel}: canonical URL lacks trailing slash (${canonical})`);
      }
      if (parsed.pathname !== expectedPath) {
        errors.push(
          `${rel}: canonical pathname "${parsed.pathname}" does not match built path "${expectedPath}"`,
        );
      }
      if (sitemapUrls.size > 0 && !sitemapUrls.has(canonical)) {
        errors.push(`${rel}: canonical URL missing from dist/sitemap-0.xml (${canonical})`);
      }
    } catch {
      errors.push(`${rel}: invalid canonical URL (${canonical})`);
    }
  }

  for (const [, rawHref] of html.matchAll(/<a\b[^>]*\bhref="(\/[^"]*)"/gi)) {
    const [hrefPath] = rawHref.split(/[?#]/);
    if (!hrefPath || hrefPath.startsWith("//")) continue;
    if (SKIP_LINK_PREFIXES.some((prefix) => hrefPath.startsWith(prefix))) continue;
    if (ASSET_OR_FILE_EXT_RE.test(hrefPath)) continue;
    if (!hrefPath.endsWith("/")) {
      errors.push(`${rel}: internal link "${rawHref}" lacks trailing slash (causes edge redirect)`);
    }
  }

  for (const [, raw] of html.matchAll(
    /<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi,
  )) {
    try {
      checkInternalJsonLdUrls(JSON.parse(raw), rel);
    } catch {
      // Invalid JSON-LD is reported by the tool loop above.
    }
  }
}

if (errors.length > 0) {
  console.error("SEO verification failed:");
  for (const e of errors) console.error(` - ${e}`);
  process.exit(1);
}

console.log(
  `SEO verification passed across ${toolPages.length} tool page(s) and ${allHtmlFiles.length} total indexable page(s).`,
);
