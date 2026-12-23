import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "bun-compile-aot-readiness-cli",
  name: "Bun 1.5 bun compile AOT Readiness CLI",
  category: "developer",
  tagline:
    "Scan JS/TS repo files for Bun 1.5 bun compile AOT blockers and build the exact command with --asset, --trim, --aot-allow-code-from-disk, and --explain.",
  description:
    "Scan JS/TS repo files for Bun 1.5 bun compile AOT blockers: loader hooks, .env/bunfig reliance, dynamic imports, reads, untyped JSON.parse.",
  keywords: [
    "bun 1.5 bun compile aot readiness checker flags",
    "bun compile blockers opentelemetry loader hooks",
    "bun compile --aot-allow-code-from-disk",
    "bun compile --asset --trim --explain",
    "bun compile dynamic import not found",
    "bun compile .env bunfig.toml not loaded",
    "bun compile json.parse slow",
    "bun 1.5 aot warmed jit throughput",
  ],
  relatedSlugs: ["terraform-lockfile-verifier", "json-formatter", "ci-log-exfil-auditor"],
  chainTargets: [{ slug: "json-formatter", label: "Format JSON report" }],
  execution: "local",
  privacyNote:
    "Pasted repo files and build options are scanned in this browser tab to build the command and scanner script; nothing is uploaded, and share links keep state in the URL hash only.",
  howItWorks: [
    "Paste your JS/TS files, package.json, tsconfig.json, bunfig.toml, and .env with header lines like --- file: src/index.ts ---, or paste one file with no headers.",
    "Set the entry point, outfile, and target platform. The scanner flags OpenTelemetry auto-instrumentation, module loader hooks, dynamic imports, unembedded Bun.file and fs reads, untyped JSON.parse, built-in patching, and config files that compiled executables ignore.",
    "Copy the recommended bun compile command, the AOT command with --asset, --trim, --aot-allow-code-from-disk, and --explain flags, the --no-aot comparison command, the bun check --aot --explain preflight, or the zero-dependency bash scanner script.",
  ],
  faqs: [
    {
      question: "Why does OpenTelemetry auto-instrumentation not work in a bun compile executable?",
      answer:
        "bun compile resolves every static import, require() of a constant path, and Worker ahead of time, so hooks into the module loader never see your files or packages. Tracers that patch modules as they load, including OpenTelemetry's auto-instrumentation, instrument nothing. Remove the auto-instrumentation startup, or build with --no-aot. The --aot-allow-code-from-disk flag does not fix this because it only affects code loaded from disk at runtime.",
    },
    {
      question: "Why does my compiled executable ignore .env and bunfig.toml?",
      answer:
        "bun compile builds for production by default. A compiled executable does not read .env or bunfig.toml from the folder it runs in unless you build with --compile-autoload-dotenv and --compile-autoload-bunfig. To read .env.production, also set NODE_ENV=production when you run the executable. preload in bunfig.toml is not run in an AOT executable: import that file from your entry point instead, or build with --compile-autoload-bunfig and --compile-inspector.",
    },
    {
      question: "When do I need --asset or --aot-allow-code-from-disk?",
      answer:
        "Files read with node:fs or Bun.file() are not included in the executable, so the read fails with ENOENT; embed each literal path with --asset and resolve it from import.meta.dirname or import.meta.url, or ship it next to the executable and read it from process.execPath. A computed import(), require(), or Worker path only includes files the build can match; keep a literal folder prefix and extension, pass each file as another entry point, or add --aot-allow-code-from-disk, which loads code from disk interpreted and makes the executable larger and slower.",
    },
    {
      question: "Should I ship AOT or stick with Bun's JIT for my program?",
      answer:
        "bun compile wins on cold start, memory, and startup CPU, which suits CLIs, serverless functions, and many short-lived processes. In Bun's benchmarks a compiled Express server starts in 22 ms vs 78 ms and peaks at 53 MiB vs 88 MiB, but after warm-up it is 11% slower (Fastify 20%). Untyped JavaScript, eval, new Function, and libraries that generate hot code (zod 4, ajv, fast-json-stringify, Elysia) suffer most in an AOT executable. Build both with bun compile and bun compile --no-aot and load-test them before choosing.",
    },
    {
      question: "Does the tool send my source code or env file anywhere?",
      answer:
        "No. Files, config, and options are parsed in this browser tab and are never uploaded. The tool does not run bun or read your disk; you paste what it should scan. Share links store input and options in the URL hash, which browsers do not send to servers, though anyone with the link can read them.",
    },
  ],
  datePublished: "2026-12-23",
  supportsEmbed: true,
};
