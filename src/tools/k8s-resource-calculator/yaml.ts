export interface EntryPos {
  line: number;
  column: number;
}

export interface NodeMeta {
  line: number;
  column: number;
  entries: Record<string, EntryPos>;
}

export interface ParsedYamlDocument {
  value: unknown;
  meta: WeakMap<object, NodeMeta>;
}

export class YamlError extends Error {
  line: number;
  column: number;

  constructor(message: string, line: number, column: number) {
    super(message);
    this.name = "YamlError";
    this.line = line;
    this.column = column;
  }
}

export class ManifestError extends Error {
  field: string;
  line?: number;
  column?: number;

  constructor(message: string, field: string, line?: number, column?: number) {
    super(message);
    this.name = "ManifestError";
    this.field = field;
    this.line = line;
    this.column = column;
  }
}

interface SrcLine {
  indent: number;
  text: string;
  lineNo: number;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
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
    if (ch === '"') inDouble = true;
    else if (ch === "'") inSingle = true;
    else if (ch === "[" || ch === "{") depth++;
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
  if (/^[-+]?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][-+]?\d+)?$/.test(value)) return Number(value);
  return value;
}

function parseDoubleQuoted(text: string, line: number, column: number): string {
  if (!/^"(?:[^"\\]|\\.|\\\n)*"$/.test(text)) {
    throw new YamlError("Unterminated or invalid double-quoted string.", line, column);
  }
  try {
    return JSON.parse(text.replace(/\\\n/g, "")) as string;
  } catch {
    throw new YamlError("Invalid escape sequence in double-quoted string.", line, column);
  }
}

function parseSingleQuoted(text: string, line: number, column: number): string {
  if (!/^'(?:[^']|'')*'$/.test(text)) {
    throw new YamlError("Unterminated single-quoted string.", line, column);
  }
  return text.slice(1, -1).replace(/''/g, "'");
}

function unquoteKey(rawKey: string, line: number, column: number): string {
  const key = rawKey.trim();
  if (key === "") throw new YamlError("Found a colon without a key name.", line, column);
  if (key.startsWith('"') || key.startsWith("'")) {
    const parsed = key.startsWith('"')
      ? parseDoubleQuoted(key, line, column)
      : parseSingleQuoted(key, line, column);
    return String(parsed);
  }
  return key;
}

function isBlockScalarHeader(text: string): boolean {
  return /^[|>][+-]?\d*$/.test(text);
}

function isSequenceLine(text: string): boolean {
  return text === "-" || text.startsWith("- ");
}

function isIgnorable(line: SrcLine): boolean {
  const trimmed = line.text.trim();
  return trimmed === "" || trimmed.startsWith("#");
}

function skipIgnorable(lines: SrcLine[], index: number): number {
  let i = index;
  while (i < lines.length && isIgnorable(lines[i])) i++;
  return i;
}

