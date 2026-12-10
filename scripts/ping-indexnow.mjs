#!/usr/bin/env node
import { execSync } from "node:child_process";

const siteUrl = (process.env.SITE_URL || "").replace(/\/$/, "");
const key = process.env.INDEXNOW_KEY || "";

if (!siteUrl || !key) {
  console.log("Skipping IndexNow: SITE_URL or INDEXNOW_KEY not set.");
  process.exit(0);
}

const changedFiles = execSync("git diff --name-only HEAD~1 HEAD", { encoding: "utf8" })
  .split("\n")
  .filter(Boolean);

const urls = new Set();
for (const file of changedFiles) {
  const toolMatch = file.match(/^src\/tools\/([^/]+)\//);
  if (toolMatch) urls.add(`${siteUrl}/tools/${toolMatch[1]}/`);

  const blogMatch = file.match(/^src\/content\/blog\/([^/]+)\.mdx?$/);
  if (blogMatch) urls.add(`${siteUrl}/blog/${blogMatch[1]}/`);

  const journeyMatch = file.match(/^src\/content\/journey\/([^/]+)\.mdx?$/);
  if (journeyMatch) urls.add(`${siteUrl}/journey/${journeyMatch[1]}/`);
}

if (urls.size === 0) {
  console.log("No new or updated tool/blog URLs to submit to IndexNow.");
  process.exit(0);
}

const host = new URL(siteUrl).host;
const payload = {
  host,
  key,
  keyLocation: `${siteUrl}/${key}.txt`,
  urlList: [...urls],
};

const res = await fetch("https://api.indexnow.org/indexnow", {
  method: "POST",
  headers: { "Content-Type": "application/json; charset=utf-8" },
  body: JSON.stringify(payload),
});

console.log(`IndexNow submitted ${urls.size} URL(s) -> HTTP ${res.status}`);
