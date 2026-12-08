/**
 * Pure GraphQL executable-document parser, printer, and variable checker.
 * No React, DOM, or network imports: the same code runs in the browser tab,
 * in Vitest, and in any future worker without changes.
 */

export const MAX_INPUT_CHARS = 1_000_000;
const MAX_PARSE_DEPTH = 128;
const MAX_DIAGNOSTICS = 100;
const MAX_BINDINGS = 200;

const INT_MIN = -2_147_483_648;
const INT_MAX = 2_147_483_647;

export interface SourceLocation {
  start: number;
  end: number;
  line: number;
  column: number;
  endLine: number;
  endColumn: number;
}

interface BaseNode {
  kind: string;
  loc: SourceLocation;
}

export type OperationType = "query" | "mutation" | "subscription";

export type TypeNode = NamedTypeNode | ListTypeNode | NonNullTypeNode;

export interface NamedTypeNode extends BaseNode {
  kind: "NamedType";
  name: string;
}

export interface ListTypeNode extends BaseNode {
  kind: "ListType";
  type: TypeNode;
}

export interface NonNullTypeNode extends BaseNode {
  kind: "NonNullType";
  type: NamedTypeNode | ListTypeNode;
}

export interface VariableNode extends BaseNode {
  kind: "Variable";
  name: string;
}

export interface IntValueNode extends BaseNode {
  kind: "IntValue";
  value: string;
}

export interface FloatValueNode extends BaseNode {
  kind: "FloatValue";
  value: string;
}

export interface StringValueNode extends BaseNode {
  kind: "StringValue";
  value: string;
  block: boolean;
  raw: string;
}

export interface BooleanValueNode extends BaseNode {
  kind: "BooleanValue";
  value: boolean;
}

export interface NullValueNode extends BaseNode {
  kind: "NullValue";
}

export interface EnumValueNode extends BaseNode {
  kind: "EnumValue";
  value: string;
}

export interface ListValueNode extends BaseNode {
  kind: "ListValue";
  values: ValueNode[];
}

export interface ObjectFieldNode extends BaseNode {
  kind: "ObjectField";
  name: string;
  value: ValueNode;
}

export interface ObjectValueNode extends BaseNode {
  kind: "ObjectValue";
  fields: ObjectFieldNode[];
}

export type ValueNode =
  | VariableNode
  | IntValueNode
  | FloatValueNode
  | StringValueNode
  | BooleanValueNode
  | NullValueNode
  | EnumValueNode
  | ListValueNode
  | ObjectValueNode;

export interface ArgumentNode extends BaseNode {
  kind: "Argument";
  name: string;
  value: ValueNode;
}

export interface DirectiveNode extends BaseNode {
  kind: "Directive";
  name: string;
  arguments: ArgumentNode[];
}

export interface VariableDefinitionNode extends BaseNode {
  kind: "VariableDefinition";
  variable: VariableNode;
  type: TypeNode;
  defaultValue?: ValueNode;
  directives: DirectiveNode[];
}

export interface SelectionSetNode extends BaseNode {
  kind: "SelectionSet";
  selections: SelectionNode[];
}

export interface FieldNode extends BaseNode {
  kind: "Field";
  alias?: string;
  name: string;
  arguments: ArgumentNode[];
  directives: DirectiveNode[];
  selectionSet?: SelectionSetNode;
}

export interface FragmentSpreadNode extends BaseNode {
  kind: "FragmentSpread";
  name: string;
  directives: DirectiveNode[];
}

export interface InlineFragmentNode extends BaseNode {
  kind: "InlineFragment";
  typeCondition?: string;
  directives: DirectiveNode[];
  selectionSet: SelectionSetNode;
}

export type SelectionNode = FieldNode | FragmentSpreadNode | InlineFragmentNode;

export interface OperationDefinitionNode extends BaseNode {
  kind: "OperationDefinition";
  operation: OperationType;
  name?: string;
  variableDefinitions: VariableDefinitionNode[];
  directives: DirectiveNode[];
  selectionSet: SelectionSetNode;
  shorthand: boolean;
}

export interface FragmentDefinitionNode extends BaseNode {
  kind: "FragmentDefinition";
  name: string;
  typeCondition: string;
  directives: DirectiveNode[];
  selectionSet: SelectionSetNode;
}

export type DefinitionNode = OperationDefinitionNode | FragmentDefinitionNode;

export interface DocumentNode extends BaseNode {
  kind: "Document";
  definitions: DefinitionNode[];
}

type TokenKind =
  | "EOF"
  | "BANG"
  | "DOLLAR"
  | "AMP"
  | "PAREN_L"
  | "PAREN_R"
  | "SPREAD"
  | "COLON"
  | "EQUALS"
  | "AT"
  | "BRACKET_L"
  | "BRACKET_R"
  | "BRACE_L"
  | "PIPE"
  | "BRACE_R"
  | "NAME"
  | "INT"
  | "FLOAT"
  | "STRING"
  | "BLOCK_STRING";

interface Token {
  kind: TokenKind;
  value: string;
  raw: string;
  start: number;
  end: number;
  block?: boolean;
}

const PUNCTUATORS: Record<string, TokenKind> = {
  "!": "BANG",
  $: "DOLLAR",
  "&": "AMP",
  "(": "PAREN_L",
  ")": "PAREN_R",
  ":": "COLON",
  "=": "EQUALS",
  "@": "AT",
  "[": "BRACKET_L",
  "]": "BRACKET_R",
  "{": "BRACE_L",
  "|": "PIPE",
  "}": "BRACE_R",
};

class GraphQLSyntaxError extends Error {
  readonly offset: number;

  constructor(message: string, offset: number) {
    super(message);
    this.name = "GraphQLSyntaxError";
    this.offset = offset;
  }
}

class InspectorInputError extends Error {
  readonly line?: number;
  readonly column?: number;

  constructor(message: string, line?: number, column?: number) {
    super(message);
    this.name = "InspectorInputError";
    this.line = line;
    this.column = column;
  }
}

function isNameStart(char: string | undefined): boolean {
  if (!char) return false;
  return char === "_" || (char >= "A" && char <= "Z") || (char >= "a" && char <= "z");
}

function isNameContinue(char: string | undefined): boolean {
  if (!char) return false;
  return isNameStart(char) || (char >= "0" && char <= "9");
}

function isDigit(char: string | undefined): boolean {
  return Boolean(char && char >= "0" && char <= "9");
}

function isIgnored(char: string): boolean {
  return (
    char === "\uFEFF" ||
    char === " " ||
    char === "\t" ||
    char === "\n" ||
    char === "\r" ||
    char === ","
  );
}

/** Line starts are precomputed once so error locations stay O(log n). */
function buildLineStarts(source: string): number[] {
  const starts = [0];
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (char === "\n") {
      starts.push(index + 1);
    } else if (char === "\r" && source[index + 1] !== "\n") {
      starts.push(index + 1);
    }
  }
  return starts;
}

function positionAt(
  source: string,
  lineStarts: number[],
  offset: number,
): { line: number; column: number } {
  const bounded = Math.max(0, Math.min(offset, source.length));
  let low = 0;
  let high = lineStarts.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (lineStarts[middle] <= bounded) low = middle;
    else high = middle - 1;
  }
  return { line: low + 1, column: bounded - lineStarts[low] + 1 };
}

function lineTextAt(source: string, line: number): string | undefined {
  const lines = source.split(/\r\n|\n|\r/);
  return lines[line - 1];
}

function describeToken(token: Token): string {
  if (token.kind === "EOF") return "end of input";
  if (token.kind === "NAME") return `"${token.value}"`;
  return `"${token.raw}"`;
}

class Lexer {
  private readonly source: string;
  private position = 0;

  constructor(source: string) {
    this.source = source;
  }

  nextToken(): Token {
    this.skipIgnored();
    const start = this.position;

    if (start >= this.source.length) {
      return { kind: "EOF", value: "", raw: "", start, end: start };
    }

    const char = this.source[start];
    const punctuator = PUNCTUATORS[char];
    if (punctuator) {
      this.position += 1;
      return { kind: punctuator, value: char, raw: char, start, end: this.position };
    }

    if (char === ".") {
      if (this.source.startsWith("...", start)) {
        this.position += 3;
        return { kind: "SPREAD", value: "...", raw: "...", start, end: this.position };
      }
      throw new GraphQLSyntaxError('Unexpected character "."; spread requires three dots.', start);
    }

    if (char === '"') {
      if (this.source.startsWith('"""', start)) return this.readBlockString(start);
      return this.readString(start);
    }

    if (char === "-" || isDigit(char)) return this.readNumber(start);

    if (isNameStart(char)) {
      this.position += 1;
      while (isNameContinue(this.source[this.position])) this.position += 1;
      const value = this.source.slice(start, this.position);
      return { kind: "NAME", value, raw: value, start, end: this.position };
    }

    throw new GraphQLSyntaxError(`Unexpected character ${JSON.stringify(char)}.`, start);
  }

  private skipIgnored(): void {
    while (this.position < this.source.length) {
      const char = this.source[this.position];
      if (isIgnored(char)) {
        this.position += 1;
        continue;
      }
      if (char === "#") {
        this.position += 1;
        while (
          this.position < this.source.length &&
          this.source[this.position] !== "\n" &&
          this.source[this.position] !== "\r"
        ) {
          this.position += 1;
        }
        continue;
      }
      break;
    }
  }

