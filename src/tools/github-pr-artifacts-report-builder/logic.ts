export const MAX_BENCHMARK_CHARS = 200_000;
export const MAX_BENCHMARK_RUNS = 300;
export const MAX_DIFF_CHARS = 400_000;
export const MAX_DIFF_FILES = 150;
export const MAX_DIFF_LINES = 6_000;
export const MAX_TITLE_CHARS = 120;
export const MAX_LABEL_CHARS = 80;
export const MAX_UNIT_CHARS = 16;
export const MAX_NAME_CHARS = 120;
export const MAX_ARTIFACT_BASE_CHARS = 226;

export const REPORT_THEMES = ["auto", "light", "dark"] as const;
export type ReportTheme = (typeof REPORT_THEMES)[number];

export interface ReportConfig {
  title: string;
  artifactName: string;
  repo: string;
  prNumber: string;
  commitSha: string;
  baselineLabel: string;
  headLabel: string;
  thresholdPct: number;
  theme: ReportTheme;
}

export const DEFAULT_CONFIG: ReportConfig = {
  title: "PR benchmark and diff report",
  artifactName: "pr-benchmark-report",
  repo: "owner/repo",
  prNumber: "",
  commitSha: "",
  baselineLabel: "Baseline",
  headLabel: "Head",
  thresholdPct: 5,
  theme: "auto",
};

export const SAMPLE_CONFIG: ReportConfig = {
  title: "Checkout API latency and retry diff",
  artifactName: "checkout-benchmark-report",
  repo: "acme/checkout-api",
  prNumber: "482",
  commitSha: "3f9c2a7e1b6d4c8f0a2e5d7b9c1f3e5a7b9d1c3f",
  baselineLabel: "main @ 5c48fea",
  headLabel: "PR #482 head",
  thresholdPct: 5,
  theme: "auto",
};

export const SAMPLE_BENCHMARK = `{
  "runs": [
    { "name": "checkout_api p50", "unit": "ms", "baseline": 42.1, "head": 36.8, "higherIsBetter": false },
    { "name": "checkout_api p95", "unit": "ms", "baseline": 118.4, "head": 131.2, "higherIsBetter": false },
    { "name": "cart_validate p50", "unit": "ms", "baseline": 12.6, "head": 12.4, "higherIsBetter": false },
    { "name": "payment_retry p95", "unit": "ms", "baseline": 240, "head": 198.5, "higherIsBetter": false },
    { "name": "search_index throughput", "unit": "ops/s", "baseline": 1820, "head": 2140, "higherIsBetter": true }
  ]
}`;

export const SAMPLE_DIFF = `diff --git a/src/checkout/batch.ts b/src/checkout/batch.ts
index 4b2f1a0..9c1d7e2 100644
--- a/src/checkout/batch.ts
+++ b/src/checkout/batch.ts
@@ -14,6 +14,7 @@ export function runBatch(items: Item[]) {
   const results = [];
   for (const item of items) {
-    results.push(chargeOnce(item));
+    const outcome = chargeWithRetry(item);
+    results.push(outcome);
   }
   return results;
 }
diff --git a/src/checkout/retry.ts b/src/checkout/retry.ts
new file mode 100644
index 0000000..7d3e9a1
--- /dev/null
+++ b/src/checkout/retry.ts
@@ -0,0 +1,9 @@
+import { chargeOnce } from "./charge";
+
+export function chargeWithRetry(item: Item) {
+  try {
+    return chargeOnce(item);
+  } catch (error) {
+    return chargeOnce(item);
+  }
+}
diff --git a/README.md b/README.md
deleted file mode 100644
index 1a2b3c4..0000000
--- a/README.md
+++ /dev/null
@@ -1,2 +0,0 @@
-# Checkout API
-Old setup notes.
`;

export interface BenchmarkInputRun {
  name: string;
  unit: string;
  baseline: number | null;
  head: number | null;
  higherIsBetter: boolean;
}

export type BenchmarkStatus =
  | "regression"
  | "improvement"
  | "unchanged"
  | "new"
  | "removed"
  | "no-data";

export interface BenchmarkRow extends BenchmarkInputRun {
  deltaPct: number | null;
  status: BenchmarkStatus;
}

export type DiffLineKind = "add" | "del" | "ctx";

export interface DiffLine {
  kind: DiffLineKind;
  oldNo: number | null;
  newNo: number | null;
  text: string;
}

export interface DiffHunk {
  header: string;
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
  lines: DiffLine[];
}

export type DiffFileStatus = "modified" | "added" | "deleted" | "renamed" | "binary";

export interface DiffFile {
  oldPath: string | null;
  newPath: string | null;
  path: string;
  status: DiffFileStatus;
  additions: number;
  deletions: number;
  hunks: DiffHunk[];
}

export interface ReportStats {
  benchmarkRuns: number;
  regressions: number;
  improvements: number;
  unchanged: number;
  diffFiles: number;
  additions: number;
  deletions: number;
  htmlBytes: number;
}

export interface ReportSuccess {
  ok: true;
  html: string;
  fileName: string;
  cliSnippet: string;
  restSnippet: string;
  stats: ReportStats;
  warnings: string[];
}

export interface ReportFailure {
  ok: false;
  error: string;
  field?: string;
  line?: number;
}

export type ReportResult = ReportSuccess | ReportFailure;

export type BenchmarkParseResult =
  | { ok: true; runs: BenchmarkInputRun[] }
  | { ok: false; error: string; line?: number };

export type DiffParseResult =
  | { ok: true; files: DiffFile[] }
  | { ok: false; error: string; line?: number };

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function clampString(value: unknown, fallback: string, maxLength: number): string {
  return typeof value === "string" ? value.slice(0, maxLength) : fallback;
}

/** Keeps only known config keys, coerces nothing, and clamps lengths and ranges. */
export function sanitizeReportConfig(raw: unknown): ReportConfig {
  if (!isRecord(raw)) return { ...DEFAULT_CONFIG };
  const threshold =
    typeof raw.thresholdPct === "number" && Number.isFinite(raw.thresholdPct)
      ? Math.min(1000, Math.max(0, raw.thresholdPct))
      : DEFAULT_CONFIG.thresholdPct;
  const theme = REPORT_THEMES.includes(raw.theme as ReportTheme)
    ? (raw.theme as ReportTheme)
    : DEFAULT_CONFIG.theme;
  return {
    title: clampString(raw.title, DEFAULT_CONFIG.title, MAX_TITLE_CHARS),
    artifactName: clampString(
      raw.artifactName,
      DEFAULT_CONFIG.artifactName,
      MAX_ARTIFACT_BASE_CHARS,
    ),
    repo: clampString(raw.repo, DEFAULT_CONFIG.repo, 100),
    prNumber: clampString(raw.prNumber, DEFAULT_CONFIG.prNumber, 12),
    commitSha:
      typeof raw.commitSha === "string" &&
      /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(raw.commitSha.trim())
        ? raw.commitSha.trim()
        : DEFAULT_CONFIG.commitSha,
    baselineLabel: clampString(raw.baselineLabel, DEFAULT_CONFIG.baselineLabel, MAX_LABEL_CHARS),
    headLabel: clampString(raw.headLabel, DEFAULT_CONFIG.headLabel, MAX_LABEL_CHARS),
    thresholdPct: threshold,
    theme,
  };
}

