export interface FrontmatterOptions {
  indent: 2 | 4;
  sortKeys: boolean;
  includeBody: boolean;
}

export const DEFAULT_OPTIONS: FrontmatterOptions = {
  indent: 2,
  sortKeys: false,
  includeBody: false,
};

export interface FrontmatterStats {
  documentCount: number;
  fieldCount: number;
  inputBytes: number;
  outputBytes: number;
  lineCount: number;
  bodyCharacters: number;
}

export type FrontmatterResult =
  | { ok: true; data: string; stats: FrontmatterStats }
  | { ok: false; error: string; line?: number; column?: number };

interface SrcLine {
  indent: number;
  text: string;
  lineNo: number;
}

class FrontmatterError extends Error {
  line: number;
  column: number;

  constructor(message: string, line: number, column: number) {
    super(message);
    this.name = "FrontmatterError";
    this.line = line;
    this.column = column;
  }
}

export const SAMPLE_INPUT = `---
title: "Shipping a static blog with Astro"
description: Audit-ready metadata for a 42-post content collection.
pubDate: 2026-12-12
draft: false
author:
  name: Kabir Nair
  role: Documentation author
  socials:
    - platform: github
      handle: kabirn
    - platform: x
      handle: "@kabir"
tags: [astro, markdown, seo]
canonical: https://pravinbuilds.dev/blog/astro-metadata/
hero:
  src: /images/astro-hero.avif
  width: 1600
  caption: >-
    Frontmatter stays flat until a nested social link
    list appears.
summary: |
  A multi-line summary block that keeps
  its line breaks in JSON.
---

Static site generators read this block before they render anything.
Need JSON instead? Paste the header above.

---

---
title: Upgrading Hugo frontmatter without breaking dates
pubDate: 2026-11-02
draft: true
tags:
  - hugo
  - yaml
aliases: []
---

Hugo also accepts YAML frontmatter between triple dashes.
`;

function fail(message: string, line: number, column: number): never {
  throw new FrontmatterError(message, line, column);
}

function isSequenceLine(text: string): boolean {
  return text === "-" || text.startsWith("- ");
}

function isFlowStart(text: string): boolean {
  const head = text[0];
  return head === "[" || head === "{";
}

function isBlockScalarHeader(text: string): boolean {
  return /^[|>][+-]?\d*$/.test(text);
}

function skipBlank(lines: SrcLine[], index: number): number {
  let i = index;
  while (i < lines.length && lines[i].text.trim() === "") i++;
  return i;
}

function stripInlineComment(value: string): string {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (inDouble) {
      if (ch === "\\") i++;
      else if (ch === '"') inDouble = false;
      continue;
    }
    if (inSingle) {
      if (ch === "'") {
        if (value[i + 1] === "'") i++;
        else inSingle = false;
      }
      continue;
    }
    if (ch === '"') inDouble = true;
    else if (ch === "'") inSingle = true;
    else if (ch === "#" && (i === 0 || /\s/.test(value[i - 1]))) {
      return value.slice(0, i).trimEnd();
    }
  }
  return value.trimEnd();
}

function splitKeyValue(text: string): { key: string; rest: string } | null {
  let inSingle = false;
  let inDouble = false;
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inDouble) {
      if (ch === "\\") i++;
      else if (ch === '"') inDouble = false;
      continue;
    }
    if (inSingle) {
      if (ch === "'") {
        if (text[i + 1] === "'") i++;
        else inSingle = false;
      }
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      continue;
    }
    if (ch === "'") {
      inSingle = true;
      continue;
    }
    if (ch === "[" || ch === "{") depth++;
    else if (ch === "]" || ch === "}") depth--;
    else if (ch === ":" && depth <= 0) {
      const next = text[i + 1];
      if (next === undefined || /\s/.test(next)) {
        return { key: text.slice(0, i).trim(), rest: text.slice(i + 1) };
      }
    }
  }
  return null;
}

function parsePlainScalar(raw: string): unknown {
  const value = raw.trim();
  if (value === "" || value === "~") return null;
  if (/^null$/i.test(value)) return null;
  if (/^true$/i.test(value)) return true;
  if (/^false$/i.test(value)) return false;
  if (/^[-+]?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][-+]?\d+)?$/.test(value)) {
    return Number(value);
  }
  if (/^[+-]?\.(?:inf|Inf|INF)$/.test(value)) return value;
  return value;
}

