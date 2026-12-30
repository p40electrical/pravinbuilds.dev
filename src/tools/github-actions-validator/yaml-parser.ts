export interface SourceLocation {
  line: number;
  column: number;
}

export interface ParsedWorkflowYaml {
  empty: boolean;
  value: unknown;
  locations: Map<string, SourceLocation>;
  lineCount: number;
}

const MAX_DEPTH = 40;

export class YamlError extends Error {
  line: number;
  column: number;
  code: string;
  hint?: string;

  constructor(message: string, line: number, column: number, code: string, hint?: string) {
    super(message);
    this.name = "YamlError";
    this.line = line;
    this.column = column;
    this.code = code;
    this.hint = hint;
  }
}

interface SrcLine {
  raw: string;
  indent: number;
  text: string;
  lineNo: number;
  hasTabIndent: boolean;
}

interface SeedEntry {
  text: string;
  lineNo: number;
  column: number;
}

function fail(
  message: string,
  line: number,
  column: number,
  code = "yaml_syntax",
  hint?: string,
): never {
  throw new YamlError(message, line, column, code, hint);
}

function truncate(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max)}...` : value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function joinKey(prefix: string, key: string): string {
  return prefix ? `${prefix}.${key}` : key;
}

function joinIndex(prefix: string, index: number): string {
  return `${prefix}[${index}]`;
}

function isSequenceLine(text: string): boolean {
  return text === "-" || text.startsWith("- ");
}

function isFlowStart(text: string): boolean {
  const head = text[0];
  return head === "[" || head === "{";
}

function isBlockScalarHeader(text: string): boolean {
  if (text.length === 0 || (text[0] !== "|" && text[0] !== ">")) return false;
  if (text.length === 1) return true;
  const rest = text.slice(1);
  if (rest.length > 2) return false;
  return /^(?:[+-]?[1-9]?|[1-9][+-])$/.test(rest);
}

function blockScalarChomp(header: string): "" | "-" | "+" {
  const rest = header.slice(1);
  if (rest.includes("-")) return "-";
  if (rest.includes("+")) return "+";
  return "";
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

function ensureNoTab(line: SrcLine): void {
  if (!line.hasTabIndent) return;
  fail(
    "Tab character used for indentation.",
    line.lineNo,
    line.indent + 1,
    "yaml_tab_indent",
    "YAML only allows spaces for indentation. Replace the tab with spaces (2 per level is the usual GitHub Actions style); tabs are only safe inside block scalar content.",
  );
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
  return value;
}

function parseQuotedText(text: string, line: number, column: number): string {
  const quote = text[0];
  if (quote === '"') {
    let i = 1;
    let closed = -1;
    while (i < text.length) {
      const ch = text[i];
      if (ch === "\\") {
        i += 2;
        continue;
      }
      if (ch === '"') {
        closed = i;
        break;
      }
      i++;
    }
    if (closed === -1) {
      fail(
        "Unterminated double-quoted string.",
        line,
        column,
        "yaml_unterminated_quote",
        "Add the closing double quote on the same line, or use a block scalar (| or >) for multi-line text.",
      );
    }
    if (closed !== text.length - 1) {
      fail(
        "Unexpected characters after the closing double quote.",
        line,
        column + closed + 1,
        "yaml_trailing_content",
        "Move the extra text inside the quoted string or remove it.",
      );
    }
    try {
      return JSON.parse(text) as string;
    } catch {
      fail(
        "Invalid escape sequence in double-quoted string.",
        line,
        column,
        "yaml_invalid_escape",
        'Use valid escapes such as \\\\, \\", \\n, \\t, or \\uXXXX.',
      );
    }
  }

  let i = 1;
  let out = "";
  let closed = -1;
  while (i < text.length) {
    const ch = text[i];
    if (ch === "'") {
      if (text[i + 1] === "'") {
        out += "'";
        i += 2;
        continue;
      }
      closed = i;
      break;
    }
    out += ch;
    i++;
  }
  if (closed === -1) {
    fail(
      "Unterminated single-quoted string.",
      line,
      column,
      "yaml_unterminated_quote",
      "Add the closing single quote on the same line; write a literal quote inside as ''.",
    );
  }
  if (closed !== text.length - 1) {
    fail(
      "Unexpected characters after the closing single quote.",
      line,
      column + closed + 1,
      "yaml_trailing_content",
      "Move the extra text inside the quoted string or remove it.",
    );
  }
  return out;
}

function unquoteKey(rawKey: string, line: number, column: number): string {
  const key = rawKey.trim();
  if (key === "") {
    fail(
      "Found a colon without a key name.",
      line,
      column,
      "yaml_missing_key",
      "Every mapping line needs a key before the colon, for example runs-on: ubuntu-latest.",
    );
  }
  if (key.startsWith('"') || key.startsWith("'")) {
    return parseQuotedText(key, line, column);
  }
  if (key.includes('"') || key.includes("'")) {
    fail(
      `Unquoted key "${truncate(key, 40)}" contains a quote character.`,
      line,
      column,
      "yaml_invalid_key",
      "Remove the quote or wrap the whole key in matching quotes.",
    );
  }
  if (key.startsWith("&") || key.startsWith("*")) {
    fail(
      "YAML anchors and aliases are not supported by GitHub Actions.",
      line,
      column,
      "yaml_anchor_unsupported",
      "Use a plain key name and repeat the block explicitly.",
    );
  }
  if (key.startsWith("!")) {
    fail(
      'A leading "!" on a key is a YAML tag, not part of the key name.',
      line,
      column,
      "yaml_leading_bang",
      "Wrap the key in quotes if you really need a key that starts with !.",
    );
  }
  return key;
}

function validatePlainScalar(value: string, line: number, column: number): void {
  if (value === "") return;
  const first = value[0];
  if (first === "!") {
    fail(
      'A leading "!" is a YAML tag, so this value is not valid YAML here.',
      line,
      column,
      "yaml_leading_bang",
      "For logical negation use an expression: if: ${{ !cancelled() }} — or wrap the whole value in quotes.",
    );
  }
  if (first === "&" || first === "*") {
    fail(
      `YAML anchors (&name) and aliases (*name) are not supported by GitHub Actions (found "${truncate(value, 24)}").`,
      line,
      column,
      "yaml_anchor_unsupported",
      'Repeat the block explicitly. If this is a glob pattern, quote it, for example "**/*.js".',
    );
  }
  if (first === "@" || first === "`" || first === "%") {
    fail(
      `A plain YAML value cannot start with "${first}".`,
      line,
      column,
      "yaml_quoted_required",
      'Wrap the value in quotes, for example name: "@scope/pkg".',
    );
  }
  if (first === "?" || (first === "-" && (value.length === 1 || /\s/.test(value[1])))) {
    fail(
      `A plain YAML value cannot start with "${first} ".`,
      line,
      column,
      "yaml_quoted_required",
      first === "-"
        ? "Put block list items on their own lines beginning with '- ', or use inline syntax [a, b]."
        : "Wrap the value in quotes.",
    );
  }
  if (first === ":") {
    fail(
      'A plain YAML value cannot start with ":".',
      line,
      column,
      "yaml_quoted_required",
      "Wrap the value in quotes.",
    );
  }
  if (value === "---" || value === "...") {
    fail(
      `"${value}" is a YAML document marker, not a value.`,
      line,
      column,
      "yaml_quoted_required",
      `Quote it as "${value}" if you mean the literal text.`,
    );
  }
  for (let i = 0; i < value.length; i++) {
    if (value[i] !== ":") continue;
    const next = value[i + 1];
    if (next === undefined || next === " " || next === "\t") {
      fail(
        `Plain value contains ":${next === undefined ? "" : " "}", which YAML reads as a mapping separator.`,
        line,
        column + i,
        "yaml_colon_in_plain",
        'Quote the whole value or use a block scalar, for example: run: | followed by an indented line such as echo "a: b".',
      );
    }
  }
}

