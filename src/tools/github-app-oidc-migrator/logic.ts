export const POLICY_CAP = 10;
export const TARGET_ACTION = "actions/create-github-app-token";
export const TARGET_VERSION = "v3.5.0";
export const TARGET_ACTION_REF = `${TARGET_ACTION}@${TARGET_VERSION}`;
export const MAX_WORKFLOW_CHARS = 200_000;
export const MAX_POLICY_CHARS = 20_000;
export const MAX_POLICY_LINES = 100;
export const MAX_ERROR_LOG_CHARS = 50_000;
export const MAX_BRANCHES = 30;

export const SAMPLE_REPOSITORY = "acme/checkout-api";
export const SAMPLE_WORKFLOW_PATH = ".github/workflows/release.yml";
export const SAMPLE_BRANCHES = "main, release/v2";
export const SAMPLE_EXISTING_POLICIES = `# repository | workflow file | branch | events
acme/checkout-api | .github/workflows/release.yml | main | push, workflow_dispatch`;
export const SAMPLE_ERROR_LOG = `Run actions/create-github-app-token@v3.5.0
Error: 401 Federated credential authentication failed
claims: {"repository":"acme/checkout-api","workflow_ref":"acme/checkout-api/.github/workflows/release.yml@refs/heads/release/v2","ref":"refs/heads/release/v2","event_name":"push"}`;
export const SAMPLE_WORKFLOW = `name: Release Bot

on:
  push:
    branches: [main, release/v2]
  workflow_dispatch:

jobs:
  release:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - id: app-token
        uses: actions/create-github-app-token@v3.4.0
        with:
          app-id: \${{ vars.APP_ID }}
          private-key: \${{ secrets.APP_PRIVATE_KEY }}
          owner: \${{ github.repository_owner }}
          permission-contents: write
      - name: Tag the release
        run: echo "token ready"

  sync-mirror:
    runs-on: ubuntu-latest
    permissions:
      contents: read
    steps:
      - uses: actions/checkout@v4
      - id: mirror-token
        uses: actions/create-github-app-token@v3
        with:
          client-id: \${{ vars.APP_CLIENT_ID }}
          private-key: \${{ secrets.APP_PRIVATE_KEY }}
          owner: \${{ github.repository_owner }}
          repositories: shared-config
          permission-contents: read
`;

export interface MigrationRequest {
  workflow: string;
  repository?: string;
  workflowPath?: string;
  trustedBranches?: string;
  existingPolicies?: string;
  errorLog?: string;
}

export interface PolicyEntry {
  repository: string;
  workflow: string;
  branch: string;
  events: string[];
  line: number;
}

export interface WorkflowSummary {
  name: string | null;
  events: string[];
  branchesByEvent: Record<string, string[]>;
  riskyEvents: string[];
}

export interface JobSummary {
  id: string;
  line: number;
  environment: string | null;
  usesReusableWorkflow: string | null;
  tokenSteps: number;
  migratedSteps: number;
  blockedSteps: number;
  shaPinned: boolean;
  idTokenWrite: boolean | null;
}

export interface BudgetBranch {
  branch: string;
  status: "covered" | "add" | "covered-events-mismatch";
  policy: PolicyEntry | null;
  missingEvents: string[];
}

export interface BudgetReport {
  status: "fits" | "over" | "existing-over" | "unconfigured";
  cap: number;
  repository: string;
  workflowPath: string;
  assumedWorkflowPath: boolean;
  workflowEvents: string[];
  existingCount: number;
  neededCount: number;
  addCount: number;
  usedCount: number;
  remaining: number;
  branches: BudgetBranch[];
  globs: string[];
  existingPolicies: PolicyEntry[];
}

export interface DebugFinding {
  severity: "error" | "warn" | "info" | "ok";
  code: string;
  message: string;
  fix?: string;
}

export interface LogMatch {
  code: string;
  title: string;
  cause: string;
  fix: string;
  line: number;
  excerpt: string;
}

export interface MigrationStats {
  jobs: number;
  tokenSteps: number;
  migratedSteps: number;
  upgradedRefs: number;
  removedPrivateKeys: number;
  clientIdFixes: number;
  permissionsUpdated: number;
  blockedSteps: number;
  existingPolicies: number;
  neededPolicies: number;
  addPolicies: number;
  usedPolicies: number;
  policyCap: number;
  debugErrors: number;
  debugWarnings: number;
}

export interface MigrationSuccess {
  ok: true;
  migratedWorkflow: string;
  workflow: WorkflowSummary;
  jobs: JobSummary[];
  warnings: string[];
  stats: MigrationStats;
  budget: BudgetReport;
  budgetText: string;
  debugFindings: DebugFinding[];
  logMatches: LogMatch[];
  debugText: string;
}

export interface MigrationFailure {
  ok: false;
  error: string;
  line?: number;
  column?: number;
}

export type MigrationResult = MigrationSuccess | MigrationFailure;

/* ------------------------------------------------------------------ */
/* Text helpers                                                        */
/* ------------------------------------------------------------------ */

function stripInlineComment(value: string): string {
  let quote: string | null = null;
  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (quote) {
      if (ch === quote) {
        if (quote === "'" && value[i + 1] === "'") {
          i++;
          continue;
        }
        quote = null;
      } else if (ch === "\\" && quote === '"') {
        i++;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === "#" && (i === 0 || /\s/.test(value[i - 1]))) return value.slice(0, i).trimEnd();
  }
  return value;
}

function inlineCommentPart(rawRest: string): string {
  let quote: string | null = null;
  for (let i = 0; i < rawRest.length; i++) {
    const ch = rawRest[i];
    if (quote) {
      if (ch === quote) {
        if (quote === "'" && rawRest[i + 1] === "'") {
          i++;
          continue;
        }
        quote = null;
      } else if (ch === "\\" && quote === '"') {
        i++;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === "#" && (i === 0 || /\s/.test(rawRest[i - 1]))) return rawRest.slice(i);
  }
  return "";
}

function stripQuotes(value: string): string {
  const trimmed = value.trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function splitFlowItems(inner: string): string[] {
  const items: string[] = [];
  let current = "";
  let quote: string | null = null;
  let depth = 0;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (quote) {
      current += ch;
      if (ch === quote) {
        if (quote === "'" && inner[i + 1] === "'") {
          current += inner[++i];
        } else {
          quote = null;
        }
      } else if (ch === "\\" && quote === '"' && i + 1 < inner.length) {
        current += inner[++i];
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === "[" || ch === "{") depth++;
    if (ch === "]" || ch === "}") depth--;
    if (ch === "," && depth === 0) {
      items.push(current);
      current = "";
      continue;
    }
    current += ch;
  }
  if (current.trim().length > 0 || items.length > 0) items.push(current);
  return items.map((item) => item.trim()).filter((item) => item.length > 0);
}

function splitKeyValue(part: string): { key: string; value: string } | null {
  let quote: string | null = null;
  for (let i = 0; i < part.length; i++) {
    const ch = part[i];
    if (quote) {
      if (ch === quote) {
        if (quote === "'" && part[i + 1] === "'") {
          i++;
          continue;
        }
        quote = null;
      } else if (ch === "\\" && quote === '"') {
        i++;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === ":") {
      return {
        key: stripQuotes(part.slice(0, i)),
        value: stripQuotes(stripInlineComment(part.slice(i + 1))),
      };
    }
  }
  return null;
}

function parseFlowEntries(raw: string): { key: string; value: string }[] | null {
  const trimmed = stripInlineComment(raw).trim();
  if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) return null;
  const inner = trimmed.slice(1, -1).trim();
  if (!inner) return [];
  const entries: { key: string; value: string }[] = [];
  for (const item of splitFlowItems(inner)) {
    const pair = splitKeyValue(item);
    if (!pair) return null;
    entries.push(pair);
  }
  return entries;
}

function parseInlineList(value: string): string[] {
  const trimmed = stripInlineComment(value).trim();
  if (!trimmed.startsWith("[") || !trimmed.endsWith("]")) return [];
  return splitFlowItems(trimmed.slice(1, -1))
    .map((item) => stripQuotes(item))
    .filter((item) => item.length > 0);
}

function spaces(count: number): string {
  return " ".repeat(Math.max(0, count));
}

function normalizeWorkflowPath(raw: string): string {
  let value = raw.trim();
  while (value.startsWith("./")) value = value.slice(2);
  return value;
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

function splitList(value: string): string[] {
  const items: string[] = [];
  for (const part of value.split(/[,\n]/)) {
    const trimmed = part.trim();
    if (trimmed && !items.includes(trimmed)) items.push(trimmed);
  }
  return items;
}

/* ------------------------------------------------------------------ */
/* Source line model and structure parsing                             */
/* ------------------------------------------------------------------ */

interface SourceLine {
  raw: string;
  indent: number;
  content: string;
  trimmed: string;
  ignored: boolean;
}

const KEY_RE = /^(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_.-]+))\s*:(.*)$/;
const TAB_INDENT_RE = /^[ \t]*\t/;

function toSourceLines(text: string): SourceLine[] {
  return text.split("\n").map((raw) => {
    const leading = /^[ ]*/.exec(raw)?.[0] ?? "";
    const indent = leading.length;
    const content = raw.slice(indent);
    const trimmed = content.trim();
    return {
      raw,
      indent,
      content,
      trimmed,
      ignored: trimmed.length === 0 || trimmed.startsWith("#"),
    };
  });
}

interface TopKeyInfo {
  key: string;
  line: number;
  value: string;
  blockEnd: number;
}

function parseTopKeys(lines: SourceLine[]): TopKeyInfo[] {
  const keys: TopKeyInfo[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.ignored || line.indent !== 0) continue;
    if (line.content.startsWith("-")) continue;
    const match = KEY_RE.exec(line.content);
    if (!match) continue;
    const key = match[1] ?? match[2] ?? match[3] ?? "";
    keys.push({
      key,
      line: i,
      value: stripQuotes(stripInlineComment(match[4] ?? "")),
      blockEnd: lines.length - 1,
    });
  }
  for (let i = 0; i < keys.length - 1; i++) {
    keys[i].blockEnd = keys[i + 1].line - 1;
  }
  return keys;
}

