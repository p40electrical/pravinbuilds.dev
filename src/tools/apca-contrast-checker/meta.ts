import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "apca-contrast-checker",
  name: "APCA Contrast Checker for Dark Mode UI",
  category: "frontend",
  tagline:
    "Check APCA Lc and WCAG 2.1 contrast for dark mode colors, with size-aware targets and a palette batch audit.",
  description:
    "Check APCA Lc and WCAG 2.1 contrast ratios for dark mode UI colors, with size-aware targets, batch palette audits, and copy-ready CSS or JSON export.",
  keywords: [
    "wcag apca color contrast checker dark mode",
    "apca contrast checker",
    "apca lc calculator",
    "dark mode contrast checker",
    "wcag 2.1 vs apca",
    "accessible dark mode colors",
    "apca contrast target font size",
    "check text contrast for dark ui",
  ],
  relatedSlugs: [
    "web-install-snippet-gen",
    "keyboard-shortcut-ime-tester",
    "typescript-import-attributes-mapper",
  ],
  execution: "local",
  privacyNote:
    "The colors, font settings, and palette lines you enter are calculated inside this browser tab; nothing is uploaded, logged, or stored.",
  howItWorks: [
    "Enter a text color and background color as hex, rgb(), or hsl(), or click a dark mode preset. Set the font size and weight so the checker picks the WCAG large-text rule and the APCA target.",
    "The tool reads the pair with APCA-W3 0.0.98G-4g constants and the WCAG 2.1 ratio, showing the signed Lc value, polarity, pass or fail badges, and the six APCA tiers from Lc 15 to Lc 90.",
    "Paste a palette list below (label | text | background, or text on background) to audit up to 200 pairs at once with line-numbered errors, then copy the report, JSON, or CSS variables.",
  ],
  faqs: [
    {
      question: "Why does APCA give different results from WCAG 2.1 in dark mode?",
      answer:
        "WCAG 2.1 computes one luminance ratio and applies it the same way to light and dark themes. APCA is polarity-aware: light text on a dark background uses different exponents and offsets from dark text on a light background, so similar WCAG ratios can produce very different Lc values. In this tool #a1a1aa on #111113 passes WCAG AAA at 7.36:1 but measures only Lc -51.2, below the Lc 75 body target. Keep WCAG AA for conformance and use APCA to judge how dark mode text actually reads.",
    },
    {
      question: "What APCA Lc value do I need for dark mode text?",
      answer:
        "APCA guidance sets Lc 90 as the preferred body-text level, Lc 75 as the minimum for body text, Lc 60 as the minimum for larger text (24px regular or 18.66px bold and up), Lc 45 as the minimum for large bold headlines (32px bold and up), Lc 30 as the absolute floor for any text, and Lc 15 as the minimum for non-text elements such as icons and borders. The checker selects 75, 60, or 45 automatically from the font size and weight you enter.",
    },
    {
      question: "Which APCA version and color formats does the checker use?",
      answer:
        "It uses the APCA-W3 0.0.98G-4g constants on sRGB channels, so results are deterministic for a given hex value. It accepts #rgb, #rgba, #rrggbb, #rrggbbaa, rgb()/rgba(), hsl()/hsla(), and common CSS color names. Text alpha is composited over the background before measuring; the background must be opaque because the page behind a translucent surface is unknown. oklch() and color-mix() are not evaluated, so convert them to sRGB hex first.",
    },
    {
      question: "Can I audit a whole dark mode palette at once?",
      answer:
        "Yes. The palette batch audit accepts one pair per line in the form label | text | background, text on background, or text background. Blank lines and lines starting with // or ; are skipped, and up to 200 pairs are checked. Each row shows signed Lc, WCAG 2.1 ratio, AA, AAA, and Lc 75, 60, and 45 pass or fail. A malformed line reports its exact line number instead of being dropped silently.",
    },
  ],
  datePublished: "2027-01-01",
  supportsEmbed: true,
};
