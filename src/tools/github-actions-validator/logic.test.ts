import { describe, expect, it } from "vitest";
import { MAX_INPUT_BYTES, SAMPLE_INPUT, validateWorkflow } from "./logic";

function codes(result: ReturnType<typeof validateWorkflow>): string[] {
  if (!result.ok) return [];
  return result.issues.map((issue) => issue.code);
}

const MINIMAL_VALID = `on: push
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - run: echo hello
`;

describe("validateWorkflow", () => {
  it("validates the sample workflow with one write-all warning", () => {
    const result = validateWorkflow(SAMPLE_INPUT);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.valid).toBe(true);
    expect(result.issues).toHaveLength(1);
    expect(result.issues[0].code).toBe("permissions_write_all");
    expect(result.issues[0].severity).toBe("warning");
    expect(result.issues[0].line).toBe(10);
    expect(result.stats).toMatchObject({
      jobCount: 3,
      stepCount: 8,
      eventCount: 3,
      errorCount: 0,
      warningCount: 1,
      truncated: false,
    });
    expect(result.report).toContain("GitHub Actions workflow: VALID (with warnings)");
    expect(result.report).toContain("permissions_write_all");
  });

  it("accepts a minimal valid workflow with zero issues", () => {
    const result = validateWorkflow(MINIMAL_VALID);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.valid).toBe(true);
    expect(result.issues).toEqual([]);
    expect(result.stats).toMatchObject({
      jobCount: 1,
      stepCount: 1,
      eventCount: 1,
      errorCount: 0,
      warningCount: 0,
    });
    expect(result.report).toContain("GitHub Actions workflow: VALID");
    expect(result.report).toContain("No errors or warnings found.");
  });

  it("supports indentless sequences, CRLF, document markers, and comments", () => {
    const yaml =
      "---\r\n# workflow comment\r\non: [push, pull_request,]\r\njobs:\r\n  build:\r\n    runs-on: ubuntu-latest\r\n    steps:\r\n    - uses: actions/checkout@v4\r\n    # comment between steps\r\n    - run: echo hi\r\n...\r\n";
    const result = validateWorkflow(yaml);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.issues).toEqual([]);
    expect(result.valid).toBe(true);
    expect(result.stats.jobCount).toBe(1);
    expect(result.stats.stepCount).toBe(2);
  });

  it("rejects empty, whitespace-only, comment-only, and oversized inputs", () => {
    const empty = validateWorkflow("");
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.code).toBe("empty_input");

    const whitespace = validateWorkflow("   \n\t\n");
    expect(whitespace.ok).toBe(false);
    if (!whitespace.ok) expect(whitespace.code).toBe("empty_input");

    const comments = validateWorkflow("# just a comment\n---\n");
    expect(comments.ok).toBe(false);
    if (!comments.ok) expect(comments.code).toBe("empty_workflow");

    const oversized = validateWorkflow("a".repeat(MAX_INPUT_BYTES + 1));
    expect(oversized.ok).toBe(false);
    if (!oversized.ok) expect(oversized.code).toBe("input_too_large");

    const multibyte = validateWorkflow(`# ${"é".repeat(150_000)}`);
    expect(multibyte.ok).toBe(false);
    if (!multibyte.ok) expect(multibyte.code).toBe("input_too_large");
  });

  it("reports YAML syntax errors with line and column hints", () => {
    const tab = validateWorkflow("on: push\njobs:\n\tbuild:\n\t\truns-on: ubuntu-latest\n");
    expect(tab.ok).toBe(true);
    if (tab.ok) {
      expect(tab.valid).toBe(false);
      expect(tab.issues[0]).toMatchObject({
        code: "yaml_tab_indent",
        line: 3,
        column: 1,
        severity: "error",
      });
      expect(tab.issues[0].hint).toContain("spaces");
      expect(tab.report).toContain("line 3, col 1");
    }

    const duplicate = validateWorkflow(
      "on: push\njobs:\n  build:\n    runs-on: ubuntu-latest\n    runs-on: ubuntu-22.04\n    steps:\n      - run: echo hi\n",
    );
    expect(duplicate.ok).toBe(true);
    if (duplicate.ok) {
      expect(duplicate.issues.map((issue) => issue.code)).toEqual(["yaml_duplicate_key"]);
      expect(duplicate.issues[0].line).toBe(5);
      expect(duplicate.issues[0].message).toContain("runs-on");
    }

    const unterminated = validateWorkflow('name: "CI\non: push\njobs: {}\n');
    expect(unterminated.ok).toBe(true);
    if (unterminated.ok) {
      expect(unterminated.issues[0]).toMatchObject({
        code: "yaml_unterminated_quote",
        line: 1,
        column: 7,
      });
    }

    const colon = validateWorkflow(
      'on: push\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo "Hello: world"\n',
    );
    expect(colon.ok).toBe(true);
    if (colon.ok) {
      expect(colon.issues[0].code).toBe("yaml_colon_in_plain");
      expect(colon.issues[0].line).toBe(6);
      expect(colon.issues[0].hint).toContain("block scalar");
    }

    const bang = validateWorkflow(
      "on: push\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n      - if: !cancelled()\n        run: echo hi\n",
    );
    expect(bang.ok).toBe(true);
    if (bang.ok) {
      expect(bang.issues[0].code).toBe("yaml_leading_bang");
      expect(bang.issues[0].hint).toContain("${{ !cancelled() }}");
    }

    const anchor = validateWorkflow(
      "on: push\nenv:\n  FOO: &shared bar\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo hi\n",
    );
    expect(anchor.ok).toBe(true);
    if (anchor.ok) {
      expect(anchor.issues[0].code).toBe("yaml_anchor_unsupported");
      expect(anchor.issues[0].line).toBe(3);
    }

    const unclosedFlow = validateWorkflow("on: [push, pull_request\njobs: {}\n");
    expect(unclosedFlow.ok).toBe(true);
    if (unclosedFlow.ok) {
      expect(unclosedFlow.issues[0].code).toBe("yaml_flow_unclosed");
      expect(unclosedFlow.issues[0].line).toBe(1);
    }

    const rootList = validateWorkflow("- uses: actions/checkout@v4\n");
    expect(rootList.ok).toBe(true);
    if (rootList.ok) expect(rootList.issues[0].code).toBe("yaml_root_type");

    const deepInline = validateWorkflow(`on: ${"[".repeat(45)}${"]".repeat(45)}\n`);
    expect(deepInline.ok).toBe(true);
    if (deepInline.ok) expect(deepInline.issues[0].code).toBe("yaml_too_deep");

    const trailing = validateWorkflow(
      "on: push\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo hi\nbad: line: here\n",
    );
    expect(trailing.ok).toBe(true);
    if (trailing.ok) expect(trailing.valid).toBe(false);
  });

  it("validates triggers, events, event filters, and workflow_dispatch inputs", () => {
    const missing = validateWorkflow(
      "jobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo hi\n",
    );
    expect(missing.ok).toBe(true);
    if (missing.ok) expect(codes(missing)).toContain("missing_on");

    const unknown = validateWorkflow(
      "on: pull-request\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo hi\n",
    );
    expect(unknown.ok).toBe(true);
    if (unknown.ok) {
      expect(unknown.issues[0].code).toBe("unknown_event");
      expect(unknown.issues[0].hint).toContain("pull_request");
    }

    const emptyOn = validateWorkflow(
      "on: []\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo hi\n",
    );
    expect(emptyOn.ok).toBe(true);
    if (emptyOn.ok) expect(codes(emptyOn)).toContain("on_empty_events");

    const conflict = validateWorkflow(
      "on:\n  push:\n    branches: [main]\n    branches-ignore: [legacy]\n    paths: [src/**]\n    branches-ignore: [x]\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo hi\n",
    );
    expect(conflict.ok).toBe(true);
    if (conflict.ok) expect(codes(conflict)).toContain("yaml_duplicate_key");

    const filters = validateWorkflow(
      "on:\n  push:\n    branches: [main]\n    branches-ignore: [legacy]\n    unknown-key: true\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo hi\n",
    );
    expect(filters.ok).toBe(true);
    if (filters.ok) {
      expect(codes(filters)).toEqual(
        expect.arrayContaining(["conflicting_event_filters", "unknown_event_key"]),
      );
    }

    const pullTypo = validateWorkflow(
      "on:\n  pull_request:\n    branches: main\n    tags: [v1]\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo hi\n",
    );
    expect(pullTypo.ok).toBe(true);
    if (pullTypo.ok) {
      expect(codes(pullTypo)).toEqual(
        expect.arrayContaining(["event_filter_type", "unknown_event_key"]),
      );
    }

    const dispatch = validateWorkflow(
      "on:\n  workflow_dispatch:\n    inputs:\n      env:\n        type: choice\n        options: []\n      flag:\n        type: bool\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo hi\n",
    );
    expect(dispatch.ok).toBe(true);
    if (dispatch.ok) {
      expect(codes(dispatch)).toEqual(
        expect.arrayContaining(["dispatch_choice_options", "dispatch_input_type_value"]),
      );
    }

    const reusable = validateWorkflow(
      "on:\n  workflow_call:\n    inputs:\n      version:\n        type: string\n        required: true\n    outputs:\n      digest:\n        value: ${{ jobs.build.outputs.digest }}\njobs:\n  build:\n    runs-on: ubuntu-latest\n    outputs:\n      digest: ${{ steps.sha.outputs.digest }}\n    steps:\n      - id: sha\n        run: echo sha\n",
    );
    expect(reusable.ok).toBe(true);
    if (reusable.ok) {
      expect(reusable.valid).toBe(true);
      expect(reusable.issues).toEqual([]);
    }
  });

  it("validates cron schedules, ranges, macros, and five-minute minimums", () => {
    const valid = validateWorkflow(
      "on:\n  schedule:\n    - cron: '0 17 * * 1-5'\n    - cron: '*/5 * * * *'\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo hi\n",
    );
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.valid).toBe(true);
      expect(valid.issues).toEqual([]);
    }

    const cases: Array<[string, string]> = [
      ["'0 17 * * 1-5 0'", "6 fields"],
      ["'*/0 * * * *'", "step"],
      ["'61 * * * *'", "minute"],
      ["'0 24 * * *'", "hour"],
      ["'0 0 * * 7'", "day of week"],
      ["'0 0 15-10 * *'", "starts after"],
      ["'0 0 * * ?'", "?"],
      ["'@daily'", "macro"],
    ];
    for (const [cron, fragment] of cases) {
      const result = validateWorkflow(
        `on:\n  schedule:\n    - cron: ${cron}\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo hi\n`,
      );
      expect(result.ok).toBe(true);
      if (!result.ok) continue;
      expect(result.valid).toBe(false);
      const issue = result.issues.find((entry) => entry.code === "invalid_cron");
      expect(issue, `expected invalid_cron for ${cron}`).toBeDefined();
      expect(issue?.message).toContain(fragment);
      expect(issue?.line).toBe(3);
    }

    const frequent = validateWorkflow(
      "on:\n  schedule:\n    - cron: '* * * * *'\n    - cron: '* * * * *'\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo hi\n",
    );
    expect(frequent.ok).toBe(true);
    if (frequent.ok) {
      expect(frequent.valid).toBe(true);
      expect(codes(frequent)).toEqual(
        expect.arrayContaining(["cron_too_frequent", "duplicate_schedule"]),
      );
    }

    const nonStringCron = validateWorkflow(
      "on:\n  schedule:\n    - cron: 12345\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo hi\n",
    );
    expect(nonStringCron.ok).toBe(true);
    if (nonStringCron.ok) expect(codes(nonStringCron)).toContain("cron_type");
  });

  it("checks jobs, steps, action references, and expressions", () => {
    const jobErrors = validateWorkflow(
      "on: push\npermisions: read-all\njobs:\n  build:\n    step: []\n    runs-on: [ubuntu-latest, ubuntu-latest]\n    timeout-minutes: 0\n    steps:\n      - uses: actions/checkout\n      - uses: actions/checkout@v4\n        run: echo both\n      - name: no action\n      - id: dup\n        uses: some/action@main\n        if: secrets.TOKEN == 'yes'\n      - id: dup\n        uses: ../outside\n      - run: echo ${{ github.sha\n",
    );
    expect(jobErrors.ok).toBe(true);
    if (jobErrors.ok) {
      expect(jobErrors.valid).toBe(false);
      expect(codes(jobErrors)).toEqual(
        expect.arrayContaining([
          "unknown_top_level_key",
          "unknown_job_key",
          "duplicate_runner_label",
          "invalid_timeout",
          "uses_missing_ref",
          "step_uses_and_run",
          "uses_unpinned_branch",
          "step_missing_action",
          "secrets_in_if",
          "duplicate_step_id",
          "uses_invalid_path",
          "expression_syntax",
        ]),
      );
      const suggestion = jobErrors.issues.find((issue) => issue.code === "unknown_top_level_key");
      expect(suggestion?.hint).toContain('"permissions"');
      const stepSuggestion = jobErrors.issues.find((issue) => issue.code === "unknown_job_key");
      expect(stepSuggestion?.hint).toContain('"steps"');
    }

    const missing = validateWorkflow("on: push\njobs:\n  1build:\n    timeout-minutes: -5\n");
    expect(missing.ok).toBe(true);
    if (missing.ok) {
      expect(codes(missing)).toEqual(
        expect.arrayContaining([
          "invalid_job_id",
          "missing_runs_on",
          "missing_steps",
          "invalid_timeout",
        ]),
      );
    }

    const complexStep = validateWorkflow(
      "on: push\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: docker://alpine:3.20\n      - uses: ./.github/actions/local\n      - uses: actions/checkout@v4\n        shell: bash\n      - run: echo hi\n        shell: bash -e {0}\n        working-directory: ./app\n        continue-on-error: maybe\n",
    );
    expect(complexStep.ok).toBe(true);
    if (complexStep.ok) {
      expect(codes(complexStep)).toEqual(
        expect.arrayContaining(["step_shell_without_run", "continue_on_error_type"]),
      );
      expect(codes(complexStep)).not.toContain("uses_missing_ref");
    }
  });

  it("detects needs errors, unknown references, and dependency cycles", () => {
    const cycle = validateWorkflow(
      "on: push\njobs:\n  a:\n    needs: c\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo a\n  b:\n    needs: a\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo b\n  c:\n    needs: b\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo c\n",
    );
    expect(cycle.ok).toBe(true);
    if (cycle.ok) {
      expect(cycle.valid).toBe(false);
      const issue = cycle.issues.find((entry) => entry.code === "needs_cycle");
      expect(issue).toBeDefined();
      expect(issue?.message).toContain("a -> c -> b -> a");
      expect(issue?.line).toBe(4);
    }

    const badNeeds = validateWorkflow(
      "on: push\njobs:\n  build:\n    needs: [build, lint, lint]\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo hi\n  test:\n    needs: missing\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo hi\n",
    );
    expect(badNeeds.ok).toBe(true);
    if (badNeeds.ok) {
      expect(codes(badNeeds)).toEqual(
        expect.arrayContaining(["needs_self", "needs_duplicate", "unknown_need"]),
      );
      const unknown = badNeeds.issues.find((issue) => issue.code === "unknown_need");
      expect(unknown?.hint).toContain("build");
    }

    const linear = validateWorkflow(
      "on: push\njobs:\n  lint:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo lint\n  test:\n    needs: lint\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo test\n  deploy:\n    needs: [lint, test]\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo deploy\n",
    );
    expect(linear.ok).toBe(true);
    if (linear.ok) expect(linear.valid).toBe(true);
  });

  it("validates reusable workflow jobs and rejects mixed job forms", () => {
    const reusable = validateWorkflow(
      "on: push\njobs:\n  call:\n    uses: octo-org/example-repo/.github/workflows/ci.yml@main\n    with:\n      environment: staging\n    secrets: inherit\n  local:\n    uses: ./.github/workflows/test.yml\n    secrets:\n      TOKEN: ${{ secrets.TOKEN }}\n",
    );
    expect(reusable.ok).toBe(true);
    if (reusable.ok) {
      expect(reusable.valid).toBe(true);
      expect(reusable.issues).toEqual([]);
      expect(reusable.stats.jobCount).toBe(2);
      expect(reusable.stats.stepCount).toBe(0);
    }

    const invalid = validateWorkflow(
      "on: push\njobs:\n  call:\n    uses: octo-org/example-repo/.github/workflows/ci.yml\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo hi\n  local:\n    uses: ./.github/workflows/ci.txt\n  plain:\n    runs-on: ubuntu-latest\n    with:\n      x: 1\n    secrets: inherit\n    steps:\n      - run: echo hi\n",
    );
    expect(invalid.ok).toBe(true);
    if (invalid.ok) {
      expect(codes(invalid)).toEqual(
        expect.arrayContaining([
          "reusable_uses_missing_ref",
          "job_uses_and_runs_on",
          "job_uses_and_steps",
          "reusable_uses_invalid_local",
          "job_with_without_uses",
          "job_secrets_without_uses",
        ]),
      );
    }
  });

  it("checks matrices, strategy limits, permissions, env, defaults, concurrency, containers, and environments", () => {
    const matrix = validateWorkflow(
      "on: push\njobs:\n  build:\n    runs-on: ubuntu-latest\n    strategy:\n      fail-fast: maybe\n      max-parallel: 0\n      matrix:\n        empty: []\n        big: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17]\n        other: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17]\n        include:\n          - extra: true\n    steps:\n      - run: echo hi\n",
    );
    expect(matrix.ok).toBe(true);
    if (matrix.ok) {
      expect(matrix.valid).toBe(false);
      expect(codes(matrix)).toEqual(
        expect.arrayContaining([
          "fail_fast_type",
          "max_parallel_invalid",
          "matrix_empty_vector",
          "matrix_too_large",
        ]),
      );
    }

    const misc = validateWorkflow(
      'on: push\npermissions:\n  contents: admin\n  bogus: read\n  id-token: read\n  models: write\nenv:\n  bad-name: 1\n  CONFIG: [1, 2]\ndefaults:\n  run:\n    shell: fish\nconcurrency:\n  cancel-in-progress: maybe\njobs:\n  build:\n    runs-on: ubuntu-20.04\n    timeout-minutes: 10\n    environment:\n      url: https://example.com\n    container:\n      ports: not-a-list\n      env: 42\n    services:\n      db:\n        image: ""\n    steps:\n      - run: echo hi\n',
    );
    expect(misc.ok).toBe(true);
    if (misc.ok) {
      expect(codes(misc)).toEqual(
        expect.arrayContaining([
          "invalid_permission_level",
          "unknown_permission_scope",
          "invalid_id_token_level",
          "invalid_models_level",
          "env_name_non_identifier",
          "env_value_type",
          "retired_runner_label",
          "environment_missing_name",
          "container_ports_type",
          "env_type",
          "container_image_type",
        ]),
      );
    }

    const concurrency = validateWorkflow(
      "on: push\nconcurrency:\n  cancel-in-progress: maybe\n  extra: true\ndefaults:\n  run:\n    shell: fish\n    working-directory: ''\njobs:\n  build:\n    runs-on: self-hosted\n    concurrency:\n      group: ''\n    steps:\n      - run: echo hi\n",
    );
    expect(concurrency.ok).toBe(true);
    if (concurrency.ok) {
      expect(codes(concurrency)).toEqual(
        expect.arrayContaining([
          "unknown_concurrency_key",
          "concurrency_missing_group",
          "custom_shell_missing_placeholder",
          "invalid_working_directory",
          "concurrency_group_type",
        ]),
      );
      expect(codes(concurrency)).not.toContain("unknown_runner_label");
    }
  });

  it("handles flow mappings, unicode, quoted special characters, and block-scalar tabs", () => {
    const yaml = `---
name: "Déploy 🚀 — café"
on:
  push:
    branches: ["release/**", 'main']
permissions: { contents: read, issues: read }
env:
  GREETING: "こんにちは # not a comment"
  QUOTED: 'it''s fine: really'
jobs:
  build:
    name: "Étape — build 🚀"
    runs-on: ubuntu-latest
    steps:
      - name: "Build: with colon and # hash"
        run: |
          echo "hello: world"
          printf 'café\\n'
          \tmake --version
`;
    const result = validateWorkflow(yaml);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.issues).toEqual([]);
    expect(result.valid).toBe(true);
    expect(result.stats.jobCount).toBe(1);
    expect(result.stats.stepCount).toBe(1);

    const duplicateFlow = validateWorkflow(
      "on: push\npermissions: { contents: read, contents: write }\njobs: {}\n",
    );
    expect(duplicateFlow.ok).toBe(true);
    if (duplicateFlow.ok) {
      expect(duplicateFlow.issues[0].code).toBe("yaml_duplicate_key");
      expect(duplicateFlow.issues[0].message).toContain("contents");
    }

    const unicodeId = validateWorkflow(
      "on: push\njobs:\n  déploy:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo hi\n",
    );
    expect(unicodeId.ok).toBe(true);
    if (unicodeId.ok) expect(codes(unicodeId)).toContain("invalid_job_id");
  });

  it("stays fast on long needs chains and caps issue output", () => {
    const chain: string[] = ["on: push", "jobs:"];
    const count = 400;
    for (let i = 0; i < count; i++) {
      chain.push(`  job_${i}:`);
      if (i > 0) chain.push(`    needs: job_${i - 1}`);
      chain.push("    runs-on: ubuntu-latest");
      chain.push("    steps:");
      chain.push("      - run: echo ok");
    }
    const started = Date.now();
    const result = validateWorkflow(chain.join("\n"));
    expect(Date.now() - started).toBeLessThan(2000);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.valid).toBe(true);
      expect(result.stats.jobCount).toBe(count);
      expect(result.stats.stepCount).toBe(count);
    }

    const noisy: string[] = ["on: push", "jobs:"];
    for (let i = 0; i < 130; i++) {
      noisy.push(`  bad_${i}: {}`);
    }
    const capped = validateWorkflow(noisy.join("\n"));
    expect(capped.ok).toBe(true);
    if (capped.ok) {
      expect(capped.valid).toBe(false);
      expect(capped.issues).toHaveLength(200);
      expect(capped.stats.truncated).toBe(true);
      expect(capped.report).toContain("only the first 200 issues are shown");
    }
  });
});
