import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG, generateSnippet, SAMPLE_CONFIG, type SnippetConfig } from "./logic";

function config(overrides: Partial<SnippetConfig> = {}): SnippetConfig {
  return { ...SAMPLE_CONFIG, ...overrides };
}

describe("web-install-snippet-gen logic", () => {
  it("generates a current-page button with a beforeinstallprompt fallback", () => {
    const result = generateSnippet(DEFAULT_CONFIG);

    expect(result.ok).toBe(true);
    expect(result.apiCall).toBe("navigator.install()");
    expect(result.fallbackLabel).toContain("beforeinstallprompt");
    expect(result.summary.usesBeforeInstallPrompt).toBe(true);
    expect(result.summary.usesHelpLink).toBe(false);
    expect(result.snippet).toContain(
      '<button id="install-app" type="button" hidden>Install app</button>',
    );
    expect(result.snippet).toContain('role="status" tabindex="-1"');
    expect(result.snippet).toContain('typeof Navigator.prototype.install === "function"');
    expect(result.snippet).toContain("await navigator.install();");
    expect(result.snippet).toContain('addEventListener("beforeinstallprompt"');
    expect(result.snippet).toContain("event.preventDefault();");
    expect(result.snippet).toContain("deferredPrompt = undefined;");
    expect(result.snippet).toContain("await promptEvent.prompt();");
    expect(result.snippet).not.toContain('<a id="install-help"');
    expect(result.snippet).toContain('<script type="module">');
    expect(result.snippet).toContain("<style>");
    expect(result.warnings).toEqual([]);
    expect(result.summary.lineCount).toBe(result.snippet.split("\n").length);
    expect(result.summary.charCount).toBe(result.snippet.length);
  });

  it("generates a target-app button with manifest options and a help link", () => {
    const result = generateSnippet(SAMPLE_CONFIG);

    expect(result.ok).toBe(true);
    expect(result.fallbackLabel).toBe("Help link when unsupported");
    expect(result.summary.usesHelpLink).toBe(true);
    expect(result.apiCall).toContain('"https://notes.acme.example/manifest.webmanifest"');
    expect(result.apiCall).toContain('"https://notes.acme.example/"');
    expect(result.snippet).toContain("await navigator.install({");
    expect(result.snippet).toContain(
      'manifest: "https://notes.acme.example/manifest.webmanifest",',
    );
    expect(result.snippet).toContain('manifestId: "https://notes.acme.example/",');
    expect(result.snippet).toContain(
      '<a id="install-help" href="https://notes.acme.example/install-help/" hidden>How to install</a>',
    );
    expect(result.snippet).toContain("installHelp.hidden = false;");
    expect(result.snippet).not.toContain("beforeinstallprompt");
    expect(result.snippet).toContain('if (error.name === "AbortError")');
    expect(result.snippet).toContain('else if (error.name === "DataError")');
    expect(result.snippet).toContain('else if (error.name === "NotAllowedError")');
    expect(result.snippet).toContain('error.name === "SecurityError"');
    expect(result.snippet).toContain("aria-disabled");
  });

  it("omits manifestId when empty and adds a computed-id warning", () => {
    const result = generateSnippet(config({ manifestId: "" }));

    expect(result.ok).toBe(true);
    expect(result.warnings.some((issue) => issue.field === "manifestId")).toBe(true);
    expect(result.apiCall).not.toContain("manifestId");
    expect(result.snippet).not.toContain("manifestId:");
  });

  it("supports a JavaScript-only output without HTML markup", () => {
    const result = generateSnippet(config({ outputFormat: "js" }));

    expect(result.ok).toBe(true);
    expect(result.snippet.startsWith("// Requires a hidden #install-app button")).toBe(true);
    expect(result.snippet).toContain('document.querySelector("#install-app")');
    expect(result.snippet).not.toContain("<button");
    expect(result.snippet).not.toContain("<style>");
    expect(result.snippet).not.toContain("<script");
    expect(result.snippet).toContain("await navigator.install({");
  });

  it("keeps the button hidden when the fallback is hidden", () => {
    const result = generateSnippet(
      config({ mode: "current", fallback: "hidden", manifestUrl: "", manifestId: "" }),
    );

    expect(result.ok).toBe(true);
    expect(result.fallbackLabel).toBe("Hidden when unsupported");
    expect(result.snippet).not.toContain("beforeinstallprompt");
    expect(result.snippet).not.toContain("install-help");
    expect(result.snippet).toContain("if (supportsWebInstall) {");
  });

  it("rejects beforeinstallprompt for another app, missing URLs, and invalid URLs", () => {
    const badFallback = generateSnippet(config({ fallback: "beforeinstallprompt" }));
    expect(badFallback.ok).toBe(false);
    expect(badFallback.issues[0].field).toBe("fallback");
    expect(badFallback.snippet).toBe("");

    const missingManifest = generateSnippet(config({ manifestUrl: "   " }));
    expect(missingManifest.ok).toBe(false);
    expect(missingManifest.issues.some((issue) => issue.field === "manifestUrl")).toBe(true);

    for (const manifestUrl of [
      "http://app.example/manifest.json",
      "javascript:alert(1)",
      "https://user:pass@app.example/manifest.json",
      "//app.example/manifest.json",
      "not a url",
    ]) {
      const result = generateSnippet(config({ manifestUrl }));
      expect(result.ok, manifestUrl).toBe(false);
      expect(result.issues.some((issue) => issue.field === "manifestUrl")).toBe(true);
    }

    const badId = generateSnippet(config({ manifestId: "ftp://app.example/id" }));
    expect(badId.ok).toBe(false);
    expect(badId.issues.some((issue) => issue.field === "manifestId")).toBe(true);
  });

  it("validates the help link, button label, and label lengths", () => {
    const missingHelp = generateSnippet(config({ helpUrl: "" }));
    expect(missingHelp.ok).toBe(false);
    expect(missingHelp.issues[0].field).toBe("helpUrl");

    const badHelp = generateSnippet(config({ helpUrl: "javascript:alert(1)" }));
    expect(badHelp.ok).toBe(false);
    expect(badHelp.issues.some((issue) => issue.field === "helpUrl")).toBe(true);

    const blankLabel = generateSnippet(config({ buttonLabel: "   " }));
    expect(blankLabel.ok).toBe(false);
    expect(blankLabel.issues[0].field).toBe("buttonLabel");

    const longLabel = generateSnippet(config({ buttonLabel: "x".repeat(81) }));
    expect(longLabel.ok).toBe(false);
    expect(longLabel.issues.some((issue) => issue.field === "buttonLabel")).toBe(true);

    const longName = generateSnippet(config({ appName: "x".repeat(81) }));
    expect(longName.ok).toBe(false);
    expect(longName.issues.some((issue) => issue.field === "appName")).toBe(true);
  });

  it("allows relative URLs and warns for a relative target manifest", () => {
    const result = generateSnippet(
      config({
        manifestUrl: "./manifest.webmanifest",
        manifestId: "/app/",
        helpUrl: "/install-help/",
      }),
    );

    expect(result.ok).toBe(true);
    expect(result.warnings.some((issue) => issue.field === "manifestUrl")).toBe(true);
    expect(result.snippet).toContain('manifest: "./manifest.webmanifest",');
    expect(result.snippet).toContain('manifestId: "/app/",');
    expect(result.snippet).toContain('href="/install-help/"');
  });

  it("escapes HTML and prevents script breakout from user text", () => {
    const appName = 'Acme </script><script>alert("x")</script> & <b>Notes</b>';
    const buttonLabel = `Install <b>"Acme"</b> & 'friends'`;
    const result = generateSnippet(config({ appName, buttonLabel, fallback: "hidden" }));

    expect(result.ok).toBe(true);
    expect(result.snippet).toContain(
      '<button id="install-app" type="button" hidden>Install &lt;b&gt;&quot;Acme&quot;&lt;/b&gt; &amp; &#39;friends&#39;</button>',
    );
    expect(result.snippet).not.toContain("</script><script>alert");
    expect(result.snippet).toContain("\\u003c/script>\\u003cscript>alert");
    expect(result.snippet).toContain("\\u003cb>Notes\\u003c/b>");
    expect(result.snippet).not.toContain("<b>Notes</b>");
  });

  it("trims labels, handles empty app names, and keeps Unicode intact", () => {
    const result = generateSnippet(
      config({
        mode: "current",
        appName: "   ",
        buttonLabel: "  Install ノート  ",
        fallback: "hidden",
        manifestUrl: "",
        manifestId: "",
      }),
    );

    expect(result.ok).toBe(true);
    expect(result.snippet).toContain(">Install ノート</button>");
    expect(result.snippet).toContain("The app was installed or opened.");
    expect(result.apiCall).toBe("navigator.install()");
  });

  it("is deterministic and reports consistent stats across formats", () => {
    for (const outputFormat of ["html", "js"] as const) {
      const first = generateSnippet(config({ outputFormat }));
      const second = generateSnippet(config({ outputFormat }));
      expect(first).toEqual(second);
      expect(first.summary.charCount).toBe(first.snippet.length);
      expect(first.summary.lineCount).toBe(first.snippet.split("\n").length);
    }
  });
});
