export type FieldNamingMode = "camelCase" | "protoName";
export type OneofMode = "first" | "all";
export type ValueStyle = "realistic" | "minimal";

export interface ProtoToJsonOptions {
  targetMessage: string;
  targetRpc: string;
  fieldNaming: FieldNamingMode;
  int64AsString: boolean;
  enumsAsStrings: boolean;
  oneofMode: OneofMode;
  valueStyle: ValueStyle;
  repeatedCount: 1 | 2;
  indent: 0 | 2 | 4;
  maxDepth: number;
}

export const DEFAULT_OPTIONS: ProtoToJsonOptions = {
  targetMessage: "",
  targetRpc: "",
  fieldNaming: "camelCase",
  int64AsString: true,
  enumsAsStrings: true,
  oneofMode: "first",
  valueStyle: "realistic",
  repeatedCount: 1,
  indent: 2,
  maxDepth: 3,
};

export interface ProtoRpcSummary {
  id: string;
  label: string;
  serviceName: string;
  rpcName: string;
  requestType: string;
  responseType: string;
  fullMethod: string;
  clientStreaming: boolean;
  serverStreaming: boolean;
}

export interface ProtoConversionStats {
  syntax: string;
  packageName: string;
  messageCount: number;
  enumCount: number;
  serviceCount: number;
  fieldCount: number;
  outputBytes: number;
  warnings: string[];
}

export type ProtoToJsonResult =
  | {
      ok: true;
      json: string;
      grpcurlCommand: string;
      selectedMessage: string;
      availableMessages: string[];
      availableRpcs: ProtoRpcSummary[];
      stats: ProtoConversionStats;
    }
  | {
      ok: false;
      error: string;
      line?: number;
      column?: number;
    };

export const SAMPLE_PROTO = `syntax = "proto3";

package acme.orders.v1;

import "google/protobuf/timestamp.proto";
import "google/protobuf/duration.proto";
import "google/protobuf/wrappers.proto";

enum OrderStatus {
  ORDER_STATUS_UNSPECIFIED = 0;
  ORDER_STATUS_PENDING = 1;
  ORDER_STATUS_CONFIRMED = 2;
}

message Money {
  string currency_code = 1;
  int64 units = 2; // Canonical Proto3 JSON encodes int64 as string
  int32 nanos = 3;
}

message LineItem {
  string sku = 1;
  int32 quantity = 2;
  Money unit_price = 3;
}

message CreateOrderRequest {
  string customer_id = 1 [json_name = "customerId"];
  string customer_email = 2;
  OrderStatus status = 3;
  repeated LineItem items = 4;
  map<string, string> metadata = 5;
  google.protobuf.Timestamp requested_at = 6;
  google.protobuf.Duration timeout = 7;
  google.protobuf.Int64Value idempotency_key = 8;
  bytes signature = 9;

  oneof fulfillment {
    string warehouse_code = 10;
    string drop_ship_url = 11;
  }
}

message CreateOrderResponse {
  string order_id = 1;
  OrderStatus status = 2;
  Money total = 3;
  google.protobuf.Timestamp created_at = 4;
}

service OrderService {
  rpc CreateOrder (CreateOrderRequest) returns (CreateOrderResponse);
}
`;

type TokenKind = "ident" | "number" | "string" | "symbol";

interface Token {
  kind: TokenKind;
  value: string;
  line: number;
  column: number;
}

interface ProtoField {
  name: string;
  typeName: string;
  label: "optional" | "repeated" | "required" | "none";
  number: number;
  jsonName?: string;
  isMap: boolean;
  mapKeyType?: string;
  mapValueType?: string;
  oneofGroup?: string;
}

interface ProtoEnum {
  name: string;
  qualifiedName: string;
  values: { name: string; number: number }[];
}

interface ProtoMessage {
  name: string;
  qualifiedName: string;
  scopePrefix: string;
  fields: ProtoField[];
  oneofs: string[];
  nestedMessages: ProtoMessage[];
  nestedEnums: ProtoEnum[];
}

interface ProtoRpc {
  name: string;
  requestType: string;
  responseType: string;
  clientStreaming: boolean;
  serverStreaming: boolean;
}

interface ProtoService {
  name: string;
  rpcs: ProtoRpc[];
}

interface ParsedProto {
  syntax: string;
  packageName: string;
  imports: string[];
  messages: Map<string, ProtoMessage>;
  orderedMessageNames: string[];
  enums: Map<string, ProtoEnum>;
  services: ProtoService[];
}

class ProtoParseError extends Error {
  line: number;
  column: number;

  constructor(message: string, line: number, column: number) {
    super(`Line ${line}, Col ${column}: ${message}`);
    this.line = line;
    this.column = column;
  }
}

const SCALAR_TYPES = new Set([
  "double",
  "float",
  "int32",
  "int64",
  "uint32",
  "uint64",
  "sint32",
  "sint64",
  "fixed32",
  "fixed64",
  "sfixed32",
  "sfixed64",
  "bool",
  "string",
  "bytes",
]);

const INT64_TYPES = new Set(["int64", "uint64", "sint64", "fixed64", "sfixed64"]);

