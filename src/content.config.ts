import { defineCollection, z } from "astro:content";
import { glob } from "astro/loaders";
import { AUTHOR_IDS, type AuthorId } from "./lib/authors";

const AUTHOR_ID_VALUES = [...AUTHOR_IDS] as [AuthorId, ...AuthorId[]];

const blog = defineCollection({
  loader: glob({ pattern: "**/*.{md,mdx}", base: "./src/content/blog" }),
  schema: z.object({
    title: z.string(),
    description: z.string().max(160),
    pubDate: z.coerce.date(),
    updatedDate: z.coerce.date().optional(),
    author: z.enum(AUTHOR_ID_VALUES),
    relatedTools: z.array(z.string()).default([]),
    tags: z.array(z.string()).default([]),
    howToSteps: z.array(z.string()).default([]),
    faqs: z.array(z.object({ question: z.string(), answer: z.string() })).default([]),
  }),
});

const journey = defineCollection({
  loader: glob({ pattern: "**/*.{md,mdx}", base: "./src/content/journey" }),
  schema: z.object({
    title: z.string(),
    description: z.string().max(160),
    pubDate: z.coerce.date(),
    updatedDate: z.coerce.date().optional(),
    author: z.enum(AUTHOR_ID_VALUES).optional(),
    toolNumber: z.number().int().positive().optional(),
    relatedTools: z.array(z.string()).default([]),
  }),
});

export const collections = { blog, journey };
