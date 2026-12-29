/**
 * Pure RAG chunking and boundary analysis.
 * No React, DOM, or network imports so the same code runs in tests, the tab, and MCP adapters.
 * Token counts come from a deterministic local heuristic tokenizer (local-heuristic-v1),
 * not a vendor BPE tokenizer.
 */

export type ChunkStrategy = "fixed" | "sentence" | "markdown";
export type OutputFormat = "json" | "jsonl";

export interface ChunkInput {
  text: string;
  chunkSize?: number;
  overlapTokens?: number;
  strategy?: ChunkStrategy;
  prefixHeadings?: boolean;
}

export interface ChunkOptions {
  chunkSize: number;
  overlapTokens: number;
  strategy: ChunkStrategy;
  prefixHeadings: boolean;
}

export interface ChunkWarning {
  code: string;
  severity: "info" | "warning";
  message: string;
}

export interface RAGChunk {
  index: number;
  tokenStart: number;
  tokenEnd: number;
  tokenCount: number;
  charStart: number;
  charEnd: number;
  charCount: number;
  text: string;
  indexText: string;
  indexedTokens: number;
  overlapPrevTokens: number;
  overlapNextTokens: number;
  overlapPrevChars: number;
  overlapNextChars: number;
  headingPath: string[];
  boundaryFlags: string[];
}

export interface ChunkStats {
  inputChars: number;
  inputLines: number;
  totalTokens: number;
  chunkCount: number;
  minChunkTokens: number;
  maxChunkTokens: number;
  avgChunkTokens: number;
  totalChunkTokens: number;
  totalIndexedTokens: number;
  avgIndexedTokens: number;
  duplicateTokens: number;
  duplicatePercent: number;
  embeddingMultiplier: number;
  cleanBoundaries: number;
  totalBoundaries: number;
  cleanBoundaryPercent: number;
  headingCount: number;
  coveragePercent: number;
}

export interface ChunkingSuccess {
  ok: true;
  tokenizer: string;
  headline: string;
  options: ChunkOptions;
  stats: ChunkStats;
  warnings: ChunkWarning[];
  chunks: RAGChunk[];
}

export interface ChunkingFailure {
  ok: false;
  error: string;
  field?: "text" | "chunkSize" | "overlapTokens" | "strategy" | "prefixHeadings";
}

export type ChunkingResult = ChunkingSuccess | ChunkingFailure;

export const DEFAULT_CHUNK_SIZE = 256;
export const DEFAULT_OVERLAP_TOKENS = 40;
export const MIN_CHUNK_SIZE = 8;
export const MAX_CHUNK_SIZE = 4096;
export const MAX_OVERLAP_TOKENS = 4095;
export const MAX_TEXT_CHARS = 100_000;
export const MAX_CHUNKS = 2000;
export const TOKENIZER_ID = "local-heuristic-v1";
export const STRATEGIES: readonly ChunkStrategy[] = ["fixed", "sentence", "markdown"];
export const OUTPUT_FORMATS: readonly OutputFormat[] = ["json", "jsonl"];

type TokenKind = "word" | "subword" | "cjk" | "punct";

interface CoreSpan {
  start: number;
  end: number;
  kind: TokenKind;
}

interface FenceBlock {
  start: number;
  end: number;
}

interface TableBlock {
  start: number;
  end: number;
}

interface LineInfo {
  start: number;
  end: number;
  contentEnd: number;
  text: string;
  inFence: boolean;
  fenceMarker: boolean;
  fenceMarkerChar: string;
  heading: { level: number; title: string } | null;
  isListItem: boolean;
  isTable: boolean;
  blank: boolean;
}

interface Token {
  start: number;
  end: number;
  coreStart: number;
  coreEnd: number;
  core: string;
  kind: TokenKind;
  line: number;
  terminal: boolean;
  headingStart: boolean;
}

interface RawRange {
  tokenStart: number;
  tokenEnd: number;
  headingPath: string[];
  sectionIndex: number;
}

interface Segment {
  start: number;
  end: number;
  tokens: number;
}

interface DocumentMeta {
  tokens: Token[];
  lines: LineInfo[];
  boundaryAfter: boolean[];
  fenceBlocks: FenceBlock[];
  tableBlocks: TableBlock[];
  headingCount: number;
  sections: Array<{ charStart: number; charEnd: number; headingPath: string[] }>;
  unclosedFence: boolean;
  splitLongSentences: number;
}

const WS_RE = /\s/u;
const ASCII_WORD_RE = /[A-Za-z0-9_]/;
const UNICODE_WORD_RE = /[\p{L}\p{N}]/u;
const MARK_RE = /\p{M}/u;
const LOWERCASE_START_RE = /^\p{Ll}/u;
const SENTENCE_END = new Set([".", "!", "?", "…", "。", "！", "？"]);
const CLOSERS = new Set(['"', "'", ")", "]", "}", "”", "’", "»"]);
const BLANK_LINE_RE = /\r?\n[ \t]*\r?\n/;

