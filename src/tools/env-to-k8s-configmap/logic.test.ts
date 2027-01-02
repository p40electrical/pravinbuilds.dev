import { describe, expect, it } from "vitest";
import {
  convertEnv,
  DEFAULT_OPTIONS,
  deriveMaskedName,
  EXAMPLE_OPTIONS,
  encodeBase64,
  isSecretLikeEntry,
  isSecretLikeKey,
  MAX_INPUT_BYTES,
  parseEnv,
  SAMPLE_ENV,
  yamlString,
} from "./logic";

function expectOk(result: ReturnType<typeof convertEnv>) {
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(result.error);
  return result;
}

describe("parseEnv", () => {
  it("parses comments, blank lines, export, quotes, escapes, inline comments, CRLF, and BOM", () => {
    const input =
      '\uFEFF# comment\r\n\r\nexport APP_ENV = "production" # trailing\r\nURL=https://example.com/#frag\r\nHASH=abc#def\r\nWITH_EQUALS=a=b=c\r\nLITERAL=\'single\\nliteral\'\r\nESCAPED="line1\\nline2\\t\\"q\\" \\\\ \\$x"\r\nMULTI="multi\r\nline"\r\nEMPTY=\r\nSPACED=  padded  \r\nQUOTED_EMPTY=""\r\nSPACE_EQ = value\r\n';
    const parsed = parseEnv(input);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.warnings).toEqual([]);
    const byKey = new Map(parsed.entries.map((entry) => [entry.key, entry]));
    expect(byKey.get("APP_ENV")).toMatchObject({
      value: "production",
      line: 3,
      quoted: true,
    });
    expect(parsed.entries.find((entry) => entry.key === "APP_ENV")?.column).toBe(8);
    expect(byKey.get("URL")?.value).toBe("https://example.com/#frag");
    expect(byKey.get("HASH")?.value).toBe("abc#def");
    expect(byKey.get("WITH_EQUALS")?.value).toBe("a=b=c");
    expect(byKey.get("LITERAL")?.value).toBe("single\\nliteral");
    expect(byKey.get("ESCAPED")?.value).toBe('line1\nline2\t"q" \\ $x');
    expect(byKey.get("MULTI")?.value).toBe("multi\nline");
    expect(byKey.get("MULTI")?.line).toBe(9);
    expect(byKey.get("EMPTY")?.value).toBe("");
    expect(byKey.get("SPACED")?.value).toBe("padded");
    expect(byKey.get("QUOTED_EMPTY")?.value).toBe("");
    expect(byKey.get("QUOTED_EMPTY")?.quoted).toBe(true);
    expect(byKey.get("SPACE_EQ")?.value).toBe("value");
    expect(parsed.entries).toHaveLength(11);
  });

  it("splits camelCase keys and flags secret-like names and credential values", () => {
    for (const key of [
      "DB_PASSWORD",
      "JWT_SECRET",
      "STRIPE_API_KEY",
      "SENTRY_DSN",
      "APIKEY",
      "PGPASSWORD",
      "PRIMARY_KEY",
      "dbPassword",
      "DATABASE_URL",
      "CONNECTION_STRING",
    ]) {
      expect(isSecretLikeKey(key), key).toBe(true);
    }
    for (const key of [
      "APP_ENV",
      "LOG_LEVEL",
      "PUBLIC_BASE_URL",
      "SESSION_COOKIE_NAME",
      "KEYBOARD_LAYOUT",
      "MONKEY_PATCH",
      "DATABASE_HOST",
      "AUTH_MODE",
    ]) {
      expect(isSecretLikeKey(key), key).toBe(false);
    }
    expect(isSecretLikeEntry("REDIS_URL", "redis://:s3cr3t@redis:6379/0")).toBe(true);
    expect(isSecretLikeEntry("SOME_URL", "https://user:pass@example.com/path")).toBe(true);
    expect(isSecretLikeEntry("SIGNING_BLOB", "-----BEGIN PRIVATE KEY-----\nabc\n")).toBe(true);
    expect(isSecretLikeEntry("PUBLIC_BASE_URL", "https://checkout.example.com")).toBe(false);
    expect(isSecretLikeEntry("REDIS_URL", "redis://redis:6379/0")).toBe(false);
    expect(isSecretLikeEntry("MAIL_FROM", "Checkout <no-reply@example.com>")).toBe(false);
  });

  it("reports missing '=', missing keys, invalid names, unterminated quotes, and trailing characters", () => {
    const missingEquals = parseEnv("APP_ENV=production\nNOT_A_PAIR\n");
    expect(missingEquals).toMatchObject({
      ok: false,
      code: "missing_equals",
      line: 2,
      column: 1,
    });

    const missingKey = parseEnv("=value");
    expect(missingKey).toMatchObject({
      ok: false,
      code: "missing_key",
      line: 1,
      column: 1,
    });

    const invalidKey = parseEnv("APP_ENV=ok\nAPP-NAME=checkout\n");
    expect(invalidKey.ok).toBe(false);
    if (!invalidKey.ok) {
      expect(invalidKey.code).toBe("invalid_key");
      expect(invalidKey.line).toBe(2);
      expect(invalidKey.column).toBe(1);
      expect(invalidKey.error).toContain('Did you mean "APP_NAME"?');
    }

    const leadingDigit = parseEnv("1FOO=bar");
    expect(leadingDigit.ok).toBe(false);
    if (!leadingDigit.ok) {
      expect(leadingDigit.error).toContain('Did you mean "_1FOO"?');
    }

    const unterminated = parseEnv('A="oops\nB=2');
    expect(unterminated).toMatchObject({
      ok: false,
      code: "unterminated_quote",
      line: 1,
      column: 3,
    });

    const trailing = parseEnv('A="ok" extra\n');
    expect(trailing).toMatchObject({
      ok: false,
      code: "trailing_characters",
      line: 1,
      column: 8,
    });

    const exportWithoutKey = parseEnv("export =x");
    expect(exportWithoutKey).toMatchObject({
      ok: false,
      code: "missing_key",
      line: 1,
      column: 8,
    });
  });

  it("keeps the last duplicate value, preserves order, and caps warnings", () => {
    const parsed = parseEnv("A=1\nB=2\nA=3\n");
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.entries).toHaveLength(2);
    expect(parsed.entries[0]).toMatchObject({ key: "A", value: "3", line: 3 });
    expect(parsed.entries[1]).toMatchObject({ key: "B", value: "2", line: 2 });
    expect(parsed.warnings).toHaveLength(1);
    expect(parsed.totalWarnings).toBe(1);
    expect(parsed.warnings[0]).toContain('Duplicate key "A" on line 3');
    expect(parsed.warnings[0]).toContain("line 1");

    const manyDuplicates = Array.from({ length: 150 }, () => "A=1").join("\n");
    const capped = parseEnv(manyDuplicates);
    expect(capped.ok).toBe(true);
    if (!capped.ok) return;
    expect(capped.warnings).toHaveLength(100);
    expect(capped.totalWarnings).toBe(149);
  });

  it("returns an empty result for blank or comment-only input and rejects oversized input", () => {
    expect(parseEnv("")).toMatchObject({ ok: true, entries: [], warnings: [] });
    expect(parseEnv("# only a comment\n\n   \n")).toMatchObject({
      ok: true,
      entries: [],
    });

    const oversizedAscii = `A=${"x".repeat(MAX_INPUT_BYTES)}`;
    expect(parseEnv(oversizedAscii)).toMatchObject({
      ok: false,
      code: "input_too_large",
      field: "envText",
    });

    // Fewer JavaScript characters than the limit, but more UTF-8 bytes.
    const oversizedUnicode = `A=${"é".repeat(600_000)}`;
    expect(oversizedUnicode.length).toBeLessThan(MAX_INPUT_BYTES);
    expect(parseEnv(oversizedUnicode)).toMatchObject({
      ok: false,
      code: "input_too_large",
    });

    const atLimit = `A=${"x".repeat(MAX_INPUT_BYTES - 2)}`;
    const accepted = parseEnv(atLimit);
    expect(accepted.ok).toBe(true);
    if (accepted.ok) {
      expect(accepted.entries[0].value.length).toBe(MAX_INPUT_BYTES - 2);
    }
  });
});

