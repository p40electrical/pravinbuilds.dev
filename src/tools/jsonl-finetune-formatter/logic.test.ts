import { describe, expect, it } from "vitest";
import {
  DEFAULT_OPTIONS,
  type FinetuneOptions,
  formatFinetuneJsonl,
  MAX_EXAMPLES,
  SAMPLE_CSV,
} from "./logic";

function run(input: string, options: Partial<FinetuneOptions> = {}) {
  return formatFinetuneJsonl(input, options);
}

function linesOf(jsonl: string): Record<string, unknown>[] {
  return jsonl.split("\n").map((line) => JSON.parse(line) as Record<string, unknown>);
}

describe("formatFinetuneJsonl", () => {
  it("converts the bundled CSV sample into OpenAI chat JSONL", () => {
    const result = run(SAMPLE_CSV);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const rows = linesOf(result.jsonl);
    expect(rows).toHaveLength(4);
    const first = rows[0] as { messages: Array<{ role: string; content: string }> };
    expect(first.messages.map((message) => message.role)).toEqual(["system", "user", "assistant"]);
    expect(first.messages[0]?.content).toBe(
      "You are a concise assistant for a solar monitoring app.",
    );
    expect(result.stats.inputFormat).toBe("csv");
    expect(result.stats.inputExamples).toBe(4);
    expect(result.stats.outputExamples).toBe(4);
    expect(result.stats.systemMessages).toBe(4);
    expect(result.stats.userMessages).toBe(4);
    expect(result.stats.assistantMessages).toBe(4);
    expect(result.stats.estimatedTokens).toBe(Math.ceil(result.stats.characters / 4));
    expect(result.stats.outputBytes).toBeGreaterThan(0);
    expect(result.issues).toEqual([]);

    const unicodeRow = rows[2] as { messages: Array<{ content: string }> };
    expect(unicodeRow.messages[1]?.content).toContain("Café");
    expect(unicodeRow.messages[2]?.content).toContain("Redémarrez");
    const quotedRow = rows[3] as { messages: Array<{ content: string }> };
    expect(quotedRow.messages[1]?.content).toContain('"row 4 missing response"');
    expect(quotedRow.messages[2]?.content).toContain("\n");
  });

  it("formats Vertex AI Gemini JSONL with systemInstruction and user/model roles", () => {
    const input = [
      JSON.stringify({
        system: "Answer in one sentence.",
        user: "What is JSONL?",
        assistant: "JSONL stores one JSON value per line.",
      }),
    ].join("\n");
    const result = run(input, { inputFormat: "jsonl", outputFormat: "vertex-gemini" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const [row] = linesOf(result.jsonl) as Array<{
      systemInstruction: { role: string; parts: Array<{ text: string }> };
      contents: Array<{ role: string; parts: Array<{ text: string }> }>;
    }>;
    expect(row?.systemInstruction).toEqual({
      role: "system",
      parts: [{ text: "Answer in one sentence." }],
    });
    expect(row?.contents.map((turn) => turn.role)).toEqual(["user", "model"]);
    expect(row?.contents[1]?.parts[0]?.text).toBe("JSONL stores one JSON value per line.");

    const consecutive = run(
      JSON.stringify({
        messages: [
          { role: "user", content: "One" },
          { role: "user", content: "Two" },
          { role: "assistant", content: "Three" },
        ],
      }),
      { inputFormat: "json-array", outputFormat: "vertex-gemini" },
    );
    expect(consecutive.ok).toBe(false);
    if (consecutive.ok) return;
    expect(consecutive.error).toContain("Example 1");
    expect(consecutive.error).toContain("alternate");
  });

  it("formats prompt-completion pairs and rejects multi-turn conversations there", () => {
    const pair = run(
      JSON.stringify([
        { prompt: "Translate hello to French", completion: "Bonjour" },
        { system: "Be brief.", user: "2 + 2?", completion: "4" },
      ]),
      { inputFormat: "json-array", outputFormat: "openai-prompt-completion" },
    );
    expect(pair.ok).toBe(true);
    if (!pair.ok) return;
    expect(linesOf(pair.jsonl)).toEqual([
      { prompt: "Translate hello to French", completion: "Bonjour" },
      { prompt: "Be brief.\n\n2 + 2?", completion: "4" },
    ]);

    const multiTurn = run(
      JSON.stringify([
        {
          messages: [
            { role: "user", content: "Hi" },
            { role: "assistant", content: "Hello" },
            { role: "user", content: "Again" },
            { role: "assistant", content: "Hello again" },
          ],
        },
      ]),
      { inputFormat: "json-array", outputFormat: "openai-prompt-completion" },
    );
    expect(multiTurn.ok).toBe(false);
    if (multiTurn.ok) return;
    expect(multiTurn.error).toContain("exactly one user and one assistant");
  });

  it("supports CSV aliases: instruction/input/output, messages JSON, transcript, and numbered turns", () => {
    const alpaca = run(
      "instruction,input,output\nSummarize the text,The server restarted at noon.,The server restarted.\nExplain the word,,A short definition of the term.",
      { inputFormat: "csv" },
    );
    expect(alpaca.ok).toBe(true);
    if (!alpaca.ok) return;
    const alpacaRows = linesOf(alpaca.jsonl) as Array<{
      messages: Array<{ role: string; content: string }>;
    }>;
    expect(alpacaRows[0]?.messages[0]?.content).toBe(
      "Summarize the text\n\nThe server restarted at noon.",
    );
    expect(alpacaRows[1]?.messages[0]?.content).toBe("Explain the word");

    const messagesColumn = run(
      'messages,id\n"[{""role"":""user"",""content"":""Hi""},{""role"":""assistant"",""content"":""Hello""}]",1\n',
      { inputFormat: "csv" },
    );
    expect(messagesColumn.ok).toBe(true);
    if (!messagesColumn.ok) return;
    expect(linesOf(messagesColumn.jsonl)[0]).toEqual({
      messages: [
        { role: "user", content: "Hi" },
        { role: "assistant", content: "Hello" },
      ],
    });

    const transcript = run(
      'transcript\n"System: Be polite.\nUser: How are you?\nAssistant: Doing well,\nthanks for asking."',
      { inputFormat: "csv" },
    );
    expect(transcript.ok).toBe(true);
    if (!transcript.ok) return;
    const transcriptRow = linesOf(transcript.jsonl)[0] as {
      messages: Array<{ role: string; content: string }>;
    };
    expect(transcriptRow.messages.map((message) => message.role)).toEqual([
      "system",
      "user",
      "assistant",
    ]);
    expect(transcriptRow.messages[2]?.content).toBe("Doing well,\nthanks for asking.");

    const numbered = run(
      "system,user_1,assistant_1,user_2,assistant_2\nTutor,What is 2+2?,4,And times 3?,12",
      { inputFormat: "csv" },
    );
    expect(numbered.ok).toBe(true);
    if (!numbered.ok) return;
    const numberedRow = linesOf(numbered.jsonl)[0] as {
      messages: Array<{ role: string; content: string }>;
    };
    expect(numberedRow.messages.map((message) => message.content)).toEqual([
      "Tutor",
      "What is 2+2?",
      "4",
      "And times 3?",
      "12",
    ]);
    expect(numberedRow.messages.map((message) => message.role)).toEqual([
      "system",
      "user",
      "assistant",
      "user",
      "assistant",
    ]);
  });

  it("accepts mixed JSON array shapes including Vertex contents input", () => {
    const input = JSON.stringify([
      {
        messages: [
          { role: "user", content: "One" },
          { role: "assistant", content: "Two" },
        ],
      },
      { prompt: "Three", completion: "Four" },
      {
        systemInstruction: { parts: [{ text: "Be terse." }] },
        contents: [
          { role: "user", parts: [{ text: "Five" }] },
          { role: "model", parts: [{ text: "Six" }] },
        ],
      },
      [
        { role: "human", content: "Seven" },
        { role: "ai", content: "Eight" },
      ],
    ]);
    const result = run(input, { inputFormat: "json-array" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const rows = linesOf(result.jsonl) as Array<{
      messages: Array<{ role: string; content: string }>;
    }>;
    expect(rows).toHaveLength(4);
    expect(rows[1]?.messages).toEqual([
      { role: "user", content: "Three" },
      { role: "assistant", content: "Four" },
    ]);
    expect(rows[2]?.messages).toEqual([
      { role: "system", content: "Be terse." },
      { role: "user", content: "Five" },
      { role: "assistant", content: "Six" },
    ]);
    expect(rows[3]?.messages.map((message) => message.role)).toEqual(["user", "assistant"]);
  });

  it("reports line and column for malformed JSONL and can skip invalid lines", () => {
    const jsonl = [
      '{"messages":[{"role":"user","content":"Hi"},{"role":"assistant","content":"Hello"}]}',
      '{"messages":[{"role":"user","content":"Broken"},]}',
      "not json at all",
      '{"messages":[{"role":"user","content":"Bye"},{"role":"assistant","content":"See you"}]}',
    ].join("\n");

    const strict = run(jsonl, { inputFormat: "jsonl" });
    expect(strict.ok).toBe(false);
    if (strict.ok) return;
    expect(strict.error).toContain("Line 2");
    expect(strict.issues[0]?.line).toBe(2);
    expect(strict.issues[0]?.severity).toBe("error");

    const lenient = run(jsonl, { inputFormat: "jsonl", skipInvalid: true });
    expect(lenient.ok).toBe(true);
    if (!lenient.ok) return;
    expect(linesOf(lenient.jsonl)).toHaveLength(2);
    expect(lenient.stats.skippedExamples).toBe(2);
    expect(lenient.issues.map((issue) => issue.line)).toEqual([2, 3]);
    expect(lenient.stats.outputExamples).toBe(2);
  });

  it("rejects empty, whitespace-only, empty array, header-only CSV, and scalar JSON input", () => {
    const empty = run("   \n\t ");
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.error).toContain("Paste");

    const emptyArray = run("[]", { inputFormat: "json-array" });
    expect(emptyArray.ok).toBe(false);
    if (!emptyArray.ok) expect(emptyArray.error).toContain("empty");

    const headerOnly = run("system,user,assistant", { inputFormat: "csv" });
    expect(headerOnly.ok).toBe(false);
    if (!headerOnly.ok) expect(headerOnly.error).toContain("no data rows");

    const scalar = run("42", { inputFormat: "json-array" });
    expect(scalar.ok).toBe(false);
  });

  it("reports CSV column mismatches, unterminated quotes, and duplicate headers with line numbers", () => {
    const extra = run("system,user,assistant\nBe brief,Hi,Hello,extra", { inputFormat: "csv" });
    expect(extra.ok).toBe(false);
    if (extra.ok) return;
    expect(extra.error).toContain("Line 2");
    expect(extra.error).toContain("4 columns but the header has 3");

    const unterminated = run('system,user,assistant\n"Be brief,Hi,Hello', { inputFormat: "csv" });
    expect(unterminated.ok).toBe(false);
    if (unterminated.ok) return;
    expect(unterminated.error).toContain("Line 2");
    expect(unterminated.error).toContain("Unterminated quoted field");

    const duplicateHeader = run("user,user,assistant\nA,B,C", { inputFormat: "csv" });
    expect(duplicateHeader.ok).toBe(false);
    if (duplicateHeader.ok) return;
    expect(duplicateHeader.error).toContain("Duplicate CSV column");
  });

  it("parses TSV input and detects the delimiter automatically", () => {
    const tsv = "system\tuser\tassistant\nBe terse\tPing\tPong";
    const result = run(tsv);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.stats.inputFormat).toBe("csv");
    expect(linesOf(result.jsonl)[0]).toEqual({
      messages: [
        { role: "system", content: "Be terse" },
        { role: "user", content: "Ping" },
        { role: "assistant", content: "Pong" },
      ],
    });
  });

  it("enforces role order, final assistant turns, empty content, and trimming options", () => {
    const missingAssistant = run(JSON.stringify({ user: "Only a question" }), {
      inputFormat: "json-array",
    });
    expect(missingAssistant.ok).toBe(false);
    if (!missingAssistant.ok) expect(missingAssistant.error).toContain("assistant message");

    const endsOnUser = run(
      JSON.stringify({
        messages: [
          { role: "user", content: "Hi" },
          { role: "assistant", content: "Hello" },
          { role: "user", content: "One more" },
        ],
      }),
      { inputFormat: "json-array" },
    );
    expect(endsOnUser.ok).toBe(false);
    if (!endsOnUser.ok) expect(endsOnUser.error).toContain("last message must be an assistant");

    const systemLate = run(
      JSON.stringify({
        messages: [
          { role: "user", content: "Hi" },
          { role: "system", content: "Late rule" },
          { role: "assistant", content: "Hello" },
        ],
      }),
      { inputFormat: "json-array" },
    );
    expect(systemLate.ok).toBe(false);
    if (!systemLate.ok) expect(systemLate.error).toContain("System messages must come before");

    const emptyContent = run(JSON.stringify({ user: "Hi", assistant: "   " }), {
      inputFormat: "json-array",
    });
    expect(emptyContent.ok).toBe(false);
    if (!emptyContent.ok) expect(emptyContent.error).toContain("empty content");

    const dropped = run(
      JSON.stringify({
        system: "  Be brief.  ",
        user: "  Hi  ",
        assistant: "  Hello  ",
      }),
      { inputFormat: "json-array", dropEmptyTurns: true },
    );
    expect(dropped.ok).toBe(true);
    if (!dropped.ok) return;
    expect(linesOf(dropped.jsonl)[0]).toEqual({
      messages: [
        { role: "system", content: "Be brief." },
        { role: "user", content: "Hi" },
        { role: "assistant", content: "Hello" },
      ],
    });

    const noTrim = run(JSON.stringify({ user: "  Hi  ", assistant: "  Hello  " }), {
      inputFormat: "json-array",
      trimWhitespace: false,
    });
    expect(noTrim.ok).toBe(true);
    if (noTrim.ok) {
      const row = linesOf(noTrim.jsonl)[0] as {
        messages: Array<{ content: string }>;
      };
      expect(row.messages[0]?.content).toBe("  Hi  ");
    }

    const consecutive = run(
      JSON.stringify({
        messages: [
          { role: "user", content: "One" },
          { role: "user", content: "Two" },
          { role: "assistant", content: "Three" },
        ],
      }),
      { inputFormat: "json-array" },
    );
    expect(consecutive.ok).toBe(true);
    if (!consecutive.ok) return;
    expect(consecutive.issues.some((issue) => issue.severity === "warning")).toBe(true);
  });

  it("warns about duplicate examples and removes them when dedupe is enabled", () => {
    const input = JSON.stringify([
      { user: "Hi", assistant: "Hello" },
      { user: "Hi", assistant: "Hello" },
      { user: "Bye", assistant: "Goodbye" },
    ]);

    const warned = run(input, { inputFormat: "json-array" });
    expect(warned.ok).toBe(true);
    if (!warned.ok) return;
    expect(warned.stats.duplicateExamples).toBe(1);
    expect(warned.stats.outputExamples).toBe(3);
    expect(warned.issues[0]?.severity).toBe("warning");
    expect(warned.issues[0]?.message).toContain("Duplicate of example 1");

    const deduped = run(input, { inputFormat: "json-array", dedupe: true });
    expect(deduped.ok).toBe(true);
    if (!deduped.ok) return;
    expect(deduped.stats.outputExamples).toBe(2);
    expect(deduped.stats.removedDuplicates).toBe(1);
    expect(linesOf(deduped.jsonl)).toHaveLength(2);
  });

  it("preserves Unicode, lone surrogates, escaped quotes, and control characters", () => {
    const record = {
      system: "日本語のシステム指示 🚀",
      user: 'Line one\nLine "two"\tTabbed',
      assistant: "café\u0301 \uD800 done",
    };
    const result = run(JSON.stringify(record), {
      inputFormat: "json-array",
      trimWhitespace: false,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const row = linesOf(result.jsonl)[0] as { messages: Array<{ content: string }> };
    expect(row.messages[0]?.content).toBe("日本語のシステム指示 🚀");
    expect(row.messages[1]?.content).toBe('Line one\nLine "two"\tTabbed');
    expect(row.messages[2]?.content).toBe("café\u0301 \uD800 done");
  });

  it("formats a large JSONL batch and enforces the example ceiling", () => {
    const count = 2_000;
    const input = Array.from({ length: count }, (_, index) =>
      JSON.stringify({
        messages: [
          { role: "user", content: `Question ${index}` },
          { role: "assistant", content: `Answer ${index}` },
        ],
      }),
    ).join("\n");
    const result = run(input, { inputFormat: "jsonl" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.stats.outputExamples).toBe(count);
    expect(result.stats.messages).toBe(count * 2);
    expect(result.jsonl.split("\n")).toHaveLength(count);

    const tooMany = run("null\n".repeat(MAX_EXAMPLES + 1), { inputFormat: "jsonl" });
    expect(tooMany.ok).toBe(false);
  });

  it("returns a failing result when every example is skipped", () => {
    const result = run(JSON.stringify([{ user: "No answer" }, { messages: [] }]), {
      inputFormat: "json-array",
      skipInvalid: true,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain("No valid examples");
    expect(result.stats.skippedExamples).toBe(2);
  });

  it("exports stable defaults", () => {
    expect(DEFAULT_OPTIONS).toEqual({
      inputFormat: "auto",
      outputFormat: "openai-chat",
      trimWhitespace: true,
      dropEmptyTurns: false,
      skipInvalid: false,
      dedupe: false,
    });
  });
});
