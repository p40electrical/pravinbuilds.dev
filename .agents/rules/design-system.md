---
trigger: glob
globs: "src/**/*.tsx, src/**/*.astro, src/**/*.css"
description: "Enforce DESIGN.md tokens, shared ToolWorkspace shell, and anti-AI-slop rules on all UI code."
---
# Design System Guardrails
1. Read `DESIGN.md` before creating or modifying any UI component.
2. Use semantic Tailwind classes from `src/styles/tokens.css` (`bg-canvas`, `bg-surface`, `bg-subtle`, `text-ink`, `text-ink-muted`, `border-border-default`, `bg-accent`). Never use arbitrary hex values (`bg-[#...]`) or default `indigo-*`/`purple-*`/`violet-*` accents.
3. Wrap every utility tool in `src/components/ToolWorkspace.tsx` instead of inventing a new page layout. Keep the `"Load Example"` button label and `#tool-output` (or `#json-output`) output ID intact for E2E smoke tests.
4. Distinguish two-pane tool editors visually: use `bg-canvas` for editable inputs and `bg-subtle` for read-only outputs.
5. Use `lucide-react` icons (`size={14}`–`16`, `strokeWidth={1.75}`)—never emojis—inside buttons, tabs, or headings.
6. Render all tool inputs, outputs, line numbers, and byte/line counters in `font-mono tabular-nums` with `ph-no-capture`.
7. Never link external font CDNs (`public/fonts/` hosts `Plus Jakarta Sans` & `JetBrains Mono` locally).
8. Verify light mode, dark mode (`ThemeToggle.tsx`), sticky bottom footer, zero horizontal overflow at `375px`, and visible keyboard focus rings (`focus-visible:ring-2`).
9. Inside MDX prose (`ArticleLayout` wraps content in `[&_a]:text-accent [&_a]:underline`), accent buttons and links need `text-white! no-underline!` or an equivalent explicit override; otherwise the label inherits accent colour on accent background and becomes invisible. Check every CTA rendered through `<ToolCallout>` or MDX in both themes.
10. Never ship a tool without its companion `src/content/blog/<slug>.mdx` guide and `src/content/journey/tool-NN-<slug>.mdx` log; see `AGENTS.md` guardrail 6.
