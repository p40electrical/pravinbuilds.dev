import { ALL_TOOLS, getCategories } from "@/lib/tools-loader";
import type { APIRoute } from "astro";

export const GET: APIRoute = ({ site }) => {
  const base = (site?.toString() || "https://pravinbuilds.dev").replace(/\/$/, "");
  const lines = [
    "# pravinbuilds.dev — Utility Tools Directory",
    "",
    "> Each tool lists where it processes input: `local` runs entirely in the browser tab, `server-assisted` sends input to a server to do its job.",
    "",
  ];

  for (const cat of getCategories()) {
    lines.push(`## ${cat.toUpperCase()} Tools`);
    for (const tool of ALL_TOOLS.filter((t) => t.category === cat)) {
      lines.push(
        `- [${tool.name}](${base}/tools/${tool.slug}/) (${tool.execution}): ${tool.description}`,
      );
    }
    lines.push("");
  }

  return new Response(lines.join("\n"), {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
};
