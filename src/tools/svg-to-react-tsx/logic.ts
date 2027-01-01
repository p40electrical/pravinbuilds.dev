/**
 * Convert raw SVG markup into typed React TSX or JSX components.
 * Pure TypeScript with no React, DOM, or network imports so the same code runs in tests, the browser, and MCP.
 */

export const MAX_INPUT_BYTES = 65_536;
export const MAX_SVGS = 20;
export const MAX_ELEMENTS = 20_000;

export type OutputLanguage = "tsx" | "jsx";
export type A11yMode = "decorative" | "label" | "none";

export interface ConvertOptions {
  componentName?: string;
  language?: OutputLanguage;
  currentColor?: boolean;
  a11y?: A11yMode;
  forwardRef?: boolean;
  stripSize?: boolean;
  prefixIds?: boolean;
}

export interface GeneratedComponent {
  name: string;
  /** Component source without the default export line. */
  code: string;
  title: string;
  elements: number;
  attributesConverted: number;
  idsPrefixed: number;
  handlersRemoved: number;
  styleDropped: number;
  currentColorReplaced: number;
}

export interface ConvertStats {
  components: number;
  elements: number;
  attributesConverted: number;
  idsPrefixed: number;
  removedScripts: number;
  removedHandlers: number;
  currentColorReplaced: number;
  bytes: number;
  lines: number;
}

export interface ConvertSuccess {
  ok: true;
  code: string;
  components: GeneratedComponent[];
  notices: string[];
  stats: ConvertStats;
}

export interface ConvertFailure {
  ok: false;
  error: string;
  line?: number;
  column?: number;
}

export type ConvertResult = ConvertSuccess | ConvertFailure;

export const SAMPLE_COMPONENT_NAME = "TriangleAlertIcon";

export const SAMPLE_INPUT = `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
  <!-- Figma export -->
  <g clip-path="url(#clip0_42_7)">
    <path d="M12 3L21 20H3L12 3Z" stroke="#1F2937" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
    <path class="accent" d="M12 9V14" stroke="#2563EB" stroke-width="1.5" stroke-linecap="round"/>
  </g>
  <defs>
    <clipPath id="clip0_42_7">
      <rect width="24" height="24" fill="#FFFFFF"/>
    </clipPath>
  </defs>
</svg>`;

interface XmlAttr {
  name: string;
  value: string;
  line: number;
  column: number;
}

interface XmlElement {
  type: "element";
  name: string;
  attrs: XmlAttr[];
  children: XmlNode[];
  line: number;
  column: number;
}

interface XmlText {
  type: "text";
  value: string;
  line: number;
  column: number;
}

interface XmlExpression {
  type: "expression";
  value: string;
}

type XmlNode = XmlElement | XmlText | XmlExpression;

type ParseResult =
  | { ok: true; roots: XmlElement[]; removedScripts: number }
  | { ok: false; error: string; line?: number; column?: number };

interface Scanner {
  src: string;
  i: number;
  line: number;
  column: number;
}

interface ResolvedOptions {
  language: OutputLanguage;
  currentColor: boolean;
  a11y: A11yMode;
  forwardRef: boolean;
  stripSize: boolean;
  prefixIds: boolean;
}

interface Counters {
  elements: number;
  attributesConverted: number;
  idsPrefixed: number;
  handlersRemoved: number;
  styleDropped: number;
  currentColorReplaced: number;
}

interface RenderContext {
  options: ResolvedOptions;
  ids: Set<string>;
  prefix: string;
  counters: Counters;
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
};

const COLOR_ATTR_NAMES = new Set([
  "fill",
  "stroke",
  "color",
  "stopColor",
  "floodColor",
  "lightingColor",
]);

const KEEP_COLOR_VALUES = new Set([
  "none",
  "currentcolor",
  "transparent",
  "inherit",
  "initial",
  "unset",
  "context-fill",
  "context-stroke",
]);

