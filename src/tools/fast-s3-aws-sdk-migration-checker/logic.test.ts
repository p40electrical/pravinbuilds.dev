import { describe, expect, it } from "vitest";
import {
  auditFastS3Migration,
  evaluateNodePin,
  evaluateNodeRange,
  MAX_BUNDLE_CHARS,
  SAMPLE_BUNDLE,
} from "./logic";

function expectOk(result: ReturnType<typeof auditFastS3Migration>) {
  if (!result.ok) throw new Error(result.error);
  return result;
}

function codes(result: ReturnType<typeof auditFastS3Migration>): string[] {
  return expectOk(result).findings.map((finding) => finding.code);
}

const READY_BUNDLE = `=== package.json ===
{
  "name": "media-gateway",
  "type": "module",
  "engines": {
    "node": ">=22.19.0"
  },
  "dependencies": {
    "@platformatic/fast-s3": "^1.0.0"
  }
}
=== tsconfig.json ===
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "strict": true
  }
}
=== .nvmrc ===
22.19.0
=== .github/workflows/ci.yml ===
name: ci
jobs:
  test:
    steps:
      - uses: actions/setup-node@v4
        with:
          node-version: 22.19.0
=== src/s3.ts ===
import { S3Client } from "@platformatic/fast-s3";

export const s3 = new S3Client({ region: "us-east-1" });

export function readObject(key: string) {
  return s3.getObject({ Bucket: "uploads", Key: key });
}
`;

