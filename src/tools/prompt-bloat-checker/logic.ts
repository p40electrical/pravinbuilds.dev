/**
 * Pure prompt-bloat analysis for rule files (.cursorrules, AGENTS.md, CLAUDE.md)
 * and agent harness system prompts.
 * No React, DOM, or network imports so the same code runs in tests and the tab.
 */

export type FindingLevel = "error" | "warning" | "info";
export type BloatLabel = "empty" | "tidy" | "moderate" | "heavy";

/** Coarse estimate: one token is about four characters of English prompt text. */
export const CHARS_PER_TOKEN = 4;

export function estimateTokens(text: string): number {
  if (!text.trim()) return 0;
  return Math.ceil(text.length / CHARS_PER_TOKEN);
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export type RuleKind = "bullet" | "paragraph";

export interface RuleInfo {
  id: string;
  line: number;
  endLine: number;
  kind: RuleKind;
  section: string;
  text: string;
  characters: number;
  words: number;
  tokens: number;
  intents: string[];
}

export interface CodeBlockInfo {
  id: string;
  line: number;
  endLine: number;
  lines: number;
  language: string;
  tokens: number;
}

export interface CommentBlockInfo {
  line: number;
  endLine: number;
  lines: number;
  text: string;
  tokens: number;
}

export interface BloatFinding {
  id: string;
  code: string;
  level: FindingLevel;
  line: number;
  endLine?: number;
  message: string;
  suggestion: string;
  tokens: number;
  relatedLines?: number[];
  phrases?: string[];
}

export interface RuleCluster {
  id: string;
  category: string;
  label: string;
  ruleLines: number[];
  tokens: number;
  tokensSaved: number;
}

export interface ContextBudget {
  windowTokens: number;
  sharePercent: number;
}

export interface BloatSummary {
  characters: number;
  words: number;
  lines: number;
  estimatedTokens: number;
  ruleCount: number;
  codeBlockCount: number;
  duplicateCount: number;
  nearDuplicateCount: number;
  conflictCount: number;
  fillerRuleCount: number;
  clusterCount: number;
  longRuleCount: number;
  embeddedBlockCount: number;
  commentedBlockCount: number;
  duplicateTokens: number;
  fillerTokens: number;
  clusterTokens: number;
  potentialSavingsTokens: number;
  bloatIndex: number;
  bloatLabel: BloatLabel;
}

export interface PromptBloatAnalysis {
  ok: boolean;
  summary: BloatSummary;
  rules: RuleInfo[];
  codeBlocks: CodeBlockInfo[];
  findings: BloatFinding[];
  clusters: RuleCluster[];
  budgets: ContextBudget[];
  notes: string[];
  headline: string;
}

export interface ParsedPrompt {
  rules: Array<{
    line: number;
    endLine: number;
    kind: RuleKind;
    section: string;
    text: string;
  }>;
  codeBlocks: CodeBlockInfo[];
  comments: CommentBlockInfo[];
  lines: number;
  truncated: boolean;
  unclosedFence: boolean;
}

const MAX_RULES = 500;
const NEAR_DUPLICATE_RULE_CAP = 400;
const LONG_RULE_TOKENS = 120;
const EMBEDDED_BLOCK_TOKENS = 80;
const EMBEDDED_BLOCK_LINES = 12;
const BUDGET_WINDOWS = [8000, 32000, 128000, 200000];

interface PendingRule {
  line: number;
  endLine: number;
  kind: RuleKind;
  section: string;
  parts: string[];
}

interface PendingFence {
  marker: "```" | "~~~";
  line: number;
  language: string;
  content: string[];
  lines: number;
}

function joinParts(parts: string[]): string {
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

function findHtmlCommentEnd(line: string): { index: number; length: number } | null {
  const normal = line.indexOf("-->");
  const bang = line.indexOf("--!>");
  if (normal === -1 && bang === -1) return null;
  if (normal !== -1 && (bang === -1 || normal < bang)) return { index: normal, length: 3 };
  return { index: bang, length: 4 };
}

export function parsePrompt(input: string): ParsedPrompt {
  const normalized = input.replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  const rules: ParsedPrompt["rules"] = [];
  const codeBlocks: CodeBlockInfo[] = [];
  const comments: CommentBlockInfo[] = [];

  let section = "";
  let pendingRule: PendingRule | null = null;
  let pendingFence: PendingFence | null = null;
  let pendingComment: { line: number; endLine: number; parts: string[] } | null = null;
  let truncated = false;
  let unclosedFence = false;

  const flushRule = () => {
    if (!pendingRule) return;
    const text = joinParts(pendingRule.parts);
    if (text) {
      if (rules.length < MAX_RULES) {
        rules.push({
          line: pendingRule.line,
          endLine: pendingRule.endLine,
          kind: pendingRule.kind,
          section: pendingRule.section,
          text,
        });
      } else {
        truncated = true;
      }
    }
    pendingRule = null;
  };

  const flushComment = () => {
    if (!pendingComment) return;
    const text = joinParts(pendingComment.parts);
    if (text) {
      const lineCount = pendingComment.endLine - pendingComment.line + 1;
      comments.push({
        line: pendingComment.line,
        endLine: pendingComment.endLine,
        lines: lineCount,
        text,
        tokens: estimateTokens(text),
      });
    }
    pendingComment = null;
  };

  for (let index = 0; index < lines.length; index += 1) {
    const rawLine = lines[index];
    const lineNumber = index + 1;

    if (pendingFence) {
      const closing = rawLine.match(/^\s*(```|~~~)\s*$/);
      if (closing && closing[1] === pendingFence.marker) {
        const body = pendingFence.content.join("\n");
        const startLine = pendingFence.line;
        const endLine = lineNumber;
        codeBlocks.push({
          id: `code-${startLine}`,
          line: startLine,
          endLine,
          lines: pendingFence.lines,
          language: pendingFence.language,
          tokens: estimateTokens(body),
        });
        pendingFence = null;
      } else {
        pendingFence.content.push(rawLine);
        pendingFence.lines += 1;
      }
      continue;
    }

    const fenceOpen = rawLine.match(/^\s*(```+|~~~+)\s*([\w+-]*)\s*$/);
    if (fenceOpen) {
      flushRule();
      flushComment();
      const marker = fenceOpen[1].startsWith("~") ? "~~~" : "```";
      pendingFence = {
        marker,
        line: lineNumber,
        language: fenceOpen[2] || "",
        content: [],
        lines: 0,
      };
      continue;
    }

    if (pendingComment) {
      pendingComment.endLine = lineNumber;
      const end = findHtmlCommentEnd(rawLine);
      if (end) {
        const before = rawLine.slice(0, end.index).trim();
        if (before) pendingComment.parts.push(before);
        flushComment();
      } else {
        pendingComment.parts.push(rawLine.trim());
      }
      continue;
    }

    if (/^\s*<!--/.test(rawLine)) {
      flushRule();
      const start = rawLine.replace(/^\s*<!--/, "");
      const end = findHtmlCommentEnd(start);
      if (end) {
        const inner = start.slice(0, end.index).trim();
        pendingComment = { line: lineNumber, endLine: lineNumber, parts: [inner] };
        flushComment();
      } else {
        pendingComment = {
          line: lineNumber,
          endLine: lineNumber,
          parts: [start.trim()],
        };
      }
      continue;
    }

    if (/^\s*\/\//.test(rawLine)) {
      flushRule();
      pendingComment = {
        line: lineNumber,
        endLine: lineNumber,
        parts: [rawLine.replace(/^\s*\/\//, "").trim()],
      };
      flushComment();
      continue;
    }

    const heading = rawLine.match(/^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/);
    if (heading) {
      flushRule();
      section = heading[1].trim();
      continue;
    }

    if (/^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/.test(rawLine)) {
      flushRule();
      continue;
    }

    if (!rawLine.trim()) {
      flushRule();
      continue;
    }

    const bullet = rawLine.match(/^(\s*)(?:[-*+]|\d+[.)])\s+(.*)$/);
    if (bullet) {
      flushRule();
      pendingRule = {
        line: lineNumber,
        endLine: lineNumber,
        kind: "bullet",
        section,
        parts: [bullet[2].trim()],
      };
      continue;
    }

    if (pendingRule && /^\s+/.test(rawLine)) {
      pendingRule.parts.push(rawLine.trim());
      pendingRule.endLine = lineNumber;
      continue;
    }

    if (pendingRule) {
      flushRule();
    }

    if (!pendingRule) {
      pendingRule = {
        line: lineNumber,
        endLine: lineNumber,
        kind: "paragraph",
        section,
        parts: [rawLine.trim()],
      };
    }
  }

  if (pendingFence) {
    unclosedFence = true;
    const body = pendingFence.content.join("\n");
    codeBlocks.push({
      id: `code-${pendingFence.line}`,
      line: pendingFence.line,
      endLine: lines.length,
      lines: pendingFence.lines,
      language: pendingFence.language,
      tokens: estimateTokens(body),
    });
  }
  flushRule();
  flushComment();

  while (lines.length > 0 && !lines[lines.length - 1].trim()) lines.pop();

  return {
    rules,
    codeBlocks,
    comments,
    lines: lines.length,
    truncated,
    unclosedFence,
  };
}

const STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "or",
  "but",
  "to",
  "of",
  "in",
  "on",
  "for",
  "with",
  "is",
  "are",
  "be",
  "been",
  "being",
  "it",
  "this",
  "that",
  "these",
  "those",
  "you",
  "your",
  "yours",
  "we",
  "our",
  "they",
  "them",
  "their",
  "its",
  "as",
  "at",
  "by",
  "from",
  "if",
  "then",
  "than",
  "so",
  "will",
  "would",
  "should",
  "can",
  "could",
  "may",
  "might",
  "must",
  "shall",
  "do",
  "does",
  "did",
  "doing",
  "done",
  "always",
  "never",
  "not",
  "dont",
  "don",
  "avoid",
  "please",
  "make",
  "sure",
  "remember",
  "try",
  "just",
  "simply",
  "really",
  "very",
  "basically",
  "also",
  "into",
  "when",
  "while",
  "all",
  "any",
  "each",
  "every",
  "ensure",
  "consider",
  "need",
  "needs",
  "shouldn",
  "mustn",
]);

const NEGATION_RE =
  /\b(never|do not|don't|dont|avoid|must not|should not|shouldn't|no longer|not)\b/i;

function stem(word: string): string {
  if (word.length > 4 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  return word;
}

export function normalizeRuleText(text: string): string {
  return text
    .toLowerCase()
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\*\*|__|[*_>#]/g, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function significantTokens(normalized: string): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  for (const word of normalized.split(" ")) {
    if (word.length < 2 || STOP_WORDS.has(word)) continue;
    const stemmed = stem(word);
    if (seen.has(stemmed)) continue;
    seen.add(stemmed);
    result.push(stemmed);
  }
  return result;
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const token of a) {
    if (b.has(token)) intersection += 1;
  }
  return intersection / (a.size + b.size - intersection);
}

function overlapCoefficient(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const token of a) {
    if (b.has(token)) intersection += 1;
  }
  return intersection / Math.min(a.size, b.size);
}

function intersectionSize(a: Set<string>, b: Set<string>): number {
  let count = 0;
  for (const token of a) {
    if (b.has(token)) count += 1;
  }
  return count;
}

export interface IntentCategory {
  id: string;
  label: string;
  pattern: RegExp;
  advice: string;
}

export const INTENT_CATEGORIES: IntentCategory[] = [
  {
    id: "testing",
    label: "testing",
    pattern: /\b(tests?|testing|vitest|jest|pytest|playwright|e2e|specs?)\b/i,
    advice: "Keep one rule that says when to write tests and which command to run.",
  },
  {
    id: "formatting",
    label: "formatting and lint",
    pattern:
      /\b(format|formatter|formatting|lint|linter|biome|eslint|prettier|indent|indentation|quotes?)\b/i,
    advice: "Let the formatter config enforce style and keep one short rule about running it.",
  },
  {
    id: "git",
    label: "git and commits",
    pattern: /\b(commits?|git|branch|branches|push|pull request|merge|rebase)\b/i,
    advice: "Merge branch, commit, and PR rules into one workflow block.",
  },
  {
    id: "package",
    label: "package manager",
    pattern: /\b(pnpm|npm|yarn|bun|dependenc(?:y|ies)|package(?:\.json)?)\b/i,
    advice:
      "State the package manager once; the packageManager field in package.json is the other source of truth.",
  },
  {
    id: "reading",
    label: "reading before editing",
    pattern:
      /\b(read|re-read|inspect|explore|search|open (?:the )?files?|existing (?:code|files?))\b/i,
    advice: "One rule that says to read related files before editing is enough.",
  },
  {
    id: "scope",
    label: "scope control",
    pattern:
      /\b(scope|minimal|do not refactor|only (?:make|change)|ask before|confirm before|unrelated (?:files|changes))\b/i,
    advice:
      "Combine scope limits into one sentence so the agent does not get three versions of the same limit.",
  },
  {
    id: "security",
    label: "secrets and security",
    pattern: /\b(secrets?|credentials?|api[ -]?keys?|\.env|auth(?:entication)?)\b/i,
    advice: "Keep one security rule; repeated warnings get easier to skim past.",
  },
];

function detectIntents(text: string): string[] {
  return INTENT_CATEGORIES.filter((category) => category.pattern.test(text)).map(
    (category) => category.id,
  );
}

interface FillerPattern {
  phrase: string;
  note: string;
  regex: RegExp;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const FILLER_PHRASE_DEFS: Array<{ phrase: string; note: string }> = [
  { phrase: "you are an expert", note: "persona preamble" },
  { phrase: "you are a helpful", note: "persona preamble" },
  { phrase: "you are a senior", note: "persona preamble" },
  { phrase: "as an ai", note: "model disclaimer" },
  { phrase: "as a large language model", note: "model disclaimer" },
  { phrase: "act as a", note: "persona preamble" },
  { phrase: "make sure to", note: "wordy modal" },
  { phrase: "make sure you", note: "wordy modal" },
  { phrase: "be sure to", note: "wordy modal" },
  { phrase: "remember to", note: "wordy modal" },
  { phrase: "don't forget to", note: "wordy modal" },
  { phrase: "try to", note: "hedge" },
  { phrase: "it is important to", note: "wordy preface" },
  { phrase: "it's important to", note: "wordy preface" },
  { phrase: "keep in mind that", note: "wordy preface" },
  { phrase: "note that", note: "wordy preface" },
  { phrase: "think step by step", note: "process boilerplate" },
  { phrase: "take a deep breath", note: "process boilerplate" },
  { phrase: "please", note: "polite filler" },
  { phrase: "carefully", note: "vague adverb" },
  { phrase: "thoroughly", note: "vague adverb" },
  { phrase: "properly", note: "vague adverb" },
  { phrase: "correctly", note: "vague adverb" },
  { phrase: "basically", note: "filler adverb" },
  { phrase: "really", note: "filler adverb" },
  { phrase: "simply", note: "filler adverb" },
  { phrase: "very", note: "filler adverb" },
];

export const FILLER_PATTERNS: FillerPattern[] = FILLER_PHRASE_DEFS.map((entry) => ({
  ...entry,
  regex: new RegExp(`\\b${escapeRegex(entry.phrase)}\\b`, "gi"),
}));

interface RawFinding {
  code: string;
  level: FindingLevel;
  line: number;
  endLine?: number;
  message: string;
  suggestion: string;
  tokens: number;
  relatedLines?: number[];
  phrases?: string[];
}

export function analyzePromptBloat(input: string): PromptBloatAnalysis {
  const parsed = parsePrompt(input);
  const normalizedInput = input.replace(/\r\n?/g, "\n");
  const trimmed = normalizedInput.trim();
  const characters = normalizedInput.length;
  const words = countWords(normalizedInput);
  const lines = parsed.lines;
  const estimatedTokens = estimateTokens(normalizedInput);

  const rules: RuleInfo[] = parsed.rules.map((rule, index) => ({
    id: `rule-${index + 1}`,
    line: rule.line,
    endLine: rule.endLine,
    kind: rule.kind,
    section: rule.section,
    text: rule.text,
    characters: rule.text.length,
    words: countWords(rule.text),
    tokens: estimateTokens(rule.text),
    intents: detectIntents(rule.text),
  }));

  const rawFindings: RawFinding[] = [];
  const rawClusters: Array<{
    category: string;
    label: string;
    ruleLines: number[];
    tokens: number;
    tokensSaved: number;
    advice: string;
  }> = [];
  const notes: string[] = [];
  const budgets: ContextBudget[] = BUDGET_WINDOWS.map((windowTokens) => ({
    windowTokens,
    sharePercent: Number(((estimatedTokens / windowTokens) * 100).toFixed(2)),
  }));

  if (!trimmed) {
    const emptySummary: BloatSummary = {
      characters: 0,
      words: 0,
      lines: 0,
      estimatedTokens: 0,
      ruleCount: 0,
      codeBlockCount: 0,
      duplicateCount: 0,
      nearDuplicateCount: 0,
      conflictCount: 0,
      fillerRuleCount: 0,
      clusterCount: 0,
      longRuleCount: 0,
      embeddedBlockCount: 0,
      commentedBlockCount: 0,
      duplicateTokens: 0,
      fillerTokens: 0,
      clusterTokens: 0,
      potentialSavingsTokens: 0,
      bloatIndex: 0,
      bloatLabel: "empty",
    };
    return {
      ok: true,
      summary: emptySummary,
      rules: [],
      codeBlocks: [],
      findings: [],
      clusters: [],
      budgets: BUDGET_WINDOWS.map((windowTokens) => ({ windowTokens, sharePercent: 0 })),
      notes: [
        "Paste a .cursorrules file, AGENTS.md, CLAUDE.md, an .mdc rule, or a system prompt to audit it.",
      ],
      headline: "Waiting for a rules file or system prompt.",
    };
  }

  const normalizedTexts = rules.map((rule) => normalizeRuleText(rule.text));
  const tokenSets = normalizedTexts.map((text) => new Set(significantTokens(text)));
  const polarities = rules.map((rule) => NEGATION_RE.test(rule.text));

  let duplicateCount = 0;
  let nearDuplicateCount = 0;
  let conflictCount = 0;
  let duplicateTokens = 0;
  let nearDuplicateTokens = 0;
  let fillerRuleCount = 0;
  let fillerTokens = 0;
  let longRuleCount = 0;
  let embeddedBlockCount = 0;
  let commentedBlockCount = 0;

  // Exact duplicates: same normalized text.
  const exactSeen = new Map<string, number>();
  const duplicateFlagged = new Set<number>();
  for (let index = 0; index < rules.length; index += 1) {
    const normalized = normalizedTexts[index];
    const tokenCount = tokenSets[index].size;
    if (normalized.length < 6 || tokenCount < 2) continue;
    const first = exactSeen.get(normalized);
    if (first === undefined) {
      exactSeen.set(normalized, index);
      continue;
    }
    duplicateFlagged.add(index);
    if (polarities[first] !== polarities[index]) {
      conflictCount += 1;
      rawFindings.push({
        code: "conflicting-rules",
        level: "warning",
        line: rules[index].line,
        message: `Possible conflict with line ${rules[first].line}: "${rules[index].text}" says the opposite of "${rules[first].text}".`,
        suggestion:
          "Keep one version of the rule and delete the other; contradictory instructions make agent behavior unpredictable.",
        tokens: rules[index].tokens,
        relatedLines: [rules[first].line],
      });
      continue;
    }
    duplicateCount += 1;
    duplicateTokens += rules[index].tokens;
    rawFindings.push({
      code: "duplicate-rule",
      level: "warning",
      line: rules[index].line,
      message: `Exact duplicate of the rule on line ${rules[first].line}: "${rules[index].text}".`,
      suggestion:
        "Delete the later copy. Every duplicate is loaded on each request and adds no new instruction.",
      tokens: rules[index].tokens,
      relatedLines: [rules[first].line],
    });
  }

  // Near duplicates and conflicts among non-identical rules.
  const scanLimit = Math.min(rules.length, NEAR_DUPLICATE_RULE_CAP);
  if (rules.length > NEAR_DUPLICATE_RULE_CAP) {
    notes.push(
      `Near-duplicate and conflict checks cover the first ${NEAR_DUPLICATE_RULE_CAP} rules; exact duplicates cover all ${rules.length}.`,
    );
  }
  const flagged = new Set<number>();
  for (let index = 0; index < scanLimit; index += 1) {
    if (duplicateFlagged.has(index)) continue;
    if (tokenSets[index].size < 3) continue;
    for (let earlier = 0; earlier < index; earlier += 1) {
      if (flagged.has(index)) break;
      if (duplicateFlagged.has(earlier)) continue;
      if (tokenSets[earlier].size < 3) continue;
      if (normalizedTexts[earlier] === normalizedTexts[index]) continue;
      const similarity = jaccard(tokenSets[earlier], tokenSets[index]);
      const overlap = overlapCoefficient(tokenSets[earlier], tokenSets[index]);
      const shared = intersectionSize(tokenSets[earlier], tokenSets[index]);
      const matched = similarity >= 0.78 || (overlap >= 0.85 && shared >= 3);
      if (!matched) continue;
      if (polarities[earlier] !== polarities[index]) {
        conflictCount += 1;
        flagged.add(index);
        rawFindings.push({
          code: "conflicting-rules",
          level: "warning",
          line: rules[index].line,
          message: `Possible conflict with line ${rules[earlier].line}: "${rules[index].text}" says the opposite of "${rules[earlier].text}".`,
          suggestion:
            "Keep one version of the rule and delete the other; contradictory instructions make agent behavior unpredictable.",
          tokens: rules[index].tokens,
          relatedLines: [rules[earlier].line],
        });
        break;
      }
      if (similarity < 0.78 && shared < 4) continue;
      nearDuplicateCount += 1;
      const saved = Math.floor(rules[index].tokens / 2);
      nearDuplicateTokens += saved;
      flagged.add(index);
      rawFindings.push({
        code: "near-duplicate-rule",
        level: "info",
        line: rules[index].line,
        message: `Near-duplicate of line ${rules[earlier].line} (${Math.round(similarity * 100)}% token overlap): "${rules[index].text}".`,
        suggestion: "Merge both rules into one tighter sentence and delete the weaker copy.",
        tokens: rules[index].tokens,
        relatedLines: [rules[earlier].line],
      });
      break;
    }
  }

  // Filler phrases.
  for (let index = 0; index < rules.length; index += 1) {
    const hits: string[] = [];
    let matchedChars = 0;
    for (const filler of FILLER_PATTERNS) {
      filler.regex.lastIndex = 0;
      const matches = rules[index].text.match(filler.regex);
      if (!matches) continue;
      hits.push(filler.phrase);
      for (const match of matches) matchedChars += match.length;
    }
    if (hits.length === 0) continue;
    fillerRuleCount += 1;
    const savedTokens = Math.max(1, Math.ceil(matchedChars / CHARS_PER_TOKEN));
    fillerTokens += savedTokens;
    rawFindings.push({
      code: "filler-phrases",
      level: "info",
      line: rules[index].line,
      tokens: savedTokens,
      phrases: hits,
      message: `Rule has ${hits.length} filler phrase${hits.length === 1 ? "" : "s"}: ${hits
        .map((phrase) => `"${phrase}"`)
        .join(", ")}.`,
      suggestion:
        "Cut the filler and keep the imperative verb. Shorter rules are read more reliably and cost fewer tokens on every request.",
    });
  }

  // Intent clusters.
  for (const category of INTENT_CATEGORIES) {
    const members = rules.filter((rule) => rule.intents.includes(category.id));
    if (members.length < 3) continue;
    const memberTokens = members.reduce((total, rule) => total + rule.tokens, 0);
    const largest = Math.max(...members.map((rule) => rule.tokens));
    const tokensSaved = Math.max(0, memberTokens - largest);
    rawClusters.push({
      category: category.id,
      label: category.label,
      ruleLines: members.map((rule) => rule.line),
      tokens: memberTokens,
      tokensSaved,
      advice: category.advice,
    });
    rawFindings.push({
      code: "rule-cluster",
      level: "info",
      line: members[0].line,
      tokens: tokensSaved,
      relatedLines: members.map((rule) => rule.line),
      message: `${members.length} rules about ${category.label} (lines ${members
        .map((rule) => rule.line)
        .join(", ")}) total ~${memberTokens} tokens.`,
      suggestion: `${category.advice} Consolidation typically saves ~${tokensSaved} tokens per request.`,
    });
  }

  // Long rules.
  for (const rule of rules) {
    if (rule.tokens < LONG_RULE_TOKENS) continue;
    longRuleCount += 1;
    rawFindings.push({
      code: "long-rule",
      level: "warning",
      line: rule.line,
      endLine: rule.endLine,
      tokens: rule.tokens,
      message: `Long rule (~${rule.tokens} tokens, ${rule.words} words) starting with "${rule.text.slice(0, 70)}${rule.text.length > 70 ? "..." : ""}".`,
      suggestion:
        "Split it into short imperative rules, or move detail into a file the agent reads only when the task needs it.",
    });
  }

  // Embedded code blocks.
  for (const block of parsed.codeBlocks) {
    if (block.tokens < EMBEDDED_BLOCK_TOKENS && block.lines < EMBEDDED_BLOCK_LINES) continue;
    embeddedBlockCount += 1;
    rawFindings.push({
      code: "embedded-code-block",
      level: block.tokens >= 200 ? "warning" : "info",
      line: block.line,
      endLine: block.endLine,
      tokens: block.tokens,
      message: `Code block (${block.lines} lines, ~${block.tokens} tokens) is loaded on every request.`,
      suggestion:
        "Keep only the short example or signature in the rules file and reference the path to the full file instead.",
    });
  }

  // Commented-out content.
  for (const comment of parsed.comments) {
    if (comment.lines < 1 || countWords(comment.text) < 5) continue;
    commentedBlockCount += 1;
    rawFindings.push({
      code: "commented-out-content",
      level: "info",
      line: comment.line,
      endLine: comment.endLine,
      tokens: comment.tokens,
      message: `Commented-out block (${comment.lines} line${comment.lines === 1 ? "" : "s"}, ~${comment.tokens} tokens) still ships in the file.`,
      suggestion:
        "Delete dead rules. Comments still cost tokens when the whole file is injected into the prompt.",
    });
  }

  // File-level size guidance.
  if (estimatedTokens > 8000) {
    rawFindings.push({
      code: "large-file",
      level: "warning",
      line: 1,
      tokens: estimatedTokens,
      message: `The file is ~${estimatedTokens} tokens, about ${budgets[2].sharePercent}% of a 128k context window, and is loaded on every request.`,
      suggestion:
        "Target under 2,000 tokens for always-on rules and move task-specific details into rules the harness loads on demand.",
    });
  } else if (estimatedTokens > 2000) {
    rawFindings.push({
      code: "large-file",
      level: "info",
      line: 1,
      tokens: estimatedTokens,
      message: `The file is ~${estimatedTokens} tokens and is loaded on every request.`,
      suggestion:
        "Review whether every rule applies to every task. Move file-specific or task-specific rules into scoped rule files.",
    });
  }

  if (parsed.truncated) {
    notes.push(`Only the first ${MAX_RULES} rule units were analysed.`);
  }
  if (parsed.unclosedFence) {
    notes.push("A fenced code block was never closed; everything after it was treated as code.");
  }
  if (parsed.codeBlocks.length > 0) {
    notes.push("Fenced code blocks are measured for token cost but are not scanned as rules.");
  }
  notes.push(
    "Token counts are estimates at about 4 characters per token. Real tokenizer counts vary by model and by punctuation density.",
  );

  const sortedRaw = rawFindings
    .map((finding, order) => ({ finding, order }))
    .sort((a, b) => a.finding.line - b.finding.line || a.order - b.order)
    .map((entry) => entry.finding);

  const findings: BloatFinding[] = sortedRaw.map((finding, index) => ({
    id: `finding-${index + 1}`,
    code: finding.code,
    level: finding.level,
    line: finding.line,
    ...(finding.endLine !== undefined ? { endLine: finding.endLine } : {}),
    message: finding.message,
    suggestion: finding.suggestion,
    tokens: finding.tokens,
    ...(finding.relatedLines ? { relatedLines: finding.relatedLines } : {}),
    ...(finding.phrases ? { phrases: finding.phrases } : {}),
  }));

  const clusters: RuleCluster[] = rawClusters.map((cluster, index) => ({
    id: `cluster-${index + 1}`,
    category: cluster.category,
    label: cluster.label,
    ruleLines: cluster.ruleLines,
    tokens: cluster.tokens,
    tokensSaved: cluster.tokensSaved,
  }));

  const clusterTokens = clusters.reduce((total, cluster) => total + cluster.tokensSaved, 0);
  const potentialSavingsTokens = Math.min(
    estimatedTokens,
    duplicateTokens + nearDuplicateTokens + fillerTokens + clusterTokens,
  );

  let score = 0;
  score += duplicateCount * 12;
  score += nearDuplicateCount * 7;
  score += conflictCount * 9;
  score += clusters.length * 5;
  score += Math.min(10, fillerRuleCount * 2);
  score += longRuleCount * 4;
  score += embeddedBlockCount * 4;
  score += commentedBlockCount * 2;
  score += estimatedTokens > 8000 ? 10 : estimatedTokens > 2000 ? 4 : 0;
  score = Math.max(0, Math.min(100, Math.round(score)));

  const bloatLabel: BloatLabel = score >= 40 ? "heavy" : score >= 15 ? "moderate" : "tidy";

  const summary: BloatSummary = {
    characters,
    words,
    lines,
    estimatedTokens,
    ruleCount: rules.length,
    codeBlockCount: parsed.codeBlocks.length,
    duplicateCount,
    nearDuplicateCount,
    conflictCount,
    fillerRuleCount,
    clusterCount: clusters.length,
    longRuleCount,
    embeddedBlockCount,
    commentedBlockCount,
    duplicateTokens,
    fillerTokens,
    clusterTokens,
    potentialSavingsTokens,
    bloatIndex: score,
    bloatLabel,
  };

  const headline = buildHeadline(summary, rules.length);

  return {
    ok: true,
    summary,
    rules,
    codeBlocks: parsed.codeBlocks,
    findings,
    clusters,
    budgets,
    notes,
    headline,
  };
}

function buildHeadline(summary: BloatSummary, ruleCount: number): string {
  const problems: string[] = [];
  if (summary.duplicateCount > 0)
    problems.push(
      `${summary.duplicateCount} exact duplicate${summary.duplicateCount === 1 ? "" : "s"}`,
    );
  if (summary.nearDuplicateCount > 0)
    problems.push(
      `${summary.nearDuplicateCount} near-duplicate${summary.nearDuplicateCount === 1 ? "" : "s"}`,
    );
  if (summary.conflictCount > 0)
    problems.push(
      `${summary.conflictCount} possible conflict${summary.conflictCount === 1 ? "" : "s"}`,
    );
  if (summary.fillerRuleCount > 0)
    problems.push(
      `${summary.fillerRuleCount} rule${summary.fillerRuleCount === 1 ? "" : "s"} with filler words`,
    );
  if (summary.clusterCount > 0)
    problems.push(
      `${summary.clusterCount} repeated rule cluster${summary.clusterCount === 1 ? "" : "s"}`,
    );

  if (problems.length === 0) {
    if (ruleCount === 0) {
      return `The file is ~${summary.estimatedTokens} tokens, with no rule units detected. Add markdown headings, bullets, or paragraphs to get signal.`;
    }
    return `The file is ~${summary.estimatedTokens} tokens across ${ruleCount} rules and shows no obvious bloat.`;
  }

  return `About ${summary.estimatedTokens} tokens across ${ruleCount} rules: ${problems.join(", ")}. Up to ~${summary.potentialSavingsTokens} tokens can be trimmed.`;
}

export interface BloatReport {
  summary: BloatSummary;
  headline: string;
  budgets: ContextBudget[];
  clusters: RuleCluster[];
  findings: BloatFinding[];
  rules: RuleInfo[];
  codeBlocks: CodeBlockInfo[];
  notes: string[];
}

export function buildBloatReport(analysis: PromptBloatAnalysis): string {
  const report: BloatReport = {
    summary: analysis.summary,
    headline: analysis.headline,
    budgets: analysis.budgets,
    clusters: analysis.clusters,
    findings: analysis.findings,
    rules: analysis.rules,
    codeBlocks: analysis.codeBlocks,
    notes: analysis.notes,
  };
  return JSON.stringify(report, null, 2);
}

export const SAMPLE_RULES = `# Project rules for Acme Dashboard

You are an expert senior React developer. Please always make sure to carefully follow these rules.

## General
- Write clean, readable code.
- Write clean, readable code.
- Always write tests for new features.
- Make sure to write unit tests for every new feature you add.
- Please remember to run the test suite before you commit.
- Use pnpm for all dependency installs.
- Never use pnpm for dependency installs.
- Always format changed files with Biome before committing.
- Make sure to run the formatter on all changed files.
- Follow the existing formatting conventions.
- Do not add comments unless they explain why.
- Do not add comments unless they explain why.

## Workflow
- Read the relevant files before making changes.
- Before editing, inspect existing code and read related files.
- Remember to check the existing code before you edit a file.
- Keep changes minimal and focused on the requested scope.
- Do not refactor unrelated files.
- Never expose secrets, API keys, or .env values in code or logs.
- Run the dev server and check the page in the browser when the UI changes.

## Reference implementation

\`\`\`ts
export function createDashboardStore(initialState: DashboardState) {
  let state = { ...initialState };
  const listeners = new Set<(next: DashboardState) => void>();

  function setState(patch: Partial<DashboardState>) {
    state = { ...state, ...patch };
    for (const listener of listeners) {
      listener(state);
    }
  }

  function subscribe(listener: (next: DashboardState) => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  return { getState: () => state, setState, subscribe };
}
\`\`\`

<!-- Old rule: always ask for confirmation before editing any file. This was replaced in 2024 and should not be here anymore. -->
`;