class RangeLimitError extends Error {
  constructor() {
    super("chunk limit exceeded");
    this.name = "RangeLimitError";
  }
}

function isCjk(cp: number): boolean {
  return (
    (cp >= 0x3040 && cp <= 0x30ff) ||
    (cp >= 0x3400 && cp <= 0x4dbf) ||
    (cp >= 0x4e00 && cp <= 0x9fff) ||
    (cp >= 0xac00 && cp <= 0xd7af) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0x20000 && cp <= 0x2ffff)
  );
}

function isWordStartChar(ch: string): boolean {
  if (ASCII_WORD_RE.test(ch)) return true;
  const code = ch.charCodeAt(0);
  if (code < 128) return false;
  return UNICODE_WORD_RE.test(ch);
}

function pushWordCores(text: string, start: number, end: number, cores: CoreSpan[]): void {
  const offsets: number[] = [];
  let p = start;
  while (p < end) {
    offsets.push(p);
    const cp = text.codePointAt(p) as number;
    p += cp > 0xffff ? 2 : 1;
  }
  offsets.push(end);
  const count = offsets.length - 1;
  if (count <= 7) {
    cores.push({ start, end, kind: "word" });
    return;
  }
  let allDigits = true;
  for (let k = start; k < end; k++) {
    const code = text.charCodeAt(k);
    if (code < 48 || code > 57) {
      allDigits = false;
      break;
    }
  }
  const groupSize = allDigits ? 3 : 4;
  for (let k = 0; k < count; k += groupSize) {
    const s = offsets[k];
    const e = offsets[Math.min(count, k + groupSize)];
    cores.push({ start: s, end: e, kind: "subword" });
  }
}

function scanCores(text: string): CoreSpan[] {
  const cores: CoreSpan[] = [];
  let i = 0;
  while (i < text.length) {
    const cp = text.codePointAt(i) as number;
    const len = cp > 0xffff ? 2 : 1;
    const ch = text.slice(i, i + len);
    if (WS_RE.test(ch)) {
      i += len;
      continue;
    }
    if (isCjk(cp)) {
      cores.push({ start: i, end: i + len, kind: "cjk" });
      i += len;
      continue;
    }
    if (isWordStartChar(ch)) {
      let j = i + len;
      while (j < text.length) {
        const cp2 = text.codePointAt(j) as number;
        if (isCjk(cp2)) break;
        const len2 = cp2 > 0xffff ? 2 : 1;
        const ch2 = text.slice(j, j + len2);
        if (isWordStartChar(ch2) || MARK_RE.test(ch2)) {
          j += len2;
        } else {
          break;
        }
      }
      pushWordCores(text, i, j, cores);
      i = j;
      continue;
    }
    cores.push({ start: i, end: i + len, kind: "punct" });
    i += len;
  }
  return cores;
}

/** Counts tokens with the same deterministic heuristic used by chunkDocument. */
export function countTokens(text: string): number {
  if (!text) return 0;
  return scanCores(text).length;
}

function parseHeading(raw: string): { level: number; title: string } | null {
  let i = 0;
  while (i < raw.length && i < 3 && raw[i] === " ") i++;
  let level = 0;
  while (i < raw.length && raw[i] === "#") {
    level++;
    i++;
  }
  if (level < 1 || level > 6) return null;
  if (i < raw.length && raw[i] !== " " && raw[i] !== "\t") return null;
  let body = raw.slice(i).trim();
  let end = body.length;
  while (end > 0 && body[end - 1] === "#") end--;
  if (end < body.length && (end === 0 || body[end - 1] === " " || body[end - 1] === "\t")) {
    body = body.slice(0, end).trimEnd();
  }
  return { level, title: body || "Untitled" };
}

function splitLines(text: string): { lines: LineInfo[]; unclosedFence: boolean } {
  const lines: LineInfo[] = [];
  let start = 0;
  let inFence = false;
  let fenceChar = "";
  for (let i = 0; i <= text.length; i++) {
    const atEnd = i === text.length;
    if (!atEnd && text.charCodeAt(i) !== 10) continue;
    let contentEnd = i;
    if (contentEnd > start && text.charCodeAt(contentEnd - 1) === 13) contentEnd--;
    const raw = text.slice(start, contentEnd);
    const end = atEnd ? i : i + 1;
    const trimmedStart = raw.replace(/^[ \t]+/, "");
    let fenceMarker = false;
    let markerChar = "";
    if (trimmedStart.startsWith("```")) {
      fenceMarker = true;
      markerChar = "`";
    } else if (trimmedStart.startsWith("~~~")) {
      fenceMarker = true;
      markerChar = "~";
    }
    const lineInFence = inFence || fenceMarker;
    if (fenceMarker) {
      if (!inFence) {
        inFence = true;
        fenceChar = markerChar;
      } else if (markerChar === fenceChar) {
        inFence = false;
      }
    }
    const heading = lineInFence ? null : parseHeading(raw);
    const listMatch = !lineInFence && /^[ \t]*(?:[-*+]|\d+[.)])[ \t]+/.test(raw);
    const table = !lineInFence && raw.trim().startsWith("|");
    lines.push({
      start,
      end,
      contentEnd,
      text: raw,
      inFence: lineInFence,
      fenceMarker,
      fenceMarkerChar: fenceMarker ? markerChar : "",
      heading,
      isListItem: listMatch,
      isTable: table,
      blank: raw.trim().length === 0,
    });
    start = i + 1;
    if (atEnd) break;
  }
  return { lines, unclosedFence: inFence };
}