const SYMBOL_CHARS = new Set(["{", "}", "(", ")", "[", "]", "<", ">", ";", "=", ",", "."]);

function tokenizeProto(input: string): Token[] {
  const tokens: Token[] = [];
  let index = 0;
  let line = 1;
  let column = 1;
  const len = input.length;

  const advance = (count = 1) => {
    for (let i = 0; i < count; i++) {
      if (input[index] === "\n") {
        line += 1;
        column = 1;
      } else {
        column += 1;
      }
      index += 1;
    }
  };

  while (index < len) {
    const ch = input[index];

    if (ch === " " || ch === "\t" || ch === "\r" || ch === "\n") {
      advance();
      continue;
    }

    if (ch === "/" && input[index + 1] === "/") {
      advance(2);
      while (index < len && input[index] !== "\n") {
        advance();
      }
      continue;
    }

    if (ch === "/" && input[index + 1] === "*") {
      const startLine = line;
      const startCol = column;
      advance(2);
      let closed = false;
      while (index < len) {
        if (input[index] === "*" && input[index + 1] === "/") {
          advance(2);
          closed = true;
          break;
        }
        advance();
      }
      if (!closed) {
        throw new ProtoParseError("Unterminated block comment '/*'", startLine, startCol);
      }
      continue;
    }

    if (ch === '"' || ch === "'") {
      const quote = ch;
      const startLine = line;
      const startCol = column;
      advance();
      let str = "";
      let closed = false;
      while (index < len) {
        const cur = input[index];
        if (cur === "\n" || cur === "\r") {
          throw new ProtoParseError("Unterminated string literal", startLine, startCol);
        }
        if (cur === "\\") {
          advance();
          if (index >= len) {
            throw new ProtoParseError("Unterminated escape sequence", startLine, startCol);
          }
          const esc = input[index];
          if (esc === "n") str += "\n";
          else if (esc === "r") str += "\r";
          else if (esc === "t") str += "\t";
          else str += esc;
          advance();
          continue;
        }
        if (cur === quote) {
          advance();
          closed = true;
          break;
        }
        str += cur;
        advance();
      }
      if (!closed) {
        throw new ProtoParseError("Unterminated string literal", startLine, startCol);
      }
      tokens.push({ kind: "string", value: str, line: startLine, column: startCol });
      continue;
    }

    if (SYMBOL_CHARS.has(ch)) {
      tokens.push({ kind: "symbol", value: ch, line, column });
      advance();
      continue;
    }

    if (
      (ch >= "0" && ch <= "9") ||
      (ch === "-" && index + 1 < len && input[index + 1] >= "0" && input[index + 1] <= "9")
    ) {
      const startLine = line;
      const startCol = column;
      let num = ch;
      advance();
      while (index < len && /[A-Za-z0-9_.]/.test(input[index])) {
        num += input[index];
        advance();
      }
      tokens.push({ kind: "number", value: num, line: startLine, column: startCol });
      continue;
    }

    if (/[A-Za-z_]/.test(ch)) {
      const startLine = line;
      const startCol = column;
      let ident = ch;
      advance();
      while (index < len && /[A-Za-z0-9_]/.test(input[index])) {
        ident += input[index];
        advance();
      }
      tokens.push({ kind: "ident", value: ident, line: startLine, column: startCol });
      continue;
    }

    throw new ProtoParseError(`Unexpected character '${ch}'`, line, column);
  }

  return tokens;
}

class ProtoParser {
  private tokens: Token[];
  private pos = 0;

  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  private peek(offset = 0): Token | undefined {
    return this.tokens[this.pos + offset];
  }

  private next(): Token {
    const tok = this.tokens[this.pos];
    if (!tok) {
      const prev = this.tokens[this.tokens.length - 1];
      throw new ProtoParseError(
        "Unexpected end of .proto input",
        prev ? prev.line : 1,
        prev ? prev.column + 1 : 1,
      );
    }
    this.pos += 1;
    return tok;
  }

  private matchSymbol(sym: string): boolean {
    const tok = this.peek();
    if (tok && tok.kind === "symbol" && tok.value === sym) {
      this.pos += 1;
      return true;
    }
    return false;
  }

  private expectSymbol(sym: string): Token {
    const tok = this.peek();
    if (!tok) {
      const prev = this.tokens[this.tokens.length - 1];
      throw new ProtoParseError(
        `Expected '${sym}' before end of file`,
        prev ? prev.line : 1,
        prev ? prev.column + 1 : 1,
      );
    }
    if (tok.kind !== "symbol" || tok.value !== sym) {
      throw new ProtoParseError(`Expected '${sym}', found '${tok.value}'`, tok.line, tok.column);
    }
    this.pos += 1;
    return tok;
  }

  private expectIdent(label = "identifier"): Token {
    const tok = this.peek();
    if (!tok) {
      const prev = this.tokens[this.tokens.length - 1];
      throw new ProtoParseError(
        `Expected ${label} before end of file`,
        prev ? prev.line : 1,
        prev ? prev.column + 1 : 1,
      );
    }
    if (tok.kind !== "ident") {
      throw new ProtoParseError(`Expected ${label}, found '${tok.value}'`, tok.line, tok.column);
    }
    this.pos += 1;
    return tok;
  }

