import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import {
  checkCombinedInputBytes,
  fail,
  ok,
  readArguments,
  readEnum,
  readString,
} from "../../lib/mcp-contract.ts";
import {
  buildReport,
  DEFAULT_CONFIG,
  MAX_ARTIFACT_BASE_CHARS,
  MAX_LABEL_CHARS,
  MAX_TITLE_CHARS,
  REPORT_THEMES,
  type ReportTheme,
} from "./logic.ts";

const MAX_INPUT_BYTES = 131_072;

export const toolDefinition: McpToolDefinition = {
  name: "github_pr_artifacts_report_builder",
  slug: "github-pr-artifacts-report-builder",
  description:
    "Build a self-contained HTML benchmark and unified diff report for a GitHub pull request artifact, with copy-ready gh and REST publish commands. Classifies benchmark runs against a regression threshold and escapes all diff and metric text.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      title: {
        type: "string",
        default: DEFAULT_CONFIG.title,
        description: "Report title shown in the HTML page and browser tab.",
      },
      artifactName: {
        type: "string",
        default: DEFAULT_CONFIG.artifactName,
        description: "Artifact file base name. The .html suffix is added automatically if missing.",
      },
      repo: {
        type: "string",
        description: "Repository in owner/repo form, for example acme/checkout-api.",
      },
      prNumber: {
        type: "string",
        description: "Pull request number as a positive whole number string.",
      },
      commitSha: {
        type: "string",
        default: "",
        description:
          "Optional 40 or 64 lowercase hex commit SHA. Empty ties the artifact to the PR head.",
      },
      baselineLabel: {
        type: "string",
        default: DEFAULT_CONFIG.baselineLabel,
        description: "Column label for baseline benchmark values.",
      },
      headLabel: {
        type: "string",
        default: DEFAULT_CONFIG.headLabel,
        description: "Column label for head benchmark values.",
      },
      thresholdPct: {
        type: "number",
        default: DEFAULT_CONFIG.thresholdPct,
        minimum: 0,
        maximum: 1000,
        description: "Regression threshold in percent. Higher means fewer regressions flagged.",
      },
      theme: {
        type: "string",
        enum: [...REPORT_THEMES],
        default: DEFAULT_CONFIG.theme,
        description: "Initial report theme: auto, light, or dark.",
      },
      benchmark: {
        type: "string",
        default: "",
        description:
          'Benchmark runs as JSON ({"runs":[...]} or array) or CSV with name, baseline, head, optional unit and higherIsBetter.',
      },
      diff: {
        type: "string",
        default: "",
        description:
          "Unified diff from git diff or diff -u. At least one of benchmark or diff is required.",
      },
    },
    required: ["repo", "prNumber"],
    additionalProperties: false,
  },
  annotations: {
    title: "Build GitHub PR Artifact Report",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const args = readArguments(input);
    if (!args.ok) return args;

    const title = readString(args.args, "title", {
      defaultValue: DEFAULT_CONFIG.title,
      maxLength: MAX_TITLE_CHARS,
    });
    if (!title.ok) return title;

    const artifactName = readString(args.args, "artifactName", {
      defaultValue: DEFAULT_CONFIG.artifactName,
      maxLength: MAX_ARTIFACT_BASE_CHARS,
    });
    if (!artifactName.ok) return artifactName;

    const repo = readString(args.args, "repo", { required: true, maxLength: 100 });
    if (!repo.ok) return repo;

    const prNumber = readString(args.args, "prNumber", { required: true, maxLength: 12 });
    if (!prNumber.ok) return prNumber;

    const commitSha = readString(args.args, "commitSha", {
      defaultValue: "",
      maxLength: 64,
    });
    if (!commitSha.ok) return commitSha;

    const baselineLabel = readString(args.args, "baselineLabel", {
      defaultValue: DEFAULT_CONFIG.baselineLabel,
      maxLength: MAX_LABEL_CHARS,
    });
    if (!baselineLabel.ok) return baselineLabel;

    const headLabel = readString(args.args, "headLabel", {
      defaultValue: DEFAULT_CONFIG.headLabel,
      maxLength: MAX_LABEL_CHARS,
    });
    if (!headLabel.ok) return headLabel;

    const benchmarkText = readString(args.args, "benchmark", { defaultValue: "" });
    if (!benchmarkText.ok) return benchmarkText;

    const diffText = readString(args.args, "diff", { defaultValue: "" });
    if (!diffText.ok) return diffText;

    const theme = readEnum<ReportTheme>(args.args, "theme", REPORT_THEMES, DEFAULT_CONFIG.theme);
    if (!theme.ok) return theme;

    let thresholdPct = DEFAULT_CONFIG.thresholdPct;
    const rawThreshold = args.args.thresholdPct;
    if (rawThreshold !== undefined && rawThreshold !== null) {
      if (typeof rawThreshold !== "number" || !Number.isFinite(rawThreshold)) {
        return fail('"thresholdPct" must be a number.', { field: "thresholdPct" });
      }
      if (rawThreshold < 0 || rawThreshold > 1000) {
        return fail('"thresholdPct" must be between 0 and 1000.', { field: "thresholdPct" });
      }
      thresholdPct = rawThreshold;
    }

    const tooLarge = checkCombinedInputBytes(
      [
        { field: "title", value: title.value },
        { field: "artifactName", value: artifactName.value },
        { field: "repo", value: repo.value },
        { field: "prNumber", value: prNumber.value },
        { field: "commitSha", value: commitSha.value },
        { field: "baselineLabel", value: baselineLabel.value },
        { field: "headLabel", value: headLabel.value },
        { field: "benchmark", value: benchmarkText.value },
        { field: "diff", value: diffText.value },
      ],
      MAX_INPUT_BYTES,
    );
    if (tooLarge) return tooLarge;

    const result = buildReport({
      config: {
        title: title.value,
        artifactName: artifactName.value,
        repo: repo.value,
        prNumber: prNumber.value,
        commitSha: commitSha.value,
        baselineLabel: baselineLabel.value,
        headLabel: headLabel.value,
        thresholdPct,
        theme: theme.value,
      },
      benchmarkText: benchmarkText.value,
      diffText: diffText.value,
    });

    if (!result.ok) {
      return fail(result.error, {
        field: result.field,
        line: result.line,
      });
    }

    return ok(
      {
        html: result.html,
        fileName: result.fileName,
        cliSnippet: result.cliSnippet,
        restSnippet: result.restSnippet,
        stats: result.stats,
        warnings: result.warnings,
      },
      {
        benchmarkRuns: result.stats.benchmarkRuns,
        regressions: result.stats.regressions,
        diffFiles: result.stats.diffFiles,
        htmlBytes: result.stats.htmlBytes,
        fileName: result.fileName,
      },
    );
  },
};
