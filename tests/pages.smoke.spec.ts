import { expect, type Page, test } from "@playwright/test";

async function waitForHydration(page: Page) {
  await page.waitForFunction(() => document.querySelector("astro-island[ssr]") === null);
}

const routes = [
  "/",
  "/tools/",
  "/tools/category/developer/",
  "/tools/category/api/",
  "/tools/category/data/",
  "/tools/category/frontend/",
  "/tools/category/seo/",
  "/tools/dark-traffic-link-builder/",
  "/tools/curl-to-javascript-fetch/",
  "/tools/har-to-curl/",
  "/tools/json-to-openapi/",
  "/tools/webhook-hmac-verifier/",
  "/tools/graphql-query-inspector/",
  "/tools/postman-to-http/",
  "/tools/postmortem-to-eval-jsonl/",
  "/tools/cache-control-parser/",
  "/tools/rfc9457-error-builder/",
  "/tools/json-api-diff-ignore-keys/",
  "/tools/json-to-zod/",
  "/tools/json-schema-to-ts/",
  "/tools/nested-json-to-csv/",
  "/tools/csv-to-sql-insert/",
  "/tools/ndjson-to-json/",
  "/tools/proto-to-json-sample/",
  "/tools/yaml-frontmatter-to-json/",
  "/tools/web-install-snippet-gen/",
  "/tools/github-pr-artifacts-report-builder/",
  "/tools/terraform-lockfile-verifier/",
  "/tools/tailscale-agent-acl-generator/",
  "/tools/prompt-bloat-checker/",
  "/tools/factory-yaml-builder/",
  "/tools/skill-md-auditor/",
  "/tools/pan-pii-redactor/",
  "/tools/date-to-temporal-converter/",
  "/tools/prompt-injection-highlighter/",
  "/blog/",
  "/blog/format-and-validate-json-safely/",
  "/blog/convert-curl-to-fetch-without-leaking-auth-tokens/",
  "/blog/export-chrome-har-and-replay-with-curl/",
  "/blog/reverse-engineer-legacy-rest-api-openapi-3-1/",
  "/blog/openapi-3-0-vs-3-1-nullable/",
  "/blog/document-third-party-webhooks-openapi/",
  "/blog/webhook-hmac-verification-fails-raw-body/",
  "/blog/timing-safe-hmac-verification-node-java/",
  "/blog/test-signed-webhooks-locally/",
  "/blog/pretty-print-minified-graphql-queries-from-network-logs/",
  "/blog/debug-graphql-variable-type-mismatches/",
  "/blog/graphql-ast-nodes-linting-cost-analysis/",
  "/blog/migrate-postman-to-vscode-http-files/",
  "/blog/rest-client-environments-and-secrets/",
  "/blog/plain-text-http-files-vs-postman/",
  "/blog/stale-while-revalidate-vs-must-revalidate/",
  "/blog/best-cache-control-headers-for-spa-html-json/",
  "/blog/cloudflare-cache-miss-conflicting-cache-control/",
  "/blog/rfc-9457-problem-details-rest-api-errors/",
  "/blog/rfc-9457-validation-errors-extension-members/",
  "/blog/rfc-9457-spring-boot-express-problem-detail/",
  "/blog/regression-test-rest-api-ignore-timestamps/",
  "/blog/detect-silent-breaking-changes-json-api/",
  "/blog/compare-staging-production-json-payloads/",
  "/blog/auto-generate-strict-zod-schemas-from-json/",
  "/blog/runtime-api-validation-react-vite-zod/",
  "/blog/zod-vs-typescript-interfaces-runtime-safety/",
  "/blog/sync-json-schema-to-typescript-types/",
  "/blog/json-schema-oneof-to-typescript-union/",
  "/blog/json-schema-2020-12-typescript-guide/",
  "/blog/flatten-nested-json-to-excel-csv/",
  "/blog/excel-csv-utf8-bom-leading-zeros/",
  "/blog/stripe-shopify-json-to-csv-workflow/",
  "/blog/csv-to-postgres-multi-row-insert/",
  "/blog/sql-insert-batch-size-limits/",
  "/blog/escape-csv-values-for-sql-insert/",
  "/blog/what-is-ndjson-json-lines-vs-json-array/",
  "/blog/convert-bigquery-elastic-ndjson-to-json-array/",
  "/blog/fix-unexpected-token-json-parse-ndjson/",
  "/blog/generate-sample-json-from-proto-files/",
  "/blog/proto3-json-mapping-timestamps-enums-int64/",
  "/blog/test-grpc-services-postman-grpcurl-json/",
  "/blog/audit-astro-hugo-frontmatter-json/",
  "/blog/frontmatter-search-index-json/",
  "/blog/yaml-frontmatter-syntax-traps/",
  "/blog/navigator-install-web-install-api-snippet-generator/",
  "/blog/github-pr-artifacts-html-benchmark-diff-reports/",
  "/blog/audit-cursorrules-token-bloat-cli/",
  "/blog/open-factory-spec-factory-yaml-guide/",
  "/blog/how-to-audit-skill-md-files-before-running/",
  "/blog/convert-incident-postmortems-to-ai-agent-evals/",
  "/blog/redact-pan-numbers-in-excel-csv/",
  "/blog/migrate-javascript-date-to-temporal-api/",
  "/blog/track-claude-perplexity-dark-traffic-google-analytics-posthog/",
  "/blog/detect-hidden-prompt-injection-webpage-html/",
  "/journey/",
  "/journey/tool-01-json-formatter/",
  "/journey/tool-02-curl-to-fetch/",
  "/journey/tool-03-har-to-curl/",
  "/journey/tool-04-json-to-openapi/",
  "/journey/tool-07-webhook-hmac-verifier/",
  "/journey/tool-05-cors-preflight-tester/",
  "/journey/tool-06-graphql-query-inspector/",
  "/journey/tool-08-postman-to-http/",
  "/journey/tool-09-cache-control-parser/",
  "/journey/tool-10-rfc9457-error-builder/",
  "/journey/tool-11-json-api-diff-ignore-keys/",
  "/journey/tool-12-json-to-zod/",
  "/journey/tool-13-json-schema-to-ts/",
  "/journey/tool-14-nested-json-to-csv/",
  "/journey/tool-15-csv-to-sql-insert/",
  "/journey/tool-16-ndjson-to-json/",
  "/journey/tool-17-proto-to-json-sample/",
  "/journey/tool-18-yaml-frontmatter-to-json/",
  "/journey/tool-22-web-install-snippet-gen/",
  "/journey/tool-30-github-pr-artifacts-report-builder/",
  "/journey/tool-23-terraform-lockfile-verifier/",
  "/blog/verify-terraform-lock-hcl-provider-hashes-cutoff-date/",
  "/blog/tailscale-acl-policy-generator-ai-agents-tag/",
  "/journey/tool-29-tailscale-agent-acl-generator/",
  "/journey/tool-21-prompt-bloat-checker/",
  "/journey/tool-20-factory-yaml-builder/",
  "/journey/tool-19-skill-md-auditor/",
  "/journey/tool-28-postmortem-to-eval-jsonl/",
  "/journey/tool-27-pan-pii-redactor/",
  "/journey/tool-26-date-to-temporal-converter/",
  "/journey/tool-25-dark-traffic-link-builder/",
  "/journey/tool-24-prompt-injection-highlighter/",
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
    for (const route of ["/tools/", "/blog/"]) {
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
      "/tools/json-formatter/",
      "/tools/har-to-curl/",
      "/tools/json-to-openapi/",
      "/tools/webhook-hmac-verifier/",
      "/tools/graphql-query-inspector/",
      "/tools/postman-to-http/",
      "/tools/postmortem-to-eval-jsonl/",
      "/tools/cache-control-parser/",
      "/tools/rfc9457-error-builder/",
      "/tools/json-api-diff-ignore-keys/",
      "/tools/json-to-zod/",
      "/tools/json-schema-to-ts/",
      "/tools/nested-json-to-csv/",
      "/tools/proto-to-json-sample/",
      "/tools/category/data/",
      "/tools/category/frontend/",
      "/tools/category/seo/",
      "/tools/dark-traffic-link-builder/",
      "/tools/csv-to-sql-insert/",
      "/tools/ndjson-to-json/",
      "/tools/yaml-frontmatter-to-json/",
      "/tools/web-install-snippet-gen/",
      "/tools/github-pr-artifacts-report-builder/",
      "/tools/terraform-lockfile-verifier/",
      "/tools/tailscale-agent-acl-generator/",
      "/tools/prompt-bloat-checker/",
      "/tools/postmortem-to-eval-jsonl/",
      "/tools/factory-yaml-builder/",
      "/tools/skill-md-auditor/",
      "/tools/pan-pii-redactor/",
      "/tools/date-to-temporal-converter/",
      "/blog/export-chrome-har-and-replay-with-curl/",
      "/blog/compare-staging-production-json-payloads/",
      "/blog/migrate-postman-to-vscode-http-files/",
      "/blog/auto-generate-strict-zod-schemas-from-json/",
      "/blog/runtime-api-validation-react-vite-zod/",
      "/blog/zod-vs-typescript-interfaces-runtime-safety/",
      "/blog/sync-json-schema-to-typescript-types/",
      "/blog/json-schema-oneof-to-typescript-union/",
      "/blog/json-schema-2020-12-typescript-guide/",
      "/blog/flatten-nested-json-to-excel-csv/",
      "/blog/excel-csv-utf8-bom-leading-zeros/",
      "/blog/stripe-shopify-json-to-csv-workflow/",
      "/blog/csv-to-postgres-multi-row-insert/",
      "/blog/sql-insert-batch-size-limits/",
      "/blog/escape-csv-values-for-sql-insert/",
      "/blog/what-is-ndjson-json-lines-vs-json-array/",
      "/blog/convert-bigquery-elastic-ndjson-to-json-array/",
      "/blog/fix-unexpected-token-json-parse-ndjson/",
      "/journey/tool-15-csv-to-sql-insert/",
      "/journey/tool-16-ndjson-to-json/",
      "/blog/generate-sample-json-from-proto-files/",
      "/blog/proto3-json-mapping-timestamps-enums-int64/",
      "/blog/test-grpc-services-postman-grpcurl-json/",
      "/blog/audit-astro-hugo-frontmatter-json/",
      "/blog/frontmatter-search-index-json/",
      "/blog/yaml-frontmatter-syntax-traps/",
      "/blog/navigator-install-web-install-api-snippet-generator/",
      "/blog/github-pr-artifacts-html-benchmark-diff-reports/",
      "/journey/tool-18-yaml-frontmatter-to-json/",
      "/journey/tool-22-web-install-snippet-gen/",
      "/journey/tool-30-github-pr-artifacts-report-builder/",
      "/blog/verify-terraform-lock-hcl-provider-hashes-cutoff-date/",
      "/journey/tool-23-terraform-lockfile-verifier/",
      "/blog/tailscale-acl-policy-generator-ai-agents-tag/",
      "/journey/tool-29-tailscale-agent-acl-generator/",
      "/blog/how-to-audit-skill-md-files-before-running/",
      "/blog/audit-cursorrules-token-bloat-cli/",
      "/journey/tool-21-prompt-bloat-checker/",
      "/journey/tool-20-factory-yaml-builder/",
      "/journey/tool-19-skill-md-auditor/",
      "/blog/convert-incident-postmortems-to-ai-agent-evals/",
      "/journey/tool-28-postmortem-to-eval-jsonl/",
      "/blog/redact-pan-numbers-in-excel-csv/",
      "/journey/tool-27-pan-pii-redactor/",
      "/blog/migrate-javascript-date-to-temporal-api/",
      "/journey/tool-26-date-to-temporal-converter/",
      "/blog/track-claude-perplexity-dark-traffic-google-analytics-posthog/",
      "/journey/tool-25-dark-traffic-link-builder/",
      "/tools/prompt-injection-highlighter/",
      "/blog/detect-hidden-prompt-injection-webpage-html/",
      "/journey/tool-24-prompt-injection-highlighter/",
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
