export type InstallMode = "current" | "target";
export type FallbackMode = "beforeinstallprompt" | "hidden" | "help-link";
export type OutputFormat = "html" | "js";

export const INSTALL_MODES: readonly InstallMode[] = ["current", "target"];
export const FALLBACK_MODES: readonly FallbackMode[] = [
  "beforeinstallprompt",
  "hidden",
  "help-link",
];
export const OUTPUT_FORMATS: readonly OutputFormat[] = ["html", "js"];

export interface SnippetConfig {
  mode: InstallMode;
  appName: string;
  buttonLabel: string;
  manifestUrl: string;
  manifestId: string;
  fallback: FallbackMode;
  helpUrl: string;
  outputFormat: OutputFormat;
}

export interface SnippetIssue {
  field: keyof SnippetConfig | "general";
  message: string;
}

export interface SnippetSummary {
  lineCount: number;
  charCount: number;
  usesBeforeInstallPrompt: boolean;
  usesHelpLink: boolean;
}

export interface SnippetResult {
  ok: boolean;
  snippet: string;
  apiCall: string;
  fallbackLabel: string;
  issues: SnippetIssue[];
  warnings: SnippetIssue[];
  summary: SnippetSummary;
}

export const DEFAULT_CONFIG: SnippetConfig = {
  mode: "current",
  appName: "Acme Notes",
  buttonLabel: "Install app",
  manifestUrl: "",
  manifestId: "",
  fallback: "beforeinstallprompt",
  helpUrl: "",
  outputFormat: "html",
};

export const SAMPLE_CONFIG: SnippetConfig = {
  mode: "target",
  appName: "Acme Notes",
  buttonLabel: "Install Acme Notes",
  manifestUrl: "https://notes.acme.example/manifest.webmanifest",
  manifestId: "https://notes.acme.example/",
  fallback: "help-link",
  helpUrl: "https://notes.acme.example/install-help/",
  outputFormat: "html",
};

const BUTTON_ID = "install-app";
const STATUS_ID = "install-status";
const HELP_ID = "install-help";
const MAX_LABEL_LENGTH = 80;
const MAX_URL_LENGTH = 2048;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Quote a string for embedding in a generated script without breaking out of a script tag. */
function jsString(value: string): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function isRelativeUrl(value: string): boolean {
  if (!value.startsWith("/") && !value.startsWith("./") && !value.startsWith("../")) {
    return false;
  }
  return !value.startsWith("//");
}

function checkUrl(
  value: string,
  field: keyof SnippetConfig,
  label: string,
  options: { allowRelative: boolean },
): SnippetIssue | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > MAX_URL_LENGTH) {
    return { field, message: `${label} must be ${MAX_URL_LENGTH} characters or fewer.` };
  }
  if (/\s/.test(trimmed)) {
    return { field, message: `${label} must not contain spaces or line breaks.` };
  }
  if (isRelativeUrl(trimmed)) {
    return options.allowRelative
      ? null
      : { field, message: `${label} must be an absolute https:// URL.` };
  }
  if (trimmed.startsWith("//")) {
    return {
      field,
      message: `${label} must not use a protocol-relative // URL. Use https:// or a path.`,
    };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      field,
      message: `${label} must be a valid URL, such as https://app.example/manifest.webmanifest.`,
    };
  }
  if (parsed.protocol !== "https:") {
    return { field, message: `${label} must use https:// (or a site-relative path).` };
  }
  if (parsed.username || parsed.password) {
    return { field, message: `${label} must not include credentials.` };
  }
  return null;
}