function buildFenceBlocks(lines: LineInfo[], text: string): FenceBlock[] {
  const blocks: FenceBlock[] = [];
  let openStart: number | null = null;
  let openChar = "";
  for (const line of lines) {
    if (!line.fenceMarker) continue;
    if (openStart === null) {
      openStart = line.start;
      openChar = line.fenceMarkerChar;
    } else if (line.fenceMarkerChar === openChar) {
      blocks.push({ start: openStart, end: line.end });
      openStart = null;
      openChar = "";
    }
  }
  if (openStart !== null) blocks.push({ start: openStart, end: text.length });
  return blocks;
}

function buildTableBlocks(lines: LineInfo[]): TableBlock[] {
  const blocks: TableBlock[] = [];
  let open: TableBlock | null = null;
  for (const line of lines) {
    if (line.isTable) {
      if (!open) open = { start: line.start, end: line.end };
      else open.end = line.end;
    } else if (open) {
      blocks.push(open);
      open = null;
    }
  }
  if (open) blocks.push(open);
  return blocks;
}

function buildSections(
  text: string,
  lines: LineInfo[],
): Array<{ charStart: number; charEnd: number; headingPath: string[] }> {
  const headingEntries: Array<{ line: LineInfo; heading: { level: number; title: string } }> = [];
  for (const line of lines) {
    if (line.heading) headingEntries.push({ line, heading: line.heading });
  }
  if (headingEntries.length === 0) {
    return [{ charStart: 0, charEnd: text.length, headingPath: [] }];
  }
  const sections: Array<{ charStart: number; charEnd: number; headingPath: string[] }> = [];
  const firstStart = headingEntries[0].line.start;
  if (text.slice(0, firstStart).trim().length > 0) {
    sections.push({ charStart: 0, charEnd: firstStart, headingPath: [] });
  }
  const stack: Array<{ level: number; title: string }> = [];
  for (let i = 0; i < headingEntries.length; i++) {
    const entry = headingEntries[i];
    while (stack.length > 0 && stack[stack.length - 1].level >= entry.heading.level) {
      stack.pop();
    }
    stack.push({ level: entry.heading.level, title: entry.heading.title });
    const nextStart =
      i + 1 < headingEntries.length ? headingEntries[i + 1].line.start : text.length;
    sections.push({
      charStart: entry.line.start,
      charEnd: nextStart,
      headingPath: stack.map((item) => item.title),
    });
  }
  return sections;
}

function lowerBoundCoreStart(tokens: Token[], offset: number): number {
  let lo = 0;
  let hi = tokens.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (tokens[mid].coreStart < offset) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function buildDocumentMeta(text: string, strategy: ChunkStrategy): DocumentMeta {
  const cores = scanCores(text);
  const { lines, unclosedFence } = splitLines(text);
  const tokens: Token[] = cores.map((core, index) => ({
    start: index === 0 ? 0 : core.start,
    end: index === cores.length - 1 ? text.length : cores[index + 1].start,
    coreStart: core.start,
    coreEnd: core.end,
    core: text.slice(core.start, core.end),
    kind: core.kind,
    line: 0,
    terminal: false,
    headingStart: false,
  }));

  let linePtr = 0;
  for (const token of tokens) {
    while (linePtr < lines.length - 1 && token.coreStart >= lines[linePtr].end) linePtr++;
    token.line = linePtr;
  }

  const lineFirstToken = new Array<number>(lines.length).fill(-1);
  const lineLastToken = new Array<number>(lines.length).fill(-1);
  for (let i = 0; i < tokens.length; i++) {
    const line = tokens[i].line;
    if (lineFirstToken[line] === -1) lineFirstToken[line] = i;
    lineLastToken[line] = i;
  }
  let headingCount = 0;
  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const line = lines[lineIdx];
    if (!line.heading) continue;
    headingCount++;
    const first = lineFirstToken[lineIdx];
    if (first !== -1) tokens[first].headingStart = true;
  }

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    const lastChar = tok.core.slice(-1);
    if (SENTENCE_END.has(lastChar)) {
      tok.terminal = true;
    } else if (CLOSERS.has(tok.core) && i > 0 && tokens[i - 1].terminal) {
      tok.terminal = true;
    }
  }

  const boundaryAfter = new Array<boolean>(tokens.length).fill(false);
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    const next = i + 1 < tokens.length ? tokens[i + 1] : null;
    const line = lines[tok.line];
    const afterCore = text.slice(tok.coreEnd, tok.end);
    const paragraphEnd = BLANK_LINE_RE.test(afterCore);
    const endsLine = !next || next.line > tok.line;
    const headingEnd = line.heading !== null && endsLine;

    let sentenceEnd = false;
    if (tok.terminal) {
      const nextIsCloser = next !== null && next.core.length === 1 && CLOSERS.has(next.core);
      if (!nextIsCloser) {
        if (!next) sentenceEnd = true;
        else if (endsLine || paragraphEnd) sentenceEnd = true;
        else if (!LOWERCASE_START_RE.test(next.core)) sentenceEnd = true;
      }
    }

    const nextLine = next ? lines[next.line] : null;
    const lineBreakBoundary =
      endsLine &&
      (line.heading !== null ||
        line.isListItem ||
        line.isTable ||
        line.fenceMarker ||
        line.inFence ||
        (nextLine !== null &&
          (nextLine.heading !== null ||
            nextLine.isListItem ||
            nextLine.isTable ||
            nextLine.fenceMarker ||
            nextLine.inFence)));

    boundaryAfter[i] =
      i === tokens.length - 1 ||
      paragraphEnd ||
      sentenceEnd ||
      headingEnd ||
      lineBreakBoundary ||
      (next?.headingStart ?? false);
  }

  const fenceBlocks = buildFenceBlocks(lines, text);
  const tableBlocks = buildTableBlocks(lines);
  const sections = strategy === "markdown" ? buildSections(text, lines) : [];

  return {
    tokens,
    lines,
    boundaryAfter,
    fenceBlocks,
    tableBlocks,
    headingCount,
    sections,
    unclosedFence,
    splitLongSentences: 0,
  };
}