  private parseTypeRef(): string {
    let ref = "";
    if (this.matchSymbol(".")) {
      ref = ".";
    }
    ref += this.expectIdent("type name").value;
    while (this.matchSymbol(".")) {
      ref += `.${this.expectIdent("type segment").value}`;
    }
    return ref;
  }

  private skipBalancedBraces(): void {
    this.expectSymbol("{");
    let depth = 1;
    while (depth > 0) {
      const tok = this.next();
      if (tok.kind === "symbol" && tok.value === "{") depth += 1;
      else if (tok.kind === "symbol" && tok.value === "}") depth -= 1;
    }
  }

  private skipStatement(): void {
    while (true) {
      const tok = this.peek();
      if (!tok) {
        const prev = this.tokens[this.tokens.length - 1];
        throw new ProtoParseError(
          "Expected ';' before end of file",
          prev ? prev.line : 1,
          prev ? prev.column + 1 : 1,
        );
      }
      if (tok.kind === "symbol" && tok.value === "{") {
        this.skipBalancedBraces();
        this.matchSymbol(";");
        return;
      }
      this.pos += 1;
      if (tok.kind === "symbol" && tok.value === ";") {
        return;
      }
    }
  }

  private parseFieldOptions(): { jsonName?: string } {
    const result: { jsonName?: string } = {};
    if (!this.matchSymbol("[")) return result;

    while (true) {
      if (this.matchSymbol("]")) break;
      const keyParts: string[] = [];
      if (this.matchSymbol("(")) {
        keyParts.push("(");
        while (!this.matchSymbol(")")) {
          keyParts.push(this.next().value);
        }
        keyParts.push(")");
        while (this.matchSymbol(".")) {
          keyParts.push(`.${this.expectIdent("option name").value}`);
        }
      } else {
        keyParts.push(this.expectIdent("option name").value);
        while (this.matchSymbol(".")) {
          keyParts.push(`.${this.expectIdent("option name").value}`);
        }
      }

      const key = keyParts.join("");
      this.expectSymbol("=");
      const valTok = this.peek();
      if (!valTok) {
        const prev = this.tokens[this.tokens.length - 1];
        throw new ProtoParseError(
          "Expected option value",
          prev ? prev.line : 1,
          prev ? prev.column : 1,
        );
      }

      if (valTok.kind === "symbol" && valTok.value === "{") {
        this.skipBalancedBraces();
      } else {
        const consumed = this.next();
        if (key === "json_name" && consumed.kind === "string") {
          result.jsonName = consumed.value;
        }
      }

      if (this.matchSymbol(",")) continue;
      this.expectSymbol("]");
      break;
    }

    return result;
  }

  private parseEnum(scopePrefix: string): ProtoEnum {
    const nameTok = this.expectIdent("enum name");
    const qualifiedName = scopePrefix ? `${scopePrefix}.${nameTok.value}` : nameTok.value;
    this.expectSymbol("{");

    const values: { name: string; number: number }[] = [];
    while (true) {
      const tok = this.peek();
      if (!tok) {
        throw new ProtoParseError(
          `Unterminated enum '${nameTok.value}'`,
          nameTok.line,
          nameTok.column,
        );
      }
      if (this.matchSymbol("}")) break;
      if (this.matchSymbol(";")) continue;

      if (tok.kind === "ident" && (tok.value === "option" || tok.value === "reserved")) {
        this.skipStatement();
        continue;
      }

      const valName = this.expectIdent("enum value name").value;
      this.expectSymbol("=");
      const numTok = this.next();
      if (numTok.kind !== "number") {
        throw new ProtoParseError(
          `Expected enum integer value, found '${numTok.value}'`,
          numTok.line,
          numTok.column,
        );
      }
      const parsedNum = Number.parseInt(numTok.value, 10);
      if (Number.isNaN(parsedNum)) {
        throw new ProtoParseError(
          `Invalid enum integer '${numTok.value}'`,
          numTok.line,
          numTok.column,
        );
      }
      this.parseFieldOptions();
      this.expectSymbol(";");
      values.push({ name: valName, number: parsedNum });
    }

    return { name: nameTok.value, qualifiedName, values };
  }