function validation(config: SnippetConfig): {
  errors: SnippetIssue[];
  warnings: SnippetIssue[];
  buttonLabel: string;
  appName: string;
  manifestUrl: string;
  manifestId: string;
  helpUrl: string;
} {
  const errors: SnippetIssue[] = [];
  const warnings: SnippetIssue[] = [];

  const buttonLabel = config.buttonLabel.trim();
  const appName = config.appName.trim() || "The app";
  const manifestUrl = config.manifestUrl.trim();
  const manifestId = config.manifestId.trim();
  const helpUrl = config.helpUrl.trim();

  if (!buttonLabel) {
    errors.push({ field: "buttonLabel", message: "Enter a button label." });
  } else if (buttonLabel.length > MAX_LABEL_LENGTH) {
    errors.push({
      field: "buttonLabel",
      message: `Button label must be ${MAX_LABEL_LENGTH} characters or fewer.`,
    });
  }

  if (appName.length > MAX_LABEL_LENGTH) {
    errors.push({
      field: "appName",
      message: `App name must be ${MAX_LABEL_LENGTH} characters or fewer.`,
    });
  }

  if (config.mode === "target" && config.fallback === "beforeinstallprompt") {
    errors.push({
      field: "fallback",
      message:
        "beforeinstallprompt only installs the current page. Pick Hide the button or Show a help link when installing another app.",
    });
  }

  if (config.mode === "target") {
    if (!manifestUrl) {
      errors.push({
        field: "manifestUrl",
        message: "Enter the target app's manifest URL.",
      });
    } else {
      const manifestIssue = checkUrl(manifestUrl, "manifestUrl", "Manifest URL", {
        allowRelative: true,
      });
      if (manifestIssue) errors.push(manifestIssue);
      if (isRelativeUrl(manifestUrl)) {
        warnings.push({
          field: "manifestUrl",
          message:
            "Relative manifest URLs resolve against this page; the manifest and its start_url must share that origin.",
        });
      }
    }

    if (manifestId) {
      const idIssue = checkUrl(manifestId, "manifestId", "Manifest ID", {
        allowRelative: true,
      });
      if (idIssue) errors.push(idIssue);
    } else {
      warnings.push({
        field: "manifestId",
        message:
          "Leave Manifest ID empty only when the target manifest declares id. Without one, pass the app's computed ID or install() rejects with DataError.",
      });
    }
  }

  if (config.fallback === "help-link") {
    if (!helpUrl) {
      errors.push({ field: "helpUrl", message: "Enter a help page URL for the fallback link." });
    } else {
      const helpIssue = checkUrl(helpUrl, "helpUrl", "Help URL", { allowRelative: true });
      if (helpIssue) errors.push(helpIssue);
    }
  }

  return { errors, warnings, buttonLabel, appName, manifestUrl, manifestId, helpUrl };
}

function buildMarkup(config: {
  mode: InstallMode;
  buttonLabel: string;
  fallback: FallbackMode;
  helpUrl: string;
}): string {
  const lines = [
    `<button id="${BUTTON_ID}" type="button" hidden>${escapeHtml(config.buttonLabel)}</button>`,
    `<p id="${STATUS_ID}" role="status" tabindex="-1"></p>`,
  ];
  if (config.fallback === "help-link") {
    lines.push(`<a id="${HELP_ID}" href="${escapeHtml(config.helpUrl)}" hidden>How to install</a>`);
  }
  return lines.join("\n");
}

function buildStyles(includeHelp: boolean): string {
  const lines = [
    "/* Adjust the button colors to match your brand. */",
    `#${BUTTON_ID} {`,
    "  display: inline-flex;",
    "  align-items: center;",
    "  justify-content: center;",
    "  min-height: 2.5rem;",
    "  padding: 0 1rem;",
    "  border: 1px solid #111827;",
    "  border-radius: 0.5rem;",
    "  background: #111827;",
    "  color: #ffffff;",
    '  font: 600 0.875rem/1.2 system-ui, -apple-system, "Segoe UI", sans-serif;',
    "  cursor: pointer;",
    "}",
    `#${BUTTON_ID}:hover { background: #1f2937; }`,
    `#${BUTTON_ID}:focus-visible { outline: 2px solid #2563eb; outline-offset: 2px; }`,
    `#${BUTTON_ID}[aria-disabled="true"] { opacity: 0.6; cursor: progress; }`,
    `#${BUTTON_ID}[hidden] { display: none; }`,
    `#${STATUS_ID} {`,
    "  margin: 0.5rem 0 0;",
    '  font: 0.8125rem/1.5 system-ui, -apple-system, "Segoe UI", sans-serif;',
    "  color: inherit;",
    "  opacity: 0.8;",
    "}",
  ];
  if (includeHelp) {
    lines.push(
      `#${HELP_ID} {`,
      "  display: inline-block;",
      "  margin-top: 0.5rem;",
      '  font: 0.8125rem/1.5 system-ui, -apple-system, "Segoe UI", sans-serif;',
      "  color: LinkText;",
      "}",
      `#${HELP_ID}[hidden] { display: none; }`,
    );
  }
  return lines.join("\n");
}