interface TriggerParse {
  events: string[];
  branchesByEvent: Record<string, string[]>;
}

function parseTriggers(lines: SourceLine[], onKey: TopKeyInfo): TriggerParse {
  const events: string[] = [];
  const branchesByEvent: Record<string, string[]> = {};
  const addEvent = (name: string) => {
    const clean = stripQuotes(name);
    if (!clean) return;
    if (!events.includes(clean)) events.push(clean);
    branchesByEvent[clean] ??= [];
  };

  if (onKey.value) {
    if (onKey.value.startsWith("[")) {
      for (const item of parseInlineList(onKey.value)) addEvent(item);
    } else if (onKey.value.startsWith("{")) {
      for (const entry of parseFlowEntries(onKey.value) ?? []) addEvent(entry.key);
    } else {
      addEvent(onKey.value);
    }
    return { events, branchesByEvent };
  }

  const blockLines: { line: SourceLine }[] = [];
  for (let i = onKey.line + 1; i <= onKey.blockEnd; i++) {
    if (!lines[i].ignored) blockLines.push({ line: lines[i] });
  }
  if (blockLines.length === 0) return { events, branchesByEvent };
  const baseIndent = Math.min(...blockLines.map(({ line }) => line.indent));
  const isList = blockLines.some(
    ({ line }) => line.indent === baseIndent && line.content.startsWith("-"),
  );

  if (isList) {
    for (let i = 0; i < blockLines.length; i++) {
      const line = blockLines[i].line;
      if (line.indent !== baseIndent || !line.content.startsWith("-")) continue;
      const name = stripQuotes(stripInlineComment(line.content.slice(1))).trim();
      if (name && !name.includes(":")) addEvent(name);
    }
    return { events, branchesByEvent };
  }

  let currentEvent: string | null = null;
  for (let i = 0; i < blockLines.length; i++) {
    const line = blockLines[i].line;
    if (line.indent === baseIndent && !line.content.startsWith("-")) {
      const match = KEY_RE.exec(line.content);
      if (!match) {
        currentEvent = null;
        continue;
      }
      const name = match[1] ?? match[2] ?? match[3] ?? "";
      addEvent(name);
      currentEvent = name;
      const inline = stripInlineComment(match[4] ?? "").trim();
      if (inline.startsWith("{")) {
        const branchMatch = /branches\s*:\s*(\[[^\]]*\])/.exec(inline);
        if (branchMatch) {
          for (const branch of parseInlineList(branchMatch[1])) {
            branchesByEvent[currentEvent].push(branch);
          }
        }
      }
      continue;
    }
    if (!currentEvent || line.indent <= baseIndent) continue;
    const branchLine = /^branches\s*:\s*(.*)$/.exec(line.content);
    if (!branchLine) continue;
    const value = stripInlineComment(branchLine[1] ?? "").trim();
    if (value.startsWith("[")) {
      for (const branch of parseInlineList(value)) branchesByEvent[currentEvent].push(branch);
      continue;
    }
    if (value.length > 0) continue;
    for (let j = i + 1; j < blockLines.length; j++) {
      const child = blockLines[j].line;
      if (child.indent <= line.indent) break;
      if (!child.content.startsWith("-")) continue;
      const branch = stripQuotes(stripInlineComment(child.content.slice(1))).trim();
      if (branch) branchesByEvent[currentEvent].push(branch);
    }
  }
  return { events, branchesByEvent };
}

interface FieldInfo {
  key: string;
  value: string;
  line: number;
  indent: number;
  endLine: number;
}

interface WithEntry {
  key: string;
  value: string;
  line: number;
  endLine: number;
  indent: number;
}

interface StepInfo {
  index: number;
  startLine: number;
  endLine: number;
  fields: FieldInfo[];
  withField: FieldInfo | null;
  withEntries: WithEntry[];
}

interface JobInfo {
  id: string;
  headerLine: number;
  headerIndent: number;
  directIndent: number;
  endLine: number;
  fields: FieldInfo[];
  steps: StepInfo[];
}

function parseBlockEntries(
  lines: SourceLine[],
  headerLine: number,
  headerIndent: number,
  limitEnd: number,
): WithEntry[] {
  const entries: WithEntry[] = [];
  let childIndent = -1;
  for (let i = headerLine + 1; i <= limitEnd; i++) {
    const line = lines[i];
    if (line.ignored) continue;
    if (line.indent <= headerIndent) break;
    if (childIndent === -1) childIndent = line.indent;
    if (line.indent !== childIndent) continue;
    const match = KEY_RE.exec(line.content);
    if (!match) continue;
    const key = match[1] ?? match[2] ?? match[3] ?? "";
    const value = stripQuotes(stripInlineComment(match[4] ?? ""));
    let endLine = i;
    for (let j = i + 1; j <= limitEnd; j++) {
      const next = lines[j];
      if (next.ignored) continue;
      if (next.indent <= childIndent) break;
      endLine = j;
    }
    entries.push({ key, value, line: i, endLine, indent: line.indent });
  }
  return entries;
}

function parseStepFields(
  lines: SourceLine[],
  startLine: number,
  endLine: number,
  stepIndent: number,
): { fields: FieldInfo[]; fieldIndent: number } {
  let fieldIndent = -1;
  let firstContent: string | null = null;
  const firstLine = lines[startLine];
  const dash = /^-\s+/.exec(firstLine.content);
  if (dash) {
    const rest = firstLine.content.slice(dash[0].length);
    if (rest.trim()) {
      fieldIndent = stepIndent + dash[0].length;
      firstContent = rest;
    }
  }
  if (fieldIndent === -1) {
    for (let i = startLine + 1; i <= endLine; i++) {
      const line = lines[i];
      if (line.ignored) continue;
      if (line.indent > stepIndent && (fieldIndent === -1 || line.indent < fieldIndent)) {
        fieldIndent = line.indent;
      }
    }
    if (fieldIndent === -1) fieldIndent = stepIndent + 2;
  }

  const fields: FieldInfo[] = [];
  const addField = (index: number, content: string, indent: number) => {
    const match = KEY_RE.exec(content);
    if (!match) return;
    const key = match[1] ?? match[2] ?? match[3] ?? "";
    const value = stripQuotes(stripInlineComment(match[4] ?? ""));
    let fieldEnd = index;
    for (let j = index + 1; j <= endLine; j++) {
      const next = lines[j];
      if (next.ignored) continue;
      if (next.indent <= fieldIndent) break;
      fieldEnd = j;
    }
    fields.push({ key, value, line: index, indent, endLine: fieldEnd });
  };

  if (firstContent !== null) addField(startLine, firstContent, fieldIndent);
  for (let i = startLine + 1; i <= endLine; i++) {
    const line = lines[i];
    if (line.ignored) continue;
    if (line.indent === fieldIndent) addField(i, line.content, fieldIndent);
    else if (line.indent < fieldIndent) break;
  }
  return { fields, fieldIndent };
}

function parseJobs(lines: SourceLine[], jobsKey: TopKeyInfo): JobInfo[] {
  const jobsIndent = lines[jobsKey.line].indent;
  let jobIndent = -1;
  for (let i = jobsKey.line + 1; i <= jobsKey.blockEnd; i++) {
    const line = lines[i];
    if (line.ignored) continue;
    if (line.indent > jobsIndent && (jobIndent === -1 || line.indent < jobIndent)) {
      jobIndent = line.indent;
    }
  }
  if (jobIndent === -1) return [];
  const headerLines: { id: string; line: number }[] = [];
  for (let i = jobsKey.line + 1; i <= jobsKey.blockEnd; i++) {
    const line = lines[i];
    if (line.ignored || line.indent !== jobIndent) continue;
    if (line.content.startsWith("-")) continue;
    const match = KEY_RE.exec(line.content);
    if (!match) continue;
    headerLines.push({ id: match[1] ?? match[2] ?? match[3] ?? "", line: i });
  }
  const jobs: JobInfo[] = [];
  for (let h = 0; h < headerLines.length; h++) {
    const header = headerLines[h];
    const endLine = h + 1 < headerLines.length ? headerLines[h + 1].line - 1 : jobsKey.blockEnd;
    let directIndent = -1;
    for (let i = header.line + 1; i <= endLine; i++) {
      const line = lines[i];
      if (line.ignored) continue;
      if (line.indent > jobIndent && (directIndent === -1 || line.indent < directIndent)) {
        directIndent = line.indent;
      }
    }
    if (directIndent === -1) directIndent = jobIndent + 2;
    const fields: FieldInfo[] = [];
    for (let i = header.line + 1; i <= endLine; i++) {
      const line = lines[i];
      if (line.ignored || line.indent !== directIndent) continue;
      if (line.content.startsWith("-")) continue;
      const match = KEY_RE.exec(line.content);
      if (!match) continue;
      const key = match[1] ?? match[2] ?? match[3] ?? "";
      const value = stripQuotes(stripInlineComment(match[4] ?? ""));
      let fieldEnd = i;
      for (let j = i + 1; j <= endLine; j++) {
        const next = lines[j];
        if (next.ignored) continue;
        if (next.indent <= directIndent) break;
        fieldEnd = j;
      }
      fields.push({ key, value, line: i, indent: line.indent, endLine: fieldEnd });
    }

    const steps: StepInfo[] = [];
    const stepsField = fields.find((field) => field.key.toLowerCase() === "steps");
    if (stepsField && stepsField.value === "") {
      let stepIndent = -1;
      for (let i = stepsField.line + 1; i <= stepsField.endLine; i++) {
        const line = lines[i];
        if (line.ignored) continue;
        if (line.indent > stepsField.indent) {
          if (stepIndent === -1 || line.indent < stepIndent) stepIndent = line.indent;
        }
      }
      if (stepIndent !== -1) {
        const starts: number[] = [];
        for (let i = stepsField.line + 1; i <= stepsField.endLine; i++) {
          const line = lines[i];
          if (line.ignored) continue;
          if (line.indent === stepIndent && /^-(?:\s|$)/.test(line.content)) {
            starts.push(i);
          } else if (line.indent < stepIndent) {
            break;
          }
        }
        for (let s = 0; s < starts.length; s++) {
          const startLine = starts[s];
          const stepEnd = s + 1 < starts.length ? starts[s + 1] - 1 : stepsField.endLine;
          const parsed = parseStepFields(lines, startLine, stepEnd, stepIndent);
          const withField = parsed.fields.find((field) => field.key.toLowerCase() === "with");
          const withEntries =
            withField && withField.value === ""
              ? parseBlockEntries(lines, withField.line, withField.indent, withField.endLine)
              : [];
          steps.push({
            index: s,
            startLine,
            endLine: stepEnd,
            fields: parsed.fields,
            withField: withField ?? null,
            withEntries,
          });
        }
      }
    }

    jobs.push({
      id: header.id,
      headerLine: header.line,
      headerIndent: jobIndent,
      directIndent,
      endLine,
      fields,
      steps,
    });
  }
  return jobs;
}