const ARTIFACT_ALLOWED = /^[\p{L}\p{N}\p{M} ._-]+$/u;
const ARTIFACT_EDGE_START = /^[\p{L}\p{N}\p{M}]/u;
const ARTIFACT_EDGE_END = /[\p{L}\p{N}\p{M}]$/u;
const ARTIFACT_DIGITS_ONLY = /^\p{N}+$/u;

export function normalizeArtifactBase(raw: string): string {
  const trimmed = raw.trim();
  return /\.html$/i.test(trimmed) ? trimmed.slice(0, -5) : trimmed;
}

export function validateArtifactBase(raw: string): string | null {
  const base = normalizeArtifactBase(raw);
  if (!base) return "Artifact file name is required.";
  if (base.length > MAX_ARTIFACT_BASE_CHARS) {
    return `Artifact file name must be ${MAX_ARTIFACT_BASE_CHARS} characters or fewer so the full name stays within GitHub's 231-character limit.`;
  }
  if (!ARTIFACT_ALLOWED.test(base)) {
    return "Artifact file name may only contain letters, numbers, spaces, periods, hyphens, and underscores.";
  }
  if (!ARTIFACT_EDGE_START.test(base) || !ARTIFACT_EDGE_END.test(base)) {
    return "Artifact file name must start and end with a letter, number, or combining mark.";
  }
  if (ARTIFACT_DIGITS_ONLY.test(base)) {
    return "Artifact file name cannot be digits only; GitHub rejects it with 422.";
  }
  return null;
}

function validateConfig(config: ReportConfig): ReportFailure | null {
  const title = config.title.trim();
  if (!title) return { ok: false, error: "Report title is required.", field: "title" };
  if (title.length > MAX_TITLE_CHARS) {
    return {
      ok: false,
      error: `Report title must be ${MAX_TITLE_CHARS} characters or fewer.`,
      field: "title",
    };
  }
  const artifactIssue = validateArtifactBase(config.artifactName);
  if (artifactIssue) return { ok: false, error: artifactIssue, field: "artifactName" };
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(config.repo.trim())) {
    return {
      ok: false,
      error: 'Repository must use the "owner/repo" form, for example acme/checkout-api.',
      field: "repo",
    };
  }
  if (!/^[1-9]\d{0,9}$/.test(config.prNumber.trim())) {
    return {
      ok: false,
      error: "PR number must be a positive whole number.",
      field: "prNumber",
    };
  }
  const sha = config.commitSha.trim();
  if (sha && !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(sha)) {
    return {
      ok: false,
      error: "Commit SHA must be 40 or 64 lowercase hex characters, or empty for the PR head.",
      field: "commitSha",
    };
  }
  if (config.baselineLabel.length > MAX_LABEL_CHARS) {
    return {
      ok: false,
      error: `Baseline label must be ${MAX_LABEL_CHARS} characters or fewer.`,
      field: "baselineLabel",
    };
  }
  if (config.headLabel.length > MAX_LABEL_CHARS) {
    return {
      ok: false,
      error: `Head label must be ${MAX_LABEL_CHARS} characters or fewer.`,
      field: "headLabel",
    };
  }
  if (
    typeof config.thresholdPct !== "number" ||
    !Number.isFinite(config.thresholdPct) ||
    config.thresholdPct < 0 ||
    config.thresholdPct > 1000
  ) {
    return {
      ok: false,
      error: "Regression threshold must be a number between 0 and 1000.",
      field: "thresholdPct",
    };
  }
  if (!REPORT_THEMES.includes(config.theme)) {
    return { ok: false, error: "Theme must be auto, light, or dark.", field: "theme" };
  }
  return null;
}

function parseRunNumber(
  raw: unknown,
  label: string,
  runName: string,
): { ok: true; value: number | null } | { ok: false; error: string } {
  if (raw === undefined || raw === null) return { ok: true, value: null };
  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) {
      return { ok: false, error: `Run "${runName}": "${label}" must be a finite number or null.` };
    }
    return { ok: true, value: raw };
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return { ok: true, value: null };
    const value = Number(trimmed);
    if (!Number.isFinite(value)) {
      return {
        ok: false,
        error: `Run "${runName}": "${label}" value "${trimmed}" is not a number.`,
      };
    }
    return { ok: true, value };
  }
  return { ok: false, error: `Run "${runName}": "${label}" must be a number or null.` };
}

function parseHigherIsBetter(
  raw: unknown,
  runName: string,
): { ok: true; value: boolean } | { ok: false; error: string } {
  if (raw === undefined || raw === null) return { ok: true, value: false };
  if (typeof raw === "boolean") return { ok: true, value: raw };
  if (typeof raw === "number" && (raw === 0 || raw === 1)) return { ok: true, value: raw === 1 };
  if (typeof raw === "string") {
    const value = raw.trim().toLowerCase();
    if (["", "false", "0", "no", "n", "lower", "lower_is_better"].includes(value)) {
      return { ok: true, value: false };
    }
    if (["true", "1", "yes", "y", "higher", "higher_is_better"].includes(value)) {
      return { ok: true, value: true };
    }
    return {
      ok: false,
      error: `Run "${runName}": higherIsBetter must be true or false, got "${raw.trim()}".`,
    };
  }
  return { ok: false, error: `Run "${runName}": higherIsBetter must be a boolean.` };
}

function pickStringField(
  item: Record<string, unknown>,
  keys: string[],
): { ok: true; value: string | undefined } | { ok: false; error: string } {
  for (const key of keys) {
    if (!(key in item) || item[key] === undefined || item[key] === null) continue;
    const raw = item[key];
    if (typeof raw !== "string") return { ok: false, error: `"${key}" must be a string.` };
    return { ok: true, value: raw };
  }
  return { ok: true, value: undefined };
}

