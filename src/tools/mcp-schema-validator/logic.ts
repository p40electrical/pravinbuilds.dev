export const MAX_INPUT_BYTES = 262_144;
export const MAX_SCHEMA_DEPTH = 40;
export const MAX_SCHEMA_NODES = 4000;
export const MAX_TOOLS = 50;
const MAX_FINDINGS = 300;
const MAX_DESCRIPTION_GAPS = 20;

export type Severity = "error" | "warning" | "suggestion";
export type Grade = "A" | "B" | "C" | "D" | "F" | "—";
export type ValidationMode =
  | "empty"
  | "tool"
  | "tools-list"
  | "schema"
  | "parse-error"
  | "rejected";

export interface Finding {
  severity: Severity;
  code: string;
  path: string;
  message: string;
  fix?: string;
  line?: number;
  column?: number;
}

export interface ToolSummary {
  name: string | null;
  valid: boolean;
  score: number;
  grade: Grade;
  inputSchemaValid: boolean;
  propertyCount: number;
  requiredCount: number;
  errors: number;
  warnings: number;
  suggestions: number;
  sampleArguments: Record<string, unknown>;
}

export interface ReportSummary {
  toolCount: number;
  score: number;
  grade: Grade;
  valid: boolean;
  errors: number;
  warnings: number;
  suggestions: number;
}

export interface ValidationReport {
  mode: ValidationMode;
  valid: boolean;
  summary: ReportSummary;
  tools: ToolSummary[];
  sampleArguments?: Record<string, unknown>;
  findings: Finding[];
  headline: string;
}

const JSON_TYPES = ["object", "array", "string", "number", "integer", "boolean", "null"] as const;

const KNOWN_FORMATS = new Set([
  "date-time",
  "date",
  "time",
  "duration",
  "email",
  "idn-email",
  "hostname",
  "idn-hostname",
  "ipv4",
  "ipv6",
  "uri",
  "uri-reference",
  "iri",
  "iri-reference",
  "uuid",
  "uri-template",
  "json-pointer",
  "relative-json-pointer",
  "regex",
]);

const KNOWN_KEYWORDS = new Set([
  "$schema",
  "$id",
  "$anchor",
  "$dynamicAnchor",
  "$ref",
  "$dynamicRef",
  "$defs",
  "$comment",
  "$vocabulary",
  "type",
  "enum",
  "const",
  "multipleOf",
  "maximum",
  "exclusiveMaximum",
  "minimum",
  "exclusiveMinimum",
  "maxLength",
  "minLength",
  "pattern",
  "maxItems",
  "minItems",
  "uniqueItems",
  "maxContains",
  "minContains",
  "maxProperties",
  "minProperties",
  "required",
  "dependentRequired",
  "properties",
  "patternProperties",
  "additionalProperties",
  "dependentSchemas",
  "propertyNames",
  "unevaluatedProperties",
  "unevaluatedItems",
  "prefixItems",
  "items",
  "contains",
  "allOf",
  "anyOf",
  "oneOf",
  "not",
  "if",
  "then",
  "else",
  "title",
  "description",
  "default",
  "deprecated",
  "readOnly",
  "writeOnly",
  "examples",
  "format",
  "contentEncoding",
  "contentMediaType",
  "contentSchema",
  "definitions",
  "dependencies",
  "additionalItems",
]);

const TOOL_FIELDS = [
  "name",
  "title",
  "description",
  "inputSchema",
  "outputSchema",
  "annotations",
  "_meta",
  "execution",
] as const;

const TOOL_FIELD_ALIASES: Record<string, string> = {
  input_schema: "inputSchema",
  output_schema: "outputSchema",
  tool_name: "name",
};

const TOOL_NAME_RE = /^[A-Za-z0-9_-]{1,64}$/;
const SNAKE_CASE_RE = /^[a-z0-9]+(?:_[a-z0-9]+)*$/;
const DESTRUCTIVE_RE =
  /\b(delete|remove|drop|destroy|purge|revoke|terminate|overwrite|reset|update|write|create|insert|post|send|execute|deploy|migrate|publish|cancel)\b/i;
const SIMPLE_KEY_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasOwn(value: Record<string, unknown>, key: string): boolean {
  return Object.hasOwn(value, key);
}

function isJsonType(value: unknown): value is (typeof JSON_TYPES)[number] {
  return typeof value === "string" && (JSON_TYPES as readonly string[]).includes(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function propPath(base: string, key: string): string {
  return SIMPLE_KEY_RE.test(key) ? `${base}.${key}` : `${base}[${JSON.stringify(key)}]`;
}

function indexPath(base: string, index: number): string {
  return `${base}[${index}]`;
}

function plural(count: number, singular: string): string {
  return `${count} ${singular}${count === 1 ? "" : "s"}`;
}

/** Deterministic UTF-8 byte length without relying on browser or Node globals. */
export function utf8ByteLength(value: string): number {
  let bytes = 0;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x80) {
      bytes += 1;
    } else if (code < 0x800) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < value.length) {
      const next = value.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i += 1;
      } else {
        bytes += 3;
      }
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

function locateJsonError(input: string, message: string): { line: number; column: number } {
  const lineCol = message.match(/line (\d+) column (\d+)/i);
  if (lineCol) {
    return { line: Number(lineCol[1]), column: Number(lineCol[2]) };
  }
  const posMatch = message.match(/position (\d+)/i);
  let pos = posMatch ? Number(posMatch[1]) : 0;
  if (!Number.isFinite(pos) || pos < 0) pos = 0;
  pos = Math.min(pos, input.length);
  let line = 1;
  let column = 1;
  for (let i = 0; i < pos; i += 1) {
    if (input[i] === "\n") {
      line += 1;
      column = 1;
    } else {
      column += 1;
    }
  }
  return { line, column };
}

function cleanParseMessage(message: string): string {
  return message
    .replace(/^JSON\.parse:\s*/i, "")
    .replace(/\s+in JSON.*$/i, "")
    .replace(/\s+at position \d+.*$/i, "")
    .replace(/\s+of the JSON data.*$/i, "")
    .trim()
    .slice(0, 180);
}

function gradeFor(score: number): Grade {
  if (score >= 90) return "A";
  if (score >= 80) return "B";
  if (score >= 65) return "C";
  if (score >= 50) return "D";
  return "F";
}

interface FindingStats {
  score: number;
  grade: Grade;
  errors: number;
  warnings: number;
  suggestions: number;
}

export function scoreFindings(findings: readonly Finding[]): FindingStats {
  let errors = 0;
  let warnings = 0;
  let suggestions = 0;
  for (const finding of findings) {
    if (finding.severity === "error") errors += 1;
    else if (finding.severity === "warning") warnings += 1;
    else suggestions += 1;
  }
  const score = Math.max(0, Math.min(100, 100 - errors * 15 - warnings * 6 - suggestions * 2));
  const rawGrade = gradeFor(score);
  const grade = errors > 0 && (rawGrade === "A" || rawGrade === "B") ? "C" : rawGrade;
  return { score, grade, errors, warnings, suggestions };
}

/** Resolve a local JSON Pointer fragment such as #/$defs/Filter against a root document. */
export function resolveJsonPointer(
  root: unknown,
  ref: string,
): { found: boolean; value?: unknown } {
  if (ref === "#") return { found: true, value: root };
  if (!ref.startsWith("#/")) return { found: false };
  const parts = ref
    .slice(2)
    .split("/")
    .map((part) => {
      let decoded = part;
      try {
        decoded = decodeURIComponent(part);
      } catch {
        // Keep the raw segment when percent-encoding is malformed.
      }
      return decoded.replace(/~1/g, "/").replace(/~0/g, "~");
    });
  let current: unknown = root;
  for (const part of parts) {
    if (Array.isArray(current)) {
      if (!/^(?:0|[1-9]\d*)$/.test(part)) return { found: false };
      const index = Number(part);
      if (index >= current.length) return { found: false };
      current = current[index];
    } else if (isPlainObject(current)) {
      if (!hasOwn(current, part)) return { found: false };
      current = current[part];
    } else {
      return { found: false };
    }
  }
  return { found: true, value: current };
}

function valueMatchesType(value: unknown, type: string): boolean {
  switch (type) {
    case "null":
      return value === null;
    case "boolean":
      return typeof value === "boolean";
    case "string":
      return typeof value === "string";
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "integer":
      return typeof value === "number" && Number.isInteger(value);
    case "array":
      return Array.isArray(value);
    case "object":
      return isPlainObject(value);
    default:
      return true;
  }
}

function sameJsonValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

function nearestKeyword(input: string): string | null {
  if (input.length > 40) return null;
  const lower = input.toLowerCase();
  let best: string | null = null;
  let bestDistance = 3;
  for (const keyword of KNOWN_KEYWORDS) {
    const distance = boundedEditDistance(lower, keyword.toLowerCase(), bestDistance);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = keyword;
    }
  }
  return best;
}

function nearestToolField(input: string): string | null {
  if (input.length > 40) return null;
  const lower = input.toLowerCase();
  let best: string | null = null;
  let bestDistance = 3;
  for (const field of TOOL_FIELDS) {
    const distance = boundedEditDistance(lower, field.toLowerCase(), bestDistance);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = field;
    }
  }
  return best;
}

function boundedEditDistance(a: string, b: string, limit: number): number {
  const n = a.length;
  const m = b.length;
  if (Math.abs(n - m) > limit) return limit + 1;
  const previous = new Array<number>(m + 1);
  const current = new Array<number>(m + 1);
  for (let j = 0; j <= m; j += 1) previous[j] = j;
  for (let i = 1; i <= n; i += 1) {
    current[0] = i;
    let rowMin = current[0];
    for (let j = 1; j <= m; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const deletion = (previous[j] ?? limit + 1) + 1;
      const insertion = (current[j - 1] ?? limit + 1) + 1;
      const substitution = (previous[j - 1] ?? limit + 1) + cost;
      const best = Math.min(deletion, insertion, substitution);
      current[j] = best;
      if (best < rowMin) rowMin = best;
    }
    if (rowMin > limit) return limit + 1;
    for (let j = 0; j <= m; j += 1) previous[j] = current[j] ?? limit + 1;
  }
  return previous[m] ?? limit + 1;
}

