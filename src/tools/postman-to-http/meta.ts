import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "postman-to-http",
  name: "Postman Collection to .http File Converter",
  category: "api",
  tagline:
    "Turn a Postman collection into runnable .http files for the VS Code REST Client — folders, auth, environments, and scripts included.",
  description:
    "Convert a Postman collection to VS Code REST Client .http files with folders, inherited auth, environments, and a porting report.",
  keywords: [
    "convert postman collection to vscode http file",
    "postman to http",
    "postman to rest client",
    "postman collection to .http converter",
    "migrate postman to vscode",
    "http-client.env.json generator",
  ],
  relatedSlugs: ["har-to-curl", "curl-to-javascript-fetch", "json-formatter"],
  execution: "local",
  privacyNote:
    "The collection, environment values, and any secrets inside them are converted inside this tab; nothing is uploaded or stored.",
  howItWorks: [
    "Export your collection from Postman (Collection → ⋯ → Export → Collection v2.1), then paste the JSON or drop the file. Optionally paste a Postman environment export for real variable values.",
    "The converter flattens folders into ### blocks, resolves inherited auth, rewrites path variables, and emits a request block per endpoint with its body in the right .http form.",
    "Copy the .http file plus the generated environment files, or download each tab, and open the file in VS Code with the REST Client extension installed.",
  ],
  faqs: [
    {
      question: "Which Postman formats can this convert to .http files?",
      answer:
        "Collection v2.1 and v2.0 exports, including collections wrapped by the Postman API in a top-level collection object. Collection v1 exports, Postman backups, and Postman Cloud sync files are not supported; re-export from Postman as Collection v2.1 first.",
    },
    {
      question: "Where do variables and secrets go in a .http file?",
      answer:
        "Non-secret variables become environment values in http-client.env.json and in a settings.json snippet for the VS Code REST Client, which reads environments from settings rather than env files. Anything that looks like a token, key, or password is written to http-client.private.env.json and referenced through $dotenv, so the .http file itself never contains a credential.",
    },
    {
      question: "Do Postman test scripts run in the VS Code REST Client?",
      answer:
        'No. REST Client has no assertion runtime, so pm.test blocks become # Postman test comments. The one script pattern that does translate is variable extraction: pm.environment.set("token", pm.response.json().token) becomes @token = {{requestName.response.body.$.token}}, which REST Client evaluates when you send the named request first.',
    },
    {
      question: "Why did a query parameter or header disappear from the output?",
      answer:
        "Unchecked rows in Postman are exported with disabled: true. Postman keeps them in url.raw anyway, which is why a naive converter sends them. This tool rebuilds the query string from the enabled rows only, drops disabled headers, and lists every dropped parameter in the conversion report.",
    },
    {
      question: "Can a Postman form-data upload be converted automatically?",
      answer:
        "The multipart body, boundary, and field names are generated, but the file itself cannot be embedded. File parts become a < ./filename.png reference, and the report lists each one so you can copy the real file next to the .http file.",
    },
  ],
  datePublished: "2026-12-08",
  supportsEmbed: true,
};
