/**
 * Pure keyboard shortcut auditing and snippet generation helpers.
 * No DOM, React, or network imports so the same code runs in Node tests,
 * the browser tab, a Web Worker, and the MCP adapter.
 */

export type PlatformOption = "mac" | "windows-linux" | "both";
export type ConcretePlatform = "mac" | "windows-linux";
export type FindingSeverity = "error" | "warning" | "info";
export type FindingKind =
  | "parse-error"
  | "duplicate-shortcut"
  | "modifier-conflict"
  | "modifier-redundant"
  | "layout-shift"
  | "layout-drift"
  | "layout-unreachable"
  | "layout-collision"
  | "wcag-2-1-4"
  | "ime-conflict"
  | "altgr-conflict"
  | "mac-option"
  | "browser-reserved";

export type LayoutId =
  | "qwerty-us"
  | "azerty-fr"
  | "qwertz-de"
  | "dvorak"
  | "cyrillic-ru"
  | "korean-2set";

export interface KeyCap {
  base: string;
  shifted: string;
}

export interface LayoutDefinition {
  id: LayoutId;
  label: string;
  short: string;
  note: string;
  caps: Record<string, KeyCap>;
}

type CapRows = Array<[string, string, string]>;

function buildCaps(rows: CapRows): Record<string, KeyCap> {
  const caps: Record<string, KeyCap> = {};
  for (const [code, base, shifted] of rows) {
    caps[code] = { base, shifted };
  }
  return caps;
}

const QWERTY_ROWS: CapRows = [
  ["Backquote", "`", "~"],
  ["Digit1", "1", "!"],
  ["Digit2", "2", "@"],
  ["Digit3", "3", "#"],
  ["Digit4", "4", "$"],
  ["Digit5", "5", "%"],
  ["Digit6", "6", "^"],
  ["Digit7", "7", "&"],
  ["Digit8", "8", "*"],
  ["Digit9", "9", "("],
  ["Digit0", "0", ")"],
  ["Minus", "-", "_"],
  ["Equal", "=", "+"],
  ["KeyQ", "q", "Q"],
  ["KeyW", "w", "W"],
  ["KeyE", "e", "E"],
  ["KeyR", "r", "R"],
  ["KeyT", "t", "T"],
  ["KeyY", "y", "Y"],
  ["KeyU", "u", "U"],
  ["KeyI", "i", "I"],
  ["KeyO", "o", "O"],
  ["KeyP", "p", "P"],
  ["BracketLeft", "[", "{"],
  ["BracketRight", "]", "}"],
  ["Backslash", "\\", "|"],
  ["KeyA", "a", "A"],
  ["KeyS", "s", "S"],
  ["KeyD", "d", "D"],
  ["KeyF", "f", "F"],
  ["KeyG", "g", "G"],
  ["KeyH", "h", "H"],
  ["KeyJ", "j", "J"],
  ["KeyK", "k", "K"],
  ["KeyL", "l", "L"],
  ["Semicolon", ";", ":"],
  ["Quote", "'", '"'],
  ["KeyZ", "z", "Z"],
  ["KeyX", "x", "X"],
  ["KeyC", "c", "C"],
  ["KeyV", "v", "V"],
  ["KeyB", "b", "B"],
  ["KeyN", "n", "N"],
  ["KeyM", "m", "M"],
  ["Comma", ",", "<"],
  ["Period", ".", ">"],
  ["Slash", "/", "?"],
];

const AZERTY_ROWS: CapRows = [
  ["Backquote", "²", "~"],
  ["Digit1", "&", "1"],
  ["Digit2", "é", "2"],
  ["Digit3", '"', "3"],
  ["Digit4", "'", "4"],
  ["Digit5", "(", "5"],
  ["Digit6", "-", "6"],
  ["Digit7", "è", "7"],
  ["Digit8", "_", "8"],
  ["Digit9", "ç", "9"],
  ["Digit0", "à", "0"],
  ["Minus", ")", "°"],
  ["Equal", "=", "+"],
  ["KeyQ", "a", "A"],
  ["KeyW", "z", "Z"],
  ["KeyE", "e", "E"],
  ["KeyR", "r", "R"],
  ["KeyT", "t", "T"],
  ["KeyY", "y", "Y"],
  ["KeyU", "u", "U"],
  ["KeyI", "i", "I"],
  ["KeyO", "o", "O"],
  ["KeyP", "p", "P"],
  ["BracketLeft", "^", "¨"],
  ["BracketRight", "$", "£"],
  ["Backslash", "*", "µ"],
  ["KeyA", "q", "Q"],
  ["KeyS", "s", "S"],
  ["KeyD", "d", "D"],
  ["KeyF", "f", "F"],
  ["KeyG", "g", "G"],
  ["KeyH", "h", "H"],
  ["KeyJ", "j", "J"],
  ["KeyK", "k", "K"],
  ["KeyL", "l", "L"],
  ["Semicolon", "m", "M"],
  ["Quote", "ù", "%"],
  ["KeyZ", "w", "W"],
  ["KeyX", "x", "X"],
  ["KeyC", "c", "C"],
  ["KeyV", "v", "V"],
  ["KeyB", "b", "B"],
  ["KeyN", "n", "N"],
  ["Comma", ",", "?"],
  ["Period", ";", "."],
  ["Slash", ":", "!"],
];

const QWERTZ_ROWS: CapRows = [
  ["Backquote", "^", "°"],
  ["Digit1", "1", "!"],
  ["Digit2", "2", '"'],
  ["Digit3", "3", "§"],
  ["Digit4", "4", "$"],
  ["Digit5", "5", "%"],
  ["Digit6", "6", "&"],
  ["Digit7", "7", "/"],
  ["Digit8", "8", "("],
  ["Digit9", "9", ")"],
  ["Digit0", "0", "="],
  ["Minus", "ß", "?"],
  ["Equal", "´", "`"],
  ["KeyQ", "q", "Q"],
  ["KeyW", "w", "W"],
  ["KeyE", "e", "E"],
  ["KeyR", "r", "R"],
  ["KeyT", "t", "T"],
  ["KeyZ", "y", "Y"],
  ["KeyU", "u", "U"],
  ["KeyI", "i", "I"],
  ["KeyO", "o", "O"],
  ["KeyP", "p", "P"],
  ["BracketLeft", "ü", "Ü"],
  ["BracketRight", "+", "*"],
  ["Backslash", "<", ">"],
  ["KeyA", "a", "A"],
  ["KeyS", "s", "S"],
  ["KeyD", "d", "D"],
  ["KeyF", "f", "F"],
  ["KeyG", "g", "G"],
  ["KeyH", "h", "H"],
  ["KeyJ", "j", "J"],
  ["KeyK", "k", "K"],
  ["KeyL", "l", "L"],
  ["Semicolon", "ö", "Ö"],
  ["Quote", "ä", "Ä"],
  ["KeyY", "z", "Z"],
  ["KeyX", "x", "X"],
  ["KeyC", "c", "C"],
  ["KeyV", "v", "V"],
  ["KeyB", "b", "B"],
  ["KeyN", "n", "N"],
  ["KeyM", "m", "M"],
  ["Comma", ",", ";"],
  ["Period", ".", ":"],
  ["Slash", "-", "_"],
];

const DVORAK_ROWS: CapRows = [
  ["Backquote", "`", "~"],
  ["Digit1", "1", "!"],
  ["Digit2", "2", "@"],
  ["Digit3", "3", "#"],
  ["Digit4", "4", "$"],
  ["Digit5", "5", "%"],
  ["Digit6", "6", "^"],
  ["Digit7", "7", "&"],
  ["Digit8", "8", "*"],
  ["Digit9", "9", "("],
  ["Digit0", "0", ")"],
  ["Minus", "[", "{"],
  ["Equal", "]", "}"],
  ["KeyQ", "'", '"'],
  ["KeyW", ",", "<"],
  ["KeyE", ".", ">"],
  ["KeyR", "p", "P"],
  ["KeyT", "y", "Y"],
  ["KeyY", "f", "F"],
  ["KeyU", "g", "G"],
  ["KeyI", "c", "C"],
  ["KeyO", "r", "R"],
  ["KeyP", "l", "L"],
  ["BracketLeft", "/", "?"],
  ["BracketRight", "=", "+"],
  ["Backslash", "\\", "|"],
  ["KeyA", "a", "A"],
  ["KeyS", "o", "O"],
  ["KeyD", "e", "E"],
  ["KeyF", "u", "U"],
  ["KeyG", "i", "I"],
  ["KeyH", "d", "D"],
  ["KeyJ", "h", "H"],
  ["KeyK", "t", "T"],
  ["KeyL", "n", "N"],
  ["Semicolon", "s", "S"],
  ["Quote", "-", "_"],
  ["KeyZ", ";", ":"],
  ["KeyX", "q", "Q"],
  ["KeyC", "j", "J"],
  ["KeyV", "k", "K"],
  ["KeyB", "x", "X"],
  ["KeyN", "b", "B"],
  ["KeyM", "m", "M"],
  ["Comma", "w", "W"],
  ["Period", "v", "V"],
  ["Slash", "z", "Z"],
];