  private parseField(label: ProtoField["label"], oneofGroup?: string): ProtoField {
    const first = this.peek();
    if (!first) {
      const prev = this.tokens[this.tokens.length - 1];
      throw new ProtoParseError(
        "Unexpected end of message field",
        prev ? prev.line : 1,
        prev ? prev.column : 1,
      );
    }

    if (first.kind === "ident" && first.value === "map") {
      if (oneofGroup) {
        throw new ProtoParseError(
          "Map fields are not allowed inside oneof",
          first.line,
          first.column,
        );
      }
      this.pos += 1;
      this.expectSymbol("<");
      const keyType = this.parseTypeRef();
      this.expectSymbol(",");
      const valueType = this.parseTypeRef();
      this.expectSymbol(">");
      const fieldName = this.expectIdent("map field name").value;
      this.expectSymbol("=");
      const numTok = this.next();
      if (numTok.kind !== "number") {
        throw new ProtoParseError(
          `Expected field number, found '${numTok.value}'`,
          numTok.line,
          numTok.column,
        );
      }
      const opts = this.parseFieldOptions();
      this.expectSymbol(";");
      return {
        name: fieldName,
        typeName: `map<${keyType}, ${valueType}>`,
        label: "none",
        number: Number.parseInt(numTok.value, 10),
        jsonName: opts.jsonName,
        isMap: true,
        mapKeyType: keyType,
        mapValueType: valueType,
      };
    }

    const typeName = this.parseTypeRef();
    const fieldName = this.expectIdent("field name").value;
    this.expectSymbol("=");
    const numTok = this.next();
    if (numTok.kind !== "number") {
      throw new ProtoParseError(
        `Expected field number, found '${numTok.value}'`,
        numTok.line,
        numTok.column,
      );
    }
    const fieldNum = Number.parseInt(numTok.value, 10);
    if (Number.isNaN(fieldNum) || fieldNum <= 0) {
      throw new ProtoParseError(
        `Field number must be a positive integer, found '${numTok.value}'`,
        numTok.line,
        numTok.column,
      );
    }
    const opts = this.parseFieldOptions();
    this.expectSymbol(";");

    return {
      name: fieldName,
      typeName,
      label,
      number: fieldNum,
      jsonName: opts.jsonName,
      isMap: false,
      oneofGroup,
    };
  }

  private parseMessage(scopePrefix: string): ProtoMessage {
    const nameTok = this.expectIdent("message name");
    const qualifiedName = scopePrefix ? `${scopePrefix}.${nameTok.value}` : nameTok.value;
    this.expectSymbol("{");

    const msg: ProtoMessage = {
      name: nameTok.value,
      qualifiedName,
      scopePrefix,
      fields: [],
      oneofs: [],
      nestedMessages: [],
      nestedEnums: [],
    };

    while (true) {
      const tok = this.peek();
      if (!tok) {
        throw new ProtoParseError(
          `Unterminated message '${nameTok.value}'`,
          nameTok.line,
          nameTok.column,
        );
      }
      if (this.matchSymbol("}")) break;
      if (this.matchSymbol(";")) continue;

      if (tok.kind === "ident") {
        if (tok.value === "message") {
          this.pos += 1;
          msg.nestedMessages.push(this.parseMessage(qualifiedName));
          continue;
        }
        if (tok.value === "enum") {
          this.pos += 1;
          msg.nestedEnums.push(this.parseEnum(qualifiedName));
          continue;
        }
        if (tok.value === "oneof") {
          this.pos += 1;
          const oneofName = this.expectIdent("oneof name").value;
          msg.oneofs.push(oneofName);
          this.expectSymbol("{");
          while (!this.matchSymbol("}")) {
            const inner = this.peek();
            if (!inner) {
              throw new ProtoParseError(`Unterminated oneof '${oneofName}'`, tok.line, tok.column);
            }
            if (this.matchSymbol(";")) continue;
            if (inner.kind === "ident" && inner.value === "option") {
              this.skipStatement();
              continue;
            }
            msg.fields.push(this.parseField("none", oneofName));
          }
          continue;
        }
        if (tok.value === "option" || tok.value === "reserved" || tok.value === "extensions") {
          this.skipStatement();
          continue;
        }
        if (tok.value === "extend") {
          this.pos += 1;
          this.parseTypeRef();
          this.skipBalancedBraces();
          continue;
        }
        if (tok.value === "optional" || tok.value === "repeated" || tok.value === "required") {
          this.pos += 1;
          msg.fields.push(this.parseField(tok.value));
          continue;
        }
      }

      msg.fields.push(this.parseField("none"));
    }

    return msg;
  }

  private parseService(): ProtoService {
    const nameTok = this.expectIdent("service name");
    this.expectSymbol("{");
    const rpcs: ProtoRpc[] = [];

    while (true) {
      const tok = this.peek();
      if (!tok) {
        throw new ProtoParseError(
          `Unterminated service '${nameTok.value}'`,
          nameTok.line,
          nameTok.column,
        );
      }
      if (this.matchSymbol("}")) break;
      if (this.matchSymbol(";")) continue;

      if (tok.kind === "ident" && tok.value === "option") {
        this.skipStatement();
        continue;
      }

      if (tok.kind === "ident" && tok.value === "rpc") {
        this.pos += 1;
        const rpcName = this.expectIdent("rpc method name").value;
        this.expectSymbol("(");
        let clientStreaming = false;
        const reqPeek = this.peek();
        if (reqPeek && reqPeek.kind === "ident" && reqPeek.value === "stream") {
          clientStreaming = true;
          this.pos += 1;
        }
        const requestType = this.parseTypeRef();
        this.expectSymbol(")");

        const retTok = this.expectIdent("'returns'");
        if (retTok.value !== "returns") {
          throw new ProtoParseError(
            `Expected 'returns', found '${retTok.value}'`,
            retTok.line,
            retTok.column,
          );
        }

        this.expectSymbol("(");
        let serverStreaming = false;
        const respPeek = this.peek();
        if (respPeek && respPeek.kind === "ident" && respPeek.value === "stream") {
          serverStreaming = true;
          this.pos += 1;
        }
        const responseType = this.parseTypeRef();
        this.expectSymbol(")");

        const nextTok = this.peek();
        if (nextTok && nextTok.kind === "symbol" && nextTok.value === "{") {
          this.skipBalancedBraces();
          this.matchSymbol(";");
        } else {
          this.expectSymbol(";");
        }

        rpcs.push({
          name: rpcName,
          requestType,
          responseType,
          clientStreaming,
          serverStreaming,
        });
        continue;
      }

      throw new ProtoParseError(
        `Unexpected token '${tok.value}' in service '${nameTok.value}'`,
        tok.line,
        tok.column,
      );
    }

    return { name: nameTok.value, rpcs };
  }

