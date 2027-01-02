import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { convertEnv, EXAMPLE_OPTIONS, MAX_INPUT_BYTES, SAMPLE_ENV } from "./logic";
import { toolDefinition } from "./mcp";

interface ParsedPayload {
  ok: true;
  yaml: string;
  options: {
    configMapName: string | null;
    secretName: string | null;
    deploymentName: string | null;
  };
  resources: { kind: string; name: string }[];
  entries: { key: string; destination: string; base64: string | null }[];
  secretChecks: { key: string; base64: string; utf8Bytes: number }[];
  warnings: string[];
  stats: {
    total: number;
    configKeys: number;
    secretKeys: number;
    documents: number;
    base64Values: number;
    warnings: number;
  };
}

describe("env-to-k8s-configmap MCP adapter", () => {
  it("declares a valid stdio-only definition for secret-bearing input", () => {
    expect(validateMcpToolDefinition(toolDefinition, "env-to-k8s-configmap")).toEqual([]);
    expect(toolDefinition.name).toBe("env_to_k8s_configmap");
    expect(toolDefinition.exposure).toBe("stdio-only");
    expect(toolDefinition.maxInputBytes).toBe(MAX_INPUT_BYTES);
    expect(toolDefinition.description.length).toBeLessThanOrEqual(800);
  });

  it("generates a split ConfigMap, base64 Secret, and prefixed envFrom Deployment", async () => {
    const result = await toolDefinition.execute({
      envText:
        'APP_ENV=production\nDB_PASSWORD=s3cret\nREDIS_URL=redis://:pw@redis:6379/0\nJWT_SECRET="héllo 世界"\n',
      name: "checkout-api",
      namespace: "prod",
      target: "split",
      secretFormat: "data",
      snippet: "envFrom",
      envPrefix: "APP_",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const payload = JSON.parse(result.data) as ParsedPayload;
    expect(payload.yaml).toContain("kind: ConfigMap");
    expect(payload.yaml).toContain("kind: Secret");
    expect(payload.yaml).toContain("kind: Deployment");
    expect(payload.yaml).toContain(
      `  DB_PASSWORD: ${Buffer.from("s3cret", "utf8").toString("base64")}`,
    );
    expect(payload.yaml).not.toContain(Buffer.from("s3cret\n", "utf8").toString("base64"));
    expect(payload.yaml).toContain(
      `  JWT_SECRET: ${Buffer.from("héllo 世界", "utf8").toString("base64")}`,
    );
    expect(payload.yaml).toContain("prefix: APP_");
    expect(payload.options).toMatchObject({
      configMapName: "checkout-api",
      secretName: "checkout-api-secret",
      deploymentName: "checkout-api",
    });
    expect(payload.stats).toMatchObject({
      total: 4,
      configKeys: 1,
      secretKeys: 3,
      documents: 3,
      base64Values: 3,
      warnings: 0,
    });
    expect(payload.entries.find((entry) => entry.key === "REDIS_URL")?.destination).toBe("Secret");
    expect(result.stats).toMatchObject({
      target: "split",
      secretFormat: "data",
      configKeys: 1,
      secretKeys: 3,
      documents: 3,
      base64Values: 3,
    });
  });

  it("defaults to a ConfigMap with an envFrom Deployment and supports valueFrom secrets", async () => {
    const defaults = await toolDefinition.execute({ envText: "APP_ENV=production\n" });
    expect(defaults.ok).toBe(true);
    if (defaults.ok) {
      const payload = JSON.parse(defaults.data) as ParsedPayload;
      expect(payload.yaml).toContain("kind: ConfigMap");
      expect(payload.yaml).toContain("kind: Deployment");
      expect(payload.yaml).not.toContain("kind: Secret");
      expect(payload.stats).toMatchObject({ total: 1, configKeys: 1, documents: 2 });
    }

    const secret = await toolDefinition.execute({
      envText: "API_TOKEN=tok\n",
      name: "api-secret",
      target: "secret",
      secretFormat: "stringData",
      snippet: "valueFrom",
    });
    expect(secret.ok).toBe(true);
    if (secret.ok) {
      const payload = JSON.parse(secret.data) as ParsedPayload;
      expect(payload.yaml).toContain("type: Opaque\nstringData:\n  API_TOKEN: tok");
      expect(payload.yaml).toContain("secretKeyRef:");
      expect(payload.yaml).toContain("                  name: api-secret");
      expect(payload.stats).toMatchObject({ secretKeys: 1, base64Values: 0, documents: 2 });
    }
  });

  it("returns the sample split output and stats in parity with logic", async () => {
    const result = await toolDefinition.execute({
      envText: SAMPLE_ENV,
      name: EXAMPLE_OPTIONS.name,
      namespace: EXAMPLE_OPTIONS.namespace,
      target: EXAMPLE_OPTIONS.target,
      secretFormat: EXAMPLE_OPTIONS.secretFormat,
      snippet: EXAMPLE_OPTIONS.snippet,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const payload = JSON.parse(result.data) as ParsedPayload;
    const expected = convertEnv(SAMPLE_ENV, EXAMPLE_OPTIONS);
    expect(expected.ok).toBe(true);
    if (expected.ok) expect(payload.yaml).toBe(expected.yaml);
    expect(payload.stats.warnings).toBe(0);
  });

  it("rejects malformed, oversized, out-of-range, and non-object input", async () => {
    const nonObject = await toolDefinition.execute(null);
    expect(nonObject.ok).toBe(false);

    const missing = await toolDefinition.execute({});
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.field).toBe("envText");

    const empty = await toolDefinition.execute({ envText: "# comments only\n" });
    expect(empty.ok).toBe(false);
    if (!empty.ok) {
      expect(empty.code).toBe("empty_input");
      expect(empty.field).toBe("envText");
    }

    const invalidKey = await toolDefinition.execute({ envText: "APP_ENV=ok\nAPP-NAME=x\n" });
    expect(invalidKey.ok).toBe(false);
    if (!invalidKey.ok) {
      expect(invalidKey.code).toBe("invalid_key");
      expect(invalidKey.line).toBe(2);
      expect(invalidKey.column).toBe(1);
    }

    const badName = await toolDefinition.execute({
      envText: "APP_ENV=ok\n",
      name: "Bad_Name",
    });
    expect(badName.ok).toBe(false);
    if (!badName.ok) {
      expect(badName.code).toBe("invalid_name");
      expect(badName.field).toBe("name");
    }

    const badTarget = await toolDefinition.execute({
      envText: "APP_ENV=ok\n",
      target: "deployment",
    });
    expect(badTarget.ok).toBe(false);
    if (!badTarget.ok) expect(badTarget.field).toBe("target");

    const badFormat = await toolDefinition.execute({
      envText: "APP_ENV=ok\n",
      secretFormat: "base64",
    });
    expect(badFormat.ok).toBe(false);
    if (!badFormat.ok) expect(badFormat.field).toBe("secretFormat");

    const badSnippet = await toolDefinition.execute({
      envText: "APP_ENV=ok\n",
      snippet: "pod",
    });
    expect(badSnippet.ok).toBe(false);
    if (!badSnippet.ok) expect(badSnippet.field).toBe("snippet");

    const badPrefix = await toolDefinition.execute({
      envText: "APP_ENV=ok\n",
      envPrefix: "1BAD",
    });
    expect(badPrefix.ok).toBe(false);
    if (!badPrefix.ok) {
      expect(badPrefix.code).toBe("invalid_env_prefix");
      expect(badPrefix.field).toBe("envPrefix");
    }

    const oversized = await toolDefinition.execute({
      envText: "a".repeat(toolDefinition.maxInputBytes + 1),
    });
    expect(oversized.ok).toBe(false);
    if (!oversized.ok) {
      expect(oversized.code).toBe("input_too_large");
      expect(oversized.error).toContain("limit");
    }
  });
});