function pushRange(ranges: RawRange[], range: RawRange): void {
  if (ranges.length >= MAX_CHUNKS) throw new RangeLimitError();
  ranges.push(range);
}

function buildFixedRanges(
  startTok: number,
  endTok: number,
  chunkSize: number,
  overlap: number,
  headingPath: string[],
  sectionIndex: number,
  ranges: RawRange[],
): void {
  const step = chunkSize - overlap;
  let start = startTok;
  while (start < endTok) {
    const end = Math.min(start + chunkSize, endTok);
    pushRange(ranges, { tokenStart: start, tokenEnd: end, headingPath, sectionIndex });
    if (end >= endTok) break;
    start += step;
  }
}

function buildSentenceRanges(
  tokens: Token[],
  boundaryAfter: boolean[],
  chunkSize: number,
  overlap: number,
  ranges: RawRange[],
): number {
  const segments: Segment[] = [];
  let splitLong = 0;
  let segStart = 0;
  for (let i = 0; i < tokens.length; i++) {
    if (i !== tokens.length - 1 && !boundaryAfter[i]) continue;
    const start = segStart;
    const end = i + 1;
    const count = end - start;
    if (count > chunkSize) {
      splitLong++;
      for (let p = start; p < end; p += chunkSize) {
        const pe = Math.min(p + chunkSize, end);
        segments.push({ start: p, end: pe, tokens: pe - p });
      }
    } else {
      segments.push({ start, end, tokens: count });
    }
    segStart = i + 1;
  }
  if (segments.length === 0) return 0;

  let s = 0;
  while (s < segments.length) {
    let e = s;
    let used = 0;
    while (e < segments.length) {
      const segTokens = segments[e].tokens;
      if (e > s && used + segTokens > chunkSize) break;
      used += segTokens;
      e++;
      if (used >= chunkSize) break;
    }
    pushRange(ranges, {
      tokenStart: segments[s].start,
      tokenEnd: segments[e - 1].end,
      headingPath: [],
      sectionIndex: 0,
    });
    if (e >= segments.length) break;
    if (overlap === 0) {
      s = e;
      continue;
    }
    const nextSegTokens = segments[e].tokens;
    const carryBudget = Math.min(overlap, chunkSize - nextSegTokens);
    if (carryBudget <= 0) {
      s = e;
      continue;
    }
    let carryStart = e;
    let carried = 0;
    for (let k = e - 1; k >= s; k--) {
      const segTokens = segments[k].tokens;
      if (carried + segTokens > carryBudget) break;
      carried += segTokens;
      carryStart = k;
      if (carried === carryBudget) break;
    }
    s = Math.min(carryStart, e);
  }
  return splitLong;
}