  parse(): ParsedProto {
    let syntax = "proto3";
    let packageName = "";
    const imports: string[] = [];
    const messages = new Map<string, ProtoMessage>();
    const orderedMessageNames: string[] = [];
    const enums = new Map<string, ProtoEnum>();
    const services: ProtoService[] = [];

    const registerMessage = (msg: ProtoMessage) => {
      messages.set(msg.qualifiedName, msg);
      orderedMessageNames.push(msg.qualifiedName);
      for (const nestedEnum of msg.nestedEnums) {
        enums.set(nestedEnum.qualifiedName, nestedEnum);
      }
      for (const nestedMsg of msg.nestedMessages) {
        registerMessage(nestedMsg);
      }
    };

    while (this.pos < this.tokens.length) {
      const tok = this.peek();
      if (!tok) break;
      if (this.matchSymbol(";")) continue;

      if (tok.kind !== "ident") {
        throw new ProtoParseError(`Unexpected token '${tok.value}'`, tok.line, tok.column);
      }

      if (tok.value === "syntax" || tok.value === "edition") {
        this.pos += 1;
        this.expectSymbol("=");
        const val = this.next();
        if (val.kind !== "string") {
          throw new ProtoParseError(
            `Expected quoted string after '${tok.value} ='`,
            val.line,
            val.column,
          );
        }
        syntax = val.value;
        this.expectSymbol(";");
        continue;
      }

      if (tok.value === "package") {
        this.pos += 1;
        packageName = this.parseTypeRef();
        this.expectSymbol(";");
        continue;
      }

      if (tok.value === "import") {
        this.pos += 1;
        const maybeModifier = this.peek();
        if (
          maybeModifier &&
          maybeModifier.kind === "ident" &&
          (maybeModifier.value === "public" || maybeModifier.value === "weak")
        ) {
          this.pos += 1;
        }
        const pathTok = this.next();
        if (pathTok.kind !== "string") {
          throw new ProtoParseError("Expected quoted import path", pathTok.line, pathTok.column);
        }
        imports.push(pathTok.value);
        this.expectSymbol(";");
        continue;
      }

      if (tok.value === "option") {
        this.skipStatement();
        continue;
      }

      if (tok.value === "message") {
        this.pos += 1;
        registerMessage(this.parseMessage(""));
        continue;
      }

      if (tok.value === "enum") {
        this.pos += 1;
        const parsedEnum = this.parseEnum("");
        enums.set(parsedEnum.qualifiedName, parsedEnum);
        continue;
      }

      if (tok.value === "service") {
        this.pos += 1;
        services.push(this.parseService());
        continue;
      }

      if (tok.value === "extend") {
        this.pos += 1;
        this.parseTypeRef();
        this.skipBalancedBraces();
        continue;
      }

      throw new ProtoParseError(
        `Unexpected top-level keyword '${tok.value}'`,
        tok.line,
        tok.column,
      );
    }

    return {
      syntax,
      packageName,
      imports,
      messages,
      orderedMessageNames,
      enums,
      services,
    };
  }
}

function toCamelCase(name: string): string {
  return name.replace(/_([a-zA-Z0-9])/g, (_, ch: string) => ch.toUpperCase());
}

function stripLeadingDot(typeName: string): string {
  return typeName.startsWith(".") ? typeName.slice(1) : typeName;
}

function resolveTypeName(
  parsed: ParsedProto,
  rawType: string,
  currentScope: string,
): { kind: "scalar" | "wkt" | "message" | "enum" | "unresolved"; resolvedName: string } {
  const clean = stripLeadingDot(rawType);
  if (SCALAR_TYPES.has(clean)) {
    return { kind: "scalar", resolvedName: clean };
  }
  if (clean.startsWith("google.protobuf.")) {
    return { kind: "wkt", resolvedName: clean };
  }

  const candidates: string[] = [];
  if (!rawType.startsWith(".") && currentScope) {
    const parts = currentScope.split(".");
    for (let i = parts.length; i >= 1; i--) {
      candidates.push(`${parts.slice(0, i).join(".")}.${clean}`);
    }
  }
  if (parsed.packageName && clean.startsWith(`${parsed.packageName}.`)) {
    candidates.push(clean.slice(parsed.packageName.length + 1));
  }
  candidates.push(clean);

  for (const candidate of candidates) {
    if (parsed.messages.has(candidate)) {
      return { kind: "message", resolvedName: candidate };
    }
    if (parsed.enums.has(candidate)) {
      return { kind: "enum", resolvedName: candidate };
    }
  }

  return { kind: "unresolved", resolvedName: clean };
}

