export const MAX_INPUT_BYTES = 5 * 1024 * 1024;
export const MAX_EXAMPLES = 50_000;
export const MAX_MESSAGES_PER_EXAMPLE = 200;
export const MAX_ISSUES = 50;

export type InputFormat = "auto" | "csv" | "json-array" | "jsonl";
export type OutputFormat = "openai-chat" | "vertex-gemini" | "openai-prompt-completion";
export type ChatRole = "system" | "user" | "assistant";
export type ResolvedInputFormat = Exclude<InputFormat, "auto">;

export interface ChatMessage {
  role: ChatRole;
  content: string;
}

export interface FinetuneOptions {
  inputFormat: InputFormat;
  outputFormat: OutputFormat;
  trimWhitespace: boolean;
  dropEmptyTurns: boolean;
  skipInvalid: boolean;
  dedupe: boolean;
}

export const DEFAULT_OPTIONS: FinetuneOptions = {
  inputFormat: "auto",
  outputFormat: "openai-chat",
  trimWhitespace: true,
  dropEmptyTurns: false,
  skipInvalid: false,
  dedupe: false,
};

export interface FinetuneIssue {
  severity: "error" | "warning";
  message: string;
  /** 1-based physical line in the input, when the format has reliable lines. */
  line?: number;
  /** 1-based column for JSON syntax errors. */
  column?: number;
  /** 1-based example number in the input. */
  record?: number;
}

export interface FinetuneStats {
  inputBytes: number;
  outputBytes: number;
  inputFormat: ResolvedInputFormat | null;
  inputExamples: number;
  outputExamples: number;
  skippedExamples: number;
  duplicateExamples: number;
  removedDuplicates: number;
  messages: number;
  systemMessages: number;
  userMessages: number;
  assistantMessages: number;
  characters: number;
  estimatedTokens: number;
}

export type FinetuneResult =
  | { ok: true; jsonl: string; stats: FinetuneStats; issues: FinetuneIssue[] }
  | { ok: false; error: string; issues: FinetuneIssue[]; stats: FinetuneStats };

export const SAMPLE_CSV = [
  "system,user,assistant",
  '"You are a concise assistant for a solar monitoring app.","My inverter reads 0 W at noon. What do I check first?","Check the DC isolator switch, the inverter breaker, and the Wi-Fi dongle LED. If the display still shows 0 W in full sun, send me the error code."',
  `"Return only a single shell command, with no explanation.","Find every .jsonl file over 10 MB under the current folder.","find . -type f -name '*.jsonl' -size +10M"`,
  `"Answer in the user's language.","Café Wi-Fi drops every evening. Any quick check?","Redémarrez le routeur, puis vérifiez le canal 2.4 GHz. Si le problème persiste, testez le canal 5 GHz."`,
  '"You are a strict dataset reviewer.","The export says ""row 4 missing response"". What does that mean?","It means line 4 has no assistant turn.' +
    "\n" +
    'Each line needs a user turn followed by an assistant turn."',
].join("\n");

const ROLE_ALIASES: Record<string, ChatRole> = {
  system: "system",
  developer: "system",
  sys: "system",
  systemprompt: "system",
  systemmessage: "system",
  user: "user",
  human: "user",
  assistant: "assistant",
  model: "assistant",
  ai: "assistant",
  bot: "assistant",
  gpt: "assistant",
};

const SYSTEM_COLUMN_KEYS = ["system", "systemprompt", "systemmessage", "sys"];
const USER_COLUMN_KEYS = ["user", "human", "prompt", "question", "query", "input"];
const ASSISTANT_COLUMN_KEYS = [
  "assistant",
  "model",
  "ai",
  "bot",
  "gpt",
  "completion",
  "response",
  "answer",
  "output",
];

const NUMBERED_COLUMN_RE = /^([a-z]+?)(\d+)$/;
const USER_NUMBERED_BASES = new Set(["user", "human", "prompt", "question", "query", "input"]);
const ASSISTANT_NUMBERED_BASES = new Set([
  "assistant",
  "model",
  "ai",
  "bot",
  "gpt",
  "completion",
  "response",
  "answer",
  "output",
]);

export function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function normalizeKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function scalarToString(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return "";
}

function pickString(fields: Map<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const value = fields.get(key);
    if (value === undefined || value === null) continue;
    const text = scalarToString(value);
    if (text.trim()) return text;
  }
  return "";
}

