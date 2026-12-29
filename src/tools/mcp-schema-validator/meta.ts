import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "mcp-schema-validator",
  name: "MCP Tool JSON Schema Validator",
  category: "ai",
  tagline:
    "Validate MCP tool definitions and JSON Schema inputSchema against the Model Context Protocol spec, with exact error paths, fixes, and sample arguments.",
  description:
    "Validate MCP tool definitions and JSON Schema inputSchema online. Catch required, additionalProperties, $ref, and naming errors that break Claude and Cursor.",
  keywords: [
    "validate mcp tool json schema online",
    "mcp tool schema validator",
    "mcp inputSchema validator",
    "json schema 2020-12 validator",
    "claude tool schema checker",
    "cursor mcp tool definition",
  ],
  relatedSlugs: ["json-schema-to-ts", "json-formatter", "prompt-bloat-checker", "json-to-openapi"],
  chainTargets: [{ slug: "json-formatter", label: "JSON Formatter" }],
  execution: "local",
  privacyNote:
    "Pasted MCP tool definitions and schemas are parsed and validated inside this browser tab; nothing is uploaded, and share links keep state in the URL hash that the browser never sends to a server.",
  howItWorks: [
    'Paste a single MCP tool definition, a tools/list array, a { "tools": [...] } response, or a bare inputSchema object. Load Example fills a complete read-only search_issues tool; JSON syntax errors report the exact line and column.',
    "The validator checks MCP tool fields (name limits used by Claude, Cursor, and OpenAI, description, inputSchema, outputSchema, annotations), then walks the JSON Schema Draft 2020-12 keywords: required keys against properties, additionalProperties, $ref pointers into $defs, regex patterns, constraint ranges, enum duplicates, and typo suggestions for unknown keywords.",
    "Review weighted errors, warnings, and suggestions with JSON paths and fixes, copy the generated sample arguments to test your handler, then copy the full JSON report or send it to the JSON Formatter.",
  ],
  faqs: [
    {
      question: "How do I check if my MCP tool schema is valid JSON Schema?",
      answer:
        'Paste the tool definition or just its inputSchema into this validator. It parses the JSON, requires inputSchema to be an object schema with "type": "object", checks every keyword against JSON Schema Draft 2020-12 (including required keys declared in properties, resolvable $ref pointers, valid regex patterns, and min/max ranges), and reports each problem with its exact JSON path and a fix.',
    },
    {
      question: "Why does the validator report errors for names over 64 characters or with dots?",
      answer:
        "MCP itself only requires a string name, but Anthropic's Messages API and OpenAI function calling accept tool names matching ^[a-zA-Z0-9_-]{1,64}$. Cursor and Claude clients forward your MCP tools to those APIs, so a name with dots, spaces, or more than 64 characters can fail before the model ever sees the tool. Lowercase snake_case is the common MCP convention, so the validator suggests it without blocking hyphens.",
    },
    {
      question: "Are missing descriptions and additionalProperties errors or warnings?",
      answer:
        "They are warnings because the schema still parses and registers. They hurt agent reliability: without a description the model has no signal for when to call the tool, and without additionalProperties: false invented arguments reach your handler silently. Errors are reserved for invalid JSON, broken schema structure, unresolved $ref pointers, invalid regex patterns, conflicting constraints, and field or type mistakes that clients reject.",
    },
    {
      question: "Does the validator support Draft-07 schemas and multiple tools at once?",
      answer:
        'Yes. It validates Draft 2020-12 rules by default and switches tuple handling when $schema points at Draft-07 or earlier, while flagging removed keywords such as dependencies and definitions. Paste an array of tools, a { "tools": [...] } list, or a JSON-RPC result object with result.tools to check a whole server; duplicate tool names are reported as errors and each tool gets its own score and sample arguments.',
    },
  ],
  datePublished: "2026-12-29",
  supportsEmbed: true,
};