const CYRILLIC_ROWS: CapRows = [
  ["Backquote", "ё", "Ё"],
  ["Digit1", "1", "!"],
  ["Digit2", "2", '"'],
  ["Digit3", "3", "№"],
  ["Digit4", "4", ";"],
  ["Digit5", "5", "%"],
  ["Digit6", "6", ":"],
  ["Digit7", "7", "?"],
  ["Digit8", "8", "*"],
  ["Digit9", "9", "("],
  ["Digit0", "0", ")"],
  ["Minus", "-", "_"],
  ["Equal", "=", "+"],
  ["KeyQ", "й", "Й"],
  ["KeyW", "ц", "Ц"],
  ["KeyE", "у", "У"],
  ["KeyR", "к", "К"],
  ["KeyT", "е", "Е"],
  ["KeyY", "н", "Н"],
  ["KeyU", "г", "Г"],
  ["KeyI", "ш", "Ш"],
  ["KeyO", "щ", "Щ"],
  ["KeyP", "з", "З"],
  ["BracketLeft", "х", "Х"],
  ["BracketRight", "ъ", "Ъ"],
  ["Backslash", "\\", "/"],
  ["KeyA", "ф", "Ф"],
  ["KeyS", "ы", "Ы"],
  ["KeyD", "в", "В"],
  ["KeyF", "а", "А"],
  ["KeyG", "п", "П"],
  ["KeyH", "р", "Р"],
  ["KeyJ", "о", "О"],
  ["KeyK", "л", "Л"],
  ["KeyL", "д", "Д"],
  ["Semicolon", "ж", "Ж"],
  ["Quote", "э", "Э"],
  ["KeyZ", "я", "Я"],
  ["KeyX", "ч", "Ч"],
  ["KeyC", "с", "С"],
  ["KeyV", "м", "М"],
  ["KeyB", "и", "И"],
  ["KeyN", "т", "Т"],
  ["KeyM", "ь", "Ь"],
  ["Comma", "б", "Б"],
  ["Period", "ю", "Ю"],
  ["Slash", ".", ","],
];

const KOREAN_ROWS: CapRows = [
  ["Backquote", "`", "~"],
  ["Digit1", "1", "!"],
  ["Digit2", "2", "@"],
  ["Digit3", "3", "#"],
  ["Digit4", "4", "$"],
  ["Digit5", "5", "%"],
  ["Digit6", "6", "^"],
  ["Digit7", "7", "&"],
  ["Digit8", "8", "*"],
  ["Digit9", "9", "("],
  ["Digit0", "0", ")"],
  ["Minus", "-", "_"],
  ["Equal", "=", "+"],
  ["KeyQ", "ㅂ", "ㅃ"],
  ["KeyW", "ㅈ", "ㅉ"],
  ["KeyE", "ㄷ", "ㄸ"],
  ["KeyR", "ㄱ", "ㄲ"],
  ["KeyT", "ㅅ", "ㅆ"],
  ["KeyY", "ㅛ", "ㅛ"],
  ["KeyU", "ㅕ", "ㅕ"],
  ["KeyI", "ㅑ", "ㅑ"],
  ["KeyO", "ㅐ", "ㅒ"],
  ["KeyP", "ㅔ", "ㅖ"],
  ["BracketLeft", "[", "{"],
  ["BracketRight", "]", "}"],
  ["Backslash", "\\", "|"],
  ["KeyA", "ㅁ", "ㅁ"],
  ["KeyS", "ㄴ", "ㄴ"],
  ["KeyD", "ㅇ", "ㅇ"],
  ["KeyF", "ㄹ", "ㄹ"],
  ["KeyG", "ㅎ", "ㅎ"],
  ["KeyH", "ㅗ", "ㅗ"],
  ["KeyJ", "ㅓ", "ㅓ"],
  ["KeyK", "ㅏ", "ㅏ"],
  ["KeyL", "ㅣ", "ㅣ"],
  ["Semicolon", ";", ":"],
  ["Quote", "'", '"'],
  ["KeyZ", "ㅋ", "ㅋ"],
  ["KeyX", "ㅌ", "ㅌ"],
  ["KeyC", "ㅊ", "ㅊ"],
  ["KeyV", "ㅍ", "ㅍ"],
  ["KeyB", "ㅠ", "ㅠ"],
  ["KeyN", "ㅜ", "ㅜ"],
  ["KeyM", "ㅡ", "ㅡ"],
  ["Comma", ",", "<"],
  ["Period", ".", ">"],
  ["Slash", "/", "?"],
];

export const LAYOUTS: readonly LayoutDefinition[] = [
  {
    id: "qwerty-us",
    label: "US QWERTY",
    short: "QWERTY",
    note: "Baseline ANSI layout",
    caps: buildCaps(QWERTY_ROWS),
  },
  {
    id: "azerty-fr",
    label: "AZERTY (France)",
    short: "AZERTY",
    note: "A/Q, Z/W, and M move; digits need Shift",
    caps: buildCaps(AZERTY_ROWS),
  },
  {
    id: "qwertz-de",
    label: "QWERTZ (Germany)",
    short: "QWERTZ",
    note: "Y/Z swap; umlauts and AltGr symbols",
    caps: buildCaps(QWERTZ_ROWS),
  },
  {
    id: "dvorak",
    label: "Dvorak",
    short: "Dvorak",
    note: "US Dvorak letter positions",
    caps: buildCaps(DVORAK_ROWS),
  },
  {
    id: "cyrillic-ru",
    label: "Cyrillic (Russia)",
    short: "Cyrillic",
    note: "ЙЦУКЕН letter values",
    caps: buildCaps(CYRILLIC_ROWS),
  },
  {
    id: "korean-2set",
    label: "Korean 2-set IME",
    short: "Korean",
    note: "Hangul jamo and composition events",
    caps: buildCaps(KOREAN_ROWS),
  },
];

export const BASELINE_LAYOUT_ID: LayoutId = "qwerty-us";

const BASELINE_LAYOUT = LAYOUTS.find(
  (layout) => layout.id === BASELINE_LAYOUT_ID,
) as LayoutDefinition;

export const SAMPLE_SHORTCUTS = `# Shortcut: Action  (one per line, modifiers first)
Mod+K: Open command palette
Mod+Z: Undo last edit
?: Show keyboard help
Ctrl+Alt+E: Open export panel
[KeyZ]: Toggle focus mode
Mod+Shift+P: Open command menu`;

export const SAMPLE_KEY_EVENT: KeyEventSnapshot = {
  key: "Enter",
  code: "Enter",
  keyCode: 229,
  which: 229,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  metaKey: false,
  isComposing: false,
  repeat: false,
  location: 0,
};

export const SAMPLE_EVENT_LABEL = "Safari Korean IME confirming Enter";

export const MAX_SHORTCUTS_CHARS = 20_000;

const PHYSICAL_CODES = new Set<string>([
  ...QWERTY_ROWS.map(([code]) => code),
  ...Array.from({ length: 12 }, (_, index) => `F${index + 1}`),
  "Space",
  "Enter",
  "Tab",
  "Escape",
  "Backspace",
  "Delete",
  "Insert",
  "Home",
  "End",
  "PageUp",
  "PageDown",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "CapsLock",
  "ContextMenu",
  "PrintScreen",
  "Pause",
  "NumLock",
  "ScrollLock",
]);

const NAMED_KEY_ALIASES: Record<string, string> = {
  esc: "Escape",
  escape: "Escape",
  enter: "Enter",
  return: "Enter",
  tab: "Tab",
  backspace: "Backspace",
  delete: "Delete",
  del: "Delete",
  insert: "Insert",
  ins: "Insert",
  home: "Home",
  end: "End",
  pageup: "PageUp",
  pagedown: "PageDown",
  arrowup: "ArrowUp",
  arrowdown: "ArrowDown",
  arrowleft: "ArrowLeft",
  arrowright: "ArrowRight",
  space: "Space",
  spacebar: "Space",
  capslock: "CapsLock",
  contextmenu: "ContextMenu",
  printscreen: "PrintScreen",
  pause: "Pause",
  numlock: "NumLock",
  scrolllock: "ScrollLock",
};

for (let index = 1; index <= 12; index += 1) {
  NAMED_KEY_ALIASES[`f${index}`] = `F${index}`;
}

const MODIFIER_ALIASES: Record<string, ModifierToken> = {
  mod: "mod",
  ctrl: "control",
  control: "control",
  alt: "alt",
  option: "alt",
  shift: "shift",
  meta: "meta",
  cmd: "meta",
  command: "meta",
  altgr: "altGr",
  altgraph: "altGr",
};

export type ModifierToken = "mod" | "control" | "alt" | "shift" | "meta" | "altGr";

export interface ShortcutModifiers {
  mod: boolean;
  control: boolean;
  alt: boolean;
  shift: boolean;
  meta: boolean;
  altGr: boolean;
}

export type KeyKind = "char" | "named" | "code";

export interface ShortcutKey {
  kind: KeyKind;
  value: string;
  display: string;
  printable: boolean;
}

export interface ParsedShortcut {
  line: number;
  raw: string;
  action: string | null;
  mods: ShortcutModifiers;
  key: ShortcutKey;
}

export interface ShortcutParseError {
  line: number;
  column: number;
  message: string;
  raw: string;
}

export interface ParseResult {
  entries: ParsedShortcut[];
  errors: ShortcutParseError[];
}

function emptyModifiers(): ShortcutModifiers {
  return { mod: false, control: false, alt: false, shift: false, meta: false, altGr: false };
}