function parseFlow(text: string, line: number, column: number): unknown {
  let pos = 0;

  const skipWs = () => {
    while (pos < text.length && (text[pos] === " " || text[pos] === "\t")) pos++;
  };

  const parseValue = (depth: number): unknown => {
    if (depth > MAX_DEPTH) {
      fail(
        "Inline flow value is nested too deeply.",
        line,
        column + pos,
        "yaml_too_deep",
        "Simplify the nested [...] or {...} structure.",
      );
    }
    skipWs();
    const ch = text[pos];
    if (ch === undefined) {
      fail(
        "Unexpected end of inline value.",
        line,
        column + pos,
        "yaml_flow_unclosed",
        "Check for a missing closing bracket ] or brace }.",
      );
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
        items.push(parseValue(depth + 1));
        skipWs();
        const sep = text[pos];
        if (sep === ",") {
          pos++;
          skipWs();
          if (text[pos] === "]") {
            pos++;
            return items;
          }
          continue;
        }
        if (sep === "]") {
          pos++;
          return items;
        }
        if (sep === undefined) {
          fail(
            "Unclosed inline array: missing ']'.",
            line,
            column + pos,
            "yaml_flow_unclosed",
            "Add a closing ']' or switch to a block list with '-' lines.",
          );
        }
        fail(
          `Expected a comma or closing ']' in the inline array, found "${sep}".`,
          line,
          column + pos,
          "yaml_flow_syntax",
          "Separate items with commas, for example [push, pull_request].",
        );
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
        let inDouble = false;
        let inSingle = false;
        while (pos < text.length) {
          const c = text[pos];
          if (inDouble) {
            if (c === "\\") {
              pos += 2;
              continue;
            }
            if (c === '"') inDouble = false;
            pos++;
            continue;
          }
          if (inSingle) {
            if (c === "'") {
              if (text[pos + 1] === "'") {
                pos += 2;
                continue;
              }
              inSingle = false;
            }
            pos++;
            continue;
          }
          if (c === '"') {
            inDouble = true;
            pos++;
            continue;
          }
          if (c === "'") {
            inSingle = true;
            pos++;
            continue;
          }
          if (c === ":" || c === "," || c === "}" || c === "]" || c === "[") break;
          pos++;
        }
        if (text[pos] !== ":") {
          if (text[pos] === undefined) {
            fail(
              "Unclosed inline object: missing '}'.",
              line,
              column + pos,
              "yaml_flow_unclosed",
              "Add a closing '}' or switch to block mapping lines.",
            );
          }
          fail(
            'Expected a colon after the key inside the inline object, for example {key: "value"}.',
            line,
            column + pos,
            "yaml_flow_syntax",
            "Use {key: value, other: value} with a colon after each key.",
          );
        }
        const rawKey = text.slice(keyStart, pos).trim();
        pos++;
        const key = unquoteKey(rawKey, line, column + keyStart);
        if (Object.hasOwn(obj, key)) {
          fail(
            `Duplicate key "${key}" inside the inline object.`,
            line,
            column + keyStart,
            "yaml_duplicate_key",
            "Remove one of the repeated keys.",
          );
        }
        obj[key] = parseValue(depth + 1);
        skipWs();
        const sep = text[pos];
        if (sep === ",") {
          pos++;
          skipWs();
          if (text[pos] === "}") {
            pos++;
            return obj;
          }
          continue;
        }
        if (sep === "}") {
          pos++;
          return obj;
        }
        if (sep === undefined) {
          fail(
            "Unclosed inline object: missing '}'.",
            line,
            column + pos,
            "yaml_flow_unclosed",
            "Add a closing '}' or switch to block mapping lines.",
          );
        }
        fail(
          `Expected a comma or closing '}' in the inline object, found "${sep}".`,
          line,
          column + pos,
          "yaml_flow_syntax",
          'Separate pairs with commas, for example {key: "value", other: 1}.',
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
      return parseQuotedText(text.slice(start, pos), line, column + start);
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
      return parseQuotedText(text.slice(start, pos), line, column + start);
    }
    if (ch === "," || ch === "]" || ch === "}") {
      fail(
        `Unexpected "${ch}" in inline value.`,
        line,
        column + pos,
        "yaml_flow_syntax",
        "Check for an extra comma or a missing value between commas.",
      );
    }
    const start = pos;
    while (pos < text.length && text[pos] !== "," && text[pos] !== "]" && text[pos] !== "}") {
      if (
        text[pos] === ":" &&
        (pos + 1 >= text.length ||
          /\s/.test(text[pos + 1]) ||
          text[pos + 1] === "," ||
          text[pos + 1] === "]" ||
          text[pos + 1] === "}")
      ) {
        fail(
          "Found ':' inside an inline value; quote strings that contain a colon.",
          line,
          column + pos,
          "yaml_colon_in_plain",
          'Wrap the value in quotes, for example ["a: b"].',
        );
      }
      pos++;
    }
    const raw = text.slice(start, pos).trim();
    if (raw === "") {
      fail(
        "Empty item in inline value.",
        line,
        column + start,
        "yaml_flow_syntax",
        "Remove the extra comma or add a value.",
      );
    }
    validatePlainScalar(raw, line, column + start);
    return parsePlainScalar(raw);
  };

  const value = parseValue(0);
  skipWs();
  if (pos !== text.length) {
    fail(
      `Unexpected characters after the inline value: "${truncate(text.slice(pos), 24)}".`,
      line,
      column + pos,
      "yaml_flow_syntax",
      "Remove the extra text or quote the whole value if it should be a string.",
    );
  }
  return value;
}

function parseInlineValue(text: string, line: number, column: number): unknown {
  const value = text.trim();
  if (value === "") return null;
  if (value.startsWith('"') || value.startsWith("'")) {
    return parseQuotedText(value, line, column);
  }
  if (isFlowStart(value)) return parseFlow(value, line, column);
  validatePlainScalar(value, line, column);
  return parsePlainScalar(value);
}

function readBlockScalar(
  lines: SrcLine[],
  startIndex: number,
  parentIndent: number,
  header: string,
): [string, number] {
  const collected: { indent: number; raw: string }[] = [];
  let i = startIndex;
  while (i < lines.length) {
    const current = lines[i];
    const blank = current.raw.trim() === "";
    if (!blank && current.indent <= parentIndent) break;
    collected.push({ indent: current.indent, raw: current.raw });
    i++;
  }

  const nonEmpty = collected.filter((entry) => entry.raw.trim() !== "");
  const chomp = blockScalarChomp(header);
  if (nonEmpty.length === 0) {
    if (chomp === "-") return ["", i];
    if (chomp === "+") return ["\n".repeat(Math.max(1, collected.length)), i];
    return ["\n", i];
  }

  const minIndent = Math.min(...nonEmpty.map((entry) => entry.indent));
  const dedented = collected.map((entry) => {
    if (entry.raw.trim() === "") return "";
    return entry.raw.slice(minIndent).replace(/\s+$/, "");
  });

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

  if (core.length === 0) {
    if (chomp === "-") return ["", i];
    return ["\n", i];
  }
  if (chomp === "-") return [body, i];
  if (chomp === "+") return [`${body}${"\n".repeat(1 + trailingBlankLines)}`, i];
  return [body.endsWith("\n") ? body : `${body}\n`, i];
}

function parseSequence(
  lines: SrcLine[],
  index: number,
  indent: number,
  locations: Map<string, SourceLocation>,
  prefix: string,
  depth: number,
): [unknown[], number] {
  const items: unknown[] = [];
  let i = index;

  while (true) {
    i = skipIgnorable(lines, i);
    if (i >= lines.length) break;
    const line = lines[i];
    if (line.indent < indent) break;
    ensureNoTab(line);
    if (line.indent > indent) {
      fail(
        `Unexpected indentation of ${line.indent} spaces inside a list.`,
        line.lineNo,
        line.indent + 1,
        "yaml_indent",
        `Align list items with the "-" at column ${indent + 1}.`,
      );
    }
    if (!isSequenceLine(line.text)) break;

    const itemPath = joinIndex(prefix, items.length);
    locations.set(itemPath, { line: line.lineNo, column: line.indent + 1 });

    const afterDash = line.text.slice(1);
    const leadingSpaces = afterDash.length - afterDash.trimStart().length;
    const itemIndent = line.indent + 1 + leadingSpaces;
    const restRaw = afterDash.trimStart();
    const content = stripInlineComment(restRaw).trim();

    if (content === "") {
      const next = skipIgnorable(lines, i + 1);
      if (next < lines.length && lines[next].indent > indent) {
        const [value, after] = parseBlock(
          lines,
          next,
          lines[next].indent,
          locations,
          itemPath,
          depth + 1,
        );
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
      const [obj, after] = parseMapEntries(
        lines,
        i + 1,
        itemIndent,
        locations,
        itemPath,
        depth + 1,
        {
          text: restRaw,
          lineNo: line.lineNo,
          column: itemIndent + 1,
        },
      );
      items.push(obj);
      i = after;
      continue;
    }

    items.push(parseInlineValue(content, line.lineNo, itemIndent + 1));
    i += 1;
  }

  return [items, i];
}

function parseMapEntries(
  lines: SrcLine[],
  index: number,
  indent: number,
  locations: Map<string, SourceLocation>,
  prefix: string,
  depth: number,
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
      i = skipIgnorable(lines, i);
      if (i >= lines.length) break;
      const line = lines[i];
      if (line.indent < indent) break;
      ensureNoTab(line);
      if (line.indent > indent) {
        fail(
          `Unexpected indentation of ${line.indent} spaces. Sibling keys must align at ${indent} spaces.`,
          line.lineNo,
          line.indent + 1,
          "yaml_indent",
          "Check the lines above this one; a missed space or an extra space shifts the whole block.",
        );
      }
      content = line.text;
      lineNo = line.lineNo;
      baseColumn = indent + 1;
      nextIndex = i + 1;
    }

    const trimmed = stripInlineComment(content).trim();
    if (trimmed === "") {
      i = nextIndex;
      continue;
    }

    const pair = splitKeyValue(trimmed);
    if (!pair) {
      const looksLikeItem = isSequenceLine(trimmed);
      fail(
        `Expected "key: value" but found "${truncate(trimmed, 48)}".`,
        lineNo,
        baseColumn,
        "yaml_expected_key",
        looksLikeItem
          ? "This list item is not under a key that accepts a list. Check the indentation or add a parent key such as steps:."
          : "Add a colon between the key and its value, for example runs-on: ubuntu-latest.",
      );
    }

    const key = unquoteKey(pair.key, lineNo, baseColumn);
    const keyPath = joinKey(prefix, key);
    if (Object.hasOwn(result, key)) {
      fail(
        `Duplicate key "${key}". Remove one of the repeated keys.`,
        lineNo,
        baseColumn,
        "yaml_duplicate_key",
        "YAML does not allow two siblings with the same key; a repeated steps:, run:, or on: block silently replaces the other in some parsers.",
      );
    }
    locations.set(keyPath, { line: lineNo, column: baseColumn });

    const restRaw = pair.rest;
    const leadingSpaces = restRaw.length - restRaw.trimStart().length;
    const rest = restRaw.trim();
    const valueColumn = baseColumn + pair.key.length + 1 + leadingSpaces;
    let value: unknown;

    if (rest === "") {
      const next = skipIgnorable(lines, nextIndex);
      if (next < lines.length && lines[next].indent > indent) {
        const [nested, after] = parseBlock(
          lines,
          next,
          lines[next].indent,
          locations,
          keyPath,
          depth + 1,
        );
        value = nested;
        i = after;
      } else if (
        next < lines.length &&
        lines[next].indent === indent &&
        isSequenceLine(lines[next].text)
      ) {
        const [nested, after] = parseSequence(lines, next, indent, locations, keyPath, depth + 1);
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
      value = parseInlineValue(rest, lineNo, valueColumn);
      i = nextIndex;
    }

    result[key] = value;
  }

  return [result, i];
}

function parseBlock(
  lines: SrcLine[],
  index: number,
  indent: number,
  locations: Map<string, SourceLocation>,
  prefix: string,
  depth: number,
): [unknown, number] {
  if (depth > MAX_DEPTH) {
    const line = lines[index];
    fail(
      "Workflow YAML is nested too deeply (more than 40 levels).",
      line.lineNo,
      line.indent + 1,
      "yaml_too_deep",
      "Flatten the nesting or move repeated configuration into a reusable workflow.",
    );
  }
  const first = lines[index];
  ensureNoTab(first);
  if (isSequenceLine(first.text)) {
    return parseSequence(lines, index, indent, locations, prefix, depth);
  }
  return parseMapEntries(lines, index, indent, locations, prefix, depth);
}

function buildSrcLines(rawLines: string[]): SrcLine[] {
  return rawLines.map((raw, index) => {
    let indent = 0;
    while (indent < raw.length && raw[indent] === " ") indent++;
    return {
      raw,
      indent,
      text: raw.slice(indent).trimEnd(),
      lineNo: index + 1,
      hasTabIndent: raw[indent] === "\t",
    };
  });
}

export function parseWorkflowYaml(input: string): ParsedWorkflowYaml {
  const normalized = input.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const rawLines = normalized.split("\n");
  const lines = buildSrcLines(rawLines);
  const locations = new Map<string, SourceLocation>();

  let first = skipIgnorable(lines, 0);
  if (first >= lines.length) {
    return { empty: true, value: null, locations, lineCount: rawLines.length };
  }
  if (lines[first].text.trim() === "---") {
    ensureNoTab(lines[first]);
    first = skipIgnorable(lines, first + 1);
    if (first >= lines.length) {
      return { empty: true, value: null, locations, lineCount: rawLines.length };
    }
  }

  const docEnd = lines.findIndex(
    (line, index) =>
      index >= first &&
      line.indent === 0 &&
      (line.text.trim() === "---" || line.text.trim() === "..."),
  );
  let lastExclusive = lines.length;
  if (docEnd !== -1) {
    const after = skipIgnorable(lines, docEnd + 1);
    if (after < lines.length) {
      fail(
        "Multiple YAML documents or content after a document end marker are not supported in a GitHub Actions workflow file.",
        lines[after].lineNo,
        1,
        "yaml_multiple_documents",
        "Keep one workflow mapping per file and remove extra --- or ... markers.",
      );
    }
    lastExclusive = docEnd;
  }
  const active = lines.slice(0, lastExclusive);

  const startLine = active[first];
  ensureNoTab(startLine);
  if (startLine.indent > 0) {
    fail(
      "Workflow keys must start at column 1 without leading spaces.",
      startLine.lineNo,
      startLine.indent + 1,
      "yaml_root_indent",
      "Remove the leading spaces so top-level keys such as name:, on:, and jobs: align at the first column.",
    );
  }

  const [value, next] = parseBlock(active, first, 0, locations, "", 0);
  const leftover = skipIgnorable(active, next);
  if (leftover < active.length) {
    const line = active[leftover];
    fail(
      `Unexpected content "${truncate(line.text, 40)}" after the top-level mapping ended.`,
      line.lineNo,
      line.indent + 1,
      "yaml_unexpected_content",
      "Check that this line aligns with a key at the same indentation level or remove it.",
    );
  }
  if (!isRecord(value)) {
    fail(
      "A GitHub Actions workflow must be a YAML mapping of top-level keys such as on: and jobs:.",
      startLine.lineNo,
      1,
      "yaml_root_type",
      "Start with keys like name:, on:, and jobs: at column 1; a workflow cannot be a list or a single scalar.",
    );
  }

  return { empty: false, value, locations, lineCount: rawLines.length };
}
