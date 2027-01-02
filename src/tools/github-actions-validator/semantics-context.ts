import { validateCronExpression } from "./cron.ts";
import type { SourceLocation } from "./yaml-parser.ts";

export const MAX_ISSUES = 200;

export type IssueSeverity = "error" | "warning";

export interface WorkflowIssue {
  severity: IssueSeverity;
  code: string;
  message: string;
  line?: number;
  column?: number;
  path?: string;
  hint?: string;
}

export interface WorkflowStats {
  inputBytes: number;
  lineCount: number;
  jobCount: number;
  stepCount: number;
  eventCount: number;
  errorCount: number;
  warningCount: number;
  truncated: boolean;
}

export const TOP_LEVEL_KEYS = [
  "name",
  "run-name",
  "on",
  "permissions",
  "env",
  "defaults",
  "concurrency",
  "jobs",
] as const;

export const KNOWN_EVENTS = [
  "branch_protection_rule",
  "check_run",
  "check_suite",
  "create",
  "delete",
  "deployment",
  "deployment_status",
  "discussion",
  "discussion_comment",
  "fork",
  "gollum",
  "image_version",
  "issue_comment",
  "issues",
  "label",
  "merge_group",
  "milestone",
  "page_build",
  "public",
  "pull_request",
  "pull_request_review",
  "pull_request_review_comment",
  "pull_request_target",
  "push",
  "registry_package",
  "release",
  "repository_dispatch",
  "schedule",
  "status",
  "watch",
  "workflow_call",
  "workflow_dispatch",
  "workflow_run",
] as const;

export const PERMISSION_SCOPES = [
  "actions",
  "attestations",
  "checks",
  "contents",
  "deployments",
  "discussions",
  "id-token",
  "issues",
  "models",
  "packages",
  "pages",
  "pull-requests",
  "repository-projects",
  "security-events",
  "statuses",
] as const;

export const KNOWN_SHELLS = ["bash", "pwsh", "python", "sh", "cmd", "powershell"] as const;

export const KNOWN_RUNNER_LABELS = new Set([
  "ubuntu-latest",
  "ubuntu-24.04",
  "ubuntu-22.04",
  "ubuntu-26.04",
  "ubuntu-24.04-arm",
  "ubuntu-22.04-arm",
  "ubuntu-26.04-arm",
  "ubuntu-slim",
  "windows-latest",
  "windows-2025",
  "windows-2022",
  "windows-11-arm",
  "windows-2025-vs2026",
  "windows-11-vs2026-arm",
  "macos-latest",
  "macos-26",
  "macos-15",
  "macos-15-intel",
  "macos-26-intel",
]);

export const RETIRED_RUNNER_LABELS = new Set([
  "ubuntu-20.04",
  "ubuntu-18.04",
  "ubuntu-16.04",
  "windows-2019",
  "windows-2016",
  "macos-13",
  "macos-12",
  "macos-11",
  "macos-10.15",
]);

export const SELF_HOSTED_BASE_LABELS = new Set([
  "self-hosted",
  "linux",
  "windows",
  "macos",
  "x64",
  "x86",
  "arm",
  "arm64",
  "gpu",
]);

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function isScalar(value: unknown): value is string | number | boolean | null {
  return (
    value === null ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  );
}

