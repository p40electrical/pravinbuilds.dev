import fs from "node:fs";
import path from "node:path";
import mdx from "@astrojs/mdx";
import react from "@astrojs/react";
import sitemap from "@astrojs/sitemap";
import tailwindcss from "@tailwindcss/vite";
import { AstroPWAIntegration as AstroPWA } from "@vite-pwa/astro";
import { defineConfig } from "astro/config";

const SITE_URL = (process.env.SITE_URL || "https://pravinbuilds.dev").replace(/\/$/, "");

function extractYamlDate(text, key) {
  const end = text.indexOf("\n---", 3);
  if (!text.startsWith("---") || end === -1) return undefined;
  const block = text.slice(3, end);
  const match = block.match(new RegExp(`^${key}:\\s*["']?(\\d{4}-\\d{2}-\\d{2})["']?`, "m"));
  return match?.[1];
}

function buildLastmodMap(siteOrigin) {
  const map = new Map();
  const latest = (a, b) => (!a ? b : !b ? a : a >= b ? a : b);

  let latestToolDate;
  let latestBlogDate;
  let latestJourneyDate;
  const categoryLatest = new Map();

  const toolsDir = path.resolve("src/tools");
  if (fs.existsSync(toolsDir)) {
    for (const slug of fs.readdirSync(toolsDir)) {
      const metaPath = path.join(toolsDir, slug, "meta.ts");
      if (!fs.existsSync(metaPath)) continue;
      const src = fs.readFileSync(metaPath, "utf8");
      const datePublished = src.match(/datePublished:\s*["'](\d{4}-\d{2}-\d{2})["']/)?.[1];
      const category = src.match(/category:\s*["']([^"']+)["']/)?.[1];
      if (datePublished) {
        map.set(`${siteOrigin}/tools/${slug}/`, datePublished);
        latestToolDate = latest(latestToolDate, datePublished);
        if (category) {
          categoryLatest.set(
            category,
            latest(categoryLatest.get(category), datePublished) ?? datePublished,
          );
        }
      }
    }
  }

  for (const [section, dirName] of [
    ["blog", "src/content/blog"],
    ["journey", "src/content/journey"],
  ]) {
    const dir = path.resolve(dirName);
    if (!fs.existsSync(dir)) continue;
    for (const file of fs.readdirSync(dir)) {
      if (!/\.(md|mdx)$/.test(file)) continue;
      const slug = file.replace(/\.(md|mdx)$/, "");
      const src = fs.readFileSync(path.join(dir, file), "utf8");
      const lastmod = extractYamlDate(src, "updatedDate") ?? extractYamlDate(src, "pubDate");
      if (!lastmod) continue;
      map.set(`${siteOrigin}/${section}/${slug}/`, lastmod);
      if (section === "blog") latestBlogDate = latest(latestBlogDate, lastmod);
      else latestJourneyDate = latest(latestJourneyDate, lastmod);
    }
  }

  const siteLatest = latest(latest(latestToolDate, latestBlogDate), latestJourneyDate);
  if (siteLatest) map.set(`${siteOrigin}/`, siteLatest);
  if (latestToolDate) map.set(`${siteOrigin}/tools/`, latestToolDate);
  if (latestBlogDate) map.set(`${siteOrigin}/blog/`, latestBlogDate);
  if (latestJourneyDate) map.set(`${siteOrigin}/journey/`, latestJourneyDate);
  for (const [cat, date] of categoryLatest) {
    map.set(`${siteOrigin}/tools/category/${cat}/`, date);
  }

  return map;
}

const lastmodByUrl = buildLastmodMap(SITE_URL);

export default defineConfig({
  site: SITE_URL,
  output: "static",
  trailingSlash: "always",
  markdown: {
    shikiConfig: {
      themes: {
        light: "github-light",
        dark: "github-dark",
      },
    },
  },
  integrations: [
    react(),
    mdx(),
    sitemap({
      filter: (page) => !page.includes("/embed/"),
      serialize: (item) => {
        const lastmod = lastmodByUrl.get(item.url);
        return lastmod ? { ...item, lastmod } : item;
      },
    }),
    AstroPWA({
      registerType: "autoUpdate",
      // The eager ToolRunner island holds every tool UI and passed Vite's 2 MiB default.
      maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
      manifest: {
        name: "PravinBuilds — Utility Tools",
        short_name: "PravinBuilds",
        description:
          "Developer and everyday utility tools with a clear privacy note on every page.",
        theme_color: "#0F766E",
        background_color: "#FAFAFA",
        display: "standalone",
      },
      generateSW: {
        globPatterns: ["**/*.{js,css,html,svg,png,woff2}"],
      },
    }),
  ],
  vite: {
    plugins: [tailwindcss()],
  },
});
