import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG, generateManifest, type ManifestConfig, SAMPLE_CONFIG } from "./logic";

function config(overrides: Partial<ManifestConfig> = {}): ManifestConfig {
  return { ...DEFAULT_CONFIG, ...overrides };
}

describe("pwa-manifest-generator logic", () => {
  it("builds a valid manifest with 192, 512, and maskable icons", () => {
    const result = generateManifest(DEFAULT_CONFIG);

    expect(result.ok).toBe(true);
    const manifest = JSON.parse(result.manifestJson);
    expect(manifest.name).toBe("Acme Notes");
    expect(manifest.short_name).toBe("Acme Notes");
    expect(manifest.start_url).toBe("/");
    expect(manifest.scope).toBe("/");
    expect(manifest.display).toBe("standalone");
    expect(manifest.id).toBe("/");
    expect(manifest.theme_color).toBe("#0F766E");
    expect(manifest.background_color).toBe("#FAFAFA");
    expect(manifest.categories).toEqual(["productivity", "utilities"]);
    expect(manifest.icons).toEqual([
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ]);
    expect(result.output).toBe(result.manifestJson);
    expect(result.manifestJson.endsWith("\n")).toBe(true);
    expect(result.summary.manifestBytes).toBeGreaterThan(0);
    expect(result.warnings).toEqual([]);
  });

  it("emits iOS Safari head tags with escaped attribute values", () => {
    const result = generateManifest(
      config({
        name: 'Acme "Notes" <Beta>',
        shortName: "Acme & Co",
        includeAppleMeta: true,
        statusBarStyle: "black-translucent",
        outputMode: "head",
      }),
    );

    expect(result.ok).toBe(true);
    expect(result.output).toBe(result.htmlHead);
    expect(result.htmlHead).toContain('<link rel="manifest" href="/manifest.webmanifest" />');
    expect(result.htmlHead).toContain(
      '<link rel="apple-touch-icon" sizes="180x180" href="/icons/apple-touch-icon.png" />',
    );
    expect(result.htmlHead).toContain('<meta name="apple-mobile-web-app-capable" content="yes" />');
    expect(result.htmlHead).toContain('<meta name="mobile-web-app-capable" content="yes" />');
    expect(result.htmlHead).toContain(
      '<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />',
    );
    expect(result.htmlHead).toContain(
      '<meta name="apple-mobile-web-app-title" content="Acme &amp; Co" />',
    );
    expect(result.htmlHead).not.toContain("<Beta>");
    // The apple-touch icon is linked in HTML but not listed in manifest icons.
    const manifest = JSON.parse(result.manifestJson);
    expect(manifest.icons).toHaveLength(3);
    expect(result.icons).toHaveLength(4);
  });

  it("omits Apple and maskable entries when disabled and warns about them", () => {
    const result = generateManifest(config({ includeAppleMeta: false, includeMaskable: false }));

    expect(result.ok).toBe(true);
    expect(result.htmlHead).not.toContain("apple-touch-icon");
    expect(result.htmlHead).not.toContain("apple-mobile-web-app");
    const manifest = JSON.parse(result.manifestJson);
    expect(manifest.icons).toHaveLength(2);
    expect(manifest.icons.some((icon: { purpose: string }) => icon.purpose === "maskable")).toBe(
      false,
    );
    expect(result.warnings.some((issue) => issue.field === "includeMaskable")).toBe(true);
    expect(result.warnings.some((issue) => issue.field === "includeAppleMeta")).toBe(false);
  });

  it("blocks start_url outside the scope and bad paths", () => {
    const outside = generateManifest(config({ startUrl: "/app/", scope: "/dashboard/" }));
    expect(outside.ok).toBe(false);
    expect(outside.output).toBe("");
    expect(outside.issues[0].field).toBe("startUrl");

    const inside = generateManifest(config({ startUrl: "/app/settings/", scope: "/app/" }));
    expect(inside.ok).toBe(true);

    for (const bad of ["", "app/", "//evil.example/", "/app path/", '/a"b']) {
      const result = generateManifest(config({ startUrl: bad }));
      expect(result.ok, bad).toBe(false);
      expect(result.issues.some((issue) => issue.field === "startUrl")).toBe(true);
    }
  });

  it("validates hex colors, language, icon folder, and categories", () => {
    for (const bad of ["0F766E", "#12", "#12345", "#GGGGGG", "teal"]) {
      const result = generateManifest(config({ themeColor: bad }));
      expect(result.ok, bad).toBe(false);
      expect(result.issues.some((issue) => issue.field === "themeColor")).toBe(true);
    }

    const shortHex = generateManifest(config({ backgroundColor: "#fff", themeColor: "#0f7" }));
    expect(shortHex.ok).toBe(true);
    expect(JSON.parse(shortHex.manifestJson).theme_color).toBe("#0F7");

    const badLang = generateManifest(config({ lang: "english language" }));
    expect(badLang.ok).toBe(false);
    expect(badLang.issues.some((issue) => issue.field === "lang")).toBe(true);

    const badIconBase = generateManifest(config({ iconBase: "icons folder" }));
    expect(badIconBase.ok).toBe(false);
    expect(badIconBase.issues.some((issue) => issue.field === "iconBase")).toBe(true);

    const badCategories = generateManifest(config({ categories: "productivity, Bad Cat!" }));
    expect(badCategories.ok).toBe(false);
    expect(badCategories.issues.some((issue) => issue.field === "categories")).toBe(true);

    const rootIcons = generateManifest(config({ iconBase: "/" }));
    expect(rootIcons.ok).toBe(true);
    expect(JSON.parse(rootIcons.manifestJson).icons[0].src).toBe("/icon-192.png");
  });

  it("handles empty, boundary, and Unicode inputs", () => {
    const emptyName = generateManifest(config({ name: "   " }));
    expect(emptyName.ok).toBe(false);
    expect(emptyName.issues[0].field).toBe("name");

    const longName = generateManifest(config({ name: "x".repeat(81) }));
    expect(longName.ok).toBe(false);
    expect(longName.issues.some((issue) => issue.field === "name")).toBe(true);

    const longShort = generateManifest(config({ shortName: "x".repeat(31) }));
    expect(longShort.ok).toBe(false);
    expect(longShort.issues.some((issue) => issue.field === "shortName")).toBe(true);

    const warnShort = generateManifest(config({ shortName: "A very long label" }));
    expect(warnShort.ok).toBe(true);
    expect(warnShort.warnings.some((issue) => issue.field === "shortName")).toBe(true);

    const unicode = generateManifest(
      config({
        name: "ノートブック — メモ",
        shortName: "ノート",
        description: "Écriture hors ligne 🚀",
        lang: "ja",
      }),
    );
    expect(unicode.ok).toBe(true);
    const manifest = JSON.parse(unicode.manifestJson);
    expect(manifest.name).toBe("ノートブック — メモ");
    expect(manifest.description).toBe("Écriture hors ligne 🚀");
    expect(unicode.htmlHead).toContain('content="ノート"');

    const longDesc = generateManifest(config({ description: "d".repeat(301) }));
    expect(longDesc.ok).toBe(false);
    expect(longDesc.issues.some((issue) => issue.field === "description")).toBe(true);
  });

  it("switches output modes and builds the bundle and checklist", () => {
    const bundle = generateManifest(SAMPLE_CONFIG);
    expect(bundle.ok).toBe(true);
    expect(bundle.output).toBe(bundle.bundleText);
    expect(bundle.bundleText).toContain("/* manifest.webmanifest */");
    expect(bundle.bundleText).toContain("<!-- index.html <head> -->");
    expect(bundle.bundleText).toContain("/icons/apple-touch-icon.png");
    expect(bundle.bundleText).toContain("/icons/icon-maskable-512.png");

    const checklist = generateManifest(config({ outputMode: "checklist" }));
    expect(checklist.ok).toBe(true);
    expect(checklist.output).toBe(checklist.checklistText);
    expect(checklist.checklistText).toContain("[PASS] 192x192 icon listed in manifest");
    expect(checklist.checklist.every((item) => item.status === "pass")).toBe(true);

    const browser = generateManifest(config({ display: "browser" }));
    expect(browser.ok).toBe(true);
    expect(browser.warnings.some((issue) => issue.field === "display")).toBe(true);
    expect(browser.checklist.find((item) => item.id === "display")?.status).toBe("warn");
  });

  it("is deterministic and escalates oversized payloads without hanging", () => {
    const first = generateManifest(SAMPLE_CONFIG);
    const second = generateManifest(SAMPLE_CONFIG);
    expect(first).toEqual(second);

    const huge = generateManifest(
      config({ startUrl: `/${"a".repeat(3000)}`, categories: "a,".repeat(500) }),
    );
    expect(huge.ok).toBe(false);
    expect(huge.issues.some((issue) => issue.field === "startUrl")).toBe(true);
  });
});
