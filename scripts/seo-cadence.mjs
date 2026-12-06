#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const configPath = path.join(root, "ops/seo/cadence.json");
const blogDir = path.join(root, "src/content/blog");
const journeyDir = path.join(root, "src/content/journey");
const toolsDir = path.join(root, "src/tools");

function fail(message) {
  console.error(`SEO cadence gate failed: ${message}`);
  process.exit(1);
}

function isoDate(date) {
  return date.toISOString().slice(0, 10);
}

function parseIsoDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Calendar day in the site's publishing timezone, not the CI runner's UTC day. */
function zoneDate(now, timeZone) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

function readFrontmatter(text) {
  const end = text.indexOf("\n---", 3);
  const block = text.startsWith("---") && end !== -1 ? text.slice(3, end) : "";
  const lines = block.split(/\r?\n/);
  const get = (key) => {
    const line = lines.find((candidate) => candidate.trimStart().startsWith(`${key}:`));
    if (!line) return null;
    return line
      .slice(line.indexOf(":") + 1)
      .trim()
      .replace(/^["']|["']$/g, "");
  };
  return { pubDate: get("pubDate"), updatedDate: get("updatedDate") };
}

function entryFromFile(relPath, text) {
  if (relPath.startsWith("src/content/blog/") && /\.(md|mdx)$/.test(relPath)) {
    const { pubDate, updatedDate } = readFrontmatter(text);
    return { type: "blog", file: relPath, date: pubDate, updatedDate };
  }

  if (relPath.startsWith("src/content/journey/") && /\.(md|mdx)$/.test(relPath)) {
    const { pubDate, updatedDate } = readFrontmatter(text);
    return { type: "journey", file: relPath, date: pubDate, updatedDate };
  }

  if (/^src\/tools\/[^/]+\/meta\.ts$/.test(relPath)) {
    const match = text.match(/datePublished:\s*["'](\d{4}-\d{2}-\d{2})["']/);
    return { type: "tool", file: relPath, date: match ? match[1] : null, updatedDate: null };
  }

  return null;
}

function readWorkingTree() {
  const entries = [];

  const add = (fullPath) => {
    const relPath = path.relative(root, fullPath).split(path.sep).join("/");
    const entry = entryFromFile(relPath, fs.readFileSync(fullPath, "utf8"));
    if (entry) entries.push(entry);
  };

  for (const dir of [blogDir, journeyDir]) {
    if (!fs.existsSync(dir)) continue;
    for (const name of fs.readdirSync(dir)) {
      if (/\.(md|mdx)$/.test(name)) add(path.join(dir, name));
    }
  }

  if (fs.existsSync(toolsDir)) {
    for (const slug of fs.readdirSync(toolsDir)) {
      const metaPath = path.join(toolsDir, slug, "meta.ts");
      if (fs.existsSync(metaPath)) add(metaPath);
    }
  }

  return entries;
}

/**
 * URLs already committed at a base ref. PR CI reads the integration branch so several PRs that
 * pass their own gate cannot merge into a day that exceeds the cap.
 */
function readGitRef(ref) {
  let listing;
  try {
    listing = execFileSync(
      "git",
      ["ls-tree", "-r", "-z", ref, "--", "src/content/blog", "src/content/journey", "src/tools"],
      { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
    );
  } catch (error) {
    fail(
      `cannot read base ref "${ref}" (${String(error.message).split("\n")[0]}). Fetch that ref, or unset SEO_BASE_REF.`,
    );
  }

  const files = [];
  for (const record of listing.split("\0")) {
    if (!record) continue;
    const tab = record.indexOf("\t");
    if (tab === -1) continue;
    const [, type, sha] = record.slice(0, tab).split(" ");
    const relPath = record.slice(tab + 1);
    if (type !== "blob") continue;
    if (!/\.(md|mdx)$/.test(relPath) && !/^src\/tools\/[^/]+\/meta\.ts$/.test(relPath)) continue;
    files.push({ relPath, sha });
  }
  if (files.length === 0) return [];

  const output = execFileSync("git", ["cat-file", "--batch"], {
    cwd: root,
    input: `${files.map((file) => file.sha).join("\n")}\n`,
    maxBuffer: 256 * 1024 * 1024,
  });

  const entries = [];
  let offset = 0;
  for (const file of files) {
    const headerEnd = output.indexOf(10, offset);
    if (headerEnd === -1) break;
    const header = output.subarray(offset, headerEnd).toString("utf8").trim().split(" ");
    const size = Number(header[2]);
    const start = headerEnd + 1;
    if (header[1] !== "blob" || !Number.isFinite(size)) {
      offset = start;
      continue;
    }
    const entry = entryFromFile(
      file.relPath,
      output.subarray(start, start + size).toString("utf8"),
    );
    if (entry) entries.push(entry);
    offset = start + size + 1;
  }
  return entries;
}

if (!fs.existsSync(configPath)) {
  fail("ops/seo/cadence.json is missing.");
}

let config;
try {
  config = JSON.parse(fs.readFileSync(configPath, "utf8"));
} catch (error) {
  fail(`ops/seo/cadence.json is not valid JSON (${error.message}).`);
}

const stage = process.env.SEO_STAGE || config.stage;
const limits = config.stages?.[stage];
if (!limits) {
  fail(`unknown stage "${stage}". Use one of: ${Object.keys(config.stages ?? {}).join(", ")}.`);
}

const timeZone = config.timezone || "Asia/Kolkata";
const now = new Date();
let todayIso;
try {
  todayIso = zoneDate(now, timeZone);
} catch {
  fail(`ops/seo/cadence.json has an invalid timezone "${timeZone}".`);
}

const today = parseIsoDate(todayIso);
if (!today) {
  fail(`could not resolve the publishing day for timezone "${timeZone}" (got "${todayIso}").`);
}

const weekStart = new Date(today);
weekStart.setUTCDate(weekStart.getUTCDate() - 6);
const weekStartIso = isoDate(weekStart);

const baseRef = process.env.SEO_BASE_REF?.trim() || null;
const entriesByFile = new Map();

if (baseRef) {
  // The base ref is the integration branch, so its own deletions are already reflected there.
  // A page deleted only in this branch still counts against the day; do not free budget for a
  // removal, or a PR could delete and re-add pages to slip past the cap.
  for (const entry of readGitRef(baseRef)) entriesByFile.set(entry.file, entry);
}
for (const entry of readWorkingTree()) entriesByFile.set(entry.file, entry);
const entries = [...entriesByFile.values()];

const errors = [];

for (const entry of entries) {
  if (!entry.date) {
    errors.push(
      `${entry.file}: missing or invalid ${entry.type === "tool" ? "datePublished" : "pubDate"} (expected YYYY-MM-DD).`,
    );
    continue;
  }

  const published = parseIsoDate(entry.date);
  if (!published) {
    errors.push(`${entry.file}: invalid date "${entry.date}" (expected YYYY-MM-DD).`);
    continue;
  }
  if (published > today) {
    errors.push(
      `${entry.file}: publish date ${entry.date} is after the current publishing day ${todayIso} (${timeZone}).`,
    );
  }

  if (entry.updatedDate) {
    const updated = parseIsoDate(entry.updatedDate);
    if (!updated) {
      errors.push(
        `${entry.file}: invalid updatedDate "${entry.updatedDate}" (expected YYYY-MM-DD).`,
      );
    } else {
      if (updated < published) {
        errors.push(
          `${entry.file}: updatedDate ${entry.updatedDate} is earlier than publish date ${entry.date}.`,
        );
      }
      if (updated > today) {
        errors.push(
          `${entry.file}: updatedDate ${entry.updatedDate} is after the current publishing day ${todayIso} (${timeZone}).`,
        );
      }
    }
  }
}

const todayEntries = entries.filter((entry) => entry.date === todayIso);
const weekEntries = entries.filter(
  (entry) => entry.date && entry.date >= weekStartIso && entry.date <= todayIso,
);

function typeBreakdown(list) {
  const counts = { tool: 0, blog: 0, journey: 0 };
  for (const entry of list) counts[entry.type] += 1;
  return `tool ${counts.tool}, blog ${counts.blog}, journey ${counts.journey}`;
}

function describeCount(count, cap) {
  return cap === null || cap === undefined ? `${count} (no hard cap)` : `${count} / ${cap}`;
}

if (limits.maxUrlsPerDay !== null && todayEntries.length > limits.maxUrlsPerDay) {
  errors.push(
    `${todayEntries.length} new URLs on ${todayIso} exceeds the ${limits.maxUrlsPerDay}/day cap for stage "${stage}".`,
  );
}

if (limits.maxUrlsPerWeek !== null && weekEntries.length > limits.maxUrlsPerWeek) {
  errors.push(
    `${weekEntries.length} new URLs in the last 7 days (${weekStartIso} → ${todayIso}) exceeds the ${limits.maxUrlsPerWeek}/week cap for stage "${stage}".`,
  );
}

console.log(`Indexing cadence gate — ${limits.label} (stage: ${stage}, timezone: ${timeZone})`);

const perAgent = config.fleet?.perAgentPerDay;
if (config.fleet?.agents && perAgent) {
  const perAgentTotal = (perAgent.tools ?? 0) + (perAgent.journeys ?? 0) + (perAgent.blogs ?? 0);
  console.log(
    `Fleet budget: ${config.fleet.agents} agents × (${perAgent.tools ?? 0} tool + ${perAgent.journeys ?? 0} journey + ${perAgent.blogs ?? 0} blogs) = up to ${config.fleet.agents * perAgentTotal} URLs/day (ceiling, not a quota).`,
  );
}

console.log(`Publishing day: ${todayIso} (${timeZone}); UTC now ${now.toISOString()}`);
console.log(`Merged URLs counted from: ${baseRef ?? "none (working tree only)"}`);
console.log(
  `Today (${todayIso}): ${describeCount(todayEntries.length, limits.maxUrlsPerDay)} URLs [${typeBreakdown(todayEntries)}]`,
);
console.log(
  `Last 7 days (${weekStartIso} → ${todayIso}): ${describeCount(weekEntries.length, limits.maxUrlsPerWeek)} URLs [${typeBreakdown(weekEntries)}]`,
);

if (weekEntries.length > 0) {
  console.log("\nURLs published in the last 7 days:");
  for (const entry of [...weekEntries].sort((a, b) => b.date.localeCompare(a.date))) {
    console.log(`  ${entry.date}  ${entry.type.padEnd(7)} ${entry.file}`);
  }
}

console.log(`\nStage gate: ${limits.gate}`);
console.log(
  "A tool bundle (tool + blog + journey) is 3 URLs. Do not raise caps to fit a batch; change stages only with Search Console evidence.",
);

if (errors.length > 0) {
  console.error("\nErrors:");
  for (const error of errors) console.error(` - ${error}`);
  process.exit(1);
}

console.log("\nCadence gate passed.");