const IDENTIFIER_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const ATTR_SAFE_RE = /^[^"&<>{}\n\r]*$/;

function fail(error: string, line?: number, column?: number): ConvertFailure {
  const failure: ConvertFailure = { ok: false, error };
  if (line !== undefined) failure.line = line;
  if (column !== undefined) failure.column = column;
  return failure;
}

function createScanner(src: string): Scanner {
  return { src, i: src.charCodeAt(0) === 0xfeff ? 1 : 0, line: 1, column: 1 };
}

function advance(sc: Scanner, count = 1): void {
  const end = Math.min(sc.src.length, sc.i + count);
  while (sc.i < end) {
    if (sc.src.charCodeAt(sc.i) === 10) {
      sc.line += 1;
      sc.column = 1;
    } else {
      sc.column += 1;
    }
    sc.i += 1;
  }
}

function isWhitespace(ch: string): boolean {
  return ch === " " || ch === "\t" || ch === "\n" || ch === "\r";
}

function skipWhitespace(sc: Scanner): void {
  while (sc.i < sc.src.length && isWhitespace(sc.src[sc.i] ?? "")) advance(sc);
}

const NAME_START_RE = /[A-Za-z_:]/;
const NAME_CHAR_RE = /[A-Za-z0-9_:.-]/;
const ELEMENT_NAME_RE = /^[A-Za-z][A-Za-z0-9]*$/;

function readName(sc: Scanner): string {
  if (!NAME_START_RE.test(sc.src[sc.i] ?? "")) return "";
  const start = sc.i;
  while (sc.i < sc.src.length && NAME_CHAR_RE.test(sc.src[sc.i] ?? "")) advance(sc);
  return sc.src.slice(start, sc.i);
}

function readAttrName(sc: Scanner): string {
  const start = sc.i;
  while (sc.i < sc.src.length) {
    const ch = sc.src[sc.i] ?? "";
    if (isWhitespace(ch) || ch === "=" || ch === "/" || ch === ">" || ch === "<") break;
    if (ch === '"' || ch === "'") break;
    advance(sc);
  }
  return sc.src.slice(start, sc.i);
}

function stripPrefix(name: string): string {
  const colon = name.indexOf(":");
  return colon === -1 ? name : name.slice(colon + 1);
}

function decodeEntities(value: string): string {
  if (!value.includes("&")) return value;
  return value.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z][a-zA-Z0-9]*);/g, (match, body: string) => {
    if (body.startsWith("#x") || body.startsWith("#X")) {
      const code = Number.parseInt(body.slice(2), 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : match;
    }
    if (body.startsWith("#")) {
      const code = Number.parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : match;
    }
    return NAMED_ENTITIES[body] ?? match;
  });
}

