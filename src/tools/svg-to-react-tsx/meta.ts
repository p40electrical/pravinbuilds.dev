import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "svg-to-react-tsx",
  name: "SVG to React TSX Converter",
  category: "frontend",
  tagline:
    "Convert raw SVG markup into typed React TSX or JSX icon components, with attribute mapping, currentColor, id prefixing, and accessible titles.",
  description:
    "Convert raw SVG files into clean, typed React TSX or JSX icon components in your browser, with currentColor, id prefixing, and accessible titles.",
  keywords: [
    "convert svg to react typescript component",
    "svg to react tsx converter",
    "svg to jsx component online",
    "figma svg to react component",
    "stroke-width to strokewidth",
    "svg to react icon generator",
    "currentcolor react svg icon",
    "accessible react svg component",
  ],
  relatedSlugs: ["typescript-import-attributes-mapper", "json-to-zod", "web-install-snippet-gen"],
  execution: "local",
  privacyNote:
    "The SVG markup you paste is parsed and converted inside this browser tab; nothing is uploaded, logged, or stored, and share links keep state in the URL hash.",
  howItWorks: [
    "Paste one SVG file or several <svg> documents. A small XML parser checks tags, quotes, duplicates, and entities, and reports the exact line and column of any malformed markup. Scripts and inline on* handlers are removed with a notice.",
    "The converter renames SVG attributes to JSX names (stroke-width to strokeWidth, class to className, xlink:href to xlinkHref, style strings to style objects), prefixes ids and their url(#id) references so inline icons never collide, and can strip width and height in favour of a viewBox.",
    "Pick TSX or JSX, a component name, decorative aria-hidden or labeled role=img output, and forwardRef if needed. Copy the component, inspect the notices and stats, or share the exact options through the URL hash.",
  ],
  faqs: [
    {
      question: "Which SVG attributes have to change for React JSX?",
      answer:
        'JSX uses camelCase prop names, so kebab-case SVG attributes change: stroke-width becomes strokeWidth, clip-path becomes clipPath, fill-rule becomes fillRule, stop-color becomes stopColor, and stroke-linecap becomes strokeLinecap. The reserved words class and for become className and htmlFor. Namespaced attributes become xlinkHref, xmlnsXlink, and xmlSpace. aria-* and data-* attributes keep their hyphens, and the style attribute becomes a JavaScript object such as style={{ fill: "none" }}.',
    },
    {
      question: "Why should I prefix SVG ids and how does the converter do it?",
      answer:
        'Ids inside inline SVGs share one global document scope. If two icons both define id="clip0" or id="a", url(#a) can resolve to the wrong clipPath or gradient and icons break only when both render on the same page. The converter prefixes every id with the component name and rewrites matching url(#id), href="#id", xlink:href="#id", and aria-labelledby references, so ArrowRightIcon-clip0 never collides with BellIcon-clip0.',
    },
    {
      question: 'Should a React SVG icon use aria-hidden or role="img" with a title?',
      answer:
        'If the icon repeats text next to it, mark it decorative with aria-hidden="true" so screen readers skip it. If the icon is the only meaning, for example an icon-only delete button, add role="img" and an accessible name through aria-label or a <title> child. The labeled option emits role="img", aria-label={title}, and a <title>{title}</title> child with a default title that callers can override with the title prop.',
    },
    {
      question: "Why does the tool remove width and height, and what if the SVG has no viewBox?",
      answer:
        'Removing the fixed width and height lets the icon scale from its viewBox through props or CSS. When the root has numeric width and height but no viewBox, the converter derives viewBox="0 0 width height" first and reports it in the notices. When the dimensions are percentages or other non-numeric values and no viewBox exists, width and height are kept and a notice asks you to add a viewBox to the source SVG.',
    },
    {
      question: "What happens to scripts, event handlers, and embedded styles?",
      answer:
        "Script elements are dropped and reported, and inline on* attributes such as onclick are removed because React does not accept string event handlers. Inline style attributes are parsed into style objects and unparseable declarations are counted in the notices. A style element's CSS text is emitted as a string expression child so braces in the CSS stay valid JSX.",
    },
  ],
  datePublished: "2027-01-01",
  supportsEmbed: true,
};