function hasAnyKey(fields: Map<string, unknown>, keys: string[]): boolean {
  return keys.some((key) => fields.has(key));
}

function firstNonEmpty(...values: string[]): string {
  for (const value of values) {
    if (value.trim()) return value;
  }
  return "";
}

interface ParseIssue {
  message: string;
  position?: number;
  column?: number;
}

function normalizeParseError(error: unknown): ParseIssue {
  const raw = error instanceof Error ? error.message : String(error);
  const lineColumn = raw.match(/\(line \d+ column (\d+)\)/i);
  if (lineColumn) {
    return {
      message: raw.replace(/\s*\(line \d+ column \d+\)\s*$/i, "").trim(),
      column: Number(lineColumn[1]),
    };
  }
  const position = raw.match(/\bposition (\d+)/i);
  if (position) {
    return {
      message: raw.replace(/\s*in JSON at position \d+.*$/i, "").trim(),
      position: Number(position[1]),
    };
  }
  return { message: raw };
}

function positionToLineColumn(text: string, position: number): { line: number; column: number } {
  let line = 1;
  let lastBreak = -1;
  const limit = Math.min(Math.max(position, 0), text.length);
  for (let i = 0; i < limit; i += 1) {
    if (text[i] === "\n") {
      line += 1;
      lastBreak = i;
    }
  }
  return { line, column: limit - lastBreak };
}

function contentToString(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) {
    const parts: string[] = [];
    for (const part of value) {
      if (typeof part === "string") {
        parts.push(part);
        continue;
      }
      if (isRecord(part) && typeof part.text === "string") {
        parts.push(part.text);
        continue;
      }
      return null;
    }
    return parts.length > 0 ? parts.join("\n") : null;
  }
  return null;
}

type NormalizedMessages = { ok: true; messages: ChatMessage[] } | { ok: false; error: string };

function normalizeMessages(raw: unknown): NormalizedMessages {
  if (!Array.isArray(raw)) {
    return { ok: false, error: "Conversation must be an array of { role, content } messages." };
  }
  if (raw.length === 0) {
    return { ok: false, error: "Conversation has no messages." };
  }
  if (raw.length > MAX_MESSAGES_PER_EXAMPLE) {
    return {
      ok: false,
      error: `Conversation has ${raw.length} messages, over the ${MAX_MESSAGES_PER_EXAMPLE}-message limit.`,
    };
  }
  const messages: ChatMessage[] = [];
  for (let index = 0; index < raw.length; index += 1) {
    const item = raw[index];
    if (!isRecord(item)) {
      return { ok: false, error: `Message ${index + 1} must be an object with role and content.` };
    }
    const roleRaw = item.role;
    if (typeof roleRaw !== "string") {
      return { ok: false, error: `Message ${index + 1} is missing a role.` };
    }
    const role = ROLE_ALIASES[normalizeKey(roleRaw)];
    if (!role) {
      return {
        ok: false,
        error: `Message ${index + 1} has unsupported role "${roleRaw}". Use system, user, or assistant.`,
      };
    }
    const content = contentToString(item.content ?? item.text);
    if (content === null) {
      return { ok: false, error: `Message ${index + 1} (${role}) needs string content.` };
    }
    messages.push({ role, content });
  }
  return { ok: true, messages };
}

function parseTranscript(text: string): NormalizedMessages {
  const lines = text.split(/\r\n|\r|\n/);
  const messages: ChatMessage[] = [];
  const labelRe = /^\s*(system|user|assistant|human|ai|model|bot|gpt)\s*:\s?(.*)$/i;
  let current: ChatMessage | null = null;
  let firstContentLine = 0;

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    const match = line.match(labelRe);
    if (match) {
      const roleKey = normalizeKey(match[1] ?? "");
      const role =
        roleKey === "system"
          ? "system"
          : roleKey === "user" || roleKey === "human"
            ? "user"
            : "assistant";
      if (messages.length === 0 && !current && firstContentLine > 0) break;
      current = { role, content: match[2] ?? "" };
      messages.push(current);
      continue;
    }
    if (!current) {
      if (line.trim()) firstContentLine = index + 1;
      continue;
    }
    current.content = current.content ? `${current.content}\n${line}` : line;
  }

  if (messages.length === 0) {
    if (firstContentLine > 0) {
      return {
        ok: false,
        error: `Transcript line ${firstContentLine} has text before any role label. Start each turn with System:, User:, or Assistant:.`,
      };
    }
    return {
      ok: false,
      error: "Transcript has no role labels. Start each turn with System:, User:, or Assistant:.",
    };
  }
  return { ok: true, messages };
}

