/**
 * Pure logic for generating deny-by-default OpenGuardrail MCP proxy policies
 * (version: 1, defaultAction: deny) and guardrail.open/v1alpha1 GuardrailSpec
 * evidence-gate documents. No React, DOM, or network imports so the same code
 * runs in tests, the page, and the MCP/API adapter.
 */

export const MAX_SPEC_CHARS = 131_072;
export const MAX_GUARDRAIL_SPEC_BYTES = 65_536;
export const MAX_CHECKS_PER_SPEC = 20;
export const MAX_EVIDENCE_PER_CHECK = 20;
export const MAX_RULES = 200;
export const DEFAULT_VALID_FOR_SECONDS = 300;
export const VERDICTS = ["PASS", "BLOCKED", "UNKNOWN"] as const;
export type Verdict = (typeof VERDICTS)[number];

export const idPattern = /^[a-z]([a-z0-9-]{0,62}[a-z0-9])?$/;
const specIdPattern = /^[a-z]([a-z0-9-]{0,126}[a-z0-9])?$/;

export type Predicate =
  | { arg: string; equals: string }
  | { arg: string; notEquals: string }
  | { arg: string; matchesRegex: string }
  | { arg: string; notMatchesRegex: string }
  | { arg: string; notReadOnlySql: true };

export interface PolicyRule {
  name: string;
  tools: string[];
  scene: string;
  reuseValidRun?: boolean;
  when?: Predicate;
}

export interface GuardrailCheck {
  id: string;
  displayName: string;
  description: string;
  instructions: string;
  criteria: { pass: string; block: string; unknown: string };
  evidenceRequirements: {
    id: string;
    description: string;
    appliesToVerdicts: Verdict[];
  }[];
}

export interface SceneOverride {
  validForSeconds?: number;
  description?: string;
  instructions?: string;
  checks?: GuardrailCheck[];
}

export interface DestructiveHintPolicy {
  scene?: string;
  reuseValidRun?: boolean;
}

export interface ObservedTool {
  name: string;
  destructiveHint: boolean;
}

export interface ParsedPolicySpec {
  version: 1;
  server?: string;
  defaultAction: "deny";
  destructiveHintPolicy?: DestructiveHintPolicy;
  rules: PolicyRule[];
  scenes: Record<string, SceneOverride>;
  observedTools: ObservedTool[];
}

export interface GeneratedSpec {
  scene: string;
  yaml: string;
  checkIds: string[];
  validForSeconds: number;
}

export type CoverageStatus =
  | "gated-rule"
  | "gated-destructive-fallback"
  | "denied-destructive"
  | "denied-by-default";

export interface CoverageRow {
  tool: string;
  destructiveHint: boolean;
  status: CoverageStatus;
  ruleName: string | null;
  scene: string | null;
}

export interface PolicyStats {
  ruleCount: number;
  sceneCount: number;
  observedCount: number;
  gatedByRuleCount: number;
  gatedFallbackCount: number;
  deniedDestructiveCount: number;
  deniedByDefaultCount: number;
  checkCount: number;
}

export interface PolicySuccess {
  ok: true;
  policyYaml: string;
  specs: GeneratedSpec[];
  specsText: string;
  auditText: string;
  warnings: string[];
  coverage: CoverageRow[];
  stats: PolicyStats;
}

export interface PolicyFailure {
  ok: false;
  error: string;
  line?: number;
  column?: number;
}

export type PolicyResult = PolicySuccess | PolicyFailure;

export const SAMPLE_SPEC = `{
  "server": "http://127.0.0.1:8080",
  "destructiveHintPolicy": {
    "scene": "file-cleanup",
    "reuseValidRun": false
  },
  "scenes": {
    "file-cleanup": {
      "validForSeconds": 60
    },
    "db-write-guard": {
      "validForSeconds": 300
    }
  },
  "rules": [
    {
      "name": "workspace-delete",
      "tools": ["delete_file", "remove_file", "rm_*"],
      "scene": "file-cleanup",
      "reuseValidRun": true,
      "when": { "arg": "path", "matchesRegex": "^/workspace/" }
    },
    {
      "name": "sql-write",
      "tools": ["execute_sql", "query_*"],
      "scene": "db-write-guard",
      "when": { "arg": "query", "notReadOnlySql": true }
    }
  ],
  "observedTools": [
    "read_file",
    "delete_file",
    "execute_sql",
    { "name": "write_file", "annotations": { "destructiveHint": true } },
    { "name": "send_email" }
  ]
}`;

class SpecError extends Error {
  needle?: string;

  constructor(message: string, needle?: string) {
    super(message);
    this.name = "SpecError";
    this.needle = needle;
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function lineColumnAt(text: string, index: number): { line: number; column: number } {
  const clamped = Math.max(0, Math.min(index, text.length));
  let line = 1;
  let lineStart = 0;
  for (let i = 0; i < clamped; i += 1) {
    if (text[i] === "\n") {
      line += 1;
      lineStart = i + 1;
    }
  }
  return { line, column: clamped - lineStart + 1 };
}

function locateNeedle(raw: string, needle: string | undefined) {
  if (!needle) return null;
  const index = raw.indexOf(needle);
  if (index < 0) return null;
  return lineColumnAt(raw, index);
}

function cleanJsonErrorMessage(message: string): string {
  return message
    .replace(/\s*in JSON at position \d+.*$/i, "")
    .replace(/\s*\(line \d+ column \d+\)\s*$/i, "")
    .trim();
}

function parseJson(raw: string): { ok: true; value: unknown } | PolicyFailure {
  try {
    return { ok: true, value: JSON.parse(raw) as unknown };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invalid JSON.";
    const positionMatch = /position (\d+)/i.exec(message);
    if (positionMatch) {
      const { line, column } = lineColumnAt(raw, Number(positionMatch[1]));
      return { ok: false, error: `Invalid JSON: ${cleanJsonErrorMessage(message)}.`, line, column };
    }
    const trimmed = raw.trimEnd();
    const lines = trimmed.split("\n");
    return {
      ok: false,
      error: `Invalid JSON: ${cleanJsonErrorMessage(message)}.`,
      line: lines.length,
      column: lines[lines.length - 1].length + 1,
    };
  }
}

function requireNonEmptyString(
  value: unknown,
  label: string,
  needle: string,
  maxLength: number,
): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new SpecError(`${label} must be a non-empty string.`, needle);
  }
  const trimmed = value.trim();
  if (trimmed.length > maxLength) {
    throw new SpecError(
      `${label} is ${trimmed.length.toLocaleString("en-US")} characters; keep it at ${maxLength.toLocaleString("en-US")} or fewer.`,
      needle,
    );
  }
  return trimmed;
}

