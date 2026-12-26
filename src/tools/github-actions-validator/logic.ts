import { validateWorkflowSemantics } from "./semantics.ts";
import {
  IssueCollector,
  MAX_ISSUES,
  type WorkflowIssue,
  type WorkflowStats,
} from "./semantics-context.ts";
import { parseWorkflowYaml, YamlError } from "./yaml-parser.ts";

export { type CronValidation, validateCronExpression } from "./cron.ts";
export {
  type IssueSeverity,
  MAX_ISSUES,
  type WorkflowIssue,
  type WorkflowStats,
} from "./semantics-context.ts";

export const MAX_INPUT_BYTES = 262_144;

export type WorkflowValidationResult =
  | {
      ok: true;
      valid: boolean;
      issues: WorkflowIssue[];
      stats: WorkflowStats;
      report: string;
    }
  | {
      ok: false;
      error: string;
      code?: string;
    };

export const SAMPLE_INPUT = `name: CI

on:
  push:
    branches: [main]
  pull_request:
    branches: [main]
  workflow_dispatch:

permissions: write-all

env:
  NODE_VERSION: "22"

jobs:
  lint:
    name: Lint and test
    runs-on: ubuntu-latest
    timeout-minutes: 15
    strategy:
      fail-fast: false
      matrix:
        node: [20, 22]
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: \${{ matrix.node }}
          cache: pnpm
      - run: corepack pnpm install --frozen-lockfile
      - name: Run lint and tests
        run: pnpm lint && pnpm test

  build:
    needs: lint
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - name: Build site
        run: |
          corepack pnpm install --frozen-lockfile
          corepack pnpm build

  release:
    if: github.ref == 'refs/heads/main' && github.event_name == 'push'
    needs: [lint, build]
    runs-on: ubuntu-latest
    environment:
      name: production
      url: https://example.com
    steps:
      - uses: actions/checkout@v4
      - name: Publish
        run: echo "Release from \${{ github.sha }}"
        env:
          DEPLOY_TOKEN: \${{ secrets.DEPLOY_TOKEN }}
`;

function buildReport(issues: WorkflowIssue[], stats: WorkflowStats, valid: boolean): string {
  const status = valid ? (stats.warningCount > 0 ? "VALID (with warnings)" : "VALID") : "INVALID";
  const lines: string[] = ["GitHub Actions workflow: " + status];
  lines.push(
    `Summary: ${stats.errorCount} error${stats.errorCount === 1 ? "" : "s"}, ${stats.warningCount} warning${stats.warningCount === 1 ? "" : "s"} · ${stats.jobCount} job${stats.jobCount === 1 ? "" : "s"} · ${stats.stepCount} step${stats.stepCount === 1 ? "" : "s"} · ${stats.eventCount} trigger${stats.eventCount === 1 ? "" : "s"} · ${stats.lineCount} line${stats.lineCount === 1 ? "" : "s"} · ${stats.inputBytes} B`,
  );
  if (stats.truncated) {
    lines.push(`Note: only the first ${MAX_ISSUES} issues are shown.`);
  }
  lines.push("");

  if (issues.length === 0) {
    lines.push(
      "No errors or warnings found. Triggers, jobs, steps, expressions, and cron schedules pass the built-in checks.",
    );
    return lines.join("\n");
  }

  issues.forEach((issue, index) => {
    const location =
      issue.line !== undefined
        ? `line ${issue.line}${issue.column !== undefined ? `, col ${issue.column}` : ""}`
        : "workflow";
    const label = issue.severity === "error" ? "ERROR" : "WARNING";
    const pathSuffix = issue.path ? ` (${issue.path})` : "";
    lines.push(`${index + 1}. [${label}] ${location}${pathSuffix} — ${issue.code}`);
    lines.push(`   ${issue.message}`);
    if (issue.hint) lines.push(`   Fix: ${issue.hint}`);
  });

  return lines.join("\n");
}

export function validateWorkflow(input: string): WorkflowValidationResult {
  if (typeof input !== "string") {
    return { ok: false, error: "Input must be a string of workflow YAML.", code: "invalid_input" };
  }
  if (input.trim() === "") {
    return {
      ok: false,
      error: "Input is empty. Paste a GitHub Actions workflow YAML file to validate.",
      code: "empty_input",
    };
  }

  const inputBytes = new TextEncoder().encode(input).byteLength;
  if (inputBytes > MAX_INPUT_BYTES) {
    return {
      ok: false,
      error: `Input is ${inputBytes} bytes, over the ${MAX_INPUT_BYTES}-byte (256 KB) limit. Split the workflow or remove generated blocks.`,
      code: "input_too_large",
    };
  }

  const lineCount = input.replace(/\r\n?/g, "\n").split("\n").length;

  let parsed: ReturnType<typeof parseWorkflowYaml>;
  try {
    parsed = parseWorkflowYaml(input);
  } catch (error) {
    if (error instanceof YamlError) {
      const issue: WorkflowIssue = {
        severity: "error",
        code: error.code,
        message: error.message,
      };
      if (error.line !== undefined) issue.line = error.line;
      if (error.column !== undefined) issue.column = error.column;
      if (error.hint) issue.hint = error.hint;
      const stats: WorkflowStats = {
        inputBytes,
        lineCount,
        jobCount: 0,
        stepCount: 0,
        eventCount: 0,
        errorCount: 1,
        warningCount: 0,
        truncated: false,
      };
      return {
        ok: true,
        valid: false,
        issues: [issue],
        stats,
        report: buildReport([issue], stats, false),
      };
    }
    return {
      ok: false,
      error: "Could not parse this YAML. Check for unsupported syntax and try again.",
      code: "parse_failed",
    };
  }

  if (parsed.empty) {
    return {
      ok: false,
      error:
        "No workflow YAML found. Paste a workflow file with top-level keys such as on: and jobs:.",
      code: "empty_workflow",
    };
  }

  const collector = new IssueCollector(parsed.locations);
  const counts = validateWorkflowSemantics(parsed.value as Record<string, unknown>, collector);
  const issues = [...collector.issues].sort((a, b) => {
    const lineA = a.line ?? Number.MAX_SAFE_INTEGER;
    const lineB = b.line ?? Number.MAX_SAFE_INTEGER;
    if (lineA !== lineB) return lineA - lineB;
    const columnA = a.column ?? 0;
    const columnB = b.column ?? 0;
    return columnA - columnB;
  });
  let errorCount = 0;
  let warningCount = 0;
  for (const issue of issues) {
    if (issue.severity === "error") errorCount++;
    else warningCount++;
  }
  const stats: WorkflowStats = {
    inputBytes,
    lineCount: parsed.lineCount,
    jobCount: counts.jobCount,
    stepCount: counts.stepCount,
    eventCount: counts.eventCount,
    errorCount,
    warningCount,
    truncated: collector.truncated,
  };
  const valid = errorCount === 0;
  return {
    ok: true,
    valid,
    issues,
    stats,
    report: buildReport(issues, stats, valid),
  };
}