function vertexSystemText(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return contentToString(value) ?? "";
  if (isRecord(value)) {
    if (typeof value.text === "string") return value.text;
    if (value.parts !== undefined) return contentToString(value.parts) ?? "";
  }
  return "";
}

function vertexRecordToMessages(fields: Map<string, unknown>): NormalizedMessages {
  const contents = fields.get("contents");
  if (!Array.isArray(contents)) {
    return { ok: false, error: "The contents field must be an array of user and model turns." };
  }
  const raw: Array<{ role: ChatRole; content: string }> = [];
  const systemText = vertexSystemText(fields.get("systeminstruction"));
  if (systemText.trim()) raw.push({ role: "system", content: systemText });
  for (let index = 0; index < contents.length; index += 1) {
    const turn = contents[index];
    if (!isRecord(turn)) {
      return { ok: false, error: `contents[${index}] must be an object with role and parts.` };
    }
    const rawRole = typeof turn.role === "string" ? normalizeKey(turn.role) : "user";
    const role: ChatRole | null =
      rawRole === "model" || rawRole === "assistant" || rawRole === "ai"
        ? "assistant"
        : rawRole === "system" || rawRole === "developer"
          ? "system"
          : rawRole === "user" || rawRole === "human"
            ? "user"
            : null;
    if (!role) {
      return { ok: false, error: `contents[${index}] has unsupported role. Use user or model.` };
    }
    const text = contentToString(turn.parts);
    if (text === null) {
      return { ok: false, error: `contents[${index}] needs parts with text values.` };
    }
    raw.push({ role, content: text });
  }
  return normalizeMessages(raw);
}

function recordToMessages(record: Record<string, unknown>): NormalizedMessages {
  const fields = new Map<string, unknown>();
  for (const [key, value] of Object.entries(record)) {
    const normalized = normalizeKey(key);
    if (normalized && !fields.has(normalized)) fields.set(normalized, value);
  }

  const messagesValue = fields.get("messages");
  if (messagesValue !== undefined && messagesValue !== null && messagesValue !== "") {
    if (typeof messagesValue === "string") {
      if (messagesValue.trim()) {
        let parsed: unknown;
        try {
          parsed = JSON.parse(messagesValue);
        } catch (error) {
          return {
            ok: false,
            error: `The messages field is not valid JSON (${normalizeParseError(error).message}).`,
          };
        }
        return normalizeMessages(parsed);
      }
    } else {
      return normalizeMessages(messagesValue);
    }
  }

  const contentsValue = fields.get("contents");
  if (Array.isArray(contentsValue)) return vertexRecordToMessages(fields);

  const conversationValue = fields.get("conversation");
  if (conversationValue !== undefined && conversationValue !== null) {
    if (Array.isArray(conversationValue)) return normalizeMessages(conversationValue);
    const text = scalarToString(conversationValue);
    if (text.trim().startsWith("[")) {
      try {
        return normalizeMessages(JSON.parse(text));
      } catch (error) {
        return {
          ok: false,
          error: `The conversation field is not valid JSON (${normalizeParseError(error).message}).`,
        };
      }
    }
    if (text.trim()) return parseTranscript(text);
  }

  const transcriptText = pickString(fields, [
    "transcript",
    "chatlog",
    "dialog",
    "dialogue",
    "text",
  ]);
  if (transcriptText.trim()) return parseTranscript(transcriptText);

  const systemText = pickString(fields, SYSTEM_COLUMN_KEYS);
  const instruction = pickString(fields, ["instruction"]);
  const inputText = pickString(fields, ["input"]);

  const numbered: Array<{ turn: number; role: ChatRole; content: string }> = [];
  for (const [key, value] of fields.entries()) {
    const match = key.match(NUMBERED_COLUMN_RE);
    if (!match) continue;
    const base = match[1] ?? "";
    const turn = Number(match[2]);
    if (!Number.isInteger(turn) || turn <= 0) continue;
    let role: ChatRole | null = null;
    if (USER_NUMBERED_BASES.has(base)) role = "user";
    else if (ASSISTANT_NUMBERED_BASES.has(base)) role = "assistant";
    if (!role) continue;
    const content = scalarToString(value);
    if (!content.trim()) continue;
    numbered.push({ turn, role, content });
  }
  numbered.sort((left, right) => {
    if (left.turn !== right.turn) return left.turn - right.turn;
    if (left.role === right.role) return 0;
    return left.role === "user" ? -1 : 1;
  });

  let userText = "";
  let assistantText = "";
  let hasUserField = false;
  let hasAssistantField = false;
  if (instruction && numbered.length === 0) {
    userText = inputText ? `${instruction}\n\n${inputText}` : instruction;
    hasUserField = true;
    assistantText = pickString(fields, [
      "output",
      "completion",
      "response",
      "answer",
      "assistant",
      "model",
      "ai",
      "bot",
      "gpt",
    ]);
    hasAssistantField =
      hasAnyKey(fields, ["output", "completion", "response", "answer", "assistant"]) ||
      hasAssistantField;
  } else if (numbered.length === 0) {
    userText = firstNonEmpty(
      pickString(fields, ["user"]),
      pickString(fields, ["human"]),
      pickString(fields, ["prompt"]),
      pickString(fields, ["question"]),
      pickString(fields, ["query"]),
      inputText,
    );
    assistantText = pickString(fields, ASSISTANT_COLUMN_KEYS);
    hasUserField = hasAnyKey(fields, USER_COLUMN_KEYS);
    hasAssistantField = hasAnyKey(fields, ASSISTANT_COLUMN_KEYS);
  } else {
    hasUserField = true;
    hasAssistantField = true;
  }

  const messages: ChatMessage[] = [];
  if (systemText.trim()) messages.push({ role: "system", content: systemText });
  if (numbered.length > 0) {
    for (const turn of numbered) {
      messages.push({ role: turn.role, content: turn.content });
    }
  } else {
    if (userText.trim() || hasUserField) messages.push({ role: "user", content: userText });
    if (assistantText.trim() || hasAssistantField) {
      messages.push({ role: "assistant", content: assistantText });
    }
  }

  if (messages.length === 0) {
    return {
      ok: false,
      error:
        "No conversation content found. Use system/user/assistant, prompt/completion, instruction/output, messages, or transcript fields.",
    };
  }
  return { ok: true, messages };
}