function pickNumberField(
  item: Record<string, unknown>,
  keys: string[],
): { ok: true; value: unknown } | { ok: false; error: string } {
  for (const key of keys) {
    if (key in item && item[key] !== undefined) return { ok: true, value: item[key] };
  }
  return { ok: true, value: undefined };
}

function pickBooleanField(
  item: Record<string, unknown>,
  keys: string[],
): { ok: true; value: unknown } | { ok: false; error: string } {
  for (const key of keys) {
    if (key in item && item[key] !== undefined) return { ok: true, value: item[key] };
  }
  return { ok: true, value: undefined };
}

function parseBenchmarkJson(text: string): BenchmarkParseResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    const detail = error instanceof Error ? error.message : "invalid JSON";
    return { ok: false, error: `Benchmark JSON could not be parsed: ${detail}.` };
  }
  if (!Array.isArray(parsed) && !(isRecord(parsed) && Array.isArray(parsed.runs))) {
    return {
      ok: false,
      error: 'Benchmark JSON must be an array of runs or an object with a "runs" array.',
    };
  }
  const list: unknown[] = Array.isArray(parsed) ? parsed : (parsed.runs as unknown[]);
  if (list.length === 0) return { ok: false, error: "Benchmark JSON has no runs." };
  if (list.length > MAX_BENCHMARK_RUNS) {
    return {
      ok: false,
      error: `Benchmark input has ${list.length} runs, over the ${MAX_BENCHMARK_RUNS}-run limit.`,
    };
  }

  const runs: BenchmarkInputRun[] = [];
  for (let index = 0; index < list.length; index++) {
    const item = list[index];
    if (!isRecord(item)) {
      return { ok: false, error: `Benchmark run ${index + 1} must be an object.` };
    }
    const nameField = pickStringField(item, ["name", "metric", "benchmark"]);
    if (!nameField.ok) return { ok: false, error: `Run ${index + 1}: ${nameField.error}` };
    const name = (nameField.value ?? "").trim();
    if (!name) return { ok: false, error: `Benchmark run ${index + 1} is missing a name.` };
    if (name.length > MAX_NAME_CHARS) {
      return {
        ok: false,
        error: `Run "${name.slice(0, 30)}..." must be ${MAX_NAME_CHARS} characters or fewer.`,
      };
    }
    const unitField = pickStringField(item, ["unit", "units"]);
    if (!unitField.ok) return { ok: false, error: `Run "${name}": ${unitField.error}` };
    const unit = (unitField.value ?? "").trim();
    if (unit.length > MAX_UNIT_CHARS) {
      return {
        ok: false,
        error: `Run "${name}": unit must be ${MAX_UNIT_CHARS} characters or fewer.`,
      };
    }
    const baselineField = pickNumberField(item, ["baseline", "before", "base"]);
    if (!baselineField.ok) return { ok: false, error: baselineField.error };
    const baseline = parseRunNumber(baselineField.value, "baseline", name);
    if (!baseline.ok) return { ok: false, error: baseline.error };
    const headField = pickNumberField(item, ["head", "after"]);
    if (!headField.ok) return { ok: false, error: headField.error };
    const head = parseRunNumber(headField.value, "head", name);
    if (!head.ok) return { ok: false, error: head.error };
    const higherField = pickBooleanField(item, ["higherIsBetter", "higher_is_better", "higher"]);
    if (!higherField.ok) return { ok: false, error: higherField.error };
    const higher = parseHigherIsBetter(higherField.value, name);
    if (!higher.ok) return { ok: false, error: higher.error };
    runs.push({
      name,
      unit,
      baseline: baseline.value,
      head: head.value,
      higherIsBetter: higher.value,
    });
  }
  return { ok: true, runs };
}

interface CsvRow {
  line: number;
  cells: string[];
}

function parseDelimited(input: string, delimiter: string): CsvRow[] {
  const text = input.replace(/\r\n?/g, "\n");
  const rows: CsvRow[] = [];
  let cells: string[] = [];
  let cell = "";
  let inQuotes = false;
  let line = 1;
  let rowLine = 1;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        if (ch === "\n") line++;
        cell += ch;
      }
      continue;
    }
    if (ch === '"' && cell === "") {
      inQuotes = true;
      continue;
    }
    if (ch === delimiter) {
      cells.push(cell);
      cell = "";
      continue;
    }
    if (ch === "\n") {
      cells.push(cell);
      rows.push({ line: rowLine, cells });
      cells = [];
      cell = "";
      line++;
      rowLine = line;
      continue;
    }
    cell += ch;
  }
  if (cell !== "" || cells.length > 0) {
    cells.push(cell);
    rows.push({ line: rowLine, cells });
  }
  return rows;
}

function parseBenchmarkCsv(text: string): BenchmarkParseResult {
  const firstLine = text.replace(/\r\n?/g, "\n").split("\n", 1)[0] ?? "";
  const delimiter = firstLine.includes("\t") ? "\t" : ",";
  const rows = parseDelimited(text, delimiter);
  const headerRow = rows.find((row) => row.cells.some((cell) => cell.trim() !== ""));
  if (!headerRow) return { ok: false, error: "Benchmark CSV is empty." };
  const header = headerRow.cells.map((cell) => cell.trim().toLowerCase());
  const findColumn = (...names: string[]) => header.findIndex((cell) => names.includes(cell));
  const nameIndex = findColumn("name", "metric", "benchmark");
  const baselineIndex = findColumn("baseline", "before", "base");
  const headIndex = findColumn("head", "after");
  const unitIndex = findColumn("unit", "units");
  const higherIndex = findColumn("higherisbetter", "higher_is_better", "higher");
  const missing: string[] = [];
  if (nameIndex === -1) missing.push("name");
  if (baselineIndex === -1) missing.push("baseline");
  if (headIndex === -1) missing.push("head");
  if (missing.length > 0) {
    return {
      ok: false,
      line: headerRow.line,
      error: `Benchmark CSV header must include ${missing.join(", ")} column${missing.length === 1 ? "" : "s"}.`,
    };
  }

  const runs: BenchmarkInputRun[] = [];
  for (const row of rows) {
    if (row === headerRow) continue;
    if (row.cells.every((cell) => cell.trim() === "")) continue;
    if (runs.length >= MAX_BENCHMARK_RUNS) {
      return {
        ok: false,
        line: row.line,
        error: `Benchmark input has more than ${MAX_BENCHMARK_RUNS} runs. Split the data before building the report.`,
      };
    }
    const name = (row.cells[nameIndex] ?? "").trim();
    if (!name) {
      return { ok: false, line: row.line, error: "Benchmark CSV row is missing a name." };
    }
    if (name.length > MAX_NAME_CHARS) {
      return {
        ok: false,
        line: row.line,
        error: `Benchmark name must be ${MAX_NAME_CHARS} characters or fewer.`,
      };
    }
    const unit = unitIndex === -1 ? "" : (row.cells[unitIndex] ?? "").trim();
    if (unit.length > MAX_UNIT_CHARS) {
      return {
        ok: false,
        line: row.line,
        error: `Unit must be ${MAX_UNIT_CHARS} characters or fewer.`,
      };
    }
    const baseline = parseRunNumber(row.cells[baselineIndex] ?? "", "baseline", name);
    if (!baseline.ok) return { ok: false, line: row.line, error: baseline.error };
    const head = parseRunNumber(row.cells[headIndex] ?? "", "head", name);
    if (!head.ok) return { ok: false, line: row.line, error: head.error };
    const higherRaw = higherIndex === -1 ? "" : (row.cells[higherIndex] ?? "").trim();
    const higher = parseHigherIsBetter(higherRaw, name);
    if (!higher.ok) return { ok: false, line: row.line, error: higher.error };
    runs.push({
      name,
      unit,
      baseline: baseline.value,
      head: head.value,
      higherIsBetter: higher.value,
    });
  }
  if (runs.length === 0) {
    return { ok: false, error: "Benchmark CSV has a header but no data rows." };
  }
  return { ok: true, runs };
}

