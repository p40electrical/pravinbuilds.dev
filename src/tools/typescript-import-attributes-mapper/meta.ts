import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "typescript-import-attributes-mapper",
  name: "TypeScript Import Attributes Generator",
  category: "frontend",
  tagline:
    "Generate TypeScript 7.1 ambient import-attribute .d.ts declarations, tsconfig contentMappers, and tsc --runExternalCode commands with Browser, Vue, and Wasm presets.",
  description:
    "Generate TypeScript 7.1 import-attribute .d.ts declarations for css, text, and bytes, tsconfig contentMappers, and tsc --runExternalCode commands safely.",
  keywords: [
    "typescript 7.1 declare module with import attributes",
    "typescript contentMappers tsconfig generator",
    "tsc --runExternalCode",
    "declare module with type css text bytes",
    "ambient module declaration import attributes",
    "vue content mapper tsconfig",
    "wasm source phase imports typescript",
    "typescript import attributes d.ts generator",
  ],
  relatedSlugs: ["json-schema-to-ts", "json-to-zod", "web-install-snippet-gen"],
  execution: "local",
  privacyNote:
    "Presets, declaration choices, and content mapper lines are processed in this browser tab; nothing is uploaded, and share links keep only the generator settings in the URL hash.",
  howItWorks: [
    "Pick the Browser, Vue, or Wasm preset, then toggle the import-attribute declarations (css, text, bytes), source-phase imports, DOM lib, module, and target settings to match your runtime.",
    "Edit the content mapper list, one mapper per line as package [extensions...] [options JSON], or add a known mapper such as Vue, Astro, Svelte, MDX, CSS Modules, or Ember. Parse errors report the exact line and column, including JSON option mistakes.",
    "The generator emits a global .d.ts file with no top-level imports, a tsconfig.json with top-level contentMappers and the right lib entries, and tsc commands that add --runExternalCode only when mappers exist.",
    "Review the checks for library-package rules, CSS Modules behavior, mapper process security, pre-1.0 packages, and Wasm requirements, then copy each section or share the settings through a secret-free URL hash.",
  ],
  faqs: [
    {
      question:
        "Should a library package publish declare module with import attributes declarations?",
      answer:
        "No. TypeScript 7.1 does not ship these declarations in lib.*.d.ts files, and the TypeScript team recommends that libraries do not include them in published packages. End-user projects should declare them so each project's global scope matches its runtime, such as lib.dom.d.ts for browsers or @types/node for servers, and so future built-in declarations do not conflict.",
    },
    {
      question:
        "Why does an import without with { type: ... } fail after adding an import-attribute declaration?",
      answer:
        'A wildcard declaration such as declare module "*" with { type: "text" } matches only imports that carry that attribute. A plain import from "./README.md" then has no matching declaration and fails with TS2307, which is how the declarations catch missing attributes. An older declare module "*.md" declaration still matches every .md import and hides that mistake, so avoid keeping both for the same files.',
    },
    {
      question: "When do I need tsc --runExternalCode?",
      answer:
        "Only when tsconfig.json registers content mappers. Without the flag, tsc ignores contentMappers and imports of mapped files fail with TS2307. Content mappers are child processes that TypeScript spawns, so review the packages first, pin their versions, and do not add the flag to CI jobs that type-check pull requests you do not control. With no content mappers, plain tsc --noEmit is enough.",
    },
    {
      question: "Does a type: css import attribute conflict with CSS Modules?",
      answer:
        'No, it overrides CSS Modules for that import. Bundlers treat a plain .css import as CSS Modules by default, but with { type: "css" } asks for a CSSStyleSheet instead. Register css-modules-content-mapper for .module.css files and keep declare module "*" with { type: "css" } for attribute imports. The wildcard declaration does not apply to .css imports that lack the attribute.',
    },
    {
      question: "Why does a Wasm source-phase import need esnext in lib?",
      answer:
        'Source-phase imports (import source x from "./x.wasm") rely on the global type AbstractModuleSource, which is declared in lib.esnext.d.ts and is not part of es2026. Use module esnext, nodenext, or preserve and add esnext to lib or set target to esnext; otherwise tsc reports TS2318. This generator adds esnext.modulesource when the target is not esnext. No ambient declaration for *.wasm is needed, and TypeScript does not check that the file exists on disk.',
    },
    {
      question: "Does the generator upload my tsconfig or content mapper list?",
      answer:
        "No. Presets, declarations, content mapper lines, and the generated files are processed locally in this browser tab. The Share button writes only the generator settings into the URL hash, and no input is sent to a server.",
    },
  ],
  datePublished: "2026-12-19",
  supportsEmbed: true,
};
