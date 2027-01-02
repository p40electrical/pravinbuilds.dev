import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import {
  checkCombinedInputBytes,
  fail,
  ok,
  readArguments,
  readBoolean,
  readEnum,
  readString,
} from "../../lib/mcp-contract.ts";
import {
  DEFAULT_CONFIG,
  DISPLAY_MODES,
  type DisplayMode,
  generateManifest,
  type ManifestConfig,
  type ManifestResult,
  ORIENTATIONS,
  type Orientation,
  OUTPUT_MODES,
  type OutputMode,
  STATUS_BAR_STYLES,
  type StatusBarStyle,
} from "./logic.ts";

const MAX_INPUT_BYTES = 32_768;

export const toolDefinition: McpToolDefinition<ManifestResult> = {
  name: "pwa_manifest_generator",
  slug: "pwa-manifest-generator",
  description:
    "Generate a PWA manifest.webmanifest with 192x192 and 512x512 icons, iOS Safari head meta tags, and an installability checklist from app settings. Input options are capped at 32 KB.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      name: {
        type: "string",
        default: DEFAULT_CONFIG.name,
        description: "App name shown in the install dialog.",
      },
      shortName: {
        type: "string",
        default: DEFAULT_CONFIG.shortName,
        description: "Short home screen label, ideally 12 characters or fewer.",
      },
      description: {
        type: "string",
        default: DEFAULT_CONFIG.description,
        description: "Optional app description for install UI.",
      },
      startUrl: {
        type: "string",
        default: DEFAULT_CONFIG.startUrl,
        description: "Site-relative start URL such as / or /app/.",
      },
      scope: {
        type: "string",
        default: DEFAULT_CONFIG.scope,
        description: "Navigation scope; startUrl must fall inside it.",
      },
      display: {
        type: "string",
        enum: [...DISPLAY_MODES],
        default: DEFAULT_CONFIG.display,
        description: "Manifest display mode.",
      },
      orientation: {
        type: "string",
        enum: [...ORIENTATIONS],
        default: DEFAULT_CONFIG.orientation,
        description: "Preferred screen orientation.",
      },
      themeColor: {
        type: "string",
        default: DEFAULT_CONFIG.themeColor,
        description: "Hex theme color, for example #0F766E.",
      },
      backgroundColor: {
        type: "string",
        default: DEFAULT_CONFIG.backgroundColor,
        description: "Hex splash screen background color.",
      },
      lang: {
        type: "string",
        default: DEFAULT_CONFIG.lang,
        description: "BCP 47 language tag such as en or pt-BR.",
      },
      categories: {
        type: "string",
        default: DEFAULT_CONFIG.categories,
        description: "Comma-separated lowercase categories.",
      },
      iconBase: {
        type: "string",
        default: DEFAULT_CONFIG.iconBase,
        description: "Site-relative folder for icon files, for example /icons.",
      },
      includeMaskable: {
        type: "boolean",
        default: DEFAULT_CONFIG.includeMaskable,
        description: "Include a 512px maskable icon entry.",
      },
      includeAppleMeta: {
        type: "boolean",
        default: DEFAULT_CONFIG.includeAppleMeta,
        description: "Include iOS Safari head meta tags and apple-touch-icon.",
      },
      statusBarStyle: {
        type: "string",
        enum: [...STATUS_BAR_STYLES],
        default: DEFAULT_CONFIG.statusBarStyle,
        description: "iOS apple-mobile-web-app-status-bar-style value.",
      },
      outputMode: {
        type: "string",
        enum: [...OUTPUT_MODES],
        default: DEFAULT_CONFIG.outputMode,
        description:
          "manifest, head, checklist, or bundle (manifest plus head tags plus icon file list).",
      },
    },
    additionalProperties: false,
  },
  annotations: {
    title: "Generate a PWA manifest and head tags",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const args = readArguments(input);
    if (!args.ok) return args;

    const name = readString(args.args, "name", { defaultValue: DEFAULT_CONFIG.name });
    if (!name.ok) return name;
    const shortName = readString(args.args, "shortName", {
      defaultValue: DEFAULT_CONFIG.shortName,
    });
    if (!shortName.ok) return shortName;
    const description = readString(args.args, "description", {
      defaultValue: DEFAULT_CONFIG.description,
    });
    if (!description.ok) return description;
    const startUrl = readString(args.args, "startUrl", { defaultValue: DEFAULT_CONFIG.startUrl });
    if (!startUrl.ok) return startUrl;
    const scope = readString(args.args, "scope", { defaultValue: DEFAULT_CONFIG.scope });
    if (!scope.ok) return scope;
    const themeColor = readString(args.args, "themeColor", {
      defaultValue: DEFAULT_CONFIG.themeColor,
    });
    if (!themeColor.ok) return themeColor;
    const backgroundColor = readString(args.args, "backgroundColor", {
      defaultValue: DEFAULT_CONFIG.backgroundColor,
    });
    if (!backgroundColor.ok) return backgroundColor;
    const lang = readString(args.args, "lang", { defaultValue: DEFAULT_CONFIG.lang });
    if (!lang.ok) return lang;
    const categories = readString(args.args, "categories", {
      defaultValue: DEFAULT_CONFIG.categories,
    });
    if (!categories.ok) return categories;
    const iconBase = readString(args.args, "iconBase", { defaultValue: DEFAULT_CONFIG.iconBase });
    if (!iconBase.ok) return iconBase;

    const display = readEnum(args.args, "display", DISPLAY_MODES, DEFAULT_CONFIG.display);
    if (!display.ok) return display;
    const orientation = readEnum(
      args.args,
      "orientation",
      ORIENTATIONS,
      DEFAULT_CONFIG.orientation,
    );
    if (!orientation.ok) return orientation;
    const statusBarStyle = readEnum(
      args.args,
      "statusBarStyle",
      STATUS_BAR_STYLES,
      DEFAULT_CONFIG.statusBarStyle,
    );
    if (!statusBarStyle.ok) return statusBarStyle;
    const outputMode = readEnum(args.args, "outputMode", OUTPUT_MODES, DEFAULT_CONFIG.outputMode);
    if (!outputMode.ok) return outputMode;
    const includeMaskable = readBoolean(
      args.args,
      "includeMaskable",
      DEFAULT_CONFIG.includeMaskable,
    );
    if (!includeMaskable.ok) return includeMaskable;
    const includeAppleMeta = readBoolean(
      args.args,
      "includeAppleMeta",
      DEFAULT_CONFIG.includeAppleMeta,
    );
    if (!includeAppleMeta.ok) return includeAppleMeta;

    const tooLarge = checkCombinedInputBytes(
      [
        { field: "name", value: name.value },
        { field: "shortName", value: shortName.value },
        { field: "description", value: description.value },
        { field: "startUrl", value: startUrl.value },
        { field: "scope", value: scope.value },
        { field: "themeColor", value: themeColor.value },
        { field: "backgroundColor", value: backgroundColor.value },
        { field: "lang", value: lang.value },
        { field: "categories", value: categories.value },
        { field: "iconBase", value: iconBase.value },
      ],
      MAX_INPUT_BYTES,
    );
    if (tooLarge) return tooLarge;

    const config: ManifestConfig = {
      name: name.value,
      shortName: shortName.value,
      description: description.value,
      startUrl: startUrl.value,
      scope: scope.value,
      display: display.value as DisplayMode,
      orientation: orientation.value as Orientation,
      themeColor: themeColor.value,
      backgroundColor: backgroundColor.value,
      lang: lang.value,
      categories: categories.value,
      iconBase: iconBase.value,
      includeMaskable: includeMaskable.value,
      includeAppleMeta: includeAppleMeta.value,
      statusBarStyle: statusBarStyle.value as StatusBarStyle,
      outputMode: outputMode.value as OutputMode,
    };
    const result = generateManifest(config);

    if (!result.ok) {
      const first = result.issues[0];
      return fail(result.issues.map((issue) => issue.message).join(" "), {
        field: first?.field,
      });
    }

    return ok(result, {
      outputMode: config.outputMode,
      icons: result.summary.iconCount,
      manifestBytes: result.summary.manifestBytes,
      warnings: result.warnings.length,
    });
  },
};
