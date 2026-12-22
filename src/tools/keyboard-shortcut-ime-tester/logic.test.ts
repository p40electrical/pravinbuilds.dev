import { describe, expect, it } from "vitest";
import {
  analyzeKeyboardEvent,
  auditShortcuts,
  buildAriaKeyShortcuts,
  buildTanStackSnippet,
  formatAriaShortcut,
  formatLiveEventReport,
  formatTanStackHotkey,
  LAYOUTS,
  parseShortcutList,
  SAMPLE_KEY_EVENT,
  SAMPLE_SHORTCUTS,
} from "./logic";

describe("keyboard-shortcut-ime-tester parser", () => {
  it("parses logical keys, modifiers, physical codes, named keys, and actions", () => {
    const parsed = parseShortcutList(`# comment
Mod+K: Open command palette
? | Show help
Ctrl + Alt + E = Export
[KeyZ]: Toggle focus
Shift+Tab: Move focus back
F2: Rename
`);
    expect(parsed.errors).toEqual([]);
    expect(parsed.entries).toHaveLength(6);
    expect(parsed.entries[0]).toMatchObject({
      line: 2,
      action: "Open command palette",
      key: { kind: "char", value: "K", display: "K" },
    });
    expect(parsed.entries[0].mods).toMatchObject({ mod: true, control: false });
    expect(parsed.entries[1]).toMatchObject({ action: "Show help", key: { value: "?" } });
    expect(parsed.entries[2].mods).toMatchObject({ control: true, alt: true });
    expect(parsed.entries[3].key).toMatchObject({ kind: "code", value: "KeyZ", display: "[KeyZ]" });
    expect(parsed.entries[4].mods.shift).toBe(true);
    expect(parsed.entries[4].key).toMatchObject({ kind: "named", value: "Tab" });
    expect(parsed.entries[5].key).toMatchObject({ kind: "named", value: "F2" });
  });

  it("returns deterministic line and column errors for malformed shortcuts", () => {
    const parsed = parseShortcutList(`Mod+K: Open
Shift+S+Mod: Late modifier
Mod+Shift: Missing key
Ctrl+[Nope]: Bad code
Mod+Key: Unknown key
Mod++K: Empty token
`);
    expect(parsed.entries).toHaveLength(1);
    expect(parsed.errors).toHaveLength(5);
    expect(parsed.errors[0]).toMatchObject({ line: 2, column: 9 });
    expect(parsed.errors[0].message).toMatch(/Modifiers must come before/);
    expect(parsed.errors[1]).toMatchObject({ line: 3 });
    expect(parsed.errors[1].message).toMatch(/Modifier-only/);
    expect(parsed.errors[2]).toMatchObject({ line: 4, column: 6 });
    expect(parsed.errors[2].message).toMatch(/Unknown physical code/);
    expect(parsed.errors[3].message).toMatch(/Unknown key/);
    expect(parsed.errors[4].message).toMatch(/Empty token/);
  });

  it("rejects missing shortcuts, duplicate modifiers, duplicate keys, and control characters", () => {
    const parsed = parseShortcutList(`: Missing shortcut
Ctrl+Control+K: Two controls
Mod+K+L: Two keys
?`);
    expect(parsed.entries).toHaveLength(1);
    expect(parsed.entries[0].key.value).toBe("?");
    expect(parsed.errors.map((error) => error.message)).toEqual([
      expect.stringMatching(/Missing a shortcut/),
      expect.stringMatching(/Duplicate modifier/),
      expect.stringMatching(/second key/),
    ]);
    expect(parsed.errors[0].column).toBe(1);
    expect(parsed.errors[1].column).toBe(6);
    expect(parsed.errors[2].column).toBe(7);
  });

  it("accepts Plus as a key token and returns no entries for empty or comment-only input", () => {
    const parsed = parseShortcutList("Mod+Plus: Zoom in\n+ K: bad\n");
    expect(parsed.entries[0].key).toMatchObject({ kind: "char", value: "+", display: "Plus" });
    expect(parsed.entries[0].mods.mod).toBe(true);
    expect(parsed.errors[0].message).toMatch(/Empty token/);
    expect(parseShortcutList("  \n# only comments\n")).toEqual({ entries: [], errors: [] });
  });
});

