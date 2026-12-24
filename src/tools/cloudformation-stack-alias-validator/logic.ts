export const ALIAS_PATTERN = /^[A-Za-z][A-Za-z0-9-]{0,127}$/;
export const ALIAS_MAX_LENGTH = 128;
export const MAX_IAM_CHARS = 100_000;
export const MAX_INVENTORY_CHARS = 50_000;
export const MAX_STACK_ENTRIES = 500;
export const MAX_ALIAS_ENTRIES = 500;
export const MAX_IAM_STATEMENTS = 200;
export const MAX_IAM_RESOURCES = 200;
export const DEFAULT_REGION = "us-east-1";
export const DEFAULT_ACCOUNT_ID = "123456789012";
const REGION_RE = /^[a-z]{2}(?:-[a-z]+)+-\d$/;
const ACCOUNT_RE = /^\d{12}$/;
const STACK_ARN_RE =
  /^arn:(aws|aws-cn|aws-us-gov):cloudformation:([a-z]{2}(?:-[a-z]+)+-\d):(\d{12}):stack\/([A-Za-z][A-Za-z0-9-]{0,127})\/([A-Za-z0-9-]+)$/;

export const SAMPLE_STACK_NAME = "poc-orders-db";
export const SAMPLE_ALIAS_NAME = "prod-orders-db";
export const SAMPLE_STACK_ARN =
  "arn:aws:cloudformation:us-east-1:123456789012:stack/poc-orders-db/abc9dbf0-43c2-11e3-a6e8-50fa526be49c";
export const SAMPLE_EXISTING_ALIAS = "legacy-orders-db";
export const SAMPLE_REGION = "us-east-1";
export const SAMPLE_ACCOUNT_ID = "123456789012";
export const SAMPLE_EXISTING_STACKS = `# Stack names in the same account and Region
poc-orders-db
legacy-vpc
test-vpc-final`;
export const SAMPLE_ACTIVE_ALIASES = `# alias | stack that owns it
legacy-orders-db | poc-orders-db
prod-orders-db-v1 | orders-api`;
export const SAMPLE_IAM_POLICY = `{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "AliasScopedWrong",
      "Effect": "Allow",
      "Action": ["cloudformation:DescribeStacks", "cloudformation:UpdateStack"],
      "Resource": "arn:aws:cloudformation:us-east-1:123456789012:stack/prod-orders-db/*"
    },
    {
      "Sid": "StackArnScopedRight",
      "Effect": "Allow",
      "Action": ["cloudformation:DetectStackDrift"],
      "Resource": "arn:aws:cloudformation:us-east-1:123456789012:stack/poc-orders-db/*"
    }
  ]
}`;

export interface AliasValidationRequest {
  stackName?: string;
  aliasName?: string;
  stackArn?: string;
  existingAlias?: string;
  existingStacks?: string;
  activeAliases?: string;
  region?: string;
  accountId?: string;
  iamPolicy?: string;
}

export interface Finding {
  severity: "error" | "warn" | "ok" | "info";
  code: string;
  message: string;
  fix?: string;
}

export interface StackIdentity {
  name: string;
  arnProvided: boolean;
  partition: string;
  region: string;
  accountId: string;
  stackArnPattern: string;
  existingAlias: string | null;
}

export interface AliasValidationStats {
  aliasValid: boolean;
  aliasErrors: number;
  aliasWarnings: number;
  iamErrors: number;
  iamWarnings: number;
  totalErrors: number;
  totalWarnings: number;
  iamStatements: number;
  statementsAudited: number;
  blocked: boolean;
  aliasLength: number;
  existingAliasPresent: boolean;
}

export interface AliasValidationSuccess {
  ok: true;
  stack: StackIdentity;
  alias: { name: string; valid: boolean; length: number };
  aliasFindings: Finding[];
  iamFindings: Finding[];
  findings: Finding[];
  validationText: string;
  scriptSetAlias: string;
  scriptDrift: string;
  iamPolicyText: string;
  stats: AliasValidationStats;
}

export interface AliasValidationFailure {
  ok: false;
  error: string;
  field?: string;
  line?: number;
  column?: number;
}

export type AliasValidationResult = AliasValidationSuccess | AliasValidationFailure;

interface ParsedStackArn {
  partition: string;
  region: string;
  accountId: string;
  stackName: string;
  stackId: string;
}

