import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "invisible-unicode-cleaner",
  name: "Invisible Unicode & AI Watermark Cleaner",
  category: "ai",
  tagline:
    "Strip zero-width spaces, BOMs, bidi controls, variation selectors, tag characters, and smart punctuation from pasted text with a code-point report.",
  description:
    "Remove invisible Unicode characters and AI watermark symbols from pasted text. Find zero-width spaces, BOMs, tag characters, and smart quotes with line numbers.",
  keywords: [
    "remove invisible unicode characters from ai text",
    "invisible unicode cleaner",
    "zero width space remover",
    "remove ai watermark characters",
    "strip zero width characters online",
    "clean hidden unicode from chatgpt text",
    "variation selector remover",
    "bom and tag character cleaner",
  ],
  relatedSlugs: [
    "prompt-injection-highlighter",
    "json-formatter",
    "markdown-to-confluence",
    "prompt-bloat-checker",
  ],
  chainTargets: [{ slug: "json-formatter", label: "JSON Formatter" }],
  execution: "local",
  privacyNote:
    "Pasted text is scanned and cleaned inside this browser tab; nothing is uploaded, and a share link keeps state in the URL hash that browsers do not send to a server.",
  howItWorks: [
    "Paste text from a chat, code editor, email, or document. The scanner walks every Unicode code point and classifies zero-width spaces, BOMs, soft hyphens, bidi controls, variation selectors, tag characters, non-breaking spaces, and smart punctuation.",
    "Review the detected table: each code point shows its name, count, first line and column, and the action taken. Click a row to select the first occurrence in the input.",
    "Toggle removal and normalization options, then copy the cleaned text into your editor or save it as a .txt file. Share keeps the input and options in the URL hash.",
  ],
  faqs: [
    {
      question: "What are AI watermark characters and how do I remove them from text?",
      answer:
        'The term usually points to invisible code points that can carry hidden data: zero-width spaces (U+200B, U+200C, U+200D, U+2060), the BOM (U+FEFF), variation selectors (U+FE00-FE0F and U+E0100-E01EF), and tag characters (U+E0000-E007F). Most mainstream AI providers do not document a character-based watermark, so these characters usually arrive from copy-paste, PDFs, web pages, or deliberate steganography. Enable "Variation selectors & tag characters" and "Zero-width & format characters" to remove them; the report lists every code point it found before changing the text.',
    },
    {
      question:
        'Why does pasted code fail with "Invalid or unexpected token" when it looks normal in the editor?',
      answer:
        "A zero-width space (U+200B) inside an identifier, a non-breaking space (U+00A0) used for indentation, smart quotes around a JSON key, or a BOM (U+FEFF) before the first character all look blank on screen but fail the parser. Python reports an invalid non-printable character, JavaScript reports an invalid token, and JSON.parse rejects a BOM or a stray U+00A0 outside a string. The cleaner shows the exact line and column of each character and sends cleaned code straight to the JSON Formatter for a second check.",
    },
    {
      question: "Will removing zero-width joiners break emoji or non-Latin scripts?",
      answer:
        "It can. U+200D ZERO WIDTH JOINER glues emoji sequences such as a family or a profession emoji together, and U+200C/U+200D are meaningful in some Arabic, Persian, and Indic text. If your draft contains those scripts or emoji, turn off Zero-width & format characters, or remove only the characters you do not need. The detected table lists U+200D separately so you can see its count before you decide.",
    },
    {
      question: "Does the cleaner also fix non-breaking spaces, smart quotes, and dashes?",
      answer:
        "Yes, as optional toggles. Non-breaking and typographic spaces are normalized to a plain space by default. Smart quotes, en and em dashes, the minus sign, and the ellipsis are converted to ASCII only when you enable Smart quotes, dashes & ellipsis, because editorial prose may want to keep curly quotes. Line-ending normalization converts CRLF, CR, U+2028, and U+2029 to LF when enabled.",
    },
    {
      question: "Is my text uploaded to a server when I clean it?",
      answer:
        "No. Scanning, cleaning, and report generation run as pure TypeScript in this browser tab. The Share button compresses the current text and options into the URL hash after the # symbol, which browsers do not send to a server; avoid sharing a link that contains sensitive text.",
    },
  ],
  datePublished: "2026-12-30",
  supportsEmbed: true,
};