describe("base64 and YAML string encoding", () => {
  it("encodes ASCII, Unicode, empty, and multiline values exactly without a trailing newline", () => {
    expect(encodeBase64("")).toBe("");
    expect(encodeBase64("hello")).toBe(Buffer.from("hello", "utf8").toString("base64"));
    expect(encodeBase64("hello")).toBe("aGVsbG8=");
    expect(encodeBase64("hello\n")).toBe("aGVsbG8K");
    for (const value of ["héllo 世界", "emoji 🚀 test", "a\nb\tc", "s3cret!"]) {
      expect(encodeBase64(value)).toBe(Buffer.from(value, "utf8").toString("base64"));
    }
  });

  it("quotes YAML scalars that look like booleans, numbers, dates, or contain special characters", () => {
    expect(yamlString("production")).toBe("production");
    expect(yamlString("_private")).toBe("_private");
    expect(yamlString("app-name.v2")).toBe("app-name.v2");
    expect(yamlString("")).toBe('""');
    expect(yamlString("true")).toBe('"true"');
    expect(yamlString("TRUE")).toBe('"TRUE"');
    expect(yamlString("on")).toBe('"on"');
    expect(yamlString("null")).toBe('"null"');
    expect(yamlString("123")).toBe('"123"');
    expect(yamlString("2026-12-26")).toBe('"2026-12-26"');
    expect(yamlString("hello world")).toBe('"hello world"');
    expect(yamlString("value: with colon")).toBe('"value: with colon"');
    expect(yamlString("https://example.com")).toBe('"https://example.com"');
    expect(yamlString(" line ")).toBe('" line "');
    expect(yamlString("a\nb")).toBe('"a\\nb"');
    expect(yamlString('he said "hi"')).toBe('"he said \\"hi\\""');
    expect(yamlString("héllo 世界")).toBe('"héllo 世界"');
    expect(yamlString("line\u2028break")).toBe('"line\\u2028break"');
    expect(yamlString("\u0000")).toBe('"\\u0000"');
  });
});

