import { describe, expect, it } from "vitest";
import {
  type InspectorResult,
  type InspectorSuccess,
  MAX_INPUT_CHARS,
  SAMPLE_REQUEST,
  inspectGraphQL,
} from "./logic";

function expectOk(result: InspectorResult): InspectorSuccess {
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(result.error);
  return result;
}

describe("graphql-query-inspector logic", () => {
  it("decodes a minified GraphQL-over-HTTP body and formats it", () => {
    const result = expectOk(inspectGraphQL(SAMPLE_REQUEST));

    expect(result.request.mode).toBe("http-payload");
    expect(result.request.operationName).toBe("TeamOverview");
    expect(result.request.variablesFromPayload).toBe(true);
    expect(result.formatted).toContain("query TeamOverview($teamId: ID!, $limit: Int = 10");
    expect(result.formatted).toContain("activeTasks: tasks @include(if: $withTasks)");
    expect(result.formatted).toContain("fragment MemberCard on User");
    expect(result.stats.fieldCount).toBe(11);
    expect(result.stats.maxDepth).toBe(4);
    expect(result.stats.astNodeCount).toBe(43);
    expect(result.analysis.counts.errors).toBe(0);
    expect(result.analysis.bindings.map((binding) => binding.status)).toEqual(["ok", "ok", "ok"]);
  });

  it("formats a raw shorthand query and ignores commas and comments", () => {
    const result = expectOk(inspectGraphQL("query { user(id: 1) { id, name # comment\n } }"));

    expect(result.formatted).toContain("query {");
    expect(result.formatted).toContain("user(id: 1)");
    expect(result.formatted).not.toContain("# comment");
    expect(result.request.mode).toBe("document");
    expect(result.astJson).toContain('"kind": "OperationDefinition"');
  });

  it("preserves Unicode and block strings through the printer", () => {
    const query = [
      "query Search($term: String!) {",
      '  search(text: $term, label: "नमस्ते 🚀", note: """line one',
      '    line two""") {',
      "    id",
      "  }",
      "}",
    ].join("\n");
    const result = expectOk(inspectGraphQL(query, '{"term":"नमस्ते 🚀"}'));

    expect(result.formatted).toContain("नमस्ते 🚀");
    expect(result.formatted).toContain('"""line one');
    expect(result.astJson).toContain("नमस्ते 🚀");
    expect(result.variablesJson).toContain("नमस्ते 🚀");
  });

  it("returns a clear error for empty input", () => {
    const result = inspectGraphQL("   ");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("Input is empty");
  });

  it("reports the line and column of a malformed operation", () => {
    const result = inspectGraphQL("query {\n  user(id: ) {\n    id\n  }\n}");
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.line).toBe(2);
      expect(result.column).toBeGreaterThan(10);
      expect(result.error).toContain("Line 2, Col");
      expect(result.snippet).toContain("user(id: )");
    }
  });

  it("reports unterminated strings at the opening quote", () => {
    const result = inspectGraphQL('query { user(name: "open) { id } }');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain("Unterminated string");
      expect(result.line).toBe(1);
    }
  });

  it("flags a missing required variable without failing the parse", () => {
    const result = expectOk(
      inspectGraphQL("query GetUser($id: ID!) { user(id: $id) { id } }", "{}"),
    );

    expect(result.analysis.bindings).toHaveLength(1);
    expect(result.analysis.bindings[0].status).toBe("missing");
    expect(result.analysis.counts.errors).toBe(1);
    expect(result.analysis.diagnostics[0].code).toBe("missing-required-variable");
    expect(result.checksReport).toContain('Required variable "$id" is missing');
  });

  it("detects scalar type mismatches and the signed 32-bit Int limit", () => {
    const query =
      "query Page($limit: Int!, $enabled: Boolean!) { feed(limit: $limit, on: $enabled) { id } }";
    const result = expectOk(inspectGraphQL(query, '{"limit":2147483648,"enabled":"true"}'));

    expect(result.analysis.bindings.map((binding) => binding.status)).toEqual([
      "type-error",
      "type-error",
    ]);
    expect(result.analysis.bindings[0].message).toContain("signed 32-bit");
    expect(result.analysis.bindings[1].message).toContain("expected Boolean");
    expect(result.analysis.counts.errors).toBe(2);
  });

  it("warns when a single value is coerced into a list", () => {
    const result = expectOk(
      inspectGraphQL(
        "query Tags($tags: [String!]!) { posts(tags: $tags) { id } }",
        '{"tags":"graphql"}',
      ),
    );

    expect(result.analysis.bindings[0].status).toBe("coerced");
    expect(result.analysis.counts.warnings).toBe(1);
    expect(result.analysis.diagnostics[0].code).toBe("variable-list-coercion");
  });

  it("marks custom input types as unchecked instead of guessing a schema", () => {
    const result = expectOk(
      inspectGraphQL(
        "query Create($input: UserInput!) { createUser(input: $input) { id } }",
        '{"input":{"email":"dev@example.com"}}',
      ),
    );

    expect(result.analysis.bindings[0].status).toBe("unchecked");
    expect(result.analysis.counts.infos).toBe(1);
    expect(result.analysis.diagnostics[0].code).toBe("variable-custom-type");
  });

  it("reports undefined, unused, and undeclared variables together", () => {
    const result = expectOk(
      inspectGraphQL(
        "query Account($id: ID!, $unused: String) { user(id: $id, token: $token) { id } }",
        '{"id":"u_1","extra":true}',
      ),
    );

    expect(result.analysis.operations[0].undefinedVariables).toEqual(["token"]);
    expect(result.analysis.operations[0].unusedVariables).toEqual(["unused"]);
    expect(result.analysis.undeclaredVariables).toEqual(["extra"]);
    expect(result.analysis.diagnostics.some((item) => item.code === "undefined-variable")).toBe(
      true,
    );
    const unusedDiagnostics = result.analysis.diagnostics.filter(
      (item) => item.code === "unused-variable",
    );
    expect(unusedDiagnostics).toHaveLength(1);
    expect(unusedDiagnostics[0].severity).toBe("error");
    expect(result.analysis.diagnostics.some((item) => item.code === "undeclared-variable")).toBe(
      true,
    );
  });

  it("tracks fragment usage and reports an unused fragment as an error", () => {
    const query = [
      "query Team { team { ...Header } }",
      "fragment Header on Team { id name }",
      "fragment Orphan on Team { slug }",
    ].join("\n");
    const result = expectOk(inspectGraphQL(query));

    const header = result.analysis.fragments.find((fragment) => fragment.name === "Header");
    const orphan = result.analysis.fragments.find((fragment) => fragment.name === "Orphan");
    expect(header?.usedBy).toEqual(["Team"]);
    expect(header?.unused).toBe(false);
    expect(orphan?.unused).toBe(true);
    const unusedFragmentDiagnostics = result.analysis.diagnostics.filter(
      (item) => item.code === "unused-fragment",
    );
    expect(unusedFragmentDiagnostics).toHaveLength(1);
    expect(unusedFragmentDiagnostics[0].severity).toBe("error");
  });

  it("detects fragment cycles without recursing forever", () => {
    const query = [
      "query Loop { viewer { ...A } }",
      "fragment A on User { id ...B }",
      "fragment B on User { name ...A }",
    ].join("\n");
    const result = expectOk(inspectGraphQL(query));

    expect(result.analysis.diagnostics.some((item) => item.code === "fragment-cycle")).toBe(true);
    expect(result.formatted).toContain("fragment A on User");
  });

  it("selects an operation by name and reports a bogus operationName", () => {
    const query = ["query First { viewer { id } }", "query Second { viewer { name } }"].join("\n");

    const auto = expectOk(inspectGraphQL(query));
    expect(auto.analysis.selectedOperationIndex).toBe(0);
    expect(auto.analysis.diagnostics.some((item) => item.code === "operation-name-missing")).toBe(
      true,
    );

    const selected = expectOk(inspectGraphQL(query, "", { operationName: "Second" }));
    expect(selected.analysis.selectedOperationIndex).toBe(1);

    const bogus = expectOk(inspectGraphQL(query, "", { operationName: "Third" }));
    expect(
      bogus.analysis.diagnostics.some((item) => item.code === "operation-name-not-found"),
    ).toBe(true);
  });

  it("decodes a URL-encoded GET request", () => {
    const query =
      "query Viewer($withName: Boolean!) { viewer { id name @include(if: $withName) } }";
    const body = new URLSearchParams({
      query,
      variables: '{"withName":true}',
      operationName: "Viewer",
    }).toString();
    const result = expectOk(inspectGraphQL(body));

    expect(result.request.mode).toBe("url-encoded");
    expect(result.request.operationName).toBe("Viewer");
    expect(result.analysis.bindings[0].provided).toBe(true);
    expect(result.formatted).toContain("@include(if: $withName)");
  });

  it("decodes a JSON string containing a query", () => {
    const result = expectOk(inspectGraphQL(JSON.stringify("query Viewer { viewer { id } }")));
    expect(result.request.mode).toBe("json-string");
    expect(result.formatted).toContain("query Viewer");
  });

  it("reports malformed request JSON and persisted-query bodies", () => {
    const malformed = inspectGraphQL('{"query": "query { viewer { id } }"');
    expect(malformed.ok).toBe(false);
    if (!malformed.ok) expect(malformed.error).toContain("not valid JSON");

    const persisted = inspectGraphQL(
      '{"extensions":{"persistedQuery":{"sha256Hash":"abc"}},"operationName":"Viewer"}',
    );
    expect(persisted.ok).toBe(false);
    if (!persisted.ok) expect(persisted.error).toContain("Persisted-query");
  });

  it("honors indentation and location options", () => {
    const query = "query Viewer { viewer { id } }";
    const four = expectOk(inspectGraphQL(query, "", { indent: 4 }));
    expect(four.formatted).toContain("\n    viewer {");

    const tabbed = expectOk(inspectGraphQL(query, "", { indent: "\t" }));
    expect(tabbed.formatted).toContain("\n\tviewer {");

    const noLocations = expectOk(inspectGraphQL(query, "", { includeLocations: false }));
    expect(noLocations.astJson).not.toContain('"loc"');
  });

  it("surfaces invalid variables JSON without losing the formatted query", () => {
    const result = expectOk(inspectGraphQL("query Viewer { viewer { id } }", '{"include": true,}'));

    expect(result.formatted).toContain("query Viewer");
    expect(result.variablesJsonError).not.toBeNull();
    expect(result.analysis.counts.errors).toBe(1);
    expect(result.analysis.diagnostics[0].code).toBe("variables-json");
  });

  it("rejects inputs beyond the safe character limit", () => {
    const result = inspectGraphQL("a".repeat(MAX_INPUT_CHARS + 1));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("too large");
  });

  it("handles a deep but valid selection set and reports its depth", () => {
    const query = `query Deep { ${"node { ".repeat(40)}id${" }".repeat(40)} }`;
    const result = expectOk(inspectGraphQL(query));
    expect(result.stats.maxDepth).toBe(41);
    expect(result.analysis.counts.errors).toBe(0);
  });
});