function parseSvg(source: string): ParseResult {
  const sc = createScanner(source);
  const roots: XmlElement[] = [];
  const stack: XmlElement[] = [];
  let removedScripts = 0;
  let elementCount = 0;

  while (sc.i < sc.src.length) {
    if (sc.src[sc.i] !== "<") {
      const line = sc.line;
      const column = sc.column;
      const next = sc.src.indexOf("<", sc.i);
      const end = next === -1 ? sc.src.length : next;
      const raw = sc.src.slice(sc.i, end);
      advance(sc, end - sc.i);
      const parent = stack[stack.length - 1];
      if (parent) {
        parent.children.push({ type: "text", value: decodeEntities(raw), line, column });
      }
      continue;
    }

    if (sc.src.startsWith("<!--", sc.i)) {
      const line = sc.line;
      const column = sc.column;
      const end = sc.src.indexOf("-->", sc.i + 4);
      if (end === -1) return fail('Unclosed comment; expected "-->".', line, column);
      advance(sc, end + 3 - sc.i);
      continue;
    }

    if (sc.src.startsWith("<?", sc.i)) {
      const line = sc.line;
      const column = sc.column;
      const end = sc.src.indexOf("?>", sc.i + 2);
      if (end === -1) return fail('Unclosed XML declaration; expected "?>".', line, column);
      advance(sc, end + 2 - sc.i);
      continue;
    }

    if (sc.src.startsWith("<![CDATA[", sc.i)) {
      const line = sc.line;
      const column = sc.column;
      const end = sc.src.indexOf("]]>", sc.i + 9);
      if (end === -1) return fail('Unclosed CDATA section; expected "]]>".', line, column);
      const raw = sc.src.slice(sc.i + 9, end);
      advance(sc, end + 3 - sc.i);
      const parent = stack[stack.length - 1];
      if (parent) parent.children.push({ type: "text", value: raw, line, column });
      continue;
    }

    if (sc.src.startsWith("<!", sc.i)) {
      const line = sc.line;
      const column = sc.column;
      advance(sc, 2);
      let bracket = 0;
      let quote = "";
      let closed = false;
      while (sc.i < sc.src.length) {
        const ch = sc.src[sc.i] ?? "";
        if (quote) {
          if (ch === quote) quote = "";
          advance(sc);
          continue;
        }
        if (ch === '"' || ch === "'") {
          quote = ch;
          advance(sc);
          continue;
        }
        if (ch === "[") {
          bracket += 1;
          advance(sc);
          continue;
        }
        if (ch === "]") {
          bracket = Math.max(0, bracket - 1);
          advance(sc);
          continue;
        }
        if (ch === ">" && bracket === 0) {
          advance(sc);
          closed = true;
          break;
        }
        advance(sc);
      }
      if (!closed) return fail('Unclosed <! declaration; expected ">".', line, column);
      continue;
    }

    if (sc.src.startsWith("</", sc.i)) {
      const line = sc.line;
      const column = sc.column;
      advance(sc, 2);
      skipWhitespace(sc);
      const name = readName(sc);
      if (!name) return fail('Expected a closing tag name after "</".', line, column);
      skipWhitespace(sc);
      if (sc.src[sc.i] !== ">") {
        return fail(`Expected ">" to close </${name}>.`, sc.line, sc.column);
      }
      advance(sc);
      const open = stack.pop();
      if (!open) {
        return fail(`Unexpected closing tag </${name}> with no matching start tag.`, line, column);
      }
      if (stripPrefix(open.name) !== stripPrefix(name)) {
        return fail(`Mismatched closing tag </${name}>; expected </${open.name}>.`, line, column);
      }
      continue;
    }

    // Opening tag.
    const startLine = sc.line;
    const startColumn = sc.column;
    advance(sc);
    skipWhitespace(sc);
    const name = readName(sc);
    if (!name) return fail('Expected an element name after "<".', startLine, startColumn);
    const tag = stripPrefix(name);
    if (!ELEMENT_NAME_RE.test(tag)) {
      return fail(`Invalid element name <${name}>.`, startLine, startColumn);
    }
    elementCount += 1;
    if (elementCount > MAX_ELEMENTS) {
      return fail(
        `SVG has more than ${MAX_ELEMENTS.toLocaleString("en-US")} elements. Simplify the artwork before converting.`,
        startLine,
        startColumn,
      );
    }

    const attrs: XmlAttr[] = [];
    const seenAttrs = new Set<string>();
    let selfClosing = false;

    while (true) {
      skipWhitespace(sc);
      if (sc.i >= sc.src.length)
        return fail(`Unclosed start tag <${name}>.`, startLine, startColumn);
      if (sc.src.startsWith("/>", sc.i)) {
        selfClosing = true;
        advance(sc, 2);
        break;
      }
      if (sc.src[sc.i] === ">") {
        advance(sc);
        break;
      }
      const attrLine = sc.line;
      const attrColumn = sc.column;
      const attrName = readAttrName(sc);
      if (!attrName) {
        return fail(`Expected an attribute name in <${name}>.`, sc.line, sc.column);
      }
      skipWhitespace(sc);
      if (sc.src[sc.i] !== "=") {
        return fail(
          `Attribute "${attrName}" in <${name}> needs an "=" and a quoted value.`,
          sc.line,
          sc.column,
        );
      }
      advance(sc);
      skipWhitespace(sc);
      const quote = sc.src[sc.i] ?? "";
      if (quote !== '"' && quote !== "'") {
        return fail(
          `Attribute "${attrName}" in <${name}> must use double or single quotes.`,
          sc.line,
          sc.column,
        );
      }
      const valueLine = sc.line;
      const valueColumn = sc.column;
      advance(sc);
      const valueStart = sc.i;
      while (sc.i < sc.src.length && sc.src[sc.i] !== quote) {
        if (sc.src[sc.i] === "<") {
          return fail(
            `Attribute "${attrName}" in <${name}> contains "<" before the closing quote.`,
            sc.line,
            sc.column,
          );
        }
        advance(sc);
      }
      if (sc.i >= sc.src.length) {
        return fail(
          `Unclosed value for attribute "${attrName}" in <${name}>.`,
          valueLine,
          valueColumn,
        );
      }
      const rawValue = sc.src.slice(valueStart, sc.i);
      advance(sc);
      if (seenAttrs.has(attrName)) {
        return fail(`Duplicate attribute "${attrName}" in <${name}>.`, attrLine, attrColumn);
      }
      seenAttrs.add(attrName);
      attrs.push({
        name: attrName,
        value: decodeEntities(rawValue),
        line: attrLine,
        column: attrColumn,
      });
    }

    if (tag.toLowerCase() === "script") {
      if (!selfClosing) {
        const rest = sc.src.slice(sc.i).toLowerCase();
        const closeIndex = rest.indexOf("</script");
        if (closeIndex === -1) return fail("Unclosed <script> element.", startLine, startColumn);
        advance(sc, closeIndex);
        const gt = sc.src.indexOf(">", sc.i);
        if (gt === -1) return fail("Unclosed </script> tag.", sc.line, sc.column);
        advance(sc, gt + 1 - sc.i);
      }
      removedScripts += 1;
      continue;
    }

    const element: XmlElement = {
      type: "element",
      name,
      attrs,
      children: [],
      line: startLine,
      column: startColumn,
    };
    const parent = stack[stack.length - 1];
    if (parent) parent.children.push(element);
    else roots.push(element);
    if (!selfClosing) stack.push(element);
  }

  if (stack.length > 0) {
    const unclosed = stack[stack.length - 1];
    if (unclosed)
      return fail(`Unclosed <${unclosed.name}> element.`, unclosed.line, unclosed.column);
  }

  return { ok: true, roots, removedScripts };
}

