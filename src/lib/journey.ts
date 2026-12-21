export interface JourneyOrderEntry {
  id: string;
  data: {
    pubDate: Date;
    toolNumber?: number;
  };
}

/**
 * Preserves explicit `toolNumber` values on legacy journey logs and assigns sequential
 * numbers to unnumbered entries in deterministic `(pubDate, id)` order.
 */
export function assignJourneyNumbers(entries: readonly JourneyOrderEntry[]): Map<string, number> {
  const numbers = new Map<string, number>();
  let nextNumber = 0;

  for (const entry of entries) {
    if (entry.data.toolNumber !== undefined) {
      numbers.set(entry.id, entry.data.toolNumber);
      if (entry.data.toolNumber > nextNumber) {
        nextNumber = entry.data.toolNumber;
      }
    }
  }

  const unnumbered = entries
    .filter((entry) => entry.data.toolNumber === undefined)
    .sort((a, b) => {
      const dateDiff = a.data.pubDate.getTime() - b.data.pubDate.getTime();
      if (dateDiff !== 0) return dateDiff;
      return a.id.localeCompare(b.id);
    });

  for (const entry of unnumbered) {
    nextNumber += 1;
    numbers.set(entry.id, nextNumber);
  }

  return numbers;
}
