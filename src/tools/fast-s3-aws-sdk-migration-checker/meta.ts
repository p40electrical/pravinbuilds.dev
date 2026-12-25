import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "fast-s3-aws-sdk-migration-checker",
  name: "fast-s3 AWS SDK Migration Checker",
  category: "developer",
  tagline:
    "Audit Node >=22.19 and ESM readiness, middlewareStack usage, and aws-chunked checksum traps, then preview S3Client rewrites for @platformatic/fast-s3.",
  description:
    "Audit a repo for @platformatic/fast-s3 migration: check Node >=22.19 and ESM readiness, middlewareStack use, aws-chunked 4xx traps, and diff S3Client calls.",
  keywords: [
    "platformatic fast-s3 migrate from aws-sdk client-s3 checker",
    "platformatic fast-s3 aws-chunked middlewareStack migration gotchas",
    "@platformatic/fast-s3 migration checker",
    "aws-sdk client-s3 to fast-s3",
    "fast-s3 requestChecksumCalculation WHEN_REQUIRED",
    "fast-s3 middlewareStack not supported",
    "fast-s3 node 22.19 esm only",
    "s3 client cpu 125us to 15us",
  ],
  relatedSlugs: [
    "cloudformation-stack-alias-validator",
    "ci-log-exfil-auditor",
    "terraform-lockfile-verifier",
    "json-formatter",
  ],
  execution: "local",
  privacyNote:
    "Your pasted repository files are parsed and audited inside this tab; nothing is uploaded, and share links keep the inputs in the URL hash only.",
  howItWorks: [
    "Paste your repository bundle: package.json, tsconfig.json, .nvmrc or Dockerfile, CI workflow, and the source files that create the S3Client. Separate files with a line like === package.json ===.",
    "Optionally enter the Node version your runtime uses. The auditor checks Node >=22.19, ESM readiness, middlewareStack, @aws-sdk/lib-storage and presigner usage, aws-chunked checksum traps on S3-compatible endpoints, and stream-bodied uploads with file and line numbers.",
    "Review the audit report, the S3Client diff tab with rewritten imports, direct method calls, and WHEN_REQUIRED checksum guards, and the migration checklist.",
  ],
  faqs: [
    {
      question: "Why does @platformatic/fast-s3 fail on Node 22.0 or from require()?",
      answer:
        '@platformatic/fast-s3 requires Node.js 22.19 or later and ships as ESM only, so a package that still runs on Node 20 or Node 22.0-22.18 fails at startup, and CommonJS require() fails or needs the synchronous ESM path that top-level await breaks. Set engines.node, .nvmrc, Dockerfile base images, and CI setup-node to 22.19.0 or newer. Add "type": "module" to package.json, compile with tsconfig module NodeNext, Node16, ESNext, or Preserve, and replace require() with import() or dynamic await import() from CommonJS.',
    },
    {
      question: "Which middlewareStack patterns break when moving from @aws-sdk/client-s3?",
      answer:
        "middlewareStack is an AWS SDK v3-only API. fast-s3 has no middlewareStack.add, addRelativeTo, remove, or use, and @aws-sdk/middleware-* packages have no counterpart, so client.middlewareStack.add(...) throws or is silently absent depending on your code path. Rebuild that logic with fast-s3's onRequest and onResponse hooks for per-request headers, logging, or metrics. For transport changes such as proxies, keep-alive, or custom agents, pass an undici dispatcher to S3Client instead of requestHandler.",
    },
    {
      question:
        "Why do S3-compatible uploads return 4xx after switching, and does requestChecksumCalculation WHEN_REQUIRED fix it?",
      answer:
        "Some S3-compatible services cannot decode aws-chunked request bodies produced by flexible checksums, so PutObject and multipart uploads fail with 4xx responses. Setting requestChecksumCalculation: 'WHEN_REQUIRED' and responseChecksumValidation: 'WHEN_REQUIRED' on every S3Client that talks to MinIO, Cloudflare R2, Ceph, or another compatible endpoint stops checksums where they are not required and avoids the chunked body. 'WHEN_SUPPORTED' still sends checksums where the service reports support, so the trap remains; this checker flags both cases on the S3Client line.",
    },
    {
      question: "What else changes for streams, response bodies, and checksums in fast-s3?",
      answer:
        "fast-s3 does not retry stream-bodied requests because a stream cannot be replayed, so use a Buffer or Blob, or client.upload(), where retries matter, and pass ContentLength for streams in putObject() unless the body comes from createReadStream(). Response bodies are Node readable streams: consume them with Body.text() or Body.bytes(), or destroy them, so the connection can be reused. fast-s3 does not send Expect: 100-continue, does not verify range checksums except for a whole part requested with PartNumber, and XXHASH algorithms need a supplied implementation.",
    },
    {
      question: "Does this checker upload my repository files or call AWS?",
      answer:
        "No. Bundle parsing, audits, the S3Client diff, and the checklist are generated in this browser tab. The tool does not contact AWS, S3, npm, or any server, and does not read files from disk. Share links compress the pasted bundle into the URL hash only, so treat a shared link like a shared snippet and keep secrets out of the input.",
    },
  ],
  datePublished: "2026-12-25",
  supportsEmbed: true,
};
