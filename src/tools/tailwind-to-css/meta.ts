import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "tailwind-to-css",
  name: "Tailwind Classes to Vanilla CSS Converter",
  category: "frontend",
  tagline:
    "Turn Tailwind utility classes or HTML snippets into readable vanilla CSS with variants, responsive media queries, and warnings for unmapped classes.",
  description:
    "Convert Tailwind utility classes or HTML into vanilla CSS with rem or px values, hover and responsive variants, and warnings for unsupported classes.",
  keywords: [
    "convert tailwind css classes to standard css",
    "tailwind to css converter",
    "tailwind to vanilla css",
    "convert tailwind classes to css",
    "tailwind css to plain css",
    "extract css from tailwind html",
  ],
  relatedSlugs: [
    "web-install-snippet-gen",
    "i18n-concat-linter",
    "typescript-import-attributes-mapper",
  ],
  execution: "local",
  privacyNote:
    "The class lists or markup you paste are parsed inside this tab; the generated CSS stays on your device and no input is uploaded.",
  howItWorks: [
    "Choose Class list or HTML / JSX, paste your markup, or click Load Example to see a pricing card converted end to end.",
    "The converter maps each Tailwind utility to CSS declarations, lifts sm–2xl variants into @media queries, and rewrites hover, focus, dark, and group-hover states into selectors.",
    "Review the generated CSS, copy it, switch between rem and px output, or share the exact input through the URL hash.",
  ],
  faqs: [
    {
      question: "Which Tailwind version and values does the converter use?",
      answer:
        "It maps the default Tailwind v3 utility scale and writes the classic v3 hex palette, with spacing at 0.25rem per unit and breakpoints at 640, 768, 1024, 1280, and 1536px. Tailwind v4 uses the same spacing and breakpoints but oklch color values, so a v4 project may show a slight color shift. Custom theme tokens are not read; use arbitrary values such as bg-[#0f766e] to keep an exact value.",
    },
    {
      question: "How are hover, dark, and responsive classes converted?",
      answer:
        "Breakpoint prefixes (sm, md, lg, xl, 2xl) become @media (min-width: ...) blocks. hover, focus, focus-visible, active, disabled, first, last, odd, and even become pseudo-class selectors, and stacked variants like md:hover become a hover selector inside the media query. dark: is emitted as a .dark ancestor selector, group-hover: as .group:hover, so the parent element must keep the class group.",
    },
    {
      question: "Why do some Tailwind classes show a warning instead of CSS?",
      answer:
        "Classes that depend on sibling selectors (space-x, space-y, divide), pseudo-elements (before, after), theme keyframes (animate-*), or Tailwind custom-property pipelines (ring-*, peer-*, gradients) cannot become one plain declaration block. Each warning names the class and its exact line and column so you can replace it by hand instead of guessing which classes were dropped.",
    },
    {
      question: "Does the tool handle arbitrary values like w-[320px] and p-4!?",
      answer:
        "Yes. Arbitrary values keep their exact unit, underscores inside brackets become spaces, and type hints such as text-[length:14px] or text-[color:var(--brand)] pick the right property. The important marker works as a prefix (!p-4) or a v4-style suffix (p-4!). The rem/px switch changes theme scale values only, not arbitrary values you typed with a unit.",
    },
    {
      question: "Is my markup uploaded anywhere?",
      answer:
        "No. Parsing and CSS generation run entirely in this browser tab with no network requests, so internal component markup, class lists, and brand values stay on your device.",
    },
  ],
  datePublished: "2027-01-01",
  supportsEmbed: true,
};