function readBlockScalar(
  lines: SrcLine[],
  startIndex: number,
  parentIndent: number,
  header: string,
): [string, number] {
  const collected: SrcLine[] = [];
  let i = startIndex;
  while (i < lines.length) {
    const current = lines[i];
    if (current.text.trim() !== "" && current.indent <= parentIndent) break;
    collected.push(current);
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
  while (end > 0 && dedented[end - 1] === "") end--;
  const core = dedented.slice(0, end);
  let body: string;
  if (header.startsWith("|")) {
    body = core.join("\n");
  } else {
    let folded = "";
    for (const entry of core) {
      if (entry === "") folded += "\n";
      else if (folded === "" || folded.endsWith("\n")) folded += entry;
      else folded += ` ${entry}`;
    }
    body = folded;
  }
  const chomp = header.length > 1 && (header[1] === "-" || header[1] === "+") ? header[1] : "";
  if (chomp === "-") return [body, i];
  return [body.endsWith("\n") ? body : `${body}\n`, i];
}

export function parseYamlDocument(
  input: string,
  field = "manifest",
  limits: { maxChars: number; maxLines: number } = { maxChars: 100_000, maxLines: 4_000 },
): ParsedYamlDocument {
  if (input.length > limits.maxChars) {
    throw new ManifestError(
      `Manifest is ${input.length.toLocaleString("en-US")} characters; keep it under ${limits.maxChars.toLocaleString("en-US")} characters.`,
      field,
    );
  }
  const normalized = input.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const rawLines = normalized.split("\n");
  if (rawLines.length > limits.maxLines) {
    throw new ManifestError(
      `Manifest has ${rawLines.length} lines; keep it under ${limits.maxLines.toLocaleString("en-US")} lines.`,
      field,
    );
  }

  const lines: SrcLine[] = [];
  let contentSeen = false;
  let ended = false;
  for (let i = 0; i < rawLines.length; i++) {
    const raw = rawLines[i];
    const trimmed = raw.trim();
    const lineNo = i + 1;
    if (trimmed === "---") {
      if (contentSeen) {
        throw new ManifestError(
          "Multi-document YAML is not supported. Paste one manifest at a time.",
          field,
          lineNo,
          1,
        );
      }
      continue;
    }
    if (trimmed === "...") {
      ended = true;
      continue;
    }
    let indent = 0;
    while (indent < raw.length && raw[indent] === " ") indent++;
    if (raw[indent] === "\t") {
      throw new ManifestError("Tabs cannot indent YAML. Use spaces.", field, lineNo, indent + 1);
    }
    const text = raw.slice(indent).trimEnd();
    if (text === "" || text.startsWith("#")) {
      lines.push({ indent, text, lineNo });
      continue;
    }
    if (ended) {
      throw new ManifestError(
        "Multi-document YAML is not supported. Paste one manifest at a time.",
        field,
        lineNo,
        1,
      );
    }
    contentSeen = true;
    lines.push({ indent, text, lineNo });
  }

  const meta = new WeakMap<object, NodeMeta>();
  const ensureMeta = (obj: object, line: number, column: number): NodeMeta => {
    let entry = meta.get(obj);
    if (!entry) {
      entry = { line, column, entries: {} };
      meta.set(obj, entry);
    }
    return entry;
  };

  const parseFlow = (text: string, line: number, startColumn: number): unknown => {
    let pos = 0;
    const skipWs = () => {
      while (pos < text.length && /\s/.test(text[pos])) pos++;
    };
    const parseValue = (): unknown => {
      skipWs();
      const ch = text[pos];
      if (ch === undefined) {
        throw new YamlError("Unexpected end of inline value.", line, startColumn + pos);
      }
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
          throw new YamlError(
            "Expected a comma or closing bracket in the inline list.",
            line,
            startColumn + pos,
          );
        }
      }
      if (ch === "{") {
        const obj: Record<string, unknown> = {};
        ensureMeta(obj, line, startColumn + pos);
        pos++;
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
            } else if (c === ":") break;
            pos++;
          }
          if (text[pos] !== ":") {
            throw new YamlError(
              "Expected a colon inside the inline mapping.",
              line,
              startColumn + pos,
            );
          }
          const rawKey = text.slice(keyStart, pos).trim();
          const key = unquoteKey(rawKey, line, startColumn + keyStart);
          pos++;
          const node = ensureMeta(obj, line, startColumn);
          const entryColumn = startColumn + keyStart;
          if (Object.hasOwn(obj, key)) {
            throw new YamlError(
              `Duplicate key "${key}". Remove one of the repeated keys.`,
              line,
              entryColumn,
            );
          }
          node.entries[key] = { line, column: entryColumn };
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
          throw new YamlError(
            "Expected a comma or closing brace in the inline mapping.",
            line,
            startColumn + pos,
          );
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
        return parseDoubleQuoted(text.slice(start, pos), line, startColumn + start);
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
        return parseSingleQuoted(text.slice(start, pos), line, startColumn + start);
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
      throw new YamlError("Unexpected characters after the inline value.", line, startColumn + pos);
    }
    return value;
  };

  const parseInlineValue = (text: string, line: number, column: number): unknown => {
    const leading = text.length - text.trimStart().length;
    const value = text.trim();
    const col = column + leading;
    if (value.startsWith("&") || value.startsWith("*") || value.startsWith("!")) {
      throw new YamlError(
        "YAML anchors, aliases, and tags are not supported. Expand the manifest first.",
        line,
        col,
      );
    }
    if (value.startsWith('"') || value.startsWith("'")) {
      return value.startsWith('"')
        ? parseDoubleQuoted(value, line, col)
        : parseSingleQuoted(value, line, col);
    }
    if (value.startsWith("[") || value.startsWith("{")) return parseFlow(value, line, col);
    return parsePlainScalar(value);
  };

  const parseSequence = (index: number, indent: number): [unknown[], number] => {
    const items: unknown[] = [];
    let i = index;
    while (true) {
      i = skipIgnorable(lines, i);
      if (i >= lines.length) break;
      const line = lines[i];
      if (line.indent < indent) break;
      if (line.indent > indent) {
        throw new ManifestError(
          `Unexpected indentation of ${line.indent} spaces inside a list.`,
          field,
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
        const next = skipIgnorable(lines, i + 1);
        if (next < lines.length && lines[next].indent > indent) {
          const [value, after] = parseBlock(next, lines[next].indent);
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
      if (!content.startsWith("[") && !content.startsWith("{") && splitKeyValue(content)) {
        const [obj, after] = parseMapEntries(i + 1, itemIndent, {
          text: rest,
          lineNo: line.lineNo,
          column: itemIndent + 1,
        });
        items.push(obj);
        i = after;
        continue;
      }
      items.push(parseInlineValue(afterDash, line.lineNo, line.indent + 2));
      i += 1;
    }
    return [items, i];
  };

  const parseMapEntries = (
    index: number,
    indent: number,
    seed?: { text: string; lineNo: number; column: number },
  ): [Record<string, unknown>, number] => {
    const result: Record<string, unknown> = {};
    let metaSet = false;
    let i = index;
    let pending: { text: string; lineNo: number; column: number } | null = seed ?? null;
    if (seed) {
      ensureMeta(result, seed.lineNo, seed.column);
      metaSet = true;
    }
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
        i = skipIgnorable(lines, i);
        if (i >= lines.length) break;
        const line = lines[i];
        if (line.indent < indent) break;
        if (line.indent > indent) {
          throw new ManifestError(
            `Unexpected indentation of ${line.indent} spaces. Sibling keys must align at ${indent} spaces.`,
            field,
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
        throw new ManifestError(
          `Expected "key: value" but found "${trimmed.slice(0, 48)}".`,
          field,
          lineNo,
          baseColumn,
        );
      }
      const key = unquoteKey(pair.key, lineNo, baseColumn);
      if (Object.hasOwn(result, key)) {
        throw new ManifestError(
          `Duplicate key "${key}". Remove one of the repeated keys.`,
          field,
          lineNo,
          baseColumn,
        );
      }
      if (!metaSet) {
        ensureMeta(result, lineNo, baseColumn);
        metaSet = true;
      }
      const node = ensureMeta(result, lineNo, baseColumn);
      node.entries[key] = { line: lineNo, column: baseColumn };

      const rawRest = pair.rest;
      const rest = rawRest.trim();
      let value: unknown;
      if (rest === "") {
        const next = skipIgnorable(lines, nextIndex);
        if (next < lines.length && lines[next].indent > indent) {
          const [nested, after] = parseBlock(next, lines[next].indent);
          value = nested;
          if (isRecord(nested) && !meta.has(nested)) ensureMeta(nested, lineNo, baseColumn);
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
        value = parseInlineValue(rawRest, lineNo, baseColumn + pair.key.length + 1);
        i = nextIndex;
      }
      result[key] = value;
    }
    return [result, i];
  };

  const parseBlock = (index: number, indent: number): [unknown, number] => {
    const first = lines[index];
    if (isSequenceLine(first.text)) return parseSequence(index, indent);
    return parseMapEntries(index, indent);
  };

  const first = skipIgnorable(lines, 0);
  if (first >= lines.length) {
    throw new ManifestError(
      "Manifest is empty. Paste a Kubernetes Pod or workload YAML, or click Load Example.",
      field,
      1,
      1,
    );
  }
  if (lines[first].indent !== 0) {
    throw new ManifestError(
      "Top-level keys must start at column 1 without leading spaces.",
      field,
      lines[first].lineNo,
      lines[first].indent + 1,
    );
  }
  try {
    const [value, next] = parseBlock(first, 0);
    const leftover = skipIgnorable(lines, next);
    if (leftover < lines.length) {
      const line = lines[leftover];
      throw new ManifestError(
        `Unexpected content "${line.text.slice(0, 40)}" after the manifest mapping ended.`,
        field,
        line.lineNo,
        line.indent + 1,
      );
    }
    return { value, meta };
  } catch (error) {
    if (error instanceof YamlError) {
      throw new ManifestError(error.message, field, error.line, error.column);
    }
    throw error;
  }
}
