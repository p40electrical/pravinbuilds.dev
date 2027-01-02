import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "hex-to-oklch",
  name: "HEX & RGB to OKLCH Converter",
  category: "frontend",
  tagline:
    "Convert HEX, RGB, and HSL colors to OKLCH CSS variables with batch palette input, HEX fallbacks, and shade ramps.",
  description:
    "Convert HEX, RGB, and HSL colors to OKLCH CSS variables with batch palette input, @supports HEX fallbacks, 50-950 shade ramps, and JSON export.",
  keywords: [
    "convert hex color to oklch css online",
    "hex to oklch converter",
    "rgb to oklch css",
    "oklch color converter",
    "css oklch palette generator",
    "hex to oklch css variables",
    "oklch shade generator",
  ],
  relatedSlugs: [
    "date-to-temporal-converter",
    "keyboard-shortcut-ime-tester",
    "web-install-snippet-gen",
  ],
  chainTargets: [],
  execution: "local",
  privacyNote:
    "The HEX, RGB, and HSL values you paste are converted with pure math inside this browser tab; nothing is uploaded, and share links keep state in the URL hash, which browsers do not send to a server.",
  howItWorks: [
    "Paste HEX, RGB, or HSL colors into the left pane, one per line. Add an optional name before a | to control the CSS variable name, and use lines starting with // or ; as comments.",
    "Each color is converted from sRGB to OKLab (linearize channels, apply the LMS cube-root transform, then rotate to L, a, b) and written as OKLCH with percentages for lightness, four decimals for chroma, and degrees for hue.",
    "Pick CSS variables, an OKLCH list, or JSON output. Toggle the @supports HEX fallback for legacy browsers and the 50-950 shade ramp, then copy, share the URL hash, or fix any line-numbered issues.",
  ],
  faqs: [
    {
      question: "Does converting HEX to OKLCH lose color accuracy or alpha?",
      answer:
        "No. HEX values are sRGB colors, and the conversion is deterministic math with fixed rounding: lightness is shown as a percentage with two decimals, chroma with four decimals, and hue with two decimals. 4-digit and 8-digit HEX plus rgb()/rgba() alpha values are preserved as an oklch() alpha channel. Near-neutral colors report hue 0.00 because chroma is effectively zero.",
    },
    {
      question: "Why does the shade ramp only change lightness?",
      answer:
        "The 50-950 steps use fixed OKLCH lightness targets from 0.97 down to 0.22 while keeping the base hue. Chroma stays at the base value when it fits sRGB and is reduced with a binary search only where the target lightness cannot hold that chroma, so every step stays inside the sRGB gamut and still produces a valid HEX fallback.",
    },
    {
      question: "Why do the HEX fallbacks use @supports instead of a duplicate custom property?",
      answer:
        "Custom properties accept almost any token sequence, so an older browser that does not understand oklch() still stores the OKLCH value and fails later where var() is used, instead of keeping the earlier HEX declaration. Wrapping the OKLCH declarations in @supports (color: oklch(0.5 0.1 180)) keeps the HEX :root block active in browsers without OKLCH support.",
    },
    {
      question: "Which browsers support oklch() and relative color syntax?",
      answer:
        "oklch() is supported in Chrome and Edge 111+, Firefox 113+, and Safari 15.4+. Relative color syntax such as oklch(from var(--brand) calc(l - 0.08) c h) is spec-correct in Chrome 122+, Firefox 128+, and Safari 18+ (Chrome 119 and Safari 16.4 shipped earlier draft behavior), so keep the HEX fallback block for older Safari and embedded webviews.",
    },
    {
      question: "Does the converter accept rgb(), hsl(), and labels in one batch?",
      answer:
        "Yes. Each line accepts a bare color or name | color, where the name becomes the CSS variable after lowercasing and replacing spaces or unsupported characters with hyphens. rgb() supports comma and space syntax, percentage channels, and slash alpha; hsl() supports deg, rad, grad, and turn hues. Duplicate or empty names get unique suffixes, and malformed lines report their exact line number without blocking the valid colors above them.",
    },
  ],
  datePublished: "2027-01-02",
  supportsEmbed: true,
};
