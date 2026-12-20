/**
 * Pure, dependency-free scanner that lints React/JSX/TSX source for
 * concatenated i18n translation strings. It is a pattern-based scanner
 * (not a full JSX AST parser) that masks comments and string literals first,
 * then inspects t() / i18n.t() calls, template literals, and <Trans> blocks.
 * No React, DOM, or network imports so it runs in tests, the page, and MCP.
 */

export const MAX_SOURCE_CHARS = 200_000;

export type RuleId =
  | "concat-plus"
  | "template-literal-concat"
  | "jsx-fragment-siblings"
  | "trans-concat"
  | "dynamic-key-concat";

export const RULE_INFO: Record<RuleId, { title: string; hint: string }> = {
  "concat-plus": {
    title: "Translated string concatenated with +",
    hint: "Move the whole sentence into one key with placeholders, for example t('greeting', { name }).",
  },
  "template-literal-concat": {
    title: "Template literal mixes translated text with static text",
    hint: "Use one key with placeholders instead of gluing fragments in a template literal.",
  },
  "jsx-fragment-siblings": {
    title: "Translated fragments are split across JSX siblings",
    hint: "Wrap the whole sentence in one t() key with placeholders or one <Trans> block so word order and punctuation stay translatable.",
  },
  "trans-concat": {
    title: "<Trans> children concatenate or nest another translation",
    hint: "Keep one <Trans> block per sentence and use {{placeholders}} instead of + or nested t() calls.",
  },
  "dynamic-key-concat": {
    title: "Translation key is built dynamically",
    hint: "Use one static key per state (for example t('status.active')) so extractors and translators can find it.",
  },
};

export interface LintDiagnostic {
  rule: RuleId;
  severity: "error";
  line: number;
  column: number;
  endLine: number;
  endColumn: number;
  message: string;
  hint: string;
  snippet: string;
}

export interface LintStats {
  lines: number;
  findings: number;
  translationCalls: number;
  transComponents: number;
  byRule: Record<RuleId, number>;
}

export interface LintSuccess {
  ok: true;
  findings: LintDiagnostic[];
  reportText: string;
  jsonText: string;
  eslintConfigText: string;
  stats: LintStats;
}

export interface LintFailure {
  ok: false;
  error: string;
  line?: number;
  column?: number;
}

export type LintResult = LintSuccess | LintFailure;

export const SAMPLE_SOURCE = `import { Trans, useTranslation } from "react-i18next";

export function CartSummary({ name, count, status, Link }: Props) {
  const { t, i18n } = useTranslation();

  // Flagged: translated string glued to a variable with +
  const greeting = t("cart.greeting") + ", " + name;

  // Flagged: template literal with a translated fragment and static text
  const summary = \`\${t("cart.items")}: \${count}\`;

  // Flagged: split sentence across JSX siblings
  const line = (
    <p>
      <Trans>Hello</Trans> and <Trans>World</Trans>
    </p>
  );

  // Flagged: dynamic translation key built with +
  const label = t("status." + status);

  // OK: one key with a placeholder
  const safe = t("cart.items_count", { count });

  // OK: single <Trans> sentence with interpolation
  const rich = <Trans>Hello {{ name }}, you have {{ count }} items</Trans>;

  return (
    <section aria-label={t("cart.title")}>
      <p>{greeting}</p>
      <p>{summary}</p>
      <p>{i18n.t("cart.greeting", { name })}</p>
      <p>{safe}</p>
      <p>{label}</p>
      {line}
      {rich}
      <Link>{t("cart.continue")}</Link>
    </section>
  );
}`;

export const ESLINT_CONFIG_TEXT = `// eslint.config.js (flat config) - catches common i18n concatenation patterns
// This covers call-level cases; JSX sibling fragments are checked by the browser linter
// and by i18next-cli lint (lint.checkConcatenation).
export default [
  {
    files: ["**/*.{js,jsx,ts,tsx}"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "BinaryExpression[operator='+'] CallExpression[callee.name='t']",
          message: "Do not concatenate t() output with +. Use one key with placeholders.",
        },
        {
          selector: "BinaryExpression[operator='+'] CallExpression[callee.property.name='t']",
          message: "Do not concatenate i18n.t() output with +. Use one key with placeholders.",
        },
        {
          selector: "TemplateLiteral CallExpression[callee.name='t']",
          message: "Do not place t() inside a template literal. Use one key with placeholders.",
        },
        {
          selector: "CallExpression[callee.name='t'] > BinaryExpression",
          message: "Do not build translation keys with +. Use a static key.",
        },
        {
          selector: "CallExpression[callee.name='t'] > TemplateLiteral",
          message:
            "Do not build translation keys with a template literal. Use a static key (static template keys can use a plain string literal).",
        },
      ],
    },
  },
];
`;

