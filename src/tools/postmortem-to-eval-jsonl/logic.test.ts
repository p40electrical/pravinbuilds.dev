import { describe, expect, it } from "vitest";
import { convertPostmortemsToEvalJsonl, DEFAULT_OPTIONS, SAMPLE_INPUT } from "./logic";

describe("postmortem-to-eval-jsonl logic", () => {
  it("converts multi-postmortem Markdown into valid JSONL across canonical, openai, and promptfoo formats", () => {
    const canonical = convertPostmortemsToEvalJsonl(SAMPLE_INPUT, DEFAULT_OPTIONS);
    expect(canonical.ok).toBe(true);
    if (!canonical.ok) return;

    const lines = canonical.jsonl.split("\n");
    expect(lines).toHaveLength(2);
    const first = JSON.parse(lines[0]) as Record<string, unknown>;
    expect(first.id).toBe("INC-2026-041");
    expect(first.severity).toBe("SEV-1");
    expect(first.service).toBe("checkout-api");
    expect(canonical.stats.redactionCount).toBeGreaterThanOrEqual(2);
    expect(canonical.jsonl).not.toContain("oncall@acme.example");
    expect(canonical.jsonl).not.toContain("10.24.18.9");

    const openai = convertPostmortemsToEvalJsonl(SAMPLE_INPUT, {
      ...DEFAULT_OPTIONS,
      format: "openai",
    });
    expect(openai.ok).toBe(true);
    if (!openai.ok) return;
    const openaiRow = JSON.parse(openai.jsonl.split("\n")[0]) as {
      item: { id: string };
      sample: { input: unknown[]; ideal: string };
    };
    expect(openaiRow.item.id).toBe("INC-2026-041");
    expect(openaiRow.sample.input).toHaveLength(2);

    const promptfoo = convertPostmortemsToEvalJsonl(SAMPLE_INPUT, {
      ...DEFAULT_OPTIONS,
      format: "promptfoo",
    });
    expect(promptfoo.ok).toBe(true);
    if (!promptfoo.ok) return;
    const pfRow = JSON.parse(promptfoo.jsonl.split("\n")[1]) as {
      vars: { incident_id: string };
      assert: Array<{ type: string }>;
    };
    expect(pfRow.vars.incident_id).toBe("INC-2026-047");
    expect(pfRow.assert.length).toBeGreaterThan(0);
  });

  it("rejects empty or whitespace-only input with line and column", () => {
    const empty = convertPostmortemsToEvalJsonl("   \n\t  ");
    expect(empty.ok).toBe(false);
    if (!empty.ok) {
      expect(empty.line).toBe(1);
      expect(empty.column).toBe(1);
    }
  });

  it("reports exact line on unclosed YAML frontmatter and enforces requireRootCause", () => {
    const unclosed = convertPostmortemsToEvalJsonl(
      "# Valid Doc\n\n## Root Cause\nBad deploy.\n\n---\nid: INC-99\ntitle: Broken\n",
    );
    expect(unclosed.ok).toBe(false);
    if (!unclosed.ok) {
      expect(unclosed.line).toBe(6);
      expect(unclosed.column).toBe(1);
      expect(unclosed.error).toContain("Unclosed YAML frontmatter");
    }

    const noRoot = convertPostmortemsToEvalJsonl("# INC-10\n\n## Summary\nLatency spiked.\n", {
      ...DEFAULT_OPTIONS,
      requireRootCause: true,
    });
    expect(noRoot.ok).toBe(false);
    expect(noRoot.warnings.length).toBeGreaterThan(0);
  });

  it("enforces payload/case limits and ignores # and --- inside fenced code blocks", () => {
    const oversized = convertPostmortemsToEvalJsonl("a".repeat(2_000_010));
    expect(oversized.ok).toBe(false);

    const tooMany = Array.from(
      { length: 505 },
      (_, i) => `# INC-${i}\n\n## Root Cause\nBug ${i}`,
    ).join("\n\n");
    const batchError = convertPostmortemsToEvalJsonl(tooMany);
    expect(batchError.ok).toBe(false);

    const withCodeBlock = [
      "# INC-55: Parser crash",
      "- **Service:** parser-worker",
      "- **Severity:** SEV-2",
      "",
      "## Summary",
      "Crash on fenced config:",
      "```markdown",
      "---",
      "# Fake Heading Inside Code Block",
      "```",
      "",
      "## Root Cause",
      "Code fence state was not tracked.",
    ].join("\n");
    const single = convertPostmortemsToEvalJsonl(withCodeBlock);
    expect(single.ok).toBe(true);
    if (!single.ok) return;
    expect(single.cases).toHaveLength(1);
    expect(single.cases[0]?.title).toContain("INC-55");
  });

  it("handles UTF-8 BOM, CRLF, Unicode text, and secret redaction toggles", () => {
    const raw =
      "\uFEFF# INC-東京-1\r\n- **Service:** 決済-api\r\n\r\n## Symptoms\r\nToken sk-proj-abcdef1234567890 leaked with Bearer supersecrettoken99.\r\n\r\n## Root Cause\r\nDebug logging printed café headers.\r\n";

    const redacted = convertPostmortemsToEvalJsonl(raw, DEFAULT_OPTIONS);
    expect(redacted.ok).toBe(true);
    if (!redacted.ok) return;
    expect(redacted.jsonl).toContain("[REDACTED_SECRET]");
    expect(redacted.jsonl).toContain("Bearer [REDACTED_TOKEN]");
    expect(redacted.jsonl).toContain("決済-api");
    expect(redacted.jsonl).toContain("café");

    const unredacted = convertPostmortemsToEvalJsonl(raw, {
      ...DEFAULT_OPTIONS,
      redactSensitive: false,
    });
    expect(unredacted.ok).toBe(true);
    if (!unredacted.ok) return;
    expect(unredacted.stats.redactionCount).toBe(0);
    expect(unredacted.jsonl).toContain("sk-proj-abcdef1234567890");
  });
});
