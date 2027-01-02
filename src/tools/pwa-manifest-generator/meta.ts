import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "pwa-manifest-generator",
  name: "PWA Manifest Generator",
  category: "frontend",
  tagline:
    "Generate a valid manifest.webmanifest, 192px and 512px icon entries, and iOS Safari head meta tags with live installability checks.",
  description:
    "Generate a valid PWA manifest.json with 192px and 512px icons plus iOS Safari meta tags, and check installability requirements live in your browser.",
  keywords: [
    "pwa web app manifest json generator",
    "pwa manifest.json generator",
    "manifest.json for pwa example",
    "pwa manifest installable requirements",
    "apple touch icon meta tags generator",
    "web app manifest icon 192 512",
    "ios pwa splash screen meta tags",
    "maskable icon manifest purpose",
  ],
  relatedSlugs: ["web-install-snippet-gen", "json-formatter", "cache-control-parser"],
  chainTargets: [{ slug: "json-formatter", label: "Format manifest JSON" }],
  execution: "local",
  privacyNote:
    "App names, URLs, and colors are turned into manifest and head tag code in this tab; nothing is sent, logged, or stored on a server.",
  howItWorks: [
    "Enter the app name, short name, start URL, scope, display mode, theme colors, and icon folder. Pick whether to include a maskable icon and the iOS Safari head tags.",
    "The generator validates paths, hex colors, scope containment, and label lengths, then builds manifest.webmanifest with 192x192 and 512x512 icons and the matching HTML head tags.",
    "Switch the output between manifest.webmanifest, HTML head tags, an installability checklist, or all files. Copy the result, chain the JSON into the JSON Formatter, or share the settings through the URL hash.",
  ],
  faqs: [
    {
      question: "What fields are required in manifest.json for an installable PWA?",
      answer:
        "Chromium installability needs name (or short_name), icons with 192x192 and 512x512 entries, start_url, and display set to standalone, minimal-ui, or fullscreen. theme_color and background_color are strongly recommended: background_color fills the splash screen and theme_color tints the title bar. A stable id and a maskable icon improve the installed experience on Android.",
    },
    {
      question: "Why do I need separate icon sizes 192 and 512?",
      answer:
        "Chrome requires both a 192x192 icon for the home screen and a 512x512 icon for the splash screen and install dialog. The files must be real PNGs at those exact pixel sizes; a 512px file declared as 192x192 is not accepted. Both should be listed with purpose any, plus a separate 512px maskable entry with purpose maskable.",
    },
    {
      question: "Do iOS Safari PWAs use manifest icons?",
      answer:
        'No. iOS Safari ignores manifest icons and the manifest display field. It uses <link rel="apple-touch-icon" sizes="180x180"> for the home screen, apple-mobile-web-app-capable (and mobile-web-app-capable) to open standalone, apple-mobile-web-app-status-bar-style for the status bar, and apple-mobile-web-app-title for the label. The tool emits these tags when iOS head meta tags are enabled.',
    },
    {
      question: "What happens if start_url is outside the manifest scope?",
      answer:
        "The browser rejects or ignores an install whose start_url does not resolve inside scope, because the installed window cannot open outside its own navigation scope. Keep scope as / for a whole-site app, or set scope to the same folder as start_url such as /app/ with start_url /app/. The generator blocks mismatched pairs and reports the field.",
    },
    {
      question: "Is the generated manifest uploaded anywhere?",
      answer:
        "No. The generator runs in this browser tab. App names, URLs, and colors never leave the page, and a share link stores only the form settings in the URL hash.",
    },
  ],
  datePublished: "2027-01-02",
  supportsEmbed: true,
};