function realisticStringValue(fieldName: string, itemIndex = 0): string {
  const lower = fieldName.toLowerCase();
  const suffix = itemIndex > 0 ? `_${itemIndex + 1}` : "";
  if (lower.includes("email"))
    return itemIndex > 0 ? `dev+${itemIndex + 1}@example.com` : "dev@example.com";
  if (lower.includes("url") || lower.includes("uri") || lower.includes("endpoint")) {
    return `https://api.example.com/v1/resource${suffix}`;
  }
  if (lower === "sku" || lower.endsWith("_sku")) return `SKU-${1042 + itemIndex}`;
  if (lower.includes("currency")) return "USD";
  if (lower.includes("country")) return "US";
  if (lower.includes("locale") || lower.includes("lang")) return "en-US";
  if (lower.includes("phone")) return "+1-555-0142";
  if (lower.includes("token") || lower.includes("cursor")) return `tok_sample_${100 + itemIndex}`;
  if (lower.includes("uuid")) return "550e8400-e29b-41d4-a716-446655440000";
  if (lower === "id" || lower.endsWith("_id") || lower.includes("code")) {
    return `${lower.replace(/[^a-z0-9]/g, "_").slice(0, 8) || "item"}_${1001 + itemIndex}`;
  }
  if (lower.includes("name") || lower.includes("title")) {
    return itemIndex > 0 ? `Sample Name ${itemIndex + 1}` : "Sample Name";
  }
  return itemIndex > 0 ? `sample_${fieldName}_${itemIndex + 1}` : `sample_${fieldName}`;
}

function generateScalarSample(
  scalarType: string,
  fieldName: string,
  options: ProtoToJsonOptions,
  itemIndex = 0,
): string | number | boolean {
  const minimal = options.valueStyle === "minimal";

  if (scalarType === "bool") {
    return !minimal;
  }

  if (scalarType === "string") {
    return minimal ? "" : realisticStringValue(fieldName, itemIndex);
  }

  if (scalarType === "bytes") {
    return minimal ? "" : "SGVsbG8gcHJvdG8=";
  }

  if (INT64_TYPES.has(scalarType)) {
    const rawNum = minimal
      ? "0"
      : fieldName.toLowerCase().includes("unit") || fieldName.toLowerCase().includes("amount")
        ? String(149 + itemIndex * 10)
        : String(9007199254740993n + BigInt(itemIndex));
    if (options.int64AsString) return rawNum;
    const asNumber = Number(rawNum);
    return Number.isSafeInteger(asNumber) ? asNumber : Number.MAX_SAFE_INTEGER;
  }

  if (scalarType === "float" || scalarType === "double") {
    if (minimal) return 0;
    const lower = fieldName.toLowerCase();
    if (lower.includes("rate") || lower.includes("score")) return 0.95;
    return 42.5 + itemIndex;
  }

  if (minimal) return 0;
  const lower = fieldName.toLowerCase();
  if (lower.includes("nano")) return 500000000;
  if (lower.includes("quantity") || lower.includes("count") || lower.includes("limit")) {
    return 2 + itemIndex;
  }
  return 42 + itemIndex;
}

function generateWellKnownSample(
  wktName: string,
  options: ProtoToJsonOptions,
  warnings: Set<string>,
): unknown {
  const minimal = options.valueStyle === "minimal";
  switch (wktName) {
    case "google.protobuf.Timestamp":
      return "2026-12-12T10:30:00Z";
    case "google.protobuf.Duration":
      return minimal ? "0s" : "3.500s";
    case "google.protobuf.Empty":
      return {};
    case "google.protobuf.Struct":
      return minimal ? {} : { environment: "staging", retries: 2 };
    case "google.protobuf.Value":
      return minimal ? null : "sample-value";
    case "google.protobuf.ListValue":
      return minimal ? [] : ["item-1", "item-2"];
    case "google.protobuf.NullValue":
      return null;
    case "google.protobuf.Any":
      return {
        "@type": "type.googleapis.com/acme.v1.SamplePayload",
        id: "any_1001",
      };
    case "google.protobuf.FieldMask":
      return options.fieldNaming === "camelCase" ? "status,updatedAt" : "status,updated_at";
    case "google.protobuf.BoolValue":
      return !minimal;
    case "google.protobuf.StringValue":
      return minimal ? "" : "wrapped-string";
    case "google.protobuf.BytesValue":
      return minimal ? "" : "SGVsbG8=";
    case "google.protobuf.Int32Value":
    case "google.protobuf.UInt32Value":
      return minimal ? 0 : 42;
    case "google.protobuf.Int64Value":
    case "google.protobuf.UInt64Value": {
      const val = minimal ? "0" : "9007199254740993";
      return options.int64AsString ? val : Number(val);
    }
    case "google.protobuf.FloatValue":
    case "google.protobuf.DoubleValue":
      return minimal ? 0 : 42.5;
    default:
      warnings.add(`Unknown well-known type '${wktName}' emitted as empty object.`);
      return {};
  }
}