function exampleToMessages(example: unknown): NormalizedMessages {
  if (Array.isArray(example)) return normalizeMessages(example);
  if (!isRecord(example)) {
    return { ok: false, error: "Each example must be an object or an array of messages." };
  }
  return recordToMessages(example);
}

function cleanMessages(messages: ChatMessage[], options: FinetuneOptions): NormalizedMessages {
  const cleaned: ChatMessage[] = [];
  for (const message of messages) {
    const content = options.trimWhitespace ? message.content.trim() : message.content;
    if (!content.trim()) {
      if (options.dropEmptyTurns) continue;
      return {
        ok: false,
        error: `The ${message.role} message has empty content. Fill it in or enable Drop empty turns.`,
      };
    }
    cleaned.push({ role: message.role, content });
  }
  if (cleaned.length === 0) {
    return { ok: false, error: "Conversation is empty after removing empty turns." };
  }
  if (cleaned.length > MAX_MESSAGES_PER_EXAMPLE) {
    return {
      ok: false,
      error: `Conversation has ${cleaned.length} messages, over the ${MAX_MESSAGES_PER_EXAMPLE}-message limit.`,
    };
  }
  return { ok: true, messages: cleaned };
}

type ValidationResult = { ok: true; warnings: string[] } | { ok: false; error: string };

