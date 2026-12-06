# Design System: Precision Utility Workshop

## Aesthetic Direction
- **Vibe:** Fast, quiet, tactile developer utility (inspired by Linear, Raycast, and Swiss grid stationery—never a bloated SaaS marketing page).
- **Principle:** The tool IS the hero. Spend visual contrast only on the primary action button and active workspace; keep everything else neutral and calm.

## Color Tokens (Semantic Only — Never Hardcode Hex in Components)
- Light mode (default, `color-scheme: light`):
  - `--bg-canvas`: `#FAFAFA` (page background & editable input wells)
  - `--bg-surface`: `#FFFFFF` (tool panels, cards, header, footer)
  - `--bg-subtle`: `#F4F4F5` (toolbars, read-only output wells, badges)
  - `--border-default`: `#E4E4E7` (1px crisp hairline borders—prefer borders over drop shadows)
  - `--text-primary`: `#18181B`
  - `--text-secondary`: `#52525B`
  - `--accent`: `#0F766E` (deep teal—calm, distinctive, high contrast; hover `#115E59`)
  - `--danger`: `#DC2626` | `--success`: `#15803D`
- Dark mode (`.dark`, `color-scheme: dark`, toggled via `ThemeToggle.tsx` + `localStorage.theme`):
  - `--bg-canvas`: `#09090B` | `--bg-surface`: `#111113` | `--bg-subtle`: `#18181B`
  - `--border-default`: `#27272A` | `--text-primary`: `#FAFAFA` | `--text-secondary`: `#A1A1AA`
  - `--accent`: `#14B8A6` | `--accent-hover`: `#0D9488`

## Typography
- **Self-Hosted Fonts (`public/fonts/`):** Variable `.woff2` files (`plus-jakarta-sans-latin.woff2` and `jetbrains-mono-latin.woff2`) loaded via `@font-face` in `src/styles/tokens.css` and preloaded in `BaseLayout.astro`. Do not reference external Google Fonts CDN URLs (blocked by CSP `font-src 'self' data:`).
- **UI & Headings:** `Plus Jakarta Sans` (fallback: `system-ui`). Tight tracking (`-0.02em`) on `h1`/`h2`.
- **Code / Tool I/O / Counters:** `JetBrains Mono` with `tabular-nums` for byte counts, line numbers, and stats.
- **Scale:** `h1` max `28px–32px` on tool pages (never oversized `64px` hero banners on utilities). Body `15px–16px`, UI controls `12px–14px`.

## Layout & Spacing Rules
- **Shell (`BaseLayout.astro`):**
  - `flex min-h-screen flex-col` body with `w-full flex-1` main container so the 4-column footer (`mt-auto`) stays anchored at the bottom of the viewport even on short pages.
  - Sticky header wraps nav links cleanly (`order-last w-full sm:order-none sm:w-auto`) so `375px` mobile viewports have zero horizontal overflow.
  - Global `CommandPalette` (`Ctrl+K` / `⌘K`) must use `static m-0` on `<dialog open>` inside its centered flex overlay so browser UA `dialog` positioning does not pin it to the left edge.
- **Width & Grid:** Max content width `max-w-6xl` for tool workspaces; `max-w-2xl` for `/blog/[slug]` and `/journey/[slug]` prose (`ArticleLayout.astro`). Strict 4px spacing grid (`p-4`, `p-6`, `gap-4`); `rounded-lg` (`8px`) for panels, `rounded-md` (`6px`) for buttons/inputs.
- **Every tool MUST use `<ToolWorkspace>` with:**
     1. Compact header (`h1` + 1-line subtitle + Favorite pin button + privacy badge from `meta.execution` (`"Runs in your browser"` or `"Server-assisted"`) + the one-line `privacyNote`).
  2. Segmented `bg-subtle` toolbar row (Primary action with `Ctrl+↵`/`⌘↵` hint, `"Load Example"`, `"Copy"`, `"Share"`, optional `"Send to..."` chain buttons, tool options, and right-aligned `"Clear"`).
  3. Responsive 2-column split pane (`lg:grid-cols-2`) collapsing cleanly to 1 column on mobile (`375px`). Distinguish editable input (`bg-canvas`) from read-only output (`bg-subtle`) wells.
  4. Below-the-fold SEO section (`How it works`, specific `FAQs`, `Related Tools`) separated by a crisp `1px` divider inside `ToolLayout.astro`.

## Anti-AI-Slop Ban List (Strictly Forbidden)
- NO purple/indigo/blue-to-pink gradients, gradient-clipped headings, or glowing neon borders.
- NO glassmorphism (`backdrop-blur` cards) or heavy multi-layered drop shadows.
- NO emojis used as UI icons (use `lucide-react` at `14px–16px` / `strokeWidth={1.75}` exclusively).
- NO generic AI marketing copy ("Supercharge your workflow", "Unleash the power of", "Lightning-fast next-gen"). Use plain verbs ("Format JSON", "Copy").
- NO floating decorative blobs, unnecessary stat badges, or ALL-CAPS eyebrow pills above every heading.
- NO unrequested animations. Transitions must be `<= 150ms` and respect `prefers-reduced-motion`.