function formatMapKeySample(keyType: string, itemIndex: number): string {
  if (keyType === "bool") return itemIndex === 0 ? "true" : "false";
  if (
    keyType === "int32" ||
    keyType === "sint32" ||
    keyType === "sfixed32" ||
    keyType === "uint32" ||
    keyType === "fixed32"
  ) {
    return String(itemIndex + 1);
  }
  if (INT64_TYPES.has(keyType)) {
    return String(1001 + itemIndex);
  }
  return itemIndex === 0 ? "env" : `key_${itemIndex + 1}`;
}

export function generateProtoSampleJson(
  rawProto: string,
  partialOptions: Partial<ProtoToJsonOptions> = {},
): ProtoToJsonResult {
  const options: ProtoToJsonOptions = {
    ...DEFAULT_OPTIONS,
    ...partialOptions,
    maxDepth: Math.min(8, Math.max(1, partialOptions.maxDepth ?? DEFAULT_OPTIONS.maxDepth)),
  };

  if (!rawProto.trim()) {
    return {
      ok: false,
      error: "Paste a .proto schema or click Load Example to generate a sample JSON payload.",
    };
  }

  let parsed: ParsedProto;
  try {
    const tokens = tokenizeProto(rawProto);
    if (tokens.length === 0) {
      return {
        ok: false,
        error: "Input contains only comments or whitespace; add at least one message definition.",
        line: 1,
        column: 1,
      };
    }
    parsed = new ProtoParser(tokens).parse();
  } catch (err) {
    if (err instanceof ProtoParseError) {
      return {
        ok: false,
        error: err.message,
        line: err.line,
        column: err.column,
      };
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Failed to parse .proto schema.",
    };
  }

  if (parsed.orderedMessageNames.length === 0) {
    return {
      ok: false,
      error: "No message definitions found in this .proto schema.",
      line: 1,
      column: 1,
    };
  }

  const availableRpcs: ProtoRpcSummary[] = [];
  for (const svc of parsed.services) {
    for (const rpc of svc.rpcs) {
      const qualifiedSvc = parsed.packageName ? `${parsed.packageName}.${svc.name}` : svc.name;
      availableRpcs.push({
        id: `${svc.name}.${rpc.name}`,
        label: `${svc.name}.${rpc.name}(${stripLeadingDot(rpc.requestType)})`,
        serviceName: svc.name,
        rpcName: rpc.name,
        requestType: stripLeadingDot(rpc.requestType),
        responseType: stripLeadingDot(rpc.responseType),
        fullMethod: `${qualifiedSvc}/${rpc.name}`,
        clientStreaming: rpc.clientStreaming,
        serverStreaming: rpc.serverStreaming,
      });
    }
  }

  const warnings = new Set<string>();
  let selectedMessage = "";
  let activeRpc: ProtoRpcSummary | undefined;

  if (options.targetRpc) {
    activeRpc = availableRpcs.find((r) => r.id === options.targetRpc);
    if (activeRpc) {
      const resolved = resolveTypeName(parsed, activeRpc.requestType, "");
      if (resolved.kind === "message") {
        selectedMessage = resolved.resolvedName;
      }
    }
  }

  if (!selectedMessage && options.targetMessage) {
    const resolved = resolveTypeName(parsed, options.targetMessage, "");
    if (resolved.kind === "message") {
      selectedMessage = resolved.resolvedName;
    } else {
      warnings.add(
        `Target message '${options.targetMessage}' was not found; defaulted to '${parsed.orderedMessageNames[0]}'.`,
      );
    }
  }

  if (!selectedMessage) {
    if (availableRpcs.length > 0) {
      const firstRpc = availableRpcs[0];
      const resolved = resolveTypeName(parsed, firstRpc.requestType, "");
      if (resolved.kind === "message") {
        selectedMessage = resolved.resolvedName;
        activeRpc = firstRpc;
      }
    }
    if (!selectedMessage) {
      selectedMessage = parsed.orderedMessageNames[0];
    }
  }

  if (!activeRpc) {
    activeRpc = availableRpcs.find((r) => {
      const resolved = resolveTypeName(parsed, r.requestType, "");
      return resolved.kind === "message" && resolved.resolvedName === selectedMessage;
    });
  }

  let totalFieldsRendered = 0;

  const buildEnumSample = (enumDef: ProtoEnum): string | number => {
    if (enumDef.values.length === 0) {
      return options.enumsAsStrings ? "UNSPECIFIED" : 0;
    }
    const chosen =
      options.valueStyle === "minimal"
        ? enumDef.values[0]
        : (enumDef.values.find((v) => v.number !== 0) ?? enumDef.values[0]);
    return options.enumsAsStrings ? chosen.name : chosen.number;
  };

  const buildFieldValue = (
    rawType: string,
    fieldName: string,
    currentScope: string,
    depth: number,
    lineage: Set<string>,
    itemIndex: number,
  ): unknown => {
    const resolved = resolveTypeName(parsed, rawType, currentScope);
    if (resolved.kind === "scalar") {
      return generateScalarSample(resolved.resolvedName, fieldName, options, itemIndex);
    }
    if (resolved.kind === "wkt") {
      return generateWellKnownSample(resolved.resolvedName, options, warnings);
    }
    if (resolved.kind === "enum") {
      const enumDef = parsed.enums.get(resolved.resolvedName);
      return enumDef ? buildEnumSample(enumDef) : 0;
    }
    if (resolved.kind === "message") {
      if (depth >= options.maxDepth || lineage.has(resolved.resolvedName)) {
        warnings.add(
          `Stopped recursive expansion of '${resolved.resolvedName}' at depth ${depth}.`,
        );
        return {};
      }
      const nextMsg = parsed.messages.get(resolved.resolvedName);
      return nextMsg ? buildMessageObject(nextMsg, depth + 1, lineage) : {};
    }

    warnings.add(
      `Imported or external type '${resolved.resolvedName}' is not defined inline; emitted {}.`,
    );
    return {};
  };

  const buildMessageObject = (
    msg: ProtoMessage,
    depth: number,
    lineage: Set<string>,
  ): Record<string, unknown> => {
    const nextLineage = new Set(lineage);
    nextLineage.add(msg.qualifiedName);

    const out: Record<string, unknown> = {};
    const seenOneofs = new Set<string>();

    for (const field of msg.fields) {
      if (field.oneofGroup) {
        const alreadySeen = seenOneofs.has(field.oneofGroup);
        if (options.oneofMode === "first" && alreadySeen) {
          continue;
        }
        if (options.oneofMode === "all" && alreadySeen) {
          warnings.add(
            `oneof '${field.oneofGroup}' includes multiple branches; Protobuf rejects payloads with more than one active oneof field.`,
          );
        }
        seenOneofs.add(field.oneofGroup);
      }

      const outputKey =
        options.fieldNaming === "camelCase"
          ? field.jsonName || toCamelCase(field.name)
          : field.name;

      totalFieldsRendered += 1;

      if (field.isMap && field.mapKeyType && field.mapValueType) {
        const mapObj: Record<string, unknown> = {};
        const count = options.valueStyle === "minimal" ? 0 : options.repeatedCount;
        for (let i = 0; i < count; i++) {
          const mapKey = formatMapKeySample(field.mapKeyType, i);
          mapObj[mapKey] = buildFieldValue(
            field.mapValueType,
            `${field.name}_value`,
            msg.qualifiedName,
            depth,
            nextLineage,
            i,
          );
        }
        out[outputKey] = mapObj;
        continue;
      }

      if (field.label === "repeated") {
        const list: unknown[] = [];
        const count = options.repeatedCount;
        for (let i = 0; i < count; i++) {
          const itemResolved = resolveTypeName(parsed, field.typeName, msg.qualifiedName);
          if (
            itemResolved.kind === "message" &&
            (depth >= options.maxDepth || nextLineage.has(itemResolved.resolvedName))
          ) {
            warnings.add(
              `Stopped recursive expansion of '${itemResolved.resolvedName}' at depth ${depth}.`,
            );
            break;
          }
          list.push(
            buildFieldValue(field.typeName, field.name, msg.qualifiedName, depth, nextLineage, i),
          );
        }
        out[outputKey] = list;
        continue;
      }

      out[outputKey] = buildFieldValue(
        field.typeName,
        field.name,
        msg.qualifiedName,
        depth,
        nextLineage,
        0,
      );
    }

    return out;
  };

  const rootMessage = parsed.messages.get(selectedMessage);
  if (!rootMessage) {
    return {
      ok: false,
      error: `Unable to resolve message '${selectedMessage}'.`,
    };
  }

  const sampleObject = buildMessageObject(rootMessage, 0, new Set());
  const json =
    options.indent === 0
      ? JSON.stringify(sampleObject)
      : JSON.stringify(sampleObject, null, options.indent);

  const compactPayload = JSON.stringify(sampleObject);
  const methodTarget = activeRpc
    ? activeRpc.fullMethod
    : `${parsed.packageName ? `${parsed.packageName}.` : ""}YourService/YourMethod`;
  // Escape single quotes so the copied command survives POSIX shells as-is.
  const shellPayload = compactPayload.replace(/'/g, `'\\''`);
  const grpcurlCommand = `grpcurl -plaintext -d '${shellPayload}' localhost:50051 ${methodTarget}`;

  return {
    ok: true,
    json,
    grpcurlCommand,
    selectedMessage,
    availableMessages: parsed.orderedMessageNames,
    availableRpcs,
    stats: {
      syntax: parsed.syntax,
      packageName: parsed.packageName || "(default)",
      messageCount: parsed.orderedMessageNames.length,
      enumCount: parsed.enums.size,
      serviceCount: parsed.services.length,
      fieldCount: totalFieldsRendered,
      outputBytes: new TextEncoder().encode(json).length,
      warnings: [...warnings],
    },
  };
}
