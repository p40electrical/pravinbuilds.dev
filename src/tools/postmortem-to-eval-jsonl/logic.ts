export const EVAL_FORMATS = ["canonical", "openai", "promptfoo"] as const;
export type EvalFormat = (typeof EVAL_FORMATS)[number];

export const TASK_MODES = ["triage", "root-cause", "remediation"] as const;
export type TaskMode = (typeof TASK_MODES)[number];

export interface EvalConverterOptions {
  format: EvalFormat;
  taskMode: TaskMode;
  redactSensitive: boolean;
  includeTimeline: boolean;
  requireRootCause: boolean;
}

export const DEFAULT_OPTIONS: EvalConverterOptions = {
  format: "canonical",
  taskMode: "triage",
  redactSensitive: true,
  includeTimeline: true,
  requireRootCause: false,
};

export const SAMPLE_INPUT = `---
id: INC-2026-041
title: Checkout API 503 storm after Redis session TTL misconfiguration
severity: SEV-1
service: checkout-api
date: 2026-11-18
tags: [redis, cache, checkout]
---

# Checkout API 503 storm after Redis session TTL misconfiguration

## Summary
Checkout requests began returning HTTP 503 across us-east-1 for 22 minutes after deploy v4.18.2.

## Impact & Symptoms
- Checkout error rate jumped from 0.08% to 38.4% at 14:12 UTC.
- Redis memory hit 100% maxmemory (16 GB) and evicted active cart locks.
- Alert fired from checkout-api-p99-latency (> 4,200 ms); contact oncall@acme.example or 10.24.18.9.

## Timeline
- 14:09 UTC: Deploy v4.18.2 rolled out with session TTL changed from 900s to 900000s (ms vs seconds).
- 14:12 UTC: Redis eviction rate spiked to 12,400 keys/sec; checkout-api logged OOM command errors.
- 14:26 UTC: Reverted config flag \`SESSION_TTL_SECONDS=900\` and flushed stale session prefix.
- 14:34 UTC: Error rate returned below 0.1%.

## Root Cause
Deploy v4.18.2 passed milliseconds (900000) into an environment variable expecting seconds, extending Redis session key lifetime 1,000x and exhausting cluster memory.

## Action Items
- Add schema validation bounding \`SESSION_TTL_SECONDS\` between 60 and 86400 at startup.
- Alert when Redis eviction rate exceeds 500 keys/sec for 2 minutes.

---
id: INC-2026-047
title: Webhook worker stalled on malformed UTF-8 signature header
severity: SEV-2
service: billing-webhooks
date: 2026-12-03
tags: [webhooks, hmac, encoding]
---

# Webhook worker stalled on malformed UTF-8 signature header

## Summary
Billing webhook consumers dropped into a crash loop when an upstream proxy forwarded non-ASCII bytes in \`X-Webhook-Signature\`.

## Symptoms
- Worker pod restarts climbed to 14/hour in eu-west-1.
- Logs showed \`ERR_INVALID_CHAR\` inside header normalization before HMAC verification.

## Root Cause
Header parsing assumed ASCII-only values and threw an uncaught exception instead of rejecting invalid signatures with HTTP 400.

## Remediation & Action Items
- Return HTTP 400 early when signature headers fail hex/UTF-8 format validation.
- Add regression test with non-ASCII signature header bytes.
`;

export interface EvalWarning {
  caseId: string;
  line: number;
  message: string;
}

export interface EvalStats {
  caseCount: number;
  skippedCount: number;
  warningCount: number;
  redactionCount: number;
  lineCount: number;
  charCount: number;
}

export interface ParsedPostmortem {
  id: string;
  title: string;
  severity: string;
  service: string;
  date: string;
  tags: string[];
  summary: string;
  symptoms: string[];
  timeline: string[];
  rootCause: string;
  remediation: string[];
  actions: string[];
  sourceLine: number;
}

export type EvalConvertResult =
  | {
      ok: true;
      jsonl: string;
      cases: ParsedPostmortem[];
      warnings: EvalWarning[];
      stats: EvalStats;
    }
  | {
      ok: false;
      error: string;
      line?: number;
      column?: number;
      warnings: EvalWarning[];
    };