function validateMessages(messages: ChatMessage[], output: OutputFormat): ValidationResult {
  const warnings: string[] = [];
  let userCount = 0;
  let assistantCount = 0;
  let seenNonSystem = false;
  let lastNonSystemRole: ChatRole | null = null;
  let consecutiveWarned = false;

  for (const message of messages) {
    if (message.role === "system") {
      if (seenNonSystem) {
        return {
          ok: false,
          error: "System messages must come before user and assistant messages.",
        };
      }
      continue;
    }
    if (!seenNonSystem) {
      if (message.role !== "user") {
        return { ok: false, error: "The first non-system message must be a user turn." };
      }
      seenNonSystem = true;
    } else if (message.role === lastNonSystemRole) {
      if (output === "vertex-gemini") {
        return {
          ok: false,
          error: `Vertex AI contents must alternate user and model roles; found consecutive ${message.role} turns.`,
        };
      }
      if (!consecutiveWarned) {
        consecutiveWarned = true;
        warnings.push(
          `Consecutive ${message.role} messages found. OpenAI accepts them, but some trainers expect alternating user and assistant turns.`,
        );
      }
    }
    lastNonSystemRole = message.role;
    if (message.role === "user") userCount += 1;
    else assistantCount += 1;
  }

  if (userCount === 0) {
    return { ok: false, error: "Conversation needs at least one user message." };
  }
  if (assistantCount === 0) {
    return { ok: false, error: "Conversation needs at least one assistant message." };
  }
  if (messages[messages.length - 1]?.role !== "assistant") {
    return {
      ok: false,
      error: "The last message must be an assistant turn because it is the training target.",
    };
  }
  if (output === "openai-prompt-completion" && (userCount !== 1 || assistantCount !== 1)) {
    return {
      ok: false,
      error:
        "Prompt-completion output supports exactly one user and one assistant turn. Switch to OpenAI chat or Vertex AI for multi-turn conversations.",
    };
  }
  return { ok: true, warnings };
}

function serializeExample(messages: ChatMessage[], output: OutputFormat): string {
  if (output === "vertex-gemini") {
    const systemTexts = messages
      .filter((message) => message.role === "system")
      .map((message) => message.content);
    const contents = messages
      .filter((message) => message.role !== "system")
      .map((message) => ({
        role: message.role === "assistant" ? "model" : "user",
        parts: [{ text: message.content }],
      }));
    const payload: Record<string, unknown> = {};
    if (systemTexts.length > 0) {
      payload.systemInstruction = { role: "system", parts: [{ text: systemTexts.join("\n\n") }] };
    }
    payload.contents = contents;
    return JSON.stringify(payload);
  }

  if (output === "openai-prompt-completion") {
    const systemText = messages
      .filter((message) => message.role === "system")
      .map((message) => message.content)
      .join("\n\n");
    const userText = messages.find((message) => message.role === "user")?.content ?? "";
    const assistantText = messages.find((message) => message.role === "assistant")?.content ?? "";
    const prompt = systemText ? `${systemText}\n\n${userText}` : userText;
    return JSON.stringify({ prompt, completion: assistantText });
  }

  return JSON.stringify({
    messages: messages.map((message) => ({ role: message.role, content: message.content })),
  });
}

function canonicalKey(messages: ChatMessage[]): string {
  return messages.map((message) => `${message.role}\u0000${message.content}`).join("\u0001");
}

function formatIssue(issue: FinetuneIssue): string {
  if (issue.line !== undefined) {
    const location =
      issue.column !== undefined ? `Line ${issue.line}, Col ${issue.column}` : `Line ${issue.line}`;
    return `${location}: ${issue.message}`;
  }
  if (issue.record !== undefined) return `Example ${issue.record}: ${issue.message}`;
  return issue.message;
}

function detectInputFormat(text: string): ResolvedInputFormat {
  const trimmed = text.trimStart();
  const first = trimmed[0];
  if (first === "[") return "json-array";
  if (first === "{") {
    try {
      JSON.parse(text.trim());
      return "json-array";
    } catch {
      return "jsonl";
    }
  }
  return "csv";
}

interface DelimitedRecord {
  fields: string[];
  line: number;
}

function firstLineOf(text: string): string {
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === "\n" || ch === "\r") return text.slice(0, i);
  }
  return text;
}

function detectDelimiter(line: string): string {
  const counts: Record<string, number> = { ",": 0, "\t": 0, ";": 0 };
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (!inQuotes && ch !== undefined && ch in counts) counts[ch] = (counts[ch] ?? 0) + 1;
  }
  let best = ",";
  let bestCount = 0;
  for (const key of [",", "\t", ";"]) {
    const count = counts[key] ?? 0;
    if (count > bestCount) {
      best = key;
      bestCount = count;
    }
  }
  return best;
}