export function parseBenchmark(text: string): BenchmarkParseResult {
  const trimmed = text.trim();
  if (!trimmed) return { ok: false, error: "Benchmark input is empty." };
  if (text.length > MAX_BENCHMARK_CHARS) {
    return {
      ok: false,
      error: `Benchmark input is ${text.length.toLocaleString("en-US")} characters, over the ${MAX_BENCHMARK_CHARS.toLocaleString("en-US")}-character limit.`,
    };
  }
  if (trimmed.startsWith("[") || trimmed.startsWith("{")) return parseBenchmarkJson(trimmed);
  return parseBenchmarkCsv(trimmed);
}

export function classifyRun(
  baseline: number | null,
  head: number | null,
  higherIsBetter: boolean,
  thresholdPct: number,
): { deltaPct: number | null; status: BenchmarkStatus } {
  if (baseline === null && head === null) return { deltaPct: null, status: "no-data" };
  if (baseline === null) return { deltaPct: null, status: "new" };
  if (head === null) return { deltaPct: null, status: "removed" };
  if (baseline === 0) {
    if (head === 0) return { deltaPct: 0, status: "unchanged" };
    const better = higherIsBetter ? head > 0 : head < 0;
    return { deltaPct: null, status: better ? "improvement" : "regression" };
  }
  const raw = ((head - baseline) / Math.abs(baseline)) * 100;
  const goodChange = higherIsBetter ? raw : -raw;
  if (goodChange < -thresholdPct) return { deltaPct: raw, status: "regression" };
  if (goodChange > thresholdPct) return { deltaPct: raw, status: "improvement" };
  return { deltaPct: raw, status: "unchanged" };
}