interface ActiveAliasEntry {
  alias: string;
  stack: string | null;
  line: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function oneLine(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`;
}

function parseStackArn(raw: string): ParsedStackArn | null {
  const match = STACK_ARN_RE.exec(raw.trim());
  if (!match) return null;
  return {
    partition: match[1],
    region: match[2],
    accountId: match[3],
    stackName: match[4],
    stackId: match[5],
  };
}

function partitionForRegion(region: string): string {
  if (region.startsWith("cn-")) return "aws-cn";
  if (region.startsWith("us-gov-")) return "aws-us-gov";
  return "aws";
}

function validateAliasFormat(alias: string): { valid: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (!alias) reasons.push("is empty");
  if (alias.length > ALIAS_MAX_LENGTH) {
    reasons.push(`is ${alias.length} characters; the limit is ${ALIAS_MAX_LENGTH}`);
  }
  if (alias && !/^[A-Za-z]/.test(alias)) reasons.push("must start with an ASCII letter");
  if (/[^A-Za-z0-9-]/.test(alias)) {
    reasons.push("contains characters outside ASCII letters, digits, and hyphens");
  }
  return { valid: reasons.length === 0, reasons };
}

function parseStackNames(text: string): { names: string[]; warnings: string[] } {
  const names: string[] = [];
  const warnings: string[] = [];
  let count = 0;
  for (const rawLine of text.replace(/\r\n?/g, "\n").split("\n")) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    for (const part of line.split(",")) {
      const name = part.trim();
      if (!name) continue;
      count++;
      if (names.length >= MAX_STACK_ENTRIES) {
        if (!warnings.some((warning) => warning.includes("capped"))) {
          warnings.push(
            `Existing stack list is capped at ${MAX_STACK_ENTRIES} names; extra entries were ignored.`,
          );
        }
        return { names, warnings };
      }
      if (!names.includes(name)) names.push(name);
    }
  }
  if (count > MAX_STACK_ENTRIES) {
    warnings.push(
      `Existing stack list had ${count} entries; only the first ${MAX_STACK_ENTRIES} are checked.`,
    );
  }
  return { names, warnings };
}

function parseActiveAliases(text: string): { entries: ActiveAliasEntry[]; warnings: string[] } {
  const entries: ActiveAliasEntry[] = [];
  const warnings: string[] = [];
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].trim();
    if (!raw || raw.startsWith("#")) continue;
    if (entries.length >= MAX_ALIAS_ENTRIES) {
      warnings.push(
        `Active alias list is capped at ${MAX_ALIAS_ENTRIES} entries; extra entries were ignored.`,
      );
      break;
    }
    const parts = raw.split(/\s*[|=]\s*/);
    const alias = (parts[0] ?? "").trim();
    const stack = parts.length > 1 && parts[1].trim() ? parts[1].trim() : null;
    if (!alias) {
      warnings.push(`Active alias line ${i + 1}: missing alias name; entry ignored.`);
      continue;
    }
    entries.push({ alias, stack, line: i + 1 });
  }
  return { entries, warnings };
}

/* ------------------------------------------------------------------ */
/* IAM audit                                                           */
/* ------------------------------------------------------------------ */

const STACK_SCOPABLE_ACTIONS = new Set([
  "setalias",
  "removealias",
  "describestacks",
  "describestackresources",
  "describestackresource",
  "describestackevents",
  "describeevents",
  "liststackresources",
  "updatestack",
  "deletestack",
  "createchangeset",
  "describechangeset",
  "describechangesethooks",
  "executechangeset",
  "deletechangeset",
  "listchangesets",
  "gettemplate",
  "gettemplatesummary",
  "setstackpolicy",
  "getstackpolicy",
  "updateterminationprotection",
  "rollbackstack",
  "continueupdaterollback",
  "cancelupdatestack",
  "signalresource",
  "detectstackdrift",
  "detectstackresourcedrift",
  "describestackresourcedrifts",
]);

const GLOBAL_RESOURCE_ACTIONS = new Set([
  "describestackdriftdetectionstatus",
  "batchdescribetypeconfigurations",
  "liststacks",
  "listexports",
  "describeaccountlimits",
  "createstack",
]);

function cfnActionName(action: string): string | null {
  const lower = action.trim().toLowerCase();
  if (!lower.startsWith("cloudformation:")) return null;
  return lower.slice("cloudformation:".length);
}

function isWildcardAction(action: string): boolean {
  const lower = action.trim().toLowerCase();
  return lower === "*" || lower === "cloudformation:*";
}

function actionSupportsStackScope(action: string): boolean {
  if (isWildcardAction(action)) return true;
  const name = cfnActionName(action);
  return name !== null && STACK_SCOPABLE_ACTIONS.has(name);
}

function isGlobalResourceAction(action: string): boolean {
  const name = cfnActionName(action);
  return name !== null && GLOBAL_RESOURCE_ACTIONS.has(name);
}

function toStringArray(value: unknown): { values: string[]; invalid: number } {
  if (typeof value === "string") return { values: [value], invalid: 0 };
  if (Array.isArray(value)) {
    const values: string[] = [];
    let invalid = 0;
    for (const item of value) {
      if (typeof item === "string") values.push(item);
      else invalid++;
    }
    return { values, invalid };
  }
  return { values: [], invalid: 0 };
}

function resourceReferencesAlias(resource: string, aliasName: string): boolean {
  if (!aliasName) return false;
  const trimmed = resource.trim();
  if (trimmed === aliasName) return true;
  return trimmed.split("/").some((segment) => segment === aliasName);
}

class JsonScanError {
  pos: number;
  constructor(pos: number) {
    this.pos = pos;
  }
}

/** Best-effort error offset for engines whose JSON.parse message omits a position. */
function locateJsonSyntaxError(text: string): number | null {
  let i = 0;
  const n = text.length;
  const ws = () => {
    while (i < n && (text[i] === " " || text[i] === "\n" || text[i] === "\r" || text[i] === "\t"))
      i++;
  };
  const parseString = () => {
    if (text[i] !== '"') throw new JsonScanError(i);
    i++;
    while (i < n) {
      const c = text[i];
      if (c === '"') {
        i++;
        return;
      }
      if (c === "\\") {
        i++;
        const esc = text[i];
        if (esc === undefined || !'"\\/bfnrtu'.includes(esc)) throw new JsonScanError(i);
        if (esc === "u") {
          for (let k = 1; k <= 4; k++) {
            if (!/[0-9a-fA-F]/.test(text[i + k] ?? "")) throw new JsonScanError(i + k);
          }
          i += 5;
        } else {
          i++;
        }
        continue;
      }
      if (c.charCodeAt(0) < 0x20) throw new JsonScanError(i);
      i++;
    }
    throw new JsonScanError(n);
  };
  const parseValue = (): void => {
    ws();
    const c = text[i];
    if (c === undefined) throw new JsonScanError(i);
    if (c === '"') {
      parseString();
      return;
    }
    if (c === "{") {
      parseObject();
      return;
    }
    if (c === "[") {
      parseArray();
      return;
    }
    const rest = text.slice(i);
    const literal = /^(?:true|false|null)/.exec(rest);
    if (literal) {
      i += literal[0].length;
      return;
    }
    const num = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(rest);
    if (num) {
      i += num[0].length;
      return;
    }
    throw new JsonScanError(i);
  };
  const parseObject = (): void => {
    i++;
    ws();
    if (text[i] === "}") {
      i++;
      return;
    }
    while (true) {
      ws();
      parseString();
      ws();
      if (text[i] !== ":") throw new JsonScanError(i);
      i++;
      parseValue();
      ws();
      if (text[i] === ",") {
        i++;
        ws();
        if (text[i] === "}") throw new JsonScanError(i);
        continue;
      }
      if (text[i] === "}") {
        i++;
        return;
      }
      throw new JsonScanError(i);
    }
  };
  const parseArray = (): void => {
    i++;
    ws();
    if (text[i] === "]") {
      i++;
      return;
    }
    while (true) {
      parseValue();
      ws();
      if (text[i] === ",") {
        i++;
        ws();
        if (text[i] === "]") throw new JsonScanError(i);
        continue;
      }
      if (text[i] === "]") {
        i++;
        return;
      }
      throw new JsonScanError(i);
    }
  };
  try {
    parseValue();
    ws();
    if (i < n) throw new JsonScanError(i);
    return null;
  } catch (error) {
    if (error instanceof JsonScanError) return Math.min(error.pos, n);
    return null;
  }
}

function lineColumnAt(text: string, position: number): { line: number; column: number } {
  const before = text.slice(0, Math.max(0, position));
  const lines = before.split("\n");
  return { line: lines.length, column: (lines[lines.length - 1]?.length ?? 0) + 1 };
}

function jsonParseFailure(
  text: string,
  error: unknown,
): { error: string; line?: number; column?: number } {
  const message = error instanceof Error ? error.message : "invalid JSON";
  const positionMatch = /position (\d+)/i.exec(message);
  if (positionMatch) {
    const { line, column } = lineColumnAt(text, Number(positionMatch[1]));
    const lineMatch = /line (\d+) column (\d+)/i.exec(message);
    return {
      error: `IAM policy is not valid JSON: ${message}`,
      line: lineMatch ? Number(lineMatch[1]) : line,
      column: lineMatch ? Number(lineMatch[2]) : column,
    };
  }
  const lineMatch = /line (\d+) column (\d+)/i.exec(message);
  if (lineMatch) {
    return {
      error: `IAM policy is not valid JSON: ${message}`,
      line: Number(lineMatch[1]),
      column: Number(lineMatch[2]),
    };
  }
  const located = locateJsonSyntaxError(text);
  if (located !== null) {
    const { line, column } = lineColumnAt(text, located);
    return { error: `IAM policy is not valid JSON: ${message}`, line, column };
  }
  return { error: `IAM policy is not valid JSON: ${message}` };
}

type IamAuditOutcome =
  | {
      ok: true;
      findings: Finding[];
      statements: number;
      audited: number;
      errors: number;
      warnings: number;
    }
  | { ok: false; error: string; line?: number; column?: number };

function auditIamPolicy(
  text: string,
  aliasName: string,
  stackName: string,
  stackArnPattern: string,
): IamAuditOutcome {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return { ok: false, ...jsonParseFailure(text, error) };
  }
  if (!isRecord(parsed)) {
    return { ok: false, error: "IAM policy must be a JSON object with Version and Statement." };
  }
  const rawStatements = parsed.Statement;
  let statements: unknown[];
  if (Array.isArray(rawStatements)) statements = rawStatements;
  else if (isRecord(rawStatements)) statements = [rawStatements];
  else return { ok: false, error: 'IAM policy must contain a "Statement" object or array.' };
  if (statements.length === 0) {
    return { ok: false, error: "IAM policy Statement array is empty." };
  }
  if (statements.length > MAX_IAM_STATEMENTS) {
    return {
      ok: false,
      error: `IAM policy has ${statements.length} statements, over the ${MAX_IAM_STATEMENTS}-statement limit.`,
    };
  }

  const findings: Finding[] = [];
  let errors = 0;
  let warnings = 0;
  let audited = 0;
  const emit = (finding: Finding) => {
    findings.push(finding);
    if (finding.severity === "error") errors++;
    if (finding.severity === "warn") warnings++;
  };

  if (parsed.Version !== "2012-10-17") {
    emit({
      severity: "warn",
      code: "iam-policy-version",
      message: `Policy Version is ${JSON.stringify(parsed.Version ?? null)}; current IAM policies use "2012-10-17".`,
      fix: 'Set "Version": "2012-10-17".',
    });
  }

  for (let index = 0; index < statements.length; index++) {
    const raw = statements[index];
    if (!isRecord(raw)) {
      return { ok: false, error: `IAM policy statement ${index + 1} must be a JSON object.` };
    }
    const sid =
      typeof raw.Sid === "string" && raw.Sid.trim() ? raw.Sid.trim() : `statement ${index + 1}`;
    const effectRaw = typeof raw.Effect === "string" ? raw.Effect : "";
    const effect = effectRaw === "Allow" || effectRaw === "Deny" ? effectRaw : null;
    if (!effect) {
      emit({
        severity: "error",
        code: "iam-effect-invalid",
        message: `Statement ${sid}: Effect must be "Allow" or "Deny".`,
        fix: 'Set "Effect" to "Allow" or "Deny"; IAM rejects other values.',
      });
      continue;
    }

    const actionField = toStringArray(raw.Action);
    const resourceField = toStringArray(raw.Resource);
    if (actionField.invalid > 0) {
      emit({
        severity: "warn",
        code: "iam-action-format",
        message: `Statement ${sid}: ${actionField.invalid} non-string Action entr${actionField.invalid === 1 ? "y was" : "ies were"} ignored.`,
      });
    }
    if (actionField.values.length === 0) {
      emit({
        severity: "error",
        code: "iam-action-missing",
        message: `Statement ${sid} has no Action entries.`,
        fix: "List at least one CloudFormation action, such as cloudformation:DescribeStacks.",
      });
      continue;
    }

    const cfnActions = actionField.values.filter((action) => {
      const lower = action.trim().toLowerCase();
      return lower === "*" || lower.startsWith("cloudformation:");
    });
    if (cfnActions.length === 0) continue;
    audited++;

    if (resourceField.values.length === 0) {
      emit({
        severity: "error",
        code: "iam-resource-missing",
        message: `Statement ${sid} has no Resource entries.`,
        fix: `Add "Resource": "${stackArnPattern}" for stack actions.`,
      });
      continue;
    }
    if (resourceField.invalid > 0) {
      emit({
        severity: "warn",
        code: "iam-resource-format",
        message: `Statement ${sid}: ${resourceField.invalid} non-string Resource entr${resourceField.invalid === 1 ? "y was" : "ies were"} ignored.`,
      });
    }
    if (resourceField.values.length > MAX_IAM_RESOURCES) {
      emit({
        severity: "warn",
        code: "iam-resource-list-capped",
        message: `Statement ${sid} has ${resourceField.values.length} Resource entries; only the first ${MAX_IAM_RESOURCES} were audited.`,
      });
    }
    const resources = resourceField.values.slice(0, MAX_IAM_RESOURCES);
    const wildcardAction = cfnActions.some(isWildcardAction);
    if (wildcardAction) {
      emit({
        severity: "warn",
        code: "iam-wildcard-action",
        message: `Statement ${sid} grants a wildcard CloudFormation action (${cfnActions.filter(isWildcardAction).join(", ")}).`,
        fix: "List only the CloudFormation actions the principal needs, such as SetAlias, RemoveAlias, and DescribeStacks.",
      });
    }

    const aliasRefs: string[] = [];
    let stackScoped = 0;
    const wildcardResources: string[] = [];
    for (const rawResource of resources) {
      const resource = rawResource.trim();
      if (resource === "*") {
        wildcardResources.push(resource);
        continue;
      }
      if (resourceReferencesAlias(resource, aliasName)) {
        aliasRefs.push(resource);
        continue;
      }
      const stackMatch = /:stack\/([^/\s]+)(?:\/(.*))?$/.exec(resource);
      if (!stackMatch) continue;
      const resourceStack = stackMatch[1];
      const rest = stackMatch[2] ?? "";
      if (resourceStack === stackName) {
        if (rest === "") {
          emit({
            severity: "warn",
            code: "iam-stack-arn-missing-id",
            message: `Statement ${sid} Resource "${resource}" has the stack name but no unique ID or /* wildcard. Stack ARNs include a unique ID, so this value never matches.`,
            fix: `Use "${stackArnPattern}" for the stack ARN.`,
          });
        } else {
          stackScoped++;
        }
      } else {
        emit({
          severity: "warn",
          code: "iam-other-stack-resource",
          message: `Statement ${sid} Resource targets stack "${resourceStack}", not "${stackName}".`,
          fix: `Confirm this statement belongs to another stack; scope this stack's actions to "${stackArnPattern}".`,
        });
      }
    }

    if (aliasRefs.length > 0) {
      const shown = aliasRefs
        .map((resource) =>
          resource.length > 140 ? `"${resource.slice(0, 137)}..."` : `"${resource}"`,
        )
        .join(", ");
      const denyNote =
        effect === "Deny"
          ? " Because this is a Deny statement, it also never restricts access."
          : "";
      emit({
        severity: "error",
        code: "iam-alias-in-resource",
        message: `Statement ${sid} (${effect}) names alias "${aliasName}" in Resource (${shown}). CloudFormation resolves an alias to the stack ARN before evaluating IAM, so this statement never matches and grants zero access.${denyNote}`,
        fix: `Use the stack ARN pattern "${stackArnPattern}". Never put an alias name in the Resource element.`,
      });
    }

    if (wildcardResources.length > 0) {
      const scopable = cfnActions.filter(actionSupportsStackScope);
      const globalOnly = cfnActions.filter(isGlobalResourceAction);
      if (scopable.length > 0 || wildcardAction) {
        emit({
          severity: "warn",
          code: "iam-wildcard-resource",
          message: `Statement ${sid} uses Resource "*" with ${scopable.length > 0 ? scopable.join(", ") : cfnActions.join(", ")}, which accepts stack ARN scoping.`,
          fix: `Replace "*" with "${stackArnPattern}" for stack-scoped actions; keep "*" only for actions that do not support resource-level permissions.`,
        });
      } else if (globalOnly.length > 0) {
        emit({
          severity: "ok",
          code: "iam-global-actions-resource",
          message: `Statement ${sid} uses Resource "*" only for actions that do not support resource-level permissions (${globalOnly.join(", ")}).`,
        });
      }
    }

    if (stackScoped > 0 && aliasRefs.length === 0 && wildcardResources.length === 0) {
      emit({
        severity: "ok",
        code: "iam-stack-arn-scoped",
        message: `Statement ${sid} scopes ${effect} on ${cfnActions.join(", ")} to the stack ARN pattern.`,
      });
    }
  }

  if (audited === 0) {
    emit({
      severity: "info",
      code: "iam-no-cloudformation-statements",
      message: "The pasted policy has no CloudFormation actions to audit.",
    });
  } else if (errors === 0 && warnings === 0) {
    emit({
      severity: "ok",
      code: "iam-policy-clean",
      message: `No alias-in-Resource statements found across ${audited} CloudFormation statement${audited === 1 ? "" : "s"}.`,
    });
  }

  return { ok: true, findings, statements: statements.length, audited, errors, warnings };
}

/* ------------------------------------------------------------------ */
/* Policy and scripts                                                  */
/* ------------------------------------------------------------------ */

function buildIamPolicyText(args: {
  partition: string;
  region: string;
  accountId: string;
  stackName: string;
}): string {
  const stackArn = `arn:${args.partition}:cloudformation:${args.region}:${args.accountId}:stack/${args.stackName}/*`;
  const policy = {
    Version: "2012-10-17",
    Statement: [
      {
        Sid: "ManageStackAlias",
        Effect: "Allow",
        Action: ["cloudformation:SetAlias", "cloudformation:RemoveAlias"],
        Resource: stackArn,
      },
      {
        Sid: "VerifyAliasAndDrift",
        Effect: "Allow",
        Action: [
          "cloudformation:DescribeStacks",
          "cloudformation:DetectStackDrift",
          "cloudformation:DetectStackResourceDrift",
          "cloudformation:DescribeStackResourceDrifts",
        ],
        Resource: stackArn,
      },
      {
        Sid: "DriftStatusGlobalActions",
        Effect: "Allow",
        Action: [
          "cloudformation:DescribeStackDriftDetectionStatus",
          "cloudformation:BatchDescribeTypeConfigurations",
        ],
        Resource: "*",
      },
    ],
  };
  return `${JSON.stringify(policy, null, 2)}\n`;
}

function buildSetAliasScript(args: {
  region: string;
  stackName: string;
  stackRef: string;
  aliasName: string;
  existingAlias: string;
  blockedReasons: string[];
}): string {
  const { region, stackName, stackRef, aliasName, existingAlias, blockedReasons } = args;
  if (blockedReasons.length > 0) {
    return [
      "#!/usr/bin/env bash",
      "# set-stack-alias.sh - BLOCKED by validation errors.",
      "# Fix these errors, then regenerate this script:",
      ...blockedReasons.slice(0, 8).map((reason) => `# - ${oneLine(reason)}`),
      "set -euo pipefail",
      'echo "Fix the CloudFormation stack alias validation errors, then regenerate this script." >&2',
      "exit 1",
      "",
    ].join("\n");
  }
  return [
    "#!/usr/bin/env bash",
    `# Set alias "${aliasName}" on CloudFormation stack "${stackName}" without recreating resources.`,
    "# The stack keeps its name, ARN, stack ID, physical resource IDs, and deployment history.",
    "# Both the stack name and the alias work while the alias is set. There is no extra cost.",
    "set -euo pipefail",
    "",
    `REGION=${shellQuote(region)}`,
    `STACK_NAME=${shellQuote(stackName)}`,
    `STACK_REF=${shellQuote(stackRef)}  # ARN when provided, otherwise the stack name`,
    `ALIAS_NAME=${shellQuote(aliasName)}`,
    `CURRENT_ALIAS=${shellQuote(existingAlias)}  # existing alias on this stack; empty when none`,
    "",
    'if [ "$CURRENT_ALIAS" = "$ALIAS_NAME" ]; then',
    '  echo "Alias $ALIAS_NAME is already set on $STACK_NAME; nothing to change."',
    "else",
    '  if [ -n "$CURRENT_ALIAS" ]; then',
    '    echo "Removing existing alias $CURRENT_ALIAS (a stack can have only one alias)..."',
    '    aws cloudformation remove-alias --alias-name "$CURRENT_ALIAS" --region "$REGION"',
    "  fi",
    '  echo "Setting alias $ALIAS_NAME on stack $STACK_NAME..."',
    '  aws cloudformation set-alias --stack-name "$STACK_REF" --alias-name "$ALIAS_NAME" --region "$REGION"',
    "fi",
    "",
    'echo "Verifying with describe-stacks --stack-name $ALIAS_NAME..."',
    "aws cloudformation describe-stacks \\",
    '  --stack-name "$ALIAS_NAME" \\',
    '  --region "$REGION" \\',
    "  --query 'Stacks[0].{StackName:StackName,AliasName:AliasName,StackId:StackId,StackStatus:StackStatus}' \\",
    "  --output table",
    "",
    "# Rollback (the alias name becomes reusable right away):",
    '# aws cloudformation remove-alias --alias-name "$ALIAS_NAME" --region "$REGION"',
    "# IAM: scope policies to the stack ARN, never to the alias. An alias in Resource grants zero access.",
    "",
  ].join("\n");
}

function buildDriftScript(args: {
  region: string;
  stackName: string;
  stackRef: string;
  aliasName: string;
  aliasUsable: boolean;
}): string {
  const targetLine = args.aliasUsable
    ? 'TARGET="$ALIAS_NAME"  # CloudFormation resolves the alias to the stack ARN before authorization'
    : 'TARGET="$STACK_REF"  # alias is not usable yet; target the real stack name or ARN';
  return [
    "#!/usr/bin/env bash",
    "# detect-stack-drift.sh - run CloudFormation drift detection and list drifted resources.",
    "# The alias is accepted by detect-stack-drift and describe-stack-resource-drifts.",
    "# Nested stacks are not checked by parent stack drift detection; run this script against each nested stack too.",
    "# Drift detection uses caller credentials to read resources, so the caller also needs read permission on each resource type in the stack.",
    "set -euo pipefail",
    "",
    `REGION=${shellQuote(args.region)}`,
    `STACK_NAME=${shellQuote(args.stackName)}`,
    `STACK_REF=${shellQuote(args.stackRef)}`,
    `ALIAS_NAME=${shellQuote(args.aliasName)}`,
    targetLine,
    "",
    'echo "Starting drift detection on $TARGET in $REGION..."',
    "DRIFT_ID=$(aws cloudformation detect-stack-drift \\",
    '  --stack-name "$TARGET" \\',
    '  --region "$REGION" \\',
    "  --query 'StackDriftDetectionId' \\",
    "  --output text)",
    'echo "Stack drift detection ID: $DRIFT_ID"',
    "",
    'STATUS="UNKNOWN"',
    "for attempt in $(seq 1 30); do",
    "  STATUS=$(aws cloudformation describe-stack-drift-detection-status \\",
    '    --stack-drift-detection-id "$DRIFT_ID" \\',
    '    --region "$REGION" \\',
    "    --query 'DetectionStatus' \\",
    "    --output text)",
    '  if [ "$STATUS" = "DETECTION_COMPLETE" ]; then',
    "    break",
    "  fi",
    '  echo "Drift detection status: $STATUS (attempt $attempt/30)"',
    "  sleep 5",
    "done",
    "",
    'if [ "$STATUS" != "DETECTION_COMPLETE" ]; then',
    '  echo "Drift detection did not complete in time: $STATUS" >&2',
    "  exit 1",
    "fi",
    "",
    "aws cloudformation describe-stack-drift-detection-status \\",
    '  --stack-drift-detection-id "$DRIFT_ID" \\',
    '  --region "$REGION" \\',
    "  --query '{Status:DetectionStatus,StackDriftStatus:StackDriftStatus,DriftedStackResourceCount:DriftedStackResourceCount,Timestamp:Timestamp}' \\",
    "  --output table",
    "",
    "aws cloudformation describe-stack-resource-drifts \\",
    '  --stack-name "$TARGET" \\',
    '  --region "$REGION" \\',
    "  --stack-resource-drift-status-filters MODIFIED DELETED ADDED \\",
    "  --query 'StackResourceDrifts[].{LogicalId:LogicalResourceId,Type:ResourceType,Status:StackResourceDriftStatus,Expected:ExpectedProperties,Actual:ActualProperties}' \\",
    "  --output json",
    "",
    "# IAM note: DescribeStackDriftDetectionStatus and BatchDescribeTypeConfigurations do not support",
    '# resource-level permissions, so the generated policy scopes them to Resource "*".',
    'echo "Drift check finished. Nested stacks were not inspected; run this script against each nested stack separately."',
    "",
  ].join("\n");
}

/* ------------------------------------------------------------------ */
/* Validation report                                                   */
/* ------------------------------------------------------------------ */

const IDENTITY_CODES = new Set([
  "stack-name-format",
  "alias-format",
  "existing-alias-format",
  "existing-alias-derived",
  "stack-arn-invalid",
  "stack-arn-mismatch",
  "arn-region-mismatch",
  "arn-account-mismatch",
  "region-invalid",
  "region-assumed",
  "account-invalid",
  "account-assumed",
]);

const COLLISION_CODES = new Set([
  "validation-error-existing-stack",
  "already-exists-active-alias",
  "limit-exceeded-two-step",
  "limit-one-alias",
  "alias-already-set",
  "createstack-reserved",
]);

function findingTag(severity: Finding["severity"]): string {
  return severity.toUpperCase();
}

function formatFindingLines(findings: Finding[]): string[] {
  const lines: string[] = [];
  for (const finding of findings) {
    lines.push(`  [${findingTag(finding.severity)}] ${finding.code}: ${finding.message}`);
    if (finding.fix) lines.push(`      Fix: ${finding.fix}`);
  }
  return lines;
}

function formatValidationText(args: {
  stack: StackIdentity;
  aliasName: string;
  aliasFindings: Finding[];
  iamFindings: Finding[];
  aliasErrors: number;
  aliasWarnings: number;
  iamErrors: number;
  iamWarnings: number;
}): string {
  const { stack, aliasName, aliasFindings, iamFindings } = args;
  const lines: string[] = [];
  lines.push("CloudFormation stack alias validation");
  lines.push(
    `Stack: ${stack.name} | Region: ${stack.region} | Account: ${stack.accountId} | Partition: ${stack.partition}`,
  );
  lines.push(`Stack ARN pattern: ${stack.stackArnPattern}`);
  lines.push(`Target alias: ${aliasName} (${aliasName.length} characters)`);
  lines.push(`Current alias on stack: ${stack.existingAlias ?? "(none)"}`);
  lines.push("");
  if (args.aliasErrors > 0) {
    lines.push(
      `Status: BLOCKED - fix ${args.aliasErrors} alias error${args.aliasErrors === 1 ? "" : "s"} before running set-alias. The set-alias output is a blocked stub until the errors are fixed.`,
    );
  } else if (args.iamErrors > 0) {
    lines.push(
      `Status: ALIAS READY - the alias passes validation; fix ${args.iamErrors} IAM policy error${args.iamErrors === 1 ? "" : "s"} before relying on the pasted policy.`,
    );
  } else if (args.aliasWarnings + args.iamWarnings > 0) {
    const total = args.aliasWarnings + args.iamWarnings;
    lines.push(
      `Status: READY - no blocking errors; review ${total} warning${total === 1 ? "" : "s"}.`,
    );
  } else {
    lines.push(
      "Status: READY - the alias is valid and no collision or IAM policy error was found.",
    );
  }
  lines.push("");

  lines.push("Alias name, stack identity, and ARN");
  const identityFindings = aliasFindings.filter((finding) => IDENTITY_CODES.has(finding.code));
  const collisionFindings = aliasFindings.filter((finding) => COLLISION_CODES.has(finding.code));
  const otherFindings = aliasFindings.filter(
    (finding) => !IDENTITY_CODES.has(finding.code) && !COLLISION_CODES.has(finding.code),
  );
  lines.push(...formatFindingLines([...identityFindings, ...otherFindings]));
  lines.push("");

  lines.push("Collision checks (same AWS account and Region)");
  lines.push(...formatFindingLines(collisionFindings));
  lines.push("");

  lines.push("IAM policy audit");
  lines.push(...formatFindingLines(iamFindings));
  lines.push("");

  lines.push("Reference notes");
  lines.push(
    "  - A stack alias changes only how you refer to the stack. The stack name, ARN, stack ID, physical resource IDs, deployed resources, and deployment history do not change.",
  );
  lines.push("  - The original stack name and the alias both work while the alias is set.");
  lines.push(
    "  - Supported: describe-stacks, describe-stack-resources, update-stack, create-change-set, execute-change-set, delete-stack, detect-stack-drift, describe-stack-resource-drifts, get-template, set-stack-policy, and other stack-name operations.",
  );
  lines.push(
    "  - Not supported: CreateStack always needs a real new name, and StackSets operations use stack set names.",
  );
  lines.push(
    "  - One alias per stack. remove-alias succeeds even when the alias does not exist, a removed alias name is reusable right away, and deleting a stack removes its alias when the delete completes.",
  );
  lines.push(
    "  - CloudFormation resolves an alias to the stack ARN before evaluating IAM. An Allow or Deny on the stack ARN applies to all three names; a statement that names the alias in Resource never matches.",
  );
  lines.push(
    '  - The generated drift policy keeps Resource "*" only for DescribeStackDriftDetectionStatus and BatchDescribeTypeConfigurations, which do not support resource-level permissions. Drift detection also needs read permissions on each resource type in the stack.',
  );
  lines.push(
    "  - Parent stack drift detection does not inspect nested stacks. Run detect-stack-drift on each nested stack separately.",
  );
  return lines.join("\n");
}

/* ------------------------------------------------------------------ */
/* Main entrypoint                                                     */
/* ------------------------------------------------------------------ */

export function validateStackAlias(request: AliasValidationRequest): AliasValidationResult {
  const stackName = (request.stackName ?? "").trim();
  const aliasName = (request.aliasName ?? "").trim();
  const rawStackArn = (request.stackArn ?? "").trim();
  const rawExistingAlias = (request.existingAlias ?? "").trim();
  const existingStacksText = request.existingStacks ?? "";
  const activeAliasesText = request.activeAliases ?? "";
  const iamText = request.iamPolicy ?? "";

  if (!stackName) {
    return {
      ok: false,
      field: "stackName",
      error: "Enter the current CloudFormation stack name.",
    };
  }
  if (!aliasName) {
    return { ok: false, field: "aliasName", error: "Enter the desired stack alias name." };
  }
  if (
    existingStacksText.length > MAX_INVENTORY_CHARS ||
    activeAliasesText.length > MAX_INVENTORY_CHARS
  ) {
    return {
      ok: false,
      error: `Account inventory is over the ${MAX_INVENTORY_CHARS.toLocaleString("en-US")}-character limit per list.`,
    };
  }
  if (iamText.length > MAX_IAM_CHARS) {
    return {
      ok: false,
      field: "iamPolicy",
      error: `IAM policy is ${iamText.length.toLocaleString("en-US")} characters, over the ${MAX_IAM_CHARS.toLocaleString("en-US")}-character limit.`,
    };
  }

  const aliasFindings: Finding[] = [];
  const emitAlias = (finding: Finding) => aliasFindings.push(finding);
  const aliasFormat = validateAliasFormat(aliasName);
  const stackFormatValid = ALIAS_PATTERN.test(stackName);

  const parsedArn = rawStackArn ? parseStackArn(rawStackArn) : null;
  const arnProvided = rawStackArn.length > 0;
  if (arnProvided && !parsedArn) {
    emitAlias({
      severity: "error",
      code: "stack-arn-invalid",
      message: `Stack ARN "${oneLine(rawStackArn)}" is not a valid CloudFormation stack ARN. A stack ARN ends with stack/<stack-name>/<unique-id>.`,
      fix: "Copy the StackId from describe-stacks output, or leave the ARN field empty to use the stack name and build the ARN pattern from region and account.",
    });
  }

  const inputRegion = (request.region ?? "").trim();
  const inputAccount = (request.accountId ?? "").trim();
  let region = DEFAULT_REGION;
  let accountId = DEFAULT_ACCOUNT_ID;
  let partition = "aws";

  if (parsedArn) {
    region = parsedArn.region;
    accountId = parsedArn.accountId;
    partition = parsedArn.partition;
    if (inputRegion && inputRegion !== parsedArn.region) {
      emitAlias({
        severity: "warn",
        code: "arn-region-mismatch",
        message: `Region "${inputRegion}" differs from the ARN region "${parsedArn.region}". The ARN region is used.`,
        fix: "Update the region field to match the stack ARN, or remove the ARN to use the region field.",
      });
    }
    if (inputAccount && inputAccount !== parsedArn.accountId) {
      emitAlias({
        severity: "warn",
        code: "arn-account-mismatch",
        message: `Account ID "${inputAccount}" differs from the ARN account "${parsedArn.accountId}". The ARN account is used.`,
        fix: "Update the account ID field to match the stack ARN, or remove the ARN to use the account field.",
      });
    }
    if (parsedArn.stackName !== stackName) {
      emitAlias({
        severity: "error",
        code: "stack-arn-mismatch",
        message: `The stack ARN belongs to stack "${parsedArn.stackName}", not "${stackName}".`,
        fix: "Use the ARN of the stack you are aliasing, or update the stack name field. An alias always resolves to one stack.",
      });
    }
  } else {
    if (inputRegion) {
      if (REGION_RE.test(inputRegion)) region = inputRegion;
      else {
        emitAlias({
          severity: "error",
          code: "region-invalid",
          message: `Region "${inputRegion}" is not a valid AWS Region code such as us-east-1 or ap-south-1.`,
          fix: "Enter a Region code in the form us-east-1.",
        });
      }
    } else {
      emitAlias({
        severity: "warn",
        code: "region-assumed",
        message: `Region is empty; ${DEFAULT_REGION} is assumed for the stack ARN pattern and scripts.`,
        fix: "Set the region where the stack lives.",
      });
    }
    if (inputAccount) {
      if (ACCOUNT_RE.test(inputAccount)) accountId = inputAccount;
      else {
        emitAlias({
          severity: "error",
          code: "account-invalid",
          message: `Account ID "${inputAccount}" must be 12 digits.`,
          fix: "Enter the 12-digit AWS account ID that owns the stack.",
        });
      }
    } else {
      emitAlias({
        severity: "warn",
        code: "account-assumed",
        message: `Account ID is empty; placeholder ${DEFAULT_ACCOUNT_ID} is used in the stack ARN pattern and generated IAM policy.`,
        fix: "Replace the placeholder with your 12-digit AWS account ID before attaching the policy.",
      });
    }
    partition = partitionForRegion(region);
  }

  const stackArnPattern = `arn:${partition}:cloudformation:${region}:${accountId}:stack/${stackName}/*`;
  const stackRef = parsedArn && parsedArn.stackName === stackName ? rawStackArn : stackName;

  const stackNames = parseStackNames(existingStacksText);
  const activeAliases = parseActiveAliases(activeAliasesText);
  for (const warning of [...stackNames.warnings, ...activeAliases.warnings]) {
    emitAlias({ severity: "warn", code: "inventory-warning", message: warning });
  }

  let effectiveExistingAlias = rawExistingAlias;
  if (!effectiveExistingAlias) {
    const own = activeAliases.entries.find(
      (entry) => entry.stack === stackName && entry.alias !== stackName,
    );
    if (own) {
      effectiveExistingAlias = own.alias;
      emitAlias({
        severity: "info",
        code: "existing-alias-derived",
        message: `Active alias inventory lists "${own.alias}" on stack "${stackName}"; it is treated as the current alias.`,
      });
    }
  }
  if (rawExistingAlias && !ALIAS_PATTERN.test(rawExistingAlias)) {
    emitAlias({
      severity: "warn",
      code: "existing-alias-format",
      message: `Existing alias "${oneLine(rawExistingAlias)}" does not match the alias naming rules. Check that it is an alias and not the stack name.`,
    });
  }

  if (stackFormatValid) {
    emitAlias({
      severity: "ok",
      code: "stack-name-format",
      message: `"${stackName}" matches the CloudFormation stack name rules (${stackName.length} characters).`,
    });
  } else {
    emitAlias({
      severity: "error",
      code: "stack-name-invalid",
      message: `Current stack name "${oneLine(stackName)}" does not match CloudFormation stack naming rules (start with a letter, ASCII letters, digits, and hyphens, 128 characters at most).`,
      fix: "Copy the StackName value from describe-stacks output exactly.",
    });
  }

  if (aliasFormat.valid) {
    emitAlias({
      severity: "ok",
      code: "alias-format",
      message: `"${aliasName}" matches ^[A-Za-z][A-Za-z0-9-]{0,127}$ (${aliasName.length} characters, starts with a letter, ASCII letters, digits, and hyphens only, case-sensitive).`,
    });
  } else {
    emitAlias({
      severity: "error",
      code: "alias-format",
      message: `Alias "${oneLine(aliasName)}" is invalid: it ${aliasFormat.reasons.join("; ")}.`,
      fix: "Use 1 to 128 characters from ASCII letters, digits, and hyphens, starting with a letter. Alias names are case-sensitive.",
    });
  }

  const existingStackMatches = new Set<string>();
  if (aliasName === stackName) existingStackMatches.add(stackName);
  for (const name of stackNames.names) {
    if (name === aliasName) existingStackMatches.add(name);
  }
  if (existingStackMatches.size > 0) {
    emitAlias({
      severity: "error",
      code: "validation-error-existing-stack",
      message: `Alias "${aliasName}" matches existing stack name${existingStackMatches.size === 1 ? "" : "s"} ${[...existingStackMatches].map((name) => `"${name}"`).join(", ")} in this account and Region. SetAlias returns ValidationError.`,
      fix: "Choose an alias that does not match any existing stack name. Names are compared case-sensitively in the same account and Region.",
    });
  } else {
    emitAlias({
      severity: "ok",
      code: "validation-error-existing-stack",
      message: `No existing stack is named "${aliasName}" (ValidationError rule).`,
    });
  }

  const matchingActive = activeAliases.entries.filter((entry) => entry.alias === aliasName);
  const foreignActive = matchingActive.filter((entry) => {
    if (entry.stack) return entry.stack !== stackName;
    return !(effectiveExistingAlias === aliasName);
  });
  if (foreignActive.length > 0) {
    const owners = foreignActive
      .map((entry) =>
        entry.stack ? `stack "${entry.stack}"` : `an unknown stack (line ${entry.line})`,
      )
      .join(", ");
    emitAlias({
      severity: "error",
      code: "already-exists-active-alias",
      message: `Alias "${aliasName}" is already active on ${owners}. SetAlias returns AlreadyExistsException.`,
      fix: `Remove the alias from the other stack first with aws cloudformation remove-alias --alias-name "${aliasName}", or pick a different alias. A removed alias name can be reused immediately.`,
    });
  } else {
    emitAlias({
      severity: "ok",
      code: "already-exists-active-alias",
      message: `No other active alias in the inventory uses "${aliasName}" (AlreadyExistsException rule).`,
    });
  }

  const selfActive =
    effectiveExistingAlias === aliasName &&
    (matchingActive.length === 0 ||
      matchingActive.every((entry) => !entry.stack || entry.stack === stackName));

  if (effectiveExistingAlias) {
    if (effectiveExistingAlias === aliasName || selfActive) {
      emitAlias({
        severity: "ok",
        code: "alias-already-set",
        message: `Stack "${stackName}" already has alias "${effectiveExistingAlias}". A second SetAlias call returns LimitExceededException, so the generated script skips the call and verifies instead.`,
      });
    } else {
      emitAlias({
        severity: "warn",
        code: "limit-exceeded-two-step",
        message: `Stack "${stackName}" already has alias "${effectiveExistingAlias}". Calling SetAlias with "${aliasName}" returns LimitExceededException until "${effectiveExistingAlias}" is removed; the generated set-alias script runs remove-alias first.`,
        fix: `Run remove-alias for "${effectiveExistingAlias}" before set-alias, or use the generated script which does both steps.`,
      });
    }
  } else {
    emitAlias({
      severity: "ok",
      code: "limit-one-alias",
      message: `Stack "${stackName}" has no alias yet, so SetAlias can set one alias (LimitExceededException rule).`,
    });
  }

  if (aliasFormat.valid) {
    emitAlias({
      severity: "info",
      code: "createstack-reserved",
      message: `While "${aliasName}" is set, CreateStack with that name returns AlreadyExistsException because the alias name is reserved.`,
    });
  }

  const iamFindings: Finding[] = [];
  let iamStatements = 0;
  let statementsAudited = 0;
  if (iamText.trim()) {
    const audit = auditIamPolicy(iamText, aliasName, stackName, stackArnPattern);
    if (!audit.ok) {
      return {
        ok: false,
        field: "iamPolicy",
        error: audit.error,
        line: audit.line,
        column: audit.column,
      };
    }
    iamFindings.push(...audit.findings);
    iamStatements = audit.statements;
    statementsAudited = audit.audited;
  } else {
    iamFindings.push({
      severity: "info",
      code: "iam-audit-skipped",
      message:
        "No IAM policy was pasted, so the alias-in-Resource audit is skipped. The generated least-privilege policy is on the IAM policy tab.",
      fix: "Paste the policy that grants stack access to check for statements that name the alias in Resource.",
    });
  }

  const aliasErrors = aliasFindings.filter((finding) => finding.severity === "error").length;
  const aliasWarnings = aliasFindings.filter((finding) => finding.severity === "warn").length;
  const iamErrors = iamFindings.filter((finding) => finding.severity === "error").length;
  const iamWarnings = iamFindings.filter((finding) => finding.severity === "warn").length;
  const totalErrors = aliasErrors + iamErrors;
  const totalWarnings = aliasWarnings + iamWarnings;
  const blocked = aliasErrors > 0;

  const stack: StackIdentity = {
    name: stackName,
    arnProvided,
    partition,
    region,
    accountId,
    stackArnPattern,
    existingAlias: effectiveExistingAlias || null,
  };
  const validationText = formatValidationText({
    stack,
    aliasName,
    aliasFindings,
    iamFindings,
    aliasErrors,
    aliasWarnings,
    iamErrors,
    iamWarnings,
  });

  const blockedReasons = aliasFindings
    .filter((finding) => finding.severity === "error")
    .map((finding) => finding.message);
  const scriptSetAlias = buildSetAliasScript({
    region,
    stackName,
    stackRef,
    aliasName,
    existingAlias: effectiveExistingAlias,
    blockedReasons,
  });
  const scriptDrift = buildDriftScript({
    region,
    stackName,
    stackRef,
    aliasName,
    aliasUsable: !blocked,
  });
  const iamPolicyText = buildIamPolicyText({ partition, region, accountId, stackName });

  const findings = [...aliasFindings, ...iamFindings];

  return {
    ok: true,
    stack,
    alias: { name: aliasName, valid: aliasFormat.valid, length: aliasName.length },
    aliasFindings,
    iamFindings,
    findings,
    validationText,
    scriptSetAlias,
    scriptDrift,
    iamPolicyText,
    stats: {
      aliasValid: aliasFormat.valid,
      aliasErrors,
      aliasWarnings,
      iamErrors,
      iamWarnings,
      totalErrors,
      totalWarnings,
      iamStatements,
      statementsAudited,
      blocked,
      aliasLength: aliasName.length,
      existingAliasPresent: Boolean(effectiveExistingAlias),
    },
  };
}