function buildRawRanges(
  tokens: Token[],
  boundaryAfter: boolean[],
  strategy: ChunkStrategy,
  chunkSize: number,
  overlap: number,
  sections: Array<{ charStart: number; charEnd: number; headingPath: string[] }>,
): { ranges: RawRange[]; splitLongSentences: number } {
  const ranges: RawRange[] = [];
  let splitLongSentences = 0;

  if (strategy === "sentence") {
    splitLongSentences = buildSentenceRanges(tokens, boundaryAfter, chunkSize, overlap, ranges);
    return { ranges, splitLongSentences };
  }

  if (strategy === "markdown") {
    for (let sectionIndex = 0; sectionIndex < sections.length; sectionIndex++) {
      const section = sections[sectionIndex];
      const startTok = lowerBoundCoreStart(tokens, section.charStart);
      const endTok = lowerBoundCoreStart(tokens, section.charEnd);
      if (startTok >= endTok) continue;
      buildFixedRanges(
        startTok,
        endTok,
        chunkSize,
        overlap,
        section.headingPath,
        sectionIndex,
        ranges,
      );
    }
    return { ranges, splitLongSentences };
  }

  buildFixedRanges(0, tokens.length, chunkSize, overlap, [], 0, ranges);
  return { ranges, splitLongSentences };
}

function overlapWithBlock(charStart: number, charEnd: number, block: FenceBlock): boolean {
  return charStart < block.end && charEnd > block.start;
}

function containsBlock(charStart: number, charEnd: number, block: FenceBlock): boolean {
  return charStart <= block.start && charEnd >= block.end;
}

function computeBoundaryFlags(
  tokens: Token[],
  boundaryAfter: boolean[],
  charStart: number,
  charEnd: number,
  tokenStart: number,
  tokenEnd: number,
  fenceBlocks: FenceBlock[],
  tableBlocks: TableBlock[],
): string[] {
  const flags: string[] = [];
  const total = tokens.length;

  if (tokenStart > 0 && !boundaryAfter[tokenStart - 1]) flags.push("starts mid-sentence");
  if (tokenEnd < total && !boundaryAfter[tokenEnd - 1]) flags.push("ends mid-sentence");

  const first = tokens[tokenStart];
  const last = tokens[tokenEnd - 1];
  if (tokenStart > 0) {
    const prev = tokens[tokenStart - 1];
    if (
      first.kind === "subword" &&
      prev.kind === "subword" &&
      first.coreStart <= prev.coreEnd &&
      prev.coreEnd === first.coreStart
    ) {
      flags.push("starts mid-word");
    }
  }
  if (tokenEnd < total) {
    const next = tokens[tokenEnd];
    if (
      last.kind === "subword" &&
      next.kind === "subword" &&
      next.coreStart <= last.coreEnd &&
      next.coreStart === last.coreEnd
    ) {
      flags.push("ends mid-word");
    }
  }

  for (const block of fenceBlocks) {
    if (overlapWithBlock(charStart, charEnd, block) && !containsBlock(charStart, charEnd, block)) {
      flags.push("cuts code block");
      break;
    }
  }
  for (const block of tableBlocks) {
    if (overlapWithBlock(charStart, charEnd, block) && !containsBlock(charStart, charEnd, block)) {
      flags.push("cuts table");
      break;
    }
  }
  return flags;
}

function computeCoveragePercent(chunks: RAGChunk[], totalTokens: number): number {
  if (totalTokens === 0) return 100;
  let covered = 0;
  let cursor = 0;
  for (const chunk of chunks) {
    const start = Math.max(chunk.tokenStart, cursor);
    if (chunk.tokenEnd > start) {
      covered += chunk.tokenEnd - start;
      cursor = chunk.tokenEnd;
    }
  }
  return round((covered / totalTokens) * 100, 1);
}

