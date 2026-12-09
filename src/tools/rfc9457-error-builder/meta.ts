import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "rfc9457-error-builder",
  name: "RFC 9457 Problem Details JSON Builder",
  category: "api",
  tagline:
    "Build a standards-compliant application/problem+json error body with extension members and field-level validation errors.",
  description:
    "Build a valid RFC 9457 problem details JSON object with status, type URI, extension members, and field-level validation errors, then copy the HTTP response.",
  keywords: [
    "rfc 9457 problem details json generator",
    "rfc 7807 problem details builder",
    "application/problem+json example",
    "rfc 9457 validation errors example",
    "problem details extension members",
    "rest api error response builder",
  ],
  relatedSlugs: ["json-formatter", "json-to-openapi", "cors-preflight-tester"],
  chainTargets: [{ slug: "json-formatter", label: "JSON Formatter" }],
  execution: "local",
  privacyNote:
    "Every field, extension value, and validation row is assembled in this tab; nothing is uploaded, and the generated body stays on your device.",
  howItWorks: [
    "Pick a preset or type the status, type URI, title, detail, and instance. Leave type empty to use the about:blank default that RFC 9457 assigns when the member is absent.",
    "Add extension members with an explicit JSON type, and turn on the validation error array to describe each failed field with a JSON Pointer. The builder checks reserved names, duplicate keys, pointer format, and value types as you type.",
    "Read the issue list for anything that would make a consumer ignore a member, then copy the JSON body or the full HTTP response with the application/problem+json content type.",
  ],
  faqs: [
    {
      question: "What is the difference between RFC 7807 and RFC 9457?",
      answer:
        "RFC 9457 obsoletes RFC 7807 and keeps the same JSON members: type, title, status, detail, and instance. The changes are clarifications rather than a new format. RFC 9457 spells out that a member with the wrong JSON type must be ignored, recommends absolute URIs for type and instance, sets the about:blank default, and registers problem types with IANA. A body that was valid under RFC 7807 stays valid.",
    },
    {
      question: "Should the status code be in the body or only on the response line?",
      answer:
        "Both. The status member is advisory: RFC 9457 says generators must use the same code on the actual HTTP response, because proxies, load balancers, and HTTP clients read only the response line. The member helps when a body is stored in a log or queue without its headers. A mismatch between the two is a bug, not a feature.",
    },
    {
      question: "Why does my validation error body use an errors array?",
      answer:
        "RFC 9457 does not standardize an errors member. Section 4.2 uses one as an example of a problem type defining its own extension: an array of objects with a detail string and a pointer to the failing location. You can use that shape, but document it in your type URI and keep the item fields consistent, because clients must be written to read your definition.",
    },
    {
      question: "Can I add any custom member to a problem details object?",
      answer:
        "Yes, as long as the name does not collide with type, title, status, detail, or instance. RFC 9457 recommends names that start with a letter, contain only letters, digits, and underscores, and are at least three characters long, because the XML form of the same data needs XML-safe names. This builder flags reserved names as errors and non-conforming names as warnings.",
    },
    {
      question: "When should I use about:blank instead of a custom type URI?",
      answer:
        "Use about:blank when the HTTP status code is the whole story, such as a plain 404, and set the title to the status reason phrase. Use a custom type URI when a client must branch on a specific condition, like a version conflict or an expired token, because the code alone cannot separate those cases.",
    },
  ],
  datePublished: "2026-12-09",
  supportsEmbed: true,
};