function toCamelKebab(name: string): string {
  return name.replace(/-+([a-zA-Z0-9])/g, (_match, ch: string) => ch.toUpperCase());
}

function pascalWord(value: string): string {
  return value
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("");
}

/** Turn a file name, id, or free-form label into a valid PascalCase component name. */
export function toComponentName(raw: string): string {
  const spaced = raw.replace(/([a-z0-9])([A-Z])/g, "$1 $2");
  let name = pascalWord(spaced).replace(/[^A-Za-z0-9]/g, "");
  if (!name) name = "Icon";
  if (/^[0-9]/.test(name)) name = `Icon${name}`;
  if (name.length > 60) name = name.slice(0, 60);
  return name;
}

/** Turn a component name into a readable default label, e.g. "ArrowRightIcon" -> "Arrow right icon". */
export function humanizeComponentName(name: string): string {
  const spaced = name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/([A-Za-z])(\d)/g, "$1 $2");
  const words = spaced.split(/\s+/).filter(Boolean);
  if (words.length === 0) return name;
  return words
    .map((word, index) =>
      index === 0 ? word.charAt(0).toUpperCase() + word.slice(1).toLowerCase() : word.toLowerCase(),
    )
    .join(" ");
}

interface ConvertedAttrName {
  name: string;
  converted: boolean;
}

function convertAttributeName(raw: string): ConvertedAttrName {
  const name = raw.trim();
  const lower = name.toLowerCase();
  if (lower === "class") return { name: "className", converted: true };
  if (lower === "for") return { name: "htmlFor", converted: true };
  if (lower === "tabindex") return { name: "tabIndex", converted: true };
  if (lower === "crossorigin") return { name: "crossOrigin", converted: true };
  if (lower === "xmlns:xlink") return { name: "xmlnsXlink", converted: true };
  if (/^xmlns:/i.test(name)) return { name: `xmlns${pascalWord(name.slice(6))}`, converted: true };
  if (/^xlink:/i.test(name)) return { name: `xlink${pascalWord(name.slice(6))}`, converted: true };
  if (/^xml:/i.test(name)) return { name: `xml${pascalWord(name.slice(4))}`, converted: true };
  if (/^(data|aria)-/i.test(name)) return { name, converted: false };
  const camel = toCamelKebab(name);
  return { name: camel, converted: camel !== name };
}

function splitDeclarations(value: string): string[] {
  const parts: string[] = [];
  let current = "";
  let depth = 0;
  let quote = "";
  for (const ch of value) {
    if (quote) {
      current += ch;
      if (ch === quote) quote = "";
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === "(") depth += 1;
    if (ch === ")" && depth > 0) depth -= 1;
    if (ch === ";" && depth === 0) {
      parts.push(current);
      current = "";
      continue;
    }
    current += ch;
  }
  parts.push(current);
  return parts;
}

interface StyleDeclaration {
  key: string;
  rawKey: boolean;
  value: string;
}

function parseStyleDeclarations(value: string): { decls: StyleDeclaration[]; dropped: number } {
  const decls: StyleDeclaration[] = [];
  let dropped = 0;
  for (const part of splitDeclarations(value)) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const colon = trimmed.indexOf(":");
    if (colon <= 0) {
      dropped += 1;
      continue;
    }
    const rawKey = trimmed.slice(0, colon).trim();
    const rawValue = trimmed.slice(colon + 1).trim();
    if (!rawKey || !rawValue) {
      dropped += 1;
      continue;
    }
    if (rawKey.startsWith("--")) {
      decls.push({ key: rawKey, rawKey: true, value: rawValue });
    } else if (/^-?[A-Za-z][A-Za-z0-9-]*$/.test(rawKey)) {
      decls.push({ key: toCamelKebab(rawKey), rawKey: false, value: rawValue });
    } else {
      dropped += 1;
    }
  }
  return { decls, dropped };
}

