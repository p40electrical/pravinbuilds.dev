import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "rag-chunk-visualizer",
  name: "RAG Chunk Visualizer",
  category: "ai",
  tagline:
    "Split text into token-sized RAG chunks with overlap preview, boundary diagnostics, and a JSON or JSONL report.",
  description:
    "Split Markdown or text into token-sized RAG chunks with overlap preview, boundary flags, and JSON or JSONL export. Runs in your browser tab.",
  keywords: [
    "visualize rag text chunking size and overlap",
    "rag chunk visualizer",
    "chunk text by token size with overlap",
    "rag chunk overlap preview",
    "text chunker with token count",
    "markdown chunking for vector search",
    "fixed size vs sentence chunking",
    "chunk boundary checker",
  ],
  relatedSlugs: ["llm-image-token-calculator", "prompt-bloat-checker", "json-formatter"],
  chainTargets: [{ slug: "json-formatter", label: "JSON Formatter" }],
  execution: "local",
  privacyNote:
    "Your document is chunked inside this browser tab and never leaves your device; the Share link stores state only in the URL hash.",
  howItWorks: [
    "Paste Markdown, runbooks, API docs, or plain text, then set a target chunk size in tokens, an overlap budget, and one of three strategies: fixed token windows, sentence-aware packing, or Markdown-heading sections.",
    "The tool measures text with a deterministic local heuristic tokenizer, then reports every chunk's token and character range, overlap with its neighbors, boundary flags (mid-sentence cuts, mid-word cuts, split code blocks, split tables, short tails), and the extra embedding cost of overlap and heading prefixes.",
    "Inspect the chunk map and click any chunk to see exactly which tokens repeat from the previous chunk, compare strategies, and copy the JSON report or JSONL chunk lines for your ingestion pipeline.",
  ],
  faqs: [
    {
      question: "How accurate is the token count compared with a real BPE tokenizer?",
      answer:
        "The visualizer uses a deterministic local heuristic tokenizer, not a vendor BPE vocabulary. It counts words, splits long words into roughly four-character subword pieces and long numbers into three-digit groups, treats CJK characters as one token each, and counts punctuation as tokens. Counts track real tokenizers closely on English prose but drift on code, rare identifiers, and some languages, so use the numbers to compare chunk settings and confirm final sizing with your embedding model's tokenizer.",
    },
    {
      question: "Why did my requested overlap produce zero shared tokens?",
      answer:
        "In sentence strategy, overlap is filled with whole sentences, so if the next sentence is larger than the overlap budget or the last sentence of a window is longer than the budget, nothing is carried. In markdown strategy, each heading section is chunked independently so chunks never repeat content across section boundaries. The warnings panel tells you when overlap was requested but not applied.",
    },
    {
      question: "Should I measure chunk size in tokens, words, or characters?",
      answer:
        "Measure in tokens. Embedding and context limits are token limits, and the words-to-tokens ratio changes with code, JSON, numbers, and non-Latin scripts. A code snippet full of punctuation, identifiers, and string literals produces more tokens per word than plain prose, so a word count that looks safe can still overflow the window. Set your budget in tokens and confirm the final count with the embedding model you deploy.",
    },
    {
      question: "Why do heading prefixes increase indexed tokens?",
      answer:
        "Markdown strategy can prepend the current heading path, such as 'Guide > Install', to each chunk's indexText before embedding. That gives the retriever section context even when a chunk is far from its heading, but the prefix tokens are embedded and stored for every chunk in that section. The stats distinguish raw chunk tokens from indexed tokens so you can see that added cost before you commit to a heading prefix.",
    },
    {
      question: "What counts as a clean boundary in the chunk map?",
      answer:
        "A boundary is clean when the cut falls at the end of a sentence, paragraph, list item, heading, table row, or fenced code block rather than mid-sentence or mid-word inside one. Clean boundary percentage is the share of chunk-to-chunk cuts that are clean. It is a signal, not a goal on its own: a retrieval system often cares more that code blocks and tables stay whole than that every cut lands between sentences.",
    },
    {
      question: "Why does overlap show up as a percentage and an embedding multiplier?",
      answer:
        "Every overlapping token is embedded in two adjacent chunks, so the same fact pays for two vectors. The duplicate percent is shared tokens divided by total chunk tokens, and the embedding multiplier compares total chunk tokens with raw document tokens. At 256 tokens with 40 overlap, about 16 percent of embedded tokens repeat; at 50 percent overlap, the index roughly doubles. Keep overlap just large enough to cover facts that straddle a cut.",
    },
  ],
  datePublished: "2026-12-29",
  supportsEmbed: true,
};