function unquotePath(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1).replace(/\\(["\\])/g, "$1");
  }
  return trimmed;
}

function cleanPrefixedPath(raw: string): string | null {
  const value = unquotePath(raw);
  if (value === "/dev/null") return null;
  if (value.startsWith("a/") || value.startsWith("b/")) return value.slice(2);
  return value;
}

function splitDiffGitPaths(rest: string): { oldPath: string | null; newPath: string | null } {
  const match = /^"?a\/(.+?)"? "?b\/(.+?)"?$/.exec(rest);
  if (match) return { oldPath: match[1], newPath: match[2] };
  const marker = rest.indexOf(" b/");
  if (marker !== -1) {
    return {
      oldPath: unquotePath(rest.slice(0, marker)).replace(/^a\//, ""),
      newPath: unquotePath(rest.slice(marker + 3)),
    };
  }
  return { oldPath: null, newPath: null };
}

interface DiffFileDraft {
  gitOldPath: string | null;
  gitNewPath: string | null;
  rawOldPath: string | null;
  rawNewPath: string | null;
  sawMinus: boolean;
  sawPlus: boolean;
  renamedFrom: string | null;
  renamedTo: string | null;
  addedMode: boolean;
  deletedMode: boolean;
  binary: boolean;
  hunks: DiffHunk[];
}

function newDraft(
  gitOldPath: string | null = null,
  gitNewPath: string | null = null,
): DiffFileDraft {
  return {
    gitOldPath,
    gitNewPath,
    rawOldPath: null,
    rawNewPath: null,
    sawMinus: false,
    sawPlus: false,
    renamedFrom: null,
    renamedTo: null,
    addedMode: false,
    deletedMode: false,
    binary: false,
    hunks: [],
  };
}

function finalizeDraft(draft: DiffFileDraft): DiffFile | null {
  const oldPath =
    draft.renamedFrom !== null
      ? draft.renamedFrom
      : draft.rawOldPath !== null
        ? cleanPrefixedPath(draft.rawOldPath)
        : draft.sawMinus || draft.addedMode
          ? null
          : draft.gitOldPath;
  const newPath =
    draft.renamedTo !== null
      ? draft.renamedTo
      : draft.rawNewPath !== null
        ? cleanPrefixedPath(draft.rawNewPath)
        : draft.sawPlus || draft.deletedMode
          ? null
          : draft.gitNewPath;
  const path = newPath ?? oldPath;
  if (!path) return null;
  const additions = draft.hunks.reduce(
    (total, hunk) => total + hunk.lines.filter((line) => line.kind === "add").length,
    0,
  );
  const deletions = draft.hunks.reduce(
    (total, hunk) => total + hunk.lines.filter((line) => line.kind === "del").length,
    0,
  );
  const renamed = draft.renamedFrom !== null || draft.renamedTo !== null;
  let status: DiffFileStatus;
  if (draft.binary) status = "binary";
  else if (oldPath === null) status = "added";
  else if (newPath === null) status = "deleted";
  else if (renamed) status = "renamed";
  else status = "modified";
  return {
    oldPath,
    newPath,
    path,
    status,
    additions,
    deletions,
    hunks: draft.hunks,
  };
}

const HUNK_HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/;

export function parseDiff(text: string): DiffParseResult {
  if (!text.trim()) return { ok: true, files: [] };
  if (text.length > MAX_DIFF_CHARS) {
    return {
      ok: false,
      error: `Diff input is ${text.length.toLocaleString("en-US")} characters, over the ${MAX_DIFF_CHARS.toLocaleString("en-US")}-character limit.`,
    };
  }
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const files: DiffFile[] = [];
  let draft: DiffFileDraft | null = null;
  let inHunk = false;
  let hunk: DiffHunk | null = null;
  let oldRemain = 0;
  let newRemain = 0;
  let totalHunkLines = 0;

  const finish = () => {
    if (!draft) return;
    const file = finalizeDraft(draft);
    if (file) files.push(file);
    draft = null;
    inHunk = false;
    hunk = null;
    oldRemain = 0;
    newRemain = 0;
  };

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    const lineNo = index + 1;

    if (inHunk && hunk && (oldRemain > 0 || newRemain > 0)) {
      if (line.startsWith("\\")) continue;
      const marker = line[0] ?? " ";
      if (marker === "+") {
        if (newRemain === 0) {
          return {
            ok: false,
            line: lineNo,
            error: `Hunk at line ${lineNo} has more added lines than its header declares.`,
          };
        }
        totalHunkLines++;
        if (totalHunkLines > MAX_DIFF_LINES) {
          return {
            ok: false,
            line: lineNo,
            error: `Diff has more than ${MAX_DIFF_LINES.toLocaleString("en-US")} hunk lines. Split the change into smaller artifacts.`,
          };
        }
        hunk.lines.push({
          kind: "add",
          oldNo: null,
          newNo: hunk.newStart + (hunk.newCount - newRemain),
          text: line.slice(1),
        });
        newRemain--;
        continue;
      }
      if (marker === "-") {
        if (oldRemain === 0) {
          return {
            ok: false,
            line: lineNo,
            error: `Hunk at line ${lineNo} has more removed lines than its header declares.`,
          };
        }
        totalHunkLines++;
        if (totalHunkLines > MAX_DIFF_LINES) {
          return {
            ok: false,
            line: lineNo,
            error: `Diff has more than ${MAX_DIFF_LINES.toLocaleString("en-US")} hunk lines. Split the change into smaller artifacts.`,
          };
        }
        hunk.lines.push({
          kind: "del",
          oldNo: hunk.oldStart + (hunk.oldCount - oldRemain),
          newNo: null,
          text: line.slice(1),
        });
        oldRemain--;
        continue;
      }
      if (marker === " " || line === "") {
        if (oldRemain === 0 || newRemain === 0) {
          return {
            ok: false,
            line: lineNo,
            error: `Hunk at line ${lineNo} has more context lines than its header declares.`,
          };
        }
        totalHunkLines++;
        if (totalHunkLines > MAX_DIFF_LINES) {
          return {
            ok: false,
            line: lineNo,
            error: `Diff has more than ${MAX_DIFF_LINES.toLocaleString("en-US")} hunk lines. Split the change into smaller artifacts.`,
          };
        }
        hunk.lines.push({
          kind: "ctx",
          oldNo: hunk.oldStart + (hunk.oldCount - oldRemain),
          newNo: hunk.newStart + (hunk.newCount - newRemain),
          text: line.slice(1),
        });
        oldRemain--;
        newRemain--;
        continue;
      }
      inHunk = false;
    }

    if (line.startsWith("diff --git ")) {
      finish();
      const paths = splitDiffGitPaths(line.slice("diff --git ".length));
      draft = newDraft(paths.oldPath, paths.newPath);
      continue;
    }
    if (line.startsWith("rename from ")) {
      if (!draft) draft = newDraft();
      draft.renamedFrom = unquotePath(line.slice("rename from ".length));
      continue;
    }
    if (line.startsWith("rename to ")) {
      if (!draft) draft = newDraft();
      draft.renamedTo = unquotePath(line.slice("rename to ".length));
      continue;
    }
    if (line.startsWith("new file mode ")) {
      if (!draft) draft = newDraft();
      draft.addedMode = true;
      continue;
    }
    if (line.startsWith("deleted file mode ")) {
      if (!draft) draft = newDraft();
      draft.deletedMode = true;
      continue;
    }
    if (line.startsWith("Binary files ") || line.startsWith("GIT binary patch")) {
      if (!draft) draft = newDraft();
      draft.binary = true;
      continue;
    }
    if (line.startsWith("--- ")) {
      if (draft && (draft.sawMinus || draft.hunks.length > 0 || draft.binary)) finish();
      if (!draft) draft = newDraft();
      draft.rawOldPath = line.slice(4).trim();
      draft.sawMinus = true;
      continue;
    }
    if (line.startsWith("+++ ")) {
      if (!draft) draft = newDraft();
      draft.rawNewPath = line.slice(4).trim();
      draft.sawPlus = true;
      continue;
    }
    if (line.startsWith("@@")) {
      if (!draft) {
        return {
          ok: false,
          line: lineNo,
          error: `Hunk header at line ${lineNo} has no file header before it.`,
        };
      }
      const match = HUNK_HEADER.exec(line);
      if (!match) {
        return {
          ok: false,
          line: lineNo,
          error: `Hunk header at line ${lineNo} is not a valid unified diff header.`,
        };
      }
      const oldStart = Number(match[1]);
      const oldCount = match[2] === undefined ? 1 : Number(match[2]);
      const newStart = Number(match[3]);
      const newCount = match[4] === undefined ? 1 : Number(match[4]);
      hunk = {
        header: line,
        oldStart,
        oldCount,
        newStart,
        newCount,
        lines: [],
      };
      draft.hunks.push(hunk);
      oldRemain = oldCount;
      newRemain = newCount;
      inHunk = oldRemain > 0 || newRemain > 0;
      continue;
    }
    if (line.startsWith("\\ No newline")) continue;
  }
  finish();

  if (files.length === 0) {
    return {
      ok: false,
      error:
        "No unified diff file headers or hunks were found. Paste output from git diff or diff -u.",
    };
  }
  if (files.length > MAX_DIFF_FILES) {
    return {
      ok: false,
      error: `Diff has ${files.length} files, over the ${MAX_DIFF_FILES}-file limit. Split the change into smaller artifacts.`,
    };
  }
  return { ok: true, files };
}

function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return "—";
  const rounded = Number(value.toFixed(4));
  return String(rounded);
}

function formatDelta(deltaPct: number | null): string {
  if (deltaPct === null || !Number.isFinite(deltaPct)) return "—";
  const rounded = Number(deltaPct.toFixed(1));
  if (rounded === 0) return "0%";
  return `${rounded > 0 ? "+" : ""}${rounded}%`;
}

