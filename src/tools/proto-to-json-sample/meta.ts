import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "proto-to-json-sample",
  name: "Protobuf .proto to Sample JSON Generator",
  category: "data",
  tagline:
    "Convert .proto schemas into canonical Proto3 JSON payloads and grpcurl commands with int64 strings, Well-Known Types, oneof handling, and Line/Col errors.",
  description:
    "Generate canonical Proto3 sample JSON and grpcurl payloads from .proto files with int64 strings, Well-Known Types, and Line/Col errors in your browser.",
  keywords: [
    "generate sample json from protobuf proto file",
    "proto to json example",
    "protobuf to json converter",
    "proto3 json mapping",
    "grpcurl sample json generator",
    "protobuf testing payload generator",
  ],
  relatedSlugs: ["json-formatter", "json-schema-to-ts", "json-to-openapi"],
  chainTargets: [{ slug: "json-formatter", label: "JSON Formatter" }],
  execution: "local",
  privacyNote:
    "Your .proto schemas and uploaded files are parsed and converted locally inside this browser tab; nothing is uploaded or stored.",
  howItWorks: [
    "Paste a Proto3 or Proto2 .proto definition, upload a local .proto file, or click Load Example to inspect messages, enums, Well-Known Types, and a gRPC service.",
    "Pick a target message or RPC method and configure canonical ProtoJSON rules—lowerCamelCase vs. proto field names, quoted int64 strings, enum names, and oneof branch selection.",
    "Copy the generated JSON payload or ready-to-run grpcurl command, save a .json file, chain into JSON Formatter, or share the exact workspace via a URL hash.",
  ],
  faqs: [
    {
      question: "Why does Proto3 JSON encode int64, uint64, and sint64 fields as strings?",
      answer:
        "JSON parsers in JavaScript and many browsers store all numbers as IEEE-754 64-bit floats, which lose integer precision above 2^53 - 1 (9,007,199,254,740,991). The canonical Proto3 JSON specification encodes 64-bit integers as quoted decimal strings so large IDs and timestamps survive round-trips intact.",
    },
    {
      question: "How are Well-Known Types like google.protobuf.Timestamp and Duration formatted?",
      answer:
        "Canonical ProtoJSON maps google.protobuf.Timestamp to an RFC 3339 UTC string (such as 2026-12-12T10:30:00Z), Duration to a decimal seconds string with an 's' suffix (3.500s), FieldMask to comma-separated camelCase paths, and wrapper types like Int64Value or StringValue to their unwrapped JSON primitives.",
    },
    {
      question: "How should oneof fields be represented in a valid gRPC test payload?",
      answer:
        "A Protobuf oneof group allows at most one member field to be set per message. By default this generator emits only the first branch so your payload unmarshals cleanly in grpcurl or Postman; you can switch to Show all branches when inspecting every possible field shape.",
    },
    {
      question: "Does this .proto to JSON generator send my internal service schemas to a server?",
      answer:
        "No. Lexical tokenization, message parsing, and Web Worker execution for large .proto files run entirely inside your browser tab. URL sharing stores compressed schema state in the #s= URL fragment, which browsers never send over HTTP.",
    },
  ],
  datePublished: "2026-12-12",
  supportsEmbed: true,
};