export function truncate(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max)}...` : value;
}

export function describeType(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "a list";
  if (typeof value === "object") return "a mapping";
  if (typeof value === "string") return "a string";
  if (typeof value === "number") return "a number";
  if (typeof value === "boolean") return "a boolean";
  return typeof value;
}

export function joinKey(prefix: string, key: string): string {
  return prefix ? `${prefix}.${key}` : key;
}

function editDistance(a: string, b: string): number {
  if (a.length > 60 || b.length > 60) return 999;
  const rows = a.length + 1;
  const cols = b.length + 1;
  let previous = new Array<number>(cols);
  let current = new Array<number>(cols);
  for (let j = 0; j < cols; j++) previous[j] = j;
  for (let i = 1; i < rows; i++) {
    current[0] = i;
    for (let j = 1; j < cols; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const deletion = previous[j] + 1;
      const insertion = current[j - 1] + 1;
      const substitution = previous[j - 1] + cost;
      current[j] = Math.min(deletion, insertion, substitution);
    }
    const swap = previous;
    previous = current;
    current = swap;
  }
  return previous[cols - 1];
}

export function suggestName(key: string, candidates: readonly string[]): string | undefined {
  if (key.length === 0 || key.length > 60) return undefined;
  const lower = key.toLowerCase();
  let best: string | undefined;
  let bestDistance = 3;
  for (const candidate of candidates) {
    const distance = editDistance(lower, candidate.toLowerCase());
    if (distance < bestDistance) {
      bestDistance = distance;
      best = candidate;
    }
  }
  return best;
}

export class IssueCollector {
  readonly issues: WorkflowIssue[] = [];
  truncated = false;
  private readonly locations: Map<string, SourceLocation>;

  constructor(locations: Map<string, SourceLocation>) {
    this.locations = locations;
  }

  private add(
    severity: IssueSeverity,
    code: string,
    message: string,
    path?: string,
    hint?: string,
  ): void {
    if (this.issues.length >= MAX_ISSUES) {
      this.truncated = true;
      return;
    }
    const loc = path ? this.locations.get(path) : undefined;
    const issue: WorkflowIssue = { severity, code, message };
    if (loc) {
      issue.line = loc.line;
      issue.column = loc.column;
    }
    if (path) issue.path = path;
    if (hint) issue.hint = hint;
    this.issues.push(issue);
  }

  error(code: string, message: string, path?: string, hint?: string): void {
    this.add("error", code, message, path, hint);
  }

  errorAtOffset(
    code: string,
    message: string,
    path: string,
    offset: number | undefined,
    hint?: string,
  ): void {
    const before = this.issues.length;
    this.add("error", code, message, path, hint);
    if (this.issues.length === before) return;
    const loc = this.locations.get(path);
    const issue = this.issues[this.issues.length - 1];
    if (loc && offset !== undefined && issue) {
      issue.column = loc.column + offset;
    }
  }

  warn(code: string, message: string, path?: string, hint?: string): void {
    this.add("warning", code, message, path, hint);
  }
}

export interface ExpressionScan {
  hasExpression: boolean;
  error?: string;
  hint?: string;
  offset?: number;
}

export function scanExpressions(value: string): ExpressionScan {
  let i = 0;
  let hasExpression = false;
  while (i < value.length) {
    const open = value.indexOf("${{", i);
    if (open === -1) {
      const stray = value.indexOf("}}", i);
      if (stray !== -1) {
        return {
          hasExpression,
          error: "Found '}}' without a matching '${{'.",
          hint: "Remove the extra braces or open the expression with ${{.",
          offset: stray,
        };
      }
      break;
    }
    hasExpression = true;
    const close = value.indexOf("}}", open + 3);
    if (close === -1) {
      return {
        hasExpression: true,
        error: "Unclosed '${{' expression. Add a matching '}}'.",
        hint: "Check for a missing closing brace, especially around format() or toJSON().",
        offset: open,
      };
    }
    if (value.slice(open + 3, close).trim() === "") {
      return {
        hasExpression: true,
        error: "Empty '${{ }}' expression.",
        hint: "Put a variable, literal, or function call inside ${{ }} or remove the braces.",
        offset: open,
      };
    }
    i = close + 2;
  }
  return { hasExpression };
}

export function checkExpressions(value: string, path: string, c: IssueCollector): void {
  const scan = scanExpressions(value);
  if (scan.error) {
    c.errorAtOffset("expression_syntax", scan.error, path, scan.offset, scan.hint);
  }
}

export function scalarToText(value: unknown): string {
  if (value === null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return "";
}

export function checkString(
  value: unknown,
  label: string,
  path: string,
  c: IssueCollector,
): boolean {
  if (typeof value !== "string") {
    c.error(
      "type_error",
      `${label} must be a string, got ${describeType(value)}.`,
      path,
      "Wrap the text in quotes if it contains special characters or looks like a number or boolean.",
    );
    return false;
  }
  if (value.trim() === "") {
    c.error(
      "empty_string",
      `${label} cannot be empty.`,
      path,
      "Provide a non-empty string or remove the key.",
    );
    return false;
  }
  checkExpressions(value, path, c);
  return true;
}

export function validateEnv(value: unknown, path: string, c: IssueCollector, label: string): void {
  if (!isRecord(value)) {
    c.error(
      "env_type",
      `${label} env must be a mapping of variable names to values, got ${describeType(value)}.`,
      path,
      "Example: env:\\n  NODE_ENV: production",
    );
    return;
  }
  for (const [name, raw] of Object.entries(value)) {
    const p = joinKey(path, name);
    const validName = /^[A-Za-z_][A-Za-z0-9_]*$/.test(name);
    if (!validName) {
      c.warn(
        "env_name_non_identifier",
        `Env name "${truncate(name, 40)}" is not a valid shell identifier.`,
        p,
        "Use only letters, digits, and underscores and do not start with a digit, otherwise $NAME references in run steps will not resolve.",
      );
    }
    if (!isScalar(raw)) {
      c.error(
        "env_value_type",
        `Env value for "${truncate(name, 40)}" must be a string, number, boolean, or null, got ${describeType(raw)}.`,
        p,
        "Use a block scalar for multi-line values: | followed by indented lines.",
      );
      continue;
    }
    if (typeof raw === "string") checkExpressions(raw, p, c);
  }
}

export function validatePermissions(value: unknown, path: string, c: IssueCollector): void {
  if (typeof value === "string") {
    if (value === "read-all") return;
    if (value === "write-all") {
      c.warn(
        "permissions_write_all",
        "'permissions: write-all' grants every scope write access, including contents and packages.",
        path,
        "Grant least privilege instead, for example: permissions:\\n  contents: read",
      );
      return;
    }
    c.error(
      "invalid_permissions",
      `Invalid permissions value "${truncate(value, 30)}".`,
      path,
      'Use "read-all", "write-all", or a mapping of scope: read|write|none.',
    );
    return;
  }
  if (!isRecord(value)) {
    c.error(
      "permissions_type",
      `permissions must be read-all, write-all, or a mapping of scopes, got ${describeType(value)}.`,
      path,
      "Example: permissions:\\n  contents: read",
    );
    return;
  }
  for (const [scope, level] of Object.entries(value)) {
    const p = joinKey(path, scope);
    if (!(PERMISSION_SCOPES as readonly string[]).includes(scope)) {
      const suggestion = suggestName(scope, PERMISSION_SCOPES);
      c.error(
        "unknown_permission_scope",
        `Unknown permission scope "${truncate(scope, 40)}".`,
        p,
        suggestion
          ? `Did you mean "${suggestion}"?`
          : `Valid scopes: ${PERMISSION_SCOPES.join(", ")}.`,
      );
      continue;
    }
    if (level !== "read" && level !== "write" && level !== "none") {
      c.error(
        "invalid_permission_level",
        `Permission "${scope}" must be read, write, or none, got ${JSON.stringify(level)}.`,
        p,
        "Use read, write, or none (unquoted).",
      );
      continue;
    }
    if (scope === "id-token" && level === "read") {
      c.error(
        "invalid_id_token_level",
        'The "id-token" permission only supports write or none.',
        p,
        "Use id-token: write to request an OIDC token from the job.",
      );
    }
    if (scope === "models" && level === "write") {
      c.error(
        "invalid_models_level",
        'The "models" permission only supports read or none.',
        p,
        "Use models: read (or none) for GitHub Models access.",
      );
    }
  }
}

export function validateDefaults(value: unknown, path: string, c: IssueCollector): void {
  if (!isRecord(value)) {
    c.error(
      "defaults_type",
      `defaults must be a mapping with a run: section, got ${describeType(value)}.`,
      path,
      "Example: defaults:\\n  run:\\n    shell: bash\\n    working-directory: ./app",
    );
    return;
  }
  for (const key of Object.keys(value)) {
    if (key === "run") continue;
    c.error(
      "unknown_defaults_key",
      `Unknown key "${truncate(key, 40)}" under defaults.`,
      joinKey(path, key),
      'defaults only supports the "run" key.',
    );
  }
  if (!Object.hasOwn(value, "run")) return;
  const run = value.run;
  const runPath = joinKey(path, "run");
  if (!isRecord(run)) {
    c.error(
      "defaults_run_type",
      `defaults.run must be a mapping with shell and/or working-directory, got ${describeType(run)}.`,
      runPath,
      "Example: defaults:\\n  run:\\n    shell: bash",
    );
    return;
  }
  for (const key of Object.keys(run)) {
    if (key === "shell" || key === "working-directory") continue;
    const suggestion = suggestName(key, ["shell", "working-directory"]);
    c.error(
      "unknown_defaults_run_key",
      `Unknown key "${truncate(key, 40)}" under defaults.run.`,
      joinKey(runPath, key),
      suggestion
        ? `Did you mean "${suggestion}"?`
        : "defaults.run supports only shell and working-directory.",
    );
  }
  if (Object.hasOwn(run, "shell")) {
    validateShell(run.shell, joinKey(runPath, "shell"), c, "defaults.run.shell");
  }
  if (Object.hasOwn(run, "working-directory")) {
    const wd = run["working-directory"];
    if (!isRecord(wd) && !Array.isArray(wd)) {
      if (typeof wd !== "string" || wd.trim() === "") {
        c.error(
          "invalid_working_directory",
          "defaults.run.working-directory must be a non-empty path string.",
          joinKey(runPath, "working-directory"),
          "Example: working-directory: ./app",
        );
      } else {
        checkExpressions(wd, joinKey(runPath, "working-directory"), c);
      }
    } else {
      c.error(
        "invalid_working_directory",
        "defaults.run.working-directory must be a path string.",
        joinKey(runPath, "working-directory"),
      );
    }
  }
}

export function validateShell(
  value: unknown,
  path: string,
  c: IssueCollector,
  label: string,
): void {
  if (typeof value !== "string" || value.trim() === "") {
    c.error(
      "shell_type",
      `${label} must be a non-empty shell name or command template.`,
      path,
      `Known shells: ${KNOWN_SHELLS.join(", ")}. Custom shells need {0}, for example bash -e {0}.`,
    );
    return;
  }
  if (value.includes("${{")) {
    checkExpressions(value, path, c);
    return;
  }
  const lower = value.toLowerCase();
  if ((KNOWN_SHELLS as readonly string[]).includes(lower)) return;
  if (!value.includes("{0}")) {
    c.warn(
      "custom_shell_missing_placeholder",
      `Custom shell "${truncate(value, 40)}" does not contain "{0}".`,
      path,
      "GitHub Actions replaces {0} with the temporary script path; a custom shell without {0} fails to run the step command.",
    );
  }
}

export function validateConcurrency(value: unknown, path: string, c: IssueCollector): void {
  if (typeof value === "string") {
    if (value.trim() === "") {
      c.error(
        "empty_concurrency_group",
        "concurrency group cannot be empty.",
        path,
        "Use a group name such as ${{ github.workflow }}-${{ github.ref }}.",
      );
    } else {
      checkExpressions(value, path, c);
    }
    return;
  }
  if (!isRecord(value)) {
    c.error(
      "concurrency_type",
      `concurrency must be a group string or a mapping with group and cancel-in-progress, got ${describeType(value)}.`,
      path,
      "Example: concurrency:\\n  group: deploy-${{ github.ref }}\\n  cancel-in-progress: true",
    );
    return;
  }
  const allowed = ["group", "cancel-in-progress"];
  for (const key of Object.keys(value)) {
    if (allowed.includes(key)) continue;
    const suggestion = suggestName(key, allowed);
    c.error(
      "unknown_concurrency_key",
      `Unknown key "${truncate(key, 40)}" under concurrency.`,
      joinKey(path, key),
      suggestion
        ? `Did you mean "${suggestion}"?`
        : "concurrency supports only group and cancel-in-progress.",
    );
  }
  if (!Object.hasOwn(value, "group")) {
    c.error(
      "concurrency_missing_group",
      "concurrency mapping is missing the required group key.",
      path,
      "Add group: followed by a workflow or ref name.",
    );
  } else if (typeof value.group !== "string" || value.group.trim() === "") {
    c.error(
      "concurrency_group_type",
      "concurrency.group must be a non-empty string.",
      joinKey(path, "group"),
      "Example: group: deploy-${{ github.ref }}",
    );
  } else {
    checkExpressions(value.group, joinKey(path, "group"), c);
  }
  if (Object.hasOwn(value, "cancel-in-progress")) {
    const cancel = value["cancel-in-progress"];
    const p = joinKey(path, "cancel-in-progress");
    if (typeof cancel === "boolean") return;
    if (typeof cancel === "string" && cancel.includes("${{")) {
      checkExpressions(cancel, p, c);
      return;
    }
    c.error(
      "cancel_in_progress_type",
      "cancel-in-progress must be true, false, or an expression that evaluates to a boolean.",
      p,
      "Example: cancel-in-progress: ${{ github.ref_name != 'main' }}",
    );
  }
}

export function validateTimeout(
  value: unknown,
  path: string,
  c: IssueCollector,
  label: string,
): void {
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value <= 0) {
      c.error(
        "invalid_timeout",
        `${label} must be a positive number of minutes.`,
        path,
        "Use a number greater than 0, for example timeout-minutes: 15.",
      );
    }
    return;
  }
  if (typeof value === "string" && value.includes("${{")) {
    checkExpressions(value, path, c);
    return;
  }
  c.error(
    "timeout_type",
    `${label} must be a positive number of minutes, got ${describeType(value)}.`,
    path,
    "Use a number such as 10 (not a string) or an expression like ${{ fromJSON(vars.TIMEOUT) }}.",
  );
}

export function validateContinueOnError(value: unknown, path: string, c: IssueCollector): void {
  if (typeof value === "boolean") return;
  if (typeof value === "string" && value.includes("${{")) {
    checkExpressions(value, path, c);
    return;
  }
  c.error(
    "continue_on_error_type",
    "continue-on-error must be true, false, or an expression that evaluates to a boolean.",
    path,
    "Example: continue-on-error: ${{ matrix.experimental }}",
  );
}

function validateFilterList(value: unknown, path: string, label: string, c: IssueCollector): void {
  if (!Array.isArray(value)) {
    c.error(
      "event_filter_type",
      `${label} must be a list of patterns, got ${describeType(value)}.`,
      path,
      "Use list syntax, for example branches: [main, release/**].",
    );
    return;
  }
  if (value.length === 0) {
    c.error(
      "event_filter_empty",
      `${label} is an empty list; remove it or add at least one pattern.`,
      path,
      "Example: branches: [main]",
    );
    return;
  }
  value.forEach((item, index) => {
    const p = `${path}[${index}]`;
    if (typeof item !== "string" || item.trim() === "") {
      c.error(
        "event_filter_item_type",
        `${label} entries must be non-empty strings.`,
        p,
        'Quote glob patterns, for example "release/**" or "**/*.md".',
      );
      return;
    }
    if (item.length > 200) {
      c.warn(
        "event_filter_long_pattern",
        `${label} contains a pattern longer than 200 characters.`,
        p,
        "GitHub Actions may reject very long filter patterns; shorten it if the workflow fails to load.",
      );
    }
  });
}

const PUSH_FILTER_KEYS = [
  "branches",
  "branches-ignore",
  "paths",
  "paths-ignore",
  "tags",
  "tags-ignore",
] as const;

const PR_FILTER_KEYS = ["branches", "branches-ignore", "paths", "paths-ignore", "types"] as const;

function validateDispatchInputs(value: unknown, path: string, c: IssueCollector): void {
  if (value === null) return;
  if (!isRecord(value)) {
    c.error(
      "dispatch_inputs_type",
      "workflow_dispatch.inputs must be a mapping of input names.",
      path,
      "Example: inputs:\\n  environment:\\n    type: choice\\n    options: [staging, production]",
    );
    return;
  }
  const allowed = ["description", "required", "default", "type", "options"];
  for (const [name, raw] of Object.entries(value)) {
    const p = joinKey(path, name);
    if (!isRecord(raw)) {
      c.error(
        "dispatch_input_type",
        `workflow_dispatch input "${truncate(name, 40)}" must be a mapping.`,
        p,
        "Define description, required, default, type, or options for the input.",
      );
      continue;
    }
    for (const key of Object.keys(raw)) {
      if (!allowed.includes(key)) {
        const suggestion = suggestName(key, allowed);
        c.error(
          "unknown_dispatch_input_key",
          `Unknown input key "${truncate(key, 40)}" under workflow_dispatch.inputs.${truncate(name, 40)}.`,
          joinKey(p, key),
          suggestion ? `Did you mean "${suggestion}"?` : `Input keys: ${allowed.join(", ")}.`,
        );
      }
    }
    if (Object.hasOwn(raw, "type")) {
      const type = raw.type;
      const typePath = joinKey(p, "type");
      const types = ["boolean", "choice", "environment", "number", "string"];
      if (typeof type !== "string" || !types.includes(type)) {
        c.error(
          "dispatch_input_type_value",
          `Input "${truncate(name, 40)}" has invalid type ${JSON.stringify(type)}.`,
          typePath,
          `Use one of: ${types.join(", ")}.`,
        );
      } else if (type === "choice") {
        const options = raw.options;
        const optionsPath = joinKey(p, "options");
        const validOptions =
          Array.isArray(options) &&
          options.length > 0 &&
          options.every((option) => typeof option === "string" || typeof option === "number");
        if (!validOptions) {
          c.error(
            "dispatch_choice_options",
            `Choice input "${truncate(name, 40)}" needs a non-empty options list.`,
            optionsPath,
            "Example: type: choice\\n    options: [staging, production]",
          );
        }
      }
    }
    if (Object.hasOwn(raw, "required") && typeof raw.required !== "boolean") {
      c.error(
        "dispatch_required_type",
        `Input "${truncate(name, 40)}" required must be true or false.`,
        joinKey(p, "required"),
      );
    }
  }
}

function validateCallConfig(value: unknown, path: string, c: IssueCollector): void {
  if (value === null) return;
  if (!isRecord(value)) {
    c.error(
      "workflow_call_config_type",
      "workflow_call configuration must be a mapping with inputs, outputs, or secrets.",
      path,
    );
    return;
  }
  const allowed = ["inputs", "outputs", "secrets"];
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      const suggestion = suggestName(key, allowed);
      c.error(
        "unknown_workflow_call_key",
        `Unknown key "${truncate(key, 40)}" under workflow_call.`,
        joinKey(path, key),
        suggestion
          ? `Did you mean "${suggestion}"?`
          : "workflow_call supports inputs, outputs, and secrets.",
      );
    }
  }
  if (Object.hasOwn(value, "inputs")) {
    const p = joinKey(path, "inputs");
    if (!isRecord(value.inputs)) {
      c.error("workflow_call_inputs_type", "workflow_call.inputs must be a mapping.", p);
    } else {
      for (const [name, raw] of Object.entries(value.inputs)) {
        const ip = joinKey(p, name);
        if (!isRecord(raw)) {
          c.error(
            "workflow_call_input_type",
            `Input "${truncate(name, 40)}" must be a mapping.`,
            ip,
          );
          continue;
        }
        if (Object.hasOwn(raw, "type")) {
          const types = ["boolean", "number", "string"];
          if (typeof raw.type !== "string" || !types.includes(raw.type)) {
            c.error(
              "workflow_call_input_type_value",
              `Input "${truncate(name, 40)}" has invalid type ${JSON.stringify(raw.type)}.`,
              joinKey(ip, "type"),
              "workflow_call inputs support type: boolean, number, or string.",
            );
          }
        }
        if (Object.hasOwn(raw, "required") && typeof raw.required !== "boolean") {
          c.error(
            "workflow_call_required_type",
            `Input "${truncate(name, 40)}" required must be true or false.`,
            joinKey(ip, "required"),
          );
        }
      }
    }
  }
  if (Object.hasOwn(value, "outputs")) {
    const p = joinKey(path, "outputs");
    if (!isRecord(value.outputs)) {
      c.error("workflow_call_outputs_type", "workflow_call.outputs must be a mapping.", p);
    } else {
      for (const [name, raw] of Object.entries(value.outputs)) {
        const op = joinKey(p, name);
        if (!isRecord(raw)) {
          c.error(
            "workflow_call_output_type",
            `Output "${truncate(name, 40)}" must be a mapping with a value key.`,
            op,
          );
          continue;
        }
        if (!Object.hasOwn(raw, "value") || typeof raw.value !== "string") {
          c.error(
            "workflow_call_output_value",
            `Output "${truncate(name, 40)}" needs a string value expression.`,
            joinKey(op, "value"),
            "Example: value: ${{ jobs.build.outputs.version }}",
          );
        } else {
          checkExpressions(raw.value, joinKey(op, "value"), c);
        }
      }
    }
  }
  if (Object.hasOwn(value, "secrets")) {
    const p = joinKey(path, "secrets");
    if (!isRecord(value.secrets)) {
      c.error("workflow_call_secrets_type", "workflow_call.secrets must be a mapping.", p);
    } else {
      for (const [name, raw] of Object.entries(value.secrets)) {
        const sp = joinKey(p, name);
        if (!isRecord(raw)) {
          c.error(
            "workflow_call_secret_type",
            `Secret "${truncate(name, 40)}" must be a mapping.`,
            sp,
          );
          continue;
        }
        if (Object.hasOwn(raw, "required") && typeof raw.required !== "boolean") {
          c.error(
            "workflow_call_secret_required_type",
            `Secret "${truncate(name, 40)}" required must be true or false.`,
            joinKey(sp, "required"),
          );
        }
      }
    }
  }
}

function validateEventConfig(
  event: string,
  config: unknown,
  path: string,
  c: IssueCollector,
): void {
  if (event === "schedule") {
    if (!Array.isArray(config)) {
      c.error(
        "schedule_type",
        "schedule must be a list of cron entries.",
        path,
        "Example:\\n  schedule:\\n    - cron: '0 17 * * 1-5'",
      );
      return;
    }
    if (config.length === 0) {
      c.error(
        "schedule_empty",
        "schedule has no cron entries.",
        path,
        "Add at least one entry: - cron: '0 17 * * 1-5' (UTC, five fields).",
      );
      return;
    }
    const seen = new Map<string, number>();
    config.forEach((entry, index) => {
      const p = `${path}[${index}]`;
      if (!isRecord(entry)) {
        c.error(
          "schedule_entry_type",
          "Each schedule entry must be a mapping with a cron key.",
          p,
          "Example: - cron: '0 0 * * *'",
        );
        return;
      }
      for (const key of Object.keys(entry)) {
        if (key === "cron") continue;
        c.error(
          "unknown_schedule_key",
          `Unknown key "${truncate(key, 40)}" in a schedule entry.`,
          joinKey(p, key),
          "Schedule entries only support the cron key (GitHub Actions does not accept timezone or branch keys here).",
        );
      }
      if (!Object.hasOwn(entry, "cron")) {
        c.error(
          "schedule_missing_cron",
          "Schedule entry is missing a cron key.",
          p,
          "Example: - cron: '30 6 * * 1-5'",
        );
        return;
      }
      const cron = entry.cron;
      const cp = joinKey(p, "cron");
      if (typeof cron !== "string") {
        c.error(
          "cron_type",
          "cron must be a quoted five-field string such as '0 17 * * 1-5'.",
          cp,
          "Quote the schedule so YAML keeps the asterisks and spaces as one string.",
        );
        return;
      }
      const result = validateCronExpression(cron);
      if (!result.valid) {
        c.error("invalid_cron", result.error ?? "Invalid cron expression.", cp, result.hint);
        return;
      }
      const normalized = cron.trim().replace(/\s+/g, " ");
      const firstIndex = seen.get(normalized);
      if (firstIndex !== undefined) {
        c.warn(
          "duplicate_schedule",
          `This cron schedule is identical to the entry at index ${firstIndex}.`,
          cp,
          "Remove the duplicate entry; GitHub Actions rejects duplicate schedules in the same workflow.",
        );
      } else {
        seen.set(normalized, index);
      }
      if (result.tooFrequent) {
        c.warn(
          "cron_too_frequent",
          `Cron "${normalized}" runs more often than every 5 minutes.`,
          cp,
          "GitHub Actions runs scheduled workflows at most once every 5 minutes; use a minute step of 5 or more, for example '*/5 * * * *'.",
        );
      }
    });
    return;
  }

  if (config === null) {
    if (event === "workflow_run") {
      c.error(
        "workflow_run_missing_workflows",
        "workflow_run requires a workflows list naming the upstream workflow or workflows.",
        path,
        "Example:\\n  workflow_run:\\n    workflows: [CI]\\n    types: [completed]",
      );
    }
    return;
  }
  if (!isRecord(config)) {
    c.error(
      "event_config_type",
      `Configuration for "${event}" must be a mapping, got ${describeType(config)}.`,
      path,
      `Example:\\n  ${event}:\\n    types: [opened]`,
    );
    return;
  }

  let allowedKeys: readonly string[] | null = null;
  if (event === "push") allowedKeys = PUSH_FILTER_KEYS;
  else if (event === "pull_request" || event === "pull_request_target")
    allowedKeys = PR_FILTER_KEYS;
  else if (event === "workflow_run") {
    allowedKeys = ["workflows", "types", "branches", "branches-ignore"];
  } else if (event === "workflow_dispatch") {
    allowedKeys = ["inputs"];
    for (const key of Object.keys(config)) {
      if (key === "inputs") continue;
      c.error(
        "unknown_workflow_dispatch_key",
        `Unknown key "${truncate(key, 40)}" under workflow_dispatch.`,
        joinKey(path, key),
        "workflow_dispatch accepts only inputs:; put branch filters on push/pull_request events instead.",
      );
    }
    if (Object.hasOwn(config, "inputs")) {
      validateDispatchInputs(config.inputs, joinKey(path, "inputs"), c);
    }
    return;
  } else if (event === "workflow_call") {
    validateCallConfig(config, path, c);
    return;
  }

  if (allowedKeys) {
    for (const key of Object.keys(config)) {
      if (allowedKeys.includes(key)) continue;
      const suggestion = suggestName(key, allowedKeys);
      c.error(
        "unknown_event_key",
        `Unknown key "${truncate(key, 40)}" under "${event}".`,
        joinKey(path, key),
        suggestion
          ? `Did you mean "${suggestion}"?`
          : `Allowed keys for ${event}: ${allowedKeys.join(", ")}.`,
      );
    }
  }

  const filters = [
    "branches",
    "branches-ignore",
    "paths",
    "paths-ignore",
    "tags",
    "tags-ignore",
    "types",
  ];
  for (const key of filters) {
    if (!Object.hasOwn(config, key)) continue;
    if (
      event === "workflow_run" &&
      (key === "tags" || key === "tags-ignore" || key === "paths" || key === "paths-ignore")
    ) {
      continue;
    }
    if (key === "types") {
      validateFilterList(config.types, joinKey(path, "types"), `types for ${event}`, c);
    } else {
      validateFilterList(config[key], joinKey(path, key), `${event}.${key}`, c);
    }
  }

  const conflicts: Array<[string, string]> = [
    ["branches", "branches-ignore"],
    ["paths", "paths-ignore"],
    ["tags", "tags-ignore"],
  ];
  for (const [first, second] of conflicts) {
    if (Object.hasOwn(config, first) && Object.hasOwn(config, second)) {
      c.error(
        "conflicting_event_filters",
        `Cannot use both "${first}" and "${second}" on the same "${event}" trigger.`,
        path,
        `Remove one of them: ${first} is an allowlist and ${second} is a denylist.`,
      );
    }
  }

  if (event === "workflow_run") {
    if (!Object.hasOwn(config, "workflows")) {
      c.error(
        "workflow_run_missing_workflows",
        "workflow_run requires a workflows list.",
        path,
        "Add workflows: [CI] naming the upstream workflow (its name: value or file name).",
      );
    } else {
      validateFilterList(config.workflows, joinKey(path, "workflows"), "workflow_run.workflows", c);
    }
    if (Object.hasOwn(config, "types") && Array.isArray(config.types)) {
      const allowedTypes = ["completed", "in_progress", "requested"];
      config.types.forEach((type, index) => {
        if (typeof type === "string" && !allowedTypes.includes(type)) {
          c.warn(
            "workflow_run_type",
            `workflow_run type "${truncate(type, 30)}" is not one of completed, in_progress, or requested.`,
            `${joinKey(path, "types")}[${index}]`,
          );
        }
      });
    }
  }
}

function checkEventName(name: string, path: string, c: IssueCollector): boolean {
  if ((KNOWN_EVENTS as readonly string[]).includes(name)) return true;
  const suggestion = suggestName(name, KNOWN_EVENTS);
  let hint: string;
  if (suggestion) {
    hint = `Did you mean "${suggestion}"? GitHub Actions event names use underscores.`;
  } else if (name.includes("-")) {
    hint =
      "Event names use underscores, not hyphens (for example pull_request or workflow_dispatch).";
  } else {
    hint =
      "Common triggers: push, pull_request, workflow_dispatch, schedule, workflow_call, release, workflow_run. Check the spelling and case.";
  }
  c.error("unknown_event", `Unknown event "${truncate(name, 40)}" under on.`, path, hint);
  return false;
}

export function validateOn(value: unknown, path: string, c: IssueCollector): number {
  if (value === null) {
    c.error(
      "on_empty",
      "on: is empty; a workflow needs at least one trigger event.",
      path,
      "Add a trigger such as on: push, on: [push, pull_request], or on: workflow_dispatch.",
    );
    return 0;
  }
  if (typeof value === "string") {
    if (!checkEventName(value, path, c)) return 0;
    return 1;
  }
  if (Array.isArray(value)) {
    if (value.length === 0) {
      c.error(
        "on_empty_events",
        "The on trigger list is empty.",
        path,
        "Add at least one event such as push or pull_request.",
      );
      return 0;
    }
    const seen = new Set<string>();
    value.forEach((item, index) => {
      const p = `${path}[${index}]`;
      if (typeof item !== "string") {
        c.error(
          "event_not_string",
          `Event at on[${index}] must be a string event name, got ${describeType(item)}.`,
          p,
          "Example: on: [push, pull_request]",
        );
        return;
      }
      if (checkEventName(item, p, c)) {
        if (seen.has(item)) {
          c.warn("duplicate_event", `Event "${item}" is listed more than once under on.`, p);
        }
        seen.add(item);
      }
    });
    return value.length;
  }
  if (isRecord(value)) {
    const names = Object.keys(value);
    if (names.length === 0) {
      c.error(
        "on_empty_events",
        "The on mapping has no events.",
        path,
        "Add an event key such as push: or schedule:.",
      );
      return 0;
    }
    for (const name of names) {
      const p = joinKey(path, name);
      if (!checkEventName(name, p, c)) continue;
      validateEventConfig(name, value[name], p, c);
    }
    return names.length;
  }
  c.error(
    "on_invalid_type",
    `on must be an event name, a list of event names, or a mapping of events, got ${describeType(value)}.`,
    path,
    "Examples: on: push  ·  on: [push, pull_request]  ·  on:\\n  push:\\n    branches: [main]",
  );
  return 0;
}