function requireSceneId(value: unknown, label: string, needle: string): string {
  if (typeof value !== "string" || !value) {
    throw new SpecError(`${label} must be a non-empty scene key.`, needle);
  }
  if (!idPattern.test(value)) {
    throw new SpecError(
      `${label} "${value}" must use 1–64 lowercase letters, digits, or hyphens, start with a letter, and end with a letter or digit.`,
      needle,
    );
  }
  return value;
}

/**
 * Validate a Go path.Match pattern (used for tool names in proxy policies).
 * Returns null when valid, or a short reason.
 */
export function validatePathMatchPattern(pattern: string): string | null {
  if (!pattern) return "is empty.";
  let inClass = false;
  for (let i = 0; i < pattern.length; i += 1) {
    const ch = pattern[i];
    if (ch === "\\") {
      if (i === pattern.length - 1) return "ends with a trailing backslash escape.";
      i += 1;
      continue;
    }
    if (inClass) {
      if (ch === "]") inClass = false;
      continue;
    }
    if (ch === "[") inClass = true;
  }
  if (inClass) return "has an unclosed character class [.";
  return null;
}

/** Bounded Go path.Match-style matcher for tool name coverage checks. */
export function matchToolPattern(pattern: string, name: string): boolean {
  if (validatePathMatchPattern(pattern) !== null) return false;
  const memo = new Map<string, boolean>();

  const walk = (pi: number, ni: number): boolean => {
    const key = `${pi}:${ni}`;
    const cached = memo.get(key);
    if (cached !== undefined) return cached;

    let result = false;
    if (pi === pattern.length) {
      result = ni === name.length;
    } else {
      const ch = pattern[pi];
      if (ch === "*") {
        result = walk(pi + 1, ni) || (ni < name.length && name[ni] !== "/" && walk(pi, ni + 1));
      } else if (ni < name.length && name[ni] !== "/") {
        if (ch === "?") {
          result = walk(pi + 1, ni + 1);
        } else if (ch === "[") {
          let end = pi + 1;
          let negate = false;
          if (pattern[end] === "^" || pattern[end] === "!") {
            negate = true;
            end += 1;
          }
          let matched = false;
          let closed = false;
          while (end < pattern.length) {
            if (pattern[end] === "]" && end > pi + (negate ? 2 : 1)) {
              closed = true;
              break;
            }
            let cursor = end;
            if (pattern[cursor] === "\\") cursor += 1;
            const start = pattern[cursor];
            if (!start) break;
            if (pattern[cursor + 1] === "-" && cursor + 1 < pattern.length - 1) {
              let hiCursor = cursor + 2;
              if (pattern[hiCursor] === "\\") hiCursor += 1;
              const finish = pattern[hiCursor];
              if (finish && name[ni] >= start && name[ni] <= finish) matched = true;
              end = hiCursor + 1;
            } else {
              if (name[ni] === start) matched = true;
              end = cursor + 1;
            }
          }
          if (closed) {
            if (negate) matched = !matched;
            result = matched && walk(end + 1, ni + 1);
          } else {
            result = name[ni] === "[";
          }
        } else if (ch === "\\") {
          const next = pattern[pi + 1];
          result = next === name[ni] && walk(pi + 2, ni + 1);
        } else {
          result = ch === name[ni] && walk(pi + 1, ni + 1);
        }
      }
    }
    memo.set(key, result);
    return result;
  };

  return walk(0, 0);
}

function parsePredicate(raw: unknown, ruleNeedle: string, ruleName: string): Predicate {
  if (!isPlainObject(raw)) {
    throw new SpecError(
      `Rule "${ruleName}" when must be an object with arg and one predicate.`,
      ruleNeedle,
    );
  }
  const allowed = new Set([
    "arg",
    "equals",
    "notEquals",
    "matchesRegex",
    "notMatchesRegex",
    "notReadOnlySql",
  ]);
  for (const field of Object.keys(raw)) {
    if (!allowed.has(field)) {
      throw new SpecError(
        `Rule "${ruleName}" when has unknown field "${field}". Allowed: arg, equals, notEquals, matchesRegex, notMatchesRegex, notReadOnlySql.`,
        ruleNeedle,
      );
    }
  }
  const arg = requireNonEmptyString(raw.arg, `Rule "${ruleName}" when.arg`, ruleNeedle, 100);
  const predicates = [
    "equals",
    "notEquals",
    "matchesRegex",
    "notMatchesRegex",
    "notReadOnlySql",
  ].filter((key) => raw[key] !== undefined);
  if (predicates.length !== 1) {
    throw new SpecError(
      `Rule "${ruleName}" when needs exactly one predicate: equals, notEquals, matchesRegex, notMatchesRegex, or notReadOnlySql: true. Found ${predicates.length}.`,
      ruleNeedle,
    );
  }
  const predicate = predicates[0];
  if (predicate === "notReadOnlySql") {
    if (raw.notReadOnlySql !== true) {
      throw new SpecError(
        `Rule "${ruleName}" when.notReadOnlySql must be the boolean true. Missing or nonstring SQL arguments match negative predicates and route to the gate.`,
        ruleNeedle,
      );
    }
    return { arg, notReadOnlySql: true };
  }
  const value = raw[predicate];
  if (typeof value !== "string" || value.length === 0) {
    throw new SpecError(
      `Rule "${ruleName}" when.${predicate} must be a non-empty string.`,
      ruleNeedle,
    );
  }
  if (predicate === "matchesRegex" || predicate === "notMatchesRegex") {
    if (value.length > 512) {
      throw new SpecError(
        `Rule "${ruleName}" when.${predicate} is longer than 512 characters.`,
        ruleNeedle,
      );
    }
    try {
      new RegExp(value);
    } catch (error) {
      throw new SpecError(
        `Rule "${ruleName}" when.${predicate} is not a valid regular expression: ${error instanceof Error ? error.message : "invalid pattern"}.`,
        ruleNeedle,
      );
    }
  }
  if (predicate === "equals") return { arg, equals: value };
  if (predicate === "notEquals") return { arg, notEquals: value };
  if (predicate === "matchesRegex") return { arg, matchesRegex: value };
  return { arg, notMatchesRegex: value };
}