function round(value: number, digits = 1): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function buildWarnings(
  options: ChunkOptions,
  stats: ChunkStats,
  chunks: RAGChunk[],
  meta: DocumentMeta,
  requestedOverlap: number,
): ChunkWarning[] {
  const warnings: ChunkWarning[] = [];
  const { strategy, chunkSize } = options;

  if (chunks.length === 1) {
    warnings.push({
      code: "single-chunk",
      severity: "info",
      message: `The whole document fits in one chunk at ${stats.totalTokens} estimated tokens (chunk size ${chunkSize}).`,
    });
  }

  if (requestedOverlap > 0 && requestedOverlap / chunkSize > 0.35) {
    warnings.push({
      code: "high-overlap",
      severity: "warning",
      message: `Overlap is ${Math.round((requestedOverlap / chunkSize) * 100)}% of chunk size (${requestedOverlap} of ${chunkSize} tokens). High overlap multiplies embedding cost; ${stats.duplicatePercent}% of embedded tokens are duplicates.`,
    });
  }

  if (requestedOverlap === 0 && chunks.length > 1) {
    warnings.push({
      code: "no-overlap",
      severity: "info",
      message:
        "Overlap is 0 tokens, so each chunk starts cold. Any sentence or condition split across a boundary is lost from both retrievals.",
    });
  }

  if (requestedOverlap > 0 && chunks.length > 1 && stats.duplicateTokens === 0) {
    warnings.push({
      code: "no-effective-overlap",
      severity: "info",
      message: `Requested ${requestedOverlap} overlap tokens, but no tokens were shared. ${strategy === "markdown" ? "Heading sections are chunked independently." : "Whole sentences longer than the overlap budget are not carried between chunks."}`,
    });
  }

  if (
    strategy === "sentence" &&
    requestedOverlap > 0 &&
    chunks.length > 1 &&
    stats.duplicateTokens > 0
  ) {
    const actualAvg = stats.duplicateTokens / (chunks.length - 1);
    if (actualAvg < requestedOverlap * 0.9) {
      warnings.push({
        code: "sentence-overlap-variance",
        severity: "info",
        message: `Sentence snapping carried whole sentences, so effective overlap averages ${round(actualAvg, 1)} tokens instead of the requested ${requestedOverlap}.`,
      });
    }
  }

  if (strategy === "markdown" && meta.headingCount === 0) {
    warnings.push({
      code: "no-headings",
      severity: "info",
      message:
        "No Markdown headings were found outside fenced code blocks, so chunks use fixed-size token windows across the document.",
    });
  }

  if (meta.splitLongSentences > 0) {
    warnings.push({
      code: "long-sentence-split",
      severity: "info",
      message: `${meta.splitLongSentences} sentence${meta.splitLongSentences === 1 ? "" : "s"} exceeded the ${chunkSize}-token budget and were split at fixed token boundaries.`,
    });
  }

  if (meta.unclosedFence) {
    warnings.push({
      code: "unclosed-fence",
      severity: "info",
      message:
        "A fenced code block is never closed in this document; heading detection ignores lines inside it until the end.",
    });
  }

  const tail = chunks[chunks.length - 1];
  if (chunks.length > 1 && tail.boundaryFlags.includes("short tail chunk")) {
    warnings.push({
      code: "short-tail",
      severity: "warning",
      message: `The last chunk holds only ${tail.tokenCount} tokens (${Math.round((tail.tokenCount / chunkSize) * 100)}% of ${chunkSize}). Small tail chunks often retrieve weakly; adjust chunk size or overlap so the tail is fuller.`,
    });
  }

  const midSentenceCuts = chunks.filter((chunk) =>
    chunk.boundaryFlags.includes("ends mid-sentence"),
  ).length;
  if (midSentenceCuts > 0 && strategy === "fixed") {
    warnings.push({
      code: "mid-sentence-cuts",
      severity: "warning",
      message: `${midSentenceCuts} chunk boundar${midSentenceCuts === 1 ? "y ends" : "ies end"} mid-sentence. Switch to sentence-aware packing or add overlap so context survives the cut.`,
    });
  }

  const codeCuts = chunks.filter((chunk) => chunk.boundaryFlags.includes("cuts code block")).length;
  if (codeCuts > 0) {
    warnings.push({
      code: "code-block-cuts",
      severity: "warning",
      message: `${codeCuts} chunk${codeCuts === 1 ? "" : "s"} cut through a fenced code block. Serve the whole block in one chunk or repeat the fence context in each chunk.`,
    });
  }

  const tableCuts = chunks.filter((chunk) => chunk.boundaryFlags.includes("cuts table")).length;
  if (tableCuts > 0) {
    warnings.push({
      code: "table-cuts",
      severity: "warning",
      message: `${tableCuts} chunk${tableCuts === 1 ? "" : "s"} cut through a Markdown table. Table rows lose their column headers when split across chunks.`,
    });
  }

  return warnings;
}

/**
 * Splits text into token-sized chunks with overlap and reports boundary diagnostics.
 * All token measurements use the local heuristic tokenizer and are 0-based half-open ranges.
 */