function isLetterChar(value: string): boolean {
  return /^[A-Za-z]$/.test(value);
}

function normalizeChar(value: string): { value: string; display: string } {
  if (isLetterChar(value)) {
    const upper = value.toUpperCase();
    return { value: upper, display: upper };
  }
  if (value === "+") return { value: "+", display: "Plus" };
  return { value, display: value };
}

function splitLine(line: string): { shortcutPart: string; action: string | null; offset: number } {
  let delimiter = -1;
  for (let index = 0; index < line.length; index += 1) {
    const ch = line[index];
    if (ch === ":" || ch === "|" || ch === "=") {
      delimiter = index;
      break;
    }
  }
  if (delimiter === -1) {
    return { shortcutPart: line, action: null, offset: 0 };
  }
  return {
    shortcutPart: line.slice(0, delimiter),
    action: line.slice(delimiter + 1).trim() || null,
    offset: 0,
  };
}

function parseShortcutLine(
  line: string,
  lineNumber: number,
): { entry?: ParsedShortcut; error?: ShortcutParseError } {
  const trimmed = line.trim();
  const raw = trimmed;
  const { shortcutPart, action } = splitLine(trimmed);
  const candidate = shortcutPart.trim();

  if (!candidate) {
    return {
      error: {
        line: lineNumber,
        column: 1,
        message: "Missing a shortcut before the action separator.",
        raw,
      },
    };
  }

  const tokens: Array<{ token: string; column: number }> = [];
  let start = 0;
  for (let index = 0; index <= candidate.length; index += 1) {
    if (index === candidate.length || candidate[index] === "+") {
      const rawToken = candidate.slice(start, index);
      const leading = rawToken.length - rawToken.trimStart().length;
      tokens.push({ token: rawToken.trim(), column: start + leading + 1 });
      start = index + 1;
    }
  }

  const mods = emptyModifiers();
  let modifierCount = 0;
  let key: ShortcutKey | null = null;

  for (const { token, column } of tokens) {
    if (!token) {
      return {
        error: {
          line: lineNumber,
          column,
          message: "Empty token: check for a leading, trailing, or doubled + sign.",
          raw,
        },
      };
    }

    const lower = token.toLowerCase();
    const modifier = MODIFIER_ALIASES[lower];
    if (modifier && lower !== "plus") {
      if (key) {
        return {
          error: {
            line: lineNumber,
            column,
            message: `Modifiers must come before the key token "${key.display}".`,
            raw,
          },
        };
      }
      if (mods[modifier]) {
        return {
          error: {
            line: lineNumber,
            column,
            message: `Duplicate modifier "${token}".`,
            raw,
          },
        };
      }
      mods[modifier] = true;
      modifierCount += 1;
      continue;
    }

    if (key) {
      return {
        error: {
          line: lineNumber,
          column,
          message: `Expected one key token, found a second key "${token}".`,
          raw,
        },
      };
    }

    if (lower === "plus") {
      key = { kind: "char", value: "+", display: "Plus", printable: true };
      continue;
    }

    if (token.startsWith("[") || token.endsWith("]")) {
      if (!token.startsWith("[") || !token.endsWith("]") || token.length < 3) {
        return {
          error: {
            line: lineNumber,
            column,
            message: `Unclosed or empty physical key token "${token}". Write [KeyQ] or [Digit1].`,
            raw,
          },
        };
      }
      const code = token.slice(1, -1);
      if (!PHYSICAL_CODES.has(code)) {
        return {
          error: {
            line: lineNumber,
            column,
            message: `Unknown physical code "[${code}]". Use [KeyQ], [Digit1], [Semicolon], [Slash], [Minus], or another KeyboardEvent.code value.`,
            raw,
          },
        };
      }
      key = { kind: "code", value: code, display: `[${code}]`, printable: false };
      continue;
    }

    const chars = Array.from(token);
    if (chars.length === 1) {
      const ch = chars[0];
      if (ch.charCodeAt(0) < 32) {
        return {
          error: {
            line: lineNumber,
            column,
            message: "Control characters cannot be used as shortcut keys.",
            raw,
          },
        };
      }
      const normalized = normalizeChar(ch);
      key = {
        kind: "char",
        value: normalized.value,
        display: normalized.display,
        printable: true,
      };
      continue;
    }

    const named = NAMED_KEY_ALIASES[lower];
    if (named) {
      key = {
        kind: "named",
        value: named,
        display: named === "Space" ? "Space" : named,
        printable: false,
      };
      continue;
    }

    return {
      error: {
        line: lineNumber,
        column,
        message: `Unknown key "${token}". Use a single character, a named key such as Enter or ArrowUp, or a physical token such as [KeyQ].`,
        raw,
      },
    };
  }

  if (!key) {
    return {
      error: {
        line: lineNumber,
        column: candidate.length + 1,
        message:
          modifierCount > 0
            ? "Modifier-only shortcut: add exactly one non-modifier key."
            : "Missing a key token.",
        raw,
      },
    };
  }

  return {
    entry: {
      line: lineNumber,
      raw,
      action,
      mods,
      key,
    },
  };
}

export function parseShortcutList(text: string): ParseResult {
  const entries: ParsedShortcut[] = [];
  const errors: ShortcutParseError[] = [];
  const lines = text.replace(/\r\n?/g, "\n").split("\n");

  for (let index = 0; index < lines.length; index += 1) {
    const trimmed = lines[index].trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const parsed = parseShortcutLine(lines[index], index + 1);
    if (parsed.entry) entries.push(parsed.entry);
    if (parsed.error) errors.push(parsed.error);
  }

  return { entries, errors };
}

export function formatEntryDisplay(entry: ParsedShortcut): string {
  const parts: string[] = [];
  if (entry.mods.mod) parts.push("Mod");
  if (entry.mods.control) parts.push("Ctrl");
  if (entry.mods.alt) parts.push("Alt");
  if (entry.mods.shift) parts.push("Shift");
  if (entry.mods.meta) parts.push("Meta");
  if (entry.mods.altGr) parts.push("AltGr");
  parts.push(entry.key.display);
  return parts.join("+");
}

interface PreparedResult {
  entry: ParsedShortcut;
  shiftNote: { from: string; to: string } | null;
}

/**
 * TanStack Hotkeys v1 rejects `Shift+/` and similar layout-dependent symbols.
 * Normalize those bindings to the typed character and remember the original
 * notation so the audit can explain the rewrite.
 */
function prepareEntry(entry: ParsedShortcut): PreparedResult {
  if (!entry.mods.shift || entry.key.kind !== "char") {
    return { entry, shiftNote: null };
  }
  const value = entry.key.value;
  if (isLetterChar(value)) {
    return { entry, shiftNote: null };
  }

  let redundant = false;
  let baseCode: string | null = null;
  for (const [code, cap] of Object.entries(BASELINE_LAYOUT.caps)) {
    if (cap.shifted === value) {
      redundant = true;
      baseCode = code;
      break;
    }
    if (cap.base === value && !baseCode) baseCode = code;
  }

  if (redundant) {
    const normalized = normalizeChar(value);
    return {
      entry: {
        ...entry,
        mods: { ...entry.mods, shift: false },
        key: {
          ...entry.key,
          value: normalized.value,
          display: normalized.display,
        },
      },
      shiftNote: { from: `Shift+${value}`, to: normalized.display },
    };
  }

  if (baseCode) {
    const cap = BASELINE_LAYOUT.caps[baseCode];
    if (cap.shifted && cap.shifted !== value) {
      const normalized = normalizeChar(cap.shifted);
      return {
        entry: {
          ...entry,
          mods: { ...entry.mods, shift: false },
          key: {
            ...entry.key,
            value: normalized.value,
            display: normalized.display,
          },
        },
        shiftNote: { from: `Shift+${value}`, to: normalized.display },
      };
    }
  }

  return { entry, shiftNote: null };
}

interface LayoutResolution {
  layoutId: LayoutId;
  physicalCode: string | null;
  output: string;
  reachable: boolean;
  shiftedLayer: boolean;
  differsFromBaseline: boolean;
}

interface CharMatch {
  code: string;
  output: string;
  shiftedLayer: boolean;
}

function findCharOnLayout(
  layout: LayoutDefinition,
  char: string,
  shift: boolean,
): CharMatch | null {
  if (isLetterChar(char)) {
    const lower = char.toLowerCase();
    for (const [code, cap] of Object.entries(layout.caps)) {
      if (cap.base.toLowerCase() === lower) {
        return { code, output: shift ? cap.shifted : cap.base, shiftedLayer: false };
      }
    }
    return null;
  }

  const matches: CharMatch[] = [];
  for (const [code, cap] of Object.entries(layout.caps)) {
    if (cap.base === char) {
      matches.push({ code, output: cap.base, shiftedLayer: false });
    }
    if (cap.shifted === char) {
      matches.push({ code, output: cap.shifted, shiftedLayer: true });
    }
  }
  if (matches.length === 0) return null;
  if (shift) {
    const shiftedMatch = matches.find((match) => match.shiftedLayer);
    if (shiftedMatch) return shiftedMatch;
  }
  const baseMatch = matches.find((match) => !match.shiftedLayer);
  return baseMatch ?? matches[0];
}

