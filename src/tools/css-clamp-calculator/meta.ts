import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "css-clamp-calculator",
  name: "CSS clamp() Fluid Typography Calculator",
  category: "frontend",
  tagline:
    "Turn a min and max font size into an accessible clamp() formula with rem + vw interpolation, a viewport ramp, and copy-paste type scale presets.",
  description:
    "Generate a CSS clamp() fluid typography formula from px sizes and viewport widths, with rem + vw interpolation, a px ramp table, and H1-to-body presets.",
  keywords: [
    "css clamp fluid typography calculator",
    "clamp px to rem calculator",
    "css clamp generator",
    "fluid typography formula",
    "clamp calculator viewport font size",
    "css type scale presets",
    "linear interpolation clamp css",
  ],
  relatedSlugs: ["date-to-temporal-converter", "web-install-snippet-gen", "i18n-concat-linter"],
  chainTargets: [{ slug: "json-formatter", label: "JSON Formatter" }],
  execution: "local",
  privacyNote:
    "The viewport widths and font sizes you enter are calculated inside this tab and never sent to a server; share links keep the settings in the URL hash, which browsers do not upload.",
  howItWorks: [
    "Enter the minimum and maximum viewport widths in px (375 and 1440 by default) and the minimum and maximum size the element should reach in px. Change the root font size if your page does not use the browser default of 16px.",
    "The calculator computes the exact linear interpolation: slope = (maxSize - minSize) / (maxViewport - minViewport), then intercept = minSize - slope * minViewport. It rewrites the preferred value as calc(intercept in rem + slope in vw) so the formula scales with the viewport and still responds to browser zoom.",
    "Copy the clamp() declaration, the --fluid custom property, or a full H1-to-body type scale of custom properties, and check the viewport ramp table to see the rendered px value at common screen widths.",
  ],
  faqs: [
    {
      question: "How do I calculate a CSS clamp() value between 375px and 1440px?",
      answer:
        "For a size that goes from 16px at 375px to 24px at 1440px, slope = (24 - 16) / (1440 - 375) = 0.007512 px per px, which is 0.7512vw. Intercept = 16 - 0.007512 * 375 = 13.1826px = 0.8239rem at a 16px root. The result is clamp(1rem, calc(0.8239rem + 0.7512vw), 1.5rem).",
    },
    {
      question: "Should the preferred value use vw alone or rem + vw?",
      answer:
        "Use rem + vw. Pure vw text ignores browser zoom and user font-size settings, so a user who zooms to 200% still gets the same computed size and the page can fail WCAG 1.4.4 (Resize Text). Adding a rem intercept keeps part of the size tied to the root font size, and clamp() keeps the minimum and maximum in rem as well.",
    },
    {
      question: "Why does clamp() stop scaling below the min viewport or above the max viewport?",
      answer:
        "clamp(MIN, PREFERRED, MAX) returns the preferred value only while it sits between the minimum and maximum. Below the min viewport the preferred value drops under the minimum, so the minimum wins; above the max viewport it rises over the maximum, so the maximum wins. That is what replaces most font-size media queries, though the value keeps growing linearly between the two widths rather than only at breakpoints.",
    },
    {
      question: "Does the tool handle a rem-based viewport or a non-16px root font size?",
      answer:
        "The viewport widths are always in CSS px, because media and viewport units are evaluated against the layout viewport, not the root font size. The root font size field only converts px sizes to rem for the output: with a 10px root, 16px becomes 1.6rem. If your page sets html { font-size: 62.5% }, enter 10 and the generated rem values will match.",
    },
    {
      question: "Is the clamp() calculation done on a server?",
      answer:
        "No. The arithmetic, formula output, ramp table, and type scale are computed in your browser tab with local JavaScript, and the page makes no network request for your values. Shared links encode the settings in the URL hash after the # symbol, which browsers do not send to the server.",
    },
  ],
  datePublished: "2026-12-31",
  supportsEmbed: true,
};