function unquoteKey(rawKey: string, line: number, column: number): string {
  const key = rawKey.trim();
  if (key === "") fail("Found a colon without a key name.", line, column);
  if (key.startsWith('"') || key.startsWith("'")) {
    const parsed = parseQuoted(key, line, column);
    return String(parsed);
  }
  if (key.includes('"') || key.includes("'")) {
    fail(`Unquoted key "${key}" contains a quote character.`, line, column);
  }
  return key;
}

function parseDoubleQuoted(text: string, line: number, column: number): string {
  if (!/^"(?:[^"\\]|\\.)*"$/.test(text)) {
    fail("Unterminated or invalid double-quoted string.", line, column);
  }
  try {
    return JSON.parse(text) as string;
  } catch {
    fail(
      'Invalid escape sequence in double-quoted string. Use \\\\, \\", \\n, \\t, or \\uXXXX.',
      line,
      column,
    );
  }
}

function parseSingleQuoted(text: string, line: number, column: number): string {
  if (!/^'(?:[^']|'')*'$/.test(text)) {
    fail("Unterminated single-quoted string.", line, column);
  }
  return text.slice(1, -1).replace(/''/g, "'");
}

function parseQuoted(text: string, line: number, column: number): string {
  return text.startsWith('"')
    ? parseDoubleQuoted(text, line, column)
    : parseSingleQuoted(text, line, column);
}

function parseFlow(text: string, line: number, column: number): unknown {
  let pos = 0;

  const skipWs = () => {
    while (pos < text.length && /\s/.test(text[pos])) pos++;
  };

  const parseValue = (): unknown => {
    skipWs();
    const ch = text[pos];
    if (ch === undefined) fail("Unexpected end of inline value.", line, column + pos);
    if (ch === "[") {
      pos++;
      const items: unknown[] = [];
      skipWs();
      if (text[pos] === "]") {
        pos++;
        return items;
      }
      while (true) {
        items.push(parseValue());
        skipWs();
        const sep = text[pos];
        if (sep === ",") {
          pos++;
          continue;
        }
        if (sep === "]") {
          pos++;
          return items;
        }
        fail("Expected a comma or a closing bracket in the inline array.", line, column + pos);
      }
    }
    if (ch === "{") {
      pos++;
      const obj: Record<string, unknown> = {};
      skipWs();
      if (text[pos] === "}") {
        pos++;
        return obj;
      }
      while (true) {
        skipWs();
        const keyStart = pos;
        let inQuotes: string | null = null;
        while (pos < text.length) {
          const c = text[pos];
          if (inQuotes === '"') {
            if (c === "\\") pos++;
            else if (c === '"') inQuotes = null;
          } else if (inQuotes === "'") {
            if (c === "'") inQuotes = null;
          } else if (c === '"' || c === "'") {
            inQuotes = c;
          } else if (c === ":") {
            break;
          }
          pos++;
        }
        if (text[pos] !== ":") {
          fail("Expected a colon inside the inline object.", line, column + pos);
        }
        const rawKey = text.slice(keyStart, pos).trim();
        pos++;
        const key = unquoteKey(rawKey, line, column + keyStart);
        obj[key] = parseValue();
        skipWs();
        const sep = text[pos];
        if (sep === ",") {
          pos++;
          continue;
        }
        if (sep === "}") {
          pos++;
          return obj;
        }
        fail("Expected a comma or a closing brace in the inline object.", line, column + pos);
      }
    }
    if (ch === '"') {
      const start = pos;
      pos++;
      while (pos < text.length) {
        if (text[pos] === "\\") pos += 2;
        else if (text[pos] === '"') {
          pos++;
          break;
        } else pos++;
      }
      return parseDoubleQuoted(text.slice(start, pos), line, column + start);
    }
    if (ch === "'") {
      const start = pos;
      pos++;
      while (pos < text.length) {
        if (text[pos] === "'") {
          if (text[pos + 1] === "'") pos += 2;
          else {
            pos++;
            break;
          }
        } else pos++;
      }
      return parseSingleQuoted(text.slice(start, pos), line, column + start);
    }
    const start = pos;
    while (pos < text.length && text[pos] !== "," && text[pos] !== "]" && text[pos] !== "}") {
      pos++;
    }
    return parsePlainScalar(text.slice(start, pos));
  };

  const value = parseValue();
  skipWs();
  if (pos !== text.length) {
    fail("Unexpected characters after the inline value.", line, column + pos);
  }
  return value;
}