describe("convertEnv manifests", () => {
  it("generates an exact ConfigMap YAML with namespace and no Deployment when snippet is none", () => {
    const result = expectOk(
      convertEnv("APP_ENV=production\nLOG_LEVEL=info\n", {
        ...DEFAULT_OPTIONS,
        name: "web-config",
        namespace: "prod",
        snippet: "none",
      }),
    );
    expect(result.yaml).toBe(
      `apiVersion: v1
kind: ConfigMap
metadata:
  name: web-config
  namespace: prod
data:
  APP_ENV: production
  LOG_LEVEL: info
`,
    );
    expect(result.stats).toMatchObject({
      total: 2,
      configKeys: 2,
      secretKeys: 0,
      documents: 1,
      base64Values: 0,
      warnings: 0,
    });
    expect(result.options).toMatchObject({
      configMapName: "web-config",
      secretName: null,
      deploymentName: null,
    });
    expect(result.entries.map((entry) => entry.destination)).toEqual(["ConfigMap", "ConfigMap"]);
    expect(result.yaml).not.toContain("kind: Secret");
    expect(result.yaml).not.toContain("kind: Deployment");
  });

  it("quotes tricky values safely in ConfigMap data", () => {
    const input =
      'T=on\nN=123\nF=false\nD=2026-12-26\nS=hello world\nE=\nC=value: with colon\nL=" line with spaces "\nNL="a\\nb"\nU="héllo 世界"\n';
    const result = expectOk(
      convertEnv(input, { ...DEFAULT_OPTIONS, name: "quote-test", snippet: "none" }),
    );
    expect(result.yaml).toContain('  T: "on"');
    expect(result.yaml).toContain('  "N": "123"');
    expect(result.yaml).toContain('  F: "false"');
    expect(result.yaml).toContain('  D: "2026-12-26"');
    expect(result.yaml).toContain('  S: "hello world"');
    expect(result.yaml).toContain('  E: ""');
    expect(result.yaml).toContain('  C: "value: with colon"');
    expect(result.yaml).toContain('  L: " line with spaces "');
    expect(result.yaml).toContain('  NL: "a\\nb"');
    expect(result.yaml).toContain('  U: "héllo 世界"');
    expect(result.warnings.some((warning) => warning.includes('Key "E"'))).toBe(true);
    expect(result.stats.warnings).toBe(1);
  });

  it("appends an envFrom Deployment by default and honors an env prefix", () => {
    const configMapOnly = expectOk(convertEnv("APP_ENV=production\n", DEFAULT_OPTIONS));
    expect(configMapOnly.stats.documents).toBe(2);
    expect(configMapOnly.resources.map((part) => part.kind)).toEqual(["ConfigMap", "Deployment"]);
    expect(configMapOnly.yaml).toContain("\n---\napiVersion: apps/v1\nkind: Deployment\n");
    expect(configMapOnly.yaml).toContain("          envFrom:\n            - configMapRef:");
    expect(configMapOnly.yaml).toContain("                name: app-config");
    expect(configMapOnly.yaml).not.toContain("secretRef");
    expect(configMapOnly.yaml).toContain("image: your-registry/your-app:latest");
    expect(configMapOnly.options.deploymentName).toBe("app-config");

    const prefixed = expectOk(
      convertEnv("APP_ENV=production\nDB_PASSWORD=pw\n", {
        ...EXAMPLE_OPTIONS,
        envPrefix: "CHECKOUT_",
      }),
    );
    expect(prefixed.resources.map((part) => part.kind)).toEqual([
      "ConfigMap",
      "Secret",
      "Deployment",
    ]);
    expect(prefixed.yaml).toContain("  name: checkout-api-secret");
    expect(prefixed.yaml).toContain("type: Opaque\nstringData:\n  DB_PASSWORD: pw");
    expect(prefixed.yaml).toContain("  APP_ENV: production");
    expect(prefixed.yaml).not.toContain("DB_PASSWORD: pw\n  APP_ENV");
    expect(prefixed.yaml).toContain("- configMapRef:\n                name: checkout-api");
    expect(prefixed.yaml).toContain("- secretRef:\n                name: checkout-api-secret");
    expect(prefixed.yaml.match(/prefix: CHECKOUT_/g)).toHaveLength(2);
    expect(prefixed.options.envPrefix).toBe("CHECKOUT_");
  });

  it("writes Secret data as exact base64 with no trailing newline, including Unicode", () => {
    const secretValue = "héllo 世界";
    const input = `APP_ENV=production\nDB_PASSWORD=hello\nJWT_SECRET="${secretValue}"\nEMPTY_SECRET=\n`;
    const result = expectOk(convertEnv(input, { ...EXAMPLE_OPTIONS, secretFormat: "data" }));
    expect(result.resources.map((part) => part.kind)).toEqual([
      "ConfigMap",
      "Secret",
      "Deployment",
    ]);
    expect(result.yaml).toContain("type: Opaque\ndata:\n");
    expect(result.yaml).toContain("  DB_PASSWORD: aGVsbG8=");
    expect(result.yaml).not.toContain("aGVsbG8K");
    expect(result.yaml).toContain(
      `  JWT_SECRET: ${Buffer.from(secretValue, "utf8").toString("base64")}`,
    );
    expect(result.yaml).toContain("  EMPTY_SECRET: ");
    expect(result.yaml).not.toContain("stringData:");
    expect(result.stats).toMatchObject({
      total: 4,
      configKeys: 1,
      secretKeys: 3,
      documents: 3,
      base64Values: 3,
    });
    const passwordCheck = result.secretChecks.find((check) => check.key === "DB_PASSWORD");
    expect(passwordCheck).toMatchObject({
      base64: "aGVsbG8=",
      utf8Bytes: 5,
      endsWithNewline: false,
      containsNewline: false,
    });
    expect(result.entries.find((entry) => entry.key === "JWT_SECRET")?.base64).toBe(
      Buffer.from(secretValue, "utf8").toString("base64"),
    );
    expect(result.entries.find((entry) => entry.key === "APP_ENV")?.base64).toBeNull();
    expect(result.warnings.some((warning) => warning.includes('Key "EMPTY_SECRET"'))).toBe(true);
  });

  it("generates a Secret-only manifest in stringData mode and ignores base64Values", () => {
    const result = expectOk(
      convertEnv("API_KEY=abc\n", {
        ...DEFAULT_OPTIONS,
        name: "my-secret",
        target: "secret",
        secretFormat: "stringData",
        snippet: "none",
      }),
    );
    expect(result.yaml).toBe(
      `apiVersion: v1
kind: Secret
metadata:
  name: my-secret
type: Opaque
stringData:
  API_KEY: abc
`,
    );
    expect(result.options).toMatchObject({
      configMapName: null,
      secretName: "my-secret",
      deploymentName: null,
    });
    expect(result.stats).toMatchObject({
      total: 1,
      configKeys: 0,
      secretKeys: 1,
      documents: 1,
      base64Values: 0,
    });
    expect(result.entries[0]).toMatchObject({
      key: "API_KEY",
      destination: "Secret",
      base64: "YWJj",
    });
  });

  it("emits individual valueFrom references and ignores the env prefix with a warning", () => {
    const result = expectOk(
      convertEnv("APP_ENV=production\nDB_PASSWORD=pw\n", {
        ...EXAMPLE_OPTIONS,
        snippet: "valueFrom",
        envPrefix: "IGNORED_",
      }),
    );
    const deployment = result.resources.find((part) => part.kind === "Deployment");
    expect(deployment?.yaml).toContain(
      `          env:
            - name: APP_ENV
              valueFrom:
                configMapKeyRef:
                  name: checkout-api
                  key: APP_ENV
            - name: DB_PASSWORD
              valueFrom:
                secretKeyRef:
                  name: checkout-api-secret
                  key: DB_PASSWORD`,
    );
    expect(deployment?.yaml).not.toContain("envFrom:");
    expect(deployment?.yaml).not.toContain("prefix:");
    expect(result.options.envPrefix).toBe("");
    expect(result.warnings.some((warning) => warning.includes("only applies to the envFrom"))).toBe(
      true,
    );
  });

  it("warns about trailing newlines and multiline secret values", () => {
    const trailing = expectOk(
      convertEnv('API_TOKEN="abc\\n"\n', {
        ...EXAMPLE_OPTIONS,
        target: "secret",
        secretFormat: "data",
        snippet: "none",
      }),
    );
    expect(trailing.yaml).toContain(`  API_TOKEN: ${Buffer.from("abc\n").toString("base64")}`);
    expect(trailing.secretChecks[0]).toMatchObject({
      endsWithNewline: true,
      containsNewline: true,
    });
    expect(trailing.warnings.some((warning) => warning.includes("trailing LF (0a)"))).toBe(true);

    const multiline = expectOk(
      convertEnv('PRIVATE_KEY="line1\\nline2"\n', {
        ...DEFAULT_OPTIONS,
        target: "secret",
        snippet: "none",
      }),
    );
    expect(multiline.secretChecks[0]).toMatchObject({
      endsWithNewline: false,
      containsNewline: true,
    });
    expect(multiline.warnings.some((warning) => warning.includes("spans multiple lines"))).toBe(
      true,
    );
  });

  it("handles split heuristics, empty sides, and shortened secret names", () => {
    const allConfig = expectOk(convertEnv("APP_ENV=production\nLOG_LEVEL=info\n", EXAMPLE_OPTIONS));
    expect(allConfig.options.secretName).toBeNull();
    expect(allConfig.yaml).not.toContain("kind: Secret");
    expect(allConfig.yaml).toContain("kind: ConfigMap");
    expect(allConfig.warnings.some((warning) => warning.includes("No keys matched"))).toBe(true);

    const allSecret = expectOk(convertEnv("DB_PASSWORD=pw\nJWT_SECRET=tok\n", EXAMPLE_OPTIONS));
    expect(allSecret.options.configMapName).toBeNull();
    expect(allSecret.yaml).not.toContain("kind: ConfigMap");
    expect(allSecret.yaml).toContain("kind: Secret");
    expect(allSecret.warnings.some((warning) => warning.includes("no ConfigMap was emitted"))).toBe(
      true,
    );

    const longName = "a".repeat(60);
    const longResult = expectOk(
      convertEnv("DB_PASSWORD=pw\n", { ...EXAMPLE_OPTIONS, name: longName, snippet: "none" }),
    );
    expect(longResult.options.secretName).toBe(deriveMaskedName(longName));
    expect(longResult.options.secretName?.length).toBeLessThanOrEqual(63);
    expect(longResult.options.secretName).toMatch(/^[a-z0-9](?:[-a-z0-9]*[a-z0-9])?$/);
    expect(
      longResult.warnings.some((warning) => warning.includes("63-character Kubernetes DNS label")),
    ).toBe(true);
    expect(deriveMaskedName("app-config")).toBe("app-config-secret");
  });

  it("ships a valid sample that converts in split mode without warnings", () => {
    const result = expectOk(convertEnv(SAMPLE_ENV, EXAMPLE_OPTIONS));
    expect(result.stats.warnings).toBe(0);
    expect(result.stats.configKeys).toBeGreaterThan(0);
    expect(result.stats.secretKeys).toBeGreaterThan(0);
    expect(result.resources.map((part) => part.kind)).toEqual([
      "ConfigMap",
      "Secret",
      "Deployment",
    ]);
    const destinations = new Map(result.entries.map((entry) => [entry.key, entry.destination]));
    expect(destinations.get("DATABASE_URL")).toBe("Secret");
    expect(destinations.get("REDIS_URL")).toBe("Secret");
    expect(destinations.get("DB_PASSWORD")).toBe("Secret");
    expect(destinations.get("STRIPE_API_KEY")).toBe("Secret");
    expect(destinations.get("JWT_SECRET")).toBe("Secret");
    expect(destinations.get("PUBLIC_BASE_URL")).toBe("ConfigMap");
    expect(destinations.get("MAIL_FROM")).toBe("ConfigMap");
    expect(result.yaml).toContain('GREETING: "Hello, 世界"');
  });
});