interface TemplateToken {
  start: number;
  end: number;
  exprRanges: [number, number][];
  staticHasWord: boolean;
  staticText: string;
}

interface CallSpan {
  start: number;
  end: number;
  firstArg: string;
  maskedFirstArg: string;
  keyKind: "string" | "template-dynamic" | "concat" | "other";
}

interface TransSpan {
  start: number;
  end: number;
  innerStart: number;
  innerEnd: number;
}

interface MaskResult {
  masked: string;
  templates: TemplateToken[];
}

const WORD_RE = /[\p{L}\p{N}]/u;

function maskSource(source: string): MaskResult {
  const n = source.length;
  const chars = source.split("");
  const templates: TemplateToken[] = [];

  const mask = (from: number, to: number) => {
    for (let i = from; i < to; i += 1) {
      if (chars[i] !== "\n" && chars[i] !== "\r") chars[i] = " ";
    }
  };

  const scanString = (start: number): number => {
    const quote = source[start];
    let i = start + 1;
    while (i < n) {
      const ch = source[i];
      if (ch === "\\") {
        i += 2;
        continue;
      }
      if (ch === quote) {
        mask(start + 1, i);
        return i + 1;
      }
      if (ch === "\n") {
        // Unterminated string: stop at line end so later lines still scan.
        mask(start + 1, i);
        return i;
      }
      i += 1;
    }
    mask(start + 1, n);
    return n;
  };

  const scanTemplate = (start: number): number => {
    let i = start + 1;
    let segmentStart = i;
    const exprRanges: [number, number][] = [];
    const staticParts: string[] = [];

    const closeSegment = (end: number) => {
      staticParts.push(source.slice(segmentStart, end));
      mask(segmentStart, end);
    };

    while (i < n) {
      const ch = source[i];
      if (ch === "\\") {
        i += 2;
        continue;
      }
      if (ch === "\u0060") {
        closeSegment(i);
        const end = i + 1;
        templates.push(buildTemplate(start, end, exprRanges, staticParts));
        return end;
      }
      if (ch === "$" && source[i + 1] === "{") {
        closeSegment(i);
        const exprStart = i + 2;
        const exprEnd = scanExpr(exprStart);
        exprRanges.push([exprStart, exprEnd]);
        i = exprEnd;
        if (source[i] === "}") i += 1;
        segmentStart = i;
        continue;
      }
      i += 1;
    }
    closeSegment(n);
    templates.push(buildTemplate(start, n, exprRanges, staticParts));
    return n;
  };

  const buildTemplate = (
    start: number,
    end: number,
    exprRanges: [number, number][],
    staticParts: string[],
  ): TemplateToken => {
    const staticText = staticParts.join("");
    return {
      start,
      end,
      exprRanges,
      staticText,
      staticHasWord: staticText.trim().length > 0,
    };
  };

  const scanExpr = (start: number): number => {
    let i = start;
    let depth = 0;
    while (i < n) {
      const ch = source[i];
      if (ch === "/" && source[i + 1] === "/") {
        let end = i + 2;
        while (end < n && source[end] !== "\n") end += 1;
        mask(i, end);
        i = end;
        continue;
      }
      if (ch === "/" && source[i + 1] === "*") {
        const close = source.indexOf("*/", i + 2);
        const end = close < 0 ? n : close + 2;
        mask(i, end);
        i = end;
        continue;
      }
      if (ch === '"' || ch === "'") {
        i = scanString(i);
        continue;
      }
      if (ch === "\u0060") {
        i = scanTemplate(i);
        continue;
      }
      if (ch === "{") depth += 1;
      else if (ch === "}") {
        if (depth === 0) return i;
        depth -= 1;
      }
      i += 1;
    }
    return n;
  };

  // Scan top-level code.
  let i = 0;
  while (i < n) {
    const ch = source[i];
    if (ch === "/" && source[i + 1] === "/") {
      let end = i + 2;
      while (end < n && source[end] !== "\n") end += 1;
      mask(i, end);
      i = end;
      continue;
    }
    if (ch === "/" && source[i + 1] === "*") {
      const close = source.indexOf("*/", i + 2);
      const end = close < 0 ? n : close + 2;
      mask(i, end);
      i = end;
      continue;
    }
    if (ch === '"' || ch === "'") {
      i = scanString(i);
      continue;
    }
    if (ch === "\u0060") {
      i = scanTemplate(i);
      continue;
    }
    i += 1;
  }

  return { masked: chars.join(""), templates };
}