function parseDelimited(text: string): {
  records: DelimitedRecord[];
  error?: string;
  line?: number;
} {
  const delimiter = detectDelimiter(firstLineOf(text));
  const records: DelimitedRecord[] = [];
  let fields: string[] = [];
  let field = "";
  let inQuotes = false;
  let quotedFieldStartLine = 1;
  let line = 1;
  let recordStartLine = 1;
  let index = 0;

  const pushRecord = () => {
    fields.push(field);
    field = "";
    if (!fields.every((value) => value.trim() === "")) {
      records.push({ fields, line: recordStartLine });
    }
    fields = [];
  };

  while (index < text.length) {
    const ch = text[index];
    if (inQuotes) {
      if (ch === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 2;
          continue;
        }
        inQuotes = false;
        index += 1;
        continue;
      }
      if (ch === "\r") {
        if (text[index + 1] === "\n") index += 1;
        field += "\n";
        line += 1;
        index += 1;
        continue;
      }
      if (ch === "\n") {
        field += "\n";
        line += 1;
        index += 1;
        continue;
      }
      field += ch ?? "";
      index += 1;
      continue;
    }
    if (ch === '"' && field === "") {
      inQuotes = true;
      quotedFieldStartLine = line;
      index += 1;
      continue;
    }
    if (ch === delimiter) {
      fields.push(field);
      field = "";
      index += 1;
      continue;
    }
    if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[index + 1] === "\n") index += 1;
      index += 1;
      pushRecord();
      line += 1;
      recordStartLine = line;
      continue;
    }
    field += ch ?? "";
    index += 1;
  }

  if (inQuotes) {
    return {
      records: [],
      error: `Unterminated quoted field that starts on line ${quotedFieldStartLine}. Add the closing double quote.`,
      line: quotedFieldStartLine,
    };
  }
  if (field.length > 0 || fields.length > 0) pushRecord();
  return { records };
}

interface RawExample {
  record: number;
  line?: number;
  column?: number;
  value?: unknown;
  error?: string;
}

interface ParsedInput {
  examples: RawExample[];
  error?: string;
  issues?: FinetuneIssue[];
}

function parseJsonArrayInput(text: string): ParsedInput {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    const normalized = normalizeParseError(error);
    if (normalized.position !== undefined) {
      const { line, column } = positionToLineColumn(text, normalized.position);
      return {
        examples: [],
        error: `Line ${line}, Col ${column}: Invalid JSON (${normalized.message}).`,
        issues: [
          { severity: "error", message: `Invalid JSON (${normalized.message}).`, line, column },
        ],
      };
    }
    return {
      examples: [],
      error: `Invalid JSON (${normalized.message}).`,
      issues: [{ severity: "error", message: `Invalid JSON (${normalized.message}).` }],
    };
  }

  let list: unknown[];
  if (Array.isArray(parsed)) list = parsed;
  else if (isRecord(parsed)) list = [parsed];
  else {
    return {
      examples: [],
      error: "JSON input must be an array of examples or a single example object.",
      issues: [
        {
          severity: "error",
          message: "JSON input must be an array of examples or a single example object.",
        },
      ],
    };
  }
  if (list.length === 0) {
    return {
      examples: [],
      error: "The JSON array is empty. Add at least one example.",
      issues: [
        { severity: "error", message: "The JSON array is empty. Add at least one example." },
      ],
    };
  }
  if (list.length > MAX_EXAMPLES) {
    const message = `This input has ${list.length.toLocaleString("en-US")} examples, over the ${MAX_EXAMPLES.toLocaleString("en-US")}-example limit. Split the dataset into smaller files.`;
    return { examples: [], error: message, issues: [{ severity: "error", message }] };
  }
  return {
    examples: list.map((value, index) => ({ record: index + 1, value })),
  };
}

function parseJsonlInput(text: string): ParsedInput {
  const lines = text.split(/\r\n|\r|\n/);
  if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  const examples: RawExample[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    let rawLine = lines[index] ?? "";
    if (rawLine.charCodeAt(0) === 0xfeff) rawLine = rawLine.slice(1);
    if (!rawLine.trim()) continue;
    if (examples.length >= MAX_EXAMPLES) {
      const message = `This input has more than ${MAX_EXAMPLES.toLocaleString("en-US")} examples. Split the dataset into smaller files.`;
      return { examples: [], error: message, issues: [{ severity: "error", message }] };
    }
    const record = examples.length + 1;
    try {
      const value = JSON.parse(rawLine);
      examples.push({ record, line: index + 1, value });
    } catch (error) {
      const normalized = normalizeParseError(error);
      const column =
        normalized.position !== undefined ? normalized.position + 1 : normalized.column;
      examples.push({
        record,
        line: index + 1,
        column,
        error: `Invalid JSON (${normalized.message}).`,
      });
    }
  }
  if (examples.length === 0) {
    const message = "No JSONL records found. Put one JSON object on each line.";
    return { examples: [], error: message, issues: [{ severity: "error", message }] };
  }
  return { examples };
}

