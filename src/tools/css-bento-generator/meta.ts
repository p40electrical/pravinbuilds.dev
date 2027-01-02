import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "css-bento-generator",
  name: "CSS Grid Bento Layout Generator",
  category: "frontend",
  tagline:
    "Map bento cells onto a CSS Grid, check overlaps live, and copy grid-template-areas, mobile breakpoint reflow, HTML, or Tailwind.",
  description:
    "Generate responsive CSS Grid bento layout code with grid-template-areas, mobile reflow breakpoints, HTML markup, and Tailwind classes.",
  keywords: [
    "css grid bento box layout generator",
    "bento grid css generator",
    "grid-template-areas generator",
    "responsive bento grid generator",
    "css bento layout builder",
    "bento grid tailwind classes",
    "saas landing page bento grid css",
  ],
  relatedSlugs: ["web-install-snippet-gen", "i18n-concat-linter", "json-formatter"],
  execution: "local",
  privacyNote:
    "The grid settings and cell list stay in this browser tab and are turned into CSS locally; share links keep the layout in the URL hash, which browsers do not upload.",
  howItWorks: [
    "Pick a preset or set the column count, row count, gap, and card minimum height, then describe each bento cell on its own line as name: colStart, colSpan, rowStart, rowSpan. Use 1-based grid line numbers.",
    "The generator validates every line, reports the exact line and column for bad names, out-of-bounds spans, duplicate names, and overlapping cells, then builds the grid-template-areas map, the line-placement CSS, drop-in HTML, and Tailwind classes.",
    "Choose the mobile reflow (stack, two columns, or none) and an optional tablet column count, check the live preview, and copy the CSS, HTML, or Tailwind output. Share puts the whole layout in the URL hash.",
  ],
  faqs: [
    {
      question: "Should I use grid-template-areas or grid-column and grid-row line numbers?",
      answer:
        "Use grid-template-areas for a fixed bento with 4 to 12 named cards, because the ASCII map lets you see the layout in the CSS and rename a card in one place. Use line placement when the number of cards comes from data, when cards repeat through a template loop, or when you need dense packing with grid-auto-flow: dense. This tool emits both so you can compare them on the same grid.",
    },
    {
      question: "Why does my bento grid overlap or leave gaps on mobile screens?",
      answer:
        "Fixed grid-column and grid-row line placements still apply below the breakpoint, so a card placed at column 5 or spanning 4 tracks forces extra implicit columns or overflows a narrow screen. The generated media query clears the area map, sets grid-template-areas: none, resets row placement to auto, and clamps each card span to the breakpoint column count (or stacks cards at grid-column: 1 / -1), so cards flow in DOM order.",
    },
    {
      question: "What grid size works best for a SaaS landing page bento?",
      answer:
        "Start with 4 or 6 columns and 2 to 4 rows, one hero card that spans 2 by 2 or 4 by 2, and 4 to 6 supporting cards. Six columns divides cleanly into halves, thirds, and sixths, while 4 columns keeps every card at least a quarter wide at 1024px. Keep at least two cards with a different span so the layout does not read as an even card grid.",
    },
    {
      question: "Why was my grid area name rejected?",
      answer:
        "CSS grid area names are custom identifiers: they must start with a lowercase letter, use only lowercase letters, digits, and single hyphens, and cannot be reserved keywords such as span, auto, none, inherit, or initial. The validator reports the line and column of invalid names so you can rename the card before the CSS breaks silently.",
    },
    {
      question: "Is the layout sent to a server?",
      answer:
        "No. The validation, area map, CSS, HTML, Tailwind output, and preview are all computed in your browser tab, and the page makes no network request for your cells. Share links encode the layout in the URL hash after the # symbol, which browsers do not send to the server.",
    },
  ],
  datePublished: "2027-01-02",
  supportsEmbed: true,
};
