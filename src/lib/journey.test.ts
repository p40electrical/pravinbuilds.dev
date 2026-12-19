import { describe, expect, it } from "vitest";
import { assignJourneyNumbers } from "./journey";

describe("assignJourneyNumbers", () => {
  it("returns an empty map when there are no entries", () => {
    expect(assignJourneyNumbers([])).toEqual(new Map());
  });

  it("preserves explicit legacy toolNumber values", () => {
    const numbers = assignJourneyNumbers([
      { id: "tool-02-b", data: { pubDate: new Date("2026-12-02"), toolNumber: 2 } },
      { id: "tool-01-a", data: { pubDate: new Date("2026-12-01"), toolNumber: 1 } },
    ]);

    expect(numbers.get("tool-01-a")).toBe(1);
    expect(numbers.get("tool-02-b")).toBe(2);
  });

  it("continues sequentially after the highest explicit number using pubDate then id", () => {
    const numbers = assignJourneyNumbers([
      { id: "zeta-tool", data: { pubDate: new Date("2026-12-20") } },
      { id: "tool-29-legacy", data: { pubDate: new Date("2026-12-19"), toolNumber: 29 } },
      { id: "alpha-tool", data: { pubDate: new Date("2026-12-20") } },
      { id: "earlier-tool", data: { pubDate: new Date("2026-12-19") } },
    ]);

    expect(numbers.get("tool-29-legacy")).toBe(29);
    expect(numbers.get("earlier-tool")).toBe(30);
    expect(numbers.get("alpha-tool")).toBe(31);
    expect(numbers.get("zeta-tool")).toBe(32);
  });

  it("starts at 1 when no entry sets an explicit toolNumber", () => {
    const numbers = assignJourneyNumbers([
      { id: "second", data: { pubDate: new Date("2026-12-02") } },
      { id: "first", data: { pubDate: new Date("2026-12-01") } },
    ]);

    expect(numbers.get("first")).toBe(1);
    expect(numbers.get("second")).toBe(2);
  });
});