  private readNumber(start: number): Token {
    let position = start;
    if (this.source[position] === "-") position += 1;

    if (this.source[position] === "0") {
      position += 1;
      if (isDigit(this.source[position])) {
        throw new GraphQLSyntaxError("Invalid number: leading zeros are not allowed.", position);
      }
    } else if (isDigit(this.source[position])) {
      while (isDigit(this.source[position])) position += 1;
    } else {
      throw new GraphQLSyntaxError("Invalid number: expected a digit.", position);
    }

    let kind: TokenKind = "INT";
    if (this.source[position] === ".") {
      kind = "FLOAT";
      position += 1;
      if (!isDigit(this.source[position])) {
        throw new GraphQLSyntaxError(
          "Invalid number: expected a digit after the decimal point.",
          position,
        );
      }
      while (isDigit(this.source[position])) position += 1;
    }

    if (this.source[position] === "e" || this.source[position] === "E") {
      kind = "FLOAT";
      position += 1;
      if (this.source[position] === "+" || this.source[position] === "-") position += 1;
      if (!isDigit(this.source[position])) {
        throw new GraphQLSyntaxError("Invalid number: expected an exponent digit.", position);
      }
      while (isDigit(this.source[position])) position += 1;
    }

    if (isNameStart(this.source[position])) {
      throw new GraphQLSyntaxError(
        "Invalid number: a number cannot be followed directly by a name.",
        position,
      );
    }

    this.position = position;
    const raw = this.source.slice(start, position);
    return { kind, value: raw, raw, start, end: position };
  }

  private readString(start: number): Token {
    this.position = start + 1;
    let value = "";

    while (this.position < this.source.length) {
      const char = this.source[this.position];

      if (char === '"') {
        this.position += 1;
        return {
          kind: "STRING",
          value,
          raw: this.source.slice(start, this.position),
          start,
          end: this.position,
        };
      }

      if (char === "\n" || char === "\r") {
        throw new GraphQLSyntaxError(
          "Unterminated string: line breaks must use \\n.",
          this.position,
        );
      }

      if (char === "\\") {
        value += this.readEscape();
        continue;
      }

      value += char;
      this.position += 1;
    }

    throw new GraphQLSyntaxError("Unterminated string.", start);
  }

  private readEscape(): string {
    this.position += 1;
    const char = this.source[this.position];

    if (char === '"') {
      this.position += 1;
      return '"';
    }
    if (char === "\\") {
      this.position += 1;
      return "\\";
    }
    if (char === "/") {
      this.position += 1;
      return "/";
    }
    if (char === "b") {
      this.position += 1;
      return "\b";
    }
    if (char === "f") {
      this.position += 1;
      return "\f";
    }
    if (char === "n") {
      this.position += 1;
      return "\n";
    }
    if (char === "r") {
      this.position += 1;
      return "\r";
    }
    if (char === "t") {
      this.position += 1;
      return "\t";
    }
    if (char === "u") {
      this.position += 1;
      if (this.source[this.position] === "{") {
        this.position += 1;
        const start = this.position;
        while (this.position < this.source.length && this.source[this.position] !== "}") {
          this.position += 1;
        }
        const hex = this.source.slice(start, this.position);
        if (
          this.position >= this.source.length ||
          !/^[0-9a-fA-F]{1,6}$/.test(hex) ||
          Number.parseInt(hex, 16) > 0x10ffff
        ) {
          throw new GraphQLSyntaxError("Invalid Unicode escape sequence.", start);
        }
        this.position += 1;
        const codePoint = Number.parseInt(hex, 16);
        if (codePoint >= 0xd800 && codePoint <= 0xdfff) {
          throw new GraphQLSyntaxError("Invalid Unicode escape sequence: lone surrogate.", start);
        }
        return String.fromCodePoint(codePoint);
      }

      const hex = this.source.slice(this.position, this.position + 4);
      if (!/^[0-9a-fA-F]{4}$/.test(hex)) {
        throw new GraphQLSyntaxError("Invalid Unicode escape sequence.", this.position);
      }
      this.position += 4;
      return String.fromCharCode(Number.parseInt(hex, 16));
    }

    throw new GraphQLSyntaxError(
      `Invalid character escape sequence: "\\${char ?? ""}".`,
      this.position,
    );
  }

  private readBlockString(start: number): Token {
    let position = start + 3;

    while (position < this.source.length) {
      if (this.source.startsWith('\\"""', position)) {
        position += 4;
        continue;
      }
      if (this.source.startsWith('"""', position)) {
        const end = position + 3;
        const raw = this.source.slice(start, end);
        const content = this.source.slice(start + 3, position);
        this.position = end;
        return {
          kind: "BLOCK_STRING",
          value: dedentBlockString(content),
          raw,
          start,
          end,
          block: true,
        };
      }
      position += 1;
    }

    throw new GraphQLSyntaxError("Unterminated block string.", start);
  }
}