function parseCsvInput(text: string): ParsedInput {
  const parsed = parseDelimited(text);
  if (parsed.error) {
    return {
      examples: [],
      error: parsed.line ? `Line ${parsed.line}: ${parsed.error}` : parsed.error,
      issues: [
        {
          severity: "error",
          message: parsed.error,
          ...(parsed.line !== undefined ? { line: parsed.line } : {}),
        },
      ],
    };
  }
  if (parsed.records.length === 0) {
    const message = "No CSV rows found. Add a header row and at least one conversation row.";
    return { examples: [], error: message, issues: [{ severity: "error", message }] };
  }

  const headerRecord = parsed.records[0] as DelimitedRecord;
  const header = headerRecord.fields.map((cell) => cell.trim());
  if (header.every((cell) => cell === "")) {
    const message =
      "The CSV header row is empty. Add column names such as system, user, assistant.";
    return {
      examples: [],
      error: `Line ${headerRecord.line}: ${message}`,
      issues: [{ severity: "error", message, line: headerRecord.line }],
    };
  }
  const seenKeys = new Map<string, string>();
  for (const cell of header) {
    const key = normalizeKey(cell);
    if (!key) continue;
    if (seenKeys.has(key)) {
      const message = `Duplicate CSV column "${cell}". Rename one column so each role maps to one field.`;
      return {
        examples: [],
        error: `Line ${headerRecord.line}: ${message}`,
        issues: [{ severity: "error", message, line: headerRecord.line }],
      };
    }
    seenKeys.set(key, cell);
  }

  const rows = parsed.records.slice(1);
  if (rows.length === 0) {
    const message = "The CSV has a header but no data rows.";
    return { examples: [], error: message, issues: [{ severity: "error", message }] };
  }
  if (rows.length > MAX_EXAMPLES) {
    const message = `This input has ${rows.length.toLocaleString("en-US")} rows, over the ${MAX_EXAMPLES.toLocaleString("en-US")}-example limit. Split the dataset into smaller files.`;
    return { examples: [], error: message, issues: [{ severity: "error", message }] };
  }

  const examples: RawExample[] = [];
  for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
    const row = rows[rowIndex] as DelimitedRecord;
    const record = rowIndex + 1;
    if (row.fields.length > header.length) {
      const extras = row.fields.slice(header.length);
      if (extras.some((cell) => cell.trim() !== "")) {
        examples.push({
          record,
          line: row.line,
          error: `Row has ${row.fields.length} columns but the header has ${header.length}. Quote fields that contain commas.`,
        });
        continue;
      }
    }
    const obj: Record<string, unknown> = {};
    for (let col = 0; col < header.length; col += 1) {
      const name = header[col] ?? "";
      if (!name) continue;
      obj[name] = row.fields[col] ?? "";
    }
    examples.push({ record, line: row.line, value: obj });
  }
  return { examples };
}

function emptyStats(inputBytes: number): FinetuneStats {
  return {
    inputBytes,
    outputBytes: 0,
    inputFormat: null,
    inputExamples: 0,
    outputExamples: 0,
    skippedExamples: 0,
    duplicateExamples: 0,
    removedDuplicates: 0,
    messages: 0,
    systemMessages: 0,
    userMessages: 0,
    assistantMessages: 0,
    characters: 0,
    estimatedTokens: 0,
  };
}