function formatSigned(value: number): string {
  const rounded = Number(value.toFixed(1));
  return `${rounded > 0 ? "+" : ""}${rounded}%`;
}

const STATUS_LABELS: Record<BenchmarkStatus, string> = {
  regression: "Regression",
  improvement: "Improvement",
  unchanged: "Unchanged",
  new: "New",
  removed: "Removed",
  "no-data": "No data",
};

const DIFF_STATUS_LABELS: Record<DiffFileStatus, string> = {
  modified: "modified",
  added: "added",
  deleted: "deleted",
  renamed: "renamed",
  binary: "binary",
};

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`;
}

export function buildCliSnippet(config: ReportConfig, fileName: string): string {
  const sha = config.commitSha.trim();
  const lines = [
    "gh extension install github/gh-pr-artifact",
    `gh pr-artifact publish ${config.prNumber.trim()} --repo ${shellQuote(config.repo.trim())} ${shellQuote(fileName)}${sha ? ` --commit ${shellQuote(sha)}` : ""}`,
  ];
  return lines.join("\n");
}

export function buildRestSnippet(config: ReportConfig, fileName: string): string {
  const sha = config.commitSha.trim();
  const repo = config.repo.trim();
  const pr = config.prNumber.trim();
  const encodedName = encodeURIComponent(fileName);
  const jqArgs = [
    "jq -n --rawfile body",
    shellQuote(fileName),
    ...(sha ? ["--arg commit", shellQuote(sha)] : []),
    `'{type:"embedded_html", body:$body${sha ? ", commit_oid:$commit" : ""}}'`,
    "> artifact.json",
  ].join(" ");
  const lines = [
    jqArgs,
    "curl -X PUT \\",
    `  ${shellQuote(`https://api.github.com/repos/${repo}/pulls/${pr}/artifacts/${encodedName}`)} \\`,
    `  -H 'Accept: application/vnd.github+json' \\`,
    `  -H "Authorization: Bearer $GITHUB_TOKEN" \\`,
    `  -H 'X-GitHub-Api-Version: 2026-03-10' \\`,
    `  -H 'Content-Type: application/json' \\`,
    "  --data @artifact.json",
    "rm -f artifact.json",
  ];
  return lines.join("\n");
}

const REPORT_CSS = `
:root{color-scheme:light dark;--bg:#f6f8fa;--panel:#ffffff;--subtle:#f0f3f6;--ink:#14181f;--muted:#5a6472;--border:#d6dde5;--accent:#0f766e;--accent-soft:#e6f4f1;--bad:#b42318;--bad-bg:#fdecea;--good:#166534;--good-bg:#e7f5ec;--add-bg:#e9f7ee;--add-ink:#135e2b;--del-bg:#fdeceb;--del-ink:#9b1c1c;--ctx-ink:#4b5563;--warn:#92400e;--warn-bg:#fef3c7}
@media (prefers-color-scheme:dark){:root[data-theme="auto"]{--bg:#0f1419;--panel:#161c24;--subtle:#1c2430;--ink:#e6edf3;--muted:#93a1b1;--border:#2a3441;--accent:#2dd4bf;--accent-soft:#123230;--bad:#fca5a5;--bad-bg:#3a1717;--good:#86efac;--good-bg:#123322;--add-bg:#123322;--add-ink:#7ee2a8;--del-bg:#3a1717;--del-ink:#fca5a5;--ctx-ink:#9aa7b5;--warn:#fcd34d;--warn-bg:#3b2f0b}}
:root[data-theme="dark"]{--bg:#0f1419;--panel:#161c24;--subtle:#1c2430;--ink:#e6edf3;--muted:#93a1b1;--border:#2a3441;--accent:#2dd4bf;--accent-soft:#123230;--bad:#fca5a5;--bad-bg:#3a1717;--good:#86efac;--good-bg:#123322;--add-bg:#123322;--add-ink:#7ee2a8;--del-bg:#3a1717;--del-ink:#fca5a5;--ctx-ink:#9aa7b5;--warn:#fcd34d;--warn-bg:#3b2f0b}
*{box-sizing:border-box}
[hidden]{display:none!important}
body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{max-width:1080px;margin:0 auto;padding:28px 20px 48px;display:flex;flex-direction:column;gap:22px}
.report-header{border:1px solid var(--border);background:var(--panel);border-radius:10px;padding:20px}
.eyebrow{margin:0;font-size:11px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:var(--accent)}
h1{margin:6px 0 12px;font-size:24px;line-height:1.25}
h2{margin:0;font-size:16px}
.meta{display:flex;flex-wrap:wrap;gap:6px 16px;font-size:12px;color:var(--muted)}
.meta code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:var(--ink);background:var(--subtle);padding:1px 5px;border-radius:4px;overflow-wrap:anywhere}
.panel{border:1px solid var(--border);background:var(--panel);border-radius:10px;padding:16px;display:flex;flex-direction:column;gap:12px}
.panel-head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px}
.stats{display:flex;flex-wrap:wrap;gap:6px;font-size:12px;color:var(--muted)}
.badge{display:inline-flex;align-items:center;border-radius:999px;padding:2px 8px;font-size:11px;font-weight:600;border:1px solid transparent}
.badge-bad{color:var(--bad);background:var(--bad-bg)}
.badge-good{color:var(--good);background:var(--good-bg)}
.badge-muted{color:var(--muted);background:var(--subtle)}
.badge-warn{color:var(--warn);background:var(--warn-bg)}
.controls{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.controls input[type="search"]{flex:1 1 220px;min-width:0;background:var(--bg);color:var(--ink);border:1px solid var(--border);border-radius:6px;padding:6px 9px;font:inherit;font-size:12px}
.controls label{display:inline-flex;align-items:center;gap:5px;font-size:12px;color:var(--muted)}
.controls button{background:var(--bg);color:var(--ink);border:1px solid var(--border);border-radius:6px;padding:6px 10px;font:inherit;font-size:12px;cursor:pointer}
.controls button:hover{border-color:var(--accent)}
.count{font-size:11px;color:var(--muted);font-variant-numeric:tabular-nums}
.table-wrap{overflow-x:auto;border:1px solid var(--border);border-radius:8px}
table{width:100%;min-width:620px;border-collapse:collapse;font-size:12px}
th,td{padding:7px 10px;text-align:left;border-bottom:1px solid var(--border);vertical-align:top}
thead th{background:var(--subtle);color:var(--muted);font-weight:600;white-space:nowrap}
tbody tr:last-child td{border-bottom:0}
td.num,th.num{text-align:right;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-variant-numeric:tabular-nums;white-space:nowrap}
.metric{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;overflow-wrap:anywhere}
.diff-file{border:1px solid var(--border);border-radius:8px;overflow:hidden;background:var(--panel)}
.diff-head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;background:var(--subtle);border-bottom:1px solid var(--border)}
.diff-path{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;overflow-wrap:anywhere}
.diff-counts{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11px;font-variant-numeric:tabular-nums}
.diff-counts .plus{color:var(--good)}
.diff-counts .minus{color:var(--bad)}
.hunk-head{padding:5px 10px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11px;color:var(--muted);background:var(--bg);border-bottom:1px solid var(--border);overflow-x:auto;white-space:pre}
.lines{overflow-x:auto;padding:4px 0}
.line{display:flex;align-items:flex-start;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;line-height:20px;min-height:20px;white-space:pre}
.line .ln{flex:0 0 42px;padding-right:8px;text-align:right;color:var(--muted);user-select:none;font-variant-numeric:tabular-nums}
.line .sign{flex:0 0 16px;text-align:center;user-select:none}
.line .txt{flex:1 1 auto;padding-right:12px}
.line-add{background:var(--add-bg);color:var(--add-ink)}
.line-del{background:var(--del-bg);color:var(--del-ink)}
.line-ctx{color:var(--ctx-ink)}
#diff-list.hide-context .line-ctx{display:none}
.empty{padding:12px;font-size:12px;color:var(--muted)}
footer{font-size:11px;color:var(--muted);text-align:center}
@media (max-width:560px){main{padding:16px 12px 32px}.report-header,.panel{padding:14px}h1{font-size:20px}}
`.trim();

const REPORT_SCRIPT = `(function(){
var root=document.documentElement;
var order=["auto","light","dark"];
var themeBtn=document.getElementById("theme-toggle");
if(themeBtn){themeBtn.addEventListener("click",function(){var cur=root.getAttribute("data-theme")||"auto";var next=order[(order.indexOf(cur)+1)%order.length];root.setAttribute("data-theme",next);themeBtn.textContent="Theme: "+next;});}
var benchFilter=document.getElementById("bench-filter");
var benchRows=document.querySelectorAll("#bench-table tbody tr");
var benchCount=document.getElementById("bench-count");
function filterBench(){if(!benchFilter)return;var q=benchFilter.value.trim().toLowerCase();var shown=0;for(var i=0;i<benchRows.length;i++){var row=benchRows[i];var match=!q||(row.getAttribute("data-name")||"").indexOf(q)!==-1;row.hidden=!match;if(match)shown++;}if(benchCount)benchCount.textContent=shown+" of "+benchRows.length+" metrics";}
if(benchFilter){benchFilter.addEventListener("input",filterBench);}
var diffFilter=document.getElementById("diff-filter");
var diffFiles=document.querySelectorAll("#diff-list .diff-file");
var diffCount=document.getElementById("diff-count");
function filterDiff(){if(!diffFilter)return;var q=diffFilter.value.trim().toLowerCase();var shown=0;for(var i=0;i<diffFiles.length;i++){var f=diffFiles[i];var match=!q||(f.getAttribute("data-path")||"").indexOf(q)!==-1;f.hidden=!match;if(match)shown++;}if(diffCount)diffCount.textContent=shown+" of "+diffFiles.length+" files";}
if(diffFilter){diffFilter.addEventListener("input",filterDiff);}
var hideCtx=document.getElementById("hide-context");
var diffList=document.getElementById("diff-list");
if(hideCtx&&diffList){hideCtx.addEventListener("change",function(){diffList.classList.toggle("hide-context",hideCtx.checked);});}
})();`;

function renderBenchmarkRows(rows: BenchmarkRow[]): string {
  if (rows.length === 0) {
    return '<tr><td colspan="6" class="empty">No benchmark runs were provided.</td></tr>';
  }
  return rows
    .map((row) => {
      const badgeClass =
        row.status === "regression"
          ? "badge-bad"
          : row.status === "improvement"
            ? "badge-good"
            : row.status === "unchanged"
              ? "badge-muted"
              : "badge-warn";
      const name = escapeHtml(row.name);
      return `<tr data-name="${escapeHtml(row.name.toLowerCase())}"><td class="metric">${name}</td><td>${row.unit ? escapeHtml(row.unit) : "—"}</td><td class="num">${row.baseline === null ? "—" : formatNumber(row.baseline)}</td><td class="num">${row.head === null ? "—" : formatNumber(row.head)}</td><td class="num">${formatDelta(row.deltaPct)}</td><td><span class="badge ${badgeClass}">${STATUS_LABELS[row.status]}</span></td></tr>`;
    })
    .join("\n");
}

function renderDiffLine(line: DiffLine): string {
  const cls = line.kind === "add" ? "line-add" : line.kind === "del" ? "line-del" : "line-ctx";
  const sign = line.kind === "add" ? "+" : line.kind === "del" ? "-" : " ";
  const oldNo = line.oldNo === null ? "" : String(line.oldNo);
  const newNo = line.newNo === null ? "" : String(line.newNo);
  return `<div class="line ${cls}"><span class="ln">${oldNo}</span><span class="ln">${newNo}</span><span class="sign">${sign}</span><span class="txt">${escapeHtml(line.text)}</span></div>`;
}

function renderDiffFile(file: DiffFile): string {
  const statusClass =
    file.status === "added"
      ? "badge-good"
      : file.status === "deleted"
        ? "badge-bad"
        : file.status === "binary"
          ? "badge-warn"
          : "badge-muted";
  const hunks =
    file.hunks.length > 0
      ? file.hunks
          .map(
            (hunk) =>
              `<div class="hunk"><div class="hunk-head">${escapeHtml(hunk.header)}</div><div class="lines">${hunk.lines.map(renderDiffLine).join("")}</div></div>`,
          )
          .join("\n")
      : `<div class="empty">${file.status === "binary" ? "Binary file; no text hunks in this diff." : "No text hunks in this diff."}</div>`;
  return `<article class="diff-file" data-path="${escapeHtml(file.path.toLowerCase())}"><div class="diff-head"><span class="diff-path">${escapeHtml(file.path)}</span><span class="diff-counts"><span class="badge ${statusClass}">${DIFF_STATUS_LABELS[file.status]}</span> <span class="plus">+${file.additions}</span> <span class="minus">-${file.deletions}</span></span></div>${hunks}</article>`;
}

export function buildReport(input: {
  config: ReportConfig;
  benchmarkText: string;
  diffText: string;
}): ReportResult {
  const configIssue = validateConfig(input.config);
  if (configIssue) return configIssue;

  const baselineLabel = input.config.baselineLabel.trim() || "Baseline";
  const headLabel = input.config.headLabel.trim() || "Head";
  const title = input.config.title.trim();
  const repo = input.config.repo.trim();
  const prNumber = input.config.prNumber.trim();
  const sha = input.config.commitSha.trim();
  const fileName = `${normalizeArtifactBase(input.config.artifactName)}.html`;

  let runs: BenchmarkInputRun[] = [];
  if (input.benchmarkText.trim()) {
    const parsed = parseBenchmark(input.benchmarkText);
    if (!parsed.ok) {
      return {
        ok: false,
        error:
          parsed.line !== undefined
            ? `Benchmark line ${parsed.line}: ${parsed.error}`
            : parsed.error,
        field: "benchmark",
        ...(parsed.line !== undefined ? { line: parsed.line } : {}),
      };
    }
    runs = parsed.runs;
  }

  let diffFiles: DiffFile[] = [];
  if (input.diffText.trim()) {
    const parsed = parseDiff(input.diffText);
    if (!parsed.ok) {
      return {
        ok: false,
        error:
          parsed.line !== undefined ? `Diff line ${parsed.line}: ${parsed.error}` : parsed.error,
        field: "diff",
        ...(parsed.line !== undefined ? { line: parsed.line } : {}),
      };
    }
    diffFiles = parsed.files;
  }

  if (runs.length === 0 && diffFiles.length === 0) {
    return {
      ok: false,
      error:
        "Add benchmark results, a unified diff, or both. Click Load Example to see a full report.",
    };
  }

  const rows: BenchmarkRow[] = runs.map((run) => {
    const classified = classifyRun(
      run.baseline,
      run.head,
      run.higherIsBetter,
      input.config.thresholdPct,
    );
    return { ...run, ...classified };
  });

  const regressions = rows.filter((row) => row.status === "regression").length;
  const improvements = rows.filter((row) => row.status === "improvement").length;
  const unchanged = rows.filter((row) => row.status === "unchanged").length;
  const additions = diffFiles.reduce((total, file) => total + file.additions, 0);
  const deletions = diffFiles.reduce((total, file) => total + file.deletions, 0);

  const warnings: string[] = [];
  if (input.config.thresholdPct === 0) {
    warnings.push(
      "Regression threshold is 0%, so any measurable change is marked as a regression or improvement.",
    );
  }
  if (runs.length === 0) warnings.push("No benchmark runs were included in this report.");
  if (diffFiles.length === 0) warnings.push("No diff files were included in this report.");

  const metaBits = [
    `Repository <code>${escapeHtml(repo)}</code>`,
    `Pull request <code>#${escapeHtml(prNumber)}</code>`,
    `<code>${sha ? escapeHtml(`${sha.slice(0, 12)}${sha.length > 12 ? "…" : ""}`) : "PR head"}</code>`,
    `Threshold <code>${formatSigned(input.config.thresholdPct)}</code>`,
    `Artifact <code>${escapeHtml(fileName)}</code>`,
  ].join(" · ");

  const benchTableRows = renderBenchmarkRows(rows);
  const diffHtml =
    diffFiles.length > 0
      ? diffFiles.map(renderDiffFile).join("\n")
      : '<div class="empty">No unified diff was included in this report.</div>';

  const html = `<!doctype html>
<html lang="en" data-theme="${input.config.theme}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${escapeHtml(title)}</title>
<style>${REPORT_CSS}</style>
</head>
<body>
<main>
<header class="report-header">
<p class="eyebrow">Pull request artifact report</p>
<h1>${escapeHtml(title)}</h1>
<div class="meta">${metaBits}</div>
</header>
<section class="panel" aria-label="Benchmark results">
<div class="panel-head">
<h2>Benchmark results</h2>
<div class="stats"><span class="badge ${regressions > 0 ? "badge-bad" : "badge-muted"}">${regressions} regression${regressions === 1 ? "" : "s"}</span><span class="badge ${improvements > 0 ? "badge-good" : "badge-muted"}">${improvements} improvement${improvements === 1 ? "" : "s"}</span><span class="badge badge-muted">${unchanged} unchanged</span></div>
</div>
<p class="count">Columns: ${escapeHtml(baselineLabel)} vs ${escapeHtml(headLabel)}. A change beyond ${formatSigned(input.config.thresholdPct)} counts as a regression or improvement.</p>
<div class="controls">
<input id="bench-filter" type="search" placeholder="Filter metrics" aria-label="Filter benchmark metrics">
<span id="bench-count" class="count">${rows.length} of ${rows.length} metrics</span>
</div>
<div class="table-wrap">
<table id="bench-table">
<thead><tr><th scope="col">Metric</th><th scope="col">Unit</th><th scope="col" class="num">${escapeHtml(baselineLabel)}</th><th scope="col" class="num">${escapeHtml(headLabel)}</th><th scope="col" class="num">Delta</th><th scope="col">Status</th></tr></thead>
<tbody>
${benchTableRows}
</tbody>
</table>
</div>
</section>
<section class="panel" aria-label="Unified diff">
<div class="panel-head">
<h2>Unified diff</h2>
<div class="stats"><span class="badge badge-muted">${diffFiles.length} file${diffFiles.length === 1 ? "" : "s"}</span><span class="badge badge-good">+${additions}</span><span class="badge badge-bad">-${deletions}</span></div>
</div>
<div class="controls">
<input id="diff-filter" type="search" placeholder="Filter files by path" aria-label="Filter diff files by path">
<label><input id="hide-context" type="checkbox"> Hide context lines</label>
<button id="theme-toggle" type="button">Theme: ${input.config.theme}</button>
<span id="diff-count" class="count">${diffFiles.length} of ${diffFiles.length} files</span>
</div>
<div id="diff-list">
${diffHtml}
</div>
</section>
<footer>Self-contained pull request artifact report. No external fonts, scripts, or images.</footer>
</main>
<script>${REPORT_SCRIPT}</script>
</body>
</html>
`;

  const htmlBytes = new TextEncoder().encode(html).byteLength;
  const stats: ReportStats = {
    benchmarkRuns: rows.length,
    regressions,
    improvements,
    unchanged,
    diffFiles: diffFiles.length,
    additions,
    deletions,
    htmlBytes,
  };

  return {
    ok: true,
    html,
    fileName,
    cliSnippet: buildCliSnippet(input.config, fileName),
    restSnippet: buildRestSnippet(input.config, fileName),
    stats,
    warnings,
  };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