function dedentBlockString(content: string): string {
  const lines = content.split(/\r\n|\n|\r/);
  let firstNonEmpty = -1;
  let lastNonEmpty = -1;

  for (let index = 0; index < lines.length; index += 1) {
    if (lines[index].trim().length > 0) {
      if (firstNonEmpty === -1) firstNonEmpty = index;
      lastNonEmpty = index;
    }
  }

  if (firstNonEmpty === -1) return "";

  let commonIndent = Number.POSITIVE_INFINITY;
  for (let index = firstNonEmpty + 1; index <= lastNonEmpty; index += 1) {
    const line = lines[index];
    let indent = 0;
    while (indent < line.length && (line[indent] === " " || line[indent] === "\t")) indent += 1;
    if (indent < line.length) commonIndent = Math.min(commonIndent, indent);
  }
  if (!Number.isFinite(commonIndent)) commonIndent = 0;

  const output: string[] = [];
  for (let index = firstNonEmpty; index <= lastNonEmpty; index += 1) {
    const line = lines[index];
    output.push(index === firstNonEmpty ? line : line.slice(commonIndent));
  }

  return output.join("\n").replace(/\\"""/g, '"""');
}

class Parser {
  private readonly source: string;
  private readonly lineStarts: number[];
  private readonly tokens: Token[];
  private index = 0;

  constructor(source: string) {
    this.source = source;
    this.lineStarts = buildLineStarts(source);
    const lexer = new Lexer(source);
    const tokens: Token[] = [];
    while (true) {
      const token = lexer.nextToken();
      tokens.push(token);
      if (token.kind === "EOF") break;
    }
    this.tokens = tokens;
  }

  parseDocument(): DocumentNode {
    const start = this.peek().start;
    const definitions: DefinitionNode[] = [];

    while (!this.peekKind("EOF")) {
      definitions.push(this.parseDefinition());
    }

    if (definitions.length === 0) {
      throw new GraphQLSyntaxError("Expected a GraphQL document, found end of input.", start);
    }

    return {
      kind: "Document",
      definitions,
      loc: this.loc(start, this.previousEnd(start)),
    };
  }

  private parseDefinition(): DefinitionNode {
    const token = this.peek();

    if (token.kind === "BRACE_L") return this.parseOperationDefinition(true);

    if (token.kind === "NAME") {
      if (token.value === "query" || token.value === "mutation" || token.value === "subscription") {
        return this.parseOperationDefinition(false);
      }
      if (token.value === "fragment") return this.parseFragmentDefinition();
    }

    throw new GraphQLSyntaxError(
      `Expected "query", "mutation", "subscription", "fragment", or "{", found ${describeToken(token)}.`,
      token.start,
    );
  }

  private parseOperationDefinition(shorthand: boolean): OperationDefinitionNode {
    const start = this.peek().start;

    if (shorthand) {
      const selectionSet = this.parseSelectionSet(1);
      return {
        kind: "OperationDefinition",
        operation: "query",
        variableDefinitions: [],
        directives: [],
        selectionSet,
        shorthand: true,
        loc: this.loc(start, selectionSet.loc.end),
      };
    }

    const operationToken = this.advance();
    const operation = operationToken.value as OperationType;
    const name = this.peekKind("NAME") ? this.advance().value : undefined;
    const variableDefinitions = this.peekKind("PAREN_L") ? this.parseVariableDefinitions() : [];
    const directives = this.parseDirectives();
    const selectionSet = this.parseSelectionSet(1);

    return {
      kind: "OperationDefinition",
      operation,
      ...(name ? { name } : {}),
      variableDefinitions,
      directives,
      selectionSet,
      shorthand: false,
      loc: this.loc(start, selectionSet.loc.end),
    };
  }

  private parseVariableDefinitions(): VariableDefinitionNode[] {
    const open = this.expectKind("PAREN_L", '"("');
    const definitions: VariableDefinitionNode[] = [];

    while (!this.peekKind("PAREN_R")) {
      if (this.peekKind("EOF")) {
        throw new GraphQLSyntaxError(
          'Unterminated variable definitions: expected ")".',
          this.peek().start,
        );
      }
      const start = this.peek().start;
      const dollar = this.expectKind("DOLLAR", '"$"');
      const nameToken = this.expectNameToken();
      this.expectKind("COLON", '":"');
      const type = this.parseType(0);
      const defaultValue = this.skipKind("EQUALS") ? this.parseValue(true, 0) : undefined;
      const directives = this.parseDirectives();

      definitions.push({
        kind: "VariableDefinition",
        variable: {
          kind: "Variable",
          name: nameToken.value,
          loc: this.loc(dollar.start, nameToken.end),
        },
        type,
        ...(defaultValue ? { defaultValue } : {}),
        directives,
        loc: this.loc(start, this.previousEnd(type.loc.end)),
      });
    }

    this.expectKind("PAREN_R", '")"');
    if (definitions.length === 0) {
      throw new GraphQLSyntaxError("Variable definitions cannot be empty.", open.start);
    }
    return definitions;
  }

  private parseType(depth: number): TypeNode {
    if (depth > 32) {
      throw new GraphQLSyntaxError("Type nesting is too deep.", this.peek().start);
    }

    if (this.peekKind("BRACKET_L")) {
      const open = this.advance();
      const inner = this.parseType(depth + 1);
      const close = this.expectKind("BRACKET_R", '"]"');
      const list: ListTypeNode = {
        kind: "ListType",
        type: inner,
        loc: this.loc(open.start, close.end),
      };
      if (this.peekKind("BANG")) {
        const bang = this.advance();
        return {
          kind: "NonNullType",
          type: list,
          loc: this.loc(open.start, bang.end),
        };
      }
      return list;
    }

    const nameToken = this.expectNameToken();
    const named: NamedTypeNode = {
      kind: "NamedType",
      name: nameToken.value,
      loc: this.loc(nameToken.start, nameToken.end),
    };
    if (this.peekKind("BANG")) {
      const bang = this.advance();
      return {
        kind: "NonNullType",
        type: named,
        loc: this.loc(nameToken.start, bang.end),
      };
    }
    return named;
  }

  private parseSelectionSet(depth: number): SelectionSetNode {
    if (depth > MAX_PARSE_DEPTH) {
      throw new GraphQLSyntaxError(
        `Selection sets deeper than ${MAX_PARSE_DEPTH} levels are not supported.`,
        this.peek().start,
      );
    }

    const open = this.expectKind("BRACE_L", '"{"');
    const selections: SelectionNode[] = [];

    while (!this.peekKind("BRACE_R")) {
      if (this.peekKind("EOF")) {
        throw new GraphQLSyntaxError(
          'Unterminated selection set: expected "}".',
          this.peek().start,
        );
      }
      selections.push(this.parseSelection(depth));
    }

    if (selections.length === 0) {
      throw new GraphQLSyntaxError(
        "A selection set must contain at least one field or fragment.",
        open.start,
      );
    }

    const close = this.expectKind("BRACE_R", '"}"');
    return {
      kind: "SelectionSet",
      selections,
      loc: this.loc(open.start, close.end),
    };
  }

  private parseSelection(depth: number): SelectionNode {
    if (this.peekKind("SPREAD")) return this.parseFragmentSpreadOrInline(depth);

    const start = this.peek().start;
    const first = this.expectNameToken();
    let alias: string | undefined;
    let name = first.value;

    if (this.skipKind("COLON")) {
      alias = first.value;
      name = this.expectNameToken().value;
    }

    const args = this.parseArguments();
    const directives = this.parseDirectives();
    const selectionSet = this.peekKind("BRACE_L") ? this.parseSelectionSet(depth + 1) : undefined;

    return {
      kind: "Field",
      ...(alias ? { alias } : {}),
      name,
      arguments: args,
      directives,
      ...(selectionSet ? { selectionSet } : {}),
      loc: this.loc(start, this.previousEnd(start)),
    };
  }

  private parseFragmentSpreadOrInline(depth: number): FragmentSpreadNode | InlineFragmentNode {
    const startToken = this.expectKind("SPREAD", '"..."');
    const start = startToken.start;

    if (this.peekKind("NAME") && this.peek().value !== "on") {
      const name = this.advance().value;
      const directives = this.parseDirectives();
      return {
        kind: "FragmentSpread",
        name,
        directives,
        loc: this.loc(start, this.previousEnd(start)),
      };
    }

    let typeCondition: string | undefined;
    if (this.peekKind("NAME") && this.peek().value === "on") {
      this.advance();
      typeCondition = this.expectNameToken().value;
    }

    const directives = this.parseDirectives();
    const selectionSet = this.parseSelectionSet(depth + 1);

    return {
      kind: "InlineFragment",
      ...(typeCondition ? { typeCondition } : {}),
      directives,
      selectionSet,
      loc: this.loc(start, selectionSet.loc.end),
    };
  }

  private parseArguments(): ArgumentNode[] {
    if (!this.peekKind("PAREN_L")) return [];

    const open = this.expectKind("PAREN_L", '"("');
    const args: ArgumentNode[] = [];

    while (!this.peekKind("PAREN_R")) {
      if (this.peekKind("EOF")) {
        throw new GraphQLSyntaxError('Unterminated arguments: expected ")".', this.peek().start);
      }
      const start = this.peek().start;
      const name = this.expectNameToken().value;
      this.expectKind("COLON", '":"');
      const value = this.parseValue(false, 0);
      args.push({
        kind: "Argument",
        name,
        value,
        loc: this.loc(start, value.loc.end),
      });
    }

    this.expectKind("PAREN_R", '")"');
    if (args.length === 0) {
      throw new GraphQLSyntaxError("Argument lists cannot be empty.", open.start);
    }
    return args;
  }

  private parseDirectives(): DirectiveNode[] {
    const directives: DirectiveNode[] = [];

    while (this.peekKind("AT")) {
      const start = this.advance().start;
      const name = this.expectNameToken().value;
      const args = this.parseArguments();
      directives.push({
        kind: "Directive",
        name,
        arguments: args,
        loc: this.loc(start, this.previousEnd(start)),
      });
    }

    return directives;
  }

  private parseValue(constant: boolean, depth: number): ValueNode {
    if (depth > MAX_PARSE_DEPTH) {
      throw new GraphQLSyntaxError("Value nesting is too deep.", this.peek().start);
    }

    const token = this.peek();

    if (token.kind === "DOLLAR") {
      if (constant) {
        throw new GraphQLSyntaxError("Variables are not allowed in default values.", token.start);
      }
      this.advance();
      const name = this.expectNameToken();
      return {
        kind: "Variable",
        name: name.value,
        loc: this.loc(token.start, name.end),
      };
    }

    if (
      token.kind === "INT" ||
      token.kind === "FLOAT" ||
      token.kind === "STRING" ||
      token.kind === "BLOCK_STRING"
    ) {
      this.advance();
      if (token.kind === "INT") {
        return { kind: "IntValue", value: token.value, loc: this.loc(token.start, token.end) };
      }
      if (token.kind === "FLOAT") {
        return { kind: "FloatValue", value: token.value, loc: this.loc(token.start, token.end) };
      }
      return {
        kind: "StringValue",
        value: token.value,
        block: Boolean(token.block),
        raw: token.raw,
        loc: this.loc(token.start, token.end),
      };
    }

    if (token.kind === "NAME") {
      this.advance();
      if (token.value === "true" || token.value === "false") {
        return {
          kind: "BooleanValue",
          value: token.value === "true",
          loc: this.loc(token.start, token.end),
        };
      }
      if (token.value === "null") {
        return { kind: "NullValue", loc: this.loc(token.start, token.end) };
      }
      return {
        kind: "EnumValue",
        value: token.value,
        loc: this.loc(token.start, token.end),
      };
    }

    if (token.kind === "BRACKET_L") {
      this.advance();
      const values: ValueNode[] = [];
      while (!this.peekKind("BRACKET_R")) {
        if (this.peekKind("EOF")) {
          throw new GraphQLSyntaxError('Unterminated list: expected "]".', this.peek().start);
        }
        values.push(this.parseValue(constant, depth + 1));
      }
      const close = this.expectKind("BRACKET_R", '"]"');
      return {
        kind: "ListValue",
        values,
        loc: this.loc(token.start, close.end),
      };
    }

    if (token.kind === "BRACE_L") {
      this.advance();
      const fields: ObjectFieldNode[] = [];
      while (!this.peekKind("BRACE_R")) {
        if (this.peekKind("EOF")) {
          throw new GraphQLSyntaxError(
            'Unterminated object value: expected "}".',
            this.peek().start,
          );
        }
        const fieldStart = this.peek().start;
        const name = this.expectNameToken();
        this.expectKind("COLON", '":"');
        const value = this.parseValue(constant, depth + 1);
        fields.push({
          kind: "ObjectField",
          name: name.value,
          value,
          loc: this.loc(fieldStart, value.loc.end),
        });
      }
      const close = this.expectKind("BRACE_R", '"}"');
      return {
        kind: "ObjectValue",
        fields,
        loc: this.loc(token.start, close.end),
      };
    }

    throw new GraphQLSyntaxError(`Expected a value, found ${describeToken(token)}.`, token.start);
  }

  private parseFragmentDefinition(): FragmentDefinitionNode {
    const start = this.expectKind("NAME", "fragment").start;
    const nameToken = this.expectNameToken();
    if (nameToken.value === "on") {
      throw new GraphQLSyntaxError('Fragment name cannot be "on".', nameToken.start);
    }
    if (!this.peekKind("NAME") || this.peek().value !== "on") {
      throw new GraphQLSyntaxError('Expected "on" after the fragment name.', this.peek().start);
    }
    this.advance();
    const typeCondition = this.expectNameToken().value;
    const directives = this.parseDirectives();
    const selectionSet = this.parseSelectionSet(1);

    return {
      kind: "FragmentDefinition",
      name: nameToken.value,
      typeCondition,
      directives,
      selectionSet,
      loc: this.loc(start, selectionSet.loc.end),
    };
  }

  private peek(): Token {
    return this.tokens[this.index] ?? this.tokens[this.tokens.length - 1];
  }

  private peekKind(kind: TokenKind): boolean {
    return this.peek().kind === kind;
  }

  private advance(): Token {
    const token = this.peek();
    if (this.index < this.tokens.length - 1) this.index += 1;
    return token;
  }

  private skipKind(kind: TokenKind): boolean {
    if (!this.peekKind(kind)) return false;
    this.advance();
    return true;
  }

  private expectKind(kind: TokenKind, expected: string): Token {
    const token = this.peek();
    if (token.kind !== kind) {
      throw new GraphQLSyntaxError(
        `Expected ${expected}, found ${describeToken(token)}.`,
        token.start,
      );
    }
    return this.advance();
  }

  private expectNameToken(): Token {
    return this.expectKind("NAME", "a name");
  }

  private previousEnd(fallback: number): number {
    if (this.index === 0) return fallback;
    return this.tokens[Math.max(0, this.index - 1)].end;
  }

  private loc(start: number, end: number): SourceLocation {
    const startPosition = positionAt(this.source, this.lineStarts, start);
    const endPosition = positionAt(this.source, this.lineStarts, end);
    return {
      start,
      end,
      line: startPosition.line,
      column: startPosition.column,
      endLine: endPosition.line,
      endColumn: endPosition.column,
    };
  }
}

/* -------------------------------------------------------------------------- */
/* Printer                                                                     */
/* -------------------------------------------------------------------------- */

function printType(type: TypeNode): string {
  if (type.kind === "NamedType") return type.name;
  if (type.kind === "ListType") return `[${printType(type.type)}]`;
  return `${printType(type.type)}!`;
}

function printValue(value: ValueNode): string {
  switch (value.kind) {
    case "Variable":
      return `$${value.name}`;
    case "IntValue":
    case "FloatValue":
    case "EnumValue":
      return value.value;
    case "StringValue":
      return value.raw;
    case "BooleanValue":
      return value.value ? "true" : "false";
    case "NullValue":
      return "null";
    case "ListValue":
      return `[${value.values.map(printValue).join(", ")}]`;
    case "ObjectValue":
      return `{${value.fields
        .map((field) => `${field.name}: ${printValue(field.value)}`)
        .join(", ")}}`;
  }
}

function printArguments(args: ArgumentNode[]): string {
  if (args.length === 0) return "";
  return `(${args.map((argument) => `${argument.name}: ${printValue(argument.value)}`).join(", ")})`;
}

function printDirectives(directives: DirectiveNode[]): string {
  if (directives.length === 0) return "";
  return ` ${directives
    .map((directive) => `@${directive.name}${printArguments(directive.arguments)}`)
    .join(" ")}`;
}

function indentUnit(indent: number | "\t"): string {
  if (indent === "\t") return "\t";
  return " ".repeat(Math.max(1, Math.min(8, indent)));
}

function printSelectionSet(selectionSet: SelectionSetNode, level: number, unit: string): string {
  const inner = selectionSet.selections
    .map((selection) => `${unit.repeat(level + 1)}${printSelection(selection, level + 1, unit)}`)
    .join("\n");
  return `{\n${inner}\n${unit.repeat(level)}}`;
}

function printSelection(selection: SelectionNode, level: number, unit: string): string {
  if (selection.kind === "FragmentSpread") {
    return `...${selection.name}${printDirectives(selection.directives)}`;
  }

  if (selection.kind === "InlineFragment") {
    const condition = selection.typeCondition ? ` on ${selection.typeCondition}` : "";
    return `...${condition}${printDirectives(selection.directives)} ${printSelectionSet(
      selection.selectionSet,
      level,
      unit,
    )}`;
  }

  const alias = selection.alias ? `${selection.alias}: ` : "";
  const child = selection.selectionSet
    ? ` ${printSelectionSet(selection.selectionSet, level, unit)}`
    : "";
  return `${alias}${selection.name}${printArguments(selection.arguments)}${printDirectives(
    selection.directives,
  )}${child}`;
}

function printOperation(operation: OperationDefinitionNode, unit: string): string {
  if (operation.shorthand) return printSelectionSet(operation.selectionSet, 0, unit);

  const head = `${operation.operation}${operation.name ? ` ${operation.name}` : ""}`;
  const variables =
    operation.variableDefinitions.length > 0
      ? `(${operation.variableDefinitions
          .map((definition) => {
            const defaultValue = definition.defaultValue
              ? ` = ${printValue(definition.defaultValue)}`
              : "";
            return `$${definition.variable.name}: ${printType(definition.type)}${defaultValue}${printDirectives(
              definition.directives,
            )}`;
          })
          .join(", ")})`
      : "";

  return `${head}${variables}${printDirectives(operation.directives)} ${printSelectionSet(
    operation.selectionSet,
    0,
    unit,
  )}`;
}

function printFragment(fragment: FragmentDefinitionNode, unit: string): string {
  return `fragment ${fragment.name} on ${fragment.typeCondition}${printDirectives(
    fragment.directives,
  )} ${printSelectionSet(fragment.selectionSet, 0, unit)}`;
}

export function printDocument(document: DocumentNode, indent: number | "\t" = 2): string {
  const unit = indentUnit(indent);
  return document.definitions
    .map((definition) =>
      definition.kind === "OperationDefinition"
        ? printOperation(definition, unit)
        : printFragment(definition, unit),
    )
    .join("\n\n");
}

/* -------------------------------------------------------------------------- */
/* AST serialization                                                           */
/* -------------------------------------------------------------------------- */

function toPlainAst(value: unknown, includeLocations: boolean): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => toPlainAst(item, includeLocations));
  }
  if (!value || typeof value !== "object") return value;

  const output: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    if (key === "loc") {
      if (includeLocations) output.loc = child;
      continue;
    }
    if (key === "raw" || key === "shorthand") continue;
    output[key] = toPlainAst(child, includeLocations);
  }
  return output;
}

