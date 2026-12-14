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

  lines.push("## MCP and API Access");
  lines.push("");
  lines.push(
    "- Local stdio MCP: run `pnpm mcp:stdio` from the source repository. It serves the tools whose adapters allow local execution and keeps input on your machine. The package is not published to npm yet.",
  );

  const mcpServer = import.meta.env.PUBLIC_MCP_SERVER_URL?.replace(/\/$/, "");
  const mcpApi = import.meta.env.PUBLIC_MCP_API_URL?.replace(/\/$/, "");

  if (mcpServer && mcpApi) {
    lines.push(
      `- Remote MCP (stateless Streamable HTTP): ${mcpServer}/mcp — JSON-RPC 2.0 \`initialize\`, \`tools/list\`, and \`tools/call\`.`,
    );
    lines.push(`- OpenAPI 3.1: ${mcpApi}/openapi.json — one POST operation per remote tool.`);
    lines.push(`- REST: POST ${mcpApi}/v1/<tool-slug> with the tool arguments as a JSON object.`);
    lines.push(
      "- Only adapters with `remote-and-stdio` or `server-assisted` exposure are reachable remotely. `stdio-only` tools never leave the local machine.",
    );
  }

  lines.push("");

  return new Response(lines.join("\n"), {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
};
