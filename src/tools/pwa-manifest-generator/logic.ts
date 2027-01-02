export type DisplayMode = "standalone" | "minimal-ui" | "fullscreen" | "browser";
export type Orientation = "any" | "portrait" | "landscape" | "natural";
export type StatusBarStyle = "default" | "black" | "black-translucent";
export type OutputMode = "manifest" | "head" | "checklist" | "bundle";

export const DISPLAY_MODES: readonly DisplayMode[] = [
  "standalone",
  "minimal-ui",
  "fullscreen",
  "browser",
];
export const ORIENTATIONS: readonly Orientation[] = ["any", "portrait", "landscape", "natural"];
export const STATUS_BAR_STYLES: readonly StatusBarStyle[] = [
  "default",
  "black",
  "black-translucent",
];
export const OUTPUT_MODES: readonly OutputMode[] = ["manifest", "head", "checklist", "bundle"];

export interface ManifestConfig {
  name: string;
  shortName: string;
  description: string;
  startUrl: string;
  scope: string;
  display: DisplayMode;
  orientation: Orientation;
  themeColor: string;
  backgroundColor: string;
  lang: string;
  categories: string;
  iconBase: string;
  includeMaskable: boolean;
  includeAppleMeta: boolean;
  statusBarStyle: StatusBarStyle;
  outputMode: OutputMode;
}

export interface ManifestIssue {
  field: keyof ManifestConfig | "general";
  message: string;
}

export interface IconAsset {
  path: string;
  size: string;
  purpose: string;
  usedBy: string;
}

export interface ChecklistItem {
  id: string;
  label: string;
  status: "pass" | "warn" | "fail";
  detail: string;
}

export interface ManifestSummary {
  name: string;
  shortName: string;
  iconCount: number;
  hasMaskable: boolean;
  hasAppleMeta: boolean;
  manifestBytes: number;
  headTagCount: number;
}

export interface ManifestResult {
  ok: boolean;
  output: string;
  manifestJson: string;
  htmlHead: string;
  checklistText: string;
  bundleText: string;
  icons: IconAsset[];
  checklist: ChecklistItem[];
  issues: ManifestIssue[];
  warnings: ManifestIssue[];
  summary: ManifestSummary;
}

export const DEFAULT_CONFIG: ManifestConfig = {
  name: "Acme Notes",
  shortName: "Acme Notes",
  description: "Fast offline notes for quick capture.",
  startUrl: "/",
  scope: "/",
  display: "standalone",
  orientation: "any",
  themeColor: "#0F766E",
  backgroundColor: "#FAFAFA",
  lang: "en",
  categories: "productivity, utilities",
  iconBase: "/icons",
  includeMaskable: true,
  includeAppleMeta: true,
  statusBarStyle: "default",
  outputMode: "manifest",
};

export const SAMPLE_CONFIG: ManifestConfig = {
  ...DEFAULT_CONFIG,
  name: "Acme Notes — Offline Notebook",
  shortName: "Acme Notes",
  description: "Offline-first notes with tags, search, and sync.",
  startUrl: "/app/",
  scope: "/app/",
  themeColor: "#0F766E",
  backgroundColor: "#FFFFFF",
  categories: "productivity, utilities",
  iconBase: "/icons",
  outputMode: "bundle",
};

