import { describe, expect, it } from "vitest";
import { DEFAULT_OPTIONS, SAMPLE_INPUT, convertFrontmatter } from "./logic";

function toJson(input: string, overrides: Partial<typeof DEFAULT_OPTIONS> = {}): unknown {
  const result = convertFrontmatter(input, { ...DEFAULT_OPTIONS, ...overrides });
  if (!result.ok) throw new Error(result.error);
  return JSON.parse(result.data);
}

describe("convertFrontmatter", () => {
  it("converts a nested Astro-style frontmatter block", () => {
    const input = `---
title: "Hello"
pubDate: 2026-12-12
draft: false
author:
  name: Ada
  socials:
    - platform: github
      handle: adal
    - platform: x
      handle: "@ada"
tags: [astro, seo]
---

Body text.
`;
    expect(toJson(input)).toEqual({
      title: "Hello",
      pubDate: "2026-12-12",
      draft: false,
      author: {
        name: "Ada",
        socials: [
          { platform: "github", handle: "adal" },
          { platform: "x", handle: "@ada" },
        ],
      },
      tags: ["astro", "seo"],
    });
  });

  it("keeps ISO-looking dates as strings and reads inline comments", () => {
    const data = toJson(`---
date: 2026-12-12 # publish day
time: 2026-12-12T09:30:00+05:30
count: 42
ratio: 0.75
empty:
nothing: null
enabled: true
name: Plain text
---\n`) as Record<string, unknown>;

    expect(data.date).toBe("2026-12-12");
    expect(data.time).toBe("2026-12-12T09:30:00+05:30");
    expect(data.count).toBe(42);
    expect(data.ratio).toBe(0.75);
    expect(data.empty).toBeNull();
    expect(data.nothing).toBeNull();
    expect(data.enabled).toBe(true);
    expect(data.name).toBe("Plain text");
  });

  it("parses literal and folded block scalars", () => {
    const data = toJson(`---
literal: |
  first line
  second line
folded: >-
  folded words
  stay on one line
keep: |-
  no trailing newline
---\n`) as Record<string, string>;

    expect(data.literal).toBe("first line\nsecond line\n");
    expect(data.folded).toBe("folded words stay on one line");
    expect(data.keep).toBe("no trailing newline");
  });

  it("turns multiple files into an array of JSON records", () => {
    const result = convertFrontmatter(SAMPLE_INPUT, DEFAULT_OPTIONS);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const parsed = JSON.parse(result.data) as Record<string, unknown>[];
    expect(Array.isArray(parsed)).toBe(true);
    expect(parsed).toHaveLength(2);
    expect(parsed[1]?.title).toBe("Upgrading Hugo frontmatter without breaking dates");
    expect(result.stats.documentCount).toBe(2);
    expect(result.stats.fieldCount).toBeGreaterThan(10);
  });

  it("handles empty arrays, empty objects, and quoted special keys", () => {
    expect(
      toJson(`---
"x-rate-limit": 100
"naïve title": "café ☕"
aliases: []
meta: {}
quoted: 'it''s fine'
---\n`),
    ).toEqual({
      "x-rate-limit": 100,
      "naïve title": "café ☕",
      aliases: [],
      meta: {},
      quoted: "it's fine",
    });
  });

  it("reports duplicate keys with an exact line", () => {
    const result = convertFrontmatter(`---
title: one
slug: two
title: three
---\n`);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.line).toBe(4);
    expect(result.error).toContain('Duplicate key "title"');
  });

  it("rejects tab indentation and unclosed frontmatter", () => {
    const tab = convertFrontmatter("---\ntitle: ok\n\tauthor: x\n---\n");
    expect(tab.ok).toBe(false);
    if (!tab.ok) expect(tab.error).toContain("Tabs cannot indent YAML");

    const unclosed = convertFrontmatter("---\ntitle: missing close\n");
    expect(unclosed.ok).toBe(false);
    if (!unclosed.ok) expect(unclosed.error).toContain("Missing closing");
  });

  it("explains TOML frontmatter instead of failing silently", () => {
    const result = convertFrontmatter('+++\ntitle = "Hugo TOML"\n+++\n');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("TOML frontmatter");
  });

  it("adds the markdown body and sorts keys when asked", () => {
    const data = toJson("---\nzebra: 1\nalpha: 2\n---\n\n## Heading\n\nText.\n", {
      includeBody: true,
      sortKeys: true,
    });
    expect(Object.keys(data as Record<string, unknown>)).toEqual(["alpha", "body", "zebra"]);
    expect((data as Record<string, string>).body).toContain("## Heading");
  });

  it("converts a 300-document batch without losing records", () => {
    const batch = Array.from({ length: 300 }, (_, index) => {
      return `---\ntitle: Post ${index}\nslug: post-${index}\ndraft: false\n---\n\nBody ${index}\n`;
    }).join("\n");
    const result = convertFrontmatter(batch);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const parsed = JSON.parse(result.data) as unknown[];
    expect(parsed).toHaveLength(300);
    expect(result.stats.documentCount).toBe(300);
  });

  it("rejects empty input and malformed mapping lines", () => {
    expect(convertFrontmatter("   ").ok).toBe(false);

    const malformed = convertFrontmatter("---\ntitle: ok\njust a line\n---\n");
    expect(malformed.ok).toBe(false);
    if (!malformed.ok) expect(malformed.error).toContain("Expected");
  });
});
