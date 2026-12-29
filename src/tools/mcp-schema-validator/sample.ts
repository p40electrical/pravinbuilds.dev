const SAMPLE_TOOL = {
  name: "search_issues",
  title: "Search Issues",
  description:
    "Search open issues in a repository by keyword, label, or assignee. Use when the user asks to find, list, or filter GitHub issues.",
  inputSchema: {
    type: "object",
    properties: {
      repository: {
        type: "string",
        description: "Repository in owner/name format, for example octo-org/roadmap.",
        pattern: "^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$",
        examples: ["octo-org/roadmap"],
      },
      query: {
        type: "string",
        description: "Keywords to match in issue titles and bodies.",
        minLength: 1,
        maxLength: 256,
        examples: ["flaky login test"],
      },
      labels: {
        type: "array",
        description: "Optional label names that must all be present.",
        items: { type: "string", minLength: 1 },
        maxItems: 10,
      },
      state: {
        type: "string",
        description: "Filter by issue state.",
        enum: ["open", "closed", "all"],
        default: "open",
      },
      limit: {
        type: "integer",
        description: "Maximum number of issues to return.",
        minimum: 1,
        maximum: 50,
        default: 10,
      },
    },
    required: ["repository", "query"],
    additionalProperties: false,
  },
  annotations: {
    title: "Search issues",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: true,
  },
};

export const SAMPLE_TOOL_DEFINITION: string = JSON.stringify(SAMPLE_TOOL, null, 2);