function hasNestedQuantifier(pattern: string): boolean {
  const groupHasQuantifier: boolean[] = [];
  let lastTokenWasQuantifier = false;
  for (let i = 0; i < pattern.length; i += 1) {
    const ch = pattern[i] ?? "";
    if (ch === "\\") {
      i += 1;
      lastTokenWasQuantifier = false;
      continue;
    }
    if (ch === "[") {
      i += 1;
      while (i < pattern.length && pattern[i] !== "]") {
        if (pattern[i] === "\\") i += 1;
        i += 1;
      }
      lastTokenWasQuantifier = false;
      continue;
    }
    if (ch === "(") {
      groupHasQuantifier.push(false);
      lastTokenWasQuantifier = false;
      continue;
    }
    if (ch === ")") {
      const inner = groupHasQuantifier.pop() ?? false;
      lastTokenWasQuantifier = inner;
      continue;
    }
    if (ch === "?" && i > 0 && pattern[i - 1] === "(") {
      lastTokenWasQuantifier = false;
      continue;
    }
    if (ch === "+" || ch === "*" || ch === "?" || ch === "{") {
      let quantifier = true;
      if (ch === "{") {
        const match = pattern.slice(i).match(/^\{\d+(?:,\d*)?\}/);
        if (!match) quantifier = false;
        else i += match[0].length - 1;
      }
      if (!quantifier) {
        lastTokenWasQuantifier = false;
        continue;
      }
      if (lastTokenWasQuantifier) return true;
      if (groupHasQuantifier.length > 0) {
        groupHasQuantifier[groupHasQuantifier.length - 1] = true;
      }
      lastTokenWasQuantifier = true;
      if (pattern[i + 1] === "?") i += 1;
      continue;
    }
    lastTokenWasQuantifier = false;
  }
  return false;
}

interface SchemaContext {
  findings: Finding[];
  rootSchema: unknown;
  legacyDraft: boolean;
  nodeCount: number;
  nodesExhausted: boolean;
  findingsTruncated: boolean;
  descriptionGaps: string[];
}

interface SchemaDocumentOptions {
  label: string;
  rootTypeCode: string;
  requireObjectType: boolean;
}

interface SchemaDocumentResult {
  findings: Finding[];
  propertyCount: number;
  requiredCount: number;
}

function addFinding(ctx: SchemaContext, finding: Finding): void {
  if (ctx.findings.length >= MAX_FINDINGS) {
    if (!ctx.findingsTruncated) {
      ctx.findingsTruncated = true;
      ctx.findings.push({
        severity: "warning",
        code: "findings-truncated",
        path: "$",
        message: `More than ${MAX_FINDINGS} findings were found, so later findings are omitted.`,
        fix: "Fix the reported errors first, then validate the schema again.",
      });
    }
    return;
  }
  ctx.findings.push(finding);
}

function detectLegacyDraft(schema: Record<string, unknown>): boolean {
  const raw = schema.$schema;
  if (typeof raw !== "string") return false;
  const lower = raw.toLowerCase();
  return (
    lower.includes("draft-07") ||
    lower.includes("draft-06") ||
    lower.includes("draft-04") ||
    lower.includes("draft-03")
  );
}

function validateSchemaDocument(
  schema: unknown,
  path: string,
  options: SchemaDocumentOptions,
): SchemaDocumentResult {
  const ctx: SchemaContext = {
    findings: [],
    rootSchema: schema,
    legacyDraft: false,
    nodeCount: 0,
    nodesExhausted: false,
    findingsTruncated: false,
    descriptionGaps: [],
  };

  if (!isPlainObject(schema)) {
    addFinding(ctx, {
      severity: "error",
      code: "schema-not-object",
      path,
      message: `${options.label} must be a JSON Schema object.`,
      fix: `Set ${options.label} to an object such as { "type": "object", "properties": {} }.`,
    });
    return { findings: ctx.findings, propertyCount: 0, requiredCount: 0 };
  }

  ctx.legacyDraft = detectLegacyDraft(schema);
  if (schema.$schema !== undefined) {
    if (typeof schema.$schema !== "string") {
      addFinding(ctx, {
        severity: "error",
        code: "$schema-type",
        path: `${path}.$schema`,
        message: '"$schema" must be a string URI.',
        fix: 'Use "https://json-schema.org/draft/2020-12/schema" or remove "$schema".',
      });
    } else if (schema.$schema.trim().length === 0) {
      addFinding(ctx, {
        severity: "warning",
        code: "$schema-empty",
        path: `${path}.$schema`,
        message: '"$schema" is empty, so validators fall back to their default draft.',
        fix: 'Use "https://json-schema.org/draft/2020-12/schema" for MCP tool schemas.',
      });
    } else if (
      !ctx.legacyDraft &&
      !/2020-12|2019-09/i.test(schema.$schema) &&
      !/draft\/(?:0[4-7]|0[46])|draft-0[4-7]/i.test(schema.$schema)
    ) {
      addFinding(ctx, {
        severity: "suggestion",
        code: "schema-draft-unrecognized",
        path: `${path}.$schema`,
        message: `Unrecognized "$schema" URI; validating with JSON Schema Draft 2020-12 rules.`,
        fix: 'Use "https://json-schema.org/draft/2020-12/schema".',
      });
    }
  }

  if (options.requireObjectType) {
    const declaredType = schema.type;
    const hasObjectType =
      declaredType === "object" || (Array.isArray(declaredType) && declaredType.includes("object"));
    if (!hasObjectType) {
      addFinding(ctx, {
        severity: "error",
        code: options.rootTypeCode,
        path: `${path}.type`,
        message:
          declaredType === undefined
            ? `${options.label} must declare "type": "object" so MCP clients can pass named arguments.`
            : `${options.label} must be an object schema; "type" is ${JSON.stringify(declaredType)}.`,
        fix: 'Add "type": "object" with a "properties" object at the top level of the schema.',
      });
    }
  }

  validateSchemaNode(schema, path, ctx, 0);

  for (let index = 0; index < ctx.descriptionGaps.length; index += 1) {
    const gapPath = ctx.descriptionGaps[index];
    if (gapPath === undefined) continue;
    if (index >= MAX_DESCRIPTION_GAPS) {
      const remaining = ctx.descriptionGaps.length - MAX_DESCRIPTION_GAPS;
      addFinding(ctx, {
        severity: "warning",
        code: "property-descriptions-missing",
        path,
        message: `${remaining} more propert${remaining === 1 ? "y lacks" : "ies lack"} a description.`,
        fix: "Describe every property so the model knows what value to pass.",
      });
      break;
    }
    addFinding(ctx, {
      severity: "warning",
      code: "property-description-missing",
      path: gapPath,
      message: "Property has no description, so the model has to guess what to pass.",
      fix: 'Add a short "description" explaining the expected value and format.',
    });
  }

  const properties = isPlainObject(schema.properties) ? schema.properties : {};
  const required = Array.isArray(schema.required)
    ? schema.required.filter((item): item is string => typeof item === "string")
    : [];

  return {
    findings: ctx.findings,
    propertyCount: Object.keys(properties).length,
    requiredCount: required.length,
  };
}

function validateSchemaNode(
  schema: unknown,
  path: string,
  ctx: SchemaContext,
  depth: number,
): void {
  if (ctx.nodesExhausted) return;
  if (depth > MAX_SCHEMA_DEPTH) {
    addFinding(ctx, {
      severity: "error",
      code: "schema-depth-exceeded",
      path,
      message: `Schema nesting exceeds the ${MAX_SCHEMA_DEPTH}-level limit.`,
      fix: "Flatten deeply nested objects or move reusable shapes into $defs.",
    });
    return;
  }
  ctx.nodeCount += 1;
  if (ctx.nodeCount > MAX_SCHEMA_NODES) {
    ctx.nodesExhausted = true;
    addFinding(ctx, {
      severity: "error",
      code: "schema-too-large",
      path,
      message: `Schema has more than ${MAX_SCHEMA_NODES} nodes; validation stopped early.`,
      fix: "Split reusable shapes into $defs or validate one tool at a time.",
    });
    return;
  }
  if (typeof schema === "boolean") return;
  if (!isPlainObject(schema)) {
    addFinding(ctx, {
      severity: "error",
      code: "schema-not-object",
      path,
      message: "Expected a JSON Schema object or boolean at this position.",
      fix: 'Replace this value with a schema object such as { "type": "string" }.',
    });
    return;
  }

  validateTypeKeyword(schema, path, ctx, depth);
  const declaredTypes = readDeclaredTypes(schema);
  validateEnumAndConst(schema, path, ctx, declaredTypes);
  validateConstraints(schema, path, ctx);
  validateObjectKeywords(schema, path, ctx, depth, declaredTypes);
  validateArrayKeywords(schema, path, ctx, depth, declaredTypes);
  validateCombinators(schema, path, ctx, depth);
  validateDefinitions(schema, path, ctx, depth);
  validateRef(schema, path, ctx);
  validateTypeKeywordMismatch(schema, path, ctx, declaredTypes);
  validateUnknownKeywords(schema, path, ctx);
  validateAgentGuidance(schema, path, ctx, declaredTypes);
}

function readDeclaredTypes(schema: Record<string, unknown>): string[] | null {
  const raw = schema.type;
  if (typeof raw === "string") return [raw];
  if (Array.isArray(raw)) {
    return raw.filter((item): item is string => typeof item === "string");
  }
  return null;
}

