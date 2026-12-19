import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import {
  checkCombinedInputBytes,
  fail,
  ok,
  readArguments,
  readEnum,
  readString,
} from "../../lib/mcp-contract.ts";
import {
  FALLBACK_MODES,
  type FallbackMode,
  generateSnippet,
  INSTALL_MODES,
  OUTPUT_FORMATS,
  type SnippetConfig,
  type SnippetResult,
} from "./logic.ts";

const MAX_INPUT_BYTES = 32_768;

export const toolDefinition: McpToolDefinition<SnippetResult> = {
  name: "web_install_snippet_gen",
  slug: "web-install-snippet-gen",
  description:
    "Generate a copy-ready navigator.install() Web Install API button with beforeinstallprompt, hidden, or help-link fallbacks, direct-click handling, and DOMException messages. Input options are capped at 32 KB.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      mode: {
        type: "string",
        enum: ["current", "target"],
        default: "current",
        description:
          "current installs the page's own manifest; target installs another app by manifest URL.",
      },
      appName: {
        type: "string",
        default: "Acme Notes",
        maxLength: 80,
        description: "App name used in status messages.",
      },
      buttonLabel: {
        type: "string",
        default: "Install app",
        maxLength: 80,
        description: "Visible text of the install button.",
      },
      manifestUrl: {
        type: "string",
        default: "",
        description:
          "Target app manifest URL for mode=target. Use https:// or a site-relative path.",
      },
      manifestId: {
        type: "string",
        default: "",
        description:
          "Optional target manifest ID. Omit it when the manifest declares id; otherwise pass the computed ID.",
      },
      fallback: {
        type: "string",
        enum: ["beforeinstallprompt", "hidden", "help-link"],
        description:
          "Unsupported-browser fallback. beforeinstallprompt works only for mode=current; target mode defaults to hidden.",
      },
      helpUrl: {
        type: "string",
        default: "",
        description: "Help page URL shown when fallback=help-link.",
      },
      outputFormat: {
        type: "string",
        enum: ["html", "js"],
        default: "html",
        description: "html emits a drop-in button, styles, and script; js emits the script only.",
      },
    },
    additionalProperties: false,
  },
  annotations: {
    title: "Generate a Web Install API button snippet",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const args = readArguments(input);
    if (!args.ok) return args;

    const mode = readEnum(args.args, "mode", INSTALL_MODES, "current");
    if (!mode.ok) return mode;

    const appName = readString(args.args, "appName", { defaultValue: "Acme Notes" });
    if (!appName.ok) return appName;

    const buttonLabel = readString(args.args, "buttonLabel", { defaultValue: "Install app" });
    if (!buttonLabel.ok) return buttonLabel;

    const manifestUrl = readString(args.args, "manifestUrl", { defaultValue: "" });
    if (!manifestUrl.ok) return manifestUrl;

    const manifestId = readString(args.args, "manifestId", { defaultValue: "" });
    if (!manifestId.ok) return manifestId;

    const fallbackValue = readString(args.args, "fallback", { defaultValue: "" });
    if (!fallbackValue.ok) return fallbackValue;

    const helpUrl = readString(args.args, "helpUrl", { defaultValue: "" });
    if (!helpUrl.ok) return helpUrl;

    const outputFormat = readEnum(args.args, "outputFormat", OUTPUT_FORMATS, "html");
    if (!outputFormat.ok) return outputFormat;

    let fallback: FallbackMode;
    if (!fallbackValue.value) {
      fallback = mode.value === "target" ? "hidden" : "beforeinstallprompt";
    } else if ((FALLBACK_MODES as readonly string[]).includes(fallbackValue.value)) {
      fallback = fallbackValue.value as FallbackMode;
    } else {
      return fail(`"fallback" must be one of: ${FALLBACK_MODES.join(", ")}.`, {
        field: "fallback",
      });
    }

    const tooLarge = checkCombinedInputBytes(
      [
        { field: "appName", value: appName.value },
        { field: "buttonLabel", value: buttonLabel.value },
        { field: "manifestUrl", value: manifestUrl.value },
        { field: "manifestId", value: manifestId.value },
        { field: "helpUrl", value: helpUrl.value },
      ],
      MAX_INPUT_BYTES,
    );
    if (tooLarge) return tooLarge;

    const config: SnippetConfig = {
      mode: mode.value,
      appName: appName.value,
      buttonLabel: buttonLabel.value,
      manifestUrl: manifestUrl.value,
      manifestId: manifestId.value,
      fallback,
      helpUrl: helpUrl.value,
      outputFormat: outputFormat.value,
    };
    const result = generateSnippet(config);

    if (!result.ok) {
      const first = result.issues[0];
      return fail(result.issues.map((issue) => issue.message).join(" "), {
        field: first?.field,
      });
    }

    return ok(result, {
      lines: result.summary.lineCount,
      chars: result.summary.charCount,
      fallback: result.fallbackLabel,
      warnings: result.warnings.length,
    });
  },
};