describe("keyboard-shortcut-ime-tester layout audit", () => {
  it("maps Mod+Z across layouts and flags unreachable logical letters", () => {
    const audit = auditShortcuts("Mod+Z: Undo", "both");
    const row = audit.layoutRows[0];
    expect(row.cells.find((cell) => cell.layoutId === "qwerty-us")?.text).toBe("KeyZ → z");
    expect(row.cells.find((cell) => cell.layoutId === "azerty-fr")?.text).toBe("KeyW → z");
    expect(row.cells.find((cell) => cell.layoutId === "qwertz-de")?.text).toBe("KeyY → z");
    expect(row.cells.find((cell) => cell.layoutId === "dvorak")?.text).toBe("Slash → z");
    expect(row.cells.find((cell) => cell.layoutId === "cyrillic-ru")?.reachable).toBe(false);
    expect(row.cells.find((cell) => cell.layoutId === "korean-2set")?.reachable).toBe(false);
    const kinds = audit.findings.map((finding) => finding.kind);
    expect(kinds).toContain("layout-unreachable");
    expect(kinds).toContain("layout-drift");
    expect(
      audit.findings.some((finding) => /cannot fire on Cyrillic, Korean/.test(finding.title)),
    ).toBe(true);
  });

  it("shows physical [KeyZ] typing different characters across all layouts", () => {
    const audit = auditShortcuts("[KeyZ]: Toggle focus", "both");
    const row = audit.layoutRows[0];
    expect(row.cells.find((cell) => cell.layoutId === "qwerty-us")?.text).toBe("KeyZ → z");
    expect(row.cells.find((cell) => cell.layoutId === "azerty-fr")?.text).toBe("KeyZ → w");
    expect(row.cells.find((cell) => cell.layoutId === "qwertz-de")?.text).toBe("KeyZ → y");
    expect(row.cells.find((cell) => cell.layoutId === "dvorak")?.text).toBe("KeyZ → ;");
    expect(row.cells.find((cell) => cell.layoutId === "cyrillic-ru")?.text).toBe("KeyZ → я");
    expect(row.cells.find((cell) => cell.layoutId === "korean-2set")?.text).toBe("KeyZ → ㅋ");
    const drift = audit.findings.find((finding) => finding.kind === "layout-drift");
    expect(drift?.detail).toContain("Cyrillic types");
    expect(drift?.detail).toContain("Korean types");
  });

  it("handles AZERTY digit row, QWERTZ umlauts, Cyrillic, Korean, and non-ASCII characters", () => {
    const audit = auditShortcuts(
      "1: US one\né: AZERTY e-acute\nü: QWERTZ u-umlaut\nл: Cyrillic l\nㅏ: Korean a\n[Digit1]: Physical digit one\n",
      "both",
    );
    const [one, eAcute, uUmlaut, cyrillic, korean, physicalOne] = audit.layoutRows;
    expect(one.cells.find((cell) => cell.layoutId === "qwerty-us")?.text).toBe("Digit1 → 1");
    expect(one.cells.find((cell) => cell.layoutId === "azerty-fr")?.text).toBe("Shift+Digit1 → 1");
    expect(physicalOne.cells.find((cell) => cell.layoutId === "azerty-fr")?.text).toBe(
      "Digit1 → &",
    );
    expect(eAcute.cells.find((cell) => cell.layoutId === "azerty-fr")?.text).toBe("Digit2 → é");
    expect(eAcute.cells.find((cell) => cell.layoutId === "qwerty-us")?.reachable).toBe(false);
    expect(uUmlaut.cells.find((cell) => cell.layoutId === "qwertz-de")?.text).toBe(
      "BracketLeft → ü",
    );
    expect(cyrillic.cells.find((cell) => cell.layoutId === "cyrillic-ru")?.text).toBe("KeyK → л");
    expect(korean.cells.find((cell) => cell.layoutId === "korean-2set")?.text).toBe("KeyK → ㅏ");
    expect(audit.findings.some((finding) => finding.kind === "wcag-2-1-4")).toBe(true);
  });

  it("normalizes Shift+symbol notation and reports layout-dependent Shift", () => {
    const audit = auditShortcuts("Mod+Shift+/: Help\nMod+Shift+1: First tab", "both");
    const shiftFindings = audit.findings.filter((finding) => finding.kind === "layout-shift");
    expect(shiftFindings).toHaveLength(2);
    expect(shiftFindings[0].title).toContain("Shift+/");
    expect(shiftFindings[0].detail).toContain('Write "?" directly');
    const help = parseShortcutList("Mod+Shift+/: Help").entries[0];
    expect(formatTanStackHotkey(help)).toBe("Mod+?");
    expect(formatAriaShortcut(help, "windows-linux")).toBe("Control+?");
    expect(formatAriaShortcut(help, "mac")).toBe("Meta+?");
  });

  it("flags duplicate shortcuts and cross-layout collisions", () => {
    const duplicate = auditShortcuts("Mod+K: Open\nMod+K: Open again", "both");
    expect(duplicate.findings.some((finding) => finding.kind === "duplicate-shortcut")).toBe(true);

    const collision = auditShortcuts("Mod+Z: Undo\nMod+[KeyW]: Move", "both");
    const layoutCollision = collision.findings.find(
      (finding) => finding.kind === "layout-collision",
    );
    expect(layoutCollision?.title).toMatch(/collide on AZERTY/);
    expect(layoutCollision?.title).not.toMatch(/QWERTY/);

    const allLayouts = auditShortcuts("Mod+K: Open\nMod+[KeyK]: Toggle", "both");
    expect(
      allLayouts.findings.some(
        (finding) => finding.kind === "layout-collision" && /QWERTY/.test(finding.title),
      ),
    ).toBe(true);
  });

  it("flags WCAG 2.1.4 single-character keys, IME composition keys, AltGr, and macOS Option", () => {
    const audit = auditShortcuts(
      "?: Help\nEnter: Submit\nCtrl+Alt+E: Export\nAlt+K: Kill\nMod+W: Close\nF5: Refresh",
      "both",
    );
    const kinds = audit.findings.map((finding) => finding.kind);
    expect(kinds).toContain("wcag-2-1-4");
    expect(kinds).toContain("ime-conflict");
    expect(kinds).toContain("altgr-conflict");
    expect(kinds).toContain("mac-option");
    expect(kinds).toContain("browser-reserved");
    expect(
      audit.findings.some(
        (finding) => /Meta\+W|Mod\+W/.test(finding.title) && /macOS/.test(finding.title),
      ),
    ).toBe(true);
    expect(audit.findings.some((finding) => /reserved by macOS/.test(finding.title))).toBe(true);
    expect(
      audit.findings.some(
        (finding) => /reserved by Windows\/Linux/.test(finding.title) && /F5/.test(finding.title),
      ),
    ).toBe(true);
    expect(audit.findings.some((finding) => /AltGr/.test(finding.title))).toBe(true);
  });

  it("flags modifier conflicts and redundant modifiers", () => {
    const audit = auditShortcuts(
      "Mod+Meta+K: Bad\nMod+Ctrl+J: Redundant\nAltGr+Alt+F: Redundant",
      "both",
    );
    expect(
      audit.findings.some(
        (finding) => finding.kind === "modifier-conflict" && finding.severity === "error",
      ),
    ).toBe(true);
    expect(audit.findings.filter((finding) => finding.kind === "modifier-redundant")).toHaveLength(
      2,
    );
    expect(audit.ok).toBe(false);
  });

  it("audits the Load Example sample with expected findings and clean snippets", () => {
    const audit = auditShortcuts(SAMPLE_SHORTCUTS, "both");
    expect(audit.counts.entries).toBe(6);
    expect(audit.counts.parseErrors).toBe(0);
    expect(audit.counts.errors).toBe(0);
    expect(audit.counts.warnings).toBeGreaterThan(0);
    expect(audit.findings.some((finding) => finding.kind === "wcag-2-1-4")).toBe(true);
    expect(audit.findings.some((finding) => finding.kind === "altgr-conflict")).toBe(true);
    expect(audit.findings.some((finding) => finding.kind === "layout-drift")).toBe(true);
    expect(audit.layoutRows).toHaveLength(6);
    expect(audit.ariaSnippets.map((block) => block.platform)).toEqual(["mac", "windows-linux"]);
    expect(audit.ariaSnippets[0].html).toContain('aria-keyshortcuts="Meta+K"');
    expect(audit.ariaSnippets[1].html).toContain('aria-keyshortcuts="Control+K"');
    expect(audit.tanstackSnippet).toContain("useHotkeys([");
    expect(audit.tanstackSnippet).toContain('hotkey: "Mod+K"');
    expect(audit.tanstackSnippet).toContain('hotkey: "?"');
    expect(audit.tanstackSnippet).toContain('hotkey: "[KeyZ]"');
    expect(audit.report).toContain("LAYOUT MATRIX");
    expect(audit.report).toContain("ARIA-KEYSHORTCUTS SNIPPET");
  });

  it("escapes HTML in aria snippets and keeps TanStack callbacks valid and unique", () => {
    const audit = auditShortcuts(
      `Mod+K: Open <script> "palette" & more
Mod+P: Open script palette more
Mod+J: 9 lives
Mod+Meta+X: Invalid for TanStack`,
      "windows-linux",
    );
    const html = audit.ariaSnippets[0].html;
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("&quot;palette&quot;");
    expect(html).toContain("&amp; more");
    expect(audit.tanstackSnippet).toContain("openScriptPaletteMore");
    expect(audit.tanstackSnippet).toContain("openScriptPaletteMore2");
    expect(audit.tanstackSnippet).toContain("runShortcut");
    expect(audit.tanstackSnippet).toContain("Skipped line 4");
    expect(audit.tanstackSnippet).not.toContain('"Mod+Meta+X"');
  });

  it("builds empty snippets cleanly and respects large payload truncation", () => {
    const empty = auditShortcuts("", "both");
    expect(empty.counts.entries).toBe(0);
    expect(empty.report).toContain("No valid shortcuts parsed.");
    expect(empty.ariaCombined).toContain("Add at least one shortcut");
    expect(empty.tanstackSnippet).toContain("useHotkeys([])");

    const many = Array.from({ length: 400 }, (_, index) => `Mod+Shift+Key${index}X`).join("\n");
    const large = auditShortcuts(many, "both");
    expect(large.findings.length).toBeGreaterThan(0);
    expect(large.report.length).toBeGreaterThan(1000);
  });

  it("exports platform-specific aria values and TanStack modifier ordering", () => {
    const entries = parseShortcutList(
      "Shift+Meta+Alt+Ctrl+Q: Combo\nCtrl+K: Find\nAltGr+Q: At\n[Digit1]: One",
    ).entries;
    expect(formatAriaShortcut(entries[0], "mac")).toBe("Control+Alt+Shift+Meta+Q");
    expect(formatAriaShortcut(entries[1], "mac")).toBe("Control+K");
    expect(formatAriaShortcut(entries[2], "windows-linux")).toBe("AltGraph+Q");
    expect(formatAriaShortcut(entries[3], "windows-linux")).toBe("1");
    expect(formatTanStackHotkey(entries[1])).toBe("Control+K");
    expect(formatTanStackHotkey(entries[2])).toBe("Control+Alt+Q");
    expect(buildAriaKeyShortcuts(entries, "mac")).toBe(
      "Control+Alt+Shift+Meta+Q Control+K AltGraph+Q 1",
    );
    expect(buildTanStackSnippet(entries)).toContain('hotkey: "Control+Alt+Shift+Meta+Q"');
  });
});