const MAX_INPUT_CHARS = 2_000_000;
const MAX_CASES = 500;
const FENCE_RE = /^(\s*)(`{3,}|~{3,})/;
const HEADING_RE = /^(#{1,6})\s+(.+?)\s*$/;
const FRONTMATTER_KEY_RE = /^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/;
const INLINE_META_RE =
  /^(?:[-*]\s+)?(?:\*\*)?(id|incident(?:\s+id)?|severity|sev|service|component|date|owner|tags)(?:\*\*)?:\s*(.+)$/i;

type SectionKind = "summary" | "symptoms" | "timeline" | "rootCause" | "remediation" | "actions";

function classifyHeading(heading: string): SectionKind | null {
  const lower = heading.toLowerCase();
  if (
    /root\s*cause|why\s+it\s+happened|contributing\s+factor|diagnosis|five\s*whys|5\s*whys|analysis/.test(
      lower,
    )
  ) {
    return "rootCause";
  }
  if (/action\s*item|follow[\s-]*up|prevent|next\s*step|lesson/.test(lower)) {
    return "actions";
  }
  if (/remediation|mitigation|resolution|recovery|fix/.test(lower)) {
    return "remediation";
  }
  if (/timeline|chronolog|sequence\s+of\s+events/.test(lower)) {
    return "timeline";
  }
  if (/symptom|impact|detection|alert|signal|observation|metric|log/.test(lower)) {
    return "symptoms";
  }
  if (/summary|overview|what\s+happened|context|description/.test(lower)) {
    return "summary";
  }
  return null;
}

function unquoteYaml(value: string): string {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function parseTagList(raw: string): string[] {
  const trimmed = raw.trim();
  const inner = trimmed.startsWith("[") && trimmed.endsWith("]") ? trimmed.slice(1, -1) : trimmed;
  return inner
    .split(",")
    .map((item) => unquoteYaml(item).toLowerCase())
    .filter(Boolean);
}

function cleanBullet(line: string): string {
  return line
    .trim()
    .replace(/^[-*+]\s+/, "")
    .replace(/^\d+[.)]\s+/, "")
    .trim();
}

function redactText(text: string, enabled: boolean): { text: string; count: number } {
  if (!enabled || !text) return { text, count: 0 };
  let count = 0;
  let out = text;

  out = out.replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/g, () => {
    count += 1;
    return "Bearer [REDACTED_TOKEN]";
  });

  out = out.replace(
    /\b(?:sk-[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9]{16,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,})\b/g,
    () => {
      count += 1;
      return "[REDACTED_SECRET]";
    },
  );

  out = out.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, () => {
    count += 1;
    return "[REDACTED_EMAIL]";
  });

  out = out.replace(/\b(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\b/g, (full, a, b, c, d) => {
    const octets = [Number(a), Number(b), Number(c), Number(d)];
    if (octets.every((n) => n >= 0 && n <= 255)) {
      count += 1;
      return "[REDACTED_IP]";
    }
    return full;
  });

  return { text: out, count };
}

interface RawDocSlice {
  startLine: number;
  frontmatter: Record<string, string>;
  bodyLines: Array<{ lineNum: number; text: string }>;
}

function isFrontmatterStart(lines: string[], index: number): boolean {
  if (lines[index]?.trim() !== "---") return false;
  for (let j = index + 1; j < lines.length; j += 1) {
    const next = lines[j]?.trim() ?? "";
    if (!next) continue;
    return FRONTMATTER_KEY_RE.test(next);
  }
  return false;
}

function splitPostmortems(
  normalized: string,
): { ok: true; docs: RawDocSlice[] } | { ok: false; error: string; line: number; column: number } {
  const lines = normalized.split("\n");
  const docs: RawDocSlice[] = [];

  let current: RawDocSlice | null = null;
  let hasH2OrContent = false;
  let fenceChar = "";
  let fenceLen = 0;

  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? "";
    const lineNum = i + 1;

    if (fenceChar) {
      const closeMatch = line.match(FENCE_RE);
      if (closeMatch && closeMatch[2][0] === fenceChar && closeMatch[2].length >= fenceLen) {
        fenceChar = "";
        fenceLen = 0;
      }
      if (!current) {
        current = { startLine: lineNum, frontmatter: {}, bodyLines: [] };
      }
      current.bodyLines.push({ lineNum, text: line });
      i += 1;
      continue;
    }

    const fenceMatch = line.match(FENCE_RE);
    if (fenceMatch) {
      fenceChar = fenceMatch[2][0];
      fenceLen = fenceMatch[2].length;
      if (!current) {
        current = { startLine: lineNum, frontmatter: {}, bodyLines: [] };
      }
      current.bodyLines.push({ lineNum, text: line });
      hasH2OrContent = true;
      i += 1;
      continue;
    }

    if (isFrontmatterStart(lines, i)) {
      if (
        current &&
        (current.bodyLines.some((b) => b.text.trim()) ||
          Object.keys(current.frontmatter).length > 0)
      ) {
        docs.push(current);
      }
      const frontmatter: Record<string, string> = {};
      let closed = false;
      let j = i + 1;
      while (j < lines.length) {
        const fmLine = lines[j] ?? "";
        if (fmLine.trim() === "---") {
          closed = true;
          break;
        }
        const kv = fmLine.match(FRONTMATTER_KEY_RE);
        if (kv) {
          frontmatter[kv[1].toLowerCase()] = kv[2].trim();
        }
        j += 1;
      }
      if (!closed) {
        return {
          ok: false,
          error: "Unclosed YAML frontmatter block: expected closing '---'.",
          line: lineNum,
          column: 1,
        };
      }
      current = { startLine: lineNum, frontmatter, bodyLines: [] };
      hasH2OrContent = false;
      i = j + 1;
      continue;
    }

    const headingMatch = line.match(HEADING_RE);
    if (headingMatch && headingMatch[1].length === 1 && current && hasH2OrContent) {
      docs.push(current);
      current = { startLine: lineNum, frontmatter: {}, bodyLines: [{ lineNum, text: line }] };
      hasH2OrContent = false;
      i += 1;
      continue;
    }

    if (!current) {
      if (!line.trim()) {
        i += 1;
        continue;
      }
      current = { startLine: lineNum, frontmatter: {}, bodyLines: [] };
    }

    if (headingMatch && headingMatch[1].length >= 2) {
      hasH2OrContent = true;
    } else if (line.trim() && !headingMatch) {
      hasH2OrContent = true;
    }

    current.bodyLines.push({ lineNum, text: line });
    i += 1;
  }

  if (
    current &&
    (current.bodyLines.some((b) => b.text.trim()) || Object.keys(current.frontmatter).length > 0)
  ) {
    docs.push(current);
  }

  return { ok: true, docs };
}

function parseSingleDoc(
  doc: RawDocSlice,
  index: number,
  options: EvalConverterOptions,
): { parsed: ParsedPostmortem; redactions: number; warnings: EvalWarning[] } {
  let id = unquoteYaml(doc.frontmatter.id || doc.frontmatter.incident_id || "");
  let title = unquoteYaml(doc.frontmatter.title || "");
  let severity = unquoteYaml(doc.frontmatter.severity || "");
  let service = unquoteYaml(doc.frontmatter.service || doc.frontmatter.component || "");
  let date = unquoteYaml(doc.frontmatter.date || "");
  let tags = doc.frontmatter.tags ? parseTagList(doc.frontmatter.tags) : [];

  const buckets: Record<SectionKind, string[]> = {
    summary: [],
    symptoms: [],
    timeline: [],
    rootCause: [],
    remediation: [],
    actions: [],
  };

  let activeSection: SectionKind | null = null;
  let fenceChar = "";
  let fenceLen = 0;

  for (const entry of doc.bodyLines) {
    const trimmed = entry.text.trim();
    if (!trimmed) continue;

    if (fenceChar) {
      const closeMatch = entry.text.match(FENCE_RE);
      if (closeMatch && closeMatch[2][0] === fenceChar && closeMatch[2].length >= fenceLen) {
        fenceChar = "";
        fenceLen = 0;
      }
      if (activeSection) {
        buckets[activeSection].push(trimmed);
      }
      continue;
    }

    const fenceMatch = entry.text.match(FENCE_RE);
    if (fenceMatch) {
      fenceChar = fenceMatch[2][0];
      fenceLen = fenceMatch[2].length;
      if (activeSection) buckets[activeSection].push(trimmed);
      continue;
    }

    const headingMatch = trimmed.match(HEADING_RE);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const headingText = headingMatch[2].trim();
      if (level === 1 && !title) {
        title = headingText;
        continue;
      }
      const kind = classifyHeading(headingText);
      if (kind) {
        activeSection = kind;
      }
      continue;
    }

    if (!activeSection) {
      const metaMatch = trimmed.match(INLINE_META_RE);
      if (metaMatch) {
        const key = metaMatch[1].toLowerCase().replace(/\s+/g, "");
        const val = unquoteYaml(metaMatch[2]);
        if ((key === "id" || key === "incidentid" || key === "incident") && !id) id = val;
        else if ((key === "severity" || key === "sev") && !severity) severity = val;
        else if ((key === "service" || key === "component") && !service) service = val;
        else if (key === "date" && !date) date = val;
        else if (key === "tags" && tags.length === 0) tags = parseTagList(val);
        continue;
      }
      buckets.summary.push(cleanBullet(trimmed));
      continue;
    }

    const cleaned = cleanBullet(trimmed);
    if (cleaned) {
      buckets[activeSection].push(cleaned);
    }
  }

  let redactions = 0;
  const redact = (value: string): string => {
    const res = redactText(value, options.redactSensitive);
    redactions += res.count;
    return res.text;
  };

  const finalId = id || `INC-${String(index + 1).padStart(3, "0")}`;
  const finalTitle = redact(title || `Incident ${finalId}`);
  const summary = redact(buckets.summary.join(" ").trim());
  const symptoms = buckets.symptoms.map(redact).filter(Boolean);
  const timeline = buckets.timeline.map(redact).filter(Boolean);
  const rootCause = redact(buckets.rootCause.join(" ").trim());
  const remediation = buckets.remediation.map(redact).filter(Boolean);
  const actions = buckets.actions.map(redact).filter(Boolean);

  const warnings: EvalWarning[] = [];
  if (!title) {
    warnings.push({
      caseId: finalId,
      line: doc.startLine,
      message: `Case ${finalId} has no H1 or frontmatter title; used fallback "${finalTitle}".`,
    });
  }
  if (!rootCause) {
    warnings.push({
      caseId: finalId,
      line: doc.startLine,
      message: `Case ${finalId} is missing a Root Cause / Diagnosis section.`,
    });
  }
  if (symptoms.length === 0 && !summary) {
    warnings.push({
      caseId: finalId,
      line: doc.startLine,
      message: `Case ${finalId} has no Summary or Symptoms/Impact bullets for the eval prompt.`,
    });
  }
  if (remediation.length === 0 && actions.length === 0) {
    warnings.push({
      caseId: finalId,
      line: doc.startLine,
      message: `Case ${finalId} has no Remediation or Action Items section.`,
    });
  }

  return {
    parsed: {
      id: finalId,
      title: finalTitle,
      severity: severity || "UNSPECIFIED",
      service: service || "unknown-service",
      date: date || "",
      tags,
      summary,
      symptoms,
      timeline,
      rootCause,
      remediation,
      actions,
      sourceLine: doc.startLine,
    },
    redactions,
    warnings,
  };
}

function buildPromptText(item: ParsedPostmortem, options: EvalConverterOptions): string {
  const instructionByMode: Record<TaskMode, string> = {
    triage:
      "Analyze this production incident, state the most likely root cause, and list concrete remediation and preventive actions.",
    "root-cause":
      "Identify the primary root cause and triggering change from the incident evidence below.",
    remediation:
      "Propose immediate mitigation steps and long-term preventive engineering actions for this incident.",
  };

  const lines = [
    instructionByMode[options.taskMode],
    "",
    `Incident: ${item.id} (${item.severity}) — ${item.title}`,
    `Service: ${item.service}${item.date ? ` | Date: ${item.date}` : ""}`,
  ];

  if (item.summary) {
    lines.push("", `Summary: ${item.summary}`);
  }
  if (item.symptoms.length > 0) {
    lines.push("", "Symptoms & Signals:", ...item.symptoms.map((s) => `- ${s}`));
  }
  if (options.includeTimeline && item.timeline.length > 0) {
    lines.push("", "Timeline:", ...item.timeline.map((t) => `- ${t}`));
  }

  return lines.join("\n");
}

function buildIdealAnswer(item: ParsedPostmortem, options: EvalConverterOptions): string {
  const parts: string[] = [];
  if (item.rootCause && options.taskMode !== "remediation") {
    parts.push(`Root cause: ${item.rootCause}`);
  }
  const steps = [...item.remediation, ...item.actions];
  if (steps.length > 0 && options.taskMode !== "root-cause") {
    parts.push(`Actions: ${steps.join("; ")}`);
  }
  if (parts.length === 0 && item.rootCause) {
    parts.push(`Root cause: ${item.rootCause}`);
  }
  return parts.join("\n");
}

function formatCaseRecord(
  item: ParsedPostmortem,
  options: EvalConverterOptions,
): Record<string, unknown> {
  const prompt = buildPromptText(item, options);
  const ideal = buildIdealAnswer(item, options);
  const expectedSteps = [...item.remediation, ...item.actions];

  if (options.format === "openai") {
    return {
      item: {
        id: item.id,
        title: item.title,
        severity: item.severity,
        service: item.service,
        prompt,
        reference_root_cause: item.rootCause,
        expected_actions: expectedSteps,
      },
      sample: {
        input: [
          {
            role: "system",
            content:
              "You are an on-call SRE diagnosing production incidents from logs, timelines, and telemetry.",
          },
          { role: "user", content: prompt },
        ],
        ideal,
      },
    };
  }

  if (options.format === "promptfoo") {
    const assertions: Array<Record<string, unknown>> = [];
    if (item.rootCause) {
      assertions.push({
        type: "llm-rubric",
        value: `Identifies the root cause (${item.rootCause}) accurately without inventing unrelated services.`,
      });
    }
    if (expectedSteps.length > 0 && options.taskMode !== "root-cause") {
      assertions.push({
        type: "llm-rubric",
        value: `Recommends remediation aligned with: ${expectedSteps.join("; ")}`,
      });
    }
    if (assertions.length === 0) {
      assertions.push({
        type: "icontains",
        value: item.service !== "unknown-service" ? item.service : item.id,
      });
    }

    return {
      description: `${item.id}: ${item.title}`,
      vars: {
        incident_id: item.id,
        severity: item.severity,
        service: item.service,
        summary: item.summary,
        symptoms: item.symptoms.join("\n"),
        timeline: options.includeTimeline ? item.timeline.join("\n") : "",
        prompt,
      },
      assert: assertions,
      metadata: {
        incident_id: item.id,
        severity: item.severity,
        service: item.service,
        tags: item.tags,
        source_line: item.sourceLine,
      },
    };
  }

  const assertions: string[] = [];
  if (item.rootCause && options.taskMode !== "remediation") {
    assertions.push(`Identifies root cause: ${item.rootCause}`);
  }
  for (const step of expectedSteps) {
    if (options.taskMode !== "root-cause") {
      assertions.push(`Proposes action: ${step}`);
    }
  }

  return {
    id: item.id,
    title: item.title,
    severity: item.severity,
    service: item.service,
    date: item.date || undefined,
    task_mode: options.taskMode,
    input: {
      prompt,
      summary: item.summary,
      symptoms: item.symptoms,
      ...(options.includeTimeline ? { timeline: item.timeline } : {}),
    },
    expected: {
      root_cause: item.rootCause,
      remediation_steps: item.remediation,
      follow_up_actions: item.actions,
      ideal_response: ideal,
    },
    assertions,
    metadata: {
      tags: item.tags,
      source_line: item.sourceLine,
    },
  };
}

export function convertPostmortemsToEvalJsonl(
  raw: string,
  options: EvalConverterOptions = DEFAULT_OPTIONS,
): EvalConvertResult {
  const cleanedRaw = raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  if (!cleanedRaw.trim()) {
    return {
      ok: false,
      error: "Paste one or more Markdown incident postmortems to convert to eval JSONL.",
      line: 1,
      column: 1,
      warnings: [],
    };
  }

  if (cleanedRaw.length > MAX_INPUT_CHARS) {
    return {
      ok: false,
      error: `Input exceeds ${MAX_INPUT_CHARS.toLocaleString()} characters; split the postmortem batch into smaller chunks.`,
      line: 1,
      column: 1,
      warnings: [],
    };
  }

  const split = splitPostmortems(cleanedRaw);
  if (!split.ok) {
    return {
      ok: false,
      error: split.error,
      line: split.line,
      column: split.column,
      warnings: [],
    };
  }

  if (split.docs.length === 0) {
    return {
      ok: false,
      error: "No Markdown postmortem sections found.",
      line: 1,
      column: 1,
      warnings: [],
    };
  }

  if (split.docs.length > MAX_CASES) {
    return {
      ok: false,
      error: `Batch contains ${split.docs.length} postmortems, exceeding the ${MAX_CASES}-case limit per run.`,
      line: split.docs[MAX_CASES]?.startLine ?? 1,
      column: 1,
      warnings: [],
    };
  }

  const cases: ParsedPostmortem[] = [];
  const warnings: EvalWarning[] = [];
  let redactionCount = 0;
  let skippedCount = 0;

  split.docs.forEach((doc, idx) => {
    const { parsed, redactions, warnings: docWarnings } = parseSingleDoc(doc, idx, options);
    redactionCount += redactions;
    warnings.push(...docWarnings);

    if (options.requireRootCause && !parsed.rootCause) {
      skippedCount += 1;
      return;
    }
    cases.push(parsed);
  });

  if (cases.length === 0) {
    return {
      ok: false,
      error: options.requireRootCause
        ? "All postmortems were skipped because none had a Root Cause section."
        : "Could not extract any eval cases from the pasted Markdown.",
      line: 1,
      column: 1,
      warnings,
    };
  }

  const lines = cases.map((item) => JSON.stringify(formatCaseRecord(item, options)));
  const jsonl = lines.join("\n");

  return {
    ok: true,
    jsonl,
    cases,
    warnings,
    stats: {
      caseCount: cases.length,
      skippedCount,
      warningCount: warnings.length,
      redactionCount,
      lineCount: lines.length,
      charCount: jsonl.length,
    },
  };
}