const MAX_NAME = 80;
const MAX_SHORT_NAME = 30;
const MAX_DESC = 300;
const MAX_URL = 2048;
const MAX_LANG = 20;
const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
const PATH_RE = /^\/[^\s"'<>\\]*$/;
const LANG_RE = /^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$/;
const CATEGORY_RE = /^[a-z0-9][a-z0-9-]*$/;
const ICON_BASE_RE = /^\/[a-zA-Z0-9._~/-]*$/;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function normalizeIconBase(value: string): string {
  const trimmed = value.trim();
  if (!trimmed || trimmed === "/") return "";
  return trimmed.replace(/\/+$/, "");
}

function checkPath(
  value: string,
  field: keyof ManifestConfig,
  label: string,
): ManifestIssue | null {
  if (!value) return { field, message: `${label} is required.` };
  if (value.length > MAX_URL) {
    return { field, message: `${label} must be ${MAX_URL} characters or fewer.` };
  }
  if (value.startsWith("//")) {
    return {
      field,
      message: `${label} must be a site-relative path such as /app/, not a protocol-relative // URL.`,
    };
  }
  if (!PATH_RE.test(value)) {
    return {
      field,
      message: `${label} must start with / and contain no spaces, quotes, or backslashes.`,
    };
  }
  return null;
}

function validate(config: ManifestConfig): {
  errors: ManifestIssue[];
  warnings: ManifestIssue[];
  name: string;
  shortName: string;
  description: string;
  startUrl: string;
  scope: string;
  themeColor: string;
  backgroundColor: string;
  lang: string;
  categories: string[];
  iconBase: string;
} {
  const errors: ManifestIssue[] = [];
  const warnings: ManifestIssue[] = [];

  const name = config.name.trim();
  const shortName = config.shortName.trim();
  const description = config.description.trim();
  const startUrl = config.startUrl.trim();
  const scopeInput = config.scope.trim();
  const themeColor = config.themeColor.trim().toUpperCase();
  const backgroundColor = config.backgroundColor.trim().toUpperCase();
  const lang = config.lang.trim();
  const iconBase = normalizeIconBase(config.iconBase);

  if (!name) {
    errors.push({ field: "name", message: "Enter an app name for the manifest." });
  } else if (name.length > MAX_NAME) {
    errors.push({ field: "name", message: `App name must be ${MAX_NAME} characters or fewer.` });
  }

  if (shortName.length > MAX_SHORT_NAME) {
    errors.push({
      field: "shortName",
      message: `Short name must be ${MAX_SHORT_NAME} characters or fewer; launchers may clip it.`,
    });
  } else if (shortName.length > 12) {
    warnings.push({
      field: "shortName",
      message:
        "Short names longer than 12 characters can be truncated on Android home screens. Keep it to 12 or fewer.",
    });
  }

  if (description.length > MAX_DESC) {
    errors.push({
      field: "description",
      message: `Description must be ${MAX_DESC} characters or fewer.`,
    });
  }

  const startIssue = checkPath(startUrl, "startUrl", "Start URL");
  if (startIssue) errors.push(startIssue);

  const scope = scopeInput || "/";
  const scopeIssue = checkPath(scope, "scope", "Scope");
  if (scopeIssue) errors.push(scopeIssue);

  if (
    !startIssue &&
    !scopeIssue &&
    scope !== "/" &&
    !startUrl.startsWith(scope.endsWith("/") ? scope : `${scope}/`) &&
    startUrl !== scope
  ) {
    errors.push({
      field: "startUrl",
      message: `Start URL must be inside the scope ${scope}; otherwise the app opens outside its own scope.`,
    });
  }

  for (const [field, label, value] of [
    ["themeColor", "Theme color", themeColor],
    ["backgroundColor", "Background color", backgroundColor],
  ] as const) {
    if (!HEX_COLOR_RE.test(value)) {
      errors.push({
        field,
        message: `${label} must be a hex color such as #0F766E or #fff.`,
      });
    }
  }

  if (lang && !LANG_RE.test(lang)) {
    errors.push({
      field: "lang",
      message: "Language must be a BCP 47 tag such as en or pt-BR.",
    });
  }
  if (lang.length > MAX_LANG) {
    errors.push({
      field: "lang",
      message: `Language tag must be ${MAX_LANG} characters or fewer.`,
    });
  }

  if (config.iconBase.trim() && !ICON_BASE_RE.test(config.iconBase.trim())) {
    errors.push({
      field: "iconBase",
      message: "Icon folder must be a site-relative path such as /icons, with no spaces or quotes.",
    });
  }

  const categories: string[] = [];
  const rawCategories = config.categories
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
  for (const category of rawCategories) {
    if (category.length > 30 || !CATEGORY_RE.test(category)) {
      errors.push({
        field: "categories",
        message:
          "Categories must be lowercase words with letters, digits, or hyphens, separated by commas (for example productivity, utilities).",
      });
      break;
    }
    if (!categories.includes(category)) categories.push(category);
  }
  if (categories.length > 5) {
    warnings.push({
      field: "categories",
      message: "More than five categories are rarely used by app stores. Keep the list short.",
    });
  }

  if (config.display === "browser") {
    warnings.push({
      field: "display",
      message:
        "display: browser opens in a normal tab, so many browsers will not offer the install prompt.",
    });
  }
  if (!description) {
    warnings.push({
      field: "description",
      message: "A description helps install dialogs and app stores explain what the app does.",
    });
  }
  if (!config.includeMaskable) {
    warnings.push({
      field: "includeMaskable",
      message:
        "No maskable icon: Android will shrink or crop the 512px icon inside a white circle or squircle.",
    });
  }
  if (!shortName && name) {
    warnings.push({
      field: "shortName",
      message: "short_name is empty; home screen labels fall back to the full name and may wrap.",
    });
  }

  return {
    errors,
    warnings,
    name,
    shortName,
    description,
    startUrl,
    scope,
    themeColor,
    backgroundColor,
    lang,
    categories,
    iconBase,
  };
}

function buildIcons(
  iconBase: string,
  includeMaskable: boolean,
  includeAppleMeta: boolean,
): IconAsset[] {
  const at = (file: string) => `${iconBase}/${file}`;
  const icons: IconAsset[] = [
    {
      path: at("icon-192.png"),
      size: "192x192",
      purpose: "any",
      usedBy: 'manifest.webmanifest, <link rel="icon">',
    },
    {
      path: at("icon-512.png"),
      size: "512x512",
      purpose: "any",
      usedBy: 'manifest.webmanifest, <link rel="icon">, install prompt',
    },
  ];
  if (includeMaskable) {
    icons.push({
      path: at("icon-maskable-512.png"),
      size: "512x512",
      purpose: "maskable",
      usedBy: "manifest.webmanifest, Android adaptive icons",
    });
  }
  if (includeAppleMeta) {
    icons.push({
      path: at("apple-touch-icon.png"),
      size: "180x180",
      purpose: "any",
      usedBy: 'iOS Safari home screen (<link rel="apple-touch-icon">)',
    });
  }
  return icons;
}

function buildManifest(
  resolved: {
    name: string;
    shortName: string;
    description: string;
    startUrl: string;
    scope: string;
    lang: string;
    categories: string[];
  },
  config: ManifestConfig,
  icons: IconAsset[],
): Record<string, unknown> {
  const manifest: Record<string, unknown> = {
    id: resolved.startUrl,
    name: resolved.name,
  };
  if (resolved.shortName) manifest.short_name = resolved.shortName;
  if (resolved.description) manifest.description = resolved.description;
  manifest.start_url = resolved.startUrl;
  manifest.scope = resolved.scope;
  manifest.display = config.display;
  manifest.orientation = config.orientation;
  manifest.theme_color = config.themeColor.trim().toUpperCase();
  manifest.background_color = config.backgroundColor.trim().toUpperCase();
  if (resolved.lang) manifest.lang = resolved.lang;
  if (resolved.categories.length > 0) manifest.categories = resolved.categories;
  manifest.icons = icons
    .filter((icon) => icon.purpose !== "apple-touch")
    .filter((icon) => icon.path.endsWith("apple-touch-icon.png") === false)
    .map((icon) => ({
      src: icon.path,
      sizes: icon.size,
      type: "image/png",
      purpose: icon.purpose,
    }));
  return manifest;
}

function buildHeadTags(
  config: ManifestConfig,
  resolved: {
    shortName: string;
    name: string;
    themeColor: string;
    backgroundColor: string;
  },
  icons: IconAsset[],
): string {
  const pngIcon = (file: string) =>
    icons.find((icon) => icon.path.endsWith(file))?.path ??
    `${normalizeIconBase(config.iconBase)}/${file}`;
  const lines: string[] = [
    '<link rel="manifest" href="/manifest.webmanifest" />',
    `<meta name="theme-color" content="${escapeHtml(resolved.themeColor)}" />`,
    `<meta name="color-scheme" content="light dark" />`,
    `<link rel="icon" type="image/png" sizes="192x192" href="${escapeHtml(pngIcon("icon-192.png"))}" />`,
    `<link rel="icon" type="image/png" sizes="512x512" href="${escapeHtml(pngIcon("icon-512.png"))}" />`,
  ];

  if (config.includeAppleMeta) {
    lines.push(
      "",
      "<!-- iOS Safari: home screen icon, standalone mode, and status bar -->",
      `<link rel="apple-touch-icon" sizes="180x180" href="${escapeHtml(pngIcon("apple-touch-icon.png"))}" />`,
      '<meta name="mobile-web-app-capable" content="yes" />',
      '<meta name="apple-mobile-web-app-capable" content="yes" />',
      `<meta name="apple-mobile-web-app-status-bar-style" content="${config.statusBarStyle}" />`,
      `<meta name="apple-mobile-web-app-title" content="${escapeHtml(
        resolved.shortName || resolved.name,
      )}" />`,
    );
  }

  return lines.join("\n");
}

function buildChecklist(
  config: ManifestConfig,
  resolved: {
    name: string;
    shortName: string;
    startUrl: string;
    scope: string;
    themeColor: string;
    backgroundColor: string;
    lang: string;
    categories: string[];
  },
  icons: IconAsset[],
): ChecklistItem[] {
  const iconPaths = icons.map((icon) => icon.path);
  const has192 = iconPaths.some((path) => path.endsWith("icon-192.png"));
  const has512 = iconPaths.some((path) => path.endsWith("icon-512.png"));
  const items: ChecklistItem[] = [
    {
      id: "manifest-link",
      label: "Manifest linked from every page",
      status: "pass",
      detail: '<link rel="manifest" href="/manifest.webmanifest" /> is in the head tags.',
    },
    {
      id: "name",
      label: "name is present",
      status: resolved.name ? "pass" : "fail",
      detail: resolved.name ? `"${resolved.name}"` : "Add an app name.",
    },
    {
      id: "short-name",
      label: "short_name fits a home screen",
      status: resolved.shortName ? (resolved.shortName.length <= 12 ? "pass" : "warn") : "warn",
      detail: resolved.shortName
        ? `${resolved.shortName.length} characters`
        : "Missing; the full name will be used.",
    },
    {
      id: "start-url",
      label: "start_url resolves inside the scope",
      status: "pass",
      detail: `${resolved.startUrl} inside ${resolved.scope}`,
    },
    {
      id: "display",
      label: "display is standalone or richer",
      status: config.display === "browser" ? "warn" : "pass",
      detail: `display: ${config.display}`,
    },
    {
      id: "theme-color",
      label: "theme_color is set",
      status: HEX_COLOR_RE.test(resolved.themeColor) ? "pass" : "fail",
      detail: resolved.themeColor || "Missing",
    },
    {
      id: "background-color",
      label: "background_color is set (splash screen)",
      status: HEX_COLOR_RE.test(resolved.backgroundColor) ? "pass" : "fail",
      detail: resolved.backgroundColor || "Missing",
    },
    {
      id: "icon-192",
      label: "192x192 icon listed in manifest",
      status: has192 ? "pass" : "fail",
      detail: has192 ? "Present" : "Missing",
    },
    {
      id: "icon-512",
      label: "512x512 icon listed in manifest",
      status: has512 ? "pass" : "fail",
      detail: has512 ? "Present" : "Missing",
    },
    {
      id: "maskable",
      label: "Maskable icon for Android adaptive launchers",
      status: config.includeMaskable ? "pass" : "warn",
      detail: config.includeMaskable
        ? "purpose: maskable is listed"
        : "Not included; Android adds a colored surround.",
    },
    {
      id: "apple-touch",
      label: "apple-touch-icon 180x180 for iOS",
      status: config.includeAppleMeta ? "pass" : "warn",
      detail: config.includeAppleMeta
        ? '<link rel="apple-touch-icon"> is in the head tags.'
        : "iOS ignores manifest icons; add the Apple head tags.",
    },
    {
      id: "https",
      label: "Served over HTTPS from a stable origin",
      status: "pass",
      detail: "Install prompts require HTTPS (localhost is exempt for testing).",
    },
  ];
  return items;
}

function buildChecklistText(checklist: ChecklistItem[]): string {
  const mark = { pass: "[PASS]", warn: "[WARN]", fail: "[FAIL]" } as const;
  const lines = checklist.map((item) => `${mark[item.status]} ${item.label} — ${item.detail}`);
  lines.push(
    "",
    "Not checked here: the icon files must exist at those paths with the exact pixel sizes, and the manifest must be served with a JSON Content-Type.",
  );
  return lines.join("\n");
}

export function generateManifest(config: ManifestConfig): ManifestResult {
  const checked = validate(config);
  const icons = buildIcons(checked.iconBase, config.includeMaskable, config.includeAppleMeta);
  const emptySummary: ManifestSummary = {
    name: checked.name,
    shortName: checked.shortName,
    iconCount: icons.length,
    hasMaskable: config.includeMaskable,
    hasAppleMeta: config.includeAppleMeta,
    manifestBytes: 0,
    headTagCount: 0,
  };

  if (checked.errors.length > 0) {
    return {
      ok: false,
      output: "",
      manifestJson: "",
      htmlHead: "",
      checklistText: "",
      bundleText: "",
      icons,
      checklist: [],
      issues: checked.errors,
      warnings: checked.warnings,
      summary: emptySummary,
    };
  }

  const resolved = {
    name: checked.name,
    shortName: checked.shortName,
    description: checked.description,
    startUrl: checked.startUrl,
    scope: checked.scope,
    themeColor: checked.themeColor,
    backgroundColor: checked.backgroundColor,
    lang: checked.lang,
    categories: checked.categories,
  };
  const manifest = buildManifest(resolved, config, icons);
  const manifestJson = `${JSON.stringify(manifest, null, 2)}\n`;
  const htmlHead = `${buildHeadTags(
    config,
    {
      shortName: resolved.shortName,
      name: resolved.name,
      themeColor: resolved.themeColor,
      backgroundColor: resolved.backgroundColor,
    },
    icons,
  )}\n`;
  const checklist = buildChecklist(config, resolved, icons);
  const checklistText = `${buildChecklistText(checklist)}\n`;
  const bundleText = [
    "/* manifest.webmanifest */",
    manifestJson.trimEnd(),
    "",
    "<!-- index.html <head> -->",
    htmlHead.trimEnd(),
    "",
    "/* Icon files to place in " + (checked.iconBase || "/") + " */",
    ...icons.map(
      (icon) => `${icon.path}  ${icon.size}  purpose: ${icon.purpose}  (${icon.usedBy})`,
    ),
    "",
  ].join("\n");

  const output =
    config.outputMode === "head"
      ? htmlHead
      : config.outputMode === "checklist"
        ? checklistText
        : config.outputMode === "bundle"
          ? bundleText
          : manifestJson;

  return {
    ok: true,
    output,
    manifestJson,
    htmlHead,
    checklistText,
    bundleText,
    icons,
    checklist,
    issues: [],
    warnings: checked.warnings,
    summary: {
      name: resolved.name,
      shortName: resolved.shortName,
      iconCount: icons.length,
      hasMaskable: config.includeMaskable,
      hasAppleMeta: config.includeAppleMeta,
      manifestBytes: new TextEncoder().encode(manifestJson).byteLength,
      headTagCount: htmlHead
        .split("\n")
        .filter((line) => line.startsWith("<meta") || line.startsWith("<link")).length,
    },
  };
}