function buildInstallCall(config: {
  mode: InstallMode;
  manifestUrl: string;
  manifestId: string;
}): string[] {
  if (config.mode === "current") {
    return [
      "    if (supportsWebInstall) {",
      "      // Call install() directly from the click handler to keep transient user activation.",
      "      await navigator.install();",
    ];
  }
  const lines = [
    "    // Call install() directly from the click handler to keep transient user activation.",
    "    await navigator.install({",
    `      manifest: ${jsString(config.manifestUrl)},`,
  ];
  if (config.manifestId) {
    lines.push(`      manifestId: ${jsString(config.manifestId)},`);
  }
  lines.push("    });");
  return lines;
}

function buildScript(
  config: {
    mode: InstallMode;
    appName: string;
    manifestUrl: string;
    manifestId: string;
    fallback: FallbackMode;
  },
  includeMarkupNote: boolean,
): string {
  const useBeforeInstallPrompt =
    config.mode === "current" && config.fallback === "beforeinstallprompt";
  const showHelp = config.fallback === "help-link";
  const successMessage = `${config.appName} was installed or opened.`;
  const installedMessage = `${config.appName} was installed.`;
  const dataErrorMessage =
    config.mode === "target"
      ? "The manifest is invalid or unreachable. Check the URL, id, and Content-Type."
      : "The app manifest is invalid or unreachable.";
  const lines: string[] = [];

  if (includeMarkupNote) {
    lines.push("// Requires a hidden #install-app button and a #install-status element");
    lines.push('// with role="status" tabindex="-1".');
    if (showHelp) {
      lines.push("// Also requires a hidden #install-help link for browsers without support.");
    }
    lines.push("");
  }

  lines.push(`const installButton = document.querySelector("#${BUTTON_ID}");`);
  lines.push(`const installStatus = document.querySelector("#${STATUS_ID}");`);
  if (showHelp) {
    lines.push(`const installHelp = document.querySelector("#${HELP_ID}");`);
  }
  lines.push('const supportsWebInstall = typeof Navigator.prototype.install === "function";');
  if (useBeforeInstallPrompt) {
    lines.push("let deferredPrompt;");
  }
  lines.push("");
  lines.push("if (supportsWebInstall) {");
  lines.push("  installButton.hidden = false;");
  lines.push("}");
  if (showHelp) {
    lines.push("");
    lines.push("if (!supportsWebInstall) {");
    lines.push("  installHelp.hidden = false;");
    lines.push("}");
  }
  if (useBeforeInstallPrompt) {
    lines.push("");
    lines.push('window.addEventListener("beforeinstallprompt", (event) => {');
    lines.push("  event.preventDefault();");
    lines.push("  deferredPrompt = event;");
    lines.push("  if (!supportsWebInstall) {");
    lines.push("    installButton.hidden = false;");
    lines.push("  }");
    lines.push("});");
  }

  lines.push("");
  lines.push('installButton.addEventListener("click", async () => {');
  lines.push('  if (installButton.getAttribute("aria-disabled") === "true") return;');
  lines.push('  installButton.setAttribute("aria-disabled", "true");');
  lines.push("");
  lines.push("  try {");
  if (config.mode === "current") {
    lines.push(...buildInstallCall(config));
    lines.push(`      installStatus.textContent = ${jsString(successMessage)};`);
    lines.push("      installStatus.focus();");
    lines.push("      installButton.hidden = true;");
    if (useBeforeInstallPrompt) {
      lines.push("    } else if (deferredPrompt) {");
      lines.push(
        "      // beforeinstallprompt is single-use: clear it before awaiting the user's choice.",
      );
      lines.push("      const promptEvent = deferredPrompt;");
      lines.push("      deferredPrompt = undefined;");
      lines.push("      await promptEvent.prompt();");
      lines.push("      const { outcome } = await promptEvent.userChoice;");
      lines.push("      installStatus.textContent =");
      lines.push('        outcome === "accepted"');
      lines.push(`          ? ${jsString(installedMessage)}`);
      lines.push('          : "Installation canceled.";');
      lines.push("      if (!deferredPrompt) {");
      lines.push("        installStatus.focus();");
      lines.push("        installButton.hidden = true;");
      lines.push("      }");
    }
    lines.push("    }");
  } else {
    lines.push(...buildInstallCall(config));
    lines.push(`    installStatus.textContent = ${jsString(successMessage)};`);
    lines.push("    installStatus.focus();");
    lines.push("    installButton.hidden = true;");
  }
  lines.push("  } catch (error) {");
  lines.push('    if (error.name === "AbortError") {');
  lines.push(
    '      installStatus.textContent = "Installation was canceled or could not complete.";',
  );
  lines.push('    } else if (error.name === "DataError") {');
  lines.push(`      installStatus.textContent = ${jsString(dataErrorMessage)};`);
  lines.push("      console.error(error);");
  lines.push('    } else if (error.name === "NotAllowedError") {');
  lines.push(
    '      installStatus.textContent = "Click the install button again to allow installation.";',
  );
  lines.push("      console.error(error);");
  lines.push(
    '    } else if (error.name === "SecurityError" || error.name === "InvalidStateError") {',
  );
  lines.push(
    '      installStatus.textContent = "Installation cannot start on this page. Use a top-level HTTPS page.";',
  );
  lines.push("      console.error(error);");
  lines.push("    } else {");
  lines.push('      installStatus.textContent = "Installation could not start.";');
  lines.push("      console.error(error);");
  lines.push("    }");
  lines.push("  } finally {");
  lines.push('    installButton.removeAttribute("aria-disabled");');
  lines.push("  }");
  lines.push("});");

  return lines.join("\n");
}

