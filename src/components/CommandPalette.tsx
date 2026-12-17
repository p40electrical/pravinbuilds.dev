import { Command } from "cmdk";
import { ArrowRight, Clock, FileText, Search, Star, Wrench, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  trackSiteSearchOpened,
  trackSiteSearchPerformed,
  trackSiteSearchSelected,
} from "@/lib/analytics";
import { getFavorites, getRecentTools } from "@/lib/local-prefs";

export interface PaletteTool {
  slug: string;
  name: string;
  category: string;
  tagline: string;
  keywords?: string[];
}

export interface PaletteArticle {
  url: string;
  title: string;
  section: "Blog" | "Journey";
  description: string;
}

interface PagefindHit {
  url: string;
  title: string;
  excerpt: string;
}

interface PagefindModule {
  search: (query: string) => Promise<{
    results: Array<{
      data: () => Promise<{ url: string; meta?: { title?: string }; excerpt?: string }>;
    }>;
  }>;
}

export function CommandPalette({
  tools,
  articles = [],
}: {
  tools: PaletteTool[];
  articles?: PaletteArticle[];
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [shortcutLabel, setShortcutLabel] = useState("Ctrl K");
  const [favorites, setFavorites] = useState<string[]>([]);
  const [recents, setRecents] = useState<string[]>([]);
  const [pagefindHits, setPagefindHits] = useState<PagefindHit[]>([]);

  useEffect(() => {
    const isMac = /Mac|iPhone|iPad|iPod/i.test(navigator.userAgent);
    setShortcutLabel(isMac ? "⌘K" : "Ctrl K");
  }, []);

  useEffect(() => {
    if (open) {
      setFavorites(getFavorites());
      setRecents(getRecentTools());
    } else {
      setQuery("");
      setPagefindHits([]);
    }
  }, [open]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((prev) => {
          if (!prev) trackSiteSearchOpened("shortcut");
          return !prev;
        });
      }
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (!open || trimmed.length < 2) {
      setPagefindHits([]);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const pagefindUrl = "/pagefind/pagefind.js";
        const pf = (await import(/* @vite-ignore */ pagefindUrl)) as PagefindModule;
        const search = await pf.search(trimmed);
        const topResults = await Promise.all(search.results.slice(0, 5).map((r) => r.data()));
        if (!cancelled) {
          trackSiteSearchPerformed(search.results.length);
          setPagefindHits(
            topResults.map((item) => ({
              url: item.url,
              title: item.meta?.title || item.url,
              excerpt: (item.excerpt || "").replace(/<[^>]+>/g, ""),
            })),
          );
        }
      } catch {
        // Pagefind index is generated at build time; dev mode relies on in-memory cmdk matching.
        if (!cancelled) setPagefindHits([]);
      }
    }, 120);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, query]);

  const toolBySlug = useMemo(() => new Map(tools.map((t) => [t.slug, t])), [tools]);

  const quickTools = useMemo(() => {
    const seen = new Set<string>();
    const items: Array<{ tool: PaletteTool; kind: "favorite" | "recent" }> = [];
    for (const slug of favorites) {
      const tool = toolBySlug.get(slug);
      if (tool && !seen.has(slug)) {
        seen.add(slug);
        items.push({ tool, kind: "favorite" });
      }
    }
    for (const slug of recents) {
      const tool = toolBySlug.get(slug);
      if (tool && !seen.has(slug)) {
        seen.add(slug);
        items.push({ tool, kind: "recent" });
      }
    }
    return items.slice(0, 4);
  }, [favorites, recents, toolBySlug]);

  const navigate = (
    url: string,
    section: "pinned" | "recent" | "tool" | "blog" | "journey" | "pagefind",
    target: string,
  ) => {
    trackSiteSearchSelected(section, target);
    setOpen(false);
    window.location.href = url;
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => {
          trackSiteSearchOpened("button");
          setOpen(true);
        }}
        aria-label="Open search palette"
        className="inline-flex h-8 items-center gap-2 rounded-md border border-border-default bg-subtle px-2.5 text-xs text-ink-muted transition-colors hover:border-accent hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        <Search size={14} strokeWidth={1.75} />
        <span className="hidden sm:inline">Search tools & guides...</span>
        <span className="sm:hidden">Search</span>
        <kbd className="hidden rounded border border-border-default bg-surface px-1.5 py-0.5 font-mono text-[10px] text-ink-muted sm:inline">
          {shortcutLabel}
        </kbd>
      </button>
    );
  }

  return (
    <section
      aria-label="Search overlay"
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 p-4 pt-16 sm:pt-20"
      onClick={() => setOpen(false)}
      onKeyDown={(e) => {
        if (e.key === "Escape") setOpen(false);
      }}
    >
      <dialog
        open
        aria-label="Search utility tools and guides"
        className="static m-0 w-full max-w-xl overflow-hidden rounded-lg border border-border-default bg-surface p-0 text-ink"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <Command label="Search utility tools and guides" className="flex flex-col">
          <div className="flex items-center gap-2 border-b border-border-default px-3">
            <Search size={16} strokeWidth={1.75} className="shrink-0 text-ink-muted" />
            <Command.Input
              autoFocus
              value={query}
              onValueChange={setQuery}
              placeholder="Search tools, keywords, or guides..."
              data-ph-no-capture
              className="ph-no-capture w-full bg-transparent py-3 text-sm text-ink outline-none placeholder:text-ink-muted"
            />
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close search"
              className="rounded-md p-1 text-ink-muted transition-colors hover:bg-subtle hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <X size={16} strokeWidth={1.75} />
            </button>
          </div>

          <Command.List className="max-h-80 overflow-y-auto p-2">
            <Command.Empty className="py-8 text-center text-sm text-ink-muted">
              No matching tools or guides found for &ldquo;{query}&rdquo;.
            </Command.Empty>

            {!query.trim() && quickTools.length > 0 && (
              <Command.Group
                heading="Pinned & Recent"
                className="mb-2 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-ink-muted"
              >
                {quickTools.map(({ tool, kind }) => (
                  <Command.Item
                    key={`quick-${tool.slug}`}
                    value={`quick ${tool.name} ${tool.category}`}
                    onSelect={() =>
                      navigate(
                        `/tools/${tool.slug}/`,
                        kind === "favorite" ? "pinned" : "recent",
                        tool.slug,
                      )
                    }
                    className="flex cursor-pointer items-center justify-between gap-3 rounded-md px-3 py-2 text-sm text-ink aria-selected:bg-subtle"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      {kind === "favorite" ? (
                        <Star
                          size={14}
                          strokeWidth={1.75}
                          className="shrink-0 fill-accent text-accent"
                        />
                      ) : (
                        <Clock size={14} strokeWidth={1.75} className="shrink-0 text-ink-muted" />
                      )}
                      <span className="truncate font-medium">{tool.name}</span>
                    </div>
                    <span className="shrink-0 rounded border border-border-default bg-subtle px-2 py-0.5 font-mono text-[11px] text-ink-muted">
                      {kind === "favorite" ? "Pinned" : "Recent"}
                    </span>
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            <Command.Group
              heading="Tools"
              className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-ink-muted"
            >
              {tools.map((tool) => (
                <Command.Item
                  key={tool.slug}
                  value={`${tool.name} ${tool.category} ${tool.tagline} ${(tool.keywords || []).join(" ")}`}
                  onSelect={() => navigate(`/tools/${tool.slug}/`, "tool", tool.slug)}
                  className="flex cursor-pointer items-center justify-between gap-3 rounded-md px-3 py-2 text-sm text-ink aria-selected:bg-subtle"
                >
                  <div className="flex min-w-0 items-start gap-2.5">
                    <Wrench size={15} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />
                    <div className="min-w-0">
                      <div className="truncate font-medium">{tool.name}</div>
                      <div className="truncate text-xs text-ink-muted">{tool.tagline}</div>
                    </div>
                  </div>
                  <span className="shrink-0 rounded bg-subtle px-2 py-0.5 font-mono text-[11px] capitalize text-ink-muted">
                    {tool.category}
                  </span>
                </Command.Item>
              ))}
            </Command.Group>

            {articles.length > 0 && (
              <Command.Group
                heading="Guides & Journey"
                className="mt-2 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-ink-muted"
              >
                {articles.map((article) => (
                  <Command.Item
                    key={article.url}
                    value={`${article.title} ${article.section} ${article.description}`}
                    onSelect={() =>
                      navigate(
                        article.url,
                        article.section === "Blog" ? "blog" : "journey",
                        article.url,
                      )
                    }
                    className="flex cursor-pointer items-center justify-between gap-3 rounded-md px-3 py-2 text-sm text-ink aria-selected:bg-subtle"
                  >
                    <div className="flex min-w-0 items-start gap-2.5">
                      <FileText
                        size={15}
                        strokeWidth={1.75}
                        className="mt-0.5 shrink-0 text-ink-muted"
                      />
                      <div className="min-w-0">
                        <div className="truncate font-medium">{article.title}</div>
                        <div className="truncate text-xs text-ink-muted">{article.description}</div>
                      </div>
                    </div>
                    <span className="shrink-0 rounded bg-subtle px-2 py-0.5 font-mono text-[11px] text-ink-muted">
                      {article.section}
                    </span>
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {pagefindHits.length > 0 && (
              <Command.Group
                heading="Full-Text Matches"
                className="mt-2 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-ink-muted"
              >
                {pagefindHits.map((hit) => (
                  <Command.Item
                    key={`pf-${hit.url}`}
                    value={`${query} ${hit.title} ${hit.excerpt}`}
                    onSelect={() => navigate(hit.url, "pagefind", hit.url)}
                    className="flex cursor-pointer items-center justify-between gap-3 rounded-md px-3 py-2 text-sm text-ink aria-selected:bg-subtle"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium">{hit.title}</div>
                      {hit.excerpt && (
                        <div className="truncate text-xs text-ink-muted">{hit.excerpt}</div>
                      )}
                    </div>
                    <ArrowRight size={14} strokeWidth={1.75} className="shrink-0 text-ink-muted" />
                  </Command.Item>
                ))}
              </Command.Group>
            )}
          </Command.List>

          <div className="flex items-center justify-between border-t border-border-default bg-subtle px-3 py-2 text-[11px] text-ink-muted">
            <div className="flex items-center gap-3">
              <span>
                <kbd className="rounded border border-border-default bg-surface px-1 py-0.5 font-mono">
                  ↑↓
                </kbd>{" "}
                Navigate
              </span>
              <span>
                <kbd className="rounded border border-border-default bg-surface px-1 py-0.5 font-mono">
                  ↵
                </kbd>{" "}
                Open
              </span>
              <span>
                <kbd className="rounded border border-border-default bg-surface px-1 py-0.5 font-mono">
                  Esc
                </kbd>{" "}
                Close
              </span>
            </div>
            <span className="font-mono tabular-nums">{tools.length} tools</span>
          </div>
        </Command>
      </dialog>
    </section>
  );
}