function scanTemplatesAndStrings(masked: string): TransSpan[] {
  const spans: TransSpan[] = [];
  const openRe = /<Trans\b[^>]*>/g;
  for (const match of masked.matchAll(openRe)) {
    const openStart = match.index ?? 0;
    const openEnd = openStart + match[0].length;
    if (match[0].endsWith("/>")) continue;
    let depth = 1;
    const tokenRe = /<Trans\b[^>]*>|<\/Trans\s*>/g;
    tokenRe.lastIndex = openEnd;
    let closeStart = -1;
    let closeEnd = -1;
    for (let found = tokenRe.exec(masked); found; found = tokenRe.exec(masked)) {
      if (found[0].startsWith("</")) depth -= 1;
      else if (!found[0].endsWith("/>")) depth += 1;
      if (depth === 0) {
        closeStart = found.index;
        closeEnd = found.index + found[0].length;
        break;
      }
    }
    if (closeStart >= 0) {
      spans.push({ start: openStart, end: closeEnd, innerStart: openEnd, innerEnd: closeStart });
    }
  }
  return spans;
}

function findCallSpans(source: string, masked: string): CallSpan[] {
  const spans: CallSpan[] = [];
  const callRe = /(?:i18n\s*\.\s*t|translate|\$t|t)\s*\(/g;
  for (const match of masked.matchAll(callRe)) {
    const start = match.index ?? 0;
    const matched = match[0];
    const prev = start > 0 ? masked[start - 1] : "";
    const isNamespaced = matched.startsWith("i18n");
    const isDollar = matched.startsWith("$");
    const isTranslate = matched.startsWith("translate");
    if (!isNamespaced) {
      if (isDollar || isTranslate) {
        if (/[\w$]/.test(prev)) continue;
      } else if (/[\w$.]/.test(prev)) {
        continue;
      }
    }
    const openParen = start + matched.length - 1;
    let depth = 0;
    let closeParen = -1;
    for (let i = openParen; i < masked.length; i += 1) {
      const ch = masked[i];
      if (ch === "(") depth += 1;
      else if (ch === ")") {
        depth -= 1;
        if (depth === 0) {
          closeParen = i;
          break;
        }
      }
    }
    if (closeParen < 0) continue;

    let argEnd = closeParen;
    let parenDepth = 0;
    let bracketDepth = 0;
    let braceDepth = 0;
    for (let i = openParen + 1; i < closeParen; i += 1) {
      const ch = masked[i];
      if (ch === "(") parenDepth += 1;
      else if (ch === ")") parenDepth = Math.max(0, parenDepth - 1);
      else if (ch === "[") bracketDepth += 1;
      else if (ch === "]") bracketDepth = Math.max(0, bracketDepth - 1);
      else if (ch === "{") braceDepth += 1;
      else if (ch === "}") braceDepth = Math.max(0, braceDepth - 1);
      else if (ch === "," && parenDepth === 0 && bracketDepth === 0 && braceDepth === 0) {
        argEnd = i;
        break;
      }
    }
    const firstArg = source.slice(openParen + 1, argEnd).trim();
    const maskedFirstArg = masked.slice(openParen + 1, argEnd).trim();

    let keyKind: CallSpan["keyKind"] = "other";
    if (firstArg.startsWith("\u0060") && firstArg.endsWith("\u0060")) {
      keyKind = firstArg.includes("${") ? "template-dynamic" : "string";
    } else if (
      (firstArg.startsWith('"') && firstArg.endsWith('"')) ||
      (firstArg.startsWith("'") && firstArg.endsWith("'"))
    ) {
      keyKind = isSingleStringLiteral(masked.slice(openParen + 1, argEnd)) ? "string" : "other";
    } else if (hasTopLevelPlus(masked.slice(openParen + 1, argEnd))) {
      keyKind = "concat";
    }

    spans.push({ start, end: closeParen + 1, firstArg, maskedFirstArg, keyKind });
  }
  return spans;
}

function isSingleStringLiteral(maskedSlice: string): boolean {
  const trimmed = maskedSlice.trim();
  if (trimmed.length < 2) return false;
  const quote = trimmed[0];
  if ((quote !== '"' && quote !== "'") || trimmed[trimmed.length - 1] !== quote) return false;
  return !trimmed.slice(1, -1).includes(quote);
}

function hasTopLevelPlus(maskedSlice: string): boolean {
  let paren = 0;
  let bracket = 0;
  let brace = 0;
  for (const ch of maskedSlice) {
    if (ch === "(") paren += 1;
    else if (ch === ")") paren = Math.max(0, paren - 1);
    else if (ch === "[") bracket += 1;
    else if (ch === "]") bracket = Math.max(0, bracket - 1);
    else if (ch === "{") brace += 1;
    else if (ch === "}") brace = Math.max(0, brace - 1);
    else if (ch === "+" && paren === 0 && bracket === 0 && brace === 0) return true;
  }
  return false;
}

function buildLineStarts(source: string): number[] {
  const starts = [0];
  for (let i = 0; i < source.length; i += 1) {
    if (source[i] === "\n") starts.push(i + 1);
  }
  return starts;
}

function positionAt(starts: number[], index: number): { line: number; column: number } {
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (starts[mid] <= index) low = mid;
    else high = mid - 1;
  }
  return { line: low + 1, column: index - starts[low] + 1 };
}