function validateTypeKeyword(
  schema: Record<string, unknown>,
  path: string,
  ctx: SchemaContext,
  depth: number,
): void {
  if (schema.type !== undefined) {
    const raw = schema.type;
    if (typeof raw === "string") {
      if (!isJsonType(raw)) {
        addFinding(ctx, {
          severity: "error",
          code: "type-invalid",
          path: `${path}.type`,
          message: `"${raw}" is not a JSON Schema primitive type.`,
          fix: `Use one of: ${JSON_TYPES.join(", ")}.`,
        });
      }
    } else if (Array.isArray(raw)) {
      if (raw.length === 0) {
        addFinding(ctx, {
          severity: "error",
          code: "type-empty",
          path: `${path}.type`,
          message: '"type" array must contain at least one type.',
          fix: `Use a string or a non-empty array such as ["string", "null"].`,
        });
      } else {
        const seen = new Set<string>();
        for (const item of raw) {
          if (!isJsonType(item)) {
            addFinding(ctx, {
              severity: "error",
              code: "type-invalid",
              path: `${path}.type`,
              message: `${JSON.stringify(item)} is not a JSON Schema primitive type.`,
              fix: `Use only: ${JSON_TYPES.join(", ")}.`,
            });
            continue;
          }
          if (seen.has(item)) {
            addFinding(ctx, {
              severity: "error",
              code: "type-duplicate",
              path: `${path}.type`,
              message: `"type" lists "${item}" more than once.`,
              fix: "Remove duplicate entries from the type array.",
            });
          }
          seen.add(item);
        }
      }
    } else {
      addFinding(ctx, {
        severity: "error",
        code: "type-invalid",
        path: `${path}.type`,
        message: '"type" must be a string or an array of strings.',
        fix: 'Use e.g. "type": "string" or "type": ["string", "null"].',
      });
    }
  }

  if (schema.type === undefined && depth > 0) {
    const constrainedByValue =
      schema.$ref !== undefined ||
      hasOwn(schema, "const") ||
      schema.enum !== undefined ||
      schema.anyOf !== undefined ||
      schema.oneOf !== undefined ||
      schema.allOf !== undefined ||
      schema.not !== undefined ||
      schema.if !== undefined;
    if (!constrainedByValue) {
      const usesTypedKeywords = [
        "properties",
        "required",
        "items",
        "prefixItems",
        "pattern",
        "minimum",
        "maximum",
        "minLength",
        "maxLength",
        "format",
        "additionalProperties",
      ].some((key) => schema[key] !== undefined);
      addFinding(ctx, {
        severity: "warning",
        code: "type-missing",
        path,
        message: usesTypedKeywords
          ? 'Schema uses type-specific keywords but never declares "type", so the value type is unconstrained.'
          : 'Schema has no "type" or value constraint, so any JSON value is accepted.',
        fix: 'Add "type" (string, number, integer, boolean, array, object, or null).',
      });
    }
  }
}

function validateEnumAndConst(
  schema: Record<string, unknown>,
  path: string,
  ctx: SchemaContext,
  declaredTypes: string[] | null,
): void {
  if (schema.enum !== undefined) {
    if (!Array.isArray(schema.enum)) {
      addFinding(ctx, {
        severity: "error",
        code: "enum-type",
        path: `${path}.enum`,
        message: '"enum" must be an array of allowed values.',
        fix: 'List allowed values, e.g. "enum": ["open", "closed"].',
      });
    } else if (schema.enum.length === 0) {
      addFinding(ctx, {
        severity: "error",
        code: "enum-empty",
        path: `${path}.enum`,
        message: '"enum" is empty, so no value can ever validate.',
        fix: "Add at least one allowed value or remove the enum keyword.",
      });
    } else {
      const seen = new Set<string>();
      let typeMismatchReported = false;
      for (const item of schema.enum) {
        let key: string;
        try {
          key = JSON.stringify(item) ?? "undefined";
        } catch {
          key = String(item);
        }
        if (seen.has(key)) {
          addFinding(ctx, {
            severity: "warning",
            code: "enum-duplicate",
            path: `${path}.enum`,
            message: `Duplicate enum value ${key}; JSON Schema expects unique enum entries.`,
            fix: "Remove duplicate entries from the enum list.",
          });
        }
        seen.add(key);
        if (
          declaredTypes &&
          declaredTypes.length > 0 &&
          !typeMismatchReported &&
          !declaredTypes.some((type) => valueMatchesType(item, type))
        ) {
          typeMismatchReported = true;
          addFinding(ctx, {
            severity: "warning",
            code: "enum-type-mismatch",
            path: `${path}.enum`,
            message: `Enum value ${key} does not match the declared type "${declaredTypes.join(" | ")}".`,
            fix: "Align the enum values with the declared type so clients can build valid arguments.",
          });
        }
      }
    }
  }

  if (hasOwn(schema, "const") && declaredTypes && declaredTypes.length > 0) {
    if (!declaredTypes.some((type) => valueMatchesType(schema.const, type))) {
      addFinding(ctx, {
        severity: "warning",
        code: "const-type-mismatch",
        path: `${path}.const`,
        message: `"const" value does not match the declared type "${declaredTypes.join(" | ")}".`,
        fix: "Make const and type agree.",
      });
    }
  }

  if (hasOwn(schema, "default")) {
    const value = schema.default;
    let mismatch = false;
    if (declaredTypes && declaredTypes.length > 0) {
      mismatch = !declaredTypes.some((type) => valueMatchesType(value, type));
    }
    if (!mismatch && Array.isArray(schema.enum) && schema.enum.length > 0) {
      mismatch = !schema.enum.some((item) => sameJsonValue(item, value));
    }
    if (mismatch) {
      addFinding(ctx, {
        severity: "warning",
        code: "default-mismatch",
        path: `${path}.default`,
        message:
          '"default" does not match the schema\'s type or enum, so clients may generate invalid arguments.',
        fix: "Change default to a value that satisfies the schema, or remove it.",
      });
    }
  }

  if (schema.examples !== undefined && !Array.isArray(schema.examples)) {
    addFinding(ctx, {
      severity: "error",
      code: "examples-type",
      path: `${path}.examples`,
      message: '"examples" must be an array of example values.',
      fix: 'Wrap the example in an array: "examples": [ ... ].',
    });
  }
}

function validateConstraints(
  schema: Record<string, unknown>,
  path: string,
  ctx: SchemaContext,
): void {
  for (const key of [
    "minLength",
    "maxLength",
    "minItems",
    "maxItems",
    "minProperties",
    "maxProperties",
    "minContains",
    "maxContains",
  ] as const) {
    const value = schema[key];
    if (value === undefined) continue;
    if (!isNonNegativeInteger(value)) {
      addFinding(ctx, {
        severity: "error",
        code: "constraint-type",
        path: `${path}.${key}`,
        message: `"${key}" must be a non-negative integer.`,
        fix: `Set ${key} to an integer of 0 or more.`,
      });
    }
  }

  for (const key of ["minimum", "maximum"] as const) {
    const value = schema[key];
    if (value === undefined) continue;
    if (!isFiniteNumber(value)) {
      addFinding(ctx, {
        severity: "error",
        code: "constraint-type",
        path: `${path}.${key}`,
        message: `"${key}" must be a finite number.`,
        fix: `Set ${key} to a number, e.g. ${key}: 10.`,
      });
    }
  }

  for (const key of ["exclusiveMinimum", "exclusiveMaximum"] as const) {
    const value = schema[key];
    if (value === undefined) continue;
    if (typeof value === "boolean") {
      if (!ctx.legacyDraft) {
        addFinding(ctx, {
          severity: "warning",
          code: "legacy-exclusive-bound",
          path: `${path}.${key}`,
          message: `Boolean "${key}" is Draft-04 syntax; Draft 2020-12 expects the boundary as a number.`,
          fix: `Replace "${key}": ${value} with a numeric bound, e.g. "${key}": 0.`,
        });
      }
    } else if (!isFiniteNumber(value)) {
      addFinding(ctx, {
        severity: "error",
        code: "constraint-type",
        path: `${path}.${key}`,
        message: `"${key}" must be a finite number.`,
        fix: `Set ${key} to the numeric boundary.`,
      });
    }
  }

  if (schema.multipleOf !== undefined) {
    const value = schema.multipleOf;
    if (!isFiniteNumber(value) || value <= 0) {
      addFinding(ctx, {
        severity: "error",
        code: "constraint-type",
        path: `${path}.multipleOf`,
        message: '"multipleOf" must be a number greater than 0.',
        fix: 'Use a positive divisor such as "multipleOf": 5.',
      });
    }
  }

  const numericPairs: Array<[string, string]> = [
    ["minimum", "maximum"],
    ["exclusiveMinimum", "exclusiveMaximum"],
    ["minLength", "maxLength"],
    ["minItems", "maxItems"],
    ["minProperties", "maxProperties"],
    ["minContains", "maxContains"],
  ];
  for (const [minKey, maxKey] of numericPairs) {
    const min = schema[minKey];
    const max = schema[maxKey];
    if (isFiniteNumber(min) && isFiniteNumber(max) && min > max) {
      addFinding(ctx, {
        severity: "error",
        code: "constraint-range",
        path: `${path}.${minKey}`,
        message: `"${minKey}" (${min}) is greater than "${maxKey}" (${max}), so no value can validate.`,
        fix: `Set ${minKey} less than or equal to ${maxKey}.`,
      });
    }
  }

  if (schema.pattern !== undefined) {
    if (typeof schema.pattern !== "string") {
      addFinding(ctx, {
        severity: "error",
        code: "pattern-type",
        path: `${path}.pattern`,
        message: '"pattern" must be a regular expression string.',
        fix: 'Set pattern to an ECMA-262 regex string, e.g. "^[a-z]+$".',
      });
    } else {
      let compiled = true;
      try {
        new RegExp(schema.pattern);
      } catch (error) {
        compiled = false;
        const detail = error instanceof Error ? error.message : "invalid regular expression";
        addFinding(ctx, {
          severity: "error",
          code: "pattern-invalid",
          path: `${path}.pattern`,
          message: `"pattern" is not a valid ECMA-262 regular expression: ${detail}`,
          fix: "Fix the regex syntax; JSON Schema patterns are unanchored unless you add ^ and $.",
        });
      }
      if (compiled && hasNestedQuantifier(schema.pattern)) {
        addFinding(ctx, {
          severity: "warning",
          code: "pattern-redos-risk",
          path: `${path}.pattern`,
          message:
            "Pattern contains a nested quantifier that can backtrack catastrophically on long inputs.",
          fix: "Rewrite the pattern without nested repetitions such as (a+)+, e.g. use a bounded quantifier.",
        });
      }
    }
  }

  for (const key of ["deprecated", "readOnly", "writeOnly", "uniqueItems"] as const) {
    const value = schema[key];
    if (value !== undefined && typeof value !== "boolean") {
      addFinding(ctx, {
        severity: "error",
        code: "keyword-type",
        path: `${path}.${key}`,
        message: `"${key}" must be a boolean.`,
        fix: `Set "${key}": true or false.`,
      });
    }
  }

  for (const key of [
    "title",
    "description",
    "$comment",
    "$id",
    "$anchor",
    "$dynamicAnchor",
    "$dynamicRef",
  ] as const) {
    const value = schema[key];
    if (value !== undefined && typeof value !== "string") {
      addFinding(ctx, {
        severity: "error",
        code: "keyword-type",
        path: `${path}.${key}`,
        message: `"${key}" must be a string.`,
        fix: `Set "${key}" to a string value.`,
      });
    }
  }

  if (schema.format !== undefined) {
    if (typeof schema.format !== "string") {
      addFinding(ctx, {
        severity: "error",
        code: "format-type",
        path: `${path}.format`,
        message: '"format" must be a string.',
        fix: 'Use a format name such as "email", "uri", "uuid", or "date-time".',
      });
    } else if (schema.format.length > 0 && !KNOWN_FORMATS.has(schema.format)) {
      addFinding(ctx, {
        severity: "suggestion",
        code: "format-unknown",
        path: `${path}.format`,
        message: `"${schema.format}" is not a standard JSON Schema format; validators treat unknown formats as annotations.`,
        fix: `Use a standard format (${[...KNOWN_FORMATS].slice(0, 6).join(", ")}, ...) or keep the constraint in your handler.`,
      });
    }
  }
}

