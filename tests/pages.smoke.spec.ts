import fs from "node:fs";
import path from "node:path";
import { expect, type Page, test } from "@playwright/test";

async function waitForHydration(page: Page) {
  await page.waitForFunction(() => document.querySelector("astro-island[ssr]") === null);
}

function discoverContentRoutes(dir: string, urlPrefix: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.(?:md|mdx)$/.test(entry.name))
    .map((entry) => `${urlPrefix}${entry.name.replace(/\.(?:md|mdx)$/, "")}/`)
    .sort();
}

function discoverToolAndCategoryRoutes(): { toolRoutes: string[]; categoryRoutes: string[] } {
  const toolsRoot = path.resolve("src/tools");
  const toolRoutes: string[] = [];
  const categories = new Set<string>();

  for (const entry of fs.readdirSync(toolsRoot, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const metaPath = path.join(toolsRoot, entry.name, "meta.ts");
    if (!fs.existsSync(metaPath)) continue;

    toolRoutes.push(`/tools/${entry.name}/`);
    const metaSource = fs.readFileSync(metaPath, "utf8");
    const categoryMatch = metaSource.match(/^\s*category\s*:\s*["']([^"']+)["']/m);
    if (!categoryMatch) {
      throw new Error(
        `Could not determine category from ${path.relative(process.cwd(), metaPath)}`,
      );
    }
    categories.add(categoryMatch[1]);
  }

  return {
    toolRoutes: toolRoutes.sort(),
    categoryRoutes: [...categories].sort().map((category) => `/tools/category/${category}/`),
  };
}

const { toolRoutes, categoryRoutes } = discoverToolAndCategoryRoutes();
const blogRoutes = discoverContentRoutes(path.resolve("src/content/blog"), "/blog/");
const journeyRoutes = discoverContentRoutes(path.resolve("src/content/journey"), "/journey/");

const routes = [
  ...new Set([
    "/",
    "/tools/",
    ...categoryRoutes,
    ...toolRoutes,
    "/blog/",
    ...blogRoutes,
    "/journey/",
    ...journeyRoutes,
  ]),
];

if (!process.env.TOOLS_FILTER?.trim()) {
  for (const route of routes) {
    test(`route ${route} renders cleanly and fits 375px mobile`, async ({ page }) => {
      const consoleErrors: string[] = [];
      page.on("pageerror", (err) => consoleErrors.push(err.message));
      page.on("console", (msg) => {
        if (msg.type() === "error") consoleErrors.push(msg.text());
      });

      const response = await page.goto(route);
      expect(response?.status()).toBe(200);
      await expect(page.locator("h1")).toHaveCount(1);
      await expect(page.locator("h1")).toBeVisible();
      expect(consoleErrors).toEqual([]);

      await page.setViewportSize({ width: 375, height: 812 });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      expect(overflow).toBe(false);
    });
  }

  test("footer stays anchored at viewport bottom on short pages", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    for (const route of ["/tools/", "/blog/"]) {
      await page.goto(route);
      const footerBottom = await page.evaluate(() => {
        const footer = document.querySelector("footer");
        return footer ? Math.round(footer.getBoundingClientRect().bottom) : 0;
      });
      expect(footerBottom).toBeGreaterThanOrEqual(800);
    }
  });

  test("search palette centers properly and theme toggle switches dark mode", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/tools/json-formatter/");
    await waitForHydration(page);

    await page.getByRole("button", { name: /open search palette/i }).click();
    const dialog = page.getByRole("dialog", { name: /search utility tools/i });
    await expect(dialog).toBeVisible();

    const box = await dialog.boundingBox();
    expect(box).not.toBeNull();
    if (box) {
      expect(box.x).toBeGreaterThan(200);
      expect(Math.abs(box.x - (1280 - (box.x + box.width)))).toBeLessThan(10);
    }

    await page.getByPlaceholder(/search tools, keywords/i).fill("json");
    await expect(page.locator("[cmdk-item]").first()).toBeVisible();

    await page.getByRole("button", { name: /close search/i }).click();
    await expect(dialog).toBeHidden();

    const themeBtn = page.getByRole("button", { name: /switch to (dark|light) mode/i });
    const initiallyDark = await page.evaluate(() =>
      document.documentElement.classList.contains("dark"),
    );
    await themeBtn.click();
    const afterDark = await page.evaluate(() =>
      document.documentElement.classList.contains("dark"),
    );
    expect(afterDark).toBe(!initiallyDark);
  });

  test("article code blocks and inline code stay legible in light and dark themes", async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await page.setViewportSize({ width: 1280, height: 800 });

    const measureArticleCode = async () =>
      page.evaluate(() => {
        const parseRgb = (color: string) => {
          const match = color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
          if (!match) return { r: 0, g: 0, b: 0, a: 0 };
          return {
            r: Number(match[1]),
            g: Number(match[2]),
            b: Number(match[3]),
            a: match[4] === undefined ? 1 : Number(match[4]),
          };
        };

        const luminance = ({ r, g, b }: { r: number; g: number; b: number }) => {
          const toLinear = (c: number) => {
            const s = c / 255;
            return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
          };
          return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
        };

        const contrast = (fg: ReturnType<typeof parseRgb>, bg: ReturnType<typeof parseRgb>) => {
          const l1 = luminance(fg);
          const l2 = luminance(bg);
          return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
        };

        const pres = [...document.querySelectorAll("article pre.astro-code")];
        const inlineCode = document.querySelector("article p code");
        if (pres.length === 0 || !inlineCode) {
          throw new Error("Expected pre.astro-code and inline code elements");
        }

        const blockMetrics = pres.map((pre) => {
          const blockCode = pre.querySelector("code");
          if (!blockCode) throw new Error("Expected code inside pre.astro-code");
          const preStyle = getComputedStyle(pre);
          const blockCodeStyle = getComputedStyle(blockCode);
          const preBg = parseRgb(preStyle.backgroundColor);
          const blockCodeBg = parseRgb(blockCodeStyle.backgroundColor);
          const effectiveBlockBg = blockCodeBg.a > 0 ? blockCodeBg : preBg;
          const tokenContrasts = [...pre.querySelectorAll("span")]
            .filter((span) => span.textContent && span.textContent.trim().length > 0)
            .map((span) => contrast(parseRgb(getComputedStyle(span).color), effectiveBlockBg));

          return {
            preBgLum: luminance(preBg),
            preContrast: contrast(parseRgb(preStyle.color), preBg),
            blockCodeAlpha: blockCodeBg.a,
            blockCodePaddingTop: blockCodeStyle.paddingTop,
            minTokenContrast: Math.min(...tokenContrasts),
          };
        });

        const inlineStyle = getComputedStyle(inlineCode);
        const inlineBg = parseRgb(inlineStyle.backgroundColor);
        const inlineFg = parseRgb(inlineStyle.color);

        return {
          isDark: document.documentElement.classList.contains("dark"),
          blockMetrics,
          inlineBgAlpha: inlineBg.a,
          inlineContrast: contrast(inlineFg, inlineBg),
        };
      });

    const assertCodeTheme = (
      metrics: Awaited<ReturnType<typeof measureArticleCode>>,
      expectedDark: boolean,
    ) => {
      expect(metrics.isDark).toBe(expectedDark);
      for (const block of metrics.blockMetrics) {
        if (expectedDark) {
          expect(block.preBgLum).toBeLessThan(0.1);
        } else {
          expect(block.preBgLum).toBeGreaterThan(0.8);
        }
        expect(block.blockCodeAlpha).toBe(0);
        expect(block.blockCodePaddingTop).toBe("0px");
        expect(block.preContrast).toBeGreaterThanOrEqual(10);
        expect(block.minTokenContrast).toBeGreaterThanOrEqual(3.0);
      }
      expect(metrics.inlineBgAlpha).toBeGreaterThan(0);
      expect(metrics.inlineContrast).toBeGreaterThanOrEqual(10);
    };

    for (const route of [
      "/blog/cors-headers-cheat-sheet-express-spring-nginx/",
      "/journey/tool-05-cors-preflight-tester/",
    ]) {
      await page.goto(route);
      await page.evaluate(() => localStorage.removeItem("theme"));
      await page.reload();

      assertCodeTheme(await measureArticleCode(), false);

      await page.getByRole("button", { name: /switch to dark mode/i }).click();

      assertCodeTheme(await measureArticleCode(), true);
    }
  });
}