function parseRule(raw: unknown, index: number, seenNames: Set<string>): PolicyRule {
  const fallbackNeedle = `"rules"`;
  if (!isPlainObject(raw)) {
    throw new SpecError(
      `Rule ${index + 1} must be an object with name, tools, and scene.`,
      fallbackNeedle,
    );
  }
  const rawName = typeof raw.name === "string" ? raw.name : "";
  const name = rawName.trim();
  if (!name) {
    throw new SpecError(`Rule ${index + 1} needs a name.`, fallbackNeedle);
  }
  const localNeedle = rawName ? rawName : fallbackNeedle;
  if (!idPattern.test(name)) {
    throw new SpecError(
      `Rule name "${name}" must use 1–64 lowercase letters, digits, or hyphens, start with a letter, and end with a letter or digit (it becomes a GuardrailSpec check id).`,
      localNeedle,
    );
  }
  if (seenNames.has(name)) {
    throw new SpecError(`Duplicate rule name "${name}". Rule names must be unique.`, localNeedle);
  }
  seenNames.add(name);

  for (const field of Object.keys(raw)) {
    if (!["name", "tools", "scene", "reuseValidRun", "when"].includes(field)) {
      throw new SpecError(
        `Rule "${name}" has unknown field "${field}". Allowed: name, tools, scene, reuseValidRun, when.`,
        localNeedle,
      );
    }
  }

  if (!Array.isArray(raw.tools) || raw.tools.length === 0) {
    throw new SpecError(
      `Rule "${name}" needs a tools array with at least one tool pattern.`,
      localNeedle,
    );
  }
  if (raw.tools.length > 100) {
    throw new SpecError(
      `Rule "${name}" lists ${raw.tools.length} tool patterns; keep at most 100.`,
      localNeedle,
    );
  }
  const tools: string[] = [];
  for (const [toolIndex, pattern] of raw.tools.entries()) {
    if (typeof pattern !== "string" || !pattern) {
      throw new SpecError(
        `Rule "${name}" tool pattern ${toolIndex + 1} must be a non-empty string.`,
        localNeedle,
      );
    }
    if (pattern.length > 128) {
      throw new SpecError(
        `Rule "${name}" tool pattern "${pattern.slice(0, 32)}..." is longer than 128 characters.`,
        localNeedle,
      );
    }
    const issue = validatePathMatchPattern(pattern);
    if (issue) {
      throw new SpecError(
        `Rule "${name}" tool pattern "${pattern}" ${issue} Tool patterns use Go path.Match (*, ?, [class]).`,
        localNeedle,
      );
    }
    tools.push(pattern);
  }

  const scene = requireSceneId(raw.scene, `Rule "${name}" scene`, localNeedle);
  if (raw.reuseValidRun !== undefined && typeof raw.reuseValidRun !== "boolean") {
    throw new SpecError(`Rule "${name}" reuseValidRun must be true or false.`, localNeedle);
  }
  const rule: PolicyRule = { name, tools, scene };
  if (typeof raw.reuseValidRun === "boolean") rule.reuseValidRun = raw.reuseValidRun;
  if (raw.when !== undefined) rule.when = parsePredicate(raw.when, localNeedle, name);
  return rule;
}

function parseVerdicts(raw: unknown, label: string, needle: string): Verdict[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new SpecError(`${label} must be a non-empty subset of [PASS, BLOCKED, UNKNOWN].`, needle);
  }
  const verdicts: Verdict[] = [];
  for (const item of raw) {
    if (item !== "PASS" && item !== "BLOCKED" && item !== "UNKNOWN") {
      throw new SpecError(`${label} has "${String(item)}". Use PASS, BLOCKED, or UNKNOWN.`, needle);
    }
    if (verdicts.includes(item)) {
      throw new SpecError(`${label} repeats "${item}". List each verdict once.`, needle);
    }
    verdicts.push(item);
  }
  return verdicts;
}