function validateObjectKeywords(
  schema: Record<string, unknown>,
  path: string,
  ctx: SchemaContext,
  depth: number,
  declaredTypes: string[] | null,
): void {
  const objectKeywordNames = [
    "properties",
    "required",
    "additionalProperties",
    "patternProperties",
    "minProperties",
    "maxProperties",
    "dependentRequired",
    "dependentSchemas",
    "propertyNames",
    "unevaluatedProperties",
  ];
  const usedObjectKeywords = objectKeywordNames.filter((key) => schema[key] !== undefined);
  if (
    declaredTypes &&
    declaredTypes.length > 0 &&
    !declaredTypes.includes("object") &&
    usedObjectKeywords.length > 0
  ) {
    addFinding(ctx, {
      severity: "warning",
      code: "object-keyword-mismatch",
      path,
      message: `Object keywords (${usedObjectKeywords.join(", ")}) are present but "type" is ${JSON.stringify(schema.type)}.`,
      fix: 'Change "type" to "object" or remove the object-only keywords.',
    });
  }

  let propertyNames: string[] | null = null;
  if (schema.properties !== undefined) {
    if (!isPlainObject(schema.properties)) {
      addFinding(ctx, {
        severity: "error",
        code: "properties-type",
        path: `${path}.properties`,
        message: '"properties" must be an object mapping property names to schemas.',
        fix: 'Write "properties": { "name": { "type": "string", "description": "..." } }.',
      });
    } else {
      const entries = Object.entries(schema.properties);
      propertyNames = entries.map(([key]) => key);
      for (const [key, child] of entries) {
        const childPath = propPath(`${path}.properties`, key);
        validateSchemaNode(child, childPath, ctx, depth + 1);
        if (isPlainObject(child)) {
          const description = child.description;
          if (typeof description !== "string" || description.trim().length === 0) {
            ctx.descriptionGaps.push(childPath);
          }
        } else if (typeof child === "boolean") {
          ctx.descriptionGaps.push(childPath);
        }
      }
    }
  }

  if (schema.required !== undefined) {
    if (!Array.isArray(schema.required)) {
      addFinding(ctx, {
        severity: "error",
        code: "required-type",
        path: `${path}.required`,
        message: '"required" must be an array of property names.',
        fix: 'Use "required": ["query", "limit"].',
      });
    } else {
      const seen = new Set<string>();
      for (const item of schema.required) {
        if (typeof item !== "string") {
          addFinding(ctx, {
            severity: "error",
            code: "required-item-type",
            path: `${path}.required`,
            message: `"required" entries must be strings; found ${JSON.stringify(item)}.`,
            fix: "List property names as strings inside required.",
          });
          continue;
        }
        if (seen.has(item)) {
          addFinding(ctx, {
            severity: "error",
            code: "required-duplicate",
            path: `${path}.required`,
            message: `"required" lists "${item}" more than once.`,
            fix: "Remove duplicate entries from required.",
          });
        }
        seen.add(item);
      }
      if (propertyNames) {
        const declared = new Set(propertyNames);
        for (const item of seen) {
          if (!declared.has(item)) {
            addFinding(ctx, {
              severity: "error",
              code: "required-missing-property",
              path: `${path}.required`,
              message: `"required" lists "${item}", but "${item}" is not declared in properties.`,
              fix: `Add a schema for "${item}" under properties or remove it from required.`,
            });
          }
        }
      } else if (schema.properties === undefined && seen.size > 0) {
        if (schema.additionalProperties === false) {
          addFinding(ctx, {
            severity: "error",
            code: "required-missing-property",
            path: `${path}.required`,
            message: `"required" lists ${[...seen].map((key) => `"${key}"`).join(", ")}, but no properties are declared and additionalProperties is false, so no object can validate.`,
            fix: "Declare every required key under properties or remove additionalProperties: false.",
          });
        } else {
          addFinding(ctx, {
            severity: "warning",
            code: "required-without-properties",
            path: `${path}.required`,
            message:
              '"required" is set without a "properties" object, so the model cannot see what shape each key needs.',
            fix: "Declare each required key under properties with a type and description.",
          });
        }
      }
    }
  }

  for (const key of ["additionalProperties", "unevaluatedProperties"] as const) {
    const value = schema[key];
    if (value === undefined || typeof value === "boolean") continue;
    if (isPlainObject(value)) {
      validateSchemaNode(value, `${path}.${key}`, ctx, depth + 1);
    } else {
      addFinding(ctx, {
        severity: "error",
        code: "schema-keyword-invalid",
        path: `${path}.${key}`,
        message: `"${key}" must be a boolean or a JSON Schema object.`,
        fix: `Set "${key}" to false or provide a schema for additional values.`,
      });
    }
  }

  if (schema.patternProperties !== undefined) {
    if (!isPlainObject(schema.patternProperties)) {
      addFinding(ctx, {
        severity: "error",
        code: "pattern-properties-type",
        path: `${path}.patternProperties`,
        message: '"patternProperties" must be an object mapping regex patterns to schemas.',
        fix: 'Use "patternProperties": { "^x-": { "type": "string" } }.',
      });
    } else {
      for (const [pattern, child] of Object.entries(schema.patternProperties)) {
        const childPath = propPath(`${path}.patternProperties`, pattern);
        try {
          new RegExp(pattern);
        } catch {
          addFinding(ctx, {
            severity: "error",
            code: "pattern-invalid",
            path: childPath,
            message: `patternProperties key "${pattern}" is not a valid ECMA-262 regular expression.`,
            fix: "Fix the regex key that matches property names.",
          });
        }
        validateSchemaNode(child, childPath, ctx, depth + 1);
      }
    }
  }

  if (schema.propertyNames !== undefined) {
    if (typeof schema.propertyNames === "boolean" || isPlainObject(schema.propertyNames)) {
      validateSchemaNode(schema.propertyNames, `${path}.propertyNames`, ctx, depth + 1);
    } else {
      addFinding(ctx, {
        severity: "error",
        code: "schema-keyword-invalid",
        path: `${path}.propertyNames`,
        message: '"propertyNames" must be a JSON Schema object or boolean.',
        fix: 'Set "propertyNames": { "pattern": "^[a-z_]+$" } to constrain keys.',
      });
    }
  }

  if (schema.dependentRequired !== undefined) {
    if (!isPlainObject(schema.dependentRequired)) {
      addFinding(ctx, {
        severity: "error",
        code: "dependent-required-type",
        path: `${path}.dependentRequired`,
        message:
          '"dependentRequired" must be an object mapping property names to arrays of strings.',
        fix: 'Use "dependentRequired": { "creditCard": ["billingAddress"] }.',
      });
    } else {
      for (const [key, value] of Object.entries(schema.dependentRequired)) {
        if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) {
          addFinding(ctx, {
            severity: "error",
            code: "dependent-required-type",
            path: propPath(`${path}.dependentRequired`, key),
            message: `dependentRequired.${key} must be an array of property names.`,
            fix: "List dependent property names as strings.",
          });
        }
      }
    }
  }

  if (schema.dependentSchemas !== undefined) {
    if (!isPlainObject(schema.dependentSchemas)) {
      addFinding(ctx, {
        severity: "error",
        code: "dependent-schemas-type",
        path: `${path}.dependentSchemas`,
        message: '"dependentSchemas" must be an object mapping property names to schemas.',
        fix: "Map each triggering property to a schema object.",
      });
    } else {
      for (const [key, child] of Object.entries(schema.dependentSchemas)) {
        validateSchemaNode(child, propPath(`${path}.dependentSchemas`, key), ctx, depth + 1);
      }
    }
  }

  if (schema.dependencies !== undefined) {
    if (!ctx.legacyDraft) {
      addFinding(ctx, {
        severity: "warning",
        code: "legacy-keyword",
        path: `${path}.dependencies`,
        message:
          '"dependencies" was split into "dependentRequired" and "dependentSchemas" in Draft 2019-09 and is not part of Draft 2020-12.',
        fix: 'Replace array entries with "dependentRequired" and schema entries with "dependentSchemas".',
      });
    }
    if (!isPlainObject(schema.dependencies)) {
      addFinding(ctx, {
        severity: "error",
        code: "dependencies-type",
        path: `${path}.dependencies`,
        message: '"dependencies" must be an object.',
        fix: "Use dependentRequired / dependentSchemas objects.",
      });
    } else {
      for (const [key, value] of Object.entries(schema.dependencies)) {
        const childPath = propPath(`${path}.dependencies`, key);
        if (Array.isArray(value)) {
          if (!value.every((item) => typeof item === "string")) {
            addFinding(ctx, {
              severity: "error",
              code: "dependencies-type",
              path: childPath,
              message: "String-list dependencies may only contain property names.",
              fix: "List property names as strings.",
            });
          }
        } else {
          validateSchemaNode(value, childPath, ctx, depth + 1);
        }
      }
    }
  }
}