interface PermissionEntryInfo {
  key: string;
  value: string;
  line: number;
  indent: number;
}

interface ParsedPermissions {
  kind: "block" | "flow" | "scalar";
  line: number;
  indent: number;
  endLine: number;
  childIndent: number;
  scalarValue: string;
  entries: PermissionEntryInfo[];
  flowEntries: { key: string; value: string }[];
}

function parsePermissions(lines: SourceLine[], keyLine: number): ParsedPermissions | null {
  const line = lines[keyLine];
  const colon = line.content.indexOf(":");
  if (colon === -1) return null;
  const rest = stripInlineComment(line.content.slice(colon + 1)).trim();
  if (rest.startsWith("{")) {
    const flowEntries = parseFlowEntries(rest);
    if (!flowEntries) return null;
    return {
      kind: "flow",
      line: keyLine,
      indent: line.indent,
      endLine: keyLine,
      childIndent: line.indent + 2,
      scalarValue: "",
      entries: [],
      flowEntries,
    };
  }
  if (rest.length > 0) {
    return {
      kind: "scalar",
      line: keyLine,
      indent: line.indent,
      endLine: keyLine,
      childIndent: line.indent + 2,
      scalarValue: stripQuotes(rest),
      entries: [],
      flowEntries: [],
    };
  }
  const entries: PermissionEntryInfo[] = [];
  let endLine = keyLine;
  let childIndent = -1;
  for (let i = keyLine + 1; i < lines.length; i++) {
    const current = lines[i];
    if (current.ignored) continue;
    if (current.indent <= line.indent) break;
    if (childIndent === -1) childIndent = current.indent;
    if (current.indent === childIndent) {
      const match = KEY_RE.exec(current.content);
      if (match) {
        entries.push({
          key: match[1] ?? match[2] ?? match[3] ?? "",
          value: stripQuotes(stripInlineComment(match[4] ?? "")),
          line: i,
          indent: current.indent,
        });
      }
    }
    endLine = i;
  }
  return {
    kind: "block",
    line: keyLine,
    indent: line.indent,
    endLine,
    childIndent: childIndent === -1 ? line.indent + 2 : childIndent,
    scalarValue: "",
    entries,
    flowEntries: [],
  };
}

/* ------------------------------------------------------------------ */
/* Policy inventory                                                    */
/* ------------------------------------------------------------------ */

const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const EVENT_RE = /^[a-z][a-z0-9_]*$/;
const WILDCARD_RE = /[*?[\]!]/;
const RISKY_EVENTS = ["pull_request_target", "issue_comment", "workflow_run"];

function parsePolicyInventory(
  text: string,
): { ok: true; policies: PolicyEntry[]; warnings: string[] } | { ok: false; error: string } {
  const policies: PolicyEntry[] = [];
  const warnings: string[] = [];
  if (text.length > MAX_POLICY_CHARS) {
    return {
      ok: false,
      error: `Policy inventory is ${text.length.toLocaleString("en-US")} characters, over the ${MAX_POLICY_CHARS.toLocaleString("en-US")}-character limit.`,
    };
  }
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  if (lines.length > MAX_POLICY_LINES) {
    return {
      ok: false,
      error: `Policy inventory has ${lines.length} lines, over the ${MAX_POLICY_LINES}-line limit. Keep only this app's policies.`,
    };
  }
  for (let i = 0; i < lines.length; i++) {
    const lineNumber = i + 1;
    const rawLine = lines[i].trim();
    if (!rawLine || rawLine.startsWith("#")) continue;
    const parts = rawLine.split("|").map((part) => part.trim());
    if (parts.length !== 4) {
      return {
        ok: false,
        error: `Policy inventory line ${lineNumber}: expected "repository | workflow file | branch | events".`,
      };
    }
    const [repository, workflowRaw, branchRaw, eventsRaw] = parts;
    if (!REPO_RE.test(repository)) {
      return {
        ok: false,
        error: `Policy inventory line ${lineNumber}: repository "${repository}" must use the owner/repo form.`,
      };
    }
    const workflow = normalizeWorkflowPath(workflowRaw);
    if (!/^\.github\/workflows\/[^/\s]+\.ya?ml$/i.test(workflow)) {
      return {
        ok: false,
        error: `Policy inventory line ${lineNumber}: workflow file "${workflowRaw}" must be a .github/workflows/<file>.yml or .yaml path.`,
      };
    }
    const branch = branchRaw.replace(/^refs\/heads\//, "");
    if (!branch || /\s/.test(branch)) {
      return {
        ok: false,
        error: `Policy inventory line ${lineNumber}: branch is required and cannot contain spaces.`,
      };
    }
    if (WILDCARD_RE.test(branch)) {
      warnings.push(
        `Policy inventory line ${lineNumber}: branch "${branch}" uses a wildcard. A policy trusts one concrete branch; verify how this matches the ref claim.`,
      );
    }
    const eventItems = splitList(eventsRaw).map((event) => event.toLowerCase());
    if (eventItems.length === 0) {
      return {
        ok: false,
        error: `Policy inventory line ${lineNumber}: list at least one trigger event, such as push or workflow_dispatch.`,
      };
    }
    if (eventItems.length > 30) {
      return {
        ok: false,
        error: `Policy inventory line ${lineNumber}: too many events (30 maximum).`,
      };
    }
    for (const event of eventItems) {
      if (!EVENT_RE.test(event)) {
        return {
          ok: false,
          error: `Policy inventory line ${lineNumber}: "${event}" is not a valid GitHub Actions event name.`,
        };
      }
    }
    policies.push({
      repository,
      workflow,
      branch,
      events: eventItems,
      line: lineNumber,
    });
  }
  return { ok: true, policies, warnings };
}

/* ------------------------------------------------------------------ */
/* Action version handling                                             */
/* ------------------------------------------------------------------ */

interface ActionRefResolution {
  newRef: string;
  refChanged: boolean;
  shaPinned: boolean;
  warning: string | null;
}

function resolveActionRef(currentRef: string | null): ActionRefResolution {
  if (currentRef === null || currentRef === "") {
    return {
      newRef: TARGET_VERSION,
      refChanged: true,
      shaPinned: false,
      warning: `had no version; added @${TARGET_VERSION}.`,
    };
  }
  if (/^[0-9a-f]{40}$/i.test(currentRef) || /^[0-9a-f]{64}$/i.test(currentRef)) {
    return {
      newRef: currentRef,
      refChanged: false,
      shaPinned: true,
      warning: `pins the action to a commit SHA (${currentRef.slice(0, 12)}...). Verify it is v3.5.0 or later, or pin @${TARGET_VERSION} instead.`,
    };
  }
  const match = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?$/.exec(currentRef);
  if (!match) {
    return {
      newRef: TARGET_VERSION,
      refChanged: true,
      shaPinned: false,
      warning: `replaced non-version ref "${currentRef}" with ${TARGET_VERSION}.`,
    };
  }
  const major = Number(match[1]);
  const minor = match[2] === undefined ? -1 : Number(match[2]);
  const patch = match[3] === undefined ? -1 : Number(match[3]);
  const prerelease = match[4];
  let satisfies = false;
  if (major > 3) satisfies = true;
  else if (major === 3) {
    if (minor === -1) satisfies = false;
    else if (minor > 5) satisfies = true;
    else if (minor === 5) {
      if (prerelease) satisfies = false;
      else satisfies = true;
    } else satisfies = false;
  }
  if (satisfies) {
    return { newRef: currentRef, refChanged: false, shaPinned: false, warning: null };
  }
  let warning: string;
  if (major < 3) {
    warning = `upgraded ${currentRef} to ${TARGET_VERSION}; v2 and earlier do not support OIDC.`;
  } else if (prerelease) {
    warning = `replaced pre-release ${currentRef} with stable ${TARGET_VERSION}.`;
  } else if (minor === -1 && major === 3) {
    warning = `pinned floating ${currentRef} to ${TARGET_VERSION} so OIDC support is guaranteed.`;
  } else if (minor === 5 && patch === -1) {
    warning = `pinned ${currentRef} to ${TARGET_VERSION}.`;
  } else {
    warning = `upgraded ${currentRef} to ${TARGET_VERSION}.`;
  }
  return { newRef: TARGET_VERSION, refChanged: true, shaPinned: false, warning };
}

function parseUsesValue(value: string): { path: string; ref: string | null } | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const at = trimmed.indexOf("@");
  if (at === -1) return { path: trimmed, ref: null };
  return { path: trimmed.slice(0, at), ref: trimmed.slice(at + 1) };
}

