import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "keyboard-shortcut-ime-tester",
  name: "Keyboard Shortcut & IME Layout Tester",
  category: "frontend",
  tagline:
    "Inspect live keydown events, audit shortcuts across AZERTY, QWERTZ, Dvorak, Cyrillic, and Korean IME layouts, and generate aria-keyshortcuts and TanStack Hotkeys v1 snippets.",
  description:
    "Test keyboard shortcuts across AZERTY, QWERTZ, Dvorak, Cyrillic, and Korean IME layouts. Check IME keyCode 229, AltGr, WCAG 2.1.4, and export snippets.",
  keywords: [
    "web keyboard shortcut tester azerty ime conflict aria-keyshortcuts",
    "keyboard layout shortcut tester",
    "ime composition keydown 229",
    "wcag 2.1.4 character key shortcuts",
    "altgr ctrl alt conflict web shortcuts",
    "aria-keyshortcuts generator",
    "tanstack hotkeys react snippet",
    "keydown event inspector key code",
  ],
  relatedSlugs: ["web-install-snippet-gen", "cors-preflight-tester", "json-formatter"],
  execution: "local",
  privacyNote:
    "Key events, shortcut lists, and the generated snippets are processed in this browser tab; no keystroke, layout, or shortcut list is uploaded.",
  howItWorks: [
    "Focus the key recorder and press any shortcut to inspect event.key, event.code, legacy keyCode, isComposing, repeat, and modifier flags. The inspector marks IME keyCode 229, Safari's confirming Enter, AltGr Ctrl+Alt, and single-character WCAG 2.1.4 presses.",
    "Paste shortcuts one per line (for example Mod+K: Open command palette). The parser reports exact line and column errors, then maps every logical character and physical [KeyW] token across US QWERTY, AZERTY, QWERTZ, Dvorak, Cyrillic, and Korean 2-set layouts.",
    "Read findings for layout drift, unreachable logical keys, duplicate or cross-layout collisions, browser-reserved chords, AltGr and macOS Option collisions, IME composition key conflicts, and WCAG 2.1.4 escape-hatch failures.",
    "Copy the generated aria-keyshortcuts markup for macOS and Windows/Linux plus a TanStack Hotkeys v1 useHotkeys React snippet, or share the audit through a secret-free URL hash.",
  ],
  faqs: [
    {
      question: "Why does a keyboard shortcut work on QWERTY but fail on AZERTY or Dvorak?",
      answer:
        "A logical binding such as Mod+K matches event.key, which follows the typed character. On Dvorak the key labeled K sits where US QWERTY has the V key, and on AZERTY A/Q and Z/W swap positions. The shortcut still fires when the user presses the key that types K, but documentation, screenshots, and any handler comparing event.code expect the old physical position. Use logical keys for actions tied to characters and [KeyW] physical tokens only for position-based actions such as movement keys.",
    },
    {
      question: "Why does Korean, Japanese, or Chinese IME break my shortcut handler?",
      answer:
        "While an IME composes text, keydown events arrive with isComposing true and keyCode 229, and event.key is often Process. Enter, Escape, and arrows commit or cancel the candidate instead of triggering the app. Safari can also send the confirming Enter with isComposing false and keyCode 229. Raw listeners must return early when event.isComposing || event.keyCode === 229; TanStack Hotkeys v1 already pauses hotkeys during composition.",
    },
    {
      question: "What does WCAG 2.1.4 require for single-key shortcuts?",
      answer:
        "WCAG 2.1.4 Character Key Shortcuts (Level AA) covers shortcuts that use only a letter, number, punctuation, or symbol, including Shift plus a symbol such as ?. At least one applies: the shortcut can be turned off, it can be remapped, or it is active only when the relevant component has focus. Letter-only shortcuts such as G then H or a help key ? are common failures unless you offer an off switch, remapping, or a focus scope.",
    },
    {
      question: "Why does Ctrl+Alt+E never fire on German or French keyboards?",
      answer:
        "On Windows, AltGr is reported as Control+Alt together. On AZERTY, AltGr+E types the euro sign and on QWERTZ AltGr+Q types @, so a Control+Alt printable-key binding is consumed as character input or matched against the worn character. TanStack Hotkeys v1 ignores AltGr character input; raw handlers should check event.getModifierState('AltGr') and avoid Control+Alt plus printable keys.",
    },
    {
      question: "How do I write aria-keyshortcuts and TanStack Hotkeys v1 bindings for Mod?",
      answer:
        "aria-keyshortcuts has no Mod token, so write Meta+K on macOS and Control+K on Windows/Linux using the UI Events modifier names Alt, Control, Shift, Meta, or AltGraph. TanStack Hotkeys v1 accepts Mod+K once and resolves it to Command on macOS and Control elsewhere; it also accepts physical tokens such as Mod+[KeyW] and direct characters such as ? instead of Shift+/.",
    },
  ],
  datePublished: "2026-12-19",
  supportsEmbed: true,
};