export function astToJson(document: DocumentNode, includeLocations = true): string {
  return JSON.stringify(toPlainAst(document, includeLocations), null, 2);
}

function countAstNodes(value: unknown): number {
  if (Array.isArray(value)) {
    return value.reduce((sum, item) => sum + countAstNodes(item), 0);
  }
  if (!value || typeof value !== "object") return 0;

  const record = value as Record<string, unknown>;
  let count = typeof record.kind === "string" ? 1 : 0;
  for (const [key, child] of Object.entries(record)) {
    if (key === "loc") continue;
    count += countAstNodes(child);
  }
  return count;
}

/* -------------------------------------------------------------------------- */
/* Variable analysis                                                           */
/* -------------------------------------------------------------------------- */

export type DiagnosticSeverity = "error" | "warning" | "info";

export interface Diagnostic {
  code: string;
  severity: DiagnosticSeverity;
  message: string;
  line?: number;
  column?: number;
}

export type BindingStatus =
  | "ok"
  | "missing"
  | "type-error"
  | "coerced"
  | "unchecked"
  | "undeclared";

export interface VariableDefinitionSummary {
  name: string;
  type: string;
  required: boolean;
  hasDefault: boolean;
  defaultValue: string | null;
  line: number;
  column: number;
  usedCount: number;
}

export interface VariableBinding {
  name: string;
  type: string;
  required: boolean;
  hasDefault: boolean;
  defaultValue: string | null;
  provided: boolean;
  usedCount: number;
  valuePreview: string | null;
  status: BindingStatus;
  message: string | null;
}

export interface OperationSummary {
  index: number;
  type: OperationType;
  name: string | null;
  line: number;
  column: number;
  variableDefinitions: VariableDefinitionSummary[];
  variableUses: number;
  undefinedVariables: string[];
  unusedVariables: string[];
  fieldCount: number;
  maxDepth: number;
  aliasCount: number;
  directiveCount: number;
  fragmentSpreads: string[];
}

export interface FragmentSummary {
  name: string;
  typeCondition: string;
  line: number;
  column: number;
  fieldCount: number;
  maxDepth: number;
  usedBy: string[];
  unused: boolean;
}

export interface DiagnosticCounts {
  errors: number;
  warnings: number;
  infos: number;
}

export interface AnalysisReport {
  operations: OperationSummary[];
  fragments: FragmentSummary[];
  bindings: VariableBinding[];
  diagnostics: Diagnostic[];
  counts: DiagnosticCounts;
  selectedOperationIndex: number | null;
  providedVariables: string[];
  undeclaredVariables: string[];
  variablesJsonError: VariablesJsonError | null;
  bindingsTruncated: boolean;
}

export interface VariablesJsonError {
  message: string;
  line?: number;
  column?: number;
}

interface ValueUse {
  count: number;
  first: SourceLocation;
}

interface FragmentUseState {
  uses: Map<string, ValueUse>;
  fragmentsUsed: Set<string>;
  unknownFragments: Map<string, SourceLocation>;
  cycles: Map<string, { path: string[]; loc: SourceLocation }>;
  depthExceeded: boolean;
}

function createUseState(): FragmentUseState {
  return {
    uses: new Map(),
    fragmentsUsed: new Set(),
    unknownFragments: new Map(),
    cycles: new Map(),
    depthExceeded: false,
  };
}

function addVariableUse(state: FragmentUseState, name: string, loc: SourceLocation): void {
  const existing = state.uses.get(name);
  if (existing) existing.count += 1;
  else state.uses.set(name, { count: 1, first: loc });
}

function walkValueUses(value: ValueNode, state: FragmentUseState): void {
  if (value.kind === "Variable") {
    addVariableUse(state, value.name, value.loc);
    return;
  }
  if (value.kind === "ListValue") {
    for (const item of value.values) walkValueUses(item, state);
    return;
  }
  if (value.kind === "ObjectValue") {
    for (const field of value.fields) walkValueUses(field.value, state);
  }
}

function walkArguments(args: ArgumentNode[], state: FragmentUseState): void {
  for (const argument of args) walkValueUses(argument.value, state);
}

function walkDirectives(directives: DirectiveNode[], state: FragmentUseState): void {
  for (const directive of directives) walkArguments(directive.arguments, state);
}

