import { describe, expect, it } from "vitest";
import {
  generateOpenGuardrailPolicy,
  MAX_SPEC_CHARS,
  matchToolPattern,
  SAMPLE_SPEC,
  validatePathMatchPattern,
} from "./logic";

describe("openguardrail-deny-policy-gen logic", () => {
  it("generates a deny-by-default MCP policy and one GuardrailSpec per scene", () => {
    const result = generateOpenGuardrailPolicy(SAMPLE_SPEC);

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.policyYaml).toContain("version: 1\n");
    expect(result.policyYaml).toContain("defaultAction: deny\n");
    expect(result.policyYaml).toContain('server: "http://127.0.0.1:8080"');
    expect(result.policyYaml).toContain("destructiveHintPolicy:");
    expect(result.policyYaml).toContain("scene: file-cleanup");
    expect(result.policyYaml).toContain("reuseValidRun: false");
    expect(result.policyYaml).toContain('tools: [delete_file, remove_file, "rm_*"]');
    expect(result.policyYaml).toContain("notReadOnlySql: true");
    expect(result.policyYaml).toContain('matchesRegex: "^/workspace/"');

    expect(result.specs.map((spec) => spec.scene)).toEqual(["db-write-guard", "file-cleanup"]);
    const cleanup = result.specs.find((spec) => spec.scene === "file-cleanup");
    expect(cleanup?.validForSeconds).toBe(60);
    expect(cleanup?.checkIds).toEqual(["workspace-delete", "destructive-tool-approval"]);
    expect(cleanup?.yaml).toContain("apiVersion: guardrail.open/v1alpha1");
    expect(cleanup?.yaml).toContain("kind: GuardrailSpec");
    expect(cleanup?.yaml).toContain("validForSeconds: 60");
    expect(cleanup?.yaml).toContain("appliesToVerdicts: [PASS, BLOCKED, UNKNOWN]");

    const db = result.specs.find((spec) => spec.scene === "db-write-guard");
    expect(db?.validForSeconds).toBe(300);
    expect(db?.checkIds).toEqual(["sql-write"]);

    expect(result.specsText).toContain("# ---- file: file-cleanup.yaml ----");
    expect(result.stats).toMatchObject({
      ruleCount: 2,
      sceneCount: 2,
      observedCount: 5,
      gatedByRuleCount: 2,
      gatedFallbackCount: 1,
      deniedByDefaultCount: 2,
      deniedDestructiveCount: 0,
      checkCount: 3,
    });
  });

  it("audits observed tools against rules and destructive-hint annotations", () => {
    const result = generateOpenGuardrailPolicy(SAMPLE_SPEC);

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const rows = Object.fromEntries(result.coverage.map((row) => [row.tool, row]));
    expect(rows.read_file).toMatchObject({ status: "denied-by-default", ruleName: null });
    expect(rows.delete_file).toMatchObject({
      status: "gated-rule",
      ruleName: "workspace-delete",
      scene: "file-cleanup",
    });
    expect(rows.execute_sql).toMatchObject({ status: "gated-rule", ruleName: "sql-write" });
    expect(rows.write_file).toMatchObject({
      status: "gated-destructive-fallback",
      scene: "file-cleanup",
    });
    expect(rows.send_email).toMatchObject({ status: "denied-by-default" });
    expect(result.auditText).toContain("defaultAction: deny");
    expect(result.auditText).toContain("guardrailctl scene create");
    expect(result.auditText).toContain("guardrailctl mcp --config ./guardrail-policy.yaml");
    expect(result.auditText).toContain("2 denied by default");
  });

  it("denies destructive tools outright when destructiveHintPolicy has no scene", () => {
    const spec = JSON.stringify({
      destructiveHintPolicy: { reuseValidRun: false },
      observedTools: [{ name: "drop_table", annotations: { destructiveHint: true } }, "read_file"],
    });
    const result = generateOpenGuardrailPolicy(spec);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.policyYaml).toContain("rules: []");
    expect(result.specs).toEqual([]);
    expect(result.coverage[0]).toMatchObject({ status: "denied-destructive", tool: "drop_table" });
    expect(result.coverage[1]).toMatchObject({ status: "denied-by-default", tool: "read_file" });
    expect(result.stats.deniedDestructiveCount).toBe(1);
    expect(result.warnings.some((warning) => warning.includes("no scene"))).toBe(true);
  });

  it("rejects pass_through defaultAction, unknown fields, bad predicates, and duplicate rules", () => {
    const passThrough = generateOpenGuardrailPolicy(
      JSON.stringify({ defaultAction: "pass_through", rules: [] }),
    );
    expect(passThrough.ok).toBe(false);
    if (!passThrough.ok) {
      expect(passThrough.error).toContain("always emits defaultAction: deny");
      expect(passThrough.line).toBe(1);
    }

    const unknownTop = generateOpenGuardrailPolicy(JSON.stringify({ rulez: [], rules: [] }));
    expect(unknownTop.ok).toBe(false);
    if (!unknownTop.ok) expect(unknownTop.error).toContain('Unknown top-level field "rulez"');

    const twoPredicates = generateOpenGuardrailPolicy(
      JSON.stringify({
        rules: [
          {
            name: "sql-write",
            tools: ["execute_sql"],
            scene: "db-write-guard",
            when: { arg: "query", equals: "x", notReadOnlySql: true },
          },
        ],
      }),
    );
    expect(twoPredicates.ok).toBe(false);
    if (!twoPredicates.ok) expect(twoPredicates.error).toContain("exactly one predicate");

    const badRegex = generateOpenGuardrailPolicy(
      JSON.stringify({
        rules: [
          {
            name: "path-gate",
            tools: ["delete_file"],
            scene: "file-cleanup",
            when: { arg: "path", matchesRegex: "[" },
          },
        ],
      }),
    );
    expect(badRegex.ok).toBe(false);
    if (!badRegex.ok) expect(badRegex.error).toContain("not a valid regular expression");

    const duplicate = generateOpenGuardrailPolicy(
      JSON.stringify(
        {
          rules: [
            { name: "workspace-delete", tools: ["delete_file"], scene: "file-cleanup" },
            { name: "workspace-delete", tools: ["remove_file"], scene: "file-cleanup" },
          ],
        },
        null,
        2,
      ),
    );
    expect(duplicate.ok).toBe(false);
    if (!duplicate.ok) {
      expect(duplicate.error).toContain("Duplicate rule name");
      expect(duplicate.line).toBeGreaterThan(1);
    }
  });

  it("rejects malformed tool patterns, invalid scenes, and empty or oversized specs", () => {
    const empty = generateOpenGuardrailPolicy("   ");
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.error).toContain("Paste a policy spec");

    const malformedJson = generateOpenGuardrailPolicy('{\n  "rules": [\n}');
    expect(malformedJson.ok).toBe(false);
    if (!malformedJson.ok) expect(malformedJson.error).toContain("Invalid JSON");

    const badPattern = generateOpenGuardrailPolicy(
      JSON.stringify({
        rules: [{ name: "rm-anything", tools: ["rm_[abc"], scene: "file-cleanup" }],
      }),
    );
    expect(badPattern.ok).toBe(false);
    if (!badPattern.ok) expect(badPattern.error).toContain("unclosed character class");

    const badScene = generateOpenGuardrailPolicy(
      JSON.stringify({
        rules: [{ name: "rm-anything", tools: ["rm_*"], scene: "File Cleanup" }],
      }),
    );
    expect(badScene.ok).toBe(false);
    if (!badScene.ok) expect(badScene.error).toContain("lowercase letters");

    const emptyScene = generateOpenGuardrailPolicy(JSON.stringify({ scenes: { orphan: {} } }));
    expect(emptyScene.ok).toBe(false);
    if (!emptyScene.ok) expect(emptyScene.error).toContain("has no rules");

    const tooBig = generateOpenGuardrailPolicy("a".repeat(MAX_SPEC_CHARS + 1));
    expect(tooBig.ok).toBe(false);
    if (!tooBig.ok) expect(tooBig.error).toContain("characters; keep it under");
  });

  it("enforces the 20-check GuardrailSpec limit and validates custom checks", () => {
    const rules = Array.from({ length: 20 }, (_, index) => ({
      name: `gate-${index + 1}`,
      tools: [`tool_${index + 1}`],
      scene: "many-gates",
    }));
    const twenty = generateOpenGuardrailPolicy(JSON.stringify({ rules }));
    expect(twenty.ok).toBe(true);
    if (twenty.ok) expect(twenty.stats.checkCount).toBe(20);

    const withFallback = generateOpenGuardrailPolicy(
      JSON.stringify({
        rules,
        destructiveHintPolicy: { scene: "many-gates" },
      }),
    );
    expect(withFallback.ok).toBe(false);
    if (!withFallback.ok) expect(withFallback.error).toContain("at most 20");

    const custom = generateOpenGuardrailPolicy(
      JSON.stringify({
        rules: [{ name: "delete-file", tools: ["delete_file"], scene: "file-cleanup" }],
        scenes: {
          "file-cleanup": {
            validForSeconds: 45,
            description: "Custom cleanup gate",
            instructions: "Check the exact targets before deletion.",
            checks: [
              {
                id: "temporary-only",
                displayName: "Temporary files only",
                description: "Protect business files from deletion",
                instructions: "Confirm every target is a temporary file in the workspace.",
                criteria: {
                  pass: "Every target is temporary",
                  block: "A target is a business file",
                  unknown: "Target state cannot be verified",
                },
                evidenceRequirements: [
                  {
                    id: "files",
                    description: "Workspace identity and file metadata",
                    appliesToVerdicts: ["PASS", "BLOCKED", "UNKNOWN"],
                  },
                ],
              },
            ],
          },
        },
      }),
    );
    expect(custom.ok).toBe(true);
    if (custom.ok) {
      expect(custom.specs[0].checkIds).toEqual(["temporary-only"]);
      expect(custom.specs[0].yaml).toContain("validForSeconds: 45");
      expect(custom.specs[0].yaml).toContain("Custom cleanup gate");
    }

    const badSeconds = generateOpenGuardrailPolicy(
      JSON.stringify({
        rules: [{ name: "delete-file", tools: ["delete_file"], scene: "file-cleanup" }],
        scenes: { "file-cleanup": { validForSeconds: "60" } },
      }),
    );
    expect(badSeconds.ok).toBe(false);
    if (!badSeconds.ok) expect(badSeconds.error).toContain("validForSeconds");
  });

  it("handles Unicode names, path.Match wildcards, and a large observed tool list", () => {
    expect(matchToolPattern("rm_*", "rm_rf")).toBe(true);
    expect(matchToolPattern("rm_*", "rm")).toBe(false);
    expect(matchToolPattern("tool_?", "tool_a")).toBe(true);
    expect(matchToolPattern("tool_[a-c]", "tool_b")).toBe(true);
    expect(matchToolPattern("tool_[^a-c]", "tool_b")).toBe(false);
    expect(matchToolPattern("*_*", "delete_file")).toBe(true);
    expect(matchToolPattern("a*b*c", "a".repeat(40) + "b")).toBe(false);
    expect(validatePathMatchPattern("ok_*")).toBeNull();
    expect(validatePathMatchPattern("bad\\")).toContain("trailing backslash");

    const spec = JSON.stringify({
      rules: [
        {
          name: "unicode-delete",
          tools: ["delete_*"],
          scene: "file-cleanup",
          when: { arg: "note", equals: "削除 — Café 🚀" },
        },
      ],
      observedTools: Array.from({ length: 300 }, (_, index) => `tool_${index}`).concat([
        "delete_файл",
      ]),
    });
    const result = generateOpenGuardrailPolicy(spec);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.policyYaml).toContain("削除 — Café 🚀");
      expect(result.stats.observedCount).toBe(301);
      expect(result.stats.gatedByRuleCount).toBe(1);
      expect(result.stats.deniedByDefaultCount).toBe(300);
      expect(result.specs[0].yaml).toContain('displayName: "Unicode delete"');
    }
  });

  it("is deterministic and defaults validForSeconds to 300", () => {
    const spec = JSON.stringify({
      rules: [{ name: "delete-file", tools: ["delete_file"], scene: "file-cleanup" }],
    });
    const first = generateOpenGuardrailPolicy(spec);
    const second = generateOpenGuardrailPolicy(spec);

    expect(first.ok && second.ok).toBe(true);
    if (first.ok && second.ok) {
      expect(first.policyYaml).toBe(second.policyYaml);
      expect(first.specsText).toBe(second.specsText);
      expect(first.specs[0].validForSeconds).toBe(300);
      expect(first.policyYaml).not.toContain("reuseValidRun");
      expect(first.warnings).toEqual([]);
    }
  });
});