function resolveOnLayout(entry: ParsedShortcut, layout: LayoutDefinition): LayoutResolution {
  const shifted = entry.mods.shift;

  if (entry.key.kind === "named") {
    return {
      layoutId: layout.id,
      physicalCode: null,
      output: entry.key.display,
      reachable: true,
      shiftedLayer: shifted,
      differsFromBaseline: false,
    };
  }

  if (entry.key.kind === "code") {
    const cap = layout.caps[entry.key.value];
    if (!cap) {
      return {
        layoutId: layout.id,
        physicalCode: entry.key.value,
        output: entry.key.value,
        reachable: true,
        shiftedLayer: shifted,
        differsFromBaseline: false,
      };
    }
    return {
      layoutId: layout.id,
      physicalCode: entry.key.value,
      output: shifted ? cap.shifted : cap.base,
      reachable: true,
      shiftedLayer: shifted,
      differsFromBaseline: false,
    };
  }

  const match = findCharOnLayout(layout, entry.key.value, shifted);
  if (!match) {
    return {
      layoutId: layout.id,
      physicalCode: null,
      output: "",
      reachable: false,
      shiftedLayer: false,
      differsFromBaseline: false,
    };
  }
  return {
    layoutId: layout.id,
    physicalCode: match.code,
    output: match.output,
    reachable: true,
    shiftedLayer: match.shiftedLayer,
    differsFromBaseline: false,
  };
}

function computeResolutions(entry: ParsedShortcut): LayoutResolution[] {
  const resolutions = LAYOUTS.map((layout) => resolveOnLayout(entry, layout));
  const baseline = resolutions[0];
  return resolutions.map((resolution, index) => {
    if (index === 0) return resolution;
    let differs = false;
    if (baseline.reachable !== resolution.reachable) {
      differs = true;
    } else if (baseline.reachable && resolution.reachable) {
      if (entry.key.kind === "code") {
        differs = baseline.output !== resolution.output;
      } else if (entry.key.kind === "char") {
        differs = baseline.physicalCode !== resolution.physicalCode;
      }
    }
    return { ...resolution, differsFromBaseline: differs };
  });
}

function codeLabel(code: string): string {
  if (code.startsWith("Key")) return code;
  return code;
}

export function cellText(entry: ParsedShortcut, resolution: LayoutResolution): string {
  if (!resolution.reachable) return "—";
  if (entry.key.kind === "named") return resolution.output;
  if (entry.key.kind === "code" && !BASELINE_LAYOUT.caps[entry.key.value]) {
    return entry.key.value;
  }
  const code = codeLabel(resolution.physicalCode ?? "");
  if (!code) return resolution.output;
  const needsShift = entry.key.kind === "char" && resolution.shiftedLayer && !entry.mods.shift;
  const prefix = needsShift ? "Shift+" : "";
  return `${prefix}${code} → ${resolution.output}`;
}

export interface LayoutMatrixCell {
  layoutId: LayoutId;
  label: string;
  short: string;
  text: string;
  output: string;
  physicalCode: string | null;
  reachable: boolean;
  differsFromBaseline: boolean;
  shiftedLayer: boolean;
}

export interface LayoutMatrixRow {
  line: number;
  shortcut: string;
  action: string | null;
  cells: LayoutMatrixCell[];
}

export interface Finding {
  line: number;
  column?: number;
  severity: FindingSeverity;
  kind: FindingKind;
  title: string;
  detail: string;
  shortcut?: string;
}

interface AriaBlock {
  platform: ConcretePlatform;
  label: string;
  html: string;
}

export interface AuditCounts {
  entries: number;
  parseErrors: number;
  errors: number;
  warnings: number;
  info: number;
}

export interface AuditResult {
  platform: PlatformOption;
  entries: ParsedShortcut[];
  errors: ShortcutParseError[];
  findings: Finding[];
  counts: AuditCounts;
  layoutRows: LayoutMatrixRow[];
  ariaSnippets: AriaBlock[];
  ariaCombined: string;
  tanstackSnippet: string;
  report: string;
  snippets: { aria: string; tanstack: string };
  ok: boolean;
}

interface EffectiveModifiers {
  control: boolean;
  alt: boolean;
  shift: boolean;
  meta: boolean;
  altGr: boolean;
}

function effectiveModifiers(entry: ParsedShortcut, platform: ConcretePlatform): EffectiveModifiers {
  const modControl = entry.mods.mod && platform === "windows-linux";
  const modMeta = entry.mods.mod && platform === "mac";
  return {
    control: entry.mods.control || entry.mods.altGr || modControl,
    alt: entry.mods.alt || entry.mods.altGr,
    shift: entry.mods.shift,
    meta: entry.mods.meta || modMeta,
    altGr: entry.mods.altGr,
  };
}

function hasPrimaryModifier(entry: ParsedShortcut): boolean {
  return (
    entry.mods.mod || entry.mods.control || entry.mods.alt || entry.mods.meta || entry.mods.altGr
  );
}