function parseInlineValue(text: string, line: number, column: number): unknown {
  const value = text.trim();
  if (value.startsWith('"') || value.startsWith("'")) return parseQuoted(value, line, column);
  if (isFlowStart(value)) return parseFlow(value, line, column);
  return parsePlainScalar(value);
}

function readBlockScalar(
  lines: SrcLine[],
  startIndex: number,
  parentIndent: number,
  header: string,
): [string, number] {
  const collected: { indent: number; text: string }[] = [];
  let i = startIndex;
  while (i < lines.length) {
    const current = lines[i];
    const blank = current.text.trim() === "";
    if (!blank && current.indent <= parentIndent) break;
    collected.push({ indent: current.indent, text: current.text });
    i++;
  }

  const nonEmpty = collected.filter((entry) => entry.text.trim() !== "");
  if (nonEmpty.length === 0) return ["", i];

  const minIndent = Math.min(...nonEmpty.map((entry) => entry.indent));
  const dedented = collected.map((entry) =>
    entry.text.trim() === ""
      ? ""
      : `${" ".repeat(Math.max(0, entry.indent - minIndent))}${entry.text}`,
  );

  let end = dedented.length;
  while (end > 0 && dedented[end - 1].trim() === "") end--;
  const core = dedented.slice(0, end);
  const trailingBlankLines = dedented.length - end;

  let body: string;
  if (header.startsWith("|")) {
    body = core.join("\n");
  } else {
    let folded = "";
    for (const entry of core) {
      if (entry === "") {
        folded += "\n";
      } else if (folded === "" || folded.endsWith("\n")) {
        folded += entry;
      } else {
        folded += ` ${entry}`;
      }
    }
    body = folded;
  }

  const chomp = header.length > 1 && (header[1] === "-" || header[1] === "+") ? header[1] : "";
  if (core.length === 0) {
    if (chomp === "-") return ["", i];
    return ["\n", i];
  }
  if (chomp === "-") return [body, i];
  if (chomp === "+") {
    return [`${body}${"\n".repeat(1 + trailingBlankLines)}`, i];
  }
  // Clip: a single trailing newline, plus folded blank lines already in the body.
  return [body.endsWith("\n") ? body : `${body}\n`, i];
}

function parseSequence(lines: SrcLine[], index: number, indent: number): [unknown[], number] {
  const items: unknown[] = [];
  let i = index;

  while (true) {
    i = skipBlank(lines, i);
    if (i >= lines.length) break;
    const line = lines[i];
    if (line.indent < indent) break;
    if (line.indent > indent) {
      fail(
        `Unexpected indentation of ${line.indent} spaces inside a list.`,
        line.lineNo,
        line.indent + 1,
      );
    }
    if (!isSequenceLine(line.text)) break;

    const afterDash = line.text.slice(1);
    const leadingSpaces = afterDash.length - afterDash.trimStart().length;
    const itemIndent = line.indent + 1 + leadingSpaces;
    const rest = afterDash.trimStart();
    const content = stripInlineComment(rest);

    if (content === "") {
      const next = skipBlank(lines, i + 1);
      if (next < lines.length && lines[next].indent > indent) {
        const [value, after] = parseBlock(lines, next, lines[next].indent);
        items.push(value);
        i = after;
      } else {
        items.push(null);
        i += 1;
      }
      continue;
    }

    if (isBlockScalarHeader(content)) {
      const [value, after] = readBlockScalar(lines, i + 1, line.indent, content);
      items.push(value);
      i = after;
      continue;
    }

    if (!isFlowStart(content) && splitKeyValue(content) !== null) {
      const [obj, after] = parseMapEntries(lines, i + 1, itemIndent, {
        text: rest,
        lineNo: line.lineNo,
        column: itemIndent + 1,
      });
      items.push(obj);
      i = after;
      continue;
    }

    items.push(parseInlineValue(rest, line.lineNo, itemIndent + 1));
    i += 1;
  }

  return [items, i];
}