function walkSelectionUses(
  selectionSet: SelectionSetNode,
  fragments: Map<string, FragmentDefinitionNode>,
  state: FragmentUseState,
  visitedFragments: Set<string>,
  activeFragments: Set<string>,
  path: string[],
): void {
  for (const selection of selectionSet.selections) {
    if (selection.kind === "Field") {
      walkArguments(selection.arguments, state);
      walkDirectives(selection.directives, state);
      if (selection.selectionSet) {
        walkSelectionUses(
          selection.selectionSet,
          fragments,
          state,
          visitedFragments,
          activeFragments,
          path,
        );
      }
      continue;
    }

    if (selection.kind === "InlineFragment") {
      walkDirectives(selection.directives, state);
      walkSelectionUses(
        selection.selectionSet,
        fragments,
        state,
        visitedFragments,
        activeFragments,
        path,
      );
      continue;
    }

    walkDirectives(selection.directives, state);
    state.fragmentsUsed.add(selection.name);
    const fragment = fragments.get(selection.name);

    if (!fragment) {
      if (!state.unknownFragments.has(selection.name)) {
        state.unknownFragments.set(selection.name, selection.loc);
      }
      continue;
    }

    if (activeFragments.has(selection.name)) {
      const cycleStart = path.indexOf(selection.name);
      const cyclePath = [...path.slice(cycleStart === -1 ? 0 : cycleStart), selection.name];
      const key = [...new Set(cyclePath)].sort().join("|");
      if (!state.cycles.has(key)) {
        state.cycles.set(key, { path: cyclePath, loc: selection.loc });
      }
      continue;
    }

    if (visitedFragments.has(selection.name)) continue;

    if (activeFragments.size >= MAX_PARSE_DEPTH) {
      state.depthExceeded = true;
      continue;
    }

    activeFragments.add(selection.name);
    visitedFragments.add(selection.name);
    walkDirectives(fragment.directives, state);
    walkSelectionUses(fragment.selectionSet, fragments, state, visitedFragments, activeFragments, [
      ...path,
      selection.name,
    ]);
    activeFragments.delete(selection.name);
  }
}

interface ReachableMetrics {
  fieldCount: number;
  aliasCount: number;
  directiveCount: number;
  fragmentSpreads: Set<string>;
}

function measureReachable(
  selectionSet: SelectionSetNode,
  fragments: Map<string, FragmentDefinitionNode>,
  visitedFragments: Set<string>,
  activeFragments: Set<string>,
  metrics: ReachableMetrics,
): void {
  for (const selection of selectionSet.selections) {
    metrics.directiveCount += selection.directives.length;

    if (selection.kind === "Field") {
      metrics.fieldCount += 1;
      if (selection.alias) metrics.aliasCount += 1;
      if (selection.selectionSet) {
        measureReachable(
          selection.selectionSet,
          fragments,
          visitedFragments,
          activeFragments,
          metrics,
        );
      }
      continue;
    }

    if (selection.kind === "InlineFragment") {
      measureReachable(
        selection.selectionSet,
        fragments,
        visitedFragments,
        activeFragments,
        metrics,
      );
      continue;
    }

    metrics.fragmentSpreads.add(selection.name);
    const fragment = fragments.get(selection.name);
    if (
      !fragment ||
      activeFragments.has(selection.name) ||
      visitedFragments.has(selection.name) ||
      activeFragments.size >= MAX_PARSE_DEPTH
    ) {
      continue;
    }
    activeFragments.add(selection.name);
    visitedFragments.add(selection.name);
    metrics.directiveCount += fragment.directives.length;
    measureReachable(fragment.selectionSet, fragments, visitedFragments, activeFragments, metrics);
    activeFragments.delete(selection.name);
  }
}

function selectionDepth(
  selectionSet: SelectionSetNode,
  fragments: Map<string, FragmentDefinitionNode>,
  activeFragments: Set<string>,
): number {
  let maximum = 0;

  for (const selection of selectionSet.selections) {
    if (selection.kind === "Field") {
      maximum = Math.max(
        maximum,
        1 +
          (selection.selectionSet
            ? selectionDepth(selection.selectionSet, fragments, activeFragments)
            : 0),
      );
      continue;
    }

    if (selection.kind === "InlineFragment") {
      maximum = Math.max(
        maximum,
        selectionDepth(selection.selectionSet, fragments, activeFragments),
      );
      continue;
    }

    const fragment = fragments.get(selection.name);
    if (
      fragment &&
      !activeFragments.has(selection.name) &&
      activeFragments.size < MAX_PARSE_DEPTH
    ) {
      activeFragments.add(selection.name);
      maximum = Math.max(
        maximum,
        selectionDepth(fragment.selectionSet, fragments, activeFragments),
      );
      activeFragments.delete(selection.name);
    }
  }

  return maximum;
}

interface DocumentMetrics {
  fieldCount: number;
  selectionCount: number;
  aliasCount: number;
  directiveCount: number;
  variableUseCount: number;
  fragmentSpreadCount: number;
  inlineFragmentCount: number;
}

function countDocumentMetrics(document: DocumentNode): DocumentMetrics {
  const metrics: DocumentMetrics = {
    fieldCount: 0,
    selectionCount: 0,
    aliasCount: 0,
    directiveCount: 0,
    variableUseCount: 0,
    fragmentSpreadCount: 0,
    inlineFragmentCount: 0,
  };

  const countValue = (value: ValueNode) => {
    if (value.kind === "Variable") {
      metrics.variableUseCount += 1;
      return;
    }
    if (value.kind === "ListValue") {
      for (const item of value.values) countValue(item);
      return;
    }
    if (value.kind === "ObjectValue") {
      for (const field of value.fields) countValue(field.value);
    }
  };

  const countArguments = (args: ArgumentNode[]) => {
    for (const argument of args) countValue(argument.value);
  };

  const countDirectives = (directives: DirectiveNode[]) => {
    metrics.directiveCount += directives.length;
    for (const directive of directives) countArguments(directive.arguments);
  };

  const countSelectionSet = (selectionSet: SelectionSetNode) => {
    for (const selection of selectionSet.selections) {
      metrics.selectionCount += 1;
      countDirectives(selection.directives);

      if (selection.kind === "Field") {
        metrics.fieldCount += 1;
        if (selection.alias) metrics.aliasCount += 1;
        countArguments(selection.arguments);
        if (selection.selectionSet) countSelectionSet(selection.selectionSet);
      } else if (selection.kind === "FragmentSpread") {
        metrics.fragmentSpreadCount += 1;
      } else {
        metrics.inlineFragmentCount += 1;
        countSelectionSet(selection.selectionSet);
      }
    }
  };

  for (const definition of document.definitions) {
    countDirectives(definition.directives);
    if (definition.kind === "OperationDefinition") {
      for (const variable of definition.variableDefinitions) {
        countDirectives(variable.directives);
      }
    }
    countSelectionSet(definition.selectionSet);
  }

  return metrics;
}

function isNonNullType(type: TypeNode): boolean {
  return type.kind === "NonNullType";
}

function describeJsonType(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  if (typeof value === "string") return "string";
  if (typeof value === "number") return Number.isInteger(value) ? "integer" : "number";
  if (typeof value === "boolean") return "boolean";
  if (typeof value === "object") return "object";
  return typeof value;
}

function previewValue(value: unknown): string {
  const json = JSON.stringify(value);
  if (json === undefined) return String(value);
  return json.length > 80 ? `${json.slice(0, 77)}...` : json;
}

interface InputValidation {
  status: "ok" | "type-error" | "coerced" | "unchecked";
  message: string | null;
}

function validateInputValue(
  value: unknown,
  type: TypeNode,
  path: string,
  depth = 0,
): InputValidation {
  if (depth > 64) {
    return { status: "unchecked", message: `${path} is nested too deeply to validate.` };
  }

  if (type.kind === "NonNullType") {
    if (value === null) {
      return {
        status: "type-error",
        message: `${path} is null, but ${printType(type)} is non-null.`,
      };
    }
    return validateInputValue(value, type.type, path, depth + 1);
  }

  if (value === null) return { status: "ok", message: null };

  if (type.kind === "ListType") {
    if (Array.isArray(value)) {
      let sawUnchecked = false;
      for (let index = 0; index < value.length; index += 1) {
        const item = validateInputValue(value[index], type.type, `${path}[${index}]`, depth + 1);
        if (item.status === "type-error") return item;
        if (item.status === "unchecked") sawUnchecked = true;
      }
      if (sawUnchecked) {
        return {
          status: "unchecked",
          message: `${path} contains custom input types that need a schema to validate.`,
        };
      }
      return { status: "ok", message: null };
    }

    const item = validateInputValue(value, type.type, path, depth + 1);
    if (item.status === "type-error") return item;
    return {
      status: "coerced",
      message: `${path} is a single value; GraphQL coerces it into a one-item ${printType(type)} list.`,
    };
  }

  const typeName = type.name;

  if (typeName === "Int") {
    if (
      typeof value === "number" &&
      Number.isInteger(value) &&
      value >= INT_MIN &&
      value <= INT_MAX
    ) {
      return { status: "ok", message: null };
    }
    if (typeof value === "number" && Number.isInteger(value)) {
      return {
        status: "type-error",
        message: `${path} is ${value}, outside the signed 32-bit range for Int. Use ID, Float, or String for large numeric identifiers.`,
      };
    }
    return {
      status: "type-error",
      message: `${path} expected Int (a signed 32-bit integer), got ${describeJsonType(value)}.`,
    };
  }

  if (typeName === "Float") {
    if (typeof value === "number" && Number.isFinite(value)) return { status: "ok", message: null };
    return {
      status: "type-error",
      message: `${path} expected Float, got ${describeJsonType(value)}.`,
    };
  }

  if (typeName === "String") {
    if (typeof value === "string") return { status: "ok", message: null };
    return {
      status: "type-error",
      message: `${path} expected String, got ${describeJsonType(value)}.`,
    };
  }

  if (typeName === "Boolean") {
    if (typeof value === "boolean") return { status: "ok", message: null };
    return {
      status: "type-error",
      message: `${path} expected Boolean, got ${describeJsonType(value)}.`,
    };
  }

  if (typeName === "ID") {
    if (typeof value === "string") return { status: "ok", message: null };
    if (typeof value === "number" && Number.isInteger(value)) {
      if (Number.isSafeInteger(value)) return { status: "ok", message: null };
      return {
        status: "type-error",
        message: `${path} is an unsafe JavaScript number. Send large IDs as strings to avoid precision loss.`,
      };
    }
    return {
      status: "type-error",
      message: `${path} expected ID (string or integer), got ${describeJsonType(value)}.`,
    };
  }

  if (typeName === "JSON") return { status: "ok", message: null };

  return {
    status: "unchecked",
    message: `${path} uses custom type "${typeName}", which needs schema introspection to validate.`,
  };
}