describe("fast-s3-aws-sdk-migration-checker logic", () => {
  it("flags the sample migration: Node, ESM, middlewareStack, checksum trap, and stream bodies", () => {
    const result = expectOk(auditFastS3Migration({ repoBundle: SAMPLE_BUNDLE }));
    const found = new Set(result.findings.map((finding) => finding.code));
    expect(result.stats.blocked).toBe(true);
    expect(result.stats.verdict).toBe("blocked");
    expect(found.has("node-version-below-22-19")).toBe(true);
    expect(found.has("esm-type-module-missing")).toBe(true);
    expect(found.has("tsconfig-cjs-module")).toBe(true);
    expect(found.has("tsconfig-legacy-resolution")).toBe(true);
    expect(found.has("middleware-stack-unsupported")).toBe(true);
    expect(found.has("aws-chunked-checksum-trap")).toBe(true);
    expect(found.has("lib-storage-dep")).toBe(true);
    expect(found.has("presigner-dep")).toBe(true);
    expect(found.has("lib-storage-import")).toBe(true);
    expect(found.has("presigner-import")).toBe(true);
    expect(found.has("stream-body-not-retried")).toBe(true);
    expect(found.has("stream-missing-content-length")).toBe(true);
    expect(found.has("aws-sdk-client-s3-dep")).toBe(true);
    expect(found.has("command-style-call")).toBe(true);
    expect(result.stats.s3Clients).toBe(1);
    expect(result.stats.commandCalls).toBe(2);
    expect(result.stats.commandObjects).toBe(1);
    expect(result.stats.middlewareHits).toBe(1);
    expect(result.stats.customEndpoint).toBe(true);
    expect(result.stats.sourceFiles).toBe(1);
    expect(result.stats.nodeDeclarations).toBe(3);
    expect(result.reportText).toContain("Verdict: BLOCKED");
    expect(result.reportText).toContain("src/s3.ts:");

    const nodeErrors = result.findings.filter((f) => f.code === "node-version-below-22-19");
    expect(nodeErrors.map((f) => f.file).sort()).toEqual([
      ".github/workflows/ci.yml",
      ".nvmrc",
      "package.json",
    ]);

    const middleware = result.findings.find((f) => f.code === "middleware-stack-unsupported");
    expect(middleware?.line).toBeGreaterThan(0);
    expect(middleware?.file).toBe("src/s3.ts");

    expect(result.diffText).toContain('+import { S3Client } from "@platformatic/fast-s3";');
    expect(result.diffText).toContain('+  requestChecksumCalculation: "WHEN_REQUIRED",');
    expect(result.diffText).toContain('+  responseChecksumValidation: "WHEN_REQUIRED",');
    expect(result.diffText).toContain('s3.getObject({ Bucket: "uploads", Key: key })');
    expect(result.diffText).toContain("s3.putObject({");
    expect(result.stats.diffFiles).toBe(1);
    expect(result.stats.diffAdded).toBeGreaterThan(0);
    expect(result.checklistText).toContain("[ ] 1. Runtime");
    expect(result.checklistText).toContain("[ ] 3. Dependencies");
    expect(result.checklistText).toContain(
      "command-style client.send(new XxxCommand(...)) call(s)",
    );
  });

  it("passes a ready ESM repo on Node >=22.19 with @platformatic/fast-s3", () => {
    const result = expectOk(auditFastS3Migration({ repoBundle: READY_BUNDLE }));
    const found = new Set(result.findings.map((finding) => finding.code));
    expect(result.stats.blocked).toBe(false);
    expect(result.stats.verdict).toBe("ready");
    expect(result.stats.errors).toBe(0);
    expect(found.has("node-version-ok")).toBe(true);
    expect(found.has("esm-type-module")).toBe(true);
    expect(found.has("tsconfig-esm-module")).toBe(true);
    expect(found.has("fast-s3-present")).toBe(true);
    expect(found.has("no-s3-usage")).toBe(false);
    expect(result.reportText).toContain("Verdict: READY");
    expect(result.diffText).toContain("No mechanical S3Client rewrites were needed");
    expect(result.checklistText).toContain("[x] 1. Runtime");
    expect(result.checklistText).toContain("[x] 2. ESM");
    expect(result.checklistText).toContain("[x] 4. Calls");
    expect(result.checklistText).toContain("[x] 5. middlewareStack");
    expect(result.checklistText).toContain("[x] 6. S3-compatible endpoints");
  });

  it("evaluates Node ranges and floating pin versions against 22.19.0", () => {
    expect(evaluateNodeRange("^22.19.0 || >=24.10.0").status).toBe("ok");
    expect(evaluateNodeRange(">=22.19").status).toBe("ok");
    expect(evaluateNodeRange("22.19.x").status).toBe("ok");
    expect(evaluateNodeRange(">=22.18.0").status).toBe("below");
    expect(evaluateNodeRange("^22.18").status).toBe("below");
    expect(evaluateNodeRange(">=20.11.0").status).toBe("below");
    expect(evaluateNodeRange("20").status).toBe("below");
    expect(evaluateNodeRange(">=22.19.0 <23").status).toBe("ok");
    expect(evaluateNodeRange("lts/*").status).toBe("unknown");
    expect(evaluateNodeRange("*").status).toBe("below");

    const floating = evaluateNodePin("22");
    expect(floating.status).toBe("below");
    expect(floating.floating).toBe(true);
    expect(evaluateNodePin("22.19.0").status).toBe("ok");
    expect(evaluateNodePin("20.18.0").status).toBe("below");
    expect(evaluateNodePin("24").status).toBe("ok");
    expect(evaluateNodePin("22.18").status).toBe("below");
  });

  it("reports checksum guards correctly for S3-compatible and AWS endpoints", () => {
    const guarded = READY_BUNDLE.replace(
      'new S3Client({ region: "us-east-1" })',
      `new S3Client({\n  endpoint: process.env.S3_ENDPOINT,\n  forcePathStyle: true,\n  region: "us-east-1",\n  requestChecksumCalculation: "WHEN_REQUIRED",\n  responseChecksumValidation: "WHEN_REQUIRED",\n})`,
    );
    const guardedResult = expectOk(auditFastS3Migration({ repoBundle: guarded }));
    expect(guardedResult.stats.blocked).toBe(false);
    expect(codes(auditFastS3Migration({ repoBundle: guarded }))).toContain(
      "checksum-guard-present",
    );
    expect(guardedResult.diffText).toContain("No mechanical S3Client rewrites were needed");

    const whenSupported = READY_BUNDLE.replace(
      'new S3Client({ region: "us-east-1" })',
      `new S3Client({\n  endpoint: "https://minio.internal:9000",\n  forcePathStyle: true,\n  requestChecksumCalculation: "WHEN_SUPPORTED",\n})`,
    );
    const supportedCodes = codes(auditFastS3Migration({ repoBundle: whenSupported }));
    expect(supportedCodes).toContain("checksum-when-supported-trap");

    const missingResponse = READY_BUNDLE.replace(
      'new S3Client({ region: "us-east-1" })',
      `new S3Client({\n  endpoint: "https://minio.internal:9000",\n  requestChecksumCalculation: "WHEN_REQUIRED",\n})`,
    );
    expect(codes(auditFastS3Migration({ repoBundle: missingResponse }))).toContain(
      "response-checksum-validation",
    );

    const envOnly = `=== package.json ===
{"name":"x","type":"module","engines":{"node":">=22.19.0"}}
=== .env.example ===
AWS_ENDPOINT_URL=https://r2.example.com
=== src/s3.ts ===
import { S3Client } from "@aws-sdk/client-s3";
export const s3 = new S3Client({ region: "auto" });
`;
    const envResult = expectOk(auditFastS3Migration({ repoBundle: envOnly }));
    expect(envResult.stats.customEndpoint).toBe(true);
    expect(codes(auditFastS3Migration({ repoBundle: envOnly }))).toContain(
      "aws-chunked-checksum-trap",
    );
    expect(envResult.diffText).toContain('+  requestChecksumCalculation: "WHEN_REQUIRED",');
  });

  it("flags middleware imports, require(), XXHASH, requestHandler, and standalone command objects", () => {
    const bundle = `=== package.json ===
{"name":"legacy","type":"module","engines":{"node":"22.20.0"},"dependencies":{"@aws-sdk/client-s3":"^3.700.0"}}
=== src/legacy.cjs ===
const { S3Client } = require("@aws-sdk/client-s3");
const { getSignedUrl } = require("@aws-sdk/s3-request-presigner");
=== src/hooks.ts ===
import { S3Client } from "@aws-sdk/client-s3";
import { flexibleChecksumsMiddleware } from "@aws-sdk/middleware-flexible-checksums";
import { NodeHttpHandler } from "@aws-sdk/node-http-handler";
import { HeadObjectCommand } from "@aws-sdk/client-s3";
const s3 = new S3Client({
  region: "us-east-1",
  requestHandler: new NodeHttpHandler(),
});
export async function head(key: string) {
  const cmd = new HeadObjectCommand({ Bucket: "b", Key: key, ChecksumAlgorithm: "XXHASH64" });
  return s3.send(cmd);
}
export async function presign(key: string) {
  return getSignedUrl(s3, new HeadObjectCommand({ Bucket: "b", Key: key }), { expiresIn: 60 });
}
`;
    const result = expectOk(auditFastS3Migration({ repoBundle: bundle }));
    const found = new Set(result.findings.map((finding) => finding.code));
    expect(found.has("cjs-require-aws-sdk")).toBe(true);
    expect(found.has("aws-middleware-import")).toBe(true);
    expect(found.has("http-handler-import")).toBe(true);
    expect(found.has("request-handler-option")).toBe(true);
    expect(found.has("xxhash-checksum-algorithm")).toBe(true);
    expect(found.has("command-object-rewrite")).toBe(true);
    expect(result.stats.commandObjects).toBeGreaterThanOrEqual(1);
    // A standalone command object sent through send(cmd) is not mechanically rewritten.
    expect(result.diffText).toContain('+import { S3Client } from "@platformatic/fast-s3";');
    const addedLines = result.diffText
      .split("\n")
      .filter((line) => line.startsWith("+") && !line.startsWith("+++"));
    expect(addedLines.join("\n")).not.toContain("headObject");
    expect(result.reportText).toContain("request-handler-option");
  });

  it("rewrites multi-line send calls, options, imports, and type-only imports", () => {
    const bundle = `=== package.json ===
{"name":"app","type":"module","engines":{"node":">=22.19.0"},"dependencies":{"@aws-sdk/client-s3":"^3.700.0"}}
=== src/copy.ts ===
import type { GetObjectCommandInput } from "@aws-sdk/client-s3";
import S3Default, {
  S3Client,
  CopyObjectCommand,
  HeadObjectCommand as HeadCommand,
  S3ServiceException,
} from "@aws-sdk/client-s3";

const controller = new AbortController();

export async function copy(client: S3Client, input: { Bucket: string; Key: string }) {
  const result = await client.send(
    new CopyObjectCommand({
      Bucket: input.Bucket,
      Key: input.Key,
      CopySource: "other/" + encodeURIComponent(input.Key),
    }),
    { abortSignal: controller.signal },
  );
  return result;
}

export async function head(client: S3Client, ref: { Bucket: string; Key: string }) {
  return client.send(new HeadObjectCommand(ref), { abortSignal: controller.signal });
}
`;
    const result = expectOk(auditFastS3Migration({ repoBundle: bundle }));
    const diff = result.diffText;
    const added = diff
      .split("\n")
      .filter((line) => line.startsWith("+") && !line.startsWith("+++"))
      .join("\n");
    expect(added).not.toContain("GetObjectCommandInput");
    expect(added).toContain("S3Default");
    expect(added).toContain("S3Client");
    expect(added).toContain("S3ServiceException");
    expect(added).not.toContain("CopyObjectCommand");
    expect(added).not.toContain("HeadObjectCommand");
    expect(added).toContain(".copyObject({");
    expect(added).toContain("{ signal: controller.signal }");
    expect(added).toContain(".headObject(ref, { signal: controller.signal })");
    expect(added).not.toContain("abortSignal");
    expect(result.stats.commandCalls).toBe(2);
    expect(result.stats.blocked).toBe(false);
  });

  it("rejects empty, oversized, and fileless bundles and handles malformed package.json", () => {
    const empty = auditFastS3Migration({ repoBundle: "   \n" });
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.error).toContain("Paste a repository bundle");

    const tooBig = auditFastS3Migration({ repoBundle: "a".repeat(MAX_BUNDLE_CHARS + 1) });
    expect(tooBig.ok).toBe(false);
    if (!tooBig.ok) expect(tooBig.error).toContain("under 120,000 characters");

    const malformed = expectOk(
      auditFastS3Migration({
        repoBundle: `=== package.json ===
{"name": "broken", "engines": { "node": ">=22.19.0" },}
=== src/s3.ts ===
import { S3Client } from "@aws-sdk/client-s3";
export const s3 = new S3Client({ region: "us-east-1" });
`,
      }),
    );
    expect(
      codes(
        auditFastS3Migration({
          repoBundle: `=== package.json ===
{"name": "broken", "engines": { "node": ">=22.19.0" },}
=== src/s3.ts ===
import { S3Client } from "@aws-sdk/client-s3";
export const s3 = new S3Client({ region: "us-east-1" });
`,
        }),
      ),
    ).toContain("invalid-package-json");
    expect(malformed.stats.blocked).toBe(true);

    const noS3 = expectOk(
      auditFastS3Migration({
        repoBundle: `=== package.json ===
{"name": "docs", "type": "module", "engines": {"node": ">=22.19.0"}}
=== README.md ===
# docs
`,
      }),
    );
    expect(noS3.stats.verdict).toBe("no-s3-usage");
    expect(noS3.stats.blocked).toBe(false);
    expect(noS3.findings.some((finding) => finding.code === "no-s3-usage")).toBe(true);

    const tooManyFiles = auditFastS3Migration({
      repoBundle: Array.from({ length: 201 }, (_, index) => `=== f${index}.txt ===\nx`).join("\n"),
    });
    expect(tooManyFiles.ok).toBe(false);
    if (!tooManyFiles.ok) expect(tooManyFiles.error).toContain("under 200 files");
  });

  it("accepts a single pasted package.json and single source files without headers", () => {
    const singlePackage = expectOk(
      auditFastS3Migration({
        repoBundle: `{"name":"tiny","type":"module","engines":{"node":">=22.19.0"},"dependencies":{"@aws-sdk/client-s3":"^3.700.0"}}`,
      }),
    );
    expect(singlePackage.files[0]?.path).toBe("package.json");
    expect(singlePackage.files[0]?.kind).toBe("package");

    const singleSource = expectOk(
      auditFastS3Migration({
        repoBundle: `import { S3Client, GetObjectCommand } from "@aws-sdk/client-s3";\nconst s3 = new S3Client({ region: "us-east-1" });\nconst out = await s3.send(new GetObjectCommand({ Bucket: "b", Key: "k" }));`,
      }),
    );
    expect(singleSource.files[0]?.path).toBe("src/snippet.ts");
    expect(singleSource.stats.s3Clients).toBe(1);
    expect(singleSource.diffText).toContain(
      '+const out = await s3.getObject({ Bucket: "b", Key: "k" });',
    );
  });

  it("handles CRLF, BOM, Unicode content and paths, and special characters", () => {
    const bundle = `=== package.json ===
{
  "name": "média-gateway",
  "description": "Téléversement — 世界 🚀",
  "type": "module",
  "engines": { "node": ">=22.19.0" },
  "dependencies": { "@aws-sdk/client-s3": "^3.700.0" }
}
=== src/über.ts ===
import { S3Client, GetObjectCommand } from "@aws-sdk/client-s3";
// commentaire: middlewareStack est interdit
export const s3 = new S3Client({ region: "eu-west-1" });
export const read = (key: string) =>
  s3.send(new GetObjectCommand({ Bucket: "données", Key: \`résumé/\${key} — 世界.txt\` }));
`;
    const crlf = `\uFEFF${bundle.replace(/\n/g, "\r\n")}`;
    const result = expectOk(auditFastS3Migration({ repoBundle: crlf }));
    expect(result.files.some((file) => file.path === "src/über.ts")).toBe(true);
    expect(result.stats.blocked).toBe(false);
    expect(result.stats.s3Clients).toBe(1);
    expect(result.findings.some((finding) => finding.code === "middleware-stack-unsupported")).toBe(
      false,
    );
    expect(result.diffText).toContain('s3.getObject({ Bucket: "données"');
    expect(result.findings.some((finding) => finding.file === "src/über.ts")).toBe(true);
    expect(result.files.find((file) => file.path === "package.json")?.lines).toBeGreaterThan(1);
  });

  it("reports custom endpoint from env even without a client and respects runtime override", () => {
    const result = expectOk(
      auditFastS3Migration({
        repoBundle: `=== package.json ===
{"name":"worker","type":"module","dependencies":{"@aws-sdk/client-s3":"^3.700.0"},"engines":{"node":">=22.19.0"}}
=== .env.example ===
S3_ENDPOINT=https://minio.internal:9000
`,
        nodeVersion: "20.11.0",
      }),
    );
    const found = new Set(result.findings.map((finding) => finding.code));
    expect(found.has("node-version-below-22-19")).toBe(true);
    expect(found.has("custom-endpoint-env")).toBe(true);
    expect(found.has("s3client-config-not-found")).toBe(true);
    const override = result.findings.find((f) => f.file === "runtime override");
    expect(override?.severity).toBe("error");
  });

  it("caps findings on large bundles and notes truncation", () => {
    const files = Array.from({ length: 70 }, (_, index) => {
      const calls = Array.from(
        { length: 4 },
        (__, call) =>
          `export const read${index}_${call} = () => s3.send(new GetObjectCommand({ Bucket: "b", Key: "k${index}-${call}" }));`,
      ).join("\n");
      return `=== src/file-${index}.ts ===
import { S3Client, GetObjectCommand } from "@aws-sdk/client-s3";
export const s3 = new S3Client({ region: "us-east-1" });
${calls}
`;
    }).join("\n");
    const result = expectOk(auditFastS3Migration({ repoBundle: files }));
    expect(result.findings.length).toBe(240);
    expect(result.reportText).toContain("findings stopped at 240");
    expect(result.stats.verdict).toBe("ready");
    expect(result.stats.s3Clients).toBe(70);
  });
});
