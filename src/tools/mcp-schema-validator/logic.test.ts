import { describe, expect, it } from "vitest";
import {
  buildReportText,
  generateSampleArguments,
  MAX_INPUT_BYTES,
  resolveJsonPointer,
  scoreFindings,
  utf8ByteLength,
  validateMcpSchemaDefinition,
} from "./logic";
import { SAMPLE_TOOL_DEFINITION } from "./sample";

function sampleTool(): Record<string, unknown> {
  return JSON.parse(SAMPLE_TOOL_DEFINITION) as Record<string, unknown>;
}

function sampleSchema(tool = sampleTool()): Record<string, unknown> {
  return tool.inputSchema as Record<string, unknown>;
}

function codes(input: string): string[] {
  return validateMcpSchemaDefinition(input).findings.map((finding) => finding.code);
}

describe("mcp-schema-validator logic", () => {
  it("returns an empty report for empty or whitespace input", () => {
    for (const input of ["", "   \n\t  "]) {
      const report = validateMcpSchemaDefinition(input);
      expect(report.mode).toBe("empty");
      expect(report.valid).toBe(false);
      expect(report.findings).toEqual([]);
      expect(report.tools).toEqual([]);
      expect(report.summary.grade).toBe("—");
      expect(report.headline).toContain("Paste");
    }
  });

  it("accepts the sample MCP tool definition with zero findings and builds sample arguments", () => {
    const report = validateMcpSchemaDefinition(SAMPLE_TOOL_DEFINITION);
    expect(report.mode).toBe("tool");
    expect(report.valid).toBe(true);
    expect(report.findings).toEqual([]);
    expect(report.summary).toMatchObject({
      toolCount: 1,
      score: 100,
      grade: "A",
      errors: 0,
      warnings: 0,
      suggestions: 0,
      valid: true,
    });
    expect(report.tools[0]).toMatchObject({
      name: "search_issues",
      valid: true,
      inputSchemaValid: true,
      propertyCount: 5,
      requiredCount: 2,
    });
    expect(report.sampleArguments).toEqual({
      repository: "octo-org/roadmap",
      query: "flaky login test",
      state: "open",
      limit: 10,
    });

    const parsed = JSON.parse(buildReportText(report));
    expect(parsed.mode).toBe("tool");
    expect(parsed.findings).toEqual([]);
    expect(parsed.sampleArguments.limit).toBe(10);
  });

  it("reports JSON syntax errors with deterministic line and column", () => {
    const report = validateMcpSchemaDefinition('{\n  "name": "x",\n}');
    expect(report.mode).toBe("parse-error");
    expect(report.valid).toBe(false);
    expect(report.summary.grade).toBe("F");
    expect(report.summary.score).toBe(0);
    const finding = report.findings[0];
    expect(finding?.code).toBe("invalid-json");
    expect(finding?.line).toBe(3);
    expect(finding?.column).toBeGreaterThanOrEqual(1);
    expect(report.headline).toContain("line 3");
    expect(report.tools).toEqual([]);
  });

  it("flags undeclared required keys, open objects, typos, and vague descriptions", () => {
    const tool = sampleTool();
    tool.description = "Search docs";
    const schema = sampleSchema(tool);
    delete schema.additionalProperties;
    schema.additionProperties = false;
    schema.required = ["repository", "query", "cursor"];
    const props = schema.properties as Record<string, Record<string, unknown>>;
    delete props.repository?.description;
    delete props.repository?.examples;

    const report = validateMcpSchemaDefinition(JSON.stringify(tool));
    expect(report.mode).toBe("tool");
    expect(report.valid).toBe(false);
    const list = report.findings;
    const find = (code: string) => list.filter((finding) => finding.code === code);

    expect(find("required-missing-property")[0]?.path).toBe("$.inputSchema.required");
    expect(find("required-missing-property")[0]?.message).toContain('"cursor"');
    const unknown = find("unknown-keyword")[0];
    expect(unknown?.path).toBe("$.inputSchema.additionProperties");
    expect(unknown?.message).toContain("additionalProperties");
    expect(find("additional-properties-open")).toHaveLength(1);
    expect(find("property-description-missing")[0]?.path).toBe(
      "$.inputSchema.properties.repository",
    );
    expect(find("description-short")).toHaveLength(1);
    expect(find("name-case")).toHaveLength(0);
    expect(report.summary.grade).not.toBe("A");
    expect(report.summary.errors).toBeGreaterThanOrEqual(1);
  });

  it("catches invalid regex, broken ranges, empty enums, dangling $ref pointers, and array items", () => {
    const schema = {
      type: "object",
      properties: {
        slug: { type: "string", pattern: "([a-z]+)+", description: "Slug" },
        badPattern: { type: "string", pattern: "[", description: "Broken regex" },
        count: { type: "integer", minimum: 10, maximum: 5, description: "Count" },
        kind: { type: "string", enum: [], description: "Kind" },
        ref: { $ref: "#/$defs/Missing", description: "Ref" },
        tags: { type: "array", description: "Tags" },
        remote: { $ref: "https://example.com/schema.json", description: "Remote" },
        status: {
          type: "string",
          enum: ["open", "open", "closed"],
          default: "archived",
          description: "Status",
        },
      },
      required: ["a", "a"],
      additionalProperties: false,
    };

    const report = validateMcpSchemaDefinition(JSON.stringify(schema));
    expect(report.mode).toBe("schema");
    expect(report.valid).toBe(false);
    const list = report.findings;
    const byCode = (code: string) => list.filter((finding) => finding.code === code);

    expect(byCode("pattern-redos-risk")[0]?.path).toBe("$.properties.slug.pattern");
    expect(byCode("pattern-invalid")[0]?.path).toBe("$.properties.badPattern.pattern");
    expect(byCode("constraint-range")[0]?.path).toBe("$.properties.count.minimum");
    expect(byCode("enum-empty")[0]?.path).toBe("$.properties.kind.enum");
    expect(byCode("enum-duplicate")).toHaveLength(1);
    expect(byCode("default-mismatch")[0]?.path).toBe("$.properties.status.default");
    expect(byCode("ref-unresolved")[0]?.path).toBe("$.properties.ref.$ref");
    expect(byCode("ref-remote")[0]?.path).toBe("$.properties.remote.$ref");
    expect(byCode("array-items-missing")[0]?.path).toBe("$.properties.tags");

    // required is not declared at the top level of this bare schema.
    const requiredFindings = list.filter((finding) => finding.path.startsWith("$.required"));
    expect(requiredFindings.map((finding) => finding.code)).toEqual(
      expect.arrayContaining(["required-duplicate", "required-missing-property"]),
    );
  });

  it("validates tools/list arrays, wrappers, duplicate names, and per-tool summaries", () => {
    const first = sampleTool();
    const second = sampleTool();
    second.description = "";
    const secondSchema = sampleSchema(second);
    delete secondSchema.additionalProperties;

    const listReport = validateMcpSchemaDefinition(JSON.stringify([first, second]));
    expect(listReport.mode).toBe("tools-list");
    expect(listReport.valid).toBe(false);
    expect(listReport.tools).toHaveLength(2);
    expect(listReport.tools[0]).toMatchObject({ name: "search_issues", valid: true, score: 100 });
    expect(listReport.tools[1]?.valid).toBe(false);
    expect(listReport.summary.toolCount).toBe(2);
    expect(listReport.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: "duplicate-tool-name",
          path: "$[1].name",
          severity: "error",
        }),
        expect.objectContaining({ code: "description-empty", path: "$[1].description" }),
        expect.objectContaining({
          code: "additional-properties-open",
          path: "$[1].inputSchema",
        }),
      ]),
    );

    const wrapperReport = validateMcpSchemaDefinition(
      JSON.stringify({ jsonrpc: "2.0", id: 1, result: { tools: [sampleTool()] } }),
    );
    expect(wrapperReport.mode).toBe("tools-list");
    expect(wrapperReport.valid).toBe(true);
    expect(wrapperReport.findings).toEqual([]);

    const namedReport = validateMcpSchemaDefinition(JSON.stringify({ tools: [sampleTool()] }));
    expect(namedReport.mode).toBe("tools-list");
    expect(namedReport.tools[0]?.name).toBe("search_issues");

    const emptyReport = validateMcpSchemaDefinition(JSON.stringify({ tools: [] }));
    expect(emptyReport.mode).toBe("tools-list");
    expect(emptyReport.valid).toBe(false);
    expect(emptyReport.findings[0]?.code).toBe("empty-tools-list");
    expect(emptyReport.summary.grade).toBe("F");

    const nonObjectReport = validateMcpSchemaDefinition(JSON.stringify([first, 42]));
    expect(nonObjectReport.tools[1]?.valid).toBe(false);
    expect(nonObjectReport.findings.some((finding) => finding.code === "tool-not-object")).toBe(
      true,
    );
  });

  it("handles Unicode names, special property keys, and escaped JSON pointers", () => {
    const schema = {
      type: "object",
      properties: {
        café: { type: "string", description: "Accented key ✓" },
        "a/b~c": { $ref: "#/$defs/Odd~1Key~0", description: "Escaped pointer" },
        嵌套: { description: "Missing type and Unicode key" },
      },
      $defs: {
        "Odd/Key~": { type: "string" },
      },
      additionalProperties: false,
    };
    const report = validateMcpSchemaDefinition(JSON.stringify(schema));
    expect(report.valid).toBe(true);
    expect(report.findings.map((finding) => finding.code)).toEqual(["type-missing"]);
    expect(report.findings[0]?.path).toContain("嵌套");
    expect(codes(JSON.stringify(schema))).not.toContain("ref-unresolved");

    const pointer = resolveJsonPointer(
      { $defs: { "a/b~c": { type: "number" }, "a b": { type: "boolean" } } },
      "#/$defs/a~1b~0c",
    );
    expect(pointer).toEqual({ found: true, value: { type: "number" } });
    expect(resolveJsonPointer({ $defs: { "a b": 1 } }, "#/$defs/a%20b").found).toBe(true);
    expect(resolveJsonPointer({ $defs: {} }, "#/$defs/missing").found).toBe(false);

    const unicodeTool = sampleTool();
    unicodeTool.name = "search_工具";
    expect(codes(JSON.stringify(unicodeTool))).toContain("name-invalid");
  });

  it("flags tool field aliases, name limits, outputSchema, annotations, and destructive hints", () => {
    const tool: Record<string, unknown> = {
      name: "delete_records",
      description: "Delete all records from the selected database table when the user asks.",
      input_schema: {
        type: "object",
        properties: {
          table: { type: "string", description: "Table to delete from." },
        },
        required: ["table"],
        additionalProperties: false,
      },
      outputSchema: { type: "string" },
      desciption: "Typo of description",
      annotations: { readOnlyHint: true, destructiveHint: true, bogus: false },
      _meta: "not-an-object",
      execution: { taskSupport: "sometimes", extra: true },
    };
    const report = validateMcpSchemaDefinition(JSON.stringify(tool));
    expect(report.valid).toBe(false);
    const list = report.findings;
    const byCode = (code: string) => list.filter((finding) => finding.code === code);

    expect(byCode("tool-field-alias")[0]).toMatchObject({
      path: "$.input_schema",
      severity: "error",
    });
    expect(byCode("input-schema-missing")).toHaveLength(1);
    const unknownField = byCode("unknown-tool-field")[0];
    expect(unknownField?.path).toBe("$.desciption");
    expect(unknownField?.message).toContain("description");
    expect(byCode("output-schema-root-type")[0]?.path).toBe("$.outputSchema.type");
    expect(byCode("annotation-conflict")).toHaveLength(1);
    expect(byCode("annotation-unknown")[0]?.path).toBe("$.annotations.bogus");
    expect(byCode("meta-type")).toHaveLength(1);
    expect(byCode("execution-task-support")[0]?.path).toBe("$.execution.taskSupport");
    expect(byCode("execution-unknown")).toHaveLength(1);

    const longName = sampleTool();
    longName.name = "a".repeat(65);
    const longReport = validateMcpSchemaDefinition(JSON.stringify(longName));
    expect(longReport.findings.some((finding) => finding.code === "name-invalid")).toBe(true);

    const dottedName = sampleTool();
    dottedName.name = "search.issues";
    expect(codes(JSON.stringify(dottedName))).toContain("name-invalid");

    const destructiveTool = sampleTool();
    destructiveTool.description =
      "Delete stale issues from a repository and return the number of removed records.";
    delete destructiveTool.annotations;
    const destructiveReport = validateMcpSchemaDefinition(JSON.stringify(destructiveTool));
    expect(destructiveReport.findings.map((finding) => finding.code)).toContain(
      "destructive-hint-missing",
    );

    const validOutput = sampleTool();
    validOutput.outputSchema = {
      type: "object",
      properties: {
        items: {
          type: "array",
          description: "Matching issues.",
          items: {
            type: "object",
            properties: {
              number: { type: "integer", description: "Issue number." },
            },
            required: ["number"],
            additionalProperties: false,
          },
        },
      },
      required: ["items"],
      additionalProperties: false,
    };
    const outputReport = validateMcpSchemaDefinition(JSON.stringify(validOutput));
    expect(
      outputReport.findings.filter((finding) => finding.path.includes("outputSchema")),
    ).toEqual([]);
  });

  it("warns on Draft-07 keywords under Draft 2020-12 but accepts legacy tuple syntax with a Draft-07 $schema", () => {
    const modern = {
      type: "object",
      definitions: { Slug: { type: "string" } },
      properties: {
        slug: { $ref: "#/definitions/Slug", description: "Slug value" },
        tags: {
          type: "array",
          items: [{ type: "string", description: "First tag" }],
          additionalItems: false,
          description: "Tags",
        },
        score: { type: "number", exclusiveMinimum: true, description: "Score" },
        dependent: {
          type: "object",
          properties: { a: { type: "string", description: "A" } },
          dependencies: { a: ["b"] },
          description: "Dependent object",
          additionalProperties: false,
        },
      },
      additionalProperties: false,
    };
    const modernReport = validateMcpSchemaDefinition(JSON.stringify(modern));
    const modernCodes = modernReport.findings.map((finding) => finding.code);
    expect(modernCodes).toEqual(
      expect.arrayContaining(["legacy-keyword", "items-array-legacy", "legacy-exclusive-bound"]),
    );
    expect(modernCodes).not.toContain("unknown-keyword");

    const draft07 = {
      $schema: "http://json-schema.org/draft-07/schema#",
      type: "object",
      definitions: { Slug: { type: "string" } },
      properties: {
        slug: { $ref: "#/definitions/Slug", description: "Slug value" },
        pair: {
          type: "array",
          items: [{ type: "string", description: "First" }],
          additionalItems: false,
          description: "Tuple pair",
        },
      },
      required: ["slug", "pair"],
      additionalProperties: false,
    };
    const legacyReport = validateMcpSchemaDefinition(JSON.stringify(draft07));
    expect(legacyReport.valid).toBe(true);
    expect(legacyReport.findings).toEqual([]);
  });

  it("rejects oversized payloads and stays bounded on deep or huge schemas", () => {
    const oversized = "x".repeat(MAX_INPUT_BYTES + 1);
    const rejected = validateMcpSchemaDefinition(oversized);
    expect(rejected.mode).toBe("rejected");
    expect(rejected.valid).toBe(false);
    expect(rejected.summary.grade).toBe("F");
    expect(rejected.findings[0]?.code).toBe("input-too-large");
    expect(rejected.findings[0]?.message).toContain(String(MAX_INPUT_BYTES));

    let deep: Record<string, unknown> = {
      type: "string",
      description: "Leaf value",
    };
    for (let index = 0; index < 60; index += 1) {
      deep = {
        type: "object",
        properties: { child: deep },
        description: "Nested object",
        additionalProperties: false,
      };
    }
    const deepReport = validateMcpSchemaDefinition(JSON.stringify(deep));
    expect(deepReport.valid).toBe(false);
    expect(deepReport.findings.some((finding) => finding.code === "schema-depth-exceeded")).toBe(
      true,
    );

    const manyProperties: Record<string, unknown> = {};
    for (let index = 0; index < 4200; index += 1) {
      manyProperties[`p${index}`] = { type: "string", description: "Value" };
    }
    const huge = JSON.stringify({
      type: "object",
      properties: manyProperties,
      additionalProperties: false,
    });
    expect(utf8ByteLength(huge)).toBeLessThanOrEqual(MAX_INPUT_BYTES);
    const hugeReport = validateMcpSchemaDefinition(huge);
    expect(hugeReport.valid).toBe(false);
    expect(hugeReport.findings.some((finding) => finding.code === "schema-too-large")).toBe(true);

    expect(utf8ByteLength("abc")).toBe(3);
    expect(utf8ByteLength("é")).toBe(2);
    expect(utf8ByteLength("工具")).toBe(6);
    expect(utf8ByteLength("😀")).toBe(4);
  });

  it("generates sample arguments honoring formats, enums, consts, defaults, refs, and arrays", () => {
    const schema = {
      type: "object",
      properties: {
        id: { type: "string", format: "uuid", description: "Identifier" },
        email: { type: "string", format: "email", minLength: 30, description: "Email" },
        mode: { type: "string", enum: ["fast", "slow"], description: "Mode" },
        version: { const: 2, description: "Version" },
        retries: { type: "integer", minimum: 3, maximum: 9, description: "Retries" },
        enabled: { type: "boolean", description: "Enabled" },
        tags: {
          type: "array",
          items: { type: "string" },
          minItems: 2,
          description: "Tags",
        },
        pair: {
          type: "array",
          prefixItems: [{ type: "integer" }],
          items: { type: "string" },
          minItems: 2,
          description: "Pair",
        },
        filter: { $ref: "#/$defs/Filter", description: "Filter" },
        choice: {
          anyOf: [{ type: "number" }, { type: "string" }],
          description: "Choice",
        },
        nullable: { type: ["null", "string"], description: "Nullable" },
        opt: { type: "boolean", default: false, description: "Optional flag" },
      },
      required: [
        "id",
        "email",
        "mode",
        "version",
        "retries",
        "enabled",
        "tags",
        "pair",
        "filter",
        "choice",
        "nullable",
      ],
      $defs: {
        Filter: {
          type: "object",
          properties: { owner: { type: "string", description: "Issue owner login." } },
          required: ["owner"],
          additionalProperties: false,
        },
      },
      additionalProperties: false,
    };

    const report = validateMcpSchemaDefinition(JSON.stringify(schema));
    expect(report.valid).toBe(true);
    expect(report.findings).toEqual([]);
    const sample = report.sampleArguments as Record<string, unknown>;
    expect(sample.id).toBe("123e4567-e89b-42d3-a456-426614174000");
    expect(String(sample.email).length).toBeGreaterThanOrEqual(30);
    expect(String(sample.email).startsWith("user@example.com")).toBe(true);
    expect(sample.mode).toBe("fast");
    expect(sample.version).toBe(2);
    expect(sample.retries).toBe(3);
    expect(sample.enabled).toBe(true);
    expect(sample.tags).toEqual(["example", "example"]);
    expect(sample.pair).toEqual([0, "example"]);
    expect(sample.filter).toEqual({ owner: "example" });
    expect(sample.choice).toBe(0);
    expect(sample.nullable).toBe("example");
    expect(sample.opt).toBe(false);

    expect(generateSampleArguments({ type: "string", maxLength: 3 })).toBe("exa");
    expect(generateSampleArguments({ type: "number", exclusiveMinimum: 2 })).toBe(3);
    expect(generateSampleArguments({ type: "integer", multipleOf: 5, minimum: 12 })).toBe(15);
    expect(generateSampleArguments({ type: "array", items: false, maxItems: 2 })).toEqual([]);
  });

  it("scores findings with weighted penalties and caps error grades", () => {
    expect(scoreFindings([])).toMatchObject({ score: 100, grade: "A" });
    expect(
      scoreFindings([{ severity: "error", code: "x", path: "$", message: "x" }]),
    ).toMatchObject({ score: 85, grade: "C", errors: 1 });
    expect(
      scoreFindings([
        { severity: "warning", code: "x", path: "$", message: "x" },
        { severity: "warning", code: "y", path: "$", message: "y" },
      ]),
    ).toMatchObject({ score: 88, grade: "B", warnings: 2 });
    expect(
      scoreFindings([
        { severity: "warning", code: "x", path: "$", message: "x" },
        { severity: "suggestion", code: "y", path: "$", message: "y" },
      ]),
    ).toMatchObject({ score: 92, grade: "A" });
  });
});