function validateArrayKeywords(
  schema: Record<string, unknown>,
  path: string,
  ctx: SchemaContext,
  depth: number,
  declaredTypes: string[] | null,
): void {
  const arrayKeywordNames = [
    "items",
    "prefixItems",
    "minItems",
    "maxItems",
    "uniqueItems",
    "contains",
    "minContains",
    "maxContains",
    "unevaluatedItems",
  ];
  const usedArrayKeywords = arrayKeywordNames.filter((key) => schema[key] !== undefined);
  if (
    declaredTypes &&
    declaredTypes.length > 0 &&
    !declaredTypes.includes("array") &&
    usedArrayKeywords.length > 0
  ) {
    addFinding(ctx, {
      severity: "warning",
      code: "array-keyword-mismatch",
      path,
      message: `Array keywords (${usedArrayKeywords.join(", ")}) are present but "type" is ${JSON.stringify(schema.type)}.`,
      fix: 'Change "type" to "array" or remove the array-only keywords.',
    });
  }

  if (schema.prefixItems !== undefined) {
    if (!Array.isArray(schema.prefixItems)) {
      addFinding(ctx, {
        severity: "error",
        code: "prefix-items-type",
        path: `${path}.prefixItems`,
        message: '"prefixItems" must be an array of schemas.',
        fix: 'Use "prefixItems": [{ "type": "number" }, { "type": "string" }].',
      });
    } else if (schema.prefixItems.length === 0) {
      addFinding(ctx, {
        severity: "error",
        code: "prefix-items-empty",
        path: `${path}.prefixItems`,
        message: '"prefixItems" must contain at least one schema.',
        fix: "Remove prefixItems or add positional schemas.",
      });
    } else {
      schema.prefixItems.forEach((child, index) => {
        validateSchemaNode(child, indexPath(`${path}.prefixItems`, index), ctx, depth + 1);
      });
    }
  }

  if (schema.items !== undefined) {
    if (Array.isArray(schema.items)) {
      if (ctx.legacyDraft) {
        schema.items.forEach((child, index) => {
          validateSchemaNode(child, indexPath(`${path}.items`, index), ctx, depth + 1);
        });
      } else {
        addFinding(ctx, {
          severity: "error",
          code: "items-array-legacy",
          path: `${path}.items`,
          message:
            'Array-valued "items" is Draft-07 tuple syntax; JSON Schema Draft 2020-12 expects a single schema or boolean.',
          fix: 'Move positional schemas to "prefixItems" and use "items" only for trailing elements.',
        });
      }
    } else if (typeof schema.items === "boolean" || isPlainObject(schema.items)) {
      validateSchemaNode(schema.items, `${path}.items`, ctx, depth + 1);
    } else {
      addFinding(ctx, {
        severity: "error",
        code: "items-invalid",
        path: `${path}.items`,
        message: '"items" must be a JSON Schema object, boolean, or a legacy tuple array.',
        fix: 'Set "items": { "type": "string" } to describe array elements.',
      });
    }
  }

  if (schema.additionalItems !== undefined) {
    if (!ctx.legacyDraft) {
      addFinding(ctx, {
        severity: "warning",
        code: "legacy-keyword",
        path: `${path}.additionalItems`,
        message:
          '"additionalItems" only applies to Draft-07 tuple arrays and is not part of Draft 2020-12.',
        fix: 'Use "prefixItems" with "items": false (or an item schema) instead.',
      });
    }
    if (typeof schema.additionalItems === "boolean" || isPlainObject(schema.additionalItems)) {
      validateSchemaNode(schema.additionalItems, `${path}.additionalItems`, ctx, depth + 1);
    }
  }

  if (schema.contains !== undefined) {
    if (typeof schema.contains === "boolean" || isPlainObject(schema.contains)) {
      validateSchemaNode(schema.contains, `${path}.contains`, ctx, depth + 1);
    } else {
      addFinding(ctx, {
        severity: "error",
        code: "schema-keyword-invalid",
        path: `${path}.contains`,
        message: '"contains" must be a JSON Schema object or boolean.',
        fix: 'Set "contains": { "type": "string" } to require a matching element.',
      });
    }
  }

  if (schema.unevaluatedItems !== undefined) {
    if (typeof schema.unevaluatedItems === "boolean" || isPlainObject(schema.unevaluatedItems)) {
      validateSchemaNode(schema.unevaluatedItems, `${path}.unevaluatedItems`, ctx, depth + 1);
    } else {
      addFinding(ctx, {
        severity: "error",
        code: "schema-keyword-invalid",
        path: `${path}.unevaluatedItems`,
        message: '"unevaluatedItems" must be a boolean or JSON Schema object.',
        fix: 'Set "unevaluatedItems": false to close tuple schemas.',
      });
    }
  }
}

function validateCombinators(
  schema: Record<string, unknown>,
  path: string,
  ctx: SchemaContext,
  depth: number,
): void {
  for (const key of ["allOf", "anyOf", "oneOf"] as const) {
    const value = schema[key];
    if (value === undefined) continue;
    if (!Array.isArray(value) || value.length === 0) {
      addFinding(ctx, {
        severity: "error",
        code: `${key}-invalid`,
        path: `${path}.${key}`,
        message: `"${key}" must be a non-empty array of schemas.`,
        fix: `Provide "${key}": [ { "type": "..." }, ... ].`,
      });
      continue;
    }
    value.forEach((child, index) => {
      validateSchemaNode(child, indexPath(`${path}.${key}`, index), ctx, depth + 1);
    });
  }

  for (const key of ["not", "if", "then", "else", "contentSchema"] as const) {
    const value = schema[key];
    if (value === undefined) continue;
    if (typeof value === "boolean" || isPlainObject(value)) {
      validateSchemaNode(value, `${path}.${key}`, ctx, depth + 1);
    } else {
      addFinding(ctx, {
        severity: "error",
        code: "schema-keyword-invalid",
        path: `${path}.${key}`,
        message: `"${key}" must be a JSON Schema object or boolean.`,
        fix: `Replace "${key}" with a schema object.`,
      });
    }
  }

  if ((schema.then !== undefined || schema.else !== undefined) && schema.if === undefined) {
    addFinding(ctx, {
      severity: "warning",
      code: "then-without-if",
      path,
      message: '"then" or "else" is present without "if", so conditional validation never runs.',
      fix: 'Add an "if" schema or remove the orphaned "then"/"else" keywords.',
    });
  }
}

function validateDefinitions(
  schema: Record<string, unknown>,
  path: string,
  ctx: SchemaContext,
  depth: number,
): void {
  for (const key of ["$defs", "definitions"] as const) {
    const value = schema[key];
    if (value === undefined) continue;
    if (!isPlainObject(value)) {
      addFinding(ctx, {
        severity: "error",
        code: `${key}-type`,
        path: `${path}.${key}`,
        message: `"${key}" must be an object mapping names to schemas.`,
        fix: `Define reusable schemas under "${key}": { "Name": { ... } }.`,
      });
      continue;
    }
    for (const [name, child] of Object.entries(value)) {
      validateSchemaNode(child, propPath(`${path}.${key}`, name), ctx, depth + 1);
    }
    if (key === "definitions" && !ctx.legacyDraft) {
      addFinding(ctx, {
        severity: "warning",
        code: "legacy-keyword",
        path: `${path}.definitions`,
        message:
          '"definitions" is Draft-07 naming; JSON Schema Draft 2020-12 uses "$defs" (older validators still accept definitions).',
        fix: 'Rename "definitions" to "$defs" and update $ref pointers to "#/$defs/...".',
      });
    }
  }
}

function validateRef(schema: Record<string, unknown>, path: string, ctx: SchemaContext): void {
  if (schema.$ref === undefined) return;
  const ref = schema.$ref;
  if (typeof ref !== "string" || ref.trim().length === 0) {
    addFinding(ctx, {
      severity: "error",
      code: "ref-type",
      path: `${path}.$ref`,
      message: '"$ref" must be a non-empty string.',
      fix: 'Point to a local definition such as "#/$defs/Filter".',
    });
    return;
  }
  if (ref.startsWith("#")) {
    const resolved = resolveJsonPointer(ctx.rootSchema, ref);
    if (!resolved.found) {
      addFinding(ctx, {
        severity: "error",
        code: "ref-unresolved",
        path: `${path}.$ref`,
        message: `Cannot resolve local $ref "${ref}" inside this schema document.`,
        fix: "Add the missing $defs entry or correct the JSON Pointer spelling.",
      });
    }
  } else {
    addFinding(ctx, {
      severity: "warning",
      code: "ref-remote",
      path: `${path}.$ref`,
      message: `"$ref" points outside this schema (${ref}), so offline MCP clients may not resolve it.`,
      fix: "Bundle referenced schemas into $defs so the tool definition is self-contained.",
    });
  }
  if (ctx.legacyDraft) {
    const siblingKeywords = [
      "type",
      "properties",
      "required",
      "items",
      "enum",
      "minimum",
      "maximum",
      "minLength",
      "maxLength",
      "pattern",
      "additionalProperties",
      "allOf",
      "anyOf",
      "oneOf",
    ].filter((key) => schema[key] !== undefined);
    if (siblingKeywords.length > 0) {
      addFinding(ctx, {
        severity: "warning",
        code: "ref-siblings-ignored",
        path: `${path}.$ref`,
        message: `Draft-07 ignores keywords next to "$ref" (${siblingKeywords.join(", ")}), so these constraints never run.`,
        fix: "Use Draft 2020-12 or move the sibling constraints into the referenced schema or an allOf wrapper.",
      });
    }
  }
}

function validateUnknownKeywords(
  schema: Record<string, unknown>,
  path: string,
  ctx: SchemaContext,
): void {
  for (const key of Object.keys(schema)) {
    if (KNOWN_KEYWORDS.has(key) || key.startsWith("x-") || key.startsWith("X-")) continue;
    if (ctx.findings.length >= MAX_FINDINGS) return;
    const suggestion = nearestKeyword(key);
    addFinding(ctx, {
      severity: "warning",
      code: "unknown-keyword",
      path: propPath(path, key),
      message: suggestion
        ? `"${key}" is not a JSON Schema 2020-12 keyword. Did you mean "${suggestion}"?`
        : `"${key}" is not a recognized JSON Schema 2020-12 keyword and validators will ignore it.`,
      fix: suggestion
        ? `Rename "${key}" to "${suggestion}".`
        : "Remove it or move custom metadata under a namespaced key such as x-owner.",
    });
  }
}

