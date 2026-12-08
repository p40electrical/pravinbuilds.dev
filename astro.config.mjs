import mdx from "@astrojs/mdx";
import react from "@astrojs/react";
import sitemap from "@astrojs/sitemap";
import tailwindcss from "@tailwindcss/vite";
import { AstroPWAIntegration as AstroPWA } from "@vite-pwa/astro";
import { defineConfig } from "astro/config";

const SITE_URL = process.env.SITE_URL || "https://pravinbuilds.dev";

export default defineConfig({
  site: SITE_URL,
  output: "static",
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
    }),
    AstroPWA({
      registerType: "autoUpdate",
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