interface SeedEntry {
  text: string;
  lineNo: number;
  column: number;
}

function parseMapEntries(
  lines: SrcLine[],
  index: number,
  indent: number,
  seed?: SeedEntry,
): [Record<string, unknown>, number] {
  const result: Record<string, unknown> = {};
  let i = index;
  let pending: SeedEntry | null = seed ?? null;

  while (true) {
    let content: string;
    let lineNo: number;
    let baseColumn: number;
    let nextIndex: number;

    if (pending) {
      content = pending.text;
      lineNo = pending.lineNo;
      baseColumn = pending.column;
      nextIndex = i;
      pending = null;
    } else {
      i = skipBlank(lines, i);
      if (i >= lines.length) break;
      const line = lines[i];
      if (line.indent < indent) break;
      if (line.indent > indent) {
        fail(
          `Unexpected indentation of ${line.indent} spaces. Sibling keys must align at ${indent} spaces.`,
          line.lineNo,
          line.indent + 1,
        );
      }
      content = line.text;
      lineNo = line.lineNo;
      baseColumn = indent + 1;
      nextIndex = i + 1;
    }

    const trimmed = stripInlineComment(content);
    if (trimmed === "") {
      i = nextIndex;
      continue;
    }

    const pair = splitKeyValue(trimmed);
    if (!pair) {
      fail(
        `Expected "key: value" but found "${trimmed.slice(0, 48)}". A frontmatter line must be a mapping entry.`,
        lineNo,
        baseColumn,
      );
    }

    const key = unquoteKey(pair.key, lineNo, baseColumn);
    if (Object.prototype.hasOwnProperty.call(result, key)) {
      fail(`Duplicate key "${key}". Remove one of the repeated keys.`, lineNo, baseColumn);
    }

    const rest = pair.rest.trim();
    let value: unknown;

    if (rest === "") {
      const next = skipBlank(lines, nextIndex);
      if (next < lines.length && lines[next].indent > indent) {
        const [nested, after] = parseBlock(lines, next, lines[next].indent);
        value = nested;
        i = after;
      } else {
        value = null;
        i = nextIndex;
      }
    } else if (isBlockScalarHeader(rest)) {
      const [scalar, after] = readBlockScalar(lines, nextIndex, indent, rest);
      value = scalar;
      i = after;
    } else {
      value = parseInlineValue(rest, lineNo, baseColumn + pair.key.length + 2);
      i = nextIndex;
    }

    result[key] = value;
  }

  return [result, i];
}

function parseBlock(lines: SrcLine[], index: number, indent: number): [unknown, number] {
  const first = lines[index];
  if (isSequenceLine(first.text)) return parseSequence(lines, index, indent);
  return parseMapEntries(lines, index, indent);
}

function buildSrcLines(rawLines: string[], startLine: number): SrcLine[] {
  return rawLines.map((raw, offset) => {
    let indent = 0;
    while (indent < raw.length && raw[indent] === " ") indent++;
    if (raw[indent] === "\t") {
      fail("Tabs cannot indent YAML. Use spaces.", startLine + offset, indent + 1);
    }
    return {
      indent,
      text: raw.slice(indent).trimEnd(),
      lineNo: startLine + offset,
    };
  });
}

function parseFrontmatterBlock(rawLines: string[], startLine: number): unknown {
  const lines = buildSrcLines(rawLines, startLine);
  const first = skipBlank(lines, 0);
  if (first >= lines.length) return {};

  if (lines[first].indent > 0) {
    fail(
      "Frontmatter keys must start at column 1, without leading spaces.",
      lines[first].lineNo,
      lines[first].indent + 1,
    );
  }

  const [value, next] = parseBlock(lines, first, 0);
  const leftover = skipBlank(lines, next);
  if (leftover < lines.length) {
    const line = lines[leftover];
    fail(
      `Unexpected content "${line.text.slice(0, 40)}" after the frontmatter mapping ended.`,
      line.lineNo,
      line.indent + 1,
    );
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    fail("Frontmatter must be a YAML mapping of key: value pairs.", startLine, 1);
  }
  return value;
}

interface RawDocument {
  lines: string[];
  startLine: number;
  body: string;
}