function validateTypeKeywordMismatch(
  schema: Record<string, unknown>,
  path: string,
  ctx: SchemaContext,
  declaredTypes: string[] | null,
): void {
  if (!declaredTypes || declaredTypes.length === 0) return;
  const groups: Array<{ label: string; types: string[]; keywords: string[] }> = [
    {
      label: "String",
      types: ["string"],
      keywords: [
        "minLength",
        "maxLength",
        "pattern",
        "format",
        "contentEncoding",
        "contentMediaType",
      ],
    },
    {
      label: "Numeric",
      types: ["number", "integer"],
      keywords: ["minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "multipleOf"],
    },
  ];
  for (const group of groups) {
    if (declaredTypes.some((type) => group.types.includes(type))) continue;
    const used = group.keywords.filter((key) => schema[key] !== undefined);
    if (used.length === 0) continue;
    addFinding(ctx, {
      severity: "warning",
      code: "type-keyword-mismatch",
      path,
      message: `${group.label} keywords (${used.join(", ")}) are present but "type" is ${JSON.stringify(schema.type)}.`,
      fix: `Change "type" to ${group.types.map((type) => `"${type}"`).join(" or ")} or remove the keywords.`,
    });
  }
}

function validateAgentGuidance(
  schema: Record<string, unknown>,
  path: string,
  ctx: SchemaContext,
  declaredTypes: string[] | null,
): void {
  const isObject = declaredTypes?.includes("object") === true || schema.properties !== undefined;
  const hasCombinatorOrRef =
    schema.$ref !== undefined ||
    schema.anyOf !== undefined ||
    schema.oneOf !== undefined ||
    schema.allOf !== undefined ||
    schema.not !== undefined ||
    schema.if !== undefined;

  if (isObject && !hasCombinatorOrRef) {
    if (
      schema.properties === undefined &&
      schema.additionalProperties === undefined &&
      schema.patternProperties === undefined
    ) {
      addFinding(ctx, {
        severity: "warning",
        code: "object-shape-missing",
        path,
        message:
          'Object schema declares no "properties" and no "additionalProperties" schema, so the model cannot tell which keys to send.',
        fix: 'Declare "properties" (with descriptions) and set "additionalProperties": false.',
      });
    } else if (
      schema.additionalProperties === undefined &&
      schema.patternProperties === undefined
    ) {
      addFinding(ctx, {
        severity: "warning",
        code: "additional-properties-open",
        path,
        message:
          '"additionalProperties" is not set, so unknown keys are accepted silently instead of rejected before your handler runs.',
        fix: 'Add "additionalProperties": false to reject unexpected arguments (required for strict tool schemas).',
      });
    }
  }

  const isArray = declaredTypes?.includes("array") === true;
  if (
    isArray &&
    schema.items === undefined &&
    schema.prefixItems === undefined &&
    schema.contains === undefined &&
    !hasCombinatorOrRef
  ) {
    addFinding(ctx, {
      severity: "warning",
      code: "array-items-missing",
      path,
      message: 'Array schema does not define "items", so the model has no element shape to follow.',
      fix: 'Add "items": { "type": "string", "description": "..." } to describe array elements.',
    });
  }
}

const FORMAT_SAMPLES: Record<string, string> = {
  "date-time": "2026-01-15T09:30:00Z",
  date: "2026-01-15",
  time: "09:30:00Z",
  duration: "P1D",
  email: "user@example.com",
  "idn-email": "user@example.com",
  hostname: "example.com",
  "idn-hostname": "example.com",
  ipv4: "192.0.2.1",
  ipv6: "2001:db8::1",
  uri: "https://example.com/resource",
  "uri-reference": "/resource/1",
  iri: "https://example.com/resource",
  "iri-reference": "/resource/1",
  uuid: "123e4567-e89b-42d3-a456-426614174000",
  "uri-template": "https://example.com/{id}",
  "json-pointer": "/items/0",
  "relative-json-pointer": "0/items",
  regex: "^[a-z]+$",
};

function nonNegativeIntOrUndefined(value: unknown): number | undefined {
  return isNonNegativeInteger(value) ? value : undefined;
}

function finiteOrUndefined(value: unknown): number | undefined {
  return isFiniteNumber(value) ? value : undefined;
}

/** Build a deterministic example arguments object from an MCP inputSchema. */
export function generateSampleArguments(schema: unknown): unknown {
  return buildSample(schema, schema, new Set<string>(), 0);
}

function buildSample(
  node: unknown,
  root: unknown,
  refStack: ReadonlySet<string>,
  depth: number,
): unknown {
  if (depth > 16) return null;
  if (typeof node === "boolean") return node ? {} : null;
  if (!isPlainObject(node)) return null;

  if (typeof node.$ref === "string" && node.$ref.startsWith("#") && !refStack.has(node.$ref)) {
    const resolved = resolveJsonPointer(root, node.$ref);
    if (resolved.found) {
      const nextStack = new Set(refStack);
      nextStack.add(node.$ref);
      return buildSample(resolved.value, root, nextStack, depth + 1);
    }
  }

  if (Array.isArray(node.allOf)) {
    const samples = node.allOf.map((item) => buildSample(item, root, refStack, depth + 1));
    const objects = samples.filter((sample): sample is Record<string, unknown> =>
      isPlainObject(sample),
    );
    if (objects.length > 0) return Object.assign({}, ...objects);
    if (samples.length > 0) return samples[0] ?? null;
  }
  if (Array.isArray(node.oneOf) && node.oneOf.length > 0) {
    return buildSample(node.oneOf[0], root, refStack, depth + 1);
  }
  if (Array.isArray(node.anyOf) && node.anyOf.length > 0) {
    return buildSample(node.anyOf[0], root, refStack, depth + 1);
  }
  if (hasOwn(node, "const")) return node.const;
  if (Array.isArray(node.enum) && node.enum.length > 0) return node.enum[0];
  if (Array.isArray(node.examples) && node.examples.length > 0) return node.examples[0];
  if (hasOwn(node, "default")) return node.default;

  let chosen: string | null = null;
  if (typeof node.type === "string") {
    chosen = node.type;
  } else if (Array.isArray(node.type)) {
    const types = node.type.filter((item): item is string => typeof item === "string");
    chosen = types.find((item) => item !== "null") ?? types[0] ?? null;
  } else if (isPlainObject(node.properties) || node.required !== undefined) {
    chosen = "object";
  } else if (node.items !== undefined || node.prefixItems !== undefined) {
    chosen = "array";
  }
  if (chosen === null) return "example";

  if (chosen === "string") {
    const format = typeof node.format === "string" ? node.format : undefined;
    let value = (format && FORMAT_SAMPLES[format]) || "example";
    const maxLength = nonNegativeIntOrUndefined(node.maxLength);
    const minLength = nonNegativeIntOrUndefined(node.minLength) ?? 0;
    if (maxLength !== undefined && value.length > maxLength) value = value.slice(0, maxLength);
    if (value.length < minLength) value = value.padEnd(Math.min(minLength, 4096), "x");
    return value;
  }

  if (chosen === "number" || chosen === "integer") {
    const integer = chosen === "integer";
    const min = finiteOrUndefined(node.minimum);
    const max = finiteOrUndefined(node.maximum);
    const exclusiveMin = finiteOrUndefined(node.exclusiveMinimum);
    const exclusiveMax = finiteOrUndefined(node.exclusiveMaximum);
    let value = 0;
    if (min !== undefined) value = min;
    else if (exclusiveMin !== undefined) value = exclusiveMin + 1;
    else if (max !== undefined) value = max;
    else if (exclusiveMax !== undefined) value = exclusiveMax - 1;
    if (integer) value = Math.ceil(value);
    const multiple = finiteOrUndefined(node.multipleOf);
    if (multiple !== undefined && multiple > 0) {
      value = Math.ceil(value / multiple - 1e-12) * multiple;
      if (integer && !Number.isInteger(value)) value = Math.ceil(value);
    }
    return Number.isFinite(value) ? value : 0;
  }

  if (chosen === "boolean") return true;
  if (chosen === "null") return null;

  if (chosen === "array") {
    const prefix = Array.isArray(node.prefixItems) ? node.prefixItems : [];
    const prefixSamples = prefix
      .slice(0, 5)
      .map((item) => buildSample(item, root, refStack, depth + 1));
    const minItems = nonNegativeIntOrUndefined(node.minItems) ?? 0;
    const maxItems = nonNegativeIntOrUndefined(node.maxItems);
    if (maxItems === 0) return [];
    const itemsNode = node.items;
    const itemSchema =
      isPlainObject(itemsNode) || typeof itemsNode === "boolean" ? itemsNode : undefined;
    const minimumCount = Math.max(minItems, prefixSamples.length === 0 ? 1 : 0);
    let desired = Math.max(prefixSamples.length, Math.min(minimumCount, 3));
    if (maxItems !== undefined) desired = Math.min(desired, maxItems);
    const result = prefixSamples.slice(0, desired);
    if (itemSchema === false) return result;
    while (result.length < desired) {
      if (itemSchema !== undefined) {
        result.push(buildSample(itemSchema, root, refStack, depth + 1));
      } else if (minItems > result.length) {
        result.push(null);
      } else {
        break;
      }
    }
    return result;
  }

  const result: Record<string, unknown> = {};
  const properties = isPlainObject(node.properties) ? node.properties : {};
  const required = Array.isArray(node.required)
    ? node.required.filter((key): key is string => typeof key === "string")
    : [];
  const keys = new Set<string>(required);
  for (const [key, child] of Object.entries(properties)) {
    if (isPlainObject(child) && hasOwn(child, "default")) keys.add(key);
  }
  let count = 0;
  for (const key of keys) {
    if (count >= 100) break;
    if (!hasOwn(properties, key)) continue;
    result[key] = buildSample(properties[key], root, refStack, depth + 1);
    count += 1;
  }
  if (keys.size === 0 && isPlainObject(node.additionalProperties)) {
    result.key = buildSample(node.additionalProperties, root, refStack, depth + 1);
  }
  return result;
}

interface ToolValidationResult {
  summary: ToolSummary;
  findings: Finding[];
  sampleArguments: Record<string, unknown>;
}

const KNOWN_ANNOTATIONS = [
  "title",
  "readOnlyHint",
  "destructiveHint",
  "idempotentHint",
  "openWorldHint",
];

function validateTool(
  tool: unknown,
  base: string,
  nameRegistry: Map<string, string>,
): ToolValidationResult {
  const findings: Finding[] = [];
  const add = (finding: Finding): void => {
    if (findings.length < MAX_FINDINGS) findings.push(finding);
  };

  if (!isPlainObject(tool)) {
    add({
      severity: "error",
      code: "tool-not-object",
      path: base,
      message: "Each entry must be an MCP tool definition object.",
      fix: 'Provide { "name": "...", "description": "...", "inputSchema": { ... } }.',
    });
    const stats = scoreFindings(findings);
    return {
      summary: {
        name: null,
        valid: false,
        score: stats.score,
        grade: stats.grade,
        inputSchemaValid: false,
        propertyCount: 0,
        requiredCount: 0,
        errors: stats.errors,
        warnings: stats.warnings,
        suggestions: stats.suggestions,
        sampleArguments: {},
      },
      findings,
      sampleArguments: {},
    };
  }

  for (const key of Object.keys(tool)) {
    if ((TOOL_FIELDS as readonly string[]).includes(key)) continue;
    const aliasTarget = TOOL_FIELD_ALIASES[key];
    const path = propPath(base, key);
    if (aliasTarget) {
      add({
        severity: "error",
        code: "tool-field-alias",
        path,
        message: `"${key}" is not an MCP tool field; MCP uses camelCase "${aliasTarget}" on the wire.`,
        fix: `Rename "${key}" to "${aliasTarget}".`,
      });
      continue;
    }
    const suggestion = nearestToolField(key);
    add({
      severity: "warning",
      code: "unknown-tool-field",
      path,
      message: suggestion
        ? `"${key}" is not an MCP tool field. Did you mean "${suggestion}"?`
        : `"${key}" is not a standard MCP tool field and will be ignored by clients.`,
      fix: suggestion
        ? `Rename "${key}" to "${suggestion}".`
        : "Remove it or move custom metadata into _meta.",
    });
  }

  let toolName: string | null = null;
  if (tool.name === undefined) {
    add({
      severity: "error",
      code: "name-missing",
      path: `${base}.name`,
      message: '"name" is required on every MCP tool definition.',
      fix: 'Add a unique lowercase snake_case name such as "search_issues".',
    });
  } else if (typeof tool.name !== "string") {
    add({
      severity: "error",
      code: "name-type",
      path: `${base}.name`,
      message: '"name" must be a string.',
      fix: 'Set "name" to a lowercase snake_case identifier.',
    });
  } else if (tool.name.trim().length === 0) {
    add({
      severity: "error",
      code: "name-empty",
      path: `${base}.name`,
      message: '"name" cannot be empty.',
      fix: 'Set "name" to a lowercase snake_case identifier such as "search_issues".',
    });
  } else {
    toolName = tool.name;
    if (!TOOL_NAME_RE.test(tool.name)) {
      if (tool.name.length > 64) {
        add({
          severity: "error",
          code: "name-invalid",
          path: `${base}.name`,
          message: `Tool name is ${tool.name.length} characters; Anthropic and OpenAI tool APIs limit names to 64 characters.`,
          fix: "Shorten the tool name to 64 characters or fewer.",
        });
      } else {
        add({
          severity: "error",
          code: "name-invalid",
          path: `${base}.name`,
          message:
            "Tool name contains characters outside [A-Za-z0-9_-]; Claude, Cursor, and OpenAI tool APIs reject these names.",
          fix: 'Use only letters, digits, underscores, and hyphens, e.g. "search_issues".',
        });
      }
    } else if (!SNAKE_CASE_RE.test(tool.name)) {
      add({
        severity: "suggestion",
        code: "name-case",
        path: `${base}.name`,
        message: `"${tool.name}" is accepted by tool APIs, but lowercase snake_case is the common MCP convention.`,
        fix: "Use lowercase letters and underscores, e.g. search_docs.",
      });
    }
    const prior = nameRegistry.get(tool.name);
    if (prior !== undefined) {
      add({
        severity: "error",
        code: "duplicate-tool-name",
        path: `${base}.name`,
        message: `Duplicate tool name "${tool.name}" (already used at ${prior}).`,
        fix: "Tool names must be unique within one MCP server.",
      });
    } else {
      nameRegistry.set(tool.name, base);
    }
  }

  if (tool.title !== undefined) {
    if (typeof tool.title !== "string" || tool.title.trim().length === 0) {
      add({
        severity: "error",
        code: "title-type",
        path: `${base}.title`,
        message: '"title" must be a non-empty string.',
        fix: 'Use a short human-readable label such as "Search issues".',
      });
    }
  }

  if (tool.description === undefined) {
    add({
      severity: "warning",
      code: "description-missing",
      path: `${base}.description`,
      message:
        "Tool has no description, so the model has no signal for when to call it or what it returns.",
      fix: "Write 1-3 sentences covering what the tool does, when to use it, and what it returns.",
    });
  } else if (typeof tool.description !== "string") {
    add({
      severity: "error",
      code: "description-type",
      path: `${base}.description`,
      message: '"description" must be a string.',
      fix: "Write 1-3 sentences describing when the model should call this tool.",
    });
  } else {
    const description = tool.description.trim();
    if (description.length === 0) {
      add({
        severity: "warning",
        code: "description-empty",
        path: `${base}.description`,
        message: "Tool description is empty, so the model has no signal for when to call it.",
        fix: "Describe what the tool does, when to use it, and what it returns.",
      });
    } else {
      if (description.length < 20) {
        add({
          severity: "warning",
          code: "description-short",
          path: `${base}.description`,
          message: `Description is only ${description.length} characters, which rarely gives the model enough context to choose this tool.`,
          fix: "Explain the action, the inputs it expects, and when to prefer it over other tools.",
        });
      }
      if (description.length > 1024) {
        add({
          severity: "warning",
          code: "description-long",
          path: `${base}.description`,
          message: `Description is ${description.length} characters; long descriptions consume context on every request and can bury the key instruction.`,
          fix: "Keep the description under 1,024 characters or move detail into parameter descriptions.",
        });
      }
    }
  }

  let inputSchemaValid = false;
  let propertyCount = 0;
  let requiredCount = 0;
  let sampleArguments: Record<string, unknown> = {};
  if (tool.inputSchema === undefined) {
    add({
      severity: "error",
      code: "input-schema-missing",
      path: `${base}.inputSchema`,
      message: '"inputSchema" is required on every MCP tool definition.',
      fix: 'Add "inputSchema": { "type": "object", "properties": { ... }, "additionalProperties": false }.',
    });
  } else if (!isPlainObject(tool.inputSchema)) {
    add({
      severity: "error",
      code: "input-schema-type",
      path: `${base}.inputSchema`,
      message: '"inputSchema" must be a JSON Schema object with "type": "object".',
      fix: "Replace it with an object schema; boolean schemas are not valid for MCP tool inputs.",
    });
  } else {
    const schemaResult = validateSchemaDocument(tool.inputSchema, `${base}.inputSchema`, {
      label: "inputSchema",
      rootTypeCode: "input-schema-root-type",
      requireObjectType: true,
    });
    for (const finding of schemaResult.findings) add(finding);
    propertyCount = schemaResult.propertyCount;
    requiredCount = schemaResult.requiredCount;
    inputSchemaValid = !schemaResult.findings.some((finding) => finding.severity === "error");
    const sample = generateSampleArguments(tool.inputSchema);
    sampleArguments = isPlainObject(sample) ? sample : {};
  }

  if (tool.outputSchema !== undefined) {
    if (!isPlainObject(tool.outputSchema)) {
      add({
        severity: "error",
        code: "output-schema-type",
        path: `${base}.outputSchema`,
        message: '"outputSchema" must be a JSON Schema object with "type": "object".',
        fix: "Remove it or set it to an object schema describing structuredContent.",
      });
    } else {
      const outputResult = validateSchemaDocument(tool.outputSchema, `${base}.outputSchema`, {
        label: "outputSchema",
        rootTypeCode: "output-schema-root-type",
        requireObjectType: true,
      });
      for (const finding of outputResult.findings) add(finding);
    }
  }

  const probe = `${typeof tool.name === "string" ? tool.name : ""} ${
    typeof tool.description === "string" ? tool.description : ""
  }`;
  const looksDestructive = DESTRUCTIVE_RE.test(probe);

  if (tool.annotations !== undefined) {
    if (!isPlainObject(tool.annotations)) {
      add({
        severity: "error",
        code: "annotations-type",
        path: `${base}.annotations`,
        message: '"annotations" must be an object.',
        fix: 'Use "annotations": { "readOnlyHint": true, "destructiveHint": false }.',
      });
    } else {
      const annotations = tool.annotations;
      if (
        annotations.title !== undefined &&
        (typeof annotations.title !== "string" || annotations.title.trim().length === 0)
      ) {
        add({
          severity: "error",
          code: "annotation-type",
          path: `${base}.annotations.title`,
          message: "annotations.title must be a non-empty string.",
          fix: 'Set a short label such as "Search issues".',
        });
      }
      for (const key of ["readOnlyHint", "destructiveHint", "idempotentHint", "openWorldHint"]) {
        const value = annotations[key];
        if (value !== undefined && typeof value !== "boolean") {
          add({
            severity: "error",
            code: "annotation-type",
            path: propPath(`${base}.annotations`, key),
            message: `annotations.${key} must be a boolean.`,
            fix: `Set "${key}" to true or false.`,
          });
        }
      }
      for (const key of Object.keys(annotations)) {
        if (KNOWN_ANNOTATIONS.includes(key)) continue;
        add({
          severity: "suggestion",
          code: "annotation-unknown",
          path: propPath(`${base}.annotations`, key),
          message: `"annotations.${key}" is not a standard MCP tool annotation and may be ignored by clients.`,
          fix: "Remove it or keep custom data in _meta.",
        });
      }
      if (annotations.readOnlyHint === true && annotations.destructiveHint === true) {
        add({
          severity: "warning",
          code: "annotation-conflict",
          path: `${base}.annotations`,
          message:
            "readOnlyHint and destructiveHint are both true; these hints contradict each other.",
          fix: "Set destructiveHint to false for a read-only tool, or remove readOnlyHint.",
        });
      }
      if (
        looksDestructive &&
        annotations.destructiveHint === undefined &&
        annotations.readOnlyHint !== true
      ) {
        add({
          severity: "warning",
          code: "destructive-hint-missing",
          path: `${base}.annotations`,
          message:
            "The tool name or description suggests it changes state, but annotations.destructiveHint is not set.",
          fix: 'Add "destructiveHint": true so clients can ask for confirmation before calling it.',
        });
      }
    }
  } else if (looksDestructive) {
    add({
      severity: "warning",
      code: "destructive-hint-missing",
      path: `${base}.annotations`,
      message:
        "The tool name or description suggests it changes state, but no annotations.destructiveHint is set.",
      fix: 'Add "annotations": { "destructiveHint": true } so clients can ask for confirmation before calling it.',
    });
  } else {
    add({
      severity: "suggestion",
      code: "annotations-missing",
      path: `${base}.annotations`,
      message:
        "No annotations are declared; clients use hints such as readOnlyHint to decide when confirmation is needed.",
      fix: 'Add "annotations": { "readOnlyHint": true, "destructiveHint": false, "idempotentHint": true, "openWorldHint": false } for read-only tools.',
    });
  }

  if (tool._meta !== undefined && !isPlainObject(tool._meta)) {
    add({
      severity: "error",
      code: "meta-type",
      path: `${base}._meta`,
      message: '"_meta" must be an object.',
      fix: "Store custom metadata as key-value pairs under _meta.",
    });
  }

  if (tool.execution !== undefined) {
    if (!isPlainObject(tool.execution)) {
      add({
        severity: "error",
        code: "execution-type",
        path: `${base}.execution`,
        message: '"execution" must be an object.',
        fix: 'Use "execution": { "taskSupport": "forbidden" | "optional" | "required" } when declaring task support.',
      });
    } else {
      const taskSupport = tool.execution.taskSupport;
      if (
        taskSupport !== undefined &&
        (typeof taskSupport !== "string" ||
          !["forbidden", "optional", "required"].includes(taskSupport))
      ) {
        add({
          severity: "error",
          code: "execution-task-support",
          path: `${base}.execution.taskSupport`,
          message: 'execution.taskSupport must be "forbidden", "optional", or "required".',
          fix: "Use one of the three task support levels.",
        });
      }
      for (const key of Object.keys(tool.execution)) {
        if (key === "taskSupport") continue;
        add({
          severity: "suggestion",
          code: "execution-unknown",
          path: propPath(`${base}.execution`, key),
          message: `"execution.${key}" is not a standard MCP tool execution field.`,
          fix: "Remove it or move custom data into _meta.",
        });
      }
    }
  }

  const stats = scoreFindings(findings);
  const summary: ToolSummary = {
    name: toolName,
    valid: stats.errors === 0,
    score: stats.score,
    grade: stats.grade,
    inputSchemaValid,
    propertyCount,
    requiredCount,
    errors: stats.errors,
    warnings: stats.warnings,
    suggestions: stats.suggestions,
    sampleArguments,
  };
  return { summary, findings, sampleArguments };
}

function clampFindings(findings: Finding[]): Finding[] {
  if (findings.length <= MAX_FINDINGS) return findings;
  const kept = findings.slice(0, MAX_FINDINGS);
  kept.push({
    severity: "warning",
    code: "findings-truncated",
    path: "$",
    message: `Only the first ${MAX_FINDINGS} findings are shown; fix these and validate again.`,
  });
  return kept;
}

function emptyReport(headline: string): ValidationReport {
  return {
    mode: "empty",
    valid: false,
    summary: {
      toolCount: 0,
      score: 0,
      grade: "—",
      valid: false,
      errors: 0,
      warnings: 0,
      suggestions: 0,
    },
    tools: [],
    findings: [],
    headline,
  };
}

function failureReport(
  mode: ValidationMode,
  findings: Finding[],
  headline: string,
): ValidationReport {
  const stats = scoreFindings(findings);
  return {
    mode,
    valid: false,
    summary: {
      toolCount: 0,
      score: 0,
      grade: "F",
      valid: false,
      errors: stats.errors,
      warnings: stats.warnings,
      suggestions: stats.suggestions,
    },
    tools: [],
    findings,
    headline,
  };
}

function looksLikeToolDefinition(value: Record<string, unknown>): boolean {
  return [
    "name",
    "inputSchema",
    "outputSchema",
    "annotations",
    "input_schema",
    "output_schema",
  ].some((key) => key in value);
}

function looksLikeSchema(value: Record<string, unknown>): boolean {
  return [
    "type",
    "properties",
    "required",
    "$schema",
    "$defs",
    "definitions",
    "allOf",
    "anyOf",
    "oneOf",
    "items",
    "prefixItems",
    "enum",
    "const",
    "additionalProperties",
    "pattern",
    "$ref",
  ].some((key) => key in value);
}

function validateToolsList(rawList: unknown[], base: string, findings: Finding[]): ToolSummary[] {
  if (rawList.length === 0) {
    findings.push({
      severity: "error",
      code: "empty-tools-list",
      path: base,
      message: "The tools array is empty, so there is nothing to validate.",
      fix: "Add at least one tool definition.",
    });
    return [];
  }
  if (rawList.length > MAX_TOOLS) {
    findings.push({
      severity: "error",
      code: "too-many-tools",
      path: base,
      message: `Tools list has ${rawList.length} entries; only the first ${MAX_TOOLS} were validated.`,
      fix: `Validate at most ${MAX_TOOLS} tools per run.`,
    });
  }
  const nameRegistry = new Map<string, string>();
  const summaries: ToolSummary[] = [];
  const limit = Math.min(rawList.length, MAX_TOOLS);
  for (let index = 0; index < limit; index += 1) {
    const result = validateTool(rawList[index], indexPath(base, index), nameRegistry);
    summaries.push(result.summary);
    for (const finding of result.findings) {
      if (findings.length < MAX_FINDINGS) findings.push(finding);
    }
  }
  return summaries;
}

function buildListReport(tools: ToolSummary[], findings: Finding[]): ValidationReport {
  const kept = clampFindings(findings);
  const stats = scoreFindings(kept);
  const valid = tools.length > 0 && stats.errors === 0 && tools.every((tool) => tool.valid);
  const validCount = tools.filter((tool) => tool.valid).length;
  const invalidCount = tools.length - validCount;
  const headline =
    tools.length === 0
      ? "No tools to validate."
      : `${plural(tools.length, "tool")} checked: ${validCount} valid, ${invalidCount} with errors (${plural(stats.warnings, "warning")}, ${plural(stats.suggestions, "suggestion")}).`;
  return {
    mode: "tools-list",
    valid,
    summary: {
      toolCount: tools.length,
      score: tools.length === 0 ? 0 : stats.score,
      grade: tools.length === 0 ? "F" : stats.grade,
      valid,
      errors: stats.errors,
      warnings: stats.warnings,
      suggestions: stats.suggestions,
    },
    tools,
    findings: kept,
    headline,
  };
}

/** Validate a single MCP tool definition, a tools/list array, or a bare inputSchema. */
export function validateMcpSchemaDefinition(input: string): ValidationReport {
  const text = typeof input === "string" ? input : "";
  if (text.trim().length === 0) {
    return emptyReport(
      "Paste an MCP tool definition, a tools/list array, or a bare inputSchema to validate it.",
    );
  }

  const bytes = utf8ByteLength(text);
  if (bytes > MAX_INPUT_BYTES) {
    const finding: Finding = {
      severity: "error",
      code: "input-too-large",
      path: "$",
      message: `Input is ${bytes} bytes, over the ${MAX_INPUT_BYTES}-byte limit.`,
      fix: "Trim the definition or validate one tool at a time.",
    };
    return failureReport(
      "rejected",
      [finding],
      `Input is ${bytes} bytes, over the ${MAX_INPUT_BYTES}-byte limit.`,
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    const rawMessage = error instanceof Error ? error.message : "Invalid JSON";
    const loc = locateJsonError(text, rawMessage);
    const detail = cleanParseMessage(rawMessage);
    const finding: Finding = {
      severity: "error",
      code: "invalid-json",
      path: "$",
      message: `Invalid JSON at line ${loc.line}, column ${loc.column}${detail ? `: ${detail}` : "."}`,
      fix: "Fix the syntax error (a trailing comma, missing quote, or unescaped newline is common) and validate again.",
      line: loc.line,
      column: loc.column,
    };
    return failureReport(
      "parse-error",
      [finding],
      `Invalid JSON at line ${loc.line}, column ${loc.column}.`,
    );
  }

  if (Array.isArray(parsed)) {
    const findings: Finding[] = [];
    const tools = validateToolsList(parsed, "$", findings);
    return buildListReport(tools, findings);
  }

  if (isPlainObject(parsed)) {
    if (Array.isArray(parsed.tools)) {
      const findings: Finding[] = [];
      const tools = validateToolsList(parsed.tools, "$.tools", findings);
      return buildListReport(tools, findings);
    }
    if (isPlainObject(parsed.result) && Array.isArray(parsed.result.tools)) {
      const findings: Finding[] = [];
      const tools = validateToolsList(parsed.result.tools, "$.result.tools", findings);
      return buildListReport(tools, findings);
    }

    if (looksLikeSchema(parsed) && !looksLikeToolDefinition(parsed)) {
      const schemaResult = validateSchemaDocument(parsed, "$", {
        label: "Schema",
        rootTypeCode: "schema-root-type",
        requireObjectType: true,
      });
      const findings = clampFindings(schemaResult.findings);
      const stats = scoreFindings(findings);
      const valid = stats.errors === 0;
      const sample = generateSampleArguments(parsed);
      const headline = valid
        ? stats.warnings + stats.suggestions === 0
          ? "Valid MCP inputSchema object."
          : `Valid MCP inputSchema with ${plural(stats.warnings, "warning")} and ${plural(stats.suggestions, "suggestion")}.`
        : `${plural(stats.errors, "error")} found in this inputSchema.`;
      return {
        mode: "schema",
        valid,
        summary: {
          toolCount: 0,
          score: stats.score,
          grade: stats.grade,
          valid,
          errors: stats.errors,
          warnings: stats.warnings,
          suggestions: stats.suggestions,
        },
        tools: [],
        sampleArguments: isPlainObject(sample) ? sample : {},
        findings,
        headline,
      };
    }

    const nameRegistry = new Map<string, string>();
    const result = validateTool(parsed, "$", nameRegistry);
    const findings = clampFindings(result.findings);
    const stats = scoreFindings(findings);
    const valid = stats.errors === 0;
    const headline = valid
      ? result.summary.warnings + result.summary.suggestions === 0
        ? "Valid MCP tool definition — ready for Claude, Cursor, and other MCP clients."
        : `Valid MCP tool definition with ${plural(stats.warnings, "warning")} and ${plural(stats.suggestions, "suggestion")} that affect agent reliability.`
      : `${plural(stats.errors, "error")} found — fix ${stats.errors === 1 ? "it" : "them"} before exposing this tool over MCP.`;
    return {
      mode: "tool",
      valid,
      summary: {
        toolCount: 1,
        score: stats.score,
        grade: stats.grade,
        valid,
        errors: stats.errors,
        warnings: stats.warnings,
        suggestions: stats.suggestions,
      },
      tools: [result.summary],
      sampleArguments: result.sampleArguments,
      findings,
      headline,
    };
  }

  const primitive = parsed === null ? "null" : typeof parsed;
  const finding: Finding = {
    severity: "error",
    code: "root-not-object",
    path: "$",
    message: `Expected an MCP tool definition object, an array of tools, or a JSON Schema object; found ${primitive}.`,
    fix: 'Paste a JSON object such as { "name": "...", "description": "...", "inputSchema": { ... } }.',
  };
  return failureReport(
    "rejected",
    [finding],
    "Top-level JSON must be an object or an array of tool definitions.",
  );
}

export function buildReportText(report: ValidationReport): string {
  return JSON.stringify(report, null, 2);
}
