#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const [, , rawSlug, rawCategory = "developer"] = process.argv;

if (!rawSlug || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(rawSlug)) {
  console.error("Usage: pnpm new-tool <kebab-case-slug> [category]");
  console.error("Example: pnpm new-tool csv-to-json developer");
  process.exit(1);
}

const slug = rawSlug.toLowerCase();
const category = rawCategory.toLowerCase();
const title = slug
  .split("-")
  .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
  .join(" ");

const toolDir = path.resolve("src/tools", slug);
if (fs.existsSync(toolDir)) {
  console.error(`Tool already exists at ${toolDir}`);
  process.exit(1);
}

fs.mkdirSync(toolDir, { recursive: true });
const today = new Date().toISOString().slice(0, 10);

fs.writeFileSync(
  path.join(toolDir, "meta.ts"),
  `import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "${slug}",
  name: "${title}",
  category: "${category}",
  tagline: "Fast ${title.toLowerCase()} with instant results and shareable state.",
  description: "Free ${title.toLowerCase()} with instant results, shareable links, and no sign-up.",
  keywords: ["${slug.replace(/-/g, " ")}", "free online ${slug.replace(/-/g, " ")}", "${slug.replace(/-/g, " ")} tool"],
  relatedSlugs: ["json-formatter"],
  chainTargets: [],
  // TODO: switch to "server-assisted" and name what leaves the device if this tool posts input anywhere.
  execution: "local",
  // TODO: replace with one truthful sentence about this tool's real data flow (AGENTS.md guardrail 1).
  privacyNote: "Replace this with one truthful sentence about this tool's data flow, for example: parsing and formatting run in this tab and nothing is uploaded.",
  howItWorks: [
    "Paste your input or click Load Example to test with sample data.",
    "Adjust options if needed, then run the transform.",
    "Copy the result, share a compressed URL-hash state, or pipe output to another tool.",
  ],
  faqs: [
    {
      question: "Does this ${title.toLowerCase()} upload my data to any server?",
      answer: "Replace with this tool's real data flow, matching privacyNote; only claim local processing when execution is local.",
    },
    {
      question: "What makes this ${title.toLowerCase()} different from generic online tools?",
      answer: "Replace this FAQ with a specific technical edge case and differentiator for ${title}.",
    },
  ],
  datePublished: "${today}",
  supportsEmbed: true,
};
`,
);

fs.writeFileSync(
  path.join(toolDir, "logic.ts"),
  `export type TransformResult =
  | { ok: true; data: string; stats: { inputChars: number; outputChars: number } }
  | { ok: false; error: string };

export const SAMPLE_INPUT = "Replace with realistic sample input for ${title}";

export function runTransform(input: string): TransformResult {
  if (!input.trim()) {
    return { ok: false, error: "Input is empty. Paste content or click Load Example." };
  }
  const output = input.trim();
  return {
    ok: true,
    data: output,
    stats: { inputChars: input.length, outputChars: output.length },
  };
}
`,
);

fs.writeFileSync(
  path.join(toolDir, "logic.test.ts"),
  `import { describe, expect, it } from "vitest";
import { SAMPLE_INPUT, runTransform } from "./logic";

describe("${slug} logic", () => {
  it("transforms valid sample input", () => {
    const res = runTransform(SAMPLE_INPUT);
    expect(res.ok).toBe(true);
  });

  it("rejects empty input gracefully", () => {
    const res = runTransform("   ");
    expect(res.ok).toBe(false);
  });

  it("preserves Unicode characters", () => {
    const res = runTransform("नमस्ते 🚀 café");
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.data).toContain("नमस्ते");
  });
});
`,
);

fs.writeFileSync(
  path.join(toolDir, "Tool.tsx"),
  `import { useCallback, useEffect, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import { SAMPLE_INPUT, runTransform } from "./logic";
import { meta } from "./meta";

export default function Tool() {
  const [input, setInput] = useState("");
  const [output, setOutput] = useState("");
  const [error, setError] = useState<string | null>(null);

  const handleRun = useCallback((value: string) => {
    const result = runTransform(value);
    if (result.ok) {
      setOutput(result.data);
      setError(null);
    } else {
      setOutput("");
      setError(result.error);
    }
  }, []);

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) {
      setInput(chained);
      handleRun(chained);
      return;
    }
    decodeStateFromHash<{ input?: string }>().then((restored) => {
      if (restored?.input) {
        setInput(restored.input);
        handleRun(restored.input);
      }
    });
  }, [handleRun]);

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      outputText={output}
      chainTargets={meta.chainTargets}
      onRun={() => handleRun(input)}
      onLoadExample={() => {
        setInput(SAMPLE_INPUT);
        handleRun(SAMPLE_INPUT);
      }}
      onClear={() => {
        setInput("");
        setOutput("");
        setError(null);
      }}
      onShareState={async () => encodeStateToHash({ input })}
      error={error}
    >
      <div className="flex flex-col gap-2">
        <label htmlFor="tool-input" className="text-xs font-medium text-ink">
          Input
        </label>
        <textarea
          id="tool-input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Paste your input here..."
          className="ph-no-capture min-h-[320px] w-full rounded-md border border-border-default bg-canvas p-3 font-mono text-[13px] leading-6 tabular-nums text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          data-ph-no-capture
        />
      </div>

      <div className="flex flex-col gap-2">
        <label htmlFor="tool-output" className="text-xs font-medium text-ink">
          Output
        </label>
        <textarea
          id="tool-output"
          readOnly
          value={output}
          placeholder="Output will appear here..."
          className="ph-no-capture min-h-[320px] w-full rounded-md border border-border-default bg-subtle p-3 font-mono text-[13px] leading-6 tabular-nums text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          data-ph-no-capture
        />
      </div>
    </ToolWorkspace>
  );
}
`,
);

console.log(`Scaffolded tool "${slug}" in src/tools/${slug}/`);
console.log(
  "Next: implement logic.ts, replace the scaffold privacyNote/FAQ with the real data flow, and run pnpm test",
);