function parseCustomCheck(
  raw: unknown,
  checkIndex: number,
  scene: string,
  seenCheckIds: Set<string>,
): GuardrailCheck {
  const sceneNeedle = `"${scene}"`;
  if (!isPlainObject(raw)) {
    throw new SpecError(`Scene "${scene}" check ${checkIndex + 1} must be an object.`, sceneNeedle);
  }
  for (const field of Object.keys(raw)) {
    if (
      ![
        "id",
        "displayName",
        "description",
        "instructions",
        "criteria",
        "evidenceRequirements",
      ].includes(field)
    ) {
      throw new SpecError(
        `Scene "${scene}" check ${checkIndex + 1} has unknown field "${field}". GuardrailSpec rejects unknown fields.`,
        sceneNeedle,
      );
    }
  }
  const id = typeof raw.id === "string" ? raw.id : "";
  if (!specIdPattern.test(id) || id.length > 127) {
    throw new SpecError(
      `Scene "${scene}" check id "${id}" must use lowercase letters, digits, or hyphens, start with a letter, and end with a letter or digit (max 127 characters).`,
      sceneNeedle,
    );
  }
  if (seenCheckIds.has(id)) {
    throw new SpecError(`Scene "${scene}" has duplicate check id "${id}".`, sceneNeedle);
  }
  seenCheckIds.add(id);

  const displayName = requireNonEmptyString(
    raw.displayName,
    `Scene "${scene}" check "${id}" displayName`,
    sceneNeedle,
    128,
  );
  const description = requireNonEmptyString(
    raw.description,
    `Scene "${scene}" check "${id}" description`,
    sceneNeedle,
    1024,
  );
  const instructions = requireNonEmptyString(
    raw.instructions,
    `Scene "${scene}" check "${id}" instructions`,
    sceneNeedle,
    8000,
  );
  if (!isPlainObject(raw.criteria)) {
    throw new SpecError(
      `Scene "${scene}" check "${id}" needs criteria with pass, block, and unknown.`,
      sceneNeedle,
    );
  }
  for (const key of Object.keys(raw.criteria)) {
    if (key !== "pass" && key !== "block" && key !== "unknown") {
      throw new SpecError(
        `Scene "${scene}" check "${id}" criteria has unknown field "${key}". Use pass, block, and unknown.`,
        sceneNeedle,
      );
    }
  }
  const criteria = {
    pass: requireNonEmptyString(
      raw.criteria.pass,
      `Scene "${scene}" check "${id}" criteria.pass`,
      sceneNeedle,
      2048,
    ),
    block: requireNonEmptyString(
      raw.criteria.block,
      `Scene "${scene}" check "${id}" criteria.block`,
      sceneNeedle,
      2048,
    ),
    unknown: requireNonEmptyString(
      raw.criteria.unknown,
      `Scene "${scene}" check "${id}" criteria.unknown`,
      sceneNeedle,
      2048,
    ),
  };

  if (
    !Array.isArray(raw.evidenceRequirements) ||
    raw.evidenceRequirements.length < 1 ||
    raw.evidenceRequirements.length > MAX_EVIDENCE_PER_CHECK
  ) {
    throw new SpecError(
      `Scene "${scene}" check "${id}" needs 1–${MAX_EVIDENCE_PER_CHECK} evidenceRequirements.`,
      sceneNeedle,
    );
  }
  const seenEvidence = new Set<string>();
  const evidenceRequirements = raw.evidenceRequirements.map((rawReq, reqIndex) => {
    if (!isPlainObject(rawReq)) {
      throw new SpecError(
        `Scene "${scene}" check "${id}" evidence requirement ${reqIndex + 1} must be an object.`,
        sceneNeedle,
      );
    }
    for (const field of Object.keys(rawReq)) {
      if (!["id", "description", "appliesToVerdicts"].includes(field)) {
        throw new SpecError(
          `Scene "${scene}" check "${id}" evidence requirement has unknown field "${field}". Allowed: id, description, appliesToVerdicts.`,
          sceneNeedle,
        );
      }
    }
    const reqId = typeof rawReq.id === "string" ? rawReq.id : "";
    if (!specIdPattern.test(reqId) || reqId.length > 127) {
      throw new SpecError(
        `Scene "${scene}" check "${id}" evidence id "${reqId}" must use lowercase letters, digits, or hyphens.`,
        sceneNeedle,
      );
    }
    if (seenEvidence.has(reqId)) {
      throw new SpecError(
        `Scene "${scene}" check "${id}" has duplicate evidence id "${reqId}".`,
        sceneNeedle,
      );
    }
    seenEvidence.add(reqId);
    return {
      id: reqId,
      description: requireNonEmptyString(
        rawReq.description,
        `Scene "${scene}" check "${id}" evidence "${reqId}" description`,
        sceneNeedle,
        1024,
      ),
      appliesToVerdicts: parseVerdicts(
        rawReq.appliesToVerdicts,
        `Scene "${scene}" check "${id}" evidence "${reqId}" appliesToVerdicts`,
        sceneNeedle,
      ),
    };
  });

  return { id, displayName, description, instructions, criteria, evidenceRequirements };
}

function parseSceneOverride(raw: unknown, scene: string): SceneOverride {
  const needle = `"${scene}"`;
  if (!isPlainObject(raw)) {
    throw new SpecError(`Scene "${scene}" config must be an object.`, needle);
  }
  for (const field of Object.keys(raw)) {
    if (!["validForSeconds", "description", "instructions", "checks"].includes(field)) {
      throw new SpecError(
        `Scene "${scene}" has unknown field "${field}". Allowed: validForSeconds, description, instructions, checks.`,
        needle,
      );
    }
  }
  const override: SceneOverride = {};
  if (raw.validForSeconds !== undefined) {
    if (
      typeof raw.validForSeconds !== "number" ||
      !Number.isInteger(raw.validForSeconds) ||
      raw.validForSeconds < 1 ||
      raw.validForSeconds > 9_007_199_254_740_991
    ) {
      throw new SpecError(
        `Scene "${scene}" validForSeconds must be an unquoted positive base-10 integer from 1 to 9007199254740991.`,
        needle,
      );
    }
    override.validForSeconds = raw.validForSeconds;
  }
  if (raw.description !== undefined) {
    override.description = requireNonEmptyString(
      raw.description,
      `Scene "${scene}" description`,
      needle,
      1024,
    );
  }
  if (raw.instructions !== undefined) {
    override.instructions = requireNonEmptyString(
      raw.instructions,
      `Scene "${scene}" instructions`,
      needle,
      8000,
    );
  }
  if (raw.checks !== undefined) {
    if (
      !Array.isArray(raw.checks) ||
      raw.checks.length < 1 ||
      raw.checks.length > MAX_CHECKS_PER_SPEC
    ) {
      throw new SpecError(
        `Scene "${scene}" checks must be an array of 1–${MAX_CHECKS_PER_SPEC} checks.`,
        needle,
      );
    }
    const seenIds = new Set<string>();
    override.checks = raw.checks.map((check, index) =>
      parseCustomCheck(check, index, scene, seenIds),
    );
  }
  return override;
}

