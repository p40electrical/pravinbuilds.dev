import { describe, expect, it } from "vitest";
import { convertMarkdown, MAX_INPUT_CHARS, SAMPLE_MARKDOWN } from "./logic";

describe("markdown-to-confluence logic", () => {
  it("converts a GFM table to a wiki header row and data rows", () => {
    const result = convertMarkdown("| Name | Age |\n| --- | --- |\n| Alice | 30 |\n| Bob | 25 |");

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.output).toBe("||Name||Age||\n|Alice|30|\n|Bob|25|");
    expect(result.stats).toMatchObject({
      tables: 1,
      tableRows: 3,
      tableCells: 6,
      headings: 0,
      paragraphs: 0,
    });
    expect(result.warnings).toEqual([]);
  });

  it("translates inline Markdown inside cells to wiki markup", () => {
    const result = convertMarkdown(
      "| Feature | Syntax |\n| --- | --- |\n| Bold | **bold** |\n| Italic | *italic* |\n| Code | `code` |\n| Link | [docs](https://example.com) |\n| Old | ~~old~~ |",
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.output).toBe(
      [
        "||Feature||Syntax||",
        "|Bold|*bold*|",
        "|Italic|_italic_|",
        "|Code|{{code}}|",
        "|Link|[docs|https://example.com]|",
        "|Old|-old-|",
      ].join("\n"),
    );
    expect(result.stats.links).toBe(1);
  });

  it("escapes literal pipes, braces, and brackets in cells", () => {
    const result = convertMarkdown(
      "| Region | Flag | Label |\n| --- | --- | --- |\n| EU \\| US | {flag} | [draft] |",
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.output).toBe("||Region||Flag||Label||\n|EU \\| US|\\{flag\\}|\\[draft\\]|");

    const unescaped = convertMarkdown("| a | b |\n| --- | --- |\n| {x} | y |", {
      escapeLiterals: false,
    });
    expect(unescaped.ok).toBe(true);
    if (unescaped.ok) {
      expect(unescaped.output).toBe("||a||b||\n|{x}|y|");
    }
  });

  it("keeps a space for empty cells and respects line-break options", () => {
    const breaks = convertMarkdown(
      "| Step | Detail |\n| --- | --- |\n| Cutover | Freeze window <br> 48 hours |\n| Empty | |",
    );
    expect(breaks.ok).toBe(true);
    if (!breaks.ok) return;
    expect(breaks.output).toBe("||Step||Detail||\n|Cutover|Freeze window\\\\48 hours|\n|Empty| |");

    const spaces = convertMarkdown(
      "| Step | Detail |\n| --- | --- |\n| Frozen | First<br/>Second |",
      { lineBreaks: false },
    );
    expect(spaces.ok).toBe(true);
    if (spaces.ok) {
      expect(spaces.output).toBe("||Step||Detail||\n|Frozen|First Second|");
    }
  });

  it("restores escaped pipes inside inline code in a table cell", () => {
    const result = convertMarkdown("| Code | Note |\n| --- | --- |\n| `a \\| b` | ok |");

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.output).toBe("||Code||Note||\n|{{a \\| b}}|ok|");
  });

  it("escapes literal backslashes in text, table cells, code spans, and image alt text", () => {
    const paragraph = convertMarkdown(String.raw`Path C:\temp and \\{code} plus \\[draft].`);
    expect(paragraph.ok).toBe(true);
    if (!paragraph.ok) return;
    expect(paragraph.output).toBe(String.raw`Path C:\\temp and \\\{code\} plus \\\[draft\].`);

    const table = convertMarkdown(
      "| Field | Value |\n| --- | --- |\n| Path | C:\\temp |\n| Code | `C:\\temp` |\n| Pipe | a \\\\| b |",
    );
    expect(table.ok).toBe(true);
    if (!table.ok) return;
    expect(table.output).toBe(
      "||Field||Value||\n|Path|C:\\\\temp|\n|Code|{{C:\\\\temp}}|\n|Pipe|a \\\\\\| b|",
    );

    const code = convertMarkdown("Use `C:\\temp\\{x}` here.");
    expect(code.ok).toBe(true);
    if (!code.ok) return;
    expect(code.output).toBe("Use {{C:\\\\temp\\\\\\{x\\}}} here.");

    const image = convertMarkdown("![a\\|b](https://example.com/a.png)");
    expect(image.ok).toBe(true);
    if (!image.ok) return;
    expect(image.output).toBe("!https://example.com/a.png|alt=a\\\\\\|b!");

    const rawTable = convertMarkdown(
      "| Field | Value |\n| --- | --- |\n| Pipe | a \\\\| b |\n| Code | `x\\|y` |",
      { escapeLiterals: false },
    );
    expect(rawTable.ok).toBe(true);
    if (!rawTable.ok) return;
    expect(rawTable.output).toBe("||Field||Value||\n|Pipe|a \\\\\\| b|\n|Code|{{x\\|y}}|");
  });

  it("warns about column alignment and ragged rows with line numbers", () => {
    const aligned = convertMarkdown("| Left | Right |\n| :--- | ---: |\n| a | b |");
    expect(aligned.ok).toBe(true);
    if (!aligned.ok) return;
    expect(aligned.warnings).toHaveLength(1);
    expect(aligned.warnings[0].line).toBe(1);
    expect(aligned.warnings[0].message).toContain("column alignment");

    const ragged = convertMarkdown(
      "| A | B |\n| --- | --- |\n| one | two |\n| three | four | five |\n| six |",
    );
    expect(ragged.ok).toBe(true);
    if (!ragged.ok) return;
    expect(ragged.output).toBe("||A||B||\n|one|two|\n|three|four|\n|six| |");
    expect(ragged.warnings.map((warning) => warning.line)).toEqual([4, 5]);
    expect(ragged.warnings[0].message).toContain("extra cells were dropped");
    expect(ragged.warnings[1].message).toContain("missing cells were left empty");
  });

  it("converts a whole document with headings, lists, quotes, and code fences", () => {
    const input = [
      "# Title",
      "",
      "Hello **world** and `code`.",
      "",
      "- one",
      "- two",
      "  - nested",
      "  - [x] done",
      "- [ ] todo",
      "",
      "> Quoted line",
      "",
      "```js",
      "const a = 1;",
      "```",
      "",
      "---",
    ].join("\n");

    const result = convertMarkdown(input);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.output).toBe(
      [
        "h1. Title",
        "",
        "Hello *world* and {{code}}.",
        "",
        "* one",
        "* two",
        "** nested",
        "** (/) done",
        "* (x) todo",
        "",
        "{quote}",
        "Quoted line",
        "{quote}",
        "",
        "{code:js}",
        "const a = 1;",
        "{code}",
        "",
        "----",
      ].join("\n"),
    );
    expect(result.stats).toMatchObject({
      headings: 1,
      paragraphs: 2,
      lists: 1,
      listItems: 5,
      blockquotes: 1,
      codeBlocks: 1,
      rules: 1,
    });
  });

  it("converts setext headings and nested mixed lists", () => {
    const result = convertMarkdown("Title\n=====\n\n1. First\n   - Child\n2. Second");

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.output).toBe("h1. Title\n\n# First\n#* Child\n# Second");
  });

  it("converts links, bare URLs, autolinks, images, and inline HTML", () => {
    const result = convertMarkdown(
      'Send [the RFC](https://example.com/rfc "RFC") or see https://example.com/guide. Also <https://example.com/x> and ![Diagram](https://example.com/a.png). H<sub>2</sub>O stays, <span>content</span> is kept.',
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.output).toBe(
      "Send [the RFC|https://example.com/rfc] or see [https://example.com/guide]. Also [https://example.com/x] and !https://example.com/a.png|alt=Diagram!. H~2~O stays, content is kept.",
    );
    expect(result.stats.links).toBe(3);
    expect(result.stats.images).toBe(1);
    expect(result.warnings[0].message).toContain("Inline HTML tags");
  });

  it("leaves snake_case alone and warns when an ordered list does not start at 1", () => {
    const result = convertMarkdown("Use snake_case_name and *italic* here.\n\n3. third\n4. fourth");

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.output).toBe("Use snake_case_name and _italic_ here.\n\n# third\n# fourth");
    expect(result.warnings[0]).toMatchObject({ line: 3 });
    expect(result.warnings[0].message).toContain("starts at 3");
  });

  it("extracts only tables in tables-only mode", () => {
    const result = convertMarkdown(SAMPLE_MARKDOWN, { tablesOnly: true });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.output.startsWith("||Field||Value||Notes||")).toBe(true);
    expect(result.output).not.toContain("h1.");
    expect(result.output).not.toContain("{quote}");
    expect(result.stats.tables).toBe(1);
    expect(result.stats.headings).toBe(2);

    const none = convertMarkdown("# Only a heading", { tablesOnly: true });
    expect(none.ok).toBe(true);
    if (none.ok) {
      expect(none.output).toBe("");
      expect(none.warnings[0].message).toContain("No Markdown tables were found");
    }
  });

  it("warns on an unclosed code fence and on a literal {code} macro inside code", () => {
    const unclosed = convertMarkdown("```\ncode line");
    expect(unclosed.ok).toBe(true);
    if (!unclosed.ok) return;
    expect(unclosed.output).toBe("{code}\ncode line\n{code}");
    expect(unclosed.warnings[0].message).toContain("never closed");
    expect(unclosed.warnings[0].line).toBe(1);

    const embedded = convertMarkdown("```\n{code}\n```");
    expect(embedded.ok).toBe(true);
    if (embedded.ok) {
      expect(embedded.warnings[0].message).toContain("literal {code} macro");
    }

    const oddInfo = convertMarkdown("```c++ extra=1\nint x;\n```");
    expect(oddInfo.ok).toBe(true);
    if (oddInfo.ok) {
      expect(oddInfo.output).toBe("{code:c++}\nint x;\n{code}");
    }
  });

  it("handles Unicode, emoji, and CRLF input deterministically", () => {
    const input = "| 名前 | 状態 |\r\n| --- | --- |\r\n| テスト | ✓ 完了 |\r\n| café | 🚀 ship |";
    const first = convertMarkdown(input);
    const second = convertMarkdown(input);

    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.output).toBe("||名前||状態||\n|テスト|✓ 完了|\n|café|🚀 ship|");
    expect(first.output).toBe(second.ok ? second.output : "");
    expect(first.stats.lines).toBe(4);
    expect(first.stats.characters).toBe(input.length);
  });

  it("splits rows without outer pipes and keeps a table compact", () => {
    const result = convertMarkdown("Name | Owner\n--- | ---\nAPI | Pay\nWeb | Sam");

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.output).toBe("||Name||Owner||\n|API|Pay|\n|Web|Sam|");
  });

  it("rejects empty, whitespace-only, and oversized input", () => {
    const empty = convertMarkdown("   \n\t ");
    expect(empty.ok).toBe(false);
    if (!empty.ok) {
      expect(empty.error).toBe("Paste a Markdown table or document to convert.");
      expect(empty.warnings).toEqual([]);
    }

    const oversized = convertMarkdown("a".repeat(MAX_INPUT_CHARS + 1));
    expect(oversized.ok).toBe(false);
    if (!oversized.ok) {
      expect(oversized.error).toContain("200,000");
      expect(oversized.stats.tables).toBe(0);
    }
  });

  it("handles a large document within the input cap without throwing", () => {
    const rows = Array.from({ length: 2_000 }, (_, index) => `| row ${index} | **cell** |`);
    const input = ["| ID | Value |", "| --- | --- |", ...rows].join("\n");
    const result = convertMarkdown(input);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.stats.tableRows).toBe(2_001);
    expect(result.stats.tableCells).toBe(4_002);
    expect(result.output.split("\n")[0]).toBe("||ID||Value||");
    expect(result.output.split("\n").at(-1)).toBe("|row 1999|*cell*|");
  });
});