function toCurrentColor(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return value;
  const lower = trimmed.toLowerCase();
  if (KEEP_COLOR_VALUES.has(lower)) return value;
  if (/^(url|var)\(/i.test(trimmed)) return value;
  return "currentColor";
}

function renameUrlRefs(
  value: string,
  ids: Set<string>,
  prefix: string,
): { value: string; count: number } {
  if (!value.includes("#")) return { value, count: 0 };
  let count = 0;
  const next = value.replace(/url\(\s*(['"]?)#([^)'"\s]+)\1\s*\)/g, (match, _quote, id: string) => {
    if (!ids.has(id)) return match;
    count += 1;
    return `url(#${prefix}${id})`;
  });
  return { value: next, count };
}

function formatAttrValue(value: string): string {
  if (ATTR_SAFE_RE.test(value)) return `"${value}"`;
  return `{${JSON.stringify(value)}}`;
}

function attrValue(el: XmlElement, name: string): string | undefined {
  const lower = name.toLowerCase();
  return el.attrs.find((attr) => attr.name.toLowerCase() === lower)?.value;
}

function collectIds(node: XmlNode, ids: Set<string>): void {
  if (node.type === "text" || node.type === "expression") return;
  for (const attr of node.attrs) {
    if (attr.name.toLowerCase() === "id" && attr.value.trim()) ids.add(attr.value.trim());
  }
  for (const child of node.children) collectIds(child, ids);
}

function treeUsesPaint(node: XmlNode): boolean {
  if (node.type === "text" || node.type === "expression") return false;
  for (const attr of node.attrs) {
    const lower = attr.name.toLowerCase();
    if (
      lower === "fill" ||
      lower === "stroke" ||
      lower === "color" ||
      lower === "stop-color" ||
      lower === "flood-color" ||
      lower === "lighting-color"
    ) {
      return true;
    }
    if (
      lower === "style" &&
      /(?:^|;)\s*(fill|stroke|color|stop-color|flood-color|lighting-color)\s*:/i.test(attr.value)
    ) {
      return true;
    }
  }
  return node.children.some(treeUsesPaint);
}

function renderAttribute(attr: XmlAttr, ctx: RenderContext, isRoot: boolean): string | null {
  const rawName = attr.name;
  const lower = rawName.toLowerCase();
  if (/^on[a-z]/i.test(rawName)) {
    ctx.counters.handlersRemoved += 1;
    return null;
  }
  if (isRoot && ctx.options.a11y !== "none") {
    if (
      lower === "role" ||
      lower === "aria-hidden" ||
      lower === "aria-label" ||
      lower === "focusable"
    ) {
      return null;
    }
  }
  const { name, converted } = convertAttributeName(rawName);
  if (!/^[A-Za-z_][A-Za-z0-9_-]*$/.test(name)) return null;
  if (converted) ctx.counters.attributesConverted += 1;

  if (lower === "style") {
    const parsed = parseStyleDeclarations(attr.value);
    ctx.counters.styleDropped += parsed.dropped;
    const entries = parsed.decls.map((decl) => {
      let value = decl.value;
      if (ctx.options.currentColor && COLOR_ATTR_NAMES.has(decl.key)) {
        const next = toCurrentColor(value);
        if (next !== value) {
          value = next;
          ctx.counters.currentColorReplaced += 1;
        }
      }
      if (ctx.options.prefixIds && ctx.ids.size > 0) {
        const renamed = renameUrlRefs(value, ctx.ids, ctx.prefix);
        value = renamed.value;
        ctx.counters.idsPrefixed += renamed.count;
      }
      const key =
        decl.rawKey || !IDENTIFIER_RE.test(decl.key) ? JSON.stringify(decl.key) : decl.key;
      return `${key}: ${JSON.stringify(value)}`;
    });
    return `style={{ ${entries.join(", ")} }}`;
  }

  let value = attr.value;
  if (ctx.options.currentColor && COLOR_ATTR_NAMES.has(name)) {
    const next = toCurrentColor(value);
    if (next !== value) {
      value = next;
      ctx.counters.currentColorReplaced += 1;
    }
  }

  if (ctx.options.prefixIds && ctx.ids.size > 0) {
    if (name === "id" && ctx.ids.has(value.trim())) {
      value = `${ctx.prefix}${value.trim()}`;
      ctx.counters.idsPrefixed += 1;
    } else if ((name === "href" || name === "xlinkHref") && value.startsWith("#")) {
      const target = value.slice(1).trim();
      if (ctx.ids.has(target)) {
        value = `#${ctx.prefix}${target}`;
        ctx.counters.idsPrefixed += 1;
      }
    } else if (name === "aria-labelledby" || name === "aria-describedby") {
      value = value
        .split(/\s+/)
        .map((token) => (ctx.ids.has(token) ? `${ctx.prefix}${token}` : token))
        .join(" ");
    } else {
      const renamed = renameUrlRefs(value, ctx.ids, ctx.prefix);
      value = renamed.value;
      ctx.counters.idsPrefixed += renamed.count;
    }
  }

  return `${name}=${formatAttrValue(value)}`;
}

function renderNode(node: XmlNode, ctx: RenderContext, indent: number): string[] {
  const pad = " ".repeat(indent);
  if (node.type === "text") {
    if (!node.value.trim()) return [];
    return [`${pad}{${JSON.stringify(node.value)}}`];
  }
  if (node.type === "expression") {
    return [`${pad}{${node.value}}`];
  }
  return renderElement(node, ctx, indent);
}

function renderElement(
  el: XmlElement,
  ctx: RenderContext,
  indent: number,
  rootTail: string[] = [],
): string[] {
  const pad = " ".repeat(indent);
  ctx.counters.elements += 1;
  const tag = stripPrefix(el.name);
  const attrParts: string[] = [];
  for (const attr of el.attrs) {
    const rendered = renderAttribute(attr, ctx, rootTail.length > 0);
    if (rendered) attrParts.push(rendered);
  }
  for (const extra of rootTail) attrParts.push(extra);
  const attrText = attrParts.length > 0 ? ` ${attrParts.join(" ")}` : "";
  const open = `${pad}<${tag}${attrText}`;

  const renderable = el.children.filter((child) => !(child.type === "text" && !child.value.trim()));
  if (renderable.length === 0) return [`${open} />`];

  if (renderable.every((child) => child.type === "text" || child.type === "expression")) {
    const inline = renderable
      .map((child) =>
        child.type === "expression"
          ? `{${child.value}}`
          : `{${JSON.stringify(child.type === "text" ? child.value : "")}}`,
      )
      .join("");
    return [`${open}>${inline}</${tag}>`];
  }

  const lines = [`${open}>`];
  for (const child of renderable) {
    const childLines = renderNode(child, ctx, indent + 2);
    for (const line of childLines) lines.push(line);
  }
  lines.push(`${pad}</${tag}>`);
  return lines;
}

function parseLength(value: string): number | null {
  const match = /^\s*(\d+(?:\.\d+)?)(?:px)?\s*$/i.exec(value);
  if (!match?.[1]) return null;
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) ? parsed : null;
}

function formatLength(value: number): string {
  return String(Math.round(value * 1000) / 1000);
}

function prepareRootAttrs(
  el: XmlElement,
  options: ResolvedOptions,
  notices: Set<string>,
): XmlAttr[] {
  let attrs = [...el.attrs];
  if (!options.stripSize) return attrs;
  const widthAttr = attrs.find((attr) => attr.name.toLowerCase() === "width");
  const heightAttr = attrs.find((attr) => attr.name.toLowerCase() === "height");
  if (!widthAttr && !heightAttr) return attrs;
  const hasViewBox = attrs.some((attr) => attr.name.toLowerCase() === "viewbox");
  if (hasViewBox) {
    attrs = attrs.filter((attr) => {
      const lower = attr.name.toLowerCase();
      return lower !== "width" && lower !== "height";
    });
    notices.add(
      "Removed the root width and height attributes so the icon scales from its viewBox.",
    );
    return attrs;
  }
  const width = widthAttr ? parseLength(widthAttr.value) : null;
  const height = heightAttr ? parseLength(heightAttr.value) : null;
  if (width !== null && height !== null) {
    const viewBox = `0 0 ${formatLength(width)} ${formatLength(height)}`;
    attrs = attrs.filter((attr) => {
      const lower = attr.name.toLowerCase();
      return lower !== "width" && lower !== "height";
    });
    attrs.unshift({
      name: "viewBox",
      value: viewBox,
      line: widthAttr?.line ?? el.line,
      column: widthAttr?.column ?? el.column,
    });
    notices.add(
      `Added viewBox="${viewBox}" from the width and height attributes and removed both.`,
    );
    return attrs;
  }
  notices.add(
    "Kept width and height because the SVG has no viewBox and its dimensions are not plain numbers. Add a viewBox to scale the icon.",
  );
  return attrs;
}

function generateComponent(
  root: XmlElement,
  name: string,
  options: ResolvedOptions,
): { component: GeneratedComponent; notices: string[] } {
  const notices = new Set<string>();
  const counters: Counters = {
    elements: 0,
    attributesConverted: 0,
    idsPrefixed: 0,
    handlersRemoved: 0,
    styleDropped: 0,
    currentColorReplaced: 0,
  };

  root.attrs = prepareRootAttrs(root, options, notices);

  const ids = new Set<string>();
  collectIds(root, ids);
  const prefix = options.prefixIds && ids.size > 0 ? `${name}-` : "";
  const ctx: RenderContext = { options, ids, prefix, counters };

  const hasTitle = options.a11y === "label";
  let defaultTitle = humanizeComponentName(name);
  if (hasTitle) {
    const existingTitle = root.children.find(
      (child): child is XmlElement =>
        child.type === "element" && stripPrefix(child.name) === "title",
    );
    if (existingTitle) {
      const text = existingTitle.children
        .filter((child): child is XmlText => child.type === "text")
        .map((child) => child.value)
        .join("")
        .trim();
      if (text) defaultTitle = text;
    }
    const syntheticTitle: XmlElement = {
      type: "element",
      name: "title",
      attrs: [],
      children: [{ type: "expression", value: "title" }],
      line: root.line,
      column: root.column,
    };
    root.children = [
      syntheticTitle,
      ...root.children.filter(
        (child) => !(child.type === "element" && stripPrefix(child.name) === "title"),
      ),
    ];
  }

  const rootTail: string[] = [];
  if (options.currentColor && !treeUsesPaint(root)) {
    rootTail.push('fill="currentColor"');
    notices.add(
      'Added fill="currentColor" to the root <svg> because the SVG set no fill or stroke.',
    );
  }
  if (options.a11y === "decorative") {
    rootTail.push('aria-hidden="true"', 'focusable="false"');
  } else if (options.a11y === "label") {
    rootTail.push('role="img"', "aria-label={title}");
  }
  if (options.forwardRef) rootTail.push("ref={ref}");
  rootTail.push("{...props}");

  const baseIndent = options.forwardRef ? 6 : 4;
  const jsxLines = renderElement(root, ctx, baseIndent, rootTail);

  const { language } = options;
  const lines: string[] = [];
  const propsType = hasTitle
    ? "SVGProps<SVGSVGElement> & { title?: string }"
    : "SVGProps<SVGSVGElement>";
  const destructure = hasTitle ? `title = ${JSON.stringify(defaultTitle)}, ...props` : "...props";

  if (language === "tsx") {
    lines.push(
      options.forwardRef
        ? 'import { forwardRef, type SVGProps } from "react";'
        : 'import type { SVGProps } from "react";',
      "",
      `export type ${name}Props = ${propsType};`,
      "",
    );
    if (options.forwardRef) {
      lines.push(
        `export const ${name} = forwardRef<SVGSVGElement, ${name}Props>(`,
        `  function ${name}({ ${destructure} }, ref) {`,
        "    return (",
        ...jsxLines,
        "    );",
        "  },",
        ");",
      );
    } else {
      lines.push(
        hasTitle
          ? `export function ${name}({ ${destructure} }: ${name}Props) {`
          : `export function ${name}(props: ${name}Props) {`,
        "  return (",
        ...jsxLines,
        "  );",
        "}",
      );
    }
  } else if (options.forwardRef) {
    lines.push(
      'import { forwardRef } from "react";',
      "",
      `export const ${name} = forwardRef(function ${name}({ ${destructure} }, ref) {`,
      "  return (",
      ...jsxLines,
      "  );",
      "});",
    );
  } else {
    lines.push(
      hasTitle
        ? `export function ${name}({ ${destructure} }) {`
        : `export function ${name}(props) {`,
      "  return (",
      ...jsxLines,
      "  );",
      "}",
    );
  }

  if (counters.idsPrefixed > 0) {
    notices.add(
      `Prefixed ${counters.idsPrefixed} id reference${counters.idsPrefixed === 1 ? "" : "s"} with "${prefix}" so multiple inline icons do not collide.`,
    );
  }
  if (counters.currentColorReplaced > 0) {
    notices.add(
      `Replaced ${counters.currentColorReplaced} color value${counters.currentColorReplaced === 1 ? "" : "s"} with currentColor.`,
    );
  }
  if (counters.handlersRemoved > 0) {
    notices.add(
      `Removed ${counters.handlersRemoved} inline event handler attribute${counters.handlersRemoved === 1 ? "" : "s"} (on*); React does not accept string handlers.`,
    );
  }
  if (counters.styleDropped > 0) {
    notices.add(
      `Dropped ${counters.styleDropped} style declaration${counters.styleDropped === 1 ? "" : "s"} that could not be parsed.`,
    );
  }
  if (!attrValue(root, "viewBox")) {
    notices.add(
      'No viewBox on the root <svg>. Without one the icon will not scale with its container; add viewBox="0 0 24 24" to the source SVG.',
    );
  }

  return {
    component: {
      name,
      code: lines.join("\n"),
      title: defaultTitle,
      elements: counters.elements,
      attributesConverted: counters.attributesConverted,
      idsPrefixed: counters.idsPrefixed,
      handlersRemoved: counters.handlersRemoved,
      styleDropped: counters.styleDropped,
      currentColorReplaced: counters.currentColorReplaced,
    },
    notices: [...notices],
  };
}

/** Convert one or more SVG documents into TSX or JSX React components. */
export function convertSvgToTsx(input: string, options: ConvertOptions = {}): ConvertResult {
  const source = input ?? "";
  if (!source.trim()) {
    return fail('Paste an SVG document first, such as <svg viewBox="0 0 24 24">...</svg>.');
  }
  const bytes = new TextEncoder().encode(source).byteLength;
  if (bytes > MAX_INPUT_BYTES) {
    return fail(
      `Input is ${bytes} bytes, over the ${MAX_INPUT_BYTES}-byte limit. Convert one file at a time.`,
    );
  }

  const parsed = parseSvg(source);
  if (!parsed.ok) return parsed;
  const roots = parsed.roots;
  if (roots.length === 0) {
    return fail(
      'No <svg> element found. Paste an SVG document such as <svg viewBox="0 0 24 24">...</svg>.',
      1,
      1,
    );
  }
  if (roots.length > MAX_SVGS) {
    const extra = roots[MAX_SVGS];
    return fail(
      `Found ${roots.length} <svg> roots; the limit is ${MAX_SVGS} per conversion.`,
      extra?.line,
      extra?.column,
    );
  }
  for (const root of roots) {
    if (stripPrefix(root.name) !== "svg") {
      return fail(`Root element must be <svg>, found <${root.name}>.`, root.line, root.column);
    }
  }

  const resolved: ResolvedOptions = {
    language: options.language === "jsx" ? "jsx" : "tsx",
    currentColor: options.currentColor === true,
    a11y: options.a11y === "label" || options.a11y === "none" ? options.a11y : "decorative",
    forwardRef: options.forwardRef === true,
    stripSize: options.stripSize !== false,
    prefixIds: options.prefixIds !== false,
  };
  const baseName = toComponentName(options.componentName?.trim() || "Icon");

  const usedNames = new Set<string>();
  const names = roots.map((root, index) => {
    let candidate: string;
    if (roots.length > 1) {
      const label = attrValue(root, "data-name") ?? attrValue(root, "id");
      candidate = label
        ? toComponentName(label)
        : index === 0
          ? baseName
          : `${baseName}${index + 1}`;
    } else {
      candidate = baseName;
    }
    let unique = candidate;
    let suffix = 2;
    while (usedNames.has(unique)) {
      unique = `${candidate}${suffix}`;
      suffix += 1;
    }
    usedNames.add(unique);
    return unique;
  });

  const notices: string[] = [];
  if (parsed.removedScripts > 0) {
    notices.push(
      `Removed ${parsed.removedScripts} <script> element${parsed.removedScripts === 1 ? "" : "s"}; React components must not embed scripts.`,
    );
  }

  const components: GeneratedComponent[] = [];
  roots.forEach((root, index) => {
    const name = names[index] ?? baseName;
    const generated = generateComponent(root, name, resolved);
    components.push(generated.component);
    for (const notice of generated.notices) {
      notices.push(roots.length > 1 ? `${name}: ${notice}` : notice);
    }
  });

  const codeParts = components.map((component) => component.code);
  let code = codeParts.join("\n\n");
  if (components.length === 1 && components[0]) {
    code = `${code}\n\nexport default ${components[0].name};`;
  }

  const stats: ConvertStats = {
    components: components.length,
    elements: components.reduce((total, item) => total + item.elements, 0),
    attributesConverted: components.reduce((total, item) => total + item.attributesConverted, 0),
    idsPrefixed: components.reduce((total, item) => total + item.idsPrefixed, 0),
    removedScripts: parsed.removedScripts,
    removedHandlers: components.reduce((total, item) => total + item.handlersRemoved, 0),
    currentColorReplaced: components.reduce((total, item) => total + item.currentColorReplaced, 0),
    bytes,
    lines: code.split("\n").length,
  };

  return { ok: true, code, components, notices, stats };
}