function buildApiCall(config: {
  mode: InstallMode;
  manifestUrl: string;
  manifestId: string;
}): string {
  if (config.mode === "current") return "navigator.install()";
  if (config.manifestId) {
    return `navigator.install({ manifest: ${JSON.stringify(config.manifestUrl)}, manifestId: ${JSON.stringify(config.manifestId)} })`;
  }
  return `navigator.install({ manifest: ${JSON.stringify(config.manifestUrl)} })`;
}

function describeFallback(mode: InstallMode, fallback: FallbackMode): string {
  if (mode === "current" && fallback === "beforeinstallprompt") {
    return "beforeinstallprompt prompt() fallback";
  }
  if (fallback === "help-link") return "Help link when unsupported";
  return "Hidden when unsupported";
}

export function generateSnippet(input: SnippetConfig): SnippetResult {
  const checked = validation(input);
  const emptySummary: SnippetSummary = {
    lineCount: 0,
    charCount: 0,
    usesBeforeInstallPrompt: false,
    usesHelpLink: false,
  };

  if (checked.errors.length > 0) {
    return {
      ok: false,
      snippet: "",
      apiCall: "",
      fallbackLabel: "",
      issues: checked.errors,
      warnings: checked.warnings,
      summary: emptySummary,
    };
  }

  const resolved = {
    mode: input.mode,
    appName: checked.appName,
    buttonLabel: checked.buttonLabel,
    manifestUrl: checked.manifestUrl,
    manifestId: checked.manifestId,
    fallback: input.fallback,
    helpUrl: checked.helpUrl,
    outputFormat: input.outputFormat,
  };
  const script = buildScript(resolved, input.outputFormat === "js");
  let snippet: string;

  if (input.outputFormat === "js") {
    snippet = script;
  } else {
    const headerComment =
      resolved.mode === "current"
        ? "<!-- Web Install API button for this page. Requires HTTPS and a linked manifest with an id. -->"
        : "<!-- Web Install API button for another app. The manifest must be HTTPS, JSON, and served without redirects. -->";
    const indentedScript = script
      .split("\n")
      .map((line) => (line ? `  ${line}` : ""))
      .join("\n");
    const parts = [
      headerComment,
      buildMarkup(resolved),
      "<style>",
      buildStyles(resolved.fallback === "help-link"),
      "</style>",
      '<script type="module">',
      indentedScript,
      "</script>",
    ];
    snippet = parts.join("\n");
  }

  return {
    ok: true,
    snippet,
    apiCall: buildApiCall(resolved),
    fallbackLabel: describeFallback(resolved.mode, resolved.fallback),
    issues: [],
    warnings: checked.warnings,
    summary: {
      lineCount: snippet.split("\n").length,
      charCount: snippet.length,
      usesBeforeInstallPrompt:
        resolved.mode === "current" && resolved.fallback === "beforeinstallprompt",
      usesHelpLink: resolved.fallback === "help-link",
    },
  };
}
