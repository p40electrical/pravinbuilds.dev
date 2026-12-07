import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "json-to-openapi",
  name: "JSON to OpenAPI 3.1 Schema Generator",
  category: "api",
  tagline:
    "Infer an OpenAPI 3.1 document from captured JSON responses — merge several samples, keep 3.1 type arrays for nulls, and copy YAML or JSON.",
  description:
    "Generate an OpenAPI 3.1 spec from sample JSON responses. Infers nested schemas, required fields, formats, and enums across multiple samples in your browser.",
  keywords: [
    "json to openapi",
    "generate openapi from json",
    "json to openapi 3.1 yaml",
    "openapi schema generator",
    "infer json schema from response",
  ],
  relatedSlugs: ["json-formatter", "curl-to-javascript-fetch"],
  execution: "local",
  privacyNote:
    "Sample payloads are parsed and converted inside this tab with plain JavaScript; no request body, header, or schema is uploaded.",
  howItWorks: [
    "Paste one JSON response body, or paste several captured responses one per line, then click Generate Spec. Load Example fills the box with three merged captures so you can see the output first.",
    "Choosing a method, path, status code, and title places the inferred schema under paths in a valid OpenAPI 3.1 document.",
    "Review the nullable type arrays and inferred enums, then copy the YAML or JSON, download it, or share the exact state through a compressed URL hash.",
  ],
  faqs: [
    {
      question: "How does the generator represent null values in OpenAPI 3.1?",
      answer:
        'OpenAPI 3.1 uses JSON Schema 2020-12, so a nullable field becomes a type array such as type: [string, "null"] instead of the 3.0 nullable: true keyword. When a sample sends null for a field, the generator adds the null type rather than guessing a string.',
    },
    {
      question: "What happens when I paste more than one JSON response?",
      answer:
        "Each line is parsed as a separate sample and the schemas are merged. A property appears in required only when every sample carried it, arrays merge their items, and a string field that repeats a small set of values across samples is emitted as an enum.",
    },
    {
      question: "Why is a field missing from the required array?",
      answer:
        "Required means the field appeared in every sample you pasted. If one capture omits email, email stays optional so the spec does not reject valid responses. Add a sample that always includes it, or edit the generated YAML before committing.",
    },
    {
      question: "Can I generate a schema from a top-level JSON array?",
      answer:
        "Yes. A top-level array becomes type: array and its items combine every element in the sample, so a list endpoint that returns objects with different optional fields still produces one item schema. An empty array produces items: {} because there is nothing to infer.",
    },
    {
      question: "Is the inference always correct?",
      answer:
        "No. Sample inference describes what you sent, not the contract. Formats, enums, and required fields come from observed values, so review the output and add descriptions, security schemes, and error responses by hand before publishing the spec.",
    },
  ],
  datePublished: "2026-12-07",
  supportsEmbed: true,
};