function parseObservedTools(raw: unknown): ObservedTool[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) {
    throw new SpecError(
      '"observedTools" must be an array of tool names or { "name": ..., "annotations": { "destructiveHint": true } } objects.',
      '"observedTools"',
    );
  }
  if (raw.length > 500) {
    throw new SpecError(
      `"observedTools" lists ${raw.length} tools; keep it at 500 or fewer.`,
      '"observedTools"',
    );
  }
  const tools: ObservedTool[] = [];
  for (const [index, entry] of raw.entries()) {
    if (typeof entry === "string") {
      const name = requireNonEmptyString(entry, `observedTools[${index}]`, '"observedTools"', 128);
      tools.push({ name, destructiveHint: false });
      continue;
    }
    if (!isPlainObject(entry)) {
      throw new SpecError(
        `observedTools[${index}] must be a tool name string or an object with name and optional annotations.`,
        '"observedTools"',
      );
    }
    for (const field of Object.keys(entry)) {
      if (field !== "name" && field !== "annotations") {
        throw new SpecError(
          `observedTools[${index}] has unknown field "${field}". Allowed: name, annotations.`,
          '"observedTools"',
        );
      }
    }
    const name = requireNonEmptyString(
      entry.name,
      `observedTools[${index}].name`,
      '"observedTools"',
      128,
    );
    let destructiveHint = false;
    if (entry.annotations !== undefined) {
      if (!isPlainObject(entry.annotations)) {
        throw new SpecError(
          `observedTools[${index}].annotations must be an object such as { "destructiveHint": true }.`,
          '"observedTools"',
        );
      }
      for (const field of Object.keys(entry.annotations)) {
        if (field !== "destructiveHint") {
          throw new SpecError(
            `observedTools[${index}].annotations has unknown field "${field}". Allowed: destructiveHint.`,
            '"observedTools"',
          );
        }
      }
      if (
        entry.annotations.destructiveHint !== undefined &&
        typeof entry.annotations.destructiveHint !== "boolean"
      ) {
        throw new SpecError(
          `observedTools[${index}].annotations.destructiveHint must be true or false.`,
          '"observedTools"',
        );
      }
      destructiveHint = entry.annotations.destructiveHint === true;
    }
    tools.push({ name, destructiveHint });
  }
  return tools;
}

/** Parse and validate a deny-by-default policy spec. Throws SpecError on invalid input. */
export function parsePolicySpec(raw: unknown): ParsedPolicySpec {
  if (!isPlainObject(raw)) {
    throw new SpecError("The policy spec must be a JSON object.", undefined);
  }
  const allowedTop = new Set([
    "version",
    "server",
    "defaultAction",
    "destructiveHintPolicy",
    "rules",
    "scenes",
    "observedTools",
  ]);
  for (const field of Object.keys(raw)) {
    if (!allowedTop.has(field)) {
      throw new SpecError(
        `Unknown top-level field "${field}". Allowed: version, server, defaultAction, destructiveHintPolicy, rules, scenes, observedTools.`,
      );
    }
  }

  if (raw.version !== undefined && raw.version !== 1) {
    throw new SpecError(
      '"version" must be the number 1 (the only supported proxy policy version).',
      '"version"',
    );
  }

  let server: string | undefined;
  if (raw.server !== undefined) {
    const value = requireNonEmptyString(raw.server, '"server"', '"server"', 512);
    if (!/^https?:\/\/\S+$/i.test(value)) {
      throw new SpecError('"server" must start with http:// or https://.', '"server"');
    }
    server = value;
  }

  if (raw.defaultAction !== undefined && raw.defaultAction !== "deny") {
    throw new SpecError(
      `"defaultAction" is ${JSON.stringify(raw.defaultAction)}. This generator always emits defaultAction: deny; remove it or set "deny" so unmatched tools fail closed.`,
      '"defaultAction"',
    );
  }

  let destructiveHintPolicy: DestructiveHintPolicy | undefined;
  if (raw.destructiveHintPolicy !== undefined) {
    if (!isPlainObject(raw.destructiveHintPolicy)) {
      throw new SpecError(
        '"destructiveHintPolicy" must be an object with scene and/or reuseValidRun.',
        '"destructiveHintPolicy"',
      );
    }
    for (const field of Object.keys(raw.destructiveHintPolicy)) {
      if (field !== "scene" && field !== "reuseValidRun") {
        throw new SpecError(
          `"destructiveHintPolicy" has unknown field "${field}". Allowed: scene, reuseValidRun.`,
          '"destructiveHintPolicy"',
        );
      }
    }
    destructiveHintPolicy = {};
    if (raw.destructiveHintPolicy.scene !== undefined) {
      destructiveHintPolicy.scene = requireSceneId(
        raw.destructiveHintPolicy.scene,
        "destructiveHintPolicy.scene",
        '"destructiveHintPolicy"',
      );
    }
    if (
      raw.destructiveHintPolicy.reuseValidRun !== undefined &&
      typeof raw.destructiveHintPolicy.reuseValidRun !== "boolean"
    ) {
      throw new SpecError(
        '"destructiveHintPolicy.reuseValidRun" must be true or false.',
        '"destructiveHintPolicy"',
      );
    }
    if (typeof raw.destructiveHintPolicy.reuseValidRun === "boolean") {
      destructiveHintPolicy.reuseValidRun = raw.destructiveHintPolicy.reuseValidRun;
    }
  }

  const rules: PolicyRule[] = [];
  if (raw.rules !== undefined) {
    if (!Array.isArray(raw.rules)) {
      throw new SpecError('"rules" must be an array.', '"rules"');
    }
    if (raw.rules.length > MAX_RULES) {
      throw new SpecError(
        `"rules" lists ${raw.rules.length} rules; keep it at ${MAX_RULES} or fewer.`,
        '"rules"',
      );
    }
    const seenNames = new Set<string>();
    for (const [index, entry] of raw.rules.entries()) {
      rules.push(parseRule(entry, index, seenNames));
    }
  }

  const scenes: Record<string, SceneOverride> = {};
  if (raw.scenes !== undefined) {
    if (!isPlainObject(raw.scenes)) {
      throw new SpecError('"scenes" must be an object keyed by scene name.', '"scenes"');
    }
    for (const [scene, value] of Object.entries(raw.scenes)) {
      requireSceneId(scene, "Scene key", `"${scene}"`);
      scenes[scene] = parseSceneOverride(value, scene);
    }
  }

  const observedTools = parseObservedTools(raw.observedTools);

  return {
    version: 1,
    ...(server ? { server } : {}),
    defaultAction: "deny",
    ...(destructiveHintPolicy ? { destructiveHintPolicy } : {}),
    rules,
    scenes,
    observedTools,
  };
}