describe("keyboard-shortcut-ime-tester live key inspection", () => {
  it("detects Safari IME keyCode 229 with isComposing false and reports per-layout readings", () => {
    const analysis = analyzeKeyboardEvent(SAMPLE_KEY_EVENT);
    expect(analysis.isImeComposing).toBe(true);
    expect(analysis.warnings.some((warning) => warning.kind === "ime-composition")).toBe(true);
    expect(analysis.warnings[0].message).toContain("keyCode 229");
    expect(analysis.suggestedShortcut).toBe("Enter");
    expect(analysis.suggestedPhysicalShortcut).toBe("[Enter]");
    const report = formatLiveEventReport(SAMPLE_KEY_EVENT, analysis, "Safari IME");
    expect(report).toContain("LIVE KEY EVENT INSPECTION");
    expect(report).toContain("Safari IME");
    expect(report).toContain("keyCode: 229 (IME composition or Safari 229)");
  });

  it("explains physical key readings across layouts for a Latin key event", () => {
    const analysis = analyzeKeyboardEvent({
      key: "z",
      code: "KeyW",
      keyCode: 90,
      ctrlKey: true,
      altKey: false,
      shiftKey: false,
      metaKey: false,
      isComposing: false,
      location: 0,
    });
    expect(analysis.layouts.find((layout) => layout.layoutId === "qwerty-us")?.output).toBe("w");
    expect(analysis.layouts.find((layout) => layout.layoutId === "azerty-fr")?.output).toBe("z");
    expect(analysis.layouts.find((layout) => layout.layoutId === "azerty-fr")?.matchesKey).toBe(
      true,
    );
    expect(analysis.layouts.find((layout) => layout.layoutId === "cyrillic-ru")?.output).toBe("ц");
    expect(analysis.suggestedShortcut).toBe("Ctrl+Z");
    expect(analysis.suggestedPhysicalShortcut).toBe("Ctrl+[KeyW]");
    expect(analysis.warnings).toEqual([]);
  });

  it("flags AltGr, WCAG single-character keys, Process, modifiers-only, and browser-reserved events", () => {
    const altGr = analyzeKeyboardEvent({
      key: "e",
      code: "KeyE",
      keyCode: 69,
      ctrlKey: true,
      altKey: true,
      shiftKey: false,
      metaKey: false,
      isComposing: false,
    });
    expect(altGr.isAltGrLike).toBe(true);
    expect(altGr.warnings.some((warning) => warning.kind === "altgr")).toBe(true);

    const single = analyzeKeyboardEvent({
      key: "?",
      code: "Slash",
      keyCode: 191,
      ctrlKey: false,
      altKey: false,
      shiftKey: true,
      metaKey: false,
      isComposing: false,
    });
    expect(single.warnings.some((warning) => warning.kind === "wcag-2-1-4")).toBe(true);
    expect(single.layouts.find((layout) => layout.layoutId === "azerty-fr")?.output).toBe("!");

    const process = analyzeKeyboardEvent({
      key: "Process",
      code: "KeyK",
      keyCode: 229,
      ctrlKey: false,
      altKey: false,
      shiftKey: false,
      metaKey: false,
      isComposing: true,
    });
    expect(process.isProcessKey).toBe(true);
    expect(process.suggestedShortcut).toBe("—");

    const modifier = analyzeKeyboardEvent({
      key: "Shift",
      code: "ShiftLeft",
      keyCode: 16,
      ctrlKey: false,
      altKey: false,
      shiftKey: true,
      metaKey: false,
      isComposing: false,
    });
    expect(modifier.isModifierOnly).toBe(true);
    expect(modifier.suggestedShortcut).toBe("—");

    const reserved = analyzeKeyboardEvent({
      key: "w",
      code: "KeyZ",
      keyCode: 87,
      ctrlKey: false,
      altKey: false,
      shiftKey: false,
      metaKey: true,
      isComposing: false,
    });
    expect(reserved.warnings.some((warning) => warning.kind === "browser-reserved")).toBe(true);
    expect(LAYOUTS).toHaveLength(6);
  });
});