export function formatFinetuneJsonl(
  input: string,
  options: Partial<FinetuneOptions> = {},
): FinetuneResult {
  const settings: FinetuneOptions = { ...DEFAULT_OPTIONS, ...options };
  const inputBytes = byteLength(input);
  const stats = emptyStats(inputBytes);
  const issues: FinetuneIssue[] = [];

  const pushIssue = (issue: FinetuneIssue) => {
    if (issues.length < MAX_ISSUES) issues.push(issue);
  };
  const failWith = (issue: FinetuneIssue): FinetuneResult => {
    const all = [issue, ...issues.filter((item) => item !== issue)].slice(0, MAX_ISSUES);
    return { ok: false, error: formatIssue(issue), issues: all, stats };
  };

  if (!input.trim()) {
    const message =
      "Paste a CSV, JSON, or JSONL conversation dataset to format. Click Load Example to try a sample.";
    return {
      ok: false,
      error: message,
      issues: [{ severity: "error", message }],
      stats,
    };
  }
  if (inputBytes > MAX_INPUT_BYTES) {
    const message = `This input is ${(inputBytes / (1024 * 1024)).toFixed(1)} MB, over the 5 MB limit. Split the dataset into smaller files.`;
    return { ok: false, error: message, issues: [{ severity: "error", message }], stats };
  }

  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const resolvedFormat =
    settings.inputFormat === "auto" ? detectInputFormat(text) : settings.inputFormat;
  stats.inputFormat = resolvedFormat;

  const parsedInput =
    resolvedFormat === "json-array"
      ? parseJsonArrayInput(text)
      : resolvedFormat === "jsonl"
        ? parseJsonlInput(text)
        : parseCsvInput(text);

  if (parsedInput.error) {
    const first = parsedInput.issues?.[0] ?? {
      severity: "error" as const,
      message: parsedInput.error,
    };
    stats.inputExamples = parsedInput.examples.length;
    return {
      ok: false,
      error: parsedInput.error,
      issues: parsedInput.issues ?? [first],
      stats,
    };
  }

  const examples = parsedInput.examples;
  stats.inputExamples = examples.length;
  const outputLines: string[] = [];
  const seenExamples = new Map<string, number>();

  for (const raw of examples) {
    let issueBase: { record: number; line?: number; column?: number } = { record: raw.record };
    if (raw.line !== undefined) issueBase = { ...issueBase, line: raw.line };
    if (raw.column !== undefined) issueBase = { ...issueBase, column: raw.column };

    const failExample = (message: string): FinetuneResult | null => {
      const issue: FinetuneIssue = { severity: "error", message, ...issueBase };
      if (!settings.skipInvalid) return failWith(issue);
      stats.skippedExamples += 1;
      pushIssue(issue);
      return null;
    };

    if (raw.error) {
      const failed = failExample(raw.error);
      if (failed) return failed;
      continue;
    }

    const converted = exampleToMessages(raw.value);
    if (!converted.ok) {
      const failed = failExample(converted.error);
      if (failed) return failed;
      continue;
    }

    const cleaned = cleanMessages(converted.messages, settings);
    if (!cleaned.ok) {
      const failed = failExample(cleaned.error);
      if (failed) return failed;
      continue;
    }

    const validated = validateMessages(cleaned.messages, settings.outputFormat);
    if (!validated.ok) {
      const failed = failExample(validated.error);
      if (failed) return failed;
      continue;
    }
    for (const warning of validated.warnings) {
      pushIssue({ severity: "warning", message: warning, ...issueBase });
    }

    const key = canonicalKey(cleaned.messages);
    const firstRecord = seenExamples.get(key);
    if (firstRecord !== undefined) {
      stats.duplicateExamples += 1;
      if (settings.dedupe) {
        stats.removedDuplicates += 1;
        continue;
      }
      pushIssue({
        severity: "warning",
        message: `Duplicate of example ${firstRecord}. ${
          settings.dedupe ? "It was removed." : "Use Remove duplicates to drop it."
        }`,
        ...issueBase,
      });
    } else {
      seenExamples.set(key, raw.record);
    }

    outputLines.push(serializeExample(cleaned.messages, settings.outputFormat));
    stats.outputExamples += 1;
    for (const message of cleaned.messages) {
      stats.messages += 1;
      if (message.role === "system") stats.systemMessages += 1;
      else if (message.role === "user") stats.userMessages += 1;
      else stats.assistantMessages += 1;
      stats.characters += message.content.length;
    }
  }

  if (outputLines.length === 0) {
    const message =
      stats.skippedExamples > 0
        ? `No valid examples were produced. ${stats.skippedExamples} ${
            stats.skippedExamples === 1 ? "example was" : "examples were"
          } skipped because of errors.`
        : "No valid examples were produced.";
    return {
      ok: false,
      error: message,
      issues: issues.slice(0, MAX_ISSUES),
      stats,
    };
  }

  const jsonl = outputLines.join("\n");
  stats.outputBytes = byteLength(jsonl);
  stats.estimatedTokens = Math.ceil(stats.characters / 4);
  return { ok: true, jsonl, stats, issues: issues.slice(0, MAX_ISSUES) };
}