describe("convertEnv validation and boundaries", () => {
  const validEnv = "APP_ENV=production\n";

  it("rejects empty, comment-only, and malformed .env input", () => {
    expect(convertEnv("", DEFAULT_OPTIONS)).toMatchObject({
      ok: false,
      code: "empty_input",
      field: "envText",
    });
    expect(convertEnv("# nothing here\n\n", DEFAULT_OPTIONS)).toMatchObject({
      ok: false,
      code: "empty_input",
      field: "envText",
    });
    expect(convertEnv("APP_ENV=ok\nAPP-NAME=x\n", DEFAULT_OPTIONS)).toMatchObject({
      ok: false,
      code: "invalid_key",
      line: 2,
      column: 1,
    });
  });

  it("validates resource names, namespaces, and env prefixes with field names", () => {
    expect(convertEnv(validEnv, { ...DEFAULT_OPTIONS, name: "   " })).toMatchObject({
      ok: false,
      code: "missing_name",
      field: "name",
    });
    for (const name of ["App_Config", "app-", "-app", "a".repeat(64), "app.config"]) {
      expect(convertEnv(validEnv, { ...DEFAULT_OPTIONS, name }), name).toMatchObject({
        ok: false,
        code: "invalid_name",
        field: "name",
      });
    }
    expect(convertEnv(validEnv, { ...DEFAULT_OPTIONS, namespace: "Prod" })).toMatchObject({
      ok: false,
      code: "invalid_namespace",
      field: "namespace",
    });
    expect(convertEnv(validEnv, { ...DEFAULT_OPTIONS, namespace: "a".repeat(64) })).toMatchObject({
      ok: false,
      code: "invalid_namespace",
      field: "namespace",
    });
    for (const envPrefix of ["1BAD", "BAD-PREFIX", "BAD PREFIX"]) {
      expect(convertEnv(validEnv, { ...DEFAULT_OPTIONS, envPrefix }), envPrefix).toMatchObject({
        ok: false,
        code: "invalid_env_prefix",
        field: "envPrefix",
      });
    }
    const ignoredPrefix = convertEnv(validEnv, {
      ...DEFAULT_OPTIONS,
      snippet: "valueFrom",
      envPrefix: "1BAD-",
    });
    expect(ignoredPrefix.ok).toBe(true);
    if (ignoredPrefix.ok) {
      expect(ignoredPrefix.warnings.some((warning) => warning.includes("only applies"))).toBe(true);
    }
  });

  it("rejects invalid enum options passed at runtime", () => {
    expect(
      convertEnv(validEnv, { ...DEFAULT_OPTIONS, target: "deployment" as never }),
    ).toMatchObject({ ok: false, code: "invalid_target", field: "target" });
    expect(
      convertEnv(validEnv, { ...DEFAULT_OPTIONS, secretFormat: "base64" as never }),
    ).toMatchObject({ ok: false, code: "invalid_encoding", field: "encodingFormat" });
    expect(convertEnv(validEnv, { ...DEFAULT_OPTIONS, snippet: "pod" as never })).toMatchObject({
      ok: false,
      code: "invalid_snippet",
      field: "snippet",
    });
  });

  it("converts thousands of keys deterministically and rejects input over 1 MiB", () => {
    const lines = Array.from({ length: 2000 }, (_, index) => `KEY_${index}=value-${index}`);
    const input = `${lines.join("\n")}\n`;
    const result = expectOk(convertEnv(input, { ...DEFAULT_OPTIONS, snippet: "none" }));
    expect(result.stats.total).toBe(2000);
    expect(result.entries[1999]).toMatchObject({ key: "KEY_1999", line: 2000 });
    expect(result.yaml).toContain("  KEY_1999: value-1999");
    expect(result.stats.outputBytes).toBeGreaterThan(input.length);

    const oversized = `A=${"x".repeat(MAX_INPUT_BYTES)}`;
    expect(convertEnv(oversized, DEFAULT_OPTIONS)).toMatchObject({
      ok: false,
      code: "input_too_large",
      field: "envText",
    });
  });

  it("ignores secretFormat for ConfigMap targets", () => {
    const result = expectOk(
      convertEnv("DB_PASSWORD=pw\n", {
        ...DEFAULT_OPTIONS,
        target: "configmap",
        secretFormat: "data",
        snippet: "none",
      }),
    );
    expect(result.secretChecks).toEqual([]);
    expect(result.stats.base64Values).toBe(0);
    expect(result.yaml).toContain("kind: ConfigMap");
    expect(result.yaml).toContain("  DB_PASSWORD: pw");
    expect(result.yaml).not.toContain("type: Opaque");
  });
});