const DOC_START_KEY_RE = /^(?:[A-Za-z_$][\w$.-]*|"[^"]+"|'[^']+'):(?:\s|$)/;

function looksLikeDocumentStart(rawLines: string[], index: number): boolean {
  if (rawLines[index].trim() !== "---") return false;
  let probe = index + 1;
  while (probe < rawLines.length && rawLines[probe].trim() === "") probe++;
  if (probe >= rawLines.length) return false;
  return DOC_START_KEY_RE.test(rawLines[probe].trim());
}

function splitDocuments(input: string): RawDocument[] {
  const rawText = input.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const rawLines = rawText.split("\n");
  const documents: RawDocument[] = [];
  let i = 0;

  while (true) {
    while (i < rawLines.length && rawLines[i].trim() === "") i++;
    if (i >= rawLines.length) break;

    if (rawLines[i].trim() === "+++") {
      fail(
        "This looks like TOML frontmatter (+++). This converter reads YAML frontmatter delimited by --- lines.",
        i + 1,
        1,
      );
    }

    if (rawLines[i].trim() !== "---") {
      if (documents.length === 0) {
        fail('No YAML frontmatter found. The document must start with a "---" line.', i + 1, 1);
      }
      fail('Expected a "---" line to start the next document.', i + 1, 1);
    }

    let close = i + 1;
    while (close < rawLines.length) {
      const trimmed = rawLines[close].trimEnd();
      if (trimmed === "---" || trimmed === "...") break;
      close++;
    }
    if (close >= rawLines.length) {
      fail('Missing closing "---" line for this frontmatter block.', i + 1, 1);
    }

    const fmStartLine = i + 2;
    const fmLines = rawLines.slice(i + 1, close);

    let next = close + 1;
    while (next < rawLines.length) {
      if (looksLikeDocumentStart(rawLines, next)) break;
      next++;
    }

    const bodyLines = rawLines.slice(close + 1, next);
    documents.push({
      lines: fmLines,
      startLine: fmStartLine,
      body: bodyLines.join("\n").trim(),
    });

    if (next >= rawLines.length) break;
    i = next;
  }

  return documents;
}

function countFields(value: unknown): number {
  if (Array.isArray(value)) return value.reduce<number>((sum, item) => sum + countFields(item), 0);
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>);
    return entries.length + entries.reduce<number>((sum, [, item]) => sum + countFields(item), 0);
  }
  return 0;
}

function sortDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortDeep);
  if (value && typeof value === "object") {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      sorted[key] = sortDeep((value as Record<string, unknown>)[key]);
    }
    return sorted;
  }
  return value;
}

export function convertFrontmatter(
  input: string,
  options: FrontmatterOptions = DEFAULT_OPTIONS,
): FrontmatterResult {
  if (!input.trim()) {
    return { ok: false, error: "Input is empty. Paste a Markdown file with YAML frontmatter." };
  }

  try {
    const documents = splitDocuments(input);
    if (documents.length === 0) {
      return {
        ok: false,
        error: 'No YAML frontmatter found. The document must start with a "---" line.',
      };
    }

    const parsed = documents.map((doc) => {
      const data = parseFrontmatterBlock(doc.lines, doc.startLine);
      if (options.includeBody) {
        return { ...(data as Record<string, unknown>), body: doc.body };
      }
      return data;
    });

    const value: unknown =
      parsed.length === 1 ? parsed[0] : parsed.map((entry) => entry as unknown);
    const normalized = options.sortKeys ? sortDeep(value) : value;
    const output = JSON.stringify(normalized, null, options.indent);
    const encoder = new TextEncoder();

    return {
      ok: true,
      data: output,
      stats: {
        documentCount: documents.length,
        fieldCount: parsed.reduce<number>((sum, doc) => sum + countFields(doc), 0),
        inputBytes: encoder.encode(input).length,
        outputBytes: encoder.encode(output).length,
        lineCount: output.split("\n").length,
        bodyCharacters: documents.reduce((sum, doc) => sum + doc.body.length, 0),
      },
    };
  } catch (error) {
    if (error instanceof FrontmatterError) {
      return {
        ok: false,
        error: `Line ${error.line}, Col ${error.column}: ${error.message}`,
        line: error.line,
        column: error.column,
      };
    }
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Could not parse this frontmatter.",
    };
  }
}
