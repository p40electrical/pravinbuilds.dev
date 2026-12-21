/**
 * Pure Markdown to Confluence / Jira wiki markup converter.
 * No React, DOM, or network imports, so the same code runs in unit tests, the page, and MCP.
 *
 * Confluence and Jira wiki markup write a table header row with ||Header|| and data rows with
 * |cell|. Markdown tables need the delimiter row removed, inline formatting translated, literal
 * pipes and braces escaped, and empty cells padded so they never collapse into a header separator.
 */

export const MAX_INPUT_CHARS = 200_000;
export const MAX_NESTING_DEPTH = 6;

/** Two backslashes: the wiki markup line break. */
const WIKI_BREAK = "\\\\";
const SPECIAL_CHARS = new Set(["\\", "`", "!", "[", "<", "h", "*", "_", "~"]);
const ESCAPABLE_PUNCTUATION = new Set("\\`*_{}[]()#+-.!|~<>".split(""));
const HR_RE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const SETEXT_RE = /^ {0,3}(=+|-+)[ \t]*$/;
const LIST_RE = /^(\s*)([-*+]|\d{1,9}[.)])(?:\s+(.*))?$/;
const BR_RE = /<br\s*\/?>/gi;
const LANGUAGE_RE = /^[A-Za-z0-9_+#.-]+$/;
const EMBEDDED_CODE_MACRO_RE = /\{code(?::[^{}]*)?\}/;

export interface ConvertOptions {
  /** Output only the converted tables and drop headings, paragraphs, lists, and quotes. */
  tablesOnly?: boolean;
  /** Escape { } [ ] in plain text so Confluence does not read them as macros or links. */
  escapeLiterals?: boolean;
  /** Turn <br>, hard breaks, and multi-line cells into the wiki line break (two backslashes). */
  lineBreaks?: boolean;
}

export interface ConvertStats {
  blocks: number;
  headings: number;
  paragraphs: number;
  tables: number;
  tableRows: number;
  tableCells: number;
  lists: number;
  listItems: number;
  codeBlocks: number;
  blockquotes: number;
  links: number;
  images: number;
  rules: number;
  lines: number;
  characters: number;
}

export interface ConvertWarning {
  /** 1-based source line, or null when the warning applies to the whole document. */
  line: number | null;
  message: string;
}

export interface ConvertSuccess {
  ok: true;
  output: string;
  warnings: ConvertWarning[];
  stats: ConvertStats;
}

export interface ConvertFailure {
  ok: false;
  error: string;
  line?: number;
  column?: number;
  warnings: ConvertWarning[];
  stats: ConvertStats;
}

export type ConvertResult = ConvertSuccess | ConvertFailure;

interface SourceLine {
  text: string;
  number: number;
}

interface State {
  warnings: ConvertWarning[];
  warningKeys: Set<string>;
  stats: ConvertStats;
}

interface BlockContext {
  state: State;
  escapeLiterals: boolean;
  lineBreaks: boolean;
  tablesOnly: boolean;
  depth: number;
}

interface InlineContext {
  state: State;
  escapeLiterals: boolean;
  lineBreaks: boolean;
  tableCell: boolean;
  line: number;
  depth: number;
}

export const SAMPLE_MARKDOWN = `# RFC-014: Payments API v2 Rollout

Owner: **Platform team** · Status: _In review_

| Field | Value | Notes |
| --- | --- | --- |
| Ticket | [PAY-142](https://jira.example.com/browse/PAY-142) | Tracks the rollout |
| Cutover | \`2026-01-15\` | Freeze window <br> 48 hours |
| Region | EU \\| US | A literal pipe in a cell |
| Guard | \`{code}\` check | Braces stay literal |

> Ship behind a flag. Roll back if the error rate is above 1%.

## Rollout steps

1. Enable the flag for internal users.
2. Watch the error rate for **30 minutes**.
   - Keep the \`rollback\` command ready.
3. Expand to 10% of traffic.

\`\`\`bash
curl -s https://api.example.com/health
\`\`\`

---`;

function createStats(): ConvertStats {
  return {
    blocks: 0,
    headings: 0,
    paragraphs: 0,
    tables: 0,
    tableRows: 0,
    tableCells: 0,
    lists: 0,
    listItems: 0,
    codeBlocks: 0,
    blockquotes: 0,
    links: 0,
    images: 0,
    rules: 0,
    lines: 0,
    characters: 0,
  };
}

function addWarning(state: State, line: number | null, message: string): void {
  const key = `${line ?? "doc"}:${message}`;
  if (state.warningKeys.has(key)) return;
  state.warningKeys.add(key);
  state.warnings.push({ line, message });
}

function escapePlain(text: string, ctx: { escapeLiterals: boolean; tableCell: boolean }): string {
  // Escape backslashes in the same pass so input like \{ or \| cannot consume the new escape.
  if (ctx.escapeLiterals && ctx.tableCell) return text.replace(/[\\{}[\]|]/g, "\\$&");
  if (ctx.escapeLiterals) return text.replace(/[\\{}[\]]/g, "\\$&");
  if (ctx.tableCell) return text.replace(/[\\|]/g, "\\$&");
  return text;
}

function findClosingBackticks(text: string, from: number, run: number): number {
  let index = text.indexOf("`", from);
  while (index !== -1) {
    let end = index;
    while (end < text.length && text[end] === "`") end += 1;
    if (end - index === run) return index;
    index = text.indexOf("`", end);
  }
  return -1;
}

function findSingleClose(input: string, char: string, from: number): number {
  let index = input.indexOf(char, from);
  while (index !== -1) {
    let end = index;
    while (end < input.length && input[end] === char) end += 1;
    const runLength = end - index;
    const previous = input[index - 1] ?? " ";
    const next = input[end] ?? " ";
    const closesUnderscore = char === "_" && /[A-Za-z0-9]/.test(next);
    if (runLength === 1 && !/\s/.test(previous) && !closesUnderscore) return index;
    index = input.indexOf(char, end);
  }
  return -1;
}

function isEmphasisContent(content: string): boolean {
  return content.length > 0 && content.trim() === content && !content.includes("\n");
}

interface ParsedLink {
  label: string;
  dest: string;
  end: number;
}

function parseLinkAt(text: string, start: number): ParsedLink | null {
  if (text[start] !== "[") return null;
  let depth = 0;
  let index = start;
  for (; index < text.length; index += 1) {
    const char = text[index];
    if (char === "\\" && index + 1 < text.length) {
      index += 1;
      continue;
    }
    if (char === "\n") return null;
    if (char === "[") depth += 1;
    else if (char === "]") {
      depth -= 1;
      if (depth === 0) break;
    }
  }
  if (depth !== 0 || index >= text.length) return null;
  if (text[index + 1] !== "(") return null;

  const label = text.slice(start + 1, index);
  let cursor = index + 2;
  let parens = 1;
  for (; cursor < text.length; cursor += 1) {
    const char = text[cursor];
    if (char === "\\" && cursor + 1 < text.length) {
      cursor += 1;
      continue;
    }
    if (char === "\n") return null;
    if (char === "(") parens += 1;
    else if (char === ")") {
      parens -= 1;
      if (parens === 0) break;
    }
  }
  if (parens !== 0 || cursor >= text.length) return null;

  let dest = text.slice(index + 2, cursor).trim();
  if (dest.startsWith("<") && dest.endsWith(">")) {
    dest = dest.slice(1, -1).trim();
  }
  const title = /^(\S+)\s+(?:"[^"]*"|'[^']*'|\([^)]*\))\s*$/.exec(dest);
  if (title) dest = title[1];
  if (!dest) return null;
  dest = dest.replace(/\|/g, "%7C");
  return { label, dest, end: cursor + 1 };
}

function readBareUrl(input: string, start: number): string {
  let end = start;
  while (end < input.length && !/[\s<>"'`{}[\]|\\]/.test(input[end])) end += 1;
  let url = input.slice(start, end);
  while (/[.,;:!?]$/.test(url)) url = url.slice(0, -1);
  while (url.endsWith(")")) {
    const opens = (url.match(/\(/g) ?? []).length;
    const closes = (url.match(/\)/g) ?? []).length;
    if (closes <= opens) break;
    url = url.slice(0, -1);
  }
  return url;
}

function convertNested(content: string, ctx: InlineContext): string {
  if (ctx.depth >= MAX_NESTING_DEPTH) {
    return escapePlain(content, { escapeLiterals: ctx.escapeLiterals, tableCell: ctx.tableCell });
  }
  return convertInline(content, { ...ctx, depth: ctx.depth + 1 });
}

function convertEmphasis(
  input: string,
  start: number,
  ctx: InlineContext,
): { output: string; next: number } | null {
  const char = input[start];

  if (char === "~") {
    if (input[start + 1] !== "~") return null;
    const close = input.indexOf("~~", start + 2);
    if (close === -1) return null;
    const content = input.slice(start + 2, close);
    if (!isEmphasisContent(content)) return null;
    return { output: `-${convertNested(content, ctx)}-`, next: close + 2 };
  }

  if (char !== "*" && char !== "_") return null;

  const triple = char.repeat(3);
  if (input.startsWith(triple, start)) {
    const close = input.indexOf(triple, start + 3);
    if (close === -1) return null;
    const content = input.slice(start + 3, close);
    if (!isEmphasisContent(content)) return null;
    return { output: `*_${convertNested(content, ctx)}_*`, next: close + 3 };
  }

  const double = char.repeat(2);
  if (input.startsWith(double, start)) {
    const close = input.indexOf(double, start + 2);
    if (close === -1 || close === start + 2) return null;
    const content = input.slice(start + 2, close);
    if (!isEmphasisContent(content)) return null;
    return { output: `*${convertNested(content, ctx)}*`, next: close + 2 };
  }

  if (char === "_") {
    const previous = start > 0 ? input[start - 1] : " ";
    if (/[A-Za-z0-9]/.test(previous)) return null;
  }
  const after = input[start + 1];
  if (after === undefined || /\s/.test(after) || after === char) return null;
  const close = findSingleClose(input, char, start + 1);
  if (close === -1) return null;
  const content = input.slice(start + 1, close);
  if (!isEmphasisContent(content)) return null;
  return { output: `_${convertNested(content, ctx)}_`, next: close + 1 };
}

function convertInline(input: string, ctx: InlineContext): string {
  if (!input) return "";
  const { state } = ctx;
  let out = "";
  let index = 0;

  const emitText = (text: string) => {
    out += escapePlain(text, { escapeLiterals: ctx.escapeLiterals, tableCell: ctx.tableCell });
  };

  while (index < input.length) {
    const char = input[index];

    if (char === "\\" && index + 1 < input.length && ESCAPABLE_PUNCTUATION.has(input[index + 1])) {
      const literal = input[index + 1];
      if (literal === "|" && ctx.tableCell) {
        out += "\\|";
      } else if (literal === "{" || literal === "}" || literal === "[" || literal === "]") {
        out += ctx.escapeLiterals ? `\\${literal}` : literal;
      } else {
        out += escapePlain(literal, {
          escapeLiterals: ctx.escapeLiterals,
          tableCell: ctx.tableCell,
        });
      }
      index += 2;
      continue;
    }

    if (char === "`") {
      let run = 1;
      while (index + run < input.length && input[index + run] === "`") run += 1;
      const close = findClosingBackticks(input, index + run, run);
      if (close !== -1) {
        let code = input.slice(index + run, close);
        if (code.startsWith(" ") && code.endsWith(" ") && code.trim().length > 0) {
          code = code.slice(1, -1);
        }
        code = code.replace(/\s*\n\s*/g, " ");
        if (ctx.tableCell) {
          // GFM tables escape a pipe inside a code span as \|; restore it, then re-escape for wiki.
          code = code.replace(/\\\|/g, "|");
        }
        if (ctx.escapeLiterals && ctx.tableCell) {
          code = code.replace(/[\\{}|]/g, "\\$&");
        } else if (ctx.escapeLiterals) {
          code = code.replace(/[\\{}]/g, "\\$&");
        } else if (ctx.tableCell) {
          code = code.replace(/[\\|]/g, "\\$&");
        }
        out += `{{${code}}}`;
        index = close + run;
        continue;
      }
      emitText(input.slice(index, index + run));
      index += run;
      continue;
    }

    if (char === "!" && input[index + 1] === "[") {
      const image = parseLinkAt(input, index + 1);
      if (image) {
        const alt = image.label.trim().replace(/[\\|]/g, "\\$&");
        state.stats.images += 1;
        out += alt ? `!${image.dest}|alt=${alt}!` : `!${image.dest}!`;
        index = image.end;
        continue;
      }
    }

    if (char === "[") {
      const link = parseLinkAt(input, index);
      if (link) {
        state.stats.links += 1;
        const label = link.label.trim();
        if (!label || label === link.dest) {
          out += `[${link.dest}]`;
        } else {
          out += `[${convertNested(link.label, ctx)}|${link.dest}]`;
        }
        index = link.end;
        continue;
      }
    }

    if (char === "<") {
      const slice = input.slice(index, index + 512);
      const autolink = /^<((?:https?:\/\/|mailto:)[^\s<>]+)>/.exec(slice);
      if (autolink) {
        state.stats.links += 1;
        out += `[${autolink[1]}]`;
        index += autolink[0].length;
        continue;
      }
      const br = /^<br\s*\/?>/i.exec(slice);
      if (br) {
        out += ctx.lineBreaks ? WIKI_BREAK : " ";
        index += br[0].length;
        continue;
      }
      const sub = /^<(\/?)(sub|sup)>/i.exec(slice);
      if (sub) {
        out += sub[2].toLowerCase() === "sub" ? "~" : "^";
        index += sub[0].length;
        continue;
      }
      const tag = /^<\/?[A-Za-z][A-Za-z0-9-]*(?:\s[^>\n]*)?\/?>/.exec(slice);
      if (tag) {
        addWarning(
          state,
          ctx.line,
          "Inline HTML tags other than <br>, <sub>, and <sup> were removed.",
        );
        index += tag[0].length;
        continue;
      }
    }

    if (
      char === "h" &&
      (index === 0 || !/[A-Za-z0-9_./:=]/.test(input[index - 1])) &&
      /^https?:\/\//.test(input.slice(index, index + 8))
    ) {
      const url = readBareUrl(input, index);
      if (url.length > 8) {
        state.stats.links += 1;
        out += `[${url}]`;
        index += url.length;
        continue;
      }
    }

    if (char === "*" || char === "_" || char === "~") {
      const emphasis = convertEmphasis(input, index, ctx);
      if (emphasis) {
        out += emphasis.output;
        index = emphasis.next;
        continue;
      }
    }

    if (!SPECIAL_CHARS.has(char)) {
      let end = index + 1;
      while (end < input.length && !SPECIAL_CHARS.has(input[end])) end += 1;
      emitText(input.slice(index, end));
      index = end;
      continue;
    }

    emitText(char);
    index += 1;
  }

  return out;
}

function matchFence(text: string): { char: string; length: number; info: string } | null {
  const match = /^ {0,3}(`{3,}|~{3,})\s*(.*?)\s*$/.exec(text);
  if (!match) return null;
  const marker = match[1];
  const info = match[2];
  if (marker.startsWith("`") && info.includes("`")) return null;
  return { char: marker[0], length: marker.length, info };
}

function matchHeading(text: string): { level: number; content: string } | null {
  const match = /^ {0,3}(#{1,6})(?:\s+(.*?))?\s*$/.exec(text);
  if (!match) return null;
  let content = (match[2] ?? "").trim();
  content = content.replace(/\s+#+\s*$/, "").trim();
  return { level: match[1].length, content };
}

function splitTableRow(line: string): string[] {
  let row = line.trim();
  if (row.startsWith("|")) row = row.slice(1);
  if (row.endsWith("|")) {
    let backslashes = 0;
    for (let index = row.length - 2; index >= 0 && row[index] === "\\"; index -= 1) {
      backslashes += 1;
    }
    if (backslashes % 2 === 0) row = row.slice(0, -1);
  }
  const cells: string[] = [];
  let current = "";
  for (let index = 0; index < row.length; index += 1) {
    const char = row[index];
    if (char === "\\" && index + 1 < row.length && row[index + 1] === "|") {
      current += "\\|";
      index += 1;
      continue;
    }
    if (char === "|") {
      cells.push(current.trim());
      current = "";
      continue;
    }
    current += char;
  }
  cells.push(current.trim());
  return cells;
}

type Alignment = "none" | "left" | "center" | "right";

function parseDelimiterRow(line: string): Alignment[] | null {
  const trimmed = line.trim();
  if (!trimmed.includes("-") || !/^[|\s:-]+$/.test(trimmed)) return null;
  const cells = splitTableRow(trimmed);
  if (cells.length === 0) return null;
  const alignments: Alignment[] = [];
  for (const cell of cells) {
    if (!/^:?-+:?$/.test(cell)) return null;
    if (cell.startsWith(":") && cell.endsWith(":")) alignments.push("center");
    else if (cell.startsWith(":")) alignments.push("left");
    else if (cell.endsWith(":")) alignments.push("right");
    else alignments.push("none");
  }
  return alignments;
}

function isTableStart(lines: SourceLine[], index: number): boolean {
  if (index + 1 >= lines.length) return false;
  const header = lines[index].text;
  if (!header.includes("|")) return false;
  if (/^ {0,3}(?:>|#{1,6}\s|`{3,}|~{3,})/.test(header)) return false;
  const alignments = parseDelimiterRow(lines[index + 1].text);
  if (!alignments) return false;
  return splitTableRow(header).length === alignments.length;
}

function convertCell(raw: string, ctx: BlockContext, line: number): string {
  const segments = raw.split(BR_RE);
  const inlineCtx: InlineContext = {
    state: ctx.state,
    escapeLiterals: ctx.escapeLiterals,
    lineBreaks: ctx.lineBreaks,
    tableCell: true,
    line,
    depth: 0,
  };
  const converted = segments
    .map((segment) => convertInline(segment.trim(), inlineCtx).trim())
    .join(ctx.lineBreaks ? WIKI_BREAK : " ")
    .trim();
  // An empty cell must keep a space; || on a data row would read as a header separator.
  return converted.length > 0 ? converted : " ";
}

function convertTable(
  lines: SourceLine[],
  start: number,
  ctx: BlockContext,
): { output: string; nextIndex: number } {
  const { state } = ctx;
  const headerLine = lines[start];
  const alignments = parseDelimiterRow(lines[start + 1].text) ?? [];
  const headerCells = splitTableRow(headerLine.text);
  const outputRows: string[] = [];
  const header = headerCells.map((cell) => convertCell(cell, ctx, headerLine.number)).join("||");
  outputRows.push(`||${header}||`);

  state.stats.tables += 1;
  state.stats.blocks += 1;
  state.stats.tableRows += 1;
  state.stats.tableCells += headerCells.length;

  if (alignments.some((alignment) => alignment !== "none")) {
    addWarning(
      state,
      headerLine.number,
      `The table on line ${headerLine.number} sets column alignment; wiki markup tables keep the default alignment.`,
    );
  }

  let cursor = start + 2;
  while (cursor < lines.length) {
    const text = lines[cursor].text;
    if (!text.trim() || !text.includes("|")) break;
    if (/^ {0,3}(?:#{1,6}\s|`{3,}|~{3,}|>)/.test(text)) break;
    const cells = splitTableRow(text);
    if (cells.length > headerCells.length) {
      addWarning(
        state,
        lines[cursor].number,
        `Row on line ${lines[cursor].number} has ${cells.length} cells but the header has ${headerCells.length}; extra cells were dropped.`,
      );
      cells.length = headerCells.length;
    } else if (cells.length < headerCells.length) {
      addWarning(
        state,
        lines[cursor].number,
        `Row on line ${lines[cursor].number} has ${cells.length} cells but the header has ${headerCells.length}; missing cells were left empty.`,
      );
      while (cells.length < headerCells.length) cells.push("");
    }
    const row = cells.map((cell) => convertCell(cell, ctx, lines[cursor].number)).join("|");
    outputRows.push(`|${row}|`);
    state.stats.tableRows += 1;
    state.stats.tableCells += headerCells.length;
    cursor += 1;
  }

  return { output: outputRows.join("\n"), nextIndex: cursor };
}

interface RawListItem {
  indent: number;
  ordered: boolean;
  marker: string;
  line: number;
  parts: string[];
}

function convertList(
  lines: SourceLine[],
  start: number,
  ctx: BlockContext,
): { output: string; nextIndex: number } {
  const { state } = ctx;
  const items: RawListItem[] = [];
  let cursor = start;

  while (cursor < lines.length) {
    const raw = lines[cursor].text;
    if (!raw.trim()) {
      let lookahead = cursor + 1;
      while (lookahead < lines.length && !lines[lookahead].text.trim()) lookahead += 1;
      const next = lookahead < lines.length ? lines[lookahead].text : "";
      if (next && !HR_RE.test(next) && LIST_RE.test(next)) {
        cursor = lookahead;
        continue;
      }
      break;
    }
    const item = LIST_RE.exec(raw);
    if (item) {
      items.push({
        indent: item[1].length,
        ordered: /\d/.test(item[2]),
        marker: item[2],
        line: lines[cursor].number,
        parts: [item[3] ?? ""],
      });
      cursor += 1;
      continue;
    }
    const last = items[items.length - 1];
    if (last && /^\s+/.test(raw)) {
      last.parts.push(raw.trim());
      cursor += 1;
      continue;
    }
    break;
  }

  if (items.length === 0) return { output: "", nextIndex: cursor };

  const firstOrdered = items.find((entry) => entry.ordered);
  if (firstOrdered) {
    const startNumber = Number.parseInt(firstOrdered.marker, 10);
    if (Number.isFinite(startNumber) && startNumber !== 1) {
      addWarning(
        state,
        firstOrdered.line,
        `The ordered list on line ${firstOrdered.line} starts at ${startNumber}; wiki markup numbers lists from 1.`,
      );
    }
  }

  const stack: { indent: number; symbol: "*" | "#" }[] = [];
  const outputLines: string[] = [];

  for (const item of items) {
    while (stack.length > 0 && item.indent < stack[stack.length - 1].indent) stack.pop();
    const symbol: "*" | "#" = item.ordered ? "#" : "*";
    if (stack.length > 0 && item.indent === stack[stack.length - 1].indent) {
      stack[stack.length - 1].symbol = symbol;
    } else {
      stack.push({ indent: item.indent, symbol });
    }
    const prefix = stack.map((entry) => entry.symbol).join("");

    let taskPrefix = "";
    let firstPart = item.parts[0] ?? "";
    const task = /^\[([ xX])\]\s+(.*)$/.exec(firstPart);
    if (task) {
      taskPrefix = task[1].toLowerCase() === "x" ? "(/) " : "(x) ";
      firstPart = task[2];
    }

    const inlineCtx: InlineContext = {
      state,
      escapeLiterals: ctx.escapeLiterals,
      lineBreaks: ctx.lineBreaks,
      tableCell: false,
      line: item.line,
      depth: 0,
    };
    const converted = [firstPart.trim(), ...item.parts.slice(1).map((part) => part.trim())]
      .map((part) => convertInline(part, inlineCtx).trim())
      .filter((part, partIndex) => partIndex === 0 || part.length > 0)
      .join(ctx.lineBreaks ? WIKI_BREAK : " ");
    outputLines.push(`${prefix} ${taskPrefix}${converted}`.trimEnd());
  }

  state.stats.lists += 1;
  state.stats.listItems += items.length;
  state.stats.blocks += 1;
  return { output: outputLines.join("\n"), nextIndex: cursor };
}

function startsBlock(lines: SourceLine[], index: number): boolean {
  const text = lines[index].text;
  if (!text.trim()) return true;
  if (matchFence(text) || matchHeading(text) || HR_RE.test(text)) return true;
  if (/^ {0,3}>/.test(text)) return true;
  if (LIST_RE.test(text)) return true;
  return isTableStart(lines, index);
}

function joinParagraph(lines: SourceLine[], lineBreaks: boolean): string {
  let text = "";
  for (let index = 0; index < lines.length; index += 1) {
    const raw = lines[index].text;
    let trimmed = raw.trim();
    let hardBreak = /[ ]{2,}$/.test(raw);
    if (trimmed.endsWith("\\") && !trimmed.endsWith("\\\\")) {
      hardBreak = true;
      trimmed = trimmed.slice(0, -1).trimEnd();
    }
    text += trimmed;
    if (index < lines.length - 1) {
      text += hardBreak && lineBreaks ? WIKI_BREAK : " ";
    }
  }
  return text;
}

function convertBlocks(lines: SourceLine[], ctx: BlockContext): string {
  const { state } = ctx;
  const blocks: string[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index];
    const text = line.text;
    if (!text.trim()) {
      index += 1;
      continue;
    }

    const fence = matchFence(text);
    if (fence) {
      const body: string[] = [];
      let cursor = index + 1;
      let closed = false;
      while (cursor < lines.length) {
        const candidate = lines[cursor].text;
        const close = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(candidate);
        if (close && close[1][0] === fence.char && close[1].length >= fence.length) {
          closed = true;
          break;
        }
        body.push(candidate);
        cursor += 1;
      }
      if (!closed) {
        addWarning(
          state,
          line.number,
          `The code fence opened on line ${line.number} is never closed; it runs to the end of the document.`,
        );
      }
      let language = (fence.info.split(/\s+/)[0] ?? "").trim();
      if (language && !LANGUAGE_RE.test(language)) {
        addWarning(
          state,
          line.number,
          `The code fence on line ${line.number} has an info string that is not a plain language name (${language}); the language was dropped.`,
        );
        language = "";
      }
      const bodyText = body.join("\n");
      if (EMBEDDED_CODE_MACRO_RE.test(bodyText)) {
        addWarning(
          state,
          line.number,
          `The code block on line ${line.number} contains a literal {code} macro; wiki markup closes the block at that line.`,
        );
      }
      state.stats.codeBlocks += 1;
      state.stats.blocks += 1;
      if (!ctx.tablesOnly) {
        const open = language ? `{code:${language}}` : "{code}";
        blocks.push(`${open}\n${bodyText}\n{code}`);
      }
      index = closed ? cursor + 1 : cursor;
      continue;
    }

    const heading = matchHeading(text);
    if (heading) {
      const inlineCtx: InlineContext = {
        state,
        escapeLiterals: ctx.escapeLiterals,
        lineBreaks: ctx.lineBreaks,
        tableCell: false,
        line: line.number,
        depth: 0,
      };
      state.stats.headings += 1;
      state.stats.blocks += 1;
      if (!ctx.tablesOnly) {
        blocks.push(`h${heading.level}. ${convertInline(heading.content, inlineCtx)}`.trimEnd());
      }
      index += 1;
      continue;
    }

    if (HR_RE.test(text)) {
      state.stats.rules += 1;
      state.stats.blocks += 1;
      if (!ctx.tablesOnly) blocks.push("----");
      index += 1;
      continue;
    }

    if (/^ {0,3}>/.test(text)) {
      const quoteLines: SourceLine[] = [];
      let cursor = index;
      while (cursor < lines.length && /^ {0,3}>/.test(lines[cursor].text)) {
        quoteLines.push({
          number: lines[cursor].number,
          text: lines[cursor].text.replace(/^ {0,3}> ?/, ""),
        });
        cursor += 1;
      }
      state.stats.blockquotes += 1;
      state.stats.blocks += 1;
      if (!ctx.tablesOnly) {
        let inner: string;
        if (ctx.depth >= MAX_NESTING_DEPTH) {
          const inlineCtx: InlineContext = {
            state,
            escapeLiterals: ctx.escapeLiterals,
            lineBreaks: ctx.lineBreaks,
            tableCell: false,
            line: line.number,
            depth: 0,
          };
          inner = convertInline(quoteLines.map((entry) => entry.text.trim()).join(" "), inlineCtx);
        } else {
          inner = convertBlocks(quoteLines, {
            ...ctx,
            depth: ctx.depth + 1,
            tablesOnly: false,
          });
        }
        blocks.push(`{quote}\n${inner}\n{quote}`);
      }
      index = cursor;
      continue;
    }

    if (isTableStart(lines, index)) {
      const table = convertTable(lines, index, ctx);
      blocks.push(table.output);
      index = table.nextIndex;
      continue;
    }

    if (LIST_RE.test(text)) {
      const list = convertList(lines, index, ctx);
      if (!ctx.tablesOnly && list.output) blocks.push(list.output);
      index = list.nextIndex;
      continue;
    }

    const paragraphLines: SourceLine[] = [line];
    let cursor = index + 1;
    let setextLevel: number | null = null;
    while (cursor < lines.length) {
      const candidate = lines[cursor].text;
      if (!candidate.trim()) break;
      const setext = SETEXT_RE.exec(candidate);
      if (setext) {
        if (paragraphLines.length === 1) {
          setextLevel = setext[1].startsWith("=") ? 1 : 2;
          cursor += 1;
        }
        break;
      }
      if (startsBlock(lines, cursor)) break;
      paragraphLines.push(lines[cursor]);
      cursor += 1;
    }

    const inlineCtx: InlineContext = {
      state,
      escapeLiterals: ctx.escapeLiterals,
      lineBreaks: ctx.lineBreaks,
      tableCell: false,
      line: line.number,
      depth: 0,
    };

    if (setextLevel !== null) {
      state.stats.headings += 1;
      state.stats.blocks += 1;
      if (!ctx.tablesOnly) {
        blocks.push(`h${setextLevel}. ${convertInline(paragraphLines[0].text.trim(), inlineCtx)}`);
      }
    } else {
      state.stats.paragraphs += 1;
      state.stats.blocks += 1;
      if (!ctx.tablesOnly) {
        blocks.push(convertInline(joinParagraph(paragraphLines, ctx.lineBreaks), inlineCtx));
      }
    }
    index = cursor;
  }

  return blocks.join("\n\n");
}

/** Convert Markdown text (tables, headings, lists, quotes, links, and code) to wiki markup. */
export function convertMarkdown(input: string, options: ConvertOptions = {}): ConvertResult {
  const escapeLiterals = options.escapeLiterals ?? true;
  const lineBreaks = options.lineBreaks ?? true;
  const tablesOnly = options.tablesOnly ?? false;
  const stats = createStats();

  if (typeof input !== "string" || !input.trim()) {
    return {
      ok: false,
      error: "Paste a Markdown table or document to convert.",
      warnings: [],
      stats,
    };
  }

  if (input.length > MAX_INPUT_CHARS) {
    return {
      ok: false,
      error: `Input is ${input.length.toLocaleString("en-US")} characters, over the ${MAX_INPUT_CHARS.toLocaleString("en-US")}-character limit. Split the document and convert it in parts.`,
      warnings: [],
      stats,
    };
  }

  const normalized = input.replace(/\r\n?/g, "\n");
  const rawLines = normalized.split("\n");
  stats.characters = input.length;
  stats.lines = rawLines.length;

  const state: State = { warnings: [], warningKeys: new Set(), stats };
  const lines: SourceLine[] = rawLines.map((raw, lineIndex) => ({
    number: lineIndex + 1,
    text: /^\t/.test(raw) ? raw.replace(/^\t+/, (tabs) => "    ".repeat(tabs.length)) : raw,
  }));

  const output = convertBlocks(lines, {
    state,
    escapeLiterals,
    lineBreaks,
    tablesOnly,
    depth: 0,
  });

  if (tablesOnly && stats.tables === 0) {
    addWarning(state, null, "No Markdown tables were found, so the tables-only output is empty.");
  }

  return { ok: true, output: output.trim(), warnings: state.warnings, stats };
}