function buildBindings(
  operation: OperationDefinitionNode,
  provided: Record<string, unknown>,
  providedNames: string[],
  uses: Map<string, ValueUse>,
  addDiagnostic: (diagnostic: Diagnostic) => void,
): { bindings: VariableBinding[]; typeErrors: number; missing: number; truncated: boolean } {
  const bindings: VariableBinding[] = [];
  const definedNames = new Set<string>();
  let typeErrors = 0;
  let missing = 0;
  let truncated = false;

  for (const definition of operation.variableDefinitions) {
    const name = definition.variable.name;
    if (definedNames.has(name)) continue;
    definedNames.add(name);

    if (bindings.length >= MAX_BINDINGS) {
      truncated = true;
      continue;
    }

    const providedHere = Object.prototype.hasOwnProperty.call(provided, name);
    const value = providedHere ? provided[name] : undefined;
    const required = isNonNullType(definition.type) && !definition.defaultValue;
    const defaultValue = definition.defaultValue ? printValue(definition.defaultValue) : null;
    const used = uses.get(name)?.count ?? 0;
    let status: BindingStatus = "ok";
    let message: string | null = null;

    if (!providedHere) {
      if (required) {
        status = "missing";
        missing += 1;
        message = `${name} is required by ${printType(definition.type)} and has no default value.`;
        addDiagnostic({
          code: "missing-required-variable",
          severity: "error",
          message: `Required variable "$${name}" is missing from the variables JSON.`,
          line: definition.variable.loc.line,
          column: definition.variable.loc.column,
        });
      } else {
        message = definition.defaultValue
          ? `Not provided; the operation uses the default ${defaultValue}.`
          : "Not provided; the variable is nullable, so the operation receives null.";
      }
    } else {
      const validation = validateInputValue(value, definition.type, name);
      if (validation.status === "type-error") {
        status = "type-error";
        typeErrors += 1;
      } else if (validation.status === "coerced") {
        status = "coerced";
      } else if (validation.status === "unchecked") {
        status = "unchecked";
      }
      message = validation.message;

      if (validation.status === "type-error") {
        addDiagnostic({
          code: "variable-type-mismatch",
          severity: "error",
          message:
            validation.message ??
            `Variable "$${name}" does not match ${printType(definition.type)}.`,
          line: definition.variable.loc.line,
          column: definition.variable.loc.column,
        });
      } else if (validation.status === "coerced") {
        addDiagnostic({
          code: "variable-list-coercion",
          severity: "warning",
          message:
            validation.message ??
            `Variable "$${name}" is a single value where a list is expected; GraphQL coerces it into a one-item list.`,
          line: definition.variable.loc.line,
          column: definition.variable.loc.column,
        });
      } else if (validation.status === "unchecked") {
        addDiagnostic({
          code: "variable-custom-type",
          severity: "info",
          message:
            validation.message ??
            `Variable "$${name}" uses a custom type that cannot be validated without a schema.`,
          line: definition.variable.loc.line,
          column: definition.variable.loc.column,
        });
      }
    }

    bindings.push({
      name,
      type: printType(definition.type),
      required,
      hasDefault: Boolean(definition.defaultValue),
      defaultValue,
      provided: providedHere,
      usedCount: used,
      valuePreview: providedHere ? previewValue(value) : null,
      status,
      message,
    });
  }

  for (const name of providedNames) {
    if (definedNames.has(name)) continue;
    if (bindings.length >= MAX_BINDINGS) {
      truncated = true;
      continue;
    }
    bindings.push({
      name,
      type: "—",
      required: false,
      hasDefault: false,
      defaultValue: null,
      provided: true,
      usedCount: 0,
      valuePreview: previewValue(provided[name]),
      status: "undeclared",
      message: `"${name}" is not declared by the selected operation. Most GraphQL servers ignore extra variables, but remove it to keep the request explicit.`,
    });
    addDiagnostic({
      code: "undeclared-variable",
      severity: "warning",
      message: `"${name}" is present in the variables JSON but not declared by the selected operation.`,
    });
  }

  return { bindings, typeErrors, missing, truncated };
}

function analyzeDocument(
  document: DocumentNode,
  provided: Record<string, unknown>,
  providedNames: string[],
  variablesJsonError: VariablesJsonError | null,
  requestedOperationName: string | undefined,
): AnalysisReport {
  const operations: OperationDefinitionNode[] = [];
  const fragmentNodes: FragmentDefinitionNode[] = [];
  const fragments = new Map<string, FragmentDefinitionNode>();
  const diagnostics: Diagnostic[] = [];
  let truncated = false;

  const addDiagnostic = (diagnostic: Diagnostic) => {
    if (diagnostics.length >= MAX_DIAGNOSTICS) {
      truncated = true;
      return;
    }
    diagnostics.push(diagnostic);
  };

  for (const definition of document.definitions) {
    if (definition.kind === "OperationDefinition") {
      operations.push(definition);
    } else {
      fragmentNodes.push(definition);
      if (fragments.has(definition.name)) {
        addDiagnostic({
          code: "duplicate-fragment",
          severity: "error",
          message: `Fragment "${definition.name}" is defined more than once.`,
          line: definition.loc.line,
          column: definition.loc.column,
        });
      } else {
        fragments.set(definition.name, definition);
      }
    }
  }

  const operationNames = new Map<string, OperationDefinitionNode>();
  const anonymousOperations: OperationDefinitionNode[] = [];
  for (const operation of operations) {
    if (!operation.name) {
      anonymousOperations.push(operation);
      continue;
    }
    if (operationNames.has(operation.name)) {
      addDiagnostic({
        code: "duplicate-operation",
        severity: "error",
        message: `Operation "${operation.name}" is defined more than once.`,
        line: operation.loc.line,
        column: operation.loc.column,
      });
    } else {
      operationNames.set(operation.name, operation);
    }
  }

  if (operations.length === 0) {
    addDiagnostic({
      code: "no-operation",
      severity: "error",
      message: "This document has no executable operation. Add a query, mutation, or subscription.",
    });
  } else if (anonymousOperations.length > 0 && operations.length > 1) {
    addDiagnostic({
      code: "anonymous-operation",
      severity: "error",
      message: "An anonymous operation cannot be combined with other operations.",
      line: anonymousOperations[0].loc.line,
      column: anonymousOperations[0].loc.column,
    });
  }

  if (operations.length > 1 && !requestedOperationName) {
    addDiagnostic({
      code: "operation-name-missing",
      severity: "warning",
      message: `This document defines ${operations.length} operations. GraphQL requests must include operationName when more than one operation is present.`,
    });
  }

  let selectedIndex: number | null = null;
  if (requestedOperationName) {
    const found = operations.findIndex((operation) => operation.name === requestedOperationName);
    if (found >= 0) {
      selectedIndex = found;
    } else {
      addDiagnostic({
        code: "operation-name-not-found",
        severity: "error",
        message: `operationName "${requestedOperationName}" does not match any operation in this document.`,
      });
    }
  }
  if (selectedIndex === null && operations.length > 0) selectedIndex = 0;

  const operationSummaries: OperationSummary[] = [];
  const fragmentUsedBy = new Map<string, Set<string>>();
  const fragmentStates: Array<{ operation: OperationDefinitionNode; state: FragmentUseState }> = [];

  for (let index = 0; index < operations.length; index += 1) {
    const operation = operations[index];
    const state = createUseState();
    walkDirectives(operation.directives, state);
    walkSelectionUses(
      operation.selectionSet,
      fragments,
      state,
      new Set<string>(),
      new Set<string>(),
      [],
    );

    for (const name of state.fragmentsUsed) {
      const existing = fragmentUsedBy.get(name) ?? new Set<string>();
      existing.add(operation.name ?? `(anonymous ${operation.operation})`);
      fragmentUsedBy.set(name, existing);
    }

    for (const [name, loc] of state.unknownFragments) {
      addDiagnostic({
        code: "unknown-fragment",
        severity: "error",
        message: `Fragment "${name}" is spread but never defined.`,
        line: loc.line,
        column: loc.column,
      });
    }

    for (const cycle of state.cycles.values()) {
      addDiagnostic({
        code: "fragment-cycle",
        severity: "error",
        message: `Fragment cycle detected: ${cycle.path.join(" -> ")}.`,
        line: cycle.loc.line,
        column: cycle.loc.column,
      });
    }

    if (state.depthExceeded) {
      addDiagnostic({
        code: "fragment-depth",
        severity: "error",
        message: `Fragment nesting exceeds ${MAX_PARSE_DEPTH} levels; analysis stopped at that depth.`,
      });
    }

    const seenDefinitions = new Set<string>();
    const definitions = operation.variableDefinitions.map((definition) => {
      const name = definition.variable.name;
      if (seenDefinitions.has(name)) {
        addDiagnostic({
          code: "duplicate-variable",
          severity: "error",
          message: `Variable "$${name}" is declared more than once in this operation.`,
          line: definition.variable.loc.line,
          column: definition.variable.loc.column,
        });
      }
      seenDefinitions.add(name);
      return {
        name,
        type: printType(definition.type),
        required: isNonNullType(definition.type) && !definition.defaultValue,
        hasDefault: Boolean(definition.defaultValue),
        defaultValue: definition.defaultValue ? printValue(definition.defaultValue) : null,
        line: definition.variable.loc.line,
        column: definition.variable.loc.column,
        usedCount: state.uses.get(name)?.count ?? 0,
      };
    });

    const definedVariables = new Set(definitions.map((definition) => definition.name));
    const undefinedVariables = [...state.uses.keys()].filter((name) => !definedVariables.has(name));
    const unusedVariables = definitions
      .filter((definition) => definition.usedCount === 0)
      .map((definition) => definition.name);

    for (const name of undefinedVariables) {
      const use = state.uses.get(name);
      addDiagnostic({
        code: "undefined-variable",
        severity: "error",
        message: `Variable "$${name}" is used but not declared in ${operation.name ? `operation "${operation.name}"` : "this operation"}.`,
        line: use?.first.line,
        column: use?.first.column,
      });
    }

    for (const definition of definitions) {
      if (definition.usedCount > 0) continue;
      addDiagnostic({
        code: "unused-variable",
        severity: "error",
        message: `Variable "$${definition.name}" is declared but never used in this operation.`,
        line: definition.line,
        column: definition.column,
      });
    }

    const metrics: ReachableMetrics = {
      fieldCount: 0,
      aliasCount: 0,
      directiveCount: operation.directives.length,
      fragmentSpreads: new Set(),
    };
    measureReachable(
      operation.selectionSet,
      fragments,
      new Set<string>(),
      new Set<string>(),
      metrics,
    );

    operationSummaries.push({
      index,
      type: operation.operation,
      name: operation.name ?? null,
      line: operation.loc.line,
      column: operation.loc.column,
      variableDefinitions: definitions,
      variableUses: [...state.uses.values()].reduce((sum, use) => sum + use.count, 0),
      undefinedVariables,
      unusedVariables,
      fieldCount: metrics.fieldCount,
      maxDepth: selectionDepth(operation.selectionSet, fragments, new Set<string>()),
      aliasCount: metrics.aliasCount,
      directiveCount: metrics.directiveCount,
      fragmentSpreads: [...metrics.fragmentSpreads],
    });

    fragmentStates.push({ operation, state });
  }

  const fragmentSummaries: FragmentSummary[] = fragmentNodes.map((fragment) => {
    const metrics: ReachableMetrics = {
      fieldCount: 0,
      aliasCount: 0,
      directiveCount: fragment.directives.length,
      fragmentSpreads: new Set(),
    };
    measureReachable(
      fragment.selectionSet,
      fragments,
      new Set([fragment.name]),
      new Set([fragment.name]),
      metrics,
    );
    const usedBy = [...(fragmentUsedBy.get(fragment.name) ?? new Set<string>())];
    if (usedBy.length === 0) {
      addDiagnostic({
        code: "unused-fragment",
        severity: "error",
        message: `Fragment "${fragment.name}" is never used by an operation.`,
        line: fragment.loc.line,
        column: fragment.loc.column,
      });
    }
    return {
      name: fragment.name,
      typeCondition: fragment.typeCondition,
      line: fragment.loc.line,
      column: fragment.loc.column,
      fieldCount: metrics.fieldCount,
      maxDepth: selectionDepth(fragment.selectionSet, fragments, new Set([fragment.name])),
      usedBy,
      unused: usedBy.length === 0,
    };
  });

  let bindings: VariableBinding[] = [];
  let bindingsTruncated = false;
  let undeclaredVariables: string[] = [];

  if (variablesJsonError) {
    addDiagnostic({
      code: "variables-json",
      severity: "error",
      message: variablesJsonError.line
        ? `Variables JSON is invalid at line ${variablesJsonError.line}, column ${variablesJsonError.column}: ${variablesJsonError.message}`
        : `Variables JSON is invalid: ${variablesJsonError.message}`,
      line: variablesJsonError.line,
      column: variablesJsonError.column,
    });
  } else if (selectedIndex !== null && operations[selectedIndex]) {
    const selectedOperation = operations[selectedIndex];
    const selectedState = fragmentStates[selectedIndex]?.state ?? createUseState();
    const built = buildBindings(
      selectedOperation,
      provided,
      providedNames,
      selectedState.uses,
      addDiagnostic,
    );
    bindings = built.bindings;
    bindingsTruncated = built.truncated;
    const defined = new Set(
      selectedOperation.variableDefinitions.map((definition) => definition.variable.name),
    );
    undeclaredVariables = providedNames.filter((name) => !defined.has(name));
  }

  if (truncated) {
    diagnostics.push({
      code: "diagnostics-truncated",
      severity: "info",
      message: `Additional diagnostics were truncated at ${MAX_DIAGNOSTICS} entries.`,
    });
  }

  const severityOrder: Record<DiagnosticSeverity, number> = { error: 0, warning: 1, info: 2 };
  diagnostics.sort((left, right) => {
    const severity = severityOrder[left.severity] - severityOrder[right.severity];
    if (severity !== 0) return severity;
    return (left.line ?? 0) - (right.line ?? 0) || (left.column ?? 0) - (right.column ?? 0);
  });

  const counts = diagnostics.reduce<DiagnosticCounts>(
    (result, diagnostic) => {
      if (diagnostic.severity === "error") result.errors += 1;
      else if (diagnostic.severity === "warning") result.warnings += 1;
      else result.infos += 1;
      return result;
    },
    { errors: 0, warnings: 0, infos: 0 },
  );

  return {
    operations: operationSummaries,
    fragments: fragmentSummaries,
    bindings,
    diagnostics,
    counts,
    selectedOperationIndex: selectedIndex,
    providedVariables: providedNames,
    undeclaredVariables,
    variablesJsonError,
    bindingsTruncated,
  };
}