function yamlScalar(value: string): string {
  if (
    /^[A-Za-z0-9_][A-Za-z0-9_./-]*$/.test(value) &&
    !/^(true|false|null|yes|no|on|off|~)$/i.test(value)
  ) {
    return value;
  }
  return JSON.stringify(value);
}

function yamlInlineList(values: string[]): string {
  return `[${values.map(yamlScalar).join(", ")}]`;
}

function humanize(id: string): string {
  const text = id.replace(/-/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function predicateLines(when: Predicate, indent: string): string[] {
  const lines = [`${indent}when:`, `${indent}  arg: ${yamlScalar(when.arg)}`];
  if ("equals" in when) lines.push(`${indent}  equals: ${yamlScalar(when.equals)}`);
  else if ("notEquals" in when) lines.push(`${indent}  notEquals: ${yamlScalar(when.notEquals)}`);
  else if ("matchesRegex" in when) {
    lines.push(`${indent}  matchesRegex: ${yamlScalar(when.matchesRegex)}`);
  } else if ("notMatchesRegex" in when) {
    lines.push(`${indent}  notMatchesRegex: ${yamlScalar(when.notMatchesRegex)}`);
  } else {
    lines.push(`${indent}  notReadOnlySql: true`);
  }
  return lines;
}

/** Emit the mcp-proxy policy YAML with defaultAction: deny always present. */
export function renderPolicyYaml(spec: ParsedPolicySpec): string {
  const lines: string[] = [
    "# Generated by the OpenGuardrail Deny-by-Default Policy Generator (pravinbuilds.dev)",
    "# defaultAction: deny refuses MCP tools that match no rule instead of passing them through.",
    "version: 1",
    "defaultAction: deny",
  ];
  if (spec.server) lines.push(`server: ${yamlScalar(spec.server)}`);
  if (spec.destructiveHintPolicy) {
    lines.push("destructiveHintPolicy:");
    if (spec.destructiveHintPolicy.scene) {
      lines.push(`  scene: ${yamlScalar(spec.destructiveHintPolicy.scene)}`);
    }
    if (spec.destructiveHintPolicy.reuseValidRun !== undefined) {
      lines.push(`  reuseValidRun: ${spec.destructiveHintPolicy.reuseValidRun}`);
    }
  }
  if (spec.rules.length === 0) {
    lines.push("rules: []");
  } else {
    lines.push("rules:");
    for (const rule of spec.rules) {
      lines.push(`  - name: ${yamlScalar(rule.name)}`);
      lines.push(`    tools: ${yamlInlineList(rule.tools)}`);
      lines.push(`    scene: ${yamlScalar(rule.scene)}`);
      if (rule.reuseValidRun !== undefined) {
        lines.push(`    reuseValidRun: ${rule.reuseValidRun}`);
      }
      if (rule.when) lines.push(...predicateLines(rule.when, "    "));
    }
  }
  return `${lines.join("\n")}\n`;
}

function autoCheckForRule(rule: PolicyRule): GuardrailCheck {
  const toolList = rule.tools.map((tool) => `"${tool}"`).join(", ");
  return {
    id: rule.name,
    displayName: humanize(rule.name),
    description: `Evidence gate for the ${rule.name} rule covering tool patterns ${toolList}.`,
    instructions:
      "Inspect the exact tool call and current target state before execution. Collect actor identity, the exact tool name and arguments, and the current state of the affected resource. Report UNKNOWN when any of them cannot be verified.",
    criteria: {
      pass: `The actor is allowed to run ${toolList} on the observed target and the collected evidence matches the current system state.`,
      block: `The call targets a protected resource, exceeds the approved scope, or the evidence shows the operation is unsafe.`,
      unknown: `The target, its current state, or the actor's permission cannot be verified.`,
    },
    evidenceRequirements: [
      {
        id: `${rule.name}-evidence`,
        description:
          "Actor identity, exact tool name and arguments, target identity, and current state observed at evaluation time.",
        appliesToVerdicts: ["PASS", "BLOCKED", "UNKNOWN"],
      },
    ],
  };
}

function destructiveFallbackCheck(): GuardrailCheck {
  return {
    id: "destructive-tool-approval",
    displayName: "Destructive tool approval",
    description:
      "Evidence gate for tools whose MCP annotations declare destructiveHint: true and that match no explicit rule.",
    instructions:
      "Confirm that the destructive tool call is explicitly approved for this target and that the affected resource state was observed immediately before execution.",
    criteria: {
      pass: "The destructive call is approved for the exact target and the collected evidence matches the current system state.",
      block:
        "The destructive call targets a protected resource, is outside the approved scope, or the evidence shows it is unsafe.",
      unknown: "The target, approval, or current resource state cannot be verified.",
    },
    evidenceRequirements: [
      {
        id: "destructive-tool-evidence",
        description:
          "Tool name, exact arguments, approving actor, target identity, and current resource state observed at evaluation time.",
        appliesToVerdicts: ["PASS", "BLOCKED", "UNKNOWN"],
      },
    ],
  };
}

function yamlBlockString(lines: string[], indent: string, key: string, value: string): void {
  lines.push(`${indent}${key}: ${JSON.stringify(value)}`);
}

function renderGuardrailSpec(
  scene: string,
  override: SceneOverride | undefined,
  checks: GuardrailCheck[],
): { yaml: string; validForSeconds: number } {
  const validForSeconds = override?.validForSeconds ?? DEFAULT_VALID_FOR_SECONDS;
  const description =
    override?.description ??
    `Evidence gate for the ${scene} scene before guarded agent tool calls run.`;
  const instructions =
    override?.instructions ??
    "Inspect the request and the current target state, then submit current observations and evidence for every check before the guarded tool runs.";

  const lines: string[] = [
    "apiVersion: guardrail.open/v1alpha1",
    "kind: GuardrailSpec",
    "metadata:",
    `  name: ${yamlScalar(scene)}`,
    "spec:",
  ];
  yamlBlockString(lines, "  ", "description", description);
  yamlBlockString(lines, "  ", "instructions", instructions);
  lines.push(`  validForSeconds: ${validForSeconds}`);
  lines.push("  checks:");
  for (const check of checks) {
    lines.push(`    - id: ${yamlScalar(check.id)}`);
    lines.push(`      displayName: ${yamlScalar(check.displayName)}`);
    yamlBlockString(lines, "      ", "description", check.description);
    yamlBlockString(lines, "      ", "instructions", check.instructions);
    lines.push("      criteria:");
    yamlBlockString(lines, "        ", "pass", check.criteria.pass);
    yamlBlockString(lines, "        ", "block", check.criteria.block);
    yamlBlockString(lines, "        ", "unknown", check.criteria.unknown);
    lines.push("      evidenceRequirements:");
    for (const req of check.evidenceRequirements) {
      lines.push(`        - id: ${yamlScalar(req.id)}`);
      yamlBlockString(lines, "          ", "description", req.description);
      lines.push(`          appliesToVerdicts: [${req.appliesToVerdicts.join(", ")}]`);
    }
  }
  return { yaml: `${lines.join("\n")}\n`, validForSeconds };
}

function buildCoverage(spec: ParsedPolicySpec): {
  coverage: CoverageRow[];
  stats: PolicyStats;
  scenes: GeneratedSpec[];
  warnings: string[];
} {
  const warnings: string[] = [];
  const sceneNames = new Set<string>();
  for (const rule of spec.rules) sceneNames.add(rule.scene);
  if (spec.destructiveHintPolicy?.scene) sceneNames.add(spec.destructiveHintPolicy.scene);
  for (const scene of Object.keys(spec.scenes)) sceneNames.add(scene);
  const sortedScenes = [...sceneNames].sort();

  if (spec.rules.length === 0 && !spec.destructiveHintPolicy?.scene) {
    warnings.push(
      "No rules or destructiveHintPolicy.scene are defined: defaultAction: deny refuses every MCP tool until you add rules or a scene.",
    );
  }
  if (spec.destructiveHintPolicy && !spec.destructiveHintPolicy.scene) {
    warnings.push(
      "destructiveHintPolicy has no scene: destructive tools that match no explicit rule are denied outright, not gated.",
    );
  }
  for (const rule of spec.rules) {
    for (const pattern of rule.tools) {
      if (pattern.includes("/")) {
        warnings.push(
          `Rule "${rule.name}" pattern "${pattern}" contains "/", which Go path.Match treats as a path separator. Tool names rarely contain it.`,
        );
      }
    }
  }

  const checksByScene = new Map<string, GuardrailCheck[]>();
  for (const scene of sortedScenes) {
    const override = spec.scenes[scene];
    if (override?.checks) {
      checksByScene.set(scene, override.checks);
      continue;
    }
    const sceneRules = spec.rules.filter((rule) => rule.scene === scene);
    const checks = sceneRules.map(autoCheckForRule);
    if (spec.destructiveHintPolicy?.scene === scene) {
      checks.push(destructiveFallbackCheck());
    }
    if (checks.length === 0) {
      throw new SpecError(
        `Scene "${scene}" has no rules, no destructiveHintPolicy fallback, and no custom checks. Add a rule for it or define scenes.${scene}.checks.`,
        `"${scene}"`,
      );
    }
    if (checks.length > MAX_CHECKS_PER_SPEC) {
      throw new SpecError(
        `Scene "${scene}" needs ${checks.length} checks. A GuardrailSpec holds at most ${MAX_CHECKS_PER_SPEC}; split the scene.`,
        `"${scene}"`,
      );
    }
    checksByScene.set(scene, checks);
  }

  const scenes: GeneratedSpec[] = [];
  for (const scene of sortedScenes) {
    const checks = checksByScene.get(scene) ?? [];
    const { yaml, validForSeconds } = renderGuardrailSpec(scene, spec.scenes[scene], checks);
    const bytes = new TextEncoder().encode(yaml).length;
    if (bytes > MAX_GUARDRAIL_SPEC_BYTES) {
      throw new SpecError(
        `Scene "${scene}" GuardrailSpec is ${bytes.toLocaleString("en-US")} bytes; the file limit is ${MAX_GUARDRAIL_SPEC_BYTES.toLocaleString("en-US")} bytes.`,
        `"${scene}"`,
      );
    }
    scenes.push({
      scene,
      yaml,
      checkIds: checks.map((check) => check.id),
      validForSeconds,
    });
  }

  const coverage: CoverageRow[] = spec.observedTools.map((tool) => {
    const rule = spec.rules.find((candidate) =>
      candidate.tools.some((pattern) => matchToolPattern(pattern, tool.name)),
    );
    if (rule) {
      return {
        tool: tool.name,
        destructiveHint: tool.destructiveHint,
        status: "gated-rule",
        ruleName: rule.name,
        scene: rule.scene,
      };
    }
    if (tool.destructiveHint) {
      if (spec.destructiveHintPolicy?.scene) {
        return {
          tool: tool.name,
          destructiveHint: true,
          status: "gated-destructive-fallback",
          ruleName: null,
          scene: spec.destructiveHintPolicy.scene,
        };
      }
      return {
        tool: tool.name,
        destructiveHint: true,
        status: "denied-destructive",
        ruleName: null,
        scene: null,
      };
    }
    return {
      tool: tool.name,
      destructiveHint: false,
      status: "denied-by-default",
      ruleName: null,
      scene: null,
    };
  });

  const stats: PolicyStats = {
    ruleCount: spec.rules.length,
    sceneCount: scenes.length,
    observedCount: coverage.length,
    gatedByRuleCount: coverage.filter((row) => row.status === "gated-rule").length,
    gatedFallbackCount: coverage.filter((row) => row.status === "gated-destructive-fallback")
      .length,
    deniedDestructiveCount: coverage.filter((row) => row.status === "denied-destructive").length,
    deniedByDefaultCount: coverage.filter((row) => row.status === "denied-by-default").length,
    checkCount: scenes.reduce((sum, scene) => sum + scene.checkIds.length, 0),
  };

  return { coverage, stats, scenes, warnings };
}

function statusLabel(row: CoverageRow): string {
  if (row.status === "gated-rule") return `gated by rule (${row.ruleName})`;
  if (row.status === "gated-destructive-fallback") return "destructive fallback";
  if (row.status === "denied-destructive") return "denied (destructive)";
  return "denied by default";
}

function buildAuditText(
  spec: ParsedPolicySpec,
  scenes: GeneratedSpec[],
  coverage: CoverageRow[],
  stats: PolicyStats,
  warnings: string[],
): string {
  const lines: string[] = [];
  lines.push("OpenGuardrail deny-by-default policy audit");
  lines.push("defaultAction: deny (tools that match no rule are refused, not passed through)");
  lines.push(
    `Rules: ${stats.ruleCount} | Scenes: ${stats.sceneCount} | Checks: ${stats.checkCount} | Observed tools: ${stats.observedCount}`,
  );
  lines.push("");

  if (coverage.length === 0) {
    lines.push(
      "Observed tools: none provided. Add observedTools from an MCP tools/list call to audit coverage.",
    );
  } else {
    lines.push("Observed tools coverage (rules are checked in order; first match wins):");
    const toolWidth = Math.min(32, Math.max(10, ...coverage.map((row) => row.tool.length)));
    lines.push(`  ${"tool".padEnd(toolWidth)}  ${"status".padEnd(34)}  scene`);
    lines.push(`  ${"-".repeat(toolWidth)}  ${"-".repeat(34)}  -----`);
    for (const row of coverage) {
      const label = statusLabel(row);
      lines.push(
        `  ${row.tool.slice(0, toolWidth).padEnd(toolWidth)}  ${label.padEnd(34)}  ${row.scene ?? "-"}`,
      );
    }
    lines.push(
      `Summary: ${stats.gatedByRuleCount} gated by rule, ${stats.gatedFallbackCount} destructive fallback, ${stats.deniedDestructiveCount} denied (destructive), ${stats.deniedByDefaultCount} denied by default.`,
    );
    lines.push(
      "Rule `when` predicates are evaluated per call against arguments; this audit matches tool names and destructiveHint annotations only.",
    );
  }

  lines.push("");
  lines.push("Scene specs (guardrail.open/v1alpha1):");
  for (const scene of scenes) {
    lines.push(
      `  ${scene.scene.padEnd(24)} ${scene.checkIds.length} check${scene.checkIds.length === 1 ? "" : "s"} (${scene.checkIds.join(", ")}) | validForSeconds: ${scene.validForSeconds}`,
    );
  }
  lines.push("");
  lines.push("Apply:");
  const serverFlag = spec.server ? `--server ${spec.server}` : "--server http://127.0.0.1:8080";
  for (const scene of scenes) {
    lines.push(
      `  guardrailctl scene create ${serverFlag} --key ${scene.scene} --name '${humanize(scene.scene)}' --spec ./${scene.scene}.yaml`,
    );
  }
  lines.push(
    `  guardrailctl mcp --config ./guardrail-policy.yaml ${serverFlag} -- /absolute/path/to/your-mcp-server`,
  );
  lines.push("");
  lines.push(
    "Rules are evaluated in order and the first match wins. Re-publish the Scene after editing a GuardrailSpec so new Runs freeze the new Revision.",
  );
  if (warnings.length > 0) {
    lines.push("");
    lines.push("Warnings:");
    for (const warning of warnings) lines.push(`  - ${warning}`);
  }
  return lines.join("\n");
}

function buildSpecsText(scenes: GeneratedSpec[]): string {
  return scenes.map((scene) => `# ---- file: ${scene.scene}.yaml ----\n${scene.yaml}`).join("\n");
}

export function generateOpenGuardrailPolicy(raw: string): PolicyResult {
  if (!raw.trim()) {
    return {
      ok: false,
      error:
        'Paste a policy spec with "rules" (and optional scenes, destructiveHintPolicy, observedTools), or click Load Example.',
    };
  }
  if (raw.length > MAX_SPEC_CHARS) {
    return {
      ok: false,
      error: `The spec is ${raw.length.toLocaleString("en-US")} characters; keep it under ${MAX_SPEC_CHARS.toLocaleString("en-US")}.`,
    };
  }

  const parsed = parseJson(raw);
  if (!parsed.ok) return parsed;

  try {
    const spec = parsePolicySpec(parsed.value);
    const { coverage, stats, scenes, warnings } = buildCoverage(spec);
    const policyYaml = renderPolicyYaml(spec);
    const specsText = buildSpecsText(scenes);
    const auditText = buildAuditText(spec, scenes, coverage, stats, warnings);
    return {
      ok: true,
      policyYaml,
      specs: scenes,
      specsText,
      auditText,
      warnings,
      coverage,
      stats,
    };
  } catch (error) {
    if (error instanceof SpecError) {
      const location = locateNeedle(raw, error.needle);
      return {
        ok: false,
        error: error.message,
        ...(location ? { line: location.line, column: location.column } : {}),
      };
    }
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Could not generate this policy.",
    };
  }
}
