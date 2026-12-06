export interface ToolFaq {
  question: string;
  answer: string;
}

export type ToolExecution = "local" | "server-assisted";

export interface ToolMeta {
  slug: string;
  name: string;
  category: string;
  tagline: string;
  description: string;
  keywords: string[];
  relatedSlugs: string[];
  chainTargets?: { slug: string; label: string }[];
  /** Where user input is processed. */
  execution: ToolExecution;
  /** One truthful sentence about what happens to user input for THIS tool. */
  privacyNote: string;
  howItWorks: string[];
  faqs: ToolFaq[];
  datePublished: string;
  supportsEmbed?: boolean;
}

const metaModules = import.meta.glob<{ meta: ToolMeta }>("../tools/*/meta.ts", {
  eager: true,
});

export const ALL_TOOLS: ToolMeta[] = Object.values(metaModules)
  .map((mod) => mod.meta)
  .sort((a, b) => b.datePublished.localeCompare(a.datePublished));

export function getToolBySlug(slug: string): ToolMeta | undefined {
  return ALL_TOOLS.find((t) => t.slug === slug);
}

export function getRelatedTools(tool: ToolMeta): ToolMeta[] {
  return tool.relatedSlugs
    .map((slug) => getToolBySlug(slug))
    .filter((item): item is ToolMeta => Boolean(item));
}

export function getCategories(): string[] {
  return [...new Set(ALL_TOOLS.map((t) => t.category))].sort();
}

export function getToolsByCategory(category: string): ToolMeta[] {
  return ALL_TOOLS.filter((t) => t.category === category);
}
