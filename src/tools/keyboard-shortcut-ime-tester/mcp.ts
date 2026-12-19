import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import {
  checkCombinedInputBytes,
  fail,
  ok,
  readArguments,
  readEnum,
  readString,
} from "../../lib/mcp-contract.ts";
import { auditShortcuts, MAX_SHORTCUTS_CHARS, type PlatformOption } from "./logic.ts";

const MAX_INPUT_BYTES = 65_536;
const PLATFORM_VALUES: readonly PlatformOption[] = ["mac", "windows-linux", "both"];

export const toolDefinition: McpToolDefinition<string> = {
  name: "keyboard_shortcut_ime_tester",
  slug: "keyboard-shortcut-ime-tester",
  description:
    "Audit web keyboard shortcuts across US QWERTY, AZERTY, QWERTZ, Dvorak, Cyrillic, and Korean IME layouts. Reports layout drift, unreachable logical keys, AltGr and macOS Option conflicts, IME keyCode 229 clashes, WCAG 2.1.4 single-character shortcuts, browser-reserved chords, duplicates, and collisions, then generates aria-keyshortcuts markup and a TanStack Hotkeys v1 React snippet.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      shortcuts: {
        type: "string",
        maxLength: MAX_SHORTCUTS_CHARS,
        description:
          "One shortcut per line in the form 'Shortcut: Action' (for example 'Mod+K: Open command palette'). Modifiers come first; logical chars (K, ?, é), named keys (Enter, ArrowUp, Space), and physical tokens ([KeyW], [Digit1]) are supported. Lines starting with # are comments.",
      },
      platform: {
        type: "string",
        enum: ["mac", "windows-linux", "both"],
        default: "both",
        description:
          "Platforms used to resolve Mod for aria-keyshortcuts and browser-reserved checks.",
      },
    },
    required: ["shortcuts"],
    additionalProperties: false,
  },
  annotations: {
    title: "Keyboard Shortcut & IME Layout Tester",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  async execute(input) {
    const args = readArguments(input);
    if (!args.ok) return args;

    const shortcuts = readString(args.args, "shortcuts", {
      required: true,
      maxLength: MAX_SHORTCUTS_CHARS,
    });
    if (!shortcuts.ok) return shortcuts;

    const platform = readEnum<PlatformOption>(args.args, "platform", PLATFORM_VALUES, "both");
    if (!platform.ok) return platform;

    const tooLarge = checkCombinedInputBytes(
      [{ field: "shortcuts", value: shortcuts.value }],
      MAX_INPUT_BYTES,
    );
    if (tooLarge) return tooLarge;

    if (shortcuts.value.trim().length === 0) {
      return fail("Add at least one shortcut line to audit.", { field: "shortcuts" });
    }

    const result = auditShortcuts(shortcuts.value, platform.value);
    if (result.entries.length === 0 && result.errors.length > 0) {
      return fail(
        `No valid shortcuts found. First error on line ${result.errors[0].line}, column ${result.errors[0].column}: ${result.errors[0].message}`,
        {
          field: "shortcuts",
          code: "invalid_shortcut",
          line: result.errors[0].line,
          column: result.errors[0].column,
        },
      );
    }

    const payload = {
      ok: result.ok,
      counts: result.counts,
      findings: result.findings,
      layoutMatrix: result.layoutRows,
      aria: result.ariaSnippets,
      tanstackSnippet: result.tanstackSnippet,
      report: result.report,
    };
    return ok(JSON.stringify(payload, null, 2), {
      parsedShortcuts: result.counts.entries,
      parseErrors: result.counts.parseErrors,
      errors: result.counts.errors,
      warnings: result.counts.warnings,
      verdict:
        result.counts.errors > 0 ? "needs-fixes" : result.counts.warnings > 0 ? "review" : "pass",
    });
  },
};