function rewriteUsesRaw(raw: string, newValue: string): string | null {
  const match = /^(\s*(?:-\s+)?uses\s*:\s*)(["']?)([^'"\s#]+)\2(\s*#.*)?$/.exec(raw);
  if (!match) return null;
  return `${match[1]}${match[2]}${newValue}${match[2]}${match[4] ?? ""}`;
}

function resolveClientIdValue(raw: string): {
  value: string;
  changed: boolean;
  warning: string | null;
} {
  const value = stripQuotes(raw).trim();
  if (!value) {
    return {
      value: "${{ vars.APP_CLIENT_ID }}",
      changed: true,
      warning:
        "app-id was empty; wrote ${{ vars.APP_CLIENT_ID }}. Store the app's client ID in that variable.",
    };
  }
  if (/^\d+$/.test(value)) {
    return {
      value: "${{ vars.APP_CLIENT_ID }}",
      changed: true,
      warning: `app-id ${value} is a numeric app ID, not a client ID; wrote \${{ vars.APP_CLIENT_ID }}. Store the app's client ID in that variable.`,
    };
  }
  if (/^Iv[A-Za-z0-9._-]{3,}$/.test(value)) {
    return { value, changed: false, warning: null };
  }
  const expression = /^\$\{\{\s*(vars|secrets|env)\.([A-Za-z0-9_]+)\s*\}\}$/.exec(value);
  if (expression) {
    const name = expression[2];
    if (/CLIENT_ID/i.test(name)) return { value, changed: false, warning: null };
    if (/APP_ID$/i.test(name) || /^APP_ID$/i.test(name)) {
      return {
        value: "${{ vars.APP_CLIENT_ID }}",
        changed: true,
        warning: `referenced ${value} for app-id; switched to \${{ vars.APP_CLIENT_ID }}. Store the app's client ID in that variable.`,
      };
    }
    return {
      value,
      changed: false,
      warning: `renamed app-id to client-id; confirm ${value} holds the app's client ID, not the numeric app ID.`,
    };
  }
  return {
    value,
    changed: false,
    warning:
      "renamed app-id to client-id; confirm the value is the app's client ID, not the numeric app ID.",
  };
}

/* ------------------------------------------------------------------ */
/* Policy budget                                                       */
/* ------------------------------------------------------------------ */

interface BranchParse {
  branches: string[];
  globs: string[];
  warnings: string[];
}

function parseTrustedBranches(input: string, triggers: TriggerParse): BranchParse {
  const warnings: string[] = [];
  let candidates = splitList(input).map((branch) => branch.replace(/^refs\/heads\//, ""));
  if (candidates.length === 0) {
    const derived: string[] = [];
    for (const event of triggers.events) {
      for (const branch of triggers.branchesByEvent[event] ?? []) {
        if (!derived.includes(branch)) derived.push(branch);
      }
    }
    candidates = derived;
  }
  const branches: string[] = [];
  const globs: string[] = [];
  for (const candidate of candidates) {
    if (!candidate) continue;
    if (WILDCARD_RE.test(candidate)) {
      if (!globs.includes(candidate)) globs.push(candidate);
      continue;
    }
    if (!branches.includes(candidate)) branches.push(candidate);
  }
  if (branches.length === 0) {
    branches.push("main");
    warnings.push(
      "No concrete trusted branch was set or found in the workflow triggers; assumed main for the budget. Change the trusted branches field if the policy targets another branch.",
    );
  }
  if (globs.length > 0) {
    warnings.push(
      `Branch pattern${globs.length === 1 ? "" : "s"} ${globs.join(", ")} not counted: a workload federation policy trusts one concrete branch, so count each concrete branch as its own policy.`,
    );
  }
  if (branches.length > MAX_BRANCHES) {
    warnings.push(
      `Trusted branches were capped at ${MAX_BRANCHES}; only the first ${MAX_BRANCHES} are budgeted.`,
    );
    branches.length = MAX_BRANCHES;
  }
  return { branches, globs, warnings };
}

function buildBudget(args: {
  repository: string;
  workflowPath: string;
  assumedWorkflowPath: boolean;
  workflowEvents: string[];
  branches: string[];
  globs: string[];
  policies: PolicyEntry[];
}): { report: BudgetReport; warnings: string[] } {
  const { repository, workflowPath, workflowEvents, branches, globs, policies } = args;
  const warnings: string[] = [];
  const branchReports: BudgetBranch[] = [];
  const scopedPolicies = repository
    ? policies.filter(
        (policy) =>
          policy.repository.toLowerCase() === repository.toLowerCase() &&
          policy.workflow === workflowPath,
      )
    : [];

  for (const branch of branches) {
    const match = scopedPolicies.find((policy) => policy.branch === branch) ?? null;
    if (!match) {
      branchReports.push({ branch, status: "add", policy: null, missingEvents: [] });
      continue;
    }
    const missingEvents = workflowEvents.filter((event) => !match.events.includes(event));
    if (missingEvents.length > 0) {
      branchReports.push({
        branch,
        status: "covered-events-mismatch",
        policy: match,
        missingEvents,
      });
      warnings.push(
        `Existing policy for ${repository} / ${workflowPath} / ${branch} does not allow ${missingEvents.join(", ")}. Runs on those events will get 401 until the policy events include them.`,
      );
    } else {
      branchReports.push({ branch, status: "covered", policy: match, missingEvents: [] });
    }
  }

  const existingCount = policies.length;
  const neededCount = branches.length;
  const addCount = branchReports.filter((report) => report.status === "add").length;
  const coveredCount = neededCount - addCount;
  const usedCount = existingCount + addCount;
  const remaining = POLICY_CAP - usedCount;
  let status: BudgetReport["status"];
  if (!repository || !workflowPath) status = "unconfigured";
  else if (existingCount > POLICY_CAP) status = "existing-over";
  else if (usedCount > POLICY_CAP) status = "over";
  else status = "fits";

  if (status === "existing-over") {
    warnings.push(
      `Policy inventory lists ${existingCount} policies for this app, over the ${POLICY_CAP}-policy preview cap. Delete stale policies before adding ${addCount} new one${addCount === 1 ? "" : "s"}.`,
    );
  } else if (status === "over") {
    warnings.push(
      `Policy budget is over the ${POLICY_CAP}-policy cap: ${existingCount} existing + ${addCount} new = ${usedCount}. Move callers to another private org-owned app or remove trusted branches.`,
    );
  }
  if (repository && coveredCount > 0 && addCount === 0 && existingCount === 0) {
    warnings.push("The workflow already has every needed policy in the inventory.");
  }

  const report: BudgetReport = {
    status,
    cap: POLICY_CAP,
    repository,
    workflowPath,
    assumedWorkflowPath: args.assumedWorkflowPath,
    workflowEvents,
    existingCount,
    neededCount,
    addCount,
    usedCount,
    remaining,
    branches: branchReports,
    globs,
    existingPolicies: policies,
  };
  return { report, warnings };
}

function formatBudgetText(report: BudgetReport, reusableCallers: string[]): string {
  const lines: string[] = [];
  lines.push("Workload federation policy budget (GitHub Apps public preview)");
  lines.push(
    `Cap: ${report.cap} policies per GitHub App. One policy trusts one workflow file in one repository on one branch.`,
  );
  lines.push("");
  lines.push("Target");
  lines.push(`  repository:        ${report.repository || "(not set)"}`);
  lines.push(
    `  workflow file:     ${report.workflowPath || "(not set)"}${report.assumedWorkflowPath ? " (assumed from workflow name)" : ""}`,
  );
  lines.push(
    `  workflow events:   ${report.workflowEvents.length > 0 ? report.workflowEvents.join(", ") : "(none parsed from on:)"}`,
  );
  lines.push(
    `  trusted branches:  ${report.branches.map((branch) => branch.branch).join(", ") || "(none)"}`,
  );
  lines.push(`  existing policies: ${report.existingCount} of ${report.cap}`);
  lines.push("");

  lines.push("Existing policies");
  if (report.existingPolicies.length === 0) {
    lines.push("  (none listed)");
  } else {
    for (let i = 0; i < report.existingPolicies.length; i++) {
      const policy = report.existingPolicies[i];
      lines.push(
        `  ${i + 1}. ${policy.repository} | ${policy.workflow} | ${policy.branch} | ${policy.events.join(", ")}`,
      );
    }
  }
  lines.push("");

  if (report.status === "unconfigured") {
    lines.push(
      "Result: UNCONFIGURED - add a repository in owner/repo form to count policies against the cap.",
    );
    return lines.join("\n");
  }

  lines.push("Per-branch coverage for this workflow");
  let nextPolicyNumber = report.existingCount + 1;
  const toCreate: string[] = [];
  for (const branch of report.branches) {
    if (branch.status === "covered") {
      lines.push(
        `  [covered] ${branch.branch} - existing policy allows ${branch.policy?.events.join(", ")}`,
      );
    } else if (branch.status === "covered-events-mismatch") {
      lines.push(
        `  [update]  ${branch.branch} - existing policy is missing event${branch.missingEvents.length === 1 ? "" : "s"}: ${branch.missingEvents.join(", ")}`,
      );
    } else {
      lines.push(`  [add]     ${branch.branch} -> policy ${nextPolicyNumber} of ${report.cap}`);
      toCreate.push(
        `${report.repository} | ${report.workflowPath} | ${branch.branch} | ${report.workflowEvents.length > 0 ? report.workflowEvents.join(", ") : "push"}`,
      );
      nextPolicyNumber++;
    }
  }
  lines.push("");

  if (report.status === "fits") {
    lines.push(
      `Result: FITS - ${report.usedCount} of ${report.cap} policies used, ${report.remaining} remaining.`,
    );
  } else if (report.status === "over") {
    lines.push(
      `Result: OVER CAP - ${report.addCount} new polic${report.addCount === 1 ? "y" : "ies"} needed, ${report.existingCount + report.addCount} total against a cap of ${report.cap}.`,
    );
  } else {
    lines.push(
      `Result: OVER CAP - the inventory already lists ${report.existingCount} policies against a cap of ${report.cap}.`,
    );
  }

  if (toCreate.length > 0) {
    lines.push("");
    lines.push("Policies to create (same format as the inventory field)");
    for (const policy of toCreate) lines.push(`  ${policy}`);
  }
  if (report.status !== "fits") {
    lines.push("");
    lines.push("Next steps");
    lines.push(
      `  - Remove a trusted branch or split the remaining callers onto another private org-owned GitHub App; each app has its own ${report.cap}-policy cap.`,
    );
    lines.push("  - Delete stale policies that no workflow uses.");
    lines.push(
      "  - Remember that each caller workflow of a reusable workflow consumes its own policy.",
    );
  }
  if (reusableCallers.length > 0) {
    lines.push("");
    lines.push("Reusable workflow callers in this workflow");
    for (const caller of reusableCallers) lines.push(`  - ${caller}`);
    lines.push(
      "  Each caller workflow file needs its own policy because workflow_ref is always the top-level workflow.",
    );
  }
  lines.push("");
  lines.push("Preview limits");
  lines.push(
    "  - Private apps owned by an organization only; workflows must be in the same organization.",
  );
  lines.push("  - GitHub Actions is the only supported issuer.");
  lines.push(
    "  - An app with workload federation policies cannot be made public or transferred until its policies are deleted.",
  );
  return lines.join("\n");
}

/* ------------------------------------------------------------------ */
/* 401 debug report                                                    */
/* ------------------------------------------------------------------ */

interface LogDecoder {
  code: string;
  test: RegExp;
  title: string;
  cause: string;
  fix: string;
}

const LOG_DECODERS: LogDecoder[] = [
  {
    code: "oidc-401",
    test: /federated credential authentication failed|401\b[^\n]*federated/i,
    title: "401 Federated credential authentication failed",
    cause:
      "The workflow's OIDC token does not match any workload federation policy on the app. Every condition in a policy must match: repository, workflow_ref (top-level caller workflow), ref (branch), event_name, and any optional claims such as environment.",
    fix: "Compare every printed claim with the policy. Typical mismatches: the trigger event is not in the policy's selected events, the branch has no policy, the workflow path is wrong, or a reusable workflow uses the called file instead of the caller.",
  },
  {
    code: "oidc-token",
    test: /ACTIONS_ID_TOKEN_REQUEST|can'?t get (?:an )?OIDC token|unable to (?:get|request) (?:an )?OIDC token|id-token:\s*write/i,
    title: "The workflow can't get an OIDC token",
    cause:
      "The job does not have id-token: write, so GitHub's OIDC provider cannot issue a token for the run.",
    fix: "Add id-token: write to the job permissions and keep the other scopes the job needs, such as contents: read. Setting permissions makes unlisted scopes none.",
  },
  {
    code: "private-key",
    test: /private[- ]?key|app-id/i,
    title: "The action asks for a private key",
    cause:
      "The workflow still supplies private-key, uses the app-id input, or references an action version older than v3.5.0. A supplied private key wins over OIDC.",
    fix: "Use actions/create-github-app-token@v3.5.0 or later, pass client-id instead of app-id, and remove the private-key input.",
  },
  {
    code: "enterprise",
    test: /\benterprise\b/i,
    title: "Enterprise installations are not federated",
    cause: "The enterprise input still requires a private key in the workload federation preview.",
    fix: "Keep private-key for steps that set enterprise, or remove the enterprise input and use a github.com organization app.",
  },
  {
    code: "org-private",
    test: /owned by an organization|only on this account|private app/i,
    title: "App or workflow is outside the preview scope",
    cause:
      "Workload federation for GitHub Apps supports private apps owned by an organization, with workflows in that same organization. GitHub Actions is the only issuer.",
    fix: "Check the app is private and owned by the organization, and that the workflow repository belongs to the same organization.",
  },
  {
    code: "claims-printed",
    test: /workflow_ref|job_workflow_ref|\bclaims\b\s*[:[]/i,
    title: "OIDC claims printed by the action",
    cause:
      "Version 3.5.0 and later print the token claims when GitHub returns 401, so you can compare them with the policy.",
    fix: "Compare repository, workflow_ref (top-level workflow file), ref (refs/heads/<branch>), event_name, and environment with every condition in the policy.",
  },
];

const ERROR_DECODER_ROWS: { title: string; detail: string }[] = [
  {
    title: "401 Federated credential authentication failed",
    detail:
      "The OIDC token does not match any workload federation policy. Inspect the claims and compare them with the policy.",
  },
  {
    title: "The workflow can't get an OIDC token",
    detail: "The job is missing id-token: write in its permissions.",
  },
  {
    title: "The action asks for a private key",
    detail:
      "Use the client-id input instead of app-id, and reference actions/create-github-app-token as at least v3 or pin v3.5.0 or later.",
  },
];

function scanErrorLog(text: string): LogMatch[] {
  if (!text.trim()) return [];
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const matches: LogMatch[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].trim();
    if (!raw) continue;
    for (const decoder of LOG_DECODERS) {
      if (seen.has(decoder.code)) continue;
      if (!decoder.test.test(raw)) continue;
      seen.add(decoder.code);
      matches.push({
        code: decoder.code,
        title: decoder.title,
        cause: decoder.cause,
        fix: decoder.fix,
        line: i + 1,
        excerpt: raw.length > 180 ? `${raw.slice(0, 177)}...` : raw,
      });
      break;
    }
    if (matches.length >= 10) break;
  }
  return matches;
}

function sortFindings(findings: DebugFinding[]): DebugFinding[] {
  const rank: Record<DebugFinding["severity"], number> = { error: 0, warn: 1, info: 2, ok: 3 };
  return findings
    .map((finding, index) => ({ finding, index }))
    .sort((a, b) => rank[a.finding.severity] - rank[b.finding.severity] || a.index - b.index)
    .map(({ finding }) => finding);
}

function formatDebugText(args: {
  findings: DebugFinding[];
  logMatches: LogMatch[];
  repository: string;
  workflowPath: string;
  branches: string[];
}): string {
  const { findings, logMatches, repository, workflowPath, branches } = args;
  const errors = findings.filter((finding) => finding.severity === "error").length;
  const warnings = findings.filter((finding) => finding.severity === "warn").length;
  const lines: string[] = [];
  lines.push("401 Federated credential authentication failed - debug report");
  lines.push(
    `Scope: repository ${repository || "(not set)"} | workflow ${workflowPath || "(not set)"} | branches ${branches.join(", ") || "(none)"}`,
  );
  lines.push("");
  let verdict: string;
  if (errors > 0) {
    verdict = `${errors} error${errors === 1 ? "" : "s"} and ${warnings} warning${warnings === 1 ? "" : "s"}. Fix the errors first; the pasted log matched ${logMatches.length} known signature${logMatches.length === 1 ? "" : "s"}.`;
  } else if (logMatches.length > 0) {
    verdict = `No workflow or policy mismatch found in the current inputs. The pasted log matches: ${logMatches.map((match) => match.title).join("; ")}.`;
  } else if (warnings > 0) {
    verdict = `No blocking error found in the migrated workflow or policy inventory. Review ${warnings} warning${warnings === 1 ? "" : "s"}.`;
  } else {
    verdict = "No OIDC problem found in the migrated workflow and policy inventory.";
  }
  lines.push(`Verdict: ${verdict}`);
  lines.push("");
  lines.push("Checks");
  if (findings.length === 0) {
    lines.push("  (none)");
  } else {
    for (const finding of findings) {
      lines.push(`  [${finding.severity.toUpperCase()}] ${finding.code}: ${finding.message}`);
      if (finding.fix) lines.push(`      Fix: ${finding.fix}`);
    }
  }
  lines.push("");
  lines.push("Error log matches");
  if (logMatches.length === 0) {
    lines.push("  (no error log pasted, or no known signature found)");
  } else {
    for (const match of logMatches) {
      lines.push(`  Line ${match.line}: ${match.excerpt}`);
      lines.push(`    ${match.title}`);
      lines.push(`    Cause: ${match.cause}`);
      lines.push(`    Fix: ${match.fix}`);
    }
  }
  lines.push("");
  lines.push("Documented troubleshooting reference (GitHub Docs)");
  for (let i = 0; i < ERROR_DECODER_ROWS.length; i++) {
    const row = ERROR_DECODER_ROWS[i];
    lines.push(`  ${i + 1}. ${row.title}`);
    lines.push(`     ${row.detail}`);
  }
  lines.push("");
  lines.push("Preview scope reminders");
  lines.push(
    "  - Private GitHub App owned by an organization; workflows in the same organization; GitHub Actions is the only issuer.",
  );
  lines.push(
    "  - Ten policies per app; each policy trusts one workflow file in one repository on one branch.",
  );
  lines.push(
    "  - Policies pin the app: it cannot be made public or transferred until its policies are deleted.",
  );
  return lines.join("\n");
}

/* ------------------------------------------------------------------ */
/* Main migration                                                      */
/* ------------------------------------------------------------------ */

function validateRepository(raw: string): { value: string; warning: string | null } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { value: "", warning: "Repository is not set; the policy budget is unconfigured." };
  }
  if (!REPO_RE.test(trimmed)) {
    return {
      value: "",
      warning: `Repository "${trimmed}" is not in owner/repo form; the policy budget is unconfigured.`,
    };
  }
  return { value: trimmed, warning: null };
}

export function migrateGitHubAppOidc(request: MigrationRequest): MigrationResult {
  const sourceWorkflow = request.workflow ?? "";
  if (!sourceWorkflow.trim()) {
    return {
      ok: false,
      error: "Paste a GitHub Actions workflow YAML first, or click Load Example.",
    };
  }
  if (sourceWorkflow.length > MAX_WORKFLOW_CHARS) {
    return {
      ok: false,
      error: `Workflow is ${sourceWorkflow.length.toLocaleString("en-US")} characters, over the ${MAX_WORKFLOW_CHARS.toLocaleString("en-US")}-character limit.`,
    };
  }
  const errorLog = request.errorLog ?? "";
  if (errorLog.length > MAX_ERROR_LOG_CHARS) {
    return {
      ok: false,
      error: `Error log is ${errorLog.length.toLocaleString("en-US")} characters, over the ${MAX_ERROR_LOG_CHARS.toLocaleString("en-US")}-character limit.`,
    };
  }

  const normalized = sourceWorkflow.replace(/\r\n?/g, "\n");
  const rawLines = normalized.split("\n");
  for (let i = 0; i < rawLines.length; i++) {
    if (TAB_INDENT_RE.test(rawLines[i])) {
      return {
        ok: false,
        line: i + 1,
        error: "Tabs cannot indent YAML. Replace the leading tab with spaces and run again.",
      };
    }
  }
  const lines = toSourceLines(normalized);
  const topKeys = parseTopKeys(lines);
  if (topKeys.length === 0) {
    return {
      ok: false,
      line: 1,
      error:
        "Input is not a GitHub Actions workflow: no top-level YAML keys found. Paste the contents of a .github/workflows/*.yml file.",
    };
  }
  const jobsKey = topKeys.find((key) => key.key === "jobs");
  if (!jobsKey) {
    return {
      ok: false,
      error: "No top-level 'jobs:' mapping found. Paste a complete GitHub Actions workflow file.",
    };
  }

  const policyParsed = parsePolicyInventory(request.existingPolicies ?? "");
  if (!policyParsed.ok) {
    return { ok: false, error: policyParsed.error };
  }

  const warnings: string[] = [];
  const warningSet = new Set<string>();
  const addWarning = (message: string) => {
    if (warningSet.has(message)) return;
    warningSet.add(message);
    warnings.push(message);
  };
  for (const warning of policyParsed.warnings) addWarning(warning);

  const nameKey = topKeys.find((key) => key.key === "name");
  const workflowName = nameKey ? stripQuotes(nameKey.value) : null;
  const onKey = topKeys.find((key) => key.key === "on");
  const triggers: TriggerParse = onKey
    ? parseTriggers(lines, onKey)
    : { events: [], branchesByEvent: {} };
  const riskyEvents = triggers.events.filter((event) => RISKY_EVENTS.includes(event));

  const edits = new Map<number, string[]>();
  const replaceLine = (index: number, replacement: string | string[]) => {
    edits.set(index, Array.isArray(replacement) ? replacement : [replacement]);
  };
  const deleteRange = (start: number, end: number) => {
    for (let i = start; i <= end; i++) edits.set(i, []);
  };
  const insertAfter = (index: number, newLines: string[]) => {
    const existing = edits.get(index);
    if (existing) edits.set(index, [...existing, ...newLines]);
    else edits.set(index, [lines[index].raw, ...newLines]);
  };

  const jobInfos = parseJobs(lines, jobsKey);
  const jobSummaries: JobSummary[] = [];
  const reusableCallerNotes: string[] = [];
  const stats: MigrationStats = {
    jobs: jobInfos.length,
    tokenSteps: 0,
    migratedSteps: 0,
    upgradedRefs: 0,
    removedPrivateKeys: 0,
    clientIdFixes: 0,
    permissionsUpdated: 0,
    blockedSteps: 0,
    existingPolicies: policyParsed.policies.length,
    neededPolicies: 0,
    addPolicies: 0,
    usedPolicies: 0,
    policyCap: POLICY_CAP,
    debugErrors: 0,
    debugWarnings: 0,
  };

  const topPermissionsKey = topKeys.find((key) => key.key === "permissions");
  const topPermissionsParsed = topPermissionsKey
    ? parsePermissions(lines, topPermissionsKey.line)
    : null;
  if (topPermissionsKey && !topPermissionsParsed) {
    addWarning(
      `Line ${topPermissionsKey.line + 1}: could not parse the workflow-level permissions block. Add id-token: write to the jobs that call create-github-app-token manually.`,
    );
  }

  const applyJobPermissions = (
    job: JobInfo,
  ): { idTokenWrite: boolean | null; changed: boolean } => {
    const jobPermField = job.fields.find((field) => field.key.toLowerCase() === "permissions");
    const entryIndent = job.directIndent + 2;

    if (jobPermField) {
      const parsed = parsePermissions(lines, jobPermField.line);
      if (!parsed) {
        addWarning(
          `Job "${job.id}": could not parse its permissions at line ${jobPermField.line + 1}. Add id-token: write manually.`,
        );
        return { idTokenWrite: null, changed: false };
      }
      if (parsed.kind === "block") {
        const existing = parsed.entries.find((entry) => entry.key.toLowerCase() === "id-token");
        if (existing) {
          if (existing.value === "write") return { idTokenWrite: true, changed: false };
          replaceLine(existing.line, `${spaces(existing.indent)}id-token: write`);
          addWarning(
            `Job "${job.id}": changed id-token from "${existing.value}" to "write" at line ${existing.line + 1}.`,
          );
          return { idTokenWrite: true, changed: true };
        }
        insertAfter(parsed.endLine, [`${spaces(parsed.childIndent)}id-token: write`]);
        return { idTokenWrite: true, changed: true };
      }
      if (parsed.kind === "flow") {
        const entries = parsed.flowEntries;
        const existing = entries.find((entry) => entry.key.toLowerCase() === "id-token");
        if (existing && existing.value === "write") return { idTokenWrite: true, changed: false };
        if (existing) existing.value = "write";
        else entries.push({ key: "id-token", value: "write" });
        const rebuilt = `${spaces(parsed.indent)}permissions: { ${entries
          .map((entry) => `${entry.key}: ${entry.value}`)
          .join(", ")} }`;
        replaceLine(parsed.line, rebuilt);
        return { idTokenWrite: true, changed: true };
      }
      const scalar = parsed.scalarValue;
      if (scalar === "read-all") {
        replaceLine(parsed.line, [
          `${spaces(parsed.indent)}permissions:`,
          `${spaces(parsed.indent + 2)}contents: read`,
          `${spaces(parsed.indent + 2)}id-token: write`,
        ]);
        addWarning(
          `Job "${job.id}": replaced permissions: read-all with contents: read and id-token: write. Add any other read scopes the job needs.`,
        );
        return { idTokenWrite: true, changed: true };
      }
      if (scalar === "write-all") {
        addWarning(
          `Job "${job.id}": permissions: write-all does not state id-token: write explicitly. Replace it with a permissions list that includes id-token: write.`,
        );
        return { idTokenWrite: null, changed: false };
      }
      addWarning(
        `Job "${job.id}": permissions value "${scalar}" is not a mapping. Replace it with explicit permissions that include id-token: write.`,
      );
      return { idTokenWrite: null, changed: false };
    }

    const insertJobPermissionBlock = (entries: { key: string; value: string }[]) => {
      insertAfter(job.headerLine, [
        `${spaces(job.directIndent)}permissions:`,
        ...entries.map((entry) => `${spaces(entryIndent)}${entry.key}: ${entry.value}`),
      ]);
    };

    if (topPermissionsKey && topPermissionsParsed) {
      if (topPermissionsParsed.kind === "block" || topPermissionsParsed.kind === "flow") {
        const sourceEntries =
          topPermissionsParsed.kind === "block"
            ? topPermissionsParsed.entries.map((entry) => ({
                key: entry.key,
                value: entry.value,
              }))
            : topPermissionsParsed.flowEntries.map((entry) => ({ ...entry }));
        const inheritedIdToken = sourceEntries.find(
          (entry) => entry.key.toLowerCase() === "id-token",
        );
        if (inheritedIdToken?.value === "write") {
          return { idTokenWrite: true, changed: false };
        }
        const entries = sourceEntries.filter((entry) => entry.key.toLowerCase() !== "id-token");
        entries.push({ key: "id-token", value: "write" });
        insertJobPermissionBlock(entries);
        addWarning(
          `Job "${job.id}": inherited workflow-level permissions. Added a job-level copy with id-token: write so other jobs are not widened; keep it in sync if workflow permissions change.`,
        );
        return { idTokenWrite: true, changed: true };
      }
      if (topPermissionsParsed.kind === "scalar") {
        const scalar = topPermissionsParsed.scalarValue;
        if (scalar === "read-all") {
          insertJobPermissionBlock([
            { key: "contents", value: "read" },
            { key: "id-token", value: "write" },
          ]);
          addWarning(
            `Job "${job.id}": workflow-level permissions is read-all. Added a job-level block with contents: read and id-token: write; add any other read scopes the job needs.`,
          );
          return { idTokenWrite: true, changed: true };
        }
        addWarning(
          `Job "${job.id}": workflow-level permissions uses "${scalar}". List permissions explicitly with id-token: write instead of relying on the shorthand.`,
        );
        return { idTokenWrite: null, changed: false };
      }
    }

    insertJobPermissionBlock([
      { key: "contents", value: "read" },
      { key: "id-token", value: "write" },
    ]);
    addWarning(
      `Job "${job.id}": had no permissions block. Added job-level permissions with contents: read and id-token: write. When permissions is set, unlisted GITHUB_TOKEN scopes become none, so add any other scopes the job needs.`,
    );
    return { idTokenWrite: true, changed: true };
  };

  for (const job of jobInfos) {
    const summary: JobSummary = {
      id: job.id,
      line: job.headerLine + 1,
      environment: null,
      usesReusableWorkflow: null,
      tokenSteps: 0,
      migratedSteps: 0,
      blockedSteps: 0,
      shaPinned: false,
      idTokenWrite: null,
    };

    const environmentField = job.fields.find((field) => field.key.toLowerCase() === "environment");
    if (environmentField) {
      let environmentName = environmentField.value;
      if (!environmentName) {
        for (let i = environmentField.line + 1; i <= environmentField.endLine; i++) {
          const line = lines[i];
          if (line.ignored) continue;
          const match = KEY_RE.exec(line.content);
          if (match && (match[1] ?? match[2] ?? match[3]) === "name") {
            environmentName = stripQuotes(stripInlineComment(match[4] ?? ""));
            break;
          }
        }
      }
      summary.environment = environmentName || null;
    }

    const jobUsesField = job.fields.find((field) => field.key.toLowerCase() === "uses");
    if (jobUsesField) {
      summary.usesReusableWorkflow = jobUsesField.value;
      reusableCallerNotes.push(`Job "${job.id}" calls ${jobUsesField.value}`);
      addWarning(
        `Job "${job.id}" calls reusable workflow ${jobUsesField.value}. A policy matches the top-level caller workflow file, so create the policy for this workflow; add job_workflow_ref as an optional claim only if you want to pin the called workflow.`,
      );
    }

    for (const step of job.steps) {
      const usesField = step.fields.find((field) => field.key.toLowerCase() === "uses");
      if (!usesField) continue;
      const usesParsed = parseUsesValue(usesField.value);
      if (!usesParsed || usesParsed.path.toLowerCase() !== TARGET_ACTION) continue;

      summary.tokenSteps++;
      stats.tokenSteps++;
      const idField = step.fields.find((field) => field.key.toLowerCase() === "id");
      const nameField = step.fields.find((field) => field.key.toLowerCase() === "name");
      const stepLabel =
        idField?.value || nameField?.value || `step ${step.index + 1} of job "${job.id}"`;
      const usesLine = usesField.line;

      if (step.withField && step.withField.value.startsWith("{")) {
        summary.blockedSteps++;
        stats.blockedSteps++;
        addWarning(
          `Step "${stepLabel}" uses a flow-style with: block at line ${step.withField.line + 1}. Convert it to a block mapping, then run the migration again.`,
        );
        continue;
      }

      const withEntries = step.withEntries;
      const enterpriseEntry = withEntries.find((entry) => entry.key.toLowerCase() === "enterprise");
      if (enterpriseEntry) {
        summary.blockedSteps++;
        stats.blockedSteps++;
        addWarning(
          `Step "${stepLabel}" sets enterprise. Workload federation does not support enterprise installations yet, so private-key was kept and this step was not migrated.`,
        );
        continue;
      }

      const refResolution = resolveActionRef(usesParsed.ref);
      if (refResolution.shaPinned) summary.shaPinned = true;
      if (refResolution.warning) {
        addWarning(`Step "${stepLabel}" ${refResolution.warning}`);
      }
      const pathChanged = usesParsed.path !== TARGET_ACTION;
      if (refResolution.refChanged || pathChanged) {
        const newUsesValue = `${TARGET_ACTION}@${refResolution.newRef}`;
        const rewritten = rewriteUsesRaw(lines[usesLine].raw, newUsesValue);
        if (rewritten) {
          replaceLine(usesLine, rewritten);
          if (refResolution.refChanged) stats.upgradedRefs++;
        } else {
          addWarning(
            `Step "${stepLabel}": could not rewrite the uses line at line ${usesLine + 1}. Set it to ${TARGET_ACTION_REF} manually.`,
          );
        }
      }

      if (withEntries.length === 0) {
        if (step.withField) {
          insertAfter(step.withField.line, [
            `${spaces(step.withField.indent + 2)}client-id: \${{ vars.APP_CLIENT_ID }}`,
          ]);
          addWarning(
            `Step "${stepLabel}" had an empty with: block. Added client-id: \${{ vars.APP_CLIENT_ID }}; store the app's client ID in that variable.`,
          );
        } else {
          const withIndent = usesField.indent;
          insertAfter(usesLine, [
            `${spaces(withIndent)}with:`,
            `${spaces(withIndent + 2)}client-id: \${{ vars.APP_CLIENT_ID }}`,
          ]);
          addWarning(
            `Step "${stepLabel}" had no client-id input. Added with: client-id: \${{ vars.APP_CLIENT_ID }}; store the app's client ID in that variable.`,
          );
        }
        stats.clientIdFixes++;
        summary.migratedSteps++;
        stats.migratedSteps++;
        continue;
      }

      const privateKeyEntries = withEntries.filter(
        (entry) => entry.key.toLowerCase() === "private-key",
      );
      for (const entry of privateKeyEntries) {
        deleteRange(entry.line, entry.endLine);
        stats.removedPrivateKeys++;
      }

      const appIdEntries = withEntries.filter((entry) => entry.key.toLowerCase() === "app-id");
      const clientIdEntries = withEntries.filter(
        (entry) => entry.key.toLowerCase() === "client-id",
      );
      const hasClientId = clientIdEntries.length > 0;

      if (appIdEntries.length > 0) {
        if (hasClientId) {
          for (const entry of appIdEntries) deleteRange(entry.line, entry.endLine);
          addWarning(
            `Step "${stepLabel}" has both app-id and client-id. Removed app-id and kept client-id.`,
          );
        } else {
          const first = appIdEntries[0];
          const resolution = resolveClientIdValue(first.value);
          const raw = lines[first.line].raw;
          const match = /^(\s*(?:-\s+)?)(["']?)([A-Za-z0-9_.-]+)\2(\s*:\s*)(.*)$/.exec(raw);
          if (match) {
            let comment = "";
            if (!resolution.changed) {
              const commentText = inlineCommentPart(match[5] ?? "");
              if (commentText) comment = ` ${commentText}`;
            }
            replaceLine(first.line, `${match[1]}client-id: ${resolution.value}${comment}`);
            stats.clientIdFixes++;
          } else {
            addWarning(
              `Step "${stepLabel}": could not rewrite the app-id line at line ${first.line + 1}. Rename it to client-id manually.`,
            );
          }
          for (const extra of appIdEntries.slice(1)) deleteRange(extra.line, extra.endLine);
          if (resolution.warning) addWarning(`Step "${stepLabel}" ${resolution.warning}`);
        }
      } else if (!hasClientId) {
        const withLineIndent = step.withField?.indent ?? usesField.indent;
        const childIndent = withEntries.length > 0 ? withEntries[0].indent : withLineIndent + 2;
        const insertAt = step.withField ? step.withField.line : usesLine;
        const prefixLines: string[] = step.withField ? [] : [`${spaces(withLineIndent)}with:`];
        insertAfter(insertAt, [
          ...prefixLines,
          `${spaces(step.withField ? childIndent : withLineIndent + 2)}client-id: \${{ vars.APP_CLIENT_ID }}`,
        ]);
        stats.clientIdFixes++;
        addWarning(
          `Step "${stepLabel}" had no app-id or client-id. Added client-id: \${{ vars.APP_CLIENT_ID }}; store the app's client ID in that variable.`,
        );
      } else {
        const clientEntry = clientIdEntries[0];
        if (/^\d+$/.test(clientEntry.value)) {
          const raw = lines[clientEntry.line].raw;
          const match = /^(\s*(?:-\s+)?)(["']?)([A-Za-z0-9_.-]+)\2(\s*:\s*)(.*)$/.exec(raw);
          if (match) {
            replaceLine(clientEntry.line, `${match[1]}client-id: \${{ vars.APP_CLIENT_ID }}`);
            stats.clientIdFixes++;
            addWarning(
              `Step "${stepLabel}": client-id value is numeric, which is an app ID, not a client ID. Replaced it with \${{ vars.APP_CLIENT_ID }}; store the app's client ID in that variable.`,
            );
          }
        }
      }

      summary.migratedSteps++;
      stats.migratedSteps++;
    }

    if (summary.migratedSteps > 0) {
      const permissions = applyJobPermissions(job);
      summary.idTokenWrite = permissions.idTokenWrite;
      if (permissions.changed) stats.permissionsUpdated++;
    } else {
      const jobPermField = job.fields.find((field) => field.key.toLowerCase() === "permissions");
      if (jobPermField) {
        const parsed = parsePermissions(lines, jobPermField.line);
        if (parsed?.kind === "block" || parsed?.kind === "flow") {
          const entries =
            parsed.kind === "block"
              ? parsed.entries.map((entry) => ({ key: entry.key, value: entry.value }))
              : parsed.flowEntries;
          const idToken = entries.find((entry) => entry.key.toLowerCase() === "id-token");
          summary.idTokenWrite = idToken ? idToken.value === "write" : false;
        } else if (parsed?.kind === "scalar" && parsed.scalarValue === "write-all") {
          summary.idTokenWrite = null;
        }
      }
    }
    jobSummaries.push(summary);
  }

  const outputLines: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const replacement = edits.get(i);
    if (replacement) outputLines.push(...replacement);
    else outputLines.push(lines[i].raw);
  }
  const migratedWorkflow = outputLines.join("\n");

  const repositoryCheck = validateRepository(request.repository ?? "");
  if (repositoryCheck.warning) addWarning(repositoryCheck.warning);
  const repository = repositoryCheck.value;

  let workflowPath = normalizeWorkflowPath(request.workflowPath ?? "");
  let assumedWorkflowPath = false;
  if (!workflowPath) {
    const slug = slugify(workflowName ?? "") || "workflow";
    workflowPath = `.github/workflows/${slug}.yml`;
    assumedWorkflowPath = true;
    addWarning(
      `Workflow file path is not set; assumed ${workflowPath} for the policy budget. Change it if the file has another name.`,
    );
  } else if (!/^\.github\/workflows\/.+\.ya?ml$/i.test(workflowPath)) {
    addWarning(
      `Workflow file "${workflowPath}" is not under .github/workflows/. GitHub stores workflow_ref as owner/repo/.github/workflows/<file>@refs/heads/<branch>; use the real path for policy matching.`,
    );
  }

  const branchParse = parseTrustedBranches(request.trustedBranches ?? "", triggers);
  for (const warning of branchParse.warnings) addWarning(warning);

  if (triggers.events.length === 0) {
    addWarning(
      "No workflow trigger events were parsed from on:. Add explicit triggers so the policy event list can be checked.",
    );
  }
  if (riskyEvents.length > 0) {
    addWarning(
      `Workflow triggers include ${riskyEvents.join(", ")}. A branch condition does not exclude these events; select only the events the workflow uses in the policy and require reviews on trusted branches.`,
    );
  }

  const budgetResult = buildBudget({
    repository,
    workflowPath,
    assumedWorkflowPath,
    workflowEvents: triggers.events,
    branches: branchParse.branches,
    globs: branchParse.globs,
    policies: policyParsed.policies,
  });
  for (const warning of budgetResult.warnings) addWarning(warning);
  const budget = budgetResult.report;
  const budgetText = formatBudgetText(budget, reusableCallerNotes);

  stats.neededPolicies = budget.neededCount;
  stats.addPolicies = budget.addCount;
  stats.usedPolicies = budget.usedCount;

  /* Debug findings */
  const findings: DebugFinding[] = [];
  const blockedCount = jobSummaries.reduce((total, job) => total + job.blockedSteps, 0);
  if (blockedCount > 0) {
    findings.push({
      severity: "error",
      code: "enterprise-blocked",
      message: `${blockedCount} token step${blockedCount === 1 ? "" : "s"} kept private-key because it sets enterprise or uses an inline with: block.`,
      fix: "Remove the enterprise input and use a private org-owned GitHub.com app, or keep the private key for that step.",
    });
  }

  let yieldedJobs = 0;
  for (const job of jobSummaries) {
    if (job.usesReusableWorkflow) {
      findings.push({
        severity: "warn",
        code: "reusable-caller",
        message: `Job "${job.id}" calls reusable workflow ${job.usesReusableWorkflow}. workflow_ref in the OIDC token is this top-level workflow file, not the called file.`,
        fix: `Create the policy for ${workflowPath || "this workflow file"}; add job_workflow_ref as an optional claim to enforce the called workflow.`,
      });
    }
    if (job.environment && job.migratedSteps > 0) {
      findings.push({
        severity: "info",
        code: "environment-claim",
        message: `Job "${job.id}" targets deployment environment "${job.environment}".`,
        fix: `Consider adding environment: ${job.environment} to the policy and protection rules on the environment.`,
      });
    }
    if (job.migratedSteps === 0) continue;
    yieldedJobs++;
    if (job.idTokenWrite === true) {
      findings.push({
        severity: "ok",
        code: "id-token-write",
        message: `Job "${job.id}" has id-token: write for its ${job.migratedSteps} OIDC token step${job.migratedSteps === 1 ? "" : "s"}.`,
      });
    } else if (job.idTokenWrite === false) {
      findings.push({
        severity: "error",
        code: "missing-id-token",
        message: `Job "${job.id}" does not have id-token: write, so the action cannot request an OIDC token.`,
        fix: "Add id-token: write to the job permissions and keep the other scopes the job needs.",
      });
    } else {
      findings.push({
        severity: "warn",
        code: "permissions-unknown",
        message: `Job "${job.id}" uses a permissions shorthand, so id-token: write is not explicit.`,
        fix: "Replace read-all or write-all with an explicit permissions list that includes id-token: write.",
      });
    }
    if (job.shaPinned) {
      findings.push({
        severity: "warn",
        code: "action-sha-pin",
        message: `Job "${job.id}" pins create-github-app-token to a commit SHA. The migrator cannot tell whether that commit includes v3.5.0 OIDC support.`,
        fix: "Confirm the pinned commit is v3.5.0 or later, or pin @v3.5.0.",
      });
    }
  }
  if (yieldedJobs === 0 && blockedCount === 0) {
    addWarning(
      "No actions/create-github-app-token step was found in this workflow, so the YAML output is unchanged. The policy budget and debug report still run.",
    );
  }

  findings.push({
    severity: "info",
    code: "preview-eligibility",
    message:
      "Preview eligibility cannot be read from YAML: the app must be private and owned by the organization, and workflows must be in that same organization.",
    fix: "Check the app's settings: public apps, personal-account apps, enterprise installations, and other issuers are outside the preview.",
  });

  if (!repository) {
    findings.push({
      severity: "warn",
      code: "repository-missing",
      message:
        "Repository is not set, so policy comparison against the workflow_ref claim is limited.",
      fix: "Enter the repository in owner/repo form and paste the app's existing workload federation policies.",
    });
  }
  if (assumedWorkflowPath) {
    findings.push({
      severity: "info",
      code: "workflow-path-assumed",
      message: `Workflow file path was assumed as ${workflowPath}.`,
      fix: "Set the actual workflow file path so the budget and policy checks match workflow_ref.",
    });
  }

  if (budget.status === "existing-over" || budget.status === "over") {
    findings.push({
      severity: "error",
      code: "policy-cap-exceeded",
      message:
        budget.status === "existing-over"
          ? `The app already has ${budget.existingCount} policies, over the ${POLICY_CAP}-policy cap.`
          : `This workflow needs ${budget.addCount} new polic${budget.addCount === 1 ? "y" : "ies"}; ${budget.existingCount} existing + ${budget.addCount} new = ${budget.usedCount}, over the ${POLICY_CAP}-policy cap.`,
      fix: "Delete stale policies, reduce trusted branches, or move some workflows to another private org-owned GitHub App.",
    });
  }

  if (repository && policyParsed.policies.length > 0) {
    const repoWorkflowPolicies = policyParsed.policies.filter(
      (policy) =>
        policy.repository.toLowerCase() === repository.toLowerCase() &&
        policy.workflow === workflowPath,
    );
    const missingBranches = budget.branches.filter((branch) => branch.status === "add");
    const mismatchBranches = budget.branches.filter(
      (branch) => branch.status === "covered-events-mismatch",
    );
    if (repoWorkflowPolicies.length === 0) {
      findings.push({
        severity: "error",
        code: "policy-no-match",
        message: `No policy trusts ${repository} / ${workflowPath}. Every OIDC run of this workflow will get 401 Federated credential authentication failed.`,
        fix: `Create a policy for repository ${repository}, workflow file ${workflowPath}, branch ${budget.branches.map((branch) => branch.branch).join(" / ")}, events ${triggers.events.length > 0 ? triggers.events.join(", ") : "the events the workflow uses"}.`,
      });
    } else if (missingBranches.length > 0) {
      findings.push({
        severity: "error",
        code: "policy-branch-mismatch",
        message: `No policy matches branch${missingBranches.length === 1 ? "" : "es"} ${missingBranches.map((branch) => branch.branch).join(", ")} for ${repository} / ${workflowPath}. Runs on ${missingBranches.length === 1 ? "that branch" : "those branches"} will get 401 Federated credential authentication failed.`,
        fix: `Create one policy per branch: ${missingBranches
          .map(
            (branch) =>
              `${repository} | ${workflowPath} | ${branch.branch} | ${triggers.events.join(", ") || "the events the workflow uses"}`,
          )
          .join(" ; ")}.`,
      });
    }
    for (const branch of mismatchBranches) {
      findings.push({
        severity: "warn",
        code: "policy-event-mismatch",
        message: `The policy for ${repository} / ${workflowPath} / ${branch.branch} does not allow event${branch.missingEvents.length === 1 ? "" : "s"} ${branch.missingEvents.join(", ")}.`,
        fix: "Add those events to the policy's selected events, or remove the trigger from the workflow.",
      });
    }
    if (missingBranches.length === 0 && mismatchBranches.length === 0) {
      findings.push({
        severity: "ok",
        code: "policy-matched",
        message: `Every trusted branch has a matching policy for ${repository} / ${workflowPath}.`,
      });
    }
  } else if (policyParsed.policies.length === 0) {
    findings.push({
      severity: "info",
      code: "policy-inventory-empty",
      message: "No existing policies were listed, so the policy comparison was skipped.",
      fix: "Paste the app's workload federation policies (repository | workflow file | branch | events) to compare claims.",
    });
  }

  const logMatches = scanErrorLog(errorLog);
  if (errorLog.trim() && logMatches.length === 0) {
    findings.push({
      severity: "warn",
      code: "log-unknown",
      message: "No known OIDC failure signature was found in the pasted error log.",
      fix: "Paste the full output of the actions/create-github-app-token step, including the Error: line and any printed claims.",
    });
  }

  const orderedFindings = sortFindings(findings);
  stats.debugErrors = orderedFindings.filter((finding) => finding.severity === "error").length;
  stats.debugWarnings = orderedFindings.filter((finding) => finding.severity === "warn").length;
  const debugText = formatDebugText({
    findings: orderedFindings,
    logMatches,
    repository,
    workflowPath,
    branches: budget.branches.map((branch) => branch.branch),
  });

  const workflow: WorkflowSummary = {
    name: workflowName,
    events: triggers.events,
    branchesByEvent: triggers.branchesByEvent,
    riskyEvents,
  };

  return {
    ok: true,
    migratedWorkflow,
    workflow,
    jobs: jobSummaries,
    warnings,
    stats,
    budget,
    budgetText,
    debugFindings: orderedFindings,
    logMatches,
    debugText,
  };
}