/* -------------------------------------------------------------------------- */
/* Request decoding                                                            */
/* -------------------------------------------------------------------------- */

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

interface JsonParseResult {
  ok: true;
  value: unknown;
}

interface JsonParseFailure {
  ok: false;
  message: string;
  line?: number;
  column?: number;
}

function parseJsonWithLocation(text: string): JsonParseResult | JsonParseFailure {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const lineColumn = message.match(/line (\d+) column (\d+)/i);
    if (lineColumn) {
      return { ok: false, message, line: Number(lineColumn[1]), column: Number(lineColumn[2]) };
    }
    const positionMatch = message.match(/position (\d+)/i);
    if (positionMatch) {
      const position = positionAt(text, buildLineStarts(text), Number(positionMatch[1]));
      return { ok: false, message, line: position.line, column: position.column };
    }
    return { ok: false, message };
  }
}

export type RequestMode = "document" | "http-payload" | "url-encoded" | "json-string";

interface DecodedRequest {
  mode: RequestMode;
  query: string;
  variablesText: string;
  variablesFromPayload: boolean;
  operationName?: string;
  note: string | null;
}

function buildPayload(
  query: unknown,
  variables: unknown,
  operationName: unknown,
  mode: RequestMode,
): DecodedRequest {
  if (typeof query !== "string" || query.trim().length === 0) {
    throw new InspectorInputError(
      "This payload has no query text. Persisted-query requests only send a hash, so paste the original GraphQL document instead.",
    );
  }

  let variablesText = "{}";
  let variablesFromPayload = false;

  if (typeof variables === "string") {
    variablesText = variables.trim() || "{}";
    variablesFromPayload = true;
  } else if (isPlainObject(variables)) {
    variablesText = JSON.stringify(variables, null, 2);
    variablesFromPayload = true;
  } else if (variables === null || variables === undefined) {
    variablesText = "{}";
  } else {
    variablesText = JSON.stringify(variables);
    variablesFromPayload = true;
  }

  const parsedOperationName =
    typeof operationName === "string" && operationName.trim() ? operationName.trim() : undefined;

  return {
    mode,
    query,
    variablesText,
    variablesFromPayload,
    ...(parsedOperationName ? { operationName: parsedOperationName } : {}),
    note:
      mode === "url-encoded"
        ? `Decoded a URL-encoded GraphQL request${parsedOperationName ? ` for "${parsedOperationName}"` : ""}.`
        : `Decoded a GraphQL-over-HTTP request body${parsedOperationName ? ` for "${parsedOperationName}"` : ""}.`,
  };
}

function decodeRequest(raw: string): DecodedRequest {
  const source = raw.replace(/^\uFEFF/, "");
  const trimmed = source.trim();

  if (trimmed.length === 0) {
    throw new InspectorInputError("Input is empty. Paste a GraphQL query or an HTTP request body.");
  }

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const url = new URL(trimmed);
      if (url.searchParams.has("query")) {
        return buildPayload(
          url.searchParams.get("query"),
          url.searchParams.get("variables"),
          url.searchParams.get("operationName"),
          "url-encoded",
        );
      }
    } catch {
      // Not a valid URL; fall through to document parsing.
    }
  }

  const formCandidate = trimmed.startsWith("?") ? trimmed.slice(1) : trimmed;
  if (
    formCandidate.startsWith("query=") ||
    formCandidate.startsWith("variables=") ||
    formCandidate.startsWith("operationName=")
  ) {
    const params = new URLSearchParams(formCandidate);
    if (params.has("query")) {
      return buildPayload(
        params.get("query"),
        params.get("variables"),
        params.get("operationName"),
        "url-encoded",
      );
    }
  }

  const looksLikeJsonObject = trimmed.startsWith("{") && /^\{\s*"/.test(trimmed);
  const looksLikeJsonString = trimmed.startsWith('"');

  if (looksLikeJsonObject || looksLikeJsonString) {
    const parsed = parseJsonWithLocation(source);
    if (!parsed.ok) {
      throw new InspectorInputError(
        `Request body is not valid JSON: ${parsed.message}`,
        parsed.line,
        parsed.column,
      );
    }

    if (typeof parsed.value === "string") {
      return {
        mode: "json-string",
        query: parsed.value,
        variablesText: "{}",
        variablesFromPayload: false,
        note: "Decoded a JSON string containing a GraphQL document.",
      };
    }

    if (!isPlainObject(parsed.value)) {
      throw new InspectorInputError(
        "This JSON value is not a GraphQL request. Expected an object with a query field.",
      );
    }

    if (!("query" in parsed.value)) {
      throw new InspectorInputError(
        "This JSON body has no query field. Persisted-query requests only send a hash, so paste the original GraphQL document instead.",
      );
    }

    return buildPayload(
      parsed.value.query,
      parsed.value.variables,
      parsed.value.operationName,
      "http-payload",
    );
  }

  return {
    mode: "document",
    query: source,
    variablesText: "{}",
    variablesFromPayload: false,
    note: null,
  };
}

