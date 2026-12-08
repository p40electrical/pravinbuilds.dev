import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "graphql-query-inspector",
  name: "GraphQL Query & Variables Inspector",
  category: "api",
  tagline:
    "Pretty-print minified GraphQL queries, decode request bodies, and check every variable against its declared type.",
  description:
    "Format and inspect GraphQL queries with an AST viewer, HTTP request decoder, and variable binding checks. Parsing runs in your browser tab.",
  keywords: [
    "format and inspect graphql query variables online",
    "graphql query formatter",
    "graphql ast viewer",
    "pretty print graphql query",
    "graphql variable type checker",
    "decode graphql request body",
  ],
  relatedSlugs: ["json-formatter", "har-to-curl", "curl-to-javascript-fetch"],
  chainTargets: [{ slug: "json-formatter", label: "JSON Formatter" }],
  execution: "local",
  privacyNote:
    "Your GraphQL query, operation variables, and pasted request body stay in this browser tab; parsing, formatting, and checks run locally and nothing is uploaded.",
  howItWorks: [
    "Paste a minified query, a GraphQL-over-HTTP JSON body, or a URL-encoded GET request. Load Example shows the request decoder with a query, two fragments, and three bound variables.",
    "Read the formatted document, switch to the AST tab for line and column locations, and confirm the variables extracted from the request body.",
    "Check the binding table for missing required values, scalar and list mismatches, unused or undeclared variables, then copy the formatted query or AST JSON.",
  ],
  faqs: [
    {
      question: "Can this tool decode a GraphQL request body from Chrome DevTools?",
      answer:
        "Yes. Paste the JSON body with query, variables, and operationName from the Network panel, a URL-encoded GET query string, or a JSON string containing a query. The inspector extracts the variables and operation name; persisted-query payloads that only contain a hash still need the original query text.",
    },
    {
      question: "Does it upload my GraphQL query or operation variables?",
      answer:
        "No. Parsing, formatting, AST generation, and variable checks run inside this browser tab. The query, variables, and any pasted request body never leave the page.",
    },
    {
      question: "How does the variable checker handle custom scalars and input types?",
      answer:
        "Built-in scalars (Int, Float, String, Boolean, ID), nullable types, non-null types, and lists are checked against the variables JSON. Custom scalars, enums, and input objects need schema introspection, so they are marked as needing a schema instead of being guessed at.",
    },
    {
      question: "Why does the inspector flag unused variables or fragments?",
      answer:
        "The GraphQL validation rules NoUnusedVariables and NoUnusedFragments reject declared variables that are never used and fragments that no operation spreads. Cleaning them up keeps requests smaller and avoids validation errors from spec-compliant servers.",
    },
  ],
  datePublished: "2026-12-08",
  supportsEmbed: true,
};
