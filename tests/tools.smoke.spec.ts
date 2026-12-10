import fs from "node:fs";
import path from "node:path";
import { type Page, expect, test } from "@playwright/test";

async function waitForHydration(page: Page) {
  await page.waitForFunction(() => document.querySelector("astro-island[ssr]") === null);
}

const toolsRoot = path.resolve("src/tools");
const allSlugs = fs
  .readdirSync(toolsRoot, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name);

const filterEnv = process.env.TOOLS_FILTER?.trim();
const targetSlugs = filterEnv
  ? filterEnv
      .split(",")
      .map((s) => s.trim())
      .filter((s) => allSlugs.includes(s))
  : allSlugs;

for (const slug of targetSlugs) {
  test(`tool /tools/${slug}/ loads cleanly and runs Load Example`, async ({ page }) => {
    const consoleErrors: string[] = [];
    page.on("pageerror", (err) => consoleErrors.push(err.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    await page.goto(`/tools/${slug}/`);
    await expect(page.locator("h1")).toBeVisible();
    await waitForHydration(page);

    const exampleBtn = page.getByRole("button", { name: /load example/i });
    await expect(exampleBtn).toBeVisible();
    await exampleBtn.click();

    await expect(page.locator("#tool-output, #json-output").first()).not.toHaveValue("");
    expect(consoleErrors).toEqual([]);
  });
}