/* -------------------------------------------------------------------------- */
/* Public inspection API                                                       */
/* -------------------------------------------------------------------------- */

export interface InspectorOptions {
  indent?: number | "\t";
  includeLocations?: boolean;
  operationName?: string;
}

export interface InspectorStats {
  inputBytes: number;
  formattedBytes: number;
  lineCount: number;
  operationCount: number;
  fragmentCount: number;
  fieldCount: number;
  selectionCount: number;
  maxDepth: number;
  aliasCount: number;
  directiveCount: number;
  variableDefinitionCount: number;
  variableUseCount: number;
  astNodeCount: number;
  providedVariableCount: number;
}

export interface RequestInfo {
  mode: RequestMode;
  operationName: string | null;
  variablesFromPayload: boolean;
  note: string | null;
}

export interface InspectorSuccess {
  ok: true;
  formatted: string;
  astJson: string;
  variablesJson: string;
  checksReport: string;
  request: RequestInfo;
  analysis: AnalysisReport;
  stats: InspectorStats;
  variablesJsonError: VariablesJsonError | null;
}

export interface InspectorFailure {
  ok: false;
  error: string;
  line?: number;
  column?: number;
  snippet?: string;
}

export type InspectorResult = InspectorSuccess | InspectorFailure;

function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

function failureFrom(
  message: string,
  source: string,
  line?: number,
  column?: number,
): InspectorFailure {
  return {
    ok: false,
    error: line ? `Line ${line}, Col ${column ?? 1}: ${message}` : message,
    ...(line ? { line } : {}),
    ...(line ? { column } : {}),
    ...(line ? { snippet: lineTextAt(source, line) } : {}),
  };
}

function buildChecksReport(
  request: RequestInfo,
  analysis: AnalysisReport,
  stats: InspectorStats,
): string {
  const lines: string[] = [];
  const plural = (count: number, singular: string) =>
    `${count} ${count === 1 ? singular : `${singular}s`}`;
  lines.push("GraphQL inspection report");
  lines.push(`Mode: ${request.mode}`);
  lines.push(
    `Operations: ${stats.operationCount} · Fragments: ${stats.fragmentCount} · AST nodes: ${stats.astNodeCount}`,
  );
  lines.push(
    `Fields: ${stats.fieldCount} · Max depth: ${stats.maxDepth} · Aliases: ${stats.aliasCount} · Directives: ${stats.directiveCount}`,
  );
  lines.push(
    `Variables: ${stats.providedVariableCount} provided · ${stats.variableDefinitionCount} declared · ${plural(stats.variableUseCount, "use")}`,
  );
  lines.push(
    `Diagnostics: ${plural(analysis.counts.errors, "error")} · ${plural(analysis.counts.warnings, "warning")} · ${plural(analysis.counts.infos, "note")}`,
  );

  if (analysis.selectedOperationIndex !== null) {
    const selected = analysis.operations[analysis.selectedOperationIndex];
    if (selected) {
      lines.push("");
      lines.push(
        `Selected operation: ${selected.name ?? "(anonymous)"} (${selected.type}) · ${selected.fieldCount} fields · depth ${selected.maxDepth}`,
      );
    }
  }

  if (analysis.variablesJsonError) {
    lines.push("");
    lines.push(
      `Variables JSON error: ${analysis.variablesJsonError.line ? `line ${analysis.variablesJsonError.line}, column ${analysis.variablesJsonError.column}: ` : ""}${analysis.variablesJsonError.message}`,
    );
  }

  if (analysis.bindings.length > 0) {
    lines.push("");
    lines.push("Variable bindings:");
    for (const binding of analysis.bindings) {
      const value = binding.provided ? (binding.valuePreview ?? "provided") : "not provided";
      const status = binding.status.toUpperCase();
      lines.push(
        `  $${binding.name}: ${binding.type} · ${value} · ${status}${binding.message ? ` · ${binding.message}` : ""}`,
      );
    }
  }

  if (analysis.diagnostics.length > 0) {
    lines.push("");
    lines.push("Diagnostics:");
    for (const diagnostic of analysis.diagnostics) {
      const location = diagnostic.line
        ? `line ${diagnostic.line}, column ${diagnostic.column ?? 1}: `
        : "";
      lines.push(`  [${diagnostic.severity.toUpperCase()}] ${location}${diagnostic.message}`);
    }
  } else {
    lines.push("");
    lines.push("No structural or variable issues found.");
  }

  return lines.join("\n");
}

export function inspectGraphQL(
  rawInput: string,
  rawVariables = "",
  options: InspectorOptions = {},
): InspectorResult {
  if (!rawInput.trim()) {
    return { ok: false, error: "Input is empty. Paste a GraphQL query or an HTTP request body." };
  }
  if (rawInput.length > MAX_INPUT_CHARS) {
    return {
      ok: false,
      error: `Input is too large (${rawInput.length} characters). The safe limit is ${MAX_INPUT_CHARS.toLocaleString()} characters.`,
    };
  }
  if (rawVariables.length > MAX_INPUT_CHARS) {
    return {
      ok: false,
      error: `Variables JSON is too large (${rawVariables.length} characters). The safe limit is ${MAX_INPUT_CHARS.toLocaleString()} characters.`,
    };
  }

  let decoded: DecodedRequest;
  try {
    decoded = decodeRequest(rawInput);
  } catch (error) {
    if (error instanceof InspectorInputError) {
      return failureFrom(error.message, rawInput, error.line, error.column);
    }
    return { ok: false, error: "Could not decode this request body." };
  }

  let document: DocumentNode;
  try {
    const parser = new Parser(decoded.query);
    document = parser.parseDocument();
  } catch (error) {
    if (error instanceof GraphQLSyntaxError) {
      const position = positionAt(decoded.query, buildLineStarts(decoded.query), error.offset);
      return failureFrom(error.message, decoded.query, position.line, position.column);
    }
    if (error instanceof RangeError) {
      return {
        ok: false,
        error: "This query is too deeply nested or too large to parse safely.",
      };
    }
    return { ok: false, error: "Could not parse this GraphQL document." };
  }

  const explicitVariables = rawVariables.trim().length > 0;
  const effectiveVariablesText = explicitVariables ? rawVariables : decoded.variablesText;
  const variablesJsonError: VariablesJsonError | null = (() => {
    if (!effectiveVariablesText.trim()) return null;
    const parsed = parseJsonWithLocation(effectiveVariablesText);
    if (!parsed.ok) {
      return {
        message: parsed.message,
        ...(parsed.line ? { line: parsed.line } : {}),
        ...(parsed.column ? { column: parsed.column } : {}),
      };
    }
    if (!isPlainObject(parsed.value)) {
      return {
        message: 'Variables must be a top-level JSON object, for example { "id": "42" }.',
        line: 1,
        column: 1,
      };
    }
    return null;
  })();

  let variablesObject: Record<string, unknown> = {};
  if (!variablesJsonError && effectiveVariablesText.trim()) {
    const parsed = parseJsonWithLocation(effectiveVariablesText);
    if (parsed.ok && isPlainObject(parsed.value)) variablesObject = parsed.value;
  }
  const providedNames = Object.keys(variablesObject);

  const requestedOperationName =
    options.operationName?.trim() || decoded.operationName || undefined;

  const analysis = analyzeDocument(
    document,
    variablesObject,
    providedNames,
    variablesJsonError,
    requestedOperationName,
  );

  const metrics = countDocumentMetrics(document);
  const indent = options.indent ?? 2;
  const formatted = printDocument(document, indent);
  const astJson = astToJson(document, options.includeLocations ?? true);
  const maxDepth = analysis.operations.reduce(
    (maximum, operation) => Math.max(maximum, operation.maxDepth),
    0,
  );
  const stats: InspectorStats = {
    inputBytes: byteLength(decoded.query),
    formattedBytes: byteLength(formatted),
    lineCount: formatted.split("\n").length,
    operationCount: analysis.operations.length,
    fragmentCount: analysis.fragments.length,
    fieldCount: metrics.fieldCount,
    selectionCount: metrics.selectionCount,
    maxDepth,
    aliasCount: metrics.aliasCount,
    directiveCount: metrics.directiveCount,
    variableDefinitionCount: analysis.operations.reduce(
      (total, operation) => total + operation.variableDefinitions.length,
      0,
    ),
    variableUseCount: metrics.variableUseCount,
    astNodeCount: countAstNodes(document),
    providedVariableCount: providedNames.length,
  };

  const noteParts: string[] = [];
  if (decoded.note) noteParts.push(decoded.note);
  if (explicitVariables && decoded.variablesFromPayload) {
    noteParts.push("The Variables JSON field overrides variables embedded in the request body.");
  }

  const request: RequestInfo = {
    mode: decoded.mode,
    operationName: decoded.operationName ?? null,
    variablesFromPayload: !explicitVariables && decoded.variablesFromPayload,
    note: noteParts.length > 0 ? noteParts.join(" ") : null,
  };

  const variablesJson = JSON.stringify(variablesObject, null, 2);

  return {
    ok: true,
    formatted,
    astJson,
    variablesJson,
    checksReport: buildChecksReport(request, analysis, stats),
    request,
    analysis,
    stats,
    variablesJsonError,
  };
}

export const SAMPLE_REQUEST = JSON.stringify({
  operationName: "TeamOverview",
  query:
    "query TeamOverview($teamId: ID!, $limit: Int = 10, $withTasks: Boolean!) { team(id: $teamId) { ...TeamHeader members(first: $limit) { nodes { ...MemberCard } } activeTasks: tasks @include(if: $withTasks) { id title status } } } fragment TeamHeader on Team { id name } fragment MemberCard on User { id name }",
  variables: { teamId: "team_42", limit: 5, withTasks: true },
});