function platformLabel(platform: ConcretePlatform): string {
  return platform === "mac" ? "macOS" : "Windows/Linux";
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatAriaKey(entry: ParsedShortcut): string {
  if (entry.key.kind === "named") {
    return entry.key.value === "Space" ? "Space" : entry.key.value;
  }
  if (entry.key.kind === "code") {
    const cap = BASELINE_LAYOUT.caps[entry.key.value];
    if (!cap) return entry.key.value;
    const char = entry.mods.shift ? cap.shifted : cap.base;
    if (char === " ") return "Space";
    if (char === "+") return "Plus";
    if (isLetterChar(char)) return char.toUpperCase();
    return char;
  }
  if (entry.key.value === "+") return "Plus";
  if (isLetterChar(entry.key.value)) return entry.key.value.toUpperCase();
  return entry.key.value;
}

export function formatAriaShortcut(entry: ParsedShortcut, platform: ConcretePlatform): string {
  const prepared = prepareEntry(entry);
  const mods = effectiveModifiers(prepared.entry, platform);
  const parts: string[] = [];
  if (mods.control && !prepared.entry.mods.altGr) parts.push("Control");
  if (mods.alt && !prepared.entry.mods.altGr) parts.push("Alt");
  if (mods.shift) parts.push("Shift");
  if (mods.meta) parts.push("Meta");
  if (prepared.entry.mods.altGr) parts.push("AltGraph");
  parts.push(formatAriaKey(prepared.entry));
  return parts.join("+");
}

function callbackName(action: string | null, index: number, used: Set<string>): string {
  const words = (action ?? "")
    .replace(/[^A-Za-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  let base = words
    .map((word, wordIndex) =>
      wordIndex === 0 ? word.toLowerCase() : word.charAt(0).toUpperCase() + word.slice(1),
    )
    .join("");
  if (!base || /^\d/.test(base)) base = `runShortcut${index + 1}`;
  let name = base;
  let counter = 2;
  while (used.has(name)) {
    name = `${base}${counter}`;
    counter += 1;
  }
  used.add(name);
  return name;
}

function tanstackModifierPrefix(entry: ParsedShortcut): string[] {
  const parts: string[] = [];
  if (entry.mods.mod) parts.push("Mod");
  else if (entry.mods.control) parts.push("Control");
  else if (entry.mods.altGr) parts.push("Control");
  if (entry.mods.alt || entry.mods.altGr) parts.push("Alt");
  if (entry.mods.shift) parts.push("Shift");
  if (entry.mods.meta) parts.push("Meta");
  return parts;
}

export function formatTanStackHotkey(entry: ParsedShortcut): string | null {
  if (entry.mods.mod && entry.mods.meta) return null;
  const prepared = prepareEntry(entry).entry;
  const parts = tanstackModifierPrefix(prepared);
  let keyToken: string;
  if (prepared.key.kind === "code") {
    keyToken = `[${prepared.key.value}]`;
  } else if (prepared.key.kind === "named") {
    keyToken = prepared.key.value;
  } else if (prepared.key.value === "+") {
    keyToken = "+";
  } else if (isLetterChar(prepared.key.value)) {
    keyToken = prepared.key.value.toUpperCase();
  } else {
    keyToken = prepared.key.value;
  }
  const chord = [...parts, keyToken].join("+");
  return chord;
}

function buildAriaBlock(entries: ParsedShortcut[], platform: ConcretePlatform): AriaBlock {
  const labels = [platformLabel(platform)];
  const lines: string[] = [];
  entries.forEach((entry, index) => {
    const unaffected = prepareEntry(entry).entry;
    const display = formatEntryDisplay(unaffected);
    const aria = formatAriaShortcut(entry, platform);
    const action = entry.action ?? `Shortcut ${index + 1}`;
    lines.push(
      `<button type="button" aria-keyshortcuts="${escapeHtml(aria)}" title="${escapeHtml(`${action} (${display})`)}">${escapeHtml(action)}</button>`,
    );
  });
  if (lines.length === 0) {
    lines.push("<!-- Add at least one shortcut to generate aria-keyshortcuts markup -->");
  }
  return {
    platform,
    label: labels[0],
    html: lines.join("\n"),
  };
}

export function buildAriaKeyShortcuts(
  entries: ParsedShortcut[],
  platform: ConcretePlatform,
): string {
  return entries.map((entry) => formatAriaShortcut(entry, platform)).join(" ");
}

export function buildTanStackSnippet(entries: ParsedShortcut[]): string {
  const used = new Set<string>();
  const rows: string[] = [];
  const skipped: string[] = [];
  let validIndex = 0;

  for (const entry of entries) {
    const hotkey = formatTanStackHotkey(entry);
    const display = formatEntryDisplay(entry);
    if (hotkey === null) {
      skipped.push(
        `    // Skipped line ${entry.line} (${display}): TanStack Hotkeys v1 rejects Mod+Meta because Mod already resolves to Meta on macOS.`,
      );
      continue;
    }
    const action = entry.action ?? `Shortcut ${entry.line}`;
    const callback = callbackName(entry.action, validIndex, used);
    validIndex += 1;
    rows.push(
      [
        "    {",
        `      hotkey: ${JSON.stringify(hotkey)},`,
        `      callback: () => ${callback}(),`,
        `      meta: { name: ${JSON.stringify(action)} },`,
        "    },",
      ].join("\n"),
    );
  }

  if (skipped.length > 0) {
    rows.unshift(...skipped, "    // Remove the skipped entries above before running.");
  }

  if (rows.length === 0) {
    return `import { useHotkeys } from "@tanstack/react-hotkeys";

export function AppShortcuts() {
  // Add at least one shortcut to generate bindings.
  useHotkeys([]);

  return null;
}`;
  }

  return `import { useHotkeys } from "@tanstack/react-hotkeys";

export function AppShortcuts() {
  useHotkeys([
${rows.join("\n")}
  ]);

  return null;
}`;
}

interface ReservedRule {
  key: string;
  ctrl?: boolean;
  alt?: boolean;
  shift?: boolean;
  meta?: boolean;
  platforms: ConcretePlatform[];
  hard: boolean;
  note: string;
}

const RESERVED_RULES: ReservedRule[] = [
  {
    key: "Q",
    meta: true,
    platforms: ["mac"],
    hard: true,
    note: "Meta+Q quits the browser or app and cannot be intercepted.",
  },
  {
    key: "W",
    meta: true,
    platforms: ["mac"],
    hard: true,
    note: "Meta+W closes the current tab or window.",
  },
  {
    key: "T",
    meta: true,
    platforms: ["mac"],
    hard: true,
    note: "Meta+T opens a new browser tab.",
  },
  {
    key: "N",
    meta: true,
    platforms: ["mac"],
    hard: true,
    note: "Meta+N opens a new browser window.",
  },
  {
    key: "R",
    meta: true,
    platforms: ["mac"],
    hard: true,
    note: "Meta+R reloads the page.",
  },
  {
    key: "L",
    meta: true,
    platforms: ["mac"],
    hard: true,
    note: "Meta+L focuses the address bar.",
  },
  {
    key: "P",
    meta: true,
    platforms: ["mac"],
    hard: false,
    note: "Meta+P opens the browser print dialog unless preventDefault runs first.",
  },
  {
    key: "H",
    meta: true,
    platforms: ["mac"],
    hard: true,
    note: "Meta+H hides the application on macOS.",
  },
  {
    key: "M",
    meta: true,
    platforms: ["mac"],
    hard: true,
    note: "Meta+M minimizes the window on macOS.",
  },
  {
    key: "Space",
    meta: true,
    platforms: ["mac"],
    hard: true,
    note: "Meta+Space opens Spotlight on macOS.",
  },
  {
    key: "Tab",
    meta: true,
    platforms: ["mac"],
    hard: true,
    note: "Meta+Tab switches applications on macOS.",
  },
  {
    key: "T",
    meta: true,
    shift: true,
    platforms: ["mac"],
    hard: true,
    note: "Meta+Shift+T reopens the last closed tab.",
  },
  {
    key: "N",
    meta: true,
    shift: true,
    platforms: ["mac"],
    hard: true,
    note: "Meta+Shift+N opens a private window in Chrome and Firefox.",
  },
  {
    key: "3",
    meta: true,
    shift: true,
    platforms: ["mac"],
    hard: true,
    note: "Meta+Shift+3 starts a macOS screenshot.",
  },
  {
    key: "4",
    meta: true,
    shift: true,
    platforms: ["mac"],
    hard: true,
    note: "Meta+Shift+4 starts a macOS region screenshot.",
  },
  {
    key: "5",
    meta: true,
    shift: true,
    platforms: ["mac"],
    hard: true,
    note: "Meta+Shift+5 opens the macOS screenshot toolbar.",
  },
  {
    key: "W",
    ctrl: true,
    platforms: ["windows-linux"],
    hard: true,
    note: "Ctrl+W closes the current tab.",
  },
  {
    key: "T",
    ctrl: true,
    platforms: ["windows-linux"],
    hard: true,
    note: "Ctrl+T opens a new browser tab.",
  },
  {
    key: "N",
    ctrl: true,
    platforms: ["windows-linux"],
    hard: true,
    note: "Ctrl+N opens a new browser window.",
  },
  {
    key: "L",
    ctrl: true,
    platforms: ["windows-linux"],
    hard: true,
    note: "Ctrl+L focuses the address bar.",
  },
  {
    key: "R",
    ctrl: true,
    platforms: ["windows-linux"],
    hard: true,
    note: "Ctrl+R reloads the page.",
  },
  {
    key: "P",
    ctrl: true,
    platforms: ["windows-linux"],
    hard: false,
    note: "Ctrl+P opens the browser print dialog unless preventDefault runs first.",
  },
  {
    key: "F",
    ctrl: true,
    platforms: ["windows-linux"],
    hard: false,
    note: "Ctrl+F opens browser find unless preventDefault runs first.",
  },
  {
    key: "T",
    ctrl: true,
    shift: true,
    platforms: ["windows-linux"],
    hard: true,
    note: "Ctrl+Shift+T reopens the last closed tab.",
  },
  {
    key: "N",
    ctrl: true,
    shift: true,
    platforms: ["windows-linux"],
    hard: true,
    note: "Ctrl+Shift+N opens an incognito or private window in Chrome.",
  },
  {
    key: "W",
    ctrl: true,
    shift: true,
    platforms: ["windows-linux"],
    hard: true,
    note: "Ctrl+Shift+W closes the browser window.",
  },
  {
    key: "P",
    ctrl: true,
    shift: true,
    platforms: ["windows-linux"],
    hard: true,
    note: "Ctrl+Shift+P opens a private window in Firefox.",
  },
  {
    key: "Tab",
    ctrl: true,
    platforms: ["windows-linux"],
    hard: true,
    note: "Ctrl+Tab cycles browser tabs.",
  },
  {
    key: "F4",
    alt: true,
    platforms: ["windows-linux"],
    hard: true,
    note: "Alt+F4 closes the active window.",
  },
  {
    key: "F5",
    platforms: ["windows-linux"],
    hard: true,
    note: "F5 reloads the page in most browsers.",
  },
  {
    key: "F11",
    platforms: ["windows-linux"],
    hard: true,
    note: "F11 toggles fullscreen in most browsers.",
  },
  {
    key: "ArrowLeft",
    alt: true,
    platforms: ["windows-linux"],
    hard: true,
    note: "Alt+ArrowLeft goes back in browser history.",
  },
  {
    key: "ArrowRight",
    alt: true,
    platforms: ["windows-linux"],
    hard: true,
    note: "Alt+ArrowRight goes forward in browser history.",
  },
];

function normalizedRuleKey(entry: ParsedShortcut): string {
  if (entry.key.kind === "char") {
    return isLetterChar(entry.key.value) ? entry.key.value.toUpperCase() : entry.key.value;
  }
  if (entry.key.kind === "named") return entry.key.value;
  return entry.key.value;
}

function matchesReserved(
  rule: ReservedRule,
  key: string,
  mods: EffectiveModifiers,
  platform: ConcretePlatform,
): boolean {
  if (!rule.platforms.includes(platform)) return false;
  if (rule.key !== key) return false;
  return (
    Boolean(rule.ctrl) === mods.control &&
    Boolean(rule.alt) === mods.alt &&
    Boolean(rule.shift) === mods.shift &&
    Boolean(rule.meta) === mods.meta
  );
}

function entryTriggerState(
  entry: ParsedShortcut,
  platform: ConcretePlatform,
  resolution: LayoutResolution,
): { mods: EffectiveModifiers; key: string; target: string } {
  const effective = effectiveModifiers(entry, platform);
  const shift = effective.shift || (entry.key.kind === "char" && resolution.shiftedLayer);
  const mods: EffectiveModifiers = { ...effective, shift };
  const key = normalizedRuleKey(entry);
  let target: string;
  if (entry.key.kind === "named") {
    target = `named:${entry.key.value}`;
  } else {
    target = `code:${resolution.physicalCode ?? "unknown"}`;
  }
  return { mods, key, target };
}

function modsSignature(mods: EffectiveModifiers): string {
  return [
    mods.control ? "C" : "",
    mods.alt ? "A" : "",
    mods.shift ? "S" : "",
    mods.meta ? "M" : "",
  ].join("");
}

function modsDescription(mods: EffectiveModifiers): string {
  const parts: string[] = [];
  if (mods.control) parts.push("Control");
  if (mods.alt) parts.push("Alt");
  if (mods.shift) parts.push("Shift");
  if (mods.meta) parts.push("Meta");
  parts.push("key");
  return parts.join("+");
}

function platformList(platform: PlatformOption): ConcretePlatform[] {
  if (platform === "both") return ["mac", "windows-linux"];
  return [platform];
}

function severityRank(severity: FindingSeverity): number {
  if (severity === "error") return 0;
  if (severity === "warning") return 1;
  return 2;
}

function findingPrefix(finding: Finding): string {
  return `[${finding.severity.toUpperCase()}] Line ${finding.line}${finding.column ? `:${finding.column}` : ""}`;
}

function buildReportText(
  platform: PlatformOption,
  entries: ParsedShortcut[],
  findings: Finding[],
  layoutRows: LayoutMatrixRow[],
  ariaBlocks: AriaBlock[],
  tanstackSnippet: string,
  counts: AuditCounts,
): string {
  const lines: string[] = [];
  lines.push("KEYBOARD SHORTCUT & IME AUDIT");
  lines.push(
    `Platforms: ${platform === "both" ? "macOS + Windows/Linux" : platformLabel(platform)}`,
  );
  lines.push(`Layouts: ${LAYOUTS.map((layout) => layout.short).join(", ")}`);
  lines.push("");
  lines.push("SUMMARY");
  lines.push(`- Parsed shortcuts: ${counts.entries}`);
  lines.push(`- Parse errors: ${counts.parseErrors}`);
  lines.push(
    `- Findings: ${findings.length} (${counts.errors} errors, ${counts.warnings} warnings, ${counts.info} info)`,
  );
  lines.push(
    `- Verdict: ${counts.errors > 0 ? "NEEDS FIXES" : counts.warnings > 0 ? "REVIEW WARNINGS" : "PASS"}`,
  );
  lines.push("");
  lines.push("FINDINGS");
  if (findings.length === 0) {
    lines.push("No conflicts found across the supported layouts and platforms.");
  } else {
    let currentLine = -1;
    for (const finding of findings) {
      if (finding.line !== currentLine) {
        if (currentLine !== -1) lines.push("");
        currentLine = finding.line;
      }
      lines.push(`${findingPrefix(finding)} ${finding.title}`);
      lines.push(`  ${finding.detail}`);
    }
  }
  lines.push("");
  lines.push("LAYOUT MATRIX (physical key → typed character)");
  if (entries.length === 0) {
    lines.push("No valid shortcuts parsed.");
  } else {
    const header = ["Shortcut", ...LAYOUTS.map((layout) => layout.short)];
    lines.push(header.join(" | "));
    lines.push(header.map((cell) => "-".repeat(cell.length)).join("-+-"));
    for (const row of layoutRows) {
      lines.push([row.shortcut, ...row.cells.map((cell) => cell.text)].join(" | "));
    }
  }
  lines.push("");
  lines.push("ARIA-KEYSHORTCUTS SNIPPET");
  for (const block of ariaBlocks) {
    lines.push(`<!-- ${block.label} -->`);
    lines.push(block.html);
    lines.push("");
  }
  lines.push("TANSTACK HOTKEYS V1 SNIPPET (React)");
  lines.push(tanstackSnippet);
  lines.push("");
  lines.push("NOTES");
  lines.push(
    "- Logical bindings (Mod+K, ?) follow the character an event.key reports for the active layout. Physical bindings ([KeyW]) follow event.code and stay at the same position while the typed character changes.",
  );
  lines.push(
    "- Windows AltGr reports Ctrl+Alt together. TanStack Hotkeys v1 ignores AltGr character input, pauses during IME composition, and falls back to the conventional key position for non-Latin keys; raw keydown listeners must check (event.isComposing || event.keyCode === 229) and compare event.code or event.key themselves.",
  );
  lines.push(
    "- aria-keyshortcuts does not create behavior. It only exposes the shortcut to assistive technology, and it has no syntax for physical key positions.",
  );
  return lines.join("\n");
}

export function auditShortcuts(
  shortcutsText: string,
  platform: PlatformOption = "both",
): AuditResult {
  const parsed = parseShortcutList(shortcutsText.slice(0, MAX_SHORTCUTS_CHARS));
  const prepared = parsed.entries.map((entry) => ({ original: entry, ...prepareEntry(entry) }));
  const findings: Finding[] = [];

  for (const error of parsed.errors) {
    findings.push({
      line: error.line,
      column: error.column,
      severity: "error",
      kind: "parse-error",
      title: `Parse error: ${error.message}`,
      detail: `Fix the shortcut syntax on line ${error.line}${error.raw ? ` ("${error.raw}")` : ""}.`,
    });
  }

  const layoutRows: LayoutMatrixRow[] = [];
  const resolutionsByEntry: LayoutResolution[][] = [];
  const seenSignatures = new Map<string, ParsedShortcut>();

  for (let index = 0; index < prepared.length; index += 1) {
    const item = prepared[index];
    const original = item.original;
    const entry = item.entry;
    const display = formatEntryDisplay(original);
    const resolutions = computeResolutions(entry);
    resolutionsByEntry.push(resolutions);
    const baseline = resolutions[0];

    layoutRows.push({
      line: original.line,
      shortcut: display,
      action: original.action,
      cells: LAYOUTS.map((layout, layoutIndex) => {
        const resolution = resolutions[layoutIndex];
        return {
          layoutId: layout.id,
          label: layout.label,
          short: layout.short,
          text: cellText(entry, resolution),
          output: resolution.output,
          physicalCode: resolution.physicalCode,
          reachable: resolution.reachable,
          differsFromBaseline: resolution.differsFromBaseline,
          shiftedLayer: resolution.shiftedLayer,
        };
      }),
    });

    const signatureMods = [
      original.mods.mod ? "mod" : "",
      original.mods.control ? "ctrl" : "",
      original.mods.alt ? "alt" : "",
      original.mods.shift ? "shift" : "",
      original.mods.meta ? "meta" : "",
      original.mods.altGr ? "altgr" : "",
    ].join(",");
    const signatureKey =
      original.key.kind === "char"
        ? original.key.value.toLowerCase()
        : `${original.key.kind}:${original.key.value}`;
    const signature = `${signatureMods}|${signatureKey}`;
    const previous = seenSignatures.get(signature);
    if (previous) {
      findings.push({
        line: original.line,
        severity: "error",
        kind: "duplicate-shortcut",
        title: `${display} duplicates line ${previous.line}`,
        detail: `Line ${original.line} repeats "${formatEntryDisplay(previous)}" from line ${previous.line}. Keep one binding per action.`,
        shortcut: display,
      });
    } else {
      seenSignatures.set(signature, original);
    }

    if (item.shiftNote) {
      findings.push({
        line: original.line,
        severity: "warning",
        kind: "layout-shift",
        title: `${item.shiftNote.from} is layout-dependent`,
        detail: `A shifted symbol moves between physical keys on AZERTY, QWERTZ, Cyrillic, and Korean layouts. Write "${item.shiftNote.to}" directly instead; TanStack Hotkeys v1 rejects Shift+symbol chords.`,
        shortcut: display,
      });
    }

    if (entry.mods.mod && entry.mods.meta) {
      findings.push({
        line: original.line,
        severity: "error",
        kind: "modifier-conflict",
        title: `${display} repeats Meta through Mod`,
        detail:
          "Mod already resolves to Meta on macOS, so Mod+Meta has the same modifier twice. TanStack Hotkeys v1 rejects this chord at compile time; drop Meta or use Control instead.",
        shortcut: display,
      });
    }

    if (entry.mods.mod && entry.mods.control) {
      findings.push({
        line: original.line,
        severity: "warning",
        kind: "modifier-redundant",
        title: `${display} repeats Control through Mod on Windows/Linux`,
        detail:
          "Mod resolves to Control on Windows and Linux, so Mod+Control is one modifier there and a different chord on macOS. Keep only one of Mod or Control.",
        shortcut: display,
      });
    }

    if (entry.mods.altGr && (entry.mods.control || entry.mods.alt)) {
      findings.push({
        line: original.line,
        severity: "warning",
        kind: "modifier-redundant",
        title: `${display} repeats modifiers with AltGr`,
        detail:
          "AltGraph already means Control+Alt on Windows/Linux. Use either AltGr or Control+Alt, not both.",
        shortcut: display,
      });
    }

    const reachableLayouts = resolutions.filter((resolution) => resolution.reachable);
    const unreachable = resolutions.filter(
      (resolution) => !resolution.reachable && resolution.layoutId !== BASELINE_LAYOUT_ID,
    );
    const driftLayouts = resolutions.filter((resolution) => resolution.differsFromBaseline);
    const reachableDrift = driftLayouts.filter((resolution) => resolution.reachable);

    if (entry.key.kind === "char") {
      if (reachableLayouts.length === 0) {
        findings.push({
          line: original.line,
          severity: "error",
          kind: "layout-unreachable",
          title: `"${original.key.value}" is not on any supported layout`,
          detail: `${display} cannot be typed on ${LAYOUTS.map((layout) => layout.short).join(", ")}. Use an ASCII character, a named key, or a physical [KeyQ] token.`,
          shortcut: display,
        });
      } else if (!baseline.reachable) {
        const reachableNames = reachableLayouts
          .map(
            (resolution) =>
              LAYOUTS.find((layout) => layout.id === resolution.layoutId)?.short ?? "",
          )
          .filter(Boolean)
          .join(", ");
        findings.push({
          line: original.line,
          severity: "warning",
          kind: "layout-unreachable",
          title: `${display} is missing on US QWERTY`,
          detail: `"${original.key.value}" only appears on ${reachableNames}. Users on US QWERTY need a different binding or a visible alternative.`,
          shortcut: display,
        });
      }

      if (unreachable.length > 0) {
        const names = unreachable
          .map(
            (resolution) =>
              LAYOUTS.find((layout) => layout.id === resolution.layoutId)?.short ?? "",
          )
          .filter(Boolean)
          .join(", ");
        const baseCode = baseline.physicalCode ?? "the conventional code";
        findings.push({
          line: original.line,
          severity: "warning",
          kind: "layout-unreachable",
          title: `${display} cannot fire on ${names} layouts with a raw event.key check`,
          detail: `A logical character binding relies on event.key "${original.key.value}". On ${names} the keyboard produces other characters or "Process" during IME composition, so a raw listener must compare event.code (baseline ${baseCode}) or use [${baseCode}]. TanStack Hotkeys v1 falls back to the conventional key position for non-Latin keys.`,
          shortcut: display,
        });
      }

      if (baseline.reachable && reachableDrift.length > 0) {
        const moves = reachableDrift
          .map((resolution) => {
            const layout = LAYOUTS.find((item) => item.id === resolution.layoutId)?.short ?? "";
            return `${layout} ${resolution.physicalCode}`;
          })
          .join(", ");
        findings.push({
          line: original.line,
          severity: "info",
          kind: "layout-drift",
          title: `${display} sits on different physical keys across layouts`,
          detail: `Logical binding: US QWERTY ${baseline.physicalCode}, ${moves}. The character follows the user's layout; bind [${baseline.physicalCode}] only if the physical position must never move.`,
          shortcut: display,
        });
      }
    }

    if (entry.key.kind === "code" && reachableDrift.length > 0) {
      const changes = reachableDrift
        .map((resolution) => {
          const layout = LAYOUTS.find((item) => item.id === resolution.layoutId)?.short ?? "";
          return `${layout} types "${resolution.output}"`;
        })
        .join(", ");
      findings.push({
        line: original.line,
        severity: "info",
        kind: "layout-drift",
        title: `${display} types different characters across layouts`,
        detail: `Physical binding: US QWERTY types "${baseline.output}", ${changes}. event.code stays [${entry.key.value}] everywhere, so keep it only for position-based actions such as movement keys.`,
        shortcut: display,
      });
    }

    const hasPrimary = hasPrimaryModifier(entry);
    if (entry.key.kind === "char" && entry.key.printable && !hasPrimary) {
      findings.push({
        line: original.line,
        severity: "warning",
        kind: "wcag-2-1-4",
        title: `${display} needs a WCAG 2.1.4 character-key escape hatch`,
        detail:
          "WCAG 2.1.4 (Character Key Shortcuts, Level AA) requires at least one of: turn the shortcut off, remap it, or make it active only on focus. This applies to letters, numbers, punctuation, and Shift+symbol characters such as ?. TanStack Hotkeys v1 pauses during IME composition; raw keydown listeners must skip event.isComposing || event.keyCode === 229.",
        shortcut: display,
      });
    }

    if (
      entry.key.kind === "named" &&
      !hasPrimary &&
      ["Enter", "Escape", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(
        entry.key.value,
      )
    ) {
      findings.push({
        line: original.line,
        severity: "warning",
        kind: "ime-conflict",
        title: `${display} clashes with IME composition keys`,
        detail:
          "During Korean, Japanese, or Chinese composition, Enter, Escape, and arrow keys commit or cancel the IME candidate. Raw keydown handlers must return early on event.isComposing || event.keyCode === 229; Safari can send the confirming Enter with isComposing=false and keyCode 229. TanStack Hotkeys v1 ignores composition events.",
        shortcut: display,
      });
    }

    const winMods = effectiveModifiers(entry, "windows-linux");
    const macMods = effectiveModifiers(entry, "mac");
    const isPrintableKey = entry.key.kind === "char" && entry.key.printable;

    if (winMods.control && winMods.alt && isPrintableKey) {
      const keyText = isLetterChar(entry.key.value)
        ? entry.key.value.toUpperCase()
        : entry.key.value;
      findings.push({
        line: original.line,
        severity: "warning",
        kind: "altgr-conflict",
        title: `${display} collides with AltGr character input on Windows`,
        detail: `Windows reports AltGr as Control+Alt, so Control+Alt+${keyText} types an AltGr character (for example @ or €) on AZERTY and QWERTZ layouts and the shortcut may never fire. Avoid Ctrl+Alt with printable keys, or rely on TanStack Hotkeys v1, which ignores AltGr input; raw listeners should check event.getModifierState("AltGraph").`,
        shortcut: display,
      });
    }

    if (macMods.alt && !macMods.control && !macMods.meta && isPrintableKey) {
      const keyText = isLetterChar(entry.key.value)
        ? entry.key.value.toUpperCase()
        : entry.key.value;
      findings.push({
        line: original.line,
        severity: "warning",
        kind: "mac-option",
        title: `${display} can type a composed character on macOS`,
        detail: `Option (Alt)+${keyText} produces accented characters or dead keys on macOS, and Option+Shift+symbols type characters such as ¿, so the binding may not fire as a plain key. Test on a real Mac, add an alternate chord with Mod, or pick another modifier. TanStack Hotkeys v1 uses keyCode fallbacks where the browser reports one.`,
        shortcut: display,
      });
    }

    for (const concrete of ["mac", "windows-linux"] as ConcretePlatform[]) {
      const mods = effectiveModifiers(entry, concrete);
      const shiftEffective = mods.shift || (entry.key.kind === "char" && baseline.shiftedLayer);
      const state: EffectiveModifiers = { ...mods, shift: shiftEffective };
      const key = normalizedRuleKey(entry);
      for (const rule of RESERVED_RULES) {
        if (matchesReserved(rule, key, state, concrete)) {
          findings.push({
            line: original.line,
            severity: rule.hard ? "warning" : "info",
            kind: "browser-reserved",
            title: `${display} is reserved by ${platformLabel(concrete)}`,
            detail: `${rule.note} Pick a chord that does not belong to the browser or operating system.`,
            shortcut: display,
          });
        }
      }
    }
  }

  for (let i = 0; i < prepared.length; i += 1) {
    for (let j = i + 1; j < prepared.length; j += 1) {
      const a = prepared[i];
      const b = prepared[j];
      const signatureA = formatEntryDisplay(a.original);
      const signatureB = formatEntryDisplay(b.original);
      const duplicate =
        a.original.mods.mod === b.original.mods.mod &&
        a.original.mods.control === b.original.mods.control &&
        a.original.mods.alt === b.original.mods.alt &&
        a.original.mods.shift === b.original.mods.shift &&
        a.original.mods.meta === b.original.mods.meta &&
        a.original.mods.altGr === b.original.mods.altGr &&
        a.original.key.kind === b.original.key.kind &&
        a.original.key.value.toLowerCase() === b.original.key.value.toLowerCase();
      if (duplicate) continue;

      const collidingLayouts: string[] = [];
      const collidingPlatforms = new Set<ConcretePlatform>();
      let triggerExample = "";
      for (const concrete of ["mac", "windows-linux"] as ConcretePlatform[]) {
        for (let layoutIndex = 0; layoutIndex < LAYOUTS.length; layoutIndex += 1) {
          const resolutionA = resolutionsByEntry[i][layoutIndex];
          const resolutionB = resolutionsByEntry[j][layoutIndex];
          if (!resolutionA.reachable || !resolutionB.reachable) continue;
          if (resolutionA.physicalCode === null && resolutionB.physicalCode === null) {
            if (a.entry.key.value !== b.entry.key.value) continue;
          }
          const stateA = entryTriggerState(a.entry, concrete, resolutionA);
          const stateB = entryTriggerState(b.entry, concrete, resolutionB);
          if (stateA.target !== stateB.target) continue;
          if (modsSignature(stateA.mods) !== modsSignature(stateB.mods)) continue;
          const layout = LAYOUTS[layoutIndex];
          const label = layout.short;
          if (!collidingLayouts.includes(label)) collidingLayouts.push(label);
          collidingPlatforms.add(concrete);
          if (!triggerExample) {
            triggerExample = `${modsDescription(stateA.mods)} ${stateA.target.replace(/^code:/, "").replace(/^named:/, "")}`;
          }
        }
      }

      if (collidingLayouts.length > 0) {
        const platformNote =
          collidingPlatforms.size === 1
            ? ` Only on ${platformLabel([...collidingPlatforms][0])}.`
            : "";
        findings.push({
          line: b.original.line,
          severity: "warning",
          kind: "layout-collision",
          title: `${signatureA} (line ${a.original.line}) and ${signatureB} (line ${b.original.line}) collide on ${collidingLayouts.join(", ")}`,
          detail: `Both bind ${triggerExample} on ${collidingLayouts.join(", ")}.${platformNote} Rename one shortcut, change its modifiers, or use a different physical key.`,
          shortcut: `${signatureA} / ${signatureB}`,
        });
      }
    }
  }

  findings.sort((a, b) => {
    if (a.line !== b.line) return a.line - b.line;
    const rank = severityRank(a.severity) - severityRank(b.severity);
    if (rank !== 0) return rank;
    return a.kind.localeCompare(b.kind);
  });

  const counts: AuditCounts = {
    entries: prepared.length,
    parseErrors: parsed.errors.length,
    errors: findings.filter((finding) => finding.severity === "error").length,
    warnings: findings.filter((finding) => finding.severity === "warning").length,
    info: findings.filter((finding) => finding.severity === "info").length,
  };

  const validEntries = prepared.map((item) => item.original);
  const ariaBlocks: AriaBlock[] = platformList(platform).map((concrete) =>
    buildAriaBlock(validEntries, concrete),
  );
  const ariaCombined = ariaBlocks
    .map((block) => `<!-- ${block.label} -->\n${block.html}`)
    .join("\n\n");
  const tanstackSnippet = buildTanStackSnippet(validEntries);
  const report = buildReportText(
    platform,
    validEntries,
    findings,
    layoutRows,
    ariaBlocks,
    tanstackSnippet,
    counts,
  );

  return {
    platform,
    entries: validEntries,
    errors: parsed.errors,
    findings,
    counts,
    layoutRows,
    ariaSnippets: ariaBlocks,
    ariaCombined,
    tanstackSnippet,
    report,
    snippets: { aria: ariaCombined, tanstack: tanstackSnippet },
    ok: counts.errors === 0,
  };
}

export interface KeyEventSnapshot {
  key: string;
  code: string;
  keyCode: number;
  which?: number;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
  isComposing: boolean;
  repeat?: boolean;
  location?: number;
}

export interface LiveLayoutReading {
  layoutId: LayoutId;
  label: string;
  short: string;
  output: string;
  matchesKey: boolean;
}

export interface LiveWarning {
  severity: FindingSeverity;
  kind: string;
  message: string;
}

export interface LiveKeyAnalysis {
  key: string;
  code: string;
  keyCode: number;
  isImeComposing: boolean;
  isProcessKey: boolean;
  isAltGrLike: boolean;
  isModifierOnly: boolean;
  modifiers: string[];
  layouts: LiveLayoutReading[];
  warnings: LiveWarning[];
  suggestedShortcut: string;
  suggestedPhysicalShortcut: string;
}

const MODIFIER_ONLY_KEYS = new Set([
  "Shift",
  "Control",
  "Alt",
  "Meta",
  "AltGraph",
  "CapsLock",
  "NumLock",
  "ScrollLock",
]);

function snapshotCharPrintable(key: string): boolean {
  const chars = Array.from(key);
  return chars.length === 1 && chars[0].charCodeAt(0) >= 32;
}

export function analyzeKeyboardEvent(snapshot: KeyEventSnapshot): LiveKeyAnalysis {
  const modifiers: string[] = [];
  if (snapshot.ctrlKey) modifiers.push("Control");
  if (snapshot.altKey) modifiers.push("Alt");
  if (snapshot.shiftKey) modifiers.push("Shift");
  if (snapshot.metaKey) modifiers.push("Meta");

  const isImeComposing = snapshot.isComposing || snapshot.keyCode === 229;
  const isProcessKey = snapshot.key === "Process";
  const isAltGrLike = snapshot.ctrlKey && snapshot.altKey;
  const isModifierOnly = MODIFIER_ONLY_KEYS.has(snapshot.key);
  const warnings: LiveWarning[] = [];

  if (isImeComposing) {
    warnings.push({
      severity: "warning",
      kind: "ime-composition",
      message:
        "IME composition in progress: event.isComposing is true or keyCode is 229. Raw keydown handlers must return early; Safari can send the confirming Enter with isComposing=false and keyCode 229. TanStack Hotkeys v1 ignores composition events.",
    });
  }
  if (isProcessKey) {
    warnings.push({
      severity: "info",
      kind: "process-key",
      message:
        'event.key is "Process": an IME owns this keystroke, so character-based shortcuts should not act on it.',
    });
  }
  if (isAltGrLike) {
    warnings.push({
      severity: "warning",
      kind: "altgr",
      message:
        'ctrlKey and altKey are both true: this is either AltGr character input on Windows/Linux (check event.getModifierState("AltGraph")) or an explicit Control+Alt chord. Avoid Ctrl+Alt plus printable keys.',
    });
  }
  if (
    !snapshot.ctrlKey &&
    !snapshot.altKey &&
    !snapshot.metaKey &&
    snapshotCharPrintable(snapshot.key)
  ) {
    warnings.push({
      severity: "warning",
      kind: "wcag-2-1-4",
      message:
        "Single character key press without Control, Alt, or Meta: any binding on this key needs a WCAG 2.1.4 escape hatch (turn off, remap, or active only on focus).",
    });
  }

  const effective: EffectiveModifiers = {
    control: snapshot.ctrlKey,
    alt: snapshot.altKey,
    shift: snapshot.shiftKey,
    meta: snapshot.metaKey,
    altGr: false,
  };
  if (!isImeComposing && !isModifierOnly) {
    const normalizedKey = snapshotCharPrintable(snapshot.key)
      ? isLetterChar(snapshot.key)
        ? snapshot.key.toUpperCase()
        : snapshot.key
      : snapshot.key === " "
        ? "Space"
        : snapshot.key;
    for (const rule of RESERVED_RULES) {
      if (matchesReserved(rule, normalizedKey, effective, "windows-linux")) {
        warnings.push({
          severity: rule.hard ? "warning" : "info",
          kind: "browser-reserved",
          message: `${rule.note} (Windows/Linux)`,
        });
      }
      if (matchesReserved(rule, normalizedKey, effective, "mac")) {
        warnings.push({
          severity: rule.hard ? "warning" : "info",
          kind: "browser-reserved",
          message: `${rule.note} (macOS)`,
        });
      }
    }
  }

  const layouts: LiveLayoutReading[] = LAYOUTS.map((layout) => {
    const cap = layout.caps[snapshot.code];
    if (!cap) {
      const output = snapshot.key || snapshot.code;
      return {
        layoutId: layout.id,
        label: layout.label,
        short: layout.short,
        output,
        matchesKey: output.toLowerCase() === snapshot.key.toLowerCase(),
      };
    }
    const output = snapshot.shiftKey ? cap.shifted : cap.base;
    const matchesKey =
      output.toLowerCase() === snapshot.key.toLowerCase() ||
      (isLetterChar(output) && output.toLowerCase() === snapshot.key.toLowerCase());
    return {
      layoutId: layout.id,
      label: layout.label,
      short: layout.short,
      output,
      matchesKey,
    };
  });

  const keyForShortcut = (() => {
    if (isModifierOnly) return "";
    if (snapshot.key === " ") return "Space";
    if (snapshotCharPrintable(snapshot.key)) {
      if (isLetterChar(snapshot.key)) return snapshot.key.toUpperCase();
      return snapshot.key === "+" ? "Plus" : snapshot.key;
    }
    if (snapshot.key === "Unidentified" || isProcessKey) return "";
    return snapshot.key;
  })();

  const modifiersForShortcut: string[] = [];
  if (snapshot.ctrlKey) modifiersForShortcut.push("Ctrl");
  if (snapshot.altKey) modifiersForShortcut.push("Alt");
  if (snapshot.shiftKey) modifiersForShortcut.push("Shift");
  if (snapshot.metaKey) modifiersForShortcut.push("Meta");

  const suggestedShortcut = keyForShortcut
    ? [...modifiersForShortcut, keyForShortcut].join("+")
    : "—";
  const physicalKey =
    snapshot.code && snapshot.code !== "Unidentified" ? `[${snapshot.code}]` : keyForShortcut;
  const suggestedPhysicalShortcut = physicalKey
    ? [...modifiersForShortcut, physicalKey].join("+")
    : "—";

  return {
    key: snapshot.key,
    code: snapshot.code,
    keyCode: snapshot.keyCode,
    isImeComposing,
    isProcessKey,
    isAltGrLike,
    isModifierOnly,
    modifiers,
    layouts,
    warnings,
    suggestedShortcut,
    suggestedPhysicalShortcut,
  };
}

export function formatLiveEventReport(
  snapshot: KeyEventSnapshot,
  analysis: LiveKeyAnalysis,
  label?: string,
): string {
  const lines: string[] = [];
  lines.push("LIVE KEY EVENT INSPECTION");
  if (label) lines.push(`Source: ${label}`);
  lines.push(`key: ${JSON.stringify(snapshot.key)}`);
  lines.push(`code: ${snapshot.code}`);
  lines.push(
    `keyCode: ${snapshot.keyCode}${analysis.isImeComposing ? " (IME composition or Safari 229)" : ""}`,
  );
  lines.push(`modifiers: ${analysis.modifiers.length > 0 ? analysis.modifiers.join("+") : "none"}`);
  lines.push(`isComposing: ${snapshot.isComposing}`);
  if (snapshot.repeat) lines.push("repeat: true (held key auto-repeat)");
  lines.push(
    `layout readings: ${analysis.layouts.map((reading) => `${reading.short} ${reading.output}`).join(", ")}`,
  );
  lines.push(`suggested logical shortcut: ${analysis.suggestedShortcut}`);
  lines.push(`suggested physical shortcut: ${analysis.suggestedPhysicalShortcut}`);
  lines.push("warnings:");
  if (analysis.warnings.length === 0) {
    lines.push("- none");
  } else {
    for (const warning of analysis.warnings) {
      lines.push(`- [${warning.severity.toUpperCase()}] ${warning.message}`);
    }
  }
  return lines.join("\n");
}
