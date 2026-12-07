import { expect, test } from "@playwright/test";

const routes = [
  "/",
  "/tools",
  "/tools/category/developer",
  "/tools/category/api",
  "/tools/curl-to-javascript-fetch",
  "/tools/har-to-curl",
  "/tools/json-to-openapi",
  "/blog",
  "/blog/format-and-validate-json-safely",
  "/blog/convert-curl-to-fetch-without-leaking-auth-tokens",
  "/blog/export-chrome-har-and-replay-with-curl",
  "/blog/reverse-engineer-legacy-rest-api-openapi-3-1",
  "/blog/openapi-3-0-vs-3-1-nullable",
  "/blog/document-third-party-webhooks-openapi",
  "/journey",
  "/journey/tool-01-json-formatter",
  "/journey/tool-02-curl-to-fetch",
  "/journey/tool-03-har-to-curl",
  "/journey/tool-04-json-to-openapi",
  "/journey/tool-05-cors-preflight-tester",
];

if (!process.env.TOOLS_FILTER?.trim()) {
  for (const route of routes) {
    test(`route ${route} renders with visible heading and zero console errors`, async ({
      page,
    }) => {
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
    });
  }

  test("footer stays anchored at viewport bottom on short pages", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    for (const route of ["/tools", "/blog"]) {
      await page.goto(route);
      const footerBottom = await page.evaluate(() => {
        const footer = document.querySelector("footer");
        return footer ? Math.round(footer.getBoundingClientRect().bottom) : 0;
      });
      expect(footerBottom).toBeGreaterThanOrEqual(800);
    }
  });

  test("mobile 375px layout has no horizontal overflow", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    for (const route of [
      "/",
      "/tools/json-formatter",
      "/tools/har-to-curl",
      "/tools/json-to-openapi",
      "/blog/export-chrome-har-and-replay-with-curl",
    ]) {
      await page.goto(route);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      expect(overflow).toBe(false);
    }
  });

  test("search palette centers properly and theme toggle switches dark mode", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/tools/json-formatter");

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
}