function lineTextAt(source: string, starts: number[], line: number): string {
  const start = starts[line - 1] ?? 0;
  const end = line < starts.length ? starts[line] - 1 : source.length;
  return source.slice(start, end).replace(/\r$/, "");
}

function nextNonWs(masked: string, from: number): number {
  let i = from;
  while (i < masked.length && /\s/.test(masked[i])) i += 1;
  return i;
}

function prevNonWs(masked: string, from: number): number {
  let i = from;
  while (i >= 0 && /\s/.test(masked[i])) i -= 1;
  return i;
}

function findMatchingBraceForward(masked: string, open: number): number {
  let depth = 0;
  for (let i = open; i < masked.length; i += 1) {
    const ch = masked[i];
    if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function findMatchingBraceBackward(masked: string, close: number): number {
  let depth = 0;
  for (let i = close; i >= 0; i -= 1) {
    const ch = masked[i];
    if (ch === "}") depth += 1;
    else if (ch === "{") {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

interface NodeRange {
  start: number;
  end: number;
  /** Boundary used to scan siblings before the node (wrapper `{` for t(), span start for <Trans>). */
  before: number;
  /** Boundary used to scan siblings after the node. */
  after: number;
  key: number;
  kind: "call" | "trans";
}

interface SiblingHit {
  kind: "translation" | "expression" | "text" | "element";
  at: number;
}

function containsTranslation(
  from: number,
  to: number,
  calls: CallSpan[],
  trans: TransSpan[],
): boolean {
  return (
    calls.some((call) => call.start >= from && call.start < to) ||
    trans.some((span) => span.start >= from && span.start < to)
  );
}

function nextSibling(
  source: string,
  masked: string,
  fromIndex: number,
  calls: CallSpan[],
  trans: TransSpan[],
): SiblingHit | null {
  let idx = nextNonWs(masked, fromIndex);
  while (idx < masked.length) {
    const ch = masked[idx];
    if (ch === "{") {
      const close = findMatchingBraceForward(masked, idx);
      if (close < 0) return null;
      const inner = masked.slice(idx + 1, close);
      if (!inner.trim()) {
        idx = nextNonWs(masked, close + 1);
        continue;
      }
      if (containsTranslation(idx + 1, close, calls, trans))
        return { kind: "translation", at: idx };
      return { kind: "expression", at: idx };
    }
    if (ch === "<") {
      if (masked[idx + 1] === "/") return null;
      if (/^<Trans\b/.test(masked.slice(idx, idx + 8))) return { kind: "translation", at: idx };
      return { kind: "element", at: idx };
    }
    if (ch === "}" || ch === ">" || ch === ";") return null;
    let end = idx;
    while (end < masked.length && !/[{}<>;]/.test(masked[end])) end += 1;
    const text = source.slice(idx, end);
    if (WORD_RE.test(text)) {
      const lead = text.search(/\S/);
      return { kind: "text", at: idx + Math.max(0, lead) };
    }
    idx = nextNonWs(masked, end);
  }
  return null;
}

function prevSibling(
  source: string,
  masked: string,
  beforeIndex: number,
  calls: CallSpan[],
  trans: TransSpan[],
): SiblingHit | null {
  let idx = prevNonWs(masked, beforeIndex);
  while (idx >= 0) {
    const ch = masked[idx];
    if (ch === "}") {
      const open = findMatchingBraceBackward(masked, idx);
      if (open < 0) return null;
      const inner = masked.slice(open + 1, idx);
      if (!inner.trim()) {
        idx = prevNonWs(masked, open - 1);
        continue;
      }
      if (containsTranslation(open + 1, idx, calls, trans))
        return { kind: "translation", at: open };
      return { kind: "expression", at: open };
    }
    if (ch === ">") {
      const before = masked.slice(Math.max(0, idx - 24), idx + 1);
      if (/<\/Trans\s*>$/.test(before)) {
        const start = masked.lastIndexOf("<", idx);
        return { kind: "translation", at: start };
      }
      return null;
    }
    if (/[<{};()=,]/.test(ch)) return null;
    let start = idx;
    while (start >= 0 && !/[<{}>;()=\n]/.test(masked[start])) start -= 1;
    const text = source.slice(start + 1, idx + 1);
    if (WORD_RE.test(text)) {
      const lead = text.search(/\S/);
      return { kind: "text", at: start + 1 + Math.max(0, lead) };
    }
    idx = prevNonWs(masked, start);
  }
  return null;
}

function analyzeJsxSiblings(
  source: string,
  masked: string,
  calls: CallSpan[],
  trans: TransSpan[],
): { rule: RuleId; index: number; side: "before" | "after"; kind: SiblingHit["kind"] }[] {
  const results: {
    rule: RuleId;
    index: number;
    side: "before" | "after";
    kind: SiblingHit["kind"];
  }[] = [];
  const nodes: NodeRange[] = [];

  for (const span of trans) {
    nodes.push({
      start: span.start,
      end: span.end,
      before: span.start,
      after: span.end,
      key: span.start,
      kind: "trans",
    });
  }

  for (const call of calls) {
    const open = prevNonWs(masked, call.start - 1);
    if (open < 0 || masked[open] !== "{") continue;
    const close = nextNonWs(masked, call.end);
    if (close >= masked.length || masked[close] !== "}") continue;
    const ctx = prevNonWs(masked, open - 1);
    if (ctx < 0) continue;
    const ctxChar = masked[ctx];
    const isJsxContext =
      (ctxChar === ">" && masked[ctx - 1] !== "=") ||
      WORD_RE.test(ctxChar) ||
      ctxChar === "}" ||
      ctxChar === "<";
    if (!isJsxContext) continue;
    nodes.push({
      start: open,
      end: close + 1,
      before: open,
      after: close + 1,
      key: open,
      kind: "call",
    });
  }

  for (const node of nodes) {
    const before = prevSibling(source, masked, node.before - 1, calls, trans);
    const after = nextSibling(source, masked, node.after, calls, trans);
    if (before && before.kind !== "element" && before.kind !== "translation") {
      results.push({
        rule: "jsx-fragment-siblings",
        index: before.at,
        side: "before",
        kind: before.kind,
      });
    }
    if (after && after.kind !== "element") {
      results.push({
        rule: "jsx-fragment-siblings",
        index: after.at,
        side: "after",
        kind: after.kind,
      });
    }
  }
  return results;
}

function snippetForLine(source: string, starts: number[], line: number): string {
  const text = lineTextAt(source, starts, line).trim();
  if (text.length <= 200) return text;
  return `${text.slice(0, 197)}...`;
}

function buildReportText(
  findings: LintDiagnostic[],
  stats: LintStats,
  scannedLines: number,
): string {
  const lines: string[] = [];
  if (findings.length === 0) {
    lines.push("No concatenated translation strings found.");
    lines.push(
      `Scanned ${scannedLines.toLocaleString("en-US")} lines, ${stats.translationCalls} translation call${stats.translationCalls === 1 ? "" : "s"}, and ${stats.transComponents} <Trans> block${stats.transComponents === 1 ? "" : "s"}.`,
    );
    lines.push("");
    lines.push(
      "Pattern-based scan: t(), i18n.t(), translate(), $t(), template literals, and <Trans> siblings.",
    );
    return lines.join("\n");
  }

  lines.push(
    `i18n concatenation report - ${findings.length} finding${findings.length === 1 ? "" : "s"} in ${scannedLines.toLocaleString("en-US")} lines`,
  );
  lines.push(
    `${stats.translationCalls} translation call${stats.translationCalls === 1 ? "" : "s"}, ${stats.transComponents} <Trans> block${stats.transComponents === 1 ? "" : "s"}`,
  );
  lines.push("");

  for (const finding of findings) {
    lines.push(`error  L${finding.line}:${finding.column}  ${finding.rule}  ${finding.message}`);
    if (finding.snippet) lines.push(`       ${finding.snippet}`);
    lines.push(`       Fix: ${finding.hint}`);
  }

  lines.push("");
  lines.push("Rule summary:");
  for (const rule of Object.keys(RULE_INFO) as RuleId[]) {
    if (stats.byRule[rule] > 0) {
      lines.push(`  ${rule}: ${stats.byRule[rule]}`);
    }
  }
  lines.push("");
  lines.push(
    "Pattern-based scanner, not a full JSX parser. Lines with eslint-disable or i18n-concat-ignore are skipped.",
  );
  return lines.join("\n");
}

export function lintI18nSource(source: string): LintResult {
  if (!source.trim()) {
    return {
      ok: false,
      error: "Paste a React, JSX, or TSX file first, or click Load Example.",
    };
  }
  if (source.length > MAX_SOURCE_CHARS) {
    return {
      ok: false,
      error: `The source is ${source.length.toLocaleString("en-US")} characters; keep it under ${MAX_SOURCE_CHARS.toLocaleString("en-US")}.`,
    };
  }

  const { masked, templates } = maskSource(source);
  const calls = findCallSpans(source, masked);
  const trans = scanTemplatesAndStrings(masked);
  const starts = buildLineStarts(source);
  const lineCount = starts.length;

  const rawFindings: { rule: RuleId; index: number; message: string; hint: string }[] = [];

  // Rule 1: dynamic translation keys.
  for (const call of calls) {
    if (call.keyKind === "concat") {
      rawFindings.push({
        rule: "dynamic-key-concat",
        index: call.start,
        message: `Translation key "${call.firstArg.slice(0, 48)}" is built with + concatenation.`,
        hint: RULE_INFO["dynamic-key-concat"].hint,
      });
    } else if (call.keyKind === "template-dynamic") {
      rawFindings.push({
        rule: "dynamic-key-concat",
        index: call.start,
        message: "Translation key is built from a dynamic template literal.",
        hint: RULE_INFO["dynamic-key-concat"].hint,
      });
    }
  }

  // Rule 2: translated call concatenated with + on either side.
  for (const call of calls) {
    const before = prevNonWs(masked, call.start - 1);
    const after = nextNonWs(masked, call.end);
    const hasPlus =
      (before >= 0 && masked[before] === "+") || (after < masked.length && masked[after] === "+");
    if (hasPlus) {
      rawFindings.push({
        rule: "concat-plus",
        index: call.start,
        message: `Translated call concatenated with +: ${call.firstArg.slice(0, 60)}`,
        hint: RULE_INFO["concat-plus"].hint,
      });
    }
  }

  // Rule 3: template literal mixing translated calls with static text or other calls.
  const sortedTemplates = [...templates].sort((a, b) => a.end - a.start - (b.end - b.start));
  const assignedTemplates = new Map<number, number[]>();
  for (const call of calls) {
    for (const template of sortedTemplates) {
      if (template.exprRanges.some(([from, to]) => call.start >= from && call.start < to)) {
        const list = assignedTemplates.get(template.start) ?? [];
        list.push(call.start);
        assignedTemplates.set(template.start, list);
        break;
      }
    }
  }
  for (const template of templates) {
    const inTemplate = assignedTemplates.get(template.start) ?? [];
    if (inTemplate.length === 0) continue;
    if (inTemplate.length >= 2) {
      rawFindings.push({
        rule: "template-literal-concat",
        index: template.start,
        message: "Template literal concatenates multiple translated calls.",
        hint: RULE_INFO["template-literal-concat"].hint,
      });
    } else if (template.staticHasWord) {
      rawFindings.push({
        rule: "template-literal-concat",
        index: template.start,
        message: `Template literal mixes a translated call with static text: "${template.staticText.trim().slice(0, 40)}".`,
        hint: RULE_INFO["template-literal-concat"].hint,
      });
    }
  }

  // Rule 4: <Trans> inner concatenation or nested translation call.
  for (const span of trans) {
    const innerMasked = masked.slice(span.innerStart, span.innerEnd);
    const nestedCall = calls.some(
      (call) => call.start >= span.innerStart && call.start < span.innerEnd,
    );
    if (nestedCall) {
      rawFindings.push({
        rule: "trans-concat",
        index: span.start,
        message: "<Trans> contains a nested translation call.",
        hint: RULE_INFO["trans-concat"].hint,
      });
    } else if (innerMasked.includes("+")) {
      rawFindings.push({
        rule: "trans-concat",
        index: span.start,
        message: "<Trans> children concatenate strings with +.",
        hint: RULE_INFO["trans-concat"].hint,
      });
    }
  }

  // Rule 5: JSX sibling fragments around t() calls and <Trans> blocks.
  const siblingHits = analyzeJsxSiblings(source, masked, calls, trans);
  for (const hit of siblingHits) {
    const message =
      hit.kind === "text"
        ? "Translated text is split from surrounding JSX text."
        : hit.kind === "expression"
          ? "Translated text is mixed with a separate JSX expression."
          : "Adjacent translated fragments render as separate JSX siblings.";
    rawFindings.push({
      rule: "jsx-fragment-siblings",
      index: hit.index,
      message: `${message} (${hit.side} sibling)`,
      hint: RULE_INFO["jsx-fragment-siblings"].hint,
    });
  }

  // Deduplicate by rule + position and skip ignored lines.
  const seen = new Set<string>();
  const findings: LintDiagnostic[] = [];
  const byRule: Record<RuleId, number> = {
    "concat-plus": 0,
    "template-literal-concat": 0,
    "jsx-fragment-siblings": 0,
    "trans-concat": 0,
    "dynamic-key-concat": 0,
  };

  for (const raw of rawFindings) {
    const pos = positionAt(starts, raw.index);
    const key = `${raw.rule}:${pos.line}:${pos.column}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const lineText = lineTextAt(source, starts, pos.line);
    if (/eslint-disable|i18n-concat-ignore/.test(lineText)) continue;
    const endPos = positionAt(starts, Math.min(raw.index + 1, source.length));
    findings.push({
      rule: raw.rule,
      severity: "error",
      line: pos.line,
      column: pos.column,
      endLine: endPos.line,
      endColumn: endPos.column,
      message: raw.message,
      hint: raw.hint,
      snippet: snippetForLine(source, starts, pos.line),
    });
    byRule[raw.rule] += 1;
  }

  findings.sort((a, b) => a.line - b.line || a.column - b.column || a.rule.localeCompare(b.rule));

  const stats: LintStats = {
    lines: lineCount,
    findings: findings.length,
    translationCalls: calls.length,
    transComponents: trans.length,
    byRule,
  };

  const reportText = buildReportText(findings, stats, lineCount);
  const jsonText = JSON.stringify(
    {
      file: "input",
      summary: stats,
      diagnostics: findings,
    },
    null,
    2,
  );

  return {
    ok: true,
    findings,
    reportText,
    jsonText,
    eslintConfigText: ESLINT_CONFIG_TEXT,
    stats,
  };
}
