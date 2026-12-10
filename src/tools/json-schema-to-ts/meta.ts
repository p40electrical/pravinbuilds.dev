import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "json-schema-to-ts",
  name: "JSON Schema to TypeScript Interface Generator",
  category: "developer",
  tagline:
    "Convert Draft-07 and Draft 2020-12 JSON Schemas into strict TypeScript interfaces with $ref resolution, discriminated unions, tuples, and JSDoc comments.",
  description:
    "Convert Draft-07 and 2020-12 JSON Schema files into TypeScript interfaces with $defs, oneOf unions, prefixItems tuples, and Line/Col errors in your browser.",
  keywords: [
    "json schema to typescript interface generator",
    "convert json schema to typescript",
    "json schema 2020-12 to ts",
    "json schema oneof discriminated union typescript",
    "json schema $defs $ref typescript",
    "api contract typescript generator",
  ],
  relatedSlugs: ["json-to-zod", "json-to-openapi", "json-formatter"],
  chainTargets: [],
  execution: "local",
  privacyNote:
    "JSON Schema documents and uploaded .json files are parsed and compiled inside this browser tab; nothing is uploaded or stored.",
  howItWorks: [
    "Paste a Draft-07 or Draft 2020-12 JSON Schema, open a local .json file, or click Load Example to inspect a contract with $defs, oneOf, allOf, and prefixItems.",
    "Configure declaration style (interface or type), allOf handling (merge properties or intersect), readonly behavior, JSDoc emission, and unknown fallback type.",
    "Copy the generated TypeScript definitions, download a .ts file, or share the exact schema and options via a compressed URL hash.",
  ],
  faqs: [
    {
      question: "How does the converter hoist $defs, definitions, and recursive $ref pointers?",
      answer:
        "Entries in $defs (Draft 2019-09 / 2020-12) and definitions (Draft-04 / Draft-07) are emitted as top-level exported TypeScript declarations, and matching local JSON Pointers such as #/$defs/LineItem or #/definitions/BaseMeta resolve to those named types—even when a schema references itself recursively.",
    },
    {
      question: "How are oneOf, anyOf, and allOf mapped to TypeScript types?",
      answer:
        "oneOf and anyOf compile to deduplicated TypeScript union types (A | B), preserving const or enum discriminator fields cleanly. For allOf, Merge mode flattens object properties and required keys into a single interface, while Intersection mode emits A & B.",
    },
    {
      question: "Does it support JSON Schema Draft 2020-12 prefixItems tuples and nullable fields?",
      answer:
        'Yes. Both Draft 2020-12 prefixItems (with optional trailing items schema) and Draft-07 tuple items arrays compile to exact TypeScript tuples such as [number, number, ...string[]]. Nullable fields using type: ["string", "null"] or OpenAPI nullable: true emit string | null.',
    },
    {
      question:
        "Does this JSON Schema to TypeScript converter upload my API contracts to a server?",
      answer:
        "No. JSON parsing, pointer resolution, TypeScript code generation, and Web Worker execution for large schemas run inside your browser tab. URL sharing stores compressed state in the #s= fragment, which browsers do not send over HTTP.",
    },
  ],
  datePublished: "2026-12-10",
  supportsEmbed: true,
};