export function chunkDocument(input: ChunkInput): ChunkingResult {
  const text = typeof input.text === "string" ? input.text : "";
  if (!text.trim()) {
    return { ok: false, error: "Text is empty. Paste a document to chunk.", field: "text" };
  }
  if (text.length > MAX_TEXT_CHARS) {
    return {
      ok: false,
      error: `Text is ${text.length} characters, over the ${MAX_TEXT_CHARS}-character limit.`,
      field: "text",
    };
  }

  const chunkSize = input.chunkSize ?? DEFAULT_CHUNK_SIZE;
  const overlapTokens = input.overlapTokens ?? DEFAULT_OVERLAP_TOKENS;
  const strategy = input.strategy ?? "fixed";
  const prefixHeadings = input.prefixHeadings ?? true;

  if (!Number.isInteger(chunkSize) || chunkSize < MIN_CHUNK_SIZE || chunkSize > MAX_CHUNK_SIZE) {
    return {
      ok: false,
      error: `Chunk size must be an integer between ${MIN_CHUNK_SIZE} and ${MAX_CHUNK_SIZE} tokens.`,
      field: "chunkSize",
    };
  }
  if (!Number.isInteger(overlapTokens) || overlapTokens < 0 || overlapTokens > MAX_OVERLAP_TOKENS) {
    return {
      ok: false,
      error: `Overlap must be an integer between 0 and ${MAX_OVERLAP_TOKENS} tokens.`,
      field: "overlapTokens",
    };
  }
  if (overlapTokens >= chunkSize) {
    return {
      ok: false,
      error: `Overlap (${overlapTokens}) must be smaller than chunk size (${chunkSize}); otherwise the window never advances.`,
      field: "overlapTokens",
    };
  }
  if (!STRATEGIES.includes(strategy)) {
    return {
      ok: false,
      error: `Strategy must be one of: ${STRATEGIES.join(", ")}.`,
      field: "strategy",
    };
  }
  if (typeof prefixHeadings !== "boolean") {
    return {
      ok: false,
      error: '"prefixHeadings" must be true or false.',
      field: "prefixHeadings",
    };
  }

  const options: ChunkOptions = { chunkSize, overlapTokens, strategy, prefixHeadings };

  try {
    const meta = buildDocumentMeta(text, strategy);
    const tokens = meta.tokens;
    const { ranges, splitLongSentences } = buildRawRanges(
      tokens,
      meta.boundaryAfter,
      strategy,
      chunkSize,
      overlapTokens,
      meta.sections,
    );
    meta.splitLongSentences = splitLongSentences;

    const prefixCache = new Map<string, number>();
    const getPrefixTokens = (prefix: string): number => {
      let cached = prefixCache.get(prefix);
      if (cached === undefined) {
        cached = scanCores(prefix).length;
        prefixCache.set(prefix, cached);
      }
      return cached;
    };

    const chunks: RAGChunk[] = ranges.map((range, index) => {
      const first = tokens[range.tokenStart];
      const last = tokens[range.tokenEnd - 1];
      const charStart = first.start;
      const charEnd = last.end;
      const chunkText = text.slice(charStart, charEnd);
      const tokenCount = range.tokenEnd - range.tokenStart;
      const useHeadingPrefix =
        strategy === "markdown" && prefixHeadings && range.headingPath.length > 0;
      const prefix = useHeadingPrefix ? `${range.headingPath.join(" > ")}\n` : "";
      const indexText = prefix ? `${prefix}${chunkText}` : chunkText;
      const indexedTokens = prefix ? tokenCount + getPrefixTokens(prefix) : tokenCount;
      const chunk: RAGChunk = {
        index,
        tokenStart: range.tokenStart,
        tokenEnd: range.tokenEnd,
        tokenCount,
        charStart,
        charEnd,
        charCount: chunkText.length,
        text: chunkText,
        indexText,
        indexedTokens,
        overlapPrevTokens: 0,
        overlapNextTokens: 0,
        overlapPrevChars: 0,
        overlapNextChars: 0,
        headingPath: [...range.headingPath],
        boundaryFlags: [],
      };
      return chunk;
    });

    const tailThreshold = Math.max(4, Math.ceil(chunkSize * 0.2));
    for (let i = 0; i < chunks.length; i++) {
      const chunk = chunks[i];
      const prev = i > 0 ? chunks[i - 1] : null;
      const next = i + 1 < chunks.length ? chunks[i + 1] : null;
      if (prev) {
        chunk.overlapPrevTokens =
          chunk.tokenStart < prev.tokenEnd ? prev.tokenEnd - chunk.tokenStart : 0;
        chunk.overlapPrevChars = Math.max(0, prev.charEnd - chunk.charStart);
      }
      if (next) {
        chunk.overlapNextTokens =
          next.tokenStart < chunk.tokenEnd ? chunk.tokenEnd - next.tokenStart : 0;
        chunk.overlapNextChars = Math.max(0, chunk.charEnd - next.charStart);
      }
      const flags = computeBoundaryFlags(
        tokens,
        meta.boundaryAfter,
        chunk.charStart,
        chunk.charEnd,
        chunk.tokenStart,
        chunk.tokenEnd,
        meta.fenceBlocks,
        meta.tableBlocks,
      );
      if (i === chunks.length - 1 && chunks.length > 1 && chunk.tokenCount < tailThreshold) {
        flags.push("short tail chunk");
      }
      chunk.boundaryFlags = flags;
    }

    const totalTokens = tokens.length;
    let minChunkTokens = chunks[0].tokenCount;
    let maxChunkTokens = chunks[0].tokenCount;
    let totalChunkTokens = 0;
    let totalIndexedTokens = 0;
    let duplicateTokens = 0;
    for (const chunk of chunks) {
      if (chunk.tokenCount < minChunkTokens) minChunkTokens = chunk.tokenCount;
      if (chunk.tokenCount > maxChunkTokens) maxChunkTokens = chunk.tokenCount;
      totalChunkTokens += chunk.tokenCount;
      totalIndexedTokens += chunk.indexedTokens;
      duplicateTokens += chunk.overlapPrevTokens;
    }

    const totalBoundaries = Math.max(0, chunks.length - 1);
    let cleanBoundaries = 0;
    for (let i = 1; i < chunks.length; i++) {
      const cut = chunks[i - 1].tokenEnd;
      if (cut >= totalTokens || meta.boundaryAfter[cut - 1]) cleanBoundaries++;
    }

    const stats: ChunkStats = {
      inputChars: text.length,
      inputLines: text.split(/\r\n|\r|\n/).length,
      totalTokens,
      chunkCount: chunks.length,
      minChunkTokens,
      maxChunkTokens,
      avgChunkTokens: round(totalChunkTokens / chunks.length, 1),
      totalChunkTokens,
      totalIndexedTokens,
      avgIndexedTokens: round(totalIndexedTokens / chunks.length, 1),
      duplicateTokens,
      duplicatePercent:
        totalChunkTokens > 0 ? round((duplicateTokens / totalChunkTokens) * 100, 1) : 0,
      embeddingMultiplier: totalTokens > 0 ? round(totalIndexedTokens / totalTokens, 2) : 1,
      cleanBoundaries,
      totalBoundaries,
      cleanBoundaryPercent:
        totalBoundaries > 0 ? Math.round((cleanBoundaries / totalBoundaries) * 100) : 100,
      headingCount: meta.headingCount,
      coveragePercent: computeCoveragePercent(chunks, totalTokens),
    };

    const warnings = buildWarnings(options, stats, chunks, meta, overlapTokens);
    const headline =
      chunks.length === 1
        ? `Document fits in one chunk at ${totalTokens} estimated tokens.`
        : `${chunks.length} chunks from ${totalTokens} tokens: ${stats.duplicatePercent}% overlap duplication, ${stats.cleanBoundaryPercent}% clean cuts.`;

    return {
      ok: true,
      tokenizer: TOKENIZER_ID,
      headline,
      options,
      stats,
      warnings,
      chunks,
    };
  } catch (error) {
    if (error instanceof RangeLimitError) {
      return {
        ok: false,
        error: `These settings produce more than ${MAX_CHUNKS} chunks. Increase chunk size or reduce overlap.`,
        field: "chunkSize",
      };
    }
    throw error;
  }
}

export interface ChunkReport {
  tool: string;
  tokenizer: string;
  options: ChunkOptions;
  stats: ChunkStats;
  warnings: ChunkWarning[];
  chunks: RAGChunk[];
}

/** Serializes a successful chunking result as a JSON report or newline-delimited JSON chunks. */
export function formatChunkOutput(result: ChunkingSuccess, format: OutputFormat = "json"): string {
  if (format === "jsonl") {
    return result.chunks.map((chunk) => JSON.stringify(chunk)).join("\n");
  }
  const report: ChunkReport = {
    tool: "rag-chunk-visualizer",
    tokenizer: result.tokenizer,
    options: result.options,
    stats: result.stats,
    warnings: result.warnings,
    chunks: result.chunks,
  };
  return JSON.stringify(report, null, 2);
}

export const SAMPLE_DOCUMENT = `# Acme Retrieval Gateway Operations Handbook

This handbook is the reference document used in the RAG Chunk Visualizer walkthrough. It mixes prose, lists, a fenced shell block, a Markdown table, and multilingual notes so you can see how one setting cuts different structures.

## Overview

Acme Retrieval Gateway turns Markdown runbooks and API reference pages into vector-searchable chunks. The ingest worker parses each document, splits it into token windows, attaches heading metadata, and sends the chunks to an embedding model. Operators tune chunk size and overlap per collection: 128-token windows work well for FAQ entries, while long architecture notes usually need 512 tokens.

Chunk boundaries matter more than raw window size. If a boundary lands in the middle of a sentence, a condition like "do not restart before the certificate is loaded" can disappear from the retrieved chunk. Review the overlap ribbon and boundary flags before reindexing a collection.

## Chunking defaults

The pipeline applies these defaults to every technical document:

- Measure window length in tokens, not bytes or words.
- Keep 10 to 20 percent overlap between neighboring chunks.
- Repeat the Markdown heading path in the embedding text.
- Never cut a fenced code block in half.

### Why overlap matters

Overlap is insurance for facts that straddle a boundary. A sentence that crosses the cut appears in both neighboring chunks, so a retriever can match either one. The trade-off is cost: overlap duplicates tokens in the embedding index and grows linearly with the overlap ratio.

## Reindexing runbook

1. Freeze writes to the collection and note the current snapshot identifier.
2. Run the dry-run command and compare the chunk count with the previous index.
3. Rebuild embeddings only for documents whose checksum changed.
4. Unfreeze writes after the new snapshot passes the retrieval smoke test.

\`\`\`bash
curl -X POST https://gateway.internal/v1/reindex \\
  -H "Authorization: Bearer $GATEWAY_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"collection":"runbooks","chunk_size":256,"overlap":40}'
\`\`\`

## Troubleshooting table

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Retrieval misses a step | Chunk cut mid-list | Increase overlap or use sentence mode |
| Answers quote stale limits | Index not rebuilt | Reindex changed checksums |
| Code snippets fail to compile | Fence split across chunks | Keep code blocks intact |

## Multilingual notes

Documents in 日本語 or français keep their accents and characters intact because token boundaries never split a UTF-8 code point. Check the indexed token estimate separately from raw chunk tokens when heading prefixes are enabled.`;
